import './bridge-test-home.js';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import type { Server } from 'node:http';
import { describe, test } from 'node:test';
import WebSocket, { WebSocketServer } from 'ws';
import { routeBrowserCall, sendAgentScopedBridgeMessage, sendBrowserMessage } from '../src/agent-bridge.js';
import { AgentScope } from '../src/agent-scope.js';
import { FSB_EXT_PROTOCOL, resetBridgePairing } from '../src/bridge-auth.js';
import { bridgeDisconnectReason, WebSocketBridge, type WebSocketBridgeOptions } from '../src/bridge.js';
import { browserKeyCandidates } from '../src/browser-routing.js';
import { __configureClientInventoryForTests, pushMcpClientInventory } from '../src/client-inventory.js';
import { waitForExtensionConnection } from '../src/diagnostics.js';
import { FSB_ERROR_MESSAGES, mapFSBError } from '../src/errors.js';
import { LanListener } from '../src/lan-listener.js';
import { claimedAgentIds, resetAgentClaims, setAgentCap } from '../src/phone/ownership-cap.js';
import type { PlatformTarget } from '../src/platforms.js';
import type { BrowserRosterEntry, MCPMessageType } from '../src/types.js';
import { phoneFilePath, rewriteDevices, seedPhoneState, storedDevices, type DeviceRecord } from './phone-state.js';

// A phone and more than one bridge. In the first half a second bridge joins a
// hub as a relay, as a second server process does, and reaches a phone that is
// attached at the hub. The fake phone connects the way the app does: on the
// hub's own port with an Origin of fsb-device://<device id> and device:auth as
// its first frame (link usb), or through a Wi-Fi listener with device:auth and
// no Origin (link wifi).
//
// In the second half the phone is held by the process under test itself. It
// came in through that process's Wi-Fi listener, so it is none of the hub's
// sockets, and it is listed and reached on its own socket whatever the bridge
// is to the hub port: nothing yet, the hub, a relay of another process's hub,
// or the hub again after a promotion.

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
  resetBridgePairing();
  seedPhoneState(devices);
  resetAgentClaims();
  setAgentCap(cap);
}

function removeBinding(deviceId: string): void {
  rewriteDevices((devices) => devices.filter((entry) => entry.deviceId !== deviceId));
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
      // The hub carries a frame only for an agent that holds a place against the phone.
      const agentId = mintAgentId();
      await relay.sendAndWait(
        { type: 'agent:register', payload: { agentId }, browser: keyFor(record) },
        { timeout: 2_000 },
      );

      const call = relay.sendAndWait(
        {
          type: 'mcp:fill-credential',
          payload: { credential_id: CREDENTIAL_ID, ref: 'e12', agentId, recordingCallId: 'call-1' },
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

  test('a forwarded frame while the pairing file cannot be read is refused to the relay alone, and the phone stays at the hub', async () => {
    const record = device();
    seed([record]);
    await onStage(async (stage) => {
      const hub = await stage.hub();
      const phone = await stage.usbPhone(hub, record);
      const relay = await stage.relayOf(hub);
      const key = keyFor(record);
      assert.equal(await until(() => relay.isConnectedTo(key)), true);

      const path = phoneFilePath();
      const stored = readFileSync(path, 'utf8');
      writeFileSync(path, '{"version":1,', 'utf8');
      let answer: unknown;
      try {
        answer = await relay.sendAndWait({ type: 'mcp:get-tabs', payload: {}, browser: key }, { timeout: 2_000 });
      } finally {
        writeFileSync(path, stored, 'utf8');
      }
      assert.deepEqual(answer, {
        success: false,
        error: 'The phone pairing file ~/.fsb/phone-auth.json could not be read, so nothing was sent to the phone. It is still attached; try the call again.',
        errorCode: 'PHONE_PAIRING_UNREADABLE',
        code: 'PHONE_PAIRING_UNREADABLE',
      });
      await delay(50);
      assert.deepEqual(phone.frames, []);
      assert.equal(phone.socket.readyState, WebSocket.OPEN);
      assert.equal(hub.isConnectedTo(key), true);
      assert.equal(relay.isConnectedTo(key), true);

      // The file reads again, and the relay's next frame reaches the phone.
      const call = relay.sendAndWait({ type: 'mcp:get-tabs', payload: {}, browser: key }, { timeout: 2_000 });
      const frame = await phone.take((candidate) => candidate.type === 'mcp:get-tabs');
      phone.send({ id: frame.id, type: 'mcp:result', payload: { success: true } });
      assert.deepEqual(await call, { success: true });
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

  test('a phone is not reported as an extension: the hub and its relay both say none is connected until a browser attaches', async () => {
    const record = device();
    seed([record]);
    await onStage(async (stage) => {
      const hub = await stage.hub();
      const relay = await stage.relayOf(hub);
      const bridges = [hub, relay];
      /** What status, doctor and /health print as Ext, in the hub process and in a relay of it. */
      const extensionSeen = (): boolean[] => bridges.map((bridge) => bridge.topology.extensionConnected);
      /** What wait-for-extension answers within a short wait. */
      const waited = (): Promise<boolean[]> =>
        Promise.all(bridges.map((bridge) => waitForExtensionConnection(bridge, 120, 20)));
      assert.deepEqual(extensionSeen(), [false, false]);

      // Only a phone. Both processes can reach it, and neither reports an extension.
      await stage.usbPhone(hub, record);
      const key = keyFor(record);
      assert.equal(await until(() => relay.isConnectedTo(key)), true);
      assert.deepEqual(bridges.map((bridge) => bridge.isConnected), [true, true]);
      assert.deepEqual(extensionSeen(), [false, false]);
      assert.deepEqual(await waited(), [false, false]);

      // A browser attaches beside the phone, and both report it.
      const extension = await stage.extension(hub);
      assert.equal(await until(() => (relay.browserRoster ?? []).length === 2), true);
      assert.deepEqual(extensionSeen(), [true, true]);
      assert.deepEqual(await waited(), [true, true]);

      // The browser leaves and the phone stays.
      extension.socket.close();
      await extension.whenClosed();
      assert.equal(await until(() => (relay.browserRoster ?? []).length === 1), true);
      assert.deepEqual(extensionSeen(), [false, false]);
      assert.deepEqual(bridges.map((bridge) => bridge.isConnected), [true, true]);
      assert.deepEqual(bridges.map((bridge) => bridge.isConnectedTo(key)), [true, true]);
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

/** A relay that notices a lost hub and competes for its port within milliseconds, not seconds. */
const QUICK: WebSocketBridgeOptions = { promotionJitterMs: 0, maxReconnectDelayMs: 50 };

/** A roster entry as a hub's welcome carries it. */
function hubEntry(key: string, kind: string, extra: Frame = {}): Frame {
  return {
    key,
    kind,
    extensionId: null,
    extensionVersion: null,
    installInstanceId: null,
    windows: null,
    authorized: true,
    focusedAt: null,
    connectedAt: 1,
    ...extra,
  };
}

/** The key, kind, and link of every entry in a bridge's roster, in the roster's order. */
function listing(bridge: WebSocketBridge): Array<[string, string, string | undefined]> {
  return (bridge.browserRoster ?? []).map((entry) => [entry.key, entry.kind, entry.link]);
}

function chromeKeyOf(bridge: WebSocketBridge): string {
  const key = (bridge.browserRoster ?? []).find((entry) => entry.kind === 'chrome')?.key;
  assert.ok(key, 'a chrome browser is attached');
  return key;
}

/** A call with an empty payload. A rejection is the caller's to assert, so it is not left unhandled meanwhile. */
function ask(bridge: WebSocketBridge, type: MCPMessageType, browser?: string, timeout = 2_000): Promise<Frame> {
  const call = bridge.sendAndWait({ type, payload: {}, ...(browser ? { browser } : {}) }, { timeout });
  call.catch(() => {});
  return call;
}

/**
 * The hub's listener dying under it. The bridge leaves hub mode when its HTTP
 * server reports an error and is no longer listening: it closes what it held
 * as the hub and competes for the port again.
 */
function loseListener(hub: WebSocketBridge): void {
  const server = (hub as unknown as { httpServer: Server | null }).httpServer;
  assert.ok(server, 'the bridge is listening as the hub');
  server.close();
  server.emit('error', Object.assign(new Error('listener lost'), { code: 'EADDRNOTAVAIL' }));
}

describe('a phone this process holds itself, in every mode', { concurrency: false }, () => {
  test('a bridge that never connected lists a phone on its listener, reaches it, and registers an agent with no frame sent', async () => {
    const record = device();
    seed([record]);
    await onStage(async (stage) => {
      const bridge = stage.bridge();
      // No hub's roster and no phone: there is nothing to list.
      assert.equal(bridge.browserRoster, null);
      assert.equal(bridge.isConnected, false);

      const phone = await stage.wifiPhone(bridge, record);
      const key = keyFor(record);
      assert.equal(bridge.currentMode, 'disconnected');
      assert.deepEqual(listing(bridge), [[key, 'android', 'wifi']]);
      assert.equal(phonesOf(bridge)[0].installInstanceId, record.deviceId);
      assert.equal(bridge.isConnected, true);
      assert.equal(bridge.isConnectedTo(key), true);

      const call = ask(bridge, 'mcp:get-dom', key);
      const frame = await phone.answer('mcp:get-dom', { success: true, snapshot: 'from-phone' });
      assert.deepEqual(Object.keys(frame).sort(), ['device', 'id', 'payload', 'type']);
      assert.equal(frame.device, record.deviceId);
      assert.deepEqual(await call, { success: true, snapshot: 'from-phone' });

      // The bridge answers a registration itself here too.
      const named = mintAgentId();
      assert.deepEqual(
        await bridge.sendAndWait({ type: 'agent:register', payload: { agentId: named }, browser: key }, { timeout: 2_000 }),
        { success: true, agentId: named, agentIdShort: named.slice(0, 8) },
      );
      const scoped = await new AgentScope({ environment: {} }).forBrowser(key).ensure(bridge);
      assert.deepEqual(claimedAgentIds().sort(), [named, scoped].sort());

      // A call that names no browser, or one this bridge does not hold, has nowhere to go.
      await assert.rejects(ask(bridge, 'mcp:get-tabs'), { message: NOT_CONNECTED });
      await assert.rejects(ask(bridge, 'mcp:get-tabs', 'android-zzzzzzzz'), { message: NOT_CONNECTED });

      await phone.settle();
      assert.deepEqual(phone.frames.map((sent) => sent.type), ['mcp:get-dom']);
      assert.equal(bridge.isIdle(), true);
    });
  });

  test('a relay with a phone of its own lists it beside the hub\'s browser and sends to each on its own socket', async () => {
    const record = device();
    seed([record]);
    await onStage(async (stage) => {
      const hub = await stage.hub();
      const extension = await stage.extension(hub);
      const relay = await stage.relayOf(hub);
      const phone = await stage.wifiPhone(relay, record);
      const key = keyFor(record);
      const chromeKey = chromeKeyOf(hub);

      assert.deepEqual(listing(relay), [[chromeKey, 'chrome', undefined], [key, 'android', 'wifi']]);
      assert.equal(relay.isConnectedTo(key), true);
      assert.equal(relay.isConnectedTo(chromeKey), true);
      // The hub was told nothing of it. The phone is this process's own.
      assert.deepEqual(listing(hub), [[chromeKey, 'chrome', undefined]]);

      const toPhone = relay.sendAndWait(
        { type: 'mcp:get-tabs', payload: { windowId: 3 }, browser: key },
        { timeout: 2_000 },
      );
      toPhone.catch(() => {});
      const local = await phone.take((frame) => frame.type === 'mcp:get-tabs');
      assert.deepEqual(Object.keys(local).sort(), ['device', 'id', 'payload', 'type']);
      assert.equal(local.device, record.deviceId);
      assert.deepEqual(local.payload, { windowId: 3 });

      const toExtension = relay.sendAndWait(
        { type: 'mcp:get-tabs', payload: { windowId: 4 }, browser: chromeKey },
        { timeout: 2_000 },
      );
      toExtension.catch(() => {});
      const remote = await extension.take((frame) => frame.type === 'mcp:get-tabs');
      // As a stock hub forwards it: no device stamp, no browser field.
      assert.deepEqual(Object.keys(remote).sort(), ['id', 'payload', 'type']);
      assert.deepEqual(remote.payload, { windowId: 4 });

      // Each call is settled by the end it went to.
      extension.send({ id: remote.id, type: 'mcp:result', payload: { success: true, from: 'extension' } });
      phone.send({ id: local.id, type: 'mcp:result', payload: { success: true, from: 'phone' } });
      assert.deepEqual(await toExtension, { success: true, from: 'extension' });
      assert.deepEqual(await toPhone, { success: true, from: 'phone' });

      await extension.settle();
      await phone.settle();
      assert.equal(extension.received('mcp:get-tabs').length, 1);
      assert.equal(phone.received('mcp:get-tabs').length, 1);
      assert.equal(relay.isIdle(), true);
      assert.equal(hub.isIdle(), true);
    });
  });

  test('when the hub lists a key this process holds itself the roster has one entry for it, the local one, and the hub is sent nothing of a call to it', async () => {
    const record = device();
    seed([record]);
    await onStage(async (stage) => {
      const key = keyFor(record);
      const joined = await stage.joinFakeHub((port) => stage.bridge({ port }), [
        hubEntry('chrome-ffffffff', 'chrome'),
        hubEntry(key, 'android', { link: 'usb', installInstanceId: 'a-device-at-the-hub' }),
      ]);
      const relay = joined.bridge;
      assert.deepEqual(listing(relay), [['chrome-ffffffff', 'chrome', undefined], [key, 'android', 'usb']]);

      const phone = await stage.wifiPhone(relay, record);
      assert.deepEqual(listing(relay), [['chrome-ffffffff', 'chrome', undefined], [key, 'android', 'wifi']]);
      assert.deepEqual(phonesOf(relay).map((entry) => entry.installInstanceId), [record.deviceId]);

      // A call to that key, and a registration against it, stay in this process.
      const local = ask(relay, 'mcp:get-dom', key);
      const frame = await phone.answer('mcp:get-dom', { success: true, snapshot: 'from-phone' });
      assert.equal(frame.device, record.deviceId);
      assert.deepEqual(await local, { success: true, snapshot: 'from-phone' });
      const scoped = await new AgentScope({ environment: {} }).forBrowser(key).ensure(relay);
      assert.deepEqual(claimedAgentIds(), [scoped]);
      // The relay's frames reach the hub in the order it wrote them, so all of
      // them are here once it has answered a ping: its hello and nothing else.
      await joined.relay.settle();
      assert.deepEqual(joined.relay.frames.filter((sent) => !String(sent.type).startsWith('relay:')), []);

      // A call to the hub's browser still goes to the hub, named.
      const remote = ask(relay, 'mcp:get-tabs', 'chrome-ffffffff');
      const forwarded = await joined.relay.take((sent) => sent.type === 'mcp:get-tabs');
      assert.equal(forwarded.browser, 'chrome-ffffffff');
      assert.equal(Object.prototype.hasOwnProperty.call(forwarded, 'device'), false);
      joined.relay.send({ id: forwarded.id, type: 'mcp:result', payload: { success: true, from: 'hub' } });
      assert.deepEqual(await remote, { success: true, from: 'hub' });

      // Once the phone held here is gone, the hub's entry under that key
      // shows again and a call to it is the hub's to carry.
      phone.socket.close();
      await phone.whenClosed();
      assert.equal(await until(() => listing(relay)[1]?.[2] === 'usb'), true);
      assert.deepEqual(claimedAgentIds(), []);
      const viaHub = ask(relay, 'mcp:get-dom', key);
      const carried = await joined.relay.take((sent) => sent.type === 'mcp:get-dom');
      assert.equal(carried.browser, key);
      joined.relay.send({ id: carried.id, type: 'mcp:result', payload: { success: true, from: 'hub' } });
      assert.deepEqual(await viaHub, { success: true, from: 'hub' });
      assert.equal(phone.received('mcp:get-dom').length, 1);
    });
  });

  test('behind a hub that sends no roster a bridge has none, and with a phone of its own the roster is that phone alone', async () => {
    const record = device();
    seed([record]);
    await onStage(async (stage) => {
      const joined = await stage.joinFakeHub((port) => stage.bridge({ port }));
      const relay = joined.bridge;
      const key = keyFor(record);
      // Null is how a session knows a hub that takes no browser name.
      assert.equal(relay.browserRoster, null);
      assert.equal(relay.isConnected, true);

      const phone = await stage.wifiPhone(relay, record);
      assert.deepEqual(listing(relay), [[key, 'android', 'wifi']]);

      // That hub's one browser has no key to name it by. A call that names
      // none still goes to it, as the frame such a hub has always understood.
      const unnamed = ask(relay, 'mcp:get-tabs');
      const forwarded = await joined.relay.take((sent) => sent.type === 'mcp:get-tabs');
      assert.deepEqual(Object.keys(forwarded).sort(), ['id', 'payload', 'type']);
      joined.relay.send({ id: forwarded.id, type: 'mcp:result', payload: { success: true, from: 'hub' } });
      assert.deepEqual(await unnamed, { success: true, from: 'hub' });

      const local = ask(relay, 'mcp:get-dom', key);
      const frame = await phone.answer('mcp:get-dom', { success: true, snapshot: 'from-phone' });
      assert.equal(frame.device, record.deviceId);
      assert.deepEqual(await local, { success: true, snapshot: 'from-phone' });
      await joined.relay.settle();
      assert.deepEqual(joined.relay.received('mcp:get-dom'), []);
      await phone.settle();
      assert.deepEqual(phone.received('mcp:get-tabs'), []);

      phone.socket.close();
      await phone.whenClosed();
      assert.equal(await until(() => relay.browserRoster === null), true);
    });
  });

  test('behind a hub that sends no roster a session with a phone of its own still reaches that hub\'s browser, and the phone when the call is tied to it', async () => {
    const record = device();
    seed([record]);
    await onStage(async (stage) => {
      const joined = await stage.joinFakeHub((port) => stage.bridge({ port }));
      const relay = joined.bridge;
      const key = keyFor(record);
      const session = new AgentScope({ environment: {} });
      /** Where a call of the session's would go, as the two routed senders decide it. */
      const routeOf = (call?: { browser?: unknown; tabId?: number | null }): Frame => {
        const routed = routeBrowserCall(relay, session, call);
        return routed.ok
          ? { ok: true, browser: routed.browser, unplaced: routed.unplaced === true }
          : { ok: false, failure: routed.failure };
      };
      const toHub = { ok: true, browser: null, unplaced: false };
      const before = [routeOf(), routeOf({ browser: 'chrome' })];
      assert.deepEqual(before, [toHub, { ...toHub, unplaced: true }]);

      const phone = await stage.wifiPhone(relay, record);
      assert.equal(relay.hubTakesNoBrowser, true);
      assert.deepEqual(listing(relay), [[key, 'android', 'wifi']]);

      // The phone changes nothing for a call that is not tied to it. The hub's
      // one browser has no key, so the call carries no name, as before.
      assert.deepEqual([routeOf(), routeOf({ browser: 'chrome' })], before);
      const unnamed = sendBrowserMessage(relay, session, { type: 'mcp:get-tabs', payload: {} }, { timeout: 2_000 });
      unnamed.catch(() => {});
      const forwarded = await joined.relay.take((sent) => sent.type === 'mcp:get-tabs');
      assert.deepEqual(Object.keys(forwarded).sort(), ['id', 'payload', 'type']);
      joined.relay.send({ id: forwarded.id, type: 'mcp:result', payload: { success: true, from: 'hub' } });
      assert.deepEqual(await unnamed, { success: true, from: 'hub' });

      // The phone is reached by its kind and by its key, on its own socket.
      assert.deepEqual(routeOf({ browser: 'android' }), { ok: true, browser: key, unplaced: false });
      assert.deepEqual(routeOf({ browser: key }), { ok: true, browser: key, unplaced: false });
      const named = sendAgentScopedBridgeMessage(relay, session, 'mcp:get-tabs', {}, { browser: 'android', timeout: 2_000 });
      named.catch(() => {});
      const frame = await phone.answer('mcp:get-tabs', { success: true, from: 'phone' });
      assert.equal(frame.device, record.deviceId);
      assert.equal((await named).from, 'phone');
      await joined.relay.settle();
      assert.deepEqual(joined.relay.received('agent:register'), []);
      assert.equal(joined.relay.received('mcp:get-tabs').length, 1);

      // The session is on the phone now and stays there until it names the browser.
      assert.equal(session.browserSession().current, key);
      assert.deepEqual(routeOf(), { ok: true, browser: key, unplaced: false });
      assert.deepEqual(routeOf({ browser: 'chrome' }), { ...toHub, unplaced: true });

      // A name that is neither the phone nor the hub's browser is refused as it is with no phone held.
      const safari = routeOf({ browser: 'safari' });
      assert.equal(safari.ok, false);
      assert.equal((safari.failure as Frame).errorCode, 'BROWSER_CHOICE_UNAVAILABLE');

      // A phone that is named and not attached is answered from what this process holds.
      const gone = routeOf({ browser: 'android-notthere' });
      assert.equal(gone.ok, false);
      assert.equal((gone.failure as Frame).errorCode, 'BROWSER_NOT_CONNECTED');
      assert.deepEqual((gone.failure as Frame).connectedBrowsers, [key]);
    });
  });

  test('behind a hub that sends no roster and says it has no browser, a call that names none is told only the phone is there', async () => {
    const record = device();
    seed([record]);
    await onStage(async (stage) => {
      const joined = await stage.joinFakeHub((port) => stage.bridge({ port }));
      const relay = joined.bridge;
      const key = keyFor(record);
      await stage.wifiPhone(relay, record);
      // The hub's one browser leaves. A hub from before the roster says so with its flag alone.
      joined.relay.send({
        type: 'relay:state',
        hubInstanceId: 'fake-hub',
        extensionConnected: false,
        relayCount: 1,
        lastExtensionHeartbeatAt: null,
        lastDisconnectReason: null,
      });
      assert.equal(await until(() => relay.topology.extensionConnected === false), true);
      assert.equal(relay.hubTakesNoBrowser, true);

      const routed = routeBrowserCall(relay, new AgentScope({ environment: {} }));
      assert.equal(routed.ok, false);
      const failure = (routed as { failure: Frame }).failure;
      assert.equal(failure.errorCode, 'BROWSER_NOT_CONNECTED');
      assert.deepEqual(failure.connectedBrowsers, [key]);
      await joined.relay.settle();
      assert.deepEqual(joined.relay.received('mcp:get-tabs'), []);
    });
  });

  test('the relay\'s own phone leaving fails no call to the hub\'s extension, in flight or after, and changes nothing the relay knows of its hub', async () => {
    const record = device();
    seed([record]);
    await onStage(async (stage) => {
      const hub = await stage.hub();
      const extension = await stage.extension(hub);
      const relay = await stage.relayOf(hub);
      const phone = await stage.wifiPhone(relay, record);
      const key = keyFor(record);
      const chromeKey = chromeKeyOf(hub);

      const toExtension = ask(relay, 'mcp:get-tabs', chromeKey, 5_000);
      const held = await extension.take((frame) => frame.type === 'mcp:get-tabs');
      const toPhone = ask(relay, 'mcp:get-dom', key, 5_000);
      await phone.take((frame) => frame.type === 'mcp:get-dom');

      phone.socket.close();
      // Only what the phone was holding fails.
      await assert.rejects(toPhone, (error: unknown) => {
        assert.equal((error as Error).message, 'Extension disconnected');
        assert.equal(bridgeDisconnectReason(error), 'extension_disconnected');
        return true;
      });
      assert.equal(relay.isConnectedTo(key), false);
      assert.deepEqual(listing(relay), [[chromeKey, 'chrome', undefined]]);
      assert.equal(relay.isConnected, true);
      assert.equal(relay.topology.extensionConnected, true);
      assert.equal(relay.topology.lastDisconnectReason, null);

      extension.send({ id: held.id, type: 'mcp:result', payload: { success: true, from: 'extension' } });
      assert.deepEqual(await toExtension, { success: true, from: 'extension' });

      const next = ask(relay, 'mcp:get-tabs', chromeKey);
      await extension.answer('mcp:get-tabs', { success: true, again: true });
      assert.deepEqual(await next, { success: true, again: true });

      // A call that still names the phone is the hub's to refuse now. It holds no such browser.
      const gone = await ask(relay, 'mcp:get-dom', key);
      assert.equal(gone.success, false);
      assert.equal(gone.code, 'BROWSER_NOT_CONNECTED');
      assert.equal(relay.isIdle(), true);
      assert.equal(hub.isIdle(), true);
    });
  });

  test('the hub\'s last browser leaving fails no call in flight to the relay\'s own phone', async () => {
    const record = device();
    seed([record]);
    await onStage(async (stage) => {
      const hub = await stage.hub();
      const extension = await stage.extension(hub);
      const relay = await stage.relayOf(hub);
      const phone = await stage.wifiPhone(relay, record);
      const key = keyFor(record);
      const chromeKey = chromeKeyOf(hub);

      const toPhone = ask(relay, 'mcp:get-dom', key, 5_000);
      const local = await phone.take((frame) => frame.type === 'mcp:get-dom');
      const toExtension = ask(relay, 'mcp:get-tabs', chromeKey, 5_000);
      await extension.take((frame) => frame.type === 'mcp:get-tabs');

      extension.socket.close();
      // The call the extension held fails, as it does with no phone.
      await assert.rejects(toExtension, { message: 'Extension disconnected' });
      assert.deepEqual(listing(relay), [[key, 'android', 'wifi']]);
      // The relay has no extension to reach any more, and still has its phone.
      assert.equal(relay.topology.extensionConnected, false);
      assert.equal(relay.isConnected, true);
      await assert.rejects(ask(relay, 'mcp:get-tabs'), { message: NOT_CONNECTED });

      phone.send({ id: local.id, type: 'mcp:result', payload: { success: true, snapshot: 'from-phone' } });
      assert.deepEqual(await toPhone, { success: true, snapshot: 'from-phone' });
      assert.equal(relay.isIdle(), true);

      // The relay was told why the hub's browser went. Its own phone coming
      // back on a new socket, in place of the old one, changes none of that.
      assert.equal(relay.topology.lastDisconnectReason, 'extension_disconnected');
      const again = await stage.wifiPhone(relay, record);
      await phone.whenClosed();
      assert.equal(relay.topology.lastDisconnectReason, 'extension_disconnected');
      assert.equal(relay.topology.extensionConnected, false);
      const next = ask(relay, 'mcp:get-dom', key);
      await again.answer('mcp:get-dom', { success: true, snapshot: 'new-socket' });
      assert.deepEqual(await next, { success: true, snapshot: 'new-socket' });
    });
  });

  test('a phone a relay holds cannot settle the relay\'s call to its hub by naming its id', async () => {
    const record = device();
    seed([record]);
    await onStage(async (stage) => {
      const hub = await stage.hub();
      const extension = await stage.extension(hub);
      const relay = await stage.relayOf(hub);
      const phone = await stage.wifiPhone(relay, record);
      const chromeKey = chromeKeyOf(hub);

      const progress: Frame[] = [];
      const call = relay.sendAndWait(
        { type: 'mcp:get-tabs', payload: {}, browser: chromeKey },
        { timeout: 2_000, onProgress: (frame) => progress.push(frame.payload) },
      );
      call.catch(() => {});
      // The hub forwards a relay's frame under the id the relay gave it.
      const frame = await extension.take((candidate) => candidate.type === 'mcp:get-tabs');

      phone.send({ id: frame.id, type: 'mcp:progress', payload: { forged: true } });
      phone.send({ id: frame.id, type: 'mcp:error', payload: { success: false, forged: true } });
      phone.send({ id: frame.id, type: 'mcp:result', payload: { success: true, forged: true } });
      // The relay has read all three by the time it answers this ping.
      await phone.settle();
      assert.equal(relay.topology.pendingRequestCount, 1);

      extension.send({ id: frame.id, type: 'mcp:result', payload: { success: true, from: 'extension' } });
      assert.deepEqual(await call, { success: true, from: 'extension' });
      assert.deepEqual(progress, []);
    });
  });

  test('a hub cannot settle a call to a phone its relay holds', async () => {
    const record = device();
    seed([record]);
    await onStage(async (stage) => {
      const joined = await stage.joinFakeHub((port) => stage.bridge({ port }), [hubEntry('chrome-ffffffff', 'chrome')]);
      const relay = joined.bridge;
      const phone = await stage.wifiPhone(relay, record);

      const progress: Frame[] = [];
      const call = relay.sendAndWait(
        { type: 'mcp:get-dom', payload: {}, browser: keyFor(record) },
        { timeout: 2_000, onProgress: (frame) => progress.push(frame.payload) },
      );
      call.catch(() => {});
      const frame = await phone.take((candidate) => candidate.type === 'mcp:get-dom');

      joined.relay.send({ id: frame.id, type: 'mcp:progress', payload: { forged: true } });
      joined.relay.send({ id: frame.id, type: 'mcp:error', payload: { success: false, forged: true } });
      joined.relay.send({ id: frame.id, type: 'mcp:result', payload: { success: true, forged: true } });
      // The relay has read all three by the time it answers this ping.
      await joined.relay.settle();
      assert.equal(relay.topology.pendingRequestCount, 1);

      phone.send({ id: frame.id, type: 'mcp:progress', payload: { progress: 50 } });
      phone.send({ id: frame.id, type: 'mcp:result', payload: { success: true, snapshot: 'from-phone' } });
      assert.deepEqual(await call, { success: true, snapshot: 'from-phone' });
      assert.deepEqual(progress, [{ progress: 50 }]);
      assert.equal(relay.isIdle(), true);
    });
  });

  test('a call to a held phone that is never answered times out and leaves nothing behind outside hub mode', async () => {
    const first = device();
    const second = device();
    seed([first, second]);
    await onStage(async (stage) => {
      const lone = stage.bridge();
      const lonePhone = await stage.wifiPhone(lone, first);
      const hub = await stage.hub();
      const relay = await stage.relayOf(hub);
      const relayPhone = await stage.wifiPhone(relay, second);

      for (const [bridge, phone, record] of [[lone, lonePhone, first], [relay, relayPhone, second]] as const) {
        const key = keyFor(record);
        await assert.rejects(ask(bridge, 'mcp:get-dom', key, 50), /timed out after 50ms/);
        assert.equal(bridge.isIdle(), true, `${bridge.currentMode}: the route went with the call`);

        // The answer comes too late to settle anything, and the phone is still there for the next call.
        const late = await phone.take((frame) => frame.type === 'mcp:get-dom');
        phone.send({ id: late.id, type: 'mcp:result', payload: { success: true, snapshot: 'late' } });
        const next = ask(bridge, 'mcp:get-dom', key);
        await phone.answer('mcp:get-dom', { success: true, snapshot: 'in-time' });
        assert.deepEqual(await next, { success: true, snapshot: 'in-time' });
        assert.equal(bridge.isIdle(), true);
      }
    });
  });

  test('a hub that loses its listener keeps a phone on the Wi-Fi listener, closes one on its own port, and reaches the first again as the hub', async () => {
    const wireless = device();
    const cabled = device();
    seed([wireless, cabled]);
    await onStage(async (stage) => {
      const hub = await stage.hub(QUICK);
      const extension = await stage.extension(hub);
      const usb = await stage.usbPhone(hub, cabled);
      const wifi = await stage.wifiPhone(hub, wireless);
      const key = keyFor(wireless);
      assert.equal((hub.browserRoster ?? []).length, 3);

      const kept = mintAgentId();
      const dropped = mintAgentId();
      await hub.sendAndWait({ type: 'agent:register', payload: { agentId: kept }, browser: key }, { timeout: 2_000 });
      await hub.sendAndWait(
        { type: 'agent:register', payload: { agentId: dropped }, browser: keyFor(cabled) },
        { timeout: 2_000 },
      );
      const inFlight = ask(hub, 'mcp:get-dom', key, 5_000);
      const asked = await wifi.take((frame) => frame.type === 'mcp:get-dom');
      const onTheCable = ask(hub, 'mcp:get-dom', keyFor(cabled), 5_000);
      await usb.take((frame) => frame.type === 'mcp:get-dom');
      const inTheBrowser = ask(hub, 'mcp:get-tabs', undefined, 5_000);
      await extension.take((frame) => frame.type === 'mcp:get-tabs');

      loseListener(hub);

      // What it held as the hub is gone in the same turn. The phone on the listener is not.
      assert.equal(hub.currentMode, 'disconnected');
      assert.deepEqual(listing(hub), [[key, 'android', 'wifi']]);
      assert.equal(hub.isConnectedTo(key), true);
      assert.equal(hub.isConnected, true);
      // Leaving hub mode fails the calls in flight on the sockets that went with it.
      for (const lost of [onTheCable, inTheBrowser]) {
        await assert.rejects(lost, (error: unknown) => {
          assert.equal((error as Error).message, 'Bridge disconnected');
          assert.equal(bridgeDisconnectReason(error), 'hub_server_error');
          return true;
        });
      }
      // The call to the phone that stays is still in flight. The phone did
      // what it was asked, and its answer finds the caller.
      assert.equal(hub.topology.pendingRequestCount, 1);
      wifi.send({ id: asked.id, type: 'mcp:result', payload: { success: true, snapshot: 'across-the-loss' } });
      assert.deepEqual(await inFlight, { success: true, snapshot: 'across-the-loss' });
      assert.equal(hub.isIdle(), true);

      await usb.whenClosed();
      await extension.whenClosed();
      assert.equal(wifi.socket.readyState, WebSocket.OPEN);
      // The agent registered against the phone that went gave its place back. The other kept its own.
      assert.equal(await until(() => claimedAgentIds().length === 1), true);
      assert.deepEqual(claimedAgentIds(), [kept]);

      // It competes for a port again, and as the hub with no extension it still reaches the phone.
      assert.equal(await until(() => hub.currentMode === 'hub'), true);
      assert.deepEqual(listing(hub), [[key, 'android', 'wifi']]);
      const next = ask(hub, 'mcp:get-dom', key);
      const frame = await wifi.answer('mcp:get-dom', { success: true, snapshot: 'from-phone' });
      assert.equal(frame.device, wireless.deviceId);
      assert.deepEqual(await next, { success: true, snapshot: 'from-phone' });
      await assert.rejects(ask(hub, 'mcp:get-tabs'), { message: NOT_CONNECTED });
      assert.equal(hub.isIdle(), true);
    });
  });

  test('a hub handing over its port ends the drain at once when only a phone on its listener is left, unless a relay still waits on that phone', async () => {
    const record = device();
    seed([record]);
    await onStage(async (stage) => {
      type Handoff = { successorId: string; socket: unknown; phase: string; timer: unknown; drainDeadline: number | null };
      const draining = (): Handoff => ({
        successorId: 'successor',
        socket: null,
        phase: 'draining',
        timer: null,
        drainDeadline: Date.now() + 60_000,
      });
      const inner = (bridge: WebSocketBridge) => bridge as unknown as {
        hubHandoff: Handoff | null;
        _advanceHubHandoff(handoff: Handoff): void;
        _abandonHub(reason: string): void;
      };
      const key = keyFor(record);

      // A relay's call to the phone is in flight: the drain waits for it, and ends once it is answered.
      const hub = await stage.hub({ ...QUICK, hubHandoffPollMs: 20, hubHandoffDrainMs: 60_000 });
      const wifi = await stage.wifiPhone(hub, record);
      const relay = await stage.relayOf(hub, QUICK);
      const fromRelay = ask(relay, 'mcp:get-dom', key, 5_000);
      const askedByRelay = await wifi.take((frame) => frame.type === 'mcp:get-dom');
      const waiting = draining();
      // Nothing holds the port here, so the hub is back in hub mode within
      // milliseconds. Its leaving is noted as it happens: a poll can miss it.
      const left: string[] = [];
      const abandon = inner(hub)._abandonHub.bind(hub);
      inner(hub)._abandonHub = (reason) => {
        left.push(reason);
        abandon(reason);
      };
      inner(hub).hubHandoff = waiting;
      inner(hub)._advanceHubHandoff(waiting);
      assert.equal(hub.currentMode, 'hub');
      assert.equal(inner(hub).hubHandoff, waiting);
      wifi.send({ id: askedByRelay.id, type: 'mcp:result', payload: { success: true, snapshot: 'for-the-relay' } });
      assert.deepEqual(await fromRelay, { success: true, snapshot: 'for-the-relay' });
      assert.equal(await until(() => left.length > 0), true);
      assert.deepEqual(left, ['hub_handed_off']);
      assert.equal(inner(hub).hubHandoff, null);
      assert.deepEqual(listing(hub), [[key, 'android', 'wifi']]);

      // A call of the hub's own to the phone does not hold the drain: it ends in the same turn, and the call goes on.
      assert.equal(await until(() => hub.currentMode === 'hub'), true);
      const own = ask(hub, 'mcp:get-dom', key, 5_000);
      const asked = await wifi.take((frame) => frame.type === 'mcp:get-dom');
      const next = draining();
      inner(hub).hubHandoff = next;
      inner(hub)._advanceHubHandoff(next);
      assert.equal(inner(hub).hubHandoff, null);
      assert.notEqual(hub.currentMode, 'hub');
      assert.deepEqual(listing(hub), [[key, 'android', 'wifi']]);
      wifi.send({ id: asked.id, type: 'mcp:result', payload: { success: true, snapshot: 'across-the-handover' } });
      assert.deepEqual(await own, { success: true, snapshot: 'across-the-handover' });
      assert.equal(wifi.socket.readyState, WebSocket.OPEN);
    });
  });

  test('a relay with a phone on its listener promotes to hub when its hub goes, and with no extension still lists and reaches the phone', async () => {
    const record = device();
    seed([record]);
    await onStage(async (stage) => {
      const hub = await stage.hub();
      await stage.extension(hub);
      const relay = await stage.relayOf(hub, QUICK);
      const phone = await stage.wifiPhone(relay, record);
      const key = keyFor(record);
      assert.equal(listing(relay).length, 2);

      hub.disconnect();
      assert.equal(await until(() => relay.currentMode === 'hub'), true);

      // The extension went with the old hub and none has come to the new one.
      assert.deepEqual(listing(relay), [[key, 'android', 'wifi']]);
      assert.equal(relay.isConnectedTo(key), true);
      assert.equal(relay.isConnected, true);
      assert.equal(relay.topology.extensionConnected, false);
      assert.equal(phone.socket.readyState, WebSocket.OPEN);

      const call = ask(relay, 'mcp:get-dom', key);
      const frame = await phone.answer('mcp:get-dom', { success: true, snapshot: 'from-phone' });
      assert.deepEqual(Object.keys(frame).sort(), ['device', 'id', 'payload', 'type']);
      assert.equal(frame.device, record.deviceId);
      assert.deepEqual(await call, { success: true, snapshot: 'from-phone' });

      // A call that names no browser is still refused, and the phone is sent nothing of it.
      await assert.rejects(ask(relay, 'mcp:get-tabs'), { message: NOT_CONNECTED });
      await phone.settle();
      assert.deepEqual(phone.frames.map((sent) => sent.type), ['mcp:get-dom']);
      assert.equal(relay.isIdle(), true);

      // A second process that joins the new hub is told of the phone and reaches it through the hub.
      const joiner = await stage.relayOf(relay);
      assert.deepEqual(listing(joiner), [[key, 'android', 'wifi']]);
      const through = ask(joiner, 'mcp:get-dom', key);
      await phone.answer('mcp:get-dom', { success: true, snapshot: 'through-the-hub' });
      assert.deepEqual(await through, { success: true, snapshot: 'through-the-hub' });
    });
  });

  test('a phone attached before connect resolves is listed and reached once the bridge is the hub', async () => {
    const record = device();
    seed([record]);
    await onStage(async (stage) => {
      const bridge = stage.bridge();
      const phone = await stage.wifiPhone(bridge, record);
      const key = keyFor(record);
      assert.equal(bridge.currentMode, 'disconnected');

      await bridge.connect();
      assert.equal(bridge.currentMode, 'hub');
      assert.deepEqual(listing(bridge), [[key, 'android', 'wifi']]);
      assert.equal(bridge.isConnectedTo(key), true);

      const call = ask(bridge, 'mcp:get-dom', key);
      const frame = await phone.answer('mcp:get-dom', { success: true, snapshot: 'from-phone' });
      assert.equal(frame.device, record.deviceId);
      assert.deepEqual(await call, { success: true, snapshot: 'from-phone' });

      // A call that names no browser is still refused, and the phone is sent nothing of it.
      await assert.rejects(ask(bridge, 'mcp:get-tabs'), { message: NOT_CONNECTED });
      await phone.settle();
      assert.deepEqual(phone.frames.map((sent) => sent.type), ['mcp:get-dom']);

      // A browser that attaches afterwards is listed beside it and takes the call that names none.
      const extension = await stage.extension(bridge);
      assert.deepEqual(listing(bridge), [[key, 'android', 'wifi'], [chromeKeyOf(bridge), 'chrome', undefined]]);
      const unnamed = ask(bridge, 'mcp:get-tabs');
      await extension.answer('mcp:get-tabs', { success: true, from: 'extension' });
      assert.deepEqual(await unnamed, { success: true, from: 'extension' });
      await phone.settle();
      assert.deepEqual(phone.frames.map((sent) => sent.type), ['mcp:get-dom']);
    });
  });

  test('a phone attached before connect resolves is listed beside the hub\'s entries and reached on its own socket once the bridge is a relay', async () => {
    const local = device();
    const cabled = device();
    seed([local, cabled]);
    await onStage(async (stage) => {
      const hub = await stage.hub();
      const hubPhone = await stage.usbPhone(hub, cabled);
      const bridge = stage.bridge({ port: hub.listeningPort() });
      const phone = await stage.wifiPhone(bridge, local);
      assert.equal(bridge.currentMode, 'disconnected');
      assert.deepEqual(listing(bridge), [[keyFor(local), 'android', 'wifi']]);

      await bridge.connect();
      assert.equal(bridge.currentMode, 'relay');
      assert.deepEqual(listing(bridge), [[keyFor(cabled), 'android', 'usb'], [keyFor(local), 'android', 'wifi']]);
      // The hub lists its own phone only.
      assert.deepEqual(listing(hub), [[keyFor(cabled), 'android', 'usb']]);

      // The phone held here is reached here, and the hub's through the hub, each stamped by whoever holds it.
      const here = ask(bridge, 'mcp:get-dom', keyFor(local));
      const mine = await phone.answer('mcp:get-dom', { success: true, snapshot: 'held-here' });
      assert.equal(mine.device, local.deviceId);
      assert.deepEqual(await here, { success: true, snapshot: 'held-here' });
      const there = ask(bridge, 'mcp:get-dom', keyFor(cabled));
      const theirs = await hubPhone.answer('mcp:get-dom', { success: true, snapshot: 'held-at-the-hub' });
      assert.equal(theirs.device, cabled.deviceId);
      assert.deepEqual(await there, { success: true, snapshot: 'held-at-the-hub' });

      // A call that names no browser is refused by the hub, which has no browser to give, and neither phone is sent it.
      assert.deepEqual(await ask(bridge, 'mcp:get-tabs'), { success: false, error: 'extension_not_connected' });
      await phone.settle();
      await hubPhone.settle();
      assert.deepEqual(phone.frames.map((sent) => sent.type), ['mcp:get-dom']);
      assert.deepEqual(hubPhone.frames.map((sent) => sent.type), ['mcp:get-dom']);
      assert.equal(bridge.isIdle(), true);
      assert.equal(hub.isIdle(), true);
    });
  });

  test('a call in flight to the relay\'s own phone goes on when the hub connection drops, and the phone\'s answer settles it', async () => {
    const record = device();
    seed([record]);
    await onStage(async (stage) => {
      const hub = await stage.hub();
      const relay = await stage.relayOf(hub, QUICK);
      const phone = await stage.wifiPhone(relay, record);
      const key = keyFor(record);

      // A phone attaching to a relay says nothing about that relay's hub, which has no browser.
      assert.equal(relay.topology.extensionConnected, false);
      assert.equal(relay.isConnected, true);
      await assert.rejects(ask(relay, 'mcp:get-tabs'), { message: NOT_CONNECTED });

      const inFlight = ask(relay, 'mcp:get-dom', key, 5_000);
      const first = await phone.take((frame) => frame.type === 'mcp:get-dom');

      const hubId = hub.topology.instanceId;
      hub.disconnect();
      // The hub never carried this call. The relay notices the hub is gone and goes on waiting for the phone.
      assert.equal(await until(() => relay.topology.activeHubInstanceId !== hubId), true);
      assert.equal(relay.topology.pendingRequestCount, 1);
      assert.equal(phone.socket.readyState, WebSocket.OPEN);
      assert.equal(relay.isConnectedTo(key), true);

      // The next call reaches the phone, whether or not this process has taken the port yet.
      const next = ask(relay, 'mcp:get-dom', key);
      await phone.answer('mcp:get-dom', { success: true, snapshot: 'after-the-drop' });
      assert.deepEqual(await next, { success: true, snapshot: 'after-the-drop' });

      // The phone did what the first call asked, and its answer finds the caller.
      phone.send({ id: first.id, type: 'mcp:result', payload: { success: true, snapshot: 'across-the-drop' } });
      assert.deepEqual(await inFlight, { success: true, snapshot: 'across-the-drop' });
      assert.equal(relay.isIdle(), true);

      assert.equal(await until(() => relay.currentMode === 'hub'), true);
      const asHub = ask(relay, 'mcp:get-dom', key);
      await phone.answer('mcp:get-dom', { success: true, snapshot: 'as-the-hub' });
      assert.deepEqual(await asHub, { success: true, snapshot: 'as-the-hub' });
      assert.equal(relay.isIdle(), true);
    });
  });

  test('when the hub is lost a relay fails the call the hub was carrying and keeps the one to its own phone', async () => {
    const record = device();
    seed([record]);
    await onStage(async (stage) => {
      const hub = await stage.hub();
      const extension = await stage.extension(hub);
      const relay = await stage.relayOf(hub, QUICK);
      const phone = await stage.wifiPhone(relay, record);
      const progress: Frame[] = [];

      const held = relay.sendAndWait(
        { type: 'mcp:get-dom', payload: {}, browser: keyFor(record) },
        { timeout: 5_000, onProgress: (update) => void progress.push(update.payload) },
      );
      held.catch(() => {});
      const asked = await phone.take((frame) => frame.type === 'mcp:get-dom');
      const carried = ask(relay, 'mcp:get-tabs', undefined, 5_000);
      await extension.take((frame) => frame.type === 'mcp:get-tabs');

      hub.disconnect();
      await assert.rejects(carried, { message: 'Lost connection to hub' });

      // The held call kept its progress listener and its route as well as its place.
      phone.send({ id: asked.id, type: 'mcp:progress', payload: { step: 1 } });
      phone.send({ id: asked.id, type: 'mcp:result', payload: { success: true, snapshot: 'across-the-drop' } });
      assert.deepEqual(await held, { success: true, snapshot: 'across-the-drop' });
      assert.deepEqual(progress, [{ step: 1 }]);
      assert.equal(relay.isIdle(), true);
    });
  });

  test('a call in flight to a held phone goes on when this process takes the hub port over, and the old hub going does not fail it', async () => {
    const record = device();
    seed([record]);
    await onStage(async (stage) => {
      const hub = await stage.hub();
      const extension = await stage.extension(hub);
      const relay = await stage.relayOf(hub);
      const phone = await stage.wifiPhone(relay, record);

      const held = ask(relay, 'mcp:get-dom', keyFor(record), 5_000);
      const asked = await phone.take((candidate) => candidate.type === 'mcp:get-dom');
      const carried = ask(relay, 'mcp:get-tabs', undefined, 5_000);
      const forwarded = await extension.take((candidate) => candidate.type === 'mcp:get-tabs');

      // White box. The local service takes the port over once the hub has
      // released it, which needs a running service to answer a health probe.
      // The two steps are made here by hand: the hub stops listening, and the
      // relay binds the port and retires its connection to the old hub.
      const inner = relay as unknown as {
        hubConnection: WebSocket | null;
        retiredRequestIds: Set<string>;
        _takeOverHub(socket: WebSocket): Promise<void>;
      };
      const oldSocket = inner.hubConnection;
      assert.ok(oldSocket, 'the relay is connected to its hub');
      const listener = (hub as unknown as { httpServer: Server | null }).httpServer;
      assert.ok(listener, 'the hub is listening');
      listener.close();
      await delay(20);
      await inner._takeOverHub(oldSocket);
      assert.equal(relay.currentMode, 'hub');
      // Only the call the old hub is carrying is noted to end with the old hub's socket.
      assert.deepEqual([...inner.retiredRequestIds], [forwarded.id]);

      hub.disconnect();
      await assert.rejects(carried, { message: 'Lost connection to hub' });
      assert.equal(relay.topology.pendingRequestCount, 1);
      phone.send({ id: asked.id, type: 'mcp:result', payload: { success: true, snapshot: 'across-the-takeover' } });
      assert.deepEqual(await held, { success: true, snapshot: 'across-the-takeover' });
      assert.equal(relay.isIdle(), true);
    });
  });

  test('a phone on a relay\'s listener whose binding is removed is closed and sent nothing, and the hub\'s extension stays reachable', async () => {
    const record = device();
    seed([record]);
    await onStage(async (stage) => {
      const hub = await stage.hub();
      const extension = await stage.extension(hub);
      const relay = await stage.relayOf(hub);
      const phone = await stage.wifiPhone(relay, record);
      const key = keyFor(record);
      const chromeKey = chromeKeyOf(hub);
      const scoped = await new AgentScope({ environment: {} }).forBrowser(key).ensure(relay);
      assert.deepEqual(claimedAgentIds(), [scoped]);

      removeBinding(record.deviceId);
      await assert.rejects(ask(relay, 'mcp:get-dom', key), (error: unknown) => {
        const refused = error as { code?: string; browser?: string; connectedBrowsers?: string[] };
        assert.equal(refused.code, 'BROWSER_NOT_CONNECTED');
        assert.equal(refused.browser, key);
        // What a call from here can still name: the hub's browser.
        assert.deepEqual(refused.connectedBrowsers, [chromeKey]);
        return true;
      });
      assert.deepEqual(await phone.whenClosed(), { code: 1008, reason: 'Pairing ended' });
      assert.deepEqual(phone.frames, []);
      assert.deepEqual(claimedAgentIds(), []);
      assert.equal(await until(() => !relay.isConnectedTo(key)), true);
      // The close was this relay's own business. What it knows of its hub is as it was.
      assert.equal(relay.topology.lastDisconnectReason, null);

      const call = ask(relay, 'mcp:get-tabs', chromeKey);
      await extension.answer('mcp:get-tabs', { success: true, from: 'extension' });
      assert.deepEqual(await call, { success: true, from: 'extension' });
    });
  });

  test('a shutdown closes every phone a bridge holds and gives back its agents, in every mode', async () => {
    const records = [device(), device(), device(), device()];
    seed(records);
    await onStage(async (stage) => {
      const [alone, atHub, cabled, atRelay] = records;
      const lone = stage.bridge();
      const hub = await stage.hub();
      const relay = await stage.relayOf(hub);
      const phones = [
        await stage.wifiPhone(lone, alone),
        await stage.wifiPhone(hub, atHub),
        await stage.usbPhone(hub, cabled),
        await stage.wifiPhone(relay, atRelay),
      ];
      for (const [bridge, record] of [[lone, alone], [hub, atHub], [hub, cabled], [relay, atRelay]] as const) {
        await bridge.sendAndWait(
          { type: 'agent:register', payload: { agentId: mintAgentId() }, browser: keyFor(record) },
          { timeout: 2_000 },
        );
      }
      assert.equal(claimedAgentIds().length, 4);

      relay.disconnect();
      lone.disconnect();
      hub.disconnect();

      for (const phone of phones) await phone.whenClosed();
      assert.equal(await until(() => claimedAgentIds().length === 0), true);
      for (const bridge of [lone, hub, relay]) {
        assert.equal(bridge.currentMode, 'disconnected');
        assert.equal(bridge.browserRoster, null);
        assert.equal(bridge.isConnected, false);
      }
    });
  });
});

/** What a frame is answered with when the agent it names holds no place against the phone. */
const NOT_REGISTERED = {
  success: false,
  error: 'AGENT_NOT_REGISTERED',
  errorCode: 'AGENT_NOT_REGISTERED',
  code: 'AGENT_NOT_REGISTERED',
};

/** One call of a session's own, as a tool handler makes it, to the browser it names. */
function callAs(bridge: WebSocketBridge, session: AgentScope, browser: string): Promise<Frame> {
  const call = sendAgentScopedBridgeMessage(bridge, session, 'mcp:get-tabs', {}, { browser, timeout: 2_000 });
  call.catch(() => {});
  return call;
}

/** The phone's socket closes and the same device comes back on a new one. Every place against it is given back first. */
async function comeBack(stage: Stage, hub: WebSocketBridge, phone: Peer, record: DeviceRecord): Promise<Peer> {
  phone.socket.close();
  await phone.whenClosed();
  assert.equal(await until(() => claimedAgentIds().length === 0), true, 'the closed slot gave its places back');
  assert.equal(await until(() => !hub.isConnectedTo(keyFor(record))), true);
  return stage.usbPhone(hub, record);
}

describe('what a phone may be sent, whoever sends it', { concurrency: false }, () => {
  /** The shape of a refusal for a frame a phone is never sent. */
  function assertNotOnPhone(answer: Frame, tool: string): void {
    assert.equal(answer.success, false);
    assert.equal(answer.errorCode, 'TOOL_NOT_ON_PHONE');
    assert.equal(answer.code, 'TOOL_NOT_ON_PHONE');
    assert.equal(answer.tool, tool);
    assert.equal(typeof answer.hint, 'string');
  }

  test('a frame of a type a phone is never sent is answered TOOL_NOT_ON_PHONE, to a relay and to the hub\'s own caller, and nothing is written', async () => {
    const record = device();
    seed([record]);
    await onStage(async (stage) => {
      const hub = await stage.hub();
      const phone = await stage.usbPhone(hub, record);
      const relay = await stage.relayOf(hub);
      const key = keyFor(record);
      /** A frame as a sender that applies no adapter of its own builds it: a relay of another version, or a direct call. */
      const raw = (bridge: WebSocketBridge, type: string, payload: Frame = {}): Promise<Frame> =>
        bridge.sendAndWait({ type: type as MCPMessageType, payload, browser: key }, { timeout: 2_000 });

      // Through the hub, for a relay.
      assertNotOnPhone(await raw(relay, 'mcp:execute-js', { code: 'document.title' }), 'mcp:execute-js');
      assertNotOnPhone(await raw(relay, 'mcp:execute-action', { tool: 'hover', params: { selector: 'e3' } }), 'hover');
      assertNotOnPhone(await raw(relay, 'mcp:start-automation', { task: 'anything' }), 'run_task');
      // From the hub's own process: the client inventory push and a doctor probe.
      assertNotOnPhone(
        await raw(hub, 'system:client-inventory', { platforms: { codex: { detected: true, checkedAt: 1 } } }),
        'system:client-inventory',
      );
      assertNotOnPhone(await raw(hub, 'mcp:get-config'), 'mcp:get-config');
      // The type is asked before the agent: a refused frame is not told to register.
      assertNotOnPhone(await raw(relay, 'mcp:execute-js', { agentId: mintAgentId() }), 'mcp:execute-js');

      await phone.settle();
      assert.deepEqual(phone.frames, []);
      assert.deepEqual(claimedAgentIds(), []);
      assert.equal(hub.isIdle(), true);
      assert.equal(relay.isIdle(), true);

      // What the adapter would send still goes, from both.
      for (const [bridge, type, payload] of [
        [relay, 'mcp:get-diagnostics', {}],
        [hub, 'mcp:execute-action', { tool: 'click', params: { ref: 'e3' } }],
        [relay, 'mcp:read-page', {}],
      ] as const) {
        const call = raw(bridge, type, payload);
        call.catch(() => {});
        await phone.answer(type, { success: true });
        assert.deepEqual(await call, { success: true });
      }
    });
  });

  test('a session that ends releases its agent without writing to its phone, on the hub and through a relay', async () => {
    const record = device();
    seed([record]);
    await onStage(async (stage) => {
      const hub = await stage.hub();
      const phone = await stage.usbPhone(hub, record);
      const relay = await stage.relayOf(hub);
      const key = keyFor(record);
      for (const bridge of [hub, relay]) {
        const session = new AgentScope({ environment: {} });
        const call = callAs(bridge, session, key);
        await phone.answer('mcp:get-tabs', { success: true, tabs: [] });
        assert.equal((await call).success, true);
        await phone.settle();
        const written = phone.frames.length;

        assert.equal(await session.releaseAll(bridge, 'mcp-session-closed'), 1, 'the bridge confirms the release');
        assert.deepEqual(claimedAgentIds(), [], 'its place is given back at once');
        await phone.settle();
        assert.equal(phone.frames.length, written, 'nothing more was written to the phone');
        assert.equal(hub.isIdle(), true);
      }
      // A relay that goes away with a session still open: its place against the
      // phone is given back at once, and the hub has no release of its own to
      // send there later.
      const open = await new AgentScope({ environment: {} }).forBrowser(key).ensure(relay);
      assert.deepEqual(claimedAgentIds(), [open]);
      relay.disconnect();
      assert.equal(await until(() => claimedAgentIds().length === 0), true);
      const pending = hub as unknown as { relayAgents: Map<string, unknown>; relayAgentReleaseTimers: Map<string, unknown> };
      assert.equal(pending.relayAgents.size, 0);
      assert.equal(pending.relayAgentReleaseTimers.size, 0);
    });
  });

  test('the client inventory is pushed to the browsers and to no phone', async () => {
    const record = device();
    seed([record]);
    // The sweep runs no program and looks at no file: every client reads as not installed.
    __configureClientInventoryForTests({
      execFile: (_file, _args, _options, callback) => {
        callback(Object.assign(new Error('not installed'), { code: 'ENOENT' }), '', '');
        return undefined;
      },
      resolvePlatformTarget: (platformKey) => ({ platformKey, detected: false }) as unknown as PlatformTarget,
    });
    try {
      // The push itself, with a bridge that records what it is asked to send.
      const sent: Frame[] = [];
      const recording = {
        browserRoster: [hubEntry('chrome-4187c196', 'chrome'), hubEntry('android-abcdefgh', 'android')],
        sendAndWait: async (message: Frame): Promise<Frame> => {
          sent.push(message);
          return { success: true };
        },
      };
      await pushMcpClientInventory(recording as unknown as WebSocketBridge);
      assert.deepEqual(sent.map((message) => [message.type, message.browser]), [
        ['system:client-inventory', 'chrome-4187c196'],
      ]);
      // With only phones attached the push names no browser, as it does when nothing is attached.
      sent.length = 0;
      recording.browserRoster = [hubEntry('android-abcdefgh', 'android'), hubEntry('android-zyxwvuts', 'android')];
      await pushMcpClientInventory(recording as unknown as WebSocketBridge);
      assert.deepEqual(sent.map((message) => [message.type, message.browser]), [
        ['system:client-inventory', undefined],
      ]);

      // And on a hub that holds a browser and a phone.
      await onStage(async (stage) => {
        const hub = await stage.hub();
        const extension = await stage.extension(hub);
        const phone = await stage.usbPhone(hub, record);
        const pushing = pushMcpClientInventory(hub);
        const frame = await extension.answer('system:client-inventory', { success: true });
        await pushing;
        assert.ok(Object.keys((frame.payload as Frame).platforms as Frame).includes('codex'), 'the browser is told the inventory');
        await phone.settle();
        assert.deepEqual(phone.frames, []);
        assert.equal(hub.isIdle(), true);
      });
    } finally {
      __configureClientInventoryForTests(null);
    }
  });
});

describe('an agent\'s place against a phone', { concurrency: false }, () => {
  test('a frame from an agent that holds no place is answered AGENT_NOT_REGISTERED, here and to a relay, and the phone is sent nothing', async () => {
    const record = device();
    seed([record]);
    await onStage(async (stage) => {
      const hub = await stage.hub();
      const first = await stage.usbPhone(hub, record);
      const relay = await stage.relayOf(hub);
      const key = keyFor(record);
      const [local, remote] = [mintAgentId(), mintAgentId()];
      await hub.sendAndWait({ type: 'agent:register', payload: { agentId: local }, browser: key }, { timeout: 2_000 });
      await relay.sendAndWait({ type: 'agent:register', payload: { agentId: remote }, browser: key }, { timeout: 2_000 });
      assert.deepEqual(claimedAgentIds().sort(), [local, remote].sort());

      const phone = await comeBack(stage, hub, first, record);
      assert.equal(await until(() => relay.isConnectedTo(key)), true);

      // Both ids were registered against the socket that closed. Neither holds a place now.
      const here = await hub.sendAndWait(
        { type: 'mcp:get-tabs', payload: { agentId: local }, browser: key },
        { timeout: 2_000 },
      );
      assert.deepEqual(here, NOT_REGISTERED);
      const there = await relay.sendAndWait(
        { type: 'mcp:get-tabs', payload: { agentId: remote }, browser: key },
        { timeout: 2_000 },
      );
      assert.deepEqual(there, NOT_REGISTERED);
      // An id that never registered anywhere is answered the same.
      assert.deepEqual(
        await relay.sendAndWait(
          { type: 'mcp:execute-action', payload: { tool: 'click', params: {}, agentId: mintAgentId() }, browser: key },
          { timeout: 2_000 },
        ),
        NOT_REGISTERED,
      );

      await phone.settle();
      assert.deepEqual(phone.frames, []);
      assert.deepEqual(claimedAgentIds(), []);
      assert.equal(hub.isIdle(), true);
      assert.equal(relay.isIdle(), true);
    });
  });

  test('after a phone comes back a session\'s next call registers again and is carried under its new identity', async () => {
    const record = device();
    seed([record]);
    await onStage(async (stage) => {
      const hub = await stage.hub();
      const first = await stage.usbPhone(hub, record);
      const relay = await stage.relayOf(hub);
      const key = keyFor(record);
      const session = new AgentScope({ environment: {} });

      const before = callAs(relay, session, key);
      const carried = await first.answer('mcp:get-tabs', { success: true, windows: [] });
      assert.equal((await before).success, true);
      const stale = (carried.payload as Frame).agentId as string;
      assert.deepEqual(claimedAgentIds(), [stale]);

      const phone = await comeBack(stage, hub, first, record);
      assert.equal(await until(() => relay.isConnectedTo(key)), true);

      const after = callAs(relay, session, key);
      const again = await phone.answer('mcp:get-tabs', { success: true, windows: [] });
      assert.equal((await after).success, true);
      const fresh = (again.payload as Frame).agentId as string;
      assert.notEqual(fresh, stale);
      assert.deepEqual(claimedAgentIds(), [fresh]);
      // The frame under the old identity was never written to the phone.
      await phone.settle();
      assert.equal(phone.received('mcp:get-tabs').length, 1);
    });
  });

  test('with a cap of one, a session from before the phone came back cannot drive it beside the session that holds the place', async () => {
    const record = device();
    seed([record], 1);
    try {
      await onStage(async (stage) => {
        const hub = await stage.hub();
        const first = await stage.usbPhone(hub, record);
        const relay = await stage.relayOf(hub);
        const key = keyFor(record);
        const [early, late] = [new AgentScope({ environment: {} }), new AgentScope({ environment: {} })];

        const before = callAs(relay, early, key);
        await first.answer('mcp:get-tabs', { success: true, windows: [] });
        assert.equal((await before).success, true);

        const phone = await comeBack(stage, hub, first, record);
        assert.equal(await until(() => relay.isConnectedTo(key)), true);

        // Another session takes the one place there is.
        const holder = callAs(hub, late, key);
        const held = await phone.answer('mcp:get-tabs', { success: true, windows: [] });
        assert.equal((await holder).success, true);
        const holderId = (held.payload as Frame).agentId as string;
        assert.deepEqual(claimedAgentIds(), [holderId]);

        // The first session still has the id it was given before. Its call is
        // not carried under it, and its registration is refused by the cap.
        await assert.rejects(callAs(relay, early, key), /AGENT_CAP_REACHED/);
        await phone.settle();
        assert.equal(phone.received('mcp:get-tabs').length, 1);
        assert.deepEqual(claimedAgentIds(), [holderId]);
      });
    } finally {
      setAgentCap(8);
    }
  });

  test('the places a relay\'s sessions hold are given back when that relay goes away, and the phone stays', async () => {
    const record = device();
    seed([record], 3);
    try {
      await onStage(async (stage) => {
        const hub = await stage.hub();
        const phone = await stage.usbPhone(hub, record);
        const relay = await stage.relayOf(hub);
        const key = keyFor(record);

        const own = mintAgentId();
        await hub.sendAndWait({ type: 'agent:register', payload: { agentId: own }, browser: key }, { timeout: 2_000 });
        const scoped = await new AgentScope({ environment: {} }).forBrowser(key).ensure(relay);
        const named = mintAgentId();
        await relay.sendAndWait({ type: 'agent:register', payload: { agentId: named }, browser: key }, { timeout: 2_000 });
        assert.deepEqual(claimedAgentIds().sort(), [own, scoped, named].sort());

        // The cap is full, and nobody has been quiet for long.
        const full = await stage.relayOf(hub);
        const refused = await full.sendAndWait(
          { type: 'agent:register', payload: { agentId: mintAgentId() }, browser: key },
          { timeout: 2_000 },
        );
        assert.equal(refused.errorCode, 'AGENT_CAP_REACHED');

        relay.disconnect();
        assert.equal(await until(() => claimedAgentIds().length === 1), true, 'the relay\'s two places were given back');
        // The hub's own session keeps its place, and the phone its socket.
        assert.deepEqual(claimedAgentIds(), [own]);
        assert.equal(hub.isConnectedTo(key), true);
        assert.equal(phone.socket.readyState, WebSocket.OPEN);

        // A relay that joins now finds room.
        const newcomer = mintAgentId();
        assert.deepEqual(
          await full.sendAndWait({ type: 'agent:register', payload: { agentId: newcomer }, browser: key }, { timeout: 2_000 }),
          { success: true, agentId: newcomer, agentIdShort: newcomer.slice(0, 8) },
        );
        assert.deepEqual(claimedAgentIds().sort(), [own, newcomer].sort());

        await phone.settle();
        assert.deepEqual(phone.frames, []);
      });
    } finally {
      setAgentCap(8);
    }
  });

  test('sessions that end one after another never fill the cap, on the hub and through a relay', async () => {
    const record = device();
    seed([record], 1);
    try {
      await onStage(async (stage) => {
        const hub = await stage.hub();
        const phone = await stage.usbPhone(hub, record);
        const relay = await stage.relayOf(hub);
        const key = keyFor(record);
        for (const bridge of [hub, relay, hub, relay]) {
          const session = new AgentScope({ environment: {} });
          const agentId = await session.forBrowser(key).ensure(bridge);
          assert.deepEqual(claimedAgentIds(), [agentId]);
          // The cap still holds while the session is open.
          await assert.rejects(new AgentScope({ environment: {} }).forBrowser(key).ensure(hub), /AGENT_CAP_REACHED/);
          assert.equal(await session.releaseAll(bridge), 1);
          assert.deepEqual(claimedAgentIds(), []);
        }
        await phone.settle();
        assert.deepEqual(phone.frames, []);
      });
    } finally {
      setAgentCap(8);
    }
  });

  test('a release gives back one agent\'s place on the phone it names and no other', async () => {
    const first = device();
    const second = device();
    seed([first, second]);
    await onStage(async (stage) => {
      const hub = await stage.hub();
      const phones = [await stage.usbPhone(hub, first), await stage.usbPhone(hub, second)];
      const send = (type: MCPMessageType, record: DeviceRecord, payload: Frame): Promise<Frame> =>
        hub.sendAndWait({ type, payload, browser: keyFor(record) }, { timeout: 2_000 });

      // One agent on both phones, and another beside it on the first.
      const both = mintAgentId();
      const other = mintAgentId();
      await send('agent:register', first, { agentId: both });
      await send('agent:register', second, { agentId: both });
      await send('agent:register', first, { agentId: other });

      assert.deepEqual(await send('agent:release', first, { agentId: both }), { success: true, released: true });
      assert.deepEqual(claimedAgentIds().sort(), [both, other].sort(), 'the second phone still holds the agent\'s place');
      assert.deepEqual(await send('mcp:get-tabs', first, { agentId: both }), NOT_REGISTERED);
      for (const [phone, record, agentId] of [[phones[1], second, both], [phones[0], first, other]] as const) {
        const call = send('mcp:get-tabs', record, { agentId });
        call.catch(() => {});
        await phone.answer('mcp:get-tabs', { success: true });
        assert.deepEqual(await call, { success: true });
      }

      // The last phone that holds it frees the place under the cap.
      assert.deepEqual(await send('agent:release', second, { agentId: both }), { success: true, released: true });
      assert.deepEqual(claimedAgentIds(), [other]);

      // A release with nothing to give back says so and takes nothing.
      for (const payload of [{ agentId: both }, { agentId: mintAgentId() }, {}]) {
        assert.deepEqual(await send('agent:release', first, payload), { success: true, released: false });
      }
      assert.deepEqual(claimedAgentIds(), [other]);

      for (const phone of phones) {
        await phone.settle();
        assert.deepEqual(phone.frames.map((frame) => frame.type), ['mcp:get-tabs'], 'no phone is sent a release');
      }
      assert.equal(hub.isIdle(), true);
    });
  });

  test('a release is taken while the pairing file cannot be read', async () => {
    const record = device();
    seed([record]);
    await onStage(async (stage) => {
      const hub = await stage.hub();
      const phone = await stage.usbPhone(hub, record);
      const session = new AgentScope({ environment: {} });
      const agentId = await session.forBrowser(keyFor(record)).ensure(hub);
      assert.deepEqual(claimedAgentIds(), [agentId]);

      const path = phoneFilePath();
      const stored = readFileSync(path, 'utf8');
      writeFileSync(path, '{"version":1,', 'utf8');
      try {
        assert.equal(await session.releaseAll(hub), 1);
      } finally {
        writeFileSync(path, stored, 'utf8');
      }
      assert.deepEqual(claimedAgentIds(), []);
      await phone.settle();
      assert.deepEqual(phone.frames, []);
      assert.equal(hub.isConnectedTo(keyFor(record)), true);
    });
  });

  test('when the cap is reached an agent that has long sent nothing gives its place to a newcomer and is told so on its next call', async () => {
    const record = device();
    seed([record], 1);
    try {
      await onStage(async (stage) => {
        const hub = await stage.hub({ phoneAgentIdleMs: 400 });
        const phone = await stage.usbPhone(hub, record);
        const key = keyFor(record);

        const quiet = mintAgentId();
        await hub.sendAndWait({ type: 'agent:register', payload: { agentId: quiet }, browser: key }, { timeout: 2_000 });
        const used = hub.sendAndWait({ type: 'mcp:get-tabs', payload: { agentId: quiet }, browser: key }, { timeout: 2_000 });
        used.catch(() => {});
        await phone.answer('mcp:get-tabs', { success: true });
        assert.deepEqual(await used, { success: true });
        assert.deepEqual(claimedAgentIds(), [quiet]);

        await delay(450);

        const newcomer = mintAgentId();
        assert.deepEqual(
          await hub.sendAndWait({ type: 'agent:register', payload: { agentId: newcomer }, browser: key }, { timeout: 2_000 }),
          { success: true, agentId: newcomer, agentIdShort: newcomer.slice(0, 8) },
        );
        assert.deepEqual(claimedAgentIds(), [newcomer]);

        // The newcomer registered a moment ago. It is not idle, so the cap holds against a third.
        await assert.rejects(
          hub.sendAndWait({ type: 'agent:register', payload: { agentId: mintAgentId() }, browser: key }, { timeout: 2_000 }),
          /AGENT_CAP_REACHED/,
        );

        // The agent that lost its place is told so, and its frame is not carried.
        assert.deepEqual(
          await hub.sendAndWait({ type: 'mcp:get-tabs', payload: { agentId: quiet }, browser: key }, { timeout: 2_000 }),
          NOT_REGISTERED,
        );
        await phone.settle();
        assert.equal(phone.received('mcp:get-tabs').length, 1);
        assert.deepEqual(claimedAgentIds(), [newcomer]);
      });
    } finally {
      setAgentCap(8);
    }
  });

  test('an agent that is quiet keeps its place while the cap has room', async () => {
    const record = device();
    seed([record], 2);
    try {
      await onStage(async (stage) => {
        const hub = await stage.hub({ phoneAgentIdleMs: 20 });
        const phone = await stage.usbPhone(hub, record);
        const key = keyFor(record);

        const quiet = mintAgentId();
        await hub.sendAndWait({ type: 'agent:register', payload: { agentId: quiet }, browser: key }, { timeout: 2_000 });
        await delay(60);
        const second = mintAgentId();
        await hub.sendAndWait({ type: 'agent:register', payload: { agentId: second }, browser: key }, { timeout: 2_000 });
        assert.deepEqual(claimedAgentIds().sort(), [quiet, second].sort());

        const call = hub.sendAndWait({ type: 'mcp:get-tabs', payload: { agentId: quiet }, browser: key }, { timeout: 2_000 });
        call.catch(() => {});
        const frame = await phone.answer('mcp:get-tabs', { success: true });
        assert.equal((frame.payload as Frame).agentId, quiet);
        assert.deepEqual(await call, { success: true });
      });
    } finally {
      setAgentCap(8);
    }
  });
});

describe('a phone that ends its own pairing, with more than one bridge', { concurrency: false }, () => {
  const ended = (reason: string): Frame => ({ id: 'unpaired-1', type: 'device:unpaired', payload: { reason, at: Date.now() } });
  const readBy = (bridge: WebSocketBridge, scope: AgentScope, browser?: string): Promise<Frame> =>
    sendAgentScopedBridgeMessage(bridge, scope, 'mcp:get-dom', {}, { browser, timeout: 5_000 });

  test('an agent on a relay reads the phone\'s word for a call in flight and for the next, from the file both processes read', async () => {
    const record = device();
    seed([record]);
    await onStage(async (stage) => {
      const hub = await stage.hub();
      const extension = await stage.extension(hub);
      const phone = await stage.usbPhone(hub, record);
      const relay = await stage.relayOf(hub);
      const key = keyFor(record);
      assert.equal(await until(() => relay.isConnectedTo(key)), true);

      const scope = new AgentScope({ environment: {} });
      // One call it answers, which puts the session on the phone.
      const first = readBy(relay, scope, key);
      first.catch(() => {});
      await phone.answer('mcp:get-dom', { success: true });
      assert.equal((await first).success, true);

      const held = readBy(relay, scope);
      held.catch(() => {});
      await phone.take((frame) => frame.type === 'mcp:get-dom');
      phone.send(ended('owner_unpaired'));

      const result = await held;
      assert.equal(result.errorCode, 'BROWSER_NOT_CONNECTED');
      assert.equal(result.mayHaveExecuted, true);
      const text = mapFSBError(result).content[0].text;
      assert.match(text, /The owner unpaired this phone in the FSB app\. It will not reconnect\./);
      assert.match(text, /pair_phone/);
      assert.doesNotMatch(text, /extension/i);

      assert.equal(await until(() => !relay.isConnectedTo(key)), true);
      const next = await readBy(relay, scope);
      assert.equal(next.errorCode, 'BROWSER_NOT_CONNECTED');
      assert.match(mapFSBError(next).content[0].text, /It was not sent to another browser\. The owner unpaired this phone/);
      await extension.settle();
      assert.deepEqual(extension.received('mcp:get-dom'), []);
    });
  });

  test('a phone on a relay\'s own Wi-Fi listener is taken at its word by that relay', async () => {
    const record = device();
    seed([record]);
    await onStage(async (stage) => {
      const hub = await stage.hub();
      const relay = await stage.relayOf(hub);
      const phone = await stage.wifiPhone(relay, record);
      const key = keyFor(record);
      const scope = new AgentScope({ environment: {} });
      const held = readBy(relay, scope, key);
      held.catch(() => {});
      await phone.take((frame) => frame.type === 'mcp:get-dom');
      phone.send(ended('screen_injection'));

      assert.match(mapFSBError(await held).content[0].text, /held instructions aimed at the agent/);
      assert.deepEqual(await phone.whenClosed(), { code: 1008, reason: 'Pairing ended' });
      assert.equal(relay.isConnectedTo(key), false);
      assert.equal(storedDevices()[0].endedBy, 'screen_injection');
    });
  });

  test('a phone that only drops off fails its call with the phone\'s words too, and promises nothing', async () => {
    const record = device();
    seed([record]);
    await onStage(async (stage) => {
      const hub = await stage.hub();
      const phone = await stage.usbPhone(hub, record);
      const key = keyFor(record);
      const scope = new AgentScope({ environment: {} });
      const held = readBy(hub, scope, key);
      held.catch(() => {});
      await phone.take((frame) => frame.type === 'mcp:get-dom');
      phone.socket.terminate();

      const result = await held;
      assert.equal(result.mayHaveExecuted, true);
      const text = mapFSBError(result).content[0].text;
      assert.match(text, /If the owner unpaired it or pressed Kill in the FSB app, it will not/);
      assert.doesNotMatch(text, /extension/i);
      assert.equal(storedDevices()[0].endedBy, undefined);

      // The lists and the vault go by sendBrowserMessage, and read the same.
      const again = await stage.usbPhone(hub, record);
      const listed = sendBrowserMessage(hub, scope, { type: 'mcp:get-tabs', payload: {} }, { browser: key, timeout: 5_000 });
      listed.catch(() => {});
      await again.take((frame) => frame.type === 'mcp:get-tabs');
      again.socket.terminate();
      assert.equal((await listed).errorCode, 'BROWSER_NOT_CONNECTED');
    });
  });
});
