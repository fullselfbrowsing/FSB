/**
 * Hosted voice transcription -- the single upstream attempt.
 *
 * Covers showcase/server/src/stt/upstream.js against the loopback fake in
 * tests/fixtures/stt-fake-upstream.js:
 *   - one POST with exactly the Authorization, Content-Type and Accept
 *     headers, redirect: 'error', and a JSON body whose base64 audio decodes
 *     to the exact bytes sent;
 *   - provider routing is sent only when the config turns it on;
 *   - a success returns the transcript and plausible usage numbers only;
 *   - every upstream status, error envelope, malformed body, deadline and
 *     fetch failure maps to its gateway reason, and the call never rejects;
 *   - no result ever carries the key, the audio or an error body.
 *
 * Run: node tests/stt-gateway-upstream.test.js
 */

'use strict';

const path = require('path');

const ROOT = path.join(__dirname, '..');
const STT_DIR = path.join(ROOT, 'showcase', 'server', 'src', 'stt');
const { callTranscription, classifyStatus } = require(path.join(STT_DIR, 'upstream.js'));
const { loadSttConfig } = require(path.join(STT_DIR, 'config.js'));
const { CONTRACT } = require(path.join(STT_DIR, 'contract.js'));
const fake = require('./fixtures/stt-fake-upstream');

let passed = 0;
let failed = 0;
function check(label, cond, detail) {
  if (cond) { passed += 1; console.log(`  PASS: ${label}`); }
  else { failed += 1; console.log(`  FAIL: ${label}${detail === undefined ? '' : ` -- ${detail}`}`); }
}
function show(value) {
  try { return JSON.stringify(value); } catch (_e) { return String(value); }
}

const KEY = 'sk-or-test-UPSTREAM-SECRET-0123456789';
// Every byte value, twice, so a text round trip anywhere would show.
const AUDIO = Buffer.concat([Buffer.from(Array.from({ length: 256 }, (_v, i) => i)), Buffer.from('webm-tail')]);
const AUDIO_B64 = AUDIO.toString('base64');
const results = [];

function configFor(url, extra) {
  const config = loadSttConfig(Object.assign({
    STT_ENABLED: 'true',
    STT_API_KEY: KEY,
    STT_UPSTREAM_URL: url,
    STT_UPSTREAM_TIMEOUT_MS: '5000',
  }, extra || {}), { log: null });
  if (config.status !== 'ok') throw new Error('test config did not load');
  return config;
}

function recordingFetch() {
  const calls = [];
  const fetchImpl = (url, init) => {
    calls.push({ url, init });
    return globalThis.fetch(url, init);
  };
  return { calls, fetchImpl };
}

async function run(args) {
  const result = await callTranscription(args);
  results.push(result);
  return result;
}

async function main() {
  console.log('--- stt-gateway-upstream ---');
  const upstream = await fake.startFakeUpstream({ mode: 'ok' });
  try {
    const config = configFor(upstream.url);

    console.log('\n--- request shape ---');
    const rec = recordingFetch();
    const ok = await run({ config, audio: AUDIO, format: 'webm', fetchImpl: rec.fetchImpl });
    check('one fetch per call', rec.calls.length === 1 && upstream.requests.length === 1);
    const init = rec.calls[0].init;
    check('POST to the configured URL', rec.calls[0].url === upstream.url && init.method === 'POST');
    check('exactly three headers',
      JSON.stringify(Object.keys(init.headers).sort()) === JSON.stringify(['Accept', 'Authorization', 'Content-Type']));
    check('a Bearer credential', init.headers.Authorization === 'Bearer ' + KEY);
    check('JSON in and out', init.headers['Content-Type'] === 'application/json' && init.headers.Accept === 'application/json');
    check('redirects are refused', init.redirect === 'error');
    check('an abort signal is attached', !!init.signal && typeof init.signal.aborted === 'boolean');
    const seen = upstream.requests[0];
    check('the body names the model and the format',
      seen.body && seen.body.model === 'openai/whisper-large-v3-turbo' && seen.body.input_audio.format === 'webm', show(seen.body && seen.body.model));
    check('the audio arrives byte for byte', Buffer.isBuffer(seen.audio) && seen.audio.equals(AUDIO));
    check('the body carries only model and input_audio',
      JSON.stringify(Object.keys(seen.body).sort()) === JSON.stringify(['input_audio', 'model']));
    check('provider routing is off by default', !Object.prototype.hasOwnProperty.call(seen.body, 'provider'));

    console.log('\n--- success ---');
    check('ok with the transcript', ok.ok === true && ok.text === fake.DEFAULT_TEXT, show(ok));
    check('usage seconds and cost are passed on', ok.seconds === fake.DEFAULT_SECONDS && ok.cost === fake.DEFAULT_COST);
    check('status and latency are reported', ok.upstreamStatus === 200 && Number.isInteger(ok.upstreamLatencyMs));
    check('the success has exactly the documented keys',
      JSON.stringify(Object.keys(ok)) === JSON.stringify(['ok', 'text', 'seconds', 'cost', 'upstreamStatus', 'upstreamLatencyMs']));
    check('envelope extras are never copied', !show(ok).includes(fake.PROVIDER_MARKER) && !show(ok).includes(fake.GENERATION_MARKER));

    const routed = configFor(upstream.url, { STT_PROVIDER_ROUTING: 'true' });
    await run({ config: routed, audio: AUDIO, format: 'ogg' });
    const routedBody = upstream.requests[upstream.requests.length - 1].body;
    check('provider routing asks for the cheapest zero-retention provider',
      show(routedBody.provider) === show({ sort: 'price', zdr: true }) && routedBody.input_audio.format === 'ogg');

    upstream.setMode({ mode: 'ok-no-usage' });
    const noUsage = await run({ config, audio: AUDIO, format: 'webm' });
    check('no usage gives null seconds and cost', noUsage.ok && noUsage.seconds === null && noUsage.cost === null, show(noUsage));
    for (const [seconds, cost] of [[-1, -0.1], [1e9, 50], ['4', '0.1'], [NaN, null]]) {
      upstream.setMode({ mode: 'ok', seconds, cost });
      const odd = await run({ config, audio: AUDIO, format: 'webm' });
      check(`implausible usage ${show([seconds, cost])} becomes null`, odd.ok && odd.seconds === null && odd.cost === null, show(odd));
    }
    upstream.setMode({ mode: 'ok', seconds: undefined, cost: undefined, text: '' });
    const silent = await run({ config, audio: AUDIO, format: 'webm' });
    check('an empty transcript (silence) is ok', silent.ok && silent.text === '');

    console.log('\n--- malformed success bodies ---');
    for (const [label, text] of [['a number', 42], ['null', null], ['too long', 'x'.repeat(CONTRACT.TEXT_MAX_CHARS + 1)]]) {
      upstream.setMode({ mode: 'ok', text });
      const bad = await run({ config, audio: AUDIO, format: 'webm' });
      check(`a transcript that is ${label} is invalid_response`, !bad.ok && bad.reason === 'invalid_response', show(bad.reason));
    }
    upstream.setMode({ mode: 'ok', text: 'x'.repeat(CONTRACT.TEXT_MAX_CHARS) });
    check('a transcript at the cap is ok', (await run({ config, audio: AUDIO, format: 'webm' })).ok);
    upstream.setMode({ mode: 'garbage', text: undefined });
    check('a body that is not JSON is invalid_response', (await run({ config, audio: AUDIO, format: 'webm' })).reason === 'invalid_response');
    upstream.setMode({ mode: 'echo', echoStatus: 200 });
    const echoed = await run({ config, audio: AUDIO, format: 'webm' });
    check('a transcript carrying the key is refused', !echoed.ok && echoed.reason === 'invalid_response');

    console.log('\n--- status mapping ---');
    const statusCases = [
      [400, { error: { message: 'Invalid audio' } }, 'upstream_rejected'],
      [400, { error: { message: 'model openai/whisper-x is not a valid model ID' } }, 'unavailable_model'],
      [401, { error: { message: 'No auth credentials found' } }, 'upstream_auth'],
      [402, { error: { message: 'Insufficient credits' } }, 'upstream_billing'],
      [403, { error: { message: 'Key limit exceeded (monthly limit)' } }, 'spend_cap_reached'],
      [403, { error: { message: 'Not enough credits on this key' } }, 'spend_cap_reached'],
      [403, { error: { message: 'Forbidden' } }, 'upstream_auth'],
      [404, { error: { message: 'No endpoints found for openai/whisper-large-v3-turbo' } }, 'unavailable_model'],
      [408, { error: { message: 'Request timeout' } }, 'timeout'],
      [413, { error: { message: 'Payload too large' } }, 'upstream_rejected'],
      [418, 'teapot', 'upstream_rejected'],
      [429, { error: { message: 'Rate limited' } }, 'upstream_rate_limited'],
      [500, 'Internal error', 'upstream_unavailable'],
      [502, { error: { message: 'Bad gateway' } }, 'upstream_unavailable'],
      [503, { error: { message: 'No available providers' } }, 'upstream_unavailable'],
      [529, { error: { message: 'Overloaded' } }, 'upstream_unavailable'],
      [302, '', 'upstream_error'],
    ];
    for (const [status, errorBody, reason] of statusCases) {
      upstream.setMode({ mode: 'status', status, errorBody });
      const r = await run({ config, audio: AUDIO, format: 'webm', fetchImpl: (u, i) => globalThis.fetch(u, Object.assign({}, i, { redirect: 'manual' })) });
      check(`HTTP ${status} ${show(errorBody).slice(0, 40)} -> ${reason}`, !r.ok && r.reason === reason && r.upstreamStatus === status, show(r));
    }
    check('classifyStatus maps a 1xx to upstream_error', classifyStatus(101, '') === 'upstream_error');

    console.log('\n--- error envelopes on HTTP 200 ---');
    const envelopes = [
      [{ error: { code: 429, message: 'Rate limited upstream' } }, 'upstream_rate_limited'],
      [{ error: { code: 403, message: 'Key credit limit reached' } }, 'spend_cap_reached'],
      [{ error: { code: 502, message: 'Provider returned error' } }, 'upstream_unavailable'],
      [{ error: { message: 'no code at all' } }, 'upstream_error'],
      [{ error: 'a bare string' }, 'upstream_error'],
      [{ text: 'hi', error: { code: 400, message: 'bad' } }, 'upstream_rejected'],
    ];
    for (const [errorBody, reason] of envelopes) {
      upstream.setMode({ mode: 'error-200', errorBody });
      const r = await run({ config, audio: AUDIO, format: 'webm' });
      check(`200 ${show(errorBody).slice(0, 50)} -> ${reason}`, !r.ok && r.reason === reason && r.upstreamStatus === 200, show(r));
    }
    upstream.setMode({ mode: 'error-200', errorBody: [1, 2] });
    check('a JSON array body is invalid_response', (await run({ config, audio: AUDIO, format: 'webm' })).reason === 'invalid_response');

    console.log('\n--- echoing errors never leak ---');
    for (const echoStatus of [401, 500]) {
      upstream.setMode({ mode: 'echo', echoStatus, errorBody: undefined });
      const r = await run({ config, audio: AUDIO, format: 'webm' });
      check(`an echoing ${echoStatus} is a plain refusal`, !r.ok && JSON.stringify(Object.keys(r)) === JSON.stringify(['ok', 'reason', 'upstreamStatus', 'upstreamLatencyMs']));
    }
    upstream.setMode({ mode: 'echo', echoStatus: 200, echoAsError: true });
    const echoEnvelope = await run({ config, audio: AUDIO, format: 'webm' });
    check('an echoing error envelope is a plain refusal', !echoEnvelope.ok && echoEnvelope.reason === 'upstream_unavailable');

    console.log('\n--- deadline and fetch failures ---');
    upstream.setMode({ mode: 'hang' });
    const quick = Object.freeze(Object.assign(Object.create(null), {
      status: 'ok', upstreamUrl: upstream.url, model: 'openai/whisper-large-v3-turbo', apiKey: KEY, upstreamTimeoutMs: 150,
    }));
    const started = Date.now();
    const hung = await run({ config: quick, audio: AUDIO, format: 'webm' });
    const took = Date.now() - started;
    check('a hanging upstream is a timeout', !hung.ok && hung.reason === 'timeout', show(hung));
    check('the timeout fires near the deadline', took >= 140 && took < 2000, String(took));
    upstream.setMode({ mode: 'ok', delayMs: 400 });
    check('a slow answer past the deadline is a timeout', (await run({ config: quick, audio: AUDIO, format: 'webm' })).reason === 'timeout');
    upstream.setMode({ mode: 'ok', delayMs: 0 });

    const failures = [
      ['a synchronous throw', () => { throw new Error(KEY); }],
      ['a rejection', () => Promise.reject(new Error(KEY))],
      ['a non-object response', () => Promise.resolve('nope')],
      ['a status of 0', () => Promise.resolve({ status: 0 })],
      ['a status getter that throws', () => Promise.resolve({ get status() { throw new Error(KEY); } })],
    ];
    for (const [label, fetchImpl] of failures) {
      const r = await run({ config, audio: AUDIO, format: 'webm', fetchImpl });
      check(`${label} is upstream_error`, !r.ok && r.reason === 'upstream_error', show(r));
    }

    console.log('\n--- refused before any request ---');
    const before = upstream.requests.length;
    const cases = [
      ['no arguments', undefined, 'not_configured'],
      ['a disabled config', { config: loadSttConfig({}, { log: null }), audio: AUDIO, format: 'webm' }, 'not_configured'],
      ['empty audio', { config, audio: Buffer.alloc(0), format: 'webm' }, 'invalid_request'],
      ['a string instead of a Buffer', { config, audio: 'audio', format: 'webm' }, 'invalid_request'],
      ['an unknown format', { config, audio: AUDIO, format: 'flac' }, 'unsupported_media_type'],
    ];
    for (const [label, args, reason] of cases) {
      const r = await callTranscription(args);
      results.push(r);
      check(`${label} -> ${reason}`, !r.ok && r.reason === reason, show(r));
    }
    check('none of those reached the upstream', upstream.requests.length === before);
    let threw = false;
    try {
      await callTranscription({ config, audio: AUDIO, format: 'webm', now: () => { throw new Error('clock'); } });
    } catch (_e) {
      threw = true;
    }
    check('a throwing clock never rejects', !threw);

    console.log('\n--- nothing leaks ---');
    const all = show(results);
    check('no result carries the key', !all.includes(KEY));
    check('no result carries the audio', !all.includes(AUDIO_B64.slice(0, 40)));
    check('no result carries an upstream error message',
      !/Key limit exceeded|No endpoints found|Insufficient credits|teapot|Internal error/.test(all));
    check('every refusal reason is a gateway reason',
      results.filter((r) => !r.ok).every((r) => CONTRACT.GATEWAY_REASONS.includes(r.reason)));
  } finally {
    await upstream.close();
  }

  console.log(`\n=== stt-gateway-upstream results: ${passed} passed, ${failed} failed ===`);
  process.exit(failed > 0 ? 1 : 0);
}

main().catch((error) => {
  console.error('stt-gateway-upstream crashed:', error && error.stack ? error.stack : error);
  process.exit(1);
});
