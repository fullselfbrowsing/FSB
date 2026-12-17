'use strict';

const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

let passed = 0;
let failed = 0;

function assert(cond, msg) {
  if (cond) {
    passed++;
    console.log('  PASS:', msg);
  } else {
    failed++;
    console.error('  FAIL:', msg);
  }
}

function assertEqual(actual, expected, msg) {
  assert(actual === expected, `${msg} (expected: ${expected}, got: ${actual})`);
}

function assertIncludes(text, needle, msg) {
  assert(text.includes(needle), `${msg} (missing: ${needle})`);
}

const repoRoot = path.resolve(__dirname, '..');
const cliPath = path.join(repoRoot, 'mcp', 'build', 'index.js');
const packageReadmePath = path.join(repoRoot, 'mcp', 'README.md');
const rootReadmePath = path.join(repoRoot, 'README.md');

const requiredSetupLines = [
  {
    label: 'Claude Code uses the user-scoped MCP install command',
    needles: ['claude mcp add --scope user fsb -- npx -y fsb-mcp-server@latest'],
  },
  {
    label: 'Codex documents ~/.codex/config.toml and the mcp_servers TOML block',
    needles: ['~/.codex/config.toml', '[mcp_servers.fsb]'],
  },
  {
    label: 'VS Code documents mcp.json with a top-level servers object and stdio transport',
    needles: ['mcp.json', '"servers"', '"type": "stdio"'],
  },
  {
    label: 'Grok Build (formerly Cursor) documents ~/.cursor/mcp.json and a restart or reload step',
    needles: ['Grok Build (formerly Cursor)', '~/.cursor/mcp.json', 'restart'],
  },
  {
    label: 'Antigravity documents the current and older config files and the Manage MCP Servers refresh',
    needles: ['~/.gemini/config/mcp_config.json', '~/.gemini/antigravity/mcp_config.json', 'Manage MCP Servers'],
  },
  {
    label: 'Cline documents the shared settings file and the request timeout it needs',
    needles: ['~/.cline/data/settings/cline_mcp_settings.json', 'CLINE_MCP_SETTINGS_PATH', '"timeout": 1800'],
  },
  {
    label: 'OpenCode includes the manual mcp.local snippet',
    needles: ['OpenCode', '"mcp"', '"type": "local"', '"command": ["npx", "-y", "fsb-mcp-server@latest"]'],
  },
  {
    label: 'T3 Code documents its settings file, T3CODE_HOME and Settings > Tools',
    needles: ['T3 Code', '~/.t3/userdata/settings.json', 'T3CODE_HOME', 'Settings > Tools'],
  },
  {
    label: 'Goose pins its split YAML package argument to npm latest',
    needles: ['Goose (Block)', '- fsb-mcp-server@latest'],
  },
  {
    label: 'JetBrains pins its separate arguments field to npm latest',
    needles: ['JetBrains (AI Assistant / Junie)', 'Arguments: -y fsb-mcp-server@latest'],
  },
  {
    label: 'OpenClaw is called out as a manual or unsupported fallback',
    needles: ['OpenClaw', 'manual', 'unsupported'],
  },
  {
    label: 'Setup guidance routes broken installs to doctor and status --watch first',
    needles: ['doctor', 'status --watch'],
  },
];

const requiredReadmeMarkers = [
  'OpenCode',
  'T3 Code',
  'T3CODE_HOME',
  'OpenClaw',
  'status --watch',
  'doctor',
  'scope user',
  'config.toml',
  'mcp.json',
  'refresh',
];

function run() {
  const result = spawnSync('node', [cliPath, 'setup'], {
    cwd: repoRoot,
    encoding: 'utf8',
  });
  const output = `${result.stdout}${result.stderr}`;
  const packageReadme = fs.readFileSync(packageReadmePath, 'utf8');
  const rootReadme = fs.readFileSync(rootReadmePath, 'utf8');

  console.log('\n--- setup command ---');
  assertEqual(result.status, 0, 'setup exits cleanly');
  assertIncludes(output, 'FSB MCP install snippets', 'setup prints the install snippet header');

  console.log('\n--- host guidance contract ---');
  for (const contract of requiredSetupLines) {
    for (const needle of contract.needles) {
      assertIncludes(output, needle, contract.label);
    }
  }
  const unpinnedSetupCommands = output.match(/fsb-mcp-server(?!@latest|%40latest)/gu) || [];
  assertEqual(
    unpinnedSetupCommands.length,
    0,
    'setup output contains no unpinned MCP package invocation',
  );

  // The install link format takes one server's config, base64-encoded, with the
  // name in its own parameter. Plain JSON wrapped in the name does not decode.
  console.log('\n--- Grok Build (formerly Cursor) install link ---');
  const deeplink = output.match(/cursor:\/\/anysphere\.cursor-deeplink\/mcp\/install\?\S+/u)?.[0];
  assert(Boolean(deeplink), 'setup prints the install link');
  if (deeplink) {
    const link = new URL(deeplink);
    assertEqual(link.searchParams.get('name'), 'fsb', 'the install link names the server');
    let config = null;
    try {
      config = JSON.parse(Buffer.from(link.searchParams.get('config') || '', 'base64').toString('utf8'));
    } catch (_error) {
      config = null;
    }
    assertEqual(
      JSON.stringify(config),
      JSON.stringify({ command: 'npx', args: ['-y', 'fsb-mcp-server@latest'] }),
      'the install link carries the server config alone, base64-encoded',
    );
  }

  console.log('\n--- readme parity ---');
  const clientGuide = fs.readFileSync(path.join(repoRoot, 'mcp/docs/clients.md'), 'utf8');
  for (const needle of requiredReadmeMarkers) {
    assertIncludes(clientGuide + packageReadme, needle, `the package guides cover ${needle}`);
  }
  for (const doc of [packageReadme, rootReadme]) {
    for (const flag of ['--claude-code', '--codex', '--cursor']) {
      assertIncludes(doc, `npx -y fsb-mcp-server@latest install ${flag}`, 'featured install command');
    }
    assertIncludes(doc, 'docs/clients.md', 'the quick start links to all clients');
  }

  console.log(`\n=== Results: ${passed} passed, ${failed} failed ===`);
  process.exit(failed > 0 ? 1 : 0);
}

run();
