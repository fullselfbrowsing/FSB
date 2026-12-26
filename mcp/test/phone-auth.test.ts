import './bridge-test-home.js';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import fs, {
  chmodSync,
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import os from 'node:os';
import { dirname, join } from 'node:path';
import { describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { getBridgeAuthPath, readBridgeAuthState } from '../src/bridge-auth.js';
import {
  EXPIRED_BINDING_GRACE_MS,
  findDevice,
  getPhoneAuthPath,
  migratePhoneStateAtStart,
  migratePhoneStateFromBridgeAuth,
  PHONE_FILE_BUSY,
  PHONE_KEYS_REMAIN_LINE,
  phoneKeysRemainLine,
  phoneStateRefusesStart,
  PHONE_FILE_UNREADABLE,
  readAgentCap,
  readPairingTokens,
  readPhoneAuthState,
  readPhonePairings,
  savePhoneAuthState,
  updatePhoneAuthState,
  writeAgentCap,
  type DeviceRecord,
  type PairingTokenRecord,
  type PhoneAuthState,
} from '../src/phone/phone-auth.js';

// The phone state file, ~/.fsb/phone-auth.json, and the one-time move of
// phone keys out of ~/.fsb/bridge-auth.json. Every path here is under the
// test home. A shared file is built by writing its text, and what a file
// holds is read from its text.

const SIXTY_DAYS_MS = 60 * 24 * 60 * 60 * 1000;
const STOCK_KEYS = ['version', 'allowedExtensionOrigin', 'sessionSecret', 'sessionId', 'rotatedAt'];
const MOVED_LINE = (phones: number, codes: number): string =>
  `[FSB MCP] Moved phone pairing state to ~/.fsb/phone-auth.json (${phones} phones, ${codes} pairing codes). `
  + 'The browser pairing in ~/.fsb/bridge-auth.json is unchanged.\n';

function fsbDirectory(): string {
  return dirname(getPhoneAuthPath());
}

/** A home with no ~/.fsb at all. */
function fresh(): void {
  rmSync(fsbDirectory(), { recursive: true, force: true });
}

function device(expiresAt: number | null | 'none' = Date.now() + SIXTY_DAYS_MS): DeviceRecord {
  return {
    deviceId: randomBytes(16).toString('base64url'),
    secret: randomBytes(32).toString('base64url'),
    ...(expiresAt === 'none' ? {} : { expiresAt }),
  };
}

function code(dial = 'ws://127.0.0.1:7225'): PairingTokenRecord {
  return { token: randomBytes(32).toString('base64url'), exp: Date.now() + 60_000, dial };
}

interface Session {
  version: 1;
  allowedExtensionOrigin: string | null;
  sessionSecret: string;
  sessionId: string;
  rotatedAt: number;
}

function session(origin: string | null = `chrome-extension://${'a'.repeat(32)}`): Session {
  return {
    version: 1,
    allowedExtensionOrigin: origin,
    sessionSecret: randomBytes(32).toString('base64url'),
    sessionId: randomBytes(16).toString('base64url'),
    rotatedAt: 1_700_000_000_000 + Math.floor(Math.random() * 1_000_000),
  };
}

/** Writes the shared file as text, as another program would have left it. */
function writeShared(value: unknown): string {
  const text = typeof value === 'string' ? value : `${JSON.stringify(value)}\n`;
  mkdirSync(fsbDirectory(), { recursive: true, mode: 0o700 });
  writeFileSync(getBridgeAuthPath(), text, { encoding: 'utf8', mode: 0o600 });
  return text;
}

/**
 * A shared file as a preview build of the phone support left it: the five
 * session values and the phone keys, in an order that is not the usual one.
 */
function wide(
  values: Session,
  phone: { devices?: DeviceRecord[]; pairingTokens?: PairingTokenRecord[]; fsbAgentCap?: number },
): Record<string, unknown> {
  return {
    rotatedAt: values.rotatedAt,
    ...(phone.devices ? { devices: phone.devices } : {}),
    sessionId: values.sessionId,
    version: values.version,
    ...(phone.pairingTokens ? { pairingTokens: phone.pairingTokens } : {}),
    sessionSecret: values.sessionSecret,
    ...(phone.fsbAgentCap !== undefined ? { fsbAgentCap: phone.fsbAgentCap } : {}),
    allowedExtensionOrigin: values.allowedExtensionOrigin,
  };
}

interface FileFacts {
  text: string;
  mtimeMs: number;
  ino: number;
}

function facts(path: string): FileFacts {
  const stat = lstatSync(path);
  return { text: readFileSync(path, 'utf8'), mtimeMs: stat.mtimeMs, ino: stat.ino };
}

function parsedFile(path: string): Record<string, unknown> {
  return JSON.parse(readFileSync(path, 'utf8')) as Record<string, unknown>;
}

function leftoverTempFiles(): string[] {
  return existsSync(fsbDirectory()) ? readdirSync(fsbDirectory()).filter((name) => name.endsWith('.tmp')) : [];
}

/** Every string in these records that must never be printed, logged, or returned. */
function credentials(devices: DeviceRecord[], codes: PairingTokenRecord[] = []): string[] {
  return [
    ...devices.flatMap((record) => [record.deviceId, record.secret]),
    ...codes.map((record) => record.token),
  ];
}

function assertHoldsNone(text: string, needles: string[]): void {
  for (const needle of needles) {
    assert.equal(text.includes(needle), false, 'a credential is in the text');
  }
}

interface ProbeOutcome {
  status: number | 'still running';
  stdout: string;
  stderr: string;
}

/**
 * Runs a short script in a process of its own, with this home as its home
 * directory and the same redirect the tests use. The script is given the URL
 * of phone-auth.ts and then any further arguments.
 */
async function runProbe(home: string, script: string, ...args: string[]): Promise<ProbeOutcome> {
  const child = spawn(process.execPath, [
    '--import', 'tsx',
    '--import', new URL('./bridge-test-home.ts', import.meta.url).href,
    '--input-type=module',
    '-e', script,
    new URL('../src/phone/phone-auth.ts', import.meta.url).href,
    ...args,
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
  const status = await new Promise<number | 'still running'>((resolve) => {
    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      resolve('still running');
    }, 20_000);
    child.on('close', (code) => {
      clearTimeout(timer);
      resolve(code ?? 1);
    });
  });
  return { status, stdout, stderr };
}

/**
 * The start of a probe script: the names it needs, and a function that
 * writes a wide shared file with a new session and one phone. It prints
 * nothing.
 */
const PROBE_PRELUDE = `
  const { randomBytes } = await import('node:crypto');
  const { mkdirSync, readFileSync, writeFileSync } = await import('node:fs');
  const { homedir } = await import('node:os');
  const { join } = await import('node:path');
  const directory = join(homedir(), '.fsb');
  const shared = join(directory, 'bridge-auth.json');
  const deviceId = randomBytes(16).toString('base64url');
  const deviceSecret = randomBytes(32).toString('base64url');
  const sharedKeys = () => Object.keys(JSON.parse(readFileSync(shared, 'utf8')));
  const writeWide = () => {
    mkdirSync(directory, { recursive: true, mode: 0o700 });
    writeFileSync(shared, JSON.stringify({
      devices: [{ deviceId, secret: deviceSecret, expiresAt: Date.now() + 60000 }],
      version: 1,
      allowedExtensionOrigin: null,
      sessionSecret: randomBytes(32).toString('base64url'),
      sessionId: randomBytes(16).toString('base64url'),
      rotatedAt: Date.now(),
      fsbAgentCap: 5,
    }) + '\\n', { mode: 0o600 });
  };
`;
const WIDE_PROBE_KEYS = [
  'devices', 'version', 'allowedExtensionOrigin', 'sessionSecret', 'sessionId', 'rotatedAt', 'fsbAgentCap',
];

describe('the phone state file', { concurrency: false }, () => {
  test('the phone file sits beside the browser pairing file under the test home, never the real one', () => {
    const path = getPhoneAuthPath();
    const testHome = process.env.FSB_TEST_PAIRING_DIRECTORY;
    assert.ok(testHome, 'the test home is set');
    assert.ok(path.endsWith(join('.fsb', 'phone-auth.json')));
    assert.equal(dirname(path), dirname(getBridgeAuthPath()));
    assert.ok(path.startsWith(join(testHome, '.fsb')));
    assert.equal(getPhoneAuthPath('/somewhere'), join('/somewhere', '.fsb', 'phone-auth.json'));

    // The home directory is asked for at every call: no path is kept.
    const before = os.homedir;
    const other = mkdtempSync(join(os.tmpdir(), 'fsb-phone-auth-home-'));
    try {
      os.homedir = () => other;
      syncBuiltinESMExports();
      assert.equal(getPhoneAuthPath(), join(other, '.fsb', 'phone-auth.json'));
    } finally {
      os.homedir = before;
      syncBuiltinESMExports();
      rmSync(other, { recursive: true, force: true });
    }
    assert.equal(getPhoneAuthPath(), path);
  });

  test('reading creates nothing', () => {
    fresh();
    const first = readPhoneAuthState();
    assert.deepEqual(first, { version: 1, devices: [], pairingTokens: [] });
    // A new object each call: changing one answer changes no later one.
    first.devices.push(device());
    assert.deepEqual(readPhoneAuthState(), { version: 1, devices: [], pairingTokens: [] });
    assert.equal(findDevice('d'.repeat(22)), null);
    assert.deepEqual(readPairingTokens(), []);
    assert.equal(readAgentCap(), null);
    assert.deepEqual(readPhonePairings(), { devices: [], pairingCodes: [] });
    assert.equal(existsSync(fsbDirectory()), false);
  });

  test('a write makes the directory 0700 and the file 0600 and replaces the file by rename', () => {
    fresh();
    const path = getPhoneAuthPath();
    const one = device();
    savePhoneAuthState({ version: 1, devices: [one], pairingTokens: [] });
    assert.equal(lstatSync(fsbDirectory()).mode & 0o777, 0o700);
    assert.equal(lstatSync(path).mode & 0o777, 0o600);
    assert.equal(lstatSync(path).isFile(), true);
    assert.deepEqual(leftoverTempFiles(), []);
    const text = readFileSync(path, 'utf8');
    assert.equal(text, `${JSON.stringify({ version: 1, devices: [one], pairingTokens: [] })}\n`);

    // The second write is a new file put in the old one's place, not a write into it.
    const firstInode = lstatSync(path).ino;
    savePhoneAuthState({ version: 1, devices: [one, device()], pairingTokens: [] });
    assert.notEqual(lstatSync(path).ino, firstInode);
    assert.equal(lstatSync(path).mode & 0o777, 0o600);
    assert.deepEqual(leftoverTempFiles(), []);

    // A directory and a file that were open to others are closed by the next write.
    chmodSync(fsbDirectory(), 0o755);
    chmodSync(path, 0o644);
    savePhoneAuthState({ version: 1, devices: [one], pairingTokens: [] });
    assert.equal(lstatSync(fsbDirectory()).mode & 0o777, 0o700);
    assert.equal(lstatSync(path).mode & 0o777, 0o600);
  });

  test('two writers: one that starts while another is between its read and its write is refused, and no change that returned is lost', () => {
    fresh();
    writeAgentCap(4);
    const first = device();
    const second = device();
    const path = getPhoneAuthPath();

    // The second writer runs in the gap the first leaves between reading the
    // file and renaming its new text over it, as a second process can.
    const realRename = fs.renameSync;
    let secondOutcome = 'not run';
    let armed = true;
    fs.renameSync = ((from: fs.PathLike, to: fs.PathLike): void => {
      if (armed && String(to) === path) {
        armed = false;
        try {
          updatePhoneAuthState((state) => ({ ...state, devices: [...state.devices, second] }));
          secondOutcome = 'returned';
        } catch (error) {
          secondOutcome = (error as Error).message;
        }
      }
      realRename(from, to);
    }) as typeof fs.renameSync;
    syncBuiltinESMExports();
    const started = Date.now();
    try {
      updatePhoneAuthState((state) => ({ ...state, devices: [...state.devices, first] }));
    } finally {
      fs.renameSync = realRename;
      syncBuiltinESMExports();
    }

    // Every change that returned is in the file.
    const stored = readPhoneAuthState().devices.map((entry) => entry.deviceId);
    assert.ok(stored.includes(first.deviceId), 'the first write is stored');
    if (secondOutcome === 'returned') assert.ok(stored.includes(second.deviceId), 'the second write returned and was lost');
    // And the second was refused, after a wait, with nothing from the file in the message.
    assert.equal(secondOutcome, PHONE_FILE_BUSY);
    assert.ok(Date.now() - started >= 400, 'the second writer waited for the lock before it gave up');
    assert.equal(readAgentCap(), 4);
    assert.deepEqual(readdirSync(fsbDirectory()), ['phone-auth.json'], 'the lock is removed when the write ends');
  });

  test('a lock another process holds is waited on and then refused; one left by a process that stopped is removed', () => {
    fresh();
    writeAgentCap(4);
    const path = getPhoneAuthPath();
    const lock = join(fsbDirectory(), 'phone-auth.lock');

    // A lock made a moment ago belongs to a writer that is still at work.
    writeFileSync(lock, '', { mode: 0o600 });
    const before = facts(path);
    const started = Date.now();
    assert.throws(() => writeAgentCap(2), (error: Error) => error.message === PHONE_FILE_BUSY);
    assert.ok(Date.now() - started >= 400, 'the write waited before it gave up');
    assert.ok(Date.now() - started < 3_000, 'the wait is short');
    assert.deepEqual(facts(path), before);
    assert.equal(existsSync(lock), true, 'another process\'s lock is not removed while it is fresh');
    assert.deepEqual(leftoverTempFiles(), []);

    // The same lock, last touched a minute ago, was left by a process that stopped.
    const aMinuteAgo = new Date(Date.now() - 60_000);
    fs.utimesSync(lock, aMinuteAgo, aMinuteAgo);
    writeAgentCap(2);
    assert.equal(readAgentCap(), 2);
    assert.equal(existsSync(lock), false, 'the stale lock is gone, and so is the one this write took');

    // A write that throws inside the lock still gives it back.
    assert.throws(() => updatePhoneAuthState(() => {
      throw new Error('the change failed');
    }), /^Error: the change failed$/);
    assert.equal(existsSync(lock), false);
    writeAgentCap(3);
    assert.equal(readAgentCap(), 3);
  });

  test('a lock holds a token of the write that made it, and a write whose lock was taken over while it ran leaves the new lock in place', () => {
    fresh();
    writeAgentCap(4);
    const lock = join(fsbDirectory(), 'phone-auth.lock');
    const successor = `another-writer-${randomBytes(8).toString('hex')}`;
    let own = '';
    updatePhoneAuthState((state) => {
      own = readFileSync(lock, 'utf8');
      // The step has run past the stale time, and another process has taken
      // the lock over and holds it now.
      unlinkSync(lock);
      writeFileSync(lock, successor, { mode: 0o600 });
      return { ...state, fsbAgentCap: 5 };
    });
    assert.equal(readAgentCap(), 5);
    assert.ok(own.length >= 16, 'the lock holds a token');
    assert.equal(readFileSync(lock, 'utf8'), successor, 'the other writer\'s lock is still there');
    assert.deepEqual(readdirSync(fsbDirectory()).sort(), ['phone-auth.json', 'phone-auth.lock']);
    // And it still holds off a third writer.
    assert.throws(() => writeAgentCap(6), (error: Error) => error.message === PHONE_FILE_BUSY);
    assert.equal(readAgentCap(), 5);
    unlinkSync(lock);

    // Each write has a token of its own.
    let next = '';
    updatePhoneAuthState(() => {
      next = readFileSync(lock, 'utf8');
      return null;
    });
    assert.ok(next.length >= 16);
    assert.notEqual(next, own);
    assert.equal(existsSync(lock), false);
  });

  test('of two waiters on a stale lock only one takes it over: the other finds the lock the first made since, leaves it, and waits', () => {
    fresh();
    writeAgentCap(4);
    const path = getPhoneAuthPath();
    const lock = join(fsbDirectory(), 'phone-auth.lock');
    writeFileSync(lock, 'a-process-that-stopped', { mode: 0o600 });
    const aMinuteAgo = new Date(Date.now() - 60_000);
    fs.utimesSync(lock, aMinuteAgo, aMinuteAgo);
    const before = facts(path);
    const other = `the-other-waiter-${randomBytes(8).toString('hex')}`;

    // This waiter has just looked at the lock and judged it stale. Before it
    // acts on that, the other waiter takes the same lock over and makes its
    // own, which it holds.
    // Declared read-only in the types; replaced here as the other tests replace openSync and renameSync.
    const patchable = fs as unknown as { lstatSync: typeof fs.lstatSync };
    const realLstat = fs.lstatSync;
    let armed = true;
    patchable.lstatSync = ((...args: Parameters<typeof fs.lstatSync>) => {
      const stat = realLstat(...args);
      if (armed && String(args[0]) === lock) {
        armed = false;
        unlinkSync(lock);
        writeFileSync(lock, other, { mode: 0o600 });
      }
      return stat;
    }) as typeof fs.lstatSync;
    syncBuiltinESMExports();
    const started = Date.now();
    try {
      assert.throws(() => writeAgentCap(2), (error: Error) => error.message === PHONE_FILE_BUSY);
    } finally {
      patchable.lstatSync = realLstat;
      syncBuiltinESMExports();
    }
    assert.equal(armed, false, 'the other waiter took the lock over');
    assert.ok(Date.now() - started >= 400, 'this waiter waited on the other one\'s lock');
    assert.equal(readFileSync(lock, 'utf8'), other, 'the other waiter\'s lock is still there');
    assert.deepEqual(facts(path), before);
    assert.deepEqual(readdirSync(fsbDirectory()).sort(), ['phone-auth.json', 'phone-auth.lock']);

    unlinkSync(lock);
    writeAgentCap(2);
    assert.equal(readAgentCap(), 2);
    assert.deepEqual(readdirSync(fsbDirectory()), ['phone-auth.json']);
  });

  test('a write whose lock is taken over between its last look and its removal leaves the new lock in place', () => {
    fresh();
    writeAgentCap(4);
    const lock = join(fsbDirectory(), 'phone-auth.lock');
    const successor = `another-writer-${randomBytes(8).toString('hex')}`;
    const realRename = fs.renameSync;
    const realUnlink = fs.unlinkSync;
    let takenOver = false;
    // Another process takes the lock over just before this write removes it,
    // whichever way the write goes about removing it.
    const takeOver = (target: string): void => {
      if (takenOver || target !== lock) return;
      takenOver = true;
      realUnlink(lock);
      writeFileSync(lock, successor, { mode: 0o600 });
    };
    try {
      updatePhoneAuthState((state) => {
        // The step has run past the stale time, so the lock may be taken over at any moment.
        const aMinuteAgo = new Date(Date.now() - 60_000);
        fs.utimesSync(lock, aMinuteAgo, aMinuteAgo);
        fs.renameSync = ((from: fs.PathLike, to: fs.PathLike): void => {
          takeOver(String(from));
          realRename(from, to);
        }) as typeof fs.renameSync;
        fs.unlinkSync = ((target: fs.PathLike): void => {
          takeOver(String(target));
          realUnlink(target);
        }) as typeof fs.unlinkSync;
        syncBuiltinESMExports();
        return { ...state, fsbAgentCap: 5 };
      });
    } finally {
      fs.renameSync = realRename;
      fs.unlinkSync = realUnlink;
      syncBuiltinESMExports();
    }
    assert.equal(takenOver, true, 'the other process took the lock over');
    assert.equal(readAgentCap(), 5);
    assert.equal(readFileSync(lock, 'utf8'), successor, 'the other writer\'s lock is still there');
    assert.deepEqual(readdirSync(fsbDirectory()).sort(), ['phone-auth.json', 'phone-auth.lock']);
    unlinkSync(lock);
  });

  test('a write that fails leaves the old file as it was and no temporary file behind', () => {
    fresh();
    const path = getPhoneAuthPath();
    const kept = device();
    savePhoneAuthState({ version: 1, devices: [kept], pairingTokens: [] });
    const before = facts(path);

    // The temporary file is written and synced, and then the rename fails.
    const realRename = fs.renameSync;
    let renames = 0;
    fs.renameSync = (() => {
      renames += 1;
      throw new Error('the rename failed');
    }) as typeof fs.renameSync;
    syncBuiltinESMExports();
    try {
      assert.throws(
        () => savePhoneAuthState({ version: 1, devices: [kept, device()], pairingTokens: [] }),
        /^Error: the rename failed$/,
      );
    } finally {
      fs.renameSync = realRename;
      syncBuiltinESMExports();
    }
    assert.equal(renames, 1);
    assert.deepEqual(facts(path), before);
    assert.deepEqual(readdirSync(fsbDirectory()), ['phone-auth.json']);
  });

  test('the stored shape is exactly version, devices, pairingTokens, and an optional fsbAgentCap', () => {
    fresh();
    const path = getPhoneAuthPath();
    const record = device();
    const waiting = code();
    savePhoneAuthState({ version: 1, devices: [record], pairingTokens: [waiting] });
    assert.deepEqual(Object.keys(parsedFile(path)), ['version', 'devices', 'pairingTokens']);
    savePhoneAuthState({ version: 1, devices: [record], pairingTokens: [waiting], fsbAgentCap: 4 });
    const stored = parsedFile(path);
    assert.deepEqual(Object.keys(stored), ['version', 'devices', 'pairingTokens', 'fsbAgentCap']);
    assert.deepEqual(Object.keys((stored.devices as object[])[0]), ['deviceId', 'secret', 'expiresAt']);
    assert.deepEqual(Object.keys((stored.pairingTokens as object[])[0]), ['token', 'exp', 'dial']);

    // A binding with no end is stored without the key, and one that says null keeps it.
    savePhoneAuthState({ version: 1, devices: [device('none'), device(null)], pairingTokens: [] });
    const [open, nulled] = parsedFile(path).devices as Array<Record<string, unknown>>;
    assert.deepEqual(Object.keys(open), ['deviceId', 'secret']);
    assert.equal(nulled.expiresAt, null);

    // A binding its phone ended keeps why, in the file beside this one, and reads back as it was written.
    const over: DeviceRecord = { ...device(), endedBy: 'owner_stopped' };
    savePhoneAuthState({ version: 1, devices: [over, record], pairingTokens: [] });
    assert.deepEqual(
      (parsedFile(path).devices as object[]).map((entry) => Object.keys(entry)),
      [['deviceId', 'secret', 'expiresAt'], ['deviceId', 'secret', 'expiresAt']],
    );
    assert.deepEqual(readPhoneAuthState().devices, [over, record]);

    // What a file must be to be read. The first is the control: it reads back.
    const good = { version: 1, devices: [record], pairingTokens: [waiting], fsbAgentCap: 4 };
    const empty = { version: 1, devices: [], pairingTokens: [] };
    writeFileSync(path, JSON.stringify(good), 'utf8');
    assert.deepEqual(readPhoneAuthState(), good);

    const refused: Array<[string, string]> = [
      ['an extra key', JSON.stringify({ ...good, sessionSecret: randomBytes(32).toString('base64url') })],
      ['a missing list', JSON.stringify({ version: 1, devices: [record] })],
      ['a list that is not a list', JSON.stringify({ ...good, pairingTokens: {} })],
      ['version 2', JSON.stringify({ ...good, version: 2 })],
      ['a device record with a key of another name', JSON.stringify({ ...good, devices: [{ ...record, name: 'Pixel' }] })],
      ['an ending for a reason no phone gives', JSON.stringify({ ...good, devices: [{ ...record, endedBy: 'bridge_lost' }] })],
      ['an ending that is null', JSON.stringify({ ...good, devices: [{ ...record, endedBy: null }] })],
      [
        'a secret of 31 bytes',
        JSON.stringify({ ...good, devices: [{ ...record, secret: randomBytes(31).toString('base64url') }] }),
      ],
      [
        'a secret of 33 bytes',
        JSON.stringify({ ...good, devices: [{ ...record, secret: randomBytes(33).toString('base64url') }] }),
      ],
      ['a device id of 7 characters', JSON.stringify({ ...good, devices: [{ ...record, deviceId: 'abcdefg' }] })],
      ['an expiry below zero', JSON.stringify({ ...good, devices: [{ ...record, expiresAt: -1 }] })],
      ['a token record with a fourth key', JSON.stringify({ ...good, pairingTokens: [{ ...waiting, fp: 'x' }] })],
      ['a token of 15 characters', JSON.stringify({ ...good, pairingTokens: [{ ...waiting, token: 'a'.repeat(15) }] })],
      [
        'a dial of 301 characters',
        JSON.stringify({ ...good, pairingTokens: [{ ...waiting, dial: 'w'.repeat(301) }] }),
      ],
      ['an empty dial', JSON.stringify({ ...good, pairingTokens: [{ ...waiting, dial: '' }] })],
      ['a cap that is a string', JSON.stringify({ ...good, fsbAgentCap: '4' })],
      ['a cap that is not finite', JSON.stringify(good).replace('"fsbAgentCap":4', '"fsbAgentCap":1e999')],
      ['a cap that is null', JSON.stringify({ ...good, fsbAgentCap: null })],
      ['text that is not JSON', '{"version":1,'],
      ['a list at the top', JSON.stringify([good])],
    ];
    for (const [what, text] of refused) {
      writeFileSync(path, text, 'utf8');
      assert.deepEqual(readPhoneAuthState(), empty, what);
      assert.equal(findDevice(record.deviceId), null, what);
      assert.equal(readAgentCap(), null, what);
    }
    // A dial of exactly 300 characters is the longest that is read.
    const longest = { ...good, pairingTokens: [{ ...waiting, dial: 'w'.repeat(300) }] };
    writeFileSync(path, JSON.stringify(longest), 'utf8');
    assert.deepEqual(readPhoneAuthState(), longest);

    // A file that is not the shape is read as nothing stored, and is not
    // replaced by the next write: it may be a newer build's, or a hand edit.
    writeFileSync(path, '{"version":2}', 'utf8');
    assert.throws(
      () => savePhoneAuthState({ version: 1, devices: [record], pairingTokens: [] }),
      (error: Error) => error.message === PHONE_FILE_UNREADABLE,
    );
    assert.equal(readFileSync(path, 'utf8'), '{"version":2}');
    assert.deepEqual(readPhoneAuthState(), empty);
  });

  test('a write over a file this build cannot read refuses, names the file, and leaves it byte for byte', () => {
    const kept = device();
    const waiting = code();
    const good = { version: 1, devices: [kept], pairingTokens: [waiting], fsbAgentCap: 4 };
    const cases: Array<[string, string]> = [
      ['a newer build\'s file with one more field', JSON.stringify({ ...good, names: { [kept.deviceId]: 'Pixel' } })],
      ['a hand edit that left a trailing comma', JSON.stringify(good).replace(/}$/, ',}')],
      ['version 2', JSON.stringify({ ...good, version: 2 })],
      ['text that is not JSON', 'not json'],
      ['an empty file', ''],
    ];
    const writes: Array<[string, () => unknown]> = [
      ['an update', () => updatePhoneAuthState((state) => ({ ...state, devices: [...state.devices, device()] }))],
      ['a cap write', () => writeAgentCap(2)],
      ['a save', () => savePhoneAuthState({ version: 1, devices: [], pairingTokens: [] })],
    ];
    for (const [what, text] of cases) {
      fresh();
      mkdirSync(fsbDirectory(), { recursive: true, mode: 0o700 });
      writeFileSync(getPhoneAuthPath(), text, { encoding: 'utf8', mode: 0o600 });
      const before = facts(getPhoneAuthPath());
      for (const [how, write] of writes) {
        let message = '';
        assert.throws(write, (error: Error) => {
          message = error.message;
          return true;
        }, `${how} over ${what}`);
        assert.equal(message, PHONE_FILE_UNREADABLE, `${how} over ${what}`);
        assert.ok(message.includes('~/.fsb/phone-auth.json'), 'the message names the file');
        assertHoldsNone(message, [kept.deviceId, kept.secret, waiting.token]);
        assert.deepEqual(facts(getPhoneAuthPath()), before, `${how} over ${what}`);
      }
      assert.deepEqual(leftoverTempFiles(), [], what);
      // A reader still reads it as nothing stored.
      assert.deepEqual(readPhoneAuthState(), { version: 1, devices: [], pairingTokens: [] }, what);
    }

    // A file that is there and cannot be read at all is refused the same way.
    fresh();
    savePhoneAuthState(good as PhoneAuthState);
    const readable = facts(getPhoneAuthPath());
    chmodSync(getPhoneAuthPath(), 0o000);
    try {
      assert.throws(() => writeAgentCap(3), (error: Error) => error.message === PHONE_FILE_UNREADABLE);
    } finally {
      chmodSync(getPhoneAuthPath(), 0o600);
    }
    assert.deepEqual(facts(getPhoneAuthPath()), readable);
    assert.equal(readAgentCap(), 4);

    // No file at all is not refused: the write starts from nothing.
    fresh();
    writeAgentCap(3);
    assert.deepEqual(readPhoneAuthState(), { version: 1, devices: [], pairingTokens: [], fsbAgentCap: 3 });
  });

  test('the move leaves both files as they were when the phone file is one this build cannot read', () => {
    fresh();
    writeShared(wide(session(), { devices: [device()], pairingTokens: [code()], fsbAgentCap: 4 }));
    const newer = `${JSON.stringify({ version: 1, devices: [device()], pairingTokens: [], names: {} })}\n`;
    writeFileSync(getPhoneAuthPath(), newer, { encoding: 'utf8', mode: 0o600 });
    const sharedBefore = facts(getBridgeAuthPath());
    const phoneBefore = facts(getPhoneAuthPath());
    assert.deepEqual(migratePhoneStateFromBridgeAuth(), { moved: false, reason: 'phone-file-unreadable' });
    assert.deepEqual(facts(getBridgeAuthPath()), sharedBefore);
    assert.deepEqual(facts(getPhoneAuthPath()), phoneBefore);
    assert.deepEqual(leftoverTempFiles(), []);
    fresh();
  });

  test('a state that fails the check is not written', () => {
    fresh();
    const path = getPhoneAuthPath();
    const kept = device();
    savePhoneAuthState({ version: 1, devices: [kept], pairingTokens: [] });
    const before = facts(path);

    const givenId = 'device-id-given-to-the-save';
    const givenSecret = 'a-secret-that-is-not-thirty-two-bytes';
    const bad: unknown[] = [
      { version: 1, devices: [{ deviceId: givenId, secret: givenSecret }], pairingTokens: [] },
      { version: 1, devices: [kept], pairingTokens: [], fsbAgentCap: Number.NaN },
      { version: 1, devices: [kept], pairingTokens: [], fsbAgentCap: Number.POSITIVE_INFINITY },
      { version: 1, devices: [kept], pairingTokens: [], sessionSecret: givenSecret },
      { version: 1, devices: [kept] },
      { version: 2, devices: [kept], pairingTokens: [] },
      null,
    ];
    for (const state of bad) {
      let message = '';
      assert.throws(() => savePhoneAuthState(state as PhoneAuthState), (error: Error) => {
        message = error.message;
        return true;
      });
      assert.equal(message, 'Phone pairing state is invalid');
      assertHoldsNone(message, [givenId, givenSecret, kept.deviceId, kept.secret]);
      assert.deepEqual(facts(path), before);
    }

    // An update that returns such a state is refused the same way.
    assert.throws(
      () => updatePhoneAuthState((state) => ({ ...state, devices: [{ deviceId: givenId, secret: givenSecret }] })),
      /^Error: Phone pairing state is invalid$/,
    );
    assert.throws(() => writeAgentCap(Number.NaN), /^Error: Phone pairing state is invalid$/);
    assert.deepEqual(facts(path), before);
    assert.deepEqual(leftoverTempFiles(), []);
  });

  test('a file swapped for a link after it is looked at is not followed, and ~/.fsb as a link is not read through', () => {
    const scratch = mkdtempSync(join(os.tmpdir(), 'fsb-phone-auth-swap-'));
    try {
      // A file elsewhere that would read as a paired phone.
      const planted = device();
      const elsewhere = join(scratch, 'elsewhere.json');
      writeFileSync(elsewhere, `${JSON.stringify({ version: 1, devices: [planted], pairingTokens: [] })}\n`, 'utf8');

      // The phone file is a regular file when it is looked at, and a link to
      // that file by the time it is read.
      fresh();
      const kept = device();
      savePhoneAuthState({ version: 1, devices: [kept], pairingTokens: [] });
      const path = getPhoneAuthPath();
      const realLstat = fs.lstatSync;
      let swapped = false;
      (fs as unknown as { lstatSync: (...args: unknown[]) => unknown }).lstatSync = (target: unknown, ...rest: unknown[]) => {
        const answer = (realLstat as (...args: unknown[]) => unknown).call(fs, target, ...rest);
        if (!swapped && String(target) === path) {
          swapped = true;
          unlinkSync(path);
          symlinkSync(elsewhere, path);
        }
        return answer;
      };
      syncBuiltinESMExports();
      let read: PhoneAuthState;
      let found: DeviceRecord | null;
      try {
        read = readPhoneAuthState();
        found = findDevice(planted.deviceId);
      } finally {
        (fs as unknown as { lstatSync: unknown }).lstatSync = realLstat;
        syncBuiltinESMExports();
      }
      assert.equal(swapped, true);
      assert.deepEqual(read.devices, []);
      assert.equal(found, null);

      // ~/.fsb itself a link to a directory that holds a phone file.
      fresh();
      const realDirectory = join(scratch, 'real-directory');
      mkdirSync(realDirectory);
      writeFileSync(
        join(realDirectory, 'phone-auth.json'),
        `${JSON.stringify({ version: 1, devices: [planted], pairingTokens: [], fsbAgentCap: 4 })}\n`,
        'utf8',
      );
      symlinkSync(realDirectory, fsbDirectory());
      assert.deepEqual(readPhoneAuthState(), { version: 1, devices: [], pairingTokens: [] });
      assert.equal(findDevice(planted.deviceId), null);
      assert.equal(readAgentCap(), null);
      assert.deepEqual(readPhonePairings(), { devices: [], pairingCodes: [] });
      unlinkSync(fsbDirectory());
    } finally {
      fresh();
      rmSync(scratch, { recursive: true, force: true });
    }
  });

  test('a symlink or a directory at the path is refused on read and on write and left in place', () => {
    const scratch = mkdtempSync(join(os.tmpdir(), 'fsb-phone-auth-link-'));
    try {
      // A symlink to a file that would read as a paired phone.
      fresh();
      const path = getPhoneAuthPath();
      const planted = device();
      const elsewhere = join(scratch, 'elsewhere.json');
      const plantedText = `${JSON.stringify({ version: 1, devices: [planted], pairingTokens: [] })}\n`;
      writeFileSync(elsewhere, plantedText, 'utf8');
      mkdirSync(fsbDirectory(), { recursive: true, mode: 0o700 });
      symlinkSync(elsewhere, path);
      assert.deepEqual(readPhoneAuthState(), { version: 1, devices: [], pairingTokens: [] });
      assert.equal(findDevice(planted.deviceId), null);
      assert.throws(
        () => savePhoneAuthState({ version: 1, devices: [device()], pairingTokens: [] }),
        /^Error: Pairing state target is unavailable$/,
      );
      assert.throws(() => writeAgentCap(3), /^Error: Pairing state target is unavailable$/);
      assert.equal(lstatSync(path).isSymbolicLink(), true);
      assert.equal(readFileSync(elsewhere, 'utf8'), plantedText);
      assert.deepEqual(leftoverTempFiles(), []);

      // A symlink that points nowhere is refused too, and nothing is made where it points.
      unlinkSync(path);
      const nowhere = join(scratch, 'nowhere.json');
      symlinkSync(nowhere, path);
      assert.throws(
        () => savePhoneAuthState({ version: 1, devices: [device()], pairingTokens: [] }),
        /^Error: Pairing state target is unavailable$/,
      );
      assert.equal(lstatSync(path).isSymbolicLink(), true);
      assert.equal(existsSync(nowhere), false);

      // A directory where the file belongs.
      fresh();
      mkdirSync(path, { recursive: true });
      assert.deepEqual(readPhoneAuthState(), { version: 1, devices: [], pairingTokens: [] });
      assert.throws(
        () => savePhoneAuthState({ version: 1, devices: [device()], pairingTokens: [] }),
        /^Error: Pairing state target is unavailable$/,
      );
      assert.equal(lstatSync(path).isDirectory(), true);
      assert.deepEqual(readdirSync(path), []);
      assert.deepEqual(leftoverTempFiles(), []);

      // ~/.fsb itself a symlink to another directory: nothing is written through it.
      fresh();
      const realDirectory = join(scratch, 'real-directory');
      mkdirSync(realDirectory);
      symlinkSync(realDirectory, fsbDirectory());
      assert.throws(
        () => savePhoneAuthState({ version: 1, devices: [device()], pairingTokens: [] }),
        /^Error: Pairing state directory is unavailable$/,
      );
      assert.equal(lstatSync(fsbDirectory()).isSymbolicLink(), true);
      assert.deepEqual(readdirSync(realDirectory), []);
      unlinkSync(fsbDirectory());
    } finally {
      fresh();
      rmSync(scratch, { recursive: true, force: true });
    }
  });

  test('every write drops a binding that ran out more than a day ago, and keeps one that ran out since', () => {
    fresh();
    const now = Date.now();
    const live = device(now + SIXTY_DAYS_MS);
    const justRanOut = device(now - 1_000);
    const atTheGrace = device(now - EXPIRED_BINDING_GRACE_MS);
    const pastTheGrace = device(now - EXPIRED_BINDING_GRACE_MS - 1);
    const longGone = device(now - SIXTY_DAYS_MS);
    const unending = device(null);
    const noExpiry = device('none');
    const all = [live, justRanOut, atTheGrace, pastTheGrace, longGone, unending, noExpiry];
    const kept = [live, justRanOut, atTheGrace, unending, noExpiry];
    assert.equal(EXPIRED_BINDING_GRACE_MS, 24 * 60 * 60 * 1000);

    // An update, at the clock reading the caller gives.
    const saved = updatePhoneAuthState((state) => ({ ...state, devices: all }), { now });
    assert.deepEqual(saved.devices, kept, 'the update returns what it wrote');
    assert.deepEqual(readPhoneAuthState().devices, kept);

    // A write of anything else drops them too: here, the cap.
    fresh();
    mkdirSync(fsbDirectory(), { recursive: true, mode: 0o700 });
    writeFileSync(
      getPhoneAuthPath(),
      `${JSON.stringify({ version: 1, devices: all, pairingTokens: [] })}\n`,
      { encoding: 'utf8', mode: 0o600 },
    );
    assert.equal(readPhoneAuthState().devices.length, all.length, 'a read drops nothing');
    writeAgentCap(2);
    const afterCap = readPhoneAuthState().devices.map((record) => record.deviceId);
    for (const record of [live, unending, noExpiry]) assert.ok(afterCap.includes(record.deviceId));
    for (const record of [pastTheGrace, longGone]) assert.equal(afterCap.includes(record.deviceId), false);

    // And a save.
    savePhoneAuthState({ version: 1, devices: [longGone, live], pairingTokens: [] });
    assert.deepEqual(readPhoneAuthState().devices, [live]);
    fresh();
  });

  test('every write drops a pairing code that has run out, and keeps one that has not', () => {
    fresh();
    const now = Date.now();
    const ranOut = { ...code(), exp: now - 1 };
    const atTheEnd = { ...code(), exp: now };
    const waiting = { ...code(), exp: now + 60_000 };
    const kept = device();

    const saved = updatePhoneAuthState(
      (state) => ({ ...state, devices: [kept], pairingTokens: [ranOut, atTheEnd, waiting] }),
      { now },
    );
    // A code is spent up to and at its exp, so one whose exp is now is kept.
    assert.deepEqual(saved.pairingTokens, [atTheEnd, waiting]);
    assert.deepEqual(readPairingTokens(), [atTheEnd, waiting]);

    // Codes left by commands that were never scanned go at the next write of any kind.
    fresh();
    mkdirSync(fsbDirectory(), { recursive: true, mode: 0o700 });
    const printedAndLeft = Array.from({ length: 5 }, (_, index) => ({ ...code(), exp: now - 60_000 * (index + 1) }));
    writeFileSync(
      getPhoneAuthPath(),
      `${JSON.stringify({ version: 1, devices: [kept], pairingTokens: [...printedAndLeft, waiting] })}\n`,
      { encoding: 'utf8', mode: 0o600 },
    );
    assert.equal(readPairingTokens().length, 6, 'a read drops nothing');
    writeAgentCap(3);
    assert.deepEqual(readPairingTokens(), [waiting]);
    assert.deepEqual(readPhoneAuthState().devices, [kept]);
    fresh();
  });

  test('a device is found by its id, and one that is not stored is null', () => {
    fresh();
    const first = device();
    const second = device(null);
    savePhoneAuthState({ version: 1, devices: [first, second], pairingTokens: [] });
    assert.deepEqual(findDevice(first.deviceId), first);
    assert.deepEqual(findDevice(second.deviceId), second);
    assert.equal(findDevice(device().deviceId), null);
    assert.equal(findDevice(first.deviceId.slice(0, 8)), null);
    assert.equal(findDevice(''), null);
  });

  test('codes and the agent cap are read back as written, and an update keeps what it does not change', () => {
    fresh();
    const paired = device();
    const cable = code();
    const wifi = code('wss://192.168.1.23:7227');
    savePhoneAuthState({ version: 1, devices: [paired], pairingTokens: [cable] });

    const saved = updatePhoneAuthState((state) => ({ ...state, pairingTokens: [...state.pairingTokens, wifi] }));
    assert.deepEqual(saved, { version: 1, devices: [paired], pairingTokens: [cable, wifi] });
    assert.deepEqual(readPairingTokens(), [cable, wifi]);
    assert.equal(readAgentCap(), null);

    writeAgentCap(5);
    assert.equal(readAgentCap(), 5);
    assert.deepEqual(readPairingTokens(), [cable, wifi]);
    assert.deepEqual(findDevice(paired.deviceId), paired);

    // The cap is stored as given. The range is the caller's business.
    writeAgentCap(500);
    assert.equal(readAgentCap(), 500);

    const added = device();
    updatePhoneAuthState((state) => ({ ...state, devices: [...state.devices, added], pairingTokens: [wifi] }));
    assert.deepEqual(readPhoneAuthState(), {
      version: 1,
      devices: [paired, added],
      pairingTokens: [wifi],
      fsbAgentCap: 500,
    });
  });

  test('readPhonePairings names devices and codes and carries no credential', () => {
    fresh();
    const ending = device();
    const open = device('none');
    const nulled = device(null);
    const cable = code();
    const wifi = code('wss://192.168.1.23:7227');
    savePhoneAuthState({ version: 1, devices: [ending, open, nulled], pairingTokens: [cable, wifi], fsbAgentCap: 2 });

    const pairings = readPhonePairings();
    assert.deepEqual(Object.keys(pairings), ['devices', 'pairingCodes']);
    for (const entry of pairings.devices) assert.deepEqual(Object.keys(entry), ['deviceId', 'expiresAt']);
    for (const entry of pairings.pairingCodes) assert.deepEqual(Object.keys(entry), ['dial', 'exp']);
    assert.deepEqual(pairings.devices, [
      { deviceId: ending.deviceId, expiresAt: ending.expiresAt },
      { deviceId: open.deviceId, expiresAt: null },
      { deviceId: nulled.deviceId, expiresAt: null },
    ]);
    assert.deepEqual(pairings.pairingCodes, [
      { dial: cable.dial, exp: cable.exp },
      { dial: wifi.dial, exp: wifi.exp },
    ]);
    const serialized = JSON.stringify(pairings);
    assertHoldsNone(serialized, [ending.secret, open.secret, nulled.secret, cable.token, wifi.token]);
  });

  test('the migration moves the three phone keys and leaves the five session keys as they were, in their usual order', () => {
    fresh();
    const values = session();
    const paired = device();
    const waiting = code();
    writeShared(wide(values, { devices: [paired], pairingTokens: [waiting], fsbAgentCap: 6 }));
    assert.notDeepEqual(Object.keys(parsedFile(getBridgeAuthPath())).slice(0, 5), STOCK_KEYS);

    const result = migratePhoneStateFromBridgeAuth();
    assert.deepEqual(result, { moved: true, devices: 1, pairingTokens: 1, agentCap: true });

    const sharedText = readFileSync(getBridgeAuthPath(), 'utf8');
    const shared = JSON.parse(sharedText) as Record<string, unknown>;
    assert.deepEqual(Object.keys(shared), STOCK_KEYS);
    assert.deepEqual(shared, { ...values });
    assert.equal(sharedText, `${JSON.stringify(values)}\n`);
    assert.equal(sharedText.endsWith('\n'), true);
    assert.equal(sharedText.endsWith('\n\n'), false);
    assert.equal(lstatSync(getBridgeAuthPath()).mode & 0o777, 0o600);
    assert.equal(lstatSync(getBridgeAuthPath()).isFile(), true);
    assert.notEqual(readBridgeAuthState(), null);

    assert.deepEqual(parsedFile(getPhoneAuthPath()), {
      version: 1,
      devices: [paired],
      pairingTokens: [waiting],
      fsbAgentCap: 6,
    });
    assert.equal(lstatSync(getPhoneAuthPath()).mode & 0o777, 0o600);
    assert.equal(lstatSync(fsbDirectory()).mode & 0o777, 0o700);
    assert.deepEqual(leftoverTempFiles(), []);

    // A second run finds a five-key file and has nothing to do.
    const after = facts(getBridgeAuthPath());
    assert.deepEqual(migratePhoneStateFromBridgeAuth(), { moved: false, reason: 'nothing-to-move' });
    assert.deepEqual(facts(getBridgeAuthPath()), after);

    // One phone key is enough, a null origin is carried as null, and the counts are what was held.
    for (const phone of [{ devices: [device()] }, { pairingTokens: [code(), code()] }, { fsbAgentCap: 2 }, { devices: [] }]) {
      fresh();
      const unbound = session(null);
      writeShared(wide(unbound, phone));
      assert.deepEqual(migratePhoneStateFromBridgeAuth(), {
        moved: true,
        devices: phone.devices?.length ?? 0,
        pairingTokens: phone.pairingTokens?.length ?? 0,
        agentCap: phone.fsbAgentCap !== undefined,
      });
      assert.equal(readFileSync(getBridgeAuthPath(), 'utf8'), `${JSON.stringify(unbound)}\n`);
      const stored = existsSync(getPhoneAuthPath()) ? parsedFile(getPhoneAuthPath()) : null;
      if (phone.devices?.length === 0) {
        // An empty list is nothing to store, so no phone file is made for it.
        assert.equal(stored, null);
      } else {
        assert.deepEqual(stored, {
          version: 1,
          devices: phone.devices ?? [],
          pairingTokens: phone.pairingTokens ?? [],
          ...(phone.fsbAgentCap !== undefined ? { fsbAgentCap: phone.fsbAgentCap } : {}),
        });
      }
    }
  });

  test('records already in the phone file are kept, the shared file adds only phones and a cap that are new, and no code', () => {
    fresh();
    const inBoth = device();
    const onlyInPhone = device();
    const onlyInShared = device();
    const codeInBoth = code();
    const codeOnlyInShared = code('wss://192.168.1.23:7227');
    // The phone file first, while there is no shared file to move.
    savePhoneAuthState({
      version: 1,
      devices: [inBoth, onlyInPhone],
      pairingTokens: [codeInBoth],
      fsbAgentCap: 3,
    });
    const otherSecret = randomBytes(32).toString('base64url');
    const values = session();
    writeShared(wide(values, {
      devices: [{ ...inBoth, secret: otherSecret }, onlyInShared],
      pairingTokens: [{ ...codeInBoth, dial: 'ws://127.0.0.1:9999' }, codeOnlyInShared],
      fsbAgentCap: 9,
    }));

    // A phone file that is there may be one a run that was stopped wrote, and
    // a code spent from it since must not come back: no code is carried into
    // it. The count is of the shared file's codes that the phone file holds.
    assert.deepEqual(migratePhoneStateFromBridgeAuth(), { moved: true, devices: 2, pairingTokens: 1, agentCap: true });
    assert.deepEqual(parsedFile(getPhoneAuthPath()), {
      version: 1,
      devices: [inBoth, onlyInPhone, onlyInShared],
      pairingTokens: [codeInBoth],
      fsbAgentCap: 3,
    });
    assert.equal(readFileSync(getPhoneAuthPath(), 'utf8').includes(codeOnlyInShared.token), false);
    assert.equal(readFileSync(getPhoneAuthPath(), 'utf8').includes(otherSecret), false);
    assert.equal(readFileSync(getBridgeAuthPath(), 'utf8'), `${JSON.stringify(values)}\n`);

    // Everything the shared file holds is already stored: the phone file is not written again.
    const phoneBefore = facts(getPhoneAuthPath());
    writeShared(wide(values, { devices: [onlyInShared], pairingTokens: [codeInBoth], fsbAgentCap: 9 }));
    assert.deepEqual(migratePhoneStateFromBridgeAuth(), { moved: true, devices: 1, pairingTokens: 1, agentCap: true });
    assert.deepEqual(facts(getPhoneAuthPath()), phoneBefore);
    assert.deepEqual(Object.keys(parsedFile(getBridgeAuthPath())), STOCK_KEYS);
  });

  test('when the phone file cannot be written the shared file is left byte for byte as it was', () => {
    fresh();
    const paired = device();
    writeShared(wide(session(), { devices: [paired], pairingTokens: [code()], fsbAgentCap: 4 }));
    mkdirSync(getPhoneAuthPath());
    const before = facts(getBridgeAuthPath());

    assert.deepEqual(migratePhoneStateFromBridgeAuth(), { moved: false, reason: 'phone-file-unwritable' });
    assert.deepEqual(facts(getBridgeAuthPath()), before);
    assert.equal(lstatSync(getPhoneAuthPath()).isDirectory(), true);
    assert.deepEqual(readdirSync(getPhoneAuthPath()), []);
    assert.deepEqual(leftoverTempFiles(), []);

    // A symlink where the phone file belongs stops it the same way, and nothing is written through it.
    fresh();
    const scratch = mkdtempSync(join(os.tmpdir(), 'fsb-phone-auth-unwritable-'));
    try {
      writeShared(wide(session(), { devices: [paired] }));
      const elsewhere = join(scratch, 'elsewhere.json');
      symlinkSync(elsewhere, getPhoneAuthPath());
      const sharedBefore = facts(getBridgeAuthPath());
      assert.deepEqual(migratePhoneStateFromBridgeAuth(), { moved: false, reason: 'phone-file-unwritable' });
      assert.deepEqual(facts(getBridgeAuthPath()), sharedBefore);
      assert.equal(existsSync(elsewhere), false);
    } finally {
      rmSync(scratch, { recursive: true, force: true });
    }
  });

  test('a shared file that does not validate under the old shape is left byte for byte as it was', () => {
    const paired = device();
    const cases: Array<[string, unknown]> = [
      [
        'a bad device record',
        wide(session(), { devices: [{ ...paired, secret: randomBytes(31).toString('base64url') }] }),
      ],
      ['a sixth unknown key beside a phone key', { ...wide(session(), { devices: [paired] }), profile: 'work' }],
      [
        'a session secret of the wrong length',
        wide({ ...session(), sessionSecret: randomBytes(24).toString('base64url') }, { devices: [paired] }),
      ],
      ['a session id of the wrong length', wide({ ...session(), sessionId: 'short' }, { devices: [paired] })],
      [
        'a device origin where the extension origin belongs',
        wide(session(`fsb-device://${paired.deviceId}`), { devices: [paired] }),
      ],
      ['a missing session key', { version: 1, sessionId: session().sessionId, devices: [paired] }],
      ['a code list that is not a list', { ...wide(session(), {}), pairingTokens: 'none' }],
      ['a cap that is not a number', { ...wide(session(), {}), fsbAgentCap: '8' }],
      ['text that is not JSON', '{"version":1,"devices":['],
      ['a list at the top', [wide(session(), { devices: [paired] })]],
    ];
    for (const [what, value] of cases) {
      fresh();
      writeShared(value);
      const before = facts(getBridgeAuthPath());
      assert.deepEqual(migratePhoneStateFromBridgeAuth(), { moved: false, reason: 'shared-file-invalid' }, what);
      assert.deepEqual(facts(getBridgeAuthPath()), before, what);
      assert.equal(existsSync(getPhoneAuthPath()), false, what);
      assert.deepEqual(leftoverTempFiles(), [], what);
    }

    // A symlink at the shared path, to a file that would otherwise be moved.
    fresh();
    const scratch = mkdtempSync(join(os.tmpdir(), 'fsb-phone-auth-shared-link-'));
    try {
      const elsewhere = join(scratch, 'elsewhere.json');
      const text = `${JSON.stringify(wide(session(), { devices: [paired] }))}\n`;
      writeFileSync(elsewhere, text, 'utf8');
      mkdirSync(fsbDirectory(), { recursive: true, mode: 0o700 });
      symlinkSync(elsewhere, getBridgeAuthPath());
      const before = facts(elsewhere);
      assert.deepEqual(migratePhoneStateFromBridgeAuth(), { moved: false, reason: 'shared-file-invalid' });
      assert.equal(lstatSync(getBridgeAuthPath()).isSymbolicLink(), true);
      assert.deepEqual(facts(elsewhere), before);
      assert.equal(existsSync(getPhoneAuthPath()), false);
    } finally {
      fresh();
      rmSync(scratch, { recursive: true, force: true });
    }

    // A directory at the shared path.
    fresh();
    mkdirSync(getBridgeAuthPath(), { recursive: true });
    assert.deepEqual(migratePhoneStateFromBridgeAuth(), { moved: false, reason: 'shared-file-invalid' });
    assert.equal(lstatSync(getBridgeAuthPath()).isDirectory(), true);
    assert.equal(existsSync(getPhoneAuthPath()), false);
  });

  test('with nothing to move the migration writes nothing', () => {
    fresh();
    writeShared(session());
    const before = facts(getBridgeAuthPath());
    assert.deepEqual(migratePhoneStateFromBridgeAuth(), { moved: false, reason: 'nothing-to-move' });
    assert.deepEqual(facts(getBridgeAuthPath()), before);
    assert.equal(existsSync(getPhoneAuthPath()), false);
    assert.deepEqual(readdirSync(fsbDirectory()), ['bridge-auth.json']);

    // A file with no phone key is not this module's to judge, whatever else it holds.
    for (const value of [{ ...session(), sessionSecret: 'short' }, { ...session(), profile: 'work' }, {}]) {
      fresh();
      writeShared(value);
      const unchanged = facts(getBridgeAuthPath());
      assert.deepEqual(migratePhoneStateFromBridgeAuth(), { moved: false, reason: 'nothing-to-move' });
      assert.deepEqual(facts(getBridgeAuthPath()), unchanged);
      assert.equal(existsSync(getPhoneAuthPath()), false);
    }
  });

  test('with no shared file the migration creates neither file', () => {
    fresh();
    assert.deepEqual(migratePhoneStateFromBridgeAuth(), { moved: false, reason: 'no-shared-file' });
    assert.equal(existsSync(fsbDirectory()), false);

    mkdirSync(fsbDirectory(), { mode: 0o700 });
    assert.deepEqual(migratePhoneStateFromBridgeAuth(), { moved: false, reason: 'no-shared-file' });
    assert.deepEqual(readdirSync(fsbDirectory()), []);

    // A phone file that is already there is left as it is.
    savePhoneAuthState({ version: 1, devices: [device()], pairingTokens: [] });
    const before = facts(getPhoneAuthPath());
    assert.deepEqual(migratePhoneStateFromBridgeAuth(), { moved: false, reason: 'no-shared-file' });
    assert.deepEqual(facts(getPhoneAuthPath()), before);
    assert.equal(existsSync(getBridgeAuthPath()), false);
  });

  test('a shared file that changes while the migration runs is not overwritten', () => {
    fresh();
    const paired = device();
    const waiting = code();
    const phone = { devices: [paired], pairingTokens: [waiting], fsbAgentCap: 7 };
    const first = session();
    const second = session(null);
    writeShared(wide(first, phone));

    // In the gap between the two writes another process stores a new session.
    let written = '';
    let calls = 0;
    const result = migratePhoneStateFromBridgeAuth({
      afterPhoneFileWritten: () => {
        calls += 1;
        // The phone file is already in place when the gap opens.
        assert.deepEqual(parsedFile(getPhoneAuthPath()), { version: 1, ...phone });
        written = writeShared(wide(second, phone));
      },
    });
    assert.equal(calls, 1);
    assert.deepEqual(result, { moved: false, reason: 'shared-file-changed' });
    assert.equal(readFileSync(getBridgeAuthPath(), 'utf8'), written);
    assert.deepEqual(parsedFile(getPhoneAuthPath()), { version: 1, ...phone });

    // The next run finishes the move with the session that was stored in the gap.
    const phoneBefore = facts(getPhoneAuthPath());
    assert.deepEqual(migratePhoneStateFromBridgeAuth(), { moved: true, devices: 1, pairingTokens: 1, agentCap: true });
    const sharedText = readFileSync(getBridgeAuthPath(), 'utf8');
    assert.deepEqual(Object.keys(JSON.parse(sharedText) as object), STOCK_KEYS);
    assert.equal(sharedText, `${JSON.stringify(second)}\n`);
    assert.equal(sharedText.includes(first.sessionSecret), false);
    assert.deepEqual(facts(getPhoneAuthPath()), phoneBefore);
  });

  test('the move replaces the shared file only while it holds that file\'s lock, and gives the lock back', () => {
    fresh();
    const values = session();
    writeShared(wide(values, { devices: [device()] }));
    const lock = join(fsbDirectory(), 'bridge-auth.lock');
    const realRename = fs.renameSync;
    const heldAtRewrite: boolean[] = [];
    fs.renameSync = ((from: fs.PathLike, to: fs.PathLike): void => {
      if (String(to) === getBridgeAuthPath()) heldAtRewrite.push(existsSync(lock));
      realRename(from, to);
    }) as typeof fs.renameSync;
    syncBuiltinESMExports();
    try {
      assert.deepEqual(migratePhoneStateFromBridgeAuth(), { moved: true, devices: 1, pairingTokens: 0, agentCap: false });
    } finally {
      fs.renameSync = realRename;
      syncBuiltinESMExports();
    }
    assert.deepEqual(heldAtRewrite, [true]);
    assert.equal(readFileSync(getBridgeAuthPath(), 'utf8'), `${JSON.stringify(values)}\n`);
    assert.deepEqual(readdirSync(fsbDirectory()).sort(), ['bridge-auth.json', 'phone-auth.json']);
  });

  test('a shared file whose lock another process holds is left as it is, and the move finishes once the lock is gone', () => {
    fresh();
    const values = session();
    const text = writeShared(wide(values, { devices: [device()] }));
    const lock = join(fsbDirectory(), 'bridge-auth.lock');
    writeFileSync(lock, 'another-process', { mode: 0o600 });

    assert.deepEqual(migratePhoneStateFromBridgeAuth(), { moved: false, reason: 'shared-file-changed' });
    assert.equal(readFileSync(getBridgeAuthPath(), 'utf8'), text);
    assert.equal(readFileSync(lock, 'utf8'), 'another-process', 'the other process keeps its lock');
    assert.deepEqual(leftoverTempFiles(), []);

    unlinkSync(lock);
    assert.deepEqual(migratePhoneStateFromBridgeAuth(), { moved: true, devices: 1, pairingTokens: 0, agentCap: false });
    assert.equal(readFileSync(getBridgeAuthPath(), 'utf8'), `${JSON.stringify(values)}\n`);
    assert.deepEqual(readdirSync(fsbDirectory()).sort(), ['bridge-auth.json', 'phone-auth.json']);
  });

  test('a run stopped between its two writes cannot bring a spent code back, and a code that ran out is not carried', () => {
    fresh();
    const paired = device();
    const spent = code();
    const ranOut = { ...code(), exp: Date.now() - 1 };
    writeShared(wide(session(), { devices: [paired], pairingTokens: [spent, ranOut] }));

    // The run is stopped in the gap: the phone file is written, the shared file still holds the codes.
    assert.throws(() => migratePhoneStateFromBridgeAuth({
      afterPhoneFileWritten: () => {
        throw new Error('the process was stopped');
      },
    }), /^Error: the process was stopped$/);
    assert.deepEqual(parsedFile(getPhoneAuthPath()), { version: 1, devices: [paired], pairingTokens: [spent] });
    assert.equal(readFileSync(getBridgeAuthPath(), 'utf8').includes(spent.token), true);

    // Another process, which had settled, spends the code from the phone file.
    writeFileSync(
      getPhoneAuthPath(),
      `${JSON.stringify({ version: 1, devices: [paired, device()], pairingTokens: [] })}\n`,
      { encoding: 'utf8', mode: 0o600 },
    );

    // The next run finishes the move and does not bring the code back.
    assert.deepEqual(migratePhoneStateFromBridgeAuth(), { moved: true, devices: 1, pairingTokens: 0, agentCap: false });
    assert.deepEqual(readPairingTokens(), []);
    assert.deepEqual(Object.keys(parsedFile(getBridgeAuthPath())), STOCK_KEYS);
    fresh();
  });

  test('a shared file that is as it was read and cannot be rewritten is answered once, and the move is not tried again', () => {
    fresh();
    const values = session();
    const text = writeShared(wide(values, { devices: [device()], pairingTokens: [code()] }));
    const realRename = fs.renameSync;
    let sharedRewrites = 0;
    fs.renameSync = ((from: fs.PathLike, to: fs.PathLike): void => {
      if (String(to) === getBridgeAuthPath()) {
        sharedRewrites += 1;
        throw Object.assign(new Error('EACCES: permission denied, rename'), { code: 'EACCES' });
      }
      realRename(from, to);
    }) as typeof fs.renameSync;
    syncBuiltinESMExports();
    const lines: string[] = [];
    try {
      assert.deepEqual(migratePhoneStateFromBridgeAuth(), { moved: false, reason: 'shared-file-unwritable' });
      assert.equal(sharedRewrites, 1);
      // The start call, which runs the move again only while another writer changes the file.
      migratePhoneStateAtStart({ stderr: (line) => lines.push(line) });
      assert.equal(sharedRewrites, 2, 'one run, not three');
    } finally {
      fs.renameSync = realRename;
      syncBuiltinESMExports();
    }
    assert.equal(readFileSync(getBridgeAuthPath(), 'utf8'), text);
    assert.deepEqual(leftoverTempFiles(), []);
    fresh();
  });

  test('a shared file removed while the migration runs is not made again', () => {
    fresh();
    const paired = device();
    const waiting = code();
    writeShared(wide(session(), { devices: [paired], pairingTokens: [waiting] }));

    const result = migratePhoneStateFromBridgeAuth({
      afterPhoneFileWritten: () => unlinkSync(getBridgeAuthPath()),
    });
    assert.deepEqual(result, { moved: false, reason: 'shared-file-changed' });
    assert.equal(existsSync(getBridgeAuthPath()), false);
    assert.deepEqual(parsedFile(getPhoneAuthPath()), { version: 1, devices: [paired], pairingTokens: [waiting] });
    assert.deepEqual(readdirSync(fsbDirectory()), ['phone-auth.json']);

    assert.deepEqual(migratePhoneStateFromBridgeAuth(), { moved: false, reason: 'no-shared-file' });
    assert.equal(existsSync(getBridgeAuthPath()), false);

    // A shared file that became a directory in the gap is left as one.
    fresh();
    writeShared(wide(session(), { devices: [paired] }));
    const replaced = migratePhoneStateFromBridgeAuth({
      afterPhoneFileWritten: () => {
        unlinkSync(getBridgeAuthPath());
        mkdirSync(getBridgeAuthPath());
      },
    });
    assert.deepEqual(replaced, { moved: false, reason: 'shared-file-changed' });
    assert.equal(lstatSync(getBridgeAuthPath()).isDirectory(), true);
  });

  test('the first phone-state read in a fresh process runs the migration', async () => {
    // A process of its own with a home of its own. It writes a wide shared
    // file, then asks which phones are paired, and does nothing else. It
    // prints key lists and booleans only.
    const home = mkdtempSync(join(os.tmpdir(), 'fsb-phone-auth-child-'));
    const script = `
      const [phoneAuthUrl] = process.argv.slice(-1);
      ${PROBE_PRELUDE}
      writeWide();
      const before = sharedKeys();
      const { readPhonePairings } = await import(phoneAuthUrl);
      const pairings = readPhonePairings();
      console.log(JSON.stringify({
        before,
        after: sharedKeys(),
        answerKeys: Object.keys(pairings),
        deviceKeys: pairings.devices.map((entry) => Object.keys(entry)),
        deviceIsInTheAnswer: pairings.devices.length === 1 && pairings.devices[0].deviceId === deviceId,
      }));
    `;
    try {
      const probe = await runProbe(home, script);
      assert.equal(probe.status, 0, probe.stderr);
      assert.deepEqual(JSON.parse(probe.stdout.trim()), {
        before: WIDE_PROBE_KEYS,
        after: STOCK_KEYS,
        answerKeys: ['devices', 'pairingCodes'],
        deviceKeys: [['deviceId', 'expiresAt']],
        deviceIsInTheAnswer: true,
      });
      // The lazy move says nothing: the one line belongs to the start call.
      assert.equal(probe.stderr.includes('phone-auth.json'), false);

      const shared = parsedFile(join(home, '.fsb', 'bridge-auth.json'));
      assert.deepEqual(Object.keys(shared), STOCK_KEYS);
      const stored = parsedFile(join(home, '.fsb', 'phone-auth.json'));
      assert.deepEqual(Object.keys(stored), ['version', 'devices', 'pairingTokens', 'fsbAgentCap']);
      assert.equal((stored.devices as unknown[]).length, 1);
      assert.equal(stored.fsbAgentCap, 5);
      assert.equal(lstatSync(join(home, '.fsb', 'phone-auth.json')).mode & 0o777, 0o600);
    } finally {
      rmSync(home, { recursive: true, force: true });
    }
  });

  test('a move that gave way to another writer is tried again at the next phone-state read, and a settled one is not', async () => {
    // Whether a process has settled the move is kept for the life of the
    // process, so each case is a process of its own.
    const script = `
      const [phoneAuthUrl, mode] = process.argv.slice(-2);
      ${PROBE_PRELUDE}
      writeWide();
      const { migratePhoneStateAtStart, readPhonePairings } = await import(phoneAuthUrl);
      let gaps = 0;
      let lines = 0;
      migratePhoneStateAtStart({
        stderr: () => { lines += 1; },
        // Another writer stores a new session in every gap, or in none.
        afterPhoneFileWritten: () => {
          gaps += 1;
          if (mode === 'gives-way') writeWide();
        },
      });
      const afterStart = sharedKeys();
      // A start call that finished the move has settled it: phone keys an
      // older build writes afterwards are not moved by a read.
      if (mode === 'settles') writeWide();
      readPhonePairings();
      const afterFirstRead = sharedKeys();
      // From here the move is settled for this process, whichever call settled it.
      writeWide();
      const pairings = readPhonePairings();
      console.log(JSON.stringify({
        gaps,
        lines,
        afterStart,
        afterFirstRead,
        afterLaterWrite: sharedKeys(),
        phones: pairings.devices.length,
      }));
    `;
    // A start call that gave way three times leaves phone keys in the shared
    // file, and says so in its one line.
    for (const [mode, expected] of [
      ['gives-way', { gaps: 3, lines: 1, afterStart: WIDE_PROBE_KEYS, afterFirstRead: STOCK_KEYS }],
      ['settles', { gaps: 1, lines: 1, afterStart: STOCK_KEYS, afterFirstRead: WIDE_PROBE_KEYS }],
    ] as const) {
      const home = mkdtempSync(join(os.tmpdir(), 'fsb-phone-auth-child-'));
      try {
        const probe = await runProbe(home, script, mode);
        assert.equal(probe.status, 0, probe.stderr);
        assert.deepEqual(JSON.parse(probe.stdout.trim()), {
          ...expected,
          afterLaterWrite: WIDE_PROBE_KEYS,
          phones: 1,
        }, mode);
      } finally {
        rmSync(home, { recursive: true, force: true });
      }
    }
  });

  test('the rewrite of the shared file cannot make a file that has gone', () => {
    fresh();
    const paired = device();
    writeShared(wide(session(), { devices: [paired] }));
    const sharedPath = getBridgeAuthPath();

    // The file goes in the instant after the look that comes just before the
    // rewrite, which no seam reaches. The second read of the shared file is
    // that look. A read opens the file and reads what it opened, so the file
    // goes once the second read has it open.
    const realOpen = fs.openSync;
    let reads = 0;
    fs.openSync = ((...args: Parameters<typeof fs.openSync>): number => {
      const descriptor = realOpen(...args);
      if (String(args[0]) === sharedPath) {
        reads += 1;
        if (reads === 2) unlinkSync(sharedPath);
      }
      return descriptor;
    }) as typeof fs.openSync;
    syncBuiltinESMExports();
    let result: unknown;
    try {
      result = migratePhoneStateFromBridgeAuth();
    } finally {
      fs.openSync = realOpen;
      syncBuiltinESMExports();
    }
    assert.equal(reads, 2);
    assert.deepEqual(result, { moved: false, reason: 'shared-file-changed' });
    assert.equal(existsSync(sharedPath), false);
    assert.deepEqual(readdirSync(fsbDirectory()), ['phone-auth.json']);
    assert.deepEqual(parsedFile(getPhoneAuthPath()), { version: 1, devices: [paired], pairingTokens: [] });
  });

  test("the session patterns the migration checks are bridge-auth.ts's", () => {
    const ours = readFileSync(new URL('../src/phone/phone-auth.ts', import.meta.url), 'utf8');
    const theirs = readFileSync(new URL('../src/bridge-auth.ts', import.meta.url), 'utf8');
    for (const name of ['SESSION_SECRET_PATTERN', 'SESSION_ID_PATTERN', 'EXTENSION_ORIGIN_PATTERN']) {
      const lines = ours.split('\n').filter((line) => line.startsWith(`const ${name} = `));
      assert.equal(lines.length, 1, name);
      const literal = lines[0].slice(`const ${name} = `.length);
      assert.match(literal, /^\/\^.+\$\/;$/, name);
      // The same declaration, character for character, is in bridge-auth.ts.
      assert.equal(theirs.split('\n').filter((line) => line === lines[0]).length, 1, name);
      assert.equal(theirs.includes(literal), true, name);
    }
  });

  test('a migration result carries counts and nothing else', () => {
    fresh();
    const devices = [device(), device()];
    const codes = [code()];
    writeShared(wide(session(), { devices, pairingTokens: codes, fsbAgentCap: 4 }));
    const moved = migratePhoneStateFromBridgeAuth();
    assert.deepEqual(Object.keys(moved), ['moved', 'devices', 'pairingTokens', 'agentCap']);
    assert.deepEqual(moved, { moved: true, devices: 2, pairingTokens: 1, agentCap: true });
    assertHoldsNone(JSON.stringify(moved), credentials(devices, codes));

    const outcomes = [
      migratePhoneStateFromBridgeAuth(),
      (() => {
        fresh();
        return migratePhoneStateFromBridgeAuth();
      })(),
      (() => {
        fresh();
        writeShared(wide(session(), { devices: [{ ...devices[0], secret: 'short' }] }));
        return migratePhoneStateFromBridgeAuth();
      })(),
      (() => {
        fresh();
        writeShared(wide(session(), { devices, pairingTokens: codes }));
        mkdirSync(getPhoneAuthPath());
        return migratePhoneStateFromBridgeAuth();
      })(),
      (() => {
        fresh();
        writeShared(wide(session(), { devices, pairingTokens: codes }));
        return migratePhoneStateFromBridgeAuth({ afterPhoneFileWritten: () => unlinkSync(getBridgeAuthPath()) });
      })(),
    ];
    assert.deepEqual(outcomes.map((outcome) => (outcome.moved ? 'moved' : outcome.reason)), [
      'nothing-to-move',
      'no-shared-file',
      'shared-file-invalid',
      'phone-file-unwritable',
      'shared-file-changed',
    ]);
    for (const outcome of outcomes) {
      assert.deepEqual(Object.keys(outcome), ['moved', 'reason']);
      assertHoldsNone(JSON.stringify(outcome), credentials(devices, codes));
    }
  });

  test('the start-of-process call moves phone keys, says so in one stderr line, says when phone keys stay behind, and is silent otherwise', () => {
    fresh();
    const values = session();
    const devices = [device()];
    const codes = [code(), code('wss://192.168.1.23:7227')];
    writeShared(wide(values, { devices, pairingTokens: codes, fsbAgentCap: 4 }));

    const lines: string[] = [];
    const returned: unknown = migratePhoneStateAtStart({ stderr: (line) => lines.push(line) });
    // It answers with what it found, which is counts and flags only.
    assert.deepEqual(returned, {
      result: { moved: true, devices: 1, pairingTokens: 2, agentCap: true },
      phoneKeysRemain: false,
    });
    assert.deepEqual(lines, [MOVED_LINE(1, 2)]);
    assert.equal(lines[0].endsWith('\n'), true);
    assert.equal(lines[0].trimEnd().includes('\n'), false, 'one line');
    assertHoldsNone(lines[0], [...credentials(devices, codes), values.sessionSecret, values.sessionId]);
    assert.equal(lines[0].includes(os.homedir()), false);
    assert.equal(lines[0].includes(process.env.FSB_TEST_PAIRING_DIRECTORY as string), false);
    assert.equal(readFileSync(getBridgeAuthPath(), 'utf8'), `${JSON.stringify(values)}\n`);
    assert.deepEqual(parsedFile(getPhoneAuthPath()), {
      version: 1,
      devices,
      pairingTokens: codes,
      fsbAgentCap: 4,
    });

    // The same call again: the shared file has five keys now, and nothing is said or written.
    const sharedAfter = facts(getBridgeAuthPath());
    const phoneAfter = facts(getPhoneAuthPath());
    migratePhoneStateAtStart({ stderr: (line) => lines.push(line) });
    assert.equal(lines.length, 1);
    assert.deepEqual(facts(getBridgeAuthPath()), sharedAfter);
    assert.deepEqual(facts(getPhoneAuthPath()), phoneAfter);

    // A five-key shared file on a machine with no phone.
    fresh();
    writeShared(session());
    const before = facts(getBridgeAuthPath());
    const quiet: string[] = [];
    migratePhoneStateAtStart({ stderr: (line) => quiet.push(line) });
    assert.deepEqual(facts(getBridgeAuthPath()), before);
    assert.deepEqual(readdirSync(fsbDirectory()), ['bridge-auth.json']);

    // No shared file.
    fresh();
    mkdirSync(fsbDirectory(), { mode: 0o700 });
    migratePhoneStateAtStart({ stderr: (line) => quiet.push(line) });
    assert.deepEqual(readdirSync(fsbDirectory()), []);

    // No ~/.fsb at all.
    fresh();
    migratePhoneStateAtStart({ stderr: (line) => quiet.push(line) });
    assert.equal(existsSync(fsbDirectory()), false);

    // A five-key shared file, no shared file, no ~/.fsb: nothing is said.
    assert.deepEqual(quiet, []);

    // A shared file that does not validate is left alone. It still holds a
    // phone key, which a serve start would throw away with the file, so that
    // is said, in one line that names the two files and no value.
    writeShared({ ...wide(session(), { devices }), profile: 'work' });
    const invalid = facts(getBridgeAuthPath());
    const kept: string[] = [];
    assert.deepEqual(migratePhoneStateAtStart({ stderr: (line) => kept.push(line) }), {
      result: { moved: false, reason: 'shared-file-invalid' },
      phoneKeysRemain: true,
    });
    assert.deepEqual(facts(getBridgeAuthPath()), invalid);
    assert.equal(existsSync(getPhoneAuthPath()), false);
    // The line names this cause: the phone file was never the trouble.
    assert.deepEqual(kept, [phoneKeysRemainLine({ moved: false, reason: 'shared-file-invalid' })]);
    assert.ok(kept[0].includes('not in the shape an earlier build with phone support wrote'), kept[0]);
    assert.equal(kept[0].includes('phone-auth.json can be written'), false);
    assertHoldsNone(kept[0], credentials(devices));
  });

  test('with the phone path blocked, serve and http do not start, every other command does, and the shared file is left as it was', () => {
    const COMMANDS = ['stdio', 'serve', 'http', 'status', 'doctor', 'pair', 'setup', 'wait-for-extension', 'help', 'install', 'uninstall'];
    const devices = [device()];
    const codes = [code()];
    const values = session();

    // A directory where the phone file belongs: the move cannot write it.
    fresh();
    writeShared(wide(values, { devices, pairingTokens: codes, fsbAgentCap: 4 }));
    mkdirSync(getPhoneAuthPath());
    const before = facts(getBridgeAuthPath());
    const lines: string[] = [];
    const state = migratePhoneStateAtStart({ stderr: (line) => lines.push(line) });
    assert.deepEqual(state, { result: { moved: false, reason: 'phone-file-unwritable' }, phoneKeysRemain: true });
    assert.deepEqual(lines, [PHONE_KEYS_REMAIN_LINE]);
    assert.equal(lines[0].trimEnd().includes('\n'), false, 'one line');
    assert.ok(lines[0].includes('~/.fsb/bridge-auth.json') && lines[0].includes('~/.fsb/phone-auth.json'));
    assertHoldsNone(lines[0], [...credentials(devices, codes), values.sessionSecret, values.sessionId]);
    assert.deepEqual(facts(getBridgeAuthPath()), before);
    assert.deepEqual(
      COMMANDS.filter((command) => phoneStateRefusesStart(command, state)),
      ['serve', 'http'],
    );

    // The same with nothing at all writable under ~/.fsb for the phone file:
    // a lock that another process holds for every run.
    fresh();
    writeShared(wide(values, { devices }));
    writeFileSync(join(fsbDirectory(), 'phone-auth.lock'), '', { mode: 0o600 });
    const busy = migratePhoneStateAtStart({ stderr: () => {} });
    assert.deepEqual(busy, { result: { moved: false, reason: 'phone-file-busy' }, phoneKeysRemain: true });
    assert.equal(phoneStateRefusesStart('serve', busy), true);
    unlinkSync(join(fsbDirectory(), 'phone-auth.lock'));

    // No phone key in the shared file: nothing is said and every command starts.
    for (const setUp of [
      () => writeShared(session()),
      () => mkdirSync(fsbDirectory(), { recursive: true, mode: 0o700 }),
      () => {},
      () => writeShared('not json'),
    ]) {
      fresh();
      setUp();
      const quiet: string[] = [];
      const answer = migratePhoneStateAtStart({ stderr: (line) => quiet.push(line) });
      assert.equal(answer.phoneKeysRemain, false);
      assert.deepEqual(quiet, []);
      assert.deepEqual(COMMANDS.filter((command) => phoneStateRefusesStart(command, answer)), []);
    }
    fresh();
  });

  test('the start-of-process call never throws and tries again when the shared file changed under it', () => {
    const devices = [device()];
    const codes = [code()];
    const phone = { devices, pairingTokens: codes };

    // The phone file cannot be written: the call returns, says that the phone
    // keys stayed in the shared file, and the shared file stands.
    fresh();
    writeShared(wide(session(), phone));
    mkdirSync(getPhoneAuthPath());
    const before = facts(getBridgeAuthPath());
    const lines: string[] = [];
    assert.doesNotThrow(() => migratePhoneStateAtStart({ stderr: (line) => lines.push(line) }));
    assert.deepEqual(lines, [PHONE_KEYS_REMAIN_LINE]);
    assert.deepEqual(facts(getBridgeAuthPath()), before);

    // The line cannot be written: the call returns and the move is done.
    fresh();
    const values = session();
    writeShared(wide(values, phone));
    let attempts = 0;
    assert.doesNotThrow(() => migratePhoneStateAtStart({
      stderr: () => {
        attempts += 1;
        throw new Error('stderr is closed');
      },
    }));
    assert.equal(attempts, 1);
    assert.equal(readFileSync(getBridgeAuthPath(), 'utf8'), `${JSON.stringify(values)}\n`);
    assert.deepEqual(parsedFile(getPhoneAuthPath()), { version: 1, ...phone });

    // The shared file changes once in the gap: the second run finishes with the session stored there.
    fresh();
    writeShared(wide(session(), phone));
    const stored = session(null);
    let gaps = 0;
    const said: string[] = [];
    assert.doesNotThrow(() => migratePhoneStateAtStart({
      stderr: (line) => said.push(line),
      afterPhoneFileWritten: () => {
        gaps += 1;
        if (gaps === 1) writeShared(wide(stored, phone));
      },
    }));
    assert.equal(gaps, 2);
    assert.deepEqual(said, [MOVED_LINE(1, 1)]);
    assert.equal(readFileSync(getBridgeAuthPath(), 'utf8'), `${JSON.stringify(stored)}\n`);
    assert.deepEqual(parsedFile(getPhoneAuthPath()), { version: 1, ...phone });

    // The shared file changes in every gap: three runs, then the call gives way to the other writer.
    fresh();
    writeShared(wide(session(), phone));
    let everyGap = 0;
    let last = '';
    const silent: string[] = [];
    assert.doesNotThrow(() => migratePhoneStateAtStart({
      stderr: (line) => silent.push(line),
      afterPhoneFileWritten: () => {
        everyGap += 1;
        last = writeShared(wide(session(), phone));
      },
    }));
    assert.equal(everyGap, 3);
    // The other writer left phone keys in the file, and that is said, with that cause.
    assert.deepEqual(silent, [phoneKeysRemainLine({ moved: false, reason: 'shared-file-changed' })]);
    assert.equal(readFileSync(getBridgeAuthPath(), 'utf8'), last);
    assert.deepEqual(parsedFile(getPhoneAuthPath()), { version: 1, ...phone });

    // A gap that throws is caught too, and the keys it left behind are said.
    fresh();
    writeShared(wide(session(), phone));
    const caught: string[] = [];
    let answer: unknown;
    assert.doesNotThrow(() => {
      answer = migratePhoneStateAtStart({
        stderr: (line) => caught.push(line),
        afterPhoneFileWritten: () => {
          throw new Error('the gap failed');
        },
      });
    });
    assert.deepEqual(answer, { result: null, phoneKeysRemain: true });
    assert.deepEqual(caught, [phoneKeysRemainLine(null)]);
  });

  test('the line said when phone keys stay behind names what kept them there, and carries no value from either file', () => {
    const devices = [device()];
    const codes = [code()];
    const values = session();
    const secrets = [...credentials(devices, codes), values.sessionSecret, values.sessionId];
    const start = (): { lines: string[]; state: ReturnType<typeof migratePhoneStateAtStart> } => {
      const lines: string[] = [];
      const state = migratePhoneStateAtStart({ stderr: (line) => lines.push(line) });
      return { lines, state };
    };
    const said = new Map<string, string>();
    const check = (cause: string, lines: string[], state: ReturnType<typeof migratePhoneStateAtStart>): string => {
      assert.equal(lines.length, 1, cause);
      const [line] = lines;
      assert.equal(line, phoneKeysRemainLine(state.result), cause);
      assert.equal(line.trimEnd().includes('\n'), false, `${cause}: one line`);
      assert.ok(line.startsWith('[FSB MCP] Phone pairing state is still in ~/.fsb/bridge-auth.json: '), cause);
      assert.ok(line.includes('serve and http do not start'), cause);
      assertHoldsNone(line, secrets);
      assert.equal(phoneStateRefusesStart('serve', state), true, cause);
      assert.equal(phoneStateRefusesStart('stdio', state), false, cause);
      said.set(cause, line);
      return line;
    };

    // The phone file is there and is not one this build reads, a crash having cut it short.
    fresh();
    writeShared(wide(values, { devices, pairingTokens: codes }));
    writeFileSync(getPhoneAuthPath(), '{"version":1,"devi', { mode: 0o600 });
    let run = start();
    assert.deepEqual(run.state.result, { moved: false, reason: 'phone-file-unreadable' });
    let line = check('unreadable', run.lines, run.state);
    assert.ok(line.includes('~/.fsb/phone-auth.json is there and this build cannot read it'), line);
    assert.ok(line.includes('Move ~/.fsb/phone-auth.json aside'), line);
    assert.equal(line.includes('can be written'), false, line);

    // A directory where the phone file belongs: it cannot be written.
    fresh();
    writeShared(wide(values, { devices }));
    mkdirSync(getPhoneAuthPath());
    run = start();
    assert.deepEqual(run.state.result, { moved: false, reason: 'phone-file-unwritable' });
    line = check('unwritable', run.lines, run.state);
    assert.equal(line, PHONE_KEYS_REMAIN_LINE);
    assert.ok(line.includes('~/.fsb/phone-auth.json could not be written'), line);

    // Another process holds the phone file's lock for every run.
    fresh();
    writeShared(wide(values, { devices }));
    writeFileSync(join(fsbDirectory(), 'phone-auth.lock'), '', { mode: 0o600 });
    run = start();
    assert.deepEqual(run.state.result, { moved: false, reason: 'phone-file-busy' });
    line = check('busy', run.lines, run.state);
    assert.ok(line.includes('another FSB process was changing ~/.fsb/phone-auth.json'), line);
    unlinkSync(join(fsbDirectory(), 'phone-auth.lock'));

    // The shared file is not the shape an earlier build wrote: its phone keys are not read.
    fresh();
    writeShared({ ...wide(values, { devices }), devices: [{ deviceId: 42 }] });
    run = start();
    assert.deepEqual(run.state.result, { moved: false, reason: 'shared-file-invalid' });
    line = check('invalid', run.lines, run.state);
    assert.ok(line.includes('remove the devices, pairingTokens, and fsbAgentCap keys'), line);

    // The phone file was written, and the shared file could not be rewritten without the keys.
    fresh();
    writeShared(wide(values, { devices }));
    const realRename = fs.renameSync;
    fs.renameSync = ((from: fs.PathLike, to: fs.PathLike): void => {
      if (String(to) === getBridgeAuthPath()) {
        throw Object.assign(new Error('EACCES: permission denied, rename'), { code: 'EACCES' });
      }
      realRename(from, to);
    }) as typeof fs.renameSync;
    syncBuiltinESMExports();
    try {
      run = start();
    } finally {
      fs.renameSync = realRename;
      syncBuiltinESMExports();
    }
    assert.deepEqual(run.state.result, { moved: false, reason: 'shared-file-unwritable' });
    line = check('shared file unwritable', run.lines, run.state);
    assert.ok(line.includes('~/.fsb/bridge-auth.json could not be rewritten'), line);

    // Each cause has a line of its own.
    assert.equal(new Set(said.values()).size, said.size);
    fresh();
  });
});
