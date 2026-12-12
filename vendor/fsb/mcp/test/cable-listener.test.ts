import './bridge-test-home.js';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { existsSync, rmSync } from 'node:fs';
import type { Server } from 'node:http';
import { describe, test } from 'node:test';
import WebSocket, { WebSocketServer } from 'ws';
import { FSB_EXT_PROTOCOL, resetBridgePairing } from '../src/bridge-auth.js';
import { WebSocketBridge, type WebSocketBridgeOptions } from '../src/bridge.js';
import { browserKeyCandidates } from '../src/browser-routing.js';
import { LanListener, type ListenerStartOptions } from '../src/lan-listener.js';
import { CABLE_DIAL, CABLE_PORT, CABLE_REVERSE, LAN_PORT, PHONE_LOOPBACK_PORT } from '../src/phone/lan-address.js';
import { getLanIdentityPath } from '../src/phone/lan-identity.js';
import {
  phoneCableFor,
  phoneLanFor,
  probeListener,
  startPhoneCable,
  startPhoneCableWhenNeeded,
  startPhoneListeners,
  type PhoneCableStartOptions,
  type PhoneLanController,
} from '../src/phone/lan-start.js';
import { resetAgentClaims, setAgentCap } from '../src/phone/ownership-cap.js';
import { consumePairingToken, issuePairingToken, type PairingPayload } from '../src/phone/pair-qr.js';
import type { BrowserRosterEntry, MCPMessageType } from '../src/types.js';
import { seedPhoneState, storedCodes, storedDevices, type DeviceRecord } from './phone-state.js';

// The cable link. A phone on the cable dials its own loopback, and adb reverse
// carries that to this computer. The tunnel ends at the cable listener, which
// takes a phone and nothing else, and not at the hub port, which takes any
// loopback socket that says relay:hello as a relay with no secret asked.
//
// Every listener here is on 127.0.0.1 at a port the system picks. Nothing
// listens on, dials, or probes 7225, 7226, 7227 or 7228.

const SIXTY_DAYS_MS = 60 * 24 * 60 * 60 * 1000;
// A Chromium extension id is 32 letters from a to p.
const EXTENSION_ORIGIN = 'chrome-extension://abcdefghijklmnopabcdefghijklmnop';
const INSTALL = '4187c196-0b1e-4c5d-9a53-2f6f0c1d7e11';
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

function phonesOf(bridge: WebSocketBridge): BrowserRosterEntry[] {
  return (bridge.browserRoster ?? []).filter((entry) => entry.kind === 'android');
}

/** The key, kind, and link of every entry in a bridge's roster, in the roster's order. */
function listing(bridge: WebSocketBridge): Array<[string, string, string | undefined]> {
  return (bridge.browserRoster ?? []).map((entry) => [entry.key, entry.kind, entry.link]);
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
  /** The cable listener of a bridge, on loopback at a port the system picks. One per bridge. */
  cable(owner: WebSocketBridge): Promise<{ listener: LanListener; url: string }>;
  /** A Wi-Fi listener of a bridge, started as the other tests start it: no TLS, on loopback. */
  wifi(owner: WebSocketBridge): Promise<{ listener: LanListener; url: string }>;
  /** A socket to a URL, with an Origin when one is given. Closed with the stage. */
  dial(url: string, options?: { origin?: string; protocols?: string[] }): Peer;
  /** A paired phone signed in through a bridge's cable listener, as the app does through the tunnel. */
  cablePhone(owner: WebSocketBridge, record: DeviceRecord): Promise<Peer>;
  /** A fake extension on a hub's port, attached once it has said which install it is. */
  extension(hub: WebSocketBridge): Promise<Peer>;
}

async function onStage(fn: (stage: Stage) => Promise<void>): Promise<void> {
  const bridges: WebSocketBridge[] = [];
  const sockets: WebSocket[] = [];
  const cables = new Map<WebSocketBridge, { listener: LanListener; url: string }>();
  const others: LanListener[] = [];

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
      assert.ok(hub.listeningPort() > 0);
      return hub;
    },
    async relayOf(hub, options = {}) {
      const relay = stage.bridge({ ...options, port: hub.listeningPort() });
      await relay.connect();
      assert.equal(relay.currentMode, 'relay');
      return relay;
    },
    async cable(owner) {
      const known = cables.get(owner);
      if (known) return known;
      const listener = new LanListener({ hub: owner, cable: true });
      await listener.start({ host: '127.0.0.1', port: 0 });
      const made = { listener, url: `ws://127.0.0.1:${listener.listeningPort()}` };
      cables.set(owner, made);
      return made;
    },
    async wifi(owner) {
      const listener = new LanListener({ hub: owner });
      others.push(listener);
      await listener.start({ host: '127.0.0.1', port: 0 });
      return { listener, url: `ws://127.0.0.1:${listener.listeningPort()}` };
    },
    dial(url, options = {}) {
      const socket = new WebSocket(url, options.protocols ?? [], options.origin ? { origin: options.origin } : {});
      sockets.push(socket);
      return new Peer(socket);
    },
    async cablePhone(owner, record) {
      const { url } = await stage.cable(owner);
      const phone = stage.dial(url, { origin: `fsb-device://${record.deviceId}` });
      assert.equal(await phone.opened, true);
      phone.send({ id: 'auth', type: 'device:auth', payload: { secret: record.secret } });
      await phone.settle();
      assert.equal(phone.socket.readyState, WebSocket.OPEN, 'the cable listener kept the socket');
      return phone;
    },
    async extension(hub) {
      const extension = stage.dial(`ws://127.0.0.1:${hub.listeningPort()}`, {
        origin: EXTENSION_ORIGIN,
        protocols: [FSB_EXT_PROTOCOL],
      });
      assert.equal(await extension.opened, true, 'the extension upgrade is accepted');
      extension.send({
        type: 'mcp:extension-state',
        extensionId: EXTENSION_ORIGIN.slice('chrome-extension://'.length),
        extensionVersion: '0.9.99',
        installInstanceId: INSTALL,
        normalWindowCount: 1,
        connectedAt: new Date().toISOString(),
      });
      await extension.settle();
      assert.ok((hub.browserRoster ?? []).some((entry) => entry.installInstanceId === INSTALL), 'the extension holds a slot');
      return extension;
    },
  };

  try {
    await fn(stage);
  } finally {
    // Relays first, so none of them competes for a port its hub is leaving.
    for (const created of [...bridges].reverse()) created.disconnect();
    for (const { listener } of cables.values()) await listener.close().catch(() => {});
    for (const listener of others) await listener.close().catch(() => {});
    for (const socket of sockets) socket.terminate();
  }
}

/** A call with an empty payload. A rejection is the caller's to assert, so it is not left unhandled meanwhile. */
function ask(bridge: WebSocketBridge, type: MCPMessageType, browser?: string, timeout = 2_000): Promise<Frame> {
  const call = bridge.sendAndWait({ type, payload: {}, ...(browser ? { browser } : {}) }, { timeout });
  call.catch(() => {});
  return call;
}

/** The hub's listener dying under it: it closes what it held as the hub and competes for the port again. */
function loseListener(hub: WebSocketBridge): void {
  const server = (hub as unknown as { httpServer: Server | null }).httpServer;
  assert.ok(server, 'the bridge is listening as the hub');
  server.close();
  server.emit('error', Object.assign(new Error('listener lost'), { code: 'EADDRNOTAVAIL' }));
}

describe('the cable listener', { concurrency: false }, () => {
  test('its port is 7228, beside the other three, and the tunnel to it is one fixed adb command', () => {
    assert.equal(CABLE_PORT, 7228);
    assert.equal(PHONE_LOOPBACK_PORT, 7225);
    // The hub, the HTTP server and native host, the Wi-Fi listener, the cable listener.
    assert.equal(new Set([7225, 7226, LAN_PORT, CABLE_PORT]).size, 4);
    // What the QR carries has not changed: the phone still dials its own loopback at 7225.
    assert.equal(CABLE_DIAL, 'ws://127.0.0.1:7225');
    // The phone's 7225 is carried to this computer's 7228, and never to the hub.
    assert.deepEqual([...CABLE_REVERSE], ['reverse', 'tcp:7225', 'tcp:7228']);
    assert.equal(Object.isFrozen(CABLE_REVERSE), true);
  });

  test('it starts on loopback only and without TLS, and lets in loopback peers only', async () => {
    seed();
    await onStage(async (stage) => {
      const hub = await stage.hub();
      for (const options of [
        { host: '0.0.0.0', port: 0 },
        { host: '192.168.1.23', port: 0 },
        { host: '0.0.0.0', port: 0, tls: { key: 'unused', cert: 'unused' } },
        { host: '127.0.0.1', port: 0, tls: { key: 'unused', cert: 'unused' } },
      ]) {
        const listener = new LanListener({ hub, cable: true });
        await assert.rejects(listener.start(options), { code: 'CABLE_LOOPBACK_ONLY' });
        assert.equal(listener.listeningPort(), 0, 'nothing was bound');
        await listener.close();
      }

      // White box: who the listener lets connect when its owner does not say.
      const allow = (new LanListener({ hub, cable: true }) as unknown as {
        allowPeer(address: string | undefined): boolean;
      }).allowPeer;
      assert.equal(allow('127.0.0.1'), true);
      assert.equal(allow('::ffff:127.0.0.1'), true);
      assert.equal(allow('::1'), true);
      for (const address of ['192.168.1.23', '::ffff:192.168.1.23', '10.0.0.4', '8.8.8.8', '', undefined]) {
        assert.equal(allow(address), false, `${String(address)} is not this computer`);
      }
    });
  });

  test('a phone pairs through it with a cable code and is listed with link usb, and its secret then signs in through it', async () => {
    seed();
    await onStage(async (stage) => {
      const hub = await stage.hub();
      const { url, listener } = await stage.cable(hub);
      assert.equal(listener.holdsSockets(), false);
      const issued = issuePairingToken({ now: Date.now(), dial: CABLE_DIAL });

      const pairing = stage.dial(url);
      assert.equal(await pairing.opened, true);
      pairing.send({ id: 'pair', type: 'device:pair', payload: { token: issued.token } });
      const paired = await pairing.take((frame) => frame.type === 'device:paired');
      const body = paired.payload as { deviceId: string; secret: string; expiresAt: number };

      assert.deepEqual(listing(hub), [[keyFor(body), 'android', 'usb']]);
      assert.equal(phonesOf(hub)[0].installInstanceId, body.deviceId);
      assert.deepEqual(storedCodes(), [], 'the code was spent');
      assert.deepEqual(storedDevices().map((entry) => entry.deviceId), [body.deviceId]);
      assert.equal(listener.holdsSockets(), true);

      // The app signs in with an Origin of its device id. The listener finds the device by the secret.
      const signedIn = stage.dial(url, { origin: `fsb-device://${body.deviceId}` });
      assert.equal(await signedIn.opened, true);
      signedIn.send({ id: 'auth', type: 'device:auth', payload: { secret: body.secret } });
      await signedIn.settle();
      await pairing.whenClosed();
      assert.deepEqual(listing(hub), [[keyFor(body), 'android', 'usb']]);
      assert.equal(signedIn.socket.readyState, WebSocket.OPEN);
      assert.deepEqual(signedIn.frames, []);

      // It is reached like any phone, stamped with the device the listener vouched for.
      const call = ask(hub, 'mcp:get-dom', keyFor(body));
      const frame = await signedIn.answer('mcp:get-dom', { success: true, snapshot: 'over-the-cable' });
      assert.equal(frame.device, body.deviceId);
      assert.deepEqual(await call, { success: true, snapshot: 'over-the-cable' });
    });
  });

  test('the bridge takes the link a listener vouches for, usb or wifi, and wifi when it says none', async () => {
    const [cabled, wireless, unsaid, refused] = [device(), device(), device(), device()];
    seed([cabled, wireless, unsaid, refused]);
    // Sockets another server of this process accepted, as a listener's are.
    const side = new WebSocketServer({ host: '127.0.0.1', port: 0 });
    await new Promise<void>((resolve) => side.once('listening', () => resolve()));
    try {
      await onStage(async (stage) => {
        const hub = await stage.hub();
        const accept = async (): Promise<WebSocket> => {
          const accepted = new Promise<WebSocket>((resolve) => side.once('connection', (socket) => resolve(socket)));
          const client = stage.dial(`ws://127.0.0.1:${(side.address() as { port: number }).port}`);
          assert.equal(await client.opened, true);
          return accepted;
        };
        const attach = hub.attachAuthenticatedDevice.bind(hub) as (
          socket: WebSocket,
          identity: { authenticated: true; deviceId: string; link?: unknown },
        ) => boolean;

        for (const link of ['hub', 'cable', 'USB', '', null, 7228, {}]) {
          const socket = await accept();
          assert.throws(
            () => attach(socket, { authenticated: true, deviceId: refused.deviceId, link }),
            { message: 'identity link is not usb or wifi' },
          );
          assert.equal(socket.readyState, WebSocket.OPEN);
        }
        assert.deepEqual(hub.browserRoster, []);

        assert.equal(attach(await accept(), { authenticated: true, deviceId: cabled.deviceId, link: 'usb' }), true);
        assert.equal(attach(await accept(), { authenticated: true, deviceId: wireless.deviceId, link: 'wifi' }), true);
        assert.equal(attach(await accept(), { authenticated: true, deviceId: unsaid.deviceId }), true);
        assert.deepEqual(listing(hub).sort(), [
          [keyFor(cabled), 'android', 'usb'],
          [keyFor(wireless), 'android', 'wifi'],
          [keyFor(unsaid), 'android', 'wifi'],
        ].sort());

        // All three are held outside the hub's own socket server, whatever their link.
        loseListener(hub);
        assert.equal(listing(hub).length, 3);
      });
    } finally {
      await new Promise<void>((resolve) => side.close(() => resolve()));
    }
  });

  test('it refuses a Wi-Fi code and leaves it unspent, and the Wi-Fi listener refuses a cable code', async () => {
    seed();
    await onStage(async (stage) => {
      const hub = await stage.hub();
      const cable = await stage.cable(hub);
      const wifi = await stage.wifi(hub);
      const wifiCode = issuePairingToken({
        now: Date.now(),
        dial: 'wss://192.168.1.23:7227',
        purpose: 'fsb-device-lan',
        fp: 'f'.repeat(43),
      });
      const cableCode = issuePairingToken({ now: Date.now(), dial: CABLE_DIAL });

      for (const [url, code] of [[cable.url, wifiCode], [wifi.url, cableCode]] as const) {
        const pairing = stage.dial(url);
        assert.equal(await pairing.opened, true);
        pairing.send({ id: 'pair', type: 'device:pair', payload: { token: code.token } });
        assert.equal((await pairing.whenClosed()).code, 1008);
        assert.deepEqual(pairing.frames, [], 'nothing was sent to it');
      }
      assert.deepEqual(listing(hub), []);
      assert.deepEqual(storedDevices(), [], 'no binding was made');
      assert.deepEqual(
        storedCodes().map((entry) => entry.token).sort(),
        [wifiCode.token, cableCode.token].sort(),
        'neither code was spent',
      );

      // Each is still good on the way in it was issued for.
      const cabled = stage.dial(cable.url);
      assert.equal(await cabled.opened, true);
      cabled.send({ id: 'pair', type: 'device:pair', payload: { token: cableCode.token } });
      await cabled.take((frame) => frame.type === 'device:paired');
      const overWifi = stage.dial(wifi.url);
      assert.equal(await overWifi.opened, true);
      overWifi.send({ id: 'pair', type: 'device:pair', payload: { token: wifiCode.token } });
      await overWifi.take((frame) => frame.type === 'device:paired');
      assert.deepEqual(listing(hub).map(([, , link]) => link).sort(), ['usb', 'wifi']);
      assert.deepEqual(storedCodes(), []);
    });
  });

  test('a first frame of relay:hello, an mcp: frame, an ext: frame, or text that is no frame is closed and registers nothing', async () => {
    const record = device();
    seed([record]);
    await onStage(async (stage) => {
      const hub = await stage.hub();
      const { url, listener } = await stage.cable(hub);
      const hello = { type: 'relay:hello', instanceId: 'an-app-on-the-phone' };

      // Why the tunnel does not end at the hub port: there, the same frame from
      // a loopback socket with no Origin makes a relay, and no secret is asked.
      const atHub = stage.dial(`ws://127.0.0.1:${hub.listeningPort()}`);
      assert.equal(await atHub.opened, true);
      atHub.send(hello);
      await atHub.take((frame) => frame.type === 'relay:welcome');
      assert.equal(hub.topology.relayCount, 1);
      atHub.socket.close();
      assert.equal(await until(() => hub.topology.relayCount === 0), true);

      const firsts: Array<[string, string, string | undefined]> = [
        ['relay:hello', JSON.stringify(hello), undefined],
        // The Origin a paired phone sends, which the app's own device id makes guessable to nobody else.
        ['relay:hello with a device Origin', JSON.stringify(hello), `fsb-device://${record.deviceId}`],
        ['an mcp: request', JSON.stringify({ id: 'x', type: 'mcp:get-tabs', payload: {} }), undefined],
        ['an mcp: result', JSON.stringify({ id: 'x', type: 'mcp:result', payload: { success: true } }), undefined],
        ['an ext: frame', JSON.stringify({ id: 'x', type: 'ext:snapshot', payload: {} }), undefined],
        ['an extension saying which install it is', JSON.stringify({
          type: 'mcp:extension-state',
          extensionId: EXTENSION_ORIGIN.slice('chrome-extension://'.length),
          installInstanceId: INSTALL,
        }), EXTENSION_ORIGIN],
        ['device:auth with no secret', JSON.stringify({ id: 'auth', type: 'device:auth', payload: {} }), undefined],
        ['device:pair with no code', JSON.stringify({ id: 'pair', type: 'device:pair', payload: {} }), undefined],
        ['text that is no frame', 'relay:hello', undefined],
        ['an array', '[{"type":"relay:hello"}]', undefined],
      ];
      for (const [what, raw, origin] of firsts) {
        const peer = stage.dial(url, origin ? { origin } : {});
        assert.equal(await peer.opened, true, what);
        peer.socket.send(raw);
        assert.equal((await peer.whenClosed()).code, 1008, what);
        assert.deepEqual(peer.frames, [], `${what} was answered with nothing`);
        assert.equal(hub.topology.relayCount, 0, `${what} made no relay`);
        assert.deepEqual(hub.browserRoster, [], `${what} made no browser and no phone`);
      }
      assert.equal(await until(() => !listener.holdsSockets()), true);
      assert.deepEqual(storedDevices().map((entry) => entry.deviceId), [record.deviceId], 'the pairing file is as it was');

      // The listener goes on taking the phone it is for.
      const phone = await stage.cablePhone(hub, record);
      assert.deepEqual(listing(hub), [[keyFor(record), 'android', 'usb']]);
      assert.deepEqual(phone.frames, []);
    });
  });

  test('a phone that came in through it stays when the hub\'s sockets close, and is listed again once the process is the hub', async () => {
    const [onListener, onHubPort] = [device(), device()];
    seed([onListener, onHubPort]);
    await onStage(async (stage) => {
      const hub = await stage.hub(QUICK);
      const extension = await stage.extension(hub);
      const phone = await stage.cablePhone(hub, onListener);
      // A phone on a tunnel from an earlier build, at the hub port itself: one of the hub's own sockets.
      const old = stage.dial(`ws://127.0.0.1:${hub.listeningPort()}`, { origin: `fsb-device://${onHubPort.deviceId}` });
      assert.equal(await old.opened, true);
      old.send({ id: 'auth', type: 'device:auth', payload: { secret: onHubPort.secret } });
      await old.settle();
      const key = keyFor(onListener);
      // Both are link usb for the model. Only how each came in tells them apart.
      assert.deepEqual(
        listing(hub).filter(([, kind]) => kind === 'android').sort(),
        [[key, 'android', 'usb'], [keyFor(onHubPort), 'android', 'usb']].sort(),
      );

      const inFlight = ask(hub, 'mcp:get-dom', key, 5_000);
      const asked = await phone.take((frame) => frame.type === 'mcp:get-dom');

      loseListener(hub);

      assert.equal(hub.currentMode, 'disconnected');
      assert.deepEqual(listing(hub), [[key, 'android', 'usb']]);
      assert.equal(hub.isConnectedTo(key), true);
      await old.whenClosed();
      await extension.whenClosed();
      assert.equal(phone.socket.readyState, WebSocket.OPEN);

      // The call it was doing is still in flight, and its answer finds the caller.
      phone.send({ id: asked.id, type: 'mcp:result', payload: { success: true, snapshot: 'across-the-loss' } });
      assert.deepEqual(await inFlight, { success: true, snapshot: 'across-the-loss' });

      assert.equal(await until(() => hub.currentMode === 'hub'), true);
      assert.deepEqual(listing(hub), [[key, 'android', 'usb']]);
      const next = ask(hub, 'mcp:get-dom', key);
      await phone.answer('mcp:get-dom', { success: true, snapshot: 'as-the-hub-again' });
      assert.deepEqual(await next, { success: true, snapshot: 'as-the-hub-again' });
    });
  });

  test('a relay that holds a phone on it keeps the phone through its promotion to hub, and a process that joins is told of it', async () => {
    const record = device();
    seed([record]);
    await onStage(async (stage) => {
      const hub = await stage.hub();
      await stage.extension(hub);
      const relay = await stage.relayOf(hub, QUICK);
      const phone = await stage.cablePhone(relay, record);
      const key = keyFor(record);
      assert.equal(listing(relay).length, 2);
      // The hub was told nothing of it. The phone is the relay's own.
      assert.deepEqual(listing(hub).filter(([, kind]) => kind === 'android'), []);

      hub.disconnect();
      assert.equal(await until(() => relay.currentMode === 'hub'), true);

      assert.deepEqual(listing(relay), [[key, 'android', 'usb']]);
      assert.equal(relay.isConnectedTo(key), true);
      assert.equal(phone.socket.readyState, WebSocket.OPEN);
      const call = ask(relay, 'mcp:get-dom', key);
      const frame = await phone.answer('mcp:get-dom', { success: true, snapshot: 'from-phone' });
      assert.equal(frame.device, record.deviceId);
      assert.deepEqual(await call, { success: true, snapshot: 'from-phone' });

      const joiner = await stage.relayOf(relay);
      assert.deepEqual(listing(joiner), [[key, 'android', 'usb']]);
      const through = ask(joiner, 'mcp:get-dom', key);
      await phone.answer('mcp:get-dom', { success: true, snapshot: 'through-the-hub' });
      assert.deepEqual(await through, { success: true, snapshot: 'through-the-hub' });
    });
  });
});

/** A Wi-Fi code for an address this computer does not have. Nothing dials it. */
function wifiCode(): PairingPayload {
  return issuePairingToken({
    now: Date.now(),
    dial: 'wss://192.168.1.23:7227',
    purpose: 'fsb-device-lan',
    fp: 'f'.repeat(43),
  });
}

/** Takes codes out of the pairing file, so none is live in a later test. Presented after it ran out, a code is spent and pairs nothing. */
function retire(...codes: PairingPayload[]): void {
  for (const code of codes) {
    consumePairingToken({
      token: code.token,
      now: code.exp + 1,
      transport: code.dial.startsWith('wss://') ? 'wifi' : 'cable',
    });
  }
}

/** A cable controller at a port the system picks, with its lines kept, closed when the test is done. */
async function withCable(
  options: PhoneCableStartOptions,
  fn: (cable: PhoneLanController, lines: string[], bridge: WebSocketBridge) => Promise<void>,
): Promise<void> {
  const lines: string[] = [];
  const bridge = new WebSocketBridge({ port: 0 });
  const cable = startPhoneCableWhenNeeded(bridge, {
    port: 0,
    watchIntervalMs: 100,
    log: (line) => lines.push(line),
    ...options,
  });
  try {
    await fn(cable, lines, bridge);
  } finally {
    await cable.close();
    bridge.disconnect();
  }
}

/** The port a controller's listener is on, once it has been shown to be listening there. */
async function listeningPort(controller: PhoneLanController): Promise<number> {
  const handle = controller.handle();
  assert.ok(handle, 'the listener was started');
  await handle.settled;
  const port = handle.port();
  assert.notEqual(port, 0);
  assert.equal(await probeListener(port), true);
  return port;
}

/** A socket to a controller's listener, closed by the caller. */
function dialPort(port: number, origin?: string): Peer {
  return new Peer(new WebSocket(`ws://127.0.0.1:${port}`, [], origin ? { origin } : {}));
}

describe('the cable listener opens when a phone could come over the cable', { concurrency: false }, () => {
  test('a stored pairing opens it at startup, on loopback, with no identity file, and its lines say Cable listener', async () => {
    const record = device();
    seed([record]);
    rmSync(getLanIdentityPath(), { force: true });
    await withCable({}, async (cable, lines, bridge) => {
      // Started inside the call, not after a look at the file.
      assert.notEqual(cable.handle(), null);
      assert.equal(cable.off, undefined);
      const port = await listeningPort(cable);
      assert.deepEqual(lines, [`[FSB MCP] Cable listener ready on port ${port}.`]);
      assert.equal(existsSync(getLanIdentityPath()), false, 'the cable listener has no certificate and makes no identity file');
      assert.equal(phoneCableFor(bridge), cable);
      assert.equal(cable.ensure(), cable.handle(), 'asking again starts nothing new');

      // The paired phone signs in through it and is on the cable.
      const phone = dialPort(port, `fsb-device://${record.deviceId}`);
      try {
        assert.equal(await phone.opened, true);
        phone.send({ id: 'auth', type: 'device:auth', payload: { secret: record.secret } });
        await phone.settle();
        assert.deepEqual(listing(bridge), [[keyFor(record), 'android', 'usb']]);
      } finally {
        phone.socket.terminate();
      }
    });
  });

  test('with no phone it opens nothing, a Wi-Fi code opens nothing, and a cable code opens it within about a second', async () => {
    seed();
    await withCable({}, async (cable, lines, bridge) => {
      assert.equal(cable.handle(), null);
      await delay(300);
      assert.equal(cable.handle(), null, 'nothing opened by itself');

      const overWifi = wifiCode();
      let onCable: PairingPayload | null = null;
      try {
        await delay(400);
        assert.equal(cable.handle(), null, 'a Wi-Fi code is of no use to the cable listener');
        assert.deepEqual(lines, []);

        onCable = issuePairingToken({ now: Date.now(), dial: CABLE_DIAL });
        assert.equal(await until(() => cable.handle() !== null, 3_000), true, 'opened within 3 seconds of the cable code');
        const port = await listeningPort(cable);
        assert.deepEqual(lines, [`[FSB MCP] Cable listener ready on port ${port}.`]);

        // The phone that scanned the code pairs through it.
        const phone = dialPort(port);
        try {
          assert.equal(await phone.opened, true);
          phone.send({ id: 'pair', type: 'device:pair', payload: { token: onCable.token } });
          const paired = await phone.take((frame) => frame.type === 'device:paired');
          const body = paired.payload as { deviceId: string };
          assert.deepEqual(listing(bridge), [[keyFor(body), 'android', 'usb']]);
        } finally {
          phone.socket.terminate();
        }
      } finally {
        retire(overWifi, ...(onCable ? [onCable] : []));
      }
    });
  });

  test('a pairing that has run out and a cable code that has run out open nothing', async () => {
    seed([{ ...device(), expiresAt: Date.now() - 1 }]);
    const stale = issuePairingToken({ now: Date.now() - 120_000, dial: CABLE_DIAL });
    try {
      await withCable({}, async (cable, lines) => {
        assert.equal(cable.handle(), null);
        await delay(400);
        assert.equal(cable.handle(), null);
        assert.deepEqual(lines, []);
      });
    } finally {
      retire(stale);
    }
  });

  test('asked for, as pair_phone asks, it opens with no phone at all, and close stops it for good', async () => {
    seed();
    await withCable({}, async (cable) => {
      assert.equal(cable.handle(), null);
      const handle = cable.ensure();
      assert.ok(handle);
      const port = await listeningPort(cable);

      await cable.close();
      assert.equal(cable.handle(), null);
      assert.equal(await probeListener(port), false, 'the port is released');
      assert.equal(cable.ensure(), null);
      const late = issuePairingToken({ now: Date.now(), dial: CABLE_DIAL });
      try {
        await delay(400);
        assert.equal(cable.handle(), null, 'nothing starts it again');
      } finally {
        retire(late);
      }
    });
  });

  test('--no-lan does not turn it off: with a stored pairing the Wi-Fi listener stays closed and the cable listener opens', async () => {
    seed([device()]);
    const bridge = new WebSocketBridge({ port: 0 });
    const lines: string[] = [];
    const log = (line: string): void => void lines.push(line);
    const listeners = startPhoneListeners(bridge, { noLan: true }, {
      lan: { port: 0, host: '127.0.0.1', log },
      cable: { port: 0, log },
    });
    try {
      assert.equal(phoneLanFor(bridge), listeners.lan);
      assert.equal(phoneCableFor(bridge), listeners.cable);
      assert.equal(listeners.lan.off, 'no-lan');
      assert.equal(listeners.lan.ensure(), null);
      assert.equal(listeners.lan.handle(), null);
      assert.equal(listeners.cable.off, undefined);
      const port = await listeningPort(listeners.cable);
      assert.deepEqual(lines, [`[FSB MCP] Cable listener ready on port ${port}.`]);

      await listeners.close();
      assert.equal(await probeListener(port), false, 'closing the listeners releases the port');
    } finally {
      await listeners.close();
      bridge.disconnect();
    }
  });

  test('a second server waits for a held cable port, says so once, and takes over', async () => {
    seed([device()]);
    const holder = new WebSocketBridge({ port: 0 });
    const first = startPhoneCable(holder, { port: 0, log: () => {} });
    await first.settled;
    const port = first.port();
    assert.ok(port > 0);
    try {
      await withCable({ port, retryMs: 40 }, async (cable, lines) => {
        const handle = cable.handle();
        assert.ok(handle, 'it was asked for, for the stored pairing');
        await handle.settled;
        assert.equal(handle.port(), 0);
        // Several retries pass while the port is held. The line is said once.
        await delay(200);
        assert.equal(handle.port(), 0);
        assert.deepEqual(lines, [
          `[FSB MCP] Port ${port} is held by another process. This server will take over the cable listener when it is free.`,
        ]);

        await first.close();
        assert.equal(await until(() => handle.port() === port), true);
        assert.equal(lines.length, 2);
        assert.equal(lines[1], `[FSB MCP] Cable listener ready on port ${port}.`);
      });
    } finally {
      await first.close();
      holder.disconnect();
    }
    assert.equal(await probeListener(port), false);
  });

  test('a bridge whose server set no cable controller up gets one that never opens a port', async () => {
    seed([device()]);
    // Every listener's start is refused here, so code that opens one with its
    // default options is caught without the real cable port being bound.
    const asked: ListenerStartOptions[] = [];
    const realStart = LanListener.prototype.start;
    LanListener.prototype.start = async function refuse(options: ListenerStartOptions): Promise<void> {
      asked.push(options);
      throw Object.assign(new Error('this test lets nothing listen'), { code: 'ETESTREFUSED' });
    };
    try {
      const bare = new WebSocketBridge({ port: 0 });
      const given = phoneCableFor(bare);
      assert.equal(given.off, 'not-started');
      assert.equal(given.ensure(), null);
      assert.equal(given.handle(), null);
      assert.equal(phoneCableFor(bare), given);
      await delay(50);
      assert.deepEqual(asked, []);
    } finally {
      LanListener.prototype.start = realStart;
    }
  });
});
