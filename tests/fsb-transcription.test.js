/**
 * FSB transcription -- the extension's client for /api/stt.
 *
 * Covers extension/utils/fsb-transcription.js:
 *   - its CONTRACT deep-equals the server's showcase/server/src/stt/contract.js;
 *   - it loads as one browser global with no chrome.* call, storage write or log;
 *   - requests go to the FSB server with only the Content-Type and voice ID
 *     headers, credentials omitted, no cache and no redirects;
 *   - every reply maps to this contract; anything else (a 404 page before the
 *     route is deployed, HTML, garbage) is 'unavailable'; aborts, deadlines
 *     and network failures are told apart; nothing throws;
 *   - the routing state: which recognizer the next mic press uses, the
 *     auto-stop, the first-use notice, month and day blocks, the 6 h
 *     cool-down, three failures in a row, and re-picking the mode.
 *
 * Run: node tests/fsb-transcription.test.js
 */

'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..');
const CLIENT_PATH = path.join(ROOT, 'extension', 'utils', 'fsb-transcription.js');
const T = require(CLIENT_PATH);
const { CONTRACT: SERVER_CONTRACT } = require(path.join(ROOT, 'showcase', 'server', 'src', 'stt', 'contract.js'));
const { LIMITS } = require(path.join(ROOT, 'showcase', 'server', 'src', 'stt', 'config.js'));

let passed = 0;
let failed = 0;
function check(label, cond, detail) {
  if (cond) { passed += 1; console.log(`  PASS: ${label}`); }
  else { failed += 1; console.log(`  FAIL: ${label}${detail === undefined ? '' : ` -- ${detail}`}`); }
}
function show(value) {
  try { return JSON.stringify(value); } catch (_e) { return String(value); }
}

const VOICE_ID = '3f2b8c1e-7a4d-4e2f-9b6a-1c2d3e4f5a6b';
const NOW = Date.UTC(2026, 11, 16, 12, 0, 0);
const HOUR = 3600000;
const RESETS = '2027-01-01T00:00:00.000Z';
const AUDIO = new Blob([Buffer.from([0x1a, 0x45, 0xdf, 0xa3, 1, 2, 3])], { type: 'audio/webm;codecs=opus' });

function okBody(over) {
  return Object.assign({
    ok: true, text: 'hello there', secondsUsed: 4.2, secondsLeft: 3595, secondsPerMonth: 3600,
    resetsAt: RESETS, maxClipSeconds: 120,
  }, over || {});
}

function refusalBody(reason, over) {
  return Object.assign({
    ok: false, reason, httpStatus: SERVER_CONTRACT.HTTP_STATUS_BY_REASON[reason] || 500, resetsAt: null, retryAfterMs: null,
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

// ---------------------------------------------------------------------------
function paritySection() {
  console.log('\n--- contract parity ---');
  check('the client CONTRACT deep-equals the server contract', show(T.CONTRACT) === show(SERVER_CONTRACT),
    'edit showcase/server/src/stt/contract.js and extension/utils/fsb-transcription.js together');
  check('the client CONTRACT is frozen', Object.isFrozen(T.CONTRACT) && Object.isFrozen(T.CONTRACT.REASON_CLASS.month));
  check('the server answers before the client gives up',
    LIMITS.upstreamTimeoutMsMax <= T.CONTRACT.CLIENT_TIMEOUT_MS - 5000);
  check('the recorder bit rate matches the server\'s metering rate', T.RECORDING_BITS_PER_SECOND === 32000);
  check('the server origin is the FSB site', T.SERVER_ORIGIN === 'https://full-selfbrowsing.com');
}

function loadSection() {
  console.log('\n--- loads as one browser global ---');
  const source = fs.readFileSync(CLIENT_PATH, 'utf8');
  const sandbox = { setTimeout, clearTimeout };
  vm.createContext(sandbox);
  vm.runInContext(source, sandbox, { filename: 'fsb-transcription.js' });
  check('FsbTranscription is set on the page global', !!sandbox.FsbTranscription && typeof sandbox.FsbTranscription.transcribe === 'function');
  check('the global is frozen', Object.isFrozen(sandbox.FsbTranscription));
  check('it is the only global added', show(Object.keys(sandbox).sort()) === show(['FsbTranscription', 'clearTimeout', 'setTimeout']));
  const code = source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/[^\n]*/g, '$1');
  check('no chrome.* call', !/\bchrome\./.test(code));
  check('no storage write or read', !/storage\.|localStorage|indexedDB/.test(code));
  check('no logging', !/console\./.test(code));
}

function voiceIdSection() {
  console.log('\n--- voice ID ---');
  check('isVoiceId accepts a v4 UUID', T.isVoiceId(VOICE_ID) && T.isVoiceId(VOICE_ID.toUpperCase()));
  check('isVoiceId refuses other shapes',
    !T.isVoiceId('3f2b8c1e-7a4d-1e2f-9b6a-1c2d3e4f5a6b') && !T.isVoiceId('nope') && !T.isVoiceId(null) && !T.isVoiceId(42));
  check('newVoiceId uses randomUUID and lower-cases it',
    T.newVoiceId({ randomUUID: () => VOICE_ID.toUpperCase() }) === VOICE_ID);
  check('newVoiceId refuses a malformed UUID', T.newVoiceId({ randomUUID: () => 'not-random' }) === null);
  check('newVoiceId without randomUUID is null', T.newVoiceId({}) === null);
  check('newVoiceId survives a throwing randomUUID', T.newVoiceId({ randomUUID: () => { throw new Error('x'); } }) === null);
  check('newVoiceId falls back to the platform crypto', T.isVoiceId(T.newVoiceId()));
}

async function transcribeSection() {
  console.log('\n--- transcribe ---');
  const fetchImpl = fakeFetch(200, okBody());
  const r = await T.transcribe({ voiceId: VOICE_ID, audio: AUDIO, fetchImpl });
  const call = fetchImpl.calls[0];
  check('one request', fetchImpl.calls.length === 1);
  check('to the FSB server\'s transcription path', call.url === 'https://full-selfbrowsing.com/api/stt/transcribe');
  check('a POST with the recording as the body', call.init.method === 'POST' && call.init.body === AUDIO);
  check('exactly the Content-Type and voice ID headers',
    show(call.init.headers) === show({ 'Content-Type': 'audio/webm;codecs=opus', 'X-FSB-Voice-Id': VOICE_ID }), show(call.init.headers));
  check('credentials omitted, no cache, no redirects',
    call.init.credentials === 'omit' && call.init.cache === 'no-store' && call.init.redirect === 'error');
  check('an abort signal is attached', !!call.init.signal && typeof call.init.signal.aborted === 'boolean');
  check('the reply is mapped',
    r.ok === true && r.text === 'hello there' && r.secondsUsed === 4.2 && r.secondsLeft === 3595
      && r.secondsPerMonth === 3600 && r.resetsAt === RESETS && r.maxClipSeconds === 120, show(r));

  for (const reason of SERVER_CONTRACT.GATEWAY_REASONS) {
    const reply = await T.transcribe({ voiceId: VOICE_ID, audio: AUDIO,
      fetchImpl: fakeFetch(SERVER_CONTRACT.HTTP_STATUS_BY_REASON[reason], refusalBody(reason, { resetsAt: RESETS, retryAfterMs: 2000 })) });
    check(`a ${reason} refusal keeps its reason, renewal and retry`,
      reply.ok === false && reply.reason === reason && reply.resetsAt === RESETS && reply.retryAfterMs === 2000, show(reply));
  }

  const odd = [
    ['a 404 HTML page (route not deployed)', 404, '<!doctype html><title>Not found</title>', 'unavailable'],
    ['a 200 HTML page', 200, '<html></html>', 'unavailable'],
    ['a JSON array', 200, '[1,2]', 'unavailable'],
    ['an unknown reason', 503, refusalBody('melted'), 'unavailable'],
    ['a client-only reason from the server', 503, refusalBody('network_error'), 'unavailable'],
    ['ok on a non-200 status', 202, okBody(), 'unavailable'],
    ['a missing key', 200, (() => { const b = okBody(); delete b.secondsUsed; return b; })(), 'invalid_response'],
    ['a text that is not a string', 200, okBody({ text: 42 }), 'invalid_response'],
    ['an over-long text', 200, okBody({ text: 'x'.repeat(T.CONTRACT.TEXT_MAX_CHARS + 1) }), 'invalid_response'],
    ['a negative secondsLeft', 200, okBody({ secondsLeft: -1 }), 'invalid_response'],
    ['a null secondsLeft', 200, okBody({ secondsLeft: null }), 'invalid_response'],
    ['a bad resetsAt', 200, okBody({ resetsAt: 'soon' }), 'invalid_response'],
    ['a bad clip cap', 200, okBody({ maxClipSeconds: 1.5 }), 'invalid_response'],
  ];
  for (const [label, status, body, reason] of odd) {
    const reply = await T.transcribe({ voiceId: VOICE_ID, audio: AUDIO, fetchImpl: fakeFetch(status, body) });
    check(`${label} is ${reason}`, reply.ok === false && reply.reason === reason, show(reply));
  }

  const rejecting = async () => { throw new TypeError('fetch failed'); };
  check('a fetch failure is network_error',
    (await T.transcribe({ voiceId: VOICE_ID, audio: AUDIO, fetchImpl: rejecting })).reason === 'network_error');
  const hanging = (url, init) => new Promise((_resolve, reject) => {
    init.signal.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' })));
  });
  const started = Date.now();
  const timedOut = await T.transcribe({ voiceId: VOICE_ID, audio: AUDIO, fetchImpl: hanging, timeoutMs: 40 });
  check('the deadline is timeout', timedOut.reason === 'timeout' && Date.now() - started < 2000, show(timedOut));
  const controller = new AbortController();
  const pending = T.transcribe({ voiceId: VOICE_ID, audio: AUDIO, fetchImpl: hanging, signal: controller.signal });
  controller.abort();
  check('the caller\'s abort is aborted', (await pending).reason === 'aborted');
  const pre = new AbortController();
  pre.abort();
  const preFetch = fakeFetch(200, okBody());
  check('an already aborted signal never fetches',
    (await T.transcribe({ voiceId: VOICE_ID, audio: AUDIO, fetchImpl: preFetch, signal: pre.signal })).reason === 'aborted'
      && preFetch.calls.length === 0);

  const none = fakeFetch(200, okBody());
  const refusedLocally = [
    ['a malformed voice ID', { voiceId: 'nope', audio: AUDIO }, 'invalid_request'],
    ['no voice ID', { audio: AUDIO }, 'invalid_request'],
    ['an unsupported type', { voiceId: VOICE_ID, audio: new Blob([Buffer.from([1])], { type: 'audio/wav' }) }, 'unsupported_media_type'],
    ['an untyped blob', { voiceId: VOICE_ID, audio: new Blob([Buffer.from([1])]) }, 'unsupported_media_type'],
    ['an empty recording', { voiceId: VOICE_ID, audio: new Blob([], { type: 'audio/webm' }) }, 'invalid_request'],
    ['no arguments', undefined, 'invalid_request'],
  ];
  for (const [label, args, reason] of refusedLocally) {
    const reply = await T.transcribe(args === undefined ? undefined : Object.assign({ fetchImpl: none }, args));
    check(`${label} is ${reason} without a request`, reply.reason === reason, show(reply));
  }
  check('none of those fetched', none.calls.length === 0);
}

async function quotaSection() {
  console.log('\n--- quota ---');
  const anon = fakeFetch(200, { ok: true, secondsLeft: null, secondsPerMonth: 3600, resetsAt: RESETS, maxClipSeconds: 120 });
  const r = await T.quota({ fetchImpl: anon });
  check('without a voice ID: GET with no headers',
    anon.calls[0].url === 'https://full-selfbrowsing.com/api/stt/quota' && anon.calls[0].init.method === 'GET'
      && show(anon.calls[0].init.headers) === '{}' && anon.calls[0].init.body === undefined);
  check('without a voice ID: the monthly amount', r.ok && r.secondsLeft === null && r.secondsPerMonth === 3600, show(r));
  const mine = fakeFetch(200, { ok: true, secondsLeft: 1800, secondsPerMonth: 3600, resetsAt: RESETS, maxClipSeconds: 120 });
  const m = await T.quota({ voiceId: VOICE_ID, fetchImpl: mine });
  check('with a voice ID: the header and the seconds left',
    show(mine.calls[0].init.headers) === show({ 'X-FSB-Voice-Id': VOICE_ID }) && m.secondsLeft === 1800);
  check('a capped service is spend_cap_reached',
    (await T.quota({ fetchImpl: fakeFetch(503, refusalBody('spend_cap_reached', { resetsAt: RESETS })) })).reason === 'spend_cap_reached');
  check('a malformed voice ID is refused locally', (await T.quota({ voiceId: 'x', fetchImpl: mine })).reason === 'invalid_request');
}

function routingSection() {
  console.log('\n--- routing state ---');
  const empty = T.normalizeState(undefined);
  check('a missing state is the empty state', show(empty) === show(T.EMPTY_STATE));
  check('junk normalizes to the empty state',
    show(T.normalizeState({ month: 'x', secondsLeft: -1, failures: 'many', blockedReason: 'evil', noticeShown: 'yes' })) === show(T.EMPTY_STATE));
  check('the first press uses FSB with the default clip cap',
    show(T.route(empty, NOW)) === show({ engine: 'fsb', reason: null, maxSeconds: 120 }));
  check('the first-use notice is due once', T.noticeDue(empty) && !T.noticeDue(T.withNoticeShown(empty)));

  let step = T.apply(empty, { ok: true, text: 'x', secondsUsed: 4, secondsLeft: 3595, secondsPerMonth: 3600, resetsAt: RESETS, maxClipSeconds: 90 }, NOW);
  check('a success stores the allowance quietly', step.notice === null && step.error === null && step.state.secondsLeft === 3595
    && step.state.month === '2026-12' && step.state.maxClipSeconds === 90);
  check('the auto-stop is the server\'s clip cap', T.route(step.state, NOW).maxSeconds === 90);
  step = T.apply(step.state, { ok: true, text: 'x', secondsUsed: 4, secondsLeft: 30.7, secondsPerMonth: 3600, resetsAt: RESETS, maxClipSeconds: 90 }, NOW);
  check('the auto-stop shrinks to the seconds left', T.route(step.state, NOW).maxSeconds === 30);
  step = T.apply(step.state, { ok: true, text: 'x', secondsUsed: 28, secondsLeft: 2, secondsPerMonth: 3600, resetsAt: RESETS, maxClipSeconds: 90 }, NOW);
  check('the last seconds used: the used-up notice', step.notice === T.NOTICES.usedUp);
  check('...and the browser until the renewal', T.route(step.state, NOW).engine === 'browser'
    && step.state.blockedUntil === Date.parse(RESETS));
  check('the next month uses FSB again', T.route(step.state, Date.parse(RESETS) + 1000).engine === 'fsb');

  const month = [
    ['quota_exhausted', T.NOTICES.usedUp],
    ['spend_cap_reached', T.NOTICES.paused],
  ];
  for (const [reason, notice] of month) {
    const s = T.apply(empty, { ok: false, reason, resetsAt: RESETS }, NOW);
    check(`${reason}: its notice, browser until the renewal`,
      s.notice === notice && s.state.blockedUntil === Date.parse(RESETS) && T.route(s.state, NOW + 10 * 24 * HOUR).engine === 'browser');
  }
  const noReset = T.apply(empty, { ok: false, reason: 'spend_cap_reached', resetsAt: null }, NOW);
  check('a month block without a renewal time ends at the next UTC month', noReset.state.blockedUntil === Date.parse(RESETS));
  const day = T.apply(empty, { ok: false, reason: 'new_id_limit', resetsAt: null }, NOW);
  check('new_id_limit: the network notice until the next UTC midnight',
    day.notice === T.NOTICES.networkLimit && day.state.blockedUntil === Date.UTC(2026, 11, 17));

  for (const reason of T.CONTRACT.REASON_CLASS.cooldown) {
    const s = T.apply(empty, { ok: false, reason, resetsAt: null }, NOW);
    check(`${reason}: unavailable notice and a 6 h cool-down`,
      s.notice === T.NOTICES.unavailable && T.route(s.state, NOW + 5 * HOUR).engine === 'browser'
        && T.route(s.state, NOW + 6 * HOUR + 1).engine === 'fsb');
  }

  let retry = { state: empty };
  const errors = [];
  for (const reason of ['busy', 'rate_limited']) {
    retry = T.apply(retry.state, { ok: false, reason }, NOW);
    errors.push(retry.error);
  }
  check('retry reasons show a short mic error and keep FSB',
    show(errors) === show([T.ERRORS.busy, T.ERRORS.rateLimited]) && T.route(retry.state, NOW).engine === 'fsb');
  retry = T.apply(retry.state, { ok: false, reason: 'timeout' }, NOW);
  check('a third failure in a row starts a 15 min cool-down',
    retry.notice === T.NOTICES.unavailable && retry.error === null && retry.state.failures === 0
      && T.route(retry.state, NOW + 14 * 60000).engine === 'browser' && T.route(retry.state, NOW + 15 * 60000 + 1).engine === 'fsb');
  const rec = T.apply(empty, { ok: false, reason: 'payload_too_large' }, NOW);
  check('a recording problem says so and counts', rec.error === T.ERRORS.unreadable && rec.state.failures === 1);
  const generic = T.apply(empty, { ok: false, reason: 'network_error' }, NOW);
  check('a network error is a plain failure', generic.error === T.ERRORS.failed);
  const healed = T.apply(rec.state, { ok: true, text: '', secondsUsed: 1, secondsLeft: 100, secondsPerMonth: 3600, resetsAt: RESETS, maxClipSeconds: 120 }, NOW);
  check('a success clears the failure count', healed.state.failures === 0);
  const silent = T.apply(rec.state, { ok: false, reason: 'aborted' }, NOW);
  check('a cancel changes nothing and shows nothing', silent.notice === null && silent.error === null && silent.state.failures === 1);
  const unknown = T.apply(empty, { ok: false, reason: 'melted' }, NOW);
  check('an unknown reason is treated as unavailable', unknown.notice === T.NOTICES.unavailable);

  const cooled = T.apply(empty, { ok: false, reason: 'disabled' }, NOW).state;
  check('re-picking the mode clears a cool-down', T.route(T.clearCooldown(cooled), NOW).engine === 'fsb');
  const failures = T.apply(T.apply(T.apply(empty, { ok: false, reason: 'busy' }, NOW).state, { ok: false, reason: 'busy' }, NOW).state,
    { ok: false, reason: 'busy' }, NOW).state;
  check('re-picking the mode clears a failure cool-down', T.route(T.clearCooldown(failures), NOW).engine === 'fsb');
  const used = T.apply(empty, { ok: false, reason: 'quota_exhausted', resetsAt: RESETS }, NOW).state;
  check('re-picking the mode never clears a month block', T.route(T.clearCooldown(used), NOW).engine === 'browser');
  check('...nor a day block', T.route(T.clearCooldown(day.state), NOW).engine === 'browser');

  const stale = T.normalizeState({ month: '2026-11', secondsLeft: 0, secondsPerMonth: 3600, maxClipSeconds: 120 });
  check('a used-up count from last month does not block this month', T.route(stale, NOW).engine === 'fsb');
  check('a stored notice flag survives normalization', T.normalizeState({ noticeShown: true }).noticeShown === true);
  check('classOf puts every reason in its class', T.CONTRACT.REASONS.every((r) => T.CONTRACT.REASON_CLASS[T.classOf(r)].includes(r)));
}

async function main() {
  console.log('--- fsb-transcription ---');
  paritySection();
  loadSection();
  voiceIdSection();
  await transcribeSection();
  await quotaSection();
  routingSection();
  console.log(`\n=== fsb-transcription results: ${passed} passed, ${failed} failed ===`);
  process.exit(failed > 0 ? 1 : 0);
}

main().catch((error) => {
  console.error('fsb-transcription crashed:', error && error.stack ? error.stack : error);
  process.exit(1);
});
