import { createHash, randomUUID } from 'node:crypto';
import {
  existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, renameSync,
  rmdirSync, unlinkSync, writeFileSync,
} from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

// The skill as this package ships it, and the receipt that records which of
// its files the installer wrote into a skills folder. Claude Code's plugin
// bundle and the plain skill folder every other agent reads share this code.
const bundle = fileURLToPath(new URL('./skills/fsb/', import.meta.url));
export const pluginManifest = '.claude-plugin/plugin.json';
export const receiptName = '.fsb-install.json';

export function readJson(file: string) {
  try {
    return JSON.parse(readFileSync(file, 'utf8'));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return {};
    throw new Error('Could not read ' + file, { cause: error });
  }
}

export function stat(file: string) {
  return lstatSync(file, { throwIfNoEntry: false });
}

function assertDirectory(dir: string) {
  const entry = stat(dir);
  if (entry && !entry.isDirectory()) throw new Error('Expected a directory at ' + dir);
}

function digest(data: Buffer) {
  return createHash('sha256').update(data).digest('hex');
}

function atomicWrite(file: string, bytes: Buffer | string) {
  const temp = file + '.' + randomUUID() + '.tmp';
  try {
    writeFileSync(temp, bytes, { flag: 'wx', mode: 0o600 });
    renameSync(temp, file);
  } finally {
    if (existsSync(temp)) unlinkSync(temp);
  }
}

function removeEmpty(dir: string) {
  try {
    rmdirSync(dir);
  } catch (error) {
    if (!['ENOENT', 'ENOTEMPTY', 'EEXIST'].includes((error as NodeJS.ErrnoException).code || '')) throw error;
  }
}

/**
 * bundle: Claude Code's plugin (nested skill, server definition, manifest).
 * guide: the plain skill folder (SKILL.md, USAGE.md, references).
 * remove: take away whatever the receipt says this installer wrote.
 */
export type SkillMode = 'bundle' | 'guide' | 'remove';

export interface SkillSyncResult {
  written: number;
  removed: number;
  /** Files that exist with other content and were left as they are. */
  kept: number;
}

/**
 * Brings `<skills>/fsb` in line with the mode. Only files the receipt records
 * with their current hash are replaced or removed: a file the user edited, or
 * one this installer never wrote, stays.
 * @param skills - The skills folder that holds, or will hold, `fsb`
 * @param mode - What the folder should contain afterwards
 * @param preview - Report the changes without making them
 * @param log - Receives one line per file written, removed or kept
 */
export function syncSkillFiles(
  skills: string,
  mode: SkillMode,
  preview: boolean,
  log: (line: string) => void = (line) => console.log(line),
): SkillSyncResult {
  const result: SkillSyncResult = { written: 0, removed: 0, kept: 0 };
  const target = join(skills, 'fsb');
  const receiptFile = join(target, receiptName);
  if (mode === 'remove' && !stat(receiptFile)) return result;
  for (const dir of [skills, target, join(target, 'references'), join(target, '.claude-plugin'),
    join(target, 'skills'), join(target, 'skills', 'fsb'), join(target, 'skills', 'fsb', 'references')]) assertDirectory(dir);
  const receiptStat = stat(receiptFile);
  if (receiptStat && !receiptStat.isFile()) throw new Error('Expected a regular file at ' + receiptFile);
  const record = readJson(receiptFile);
  if (receiptStat && (record.schema !== 1 || !record.files || typeof record.files !== 'object' || Array.isArray(record.files))) {
    throw new Error('Unrecognized FSB install receipt at ' + receiptFile);
  }
  const owned: Record<string, string> = { ...record.files };
  const docs = mode === 'remove' ? [] : ['SKILL.md', 'USAGE.md',
    ...readdirSync(join(bundle, 'references')).filter(file => file.endsWith('.md')).map(file => 'references/' + file)];
  // Activate a new plugin only after its skill and server definition are in place.
  // A root SKILL.md is independently loaded as a personal skill even when a
  // marketplace plugin shadows this one. Nest the docs so Claude owns both
  // skill and server under the same plugin identity in either install order.
  const files = mode === 'bundle' ? [...docs.map(name => 'skills/fsb/' + name), '.mcp.json', pluginManifest] : docs;
  const desired = new Set(files);
  for (const name of new Set([...files, ...Object.keys(owned)])) {
    const sourceName = name.replace(/^skills\/fsb\//, '');
    const isDoc = ['SKILL.md', 'USAGE.md'].includes(sourceName) || /^references\/[\w.-]+\.md$/.test(sourceName);
    if (!isDoc && name !== '.mcp.json' && name !== pluginManifest) throw new Error('Invalid file in FSB install receipt');
    const path = join(target, name);
    const current = stat(path);
    const hash = current?.isFile() ? digest(readFileSync(path)) : undefined;
    const previous = owned[name];
    const next = desired.has(name) ? readFileSync(join(bundle, sourceName)) : null;
    if (current && (!current.isFile() || !previous || hash !== previous)) {
      if (!next || hash !== digest(next)) {
        log('  Kept existing or edited file ' + path);
        result.kept++;
        if (next && (name === pluginManifest || name === '.mcp.json')) {
          throw new Error('Move the existing plugin configuration aside before installing the FSB bundle.');
        }
      }
      continue; // Identical files supplied by the user remain theirs.
    }
    if (next && hash !== digest(next)) {
      log('  ' + (preview ? 'Would write ' : 'Writing ') + path);
      if (!preview) {
        mkdirSync(dirname(path), { recursive: true });
        atomicWrite(path, next);
      }
      owned[name] = digest(next);
      result.written++;
    } else if (!next) {
      if (current) {
        log('  ' + (preview ? 'Would remove ' : 'Removing ') + path);
        if (!preview) unlinkSync(path);
        result.removed++;
      }
      delete owned[name];
    } else {
      continue;
    }
    // Persist each completed step so a failed install can resume safely.
    if (!preview) {
      atomicWrite(receiptFile, JSON.stringify({ schema: 1, files: owned }, null, 2) + '\n');
    }
  }
  if (!preview && mode === 'remove') {
    // Edited files are now personal files.
    if (stat(receiptFile)) unlinkSync(receiptFile);
    removeEmpty(join(target, 'skills', 'fsb', 'references'));
    removeEmpty(join(target, 'skills', 'fsb'));
    removeEmpty(join(target, 'skills'));
    removeEmpty(join(target, '.claude-plugin'));
    removeEmpty(join(target, 'references'));
    removeEmpty(target);
  }
  return result;
}

/**
 * installed: skill files were written (or would be, in a preview).
 * current: the folder already holds this release's skill.
 * kept: the folder holds other files under the same names; nothing was replaced.
 * foreign: the folder is a link another tool manages; nothing was touched.
 * removed: this installer's files were removed (or would be).
 * absent: there was nothing of this installer's to remove.
 */
export type AgentSkillOutcome = 'installed' | 'current' | 'kept' | 'foreign' | 'removed' | 'absent';

export interface AgentSkillResult {
  outcome: AgentSkillOutcome;
  /** Files left in place because the user edited them or this installer never wrote them. */
  kept: number;
}

/**
 * Writes the plain FSB skill into an agent's skills folder, or removes the
 * copy this installer wrote there.
 * @param action - 'install' to write the skill, 'remove' to take it away
 * @param skills - The agent's skills folder
 * @param preview - Report the outcome without changing files
 * @returns What happened to `<skills>/fsb`
 */
export function syncAgentSkill(action: 'install' | 'remove', skills: string, preview: boolean): AgentSkillResult {
  // The skills CLI installs a skill as a link into a store of its own.
  // Writing through such a link would change files that tool owns.
  if (stat(skills)?.isSymbolicLink() || stat(join(skills, 'fsb'))?.isSymbolicLink()) {
    return { outcome: action === 'install' ? 'foreign' : 'absent', kept: 0 };
  }
  const result = syncSkillFiles(skills, action === 'install' ? 'guide' : 'remove', preview, () => undefined);
  const kept = result.kept;
  if (action === 'remove') return { outcome: result.removed > 0 ? 'removed' : 'absent', kept };
  if (result.written > 0) return { outcome: 'installed', kept };
  return { outcome: kept > 0 ? 'kept' : 'current', kept };
}
