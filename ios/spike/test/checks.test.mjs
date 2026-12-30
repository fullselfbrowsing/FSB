import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { shortfallOf } from '../harness/checks.mjs';

const switches = (value) => ({ cmd: 'switch_series', status: 'value', value: { times: 50, right: 50, left_clean: true, ...value } });

test('the rehearsal fails when fewer than 45 of 50 switches are right, or when the screen is not left clean', () => {
  assert.equal(shortfallOf(switches()), null);
  assert.equal(shortfallOf(switches({ right: 45 })), null);
  for (const value of [{ right: 44 }, { right: 0 }, { left_clean: false }, { right: undefined }]) {
    assert.match(shortfallOf(switches(value)), /a bug check and not evidence/, JSON.stringify(value));
  }
});

test('a minimum is for the lines that it names only', () => {
  assert.equal(shortfallOf(switches({ times: 8, right: 7 })), null, 'a short series of a later plan has no minimum');
  assert.equal(shortfallOf({ cmd: 'switch_series', status: 'probe_missing', value: {} }), null);
  assert.equal(shortfallOf({ cmd: 'evidence', status: 'value', value: {} }), null);
  const web = { cmd: 'web_content', status: 'value', value: { target: 'safari', expected_link_found: false } };
  assert.match(shortfallOf(web), /the link of the known page/);
});

test('a script for the Mac gives the start of the runner five minutes, because Xcode takes long beside other work', () => {
  for (const name of ['smoke', 'rehearsal']) {
    const script = JSON.parse(readFileSync(new URL(`../harness/scripts/${name}.json`, import.meta.url), 'utf8'));
    for (const step of script.filter(({ wait }) => wait)) assert.ok(step.timeout_s >= 300, `${name}: ${step.timeout_s} s`);
  }
});
