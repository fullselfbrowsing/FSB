'use strict';

/**
 * The FSB free trial as a provider of the autopilot.
 *
 * To the loop the trial is one more provider, `fsb`: FSB's server in
 * OpenRouter's shape, one model, and a trial ID where the others have an API
 * key. Covered here, with the worker's own code and a made-up store:
 *   - the pi host's entry (the bundle the offscreen page loads);
 *   - what a run reads before its first step, and the ID it makes;
 *   - the server's refusals in the user's words, and the state they leave;
 *   - the state after a run;
 *   - the one-time choice of provider on install and update.
 *
 * Run: node --test tests/fsb-trial-provider.test.js
 */

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');
const { readWorkerSource } = require('./helpers/worker-source.js');

const ROOT = path.join(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(ROOT, file), 'utf8');
const Trial = require('../extension/utils/fsb-trial.js');
const { Config } = require('../extension/config/config.js');
const { PROVIDER_CONFIGS } = require('../extension/ai/universal-provider.js');
const { MODEL_PRICING } = require('../extension/ai/cost-tracker.js');

const MODEL = Trial.CONTRACT.CHAT_MODEL;
const ID = '3f0c2a54-7b1e-4c7d-9a52-0d6f1e2b3c4d';
const copy = (value) => JSON.parse(JSON.stringify(value));

// chrome.storage.local over a plain object, with every write kept.
function store(initial) {
  const data = copy(initial || {});
  const writes = [];
  return {
    data, writes,
    local: {
      async get(keys) {
        const wanted = keys == null ? Object.keys(data) : typeof keys === 'string' ? [keys] : Array.isArray(keys) ? keys : Object.keys(keys);
        return Object.fromEntries(wanted.filter((key) => key in data).map((key) => [key, copy(data[key])]));
      },
      async set(values) { writes.push(copy(values)); Object.assign(data, copy(values)); }
    }
  };
}

// The loop's provider module against a store, and a server that answers `reply`.
function provider(initial, reply) {
  const kept = store(initial);
  const asked = [];
  global.chrome = { storage: { local: kept.local } };
  global.fetch = async (url, init) => {
    asked.push({ url: String(url), headers: copy((init && init.headers) || {}) });
    if (reply === null) throw new TypeError('Failed to fetch');
    return { status: 200, text: async () => JSON.stringify(reply) };
  };
  delete require.cache[require.resolve('../extension/ai/loop-provider.js')];
  return { Provider: require('../extension/ai/loop-provider.js'), kept, asked };
}

test('the pi host sends the trial to FSB\'s server, as OpenRouter, with its one model', () => {
  // The bundle is a page script: it gets the web's globals, which Node has too,
  // and no `process`, as in the offscreen page.
  const sandbox = { console, fetch: async () => { throw new Error('no network in this test'); } };
  for (const name of ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'queueMicrotask', 'structuredClone', 'atob', 'btoa',
    'URL', 'URLSearchParams', 'TextEncoder', 'TextDecoder', 'TextEncoderStream', 'TextDecoderStream', 'AbortController', 'AbortSignal',
    'Response', 'Request', 'Headers', 'ReadableStream', 'WritableStream', 'TransformStream', 'Blob', 'FormData', 'Event', 'EventTarget',
    'crypto', 'performance']) sandbox[name] = globalThis[name];
  sandbox.globalThis = sandbox;
  sandbox.self = sandbox;
  vm.runInNewContext(read('extension/dist/offscreen/pi-host.js'), sandbox, { filename: 'pi-host.js' });
  const host = sandbox.FsbPiHost;
  const model = host.resolveModel({ provider: 'fsb', id: MODEL });
  assert.equal(model.baseUrl, Trial.API_BASE_URL, 'the address is the trial module\'s');
  assert.equal(model.provider, 'openrouter');
  assert.equal(model.api, 'openai-completions');
  assert.equal(model.id, MODEL);
  assert.deepEqual(Array.from(model.input), ['text'], 'it is given text only: the trial sends no screenshot');
  // A step reasons as the model does by default; a small question (a title, the sorting of voice mode) can still ask for none.
  assert.equal(model.reasoning, true);
  assert.equal(model.thinkingLevelMap.off, null, 'a step sends no reasoning setting');
  assert.equal(model.listedLevels.off, 'none', 'and an off is one the model knows');
  assert.equal(model.contextWindow, 262144);

  const moved = host.resolveModel({ provider: 'fsb', id: MODEL, baseUrl: 'https://elsewhere.test/v1' });
  assert.equal(moved.baseUrl, Trial.API_BASE_URL, 'a request cannot send the trial ID to another address');
  assert.throws(() => host.resolveModel({ provider: 'fsb', id: 'openai/gpt-4o' }), /Complimentary Credits do not offer openai\/gpt-4o\./);

  const source = read('extension/offscreen/pi-host.js');
  assert.ok(source.includes("const TRIAL_BASE_URL = '" + Trial.API_BASE_URL + "';"), 'the source holds the same address as the bundle');
});

test('the trial is listed wherever a provider is, with its ID in the place of a key', () => {
  assert.equal(PROVIDER_CONFIGS.fsb.keyField, Trial.KEYS.id);
  assert.equal(Config.DEFAULT_MODELS.fsb, MODEL);
  assert.deepEqual(new Config().availableModels.fsb.map((model) => model.id), [MODEL]);
  assert.equal(new Config().defaults.modelProvider, Trial.PROVIDER);
  assert.equal(new Config().defaults.modelName, MODEL);
  assert.ok(MODEL_PRICING[MODEL], 'a run on the trial shows a cost');
  const discovery = require('../extension/ai/model-discovery.js');
  assert.deepEqual(discovery.FALLBACK_MODELS.fsb, new Config().availableModels.fsb, 'the two built-in lists are the same');
});

test('the trial\'s model list is known without asking anyone', async () => {
  const discovery = require('../extension/ai/model-discovery.js');
  global.fetch = async () => { throw new Error('the trial asks no provider for its list'); };
  const found = await discovery.discoverModels('fsb', '');
  assert.equal(found.ok, true);
  assert.equal(found.source, 'fixed');
  assert.deepEqual(found.models.map((model) => model.id), [MODEL]);
});

test('a run on an install that never chose a provider runs on the trial, with an ID made for it', async () => {
  const { Provider, kept } = provider({});
  const settings = await Provider.loadSettings({}, {});
  assert.equal(settings.providerKey, 'fsb');
  assert.equal(settings.model, MODEL);
  assert.equal(settings.windowTokens, 262144);
  assert.equal(settings.instance.config.keyField, 'fsbTrialId');
  const id = settings.instance.settings.fsbTrialId;
  assert.ok(Trial.isTrialId(id), 'the run carries a trial ID as its key');
  assert.equal(kept.data.fsbTrialId, id, 'and the ID is stored for the next run');
  assert.equal(await Provider.missingKey(), '', 'no key is asked for');
});

test('the trial runs its own model, whatever was saved for another provider, and keeps its ID', async () => {
  const { Provider, kept } = provider({ modelProvider: 'fsb', modelName: 'grok-4-1-fast', fsbTrialId: ID });
  const settings = await Provider.loadSettings({}, {});
  assert.equal(settings.model, MODEL);
  assert.equal(settings.instance.settings.fsbTrialId, ID);
  assert.deepEqual(kept.writes, [], 'a stored ID is not replaced');
});

test('a saved provider is left alone, and still asked for its key', async () => {
  const { Provider, kept } = provider({ modelProvider: 'openrouter', modelName: 'openai/gpt-4o' });
  const settings = await Provider.loadSettings({}, {});
  assert.equal(settings.providerKey, 'openrouter');
  assert.equal(settings.model, 'openai/gpt-4o');
  assert.equal('fsbTrialId' in kept.data, false, 'no trial ID is made for a run that is not on the trial');
  assert.equal(await Provider.missingKey(), 'OpenRouter');
});

test('a refusal of the trial\'s server is told in the user\'s words and kept in the state', async () => {
  const now = Date.UTC(2027, 0, 10, 12);
  const on = { providerKey: 'fsb' };
  for (const [reason, sentence, phase] of [
    ['trial_spent', 'Your Complimentary Credits are used up. Add an API key of your own in settings to keep going.', 'over'],
    ['trial_expired', 'Your Complimentary Credits have expired. Add an API key of your own in settings to keep going.', 'over'],
    ['trial_paused', 'Complimentary Credits are paused at the moment. Add an API key of your own in settings to keep going now.', 'paused'],
    ['new_id_limit', 'No more Complimentary Credits can start on this network today. Try again tomorrow, or add an API key of your own in settings.', 'limit'],
    ['disabled', 'Complimentary Credits are not available right now. Try again later, or add an API key of your own in settings.', 'unavailable']
  ]) {
    const { Provider, kept } = provider({ fsbTrialId: ID });
    const told = await Provider.trialRefusal(on, '402 ' + Trial.CONTRACT.ERROR_PREFIX + reason + ' and the rest of the error', now);
    assert.deepEqual(told, { reason, text: sentence }, reason);
    const view = Trial.view(kept.data.fsbTrialState, now);
    assert.equal(view.phase, phase, reason + ' leaves the trial ' + phase);
    assert.equal(view.usable, false);
  }
});

test('a refusal that says nothing about the trial itself changes no state', async () => {
  const on = { providerKey: 'fsb' };
  for (const reason of ['busy', 'rate_limited', 'timeout', 'upstream_error', 'invalid_request']) {
    const { Provider, kept } = provider({ fsbTrialId: ID });
    const told = await Provider.trialRefusal(on, Trial.CONTRACT.ERROR_PREFIX + reason);
    assert.equal(told.reason, reason);
    assert.ok(told.text.length > 0, reason + ' has words for the user');
    assert.deepEqual(kept.writes, [], reason + ' is not kept');
  }
});

test('other providers and other errors are not read as the trial\'s', async () => {
  const { Provider, kept } = provider({});
  assert.equal(await Provider.trialRefusal({ providerKey: 'openrouter' }, Trial.CONTRACT.ERROR_PREFIX + 'trial_spent'), null);
  assert.equal(await Provider.trialRefusal({ providerKey: 'fsb' }, '401 Unauthorized'), null);
  assert.equal(await Provider.trialRefusal(null, Trial.CONTRACT.ERROR_PREFIX + 'trial_spent'), null);
  assert.deepEqual(kept.writes, []);
});

test('after a run the server is asked how the trial stands, and the answer is kept', async () => {
  const now = Date.UTC(2027, 0, 10, 12);
  const endsAt = new Date(now + 20 * 24 * 60 * 60 * 1000).toISOString();
  const reply = { ok: true, state: 'active', usedUsd: 0.12, limitUsd: 1, days: 30, startedAt: new Date(now - 1000).toISOString(), endsAt, pausedUntil: null };
  const { Provider, kept, asked } = provider({ fsbTrialId: ID }, reply);
  const state = await Provider.trialSettle({ providerKey: 'fsb' }, now);
  assert.equal(asked.length, 1);
  assert.equal(asked[0].url, Trial.URLS.status);
  assert.deepEqual(asked[0].headers, { Authorization: 'Bearer ' + ID });
  assert.equal(state.usedUsd, 0.12);
  assert.equal(kept.data.fsbTrialState.state, 'active');
  assert.equal(Trial.view(kept.data.fsbTrialState, now).leftUsd, 0.88);
});

test('a run that was not on the trial, or a server that is away, settles nothing', async () => {
  const other = provider({ fsbTrialId: ID }, null);
  assert.equal(await other.Provider.trialSettle({ providerKey: 'openrouter' }), null);
  assert.equal(other.asked.length, 0, 'another provider\'s run asks nothing');

  const before = Trial.applyRefusal(null, 'trial_spent', null, Date.now());
  const away = provider({ fsbTrialId: ID, fsbTrialState: before }, null);
  await away.Provider.trialSettle({ providerKey: 'fsb' });
  assert.deepEqual(away.kept.writes, [], 'what was stored stays');

  const noId = provider({}, null);
  assert.equal(await noId.Provider.trialSettle({ providerKey: 'fsb' }), null);
  assert.equal(noId.asked.length, 0, 'without an ID there is nothing to ask about');
});

test('while Enterprise mode holds the autopilot the server is asked nothing about the trial', async (t) => {
  // The run that was going when the mode came on ends, and settles nothing.
  const { Provider, kept, asked } = provider({ fsbTrialId: ID }, null);
  global.FsbPlatform = { held: true };
  t.after(() => { delete global.FsbPlatform; });
  assert.equal(await Provider.trialSettle({ providerKey: 'fsb' }), null);
  assert.deepEqual([asked, kept.writes], [[], []]);
  global.FsbPlatform.held = false;
  await Provider.trialSettle({ providerKey: 'fsb' });
  assert.equal(asked.length, 1, 'and again once the mode is off');
});

test('a start costs no call while the trial runs, and none on another provider', async () => {
  const now = Date.UTC(2027, 0, 10, 12);
  const running = Trial.applyStatus(null, { ok: true, state: 'active', usedUsd: 0.4, limitUsd: 1, days: 30, startedAt: new Date(now - 1000).toISOString(), endsAt: new Date(now + 86400000).toISOString(), pausedUntil: null }, now);
  for (const [name, stored] of [
    ['a trial not yet begun', { fsbTrialId: ID }],
    ['a trial under way', { fsbTrialId: ID, fsbTrialState: running }],
    ['a paused trial, which the server says as the task runs', { fsbTrialId: ID, fsbTrialState: Trial.applyRefusal(running, 'trial_paused', null, now) }],
    ['another provider, whatever the trial\'s state', { modelProvider: 'openrouter', fsbTrialId: ID, fsbTrialState: Trial.applyRefusal(null, 'trial_spent', null, now) }]
  ]) {
    const { Provider, asked } = provider(stored, null);
    assert.equal(await Provider.trialOver(now), '', name);
    assert.equal(asked.length, 0, name + ' asks the server nothing');
  }
});

test('a trial stored as over is checked with the server before the user is told', async () => {
  const now = Date.UTC(2027, 0, 10, 12);
  const reply = (state, usedUsd, endsInDays) => ({
    ok: true, state, usedUsd, limitUsd: 1, days: 30, startedAt: new Date(now - 5 * 86400000).toISOString(),
    endsAt: new Date(now + endsInDays * 86400000).toISOString(), pausedUntil: null
  });
  const spent = Trial.applyRefusal(null, 'trial_spent', null, now);

  const confirmed = provider({ fsbTrialId: ID, fsbTrialState: spent }, reply('spent', 1.001, 20));
  assert.equal(await confirmed.Provider.trialOver(now), 'trial_spent');
  assert.equal(confirmed.asked.length, 1);

  const ended = provider({ fsbTrialId: ID, fsbTrialState: spent }, reply('expired', 0.2, -1));
  assert.equal(await ended.Provider.trialOver(now), 'trial_expired', 'the server\'s word is the one told');

  const healed = provider({ fsbTrialId: ID, fsbTrialState: spent }, reply('active', 0.3, 20));
  assert.equal(await healed.Provider.trialOver(now), '', 'a stored end the server does not share is dropped');
  assert.equal(healed.kept.data.fsbTrialState.state, 'active', 'and the state is put right');

  // A clock that runs ahead reads a running trial as past its last day.
  const ahead = Trial.applyStatus(null, reply('active', 0.3, 2), now);
  const later = now + 3 * 86400000;
  assert.equal(Trial.view(ahead, later).over, true);
  const clock = provider({ fsbTrialId: ID, fsbTrialState: ahead }, reply('active', 0.3, 2));
  assert.equal(await clock.Provider.trialOver(later), '', 'the server knows the day, not this clock');

  const away = provider({ fsbTrialId: ID, fsbTrialState: spent }, null);
  assert.equal(await away.Provider.trialOver(now), 'trial_spent', 'a server that is away leaves what is stored');

  const noId = provider({ fsbTrialState: Trial.applyRefusal(null, 'trial_expired', null, now) }, null);
  assert.equal(await noId.Provider.trialOver(now), 'trial_expired');
  assert.equal(noId.asked.length, 0);
});

test('the bar asks the worker whether the trial is over before it starts a task', () => {
  const background = readWorkerSource();
  assert.match(background, /missingKey: \(\) => FsbLoopProvider\.missingKey\(\),\s*trialOver: \(\) => FsbLoopProvider\.trialOver\(\),/);
});

test('the loop ends a run on the trial\'s own reason, sends no screenshot, and settles after it', () => {
  const loop = read('extension/ai/agent-loop-pi.js');
  assert.match(loop, /const trial = await Provider\.trialRefusal\(run\.settings, text\);\s*if \(trial\) return \{ failed: trial\.text, status, reason: trial\.reason \};/);
  assert.ok(loop.indexOf('Provider.trialRefusal(run.settings, text)') < loop.indexOf("'API key invalid or expired."), 'the trial\'s refusal is read before a 401 reads as a bad key');
  assert.match(loop, /reason: next\.reason \|\| 'error'/);
  assert.match(loop, /settings\.providerKey === 'fsb' && Array\.isArray\(model\.input\) && model\.input\.indexOf\('image'\) === -1\) run\.noImages = true;/);
  // A run that was paused before its first step settles too: the server's /status says until when
  // (tests/agent-loop-pi-e2e.test.js runs it).
  assert.match(loop, /if \(\(run\.modelCalls \|\| end\.reason === 'trial_paused'\) && typeof Provider\.trialSettle === 'function'\) Provider\.trialSettle\(run\.settings\)\.catch\(\(\) => \{\}\);/);
});

// background.js applyFsbTrialDefault, lifted from the worker and run against a store.
function migration(initial) {
  const background = readWorkerSource();
  const start = background.indexOf("const FSB_TRIAL_DEFAULT_MARKER = 'fsbTrialDefaultApplied';");
  const end = background.indexOf('\n}', background.indexOf('async function applyFsbTrialDefault() {', start)) + 2;
  assert.ok(start !== -1 && end > start, 'applyFsbTrialDefault is defined after its marker key');
  const kept = store(initial);
  const ctx = vm.createContext({ chrome: { storage: { local: kept.local } }, FsbTrial: Trial, Config, console: { warn() {} }, crypto: globalThis.crypto });
  vm.runInContext(background.slice(start, end) + '\nthis.__apply = applyFsbTrialDefault;', ctx);
  return { kept, apply: ctx.__apply };
}

test('an install without a key of its own is switched to the trial, once', async () => {
  for (const [name, initial] of [
    ['a new install', {}],
    ['an old install on the old built-in default', { modelProvider: 'xai', modelName: 'grok-4-1-fast', apiKey: '' }],
    ['an install with only blank keys', { modelProvider: 'gemini', modelName: 'gemini-2.5-flash', geminiApiKey: '   ' }]
  ]) {
    const { kept, apply } = migration(initial);
    await apply();
    assert.equal(kept.data.modelProvider, 'fsb', name);
    assert.equal(kept.data.modelName, MODEL, name);
    assert.equal(kept.data.fsbTrialDefaultApplied, true, name);
    assert.ok(Trial.isTrialId(kept.data.fsbTrialId), name + ' gets its trial ID');
    const id = kept.data.fsbTrialId;
    kept.data.modelProvider = 'openrouter';
    await apply();
    assert.equal(kept.data.modelProvider, 'openrouter', name + ': a later choice is never moved again');
    assert.equal(kept.data.fsbTrialId, id);
  }
});

test('an install with a key, a local server, an endpoint or a coding agent keeps what it had', async () => {
  for (const [name, initial, expected] of [
    ['a saved xAI key', { modelProvider: 'xai', modelName: 'grok-4', apiKey: 'xai-made-up' }, { modelProvider: 'xai', modelName: 'grok-4' }],
    ['a key saved while the provider was never written', { openrouterApiKey: 'sk-or-made-up' }, { modelProvider: 'xai', modelName: 'grok-4-1-fast' }],
    ['a key for a provider saved without a model', { modelProvider: 'openai', openaiApiKey: 'sk-made-up' }, { modelProvider: 'openai', modelName: 'gpt-4o' }],
    ['LM Studio', { modelProvider: 'lmstudio', modelName: 'qwen/qwen3.6-27b' }, { modelProvider: 'lmstudio', modelName: 'qwen/qwen3.6-27b' }],
    ['a custom endpoint', { modelProvider: 'custom', customEndpoint: 'https://models.test/v1', modelName: 'mine' }, { modelProvider: 'custom', modelName: 'mine' }],
    ['a coding agent', { providerKind: 'agent', agentProviderId: 'claude-code', modelProvider: 'xai' }, { modelProvider: 'xai', modelName: 'grok-4-1-fast' }]
  ]) {
    const { kept, apply } = migration(initial);
    await apply();
    assert.equal(kept.data.modelProvider, expected.modelProvider, name);
    assert.equal(kept.data.modelName, expected.modelName, name);
    assert.equal(kept.data.fsbTrialDefaultApplied, true, name);
    assert.equal('fsbTrialId' in kept.data, false, name + ' gets no trial ID until it picks the trial');
  }
});

test('the choice is made on install and update, after the voice defaults', () => {
  const background = readWorkerSource();
  assert.match(background, /await applyVoiceAutoDefault\(\);\s*await applyFsbTrialDefault\(\);/);
  const { kept } = migration({});
  assert.deepEqual(kept.writes, [], 'defining it writes nothing');
});
