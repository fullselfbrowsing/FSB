import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { appendFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { render } from '../harness/render.mjs';
import { appendResult, buildLine, buildMacLine } from '../harness/results.mjs';
import { COUNTING_LABELS, RUNNER_EVIDENCE, SIMULATOR_EVIDENCE, SIMULATOR_LABELS, answer, hello } from './lines.mjs';

const renderFile = fileURLToPath(new URL('../harness/render.mjs', import.meta.url));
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
  const line = buildLine(answer({ cmd: 'alive_sample', value: {} }), { labels: COUNTING_LABELS, part: 'cable' });
  const { answer: given } = table(render([line])).S2;
  assert.match(given, /^cable: /);
  assert.match(given, /Not checked: app_switch, lock, low_power/);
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
