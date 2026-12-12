import './bridge-test-home.js';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { createServer } from 'node:http';
import { connect as netConnect, type Socket } from 'node:net';
import { describe, test } from 'node:test';
import { connect as tlsConnect } from 'node:tls';
import WebSocket, { WebSocketServer } from 'ws';
import { rotateBridgeSessionSecret } from '../src/bridge-auth.js';
import { WebSocketBridge } from '../src/bridge.js';
import { LanListener } from '../src/lan-listener.js';
import { loadOrCreateLanIdentity } from '../src/phone/lan-identity.js';
import { issuePairingToken } from '../src/phone/pair-qr.js';
import { bindDeviceSocket, listBindings, mintPairingToken } from '../src/relay/device-hub.js';
import { seedPhoneState } from './phone-state.js';

// A frame that breaks the WebSocket protocol makes the ws library emit 'error'
// on the socket it came in on. An 'error' event with no listener is thrown,
// and nothing in the server catches it, so the process would end. These tests
// write such a frame by hand, on a raw socket that has completed the upgrade,
// to every place a socket waits before it has proved anything.
//
// An exception nobody catches fails the test run it happens in, so each test
// here fails for that reason alone when the listener is missing.

// One text frame, "hi", with no mask. A client must mask every frame it sends.
const UNMASKED_FRAME = Buffer.from([0x81, 0x02, 0x68, 0x69]);

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function until(check: () => boolean, ms = 1500): Promise<boolean> {
  const deadline = Date.now() + ms;
  while (Date.now() < deadline) {
    if (check()) return true;
    await delay(20);
  }
  return check();
}

/** A text frame as a client must send it: masked. For text under 126 bytes. */
function maskedText(text: string): Buffer {
  const payload = Buffer.from(text, 'utf8');
  assert.ok(payload.length < 126);
  const mask = randomBytes(4);
  const frame = Buffer.alloc(6 + payload.length);
  frame[0] = 0x81;
  frame[1] = 0x80 | payload.length;
  mask.copy(frame, 2);
  for (let index = 0; index < payload.length; index += 1) {
    frame[6 + index] = payload[index] ^ mask[index % 4];
  }
  return frame;
}

/**
 * A raw socket that has completed a WebSocket upgrade, so it can write bytes
 * no client library would. With an origin it upgrades as a browser's
 * extension does.
 */
async function rawUpgrade(port: number, secure: boolean, origin?: string): Promise<Socket> {
  const socket: Socket = secure
    ? tlsConnect({ port, host: '127.0.0.1', rejectUnauthorized: false })
    : netConnect({ port, host: '127.0.0.1' });
  socket.on('error', () => {
    // A reset is one of the ways the server may end it.
  });
  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('connect timed out')), 1500);
    socket.once(secure ? 'secureConnect' : 'connect', () => {
      clearTimeout(timer);
      resolve();
    });
  });
  const answered = new Promise<string>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('the upgrade was not answered')), 1500);
    let head = '';
    const onData = (chunk: Buffer): void => {
      head += chunk.toString('latin1');
      if (!head.includes('\r\n\r\n')) return;
      clearTimeout(timer);
      socket.off('data', onData);
      resolve(head);
    };
    socket.on('data', onData);
  });
  socket.write([
    'GET / HTTP/1.1',
    `Host: 127.0.0.1:${port}`,
    'Upgrade: websocket',
    'Connection: Upgrade',
    `Sec-WebSocket-Key: ${randomBytes(16).toString('base64')}`,
    'Sec-WebSocket-Version: 13',
    ...(origin ? [`Origin: ${origin}`] : []),
    '',
    '',
  ].join('\r\n'));
  assert.match(await answered, /^HTTP\/1\.1 101 /);
  return socket;
}

/** Whether the server ended the connection within the time given. */
function endedWithin(socket: Socket, ms = 1500): Promise<boolean> {
  if (socket.destroyed) return Promise.resolve(true);
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(false), ms);
    socket.once('close', () => {
      clearTimeout(timer);
      resolve(true);
    });
  });
}

/** Pairs a phone stand-in with a fresh code and resolves with the device id it was given. */
async function pair(url: string, dial: string): Promise<{ ws: WebSocket; deviceId: string }> {
  const code = issuePairingToken({ now: Date.now(), dial });
  const ws = new WebSocket(url, { rejectUnauthorized: false });
  ws.on('error', () => {});
  const frames: Array<Record<string, unknown>> = [];
  ws.on('message', (data) => {
    frames.push(JSON.parse(typeof data === 'string' ? data : data.toString()) as Record<string, unknown>);
  });
  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('open timed out')), 1500);
    ws.once('open', () => {
      clearTimeout(timer);
      resolve();
    });
  });
  ws.send(JSON.stringify({ type: 'device:pair', payload: { token: code.token } }));
  assert.equal(await until(() => frames.some((frame) => frame.type === 'device:paired')), true, 'the pairing was answered');
  const paired = frames.find((frame) => frame.type === 'device:paired') as { payload: { deviceId: string } };
  return { ws, deviceId: paired.payload.deviceId };
}

function phoneKeys(bridge: WebSocketBridge): Array<string | null> {
  return (bridge.browserRoster ?? []).filter((entry) => entry.kind === 'android').map((entry) => entry.installInstanceId);
}

describe('a frame that breaks the protocol', { concurrency: false }, () => {
  test('on the Wi-Fi listener, from a peer that has proved nothing, closes that socket and the listener goes on pairing', async () => {
    rotateBridgeSessionSecret();
    seedPhoneState([]);
    const identity = loadOrCreateLanIdentity();
    const hub = new WebSocketBridge({ port: 0, handshakeTimeoutMs: 4_000 });
    await hub.connect();
    const listener = new LanListener({ hub });
    await listener.start({ host: '127.0.0.1', port: 0, tls: { key: identity.keyPem, cert: identity.certPem } });
    const port = listener.listeningPort();
    let stranger: Socket | null = null;
    let phone: WebSocket | null = null;
    try {
      stranger = await rawUpgrade(port, true);
      const ended = endedWithin(stranger);
      stranger.write(UNMASKED_FRAME);
      assert.equal(await ended, true, 'the socket was dropped, not left to a closing handshake');
      assert.deepEqual(phoneKeys(hub), []);

      // The server is still here: a phone with a good code pairs on the same listener.
      const paired = await pair(`wss://127.0.0.1:${port}`, `wss://127.0.0.1:${port}`);
      phone = paired.ws;
      assert.equal(await until(() => phoneKeys(hub).includes(paired.deviceId)), true);
    } finally {
      stranger?.destroy();
      phone?.terminate();
      await listener.close();
      hub.disconnect();
    }
  });

  test('on the Wi-Fi listener, after a pairing code was refused, does no more than close the socket that is already closing', async () => {
    rotateBridgeSessionSecret();
    seedPhoneState([]);
    const hub = new WebSocketBridge({ port: 0, handshakeTimeoutMs: 4_000 });
    await hub.connect();
    const listener = new LanListener({ hub });
    await listener.start({ host: '127.0.0.1', port: 0 });
    const port = listener.listeningPort();
    let stranger: Socket | null = null;
    let phone: WebSocket | null = null;
    try {
      stranger = await rawUpgrade(port, false);
      const ended = endedWithin(stranger);
      // Refused: the listener answers with a close frame and waits for one back.
      stranger.write(maskedText(JSON.stringify({ type: 'device:pair', payload: { token: 'not-a-code' } })));
      await delay(100);
      stranger.write(UNMASKED_FRAME);
      assert.equal(await ended, true);
      assert.deepEqual(phoneKeys(hub), []);

      // The listener was started without TLS and is dialled in the clear. The code is a Wi-Fi code all the same.
      const paired = await pair(`ws://127.0.0.1:${port}`, `wss://127.0.0.1:${port}`);
      phone = paired.ws;
      assert.equal(await until(() => phoneKeys(hub).includes(paired.deviceId)), true);
    } finally {
      stranger?.destroy();
      phone?.terminate();
      await listener.close();
      hub.disconnect();
    }
  });

  test('on the hub port, from a socket with no Origin that has not said what it is, closes that socket and the hub goes on', async () => {
    rotateBridgeSessionSecret();
    seedPhoneState([]);
    const hub = new WebSocketBridge({ port: 0, handshakeTimeoutMs: 4_000 });
    await hub.connect();
    const port = hub.listeningPort();
    let stranger: Socket | null = null;
    let refused: Socket | null = null;
    let phone: WebSocket | null = null;
    let relay: WebSocketBridge | null = null;
    try {
      stranger = await rawUpgrade(port, false);
      const ended = endedWithin(stranger);
      stranger.write(UNMASKED_FRAME);
      assert.equal(await ended, true, 'the socket was dropped, not left to a closing handshake');

      // The same after a pairing code was refused there, while the socket is closing.
      refused = await rawUpgrade(port, false);
      const refusedEnded = endedWithin(refused);
      refused.write(maskedText(JSON.stringify({ type: 'device:pair', payload: { token: 'not-a-code' } })));
      await delay(100);
      refused.write(UNMASKED_FRAME);
      assert.equal(await refusedEnded, true);
      assert.equal(hub.currentMode, 'hub');
      assert.deepEqual(phoneKeys(hub), []);

      // The hub still takes a phone with a good code, and a second server process as a relay.
      const paired = await pair(`ws://127.0.0.1:${port}`, `ws://127.0.0.1:${port}`);
      phone = paired.ws;
      assert.equal(await until(() => phoneKeys(hub).includes(paired.deviceId)), true);
      relay = new WebSocketBridge({ port });
      await relay.connect();
      assert.equal(relay.currentMode, 'relay');
      assert.equal(hub.topology.relayCount, 1);
    } finally {
      stranger?.destroy();
      refused?.destroy();
      phone?.terminate();
      relay?.disconnect();
      hub.disconnect();
    }
  });

  test('from a phone that paired on the hub port drops that phone and nothing else', async () => {
    rotateBridgeSessionSecret();
    seedPhoneState([]);
    const hub = new WebSocketBridge({ port: 0, handshakeTimeoutMs: 4_000 });
    await hub.connect();
    const port = hub.listeningPort();
    let raw: Socket | null = null;
    let other: WebSocket | null = null;
    try {
      const paired = await pair(`ws://127.0.0.1:${port}`, `ws://127.0.0.1:${port}`);
      other = paired.ws;
      assert.equal(await until(() => phoneKeys(hub).includes(paired.deviceId)), true);

      // A second phone pairs on a raw socket, then breaks the protocol.
      const code = issuePairingToken({ now: Date.now(), dial: `ws://127.0.0.1:${port}` });
      raw = await rawUpgrade(port, false);
      raw.on('data', () => {
        // The device:paired frame. Its content is not what this test is about.
      });
      raw.write(maskedText(JSON.stringify({ type: 'device:pair', payload: { token: code.token } })));
      assert.equal(await until(() => phoneKeys(hub).length === 2), true, 'the second phone holds a slot');
      const ended = endedWithin(raw);
      raw.write(UNMASKED_FRAME);
      assert.equal(await ended, true);
      assert.equal(await until(() => phoneKeys(hub).length === 1), true, 'its slot went with its socket');
      assert.deepEqual(phoneKeys(hub), [paired.deviceId]);
      assert.equal(other.readyState, WebSocket.OPEN);
    } finally {
      raw?.destroy();
      other?.terminate();
      hub.disconnect();
    }
  });
});

describe('a frame that breaks the protocol, at the limit of browsers', { concurrency: false }, () => {
  const MAX_SLOTS = 16;
  const EXTENSION_ORIGIN = 'chrome-extension://abcdefghijklmnopabcdefghijklmnop';

  test('from an extension socket the hub refused because every slot is taken, closes that socket and the hub goes on', async () => {
    rotateBridgeSessionSecret();
    const records = Array.from({ length: MAX_SLOTS }, () => ({
      deviceId: randomBytes(16).toString('base64url'),
      secret: randomBytes(32).toString('base64url'),
      expiresAt: Date.now() + 60_000,
    }));
    seedPhoneState(records);
    const hub = new WebSocketBridge({ port: 0, handshakeTimeoutMs: 4_000 });
    await hub.connect();
    const port = hub.listeningPort();
    const phones: WebSocket[] = [];
    let refused: Socket | null = null;
    try {
      // Sixteen phones hold the sixteen slots.
      for (const record of records) {
        const phone = new WebSocket(`ws://127.0.0.1:${port}`, { origin: `fsb-device://${record.deviceId}` });
        phone.on('error', () => {});
        phones.push(phone);
        await new Promise<void>((resolve, reject) => {
          const timer = setTimeout(() => reject(new Error('open timed out')), 1500);
          phone.once('open', () => {
            clearTimeout(timer);
            resolve();
          });
        });
        phone.send(JSON.stringify({ id: 'auth', type: 'device:auth', payload: { secret: record.secret } }));
      }
      assert.equal(await until(() => phoneKeys(hub).length === MAX_SLOTS), true, 'every slot is taken');

      // An extension upgrades, is refused at the limit with a close frame, and
      // then breaks the protocol while the hub waits for its close frame back.
      refused = await rawUpgrade(port, false, EXTENSION_ORIGIN);
      const ended = endedWithin(refused);
      await delay(100);
      assert.equal(
        hub.refusedBrowsers.some((refusal) => refusal.reason === 'browser_limit_reached'),
        true,
        'the extension was refused at the limit',
      );
      refused.write(UNMASKED_FRAME);
      assert.equal(await ended, true, 'the socket was dropped');

      // The hub is still here, with every phone it held.
      assert.equal(hub.currentMode, 'hub');
      assert.equal(phoneKeys(hub).length, MAX_SLOTS);
      assert.equal(phones.every((phone) => phone.readyState === WebSocket.OPEN), true);
    } finally {
      refused?.destroy();
      for (const phone of phones) phone.terminate();
      hub.disconnect();
    }
  });
});

describe('a frame that breaks the protocol, on the relay that faces the internet', { concurrency: false }, () => {
  /** The relay's device endpoint as deploy/fsb-server mounts it: every upgraded socket goes to bindDeviceSocket. */
  async function deviceEndpoint(): Promise<{ port: number; close: () => Promise<void> }> {
    const server = createServer();
    const sockets = new WebSocketServer({ server });
    sockets.on('connection', (ws) => bindDeviceSocket(ws));
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
    return {
      port: (server.address() as { port: number }).port,
      close: async () => {
        for (const client of sockets.clients) client.terminate();
        await new Promise<void>((resolve) => sockets.close(() => resolve()));
        await new Promise<void>((resolve) => server.close(() => resolve()));
      },
    };
  }

  test('from a peer that has proved nothing, and from a device that has paired, closes that socket and the relay goes on', async () => {
    const owner = `owner-${randomBytes(6).toString('hex')}`;
    const endpoint = await deviceEndpoint();
    let stranger: Socket | null = null;
    let refused: Socket | null = null;
    let device: Socket | null = null;
    try {
      // Before any frame of its own.
      stranger = await rawUpgrade(endpoint.port, false);
      const strangerEnded = endedWithin(stranger);
      stranger.write(UNMASKED_FRAME);
      assert.equal(await strangerEnded, true, 'the socket was dropped');

      // After a pairing code was refused, while the socket is closing.
      refused = await rawUpgrade(endpoint.port, false);
      const refusedEnded = endedWithin(refused);
      refused.write(maskedText(JSON.stringify({ type: 'device:pair', payload: { token: 'not-a-code' } })));
      await delay(100);
      refused.write(UNMASKED_FRAME);
      assert.equal(await refusedEnded, true);

      // A device pairs on a raw socket, is attached, and then breaks the protocol.
      const { token } = mintPairingToken(owner, 'Test phone');
      device = await rawUpgrade(endpoint.port, false);
      device.on('data', () => {
        // The device:paired frame. Its content is not what this test is about.
      });
      device.write(maskedText(JSON.stringify({ type: 'device:pair', payload: { token } })));
      assert.equal(await until(() => listBindings(owner).some((binding) => binding.connected)), true, 'the device attached');
      const deviceEnded = endedWithin(device);
      device.write(UNMASKED_FRAME);
      assert.equal(await deviceEnded, true);
      assert.equal(await until(() => listBindings(owner).every((binding) => !binding.connected)), true, 'its binding has no socket');
      assert.equal(listBindings(owner).length, 1, 'and is still a binding');

      // The relay is still here: another upgrade is answered.
      const again = await rawUpgrade(endpoint.port, false);
      again.destroy();
    } finally {
      stranger?.destroy();
      refused?.destroy();
      device?.destroy();
      await endpoint.close();
    }
  });
});
