'use strict';

/**
 * The MCP tool list has a size budget (#223).
 *
 * A client is sent the whole list, names, descriptions and schemas, before its
 * first call, so every character here is paid for in every session. Text that
 * many tools share is a few words on each tool; the full rules are stated once,
 * in the server's instructions (mcp/src/server.ts).
 *
 * The list is read over the wire, as a host reads it (see
 * tests/mcp-tool-annotations.test.js). createRuntime() binds no port.
 *
 * Run after building: npm --prefix mcp run build && node tests/tool-list-budget.test.js
 */

const path = require('path');
const { pathToFileURL } = require('url');

const REPO_ROOT = path.resolve(__dirname, '..');
const SDK_ROOT = path.join(REPO_ROOT, 'mcp', 'node_modules', '@modelcontextprotocol', 'sdk', 'dist', 'esm');

// 137,382 characters before the shared text was cut, 104,320 after. Raise this
// only for a new tool or argument, never for text that repeats across tools.
const LIST_BUDGET = 106_000;
// The longest text ten or more tools may share.
const SHARED_TEXT_BUDGET = 90;
const SHARED_BY = 10;
// Claude Code cuts a server's instructions off after about this many characters.
const INSTRUCTIONS_BUDGET = 2_000;

let passed = 0;
let failed = 0;
function check(cond, msg) {
  if (cond) { passed++; console.log('  PASS:', msg); } else { failed++; console.error('  FAIL:', msg); }
}

const importFile = (...parts) => import(pathToFileURL(path.join(...parts)).href);

async function run() {
  const { createRuntime } = await importFile(REPO_ROOT, 'mcp', 'build', 'runtime.js');
  const { Client } = await importFile(SDK_ROOT, 'client', 'index.js');
  const { InMemoryTransport } = await importFile(SDK_ROOT, 'inMemory.js');
  const { server } = createRuntime();
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: 'fsb-tool-list-test', version: '1.0.0' });
  await server.connect(serverTransport);
  await client.connect(clientTransport);
  const { tools } = await client.listTools();
  const instructions = client.getInstructions() || '';
  await client.close();
  await server.close();

  console.log('--- the tool list fits its budget ---');
  const size = JSON.stringify(tools).length;
  check(tools.length > 0, `the server lists its tools (${tools.length})`);
  check(size <= LIST_BUDGET, `the list is ${size} characters, at most ${LIST_BUDGET}`);

  console.log('--- shared text stays short ---');
  // Every sentence of a tool's description, and every argument's description.
  const users = new Map();
  for (const tool of tools) {
    const texts = [
      ...String(tool.description || '').split(/(?<=\.)\s+/),
      ...Object.values(tool.inputSchema.properties || {}).map((property) => property.description || ''),
    ];
    for (const text of new Set(texts)) users.set(text, (users.get(text) || 0) + 1);
  }
  const long = [...users].filter(([text, count]) => count >= SHARED_BY && text.length > SHARED_TEXT_BUDGET);
  check(long.length === 0, `no text of more than ${SHARED_TEXT_BUDGET} characters is on ${SHARED_BY} or more tools`
    + long.map(([text, count]) => `\n        ${count} tools: ${text.slice(0, 120)}`).join(''));

  console.log('--- the instructions carry the shared rules ---');
  check(instructions.length > 0 && instructions.length <= INSTRUCTIONS_BUDGET,
    `the instructions are ${instructions.length} characters, at most ${INSTRUCTIONS_BUDGET}`);
  for (const term of ['tab_id', 'TAB_NOT_OWNED', 'visual_reason', 'client', 'is_final', 'change_report', 'truncated']) {
    check(instructions.includes(term), `they explain ${term}`);
  }
  // Not every client shows the instructions to its model.
  const bare = tools.flatMap((tool) => ['tab_id', 'visual_reason', 'client', 'is_final']
    .filter((name) => tool.inputSchema.properties?.[name] && !tool.inputSchema.properties[name].description)
    .map((name) => `${tool.name}.${name}`));
  check(bare.length === 0, `each tool still says what these arguments are${bare.length ? `: ${bare.join(', ')}` : ''}`);

  console.log(`\n=== Results: ${passed} passed, ${failed} failed ===`);
  process.exit(failed > 0 ? 1 : 0);
}

run().catch((error) => {
  console.error(error);
  process.exit(1);
});
