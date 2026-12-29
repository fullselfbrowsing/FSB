// Writes spike/MEASUREMENTS.md from the result lines (D-11). Nothing else writes that file.
//   node spike/harness/render.mjs            writes the table
//   node spike/harness/render.mjs --check    exits 1 when the file is not what this script gives
import { existsSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { brokenIn, counts, faultsIn, inOrder, median, percentile90, readResults } from './results.mjs';
import { ROWS } from './rows.mjs';

const spike = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const NOT_CHECKED = 'Not checked';

const CHOICES = [
  ['Sharing design', 'S12'],
  ['Pairing-code route', 'S1'],
  ['Session lifetime', 'S3'],
];

/** Text that stays inside one cell. */
const cell = (text) => String(text).replace(/\s+/g, ' ').replace(/\|/g, '\\|').trim();
const round = (number) => String(Math.round(number * 100) / 100);

/** One value of an answer in words. A list of numbers becomes its median and 90th percentile. */
function shown(value) {
  if (Array.isArray(value)) {
    if (value.length === 0 || !value.every((item) => typeof item === 'number')) return value.map(shown).join(' and ') || 'none';
    return `median ${round(median(value))}, 90th percentile ${round(percentile90(value))}, of ${value.length}`;
  }
  if (value !== null && typeof value === 'object') return Object.entries(value).map(([key, item]) => `${key} ${shown(item)}`).join(' ');
  return typeof value === 'number' ? round(value) : String(value);
}

/** What a line says, without how it was taken. */
function said(line) {
  const values = Object.entries(line.value).map(([key, value]) => `${key} ${shown(value)}`);
  if (line.status !== 'value') return [line.status.replace(/_/g, ' '), line.detail, ...values].filter(Boolean).join(', ');
  if (line.cmd === 'hello') return 'said hello';
  return [...values, line.detail].filter(Boolean).join(', ') || 'answered';
}

const debuggerOf = ({ debugger: attached }) => (attached === null ? 'debugger not told' : attached ? 'debugger attached' : 'no debugger');

const taken = (line) => {
  const { evidence } = line;
  return [evidence.launched_by, evidence.install_method, `cable ${evidence.cable}`, `${evidence.build_variant} build`,
    `${evidence.start_method} start`, debuggerOf(evidence)].join(', ');
};

/** The evidence fields of D-12, for a line that counts. */
function evidenceOf(line) {
  const { evidence } = line;
  const minutes = evidence.minutes_since_restart;
  return [
    evidence.model ?? 'model not told',
    `iOS ${evidence.os_build}`,
    `build ${evidence.runner_build}`,
    `start by ${evidence.launched_by}`,
    `cable ${evidence.cable}`,
    'no debugger',
    minutes === null ? 'time since restart not told' : `${round(minutes)} min since restart`,
  ].join(', ');
}

/** How a line that does not count was taken, for "Taken another way". */
function howTaken(line) {
  if (line.evidence.environment === 'simulator') return 'simulator, not evidence';
  if (line.source === 'owner') return 'the owner saw';
  if (line.source === 'mac') return 'read on the Mac';
  return taken(line);
}

/** The part a line answers, or its command when it has none. */
const partOf = (line) => line.part ?? line.cmd;
/** An `error` or a `refused` tells that the question was asked, not what the answer is. */
const isAnswer = (line) => line.status !== 'error' && line.status !== 'refused';

/** The last line for each key, in the order in which the keys came up. */
function lastBy(lines, keyOf) {
  const last = new Map();
  for (const line of lines) last.set(keyOf(line), line);
  return [...last.values()];
}

/** The five cells of one row, and the parts below the table. */
function rowOf({ id, parts }, lines, countedVariant) {
  const own = lines.filter((line) => line.row === id);
  const answers = own.filter((line) => counts(line, { countedVariant }) && isAnswer(line));
  const others = own.filter((line) => !answers.includes(line));
  const last = lastBy(answers, partOf);
  const missing = parts.filter(({ part, by }) => by === 'runner' && !last.some((line) => line.part === part)).map(({ part }) => part);
  const filled = last.map((line) => `${partOf(line)}: ${said(line)}`);
  if (filled.length > 0 && missing.length > 0) filled.push(`${NOT_CHECKED}: ${missing.join(', ')}`);
  return {
    answer: filled.join('; ') || NOT_CHECKED,
    evidence: last.length === 0 ? '' : evidenceOf(answers.at(-1)),
    otherWay: lastBy(others, (line) => `${howTaken(line)} ${partOf(line)}`).map((line) => `${howTaken(line)}: ${partOf(line)}: ${said(line)}`).join('; '),
    details: details(parts, last, others),
  };
}

/** One line for each part a row needs, and for each answer that belongs to no named part. */
function details(parts, last, others) {
  const named = parts.map(({ part, by }) => {
    const line = by === 'mac' || by === 'owner'
      ? others.findLast((other) => other.source === by && other.part === part && isAnswer(other) && other.evidence.environment === 'device')
      : last.find((answer) => answer.part === part);
    const lead = by === 'mac' ? 'read on the Mac, ' : by === 'owner' ? 'the owner saw, ' : '';
    const how = line && lead === '' ? ` (${evidenceOf(line)})` : '';
    return `- ${part}: ${line ? `${lead}${cell(said(line))}${how}` : NOT_CHECKED}`;
  });
  const rest = last.filter((line) => !parts.some(({ part }) => part === line.part));
  return [...named, ...rest.map((line) => `- ${partOf(line)}: ${cell(said(line))} (${evidenceOf(line)})`)];
}

const notesOf = (notes = []) => notes.map(({ part, text }) => (part ? `${part}: ${text}` : text)).join('; ');

/** The lines that were left out, or nothing when none was. */
function leftOut(broken) {
  const files = Object.entries(broken).map(([name, count]) => `${count} ${count === 1 ? 'line' : 'lines'} of \`${name}\``);
  return files.length === 0 ? [] : ['', `Left out, because they were cut short: ${files.join(', ')}.`];
}

/** The whole file as text. The same lines and notes always give the same text. `broken` is what `brokenIn` gives. */
export function render(lines, { notes = {}, countedVariant = 'default', broken = {} } = {}) {
  const ordered = inOrder(lines);
  const rows = ROWS.map((row) => ({ ...row, ...rowOf(row, ordered, countedVariant) }));
  const table = rows.map((row) => {
    const cells = [row.id, row.question, row.answer, row.evidence, row.otherWay, notesOf(notes[row.id])];
    return `| ${cells.map(cell).join(' | ')} |`;
  });
  return `${[
    '# Measurements',
    '',
    'The answers of the device test (Phase 1), one row for each question S1 to S17. This file is written by `node spike/harness/render.mjs` from the lines in `spike/results/`. It is never edited by hand, and `--check` fails when it was.',
    ...leftOut(broken),
    '',
    '## Method',
    '',
    "- A row is answered only by a line taken on the owner's iPhone in the shape the product will ship: installed with `devicectl`, started from its Home Screen icon, with the cable out and no debugger.",
    `- The build that counts is the \`${countedVariant}\` one.`,
    '- A device line taken in any other way stands under "Taken another way" with how it was taken, and answers nothing.',
    '- A simulator line is not evidence and answers nothing. Simulator lines are not kept in this repository.',
    '- What was read on the Mac or seen by the owner is named as such, and answers no row by itself.',
    `- A row or a part that no line answers reads "${NOT_CHECKED}". A call that failed or was refused is no answer.`,
    '- Notes are written by hand in `spike/results/notes.json` and stand in their own column.',
    '',
    '## Answers',
    '',
    '| Number | Question | Answer | Evidence | Taken another way | Notes |',
    '|---|---|---|---|---|---|',
    ...table,
    '',
    '## Choices Phase 3 builds on',
    '',
    ...CHOICES.map(([choice, row]) => `- ${choice} (${row}): ${NOT_CHECKED}`),
    '',
    '## Details',
    ...rows.flatMap((row) => ['', `### ${row.id} (${row.requirement})`, '', ...(row.details.length > 0 ? row.details : [`- ${NOT_CHECKED}`])]),
    ...(notes.meta ? ['', '## Notes about no row', '', cell(notesOf(notes.meta))] : []),
  ].join('\n')}\n`;
}

const readJson = (file) => (existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : {});

/** What the renderer gives for the files in one results folder. */
function renderFolder(folder) {
  const faults = faultsIn(folder);
  if (faults.length > 0) throw new Error(`these lines may not be shown:\n${faults.join('\n')}`);
  const { counted_variant: countedVariant = 'default' } = readJson(join(folder, 'owner-choices.json'));
  if (countedVariant !== 'default' && countedVariant !== 'embedded') throw new Error('counted_variant must be default or embedded');
  const notes = readJson(join(folder, 'notes.json'));
  const lost = Object.keys(notes).filter((id) => id !== 'meta' && !ROWS.some((row) => row.id === id));
  if (lost.length > 0) throw new Error(`notes.json has notes for rows that do not exist: ${lost.join(', ')}`);
  return render(readResults(folder, { skipBroken: true }), { notes, countedVariant, broken: brokenIn(folder) });
}

function main() {
  const { values } = parseArgs({
    options: {
      check: { type: 'boolean', default: false },
      results: { type: 'string', default: join(spike, 'results') },
      out: { type: 'string', default: join(spike, 'MEASUREMENTS.md') },
    },
  });
  const text = renderFolder(values.results);
  if (!values.check) {
    writeFileSync(values.out, text);
    return;
  }
  if (!existsSync(values.out) || readFileSync(values.out, 'utf8') !== text) {
    throw new Error(`${values.out} is not what the renderer gives. Run: node spike/harness/render.mjs`);
  }
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    main();
  } catch (error) {
    process.stderr.write(`${error.message}\n`);
    process.exitCode = 1;
  }
}
