import './bridge-test-home.js';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import fs, { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { resetBridgePairing, rotateBridgeSessionSecret } from '../src/bridge-auth.js';
import { WebSocketBridge } from '../src/bridge.js';
import { LanListener, type ListenerStartOptions } from '../src/lan-listener.js';
import { readPhoneFlags } from '../src/phone/cli-flags.js';
import { getLanIdentityPath } from '../src/phone/lan-identity.js';
import {
  phoneFlagNotice,
  phoneLanFor,
  probeListener,
  startPhoneLanWhenNeeded,
  startPhoneListeners,
  waitForListener,
  type PhoneLanController,
  type PhoneLanStartOptions,
} from '../src/phone/lan-start.js';
import {
  LAN_PURPOSE,
  consumePairingToken,
  issuePairingToken,
  type PairingPayload,
} from '../src/phone/pair-qr.js';
import { getPhoneAuthPath } from '../src/phone/phone-auth.js';
import { phoneFilePath, seedPhoneState, type DeviceRecord } from './phone-state.js';

// When the Wi-Fi listener opens with no flag: a paired phone at startup, or a
// Wi-Fi pairing code written later, and never under --no-lan. Every listener
// here is on 127.0.0.1 and a port the system picks.

const SIXTY_DAYS_MS = 60 * 24 * 60 * 60 * 1000;
const FINGERPRINT = 'q'.repeat(43);
// Long enough for a watch that looks every 100 ms to have looked several times.
const QUIET_MS = 500;

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function until(check: () => boolean, ms: number): Promise<boolean> {
  const deadline = Date.now() + ms;
  while (Date.now() < deadline) {
    if (check()) return true;
    await delay(20);
  }
  return check();
}

/** A stored pairing. 'none' is a record with no expiry at all. */
function binding(expiresAt: number | null | 'none' = Date.now() + SIXTY_DAYS_MS): DeviceRecord {
  return {
    deviceId: randomBytes(16).toString('base64url'),
    secret: randomBytes(32).toString('base64url'),
    ...(expiresAt === 'none' ? {} : { expiresAt }),
  };
}

/**
 * Puts this machine in a known state: no ~/.fsb at all, or a pairing file
 * that holds exactly these bindings and no pairing code. The Wi-Fi identity
 * file goes with the directory, so a test can tell whether one was made.
 */
function machine(devices: DeviceRecord[] | 'no-fsb-directory'): void {
  rmSync(dirname(phoneFilePath()), { recursive: true, force: true });
  if (devices === 'no-fsb-directory') return;
  seedPhoneState(devices);
}

function wifiCode(): PairingPayload {
  return issuePairingToken({
    now: Date.now(),
    dial: 'wss://192.168.1.23:7227',
    purpose: LAN_PURPOSE,
    fp: FINGERPRINT,
  });
}

function cableCode(): PairingPayload {
  return issuePairingToken({ now: Date.now(), dial: 'ws://127.0.0.1:7225' });
}

/** Takes a code out of the pairing file and out of this process, so it is not live in a later test. */
function retire(...codes: PairingPayload[]): void {
  for (const code of codes) {
    // Presented where it was issued for, after it ran out: it is spent and pairs nothing.
    const transport = code.dial.startsWith('wss://') ? 'wifi' : 'hub';
    consumePairingToken({ token: code.token, now: code.exp + 1, transport });
  }
}

/**
 * The entry point's argument parser, taken out of the entry point's text and run as
 * it is written. The entry point runs the command line when it is imported,
 * so it cannot be imported here.
 */
function entryPointParseArgs(): (argv: string[]) => { command: string; flags: Record<string, unknown> } {
  const source = readFileSync(new URL('../src/index.ts', import.meta.url), 'utf8');
  const start = source.indexOf('function parseArgs(');
  const end = source.indexOf('\n}\n', start);
  assert.ok(start >= 0 && end > start, 'the entry point has a parseArgs function');
  const script = ts.transpileModule(source.slice(start, end + 3), {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext },
  }).outputText;
  return new Function(`${script}\nreturn parseArgs;`)() as ReturnType<typeof entryPointParseArgs>;
}

/**
 * Runs fn with every listener's start refused, and returns what each start
 * was asked for. A test that expects nothing to be opened uses this, so that
 * code which wrongly opens a listener with its default options is caught
 * without the real Wi-Fi port ever being bound.
 */
async function refusingToListen(fn: () => Promise<void>): Promise<ListenerStartOptions[]> {
  const asked: ListenerStartOptions[] = [];
  const real = LanListener.prototype.start;
  LanListener.prototype.start = async function refuse(options: ListenerStartOptions): Promise<void> {
    asked.push(options);
    throw Object.assign(new Error('this test lets nothing listen'), { code: 'ETESTREFUSED' });
  };
  try {
    await fn();
  } finally {
    LanListener.prototype.start = real;
  }
  return asked;
}

/** A controller on a port the system picks, with its lines kept, closed when the test is done. */
async function withController(
  options: PhoneLanStartOptions,
  fn: (lan: PhoneLanController, lines: string[], bridge: WebSocketBridge) => Promise<void>,
): Promise<void> {
  const lines: string[] = [];
  const bridge = new WebSocketBridge({ port: 0 });
  const lan = startPhoneLanWhenNeeded(bridge, {
    port: 0,
    host: '127.0.0.1',
    watchIntervalMs: 100,
    log: (line) => lines.push(line),
    ...options,
  });
  try {
    await fn(lan, lines, bridge);
  } finally {
    await lan.close();
  }
}

interface WatchLog {
  /** Each watch set while the log was kept: the file, and the options it was set with. */
  watched: Array<{ path: string; options: unknown }>;
  /** Each file a watch was taken off. */
  unwatched: string[];
}

/** Keeps a log of the file watches set and taken away while fn runs. The watches themselves are real. */
async function loggingWatches(fn: (log: WatchLog) => Promise<void>): Promise<void> {
  const realWatch = fs.watchFile;
  const realUnwatch = fs.unwatchFile;
  const log: WatchLog = { watched: [], unwatched: [] };
  fs.watchFile = ((path: fs.PathLike, ...rest: unknown[]) => {
    log.watched.push({ path: String(path), options: rest[0] });
    return (realWatch as (...args: unknown[]) => unknown).call(fs, path, ...rest);
  }) as typeof fs.watchFile;
  fs.unwatchFile = ((path: fs.PathLike, ...rest: unknown[]) => {
    log.unwatched.push(String(path));
    return (realUnwatch as (...args: unknown[]) => unknown).call(fs, path, ...rest);
  }) as typeof fs.unwatchFile;
  syncBuiltinESMExports();
  try {
    await fn(log);
  } finally {
    fs.watchFile = realWatch;
    fs.unwatchFile = realUnwatch;
    syncBuiltinESMExports();
  }
}

/** The listener is open and answering. Returns its port. */
async function assertListening(lan: PhoneLanController): Promise<number> {
  const handle = lan.handle();
  assert.ok(handle, 'the listener was started');
  await handle.settled;
  const port = handle.port();
  assert.notEqual(port, 0);
  assert.equal(await probeListener(port), true);
  return port;
}

async function assertStaysClosed(lan: PhoneLanController, ms = QUIET_MS): Promise<void> {
  await delay(ms);
  assert.equal(lan.handle(), null, 'the listener was not started');
}

describe('the Wi-Fi listener starts with no flag', { concurrency: false }, () => {
  test('an unexpired phone binding at startup opens the listener', async () => {
    for (const record of [binding(), binding('none'), binding(null)]) {
      machine([record]);
      let port = 0;
      await withController({}, async (lan, lines) => {
        // Started inside the call, not after a look at the file.
        assert.notEqual(lan.handle(), null);
        port = await assertListening(lan);
        assert.equal(existsSync(getLanIdentityPath()), true);
        assert.deepEqual(lines, [`[FSB MCP] Wi-Fi listener ready on port ${port}.`]);
        // Asking again starts nothing more.
        assert.equal(lan.ensure(), lan.handle());
      });
      assert.equal(await probeListener(port), false, 'close released the port');
    }
  });

  test('one unexpired binding among expired ones is enough', async () => {
    machine([binding(Date.now() - 1_000), binding(), binding(1)]);
    await withController({}, async (lan) => {
      await assertListening(lan);
    });
  });

  test('a machine with no phone opens nothing and makes no identity file', async () => {
    machine([]);
    await withController({}, async (lan, lines) => {
      assert.equal(lan.handle(), null);
      await assertStaysClosed(lan);
      assert.equal(existsSync(getLanIdentityPath()), false);
      assert.deepEqual(lines, []);
    });
  });

  test('a machine with no ~/.fsb at all opens nothing, and the watch creates nothing', async () => {
    machine('no-fsb-directory');
    await withController({}, async (lan) => {
      await assertStaysClosed(lan);
      assert.equal(existsSync(phoneFilePath()), false);
      assert.equal(existsSync(dirname(phoneFilePath())), false);
      assert.equal(existsSync(getLanIdentityPath()), false);
    });
    assert.equal(existsSync(dirname(phoneFilePath())), false);
  });

  test('a binding that has run out opens nothing', async () => {
    machine([binding(Date.now() - 1_000), binding(0)]);
    await withController({}, async (lan) => {
      await assertStaysClosed(lan);
      assert.equal(existsSync(getLanIdentityPath()), false);
    });

    // The moment a binding ends is already too late, and the clock is the one given.
    const record = binding(Date.now() + 60_000);
    machine([record]);
    await withController({ now: () => record.expiresAt as number }, async (lan) => {
      await assertStaysClosed(lan);
    });
    await withController({ now: () => (record.expiresAt as number) - 1 }, async (lan) => {
      await assertListening(lan);
    });
  });

  test('--no-lan keeps the listener closed, with a binding and after a Wi-Fi code', async () => {
    machine([binding()]);
    await withController({ noLan: true }, async (lan, lines) => {
      assert.equal(lan.handle(), null);
      assert.equal(lan.ensure(), null);
      const code = wifiCode();
      try {
        await assertStaysClosed(lan);
        assert.equal(lan.ensure(), null);
        assert.equal(lan.handle(), null);
      } finally {
        retire(code);
      }
      assert.equal(existsSync(getLanIdentityPath()), false);
      assert.deepEqual(lines, []);
    });
  });

  test('a Wi-Fi code issued later opens the listener', async () => {
    machine([]);
    await withController({}, async (lan) => {
      await assertStaysClosed(lan, 300);
      const code = wifiCode();
      try {
        assert.equal(await until(() => lan.handle() !== null, 3_000), true, 'opened within 3 seconds');
        await assertListening(lan);
      } finally {
        retire(code);
      }
    });
  });

  test('a Wi-Fi code opens the listener on a machine that had no pairing file', async () => {
    machine('no-fsb-directory');
    await withController({}, async (lan) => {
      await assertStaysClosed(lan, 300);
      // Issuing the code is what creates the file.
      const code = wifiCode();
      try {
        assert.equal(existsSync(phoneFilePath()), true);
        assert.equal(await until(() => lan.handle() !== null, 3_000), true, 'opened within 3 seconds');
        await assertListening(lan);
      } finally {
        retire(code);
      }
    });
  });

  test('a Wi-Fi code already waiting at startup opens the listener', async () => {
    machine([]);
    const code = wifiCode();
    try {
      await withController({}, async (lan) => {
        assert.notEqual(lan.handle(), null);
        await assertListening(lan);
      });
      // A code that has run out is not a reason to listen.
      await withController({ now: () => code.exp }, async (lan) => {
        await assertStaysClosed(lan);
      });
    } finally {
      retire(code);
    }
  });

  test('a cable code opens nothing, and the watch outlives the file being replaced', async () => {
    machine([]);
    await withController({}, async (lan) => {
      // Every write replaces the pairing file by rename. Two of them go by.
      const cable = cableCode();
      const second = cableCode();
      try {
        await assertStaysClosed(lan);
        assert.equal(existsSync(getLanIdentityPath()), false);
        // The watch is still looking at the file that is there now.
        const wifi = wifiCode();
        try {
          assert.equal(await until(() => lan.handle() !== null, 3_000), true, 'opened within 3 seconds');
          await assertListening(lan);
        } finally {
          retire(wifi);
        }
      } finally {
        retire(cable, second);
      }
    });
  });

  test('a binding written later opens the listener too', async () => {
    machine([]);
    await withController({}, async (lan) => {
      await assertStaysClosed(lan, 300);
      seedPhoneState([binding()]);
      assert.equal(await until(() => lan.handle() !== null, 3_000), true, 'opened within 3 seconds');
      await assertListening(lan);
    });
  });

  test('after close a Wi-Fi code opens nothing', async () => {
    machine([]);
    const bridge = new WebSocketBridge({ port: 0 });
    const lan = startPhoneLanWhenNeeded(bridge, { port: 0, host: '127.0.0.1', watchIntervalMs: 100, log: () => {} });
    await lan.close();
    const code = wifiCode();
    try {
      await assertStaysClosed(lan);
      assert.equal(lan.ensure(), null);
      assert.equal(lan.handle(), null);
      assert.equal(existsSync(getLanIdentityPath()), false);
    } finally {
      retire(code);
    }
    // Closing twice is harmless.
    await lan.close();
  });

  test('close stops a listener that had started, and nothing starts it again', async () => {
    machine([binding()]);
    const lan = startPhoneLanWhenNeeded(new WebSocketBridge({ port: 0 }), {
      port: 0,
      host: '127.0.0.1',
      watchIntervalMs: 100,
      log: () => {},
    });
    const port = await assertListening(lan);
    await lan.close();
    assert.equal(lan.handle(), null);
    assert.equal(await probeListener(port), false);
    assert.equal(lan.ensure(), null);
    await assertStaysClosed(lan, 300);
  });

  test('the pairing file is watched only while the listener is closed and may still open', async () => {
    const authPath = phoneFilePath();

    // --no-lan: nothing is watched, with or without a phone.
    for (const devices of [[], [binding()]]) {
      machine(devices);
      await loggingWatches(async (log) => {
        await withController({ noLan: true }, async () => {
          await delay(150);
        });
        assert.deepEqual(log, { watched: [], unwatched: [] });
      });
    }

    // A phone at startup: the listener opens at once and no watch is needed.
    machine([binding()]);
    await loggingWatches(async (log) => {
      await withController({}, async (lan) => {
        await assertListening(lan);
      });
      assert.deepEqual(log.watched, []);
    });

    // No phone: one watch on the pairing file, which does not hold the process
    // open, taken away when a Wi-Fi code opens the listener.
    machine([]);
    await loggingWatches(async (log) => {
      await withController({}, async (lan) => {
        assert.deepEqual(log.watched, [{ path: authPath, options: { persistent: false, interval: 100 } }]);
        assert.deepEqual(log.unwatched, []);
        const code = wifiCode();
        try {
          assert.equal(await until(() => lan.handle() !== null, 3_000), true);
          assert.deepEqual(log.unwatched, [authPath]);
        } finally {
          retire(code);
        }
      });
      // Close had no watch left to take away.
      assert.equal(log.watched.length, 1);
      assert.deepEqual(log.unwatched, [authPath]);
    });

    // No phone, and the server stops: close takes the watch away.
    machine([]);
    await loggingWatches(async (log) => {
      await withController({}, async () => {
        assert.equal(log.watched.length, 1);
        assert.deepEqual(log.unwatched, []);
      });
      assert.deepEqual(log.unwatched, [authPath]);
    });

    // Starting the listener by hand, as pair_phone does, ends the watch too.
    machine([]);
    await loggingWatches(async (log) => {
      await withController({}, async (lan) => {
        assert.equal(log.watched.length, 1);
        assert.notEqual(lan.ensure(), null);
        assert.deepEqual(log.unwatched, [authPath]);
        await assertListening(lan);
      });
    });
  });

  test('a change to the browser pairing file alone opens nothing, and the watch is on the phone file', async () => {
    machine([]);
    const phonePath = getPhoneAuthPath();
    const phoneText = readFileSync(phonePath, 'utf8');
    await loggingWatches(async (log) => {
      await withController({}, async (lan) => {
        // One watch, and it is on the phone file.
        assert.deepEqual(log.watched.map((watch) => watch.path), [phonePath]);

        // What a stock server writes: a new pairing, then a new session. Each
        // replaces the browser pairing file, which is not the watched one.
        const first = resetBridgePairing();
        await assertStaysClosed(lan);
        const second = rotateBridgeSessionSecret();
        await assertStaysClosed(lan);
        assert.notEqual(second.sessionSecret, first.sessionSecret);
        assert.deepEqual(log.unwatched, []);
        assert.equal(log.watched.length, 1);
        assert.equal(existsSync(getLanIdentityPath()), false);
        assert.equal(readFileSync(phonePath, 'utf8'), phoneText, 'neither write touched the phone file');

        // The watch is still on the file that matters: a Wi-Fi code opens the listener.
        const code = wifiCode();
        try {
          assert.equal(await until(() => lan.handle() !== null, 3_000), true, 'opened within 3 seconds');
          await assertListening(lan);
          assert.deepEqual(log.unwatched, [phonePath]);
        } finally {
          retire(code);
        }
      });
    });
  });

  test('phoneLanFor returns the controller registered for a bridge, and for a bridge that has none one that never opens anything', async () => {
    // A stored pairing: the state in which a controller made with default
    // options opens the listener the moment it is made.
    machine([binding()]);
    await withController({}, async (lan, _lines, bridge) => {
      assert.equal(phoneLanFor(bridge), lan);
      assert.equal(phoneLanFor(bridge), lan);
      assert.equal(lan.off, undefined, 'a controller that can open a listener is not off');
      await assertListening(lan);

      // A bridge nobody started a controller for, as the HTTP mode's bridge
      // was before it was given one.
      const other = new WebSocketBridge({ port: 0 });
      await loggingWatches(async (log) => {
        const asked = await refusingToListen(async () => {
          const given = phoneLanFor(other);
          assert.notEqual(given, lan);
          assert.equal(given.off, 'not-started');
          assert.equal(given.handle(), null);
          // Asked the way pair_phone asks: it still opens nothing.
          assert.equal(given.ensure(), null);
          assert.equal(given.ensure(), null);
          assert.equal(given.handle(), null);
          assert.equal(phoneLanFor(other), given, 'and no controller is made for the bridge on the quiet');
          await given.close();
          assert.equal(given.ensure(), null);
          await delay(50);
        });
        assert.deepEqual(asked, [], 'no listener was started, on any port');
        assert.deepEqual(log.watched, [], 'and nothing is watched');
      });
    });
  });

  test('every server mode sets the listener up from its own --no-lan flag, and a tool call cannot open it against the flag', async () => {
    const parse = entryPointParseArgs();
    const flagsOf = (...argv: string[]): ReturnType<typeof readPhoneFlags> => {
      const { command, flags } = parse(argv);
      return readPhoneFlags(command, flags);
    };
    // Both listeners on loopback at a port the system picks. The real ports are never bound.
    const quiet = {
      lan: { port: 0, host: '127.0.0.1', watchIntervalMs: 100, log: () => {} },
      cable: { port: 0, watchIntervalMs: 100, log: () => {} },
    };

    // With the flag, in every mode and however it was written: a stored
    // pairing opens nothing, a Wi-Fi code opens nothing, and asking for the
    // listener, which is what pair_phone does, opens nothing.
    for (const argv of [['serve', '--no-lan'], ['http', '--no-lan'], ['stdio', '--no-lan'], ['--no-lan', 'stdio'], ['serve', '--no-lan=1']]) {
      machine([binding()]);
      const bridge = new WebSocketBridge({ port: 0 });
      let code: PairingPayload | null = null;
      const asked = await refusingToListen(async () => {
        const listeners = startPhoneListeners(bridge, flagsOf(...argv), quiet);
        try {
          assert.equal(phoneLanFor(bridge), listeners.lan, argv.join(' '));
          assert.equal(listeners.lan.off, 'no-lan', argv.join(' '));
          code = wifiCode();
          await delay(250);
          assert.equal(phoneLanFor(bridge).ensure(), null, argv.join(' '));
          assert.equal(listeners.lan.handle(), null, argv.join(' '));
        } finally {
          await listeners.close();
        }
      });
      if (code) retire(code);
      // The flag is about the network. The cable listener, on loopback and
      // with no certificate, was still asked for, for the stored pairing.
      assert.deepEqual(
        asked.filter((options) => options.tls !== undefined || options.host !== '127.0.0.1'),
        [],
        `${argv.join(' ')} started no Wi-Fi listener`,
      );
      assert.deepEqual(asked, [{ host: '127.0.0.1', port: 0 }], `${argv.join(' ')} still set the cable listener up`);
    }

    // Without it, serve opens the listener at startup for a stored pairing, as stdio does.
    for (const argv of [['serve'], ['http', '--port', '7226'], ['stdio'], []]) {
      machine([binding()]);
      const bridge = new WebSocketBridge({ port: 0 });
      const listeners = startPhoneListeners(bridge, flagsOf(...argv), quiet);
      try {
        assert.equal(phoneLanFor(bridge), listeners.lan);
        await assertListening(listeners.lan);
        await assertListening(listeners.cable);
      } finally {
        await listeners.close();
      }
    }
  });

  test('--phone on the server is one stderr line and nothing else', () => {
    for (const flags of [{ phone: true }, { phone: 'x' }, { phone: false }, { phone: true, 'no-lan': true }]) {
      const notice = phoneFlagNotice(flags);
      assert.ok(notice, JSON.stringify(flags));
      assert.equal(notice.endsWith('\n'), true);
      assert.equal(notice.trimEnd().includes('\n'), false, 'one line');
      assert.ok(notice.includes('--phone'));
      assert.ok(notice.includes('ignored'));
      assert.ok(notice.includes('list_browsers'));
      assert.ok(notice.startsWith('[FSB MCP] '));
    }
    assert.equal(phoneFlagNotice({}), null);
    assert.equal(phoneFlagNotice({ 'no-lan': true, usb: true }), null);
    // Only a flag that was given counts.
    assert.equal(phoneFlagNotice(Object.create({ phone: true }) as Record<string, unknown>), null);
  });

  test('the entry point writes the notice to stderr, starts the listener through the one helper, and passes no phone option', () => {
    const source = readFileSync(new URL('../src/index.ts', import.meta.url), 'utf8');
    const code = source.split('\n').filter((line) => !/^\s*\/\//.test(line)).join('\n');
    const count = (needle: string): number => code.split(needle).length - 1;

    assert.equal(count('phoneFlagNotice('), 1);
    assert.match(code, /const notice = phoneFlagNotice\(flags\);\s*if \(notice\) process\.stderr\.write\(notice\);/);
    assert.equal(/(process\.stdout\.write|console\.log)\(notice/.test(code), false);

    // Every server mode sets up for a phone through the one helper, each with
    // the flags of its own command line: stdio, and serve and http, which
    // share a function. Neither makes a controller of its own.
    assert.equal(count('startPhoneLanWhenNeeded('), 0);
    assert.equal(count('startPhoneListeners('), 2);
    assert.match(code, /startPhoneListeners\(runtime\.bridge, readPhoneFlags\('stdio', flags\)\)/);
    const httpMode = code.slice(code.indexOf('async function runHttpMode('), code.indexOf('async function runPhonePair('));
    assert.match(httpMode, /startPhoneListeners\(lifecycle\.bridge, readPhoneFlags\('serve', flags\)\)/);
    assert.match(code, /case 'serve':\s*case 'http':\s*await runHttpMode\(flags\);/);
    // The three phone flags are read in one place, which the next test runs
    // with real command lines. The entry point compares none of them itself.
    assert.equal(/flags(\.|\[')(no-lan|phone|usb)\b('\])?\s*[=!]==?/.test(code), false);
    assert.match(code, /if \(phoneFlags\.usage\) \{\s*console\.error\(phoneFlags\.usage\);\s*process\.exitCode = 2;\s*return;/);
    assert.equal(count('startPhoneLan('), 0);
    assert.equal(code.includes("flags.phone === true &&"), false);

    const runtimeCalls = [...code.matchAll(/createRuntime\(([\s\S]*?)\);/g)].map((match) => match[1]);
    assert.ok(runtimeCalls.length >= 1);
    for (const call of runtimeCalls) {
      assert.equal(/phone/i.test(call), false, call);
      assert.equal(/remote/i.test(call), false, call);
    }
    // The hub is given no host, so it stays on loopback.
    const bridges = [...code.matchAll(/new WebSocketBridge\(([\s\S]*?)\)/g)].map((match) => match[1]);
    assert.ok(bridges.length >= 1);
    for (const options of bridges) assert.equal(/host/i.test(options), false, options);

    // The server command for a phone is gone from the help, and the flag is explained.
    assert.equal(code.includes('Start the stdio MCP server for a phone'), false);
    assert.ok(code.includes('accepted and ignored'));
    assert.ok(code.includes('Do not open the Wi-Fi listener for a paired phone'));
    assert.equal(/with --phone before scanning/i.test(code), false);
  });

  test('--no-lan, --phone and --usb count when they are written, whatever the parser gave them as a value', () => {
    const parse = entryPointParseArgs();
    const read = (...argv: string[]): { command: string } & ReturnType<typeof readPhoneFlags> => {
      const { command, flags } = parse(argv);
      return { command, ...readPhoneFlags(command, flags) };
    };
    const line = (argv: string[]): string => `fsb-mcp-server ${argv.join(' ')}`;

    // What the parser does with a flag written before a word: the word is its value.
    assert.deepEqual(parse(['--no-lan', 'stdio']), { command: 'stdio', flags: { 'no-lan': 'stdio' } });
    assert.deepEqual(parse(['pair', '--phone', 'usb']), { command: 'pair', flags: { phone: 'usb' } });

    // --no-lan is on however it was written, on every server command.
    for (const argv of [
      ['--no-lan'],
      ['--no-lan', 'stdio'],
      ['stdio', '--no-lan'],
      ['--no-lan=1'],
      ['--no-lan', 'true'],
      ['--no-lan=true'],
      ['--no-lan=yes'],
      ['serve', '--no-lan'],
      ['serve', '--no-lan', '--port', '7226'],
      ['http', '--port', '7226', '--no-lan'],
      ['--phone', '--no-lan'],
    ]) {
      const got = read(...argv);
      assert.equal(got.noLan, true, line(argv));
      assert.equal(got.usage, null, line(argv));
    }
    // And off when it was not written, or was written off.
    for (const argv of [
      [],
      ['stdio'],
      ['serve'],
      ['serve', '--port', '7226'],
      ['--no-lan=false'],
      ['serve', '--no-lan', 'false'],
      ['--nolan'],
      ['--phone'],
    ]) {
      const got = read(...argv);
      assert.equal(got.noLan, false, line(argv));
      assert.equal(got.usage, null, line(argv));
    }

    // A flag that took the command as its value. The parser's command is then
    // the default, stdio: nothing is started, and the line says how to write it.
    for (const [argv, meant, flag] of [
      [['--no-lan', 'serve'], 'serve', 'no-lan'],
      [['--no-lan', 'http', '--port', '7226'], 'http', 'no-lan'],
      [['--usb', 'pair', '--phone'], 'pair', 'usb'],
      [['--phone', 'install'], 'install', 'phone'],
    ] as const) {
      const got = read(...argv);
      assert.equal(got.command, 'stdio', line([...argv]));
      assert.ok(got.usage, line([...argv]));
      assert.ok(got.usage.includes(`fsb-mcp-server ${meant} --${flag}`), got.usage);
      assert.equal(got.usage.includes('\n'), false, 'one line');
    }

    // pair and install are about a phone when --phone was written.
    for (const [argv, usb] of [
      [['pair', '--phone'], false],
      [['pair', '--phone=true'], false],
      [['pair', '--phone', '--host', '192.168.1.23'], false],
      [['pair', '--phone', '--usb'], true],
      [['pair', '--usb', '--phone'], true],
      [['pair', '--phone', '--usb=1'], true],
      [['install', '--phone'], false],
      [['install', '--phone', '--serial', 'emulator-5554'], false],
      [['install', '--phone', '--usb', '--serial', 'emulator-5554'], true],
      [['install', '--usb', '--phone', '--apk', '/tmp/fsb.apk'], true],
    ] as const) {
      const got = read(...argv);
      assert.equal(got.phone, true, line([...argv]));
      assert.equal(got.usb, usb, line([...argv]));
      assert.equal(got.usage, null, line([...argv]));
    }
    // Without it, or with it written off, they are the browser commands.
    for (const argv of [['pair'], ['pair', '--reset'], ['pair', '--phone=false'], ['install'], ['install', '--list']]) {
      const got = read(...argv);
      assert.equal(got.phone, false, line(argv));
      assert.equal(got.usage, null, line(argv));
    }

    // `pair --phone usb` used to fall through to the browser's diagnostic
    // pairing code. It is now a usage line, and nothing is printed or installed.
    for (const argv of [['pair', '--phone', 'usb'], ['pair', '--phone=wifi'], ['install', '--phone', 'emulator-5554']]) {
      const got = read(...argv);
      assert.ok(got.usage, line(argv));
      assert.ok(got.usage.includes(`fsb-mcp-server ${argv[0]} --phone --usb`), got.usage);
    }

    // On a server --phone is still accepted and ignored, whatever follows it.
    for (const argv of [['--phone'], ['--phone', 'x'], ['serve', '--phone', 'usb'], ['stdio', '--phone=1']]) {
      assert.equal(read(...argv).usage, null, line(argv));
    }
    // Someone who asked for help gets help.
    assert.deepEqual(read('--no-lan', 'serve', '--help'), {
      command: 'help', noLan: true, phone: false, usb: false, usage: null,
    });
    // Only a flag that was given counts.
    assert.equal(readPhoneFlags('stdio', Object.create({ 'no-lan': true }) as Record<string, unknown>).noLan, false);
  });

  test('waiting for the listener answers at once when it is open and gives up when it is not', async () => {
    const server = createServer();
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
    const port = (server.address() as { port: number }).port;
    try {
      const started = Date.now();
      assert.equal(await waitForListener(port, { timeoutMs: 2_000, intervalMs: 50 }), true);
      assert.ok(Date.now() - started < 1_000);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }

    // Closed: it keeps looking for as long as it was given, then says so.
    const started = Date.now();
    assert.equal(await waitForListener(port, { timeoutMs: 400, intervalMs: 50 }), false);
    const waited = Date.now() - started;
    assert.ok(waited >= 300 && waited < 1_500, `waited ${waited} ms`);

    // A listener that opens during the wait is found.
    const late = createServer();
    const opening = delay(150).then(() => new Promise<void>((resolve) => late.listen(port, '127.0.0.1', () => resolve())));
    try {
      assert.equal(await waitForListener(port, { timeoutMs: 3_000, intervalMs: 50 }), true);
    } finally {
      await opening;
      await new Promise<void>((resolve) => late.close(() => resolve()));
    }
  });

  test('the watch does not keep a process alive', async () => {
    // A process of its own, with a home of its own and no phone. It starts a
    // controller, which watches the pairing file, and then has nothing left
    // to do. It must end by itself.
    const home = mkdtempSync(join(tmpdir(), 'fsb-lan-autostart-'));
    const source = (name: string): string => new URL(`../src/${name}`, import.meta.url).href;
    const script = `
      const [bridgeUrl, lanUrl] = process.argv.slice(-2);
      const { WebSocketBridge } = await import(bridgeUrl);
      const { startPhoneLanWhenNeeded } = await import(lanUrl);
      const lan = startPhoneLanWhenNeeded(new WebSocketBridge({ port: 0 }), { port: 0, host: '127.0.0.1' });
      console.log(JSON.stringify({ started: lan.handle() !== null }));
    `;
    try {
      const child = spawn(process.execPath, [
        '--import', 'tsx',
        '--import', new URL('./bridge-test-home.ts', import.meta.url).href,
        '--input-type=module',
        '-e', script,
        source('bridge.ts'), source('phone/lan-start.ts'),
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
        }, 10_000);
        child.on('close', (status) => {
          clearTimeout(timer);
          resolve(status ?? 1);
        });
      });
      assert.equal(outcome, 0, stderr);
      assert.deepEqual(JSON.parse(stdout.trim()), { started: false });
      // It looked, and left nothing behind in that home.
      assert.equal(existsSync(join(home, '.fsb')), false);
    } finally {
      rmSync(home, { recursive: true, force: true });
    }
  });
});
