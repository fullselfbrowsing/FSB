/**
 * The FSB free trial -- the extension's side of /api/trial.
 *
 * Covers extension/utils/fsb-trial.js:
 *   - its CONTRACT deep-equals the server's showcase/server/src/trial/contract.js;
 *   - it loads as one browser global with no chrome.* call and no logging;
 *   - the trial ID: its shape, a new one, and the one kept in storage;
 *   - the status call goes to the FSB server with the trial ID as the bearer
 *     credential and nothing else, credentials omitted, no cache and no
 *     redirects; every answer maps to this contract, anything else (a 404 page
 *     before the route is deployed, HTML, garbage) is 'unavailable'; aborts,
 *     deadlines and network failures are told apart; nothing throws;
 *   - the stored state: what a status answer and a refusal do to it, and how
 *     the trial stands from it (new, active, over, paused, a full day, an
 *     unavailable service).
 *
 * Run: node tests/fsb-trial.test.js
 */

'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..');
const CLIENT_PATH = path.join(ROOT, 'extension', 'utils', 'fsb-trial.js');
const T = require(CLIENT_PATH);
const { CONTRACT: SERVER_CONTRACT } = require(path.join(ROOT, 'showcase', 'server', 'src', 'trial', 'contract.js'));
const { DEFAULT_CHAT_MODEL, DEFAULT_SPEECH_MODEL, DEFAULTS } = require(path.join(ROOT, 'showcase', 'server', 'src', 'trial', 'config.js'));

let passed = 0;
let failed = 0;
function check(label, cond, detail) {
  if (cond) { passed += 1; console.log(`  PASS: ${label}`); }
  else { failed += 1; console.log(`  FAIL: ${label}${detail === undefined ? '' : ` -- ${detail}`}`); }
}
function show(value) {
  try { return JSON.stringify(value); } catch (_e) { return String(value); }
}

const TRIAL_ID = '3f2b8c1e-7a4d-4e2f-9b6a-1c2d3e4f5a6b';
const NOW = Date.UTC(2026, 11, 16, 12, 0, 0);
const HOUR = 3600000;
const DAY = 24 * HOUR;
const NEXT_MONTH = '2027-01-01T00:00:00.000Z';
const TOMORROW = '2026-12-17T00:00:00.000Z';

function statusBody(over) {
  return Object.assign({
    ok: true, state: 'active', usedUsd: 0.07, limitUsd: 1, days: 30,
    startedAt: new Date(NOW - 6 * DAY).toISOString(), endsAt: new Date(NOW + 24 * DAY).toISOString(), pausedUntil: null,
    chatModel: SERVER_CONTRACT.CHAT_MODEL, speechModel: SERVER_CONTRACT.SPEECH_MODEL,
  }, over || {});
}

function refusalBody(reason, over) {
  return Object.assign({
    ok: false, reason, httpStatus: SERVER_CONTRACT.HTTP_STATUS_BY_REASON[reason] || 500, resetsAt: null, retryAfterMs: null,
    error: { message: `fsb_trial:${reason} A sentence.`, type: 'fsb_trial', code: reason },
  }, over || {});
}

function fakeFetch(status, body) {
  const calls = [];
  const fn = async (url, init) => {
    calls.push({ url, init });
    const text = typeof body === 'string' ? body : JSON.stringify(body);
    return { status, text: async () => text };
  };
  fn.calls = calls;
  return fn;
}

function fakeArea(initial) {
  const data = Object.assign({}, initial || {});
  const writes = [];
  return {
    data,
    writes,
    get: async (keys) => {
      const out = {};
      for (const key of keys) if (Object.prototype.hasOwnProperty.call(data, key)) out[key] = data[key];
      return out;
    },
    set: async (values) => { writes.push(values); Object.assign(data, values); },
  };
}

// ---------------------------------------------------------------------------
function paritySection() {
  console.log('\n--- contract parity ---');
  check('the client CONTRACT deep-equals the server contract', show(T.CONTRACT) === show(SERVER_CONTRACT),
    'edit showcase/server/src/trial/contract.js and extension/utils/fsb-trial.js together');
  check('the client CONTRACT is frozen', Object.isFrozen(T.CONTRACT) && Object.isFrozen(T.CONTRACT.REASON_CLASS.over));
  check('every reason is in exactly one class',
    T.CONTRACT.REASONS.every((reason) => Object.values(T.CONTRACT.REASON_CLASS).filter((list) => list.includes(reason)).length === 1));
  check('the contract names the models the server calls by default',
    T.CONTRACT.CHAT_MODEL === DEFAULT_CHAT_MODEL && T.CONTRACT.SPEECH_MODEL === DEFAULT_SPEECH_MODEL);
  check('...and the allowance and days it gives by default',
    T.CONTRACT.DEFAULT_LIMIT_USD === DEFAULTS.usdPerId && T.CONTRACT.DEFAULT_DAYS === DEFAULTS.days);
  check('the server origin is the FSB site', T.SERVER_ORIGIN === 'https://full-selfbrowsing.com');
  check('the addresses follow from the contract',
    T.BASE_URL === 'https://full-selfbrowsing.com/api/trial' && T.API_BASE_URL === T.BASE_URL + '/v1'
    && T.URLS.chat === T.API_BASE_URL + '/chat/completions' && T.URLS.speech === T.API_BASE_URL + '/audio/transcriptions'
    && T.URLS.status === T.BASE_URL + '/status', show(T.URLS));
  check('the provider key and the storage keys', T.PROVIDER === 'fsb'
    && show(T.KEYS) === show({ id: 'fsbTrialId', state: 'fsbTrialState', applied: 'fsbTrialDefaultApplied' }));
}

function loadSection() {
  console.log('\n--- loads as one browser global ---');
  const source = fs.readFileSync(CLIENT_PATH, 'utf8');
  const sandbox = { setTimeout, clearTimeout };
  vm.createContext(sandbox);
  vm.runInContext(source, sandbox, { filename: 'fsb-trial.js' });
  check('FsbTrial is set on the page global', !!sandbox.FsbTrial && typeof sandbox.FsbTrial.status === 'function');
  check('the global is frozen', Object.isFrozen(sandbox.FsbTrial));
  check('it is the only global added', show(Object.keys(sandbox).sort()) === show(['FsbTrial', 'clearTimeout', 'setTimeout']));
  const code = source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/[^\n]*/g, '$1');
  check('no chrome.* call', !/\bchrome\./.test(code));
  check('no storage of its own', !/localStorage|indexedDB|sessionStorage/.test(code));
  check('no logging', !/console\./.test(code));
}

async function idSection() {
  console.log('\n--- the trial ID ---');
  check('isTrialId accepts a v4 UUID', T.isTrialId(TRIAL_ID) && T.isTrialId(TRIAL_ID.toUpperCase()));
  check('isTrialId refuses other shapes',
    !T.isTrialId('3f2b8c1e-7a4d-1e2f-9b6a-1c2d3e4f5a6b') && !T.isTrialId('sk-or-v1-abc') && !T.isTrialId(null) && !T.isTrialId(42));
  check('newTrialId uses randomUUID and lower-cases it', T.newTrialId({ randomUUID: () => TRIAL_ID.toUpperCase() }) === TRIAL_ID);
  check('newTrialId refuses a malformed UUID', T.newTrialId({ randomUUID: () => 'not-random' }) === null);
  check('newTrialId without randomUUID is null', T.newTrialId({}) === null);
  check('newTrialId survives a throwing randomUUID', T.newTrialId({ randomUUID: () => { throw new Error('x'); } }) === null);
  check('newTrialId falls back to the platform crypto', T.isTrialId(T.newTrialId()));

  let area = fakeArea();
  let id = await T.ensureId(area, { randomUUID: () => TRIAL_ID });
  check('ensureId makes and stores an ID where there is none', id === TRIAL_ID && area.data.fsbTrialId === TRIAL_ID && area.writes.length === 1);
  id = await T.ensureId(area, { randomUUID: () => '9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d' });
  check('ensureId keeps the stored ID', id === TRIAL_ID && area.writes.length === 1);
  area = fakeArea({ fsbTrialId: 'broken' });
  id = await T.ensureId(area, { randomUUID: () => TRIAL_ID });
  check('ensureId replaces a stored value that is no ID', id === TRIAL_ID && area.data.fsbTrialId === TRIAL_ID);
  area = fakeArea();
  check('ensureId is null when no ID can be made', (await T.ensureId(area, {})) === null && area.writes.length === 0);
  check('ensureId is null when storage fails', (await T.ensureId({ get: async () => { throw new Error('x'); }, set: async () => {} })) === null);
  check('...and when the ID cannot be kept',
    (await T.ensureId({ get: async () => ({}), set: async () => { throw new Error('x'); } }, { randomUUID: () => TRIAL_ID })) === null);
}

async function statusSection() {
  console.log('\n--- the status call ---');
  let fetchImpl = fakeFetch(200, statusBody());
  let r = await T.status({ trialId: TRIAL_ID, fetchImpl });
  check('an answer comes back with the fields of the trial',
    show(r) === show({ ok: true, state: 'active', usedUsd: 0.07, limitUsd: 1, days: 30,
      startedAt: statusBody().startedAt, endsAt: statusBody().endsAt, pausedUntil: null }), show(r));
  const call = fetchImpl.calls[0];
  check('it asks the FSB server', call.url === 'https://full-selfbrowsing.com/api/trial/status' && call.init.method === 'GET');
  check('...with the trial ID as the bearer credential and no other header',
    show(call.init.headers) === show({ Authorization: `Bearer ${TRIAL_ID}` }));
  check('...without cookies, a cache or redirects',
    call.init.credentials === 'omit' && call.init.cache === 'no-store' && call.init.redirect === 'error');
  check('...and never with the trial ID in the address', !call.url.includes(TRIAL_ID));

  fetchImpl = fakeFetch(200, statusBody({ state: 'new', usedUsd: 0, startedAt: null, endsAt: null }));
  r = await T.status({ fetchImpl });
  check('without a trial ID it asks with no header', r.ok === true && r.state === 'new' && show(fetchImpl.calls[0].init.headers) === show({}));
  r = await T.status({ trialId: 'nope', fetchImpl: fakeFetch(200, statusBody()) });
  check('a malformed trial ID is refused before any request', show(r) === show({ ok: false, reason: 'invalid_request', resetsAt: null, retryAfterMs: null }));

  for (const reason of T.CONTRACT.GATEWAY_REASONS) {
    r = await T.status({ trialId: TRIAL_ID, fetchImpl: fakeFetch(SERVER_CONTRACT.HTTP_STATUS_BY_REASON[reason], refusalBody(reason)) });
    check(`a ${reason} refusal keeps its reason`, r.ok === false && r.reason === reason, show(r));
  }
  r = await T.status({ trialId: TRIAL_ID, fetchImpl: fakeFetch(402, refusalBody('trial_paused', { resetsAt: NEXT_MONTH, retryAfterMs: 5 })) });
  check('a refusal keeps resetsAt and retryAfterMs', r.resetsAt === NEXT_MONTH && r.retryAfterMs === 5, show(r));
  r = await T.status({ trialId: TRIAL_ID, fetchImpl: fakeFetch(500, refusalBody('made_up')) });
  check('a reason outside the contract is unavailable', r.reason === 'unavailable');
  r = await T.status({ trialId: TRIAL_ID, fetchImpl: fakeFetch(404, '<!doctype html><title>Not found</title>') });
  check('a 404 page (no route deployed yet) is unavailable', r.reason === 'unavailable');
  r = await T.status({ trialId: TRIAL_ID, fetchImpl: fakeFetch(200, '[1,2]') });
  check('JSON that is no object is unavailable', r.reason === 'unavailable');
  r = await T.status({ trialId: TRIAL_ID, fetchImpl: fakeFetch(201, statusBody()) });
  check('an ok body with another status is unavailable', r.reason === 'unavailable');
  for (const [label, over] of [
    ['a state outside the contract', { state: 'gold' }],
    ['a negative amount', { usedUsd: -1 }],
    ['no allowance', { limitUsd: 0 }],
    ['days that are no count', { days: 2.5 }],
    ['a date that is none', { endsAt: 'soon' }],
  ]) {
    r = await T.status({ trialId: TRIAL_ID, fetchImpl: fakeFetch(200, statusBody(over)) });
    check(`an answer with ${label} is invalid_response`, r.ok === false && r.reason === 'invalid_response', show(r));
  }

  r = await T.status({ trialId: TRIAL_ID, fetchImpl: async () => { throw new TypeError('Failed to fetch'); } });
  check('a fetch failure is network_error', r.reason === 'network_error');
  const hang = (url, init) => new Promise((_resolve, reject) => {
    init.signal.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' })));
  });
  r = await T.status({ trialId: TRIAL_ID, fetchImpl: hang, timeoutMs: 20 });
  check('the deadline is timeout', r.reason === 'timeout');
  const controller = new AbortController();
  const pending = T.status({ trialId: TRIAL_ID, fetchImpl: hang, signal: controller.signal, timeoutMs: 5000 });
  controller.abort();
  r = await pending;
  check('an abort from the caller is aborted', r.reason === 'aborted');
  const already = new AbortController();
  already.abort();
  const never = fakeFetch(200, statusBody());
  r = await T.status({ trialId: TRIAL_ID, fetchImpl: never, signal: already.signal });
  check('a call already aborted sends nothing', r.reason === 'aborted' && never.calls.length === 0);
}

function reasonSection() {
  console.log('\n--- the reason in an error ---');
  check('a refused call names its reason in its message',
    T.reasonIn('402 fsb_trial:trial_spent These Complimentary Credits are used up.') === 'trial_spent');
  check('...anywhere in the text', T.reasonIn('API call failed: 403: fsb_trial:new_id_limit Too many') === 'new_id_limit');
  check('a reason outside the contract is none', T.reasonIn('fsb_trial:made_up x') === null);
  check('a client-only reason is none', T.reasonIn('fsb_trial:network_error x') === null);
  check('other errors carry none', T.reasonIn('401 Incorrect API key') === null && T.reasonIn('') === null && T.reasonIn(null) === null);
  check('classOf sorts the reasons', T.classOf('trial_spent') === 'over' && T.classOf('trial_paused') === 'month'
    && T.classOf('new_id_limit') === 'day' && T.classOf('disabled') === 'cooldown' && T.classOf('busy') === 'retry'
    && T.classOf('payload_too_large') === 'request' && T.classOf('aborted') === 'silent' && T.classOf('whatever') === 'retry');
}

function stateSection() {
  console.log('\n--- the stored state ---');
  check('nothing stored is the empty state', show(T.normalizeState(undefined)) === show(T.EMPTY_STATE));
  check('junk is dropped field by field',
    show(T.normalizeState({ state: 'gold', usedUsd: -1, limitUsd: 0, days: 1.5, startedAt: 'x', endsAt: 7, checkedAt: 'y',
      blockedUntil: NOW, blockedReason: 'nope', voiceNoticeShown: true })) === show(T.EMPTY_STATE));
  check('the empty state is frozen', Object.isFrozen(T.EMPTY_STATE));

  let v = T.view(null, NOW);
  check('before anything is known the trial is new and usable',
    v.phase === 'new' && v.usable === true && v.over === false && v.reason === null, show(v));
  check('...with the contract\'s allowance and days', v.limitUsd === 1 && v.leftUsd === 1 && v.usedUsd === 0 && v.days === 30);
  check('...and all of it left', v.leftPercent === 100, show(v));
  check('...and no dates', v.daysLeft === null && v.endsAt === null && v.until === null);

  let s = T.applyStatus(null, { ok: true, state: 'active', usedUsd: 0.07, limitUsd: 1, days: 30,
    startedAt: new Date(NOW - 6 * DAY).toISOString(), endsAt: new Date(NOW + 24 * DAY - 1000).toISOString(), pausedUntil: null }, NOW);
  v = T.view(s, NOW);
  check('a status answer is kept', s.state === 'active' && s.usedUsd === 0.07 && s.checkedAt === NOW, show(s));
  check('an active trial shows what is left', v.phase === 'active' && v.usable && Math.abs(v.leftUsd - 0.93) < 1e-9, show(v));
  check('...as a whole percentage', v.leftPercent === 93, show(v));
  {
    // The only figure of its use that people see: cut, never rounded up, and not 0 while the trial still runs.
    const left = (usedUsd, limitUsd) => T.view({ ...s, usedUsd, limitUsd }, NOW).leftPercent;
    check('the percentage is cut, not rounded up', left(0.074, 1) === 92 && left(0.0001, 1) === 99 && left(1, 3) === 66);
    check('...holds its own against binary fractions', Array.from({ length: 99 }, (_, i) => i + 1).every((used) => left(used / 100, 1) === 100 - used));
    check('...and stays at 1 while anything is left', left(0.995, 1) === 1 && left(0.9999, 1) === 1);
  }
  check('...and its days, counted up', v.daysLeft === 24 && v.endsAt === NOW + 24 * DAY - 1000, show(v));
  check('on its last day it has one day left', T.view(s, NOW + 24 * DAY - 2000).daysLeft === 1);
  v = T.view(s, NOW + 24 * DAY);
  check('past its end it is over without asking the server', v.phase === 'over' && v.over && !v.usable && v.reason === 'trial_expired' && v.daysLeft === 0, show(v));

  s = T.applyStatus(null, { ok: true, state: 'spent', usedUsd: 1.004, limitUsd: 1, days: 30,
    startedAt: new Date(NOW - DAY).toISOString(), endsAt: new Date(NOW + 29 * DAY).toISOString(), pausedUntil: null }, NOW);
  v = T.view(s, NOW);
  check('a spent trial is over', v.phase === 'over' && v.over && v.reason === 'trial_spent' && v.leftUsd === 0 && v.leftPercent === 0, show(v));
  s = T.applyStatus(s, { ok: true, state: 'active', usedUsd: 1.004, limitUsd: 2, days: 30,
    startedAt: new Date(NOW - DAY).toISOString(), endsAt: new Date(NOW + 29 * DAY).toISOString(), pausedUntil: null }, NOW);
  check('a raised allowance brings it back on the next answer', T.view(s, NOW).phase === 'active' && T.usable(s, NOW));
  s = T.applyStatus(null, { ok: true, state: 'expired', usedUsd: 0.2, limitUsd: 1, days: 30,
    startedAt: new Date(NOW - 31 * DAY).toISOString(), endsAt: new Date(NOW - DAY).toISOString(), pausedUntil: null }, NOW);
  check('an expired trial is over', T.view(s, NOW).reason === 'trial_expired' && T.view(s, NOW).over);
  check('...with nothing left, whatever it used', T.view(s, NOW).leftPercent === 0);

  s = T.applyStatus(null, { ok: true, state: 'paused', usedUsd: 0.1, limitUsd: 1, days: 30, startedAt: null, endsAt: null, pausedUntil: NEXT_MONTH }, NOW);
  v = T.view(s, NOW);
  check('paused trials wait for the date the server names',
    v.phase === 'paused' && !v.usable && !v.over && v.reason === 'trial_paused' && v.until === Date.parse(NEXT_MONTH), show(v));
  check('...and run again after it', T.view(s, Date.parse(NEXT_MONTH) + 1).usable === true);
  s = T.applyStatus(s, { ok: true, state: 'active', usedUsd: 0.1, limitUsd: 1, days: 30,
    startedAt: new Date(NOW).toISOString(), endsAt: new Date(NOW + 30 * DAY).toISOString(), pausedUntil: null }, NOW + HOUR);
  check('...or as soon as the server says they are not paused', T.view(s, NOW + HOUR).phase === 'active' && s.blockedUntil === null);

  s = T.applyRefusal(null, 'trial_spent', null, NOW);
  check('a task refused as trial_spent ends the trial', T.view(s, NOW).reason === 'trial_spent' && T.view(s, NOW).over);
  s = T.applyRefusal(null, 'trial_expired', null, NOW);
  check('...and trial_expired too', T.view(s, NOW).reason === 'trial_expired' && T.view(s, NOW).over);
  s = T.applyRefusal(null, 'trial_paused', NEXT_MONTH, NOW);
  check('trial_paused holds until resetsAt', T.view(s, NOW).phase === 'paused' && T.view(s, NOW).until === Date.parse(NEXT_MONTH));
  s = T.applyRefusal(null, 'trial_paused', null, NOW);
  check('...or the next UTC month when none is named', T.view(s, NOW).until === Date.parse(NEXT_MONTH));
  s = T.applyRefusal(null, 'new_id_limit', TOMORROW, NOW);
  v = T.view(s, NOW);
  check('new_id_limit holds until the next UTC day', v.phase === 'limit' && !v.usable && !v.over && v.until === Date.parse(TOMORROW), show(v));
  check('...also with a stale resetsAt', T.view(T.applyRefusal(null, 'new_id_limit', '2020-01-01T00:00:00.000Z', NOW), NOW).until === Date.parse(TOMORROW));
  for (const reason of T.CONTRACT.REASON_CLASS.cooldown) {
    s = T.applyRefusal(null, reason, null, NOW);
    v = T.view(s, NOW);
    check(`${reason} makes the trial unavailable for an hour`, v.phase === 'unavailable' && !v.usable && v.until === NOW + HOUR && v.reason === reason, show(v));
  }
  check('...and usable again after it', T.usable(s, NOW + HOUR));
  for (const reason of [...T.CONTRACT.REASON_CLASS.retry, ...T.CONTRACT.REASON_CLASS.request, ...T.CONTRACT.REASON_CLASS.silent]) {
    check(`${reason} changes nothing`, show(T.applyRefusal(null, reason, null, NOW)) === show(T.EMPTY_STATE));
  }
  check('a reason outside the contract counts as unavailable', T.view(T.applyRefusal(null, 'made_up', null, NOW), NOW).phase === 'unavailable');

  s = T.applyStatus(T.applyRefusal(null, 'disabled', null, NOW), { ok: false, reason: 'network_error', resetsAt: null, retryAfterMs: null }, NOW);
  check('a failed status call folds in as its refusal', T.view(s, NOW).phase === 'unavailable');
  s = T.applyStatus(T.applyRefusal(null, 'disabled', null, NOW), { ok: true, state: 'new', usedUsd: 0, limitUsd: 1, days: 30, startedAt: null, endsAt: null, pausedUntil: null }, NOW);
  check('an answer from the server ends an unavailable hour', T.view(s, NOW).phase === 'new' && T.usable(s, NOW));
  s = T.applyStatus(T.applyRefusal(null, 'new_id_limit', TOMORROW, NOW), { ok: true, state: 'new', usedUsd: 0, limitUsd: 1, days: 30, startedAt: null, endsAt: null, pausedUntil: null }, NOW);
  check('...but not a full day for the network', T.view(s, NOW).phase === 'limit');
  s = T.applyRefusal(T.applyRefusal(null, 'trial_paused', NEXT_MONTH, NOW), 'trial_spent', null, NOW);
  check('an end outlasts a pause', T.view(s, NOW).phase === 'over' && s.blockedUntil === null);

  s = T.clearCooldown(T.applyRefusal(null, 'not_found', null, NOW));
  check('picking the trial again clears an unavailable hour', T.usable(s, NOW));
  s = T.clearCooldown(T.applyRefusal(null, 'trial_paused', NEXT_MONTH, NOW));
  check('...never a pause', !T.usable(s, NOW));
  s = T.clearCooldown(T.applyRefusal(null, 'new_id_limit', TOMORROW, NOW));
  check('...nor a full day', !T.usable(s, NOW));

  check('no function changes the state it is given', (() => {
    const given = Object.freeze(T.applyRefusal(null, 'disabled', null, NOW));
    T.applyRefusal(given, 'trial_spent', null, NOW);
    T.applyStatus(given, { ok: true, state: 'new', usedUsd: 0, limitUsd: 1, days: 30, startedAt: null, endsAt: null, pausedUntil: null }, NOW);
    T.clearCooldown(given);
    return given.blockedReason === 'disabled';
  })());
}

async function main() {
  console.log('--- fsb-trial ---');
  paritySection();
  loadSection();
  await idSection();
  await statusSection();
  reasonSection();
  stateSection();
  console.log(`\n=== fsb-trial results: ${passed} passed, ${failed} failed ===`);
  process.exit(failed > 0 ? 1 : 0);
}

main().catch((error) => {
  console.error('fsb-trial crashed:', error && error.stack ? error.stack : error);
  process.exit(1);
});
