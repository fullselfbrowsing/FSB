import { constants as fsConstants } from 'node:fs';
import { lstat, open, readdir } from 'node:fs/promises';
import { homedir } from 'node:os';
import { posix, win32 } from 'node:path';
import {
  NATIVE_HOST_DEFAULT_EXTENSION_ID,
  NATIVE_HOST_EXTENSION_ID_PATTERN,
} from './native-host/constants.js';
import type { NativeHostPlatform } from './native-host/runtime-layout.js';
import { NATIVE_HOST_BROWSERS } from './native-host-install/browser.js';
import { resolveNativeHostBrowserUserDataRoot } from './native-host-install/platform.js';
import type { NativeHostBrowser } from './native-host-install/types.js';

/**
 * Which browser and profile an attached FSB install is in, read from the
 * browser's own files on this machine, so list_browsers can say "Brave,
 * Personal" and not only "chrome-082963c4".
 *
 * No extension API gives a profile's name. A Chromium browser keeps the names
 * it shows in its profile menu in `<user data>/Local State`
 * (`profile.info_cache`), and every FSB install keeps the install id it
 * reports to the hub in its own storage folder,
 * `<profile>/Local Extension Settings/<extension id>/`. The profile whose
 * folder holds that id is the install's profile.
 *
 * Read-only and best effort. Only the profile names, never the account fields
 * beside them, and FSB's own folders are read. Nothing is written or sent
 * anywhere, and a failure leaves the name out. FSB_PROFILE_NAMES=0 turns it
 * off. Chrome, Edge, Brave and Chromium are covered: the browsers whose
 * per-user folders the native host installer already knows.
 */

export interface BrowserProfilePlace {
  /** The browser as people call it: Chrome, Edge, Brave or Chromium. */
  browserName: string;
  /** The name the browser shows for the profile, or null when it shows none. */
  profileName: string | null;
  /** The profile's folder, which tells apart two profiles with the same name. */
  profileDirectory: string;
}

export interface OtherBrowserProfile extends BrowserProfilePlace {
  extensionId: string;
  state: 'different_build' | 'not_connected';
  reason: string;
}

/** What the finder needs from an attached browser's roster entry. */
export interface BrowserProfileRosterEntry {
  kind: string;
  extensionId: string | null;
  installInstanceId: string | null;
}

export interface BrowserProfileFiles {
  /** Entry names of a real directory, or null when it is absent or not a directory. */
  listDirectory(pathname: string): Promise<readonly string[] | null>;
  /** True only for a real directory, never for a link to one. */
  isDirectory(pathname: string): Promise<boolean>;
  /** Size and modification time of a regular file, or null for anything else. */
  statFile(pathname: string): Promise<{ size: number; mtimeMs: number } | null>;
  /** The bytes of a regular file, refusing a link and reading at most maxBytes. */
  readFile(pathname: string, maxBytes: number): Promise<Buffer>;
}

export interface BrowserProfileFinderOptions {
  platform: string;
  homeDirectory: string;
  localAppData?: string;
  environment?: Readonly<Record<string, string | undefined>>;
  files?: BrowserProfileFiles;
  now?: () => number;
}

export interface BrowserProfileFinder {
  placeOf(
    extensionId: string | null | undefined,
    installId: string | null | undefined,
  ): Promise<BrowserProfilePlace | null>;
  otherProfiles(roster: readonly BrowserProfileRosterEntry[]): Promise<OtherBrowserProfile[]>;
}

const BROWSER_NAMES: Readonly<Record<NativeHostBrowser, string>> = Object.freeze({
  chrome: 'Chrome',
  edge: 'Edge',
  brave: 'Brave',
  chromium: 'Chromium',
});

// Local State holds more than the profile list, the variations seed among it.
// A few hundred KB is usual.
const MAX_LOCAL_STATE_BYTES = 4 * 1024 * 1024;
const MAX_PROFILE_ENTRIES = 256;
const MAX_PROFILE_NAME_LENGTH = 100;
const MAX_STORAGE_FILE_BYTES = 64 * 1024 * 1024;
const MAX_STORAGE_BYTES_PER_LOOKUP = 128 * 1024 * 1024;
// An install that was not found is looked for again after this long: it may
// be in a browser that was not running yet.
const MISS_RETRY_MS = 60_000;
const OTHER_PROFILES_TTL_MS = 10_000;
const INSTALL_ID_PATTERN = /^[0-9a-z][0-9a-z-]{15,127}$/iu;
// LevelDB's write-ahead logs and tables, where chrome.storage.local keeps its values.
const STORAGE_FILE_PATTERN = /^\d+\.(?:log|ldb|sst)$/u;
const OFF_VALUES = new Set(['0', 'false', 'off', 'no']);

const DIFFERENT_BUILD_REASON = (id: string, connected: readonly string[]): string =>
  `This profile has a different FSB build (extension ${id}). One build connects at a time, `
  + `and ${connected.join(', ')} is connected.`;
const NOT_CONNECTED_REASON =
  'FSB is installed here but not connected. The profile may be closed, or FSB is turned off in it.';

function isExtensionId(value: unknown): value is string {
  return typeof value === 'string' && NATIVE_HOST_EXTENSION_ID_PATTERN.test(value);
}

function isInstallId(value: unknown): value is string {
  return typeof value === 'string' && INSTALL_ID_PATTERN.test(value);
}

function isProfileDirectory(value: string): boolean {
  return value.length > 0
    && value.length <= 255
    && value !== '.'
    && value !== '..'
    && !/[/\\\0]/u.test(value);
}

function profileNameOf(info: unknown): string | null {
  if (!info || typeof info !== 'object') return null;
  const name = (info as { name?: unknown }).name;
  if (typeof name !== 'string') return null;
  const cleaned = name.replace(/[\u0000-\u001f\u007f]/gu, ' ').trim();
  return cleaned ? cleaned.slice(0, MAX_PROFILE_NAME_LENGTH) : null;
}

const DISK_FILES: BrowserProfileFiles = Object.freeze({
  async listDirectory(pathname: string): Promise<readonly string[] | null> {
    try {
      if (!(await lstat(pathname)).isDirectory()) return null;
      return await readdir(pathname);
    } catch {
      return null;
    }
  },
  async isDirectory(pathname: string): Promise<boolean> {
    try {
      return (await lstat(pathname)).isDirectory();
    } catch {
      return false;
    }
  },
  async statFile(pathname: string): Promise<{ size: number; mtimeMs: number } | null> {
    try {
      const stats = await lstat(pathname);
      return stats.isFile() ? { size: stats.size, mtimeMs: stats.mtimeMs } : null;
    } catch {
      return null;
    }
  },
  async readFile(pathname: string, maxBytes: number): Promise<Buffer> {
    const before = await lstat(pathname);
    if (!before.isFile() || before.size > maxBytes) throw new Error('unsafe-file');
    const flags = fsConstants.O_RDONLY
      | (process.platform === 'win32' ? 0 : fsConstants.O_NOFOLLOW);
    const handle = await open(pathname, flags);
    try {
      const current = await handle.stat();
      if (!current.isFile()) throw new Error('changed-file');
      // A log the browser is writing may grow between the checks; only the cap matters.
      const length = Math.min(current.size, maxBytes);
      const buffer = Buffer.alloc(length);
      let offset = 0;
      while (offset < length) {
        const { bytesRead } = await handle.read(buffer, offset, length - offset, offset);
        if (bytesRead === 0) break;
        offset += bytesRead;
      }
      return buffer.subarray(0, offset);
    } finally {
      await handle.close();
    }
  },
});

type UserDataRoot = { browser: NativeHostBrowser; root: string };
type Found = { browser: NativeHostBrowser; root: string; directory: string };
type Miss = { missedAt: number };

export function createBrowserProfileFinder(options: BrowserProfileFinderOptions): BrowserProfileFinder {
  const files = options.files ?? DISK_FILES;
  const now = options.now ?? Date.now;
  const environment = options.environment ?? {};
  const api = options.platform === 'win32' ? win32 : posix;
  const localStates = new Map<string, { size: number; mtimeMs: number; names: Map<string, string | null> }>();
  const places = new Map<string, Found | Miss>();
  const searches = new Map<string, Promise<Found | null>>();
  // Chromium builds of FSB seen attached by this process, so a profile of one
  // that has since gone away is still recognised as having FSB.
  const seenExtensionIds = new Set<string>();
  let others: { signature: string; at: number; value: OtherBrowserProfile[] } | null = null;
  let roots: UserDataRoot[] | null = null;

  const off = (): boolean => OFF_VALUES.has(String(environment.FSB_PROFILE_NAMES ?? '').trim().toLowerCase());

  function userDataRoots(): UserDataRoot[] {
    if (roots) return roots;
    const found: UserDataRoot[] = [];
    for (const browser of NATIVE_HOST_BROWSERS) {
      try {
        found.push({
          browser,
          root: resolveNativeHostBrowserUserDataRoot({
            platform: options.platform as NativeHostPlatform,
            homeDirectory: options.homeDirectory,
            localAppData: options.localAppData,
          }, browser),
        });
      } catch {
        // Not a platform, or a folder, that this browser is found in.
      }
    }
    roots = found;
    return found;
  }

  /** The profiles a browser lists, folder to shown name. Re-read when Local State changes. */
  async function profilesIn(root: string): Promise<Map<string, string | null> | null> {
    const file = api.join(root, 'Local State');
    const stats = await files.statFile(file);
    if (!stats || stats.size > MAX_LOCAL_STATE_BYTES) {
      localStates.delete(root);
      return null;
    }
    const known = localStates.get(root);
    if (known && known.size === stats.size && known.mtimeMs === stats.mtimeMs) return known.names;
    let parsed: unknown;
    try {
      parsed = JSON.parse((await files.readFile(file, MAX_LOCAL_STATE_BYTES)).toString('utf8'));
    } catch {
      return known?.names ?? null;
    }
    const infoCache = (parsed as { profile?: { info_cache?: unknown } } | null)?.profile?.info_cache;
    const names = new Map<string, string | null>();
    if (infoCache && typeof infoCache === 'object' && !Array.isArray(infoCache)) {
      for (const [directory, info] of Object.entries(infoCache as Record<string, unknown>)) {
        if (names.size >= MAX_PROFILE_ENTRIES) break;
        if (isProfileDirectory(directory)) names.set(directory, profileNameOf(info));
      }
    }
    localStates.set(root, { size: stats.size, mtimeMs: stats.mtimeMs, names });
    return names;
  }

  async function search(extensionId: string, installId: string): Promise<Found | null> {
    const needle = Buffer.from(installId, 'utf8');
    let budget = MAX_STORAGE_BYTES_PER_LOOKUP;
    const matches: Found[] = [];
    for (const { browser, root } of userDataRoots()) {
      const names = await profilesIn(root);
      if (!names) continue;
      for (const directory of names.keys()) {
        const folder = api.join(root, directory, 'Local Extension Settings', extensionId);
        const entries = await files.listDirectory(folder);
        if (!entries) continue;
        for (const name of entries.filter((entry) => STORAGE_FILE_PATTERN.test(entry)).sort()) {
          const file = api.join(folder, name);
          const stats = await files.statFile(file);
          if (!stats || stats.size > MAX_STORAGE_FILE_BYTES || stats.size > budget) continue;
          budget -= stats.size;
          let bytes: Buffer;
          try {
            bytes = await files.readFile(file, MAX_STORAGE_FILE_BYTES);
          } catch {
            continue;
          }
          if (bytes.includes(needle)) {
            matches.push({ browser, root, directory });
            break;
          }
        }
      }
    }
    // A copied profile folder carries the same id, and neither copy can be named.
    return matches.length === 1 ? matches[0] : null;
  }

  async function locate(extensionId: string, installId: string): Promise<Found | null> {
    const key = `${extensionId}\n${installId}`;
    const known = places.get(key);
    if (known && 'root' in known) return known;
    if (known && now() - known.missedAt < MISS_RETRY_MS) return null;
    let pending = searches.get(key);
    if (!pending) {
      pending = search(extensionId, installId)
        .catch(() => null)
        .then((found) => {
          places.set(key, found ?? { missedAt: now() });
          searches.delete(key);
          return found;
        });
      searches.set(key, pending);
    }
    return pending;
  }

  async function placeOf(
    extensionId: string | null | undefined,
    installId: string | null | undefined,
  ): Promise<BrowserProfilePlace | null> {
    if (off() || !isExtensionId(extensionId) || !isInstallId(installId)) return null;
    seenExtensionIds.add(extensionId);
    try {
      const found = await locate(extensionId, installId);
      if (!found) return null;
      const names = await profilesIn(found.root);
      if (!names || !names.has(found.directory)) {
        // The profile was removed from the browser since it was found.
        places.delete(`${extensionId}\n${installId}`);
        return null;
      }
      return {
        browserName: BROWSER_NAMES[found.browser],
        profileName: names.get(found.directory) ?? null,
        profileDirectory: found.directory,
      };
    } catch {
      return null;
    }
  }

  async function otherProfiles(roster: readonly BrowserProfileRosterEntry[]): Promise<OtherBrowserProfile[]> {
    if (off()) return [];
    try {
      const chromium = (Array.isArray(roster) ? roster : [])
        .filter((entry) => entry && entry.kind === 'chrome' && isExtensionId(entry.extensionId));
      const connectedIds = [...new Set(chromium.map((entry) => entry.extensionId as string))];
      for (const entry of chromium) {
        if (isInstallId(entry.installInstanceId)) seenExtensionIds.add(entry.extensionId as string);
      }
      const located = await Promise.all(chromium.map((entry) => (
        isInstallId(entry.installInstanceId)
          ? locate(entry.extensionId as string, entry.installInstanceId).catch(() => null)
          : Promise.resolve(null)
      )));
      const taken = new Set(located
        .filter((found): found is Found => found !== null)
        .map((found) => `${found.root}\n${found.directory}`));
      // An attached install that could not be placed, an older build that
      // reports no install id among them, may be in any profile that holds its
      // build, so such a profile is not called unconnected.
      const unplaced = new Set(chromium
        .filter((_, index) => located[index] === null)
        .map((entry) => entry.extensionId as string));
      const ids = [...new Set([...connectedIds, ...seenExtensionIds, NATIVE_HOST_DEFAULT_EXTENSION_ID])];
      const signature = JSON.stringify([ids, connectedIds, [...taken].sort(), [...unplaced].sort()]);
      if (others && others.signature === signature && now() - others.at < OTHER_PROFILES_TTL_MS) {
        return others.value.map((entry) => ({ ...entry }));
      }

      const value: OtherBrowserProfile[] = [];
      for (const { browser, root } of userDataRoots()) {
        const names = await profilesIn(root);
        if (!names) continue;
        for (const [directory, profileName] of names) {
          if (taken.has(`${root}\n${directory}`)) continue;
          const installedIds: string[] = [];
          for (const id of ids) {
            if (
              await files.isDirectory(api.join(root, directory, 'Local Extension Settings', id))
              || await files.isDirectory(api.join(root, directory, 'Extensions', id))
            ) {
              installedIds.push(id);
            }
          }
          if (installedIds.length === 0 || installedIds.some((id) => unplaced.has(id))) continue;
          const id = installedIds[0];
          const different = connectedIds.length > 0 && !connectedIds.includes(id);
          value.push({
            browserName: BROWSER_NAMES[browser],
            profileName,
            profileDirectory: directory,
            extensionId: id,
            state: different ? 'different_build' : 'not_connected',
            reason: different ? DIFFERENT_BUILD_REASON(id, connectedIds) : NOT_CONNECTED_REASON,
          });
        }
      }
      others = { signature, at: now(), value };
      return value.map((entry) => ({ ...entry }));
    } catch {
      return [];
    }
  }

  return { placeOf, otherProfiles };
}

let processFinder: BrowserProfileFinder | null = null;

/** This process's finder, over the files of the user running it. */
export function defaultBrowserProfileFinder(): BrowserProfileFinder {
  if (!processFinder) {
    processFinder = createBrowserProfileFinder({
      platform: process.platform,
      homeDirectory: homedir(),
      localAppData: process.env.LOCALAPPDATA,
      environment: process.env,
    });
  }
  return processFinder;
}
