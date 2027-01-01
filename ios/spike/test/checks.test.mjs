import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { checkLines, checkLongRun, checkSamples, checkTyping, checkWhole, shortfallOf } from '../harness/checks.mjs';
import { buildLine } from '../harness/results.mjs';
import { COMMANDS, CONDITIONS, FIELDS, GESTURES, KEYS, METHODS, ROWS, SURFACES } from '../harness/rows.mjs';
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
});

test('a gesture that lands fewer than 18 times of 20 fails M7, on every target and by every route', () => {
  for (const [gesture, { targets, routes }] of Object.entries(GESTURES)) {
    for (const target of targets) {
      for (const route of routes) {
        for (const landed of [20, 18]) assert.equal(shortfallOf(series({ gesture, target, route, landed })), null, `${gesture} ${target} ${route} ${landed}`);
        for (const landed of [17, 0]) assert.match(shortfallOf(series({ gesture, target, route, landed })), /18 of 20/, `${gesture} ${target} ${route} ${landed}`);
      }
    }
    assert.match(shortfallOf(series({ gesture, times: 1, landed: 0 })), /18 of 20/, 'a single one that missed');
    assert.equal(shortfallOf(series({ gesture, times: 1, landed: 1 })), null);
  }
});

test('a key whose effect the simulator showed every time fails M7 when it does not land, and the other five have no minimum', () => {
  const press = (key, landed, status = 'value') => ({ cmd: 'press_key', status, value: { key, landed } });
  const others = ['volume_up', 'volume_down', 'lock', 'action', 'camera'];
  for (const key of KEYS.filter((name) => !others.includes(name))) {
    assert.equal(shortfallOf(press(key, 1)), null, key);
    for (const landed of [0, undefined]) assert.match(shortfallOf(press(key, landed)), /a key that landed/, key);
  }
  for (const key of others) assert.equal(shortfallOf(press(key, 0)), null, key);
});

test('a path that comes through fewer than five zones fails M7, and so does one whose call is not there', () => {
  const path = (zonesVisited, status = 'value') => ({ cmd: 'multi_point_path', status, value: { points: 5, zonesVisited } });
  assert.equal(shortfallOf(path(5)), null);
  for (const zones of [4, 0, 6, undefined]) assert.match(shortfallOf(path(zones)), /five zones/, `${zones}`);
  assert.match(shortfallOf(path(undefined, 'probe_missing')), /by a call that is there.*: probe_missing/);
});

test('a private call that this runtime has fails M7 when the runner does not find it, and any other call may be missing', () => {
  for (const status of ['probe_missing', 'probe_raised']) {
    for (const gesture of ['tap_point', 'long_press']) {
      assert.match(shortfallOf({ ...series({ gesture, route: 'private', landed: undefined }), status, detail: 'initForTouchAtPoint:offset:' }), /: probe_\w+ initForTouchAtPoint:offset: /);
    }
    assert.match(shortfallOf({ cmd: 'type_cell', status, value: { field: 'web', script: 'emoji', method: 'private_text' } }), /by a call that is there/);
    assert.equal(shortfallOf({ cmd: 'launch_app', status, value: { app: 'settings', route: 'private' } }), null);
  }
});

const note = (cmd, value, status = 'value') => ({ cmd, status, value });

test('a notification that was pressed and answered by nothing, or by another action, fails M7', () => {
  const answered = { on_main_thread: true, arrived_during_xcuitest_call: true };
  for (const [press, action] of [['allow', 'ALLOW'], ['decline', 'DECLINE']]) {
    for (const [cmd, more] of [['notify_wait', {}], ['notify_timed', { condition: 'in_hand' }]]) {
      assert.equal(shortfallOf(note(cmd, { ...more, press, action, ...answered })), null, `${cmd} ${press}`);
      for (const other of ['ALLOW', 'DECLINE', 'opened', 'dismissed', 'none'].filter((word) => word !== action)) {
        assert.match(shortfallOf(note(cmd, { ...more, press, action: other, ...answered })), /the action that was pressed/, `${cmd} ${press} ${other}`);
      }
      assert.match(shortfallOf(note(cmd, { ...more, press, action, on_main_thread: null })), /the action that was pressed/, 'no thread');
    }
  }
  assert.match(shortfallOf(note('notify_stale', { action: 'none' })), /from Notification Center/);
  assert.equal(shortfallOf(note('notify_stale', { action: 'ALLOW', ...answered })), null);
  assert.match(shortfallOf(note('notify_authorize', { authorization: 'denied' })), /authorized/);
  assert.match(shortfallOf(note('notify_own_tree', { node_count: 0 })), /in the tree/);
});

test('a surface that the simulator shows and lets be touched every time fails M7 when it did not, and so does one left open', () => {
  const surfaces = ['permission_alert', 'notification_banner', 'notification_center', 'share_sheet', 'control_center', 'keyboard'];
  for (const surface of surfaces) {
    const seen = { surface, present: true, node_count: 41, button_count: 4, owned_by: 'springboard', closed: true };
    assert.equal(shortfallOf(note('surface_read', seen)), null, surface);
    assert.match(shortfallOf(note('surface_read', { ...seen, closed: false })), /closed behind it/, surface);
    assert.match(shortfallOf(note('surface_read', { ...seen, present: false, node_count: 0 })), /in the tree/, surface);
    assert.match(shortfallOf(note('surface_touch', { surface, changed: surface !== 'control_center', closed: false })), /closed behind it/, surface);
    // The simulator's Control Center has no flashlight.
    assert.equal(shortfallOf(note('surface_touch', { surface, changed: surface !== 'control_center', closed: true })), null, surface);
    if (surface !== 'control_center') assert.match(shortfallOf(note('surface_touch', { surface, changed: false, closed: true })), /by the touch/, surface);
  }
  const pressed = { signin_pressed: 'continue', calendar_pressed: 'deny', alert_dismissed_unasked: true, closed: true };
  assert.equal(shortfallOf(note('interruption_auto_press', pressed)), null);
  for (const [key, others] of [['signin_pressed', ['none', 'cancel']], ['calendar_pressed', ['none', 'allow']], ['alert_dismissed_unasked', [false]]]) {
    for (const other of [...others, undefined]) assert.match(shortfallOf(note('interruption_auto_press', { ...pressed, [key]: other })), /a handler that is on/, `${key} ${other}`);
  }
  assert.match(shortfallOf(note('interruption_auto_press', { ...pressed, closed: false })), /closed behind it/);
});

test('M7 fails when the button of the tap screen lies where the banner of a message takes the presses', () => {
  assert.equal(shortfallOf(note('fixture_state', { tap_count: 1, button_top: 241 })), null);
  for (const top of [139, 0, null, undefined]) assert.match(shortfallOf(note('fixture_state', { tap_count: 1, button_top: top })), /below the top 140 points/, `${top}`);
});

test('a call of the session that this runtime has fails M7 when the runner does not find it, and so do cycles that lose the session', () => {
  const probed = { shared_session: 'returned', invalidation_handler: 'returned', background_assertion: 'returned', automation_mode: 'returned', device_automation_mode: 'returned' };
  assert.equal(shortfallOf(note('session_probe', probed)), null);
  for (const name of Object.keys(probed)) {
    for (const word of ['missing', 'raised', 'nothing', undefined]) assert.match(shortfallOf(note('session_probe', { ...probed, [name]: word })), /all five calls/, `${name} ${word}`);
  }
  assert.match(shortfallOf({ ...note('session_probe', { shared_session: 'missing' }), status: 'no_call_found' }), /all five calls/);
  const cycled = (value) => note('session_cycle', { times: 10, ...value });
  assert.equal(shortfallOf(cycled({ survived: 10, reads_after: 10 })), null);
  for (const value of [{ survived: 9, reads_after: 9 }, { survived: 10, reads_after: 9 }, {}]) assert.match(shortfallOf(cycled(value)), /after every cycle/, JSON.stringify(value));
  const none = (detail) => ({ ...cycled({}), status: 'no_call_found', detail });
  assert.equal(shortfallOf(none('raised:NSInternalInconsistencyException')), null);
  assert.match(shortfallOf(none(null)), /tried/, 'an answer without a try');
});

test('the rehearsal asks for the permission to notify before it reads the surfaces of a notification', () => {
  const steps = scriptOf('rehearsal');
  const first = steps.findIndex(({ cmd }) => cmd === 'surface_read');
  assert.ok(steps.findIndex(({ cmd }) => cmd === 'notify_authorize') < first);
});

test('each command answers M7 with what the simulator can say, and with nothing else', () => {
  const lineOf = (cmd, status, value = {}) => [hello({ evidence: SIMULATOR_EVIDENCE }), answer({ cmd, status, value, evidence: SIMULATOR_EVIDENCE })]
    .map((message, index) => ({ seq: index + 1, at: '2026-12-30T10:00:00.000Z', ...buildLine(message, { labels: SIMULATOR_LABELS }) }));
  const check = (...args) => () => {
    const lines = lineOf(...args);
    checkLines(lines, lines, { start_method: 'xcodebuild', config_source: 'environment' });
  };
  assert.doesNotThrow(check('evidence', 'value'));
  assert.throws(check('evidence', 'not_possible_on_simulator'), /evidence.* is not_possible_on_simulator/);
  assert.doesNotThrow(check('app_list_probe', 'no_call_found'));
  assert.doesNotThrow(check('launch_app', 'probe_missing'), 'a private call may be missing');
  assert.doesNotThrow(check('lock_probe', 'not_possible_on_simulator'));
  for (const status of ['value', 'probe_missing']) assert.throws(check('lock_probe', status), /lock_probe/, status);
  assert.doesNotThrow(check('press_key', 'no_call_found', { key: 'camera' }), 'this model has no such button');
  assert.throws(check('press_key', 'no_call_found', { key: 'home' }), /press_key.* is no_call_found/);
  for (const condition of ['locked', 'face_down']) {
    assert.doesNotThrow(check('notify_timed', 'not_possible_on_simulator', { condition }));
    assert.throws(check('notify_timed', 'value', { condition }), /cannot be made here/, condition);
  }
  assert.throws(check('notify_timed', 'not_possible_on_simulator', { condition: 'in_hand' }), /the action that was pressed/);
});

const NIGHT = { hours: 0.02, ping_s: 5, sample_s: 15 };
const PINGS = { sent: 14, answered: 14, max_gap_ms: 5_200, reconnects: 0 };

test('a runner that only says it is alive fails M7 when its own numbers say something else', () => {
  const good = {
    alive_sample: { wall_ms: 1, uptime_s: 1, footprint_bytes: 1, thermal_state: 'nominal' },
    background_survival: { seconds: 20, samples: 4, max_gap_ms: 5_100, alive_at_end: true, background_for_s: 21 },
    storage_sample: { free_bytes: 1, free_important_bytes: 1, free_opportunistic_bytes: 1, free_statfs_bytes: 1, tmp_bytes: 0, library_bytes: 1, caches_bytes: 0, documents_bytes: 1 },
    call_closed_app: { snapshot_error: 'kXCUIErrorDomain:10004', issues: 1, runner_alive: true },
    ping_hold: { interval_s: 5, duration_s: 30, ...PINGS },
    long_run: { ...NIGHT, ...PINGS, samples: 6, ended_by: 'schedule' },
    loop_ten_minutes: { seconds: 20, rounds: 5, landed: 5, max_thermal_state: 'nominal' },
  };
  const bad = {
    alive_sample: [{ footprint_bytes: 0 }, { thermal_state: undefined }],
    background_survival: [{ alive_at_end: false }, { samples: 1 }, { max_gap_ms: 15_000 }, { max_gap_ms: undefined }, { background_for_s: null }],
    storage_sample: [{ free_statfs_bytes: 0 }, { documents_bytes: 0 }],
    call_closed_app: [{ snapshot_error: 'none' }, { issues: 0 }, { runner_alive: undefined }],
    ping_hold: [{ answered: 13 }, { sent: 0, answered: 0 }],
    long_run: [{ ended_by: 'stop' }, { sent: 0, answered: 0 }, { answered: 2 }],
    loop_ten_minutes: [{ rounds: 0, landed: 0 }, { landed: 4 }],
  };
  for (const [cmd, value] of Object.entries(good)) {
    assert.equal(shortfallOf({ cmd, status: 'value', value }), null, cmd);
    for (const change of bad[cmd]) assert.match(shortfallOf({ cmd, status: 'value', value: { ...value, ...change } }) ?? 'passed', /has not/, `${cmd} ${JSON.stringify(change)}`);
  }
});

/** What the long run of the rehearsal leaves behind. */
const wholeNight = () => [
  ...['storage_sample', 'alive_sample', 'battery_sample', 'alive_sample', 'battery_sample', 'alive_sample', 'battery_sample', 'storage_sample'].map((cmd) => ({
    id: 9, cmd, status: cmd === 'battery_sample' ? 'not_possible_on_simulator' : 'value', value: { ...NIGHT, ...(cmd === 'alive_sample' ? PINGS : {}) },
  })),
  { id: 9, cmd: 'long_run', status: 'value', value: { ...NIGHT, ...PINGS, samples: 3, ended_by: 'schedule' } },
];

test('M7 holds a long run to its samples, each with the pings so far, and to its closing line', () => {
  assert.doesNotThrow(() => checkLongRun(wholeNight()));
  const without = (drop) => wholeNight().filter((line, index) => !drop(line, index));
  assert.throws(() => checkLongRun(without(({ cmd }) => cmd === 'long_run')), /no long_run came to its end/);
  assert.throws(() => checkLongRun(without((_, index) => index === 7)), /1 storage_sample/);
  assert.throws(() => checkLongRun(without((_, index) => index === 1)), /2 alive_sample/);
  assert.throws(() => checkLongRun(without((_, index) => index === 2)), /2 battery_sample/);
  for (const name of Object.keys(PINGS)) {
    const lines = wholeNight();
    delete lines[3].value[name];
    assert.throws(() => checkLongRun(lines), new RegExp(name), name);
  }
});

test('M7 holds background_survival and the loop to the samples that they send on their way', () => {
  const line = (id, cmd, value = {}) => ({ id, cmd, status: cmd === 'battery_sample' ? 'not_possible_on_simulator' : 'value', value });
  const cost = [line(5, 'battery_sample'), line(5, 'storage_sample')];
  // The lines of other commands have other ids, and stand for none of these.
  const others = [line(3, 'alive_sample'), line(3, 'battery_sample'), line(3, 'storage_sample')];
  const whole = [
    ...others, ...[1, 2, 3, 4].map(() => line(4, 'alive_sample', { seconds: 20 })), line(4, 'background_survival', { seconds: 20, samples: 4 }),
    ...cost, ...cost, line(5, 'loop_ten_minutes', { seconds: 20 }),
  ];
  const without = (drop) => whole.filter((one, index) => !drop(one, index));
  assert.doesNotThrow(() => checkSamples(whole));
  assert.throws(() => checkSamples(without((_, index) => index === 3)), /took 4 samples, and sent 3/);
  assert.throws(() => checkSamples(without(({ id, cmd }) => id === 4 && cmd === 'alive_sample')), /took 4 samples, and sent 0/);
  assert.throws(() => checkSamples([...whole, line(4, 'alive_sample')]), /took 4 samples, and sent 5/);
  for (const cmd of ['battery_sample', 'storage_sample']) {
    assert.throws(() => checkSamples(without((one) => one.id === 5 && one.cmd === cmd)), new RegExp(`sent 0 ${cmd}`), cmd);
    assert.throws(() => checkSamples(without((one, index) => index === whole.length - (cmd === 'battery_sample' ? 3 : 2))), new RegExp(`sent 1 ${cmd}`), cmd);
  }
  for (const cmd of ['background_survival', 'loop_ten_minutes']) assert.throws(() => checkSamples(without((one) => one.cmd === cmd)), /came to its end/, cmd);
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
  const ofRunner = (id) => ROWS.find((row) => row.id === id).parts.filter(({ by }) => by === 'runner').map(({ part }) => part);
  const wanted = ['S1', 'S3', 'S5', 'S6', 'S7', 'S9', 'S10', 'S11', 'S13', 'S14', 'S16', 'S17'].flatMap((id) => ofRunner(id).map((part) => `${id} ${part}`));
  // The other three parts of S2 are what the owner does with the phone.
  wanted.push(...['cable', 'long_run', 'storage', 'closed_app'].map((part) => `S2 ${part}`));
  for (const place of [...wanted, 'S4 eager', 'S4 settings', 'S8 early']) assert.ok(reached.has(place), `no step for ${place}`);
});

test('a command that fills one part only names it, because a late answer has no step to tell its part', () => {
  // Each of these fills several parts, in the rehearsal or in the sittings.
  const ofSeveral = ['alive_sample', 'read_tree', 'read_series', 'web_content', 'act_series', 'press_key', 'type_cell', 'type_run', 'notify_timed', 'surface_read', 'surface_touch'];
  const steps = scriptOf('rehearsal').filter(({ cmd, part }) => cmd && part);
  for (const { cmd, part } of steps) assert.equal(COMMANDS[cmd].part, ofSeveral.includes(cmd) ? null : part, cmd);
  for (const cmd of ofSeveral) assert.ok(steps.some((step) => step.cmd === cmd), cmd);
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

test('the rehearsal reads and touches each of the six surfaces', () => {
  const steps = scriptOf('rehearsal');
  for (const cmd of ['surface_read', 'surface_touch']) {
    const asked = steps.filter((step) => step.cmd === cmd);
    assert.deepEqual(asked.map(({ args }) => args.surface), SURFACES, cmd);
    for (const { args, part } of asked) assert.equal(part, args.surface, cmd);
  }
});

test('the rehearsal answers a notification with each of the two actions, and makes a round for each condition', () => {
  const steps = scriptOf('rehearsal');
  const waits = steps.filter(({ cmd }) => cmd === 'notify_wait');
  // With one number for both, a runner that gives the answer to the first round for the second ends the rehearsal.
  assert.deepEqual(waits.map(({ args }) => [args.id, args.press]), [[1, 'allow'], [1, 'decline']]);
  const rounds = steps.filter(({ cmd }) => cmd === 'notify_timed');
  assert.deepEqual(rounds.map(({ args }) => args.condition), CONDITIONS);
  for (const { args, part, timeout_s: seconds } of rounds) {
    assert.equal(part, args.condition);
    assert.equal(seconds, 400, 'a minute until it comes and five for the answer');
    // The simulator can be in two of the four places, and nobody is there to answer.
    assert.equal(['allow', 'decline'].includes(args.press), ['in_hand', 'other_app'].includes(args.condition), args.condition);
  }
});

test('the rehearsal types every cell of S8 in one run, by all methods and with a marker', () => {
  const runs = scriptOf('rehearsal').filter(({ cmd }) => cmd === 'type_run');
  assert.equal(runs.length, 1);
  const [{ args: { methods = METHODS, marker }, timeout_s: seconds }] = runs;
  assert.deepEqual(methods, METHODS);
  assert.match(marker, /^[0-9a-f]{8}$/);
  // A minute in which somebody may answer a prompt, and the slowest cell.
  assert.equal(seconds, 120);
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

test('M7 fails when one of the four methods cannot type plain ASCII into one of the four fields', () => {
  for (const method of METHODS) {
    for (const field of FIELDS) {
      assert.equal(shortfallOf(typed(field, 'ascii', method)), null, `${field} ${method}`);
      assert.match(shortfallOf(typed(field, 'ascii', method, { exact: false })), /the exact text/, `${field} ${method}`);
    }
  }
  assert.equal(shortfallOf(typed('secure', 'emoji', 'xctest_text', { exact: false })), null, 'iOS drops it, and that is an answer');
});

test('M7 fails when a paste does not deliver every script into every field', () => {
  for (const script of Object.keys(SCRIPTS)) {
    for (const field of FIELDS) {
      assert.equal(shortfallOf(typed(field, script, 'paste')), null, `${field} ${script}`);
      assert.match(shortfallOf(typed(field, script, 'paste', { exact: false })), /the exact text/, `${field} ${script}`);
    }
  }
  assert.equal(shortfallOf(typed('plain', 'emoji', 'key_taps', { exact: false })), null, 'the English keyboard has no such key');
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

test('what reaches the runner over 127.0.0.1 is a minimum of the rehearsal, and what only a signed pair can share is not', () => {
  const line = (cmd, value, status = 'value') => ({ cmd, status, value });
  const reached = { reached: true, runner_in_background: true, ms: 412 };
  assert.equal(shortfallOf(line('loopback_test', reached)), null);
  for (const less of [{ reached: false }, { runner_in_background: false }, { ms: null }]) assert.match(shortfallOf(line('loopback_test', { ...reached, ...less })), /a bug check and not evidence/);
  assert.equal(shortfallOf(line('pairing_route', { route: 'loopback', matched: true })), null);
  assert.match(shortfallOf(line('pairing_route', { route: 'loopback', matched: false })), /a bug check/);
  assert.match(shortfallOf(line('pairing_route', { route: 'loopback' }, 'not_possible_on_simulator')), /a bug check/);
  assert.equal(shortfallOf(line('pairing_route', { route: 'shared' }, 'not_possible_on_simulator')), null);
  assert.match(shortfallOf(line('pairing_route', { route: 'shared', matched: true })), /a bug check/, 'the simulator cannot know that');
});
