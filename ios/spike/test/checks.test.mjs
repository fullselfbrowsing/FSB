import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { checkLines, shortfallOf } from '../harness/checks.mjs';
import { buildLine } from '../harness/results.mjs';
import { COMMANDS, ROWS } from '../harness/rows.mjs';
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
  const wanted = ['S5', 'S6', 'S9', 'S16'].flatMap((id) => partsOf(id).map((part) => `${id} ${part}`));
  for (const place of [...wanted, 'S4 eager', 'S4 settings']) assert.ok(reached.has(place), `no step for ${place}`);
});
