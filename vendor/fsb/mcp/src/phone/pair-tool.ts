import { randomBytes } from 'node:crypto';
import { chmodSync, lstatSync, mkdirSync, readdirSync, unlinkSync, writeFileSync, type Stats } from 'node:fs';
import { createRequire } from 'node:module';
import { homedir } from 'node:os';
import { join } from 'node:path';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import type { WebSocketBridge } from '../bridge.js';
import { defaultAdb, type AdbRunner } from './install-phone.js';
import { CABLE_DIAL, CABLE_PORT, CABLE_REVERSE, LAN_PORT, pickLanAddress } from './lan-address.js';
import { loadOrCreateLanIdentity } from './lan-identity.js';
import { phoneCableFor, phoneLanFor, waitForListener, type PhoneLanClaim, type PhoneLanController } from './lan-start.js';
import {
  LAN_PURPOSE,
  USB_PURPOSE,
  issuePairingToken,
  onPairingTokenConsumed,
  pairingQrText,
  voidPairingToken,
  type PairingPayload,
} from './pair-qr.js';

const require = createRequire(import.meta.url);
const QRCode = require('qrcode') as {
  toBuffer: (text: string, options: { type: 'png'; scale?: number; margin?: number }) => Promise<Buffer>;
  toString: (text: string, options: { type: 'utf8'; errorCorrectionLevel: 'M' }) => Promise<string>;
};

/**
 * How the pairing image is drawn. A Wi-Fi code is a version 10 QR, 57 modules
 * wide. At qrcode's default of 4 pixels a module the image is 260 pixels, too
 * small for a phone to read off a computer screen from a distance its camera
 * can focus at. Ten pixels a module makes it 650.
 */
export const PAIRING_IMAGE_OPTIONS = { type: 'png', scale: 10, margin: 4 } as const;

const PAIRING_DIRECTORY_MODE = 0o700;
const PAIRING_IMAGE_MODE = 0o600;
/** The names saveImage gives, and no other: a file this tool did not write is never swept. */
const PAIRING_IMAGE_NAME = /^pair-[0-9a-f]{16}\.png$/;
/** An image this old belongs to a code that ran out long ago, in a process that did not clean up. */
const STALE_IMAGE_MS = 2 * 60_000;
/** The image goes this long after its code stops working. */
const EXPIRY_GRACE_MS = 1_000;
const LISTENER_WAIT_MS = 2_000;
const ADB_LIMIT_MS = 15_000;
const ADB_MESSAGE_LIMIT = 200;

/** What the phone dials over the cable, as the result reports it: its own loopback. */
const CABLE_ADDRESS = CABLE_DIAL.slice('ws://'.length);

export type PairPhoneMode = 'wifi' | 'usb';

export type PairPhoneResult = {
  content: Array<
    | { type: 'image'; data: string; mimeType: 'image/png' }
    | { type: 'text'; text: string }
  >;
  isError?: boolean;
};

export interface PairPhoneDeps {
  bridge: WebSocketBridge;
  /** Runs adb. Defaults to the adb on PATH, with no shell. */
  adb?: AdbRunner;
  /** This computer's address on the local network, or null when it has none. */
  pickAddress?: () => Promise<string | null>;
  now?: () => number;
  /** The Wi-Fi listener's controller. Defaults to the one the bridge's server started. */
  lan?: PhoneLanController;
  /** The cable listener's controller. Defaults to the one the bridge's server started. */
  cable?: PhoneLanController;
  /** Whether something on this computer answers on the port. Defaults to a wait of up to two seconds. */
  probe?: (port: number) => Promise<boolean>;
  /** Runs a function after a delay and returns what cancels it. Defaults to a timer that does not keep the process alive. */
  schedule?: (run: () => void, delayMs: number) => () => void;
  /** How long adb may take before the call gives up. */
  adbTimeoutMs?: number;
}

interface LiveCode {
  token: string;
  path: string;
  cancel: () => void;
}

// One code issued from chat is live at a time, in this process.
let live: LiveCode | null = null;
let watching = false;
let turn: Promise<unknown> = Promise.resolve();

function refusal(text: string): PairPhoneResult {
  return { isError: true, content: [{ type: 'text', text }] };
}

function removeImage(path: string): void {
  try {
    unlinkSync(path);
  } catch {
    // Already gone.
  }
}

function scheduleUnref(run: () => void, delayMs: number): () => void {
  const timer = setTimeout(run, delayMs);
  timer.unref();
  return () => clearTimeout(timer);
}

/** The image of a code that has been used or has run out is of no use to anyone. */
function forgetLive(token: string): void {
  if (!live || live.token !== token) return;
  const ended = live;
  live = null;
  ended.cancel();
  removeImage(ended.path);
}

function watchForUse(): void {
  if (watching) return;
  watching = true;
  // A code used through this process is reported here at once. One used
  // through another process is not, and its image goes when its timer fires.
  onPairingTokenConsumed(forgetLive);
  process.on('exit', () => {
    if (live) removeImage(live.path);
  });
}

/** Cancels the code the last call issued, if it is still waiting, and removes its image. */
function retireLiveCode(): void {
  const previous = live;
  if (!previous) return;
  previous.cancel();
  removeImage(previous.path);
  // Throws when the stored state cannot be written. The code is then still
  // remembered here, and the next call tries again.
  voidPairingToken(previous.token);
  live = null;
}

function pairingDirectory(): string {
  return join(homedir(), '.fsb', 'pairing');
}

/**
 * What is at the image directory's path, looked at without following a link
 * and without creating anything: nothing yet, a directory of its own, or
 * something this tool must not use, such as a link to another directory or a
 * file.
 */
function directoryAt(directory: string): 'absent' | 'directory' | 'refused' {
  let entry: Stats;
  try {
    entry = lstatSync(directory);
  } catch (error: unknown) {
    return (error as NodeJS.ErrnoException | null)?.code === 'ENOENT' ? 'absent' : 'refused';
  }
  return !entry.isSymbolicLink() && entry.isDirectory() ? 'directory' : 'refused';
}

/** Images are compared with the file system's own clock, which is the one that stamped them. */
function sweepStaleImages(directory: string): void {
  let names: string[];
  try {
    names = readdirSync(directory);
  } catch {
    return;
  }
  const cutoff = Date.now() - STALE_IMAGE_MS;
  for (const name of names) {
    if (!PAIRING_IMAGE_NAME.test(name)) continue;
    const path = join(directory, name);
    try {
      const entry = lstatSync(path);
      if (entry.isFile() && entry.mtimeMs < cutoff) unlinkSync(path);
    } catch {
      // Gone already.
    }
  }
}

function prepareDirectory(): string {
  const directory = pairingDirectory();
  mkdirSync(directory, { recursive: true, mode: PAIRING_DIRECTORY_MODE });
  const entry = lstatSync(directory);
  if (entry.isSymbolicLink() || !entry.isDirectory()) throw new Error('Pairing image directory is unavailable');
  chmodSync(directory, PAIRING_DIRECTORY_MODE);
  return directory;
}

/** Saves the image where only its owner can read it, under a name that says nothing about the code. */
function saveImage(directory: string, png: Buffer): string {
  const path = join(directory, `pair-${randomBytes(8).toString('hex')}.png`);
  writeFileSync(path, png, { flag: 'wx', mode: PAIRING_IMAGE_MODE });
  try {
    chmodSync(path, PAIRING_IMAGE_MODE);
  } catch (error) {
    // An image whose mode could not be set is not left for the sweep to find.
    try {
      unlinkSync(path);
    } catch {
      // The sweep removes it within two minutes.
    }
    throw error;
  }
  return path;
}

/** One line of printable text, cut to a length. */
function oneLine(text: string, limit: number): string {
  let line = '';
  for (const character of text) {
    const code = character.codePointAt(0) ?? 0;
    line += code < 0x20 || (code >= 0x7f && code <= 0x9f) ? ' ' : character;
  }
  return line.replace(/ +/g, ' ').trim().slice(0, limit);
}

/**
 * Gives the work a time limit. When it passes, the work is told to stop
 * through its signal, so an adb that answers late cannot set up a tunnel
 * after the call has said it could not.
 */
function withLimit<T>(run: (signal: AbortSignal) => Promise<T>, limitMs: number): Promise<T> {
  const stop = new AbortController();
  const work = run(stop.signal);
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      stop.abort();
      reject(new Error(`adb did not answer within ${Math.round(limitMs / 1000)} seconds`));
    }, limitMs);
    work.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error: unknown) => {
        clearTimeout(timer);
        reject(error);
      },
    );
  });
}

type Route =
  | { ok: true; mode: PairPhoneMode; address: string; dial: string; purpose: typeof LAN_PURPOSE | typeof USB_PURPOSE; fp?: string }
  | { ok: false; text: string };

const USB_INSTEAD = 'Call pair_phone with mode "usb" and the phone plugged in.';

/** Whether something on this computer answers on the port, waiting up to two seconds for a listener that is opening. */
function listenerAnswers(port: number, deps: PairPhoneDeps): Promise<boolean> {
  const probe = deps.probe ?? ((target: number) => waitForListener(target, { timeoutMs: LISTENER_WAIT_MS }));
  return probe(port);
}

// A listener a call asks for is claimed, not just opened: it stays open while
// the call works and is given back when the call ends, whatever the outcome.
// Given back, it stays open only if something needs it then, such as the
// code the call issued. A call that opened it and then refused closes it
// again.

async function wifiRoute(address: string, deps: PairPhoneDeps, claims: PhoneLanClaim[]): Promise<Route> {
  const lan = deps.lan ?? phoneLanFor(deps.bridge);
  const claim = lan.claim();
  if (!claim) {
    return {
      ok: false,
      text: lan.off === 'not-started'
        ? `This server set up no Wi-Fi listener, and a tool call does not open one. No code was issued. ${USB_INSTEAD}`
        : `The Wi-Fi listener is turned off, because this server was started with --no-lan. ${USB_INSTEAD}`,
    };
  }
  claims.push(claim);
  await claim.handle.settled.catch(() => {});
  // A listener another FSB server on this computer holds serves the code too.
  if (!(await listenerAnswers(LAN_PORT, deps))) {
    return {
      ok: false,
      text: `Nothing is listening on port ${LAN_PORT} on this computer, so a phone on the Wi-Fi could not reach it. No code was issued. ${USB_INSTEAD}`,
    };
  }
  let fingerprint: string;
  try {
    fingerprint = loadOrCreateLanIdentity().fingerprint;
  } catch {
    return {
      ok: false,
      text: `The Wi-Fi identity file under ~/.fsb could not be read or created. No code was issued. ${USB_INSTEAD}`,
    };
  }
  return {
    ok: true,
    mode: 'wifi',
    address: `${address}:${LAN_PORT}`,
    dial: `wss://${address}:${LAN_PORT}`,
    purpose: LAN_PURPOSE,
    fp: fingerprint,
  };
}

async function usbRoute(deps: PairPhoneDeps, claims: PhoneLanClaim[]): Promise<Route> {
  // The cable's tunnel ends at the cable listener, which takes a phone and
  // nothing else, and not at the hub port. It is asked for before the tunnel
  // is set up, so the tunnel never points at a port this server did not try
  // to open.
  const claim = (deps.cable ?? phoneCableFor(deps.bridge)).claim();
  if (!claim) {
    return {
      ok: false,
      text: 'This server set up no cable listener, and a tool call does not open one. No code was issued.',
    };
  }
  claims.push(claim);
  await claim.handle.settled.catch(() => {});
  const adb = deps.adb ?? defaultAdb;
  try {
    // Three fixed strings: the phone's port 7225 to the cable listener.
    // Nothing the caller sent reaches adb.
    await withLimit((signal) => adb([...CABLE_REVERSE], { signal }), deps.adbTimeoutMs ?? ADB_LIMIT_MS);
  } catch (error: unknown) {
    const said = oneLine(error instanceof Error ? error.message : String(error), ADB_MESSAGE_LIMIT);
    return {
      ok: false,
      text: `The cable link could not be set up, so no code was issued. adb said: ${said || 'nothing'}. Plug the phone in with USB debugging on and call pair_phone again.`,
    };
  }
  // The tunnel ends at this computer's cable port. A code is issued only when
  // something answers there: this server's cable listener, or one another FSB
  // server on this computer holds, which serves the code too. Otherwise the
  // phone's dial would reach nothing and the pairing would fail on the phone
  // with no word from here.
  if (!(await listenerAnswers(CABLE_PORT, deps))) {
    return {
      ok: false,
      text: `Nothing is listening on port ${CABLE_PORT} on this computer, so a phone on the cable could not reach it. No code was issued.`,
    };
  }
  return { ok: true, mode: 'usb', address: CABLE_ADDRESS, dial: CABLE_DIAL, purpose: USB_PURPOSE };
}

async function pairPhoneOnce(args: { mode?: PairPhoneMode }, deps: PairPhoneDeps): Promise<PairPhoneResult> {
  watchForUse();
  try {
    retireLiveCode();
  } catch {
    return refusal('The pairing state under ~/.fsb could not be written, so the previous code could not be cancelled. No new code was issued.');
  }
  // The directory is looked at before anything in it is touched. Through a
  // link the sweep would remove files in whatever directory the link names.
  const found = directoryAt(pairingDirectory());
  if (found === 'refused') return refusal('The pairing image could not be saved under ~/.fsb/pairing. No code was issued.');
  if (found === 'directory') sweepStaleImages(pairingDirectory());

  const claims: PhoneLanClaim[] = [];
  try {
    return await issueCode(args, deps, claims);
  } finally {
    for (const claim of claims) await claim.release().catch(() => {});
  }
}

async function issueCode(
  args: { mode?: PairPhoneMode },
  deps: PairPhoneDeps,
  claims: PhoneLanClaim[],
): Promise<PairPhoneResult> {
  const now = deps.now ?? Date.now;
  let route: Route;
  if (args.mode === 'usb') {
    route = await usbRoute(deps, claims);
  } else {
    let address: string | null;
    try {
      address = await (deps.pickAddress ?? pickLanAddress)();
    } catch {
      address = null;
    }
    if (address) {
      route = await wifiRoute(address, deps, claims);
    } else if (args.mode === 'wifi') {
      route = { ok: false, text: `No Wi-Fi or local network address was found on this computer. No code was issued. ${USB_INSTEAD}` };
    } else {
      route = await usbRoute(deps, claims);
    }
  }
  if (!route.ok) return refusal(route.text);

  let directory: string;
  try {
    directory = prepareDirectory();
  } catch {
    return refusal('The pairing image could not be saved under ~/.fsb/pairing. No code was issued.');
  }

  let payload: PairingPayload;
  try {
    payload = issuePairingToken({ now: now(), dial: route.dial, purpose: route.purpose, fp: route.fp });
  } catch {
    return refusal('The pairing code could not be stored under ~/.fsb. No code was issued.');
  }

  let png: Buffer;
  let text: string;
  let path: string;
  try {
    // A copy: qrcode writes a color field into the options it is given.
    png = await QRCode.toBuffer(pairingQrText(payload), { ...PAIRING_IMAGE_OPTIONS });
    // The text code is for a client that shows no image, so it is plain block
    // characters: the terminal rendering paints with colour codes, which a chat
    // window prints as bracket runs or strips, and neither can be scanned.
    // pair --phone in a terminal keeps the terminal rendering.
    text = await QRCode.toString(pairingQrText(payload), { type: 'utf8', errorCorrectionLevel: 'M' });
    path = saveImage(directory, png);
  } catch {
    let cancelled = true;
    try {
      voidPairingToken(payload.token);
    } catch {
      cancelled = false;
    }
    return refusal(cancelled
      ? 'The pairing image could not be made or saved under ~/.fsb/pairing. The code was cancelled.'
      : 'The pairing image could not be made or saved under ~/.fsb/pairing. The code could not be cancelled, and runs out within a minute.');
  }

  const token = payload.token;
  const schedule = deps.schedule ?? scheduleUnref;
  live = { token, path, cancel: () => {} };
  live.cancel = schedule(() => forgetLive(token), payload.exp + EXPIRY_GRACE_MS - now());

  return {
    content: [
      { type: 'image', data: png.toString('base64'), mimeType: 'image/png' },
      { type: 'text', text: JSON.stringify({ expiresAt: payload.exp, mode: route.mode, address: route.address, path }) },
      { type: 'text', text },
    ],
  };
}

/**
 * Issues a pairing code for the FSB Android app and shows it three ways: an
 * image, the same image saved on this computer, and a text code.
 *
 * Calls take turns, so two that arrive together cannot both leave a code live.
 * No device record is read here, and nothing a phone holds is returned.
 */
export function pairPhone(args: { mode?: PairPhoneMode }, deps: PairPhoneDeps): Promise<PairPhoneResult> {
  const result = turn.then(() => pairPhoneOnce(args, deps));
  turn = result.catch(() => {});
  return result;
}

export const PAIR_PHONE_DESCRIPTION = 'Show a pairing QR code for the FSB Android app. '
  + 'The owner scans it in the app to pair the phone with this computer; after that the phone is listed by list_browsers with kind `android`. '
  + 'The code works once and lasts 60 seconds, and the phone still asks its owner to allow pairing. '
  + '`mode` is `wifi` (the phone is on the same Wi-Fi as this computer) or `usb` (the phone is plugged in with USB debugging on). '
  + 'Left out, it is Wi-Fi when this computer has a local network address and USB otherwise. '
  + 'Returns the code as an image, a JSON block with `expiresAt`, `mode`, `address`, and the `path` of the saved image, and the code as text. '
  + 'It needs no browser and no phone to be connected. A new call cancels the code before it.';

/**
 * Registers pair_phone with its own annotations. Upstream's annotation wrapper
 * gives a tool it has no entry for the destructive defaults, so the update
 * after the registration is what a client is shown whether or not that
 * wrapper is on the server.
 */
export function registerPairPhoneTool(
  server: McpServer,
  bridge: WebSocketBridge,
  seams: Omit<PairPhoneDeps, 'bridge'> = {},
): void {
  const handle = server.tool(
    'pair_phone',
    PAIR_PHONE_DESCRIPTION,
    { mode: z.enum(['wifi', 'usb']).optional() },
    // Open world: it can open a listener on the local network, changes adb
    // state, and issues a credential an outside device redeems.
    { title: 'Pair phone', readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true },
    async ({ mode }) => pairPhone({ mode }, { ...seams, bridge }),
  );
  handle.update({
    title: 'Pair phone',
    annotations: {
      title: 'Pair phone',
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: false,
      openWorldHint: true,
    },
  });
}
