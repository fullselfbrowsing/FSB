// Called after the release packaging suite installs the tarball with its source copy removed.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { spawnSync } = require('node:child_process');

module.exports = function verifyClaudeSkill(pkg, fixture) {
  const source = path.join(__dirname, '../skills/fsb');
  const bundle = path.join(pkg, 'build/skills/fsb');
  const refs = fs.readdirSync(path.join(source, 'references'));
  const docs = ['SKILL.md', 'USAGE.md', ...refs.map(name => 'references/' + name)];
  const manifests = ['.mcp.json', '.claude-plugin/plugin.json'];
  for (const name of [...docs, ...manifests]) {
    assert.deepEqual(fs.readFileSync(path.join(bundle, name)), fs.readFileSync(path.join(source, name)), name);
  }
  assert.deepEqual(require(path.join(bundle, '.mcp.json')).mcpServers.fsb.args,
    ['-y', 'fsb-mcp-server@' + require(path.join(pkg, 'package.json')).version]);

  const root = path.join(fixture, 'claude-profile');
  const target = path.join(root, 'skills/fsb');
  const skill = path.join(target, 'skills/fsb');
  const globalConfig = path.join(root, '.claude.json');
  const bin = path.join(fixture, 'bin');
  fs.mkdirSync(bin, { recursive: true });
  // The host CLI is optional in CI. Simulate only its help and external config edits.
  fs.writeFileSync(path.join(bin, 'claude'), `#!/usr/bin/env node
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const args = process.argv.slice(2);
const config = path.join(process.env.CLAUDE_CONFIG_DIR, '.claude.json');
if (args.join(' ') === 'plugin init --help') console.log('auto-loads as full-self-browsing@skills-dir');
else if (args.join(' ') === 'mcp add --scope user fsb -- npx -y fsb-mcp-server@latest') {
  fs.mkdirSync(path.dirname(config), {recursive:true});
  fs.writeFileSync(config, JSON.stringify({mcpServers:{fsb:{type:'stdio',command:'npx',args:args.slice(-2)}}}));
} else if (args.join(' ') === 'mcp remove --scope user fsb') fs.writeFileSync(config, '{}');
else process.exit(1);
`, { mode: 0o755 });
  const env = { ...process.env, HOME: fixture, CLAUDE_CONFIG_DIR: root,
    PATH: bin + path.delimiter + process.env.PATH };
  function cli(action, ...args) {
    const result = spawnSync(process.execPath,
      [path.join(pkg, 'build/index.js'), action, '--claude-code', ...(action === 'install' ? ['--no-native-host'] : []), ...args],
      { cwd: fixture, env, encoding: 'utf8' });
    assert.equal(result.status, 0, result.stdout + result.stderr);
    return result.stdout;
  }
  assert.match(cli('install', '--dry-run'), /Would write/);
  assert.equal(fs.existsSync(root), false);
  cli('install');
  assert.equal(fs.existsSync(globalConfig), false, 'a fresh bundle has one MCP definition');
  for (const name of docs) assert.deepEqual(fs.readFileSync(path.join(skill, name)), fs.readFileSync(path.join(bundle, name)));
  for (const name of manifests) assert.deepEqual(fs.readFileSync(path.join(target, name)), fs.readFileSync(path.join(bundle, name)));
  assert.equal(fs.existsSync(path.join(target, 'SKILL.md')), false, 'no independent personal skill shadows marketplace installs');
  assert.doesNotMatch(cli('install'), /Writing /);
  // Exercise a release upgrade with an older managed guide and a retired reference.
  const receiptPath = path.join(target, '.fsb-install.json');
  const receipt = JSON.parse(fs.readFileSync(receiptPath, 'utf8'));
  for (const name of ['SKILL.md', 'references/retired.md']) {
    fs.writeFileSync(path.join(skill, name), 'Previous release');
    receipt.files['skills/fsb/' + name] = createHash('sha256').update('Previous release').digest('hex');
  }
  fs.writeFileSync(receiptPath, JSON.stringify(receipt));
  fs.unlinkSync(path.join(skill, 'references/errors.md'));
  fs.writeFileSync(path.join(skill, 'USAGE.md'), 'My copy');
  assert.match(cli('install'), /Writing .*errors.md/);
  assert.deepEqual(fs.readFileSync(path.join(skill, 'SKILL.md')), fs.readFileSync(path.join(bundle, 'SKILL.md')));
  assert.equal(fs.existsSync(path.join(skill, 'references/retired.md')), false);
  assert.equal(fs.readFileSync(path.join(skill, 'USAGE.md'), 'utf8'), 'My copy');
  assert.match(cli('uninstall', '--dry-run'), /Would remove/);
  assert.equal(fs.existsSync(path.join(skill, 'SKILL.md')), true);
  cli('uninstall');
  assert.equal(fs.existsSync(path.join(target, '.mcp.json')), false);
  assert.equal(fs.readFileSync(path.join(skill, 'USAGE.md'), 'utf8'), 'My copy');
  cli('install', '--no-skill');
  const standalone = fs.readFileSync(globalConfig, 'utf8');
  assert.equal(fs.existsSync(path.join(target, 'SKILL.md')), false);
  cli('install');
  assert.equal(fs.readFileSync(globalConfig, 'utf8'), standalone);
  assert.equal(fs.existsSync(path.join(target, 'SKILL.md')), true);
  assert.equal(fs.existsSync(path.join(target, '.mcp.json')), false);
  const custom = JSON.stringify({ mcpServers: { fsb: { command: 'my-fsb' } } });
  fs.writeFileSync(globalConfig, custom);
  assert.match(cli('install'), /claude mcp remove --scope user fsb/);
  // Uninstall leaves a registration install does not add, and says so.
  assert.match(cli('uninstall'),
    /Kept the fsb registration \(user\), which is not the one install adds\. To remove it, run claude mcp remove --scope user fsb\./);
  assert.equal(fs.readFileSync(globalConfig, 'utf8'), custom);
  // uninstall --all counts Claude Code only when its registration goes.
  function previewAll() {
    const result = spawnSync(process.execPath, [path.join(pkg, 'build/index.js'), 'uninstall', '--all', '--dry-run'],
      { cwd: fixture, env: { ...env, USERPROFILE: fixture }, encoding: 'utf8' });
    assert.equal(result.status, 0, result.stdout + result.stderr);
    const count = /Would remove from (\d+) of \d+ platforms/.exec(result.stdout);
    assert.ok(count, result.stdout);
    return { output: result.stdout, removed: Number(count[1]) };
  }
  const keptAll = previewAll();
  assert.match(keptAll.output, /Would keep the fsb registration \(user\)/);
  fs.writeFileSync(globalConfig, standalone);
  const removedAll = previewAll();
  assert.match(removedAll.output, /Would run claude mcp remove --scope user fsb/);
  assert.equal(removedAll.removed, keptAll.removed + 1, 'a kept registration is not counted as removed');
  assert.equal(fs.readFileSync(globalConfig, 'utf8'), standalone, 'a preview changes nothing');

  const alias = JSON.stringify({ mcpServers: { browser: { command: 'npx', args: ['-y', 'fsb-mcp-server@latest'] } } });
  fs.writeFileSync(globalConfig, alias);
  assert.match(cli('install'), /claude mcp remove --scope user browser/);
  assert.equal(fs.existsSync(path.join(target, '.mcp.json')), false);
  assert.match(cli('uninstall'), /Kept the browser registration \(user\).*claude mcp remove --scope user browser\./);
  assert.equal(fs.readFileSync(globalConfig, 'utf8'), alias);

  fs.writeFileSync(globalConfig, '{}');
  assert.match(cli('uninstall'), /FSB not configured in Claude Code/);
  // The marketplace plugin (fullselfbrowsing/fsb-claude-plugin) keeps its skill under skills/fsb.
  const installPath = path.join(fixture, 'marketplace-plugin');
  for (const name of [...docs.map(doc => 'skills/fsb/' + doc), ...manifests]) {
    fs.mkdirSync(path.dirname(path.join(installPath, name)), { recursive: true });
    fs.copyFileSync(path.join(bundle, name.replace(/^skills\/fsb\//, '')), path.join(installPath, name));
  }
  const marketplaceId = 'full-self-browsing@full-self-browsing';
  fs.mkdirSync(path.join(root, 'plugins'));
  fs.writeFileSync(path.join(root, 'plugins/installed_plugins.json'),
    JSON.stringify({ plugins: { [marketplaceId]: [{ scope: 'user', installPath }] } }));
  fs.writeFileSync(path.join(root, 'settings.json'), JSON.stringify({ enabledPlugins: { [marketplaceId]: true } }));
  assert.match(cli('install'), /Using existing FSB marketplace plugin/);
  assert.equal(fs.existsSync(path.join(target, '.mcp.json')), false);
  fs.unlinkSync(path.join(installPath, 'skills/fsb/SKILL.md'));
  const incomplete = spawnSync(process.execPath,
    [path.join(pkg, 'build/index.js'), 'install', '--claude-code', '--no-native-host'], { cwd: fixture, env, encoding: 'utf8' });
  assert.match(incomplete.stdout, /claude plugin install full-self-browsing --marketplace fullselfbrowsing\/fsb-claude-plugin/);

  // Every other agent with a skills folder gets the plain skill from the same
  // packaged copy. USERPROFILE keeps the run inside the fixture on Windows,
  // where Node reads the home directory from it and never from HOME.
  fs.mkdirSync(path.join(fixture, '.codex'), { recursive: true });
  const agentSkill = path.join(fixture, '.agents/skills/fsb');
  const codex = spawnSync(process.execPath,
    [path.join(pkg, 'build/index.js'), 'install', '--codex', '--no-native-host'],
    { cwd: fixture, env: { ...env, USERPROFILE: fixture }, encoding: 'utf8' });
  assert.equal(codex.status, 0, codex.stdout + codex.stderr);
  assert.match(codex.stdout, /Installed the FSB skill for Codex CLI/);
  for (const name of docs) {
    assert.deepEqual(fs.readFileSync(path.join(agentSkill, name)), fs.readFileSync(path.join(bundle, name)), name);
  }
  for (const name of manifests) {
    assert.equal(fs.existsSync(path.join(agentSkill, name)), false, 'the plain skill carries no plugin file: ' + name);
  }
};
