import './bridge-test-home.js';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs, { existsSync, readFileSync, statSync } from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { dirname, join } from 'node:path';
import { describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import WebSocket from 'ws';
import { readBridgeAuthState, rotateBridgeSessionSecret, bindAllowedExtensionOrigin } from '../src/bridge-auth.js';
import { WebSocketBridge } from '../src/bridge.js';
import { browserKeyCandidates } from '../src/browser-routing.js';
import { listLanAddresses, pickLanAddress, resolveLanAddress } from '../src/phone/lan-address.js';
import { getLanIdentityPath } from '../src/phone/lan-identity.js';
import {
  consumePairingToken,
  dialServedBy,
  issuePairingToken,
  renderTerminal,
  voidPairingToken,
} from '../src/phone/pair-qr.js';
import { phoneFile, phoneFilePath, seedPhoneState, storedCodes, storedDevices } from './phone-state.js';

const NOW = 1_700_000_000_000;
const SIXTY_DAYS_MS = 60 * 24 * 60 * 60 * 1000;
const CHROME_ORIGIN = 'chrome-extension://abcdefghijklmnopabcdefghijklmnop';

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function parsedFrame(raw: string): Record<string, unknown> | null {
  try {
    const value = JSON.parse(raw) as unknown;
    if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
    return value as Record<string, unknown>;
  } catch {
    return null;
  }
}

function collect(ws: WebSocket): string[] {
  const frames: string[] = [];
  ws.on('message', (data) => {
    frames.push(typeof data === 'string' ? data : data.toString());
  });
  return frames;
}

function onceOpen(ws: WebSocket, ms = 1500): Promise<boolean> {
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(false), ms);
    ws.once('open', () => {
      clearTimeout(timer);
      resolve(true);
    });
    ws.once('error', () => {
      clearTimeout(timer);
      resolve(false);
    });
  });
}

function authFile(): Record<string, unknown> {
  const parsed = phoneFile();
  assert.ok(parsed, 'the pairing file is there');
  return parsed;
}

const FINGERPRINT = 'q'.repeat(43);

function storedTokens(): Array<Record<string, unknown>> {
  const parsed = phoneFile();
  if (!parsed) return [];
  return (parsed.pairingTokens as Array<Record<string, unknown>> | undefined) ?? [];
}

async function runCli(args: string[]): Promise<{ code: number; stdout: string; stderr: string }> {
  const preload = new URL('./bridge-test-home.ts', import.meta.url).href;
  const child = spawn(process.execPath, ['--import', 'tsx', '--import', preload, 'src/index.ts', ...args], {
    cwd: dirname(dirname(fileURLToPath(import.meta.url))),
  });
  let stdout = '';
  let stderr = '';
  child.stdout.setEncoding('utf8');
  child.stderr.setEncoding('utf8');
  child.stdout.on('data', (chunk) => {
    stdout += chunk;
  });
  child.stderr.on('data', (chunk) => {
    stderr += chunk;
  });
  const code = await new Promise<number>((resolve) => {
    child.on('close', (status) => resolve(status ?? 1));
  });
  return { code, stdout, stderr };
}

describe('pair qr', { concurrency: false }, () => {
  test('issues a 60000 millisecond token, a 60-day binding, and no console secret', async () => {
    const logs: string[] = [];
    const errors: string[] = [];
    const origLog = console.log;
    const origErr = console.error;
    console.log = (...args: unknown[]) => {
      logs.push(args.map(String).join(' '));
    };
    console.error = (...args: unknown[]) => {
      errors.push(args.map(String).join(' '));
    };
    try {
      const payload = issuePairingToken({ now: NOW, dial: 'ws://127.0.0.1:7225' });
      assert.equal(payload.v, 1);
      assert.equal(payload.purpose, 'fsb-device-pair');
      assert.equal(payload.exp, NOW + 60000);
      assert.equal(payload.dial, 'ws://127.0.0.1:7225');
      assert.equal(Object.prototype.hasOwnProperty.call(payload, 'secret'), false);
      const stored = authFile();
      const tokens = stored.pairingTokens as Array<{ token: string; exp: number }>;
      assert.equal(tokens.some((entry) => entry.token === payload.token && entry.exp === payload.exp), true);

      const qr = await renderTerminal(payload);
      assert.equal(qr.toLowerCase().includes('adb pair'), false);
      assert.equal(qr.toLowerCase().includes('wireless debugging'), false);
      const spoken = `${logs.join('\n')}\n${errors.join('\n')}`;
      assert.equal(spoken.includes(payload.token), false);

      const first = consumePairingToken({ token: payload.token, now: NOW + 1000, transport: 'hub' });
      assert.equal(first.ok, true);
      if (!first.ok) return;
      assert.equal(first.expiresAt, NOW + 1000 + SIXTY_DAYS_MS);
      const afterConsume = `${logs.join('\n')}\n${errors.join('\n')}`;
      assert.equal(afterConsume.includes(payload.token), false);
      assert.equal(afterConsume.includes(first.secret), false);
      const bound = authFile();
      const devices = bound.devices as Array<{ deviceId: string; secret: string; expiresAt: number }>;
      assert.equal(devices.some((entry) => entry.deviceId === first.deviceId && entry.secret === first.secret), true);
      const remaining = (bound.pairingTokens as Array<{ token: string }> | undefined) ?? [];
      assert.equal(remaining.some((entry) => entry.token === payload.token), false);

      const replay = consumePairingToken({ token: payload.token, now: NOW + 1000, transport: 'hub' });
      assert.equal(replay.ok, false);
      const devicesAfterReplay = authFile().devices as unknown[];
      assert.equal(devicesAfterReplay.length, devices.length);

      const late = issuePairingToken({ now: NOW, dial: 'ws://127.0.0.1:7225' });
      const atExpiry = consumePairingToken({ token: late.token, now: NOW + 60000, transport: 'hub' });
      assert.equal(atExpiry.ok, true);
      const expired = issuePairingToken({ now: NOW, dial: 'ws://127.0.0.1:7225' });
      const tooLate = consumePairingToken({ token: expired.token, now: NOW + 60001, transport: 'hub' });
      assert.equal(tooLate.ok, false);
      const unknown = consumePairingToken({ token: 'not-a-token', now: NOW, transport: 'hub' });
      assert.equal(unknown.ok, false);
    } finally {
      console.log = origLog;
      console.error = origErr;
    }
  });

  test('a fake socket completes device:pair once and the secret authenticates a second socket', async () => {
    const logs: string[] = [];
    const errors: string[] = [];
    const origLog = console.log;
    const origErr = console.error;
    console.log = (...args: unknown[]) => {
      logs.push(args.map(String).join(' '));
    };
    console.error = (...args: unknown[]) => {
      errors.push(args.map(String).join(' '));
    };
    const bridge = new WebSocketBridge({ port: 0, handshakeTimeoutMs: 4_000 });
    await bridge.connect();
    const port = bridge.listeningPort();
    const issuedAt = Date.now();
    const payload = issuePairingToken({ now: issuedAt, dial: `ws://127.0.0.1:${port}` });
    const ws = new WebSocket(`ws://127.0.0.1:${port}`);
    try {
      assert.equal(await onceOpen(ws), true);
      const frames = collect(ws);
      ws.send(JSON.stringify({ type: 'device:pair', payload: { token: payload.token } }));
      const deadline = Date.now() + 1500;
      while (Date.now() < deadline) {
        const paired = frames.map(parsedFrame).filter((frame) => frame?.type === 'device:paired');
        if (paired.length > 0) break;
        await delay(20);
      }
      const pairedFrames = frames.map(parsedFrame).filter((frame) => frame?.type === 'device:paired');
      assert.equal(pairedFrames.length, 1);
      const body = pairedFrames[0]?.payload as { deviceId: string; secret: string; expiresAt: number };
      assert.equal(typeof body.deviceId, 'string');
      assert.equal(typeof body.secret, 'string');
      assert.ok(body.expiresAt >= issuedAt + SIXTY_DAYS_MS);
      assert.ok(body.expiresAt <= Date.now() + SIXTY_DAYS_MS);
      const spoken = `${logs.join('\n')}\n${errors.join('\n')}`;
      assert.equal(spoken.includes(payload.token), false);
      assert.equal(spoken.includes(body.secret), false);
      const qr = await renderTerminal(payload);
      assert.equal(qr.includes(body.secret), false);

      const again = new WebSocket(`ws://127.0.0.1:${port}`);
      assert.equal(await onceOpen(again), true);
      const againFrames = collect(again);
      again.send(JSON.stringify({ type: 'device:pair', payload: { token: payload.token } }));
      await delay(150);
      assert.equal(againFrames.map(parsedFrame).some((frame) => frame?.type === 'device:paired'), false);
      again.terminate();

      const authed = new WebSocket(`ws://127.0.0.1:${port}`, { origin: `fsb-device://${body.deviceId}` });
      assert.equal(await onceOpen(authed), true);
      const authedFrames = collect(authed);
      authed.send(JSON.stringify({ type: 'device:auth', payload: { secret: body.secret, device: 'client-supplied' } }));
      // The hub reads a socket's frames in order, so once it has answered this
      // ping it has handled the auth frame sent before it.
      await new Promise<void>((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('the hub did not answer a ping')), 1500);
        authed.once('pong', () => {
          clearTimeout(timer);
          resolve();
        });
        authed.ping();
      });
      assert.equal(authed.readyState, WebSocket.OPEN);
      // The secret authenticates: the phone is one of the browsers, of kind
      // android, under the key its device id gives it.
      const key = browserKeyCandidates('android', null, body.deviceId)[0];
      assert.match(key, /^android-[a-z0-9]{8}$/);
      const phones = (bridge.browserRoster ?? []).filter((entry) => entry.kind === 'android');
      assert.equal(phones.length, 1);
      assert.equal(phones[0].key, key);
      assert.equal(phones[0].installInstanceId, body.deviceId);
      assert.equal(bridge.isConnectedTo(key), true);
      // Authenticating sends it nothing. A call that names the key reaches this
      // socket, stamped with the device id the server holds for it.
      assert.deepEqual(authedFrames, []);
      const pending = bridge.sendAndWait({ type: 'mcp:get-tabs', payload: {}, browser: key }, { timeout: 1500 });
      const sendDeadline = Date.now() + 1500;
      while (Date.now() < sendDeadline) {
        if (authedFrames.map(parsedFrame).some((frame) => frame?.type === 'mcp:get-tabs')) break;
        await delay(20);
      }
      const sent = authedFrames.map(parsedFrame).find((frame) => frame?.type === 'mcp:get-tabs');
      assert.ok(sent);
      assert.equal(sent.device, body.deviceId);
      authed.send(JSON.stringify({ id: sent.id, type: 'mcp:result', payload: { success: true, tabs: [] } }));
      assert.equal((await pending).success, true);
      authed.terminate();
    } finally {
      ws.terminate();
      bridge.disconnect();
      console.log = origLog;
      console.error = origErr;
    }
  });

  test('a Wi-Fi token carries the purpose, the dial, and the fingerprint, and stores three fields', () => {
    const dial = 'wss://192.168.1.23:7227';
    const payload = issuePairingToken({ now: NOW, dial, purpose: 'fsb-device-lan', fp: FINGERPRINT });
    assert.deepEqual(Object.keys(payload).sort(), ['dial', 'exp', 'fp', 'purpose', 'token', 'v']);
    assert.equal(payload.purpose, 'fsb-device-lan');
    assert.equal(payload.dial, dial);
    assert.equal(payload.fp, FINGERPRINT);
    assert.equal(payload.exp, NOW + 60000);

    // The state file's validator refuses a token record with any other key.
    const entry = storedTokens().find((candidate) => candidate.token === payload.token);
    assert.ok(entry);
    assert.deepEqual(Object.keys(entry).sort(), ['dial', 'exp', 'token']);
    assert.equal(entry.dial, dial);
    assert.equal(storedCodes().some((candidate) => candidate.token === payload.token), true);

    const usb = issuePairingToken({ now: NOW, dial: 'ws://127.0.0.1:7225' });
    assert.equal(Object.prototype.hasOwnProperty.call(usb, 'fp'), false);
    assert.equal(consumePairingToken({ token: usb.token, now: NOW, transport: 'hub' }).ok, true);

    assert.equal(consumePairingToken({ token: payload.token, now: NOW + 1000, transport: 'wifi' }).ok, true);
    assert.equal(consumePairingToken({ token: payload.token, now: NOW + 1000, transport: 'wifi' }).ok, false);
  });

  test('a code that does not fit the window is drawn at half height', async () => {
    const payload = issuePairingToken({
      now: NOW,
      dial: 'wss://192.168.1.23:7227',
      purpose: 'fsb-device-lan',
      fp: FINGERPRINT,
    });
    const lines = (text: string): number => text.replace(/\n+$/, '').split('\n').length;
    const full = await renderTerminal(payload);
    const fitted = await renderTerminal(payload, { rows: 40, columns: 200 });
    const narrow = await renderTerminal(payload, { rows: 200, columns: 80 });
    const roomy = await renderTerminal(payload, { rows: 200, columns: 200 });
    assert.equal(roomy, full);
    assert.ok(lines(fitted) < lines(full));
    assert.ok(lines(fitted) + 6 <= 40);
    assert.equal(narrow, fitted);
    assert.equal(fitted.includes(payload.token), false);
    consumePairingToken({ token: payload.token, now: NOW, transport: 'wifi' });
  });

  test('the address for the code is the default route when private, then a physical interface', async () => {
    const interfaces = () => [
      { name: 'utun4', address: '10.8.0.2' },
      { name: 'bridge100', address: '192.168.64.1' },
      { name: 'en5', address: '169.254.10.20' },
      { name: 'en0', address: '192.168.1.23' },
      { name: 'en7', address: '203.0.113.9' },
    ];
    const route = (address: string | null) => async () => address;

    assert.equal(await pickLanAddress({ defaultRoute: route('192.168.1.23'), interfaces }), '192.168.1.23');
    // An address the interface list does not report is still the routing table's answer.
    assert.equal(await pickLanAddress({ defaultRoute: route('172.20.3.4'), interfaces }), '172.20.3.4');
    // A public default route falls back to the interface list.
    assert.equal(await pickLanAddress({ defaultRoute: route('203.0.113.9'), interfaces }), '192.168.1.23');
    // A full-tunnel VPN owns the default route. Its address is not on the Wi-Fi.
    assert.equal(await pickLanAddress({ defaultRoute: route('10.8.0.2'), interfaces }), '192.168.1.23');
    assert.equal(await pickLanAddress({ defaultRoute: route(null), interfaces }), '192.168.1.23');
    assert.equal(
      await pickLanAddress({
        defaultRoute: async () => {
          throw new Error('no route');
        },
        interfaces,
      }),
      '192.168.1.23',
    );
    assert.deepEqual(
      await listLanAddresses({ defaultRoute: route(null), interfaces }),
      ['192.168.1.23', '169.254.10.20'],
    );
    assert.equal(
      await pickLanAddress({
        defaultRoute: route('8.8.4.4'),
        interfaces: () => [{ name: 'en0', address: '203.0.113.9' }, { name: 'utun2', address: '10.0.0.2' }],
      }),
      null,
    );
    assert.equal(await pickLanAddress({ defaultRoute: route(null), interfaces: () => [] }), null);
  });

  test('virtual adapters are skipped under their Windows names too', async () => {
    const interfaces = () => [
      { name: 'vEthernet (WSL)', address: '172.28.16.1' },
      { name: 'VMware Network Adapter VMnet8', address: '192.168.130.1' },
      { name: 'VirtualBox Host-Only Network', address: '192.168.56.1' },
      { name: 'ZeroTier One [abcdef]', address: '10.147.17.5' },
      { name: 'WireGuard Tunnel', address: '10.9.0.2' },
      { name: 'Wi-Fi', address: '192.168.1.23' },
    ];
    assert.deepEqual(await listLanAddresses({ defaultRoute: async () => null, interfaces }), ['192.168.1.23']);
    assert.equal(await pickLanAddress({ defaultRoute: async () => '172.28.16.1', interfaces }), '192.168.1.23');
  });

  test('a token is spent only on the way in that serves its dial', () => {
    const cable = issuePairingToken({ now: NOW, dial: 'ws://127.0.0.1:7225' });
    const wifi = issuePairingToken({ now: NOW, dial: 'wss://192.168.1.23:7227', purpose: 'fsb-device-lan', fp: FINGERPRINT });
    const stored = (token: string): boolean => storedTokens().some((entry) => entry.token === token);
    const pairedBefore = storedDevices().length;

    // A cable code on the Wi-Fi listener: refused, and left for the cable it was issued for.
    assert.equal(consumePairingToken({ token: cable.token, now: NOW, transport: 'wifi' }).ok, false);
    assert.equal(stored(cable.token), true);
    // A Wi-Fi code on the hub port or the cable listener: refused, and left for the Wi-Fi listener.
    assert.equal(consumePairingToken({ token: wifi.token, now: NOW, transport: 'hub' }).ok, false);
    assert.equal(consumePairingToken({ token: wifi.token, now: NOW, transport: 'cable' }).ok, false);
    assert.equal(stored(wifi.token), true);

    // A caller that does not say which way in it is, or names one that does
    // not exist, is refused, and the code is left.
    const loose = consumePairingToken as unknown as (input: Record<string, unknown>) => { ok: boolean };
    for (const token of [cable.token, wifi.token]) {
      assert.equal(loose({ token, now: NOW }).ok, false);
      assert.equal(loose({ token, now: NOW, transport: 'lan' }).ok, false);
      assert.equal(loose({ token, now: NOW, acceptDial: () => true }).ok, false);
      assert.equal(stored(token), true);
    }
    assert.equal(storedDevices().length, pairedBefore, 'no refusal paired a phone');

    assert.equal(consumePairingToken({ token: cable.token, now: NOW, transport: 'hub' }).ok, true);
    assert.equal(consumePairingToken({ token: wifi.token, now: NOW, transport: 'wifi' }).ok, true);
    assert.equal(consumePairingToken({ token: wifi.token, now: NOW, transport: 'wifi' }).ok, false);

    // The cable listener serves a cable code as the hub port does.
    const second = issuePairingToken({ now: NOW, dial: 'ws://127.0.0.1:7225' });
    assert.equal(consumePairingToken({ token: second.token, now: NOW, transport: 'cable' }).ok, true);
  });

  test('a code issued while another code is spent or cancelled is kept, and the one spent does not come back', () => {
    const CABLE = 'ws://127.0.0.1:7225';
    const lock = join(dirname(phoneFilePath()), 'phone-auth.lock');
    // Each way a code leaves the list, and the clock it works by. The other
    // writer issues its code at that same clock, so it is a code that is live.
    const base = Date.now();
    const operations: Array<[string, number, (token: string) => void]> = [
      ['spent', base + 1_000, (token) => {
        assert.equal(consumePairingToken({ token, now: base + 1_000, transport: 'hub' }).ok, true);
      }],
      ['spent after it ran out', base + 120_000, (token) => {
        assert.equal(consumePairingToken({ token, now: base + 120_000, transport: 'hub' }).ok, false);
      }],
      ['cancelled', base, (token) => voidPairingToken(token)],
    ];
    for (const [what, at, operation] of operations) {
      seedPhoneState([]);
      const spent = issuePairingToken({ now: base, dial: CABLE }).token;
      let issued: string | null = null;

      // Another writer issues a code just before this one takes the lock:
      // after anything it read outside the lock, and before what it writes.
      const realOpen = fs.openSync;
      fs.openSync = ((...args: Parameters<typeof fs.openSync>): number => {
        if (issued === null && String(args[0]) === lock) {
          issued = '';
          issued = issuePairingToken({ now: at, dial: CABLE }).token;
        }
        return realOpen(...args);
      }) as typeof fs.openSync;
      syncBuiltinESMExports();
      try {
        operation(spent);
      } finally {
        fs.openSync = realOpen;
        syncBuiltinESMExports();
      }

      assert.ok(issued, `the other writer ran while the code was ${what}`);
      const tokens = storedCodes().map((entry) => entry.token);
      assert.ok(tokens.includes(issued as string), `the code issued meanwhile is kept when another is ${what}`);
      assert.equal(tokens.includes(spent), false, `the code ${what} stays out of the list`);
      assert.equal(existsSync(lock), false);
    }
    seedPhoneState([]);
  });

  test('a cable code is a dial of this computer\'s loopback and nothing else', () => {
    for (const dial of ['ws://127.0.0.1:7225', 'ws://localhost:7225', 'ws://127.0.0.1:9', 'ws://127.0.0.1:7225/']) {
      assert.equal(dialServedBy(dial, 'hub'), true, dial);
      assert.equal(dialServedBy(dial, 'cable'), true, dial);
      assert.equal(dialServedBy(dial, 'wifi'), false, dial);
    }
    for (const dial of ['wss://192.168.1.23:7227', 'wss://127.0.0.1:7227']) {
      assert.equal(dialServedBy(dial, 'wifi'), true, dial);
      assert.equal(dialServedBy(dial, 'hub'), false, dial);
      assert.equal(dialServedBy(dial, 'cable'), false, dial);
    }
    // Neither kind: served by no way in.
    for (const dial of [
      'ws://192.168.1.23:7225', 'ws://127.0.0.1', 'ws://127.0.0.1:7225@192.168.1.23', 'ws://127.0.0.1.example:7225',
      'ws://localhost.example:7225', 'http://127.0.0.1:7225', 'WS://127.0.0.1:7225', '', 'ws://127.0.0.1:7225/x',
    ]) {
      for (const transport of ['hub', 'cable', 'wifi'] as const) {
        assert.equal(dialServedBy(dial, transport), false, `${dial} on ${transport}`);
      }
    }
    assert.equal(dialServedBy('ws://127.0.0.1:7225', 'lan' as unknown as 'wifi'), false);
    assert.equal(dialServedBy(undefined as unknown as string, 'hub'), false);
  });

  test('a caller-supplied host must be a private IPv4 address', async () => {
    const sources = { defaultRoute: async () => '192.168.1.23', interfaces: () => [] };
    assert.deepEqual(await resolveLanAddress(undefined, sources), { ok: true, address: '192.168.1.23' });
    assert.deepEqual(await resolveLanAddress('10.0.0.7', sources), { ok: true, address: '10.0.0.7' });
    for (const host of ['8.8.8.8', 'example.com', '192.168.1.23:7227', '127.0.0.1', '::1', '', true] as const) {
      assert.deepEqual(await resolveLanAddress(host, sources), { ok: false, reason: 'host-not-private' });
    }
    assert.deepEqual(
      await resolveLanAddress(undefined, { defaultRoute: async () => null, interfaces: () => [] }),
      { ok: false, reason: 'no-address' },
    );
  });

  test('pair --phone --host with a public address exits 1 and writes nothing', async () => {
    const before = storedTokens().length;
    for (const args of [['--host', '8.8.8.8'], ['--host', 'example.com'], ['--host']]) {
      const { code, stdout, stderr } = await runCli(['pair', '--phone', ...args]);
      assert.equal(code, 1);
      assert.equal(stdout, '');
      assert.match(stderr, /--host must be this computer's private IPv4 address/);
    }
    assert.equal(storedTokens().length, before);
    assert.equal(existsSync(getLanIdentityPath()), false);
  });

  test('pair --phone --host prints a Wi-Fi code for that address and creates the identity file', async () => {
    const before = storedTokens().map((entry) => entry.token);
    const { code, stdout, stderr } = await runCli(['pair', '--phone', '--host', '192.168.1.23']);
    assert.equal(code, 0);
    assert.match(stdout, /FSB device pairing over Wi-Fi\. This code expires in 60 seconds and works once\./);
    assert.match(stdout, /This computer: 192\.168\.1\.23, port 7227\./);
    assert.match(stdout, /same Wi-Fi network/);
    const issued = storedTokens().filter((entry) => !before.includes(entry.token));
    assert.equal(issued.length, 1);
    assert.equal(issued[0].dial, 'wss://192.168.1.23:7227');
    assert.deepEqual(Object.keys(issued[0]).sort(), ['dial', 'exp', 'token']);
    assert.equal(stdout.includes(String(issued[0].token)), false);
    assert.equal(stderr.includes(String(issued[0].token)), false);
    assert.equal(statSync(getLanIdentityPath()).mode & 0o777, 0o600);
    const identity = readFileSync(getLanIdentityPath(), 'utf8');
    assert.equal(stdout.includes('PRIVATE KEY'), false);
    assert.equal(identity.includes('PRIVATE KEY'), true);
  });

  test('pair --phone --usb prints a terminal QR and does not reset the chrome slot', async () => {
    rotateBridgeSessionSecret();
    bindAllowedExtensionOrigin(CHROME_ORIGIN);
    const before = readBridgeAuthState();
    const { code, stdout, stderr } = await runCli(['pair', '--phone', '--usb']);
    assert.equal(code, 0);
    assert.match(stdout, /FSB device pairing over USB\. This code expires in 60 seconds and works once\./);
    assert.equal(stdout.includes('7227'), false);
    assert.equal(stdout.toLowerCase().includes('adb pair'), false);
    assert.equal(stdout.toLowerCase().includes('wireless debugging'), false);
    assert.equal(stderr.toLowerCase().includes('adb pair'), false);
    assert.equal(stderr.toLowerCase().includes('wireless debugging'), false);
    assert.equal(readBridgeAuthState()?.allowedExtensionOrigin, before?.allowedExtensionOrigin);
    const stored = authFile();
    const tokens = stored.pairingTokens as Array<{ token: string; dial: string }>;
    assert.equal(tokens.length > 0, true);
    assert.equal(tokens.some((entry) => entry.dial === 'ws://127.0.0.1:7225'), true);
    for (const entry of tokens) {
      assert.equal(stdout.includes(entry.token), false);
      assert.equal(stderr.includes(entry.token), false);
    }
  });
});
