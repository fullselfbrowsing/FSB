import { createRequire } from 'node:module';
import { randomBytes } from 'node:crypto';
import { mintDeviceId, mintDeviceSecret } from './device-session.js';
import {
  readPairingTokens,
  updatePhoneAuthState,
  type DeviceRecord,
  type PairingTokenRecord,
} from './phone-auth.js';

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

/**
 * The ways a pairing code reaches this computer: the hub's own port, the
 * cable listener, and the Wi-Fi listener. A code is good for the way in it
 * was issued for and for no other.
 */
export type PairingTransport = 'hub' | 'cable' | 'wifi';

// A cable code tells the phone to dial its own loopback, where adb reverse
// answers. Nothing else is a cable code: not another host, and not a dial
// with anything after the port.
const CABLE_DIAL = /^ws:\/\/(?:127\.0\.0\.1|localhost):[0-9]{1,5}\/?$/;
const WIFI_DIAL_PREFIX = 'wss://';

/**
 * Whether a code with this dial may be spent on this way in. A cable code is
 * for the hub port and the cable listener, which are on loopback. A Wi-Fi code
 * is for the Wi-Fi listener, which is the only one behind TLS and a pinned
 * certificate. A way in this function does not know serves no code.
 */
export function dialServedBy(dial: string, transport: PairingTransport): boolean {
  if (typeof dial !== 'string') return false;
  if (transport === 'wifi') return dial.startsWith(WIFI_DIAL_PREFIX);
  if (transport === 'hub' || transport === 'cable') return CABLE_DIAL.test(dial);
  return false;
}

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

/**
 * Stores the code list in the phone pairing file, and one more binding when a
 * phone has just paired, in the same write. Every other field of the file is
 * kept. The browser pairing session is in another file and is not touched.
 */
function persist(tokens: PairingTokenRecord[], paired?: DeviceRecord): void {
  updatePhoneAuthState((state) => ({
    ...state,
    pairingTokens: tokens,
    ...(paired ? { devices: [...state.devices, paired] } : {}),
  }));
}

/** The codes the phone pairing file holds. A code whose file is lost is gone. */
function loadTokens(): PairingTokenRecord[] {
  return readPairingTokens();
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
  persist(tokens);
  return payload;
}

export function consumePairingToken(input: {
  token: string;
  now: number;
  /**
   * The way in the code was presented on. A code issued for another way in is
   * refused and left unspent, so the phone it was issued for can still use
   * it. There is no default: a caller that does not say is refused.
   */
  transport: PairingTransport;
}): ConsumeResult {
  const tokens = loadTokens();
  const index = tokens.findIndex((entry) => entry.token === input.token);
  if (index === -1) return { ok: false };
  const entry = tokens[index];
  if (!dialServedBy(entry.dial, input.transport)) return { ok: false };
  tokens.splice(index, 1);
  if (input.now > entry.exp) {
    persist(tokens);
    announceConsumed(entry.token);
    return { ok: false };
  }
  const deviceId = mintDeviceId();
  const secret = mintDeviceSecret();
  const expiresAt = input.now + SIXTY_DAYS_MS;
  // The code leaves the list and the binding joins it in one write.
  persist(tokens, { deviceId, secret, expiresAt });
  announceConsumed(entry.token);
  return { ok: true, deviceId, secret, expiresAt };
}

/**
 * Cancels a code that was issued and not used. Its record leaves the stored
 * list, so consumePairingToken refuses it from then on. A code that is not
 * stored is left alone and nothing is written.
 */
export function voidPairingToken(token: string): void {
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
