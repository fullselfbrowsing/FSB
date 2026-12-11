import './bridge-test-home.js';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { describe, test } from 'node:test';
import WebSocket, { WebSocketServer } from 'ws';
import {
  readBridgeAuthState,
  resetBridgePairing,
  saveBridgeAuthState,
  type DeviceRecord,
} from '../src/bridge-auth.js';
import { WebSocketBridge, type WebSocketBridgeOptions } from '../src/bridge.js';
import { BROWSER_KEY_PATTERN, browserKeyCandidates } from '../src/browser-routing.js';
import { LanListener } from '../src/lan-listener.js';
import { consumePairingToken, issuePairingToken } from '../src/phone/pair-qr.js';
import type { BrowserRosterEntry } from '../src/types.js';

// A paired phone as a slot of kind android in the hub's own slots map, shown
// with fake phone sockets. A fake phone connects the way the app does: an
// Origin of fsb-device://<device id> and device:auth as its first frame, or no
// Origin and device:pair.

const SIXTY_DAYS_MS = 60 * 24 * 60 * 60 * 1000;
const MAX_SLOTS = 16;

type Frame = Record<string, unknown>;

function mintDeviceId(): string {
  return randomBytes(16).toString('base64url');
}

function mintSecret(): string {
  return randomBytes(32).toString('base64url');
}

function device(deviceId: string = mintDeviceId(), expiresAt: number = Date.now() + SIXTY_DAYS_MS): DeviceRecord {
  return { deviceId, secret: mintSecret(), expiresAt };
}

/**
 * A fresh pairing file: a new session secret, no pinned extension, no pairing
 * code, and exactly these phone bindings.
 */
function seed(devices: DeviceRecord[] = []): { sessionSecret: string } {
  const state = resetBridgePairing();
  saveBridgeAuthState({ ...state, devices, pairingTokens: [] });
  return { sessionSecret: state.sessionSecret };
}

/** The frame the app sends first on a paired phone's socket. */
function authFrame(record: Pick<DeviceRecord, 'deviceId' | 'secret'>): Frame {
  return {
    id: 'auth',
    type: 'device:auth',
    payload: { secret: record.secret, origin: `fsb-device://${record.deviceId}` },
  };
}

/** The frame the app sends first when it pairs with a scanned code. */
function pairFrame(token: string): Frame {
  return { id: 'pair', type: 'device:pair', payload: { token } };
}

/** A WebSocket client that keeps every frame it is sent and how it was closed. */
class Peer {
  readonly frames: Frame[] = [];
  readonly opened: Promise<boolean>;
  private readonly closure: Promise<{ code: number; reason: string }>;
  private taken = new Set<Frame>();
  private waiters: Array<{ match: (frame: Frame) => boolean; resolve: (frame: Frame) => void }> = [];

  constructor(readonly socket: WebSocket) {
    socket.on('message', (data) => {
      const frame = JSON.parse(typeof data === 'string' ? data : data.toString()) as Frame;
      this.frames.push(frame);
      const index = this.waiters.findIndex((waiter) => waiter.match(frame));
      if (index >= 0) {
        const [waiter] = this.waiters.splice(index, 1);
        waiter.resolve(frame);
      }
    });
    // A refused upgrade is reported by `opened`; nothing else listens.
    socket.on('error', () => {});
    this.opened = new Promise<boolean>((resolve) => {
      const timer = setTimeout(() => resolve(false), 2_000);
      const settle = (value: boolean) => (): void => {
        clearTimeout(timer);
        resolve(value);
      };
      socket.once('open', settle(true));
      socket.once('close', settle(false));
    });
    this.closure = new Promise((resolve) => {
      socket.once('close', (code: number, reason: Buffer) => resolve({ code, reason: reason.toString('utf8') }));
    });
  }

  /** How the socket was closed. Fails when it is still open after `ms`, so a missing close is a failure and not a hang. */
  whenClosed(ms = 2_000): Promise<{ code: number; reason: string }> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const late = new Promise<never>((_resolve, reject) => {
      timer = setTimeout(() => reject(new Error('the socket was not closed')), ms);
    });
    return Promise.race([this.closure, late]).finally(() => clearTimeout(timer));
  }

  send(frame: Frame): void {
    this.socket.send(JSON.stringify(frame));
  }

  /** The first matching frame not yet taken, whether it already arrived or is still to come. */
  take(match: (frame: Frame) => boolean, ms = 2_000): Promise<Frame> {
    const found = this.frames.find((frame) => !this.taken.has(frame) && match(frame));
    if (found) {
      this.taken.add(found);
      return Promise.resolve(found);
    }
    return new Promise<Frame>((resolve, reject) => {
      const waiter = {
        match,
        resolve: (frame: Frame): void => {
          clearTimeout(timer);
          this.taken.add(frame);
          resolve(frame);
        },
      };
      const timer = setTimeout(() => {
        const index = this.waiters.indexOf(waiter);
        if (index >= 0) this.waiters.splice(index, 1);
        reject(new Error('expected frame was not received'));
      }, ms);
      this.waiters.push(waiter);
    });
  }

  /**
   * One round trip on the transport: a WebSocket ping the server's socket
   * answers by itself. A server reads a socket's frames in order and writes to
   * it in order, so once this resolves the server has handled every frame this
   * socket sent before it, and everything it wrote to this socket in doing so
   * has arrived. It needs nothing from the code under test.
   */
  settle(ms = 2_000): Promise<void> {
    const mark = randomBytes(8);
    return new Promise<void>((resolve, reject) => {
      const onPong = (data: Buffer): void => {
        if (!data.equals(mark)) return;
        clearTimeout(timer);
        this.socket.off('pong', onPong);
        resolve();
      };
      const timer = setTimeout(() => {
        this.socket.off('pong', onPong);
        reject(new Error('the socket did not answer a ping'));
      }, ms);
      this.socket.on('pong', onPong);
      this.socket.ping(mark);
    });
  }
}

interface Hub {
  bridge: WebSocketBridge;
  port: number;
  /** A socket to the hub port. A device id goes in the Origin; null sends no Origin. */
  dial(deviceId: string | null, protocols?: string[]): Peer;
  /** Connects the way a paired phone does and returns once the hub has handled its first frame. */
  attach(record: DeviceRecord): Promise<Peer>;
  /** Keeps a socket opened elsewhere so it is torn down with the hub. */
  track(socket: WebSocket): void;
  phones(): BrowserRosterEntry[];
}

async function withHub(fn: (hub: Hub) => Promise<void>, options: WebSocketBridgeOptions = {}): Promise<void> {
  const bridge = new WebSocketBridge({ port: 0, ...options });
  const sockets: WebSocket[] = [];
  await bridge.connect();
  try {
    assert.equal(bridge.currentMode, 'hub');
    const port = bridge.listeningPort();
    assert.ok(port > 0);

    const dial = (deviceId: string | null, protocols: string[] = []): Peer => {
      const socket = new WebSocket(
        `ws://127.0.0.1:${port}`,
        protocols,
        deviceId === null ? {} : { origin: `fsb-device://${deviceId}` },
      );
      sockets.push(socket);
      return new Peer(socket);
    };
    const phones = (): BrowserRosterEntry[] =>
      (bridge.browserRoster ?? []).filter((entry) => entry.kind === 'android');
    const attach = async (record: DeviceRecord): Promise<Peer> => {
      const phone = dial(record.deviceId);
      assert.equal(await phone.opened, true, 'a device Origin is accepted for upgrade');
      phone.send(authFrame(record));
      await phone.settle();
      assert.ok(
        phones().some((entry) => entry.installInstanceId === record.deviceId),
        'the phone holds a slot',
      );
      return phone;
    };

    await fn({ bridge, port, dial, attach, track: (socket) => void sockets.push(socket), phones });
  } finally {
    bridge.disconnect();
    for (const socket of sockets) socket.terminate();
  }
}

describe('phone slot entry', { concurrency: false }, () => {
  test('device:auth with the stored secret makes one android roster entry', async () => {
    const record = device('AbC-dEf_GhIjKlMnOpQrSt');
    seed([record]);
    await withHub(async (hub) => {
      assert.deepEqual(hub.bridge.browserRoster, []);
      const phone = await hub.attach(record);

      const roster = hub.bridge.browserRoster;
      assert.ok(roster);
      assert.equal(roster.length, 1);
      const [entry] = roster;
      assert.equal(entry.key, 'android-abcdefgh');
      assert.equal(entry.key, browserKeyCandidates('android', null, record.deviceId)[0]);
      assert.match(entry.key, BROWSER_KEY_PATTERN);
      assert.equal(Number.isSafeInteger(entry.connectedAt), true);
      assert.deepEqual(entry, {
        key: 'android-abcdefgh',
        kind: 'android',
        extensionId: null,
        extensionVersion: null,
        installInstanceId: record.deviceId,
        windows: null,
        authorized: true,
        focusedAt: null,
        connectedAt: entry.connectedAt,
        since: entry.connectedAt,
        link: 'usb',
      });
      assert.equal(hub.bridge.isConnectedTo(entry.key), true);

      // A phone is no extension: the single-extension views stay empty.
      assert.equal(hub.bridge.topology.extensionAttachment, null);
      assert.equal(hub.bridge.topology.lastExtensionHeartbeatAt, null);

      // Attaching sends the phone nothing.
      await phone.settle();
      assert.deepEqual(phone.frames, []);
      assert.equal(phone.socket.readyState, WebSocket.OPEN);
    });
  });

  test('a wrong secret, or a device nobody paired, is closed with 1008 and sent nothing', async () => {
    const record = device();
    const other = device();
    seed([record, other]);
    await withHub(async (hub) => {
      const wrong = hub.dial(record.deviceId);
      assert.equal(await wrong.opened, true);
      wrong.send(authFrame({ deviceId: record.deviceId, secret: mintSecret() }));
      const wrongClose = await wrong.whenClosed();
      assert.equal(wrongClose.code, 1008);
      assert.deepEqual(wrong.frames, []);
      assert.equal(wrongClose.reason.includes(record.secret), false);
      assert.equal(wrongClose.reason.includes(other.deviceId), false);
      assert.deepEqual(hub.bridge.browserRoster, []);

      // The right secret of another paired device does not open this one.
      const borrowed = hub.dial(record.deviceId);
      assert.equal(await borrowed.opened, true);
      borrowed.send(authFrame({ deviceId: record.deviceId, secret: other.secret }));
      assert.equal((await borrowed.whenClosed()).code, 1008);
      assert.deepEqual(borrowed.frames, []);

      const stranger = hub.dial(mintDeviceId());
      assert.equal(await stranger.opened, true);
      stranger.send(authFrame({ deviceId: 'ignored', secret: record.secret }));
      assert.equal((await stranger.whenClosed()).code, 1008);
      assert.deepEqual(stranger.frames, []);

      assert.deepEqual(hub.bridge.browserRoster, []);
      assert.equal(hub.bridge.topology.relayCount, 0);
    });
  });

  test('an expired binding is closed with 1008', async () => {
    const expired = device(mintDeviceId(), Date.now() - 1_000);
    seed([expired]);
    await withHub(async (hub) => {
      const phone = hub.dial(expired.deviceId);
      assert.equal(await phone.opened, true);
      phone.send(authFrame(expired));
      assert.equal((await phone.whenClosed()).code, 1008);
      assert.deepEqual(phone.frames, []);
      assert.deepEqual(hub.bridge.browserRoster, []);
    });
  });

  test('a device Origin whose first frame is not device:auth is closed and makes no slot', async () => {
    const record = device();
    seed([record]);
    await withHub(async (hub) => {
      const live = issuePairingToken({ now: Date.now(), dial: `ws://127.0.0.1:${hub.port}` });
      const firstFrames: Array<Frame | string> = [
        { id: `ping-${Date.now()}`, type: 'mcp:ping', payload: { ts: Date.now() } },
        { type: 'relay:hello', instanceId: 'not-a-relay' },
        { id: 'r1', type: 'mcp:result', payload: { success: true, secret: record.secret } },
        pairFrame(live.token),
        { type: 'device:auth' },
        'not json',
        '[]',
      ];
      for (const first of firstFrames) {
        const phone = hub.dial(record.deviceId);
        assert.equal(await phone.opened, true);
        phone.socket.send(typeof first === 'string' ? first : JSON.stringify(first));
        assert.equal((await phone.whenClosed()).code, 1008, JSON.stringify(first));
        assert.deepEqual(phone.frames, []);
      }
      assert.deepEqual(hub.bridge.browserRoster, []);
      assert.equal(hub.bridge.topology.relayCount, 0);
      // The code was not spent by a socket that named a device.
      assert.equal(consumePairingToken({ token: live.token, now: Date.now() }).ok, true);
    });
  });

  test('a device Origin that sends nothing is closed when the handshake time is up', async () => {
    const record = device();
    seed([record]);
    await withHub(async (hub) => {
      const silent = hub.dial(record.deviceId);
      assert.equal(await silent.opened, true);
      assert.equal((await silent.whenClosed()).code, 1008);
      assert.deepEqual(silent.frames, []);
      assert.deepEqual(hub.bridge.browserRoster, []);
    }, { handshakeTimeoutMs: 80 });
  });

  test('device:pair with a live code is answered with device:paired once, and the secret then authenticates', async () => {
    seed();
    await withHub(async (hub) => {
      const issued = issuePairingToken({ now: Date.now(), dial: `ws://127.0.0.1:${hub.port}` });
      const pairing = hub.dial(null);
      assert.equal(await pairing.opened, true);
      pairing.send(pairFrame(issued.token));

      const paired = await pairing.take((frame) => frame.type === 'device:paired');
      assert.deepEqual(Object.keys(paired).sort(), ['payload', 'type']);
      const body = paired.payload as { deviceId: string; secret: string; expiresAt: number };
      assert.deepEqual(Object.keys(body).sort(), ['deviceId', 'expiresAt', 'secret']);
      assert.match(body.deviceId, /^[A-Za-z0-9_-]{22}$/);
      assert.match(body.secret, /^[A-Za-z0-9_-]{43}$/);
      assert.ok(body.expiresAt > Date.now() + SIXTY_DAYS_MS - 60_000);
      await pairing.settle();
      assert.equal(pairing.frames.length, 1);

      // The binding is stored, and the pairing socket holds the slot.
      const stored = readBridgeAuthState()?.devices?.find((entry) => entry.deviceId === body.deviceId);
      assert.equal(stored?.secret, body.secret);
      assert.equal(stored?.expiresAt, body.expiresAt);
      const [entry] = hub.phones();
      assert.equal(hub.phones().length, 1);
      assert.equal(entry.installInstanceId, body.deviceId);
      assert.equal(entry.link, 'usb');
      assert.equal(entry.authorized, true);

      // The same code on a second socket is refused.
      const again = hub.dial(null);
      assert.equal(await again.opened, true);
      again.send(pairFrame(issued.token));
      assert.equal((await again.whenClosed()).code, 1008);
      assert.deepEqual(again.frames, []);
      assert.equal(hub.phones().length, 1);

      // What the app does next: a new socket that names the device and proves
      // the secret. It takes the slot over and the pairing socket is closed.
      const phone = await hub.attach({ deviceId: body.deviceId, secret: body.secret, expiresAt: body.expiresAt });
      await pairing.whenClosed();
      assert.equal(hub.phones().length, 1);
      assert.equal(hub.phones()[0].key, entry.key);
      assert.equal(phone.socket.readyState, WebSocket.OPEN);
      assert.deepEqual(phone.frames, []);
    });
  });

  test('an unknown code is closed with 1008, is not a relay, and is sent nothing', async () => {
    seed();
    await withHub(async (hub) => {
      for (const frame of [pairFrame('unknown-token-unknown-token'), { type: 'device:pair' }, pairFrame('')]) {
        const socket = hub.dial(null);
        assert.equal(await socket.opened, true);
        socket.send(frame);
        assert.equal((await socket.whenClosed()).code, 1008);
        assert.deepEqual(socket.frames, []);
      }
      assert.equal(hub.bridge.topology.relayCount, 0);
      assert.deepEqual(hub.bridge.browserRoster, []);
      assert.equal(readBridgeAuthState()?.devices?.length ?? 0, 0);
    });
  });

  test('an expired code is closed with 1008 and pairs nothing', async () => {
    seed();
    await withHub(async (hub) => {
      const stale = issuePairingToken({ now: Date.now() - 61_000, dial: `ws://127.0.0.1:${hub.port}` });
      const socket = hub.dial(null);
      assert.equal(await socket.opened, true);
      socket.send(pairFrame(stale.token));
      assert.equal((await socket.whenClosed()).code, 1008);
      assert.deepEqual(socket.frames, []);
      assert.deepEqual(hub.bridge.browserRoster, []);
      assert.equal(readBridgeAuthState()?.devices?.length ?? 0, 0);
    });
  });

  test('attachAuthenticatedDevice needs an authenticated identity and makes a wifi entry', async () => {
    const record = device();
    seed([record]);
    const side = new WebSocketServer({ host: '127.0.0.1', port: 0 });
    await new Promise<void>((resolve) => side.once('listening', () => resolve()));
    try {
      await withHub(async (hub) => {
        // A socket another server of this process accepted, as the Wi-Fi listener's are.
        const accepted = new Promise<WebSocket>((resolve) => side.once('connection', (socket) => resolve(socket)));
        const client = new WebSocket(`ws://127.0.0.1:${(side.address() as { port: number }).port}`);
        hub.track(client);
        const phone = new Peer(client);
        assert.equal(await phone.opened, true);
        const serverSocket = await accepted;

        const attach = hub.bridge.attachAuthenticatedDevice.bind(hub.bridge) as (
          socket: WebSocket,
          identity: { authenticated: boolean; deviceId: unknown },
        ) => void;
        assert.throws(
          () => attach(serverSocket, { authenticated: false, deviceId: record.deviceId }),
          { message: 'identity is not authenticated' },
        );
        assert.throws(
          () => attach(serverSocket, { authenticated: true, deviceId: 'short' }),
          { message: 'identity is not authenticated' },
        );
        assert.throws(
          () => attach(serverSocket, { authenticated: true, deviceId: 42 }),
          { message: 'identity is not authenticated' },
        );
        assert.deepEqual(hub.bridge.browserRoster, []);
        assert.equal(serverSocket.readyState, WebSocket.OPEN);

        attach(serverSocket, { authenticated: true, deviceId: record.deviceId });
        const [entry] = hub.phones();
        assert.equal(hub.phones().length, 1);
        assert.equal(entry.kind, 'android');
        assert.equal(entry.key, browserKeyCandidates('android', null, record.deviceId)[0]);
        assert.equal(entry.installInstanceId, record.deviceId);
        assert.equal(entry.link, 'wifi');
        assert.equal(entry.authorized, true);
        assert.equal(hub.bridge.isConnectedTo(entry.key), true);
        await phone.settle();
        assert.deepEqual(phone.frames, []);
      });
    } finally {
      await new Promise<void>((resolve) => side.close(() => resolve()));
    }
  });

  test('a phone that pairs and authenticates through the Wi-Fi listener is a wifi entry', async () => {
    seed();
    await withHub(async (hub) => {
      const listener = new LanListener({ hub: hub.bridge });
      await listener.start({ host: '127.0.0.1', port: 0 });
      try {
        const url = `ws://127.0.0.1:${listener.listeningPort()}`;
        const issued = issuePairingToken({ now: Date.now(), dial: url });
        const pairingSocket = new WebSocket(url);
        hub.track(pairingSocket);
        const pairing = new Peer(pairingSocket);
        assert.equal(await pairing.opened, true);
        pairing.send(pairFrame(issued.token));
        const paired = await pairing.take((frame) => frame.type === 'device:paired');
        const body = paired.payload as { deviceId: string; secret: string };

        const [entry] = hub.phones();
        assert.equal(hub.phones().length, 1);
        assert.equal(entry.installInstanceId, body.deviceId);
        assert.equal(entry.link, 'wifi');

        // The listener finds the device by its secret; its sockets carry no Origin.
        const authedSocket = new WebSocket(url);
        hub.track(authedSocket);
        const authed = new Peer(authedSocket);
        assert.equal(await authed.opened, true);
        authed.send({ id: 'auth', type: 'device:auth', payload: { secret: body.secret } });
        await authed.settle();
        await pairing.whenClosed();
        assert.equal(hub.phones().length, 1);
        assert.equal(hub.phones()[0].key, entry.key);
        assert.equal(hub.phones()[0].link, 'wifi');
        assert.equal(authed.socket.readyState, WebSocket.OPEN);
        assert.deepEqual(authed.frames, []);
      } finally {
        await listener.close();
      }
    });
  });

  test('the same device connecting again takes its slot over under the same key', async () => {
    const record = device();
    seed([record]);
    await withHub(async (hub) => {
      const first = await hub.attach(record);
      const [before] = hub.phones();

      const second = await hub.attach(record);
      await first.whenClosed();
      assert.equal(hub.phones().length, 1);
      assert.equal(hub.phones()[0].key, before.key);
      assert.equal(hub.phones()[0].link, 'usb');
      assert.equal(second.socket.readyState, WebSocket.OPEN);
      assert.equal(hub.bridge.isConnectedTo(before.key), true);

      // The slot's socket is the new one: a call that names the phone arrives
      // there. The call is left open; the hub ends it when it shuts down.
      const call = hub.bridge.sendAndWait(
        { type: 'mcp:get-tabs', payload: {}, browser: before.key },
        { timeout: 2_000 },
      );
      call.catch(() => {});
      await second.take((candidate) => candidate.type === 'mcp:get-tabs');
      assert.equal(first.frames.some((candidate) => candidate.type === 'mcp:get-tabs'), false);
    });
  });

  test('two device ids that share their first 8 compacted characters get two keys, the second longer', async () => {
    const first = device('AbCdEfGh-0001-xyzQRSTU');
    const second = device('abcdefgh_0002_XYZqrstu');
    seed([first, second]);
    await withHub(async (hub) => {
      const firstPhone = await hub.attach(first);
      await hub.attach(second);

      const keyOf = (record: DeviceRecord): string | undefined =>
        hub.phones().find((entry) => entry.installInstanceId === record.deviceId)?.key;
      assert.equal(hub.phones().length, 2);
      assert.equal(keyOf(first), 'android-abcdefgh');
      assert.equal(keyOf(second), 'android-abcdefgh0002');
      assert.equal(keyOf(second), browserKeyCandidates('android', null, second.deviceId)[1]);
      assert.ok((keyOf(second) as string).length > (keyOf(first) as string).length);
      assert.match(keyOf(second) as string, BROWSER_KEY_PATTERN);

      // A key is never handed to another device: with the first one gone, the
      // second coming back still has the longer key.
      firstPhone.socket.close();
      await firstPhone.whenClosed();
      await hub.attach(second);
      assert.equal(keyOf(second), 'android-abcdefgh0002');
      assert.equal(keyOf(first), undefined);
    });
  });

  test('two phones are two slots, and one leaving leaves the other', async () => {
    const one = device();
    const two = device();
    seed([one, two]);
    await withHub(async (hub) => {
      const first = await hub.attach(one);
      const second = await hub.attach(two);

      const roster = hub.bridge.browserRoster ?? [];
      assert.equal(roster.length, 2);
      assert.deepEqual(roster.map((entry) => entry.kind), ['android', 'android']);
      assert.deepEqual(roster.map((entry) => entry.installInstanceId), [one.deviceId, two.deviceId]);
      assert.notEqual(roster[0].key, roster[1].key);
      assert.equal(first.socket.readyState, WebSocket.OPEN);
      assert.equal(second.socket.readyState, WebSocket.OPEN);

      first.socket.close();
      await first.whenClosed();
      await second.settle();
      assert.deepEqual(hub.phones().map((entry) => entry.installInstanceId), [two.deviceId]);
      assert.equal(second.socket.readyState, WebSocket.OPEN);
    });
  });

  test('the first roster a relay is sent with a phone in it carries the device and its link, and no secret', async () => {
    const record = device();
    seed([record]);
    await withHub(async (hub) => {
      const relay = hub.dial(null);
      assert.equal(await relay.opened, true);
      relay.send({ type: 'relay:hello', instanceId: 'relay-under-test' });
      const welcome = await relay.take((frame) => frame.type === 'relay:welcome');
      assert.deepEqual(welcome.browsers, []);

      await hub.attach(record);
      const state = await relay.take((frame) =>
        frame.type === 'relay:state' && Array.isArray(frame.browsers) && frame.browsers.length > 0);
      const [entry] = state.browsers as BrowserRosterEntry[];
      assert.equal(entry.kind, 'android');
      assert.equal(entry.installInstanceId, record.deviceId);
      assert.equal(entry.link, 'usb');
      assert.equal(entry.authorized, true);
      assert.equal(entry.extensionId, null);
      assert.equal(entry.windows, null);
      assert.equal(entry.focusedAt, null);

      // With only a phone attached a relay is told there is no extension.
      assert.equal(state.extensionConnected, false);
      assert.equal(state.extensionAttachment, null);
      assert.equal(state.lastExtensionHeartbeatAt, null);

      await relay.settle();
      assert.equal(relay.frames.some((frame) => JSON.stringify(frame).includes(record.secret)), false);
    });
  });

  test('a phone holds one of the hub\'s 16 slots, and a full hub turns the next one away with 1013', async () => {
    const records = Array.from({ length: MAX_SLOTS + 1 }, () => device());
    seed(records);
    await withHub(async (hub) => {
      const attached: Peer[] = [];
      for (const record of records.slice(0, MAX_SLOTS)) attached.push(await hub.attach(record));
      assert.equal(hub.phones().length, MAX_SLOTS);

      const extra = hub.dial(records[MAX_SLOTS].deviceId);
      assert.equal(await extra.opened, true);
      extra.send(authFrame(records[MAX_SLOTS]));
      assert.equal((await extra.whenClosed()).code, 1013);
      assert.deepEqual(extra.frames, []);
      assert.equal(hub.phones().length, MAX_SLOTS);
      assert.equal(hub.phones().some((entry) => entry.installInstanceId === records[MAX_SLOTS].deviceId), false);

      // A new pairing needs a slot too, and a full hub leaves its code unspent.
      const issued = issuePairingToken({ now: Date.now(), dial: `ws://127.0.0.1:${hub.port}` });
      const pairing = hub.dial(null);
      assert.equal(await pairing.opened, true);
      pairing.send(pairFrame(issued.token));
      assert.equal((await pairing.whenClosed()).code, 1013);
      assert.deepEqual(pairing.frames, []);

      // A device that already holds a slot still takes its own over.
      const back = await hub.attach(records[0]);
      await attached[0].whenClosed();
      assert.equal(hub.phones().length, MAX_SLOTS);
      assert.equal(back.socket.readyState, WebSocket.OPEN);

      assert.equal(consumePairingToken({ token: issued.token, now: Date.now() }).ok, true);
    });
  });
});
