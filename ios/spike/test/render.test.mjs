import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { appendFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { contentKey } from '../harness/key.mjs';
import { render } from '../harness/render.mjs';
import { appendResult, buildLine, buildMacLine, median, percentile90 } from '../harness/results.mjs';
import { APP_KEYS, FIELDS, GESTURES, KEYS, METHODS, ROWS, S7_BAR } from '../harness/rows.mjs';
import { SCRIPTS, checksum, markerText } from '../harness/typing.mjs';
import { COUNTING_LABELS, RUNNER_EVIDENCE, SIMULATOR_EVIDENCE, SIMULATOR_LABELS, answer, hello } from './lines.mjs';

const renderFile = fileURLToPath(new URL('../harness/render.mjs', import.meta.url));
/** The number of the next line. Two lines of one run with one number are one line. */
let lastRseq = 100;
const nextRseq = () => (lastRseq += 1);
const counting = buildLine(answer(), { labels: COUNTING_LABELS });
const labelled = (labels) => buildLine(answer(), { labels: { ...COUNTING_LABELS, ...labels } });

/** The cells of the main table, by row id. */
function table(text) {
  const rows = {};
  for (const line of text.split('\n')) {
    const cells = line.split(' | ').map((cell) => cell.replace(/^\| ?| ?\|$/g, '').trim());
    if (cells.length !== 6 || !/^S\d+$/.test(cells[0])) continue;
    const [id, question, given, evidence, otherWay, notes] = cells;
    rows[id] = { question, answer: given, evidence, otherWay, notes };
  }
  return rows;
}

function withFolder(body) {
  const folder = mkdtempSync(join(tmpdir(), 'spike-render-'));
  try {
    return body(folder);
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}

test('from no lines the table has seventeen rows, all Not checked', () => {
  const rows = table(render([]));
  assert.deepEqual(Object.keys(rows), Array.from({ length: 17 }, (_, i) => `S${i + 1}`));
  for (const [id, row] of Object.entries(rows)) {
    assert.equal(row.answer, 'Not checked', id);
    assert.equal(row.evidence, '', id);
    assert.equal(row.otherWay, '', id);
    assert.ok(row.question.length > 20, id);
  }
});

test('a simulator line fills nothing and says so', () => {
  const line = buildLine(answer({ evidence: SIMULATOR_EVIDENCE }), { labels: SIMULATOR_LABELS });
  const row = table(render([line])).S7;
  assert.equal(row.answer, 'Not checked');
  assert.equal(row.evidence, '');
  assert.match(row.otherWay, /simulator, not evidence/);
});

test('a counting device line fills the row and shows how it was taken', () => {
  const row = table(render([counting])).S7;
  assert.match(row.answer, /landed 20/);
  for (const part of ['iPhone18,1', '24C64', 'build 7', 'icon', 'detached', 'no debugger', '12 min']) {
    assert.ok(row.evidence.includes(part), `no "${part}" in: ${row.evidence}`);
  }
  assert.equal(row.otherWay, '');
  assert.equal(table(render([counting])).S8.answer, 'Not checked');
});

test('a device line that does not count is shown apart, with its labels', () => {
  const row = table(render([labelled({ launched_by: 'devicectl-launch' })])).S7;
  assert.equal(row.answer, 'Not checked');
  assert.match(row.otherWay, /devicectl-launch/);
  assert.match(row.otherWay, /landed 20/);
});

test('a debugger that iOS does not tell about is shown as not told', () => {
  const shown = (debug) => table(render([buildLine(answer({ evidence: { ...RUNNER_EVIDENCE, debugger: debug } }), { labels: { ...COUNTING_LABELS, cable: 'attached' } })])).S7.otherWay;
  assert.match(shown(null), /debugger not told/);
  assert.doesNotMatch(shown(null), /no debugger|debugger attached/);
  assert.match(shown(false), /no debugger/);
  assert.match(shown(true), /debugger attached/);
});

test('a line of another build variant fills the row only when that variant is the counted one', () => {
  const line = labelled({ build_variant: 'embedded' });
  const other = table(render([line])).S7;
  assert.equal(other.answer, 'Not checked');
  assert.match(other.otherWay, /embedded/);
  const counted = table(render([line], { countedVariant: 'embedded' })).S7;
  assert.match(counted.answer, /landed 20/);
  assert.equal(counted.otherWay, '');
});

test('an answer of error or refused is no answer to the question', () => {
  for (const status of ['error', 'refused']) {
    const line = buildLine(answer({ status, value: {}, detail: 'other_alert_open' }), { labels: COUNTING_LABELS });
    const row = table(render([line])).S7;
    assert.equal(row.answer, 'Not checked', status);
    assert.match(row.otherWay, new RegExp(`${status}, other_alert_open`), status);
  }
  const none = buildLine(answer({ cmd: 'session_probe', status: 'no_call_found', value: {} }), { labels: COUNTING_LABELS });
  assert.match(table(render([none])).S3.answer, /no call found/, 'no call found is an answer (D-52)');
});

test('what the Mac read and what the owner saw is named as such and fills no row', () => {
  const lines = [buildLine(hello(), { labels: COUNTING_LABELS })];
  lines[0].row = 'meta';
  const mac = buildMacLine({ cmd: 'mac:ddi', source: 'mac', status: 'value', row: 'S1', part: 'image_mount' }, { lines });
  const owner = buildMacLine({ cmd: 'observe', source: 'owner', status: 'value', row: 'S1', part: 'start' }, { lines });
  const row = table(render([mac, owner])).S1;
  assert.equal(row.answer, 'Not checked');
  assert.match(row.otherWay, /read on the Mac/);
  assert.match(row.otherWay, /the owner saw/);
});

test('a Mac step that failed, or was taken beside a simulator, answers no part', () => {
  const hellos = { device: [], simulator: [buildLine(hello({ evidence: SIMULATOR_EVIDENCE }), { labels: SIMULATOR_LABELS })] };
  const mount = (status, detail, lines) => buildMacLine({ cmd: 'mac:ddi', source: 'mac', status, detail, row: 'S1', part: 'image_mount' }, { lines });
  const part = (...lines) => render(lines).split('\n').find((line) => line.startsWith('- image_mount: '));
  const good = mount('value', null, hellos.device);
  const failed = mount('error', 'timed_out', hellos.device);
  const simulated = mount('value', null, hellos.simulator);
  assert.equal(part(failed), '- image_mount: Not checked');
  assert.equal(part(simulated), '- image_mount: Not checked');
  assert.equal(part(good), '- image_mount: read on the Mac, answered');
  assert.equal(part(good, failed, simulated), part(good), 'a later failure hides the answer');
  assert.match(table(render([failed])).S1.otherWay, /read on the Mac: image_mount: error, timed_out/);
  const { otherWay } = table(render([simulated])).S1;
  assert.match(otherWay, /simulator, not evidence/);
  assert.doesNotMatch(otherWay, /read on the Mac/);
});

test('a row with a part that nobody took names that part as Not checked', () => {
  const { answer: given } = table(render([lifeLine('alive_sample', 'cable', 100)])).S2;
  assert.match(given, /^cable: /);
  assert.match(given, /Not checked: app_switch, lock, low_power/);
});

const READING = { wall_ms: 1_767_225_600_000, uptime_s: 900, footprint_bytes: 48_234_496, thermal_state: 'nominal', charging: false, protected_data: 'unlocked' };
/** One line for S2 as the runner answers it, `age` seconds after its start. */
function lifeLine(cmd, part, age, value = READING, { labels, row = 'S2', evidence, source, ...more } = {}) {
  const line = buildLine(answer({ cmd, value, rseq: nextRseq(), ...more, evidence: { ...RUNNER_EVIDENCE, process_age_s: age, ...evidence } }), { labels: { ...COUNTING_LABELS, ...labels }, row, part, source });
  return { seq: 1, at: '2027-01-02T03:04:05.006Z', ...line };
}
/** A command that nobody answered, as the Mac writes it down. */
const unheard = (part, id, { run = '0a1b2c3d', detail = 'no_answer', cmd = 'alive_sample' } = {}) => (
  buildMacLine({ cmd, id, run, row: 'S2', part, source: 'mac', status: 'error', detail }, { lines: [buildLine(hello(), { labels: COUNTING_LABELS })] }));
/** What stands below the table for a row, line by line, and for one part of it. */
const detailLines = (text, row) => detailsOf(text, row).split('\n').filter((line) => line.startsWith('- '));
const detailOf = (lines, row, part) => detailLines(render(lines), row).find((line) => line.startsWith(`- ${part}: `))?.slice(part.length + 4);

const LONG = { hours: 8.25, ping_s: 25, sample_s: 300 };
const PINGS = { sent: 1188, answered: 1184, max_gap_ms: 61_000.2, reconnects: 2, connected: true, max_late_ms: 812, session_open: true };
/** A line of a long run. */
const ofNight = (cmd, age, value = {}, more) => lifeLine(cmd, 'long_run', age, { ...LONG, ...value }, { id: 50, ...more });
const nightSample = (age, value = {}, more) => ofNight('alive_sample', age, { ...READING, ...PINGS, ...value }, more);
const battery = (level, more = {}) => ({ battery_level: level, battery_state: 'unplugged', thermal_state: 'nominal', ...more });

test('S2 shows for each of the four parts how many samples were answered, and the longest gap between two of them', () => {
  const lines = [
    ...[100, 105, 131.5, 136].map((age, index) => lifeLine('alive_sample', 'cable', age, READING, { id: 20 + index })),
    unheard('cable', 24),
    ...[200, 205].map((age, index) => lifeLine('alive_sample', 'lock', age, READING, { id: 30 + index })),
  ];
  const { answer: given } = table(render(lines)).S2;
  assert.match(given, /^cable: 4 of 5 samples answered, longest gap 26\.5 s; lock: 2 of 2 samples answered, longest gap 5 s; Not checked: app_switch, low_power, long_run, storage, closed_app$/);
  assert.match(detailOf(lines, 'S2', 'cable'), /^4 of 5 samples answered, longest gap 26\.5 s \(iPhone18,1, .*cable detached/);
  assert.equal(detailOf(lines, 'S2', 'app_switch'), 'Not checked');
  // An answer that came after the Mac had given up is an answer, and one sample.
  const late = [...lines, lifeLine('alive_sample', 'cable', 190, READING, { id: 24 })];
  assert.match(table(render(late)).S2.answer, /^cable: 5 of 5 samples answered, longest gap 54 s;/);
});

test('samples that nobody answered are counted and never hidden, also when no single one was answered', () => {
  const start = buildLine(hello(), { labels: COUNTING_LABELS });
  const silent = [start, unheard('lock', 40), unheard('lock', 41), unheard('lock', 42, { run: null, detail: 'not_sent' })];
  const row = table(render(silent)).S2;
  assert.match(row.answer, /^lock: 0 of 2 samples answered, and 1 more not sent, because no runner was there; Not checked: cable,/);
  assert.match(row.evidence, /iPhone18,1/);
  assert.match(table(render([start, silent[3]])).S2.answer, /^lock: 0 of 0 samples answered, and 1 more not sent, because no runner was there;/, 'none went out');
  const attached = [buildLine(hello(), { labels: { ...COUNTING_LABELS, cable: 'attached' } }), unheard('lock', 40)];
  assert.equal(table(render(attached)).S2.answer, 'Not checked', 'of a start that does not count');
});

test('the samples of two runs make no gap between them, and a runner that ended in the part stays beside the one that came after it', () => {
  const [second, third] = [{ run: '55555555' }, { run: '66666666' }];
  const samples = (part, id, ages, more) => ages.map((age, index) => lifeLine('alive_sample', part, age, READING, { id: id + index, ...more }));
  const given = (...lines) => table(render(lines)).S2.answer;
  const first = [...samples('cable', 20, [100, 105]), unheard('cable', 22)];
  const both = [...first, ...samples('cable', 60, [9000, 9005, 9010], second)];
  const ofBoth = 'cable: 3 of 3 samples answered, longest gap 5 s, after an earlier runner with 2 of 3 samples answered, longest gap 5 s';
  assert.ok(given(...both).startsWith(`${ofBoth}; `), given(...both));
  // One that ended between two samples left none unanswered. It was gone all the same.
  assert.match(given(...first.slice(0, 2), ...both.slice(3)), /^cable: 3 of 3 samples answered, longest gap 5 s, after an earlier runner with 2 of 2 samples answered, longest gap 5 s;/);
  assert.match(given(...both, ...samples('cable', 70, [3], third)), /^cable: 1 of 1 samples answered, after an earlier runner with 3 of 3 .*, after an earlier runner with 2 of 3 /);
  // A part that the later runner was never asked about has no second runner in it.
  assert.match(given(...both, ...samples('lock', 80, [9100, 9105], second)), /; lock: 2 of 2 samples answered, longest gap 5 s;/);
  // Nobody came to a wait, so nothing was sent in its sitting. The runner that had said hello before it never was in the part.
  const start = (more) => buildLine(hello(more), { labels: COUNTING_LABELS });
  const unsent = [start(), unheard('cable', 30, { run: null, detail: 'not_sent' }), unheard('cable', 31, { run: null, detail: 'not_sent' })];
  assert.match(given(...unsent, start(second), ...samples('cable', 60, [9000, 9005], second)), /^cable: 2 of 2 samples answered, longest gap 5 s;/);
});

test('the hours and the gap of a long run come from the clock of the runner, never from when a line was written', () => {
  const lines = [
    nightSample(1000), nightSample(1300),
    // Collect brought this one in the next morning, and its at says so.
    { ...nightSample(1600, {}, { source: 'journal' }), at: '2027-01-02T09:00:00.000Z' },
    nightSample(30_700),
    ofNight('long_run', 30_701, { ...PINGS, samples: 4, ended_by: 'schedule' }),
  ];
  const wanted = /long_run: 8\.25 h from the first sample to the last, longest gap 8\.08 h, ended by its schedule/;
  assert.match(table(render(lines)).S2.answer, wanted);
  const shuffled = [lines[2], lines[4], lines[0], lines[3], lines[1]].map((line, index) => ({ ...line, seq: index + 1 }));
  assert.match(table(render(shuffled)).S2.answer, wanted);
  const near = [1000, 1300, 1600, 1905].map((age) => nightSample(age));
  assert.match(table(render(near)).S2.answer, /long_run: 0\.25 h from the first sample to the last, longest gap 305 s, no closing line/);
});

test('a long run tells how it ended, and where it did not the last that is known of it', () => {
  const given = (...lines) => table(render([nightSample(1000), nightSample(1300), ...lines])).S2.answer;
  assert.match(given(ofNight('long_run', 1400, { ...PINGS, ended_by: 'stop' })), /ended by a stop;/);
  assert.match(given(), /longest gap 300 s, no closing line;/);
  assert.match(given(nightSample(1310, { session_open: false })), /no closing line, and the automation session had ended;/);
  const end = (detail) => buildMacLine({ cmd: 'mac:connection', id: 50, run: '0a1b2c3d', row: 'S2', part: 'long_run', source: 'mac', status: 'value', detail }, { lines: [buildLine(hello(), { labels: COUNTING_LABELS })] });
  assert.match(given(end('closed')), /no closing line, and its connection was closed last, as by a process that ended;/);
  assert.match(given(end('silent')), /no closing line, and its connection fell silent last, as with a runner that stands still or a phone out of reach;/);
  const closed = given(end('closed'), ofNight('long_run', 1400, { ...PINGS, ended_by: 'schedule' }));
  assert.match(closed, /ended by its schedule;/);
  assert.doesNotMatch(closed, /connection/, 'a runner that closed its run is no riddle');
  // Its own timers came late, so the process stood still, whatever the socket did.
  assert.match(given(ofNight('long_run', 1400, { ...PINGS, max_late_ms: 95_000, ended_by: 'schedule' })), /ended by its schedule, and the runner stood still for 95 s;/);
});

/** A reading of the storage, with so much free and so much in the runner's own folder. */
const store = (free, documents, part, age, more) => lifeLine('storage_sample', part, age, {
  ...(part === 'long_run' ? LONG : {}),
  free_bytes: free, free_important_bytes: free, free_opportunistic_bytes: free, free_statfs_bytes: free, tmp_bytes: 1e6, library_bytes: 2e6, caches_bytes: 1e6, documents_bytes: documents,
}, more);

test('S2 shows the storage before and after, and a call into a closed app', () => {
  const before = store(41.2e9, 1e6, 'storage', 100, { id: 3 });
  const lines = [
    before, store(41.1e9, 2e6, 'long_run', 1000, { id: 50 }), store(40.9e9, 7e6, 'long_run', 30_000, { id: 50 }), store(40.8e9, 9e6, 'storage', 30_100, { id: 4 }),
    lifeLine('call_closed_app', 'closed_app', 120, { snapshot_error: 'kXCUIErrorDomain:10004', issues: 1, runner_alive: true }),
  ];
  const { answer: given } = table(render(lines)).S2;
  assert.match(given, /storage: free 41\.2 GB before and 40\.8 GB after, container 4 MB before and 12 MB after, 8\.33 h apart;/);
  assert.match(given, /closed_app: survived a call into a closed app, which gave kXCUIErrorDomain:10004 and 1 issue;/);
  assert.match(table(render([before])).S2.answer, /storage: free 41\.2 GB, container 4 MB, and no second sample;/);
  const owner = buildMacLine({ cmd: 'observe', source: 'owner', status: 'value', row: 'S2', part: 'storage_screen', value: { system_data_gb: 12.34 } }, { lines });
  assert.equal(detailOf([...lines, owner], 'S2', 'storage_screen'), 'the owner saw, system_data_gb 12.34');
});

test('the storage before and after the night stays when a later runner takes another sample, and that one stands beside it', () => {
  const [first, night, second] = ['11111111', '22222222', '33333333'].map((run) => ({ run }));
  // As the scripts take them: first-a, step 4. unattended, steps 1 and 3. second-a, step 2, in a new process.
  const before = [
    store(41.5e9, 1e6, 'storage', 300, { id: 10, ...first }),
    store(41.2e9, 1e6, 'storage', 5, { id: 20, ...night }), store(41.1e9, 2e6, 'long_run', 400, { id: 30, ...night }), nightSample(400, {}, { id: 30, ...night }),
    store(38.9e9, 60e6, 'long_run', 30_100, { id: 30, ...night }), store(38.8e9, 61e6, 'storage', 30_110, { id: 31, ...night }),
  ];
  const nightly = 'free 41.2 GB before and 38.8 GB after, container 4 MB before and 64 MB after, 8.36 h apart';
  const cell = (lines) => detailOf(lines, 'S2', 'storage').replace(/ \(iPhone.*/, '');
  assert.equal(cell(before), nightly);
  const later = store(38.7e9, 62e6, 'storage', 2400, { id: 40, ...second });
  assert.equal(cell([...before, later]), `${nightly}, and in a later start free 38.7 GB, container 65 MB`);
  const loop = lifeLine('loop_ten_minutes', 'loop', 2390, { seconds: 600, rounds: 212, landed: 211, max_thermal_state: 'fair' }, { row: 'S14', id: 39, ...second });
  assert.equal(cell([...before, loop, later]), `${nightly}, and after the ten-minute loop free 38.7 GB, container 65 MB`);
  assert.equal(cell([...before, { ...loop, ...first }, later]), `${nightly}, and in a later start free 38.7 GB, container 65 MB`, 'the loop was of another runner');
  const restarted = store(38.7e9, 62e6, 'storage', 2400, { id: 40, ...second, evidence: { minutes_since_restart: 90 } });
  assert.match(detailOf([...before, restarted], 'S2', 'storage'), / 12 min since restart\)$/, 'the evidence is that of the night');
  // Without a long run there is no night, and the latest runner is the one to show.
  assert.equal(cell([before[0], later]), 'free 38.7 GB, container 65 MB, and no second sample');
  // A night whose storage lines were lost leaves what there is.
  assert.equal(cell([nightSample(400, {}, { id: 30, ...night }), later]), 'free 38.7 GB, container 65 MB, and no second sample');
});

test('S13 shows the connection, the refused pin and the pings of the long run from its last counting line', () => {
  const s13 = (cmd, part, value) => lifeLine(cmd, part, 100, value, { row: 'S13' });
  const lines = [
    s13('wire_report', 'connect', { connect_ms: 231.4, dials: 2, reconnects: 0, last_close_code: null }), s13('wrong_pin_check', 'wrong_pin', { refused: true }),
    nightSample(1000, { sent: 1, answered: 1, max_gap_ms: 25_000, reconnects: 0 }), nightSample(1300),
    // These say nothing of the pings.
    ofNight('battery_sample', 1300, battery(0.8)), ofNight('wire_report', 1301, { connect_ms: 88, dials: 9, reconnects: 9, last_close_code: 4001 }, { detail: 'reconnected' }),
  ];
  const { answer: given, evidence } = table(render(lines)).S13;
  assert.equal(given, 'connect: connected after 231 ms, 2 dials, 0 reconnects; wrong_pin: a certificate with another pin was refused; hold: 1184 of 1188 pings answered, every 25 s, longest time without an answer 61 s, 2 reconnects, over 0.08 h');
  assert.match(evidence, /cable detached/);
  const closing = ofNight('long_run', 1400, { ...PINGS, sent: 1200, answered: 1196, samples: 3, ended_by: 'schedule' });
  assert.match(table(render([...lines, closing])).S13.answer, /hold: 1196 of 1200 pings answered/);
  assert.match(table(render([s13('wrong_pin_check', 'wrong_pin', { refused: false })])).S13.answer, /wrong_pin: a certificate with another pin was TAKEN; Not checked: connect, hold/);
});

test('the Local Network alert is what the owner saw, with the record of the runner beside it and how that was taken', () => {
  const record = (value, more) => lifeLine('local_network_alert', 'alert', 30, { looks: 40, names_local_network: null, wire_state: 'ready', seconds_visible: null, seen: false, ...value }, { row: 'S13', ...more });
  const first = record({ seen: true, seconds_visible: 8.2, wire_state: 'waiting', names_local_network: true }, { labels: { launched_by: 'devicectl-launch', cable: 'attached' } });
  const second = record({ looks: 2 });
  const saw = (isSeen) => buildMacLine({ cmd: 'observe', source: 'owner', status: 'value', row: 'S13', part: 'alert', value: { seen: isSeen } }, { lines: [first] });
  const own = /the runner's own record: an alert that names the local network, on the screen for 8\.2 s while the socket was waiting \(devicectl-launch, devicectl-install, cable attached, .*\), no alert in 2 looks \(icon, .*cable detached/;
  const both = detailOf([first, second, saw(true)], 'S13', 'alert');
  assert.match(both, /^the owner saw, yes; the runner's own record/);
  assert.match(both, own);
  const alone = detailOf([first, second], 'S13', 'alert');
  assert.match(alone, /^Not checked; the runner's own record/);
  assert.match(alone, own);
  assert.equal(detailOf([saw(false)], 'S13', 'alert'), 'the owner saw, no');
  assert.equal(table(render([first, second, saw(true)])).S13.answer, 'Not checked', 'neither answers the row');
  const other = record({ seen: true, seconds_visible: 3, names_local_network: false });
  assert.match(detailOf([other], 'S13', 'alert'), /an alert that does not name the local network in English, on the screen for 3 s/);
});

test('S14 shows battery per hour idle from the long run and under the loop, with the highest heat', () => {
  const s14 = (cmd, part, age, value, more) => lifeLine(cmd, part, age, value, { row: 'S14', ...more });
  const idle = [
    s14('battery_sample', 'idle', 900, battery(0.95)), ofNight('battery_sample', 1000, battery(0.9)), nightSample(1000, { thermal_state: 'fair' }), ofNight('battery_sample', 15_000, battery(0.8)),
    ofNight('battery_sample', 30_700, battery(0.74)), s14('battery_sample', 'idle', 31_000, battery(0.7)),
  ];
  const loop = [
    s14('battery_sample', 'loop', 40_000, { seconds: 600, ...battery(0.7) }, { id: 70 }), s14('storage_sample', 'loop', 40_001, { seconds: 600, free_bytes: 1 }, { id: 70 }),
    s14('battery_sample', 'loop', 40_600, { seconds: 600, ...battery(0.65) }, { id: 70 }), s14('loop_ten_minutes', 'loop', 40_601, { seconds: 600, rounds: 212, landed: 211, max_thermal_state: 'serious' }, { id: 70 }),
  ];
  assert.equal(table(render([...idle, ...loop])).S14.answer,
    'idle: 1.94 % per hour, from 90 % to 74 % in 8.25 h, heat at most fair; loop: 30 % per hour, from 70 % to 65 % in 0.17 h, heat at most serious, 211 of 212 taps landed');
  assert.match(table(render(idle)).S14.answer, /^idle: .*; Not checked: loop$/);
  const given = (...lines) => table(render(lines)).S14.answer;
  assert.match(given(ofNight('battery_sample', 1000, battery(0.9)), ofNight('battery_sample', 2000, battery(0.95, { battery_state: 'charging' }))),
    /^idle: no rate, because the phone was on power in 1 of 2 samples, heat at most nominal;/);
  for (const few of [[idle[0], idle[5]], [idle[1]]]) assert.match(given(...few), /^Not checked$/, 'without two samples inside the long run');
  assert.deepEqual(detailLines(render([]), 'S14'), ['- idle: Not checked', '- loop: Not checked', '- heat: Not checked']);
});

test('S1 has a cell for each of the six starts, and only the start from the icon of the counted build answers it', () => {
  const start = (labels, run, more = {}) => buildLine(hello({ run, ...more }), { labels: { ...COUNTING_LABELS, ...labels } });
  const xcode = { launched_by: 'icon-xcode-installed', install_method: 'xcodebuild' };
  const kinds = {
    'start by icon, default build': [{}, '00000001'],
    'start by icon, embedded build': [{ build_variant: 'embedded' }, '00000002'],
    'start by icon, installed by Xcode': [xcode, '00000003'],
    'start from the Mac, cable in': [{ launched_by: 'devicectl-launch', cable: 'attached' }, '00000004'],
    'start from the Mac over Wi-Fi': [{ launched_by: 'devicectl-launch' }, '00000005'],
    'start by link': [{ launched_by: 'link', build_variant: 'link' }, '00000006'],
  };
  const all = Object.values(kinds).map(([labels, run]) => start(labels, run));
  for (const name of Object.keys(kinds)) assert.equal(detailOf([], 'S1', name), 'Not checked', name);
  for (const [name, [labels, run]] of Object.entries(kinds)) {
    const own = [start(labels, run)];
    assert.match(detailOf(own, 'S1', name), /^said hello \(/, name);
    for (const other of Object.keys(kinds).filter((one) => one !== name)) assert.equal(detailOf(own, 'S1', other), 'Not checked', `${other} from ${name}`);
    const { answer: given, otherWay } = table(render(own)).S1;
    if (run === '00000001') assert.match(given, /^start: said hello;/);
    else {
      assert.equal(given, 'Not checked', name);
      assert.ok(otherWay.includes(`${own[0].evidence.launched_by}, `), otherWay);
      assert.ok(detailOf(own, 'S1', name).includes(`${own[0].evidence.launched_by}, `), 'it shows its labels');
    }
  }
  // The first script taps the icon with the cable in. That is none of the six, and no start without a cable.
  const attached = [start({ cable: 'attached' }, '00000008')];
  for (const name of Object.keys(kinds)) assert.equal(detailOf(attached, 'S1', name), 'Not checked', `${name} from the icon with the cable in`);
  assert.equal(table(render(attached)).S1.answer, 'Not checked');
  assert.match(table(render(attached)).S1.otherWay, /^icon, devicectl-install, cable attached, default build, .*: start: said hello$/);
  // Once the embedded build is the counted one, it is the other way round.
  const turned = render(all, { countedVariant: 'embedded' });
  assert.match(detailsOf(turned, 'S1'), /- start by icon, embedded build: said hello \(iPhone18,1/);
  assert.match(detailsOf(turned, 'S1'), /- start by icon, default build: said hello \(icon, devicectl-install/);
  const missed = (labels) => buildMacLine({ cmd: 'hello', source: 'mac', status: 'error', detail: 'no_hello', row: 'S1', part: 'start' }, { lines: [], labels: { ...COUNTING_LABELS, ...labels } });
  assert.equal(detailOf([missed(xcode)], 'S1', 'start by icon, installed by Xcode'), 'Not checked, and no hello came in 1 wait');
  assert.match(detailOf([start({}, '00000001'), missed({}), start({}, '00000007'), missed({})], 'S1', 'start by icon, default build'), /^said hello, 2 times, and no hello came in 2 waits \(/);
});

test('S1 shows that the runner lived on in the background, and where it ended when it did not', () => {
  const survived = { seconds: 60, samples: 12, max_gap_ms: 5012.1, alive_at_end: true, background_for_s: 834.2 };
  const s1 = (cmd, age, value, more) => lifeLine(cmd, 'background', age, value, { row: 'S1', id: 44, ...more });
  const samples = [100, 105, 110].map((age) => s1('alive_sample', age, { ...READING, seconds: 60 }));
  const given = (...lines) => table(render(lines)).S1.answer;
  assert.match(given(...samples, s1('background_survival', 160, survived)), /^background: alive after 60 s behind the fixture, 12 samples, longest gap 5\.01 s, 834 s since it left the front; Not checked: start/);
  assert.match(given(...samples), /^background: no closing line, and its last sample came 110 s after the start of the runner;/);
  assert.match(given(...samples, s1('background_survival', 160, { ...survived, alive_at_end: false }, { detail: 'read_hangs' })), /^background: no read worked any more after 60 s behind the fixture, .*, read_hangs;/);
});

test('the time that the whole phone slept in a long run is told, because nothing ran in it', () => {
  const at = (age, uptime) => nightSample(age, { wall_ms: 1_767_225_600_000 + age * 1000, uptime_s: uptime });
  assert.match(table(render([at(1000, 500), at(30_700, 8600)])).S2.answer, /longest gap 8\.25 h, the phone asleep for 6 h of it, no closing line/);
  assert.doesNotMatch(table(render([at(1000, 500), at(30_700, 30_199)])).S2.answer, /asleep/);
});

test('of a page that Safari did not show, a line that came by collect says that nobody knows whether it was fetched', () => {
  const page = (source) => buildLine(answer({ cmd: 'web_content', value: { target: 'safari', web_content_present: false, links: 0, text_fields: 0, static_texts: 0 }, detail: 'no_heading', rseq: nextRseq() }), { labels: COUNTING_LABELS, row: 'S5', part: 'safari', source });
  assert.match(table(render([page('journal')])).S5.answer, /nobody knows whether Safari fetched the page/);
  assert.doesNotMatch(table(render([page('socket')])).S5.answer, /nobody knows/);
});

test('a simulator line of any of these commands fills no cell', () => {
  const simulated = (cmd, row, part, value) => buildLine(answer({ cmd, value, rseq: nextRseq(), evidence: SIMULATOR_EVIDENCE }), { labels: SIMULATOR_LABELS, row, part });
  const lines = [
    buildLine(hello({ evidence: SIMULATOR_EVIDENCE }), { labels: SIMULATOR_LABELS }), simulated('alive_sample', 'S2', 'cable', READING),
    buildLine(hello({ evidence: SIMULATOR_EVIDENCE, rseq: nextRseq() }), { labels: COUNTING_LABELS }),
    simulated('alive_sample', 'S2', 'long_run', { ...LONG, ...READING, ...PINGS }), simulated('long_run', 'S2', 'long_run', { ...LONG, ...PINGS, ended_by: 'schedule' }),
    simulated('battery_sample', 'S2', 'long_run', { ...LONG, ...battery(0.9) }), simulated('battery_sample', 'S2', 'long_run', { ...LONG, ...battery(0.8) }),
    simulated('storage_sample', 'S2', 'storage', { free_bytes: 1 }), simulated('wire_report', 'S13', 'connect', { connect_ms: 1, dials: 1, reconnects: 0 }),
    simulated('local_network_alert', 'S13', 'alert', { seen: true, seconds_visible: 1, wire_state: 'waiting' }), simulated('loop_ten_minutes', 'S14', 'loop', { rounds: 1 }),
  ];
  const text = render([...lines, buildMacLine({ cmd: 'alive_sample', source: 'mac', status: 'error', detail: 'no_answer', row: 'S2', part: 'cable', id: 9, run: '0a1b2c3d' }, { lines })]);
  for (const id of ['S1', 'S2', 'S13', 'S14']) {
    assert.equal(table(text)[id].answer, 'Not checked', id);
    for (const line of detailLines(text, id)) assert.match(line, /: Not checked$/, `${id}: ${line}`);
  }
});

test('of two lines for one part the later one by rseq is shown', () => {
  const at = (rseq, landed) => buildLine(answer({ rseq, value: { ...answer().value, landed } }), { labels: COUNTING_LABELS });
  assert.match(table(render([at(5, 20), at(4, 11)])).S7.answer, /landed 20/);
});

test('a note stands in the Notes column and nowhere else', () => {
  const note = 'Felt warm | after ten minutes';
  const text = render([], { notes: { S14: [{ part: 'heat', text: note }] } });
  assert.equal(text.split('Felt warm').length, 2);
  assert.match(text, /heat: Felt warm \\\| after ten minutes \|\n/);
  assert.ok(text.split('\n').some((line) => line.startsWith('| S14 |') && line.includes('Not checked')));
});

test('the choices Phase 3 builds on are three, all Not checked', () => {
  const section = render([]).split('## Choices Phase 3 builds on')[1].split('\n## ')[0];
  const choices = section.split('\n').filter((line) => line.startsWith('- '));
  assert.equal(choices.length, 3);
  for (const choice of choices) assert.match(choice, /: Not checked$/);
});

test('the output is the same on every run and holds no emoji', () => {
  const lines = [counting, labelled({ cable: 'attached' })];
  assert.equal(render(lines), render(structuredClone(lines)));
  assert.doesNotMatch(render(lines), /[\u{2600}-\u{27BF}\u{1F000}-\u{1FAFF}]/u);
});

test('--check passes on a fresh render and fails after an edit by hand', () => {
  withFolder((folder) => {
    const out = join(folder, 'MEASUREMENTS.md');
    const run = (...flags) => spawnSync(process.execPath, [renderFile, '--results', folder, '--out', out, ...flags], { encoding: 'utf8' });
    assert.equal(run('--check').status, 1, 'a missing table passed');
    appendResult(join(folder, 'first-a.jsonl'), counting, { deviceRoot: folder });
    writeFileSync(join(folder, 'notes.json'), '{"S7":[{"part":null,"text":"Slow today"}]}\n');
    assert.equal(run().status, 0);
    const written = readFileSync(out, 'utf8');
    assert.match(table(written).S7.answer, /landed 20/);
    assert.equal(table(written).S7.notes, 'Slow today');
    assert.equal(run('--check').status, 0);
    appendFileSync(out, 'All good.\n');
    assert.equal(run('--check').status, 1);
    assert.equal(readFileSync(out, 'utf8'), `${written}All good.\n`, '--check wrote to the file');
  });
});

test('the command line reads the counted variant and refuses a line that breaks the rules', () => {
  withFolder((folder) => {
    const out = join(folder, 'MEASUREMENTS.md');
    const run = () => spawnSync(process.execPath, [renderFile, '--results', folder, '--out', out], { encoding: 'utf8' });
    const file = join(folder, 'first-a.jsonl');
    appendResult(file, labelled({ build_variant: 'embedded' }), { deviceRoot: folder });
    assert.equal(run().status, 0);
    assert.equal(table(readFileSync(out, 'utf8')).S7.answer, 'Not checked');
    writeFileSync(join(folder, 'owner-choices.json'), '{"counted_variant":"embedded"}\n');
    assert.equal(run().status, 0);
    assert.match(table(readFileSync(out, 'utf8')).S7.answer, /landed 20/);
    writeFileSync(join(folder, 'owner-choices.json'), '{"counted_variant":"resigned"}\n');
    assert.equal(run().status, 1, 'a variant that can never be the counted one was taken');

    rmSync(join(folder, 'owner-choices.json'));
    appendFileSync(file, `${JSON.stringify({ ...counting, value: { label: 'A private message' } })}\n`);
    const result = run();
    assert.equal(result.status, 1);
    assert.match(result.stderr, /first-a\.jsonl:2/);
    assert.ok(!result.stderr.includes('private message'));
  });
});

test('a line that was cut short is left out, and the head of the table says how many and in which file', () => {
  withFolder((folder) => {
    const out = join(folder, 'table.md');
    const write = () => spawnSync(process.execPath, [renderFile, '--results', folder, '--out', out], { encoding: 'utf8' });
    assert.equal(write().status, 0);
    assert.doesNotMatch(readFileSync(out, 'utf8'), /cut short/, 'the head names a fault that is not there');

    const second = join(folder, 'second-a.jsonl');
    appendResult(join(folder, 'first-a.jsonl'), counting, { deviceRoot: folder });
    appendFileSync(join(folder, 'first-a.jsonl'), '{"seq": 2, "at": "2027-');
    appendResult(second, buildLine(answer({ rseq: 5 }), { labels: COUNTING_LABELS }), { deviceRoot: folder });
    appendFileSync(second, '{"seq"\n{"seq"\n');

    const { status, stderr } = write();
    assert.equal(status, 0, stderr);
    const text = readFileSync(out, 'utf8');
    const head = text.split('## Method')[0];
    assert.match(head, /cut short: 1 line of `first-a\.jsonl`/);
    assert.match(head, /2 lines of `second-a\.jsonl`/);
    assert.match(table(text).S7.answer, /landed 20/);
  });
});

/** Twenty reads: the median is 805 ms and the 90th percentile 880 ms. */
const TWENTY = Array.from({ length: 20 }, (_, i) => (i === 19 ? 4000 : 710 + i * 10));
const READ = { target: 'app:settings', mode: 'public', times: 20, durations_ms: TWENTY, node_count: 165, max_depth_seen: 14, bytes: 48213, projected_tokens_estimate: 643 };
/** A read of the tree that counts, under the part of its target. */
const read = (value = {}, more = {}, labels = COUNTING_LABELS) => {
  const whole = { ...READ, ...value };
  const part = whole.target.split(':')[1];
  return buildLine(answer({ cmd: 'read_series', value: whole, ...more }), { labels, row: 'S4', part });
};
/** The part of the details that belongs to one row. */
const detailsOf = (text, id) => text.split(`### ${id} (`)[1].split('\n### ')[0];
/** The lines of a table in it, as lists of cells. */
const cellsOf = (text) => text.split('\n').filter((line) => line.startsWith('| ')).map((line) => line.slice(2, -2).split(' | ').map((cell) => cell.trim()));

test('S4 shows the median and the 90th percentile of the reads, one line for each app, call and depth', () => {
  assert.equal(median(TWENTY), 805);
  assert.equal(percentile90(TWENTY), 880);
  const lines = [
    read({}, { rseq: 4 }),
    read({ mode: 'private' }, { rseq: 5 }),
    read({ mode: 'private', max_depth: 4, durations_ms: [50, 70, 60], times: 3, node_count: 4 }, { rseq: 6 }),
    read({ mode: 'private', max_depth: 12, durations_ms: [300], times: 1 }, { rseq: 7 }),
    read({ target: 'app:mail', durations_ms: [90], times: 1 }, { rseq: 8 }),
  ];
  const text = render(lines);
  const rows = cellsOf(detailsOf(text, 'S4'));
  const settings = rows.filter(([app]) => app === 'settings');
  assert.deepEqual(settings.map((cells) => cells.slice(1, 6)), [
    ['public', 'all', '20', '805 ms', '880 ms'],
    ['private', 'all', '20', '805 ms', '880 ms'],
    ['private', '12', '1', '300 ms', '300 ms'],
    ['private', '4', '3', '60 ms', '70 ms'],
  ]);
  // Mail was read by the public call only, and nobody read Photos.
  assert.deepEqual(rows.filter(([app]) => app === 'mail').map((cells) => cells.slice(1, 4)), [
    ['public', 'all', '1'], ['private', 'all', 'Not checked'], ['private', '12', 'Not checked'], ['private', '4', 'Not checked'],
  ]);
  assert.deepEqual(rows.filter(([app]) => app === 'photos').map((cells) => cells.slice(0, 2)), [['photos', 'Not checked']]);
  for (const app of APP_KEYS) assert.ok(rows.some(([name]) => name === app), `no line for ${app}`);

  const { answer: given } = table(text).S4;
  assert.match(given, /settings: public median 805 ms, 90th percentile 880 ms/);
  assert.match(given, /private median 805 ms/);
  assert.match(given, /Not checked: messages, maps/);
});

test('the fixture screen of 600 rows has a block of its own', () => {
  const text = detailsOf(render([read({ target: 'fixture:eager', mode: 'private', max_depth: 4 })]), 'S4');
  const [apps, eager] = text.split('`fixture:eager`');
  assert.ok(eager, 'there is no block');
  assert.ok(!cellsOf(apps).some(([name]) => name === 'eager'), 'it stands among the apps');
  assert.deepEqual(cellsOf(eager).filter(([name]) => name === 'eager').map((cells) => cells.slice(1, 5)), [
    ['public', 'all', 'Not checked', ''], ['private', 'all', 'Not checked', ''], ['private', '12', 'Not checked', ''], ['private', '4', '20', '805 ms'],
  ]);
});

test('a tree whose size JSON could not tell keeps its times', () => {
  const [settings] = cellsOf(detailsOf(render([read({ bytes: null })]), 'S4')).filter(([app]) => app === 'settings');
  assert.deepEqual(settings.slice(3), ['20', '805 ms', '880 ms', '165', '14', 'not told', '643']);
});

test('the projected size is called an estimate wherever it stands', () => {
  const text = render([read()]);
  assert.match(table(text).S4.answer, /estimate[^;,]*643/);
  const [head, , line] = detailsOf(text, 'S4').split('\n').filter((row) => row.startsWith('|'));
  const place = head.split('|').findIndex((cell) => /estimate/.test(cell));
  assert.equal(line.split('|')[place].trim(), '643');
  assert.match(table(render([read({}, {}, { ...COUNTING_LABELS, cable: 'attached' })])).S4.otherWay, /estimate 643/);
});

test('a private read that is not there is an answer beside the public one', () => {
  const missing = read({ mode: 'private' }, { rseq: 5, status: 'probe_missing', detail: 'snapshotWithParameters:error:', value: { target: 'app:settings', mode: 'private', times: 20 } });
  const text = render([read({}, { rseq: 4 }), missing]);
  assert.match(table(text).S4.answer, /public median 805 ms.*private probe missing/);
  assert.match(detailsOf(text, 'S4'), /\| settings \| private \| all \| probe missing, snapshotWithParameters:error: \|/);
});

test('reads that do not count stand side by side by call and depth, and fill nothing', () => {
  const labels = { ...COUNTING_LABELS, cable: 'attached' };
  const { answer: given, otherWay } = table(render([read({}, {}, labels), read({ mode: 'private', max_depth: 4 }, { rseq: 5 }, labels)])).S4;
  assert.equal(given, 'Not checked');
  assert.match(otherWay, /mode public/);
  assert.match(otherWay, /mode private.*max_depth 4/);
});

/** Ten screenshots of the screen with 600 rows. */
const shots = (value = {}, more = {}) => buildLine(answer({
  cmd: 'screenshot_cost',
  value: { encoding: 'png', times: 10, screen: 'eager', durations_ms: [90, 100, 95], bytes: [217000, 217000, 217100], encoded_call: 'returned', encoded_ms: 92, ...value },
  ...more,
}), { labels: COUNTING_LABELS, row: 'S9', part: 'cost' });

test('S9 shows the screenshot beside the public full read of the same screen', () => {
  const eager = { target: 'fixture:eager', durations_ms: [3000, 3200, 3100] };
  const both = table(render([read(eager), shots({}, { rseq: 5 }), shots({ encoding: 'jpeg', durations_ms: [60] }, { rseq: 6 })])).S9;
  assert.match(both.answer, /png screenshot median 95 ms/);
  assert.match(both.answer, /jpeg screenshot median 60 ms/);
  assert.match(both.answer, /public full read median 3100 ms/);
  assert.notEqual(both.evidence, '');
  const lacking = {
    'no read': [shots()],
    'no screenshot': [read(eager)],
    'a private read': [read({ ...eager, mode: 'private' }), shots({}, { rseq: 5 })],
    'a read of another screen': [read({ ...eager, target: 'fixture:recycled' }), shots({}, { rseq: 5 })],
    'a read on the simulator': [buildLine(answer({ cmd: 'read_series', value: { ...READ, ...eager }, evidence: SIMULATOR_EVIDENCE }), { labels: SIMULATOR_LABELS }), shots({}, { rseq: 5 })],
  };
  for (const [what, lines] of Object.entries(lacking)) {
    const row = table(render(lines)).S9;
    assert.equal(row.answer, 'Not checked', what);
    assert.equal(row.evidence, '', what);
  }
  assert.match(detailsOf(render([shots()]), 'S9'), /- cost: png screenshot median 95 ms/, 'what was measured is lost');
});

/** What a page in a web view gave. */
const WEB = { target: 'safari', web_views: 3, links: 1, text_fields: 0, static_texts: 2, web_content_present: true, expected_link_found: true };
const web = (value = {}, more = {}) => {
  const whole = { ...WEB, ...value };
  return buildLine(answer({ cmd: 'web_content', value: whole, ...more }), { labels: COUNTING_LABELS, row: 'S5', part: whole.target });
};

test('S5 says for each web view whether its content is in the tree', () => {
  const row = table(render([web(), web({ target: 'fixture_webview', web_content_present: false, links: 0, static_texts: 0, expected_link_found: false }, { rseq: 5 })])).S5;
  assert.match(row.answer, /safari: web content in the tree, the known link found, 1 link, 0 text fields, 2 texts/);
  assert.match(row.answer, /fixture_webview: no web content in the tree, the known link not found/);
  assert.match(table(render([web()])).S5.answer, /Not checked: fixture_webview/);
  assert.equal(table(render([])).S5.answer, 'Not checked');
});

test('S5 says nothing of a known link where there is none', () => {
  const { expected_link_found: _none, ...other } = WEB;
  const line = buildLine(answer({ cmd: 'web_content', value: { ...other, target: 'app:mail' } }), { labels: COUNTING_LABELS, row: 'S5', part: 'mail' });
  const { answer: given } = table(render([line])).S5;
  assert.match(given, /mail: web content in the tree, 1 link/);
  assert.doesNotMatch(given, /known link/);
});

/** The key of row 250 before and after the way to the end of the list. */
const INPUTS = 'staticText|row-250|Row 250|';
const keyOf = (inputs) => contentKey(inputs.split('|'));
const KEY = { row: 250, same_key: true, key_before: keyOf(INPUTS), key_after: keyOf(INPUTS), inputs_before: INPUTS, inputs_after: INPUTS, nodes_before: 91, nodes_after: 90 };
const keys = (value = {}) => buildLine(answer({ cmd: 'stable_key', value: { ...KEY, ...value } }), { labels: COUNTING_LABELS, row: 'S6', part: 'same_key' });

test('S6 says whether the key is the same after scroll and return', () => {
  const same = table(render([keys()])).S6.answer;
  assert.equal(same, `same_key: yes, row 250 has the key ${keyOf(INPUTS)} before and after`);
  const changed = `${INPUTS}1`;
  const other = table(render([keys({ same_key: false, key_after: keyOf(changed), inputs_after: changed })])).S6.answer;
  assert.equal(other, `same_key: no, row 250 has the key ${keyOf(INPUTS)} before and ${keyOf(changed)} after`);
  assert.equal(table(render([])).S6.answer, 'Not checked');
  assert.equal(table(render([keys({ key_after: keyOf(changed) })])).S6.answer, 'Not checked', 'a key that does not fit its inputs is an answer');
});

/** Fifty switches round the eight cases, as `switch_series` counts them. */
const CASES = ['fixture', 'safari', 'settings', 'home', 'app_switcher', 'system_alert', 'share_sheet', 'unknown_app'];
const SWITCHES = {
  times: 50, right: 50, route: 'private', by_public_scan: 0, max_ms: 812.4, left_clean: true,
  cases: Object.fromEntries(CASES.map((name, place) => [name, { right: place < 2 ? 7 : 6, times: place < 2 ? 7 : 6 }])),
};
const s16 = (cmd, part, value, more = {}) => buildLine(answer({ cmd, value, ...more }), { labels: COUNTING_LABELS, row: 'S16', part });
const switches = (value = {}, more = {}) => s16('switch_series', 'switch_series', { ...SWITCHES, ...value }, more);

test('S16 shows how often the front app was right, by case, and by which call', () => {
  const right = table(render([switches()])).S16.answer;
  assert.match(right, /switch_series: right 50 of 50 by the private call, the slowest after 812 ms: fixture 7 of 7, safari 7 of 7, settings 6 of 6, home 6 of 6, app_switcher 6 of 6, system_alert 6 of 6, share_sheet 6 of 6, unknown_app 6 of 6/);
  assert.doesNotMatch(right, /clean/);
  const cases = { ...SWITCHES.cases, unknown_app: { right: 0, times: 6 } };
  const once = table(render([switches({ by_public_scan: 1 }, { detail: 'nothing:activeForegroundApplications' })])).S16.answer;
  assert.match(once, /right 50 of 50 by the private call \(1 switch by the public scan\), .*, nothing:activeForegroundApplications/);
  const wrong = table(render([switches({ right: 44, route: 'public_scan', by_public_scan: 50, cases, left_clean: false })])).S16.answer;
  assert.match(wrong, /right 44 of 50 by the public_scan call.*unknown_app 0 of 6, the screen was not left clean/);
  assert.equal(table(render([])).S16.answer, 'Not checked');
  assert.equal(table(render([buildLine(answer({ cmd: 'switch_series', value: SWITCHES, evidence: SIMULATOR_EVIDENCE }), { labels: SIMULATOR_LABELS, row: 'S16', part: 'switch_series' })])).S16.answer, 'Not checked');
});

test('S16 shows the cost of a scan over 50, 200 and 500 ids, each on its own', () => {
  const cost = (ids, make, scan, before, rseq) => s16('probe_cost', 'probe_cost', { ids, make_ms: make, scan_ms: scan, made_before: before }, { rseq });
  const { answer: given } = table(render([cost(50, 135, 0.3, 12, 5), cost(200, 622.2, 0.21, 62, 6), cost(500, 2279, 0.4, 262, 7), cost(50, 140, 0.35, 762, 8)])).S16;
  assert.match(given, /50 ids: 140 ms to make them after 762 others, 0.35 ms to scan/);
  assert.match(given, /200 ids: 622 ms to make them after 62 others, 0.21 ms to scan/);
  assert.match(given, /500 ids: 2279 ms to make them after 262 others, 0.4 ms to scan/);
  assert.doesNotMatch(given, /135/);
  assert.match(given, /Not checked: front_app, switch_series, launch_app, app_list/);
});

test('S16 shows both launch calls, both ways to ask, and the list of apps', () => {
  const lines = [
    s16('launch_app', 'launch_app', { app: 'settings', route: 'public', opened: true, open_ms: 1201.7 }, { rseq: 1 }),
    s16('launch_app', 'launch_app', { app: 'settings', route: 'private', opened: false }, { rseq: 2, detail: 'FBSOpenApplicationServiceErrorDomain:4' }),
    s16('front_app', 'front_app', { route: 'private', expect: 'settings', matches: true, reported_key: 'settings', ms_to_first_correct: 104, polls: 2 }, { rseq: 3 }),
    s16('front_app', 'front_app', { route: 'public_scan', expect: 'settings', matches: false, reported_key: 'springboard', polls: 30 }, { rseq: 4 }),
    s16('app_list_probe', 'app_list', { listed: 160, known_listed: 7 }, { rseq: 5 }),
  ];
  const { answer: given } = table(render(lines)).S16;
  assert.match(given, /launch_app: settings opened by the public call after 1202 ms/);
  assert.match(given, /launch_app: settings not opened by the private call, FBSOpenApplicationServiceErrorDomain:4/);
  assert.match(given, /front_app: settings expected, right by the private call after 104 ms/);
  assert.match(given, /front_app: settings expected, wrong by the public_scan call, which gave springboard/);
  assert.match(given, /app_list: 160 apps listed, 7 of the known ones among them/);
  const none = s16('app_list_probe', 'app_list', {}, { status: 'no_call_found', detail: 'see_devicectl_device_info_apps' });
  assert.match(table(render([none])).S16.answer, /app_list: no call found, see_devicectl_device_info_apps/);
});

/** One line for S11, as the runner answers it. */
const s11 = (cmd, part, value, more = {}) => buildLine(answer({ cmd, value, rseq: nextRseq(), ...more }), { labels: COUNTING_LABELS, row: 'S11', part });
const ANSWERED = { action: 'ALLOW', on_main_thread: true, arrived_during_xcuitest_call: true, seconds_post_to_answer: 4.23, reported_key: 'fixture' };
const UNANSWERED = { ...ANSWERED, action: 'none', on_main_thread: null, arrived_during_xcuitest_call: null, seconds_post_to_answer: null };
const round = (value = {}, more) => s11('notify_wait', 'answer', { id: 1, press: 'allow', ...ANSWERED, ...value }, more);
const timed = (condition, value = {}, more) => s11('notify_timed', condition, { condition, press: 'none', delay_s: 31, ...ANSWERED, seconds_post_to_answer: 12.04, ...value }, more);

test('S11 shows the action, the thread, whether it came during an XCUITest call, and which app was in front', () => {
  const posted = s11('notify_post', 'answer', { id: 1, delay_s: 0 });
  const { answer: given } = table(render([posted, round(), round({ id: 2, press: 'decline', action: 'DECLINE', on_main_thread: false, arrived_during_xcuitest_call: false, reported_key: 'settings' })])).S11;
  assert.match(given, /answer: posted with two actions; /);
  assert.match(given, /answer: ALLOW after 4\.23 s on the main thread, during an XCUITest call, fixture in front; /);
  assert.match(given, /answer: DECLINE after 4\.23 s on another thread, outside an XCUITest call, settings in front/);
  assert.match(given, /Not checked: authorize, own_tree, stale, in_hand, other_app, locked, face_down/);
});

test('a notification that was posted and never waited for is no answer to S11', () => {
  const lines = [s11('notify_post', 'answer', { id: 1, delay_s: 0 })];
  assert.match(table(render(lines)).S11.answer, /Not checked: authorize, answer, own_tree/);
  assert.match(detailsOf(render(lines), 'S11'), /- answer: posted with two actions.*\n- answer: Not checked/);
});

test('S11 shows what iOS allows, the own notification in the tree, and what a stale one did', () => {
  const lines = [
    s11('notify_authorize', 'authorize', { press: false, authorization: 'authorized', alerts: true, banners: true, lock_screen: false, in_list: true }),
    s11('notify_own_tree', 'own_tree', { element_type: 83, identifier: 'NotificationShortLookView', child_count: 1, node_count: 18, button_count: 0 }),
    s11('notify_stale', 'stale', ANSWERED),
  ];
  const { answer: given } = table(render(lines)).S11;
  assert.match(given, /authorize: notifications authorized, alerts on, banners on, lock screen off, list on/);
  assert.match(given, /own_tree: element type 83, identifier NotificationShortLookView, 1 child, 18 nodes, 0 buttons/);
  assert.match(given, /stale: answered from Notification Center after the delegate was set again: ALLOW on the main thread/);
  const silent = table(render([s11('notify_stale', 'stale', UNANSWERED)])).S11.answer;
  assert.match(silent, /stale: answered from Notification Center after the delegate was set again: none/);
});

test('each of the four timed conditions shows its seconds from a counting line, or Not checked', () => {
  const lines = [timed('in_hand'), timed('other_app', { action: 'DECLINE', seconds_post_to_answer: 31, reported_key: 'other' })];
  const { answer: given } = table(render(lines)).S11;
  assert.match(given, /in_hand: ALLOW after 12\.04 s, fixture in front; other_app: DECLINE after 31 s, other in front/);
  assert.match(given, /Not checked: authorize, answer, own_tree, stale, locked, face_down/);
  const details = detailsOf(render(lines), 'S11');
  assert.match(details, /- in_hand: ALLOW after 12\.04 s/);
  for (const part of ['locked', 'face_down']) assert.match(details, new RegExp(`- ${part}: Not checked`));
  const sim = buildLine(answer({ cmd: 'notify_timed', value: { condition: 'in_hand', press: 'allow', ...ANSWERED }, evidence: SIMULATOR_EVIDENCE }), { labels: SIMULATOR_LABELS, row: 'S11', part: 'in_hand' });
  assert.equal(table(render([sim])).S11.answer, 'Not checked');
});

test('a round that ended without one of the two actions shows its word and no time', () => {
  for (const action of ['opened', 'dismissed', 'none']) {
    const value = { action, seconds_post_to_answer: action === 'none' ? null : 7.5 };
    const waited = table(render([round(value)])).S11.answer;
    const timely = table(render([timed('locked', value)])).S11.answer;
    assert.match(waited, new RegExp(`^answer: ${action};`), action);
    assert.match(timely, new RegExp(`^locked: ${action};`), action);
    for (const given of [waited, timely]) assert.doesNotMatch(given, /\d s\b|7\.5/, action);
  }
});

/** One line for S17, as the runner answers it. */
const s17 = (cmd, part, value, more = {}) => buildLine(answer({ cmd, value, rseq: nextRseq(), ...more }), { labels: COUNTING_LABELS, row: 'S17', part });
const surfaceRead = (surface, value = {}, more) => s17('surface_read', surface, { surface, present: true, node_count: 41, button_count: 4, owned_by: 'springboard', closed: true, ...value }, more);
const surfaceTouch = (surface, value = {}, more) => s17('surface_touch', surface, { surface, changed: true, closed: true, ...value }, more);
const SURFACES = ['permission_alert', 'notification_banner', 'notification_center', 'share_sheet', 'control_center', 'keyboard'];
const PRESSED = { signin_pressed: 'continue', calendar_pressed: 'deny', alert_dismissed_unasked: true, default_handler: 'returned', handler_switch: 'returned', closed: true };

test('S17 shows for each surface whether it was there, its counts, and whether the touch changed it', () => {
  const lines = [...SURFACES.flatMap((surface) => [surfaceRead(surface), surfaceTouch(surface)]), s17('interruption_auto_press', 'auto_press', PRESSED)];
  const { answer: given } = table(render(lines)).S17;
  for (const surface of SURFACES) {
    assert.match(given, new RegExp(`${surface}: present, 41 nodes, 4 buttons, in the tree of springboard, the touch changed it(?:;|$)`), surface);
  }
  assert.doesNotMatch(given, /Not checked/);
  const other = table(render([surfaceRead('share_sheet', { present: false, node_count: 0, button_count: 0, owned_by: 'other' }), surfaceTouch('share_sheet', { changed: false })])).S17.answer;
  assert.match(other, /share_sheet: not in any tree, the touch did not change it/);
  const sim = buildLine(answer({ cmd: 'surface_read', value: { surface: 'keyboard', present: true }, evidence: SIMULATOR_EVIDENCE }), { labels: SIMULATOR_LABELS, row: 'S17', part: 'keyboard' });
  assert.equal(table(render([sim])).S17.answer, 'Not checked');
});

test('a control that is not there is named as absent, and is no touch that did nothing', () => {
  const absent = surfaceTouch('control_center', { changed: false }, { detail: 'control_absent' });
  const { answer: given } = table(render([surfaceRead('control_center'), absent])).S17;
  assert.match(given, /control_center: present, 41 nodes, 4 buttons, in the tree of springboard, nothing to touch, control_absent/);
  assert.doesNotMatch(given, /did not change|control_center:[^;]*\bno\b/);
});

test('a surface that was only read, or only touched, says what is missing', () => {
  const { answer: given } = table(render([surfaceRead('keyboard', { owned_by: 'fixture' }), surfaceTouch('share_sheet')])).S17;
  assert.match(given, /keyboard: present, 41 nodes, 4 buttons, in the tree of fixture, touch Not checked/);
  assert.match(given, /share_sheet: reading Not checked, the touch changed it/);
  assert.match(given, /Not checked: permission_alert, notification_banner, notification_center, control_center, auto_press/);
});

test('a surface that stayed open says so', () => {
  const { answer: given } = table(render([surfaceRead('notification_center', { closed: false })])).S17;
  assert.match(given, /notification_center: present, 41 nodes, 4 buttons, in the tree of springboard, stayed open/);
});

test('S17 names the button that XCTest pressed by itself on each of the two alerts, or none', () => {
  const given = (value, more) => table(render([s17('interruption_auto_press', 'auto_press', { ...PRESSED, ...value }, more)])).S17.answer;
  assert.match(given({}), /auto_press: with its handler on XCTest pressed continue on the sign-in alert and deny on the calendar prompt/);
  assert.match(given({ signin_pressed: 'none', calendar_pressed: 'none', alert_dismissed_unasked: false }), /pressed none on the sign-in alert and none on the calendar prompt/);
  const half = s17('interruption_auto_press', 'auto_press', { ...PRESSED, calendar_pressed: undefined }, { status: 'error', detail: 'no_calendar_prompt' });
  assert.equal(table(render([half])).S17.answer, 'Not checked');
  assert.match(table(render([half])).S17.otherWay, /no_calendar_prompt.*signin_pressed continue/);
});

/** One line for S3, as the runner answers it. The answer of a command has the id of its steps. */
const s3 = (cmd, part, value, more = {}) => buildLine(answer({ cmd, value, rseq: nextRseq(), ...more }), { labels: COUNTING_LABELS, row: 'S3', part });
const step = (progress, more) => s3('evidence', progress.startsWith('cycle_') ? 'cycle' : 'volume_buttons', { progress }, { id: 9, ...more });
const cycles = (value, more) => s3('session_cycle', 'cycle', { times: 10, survived: 10, reads_after: 10, ...value }, { id: 9, ...more });
const lifetime = (lines) => /^- Session lifetime \(S3\): (.*)$/m.exec(render(lines))[1];

test('the session is opened and closed for each task when it came back ten times out of ten, with a read after each', () => {
  const lines = [step('cycle_1'), step('cycle_10'), cycles()];
  assert.match(lifetime(lines), /^open and close per task/);
  assert.match(table(render(lines)).S3.answer, /^cycle: closed and opened again 10 times, survived 10, read after 10;/);
  assert.doesNotMatch(render(lines), /cycle_1/, 'the steps of a command that came to its end');
  assert.match(lifetime([cycles({ times: 12, survived: 12, reads_after: 12 })]), /^open and close per task/);
});

test('the session stays open while FSB is on when no call closes and reopens it', () => {
  const none = cycles({ survived: undefined, reads_after: undefined }, { status: 'no_call_found', detail: 'raised:NSInternalInconsistencyException' });
  assert.match(lifetime([none]), /^Always open while FSB is on/);
  assert.match(table(render([none])).S3.answer, /cycle: no call found, raised:NSInternalInconsistencyException/);
});

test('the session stays open while FSB is on when it came back fewer times than it was closed, or could not read afterwards', () => {
  for (const value of [{ survived: 9 }, { reads_after: 9 }, { survived: 0, reads_after: 0 }]) assert.match(lifetime([cycles(value)]), /^Always open while FSB is on/, JSON.stringify(value));
});

test('the session stays open while FSB is on when the runner ended in a cycle, and the table names the step', () => {
  const lines = ['cycle_1', 'cycle_2', 'cycle_3'].map((progress) => step(progress));
  assert.match(lifetime(lines), /^Always open while FSB is on/);
  const { answer: given } = table(render(lines)).S3;
  assert.match(given, /^cycle: the runner ended in the step cycle_3;/);
  assert.doesNotMatch(given, /cycle_1|cycle_2/);
  // The harness writes that no answer came. That is no answer of the runner's.
  const given3 = buildMacLine({ id: 9, run: lines[0].run, cmd: 'session_cycle', source: 'mac', status: 'error', detail: 'no_answer', row: 'S3', part: 'cycle' }, { lines: [buildLine(hello(), { labels: COUNTING_LABELS })] });
  assert.match(lifetime([...lines, given3]), /^Always open while FSB is on/);
});

test('the session lifetime is Not checked from no line, from a simulator, from a run that counts for nothing, and from one that was broken off', () => {
  assert.equal(lifetime([]), 'Not checked');
  const simulator = (value, status) => buildLine(answer({ cmd: 'session_cycle', value, status, rseq: nextRseq(), evidence: SIMULATOR_EVIDENCE }), { labels: SIMULATOR_LABELS, row: 'S3', part: 'cycle' });
  assert.equal(lifetime([simulator({ times: 10, survived: 10, reads_after: 10 }, 'value')]), 'Not checked');
  assert.equal(lifetime([simulator({ times: 10 }, 'no_call_found')]), 'Not checked');
  const withCable = (line) => ({ ...line, evidence: { ...line.evidence, cable: 'attached' } });
  assert.equal(lifetime([withCable(cycles())]), 'Not checked');
  assert.equal(lifetime([withCable(step('cycle_4'))]), 'Not checked');
  assert.equal(lifetime([step('cycle_1'), cycles({}, { status: 'error', detail: 'stopped' })]), 'Not checked', 'the harness asked for the end');
  for (const times of [5, 9]) assert.equal(lifetime([cycles({ times, survived: times, reads_after: times })]), 'Not checked', `${times} of ${times} are too few to tell`);
  assert.equal(lifetime([step('armed'), step('fired')]), 'Not checked', 'the steps of another command');
});

test('of two tries the later one names the session lifetime', () => {
  const again = { run: '1b2c3d4e', id: 12 };
  assert.match(lifetime([step('cycle_4'), step('cycle_1', again), cycles({}, again)]), /^open and close per task/);
  assert.match(lifetime([cycles(), step('cycle_4', again)]), /^Always open while FSB is on/);
});

test('S3 shows the calls of the session and what the volume buttons did to it, and asks the owner for two parts', () => {
  const probed = s3('session_probe', 'probe', { shared_session: 'returned', invalidation_handler: 'returned', background_assertion: 'denied', automation_mode: 'returned', device_automation_mode: 'missing' });
  const watched = (value) => s3('invalidation_watch', 'volume_buttons', { seconds: 120, ...value }, { id: 11 });
  const given = (...lines) => table(render(lines)).S3.answer;
  assert.match(given(probed), /probe: shared session returned, invalidation handler returned, background assertion denied, automation mode returned, device automation mode missing/);
  assert.match(given(step('armed', { id: 11 }), watched({ fired: true, seconds_to_fire: 14.21, can_read_after: false })), /^volume_buttons: the session ended after 14\.21 s, and no read worked afterwards;/);
  assert.match(given(watched({ fired: false, can_read_after: true })), /volume_buttons: the session did not end within 120 s, and a read worked afterwards/);
  assert.match(given(step('armed', { id: 11 }), step('fired', { id: 11 })), /^volume_buttons: the runner ended in the step fired;/);
  const text = render([probed]);
  assert.match(table(text).S3.answer, /Not checked: cycle, volume_buttons$/);
  assert.match(detailsOf(text, 'S3'), /- banner: Not checked\n- by_hand: Not checked/);
  const seen = (part, value) => buildMacLine({ cmd: 'observe', source: 'owner', status: 'value', row: 'S3', part, value }, { lines: [probed] });
  assert.match(detailsOf(render([probed, seen('banner', { seen: true }), seen('by_hand', { seen: false })]), 'S3'), /- banner: the owner saw, yes\n- by_hand: the owner saw, no/);
});

/** One line for S10, as the runner answers it. */
const s10 = (cmd, part, value, more = {}) => buildLine(answer({ cmd, value, rseq: nextRseq(), ...more }), { labels: COUNTING_LABELS, row: 'S10', part });
const LOCKED = { lock_signal: 'locked', signals: { lock_state: 'locked', blanked_screen: 'locked', protected_data: 'unlocked', cover_sheet: 'unknown' } };
const OPEN = { lock_signal: 'unlocked', signals: { lock_state: 'unlocked', blanked_screen: 'unlocked', protected_data: 'unlocked', cover_sheet: 'unlocked' } };
const pressedLock = (value = {}, more) => s10('lock_now', 'lock', { ...LOCKED, reached: true, seconds: 1.52, first_signal: 'lock_state', protected_data_notified: false, ...value }, more);

test('S10 shows which lock signal was seen beside each reading', () => {
  const lines = [
    s10('lock_probe', 'signal', { ...OPEN, timeout_s: 120, user_presence: 'supported' }),
    pressedLock(),
    s10('lock_probe', 'signal', { ...LOCKED, until: 'locked', timeout_s: 120, reached: true, seconds: 3.3, first_signal: 'blanked_screen', protected_data_notified: true }),
    s10('read_while_locked', 'read_locked', { ...LOCKED, springboard_nodes: 272, app_nodes: null }),
    s10('wake', 'wake', { ...LOCKED, nodes_before: 272, nodes_after: 168, user_present: 'returned', woke_by: 'home' }),
  ];
  const { answer: given } = table(render(lines)).S10;
  const told = 'lock_state locked, blanked_screen locked, protected_data unlocked, cover_sheet unknown';
  assert.match(given, /^signal: unlocked: lock_state unlocked, blanked_screen unlocked, protected_data unlocked, cover_sheet unlocked, user presence supported; /);
  assert.ok(given.includes(`; lock: locked after 1.52 s, first by lock_state: ${told}; `), given);
  assert.ok(given.includes(`; signal: locked after 3.3 s, first by blanked_screen: ${told}, and iOS said so of protected data; `), given);
  assert.ok(given.includes('; read_locked: SpringBoard 272 nodes, the app not readable, locked by lock_state and blanked_screen; '), given);
  assert.ok(given.endsWith('; wake: woken by home, SpringBoard 272 nodes before and 168 nodes after, simulateUserPresent returned, locked by lock_state and blanked_screen'), given);
  assert.match(detailsOf(render(lines), 'S10'), /- display_woke: Not checked/);
});

test('a phone that gives no lock signal is read all the same, and the table says so', () => {
  const silent = { lock_signal: 'unknown', signals: OPEN.signals };
  const given = (...lines) => table(render(lines)).S10.answer;
  assert.match(given(s10('read_while_locked', 'read_locked', { ...silent, springboard_nodes: 120, app_nodes: 28 })), /read_locked: SpringBoard 120 nodes, the app 28 nodes, no lock signal/);
  assert.match(given(s10('wake', 'wake', { ...silent, nodes_before: null, nodes_after: 168, user_present: 'missing', woke_by: 'unknown' })), /wake: not told whether it woke, SpringBoard not readable before and 168 nodes after, simulateUserPresent missing, no lock signal/);
  assert.match(given(s10('lock_probe', 'signal', { ...silent, until: 'locked', timeout_s: 600, reached: false, seconds: null, first_signal: null })), /signal: not locked within 600 s: lock_state unlocked/);
  // An open Notification Center reads as locked by these two.
  const unproven = { ...silent, signals: { ...OPEN.signals, lock_state: 'locked', cover_sheet: 'locked' } };
  assert.match(given(s10('read_while_locked', 'read_locked', { ...unproven, springboard_nodes: 224, app_nodes: 32 })), /the app 32 nodes, not sure to be locked, because only lock_state and cover_sheet said so/);
  assert.match(given(s10('lock_probe', 'signal', { ...unproven, until: 'locked', timeout_s: 600, reached: false, seconds: null, first_signal: 'lock_state' })),
    /signal: not sure to be locked, because only lock_state and cover_sheet said so within 600 s, first by lock_state: lock_state locked/);
  assert.match(given(pressedLock({ ...silent, reached: false, seconds: null, first_signal: null })), /lock: no lock signal came after the press: lock_state unlocked/);
  const refused = s10('read_while_locked', 'read_locked', OPEN, { status: 'error', detail: 'not_locked' });
  assert.match(given(refused), /^Not checked$/);
  assert.match(table(render([refused])).S10.otherWay, /read_locked: error, not_locked/);
});

test('what the owner saw or the Mac read stands under every row in plain values, also in the rows with words of their own', () => {
  const lines = [{ ...buildLine(hello(), { labels: COUNTING_LABELS }), row: 'meta' }];
  for (const { id } of ROWS) {
    for (const [source, how] of [['owner', 'the owner saw'], ['mac', 'read on the Mac']]) {
      for (const [value, words] of [[{}, 'answered'], [{ count: 1 }, 'count 1']]) {
        const seen = buildMacLine({ cmd: 'observe', source, status: 'value', row: id, part: 'seen', value }, { lines });
        const row = table(render([...lines, seen]))[id];
        assert.equal(row.otherWay, `${how}: seen: ${words}`, id);
        assert.equal(row.answer, 'Not checked', id);
      }
    }
  }
});

test('a command that a script files under the row of another is shown in plain values, and hides no answer', () => {
  for (const [row, part] of [['S5', 'safari'], ['S6', 'same_key'], ['S9', 'cost'], ['S16', 'front_app']]) {
    const other = buildLine(answer({ cmd: 'evidence', value: {} }), { labels: COUNTING_LABELS, row, part });
    if (row !== 'S9') assert.match(table(render([other]))[row].answer, new RegExp(`^${part}: answered`), row);
    assert.match(detailsOf(render([other]), row), new RegExp(`- ${part}: answered`), row);
  }
  const eager = { target: 'fixture:eager', durations_ms: [3100] };
  const after = buildLine(answer({ cmd: 'evidence', value: {}, rseq: 6 }), { labels: COUNTING_LABELS, row: 'S9', part: 'cost' });
  assert.match(table(render([read(eager), shots({}, { rseq: 5 }), after])).S9.answer, /png screenshot median 95 ms, public full read median 3100 ms/);
});

/** The line for one series of twenty, which counts. */
const series = (gesture, target, route = 'public', landed = 20, more = {}, labels = COUNTING_LABELS) => buildLine(answer({
  rseq: nextRseq(), value: { gesture, target, route, times: 20, landed, mean_ms: 351.2, max_ms: 402.8, max_proof_ms: 96.4 }, ...more,
}), { labels, row: 'S7', part: route === 'private' ? `${gesture}_private` : gesture });
const TARGETS = ['uikit_button', 'swiftui_row', 'safari_link', 'keyboard_key'];
/** One pair of gesture and route on the four targets. `landed` names the targets that did not get all twenty. */
const onAllFour = (gesture, route = 'public', landed = {}) => TARGETS.map((target) => series(gesture, target, route, landed[target] ?? 20));
/** The line of the details that answers D-21. */
const tapPath = (lines) => detailsOf(render(lines), 'S7').split('\n').find((line) => line.startsWith('- one tap path, 20 of 20 on all four targets: '))?.split(': ')[1];

test('S7 shows landed of times for each gesture, target and route, and names what nobody took', () => {
  const lines = [series('tap_element', 'uikit_button'), series('tap_point', 'keyboard_key', 'public', 18), series('swipe', 'swipe_target', 'public', 0)];
  const cells = cellsOf(detailsOf(render(lines), 'S7'));
  const cell = (gesture, target, route) => cells.find(([one, on, by]) => one === gesture && on === target && by === route)?.slice(3);
  assert.deepEqual(cell('tap_element', 'uikit_button', 'public'), ['20 of 20', '351 ms', '403 ms', '96 ms']);
  assert.equal(cell('tap_point', 'keyboard_key', 'public')[0], '18 of 20');
  assert.equal(cell('swipe', 'swipe_target', 'public')[0], '0 of 20');
  for (const [gesture, { targets, routes }] of Object.entries(GESTURES)) {
    for (const target of targets) {
      for (const route of routes) {
        const isTaken = lines.some(({ value }) => value.gesture === gesture && value.target === target && value.route === route);
        if (!isTaken) assert.equal(cell(gesture, target, route)?.[0], 'Not checked', `${gesture} ${target} ${route}`);
      }
    }
  }
  const { answer: given } = table(render(lines)).S7;
  assert.match(given, /tap_element on uikit_button by the public call: landed 20 of 20/);
  assert.match(given, /Not checked: .*long_press/);
});

test('S7 shows the later series of one cell, and what a call that is not there answered', () => {
  const again = [series('swipe', 'swipe_target', 'public', 20), series('swipe', 'swipe_target', 'public', 11)];
  assert.match(detailsOf(render(again), 'S7'), /\| swipe \| swipe_target \| public \| 11 of 20 \|/);
  const failed = series('swipe', 'swipe_target', 'public', 20, { status: 'error', detail: 'interrupted', value: { gesture: 'swipe', target: 'swipe_target', route: 'public', times: 20 } });
  const text = render([...again, failed]);
  assert.match(detailsOf(text, 'S7'), /\| 11 of 20 \|/, 'a series that could not be made took the place of a count');
  assert.match(table(text).S7.otherWay, /error, interrupted/);
});

test('the bar of S7 is 20 of 20 on the four targets of D-21', () => {
  assert.deepEqual(S7_BAR, { landed: 20, times: 20, targets: TARGETS });
  assert.deepEqual(GESTURES.tap_element.targets, TARGETS);
  assert.deepEqual(GESTURES.tap_point.targets, TARGETS);
});

test('one tap path holds when one pair of gesture and route landed 20 of 20 on all four targets, and it is named', () => {
  assert.equal(tapPath(onAllFour('tap_element')), 'yes, tap_element by the public call');
  assert.match(table(render(onAllFour('tap_element'))).S7.answer, /one tap path, 20 of 20 on all four targets: yes, tap_element by the public call/);
  const oneOfTwo = [...onAllFour('tap_element', 'public', { safari_link: 19 }), ...onAllFour('tap_point')];
  assert.equal(tapPath(oneOfTwo), 'yes, tap_point by the public call');
});

test('two gestures that share the four targets are no tap path', () => {
  const shared = [...onAllFour('tap_element').slice(0, 3), series('tap_point', 'keyboard_key')];
  assert.equal(tapPath(shared), 'Not checked');
  const routes = [...onAllFour('tap_point').slice(0, 2), ...onAllFour('tap_point', 'private').slice(2)];
  assert.equal(tapPath(routes), 'Not checked', 'two routes shared the targets');
});

test('two gestures that each miss on another target are no tap path either', () => {
  const each = [...onAllFour('tap_element', 'public', { safari_link: 19 }), ...onAllFour('tap_point', 'public', { swiftui_row: 12 })];
  assert.equal(tapPath(each), 'no');
  assert.match(table(render(each)).S7.answer, /one tap path, 20 of 20 on all four targets: no/);
});

test('a tap path is not told from lines that do not count, from shorter series, or from a call that is not there', () => {
  const [first, ...rest] = onAllFour('tap_element');
  const attached = series('tap_element', 'uikit_button', 'public', 20, {}, { ...COUNTING_LABELS, cable: 'attached' });
  assert.equal(tapPath([attached, ...rest]), 'Not checked');
  const short = buildLine(answer({ rseq: nextRseq(), value: { ...first.value, times: 5, landed: 5 } }), { labels: COUNTING_LABELS, row: 'S7', part: 'tap_element' });
  assert.equal(tapPath([short, ...rest]), 'no', 'five of five passed for twenty of twenty');
  const missing = TARGETS.map((target) => series('tap_point', target, 'private', 0, { status: 'probe_missing', detail: 'XCPointerEventPath', value: { gesture: 'tap_point', target, route: 'private', times: 20 } }));
  assert.equal(tapPath(missing), 'Not checked', 'a call that is not there was taken for one that misses');
  assert.equal(tapPath([]), 'Not checked');
});

test('a line under S7 that is no series is shown in plain values', () => {
  const other = buildLine(answer({ cmd: 'evidence', value: {} }), { labels: COUNTING_LABELS, row: 'S7', part: 'swipe' });
  const text = render([other]);
  assert.match(table(text).S7.answer, /swipe: answered/);
  assert.match(detailsOf(text, 'S7'), /- swipe: answered/);
});

/** The answer to one press of a key, which counts. */
const press = (key, value, more = {}) => buildLine(answer({
  rseq: nextRseq(), cmd: 'press_key', value: { key, ...value }, ...more,
}), { labels: COUNTING_LABELS, row: 'S7', part: key === 'lock' ? 'lock' : `key_${key}` });
/** The line below S7's table for one part. */
const partOf = (lines, part) => detailsOf(render(lines), 'S7').split('\n').find((line) => line.startsWith(`- ${part}: `))?.slice(part.length + 4);

test('S7 has a cell for each key and for the path, and names what nobody took', () => {
  const taken = [press('home', { landed: 1, proof: 'springboard_front' }), press('tab', { landed: 0, proof: 'field_length' })];
  assert.match(partOf(taken, 'key_home'), /^landed, seen by springboard_front \(/);
  assert.match(partOf(taken, 'key_tab'), /^not landed, looked for by field_length \(/);
  assert.equal(KEYS.length, 15);
  const cells = [...KEYS.filter((key) => !['home', 'tab', 'lock'].includes(key)).map((key) => `key_${key}`), 'lock', 'multi_point_path'];
  for (const part of cells) assert.equal(partOf(taken, part), 'Not checked', part);
  assert.match(table(render(taken)).S7.answer, /key_home: landed.*Not checked: .*key_volume_up/);
});

test('a key whose effect the runner cannot see is sent and never landed', () => {
  for (const landed of [0, 1]) {
    const lines = [press('volume_up', { landed, proof: 'none' })];
    assert.match(partOf(lines, 'key_volume_up'), /^sent, effect not seen \(/);
    assert.doesNotMatch(table(render(lines)).S7.answer, /key_volume_up: .*landed/);
  }
});

test('a key with no call for it is named, and is not taken for one that misses', () => {
  const line = press('camera', {}, { status: 'no_call_found', detail: 'no_such_button' });
  assert.match(partOf([line], 'key_camera'), /^no call found, no_such_button/);
});

test("the cell of the lock key is filled from plan 05's lock_now, and from nothing else", () => {
  const locked = (labels) => ({ ...pressedLock(), evidence: { ...pressedLock().evidence, ...labels } });
  const lines = [locked(COUNTING_LABELS)];
  assert.match(partOf(lines, 'lock'), /^locked after 1\.52 s, first by lock_state: .* \(iPhone18,1/);
  const { answer: given, evidence } = table(render(lines)).S7;
  assert.match(given, /lock: locked after 1\.52 s/);
  assert.match(evidence, /cable detached/);
  assert.equal(partOf([locked({ ...COUNTING_LABELS, cable: 'attached' })], 'lock'), 'Not checked');
  assert.equal(partOf([press('home', { landed: 1, proof: 'springboard_front' })], 'lock'), 'Not checked');
  // S2 has a part of the same name: the runner that lives through a locked phone.
  const lived = lifeLine('alive_sample', 'lock', 100);
  assert.match(table(render([lived])).S2.answer, /^lock: 1 of 1 samples answered;/);
  assert.equal(partOf([lived], 'lock'), 'Not checked', 'the part of another row');
});

test('S7 shows how many zones a path of several points went through, and the private calls in lines of their own', () => {
  const path = buildLine(answer({ rseq: nextRseq(), cmd: 'multi_point_path', value: { points: 5, zonesVisited: 4 } }), { labels: COUNTING_LABELS, row: 'S7', part: 'multi_point_path' });
  assert.match(partOf([path], 'multi_point_path'), /^went through 4 of 5 zones \(/);
  const text = detailsOf(render([series('long_press', 'long_press_target', 'private', 20)]), 'S7');
  assert.match(text, /\| long_press \| long_press_target \| private \| 20 of 20 \|/);
  assert.match(text, /\| long_press \| long_press_target \| public \| Not checked \|/);
  assert.equal(tapPath(onAllFour('tap_point', 'private')), 'yes, tap_point by the private call');
});

/** The line for one cell of S8, which counts. `script` can be the marker. */
const cell = (method, field, script, exact = true, { minutes = 45, age = 3600, part = 'late', labels = COUNTING_LABELS, ...more } = {}) => {
  const expected = checksum(script === 'marker' ? markerText('0a1b2c3d') : SCRIPTS[script]);
  return buildLine(answer({
    rseq: nextRseq(), cmd: 'type_cell', evidence: { ...RUNNER_EVIDENCE, minutes_since_restart: minutes, process_age_s: age },
    value: {
      field, script, method, exact, got_length: exact ? 40 : 38, got_scalars: exact ? 40 : 38, got_checksum: exact ? expected : checksum(''), expected_checksum: expected,
      autocorrect_changed: !exact, paste_prompt: method === 'paste' ? false : null, ms: 920.5, ...(script === 'marker' ? { marker: '0a1b2c3d' } : {}),
    }, ...more,
  }), { labels, row: 'S8', part });
};
/** S8's matrix of one window: the text of each cell by `field/script`, and the lines under it. Null when the window has none. */
function matrixOf(lines, window) {
  const text = detailsOf(render(lines), 'S8').trim();
  const block = text.split('\n\n').findIndex((part) => part.startsWith(`${window}:`));
  assert.notEqual(block, -1, `${window} is not named in\n${text}`);
  const parts = text.split('\n\n').slice(block);
  if (parts[0] === `${window}: Not checked`) return null;
  const [head, ...rows] = cellsOf(parts[1]);
  const cells = Object.fromEntries(rows.flatMap(([field, ...held]) => held.map((one, index) => [`${field}/${head[index + 1]}`, one])));
  return { cells, below: parts[2].split('\n') };
}
const [EARLY, BETWEEN, LATE, EIGHT_HOURS] = ['early', 'between', 'late', 'after_eight_hours'];

test('S8 has a matrix for each window, by the minutes since the restart and not by the name of the run', () => {
  const lines = [
    cell('xctest_text', 'plain', 'ascii', true, { minutes: 4, part: 'early' }),
    cell('key_taps', 'plain', 'ascii', true, { minutes: 11, part: 'early' }),
    cell('paste', 'plain', 'ascii', true, { minutes: 90, part: 'early' }),
  ];
  assert.equal(matrixOf(lines, EARLY).cells['plain/ascii'], 'xctest_text');
  assert.equal(matrixOf(lines, BETWEEN).cells['plain/ascii'], 'key_taps');
  assert.equal(matrixOf(lines, LATE).cells['plain/ascii'], 'paste');
  assert.equal(matrixOf(lines, EIGHT_HOURS), null);
  assert.deepEqual(Object.keys(matrixOf(lines, EARLY).cells), FIELDS.flatMap((field) => Object.keys(SCRIPTS).map((script) => `${field}/${script}`)));
});

test('an empty window reads Not checked, and so does a cell that nobody typed', () => {
  for (const window of [EARLY, BETWEEN, LATE, EIGHT_HOURS]) assert.equal(matrixOf([], window), null, window);
  assert.equal(table(render([])).S8.answer, 'Not checked');
  const { cells } = matrixOf([cell('paste', 'web', 'korean')], LATE);
  assert.equal(cells['web/korean'], 'paste');
  assert.equal(Object.values(cells).filter((held) => held === 'Not checked').length, 15);
});

test('a cell names the methods that were exact, or those that were not when none was', () => {
  const some = [cell('xctest_text', 'plain', 'emoji', false), cell('private_text', 'plain', 'emoji'), cell('paste', 'plain', 'emoji')];
  assert.equal(matrixOf(some, LATE).cells['plain/emoji'], 'private_text, paste');
  const none = METHODS.map((method) => cell(method, 'web', 'accented', false));
  assert.equal(matrixOf(none, LATE).cells['web/accented'], `not exact by ${METHODS.join(', ')}`);
  const again = [cell('xctest_text', 'plain', 'emoji'), cell('xctest_text', 'plain', 'emoji', false)];
  assert.equal(matrixOf(again, LATE).cells['plain/emoji'], 'not exact by xctest_text', 'the later line of a cell stands');
});

test('the run after eight hours is a matrix of its own, and neither window fills the other', () => {
  const night = { part: 'after_eight_hours', minutes: 700, age: 29_000 };
  const exactAtNight = [cell('xctest_text', 'plain', 'ascii', true, night), cell('xctest_text', 'plain', 'ascii', false)];
  assert.equal(matrixOf(exactAtNight, EIGHT_HOURS).cells['plain/ascii'], 'xctest_text');
  assert.equal(matrixOf(exactAtNight, LATE).cells['plain/ascii'], 'not exact by xctest_text');
  const exactLate = [cell('xctest_text', 'plain', 'ascii', false, night), cell('xctest_text', 'plain', 'ascii')];
  assert.equal(matrixOf(exactLate, EIGHT_HOURS).cells['plain/ascii'], 'not exact by xctest_text');
  assert.equal(matrixOf(exactLate, LATE).cells['plain/ascii'], 'xctest_text');
  assert.equal(matrixOf(exactAtNight.slice(0, 1), LATE), null);
  assert.equal(matrixOf([cell('xctest_text', 'plain', 'ascii', true, { ...night, age: 28_800 })], EIGHT_HOURS).cells['plain/ascii'], 'xctest_text', 'eight hours to the second');
  const young = [cell('xctest_text', 'plain', 'ascii', true, { ...night, age: 28_799 })];
  assert.equal(matrixOf(young, EIGHT_HOURS), null, 'a process that is younger than eight hours');
  assert.equal(matrixOf(young, LATE).cells['plain/ascii'], 'xctest_text');
});

test('one line names the cells that no method delivered, and the two secure ones have a line of their own', () => {
  const lines = [
    cell('xctest_text', 'web', 'accented', false), cell('paste', 'plain', 'ascii'),
    cell('xctest_text', 'secure', 'korean', false), cell('paste', 'secure', 'korean'), cell('xctest_text', 'secure', 'emoji', false),
  ];
  const { below } = matrixOf(lines, LATE);
  const none = below.filter((line) => line.startsWith('- exact by no method: '));
  assert.deepEqual(none, ['- exact by no method: web/accented, 12 Not checked']);
  const secure = below.filter((line) => line.includes('secure/korean'));
  assert.equal(secure.length, 1);
  assert.match(secure[0], /iOS drops typed Hangul and emoji in a secure field, and only a paste delivers them/);
  assert.match(secure[0], /secure\/korean: paste/);
  assert.match(secure[0], /secure\/emoji: not exact by xctest_text/);
  assert.ok(matrixOf([cell('paste', 'plain', 'ascii')], LATE).below.includes('- exact by no method: none, 15 Not checked'));
  const whole = FIELDS.flatMap((field) => Object.keys(SCRIPTS).map((script) => cell('paste', field, script)));
  assert.ok(matrixOf(whole, LATE).below.includes('- exact by no method: none'));
});

test('a cell whose time since the restart was not told is in none of the windows, and is named', () => {
  const lines = [cell('paste', 'plain', 'ascii', true, { minutes: null })];
  for (const window of [EARLY, BETWEEN, LATE, EIGHT_HOURS]) assert.equal(matrixOf(lines, window), null, window);
  assert.equal(matrixOf(lines, 'unknown').cells['plain/ascii'], 'paste');
  assert.equal(table(render(lines)).S8.answer, 'unknown: 1 of 16 exact, 15 Not checked; Not checked: early, late, after_eight_hours');
});

test('the marker for the log is in no matrix', () => {
  const marker = cell('xctest_text', 'secure', 'marker');
  assert.equal(matrixOf([marker], LATE), null);
  assert.doesNotMatch(Object.values(matrixOf([marker, cell('paste', 'plain', 'ascii')], LATE).cells).join(' '), /xctest_text/);
  assert.match(detailsOf(render([marker]), 'S8'), /the marker for the log was typed exactly/);
  assert.doesNotMatch(render([marker]), /0a1b2c3d/, 'the digits are for the search only');
});

test('a cell that could not be typed, and a call that is not there, are no text that arrived wrong', () => {
  const failed = cell('xctest_text', 'web', 'ascii', false, { status: 'error', detail: 'no_keyboard', value: { field: 'web', script: 'ascii', method: 'xctest_text' } });
  assert.equal(matrixOf([failed], LATE), null);
  assert.match(table(render([failed])).S8.otherWay, /error, no_keyboard, field web, script ascii, method xctest_text/);
  const missing = ['ascii', 'korean'].map((script) => cell('private_text', 'plain', script, false, { status: 'probe_missing', detail: 'initForTextInput', value: { field: 'plain', script, method: 'private_text' } }));
  assert.equal(matrixOf(missing, LATE), null);
  assert.match(detailsOf(render(missing), 'S8'), /private_text: probe missing, initForTextInput, in 2 cells/);
  const taps = cell('key_taps', 'plain', 'emoji', false, { detail: 'key_not_on_keyboard' });
  assert.equal(matrixOf([taps], LATE).cells['plain/emoji'], 'not exact by key_taps');
  assert.match(detailsOf(render([taps]), 'S8'), /key_taps: not exact, key_not_on_keyboard, in 1 cell\n/);
});

test('a run that was cut short says how many cells were never answered, in its one cell and below the matrix', () => {
  const early = { minutes: 4, part: 'early' };
  const cells = FIELDS.map((field) => cell('xctest_text', field, 'ascii', true, early));
  for (const script of ['accented', 'korean', 'emoji']) {
    for (const field of FIELDS) cells.push(cell('xctest_text', field, script, false, { ...early, status: 'error', detail: 'other_alert_open', value: { field, script, method: 'xctest_text' } }));
  }
  const closing = buildLine(answer({ rseq: nextRseq(), cmd: 'type_run', status: 'error', detail: 'other_alert_open', value: { methods: METHODS, marker: '0a1b2c3d' }, evidence: { ...RUNNER_EVIDENCE, minutes_since_restart: 9 } }), { labels: COUNTING_LABELS, row: 'S8', part: 'early' });
  const lines = [...cells, closing];
  assert.equal(table(render(lines)).S8.answer, 'early: 4 of 16 exact, 12 Not checked; Not checked: late, after_eight_hours');
  assert.ok(matrixOf(lines, EARLY).below.includes('- exact by no method: none, 12 Not checked'));
});

test('S8 says what counts only, how long each method took, and in its one cell how many of the sixteen were exact', () => {
  const attached = cell('xctest_text', 'plain', 'ascii', true, { labels: { ...COUNTING_LABELS, cable: 'attached' } });
  assert.equal(matrixOf([attached], LATE), null);
  const run = buildLine(answer({ rseq: nextRseq(), cmd: 'type_run', value: { methods: METHODS, marker: '0a1b2c3d', cells: 65, ms_per_method: { xctest_text: 52_934, paste: 93_439 } } }), { labels: COUNTING_LABELS, row: 'S8', part: 'late' });
  const lines = [cell('xctest_text', 'plain', 'ascii'), cell('xctest_text', 'web', 'ascii', false), run];
  assert.match(detailsOf(render(lines), 'S8'), /- late: 65 cells, xctest_text 53 s, paste 93 s/);
  assert.match(table(render(lines)).S8.answer, /^late: 1 of 16 exact, not exact web\/ascii, 14 Not checked; Not checked: early, after_eight_hours$/);
});

/** A line of S12 or of the pairing-code route, in the shape that counts unless `labels` or `evidence` says otherwise. */
const shareLine = (cmd, value, { labels, ...more } = {}) => buildLine(answer({ cmd, value, rseq: nextRseq(), ...more }), {
  labels: { ...COUNTING_LABELS, ...labels },
  ...(cmd === 'pairing_route' ? { row: 'S1', part: 'pairing_route' } : { row: 'S12', part: { share_probe: 'probe', share_file: 'file', share_key: 'key', loopback_test: 'loopback' }[cmd] }),
});
const shared = (cmd, direction, matched, more) => shareLine(cmd, { direction, matched }, more);
/** A file and a key in both directions. `broken` names one that did not match. */
const sharedBothWays = (broken, more) => ['share_file', 'share_key'].flatMap((cmd) => ['runner_to_app', 'app_to_runner'].map((direction) => shared(cmd, direction, `${cmd} ${direction}` !== broken, more)));
const loopback = (reached, more) => shareLine('loopback_test', { reached, runner_in_background: true, ms: reached ? 412.6 : null }, more);
const routed = (route, matched, more) => shareLine('pairing_route', { route, matched }, more);
const ON_SIMULATOR = { labels: SIMULATOR_LABELS, evidence: SIMULATOR_EVIDENCE };
const choiceOf = (name, lines) => new RegExp(`^- ${name} \\(S\\d+\\): (.*)$`, 'm').exec(render(lines))[1];

test('the sharing design is the shared group when a file and a key went both ways, and loopback or nothing when they did not', () => {
  const design = (...lines) => choiceOf('Sharing design', lines);
  assert.match(design(...sharedBothWays()), /^shared group\b/);
  assert.match(design(...sharedBothWays(), loopback(false)), /^shared group\b/, 'whatever the loopback says');
  for (const broken of ['share_file runner_to_app', 'share_file app_to_runner', 'share_key runner_to_app', 'share_key app_to_runner']) {
    assert.match(design(...sharedBothWays(broken), loopback(true)), /^Loopback\b/, broken);
    assert.match(design(...sharedBothWays(broken), loopback(false)), /^None\b/, broken);
    assert.equal(design(...sharedBothWays(broken)), 'Not checked', `${broken}, and no loopback line`);
  }
  for (let without = 0; without < 4; without += 1) {
    assert.equal(design(...sharedBothWays().toSpliced(without, 1), loopback(true)), 'Not checked', 'one of the four was not tried');
  }
  assert.match(design(...sharedBothWays('share_key app_to_runner'), shared('share_key', 'app_to_runner', true)), /^shared group\b/, 'the later of two tries');
  const failed = shareLine('share_key', { direction: 'app_to_runner' }, { status: 'error', detail: 'interrupted' });
  assert.equal(design(...sharedBothWays().slice(0, 3), failed, loopback(true)), 'Not checked', 'one that was interrupted says nothing');
  assert.equal(design(...sharedBothWays(null, ON_SIMULATOR), loopback(true, ON_SIMULATOR)), 'Not checked');
  assert.equal(design(...sharedBothWays(null, { labels: { build_variant: 'resigned' } })), 'Not checked', 'another build');
});

test('the pairing-code route is the first of shared, link and loopback that matched', () => {
  const route = (...lines) => choiceOf('Pairing-code route', lines);
  assert.match(route(routed('loopback', true), routed('shared', true)), /^shared\b/);
  assert.match(route(routed('shared', false), routed('loopback', true)), /^loopback\b/);
  assert.equal(route(), 'Not checked');
  assert.equal(route(routed('shared', false), routed('loopback', false)), 'Not checked');
  assert.equal(route(routed('loopback', true, ON_SIMULATOR)), 'Not checked');
});

test('S12 shows each direction by itself, and says which one nobody tried', () => {
  const given = (...lines) => table(render(lines)).S12.answer;
  const probed = shareLine('share_probe', { container_there: true, default_add_status: 0, shared_add_status: -34018 });
  assert.match(given(probed), /^probe: the App Group is there, a Keychain add works in the default group and fails with -34018 in the shared one; Not checked: file, key, loopback$/);
  assert.match(given(shared('share_file', 'runner_to_app', true)), /^file: from the runner to the app matched, from the app to the runner Not checked; Not checked: probe, key, loopback$/);
  assert.match(given(...sharedBothWays('share_key app_to_runner')), /key: from the runner to the app matched, from the app to the runner did not match/);
  const why = shared('share_file', 'runner_to_app', false, { detail: 'runner:no_container' });
  assert.match(given(why), /from the runner to the app did not match, runner:no_container/);
  assert.match(given(loopback(true)), /^loopback: the app reached the runner over loopback after 413 ms, with the runner in the background;/);
  assert.match(given(loopback(false, { detail: 'refused' })), /^loopback: the app did not reach the runner over loopback, refused;/);
  assert.match(table(render([routed('shared', false), routed('loopback', true)])).S1.answer, /^pairing_route: a token did not arrive by shared; pairing_route: a token arrived by loopback; Not checked: start, background$/);
});

test('S12 has a cell for the build that was signed again and one for the free Apple ID, each with its label', () => {
  assert.deepEqual(detailLines(render([]), 'S12'), ['signing', 'probe', 'file', 'key', 'loopback', 'resigned', 'resigned_free'].map((part) => `- ${part}: Not checked`));
  const again = sharedBothWays(null, { labels: { build_variant: 'resigned' } });
  const free = [shared('share_file', 'runner_to_app', false, { labels: { build_variant: 'resigned_free', cable: 'attached' }, detail: 'runner:no_container' })];
  const lines = [...again, ...free];
  assert.match(detailOf(lines, 'S12', 'resigned'), /^file: from the runner to the app matched, from the app to the runner matched; key: .* matched, .* matched \(icon, devicectl-install, cable detached, resigned build,/);
  assert.match(detailOf(lines, 'S12', 'resigned_free'), /^file: from the runner to the app did not match, runner:no_container, from the app to the runner Not checked \(icon, devicectl-install, cable attached, resigned_free build,/);
  assert.equal(table(render(lines)).S12.answer, 'Not checked', 'neither is the build that counts');
  const simulated = again.map((line) => ({ ...line, evidence: { ...line.evidence, environment: 'simulator' } }));
  assert.equal(detailOf(simulated, 'S12', 'resigned'), 'Not checked');
  const signed = buildMacLine({ cmd: 'mac:entitlements', source: 'mac', status: 'value', row: 'S12', part: 'signing' }, { lines: [buildLine(hello(), { labels: COUNTING_LABELS })], labels: COUNTING_LABELS });
  assert.match(detailOf([signed], 'S12', 'signing'), /^read on the Mac/);
});
