#!/usr/bin/env node
// Keeps the MCP call path from getting slower without anyone noticing.
//
// Times a set of scenarios on two builds of FSB, the base commit and the tree
// you are in, with scripts/perf/mcp-bench.mjs in its rig (an isolated Chrome
// for Testing, its own ports, never your Chrome). The two builds take turns,
// so a machine that warms up or slows down during the run moves both alike.
// A scenario fails the gate when its median on the tree is more than 15% and
// more than 15 ms above the base's. One that trips is timed again, alone,
// and fails only if it trips again.
//
//   npm run perf:gate
//   node scripts/perf/perf-gate.mjs --base origin/main --rounds 3
//
// Options:
//   --base <ref>       the commit to compare with (default: PERF_GATE_BASE,
//                      else where this branch left origin/main)
//   --rounds <n>       times each build is run (default 3)
//   --iterations <n>   timed calls per scenario and run (default 10)
//   --percent <n>      how much slower fails, in percent (default 15)
//   --ms <n>           and in milliseconds; both must be passed (default 15)
//   --only <text>      scenarios whose name contains the text, in place of
//                      the gate's own set; may be given more than once
//   --dir <dir>        where the base checkout, the rig and the results go
//                      (default .context/tmp/perf-gate)
//   --fast, --frames, --page
//                      switch that stored flag on in both builds
//   --no-fast          switch adaptive waits off in both builds
//   --no-build         do not rebuild this tree's MCP server first
//   --keep             leave the base checkout in place afterwards
//
// Exit code: 0 passed, 1 a scenario got slower or stopped working, 2 the
// gate itself could not run.
//
// It needs Chrome for Testing or Chromium (FSB_CHROME_BIN, or one in
// ~/.cache/puppeteer/chrome): branded Chrome does not load an unpacked
// extension from the command line. So it is not part of npm test.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

// What the gate times unless --only names something else: the calls an agent
// makes most, one of each kind of wait, and the flows that showed FSB's worst
// times in the 2026-12-23 comparison with OpenCode Browse. Each entry is a
// piece of a scenario's name in mcp-bench.mjs.
export const GATE_SCENARIOS = Object.freeze([
  'list_tabs',
  'click, change at once',
  'type_text, plain field',
  'check_box',
  'hover',
  'execute_js, read a value',
  'get_page_snapshot, form',
  'get_page_snapshot, 180 elements',
  'outline, 180 elements',
  'read_page full, 180 elements',
  'capture_screenshot, viewport',
  'open a page until loaded',
  'navigate the same tab until loaded',
  'click a link, read the new page',
  'fill 4 fields, submit, read the result',
  'open 3 tabs, list, read one behind, close 3',
]);

export const DEFAULT_LIMITS = Object.freeze({ percent: 15, ms: 15 });

export function median(samples) {
  const sorted = samples.filter((value) => Number.isFinite(value)).sort((a, b) => a - b);
  if (sorted.length === 0) return null;
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

// The rows of several results.json files of one build, by scenario name:
// every sample of every run, and how many calls failed.
export function pool(runs) {
  const byName = new Map();
  for (const run of runs) {
    for (const row of (run && run.rows) || []) {
      if (!row || typeof row.name !== 'string') continue;
      const entry = byName.get(row.name) || { samples: [], errors: 0, runs: 0 };
      entry.samples.push(...(Array.isArray(row.samples) ? row.samples : []));
      entry.errors += Number(row.errors) || 0;
      entry.runs++;
      byName.set(row.name, entry);
    }
  }
  return byName;
}

// One scenario: base and head are { samples, errors } or undefined.
//   slower   the median is above the base's by more than both limits
//   broken   calls fail on the tree that worked on the base
//   missing  the base ran it and the tree did not
//   new      only the tree ran it (the base has no such tool or argument)
//   unsound  it fails on the base too, so there is nothing to hold it to
//   faster, same
export function judge(base, head, limits = DEFAULT_LIMITS) {
  const baseRan = !!base && base.samples.length > 0;
  const headRan = !!head && head.samples.length > 0;
  if (!baseRan && !headRan) return { verdict: 'missing' };
  if (!baseRan || base.errors > 0) {
    if (!headRan) return { verdict: 'missing' };
    return { verdict: baseRan ? 'unsound' : 'new', head: median(head.samples) };
  }
  if (!headRan) return { verdict: 'missing', base: median(base.samples) };
  const b = median(base.samples);
  const h = median(head.samples);
  const deltaMs = h - b;
  const deltaPercent = b > 0 ? (deltaMs / b) * 100 : 0;
  const result = { base: b, head: h, deltaMs, deltaPercent };
  if (head.errors > 0) return { ...result, verdict: 'broken', errors: head.errors };
  if (deltaMs > limits.ms && deltaPercent > limits.percent) return { ...result, verdict: 'slower' };
  if (-deltaMs > limits.ms && -deltaPercent > limits.percent) return { ...result, verdict: 'faster' };
  return { ...result, verdict: 'same' };
}

const FAILING = new Set(['slower', 'broken', 'missing']);

// Every scenario either build ran, judged. Returns { rows, failed }.
export function gate(baseRuns, headRuns, limits = DEFAULT_LIMITS) {
  const base = pool(baseRuns);
  const head = pool(headRuns);
  const names = [...new Set([...base.keys(), ...head.keys()])];
  const rows = names.map((name) => ({ name, ...judge(base.get(name), head.get(name), limits) }));
  return { rows, failed: rows.filter((row) => FAILING.has(row.verdict)) };
}

// What to ask the bench for to time these rows again. The bench makes two
// kinds of row from another one's name: an action repeated with its tab
// behind another, and the flow repeated after many calls, which runs only
// with the scenario that makes those calls.
export function scenariosFor(names) {
  const wanted = new Set();
  for (const name of names) {
    if (/, late in the session$/.test(name)) wanted.add('calls later');
    else wanted.add(name.replace(/ \(background tab\)$/, ''));
  }
  return [...wanted];
}

// The rows that failed at first and still fail after being timed again.
// first and again are gate() results. Only "slower" can be cleared, and only
// by a second timing that ran the scenario and found it no slower.
export function confirm(first, again) {
  const second = new Map(again.rows.map((row) => [row.name, row]));
  return first.failed.filter((row) => {
    if (row.verdict !== 'slower') return true;
    const retimed = second.get(row.name);
    return !retimed || FAILING.has(retimed.verdict);
  });
}

export function table(rows) {
  const ms = (value) => (Number.isFinite(value) ? String(Math.round(value)) : '-');
  const lines = [['scenario', 'base', 'tree', 'change', 'verdict'].join(' | ')];
  for (const row of rows) {
    const change = Number.isFinite(row.deltaMs)
      ? `${row.deltaMs >= 0 ? '+' : ''}${Math.round(row.deltaMs)} ms (${row.deltaPercent >= 0 ? '+' : ''}${Math.round(row.deltaPercent)}%)`
      : '-';
    lines.push([row.name, ms(row.base), ms(row.head), change, row.verdict].join(' | '));
  }
  return lines.join('\n');
}

// ------------------------------------------------------------------ running

class GateError extends Error {}

function parseArgs(argv) {
  const options = { rounds: 3, iterations: 10, percent: DEFAULT_LIMITS.percent, ms: DEFAULT_LIMITS.ms, only: [], pass: [], build: true, keep: false };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    const next = () => {
      if (i + 1 >= argv.length) throw new GateError(`${arg} needs a value`);
      return argv[++i];
    };
    if (arg === '--base') options.base = next();
    else if (arg === '--rounds') options.rounds = Number(next());
    else if (arg === '--iterations') options.iterations = Number(next());
    else if (arg === '--percent') options.percent = Number(next());
    else if (arg === '--ms') options.ms = Number(next());
    else if (arg === '--only') options.only.push(next());
    else if (arg === '--dir') options.dir = path.resolve(next());
    else if (arg === '--fast' || arg === '--no-fast' || arg === '--frames' || arg === '--page' || arg === '--headed') options.pass.push(arg);
    else if (arg === '--no-build') options.build = false;
    else if (arg === '--keep') options.keep = true;
    else throw new GateError(`Unknown argument: ${arg}`);
  }
  for (const name of ['rounds', 'iterations']) {
    if (!Number.isInteger(options[name]) || options[name] < 1) throw new GateError(`--${name} must be a positive whole number`);
  }
  for (const name of ['percent', 'ms']) {
    if (!Number.isFinite(options[name]) || options[name] < 0) throw new GateError(`--${name} must be a number, zero or more`);
  }
  return options;
}

function run(command, args, { cwd = repoRoot, quiet = true, timeout = 10 * 60 * 1000 } = {}) {
  const result = spawnSync(command, args, { cwd, encoding: 'utf8', stdio: quiet ? 'pipe' : 'inherit', timeout, maxBuffer: 64 * 1024 * 1024 });
  if (result.error) throw new GateError(`${command} ${args.join(' ')}: ${result.error.message}`);
  return { ok: result.status === 0, out: String(result.stdout || '').trim(), err: String(result.stderr || '').trim() };
}

function git(args, options) {
  const result = run('git', args, options);
  if (!result.ok) throw new GateError(`git ${args.join(' ')} failed: ${result.err || result.out}`);
  return result.out;
}

function resolveBase(asked) {
  const ref = asked || process.env.PERF_GATE_BASE;
  if (ref) return git(['rev-parse', '--verify', `${ref}^{commit}`]);
  const main = run('git', ['rev-parse', '--verify', '--quiet', 'origin/main^{commit}']);
  if (!main.ok) throw new GateError('There is no origin/main to compare with. Name a commit with --base.');
  return git(['merge-base', 'HEAD', 'origin/main']);
}

const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm';

// A checkout of the base commit with its MCP server built.
function prepareBase(dir, sha) {
  const tree = path.join(dir, 'base');
  run('git', ['worktree', 'remove', '--force', tree]);
  fs.rmSync(tree, { recursive: true, force: true });
  git(['worktree', 'prune']);
  git(['worktree', 'add', '--detach', tree, sha]);
  // The same dependencies as this tree's server are not installed twice.
  const lock = (root) => {
    try { return fs.readFileSync(path.join(root, 'mcp', 'package-lock.json'), 'utf8'); } catch (_error) { return null; }
  };
  const modules = path.join(repoRoot, 'mcp', 'node_modules');
  if (fs.existsSync(modules) && lock(tree) !== null && lock(tree) === lock(repoRoot)) {
    fs.symlinkSync(modules, path.join(tree, 'mcp', 'node_modules'));
  } else {
    console.log('Installing the base commit\'s MCP dependencies ...');
    const installed = run(npm, ['ci', '--no-audit', '--no-fund'], { cwd: path.join(tree, 'mcp') });
    if (!installed.ok) throw new GateError(`npm ci failed in the base checkout:\n${installed.err.slice(-2000)}`);
  }
  const built = run(npm, ['run', 'build'], { cwd: path.join(tree, 'mcp') });
  if (!built.ok) throw new GateError(`The base commit's MCP server did not build:\n${(built.err || built.out).slice(-2000)}`);
  return tree;
}

function removeBase(dir) {
  const tree = path.join(dir, 'base');
  // The link to this tree's modules goes first, so nothing follows it.
  try { fs.unlinkSync(path.join(tree, 'mcp', 'node_modules')); } catch (_error) { /* a real folder, or none */ }
  run('git', ['worktree', 'remove', '--force', tree]);
  fs.rmSync(tree, { recursive: true, force: true });
  run('git', ['worktree', 'prune']);
}

function bench({ dir, tree, label, options, only }) {
  const out = path.join(dir, 'runs', label);
  fs.rmSync(out, { recursive: true, force: true });
  const args = [
    path.join(repoRoot, 'scripts', 'perf', 'mcp-bench.mjs'), '--rig', '--tree', tree, '--rig-dir', path.join(dir, 'rig'),
    '--out', out, '--label', label, '--iterations', String(options.iterations), ...options.pass,
    ...only.flatMap((text) => ['--only', text]),
  ];
  const started = Date.now();
  const result = run(process.execPath, args, { timeout: 20 * 60 * 1000 });
  const file = path.join(out, 'results.json');
  if (!result.ok || !fs.existsSync(file)) {
    throw new GateError(`The bench did not finish for ${label}:\n${(result.err || result.out).slice(-3000)}`);
  }
  console.log(`  ${label}: ${Math.round((Date.now() - started) / 1000)} s`);
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

// Each build `rounds` times, taking turns, and the one that goes first
// changing each round.
function measure({ dir, baseTree, options, only, rounds, tag }) {
  const runs = { base: [], head: [] };
  for (let round = 1; round <= rounds; round++) {
    const order = round % 2 ? ['base', 'head'] : ['head', 'base'];
    for (const side of order) {
      runs[side].push(bench({ dir, tree: side === 'base' ? baseTree : repoRoot, label: `${tag}-${side}-${round}`, options, only }));
    }
  }
  return runs;
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  const limits = { percent: options.percent, ms: options.ms };
  const dir = options.dir || path.join(repoRoot, '.context', 'tmp', 'perf-gate');
  const base = resolveBase(options.base);
  const head = git(['rev-parse', 'HEAD']);
  const changed = git(['status', '--porcelain', '--', 'extension', 'mcp']);
  console.log(`Base: ${base.slice(0, 9)}\nTree: ${head.slice(0, 9)}${changed ? ' with uncommitted changes' : ''}`);
  if (base === head && !changed) {
    console.log('The tree is the base commit: nothing to compare.');
    return 0;
  }
  fs.mkdirSync(dir, { recursive: true });
  let baseTree = null;
  try {
    console.log('Checking out and building the base ...');
    baseTree = prepareBase(dir, base);
    if (options.build) {
      console.log('Building this tree\'s MCP server ...');
      const built = run(npm, ['run', 'build'], { cwd: path.join(repoRoot, 'mcp') });
      if (!built.ok) throw new GateError(`This tree's MCP server did not build:\n${(built.err || built.out).slice(-2000)}`);
    }
    const only = options.only.length ? options.only : [...GATE_SCENARIOS];
    console.log(`Timing ${options.rounds} round${options.rounds === 1 ? '' : 's'} of each build, ${options.iterations} calls a scenario:`);
    const first = measure({ dir, baseTree, options, only, rounds: options.rounds, tag: 'run' });
    let result = gate(first.base, first.head, limits);
    console.log(`\n${table(result.rows)}`);

    // A scenario that tripped is timed again on its own. A slow moment of
    // the machine does not come twice in the same place; a real cost does.
    const tripped = result.failed.filter((row) => row.verdict === 'slower');
    if (tripped.length > 0) {
      console.log(`\nTiming again: ${tripped.map((row) => row.name).join('; ')}`);
      const again = measure({ dir, baseTree, options, only: scenariosFor(tripped.map((row) => row.name)), rounds: Math.max(2, options.rounds), tag: 'again' });
      const second = gate(again.base, again.head, limits);
      const names = new Set(tripped.map((row) => row.name));
      console.log(`\n${table(second.rows.filter((row) => names.has(row.name)))}`);
      result = { rows: result.rows, failed: confirm(result, second) };
    }

    fs.writeFileSync(path.join(dir, 'gate.json'), JSON.stringify({ base, head, limits, rows: result.rows, failed: result.failed.map((row) => row.name) }, null, 2));
    if (result.failed.length === 0) {
      console.log(`\nPassed: no scenario is more than ${limits.percent}% and ${limits.ms} ms slower than the base.`);
      return 0;
    }
    console.log(`\nFailed:\n${result.failed.map((row) => `  ${row.name}: ${row.verdict}`).join('\n')}`);
    return 1;
  } finally {
    if (baseTree && !options.keep) removeBase(dir);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().then((code) => { process.exitCode = code; }, (error) => {
    console.error(error instanceof GateError ? error.message : error);
    process.exitCode = 2;
  });
}
