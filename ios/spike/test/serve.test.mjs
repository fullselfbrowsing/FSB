import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { appendFileSync, chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { contentKey } from '../harness/key.mjs';
import { EVIDENCE_FIELDS, appendResult, buildLine, buildMacLine, readResults, validateLine } from '../harness/results.mjs';
import { render } from '../harness/render.mjs';
import { APPLE_APPS, APP_KEYS, COMMANDS, CONDITIONS, LOCK_SIGNALS, PRESSES, SURFACES, THERMAL_STATES } from '../harness/rows.mjs';
import { DEFAULTS, UsageError, collect, pidFileOf, prepare, serve, stop } from '../harness/run.mjs';
import { TELLS } from '../harness/tells.mjs';
import { SCRIPTS, checksum, markerText } from '../harness/typing.mjs';
import { COUNTING_LABELS, RUNNER_EVIDENCE, answer, hello } from './lines.mjs';
import { optionsFor, pause, standInFor, startSitting, until } from './stand-in.mjs';

const runFile = fileURLToPath(new URL('../harness/run.mjs', import.meta.url));
const spike = fileURLToPath(new URL('..', import.meta.url));

/** The start that counts, and one that Xcode makes. Nobody waits this long: a hello ends the wait. */
const ICON = { wait: 'hello', launched_by: 'icon', cable: 'detached', timeout_s: 60, on_timeout: 'record' };
const XCODE = { ...ICON, launched_by: 'xcodebuild-test', cable: 'not_applicable' };
/** A wait that nobody answers. */
const missed = (more = {}) => ({ ...ICON, timeout_s: 1, ...more });

/** What a results file says, without what differs from run to run. */
const told = (lines) => lines.map((line) => [line.cmd, line.status, line.detail].filter(Boolean).join(' '));
const labelsOf = (line) => Object.fromEntries(Object.keys(COUNTING_LABELS).map((field) => [field, line.evidence[field]]));
const withCmd = (lines, cmd) => lines.filter((line) => line.cmd === cmd);
/** The lines without the Mac's own word for how a connection of a long run ended. */
const ofRunner = (lines) => lines.filter((line) => line.cmd !== 'mac:connection');

/** A cell of S8 that arrived as it was typed. */
const CELL = { field: 'plain', script: 'ascii', method: 'paste', exact: true, got_length: 40, got_scalars: 40, got_checksum: checksum(SCRIPTS.ascii), expected_checksum: checksum(SCRIPTS.ascii) };

function withFolder(body) {
  const folder = mkdtempSync(join(tmpdir(), 'spike-serve-'));
  const clean = () => rmSync(folder, { recursive: true, force: true });
  return Promise.resolve(body(folder)).finally(clean);
}

test('a plain run writes the hello and one line for each command, with the labels of its wait', async (t) => {
  const { launched_by, cable } = XCODE;
  const sitting = await startSitting(t, {
    sitting: 'rehearsal',
    script: [
      { wait: 'hello', launched_by, cable, timeout_s: 60 },
      { cmd: 'evidence' },
      { cmd: 'act_series', args: { gesture: 'tap_element', target: 'uikit_button', times: 1, route: 'public' }, part: 'tap' },
      { cmd: 'stop' },
    ],
  });
  const landed = { status: 'value', value: { gesture: 'tap_element', target: 'uikit_button', times: 1, route: 'public', landed: 1 } };
  const runner = await sitting.runner({ evidence: { start_method: 'xcodebuild' }, answers: { act_series: landed } }).dial();
  assert.equal(await sitting.code, 0);

  const lines = sitting.lines();
  assert.deepEqual(told(lines), ['hello value', 'evidence value', 'act_series value', 'stop value']);
  assert.deepEqual([lines[0].row, lines[0].part, lines[0].id], ['S1', 'start', null]);
  assert.deepEqual([lines[2].row, lines[2].part, lines[2].value.landed], ['S7', 'tap', 1]);
  assert.deepEqual(runner.received[1].args, { gesture: 'tap_element', target: 'uikit_button', times: 1, route: 'public' });
  for (const line of lines) {
    assert.deepEqual(Object.keys(line.evidence).sort(), [...EVIDENCE_FIELDS].sort());
    assert.equal(line.source, 'socket');
    assert.equal(line.run, runner.run);
    // The wait named neither the install method nor the build, so both come from the flags.
    assert.deepEqual(labelsOf(line), { launched_by, install_method: 'xcodebuild', cable, build_variant: 'default', sitting: 'rehearsal' });
  }
  assert.ok(!readFileSync(sitting.options.results, 'utf8').includes(runner.token));
});

test('the labels that a wait names go before those of the flags', async (t) => {
  const named = { install_method: 'xcodebuild', build_variant: 'resigned' };
  const sitting = await startSitting(t, { script: [{ ...ICON, ...named }, { cmd: 'evidence' }, { cmd: 'stop' }, missed(named)] });
  await sitting.runner().dial();
  assert.equal(await sitting.code, 0);
  const lines = sitting.lines();
  assert.deepEqual(told(lines), ['hello value', 'evidence value', 'stop value', 'hello error no_hello']);
  for (const line of lines) assert.deepEqual(labelsOf(line), { ...COUNTING_LABELS, ...named });
});

test('a step ends with the line of its own command, and the next is sent only then', async (t) => {
  const sitting = await startSitting(t, { script: [ICON, { cmd: 'type_run', part: 'early' }, { cmd: 'evidence' }] });
  let before;
  const runner = await sitting.runner({
    answers: {
      async type_run({ id }, runner) {
        for (let cell = 0; cell < 3; cell += 1) runner.send({ id, cmd: 'type_cell', value: CELL });
        await until(() => withCmd(sitting.lines(), 'type_cell').length === 3, 'three lines of cells');
        await pause(500);
        before = runner.names();
        return {};
      },
    },
  }).dial();
  assert.equal(await sitting.code, 0);
  assert.deepEqual(before, ['type_run'], 'the next command was sent before the step had ended');
  const lines = sitting.lines();
  assert.deepEqual(told(lines), ['hello value', 'type_cell value', 'type_cell value', 'type_cell value', 'type_run value', 'evidence value']);
  assert.deepEqual(lines.slice(1, 5).map((line) => [line.id, line.row, line.part]), Array(4).fill([lines[1].id, 'S8', 'early']));
  assert.deepEqual(runner.names(), ['type_run', 'evidence']);
});

test('the time of a step counts from its last line', async (t) => {
  const sitting = await startSitting(t, { script: [ICON, { cmd: 'type_run', timeout_s: 6 }] });
  await sitting.runner({
    answers: {
      async type_run({ id }, runner) {
        for (let cell = 0; cell < 8; cell += 1) {
          runner.send({ id, cmd: 'type_cell', value: CELL });
          await pause(1000);
        }
        return {};
      },
    },
  }).dial();
  assert.equal(await sitting.code, 0);
  assert.equal(told(sitting.lines()).at(-1), 'type_run value');
});

test('the rehearsal ends at the first silent, refused or failed step and names it', async (t) => {
  const cases = [
    [null, 'read_tree error no_answer', /^read_tree: no answer$/, { timeout_s: 1 }],
    [{ status: 'refused', detail: 'unknown_command' }, 'read_tree refused unknown_command', /read_tree.*refused/],
    [{ status: 'error', detail: 'xct_issue:1' }, 'read_tree error xct_issue:1', /read_tree.*error/],
  ];
  for (const [reply, last, said, more] of cases) {
    await t.test(last, async (inner) => {
      const sitting = await startSitting(inner, {
        sitting: 'rehearsal',
        script: [XCODE, { cmd: 'read_tree', ...more }, { cmd: 'evidence' }],
      });
      const runner = await sitting.runner({ evidence: { start_method: 'xcodebuild' }, answers: { read_tree: reply } }).dial();
      assert.equal(await sitting.code, 1);
      assert.equal(told(sitting.lines()).at(-1), last);
      assert.match(sitting.printed.at(-1), said);
      assert.deepEqual(runner.names(), ['read_tree']);
    });
  }
});

test('the rehearsal goes on after a status that the step expects', async (t) => {
  const sitting = await startSitting(t, {
    sitting: 'rehearsal',
    script: [XCODE, { cmd: 'read_tree', expect: ['refused'] }, { cmd: 'evidence' }],
  });
  await sitting.runner({ evidence: { start_method: 'xcodebuild' }, answers: { read_tree: { status: 'refused', detail: 'target' } } }).dial();
  assert.equal(await sitting.code, 0);
  assert.deepEqual(told(sitting.lines()), ['hello value', 'read_tree refused target', 'evidence value']);
});

test('the rehearsal ends at a wait with no hello, and writes no line for it', async (t) => {
  const sitting = await startSitting(t, { sitting: 'rehearsal', script: [{ ...XCODE, timeout_s: 1 }, { cmd: 'evidence' }] });
  assert.equal(await sitting.code, 1);
  assert.match(sitting.printed.at(-1), /xcodebuild-test.*no hello/);
  assert.deepEqual(sitting.lines(), []);
});

test('a sitting goes on after a silent step, to the next start and its commands', async (t) => {
  let second;
  const sitting = await startSitting(t, {
    script: [ICON, { cmd: 'invalidation_watch', part: 'buttons', timeout_s: 60 }, { tell: 'tap_icon' }, ICON, { cmd: 'evidence' }, { cmd: 'stop' }],
    lostAfterS: 1,
    onSay: async (sentence) => {
      if (sentence === TELLS.tap_icon) second = await sitting.runner().dial();
    },
  });
  const first = await sitting.runner({ answers: { invalidation_watch: null } }).dial();
  const { id } = await first.got('invalidation_watch');
  first.drop();
  assert.notEqual(await sitting.code, 0);
  const lines = sitting.lines();
  assert.deepEqual(told(lines), ['hello value', 'invalidation_watch error no_answer', 'hello value', 'evidence value', 'stop value']);
  assert.deepEqual([lines[1].run, lines[1].id, lines[1].source, lines[1].row, lines[1].part], [first.run, id, 'mac', 'S3', 'buttons']);
  assert.deepEqual(lines.slice(2).map((line) => line.run), Array(3).fill(second.run));
  assert.ok(sitting.said.includes(TELLS.tap_icon));
});

test('a sitting goes on after a missed start, with nothing sent to anybody up to the next wait', async (t) => {
  const five = Array.from({ length: 5 }, () => ({ cmd: 'evidence' }));
  const sitting = await startSitting(t, {
    script: [missed({ launched_by: 'devicectl-launch', cable: 'attached' }), ...five.slice(0, 3), { tell: 'tap_icon' }, ...five.slice(3), ICON, { cmd: 'read_tree' }],
  });
  await until(() => withCmd(sitting.lines(), 'evidence').length === 5, 'five lines that were not sent');
  const runner = await sitting.runner().dial();
  assert.notEqual(await sitting.code, 0);
  const lines = sitting.lines();
  assert.deepEqual(told(lines), ['hello error no_hello', ...Array(5).fill('evidence error not_sent'), 'hello value', 'read_tree value']);
  assert.deepEqual([lines[0].row, lines[0].part, lines[0].source, lines[0].run], ['S1', 'start', 'mac', null]);
  assert.deepEqual(labelsOf(lines[0]), { ...COUNTING_LABELS, launched_by: 'devicectl-launch', cable: 'attached' });
  assert.deepEqual(labelsOf(lines[6]), COUNTING_LABELS);
  assert.deepEqual(runner.names(), ['read_tree']);
  assert.deepEqual(sitting.said, [TELLS.sound_check, TELLS.tap_icon]);
});

test('a sitting takes a refused step for an answer', async (t) => {
  const sitting = await startSitting(t, { script: [ICON, { cmd: 'notify_authorize' }, { cmd: 'evidence' }] });
  await sitting.runner({ answers: { notify_authorize: { status: 'refused', detail: 'already_asked' } } }).dial();
  assert.equal(await sitting.code, 0);
  assert.deepEqual(told(sitting.lines()), ['hello value', 'notify_authorize refused already_asked', 'evidence value']);
});

test('a runner that drops and is soon back goes on under the labels of its start', async (t) => {
  const sitting = await startSitting(t, { script: [ICON, { cmd: 'read_series' }, { cmd: 'evidence' }], lostAfterS: 60 });
  const runner = await sitting.runner({
    answers: {
      async read_series(_command, runner) {
        runner.drop();
        await runner.dial();
        return {};
      },
    },
  }).dial();
  assert.equal(await sitting.code, 0);
  const lines = sitting.lines();
  assert.deepEqual(told(lines), ['hello value', 'hello value', 'read_series value', 'evidence value']);
  assert.deepEqual([lines[1].row, lines[1].part, lines[1].rseq], ['meta', 'reconnect', 1]);
  for (const line of lines) assert.deepEqual([line.run, labelsOf(line)], [runner.run, COUNTING_LABELS]);
});

test('a runner that stays away ends the step in hand, and the next step waits for it', async (t) => {
  const sitting = await startSitting(t, {
    script: [ICON, { cmd: 'read_series' }, { cmd: 'evidence' }, { cmd: 'start_report' }],
    lostAfterS: 1,
    returnAfterS: 60,
  });
  const runner = await sitting.runner({ answers: { read_series: null } }).dial();
  await runner.got('read_series');
  runner.drop();
  await until(() => told(sitting.lines()).includes('read_series error no_answer'), 'the end of the step in hand');
  await runner.dial();
  assert.notEqual(await sitting.code, 0);
  assert.deepEqual(told(sitting.lines()), ['hello value', 'read_series error no_answer', 'hello value', 'evidence value', 'start_report value']);
});

test('a runner that does not come back leaves not_sent lines up to the next wait', async (t) => {
  const sitting = await startSitting(t, {
    script: [ICON, { cmd: 'read_series' }, { cmd: 'evidence' }, { cmd: 'start_report' }, ICON, { cmd: 'read_tree' }],
    lostAfterS: 1,
    returnAfterS: 2,
  });
  const runner = await sitting.runner({ answers: { read_series: null } }).dial();
  await runner.got('read_series');
  runner.drop();
  await until(() => told(sitting.lines()).includes('start_report error not_sent'), 'the line of the last step');
  await sitting.runner().dial();
  assert.notEqual(await sitting.code, 0);
  assert.deepEqual(told(sitting.lines()), [
    'hello value', 'read_series error no_answer', 'evidence error not_sent', 'start_report error not_sent', 'hello value', 'read_tree value',
  ]);
});

test('a runner that comes back too late gets no command, and is ended before the next start', async (t) => {
  let sitting;
  let first;
  sitting = await startSitting(t, {
    script: [ICON, { cmd: 'read_series' }, { cmd: 'evidence' }, { tell: 'tap_icon' }, { cmd: 'start_report' }, ICON, { cmd: 'read_tree' }],
    lostAfterS: 1,
    returnAfterS: 1,
    onSay: async (sentence) => {
      if (sentence !== TELLS.tap_icon) return;
      await first.dial();
      await until(() => sitting.lines().some((line) => line.part === 'reconnect'), 'the reconnect');
    },
  });
  first = await sitting.runner({ answers: { read_series: null } }).dial();
  await first.got('read_series');
  first.drop();
  await until(() => first.stopped, 'the stop of the first runner');
  await sitting.runner().dial();
  assert.notEqual(await sitting.code, 0);
  assert.deepEqual(first.names(), ['read_series', 'stop']);
  assert.deepEqual(told(sitting.lines()), [
    'hello value', 'read_series error no_answer', 'evidence error not_sent', 'hello value', 'start_report error not_sent', 'stop value',
    'hello value', 'read_tree value',
  ]);
});

test('a runner that comes back after a missed start keeps its own labels, and is ended by the next step', async (t) => {
  let sitting;
  let first;
  sitting = await startSitting(t, {
    script: [ICON, { cmd: 'evidence' }, missed({ cable: 'attached' }), { tell: 'tap_icon' }, { cmd: 'read_tree' }],
    lostAfterS: 1,
    onSay: async (sentence) => {
      if (sentence !== TELLS.tap_icon) return;
      await first.dial();
      await until(() => sitting.lines().some((line) => line.part === 'reconnect'), 'the reconnect');
    },
  });
  // The step ends only when the harness has seen the drop, so the `wait` after it finds nobody.
  first = await sitting.runner({ answers: { evidence: null } }).dial();
  await first.got('evidence');
  first.drop();
  assert.notEqual(await sitting.code, 0);
  await until(() => first.names().includes('stop'), 'the stop of the first runner');
  assert.deepEqual(first.names(), ['evidence', 'stop']);
  const lines = sitting.lines();
  assert.deepEqual(told(lines).slice(0, 5), ['hello value', 'evidence error no_answer', 'hello error no_hello', 'hello value', 'read_tree error not_sent']);
  assert.deepEqual([lines[2].evidence.cable, lines[3].evidence.cable], ['attached', 'detached']);
});

test('after a command that may end the runner nobody waits for its return', async (t) => {
  for (const cmd of ['session_cycle', 'invalidation_watch']) {
    await t.test(cmd, async (inner) => {
      // Five minutes of waiting would outlast the test.
      const sitting = await startSitting(inner, { script: [ICON, { cmd }, { cmd: 'evidence' }, { cmd: 'stop' }], lostAfterS: 1, returnAfterS: 3600 });
      const runner = await sitting.runner({ answers: { [cmd]: null } }).dial();
      await runner.got(cmd);
      runner.drop();
      assert.notEqual(await sitting.code, 0);
      assert.deepEqual(told(sitting.lines()), ['hello value', `${cmd} error no_answer`, 'evidence error not_sent', 'stop error not_sent']);
    });
  }
});

test('a long run outlives a drop and ends with its own line', async (t) => {
  const sitting = await startSitting(t, { script: [ICON, { cmd: 'long_run', timeout_s: 600 }], lostAfterS: 1, returnAfterS: 1 });
  const runner = await sitting.runner({ answers: { long_run: null } }).dial();
  const { id } = await runner.got('long_run');
  runner.send({ id, cmd: 'alive_sample' });
  runner.drop();
  await pause(3000);
  await runner.dial();
  runner.send({ id, cmd: 'alive_sample' });
  runner.send({ id, cmd: 'long_run' });
  assert.equal(await sitting.code, 0);
  assert.deepEqual(told(ofRunner(sitting.lines())), ['hello value', 'alive_sample value', 'hello value', 'alive_sample value', 'long_run value']);
});

test('a long run ends when another runner has taken its place, and the script goes on with that one', async (t) => {
  const sitting = await startSitting(t, { script: [ICON, { cmd: 'long_run', timeout_s: 600 }, { cmd: 'storage_sample' }] });
  const night = await sitting.runner({ answers: { long_run: null } }).dial();
  const { id } = await night.got('long_run');
  night.send({ id, cmd: 'alive_sample' });
  night.drop();
  // The owner finds the runner gone and taps the icon. Only a process that has ended makes room for another one.
  const next = await sitting.runner().dial();
  await next.got('storage_sample');
  assert.equal(await sitting.code, 1);
  const lines = ofRunner(sitting.lines());
  assert.deepEqual(lines.map(({ run, cmd, status, detail }) => [run, cmd, status, detail]), [
    [night.run, 'hello', 'value', null], [night.run, 'alive_sample', 'value', null], [next.run, 'hello', 'value', null],
    [night.run, 'long_run', 'error', 'no_answer'], [next.run, 'storage_sample', 'value', null],
  ]);
  assert.ok(sitting.printed.includes('long_run: no answer, because another runner has taken its place'), sitting.printed.join('\n'));
  assert.deepEqual(next.names(), ['storage_sample'], 'the long run is not begun a second time');
});

test('a command that was lost with its connection is sent again under its id', async (t) => {
  for (const cmd of ['long_run', 'act_series']) {
    await t.test(cmd, async (inner) => {
      const sitting = await startSitting(inner, { script: [ICON, { cmd, timeout_s: 30 }] });
      const ids = [];
      const runner = await sitting.runner({
        answers: {
          async [cmd]({ id }, own) {
            ids.push(id);
            if (ids.length > 1) return {};
            own.received.pop(); // It went into a dead connection and never came.
            own.drop();
            await own.dial();
            return null;
          },
        },
      }).dial();
      assert.equal(await sitting.code, 0);
      assert.equal(ids[0], ids[1]);
      assert.deepEqual(told(ofRunner(sitting.lines())), ['hello value', 'hello value', `${cmd} value`]);
      assert.deepEqual(runner.names(), [cmd]);
    });
  }
});

test('the time of a step that is sent again counts from then', async (t) => {
  const sitting = await startSitting(t, { script: [ICON, { cmd: 'act_series', timeout_s: 14 }] });
  let isLost = true;
  const runner = await sitting.runner({
    answers: {
      async act_series(_command, own) {
        if (!isLost) {
          await pause(8000);
          return {};
        }
        isLost = false;
        own.received.pop(); // It went into a dead connection and never came.
        await pause(8000);
        own.drop();
        await own.dial();
        return null;
      },
    },
  }).dial();
  assert.equal(await sitting.code, 0);
  assert.deepEqual(told(sitting.lines()), ['hello value', 'hello value', 'act_series value']);
  assert.deepEqual(runner.names(), ['act_series']);
});

test('a command is not sent again to a runner that has lost its place', async (t) => {
  const sitting = await startSitting(t, { script: [ICON, { cmd: 'read_series', timeout_s: 8 }, { cmd: 'evidence' }] });
  const first = await sitting.runner({ answers: { read_series: null } }).dial();
  await first.got('read_series');
  await sitting.runner().dial();
  first.received = [];
  await first.dial();
  await until(() => first.stopped, 'the stop of the first runner');
  assert.deepEqual(first.names(), ['stop']);
  await sitting.runner().dial();
  assert.notEqual(await sitting.code, 0);
});

test('a line that a file beside this one holds is not written again', async (t) => {
  // The runner of the night cannot know that the last harness had its last line.
  const night = await startSitting(t, { script: [ICON, { cmd: 'long_run', part: 'long_run' }] });
  const runner = await night.runner().dial();
  assert.equal(await night.code, 0);
  const { deviceRoot, results } = night.options;
  const morning = await startSitting(t, { deviceRoot, results: join(deviceRoot, 'second-a.jsonl'), script: [{ ...ICON, allow_running: true }, { cmd: 'evidence' }] });
  await morning.takes(runner).dial();
  const [{ id }] = runner.received;
  runner.connection.sendJson(runner.sent[0]);
  runner.send({ id, cmd: 'alive_sample' });
  assert.equal(await morning.code, 0);
  assert.notEqual(results, morning.options.results);
  const lines = morning.lines();
  assert.deepEqual(told(lines).filter((text) => !text.startsWith('evidence')), ['hello value', 'alive_sample value']);
  assert.equal(withCmd(lines, 'alive_sample')[0].part, 'long_run');
});

const [EARLIER, NIGHT_RUN] = ['11111111', '22222222'];
/** One line as the runner's own file holds it, so many seconds after its start. */
const kept = (run, rseq, cmd, more = {}) => ({
  id: cmd === 'hello' ? null : 7, run, rseq, cmd, status: 'value', value: {}, detail: null, duration_ms: cmd === 'hello' ? null : 1, evidence: { ...RUNNER_EVIDENCE, process_age_s: rseq }, ...more,
});
const LONG = { hours: 8.25, ping_s: 25, sample_s: 300 };

/** A results folder and the runner's own file beside it. `bring` is one call of `collect`. */
function withJournal(journal, body) {
  return withFolder((folder) => {
    const [deviceRoot, file] = [join(folder, 'results'), join(folder, 'journal.jsonl')];
    const results = join(deviceRoot, 'unattended.jsonl');
    writeFileSync(file, journal.map((line) => (typeof line === 'string' ? line : JSON.stringify(line))).join('\n'));
    const put = (line, { name = 'unattended', labels = { ...COUNTING_LABELS, sitting: 'unattended' }, ...home } = {}) => (
      appendResult(join(deviceRoot, `${name}.jsonl`), buildLine(line, { labels, ...home }), { deviceRoot }));
    const printed = [];
    const bring = (into = results) => collect({ journal: file, results: into, deviceRoot, print: (text) => printed.push(text) });
    return body({ put, bring, printed, results, deviceRoot, lines: () => readResults(results) });
  });
}

test('collect brings the lines of a run that the results file lacks, and no line of another run with the same numbers', () => {
  const night = [
    kept(NIGHT_RUN, 0, 'hello'), kept(NIGHT_RUN, 1, 'storage_sample', { id: 5 }), kept(NIGHT_RUN, 2, 'alive_sample', { value: LONG }),
    kept(NIGHT_RUN, 3, 'hello'), kept(NIGHT_RUN, 4, 'alive_sample', { value: LONG }), kept(NIGHT_RUN, 5, 'evidence', { id: 8 }),
  ];
  const earlier = [kept(EARLIER, 0, 'hello'), kept(EARLIER, 1, 'evidence'), kept(EARLIER, 2, 'evidence'), kept(EARLIER, 4, 'evidence')];
  return withJournal([...earlier, ...night], ({ put, bring, lines }) => {
    put(night[0]);
    // The step gave this line another part than its command has.
    put(night[2], { row: 'S2', part: 'lock' });
    assert.equal(bring(), 0);
    const now = lines();
    assert.deepEqual(now.map(({ run, rseq, source }) => [run, rseq, source]), [
      [NIGHT_RUN, 0, 'socket'], [NIGHT_RUN, 2, 'socket'], [NIGHT_RUN, 1, 'journal'], [NIGHT_RUN, 3, 'journal'], [NIGHT_RUN, 4, 'journal'], [NIGHT_RUN, 5, 'journal'],
    ]);
    const brought = Object.fromEntries(now.slice(2).map((line) => [line.rseq, line]));
    assert.deepEqual([brought[4].row, brought[4].part], ['S2', 'lock'], 'from the line with the same run and id');
    assert.deepEqual([brought[1].row, brought[1].part], ['S2', 'storage'], 'from COMMANDS');
    assert.deepEqual([brought[3].cmd, brought[3].row, brought[3].part, brought[3].id], ['hello', 'meta', 'reconnect', null]);
    assert.deepEqual([brought[5].row, brought[5].part], ['meta', null]);
    for (const line of now) {
      assert.deepEqual(validateLine(line), []);
      assert.deepEqual(labelsOf(line), { ...COUNTING_LABELS, sitting: 'unattended' });
    }
    assert.equal(brought[4].evidence.process_age_s, 4, 'what the runner said of itself then');
    assert.equal(bring(), 0);
    assert.deepEqual(lines(), now, 'a second call changes nothing');
  });
});

test('collect gives each of several runs in one file what it lacks, under the labels of its own start, and nothing of a run that began in another file', () => {
  const [RESIGNED, EMBEDDED] = ['33333333', '44444444'];
  const runOf = (run) => [kept(run, 0, 'hello'), ...[1, 2, 3].map((rseq) => kept(run, rseq, 'evidence', { id: 20 + rseq }))];
  return withJournal([EARLIER, RESIGNED, EMBEDDED].flatMap(runOf), ({ put, bring, lines }) => {
    const labels = { [RESIGNED]: { ...COUNTING_LABELS, build_variant: 'resigned', sitting: 'second' }, [EMBEDDED]: { ...COUNTING_LABELS, cable: 'attached', build_variant: 'embedded', sitting: 'second' } };
    put(runOf(EARLIER)[0], { name: 'first-b' });
    // The second of the two holds the numbers that the first one lacks, and the other way round.
    for (const [run, there] of [[RESIGNED, [0, 3]], [EMBEDDED, [0, 1, 2]]]) for (const rseq of there) put(runOf(run)[rseq], { labels: labels[run] });
    assert.equal(bring(), 0);
    const now = lines();
    assert.deepEqual(now.slice(5).map(({ run, rseq, source }) => [run, rseq, source]), [[RESIGNED, 1, 'journal'], [RESIGNED, 2, 'journal'], [EMBEDDED, 3, 'journal']]);
    for (const line of now) assert.deepEqual(labelsOf(line), labels[line.run], `${line.run} ${line.rseq}`);
    assert.equal(bring(), 0);
    assert.deepEqual(lines(), now);
  });
});

test('collect leaves out what a file beside this one holds', () => {
  const night = [kept(NIGHT_RUN, 0, 'hello'), kept(NIGHT_RUN, 1, 'alive_sample', { value: LONG }), kept(NIGHT_RUN, 2, 'hello'), kept(NIGHT_RUN, 3, 'evidence', { id: 9 }), kept(NIGHT_RUN, 4, 'alive_sample', { value: LONG })];
  return withJournal(night, ({ put, bring, lines, deviceRoot }) => {
    put(night[0]);
    // In the morning the same runner met another harness.
    const morning = { name: 'second-a', labels: { ...COUNTING_LABELS, sitting: 'second' } };
    put(night[2], morning);
    put(night[3], morning);
    assert.equal(bring(), 0);
    assert.deepEqual(lines().map(({ rseq, part }) => [rseq, part]), [[0, 'start'], [1, 'long_run'], [4, 'long_run']]);
    assert.equal(bring(join(deviceRoot, 'second-a.jsonl')), 0);
    assert.equal(readResults(deviceRoot).length, 5, 'the other way round nothing is missing either');
  });
});

test('collect takes the place of a line whose command no answer came for from the line that says so', () => {
  const night = [kept(NIGHT_RUN, 0, 'hello'), kept(NIGHT_RUN, 1, 'alive_sample', { id: 12 })];
  return withJournal(night, ({ put, bring, lines, results, deviceRoot }) => {
    put(night[0]);
    appendResult(results, buildMacLine({ cmd: 'alive_sample', id: 12, run: NIGHT_RUN, row: 'S2', part: 'low_power', source: 'mac', status: 'error', detail: 'no_answer' }, { lines: lines() }), { deviceRoot });
    bring();
    const late = lines().at(-1);
    assert.deepEqual([late.source, late.part, late.status], ['journal', 'low_power', 'value']);
  });
});

test('collect goes past a line that was cut short, writes one that breaks the rules as an error, and counts again what the Mac counts', () => {
  const night = [
    kept(NIGHT_RUN, 0, 'hello'), '{"id":7,"run":"22222222","rseq":1,"cmd":"alive_sam', kept(NIGHT_RUN, 2, 'alive_sample', { value: { ...LONG, words: 'of another app' } }),
    kept(NIGHT_RUN, 3, 'type_cell', { value: { ...CELL, got_checksum: checksum('x') } }),
    kept(NIGHT_RUN, 4, 'web_content', { value: { target: 'safari', web_content_present: false }, detail: 'no_heading' }),
  ];
  return withJournal(night, ({ put, bring, printed, lines }) => {
    put(night[0]);
    put(kept(EARLIER, 0, 'hello'));
    assert.equal(bring(), 0);
    assert.deepEqual(told(lines()).slice(2), ['alive_sample error line_rejected', 'type_cell error checksum_mismatch', 'web_content value no_heading']);
    assert.deepEqual(lines()[2].value, {});
    const once = lines();
    bring();
    assert.deepEqual(lines(), once);
    assert.ok(!printed.join(' ').includes('of another app'));
  });
});

test('collect tells when it brings nothing because no run has its hello in the results file', () => {
  return withJournal([kept(EARLIER, 0, 'hello'), kept(EARLIER, 1, 'evidence')], ({ put, bring, printed, lines }) => {
    put(kept(NIGHT_RUN, 0, 'hello'));
    assert.equal(bring(), 0);
    assert.equal(lines().length, 1);
    assert.match(printed.join('\n'), /0 lines/);
    assert.match(printed.join('\n'), /1 run .*no hello/);
  });
});

test('collect needs two files that are there, and may not mix the phone with the simulator', () => withFolder((folder) => {
  const [journal, results] = [join(folder, 'journal.jsonl'), join(folder, 'results', 'unattended.jsonl')];
  const bring = (options) => () => collect({ journal, results, deviceRoot: join(folder, 'results'), print() {}, ...options });
  assert.throws(bring(), UsageError, 'no journal');
  writeFileSync(journal, '');
  assert.throws(bring(), UsageError, 'no results file');
  assert.throws(bring({ journal: undefined }), UsageError);
  const run = (...flags) => spawnSync(process.execPath, [runFile, 'collect', ...flags], { encoding: 'utf8' });
  assert.equal(run().status, 2);
  assert.equal(run('--journal', journal, '--results', results).status, 2);
}));

test('a late start is written under the wait it belongs to, and the present wait goes on', async (t) => {
  const sitting = await startSitting(t, {
    script: [{ ...ICON, cable: 'attached', timeout_s: 6 }, ICON, { cmd: 'evidence' }],
  });
  const startedAt = Date.now();
  await until(() => sitting.lines().length === 1, 'the end of the first wait');
  const late = await sitting.runner({ startedAt }).dial();
  await until(() => late.stopped, 'the stop of the late start');
  const next = await sitting.runner().dial();
  assert.equal(await sitting.code, 0);
  const lines = sitting.lines();
  assert.deepEqual(told(lines), ['hello error no_hello', 'hello value', 'stop value', 'hello value', 'evidence value']);
  assert.deepEqual(lines.slice(1).map((line) => [line.run, line.evidence.cable]), [
    [late.run, 'attached'], [late.run, 'attached'], [next.run, 'detached'], [next.run, 'detached'],
  ]);
  assert.deepEqual(late.names(), ['stop']);
});

test('the Mac writes down how each connection of a long run ended, and of no other command', async (t) => {
  const sitting = await startSitting(t, { script: [ICON, { cmd: 'sleep' }, { cmd: 'long_run', part: 'long_run', timeout_s: 60 }] });
  const runner = await sitting.runner({ answers: { sleep: null, long_run: null } }).dial();
  const sleeping = await runner.got('sleep');
  runner.drop();
  await until(() => runner.connection === null, 'the end of the connection');
  await runner.dial();
  runner.send({ id: sleeping.id, cmd: 'sleep' });
  const { id } = await runner.got('long_run');
  runner.send({ id, cmd: 'alive_sample', value: LONG });
  runner.drop();
  await until(() => withCmd(sitting.lines(), 'mac:connection').length === 1, 'the line of the Mac');
  await runner.dial();
  runner.send({ id, cmd: 'long_run', value: { ...LONG, ended_by: 'schedule' } });
  assert.equal(await sitting.code, 0);
  const ends = withCmd(sitting.lines(), 'mac:connection');
  assert.deepEqual(ends.map((line) => [line.source, line.status, line.detail, line.id, line.run, line.row, line.part]), [['mac', 'value', 'closed', id, runner.run, 'S2', 'long_run']]);
  assert.deepEqual(validateLine(ends[0]), []);
});

test('a start of another kind does not end a wait', async (t) => {
  const sitting = await startSitting(t, { script: [missed(), XCODE, { cmd: 'evidence' }] });
  await until(() => sitting.lines().length === 1, 'the end of the first wait');
  const icon = await sitting.runner().dial();
  await until(() => icon.stopped, 'the stop of the icon start');
  const xcode = await sitting.runner({ evidence: { start_method: 'xcodebuild' } }).dial();
  assert.equal(await sitting.code, 0);
  const starts = withCmd(sitting.lines(), 'hello').slice(1);
  assert.deepEqual(starts.map((line) => [line.run, line.evidence.launched_by]), [[icon.run, 'icon'], [xcode.run, 'xcodebuild-test']]);
});

test('a runner older than the harness is sent stop and not written', async (t) => {
  const sitting = await startSitting(t, { script: [ICON, { cmd: 'evidence' }] });
  const old = await sitting.runner({ startedAt: Date.now() - 3_600_000 }).dial();
  await until(() => old.stopped, 'the stop of the old runner');
  const fresh = await sitting.runner().dial();
  assert.equal(await sitting.code, 0);
  assert.ok(sitting.lines().every((line) => line.run === fresh.run));
  assert.ok(sitting.printed.some((text) => text.includes(old.run)), 'nobody was told about the old runner');
});

test('a running runner satisfies a wait only where the step allows it', async (t) => {
  const sitting = await startSitting(t, {
    script: [{ ...ICON, allow_running: true }, { cmd: 'evidence' }, { ...ICON, allow_running: true, cable: 'attached' }, { cmd: 'read_tree' }, ICON, { cmd: 'start_report' }],
  });
  const old = await sitting.runner({ startedAt: Date.now() - 3_600_000 }).dial();
  await until(() => old.stopped, 'the stop of the running runner');
  const fresh = await sitting.runner().dial();
  assert.equal(await sitting.code, 0);
  assert.deepEqual(old.names(), ['evidence', 'read_tree', 'stop']);
  assert.deepEqual(fresh.names(), ['start_report']);
  // It keeps the labels of its start, also under a wait that names others.
  assert.deepEqual(sitting.lines().find((line) => line.cmd === 'read_tree').evidence.cable, 'detached');
});

test('a running runner of another kind does not satisfy a wait that allows one', async (t) => {
  const sitting = await startSitting(t, {
    script: [XCODE, { cmd: 'evidence' }, missed({ allow_running: true }), { ...ICON, allow_running: true }, { cmd: 'read_tree' }],
  });
  const xcode = await sitting.runner({ evidence: { start_method: 'xcodebuild' } }).dial();
  await until(() => told(sitting.lines()).includes('hello error no_hello'), 'the end of the second wait');
  const older = await sitting.runner({ startedAt: Date.now() - 3_600_000, evidence: { start_method: 'xcodebuild' } }).dial();
  await until(() => older.stopped, 'the stop of the older runner');
  const icon = await sitting.runner().dial();
  assert.equal(await sitting.code, 0);
  assert.deepEqual([xcode.names(), older.names(), icon.names()], [['evidence'], ['stop'], ['read_tree']]);
});

test('a start that comes during the last step is written under the last wait', async (t) => {
  let second;
  const sitting = await startSitting(t, {
    script: [ICON, { cmd: 'stop' }, { tell: 'segment_done' }],
    onSay: async (sentence) => {
      if (sentence !== TELLS.segment_done) return;
      second = await sitting.runner().dial();
      await sitting.sawHello(second);
    },
  });
  await sitting.runner().dial();
  assert.equal(await sitting.code, 0);
  const last = sitting.lines().at(-1);
  assert.deepEqual([last.cmd, last.run, last.row, last.part, labelsOf(last)], ['hello', second.run, 'S1', 'start', COUNTING_LABELS]);
});

test('a reconnect ends no wait and is sent stop while one is open', async (t) => {
  const sitting = await startSitting(t, { script: [ICON, { cmd: 'evidence' }, ICON, { cmd: 'read_tree' }] });
  const first = await sitting.runner({
    answers: {
      evidence: (_command, runner) => {
        setTimeout(() => runner.drop(), 0);
        return {};
      },
      stop: null,
    },
  }).dial();
  await until(() => first.connection === null, 'the drop');
  first.answers = {};
  await first.dial();
  await until(() => first.stopped, 'the stop of the first runner');
  await sitting.runner().dial();
  assert.equal(await sitting.code, 0);
  const reconnect = sitting.lines().filter((line) => line.part === 'reconnect');
  assert.deepEqual(reconnect.map((line) => [line.row, line.run]), [['meta', first.run]]);
  assert.ok(!first.names().includes('read_tree'));
});

test('a start during the commands takes the place of the lost runner', async (t) => {
  const sitting = await startSitting(t, { script: [ICON, { cmd: 'read_series' }, { cmd: 'evidence' }], lostAfterS: 1, returnAfterS: 60 });
  const first = await sitting.runner({ answers: { read_series: null } }).dial();
  await first.got('read_series');
  first.drop();
  const second = await sitting.runner().dial();
  assert.notEqual(await sitting.code, 0);
  const lines = sitting.lines();
  assert.deepEqual(withCmd(lines, 'hello').map((line) => [line.run, line.row, line.part]), [[first.run, 'S1', 'start'], [second.run, 'S1', 'start']]);
  assert.deepEqual([lines.at(-1).cmd, lines.at(-1).run, labelsOf(lines.at(-1))], ['evidence', second.run, COUNTING_LABELS]);
  assert.equal(withCmd(lines, 'read_series')[0].run, first.run, 'the silent step is not that of the runner it went to');
});

test('a start after a wait that timed out is written, stopped and given no command', async (t) => {
  let late;
  const sitting = await startSitting(t, {
    script: [missed(), { tell: 'segment_done' }, { cmd: 'evidence' }, { tell: 'tap_icon' }, ICON, { cmd: 'read_tree' }],
    onSay: async (sentence) => {
      if (sentence === TELLS.segment_done) {
        late = await sitting.runner().dial();
        await sitting.sawHello(late);
      }
      if (sentence === TELLS.tap_icon) await until(() => late.stopped, 'the stop of the late start');
    },
  });
  await until(() => late?.stopped, 'the late start');
  await sitting.runner().dial();
  assert.notEqual(await sitting.code, 0);
  assert.deepEqual(told(sitting.lines()), ['hello error no_hello', 'hello value', 'evidence error not_sent', 'stop value', 'hello value', 'read_tree value']);
  assert.deepEqual(late.names(), ['stop']);
});

test('a start that is quicker than its wait is taken by it', async (t) => {
  const runners = [];
  let sitting;
  sitting = await startSitting(t, {
    script: [
      { tell: 'tap_icon_cable_in' }, { ...ICON, cable: 'attached' }, { cmd: 'evidence' }, { cmd: 'stop' },
      { tell: 'pull_cable_tap_icon' }, ICON, { cmd: 'read_tree' }, { cmd: 'stop' },
    ],
    onSay: async (sentence) => {
      await until(() => sitting, 'the sitting'); // The first sentence is spoken while it still opens.
      if (sentence === TELLS.sound_check) return;
      runners.push(await sitting.runner().dial());
      await sitting.sawHello(runners.at(-1));
    },
  });
  assert.equal(await sitting.code, 0);
  assert.deepEqual(withCmd(sitting.lines(), 'hello').map((line) => [line.run, line.evidence.cable]), [[runners[0].run, 'attached'], [runners[1].run, 'detached']]);
  assert.deepEqual(runners.map((runner) => runner.names()), [['evidence', 'stop'], ['read_tree', 'stop']]);
});

test('lines right behind a hello that comes between the steps are written under its start', async (t) => {
  let sitting;
  let runner;
  sitting = await startSitting(t, {
    script: [{ ...ICON, allow_running: true }, { cmd: 'evidence' }],
    // The runner of the night finds a harness again, which is still at its sound check.
    onSay: async () => {
      await until(() => sitting, 'the sitting');
      runner = await sitting.runner({ startedAt: Date.now() - 3_600_000 }).dial();
      for (const cmd of ['alive_sample', 'long_run']) runner.send({ id: 12, cmd });
      runner.drop();
      await runner.dial();
      runner.send({ id: 12, cmd: 'storage_sample' });
      await until(() => sitting.printed.filter((text) => text.includes(runner.run)).length === 2, 'both hellos');
    },
  });
  assert.equal(await sitting.code, 0);
  const lines = sitting.lines();
  assert.deepEqual(told(lines), ['hello value', 'alive_sample value', 'long_run value', 'hello value', 'storage_sample value', 'evidence value']);
  for (const line of lines) assert.deepEqual([line.run, line.rseq, labelsOf(line)], [runner.run, lines.indexOf(line), COUNTING_LABELS]);
});

test('a runner that the results file knows says hello again as a reconnect', async (t) => {
  const run = '5a5a5a5a';
  await withFolder(async (folder) => {
    const options = optionsFor({ folder, script: [] });
    const start = buildLine(hello({ run }), { labels: { ...COUNTING_LABELS, cable: 'attached' } });
    appendResult(options.results, start, { deviceRoot: options.deviceRoot });
    appendResult(options.results, buildLine(answer({ run, id: 41, rseq: 1 }), { labels: COUNTING_LABELS }), { deviceRoot: options.deviceRoot });
    const beside = join(options.deviceRoot, 'first-b.jsonl');
    const highest = Date.now() + 3_600_000; // The clock of this Mac was set back since.
    appendResult(beside, buildLine(answer({ run, id: highest, rseq: 2 }), { labels: COUNTING_LABELS }), { deviceRoot: options.deviceRoot });
    appendFileSync(options.results, '{"seq": 3, "at": "2026-'); // The last harness died here.

    let sitting;
    sitting = await startSitting(t, {
      results: options.results,
      deviceRoot: options.deviceRoot,
      script: [{ ...ICON, allow_running: true }, { cmd: 'evidence' }],
      // It dials again before the script has come to its first wait.
      onSay: async () => {
        await until(() => sitting, 'the sitting');
        const runner = sitting.runner({ run });
        runner.rseq = 7;
        await runner.dial();
        await sitting.sawHello(runner);
      },
    });
    assert.equal(await sitting.code, 0);
    const [again, evidence] = sitting.lines().slice(2);
    assert.deepEqual([again.row, again.part, again.rseq, again.evidence.cable], ['meta', 'reconnect', 7, 'attached']);
    assert.equal(evidence.evidence.cable, 'attached');
    assert.ok(evidence.id > highest, 'the id of an earlier step was given again, also of one in the file beside it');
  });
});

test('a harness that takes over never gives the id of the step that the one before it had in hand', async (t) => {
  const first = await startSitting(t, { script: [ICON, { cmd: 'read_series', args: { target: 'fixture:tap' }, part: 'first' }, { cmd: 'evidence' }] });
  const runner = await first.runner({ answers: { read_series: null } }).dial();
  const inHand = await runner.got('read_series');
  process.emit('SIGTERM'); // As `run.mjs stop` does.
  assert.equal(await first.code, 1);
  const silent = first.lines().at(-1);
  assert.deepEqual(told([silent]), ['read_series error no_answer']);
  assert.deepEqual([silent.id, silent.run, silent.row, silent.part], [inHand.id, runner.run, 'S4', 'first']);
  runner.drop();

  const { results, deviceRoot } = first.options;
  const second = await startSitting(t, {
    results,
    deviceRoot,
    script: [{ ...ICON, allow_running: true }, { cmd: 'read_series', args: { target: 'fixture:list' }, part: 'second' }],
  });
  // The runner ends the old command first, as it takes one after the other.
  runner.answers.read_series = ({ args }, own) => {
    own.send({ id: inHand.id, cmd: 'read_series', value: inHand.args });
    return { value: args };
  };
  await second.takes(runner).dial();
  assert.equal(await second.code, 0);
  assert.deepEqual(second.lines().slice(-2).map((line) => [line.part, line.value.target]), [['first', 'fixture:tap'], ['second', 'fixture:list']]);
});

test('a harness that takes over from one that was killed gives no id that may be in hand', async (t) => {
  // A killed harness leaves no line for the step in hand, so the files cannot tell its id.
  const givenTo = async (options) => {
    const sitting = await startSitting(t, { script: [ICON, { cmd: 'evidence' }], ...options });
    const runner = await sitting.runner().dial();
    assert.equal(await sitting.code, 0);
    return { id: runner.received[0].id, options: { results: sitting.options.results, deviceRoot: sitting.options.deviceRoot } };
  };
  const before = await givenTo({});
  writeFileSync(before.options.results, readFileSync(before.options.results, 'utf8').split('\n').slice(0, 1).join('\n'));
  const after = await givenTo(before.options);
  assert.ok(after.id > before.id, `${before.id} was given, and then ${after.id}`);
});

test('the late answer to a step that no file knows fills its cell, and so do the steps before it', async (t) => {
  // What a harness that was killed had in hand. The runner sends it all to the next one.
  const inHand = 7;
  const sitting = await startSitting(t, { script: [{ ...ICON, allow_running: true }, { cmd: 'evidence' }, { cmd: 'sleep' }] });
  let whole;
  await sitting.runner({
    answers: {
      evidence: (_command, own) => {
        for (const progress of ['cycle_1', 'cycle_2']) own.send({ id: inHand, cmd: 'evidence', value: { progress } });
        return {};
      },
      sleep: async (_command, own) => {
        await until(() => withCmd(sitting.lines(), 'evidence').length === 3, 'the two steps');
        whole = sitting.lines();
        own.send({ id: inHand, cmd: 'session_cycle', value: { times: 10, survived: 10, reads_after: 10 } });
        return {};
      },
    },
  }).dial();
  assert.equal(await sitting.code, 0);
  const late = sitting.lines().filter(({ id }) => id === inHand);
  assert.deepEqual(late.map(({ cmd, row, part }) => [cmd, row, part]), [['evidence', 'S3', 'cycle'], ['evidence', 'S3', 'cycle'], ['session_cycle', 'S3', 'cycle']]);
  const cell = (lines) => /^\| S3 \| [^|]* \| ([^|]*) \|/m.exec(render(lines))[1];
  assert.match(cell(whole), /^cycle: the runner ended in the step cycle_2; Not checked: probe, volume_buttons$/);
  assert.match(cell(sitting.lines()), /^cycle: closed and opened again 10 times, survived 10, read after 10; Not checked: probe, volume_buttons$/);
});

test('a line that the runner sends twice is written once', async (t) => {
  const sitting = await startSitting(t, { script: [ICON, { cmd: 'evidence' }, { cmd: 'read_tree' }] });
  await sitting.runner({
    answers: {
      evidence: ({ id, cmd }, runner) => {
        runner.connection.sendJson(runner.send({ id, cmd }));
        return null;
      },
    },
  }).dial();
  assert.equal(await sitting.code, 0);
  assert.deepEqual(told(sitting.lines()), ['hello value', 'evidence value', 'read_tree value']);
});

test('a runner that has answered stop is asked nothing more while its socket is still open', async (t) => {
  const sitting = await startSitting(t, { script: [ICON, { cmd: 'stop' }, { cmd: 'evidence' }, ICON, { cmd: 'read_tree' }] });
  const old = await sitting.runner({
    answers: {
      stop: ({ id, cmd }, runner) => {
        runner.send({ id, cmd });
        return null;
      },
    },
  }).dial();
  await until(() => told(sitting.lines()).includes('evidence error not_sent'), 'the line of the step after stop');
  await sitting.runner().dial();
  assert.notEqual(await sitting.code, 0);
  assert.deepEqual(old.names(), ['stop']);
});

test('a missed start leaves no line when the step does not ask for one', async (t) => {
  const sitting = await startSitting(t, { script: [missed({ on_timeout: undefined })] });
  assert.equal(await sitting.code, 0);
  assert.deepEqual(sitting.lines(), []);
});

test('goto goes to its label', async (t) => {
  const sitting = await startSitting(t, { script: [{ goto: 'end' }, { tell: 'lock_the_phone' }, { tell: 'segment_done', label: 'end' }] });
  assert.equal(await sitting.code, 0);
  assert.deepEqual(sitting.said, [TELLS.sound_check, TELLS.segment_done]);
});

test('else_goto is followed after a missed start, max_rounds times', async (t) => {
  for (const [more, rounds] of [[{}, 1], [{ max_rounds: 2 }, 2]]) {
    await t.test(`${rounds}`, async (inner) => {
      const sitting = await startSitting(inner, {
        script: [
          { ...missed(more), label: 'again', else_goto: 'none' },
          { tell: 'segment_done' },
          { goto: 'end' },
          { tell: 'connect_cable', label: 'none' },
          { goto: 'again' },
          { tell: 'sound_check', label: 'end' },
        ],
      });
      assert.equal(await sitting.code, 0);
      const heard = [...Array(rounds).fill(TELLS.connect_cable), TELLS.segment_done, TELLS.sound_check];
      assert.deepEqual(sitting.said.slice(1), heard);
      assert.deepEqual(told(sitting.lines()), Array(rounds + 1).fill('hello error no_hello'));
    });
  }
});

test('tell prints and speaks its sentence, and a sitting begins with the sound check', async (t) => {
  assert.equal(Object.keys(TELLS).length, 22);
  for (const [sitting, before] of [['first', [TELLS.sound_check]], ['rehearsal', []]]) {
    await t.test(sitting, async (inner) => {
      const run = await startSitting(inner, { sitting, script: [{ tell: 'hold_volume_buttons' }] });
      assert.equal(await run.code, 0);
      assert.deepEqual(run.said, [...before, 'Hold both volume buttons until something changes']);
      assert.ok(run.printed.some((text) => text.includes(TELLS.hold_volume_buttons)));
    });
  }
});

test('the sentences are those of SKELETON.md', () => {
  const contract = readFileSync(join(spike, '..', '.planning', 'phases', '01-device-test', 'SKELETON.md'), 'utf8');
  const section = contract.split('## What the Mac says and the phone shows')[1].split('\n## ')[0];
  const rows = [...section.matchAll(/^\| `([a-z_]+)` \| (.+) \|$/gm)].map(([, key, sentence]) => [key, sentence]);
  assert.deepEqual(Object.entries(TELLS), rows);
});

test('a Mac that cannot speak ends no sitting', async (t) => {
  const sitting = await startSitting(t, {
    script: [{ tell: 'tap_icon' }],
    onSay: () => {
      throw new Error('no sound');
    },
  });
  assert.equal(await sitting.code, 0);
});

test('a script with a fault is refused before the port is open', { timeout: 120_000 }, async (t) => {
  t.after(() => process.emit('SIGTERM')); // One that was not refused may never end by itself.
  const faulty = {
    'no list': {},
    'an empty list': [],
    'an unknown step': [{ sing: 'loudly' }],
    'an unknown key': [{ ...ICON, colour: 'red' }],
    'a command outside COMMANDS': [ICON, { cmd: 'format_phone' }],
    'an unknown sentence': [{ tell: 'dance' }],
    'a label that is missing': [{ goto: 'nowhere' }],
    'an else_goto to nowhere': [{ ...ICON, else_goto: 'nowhere' }],
    'a label given twice': [{ tell: 'tap_icon', label: 'a' }, { tell: 'tap_icon', label: 'a' }],
    'a wait with no cable': [{ wait: 'hello', launched_by: 'icon', timeout_s: 60 }],
    'a wait with no timeout': [{ wait: 'hello', launched_by: 'icon', cable: 'detached' }],
    'a word outside the closed list': [{ ...ICON, launched_by: 'thumb' }],
    'an unknown row': [ICON, { cmd: 'evidence', row: 'S18' }],
    'an unknown status': [ICON, { cmd: 'evidence', expect: ['fine'] }],
    'a goto to itself': [{ goto: 'a', label: 'a' }],
    'a round without a wait': [ICON, { cmd: 'evidence', label: 'a' }, { goto: 'b' }, { tell: 'tap_icon', label: 'b' }, { goto: 'a' }],
  };
  await withFolder(async (folder) => {
    for (const [what, script] of Object.entries(faulty)) {
      const printed = [];
      const options = optionsFor({ folder, script, print: (text) => printed.push(text) });
      await assert.rejects(serve(options), { name: 'UsageError' }, what);
      assert.deepEqual(printed, [], `the port was opened for ${what}`);
    }
    const { script, results, state } = optionsFor({ folder, script: [{ sing: 'loudly' }], sitting: 'rehearsal' });
    const args = ['serve', '--script', script, '--results', results, '--sitting', 'rehearsal', '--install-method', 'xcodebuild', '--state', state, '--port', '0', '--pages-port', '0'];
    const { status, stdout, stderr } = spawnSync(process.execPath, [runFile, ...args], { encoding: 'utf8' });
    assert.equal(status, 2, stderr);
    assert.equal(stdout, '');
    assert.match(stderr, /step 1/);
  });
});

test('an answer that may not be written is replaced, and the sitting goes on', async (t) => {
  const sitting = await startSitting(t, { script: [ICON, { cmd: 'read_tree', part: 'one' }, { cmd: 'web_content' }, { cmd: 'evidence' }] });
  await sitting.runner({
    answers: {
      read_tree: { value: { label: 'Dinner with Ann' } },
      // Not even its evidence is sound.
      web_content: { evidence: { ...RUNNER_EVIDENCE, os_build: 'Version 27.3 (Build 24C64)' } },
    },
  }).dial();
  assert.equal(await sitting.code, 0);
  const lines = sitting.lines();
  assert.deepEqual(told(lines), ['hello value', 'read_tree error line_rejected', 'web_content error line_rejected', 'evidence value']);
  assert.deepEqual([lines[1].row, lines[1].part, lines[1].rseq, lines[1].value], ['S4', 'one', 1, {}]);
  assert.ok(![readFileSync(sitting.options.results, 'utf8'), ...sitting.printed].some((text) => text.includes('Ann')));
});

test('a disk that takes no line loses none, and no sitting', { skip: process.getuid?.() === 0 && 'root writes to any file' }, async (t) => {
  const sitting = await startSitting(t, { script: [ICON, { cmd: 'evidence' }, { cmd: 'read_tree' }, { cmd: 'start_report' }] });
  const { results } = sitting.options;
  await sitting.runner({
    answers: {
      evidence: () => chmodSync(results, 0o444) ?? {},
      start_report: () => chmodSync(results, 0o644) ?? {},
    },
  }).dial();
  assert.equal(await sitting.code, 0);
  assert.deepEqual(told(sitting.lines()), ['hello value', 'evidence value', 'read_tree value', 'start_report value']);
  assert.ok(sitting.printed.some((text) => /EACCES/.test(text)), 'nobody was told');
});

test('lines that were never written end the sitting with a fault, and are printed', { skip: process.getuid?.() === 0 && 'root writes to any file' }, async (t) => {
  const sitting = await startSitting(t, { script: [ICON, { cmd: 'evidence' }] });
  const { results } = sitting.options;
  await sitting.runner({ answers: { evidence: () => chmodSync(results, 0o444) ?? {} } }).dial();
  assert.equal(await sitting.code, 1);
  assert.ok(sitting.printed.some((text) => text.startsWith('{') && JSON.parse(text).cmd === 'evidence'));
});

test('a line that comes after its step has ended is still written under that step', async (t) => {
  const sitting = await startSitting(t, { script: [ICON, { cmd: 'type_run', part: 'late', timeout_s: 1 }, { cmd: 'evidence' }] });
  let id;
  await sitting.runner({
    answers: {
      type_run: (command) => {
        id = command.id;
        return null;
      },
      evidence: (_command, runner) => {
        runner.send({ id, cmd: 'type_run' });
        return {};
      },
    },
  }).dial();
  assert.notEqual(await sitting.code, 0);
  const lines = sitting.lines();
  assert.deepEqual(told(lines), ['hello value', 'type_run error no_answer', 'type_run value', 'evidence value']);
  assert.deepEqual([lines[2].id, lines[2].row, lines[2].part, lines[2].source], [id, 'S8', 'late', 'socket']);
});

test('rehearsal lines stay out of the device results, and device lines go nowhere else', async () => {
  await withFolder(async (folder) => {
    const printed = [];
    const print = (text) => printed.push(text);
    const tracked = join(spike, 'results', 'smoke.jsonl');
    await assert.rejects(serve({ ...optionsFor({ folder, script: [XCODE], sitting: 'rehearsal', print }), results: tracked, deviceRoot: undefined }), { name: 'UsageError' });
    await assert.rejects(serve({ ...optionsFor({ folder, script: [ICON], print }), results: join(folder, 'elsewhere.jsonl') }), { name: 'UsageError' });
    assert.deepEqual(printed, []);
    assert.ok(!existsSync(tracked));
  });
});

test('the pid file is there while serve runs, and gone after it', async (t) => {
  const sitting = await startSitting(t, { script: [ICON, { cmd: 'evidence' }] });
  const { pidFile } = sitting.options;
  assert.equal(Number(readFileSync(pidFile, 'utf8')), process.pid);
  await sitting.runner().dial();
  assert.equal(await sitting.code, 0);
  assert.ok(!existsSync(pidFile));
});

test('a pid file that another harness has taken over is left alone', async (t) => {
  const sitting = await startSitting(t, { script: [ICON] });
  const { pidFile } = sitting.options;
  writeFileSync(pidFile, '1\n');
  await sitting.runner().dial();
  await sitting.code;
  assert.equal(readFileSync(pidFile, 'utf8'), '1\n');
});

/** `serve` in a process of its own. `ended` gives how it ended, and `port` the port it opened. */
async function startChild(t, folder, script) {
  const { say: _say, print: _print, ...options } = optionsFor({ folder, script });
  // The command line has no flags for the pid file and the folder of the device results, so the test starts it itself.
  const code = `import(${JSON.stringify(runFile)}).then((run) => run.serve({ ...${JSON.stringify(options)}, say() {} })).then((code) => { process.exitCode = code; })`;
  const child = spawn(process.execPath, ['-e', code, folder, 'run.mjs', 'serve'], { stdio: ['ignore', 'pipe', 'ignore'] });
  t.after(() => child.kill('SIGKILL'));
  const ended = new Promise((resolve) => child.once('exit', (status, signal) => resolve({ status, signal })));
  let printed = '';
  child.stdout.on('data', (text) => {
    printed += text;
  });
  const port = Number(await until(() => /^listening on .*:(\d+)$/m.exec(printed)?.[1], 'the open port'));
  assert.equal(Number(readFileSync(options.pidFile, 'utf8')), child.pid);
  return { child, ended, port, options };
}

test('stop, Ctrl-C and SIGTERM end a running serve, and its pid file goes with it', async (t) => {
  const ways = {
    stop: ({ options }) => stop({ pidFile: options.pidFile }),
    SIGINT: ({ child }) => child.kill('SIGINT'),
    SIGTERM: ({ child }) => child.kill('SIGTERM'),
  };
  for (const [way, end] of Object.entries(ways)) {
    await t.test(way, (inner) => withFolder(async (folder) => {
      const serving = await startChild(inner, folder, [ICON]);
      await end(serving);
      assert.deepEqual(await serving.ended, { status: 1, signal: null });
      assert.ok(!existsSync(serving.options.pidFile));
    }));
  }
});

test('a script that never waits for anything can still be stopped', async (t) => {
  await withFolder(async (folder) => {
    const { child, ended, port, options } = await startChild(t, folder, [{ ...ICON, allow_running: true, label: 'again' }, { goto: 'again' }]);
    const runner = await standInFor(port).dial(); // From now on it meets every wait at once.
    t.after(() => runner.drop());
    await until(() => existsSync(options.results), 'the line of the start');
    child.kill('SIGTERM');
    await until(() => child.exitCode !== null || child.signalCode !== null, 'the end of the harness');
    assert.deepEqual(await ended, { status: 1, signal: null });
  });
});

test('the times and the places that nobody names are those of SKELETON.md', () => {
  assert.deepEqual(DEFAULTS, { commandTimeoutS: 60, lostAfterS: 60, returnAfterS: 300 });
  const context = join(spike, '..', '..', '.context');
  assert.equal(pidFileOf('rehearsal'), join(context, 'tmp', 'ios', 'harness.pid'));
  for (const sitting of ['first', 'unattended', 'second']) assert.equal(pidFileOf(sitting), join(context, 'ios', 'spike', 'harness.pid'));
});

test('stop without a harness does nothing, and never touches a process of another kind', async () => {
  await withFolder(async (folder) => {
    const pidFile = join(folder, 'harness.pid');
    assert.equal(await stop({ pidFile }), 0);
    let signals = 0;
    const count = () => {
      signals += 1;
    };
    process.on('SIGTERM', count);
    try {
      writeFileSync(pidFile, `${process.pid}\n`);
      assert.equal(await stop({ pidFile }), 0);
    } finally {
      process.off('SIGTERM', count);
    }
    assert.equal(signals, 0);
    assert.ok(!existsSync(pidFile));
    for (const text of ['', 'none', '-1', '0']) {
      writeFileSync(pidFile, text);
      assert.equal(await stop({ pidFile }), 0, text);
      assert.ok(!existsSync(pidFile), text);
    }
  });
});

test('the runner knows every command of the catalogue and no other', () => {
  const source = readFileSync(join(spike, 'Runner', 'Commands.swift'), 'utf8');
  const [, body] = /enum CommandName: String, Codable, CaseIterable, Sendable \{([^}]*)\}/.exec(source);
  const names = [...body.replace(/\/\/.*$/gm, '').matchAll(/[a-z][a-z0-9_]+/g)].map(([name]) => name).filter((name) => name !== 'case');
  assert.deepEqual(names.sort(), Object.keys(COMMANDS).sort());
});

test('the runner knows the ten apps of rows.mjs by their keys', () => {
  const source = readFileSync(join(spike, 'Runner', 'Commands.swift'), 'utf8');
  const [, body] = /private let appKeys = \[([^\]]*)\]/.exec(source);
  assert.deepEqual([...body.matchAll(/"([^"]+)"/g)].map(([, key]) => key), APP_KEYS);
});

test('the runner has the closed lists of S10, S11, S14 and S17 as rows.mjs has them', () => {
  // Every list of arguments is in Commands.swift, where the test of the sitting scripts reads it. The signals are no argument.
  const lists = [
    ['Commands.swift', 'Surface', SURFACES], ['Commands.swift', 'Condition', CONDITIONS], ['Commands.swift', 'NotePress', PRESSES], ['System.swift', 'LockSignal', LOCK_SIGNALS],
    ['Survival.swift', 'Heat', THERMAL_STATES],
  ];
  for (const [file, name, wanted] of lists) {
    const source = readFileSync(join(spike, 'Runner', file), 'utf8');
    const [, cases] = new RegExp(`enum ${name}: String, CaseIterable, Sendable \\{\\n    case ([a-z_, ]+)\\n`).exec(source);
    assert.deepEqual(cases.split(', '), wanted, name);
  }
});

test('the runner says opened when a notification itself was tapped, and dismissed when it was cleared', () => {
  // No rehearsal comes here, because it answers each notification by one of its two actions.
  const source = readFileSync(join(spike, 'Runner', 'Notes.swift'), 'utf8');
  assert.match(source, /\n +case UNNotificationDefaultActionIdentifier: self = \.opened\n/);
  assert.match(source, /\n +case UNNotificationDismissActionIdentifier: self = \.dismissed\n/);
});

test('the runner takes the counts and the row of the plan when a command names none', () => {
  const source = readFileSync(join(spike, 'Runner', 'Commands.swift'), 'utf8');
  const [, table] = source.split('static let arguments: [CommandName: [String: Rule]] = [');
  const defaultOf = (cmd, argument) => {
    const rules = table.split(`\n        .${cmd}: [`)[1].split(/\n        \./)[0];
    return Number(new RegExp(`"${argument}": \\.optional\\(\\.whole\\([^)]*\\), \\.number\\((\\d+)\\)\\)`).exec(rules)?.[1]);
  };
  const defaults = [
    ['read_series', 'times', 20], ['screenshot_cost', 'times', 10], ['switch_series', 'times', 50], ['stable_key', 'row', 250], ['session_cycle', 'times', 10], ['lock_probe', 'timeout_s', 120],
    ['background_survival', 'seconds', 60], ['long_run', 'ping_s', 25], ['long_run', 'sample_s', 300], ['loop_ten_minutes', 'seconds', 600],
  ];
  for (const [cmd, argument, wanted] of defaults) assert.equal(defaultOf(cmd, argument), wanted, `${cmd} ${argument}`);
});

/** What a runner says of row 250, with keys that fit. */
const ROW_250 = 'staticText|row-250|Row 250|';
const STABLE = {
  row: 250, same_key: true, nodes_before: 91, nodes_after: 90,
  key_before: contentKey(ROW_250.split('|')), key_after: contentKey(ROW_250.split('|')), inputs_before: ROW_250, inputs_after: ROW_250,
};

test('a stable_key answer whose keys do not come from its inputs is written as an error', async (t) => {
  const other = contentKey(['cell', 'row-250', 'Row 250', '']);
  const cases = {
    'both keys fit': [{}, 'stable_key value'],
    'another key after, from other inputs': [{ same_key: false, key_after: other, inputs_after: 'cell|row-250|Row 250|' }, 'stable_key value'],
    'the key before is another one': [{ key_before: other }, 'stable_key error key_mismatch'],
    'the key after is another one': [{ key_after: other }, 'stable_key error key_mismatch'],
    'the inputs changed and the key did not': [{ inputs_after: 'cell|row-250|Row 250|' }, 'stable_key error key_mismatch'],
    'the keys are the same and same_key says no': [{ same_key: false }, 'stable_key error key_mismatch'],
    'there is no key': [{ key_before: undefined }, 'stable_key error key_mismatch'],
    'an answer that found no row': [null, 'stable_key error row_not_found'],
  };
  for (const [what, [value, expected]] of Object.entries(cases)) {
    await t.test(what, async (inner) => {
      const sitting = await startSitting(inner, { script: [ICON, { cmd: 'stable_key', args: { row: 250 } }, { cmd: 'evidence' }] });
      const reply = value ? { value: { ...STABLE, ...value } } : { status: 'error', detail: 'row_not_found', value: { row: 250 } };
      await sitting.runner({ answers: { stable_key: reply } }).dial();
      assert.equal(await sitting.code, 0);
      assert.deepEqual(told(sitting.lines()), ['hello value', expected, 'evidence value']);
    });
  }
});

test('a typing cell whose word is not that of its checksums is written as an error', async (t) => {
  const nothing = { got_length: 0, got_checksum: checksum('') };
  const marker = checksum(markerText('0a1b2c3d'));
  const mismatch = 'type_cell error checksum_mismatch';
  const cases = {
    'exact, and the checksums are the same': [{}, 'type_cell value'],
    'not exact, and the checksums differ': [{ exact: false, ...nothing }, 'type_cell value'],
    'the marker, with its own digits': [{ script: 'marker', marker: '0a1b2c3d', got_checksum: marker, expected_checksum: marker }, 'type_cell value'],
    'exact, although nothing arrived': [nothing, mismatch],
    'not exact, although the text arrived': [{ exact: false }, mismatch],
    'exact, and the text is not the one of the script': [{ got_checksum: checksum('x'), expected_checksum: checksum('x') }, mismatch],
    'the marker with the digits of another': [{ script: 'marker', marker: '00000000', got_checksum: marker, expected_checksum: marker }, mismatch],
    'no word on whether it was exact': [{ exact: undefined }, mismatch],
    'no checksum of what arrived': [{ exact: false, got_checksum: undefined }, mismatch],
    'no script': [{ script: undefined }, mismatch],
    'a cell that was not typed': [null, 'type_cell error no_keyboard'],
  };
  for (const [what, [value, expected]] of Object.entries(cases)) {
    await t.test(what, async (inner) => {
      const sitting = await startSitting(inner, { script: [ICON, { cmd: 'type_cell' }, { cmd: 'evidence' }] });
      const reply = value ? { value: { ...CELL, ...value } } : { status: 'error', detail: 'no_keyboard', value: { field: 'plain', script: 'ascii', method: 'paste' } };
      await sitting.runner({ answers: { type_cell: reply } }).dial();
      assert.equal(await sitting.code, 0);
      assert.deepEqual(told(sitting.lines()), ['hello value', expected, 'evidence value']);
    });
  }
});

test('serve shows the two pages on the same address while it runs, on any free port that it prints', async (t) => {
  const sitting = await startSitting(t, { script: [ICON, { cmd: 'evidence' }] });
  const address = sitting.printed.map((text) => /^pages on (http:\/\/127\.0\.0\.1:\d+)\/a$/.exec(text)?.[1]).find(Boolean);
  assert.ok(address, `no address in: ${sitting.printed.join(' / ')}`);
  assert.ok(sitting.printed.findIndex((text) => text.startsWith('pages on')) < sitting.printed.findIndex((text) => text.startsWith('listening')),
    'whoever waits for the open port has not seen the pages');
  const page = await fetch(`${address}/a`);
  assert.equal(page.status, 200);
  assert.match(await page.text(), /Spike page A/);
  await sitting.runner().dial();
  assert.equal(await sitting.code, 0);
  await assert.rejects(fetch(`${address}/a`), 'the pages are still there');
});

test('the flag --pages-port 0 takes a free port, and serve prints it', async (t) => {
  await withFolder(async (folder) => {
    const { script, results, state } = optionsFor({ folder, script: [{ ...XCODE, install_method: 'xcodebuild' }], sitting: 'rehearsal' });
    const args = ['serve', '--script', script, '--results', results, '--sitting', 'rehearsal', '--state', state, '--port', '0', '--pages-port', '0'];
    const child = spawn(process.execPath, [runFile, ...args], { stdio: ['ignore', 'pipe', 'inherit'] });
    const ended = once(child, 'exit');
    t.after(() => child.kill('SIGKILL'));
    let printed = '';
    child.stdout.on('data', (text) => {
      printed += text;
    });
    const [, address, port] = await until(() => /^pages on (http:\/\/127\.0\.0\.1:(\d+)\/a)$/m.exec(printed), 'the address of the pages');
    assert.notEqual(port, '18080', 'the flag was not taken');
    assert.match(await (await fetch(address)).text(), /Spike page A/);
    child.kill('SIGTERM');
    assert.deepEqual(await ended, [1, null]);
  });
});

test('the pages stand where the runner was told to look, unless serve is told another port', async (t) => {
  await withFolder(async (folder) => {
    const free = createServer().listen(0, '127.0.0.1');
    await once(free, 'listening');
    const { port: pagesPort } = free.address();
    await new Promise((resolve) => free.close(resolve));
    const state = join(folder, 'identity');
    prepare({ host: '127.0.0.1', port: 18443, pagesPort, state, out: join(folder, 'out') });
    const sitting = await startSitting(t, { script: [{ tell: 'tap_icon' }], state, pagesPort: undefined });
    assert.equal(await sitting.code, 0);
    assert.ok(sitting.printed.includes(`pages on http://127.0.0.1:${pagesPort}/a`), sitting.printed.join(' / '));
  });
});

test('a page that Safari never asked for is no answer about its tree', async (t) => {
  const unseen = { detail: 'no_heading', value: { target: 'safari', web_views: 3, links: 0, text_fields: 0, static_texts: 0, web_content_present: false, expected_link_found: false } };
  const step = (target) => ({ cmd: 'web_content', args: { target }, row: 'S5', part: target });
  const sitting = await startSitting(t, { script: [ICON, step('safari'), step('safari'), step('fixture_webview'), { cmd: 'evidence' }] });
  const address = sitting.printed.map((text) => /^pages on (.*)$/.exec(text)?.[1]).find(Boolean);
  let asked = 0;
  await sitting.runner({
    answers: {
      async web_content({ args: { target } }) {
        asked += 1;
        // The first time the page never comes. The second time Safari has it, and its tree does not.
        if (asked === 2) await fetch(address);
        return { ...unseen, value: { ...unseen.value, target } };
      },
    },
  }).dial();
  assert.equal(await sitting.code, 0);
  const lines = withCmd(sitting.lines(), 'web_content');
  assert.deepEqual(told(lines), ['web_content error page_not_fetched', 'web_content value no_heading', 'web_content value no_heading']);
  assert.deepEqual(lines.map(({ part }) => part), ['safari', 'safari', 'fixture_webview']);
});

test('a port that is taken for the pages ends serve before a runner can come', async (t) => {
  const taken = createServer().listen(0, '127.0.0.1');
  await once(taken, 'listening');
  t.after(() => taken.close());
  await withFolder(async (folder) => {
    const printed = [];
    const options = optionsFor({ folder, script: [ICON], pagesPort: taken.address().port, print: (text) => printed.push(text) });
    await assert.rejects(serve(options), { code: 'EADDRINUSE' });
    assert.ok(!printed.some((text) => text.startsWith('listening')));
    assert.ok(!existsSync(options.pidFile));
    await assert.rejects(serve({ ...options, pagesPort: 7226 }), { name: 'UsageError' });
  });
});

test('serve adds the ids of the seven Apple apps to every set_apps step, and no line holds an id', async (t) => {
  assert.deepEqual(Object.keys(APPLE_APPS), APP_KEYS.slice(0, 7));
  const own = { owner_game: 'com.example.game' };
  const script = [ICON, { cmd: 'set_apps' }, { cmd: 'set_apps', args: { apps: own } }, { cmd: 'evidence' }];
  const sitting = await startSitting(t, { script });
  const runner = sitting.runner({ answers: { set_apps: ({ args }) => ({ value: { count: Object.keys(args.apps).length } }) } });
  await runner.dial();
  assert.equal(await sitting.code, 0);
  assert.deepEqual(runner.received.map(({ args }) => args), [{ apps: APPLE_APPS }, { apps: { ...APPLE_APPS, ...own } }, {}]);
  assert.deepEqual(sitting.lines().filter(({ cmd }) => cmd === 'set_apps').map(({ value }) => value), [{ count: 7 }, { count: 8 }]);
  assert.doesNotMatch(readFileSync(sitting.options.results, 'utf8'), /com\.[a-z]/i);
});

/** A runner whose apps are kept as the real one keeps them: in its process, from `set_apps` on. */
function withApps(more = {}) {
  let apps = null;
  return {
    set_apps: ({ args }) => {
      apps = args.apps;
      return { value: { count: Object.keys(apps).length } };
    },
    read_series: ({ args: { target } }) => (apps?.[target.split(':')[1]] ? { value: { target } } : { status: 'error', detail: 'app_not_set', value: { target } }),
    ...more,
  };
}
const readOf = (key) => ({ cmd: 'read_series', args: { target: `app:${key}` }, row: 'S4', part: key, timeout_s: 6 });

test('a runner that takes over in the middle of a script gets the apps of the last set_apps before its step', async (t) => {
  const own = { owner_game: 'com.example.game' };
  const sitting = await startSitting(t, {
    script: [ICON, readOf('mail'), { cmd: 'set_apps', args: { apps: own } }, readOf('settings'), readOf('messages'), readOf('owner_game'), readOf('maps'), { cmd: 'stop' }],
  });
  const answers = withApps();
  const first = await sitting.runner({ answers: { ...answers, read_series: (command) => (command.args.target === 'app:messages' ? null : answers.read_series(command)) } }).dial();
  await first.got('read_series', 3);
  first.drop();
  const second = await sitting.runner({ answers: withApps() }).dial();
  assert.equal(await sitting.code, 1);
  const lines = sitting.lines();
  assert.deepEqual(told(lines), [
    'hello value', 'read_series error app_not_set', 'set_apps value', 'read_series value', 'hello value', 'read_series error no_answer',
    'set_apps value', 'read_series value', 'read_series value', 'stop value',
  ]);
  assert.deepEqual(second.names(), ['set_apps', 'read_series', 'read_series', 'stop']);
  assert.deepEqual(second.received[0].args, { apps: { ...APPLE_APPS, ...own } });
  assert.deepEqual([lines[6].run, lines[6].row, lines[6].part, lines[6].value], [second.run, 'meta', null, { count: 8 }]);
});

test('the apps that were lost with a connection are sent again before the step', async (t) => {
  const sitting = await startSitting(t, { script: [ICON, { cmd: 'set_apps' }, readOf('settings'), readOf('mail')] });
  const first = await sitting.runner({ answers: withApps({ read_series: null }) }).dial();
  await first.got('read_series');
  first.drop();
  let isLost = true;
  const answers = withApps();
  const second = sitting.runner({
    answers: {
      ...answers,
      async set_apps(command, own) {
        if (!isLost) return answers.set_apps(command);
        isLost = false;
        own.received.pop(); // It went into a dead connection and never came, and nor does the step behind it.
        own.connection.nextFrame = async () => null;
        own.drop();
        await own.dial();
        return null;
      },
    },
  });
  await second.dial();
  await sitting.code;
  assert.deepEqual(second.names(), ['set_apps', 'read_series']);
  assert.equal(told(sitting.lines()).at(-1), 'read_series value');
});
