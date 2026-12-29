import { spawn } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { CABLE_DIAL, CABLE_PORT, CABLE_REVERSE, LAN_PORT, pickLanAddress, resolveLanAddress } from './lan-address.js';
import { loadOrCreateLanIdentity } from './lan-identity.js';
import { LAN_PURPOSE, dialServedBy, issuePairingToken, renderTerminal, type PairingPayload } from './pair-qr.js';

/** Runs adb with these arguments. An aborted signal stops the run. */
export type AdbRunner = (args: string[], options?: { signal?: AbortSignal }) => Promise<string>;

export interface InstallPhoneInput {
  serial?: string;
  apk?: string;
  adb?: AdbRunner;
  now?: number;
  stdout?: (chunk: string) => void;
  stderr?: (chunk: string) => void;
  /**
   * Where to write a not-run record when no device is in state device. Only
   * a harness that wants that file passes it; without it nothing is written.
   */
  gapPath?: string;
  issue?: () => PairingPayload;
  render?: (payload: PairingPayload) => Promise<string>;
  nativeHost?: () => void;
  /** Print the cable code even for a physical phone. */
  usb?: boolean;
  /** This computer's private IPv4 address, when the wrong one would be picked. */
  host?: string | boolean;
  /** Finds this computer's address on the local network. Injected by tests. */
  lanAddress?: () => Promise<string | null> | string | null;
  /** Supplies the Wi-Fi certificate fingerprint. Injected by tests. */
  identity?: () => { fingerprint: string };
  /**
   * Reports whether something on this computer answers on a port: the Wi-Fi
   * listener's for a Wi-Fi code, the cable listener's for a cable code.
   * Injected by tests.
   */
  probe?: (port: number) => Promise<boolean>;
}

/** The app's own releases, the address its Updates page opens. */
const APP_RELEASES = 'https://github.com/fullselfbrowsing/FSB/releases?q=FSB+for+Android';

export function installPhoneHelp(): string {
  return [
    'fsb-mcp-server install --phone --apk <path> [--serial <id>] [--usb] [--host <ipv4>]',
    'Install the FSB for Android APK with adb on PATH, reverse tcp:7225 on the phone to tcp:7228 here, and print a 60-second QR.',
    `--apk is the app's APK file. This package does not carry the app: get it from ${APP_RELEASES}.`,
    'A connected phone gets a Wi-Fi code. An emulator, or --usb, gets the cable code.',
    '--host names this computer\'s private IPv4 address when the wrong one is picked.',
    'Open App info and tap Allow restricted settings. Restricted Settings still requires that tap.',
  ].join('\n');
}

export async function installPhone(input: InstallPhoneInput = {}): Promise<number> {
  const adb = input.adb ?? defaultAdb;
  const stdout = input.stdout ?? ((chunk: string) => { process.stdout.write(chunk); });
  const stderr = input.stderr ?? ((chunk: string) => { process.stderr.write(chunk); });
  // A --host that is not a private address is refused before anything is installed.
  if (input.host !== undefined && input.host !== false) {
    const named = await resolveLanAddress(input.host);
    if (!named.ok) {
      stderr('--host must be this computer\'s private IPv4 address on the Wi-Fi, for example 192.168.1.23.\n');
      return 2;
    }
  }
  // Asked before adb is, so a line without it does nothing to a phone.
  const { apk } = input;
  if (!apk) {
    stderr(`Pass --apk with the path of the FSB for Android APK. This package does not carry the app: get it from ${APP_RELEASES}. To pair a phone that already has the app, run pair --phone.\n`);
    return 2;
  }
  const listing = await adb(['devices']);
  const devices = parseDevices(listing);
  if (devices.length === 0) {
    if (input.gapPath) {
      await writeGap(input.gapPath, 'adb devices listed no emulator or device in state device');
      return 0;
    }
    // Nothing was installed, so this is said, and no file is written: a
    // default path would land in whatever directory sits above the package.
    stderr('adb devices lists no emulator or device in state device, so nothing was installed.\n');
    const waiting = parseUnauthorized(listing);
    if (waiting.length > 0) {
      stderr(`${waiting.join(', ')} ${waiting.length === 1 ? 'is' : 'are'} listed as unauthorized: unlock the phone, accept its Allow USB debugging dialog, and run this again.\n`);
    } else {
      stderr('Plug the phone in with USB debugging on. A phone adb lists as unauthorized needs its Allow USB debugging dialog accepted first.\n');
    }
    return 1;
  }
  if (!input.serial && devices.length > 1) {
    stderr(`More than one device. Pass --serial.\n${devices.join('\n')}\n`);
    return 2;
  }
  if (input.serial && !devices.includes(input.serial)) {
    stderr(`ADB device ${input.serial} is unavailable or unauthorized.\n`);
    return 2;
  }
  const serial = input.serial ?? devices[0];
  stdout(`Using serial ${serial}\n`);
  await adb(['-s', serial, 'install', '-r', apk]);
  // The phone's port 7225 to the cable listener on this computer, and never
  // to the hub port: fixed strings after the serial.
  await adb(['-s', serial, ...CABLE_REVERSE]);
  const now = input.now ?? Date.now();
  const cable = (): PairingPayload => issuePairingToken({ now, dial: CABLE_DIAL });
  let payload: PairingPayload;
  let wifiAddress: string | null = null;
  let note = '';
  if (input.issue) {
    payload = input.issue();
  } else if (input.usb === true || serial.startsWith('emulator-')) {
    // An emulator reaches the computer through adb reverse, not through the Wi-Fi.
    payload = cable();
  } else {
    const address = typeof input.host === 'string'
      ? input.host
      : await (input.lanAddress ?? pickLanAddress)();
    let fingerprint: string | null = null;
    if (address) {
      try {
        fingerprint = (input.identity ?? loadOrCreateLanIdentity)().fingerprint;
      } catch {
        fingerprint = null;
      }
    }
    if (address && fingerprint) {
      payload = issuePairingToken({
        now,
        dial: `wss://${address}:${LAN_PORT}`,
        purpose: LAN_PURPOSE,
        fp: fingerprint,
      });
      wifiAddress = address;
    } else {
      payload = cable();
      note = address
        ? 'The Wi-Fi identity file under ~/.fsb could not be read or created. This is the cable code.\n'
        : 'No private Wi-Fi address was found on this computer. This is the cable code; keep the phone plugged in.\n';
    }
  }
  const window = process.stdout.isTTY ? { rows: process.stdout.rows, columns: process.stdout.columns } : {};
  const qr = input.render ? await input.render(payload) : await renderTerminal(payload, window);
  const over = payload.purpose === LAN_PURPOSE ? ' over Wi-Fi' : '';
  stdout(`FSB device pairing${over}. This code expires in 60 seconds and works once. purpose ${payload.purpose}\n`);
  stdout(qr.endsWith('\n') ? qr : `${qr}\n`);
  if (note) stdout(note);
  if (wifiAddress) {
    stdout(`This computer: ${wifiAddress}, port ${LAN_PORT}.\n`);
    stdout('The phone must be on the same Wi-Fi network as this computer. The cable can be unplugged once the phone shows it is paired.\n');
    const listening = await (input.probe ?? defaultProbe)(LAN_PORT);
    if (!listening) {
      stdout(`Nothing is listening on port ${LAN_PORT} yet. A running FSB MCP server opens it when it sees this code. Start your agent if it is not running.\n`);
    }
  } else if (dialServedBy(payload.dial, 'cable')) {
    // The tunnel ends at the cable listener, which a running server opens
    // when it sees this code. Without one the phone's dial reaches nothing.
    const listening = await (input.probe ?? defaultProbe)(CABLE_PORT);
    if (!listening) {
      stdout(`Nothing is listening on port ${CABLE_PORT} yet. A running FSB MCP server opens its cable listener when it sees this code. Start your agent if it is not running.\n`);
    }
  }
  stdout('Open App info and tap Allow restricted settings. Restricted Settings still requires that tap.\n');
  return 0;
}

async function defaultProbe(port: number): Promise<boolean> {
  // A running server opens the listener when it sees the code, about a second after it is written.
  const { waitForListener } = await import('./lan-start.js');
  return waitForListener(port);
}

export function parseDevices(listing: string): string[] {
  return listing.split(/\r?\n/).flatMap((line) => {
    const match = line.match(/^(\S+)\s+device$/);
    return match ? [match[1]] : [];
  });
}

/** Serials adb lists as waiting for the phone's Allow USB debugging dialog. */
function parseUnauthorized(listing: string): string[] {
  return listing.split(/\r?\n/).flatMap((line) => {
    const match = line.match(/^(\S+)\s+unauthorized$/);
    return match ? [match[1]] : [];
  });
}

async function writeGap(gapPath: string, reason: string): Promise<void> {
  await mkdir(dirname(gapPath), { recursive: true });
  const text = [
    '# Device gap',
    '',
    reason,
    '',
    'The cross-app sequence is launcher, then a messaging app, then calendar.',
    'status: not-run',
    'The demo was not run.',
    '',
  ].join('\n');
  await writeFile(gapPath, text);
}

export function defaultAdb(args: string[], options: { signal?: AbortSignal } = {}): Promise<string> {
  return new Promise((resolvePromise, reject) => {
    // An aborted signal kills the child, so a run given up on cannot finish later.
    const child = spawn('adb', args, { stdio: ['ignore', 'pipe', 'pipe'], signal: options.signal });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (chunk) => { stdout += String(chunk); });
    child.stderr.on('data', (chunk) => { stderr += String(chunk); });
    child.on('error', reject);
    child.on('close', (code) => {
      if (code === 0) resolvePromise(stdout);
      else reject(new Error(stderr || `adb exited ${code}`));
    });
  });
}
