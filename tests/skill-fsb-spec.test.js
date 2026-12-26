'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const repo = path.resolve(__dirname, '..');
const root = path.join(repo, 'skills', 'fsb');
const read = file => fs.readFileSync(file, 'utf8');
const version = require('../extension/manifest.json').version;

// The shipped frontmatter uses single-line scalars and one flat metadata map.
function stringValue(raw) {
  if (raw.startsWith('"')) return JSON.parse(raw);
  if (/^'(?:[^']|'')*'$/.test(raw)) return raw.slice(1, -1).replace(/''/g, "'");
  assert(raw && !/^(?:[-?:](?:\s|$)|[!&*{}[\]|>@`'"#])/.test(raw), `Expected a string: ${raw}`);
  assert(!/^(?:null|~|true|false|[-+]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[-+]?\d+)?)$/i.test(raw),
    `Quote non-string YAML values: ${raw}`);
  return raw;
}

function frontmatter(source) {
  const match = source.match(/^---\n([\s\S]*?)\n---\n/);
  assert(match, 'Missing SKILL.md frontmatter');
  const fields = Object.create(null);
  let parent;
  for (const line of match[1].split('\n')) {
    const entry = line.match(/^(  )?([\w-]+):(?: (.+))?$/);
    assert(entry, `Unexpected frontmatter line: ${line}`);
    const [, indent, key, raw] = entry;
    if (!indent) parent = key;
    if (indent) assert.equal(parent, 'metadata', 'Only metadata contains a map');
    const target = indent ? fields.metadata : fields;
    assert(target && typeof target === 'object', 'Expected a metadata map');
    assert(!Object.hasOwn(target, key), `Duplicate frontmatter key: ${key}`);
    if (!indent && key === 'metadata') {
      assert.equal(raw, undefined);
      target[key] = Object.create(null);
    } else {
      target[key] = stringValue(raw || '');
      assert.equal(typeof target[key], 'string');
    }
  }
  for (const key of Object.keys(fields)) {
    assert(['name', 'description', 'license', 'compatibility', 'metadata', 'allowed-tools'].includes(key),
      `Unsupported frontmatter field: ${key}`);
  }
  assert.equal(fields.name, path.basename(root));
  assert(fields.description?.includes('Use when') && fields.description.length <= 1024);
  assert(fields.compatibility === undefined || fields.compatibility.length <= 500);
  assert.equal(fields.metadata?.version, version);
  return source.slice(match[0].length);
}

function readDocs(dir) {
  const docs = new Map();
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const file = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      for (const [name, source] of readDocs(file)) docs.set(name, source);
    } else if (entry.name.endsWith('.md')) {
      docs.set(path.relative(root, file), read(file));
    }
  }
  return docs;
}

const reportFields = [
  'change_report', 'change_report_hint', 'dialogs_opened', 'nodes_added', 'nodes_removed',
  'attrs_changed', 'inputs_changed', 'focus_shift', 'title_changed', 'cross_origin', 'mcp_fsb_click',
];
const retired = ['wait_for_element', 'wait_for_stable', 'report_progress', 'start_visual_session', 'end_visual_session', 'back'];

function checkDoc(name, body, known) {
  // This release stamp is maintained by the product version script.
  if (name === 'references/multi-agent-contract.md') {
    const stamp = `current as of v${version}`;
    assert(body.includes(stamp), `Missing contract version: ${stamp}`);
    body = body.replace(stamp, '');
  }
  assert.doesNotMatch(body.replaceAll('127.0.0.1', ''), /\d+\.\d+\.\d+/, name);
  assert.doesNotMatch(body, /\.planning\/|\.\.\/|\b\d+[- ](?:MCP )?tools?\b/i, name);
  for (const [, url] of body.matchAll(/\[[^\]\n]*\]\(([^)\n]+)\)/g)) {
    if (/^https?:\/\//.test(url) || url.startsWith('#')) continue;
    const file = path.resolve(root, path.dirname(name), decodeURIComponent(url.split('#')[0]));
    assert(fs.existsSync(file) && fs.realpathSync(file).startsWith(root + path.sep), `${name}: broken or external link ${url}`);
  }
  for (const [, token] of body.matchAll(/`([a-z][a-z0-9]*(?:_[a-z0-9]+)*)`/g)) {
    assert(!retired.includes(token), `${name}: retired tool ${token}`);
    if (token.includes('_')) {
      assert(known.has(token) || /^(?:vault|credential|payment)_/.test(token), `${name}: unknown token ${token}`);
    }
  }
}

function tableRows(source) {
  return source.split('\n').map(line => line.trim()).filter(line => line.startsWith('|'))
    .map(line => line.slice(1, -1).split('|').map(cell => cell.trim()));
}

function checkToolRows(source, reg, params) {
  const documented = new Set();
  for (const [first, keys] of tableRows(source)) {
    if (first === 'Tool' || /^-+$/.test(first)) continue;
    const name = first.match(/^`(\w+)`$/)?.[1];
    assert(Object.hasOwn(reg, name), `Unknown tool row: ${first}`);
    assert(!documented.has(name), `Duplicate tool row: ${name}`);
    documented.add(name);
    for (const [, key] of keys.matchAll(/`([^`]+)`/g)) {
      assert(params(name).includes(key), `${name} has no ${key} parameter`);
    }
  }
  assert.deepEqual(documented, new Set(Object.keys(reg)), 'Tool reference differs from registry');
}

async function main() {
  const build = path.join(repo, 'mcp/build');
  assert(fs.existsSync(path.join(build, 'runtime.js')), 'run `npm --prefix mcp run build`');
  const load = name => import(pathToFileURL(path.join(build, name)).href);
  const { createRuntime } = await load('runtime.js');
  const { DIAGNOSTIC_LAYER_LABELS: layers } = await load('diagnostics.js');
  const { normalizeMcpVisualClientLabel: clientLabel } = await load('tools/visual-session.js');
  // Since #223 the skill names the four tools of compact mode (--tools compact).
  const { COMPACT_TOOL_NAMES } = await load('compact/classes.js');
  const { server } = createRuntime();
  const reg = server._registeredTools;
  const params = name => Object.keys(reg[name].inputSchema?.shape ?? {});
  const errorLiterals = Array.from(read(path.join(repo, 'mcp/src/errors.ts')).matchAll(/['"]([a-z][a-z0-9_]+)['"]/g), m => m[1]);
  const known = new Set([...Object.keys(reg), ...Object.values(COMPACT_TOOL_NAMES), ...Object.keys(reg).flatMap(params),
    ...Object.keys(layers), ...errorLiterals, ...reportFields]);

  const docs = readDocs(root);
  const skill = docs.get('SKILL.md');
  assert(skill.trimEnd().split('\n').length < 500, 'SKILL.md exceeds the line budget');
  for (const [name, source] of docs) {
    assert.doesNotMatch(source, /[^\x00-\x7F]/, name);
    checkDoc(name, name === 'SKILL.md' ? frontmatter(source) : source, known);
  }

  checkToolRows(docs.get('references/tools.md'), reg, params);
  await assert.rejects(server.validateToolInput(reg.switch_tab,
    { tab_id: 1, visual_reason: 'Select results', client: 'Claude' }, 'switch_tab'), { code: -32602 });

  const clientTable = skill.match(/^[ \t]*\| Host \| `client` \|\n(?:[ \t]*\|[^\n]+\n)+/m);
  assert(clientTable, 'Missing host/client table');
  const clients = tableRows(clientTable[0]).slice(2);
  assert(clients.length > 0, 'Client table has no labels');
  for (const [, label] of clients) {
    assert.match(label, /^`[^`]+`$/);
    assert.notEqual(clientLabel(label.slice(1, -1)), null, `Rejected client label ${label}`);
  }
  // An app's full name maps to its label (#223), so the hosts named in the table work too.
  assert.equal(clientLabel('Claude Code'), 'Claude');
  assert.equal(clientLabel('Gemini CLI'), 'Gemini');
  assert.equal(clientLabel('GitHub Copilot'), 'Copilot');

  const setup = docs.get('references/setup.md');
  const doctorRows = tableRows(setup).filter(([first]) => first.startsWith('`'))
    .map(([id, label]) => [id.slice(1, -1), label]);
  assert.equal(doctorRows.length, Object.keys(layers).length);
  assert.deepEqual(Object.fromEntries(doctorRows), layers);

  const { command, args } = JSON.parse(setup.match(/```json\n([\s\S]+?)\n```/)[1]).mcpServers.fsb;
  const install = read(path.join(repo, 'mcp/src/install.ts'));
  assert.equal([command, ...args].join(' '), install.match(/const STDIO_COMMAND = '([^']+)'/)[1]);
  const usage = docs.get('USAGE.md');
  assert(usage.includes('https://chromewebstore.google.com/detail/badgafnfchcihdfnjneklogedcdkmjfk'));
  assert(usage.includes('https://github.com/fullselfbrowsing/FSB/releases'));
  console.log('FSB skill matches the registered MCP tools, doctor, client labels and installer.');
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
