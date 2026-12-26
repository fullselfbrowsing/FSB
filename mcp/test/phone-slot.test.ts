import './bridge-test-home.js';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import type { Server } from 'node:http';
import { syncBuiltinESMExports } from 'node:module';
import type { Socket } from 'node:net';
import { afterEach, beforeEach, describe, test } from 'node:test';
import WebSocket, { WebSocketServer } from 'ws';
import { FSB_EXT_PROTOCOL, readBridgeAuthState, resetBridgePairing } from '../src/bridge-auth.js';
import { sendAgentScopedBridgeMessage } from '../src/agent-bridge.js';
import { AgentScope } from '../src/agent-scope.js';
import {
  WebSocketBridge,
  bridgeDisconnectReason,
  type BrowserNotConnectedError,
  type WebSocketBridgeOptions,
} from '../src/bridge.js';
import { BROWSER_KEY_PATTERN, browserKeyCandidates } from '../src/browser-routing.js';
import { mapFSBError } from '../src/errors.js';
import { LanListener } from '../src/lan-listener.js';
import { isPhoneBrowser, phoneWirePayload } from '../src/phone/adapt.js';
import { hubPortPhoneLine, resetHubPortPhoneNotice } from '../src/phone/hub-port-notice.js';
import { hasInterruption, resetInterruptions } from '../src/phone/interruption.js';
import { claimedAgentIds, resetAgentClaims, setAgentCap } from '../src/phone/ownership-cap.js';
import { consumePairingToken, issuePairingToken } from '../src/phone/pair-qr.js';
import type { PhoneTool } from '../src/phone/parity-tools.js';
import type { BrowserRosterEntry } from '../src/types.js';
import {
  phoneFilePath,
  rewriteDevices,
  seedPhoneState,
  storedCodes,
  storedDevices,
  type DeviceRecord,
} from './phone-state.js';

// A paired phone as a slot of kind android in the hub's own slots map, shown
// with fake phone sockets. A fake phone connects the way the app does: an
// Origin of fsb-device://<device id> and device:auth as its first frame, or no
// Origin and device:pair.

const SIXTY_DAYS_MS = 60 * 24 * 60 * 60 * 1000;
const MAX_SLOTS = 16;
// Two extensions: a Chromium extension id is 32 letters from a to p.
const EXTENSION_A = 'abcdefghijklmnopabcdefghijklmnop';
const EXTENSION_B = 'ponmlkjihgfedcbaponmlkjihgfedcba';
const ORIGIN_A = `chrome-extension://${EXTENSION_A}`;
const ORIGIN_B = `chrome-extension://${EXTENSION_B}`;
const INSTALL_A = '4187c196-0b1e-4c5d-9a53-2f6f0c1d7e11';
const INSTALL_B = 'b25e9d04-7a3c-4f18-8e6b-91d0c4a5f372';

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
  seedPhoneState(devices);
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

/**
 * The dial of a Wi-Fi code for a listener these tests reach at a ws:// URL.
 * The tests start the listener with no TLS, on loopback, and dial it in the
 * clear. The Wi-Fi listener takes a Wi-Fi code only, whose dial is wss://.
 */
function wifiDial(url: string): string {
  return url.replace(/^ws:/, 'wss:');
}

/** The frame the app sends first when it pairs with a scanned code. */
function pairFrame(token: string): Frame {
  return { id: 'pair', type: 'device:pair', payload: { token } };
}

/** The app's own heartbeat, sent every 25 seconds: an envelope, not the extension's {type, ts}. */
function pingFrame(): Frame {
  const now = Date.now();
  return { id: `ping-${now}`, type: 'mcp:ping', payload: { ts: now } };
}

/** The frame an extension sends first, which says which install it is. */
function stateFrame(extensionId: string, installInstanceId: string): Frame {
  return {
    type: 'mcp:extension-state',
    extensionId,
    extensionVersion: '0.9.99',
    installInstanceId,
    normalWindowCount: 1,
    connectedAt: new Date().toISOString(),
  };
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** Waits for something the hub does on its own time, such as handling a socket's close. */
async function until(check: () => boolean, ms = 2_000): Promise<boolean> {
  const deadline = Date.now() + ms;
  while (Date.now() < deadline) {
    if (check()) return true;
    await delay(10);
  }
  return check();
}

/** Rewrites the stored phone bindings, as a removed pairing or a passed expiry leaves them. */
function rewriteBindings(change: (devices: DeviceRecord[]) => DeviceRecord[]): void {
  rewriteDevices(change);
}

function removeBinding(deviceId: string): void {
  rewriteBindings((devices) => devices.filter((entry) => entry.deviceId !== deviceId));
}

function expireBinding(deviceId: string): void {
  rewriteBindings((devices) => devices.map((entry) =>
    entry.deviceId === deviceId ? { ...entry, expiresAt: Date.now() - 1 } : entry));
}

/**
 * Makes every write of the phone pairing file fail the way a full disk does,
 * until the step it returns is run. Reads go on working. The file is written
 * through a temporary file beside it, and opening that file is what fails.
 */
function failPhoneFileWrites(): () => void {
  const open = fs.openSync;
  fs.openSync = ((...args: Parameters<typeof fs.openSync>): number => {
    const [path] = args;
    if (typeof path === 'string' && path.endsWith('.phone-auth.tmp')) {
      throw Object.assign(new Error('ENOSPC: no space left on device, open'), { code: 'ENOSPC' });
    }
    return open(...args);
  }) as typeof fs.openSync;
  syncBuiltinESMExports();
  return () => {
    fs.openSync = open;
    syncBuiltinESMExports();
  };
}

/** A fresh pairing file with these bindings, no agent claimed, and the agent cap set. */
function seedForSends(devices: DeviceRecord[], cap = 8): void {
  seed(devices);
  resetAgentClaims();
  setAgentCap(cap);
}

/** An agent id no other test uses, so a socket closing late in one test cannot release another's claim. */
function mintAgentId(): string {
  return `agent-${randomBytes(8).toString('hex')}`;
}

interface SlotView {
  heartbeatCount: number;
  lastHeartbeatAt: number | null;
  attachment: unknown;
  focusedAt: number | null;
}

/** The hub's own record of one attached browser, read for what no roster shows. */
function slotOf(bridge: WebSocketBridge, key: string): SlotView {
  const slot = (bridge as unknown as { slots: Map<string, SlotView> }).slots.get(key);
  assert.ok(slot, `no slot for ${key}`);
  return slot;
}

/** The hub's own side of the socket a browser is attached on. */
function slotSocket(bridge: WebSocketBridge, key: string): WebSocket {
  const slot = (bridge as unknown as { slots: Map<string, { socket: WebSocket }> }).slots.get(key);
  assert.ok(slot, `no slot for ${key}`);
  return slot.socket;
}

/**
 * Stops a client socket reading anything more from the server, as a phone
 * whose network went away does. A close frame the server writes to it is then
 * never answered, and the server's side stays closing for ws's close timeout
 * of 30 seconds, or until this socket is torn down.
 */
function stopReading(socket: WebSocket): void {
  (socket as unknown as { _socket: Socket })._socket.pause();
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
  /** A socket that connects the way an extension does. A pairing code makes it the paired one. */
  dialExtension(origin: string, pairingCode?: string): Peer;
  /** Connects an extension, says which install it is, and returns once the hub has handled that. */
  attachExtension(origin: string, installInstanceId: string, pairingCode?: string): Promise<Peer>;
  browsers(): BrowserRosterEntry[];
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

    const browsers = (): BrowserRosterEntry[] =>
      (bridge.browserRoster ?? []).filter((entry) => entry.kind !== 'android');
    const dialExtension = (origin: string, pairingCode?: string): Peer => {
      const socket = new WebSocket(
        `ws://127.0.0.1:${port}`,
        pairingCode ? [FSB_EXT_PROTOCOL, `fsb-auth.${pairingCode}`] : [FSB_EXT_PROTOCOL],
        { origin },
      );
      sockets.push(socket);
      return new Peer(socket);
    };
    const attachExtension = async (origin: string, installInstanceId: string, pairingCode?: string): Promise<Peer> => {
      const extension = dialExtension(origin, pairingCode);
      assert.equal(await extension.opened, true, 'the extension upgrade is accepted');
      extension.send(stateFrame(origin.slice('chrome-extension://'.length), installInstanceId));
      await extension.settle();
      assert.ok(
        browsers().some((entry) => entry.installInstanceId === installInstanceId),
        'the extension holds a slot',
      );
      return extension;
    };

    await fn({
      bridge,
      port,
      dial,
      attach,
      track: (socket) => void sockets.push(socket),
      phones,
      dialExtension,
      attachExtension,
      browsers,
    });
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
      assert.equal(consumePairingToken({ token: live.token, now: Date.now(), transport: 'hub' }).ok, true);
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

  test('a phone still waiting to authenticate or to pair when the hub loses its port is closed, attaches nowhere, and spends no code', async () => {
    const record = device();
    seed([record]);
    await withHub(async (hub) => {
      const issued = issuePairingToken({ now: Date.now(), dial: `ws://127.0.0.1:${hub.port}` });
      const waiting = hub.dial(record.deviceId);
      assert.equal(await waiting.opened, true);
      await waiting.settle();
      // No Origin: until its first frame this socket may still be a relay.
      const pairing = hub.dial(null);
      assert.equal(await pairing.opened, true);
      await pairing.settle();

      const server = (hub.bridge as unknown as { httpServer: Server | null }).httpServer;
      assert.ok(server, 'the bridge is listening as the hub');
      server.close();
      server.emit('error', Object.assign(new Error('listener lost'), { code: 'EADDRNOTAVAIL' }));
      assert.equal(hub.bridge.currentMode, 'disconnected');

      // The phone that named its device is closed with its deadline, and sent nothing.
      assert.equal((await waiting.whenClosed()).code, 1001);
      assert.deepEqual(waiting.frames, []);
      // The other is left open, as any relay candidate is, but a pairing code it sends now is refused.
      pairing.send(pairFrame(issued.token));
      assert.equal((await pairing.whenClosed()).code, 1001);
      assert.deepEqual(pairing.frames, []);
      assert.deepEqual(hub.phones(), []);
      assert.deepEqual(storedDevices().map((entry) => entry.deviceId), [record.deviceId]);
      // The code was not spent.
      assert.equal(consumePairingToken({ token: issued.token, now: Date.now(), transport: 'hub' }).ok, true);
    }, { handshakeTimeoutMs: 10_000 });
  });

  test('the first phone on the hub port writes one stderr line per process about the old cable mapping, with no secret and no device id, and a browser or a listener\'s phone writes none', async () => {
    const onPort = device();
    const other = device();
    const viaListener = device();
    const { sessionSecret } = seed([onPort, other, viaListener]);
    resetHubPortPhoneNotice();
    const logged: string[] = [];
    const consoleError = console.error;
    const notices = (): string[] => logged.filter((line) => line.includes('came in on the hub port'));
    const side = new WebSocketServer({ host: '127.0.0.1', port: 0 });
    await new Promise<void>((resolve) => side.once('listening', () => resolve()));
    let hubPort = 0;
    let paired: Record<string, unknown> = {};
    let token = '';
    try {
      console.error = (...parts: unknown[]): void => void logged.push(parts.map(String).join(' '));
      await withHub(async (hub) => {
        hubPort = hub.port;
        // A browser, and a phone a listener of this process handed over, write nothing.
        await hub.attachExtension(ORIGIN_A, INSTALL_A);
        const accepted = new Promise<WebSocket>((resolve) => side.once('connection', (socket) => resolve(socket)));
        const client = new WebSocket(`ws://127.0.0.1:${(side.address() as { port: number }).port}`);
        hub.track(client);
        assert.equal(await new Peer(client).opened, true);
        assert.equal(
          hub.bridge.attachAuthenticatedDevice(await accepted, { authenticated: true, deviceId: viaListener.deviceId }),
          true,
        );
        assert.deepEqual(notices(), []);

        // The first phone on the hub port writes it.
        await hub.attach(onPort);
        assert.equal(notices().length, 1);

        // Another phone on the hub port, a pairing there, and the first phone
        // coming back on a new socket write nothing more.
        await hub.attach(other);
        const issued = issuePairingToken({ now: Date.now(), dial: `ws://127.0.0.1:${hub.port}` });
        token = issued.token;
        const pairing = hub.dial(null);
        assert.equal(await pairing.opened, true);
        pairing.send(pairFrame(issued.token));
        paired = (await pairing.take((frame) => frame.type === 'device:paired')).payload as Record<string, unknown>;
        await hub.attach(onPort);
        assert.equal(notices().length, 1);
      });
      // A second bridge in the same process writes nothing more either.
      await withHub(async (hub) => {
        await hub.attach(onPort);
      });
    } finally {
      console.error = consoleError;
      await new Promise<void>((resolve) => side.close(() => resolve()));
    }

    assert.equal(notices().length, 1);
    const [line] = notices();
    assert.equal(line, hubPortPhoneLine(hubPort));
    assert.ok(line.includes(`hub port ${hubPort}`), line);
    assert.ok(line.includes('earlier build'), line);
    assert.ok(line.includes('Any app on that phone can reach this port'), line);
    assert.ok(line.includes('pair_phone with mode usb'), line);
    assert.ok(line.includes('install --phone'), line);
    assert.ok(line.includes('adb reverse tcp:7225 tcp:7228'), line);
    assert.equal(line.includes('\n'), false);
    const secretsAndIds = [
      onPort.secret, onPort.deviceId,
      other.secret, other.deviceId,
      viaListener.secret, viaListener.deviceId,
      token, String(paired.secret), String(paired.deviceId),
      sessionSecret,
    ];
    for (const value of secretsAndIds) {
      assert.ok(value.length >= 16);
      assert.equal(line.includes(value), false);
    }
    // Not even the part of a device id a browser key is made of.
    assert.equal(line.includes('android-'), false);
    assert.equal(line.includes('fsb-device://'), false);
  });

  test('an Origin that only looks like a device is refused at the upgrade', async () => {
    const record = device();
    seed([record]);
    await withHub(async (hub) => {
      const id = record.deviceId;
      // A trailing space is not in this list: a header value is trimmed on the
      // way in, so that Origin arrives well formed and is an ordinary candidate.
      const origins = [
        'fsb-device://short',
        'fsb-device://',
        `fsb-device://${id}/`,
        `fsb-device://${id}/path`,
        `fsb-device://${id}?x=1`,
        `fsb-device://${id}#x`,
        `fsb-device://${id}:7225`,
        `fsb-device://user@${id}`,
        `fsb-device://${id} x`,
        `fsb-device:${id}`,
        `FSB-DEVICE://${id}`,
        `fsb-device://${'a'.repeat(65)}`,
        `https://${id}`,
      ];
      for (const origin of origins) {
        const socket = new WebSocket(`ws://127.0.0.1:${hub.port}`, [], { origin });
        hub.track(socket);
        assert.equal(await new Peer(socket).opened, false, origin);
      }
      assert.deepEqual(hub.bridge.browserRoster, []);
      // None of them is listed as a browser that was turned away either.
      assert.deepEqual(hub.bridge.refusedBrowsers, []);
    });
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
      const stored = storedDevices().find((entry) => entry.deviceId === body.deviceId);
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
      assert.equal(storedDevices().length, 0);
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
      assert.equal(storedDevices().length, 0);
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

  test('attachAuthenticatedDevice refuses a device with no live binding: closed with 1008, false, sent nothing, and not listed', async () => {
    const bound = device();
    const expired = device(mintDeviceId(), Date.now() - 1_000);
    seed([bound, expired]);
    const side = new WebSocketServer({ host: '127.0.0.1', port: 0 });
    await new Promise<void>((resolve) => side.once('listening', () => resolve()));
    try {
      await withHub(async (hub) => {
        const accept = async (): Promise<{ phone: Peer; serverSocket: WebSocket }> => {
          const accepted = new Promise<WebSocket>((resolve) => side.once('connection', (socket) => resolve(socket)));
          const client = new WebSocket(`ws://127.0.0.1:${(side.address() as { port: number }).port}`);
          hub.track(client);
          const phone = new Peer(client);
          assert.equal(await phone.opened, true);
          return { phone, serverSocket: await accepted };
        };
        const attach = hub.bridge.attachAuthenticatedDevice.bind(hub.bridge);

        for (const deviceId of [mintDeviceId(), expired.deviceId]) {
          const { phone, serverSocket } = await accept();
          assert.equal(attach(serverSocket, { authenticated: true, deviceId }), false, deviceId);
          assert.equal((await phone.whenClosed()).code, 1008);
          assert.deepEqual(phone.frames, []);
          assert.deepEqual(hub.phones(), []);
        }

        // A binding removed after the listener read it is refused the same way.
        rewriteDevices(() => []);
        const removed = await accept();
        assert.equal(attach(removed.serverSocket, { authenticated: true, deviceId: bound.deviceId }), false);
        assert.equal((await removed.phone.whenClosed()).code, 1008);
        assert.deepEqual(hub.phones(), []);

        // A live binding is taken in.
        rewriteDevices(() => [bound]);
        const live = await accept();
        assert.equal(attach(live.serverSocket, { authenticated: true, deviceId: bound.deviceId }), true);
        assert.deepEqual(hub.phones().map((entry) => entry.installInstanceId), [bound.deviceId]);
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
        const issued = issuePairingToken({ now: Date.now(), dial: wifiDial(url) });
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

  test('a code is good for one way in: the hub port refuses a Wi-Fi code, a listener refuses a cable code, and both are left unspent', async () => {
    seed();
    await withHub(async (hub) => {
      // No TLS, on loopback: the case in which the listener used to take any code.
      const listener = new LanListener({ hub: hub.bridge });
      await listener.start({ host: '127.0.0.1', port: 0 });
      try {
        const url = `ws://127.0.0.1:${listener.listeningPort()}`;
        const dialListener = (): Peer => {
          const socket = new WebSocket(url);
          hub.track(socket);
          return new Peer(socket);
        };
        const wifiCode = issuePairingToken({
          now: Date.now(),
          dial: 'wss://192.168.1.23:7227',
          purpose: 'fsb-device-lan',
          fp: 'f'.repeat(43),
        });
        const cableCode = issuePairingToken({ now: Date.now(), dial: `ws://127.0.0.1:${hub.port}` });

        // Each on the wrong way in.
        for (const [pairing, code] of [[hub.dial(null), wifiCode], [dialListener(), cableCode]] as const) {
          assert.equal(await pairing.opened, true);
          pairing.send(pairFrame(code.token));
          assert.equal((await pairing.whenClosed()).code, 1008);
          assert.deepEqual(pairing.frames, [], 'nothing was sent to it');
        }
        assert.deepEqual(hub.phones(), []);
        assert.deepEqual(storedDevices(), [], 'no binding was made');
        assert.deepEqual(
          storedCodes().map((entry) => entry.token).sort(),
          [wifiCode.token, cableCode.token].sort(),
          'neither code was spent',
        );

        // Each on the way in it was issued for.
        const cabled = hub.dial(null);
        assert.equal(await cabled.opened, true);
        cabled.send(pairFrame(cableCode.token));
        await cabled.take((frame) => frame.type === 'device:paired');
        const overWifi = dialListener();
        assert.equal(await overWifi.opened, true);
        overWifi.send(pairFrame(wifiCode.token));
        await overWifi.take((frame) => frame.type === 'device:paired');
        assert.deepEqual(hub.phones().map((entry) => entry.link).sort(), ['usb', 'wifi']);
        assert.deepEqual(storedCodes(), []);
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
      // there, and its answer from there ends the call.
      const call = hub.bridge.sendAndWait(
        { type: 'mcp:get-tabs', payload: {}, browser: before.key },
        { timeout: 2_000 },
      );
      call.catch(() => {});
      const frame = await second.take((candidate) => candidate.type === 'mcp:get-tabs');
      assert.equal(first.frames.some((candidate) => candidate.type === 'mcp:get-tabs'), false);
      second.send({ id: frame.id, type: 'mcp:result', payload: { success: true } });
      assert.deepEqual(await call, { success: true });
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

      assert.equal(consumePairingToken({ token: issued.token, now: Date.now(), transport: 'hub' }).ok, true);
    });
  });

  test('an extension still saying which install it is keeps its place, and a phone does not take it', async () => {
    const records = Array.from({ length: MAX_SLOTS }, () => device());
    seed(records);
    await withHub(async (hub) => {
      for (const record of records.slice(0, MAX_SLOTS - 1)) await hub.attach(record);
      assert.equal(hub.phones().length, MAX_SLOTS - 1);

      // Upgraded and heard from, but not a browser until its first state
      // frame. The hub counts it against the 16 from the moment it upgrades.
      const extension = hub.dialExtension(ORIGIN_A);
      assert.equal(await extension.opened, true);
      await extension.settle();
      assert.deepEqual(hub.browsers(), []);

      const last = records[MAX_SLOTS - 1];
      const phone = hub.dial(last.deviceId);
      assert.equal(await phone.opened, true);
      phone.send(authFrame(last));
      assert.equal((await phone.whenClosed()).code, 1013);
      assert.deepEqual(phone.frames, []);

      const issued = issuePairingToken({ now: Date.now(), dial: `ws://127.0.0.1:${hub.port}` });
      const pairing = hub.dial(null);
      assert.equal(await pairing.opened, true);
      pairing.send(pairFrame(issued.token));
      assert.equal((await pairing.whenClosed()).code, 1013);
      assert.deepEqual(pairing.frames, []);
      assert.equal(hub.phones().length, MAX_SLOTS - 1);

      // The extension then becomes the sixteenth browser, as it would have
      // with no phone asking, and the hub holds 16 and not 17.
      extension.send(stateFrame(EXTENSION_A, INSTALL_A));
      await extension.settle();
      assert.equal(hub.browsers().length, 1);
      assert.equal((hub.bridge.browserRoster ?? []).length, MAX_SLOTS);
      assert.equal(extension.socket.readyState, WebSocket.OPEN);
      assert.deepEqual(hub.bridge.refusedBrowsers, []);

      assert.equal(consumePairingToken({ token: issued.token, now: Date.now(), transport: 'hub' }).ok, true);
    });
  });

  test('a full hub turns a new pairing on the Wi-Fi listener away with 1013, with its code unspent and no binding stored', async () => {
    const records = Array.from({ length: MAX_SLOTS }, () => device());
    seed(records);
    await withHub(async (hub) => {
      const attached: Peer[] = [];
      for (const record of records) attached.push(await hub.attach(record));
      assert.equal(hub.phones().length, MAX_SLOTS);
      assert.equal(hub.bridge.hasRoomForNewDevice(), false);

      const listener = new LanListener({ hub: hub.bridge });
      await listener.start({ host: '127.0.0.1', port: 0 });
      try {
        const url = `ws://127.0.0.1:${listener.listeningPort()}`;
        const dialListener = (): Peer => {
          const socket = new WebSocket(url);
          hub.track(socket);
          return new Peer(socket);
        };
        const issued = issuePairingToken({ now: Date.now(), dial: wifiDial(url) });
        const pairing = dialListener();
        assert.equal(await pairing.opened, true);
        pairing.send(pairFrame(issued.token));
        assert.equal((await pairing.whenClosed()).code, 1013);
        assert.deepEqual(pairing.frames, []);
        // The code is still good, and no binding was made for a phone that was turned away.
        assert.deepEqual(storedCodes().map((entry) => entry.token), [issued.token]);
        assert.deepEqual(
          storedDevices().map((entry) => entry.deviceId).sort(),
          records.map((entry) => entry.deviceId).sort(),
        );

        // Once a slot is free the same code pairs.
        attached[0].socket.close();
        await attached[0].whenClosed();
        assert.equal(await until(() => hub.phones().length === MAX_SLOTS - 1), true);
        assert.equal(hub.bridge.hasRoomForNewDevice(), true);
        const retry = dialListener();
        assert.equal(await retry.opened, true);
        retry.send(pairFrame(issued.token));
        const paired = await retry.take((frame) => frame.type === 'device:paired');
        const body = paired.payload as { deviceId: string; secret: string };
        assert.equal(storedDevices().find((entry) => entry.deviceId === body.deviceId)?.secret, body.secret);
        assert.deepEqual(storedCodes(), []);
        assert.equal(hub.phones().length, MAX_SLOTS);
      } finally {
        await listener.close();
      }
    });
  });

  test('a pairing on the Wi-Fi listener whose socket the hub turns away, or that dies before it is told its secret, leaves no binding', async () => {
    seed();
    await withHub(async (hub) => {
      const listener = new LanListener({ hub: hub.bridge });
      await listener.start({ host: '127.0.0.1', port: 0 });
      // White box. Between the listener asking for room and the hub attaching
      // the socket, the last slot can go to another browser, and a socket can
      // die. Both are made here by replacing the hub's own attach step.
      const inner = hub.bridge as unknown as {
        attachAuthenticatedDevice(socket: WebSocket, identity: { authenticated: true; deviceId: string }): boolean;
      };
      const attach = inner.attachAuthenticatedDevice.bind(hub.bridge);
      try {
        const url = `ws://127.0.0.1:${listener.listeningPort()}`;
        const pairWith = async (): Promise<Peer> => {
          const issued = issuePairingToken({ now: Date.now(), dial: wifiDial(url) });
          const socket = new WebSocket(url);
          hub.track(socket);
          const pairing = new Peer(socket);
          assert.equal(await pairing.opened, true);
          pairing.send(pairFrame(issued.token));
          return pairing;
        };

        // Turned away by the hub after the code was spent.
        inner.attachAuthenticatedDevice = (socket) => {
          socket.close(1013, 'Too many browsers attached');
          return false;
        };
        const turnedAway = await pairWith();
        assert.equal((await turnedAway.whenClosed()).code, 1013);
        assert.deepEqual(turnedAway.frames, []);
        assert.deepEqual(storedDevices(), []);
        assert.deepEqual(storedCodes(), []);

        // Attached, and gone before the secret could be written to it.
        inner.attachAuthenticatedDevice = (socket, identity) => {
          const attached = attach(socket, identity);
          socket.terminate();
          return attached;
        };
        const died = await pairWith();
        await died.whenClosed();
        assert.deepEqual(died.frames, []);
        assert.equal(await until(() => hub.phones().length === 0), true);
        assert.deepEqual(storedDevices(), []);
        assert.deepEqual(storedCodes(), []);

        // With the hub's own step back, a pairing stores its binding as before.
        inner.attachAuthenticatedDevice = attach;
        const kept = await pairWith();
        const paired = await kept.take((frame) => frame.type === 'device:paired');
        const body = paired.payload as { deviceId: string };
        assert.deepEqual(storedDevices().map((entry) => entry.deviceId), [body.deviceId]);
      } finally {
        inner.attachAuthenticatedDevice = attach;
        await listener.close();
      }
    });
  });

  test('a pairing on the hub port whose socket is turned away, or that dies before it is told its secret, leaves no binding', async () => {
    seed();
    await withHub(async (hub) => {
      // White box, as for the listener: the hub's attach step is replaced to
      // make the two outcomes a real attach reaches only by a race.
      const inner = hub.bridge as unknown as {
        _attachDevice(socket: WebSocket, deviceId: string, link: 'usb' | 'wifi'): boolean;
      };
      const attach = inner._attachDevice.bind(hub.bridge);
      const pairWith = async (): Promise<Peer> => {
        const issued = issuePairingToken({ now: Date.now(), dial: `ws://127.0.0.1:${hub.port}` });
        const pairing = hub.dial(null);
        assert.equal(await pairing.opened, true);
        pairing.send(pairFrame(issued.token));
        return pairing;
      };
      try {
        inner._attachDevice = (socket) => {
          socket.close(1013, 'No browser key available');
          return false;
        };
        const turnedAway = await pairWith();
        assert.equal((await turnedAway.whenClosed()).code, 1013);
        assert.deepEqual(turnedAway.frames, []);
        assert.deepEqual(storedDevices(), []);
        assert.deepEqual(storedCodes(), []);

        inner._attachDevice = (socket, deviceId, link) => {
          const attached = attach(socket, deviceId, link);
          socket.terminate();
          return attached;
        };
        const died = await pairWith();
        await died.whenClosed();
        assert.deepEqual(died.frames, []);
        assert.equal(await until(() => hub.phones().length === 0), true);
        assert.equal(await until(() => storedDevices().length === 0), true);
        assert.deepEqual(storedCodes(), []);

        inner._attachDevice = attach;
        const kept = await pairWith();
        const paired = await kept.take((frame) => frame.type === 'device:paired');
        const body = paired.payload as { deviceId: string };
        assert.deepEqual(storedDevices().map((entry) => entry.deviceId), [body.deviceId]);
      } finally {
        inner._attachDevice = attach;
      }
    });
  });

  test('a pairing whose binding cannot be written closes that socket with 1011, on the hub port and on the Wi-Fi listener, and the server goes on', async () => {
    seed();
    await withHub(async (hub) => {
      const listener = new LanListener({ hub: hub.bridge });
      await listener.start({ host: '127.0.0.1', port: 0 });
      const logged: string[] = [];
      const consoleError = console.error;
      try {
        const url = `ws://127.0.0.1:${listener.listeningPort()}`;
        const dialListener = (): Peer => {
          const socket = new WebSocket(url);
          hub.track(socket);
          return new Peer(socket);
        };
        const cableCode = issuePairingToken({ now: Date.now(), dial: `ws://127.0.0.1:${hub.port}` });
        const wifiCode = issuePairingToken({ now: Date.now(), dial: wifiDial(url) });

        const restoreWrites = failPhoneFileWrites();
        console.error = (...parts: unknown[]): void => void logged.push(parts.map(String).join(' '));
        try {
          for (const [pairing, code] of [[hub.dial(null), cableCode], [dialListener(), wifiCode]] as const) {
            assert.equal(await pairing.opened, true);
            pairing.send(pairFrame(code.token));
            assert.deepEqual(await pairing.whenClosed(), { code: 1011, reason: 'Pairing could not be stored' });
            assert.deepEqual(pairing.frames, []);
          }
        } finally {
          console.error = consoleError;
          restoreWrites();
        }

        // Each failure left one line, and no line names a code.
        assert.equal(logged.filter((line) => line.includes('Pairing could not be stored')).length, 2);
        for (const line of logged) {
          assert.equal(line.includes(cableCode.token) || line.includes(wifiCode.token), false);
        }
        // Nothing was stored, and neither code was spent: the write that takes a code out is the one that failed.
        assert.deepEqual(storedDevices(), []);
        assert.deepEqual(
          storedCodes().map((entry) => entry.token).sort(),
          [cableCode.token, wifiCode.token].sort(),
        );
        assert.deepEqual(hub.phones(), []);

        // The process is still serving: both codes pair once the file can be written.
        for (const [pairing, code] of [[hub.dial(null), cableCode], [dialListener(), wifiCode]] as const) {
          assert.equal(await pairing.opened, true);
          pairing.send(pairFrame(code.token));
          await pairing.take((frame) => frame.type === 'device:paired');
        }
        assert.equal(storedDevices().length, 2);
        assert.equal(hub.phones().length, 2);
      } finally {
        console.error = consoleError;
        await listener.close();
      }
    });
  });
});

describe('phone frames, liveness, and the pin', { concurrency: false }, () => {
  test('the phone\'s own ping is answered with mcp:pong and counted as a heartbeat', async () => {
    const record = device();
    seed([record]);
    await withHub(async (hub) => {
      const phone = await hub.attach(record);
      const slot = slotOf(hub.bridge, hub.phones()[0].key);
      assert.equal(slot.heartbeatCount, 0);

      const sentAt = Date.now();
      phone.send({ id: `ping-${sentAt}`, type: 'mcp:ping', payload: { ts: sentAt } });
      const pong = await phone.take((frame) => frame.type === 'mcp:pong');
      assert.deepEqual(Object.keys(pong).sort(), ['ts', 'type']);
      assert.equal(typeof pong.ts, 'number');
      assert.ok((pong.ts as number) >= sentAt);
      assert.equal(slot.heartbeatCount, 1);
      assert.equal(slot.lastHeartbeatAt, pong.ts);

      // Only the envelope is the phone's heartbeat. The extension's form and
      // an envelope that is missing a part are dropped like any other frame.
      const notTheEnvelope: Frame[] = [
        { type: 'mcp:ping', ts: Date.now() },
        { type: 'mcp:ping', ts: Date.now(), nonce: '0123456789abcdef' },
        { id: 7, type: 'mcp:ping', payload: { ts: Date.now() } },
        { id: 'ping-1', type: 'mcp:ping' },
        { id: 'ping-2', type: 'mcp:ping', payload: null },
        { id: 'ping-3', type: 'mcp:ping', payload: [] },
        { id: 'ping-4', type: 'mcp:ping', payload: 'ts' },
      ];
      for (const frame of notTheEnvelope) phone.send(frame);
      await phone.settle();
      assert.equal(phone.frames.filter((frame) => frame.type === 'mcp:pong').length, 1);
      assert.equal(phone.frames.length, 1);
      assert.equal(slot.heartbeatCount, 1);
      assert.equal(phone.socket.readyState, WebSocket.OPEN);

      phone.send(pingFrame());
      await phone.take((frame) => frame.type === 'mcp:pong');
      assert.equal(slot.heartbeatCount, 2);
    });
  });

  test('a phone that keeps pinging outlives the heartbeat timeout, and one that stops is reaped', async () => {
    const HEARTBEAT_TIMEOUT_MS = 600;
    const keeps = device();
    const stops = device();
    const quiet = device();
    seed([keeps, stops, quiet]);
    await withHub(async (hub) => {
      const pinging = await hub.attach(keeps);
      const stopped = await hub.attach(stops);
      // Never pings at all: only the transport tier governs it, as it does an
      // extension build that sends no heartbeat.
      const silent = await hub.attach(quiet);

      const startedAt = Date.now();
      pinging.send(pingFrame());
      stopped.send(pingFrame());
      const timer = setInterval(() => {
        if (pinging.socket.readyState === WebSocket.OPEN) pinging.send(pingFrame());
      }, 100);
      try {
        // The one that pinged once and stopped is terminated, which shows the
        // phone's ping arms the application tier.
        const reaped = await stopped.whenClosed(5_000);
        assert.equal(reaped.code, 1006);
        assert.ok(Date.now() - startedAt >= HEARTBEAT_TIMEOUT_MS);
        while (Date.now() - startedAt < HEARTBEAT_TIMEOUT_MS * 3) await delay(50);
      } finally {
        clearInterval(timer);
      }

      const attached = hub.phones().map((entry) => entry.installInstanceId);
      assert.deepEqual(attached, [keeps.deviceId, quiet.deviceId]);
      assert.equal(pinging.socket.readyState, WebSocket.OPEN);
      assert.equal(silent.socket.readyState, WebSocket.OPEN);
    }, { extensionPingIntervalMs: 250, extensionHeartbeatTimeoutMs: HEARTBEAT_TIMEOUT_MS });
  });

  test('the phone\'s envelope ping from an extension socket gets no mcp:pong', async () => {
    seed();
    await withHub(async (hub) => {
      const extension = await hub.attachExtension(ORIGIN_A, INSTALL_A);
      const slot = slotOf(hub.bridge, hub.browsers()[0].key);

      extension.send(pingFrame());
      await extension.settle();
      assert.equal(extension.frames.some((frame) => frame.type === 'mcp:pong'), false);
      assert.equal(slot.heartbeatCount, 0);

      // Its own strict form is answered as it always was.
      extension.send({ type: 'mcp:ping', ts: Date.now() });
      const pong = await extension.take((frame) => frame.type === 'mcp:pong');
      assert.deepEqual(Object.keys(pong).sort(), ['ts', 'type']);
      assert.equal(slot.heartbeatCount, 1);
    });
  });

  test('an ext: frame from a phone is dropped: no answer, no close, no change', async () => {
    const record = device();
    const { sessionSecret } = seed([record]);
    await withHub(async (hub) => {
      // Offered the extension subprotocol and the pairing code as well, which
      // is everything an extension proves itself with. It is still a phone.
      const phone = hub.dial(record.deviceId, [FSB_EXT_PROTOCOL, `fsb-auth.${sessionSecret}`]);
      assert.equal(await phone.opened, true);
      phone.send(authFrame(record));
      await phone.settle();
      const before = hub.bridge.browserRoster;
      assert.equal(before?.length, 1);
      assert.equal(before?.[0].kind, 'android');

      phone.send({ id: 'ext-1', type: 'ext:request', method: 'bridge.auth-status', payload: {} });
      phone.send({ id: 'ext-2', type: 'ext:request', method: 'agent.spawn', payload: { prompt: 'x' } });
      phone.send({ id: 'ext-3', type: 'ext:event', event: 'anything', payload: {} });
      phone.send({ id: 'ext-4', type: 'ext:response', payload: {} });
      phone.socket.send('not json');
      phone.socket.send('null');
      phone.send({ id: 'x', type: 'relay:hello', instanceId: 'not-a-relay' });
      phone.send({ id: 'y', type: 'agent:register', payload: {} });
      await phone.settle();

      assert.deepEqual(phone.frames, []);
      assert.equal(phone.socket.readyState, WebSocket.OPEN);
      assert.deepEqual(hub.bridge.browserRoster, before);
      assert.equal(hub.bridge.topology.relayCount, 0);
      // The pairing was not bound to a phone, and the phone was never its holder.
      assert.equal(readBridgeAuthState()?.allowedExtensionOrigin, null);
    });
  });

  test('mcp:extension-state and mcp:browser-state from a phone change nothing about it', async () => {
    const record = device();
    seed([record]);
    await withHub(async (hub) => {
      const phone = await hub.attach(record);
      const [before] = hub.phones();
      assert.equal(before.windows, null);
      assert.equal(before.focusedAt, null);
      const slot = slotOf(hub.bridge, before.key);

      phone.send({ ...stateFrame(EXTENSION_A, INSTALL_A), normalWindowCount: 5, focusedAt: Date.now() });
      phone.send({ type: 'mcp:browser-state', focusedAt: Date.now() });
      await phone.settle();

      // Not only hidden from the roster: the frames never reached the slot.
      assert.equal(slot.attachment, null);
      assert.equal(slot.focusedAt, null);
      const [after] = hub.phones();
      assert.deepEqual(after, before);
      assert.equal(after.windows, null);
      assert.equal(after.focusedAt, null);
      assert.equal(after.extensionId, null);
      assert.equal(after.installInstanceId, record.deviceId);
      assert.deepEqual(phone.frames, []);
      assert.equal(hub.bridge.topology.extensionAttachment, null);
    });
  });

  test('a phone\'s mcp:result for a call that was asked of a browser does not settle it', async () => {
    const record = device();
    seed([record]);
    await withHub(async (hub) => {
      const extension = await hub.attachExtension(ORIGIN_A, INSTALL_A);
      const phone = await hub.attach(record);

      let settled = false;
      const call = hub.bridge.sendAndWait({ type: 'mcp:get-tabs', payload: {} }, { timeout: 2_000 }).finally(() => {
        settled = true;
      });
      call.catch(() => {});
      // A call that names no browser goes to the browser, not the phone.
      const frame = await extension.take((candidate) => candidate.type === 'mcp:get-tabs');

      phone.send({ id: frame.id, type: 'mcp:result', payload: { success: true, from: 'phone' } });
      phone.send({ id: frame.id, type: 'mcp:error', payload: { success: false, from: 'phone' } });
      await phone.settle();
      assert.equal(settled, false);
      assert.equal(phone.frames.some((candidate) => candidate.type === 'mcp:get-tabs'), false);

      extension.send({ id: frame.id, type: 'mcp:result', payload: { success: true, from: 'extension' } });
      assert.deepEqual(await call, { success: true, from: 'extension' });
    });
  });

  test('only the phone that was asked can answer, with progress and then a result', async () => {
    const one = device();
    const two = device();
    seed([one, two]);
    await withHub(async (hub) => {
      const asked = await hub.attach(one);
      const other = await hub.attach(two);
      const askedKey = hub.phones().find((entry) => entry.installInstanceId === one.deviceId)?.key as string;

      const progress: Frame[] = [];
      let settled = false;
      const call = hub.bridge.sendAndWait(
        { type: 'mcp:get-tabs', payload: {}, browser: askedKey },
        { timeout: 2_000, onProgress: (frame) => progress.push(frame.payload) },
      ).finally(() => {
        settled = true;
      });
      call.catch(() => {});
      const frame = await asked.take((candidate) => candidate.type === 'mcp:get-tabs');

      other.send({ id: frame.id, type: 'mcp:progress', payload: { from: 'other' } });
      other.send({ id: frame.id, type: 'mcp:result', payload: { success: true, from: 'other' } });
      await other.settle();
      assert.equal(settled, false);
      assert.deepEqual(progress, []);
      assert.equal(other.frames.some((candidate) => candidate.type === 'mcp:get-tabs'), false);

      asked.send({ id: frame.id, type: 'mcp:progress', payload: { from: 'asked', progress: 50 } });
      asked.send({ id: frame.id, type: 'mcp:result', payload: { success: true, from: 'asked' } });
      assert.deepEqual(await call, { success: true, from: 'asked' });
      assert.deepEqual(progress, [{ from: 'asked', progress: 50 }]);

      // An error frame from the phone that was asked ends the call too.
      const failing = hub.bridge.sendAndWait(
        { type: 'mcp:get-tabs', payload: {}, browser: askedKey },
        { timeout: 2_000 },
      );
      failing.catch(() => {});
      const second = await asked.take((candidate) => candidate.type === 'mcp:get-tabs');
      asked.send({ id: second.id, type: 'mcp:error', payload: { success: false, errorCode: 'not-ready' } });
      assert.deepEqual(await failing, { success: false, errorCode: 'not-ready' });
    });
  });

  test('with only a phone attached the hub refuses a call that names no browser and sends nothing', async () => {
    const record = device();
    seed([record]);
    await withHub(async (hub) => {
      const phone = await hub.attach(record);
      const [entry] = hub.phones();

      await assert.rejects(
        hub.bridge.sendAndWait({ type: 'mcp:get-tabs', payload: {} }, { timeout: 2_000 }),
        (error: unknown) => {
          const refused = error as BrowserNotConnectedError;
          assert.equal(refused.code, 'BROWSER_NOT_CONNECTED');
          assert.equal(refused.browser, null);
          assert.deepEqual(refused.connectedBrowsers, [entry.key]);
          return true;
        },
      );
      await phone.settle();
      assert.deepEqual(phone.frames, []);
      assert.equal(hub.bridge.isIdle(), true);
    });
  });

  test('a pinned extension attaching does not close a phone', async () => {
    const record = device();
    const { sessionSecret } = seed([record]);
    await withHub(async (hub) => {
      const phone = await hub.attach(record);
      const [before] = hub.phones();

      const paired = await hub.attachExtension(ORIGIN_A, INSTALL_A, sessionSecret);
      await phone.settle();

      // The extension is now the pinned one, and the phone is where it was.
      assert.equal(readBridgeAuthState()?.allowedExtensionOrigin, ORIGIN_A);
      assert.equal(hub.browsers().length, 1);
      assert.equal(hub.browsers()[0].authorized, true);
      assert.deepEqual(hub.phones(), [before]);
      assert.equal(phone.socket.readyState, WebSocket.OPEN);
      assert.equal(paired.socket.readyState, WebSocket.OPEN);
      assert.deepEqual(phone.frames, []);
      assert.deepEqual(hub.bridge.refusedBrowsers, []);
    });
  });

  test('with a pinned extension attached a phone attaches and a new one pairs, and the extension stays', async () => {
    const record = device();
    const { sessionSecret } = seed([record]);
    await withHub(async (hub) => {
      const paired = await hub.attachExtension(ORIGIN_A, INSTALL_A, sessionSecret);
      assert.equal(readBridgeAuthState()?.allowedExtensionOrigin, ORIGIN_A);
      const [chrome] = hub.browsers();

      const phone = await hub.attach(record);
      const issued = issuePairingToken({ now: Date.now(), dial: `ws://127.0.0.1:${hub.port}` });
      const pairing = hub.dial(null);
      assert.equal(await pairing.opened, true);
      pairing.send(pairFrame(issued.token));
      await pairing.take((frame) => frame.type === 'device:paired');
      await paired.settle();

      assert.equal(hub.phones().length, 2);
      assert.deepEqual(hub.browsers(), [chrome]);
      assert.equal(paired.socket.readyState, WebSocket.OPEN);
      assert.equal(phone.socket.readyState, WebSocket.OPEN);
      assert.equal(readBridgeAuthState()?.allowedExtensionOrigin, ORIGIN_A);
      assert.deepEqual(hub.bridge.refusedBrowsers, []);
      // A call that names no browser still goes to the extension.
      const call = hub.bridge.sendAndWait({ type: 'mcp:get-tabs', payload: {} }, { timeout: 2_000 });
      call.catch(() => {});
      const frame = await paired.take((candidate) => candidate.type === 'mcp:get-tabs');
      paired.send({ id: frame.id, type: 'mcp:result', payload: { success: true } });
      assert.deepEqual(await call, { success: true });
    });
  });

  test('an extension outside the pin is closed exactly as on a hub with no phone', async () => {
    interface Outcome {
      outsiderClose: { code: number; reason: string };
      refused: Array<{ kind: string; reason: string; extensionId: unknown }>;
      browsers: Array<{ kind: string; extensionId: string | null; authorized: boolean }>;
      lateUpgradeOpened: boolean;
      lastDisconnectReason: string | null;
    }
    const run = async (withPhone: boolean): Promise<Outcome> => {
      const record = device();
      const { sessionSecret } = seed([record]);
      let outcome: Outcome | null = null;
      await withHub(async (hub) => {
        const phone = withPhone ? await hub.attach(record) : null;
        // Attached before anything is pinned, without the pairing code.
        const outsider = await hub.attachExtension(ORIGIN_B, INSTALL_B);
        // The paired one. Attaching it pins the bridge to its origin.
        await hub.attachExtension(ORIGIN_A, INSTALL_A, sessionSecret);
        const outsiderClose = await outsider.whenClosed();

        // From now on the upgrade gate turns that origin away.
        const late = hub.dialExtension(ORIGIN_B);
        const lateUpgradeOpened = await late.opened;

        if (phone) {
          await phone.settle();
          assert.equal(hub.phones().length, 1);
          assert.equal(hub.phones()[0].installInstanceId, record.deviceId);
          assert.equal(phone.socket.readyState, WebSocket.OPEN);
          assert.deepEqual(phone.frames, []);
        } else {
          assert.equal(hub.phones().length, 0);
        }
        outcome = {
          outsiderClose,
          refused: hub.bridge.refusedBrowsers.map(({ kind, reason, extensionId }) => ({ kind, reason, extensionId })),
          browsers: hub.browsers().map(({ kind, extensionId, authorized }) => ({ kind, extensionId, authorized })),
          lateUpgradeOpened,
          lastDisconnectReason: hub.bridge.topology.lastDisconnectReason,
        };
      });
      assert.ok(outcome);
      return outcome;
    };

    const stock = await run(false);
    assert.deepEqual(stock, {
      outsiderClose: { code: 1008, reason: 'Bridge pairing is bound to another browser' },
      refused: [{ kind: 'chrome', reason: 'extension_origin_pin_mismatch', extensionId: EXTENSION_B }],
      browsers: [{ kind: 'chrome', extensionId: EXTENSION_A, authorized: true }],
      lateUpgradeOpened: false,
      lastDisconnectReason: 'extension_origin_pin_mismatch',
    });
    assert.deepEqual(await run(true), stock);
  });

  test('with only a phone attached an extension attaches as on an empty hub', async () => {
    const record = device();
    seed([record]);
    await withHub(async (hub) => {
      const phone = await hub.attach(record);

      // No pairing code: on a hub that held another extension this would be
      // refused as another_extension_attached. A phone is not one.
      const extension = await hub.attachExtension(ORIGIN_A, INSTALL_A);
      assert.deepEqual(hub.bridge.refusedBrowsers, []);
      assert.equal(hub.browsers().length, 1);
      assert.equal(hub.browsers()[0].extensionId, EXTENSION_A);
      assert.equal(hub.phones().length, 1);
      assert.equal(extension.socket.readyState, WebSocket.OPEN);
      assert.equal(phone.socket.readyState, WebSocket.OPEN);

      // The rule itself is as it was: a second extension id is still turned away.
      const second = hub.dialExtension(ORIGIN_B);
      assert.equal(await second.opened, true);
      second.send(stateFrame(EXTENSION_B, INSTALL_B));
      assert.deepEqual(await second.whenClosed(), { code: 1008, reason: 'Another extension is attached' });
      assert.deepEqual(
        hub.bridge.refusedBrowsers.map(({ kind, reason, extensionId }) => ({ kind, reason, extensionId })),
        [{ kind: 'chrome', reason: 'another_extension_attached', extensionId: EXTENSION_B }],
      );
      assert.equal(hub.browsers().length, 1);
      assert.equal(hub.phones().length, 1);
      assert.equal(phone.socket.readyState, WebSocket.OPEN);
    });
  });
});

describe('sends to a phone', { concurrency: false }, () => {
  const CREDENTIAL_ID = '0f8fad5b-d9cb-469f-a165-70867728950e';

  function keyOf(hub: Hub, record: DeviceRecord): string {
    const entry = hub.phones().find((candidate) => candidate.installInstanceId === record.deviceId);
    assert.ok(entry, 'the phone is in the roster');
    return entry.key;
  }

  function assertNotConnected(error: unknown, key: string): true {
    const refused = error as BrowserNotConnectedError;
    assert.equal(refused.message, 'browser_not_connected');
    assert.equal(refused.code, 'BROWSER_NOT_CONNECTED');
    assert.equal(refused.browser, key);
    // The phone that is being closed is not offered as a browser to use instead.
    assert.deepEqual(refused.connectedBrowsers, []);
    return true;
  }

  test('a frame sent to a phone arrives with the server\'s device stamp and no browser field', async () => {
    const record = device();
    seedForSends([record]);
    await withHub(async (hub) => {
      const phone = await hub.attach(record);
      const key = keyOf(hub, record);

      const call = hub.bridge.sendAndWait(
        { type: 'mcp:get-tabs', payload: { windowId: 3 }, browser: key },
        { timeout: 2_000 },
      );
      call.catch(() => {});
      const frame = await phone.take((candidate) => candidate.type === 'mcp:get-tabs');
      assert.deepEqual(Object.keys(frame).sort(), ['device', 'id', 'payload', 'type']);
      assert.equal(frame.device, record.deviceId);
      assert.equal(Object.prototype.hasOwnProperty.call(frame, 'browser'), false);
      assert.deepEqual(frame.payload, { windowId: 3 });

      phone.send({ id: frame.id, type: 'mcp:result', payload: { success: true, tabs: [] } });
      assert.deepEqual(await call, { success: true, tabs: [] });
      assert.equal(hub.bridge.isIdle(), true);
    });
  });

  test('a device the caller supplied, at the top level or in the payload, does not arrive', async () => {
    const record = device();
    const other = device();
    seedForSends([record, other]);
    await withHub(async (hub) => {
      const phone = await hub.attach(record);
      const bystander = await hub.attach(other);
      const key = keyOf(hub, record);

      const call = hub.bridge.sendAndWait(
        {
          type: 'mcp:get-tabs',
          payload: { device: other.deviceId, windowId: 3 },
          device: other.deviceId,
          browser: key,
        },
        { timeout: 2_000 },
      );
      call.catch(() => {});
      const frame = await phone.take((candidate) => candidate.type === 'mcp:get-tabs');
      assert.equal(frame.device, record.deviceId);
      assert.deepEqual(frame.payload, { windowId: 3 });
      assert.equal(JSON.stringify(frame).includes(other.deviceId), false);

      // The device a caller names steers nothing: the other phone is sent nothing.
      await bystander.settle();
      assert.deepEqual(bystander.frames, []);

      phone.send({ id: frame.id, type: 'mcp:result', payload: { success: true } });
      assert.deepEqual(await call, { success: true });
    });
  });

  test('once its binding is removed the next send closes the phone with 1008 and fails as BROWSER_NOT_CONNECTED', async () => {
    const record = device();
    seedForSends([record]);
    await withHub(async (hub) => {
      const phone = await hub.attach(record);
      const key = keyOf(hub, record);

      // A call the phone is still holding when its pairing ends.
      const held = hub.bridge.sendAndWait({ type: 'mcp:get-tabs', payload: {}, browser: key }, { timeout: 5_000 });
      held.catch(() => {});
      await phone.take((candidate) => candidate.type === 'mcp:get-tabs');
      const before = phone.frames.length;

      removeBinding(record.deviceId);
      await assert.rejects(
        hub.bridge.sendAndWait({ type: 'mcp:get-dom', payload: {}, browser: key }, { timeout: 2_000 }),
        (error: unknown) => assertNotConnected(error, key),
      );
      // Asked again before the socket has finished closing: still refused, still nothing sent.
      await assert.rejects(
        hub.bridge.sendAndWait({ type: 'mcp:get-dom', payload: {}, browser: key }, { timeout: 2_000 }),
        (error: unknown) => assertNotConnected(error, key),
      );

      assert.deepEqual(await phone.whenClosed(), { code: 1008, reason: 'Pairing ended' });
      assert.equal(phone.frames.length, before, 'nothing was sent after the binding was removed');
      assert.equal(await until(() => hub.phones().length === 0), true);
      assert.equal(hub.bridge.isConnectedTo(key), false);
      assert.equal(hub.bridge.topology.lastDisconnectReason, 'device_binding_ended');

      // What the phone was holding fails as any browser's calls do when it goes away.
      await assert.rejects(held, (error: unknown) => {
        assert.equal((error as Error).message, 'Extension disconnected');
        assert.equal(bridgeDisconnectReason(error), 'device_binding_ended');
        return true;
      });
      assert.equal(hub.bridge.isIdle(), true);
    });
  });

  test('a pairing file that cannot be read refuses that one send, sends the phone nothing, and keeps it attached', async () => {
    const record = device();
    seedForSends([record]);
    await withHub(async (hub) => {
      const phone = await hub.attach(record);
      const key = keyOf(hub, record);
      const path = phoneFilePath();
      const stored = fs.readFileSync(path, 'utf8');
      const unreadable = {
        success: false,
        error: 'The phone pairing file ~/.fsb/phone-auth.json could not be read, so nothing was sent to the phone. It is still attached; try the call again.',
        errorCode: 'PHONE_PAIRING_UNREADABLE',
        code: 'PHONE_PAIRING_UNREADABLE',
      };

      // A file another build left, a hand edit half done, and a file that
      // cannot be opened: none of them says the binding was removed.
      for (const [what, makeUnreadable] of [
        ['text that is not JSON', () => fs.writeFileSync(path, '{"version":1,', 'utf8')],
        ['a file with one more field', () => fs.writeFileSync(path, stored.replace(/}\s*$/, ',"names":{}}'), 'utf8')],
        ['a file that cannot be opened', () => fs.chmodSync(path, 0o000)],
      ] as Array<[string, () => void]>) {
        makeUnreadable();
        let answer: unknown;
        try {
          answer = await hub.bridge.sendAndWait(
            { type: 'mcp:get-tabs', payload: {}, browser: key },
            { timeout: 2_000 },
          );
        } finally {
          fs.chmodSync(path, 0o600);
          fs.writeFileSync(path, stored, 'utf8');
        }
        assert.deepEqual(answer, unreadable, what);
        for (const needle of [record.deviceId, record.secret]) {
          assert.equal(JSON.stringify(answer).includes(needle), false, what);
        }
        await delay(50);
        assert.deepEqual(phone.frames, [], what);
        assert.equal(phone.socket.readyState, WebSocket.OPEN, what);
        assert.equal(hub.bridge.isConnectedTo(key), true, what);
      }

      // The file reads again, and the next send goes to the phone.
      const call = hub.bridge.sendAndWait({ type: 'mcp:get-tabs', payload: {}, browser: key }, { timeout: 2_000 });
      const frame = await phone.take((candidate) => candidate.type === 'mcp:get-tabs');
      phone.send({ id: frame.id, type: 'mcp:result', payload: { success: true } });
      assert.deepEqual(await call, { success: true });
      assert.notEqual(hub.bridge.topology.lastDisconnectReason, 'device_binding_ended');
    });
  });

  test('once its binding has expired the next send closes the phone with 1008 and fails as BROWSER_NOT_CONNECTED', async () => {
    const record = device();
    seedForSends([record]);
    await withHub(async (hub) => {
      const phone = await hub.attach(record);
      const key = keyOf(hub, record);

      expireBinding(record.deviceId);
      await assert.rejects(
        hub.bridge.sendAndWait({ type: 'mcp:get-tabs', payload: {}, browser: key }, { timeout: 2_000 }),
        (error: unknown) => assertNotConnected(error, key),
      );
      assert.deepEqual(await phone.whenClosed(), { code: 1008, reason: 'Pairing ended' });
      assert.deepEqual(phone.frames, []);
      assert.equal(await until(() => hub.phones().length === 0), true);
      assert.equal(hub.bridge.isIdle(), true);

      // The secret no longer authenticates either: the phone has to pair again.
      const again = hub.dial(record.deviceId);
      assert.equal(await again.opened, true);
      again.send(authFrame(record));
      assert.equal((await again.whenClosed()).code, 1008);
      assert.deepEqual(hub.phones(), []);
    });
  });

  test('agent:register addressed to a phone is answered by the bridge and the phone is sent nothing', async () => {
    const record = device();
    seedForSends([record]);
    await withHub(async (hub) => {
      const phone = await hub.attach(record);
      const key = keyOf(hub, record);

      const answer = await hub.bridge.sendAndWait(
        { type: 'agent:register', payload: { clientInfo: { name: 'test' } }, browser: key },
        { timeout: 10_000 },
      );
      // Nothing is left waiting: no pending entry, no timer, no route.
      assert.equal(hub.bridge.isIdle(), true);

      const agentId = answer.agentId as string;
      assert.match(agentId, /^[0-9a-f]{32}$/);
      assert.deepEqual(answer, { success: true, agentId, agentIdShort: agentId.slice(0, 8) });
      assert.deepEqual(claimedAgentIds(), [agentId]);

      await phone.settle();
      assert.deepEqual(phone.frames, []);
    });
  });

  test('a registration that names its agent is answered with that same id', async () => {
    const record = device();
    seedForSends([record]);
    await withHub(async (hub) => {
      const phone = await hub.attach(record);
      const key = keyOf(hub, record);
      const agentId = mintAgentId();

      const answer = await hub.bridge.sendAndWait(
        { type: 'agent:register', payload: { agentId }, browser: key },
        { timeout: 10_000 },
      );
      assert.deepEqual(answer, { success: true, agentId, agentIdShort: agentId.slice(0, 8) });
      assert.deepEqual(claimedAgentIds(), [agentId]);

      // An id that is not a usable string is not taken: one is minted instead.
      for (const unusable of ['', 42, null, { id: 'x' }]) {
        const minted = await hub.bridge.sendAndWait(
          { type: 'agent:register', payload: { agentId: unusable }, browser: key },
          { timeout: 10_000 },
        );
        assert.match(minted.agentId as string, /^[0-9a-f]{32}$/);
      }
      await phone.settle();
      assert.deepEqual(phone.frames, []);
    });
  });

  test('a registered agent\'s frames arrive with the hub\'s label for its client at the top level', async () => {
    const record = device();
    seedForSends([record]);
    await withHub(async (hub) => {
      const phone = await hub.attach(record);
      const key = keyOf(hub, record);
      const agentId = mintAgentId();

      await hub.bridge.sendAndWait(
        { type: 'agent:register', payload: { agentId, clientInfo: { name: 'claude-code', version: '2.1.0' } }, browser: key },
        { timeout: 10_000 },
      );
      const call = hub.bridge.sendAndWait(
        { type: 'mcp:get-tabs', payload: { agentId, windowId: 3 }, browser: key },
        { timeout: 2_000 },
      );
      call.catch(() => {});
      const frame = await phone.take((candidate) => candidate.type === 'mcp:get-tabs');
      assert.equal(frame.client, 'Claude');
      assert.equal(frame.device, record.deviceId);
      // Only the label goes to the phone: never the client's own name or version.
      assert.equal(JSON.stringify(frame).includes('claude-code'), false);
      assert.equal(JSON.stringify(frame).includes('2.1.0'), false);

      phone.send({ id: frame.id, type: 'mcp:result', payload: { success: true, tabs: [] } });
      assert.deepEqual(await call, { success: true, tabs: [] });
    });
  });

  test('an agent that registers again without a client FSB knows keeps its label, and a known one replaces it', async () => {
    const record = device();
    seedForSends([record]);
    await withHub(async (hub) => {
      const phone = await hub.attach(record);
      const key = keyOf(hub, record);
      const agentId = mintAgentId();
      const register = (payload: Record<string, unknown>) =>
        hub.bridge.sendAndWait({ type: 'agent:register', payload, browser: key }, { timeout: 10_000 });
      const clientOfNextCall = async (windowId: number) => {
        const call = hub.bridge.sendAndWait(
          { type: 'mcp:get-tabs', payload: { agentId, windowId }, browser: key },
          { timeout: 2_000 },
        );
        call.catch(() => {});
        const frame = await phone.take((candidate) => candidate.type === 'mcp:get-tabs' && (candidate.payload as { windowId?: number }).windowId === windowId);
        phone.send({ id: frame.id, type: 'mcp:result', payload: { success: true, tabs: [] } });
        await call;
        return Object.prototype.hasOwnProperty.call(frame, 'client') ? frame.client : undefined;
      };

      await register({ agentId, clientInfo: { name: 'claude-code', version: '2.1.0' } });
      assert.equal(await clientOfNextCall(1), 'Claude');

      // Again with no clientInfo, as before the client's own info is known, and with a name FSB does not map.
      await register({ agentId });
      assert.equal(await clientOfNextCall(2), 'Claude');
      await register({ agentId, clientInfo: { name: 'test' } });
      assert.equal(await clientOfNextCall(3), 'Claude');
      await register({ agentId, clientInfo: { version: '2.1.1' } });
      assert.equal(await clientOfNextCall(4), 'Claude');

      // A registration that names another client FSB knows replaces the label.
      await register({ agentId, clientInfo: { name: 'codex-cli' } });
      assert.equal(await clientOfNextCall(5), 'Codex');

      // A first registration with no clientInfo still carries no label.
      const other = mintAgentId();
      await hub.bridge.sendAndWait({ type: 'agent:register', payload: { agentId: other }, browser: key }, { timeout: 10_000 });
      const bare = hub.bridge.sendAndWait(
        { type: 'mcp:get-tabs', payload: { agentId: other, windowId: 6 }, browser: key },
        { timeout: 2_000 },
      );
      bare.catch(() => {});
      const frame = await phone.take((candidate) => candidate.type === 'mcp:get-tabs' && (candidate.payload as { windowId?: number }).windowId === 6);
      assert.equal(Object.prototype.hasOwnProperty.call(frame, 'client'), false);
      phone.send({ id: frame.id, type: 'mcp:result', payload: { success: true, tabs: [] } });
      await bare;
    });
  });

  test('a frame from no agent, or from an agent with no known client, arrives with no client, whatever the caller put there', async () => {
    const record = device();
    seedForSends([record]);
    await withHub(async (hub) => {
      const phone = await hub.attach(record);
      const key = keyOf(hub, record);

      // No agent id: a diagnostics probe, for one.
      const bare = hub.bridge.sendAndWait(
        { type: 'mcp:get-tabs', payload: { windowId: 3 }, browser: key },
        { timeout: 2_000 },
      );
      bare.catch(() => {});
      const first = await phone.take((candidate) => candidate.type === 'mcp:get-tabs');
      assert.equal(Object.prototype.hasOwnProperty.call(first, 'client'), false);
      phone.send({ id: first.id, type: 'mcp:result', payload: { success: true, tabs: [] } });
      await bare;

      // An agent registered as 'test', whose frame names another client at the top level.
      const agentId = mintAgentId();
      await hub.bridge.sendAndWait(
        { type: 'agent:register', payload: { agentId, clientInfo: { name: 'test' } }, browser: key },
        { timeout: 10_000 },
      );
      const named = hub.bridge.sendAndWait(
        { type: 'mcp:get-tabs', payload: { agentId, windowId: 4 }, browser: key, client: 'Codex' },
        { timeout: 2_000 },
      );
      named.catch(() => {});
      const second = await phone.take((candidate) => candidate.type === 'mcp:get-tabs');
      assert.equal(Object.prototype.hasOwnProperty.call(second, 'client'), false);
      phone.send({ id: second.id, type: 'mcp:result', payload: { success: true, tabs: [] } });
      await named;
    });
  });

  test('with a cap of one a second agent is refused with AGENT_CAP_REACHED and the phone is still sent nothing', async () => {
    const record = device();
    seedForSends([record], 1);
    try {
      await withHub(async (hub) => {
        const phone = await hub.attach(record);
        const key = keyOf(hub, record);
        const first = mintAgentId();

        const answer = await hub.bridge.sendAndWait(
          { type: 'agent:register', payload: { agentId: first }, browser: key },
          { timeout: 10_000 },
        );
        assert.equal(answer.success, true);

        await assert.rejects(
          hub.bridge.sendAndWait(
            { type: 'agent:register', payload: { agentId: mintAgentId() }, browser: key },
            { timeout: 10_000 },
          ),
          (error: unknown) => {
            const refused = error as Error & { errorCode?: string; cap?: number; active?: number };
            assert.equal(refused.message, 'AGENT_CAP_REACHED');
            assert.equal(refused.errorCode, 'AGENT_CAP_REACHED');
            assert.equal(refused.cap, 1);
            assert.equal(refused.active, 1);
            return true;
          },
        );
        // A registration that mints its own id is one more agent, and is refused the same way.
        await assert.rejects(
          hub.bridge.sendAndWait({ type: 'agent:register', payload: {}, browser: key }, { timeout: 10_000 }),
          { message: 'AGENT_CAP_REACHED' },
        );
        assert.deepEqual(claimedAgentIds(), [first]);
        assert.equal(hub.bridge.isIdle(), true);

        // The agent that holds the place may register again.
        const repeat = await hub.bridge.sendAndWait(
          { type: 'agent:register', payload: { agentId: first }, browser: key },
          { timeout: 10_000 },
        );
        assert.equal(repeat.agentId, first);

        await phone.settle();
        assert.deepEqual(phone.frames, []);
      });
    } finally {
      setAgentCap(8);
    }
  });

  test('the same agent registering twice holds one place', async () => {
    const record = device();
    seedForSends([record]);
    await withHub(async (hub) => {
      await hub.attach(record);
      const key = keyOf(hub, record);
      const agentId = mintAgentId();

      for (let attempt = 0; attempt < 2; attempt += 1) {
        const answer = await hub.bridge.sendAndWait(
          { type: 'agent:register', payload: { agentId }, browser: key },
          { timeout: 10_000 },
        );
        assert.equal(answer.agentId, agentId);
      }
      assert.deepEqual(claimedAgentIds(), [agentId]);
    });
  });

  test('a session\'s scope for a phone registers through the bridge once', async () => {
    const record = device();
    seedForSends([record]);
    await withHub(async (hub) => {
      const phone = await hub.attach(record);
      const key = keyOf(hub, record);
      const scope = new AgentScope({ environment: {} }).forBrowser(key);

      const agentId = await scope.ensure(hub.bridge);
      assert.equal(typeof agentId, 'string');
      assert.ok(agentId.length > 0);
      assert.equal(scope.current(), agentId);
      assert.deepEqual(claimedAgentIds(), [agentId]);

      // The scope keeps its id, so asking again registers nothing more.
      assert.equal(await scope.ensure(hub.bridge), agentId);
      assert.equal(claimedAgentIds().length, 1);
      assert.equal(hub.bridge.isIdle(), true);

      await phone.settle();
      assert.deepEqual(phone.frames, []);
    });
  });

  test('a phone that answers nothing does not hold a registration up', async () => {
    const record = device();
    seedForSends([record]);
    await withHub(async (hub) => {
      // This phone never answers a frame. A registration that went to it
      // would wait out its ten seconds.
      const phone = await hub.attach(record);
      const key = keyOf(hub, record);

      const started = Date.now();
      const answer = await hub.bridge.sendAndWait(
        { type: 'agent:register', payload: {}, browser: key },
        { timeout: 10_000 },
      );
      assert.ok(Date.now() - started < 1_000, 'the registration was answered at once');
      assert.equal(answer.success, true);
      assert.equal(typeof answer.agentId, 'string');
      await phone.settle();
      assert.deepEqual(phone.frames, []);
    });
  });

  test('a registration after the binding is removed is refused and nothing stays claimed', async () => {
    const record = device();
    seedForSends([record]);
    await withHub(async (hub) => {
      const phone = await hub.attach(record);
      const key = keyOf(hub, record);

      const earlier = await hub.bridge.sendAndWait(
        { type: 'agent:register', payload: {}, browser: key },
        { timeout: 10_000 },
      );
      assert.deepEqual(claimedAgentIds(), [earlier.agentId]);

      removeBinding(record.deviceId);
      await assert.rejects(
        hub.bridge.sendAndWait(
          { type: 'agent:register', payload: { agentId: mintAgentId() }, browser: key },
          { timeout: 10_000 },
        ),
        (error: unknown) => assertNotConnected(error, key),
      );
      // The new agent was not claimed, and the one claimed earlier went with the pairing.
      assert.deepEqual(claimedAgentIds(), []);
      assert.equal((await phone.whenClosed()).code, 1008);
      assert.deepEqual(phone.frames, []);
      assert.equal(await until(() => hub.phones().length === 0), true);
    });
  });

  test('claims end with the slot: when its socket closes, and when the same device replaces it', async () => {
    const one = device();
    const two = device();
    seedForSends([one, two]);
    await withHub(async (hub) => {
      const first = await hub.attach(one);
      const second = await hub.attach(two);
      const firstKey = keyOf(hub, one);
      const secondKey = keyOf(hub, two);
      const register = (browser: string, agentId: string): Promise<Record<string, unknown>> =>
        hub.bridge.sendAndWait({ type: 'agent:register', payload: { agentId }, browser }, { timeout: 10_000 });

      const onlyFirst = mintAgentId();
      const onBoth = mintAgentId();
      await register(firstKey, onlyFirst);
      await register(firstKey, onBoth);
      await register(secondKey, onBoth);
      assert.deepEqual(claimedAgentIds().sort(), [onlyFirst, onBoth].sort());

      // The first phone goes. Its own agent's place is given back. The agent
      // that is also registered against the second phone keeps its place.
      first.socket.close();
      await first.whenClosed();
      assert.equal(await until(() => claimedAgentIds().length === 1), true);
      assert.deepEqual(claimedAgentIds(), [onBoth]);

      // The same device connecting again is a new slot with no agents of its own.
      const replacement = await hub.attach(two);
      await second.whenClosed();
      assert.equal(await until(() => claimedAgentIds().length === 0), true);
      assert.equal(hub.phones().length, 1);

      replacement.socket.close();
      await replacement.whenClosed();
      assert.deepEqual(claimedAgentIds(), []);
    });
  });

  test('a phone that comes back while its old socket is still closing gives its agents\' places back at once, and the old socket\'s close takes none of the new one\'s', async () => {
    const record = device();
    seedForSends([record], 1);
    try {
      await withHub(async (hub) => {
        const first = await hub.attach(record);
        const key = keyOf(hub, record);
        const scope = new AgentScope({ environment: {} });
        const getTabs = (): Promise<Record<string, unknown>> =>
          sendAgentScopedBridgeMessage(hub.bridge, scope, 'mcp:get-tabs', {}, { browser: key, timeout: 2_000 });
        const answer = async (phone: Peer): Promise<void> => {
          const frame = await phone.take((candidate) => candidate.type === 'mcp:get-tabs');
          phone.send({ id: frame.id, type: 'mcp:result', payload: { success: true, tabs: [] } });
        };

        const before = getTabs();
        await answer(first);
        assert.deepEqual(await before, { success: true, tabs: [] });
        const earlier = scope.forBrowser(key).current();
        assert.ok(earlier);
        assert.deepEqual(claimedAgentIds(), [earlier]);

        // The phone's network goes away and it comes back on a new socket. The
        // hub's close frame to the old one is never answered.
        const old = slotSocket(hub.bridge, key);
        const oldClosed = new Promise<void>((resolve) => old.once('close', () => resolve()));
        stopReading(first.socket);
        const replacement = await hub.attach(record);
        assert.equal(old.readyState, WebSocket.CLOSING, 'the old socket is still closing');

        // The agent's next call finds no place on the new socket, registers
        // again, and is not refused by the place it held on the old one.
        const next = getTabs();
        const outcome = await Promise.race([
          next.then(
            () => 'answered without asking the phone',
            (error: unknown) => `refused: ${(error as Error).message}`,
          ),
          answer(replacement).then(() => 'asked the phone', () => 'the phone was not asked'),
        ]);
        assert.equal(outcome, 'asked the phone');
        assert.deepEqual(await next, { success: true, tabs: [] });
        const current = scope.forBrowser(key).current();
        assert.ok(current);
        assert.notEqual(current, earlier);
        assert.deepEqual(claimedAgentIds(), [current]);

        // The old socket finishes closing. The agent keeps its place on the
        // new one and is not asked to register a third time.
        first.socket.terminate();
        await oldClosed;
        assert.deepEqual(claimedAgentIds(), [current]);
        const after = getTabs();
        await answer(replacement);
        assert.deepEqual(await after, { success: true, tabs: [] });
        assert.equal(scope.forBrowser(key).current(), current);
        assert.deepEqual(claimedAgentIds(), [current]);
      });
    } finally {
      setAgentCap(8);
    }
  });

  test('a hub that gives up its port gives back at once the places held on the phones that came in by that port, and a phone it keeps keeps its own', async () => {
    const onPort = device();
    const kept = device();
    seedForSends([onPort, kept], 2);
    const side = new WebSocketServer({ host: '127.0.0.1', port: 0 });
    await new Promise<void>((resolve) => side.once('listening', () => resolve()));
    try {
      await withHub(async (hub) => {
        const portPhone = await hub.attach(onPort);
        const portKey = keyOf(hub, onPort);
        // A phone a listener of this process handed over, which stays when the port goes.
        const accepted = new Promise<WebSocket>((resolve) => side.once('connection', (socket) => resolve(socket)));
        const client = new WebSocket(`ws://127.0.0.1:${(side.address() as { port: number }).port}`);
        hub.track(client);
        const keptPhone = new Peer(client);
        assert.equal(await keptPhone.opened, true);
        assert.equal(
          hub.bridge.attachAuthenticatedDevice(await accepted, { authenticated: true, deviceId: kept.deviceId }),
          true,
        );
        const keptKey = keyOf(hub, kept);
        const register = (browser: string, agentId: string): Promise<Record<string, unknown>> =>
          hub.bridge.sendAndWait({ type: 'agent:register', payload: { agentId }, browser }, { timeout: 10_000 });

        const onlyOnPort = mintAgentId();
        const onBoth = mintAgentId();
        await register(portKey, onlyOnPort);
        await register(portKey, onBoth);
        await register(keptKey, onBoth);
        assert.deepEqual(claimedAgentIds().sort(), [onlyOnPort, onBoth].sort());

        // The phone on the port has lost its network, so the hub's close frame
        // to it is never answered. Then the hub loses its port.
        const old = slotSocket(hub.bridge, portKey);
        const oldClosed = new Promise<void>((resolve) => old.once('close', () => resolve()));
        stopReading(portPhone.socket);
        const server = (hub.bridge as unknown as { httpServer: Server | null }).httpServer;
        assert.ok(server, 'the bridge is listening as the hub');
        server.close();
        server.emit('error', Object.assign(new Error('listener lost'), { code: 'EADDRNOTAVAIL' }));
        assert.equal(hub.bridge.currentMode, 'disconnected');
        assert.equal(old.readyState, WebSocket.CLOSING, 'the port phone\'s socket is still closing');
        assert.deepEqual(hub.phones().map((entry) => entry.key), [keptKey]);

        // Only the agent that is also on the kept phone still holds a place,
        // so a new agent there fits under the cap of two.
        assert.deepEqual(claimedAgentIds(), [onBoth]);
        const newcomer = mintAgentId();
        assert.equal((await register(keptKey, newcomer)).agentId, newcomer);
        assert.deepEqual(claimedAgentIds().sort(), [onBoth, newcomer].sort());

        // The old socket finishes closing and takes nothing from the kept phone.
        portPhone.socket.terminate();
        await oldClosed;
        assert.deepEqual(claimedAgentIds().sort(), [onBoth, newcomer].sort());
        await keptPhone.settle();
        assert.deepEqual(keptPhone.frames, []);
      });
    } finally {
      setAgentCap(8);
      await new Promise<void>((resolve) => side.close(() => resolve()));
    }
  });

  // The phone's protected session binds to one agent and reads the
  // caller from the frame. A phone-only tool's payload is narrowed to its declared arguments, which drops the
  // agentId the server added, so the hub puts the agent it checked at the frame's top level, where the phone
  // reads it first. A caller's own top-level agentId is never what the phone reads.
  test('a phone-only call reaches the phone naming, at the top level, the agent the hub checked', async () => {
    const record = device();
    seedForSends([record]);
    await withHub(async (hub) => {
      const phone = await hub.attach(record);
      const key = keyOf(hub, record);
      const agentId = mintAgentId();
      await hub.bridge.sendAndWait({ type: 'agent:register', payload: { agentId }, browser: key }, { timeout: 2_000 });

      const call = hub.bridge.sendAndWait(
        {
          type: 'mcp:search-memory',
          payload: { query: 'milk', agentId, recordingCallId: 'call-1', recordingRunId: 'run-1' },
          browser: key,
        },
        { timeout: 2_000 },
      );
      call.catch(() => {});
      const frame = await phone.take((candidate) => candidate.type === 'mcp:search-memory');
      assert.deepEqual(frame.payload, { query: 'milk' });
      assert.equal(frame.agentId, agentId);
      assert.equal(frame.device, record.deviceId);
      phone.send({ id: frame.id, type: 'mcp:result', payload: { success: true, results: [] } });
      assert.deepEqual(await call, { success: true, results: [] });

      // An action keeps its payload's own id and names the same agent at the top level.
      const action = hub.bridge.sendAndWait(
        { type: 'mcp:execute-action', payload: { tool: 'click', params: { selector: 'e5' }, agentId }, browser: key, agentId: 'forged' },
        { timeout: 2_000 },
      );
      action.catch(() => {});
      const acted = await phone.take((candidate) => candidate.type === 'mcp:execute-action');
      assert.equal(acted.agentId, agentId);
      assert.equal((acted.payload as Frame).agentId, agentId);
      phone.send({ id: acted.id, type: 'mcp:result', payload: { success: true } });
      await action;
    });
  });

  test('a frame that names no agent in its payload reaches the phone with no top-level agent, whatever the caller put there', async () => {
    const record = device();
    seedForSends([record]);
    await withHub(async (hub) => {
      const phone = await hub.attach(record);
      const key = keyOf(hub, record);

      // A resource read or a log list names no agent; a top-level one is the caller's own and is dropped.
      const call = hub.bridge.sendAndWait(
        { type: 'mcp:get-dom', payload: { maxElements: 10 }, browser: key, agentId: 'forged' },
        { timeout: 2_000 },
      );
      call.catch(() => {});
      const frame = await phone.take((candidate) => candidate.type === 'mcp:get-dom');
      assert.equal(Object.prototype.hasOwnProperty.call(frame, 'agentId'), false);
      assert.equal(JSON.stringify(frame).includes('forged'), false);
      phone.send({ id: frame.id, type: 'mcp:result', payload: { success: true } });
      assert.deepEqual(await call, { success: true });
    });
  });

  test('a vault fill reaches the phone with the tool\'s own arguments and nothing the server added', async () => {
    const record = device();
    seedForSends([record]);
    await withHub(async (hub) => {
      const phone = await hub.attach(record);
      const key = keyOf(hub, record);
      // A frame is carried only for an agent that holds a place against the phone.
      const agentId = mintAgentId();
      await hub.bridge.sendAndWait({ type: 'agent:register', payload: { agentId }, browser: key }, { timeout: 2_000 });

      const call = hub.bridge.sendAndWait(
        {
          type: 'mcp:fill-credential',
          payload: {
            credential_id: CREDENTIAL_ID,
            ref: 'e12',
            agentId,
            recordingCallId: 'call-1',
            connectionId: 'connection-1',
          },
          browser: key,
        },
        { timeout: 2_000 },
      );
      call.catch(() => {});
      const frame = await phone.take((candidate) => candidate.type === 'mcp:fill-credential');
      assert.deepEqual(frame.payload, { credential_id: CREDENTIAL_ID, ref: 'e12' });
      assert.equal(frame.device, record.deviceId);

      phone.send({ id: frame.id, type: 'mcp:result', payload: { success: true } });
      assert.deepEqual(await call, { success: true });
    });
  });

  test('an action keeps the agent it was sent for', async () => {
    const record = device();
    seedForSends([record]);
    await withHub(async (hub) => {
      const phone = await hub.attach(record);
      const key = keyOf(hub, record);
      // A frame is carried only for an agent that holds a place against the phone.
      const agentId = mintAgentId();
      await hub.bridge.sendAndWait({ type: 'agent:register', payload: { agentId }, browser: key }, { timeout: 2_000 });
      const payload = { tool: 'click', params: { selector: 'e5' }, agentId, recordingCallId: 'call-1' };

      const call = hub.bridge.sendAndWait(
        { type: 'mcp:execute-action', payload, browser: key },
        { timeout: 2_000 },
      );
      call.catch(() => {});
      const frame = await phone.take((candidate) => candidate.type === 'mcp:execute-action');
      assert.deepEqual(frame.payload, payload);
      assert.equal((frame.payload as Frame).agentId, agentId);

      phone.send({ id: frame.id, type: 'mcp:result', payload: { success: true } });
      assert.deepEqual(await call, { success: true });
    });
  });

  test('narrowing keeps a mapped tool\'s declared arguments and leaves every other payload alone', () => {
    assert.deepEqual(
      phoneWirePayload('mcp:use-payment-method', { payment_method_id: CREDENTIAL_ID, ref: 'e3', agentId: 'a' }),
      { payment_method_id: CREDENTIAL_ID, ref: 'e3' },
    );
    assert.deepEqual(phoneWirePayload('mcp:list-credentials', { agentId: 'a', ownershipToken: 't' }), {});
    // A key that only an object's prototype has is not a declared argument.
    assert.deepEqual(
      phoneWirePayload('mcp:fill-credential', { ref: 'e1', constructor: 'x', toString: 'y' }),
      { ref: 'e1' },
    );

    const untouched = { tool: 'click', agentId: 'a' };
    assert.equal(phoneWirePayload('mcp:execute-action', untouched), untouched);
    assert.equal(phoneWirePayload('agent:register', untouched), untouched);
    assert.equal(phoneWirePayload(undefined, untouched), untouched);
    for (const notAnObject of [null, undefined, 'text', 7, ['ref']]) {
      assert.equal(phoneWirePayload('mcp:fill-credential', notAnObject), notAnObject);
    }

    // The list of tools is the only thing that decides: two tools served by
    // one message type keep the arguments of both.
    const tools: PhoneTool[] = [
      { name: 'one', type: 'mcp:get-tabs', description: '', readOnly: true, inputSchema: { type: 'object', properties: { a: { type: 'string' } }, required: [] } },
      { name: 'two', type: 'mcp:get-tabs', description: '', readOnly: true, inputSchema: { type: 'object', properties: { b: { type: 'string' } }, required: [] } },
    ];
    assert.deepEqual(phoneWirePayload('mcp:get-tabs', { a: 1, b: 2, c: 3 }, tools), { a: 1, b: 2 });
    assert.deepEqual(phoneWirePayload('mcp:get-tabs', { a: 1, b: 2, c: 3 }), { a: 1, b: 2, c: 3 });

    assert.equal(isPhoneBrowser('android-abcdefgh'), true);
    assert.equal(isPhoneBrowser('chrome-abcdefgh'), false);
    assert.equal(isPhoneBrowser('android'), false);
    assert.equal(isPhoneBrowser(null), false);
    assert.equal(isPhoneBrowser(42), false);
  });
});

// A phone whose protected session was interrupted with
// no call in flight sends its one frame of its own, device:interruption. The
// hub keeps it for the agent it names, from the socket the phone's slot holds
// only, and answers that agent's next call with it once (src/phone/interruption.ts).
describe('a phone interruption', { concurrency: false }, () => {
  beforeEach(() => resetInterruptions());
  afterEach(() => resetInterruptions());

  function keyOf(hub: Hub, record: DeviceRecord): string {
    const entry = hub.phones().find((candidate) => candidate.installInstanceId === record.deviceId);
    assert.ok(entry, 'the phone is in the roster');
    return entry.key;
  }

  /** The payload the phone sends: the fixed keys, the time and the agent. */
  function interruption(agent: string, overrides: Record<string, unknown> = {}): Frame {
    return {
      status: 'interrupted',
      reason: 'unexpected_touch',
      device_locked: true,
      resume_required: true,
      at: Date.now(),
      agent,
      ...overrides,
    };
  }

  async function register(hub: Hub, key: string): Promise<string> {
    const agentId = mintAgentId();
    await hub.bridge.sendAndWait({ type: 'agent:register', payload: { agentId }, browser: key }, { timeout: 2_000 });
    return agentId;
  }

  /** A get-tabs call the phone answers with an empty list, resolved with what the caller read. */
  async function answeredTabs(hub: Hub, phone: Peer, key: string, agentId: string, windowId: number): Promise<Record<string, unknown>> {
    const call = hub.bridge.sendAndWait(
      { type: 'mcp:get-tabs', payload: { agentId, windowId }, browser: key },
      { timeout: 2_000 },
    );
    call.catch(() => {});
    const frame = await phone.take((candidate) =>
      candidate.type === 'mcp:get-tabs' && (candidate.payload as { windowId?: number }).windowId === windowId);
    phone.send({ id: frame.id, type: 'mcp:result', payload: { success: true, tabs: [] } });
    return call;
  }

  test('a phone\'s interruption answers its agent\'s next call once and the call after reaches the phone', async () => {
    const record = device();
    seedForSends([record]);
    await withHub(async (hub) => {
      const phone = await hub.attach(record);
      const key = keyOf(hub, record);
      const agentId = await register(hub, key);

      const sent = interruption(agentId);
      phone.send({ id: 'interruption-1', type: 'device:interruption', payload: sent });
      assert.equal(await until(() => hasInterruption(record.deviceId, agentId)), true);

      const first = await hub.bridge.sendAndWait(
        { type: 'mcp:get-tabs', payload: { agentId, windowId: 1 }, browser: key },
        { timeout: 2_000 },
      );
      assert.equal(first.success, false);
      assert.equal(first.errorCode, 'unexpected_touch');
      assert.equal(first.status, 'interrupted');
      assert.equal(first.reason, 'unexpected_touch');
      assert.equal(first.device_locked, true);
      assert.equal(first.resume_required, true);
      assert.equal(typeof first.error, 'string');
      assert.equal(typeof first.recoveryHint, 'string');
      // Neither the agent's id nor the time goes back to the agent.
      assert.equal(Object.prototype.hasOwnProperty.call(first, 'agent'), false);
      assert.equal(Object.prototype.hasOwnProperty.call(first, 'at'), false);
      await phone.settle();
      assert.equal(phone.frames.some((frame) => frame.type === 'mcp:get-tabs'), false);
      assert.equal(hasInterruption(record.deviceId, agentId), false);

      // Given once: the next call goes to the phone.
      assert.deepEqual(await answeredTabs(hub, phone, key, agentId, 2), { success: true, tabs: [] });
      // The phone sends the same alert again after a re-auth. It was given already, so it is not kept again.
      phone.send({ id: 'interruption-1', type: 'device:interruption', payload: sent });
      await phone.settle();
      assert.equal(hasInterruption(record.deviceId, agentId), false);
      assert.deepEqual(await answeredTabs(hub, phone, key, agentId, 3), { success: true, tabs: [] });
    });
  });

  test('another agent\'s calls and diagnostics never take it', async () => {
    const record = device();
    seedForSends([record]);
    await withHub(async (hub) => {
      const phone = await hub.attach(record);
      const key = keyOf(hub, record);
      const agentId = await register(hub, key);
      const other = await register(hub, key);

      phone.send({ id: 'interruption-2', type: 'device:interruption', payload: interruption(agentId, { reason: 'connection_lost' }) });
      assert.equal(await until(() => hasInterruption(record.deviceId, agentId)), true);

      // Another agent's call reaches the phone as usual.
      assert.deepEqual(await answeredTabs(hub, phone, key, other, 3), { success: true, tabs: [] });
      assert.equal(hasInterruption(record.deviceId, agentId), true);

      // The phone question list_browsers asks reaches the phone too, even named for the agent.
      const diagnostics = hub.bridge.sendAndWait(
        { type: 'mcp:get-diagnostics', payload: { agentId }, browser: key },
        { timeout: 2_000 },
      );
      diagnostics.catch(() => {});
      const asked = await phone.take((candidate) => candidate.type === 'mcp:get-diagnostics');
      phone.send({ id: asked.id, type: 'mcp:result', payload: { success: true } });
      assert.deepEqual(await diagnostics, { success: true });
      assert.equal(hasInterruption(record.deviceId, agentId), true);

      // The agent's own call takes it.
      const owed = await hub.bridge.sendAndWait(
        { type: 'mcp:get-tabs', payload: { agentId, windowId: 4 }, browser: key },
        { timeout: 2_000 },
      );
      assert.equal(owed.errorCode, 'connection_lost');
      assert.equal(hasInterruption(record.deviceId, agentId), false);
    });
  });

  // The kept interruption is taken before the agent's place is
  // looked up. A phone that comes back on a new socket has given its agents'
  // places back, and the agent's next call still names its old id: taken after
  // the place, the alert would be answered AGENT_NOT_REGISTERED instead, and
  // the id the agent registers next would never match it.
  test('an interruption kept for an agent whose place went with the phone\'s old socket answers that agent\'s next call', async () => {
    const record = device();
    seedForSends([record]);
    await withHub(async (hub) => {
      const first = await hub.attach(record);
      const key = keyOf(hub, record);
      const agentId = await register(hub, key);

      // The phone comes back on a new socket and sends its kept alert again.
      const second = await hub.attach(record);
      await first.whenClosed();
      second.send({ id: 'interruption-4', type: 'device:interruption', payload: interruption(agentId, { reason: 'connection_lost' }) });
      assert.equal(await until(() => hasInterruption(record.deviceId, agentId)), true);

      const owed = await hub.bridge.sendAndWait(
        { type: 'mcp:get-tabs', payload: { agentId, windowId: 6 }, browser: key },
        { timeout: 2_000 },
      );
      assert.equal(owed.success, false);
      assert.equal(owed.errorCode, 'connection_lost');
      assert.equal(owed.status, 'interrupted');
      assert.equal(owed.resume_required, true);
      assert.equal(hasInterruption(record.deviceId, agentId), false);
      await second.settle();
      assert.equal(second.frames.some((frame) => frame.type === 'mcp:get-tabs'), false);

      // The place really went with the old socket: the call after that is told to register again.
      const after = await hub.bridge.sendAndWait(
        { type: 'mcp:get-tabs', payload: { agentId, windowId: 7 }, browser: key },
        { timeout: 2_000 },
      );
      assert.equal(after.errorCode, 'AGENT_NOT_REGISTERED');
      await second.settle();
      assert.equal(second.frames.some((frame) => frame.type === 'mcp:get-tabs'), false);
    });
  });

  test('a locked status or a malformed frame is kept by nobody, and the frame\'s id settles no pending call', async () => {
    const record = device();
    seedForSends([record]);
    await withHub(async (hub) => {
      const phone = await hub.attach(record);
      const key = keyOf(hub, record);
      const agentId = await register(hub, key);

      let settled = false;
      const call = hub.bridge.sendAndWait(
        { type: 'mcp:get-tabs', payload: { agentId, windowId: 5 }, browser: key },
        { timeout: 2_000 },
      );
      call.then(() => { settled = true; }, () => { settled = true; });
      const frame = await phone.take((candidate) => candidate.type === 'mcp:get-tabs');

      // Each is sent under the pending call's own id: an interruption is never an answer.
      const locked = interruption(agentId, { status: 'locked', reason: 'authentication_timeout', resume_required: false });
      for (const payload of [
        locked,
        { ...interruption(agentId), touch: { x: 10, y: 20 } },
        interruption(agentId, { agent: 'not an agent' }),
        interruption(agentId, { resume_required: false }),
        'interrupted',
        null,
      ]) {
        phone.send({ id: frame.id, type: 'device:interruption', payload });
      }
      phone.send({ id: frame.id, type: 'device:interruption' });
      await phone.settle();
      await delay(20);
      assert.equal(settled, false);
      assert.equal(hasInterruption(record.deviceId, agentId), false);
      assert.equal(phone.socket.readyState, WebSocket.OPEN);

      phone.send({ id: frame.id, type: 'mcp:result', payload: { success: true, tabs: [] } });
      assert.deepEqual(await call, { success: true, tabs: [] });

      // A socket that never authenticated is not a phone's slot: its frame is kept by nobody.
      // It is dropped before the phone's handler reads it; the next test is the slot check itself.
      const stranger = hub.dial(record.deviceId);
      assert.equal(await stranger.opened, true);
      stranger.send({ id: 'interruption-3', type: 'device:interruption', payload: interruption(agentId) });
      await stranger.whenClosed().catch(() => undefined);
      await phone.settle();
      assert.equal(hasInterruption(record.deviceId, agentId), false);
    });
  });

  // The frame is taken only from the socket the phone's slot
  // holds now. The phone's own old socket authenticated as that device and is
  // still open after the same device came back, and its frame is kept by nobody.
  test('a frame from the phone\'s replaced socket, still open, is kept by nobody, and the same frame from the socket its slot holds is kept', async () => {
    const record = device();
    seedForSends([record]);
    await withHub(async (hub) => {
      const first = await hub.attach(record);
      const key = keyOf(hub, record);
      const agentId = await register(hub, key);
      // The hub's side of the first socket. A listener added now runs after
      // the hub's own, so once it hears the frame the hub has handled it.
      const old = slotSocket(hub.bridge, key);
      const handled = new Promise<void>((resolve) => {
        old.on('message', (data) => {
          if (String(data).includes('"device:interruption"')) resolve();
        });
      });
      // The phone's side never reads the hub's close, so it stays open and can still send.
      stopReading(first.socket);
      const second = await hub.attach(record);
      assert.equal(old.readyState, WebSocket.CLOSING, 'the old socket is still closing');
      assert.equal(first.socket.readyState, WebSocket.OPEN);

      const sent = interruption(agentId);
      first.send({ id: 'interruption-5', type: 'device:interruption', payload: sent });
      await handled;
      assert.equal(hasInterruption(record.deviceId, agentId), false);

      second.send({ id: 'interruption-5', type: 'device:interruption', payload: sent });
      assert.equal(await until(() => hasInterruption(record.deviceId, agentId)), true);
    });
  });
});

// The name is for finding this computer on a network (phone/lan-name.ts). A
// phone over Wi-Fi is told it: lan-listener.test.ts.
describe('what this computer is called on the network', { concurrency: false }, () => {
  test('a phone on the cable is not told, and a socket that is no phone\'s is not either', async () => {
    const record = device();
    seed([record]);
    let read = 0;
    await withHub(async (hub) => {
      const phone = await hub.attach(record);
      phone.send({ id: 'lan-name-1', type: 'device:lan-name', payload: {} });
      await phone.settle();

      // A socket that never signed in holds no slot. Its frame is not a first frame a phone may send.
      const stranger = hub.dial(record.deviceId);
      assert.equal(await stranger.opened, true);
      stranger.send({ id: 'lan-name-2', type: 'device:lan-name', payload: {} });
      await stranger.whenClosed().catch(() => undefined);
      await phone.settle();

      assert.equal(read, 0, 'the name is not even read');
      for (const peer of [phone, stranger]) {
        assert.equal(peer.frames.some((frame) => frame.type === 'device:lan-name'), false);
      }
      assert.equal(phone.socket.readyState, WebSocket.OPEN, 'the phone stays attached');
    }, {
      lanName: async () => {
        read += 1;
        return 'Studio-Mac.local';
      },
    });
  });
});

describe('a phone that ends its own pairing', { concurrency: false }, () => {
  function keyOf(hub: Hub, record: DeviceRecord): string {
    const entry = hub.phones().find((candidate) => candidate.installInstanceId === record.deviceId);
    assert.ok(entry, 'the phone is in the roster');
    return entry.key;
  }

  function unpaired(reason = 'owner_unpaired', overrides: Record<string, unknown> = {}): Frame {
    return { id: 'unpaired-1', type: 'device:unpaired', payload: { reason, at: Date.now(), ...overrides } };
  }

  test('its last frame ends the binding, closes the slot, and the same secret never attaches again', async () => {
    const leaving = device();
    const staying = device();
    seedForSends([leaving, staying]);
    await withHub(async (hub) => {
      const phone = await hub.attach(leaving);
      const other = await hub.attach(staying);
      const key = keyOf(hub, leaving);
      const before = Date.now();

      phone.send(unpaired());
      assert.deepEqual(await phone.whenClosed(), { code: 1008, reason: 'Pairing ended' });
      assert.equal(await until(() => hub.phones().length === 1), true);
      assert.equal(hub.bridge.isConnectedTo(key), false);
      assert.deepEqual(phone.frames, [], 'it is answered with nothing');

      const [ended, untouched] = storedDevices();
      assert.equal(ended.endedBy, 'owner_unpaired');
      assert.ok((ended.expiresAt as number) >= before && (ended.expiresAt as number) <= Date.now());
      assert.deepEqual(untouched, staying);
      await other.settle();
      assert.equal(other.socket.readyState, WebSocket.OPEN);

      // The app deleted the secret. A copy of it opens nothing either.
      const again = hub.dial(leaving.deviceId);
      assert.equal(await again.opened, true);
      again.send(authFrame(leaving));
      await again.whenClosed();
      assert.deepEqual(hub.phones().map((entry) => entry.installInstanceId), [staying.deviceId]);
    });
  });

  test('a call it was holding reads as the owner\'s Kill, and one made after it is not sent', async () => {
    const record = device();
    seedForSends([record]);
    await withHub(async (hub) => {
      const phone = await hub.attach(record);
      const key = keyOf(hub, record);
      const scope = new AgentScope({ environment: {} });
      // One call it answers, which puts the session on the phone.
      const first = sendAgentScopedBridgeMessage(hub.bridge, scope, 'mcp:get-dom', {}, { browser: key, timeout: 2_000 });
      first.catch(() => {});
      const asked = await phone.take((frame) => frame.type === 'mcp:get-dom');
      phone.send({ id: asked.id, type: 'mcp:result', payload: { success: true } });
      assert.equal((await first).success, true);

      const held = sendAgentScopedBridgeMessage(hub.bridge, scope, 'mcp:get-dom', {}, { timeout: 5_000 });
      held.catch(() => {});
      await phone.take((frame) => frame.type === 'mcp:get-dom');

      phone.send(unpaired('owner_stopped'));
      const result = await held;
      assert.equal(result.errorCode, 'BROWSER_NOT_CONNECTED');
      assert.equal(result.browser, key);
      assert.equal(result.mayHaveExecuted, true);
      const text = mapFSBError(result).content[0].text;
      assert.match(text, /The owner pressed Kill on the phone\./);
      assert.match(text, /pair_phone/);
      assert.doesNotMatch(text, /extension/i);

      // An extension beside it, so the bridge itself is still connected. The session is not moved there.
      const extension = await hub.attachExtension(ORIGIN_A, INSTALL_A);
      const next = await sendAgentScopedBridgeMessage(hub.bridge, scope, 'mcp:get-dom', {}, { timeout: 2_000 });
      assert.equal(next.errorCode, 'BROWSER_NOT_CONNECTED');
      assert.equal(Object.hasOwn(next, 'mayHaveExecuted'), false);
      assert.match(mapFSBError(next).content[0].text, /It was not sent to another browser\. The owner pressed Kill/);
      await extension.settle();
      assert.equal(extension.frames.some((frame) => frame.type === 'mcp:get-dom'), false);
    });
  });

  test('a malformed one changes nothing', async () => {
    const record = device();
    seedForSends([record]);
    await withHub(async (hub) => {
      const phone = await hub.attach(record);
      for (const payload of [undefined, null, 'owner_unpaired', { reason: 'owner_unpaired' }, { reason: 'bridge_lost', at: 1 }]) {
        phone.send({ id: 'unpaired-1', type: 'device:unpaired', payload });
      }
      phone.send(unpaired('owner_unpaired', { extra: 1 }));
      await phone.settle();
      assert.equal(hub.phones().length, 1);
      assert.deepEqual(storedDevices(), [record]);
    });
  });

  test('one from the phone\'s replaced socket ends nothing, and the phone keeps the slot it came back to', async () => {
    const record = device();
    seedForSends([record]);
    await withHub(async (hub) => {
      const first = await hub.attach(record);
      const old = slotSocket(hub.bridge, keyOf(hub, record));
      // A listener added now runs after the hub's own, so once it hears the frame the hub has handled it.
      const handled = new Promise<void>((resolve) => {
        old.on('message', (data) => {
          if (String(data).includes('"device:unpaired"')) resolve();
        });
      });
      stopReading(first.socket);
      const second = await hub.attach(record);
      assert.equal(first.socket.readyState, WebSocket.OPEN);

      first.send(unpaired());
      await handled;
      assert.deepEqual(storedDevices(), [record]);
      await second.settle();
      assert.equal(second.socket.readyState, WebSocket.OPEN);
      assert.equal(hub.phones().length, 1);
    });
  });

  test('one from a browser\'s extension ends nothing', async () => {
    const record = device();
    seedForSends([record]);
    await withHub(async (hub) => {
      await hub.attach(record);
      const extension = await hub.attachExtension(ORIGIN_A, INSTALL_A);
      extension.send(unpaired());
      await extension.settle();
      assert.deepEqual(storedDevices(), [record]);
      assert.equal(hub.phones().length, 1);
    });
  });

  test('a pairing file that cannot be written still lets the phone go, with one line that names no phone', async () => {
    const record = device();
    seedForSends([record]);
    await withHub(async (hub) => {
      const phone = await hub.attach(record);
      const lines: string[] = [];
      const original = console.error;
      const writes = failPhoneFileWrites();
      console.error = (...args: unknown[]) => void lines.push(args.map(String).join(' '));
      try {
        phone.send(unpaired());
        await phone.whenClosed();
        assert.equal(await until(() => hub.phones().length === 0), true);
      } finally {
        console.error = original;
        writes();
      }
      const said = lines.filter((line) => line.includes('ended its pairing'));
      assert.equal(said.length, 1);
      assert.equal(lines.some((line) => line.includes(record.deviceId) || line.includes(record.secret)), false);
      assert.deepEqual(storedDevices(), [record]);
    });
  });
});
