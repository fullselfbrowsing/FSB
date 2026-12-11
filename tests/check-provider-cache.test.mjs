// Offline test of scripts/check-provider-cache.mjs, the opt-in live check.
// Nothing is sent: fetch is replaced by a fake provider for each case.
// Run: node tests/check-provider-cache.test.mjs

import assert from 'node:assert/strict';
import test from 'node:test';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';

const require = createRequire(import.meta.url);
const Context = require('../extension/ai/loop-context.js');
const quiet = async (work) => {
  const log = console.log;
  const lines = [];
  console.log = (...args) => lines.push(args.join(' '));
  try { return { value: await work(), lines }; } finally { console.log = log; }
};
const { value: check } = await quiet(() => import('../scripts/check-provider-cache.mjs'));
const { PROVIDERS, NOTE_STEP, NOTE, buildRequest, carriesNote, checkProvider, modelFor } = check;
const byKey = (key) => PROVIDERS.find((p) => p.key === key);
const WIRES = { xai: 'chat', anthropic: 'anthropic', gemini: 'gemini' };
const count = (text, part) => text.split(part).length - 1;

// The conversation turns of a body, with cache marks removed so that one
// request can be compared with the next. A cache mark turns an Anthropic
// message's string content into one text block, which the API reads as the
// same content, so string content is written as that block here.
function turns(wire, body) {
  const list = wire === 'gemini' ? body.contents : body.messages;
  const plain = JSON.parse(JSON.stringify(list, (key, value) => (key === 'cache_control' ? undefined : value)));
  if (wire !== 'anthropic') return plain;
  return plain.map((m) => (typeof m.content === 'string' ? Object.assign({}, m, { content: [{ type: 'text', text: m.content }] }) : m));
}

test('the note rides on the results of step ' + NOTE_STEP + ', in the place the loop puts it', () => {
  assert.equal(NOTE_STEP, 2);
  for (const [key, wire] of Object.entries(WIRES)) {
    const provider = byKey(key);
    const body = buildRequest(provider, 'm', NOTE_STEP + 1);
    assert.equal(count(JSON.stringify(body), JSON.stringify(NOTE).slice(1, -1)), 1, key + ': the note is sent once');
    const list = turns(wire, body);
    if (wire === 'anthropic') {
      const last = list[list.length - 1];
      assert.equal(last.role, 'user');
      assert.deepEqual(last.content.map((b) => b.type), ['tool_result', 'text'], 'anthropic: one user turn, results then the note');
      assert.equal(last.content[1].text, NOTE);
    } else if (wire === 'gemini') {
      const [results, note] = list.slice(-2);
      assert.equal(results.role, 'user');
      assert.ok(results.parts.every((p) => p.functionResponse), 'gemini: a turn of function responses');
      assert.deepEqual(note, { role: 'user', parts: [{ text: NOTE }] }, 'gemini: then the note as a user turn of its own');
    } else {
      const [result, note] = list.slice(-2);
      assert.equal(result.role, 'tool');
      assert.deepEqual(note, { role: 'user', content: NOTE }, 'chat: a user message after the tool message');
    }
  }
});

test('the note is a counter note, the kind the loop sends with the tool results', () => {
  assert.equal(NOTE, Context.NOTES.repeats(3, '"Clicking Next page"'));
  // If the loop stops sending counter notes through resultMessages, the check
  // no longer sends what a run sends and needs changing with it.
  const loop = readFileSync(new URL('../extension/ai/agent-loop-next.js', import.meta.url), 'utf8');
  assert.match(loop, /run\.notes\.push\(Context\.NOTES\.repeats\(/);
  assert.match(loop, /Provider\.resultMessages\(providerKey, results, run\.notes\.splice\(0\)\.join\('\\n'\)\)/);
});

test('which requests carry the note', () => {
  for (const key of Object.keys(WIRES)) {
    const provider = byKey(key);
    const has = (body) => JSON.stringify(body).includes(JSON.stringify(NOTE).slice(1, -1));
    assert.equal(has(buildRequest(provider, 'm', NOTE_STEP)), false, key + ': not before the step that adds it');
    assert.equal(has(buildRequest(provider, 'm', NOTE_STEP + 2)), true, key + ': and on every later request');
    assert.equal(has(buildRequest(provider, 'm', NOTE_STEP + 1, 'tools', 'next', { withNote: false })), false, key + ': withNote false leaves it out');
    assert.equal(has(buildRequest(provider, 'm', NOTE_STEP + 1, 'text')), false, key + ': the plain-text history has none');
    assert.equal(has(buildRequest(provider, 'm', NOTE_STEP + 1, 'tools', 'legacy')), false, key + ': the old loop shape has none');
  }
  assert.deepEqual([1, 2, 3, 4].map((n) => carriesNote(n)), [false, false, true, true]);
  assert.equal(carriesNote(3, 'text'), false);
  assert.equal(carriesNote(3, 'tools', 'legacy'), false);
});

test('each request extends the one before it, the note included', () => {
  for (const [key, wire] of Object.entries(WIRES)) {
    const provider = byKey(key);
    for (let n = 1; n < 5; n += 1) {
      const before = turns(wire, buildRequest(provider, 'm', n));
      const after = turns(wire, buildRequest(provider, 'm', n + 1));
      assert.ok(after.length > before.length, key + ': request ' + (n + 1) + ' is longer');
      assert.deepEqual(after.slice(0, before.length), before, key + ': request ' + (n + 1) + ' starts with request ' + n);
    }
  }
});

// A fake provider. `reject(body, attempt)` returns false to answer 200, true
// for a 400, another status number for that status, or 'network' to fail the
// way fetch does when the connection drops.
function fakeFetch(wire, reject) {
  const sent = [];
  const usage = {
    chat: { usage: { prompt_tokens: 100, completion_tokens: 2, prompt_tokens_details: { cached_tokens: 80 } } },
    anthropic: { usage: { input_tokens: 10, cache_read_input_tokens: 80, cache_creation_input_tokens: 10, output_tokens: 2 } },
    gemini: { usageMetadata: { promptTokenCount: 100, cachedContentTokenCount: 80, candidatesTokenCount: 2 } }
  }[wire];
  const fetch = async (_url, init) => {
    const body = JSON.parse(init.body);
    sent.push(body);
    const answer = reject(body, sent.length);
    if (answer === 'network') throw new TypeError('fetch failed');
    if (answer) return { ok: false, status: answer === true ? 400 : answer, text: async () => '{"error":{"message":"rejected by the fake"}}' };
    return { ok: true, status: 200, text: async () => JSON.stringify(usage) };
  };
  return { fetch, sent };
}

async function runCheck(key, reject, steps = 4) {
  const fake = fakeFetch(WIRES[key], reject);
  const realFetch = globalThis.fetch;
  globalThis.fetch = fake.fetch;
  try {
    const { value, lines } = await quiet(() => checkProvider(byKey(key), 'test-key', steps, false, 'next', { pause: 0 }));
    return { ok: value, lines, sent: fake.sent };
  } finally {
    globalThis.fetch = realFetch;
  }
}
const noted = (body) => JSON.stringify(body).includes(JSON.stringify(NOTE).slice(1, -1));

test('a provider that accepts everything: the note is reported as accepted', async () => {
  for (const key of Object.keys(WIRES)) {
    const run = await runCheck(key, () => false);
    assert.equal(run.ok, true, key);
    assert.equal(run.sent.length, 4, key + ': four requests');
    assert.deepEqual(run.sent.map(noted), [false, false, true, true], key + ': the note on requests 3 and 4');
    assert.ok(run.lines.some((l) => l.includes('requests 3 to 4 carried a harness note') && l.includes('accepted')), key + ': ' + run.lines.join(' / '));
    assert.ok(run.lines.some((l) => l.startsWith('  verdict: cached tokens on 3 of 3')), key + ': the cache verdict still prints');
  }
});

test('a provider that refuses the note: the run fails and names the note', async () => {
  for (const key of Object.keys(WIRES)) {
    const run = await runCheck(key, (body) => noted(body));
    assert.equal(run.ok, false, key + ': the check fails');
    assert.equal(run.sent.length, 4, key + ': requests 1 and 2, request 3 with the note, then request 3 without it');
    assert.deepEqual(run.sent.map(noted), [false, false, true, false], key);
    const expected = JSON.parse(JSON.stringify(buildRequest(byKey(key), modelFor(byKey(key)), 3, 'tools', 'next', { withNote: false })));
    assert.deepEqual(run.sent[3], expected, key + ': the retry is the same request without the note');
    assert.ok(run.lines.some((l) => l.includes('request 3 was rejected with the harness note') && l.includes('accepted without it')), key + ': ' + run.lines.join(' / '));
    assert.ok(!run.lines.some((l) => l.includes('starting again with plain-text history')), key + ': it does not fall back to plain text');
  }
});

test('a provider that refuses tool-call history: the old fallback, and no word about the note', async () => {
  for (const key of Object.keys(WIRES)) {
    // Any synthetic tool call in the history is refused, note or not.
    const run = await runCheck(key, (body) => /call_check_|toolu_check_/.test(JSON.stringify(body)));
    assert.equal(run.ok, true, key + ': plain-text history carries the check');
    assert.ok(run.lines.some((l) => l.includes('starting again with plain-text history, which carries no harness note')), key + ': ' + run.lines.join(' / '));
    assert.ok(!run.lines.some((l) => l.includes('rejected with the harness note')), key + ': the note is not blamed');
    assert.ok(!run.lines.some((l) => l.includes('carried a harness note')), key + ': and not reported as accepted');
    assert.equal(run.sent.filter(noted).length, 0, key + ': request 2 is refused before any note is sent');
  }
});

test('a provider that refuses request 3 with or without the note: the note is not blamed', async () => {
  for (const key of Object.keys(WIRES)) {
    // The second synthetic step is refused whatever comes with it.
    const run = await runCheck(key, (body) => /call_check_2|toolu_check_2/.test(JSON.stringify(body)));
    assert.equal(run.ok, true, key);
    assert.deepEqual(run.sent.slice(0, 4).map(noted), [false, false, true, false], key + ': request 3, then request 3 without the note');
    assert.ok(!run.lines.some((l) => l.includes('rejected with the harness note')), key + ': ' + run.lines.join(' / '));
    assert.ok(run.lines.some((l) => l.includes('starting again with plain-text history')), key + ': it falls back to plain text');
  }
});

test('a refused note whose retry fails for another reason is inconclusive, not a pass', async () => {
  for (const key of Object.keys(WIRES)) {
    for (const retryFailure of [503, 529, 429, 'network']) {
      // The note is refused; the retry without it (the fourth fetch) fails.
      const run = await runCheck(key, (body, attempt) => (attempt === 4 ? retryFailure : noted(body)));
      const label = key + ' with ' + retryFailure + ' on the retry';
      assert.equal(run.ok, false, label + ': the check fails');
      assert.equal(run.sent.length, 4, label + ': nothing is sent after the retry');
      assert.ok(run.lines.some((l) => l.startsWith('  inconclusive: request 3 was rejected with the harness note') && l.includes('failed for another reason')), label + ': ' + run.lines.join(' / '));
      assert.ok(!run.lines.some((l) => l.includes('starting again with plain-text history')), label + ': the history is not blamed');
    }
  }
});
