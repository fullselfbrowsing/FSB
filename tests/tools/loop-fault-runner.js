'use strict';

/**
 * Runner for the loop fault tool (agent-loop-pi-faults.js).
 *
 * A fault is a one-site edit applied to the source text as the harness loads
 * it; nothing on disk changes. The runner first requires every suite it will
 * use to pass with no fault planted. A fault counts as caught only when its
 * suite then runs to the end and reports a failing scenario: a suite that
 * crashes, or dies before its summary, is reported as CRASHED and does not
 * count. A fault may name a suite of its own; a suite ending in .mjs is a
 * node:test file, read in its TAP output.
 *
 * Several suites run at once, one in each lane. The first check fills the
 * lanes with copies of each suite as well: a scenario that fails only on a
 * busy machine would otherwise pass for a catch.
 */

const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFile } = require('child_process');
const { parseArgs } = require('util');

const ROOT = path.join(__dirname, '..', '..');

const KINDS = {
  plain: { args: [], finished: /=== Results: \d+ passed, \d+ failed/, failure: (out) => (out.split('\n').find((line) => line.startsWith('  FAIL: ')) || '').slice(8) },
  tap: { args: ['--test-reporter=tap'], finished: /^# fail \d+$/m, failure: (out) => { const m = /^not ok \d+ - (.*)$/m.exec(out); return m ? m[1] : ''; } }
};
const kindOf = (suite) => (suite.endsWith('.mjs') ? KINDS.tap : KINDS.plain);

function apply(fault, source) {
  const parts = source.split(fault.find);
  if (parts.length !== 2) throw new Error('fault ' + fault.id + ': its anchor matches ' + (parts.length - 1) + ' times in ' + fault.file + ', expected 1');
  return parts.join(fault.replace);
}

function overridesFor(faults, id) {
  const fault = faults.find((f) => f.id === id);
  if (!fault) throw new Error('unknown fault: ' + id);
  return { [fault.file]: (source) => apply(fault, source) };
}

// Works through the items, as many at once as there are lanes.
async function inLanes(items, lanes, work) {
  const queue = items.slice();
  await Promise.all(Array.from({ length: lanes }, async () => { while (queue.length) await work(queue.shift()); }));
}

/**
 * @param {Object} options
 * @param {string} options.suite - Suite of a fault that names none, relative to the repository root
 * @param {Array<Object>} options.faults - { id, file, find, replace, env?, suite? }
 * @param {string} options.faultVariable - Environment variable that names the fault to the suite
 * @param {Object} options.env - Environment for every run (loader)
 * @param {string[]} argv - Fault ids to run (none: all of them), --part 2/4, --lanes 3
 */
async function runFaults(options, argv) {
  const { values, positionals: ids } = parseArgs({ args: argv, allowPositionals: true, options: { part: { type: 'string', default: '1/1' }, lanes: { type: 'string', default: String(Math.max(1, os.availableParallelism() - 1)) } } });
  const [, part, parts] = (/^(\d+)\/(\d+)$/.exec(values.part) || []).map(Number);
  if (!(part >= 1 && part <= parts)) throw new Error('--part takes a part and how many there are, such as 2/4, not ' + values.part);
  if (!/^[1-9]\d*$/.test(values.lanes)) throw new Error('--lanes takes a number from 1 up, not ' + values.lanes);

  const run = (suite, extra) => new Promise((resolve) => {
    execFile(process.execPath, kindOf(suite).args.concat([path.join(ROOT, suite)]), { cwd: ROOT, encoding: 'utf8', timeout: 300000, env: Object.assign({}, process.env, options.env, extra) },
      (error, stdout, stderr) => resolve({ status: error ? error.code : 0, stdout, stderr, error }));
  });
  const finished = (suite, result) => kindOf(suite).finished.test(result.stdout);
  const suiteOf = (fault) => fault.suite || options.suite;
  const wanted = ids.length ? options.faults.filter((f) => ids.includes(f.id)) : options.faults;
  const chosen = wanted.filter((fault, index) => index % parts === part - 1);
  const lanes = Math.min(Number(values.lanes), chosen.length);

  const suites = [...new Set(chosen.map(suiteOf))];
  const broken = [];
  await inLanes(suites.flatMap((suite) => Array(lanes).fill(suite)), lanes, async (suite) => {
    const baseline = await run(suite, {});
    if (baseline.status !== 0 || !finished(suite, baseline)) broken.push([suite, baseline]);
  });
  if (broken.length) {
    const [suite, baseline] = broken[0];
    process.stdout.write(suite + ' does not pass with no fault planted, so no verdict means anything. Fix that first.\n' + baseline.stdout.split('\n').filter((line) => /FAIL|Results|^not ok|^# fail/.test(line)).slice(0, 10).join('\n') + '\n' + baseline.stderr.slice(0, 600) + '\n');
    process.exitCode = 1;
    return;
  }

  const unknown = ids.filter((id) => !options.faults.some((f) => f.id === id));
  const tally = { caught: 0, missed: [], crashed: [], stale: [] };
  await inLanes(chosen, lanes, async (fault) => {
    try {
      apply(fault, fs.readFileSync(path.join(ROOT, 'extension', fault.file), 'utf8'));
    } catch (error) {
      tally.stale.push(fault.id);
      process.stdout.write('  STALE:   ' + fault.id + ' (' + error.message + ')\n');
      return;
    }
    const suite = suiteOf(fault);
    const result = await run(suite, Object.assign({ [options.faultVariable]: fault.id }, fault.env));
    const first = kindOf(suite).failure(result.stdout);
    let verdict = 'CAUGHT: ';
    if (result.status === 0) { verdict = 'MISSED: '; tally.missed.push(fault.id); }
    else if (result.status !== 1 || !finished(suite, result) || !first) { verdict = 'CRASHED:'; tally.crashed.push(fault.id); }
    else tally.caught += 1;
    const why = first ? first.slice(0, 102) : (result.stderr.trim() || (result.error && result.error.message) || '').split('\n')[0].slice(0, 110);
    process.stdout.write('  ' + verdict + ' ' + fault.id + (why ? '  <- ' + why : '') + '\n');
  });
  for (const id of unknown) process.stdout.write('  UNKNOWN: ' + id + '\n');
  process.stdout.write('\n=== Faults: ' + tally.caught + ' of ' + chosen.length + ' caught, ' + tally.missed.length + ' missed, ' + tally.crashed.length + ' crashed, ' + tally.stale.length + ' stale (part ' + part + ' of ' + parts + ') ===\n');
  // An empty part has caught nothing, so it is no pass.
  process.exitCode = chosen.length > 0 && tally.caught === chosen.length && unknown.length === 0 ? 0 : 1;
}

module.exports = { apply, overridesFor, runFaults };
