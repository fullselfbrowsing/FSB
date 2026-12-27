import './bridge-test-home.js';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import type { IncomingMessage } from 'node:http';
import { connect as netConnect } from 'node:net';
import { describe, test } from 'node:test';
import type { TLSSocket } from 'node:tls';
import WebSocket from 'ws';
import { rotateBridgeSessionSecret } from '../src/bridge-auth.js';
import { WebSocketBridge } from '../src/bridge.js';
import { LanListener } from '../src/lan-listener.js';
import { isLocalPeer, isPrivateIpv4 } from '../src/phone/lan-address.js';
import { loadOrCreateLanIdentity } from '../src/phone/lan-identity.js';
import { startPhoneLan } from '../src/phone/lan-start.js';
import { issuePairingToken } from '../src/phone/pair-qr.js';
import { seedPhoneState } from './phone-state.js';

const OTHER_DEVICE_ID = 'OtherDev1';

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

function onceClose(ws: WebSocket, ms = 1500): Promise<string> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('close timed out')), ms);
    ws.once('close', (_code, reason) => {
      clearTimeout(timer);
      resolve(Buffer.isBuffer(reason) ? reason.toString('utf8') : String(reason ?? ''));
    });
  });
}

async function until(check: () => boolean, ms = 1500): Promise<boolean> {
  const deadline = Date.now() + ms;
  while (Date.now() < deadline) {
    if (check()) return true;
    await delay(20);
  }
  return check();
}

/** A phone stand-in: dials wss:// and records the fingerprint of the certificate it was shown. */
function pinnedClient(port: number): { ws: WebSocket; frames: string[]; seenFingerprint: () => string | null } {
  let seen: string | null = null;
  const ws = new WebSocket(`wss://127.0.0.1:${port}`, { rejectUnauthorized: false });
  ws.on('upgrade', (response: IncomingMessage) => {
    const raw = (response.socket as TLSSocket).getPeerCertificate(true).raw;
    seen = createHash('sha256').update(raw).digest('base64url');
  });
  ws.on('error', () => {
    // Recorded through onceOpen and onceClose.
  });
  return { ws, frames: collect(ws), seenFingerprint: () => seen };
}

async function pairOverTls(port: number): Promise<{
  ws: WebSocket;
  frames: string[];
  deviceId: string;
  secret: string;
  fingerprint: string | null;
}> {
  const payload = issuePairingToken({ now: Date.now(), dial: `wss://127.0.0.1:${port}` });
  const client = pinnedClient(port);
  assert.equal(await onceOpen(client.ws), true);
  client.ws.send(JSON.stringify({ type: 'device:pair', payload: { token: payload.token } }));
  assert.equal(
    await until(() => client.frames.map(parsedFrame).some((frame) => frame?.type === 'device:paired')),
    true,
  );
  const paired = client.frames.map(parsedFrame).find((frame) => frame?.type === 'device:paired');
  const body = paired?.payload as { deviceId: string; secret: string };
  return {
    ws: client.ws,
    frames: client.frames,
    deviceId: body.deviceId,
    secret: body.secret,
    fingerprint: client.seenFingerprint(),
  };
}

/** The roster entry of a phone attached to a bridge, whatever mode the bridge is in. */
function phoneEntry(bridge: WebSocketBridge, deviceId?: string): { key: string; installInstanceId: string | null } | undefined {
  return (bridge.browserRoster ?? []).find((entry) =>
    entry.kind === 'android' && (deviceId === undefined || entry.installInstanceId === deviceId));
}

/** Answers the next forwarded frame of the given type the way a phone would. */
function answerNext(ws: WebSocket, frames: string[], type: string): Promise<Record<string, unknown>> {
  return (async () => {
    assert.equal(await until(() => frames.map(parsedFrame).some((frame) => frame?.type === type)), true);
    const request = frames.map(parsedFrame).find((frame) => frame?.type === type) as Record<string, unknown>;
    ws.send(JSON.stringify({ id: request.id, type: 'mcp:result', payload: { success: true, snapshot: 'from-phone' } }));
    return request;
  })();
}

describe('lan listener', { concurrency: false }, () => {
  test('listener is not the hub and a non-loopback hub bind still throws', () => {
    assert.notEqual(LanListener, WebSocketBridge);
    assert.throws(
      () => new WebSocketBridge({ host: '0.0.0.0' }),
      (error: unknown) => {
        assert.equal((error as { code?: string }).code, 'BRIDGE_NON_LOOPBACK_BIND');
        return true;
      },
    );
    assert.doesNotThrow(() => new LanListener({ host: '0.0.0.0', port: 9 }));
  });

  test('attachAuthenticatedDevice throws unless the identity is already authenticated', async () => {
    const hub = new WebSocketBridge({ port: 0 });
    await hub.connect();
    try {
      assert.throws(
        () => hub.attachAuthenticatedDevice({} as WebSocket, {
          authenticated: false,
          deviceId: OTHER_DEVICE_ID,
        }),
        /authenticated/,
      );
    } finally {
      hub.disconnect();
    }
  });

  test('a checked token is injected and a wrong token learns no other device id', async () => {
    const { issuePairingToken } = await import('../src/phone/pair-qr.js');
    rotateBridgeSessionSecret();
    seedPhoneState([{
      deviceId: OTHER_DEVICE_ID,
      secret: 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
      expiresAt: Date.now() + 60 * 24 * 60 * 60 * 1000,
    }]);

    const now = Date.now();
    // A Wi-Fi code: the listener takes no other, with TLS or, as here, without.
    const payload = issuePairingToken({ now, dial: 'wss://127.0.0.1:9' });
    const hub = new WebSocketBridge({ port: 0, handshakeTimeoutMs: 4_000 });
    await hub.connect();
    const listener = new LanListener({ hub });
    await listener.start({ host: '127.0.0.1', port: 0 });
    const url = `ws://127.0.0.1:${listener.listeningPort()}`;
    const good = new WebSocket(url);
    let bad: WebSocket | null = null;
    try {
      assert.equal(await onceOpen(good), true);
      const goodFrames = collect(good);
      good.send(JSON.stringify({ type: 'device:pair', payload: { token: payload.token, now } }));
      // The socket is injected: the hub lists it as a phone, under the device
      // the code made and not the one that was already stored.
      assert.equal(await until(() => phoneEntry(hub) !== undefined), true);
      const entry = phoneEntry(hub);
      assert.ok(entry);
      assert.notEqual(entry.installInstanceId, OTHER_DEVICE_ID);
      // What the hub then sends it is stamped with that same device.
      const answered = answerNext(good, goodFrames, 'mcp:get-page-snapshot');
      await hub.sendAndWait({ type: 'mcp:get-page-snapshot', payload: {}, browser: entry.key }, { timeout: 2_000 });
      const forwarded = await answered;
      assert.equal(typeof forwarded.device, 'string');
      assert.equal(forwarded.device, entry.installInstanceId);
      assert.notEqual(forwarded.device, OTHER_DEVICE_ID);
      assert.equal(goodFrames.some((frame) => frame.includes(OTHER_DEVICE_ID)), false);

      bad = new WebSocket(url);
      assert.equal(await onceOpen(bad), true);
      const badFrames = collect(bad);
      const closed = onceClose(bad);
      bad.send(JSON.stringify({ type: 'device:pair', payload: { token: 'wrong-token', now } }));
      const reason = await closed;
      assert.equal(badFrames.map(parsedFrame).some((frame) => String(frame?.type ?? '').startsWith('mcp:')), false);
      assert.equal(badFrames.some((frame) => frame.includes(OTHER_DEVICE_ID)), false);
      assert.equal(reason.includes(OTHER_DEVICE_ID), false);
      assert.equal(badFrames.map(parsedFrame).some((frame) => frame?.type === 'agent:register'), false);
    } finally {
      good.terminate();
      bad?.terminate();
      await listener.close();
      hub.disconnect();
    }
  });

  test('pair and auth complete over wss and the client sees the identity fingerprint', async () => {
    rotateBridgeSessionSecret();
    const identity = loadOrCreateLanIdentity();
    const hub = new WebSocketBridge({ port: 0, handshakeTimeoutMs: 4_000 });
    await hub.connect();
    const listener = new LanListener({ hub });
    await listener.start({ host: '127.0.0.1', port: 0, tls: { key: identity.keyPem, cert: identity.certPem } });
    const port = listener.listeningPort();
    let paired: Awaited<ReturnType<typeof pairOverTls>> | null = null;
    let authed: ReturnType<typeof pinnedClient> | null = null;
    let plain: WebSocket | null = null;
    try {
      paired = await pairOverTls(port);
      assert.equal(paired.fingerprint, identity.fingerprint);
      assert.match(paired.secret, /^[A-Za-z0-9_-]{43}$/);
      // Pairing made the socket a phone at the hub. It goes when the socket does.
      assert.equal(await until(() => phoneEntry(hub, paired!.deviceId) !== undefined), true);
      paired.ws.terminate();
      assert.equal(await until(() => phoneEntry(hub) === undefined), true);

      authed = pinnedClient(port);
      assert.equal(await onceOpen(authed.ws), true);
      authed.ws.send(JSON.stringify({ type: 'device:auth', payload: { secret: paired.secret } }));
      // The secret brings the same device back, and what the hub sends it is stamped with that device.
      assert.equal(await until(() => phoneEntry(hub, paired!.deviceId) !== undefined), true);
      const answered = answerNext(authed.ws, authed.frames, 'mcp:get-page-snapshot');
      await hub.sendAndWait(
        { type: 'mcp:get-page-snapshot', payload: {}, browser: phoneEntry(hub, paired.deviceId)!.key },
        { timeout: 2_000 },
      );
      assert.equal((await answered).device, paired.deviceId);
      assert.equal(authed.seenFingerprint(), identity.fingerprint);

      plain = new WebSocket(`ws://127.0.0.1:${port}`);
      assert.equal(await onceOpen(plain), false);
    } finally {
      paired?.ws.terminate();
      authed?.ws.terminate();
      plain?.terminate();
      await listener.close();
      hub.disconnect();
    }
  });

  test('a listener off loopback refuses to start without TLS', async () => {
    const hub = new WebSocketBridge({ port: 0 });
    const listener = new LanListener({ hub });
    await assert.rejects(
      listener.start({ host: '0.0.0.0', port: 0 }),
      (error: unknown) => {
        assert.equal((error as { code?: string }).code, 'LAN_TLS_REQUIRED');
        return true;
      },
    );
    assert.equal(listener.listeningPort(), 0);
    await assert.rejects(
      listener.start({ host: '192.168.1.23', port: 0 }),
      (error: unknown) => (error as { code?: string }).code === 'LAN_TLS_REQUIRED',
    );
    assert.equal(listener.listeningPort(), 0);
  });

  test('after a server restart the phone reconnects with its secret to the same certificate', async () => {
    rotateBridgeSessionSecret();
    const first = startPhoneLan(new WebSocketBridge({ port: 0 }), { port: 0, host: '127.0.0.1', log: () => {} });
    await first.settled;
    const paired = await pairOverTls(first.port());
    const before = paired.fingerprint;
    paired.ws.terminate();
    await first.close();

    // A new server process has none of the first one's memory. It has the two files under ~/.fsb.
    const bridge = new WebSocketBridge({ port: 0 });
    const second = startPhoneLan(bridge, { port: 0, host: '127.0.0.1', log: () => {} });
    await second.settled;
    const phone = pinnedClient(second.port());
    try {
      assert.equal(await onceOpen(phone.ws), true);
      assert.equal(phone.seenFingerprint(), before);
      phone.ws.send(JSON.stringify({ type: 'device:auth', payload: { secret: paired.secret } }));
      assert.equal(await until(() => phoneEntry(bridge, paired.deviceId) !== undefined), true);
      const answered = answerNext(phone.ws, phone.frames, 'mcp:get-page-snapshot');
      const result = await bridge.sendAndWait(
        { type: 'mcp:get-page-snapshot', payload: {}, browser: phoneEntry(bridge, paired.deviceId)!.key },
        { timeout: 2_000 },
      );
      assert.equal(result.success, true);
      assert.equal((await answered).device, paired.deviceId);
    } finally {
      phone.ws.terminate();
      await second.close();
    }
  });

  test('a cable code is refused over the Wi-Fi listener and stays valid for the cable', async () => {
    const identity = loadOrCreateLanIdentity();
    const hub = new WebSocketBridge({ port: 0 });
    const listener = new LanListener({ hub });
    await listener.start({ host: '127.0.0.1', port: 0, tls: { key: identity.keyPem, cert: identity.certPem } });
    const cable = issuePairingToken({ now: Date.now(), dial: 'ws://127.0.0.1:7225' });
    const stranger = pinnedClient(listener.listeningPort());
    try {
      assert.equal(await onceOpen(stranger.ws), true);
      const closed = new Promise<number>((resolve) => stranger.ws.once('close', (code) => resolve(code)));
      stranger.ws.send(JSON.stringify({ type: 'device:pair', payload: { token: cable.token } }));
      assert.equal(await closed, 1008);
      assert.equal(stranger.frames.map(parsedFrame).some((frame) => frame?.type === 'device:paired'), false);
      assert.equal(phoneEntry(hub), undefined);
      // The attempt did not spend the code. The phone on the cable can still use it.
      const { consumePairingToken } = await import('../src/phone/pair-qr.js');
      assert.equal(consumePairingToken({ token: cable.token, now: Date.now(), transport: 'hub' }).ok, true);
    } finally {
      stranger.ws.terminate();
      await listener.close();
    }
  });

  test('close returns while a stranger holds a connection that never finished its handshake', async () => {
    const identity = loadOrCreateLanIdentity();
    const hub = new WebSocketBridge({ port: 0 });
    const listener = new LanListener({ hub });
    await listener.start({ host: '127.0.0.1', port: 0, tls: { key: identity.keyPem, cert: identity.certPem } });
    const port = listener.listeningPort();
    const idle = netConnect({ port, host: '127.0.0.1' });
    const ended = new Promise<void>((resolve) => idle.once('close', () => resolve()));
    idle.on('error', () => {
      // A reset is one of the ways the server may end it.
    });
    await new Promise<void>((resolve) => idle.once('connect', () => resolve()));
    await delay(50);
    const started = Date.now();
    await listener.close();
    await ended;
    assert.ok(Date.now() - started < 2_000);
    assert.equal(listener.listeningPort(), 0);
  });

  test('a peer the filter refuses is dropped before any frame is read', async () => {
    const identity = loadOrCreateLanIdentity();
    const hub = new WebSocketBridge({ port: 0 });
    const seen: Array<string | undefined> = [];
    const listener = new LanListener({
      hub,
      allowPeer: (address) => {
        seen.push(address);
        return false;
      },
    });
    await listener.start({ host: '127.0.0.1', port: 0, tls: { key: identity.keyPem, cert: identity.certPem } });
    const client = pinnedClient(listener.listeningPort());
    try {
      assert.equal(await onceOpen(client.ws), false);
      assert.equal(client.frames.length, 0);
      assert.ok(seen.length > 0);
    } finally {
      client.ws.terminate();
      await listener.close();
    }
  });

  test('only private and loopback peers are local', () => {
    for (const address of ['10.1.2.3', '172.16.0.1', '172.31.255.254', '192.168.1.23', '169.254.10.10']) {
      assert.equal(isPrivateIpv4(address), true, address);
    }
    for (const address of [
      '172.32.0.1', '172.15.0.1', '8.8.8.8', '127.0.0.1', '192.168.1', '192.168.1.256', '192.168.01.5',
      '192.168.1.5 ', '+10.0.0.1', '10.0.0.1.', 'example.local', '', '::1',
    ]) {
      assert.equal(isPrivateIpv4(address), false, address);
    }
    assert.equal(isLocalPeer('::ffff:192.168.1.5'), true);
    assert.equal(isLocalPeer('127.0.0.1'), true);
    assert.equal(isLocalPeer('::1'), true);
    assert.equal(isLocalPeer('::ffff:8.8.8.8'), false);
    assert.equal(isLocalPeer('2001:db8::1'), false);
    assert.equal(isLocalPeer(undefined), false);
  });

  test('the ninth socket that has sent no frame is closed', async () => {
    const identity = loadOrCreateLanIdentity();
    const hub = new WebSocketBridge({ port: 0 });
    const listener = new LanListener({ hub });
    await listener.start({ host: '127.0.0.1', port: 0, tls: { key: identity.keyPem, cert: identity.certPem } });
    const port = listener.listeningPort();
    const idle: WebSocket[] = [];
    let ninth: WebSocket | null = null;
    try {
      for (let index = 0; index < 8; index += 1) {
        const client = pinnedClient(port);
        assert.equal(await onceOpen(client.ws), true);
        idle.push(client.ws);
      }
      const extra = pinnedClient(port);
      ninth = extra.ws;
      const code = new Promise<number>((resolve) => {
        extra.ws.once('close', (status) => resolve(status));
      });
      assert.equal(await Promise.race([code, delay(1500).then(() => -1)]), 1013);
      assert.equal(extra.frames.length, 0);
    } finally {
      for (const ws of idle) ws.terminate();
      ninth?.terminate();
      await listener.close();
    }
  });

  test('an error on the listening server after start is said once, with its code, and the listener goes on', async () => {
    const hub = new WebSocketBridge({ port: 0 });
    const listener = new LanListener({ hub });
    await listener.start({ host: '127.0.0.1', port: 0 });
    const logged: string[] = [];
    const consoleError = console.error;
    console.error = (...parts: unknown[]): void => void logged.push(parts.map(String).join(' '));
    try {
      // White box: an accept failure reaches the server as an 'error' event.
      const server = (listener as unknown as { httpServer: { emit(event: string, error: Error): boolean } }).httpServer;
      const failure = (): Error => Object.assign(new Error('accept EMFILE'), { code: 'EMFILE' });
      server.emit('error', failure());
      server.emit('error', failure());
      server.emit('error', Object.assign(new Error('other'), { code: 'not a code\n[FSB' }));
    } finally {
      console.error = consoleError;
    }
    try {
      assert.deepEqual(logged, ['[FSB MCP] Wi-Fi listener error (EMFILE). It may have stopped accepting phones.']);
      // The process and the listener are still there.
      const client = new WebSocket(`ws://127.0.0.1:${listener.listeningPort()}`);
      client.on('error', () => {});
      assert.equal(await onceOpen(client), true);
      client.terminate();
    } finally {
      await listener.close();
    }
  });

  test('an oversized first frame is rejected without being parsed', async () => {
    const identity = loadOrCreateLanIdentity();
    const hub = new WebSocketBridge({ port: 0 });
    const listener = new LanListener({ hub });
    await listener.start({ host: '127.0.0.1', port: 0, tls: { key: identity.keyPem, cert: identity.certPem } });
    const client = pinnedClient(listener.listeningPort());
    try {
      assert.equal(await onceOpen(client.ws), true);
      const closed = onceClose(client.ws);
      client.ws.send(JSON.stringify({ type: 'device:pair', payload: { token: 'x'.repeat(5000) } }));
      await closed;
      assert.equal(client.frames.length, 0);
    } finally {
      client.ws.terminate();
      await listener.close();
    }
  });

  // The name is how a phone finds this computer again after its address
  // changed (phone/lan-name.ts). A phone on the cable is in phone-slot.test.ts.
  test('a phone over Wi-Fi that asks what this computer is called is told, and told nothing else', async () => {
    rotateBridgeSessionSecret();
    const identity = loadOrCreateLanIdentity();
    let read = 0;
    const bridge = new WebSocketBridge({
      port: 0,
      lanName: async () => {
        read += 1;
        return 'Studio-Mac.local';
      },
    });
    const listener = new LanListener({ hub: bridge });
    await listener.start({ host: '127.0.0.1', port: 0, tls: { key: identity.keyPem, cert: identity.certPem } });
    let phone: Awaited<ReturnType<typeof pairOverTls>> | null = null;
    try {
      phone = await pairOverTls(listener.listeningPort());
      const frames = phone.frames;
      const said = (): Array<Record<string, unknown> | null> =>
        frames.map(parsedFrame).filter((frame) => frame?.type === 'device:lan-name');
      assert.equal(read, 0, 'nothing is read until a phone asks');
      assert.equal(said().length, 0, 'and nothing is said unasked');

      phone.ws.send(JSON.stringify({ id: 'lan-name', type: 'device:lan-name', payload: {} }));
      assert.equal(await until(() => said().length === 1), true);
      assert.deepEqual(said()[0], { type: 'device:lan-name', payload: { name: 'Studio-Mac.local' } });
      assert.equal(read, 1);
      assert.equal(phone.ws.readyState, WebSocket.OPEN);
    } finally {
      phone?.ws.terminate();
      await listener.close();
      bridge.disconnect();
    }
  });

  test('a phone is told nothing when the system has no name, or the reading fails', async () => {
    rotateBridgeSessionSecret();
    const identity = loadOrCreateLanIdentity();
    const answers: Array<() => Promise<string | null>> = [
      async () => null,
      async () => '',
      async () => {
        throw new Error('no name');
      },
      () => {
        throw new Error('no reader');
      },
    ];
    let read = 0;
    const bridge = new WebSocketBridge({
      port: 0,
      lanName: () => {
        const answer = answers[read];
        read += 1;
        return answer();
      },
    });
    const listener = new LanListener({ hub: bridge });
    await listener.start({ host: '127.0.0.1', port: 0, tls: { key: identity.keyPem, cert: identity.certPem } });
    let phone: Awaited<ReturnType<typeof pairOverTls>> | null = null;
    try {
      phone = await pairOverTls(listener.listeningPort());
      const frames = phone.frames;
      for (let asked = 1; asked <= answers.length; asked += 1) {
        phone.ws.send(JSON.stringify({ id: `lan-name-${asked}`, type: 'device:lan-name', payload: {} }));
        assert.equal(await until(() => read === asked), true);
      }
      // The heartbeat is answered after every reading settled, so a name would have arrived before its pong.
      await delay(30);
      phone.ws.send(JSON.stringify({ id: 'ping-1', type: 'mcp:ping', payload: {} }));
      assert.equal(await until(() => frames.map(parsedFrame).some((frame) => frame?.type === 'mcp:pong')), true);
      assert.equal(frames.map(parsedFrame).some((frame) => frame?.type === 'device:lan-name'), false);
      assert.equal(phone.ws.readyState, WebSocket.OPEN, 'and the phone stays attached');
    } finally {
      phone?.ws.terminate();
      await listener.close();
      bridge.disconnect();
    }
  });

  test('a phone that left before the name was read is sent nothing', async () => {
    rotateBridgeSessionSecret();
    const identity = loadOrCreateLanIdentity();
    let release: (name: string) => void = () => {};
    let read = 0;
    const bridge = new WebSocketBridge({
      port: 0,
      lanName: () => {
        read += 1;
        return new Promise<string>((resolve) => {
          release = resolve;
        });
      },
    });
    const listener = new LanListener({ hub: bridge });
    await listener.start({ host: '127.0.0.1', port: 0, tls: { key: identity.keyPem, cert: identity.certPem } });
    let phone: Awaited<ReturnType<typeof pairOverTls>> | null = null;
    try {
      phone = await pairOverTls(listener.listeningPort());
      phone.ws.send(JSON.stringify({ id: 'lan-name', type: 'device:lan-name', payload: {} }));
      assert.equal(await until(() => read === 1), true);
      phone.ws.terminate();
      assert.equal(await until(() => phoneEntry(bridge, phone!.deviceId) === undefined), true);
      // The name arrives for a socket that holds no slot any more: nothing is written, and nothing throws.
      release('Studio-Mac.local');
      await delay(30);
      assert.equal(bridge.currentMode !== undefined, true);
    } finally {
      phone?.ws.terminate();
      await listener.close();
      bridge.disconnect();
    }
  });

  test('a bridge that never became the hub still delivers to a phone attached through the listener', async () => {
    rotateBridgeSessionSecret();
    const identity = loadOrCreateLanIdentity();
    const bridge = new WebSocketBridge({ port: 0 });
    const listener = new LanListener({ hub: bridge });
    await listener.start({ host: '127.0.0.1', port: 0, tls: { key: identity.keyPem, cert: identity.certPem } });
    let phone: Awaited<ReturnType<typeof pairOverTls>> | null = null;
    try {
      assert.equal(bridge.currentMode, 'disconnected');
      phone = await pairOverTls(listener.listeningPort());
      assert.equal(await until(() => bridge.isConnected), true);
      const answered = answerNext(phone.ws, phone.frames, 'mcp:get-page-snapshot');
      const result = await bridge.sendAndWait(
        { type: 'mcp:get-page-snapshot', payload: {}, browser: phoneEntry(bridge, phone.deviceId)!.key },
        { timeout: 2_000 },
      );
      assert.equal(result.success, true);
      assert.equal(result.snapshot, 'from-phone');
      assert.equal((await answered).device, phone.deviceId);
    } finally {
      phone?.ws.terminate();
      await listener.close();
      bridge.disconnect();
    }
  });

  test('a bridge in relay mode delivers to its own phone and not to the hub', async () => {
    rotateBridgeSessionSecret();
    const identity = loadOrCreateLanIdentity();
    const hub = new WebSocketBridge({ port: 0 });
    await hub.connect();
    const relay = new WebSocketBridge({ port: hub.listeningPort() });
    await relay.connect();
    const listener = new LanListener({ hub: relay });
    await listener.start({ host: '127.0.0.1', port: 0, tls: { key: identity.keyPem, cert: identity.certPem } });
    let phone: Awaited<ReturnType<typeof pairOverTls>> | null = null;
    try {
      assert.equal(hub.currentMode, 'hub');
      assert.equal(relay.currentMode, 'relay');
      phone = await pairOverTls(listener.listeningPort());
      assert.equal(await until(() => relay.isConnected), true);
      assert.equal(phoneEntry(hub), undefined);
      const answered = answerNext(phone.ws, phone.frames, 'mcp:get-page-snapshot');
      const result = await relay.sendAndWait(
        { type: 'mcp:get-page-snapshot', payload: {}, browser: phoneEntry(relay, phone.deviceId)!.key },
        { timeout: 2_000 },
      );
      assert.equal(result.success, true);
      assert.equal(result.snapshot, 'from-phone');
      assert.equal((await answered).device, phone.deviceId);
    } finally {
      phone?.ws.terminate();
      await listener.close();
      relay.disconnect();
      hub.disconnect();
    }
  });
});
