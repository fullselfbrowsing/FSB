import './bridge-test-home.js';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { chmodSync, readFileSync, writeFileSync } from 'node:fs';
import { describe, test } from 'node:test';
import WebSocket from 'ws';
import { getBridgeAuthPath, rememberLocalDevice, rotateBridgeSessionSecret } from '../src/bridge-auth.js';
import { WebSocketBridge } from '../src/bridge.js';

const CHROME_ORIGIN = 'chrome-extension://abcdefghijklmnopabcdefghijklmnop';

interface StoredDevice {
  deviceId: string;
  secret: string;
  expiresAt: number;
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function mintId(): string {
  return `Ab${randomBytes(12).toString('base64url')}`;
}

function mintSecret(): string {
  return randomBytes(32).toString('base64url');
}

function boundPort(bridge: WebSocketBridge): number {
  const withPort = bridge as WebSocketBridge & { listeningPort?: () => number };
  if (typeof withPort.listeningPort === 'function') return withPort.listeningPort();
  const server = (bridge as unknown as {
    httpServer?: { address(): { port?: number } | string | null };
  }).httpServer;
  const address = server?.address();
  if (address && typeof address === 'object' && typeof address.port === 'number') return address.port;
  throw new Error('device origin accepted');
}

function writeDevices(devices: StoredDevice[]): void {
  const state = rotateBridgeSessionSecret();
  const path = getBridgeAuthPath();
  const parsed = JSON.parse(readFileSync(path, 'utf8')) as Record<string, unknown>;
  parsed.devices = devices;
  writeFileSync(path, `${JSON.stringify(parsed)}\n`, 'utf8');
  chmodSync(path, 0o600);
  for (const device of devices) rememberLocalDevice(device);
  assert.equal(typeof state.sessionSecret, 'string');
}

function seedChrome(): { sessionSecret: string } {
  const state = rotateBridgeSessionSecret();
  return { sessionSecret: state.sessionSecret };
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

function onceOpen(ws: WebSocket, ms = 1500): Promise<void> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('open timed out')), ms);
    ws.once('open', () => {
      clearTimeout(timer);
      resolve();
    });
    ws.once('error', (error) => {
      clearTimeout(timer);
      reject(error);
    });
  });
}

function onceClose(ws: WebSocket, ms = 1500): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('close timed out')), ms);
    ws.once('close', (_code, reason) => {
      clearTimeout(timer);
      resolve(Buffer.isBuffer(reason) ? reason : Buffer.from(String(reason ?? '')));
    });
  });
}

async function opened(ws: WebSocket): Promise<boolean> {
  try {
    await onceOpen(ws);
    return true;
  } catch {
    try {
      ws.terminate();
    } catch {
      // The upgrade already failed.
    }
    return false;
  }
}

async function withBridge(
  fn: (bridge: WebSocketBridge, url: string) => Promise<void>,
): Promise<void> {
  // 0.95.0 holds an extension socket until its first state frame or the
  // identify timer. The sockets here send no state frame, so the wait is off.
  const bridge = new WebSocketBridge({ port: 0, handshakeTimeoutMs: 4_000, extensionIdentifyTimeoutMs: 0 });
  await bridge.connect();
  try {
    const port = boundPort(bridge);
    assert.notEqual(port, 7225);
    assert.ok(port > 0);
    await fn(bridge, `ws://127.0.0.1:${port}`);
  } finally {
    bridge.disconnect();
  }
}

function chromeSocket(url: string, secret: string): WebSocket {
  return new WebSocket(url, ['fsb-ext-v1', `fsb-auth.${secret}`], { origin: CHROME_ORIGIN });
}

describe('device socket', { concurrency: false }, () => {
  test('non-loopback hub bind throws', () => {
    assert.throws(
      () => new WebSocketBridge({ host: '0.0.0.0' }),
      (error: unknown) => {
        assert.equal((error as { code?: string }).code, 'BRIDGE_NON_LOOPBACK_BIND');
        return true;
      },
    );
  });

  test('chrome socket uses the extension slot and a second chrome socket replaces only that slot', async () => {
    const { sessionSecret } = seedChrome();
    await withBridge(async (bridge, url) => {
      const first = chromeSocket(url, sessionSecret);
      const second = chromeSocket(url, sessionSecret);
      try {
        assert.equal(await opened(first), true);
        assert.equal(bridge.topology.extensionConnected, true);
        const firstClosed = onceClose(first);
        assert.equal(await opened(second), true);
        await firstClosed;
        assert.equal(first.readyState, WebSocket.CLOSED);
        assert.equal(second.readyState, WebSocket.OPEN);
        assert.equal(bridge.topology.extensionConnected, true);

        const frames = collect(second);
        const pending = bridge.sendAndWait(
          { type: 'mcp:get-page-snapshot', payload: {} },
          { timeout: 1500 },
        );
        await delay(200);
        const snapshot = frames.map(parsedFrame).find((frame) => frame?.type === 'mcp:get-page-snapshot');
        assert.ok(snapshot, 'chrome slot receives the snapshot');
        assert.equal(Object.prototype.hasOwnProperty.call(snapshot, 'device'), false);
        second.send(JSON.stringify({
          id: snapshot.id,
          type: 'mcp:result',
          payload: { success: true },
        }));
        const result = await pending;
        assert.equal(result.success, true);
      } finally {
        first.terminate();
        second.terminate();
      }
    });
  });

  test('relay hello still accepts only agent-spawn in the capabilities array', async () => {
    await withBridge(async (_bridge, url) => {
      const accepted = new WebSocket(url);
      let rejected: WebSocket | null = null;
      try {
        assert.equal(await opened(accepted), true);
        const acceptedFrames = collect(accepted);
        accepted.send(JSON.stringify({
          type: 'relay:hello',
          instanceId: 'relay-agent-spawn',
          capabilities: ['agent-spawn'],
        }));
        await delay(150);
        assert.equal(
          acceptedFrames.map(parsedFrame).some((frame) => frame?.type === 'relay:welcome'),
          true,
        );
        accepted.terminate();

        rejected = new WebSocket(url);
        assert.equal(await opened(rejected), true);
        const rejectedFrames = collect(rejected);
        const closed = onceClose(rejected);
        rejected.send(JSON.stringify({
          type: 'relay:hello',
          instanceId: 'relay-screenshot',
          capabilities: ['screenshot', 'ime', 'notifications'],
        }));
        await closed;
        assert.equal(
          rejectedFrames.map(parsedFrame).some((frame) => frame?.type === 'relay:welcome'),
          false,
        );
        assert.equal(
          rejectedFrames.map(parsedFrame).some((frame) => frame?.type === 'relay:state'),
          false,
        );
      } finally {
        accepted.terminate();
        rejected?.terminate();
      }
    });
  });

  test('unknown pairing token is not a relay and receives no forward traffic', async () => {
    await withBridge(async (_bridge, url) => {
      const ws = new WebSocket(url);
      try {
        assert.equal(await opened(ws), true);
        const frames = collect(ws);
        const closed = onceClose(ws);
        ws.send(JSON.stringify({ type: 'device:pair', payload: { token: 'unknown-token' } }));
        await closed;
        const types = frames.map(parsedFrame).map((frame) => frame?.type).filter(Boolean);
        assert.equal(types.some((type) => String(type).startsWith('mcp:')), false);
        assert.equal(types.includes('relay:state'), false);
      } finally {
        ws.terminate();
      }
    });
  });

  test('authenticated device holds an android slot and receives a server-stamped snapshot', async () => {
    const deviceId = mintId();
    const otherId = mintId();
    const secret = mintSecret();
    writeDevices([
      { deviceId, secret, expiresAt: Date.now() + 60 * 24 * 60 * 60 * 1000 },
      { deviceId: otherId, secret: mintSecret(), expiresAt: Date.now() + 60 * 24 * 60 * 60 * 1000 },
    ]);
    await withBridge(async (bridge, url) => {
      const ws = new WebSocket(url, { origin: `fsb-device://${deviceId}` });
      try {
        assert.equal(await opened(ws), true, 'device origin accepted');
        const withPort = bridge as WebSocketBridge & { listeningPort?: () => number };
        assert.equal(typeof withPort.listeningPort, 'function');
        const frames = collect(ws);
        await delay(80);
        assert.equal(frames.some((frame) => frame.includes('mcp:') || frame.includes('relay:state')), false);
        assert.equal(frames.some((frame) => frame.includes(otherId)), false);
        // An open socket that has not authenticated is not a browser.
        assert.deepEqual(bridge.browserRoster, []);

        ws.send(JSON.stringify({
          type: 'device:auth',
          device: 'client-supplied-device',
          payload: { secret, device: 'payload-supplied-device' },
        }));

        const deadline = Date.now() + 1500;
        while (Date.now() < deadline) {
          if ((bridge.browserRoster ?? []).some((entry) => entry.kind === 'android')) break;
          await delay(20);
        }
        // The phone is one of the browsers: a slot of kind android under its own key.
        const roster = bridge.browserRoster ?? [];
        assert.equal(roster.length, 1);
        const [entry] = roster;
        assert.equal(entry.kind, 'android');
        assert.equal(entry.installInstanceId, deviceId);
        assert.match(entry.key, /^android-[a-z0-9]{8,}$/);
        assert.equal(entry.authorized, true);
        assert.equal(entry.extensionId, null);
        assert.equal(bridge.isConnectedTo(entry.key), true);
        assert.equal(bridge.isConnected, true);
        // It is no extension, so the single-extension view has no attachment to show.
        assert.equal(bridge.topology.extensionAttachment, null);
        assert.equal(bridge.topology.lastExtensionHeartbeatAt, null);
        // Attaching sends the phone nothing: no registration, no relay state,
        // and no list of what a device can do.
        await delay(80);
        assert.deepEqual(frames, []);

        const pending = bridge.sendAndWait(
          {
            type: 'mcp:get-page-snapshot',
            payload: { device: 'payload-supplied-device' },
            device: 'client-supplied-device',
            browser: entry.key,
          },
          { timeout: 1500 },
        );
        const sendDeadline = Date.now() + 1500;
        while (Date.now() < sendDeadline) {
          if (frames.map(parsedFrame).some((frame) => frame?.type === 'mcp:get-page-snapshot')) break;
          await delay(20);
        }
        const snapshot = frames.map(parsedFrame).find((frame) => frame?.type === 'mcp:get-page-snapshot');
        assert.ok(snapshot);
        // The stamp is the server's: the id the socket authenticated as, never one a caller wrote.
        assert.equal(snapshot.device, deviceId);
        assert.notEqual(snapshot.device, 'client-supplied-device');
        assert.notEqual(snapshot.device, 'payload-supplied-device');
        assert.equal((snapshot.payload as Record<string, unknown>).device, undefined);
        assert.equal(Object.prototype.hasOwnProperty.call(snapshot, 'browser'), false);
        assert.equal(snapshot.type.startsWith('mcp:'), true);
        ws.send(JSON.stringify({
          id: snapshot.id,
          type: 'mcp:result',
          payload: { success: true, snapshot: 'tree' },
        }));
        const result = await pending;
        assert.equal(result.success, true);
        // The snapshot is the only frame the phone was sent.
        assert.equal(frames.length, 1);
        assert.equal(frames.some((frame) => frame.includes(otherId)), false);
      } finally {
        ws.terminate();
      }
    });
  });

  test('wrong secret receives no forward traffic and no other device id', async () => {
    const deviceId = mintId();
    const otherId = mintId();
    const secret = mintSecret();
    writeDevices([
      { deviceId, secret, expiresAt: Date.now() + 60 * 24 * 60 * 60 * 1000 },
      { deviceId: otherId, secret: mintSecret(), expiresAt: Date.now() + 60 * 24 * 60 * 60 * 1000 },
    ]);
    await withBridge(async (_bridge, url) => {
      const ws = new WebSocket(url, { origin: `fsb-device://${deviceId}` });
      try {
        assert.equal(await opened(ws), true, 'device origin accepted');
        const frames = collect(ws);
        const closed = onceClose(ws);
        ws.send(JSON.stringify({
          type: 'device:auth',
          payload: { secret: mintSecret(), device: otherId },
        }));
        const reason = await closed;
        const reasonText = reason.toString('utf8');
        const types = frames.map(parsedFrame).map((frame) => frame?.type).filter(Boolean);
        assert.equal(types.some((type) => String(type).startsWith('mcp:')), false);
        assert.equal(types.includes('relay:state'), false);
        assert.equal(frames.some((frame) => frame.includes(otherId)), false);
        assert.equal(reasonText.includes(otherId), false);
        assert.equal(reasonText.includes(secret), false);
        assert.equal(frames.some((frame) => frame.includes(secret)), false);
      } finally {
        ws.terminate();
      }
    });
  });

  test('device socket does not replace the chrome slot', async () => {
    const { sessionSecret } = seedChrome();
    const deviceId = mintId();
    const secret = mintSecret();
    const path = getBridgeAuthPath();
    const parsed = JSON.parse(readFileSync(path, 'utf8')) as Record<string, unknown>;
    const deviceRecord = {
      deviceId,
      secret,
      expiresAt: Date.now() + 60 * 24 * 60 * 60 * 1000,
    };
    parsed.devices = [deviceRecord];
    writeFileSync(path, `${JSON.stringify(parsed)}\n`, 'utf8');
    chmodSync(path, 0o600);
    rememberLocalDevice(deviceRecord);

    await withBridge(async (bridge, url) => {
      const chrome = chromeSocket(url, sessionSecret);
      const device = new WebSocket(url, { origin: `fsb-device://${deviceId}` });
      try {
        assert.equal(await opened(chrome), true);
        assert.equal(bridge.isConnected, true);
        assert.equal(await opened(device), true, 'device origin accepted');
        assert.equal(chrome.readyState, WebSocket.OPEN);
        assert.equal(bridge.topology.extensionConnected, true);
        assert.notEqual(bridge.topology.lastDisconnectReason, 'extension_replaced');

        const phoneFrames = collect(device);
        const chromeFrames = collect(chrome);
        device.send(JSON.stringify({ type: 'device:auth', payload: { secret } }));
        await delay(150);
        assert.equal(bridge.isConnected, true);
        // Two browsers now: the extension where it was, and the phone in a slot of its own.
        const roster = bridge.browserRoster ?? [];
        assert.deepEqual(roster.map((entry) => entry.kind).sort(), ['android', 'chrome']);
        const phone = roster.find((entry) => entry.kind === 'android');
        assert.ok(phone);
        assert.equal(phone.installInstanceId, deviceId);

        // A call that names no browser is still the extension's.
        const unnamed = bridge.sendAndWait({ type: 'mcp:get-page-snapshot', payload: {} }, { timeout: 1500 });
        await delay(100);
        const chromeFrame = chromeFrames.map(parsedFrame).find((entry) => entry?.type === 'mcp:get-page-snapshot');
        assert.ok(chromeFrame);
        assert.equal(phoneFrames.map(parsedFrame).some((entry) => entry?.type === 'mcp:get-page-snapshot'), false);
        chrome.send(JSON.stringify({ id: chromeFrame.id, type: 'mcp:result', payload: { success: true } }));
        assert.equal((await unnamed).success, true);

        // A call that names the phone goes to the phone and not to the extension.
        const pending = bridge.sendAndWait(
          { type: 'mcp:get-page-snapshot', payload: {}, browser: phone.key },
          { timeout: 1500 },
        );
        await delay(100);
        const frame = phoneFrames.map(parsedFrame).find((entry) => entry?.type === 'mcp:get-page-snapshot');
        assert.ok(frame);
        assert.equal(frame.device, deviceId);
        assert.equal(
          chromeFrames.map(parsedFrame).filter((entry) => entry?.type === 'mcp:get-page-snapshot').length,
          1,
        );
        device.send(JSON.stringify({ id: frame.id, type: 'mcp:result', payload: { success: true } }));
        assert.equal((await pending).success, true);
        assert.equal(chrome.readyState, WebSocket.OPEN);
        assert.equal(bridge.topology.extensionConnected, true);
        assert.notEqual(bridge.topology.lastDisconnectReason, 'extension_replaced');
      } finally {
        chrome.terminate();
        device.terminate();
      }
    });
  });
});
