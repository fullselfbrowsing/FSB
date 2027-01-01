import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  ALLOWED_FIELDS,
  EVIDENCE_FIELDS,
  LABELS,
  STATUSES,
  VALUE_STRING_KEYS,
  appendResult,
  buildLine,
  buildMacLine,
  counts,
  inOrder,
  median,
  percentile90,
  readResults,
  validateLine,
} from '../harness/results.mjs';
import { COMMANDS, FIELDS, GESTURES, KEYS, METHODS, P_CHECKS, ROWS, THERMAL_STATES } from '../harness/rows.mjs';
import { COUNTING_LABELS, RUNNER_EVIDENCE, SIMULATOR_EVIDENCE, SIMULATOR_LABELS, answer, hello } from './lines.mjs';

const trackedResults = join(dirname(fileURLToPath(import.meta.url)), '..', 'results');
const RUNNER_FIELDS = Object.keys(RUNNER_EVIDENCE);
const HARNESS_FIELDS = Object.keys(COUNTING_LABELS);

/** The closed lists of SKELETON.md, "The wire contract", written out: the phone half sends these words. */
const HARNESS_LISTS = {
  launched_by: ['xcodebuild-test', 'simctl-launch', 'devicectl-launch', 'icon', 'icon-xcode-installed', 'link'],
  install_method: ['simctl-install', 'xcodebuild', 'devicectl-install'],
  cable: ['attached', 'detached', 'not_applicable'],
  build_variant: ['default', 'embedded', 'resigned', 'resigned_free', 'link'],
  sitting: ['rehearsal', 'first', 'unattended', 'second'],
};

const countingLine = (over) => buildLine(answer(over), { labels: COUNTING_LABELS });
/** A copy of `line` with one field replaced. `path` is dotted. */
function changed(line, path, value) {
  const copy = structuredClone(line);
  const keys = path.split('.');
  const last = keys.pop();
  let at = copy;
  for (const key of keys) at = at[key];
  if (value === undefined) delete at[last];
  else at[last] = value;
  return copy;
}
const accepted = (line, why) => assert.deepEqual(validateLine(line), [], why);
const rejected = (line, why) => assert.notEqual(validateLine(line).length, 0, `accepted: ${why}`);

function withFolder(body) {
  const folder = mkdtempSync(join(tmpdir(), 'spike-results-'));
  try {
    return body(folder);
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}

test('the evidence fields are the thirteen of the runner and the five of the harness', () => {
  assert.deepEqual([...EVIDENCE_FIELDS].sort(), [...RUNNER_FIELDS, ...HARNESS_FIELDS].sort());
  assert.equal(EVIDENCE_FIELDS.length, 18);
});

test('buildLine gives a line for an answer with run, rseq and every evidence field', () => {
  const line = buildLine(answer(), { labels: COUNTING_LABELS });
  assert.equal(line.run, '0a1b2c3d');
  assert.equal(line.rseq, 4);
  assert.equal(line.id, 3);
  assert.equal(line.cmd, 'act_series');
  assert.equal(line.row, COMMANDS.act_series.row);
  assert.equal(line.source, 'socket');
  assert.equal(line.detail, null);
  assert.deepEqual(line.value, answer().value);
  for (const field of EVIDENCE_FIELDS) assert.ok(line.evidence[field] !== undefined, `no ${field}`);
  assert.deepEqual(line.evidence, { ...RUNNER_EVIDENCE, ...COUNTING_LABELS });
  accepted(line, 'an answer');
  assert.equal(buildLine(answer(), { labels: COUNTING_LABELS, row: 'S8', part: 'early', source: 'journal' }).part, 'early');
});

test('a step with progress stands under the command that it is a step of', () => {
  const placeOf = (value) => {
    const { row, part } = buildLine(answer({ cmd: 'evidence', value }), { labels: COUNTING_LABELS });
    return [row, part];
  };
  for (const progress of ['cycle_1', 'cycle_10']) assert.deepEqual(placeOf({ progress }), ['S3', 'cycle'], progress);
  for (const progress of ['armed', 'fired', 'read_after']) assert.deepEqual(placeOf({ progress }), ['S3', 'volume_buttons'], progress);
  assert.deepEqual(placeOf({}), ['meta', null]);
});

test('a sample that a longer command took stands under that command, whichever harness hears it', () => {
  const placeOf = (cmd, value) => {
    const { row, part } = buildLine(answer({ cmd, value }), { labels: COUNTING_LABELS });
    return [row, part];
  };
  const night = { hours: 8.25, ping_s: 25, sample_s: 300 };
  for (const cmd of ['alive_sample', 'battery_sample', 'storage_sample', 'wire_report', 'long_run']) assert.deepEqual(placeOf(cmd, night), ['S2', 'long_run'], cmd);
  assert.deepEqual(placeOf('alive_sample', { seconds: 60 }), ['S1', 'background']);
  for (const cmd of ['battery_sample', 'storage_sample']) assert.deepEqual(placeOf(cmd, { seconds: 600 }), ['S14', 'loop'], cmd);
  assert.deepEqual(placeOf('alive_sample', {}), ['S2', null], 'four steps of the night send it, and only the step tells which');
  assert.deepEqual([placeOf('storage_sample', {}), placeOf('battery_sample', {}), placeOf('wire_report', {})], [['S2', 'storage'], ['S14', 'idle'], ['S13', 'connect']]);
  const asked = buildLine(answer({ cmd: 'alive_sample', value: night }), { labels: COUNTING_LABELS, row: 'S2', part: 'lock' });
  assert.equal(asked.part, 'lock', 'the step goes before what the value says');
});

test('buildLine gives a hello line under S1, part start, without the token', () => {
  const line = buildLine(hello({ token: 'ab'.repeat(32) }), { labels: COUNTING_LABELS });
  assert.equal(line.cmd, 'hello');
  assert.equal(line.status, 'value');
  assert.equal(line.row, 'S1');
  assert.equal(line.part, 'start');
  assert.equal(line.id, null);
  assert.ok(!JSON.stringify(line).includes('abab'), 'the token is in the line');
  accepted(line, 'a hello');
  const reconnect = buildLine(hello({ rseq: 9 }), { labels: COUNTING_LABELS, row: 'meta', part: 'reconnect' });
  assert.equal(reconnect.row, 'meta');
  accepted(reconnect, 'a reconnect');
});

test('a label the runner sends does not take the place of the harness label', () => {
  const evidence = { ...RUNNER_EVIDENCE, launched_by: 'icon', cable: 'detached' };
  const line = buildLine(answer({ evidence }), { labels: SIMULATOR_LABELS });
  assert.equal(line.evidence.launched_by, 'xcodebuild-test');
  assert.equal(line.evidence.cable, 'not_applicable');
  const { launched_by: _launchedBy, ...unlabelled } = COUNTING_LABELS;
  rejected(buildLine(answer({ evidence }), { labels: unlabelled }), "the runner's word for how it was started");
});

test('buildMacLine copies the last hello, whichever kind it was', () => {
  const first = buildLine(hello(), { labels: { ...COUNTING_LABELS, cable: 'attached' } });
  const second = buildLine(hello({ run: '11111111', evidence: { ...RUNNER_EVIDENCE, runner_build: '8' } }), { labels: COUNTING_LABELS });
  const line = buildMacLine({ cmd: 'mac:ddi', source: 'mac', status: 'value' }, { lines: [first, second, countingLine()] });
  assert.equal(line.source, 'mac');
  assert.equal(line.row, 'meta');
  assert.equal(line.run, null);
  assert.equal(line.rseq, null);
  assert.equal(line.evidence.runner_build, '8');
  assert.equal(line.evidence.cable, 'detached');
  accepted(line, 'a mac line');

  // A no_hello line is later than both, so its labels hold.
  const missed = buildMacLine(
    { cmd: 'hello', source: 'mac', status: 'error', detail: 'no_hello', row: 'S1', part: 'start' },
    { lines: [first, second], labels: { ...COUNTING_LABELS, launched_by: 'devicectl-launch' } },
  );
  assert.equal(missed.evidence.launched_by, 'devicectl-launch');
  assert.equal(missed.evidence.runner_build, '8');
  accepted(missed, 'a no_hello line');
  const after = buildMacLine({ cmd: 'observe', source: 'owner', status: 'value' }, { lines: [first, second, missed] });
  assert.equal(after.evidence.launched_by, 'devicectl-launch');
});

test('buildMacLine holds null for what nobody knows yet', () => {
  const line = buildMacLine({ cmd: 'mac:ddi', source: 'mac', status: 'value', row: 'S1', part: 'image_mount' }, { lines: [] });
  assert.equal(line.evidence.environment, 'device');
  for (const field of EVIDENCE_FIELDS) if (field !== 'environment') assert.equal(line.evidence[field], null, field);
  accepted(line, 'a mac line in an empty file');
});

test('buildMacLine takes the harness fields from the wait or the hello before the flags', () => {
  const flags = { sitting: 'second', install_method: 'xcodebuild', build_variant: 'embedded' };
  const empty = buildMacLine({ cmd: 'mac:ddi', source: 'mac', status: 'value' }, { lines: [], flags });
  assert.equal(empty.evidence.sitting, 'second');
  assert.equal(empty.evidence.build_variant, 'embedded');
  assert.equal(empty.evidence.launched_by, null);
  const known = buildMacLine({ cmd: 'mac:ddi', source: 'mac', status: 'value' }, { lines: [buildLine(hello(), { labels: COUNTING_LABELS })], flags });
  assert.equal(known.evidence.install_method, 'devicectl-install');
  assert.equal(known.evidence.build_variant, 'default');
});

test('a line made for a command keeps its id and the run it went to', () => {
  const line = buildMacLine(
    { cmd: 'read_series', source: 'mac', status: 'error', detail: 'no_answer', id: 12, run: '0a1b2c3d', row: 'S4', part: 'eager' },
    { lines: [buildLine(hello(), { labels: COUNTING_LABELS })] },
  );
  assert.equal(line.id, 12);
  assert.equal(line.run, '0a1b2c3d');
  assert.equal(line.rseq, null);
  accepted(line, 'a no_answer line');
});

test('validateLine rejects a missing or unknown evidence field', () => {
  for (const field of EVIDENCE_FIELDS) rejected(changed(countingLine(), `evidence.${field}`, undefined), `no ${field}`);
  rejected(changed(countingLine(), 'evidence.owner_name', 'x'), 'an unknown evidence field');
});

test("validateLine accepts exactly the words of SKELETON.md for the harness's fields", () => {
  assert.deepEqual(LABELS, HARNESS_LISTS);
  assert.deepEqual(Object.keys(HARNESS_LISTS), HARNESS_FIELDS);
  const words = [...new Set(Object.values(HARNESS_LISTS).flat()), 'unknown', ''];
  for (const [field, list] of Object.entries(HARNESS_LISTS)) {
    const taken = words.filter((word) => validateLine(changed(countingLine(), `evidence.${field}`, word)).length === 0);
    assert.deepEqual(taken.sort(), [...list].sort(), field);
  }
});

test('validateLine rejects a value outside the closed lists', () => {
  for (const path of ['status', 'source', 'row', ...HARNESS_FIELDS.map((field) => `evidence.${field}`)]) {
    rejected(changed(countingLine(), path, 'something_else'), path);
  }
  rejected(changed(countingLine(), 'evidence.environment', 'mac'), 'environment');
  rejected(changed(countingLine(), 'evidence.start_method', 'icon'), 'start_method');
  rejected(changed(countingLine(), 'evidence.debugger', 'no'), 'a word where a yes or no belongs');
  assert.deepEqual([...STATUSES].sort(), [
    'error', 'no_call_found', 'not_possible_on_simulator', 'probe_missing', 'probe_raised', 'refused', 'value',
  ]);
  for (const status of STATUSES) accepted(countingLine({ status }), status);
});

test('validateLine rejects a run that is not eight hex digits', () => {
  for (const run of ['0a1b2c3', '0a1b2c3d4', '0A1B2C3D', 'zzzzzzzz', 12345678, null]) {
    rejected(changed(countingLine(), 'run', run), `run ${run}`);
  }
  rejected(changed(countingLine(), 'rseq', null), 'an answer with no rseq');
  rejected(changed(countingLine(), 'id', null), 'an answer with no id');
  rejected(changed(countingLine(), 'duration_ms', null), 'an answer with no duration');
});

test('validateLine rejects a field outside the allowed list at any depth', () => {
  accepted(changed(countingLine(), 'value', { times: 1, durations_ms: [1, 2.5] }), 'allowed keys');
  rejected(changed(countingLine(), 'value.label', 'x'), 'a label');
  rejected(changed(countingLine(), 'value', { times: { title: 1 } }), 'a key one level down');
  rejected(changed(countingLine(), 'value', { times: [[{ text: 1 }]] }), 'a key inside a list');
  rejected(changed(countingLine(), 'value', 'words'), 'a value that is no object');
  rejected(changed(countingLine(), 'token', 'x'), 'an unknown field of the line');
  for (const name of ['label', 'title', 'text', 'token']) assert.ok(!ALLOWED_FIELDS.includes(name), name);
});

test('validateLine rejects a string under a key that holds none, and a sentence under one that may', () => {
  for (const key of VALUE_STRING_KEYS) assert.ok(ALLOWED_FIELDS.includes(key), key);
  rejected(changed(countingLine(), 'value.landed', 'twenty'), 'a string under a number key');
  rejected(changed(countingLine(), 'value.times', ['a']), 'a string in a list under a number key');
  rejected(changed(countingLine(), 'value.target', 'x'.repeat(121)), 'a long string');
  accepted(changed(countingLine(), 'value.target', 'x'.repeat(120)), 'a string of 120');
  rejected(changed(countingLine(), 'value.target', 'Hello from the owner'), 'a sentence');
});

test('a line with a key named label, title or text is rejected, however deep it stands', () => {
  for (const name of ['label', 'title', 'text']) {
    for (const held of ['Inbox', 'inbox', 7, true, null, []]) {
      const places = [{ [name]: held }, { times: { [name]: held } }, { durations_ms: [{ [name]: held }] }, { times: [[{ times: { [name]: held } }]] }];
      for (const value of places) rejected(changed(countingLine(), 'value', { ...countingLine().value, ...value }), JSON.stringify(value));
    }
  }
});

/** What a runner that reads other apps can meet: words on a screen, a name, a number to call and the id of an app. */
const OF_ANOTHER_APP = ['General', 'Meeting at five', 'Mom', 'someone@example.com', '+15551234567', 'com.apple.Preferences', 'com.example.bank', 'https://example.com/', '\ud83d\ude00'];

test('no key of value takes what the screen of another app says, or its bundle id', () => {
  for (const key of ALLOWED_FIELDS) {
    for (const text of OF_ANOTHER_APP) {
      for (const held of [text, [text], { [key]: text }]) rejected(changed(countingLine(), 'value', { [key]: held }), `${key}: ${JSON.stringify(held)}`);
    }
  }
});

/** One answer of each command of S1, S2, S13 and S14, with the samples of a night. */
const READING = { wall_ms: 1_767_225_600_000, uptime_s: 86_400.5, footprint_bytes: 48_234_496, thermal_state: 'nominal', charging: false, protected_data: 'unlocked' };
const PINGS = { sent: 1188, answered: 1184, max_gap_ms: 61_000.2, reconnects: 2 };
const NIGHT = { hours: 8.25, ping_s: 25, sample_s: 300 };
const LIVED = {
  alive_sample: [READING, { ...READING, charging: null, protected_data: null }, { ...NIGHT, ...READING, ...PINGS, connected: true, max_late_ms: 812, session_open: true }],
  background_survival: [{ seconds: 60, samples: 12, max_gap_ms: 5012.1, alive_at_end: true, background_for_s: 834.2 }],
  storage_sample: [{
    free_bytes: 41e9, free_important_bytes: 46e9, free_opportunistic_bytes: 39e9, free_statfs_bytes: 41e9, tmp_bytes: 0, library_bytes: 131_072, caches_bytes: 65_536, documents_bytes: 262_144,
  }],
  call_closed_app: ['none', 'com.apple.dt.XCTest.XCTFuture:1000', 'kXCUIErrorDomain:10004', 'raised:NSInternalInconsistencyException'].map((error) => ({ snapshot_error: error, issues: 1, runner_alive: true })),
  long_run: [{ ...NIGHT, ...PINGS, samples: 100, connected: true, max_late_ms: 812, session_open: true, ended_by: 'schedule' }, { ...NIGHT, ...PINGS, ended_by: 'stop' }],
  ping_hold: [{ interval_s: 5, duration_s: 30, ...PINGS }],
  battery_sample: [{ battery_level: 0.85, battery_state: 'unplugged', thermal_state: 'fair' }],
  loop_ten_minutes: [{ seconds: 600, rounds: 212, landed: 211, max_thermal_state: 'serious' }],
  local_network_alert: [
    { seen: true, seconds_visible: 8.2, wire_state: 'waiting', looks: 41, names_local_network: true }, { seen: false, seconds_visible: null, wire_state: 'ready', looks: 1, names_local_network: null }],
};

test('what the commands of a night say may be written, and nothing else in its place', () => {
  for (const [cmd, values] of Object.entries(LIVED)) {
    for (const value of values) accepted(countingLine({ cmd, value }), `${cmd}: ${JSON.stringify(value)}`);
  }
  const words = {
    thermal_state: THERMAL_STATES, max_thermal_state: THERMAL_STATES, battery_state: ['unplugged', 'charging', 'full', 'unknown'],
    ended_by: ['schedule', 'stop'], wire_state: ['setup', 'waiting', 'preparing', 'ready', 'failed', 'cancelled'],
  };
  for (const [key, list] of Object.entries(words)) {
    for (const word of list) accepted(countingLine({ value: { [key]: word } }), `${key}: ${word}`);
    for (const word of ['hot', 'Nominal', 'crash', '']) rejected(countingLine({ value: { [key]: word } }), `${key}: ${word}`);
  }
  // An error has a code. A bundle id or a sentence has none.
  for (const text of ['com.example.bank:3', 'com.apple.Preferences', 'Application is not running', 'raised:', 'raised:no such app', 'XCTFuture']) {
    rejected(countingLine({ value: { snapshot_error: text } }), `snapshot_error: ${text}`);
  }
  for (const key of ['wall_ms', 'uptime_s', 'max_gap_ms', 'max_late_ms', 'background_for_s', 'seconds_visible']) rejected(countingLine({ value: { [key]: -1 } }), `${key} below zero`);
  for (const detail of ['dropped:no_pong', 'dropped:closed', 'dropped:broken', 'reconnected']) accepted(countingLine({ cmd: 'wire_report', value: NIGHT, detail }), detail);
});

test('text from a closed list is one of its words', () => {
  const lists = {
    encoding: ['png', 'jpeg'],
    encoded_call: ['missing', 'raised', 'nothing', 'returned'],
  };
  for (const [key, words] of Object.entries(lists)) {
    for (const word of words) accepted(changed(countingLine(), 'value', { [key]: word }), `${key}: ${word}`);
    for (const word of ['general', 'inbox', '', `${words[0]}s`, `${words[0]}\n`, words[0].toUpperCase()]) rejected(changed(countingLine(), 'value', { [key]: word }), `${key}: ${word}`);
  }
});

test('text under value is a name, whatever else has no space in it', () => {
  for (const name of ['uikit_button', 'fixture:tap', 'app:owner_swiftui', 'public']) accepted(changed(countingLine(), 'value.target', name), name);
  for (const text of ['someone@example.com', '+15551234567', '/Users/somebody/Library/x', 'com.example.bank', 'AB12CD34' + 'EF.com.example',
    'a\u200bb\u200bc', '\ucf54\ub4dc123456', 'Button', 'a\nb', '']) {
    rejected(changed(countingLine(), 'value.target', text), JSON.stringify(text));
  }
});

test('only the inputs of a key, which are text of the fixture, may hold a space', () => {
  const spaced = VALUE_STRING_KEYS.filter((key) => validateLine(changed(countingLine(), 'value', { [key]: 'staticText|row-250|Row 250|' })).length === 0);
  assert.deepEqual(spaced.sort(), ['inputs_after', 'inputs_before']);
  for (const text of ['Hello from the owner', 'cell|row-1|Row 1', 'cell|row-1|someone@example.com|', `cell|row-1|${'x'.repeat(120)}|`]) {
    rejected(changed(countingLine(), 'value', { inputs_before: text }), text);
  }
});

test('a content key is sixteen hex digits', () => {
  for (const key of ['key_before', 'key_after']) {
    accepted(changed(countingLine(), 'value', { [key]: '1a55937a5b1c20ff' }), key);
    for (const text of ['1a55937a5b1c20f', '1a55937a5b1c20ff0', '1A55937A5B1C20FF', 'staticText|row-1', 'g'.repeat(16), '']) {
      rejected(changed(countingLine(), 'value', { [key]: text }), `${key}: ${text}`);
    }
  }
});

test('an app is known by its key, and no bundle id goes under any key of a value', () => {
  const words = { app: ['settings', 'owner_game'], expect: ['safari', 'fixture', 'springboard'], reported_key: ['mail', 'fixture', 'springboard', 'other', 'several', 'none'] };
  for (const [key, allowed] of Object.entries(words)) {
    for (const word of allowed) accepted(changed(countingLine(), 'value', { [key]: word }), `${key}: ${word}`);
    for (const text of ['com.apple.Preferences', 'Settings', 'files', 'other app', '']) rejected(changed(countingLine(), 'value', { [key]: text }), `${key}: ${text}`);
  }
  for (const key of VALUE_STRING_KEYS) rejected(changed(countingLine(), 'value', { [key]: 'com.apple.Preferences' }), key);
  rejected(changed(countingLine(), 'value', { cases: { 'com.apple.Preferences': { right: 1, times: 1 } } }), 'a bundle id as a key');
  rejected(changed(countingLine(), 'value', { apps: { settings: 'com.apple.Preferences' } }), 'the map of set_apps');
});

test('a series of presses holds counts and times, and the words of the closed lists', () => {
  const value = { gesture: 'tap_point', target: 'safari_link', route: 'public', times: 20, landed: 20, mean_ms: 351.2, max_ms: 402.8, max_proof_ms: 1204.9 };
  accepted(changed(countingLine(), 'value', value), 'a series');
  accepted(changed(countingLine(), 'value', { ...value, landed: 0, max_proof_ms: null }), 'a series in which nothing landed');
  for (const key of ['mean_ms', 'max_ms', 'max_proof_ms']) rejected(changed(countingLine(), 'value', { ...value, [key]: 'long' }), key);
  for (const [key, words] of Object.entries({ gesture: Object.keys(GESTURES), route: ['public', 'private', 'public_scan', 'shared', 'loopback'], direction: ['runner_to_app', 'app_to_runner'] })) {
    for (const word of words) accepted(changed(countingLine(), 'value', { [key]: word }), `${key}: ${word}`);
    for (const word of ['pinch', 'general', 'Tap', '', `${words[0]}s`]) rejected(changed(countingLine(), 'value', { [key]: word }), `${key}: ${word}`);
  }
});

test('a key and its proof are words of their lists, and a path holds counts', () => {
  const lists = { key: KEYS, proof: ['field_length', 'previous_screen', 'springboard_front', 'front_app_changed', 'none'] };
  for (const [key, words] of Object.entries(lists)) {
    for (const word of words) accepted(changed(countingLine(), 'value', { [key]: word }), `${key}: ${word}`);
    for (const word of ['a', 'escape', 'Home', '', `${words[0]}s`]) rejected(changed(countingLine(), 'value', { [key]: word }), `${key}: ${word}`);
  }
  accepted(changed(countingLine(), 'value', { points: 5, zonesVisited: 5 }), 'a path');
  rejected(changed(countingLine(), 'value', { zonesVisited: 'five' }), 'a count in words');
});

test('a cell of S8 holds sizes and checksums, and no text can stand in it', () => {
  const value = {
    field: 'secure', script: 'emoji', method: 'paste', exact: true, got_length: 40, got_scalars: 46, got_checksum: '1a55937a5b1c20ff', expected_checksum: '1a55937a5b1c20ff',
    autocorrect_changed: false, paste_prompt: null, ms: 4980.5,
  };
  const cell = (more) => changed(countingLine(), 'value', { ...value, ...more });
  accepted(cell({}), 'a cell');
  accepted(cell({ script: 'marker', marker: '0a1b2c3d' }), 'the marker');
  for (const key of ['typed', 'got', 'text', 'content']) rejected(cell({ [key]: 'The quick brown fox' }), key);
  for (const key of ALLOWED_FIELDS) {
    for (const text of ['The quick brown fox jumps over 12 dogs. ', 'FSBSPIKEMARK0a1b2c3d', '\ud83d\ude00']) rejected(cell({ [key]: text }), `${key}: ${text}`);
  }
  for (const [key, words] of Object.entries({ field: FIELDS, method: METHODS, script: ['ascii', 'accented', 'korean', 'emoji', 'marker'] })) {
    for (const word of words) accepted(cell({ [key]: word }), `${key}: ${word}`);
    for (const word of ['the', 'plainField', '', `${words[0]}s`]) rejected(cell({ [key]: word }), `${key}: ${word}`);
  }
  for (const marker of ['0a1b2c3', '0a1b2c3d4', '0A1B2C3D', 'password']) rejected(cell({ marker }), `marker ${marker}`);
});

test('the closing line of a typing run holds its methods, the number of cells and the time for each method', () => {
  const value = { methods: METHODS, marker: '0a1b2c3d', cells: 65, ms_per_method: Object.fromEntries(METHODS.map((method) => [method, 52934.1])) };
  accepted(changed(countingLine(), 'value', value), 'a run');
  rejected(changed(countingLine(), 'value', { ...value, methods: ['xctest_text', 'dictation'] }), 'a method outside the list');
  rejected(changed(countingLine(), 'value', { ...value, ms_per_method: { dictation: 1 } }), 'a time for a method outside the list');
});

test('a notification round holds the action, the thread and times, and the words of the closed lists', () => {
  const round = {
    id: 1, press: 'allow', timeout_s: 60, action: 'ALLOW', on_main_thread: true, arrived_during_xcuitest_call: true, seconds_post_to_answer: 4.2, reported_key: 'fixture',
  };
  accepted(changed(countingLine(), 'value', round), 'a round');
  accepted(changed(countingLine(), 'value', { ...round, press: 'none', action: 'none', on_main_thread: null, arrived_during_xcuitest_call: null, seconds_post_to_answer: null }), 'a round that nobody answered');
  accepted(changed(countingLine(), 'value', { condition: 'face_down', press: 'none', delay_s: 41, action: 'opened' }), 'a timed round');
  accepted(changed(countingLine(), 'value', { press: false, authorization: 'authorized', alerts: true, banners: true, lock_screen: true, in_list: true }), 'the permission');
  accepted(changed(countingLine(), 'value', { element_type: 83, identifier: 'NotificationShortLookView', child_count: 1, node_count: 18, button_count: 0 }), 'the own notification');
  const lists = {
    action: ['ALLOW', 'DECLINE', 'opened', 'dismissed', 'none'],
    press: ['none', 'allow', 'decline'],
    condition: ['in_hand', 'other_app', 'locked', 'face_down'],
    authorization: ['authorized', 'denied', 'not_determined', 'provisional', 'ephemeral', 'unknown'],
  };
  for (const [key, words] of Object.entries(lists)) {
    for (const word of words) accepted(changed(countingLine(), 'value', { [key]: word }), `${key}: ${word}`);
    for (const word of ['Approve step', 'approve', 'Allow step', '', `${words[0]}s`]) rejected(changed(countingLine(), 'value', { [key]: word }), `${key}: ${word}`);
  }
  for (const word of ['other', 'none', 'NotificationLongLookView']) accepted(changed(countingLine(), 'value', { identifier: word }), word);
  for (const word of ['NotificationFromMom2', 'Notification Mom', 'com.apple.MobileSMS', 'row-1', '']) rejected(changed(countingLine(), 'value', { identifier: word }), word);
  for (const key of ['title', 'body', 'label']) rejected(changed(countingLine(), 'value', { ...round, [key]: 'none' }), key);
});

test('a system surface is told by counts and flags, and the two alerts by the button that was pressed', () => {
  accepted(changed(countingLine(), 'value', { surface: 'permission_alert', present: true, node_count: 41, button_count: 4, owned_by: 'springboard', closed: true }), 'a surface that was read');
  accepted(changed(countingLine(), 'value', { surface: 'control_center', changed: false, closed: true }), 'a surface that was touched');
  accepted(changed(countingLine(), 'value', {
    signin_pressed: 'continue', calendar_pressed: 'deny', alert_dismissed_unasked: true, default_handler: 'returned', handler_switch: 'returned', closed: true,
  }), 'what the handler pressed');
  accepted(changed(countingLine(), 'value', { tap_count: 1, button_top: 241 }), 'where the button lies');
  const lists = {
    surface: ['permission_alert', 'notification_banner', 'notification_center', 'share_sheet', 'control_center', 'keyboard'],
    owned_by: ['springboard', 'fixture', 'other'],
    signin_pressed: ['continue', 'cancel', 'none'],
    calendar_pressed: ['allow', 'deny', 'none'],
    default_handler: ['missing', 'raised', 'nothing', 'returned'],
    handler_switch: ['missing', 'raised', 'returned'],
  };
  for (const [key, words] of Object.entries(lists)) {
    for (const word of words) accepted(changed(countingLine(), 'value', { [key]: word }), `${key}: ${word}`);
    for (const word of ['Allow', 'home_screen', 'Do not allow', '', `${words[0]}s`]) rejected(changed(countingLine(), 'value', { [key]: word }), `${key}: ${word}`);
  }
});

test('the session and the lock are told by outcomes, counts and flags, and by the words of the closed lists', () => {
  accepted(changed(countingLine(), 'value', {
    shared_session: 'returned', invalidation_handler: 'returned', background_assertion: 'no_reply', automation_mode: 'denied', device_automation_mode: 'missing',
  }), 'the probe of the session');
  accepted(changed(countingLine(), 'value', { times: 10, survived: 10, reads_after: 9 }), 'the cycles');
  accepted(changed(countingLine(), 'value', { seconds: 120, fired: true, seconds_to_fire: 14.2, can_read_after: false }), 'the watch');
  const signals = { lock_state: 'locked', blanked_screen: 'unlocked', protected_data: 'unknown', cover_sheet: 'locked' };
  accepted(changed(countingLine(), 'value', { lock_signal: 'locked', signals, user_presence: 'supported' }), 'the lock signals');
  accepted(changed(countingLine(), 'value', {
    until: 'locked', timeout_s: 120, reached: true, seconds: 2.1, first_signal: 'lock_state', protected_data_notified: true, lock_signal: 'locked', signals,
  }), 'a wait for the lock');
  accepted(changed(countingLine(), 'value', { lock_signal: 'locked', signals, springboard_nodes: 272, app_nodes: null }), 'a reading of the locked phone');
  accepted(changed(countingLine(), 'value', { lock_signal: 'locked', signals, nodes_before: 272, nodes_after: 168, user_present: 'returned', woke_by: 'home' }), 'a wake');
  accepted(changed(countingLine(), 'value', { seen: true }), 'what the owner saw');
  const calls = ['missing', 'raised', 'nothing', 'returned', 'denied', 'no_reply'];
  const states = ['locked', 'unlocked', 'unknown'];
  const lists = {
    progress: ['cycle_1', 'cycle_10', 'armed', 'fired', 'read_after'],
    shared_session: calls, invalidation_handler: calls, background_assertion: calls, automation_mode: calls, device_automation_mode: calls,
    lock_signal: states, lock_state: states, blanked_screen: states, protected_data: states, cover_sheet: states,
    until: ['locked', 'unlocked'],
    first_signal: ['lock_state', 'blanked_screen', 'protected_data', 'cover_sheet'],
    user_presence: ['missing', 'raised', 'nothing', 'supported', 'not_supported'],
    user_present: ['missing', 'raised', 'returned'],
    woke_by: ['user_present', 'home', 'none', 'unknown'],
  };
  for (const [key, words] of Object.entries(lists)) {
    for (const word of words) accepted(changed(countingLine(), 'value', { [key]: word }), `${key}: ${word}`);
    for (const word of ['Unlock to see it', 'cycle_', 'cycle_1000', 'step', '', `${words[0]}s`]) rejected(changed(countingLine(), 'value', { [key]: word }), `${key}: ${word}`);
  }
});

test('validateLine rejects a number that JSON writes as null, and a gap in a list', () => {
  for (const number of [NaN, Infinity, -Infinity]) {
    rejected(changed(countingLine(), 'value.landed', number), `landed ${number}`);
    rejected(changed(countingLine(), 'value.durations_ms', [100, number, 300]), `${number} in a list`);
  }
  rejected(changed(countingLine(), 'value.durations_ms', [100, null, 300]), 'null in a list');
  accepted(changed(countingLine(), 'value.landed', null), 'a value the phone does not tell');
});

test('validateLine rejects a time below zero, which was measured from something else than it says', () => {
  for (const key of ['seconds_post_to_answer', 'seconds', 'seconds_to_fire', 'delay_s', 'max_ms', 'ms']) {
    for (const time of [0, 4.2]) accepted(changed(countingLine(), 'value', { [key]: time }), `${key} ${time}`);
    rejected(changed(countingLine(), 'value', { [key]: -12.13 }), key);
  }
  rejected(changed(countingLine(), 'value', { durations_ms: [12, -1] }), 'one of a list');
  accepted(changed(countingLine(), 'value', { button_top: -20 }), 'a button above the screen');
});

test('detail is one word, or an Apple error domain and a number', () => {
  for (const detail of [null, 'no_answer', 'xct_issue:1', 'setDoesNotHandleUIInterruptions:', 'NSUnknownKeyException', 'x'.repeat(80),
    'com.apple.dt.xctest.automation-support.error:13', 'com.apple.dt.XCTest.XCTFuture:-1000']) {
    accepted(changed(countingLine(), 'detail', detail), `detail ${detail}`);
  }
  for (const detail of ['two words', 'x'.repeat(81), '', 'org.example.error:3', 'com.apple.error', 'com.apple.error:x', 'a.b', 'com.apple.error:1 more', 7]) {
    rejected(changed(countingLine(), 'detail', detail), `detail ${detail}`);
  }
});

test('validateLine rejects a device id, a UUID and an address anywhere', () => {
  const secrets = {
    udid: '00008150-' + '001A2B3C4D5E6F70',
    'old udid': 'a1b2c3d4e5'.repeat(4),
    uuid: '6F9619FF-8B86-D011-B42D-' + '00C04FC964FF',
    ipv4: '192.168.' + '1.20',
    'ipv4 with a port': '10.0.' + '0.7:18443',
    ipv6: 'fe80::1c2a:3bff:' + 'fe4d:5e6f',
    'a short ipv6': 'fe80::' + '1',
    'a hardware address': 'a4:83:e7:' + '12:34:56',
    'uuid with no dashes': '6F9619FF8B86D011B42D' + '00C04FC964FF',
    token: 'ab'.repeat(32),
  };
  for (const [name, secret] of Object.entries(secrets)) {
    for (const path of ['value.target', 'detail', 'part', 'cmd', 'evidence.model', 'evidence.os_build', 'evidence.runner_build']) {
      rejected(changed(countingLine(), path, secret), `${name} in ${path}`);
    }
    const reasons = validateLine(changed(countingLine(), 'value.target', secret)).join(' ');
    assert.ok(!reasons.includes(secret), `the reason repeats the ${name}`);
    // A letter beside it is no way past the rule. "id" and "device" end in hex digits.
    for (const text of [`id${secret}`, `device${secret}`, `${secret}a`, `${secret}.`, `.${secret}`, `host-${secret}.local`]) {
      const found = validateLine(changed(countingLine(), 'evidence.model', text)).filter((reason) => reason.startsWith('the line holds'));
      assert.equal(found.length, 1, `${name} written as ${text}`);
    }
  }
  assert.ok(validateLine(changed(countingLine(), 'detail', 'com.apple.192.168.' + '1.20:5')).length > 0, 'an address as an error domain');
  assert.ok(validateLine(changed(countingLine(), 'detail', 'ip-192-168-' + '1-20')).length > 0, 'an address as a host name');
});

test('null is accepted for the evidence of a mac or owner line, and for four fields of any line', () => {
  const mac = buildMacLine({ cmd: 'mac:details', source: 'mac', status: 'value' }, { lines: [] });
  accepted(mac, 'a mac line with nulls');
  accepted({ ...mac, source: 'owner', cmd: 'observe' }, 'an owner line with nulls');
  const free = ['model', 'debugger', 'minutes_since_restart', 'screen_recording_active'];
  for (const field of EVIDENCE_FIELDS) {
    const line = changed(countingLine(), `evidence.${field}`, null);
    if (free.includes(field)) accepted(line, `${field} may be null`);
    else rejected(line, `${field} null in an answer`);
  }
});

test('counts holds for a line that meets every condition, and for none that misses one', () => {
  const line = countingLine();
  assert.equal(counts(line), true);
  assert.equal(counts({ ...line, source: 'journal' }), true);
  const misses = {
    'evidence.environment': 'simulator',
    'evidence.launched_by': 'devicectl-launch',
    'evidence.install_method': 'xcodebuild',
    'evidence.cable': 'attached',
    'evidence.debugger': true,
    'evidence.start_method': 'xcodebuild',
    'evidence.build_variant': 'embedded',
  };
  for (const [path, value] of Object.entries(misses)) {
    const missed = changed(line, path, value);
    accepted(missed, path);
    assert.equal(counts(missed), false, path);
  }
  // One word of each list counts, and no other: an icon start of a build that Xcode installed is another start (D-19).
  for (const [field, list] of Object.entries(HARNESS_LISTS)) {
    const counted = list.filter((word) => counts(changed(line, `evidence.${field}`, word)));
    assert.deepEqual(counted, field === 'sitting' ? list : [COUNTING_LABELS[field]], field);
  }
  assert.equal(counts(changed(line, 'evidence.debugger', null)), false, 'a null counts');
  assert.equal(counts(changed(line, 'evidence.model', undefined)), false, 'a broken line counts');
});

test('counts reads the counted build variant', () => {
  for (const variant of ['embedded', 'resigned', 'resigned_free', 'link']) {
    assert.equal(counts(changed(countingLine(), 'evidence.build_variant', variant)), false, variant);
  }
  const embedded = changed(countingLine(), 'evidence.build_variant', 'embedded');
  assert.equal(counts(embedded, { countedVariant: 'embedded' }), true);
  assert.equal(counts(countingLine(), { countedVariant: 'embedded' }), false);
});

test('a mac or owner line never counts', () => {
  for (const source of ['mac', 'owner']) {
    const line = buildMacLine(
      { cmd: source === 'mac' ? 'mac:details' : 'observe', source, status: 'value' },
      { lines: [buildLine(hello(), { labels: COUNTING_LABELS })] },
    );
    accepted(line, source);
    assert.equal(counts(line), false, source);
  }
});

test('appendResult writes one line with the next seq and the time', () => {
  withFolder((folder) => {
    const file = join(folder, 'device', 'first-a.jsonl');
    const options = { deviceRoot: join(folder, 'device') };
    const before = Date.now();
    assert.equal(appendResult(file, countingLine(), options).seq, 1);
    assert.equal(appendResult(file, countingLine({ rseq: 5 }), options).seq, 2);
    const text = readFileSync(file, 'utf8');
    assert.ok(text.endsWith('\n'));
    assert.equal(text.split('\n').length, 3);
    const lines = readResults(file);
    assert.deepEqual(lines.map((line) => line.seq), [1, 2]);
    assert.ok(Date.parse(lines[0].at) >= before - 1000 && Date.parse(lines[0].at) <= Date.now() + 1000);
    for (const line of lines) accepted(line, 'a written line');
    assert.throws(() => appendResult(file, changed(countingLine(), 'evidence.model', undefined), options), /model/);
    assert.equal(readResults(file).length, 2, 'a rejected line was written');
  });
});

test('a line that was cut short costs nothing but itself', () => {
  withFolder((folder) => {
    const options = { deviceRoot: folder };
    const file = join(folder, 'first-a.jsonl');
    appendResult(file, countingLine(), options);
    // A full disk or a phone that restarts can stop a write anywhere.
    appendFileSync(file, '{"seq":2,"run":"0a1b');
    assert.equal(appendResult(file, countingLine({ rseq: 5 }), options).seq, 2);
    assert.equal(appendResult(file, countingLine({ rseq: 6 }), options).seq, 3);
    assert.deepEqual(readResults(file, { skipBroken: true }).map((line) => line.rseq), [4, 5, 6]);
    assert.throws(() => readResults(file), /first-a\.jsonl:2 is no JSON line/, 'the reader hides the broken line');

    const whole = join(folder, 'first-b.jsonl');
    appendResult(whole, countingLine(), options);
    writeFileSync(whole, readFileSync(whole, 'utf8').trimEnd());
    assert.equal(appendResult(whole, countingLine({ rseq: 5 }), options).seq, 2);
    assert.deepEqual(readResults(whole).map((line) => line.rseq), [4, 5], 'only the newline was missing');
  });
});

test('two processes that write to one file give every line a seq of its own', { skip: process.platform !== 'darwin' && 'the lock is a flag of macOS' }, async () => {
  const folder = mkdtempSync(join(tmpdir(), 'spike-results-'));
  try {
    const file = join(folder, 'first-a.jsonl');
    const script = `
      import { appendResult, buildLine } from ${JSON.stringify(new URL('../harness/results.mjs', import.meta.url).href)};
      import { COUNTING_LABELS, answer } from ${JSON.stringify(new URL('./lines.mjs', import.meta.url).href)};
      for (let rseq = 0; rseq < 100; rseq += 1) {
        appendResult(${JSON.stringify(file)}, buildLine(answer({ rseq }), { labels: COUNTING_LABELS }), { deviceRoot: ${JSON.stringify(folder)} });
      }`;
    const statuses = await Promise.all([1, 2].map(() => new Promise((resolve) => {
      spawn(process.execPath, ['--input-type=module', '-e', script], { stdio: 'inherit' }).on('close', resolve);
    })));
    assert.deepEqual(statuses, [0, 0]);
    assert.deepEqual(readResults(file).map((line) => line.seq), Array.from({ length: 200 }, (_, i) => i + 1));
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
});

test('appendResult keeps device lines and simulator lines apart', () => {
  withFolder((folder) => {
    const deviceRoot = join(folder, 'device');
    const simulator = buildLine(answer({ evidence: SIMULATOR_EVIDENCE }), { labels: SIMULATOR_LABELS });
    appendResult(join(folder, 'sim', 'smoke.jsonl'), simulator, { deviceRoot });
    assert.throws(() => appendResult(join(deviceRoot, 'smoke.jsonl'), simulator, { deviceRoot }), /simulator/);
    assert.throws(() => appendResult(join(folder, 'sim', 'first-a.jsonl'), countingLine(), { deviceRoot }), /device/);
    assert.throws(() => appendResult(join(folder, 'device-2', 'first-a.jsonl'), countingLine(), { deviceRoot }), /device/);

    // A link to the folder is the folder.
    mkdirSync(deviceRoot, { recursive: true });
    symlinkSync(deviceRoot, join(folder, 'elsewhere'));
    assert.throws(() => appendResult(join(folder, 'elsewhere', 'smoke.jsonl'), simulator, { deviceRoot }), /simulator/);

    // The default is spike/results/. Nothing may be written there by a test.
    assert.throws(() => appendResult(join(trackedResults, 'never.jsonl'), simulator), /simulator/);
    assert.throws(() => appendResult(join(folder, 'first-a.jsonl'), countingLine()), /device/);
    assert.equal(existsSync(join(trackedResults, 'never.jsonl')), false);
  });
});

test('readResults reads a file or a folder, and names the place of a broken line', () => {
  withFolder((folder) => {
    const options = { deviceRoot: folder };
    appendResult(join(folder, 'b.jsonl'), countingLine(), options);
    appendResult(join(folder, 'a.jsonl'), countingLine({ run: '11111111' }), options);
    writeFileSync(join(folder, 'notes.json'), '{}');
    assert.equal(readResults(folder).length, 2);
    assert.deepEqual(readResults(join(folder, 'none.jsonl')), []);
    writeFileSync(join(folder, 'c.jsonl'), '{"run":\n');
    assert.throws(() => readResults(folder), /c\.jsonl:1/);
  });
});

test('a line is known by run and rseq together, and the lines of a run stand by rseq', () => {
  const line = (run, rseq, source = 'socket') => ({ run, rseq, source });
  const lines = [line('aaaaaaaa', 0), line('aaaaaaaa', 3), line('bbbbbbbb', 0), line(null, null, 'mac'), line('bbbbbbbb', 3),
    line('aaaaaaaa', 2, 'journal'), line('aaaaaaaa', 3, 'journal')];
  assert.deepEqual(
    inOrder(lines).map(({ run, rseq, source }) => `${run?.[0] ?? '-'}${rseq ?? '-'}${source[0]}`),
    ['a0s', 'a2j', 'b0s', '--m', 'b3s', 'a3s'],
  );
});

test('median and percentile90 match fixed vectors', () => {
  assert.equal(median([3, 1, 2]), 2);
  assert.equal(median([4, 1, 3, 2]), 2.5);
  assert.equal(median([10, 9, 100]), 10);
  assert.equal(percentile90([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]), 9);
  assert.equal(percentile90([20, 19, 18, 17, 16, 15, 14, 13, 12, 11, 10, 9, 8, 7, 6, 5, 4, 3, 2, 1]), 18);
  assert.equal(percentile90([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]), 10);
  assert.equal(percentile90([5]), 5);
  assert.equal(median([]), null);
  assert.equal(percentile90([]), null);
});

test('COMMANDS holds the 56 names of the catalogue', () => {
  const value = ['value'];
  const notHere = ['not_possible_on_simulator'];
  const partly = [...value, ...notHere];
  const perhaps = ['value', 'no_call_found'];
  // The row of each command and what the simulator must answer, as the catalogue of SKELETON.md has them.
  const catalogue = [
    ['meta', value, 'evidence set_apps open_fixture fixture_state show_status fail_on_purpose sleep stop'],
    ['S1', value, 'start_report background_survival'],
    ['S1', partly, 'pairing_route'],
    ['S2', value, 'alive_sample storage_sample call_closed_app long_run'],
    ['S3', perhaps, 'session_probe session_cycle'],
    ['S3', notHere, 'invalidation_watch'],
    ['S4', value, 'read_tree read_series'],
    ['S5', value, 'web_content'],
    ['S6', value, 'stable_key'],
    ['S7', value, 'act_series multi_point_path'],
    ['S7', partly, 'press_key'],
    ['S8', value, 'type_cell type_run'],
    ['S9', value, 'screenshot_cost'],
    ['S10', notHere, 'lock_probe lock_now read_while_locked wake'],
    ['S11', value, 'notify_authorize notify_post notify_wait notify_own_tree notify_stale'],
    ['S11', partly, 'notify_timed'],
    ['S12', notHere, 'share_probe share_file share_key'],
    ['S12', value, 'loopback_test'],
    ['S13', value, 'wire_report ping_hold wrong_pin_check'],
    ['S13', notHere, 'local_network_alert'],
    ['S14', notHere, 'battery_sample'],
    ['S14', value, 'loop_ten_minutes'],
    ['S16', perhaps, 'front_app switch_series launch_app app_list_probe probe_cost'],
    ['S17', value, 'surface_read surface_touch interruption_auto_press'],
  ].flatMap(([row, sim, names]) => names.split(' ').map((name) => [name, { row, sim }]));
  assert.equal(catalogue.length, 56);
  const held = Object.entries(COMMANDS).map(([name, { row, sim }]) => [name, { row, sim }]);
  assert.deepEqual(Object.fromEntries(held), Object.fromEntries(catalogue));
  assert.ok(!('hello' in COMMANDS) && !('probe_all' in COMMANDS));
  for (const [name, command] of Object.entries(COMMANDS)) {
    assert.ok(command.part === null || typeof command.part === 'string', `${name}: part`);
    assert.ok(command.sim.every((status) => STATUSES.includes(status)), `${name}: sim`);
  }
  const rehearsalOnly = Object.keys(COMMANDS).filter((name) => COMMANDS[name].rehearsal_only);
  assert.deepEqual(rehearsalOnly.sort(), ['fail_on_purpose', 'fixture_state', 'ping_hold', 'read_tree', 'type_cell']);
});

test('ROWS holds S1 to S17, and P_CHECKS holds P0 to P18 as DEVICE-GAP.md lists them', () => {
  assert.deepEqual(ROWS.map((row) => row.id), Array.from({ length: 17 }, (_, i) => `S${i + 1}`));
  assert.deepEqual(ROWS.map((row) => row.requirement), Array.from({ length: 17 }, (_, i) => `DT-S${String(i + 1).padStart(2, '0')}`));
  for (const row of ROWS) {
    const names = row.parts.map(({ part }) => part);
    assert.equal(new Set(names).size, names.length, `${row.id} names a part twice`);
    for (const { by } of row.parts) assert.ok(['runner', 'owner', 'mac', 'conditional'].includes(by), `${row.id}: ${by}`);
  }
  assert.deepEqual(P_CHECKS.map((check) => check.id), Array.from({ length: 19 }, (_, i) => `P${i}`));
  const gap = readFileSync(new URL('../../DEVICE-GAP.md', import.meta.url), 'utf8');
  for (const { id, requirement, check } of P_CHECKS) assert.ok(gap.includes(`| ${id} | ${requirement} | ${check} |`), id);
});

test('a line about sharing says what matched and which error came, and nothing of what was shared', () => {
  const line = (cmd, value, detail = null) => buildLine(answer({ cmd, value, detail }), { labels: COUNTING_LABELS, row: 'S12', part: 'file' });
  for (const good of [
    line('share_file', { direction: 'runner_to_app', matched: true }),
    line('share_key', { direction: 'app_to_runner', matched: false }, 'app:keychain:-34018'),
    line('share_probe', { container_there: false, default_add_status: 0, shared_add_status: -34018 }),
    line('share_probe', { container_there: false, default_add_status: -34018, shared_add_status: null }),
    line('loopback_test', { reached: true, runner_in_background: true, ms: 412.6 }),
  ]) assert.deepEqual(validateLine(good), []);
  for (const bad of [{ token: 'ab12' }, { checksum: 'ab12' }, { port: 50123 }, { group: 'group.example' }, { direction: 'both' }, { matched: 'yes' }]) {
    assert.notEqual(validateLine(line('share_file', bad)).length, 0, JSON.stringify(bad));
  }
});
