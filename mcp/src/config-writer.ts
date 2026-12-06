import { claudeBundleInUse, isClaudeFsbServer } from './claude-skill.js';
import { readFile, writeFile, copyFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import stripJsonComments from 'strip-json-comments';
import { parse as parseToml, stringify as stringifyToml } from 'smol-toml';
import { parse as parseYaml, stringify as stringifyYaml } from 'yaml';
import { PLATFORMS, getPlatformTargetCandidates, getServerEntry } from './platforms.js';
import type { ConfigFormat, MergeStrategy, PlatformConfig } from './platforms.js';
import { FSB_SERVER_NAME } from './version.js';

/** Result of an install or remove operation */
export interface ConfigResult {
  status: 'created' | 'updated' | 'skipped' | 'removed' | 'not-found' | 'error';
  path: string;
  message: string;
}

/**
 * Parse raw file content into a JS object based on format.
 * @param raw - Raw file content
 * @param format - One of: 'json', 'jsonc', 'toml', 'yaml'
 * @returns Parsed data
 */
function parseByFormat(raw: string, format: ConfigFormat): Record<string, unknown> {
  // Some clients create their config file empty (Antigravity's mcp_config.json).
  if (raw.trim() === '') return {};
  switch (format) {
    case 'json':
      return JSON.parse(raw) as Record<string, unknown>;
    case 'jsonc':
      return JSON.parse(stripJsonComments(raw, { trailingCommas: true })) as Record<string, unknown>;
    case 'toml':
      return parseToml(raw) as Record<string, unknown>;
    case 'yaml':
      return (parseYaml(raw) as Record<string, unknown>) || {};
    default:
      throw new Error('Unsupported format: ' + format);
  }
}

/**
 * Serialize a JS object back to string based on format.
 * JSONC is written back as plain JSON (comments are lost; the .bak backup preserves the original).
 * @param data - Data to serialize
 * @param format - One of: 'json', 'jsonc', 'toml', 'yaml'
 * @returns Serialized content
 */
export function serializeByFormat(data: Record<string, unknown>, format: ConfigFormat): string {
  switch (format) {
    case 'json':
    case 'jsonc':
      return JSON.stringify(data, null, 2) + '\n';
    case 'toml':
      return stringifyToml(data) + '\n';
    case 'yaml':
      return stringifyYaml(data);
    default:
      throw new Error('Unsupported format: ' + format);
  }
}

/**
 * Merge a server entry into the config data under the correct key.
 * Handles both object-map format (most platforms) and named-array format (Continue, Goose).
 * @param data - Config data object
 * @param serverMapKey - Root key (e.g., 'mcpServers', 'servers', 'extensions')
 * @param serverName - Server name (e.g., 'fsb')
 * @param entry - Server entry to merge (shape varies by platform)
 * @param mergeStrategy - How to merge: 'object-map' or 'named-array'
 */
function mergeServerEntry(
  data: Record<string, unknown>,
  serverMapKey: string,
  serverName: string,
  entry: Record<string, unknown>,
  mergeStrategy: MergeStrategy,
): void {
  if (mergeStrategy === 'named-array') {
    // Array format: entries matched by 'name' field (Continue, Goose)
    if (!Array.isArray(data[serverMapKey])) {
      data[serverMapKey] = [{ name: serverName, ...entry }];
      return;
    }
    const arr = data[serverMapKey] as Array<Record<string, unknown>>;
    const idx: number = arr.findIndex((item: Record<string, unknown>) => item.name === serverName);
    if (idx >= 0) {
      arr[idx] = { name: serverName, ...entry };
    } else {
      arr.push({ name: serverName, ...entry });
    }
  } else {
    // Object map format: config[serverMapKey][serverName] = entry
    if (!data[serverMapKey] || typeof data[serverMapKey] !== 'object' || Array.isArray(data[serverMapKey])) {
      data[serverMapKey] = {};
    }
    (data[serverMapKey] as Record<string, unknown>)[serverName] = entry;
  }
}

/**
 * Find the current server entry, if any, under the platform's root key.
 * @param data - Current config data
 * @param serverMapKey - Root key
 * @param serverName - Server name
 * @param mergeStrategy - How entries are stored: 'object-map' or 'named-array'
 * @returns The existing entry, or undefined when there is none
 */
function findExistingEntry(
  data: Record<string, unknown>,
  serverMapKey: string,
  serverName: string,
  mergeStrategy: MergeStrategy,
): unknown {
  const container = data[serverMapKey];
  if (mergeStrategy === 'named-array') {
    return Array.isArray(container)
      ? container.find((item: Record<string, unknown>) => item?.name === serverName)
      : undefined;
  }
  if (!container || typeof container !== 'object' || Array.isArray(container)) return undefined;
  return (container as Record<string, unknown>)[serverName];
}

/**
 * Copy the platform's preserved keys from the existing entry onto the new one
 * so a reinstall keeps settings the user chose in the client.
 * @param entry - Server entry FSB would write
 * @param existing - Entry currently in the config, if any
 * @param keys - Keys the client owns on the entry
 * @returns The entry to write
 */
function carryOverPreservedKeys(
  entry: Record<string, unknown>,
  existing: unknown,
  keys: readonly string[] | undefined,
): Record<string, unknown> {
  if (!keys?.length || !existing || typeof existing !== 'object' || Array.isArray(existing)) {
    return entry;
  }
  const merged: Record<string, unknown> = { ...entry };
  for (const [key, value] of Object.entries(existing)) {
    if (keys.includes(key) && value !== undefined) merged[key] = value;
  }
  return merged;
}

/**
 * Check if FSB is already configured identically (idempotency check).
 * @param data - Current config data
 * @param serverMapKey - Root key
 * @param serverName - Server name
 * @param entry - Server entry to compare
 * @param mergeStrategy - How entries are stored: 'object-map' or 'named-array'
 * @returns True if already identically configured
 */
function checkIdempotent(
  data: Record<string, unknown>,
  serverMapKey: string,
  serverName: string,
  entry: Record<string, unknown>,
  mergeStrategy: MergeStrategy,
): boolean {
  if (mergeStrategy === 'named-array') {
    if (!Array.isArray(data[serverMapKey])) return false;
    const arr = data[serverMapKey] as Array<Record<string, unknown>>;
    const found: Record<string, unknown> | undefined = arr.find(
      (item: Record<string, unknown>) => item.name === serverName,
    );
    if (!found) return false;
    return isDeepStrictEqual({ name: serverName, ...entry }, found);
  } else {
    const map = data[serverMapKey] as Record<string, unknown> | undefined;
    if (!map?.[serverName]) return false;
    return isDeepStrictEqual(map[serverName], entry);
  }
}

/**
 * Check if the server entry already exists (for create vs update distinction).
 * @param data - Current config data
 * @param serverMapKey - Root key
 * @param serverName - Server name
 * @param mergeStrategy - How entries are stored: 'object-map' or 'named-array'
 * @returns True if an entry exists for the given server name
 */
function hasExistingEntry(
  data: Record<string, unknown>,
  serverMapKey: string,
  serverName: string,
  mergeStrategy: MergeStrategy,
): boolean {
  if (mergeStrategy === 'named-array') {
    return Array.isArray(data[serverMapKey]) &&
      (data[serverMapKey] as Array<Record<string, unknown>>).some(
        (item: Record<string, unknown>) => item.name === serverName,
      );
  }
  const map = data[serverMapKey] as Record<string, unknown> | undefined;
  return map?.[serverName] !== undefined;
}

/**
 * Install FSB server entry into a platform's config file.
 * Handles read-merge-write with backup, idempotency, and graceful error handling.
 *
 * @param configPath - Resolved absolute path to the config file
 * @param platform - Platform entry from PLATFORMS (has format, serverMapKey, mergeStrategy, displayName)
 * @param serverName - Server name key, always 'fsb'
 * @param entry - Optional server entry override; falls back to getServerEntry()
 * @returns Result with status, path, and message
 */
export async function installToConfig(
  configPath: string,
  platform: PlatformConfig,
  serverName: string,
  entry: Record<string, unknown> | null = null,
): Promise<ConfigResult> {
  try {
    // 1. Check directory exists (INST-08, D-02) -- do NOT create it
    const dir: string = dirname(configPath);
    if (!existsSync(dir)) {
      return {
        status: 'error',
        path: configPath,
        message: 'Directory does not exist: ' + dir + ' -- is ' + platform.displayName + ' installed?',
      };
    }

    // 2. Build the server entry (use caller-provided entry or fall back to default)
    const baseEntry: Record<string, unknown> = entry || { ...getServerEntry() };
    const strategy: MergeStrategy = platform.mergeStrategy;

    // 3. Read existing file or start fresh, backup before any mutation
    let data: Record<string, unknown> = {};
    const fileExists: boolean = existsSync(configPath);
    if (fileExists) {
      // Backup (INST-03) -- create .bak before reading ensures recovery even on skip
      await copyFile(configPath, configPath + '.bak');
      const raw: string = await readFile(configPath, 'utf-8');
      data = parseByFormat(raw, platform.format);
    }

    // Keep client-owned settings from an existing entry (e.g. Cline's auto-approve list)
    const serverEntry: Record<string, unknown> = carryOverPreservedKeys(
      baseEntry,
      findExistingEntry(data, platform.serverMapKey!, serverName, strategy),
      platform.preservedEntryKeys,
    );

    // 4. Check idempotency (INST-04) -- skip if already identical
    if (checkIdempotent(data, platform.serverMapKey!, serverName, serverEntry, strategy)) {
      return {
        status: 'skipped',
        path: configPath,
        message: platform.displayName + ' already configured',
      };
    }

    // 5. Determine if this is create or update
    const isUpdate: boolean = fileExists && hasExistingEntry(data, platform.serverMapKey!, serverName, strategy);

    // 6. Merge
    mergeServerEntry(data, platform.serverMapKey!, serverName, serverEntry, strategy);

    // 7. Serialize and write
    const output: string = serializeByFormat(data, platform.format);
    await writeFile(configPath, output, 'utf-8');

    // 8. Return result
    return {
      status: isUpdate ? 'updated' : 'created',
      path: configPath,
      message: (isUpdate ? 'Updated' : 'Installed to') + ' ' + platform.displayName + ': ' + configPath,
    };
  } catch (err) {
    return {
      status: 'error',
      path: configPath,
      message: 'Failed to configure ' + platform.displayName + ': ' + (err as Error).message,
    };
  }
}

/**
 * Remove FSB server entry from a platform's config file.
 *
 * @param configPath - Resolved absolute path to the config file
 * @param platform - Platform entry from PLATFORMS (has format, serverMapKey, mergeStrategy, displayName)
 * @param serverName - Server name key, always 'fsb'
 * @returns Result with status, path, and message
 */
export async function removeFromConfig(
  configPath: string,
  platform: PlatformConfig,
  serverName: string,
): Promise<ConfigResult> {
  try {
    // 1. Check directory and file exist
    const dir: string = dirname(configPath);
    if (!existsSync(dir) || !existsSync(configPath)) {
      return {
        status: 'not-found',
        path: configPath,
        message: platform.displayName + ' config file not found: ' + configPath,
      };
    }

    // 2. Read and parse the file
    const raw: string = await readFile(configPath, 'utf-8');
    const data: Record<string, unknown> = parseByFormat(raw, platform.format);
    const strategy: MergeStrategy = platform.mergeStrategy;

    // 3. Check if entry exists and remove
    if (strategy === 'named-array') {
      // Named array format (Continue, Goose)
      if (!Array.isArray(data[platform.serverMapKey!])) {
        return {
          status: 'not-found',
          path: configPath,
          message: 'FSB not configured in ' + platform.displayName,
        };
      }
      const arr = data[platform.serverMapKey!] as Array<Record<string, unknown>>;
      const idx: number = arr.findIndex((item: Record<string, unknown>) => item.name === serverName);
      if (idx < 0) {
        return {
          status: 'not-found',
          path: configPath,
          message: 'FSB not configured in ' + platform.displayName,
        };
      }
      arr.splice(idx, 1);
    } else {
      // Object map format
      const map = data[platform.serverMapKey!] as Record<string, unknown> | undefined;
      if (!map?.[serverName]) {
        return {
          status: 'not-found',
          path: configPath,
          message: 'FSB not configured in ' + platform.displayName,
        };
      }
      delete map[serverName];
    }

    // 4. Backup the file
    await copyFile(configPath, configPath + '.bak');

    // 5. Serialize and write
    const output: string = serializeByFormat(data, platform.format);
    await writeFile(configPath, output, 'utf-8');

    // 6. Return result
    return {
      status: 'removed',
      path: configPath,
      message: 'Removed from ' + platform.displayName + ': ' + configPath,
    };
  } catch (err) {
    return {
      status: 'error',
      path: configPath,
      message: 'Failed to remove from ' + platform.displayName + ': ' + (err as Error).message,
    };
  }
}

/**
 * Whether a client config file's text holds an FSB server entry. Throws when
 * the text does not parse, so callers can tell "no entry" from "unreadable".
 * @param raw - Raw file content
 * @param platform - Format, root key and merge strategy of the client
 * @param serverName - Server name key, 'fsb' unless a test says otherwise
 * @returns True when the entry is present
 */
export function hasFsbEntry(
  raw: string,
  platform: Pick<PlatformConfig, 'format' | 'serverMapKey' | 'mergeStrategy'>,
  serverName: string = FSB_SERVER_NAME,
): boolean {
  if (!platform.serverMapKey) return false;
  const data: unknown = parseByFormat(raw, platform.format);
  if (!data || typeof data !== 'object' || Array.isArray(data)) return false;
  return hasExistingEntry(
    data as Record<string, unknown>,
    platform.serverMapKey,
    serverName,
    platform.mergeStrategy,
  );
}

/** A client that may still start FSB. */
export interface FsbClientFinding {
  platformKey: string;
  label: string;
  /** The file that was read, or null when the Claude Code CLI answered. */
  path: string | null;
  /** `unreadable` means the file exists but could not be read or parsed. */
  state: 'configured' | 'unreadable';
}

export interface FsbConfigurationScan {
  /** True when any client has an FSB entry or a config that could not be read. */
  configured: boolean;
  findings: FsbClientFinding[];
  /** Clients FSB only prints setup steps for; nothing on disk can be checked. */
  unchecked: string[];
}

export interface FsbConfigurationScanOptions {
  environment?: Readonly<Record<string, string | undefined>>;
  /**
   * Asks the Claude Code CLI when its config file is missing: true when FSB
   * is configured, false when it is not, null when the answer is unclear.
   */
  probeClaudeCode?: () => boolean | null;
}

type ReadOutcome =
  | { kind: 'absent' }
  | { kind: 'text'; text: string }
  | { kind: 'unreadable' };

async function readConfigText(pathname: string): Promise<ReadOutcome> {
  try {
    return { kind: 'text', text: await readFile(pathname, 'utf-8') };
  } catch (err) {
    const code = (err as NodeJS.ErrnoException)?.code;
    if (code === 'ENOENT' || code === 'ENOTDIR') return { kind: 'absent' };
    return { kind: 'unreadable' };
  }
}

function claudeCodeConfigPath(
  homeDirectory: string,
  environment: Readonly<Record<string, string | undefined>>,
): string {
  const configDir = environment.CLAUDE_CONFIG_DIR?.trim();
  return join(configDir || homeDirectory, '.claude.json');
}

function hasClaudeCodeEntry(raw: string): boolean {
  const data: unknown = JSON.parse(raw);
  if (!data || typeof data !== 'object' || Array.isArray(data)) return false;
  const hasServer = (scope: unknown): boolean => {
    if (!scope || typeof scope !== 'object' || Array.isArray(scope)) return false;
    const servers = (scope as Record<string, unknown>).mcpServers;
    return Boolean(servers)
      && typeof servers === 'object'
      && !Array.isArray(servers)
      && Object.entries(servers as Record<string, unknown>).some(([key, entry]) => isClaudeFsbServer(key, entry));
  };
  if (hasServer(data)) return true;
  const projects = (data as Record<string, unknown>).projects;
  if (!projects || typeof projects !== 'object' || Array.isArray(projects)) return false;
  return Object.values(projects as Record<string, unknown>).some(hasServer);
}

function probeClaudeCodeCli(): boolean | null {
  const probe = spawnSync('claude mcp get ' + FSB_SERVER_NAME, {
    shell: true, encoding: 'utf8', timeout: 15_000, windowsHide: true,
  });
  if (probe.error || probe.signal) return null;
  if (probe.status === 0) return true;
  const output = [probe.stdout, probe.stderr].filter(Boolean).join('\n').trim();
  const missing = `No MCP server named "${FSB_SERVER_NAME}".`;
  if (probe.status === 1 && (
    output === `No MCP server found with name: ${FSB_SERVER_NAME}`
    || output === missing
    || output === missing + ' Run `claude mcp add` to add one.'
  )) return false;
  // No Claude Code CLI on this machine, so it cannot be starting FSB.
  if ((probe.status === 127 && /(?:^|: )claude: (?:command )?not found$/i.test(output))
    || /^'claude' is not recognized as an internal or external command\b/i.test(output)) {
    return false;
  }
  return null;
}

/**
 * Looks for FSB in every client config FSB knows how to write: each file
 * candidate of each file-based client, plus Claude Code's own config (user
 * and per-project servers). A config that exists but cannot be read or
 * parsed counts as still using FSB. Instructions-only clients are listed as
 * unchecked because their setups live outside any file FSB can read.
 * @param options - Environment and Claude Code probe overrides
 * @returns What was found
 */
export async function isFsbConfiguredAnywhere(
  options: FsbConfigurationScanOptions = {},
): Promise<FsbConfigurationScan> {
  const environment = options.environment ?? process.env;
  const homeDirectory = homedir();
  const findings: FsbClientFinding[] = [];
  const unchecked: string[] = [];
  const seen = new Set<string>();

  for (const [key, platform] of Object.entries(PLATFORMS)) {
    if (platform.installMode === 'instructions') {
      unchecked.push(platform.displayName);
      continue;
    }
    if (platform.installMode === 'cli') {
      const configPath = claudeCodeConfigPath(homeDirectory, environment);
      try {
        if (claudeBundleInUse(environment)) {
          findings.push({ platformKey: key, label: platform.displayName, path: null, state: 'configured' });
          continue;
        }
      } catch {
        findings.push({ platformKey: key, label: platform.displayName, path: null, state: 'unreadable' });
        continue;
      }
      const read = await readConfigText(configPath);
      if (read.kind === 'text') {
        let state: FsbClientFinding['state'] | null;
        try {
          state = hasClaudeCodeEntry(read.text) ? 'configured' : null;
        } catch {
          state = 'unreadable';
        }
        if (state) findings.push({ platformKey: key, label: platform.displayName, path: configPath, state });
      } else if (read.kind === 'unreadable') {
        findings.push({ platformKey: key, label: platform.displayName, path: configPath, state: 'unreadable' });
      } else {
        const answer = (options.probeClaudeCode ?? probeClaudeCodeCli)();
        if (answer !== false) {
          findings.push({
            platformKey: key,
            label: platform.displayName,
            path: null,
            state: answer === true ? 'configured' : 'unreadable',
          });
        }
      }
      continue;
    }
    for (const candidate of getPlatformTargetCandidates(key, platform)) {
      if (seen.has(candidate.configPath)) continue;
      seen.add(candidate.configPath);
      const read = await readConfigText(candidate.configPath);
      if (read.kind === 'absent') continue;
      let state: FsbClientFinding['state'] | null = 'unreadable';
      if (read.kind === 'text') {
        try {
          state = hasFsbEntry(read.text, platform) ? 'configured' : null;
        } catch {
          state = 'unreadable';
        }
      }
      if (state) {
        findings.push({ platformKey: key, label: candidate.targetLabel, path: candidate.configPath, state });
      }
    }
  }

  return { configured: findings.length > 0, findings, unchecked };
}
