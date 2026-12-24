'use strict';

/**
 * utils/voice-transcribe.js: the WAV and the request, every reply of the two
 * endpoints, the words two transcripts agree on, and Whisper's answers to
 * silence.
 *
 * Run: node tests/voice-transcribe.test.js
 */

const test = require('node:test');
const assert = require('node:assert');
const T = require('../extension/utils/voice-transcribe.js');

const SAMPLES = Float32Array.from({ length: 1600 }, (_, i) => Math.sin(i / 5));
const ASK = { service: 'openrouter', model: 'openai/whisper-large-v3-turbo', key: 'sk-or-secret', samples: SAMPLES };
const answer = (status, body) => async () => ({ status, text: async () => (typeof body === 'string' ? body : JSON.stringify(body)) });

test('the WAV is 16 kHz, mono, 16 bit', () => {
  const bytes = T.wav(Float32Array.of(0, 1, -1, 2));
  const view = new DataView(bytes.buffer);
  assert.strictEqual(Buffer.from(bytes.slice(0, 4)).toString() + Buffer.from(bytes.slice(8, 16)).toString(), 'RIFFWAVEfmt ');
  assert.deepStrictEqual([view.getUint16(22, true), view.getUint32(24, true), view.getUint16(34, true), view.getUint32(40, true)], [1, 16000, 16, 8]);
  assert.deepStrictEqual([44, 46, 48, 50].map((at) => view.getInt16(at, true)), [0, 32767, -32768, 32767], 'loud samples are clipped');
  assert.strictEqual(bytes.length, 52);
});

test('the request is multipart, and names the providers to OpenRouter only', async () => {
  const router = T.buildRequest(ASK);
  assert.strictEqual(router.url, 'https://openrouter.ai/api/v1/audio/transcriptions');
  assert.deepStrictEqual(router.init.headers, { Authorization: 'Bearer sk-or-secret' }, 'the boundary is the browser\'s to write');
  const body = router.init.body;
  assert.deepStrictEqual([body.get('model'), body.get('response_format'), body.get('file').type, body.get('file').size], [ASK.model, 'json', 'audio/wav', 3244]);
  assert.strictEqual(JSON.parse(body.get('provider')).allow_fallbacks, true);
  const openai = T.buildRequest({ ...ASK, service: 'openai', model: 'gpt-transcribe' });
  assert.strictEqual(openai.url, 'https://api.openai.com/v1/audio/transcriptions');
  assert.strictEqual(openai.init.body.get('provider'), null);
});

test('replies: words, refusals and passing failures', () => {
  const reason = (status, body) => T.readReply(status, typeof body === 'string' ? body : JSON.stringify(body), 'sk-or-secret').reason;
  assert.deepStrictEqual(T.readReply(200, '{"text":" Go home. ","usage":{"seconds":1}}'), { ok: true, text: 'Go home.' });
  assert.strictEqual(reason(401, { error: { message: 'No auth credentials found' } }), 'auth');
  assert.strictEqual(reason(402, {}), 'billing');
  assert.strictEqual(reason(403, { error: { message: 'Key limit exceeded' } }), 'billing');
  assert.strictEqual(reason(404, { error: { message: 'No endpoints found' } }), 'missing_model');
  assert.strictEqual(reason(400, { error: { message: 'x/y is not a valid model ID' } }), 'missing_model');
  assert.strictEqual(reason(400, { error: { message: 'could not decode audio' } }), 'rejected');
  assert.strictEqual(reason(429, { error: { code: 'insufficient_quota', message: 'You exceeded your current quota' } }), 'billing');
  assert.strictEqual(reason(429, {}), 'rate_limited');
  assert.strictEqual(reason(503, '<html>'), 'unavailable');
  assert.strictEqual(reason(200, { error: { code: 402, message: 'Insufficient credits' } }), 'billing', 'a failure inside a 200');
  assert.strictEqual(reason(200, { error: { message: 'boom' } }), 'unavailable');
  assert.strictEqual(reason(200, 'not json'), 'invalid');
  assert.strictEqual(reason(200, { text: 'your key is sk-or-secret' }), 'invalid', 'a transcript never carries the key');
  assert.deepStrictEqual(['auth', 'billing', 'missing_model', 'timeout', 'rate_limited'].map(T.isRefusal), [true, true, true, false, false]);
});

test('a call never rejects, and tells a deadline from a stop and a lost network', async () => {
  assert.deepStrictEqual(await T.transcribe({ ...ASK, fetchImpl: answer(200, { text: 'hi' }) }), { ok: true, text: 'hi' });
  assert.strictEqual((await T.transcribe({ ...ASK, fetchImpl: async () => { throw new TypeError('offline'); } })).reason, 'network');
  const hang = (_url, init) => new Promise((_resolve, reject) => init.signal.addEventListener('abort', () => reject(new Error('aborted'))));
  assert.strictEqual((await T.transcribe({ ...ASK, timeoutMs: 5, fetchImpl: hang })).reason, 'timeout');
  const stop = new AbortController();
  const pending = T.transcribe({ ...ASK, signal: stop.signal, fetchImpl: hang });
  stop.abort();
  assert.strictEqual((await pending).reason, 'aborted');
  assert.strictEqual((await T.transcribe({ ...ASK, signal: stop.signal, fetchImpl: hang })).reason, 'aborted');
});

test('only words two transcripts in a row agree on count, and none is taken back', () => {
  const agreement = T.createAgreement();
  const seen = [
    'Go to',
    'Go to Amazon.',
    'Go to amazon and fine',
    'Go to Amazon, and find stove',
    'Go to Amazon and find stovetop',
    'Go to Amazon and find stovetop kettles under fifty.',
    'Go to Amazon and find stovetop kettles under 50.'
  ].map((text) => agreement.add(text));
  assert.deepStrictEqual(seen.map((s) => s.count), [0, 2, 3, 4, 5, 6, 8]);
  assert.deepStrictEqual(seen.map((s) => s.text), [
    '', 'Go to', 'Go to amazon', 'Go to amazon, and', 'Go to amazon, and find', 'Go to amazon, and find stovetop', 'Go to amazon, and find stovetop kettles under'
  ], 'each word as it was written when it was agreed');
  assert.strictEqual(seen[0].grew, false);

  const shaky = T.createAgreement();
  for (const text of ['open the door', 'open the door', 'open a', 'open']) shaky.add(text);
  assert.deepStrictEqual(shaky.add('open'), { text: 'open the door', count: 3, grew: false });
});

test('words are found in languages without spaces, and joined as they are written', () => {
  assert.ok(T.words('京都のホテルを探して').length >= 3);
  assert.deepStrictEqual(T.words("Don’t stop, Zoë!").map((w) => w.word), ["don't", 'stop', 'zoë']);
  assert.strictEqual(T.join('find a kettle', 'under 50'), 'find a kettle under 50');
  assert.strictEqual(T.join('京都のホテル', 'を探して'), '京都のホテルを探して');
  assert.strictEqual(T.join('', ' hi '), 'hi');
  assert.deepStrictEqual(['Done.', 'Really? "', '終わり。', 'and then', ''].map(T.endsSentence), [true, true, true, false, false]);
});

test("Whisper's answers to silence are dropped, and real words are kept", () => {
  const quiet = { seconds: 0.5, quiet: true };
  for (const text of ['', '.', '[BLANK_AUDIO]', '(music playing)', '♪♪', 'Thanks for watching!', 'Subtitles by the Amara.org community']) {
    assert.strictEqual(T.isSilenceAnswer(text, { seconds: 4, quiet: false }), true, text);
  }
  assert.strictEqual(T.isSilenceAnswer('Thank you.', quiet), true);
  assert.strictEqual(T.isSilenceAnswer('Bye.', quiet), true);
  assert.strictEqual(T.isSilenceAnswer('Bye.', { seconds: 0.5, quiet: false }), false, 'a goodbye that was said');
  assert.strictEqual(T.isSilenceAnswer('Thank you.', { seconds: 3, quiet: true }), false);
  assert.strictEqual(T.isSilenceAnswer('Thank you.'), false);
  assert.strictEqual(T.isSilenceAnswer('Open the kettle page', quiet), false);
});
