import './bridge-test-home.js';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { createServer } from 'node:net';
import { describe, test } from 'node:test';
import WebSocket, { WebSocketServer } from 'ws';
import { resetBridgePairing } from '../src/bridge-auth.js';
import { WebSocketBridge, type WebSocketBridgeOptions } from '../src/bridge.js';
import { browserKeyCandidates } from '../src/browser-routing.js';
import {
  phoneCableFor,
  startPhoneCableWhenNeeded,
  startPhoneListeners,
  type PhoneLanController,
} from '../src/phone/lan-start.js';
import { resetAgentClaims, setAgentCap } from '../src/phone/ownership-cap.js';
import type { BrowserRosterEntry, MCPMessageType } from '../src/types.js';
import { seedPhoneState, type DeviceRecord } from './phone-state.js';

// One phone, every agent on this computer. A phone dials a listener, the
// Wi-Fi one or the cable one, and not the hub port. Every server process can
// open those listeners, and a phone on a relay's listener is that relay's
// alone: the hub's roster, which every other process reads, does not have it.
// So the hub serves the listeners and says so to its relays, and a relay of
// such a hub opens none and hands the hub any phone it holds.
//
// The cable listener is used here because it needs no certificate. Every
// listener is on 127.0.0.1 at a port the system picks, and nothing listens
// on, dials, or probes 7225, 7226, 7227 or 7228.

const SIXTY_DAYS_MS = 60 * 24 * 60 * 60 * 1000;
/** A relay that notices a lost hub and competes for its port within milliseconds, not seconds. */
const QUICK: WebSocketBridgeOptions = { promotionJitterMs: 0, maxReconnectDelayMs: 50 };

type Frame = Record<string, unknown>;

function device(): DeviceRecord {
  return {
    deviceId: randomBytes(16).toString('base64url'),
    secret: randomBytes(32).toString('base64url'),
    expiresAt: Date.now() + SIXTY_DAYS_MS,
  };
}

/** A fresh pairing file with exactly these phone bindings, no pairing code, and no agent claimed. */
function seed(devices: DeviceRecord[] = []): void {
  resetBridgePairing();
  seedPhoneState(devices);
  resetAgentClaims();
  setAgentCap(8);
}

function keyFor(record: Pick<DeviceRecord, 'deviceId'>): string {
  return browserKeyCandidates('android', null, record.deviceId)[0];
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function until(check: () => boolean, ms = 3_000): Promise<boolean> {
  const deadline = Date.now() + ms;
  while (Date.now() < deadline) {
    if (check()) return true;
    await delay(10);
  }
  return check();
}

/** A port nothing listens on now, picked by the system, for the listener every bridge in a test competes for. */
function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      const port = address && typeof address === 'object' ? address.port : 0;
      server.close(() => resolve(port));
    });
  });
}

function phonesOf(bridge: WebSocketBridge): BrowserRosterEntry[] {
  return (bridge.browserRoster ?? []).filter((entry) => entry.kind === 'android');
}

function lists(bridge: WebSocketBridge, key: string): boolean {
  return phonesOf(bridge).some((entry) => entry.key === key);
}

/** Whether a controller's listener is up on the port. */
function holds(controller: PhoneLanController, port: number): boolean {
  return controller.handle()?.port() === port;
}

/** A call with an empty payload. A rejection is the caller's to assert, so it is not left unhandled meanwhile. */
function ask(bridge: WebSocketBridge, type: MCPMessageType, browser?: string, timeout = 3_000): Promise<Frame> {
  const call = bridge.sendAndWait({ type, payload: {}, ...(browser ? { browser } : {}) }, { timeout });
  call.catch(() => {});
  return call;
}

/** A WebSocket end that keeps every frame it is sent and how it was closed. */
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
  whenClosed(ms = 3_000): Promise<{ code: number; reason: string }> {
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
  take(match: (frame: Frame) => boolean, ms = 3_000): Promise<Frame> {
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

  /** The next frame of a type, answered the way a phone answers a request. */
  async answer(type: string, payload: Frame): Promise<Frame> {
    const frame = await this.take((candidate) => candidate.type === type);
    this.send({ id: frame.id, type: 'mcp:result', payload });
    return frame;
  }

  /** One round trip on the transport: once it resolves the other end has handled every frame sent before it. */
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

interface Stage {
  /** A bridge that is shut down with the stage. It is not connected yet. */
  bridge(options?: WebSocketBridgeOptions): WebSocketBridge;
  /** A bridge that holds a free port as the hub. */
  hub(options?: WebSocketBridgeOptions): Promise<WebSocketBridge>;
  /** A second bridge on a hub's port, which joins as a relay, as a second server process does. */
  relayOf(hub: WebSocketBridge, options?: WebSocketBridgeOptions): Promise<WebSocketBridge>;
  /** The cable listener's controller of a bridge, on the shared port, as a server starts it. */
  cable(owner: WebSocketBridge, port: number): PhoneLanController;
  /** A paired phone signed in on the cable listener at a port, as the app does through the tunnel. */
  phoneOn(port: number, record: DeviceRecord): Promise<Peer>;
  /** A socket to a URL. Closed with the stage. */
  dial(url: string, origin?: string): Peer;
}

async function onStage(fn: (stage: Stage) => Promise<void>): Promise<void> {
  const bridges: WebSocketBridge[] = [];
  const controllers: PhoneLanController[] = [];
  const sockets: WebSocket[] = [];

  const stage: Stage = {
    bridge(options = {}) {
      const created = new WebSocketBridge({ port: 0, ...options });
      bridges.push(created);
      return created;
    },
    async hub(options = {}) {
      const hub = stage.bridge(options);
      await hub.connect();
      assert.equal(hub.currentMode, 'hub');
      return hub;
    },
    async relayOf(hub, options = {}) {
      const relay = stage.bridge({ ...options, port: hub.listeningPort() });
      await relay.connect();
      assert.equal(relay.currentMode, 'relay');
      return relay;
    },
    cable(owner, port) {
      const controller = startPhoneCableWhenNeeded(owner, {
        port,
        retryMs: 50,
        watchIntervalMs: 50,
        idleCheckMs: 100,
        log: () => {},
      });
      controllers.push(controller);
      return controller;
    },
    async phoneOn(port, record) {
      const phone = stage.dial(`ws://127.0.0.1:${port}`, `fsb-device://${record.deviceId}`);
      assert.equal(await phone.opened, true, 'the cable listener took the socket');
      phone.send({ id: 'auth', type: 'device:auth', payload: { secret: record.secret } });
      await phone.settle();
      assert.equal(phone.socket.readyState, WebSocket.OPEN, 'the cable listener kept the socket');
      return phone;
    },
    dial(url, origin) {
      const socket = new WebSocket(url, [], origin ? { origin } : {});
      sockets.push(socket);
      return new Peer(socket);
    },
  };

  try {
    await fn(stage);
  } finally {
    for (const controller of controllers) await controller.close().catch(() => {});
    // Relays first, so none of them competes for a port its hub is leaving.
    for (const created of [...bridges].reverse()) created.disconnect();
    for (const socket of sockets) socket.terminate();
  }
}

/** A stand-in hub on a port the system picks: it welcomes a relay with what `welcome` returns, or closes it when that is null. */
async function standInHub(welcome: (hello: Frame) => Frame | null): Promise<{ server: WebSocketServer; port: number }> {
  const server = new WebSocketServer({ host: '127.0.0.1', port: 0 });
  await new Promise<void>((resolve) => server.once('listening', () => resolve()));
  server.on('connection', (ws) => {
    ws.on('error', () => {});
    ws.on('message', (data) => {
      const hello = JSON.parse(String(data)) as Frame;
      if (hello.type !== 'relay:hello') return;
      const frame = welcome(hello);
      if (frame === null) {
        ws.close();
        return;
      }
      ws.send(JSON.stringify(frame));
    });
  });
  const address = server.address();
  return { server, port: typeof address === 'object' && address ? address.port : 0 };
}

function welcomeFrame(hello: Frame, extra: Frame = {}): Frame {
  return {
    type: 'relay:welcome',
    instanceId: hello.instanceId,
    hubInstanceId: 'stand-in',
    extensionConnected: false,
    relayCount: 1,
    lastExtensionHeartbeatAt: null,
    lastDisconnectReason: null,
    browsers: [],
    ...extra,
  };
}

describe('a phone on this computer belongs to the hub, so every process reaches it', { concurrency: false }, () => {
  test('behind a hub that serves the cable listener only the hub holds it, and a second process lists and reaches the phone through the hub', async () => {
    const record = device();
    seed([record]);
    const port = await freePort();
    await onStage(async (stage) => {
      const hub = await stage.hub();
      const hubCable = stage.cable(hub, port);
      assert.equal(await until(() => holds(hubCable, port)), true, 'the hub holds the listener');

      // As index.ts starts a server: the listener controller first, then the bridge.
      const relay = stage.bridge({ port: hub.listeningPort() });
      const relayCable = stage.cable(relay, port);
      await relay.connect();
      assert.equal(relay.currentMode, 'relay');
      assert.equal(relay.phoneListenerRole('cable'), 'leave');
      assert.equal(await until(() => relayCable.handle() === null), true, 'the relay gives up a listener its hub serves');

      const phone = await stage.phoneOn(port, record);
      const key = keyFor(record);
      assert.equal(await until(() => lists(hub, key)), true, 'the phone attached to the hub');
      assert.equal(await until(() => lists(relay, key)), true, 'the relay lists it through the hub');

      const call = ask(relay, 'mcp:get-dom', key);
      await phone.answer('mcp:get-dom', { success: true, snapshot: 'through-the-hub' });
      assert.deepEqual(await call, { success: true, snapshot: 'through-the-hub' });
    });
  });

  test('a relay that holds a phone hands it to the hub once the hub serves the listener, after its call in flight is answered', async () => {
    const record = device();
    seed([record]);
    const port = await freePort();
    await onStage(async (stage) => {
      // A hub that serves no listener yet: the relay holds the phone, as it always has.
      const hub = await stage.hub();
      const relay = await stage.relayOf(hub);
      const relayCable = stage.cable(relay, port);
      assert.equal(relay.phoneListenerRole('cable'), 'serve');
      assert.equal(await until(() => holds(relayCable, port)), true);
      const phone = await stage.phoneOn(port, record);
      const key = keyFor(record);
      assert.equal(await until(() => lists(relay, key)), true);
      assert.equal(lists(hub, key), false, 'the hub was told nothing of it');

      const inFlight = ask(relay, 'mcp:get-dom', key, 5_000);
      const asked = await phone.take((frame) => frame.type === 'mcp:get-dom');

      // The hub starts serving the listener.
      const hubCable = stage.cable(hub, port);
      assert.equal(await until(() => relay.phoneListenerRole('cable') === 'leave'), true);
      assert.equal(await until(() => !lists(relay, key)), true, 'a phone being handed over is not listed');
      await assert.rejects(ask(relay, 'mcp:get-dom', key), (error: { code?: string }) => error.code === 'BROWSER_NOT_CONNECTED');

      // Its call in flight goes on, and the phone stays until it is answered.
      await delay(250);
      assert.equal(phone.socket.readyState, WebSocket.OPEN, 'the phone stays while its call is in flight');
      phone.send({ id: asked.id, type: 'mcp:result', payload: { success: true, snapshot: 'answered-before-the-move' } });
      assert.deepEqual(await inFlight, { success: true, snapshot: 'answered-before-the-move' });

      const closed = await phone.whenClosed();
      assert.equal(closed.code, 1012);
      assert.equal(await until(() => relayCable.handle() === null), true, 'the relay closes its listener');
      assert.equal(await until(() => holds(hubCable, port)), true, 'the hub takes the port');

      // The app redials, and reaches the hub.
      const back = await stage.phoneOn(port, record);
      assert.equal(await until(() => lists(hub, key)), true);
      assert.equal(await until(() => lists(relay, key)), true);
      const through = ask(relay, 'mcp:get-dom', key);
      await back.answer('mcp:get-dom', { success: true, snapshot: 'through-the-hub' });
      assert.deepEqual(await through, { success: true, snapshot: 'through-the-hub' });
    });
  });

  test('a phone that signs in through a relay\'s claimed listener moves to the hub once the claim is given back', async () => {
    const record = device();
    seed([]);
    const port = await freePort();
    await onStage(async (stage) => {
      // No pairing yet, so the hub's listener is closed and watching the file.
      const hub = await stage.hub();
      const hubCable = stage.cable(hub, port);
      const relay = await stage.relayOf(hub);
      const relayCable = stage.cable(relay, port);
      assert.equal(relay.phoneListenerRole('cable'), 'leave');
      assert.equal(hubCable.handle(), null);
      assert.equal(relayCable.handle(), null);

      // pair_phone on the relay claims the listener: a claim opens it whatever the role.
      const claim = phoneCableFor(relay).claim();
      assert.ok(claim);
      assert.equal(await until(() => holds(relayCable, port)), true);

      // The phone is paired, and signs in on the relay's listener.
      seedPhoneState([record]);
      const phone = await stage.phoneOn(port, record);
      const key = keyFor(record);
      assert.equal(await until(() => lists(relay, key)), true);

      await claim.release();
      assert.equal((await phone.whenClosed()).code, 1012);
      assert.equal(await until(() => relayCable.handle() === null), true);
      assert.equal(await until(() => holds(hubCable, port)), true, 'the hub opens the listener for the pairing it now sees');

      const back = await stage.phoneOn(port, record);
      assert.equal(await until(() => lists(hub, key)), true);
      assert.equal(await until(() => lists(relay, key)), true);
    });
  });

  test('when the hub goes away the relay that becomes the hub opens the listener, and the phone comes back to it', async () => {
    const record = device();
    seed([record]);
    const port = await freePort();
    await onStage(async (stage) => {
      const hub = await stage.hub();
      const hubCable = stage.cable(hub, port);
      assert.equal(await until(() => holds(hubCable, port)), true);
      const relay = await stage.relayOf(hub, QUICK);
      const relayCable = stage.cable(relay, port);
      const phone = await stage.phoneOn(port, record);
      const key = keyFor(record);
      assert.equal(await until(() => lists(relay, key)), true);

      // The hub's process ends: its port, then its listener.
      hub.disconnect();
      await hubCable.close();
      await phone.whenClosed();

      assert.equal(await until(() => relay.currentMode === 'hub'), true);
      assert.equal(relay.phoneListenerRole('cable'), 'serve');
      assert.equal(await until(() => holds(relayCable, port)), true, 'the new hub opens the listener');

      const back = await stage.phoneOn(port, record);
      assert.equal(await until(() => lists(relay, key)), true);
      const call = ask(relay, 'mcp:get-dom', key);
      await back.answer('mcp:get-dom', { success: true, snapshot: 'from-the-new-hub' });
      assert.deepEqual(await call, { success: true, snapshot: 'from-the-new-hub' });
    });
  });

  test('a hub started with --no-lan serves the cable listener only, and stops serving it when its listeners close', async () => {
    seed([]);
    const port = await freePort();
    await onStage(async (stage) => {
      const hub = await stage.hub();
      const listeners = startPhoneListeners(hub, { noLan: true }, { cable: { port, log: () => {} } });
      try {
        const relay = await stage.relayOf(hub);
        assert.equal(relay.phoneListenerRole('cable'), 'leave');
        assert.equal(relay.phoneListenerRole('wifi'), 'serve', 'a hub with --no-lan takes no phone on the Wi-Fi');
        await listeners.close();
        assert.equal(await until(() => relay.phoneListenerRole('cable') === 'serve'), true);
      } finally {
        await listeners.close();
      }
    });
  });

  test('a hub says which listeners it serves in relay:welcome, and a hub that serves none sends the frame a stock hub sends', async () => {
    seed([]);
    const port = await freePort();
    await onStage(async (stage) => {
      const hello = async (hub: WebSocketBridge): Promise<Frame> => {
        const relay = stage.dial(`ws://127.0.0.1:${hub.listeningPort()}`);
        assert.equal(await relay.opened, true);
        relay.send({ type: 'relay:hello', instanceId: `raw-${randomBytes(3).toString('hex')}` });
        return relay.take((frame) => frame.type === 'relay:welcome');
      };

      const plain = await stage.hub();
      assert.equal(Object.hasOwn(await hello(plain), 'capabilities'), false);

      const serving = await stage.hub();
      stage.cable(serving, port);
      assert.deepEqual((await hello(serving)).capabilities, ['phone-cable']);
    });
  });

  test('a relay reads only the two listener names from its hub, and a relay of a hub that serves none keeps its phone', async () => {
    const record = device();
    seed([record]);
    const port = await freePort();
    const stock = await standInHub((hello) => welcomeFrame(hello, {
      capabilities: ['agent-spawn', 'phone-usb', 42, 'phone-cable'],
    }));
    const plain = await standInHub((hello) => welcomeFrame(hello));
    try {
      await onStage(async (stage) => {
        const reading = stage.bridge({ port: stock.port });
        await reading.connect();
        assert.equal(reading.currentMode, 'relay');
        assert.equal(reading.phoneListenerRole('cable'), 'leave');
        assert.equal(reading.phoneListenerRole('wifi'), 'serve');

        // A stand-in for a stock hub, which says nothing of phones.
        const relay = stage.bridge({ port: plain.port });
        await relay.connect();
        assert.equal(relay.phoneListenerRole('cable'), 'serve');
        const relayCable = stage.cable(relay, port);
        assert.equal(await until(() => holds(relayCable, port)), true);
        await stage.phoneOn(port, record);
        assert.equal(await until(() => lists(relay, keyFor(record))), true, 'the relay keeps and lists its own phone');
      });
    } finally {
      for (const { server } of [stock, plain]) {
        for (const client of server.clients) client.terminate();
        await new Promise<void>((resolve) => server.close(() => resolve()));
      }
    }
  });

  test('a relay that lost its hub opens nothing while it looks for the next one, and opens the listener once the wait runs out', async () => {
    seed([device()]);
    const port = await freePort();
    let welcomed = false;
    // Welcomes once. After that it holds the port and turns every relay away,
    // so the relay can neither promote nor join a hub.
    const gone = await standInHub((hello) => {
      if (welcomed) return null;
      welcomed = true;
      return welcomeFrame(hello, { capabilities: ['phone-cable'] });
    });
    try {
      await onStage(async (stage) => {
        const relay = stage.bridge({ port: gone.port, ...QUICK, phoneListenerWaitMs: 400 });
        await relay.connect();
        const relayCable = stage.cable(relay, port);
        assert.equal(relay.phoneListenerRole('cable'), 'leave');
        assert.equal(relayCable.handle(), null);

        for (const client of gone.server.clients) client.close();
        assert.equal(await until(() => relay.phoneListenerRole('cable') === 'wait'), true);
        await delay(150);
        assert.equal(relayCable.handle(), null, 'nothing is opened while the next hub is looked for');

        assert.equal(await until(() => holds(relayCable, port)), true, 'with no hub found the relay takes the listener');
        assert.equal(relay.phoneListenerRole('cable'), 'serve');
        assert.equal(relay.currentMode, 'relay');
      });
    } finally {
      for (const client of gone.server.clients) client.terminate();
      await new Promise<void>((resolve) => gone.server.close(() => resolve()));
    }
  });
});
