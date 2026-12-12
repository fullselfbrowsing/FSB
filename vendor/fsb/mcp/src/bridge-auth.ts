import { randomBytes, timingSafeEqual } from 'node:crypto';
import {
  chmodSync,
  closeSync,
  constants,
  existsSync,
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
import { dirname, join } from 'node:path';

export const FSB_EXT_PROTOCOL = 'fsb-ext-v1';
export const FSB_AUTH_PROTOCOL_PREFIX = 'fsb-auth.';

const AUTH_DIRECTORY_MODE = 0o700;
const AUTH_FILE_MODE = 0o600;
const SESSION_SECRET_PATTERN = /^[A-Za-z0-9_-]{43}$/;
const SESSION_ID_PATTERN = /^[A-Za-z0-9_-]{22}$/;
const EXTENSION_ORIGIN_PATTERN = /^chrome-extension:\/\/[^/?#@]+$/;
const STATE_KEYS = [
  'allowedExtensionOrigin',
  'rotatedAt',
  'sessionId',
  'sessionSecret',
  'version',
];

const DEVICE_ID_PATTERN = /^[A-Za-z0-9_-]{8,64}$/;
const OPTIONAL_STATE_KEYS = ['devices', 'pairingTokens', 'fsbAgentCap'] as const;

export interface DeviceRecord {
  deviceId: string;
  secret: string;
  expiresAt?: number | null;
}

export interface PairingTokenRecord {
  token: string;
  exp: number;
  dial: string;
}

export interface BridgeAuthState {
  version: 1;
  allowedExtensionOrigin: string | null;
  sessionSecret: string;
  sessionId: string;
  rotatedAt: number;
  devices?: DeviceRecord[];
  pairingTokens?: PairingTokenRecord[];
  fsbAgentCap?: number;
}

function isExactExtensionOrigin(value: unknown): value is string {
  return typeof value === 'string' && EXTENSION_ORIGIN_PATTERN.test(value);
}

function isValidSessionSecret(value: unknown): value is string {
  if (typeof value !== 'string' || !SESSION_SECRET_PATTERN.test(value)) return false;
  try {
    return Buffer.from(value, 'base64url').length === 32;
  } catch {
    return false;
  }
}

function isDeviceRecord(value: unknown): value is DeviceRecord {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const record = value as Record<string, unknown>;
  const keys = Object.keys(record);
  if (keys.some((key) => key !== 'deviceId' && key !== 'secret' && key !== 'expiresAt')) return false;
  if (typeof record.deviceId !== 'string' || !DEVICE_ID_PATTERN.test(record.deviceId)) return false;
  if (!isValidSessionSecret(record.secret)) return false;
  if (record.expiresAt !== undefined && record.expiresAt !== null) {
    if (
      typeof record.expiresAt !== 'number'
      || !Number.isSafeInteger(record.expiresAt)
      || record.expiresAt < 0
    ) {
      return false;
    }
  }
  return true;
}

function isPairingTokenRecord(value: unknown): value is PairingTokenRecord {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const record = value as Record<string, unknown>;
  const keys = Object.keys(record);
  if (keys.some((key) => key !== 'token' && key !== 'exp' && key !== 'dial')) return false;
  if (typeof record.token !== 'string' || !/^[A-Za-z0-9_-]{16,128}$/.test(record.token)) return false;
  if (typeof record.exp !== 'number' || !Number.isSafeInteger(record.exp) || record.exp < 0) return false;
  if (typeof record.dial !== 'string' || record.dial.length === 0 || record.dial.length > 300) return false;
  return true;
}

function isBridgeAuthState(value: unknown): value is BridgeAuthState {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const state = value as Record<string, unknown>;
  const keys = Object.keys(state).sort();
  if (!STATE_KEYS.every((key) => keys.includes(key))) return false;
  const extras = keys.filter((key) => !STATE_KEYS.includes(key));
  if (extras.some((key) => !OPTIONAL_STATE_KEYS.includes(key as typeof OPTIONAL_STATE_KEYS[number]))) {
    return false;
  }
  if (Object.prototype.hasOwnProperty.call(state, 'devices')) {
    if (!Array.isArray(state.devices) || !state.devices.every(isDeviceRecord)) return false;
  }
  if (Object.prototype.hasOwnProperty.call(state, 'pairingTokens')) {
    if (!Array.isArray(state.pairingTokens) || !state.pairingTokens.every(isPairingTokenRecord)) return false;
  }
  if (Object.prototype.hasOwnProperty.call(state, 'fsbAgentCap')) {
    if (typeof state.fsbAgentCap !== 'number' || !Number.isFinite(state.fsbAgentCap)) return false;
  }
  if (typeof state.allowedExtensionOrigin === 'string' && state.allowedExtensionOrigin.startsWith('fsb-device:')) {
    return false;
  }

  return state.version === 1
    && (state.allowedExtensionOrigin === null || isExactExtensionOrigin(state.allowedExtensionOrigin))
    && isValidSessionSecret(state.sessionSecret)
    && typeof state.sessionId === 'string'
    && SESSION_ID_PATTERN.test(state.sessionId)
    && typeof state.rotatedAt === 'number'
    && Number.isSafeInteger(state.rotatedAt)
    && state.rotatedAt >= 0;
}

function preservedDevices(existing: BridgeAuthState | null): Pick<BridgeAuthState, 'devices' | 'pairingTokens' | 'fsbAgentCap'> {
  return {
    ...(existing?.devices ? { devices: existing.devices } : {}),
    ...(existing?.pairingTokens ? { pairingTokens: existing.pairingTokens } : {}),
    ...(typeof existing?.fsbAgentCap === 'number' ? { fsbAgentCap: existing.fsbAgentCap } : {}),
  };
}

export function saveBridgeAuthState(state: BridgeAuthState, path = getBridgeAuthPath()): void {
  pinSession(state);
  writeBridgeAuthState(path, state);
}

function assertWritableTarget(path: string): void {
  if (!existsSync(path)) return;
  const target = lstatSync(path);
  if (target.isSymbolicLink() || !target.isFile()) {
    throw new Error('Bridge pairing state target is unavailable');
  }
}

function writeBridgeAuthState(path: string, state: BridgeAuthState): void {
  const directory = dirname(path);
  mkdirSync(directory, { recursive: true, mode: AUTH_DIRECTORY_MODE });
  const directoryStat = lstatSync(directory);
  if (directoryStat.isSymbolicLink() || !directoryStat.isDirectory()) {
    throw new Error('Bridge pairing state directory is unavailable');
  }
  chmodSync(directory, AUTH_DIRECTORY_MODE);
  assertWritableTarget(path);

  const tempPath = join(
    directory,
    `.${randomBytes(12).toString('hex')}.bridge-auth.tmp`,
  );
  let descriptor: number | null = null;
  try {
    descriptor = openSync(
      tempPath,
      constants.O_CREAT | constants.O_EXCL | constants.O_WRONLY | constants.O_NOFOLLOW,
      AUTH_FILE_MODE,
    );
    writeFileSync(descriptor, `${JSON.stringify(state)}\n`, 'utf8');
    fsyncSync(descriptor);
    closeSync(descriptor);
    descriptor = null;
    chmodSync(tempPath, AUTH_FILE_MODE);
    assertWritableTarget(path);
    renameSync(tempPath, path);
    chmodSync(path, AUTH_FILE_MODE);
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
      // The temp file may already have been renamed or never created.
    }
    throw error;
  }
}

export function getBridgeAuthPath(homeDir = homedir()): string {
  return join(homeDir, '.fsb', 'bridge-auth.json');
}

const localDevices: DeviceRecord[] = [];
const localTokens: PairingTokenRecord[] = [];
let localSession: {
  sessionSecret: string;
  sessionId: string;
  allowedExtensionOrigin: string | null;
} | null = null;

function pinSession(state: BridgeAuthState): void {
  localSession = {
    sessionSecret: state.sessionSecret,
    sessionId: state.sessionId,
    allowedExtensionOrigin: state.allowedExtensionOrigin,
  };
}

export function rememberLocalDevice(record: DeviceRecord): void {
  const index = localDevices.findIndex((entry) => entry.deviceId === record.deviceId);
  if (index >= 0) localDevices[index] = record;
  else localDevices.push(record);
}

export function rememberLocalToken(record: PairingTokenRecord): void {
  if (!localTokens.some((entry) => entry.token === record.token)) localTokens.push(record);
}

export function forgetLocalToken(token: string): void {
  const index = localTokens.findIndex((entry) => entry.token === token);
  if (index >= 0) localTokens.splice(index, 1);
}

function withLocalRecords(state: BridgeAuthState): BridgeAuthState {
  const pinned = localSession
    ? {
      ...state,
      sessionSecret: localSession.sessionSecret,
      sessionId: localSession.sessionId,
      allowedExtensionOrigin: localSession.allowedExtensionOrigin,
    }
    : state;
  if (!localSession) pinSession(pinned);
  const fileHasDevices = Array.isArray(pinned.devices);
  const devices = [...(pinned.devices ?? [])];
  if (!fileHasDevices) {
    for (const record of localDevices) {
      if (!devices.some((entry) => entry.deviceId === record.deviceId)) devices.push(record);
    }
  } else {
    for (let index = localDevices.length - 1; index >= 0; index -= 1) {
      if (!devices.some((entry) => entry.deviceId === localDevices[index].deviceId)) {
        localDevices.splice(index, 1);
      }
    }
  }
  const fileHasTokens = Array.isArray(state.pairingTokens);
  const pairingTokens = [...(state.pairingTokens ?? [])];
  if (!fileHasTokens) {
    for (const record of localTokens) {
      if (!pairingTokens.some((entry) => entry.token === record.token)) pairingTokens.push(record);
    }
  } else {
    for (let index = localTokens.length - 1; index >= 0; index -= 1) {
      if (!pairingTokens.some((entry) => entry.token === localTokens[index].token)) {
        localTokens.splice(index, 1);
      }
    }
  }
  return {
    ...pinned,
    ...(devices.length > 0 ? { devices } : {}),
    ...(pairingTokens.length > 0 ? { pairingTokens } : {}),
  };
}

export function readBridgeAuthState(path = getBridgeAuthPath()): BridgeAuthState | null {
  try {
    const target = lstatSync(path);
    if (target.isSymbolicLink() || !target.isFile()) return null;
    const parsed: unknown = JSON.parse(readFileSync(path, 'utf8'));
    return isBridgeAuthState(parsed) ? withLocalRecords(parsed) : null;
  } catch {
    return null;
  }
}

export interface PhonePairings {
  /** Each stored phone binding: the device, and when the binding runs out. Null is a binding with no end. */
  devices: Array<{ deviceId: string; expiresAt: number | null }>;
  /** Each pairing code still stored: where its phone is to dial, and when the code runs out. */
  pairingCodes: Array<{ dial: string; exp: number }>;
}

/**
 * Which phones are paired and which pairing codes are waiting, for code that
 * needs to know that and nothing more: the list of browsers, and the rule
 * that decides whether the Wi-Fi listener opens.
 *
 * It differs from readBridgeAuthState in two ways. It hands out no
 * credential: no device secret, no pairing code, no session secret. And it
 * leaves this process's view of the session alone. readBridgeAuthState keeps
 * the first session it reads for the life of the process. That suits a
 * process that is serving that session, and not one that only looked: a
 * server that reads here at startup, or when it lists its browsers, must
 * still see an extension pairing that another process replaces later.
 */
export function readPhonePairings(path = getBridgeAuthPath()): PhonePairings {
  const none: PhonePairings = { devices: [], pairingCodes: [] };
  try {
    const target = lstatSync(path);
    if (target.isSymbolicLink() || !target.isFile()) return none;
    const parsed: unknown = JSON.parse(readFileSync(path, 'utf8'));
    if (!isBridgeAuthState(parsed)) return none;
    // As readBridgeAuthState does, the records this process made itself stand
    // in when the file has lost its list. Nothing is forgotten here.
    const devices = Array.isArray(parsed.devices) ? parsed.devices : localDevices;
    const tokens = Array.isArray(parsed.pairingTokens) ? parsed.pairingTokens : localTokens;
    return {
      devices: devices.map((record) => ({
        deviceId: record.deviceId,
        expiresAt: typeof record.expiresAt === 'number' ? record.expiresAt : null,
      })),
      pairingCodes: tokens.map((record) => ({ dial: record.dial, exp: record.exp })),
    };
  } catch {
    return none;
  }
}

export function rotateBridgeSessionSecret(
  path = getBridgeAuthPath(),
  now = Date.now(),
): BridgeAuthState {
  const existing = readBridgeAuthState(path);
  const state: BridgeAuthState = {
    version: 1,
    allowedExtensionOrigin: existing?.allowedExtensionOrigin ?? null,
    sessionSecret: randomBytes(32).toString('base64url'),
    sessionId: randomBytes(16).toString('base64url'),
    rotatedAt: now,
    ...preservedDevices(existing),
  };
  pinSession(state);
  writeBridgeAuthState(path, state);
  return state;
}

export function bindAllowedExtensionOrigin(
  origin: string,
  path = getBridgeAuthPath(),
): BridgeAuthState {
  if (origin.startsWith('fsb-device:') || !isExactExtensionOrigin(origin)) {
    throw new Error('Bridge pairing mismatch');
  }
  const state = readBridgeAuthState(path);
  if (!state) {
    throw new Error('Bridge pairing unavailable');
  }
  if (state.allowedExtensionOrigin === origin) return state;
  if (state.allowedExtensionOrigin !== null) {
    throw new Error('Bridge pairing mismatch');
  }

  const boundState: BridgeAuthState = { ...state, allowedExtensionOrigin: origin };
  pinSession(boundState);
  writeBridgeAuthState(path, boundState);
  return boundState;
}

export function resetBridgePairing(
  path = getBridgeAuthPath(),
  now = Date.now(),
): BridgeAuthState {
  const existing = readBridgeAuthState(path);
  const state: BridgeAuthState = {
    version: 1,
    allowedExtensionOrigin: null,
    sessionSecret: randomBytes(32).toString('base64url'),
    sessionId: randomBytes(16).toString('base64url'),
    rotatedAt: now,
    ...preservedDevices(existing),
  };
  pinSession(state);
  writeBridgeAuthState(path, state);
  return state;
}

export function authenticateBridgeProtocols(
  protocolHeader: string | string[] | undefined,
  state: BridgeAuthState,
): boolean {
  const values = Array.isArray(protocolHeader) ? protocolHeader : [protocolHeader ?? ''];
  const protocols = values
    .flatMap((value) => value.split(','))
    .map((value) => value.trim())
    .filter(Boolean);
  const authCandidates = protocols.filter((value) => value.startsWith(FSB_AUTH_PROTOCOL_PREFIX));
  if (!protocols.includes(FSB_EXT_PROTOCOL) || authCandidates.length !== 1) return false;

  const expected = Buffer.from(formatPairingCode(state), 'utf8');
  const candidate = Buffer.from(authCandidates[0], 'utf8');
  return expected.length === candidate.length && timingSafeEqual(expected, candidate);
}

export function formatPairingCode(state: BridgeAuthState): string {
  return `${FSB_AUTH_PROTOCOL_PREFIX}${state.sessionSecret}`;
}
