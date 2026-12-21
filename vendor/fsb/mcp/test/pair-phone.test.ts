import './bridge-test-home.js';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs, {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  symlinkSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { createRequire, syncBuiltinESMExports } from 'node:module';
import { homedir, tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { describe, mock, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import WebSocket from 'ws';
import { WebSocketBridge } from '../src/bridge.js';
import { LanListener, type ListenerStartOptions } from '../src/lan-listener.js';
import { loadOrCreateLanIdentity } from '../src/phone/lan-identity.js';
import {
  phoneLanFor,
  probeListener,
  startPhoneCable,
  startPhoneCableWhenNeeded,
  startPhoneLanWhenNeeded,
  startPhoneListeners,
  type PhoneLanController,
  type PhoneLanHandle,
} from '../src/phone/lan-start.js';
import {
  consumePairingToken,
  issuePairingToken,
  onPairingTokenConsumed,
  pairingQrText,
  renderTerminal,
  voidPairingToken,
  type PairingPayload,
} from '../src/phone/pair-qr.js';
import {
  PAIRING_IMAGE_OPTIONS,
  PAIR_PHONE_DESCRIPTION,
  pairPhone,
  registerPairPhoneTool,
  type PairPhoneDeps,
  type PairPhoneResult,
} from '../src/phone/pair-tool.js';
import { createRuntime } from '../src/runtime.js';
import { TOOL_ANNOTATIONS, annotateTools } from '../src/tools/annotations.js';
import { phoneFilePath, seedPhoneState, storedCodes, storedDevices } from './phone-state.js';

// pair_phone, the tool an agent calls to pair a phone from chat. Every test
// uses the redirected home, a stand-in for adb, a stated answer for this
// computer's address, and a listener controller of its own: the real adb is
// never run, and the real Wi-Fi port is never opened or asked about.

const require = createRequire(import.meta.url);
const QRCode = require('qrcode') as {
  toBuffer: (text: string, options: { type: 'png'; scale?: number; margin?: number }) => Promise<Buffer>;
  toString: (
    text: string,
    options: { type: 'terminal'; small?: boolean } | { type: 'utf8'; errorCorrectionLevel?: 'M' },
  ) => Promise<string>;
};

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const IMAGE_NAME = /^pair-[0-9a-f]{16}\.png$/;
const WIFI_ADDRESS = '192.168.1.23';
// The phone's own port 7225 to the cable listener on this computer, never to the hub.
const ADB_REVERSE = ['reverse', 'tcp:7225', 'tcp:7228'];
// Open world: the tool can open a listener on the local network, changes adb
// state, and issues a credential an outside device redeems.
const OWN_HINTS = { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true };

type Frame = Record<string, unknown>;

interface Timer {
  run: () => void;
  delayMs: number;
  cancelled: boolean;
}

interface Rig {
  deps: PairPhoneDeps;
  adbCalls: string[][];
  timers: Timer[];
  clock: { value: number };
  /** The ports the call asked about, through the rig's own probe, which says each is answered. */
  probes: number[];
}

interface Info {
  expiresAt: number;
  mode: string;
  address: string;
  path: string;
}

// Each rig has a clock of its own, ten minutes on from the one before, so the
// code a call issued is told apart from every other by when it runs out.
let epoch = 1_900_000_000_000;

/**
 * A stand-in for a listener controller. Each time the listener is asked for,
 * by ensure() or by claim(), `ask` answers. A claim it hands out holds nothing
 * open and its release does nothing.
 */
function standIn(ask: () => PhoneLanHandle | null): PhoneLanController {
  let current: PhoneLanHandle | null = null;
  const ensure = (): PhoneLanHandle | null => {
    current = ask();
    return current;
  };
  return {
    ensure,
    claim() {
      const handle = ensure();
      return handle ? { handle, release: async () => {} } : null;
    },
    handle: () => current,
    close: async () => {},
  };
}

/** A handle said to be listening. The real port is never opened. */
function upHandle(): PhoneLanHandle {
  return { settled: Promise.resolve(), port: () => 0, close: async () => {} };
}

// A test that does not expect the Wi-Fi listener to be asked for fails loudly
// if it is, and so can never reach the real port.
const NO_LISTENER: PhoneLanController = standIn(() => {
  throw new Error('this test did not expect the Wi-Fi listener to be asked for');
});

/** A cable controller whose listener is said to be up. The real cable port is never opened or asked about. */
function cableUp(): PhoneLanController {
  const handle = upHandle();
  return standIn(() => handle);
}

function rig(overrides: Partial<PairPhoneDeps> = {}): Rig {
  const adbCalls: string[][] = [];
  const timers: Timer[] = [];
  const probes: number[] = [];
  epoch += 10 * 60_000;
  const clock = { value: epoch };
  const deps: PairPhoneDeps = {
    bridge: {} as WebSocketBridge,
    adb: async (args) => {
      adbCalls.push(args);
      return '';
    },
    pickAddress: async () => null,
    now: () => clock.value,
    lan: NO_LISTENER,
    cable: cableUp(),
    // No real port on this computer is asked about.
    probe: async (port) => {
      probes.push(port);
      return true;
    },
    schedule: (run, delayMs) => {
      const timer = { run, delayMs, cancelled: false };
      timers.push(timer);
      return () => {
        timer.cancelled = true;
      };
    },
    ...overrides,
  };
  return { deps, adbCalls, timers, clock, probes };
}

/** A controller whose listener is said to be up, with a count of how often it was asked for. */
function listenerUp(): { controller: PhoneLanController; asked: () => number } {
  let asked = 0;
  const handle = upHandle();
  return {
    controller: standIn(() => {
      asked += 1;
      return handle;
    }),
    asked: () => asked,
  };
}

function wifiRig(overrides: Partial<PairPhoneDeps> = {}): Rig & { probed: number[]; asked: () => number } {
  const probed: number[] = [];
  const { controller, asked } = listenerUp();
  const made = rig({
    pickAddress: async () => WIFI_ADDRESS,
    lan: controller,
    probe: async (port) => {
      probed.push(port);
      return true;
    },
    ...overrides,
  });
  return { ...made, probed, asked };
}

function pairingDirectory(): string {
  return join(homedir(), '.fsb', 'pairing');
}

function images(): string[] {
  try {
    return readdirSync(pairingDirectory()).filter((name) => name.startsWith('pair-')).sort();
  } catch {
    return [];
  }
}

function infoOf(result: PairPhoneResult): Info {
  assert.notEqual(result.isError, true, JSON.stringify(result.content));
  assert.equal(result.content.length, 3, 'three blocks');
  const block = result.content[1];
  assert.equal(block.type, 'text');
  return JSON.parse((block as { text: string }).text) as Info;
}

function refusalOf(result: PairPhoneResult): string {
  assert.equal(result.isError, true, 'an error result');
  assert.equal(result.content.length, 1, 'one block');
  const block = result.content[0];
  assert.equal(block.type, 'text');
  return (block as { text: string }).text;
}

function imageOf(result: PairPhoneResult): Buffer {
  const block = result.content[0];
  assert.equal(block.type, 'image');
  return Buffer.from((block as { data: string }).data, 'base64');
}

/** The stored record of the code a call issued, found by when it runs out. */
function codeFor(info: Info): { token: string; exp: number; dial: string } {
  const matches = storedCodes().filter((entry) => entry.exp === info.expiresAt);
  assert.equal(matches.length, 1, 'the call stored one code');
  return matches[0];
}

/** What the phone reads from the code, rebuilt as pair --phone builds it. */
function payloadFor(info: Info, extra: { purpose: PairingPayload['purpose']; fp?: string }): PairingPayload {
  const code = codeFor(info);
  return {
    v: 1,
    purpose: extra.purpose,
    token: code.token,
    exp: code.exp,
    dial: code.dial,
    ...(extra.fp ? { fp: extra.fp } : {}),
  };
}

/** Runs something with everything written to stderr collected instead of shown. */
function collectingStderr<T>(run: () => T): { value: T; lines: string[] } {
  const lines: string[] = [];
  const consoleError = console.error;
  const write = process.stderr.write;
  console.error = (...parts: unknown[]) => {
    lines.push(parts.map(String).join(' '));
  };
  process.stderr.write = ((chunk: unknown) => {
    lines.push(String(chunk));
    return true;
  }) as typeof process.stderr.write;
  try {
    return { value: run(), lines };
  } finally {
    console.error = consoleError;
    process.stderr.write = write;
  }
}

type ListedTool = {
  name: string;
  title?: string;
  description?: string;
  inputSchema: { properties?: Record<string, { enum?: string[] }>; required?: string[] };
  annotations?: Record<string, unknown>;
};

/** What an MCP client is told about a server's tools, and a way to call them. */
async function withClient(
  server: McpServer,
  fn: (client: Client, tools: ListedTool[]) => Promise<void>,
): Promise<void> {
  const client = new Client({ name: 'pair-phone-test', version: '1' });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  await server.connect(serverTransport);
  await client.connect(clientTransport);
  try {
    await fn(client, (await client.listTools()).tools as unknown as ListedTool[]);
  } finally {
    await client.close();
    await server.close();
  }
}

function toolNamed(tools: ListedTool[], name: string): ListedTool {
  const tool = tools.find((candidate) => candidate.name === name);
  assert.ok(tool, `${name} is advertised`);
  return tool;
}

function hintsOf(tool: ListedTool): Record<string, unknown> {
  const { readOnlyHint, destructiveHint, idempotentHint, openWorldHint } = tool.annotations ?? {};
  return { readOnlyHint, destructiveHint, idempotentHint, openWorldHint };
}

function sourceOf(name: string): string {
  return readFileSync(new URL(`../src/${name}`, import.meta.url), 'utf8');
}

describe('pair_phone', { concurrency: false }, () => {
  test('over the cable it returns an image, four facts, and a text code', async () => {
    const made = rig();
    const result = await pairPhone({}, made.deps);

    assert.equal(result.isError, undefined);
    assert.equal(result.content.length, 3);

    const [image, facts, text] = result.content;
    assert.equal(image.type, 'image');
    assert.equal((image as { mimeType: string }).mimeType, 'image/png');
    const png = imageOf(result);
    assert.deepEqual(png.subarray(0, 8), PNG_SIGNATURE, 'the image starts with the PNG signature');
    // A phone reads the code off a computer screen. At qrcode's default of 4
    // pixels a module the image was 260 pixels wide, and a phone held where
    // its camera could focus never read it. The IHDR width is at byte 16.
    assert.ok(png.readUInt32BE(16) >= 500, 'the image is at least 500 pixels wide');

    assert.equal(facts.type, 'text');
    const info = infoOf(result);
    assert.deepEqual(Object.keys(info).sort(), ['address', 'expiresAt', 'mode', 'path']);
    assert.equal(info.expiresAt, made.clock.value + 60_000, 'the code lasts 60 seconds');
    assert.equal(info.mode, 'usb');
    assert.equal(info.address, '127.0.0.1:7225');

    assert.equal(text.type, 'text');
    const qr = (text as { text: string }).text;
    assert.ok(qr.trim().length > 0, 'the text code is not empty');

    // With no address on the local network and no mode asked for, the cable is used.
    assert.deepEqual(made.adbCalls, [ADB_REVERSE], 'adb was asked for the one reverse and nothing else');
    assert.equal(codeFor(info).dial, 'ws://127.0.0.1:7225');

    // The image and the text carry what pair --phone --usb prints: the same
    // payload. The text is the block-character rendering, not either terminal one.
    const payload = payloadFor(info, { purpose: 'fsb-device-pair' });
    assert.deepEqual(png, await QRCode.toBuffer(pairingQrText(payload), PAIRING_IMAGE_OPTIONS));
    assert.equal(qr, await QRCode.toString(pairingQrText(payload), { type: 'utf8', errorCorrectionLevel: 'M' }));
    assert.notEqual(qr, await QRCode.toString(pairingQrText(payload), { type: 'terminal', small: true }));
    assert.notEqual(qr, await QRCode.toString(pairingQrText(payload), { type: 'terminal' }));
  });

  for (const mode of ['usb', 'wifi'] as const) {
    test(`the ${mode} text code holds no escape or other control byte, only line feeds`, async () => {
      const made = mode === 'usb' ? rig() : wifiRig();
      const result = await pairPhone({ mode }, made.deps);
      assert.equal(result.isError, undefined);
      assert.equal(infoOf(result).mode, mode);

      const block = result.content[2] as { type: string; text: string };
      assert.equal(block.type, 'text');
      const bytes = Buffer.from(block.text, 'utf8');
      assert.equal(bytes.filter((byte) => byte === 0x1b).length, 0, 'no ESC byte');
      const control = [...bytes].filter((byte) => (byte < 0x20 && byte !== 0x0a) || byte === 0x7f);
      assert.deepEqual(control, [], 'no byte below 0x20 other than a line feed, and no DEL');
      assert.ok(!block.text.includes('['), 'no bracket run a stripped colour code would leave');

      // It is still a code: rows of equal width made only of the four block characters.
      const rows = block.text.split('\n');
      assert.ok(rows.length > 10, 'more than ten rows');
      const width = [...rows[0]].length;
      assert.ok(width > 20, 'each row is wider than twenty characters');
      for (const row of rows) {
        assert.equal([...row].length, width, 'every row is the same width');
        assert.match(row, /^[ ▀▄█]+$/, 'only spaces and the upper, lower and full blocks');
      }
    });
  }

  test('the image is saved where only its owner can read it, under a name that says nothing', async () => {
    const made = rig();
    const result = await pairPhone({}, made.deps);
    const info = infoOf(result);

    assert.equal(dirname(info.path), pairingDirectory());
    assert.ok(existsSync(info.path), 'the image is on disk');
    assert.deepEqual(readFileSync(info.path), imageOf(result), 'the file is the image the result carries');
    assert.equal(statSync(info.path).mode & 0o777, 0o600);
    assert.equal(statSync(pairingDirectory()).mode & 0o777, 0o700);

    const name = basename(info.path);
    assert.match(name, IMAGE_NAME);
    const { token } = codeFor(info);
    for (let start = 0; start + 5 <= token.length; start += 1) {
      assert.equal(name.includes(token.slice(start, start + 5)), false, 'no part of the code is in the name');
    }
    assert.equal((result.content[1] as { text: string }).text.includes(token), false, 'the facts do not spell the code out');
  });

  test('the code works once, and its image goes the moment it is used', async () => {
    const made = rig();
    const info = infoOf(await pairPhone({}, made.deps));
    const { token } = codeFor(info);
    assert.ok(existsSync(info.path));

    const first = consumePairingToken({ token, now: made.clock.value + 1_000, transport: 'hub' });
    assert.equal(first.ok, true, 'the code pairs a phone');
    assert.equal(existsSync(info.path), false, 'the image is gone straight after');
    assert.equal(made.timers[0].cancelled, true, 'and its timer with it');

    const second = consumePairingToken({ token, now: made.clock.value + 2_000, transport: 'hub' });
    assert.equal(second.ok, false, 'the code does not work twice');
  });

  test('the image goes when the code runs out', async () => {
    const made = rig();
    const info = infoOf(await pairPhone({}, made.deps));
    const { token } = codeFor(info);

    assert.equal(made.timers.length, 1, 'one timer was set');
    assert.equal(made.timers[0].delayMs, 61_000, 'for one second after the code runs out');
    assert.ok(existsSync(info.path));

    made.clock.value = info.expiresAt + 1_000;
    made.timers[0].run();
    assert.equal(existsSync(info.path), false, 'the image is gone');
    assert.equal(consumePairingToken({ token, now: made.clock.value, transport: 'hub' }).ok, false, 'and the code no longer pairs');
  });

  test('with no timer handed in, the image still goes a second after the code runs out', async () => {
    // The timer the tool sets by itself, driven by a mocked setTimeout, and
    // the real clock.
    mock.timers.enable({ apis: ['setTimeout'] });
    try {
      const made = rig({ now: undefined, schedule: undefined });
      const info = infoOf(await pairPhone({}, made.deps));
      assert.ok(existsSync(info.path));
      mock.timers.tick(55_000);
      assert.ok(existsSync(info.path), 'still there while the code is good');
      mock.timers.tick(6_500);
      assert.equal(existsSync(info.path), false, 'gone after it has run out');
    } finally {
      mock.timers.reset();
    }
  });

  test('a second call cancels the first code and removes its image', async () => {
    const first = rig();
    const firstInfo = infoOf(await pairPhone({}, first.deps));
    const firstToken = codeFor(firstInfo).token;

    const second = rig();
    const secondInfo = infoOf(await pairPhone({}, second.deps));
    const secondToken = codeFor(secondInfo).token;

    assert.equal(existsSync(firstInfo.path), false, 'the first image is gone');
    assert.equal(first.timers[0].cancelled, true);
    assert.ok(existsSync(secondInfo.path));
    assert.deepEqual(images(), [basename(secondInfo.path)], 'one image is on disk');
    assert.equal(storedCodes().some((entry) => entry.token === firstToken), false, 'the first code is no longer stored');
    assert.equal(
      consumePairingToken({ token: firstToken, now: first.clock.value + 1_000, transport: 'hub' }).ok,
      false,
      'the first code is refused inside its 60 seconds',
    );
    assert.equal(consumePairingToken({ token: secondToken, now: second.clock.value + 1_000, transport: 'hub' }).ok, true);
  });

  test('two calls that arrive together leave one code live', async () => {
    const first = rig();
    const second = rig();
    const [firstResult, secondResult] = await Promise.all([
      pairPhone({}, first.deps),
      pairPhone({}, second.deps),
    ]);
    const firstInfo = infoOf(firstResult);
    const secondInfo = infoOf(secondResult);

    assert.equal(existsSync(firstInfo.path), false);
    assert.deepEqual(images(), [basename(secondInfo.path)]);
    const live = storedCodes().filter((entry) => entry.exp === firstInfo.expiresAt || entry.exp === secondInfo.expiresAt);
    assert.deepEqual(live.map((entry) => entry.exp), [secondInfo.expiresAt], 'only the later code is stored');
  });

  test('with an address on the local network and no mode, it pairs over Wi-Fi', async () => {
    const made = wifiRig();
    const result = await pairPhone({}, made.deps);
    const info = infoOf(result);

    assert.equal(info.mode, 'wifi');
    assert.ok(info.address.endsWith(':7227'));
    assert.equal(info.address, `${WIFI_ADDRESS}:7227`);
    const code = codeFor(info);
    assert.ok(code.dial.startsWith('wss://'), 'the phone is told to dial over TLS');
    assert.equal(code.dial, `wss://${WIFI_ADDRESS}:7227`);

    assert.equal(made.asked(), 1, 'the listener was asked for');
    assert.deepEqual(made.probed, [7227], 'and checked on its port');
    assert.deepEqual(made.adbCalls, [], 'adb is not used for Wi-Fi');

    // The code carries the fingerprint of this computer's listener, as pair --phone does.
    const payload = payloadFor(info, { purpose: 'fsb-device-lan', fp: loadOrCreateLanIdentity().fingerprint });
    assert.deepEqual(imageOf(result), await QRCode.toBuffer(pairingQrText(payload), PAIRING_IMAGE_OPTIONS));
    assert.equal(
      (result.content[2] as { text: string }).text,
      await QRCode.toString(pairingQrText(payload), { type: 'utf8', errorCorrectionLevel: 'M' }),
    );
  });

  test('mode usb is honoured when Wi-Fi is available', async () => {
    let asked = 0;
    const made = wifiRig({
      pickAddress: async () => {
        asked += 1;
        return WIFI_ADDRESS;
      },
    });
    const info = infoOf(await pairPhone({ mode: 'usb' }, made.deps));
    assert.equal(info.mode, 'usb');
    assert.equal(info.address, '127.0.0.1:7225');
    assert.deepEqual(made.adbCalls, [ADB_REVERSE]);
    assert.equal(asked, 0, 'the address is not looked up');
    assert.equal(made.asked(), 0, 'and the listener is not asked for');
  });

  test('over the cable the tunnel ends at the cable listener, which is asked for first, and nothing the caller sends reaches adb', async () => {
    const order: string[] = [];
    const handle = upHandle();
    const made = rig({
      cable: standIn(() => {
        order.push('cable listener');
        return handle;
      }),
      adb: async (args) => {
        order.push(`adb ${args.join(' ')}`);
        made.adbCalls.push(args);
        return '';
      },
    });
    // Arguments the schema would refuse, handed straight to the function.
    const loose = { mode: 'usb', serial: 'ABC123', args: ['reverse', 'tcp:7225', 'tcp:7225'], port: 7225 };
    const info = infoOf(await pairPhone(loose as unknown as { mode: 'usb' }, made.deps));

    assert.equal(info.mode, 'usb');
    assert.deepEqual(made.adbCalls, [['reverse', 'tcp:7225', 'tcp:7228']], 'one reverse, to the cable listener');
    assert.deepEqual(order, ['cable listener', 'adb reverse tcp:7225 tcp:7228'], 'the listener is asked for before the tunnel');
    // What the phone is told to dial has not changed: its own loopback at 7225.
    assert.equal(info.address, '127.0.0.1:7225');
    assert.equal(codeFor(info).dial, 'ws://127.0.0.1:7225');
  });

  test('over the cable, when nothing answers on the cable port, it issues nothing', async () => {
    const before = storedCodes().length;
    const order: string[] = [];
    const made = rig({
      adb: async (args) => {
        order.push('adb');
        made.adbCalls.push(args);
        return '';
      },
      probe: async (port) => {
        order.push(`probe ${port}`);
        return false;
      },
    });
    const text = refusalOf(await pairPhone({ mode: 'usb' }, made.deps));

    assert.match(text, /Nothing is listening on port 7228/);
    assert.match(text, /No code was issued/);
    assert.deepEqual(order, ['adb', 'probe 7228'], 'the cable port, after the tunnel is set up, and no other port');
    assert.ok(storedCodes().length <= before, 'no code was issued');
    assert.deepEqual(images(), [], 'no image was written');
    assert.equal(made.timers.length, 0);
  });

  test('over the cable the code is issued when the cable port answers, and only that port is asked about', async () => {
    for (const args of [{ mode: 'usb' as const }, {}]) {
      const made = rig();
      const info = infoOf(await pairPhone(args, made.deps));
      assert.equal(info.mode, 'usb');
      assert.deepEqual(made.probes, [7228]);
    }
  });

  test('a cable listener another server on this computer holds serves the code', async () => {
    // Another server holds the cable port. This server's controller waits for
    // it, so its own handle is not listening, and the port still answers.
    // Nothing is stored, and the controller keeps the call's clock.
    seedPhoneState([]);
    const holder = new WebSocketBridge({ port: 0 });
    const held = startPhoneCable(holder, { port: 0, log: () => {} });
    await held.settled;
    const port = held.port();
    assert.ok(port > 0);
    const bridge = new WebSocketBridge({ port: 0 });
    const made = rig({ bridge, cable: undefined, probe: async () => probeListener(port, '127.0.0.1') });
    const controller = startPhoneCableWhenNeeded(bridge, {
      port,
      log: () => {},
      retryMs: 60_000,
      now: () => made.clock.value,
    });
    try {
      const info = infoOf(await pairPhone({ mode: 'usb' }, made.deps));
      assert.equal(info.mode, 'usb');
      assert.equal(controller.handle()?.port(), 0, 'this server is waiting for the port');
    } finally {
      await controller.close();
      await held.close();
      holder.disconnect();
    }
  });

  test('in a server that set up no cable listener, usb runs no adb and issues nothing', async () => {
    const before = storedCodes().length;
    const bare = new WebSocketBridge({ port: 0 });
    const made = rig({ bridge: bare, cable: undefined });
    const text = refusalOf(await pairPhone({ mode: 'usb' }, made.deps));

    assert.match(text, /set up no cable listener/);
    assert.match(text, /No code was issued/);
    assert.deepEqual(made.adbCalls, [], 'no tunnel was set up');
    assert.ok(storedCodes().length <= before, 'no code was issued');
    assert.deepEqual(images(), []);
    assert.equal(made.timers.length, 0);
  });

  test('a usb call opens the cable listener of its own server', async () => {
    // A real controller on a port the system picks. No pairing or code is
    // stored, so it starts closed, as on a server with no phone. It keeps the
    // call's clock, so the code the call issues keeps it open afterwards.
    seedPhoneState([]);
    const bridge = new WebSocketBridge({ port: 0 });
    const made = rig({
      bridge,
      cable: undefined,
      probe: async () => probeListener(controller.handle()?.port() || 1, '127.0.0.1'),
    });
    const controller = startPhoneCableWhenNeeded(bridge, {
      port: 0,
      log: () => {},
      now: () => made.clock.value,
    });
    try {
      assert.equal(controller.handle(), null, 'nothing is listening before the call');
      const info = infoOf(await pairPhone({ mode: 'usb' }, made.deps));
      assert.equal(info.mode, 'usb');
      const handle = controller.handle();
      assert.ok(handle, 'the cable listener was started');
      assert.ok(handle.port() > 0, 'and is listening');
      assert.deepEqual(made.adbCalls, [ADB_REVERSE]);
    } finally {
      await controller.close();
    }
  });

  test('mode wifi with no address on the local network is refused and leaves nothing behind', async () => {
    const before = { codes: storedCodes().length, images: images() };
    const made = rig();
    const text = refusalOf(await pairPhone({ mode: 'wifi' }, made.deps));

    assert.match(text, /mode "usb"/);
    assert.deepEqual(made.adbCalls, [], 'it does not fall back to the cable by itself');
    assert.deepEqual(images(), [], 'no image was written');
    assert.ok(storedCodes().length <= before.codes, 'no code was issued');
    assert.equal(made.timers.length, 0);
  });

  test('when adb fails, it says what adb said and issues nothing', async () => {
    const before = storedCodes().length;
    const made = rig({
      adb: async () => {
        throw new Error(`error: no devices/emulators found\n${'x'.repeat(500)}`);
      },
    });
    const text = refusalOf(await pairPhone({ mode: 'usb' }, made.deps));

    assert.match(text, /no devices\/emulators found/);
    assert.equal(text.includes('\n'), false, 'adb is quoted on one line');
    assert.equal(text.includes('x'.repeat(200)), false, 'and cut to 200 characters');
    assert.ok(storedCodes().length <= before, 'no code was issued');
    assert.deepEqual(images(), [], 'no image was written');
    assert.equal(made.timers.length, 0);
  });

  test('an adb that never answers does not hold the call', { timeout: 10_000 }, async () => {
    const made = rig({ adb: () => new Promise(() => {}), adbTimeoutMs: 50 });
    const text = refusalOf(await pairPhone({ mode: 'usb' }, made.deps));
    assert.match(text, /did not answer/);
    assert.deepEqual(images(), []);

    // The next call is not stuck behind it.
    const info = infoOf(await pairPhone({}, rig().deps));
    assert.ok(existsSync(info.path));
  });

  test('an adb run that outlives the time limit is told to stop, and one that answers in time is not', { timeout: 10_000 }, async () => {
    const signals: (AbortSignal | undefined)[] = [];
    const slow = rig({
      adb: (_args, options) => {
        signals.push(options?.signal);
        return new Promise(() => {});
      },
      adbTimeoutMs: 50,
    });
    assert.match(refusalOf(await pairPhone({ mode: 'usb' }, slow.deps)), /did not answer/);
    assert.equal(signals.length, 1);
    assert.ok(signals[0] instanceof AbortSignal, 'the run was given a signal');
    assert.equal(signals[0].aborted, true, 'and it was aborted when the limit passed');

    const quick = rig({
      adb: async (_args, options) => {
        signals.push(options?.signal);
        return '';
      },
    });
    infoOf(await pairPhone({ mode: 'usb' }, quick.deps));
    assert.equal(signals.length, 2);
    assert.equal(signals[1]?.aborted, false, 'a run that answered is left alone');
  });

  test('with the listener turned off, it says --no-lan and issues nothing', async () => {
    const off: PhoneLanController = standIn(() => null);
    const made = wifiRig({ lan: off });
    const text = refusalOf(await pairPhone({}, made.deps));

    assert.match(text, /--no-lan/);
    assert.match(text, /mode "usb"/);
    assert.deepEqual(made.probed, [], 'the port is not asked about');
    assert.deepEqual(images(), []);
    assert.equal(made.timers.length, 0);
  });

  test('a server started with --no-lan refuses Wi-Fi through its own controller', async () => {
    const bridge = new WebSocketBridge({ port: 0 });
    const controller = startPhoneLanWhenNeeded(bridge, { noLan: true });
    try {
      const made = wifiRig({ bridge, lan: undefined });
      const text = refusalOf(await pairPhone({ mode: 'wifi' }, made.deps));
      assert.match(text, /--no-lan/);
      assert.equal(controller.handle(), null, 'nothing was opened');
    } finally {
      await controller.close();
    }
  });

  test('in a server that set up no Wi-Fi controller, or was started with --no-lan, the tool opens no listener and issues nothing', async () => {
    // Every listener's start is refused for the length of this test, so code
    // that wrongly opens one with its default options is caught here without
    // the real Wi-Fi port being bound.
    const asked: ListenerStartOptions[] = [];
    const realStart = LanListener.prototype.start;
    LanListener.prototype.start = async function refuse(options: ListenerStartOptions): Promise<void> {
      asked.push(options);
      throw Object.assign(new Error('this test lets nothing listen'), { code: 'ETESTREFUSED' });
    };
    try {
      const before = storedCodes().length;

      // The HTTP mode's bridge as it was: no controller made for it.
      const bare = new WebSocketBridge({ port: 0 });
      for (const mode of [undefined, 'wifi'] as const) {
        const made = wifiRig({ bridge: bare, lan: undefined });
        const text = refusalOf(await pairPhone(mode ? { mode } : {}, made.deps));
        assert.match(text, /set up no Wi-Fi listener/);
        assert.match(text, /No code was issued/);
        assert.match(text, /mode "usb"/);
        assert.deepEqual(made.probed, [], 'the port is not asked about');
        assert.deepEqual(made.adbCalls, [], 'it does not switch to the cable by itself');
      }
      assert.equal(phoneLanFor(bare).handle(), null);

      // serve --no-lan, as the entry point sets it up.
      const served = new WebSocketBridge({ port: 0 });
      // The cable listener is not what this test is about: its clock is far
      // enough on that no stored pairing or code counts, so it is not asked for.
      const listeners = startPhoneListeners(served, { noLan: true }, {
        cable: { port: 0, log: () => {}, now: () => Number.MAX_SAFE_INTEGER },
      });
      try {
        for (const mode of [undefined, 'wifi'] as const) {
          const made = wifiRig({ bridge: served, lan: undefined });
          const text = refusalOf(await pairPhone(mode ? { mode } : {}, made.deps));
          assert.match(text, /--no-lan/);
          assert.deepEqual(made.probed, []);
        }
        assert.equal(listeners.lan.handle(), null);
      } finally {
        await listeners.close();
      }

      assert.deepEqual(asked, [], 'no listener was started, on any port');
      assert.ok(storedCodes().length <= before, 'no code was issued');
      assert.deepEqual(images(), []);
    } finally {
      LanListener.prototype.start = realStart;
    }
  });

  test('when nothing answers on the Wi-Fi port, it issues nothing', async () => {
    const before = storedCodes().length;
    const made = wifiRig({ probe: async () => false });
    const text = refusalOf(await pairPhone({}, made.deps));

    assert.match(text, /Nothing is listening on port 7227/);
    assert.match(text, /mode "usb"/);
    assert.ok(storedCodes().length <= before, 'no code was issued');
    assert.deepEqual(images(), []);
    assert.deepEqual(made.adbCalls, [], 'it does not switch to the cable by itself');
  });

  test('a Wi-Fi call opens the listener of its own server', async () => {
    // A real controller on a port the system picks, on loopback. No pairing
    // or code is stored, so it starts with the listener closed, as a server
    // on a machine with no phone does. It keeps the call's clock, so the code
    // the call issues counts as live and keeps the listener open after it.
    seedPhoneState([]);
    const bridge = new WebSocketBridge({ port: 0 });
    const made = wifiRig({
      bridge,
      lan: undefined,
      probe: async () => probeListener(controller.handle()?.port() || 1, '127.0.0.1'),
    });
    const controller = startPhoneLanWhenNeeded(bridge, {
      port: 0,
      host: '127.0.0.1',
      log: () => {},
      now: () => made.clock.value,
    });
    try {
      assert.equal(controller.handle(), null, 'nothing is listening before the call');
      const info = infoOf(await pairPhone({ mode: 'wifi' }, made.deps));
      assert.equal(info.mode, 'wifi');
      const handle = controller.handle();
      assert.ok(handle, 'the listener was started');
      assert.ok(handle.port() > 0, 'and is listening');
    } finally {
      await controller.close();
    }
  });

  test('the handler returns a code with no browser and no phone attached', async () => {
    const bridge = new WebSocketBridge({ port: 0 });
    assert.equal(bridge.isConnected, false);
    assert.deepEqual(bridge.browserRoster ?? [], []);

    const made = rig();
    const { bridge: _unused, ...seams } = made.deps;
    const server = new McpServer({ name: 'pair-phone-test', version: '1' });
    registerPairPhoneTool(server, bridge, seams);

    await withClient(server, async (client) => {
      const result = await client.callTool({ name: 'pair_phone', arguments: {} });
      assert.notEqual(result.isError, true);
      const blocks = result.content as Array<{ type: string; mimeType?: string; text?: string }>;
      assert.deepEqual(blocks.map((block) => block.type), ['image', 'text', 'text']);
      assert.equal(blocks[0].mimeType, 'image/png');
      assert.equal((JSON.parse(blocks[1].text ?? '') as Info).mode, 'usb');
      assert.deepEqual(made.adbCalls, [ADB_REVERSE]);

      // The mode is one of two words. Anything else is refused before the tool runs.
      const refused = await client.callTool({ name: 'pair_phone', arguments: { mode: 'bluetooth' } })
        .then((answer) => answer.isError === true, () => true);
      assert.equal(refused, true);
      assert.deepEqual(made.adbCalls, [ADB_REVERSE], 'adb was not run again');
    });
  });

  test('a phone that pairs through this server with the code removes the image at once', async () => {
    const bridge = new WebSocketBridge({ port: 0, handshakeTimeoutMs: 4_000, extensionIdentifyTimeoutMs: 0 });
    await bridge.connect();
    let socket: WebSocket | null = null;
    try {
      // The hub checks a code against the real time, so this call uses it too.
      const made = rig({ bridge, now: undefined });
      const result = await pairPhone({ mode: 'usb' }, made.deps);
      const info = infoOf(result);
      const { token } = codeFor(info);
      assert.ok(existsSync(info.path));

      socket = new WebSocket(`ws://127.0.0.1:${bridge.listeningPort()}`);
      const phone = socket;
      const paired = new Promise<Frame>((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('the hub did not answer the pairing')), 5_000);
        phone.on('message', (data) => {
          const frame = JSON.parse(String(data)) as Frame;
          if (frame.type !== 'device:paired') return;
          clearTimeout(timer);
          resolve(frame);
        });
        phone.once('close', () => {
          clearTimeout(timer);
          reject(new Error('the hub closed the socket'));
        });
        phone.once('error', reject);
      });
      phone.once('open', () => phone.send(JSON.stringify({ type: 'device:pair', payload: { token } })));
      const frame = await paired;

      assert.equal(existsSync(info.path), false, 'the image is gone as soon as the code is used');
      assert.equal(made.timers[0].cancelled, true);
      assert.ok((bridge.browserRoster ?? []).some((entry) => entry.kind === 'android'), 'the phone is one of the browsers');

      // What the phone was handed stays between the hub and the phone.
      const answer = frame.payload as { deviceId: string; secret: string };
      const shown = JSON.stringify(result);
      assert.equal(shown.includes(answer.secret), false);
      assert.equal(shown.includes(answer.deviceId), false);
    } finally {
      socket?.terminate();
      bridge.disconnect();
    }
  });

  test('nothing a paired phone holds is in the result', async () => {
    // A phone is paired first, so there is a stored secret to look for.
    const earlier = issuePairingToken({ now: epoch, dial: 'ws://127.0.0.1:7225' });
    assert.equal(consumePairingToken({ token: earlier.token, now: epoch + 1, transport: 'hub' }).ok, true);
    const devices = storedDevices();
    assert.ok(devices.length > 0, 'a phone is paired');

    for (const made of [rig(), wifiRig()]) {
      const result = await pairPhone({}, made.deps);
      infoOf(result);
      const shown = JSON.stringify(result);
      for (const device of devices) {
        assert.equal(shown.includes(device.secret), false, 'no stored secret');
        assert.equal(shown.includes(device.deviceId), false, 'no device id');
        assert.equal(shown.includes(device.deviceId.slice(0, 8)), false, 'no part of a device id');
      }
    }
  });

  test('images older than two minutes are swept, and nothing else is touched', async () => {
    mkdirSync(pairingDirectory(), { recursive: true, mode: 0o700 });
    const stale = join(pairingDirectory(), 'pair-00000000deadbeef.png');
    const recent = join(pairingDirectory(), 'pair-00000000cafef00d.png');
    const other = join(pairingDirectory(), 'notes.txt');
    for (const path of [stale, recent, other]) writeFileSync(path, 'left by another process');
    const minutesAgo = (minutes: number): Date => new Date(Date.now() - minutes * 60_000);
    utimesSync(stale, minutesAgo(3), minutesAgo(3));
    utimesSync(recent, minutesAgo(1), minutesAgo(1));
    utimesSync(other, minutesAgo(30), minutesAgo(30));
    try {
      const info = infoOf(await pairPhone({}, rig().deps));
      assert.equal(existsSync(stale), false, 'the old image is gone');
      assert.ok(existsSync(recent), 'an image that may still be live is left');
      assert.ok(existsSync(other), 'a file that is not a pairing image is left');
      assert.ok(existsSync(info.path));
    } finally {
      for (const path of [stale, recent, other]) rmSync(path, { force: true });
    }
  });

  test('the sweep takes only names this tool writes', async () => {
    mkdirSync(pairingDirectory(), { recursive: true, mode: 0o700 });
    const ours = join(pairingDirectory(), 'pair-00000000feedface.png');
    // No name here differs from ours by case alone: a file system may not tell those apart.
    const theirs = ['pair-of-shoes.png', 'pair-00000000feedfacz.png', 'pair-0123.png', 'pair-00000000feedface0.png']
      .map((name) => join(pairingDirectory(), name));
    const threeMinutesAgo = new Date(Date.now() - 3 * 60_000);
    for (const path of [ours, ...theirs]) {
      writeFileSync(path, 'left behind');
      utimesSync(path, threeMinutesAgo, threeMinutesAgo);
    }
    try {
      const info = infoOf(await pairPhone({}, rig().deps));
      assert.equal(existsSync(ours), false, 'an old image of this tool\'s is gone');
      for (const path of theirs) assert.ok(existsSync(path), `${basename(path)} is not one of this tool's names and is left`);
      assert.ok(existsSync(info.path));
    } finally {
      for (const path of [ours, ...theirs]) rmSync(path, { force: true });
    }
  });

  test('a link in place of the image directory is refused before anything is swept, and nothing is removed through it', async () => {
    const elsewhere = mkdtempSync(join(tmpdir(), 'fsb-pair-phone-pictures-'));
    const kept = ['pair-of-shoes.png', 'pair-00000000deadbeef.png', 'holiday.png'].map((name) => join(elsewhere, name));
    const threeMinutesAgo = new Date(Date.now() - 3 * 60_000);
    for (const path of kept) {
      writeFileSync(path, 'a picture of the owner\'s');
      utimesSync(path, threeMinutesAgo, threeMinutesAgo);
    }
    rmSync(pairingDirectory(), { recursive: true, force: true });
    symlinkSync(elsewhere, pairingDirectory());
    try {
      const before = storedCodes().length;
      const made = rig();
      const text = refusalOf(await pairPhone({}, made.deps));
      assert.match(text, /could not be saved/);
      for (const path of kept) assert.ok(existsSync(path), `${basename(path)} is still there`);
      assert.deepEqual(readdirSync(elsewhere).sort(), kept.map((path) => basename(path)).sort(), 'nothing was added or removed');
      // Refused before the cable or the Wi-Fi was touched.
      assert.deepEqual(made.adbCalls, []);
      assert.deepEqual(made.probes, []);
      assert.ok(storedCodes().length <= before, 'no code was issued');
    } finally {
      rmSync(pairingDirectory(), { force: true });
      rmSync(elsewhere, { recursive: true, force: true });
    }
  });

  test('when the image directory is not a directory of its own, no code is issued', async () => {
    const elsewhere = mkdtempSync(join(tmpdir(), 'fsb-pair-phone-elsewhere-'));
    const blocked: Array<[string, () => void]> = [
      ['a file', () => writeFileSync(pairingDirectory(), 'not a directory')],
      ['a link to another directory', () => symlinkSync(elsewhere, pairingDirectory())],
    ];
    try {
      for (const [what, block] of blocked) {
        rmSync(pairingDirectory(), { recursive: true, force: true });
        block();
        const before = storedCodes().length;
        const made = rig();
        const text = refusalOf(await pairPhone({}, made.deps));
        assert.match(text, /could not be saved/, what);
        assert.ok(storedCodes().length <= before, `no code was issued (${what})`);
        assert.equal(made.timers.length, 0, what);
        assert.deepEqual(readdirSync(elsewhere), [], 'nothing was written through the link');
      }
    } finally {
      rmSync(pairingDirectory(), { recursive: true, force: true });
      rmSync(elsewhere, { recursive: true, force: true });
    }

    // With the directory out of the way the next call makes it again.
    const info = infoOf(await pairPhone({}, rig().deps));
    assert.ok(existsSync(info.path));
    assert.equal(statSync(pairingDirectory()).mode & 0o777, 0o700);
  });

  test('an image whose mode cannot be set is removed, and the result says whether the code was cancelled', async () => {
    const lock = join(dirname(phoneFilePath()), 'phone-auth.lock');
    for (const voidFails of [false, true]) {
      const before = storedCodes().map((entry) => entry.token);
      const realChmod = fs.chmodSync;
      let failed = 0;
      fs.chmodSync = ((path: fs.PathLike, mode: fs.Mode): void => {
        if (typeof path === 'string' && dirname(path) === pairingDirectory() && IMAGE_NAME.test(basename(path))) {
          failed += 1;
          // Another process holds the pairing file now, so the code cannot be cancelled.
          if (voidFails) writeFileSync(lock, '', { mode: 0o600 });
          throw Object.assign(new Error('EPERM: operation not permitted, chmod'), { code: 'EPERM' });
        }
        realChmod(path, mode);
      }) as typeof fs.chmodSync;
      syncBuiltinESMExports();
      let text: string;
      const made = rig();
      try {
        text = refusalOf(await pairPhone({}, made.deps));
      } finally {
        fs.chmodSync = realChmod;
        syncBuiltinESMExports();
        rmSync(lock, { force: true });
      }
      assert.equal(failed, 1);
      assert.deepEqual(images(), [], 'the image whose mode could not be set is gone');
      assert.equal(made.timers.length, 0);
      const added = storedCodes().map((entry) => entry.token).filter((token) => !before.includes(token));
      if (voidFails) {
        assert.equal(
          text,
          'The pairing image could not be made or saved under ~/.fsb/pairing. The code could not be cancelled, and runs out within a minute.',
        );
        assert.equal(added.length, 1, 'the code is still stored, as the result says');
        voidPairingToken(added[0]);
      } else {
        assert.equal(text, 'The pairing image could not be made or saved under ~/.fsb/pairing. The code was cancelled.');
        assert.deepEqual(added, [], 'the code was cancelled, as the result says');
      }
    }
  });

  test('the image does not outlive its process, and the timer does not hold the process open', async () => {
    // A process of its own with a home of its own. It issues a code with the
    // timer the tool sets by itself and then has nothing left to do: it must
    // end without waiting the minute out, and take the image with it.
    const home = mkdtempSync(join(tmpdir(), 'fsb-pair-phone-'));
    const script = `
      import { existsSync } from 'node:fs';
      const [toolUrl] = process.argv.slice(-1);
      const { pairPhone } = await import(toolUrl);
      // A cable listener said to be up, so no real port is opened or asked about.
      const handle = { settled: Promise.resolve(), port: () => 0, close: async () => {} };
      const cable = {
        ensure: () => handle,
        claim: () => ({ handle, release: async () => {} }),
        handle: () => handle,
        close: async () => {},
      };
      const result = await pairPhone({ mode: 'usb' }, { bridge: {}, adb: async () => '', cable, probe: async () => true });
      const { path } = JSON.parse(result.content[1].text);
      console.log(JSON.stringify({ path, existed: existsSync(path) }));
    `;
    try {
      const child = spawn(process.execPath, [
        '--import', 'tsx',
        '--import', new URL('./bridge-test-home.ts', import.meta.url).href,
        '--input-type=module',
        '-e', script,
        new URL('../src/phone/pair-tool.ts', import.meta.url).href,
      ], {
        cwd: dirname(dirname(fileURLToPath(import.meta.url))),
        env: { ...process.env, FSB_TEST_PAIRING_DIRECTORY: home },
      });
      let stdout = '';
      let stderr = '';
      child.stdout.setEncoding('utf8');
      child.stderr.setEncoding('utf8');
      child.stdout.on('data', (chunk) => { stdout += chunk; });
      child.stderr.on('data', (chunk) => { stderr += chunk; });
      const outcome = await new Promise<number | 'still running'>((resolve) => {
        const timer = setTimeout(() => {
          child.kill('SIGKILL');
          resolve('still running');
        }, 20_000);
        child.on('close', (status) => {
          clearTimeout(timer);
          resolve(status ?? 1);
        });
      });
      assert.equal(outcome, 0, stderr);
      const said = JSON.parse(stdout.trim().split('\n').at(-1) ?? '') as { path: string; existed: boolean };
      assert.ok(said.path.startsWith(join(home, '.fsb', 'pairing')), 'the image was under the home of that process');
      assert.equal(said.existed, true, 'the image was on disk while the process ran');
      assert.equal(existsSync(said.path), false, 'and went when the process ended');
    } finally {
      rmSync(home, { recursive: true, force: true });
    }
  });

  test('the tool reads no device record and makes no check on what is attached', () => {
    const code = sourceOf('phone/pair-tool.ts')
      .split('\n')
      .filter((line) => !line.trim().startsWith('//'))
      .join('\n');
    assert.equal(code.includes('bridge-auth'), false, 'the pairing file is reached only through pair-qr');
    assert.equal(/\.secret|deviceId|DeviceRecord|isConnected/.test(code), false);
    assert.equal(code.includes('console.log'), false, 'nothing is written to the MCP channel');
    assert.equal(code.includes('process.stdout'), false);
  });

  test('the description says what the owner needs to know, in plain text', () => {
    assert.match(PAIR_PHONE_DESCRIPTION, /^Show a pairing QR code for the FSB Android app\./);
    assert.match(PAIR_PHONE_DESCRIPTION, /works once and lasts 60 seconds/);
    assert.match(PAIR_PHONE_DESCRIPTION, /still asks its owner to allow pairing/);
    assert.match(PAIR_PHONE_DESCRIPTION, /^[ -~]+$/, 'printable ASCII only');
  });
});

describe('pair_phone on the server', { concurrency: false }, () => {
  test('createRuntime registers pair_phone and the phone guide', () => {
    const { server } = createRuntime({ bridge: new WebSocketBridge({ port: 0 }) });
    const registered = server as unknown as {
      _registeredTools: Record<string, unknown>;
      _registeredPrompts: Record<string, unknown>;
    };
    assert.ok(Object.hasOwn(registered._registeredTools, 'pair_phone'));
    assert.ok(Object.hasOwn(registered._registeredPrompts, 'phone-automation-guide'));
  });

  test('a client is shown pair_phone with its own annotations, and upstream tools with upstream\'s', async () => {
    const { value: runtime, lines } = collectingStderr(() => createRuntime({ bridge: new WebSocketBridge({ port: 0 }) }));

    // Registered before upstream's wrapper is put on the server, so the
    // wrapper never sees it and has nothing to say about it.
    assert.deepEqual(
      lines.filter((line) => line.includes('pair_phone: no annotation entry')),
      [],
      'no stderr line about a missing annotation entry',
    );

    await withClient(runtime.server, async (_client, tools) => {
      const tool = toolNamed(tools, 'pair_phone');
      assert.deepEqual(hintsOf(tool), OWN_HINTS);
      assert.equal(tool.title, 'Pair phone');
      assert.equal(tool.annotations?.title, 'Pair phone');
      assert.equal(tool.description, PAIR_PHONE_DESCRIPTION);
      assert.deepEqual(tool.inputSchema.properties?.mode?.enum, ['wifi', 'usb']);
      assert.deepEqual(tool.inputSchema.required ?? [], [], 'mode may be left out');
      assert.equal(tools.filter((candidate) => candidate.name === 'pair_phone').length, 1);

      // Upstream's tools still carry what upstream's table gives them.
      const listBrowsers = toolNamed(tools, 'list_browsers');
      assert.deepEqual(hintsOf(listBrowsers), {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      });
      assert.equal(listBrowsers.annotations?.title, 'List Browsers');
      const click = toolNamed(tools, 'click');
      assert.deepEqual(hintsOf(click), {
        readOnlyHint: false,
        destructiveHint: true,
        idempotentHint: false,
        openWorldHint: true,
      });
      assert.equal(click.annotations?.title, 'Click Element');
      for (const upstream of [listBrowsers, click]) {
        const { title, ...hints } = TOOL_ANNOTATIONS[upstream.name];
        assert.deepEqual(hintsOf(upstream), hints);
        assert.equal(upstream.annotations?.title, title);
      }
      assert.equal(Object.hasOwn(TOOL_ANNOTATIONS, 'pair_phone'), false, 'upstream\'s table has no entry for pair_phone');
    });
  });

  test('its own annotations win when it is registered after upstream\'s wrapper', async () => {
    const server = new McpServer({ name: 'pair-phone-test', version: '1' });
    annotateTools(server);
    const { lines } = collectingStderr(() => registerPairPhoneTool(server, new WebSocketBridge({ port: 0 })));

    // The wrapper did see it this time, said so, and gave it the destructive
    // defaults. The update that follows the registration replaces them.
    assert.equal(
      lines.filter((line) => line.includes('pair_phone: no annotation entry')).length,
      1,
      'the wrapper wrote its line',
    );
    await withClient(server, async (_client, tools) => {
      const tool = toolNamed(tools, 'pair_phone');
      assert.deepEqual(hintsOf(tool), OWN_HINTS);
      assert.equal(tool.title, 'Pair phone');
      assert.equal(tool.annotations?.title, 'Pair phone');
    });
  });

  test('runtime.ts registers pair_phone before the wrapper, and adds nothing else', () => {
    const lines = sourceOf('runtime.ts').split('\n');
    const created = lines.findIndex((line) => line.includes('const server = createServer();'));
    const registered = lines.findIndex((line) => line.includes('registerPairPhoneTool(server, bridge);'));
    const wrapped = lines.findIndex((line) => line.includes('annotateTools(server'));
    assert.ok(created >= 0 && registered >= 0 && wrapped >= 0);
    assert.equal(registered, created + 1, 'on the line straight after the server is made');
    // Upstream's wrapper also holds a call back while Safari is asleep. This tool needs no browser.
    assert.ok(wrapped > registered, 'and before the wrapper');
    assert.equal(lines.filter((line) => line.includes('registerPairPhoneTool')).length, 2, 'one import and one call');
  });
});

describe('what pair_phone needs from the pairing codes', { concurrency: false }, () => {
  test('a cancelled code is refused and is no longer stored', () => {
    const payload = issuePairingToken({ now: epoch, dial: 'ws://127.0.0.1:7225' });
    assert.ok(storedCodes().some((entry) => entry.token === payload.token));

    voidPairingToken(payload.token);
    assert.equal(storedCodes().some((entry) => entry.token === payload.token), false);
    assert.equal(consumePairingToken({ token: payload.token, now: epoch + 1, transport: 'hub' }).ok, false);
  });

  test('cancelling a code that is not stored writes nothing', () => {
    issuePairingToken({ now: epoch, dial: 'ws://127.0.0.1:7225' });
    const before = readFileSync(phoneFilePath(), 'utf8');
    const stamp = statSync(phoneFilePath()).mtimeMs;
    voidPairingToken('not-a-code-this-machine-issued');
    assert.equal(readFileSync(phoneFilePath(), 'utf8'), before);
    assert.equal(statSync(phoneFilePath()).mtimeMs, stamp);
  });

  test('cancelling one code leaves the others good', () => {
    const kept = issuePairingToken({ now: epoch, dial: 'ws://127.0.0.1:7225' });
    const cancelled = issuePairingToken({ now: epoch, dial: 'ws://127.0.0.1:7225' });
    voidPairingToken(cancelled.token);
    assert.equal(consumePairingToken({ token: cancelled.token, now: epoch + 1, transport: 'hub' }).ok, false);
    assert.equal(consumePairingToken({ token: kept.token, now: epoch + 1, transport: 'hub' }).ok, true);
  });

  test('a listener hears of a code when it is spent here, and only then', () => {
    const heard: string[] = [];
    const stop = onPairingTokenConsumed((token) => heard.push(token));
    try {
      const used = issuePairingToken({ now: epoch, dial: 'ws://127.0.0.1:7225' });
      const late = issuePairingToken({ now: epoch, dial: 'ws://127.0.0.1:7225' });
      const wifi = issuePairingToken({ now: epoch, dial: 'wss://192.168.1.23:7227', purpose: 'fsb-device-lan', fp: 'fingerprint' });

      // A code this machine never issued, and one offered on the wrong way in, are not spent.
      assert.equal(consumePairingToken({ token: 'not-a-code-this-machine-issued', now: epoch + 1, transport: 'hub' }).ok, false);
      assert.equal(consumePairingToken({ token: wifi.token, now: epoch + 1, transport: 'hub' }).ok, false);
      assert.deepEqual(heard, []);

      assert.equal(consumePairingToken({ token: used.token, now: epoch + 1, transport: 'hub' }).ok, true);
      assert.deepEqual(heard, [used.token], 'a code that paired a phone');

      assert.equal(consumePairingToken({ token: late.token, now: late.exp + 1, transport: 'hub' }).ok, false);
      assert.deepEqual(heard, [used.token, late.token], 'and one that was tried after it ran out');

      // Cancelling is not spending.
      voidPairingToken(wifi.token);
      assert.deepEqual(heard, [used.token, late.token]);

      stop();
      const after = issuePairingToken({ now: epoch, dial: 'ws://127.0.0.1:7225' });
      assert.equal(consumePairingToken({ token: after.token, now: epoch + 1, transport: 'hub' }).ok, true);
      assert.deepEqual(heard, [used.token, late.token], 'nothing after the listener is taken off');
    } finally {
      stop();
    }
  });

  test('a listener that throws does not change whether a code pairs', () => {
    const stop = onPairingTokenConsumed(() => {
      throw new Error('a listener went wrong');
    });
    try {
      const payload = issuePairingToken({ now: epoch, dial: 'ws://127.0.0.1:7225' });
      const result = consumePairingToken({ token: payload.token, now: epoch + 1, transport: 'hub' });
      assert.equal(result.ok, true);
      assert.equal(consumePairingToken({ token: payload.token, now: epoch + 2, transport: 'hub' }).ok, false);
    } finally {
      stop();
    }
  });

  test('the text of a code is what the terminal rendering encodes', async () => {
    const payload = issuePairingToken({ now: epoch, dial: 'ws://127.0.0.1:7225' });
    try {
      assert.equal(pairingQrText(payload), JSON.stringify(payload));
      assert.equal(await renderTerminal(payload), await QRCode.toString(pairingQrText(payload), { type: 'terminal' }));
      assert.equal(
        await renderTerminal(payload, { rows: 1 }),
        await QRCode.toString(pairingQrText(payload), { type: 'terminal', small: true }),
      );
    } finally {
      voidPairingToken(payload.token);
    }
  });

  test('a code is cancelled when the pairing file is lost, and the file is not made again', () => {
    // A code lives in the phone file and nowhere else, so a lost file means
    // the code is gone. Cancelling it then finds nothing to remove, and must
    // not write a new pairing file to say so.
    const payload = issuePairingToken({ now: epoch, dial: 'ws://127.0.0.1:7225' });
    rmSync(phoneFilePath(), { force: true });
    voidPairingToken(payload.token);
    assert.equal(existsSync(phoneFilePath()), false, 'nothing was written');
    assert.equal(consumePairingToken({ token: payload.token, now: epoch + 1, transport: 'hub' }).ok, false);
    assert.equal(existsSync(phoneFilePath()), false);
  });
});
