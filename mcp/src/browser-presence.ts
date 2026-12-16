/**
 * When each Safari was last attached, kept on disk.
 *
 * Safari ends an idle extension's background worker within a minute of each
 * wake, so FSB in Safari is away more often than it is attached, and an
 * agent's first call often arrives while it is asleep. A hub remembers a
 * Safari that went quiet and tells its relays, but a hub that has only just
 * started has seen nothing. This file is what it has instead: for each Safari
 * the bridge has served, when it was last attached, and when a wait for it
 * last ran out.
 *
 * Written by whichever process runs the hub (and, for a wait that ran out, by
 * the process that waited); read by every server. It holds browser keys and
 * times only. Every method is synchronous and never throws: a record that
 * cannot be read or written only means a call fails at once, as it did before.
 */

import { mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { homedir } from 'node:os';
import { isAbsolute, join, resolve } from 'node:path';
import { BROWSER_KEY_PATTERN, isBrowserKind } from './browser-routing.js';
import type { BrowserKind } from './types.js';

const FILENAME = 'browsers-seen.json';
const DIRECTORY_MODE = 0o700;
const FILE_MODE = 0o600;
const FORMAT_VERSION = 1;
const MAX_ENTRIES = 16;
const MAX_FILE_BYTES = 64 * 1024;
// A Safari that keeps coming and going is written down at most this often.
const RECORD_THROTTLE_MS = 60_000;
// Read again at most this often: a call that might wait asks each time.
const READ_CACHE_MS = 1_000;

export interface BrowserSighting {
  key: string;
  kind: BrowserKind;
  // When the browser was last attached.
  lastSeenAt: number;
  // When a wait for it last ran out. Calls for it fail at once while this is
  // later than lastSeenAt.
  waitedOutAt?: number;
}

export interface BrowserPresenceOptions {
  // The folder the file lives in. Defaults to ~/.fsb/agent-runtime, read when
  // used, so HOME set by a test is honoured.
  rootPath?: string;
  now?: () => number;
}

function positiveTime(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0;
}

/** The sightings in a parsed file, checked entry by entry. Bad entries are dropped. */
export function parseSightings(value: unknown): BrowserSighting[] {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return [];
  const { v, browsers } = value as { v?: unknown; browsers?: unknown };
  if (v !== FORMAT_VERSION || !Array.isArray(browsers)) return [];
  const byKey = new Map<string, BrowserSighting>();
  for (const raw of browsers.slice(0, MAX_ENTRIES * 4)) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) continue;
    const { key, kind, lastSeenAt, waitedOutAt } = raw as Record<string, unknown>;
    if (typeof key !== 'string' || !BROWSER_KEY_PATTERN.test(key)) continue;
    if (!isBrowserKind(kind) || !positiveTime(lastSeenAt)) continue;
    const sighting: BrowserSighting = { key, kind, lastSeenAt };
    if (positiveTime(waitedOutAt)) sighting.waitedOutAt = waitedOutAt;
    const known = byKey.get(key);
    if (!known || known.lastSeenAt < sighting.lastSeenAt) byKey.set(key, sighting);
  }
  return [...byKey.values()]
    .sort((a, b) => a.lastSeenAt - b.lastSeenAt)
    .slice(-MAX_ENTRIES);
}

export class BrowserPresence {
  private readonly rootPath: string | undefined;
  private readonly now: () => number;
  private cache: { at: number; sightings: BrowserSighting[] } | null = null;

  constructor(options: BrowserPresenceOptions = {}) {
    this.rootPath = options.rootPath;
    this.now = options.now ?? Date.now;
  }

  /** Every Safari on record, oldest first. */
  read(): BrowserSighting[] {
    const now = this.now();
    if (!this.cache || now - this.cache.at >= READ_CACHE_MS || now < this.cache.at) {
      this.cache = { at: now, sightings: this._readFile() };
    }
    return this.cache.sightings.map((sighting) => ({ ...sighting }));
  }

  /** A browser was attached, or has just gone. */
  recordSeen(key: string, kind: BrowserKind): void {
    const now = this.now();
    this._update(key, (known) => {
      const waitedOut = known?.waitedOutAt !== undefined && known.waitedOutAt >= known.lastSeenAt;
      if (known && known.kind === kind && !waitedOut && now >= known.lastSeenAt
        && now - known.lastSeenAt < RECORD_THROTTLE_MS) return null;
      return { key, kind, lastSeenAt: now };
    });
  }

  /**
   * A wait for this browser ran out. `lastSeenAt` is when the waiting process
   * last knew it attached, for a browser this file has no line for yet.
   */
  recordWaitedOut(key: string, kind: BrowserKind, lastSeenAt: number): void {
    const now = this.now();
    this._update(key, (known) => {
      if (known) return { ...known, waitedOutAt: now };
      return positiveTime(lastSeenAt) && isBrowserKind(kind) ? { key, kind, lastSeenAt, waitedOutAt: now } : null;
    });
  }

  private _root(): string | null {
    const requested = this.rootPath ?? join(homedir(), '.fsb', 'agent-runtime');
    if (!isAbsolute(requested) || requested.includes('\0')) return null;
    return resolve(requested);
  }

  private _readFile(): BrowserSighting[] {
    try {
      const root = this._root();
      if (!root) return [];
      const raw = readFileSync(join(root, FILENAME), 'utf8');
      if (raw.length > MAX_FILE_BYTES) return [];
      return parseSightings(JSON.parse(raw));
    } catch {
      return [];
    }
  }

  /**
   * Change one browser's line. `change` returns the new line, or null to
   * leave the file as it is. Written to a fresh file that replaces the old one
   * in a single rename, so a reader never sees half of it.
   */
  private _update(key: string, change: (known: BrowserSighting | null) => BrowserSighting | null): void {
    let temporary: string | null = null;
    try {
      if (typeof key !== 'string' || !BROWSER_KEY_PATTERN.test(key)) return;
      const root = this._root();
      if (!root) return;
      const sightings = this._readFile();
      const index = sightings.findIndex((sighting) => sighting.key === key);
      const next = change(index >= 0 ? sightings[index] : null);
      if (!next) return;
      if (index >= 0) sightings.splice(index, 1);
      sightings.push(next);
      const kept = parseSightings({ v: FORMAT_VERSION, browsers: sightings });
      mkdirSync(root, { recursive: true, mode: DIRECTORY_MODE });
      const target = join(root, FILENAME);
      temporary = `${target}.${process.pid}.${randomBytes(4).toString('hex')}.tmp`;
      writeFileSync(temporary, `${JSON.stringify({ v: FORMAT_VERSION, browsers: kept })}\n`, {
        encoding: 'utf8',
        mode: FILE_MODE,
      });
      renameSync(temporary, target);
      temporary = null;
      this.cache = { at: this.now(), sightings: kept };
    } catch {
      // Best-effort. Without the record a call for a sleeping Safari fails at
      // once, as it did before there was one.
      if (temporary) {
        try {
          unlinkSync(temporary);
        } catch {
          // Already gone.
        }
      }
    }
  }
}

export const BROWSER_PRESENCE_FILENAME = FILENAME;
export const BROWSER_PRESENCE_RECORD_THROTTLE_MS = RECORD_THROTTLE_MS;
