/**
 * The FSB free trial -- the single upstream attempt of a call.
 *
 * Covers showcase/server/src/trial/upstream.js against the loopback fake:
 *   callChat
 *   - a streamed answer reaches the sink piece by piece, byte for byte, and
 *     its usage is read on the way; a whole answer reaches it in one piece;
 *   - one POST with only the Authorization, Content-Type, Accept and (when
 *     well-formed) x-session-id headers, and the body as it was given, as an
 *     object or already serialised;
 *   - a cost the upstream reports is believed, however high;
 *   - every failure before the answer starts is a typed reason and nothing
 *     reaches the sink: statuses, an error envelope with 200, a body that is
 *     not JSON, no answer before the deadline;
 *   - an answer that stops early is passed on as far as it came and reported
 *     as cut: the caller left, the upstream stalled or broke off;
 *   - an answer that carries the key is never passed on, also when the key is
 *     split over two pieces;
 *   callSpeech
 *   - the recording goes up byte for byte in a multipart form this module
 *     builds, with the model, the format, temperature 0 and the provider order;
 *   - the answer is the transcript, and with the long format the language and
 *     each segment's two scores, and nothing else of the upstream's reply;
 *   - failures are typed reasons; neither function ever rejects;
 *   both
 *   - once fetch has a request, nothing of the call keeps it while the answer
 *     is waited for.
 *
 * Run: node tests/trial-gateway-upstream.test.js
 */

'use strict';

const fs = require('fs');
const path = require('path');
const v8 = require('v8');
const vm = require('vm');

const ROOT = path.join(__dirname, '..');
const TRIAL_DIR = path.join(ROOT, 'showcase', 'server', 'src', 'trial');
const UPSTREAM_PATH = path.join(TRIAL_DIR, 'upstream.js');
const { callChat, callSpeech, classifyStatus, readUsage, createUsageReader, createLeakWatch, SPEECH_PROVIDERS } = require(UPSTREAM_PATH);
const { loadTrialConfig } = require(path.join(TRIAL_DIR, 'config.js'));
const { CONTRACT } = require(path.join(TRIAL_DIR, 'contract.js'));
const { MAX_METERED_USD } = require(path.join(TRIAL_DIR, 'ledger.js'));
const fake = require('./fixtures/trial-fake-upstream');

let passed = 0;
let failed = 0;
function check(label, cond, detail) {
  if (cond) { passed += 1; console.log(`  PASS: ${label}`); }
  else { failed += 1; console.log(`  FAIL: ${label}${detail === undefined ? '' : ` -- ${detail}`}`); }
}
function show(value) {
  try { return JSON.stringify(value); } catch (_e) { return String(value); }
}

const KEY = 'sk-or-test-UPSTREAM-SECRET-4455';
const BODY = Object.freeze({
  model: 'deepseek/deepseek-v4.1-flash-1214',
  messages: [{ role: 'user', content: 'PROMPT-MARKER open the page' }],
  max_tokens: 512,
  stream: true,
  stream_options: { include_usage: true },
});
const WAV = fake.makeWav(1.5, 0x22);

function configFor(upstream, extra) {
  return loadTrialConfig(Object.assign({
    TRIAL_ENABLED: 'true',
    TRIAL_API_KEY: KEY,
    TRIAL_UPSTREAM_BASE_URL: upstream.baseUrl,
    TRIAL_CHAT_IDLE_TIMEOUT_MS: '1000',
    TRIAL_SPEECH_TIMEOUT_MS: '1000',
  }, extra || {}), { log: null });
}

function makeSink(options = {}) {
  const sink = { started: [], chunks: [], text: () => Buffer.concat(sink.chunks).toString('utf8') };
  sink.start = (contentType) => { sink.started.push(contentType); };
  sink.write = (chunk) => {
    if (options.failAfter !== undefined && sink.chunks.length >= options.failAfter) throw new Error('gone');
    sink.chunks.push(Buffer.from(chunk));
    if (options.onWrite) options.onWrite(sink);
    return options.slow ? new Promise((resolve) => setTimeout(resolve, 5)) : undefined;
  };
  return sink;
}

/** A failure with its exact keys. `timedOut` is whether this server gave up waiting, which only its own deadline is. */
function isFailure(result, reason, timedOut = false) {
  return !!result && result.ok === false && result.reason === reason && result.timedOut === timedOut
    && show(Object.keys(result)) === show(['ok', 'reason', 'upstreamStatus', 'upstreamLatencyMs', 'timedOut']);
}

/** An upstream that sends its headers and then nothing. */
const silentAfterHeaders = (contentType) => async () => new Response(new ReadableStream({}), { status: 200, headers: { 'Content-Type': contentType } });

function wait(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function until(test, ms = 3000) {
  const end = Date.now() + ms;
  while (!test() && Date.now() < end) await wait(10);
  return test();
}

/** The garbage collector, switched on from inside: the suites run as plain `node file`. */
function collector() {
  v8.setFlagsFromString('--expose-gc');
  return vm.runInNewContext('gc');
}

// ---------------------------------------------------------------------------
function helpersSection() {
  console.log('\n--- helpers ---');
  const table = [
    [400, 'bad input', 'upstream_rejected'], [400, '{"error":{"message":"model x not found"}}', 'unavailable_model'],
    [401, '', 'upstream_auth'], [402, '', 'upstream_billing'], [403, 'Key limit exceeded', 'trial_paused'],
    [403, 'insufficient credits', 'trial_paused'], [403, 'forbidden', 'upstream_auth'], [404, '', 'unavailable_model'],
    [408, '', 'timeout'], [409, '', 'upstream_rejected'], [429, '', 'upstream_rate_limited'], [500, '', 'upstream_unavailable'],
    [503, '', 'upstream_unavailable'], [302, '', 'upstream_error'], [200, '', 'upstream_error'],
  ];
  for (const [status, text, reason] of table) {
    check(`classifyStatus(${status}, ${show(text.slice(0, 24))}) is ${reason}`, classifyStatus(status, text) === reason, classifyStatus(status, text));
  }
  check('every classification is a gateway reason', table.every(([status, text]) => CONTRACT.GATEWAY_REASONS.includes(classifyStatus(status, text))));

  check('readUsage reads tokens and cost',
    show(readUsage({ prompt_tokens: 10, completion_tokens: 2, cost: 0.001 })) === show({ inputTokens: 10, outputTokens: 2, cost: 0.001 }));
  check('readUsage gives null for what is missing or implausible',
    show(readUsage({ prompt_tokens: -1, completion_tokens: 1.5, cost: -0.5 })) === show({ inputTokens: null, outputTokens: null, cost: null })
      && show(readUsage(null)) === show({ inputTokens: null, outputTokens: null, cost: null }));
  // Were a cost above what a call can cost dropped, the call would be metered
  // by a small estimate: the one case that must be charged in full.
  check('a reported cost is believed, however high', readUsage({ cost: 10.01 }).cost === 10.01 && readUsage({ cost: 99 }).cost === 99);
  check('...up to what the ledger can hold', readUsage({ cost: 5000 }).cost === MAX_METERED_USD && readUsage({ cost: MAX_METERED_USD }).cost === MAX_METERED_USD);
  check('a free call costs nothing', readUsage({ cost: 0 }).cost === 0);
  for (const bad of ['1', NaN, Infinity, -Infinity, null, true, {}]) {
    check(`a cost of ${show(bad)} (${typeof bad}) is none`, readUsage({ cost: bad }).cost === null);
  }

  const reader = createUsageReader();
  reader.push('data: {"choices":[{"delta":{"content":"the \\"usage\\" word"}}]}\n\ndata: {"choices":[],"usa');
  reader.push('ge":{"prompt_tokens":1200,"completion_tokens":34,"cost":0.000027}}\r\n\r\ndata: [DONE]\n\n');
  check('the usage is read across pieces, with CRLF', show(reader.end()) === show({ inputTokens: 1200, outputTokens: 34, cost: 0.000027 }));
  const none = createUsageReader();
  none.push(': comment\n\ndata: {"choices":[{"delta":{"content":"hi"}}]}\n\ndata: [DONE]\n\n');
  check('a stream without a usage gives nulls', show(none.end()) === show({ inputTokens: null, outputTokens: null, cost: null }));
  const last = createUsageReader();
  last.push('data: {"usage":{"prompt_tokens":5,"completion_tokens":1}}');
  check('a last line without a newline is read too', last.end().inputTokens === 5);
  const long = createUsageReader();
  long.push('data: ' + 'x'.repeat(1024 * 1024 + 10));
  long.push('y"usage"\n');
  long.push('data: {"usage":{"prompt_tokens":7,"completion_tokens":1}}\n');
  check('an endless line is skipped and the next one read', long.end().inputTokens === 7);
  const broken = createUsageReader();
  broken.push('data: {"usage": not json}\n');
  check('a usage line that is not JSON is ignored', broken.end().inputTokens === null);

  const watch = createLeakWatch(KEY);
  check('the key split over two pieces is seen', watch('x ' + KEY.slice(0, 9)) === false && watch(KEY.slice(9) + ' y') === true);
  check('text without the key is not', createLeakWatch(KEY)('sk-or-test nothing here') === false);
  check('the speech providers', show(SPEECH_PROVIDERS) === show(['groq', 'deepinfra', 'primeintellect']) && Object.isFrozen(SPEECH_PROVIDERS));
}

async function chatOkSection(upstream) {
  console.log('\n--- callChat: an answer ---');
  const config = configFor(upstream);
  upstream.setMode({ mode: 'ok' });
  let sink = makeSink({ slow: true });
  let r = await callChat({ config, body: BODY, sink, sessionId: 'sess-123' });
  check('a streamed answer is ok and whole', r.ok === true && r.cut === null, show(r));
  check('the result has exactly its keys',
    show(Object.keys(r)) === show(['ok', 'cut', 'usage', 'outputBytes', 'upstreamStatus', 'upstreamLatencyMs']));
  check('the sink is started once as an event stream', show(sink.started) === show(['text/event-stream']));
  const text = sink.text();
  check('every piece reaches the sink, in order',
    fake.DEFAULT_PIECES.every((piece) => text.includes(JSON.stringify(piece).slice(1, -1))) && text.endsWith('data: [DONE]\n\n'), text.slice(-120));
  check('the upstream\'s keep-alive comment is passed on too', text.startsWith(': OPENROUTER PROCESSING\n\n'));
  check('outputBytes is what the sink got', r.outputBytes === Buffer.byteLength(text));
  check('the usage is read on the way', show(r.usage) === show({ inputTokens: 1200, outputTokens: 34, cost: 0.0000274 }), show(r.usage));
  check('status and latency are reported', r.upstreamStatus === 200 && Number.isInteger(r.upstreamLatencyMs) && r.upstreamLatencyMs >= 0);

  const sent = upstream.requests[upstream.requests.length - 1];
  check('one POST to the chat path', sent.method === 'POST' && sent.path === '/api/v1/chat/completions' && sent.kind === 'chat');
  check('the body goes up as given', show(sent.body) === show(BODY));
  check('the key is the bearer', sent.headers.authorization === 'Bearer ' + KEY);
  check('a streamed call accepts an event stream', sent.headers.accept === 'text/event-stream' && sent.headers['content-type'] === 'application/json');
  check('a well-formed session ID is passed on', sent.headers['x-session-id'] === 'sess-123');
  const ours = ['authorization', 'content-type', 'accept', 'x-session-id'];
  const transport = ['host', 'connection', 'content-length', 'accept-encoding', 'accept-language', 'sec-fetch-mode', 'user-agent', 'transfer-encoding'];
  check('no other header is sent', Object.keys(sent.headers).every((name) => ours.includes(name) || transport.includes(name)),
    Object.keys(sent.headers).join(','));

  for (const bad of ['has space', 'x'.repeat(129), 'new\nline', '', 42, null]) {
    await callChat({ config, body: BODY, sink: makeSink(), sessionId: bad });
    check(`session ID ${show(bad)} is not passed on`, upstream.requests[upstream.requests.length - 1].headers['x-session-id'] === undefined);
  }

  upstream.setMode({ mode: 'ok-no-usage' });
  sink = makeSink();
  r = await callChat({ config, body: BODY, sink });
  check('a stream without a usage is ok with nulls', r.ok === true && r.cut === null && show(r.usage) === show({ inputTokens: null, outputTokens: null, cost: null }));

  upstream.setMode({ mode: 'ok' });
  const whole = Object.assign({}, BODY);
  delete whole.stream;
  delete whole.stream_options;
  sink = makeSink();
  r = await callChat({ config, body: whole, sink });
  const answer = JSON.parse(sink.text());
  check('a whole answer reaches the sink as JSON, in one piece',
    r.ok === true && r.cut === null && show(sink.started) === show(['application/json']) && sink.chunks.length === 1
      && answer.choices[0].message.content === fake.DEFAULT_PIECES.join(''));
  check('its usage is read', r.usage.inputTokens === 1200 && r.usage.cost === 0.0000274);
  check('a whole call accepts JSON', upstream.requests[upstream.requests.length - 1].headers.accept === 'application/json');

  // The router serialises the body itself, so that it need not keep the object.
  for (const [label, payload] of [['bytes', Buffer.from(JSON.stringify(BODY), 'utf8')], ['text', JSON.stringify(BODY)]]) {
    sink = makeSink();
    const before = upstream.requests.length;
    r = await callChat({ config, payload, stream: true, sink, sessionId: 'sess-123' });
    const got = upstream.requests[upstream.requests.length - 1];
    check(`a body given as ${label} is answered as a stream`,
      r.ok === true && r.cut === null && show(sink.started) === show(['text/event-stream']) && sink.text().endsWith('data: [DONE]\n\n'), show(r));
    check('...is sent once, as it is', upstream.requests.length === before + 1 && show(got.body) === show(BODY) && got.rawBody === JSON.stringify(BODY));
    check('...with the same headers', got.headers.accept === 'text/event-stream' && got.headers['content-type'] === 'application/json'
      && got.headers.authorization === 'Bearer ' + KEY && got.headers['x-session-id'] === 'sess-123');
    check('...and its usage is read', show(r.usage) === show({ inputTokens: 1200, outputTokens: 34, cost: 0.0000274 }), show(r.usage));
  }
  sink = makeSink();
  r = await callChat({ config, payload: JSON.stringify(whole), sink });
  check('serialised, a call is a stream only when it is said to be',
    r.ok === true && show(sink.started) === show(['application/json'])
      && upstream.requests[upstream.requests.length - 1].headers.accept === 'application/json', show(r));
  const sentBefore = upstream.requests.length;
  for (const bad of [Buffer.alloc(0), '', 42, { messages: [] }, null, true]) {
    check(`a serialised body of ${Buffer.isBuffer(bad) ? 'no bytes' : show(bad)} is server_error`,
      isFailure(await callChat({ config, payload: bad, stream: true, sink: makeSink() }), 'server_error'));
  }
  check('...and none of them is sent', upstream.requests.length === sentBefore);
}

async function chatFailureSection(upstream) {
  console.log('\n--- callChat: failures before the answer ---');
  const config = configFor(upstream);
  const untouched = (sink) => sink.started.length === 0 && sink.chunks.length === 0;
  for (const [status, errorBody, reason] of [
    [400, { error: { message: 'bad request' } }, 'upstream_rejected'],
    [400, { error: { message: 'model nvidia/x is not a valid model ID' } }, 'unavailable_model'],
    [401, { error: { message: 'no auth' } }, 'upstream_auth'],
    [402, { error: { message: 'pay' } }, 'upstream_billing'],
    [403, { error: { message: 'Key limit exceeded' } }, 'trial_paused'],
    [404, 'not found', 'unavailable_model'],
    [429, { error: { message: 'slow down' } }, 'upstream_rate_limited'],
    [500, 'boom', 'upstream_unavailable'],
    [503, '', 'upstream_unavailable'],
  ]) {
    upstream.setMode({ mode: 'status', status, errorBody });
    const sink = makeSink();
    const r = await callChat({ config, body: BODY, sink });
    check(`HTTP ${status} is ${reason}`, isFailure(r, reason) && r.upstreamStatus === status && untouched(sink), show(r));
  }
  for (const [code, message, reason] of [[429, 'rate', 'upstream_rate_limited'], [502, 'provider', 'upstream_unavailable'], [402, 'credits', 'upstream_billing'],
    ['x', 'odd', 'upstream_error']]) {
    upstream.setMode({ mode: 'error-200', errorBody: undefined, errorCode: code, errorMessage: message });
    const sink = makeSink();
    const r = await callChat({ config, body: BODY, sink });
    check(`an error envelope with 200 and code ${show(code)} is ${reason}`, isFailure(r, reason) && r.upstreamStatus === 200 && untouched(sink), show(r));
  }
  // The upstream saying that it ran out of time is not this server giving up on it.
  for (const [name, mode] of [['an HTTP 408', { mode: 'status', status: 408, errorBody: 'slow' }],
    ['an error envelope with 200 and code 408', { mode: 'error-200', errorBody: undefined, errorCode: 408, errorMessage: 'slow' }]]) {
    upstream.setMode(mode);
    const sink = makeSink();
    const r = await callChat({ config, body: BODY, sink });
    check(`${name} is a timeout, and not one of this server's`, isFailure(r, 'timeout', false) && untouched(sink), show(r));
  }
  upstream.setMode({ mode: 'garbage' });
  let sink = makeSink();
  let r = await callChat({ config, body: BODY, sink });
  check('a 200 that is not JSON is invalid_response', isFailure(r, 'invalid_response') && untouched(sink), show(r));

  upstream.setMode({ mode: 'hang' });
  sink = makeSink();
  const started = Date.now();
  r = await callChat({ config, body: BODY, sink });
  check('no answer before the deadline is a timeout', isFailure(r, 'timeout', true) && untouched(sink) && Date.now() - started < 3000, show(r));
  const silent = await Promise.all(['text/event-stream', 'application/json'].map(async (type) => {
    const quiet = makeSink();
    return { type, sink: quiet, result: await callChat({ config, body: BODY, sink: quiet, fetchImpl: silentAfterHeaders(type) }) };
  }));
  for (const each of silent) {
    check(`...and so is ${each.type} that stops after its headers`,
      isFailure(each.result, 'timeout', true) && each.result.upstreamStatus === 200 && untouched(each.sink), show(each.result));
  }

  upstream.setMode({ mode: 'echo', echoStatus: 401 });
  sink = makeSink();
  r = await callChat({ config, body: BODY, sink });
  check('an error body that echoes the key and the prompt gives only a reason',
    isFailure(r, 'upstream_auth') && untouched(sink) && !show(r).includes(KEY) && !show(r).includes('PROMPT-MARKER'), show(r));
  upstream.setMode({ mode: 'echo', echoStatus: 200, echoAsError: true });
  r = await callChat({ config, body: BODY, sink: makeSink() });
  check('so does an error envelope that echoes them', r.ok === false && !show(r).includes(KEY) && !show(r).includes('PROMPT-MARKER'), show(r));

  console.log('\n--- callChat: bad arguments ---');
  upstream.setMode({ mode: 'ok' });
  const before = upstream.requests.length;
  check('no config is not_configured', isFailure(await callChat({ config: null, body: BODY, sink: makeSink() }), 'not_configured'));
  check('a disabled config is not_configured',
    isFailure(await callChat({ config: loadTrialConfig({}, { log: null }), body: BODY, sink: makeSink() }), 'not_configured'));
  check('no body is server_error', isFailure(await callChat({ config, body: null, sink: makeSink() }), 'server_error'));
  check('no sink is server_error', isFailure(await callChat({ config, body: BODY }), 'server_error'));
  const cyclic = { messages: [] };
  cyclic.self = cyclic;
  check('a body that cannot be written is server_error', isFailure(await callChat({ config, body: cyclic, sink: makeSink() }), 'server_error'));
  check('no arguments never rejects', isFailure(await callChat(), 'not_configured'));
  const gone = new AbortController();
  gone.abort();
  check('a caller who has already left is not called for',
    isFailure(await callChat({ config, body: BODY, sink: makeSink(), signal: gone.signal }), 'server_error'));
  check('none of those reached the upstream', upstream.requests.length === before);
  const throwing = await callChat({ config, body: BODY, sink: makeSink(), fetchImpl: () => { throw new Error('KEY ' + KEY); } });
  check('a fetch that throws is upstream_error, without its message', isFailure(throwing, 'upstream_error') && !show(throwing).includes(KEY));
  const odd = await callChat({ config, body: BODY, sink: makeSink(), fetchImpl: async () => ({ status: 'two hundred' }) });
  check('a response without a status is upstream_error', isFailure(odd, 'upstream_error'));
  const redirect = await callChat({ config, body: BODY, sink: makeSink(), fetchImpl: async (url, init) => {
    if (init.redirect !== 'error') throw new Error('redirects must be refused');
    return new Response('{"choices":[]}', { status: 200, headers: { 'content-type': 'application/json' } });
  } });
  check('redirects are refused by the request itself', redirect.ok === true || isFailure(redirect, 'invalid_response'), show(redirect));
}

async function chatCutSection(upstream) {
  console.log('\n--- callChat: an answer that stops early ---');
  const config = configFor(upstream);
  upstream.setMode({ mode: 'stall' });
  let sink = makeSink();
  let r = await callChat({ config, body: BODY, sink });
  check('a stream that stalls is cut by the deadline', r.ok === true && r.cut === 'deadline', show(r));
  check('what came before was passed on', sink.text().includes('Opening ') && r.outputBytes === Buffer.byteLength(sink.text()));
  check('no usage came', r.usage.inputTokens === null && r.usage.cost === null);

  upstream.setMode({ mode: 'break' });
  sink = makeSink();
  r = await callChat({ config, body: BODY, sink });
  check('a stream the upstream breaks off is cut', r.ok === true && r.cut === 'upstream' && sink.text().includes('Opening '), show(r));

  upstream.setMode({ mode: 'ok', pieces: ['one ', 'two ', 'three ', 'four ', 'five '], pieceDelayMs: 60 });
  const leaving = new AbortController();
  sink = makeSink({ onWrite: (s) => { if (s.text().includes('two ')) leaving.abort(); } });
  r = await callChat({ config, body: BODY, sink, signal: leaving.signal });
  check('a caller who leaves cuts the answer', r.ok === true && r.cut === 'client', show(r));
  check('nothing more is passed on after that', !sink.text().includes('five ') && !sink.text().includes('[DONE]'));
  await new Promise((resolve) => setTimeout(resolve, 150));
  const left = upstream.requests[upstream.requests.length - 1];
  check('and the upstream connection is let go', left.closed === true && left.finished === false, show([left.closed, left.finished]));

  sink = makeSink({ failAfter: 2 });
  r = await callChat({ config, body: BODY, sink });
  check('a sink that fails cuts the answer as the caller\'s leaving', r.ok === true && r.cut === 'client' && sink.chunks.length === 2, show(r));

  upstream.setMode({ mode: 'ok', pieces: ['slow ', 'answer'], pieceDelayMs: 300 });
  // Shorter than the config's own floor allows, so set on a copy.
  const quick = Object.assign({}, configFor(upstream, { TRIAL_CHAT_IDLE_TIMEOUT_MS: '2000' }), { chatMaxMs: 150 });
  Object.defineProperty(quick, 'apiKey', { value: KEY });
  sink = makeSink();
  r = await callChat({ config: quick, body: BODY, sink });
  check('the longest a whole answer may take cuts it too', r.ok === true && r.cut === 'deadline', show(r));
  upstream.setMode({ pieces: undefined, pieceDelayMs: 0 });

  console.log('\n--- callChat: the key never reaches the caller ---');
  upstream.setMode({ mode: 'echo', echoStatus: 200, echoAsError: false });
  sink = makeSink();
  r = await callChat({ config, body: BODY, sink });
  const half = Math.floor(('Bearer ' + KEY).length / 2);
  check('a stream that carries the key, split over two pieces, is cut at the leak', r.ok === true && r.cut === 'leak', show(r));
  check('the sink never holds the whole key', !sink.text().includes(KEY));
  check('nor the piece that completed it', !sink.text().includes(('Bearer ' + KEY).slice(half)));
  const whole = Object.assign({}, BODY);
  delete whole.stream;
  sink = makeSink();
  r = await callChat({ config, body: whole, sink });
  check('a whole answer that carries the key is invalid_response and never passed on',
    isFailure(r, 'invalid_response') && sink.chunks.length === 0, show(r));
}

async function speechSection(upstream) {
  console.log('\n--- callSpeech ---');
  const config = configFor(upstream);
  upstream.setMode({ mode: 'ok', text: 'Book a table TRANSCRIPT-MARKER', seconds: 1.5, cost: 0.0000165 });
  let r = await callSpeech({ config, audio: WAV, format: 'verbose_json' });
  check('a recording is transcribed', r.ok === true, show(r));
  check('the result has exactly its keys', show(Object.keys(r)) === show(['ok', 'body', 'seconds', 'cost', 'upstreamStatus', 'upstreamLatencyMs']));
  check('the long format gives the transcript, the language and the segments\' two scores',
    show(r.body) === show({ text: 'Book a table TRANSCRIPT-MARKER', language: 'english',
      segments: [{ no_speech_prob: 0.02, avg_logprob: -0.21 }, { no_speech_prob: 0.4, avg_logprob: -0.9 }] }), show(r.body));
  check('nothing else of the upstream\'s reply is passed on',
    !show(r).includes(fake.PROVIDER_MARKER) && !show(r).includes(fake.SEGMENT_TEXT_MARKER) && !show(r).includes('tokens'));
  check('seconds and cost are reported', r.seconds === 1.5 && r.cost === 0.0000165 && r.upstreamStatus === 200);

  const sent = upstream.requests[upstream.requests.length - 1];
  check('one POST to the transcription path', sent.method === 'POST' && sent.path === '/api/v1/audio/transcriptions' && sent.kind === 'speech');
  check('the recording goes up byte for byte', Buffer.isBuffer(sent.audio) && sent.audio.equals(WAV));
  check('the form names the model, the format, temperature 0, the provider order and that nothing is kept',
    show(sent.fields) === show({ model: 'openai/whisper-large-v3-turbo', response_format: 'verbose_json', temperature: '0',
      provider: JSON.stringify({ order: SPEECH_PROVIDERS, allow_fallbacks: true, zdr: true, data_collection: 'deny' }) }), show(sent.fields));
  check('it is a multipart form with the key as bearer',
    /^multipart\/form-data; boundary=/.test(sent.headers['content-type']) && sent.headers.authorization === 'Bearer ' + KEY
      && sent.headers.accept === 'application/json');
  check('the file is named as a WAV', /filename="speech\.wav"/.test(sent.rawBody) && /Content-Type: audio\/wav/i.test(sent.rawBody));

  r = await callSpeech({ config, audio: WAV, format: 'json' });
  check('the short format gives the transcript alone', show(r.body) === show({ text: 'Book a table TRANSCRIPT-MARKER' }));
  check('and asks the upstream for it', upstream.requests[upstream.requests.length - 1].fields.response_format === 'json');

  upstream.setMode({ mode: 'ok', language: 'Not A Language!! 123', segments: [{ no_speech_prob: 'high', avg_logprob: NaN, extra: 1 }, 'x', null] });
  r = await callSpeech({ config, audio: WAV, format: 'verbose_json' });
  check('a language that is not a name and scores that are not numbers are left out',
    r.ok === true && show(r.body) === show({ text: 'Book a table TRANSCRIPT-MARKER', segments: [{}] }), show(r.body));
  upstream.setMode({ language: undefined, segments: Array.from({ length: 500 }, () => ({ no_speech_prob: 0.1, avg_logprob: -0.3 })) });
  r = await callSpeech({ config, audio: WAV, format: 'verbose_json' });
  check('segments are capped', r.ok === true && r.body.segments.length === CONTRACT.SEGMENTS_MAX);
  upstream.setMode({ segments: undefined });

  upstream.setMode({ mode: 'ok-no-usage' });
  r = await callSpeech({ config, audio: WAV, format: 'json' });
  check('an answer without a usage is ok with nulls', r.ok === true && r.seconds === null && r.cost === null);
  upstream.setMode({ mode: 'ok', seconds: -4, cost: -3 });
  r = await callSpeech({ config, audio: WAV, format: 'json' });
  check('an implausible usage is dropped', r.ok === true && r.seconds === null && r.cost === null);
  upstream.setMode({ mode: 'ok', seconds: 1.5, cost: 500 });
  r = await callSpeech({ config, audio: WAV, format: 'json' });
  check('a reported cost is believed, however high', r.ok === true && r.cost === 500, show(r.cost));
  upstream.setMode({ seconds: undefined, cost: undefined });

  console.log('\n--- callSpeech: failures ---');
  for (const [status, errorBody, reason] of [
    [400, { error: { message: 'bad audio' } }, 'upstream_rejected'], [401, 'no', 'upstream_auth'], [402, 'pay', 'upstream_billing'],
    [403, { error: { message: 'limit reached' } }, 'trial_paused'], [404, { error: { message: 'no such model' } }, 'unavailable_model'],
    [429, 'slow', 'upstream_rate_limited'], [502, 'bad gateway', 'upstream_unavailable'],
  ]) {
    upstream.setMode({ mode: 'status', status, errorBody });
    r = await callSpeech({ config, audio: WAV, format: 'json' });
    check(`HTTP ${status} is ${reason}`, isFailure(r, reason) && r.upstreamStatus === status, show(r));
  }
  for (const [name, mode] of [['an HTTP 408', { mode: 'status', status: 408, errorBody: 'slow' }],
    ['an error envelope with 200 and code 408', { mode: 'error-200', errorBody: undefined, errorCode: 408, errorMessage: 'slow' }]]) {
    upstream.setMode(mode);
    r = await callSpeech({ config, audio: WAV, format: 'json' });
    check(`${name} is a timeout, and not one of this server's`, isFailure(r, 'timeout', false), show(r));
  }
  upstream.setMode({ mode: 'error-200', errorBody: undefined, errorCode: 503, errorMessage: 'provider down' });
  check('an error envelope with 200 is classified by its code',
    isFailure(await callSpeech({ config, audio: WAV, format: 'json' }), 'upstream_unavailable'));
  upstream.setMode({ mode: 'garbage' });
  check('a 200 that is not JSON is invalid_response', isFailure(await callSpeech({ config, audio: WAV, format: 'json' }), 'invalid_response'));
  upstream.setMode({ mode: 'ok', text: 42 });
  check('a transcript that is not text is invalid_response', isFailure(await callSpeech({ config, audio: WAV, format: 'json' }), 'invalid_response'));
  upstream.setMode({ mode: 'ok', text: 'x'.repeat(CONTRACT.TEXT_MAX_CHARS + 1) });
  check('a transcript that is too long is invalid_response', isFailure(await callSpeech({ config, audio: WAV, format: 'json' }), 'invalid_response'));
  upstream.setMode({ mode: 'echo', echoStatus: 200, echoAsError: false, text: undefined });
  r = await callSpeech({ config, audio: WAV, format: 'json' });
  check('a transcript that carries the key is never passed on', isFailure(r, 'invalid_response') && !show(r).includes(KEY), show(r));
  upstream.setMode({ mode: 'echo', echoStatus: 401 });
  r = await callSpeech({ config, audio: WAV, format: 'json' });
  check('an error body that echoes the key gives only a reason', isFailure(r, 'upstream_auth') && !show(r).includes(KEY));
  upstream.setMode({ mode: 'hang' });
  const started = Date.now();
  r = await callSpeech({ config, audio: WAV, format: 'json' });
  check('no answer before the deadline is a timeout', isFailure(r, 'timeout', true) && Date.now() - started < 3000, show(r));
  r = await callSpeech({ config, audio: WAV, format: 'json', fetchImpl: silentAfterHeaders('application/json') });
  check('...and so is an answer that stops after its headers', isFailure(r, 'timeout', true) && r.upstreamStatus === 200, show(r));

  upstream.setMode({ mode: 'ok' });
  const before = upstream.requests.length;
  check('no config is not_configured', isFailure(await callSpeech({ config: null, audio: WAV, format: 'json' }), 'not_configured'));
  check('no audio is invalid_request', isFailure(await callSpeech({ config, audio: Buffer.alloc(0), format: 'json' }), 'invalid_request'));
  check('audio that is not a Buffer is invalid_request', isFailure(await callSpeech({ config, audio: 'RIFF', format: 'json' }), 'invalid_request'));
  check('an unknown format is invalid_request', isFailure(await callSpeech({ config, audio: WAV, format: 'srt' }), 'invalid_request'));
  check('no arguments never rejects', isFailure(await callSpeech(), 'not_configured'));
  check('none of those reached the upstream', upstream.requests.length === before);
  const throwing = await callSpeech({ config, audio: WAV, format: 'json', fetchImpl: () => { throw new Error('KEY ' + KEY); } });
  check('a fetch that throws is upstream_error, without its message', isFailure(throwing, 'upstream_error') && !show(throwing).includes(KEY));
}

/**
 * Starts a call with a request made here, and gives back the request held
 * weakly. Not an async function, so that nothing of it outlives its return: an
 * async one would keep the request itself, which is the fault looked for.
 */
function startCall(kind, config, fetchImpl) {
  if (kind === 'chat') {
    const payload = Buffer.from(JSON.stringify(Object.assign({}, BODY, { messages: [{ role: 'user', content: 'x'.repeat(100000) }] })), 'utf8');
    return { request: new WeakRef(payload), call: callChat({ config, payload, stream: true, sink: makeSink(), fetchImpl }) };
  }
  const audio = fake.makeWav(3, 0x11);
  return { request: new WeakRef(audio), call: callSpeech({ config, audio, format: 'json', fetchImpl }) };
}

// An answer can take ten minutes and a request can be two megabytes. Kept for
// the length of the call, twelve of them were 24 MB of a 256 MB machine, and
// they were kept: an async function holds what it was called with for as long
// as it waits, whatever its code does with the names.
async function letGoSection(upstream) {
  console.log('\n--- the request while its call waits ---');
  const gc = collector();
  const config = configFor(upstream, { TRIAL_CHAT_IDLE_TIMEOUT_MS: '20000', TRIAL_SPEECH_TIMEOUT_MS: '20000' });
  const answers = {
    chat: () => new Response('data: {"choices":[{"delta":{"content":"ok"}}]}\n\ndata: [DONE]\n\n', { status: 200, headers: { 'Content-Type': 'text/event-stream' } }),
    speech: () => new Response(JSON.stringify({ text: 'hello' }), { status: 200, headers: { 'Content-Type': 'application/json' } }),
  };
  // [the call, whether the upstream keeps what it was given, whether the request is then still held]
  const cases = [
    ['chat', false, false],
    ['speech', false, false],
    // The form that goes upstream has a copy of the recording, so the recording
    // itself is let go even while fetch holds the form.
    ['speech', true, false],
    // The check can tell: a request that fetch still holds is not collected.
    ['chat', true, true],
  ];
  for (const [kind, keeps, held] of cases) {
    let answer = null;
    const kept = [];
    // An upstream that has the request and has not answered yet.
    const fetchImpl = (url, init) => {
      if (keeps) kept.push(init.body);
      return new Promise((resolve) => { answer = resolve; });
    };
    const started = startCall(kind, config, fetchImpl);
    await until(() => answer !== null);
    const gone = await until(() => { gc(); return started.request.deref() === undefined; }, held ? 300 : 3000);
    const what = kind === 'chat' ? 'a chat request' : 'a recording';
    if (held) {
      check(`(${what} that fetch still holds is not collected: the check can tell)`, answer !== null && gone === false && kept.length === 1);
    } else {
      check(`${what} is kept by nothing of its call once fetch has it${keeps ? ', also while fetch holds what it was given' : ''}`,
        answer !== null && gone === true, show({ started: answer !== null, gone }));
    }
    answer(answers[kind]());
    const r = await started.call;
    check('...and the call ends as any other', r.ok === true && (kind === 'chat' ? r.cut === null : r.body.text === 'hello'), show(r));
  }
  for (const odd of [null, 7, 'x', []]) {
    check(`called with ${show(odd)}, neither function throws or rejects`,
      isFailure(await callChat(odd), 'not_configured') && isFailure(await callSpeech(odd), 'not_configured'));
  }
}

function sourceSection() {
  console.log('\n--- the source ---');
  const source = fs.readFileSync(UPSTREAM_PATH, 'utf8');
  check('it never logs', !/console\./.test(source));
  check('it never reads process.env', !/process\.env/.test(source));
  check('both requests refuse redirects', (source.match(/^\s+redirect: 'error',$/gm) || []).length === 2);
  check('no retry loop', !/retr(y|ies)\s*[<(=]/i.test(source));
}

async function main() {
  const upstream = await fake.startFakeUpstream({ mode: 'ok' });
  try {
    helpersSection();
    await chatOkSection(upstream);
    await chatFailureSection(upstream);
    await chatCutSection(upstream);
    await speechSection(upstream);
    await letGoSection(upstream);
    sourceSection();
  } finally {
    await upstream.close();
  }
  console.log(`\n=== trial-gateway-upstream results: ${passed} passed, ${failed} failed ===`);
  process.exit(failed > 0 ? 1 : 0);
}

main().catch((error) => {
  console.error('trial-gateway-upstream crashed:', error && error.stack ? error.stack : error);
  process.exit(1);
});
