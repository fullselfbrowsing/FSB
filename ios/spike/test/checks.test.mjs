import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { checkLines, checkTyping, checkWhole, shortfallOf } from '../harness/checks.mjs';
import { buildLine } from '../harness/results.mjs';
import { COMMANDS, FIELDS, GESTURES, KEYS, METHODS, ROWS } from '../harness/rows.mjs';
import { SCRIPTS, checksum, markerText } from '../harness/typing.mjs';
import { SIMULATOR_EVIDENCE, SIMULATOR_LABELS, answer, hello } from './lines.mjs';

const switches = (value) => ({ cmd: 'switch_series', status: 'value', value: { times: 50, right: 50, left_clean: true, ...value } });

test('the rehearsal fails when fewer than 45 of 50 switches are right, or when the screen is not left clean', () => {
  assert.equal(shortfallOf(switches()), null);
  assert.equal(shortfallOf(switches({ right: 45 })), null);
  for (const value of [{ right: 44 }, { right: 0 }, { left_clean: false }, { right: undefined }]) {
    assert.match(shortfallOf(switches(value)), /a bug check and not evidence/, JSON.stringify(value));
  }
});

test('M7 fails on such a line, and passes on the same lines with 45 right', () => {
  const linesWith = (right) => [hello({ evidence: SIMULATOR_EVIDENCE }), answer({ cmd: 'switch_series', value: switches({ right }).value, evidence: SIMULATOR_EVIDENCE })]
    .map((message, index) => ({ seq: index + 1, at: '2026-12-30T10:00:00.000Z', ...buildLine(message, { labels: SIMULATOR_LABELS }) }));
  const check = (lines) => checkLines(lines, lines, { start_method: 'xcodebuild', config_source: 'environment' });
  assert.doesNotThrow(() => check(linesWith(45)));
  assert.throws(() => check(linesWith(44)), /line 2 \(switch_series\) has not 45 of 50 right.*a bug check and not evidence/);
});

test('a minimum is for the lines that it names only', () => {
  assert.equal(shortfallOf(switches({ times: 8, right: 7 })), null, 'a short series of a later plan has no minimum');
  assert.equal(shortfallOf({ cmd: 'switch_series', status: 'probe_missing', value: {} }), null);
  assert.equal(shortfallOf({ cmd: 'evidence', status: 'value', value: {} }), null);
  const web = { cmd: 'web_content', status: 'value', value: { target: 'safari', expected_link_found: false } };
  assert.match(shortfallOf(web), /the link of the known page/);
});

const series = (value) => ({ cmd: 'act_series', status: 'value', value: { gesture: 'tap_element', target: 'uikit_button', route: 'public', times: 20, landed: 20, ...value } });

test('a series without its count fails M7, whatever the gesture', () => {
  for (const gesture of Object.keys(GESTURES)) assert.match(shortfallOf(series({ gesture, landed: undefined })), /a bug check and not evidence/, gesture);
  assert.equal(shortfallOf({ ...series({ landed: undefined }), status: 'probe_missing' }), null);
});

test('a tap that lands fewer than 18 times of 20 fails M7, by element and by point, on every target', () => {
  for (const gesture of ['tap_element', 'tap_point']) {
    for (const target of GESTURES[gesture].targets) {
      for (const landed of [20, 18]) assert.equal(shortfallOf(series({ gesture, target, landed })), null, `${gesture} ${target} ${landed}`);
      for (const landed of [17, 0]) assert.match(shortfallOf(series({ gesture, target, landed })), /18 of 20/, `${gesture} ${target} ${landed}`);
    }
    assert.match(shortfallOf(series({ gesture, times: 1, landed: 0 })), /18 of 20/, 'a single tap that missed');
    assert.equal(shortfallOf(series({ gesture, times: 1, landed: 1 })), null);
  }
  assert.equal(shortfallOf(series({ gesture: 'drag', landed: 3 })), null, 'the other gestures have no minimum');
});

test('a path that comes through fewer than five zones fails M7, unless its call is not there', () => {
  const path = (zonesVisited, status = 'value') => ({ cmd: 'multi_point_path', status, value: { points: 5, zonesVisited } });
  assert.equal(shortfallOf(path(5)), null);
  for (const zones of [4, 0, 6, undefined]) assert.match(shortfallOf(path(zones)), /five zones/, `${zones}`);
  assert.equal(shortfallOf(path(undefined, 'probe_missing')), null);
});

test('a tap by the private call has the same minimum, and a call that is not there has none', () => {
  assert.match(shortfallOf(series({ gesture: 'tap_point', route: 'private', landed: 17 })), /18 of 20/);
  assert.equal(shortfallOf({ ...series({ gesture: 'tap_point', route: 'private', landed: undefined }), status: 'probe_raised' }), null);
});

const scriptOf = (name) => JSON.parse(readFileSync(new URL(`../harness/scripts/${name}.json`, import.meta.url), 'utf8'));

test('a script for the Mac gives the start of the runner five minutes, because Xcode takes long beside other work', () => {
  for (const name of ['smoke', 'rehearsal']) {
    for (const step of scriptOf(name).filter(({ wait }) => wait)) assert.ok(step.timeout_s >= 300, `${name}: ${step.timeout_s} s`);
  }
});

test('a rehearsal step for a row with named parts names the row and one of them, and the rows of this kind have a step', () => {
  const partsOf = (id) => ROWS.find((row) => row.id === id)?.parts.map(({ part }) => part) ?? [];
  const inSmoke = scriptOf('smoke').map((step) => JSON.stringify(step));
  const reached = new Set();
  for (const step of scriptOf('rehearsal').filter(({ cmd }) => cmd)) {
    const { row: home } = COMMANDS[step.cmd];
    if (partsOf(home).length === 0 || inSmoke.includes(JSON.stringify(step))) continue;
    assert.equal(step.row, home, JSON.stringify(step));
    assert.ok(partsOf(home).includes(step.part), JSON.stringify(step));
    reached.add(`${step.row} ${step.part}`);
  }
  const wanted = ['S5', 'S6', 'S7', 'S9', 'S16'].flatMap((id) => partsOf(id).map((part) => `${id} ${part}`));
  for (const place of [...wanted, 'S4 eager', 'S4 settings', 'S8 early']) assert.ok(reached.has(place), `no step for ${place}`);
});

test('the rehearsal makes every gesture twenty times on each of its targets by each of its routes', () => {
  const steps = scriptOf('rehearsal').filter(({ cmd, args }) => cmd === 'act_series' && args.times === 20);
  for (const [gesture, { targets, routes }] of Object.entries(GESTURES)) {
    for (const target of targets) {
      for (const route of routes) {
        const step = steps.find(({ args }) => args.gesture === gesture && args.target === target && args.route === route);
        assert.ok(step, `no step for ${gesture} on ${target} by the ${route} call`);
        assert.equal(step.part, route === 'private' ? `${gesture}_private` : gesture);
        assert.equal(step.timeout_s, 240);
      }
    }
  }
});

test('the rehearsal presses every key, and goes Home after the two that open something of their own', () => {
  const steps = scriptOf('rehearsal');
  const keyOf = (step) => (step?.cmd === 'press_key' ? step.args.key : undefined);
  assert.deepEqual([...new Set(steps.map(keyOf).filter(Boolean))].sort(), [...KEYS].sort());
  for (const key of ['action', 'camera']) assert.equal(keyOf(steps[steps.findIndex((step) => keyOf(step) === key) + 1]), 'home', key);
  for (const step of steps.filter(keyOf)) assert.equal(step.part, keyOf(step) === 'lock' ? 'lock' : `key_${keyOf(step)}`);
  assert.equal(steps.at(-1).cmd, 'stop');
});

test('the rehearsal types every cell of S8 in one run, by all methods and with a marker', () => {
  const runs = scriptOf('rehearsal').filter(({ cmd }) => cmd === 'type_run');
  assert.equal(runs.length, 1);
  const [{ args: { methods = METHODS, marker }, timeout_s: seconds }] = runs;
  assert.deepEqual(methods, METHODS);
  assert.match(marker, /^[0-9a-f]{8}$/);
  assert.equal(seconds, 90);
});

const MARKER = '0a1b2c3d';
const typed = (field, script, method, more = {}) => {
  const expected = checksum(script === 'marker' ? markerText(MARKER) : SCRIPTS[script]);
  return {
    id: 7, cmd: 'type_cell', status: 'value',
    value: {
      field, script, method, exact: true, got_length: 40, got_scalars: 40, got_checksum: more.exact === false ? checksum('') : expected, expected_checksum: expected, autocorrect_changed: false,
      paste_prompt: null, ms: 900,
      ...(script === 'marker' ? { marker: MARKER } : {}), ...more,
    },
  };
};
const wholeRun = () => [
  ...METHODS.flatMap((method) => Object.keys(SCRIPTS).flatMap((script) => FIELDS.map((field) => typed(field, script, method)))),
  typed('secure', 'marker', 'xctest_text'),
  { id: 7, cmd: 'type_run', status: 'value', value: { methods: METHODS, marker: MARKER, cells: 65, ms_per_method: Object.fromEntries(METHODS.map((method) => [method, 50_000])) } },
];

test('M7 fails when XCTest cannot type plain ASCII into one of the four fields', () => {
  for (const field of FIELDS) {
    assert.equal(shortfallOf(typed(field, 'ascii', 'xctest_text')), null, field);
    assert.match(shortfallOf(typed(field, 'ascii', 'xctest_text', { exact: false })), /the exact text/, field);
  }
  assert.equal(shortfallOf(typed('secure', 'emoji', 'xctest_text', { exact: false })), null, 'iOS drops it, and that is an answer');
  assert.equal(shortfallOf(typed('plain', 'ascii', 'key_taps', { exact: false })), null);
});

test('M7 fails when the runner types another text than typing.mjs holds, or does not say whether it was exact', () => {
  assert.match(shortfallOf(typed('plain', 'korean', 'paste', { expected_checksum: checksum('x') })), /the checksum of typing\.mjs/);
  assert.match(shortfallOf(typed('secure', 'marker', 'xctest_text', { expected_checksum: checksum(markerText('00000000')) })), /the checksum of typing\.mjs/);
  for (const exact of [undefined, null, 1]) assert.match(shortfallOf(typed('plain', 'korean', 'paste', { exact })), /the checksum of typing\.mjs/);
});

test('M7 fails on a cell that contradicts itself', () => {
  assert.equal(shortfallOf(typed('secure', 'korean', 'xctest_text', { exact: false })), null, 'a text that did not arrive is an answer');
  assert.match(shortfallOf(typed('secure', 'ascii', 'xctest_text', { got_length: 0, got_checksum: checksum('') })), /its own checksums/, 'exact, although nothing arrived');
  assert.match(shortfallOf(typed('secure', 'korean', 'paste', { exact: false, got_checksum: checksum(SCRIPTS.korean) })), /its own checksums/, 'not exact, although it arrived');
});

test('a rehearsal is not whole without plain ASCII by XCTest in each of the four fields', () => {
  assert.doesNotThrow(() => checkWhole(wholeRun()));
  for (const field of FIELDS) {
    const isHere = ({ value }) => value.field === field && value.script === 'ascii' && value.method === 'xctest_text';
    assert.throws(() => checkWhole(wholeRun().filter((line) => !isHere(line))), new RegExp(`no exact ascii by xctest_text in ${field}`), field);
  }
  assert.throws(() => checkWhole([typed('secure', 'ascii', 'xctest_text')]), /in plain, multi, web/, 'one type_cell passed for the run');
});

test('M7 holds a typing run to its cells, its order and its closing line', () => {
  const failsWith = (lines, words) => assert.throws(() => checkTyping(lines), words);
  assert.doesNotThrow(() => checkTyping(wholeRun()));
  failsWith(wholeRun().slice(1), /64 lines of 65 cells/);
  failsWith([...wholeRun().slice(0, 40), typed('plain', 'ascii', 'xctest_text'), ...wholeRun().slice(41)], /each cell once/);
  const [first, ...rest] = wholeRun();
  failsWith([...rest.slice(0, 63), first, ...rest.slice(63)], /key_taps/);
  const short = wholeRun();
  short.at(-1).value.ms_per_method = { paste: 1 };
  failsWith(short, /the time of each method/);
});

test('M7 fails when a typed text or the digits of the marker stand where they may not', () => {
  for (const text of [...Object.values(SCRIPTS), `x${MARKER}`]) {
    const lines = wholeRun();
    lines[3].detail = text;
    assert.throws(() => checkTyping(lines), /typed text|marker/);
  }
});

test('M7 holds the lines of every rehearsal to this, and not only those that a test hands over', () => {
  const linesWith = (detail) => [hello({ evidence: SIMULATOR_EVIDENCE }), answer({ cmd: 'type_cell', value: typed('secure', 'marker', 'xctest_text').value, detail, evidence: SIMULATOR_EVIDENCE })]
    .map((message, index) => ({ seq: index + 1, at: '2026-12-30T10:00:00.000Z', ...buildLine({ ...message, run: '99999999' }, { labels: SIMULATOR_LABELS }) }));
  const check = (lines) => checkLines(lines, lines, { start_method: 'xcodebuild', config_source: 'environment' });
  assert.doesNotThrow(() => check(linesWith(null)));
  assert.throws(() => check(linesWith(`x${MARKER}`)), /the digits of the marker outside marker/);
});
