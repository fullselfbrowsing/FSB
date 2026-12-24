import './bridge-test-home.js';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import fs, {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { homedir, tmpdir } from 'node:os';
import { dirname, join, sep } from 'node:path';
import { describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import WebSocket, { WebSocketServer } from 'ws';
import { AgentScope } from '../src/agent-scope.js';
import {
  FSB_EXT_PROTOCOL,
  bindAllowedExtensionOrigin,
  getBridgeAuthPath,
  readBridgeAuthState,
  resetBridgePairing,
  rotateBridgeSessionSecret,
  type BridgeAuthState,
} from '../src/bridge-auth.js';
import { WebSocketBridge, type BrowserNotConnectedError } from '../src/bridge.js';
import type { BrowserProfileFinder } from '../src/browser-profiles.js';
import { browserKeyCandidates } from '../src/browser-routing.js';
import { LanListener } from '../src/lan-listener.js';
import { readNativeBootstrapCredential } from '../src/native-host/bootstrap.js';
import type { NativeHostDaemonDependencies } from '../src/native-host/platform.js';
import { startPhoneLanWhenNeeded, type PhoneLanController, type PhoneLanHandle } from '../src/phone/lan-start.js';
import { claimAgent, resetAgentClaims, setAgentCap } from '../src/phone/ownership-cap.js';
import { LAN_PURPOSE, issuePairingToken, voidPairingToken } from '../src/phone/pair-qr.js';
import { pairPhone, type PairPhoneDeps, type PairPhoneResult } from '../src/phone/pair-tool.js';
import { migratePhoneStateAtStart } from '../src/phone/phone-auth.js';
import { listBrowsers } from '../src/tools/browsers.js';
import type { BrowserRosterEntry } from '../src/types.js';
import {
  STOCK_KEYS,
  assertSharedFileUnchanged,
  phoneFile,
  phoneFilePath,
  rewriteDevices,
  seedPhoneState,
  sharedFileSnapshot,
  storedCodes,
  storedDevices,
  type DeviceRecord,
  type PairingTokenRecord,
} from './phone-state.js';

// The browser pairing file, ~/.fsb/bridge-auth.json, beside a phone. A stock
// FSB install under the same account reads and writes that file, so this
// build has to leave it exactly as a stock server left it. Every phone
// operation here is checked against the file's bytes, and every write a stock
// server makes is checked against what this build knows of its phones.
//
// No stock FSB server is run by this file. A stock hub is stood in for by a
// hub of this build or a stand-in hub, and a stock server's writes by
// upstream's own state functions, which are byte-equal in this tree:
// rotateBridgeSessionSecret, resetBridgePairing, and
// bindAllowedExtensionOrigin. The file starts no serve, http, or stdio
// process. Its sockets are real, on loopback and on ports the system picks.
// adb is a stand-in, and the real Wi-Fi port is never opened or asked about.

const SIXTY_DAYS_MS = 60 * 24 * 60 * 60 * 1000;
// Two extensions: a Chromium extension id is 32 letters from a to p.
const EXTENSION_A = 'abcdefghijklmnopabcdefghijklmnop';
const EXTENSION_B = 'ponmlkjihgfedcbaponmlkjihgfedcba';
const ORIGIN_A = `chrome-extension://${EXTENSION_A}`;
const ORIGIN_B = `chrome-extension://${EXTENSION_B}`;
const INSTALL_A = '4187c196-0b1e-4c5d-9a53-2f6f0c1d7e11';
const INSTALL_B = 'b25e9d04-7a3c-4f18-8e6b-91d0c4a5f372';
const WIFI_ADDRESS = '192.168.1.23';
const FINGERPRINT = 'q'.repeat(43);
const PACKAGE_ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const PRELOAD = new URL('./bridge-test-home.ts', import.meta.url).href;
const MOVED_LINE = /^\[FSB MCP\] Moved phone pairing state to ~\/\.fsb\/phone-auth\.json \((\d+) phones, (\d+) pairing codes\)\. The browser pairing in ~\/\.fsb\/bridge-auth\.json is unchanged\.$/;

// The names of profiles come from this machine's files. The tests read none.
const NO_PROFILES: BrowserProfileFinder = {
  placeOf: async () => null,
  otherProfiles: async () => [],
};

type Frame = Record<string, unknown>;

interface PairedPhone {
  deviceId: string;
  secret: string;
  expiresAt: number;
}

/** No ~/.fsb at all under the test home, and no agent claimed. */
function fresh(): void {
  rmSync(dirname(getBridgeAuthPath()), { recursive: true, force: true });
  resetAgentClaims();
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** Waits for something a hub does on its own time, such as handling a socket's close. */
async function until(check: () => boolean, ms = 2_000): Promise<boolean> {
  const deadline = Date.now() + ms;
  while (Date.now() < deadline) {
    if (check()) return true;
    await delay(10);
  }
  return check();
}

function device(): DeviceRecord {
  return {
    deviceId: randomBytes(16).toString('base64url'),
    secret: randomBytes(32).toString('base64url'),
    expiresAt: Date.now() + SIXTY_DAYS_MS,
  };
}

function keyOf(record: Pick<DeviceRecord, 'deviceId'>): string {
  const [key] = browserKeyCandidates('android', null, record.deviceId);
  assert.ok(key, 'the device has a key');
  return key;
}

/** A browser pairing session as upstream stores it: five keys, in upstream's order. */
function session(origin: string | null = null): BridgeAuthState {
  return {
    version: 1,
    allowedExtensionOrigin: origin,
    sessionSecret: randomBytes(32).toString('base64url'),
    sessionId: randomBytes(16).toString('base64url'),
    rotatedAt: Date.now(),
  };
}

/**
 * The text of a browser pairing file that still holds phone keys, as a build
 * of this repository from before phone-auth.json left it. The keys are out of
 * upstream's order and the text has no final newline, so a rewrite shows.
 */
function wideText(
  state: BridgeAuthState,
  phone: { devices?: DeviceRecord[]; pairingTokens?: PairingTokenRecord[]; fsbAgentCap?: number },
): string {
  return JSON.stringify({
    ...(phone.devices ? { devices: phone.devices } : {}),
    sessionId: state.sessionId,
    rotatedAt: state.rotatedAt,
    ...(phone.fsbAgentCap !== undefined ? { fsbAgentCap: phone.fsbAgentCap } : {}),
    version: state.version,
    sessionSecret: state.sessionSecret,
    allowedExtensionOrigin: state.allowedExtensionOrigin,
    ...(phone.pairingTokens ? { pairingTokens: phone.pairingTokens } : {}),
  });
}

/** Writes the browser pairing file as text, as a program other than this one would. */
function writeShared(text: string): void {
  const path = getBridgeAuthPath();
  mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
  writeFileSync(path, text, { mode: 0o600 });
}

function sharedText(): string {
  return readFileSync(getBridgeAuthPath(), 'utf8');
}

function sharedKeys(): string[] {
  return Object.keys(JSON.parse(sharedText()) as Record<string, unknown>);
}

/** Upstream's prepareBridgeAuth, the two calls a serve or http start makes before its bridge connects. */
function prepareBridgeAuth(): void {
  if (!readBridgeAuthState()) rotateBridgeSessionSecret();
}

/** Runs something with what it writes to stderr collected instead of shown. */
function collectingStderr(run: () => void): string[] {
  const lines: string[] = [];
  const write = process.stderr.write;
  process.stderr.write = ((chunk: unknown) => {
    lines.push(String(chunk));
    return true;
  }) as typeof process.stderr.write;
  try {
    run();
  } finally {
    process.stderr.write = write;
  }
  return lines;
}

/**
 * Counts each look this process takes at the phone file while fn runs. Every
 * read and every write of phone state begins with one, so a count of zero is
 * no phone state read at all.
 */
async function countingPhoneFileLooks(fn: (looks: () => number) => Promise<void>): Promise<void> {
  // The typed module calls lstatSync read-only. The object itself is not.
  const module = fs as unknown as { lstatSync: (...args: unknown[]) => unknown };
  const real = module.lstatSync;
  const path = phoneFilePath();
  let looks = 0;
  module.lstatSync = (target: unknown, ...rest: unknown[]) => {
    if (String(target) === path) looks += 1;
    return real.call(fs, target, ...rest);
  };
  syncBuiltinESMExports();
  try {
    await fn(() => looks);
  } finally {
    module.lstatSync = real;
    syncBuiltinESMExports();
  }
}

/** The frame the app sends first on a paired phone's socket at the hub port. */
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
   * One round trip on the transport: a WebSocket ping the other end's socket
   * answers by itself. Once it resolves the other end has handled every frame
   * this socket sent before it, and what it wrote in doing so has arrived.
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
  /** A socket to any loopback URL, torn down with the hub. */
  open(url: string, protocols?: string[], origin?: string): Peer;
  /** A socket to the hub port. A device id goes in the Origin; null sends no Origin. */
  dial(deviceId: string | null, protocols?: string[]): Peer;
  /** Connects the way a paired phone does on the cable and returns once the hub has handled its first frame. */
  attach(record: Pick<DeviceRecord, 'deviceId' | 'secret'>): Promise<Peer>;
  /** Connects an extension, says which install it is, and returns once the hub has handled that. */
  attachExtension(origin: string, installInstanceId: string, sessionSecret?: string): Promise<Peer>;
  phones(): BrowserRosterEntry[];
  browsers(): BrowserRosterEntry[];
}

/** A hub of this build on a port the system picks, with every socket opened through it closed at the end. */
async function withHub(fn: (hub: Hub) => Promise<void>): Promise<void> {
  const bridge = new WebSocketBridge({ port: 0 });
  const sockets: WebSocket[] = [];
  await bridge.connect();
  try {
    assert.equal(bridge.currentMode, 'hub');
    const port = bridge.listeningPort();
    assert.ok(port > 0);
    const hubUrl = `ws://127.0.0.1:${port}`;

    const open = (url: string, protocols: string[] = [], origin?: string): Peer => {
      const socket = new WebSocket(url, protocols, origin ? { origin } : {});
      sockets.push(socket);
      return new Peer(socket);
    };
    const dial = (deviceId: string | null, protocols: string[] = []): Peer =>
      open(hubUrl, protocols, deviceId === null ? undefined : `fsb-device://${deviceId}`);
    const phones = (): BrowserRosterEntry[] =>
      (bridge.browserRoster ?? []).filter((entry) => entry.kind === 'android');
    const browsers = (): BrowserRosterEntry[] =>
      (bridge.browserRoster ?? []).filter((entry) => entry.kind !== 'android');

    await fn({
      bridge,
      port,
      open,
      dial,
      phones,
      browsers,
      async attach(record) {
        const phone = dial(record.deviceId);
        assert.equal(await phone.opened, true, 'a device Origin is accepted for upgrade');
        phone.send(authFrame(record));
        await phone.settle();
        assert.ok(
          phones().some((entry) => entry.installInstanceId === record.deviceId),
          'the phone holds a slot',
        );
        return phone;
      },
      async attachExtension(origin, installInstanceId, sessionSecret) {
        const extension = open(
          hubUrl,
          sessionSecret ? [FSB_EXT_PROTOCOL, `fsb-auth.${sessionSecret}`] : [FSB_EXT_PROTOCOL],
          origin,
        );
        assert.equal(await extension.opened, true, 'the extension upgrade is accepted');
        extension.send(stateFrame(origin.slice('chrome-extension://'.length), installInstanceId));
        await extension.settle();
        assert.ok(
          browsers().some((entry) => entry.installInstanceId === installInstanceId),
          'the extension holds a slot',
        );
        return extension;
      },
    });
  } finally {
    bridge.disconnect();
    for (const socket of sockets) socket.terminate();
  }
}

function browserOf(hub: Hub, installInstanceId: string): BrowserRosterEntry {
  const entry = hub.browsers().find((candidate) => candidate.installInstanceId === installInstanceId);
  assert.ok(entry, 'the extension is in the roster');
  return entry;
}

/** What pair_phone needs that is not the code store: a stand-in for adb, a stated address, and a clock. */
function rig(overrides: Partial<PairPhoneDeps> = {}): { deps: PairPhoneDeps; adbCalls: string[][] } {
  const adbCalls: string[][] = [];
  const cableHandle: PhoneLanHandle = { settled: Promise.resolve(), port: () => 0, close: async () => {} };
  const deps: PairPhoneDeps = {
    bridge: {} as WebSocketBridge,
    adb: async (args) => {
      adbCalls.push(args);
      return '';
    },
    pickAddress: async () => null,
    // A test that does not expect the Wi-Fi listener to be asked for fails
    // loudly if it is, and so can never reach the real port.
    lan: {
      ensure() {
        throw new Error('this call did not expect the Wi-Fi listener to be asked for');
      },
      claim() {
        throw new Error('this call did not expect the Wi-Fi listener to be asked for');
      },
      handle: () => null,
      close: async () => {},
    },
    // A cable listener said to be up. The real cable port is not opened or asked about.
    cable: {
      ensure: () => cableHandle,
      claim: () => ({ handle: cableHandle, release: async () => {} }),
      handle: () => cableHandle,
      close: async () => {},
    },
    probe: async () => true,
    // The code runs out by its own clock. Nothing here waits for it.
    schedule: () => () => {},
    ...overrides,
  };
  return { deps, adbCalls };
}

/** The same with a Wi-Fi address and a listener that is said to be up. The real port is not asked about. */
function wifiRig(): { deps: PairPhoneDeps; adbCalls: string[][]; probed: number[] } {
  const probed: number[] = [];
  const handle: PhoneLanHandle = { settled: Promise.resolve(), port: () => 0, close: async () => {} };
  const controller: PhoneLanController = {
    ensure: () => handle,
    claim: () => ({ handle, release: async () => {} }),
    handle: () => handle,
    close: async () => {},
  };
  const made = rig({
    pickAddress: async () => WIFI_ADDRESS,
    lan: controller,
    probe: async (port) => {
      probed.push(port);
      return true;
    },
  });
  return { ...made, probed };
}

function factsOf(result: PairPhoneResult): { expiresAt: number; mode: string; address: string; path: string } {
  assert.notEqual(result.isError, true, JSON.stringify(result.content));
  assert.equal(result.content.length, 3, 'three blocks');
  const block = result.content[1];
  assert.equal(block.type, 'text');
  return JSON.parse((block as { text: string }).text) as { expiresAt: number; mode: string; address: string; path: string };
}

/**
 * Every phone operation that stores something: a Wi-Fi code and a cable code
 * are issued, a phone pairs on the hub port with the cable code and comes
 * back with the secret it was given, a second phone pairs through the Wi-Fi
 * listener, pair_phone is called for the cable and for the Wi-Fi, the agent
 * cap is set and an agent claimed, and a code is cancelled. Returns the two
 * phones that were paired.
 */
async function everyPhoneOperation(): Promise<{ cable: PairedPhone; wifi: PairedPhone }> {
  const phones: { cable?: PairedPhone; wifi?: PairedPhone } = {};

  await withHub(async (hub) => {
    const listener = new LanListener({ hub: hub.bridge });
    await listener.start({ host: '127.0.0.1', port: 0 });
    try {
      const now = Date.now();
      const wifiCode = issuePairingToken({
        now,
        dial: `wss://${WIFI_ADDRESS}:7227`,
        purpose: LAN_PURPOSE,
        fp: FINGERPRINT,
      });
      const cableCode = issuePairingToken({ now, dial: `ws://127.0.0.1:${hub.port}` });
      assert.deepEqual(storedCodes().map((code) => code.token).sort(), [wifiCode.token, cableCode.token].sort());

      // A phone on the cable pairs with the cable code.
      const pairing = hub.dial(null);
      assert.equal(await pairing.opened, true);
      pairing.send(pairFrame(cableCode.token));
      const paired = await pairing.take((frame) => frame.type === 'device:paired');
      const cable = paired.payload as unknown as PairedPhone;
      phones.cable = cable;
      assert.equal(hub.phones().length, 1);
      assert.equal(hub.phones()[0].link, 'usb');

      // It comes back on a second socket with the secret it was given.
      const back = await hub.attach(cable);
      await pairing.whenClosed();
      assert.equal(back.socket.readyState, WebSocket.OPEN);

      // A second phone pairs through the Wi-Fi listener with the Wi-Fi code.
      const lanPairing = hub.open(`ws://127.0.0.1:${listener.listeningPort()}`);
      assert.equal(await lanPairing.opened, true);
      lanPairing.send(pairFrame(wifiCode.token));
      const lanPaired = await lanPairing.take((frame) => frame.type === 'device:paired');
      const wifi = lanPaired.payload as unknown as PairedPhone;
      phones.wifi = wifi;
      assert.notEqual(wifi.deviceId, cable.deviceId);
      assert.deepEqual(hub.phones().map((entry) => entry.link).sort(), ['usb', 'wifi']);
      assert.deepEqual(storedCodes(), [], 'both codes were used');

      // pair_phone, for the cable and for the Wi-Fi.
      const usb = rig();
      const overCable = factsOf(await pairPhone({ mode: 'usb' }, usb.deps));
      assert.equal(overCable.mode, 'usb');
      // The phone's port 7225 is carried to the cable listener, not to the hub.
      assert.deepEqual(usb.adbCalls, [['reverse', 'tcp:7225', 'tcp:7228']]);
      assert.deepEqual(storedCodes().map((code) => code.dial), ['ws://127.0.0.1:7225']);
      const air = wifiRig();
      const overWifi = factsOf(await pairPhone({ mode: 'wifi' }, air.deps));
      assert.equal(overWifi.mode, 'wifi');
      assert.deepEqual(air.adbCalls, []);
      // The second call cancelled the first call's code and stored its own.
      assert.deepEqual(storedCodes().map((code) => code.dial), [`wss://${WIFI_ADDRESS}:7227`]);

      // The agent cap, and a claim under it.
      assert.equal(setAgentCap(5), 5);
      assert.deepEqual(claimAgent(`agent-${randomBytes(8).toString('hex')}`), { ok: true, cap: 5, active: 1 });

      // A code that is issued and cancelled.
      const spare = issuePairingToken({ now: Date.now(), dial: 'ws://127.0.0.1:7225' });
      assert.equal(storedCodes().some((code) => code.token === spare.token), true);
      voidPairingToken(spare.token);
      assert.equal(storedCodes().some((code) => code.token === spare.token), false);
    } finally {
      await listener.close();
    }
  });

  assert.ok(phones.cable && phones.wifi, 'both phones paired');
  return { cable: phones.cable, wifi: phones.wifi };
}

/** What the phone file must hold after everyPhoneOperation: both phones, the cap, and nothing unsafe about how it is kept. */
function assertPhoneFileHolds(cable: PairedPhone, wifi: PairedPhone): void {
  const path = phoneFilePath();
  assert.equal(statSync(path).mode & 0o777, 0o600);
  assert.equal(statSync(dirname(path)).mode & 0o777, 0o700);
  assert.deepEqual(storedDevices(), [cable, wifi]);
  const stored = phoneFile();
  assert.ok(stored);
  assert.deepEqual(Object.keys(stored), ['version', 'devices', 'pairingTokens', 'fsbAgentCap']);
  assert.equal(stored.fsbAgentCap, 5);
  // No temporary file was left beside it.
  assert.deepEqual(readdirSync(dirname(path)).filter((name) => name.endsWith('.tmp')), []);
}

async function runChild(
  args: string[],
  home: string,
): Promise<{ status: number | 'still running'; stdout: string; stderr: string }> {
  const child = spawn(process.execPath, ['--import', 'tsx', '--import', PRELOAD, ...args], {
    cwd: PACKAGE_ROOT,
    // The home is given three ways, so no way of asking for it reaches the real one.
    env: { ...process.env, FSB_TEST_PAIRING_DIRECTORY: home, HOME: home, USERPROFILE: home },
  });
  let stdout = '';
  let stderr = '';
  child.stdout.setEncoding('utf8');
  child.stderr.setEncoding('utf8');
  child.stdout.on('data', (chunk) => { stdout += chunk; });
  child.stderr.on('data', (chunk) => { stderr += chunk; });
  const status = await new Promise<number | 'still running'>((resolve) => {
    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      resolve('still running');
    }, 30_000);
    child.on('close', (code) => {
      clearTimeout(timer);
      resolve(code ?? 1);
    });
  });
  return { status, stdout, stderr };
}

/** Each .ts file under a directory of src, by its path from src. */
function sourceFiles(directory = ''): string[] {
  const root = join(PACKAGE_ROOT, 'src');
  const found: string[] = [];
  for (const entry of readdirSync(join(root, directory), { withFileTypes: true })) {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) found.push(...sourceFiles(path));
    else if (entry.name.endsWith('.ts')) found.push(path);
  }
  return found.sort();
}

/** A source file's text with its comment lines removed. */
function codeOf(file: string): string {
  return readFileSync(join(PACKAGE_ROOT, 'src', file), 'utf8')
    .split('\n')
    .filter((line) => !/^\s*(\/\/|\/\*|\*)/.test(line))
    .join('\n');
}

describe('the browser pairing file beside a phone', { concurrency: false }, () => {
  test('with no browser pairing file, pairing a phone creates none', async () => {
    fresh();
    assert.equal(existsSync(dirname(getBridgeAuthPath())), false);

    // Every command of this build begins with this call. With no browser
    // pairing file it has nothing to move, makes nothing, and says nothing.
    assert.deepEqual(collectingStderr(() => migratePhoneStateAtStart()), []);
    assert.equal(existsSync(dirname(getBridgeAuthPath())), false);

    const { cable, wifi } = await everyPhoneOperation();

    assert.equal(existsSync(getBridgeAuthPath()), false, 'no browser pairing file was made');
    assert.deepEqual(sharedFileSnapshot(), { exists: false, text: null, mtimeMs: null, ino: null });
    assert.equal(readBridgeAuthState(), null);
    assertPhoneFileHolds(cable, wifi);
  });

  test('with a browser pairing file in place, pairing a phone leaves it byte for byte as it was', async () => {
    fresh();
    rotateBridgeSessionSecret();
    bindAllowedExtensionOrigin(ORIGIN_A);
    const before = sharedFileSnapshot();
    assert.equal(before.exists, true);
    assert.deepEqual(sharedKeys(), [...STOCK_KEYS]);
    const five = readBridgeAuthState();
    assert.ok(five);
    assert.equal(five.allowedExtensionOrigin, ORIGIN_A);

    // Every command of this build begins with this call. A file with no
    // phone key in it is read and not written, and nothing is said.
    assert.deepEqual(collectingStderr(() => migratePhoneStateAtStart()), []);
    assertSharedFileUnchanged(before);
    assert.equal(existsSync(phoneFilePath()), false);

    const { cable, wifi } = await everyPhoneOperation();

    // The same file, with the same text, written at the same time.
    assertSharedFileUnchanged(before);
    assert.deepEqual(readBridgeAuthState(), five);
    assertPhoneFileHolds(cable, wifi);
  });

  test('a session another process stores later is the one the running hub sees, and phone pairing leaves it in the file', async () => {
    fresh();
    const a = rotateBridgeSessionSecret();
    await withHub(async (hub) => {
      // Session A, bound to the extension that attached with its code. The
      // hub has now read the browser pairing state and used it, and this
      // process has read phone state too. The extension then goes away.
      const first = await hub.attachExtension(ORIGIN_A, INSTALL_A, a.sessionSecret);
      assert.equal(browserOf(hub, INSTALL_A).authorized, true);
      assert.equal(readBridgeAuthState()?.allowedExtensionOrigin, ORIGIN_A);
      assert.deepEqual(storedDevices(), []);
      first.socket.close();
      assert.equal(await until(() => hub.browsers().length === 0), true);

      // Another process's pair --reset: a new session and no bound origin,
      // written to the file directly.
      const b = session(null);
      writeShared(`${JSON.stringify(b)}\n`);

      // A read returns what the file holds. Nothing of session A is kept.
      const seen = readBridgeAuthState();
      assert.equal(seen?.sessionSecret, b.sessionSecret);
      assert.equal(seen?.sessionId, b.sessionId);
      assert.equal(seen?.allowedExtensionOrigin, null);

      // The extension comes back with A's code: it is let in with no
      // authority, and binds nothing.
      await hub.attachExtension(ORIGIN_A, INSTALL_A, a.sessionSecret);
      assert.equal(browserOf(hub, INSTALL_A).authorized, false);
      assert.equal(readBridgeAuthState()?.allowedExtensionOrigin, null);
      assert.equal(readBridgeAuthState()?.sessionSecret, b.sessionSecret);

      // One that offers B's code is authorized, and is the origin B is bound to.
      await hub.attachExtension(ORIGIN_B, INSTALL_B, b.sessionSecret);
      assert.equal(browserOf(hub, INSTALL_B).authorized, true);
      const afterBind = sharedFileSnapshot();
      assert.deepEqual(JSON.parse(afterBind.text ?? ''), { ...b, allowedExtensionOrigin: ORIGIN_B });
      assert.deepEqual(sharedKeys(), [...STOCK_KEYS]);

      // Phone pairing after that: a cable code used by a phone, pair_phone,
      // and the agent cap.
      const issued = issuePairingToken({ now: Date.now(), dial: `ws://127.0.0.1:${hub.port}` });
      const pairing = hub.dial(null);
      assert.equal(await pairing.opened, true);
      pairing.send(pairFrame(issued.token));
      const paired = await pairing.take((frame) => frame.type === 'device:paired');
      const body = paired.payload as unknown as PairedPhone;
      factsOf(await pairPhone({ mode: 'usb' }, rig().deps));
      assert.equal(setAgentCap(6), 6);
      assert.deepEqual(storedDevices().map((entry) => entry.deviceId), [body.deviceId]);

      // The file is what it was after the bind, and the session in it is B's.
      assertSharedFileUnchanged(afterBind);
      assert.equal(readBridgeAuthState()?.sessionSecret, b.sessionSecret);
      assert.equal(readBridgeAuthState()?.allowedExtensionOrigin, ORIGIN_B);
      assert.equal(sharedText().includes(a.sessionSecret), false, 'session A was not written back');
    });
  });

  test('a device origin cannot become the extension origin', async () => {
    fresh();
    const record = device();
    const deviceOrigin = `fsb-device://${record.deviceId}`;
    const state = rotateBridgeSessionSecret();
    seedPhoneState([record]);
    const before = sharedFileSnapshot();

    // Upstream's bind refuses any origin that is not an extension's.
    assert.throws(() => bindAllowedExtensionOrigin(deviceOrigin), { message: 'Bridge pairing mismatch' });
    assertSharedFileUnchanged(before);

    // On a hub, a phone that also offers everything an extension proves
    // itself with is still a phone, and binds nothing.
    await withHub(async (hub) => {
      const phone = hub.dial(record.deviceId, [FSB_EXT_PROTOCOL, `fsb-auth.${state.sessionSecret}`]);
      assert.equal(await phone.opened, true);
      phone.send(authFrame(record));
      await phone.settle();
      const roster = hub.bridge.browserRoster ?? [];
      assert.deepEqual(roster.map((entry) => entry.kind), ['android']);
      assert.equal(roster[0].installInstanceId, record.deviceId);
      assert.equal(phone.socket.readyState, WebSocket.OPEN);
      assertSharedFileUnchanged(before);
      assert.equal(readBridgeAuthState()?.allowedExtensionOrigin, null);
    });

    // The browser helper's reader, given only what it uses: where home is,
    // and a way to read a private file.
    const asked: string[] = [];
    const dependencies = {
      environment: { HOME: homedir() },
      readPrivateFile: async (path: string) => {
        asked.push(path);
        return readFileSync(path, 'utf8');
      },
    } as unknown as NativeHostDaemonDependencies;
    // It answers an extension, so its refusals below are refusals.
    assert.deepEqual(
      await readNativeBootstrapCredential({ origin: `${ORIGIN_A}/`, dependencies }),
      { ok: true, pairingCode: `fsb-auth.${state.sessionSecret}` },
    );
    assert.deepEqual(asked, [getBridgeAuthPath()]);
    // A device origin as the caller is refused before the file is read.
    assert.deepEqual(
      await readNativeBootstrapCredential({ origin: `${deviceOrigin}/`, dependencies }),
      { ok: false, reason: 'extension_origin_mismatch' },
    );
    assert.deepEqual(asked, [getBridgeAuthPath()]);

    // A file that names a device origin as the bound one, with upstream's
    // five keys and every other value good, is not a pairing to either reader.
    const poisoned = { ...state, allowedExtensionOrigin: deviceOrigin };
    assert.deepEqual(Object.keys(poisoned), [...STOCK_KEYS]);
    writeShared(`${JSON.stringify(poisoned)}\n`);
    assert.equal(readBridgeAuthState(), null);
    assert.deepEqual(
      await readNativeBootstrapCredential({ origin: `${ORIGIN_A}/`, dependencies }),
      { ok: false, reason: 'bridge_session_unavailable' },
    );
    assert.equal(asked.length, 2);
  });

  test('with no browser pairing file, list_browsers lists a paired phone that is away', async () => {
    fresh();
    const away = device();
    seedPhoneState([away]);
    await withHub(async (hub) => {
      const result = await listBrowsers(hub.bridge, new AgentScope({ environment: {} }), NO_PROFILES);
      assert.deepEqual(result.otherDevices, [
        {
          browser: keyOf(away),
          kind: 'android',
          reason: 'not_connected',
          bindingExpiresAt: away.expiresAt,
          usage: 'It comes back by itself when the FSB app on the phone connects. If the owner unpaired it or pressed Kill in the FSB app, '
            + 'it will not: it has to pair again (pair_phone). A pairing that is no longer used is removed with: '
            + `node vendor/fsb/mcp/build/index.js pair --phone --forget ${keyOf(away)}`,
        },
      ]);
      assert.deepEqual(result.browsers, []);
    });
    assert.equal(existsSync(getBridgeAuthPath()), false);
  });

  test('the binding check before a send reads the phone file', async () => {
    fresh();
    const record = device();
    seedPhoneState([record]);
    setAgentCap(8);
    await withHub(async (hub) => {
      const phone = await hub.attach(record);
      const key = keyOf(record);
      assert.equal(hub.phones()[0].key, key);

      const call = hub.bridge.sendAndWait({ type: 'mcp:get-tabs', payload: {}, browser: key }, { timeout: 2_000 });
      call.catch(() => {});
      const frame = await phone.take((candidate) => candidate.type === 'mcp:get-tabs');
      assert.equal(frame.device, record.deviceId);
      phone.send({ id: frame.id, type: 'mcp:result', payload: { success: true, from: 'phone' } });
      assert.deepEqual(await call, { success: true, from: 'phone' });
      const sent = phone.frames.length;

      // The binding leaves the phone file, and the next send finds it gone.
      rewriteDevices((devices) => devices.filter((entry) => entry.deviceId !== record.deviceId));
      await assert.rejects(
        hub.bridge.sendAndWait({ type: 'mcp:get-dom', payload: {}, browser: key }, { timeout: 2_000 }),
        (error: unknown) => {
          const refused = error as BrowserNotConnectedError;
          assert.equal(refused.message, 'browser_not_connected');
          assert.equal(refused.code, 'BROWSER_NOT_CONNECTED');
          assert.equal(refused.browser, key);
          return true;
        },
      );
      assert.deepEqual(await phone.whenClosed(), { code: 1008, reason: 'Pairing ended' });
      assert.equal(phone.frames.length, sent, 'nothing was sent after the binding was removed');
    });
    assert.equal(existsSync(getBridgeAuthPath()), false);
  });

  test('the Wi-Fi listener checks a secret against the phone file', async () => {
    fresh();
    const record = device();
    seedPhoneState([record]);
    await withHub(async (hub) => {
      const listener = new LanListener({ hub: hub.bridge });
      await listener.start({ host: '127.0.0.1', port: 0 });
      try {
        const url = `ws://127.0.0.1:${listener.listeningPort()}`;
        // The listener finds the device by its secret. Its sockets carry no Origin.
        const phone = hub.open(url);
        assert.equal(await phone.opened, true);
        phone.send({ id: 'auth', type: 'device:auth', payload: { secret: record.secret } });
        await phone.settle();
        assert.equal(hub.phones().length, 1);
        assert.equal(hub.phones()[0].installInstanceId, record.deviceId);
        assert.equal(hub.phones()[0].link, 'wifi');
        assert.equal(phone.socket.readyState, WebSocket.OPEN);

        const stranger = hub.open(url);
        assert.equal(await stranger.opened, true);
        stranger.send({
          id: 'auth',
          type: 'device:auth',
          payload: { secret: randomBytes(32).toString('base64url') },
        });
        assert.deepEqual(await stranger.whenClosed(), { code: 1008, reason: 'Pairing token rejected' });
        assert.deepEqual(stranger.frames, []);
        assert.equal(hub.phones().length, 1);
      } finally {
        await listener.close();
      }
    });
    assert.equal(existsSync(getBridgeAuthPath()), false);
  });

  test('a held phone outlives the writes a stock server makes to the browser pairing file', async () => {
    fresh();
    // The session a server made when it started, and one paired phone.
    resetBridgePairing();
    const record = device();
    seedPhoneState([record]);
    setAgentCap(8);
    const key = keyOf(record);
    const phoneText = readFileSync(phoneFilePath(), 'utf8');

    // A hub that is not this build's bridge: a socket server that welcomes
    // one relay and knows nothing of phones.
    const standIn = new WebSocketServer({ host: '127.0.0.1', port: 0 });
    await new Promise<void>((resolve) => standIn.once('listening', () => resolve()));
    const hubPort = (standIn.address() as { port: number }).port;
    const sockets: WebSocket[] = [];
    const accepted = new Promise<Peer>((resolve) => {
      standIn.once('connection', (socket) => {
        sockets.push(socket);
        resolve(new Peer(socket));
      });
    });
    // This build's server beside it: the port is taken, so it joins as a relay.
    const own = new WebSocketBridge({ port: hubPort });
    const listener = new LanListener({ hub: own });
    try {
      const connected = own.connect();
      const hubSide = await accepted;
      const hello = await hubSide.take((frame) => frame.type === 'relay:hello');
      hubSide.send({
        type: 'relay:welcome',
        instanceId: hello.instanceId,
        hubInstanceId: 'stand-in-hub',
        extensionConnected: false,
        relayCount: 1,
        lastExtensionHeartbeatAt: null,
        lastDisconnectReason: null,
        browsers: [],
      });
      await connected;
      assert.equal(own.currentMode, 'relay');

      await listener.start({ host: '127.0.0.1', port: 0 });
      const url = `ws://127.0.0.1:${listener.listeningPort()}`;
      const dial = (): Peer => {
        const socket = new WebSocket(url);
        sockets.push(socket);
        return new Peer(socket);
      };
      const phone = dial();
      assert.equal(await phone.opened, true);
      phone.send({ id: 'auth', type: 'device:auth', payload: { secret: record.secret } });
      await phone.settle();
      assert.equal(own.isConnectedTo(key), true, 'the phone is held by the bridge whose listener it dialled');

      // What a stock server writes to the browser pairing file: a new session
      // at a serve start, a pair --reset, and the bind of the extension that
      // attaches next. Each is upstream's own text.
      const rotated = rotateBridgeSessionSecret();
      const reset = resetBridgePairing();
      const bound = bindAllowedExtensionOrigin(ORIGIN_A);
      assert.notEqual(reset.sessionSecret, rotated.sessionSecret);
      assert.equal(bound.sessionSecret, reset.sessionSecret);
      assert.deepEqual(sharedKeys(), [...STOCK_KEYS]);
      assert.deepEqual(readBridgeAuthState(), bound);

      // None of them reached the phone file, the roster, or the socket.
      assert.equal(readFileSync(phoneFilePath(), 'utf8'), phoneText);
      assert.deepEqual(storedDevices(), [record]);
      assert.equal(own.isConnectedTo(key), true);
      assert.deepEqual(
        (own.browserRoster ?? []).map((entry) => [entry.key, entry.kind, entry.link]),
        [[key, 'android', 'wifi']],
      );
      assert.equal(phone.socket.readyState, WebSocket.OPEN);

      // A send reaches it, on its own socket.
      const call = own.sendAndWait({ type: 'mcp:get-tabs', payload: {}, browser: key }, { timeout: 2_000 });
      call.catch(() => {});
      const frame = await phone.take((candidate) => candidate.type === 'mcp:get-tabs');
      assert.equal(frame.device, record.deviceId);
      phone.send({ id: frame.id, type: 'mcp:result', payload: { success: true, from: 'phone' } });
      assert.deepEqual(await call, { success: true, from: 'phone' });
      await hubSide.settle();
      assert.equal(
        hubSide.frames.some((sent) => String(sent.type).startsWith('mcp:')),
        false,
        'the hub was sent nothing of the call',
      );

      // And a new socket authenticates with the secret that is stored.
      const [stored] = storedDevices();
      const again = dial();
      assert.equal(await again.opened, true);
      again.send({ id: 'auth', type: 'device:auth', payload: { secret: stored.secret } });
      await again.settle();
      assert.equal(again.socket.readyState, WebSocket.OPEN);
      assert.equal(own.isConnectedTo(key), true);
    } finally {
      own.disconnect();
      await listener.close().catch(() => {});
      for (const socket of sockets) socket.terminate();
      await new Promise<void>((resolve) => standIn.close(() => resolve()));
    }
  });

  test('a serve start on a browser pairing file that holds phone keys keeps the session and the bindings', () => {
    fresh();
    const record = device();
    const code: PairingTokenRecord = {
      token: randomBytes(32).toString('base64url'),
      exp: Date.now() + 60_000,
      dial: 'ws://127.0.0.1:7225',
    };
    const old = session(ORIGIN_A);
    const wide = wideText(old, { devices: [record], pairingTokens: [code], fsbAgentCap: 5 });

    // The two calls below are the ones the entry point gives a serve start.
    const entry = codeOf('index.ts');
    assert.match(entry, /prepareBridgeAuth: \(\) => \{\s*if \(!readBridgeAuthState\(\)\) rotateBridgeSessionSecret\(\);\s*\},/);

    // The control: those two calls on the file as it stands. Upstream's text
    // does not accept a file with more than its five keys, so it writes a new
    // session. The browser pairing is replaced, and the phone keys are gone
    // with nothing having moved them.
    writeShared(wide);
    assert.equal(readBridgeAuthState(), null);
    prepareBridgeAuth();
    const replaced = readBridgeAuthState();
    assert.ok(replaced);
    assert.notEqual(replaced.sessionSecret, old.sessionSecret);
    assert.notEqual(replaced.sessionId, old.sessionId);
    assert.equal(replaced.allowedExtensionOrigin, null);
    assert.deepEqual(sharedKeys(), [...STOCK_KEYS]);
    assert.equal(sharedText().includes(record.deviceId), false);
    assert.equal(existsSync(phoneFilePath()), false);

    // The same file again, with the call main() makes first.
    writeShared(wide);
    rmSync(phoneFilePath(), { force: true });
    const lines = collectingStderr(() => migratePhoneStateAtStart());
    prepareBridgeAuth();

    // The session is the one the file held, in upstream's five keys.
    const text = sharedText();
    assert.deepEqual(sharedKeys(), [...STOCK_KEYS]);
    assert.deepEqual(JSON.parse(text), old);
    assert.deepEqual(readBridgeAuthState(), old);
    assert.equal(text.endsWith('\n'), true);
    assert.equal(text.endsWith('\n\n'), false);
    assert.equal(text.trimEnd().includes('\n'), false, 'one line and one newline');
    // The device, the code, and the cap are in the phone file.
    assert.deepEqual(phoneFile(), { version: 1, devices: [record], pairingTokens: [code], fsbAgentCap: 5 });
    assert.deepEqual(storedDevices(), [record]);
    assert.deepEqual(storedCodes(), [code]);
    // One line said so, with counts and nothing else of what was moved.
    assert.equal(lines.length, 1);
    assert.equal(lines[0].endsWith('\n'), true);
    const said = MOVED_LINE.exec(lines[0].trimEnd());
    assert.ok(said, lines[0]);
    assert.deepEqual([said[1], said[2]], ['1', '1']);
  });

  test('in index.ts the migration is called before the command dispatch and before anything reads the browser pairing file', () => {
    const code = codeOf('index.ts');
    const count = (needle: string): number => code.split(needle).length - 1;

    // Imported once and called once, with the rule that reads its answer.
    assert.equal(count("import { migratePhoneStateAtStart, phoneStateRefusesStart } from './phone/phone-auth.js';"), 1);
    assert.equal(count('migratePhoneStateAtStart('), 1);

    // The call is in main(), after the arguments are read and before the dispatch.
    assert.equal(count('async function main('), 1);
    assert.equal(count('parseArgs(process.argv.slice(2))'), 1);
    assert.equal(count('switch (command)'), 1);
    const mainStart = code.indexOf('async function main(');
    const mainEnd = code.indexOf('\n}\n', mainStart);
    const parse = code.indexOf('parseArgs(process.argv.slice(2))');
    const call = code.indexOf('migratePhoneStateAtStart(');
    const dispatch = code.indexOf('switch (command)');
    assert.ok(mainStart >= 0 && mainEnd > mainStart);
    assert.ok(mainStart < parse && parse < call && call < dispatch && dispatch < mainEnd);
    // It is the statement that follows the one that reads the arguments, and
    // its answer is kept for the start rule.
    assert.match(
      code,
      /const \{ command, flags \} = parseArgs\(process\.argv\.slice\(2\)\);\n\s*const phoneState = migratePhoneStateAtStart\(\);\n/,
    );
    // That answer is asked about once, before the dispatch: serve and http do
    // not start while phone keys are still in the shared file.
    assert.equal(count('if (phoneStateRefusesStart(command, phoneState)) {'), 1);
    const refusal = code.indexOf('if (phoneStateRefusesStart(command, phoneState)) {');
    assert.ok(call < refusal && refusal < dispatch);
    assert.match(code.slice(refusal), /^if \(phoneStateRefusesStart\(command, phoneState\)\) \{\n\s*process\.exitCode = 1;\n\s*return;\n\s*\}/);

    // Nothing before it in main() reads or writes the browser pairing file,
    // or makes what would.
    const before = code.slice(mainStart, call);
    for (const name of [
      'readBridgeAuthState(',
      'rotateBridgeSessionSecret(',
      'resetBridgePairing(',
      'new WebSocketBridge(',
      'createRuntime(',
      'startServeDelegation(',
    ]) {
      assert.equal(before.includes(name), false, name);
    }

    // Every command that reads the file is reached from the dispatch, once.
    for (const name of [
      'await runStdioServer(',
      'await runHttpMode(',
      'await runStatus(',
      'await runDoctor(',
      'await runPair(',
      'await runWaitForExtension(',
    ]) {
      assert.equal(count(name), 1, name);
      assert.ok(code.indexOf(name) > call, name);
      assert.ok(code.indexOf(name) < mainEnd, name);
    }

    // main() is started once, by the last statement of the file.
    assert.equal(count('main().catch('), 1);
    const tail = code.slice(code.indexOf('main().catch(')).trimEnd().split('\n');
    assert.equal(tail.at(-1), '});');
    assert.equal(tail.slice(1, -1).every((line) => /^\s+\S/.test(line)), true);

    // Nothing reads the file when the module is imported: no call at column 0.
    assert.deepEqual(
      code.split('\n').filter((line) => /^\S/.test(line) && line.includes('readBridgeAuthState(')),
      [],
    );
  });

  test('a stdio start with --no-lan has migrated before its bridge exists, so the extension is authorized at once', async () => {
    fresh();
    const record = device();
    const old = session(null);
    const wide = wideText(old, { devices: [record] });

    // The control: the same start with no call first. With --no-lan nothing
    // reads phone state, so nothing moves the phone keys, the file reads as
    // no session, and the extension is let in with no authority.
    writeShared(wide);
    await countingPhoneFileLooks(async (looks) => {
      await withHub(async (hub) => {
        const lan = startPhoneLanWhenNeeded(hub.bridge, { noLan: true });
        try {
          assert.equal(lan.handle(), null);
          await hub.attachExtension(ORIGIN_A, INSTALL_A, old.sessionSecret);
          assert.equal(browserOf(hub, INSTALL_A).authorized, false);
          assert.equal(sharedText(), wide);
          assert.equal(looks(), 0);
        } finally {
          await lan.close();
        }
      });
    });

    // The start as main() makes it: the call, and only then the bridge.
    writeShared(wide);
    rmSync(phoneFilePath(), { force: true });
    const lines = collectingStderr(() => migratePhoneStateAtStart());
    assert.equal(lines.length, 1);
    await countingPhoneFileLooks(async (looks) => {
      await withHub(async (hub) => {
        const lan = startPhoneLanWhenNeeded(hub.bridge, { noLan: true });
        try {
          assert.equal(lan.handle(), null);
          await hub.attachExtension(ORIGIN_A, INSTALL_A, old.sessionSecret);
          assert.equal(browserOf(hub, INSTALL_A).authorized, true);
          // Nothing between the call and the extension's upgrade read phone state.
          assert.equal(looks(), 0);

          const now = readBridgeAuthState();
          assert.deepEqual(now, { ...old, allowedExtensionOrigin: ORIGIN_A });
          assert.deepEqual(sharedKeys(), [...STOCK_KEYS]);
          assert.deepEqual(storedDevices(), [record]);
          // That last read is one the count sees, so the zero above is a zero.
          assert.ok(looks() > 0);
        } finally {
          await lan.close();
        }
      });
    });
  });

  test('pair --phone on a machine whose browser pairing file holds phone keys moves them and leaves the session as it was', async () => {
    fresh();
    const record = device();
    const old = session(ORIGIN_A);
    writeShared(wideText(old, { devices: [record] }));

    const { status, stdout, stderr } = await runChild(['src/index.ts', 'pair', '--phone', '--usb'], homedir());
    assert.equal(status, 0, stderr);
    assert.match(stdout, /FSB device pairing over USB\. This code expires in 60 seconds and works once\./);

    // The session is as it was, in upstream's five keys.
    assert.deepEqual(sharedKeys(), [...STOCK_KEYS]);
    assert.deepEqual(JSON.parse(sharedText()), old);
    assert.deepEqual(readBridgeAuthState(), old);

    // The phone file holds the old device and the new code.
    const stored = phoneFile();
    assert.ok(stored);
    assert.deepEqual(stored.devices, [record]);
    const codes = stored.pairingTokens as PairingTokenRecord[];
    assert.equal(codes.length, 1);
    assert.equal(codes[0].dial, 'ws://127.0.0.1:7225');

    // One line names the phone file. Only the call at the start of main()
    // writes it, so main() ran that call.
    const naming = stderr.split('\n').filter((line) => line.includes('phone-auth.json'));
    assert.equal(naming.length, 1, stderr);
    const said = MOVED_LINE.exec(naming[0]);
    assert.ok(said, naming[0]);
    assert.deepEqual([said[1], said[2]], ['1', '0']);

    // Nothing that is stored was printed.
    for (const value of [old.sessionSecret, old.sessionId, record.secret, record.deviceId, codes[0].token]) {
      assert.equal(stdout.includes(value), false);
      assert.equal(stderr.includes(value), false);
    }
  });

  test('a server that starts on a machine whose browser pairing file holds a phone binding moves it and opens the listener', async () => {
    // A process of its own, with a home of its own, that does not start in
    // main(): the move is made by the first read of phone state, which is the
    // look that decides whether the listener opens.
    const home = mkdtempSync(join(tmpdir(), 'fsb-shared-file-'));
    const source = (name: string): string => new URL(`../src/${name}`, import.meta.url).href;
    const script = `
      const { randomBytes } = await import('node:crypto');
      const { mkdirSync, readFileSync, writeFileSync } = await import('node:fs');
      const { homedir } = await import('node:os');
      const { join } = await import('node:path');
      const [bridgeUrl, lanUrl] = process.argv.slice(-2);
      const { WebSocketBridge } = await import(bridgeUrl);
      const { startPhoneLanWhenNeeded, probeListener } = await import(lanUrl);
      const directory = join(homedir(), '.fsb');
      const shared = join(directory, 'bridge-auth.json');
      const sessionKeys = ['version', 'allowedExtensionOrigin', 'sessionSecret', 'sessionId', 'rotatedAt'];
      mkdirSync(directory, { recursive: true, mode: 0o700 });
      writeFileSync(shared, JSON.stringify({
        devices: [{
          deviceId: randomBytes(16).toString('base64url'),
          secret: randomBytes(32).toString('base64url'),
          expiresAt: Date.now() + 24 * 60 * 60 * 1000,
        }],
        version: 1,
        allowedExtensionOrigin: null,
        sessionSecret: randomBytes(32).toString('base64url'),
        sessionId: randomBytes(16).toString('base64url'),
        rotatedAt: Date.now(),
      }), { mode: 0o600 });
      const before = JSON.parse(readFileSync(shared, 'utf8'));

      const lan = startPhoneLanWhenNeeded(new WebSocketBridge({ port: 0 }), {
        port: 0,
        host: '127.0.0.1',
        log: () => {},
      });
      const handle = lan.handle();
      let listening = false;
      if (handle) {
        await handle.settled;
        listening = handle.port() > 0 && await probeListener(handle.port());
      }
      await lan.close();

      const after = JSON.parse(readFileSync(shared, 'utf8'));
      const phone = JSON.parse(readFileSync(join(directory, 'phone-auth.json'), 'utf8'));
      console.log(JSON.stringify({
        homeIsItsOwn: homedir() === process.env.FSB_TEST_PAIRING_DIRECTORY,
        started: handle !== null,
        listening,
        sharedKeys: Object.keys(after),
        sessionKept: sessionKeys.every((key) => after[key] === before[key]),
        phoneKeys: Object.keys(phone),
        bindingMoved: phone.devices.length === 1
          && phone.devices[0].deviceId === before.devices[0].deviceId
          && phone.devices[0].secret === before.devices[0].secret
          && phone.devices[0].expiresAt === before.devices[0].expiresAt,
      }));
    `;
    try {
      const { status, stdout, stderr } = await runChild(
        ['--input-type=module', '-e', script, source('bridge.ts'), source('phone/lan-start.ts')],
        home,
      );
      assert.equal(status, 0, stderr);
      const printed = stdout.trim().split('\n');
      assert.equal(printed.length, 1, stdout);
      assert.deepEqual(JSON.parse(printed[0]), {
        homeIsItsOwn: true,
        started: true,
        listening: true,
        sharedKeys: [...STOCK_KEYS],
        sessionKept: true,
        phoneKeys: ['version', 'devices', 'pairingTokens'],
        bindingMoved: true,
      });
    } finally {
      rmSync(home, { recursive: true, force: true });
    }
  });

  test('no source file on the phone path can write the browser pairing file', () => {
    const files = sourceFiles();
    assert.ok(files.includes('bridge-auth.ts'));
    assert.ok(files.includes(join('phone', 'phone-auth.ts')));
    assert.ok(files.includes('lan-listener.ts'));
    const phoneFiles = files.filter((file) => file.startsWith(`phone${sep}`));
    assert.ok(phoneFiles.length > 10);

    // What kept a session or a copy of phone state beside the file is gone from every source file.
    const gone = [
      'saveBridgeAuthState',
      'rememberLocalDevice',
      'rememberLocalToken',
      'forgetLocalToken',
      'localDevices',
      'localTokens',
      'localSession',
      'pinSession',
      'memoryTokens',
    ];
    for (const file of files) {
      const code = codeOf(file);
      for (const name of gone) assert.equal(code.includes(name), false, `${file} names ${name}`);
    }

    // Nothing on the phone path names one of upstream's three writers.
    const writers = ['rotateBridgeSessionSecret', 'resetBridgePairing', 'bindAllowedExtensionOrigin'];
    for (const file of [...phoneFiles, 'lan-listener.ts']) {
      const code = codeOf(file);
      for (const name of writers) assert.equal(code.includes(name), false, `${file} names ${name}`);
    }
    // And the names are the right ones: upstream's file exports all three.
    for (const name of writers) assert.ok(codeOf('bridge-auth.ts').includes(`export function ${name}(`), name);

    // One file under src/phone imports from bridge-auth.js, and it imports the path alone.
    const importing = [...phoneFiles, 'lan-listener.ts'].filter((file) => /bridge-auth\.js['"]/.test(codeOf(file)));
    assert.deepEqual(importing, [join('phone', 'phone-auth.ts')]);
    const phoneAuth = codeOf(join('phone', 'phone-auth.ts'));
    const imports = [...phoneAuth.matchAll(/import\s+([^;]*?)\s+from\s+'([^']*bridge-auth\.js)'/g)];
    assert.equal(imports.length, 1);
    assert.equal(imports[0][1], '{ getBridgeAuthPath }');
    assert.equal(imports[0][2], '../bridge-auth.js');
    assert.equal(phoneAuth.split("bridge-auth.js'").length - 1, 1);
  });
});
