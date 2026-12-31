'use strict';

/**
 * utils/voice-models.js: which engine a mic press uses for every combination of
 * saved keys and a free trial that can or cannot be used, how the lists of
 * OpenRouter and OpenAI are read and kept, what a refused call changes, and
 * when continuous mode may run, and on what.
 *
 * Run: node tests/voice-models.test.js
 */

const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const FILE = path.join(__dirname, '..', 'extension', 'utils', 'voice-models.js');
const M = require(FILE);

const NOW = 1800000000000;
const HOUR = 3600000;
const ROUTER = { openrouter: 'sk-or-1' };
const OPENAI = { openai: 'sk-1' };
const BOTH = { ...ROUTER, ...OPENAI };
const TRIAL = 'fsb:' + M.SPEECH_MODEL;     // the free trial as an engine: FSB's server runs the same Whisper

// A web that answers by address; a missing entry is a network failure.
function web(answers) {
  const calls = [];
  const fetchImpl = async (url, init) => {
    calls.push({ url, headers: init.headers });
    const answer = answers[url];
    if (!answer) throw new TypeError('offline');
    return { status: answer[0], text: async () => (typeof answer[1] === 'string' ? answer[1] : JSON.stringify(answer[1])) };
  };
  return { calls, fetchImpl };
}
const page = (id) => [200, { data: { id, endpoints: [{ tag: 'x' }] } }];
const GOOD = { [M.LISTS.speech]: [200, { id: M.SPEECH_MODEL, endpoints: [{}] }], [M.LISTS.loop]: page(M.LOOP_MODEL) };
const list = (...ids) => [200, { object: 'list', data: ids.map((id) => ({ id })) }];
const check = (answers, keys, state, now) => M.check({ keys, state, now: now || NOW, ...web(answers) });
const engines = (over) => M.route({ provider: 'auto', keys: {}, state: null, now: NOW, trial: true, ...over }).map((e) => e.engine + (e.model ? ':' + e.model : ''));

test('the locked names', () => {
  assert.strictEqual(M.SPEECH_MODEL, 'openai/whisper-large-v3-turbo');
  assert.strictEqual(M.LOOP_MODEL, 'nvidia/nemotron-3.5-lightning');
  assert.strictEqual(M.DEFAULT_PROVIDER, 'auto');
  assert.strictEqual(M.TRIAL, 'fsb');
});

test('auto: OpenRouter, then OpenAI, then the free trial, then the browser', async () => {
  const state = await check({ ...GOOD, [M.LISTS.openai]: list('gpt-5', 'whisper-1', 'gpt-transcribe') }, BOTH);
  assert.deepStrictEqual(engines({ keys: BOTH, state }), ['openrouter:' + M.SPEECH_MODEL, 'openai:gpt-transcribe', TRIAL, 'browser']);
  assert.deepStrictEqual(engines({ keys: ROUTER, state }), ['openrouter:' + M.SPEECH_MODEL, TRIAL, 'browser']);
  assert.deepStrictEqual(engines({ keys: OPENAI, state }), ['openai:gpt-transcribe', TRIAL, 'browser']);
  assert.deepStrictEqual(engines({}), [TRIAL, 'browser']);
  assert.deepStrictEqual(M.route({ provider: 'auto', keys: {}, state: null, now: NOW, trial: true })[0], { engine: 'fsb', model: M.SPEECH_MODEL },
    'the trial is an engine like a key: a model, and no cap of its own');
});

test('a trial that cannot be used is left out, and only a plain yes puts it in', () => {
  for (const trial of [false, undefined, null, 'yes', 1, {}]) {
    assert.deepStrictEqual(engines({ trial }), ['browser'], String(trial));
    assert.deepStrictEqual(engines({ trial, provider: 'fsb' }), ['browser'], 'chosen, and still not there: ' + String(trial));
    assert.deepStrictEqual(engines({ trial, keys: ROUTER }), ['openrouter:' + M.SPEECH_MODEL, 'browser']);
  }
});

test('the other choices keep to their own engines', () => {
  assert.deepStrictEqual(engines({ provider: 'whisper', keys: BOTH }), ['openrouter:' + M.SPEECH_MODEL, 'openai:gpt-transcribe', 'browser']);
  assert.deepStrictEqual(engines({ provider: 'whisper' }), ['browser'], 'a chosen own key never falls to the trial');
  assert.deepStrictEqual(engines({ provider: 'fsb', keys: BOTH }), [TRIAL, 'browser'], 'a chosen trial is used before a key');
  assert.deepStrictEqual(engines({ provider: 'browser', keys: BOTH }), ['browser']);
  assert.strictEqual(M.normalizeProvider('nonsense'), 'auto');
  assert.deepStrictEqual(engines({ provider: undefined, keys: ROUTER })[0], 'openrouter:' + M.SPEECH_MODEL);
});

test('a microphone outside the browser has every engine but the browser\'s own', () => {
  // Safari: no page recognises speech there. FSB's Mac app hears, and its frames feed a key or the trial alike.
  const native = (over) => engines({ without: M.NATIVE_WITHOUT, ...over });
  assert.deepStrictEqual(M.NATIVE_WITHOUT, ['browser']);
  assert.deepStrictEqual(native({ keys: BOTH }), ['openrouter:' + M.SPEECH_MODEL, 'openai:gpt-transcribe', TRIAL]);
  assert.deepStrictEqual(native({ keys: OPENAI }), ['openai:gpt-transcribe', TRIAL]);
  assert.deepStrictEqual(native({}), [TRIAL], 'no key: the trial');
  assert.deepStrictEqual(native({ trial: false }), [], 'no key and no trial, no engine: the caller says so');
  assert.deepStrictEqual(native({ provider: 'fsb', keys: ROUTER }), [TRIAL], 'the trial can be chosen there too');
  for (const provider of ['browser', 'whisper', 'auto']) {
    assert.deepStrictEqual(native({ provider, keys: ROUTER, trial: false }), ['openrouter:' + M.SPEECH_MODEL], provider + ' reads as a choice this build has');
  }
  // One engine can be missing alone, and a list of none changes nothing.
  assert.deepStrictEqual(engines({ without: ['fsb'], keys: ROUTER }), ['openrouter:' + M.SPEECH_MODEL, 'browser']);
  assert.deepStrictEqual(engines({ without: ['fsb'], provider: 'fsb', keys: ROUTER }), ['openrouter:' + M.SPEECH_MODEL, 'browser'], 'a trial this build lacks reads as Automatic');
  assert.deepStrictEqual(engines({ without: [], keys: ROUTER }), engines({ keys: ROUTER }));
  assert.deepStrictEqual(engines({ without: 'browser', keys: ROUTER }), engines({ keys: ROUTER }), 'what is no list is none');
});

test('to tell voices apart FSB needs the sound, which the browser keeps to itself', () => {
  const lock = (over) => M.routeForLock({ provider: 'auto', keys: {}, state: null, now: NOW, trial: true, ...over }).map((one) => one.engine);
  assert.deepStrictEqual(lock({ keys: BOTH }), ['openrouter', 'openai', 'fsb']);
  assert.deepStrictEqual(lock({}), ['fsb']);
  assert.deepStrictEqual(lock({ trial: false }), []);
  assert.deepStrictEqual([lock({ provider: 'whisper' }), lock({ provider: 'fsb', keys: BOTH })], [[], ['fsb']]);
  assert.deepStrictEqual(lock({ provider: 'browser', keys: BOTH }), [], 'who picked the browser is not moved to a key or the credits');
});

test('an OpenAI key gets the best model its list names', async () => {
  for (const [ids, want] of [
    [['whisper-large-v3-turbo', 'gpt-transcribe', 'whisper-1'], 'openai:whisper-large-v3-turbo'],
    [['whisper-1', 'gpt-4o-transcribe'], 'openai:whisper-1'],
    [['gpt-5'], TRIAL]
  ]) {
    const state = await check({ [M.LISTS.openai]: list(...ids) }, OPENAI);
    assert.strictEqual(engines({ keys: OPENAI, state })[0], want);
  }
});

test('a check reads public pages without the key, and OpenAI with its own', async () => {
  const w = web({ ...GOOD, [M.LISTS.openai]: list('gpt-transcribe') });
  const state = await M.check({ keys: BOTH, now: NOW, fetchImpl: w.fetchImpl });
  assert.deepStrictEqual(w.calls.map((c) => [c.url, c.headers.Authorization]).sort(), [
    [M.LISTS.openai, 'Bearer sk-1'], [M.LISTS.speech, undefined], [M.LISTS.loop, undefined]
  ].sort());
  assert.ok(!JSON.stringify(state).includes('sk-'), 'no key is kept in the state');
  const none = web({});
  await M.check({ keys: {}, now: NOW, fetchImpl: none.fetchImpl });
  assert.strictEqual(none.calls.length, 0, 'no key, no request');
});

test('a check is due after a day, at once for a new key, and soon after a failure', async () => {
  const state = await check(GOOD, ROUTER);
  assert.deepStrictEqual(M.due(state, ROUTER, NOW + HOUR), []);
  assert.deepStrictEqual(M.due(state, ROUTER, NOW + 25 * HOUR), ['openrouter']);
  assert.deepStrictEqual(M.due(state, { openrouter: 'sk-or-2' }, NOW + 1), ['openrouter']);
  assert.deepStrictEqual(M.due(state, BOTH, NOW + 1), ['openai']);
  assert.deepStrictEqual(M.due(null, {}, NOW), []);
  const offline = await check({}, ROUTER);
  assert.deepStrictEqual([M.due(offline, ROUTER, NOW + 1), M.due(offline, ROUTER, NOW + M.RETRY_CHECK_MS)], [[], ['openrouter']]);
});

test('a check with no answer keeps the last one', async () => {
  const state = await check({}, ROUTER, await check(GOOD, ROUTER), NOW + 25 * HOUR);
  assert.strictEqual(M.continuous({ voiceOn: true, keys: ROUTER, state, now: NOW }).ok, true);
  const garbage = await check({ [M.LISTS.speech]: [200, '<html>'], [M.LISTS.loop]: [500, {}], [M.LISTS.openai]: [401, { error: {} }] }, BOTH);
  assert.deepStrictEqual([garbage.openrouter.speech, garbage.openrouter.loop, garbage.openai.models], [null, null, null]);
});

test('a refused call moves the next press on', async () => {
  const keys = BOTH;
  const state = await check({ ...GOOD, [M.LISTS.openai]: list('gpt-transcribe', 'whisper-1') }, keys);
  const missing = M.refused(state, keys, 'openrouter', 'missing_model', M.SPEECH_MODEL, NOW);
  assert.strictEqual(engines({ keys, state: missing })[0], 'openai:gpt-transcribe');
  assert.strictEqual(M.continuous({ voiceOn: true, keys, state: missing, now: NOW }).reason, 'no_speech_model');
  assert.strictEqual(engines({ keys, state: M.refused(missing, keys, 'openai', 'missing_model', 'gpt-transcribe', NOW) })[0], 'openai:whisper-1');

  const auth = M.refused(state, keys, 'openrouter', 'auth', M.SPEECH_MODEL, NOW);
  assert.strictEqual(engines({ keys, state: auth })[0], 'openai:gpt-transcribe');
  assert.strictEqual(M.continuous({ voiceOn: true, keys, state: auth, now: NOW }).reason, 'key_refused');
  assert.strictEqual(engines({ keys, state: auth, now: NOW + M.REFUSED_MS })[0], 'openrouter:' + M.SPEECH_MODEL, 'for some hours');
  assert.strictEqual(engines({ keys, state: M.clearRefusals(auth) })[0], 'openrouter:' + M.SPEECH_MODEL);
  assert.strictEqual(engines({ keys: { openrouter: 'sk-or-2' }, state: auth })[0], 'openrouter:' + M.SPEECH_MODEL, 'another key starts afresh');
  // What the trial's server refuses is kept with the trial (utils/fsb-trial.js), not here.
  assert.deepStrictEqual(M.refused(state, keys, 'fsb', 'trial', M.SPEECH_MODEL, NOW), M.normalizeState(state));
});

test('continuous mode needs voice input, an OpenRouter key and both models', async () => {
  const good = await check(GOOD, ROUTER);
  const ask = (over) => M.continuous({ voiceOn: true, keys: ROUTER, state: good, now: NOW, ...over });
  assert.deepStrictEqual(ask(), { ok: true, reason: '', service: 'openrouter' });
  assert.deepStrictEqual(ask({ voiceOn: false }), { ok: false, reason: 'voice_off', service: '' });
  assert.strictEqual(ask({ voiceOn: false }).reason, 'voice_off');
  assert.strictEqual(ask({ keys: OPENAI }).reason, 'no_key');
  assert.strictEqual(ask({ state: null }).reason, 'unchecked');
  const missing = (url) => check({ ...GOOD, [url]: [404, { error: { code: 404 } }] }, ROUTER);
  assert.strictEqual(ask({ state: await missing(M.LISTS.speech) }).reason, 'no_speech_model');
  assert.strictEqual(ask({ state: await missing(M.LISTS.loop) }).reason, 'no_loop_model');
  const unserved = await check({ ...GOOD, [M.LISTS.loop]: [200, { data: { id: M.LOOP_MODEL, endpoints: [] } }] }, ROUTER);
  assert.strictEqual(ask({ state: unserved }).reason, 'no_loop_model', 'a model nobody serves is missing');
});

test('the free trial runs continuous mode where no key of the user\'s can', async () => {
  const good = await check(GOOD, ROUTER);
  const ask = (over) => M.continuous({ voiceOn: true, keys: ROUTER, state: good, now: NOW, trial: true, ...over });
  const onTrial = { ok: true, reason: '', service: 'fsb' };
  assert.deepStrictEqual(ask(), { ok: true, reason: '', service: 'openrouter' }, 'a key that can do it comes first');
  assert.deepStrictEqual(ask({ keys: {} }), onTrial, 'no key at all');
  assert.deepStrictEqual(ask({ keys: OPENAI }), onTrial, 'an OpenAI key runs no continuous mode');
  const missing = (url) => check({ ...GOOD, [url]: [404, { error: { code: 404 } }] }, ROUTER);
  assert.deepStrictEqual(ask({ state: await missing(M.LISTS.speech) }), onTrial);
  assert.deepStrictEqual(ask({ state: await missing(M.LISTS.loop) }), onTrial);
  assert.deepStrictEqual(ask({ state: M.refused(good, ROUTER, 'openrouter', 'billing', M.SPEECH_MODEL, NOW) }), onTrial, 'a key without credit');
  assert.strictEqual(ask({ state: null }).reason, 'unchecked', 'a key nobody has checked is asked first');
  assert.strictEqual(ask({ voiceOn: false }).reason, 'voice_off');
  for (const trial of [false, undefined, 'yes', 1]) {
    assert.deepStrictEqual(ask({ keys: {}, trial }), { ok: false, reason: 'no_key', service: '' }, 'only a plain yes: ' + String(trial));
  }
});

test('a broken stored state counts as none', () => {
  for (const raw of [undefined, 'x', [], { openrouter: 4, openai: { models: 'gpt' } }]) {
    assert.deepStrictEqual(M.normalizeState(raw), M.normalizeState(null));
  }
});

test('it loads as one global and touches no chrome API', () => {
  const source = fs.readFileSync(FILE, 'utf8');
  const context = vm.createContext({ AbortController, setTimeout, clearTimeout });
  vm.runInContext(source, context);
  assert.strictEqual(vm.runInContext('FsbVoiceModels.SPEECH_MODEL', context), M.SPEECH_MODEL);
  assert.ok(!/console\.|chrome\.storage\.local\.(get|set)/.test(source));
});
