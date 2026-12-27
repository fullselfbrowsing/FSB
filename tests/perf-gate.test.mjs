// The perf gate's judgement (scripts/perf/perf-gate.mjs): when a scenario
// counts as slower, what else fails the gate, and what a second timing may
// clear. The timing itself needs a browser and runs with npm run perf:gate.
//
// Run: node tests/perf-gate.test.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import {
  DEFAULT_LIMITS, GATE_SCENARIOS, confirm, gate, judge, median, pool, scenariosFor, table,
} from '../scripts/perf/perf-gate.mjs';

const of = (...samples) => ({ samples, errors: 0 });
const run = (rows) => ({ rows: Object.entries(rows).map(([name, samples]) => ({ name, samples, errors: 0 })) });

test('the limits are 15% and 15 ms', () => {
  assert.deepEqual(DEFAULT_LIMITS, { percent: 15, ms: 15 });
});

test('median takes the middle sample, or the mean of the two in the middle', () => {
  assert.equal(median([5, 1, 9]), 5);
  assert.equal(median([4, 1, 9, 6]), 5);
  assert.equal(median([7]), 7);
  assert.equal(median([]), null);
  assert.equal(median([3, NaN, 5, undefined]), 4);
});

test('slower means more than 15% and more than 15 ms above the base', () => {
  // 100 -> 120: 20% and 20 ms.
  assert.equal(judge(of(100, 100, 100), of(120, 120, 120)).verdict, 'slower');
  // 100 -> 115: 15 ms is not more than 15 ms.
  assert.equal(judge(of(100), of(115)).verdict, 'same');
  assert.equal(judge(of(100), of(116)).verdict, 'slower');
  // A fast call: 5 -> 15 is three times as long and 10 ms.
  assert.equal(judge(of(5), of(15)).verdict, 'same');
  assert.equal(judge(of(5), of(21)).verdict, 'slower');
  // A slow call: 1000 -> 1100 is 100 ms and 10%.
  assert.equal(judge(of(1000), of(1100)).verdict, 'same');
  assert.equal(judge(of(1000), of(1151)).verdict, 'slower');
  const result = judge(of(100, 102, 98), of(130, 128, 132));
  assert.deepEqual(result, { base: 100, head: 130, deltaMs: 30, deltaPercent: 30, verdict: 'slower' });
});

test('the median decides, not a stray sample', () => {
  assert.equal(judge(of(100, 101, 99, 100, 100), of(100, 400, 99, 101, 100)).verdict, 'same');
  assert.equal(judge(of(100, 101, 99, 100, 400), of(130, 131, 129, 130, 130)).verdict, 'slower');
});

test('faster is the same margin the other way', () => {
  assert.equal(judge(of(120), of(100)).verdict, 'faster');
  assert.equal(judge(of(110), of(100)).verdict, 'same');
});

test('other limits can be asked for', () => {
  assert.equal(judge(of(100), of(108), { percent: 5, ms: 5 }).verdict, 'slower');
  assert.equal(judge(of(100), of(140), { percent: 50, ms: 15 }).verdict, 'same');
});

test('a scenario that stopped working fails; one the base cannot run does not', () => {
  assert.equal(judge(of(100), { samples: [100], errors: 2 }).verdict, 'broken');
  assert.equal(judge(of(100), undefined).verdict, 'missing');
  assert.equal(judge(of(100), { samples: [], errors: 0 }).verdict, 'missing');
  // New on the tree: the base has no such tool or argument.
  assert.deepEqual(judge(undefined, of(40)), { verdict: 'new', head: 40 });
  // Failing on the base too: nothing to hold the tree to.
  assert.equal(judge({ samples: [100], errors: 1 }, of(300)).verdict, 'unsound');
  assert.equal(judge({ samples: [100], errors: 1 }, { samples: [300], errors: 3 }).verdict, 'unsound');
  assert.equal(judge(undefined, undefined).verdict, 'missing');
});

test('the runs of a build are pooled by scenario', () => {
  const pooled = pool([
    { rows: [{ name: 'click', samples: [10, 12], errors: 0 }, { name: 'hover', samples: [5], errors: 1 }] },
    { rows: [{ name: 'click', samples: [11], errors: 2 }, { name: 'bad' }, null] },
    null,
  ]);
  assert.deepEqual(pooled.get('click'), { samples: [10, 12, 11], errors: 2, runs: 2 });
  assert.deepEqual(pooled.get('hover'), { samples: [5], errors: 1, runs: 1 });
  assert.deepEqual(pooled.get('bad'), { samples: [], errors: 0, runs: 1 });
});

test('the gate fails on slower, broken and missing scenarios', () => {
  const base = [run({ click: [100, 100], hover: [50, 50], read: [20, 20], gone: [10], form: [900, 900] })];
  const head = [
    run({ click: [130, 130], hover: [50, 52], read: [21, 19], form: [700, 700], outline: [8] }),
    { rows: [{ name: 'read', samples: [20], errors: 1 }] },
  ];
  const result = gate(base, head);
  const verdicts = Object.fromEntries(result.rows.map((row) => [row.name, row.verdict]));
  assert.deepEqual(verdicts, { click: 'slower', hover: 'same', read: 'broken', gone: 'missing', form: 'faster', outline: 'new' });
  assert.deepEqual(result.failed.map((row) => row.name), ['click', 'read', 'gone']);
  assert.deepEqual(gate(base, base).failed, []);
});

test('a second timing clears a slower scenario, and nothing else', () => {
  const first = gate([run({ click: [100], hover: [50], read: [20], gone: [10] })],
    [run({ click: [130], hover: [80] }), { rows: [{ name: 'read', samples: [20], errors: 1 }] }]);
  assert.deepEqual(first.failed.map((row) => `${row.name}: ${row.verdict}`), ['click: slower', 'hover: slower', 'read: broken', 'gone: missing']);
  // click was a slow moment; hover is slower again.
  const again = gate([run({ click: [100], hover: [50] })], [run({ click: [104], hover: [79] })]);
  assert.deepEqual(confirm(first, again).map((row) => row.name), ['hover', 'read', 'gone']);
  // A scenario the second timing did not run stays failed.
  assert.deepEqual(confirm(first, gate([run({ hover: [50] })], [run({ hover: [51] })])).map((row) => row.name), ['click', 'read', 'gone']);
  // One that broke in the second timing stays failed too.
  const broke = gate([run({ click: [100], hover: [50] })], [{ rows: [{ name: 'click', samples: [100], errors: 1 }, { name: 'hover', samples: [50], errors: 0 }] }]);
  assert.deepEqual(confirm(first, broke).map((row) => row.name), ['click', 'read', 'gone']);
});

test('a row the bench derives is timed again through the scenario it comes from', () => {
  assert.deepEqual(scenariosFor(['click, change at once (background tab)', 'click, change at once', 'check_box']),
    ['click, change at once', 'check_box']);
  assert.deepEqual(scenariosFor(['open 3 tabs, list, read one behind, close 3, late in the session']), ['calls later']);
});

test('the table says what was measured', () => {
  const text = table(gate([run({ click: [100], hover: [50] })], [run({ click: [130], outline: [8] })]).rows);
  assert.deepEqual(text.split('\n'), [
    'scenario | base | tree | change | verdict',
    'click | 100 | 130 | +30 ms (+30%) | slower',
    'hover | 50 | - | - | missing',
    'outline | - | 8 | - | new',
  ]);
});

test('every scenario of the gate is one the bench has', () => {
  const bench = readFileSync(new URL('../scripts/perf/mcp-bench.mjs', import.meta.url), 'utf8');
  const names = [...bench.matchAll(/name: (?:'([^']+)'|`([^`]+)`)/g)].map((match) => match[1] || match[2]);
  assert.ok(names.length > 30, `${names.length} scenario names read from the bench`);
  for (const wanted of GATE_SCENARIOS) {
    assert.ok(names.some((name) => name.includes(wanted)), `no bench scenario is called "${wanted}"`);
  }
  assert.equal(new Set(GATE_SCENARIOS).size, GATE_SCENARIOS.length);
  // What scenariosFor asks for exists too.
  assert.ok(names.some((name) => name.includes('calls later')));
  assert.match(bench, /\(background tab\)/);
  assert.match(bench, /, late in the session/);
});

test('loading the gate does not run it', () => {
  // The import above would have started a bench (and set an exit code).
  assert.equal(process.exitCode ?? 0, 0);
});
