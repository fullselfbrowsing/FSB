'use strict';

/**
 * The parts of the service worker load in time for the code that uses them.
 *
 * Each file in extension/background/ holds code of what was a single
 * background.js, loaded by a plain line where that code stood or, for
 * message-handlers.js, above the message router that calls it. All of them
 * share one global scope, so nothing changes but one thing: a function
 * written in background.js exists from the file's first line, a function in a
 * part only once the part has loaded. Code that names it earlier does not
 * fail. `typeof fn === 'function'` is false, and the worker quietly takes
 * another branch.
 *
 *   1. Every part is loaded once, by a line of its own at the top level, and
 *      holds nothing that only works in a file of its own.
 *   2. Nothing that runs while the worker loads names a declaration of a part
 *      that loads later: in Chrome's order, and in Safari's, where the build
 *      puts more code ahead of background.js.
 *   3. The check finds a fault of that kind, so it cannot pass by being blind.
 *
 * tests/worker-boot.test.mjs watches the same names in a real worker.
 *
 * Run: node tests/worker-parts.test.js
 */

const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');
const { ENTRY, openWorker, earlyUses, isImport, importedFiles, walk } = require('./helpers/worker-graph.js');

const ROOT = path.join(__dirname, '..');
const EXTENSION = path.join(ROOT, 'extension');
const FOLDER = path.join(EXTENSION, 'background');
const read = (file) => fs.readFileSync(path.join(EXTENSION, file), 'utf8');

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

const listed = (found) => found.map((x) => `${x.name} of ${x.part}, at ${x.at}${x.through ? ' through ' + x.through : ''}`).join('; ');

function checkShape(worker) {
  console.log('\n--- each part is loaded once, in place ---');
  const files = fs.existsSync(FOLDER) ? fs.readdirSync(FOLDER).filter((name) => !name.startsWith('.')).map((name) => 'background/' + name).sort() : [];
  check(files.every((file) => file.endsWith('.js')), 'extension/background/ holds scripts only');

  const { ast, source } = worker.scripts.get(ENTRY);
  const plain = [];
  for (const statement of ast.body) {
    if (statement.type !== 'ExpressionStatement' || !isImport(statement.expression)) continue;
    const names = importedFiles(statement.expression);
    const line = source.split('\n')[statement.loc.start.line - 1];
    if (names.length === 1 && /^importScripts\('background\/[a-z0-9-]+\.js'\);(\s*\/\/.*)?$/.test(line)) plain.push(names[0]);
  }
  const everywhere = [];
  for (const script of worker.scripts.values()) {
    walk(script.ast, (node) => { if (isImport(node)) everywhere.push(...importedFiles(node).filter((name) => name.startsWith('background/'))); });
  }
  check([...plain].sort().join() === files.join() && everywhere.length === plain.length,
    `background.js loads each of the ${files.length} parts once, on a line of its own` + (everywhere.length === plain.length && plain.length === files.length ? '' : `: files ${files.join(', ')}; loaded ${everywhere.join(', ')}`));

  for (const file of files) {
    const part = worker.scripts.get(file);
    if (!part) continue;
    // One strict file among sloppy ones would change what its own code does.
    check(!part.ast.body.some((statement) => statement.directive), file + ' starts no strict mode');
    // tests/safari-source-parity.test.js counts this word in background.js.
    check(!part.source.includes('importScripts'), file + ' loads no script itself, and does not say the word');
  }
}

async function safariPreamble() {
  const safari = await import(pathToFileURL(path.join(ROOT, 'scripts', 'build-safari.mjs')).href);
  return safari.transformBackground('', {
    adapter: read('utils/platform-adapter.js'),
    modules: safari.WORKER_MODULES.map((module) => ({ ...module, src: read(module.path) })),
    loads: safari.WORKER_LOADS,
  });
}

// background.js with one top-level function cut out into a part of its own.
function cutOut(name, file) {
  const { ast, source } = openWorker().scripts.get(ENTRY);
  const statement = ast.body.find((s) => s.type === 'FunctionDeclaration' && s.id.name === name);
  if (!statement) throw new Error(`${name} is not a top-level function of background.js`);
  const files = {
    [ENTRY]: source.slice(0, statement.start) + `importScripts('${file}');` + source.slice(statement.end),
    [file]: source.slice(statement.start, statement.end) + '\n',
  };
  return (wanted) => files[wanted] ?? read(wanted);
}

function checkOrder(worker, browser) {
  const { found, never, entered } = earlyUses(worker);
  check(never.length === 0 && entered > 2000,
    `${browser}: the scan played the start of all ${worker.scripts.size} scripts (${entered} functions)` + (never.length ? ', but not ' + never.join(', ') : ''));
  check(found.length === 0, `${browser}: nothing names a part's declaration before the part has loaded` + (found.length ? ': ' + listed(found) : ''));
}

// The worker asks for this function while it loads, and skips the recovery of
// replays when there is none. It was moved once, and nothing failed.
function checkKnownFault(preamble, browser) {
  const name = 'fsbRestoreLatticeReplayCheckpoints';
  const { found } = earlyUses(openWorker({ read: cutOut(name, 'background/planted.js'), preamble }));
  check(found.length === 1 && found[0].name === name && found[0].through === 'restoreServiceWorkerStateOnWake',
    `${browser}: ${name} moved to a part is found, where restoreServiceWorkerStateOnWake asks for it` + (found.length === 1 ? '' : `: ${found.length} found; ${listed(found)}`));
}

// What the scan takes for "while the worker loads", in workers of a few lines.
function checkRules() {
  console.log('\n--- what counts as early ---');
  const early = (before, others = {}) => {
    const files = { [ENTRY]: before + "\nimportScripts('background/part.js');\n", 'background/part.js': 'function late() {}\n', ...others };
    return earlyUses(openWorker({ read: (file) => files[file] })).found.length > 0;
  };
  const cases = [
    [true, 'a question with typeof', "if (typeof late === 'function') late();"],
    [true, 'the name on the global object', 'const has = Boolean(globalThis.late);'],
    [true, 'the name in a string', "const fn = globalThis['late'];"],
    [true, 'a function that is called by name', 'function start() { return late; }\nstart();'],
    [true, 'an inline callback', '[1].forEach(() => late());'],
    [true, 'a method of an object another script sets', "importScripts('tool.js');\nTool.go();", { 'tool.js': 'globalThis.Tool = { go() { return late; } };' }],
    [true, 'code after an await that may not happen', 'async function start(x) { if (x) await x; late(); }\nstart();'],
    [true, 'the part of an async function before its first await', 'async function start() { late(); await 0; }\nstart();'],
    [false, 'code after an await that surely happens', 'async function start() { await 0; late(); }\nstart();'],
    [false, 'the callback of then()', 'Promise.resolve().then(() => late());'],
    [false, 'a listener', 'chrome.runtime.onMessage.addListener(() => late());'],
    [false, "a socket's send(), beside a send() of the file's own", "const tool = { send: () => late() };\nclass Bridge { go() { this._ws.send('hello'); } }\nnew Bridge().go();"],
    [false, 'a function nothing calls yet', 'function later() { late(); }'],
    [false, 'a local variable of the same name', '(function () { const late = 1; return late; })();'],
  ];
  for (const [expected, what, before, others] of cases) check(early(before, others) === expected, `${what}: ${expected ? 'early' : 'not early'}`);
}

async function run() {
  const worker = openWorker();
  checkShape(worker);

  console.log('\n--- no code asks for a part before it has loaded ---');
  const preamble = await safariPreamble();
  checkOrder(worker, 'Chrome');
  checkOrder(openWorker({ preamble }), 'Safari');

  console.log('\n--- the scan finds a real fault ---');
  checkKnownFault('', 'Chrome');
  checkKnownFault(preamble, 'Safari');
  checkRules();

  console.log(`\nworker-parts: ${passed} passed, ${failed} failed`);
  process.exit(failed > 0 ? 1 : 0);
}

run().catch((error) => {
  console.error(error);
  process.exit(1);
});
