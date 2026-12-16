'use strict';

/**
 * Shared runner for the loop fault tools (agent-loop-next-faults.js and
 * agent-loop-pi-faults.js).
 *
 * A fault is a one-site edit applied to the source text as the harness loads
 * it; nothing on disk changes. The runner first requires every suite it will
 * use to pass with no fault planted. A fault counts as caught only when its
 * suite then runs to the end and reports a failing scenario: a suite that
 * crashes, or dies before its summary, is reported as CRASHED and does not
 * count. A fault may name a suite of its own; a suite ending in .mjs is a
 * node:test file, read in its TAP output.
 */

const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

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

/**
 * @param {Object} options
 * @param {string} options.suite - Suite path, relative to the repository root
 * @param {Array<Object>} options.faults - { id, file, find, replace, env?, suite? }
 * @param {string} options.faultVariable - Environment variable that names the fault to the suite
 * @param {Object} options.env - Environment for every run (loader, driver)
 * @param {string[]} ids - Fault ids to run; empty runs them all
 */
function runFaults(options, ids) {
  const run = (suite, extra) => spawnSync(process.execPath, kindOf(suite).args.concat([path.join(ROOT, suite)]), { cwd: ROOT, encoding: 'utf8', timeout: 300000, env: Object.assign({}, process.env, options.env, extra) });
  const finished = (suite, result) => kindOf(suite).finished.test(result.stdout || '');
  const chosen = ids.length ? options.faults.filter((f) => ids.includes(f.id)) : options.faults;
  for (const suite of new Set([options.suite].concat(chosen.map((f) => f.suite || options.suite)))) {
    const baseline = run(suite, {});
    if (baseline.status !== 0 || !finished(suite, baseline)) {
      process.stdout.write(suite + ' does not pass with no fault planted, so no verdict means anything. Fix that first.\n' + (baseline.stdout || '').split('\n').filter((line) => /FAIL|Results|^not ok|^# fail/.test(line)).slice(0, 10).join('\n') + '\n' + (baseline.stderr || '').slice(0, 600) + '\n');
      process.exit(1);
    }
  }
  const unknown = ids.filter((id) => !options.faults.some((f) => f.id === id));
  const tally = { caught: 0, missed: [], crashed: [], stale: [] };
  for (const fault of chosen) {
    try {
      apply(fault, fs.readFileSync(path.join(ROOT, 'extension', fault.file), 'utf8'));
    } catch (error) {
      tally.stale.push(fault.id);
      process.stdout.write('  STALE:   ' + fault.id + ' (' + error.message + ')\n');
      continue;
    }
    const suite = fault.suite || options.suite;
    const result = run(suite, Object.assign({ [options.faultVariable]: fault.id }, fault.env));
    const first = kindOf(suite).failure(result.stdout || '');
    let verdict = 'CAUGHT: ';
    if (result.status === 0) { verdict = 'MISSED: '; tally.missed.push(fault.id); }
    else if (result.status !== 1 || !finished(suite, result) || !first) { verdict = 'CRASHED:'; tally.crashed.push(fault.id); }
    else tally.caught += 1;
    const why = first ? first.slice(0, 102) : ((result.stderr || '').trim().split('\n')[0] || (result.error && result.error.message) || '').slice(0, 110);
    process.stdout.write('  ' + verdict + ' ' + fault.id + (why ? '  <- ' + why : '') + '\n');
  }
  for (const id of unknown) process.stdout.write('  UNKNOWN: ' + id + '\n');
  process.stdout.write('\n=== Faults: ' + tally.caught + ' of ' + chosen.length + ' caught, ' + tally.missed.length + ' missed, ' + tally.crashed.length + ' crashed, ' + tally.stale.length + ' stale ===\n');
  process.exit(tally.caught === chosen.length && unknown.length === 0 ? 0 : 1);
}

module.exports = { apply, overridesFor, runFaults };
