// What this computer is called on a local network: `<label>.local`, the name
// its operating system answers to there by itself (multicast DNS).
//
// A phone paired over Wi-Fi saves the computer's address. On another network,
// or after the router hands out another address, that address is wrong. So
// the phone asks for this name once it has signed in (LAN_NAME_FRAME), and
// when its saved address stops answering it asks the network where that name
// is. Whatever answers is only a place to dial: the phone still accepts
// nothing but the certificate its pairing code named.
//
// The server sends nothing to the network for this and opens nothing. The
// operating system answers the phone's question.

import { execFile } from 'node:child_process';
import { hostname, platform } from 'node:os';

/** The frame a phone asks with, and the one it is answered with. */
export const LAN_NAME_FRAME = 'device:lan-name';

/** How long one reading of the name is good for. A phone asks once each time it signs in. */
const KEEP_MS = 30_000;

/** How long macOS may take to say its name. */
const ASK_TIMEOUT_MS = 1_000;

// One DNS label: letters, digits and hyphens, no hyphen at either end.
const LABEL = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?$/;

/**
 * `<label>.local` for the first label of what the system calls this computer,
 * or null when that is not one plain label. Nothing else is ever sent to a
 * phone as the name: no domain a network handed out, no text with a space.
 */
export function lanNameOf(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const label = raw.trim().split('.')[0];
  return LABEL.test(label) ? `${label}.local` : null;
}

export interface LanNameSources {
  platform?: () => string;
  /** macOS only: the name Bonjour answers to, or null. */
  bonjourName?: () => Promise<string | null>;
  hostname?: () => string;
}

/**
 * macOS keeps the name it answers to apart from its hostname, which a network
 * can replace with a name of its own. A fixed path and fixed arguments.
 */
function systemBonjourName(): Promise<string | null> {
  return new Promise((resolve) => {
    try {
      execFile(
        '/usr/sbin/scutil',
        ['--get', 'LocalHostName'],
        { timeout: ASK_TIMEOUT_MS, windowsHide: true },
        (error, stdout) => resolve(error ? null : String(stdout)),
      );
    } catch {
      resolve(null);
    }
  });
}

/** The name, read now. Null when the system has none this build can use. Never throws. */
export async function readLanName(sources: LanNameSources = {}): Promise<string | null> {
  let on = '';
  try {
    on = (sources.platform ?? platform)();
  } catch {
    on = '';
  }
  if (on === 'darwin') {
    let said: string | null = null;
    try {
      said = await (sources.bonjourName ?? systemBonjourName)();
    } catch {
      said = null;
    }
    const name = lanNameOf(said);
    if (name) return name;
  }
  try {
    return lanNameOf((sources.hostname ?? hostname)());
  } catch {
    return null;
  }
}

let kept: { at: number; name: Promise<string | null> } | null = null;

/**
 * The name as the bridge reads it: one reading serves every phone that asks
 * within KEEP_MS, so a phone that asks over and over starts no process each
 * time.
 */
export function lanName(now: number = Date.now()): Promise<string | null> {
  if (kept && now >= kept.at && now - kept.at < KEEP_MS) return kept.name;
  const name = readLanName();
  kept = { at: now, name };
  return name;
}
