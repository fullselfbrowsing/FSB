import './bridge-test-home.js';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { describe, test } from 'node:test';
import WebSocket, { WebSocketServer } from 'ws';
import { AgentScope } from '../src/agent-scope.js';
import {
  FSB_EXT_PROTOCOL,
  readBridgeAuthState,
  resetBridgePairing,
  saveBridgeAuthState,
  type DeviceRecord,
} from '../src/bridge-auth.js';
import { WebSocketBridge, type WebSocketBridgeOptions } from '../src/bridge.js';
import { browserKeyCandidates } from '../src/browser-routing.js';
import { FSB_ERROR_MESSAGES } from '../src/errors.js';
import { LanListener } from '../src/lan-listener.js';
import { claimedAgentIds, resetAgentClaims, setAgentCap } from '../src/phone/ownership-cap.js';
import type { BrowserRosterEntry } from '../src/types.js';

// A phone and more than one bridge. In the first half a second bridge joins a
// hub as a relay, as a second server process does, and reaches a phone that is
// attached at the hub. The fake phone connects the way the app does: on the
// hub's own port with an Origin of fsb-device://<device id> and device:auth as
// its first frame (link usb), or through a Wi-Fi listener with device:auth and
// no Origin (link wifi).

const SIXTY_DAYS_MS = 60 * 24 * 60 * 60 * 1000;
// A Chromium extension id is 32 letters from a to p.
const EXTENSION = 'abcdefghijklmnopabcdefghijklmnop';
const ORIGIN = `chrome-extension://${EXTENSION}`;
const INSTALL = '4187c196-0b1e-4c5d-9a53-2f6f0c1d7e11';
const CREDENTIAL_ID = '0f8fad5b-d9cb-469f-a165-70867728950e';
const NOT_CONNECTED = FSB_ERROR_MESSAGES['extension_not_connected'];

type Frame = Record<string, unknown>;

function device(deviceId: string = randomBytes(16).toString('base64url')): DeviceRecord {
  return { deviceId, secret: randomBytes(32).toString('base64url'), expiresAt: Date.now() + SIXTY_DAYS_MS };
}

/** A fresh pairing file with exactly these phone bindings, no agent claimed, and the agent cap set. */
function seed(devices: DeviceRecord[] = [], cap = 8): void {
  const state = resetBridgePairing();
  saveBridgeAuthState({ ...state, devices, pairingTokens: [] });
  resetAgentClaims();
  setAgentCap(cap);
}

function removeBinding(deviceId: string): void {
  const state = readBridgeAuthState();
  assert.ok(state);
  saveBridgeAuthState({ ...state, devices: (state.devices ?? []).filter((entry) => entry.deviceId !== deviceId) });
}

/** The key a device is attached under when no other device shares its first 8 characters. */
function keyFor(record: DeviceRecord): string {
  return browserKeyCandidates('android', null, record.deviceId)[0];
}

/** An agent id no other test uses, so a socket closing late in one test cannot release another's claim. */
function mintAgentId(): string {
  return `agent-${randomBytes(8).toString('hex')}`;
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** Waits for something a bridge does on its own time: a roster reaching a relay, a socket's close, a change of mode. */
async function until(check: () => boolean, ms = 3_000): Promise<boolean> {
  const deadline = Date.now() + ms;
  while (Date.now() < deadline) {
    if (check()) return true;
    await delay(10);
  }
  return check();
}

function phonesOf(bridge: WebSocketBridge): BrowserRosterEntry[] {
  return (bridge.browserRoster ?? []).filter((entry) => entry.kind === 'android');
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
    this.opened = socket.readyState === WebSocket.OPEN
      ? Promise.resolve(true)
      : new Promise<boolean>((resolve) => {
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

  /** The next frame of a type, answered the way a phone or an extension answers a request. */
  async answer(type: string, payload: Frame): Promise<Frame> {
    const frame = await this.take((candidate) => candidate.type === type);
    this.send({ id: frame.id, type: 'mcp:result', payload });
    return frame;
  }

  /** Every frame of a type this end has been sent. */
  received(type: string): Frame[] {
    return this.frames.filter((frame) => frame.type === type);
  }

  /**
   * One round trip on the transport: a WebSocket ping the other end's socket
   * answers by itself. A server reads a socket's frames in order and writes to
   * it in order, so once this resolves the other end has handled every frame
   * this socket sent before it, and everything it wrote to this socket in
   * doing so has arrived. It needs nothing from the code under test.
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

interface FakeHub {
  port: number;
  /** The hub's end of the socket of the relay that joined. */
  relay: Peer;
  /** Ends the relay's connection and frees the port, as a hub process that exits does. */
  close(): Promise<void>;
}

interface Stage {
  /** A bridge that is shut down with the stage. It is not connected yet. */
  bridge(options?: WebSocketBridgeOptions): WebSocketBridge;
  /** A bridge that holds a free port as the hub. */
  hub(options?: WebSocketBridgeOptions): Promise<WebSocketBridge>;
  /** A second bridge on a hub's port. It finds the port taken and joins as a relay, as a second server process does. */
  relayOf(hub: WebSocketBridge, options?: WebSocketBridgeOptions): Promise<WebSocketBridge>;
  /** A fake phone on a hub's own port, as through adb reverse. Its roster entry has link usb. */
  usbPhone(hub: WebSocketBridge, record: DeviceRecord): Promise<Peer>;
  /** A fake phone on a bridge's Wi-Fi listener, whatever mode that bridge is in. Its roster entry has link wifi. */
  wifiPhone(bridge: WebSocketBridge, record: DeviceRecord): Promise<Peer>;
  /** A fake extension on a hub's port, attached once it has said which install it is. */
  extension(hub: WebSocketBridge, origin?: string, installInstanceId?: string): Promise<Peer>;
  /**
   * A hub that is not our bridge: a socket server that welcomes one relay with
   * the roster it is given. `browsers` left out is a hub from before the
   * roster, which sends none. The bridge joins it as a relay.
   */
  joinFakeHub(
    bridge: (port: number) => WebSocketBridge,
    browsers?: unknown,
  ): Promise<FakeHub & { bridge: WebSocketBridge }>;
}

async function onStage(fn: (stage: Stage) => Promise<void>): Promise<void> {
  const bridges: WebSocketBridge[] = [];
  const sockets: WebSocket[] = [];
  const listeners = new Map<WebSocketBridge, LanListener>();
  const servers: WebSocketServer[] = [];

  const dial = (url: string, protocols: string[] = [], origin?: string): Peer => {
    const socket = new WebSocket(url, protocols, origin ? { origin } : {});
    sockets.push(socket);
    return new Peer(socket);
  };
  const bridge = (options: WebSocketBridgeOptions = {}): WebSocketBridge => {
    const created = new WebSocketBridge({ port: 0, ...options });
    bridges.push(created);
    return created;
  };

  const stage: Stage = {
    bridge,
    async hub(options = {}) {
      const hub = bridge(options);
      await hub.connect();
      assert.equal(hub.currentMode, 'hub');
      assert.ok(hub.listeningPort() > 0);
      return hub;
    },
    async relayOf(hub, options = {}) {
      const relay = bridge({ ...options, port: hub.listeningPort() });
      await relay.connect();
      assert.equal(relay.currentMode, 'relay');
      return relay;
    },
    async usbPhone(hub, record) {
      const phone = dial(`ws://127.0.0.1:${hub.listeningPort()}`, [], `fsb-device://${record.deviceId}`);
      assert.equal(await phone.opened, true, 'a device Origin is accepted for upgrade');
      phone.send({ id: 'auth', type: 'device:auth', payload: { secret: record.secret } });
      await phone.settle();
      assert.equal(hub.isConnectedTo(keyFor(record)), true, 'the phone holds a slot at the hub');
      return phone;
    },
    async wifiPhone(owner, record) {
      let listener = listeners.get(owner);
      if (!listener) {
        listener = new LanListener({ hub: owner });
        listeners.set(owner, listener);
        await listener.start({ host: '127.0.0.1', port: 0 });
      }
      const phone = dial(`ws://127.0.0.1:${listener.listeningPort()}`);
      assert.equal(await phone.opened, true);
      // The listener finds the device by its secret. Its sockets carry no Origin.
      phone.send({ id: 'auth', type: 'device:auth', payload: { secret: record.secret } });
      await phone.settle();
      assert.equal(phone.socket.readyState, WebSocket.OPEN, 'the listener kept the socket');
      return phone;
    },
    async extension(hub, origin = ORIGIN, installInstanceId = INSTALL) {
      const extension = dial(`ws://127.0.0.1:${hub.listeningPort()}`, [FSB_EXT_PROTOCOL], origin);
      assert.equal(await extension.opened, true, 'the extension upgrade is accepted');
      extension.send({
        type: 'mcp:extension-state',
        extensionId: origin.slice('chrome-extension://'.length),
        extensionVersion: '0.9.99',
        installInstanceId,
        normalWindowCount: 1,
        connectedAt: new Date().toISOString(),
      });
      await extension.settle();
      assert.ok(
        (hub.browserRoster ?? []).some((entry) => entry.installInstanceId === installInstanceId),
        'the extension holds a slot',
      );
      return extension;
    },
    async joinFakeHub(make, browsers) {
      const server = new WebSocketServer({ host: '127.0.0.1', port: 0 });
      servers.push(server);
      await new Promise<void>((resolve) => server.once('listening', () => resolve()));
      const port = (server.address() as { port: number }).port;
      const accepted = new Promise<Peer>((resolve) => {
        server.once('connection', (socket) => {
          sockets.push(socket);
          resolve(new Peer(socket));
        });
      });
      const joining = make(port);
      const connected = joining.connect();
      const relay = await accepted;
      const hello = await relay.take((frame) => frame.type === 'relay:hello');
      relay.send({
        type: 'relay:welcome',
        instanceId: hello.instanceId,
        hubInstanceId: 'fake-hub',
        extensionConnected: true,
        relayCount: 1,
        lastExtensionHeartbeatAt: null,
        lastDisconnectReason: null,
        ...(browsers === undefined ? {} : { browsers }),
      });
      await connected;
      assert.equal(joining.currentMode, 'relay');
      return {
        bridge: joining,
        port,
        relay,
        close: async () => {
          relay.socket.terminate();
          await new Promise<void>((resolve) => server.close(() => resolve()));
        },
      };
    },
  };

  try {
    await fn(stage);
  } finally {
    // Relays first, so none of them competes for a port its hub is leaving.
    for (const created of [...bridges].reverse()) created.disconnect();
    for (const listener of listeners.values()) await listener.close().catch(() => {});
    for (const socket of sockets) socket.terminate();
    for (const server of servers) await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}

describe('a phone at the hub, reached through a relay', { concurrency: false }, () => {
  test('the relay lists a phone attached at the hub with its kind and its link', async () => {
    const cabled = device();
    const wireless = device();
    seed([cabled, wireless]);
    await onStage(async (stage) => {
      const hub = await stage.hub();
      await stage.usbPhone(hub, cabled);
      const relay = await stage.relayOf(hub);

      // The roster the relay was welcomed with.
      const [first] = phonesOf(relay);
      assert.equal(phonesOf(relay).length, 1);
      assert.equal(first.key, keyFor(cabled));
      assert.equal(first.kind, 'android');
      assert.equal(first.link, 'usb');
      assert.equal(first.installInstanceId, cabled.deviceId);
      assert.equal(first.authorized, true);

      // A phone that attaches later reaches the relay in the next roster.
      await stage.wifiPhone(hub, wireless);
      assert.equal(await until(() => phonesOf(relay).length === 2), true);
      assert.deepEqual(relay.browserRoster, hub.browserRoster);
      assert.deepEqual(
        phonesOf(relay).map((entry) => [entry.key, entry.link]),
        [[keyFor(cabled), 'usb'], [keyFor(wireless), 'wifi']],
      );
      assert.equal(JSON.stringify(relay.browserRoster).includes(cabled.secret), false);
    });
  });

  test('a relay keeps a phone\'s link only when it is usb or wifi, and takes none for a browser', async () => {
    seed();
    await onStage(async (stage) => {
      const entry = (key: string, kind: string, link: unknown): Frame => ({
        key,
        kind,
        extensionId: null,
        extensionVersion: null,
        installInstanceId: null,
        windows: null,
        authorized: true,
        focusedAt: null,
        connectedAt: 1,
        ...(link === undefined ? {} : { link }),
      });
      const joined = await stage.joinFakeHub((port) => stage.bridge({ port }), [
        entry('android-aaaaaaaa', 'android', 'usb'),
        entry('android-bbbbbbbb', 'android', 'wifi'),
        entry('android-cccccccc', 'android', 'bluetooth'),
        entry('android-dddddddd', 'android', 7),
        entry('android-eeeeeeee', 'android', undefined),
        entry('chrome-ffffffff', 'chrome', 'wifi'),
      ]);
      const roster = joined.bridge.browserRoster ?? [];
      assert.deepEqual(
        roster.map((listed) => [listed.key, listed.kind, listed.link]),
        [
          ['android-aaaaaaaa', 'android', 'usb'],
          ['android-bbbbbbbb', 'android', 'wifi'],
          ['android-cccccccc', 'android', undefined],
          ['android-dddddddd', 'android', undefined],
          ['android-eeeeeeee', 'android', undefined],
          ['chrome-ffffffff', 'chrome', undefined],
        ],
      );
      for (const listed of roster.slice(2)) {
        assert.equal(Object.prototype.hasOwnProperty.call(listed, 'link'), false);
      }
    });
  });

  test('a call from the relay that names the phone reaches it through the hub with the hub\'s stamp, and the answer comes back', async () => {
    const record = device();
    const other = device();
    seed([record, other]);
    await onStage(async (stage) => {
      const hub = await stage.hub();
      const extension = await stage.extension(hub);
      const phone = await stage.usbPhone(hub, record);
      const relay = await stage.relayOf(hub);
      const key = keyFor(record);

      const progress: Frame[] = [];
      const call = relay.sendAndWait(
        {
          type: 'mcp:get-tabs',
          payload: { device: other.deviceId, windowId: 3 },
          device: other.deviceId,
          browser: key,
        },
        { timeout: 2_000, onProgress: (frame) => progress.push(frame.payload) },
      );
      call.catch(() => {});
      const frame = await phone.take((candidate) => candidate.type === 'mcp:get-tabs');
      assert.deepEqual(Object.keys(frame).sort(), ['device', 'id', 'payload', 'type']);
      assert.equal(frame.device, record.deviceId);
      assert.equal(Object.prototype.hasOwnProperty.call(frame, 'browser'), false);
      assert.deepEqual(frame.payload, { windowId: 3 });
      assert.equal(JSON.stringify(frame).includes(other.deviceId), false);

      phone.send({ id: frame.id, type: 'mcp:progress', payload: { progress: 50 } });
      phone.send({ id: frame.id, type: 'mcp:result', payload: { success: true, tabs: [] } });
      assert.deepEqual(await call, { success: true, tabs: [] });
      assert.deepEqual(progress, [{ progress: 50 }]);

      // Nothing of it went to the extension, and nothing is left waiting anywhere.
      await extension.settle();
      assert.deepEqual(extension.received('mcp:get-tabs'), []);
      assert.equal(hub.isIdle(), true);
      assert.equal(relay.isIdle(), true);
    });
  });

  test('a vault fill forwarded for a relay reaches the phone with the tool\'s own arguments only', async () => {
    const record = device();
    seed([record]);
    await onStage(async (stage) => {
      const hub = await stage.hub();
      const phone = await stage.usbPhone(hub, record);
      const relay = await stage.relayOf(hub);

      const call = relay.sendAndWait(
        {
          type: 'mcp:fill-credential',
          payload: { credential_id: CREDENTIAL_ID, ref: 'e12', agentId: 'agent-1', recordingCallId: 'call-1' },
          browser: keyFor(record),
        },
        { timeout: 2_000 },
      );
      call.catch(() => {});
      const frame = await phone.answer('mcp:fill-credential', { success: true });
      assert.deepEqual(frame.payload, { credential_id: CREDENTIAL_ID, ref: 'e12' });
      assert.equal(frame.device, record.deviceId);
      assert.deepEqual(await call, { success: true });
    });
  });

  test('agent:register sent from the relay for the phone is answered by the hub and the phone is sent nothing', async () => {
    const record = device();
    seed([record]);
    await onStage(async (stage) => {
      const hub = await stage.hub();
      const phone = await stage.usbPhone(hub, record);
      const relay = await stage.relayOf(hub);
      const key = keyFor(record);

      const answer = await relay.sendAndWait(
        { type: 'agent:register', payload: { clientInfo: { name: 'test' } }, browser: key },
        { timeout: 10_000 },
      );
      const agentId = answer.agentId as string;
      assert.match(agentId, /^[0-9a-f]{32}$/);
      assert.deepEqual(answer, { success: true, agentId, agentIdShort: agentId.slice(0, 8) });
      assert.deepEqual(claimedAgentIds(), [agentId]);
      // The hub keeps no route for a frame it answered itself.
      assert.equal(hub.isIdle(), true);
      assert.equal(relay.isIdle(), true);

      // An id the relay's caller names is the id it is answered with.
      const named = mintAgentId();
      const second = await relay.sendAndWait(
        { type: 'agent:register', payload: { agentId: named }, browser: key },
        { timeout: 10_000 },
      );
      assert.deepEqual(second, { success: true, agentId: named, agentIdShort: named.slice(0, 8) });

      await phone.settle();
      assert.deepEqual(phone.frames, []);
    });
  });

  test('a session in the relay process registers against the phone through the hub', async () => {
    const record = device();
    seed([record]);
    await onStage(async (stage) => {
      const hub = await stage.hub();
      const phone = await stage.usbPhone(hub, record);
      const relay = await stage.relayOf(hub);
      const scope = new AgentScope({ environment: {} }).forBrowser(keyFor(record));

      const agentId = await scope.ensure(relay);
      assert.equal(typeof agentId, 'string');
      assert.ok(agentId.length > 0);
      assert.deepEqual(claimedAgentIds(), [agentId]);
      assert.equal(await scope.ensure(relay), agentId);
      assert.equal(claimedAgentIds().length, 1);

      await phone.settle();
      assert.deepEqual(phone.frames, []);
    });
  });

  test('with a cap of one a second registration through the relay comes back as AGENT_CAP_REACHED and the phone is sent nothing', async () => {
    const record = device();
    seed([record], 1);
    try {
      await onStage(async (stage) => {
        const hub = await stage.hub();
        const phone = await stage.usbPhone(hub, record);
        const relay = await stage.relayOf(hub);
        const key = keyFor(record);
        const session = new AgentScope({ environment: {} });

        const first = await session.forBrowser(key).ensure(relay);
        assert.deepEqual(claimedAgentIds(), [first]);

        // A relay's call resolves with whatever the hub answered.
        const refused = await relay.sendAndWait(
          { type: 'agent:register', payload: { agentId: mintAgentId() }, browser: key },
          { timeout: 10_000 },
        );
        assert.deepEqual(refused, {
          success: false,
          error: 'AGENT_CAP_REACHED',
          errorCode: 'AGENT_CAP_REACHED',
          code: 'AGENT_CAP_REACHED',
          cap: 1,
          active: 1,
        });

        // Another session's scope for the same phone cannot register either.
        const second = new AgentScope({ environment: {} }).forBrowser(key);
        await assert.rejects(second.ensure(relay), /AGENT_CAP_REACHED/);
        assert.equal(second.current(), null);
        assert.deepEqual(claimedAgentIds(), [first]);
        assert.equal(hub.isIdle(), true);

        await phone.settle();
        assert.deepEqual(phone.frames, []);
      });
    } finally {
      setAgentCap(8);
    }
  });

  test('a forwarded frame after the binding is removed is answered BROWSER_NOT_CONNECTED and the phone leaves the hub\'s roster', async () => {
    const record = device();
    seed([record]);
    await onStage(async (stage) => {
      const hub = await stage.hub();
      const phone = await stage.usbPhone(hub, record);
      const relay = await stage.relayOf(hub);
      const key = keyFor(record);

      removeBinding(record.deviceId);
      const answer = await relay.sendAndWait(
        { type: 'mcp:get-tabs', payload: {}, browser: key },
        { timeout: 2_000 },
      );
      assert.deepEqual(answer, {
        success: false,
        error: 'browser_not_connected',
        code: 'BROWSER_NOT_CONNECTED',
        browser: key,
        connectedBrowsers: [],
      });

      assert.deepEqual(await phone.whenClosed(), { code: 1008, reason: 'Pairing ended' });
      assert.deepEqual(phone.frames, []);
      assert.equal(await until(() => !hub.isConnectedTo(key)), true);
      assert.deepEqual(hub.browserRoster, []);
      // The relay learns it from the hub's next roster.
      assert.equal(await until(() => !relay.isConnectedTo(key)), true);
      assert.equal(hub.isIdle(), true);
    });
  });

  test('a forwarded registration after the binding is removed is refused the same way and claims nothing', async () => {
    const record = device();
    seed([record]);
    await onStage(async (stage) => {
      const hub = await stage.hub();
      const phone = await stage.usbPhone(hub, record);
      const relay = await stage.relayOf(hub);
      const key = keyFor(record);
      const earlier = await new AgentScope({ environment: {} }).forBrowser(key).ensure(relay);
      assert.deepEqual(claimedAgentIds(), [earlier]);

      removeBinding(record.deviceId);
      const answer = await relay.sendAndWait(
        { type: 'agent:register', payload: { agentId: mintAgentId() }, browser: key },
        { timeout: 10_000 },
      );
      assert.equal(answer.success, false);
      assert.equal(answer.code, 'BROWSER_NOT_CONNECTED');
      assert.equal(answer.browser, key);
      assert.deepEqual(claimedAgentIds(), []);
      assert.equal((await phone.whenClosed()).code, 1008);
      assert.deepEqual(phone.frames, []);
    });
  });

  test('with only a phone at the hub a relay frame that names no browser fails and the phone is sent nothing', async () => {
    const record = device();
    seed([record]);
    await onStage(async (stage) => {
      const hub = await stage.hub();
      const phone = await stage.usbPhone(hub, record);
      const relay = await stage.relayOf(hub);

      // The hub has no default browser to give: a phone is never one.
      assert.deepEqual(
        await relay.sendAndWait({ type: 'mcp:get-tabs', payload: {} }, { timeout: 2_000 }),
        { success: false, error: 'extension_not_connected' },
      );
      assert.deepEqual(
        await relay.sendAndWait({ type: 'agent:register', payload: {} }, { timeout: 2_000 }),
        { success: false, error: 'extension_not_connected' },
      );
      await assert.rejects(new AgentScope({ environment: {} }).ensure(relay), /extension_not_connected/);

      await phone.settle();
      assert.deepEqual(phone.frames, []);
      assert.deepEqual(claimedAgentIds(), []);
      assert.equal(hub.isIdle(), true);
    });
  });

  test('with only a phone at the hub and no extension the relay is connected and reaches the phone by its key', async () => {
    const record = device();
    seed([record]);
    await onStage(async (stage) => {
      const hub = await stage.hub();
      const phone = await stage.usbPhone(hub, record);
      const relay = await stage.relayOf(hub);
      const key = keyFor(record);

      assert.deepEqual((hub.browserRoster ?? []).map((entry) => entry.kind), ['android']);
      assert.equal(relay.isConnected, true);
      assert.equal(relay.isConnectedTo(key), true);

      const call = relay.sendAndWait({ type: 'mcp:get-dom', payload: {}, browser: key }, { timeout: 2_000 });
      call.catch(() => {});
      const frame = await phone.answer('mcp:get-dom', { success: true, snapshot: 'from-phone' });
      assert.equal(frame.device, record.deviceId);
      assert.deepEqual(await call, { success: true, snapshot: 'from-phone' });
    });
  });

  test('a call that names a phone in the hub\'s roster goes to the hub whatever the relay\'s own connected flag says', async () => {
    const record = device();
    seed([record]);
    await onStage(async (stage) => {
      const hub = await stage.hub();
      const phone = await stage.usbPhone(hub, record);
      const relay = await stage.relayOf(hub);
      const key = keyFor(record);

      // Forced. Our relay counts a roster with a phone in it as connected, so
      // on its own the flag is never false here. This shows what the gate
      // does if it ever is: a phone the hub lists stays reachable. The flag
      // is set in the same turn as each call, because the gate is read before
      // the call first waits and the hub's next state frame sets it again.
      const withFlagOff = (browser?: string): Promise<Record<string, unknown>> => {
        (relay as unknown as { connected: boolean }).connected = false;
        return relay.sendAndWait(
          { type: 'mcp:get-tabs', payload: {}, ...(browser ? { browser } : {}) },
          { timeout: 2_000 },
        );
      };

      await assert.rejects(withFlagOff(), { message: NOT_CONNECTED });
      await assert.rejects(withFlagOff('android-zzzzzzzz'), { message: NOT_CONNECTED });
      await assert.rejects(withFlagOff('chrome-zzzzzzzz'), { message: NOT_CONNECTED });

      const call = withFlagOff(key);
      call.catch(() => {});
      await phone.answer('mcp:get-tabs', { success: true });
      assert.deepEqual(await call, { success: true });
      assert.deepEqual(phone.received('mcp:get-tabs').length, 1);
    });
  });

  test('with an extension and a phone at the hub a relay frame that names no browser reaches the extension', async () => {
    const record = device();
    seed([record]);
    await onStage(async (stage) => {
      const hub = await stage.hub();
      const extension = await stage.extension(hub);
      const phone = await stage.usbPhone(hub, record);
      const relay = await stage.relayOf(hub);

      const call = relay.sendAndWait({ type: 'mcp:get-tabs', payload: { windowId: 3 } }, { timeout: 2_000 });
      call.catch(() => {});
      const frame = await extension.answer('mcp:get-tabs', { success: true, from: 'extension' });
      // As a stock hub forwards it: no device stamp, no browser field.
      assert.deepEqual(Object.keys(frame).sort(), ['id', 'payload', 'type']);
      assert.deepEqual(frame.payload, { windowId: 3 });
      assert.deepEqual(await call, { success: true, from: 'extension' });

      // A frame that names the extension is forwarded the same way.
      const chromeKey = (hub.browserRoster ?? []).find((entry) => entry.kind === 'chrome')?.key as string;
      const named = relay.sendAndWait(
        { type: 'mcp:fill-credential', payload: { domain: 'example.com', agentId: 'agent-1' }, browser: chromeKey },
        { timeout: 2_000 },
      );
      named.catch(() => {});
      const second = await extension.answer('mcp:fill-credential', { success: true });
      assert.deepEqual(Object.keys(second).sort(), ['id', 'payload', 'type']);
      assert.deepEqual(second.payload, { domain: 'example.com', agentId: 'agent-1' });
      assert.deepEqual(await named, { success: true });

      await phone.settle();
      assert.deepEqual(phone.frames, []);
    });
  });

  test('claims made through the relay are released when the phone\'s slot closes at the hub', async () => {
    const record = device();
    seed([record]);
    await onStage(async (stage) => {
      const hub = await stage.hub();
      const phone = await stage.usbPhone(hub, record);
      const relay = await stage.relayOf(hub);
      const key = keyFor(record);

      const scoped = await new AgentScope({ environment: {} }).forBrowser(key).ensure(relay);
      const named = mintAgentId();
      await relay.sendAndWait({ type: 'agent:register', payload: { agentId: named }, browser: key }, { timeout: 10_000 });
      assert.deepEqual(claimedAgentIds().sort(), [scoped, named].sort());

      phone.socket.close();
      await phone.whenClosed();
      assert.equal(await until(() => claimedAgentIds().length === 0), true);
      assert.equal(await until(() => !relay.isConnectedTo(key)), true);
    });
  });
});
