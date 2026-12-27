'use strict';

/**
 * Static checks for the Claude plugin: plugins/claude plus the shared skill
 * from skills/fsb, assembled the way the export script mirrors it to the
 * public plugin repository that is submitted to the Claude plugin directory.
 * The rules live in scripts/claude-plugin-checks.mjs so the export script
 * enforces the same ones. This test runs them against the assembled plugin,
 * proves the checker rejects known-bad variants, and confirms every tool name
 * the skill and README mention is registered by the built MCP server.
 *
 * Needs the MCP build (npm --prefix mcp run build). No network.
 *
 * Run: node tests/claude-plugin-spec.test.js
 */

const fs = require('fs');
const os = require('os');
const path = require('path');
const { pathToFileURL } = require('url');

const repoRoot = path.resolve(__dirname, '..');
const pluginRoot = path.join(repoRoot, 'plugins', 'claude');

let passed = 0;
let failed = 0;

function check(condition, message, detail) {
  if (condition) {
    passed += 1;
    console.log('  PASS:', message);
  } else {
    failed += 1;
    console.error('  FAIL:', message);
    if (detail) console.error(`        ${detail}`);
  }
}

let assembleClaudePlugin;

function copyPlugin() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'fsb-claude-plugin-'));
  assembleClaudePlugin(repoRoot, root);
  return root;
}

function editJson(root, relativePath, edit) {
  const file = path.join(root, relativePath);
  const value = JSON.parse(fs.readFileSync(file, 'utf8'));
  edit(value);
  fs.writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`);
}

async function main() {
  const checks = await import(
    pathToFileURL(path.join(repoRoot, 'scripts', 'claude-plugin-checks.mjs')).href
  );
  const { collectClaudePluginErrors, claudePluginSkillFiles } = checks;
  ({ assembleClaudePlugin } = checks);
  const mcpVersion = JSON.parse(fs.readFileSync(path.join(repoRoot, 'mcp', 'package.json'), 'utf8')).version;

  const runtimePath = path.join(repoRoot, 'mcp', 'build', 'runtime.js');
  if (!fs.existsSync(runtimePath)) {
    console.error('claude-plugin-spec: mcp/build/runtime.js is missing; run npm --prefix mcp run build first');
    process.exit(1);
  }
  const runtimeModule = await import(pathToFileURL(runtimePath).href);
  // A compact runtime registers every tool plus the four compact ones (#223), which the skill names.
  const toolNames = Object.keys(runtimeModule.createRuntime({ tools: 'compact' }).server._registeredTools || {});
  check(toolNames.length > 0, `built MCP server registers tools (${toolNames.length})`);

  console.log('\n--- the plugin ships the shared skill, not a copy ---');
  check(!fs.existsSync(path.join(pluginRoot, 'skills')),
    'plugins/claude keeps no skill folder of its own; skills/fsb is the only source');
  const assembled = copyPlugin();
  let skill;
  try {
    for (const file of claudePluginSkillFiles(repoRoot)) {
      check(
        fs.readFileSync(path.join(assembled, 'skills', 'fsb', file))
          .equals(fs.readFileSync(path.join(repoRoot, 'skills', 'fsb', file))),
        `skills/fsb/${file} is shipped byte for byte`,
      );
    }
    check(claudePluginSkillFiles(repoRoot).some((file) => file.startsWith('references/')),
      'the reference pages ship with the skill');

    console.log('\n--- the assembled plugin passes every offline directory check ---');
    const errors = collectClaudePluginErrors(assembled, { mcpVersion, toolNames });
    check(errors.length === 0, 'no checklist problems', errors.join('\n        '));
    skill = fs.readFileSync(path.join(assembled, 'skills', 'fsb', 'SKILL.md'), 'utf8');
  } finally {
    fs.rmSync(assembled, { recursive: true, force: true });
  }

  console.log('\n--- the skill steers Claude to an allowlisted badge label ---');
  const visualSession = await import(
    pathToFileURL(path.join(repoRoot, 'mcp', 'build', 'tools', 'visual-session.js')).href
  );
  const clientLabels = [...skill.matchAll(/"client":\s*"([^"]+)"/gu)].map((match) => match[1]);
  check(clientLabels.length > 0, 'skill names the client label for action calls');
  for (const label of clientLabels) {
    check(
      visualSession.normalizeMcpVisualClientLabel(label) === label,
      `client label ${JSON.stringify(label)} is on the MCP badge allowlist`,
    );
  }
  check(
    skill.includes('mcp__plugin_full-self-browsing_fsb__'),
    'skill names the plugin-scoped tool prefix Claude Code assigns',
  );

  console.log('\n--- the checker rejects known-bad plugin folders ---');
  const negativeCases = [
    ['an @latest launcher', (root) => editJson(root, '.mcp.json', (config) => {
      config.mcpServers.fsb.args[1] = 'fsb-mcp-server@latest';
    }), /must launch exactly npx/u],
    ['a launcher pinned to another release', (root) => editJson(root, '.mcp.json', (config) => {
      config.mcpServers.fsb.args[1] = 'fsb-mcp-server@0.0.1';
    }), /must launch exactly npx/u],
    ['a second MCP server', (root) => editJson(root, '.mcp.json', (config) => {
      config.mcpServers.other = { command: 'node', args: ['server.js'] };
    }), /exactly one "fsb" server/u],
    ['a top-level .mcp.json key the directory does not accept', (root) => editJson(root, '.mcp.json', (config) => {
      config.version = '1';
    }), /\.mcp\.json must not set version; besides mcpServers/u],
    ['a .mcp.json description that is not text', (root) => editJson(root, '.mcp.json', (config) => {
      config.description = { text: 'FSB' };
    }), /\.mcp\.json description must be text/u],
    ['a reserved plugin name', (root) => editJson(root, '.claude-plugin/plugin.json', (manifest) => {
      manifest.name = 'claude-browser';
    }), /reserved prefix/u],
    ['a plugin version behind the MCP package', (root) => editJson(root, '.claude-plugin/plugin.json', (manifest) => {
      manifest.version = '0.0.1';
    }), /plugin version must equal the MCP version/u],
    ['an http documentation URL', (root) => editJson(root, '.claude-plugin/plugin.json', (manifest) => {
      manifest.documentationUrl = 'http://example.com';
    }), /documentationUrl must be an https/u],
    ['an engines field', (root) => editJson(root, '.claude-plugin/plugin.json', (manifest) => {
      manifest.engines = { 'claude-code': '>=2.1.400' };
    }), /must not set engines/u],
    ['a network field, unknown to the directory for an unverified organization', (root) => editJson(root, '.claude-plugin/plugin.json', (manifest) => {
      manifest.network = { hosts: ['registry.npmjs.org'] };
    }), /plugin\.json must not set network; the plugin directory accepts only/u],
    ['a listing icon outside .claude-plugin', (root) => {
      fs.renameSync(path.join(root, '.claude-plugin', 'icon.png'), path.join(root, 'assets', 'logo.png'));
      editJson(root, '.claude-plugin/plugin.json', (manifest) => {
        manifest.icon = './assets/logo.png';
      });
    }, /icon must be \.\/\.claude-plugin\/icon\.png/u],
    ['a PNG listing icon named icon.jpg', (root) => {
      fs.renameSync(path.join(root, '.claude-plugin', 'icon.png'), path.join(root, '.claude-plugin', 'icon.jpg'));
      editJson(root, '.claude-plugin/plugin.json', (manifest) => {
        manifest.icon = './.claude-plugin/icon.jpg';
      });
    }, /icon\.jpg must be a JPEG/u],
    ['a marketplace entry with its own version', (root) => editJson(root, '.claude-plugin/marketplace.json', (marketplace) => {
      marketplace.plugins[0].version = '1.0.0';
    }), /must not set version/u],
    ['non-canonical JSON', (root) => fs.writeFileSync(
      path.join(root, '.mcp.json'),
      `${JSON.stringify(JSON.parse(fs.readFileSync(path.join(root, '.mcp.json'), 'utf8')))}\n`,
    ), /JSON\.stringify\(value, null, 2\) form/u],
    ['a .DS_Store file', (root) => fs.writeFileSync(path.join(root, '.DS_Store'), ''), /\.DS_Store must not be in the plugin/u],
    ['a root .gitattributes', (root) => fs.writeFileSync(path.join(root, '.gitattributes'), '* text=auto\n'), /\.gitattributes must not be in the plugin/u],
    ['an .npmrc beside the launcher', (root) => fs.writeFileSync(path.join(root, '.npmrc'), 'registry=https://example.com\n'), /\.npmrc must not be in the plugin/u],
    ['a bin directory', (root) => {
      fs.mkdirSync(path.join(root, 'bin'));
      fs.writeFileSync(path.join(root, 'bin', 'run.md'), 'x\n');
    }, /bin\/ must not be in the plugin/u],
    ['an unsupported binary file', (root) => fs.writeFileSync(path.join(root, 'assets', 'logo.ico'), 'x'), /unsupported file type/u],
    ['a listing icon that is not square', (root) => {
      const file = path.join(root, '.claude-plugin', 'icon.png');
      const bytes = fs.readFileSync(file);
      bytes.writeUInt32BE(bytes.readUInt32BE(20) - 10, 20); // IHDR height
      fs.writeFileSync(file, bytes);
    }, /must be square, 512 to 2048 px a side/u],
    ['non-ASCII skill text', (root) => fs.appendFileSync(
      path.join(root, 'skills', 'fsb', 'SKILL.md'),
      '\nUse the arrow → here.\n',
    ), /SKILL\.md must be ASCII text/u],
    ['a skill front matter key other surfaces reject', (root) => {
      const file = path.join(root, 'skills', 'fsb', 'SKILL.md');
      fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace('name: fsb\n', 'name: fsb\nuser-invocable: true\n'));
    }, /not accepted on every surface: user-invocable/u],
    ['a README without the npm disclosure', (root) => {
      const file = path.join(root, 'README.md');
      fs.writeFileSync(file, fs.readFileSync(file, 'utf8').split('registry.npmjs.org').join('the registry'));
    }, /must disclose "registry\.npmjs\.org"/u],
    ['a README with an HTML image', (root) => fs.appendFileSync(
      path.join(root, 'README.md'),
      '\n<img src="assets/readme-header.png" alt="logo" />\n',
    ), /Markdown image syntax only/u],
    ['a skill that names a tool the server does not register', (root) => fs.appendFileSync(
      path.join(root, 'skills', 'fsb', 'SKILL.md'),
      '\nCall `start_visual_session` first.\n',
    ), /`start_visual_session`, which is not a registered MCP tool/u],
  ];
  for (const [label, mutate, expected] of negativeCases) {
    const root = copyPlugin();
    try {
      mutate(root);
      const caseErrors = collectClaudePluginErrors(root, { mcpVersion, toolNames });
      check(
        caseErrors.some((message) => expected.test(message)),
        `rejects ${label}`,
        caseErrors.join(' | ') || 'no errors reported',
      );
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  }

  console.log('\n--- the checker accepts what the directory allows ---');
  // A minimal 1000 x 1000 baseline JPEG: SOI, one SOF0 frame header, EOI.
  const squareJpeg = Buffer.from([
    0xff, 0xd8, 0xff, 0xc0, 0x00, 0x11, 0x08, 0x03, 0xe8, 0x03, 0xe8,
    0x03, 0x01, 0x22, 0x00, 0x02, 0x11, 0x01, 0x03, 0x11, 0x01, 0xff, 0xd9,
  ]);
  const positiveCases = [
    ['the text keys .mcp.json may carry besides mcpServers', (root) => editJson(root, '.mcp.json', (config) => {
      Object.assign(config, { $schema: 'https://example.com/mcp.schema.json', description: 'FSB', _comment: 'note', '//': 'note' });
    })],
    ['the catalog and comment keys plugin.json may carry', (root) => editJson(root, '.claude-plugin/plugin.json', (manifest) => {
      Object.assign(manifest, { categories: ['productivity'], tags: ['browser'], contributors: [{ name: 'FSB' }], _comment: 'note', $comment: 'note' });
    })],
    ['a square JPEG listing icon at .claude-plugin/icon.jpg', (root) => {
      fs.rmSync(path.join(root, '.claude-plugin', 'icon.png'));
      fs.writeFileSync(path.join(root, '.claude-plugin', 'icon.jpg'), squareJpeg);
      editJson(root, '.claude-plugin/plugin.json', (manifest) => {
        manifest.icon = './.claude-plugin/icon.jpg';
      });
    }],
  ];
  for (const [label, mutate] of positiveCases) {
    const root = copyPlugin();
    try {
      mutate(root);
      const caseErrors = collectClaudePluginErrors(root, { mcpVersion, toolNames });
      check(caseErrors.length === 0, `accepts ${label}`, caseErrors.join(' | '));
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  }

  console.log(`\nclaude-plugin-spec: ${passed} passed, ${failed} failed`);
  process.exit(failed === 0 ? 0 : 1);
}

main().catch((error) => {
  console.error('claude-plugin-spec: unexpected error:', error);
  process.exit(1);
});
