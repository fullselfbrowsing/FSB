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
 * The compact list (#223) has its own budget: four tools, generated from the
 * full list, and instructions whose start stands alone.
 *
 * Run after building: npm --prefix mcp run build && node tests/tool-list-budget.test.js
 */

const path = require('path');
const { pathToFileURL } = require('url');

const REPO_ROOT = path.resolve(__dirname, '..');
const SDK_ROOT = path.join(REPO_ROOT, 'mcp', 'node_modules', '@modelcontextprotocol', 'sdk', 'dist', 'esm');

// 137,487 characters in 1.1.0; 105,939 with the shared text cut and the
// arguments of #223 added. Raise this only for a new tool or argument, never
// for text that repeats across tools.
const LIST_BUDGET = 106_000;
// The longest text ten or more tools may share.
const SHARED_TEXT_BUDGET = 90;
const SHARED_BY = 10;
// Claude Code cuts a server's instructions off after about this many characters.
const INSTRUCTIONS_BUDGET = 2_000;
// The compact tool list (mcp/src/compact/): four tools in place of the list
// above, generated from it. 6,450 characters when it was written.
const COMPACT_LIST_BUDGET = 7_000;
const COMPACT_DESCRIPTION_BUDGET = 2_500;
// A client may show only the start of the instructions: this much must stand alone.
const STANDALONE_PREFIX = 512;

let passed = 0;
let failed = 0;
function check(cond, msg) {
  if (cond) { passed++; console.log('  PASS:', msg); } else { failed++; console.error('  FAIL:', msg); }
}

const importFile = (...parts) => import(pathToFileURL(path.join(...parts)).href);

async function listed(tools) {
  const { createRuntime } = await importFile(REPO_ROOT, 'mcp', 'build', 'runtime.js');
  const { Client } = await importFile(SDK_ROOT, 'client', 'index.js');
  const { InMemoryTransport } = await importFile(SDK_ROOT, 'inMemory.js');
  const { server } = createRuntime(tools ? { tools } : {});
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: 'fsb-tool-list-test', version: '1.0.0' });
  await server.connect(serverTransport);
  await client.connect(clientTransport);
  const list = await client.listTools();
  const instructions = client.getInstructions() || '';
  await client.close();
  await server.close();
  return { tools: list.tools, instructions };
}

async function run() {
  const { tools, instructions } = await listed();

  console.log('--- the tool list fits its budget ---');
  const size = JSON.stringify(tools).length;
  check(tools.length > 0, `the server lists its tools (${tools.length})`);
  const describes = (name) => (tools.find((tool) => tool.name === name) || {}).description || '';
  check(/Returns change_report/.test(describes('click')), 'an action says that it returns change_report');
  check(describes('execute_js') !== '' && !/Returns change_report/.test(describes('execute_js')),
    'a script, which returns one only when `report` asks for it, does not');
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

  console.log('--- the compact list fits its budget ---');
  const compact = await listed('compact');
  const compactSize = JSON.stringify(compact.tools).length;
  check(compact.tools.length === 4, `the compact list has four tools (${compact.tools.map((tool) => tool.name).join(', ')})`);
  check(compactSize <= COMPACT_LIST_BUDGET, `the compact list is ${compactSize} characters, at most ${COMPACT_LIST_BUDGET}`);
  for (const tool of compact.tools) {
    const length = String(tool.description || '').length;
    check(length <= COMPACT_DESCRIPTION_BUDGET, `${tool.name}'s description is ${length} characters, at most ${COMPACT_DESCRIPTION_BUDGET}`);
  }
  check(compactSize * 10 < size, `it is under a tenth of the full list (${compactSize} of ${size})`);
  check(compact.instructions.length > 0 && compact.instructions.length <= INSTRUCTIONS_BUDGET,
    `the compact instructions are ${compact.instructions.length} characters, at most ${INSTRUCTIONS_BUDGET}`);
  const start = compact.instructions.slice(0, STANDALONE_PREFIX);
  for (const term of ['fsb_read', 'fsb_nav', 'fsb_act', 'fsb_sensitive', '"op"', '"steps"', '"help"']) {
    check(start.includes(term), `their first ${STANDALONE_PREFIX} characters name ${term}`);
  }
  for (const term of ['tab_id', 'TAB_NOT_OWNED', 'reason', 'client', 'is_final', 'change_report', 'truncated', 'ownershipToken']) {
    check(compact.instructions.includes(term), `they explain ${term}`);
  }

  console.log(`\n=== Results: ${passed} passed, ${failed} failed ===`);
  process.exit(failed > 0 ? 1 : 0);
}

run().catch((error) => {
  console.error(error);
  process.exit(1);
});
