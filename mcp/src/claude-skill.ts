import { spawnSync, type SpawnSyncReturns } from 'node:child_process';
import { existsSync, mkdirSync, rmdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { pluginManifest, readJson, receiptName, syncSkillFiles, type SkillMode } from './skill-files.js';

// The Full Self Browsing plugin, from its own marketplace repository and as the
// skills-dir bundle this installer writes. Both carry the same plugin name.
const pluginName = 'full-self-browsing';
const marketplaceId = pluginName + '@full-self-browsing';
const marketplaceSource = 'fullselfbrowsing/fsb-claude-plugin';
const skillsDirId = pluginName + '@skills-dir';
const manifest = pluginManifest;
const standaloneArgs = ['-y', 'fsb-mcp-server@latest'];

function profile(env: NodeJS.ProcessEnv = process.env) {
  return resolve(env.CLAUDE_CONFIG_DIR?.trim() || join(homedir(), '.claude'));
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

// The profile's skills folder holds the bundle or the plain skill.
function syncFiles(root: string, mode: SkillMode, preview: boolean) {
  return syncSkillFiles(join(root, 'skills'), mode, preview);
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

// How to remove one registration: the CLI command, or the entry to delete
// when its name is not a word the CLI takes.
function removalStep(entry: ReturnType<typeof standaloneEntries>[number]): string {
  const location = entry.directory ? ' in ' + entry.directory : '';
  return /^[A-Za-z0-9_][A-Za-z0-9_-]*$/.test(entry.name)
    ? 'run claude mcp remove --scope ' + entry.scope + ' ' + entry.name + location
    : 'remove the entry named ' + JSON.stringify(entry.name) + ' from the ' + entry.scope + ' configuration' + location;
}

// What a change to Claude Code did: true when it is done, false when it
// failed. An uninstall can also end 'kept', when an FSB registration that
// install does not add is still there, or 'absent', when it found nothing of
// FSB's. Neither counts as a client FSB was removed from.
export type ClaudeOutcome = boolean | 'kept' | 'absent';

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

/** Whether the Claude Code CLI answers on this machine: how an install that names no agent finds it. */
export function claudeCodeDetected(): boolean {
  const probe = claude(['--version']);
  return !probe.error && probe.status === 0;
}

interface ClaudeChange {
  root: string;
  action: 'install' | 'uninstall';
  preview: boolean;
  noSkill: boolean;
  supportsBundle: boolean;
}

function changeClaudeProfile({ root, action, preview, noSkill, supportsBundle }: ClaudeChange): ClaudeOutcome {
  const entries = standaloneEntries(root);
  const user = entries.find(entry => entry.scope === 'user' && entry.name === 'fsb');
  const marketplace = marketplaceInstalls(root).find(entry => entry.scope === 'user' || entry.projectPath === process.cwd());
  const enabled = readJson(join(root, 'settings.json')).enabledPlugins || {};
  const target = join(root, 'skills', 'fsb');
  for (const entry of entries) {
    if (action === 'install' && (marketplace || !isStandard(entry.server) || entry.scope !== 'user' || entry.name !== 'fsb')) {
      console.log('  Existing ' + entry.name + ' registration (' + entry.scope + '). To switch to the plugin alone, ' + removalStep(entry) + '.');
    }
  }
  if (action === 'uninstall') {
    const files = syncFiles(root, 'remove', preview);
    // Uninstall removes the registration install adds and no other. Any other
    // was written by the user or another tool, so it stays, and the run says
    // so with the command that removes it.
    const removable = user && isStandard(user.server) ? user : undefined;
    const kept = entries.filter(entry => entry !== removable);
    for (const entry of kept) {
      console.log('  ' + (preview ? 'Would keep' : 'Kept') + ' the ' + entry.name + ' registration (' + entry.scope
        + '), which is not the one install adds. To remove it, ' + removalStep(entry) + '.');
    }
    if (marketplace) console.log('  Marketplace installation is managed by Claude. To remove it: claude plugin uninstall ' + marketplaceId);
    if (removable) {
      console.log('  ' + (preview ? 'Would run ' : 'Running ') + 'claude mcp remove --scope user fsb');
      if (!preview && claude(['mcp', 'remove', '--scope', 'user', 'fsb']).status !== 0) return false;
    }
    if (kept.length || marketplace) return 'kept';
    if (removable || files.removed || files.kept) return true;
    console.log('  FSB not configured in Claude Code');
    return 'absent';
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

export function configureClaudeSkill(action: 'install' | 'uninstall', preview: boolean, noSkill: boolean): ClaudeOutcome {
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
