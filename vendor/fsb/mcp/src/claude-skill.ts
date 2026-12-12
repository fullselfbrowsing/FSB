import { spawnSync, type SpawnSyncReturns } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import {
  existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, renameSync,
  rmdirSync, unlinkSync, writeFileSync,
} from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// The Full Self Browsing plugin, from its own marketplace repository and as the
// skills-dir bundle this installer writes. Both carry the same plugin name.
const pluginName = 'full-self-browsing';
const marketplaceId = pluginName + '@full-self-browsing';
const marketplaceSource = 'fullselfbrowsing/fsb-claude-plugin';
const skillsDirId = pluginName + '@skills-dir';
const bundle = fileURLToPath(new URL('./skills/fsb/', import.meta.url));
const manifest = '.claude-plugin/plugin.json';
const receiptName = '.fsb-install.json';
const standaloneArgs = ['-y', 'fsb-mcp-server@latest'];

function profile(env: NodeJS.ProcessEnv = process.env) {
  return resolve(env.CLAUDE_CONFIG_DIR?.trim() || join(homedir(), '.claude'));
}

function readJson(file: string) {
  try {
    return JSON.parse(readFileSync(file, 'utf8'));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return {};
    throw new Error('Could not read ' + file, { cause: error });
  }
}

interface MarketplaceInstall {
  scope: string;
  installPath: string;
  projectPath?: string;
}

function marketplaceInstalls(root: string): MarketplaceInstall[] {
  const installed = readJson(join(root, 'plugins', 'installed_plugins.json')).plugins?.[marketplaceId];
  if (installed === undefined) return [];
  if (!Array.isArray(installed) || installed.some(entry => typeof entry?.installPath !== 'string')) {
    throw new Error('Invalid Claude plugin inventory. Check claude plugin list before retrying.');
  }
  return installed;
}

export function claudeBundleInUse(env: NodeJS.ProcessEnv): boolean {
  const root = profile(env);
  return existsSync(join(root, 'skills', 'fsb', '.mcp.json')) || marketplaceInstalls(root).length > 0;
}

function stat(file: string) {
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

type SkillMode = 'bundle' | 'guide' | 'remove';

function syncFiles(root: string, mode: SkillMode, preview: boolean) {
  const skills = join(root, 'skills');
  const target = join(skills, 'fsb');
  const receiptFile = join(target, receiptName);
  if (mode === 'remove' && !stat(receiptFile)) return;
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
  const files = mode === 'bundle' ? [...docs.map(name => 'skills/fsb/' + name), '.mcp.json', manifest] : docs;
  const desired = new Set(files);
  for (const name of new Set([...files, ...Object.keys(owned)])) {
    const sourceName = name.replace(/^skills\/fsb\//, '');
    const isDoc = ['SKILL.md', 'USAGE.md'].includes(sourceName) || /^references\/[\w.-]+\.md$/.test(sourceName);
    if (!isDoc && name !== '.mcp.json' && name !== manifest) throw new Error('Invalid file in FSB install receipt');
    const path = join(target, name);
    const current = stat(path);
    const hash = current?.isFile() ? digest(readFileSync(path)) : undefined;
    const previous = owned[name];
    const next = desired.has(name) ? readFileSync(join(bundle, sourceName)) : null;
    if (current && (!current.isFile() || !previous || hash !== previous)) {
      if (!next || hash !== digest(next)) {
        console.log('  Kept existing or edited file ' + path);
        if (next && (name === manifest || name === '.mcp.json')) {
          throw new Error('Move the existing plugin configuration aside before installing the FSB bundle.');
        }
      }
      continue; // Identical files supplied by the user remain theirs.
    }
    if (next && hash !== digest(next)) {
      console.log('  ' + (preview ? 'Would write ' : 'Writing ') + path);
      if (!preview) {
        mkdirSync(dirname(path), { recursive: true });
        atomicWrite(path, next);
      }
      owned[name] = digest(next);
    } else if (!next) {
      if (current) {
        console.log('  ' + (preview ? 'Would remove ' : 'Removing ') + path);
        if (!preview) unlinkSync(path);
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
}

export function isClaudeFsbServer(name: string, entry: unknown): boolean {
  if (name === 'fsb') return true;
  if (!entry || typeof entry !== 'object') return false;
  const server = entry as Record<string, unknown>;
  return server.command === 'fsb-mcp-server' || server.command === 'fsb-mcp'
    || (Array.isArray(server.args) && server.args.some((arg: unknown) =>
      typeof arg === 'string' && /^fsb-mcp-server(?:@[^/\s]+)?$/.test(arg)));
}

function standaloneEntries(root: string) {
  const config = readJson(join(process.env.CLAUDE_CONFIG_DIR?.trim() ? root : homedir(), '.claude.json'));
  const entries: { scope: string; name: string; directory?: string; server: Record<string, unknown> }[] = [];
  function collect(servers: unknown, scope: string, directory?: string) {
    if (!servers || typeof servers !== 'object') return;
    for (const [name, server] of Object.entries(servers)) {
      if (!server || typeof server !== 'object') continue;
      if (isClaudeFsbServer(name, server)) entries.push({ scope, directory, name, server });
    }
  }
  collect(config.mcpServers, 'user');
  for (const [directory, value] of Object.entries(config.projects || {})) {
    collect((value as { mcpServers?: unknown })?.mcpServers, 'local', directory);
  }
  collect(readJson(join(process.cwd(), '.mcp.json')).mcpServers, 'project', process.cwd());
  return entries;
}

function isStandard(server: Record<string, unknown>) {
  return server.command === 'npx' && JSON.stringify(server.args) === JSON.stringify(standaloneArgs)
    && (!server.type || server.type === 'stdio') && !Object.keys(server.env || {}).length
    && Object.keys(server).every(key => ['type', 'command', 'args', 'env'].includes(key));
}

// npm installs Claude Code on Windows as claude.cmd, and Node starts a .cmd
// file only through a shell. There the command runs through cmd.exe, the way
// probeClaudeCodeCli in config-writer.ts runs it. Every argument is a fixed
// word, which the shell passes through as written.
function claude(args: string[]): SpawnSyncReturns<string> {
  const options = { encoding: 'utf8' as const, timeout: 15000, windowsHide: true };
  if (process.platform !== 'win32') return spawnSync('claude', args, options);
  if (!args.every(arg => /^[\w@./:=-]+$/.test(arg))) {
    throw new Error('Claude CLI arguments must be plain words: ' + args.join(' '));
  }
  return spawnSync(['claude', ...args].join(' '), { ...options, shell: true });
}

// Without a shell a missing CLI is ENOENT; through cmd.exe it is exit status
// 9009, whatever the system language.
function claudeMissing(result: SpawnSyncReturns<string>): boolean {
  return (result.error as NodeJS.ErrnoException | undefined)?.code === 'ENOENT'
    || (process.platform === 'win32' && result.status === 9009);
}

interface ClaudeChange {
  root: string;
  action: 'install' | 'uninstall';
  preview: boolean;
  noSkill: boolean;
  supportsBundle: boolean;
}

function changeClaudeProfile({ root, action, preview, noSkill, supportsBundle }: ClaudeChange): boolean {
  const entries = standaloneEntries(root);
  const user = entries.find(entry => entry.scope === 'user' && entry.name === 'fsb');
  const marketplace = marketplaceInstalls(root).find(entry => entry.scope === 'user' || entry.projectPath === process.cwd());
  const enabled = readJson(join(root, 'settings.json')).enabledPlugins || {};
  const target = join(root, 'skills', 'fsb');
  for (const entry of entries) {
    if (action === 'install' && (marketplace || !isStandard(entry.server) || entry.scope !== 'user' || entry.name !== 'fsb')) {
      const location = entry.directory ? ' in ' + entry.directory : '';
      const nextStep = /^[A-Za-z0-9_][A-Za-z0-9_-]*$/.test(entry.name)
        ? 'run claude mcp remove --scope ' + entry.scope + ' ' + entry.name + location
        : 'remove the entry named ' + JSON.stringify(entry.name) + ' from the ' + entry.scope + ' configuration' + location;
      console.log('  Existing ' + entry.name + ' registration (' + entry.scope + '). To switch to the plugin alone, ' + nextStep + '.');
    }
  }
  if (action === 'uninstall') {
    syncFiles(root, 'remove', preview);
    if (marketplace) console.log('  Marketplace installation is managed by Claude. To remove it: claude plugin uninstall ' + marketplaceId);
    if (!user || !isStandard(user.server)) return true;
    console.log('  ' + (preview ? 'Would run ' : 'Running ') + 'claude mcp remove --scope user fsb');
    return preview || claude(['mcp', 'remove', '--scope', 'user', 'fsb']).status === 0;
  }
  if (marketplace) {
    if (noSkill) {
      console.log('  The marketplace supplies the skill. To switch to MCP only, run claude plugin uninstall ' + marketplaceId
        + ' and then rerun install --claude-code --no-skill.');
      return false;
    }
    if (enabled[marketplaceId] === false) {
      console.log('  FSB is disabled. To use it: claude plugin enable ' + marketplaceId);
      return false;
    }
    if (![manifest, '.mcp.json', 'skills/fsb/SKILL.md'].every(name => existsSync(join(marketplace.installPath, name)))) {
      console.log('  The installed FSB plugin is incomplete. Run claude plugin uninstall ' + marketplaceId
        + ' and then claude plugin install ' + pluginName + ' --marketplace ' + marketplaceSource + '.');
      return false;
    }
    console.log('  Using existing FSB marketplace plugin (' + marketplace.scope + ').');
    syncFiles(root, 'remove', preview);
    return true;
  }
  const personalSkill = existsSync(join(target, 'SKILL.md'));
  if (!noSkill && !entries.length && supportsBundle && !personalSkill) {
    if (enabled[skillsDirId] === false) {
      console.log('  FSB is disabled. To use it: claude plugin enable ' + skillsDirId);
      return false;
    }
    syncFiles(root, 'bundle', preview);
    return true;
  }
  if (existsSync(join(target, '.mcp.json')) && !existsSync(join(target, receiptName))) {
    throw new Error('An existing plugin at ' + target + ' supplies an MCP server. Move it aside before adding a standalone server.');
  }
  if (!entries.length) {
    console.log('  ' + (preview ? 'Would run ' : 'Running ') + 'claude mcp add --scope user fsb -- npx -y fsb-mcp-server@latest');
    if (!preview && claude(['mcp', 'add', '--scope', 'user', 'fsb', '--', 'npx', ...standaloneArgs]).status !== 0) {
      console.error('  Claude could not register fsb. Run the command above to retry.');
      return false;
    }
    if (!preview) console.log('  Added to Claude Code');
  } else {
    console.log('  Using the existing MCP registration: ' + entries.map(entry => entry.name + ' (' + entry.scope + ')').join(', '));
  }
  syncFiles(root, noSkill ? 'remove' : 'guide', preview);
  return true;
}

export function configureClaudeSkill(action: 'install' | 'uninstall', preview: boolean, noSkill: boolean): boolean {
  const root = profile();
  console.log((preview ? '[DRY RUN] ' : '') + 'Claude Code');
  const help = action === 'install' ? claude(['plugin', 'init', '--help']) : undefined;
  if (help && claudeMissing(help)) {
    console.log('  Claude CLI not found. Install Claude Code and rerun the installer for ' + join(root, 'skills', 'fsb') + '.');
    return false;
  }
  const change = { root, action, preview, noSkill, supportsBundle: help?.status === 0 && help.stdout.includes('@skills-dir') };
  if (preview || (action === 'uninstall' && !existsSync(root))) return changeClaudeProfile(change);

  // Serialize the registration decision and its file changes, including transitions to MCP-only mode.
  mkdirSync(root, { recursive: true });
  const lock = join(root, '.fsb-install-lock');
  try {
    mkdirSync(lock);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'EEXIST') {
      throw new Error('Another FSB skill install holds ' + lock + '. Retry when it finishes. '
        + 'If that process has exited, remove the empty lock directory and retry.');
    }
    throw error;
  }
  try {
    return changeClaudeProfile(change);
  } finally {
    rmdirSync(lock);
  }
}
