import { createRequire } from 'node:module';
import { randomBytes } from 'node:crypto';
import {
  type BridgeAuthState,
  type DeviceRecord,
  type PairingTokenRecord,
  forgetLocalToken,
  readBridgeAuthState,
  rememberLocalDevice,
  rememberLocalToken,
  rotateBridgeSessionSecret,
  saveBridgeAuthState,
} from '../bridge-auth.js';
import { mintDeviceId, mintDeviceSecret } from './device-session.js';

const require = createRequire(import.meta.url);
const QRCode = require('qrcode') as {
  toString: (text: string, options: { type: 'terminal'; small?: boolean }) => Promise<string>;
};

const SIXTY_DAYS_MS = 60 * 24 * 60 * 60 * 1000;
const TOKEN_TTL_MS = 60_000;

export const USB_PURPOSE = 'fsb-device-pair';
export const LAN_PURPOSE = 'fsb-device-lan';

export type PairingPurpose = typeof USB_PURPOSE | typeof LAN_PURPOSE;

export interface PairingPayload {
  v: 1;
  purpose: PairingPurpose;
  token: string;
  exp: number;
  dial: string;
  /** Wi-Fi pairing only: base64url SHA-256 of the listener's certificate. */
  fp?: string;
}

export type ConsumeResult =
  | { ok: true; deviceId: string; secret: string; expiresAt: number }
  | { ok: false };

let memoryTokens: PairingTokenRecord[] = [];
const consumedListeners = new Set<(token: string) => void>();

/**
 * Calls the listener each time consumePairingToken spends a code in this
 * process: the code is out of the stored list, whether it paired a phone or
 * had already run out. A code spent by another process is not reported here.
 * Returns the function that stops the calls.
 */
export function onPairingTokenConsumed(listener: (token: string) => void): () => void {
  consumedListeners.add(listener);
  return () => {
    consumedListeners.delete(listener);
  };
}

function announceConsumed(token: string): void {
  for (const listener of [...consumedListeners]) {
    try {
      listener(token);
    } catch {
      // A listener cannot change the outcome of a pairing.
    }
  }
}

function currentState(): BridgeAuthState {
  return readBridgeAuthState() ?? rotateBridgeSessionSecret();
}

function persist(tokens: PairingTokenRecord[], devices?: DeviceRecord[]): BridgeAuthState {
  memoryTokens = tokens;
  const existing = currentState();
  const next: BridgeAuthState = {
    ...existing,
    pairingTokens: tokens,
    ...(devices ? { devices } : {}),
  };
  saveBridgeAuthState(next);
  return next;
}

function loadTokens(): PairingTokenRecord[] {
  const stored = readBridgeAuthState()?.pairingTokens;
  if (!stored || stored.length === 0) {
    return memoryTokens.map((entry) => ({ ...entry }));
  }
  memoryTokens = stored;
  return stored.map((entry) => ({ ...entry }));
}

export function issuePairingToken(input: {
  now: number;
  dial: string;
  purpose?: PairingPurpose;
  fp?: string;
}): PairingPayload {
  const token = randomBytes(32).toString('base64url');
  const payload: PairingPayload = {
    v: 1,
    purpose: input.purpose ?? USB_PURPOSE,
    token,
    exp: input.now + TOKEN_TTL_MS,
    dial: input.dial,
    ...(input.fp ? { fp: input.fp } : {}),
  };
  const tokens = loadTokens();
  // The stored record keeps exactly token, exp, and dial. The purpose and the
  // fingerprint travel in the QR only.
  const record = { token, exp: payload.exp, dial: payload.dial };
  tokens.push(record);
  rememberLocalToken(record);
  persist(tokens);
  return payload;
}

export function consumePairingToken(input: {
  token: string;
  now: number;
  /** Refuses a token whose dial this transport does not serve. The token is left unspent. */
  acceptDial?: (dial: string) => boolean;
}): ConsumeResult {
  const tokens = loadTokens();
  const index = tokens.findIndex((entry) => entry.token === input.token);
  if (index === -1) return { ok: false };
  const entry = tokens[index];
  if (input.acceptDial && !input.acceptDial(entry.dial)) return { ok: false };
  tokens.splice(index, 1);
  forgetLocalToken(entry.token);
  if (input.now > entry.exp) {
    persist(tokens);
    announceConsumed(entry.token);
    return { ok: false };
  }
  const deviceId = mintDeviceId();
  const secret = mintDeviceSecret();
  const expiresAt = input.now + SIXTY_DAYS_MS;
  const existing = currentState();
  const binding = { deviceId, secret, expiresAt };
  rememberLocalDevice(binding);
  const devices = [...(existing.devices ?? []), binding];
  persist(tokens, devices);
  announceConsumed(entry.token);
  return { ok: true, deviceId, secret, expiresAt };
}

/**
 * Cancels a code that was issued and not used. Its record leaves the stored
 * list and this process's own lists, so consumePairingToken refuses it from
 * then on. A code that is not stored is left alone and nothing is written.
 */
export function voidPairingToken(token: string): void {
  forgetLocalToken(token);
  memoryTokens = memoryTokens.filter((entry) => entry.token !== token);
  const tokens = loadTokens();
  const index = tokens.findIndex((entry) => entry.token === token);
  if (index === -1) return;
  tokens.splice(index, 1);
  persist(tokens);
}

/** The text a pairing QR carries. The terminal code and the image encode this same string. */
export function pairingQrText(payload: PairingPayload): string {
  return JSON.stringify(payload);
}

/** Lines of text the pairing commands print around the code. */
const TEXT_LINES = 6;

/**
 * Renders the pairing QR for a terminal. A code larger than the window cannot
 * be scanned, so when the caller passes the window size and the full-size
 * code does not fit, the half-height rendering is used instead.
 */
export async function renderTerminal(
  payload: PairingPayload,
  options: { rows?: number; columns?: number } = {},
): Promise<string> {
  const text = pairingQrText(payload);
  const full = await QRCode.toString(text, { type: 'terminal' });
  // Each module is one line tall and two columns wide.
  const height = full.replace(/\n+$/, '').split('\n').length;
  const width = height * 2;
  const tooTall = typeof options.rows === 'number' && options.rows > 0 && height + TEXT_LINES > options.rows;
  const tooWide = typeof options.columns === 'number' && options.columns > 0 && width > options.columns;
  if (tooTall || tooWide) {
    return QRCode.toString(text, { type: 'terminal', small: true });
  }
  return full;
}
