import './bridge-test-home.js';
import { existsSync, readFileSync } from 'node:fs';
import {
  getBridgeAuthPath,
  readBridgeAuthState,
  rotateBridgeSessionSecret,
  saveBridgeAuthState,
  type DeviceRecord,
  type PairingTokenRecord,
} from '../src/bridge-auth.js';

// The one place the tests seed and read phone state: the phones that are
// paired, the pairing codes that are waiting, and the agent cap. A test says
// what it wants stored and asks what is stored, and does not say where. The
// browser pairing session is not phone state: a test that needs one still
// makes it with the bridge-auth functions.

export type { DeviceRecord, PairingTokenRecord };

/** The file that holds phone state. */
export function phoneFilePath(): string {
  return getBridgeAuthPath();
}

/**
 * Stores exactly these bindings and exactly these pairing codes, none by
 * default. The agent cap is kept as it is stored.
 */
export function seedPhoneState(
  devices: DeviceRecord[] = [],
  options: { pairingTokens?: PairingTokenRecord[] } = {},
): void {
  const state = readBridgeAuthState() ?? rotateBridgeSessionSecret();
  saveBridgeAuthState({ ...state, devices, pairingTokens: options.pairingTokens ?? [] });
}

/** The phone bindings that are stored. */
export function storedDevices(): DeviceRecord[] {
  return readBridgeAuthState()?.devices ?? [];
}

/** The pairing codes that are stored. */
export function storedCodes(): PairingTokenRecord[] {
  return readBridgeAuthState()?.pairingTokens ?? [];
}

/** Rewrites the stored bindings, as a removed pairing or a passed expiry leaves them. Codes and the cap are kept. */
export function rewriteDevices(change: (devices: DeviceRecord[]) => DeviceRecord[]): void {
  const state = readBridgeAuthState();
  if (!state) throw new Error('There is no stored phone state to rewrite');
  saveBridgeAuthState({ ...state, devices: change(state.devices ?? []) });
}

/** The parsed text of the file that holds phone state, or null when there is no such file. */
export function phoneFile(): Record<string, unknown> | null {
  const path = phoneFilePath();
  if (!existsSync(path)) return null;
  return JSON.parse(readFileSync(path, 'utf8')) as Record<string, unknown>;
}
