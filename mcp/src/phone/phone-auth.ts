import { randomBytes } from 'node:crypto';
import {
  chmodSync,
  closeSync,
  constants,
  fstatSync,
  fsyncSync,
  lstatSync,
  mkdirSync,
  openSync,
  readFileSync,
  renameSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { homedir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { getBridgeAuthPath } from '../bridge-auth.js';
import { withFileLock } from '../file-lock.js';

// Phone state: the phones paired with this computer, the pairing codes that
// are waiting, and the agent cap. It lives in ~/.fsb/phone-auth.json, a file
// of its own, so ~/.fsb/bridge-auth.json keeps exactly its five keys and an
// older FSB server under the same account keeps accepting it. Why a phone ended
// its pairing is in ~/.fsb/phone-endings.json, and what each phone is called in
// ~/.fsb/phone-names.json, for the same reason: a 1.0.0 server keeps accepting
// phone-auth.json.
//
// Every read and write of phone state goes through this module. Nothing here
// creates, rotates, or binds the browser pairing session. The one write this
// module makes to bridge-auth.json is the one-time move at the end of the
// file: it takes the phone keys a preview build of the phone support left
// there and writes the five session values back unchanged.

const DIRECTORY_MODE = 0o700;
const FILE_MODE = 0o600;

const DEVICE_ID_PATTERN = /^[A-Za-z0-9_-]{8,64}$/;
const PAIRING_TOKEN_PATTERN = /^[A-Za-z0-9_-]{16,128}$/;
const MAX_DIAL_LENGTH = 300;
/** The longest name a phone is listed by. */
export const MAX_PHONE_NAME_LENGTH = 64;

// The three patterns below are copies of the literals in ../bridge-auth.ts,
// which does not export them. The move reads a shared file by that file's own
// rules for the five session values. A test compares the text.
const SESSION_SECRET_PATTERN = /^[A-Za-z0-9_-]{43}$/;
const SESSION_ID_PATTERN = /^[A-Za-z0-9_-]{22}$/;
const EXTENSION_ORIGIN_PATTERN = /^chrome-extension:\/\/[^/?#@]+$/;

/**
 * Why a phone ended its own pairing, as it says in device:unpaired
 * (pairing-end.ts) and as the pairing's record keeps it. The first is Unpair in
 * the app. The others stop the agent as well: Kill, and the app's safety stops.
 */
export const PAIRING_END_REASONS = [
  'owner_unpaired',
  'owner_stopped',
  'locked',
  'advanced_protection',
  'screen_injection',
] as const;

export type PairingEndReason = typeof PAIRING_END_REASONS[number];

/** A paired phone: its id, its long-lived secret, and when the pairing runs out. */
export interface DeviceRecord {
  deviceId: string;
  secret: string;
  expiresAt?: number | null;
  /**
   * Set when the phone ended the pairing itself. The pairing is then over,
   * whatever expiresAt says. It is kept in phone-endings.json, not beside the
   * secret: see PairingEnding.
   */
  endedBy?: PairingEndReason;
}

/** A pairing code that has been issued and not yet used. */
export interface PairingTokenRecord {
  token: string;
  exp: number;
  dial: string;
}

/**
 * Why a phone ended a pairing, as ~/.fsb/phone-endings.json keeps it: the
 * reason belongs to the binding of `deviceId` that ran out at `expiresAt`, and
 * to no other. fsb-mcp-server 1.0.0 reads phone-auth.json only when each
 * binding has exactly its three keys, and takes a file with a fourth for one
 * that holds no phone at all. A 1.0.0 server may run beside this one, so what
 * it does not know goes in a file it never opens.
 */
interface PairingEnding {
  deviceId: string;
  expiresAt: number | null;
  endedBy: PairingEndReason;
}

/**
 * What a phone is called, as ~/.fsb/phone-names.json keeps it: the name the
 * phone said when it last signed in, for the binding of `deviceId`. In a file
 * of its own for the reason PairingEnding gives.
 */
interface PhoneName {
  deviceId: string;
  name: string;
}

/**
 * The phone state ~/.fsb/phone-auth.json holds. The file has these keys and no
 * other, and leaves out each binding's `endedBy`.
 */
export interface PhoneAuthState {
  version: 1;
  devices: DeviceRecord[];
  pairingTokens: PairingTokenRecord[];
  fsbAgentCap?: number;
}

export interface PhonePairings {
  /**
   * Each stored phone binding: the device, and when the binding runs out. Null
   * is a binding with no end. `endedBy` is there only when the phone ended it,
   * and `name` only when the phone has said what it is called.
   */
  devices: Array<{ deviceId: string; expiresAt: number | null; endedBy?: PairingEndReason; name?: string }>;
  /** Each pairing code still stored: where its phone is to dial, and when the code runs out. */
  pairingCodes: Array<{ dial: string; exp: number }>;
}

/** What one run of the move did. Counts only: no device id, secret, or code. */
export type PhoneMigrationResult =
  | { moved: true; devices: number; pairingTokens: number; agentCap: boolean }
  | {
    moved: false;
    reason:
      | 'no-shared-file'
      | 'nothing-to-move'
      | 'shared-file-invalid'
      | 'phone-file-unreadable'
      | 'phone-file-unwritable'
      | 'phone-file-busy'
      | 'shared-file-unwritable'
      | 'shared-file-changed';
  };

/**
 * What a write says when the phone file is there and this build cannot read
 * it: not JSON, not the strict shape (a newer build's file, a hand edit), or
 * not readable. It names the file and carries nothing that is in it.
 */
export const PHONE_FILE_UNREADABLE =
  'The phone pairing file ~/.fsb/phone-auth.json is there and this build cannot read it, so it was left as it is and nothing was written';

/**
 * What a write says when another process held the phone file's lock for as
 * long as a write waits. Nothing was written, and the caller may try again.
 */
export const PHONE_FILE_BUSY =
  'The phone pairing file ~/.fsb/phone-auth.json is being changed by another FSB process, so nothing was written. Try again in a moment';

/** Why the move stopped when another process held the browser pairing file's lock. Never shown: the move is run again. */
const SHARED_FILE_BUSY = 'The browser pairing file is being changed by another FSB process';

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function has(record: Record<string, unknown>, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(record, key);
}

function isSafeCount(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

/** 43 base64url characters that decode to 32 bytes: a session secret, and a phone's secret. */
function isValidSecret(value: unknown): value is string {
  if (typeof value !== 'string' || !SESSION_SECRET_PATTERN.test(value)) return false;
  try {
    return Buffer.from(value, 'base64url').length === 32;
  } catch {
    return false;
  }
}

function isDeviceRecord(value: unknown): value is DeviceRecord {
  if (!isPlainObject(value)) return false;
  const allowed = ['deviceId', 'secret', 'expiresAt', 'endedBy'];
  if (Object.keys(value).some((key) => !allowed.includes(key))) return false;
  if (typeof value.deviceId !== 'string' || !DEVICE_ID_PATTERN.test(value.deviceId)) return false;
  if (!isValidSecret(value.secret)) return false;
  if (value.expiresAt !== undefined && value.expiresAt !== null && !isSafeCount(value.expiresAt)) return false;
  if (value.endedBy !== undefined && !(PAIRING_END_REASONS as readonly unknown[]).includes(value.endedBy)) return false;
  return true;
}

function isPairingTokenRecord(value: unknown): value is PairingTokenRecord {
  if (!isPlainObject(value)) return false;
  if (Object.keys(value).some((key) => key !== 'token' && key !== 'exp' && key !== 'dial')) return false;
  if (typeof value.token !== 'string' || !PAIRING_TOKEN_PATTERN.test(value.token)) return false;
  if (!isSafeCount(value.exp)) return false;
  if (typeof value.dial !== 'string' || value.dial.length === 0 || value.dial.length > MAX_DIAL_LENGTH) return false;
  return true;
}

function isAgentCap(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

/** The strict shape: version, devices, pairingTokens, an optional fsbAgentCap, and no other key. */
function isPhoneAuthState(value: unknown): value is PhoneAuthState {
  if (!isPlainObject(value)) return false;
  const allowed = ['version', 'devices', 'pairingTokens', 'fsbAgentCap'];
  if (Object.keys(value).some((key) => !allowed.includes(key))) return false;
  if (value.version !== 1) return false;
  if (!Array.isArray(value.devices) || !value.devices.every(isDeviceRecord)) return false;
  if (!Array.isArray(value.pairingTokens) || !value.pairingTokens.every(isPairingTokenRecord)) return false;
  if (value.fsbAgentCap !== undefined && !isAgentCap(value.fsbAgentCap)) return false;
  return true;
}

function emptyState(): PhoneAuthState {
  return { version: 1, devices: [], pairingTokens: [] };
}

/**
 * The text of a state: its keys in one fixed order, each record's keys in one
 * fixed order, one newline. Why a binding ended is left out (PairingEnding).
 */
function serialize(state: PhoneAuthState): string {
  const ordered: PhoneAuthState = {
    version: 1,
    devices: state.devices.map((record) => ({
      deviceId: record.deviceId,
      secret: record.secret,
      ...(record.expiresAt !== undefined ? { expiresAt: record.expiresAt } : {}),
    })),
    pairingTokens: state.pairingTokens.map((record) => ({
      token: record.token,
      exp: record.exp,
      dial: record.dial,
    })),
    ...(state.fsbAgentCap !== undefined ? { fsbAgentCap: state.fsbAgentCap } : {}),
  };
  return `${JSON.stringify(ordered)}\n`;
}

type FileRead =
  | { kind: 'absent' }
  | { kind: 'not-a-file' }
  | { kind: 'unavailable' }
  | { kind: 'text'; text: string };

function absentOrUnavailable(error: unknown): FileRead {
  const code = (error as NodeJS.ErrnoException).code;
  return code === 'ENOENT' || code === 'ENOTDIR' ? { kind: 'absent' } : { kind: 'unavailable' };
}

/**
 * The text of a regular file. A symlink or a directory is not a file, and a
 * file that cannot be read is unavailable. With `privateDirectory`, a link or
 * a non-directory at the file's directory (~/.fsb) is not read through either,
 * as the writer does not write through one.
 *
 * What is read is what was opened: the file is opened without following a
 * link and checked again on its descriptor, so a file swapped for a link
 * after the first look is not followed. Opening does not wait on a pipe.
 */
function readRegularFile(path: string, options: { privateDirectory?: boolean } = {}): FileRead {
  if (options.privateDirectory) {
    let directory;
    try {
      directory = lstatSync(dirname(path));
    } catch (error) {
      return absentOrUnavailable(error);
    }
    if (directory.isSymbolicLink() || !directory.isDirectory()) return { kind: 'not-a-file' };
  }
  let target;
  try {
    target = lstatSync(path);
  } catch (error) {
    return absentOrUnavailable(error);
  }
  if (target.isSymbolicLink() || !target.isFile()) return { kind: 'not-a-file' };
  let descriptor: number;
  try {
    descriptor = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ELOOP') return { kind: 'not-a-file' };
    return absentOrUnavailable(error);
  }
  try {
    if (!fstatSync(descriptor).isFile()) return { kind: 'not-a-file' };
    return { kind: 'text', text: readFileSync(descriptor, 'utf8') };
  } catch {
    return { kind: 'unavailable' };
  } finally {
    try {
      closeSync(descriptor);
    } catch {
      // Nothing was written through it.
    }
  }
}

/** A target that may be written: a regular file, or nothing yet unless the file must already be there. */
function assertWritableTarget(path: string, mustExist: boolean): void {
  let target;
  try {
    target = lstatSync(path);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT' && !mustExist) return;
    throw new Error('Pairing state target is unavailable');
  }
  if (target.isSymbolicLink() || !target.isFile()) {
    throw new Error('Pairing state target is unavailable');
  }
}

/**
 * The one writer for both files, in the sequence bridge-auth.ts uses: a
 * private directory, a temporary file created exclusively beside the target,
 * synced, and renamed over it, so a reader sees the old file or the new one
 * and never part of either. With mustExist the directory is not made and a
 * target that is absent is refused, so the write cannot create the file.
 */
function writePrivateFile(path: string, text: string, mustExist: boolean): void {
  const directory = dirname(path);
  if (!mustExist) mkdirSync(directory, { recursive: true, mode: DIRECTORY_MODE });
  const directoryStat = lstatSync(directory);
  if (directoryStat.isSymbolicLink() || !directoryStat.isDirectory()) {
    throw new Error('Pairing state directory is unavailable');
  }
  chmodSync(directory, DIRECTORY_MODE);
  assertWritableTarget(path, mustExist);

  const tempPath = join(
    directory,
    `.${randomBytes(12).toString('hex')}.${basename(path, '.json')}.tmp`,
  );
  let descriptor: number | null = null;
  try {
    descriptor = openSync(
      tempPath,
      constants.O_CREAT | constants.O_EXCL | constants.O_WRONLY | constants.O_NOFOLLOW,
      FILE_MODE,
    );
    writeFileSync(descriptor, text, 'utf8');
    fsyncSync(descriptor);
    closeSync(descriptor);
    descriptor = null;
    chmodSync(tempPath, FILE_MODE);
    assertWritableTarget(path, mustExist);
    renameSync(tempPath, path);
    chmodSync(path, FILE_MODE);
  } catch (error) {
    if (descriptor !== null) {
      try {
        closeSync(descriptor);
      } catch {
        // Preserve the original write error.
      }
    }
    try {
      unlinkSync(tempPath);
    } catch {
      // The temporary file may already have been renamed or never created.
    }
    throw error;
  }
}

/**
 * What the phone file is. Absent is no file at all. A state is a file of the
 * strict shape. Anything else at the path is unusable: a link or a directory
 * (`notAFile`), or a file that cannot be read, is not JSON, or is not the
 * shape. A file a newer build or a hand edit left is unusable here, and that
 * is not the same as nothing stored: a write must not start from nothing over it.
 */
type PhoneFileRead =
  | { kind: 'absent' }
  | { kind: 'state'; state: PhoneAuthState }
  | { kind: 'unusable'; notAFile: boolean };

function readPhoneFile(path: string): PhoneFileRead {
  const read = readRegularFile(path, { privateDirectory: true });
  if (read.kind === 'absent') return { kind: 'absent' };
  if (read.kind === 'not-a-file') return { kind: 'unusable', notAFile: true };
  if (read.kind === 'unavailable') return { kind: 'unusable', notAFile: false };
  try {
    const parsed: unknown = JSON.parse(read.text);
    return isPhoneAuthState(parsed)
      ? { kind: 'state', state: withEndings(parsed, path) }
      : { kind: 'unusable', notAFile: false };
  } catch {
    return { kind: 'unusable', notAFile: false };
  }
}

/** Where the endings are: beside the phone file, and written only while that file's lock is held. */
function endingsPath(phonePath: string): string {
  return join(dirname(phonePath), 'phone-endings.json');
}

function isPairingEnding(value: unknown): value is PairingEnding {
  return isPlainObject(value)
    && typeof value.deviceId === 'string'
    && (value.expiresAt === null || isSafeCount(value.expiresAt))
    && (PAIRING_END_REASONS as readonly unknown[]).includes(value.endedBy);
}

/**
 * The endings that are kept. A file that is absent or cannot be read holds
 * none, and an entry this build does not understand is passed over, with the
 * others still read: a newer build may say more here.
 */
function readEndings(phonePath: string): PairingEnding[] {
  const read = readRegularFile(endingsPath(phonePath), { privateDirectory: true });
  if (read.kind !== 'text') return [];
  try {
    const parsed: unknown = JSON.parse(read.text);
    return isPlainObject(parsed) && Array.isArray(parsed.endings) ? parsed.endings.filter(isPairingEnding) : [];
  } catch {
    return [];
  }
}

/**
 * The state with each ended binding's reason put back. A reason is taken only
 * for the binding it was written for, by its device and the moment it ran out.
 * Unreleased builds kept the reason in the binding itself, and it is still
 * read there; the next write moves it.
 */
function withEndings(state: PhoneAuthState, phonePath: string): PhoneAuthState {
  if (state.devices.length === 0) return state;
  const endings = readEndings(phonePath);
  if (endings.length === 0) return state;
  const devices = state.devices.map((record): DeviceRecord => {
    if (record.endedBy !== undefined) return record;
    const ending = endings.find((entry) => (
      entry.deviceId === record.deviceId && entry.expiresAt === (record.expiresAt ?? null)
    ));
    return ending ? { ...record, endedBy: ending.endedBy } : record;
  });
  return { ...state, devices };
}

/**
 * Keeps why these bindings ended, and drops what was kept for any other. The
 * file is made only once there is something to keep. A write that fails costs
 * the reason and not the ending: the binding still runs out in the phone file,
 * and the agent is told that it ran out.
 */
function writeEndings(phonePath: string, devices: DeviceRecord[]): void {
  const endings = devices.flatMap((record): PairingEnding[] => (
    record.endedBy === undefined
      ? []
      : [{ deviceId: record.deviceId, expiresAt: record.expiresAt ?? null, endedBy: record.endedBy }]
  ));
  if (JSON.stringify(endings) === JSON.stringify(readEndings(phonePath))) return;
  try {
    writePrivateFile(endingsPath(phonePath), `${JSON.stringify({ version: 1, endings })}\n`, false);
  } catch {
    console.error('[FSB MCP] Why a phone ended its pairing could not be kept in ~/.fsb/phone-endings.json');
  }
}

/** Where the names are: beside the phone file, and written only while that file's lock is held. */
function namesPath(phonePath: string): string {
  return join(dirname(phonePath), 'phone-names.json');
}

function isPhoneName(value: unknown): value is PhoneName {
  return isPlainObject(value)
    && typeof value.deviceId === 'string'
    && typeof value.name === 'string'
    && value.name.length > 0
    && value.name.length <= MAX_PHONE_NAME_LENGTH;
}

/** The names that are kept, read as readEndings reads: what cannot be read or understood is no name. */
function readNames(phonePath: string): PhoneName[] {
  const read = readRegularFile(namesPath(phonePath), { privateDirectory: true });
  if (read.kind !== 'text') return [];
  try {
    const parsed: unknown = JSON.parse(read.text);
    return isPlainObject(parsed) && Array.isArray(parsed.names) ? parsed.names.filter(isPhoneName) : [];
  } catch {
    return [];
  }
}

function writeNames(phonePath: string, names: PhoneName[]): void {
  const ordered = names.map(({ deviceId, name }) => ({ deviceId, name }));
  writePrivateFile(namesPath(phonePath), `${JSON.stringify({ version: 1, names: ordered })}\n`, false);
}

/**
 * Drops the name of every phone that is not among these bindings: it is its
 * owner's words, and goes with the pairing. A write that fails leaves it for
 * the next one, and nothing lists it meanwhile.
 */
function dropNamesOfOthers(phonePath: string, devices: DeviceRecord[]): void {
  const names = readNames(phonePath);
  const kept = names.filter((entry) => devices.some((record) => record.deviceId === entry.deviceId));
  if (kept.length === names.length) return;
  try {
    writeNames(phonePath, kept);
  } catch {
    console.error('[FSB MCP] The name of a phone that is no longer paired could not be removed from ~/.fsb/phone-names.json');
  }
}

/** What a reader is given: the state, and nothing stored for a file that is absent or unusable. */
function readableState(read: PhoneFileRead): PhoneAuthState {
  return read.kind === 'state' ? read.state : emptyState();
}

/**
 * The state a write starts from. An absent file starts from nothing. A file
 * that is there and unusable is refused and left as it is: a link or a
 * directory as the writer has always refused it, and anything else with an
 * error that names the file and carries nothing from it.
 */
function stateToChange(path: string): PhoneAuthState {
  const read = readPhoneFile(path);
  if (read.kind === 'state') return read.state;
  if (read.kind === 'absent') return emptyState();
  if (read.notAFile) throw new Error('Pairing state target is unavailable');
  throw new Error(PHONE_FILE_UNREADABLE);
}

/**
 * Runs `step` holding the phone file's lock (../file-lock.ts). Several
 * processes write the file: each stdio server, a serve process, pair --phone,
 * and install --phone. A lock another of them holds is waited on for a short
 * while and then refused with PHONE_FILE_BUSY.
 */
function withPhoneFileLock<T>(path: string, step: () => T): T {
  return withFileLock(path, PHONE_FILE_BUSY, step);
}

/**
 * How long a binding is kept after it runs out. Until then the list of
 * browsers says the pairing ran out; after it, the binding is dropped at the
 * next write of the file.
 */
export const EXPIRED_BINDING_GRACE_MS = 24 * 60 * 60 * 1000;

/**
 * The state as it is written: a binding that ran out longer than the grace
 * ago is dropped, and so is a pairing code that has run out, which nothing
 * can spend (consumePairingToken refuses a code once `now` is past its `exp`).
 */
function withoutDeadRecords(state: PhoneAuthState, now: number): PhoneAuthState {
  const devices = state.devices.filter((record) => (
    typeof record.expiresAt !== 'number' || now - record.expiresAt <= EXPIRED_BINDING_GRACE_MS
  ));
  const pairingTokens = state.pairingTokens.filter((record) => record.exp >= now);
  return devices.length === state.devices.length && pairingTokens.length === state.pairingTokens.length
    ? state
    : { ...state, devices, pairingTokens };
}

/**
 * Writes the state as withoutDeadRecords leaves it at `now`, and returns what
 * was written. The endings go first: a reader that takes no lock then finds
 * the reason as soon as it finds the binding ended, and until then the reason
 * matches no binding.
 */
function writePhoneFile(path: string, state: PhoneAuthState, now: number): PhoneAuthState {
  if (!isPhoneAuthState(state)) {
    // The message names no value from the state it was given.
    throw new Error('Phone pairing state is invalid');
  }
  const written = withoutDeadRecords(state, now);
  writeEndings(path, written.devices);
  writePrivateFile(path, serialize(written), false);
  dropNamesOfOthers(path, written.devices);
  return written;
}

/**
 * Where phone state lives. The home directory is asked for at every call, as
 * getBridgeAuthPath does, so a process whose home is redirected never reaches
 * the real one.
 */
export function getPhoneAuthPath(homeDir = homedir()): string {
  return join(homeDir, '.fsb', 'phone-auth.json');
}

/**
 * What the phone file holds, as a new object each call. A file that is
 * absent, unreadable, a symlink, not a regular file, not JSON, or not the
 * strict shape reads as nothing stored. Reading creates nothing.
 */
export function readPhoneAuthState(): PhoneAuthState {
  migrateOnce();
  return readableState(readPhoneFile(getPhoneAuthPath()));
}

/**
 * Replaces the phone file with this state: directory 0700, file 0600, written
 * beside the target and renamed over it. A state that fails the strict check
 * is refused and nothing is written. A symlink or a non-file at the path, or
 * at the directory, is refused and left in place, and so is a file this build
 * cannot read. As at every write, a binding that ran out longer than
 * EXPIRED_BINDING_GRACE_MS ago is dropped.
 */
export function savePhoneAuthState(state: PhoneAuthState): void {
  migrateOnce();
  const path = getPhoneAuthPath();
  withPhoneFileLock(path, () => {
    stateToChange(path);
    writePhoneFile(path, state, Date.now());
  });
}

/**
 * Reads the phone file, applies the change, saves the result, and returns
 * what it saved, all while holding the file's lock, so the change is made to
 * what the file holds and no other process writes in between. A change that
 * returns null writes nothing, and the state read is returned. A file that is
 * there and that this build cannot read is refused: the change is not applied
 * and nothing is written. What is saved leaves out a binding that ran out
 * longer than EXPIRED_BINDING_GRACE_MS before `now`, the clock reading the
 * caller works by (the time now unless it says).
 */
export function updatePhoneAuthState(
  change: (state: PhoneAuthState) => PhoneAuthState | null,
  options: { now?: number } = {},
): PhoneAuthState {
  migrateOnce();
  const path = getPhoneAuthPath();
  return withPhoneFileLock(path, () => {
    const current = stateToChange(path);
    const next = change(current);
    if (next === null) return current;
    return writePhoneFile(path, next, options.now ?? Date.now());
  });
}

/** A phone's stored binding, or null when it was never paired or has been removed. */
export function findDevice(deviceId: string): DeviceRecord | null {
  return readPhoneAuthState().devices.find((entry) => entry.deviceId === deviceId) ?? null;
}

/**
 * A phone's stored binding, told apart from a phone file that is there and
 * could not be read. `none` is a binding that is not stored: never paired, or
 * removed. `unreadable` says nothing about the binding: the file could not be
 * read at this moment, or is one this build cannot read.
 */
export type DeviceLookup =
  | { kind: 'found'; record: DeviceRecord }
  | { kind: 'none' }
  | { kind: 'unreadable' };

export function lookupDevice(deviceId: string): DeviceLookup {
  migrateOnce();
  const read = readPhoneFile(getPhoneAuthPath());
  if (read.kind === 'unusable') return { kind: 'unreadable' };
  const record = readableState(read).devices.find((entry) => entry.deviceId === deviceId);
  return record ? { kind: 'found', record } : { kind: 'none' };
}

/**
 * Ends a phone's stored binding because the phone said it is over, and keeps
 * why. The binding runs out at `now`, so nothing authenticates with it again
 * and the next write a day later drops it (EXPIRED_BINDING_GRACE_MS). Until
 * then every process that reads the file can say what happened. True when a
 * binding was ended: one that is not stored, or has ended before, writes
 * nothing.
 */
export function endDeviceBinding(deviceId: string, endedBy: PairingEndReason, now: number): boolean {
  let ended = false;
  updatePhoneAuthState((state) => {
    const devices = state.devices.map((record) => {
      if (record.deviceId !== deviceId || record.endedBy !== undefined) return record;
      ended = true;
      return { ...record, expiresAt: now, endedBy };
    });
    return ended ? { ...state, devices } : null;
  }, { now });
  return ended;
}

/**
 * Keeps what a paired phone is called, for the list of browsers to show also
 * while the phone is away. True when it was written: a name that is kept
 * already, and one for a device that is not paired here, write nothing.
 */
export function keepPhoneName(deviceId: string, name: string): boolean {
  migrateOnce();
  const path = getPhoneAuthPath();
  const isKept = (names: PhoneName[]): boolean => names.some((entry) => entry.deviceId === deviceId && entry.name === name);
  // A phone says its name at every connection. The one it had takes no lock.
  if (isKept(readNames(path))) return false;
  return withPhoneFileLock(path, () => {
    const paired = readableState(readPhoneFile(path)).devices.some((record) => record.deviceId === deviceId);
    const names = readNames(path);
    if (!paired || isKept(names)) return false;
    writeNames(path, [...names.filter((entry) => entry.deviceId !== deviceId), { deviceId, name }]);
    return true;
  });
}

/** The pairing codes that are stored. A code leaves the list when it is used, cancelled, or tried after it ran out. */
export function readPairingTokens(): PairingTokenRecord[] {
  return readPhoneAuthState().pairingTokens;
}

/** The agent cap as stored, or null when none is. The caller decides what range it accepts. */
export function readAgentCap(): number | null {
  const cap = readPhoneAuthState().fsbAgentCap;
  return typeof cap === 'number' ? cap : null;
}

/** Stores the agent cap as given and keeps every binding and code. */
export function writeAgentCap(cap: number): void {
  updatePhoneAuthState((state) => ({ ...state, fsbAgentCap: cap }));
}

/**
 * Which phones are paired and which pairing codes are waiting, for code that
 * needs to know that and nothing more: the list of browsers, and the rule
 * that decides whether the Wi-Fi listener opens. It hands out no credential:
 * no device secret and no pairing code.
 */
export function readPhonePairings(): PhonePairings {
  const state = readPhoneAuthState();
  const names = new Map(
    state.devices.length === 0 ? [] : readNames(getPhoneAuthPath()).map((entry) => [entry.deviceId, entry.name]),
  );
  return {
    devices: state.devices.map((record) => {
      const name = names.get(record.deviceId);
      return {
        deviceId: record.deviceId,
        expiresAt: typeof record.expiresAt === 'number' ? record.expiresAt : null,
        ...(record.endedBy !== undefined ? { endedBy: record.endedBy } : {}),
        ...(name !== undefined ? { name } : {}),
      };
    }),
    pairingCodes: state.pairingTokens.map((record) => ({ dial: record.dial, exp: record.exp })),
  };
}

// The one-time move.
//
// Preview builds of the phone support, from before it was part of this
// package, kept phone state in the shared file, as up to three keys beside
// its five. bridge-auth.ts accepts that file only with exactly those five, so a shared file that still
// holds phone keys reads as no session at all, and a serve or http start that
// finds no session writes a new one. A stdio start writes nothing. The move
// therefore runs before anything reads the shared file: at the start of every
// command (migratePhoneStateAtStart), and before the first phone-state read
// in a process that does not start there (migrateOnce).

/** The five keys bridge-auth.ts writes, in the order it writes them. */
const SESSION_KEYS = ['version', 'allowedExtensionOrigin', 'sessionSecret', 'sessionId', 'rotatedAt'] as const;
const PHONE_KEYS = ['devices', 'pairingTokens', 'fsbAgentCap'] as const;

/** How many times the start call runs the move when the shared file keeps changing under it. */
const START_RUNS = 3;

interface WideSharedState {
  version: 1;
  allowedExtensionOrigin: string | null;
  sessionSecret: string;
  sessionId: string;
  rotatedAt: number;
  devices?: DeviceRecord[];
  pairingTokens?: PairingTokenRecord[];
  fsbAgentCap?: number;
}

/**
 * The shape a preview build wrote: the five session keys, each valid by
 * bridge-auth.ts's rules, and any of the three phone keys.
 */
function isWideSharedState(value: Record<string, unknown>): value is Record<string, unknown> & WideSharedState {
  if (!SESSION_KEYS.every((key) => has(value, key))) return false;
  const known: readonly string[] = [...SESSION_KEYS, ...PHONE_KEYS];
  if (Object.keys(value).some((key) => !known.includes(key))) return false;
  if (value.version !== 1) return false;
  if (
    value.allowedExtensionOrigin !== null
    && !(typeof value.allowedExtensionOrigin === 'string' && EXTENSION_ORIGIN_PATTERN.test(value.allowedExtensionOrigin))
  ) {
    return false;
  }
  if (!isValidSecret(value.sessionSecret)) return false;
  if (typeof value.sessionId !== 'string' || !SESSION_ID_PATTERN.test(value.sessionId)) return false;
  if (!isSafeCount(value.rotatedAt)) return false;
  if (has(value, 'devices') && !(Array.isArray(value.devices) && value.devices.every(isDeviceRecord))) return false;
  if (
    has(value, 'pairingTokens')
    && !(Array.isArray(value.pairingTokens) && value.pairingTokens.every(isPairingTokenRecord))
  ) {
    return false;
  }
  if (has(value, 'fsbAgentCap') && !isAgentCap(value.fsbAgentCap)) return false;
  return true;
}

/**
 * Moves the phone keys out of ~/.fsb/bridge-auth.json into the phone file.
 *
 * The phone file is written first, so a run that stops halfway has lost
 * nothing. What is already in the phone file is kept: a device is added when
 * its id is not there, and the cap when none is stored. Pairing codes are
 * carried only into a phone file that is not there yet, and only codes that
 * can still be spent: a phone file that is there may be one an earlier run
 * wrote before it was stopped, and a code spent from it since must not come
 * back from the shared file. The shared file is then written back with
 * its five keys in their usual order, each value as it was read.
 *
 * A shared file that is absent is never made. One that does not validate
 * under the old shape is left byte for byte as it was. One that changed
 * between the read and the rewrite, or whose lock another process holds, is
 * left as it is, and the answer says shared-file-changed, so the caller can
 * run the move again. One that is still as it was read and cannot be written
 * is answered shared-file-unwritable, which is not tried again.
 *
 * The counts are of the shared file's phones, and of its pairing codes that
 * are in the phone file when the run ends.
 *
 * The seam is for tests: it is called in the gap between the two writes.
 */
export function migratePhoneStateFromBridgeAuth(
  seams: { afterPhoneFileWritten?: () => void } = {},
): PhoneMigrationResult {
  const invalid: PhoneMigrationResult = { moved: false, reason: 'shared-file-invalid' };
  const changed: PhoneMigrationResult = { moved: false, reason: 'shared-file-changed' };

  const sharedPath = getBridgeAuthPath();
  const first = readRegularFile(sharedPath);
  if (first.kind === 'absent') return { moved: false, reason: 'no-shared-file' };
  if (first.kind !== 'text') return invalid;

  let parsed: unknown;
  try {
    parsed = JSON.parse(first.text);
  } catch {
    return invalid;
  }
  if (!isPlainObject(parsed)) return invalid;
  const shared = parsed;
  if (!PHONE_KEYS.some((key) => has(shared, key))) return { moved: false, reason: 'nothing-to-move' };
  if (!isWideSharedState(shared)) return invalid;

  const sharedDevices = shared.devices ?? [];
  const sharedTokens = shared.pairingTokens ?? [];
  const sharedCap = typeof shared.fsbAgentCap === 'number' ? shared.fsbAgentCap : undefined;

  const phonePath = getPhoneAuthPath();
  const now = Date.now();
  // The shared file's codes that are in the phone file when the step ends.
  let codesStored = 0;
  // The phone file is read and merged into under its lock, as every other
  // write of it is.
  let phoneStep: PhoneMigrationResult | null;
  try {
    phoneStep = withPhoneFileLock(phonePath, (): PhoneMigrationResult | null => {
      // A phone file this build cannot read is not merged into from nothing:
      // both files are left as they are, and the phone keys stay in the
      // shared file. A link or a directory there is refused as the write
      // would refuse it.
      const phoneRead = readPhoneFile(phonePath);
      if (phoneRead.kind === 'unusable') {
        return { moved: false, reason: phoneRead.notAFile ? 'phone-file-unwritable' : 'phone-file-unreadable' };
      }
      const stored = readableState(phoneRead);
      const devices = [...stored.devices];
      const pairingTokens = [...stored.pairingTokens];
      let added = false;
      for (const record of sharedDevices) {
        if (devices.some((entry) => entry.deviceId === record.deviceId)) continue;
        devices.push(record);
        added = true;
      }
      const carried = phoneRead.kind === 'absent' ? sharedTokens.filter((record) => record.exp >= now) : [];
      for (const record of carried) {
        if (pairingTokens.some((entry) => entry.token === record.token)) continue;
        pairingTokens.push(record);
        added = true;
      }
      let fsbAgentCap = stored.fsbAgentCap;
      if (fsbAgentCap === undefined && sharedCap !== undefined) {
        fsbAgentCap = sharedCap;
        added = true;
      }

      // Nothing new means nothing to write, so a run that is tried again does
      // not rewrite the phone file.
      let final = stored;
      if (added) {
        try {
          final = writePhoneFile(phonePath, {
            version: 1,
            devices,
            pairingTokens,
            ...(fsbAgentCap !== undefined ? { fsbAgentCap } : {}),
          }, now);
        } catch {
          return { moved: false, reason: 'phone-file-unwritable' };
        }
      }
      codesStored = sharedTokens.filter((record) => (
        final.pairingTokens.some((entry) => entry.token === record.token)
      )).length;
      return null;
    });
  } catch (error) {
    // A lock another process holds is tried again; a lock that cannot be made is not.
    return { moved: false, reason: (error as Error).message === PHONE_FILE_BUSY ? 'phone-file-busy' : 'phone-file-unwritable' };
  }
  if (phoneStep !== null) return phoneStep;

  seams.afterPhoneFileWritten?.();

  // From here to the end the shared file's lock is held, which every write in
  // bridge-auth.ts takes too. Without it a pair --reset landing between the
  // look and the rewrite would be undone, and the credential it revoked would
  // be good again.
  try {
    return withFileLock(sharedPath, SHARED_FILE_BUSY, (): PhoneMigrationResult => {
      // Another process may have written the shared file since it was read. Its
      // write stands: this run stops here and writes nothing more.
      const second = readRegularFile(sharedPath);
      if (second.kind !== 'text' || second.text !== first.text) return changed;

      const session = {
        version: shared.version,
        allowedExtensionOrigin: shared.allowedExtensionOrigin,
        sessionSecret: shared.sessionSecret,
        sessionId: shared.sessionId,
        rotatedAt: shared.rotatedAt,
      };
      try {
        writePrivateFile(sharedPath, `${JSON.stringify(session)}\n`, true);
      } catch {
        // A file another writer changed is that writer's. One that is still as it
        // was read could not be written: that is not tried again in this process.
        const after = readRegularFile(sharedPath);
        return after.kind === 'text' && after.text === first.text
          ? { moved: false, reason: 'shared-file-unwritable' }
          : changed;
      }

      return {
        moved: true,
        devices: sharedDevices.length,
        pairingTokens: codesStored,
        agentCap: sharedCap !== undefined,
      };
    });
  } catch (error) {
    // Nothing was written. A lock another process holds is that process
    // writing the file, and the move is tried again. A lock that cannot be
    // made is a directory that cannot be written.
    return (error as Error).message === SHARED_FILE_BUSY
      ? changed
      : { moved: false, reason: 'shared-file-unwritable' };
  }
}

/**
 * Whether a run settled the question for this process. A shared file that
 * changed under a run, and a phone file another process was writing, are
 * tried again.
 */
function settles(result: PhoneMigrationResult): boolean {
  return result.moved || (result.reason !== 'shared-file-changed' && result.reason !== 'phone-file-busy');
}

let migrationSettled = false;

/**
 * Runs the move before the first phone-state read or write of a process, for
 * a process that did not start in the CLI entry point. It never throws.
 */
function migrateOnce(): void {
  if (migrationSettled) return;
  try {
    if (settles(migratePhoneStateFromBridgeAuth())) migrationSettled = true;
  } catch {
    // Phone state is read as it stands.
  }
}

/** What the start-of-process call found. Nothing in it is a value from either file. */
export interface PhoneStateAtStart {
  /** What the last run of the move answered, or null when the move threw. */
  result: PhoneMigrationResult | null;
  /**
   * Whether ~/.fsb/bridge-auth.json still holds a phone key once the move has
   * run. A serve or http start would then replace that file, and the phone
   * pairings in it with it.
   */
  phoneKeysRemain: boolean;
}

/** The line said when the move is done. Counts only. */
function movedLine(result: { devices: number; pairingTokens: number }): string {
  return `[FSB MCP] Moved phone pairing state to ~/.fsb/phone-auth.json (${result.devices} phones, `
    + `${result.pairingTokens} pairing codes). The browser pairing in ~/.fsb/bridge-auth.json is unchanged.\n`;
}

/**
 * A line said when phone keys are still in the shared file: what kept them
 * there, that serve and http do not start, and what to do. It names files
 * and keys, and no value from either file.
 */
function remainLine(cause: string, remedy: string): string {
  return `[FSB MCP] Phone pairing state is still in ~/.fsb/bridge-auth.json: ${cause}. `
    + `serve and http do not start while it is, as they would replace that file. ${remedy}\n`;
}

/** The line said when the phone keys stayed because the phone file could not be written. */
export const PHONE_KEYS_REMAIN_LINE = remainLine(
  'it could not be moved, because ~/.fsb/phone-auth.json could not be written',
  'Check that ~/.fsb/phone-auth.json is a file or is not there, that it and ~/.fsb can be written, and start again.',
);

/**
 * The line said when phone keys are still in the shared file once the move
 * has run, for what the move answered. Each cause has its own line, so the
 * advice is the advice for that cause. Anything else (a move that threw, or
 * keys put back while the move ran) gets a line that names both files.
 */
export function phoneKeysRemainLine(result: PhoneMigrationResult | null): string {
  switch (result?.moved === false ? result.reason : null) {
    case 'phone-file-unwritable':
      return PHONE_KEYS_REMAIN_LINE;
    case 'phone-file-unreadable':
      return remainLine(
        'it could not be moved, because ~/.fsb/phone-auth.json is there and this build cannot read it',
        'Move ~/.fsb/phone-auth.json aside and start again.',
      );
    case 'phone-file-busy':
      return remainLine(
        'it could not be moved, because another FSB process was changing ~/.fsb/phone-auth.json the whole time',
        'Start again in a moment.',
      );
    case 'shared-file-invalid':
      return remainLine(
        'this build does not move it, because that file is not in the shape an earlier build with phone support wrote',
        'To start them, remove the devices, pairingTokens, and fsbAgentCap keys from ~/.fsb/bridge-auth.json and pair the phone again.',
      );
    case 'shared-file-unwritable':
      return remainLine(
        'it is in ~/.fsb/phone-auth.json now, and ~/.fsb/bridge-auth.json could not be rewritten without it',
        'Check that ~/.fsb/bridge-auth.json can be written, and start again.',
      );
    case 'shared-file-changed':
      return remainLine(
        'another program changed ~/.fsb/bridge-auth.json each time it was being moved',
        'Start again once nothing else is writing that file.',
      );
    default:
      return remainLine(
        'it could not be moved to ~/.fsb/phone-auth.json',
        'Check that ~/.fsb/bridge-auth.json and ~/.fsb/phone-auth.json can be read and written, and start again.',
      );
  }
}

/** Whether the shared file is there and holds any of the three phone keys. Nothing is read out of it. */
function sharedFileHoldsPhoneKeys(): boolean {
  const read = readRegularFile(getBridgeAuthPath());
  if (read.kind !== 'text') return false;
  try {
    const parsed: unknown = JSON.parse(read.text);
    return isPlainObject(parsed) && PHONE_KEYS.some((key) => has(parsed, key));
  } catch {
    return false;
  }
}

/**
 * The one call the CLI entry point makes before any command. It runs the
 * move, runs it again while the shared file changes under it or another
 * process holds the phone file, three runs at most, and returns what it
 * found. It says one stderr line when phone keys were moved, and one when
 * phone keys are still in the shared file afterwards, which names what kept
 * them there (phoneKeysRemainLine). With no phone key in the shared file it says nothing. It never
 * throws and writes nothing to the MCP channel.
 *
 * The seams are for tests: where the line goes, and the gap between the two
 * writes.
 */
export function migratePhoneStateAtStart(
  seams: { stderr?: (line: string) => void; afterPhoneFileWritten?: () => void } = {},
): PhoneStateAtStart {
  let result: PhoneMigrationResult | null = null;
  try {
    result = migratePhoneStateFromBridgeAuth({ afterPhoneFileWritten: seams.afterPhoneFileWritten });
    for (let run = 1; run < START_RUNS && !settles(result); run += 1) {
      result = migratePhoneStateFromBridgeAuth({ afterPhoneFileWritten: seams.afterPhoneFileWritten });
    }
    if (settles(result)) migrationSettled = true;
  } catch {
    // What the shared file holds now says whether anything is left to move.
  }
  const phoneKeysRemain = sharedFileHoldsPhoneKeys();
  const say = seams.stderr ?? ((line: string) => { process.stderr.write(line); });
  try {
    if (result?.moved) say(movedLine(result));
    if (phoneKeysRemain) say(phoneKeysRemainLine(result));
  } catch {
    // A command must start whatever became of the move or of the line.
  }
  return { result, phoneKeysRemain };
}

/**
 * Whether a command must not start because of what the start call found: a
 * serve or http start while phone keys are still in the shared file, which
 * that start would replace. Every other command starts.
 */
export function phoneStateRefusesStart(command: string, state: PhoneStateAtStart): boolean {
  return state.phoneKeysRemain && (command === 'serve' || command === 'http');
}
