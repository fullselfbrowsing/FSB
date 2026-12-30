'use strict';

/**
 * Nothing in the service worker's own file sits there unused.
 *
 * extension/background.js once carried about 5,000 lines no code reached: the
 * first autopilot loop lost its last caller in April and stayed until December,
 * because no check noticed. These do, for background.js and its parts in
 * extension/background/:
 *
 *   1. Every top-level name is reached from code that runs, or by another
 *      script of the worker.
 *   2. Every message the worker answers is sent by some script of the extension.
 *
 * What is kept without a caller is listed below with its reason, and an entry
 * that is no longer needed fails too.
 *
 * Run: node tests/worker-dead-code.test.js
 */

const fs = require('fs');
const path = require('path');
const acorn = require('acorn');
const { ENTRY, openWorker, unreachable, walk } = require('./helpers/worker-graph.js');

const EXTENSION = path.join(__dirname, '..', 'extension');

// Handles the tests take hold of. Nothing in the extension reads them.
const FOR_TESTS = ['fsbTriggerToolHandlersForTest', 'fsbTriggerArmLiveObserveForTest', 'fsbTriggerHandleRefreshPollForTest'];

// Messages nothing sends. The owner kept the first nine on purpose: each has a
// contract test of its own (.planning/research/autopilot-harness/DECISIONS.md).
const KEPT = 'kept on purpose, with a contract test of its own';
const UNSENT = {
  getMcpClients: KEPT,
  refreshMcpCompatibility: KEPT,
  reloadMcpBridgePairing: KEPT,
  exportDiagnostics: KEPT,
  triggerValueReport: KEPT,
  FSB_DELEGATION_CLEAR_TRUST: KEPT,
  FSB_DELEGATION_TAKE_CONTROL: KEPT,
  FSB_DELEGATION_RESUME: KEPT,
  FSB_DELEGATION_SNAPSHOT: KEPT,
  readSessionArtifact: 'reads one saved file of a session; no screen asks for it yet',
};

let passed = 0;
let failed = 0;
function check(cond, msg) {
  if (cond) {
    passed += 1;
    console.log('  PASS:', msg);
  } else {
    failed += 1;
    console.error('  FAIL:', msg);
  }
}

const listed = (found) => found.map((x) => `${x.name} (${x.file}:${x.line}, ${x.lines} lines)`).join('; ');

// ---------------------------------------------------------------------------
// Messages
// ---------------------------------------------------------------------------

// `request.action`, `message?.type` and the like.
function isMessageKey(node) {
  const at = node.type === 'ChainExpression' ? node.expression : node;
  return at.type === 'MemberExpression' && !at.computed && /^(action|type)$/.test(at.property.name)
    && at.object.type === 'Identifier' && /^(request|message|msg)$/.test(at.object.name);
}

// The messages the worker's own files answer: `case 'x':` and `=== 'x'`.
function answered(worker) {
  const found = new Map();
  for (const file of [ENTRY, ...worker.parts]) {
    const note = (literal) => {
      if (literal && literal.type === 'Literal' && typeof literal.value === 'string') found.set(literal.value, `${file}:${worker.lineOf(file, literal)}`);
    };
    walk(worker.scripts.get(file).ast, (node) => {
      if (node.type === 'SwitchStatement') {
        const on = node.discriminant.type === 'LogicalExpression' ? node.discriminant.right : node.discriminant;
        if (isMessageKey(on)) node.cases.forEach((c) => note(c.test));
      } else if (node.type === 'BinaryExpression' && /^[!=]==?$/.test(node.operator) && isMessageKey(node.left)) {
        note(node.right);
      }
    });
  }
  return found;
}

function scriptsUnder(dir, found = []) {
  for (const name of fs.readdirSync(dir)) {
    const at = path.join(dir, name);
    if (fs.statSync(at).isDirectory()) scriptsUnder(at, found);
    else if (name.endsWith('.js') && !/\.min\.js$|\.generated\.js$/.test(name)) found.push(at);
  }
  return found;
}

// The messages some script of the extension sends: { action: 'x' } or { type: 'x' }.
function sentMessages() {
  const sent = new Set();
  for (const file of scriptsUnder(EXTENSION)) {
    const source = fs.readFileSync(file, 'utf8');
    if (!/\b(action|type)\b/.test(source)) continue;
    let ast;
    try {
      ast = acorn.parse(source, { ecmaVersion: 'latest', sourceType: 'script' });
    } catch (_notClassic) {
      ast = acorn.parse(source, { ecmaVersion: 'latest', sourceType: 'module' });
    }
    const constants = new Map();
    walk(ast, (node) => {
      if (node.type === 'VariableDeclarator' && node.id.type === 'Identifier' && node.init && node.init.type === 'Literal') constants.set(node.id.name, node.init);
    });
    const note = (value) => {
      if (!value) return;
      if (value.type === 'Literal') sent.add(value.value);
      else if (value.type === 'Identifier') note(constants.get(value.name));
      else if (value.type === 'ConditionalExpression') { note(value.consequent); note(value.alternate); }
      else if (value.type === 'LogicalExpression') { note(value.left); note(value.right); }
    };
    walk(ast, (node) => {
      if (node.type === 'Property' && !node.computed && /^(action|type)$/.test(node.key.name || node.key.value)) note(node.value);
    });
  }
  return sent;
}

// ---------------------------------------------------------------------------
// The checks
// ---------------------------------------------------------------------------

const worker = openWorker();

console.log('\n--- every top-level name is reached ---');
{
  const own = [ENTRY, ...worker.parts];
  const names = own.reduce((sum, file) => sum + worker.scripts.get(file).names.size, 0);
  check(names > 450, `the scan sees the declarations of ${own.length === 1 ? ENTRY : own.length + ' files'} (${names} names)`);
  const found = unreachable(worker, { keep: FOR_TESTS });
  check(found.length === 0, 'nothing is left without a caller' + (found.length ? ': ' + listed(found) : ''));
  const bare = new Set(unreachable(worker).map((x) => x.name));
  const stale = FOR_TESTS.filter((name) => !bare.has(name));
  check(stale.length === 0, 'every listed test handle still has no reader of its own' + (stale.length ? ': ' + stale.join(', ') : ''));

  // Three pieces of dead code planted in memory. The two functions call each
  // other, so "somebody names it" alone would not find them.
  const planted = openWorker({
    read: (file) => fs.readFileSync(path.join(EXTENSION, file), 'utf8') + (file === ENTRY
      ? '\nfunction plantedLoop() { return plantedStep(); }\nfunction plantedStep() { return plantedLoop(); }\nconst PLANTED_LIMIT = 5;\n' : ''),
  });
  const seen = unreachable(planted, { keep: FOR_TESTS }).map((x) => x.name).sort().join();
  check(seen === 'PLANTED_LIMIT,plantedLoop,plantedStep', 'dead code planted in a copy is found' + (seen ? ': ' + seen : ''));
}

console.log('\n--- every message the worker answers has a sender ---');
{
  const answers = answered(worker);
  const sent = sentMessages();
  check(answers.size > 60 && answers.has('startAutomation') && answers.has('FSB_DELEGATION_START'),
    `the scan sees the messages the worker answers (${answers.size})`);
  const unsent = [...answers].filter(([name]) => !sent.has(name) && !Object.hasOwn(UNSENT, name));
  check(unsent.length === 0, 'none is without a sender' + (unsent.length ? ': ' + unsent.map(([name, at]) => `${name} (${at})`).join('; ') : ''));
  const stale = Object.keys(UNSENT).filter((name) => !answers.has(name) || sent.has(name));
  check(stale.length === 0, 'every listed exception is still answered and still unsent' + (stale.length ? ': ' + stale.join(', ') : ''));
}

console.log(`\nworker-dead-code: ${passed} passed, ${failed} failed`);
process.exit(failed > 0 ? 1 : 0);
