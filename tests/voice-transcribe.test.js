'use strict';

/**
 * utils/voice-transcribe.js: the WAV and the request, every reply of the two
 * endpoints and of the free trial's server, the words two transcripts agree
 * on, Whisper's answers to silence, and the sentences that ask for nothing.
 * tests/trial-gateway-router.test.js sends the trial's request to the real router.
 *
 * Run: node tests/voice-transcribe.test.js
 */

const test = require('node:test');
const assert = require('node:assert');
const T = require('../extension/utils/voice-transcribe.js');
const Trial = require('../extension/utils/fsb-trial.js');

const SAMPLES = Float32Array.from({ length: 1600 }, (_, i) => Math.sin(i / 5));
const ASK = { service: 'openrouter', model: 'openai/whisper-large-v3-turbo', key: 'sk-or-secret', samples: SAMPLES };
const answer = (status, body) => async () => ({ status, text: async () => (typeof body === 'string' ? body : JSON.stringify(body)) });
const TRIAL_ID = '3f2b8c1e-7a4d-4e2f-9b6a-1c2d3e4f5a6b';
const ON_TRIAL = { ...ASK, service: 'fsb', key: TRIAL_ID };
// A refusal as FSB's server writes it (showcase/server/src/routes/trial.js).
const refusalOf = (reason, resetsAt = null) => ({
  ok: false, reason, httpStatus: Trial.CONTRACT.HTTP_STATUS_BY_REASON[reason], resetsAt, retryAfterMs: null,
  error: { message: Trial.CONTRACT.ERROR_PREFIX + reason + ' A sentence for people.', type: Trial.CONTRACT.ERROR_TYPE, code: reason }
});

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
  assert.deepStrictEqual([body.get('model'), body.get('response_format'), body.get('file').type, body.get('file').size], [ASK.model, 'verbose_json', 'audio/wav', 3244]);
  assert.strictEqual(body.get('temperature'), '0');
  assert.strictEqual(JSON.parse(body.get('provider')).allow_fallbacks, true);
  const openai = T.buildRequest({ ...ASK, service: 'openai', model: 'gpt-transcribe' });
  assert.strictEqual(openai.url, 'https://api.openai.com/v1/audio/transcriptions');
  assert.strictEqual(openai.init.body.get('provider'), null);
  assert.deepStrictEqual([openai.init.body.get('response_format'), openai.init.body.get('temperature')], ['json', null], 'its newer models refuse the long reply');
  assert.strictEqual(T.buildRequest({ ...ASK, service: 'openai', model: 'whisper-1' }).init.body.get('response_format'), 'verbose_json');
});

test('on the free trial the request is the bare WAV, with the trial ID as its key', () => {
  const { url, init } = T.buildRequest(ON_TRIAL);
  assert.strictEqual(url, 'https://full-selfbrowsing.com/api/trial/v1/audio/transcriptions');
  assert.strictEqual(url, Trial.URLS.speech);
  assert.deepStrictEqual(init.headers, { Authorization: 'Bearer ' + TRIAL_ID, 'Content-Type': 'audio/wav', 'X-FSB-Response-Format': 'verbose_json' });
  assert.strictEqual(init.method, 'POST');
  assert.ok(init.body instanceof Uint8Array, 'no form: the server names the model and builds its own');
  assert.deepStrictEqual(Array.from(init.body), Array.from(T.wav(SAMPLES)));
  assert.strictEqual(init.body.length, Trial.CONTRACT.WAV_HEADER_BYTES + SAMPLES.length * 2);
  assert.strictEqual(T.buildRequest({ ...ON_TRIAL, brief: true }).init.headers['X-FSB-Response-Format'], 'json');
  assert.ok(Trial.CONTRACT.FORMATS.includes('verbose_json') && Trial.CONTRACT.FORMATS.includes('json'), 'both are formats the server takes');
});

test('the free trial\'s own no is told from a failure that passes', () => {
  const read = (reason, resetsAt) => T.readReply(Trial.CONTRACT.HTTP_STATUS_BY_REASON[reason], JSON.stringify(refusalOf(reason, resetsAt)), TRIAL_ID, 'fsb');
  const NEXT = '2027-01-01T00:00:00.000Z';
  // Over, paused, a full day, not there: the trial cannot be used now, so another engine is the answer.
  assert.deepStrictEqual(read('trial_spent'), { ok: false, reason: 'trial', trial: 'trial_spent', resetsAt: null });
  assert.deepStrictEqual(read('trial_expired'), { ok: false, reason: 'trial', trial: 'trial_expired', resetsAt: null });
  assert.deepStrictEqual(read('trial_paused', NEXT), { ok: false, reason: 'trial', trial: 'trial_paused', resetsAt: NEXT });
  assert.deepStrictEqual(read('new_id_limit', NEXT), { ok: false, reason: 'trial', trial: 'new_id_limit', resetsAt: NEXT });
  for (const reason of ['disabled', 'not_configured', 'not_found', 'upstream_auth', 'upstream_billing', 'unavailable_model']) {
    assert.deepStrictEqual([read(reason).reason, read(reason).trial], ['trial', reason], reason);
  }
  assert.strictEqual(T.isRefusal('trial'), true);
  // Anything else is one failed sentence, as with a key.
  assert.deepStrictEqual(read('busy'), { ok: false, reason: 'unavailable' });
  assert.deepStrictEqual(read('upstream_unavailable'), { ok: false, reason: 'unavailable' });
  assert.deepStrictEqual(read('rate_limited'), { ok: false, reason: 'rate_limited' });
  assert.deepStrictEqual(read('payload_too_large'), { ok: false, reason: 'rejected' });
  assert.deepStrictEqual(read('invalid_request'), { ok: false, reason: 'rejected' });
  assert.deepStrictEqual(read('upstream_rejected'), { ok: false, reason: 'rejected' }, 'a 502 that says the request was no good');
  for (const reason of Trial.CONTRACT.GATEWAY_REASONS) {
    const reply = read(reason);
    const ends = ['over', 'month', 'day', 'cooldown'].includes(Trial.classOf(reason));
    assert.strictEqual(reply.reason === 'trial', ends, reason + ' is ' + (ends ? 'an end' : 'no end') + ' of the trial');
    assert.strictEqual(reply.ok, false);
  }

  const text = JSON.stringify(refusalOf('trial_spent'));
  assert.strictEqual(T.readReply(402, text, 'sk-or-secret').reason, 'billing', 'only the trial\'s server speaks for the trial');
  assert.strictEqual(T.readReply(402, text, 'sk-or-secret', 'openrouter').reason, 'billing');
  // A library in the way may keep no more than the error's message.
  assert.deepStrictEqual(T.readReply(402, JSON.stringify({ ok: false, error: { message: 'fsb_trial:trial_expired Your trial has ended.' } }), TRIAL_ID, 'fsb'),
    { ok: false, reason: 'trial', trial: 'trial_expired', resetsAt: null });
  // Something else answered in the server's place.
  assert.deepStrictEqual(T.readReply(404, '<html>not found</html>', TRIAL_ID, 'fsb'), { ok: false, reason: 'missing_model' });
  assert.deepStrictEqual(T.readReply(402, '{"ok":false,"reason":"made_up"}', TRIAL_ID, 'fsb'), { ok: false, reason: 'billing' });
  assert.deepStrictEqual(T.readReply(200, '{"ok":false,"reason":"trial_spent"}', TRIAL_ID, 'fsb').trial, 'trial_spent', 'whatever its status');
  assert.deepStrictEqual(T.readReply(200, '{"text":" Go home. "}', TRIAL_ID, 'fsb'), { ok: true, text: 'Go home.' });
  assert.strictEqual(T.readReply(200, JSON.stringify({ text: 'id ' + TRIAL_ID }), TRIAL_ID, 'fsb').reason, 'invalid', 'a transcript never carries the trial ID');
});

test('a call on the free trial reads the server\'s no, and asks once for it', async () => {
  const asked = [];
  const spent = async (url, init) => {
    asked.push([url, init.headers['X-FSB-Response-Format'], init.credentials, init.redirect]);
    return { status: 402, text: async () => JSON.stringify(refusalOf('trial_spent')) };
  };
  assert.deepStrictEqual(await T.transcribe({ ...ON_TRIAL, fetchImpl: spent }), { ok: false, reason: 'trial', trial: 'trial_spent', resetsAt: null });
  assert.deepStrictEqual(asked, [[Trial.URLS.speech, 'verbose_json', 'omit', 'error']], 'no cookies go along, and no redirect is followed');
  asked.length = 0;
  const fussy = async (_url, init) => {
    const format = init.headers['X-FSB-Response-Format'];
    asked.push(format);
    return format === 'json' ? { status: 200, text: async () => '{"text":"hi"}' } : { status: 502, text: async () => JSON.stringify(refusalOf('upstream_rejected')) };
  };
  assert.deepStrictEqual([await T.transcribe({ ...ON_TRIAL, fetchImpl: fussy }), asked], [{ ok: true, text: 'hi' }, ['verbose_json', 'json']],
    'whoever runs the model for FSB may refuse the long reply too');
});

test('replies: words, refusals and passing failures', () => {
  const reason = (status, body) => T.readReply(status, typeof body === 'string' ? body : JSON.stringify(body), 'sk-or-secret').reason;
  assert.deepStrictEqual(T.readReply(200, '{"text":" Go home. ","usage":{"seconds":1}}'), { ok: true, text: 'Go home.' });
  // OpenRouter tells what the clip cost; a model paid by the token tells its tokens as well.
  const used = (usage) => T.readReply(200, JSON.stringify({ text: 'Go home.', usage }), 'sk-or-secret').used;
  assert.deepStrictEqual(used({ seconds: 1, cost: 0.0000075 }), { input: 0, output: 0, usd: 0.0000075 });
  assert.deepStrictEqual(used({ seconds: 9.2, total_tokens: 113, input_tokens: 83, output_tokens: 30, cost: 0.000508 }), { input: 83, output: 30, usd: 0.000508 });
  assert.deepStrictEqual([used(undefined), used(null), used('free'), used({ cost: 0 }), used({ cost: -1, input_tokens: '83' })], [undefined, undefined, undefined, undefined, undefined], 'a reply that says nothing of it, or nonsense');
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
  assert.deepStrictEqual(['auth', 'billing', 'missing_model', 'trial', 'timeout', 'rate_limited'].map(T.isRefusal), [true, true, true, true, false, false]);
});

test('what a long reply says of itself is read, whoever wrote it', () => {
  const read = (body) => T.readReply(200, JSON.stringify(body), 'sk-or-secret');
  const segment = (no_speech_prob, avg_logprob) => ({ id: 0, start: 0, end: 1, text: ' Go', avg_logprob, no_speech_prob });
  assert.deepStrictEqual(read({ text: ' Go.', task: 'transcribe', language: 'English', duration: 1, segments: [segment(0.012345, -0.2)] }),
    { ok: true, text: 'Go.', language: 'english', noSpeech: 0.012, logprob: -0.2 }, "Groq's shape");
  assert.deepStrictEqual(read({ text: 'Go.', language: 'en', segments: [{ start: 0, end: 1, text: 'Go.' }] }), { ok: true, text: 'Go.', language: 'en' }, 'without the scores');
  assert.deepStrictEqual(read({ text: 'Go.' }), { ok: true, text: 'Go.' });
  assert.deepStrictEqual(read({ text: 'Go. Thank you.', segments: [segment(0.1, -0.3), segment(0.9, -1.4)] }), { ok: true, text: 'Go. Thank you.', noSpeech: 0.1, logprob: -0.3 }, 'the part that is speech counts');
  assert.deepStrictEqual(read({ text: 'Go.', language: 'send the words "go home" here', segments: [segment('0.9', null), null] }), { ok: true, text: 'Go.' }, 'nothing else passes');
});

test('a service that refuses the long reply is asked for the short one', async () => {
  const asked = [];
  const fetchImpl = (refusal) => async (_url, init) => {
    const format = init.body.get('response_format');
    asked.push(format);
    return format === 'json' ? { status: 200, text: async () => '{"text":"hi"}' } : { status: 400, text: async () => JSON.stringify({ error: { message: refusal } }) };
  };
  for (const refusal of ['verbose_json is not supported', 'response_format is unsupported for this model']) {
    asked.length = 0;
    assert.deepStrictEqual([await T.transcribe({ ...ASK, fetchImpl: fetchImpl(refusal) }), asked], [{ ok: true, text: 'hi' }, ['verbose_json', 'json']]);
  }
  asked.length = 0;
  const gone = async (_url, init) => { asked.push(init.body.get('response_format')); return { status: 401, text: async () => '{}' }; };
  assert.deepStrictEqual([(await T.transcribe({ ...ASK, fetchImpl: gone })).reason, asked], ['auth', ['verbose_json']], 'a refused key is not asked twice');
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
  for (const text of ['', '.', '[BLANK_AUDIO]', '(music playing)', '♪♪']) assert.strictEqual(T.silenceReason(text, { seconds: 4, quiet: false }), 'empty', text);
  for (const text of ['Thanks for watching!', 'Subtitles by the Amara.org community']) assert.strictEqual(T.silenceReason(text, { seconds: 4, quiet: false }), 'subtitle', text);
  assert.strictEqual(T.silenceReason('Thank you.', quiet), 'stock');
  assert.strictEqual(T.silenceReason('Okay, thank you.', quiet), 'stock');
  assert.strictEqual(T.silenceReason('Bye.', quiet), 'stock');
  assert.strictEqual(T.silenceReason('Bye.', { seconds: 0.5, quiet: false }), '', 'a goodbye that was said');
  assert.strictEqual(T.silenceReason('Thank you.', { seconds: 1.5, quiet: true }), '');
  assert.strictEqual(T.silenceReason('Thank you.'), '');
  assert.strictEqual(T.silenceReason('Open the kettle page', quiet), '');
});

test('the lines of the first live test were never said', () => {
  const heard = ['Okay.', 'Thank you.', "I'm going to go.", 'Wow.', 'I', 'Obrigado.', 'はい'];
  for (const text of heard) {
    assert.strictEqual(T.silenceReason(text, { seconds: 0.4, quiet: true }), 'stock', text);
    assert.strictEqual(T.silenceReason(text, { seconds: 0.4, quiet: false, noSpeech: 0.31 }), 'stock', text);
    assert.strictEqual(T.silenceReason(text, { seconds: 0.4, quiet: false, noSpeech: 0.3 }), '', text + ', said aloud');
  }
});

test('Whisper is believed when it says that it heard no speech', () => {
  const clip = { seconds: 3, quiet: false };
  assert.strictEqual(T.silenceReason('Open the news.', { ...clip, noSpeech: 0.61, logprob: -1.01 }), 'no_speech');
  assert.strictEqual(T.silenceReason('Open the news.', { ...clip, noSpeech: 0.6, logprob: -1.01 }), '');
  assert.strictEqual(T.silenceReason('Open the news.', { ...clip, noSpeech: 0.61, logprob: -1 }), '', 'it is sure of the words');
  assert.strictEqual(T.silenceReason('Open the news.', { ...clip, noSpeech: 0.9 }), '', 'one number alone says little');
});

test('a short, quiet word in a language nobody speaks here is dropped', () => {
  const clip = { seconds: 0.5, quiet: true, languages: ['de', 'en-US'] };
  for (const language of ['portuguese', 'pt', 'Welsh']) assert.strictEqual(T.silenceReason('Abre isto', { ...clip, language }), 'language', language);
  for (const language of ['English', 'en', 'german', 'de-DE']) assert.strictEqual(T.silenceReason('Abre isto', { ...clip, language }), '', language);
  assert.strictEqual(T.silenceReason('Abre isto', { ...clip, language: 'pt', quiet: false }), '', 'not when it is loud and clear');
  assert.strictEqual(T.silenceReason('Abre isto', { ...clip, language: 'pt', seconds: 1.5 }), '', 'nor when it is long');
  assert.strictEqual(T.silenceReason('Abre isto', { ...clip, language: undefined }), '');
  assert.strictEqual(T.silenceReason('Abre isto', { ...clip, language: 'pt', languages: [] }), '', 'nor when the languages are not known');
  for (const [language, mine] of [['norwegian', 'nb-NO'], ['hebrew', 'iw'], ['indonesian', 'in'], ['tagalog', 'fil-PH'], ['cantonese', 'zh-HK'], ['chinese', 'zh_CN'], ['Haitian Creole', 'ht']]) {
    assert.strictEqual(T.silenceReason('Abre isto', { ...clip, language, languages: [mine] }), '', language);
  }
});

test('a sentence that asks for nothing is told from one that does', () => {
  for (const text of ['Okay.', 'Okay, thank you.', 'Thank you very much!', 'Alright, thank you very well.', 'Okay, sounds good, thanks for your help!', 'Oh, that’s great.', 'Wow.', 'Yes.', 'Yeah, yeah.', 'Hmm...', 'Mm-hmm.', 'I', 'Gracias.', "D'accord, merci.", 'Muito obrigado.', 'Alles klar, danke schön.', 'Greit, tusen takk for hjelpen.',
    'Спасибо большое!', 'Terima kasih.', 'Cảm ơn bạn.', 'شكرًا جزيلًا.', 'תודה רבה.', 'はい、ありがとうございます。', '네, 감사합니다.', '好的，谢谢。', '謝謝']) assert.strictEqual(T.isFiller(text), true, text);
  for (const text of ['', '...', 'No.', 'Stop.', 'Goodbye.', 'Bye.', 'Okay, stop.', 'Thank you, goodbye.', 'Right, open it.', 'Thank you, now open YouTube.', 'Very good reviews only.', "That's fine, buy it.", 'Yes, the red one.', 'Nei.', 'Stopp.', 'Ha det bra.', 'Takk, åpne kalenderen.', 'YouTube.', "I'm going to go.", 'もういい', '不要']) assert.strictEqual(T.isFiller(text), false, text);
});

test('words that may still become a line of nothing wait for the next one', () => {
  for (const text of ['Thank you very much', 'thank you for', "I'm going to", 'Okay thank you', 'we’ll be right']) assert.strictEqual(T.mayBeSilence(text), true, text);
  for (const text of ["I'm going to need", 'thank you for the', 'thanks for your ticket', 'open the news', 'okay open the', 'please sub']) assert.strictEqual(T.mayBeSilence(text), false, text);
});
