import './bridge-test-home.js';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { getBridgeAuthPath } from '../src/bridge-auth.js';
import {
  getPhoneAuthPath,
  readPhoneAuthState,
  updatePhoneAuthState,
  type DeviceRecord,
  type PairingTokenRecord,
} from '../src/phone/phone-auth.js';

// The one place the tests seed and read phone state: the phones that are
// paired, the pairing codes that are waiting, and the agent cap. A test says
// what it wants stored and asks what is stored, and does not say where. The
// browser pairing session is not phone state: a test that needs one still
// makes it with the bridge-auth functions, and nothing here makes or reads
// that file except the three names at the end, which exist to show that a
// phone operation left it alone.

export type { DeviceRecord, PairingTokenRecord };

/** The file that holds phone state. */
export function phoneFilePath(): string {
  return getPhoneAuthPath();
}

/**
 * Stores exactly these bindings and exactly these pairing codes, none by
 * default. The agent cap is kept as it is stored.
 */
export function seedPhoneState(
  devices: DeviceRecord[] = [],
  options: { pairingTokens?: PairingTokenRecord[] } = {},
): void {
  updatePhoneAuthState((state) => ({ ...state, devices, pairingTokens: options.pairingTokens ?? [] }));
}

/** The phone bindings that are stored. */
export function storedDevices(): DeviceRecord[] {
  return readPhoneAuthState().devices;
}

/** The pairing codes that are stored. */
export function storedCodes(): PairingTokenRecord[] {
  return readPhoneAuthState().pairingTokens;
}

/** Rewrites the stored bindings, as a removed pairing or a passed expiry leaves them. Codes and the cap are kept. */
export function rewriteDevices(change: (devices: DeviceRecord[]) => DeviceRecord[]): void {
  updatePhoneAuthState((state) => ({ ...state, devices: change(state.devices) }));
}

/** The parsed text of the file that holds phone state, or null when there is no such file. */
export function phoneFile(): Record<string, unknown> | null {
  const path = phoneFilePath();
  if (!existsSync(path)) return null;
  return JSON.parse(readFileSync(path, 'utf8')) as Record<string, unknown>;
}

/** The five keys of the browser pairing file, in the order bridge-auth.ts writes them. */
export const STOCK_KEYS = ['version', 'allowedExtensionOrigin', 'sessionSecret', 'sessionId', 'rotatedAt'] as const;

/** The browser pairing file as it is on disk now. The inode tells a file that was replaced from one that was left. */
export interface SharedFileSnapshot {
  exists: boolean;
  text: string | null;
  mtimeMs: number | null;
  ino: number | null;
}

export function sharedFileSnapshot(): SharedFileSnapshot {
  const path = getBridgeAuthPath();
  if (!existsSync(path)) return { exists: false, text: null, mtimeMs: null, ino: null };
  const facts = statSync(path);
  return { exists: true, text: readFileSync(path, 'utf8'), mtimeMs: facts.mtimeMs, ino: facts.ino };
}

/** The browser pairing file is what it was: still absent, or the same file with the same text, written at the same time. */
export function assertSharedFileUnchanged(before: SharedFileSnapshot): void {
  assert.deepEqual(sharedFileSnapshot(), before, 'the browser pairing file is not what it was');
}
