/**
 * Speech to words: one request to OpenRouter's or OpenAI's transcription
 * endpoint with the user's own key, or to FSB's server on the free trial
 * (utils/fsb-trial.js, loaded before this file); its reply, and what FSB makes
 * of the words.
 *
 * Neither endpoint streams. Words show while the user speaks because the
 * sentence so far is sent again every PARTIAL_EVERY_MS, and only the words two
 * transcripts in a row agree on are passed along (createAgreement).
 *
 * Whisper answers a clip with no speech in it with a few stock lines, or with a
 * word in a language it guessed. silenceReason() knows them, by the line, by how
 * sure Whisper was and by how much voice the clip held. isFiller() knows the
 * sentences that ask for nothing, such as "okay" and "thank you".
 *
 * Pure: no chrome.* calls, no storage, no logging. Used by
 * offscreen/voice-host.js; the key is handed in with each call. The key of the
 * free trial is its trial ID.
 *
 * One global: FsbVoiceTranscribe (also module.exports for tests).
 */
(function initVoiceTranscribe(root) {
  'use strict';

  const SAMPLE_RATE = 16000;
  // Chosen before anything was measured in a live browser.
  const PARTIAL_EVERY_MS = 700;
  const PARTIAL_TIMEOUT_MS = 8000;
  const FINAL_TIMEOUT_MS = 20000;
  const TEXT_MAX_CHARS = 20000;
  const WHISPER_PROVIDERS = Object.freeze(['groq', 'deepinfra', 'primeintellect']);   // the others follow if these fail

  const Trial = root.FsbTrial || (typeof require === 'function' ? require('./fsb-trial.js') : null);
  const TRIAL = 'fsb';

  const ENDPOINTS = Object.freeze({
    openrouter: 'https://openrouter.ai/api/v1/audio/transcriptions',
    openai: 'https://api.openai.com/v1/audio/transcriptions',
    fsb: Trial.URLS.speech
  });

  // Another engine is the answer to these; to the rest, another try. 'trial':
  // the free trial is over, held back for a while, or not offered.
  const REFUSALS = Object.freeze(['auth', 'billing', 'missing_model', 'trial']);
  const isRefusal = (reason) => REFUSALS.includes(reason);
  const TRIAL_ENDS = Object.freeze(['over', 'month', 'day', 'cooldown']);   // of FsbTrial.classOf

  // ---------------------------------------------------------------------------
  // The request and its reply
  // ---------------------------------------------------------------------------

  /** Mono samples from -1 to 1 as a 16-bit WAV file. */
  function wav(samples, rate) {
    const hertz = rate || SAMPLE_RATE;
    const bytes = new Uint8Array(44 + samples.length * 2);
    const view = new DataView(bytes.buffer);
    const tag = (at, text) => { for (let i = 0; i < text.length; i += 1) bytes[at + i] = text.charCodeAt(i); };
    tag(0, 'RIFF');
    view.setUint32(4, 36 + samples.length * 2, true);
    tag(8, 'WAVEfmt ');
    view.setUint32(16, 16, true);
    view.setUint16(20, 1, true);           // PCM
    view.setUint16(22, 1, true);           // one channel
    view.setUint32(24, hertz, true);
    view.setUint32(28, hertz * 2, true);
    view.setUint16(32, 2, true);
    view.setUint16(34, 16, true);
    tag(36, 'data');
    view.setUint32(40, samples.length * 2, true);
    for (let i = 0; i < samples.length; i += 1) {
      const value = Math.max(-1, Math.min(1, samples[i]));
      view.setInt16(44 + i * 2, value < 0 ? value * 0x8000 : value * 0x7fff, true);
    }
    return bytes;
  }

  // Whisper says how sure it is, and which language it heard, in its long reply.
  // OpenAI's newer models refuse to write one.
  const saysMore = (model) => /whisper/i.test(String(model || ''));

  function buildRequest({ service, model, key, samples, rate, brief }) {
    const format = saysMore(model) && !brief ? 'verbose_json' : 'json';
    if (service === TRIAL) {
      // FSB's server takes the bare recording. It names the model and asks OpenRouter itself.
      const { ID_HEADER, ID_SCHEME, AUDIO_TYPE, FORMAT_HEADER } = Trial.CONTRACT;
      const headers = { [ID_HEADER]: ID_SCHEME + ' ' + key, 'Content-Type': AUDIO_TYPE, [FORMAT_HEADER]: format };
      return { url: ENDPOINTS.fsb, init: { method: 'POST', headers, body: wav(samples, rate) } };
    }
    const body = new FormData();
    body.append('file', new Blob([wav(samples, rate)], { type: 'audio/wav' }), 'speech.wav');
    body.append('model', model);
    body.append('response_format', format);
    if (saysMore(model)) body.append('temperature', '0');
    if (service === 'openrouter') body.append('provider', JSON.stringify({ order: WHISPER_PROVIDERS, allow_fallbacks: true }));
    return { url: ENDPOINTS[service], init: { method: 'POST', headers: { Authorization: 'Bearer ' + key }, body } };
  }

  const no = (reason) => ({ ok: false, reason });

  function classify(status, message) {
    const text = String(message || '');
    const aboutModel = /model/i.test(text) && /not found|not exist|unknown|invalid|no endpoints|not a valid|not available|unsupported/i.test(text);
    if (status === 401) return 'auth';
    if (status === 402) return 'billing';
    if (status === 403) return aboutModel ? 'missing_model' : /\blimit\b|\bcredits?\b|\bquota\b/i.test(text) ? 'billing' : 'auth';
    if (status === 404) return 'missing_model';
    if (status === 400 && aboutModel) return 'missing_model';
    if (status === 408) return 'timeout';
    if (status === 429) return /insufficient_quota|exceeded your current quota/i.test(text) ? 'billing' : 'rate_limited';
    if (status >= 400 && status <= 499) return 'rejected';
    return 'unavailable';
  }

  const errorText = (error) => (error && typeof error === 'object' ? [error.message, error.code, error.type].filter((part) => typeof part === 'string').join(' ') : String(error || ''));

  // What a long reply adds. Which fields come depends on who runs the model:
  //   language   as it was named: "en" or "English";
  //   noSpeech, logprob   of the segment that is most surely speech: how likely it
  //                       is no speech, and how sure Whisper is of its words.
  function scores(body) {
    const out = {};
    if (typeof body.language === 'string' && /^\p{L}[\p{L} -]{0,30}$/u.test(body.language)) out.language = body.language.toLowerCase();
    const segments = Array.isArray(body.segments) ? body.segments.filter((one) => one && typeof one === 'object') : [];
    const all = (field) => segments.map((one) => one[field]);
    const known = (values) => values.length > 0 && values.every((value) => typeof value === 'number' && Number.isFinite(value));
    const round = (value) => Math.round(value * 1000) / 1000;
    if (known(all('no_speech_prob'))) out.noSpeech = round(Math.min(...all('no_speech_prob')));
    if (known(all('avg_logprob'))) out.logprob = round(Math.max(...all('avg_logprob')));
    return out;
  }

  // What the request used, where the reply says so: OpenRouter tells its price in
  // USD, and a model that is paid by the token its tokens.
  function used(body) {
    const usage = body.usage && typeof body.usage === 'object' ? body.usage : {};
    const number = (value) => (typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : 0);
    const out = { input: Math.round(number(usage.input_tokens)), output: Math.round(number(usage.output_tokens)), usd: number(usage.cost) };
    return out.input || out.output || out.usd ? { used: out } : {};
  }

  // What the free trial's server says no with, in its own reasons, or null.
  // Where the trial cannot be used now: { ok: false, reason: 'trial', trial,
  // resetsAt }, with the server's reason and when a pause or a full day ends.
  // A request it or its upstream would not take is 'rejected', whatever status
  // carried the news. Its other refusals are judged like anyone's.
  function trialSays(body) {
    if (!body || typeof body !== 'object' || body.ok !== false) return null;
    const reason = Trial.CONTRACT.GATEWAY_REASONS.includes(body.reason) ? body.reason : Trial.reasonIn(errorText(body.error));
    const kind = reason ? Trial.classOf(reason) : '';
    if (TRIAL_ENDS.includes(kind)) return { ok: false, reason: 'trial', trial: reason, resetsAt: typeof body.resetsAt === 'string' ? body.resetsAt : null };
    return kind === 'request' ? no('rejected') : null;
  }

  /**
   * { ok: true, text } with what else the reply says (scores, used), or { ok: false, reason }.
   * OpenRouter can report a failure as HTTP 200 with an error object.
   * @param {string} [service] - who answered; 'fsb' for the free trial's server
   */
  function readReply(status, text, key, service) {
    let body = null;
    try { body = JSON.parse(text); } catch (_error) { /* judged by its status */ }
    const error = body && typeof body === 'object' ? body.error : null;
    const told = service === TRIAL ? trialSays(body) : null;
    if (told) return told;
    if (status !== 200) return no(classify(status, error ? errorText(error) : text));
    if (error) return no(Number.isInteger(error.code) ? classify(error.code, errorText(error)) : 'unavailable');
    if (!body || typeof body.text !== 'string' || body.text.length > TEXT_MAX_CHARS) return no('invalid');
    if (key && body.text.includes(key)) return no('invalid');
    return Object.assign({ ok: true, text: body.text.trim() }, scores(body), used(body));
  }

  /**
   * One request with its own deadline. Never rejects.
   * @param {Object} options - { service, model, key, samples, rate, timeoutMs, signal, fetchImpl }
   */
  async function transcribe(options) {
    const { signal } = options;
    if (signal && signal.aborted) return no('aborted');
    const doFetch = typeof options.fetchImpl === 'function' ? options.fetchImpl : root.fetch;
    const controller = new AbortController();
    let late = false;
    const timer = setTimeout(() => { late = true; controller.abort(); }, options.timeoutMs || FINAL_TIMEOUT_MS);
    const onAbort = () => controller.abort();
    if (signal) signal.addEventListener('abort', onAbort);
    const ask = async (brief) => {
      const { url, init } = buildRequest(Object.assign({}, options, { brief }));
      const response = await doFetch(url, Object.assign(init, { credentials: 'omit', cache: 'no-store', redirect: 'error', signal: controller.signal }));
      return readReply(response.status, await response.text(), options.key, options.service);
    };
    try {
      const reply = await ask(false);
      // Whoever runs the model today may not write long replies. The words matter more.
      const refused = reply.reason === 'rejected' || reply.reason === 'missing_model';
      return refused && saysMore(options.model) ? await ask(true) : reply;
    } catch (_error) {
      if (signal && signal.aborted) return no('aborted');
      return no(late ? 'timeout' : 'network');
    } finally {
      clearTimeout(timer);
      if (signal) signal.removeEventListener('abort', onAbort);
    }
  }

  // ---------------------------------------------------------------------------
  // Words
  // ---------------------------------------------------------------------------

  let segmenter;
  function segments(text) {
    if (segmenter === undefined) {
      segmenter = typeof Intl === 'object' && typeof Intl.Segmenter === 'function' ? new Intl.Segmenter(undefined, { granularity: 'word' }) : null;
    }
    if (segmenter) return Array.from(segmenter.segment(text)).filter((one) => one.isWordLike).map((one) => ({ word: one.segment, end: one.index + one.segment.length }));
    return Array.from(text.matchAll(/[\p{L}\p{N}\p{M}'’]+/gu)).map((match) => ({ word: match[0], end: match.index + match[0].length }));
  }

  /** The words of a text, also in the languages that write no spaces: { word, end }, with end as the place in the text. */
  function words(text) {
    return segments(String(text || '')).map(({ word, end }) => ({ word: word.toLocaleLowerCase().replace(/’/g, "'"), end }));
  }

  const NO_SPACES = /[\u3040-\u30ff\u3400-\u9fff\uf900-\ufaff\u0e00-\u0e7f]$/;
  /** Two pieces of speech as one text. */
  function join(before, after) {
    const head = String(before || '').trimEnd();
    const tail = String(after || '').trim();
    if (!head || !tail) return head || tail;
    return head + (NO_SPACES.test(head) || /[。！？、]$/.test(head) ? '' : ' ') + tail;
  }

  const endsSentence = (text) => /[.!?。！？…؟][\s"'”’»)\]]*$/.test(String(text || ''));

  /**
   * The words of a sentence that is still being spoken. A word counts once two
   * transcripts in a row have it in the same place, and is never taken back:
   * the transcript of the finished sentence corrects what was wrong.
   */
  function createAgreement() {
    let before = [];
    let agreed = 0;
    let text = '';
    return {
      /** Returns { text, count, grew } after one more transcript of the same sentence. */
      add(transcript) {
        const raw = String(transcript || '');
        const now = words(raw);
        let same = 0;
        while (same < now.length && same < before.length && now[same].word === before[same].word) same += 1;
        before = now;
        const grew = same > agreed;
        if (grew) {
          text += raw.slice(agreed ? now[agreed - 1].end : 0, now[same - 1].end);
          agreed = same;
        }
        return { text: text.trim(), count: agreed, grew };
      }
    };
  }

  // ---------------------------------------------------------------------------
  // Whisper's answers to silence, and sentences that ask for nothing
  // ---------------------------------------------------------------------------

  // Lines from video subtitles nobody says to a browser.
  const NEVER_SAID = [
    'thanks for watching', 'thank you for watching', 'thank you so much for watching', 'please subscribe', 'like and subscribe',
    'please like and subscribe', 'subtitles by the amara org community', 'untertitel der amara org community', 'untertitelung des zdf für funk',
    'sous titres réalisés par la communauté d\'amara org', 'subtítulos realizados por la comunidad de amara org', 'legendas pela comunidade amara org',
    'sottotitoli creati dalla comunità amara org', 'продолжение следует', 'субтитры сделал dimatorzok', 'редактор субтитров а семкин корректор а егорова',
    'ご視聴ありがとうございました', '시청해주셔서 감사합니다', '谢谢观看', '謝謝觀看'
  ];
  // Thanks, agreement and sounds of thought, in the languages of FSB. "No",
  // "stop" and "goodbye" are not among them: those can be meant for a task.
  const FILLERS = [
    // English
    'okay', 'ok', 'alright', 'all right', 'right', 'yes', 'yeah', 'yep', 'yup', 'sure', 'i see', 'got it', 'good', 'great', 'nice', 'cool', 'perfect', 'awesome', 'wow',
    'oh', 'ah', 'uh', 'um', 'uhm', 'hm', 'hmm', 'mm', 'mhm', 'mm hmm', 'uh huh', 'huh', 'so', 'well', 'i', 'you', 'the', 'and',
    'thanks', 'thank you', 'thank you very much', 'thank you so much', 'thanks a lot', 'thank you for that', 'thanks for that', 'thank you for your help', 'thanks for your help',
    'very well', 'very good', 'very nice', 'excellent', 'sounds good', 'looks good', 'that\'s good', 'that\'s great', 'that\'s nice', 'that\'s perfect', 'that\'s fine', 'no problem',
    // Spanish, Portuguese, French
    'vale', 'sí', 'bueno', 'bien', 'muy bien', 'claro', 'gracias', 'muchas gracias', 'perfecto', 'excelente', 'eh',
    'sim', 'tá', 'tá bom', 'tudo bem', 'certo', 'beleza', 'obrigado', 'obrigada', 'muito obrigado', 'muito obrigada', 'perfeito', 'é',
    'oui', 'ouais', 'd\'accord', 'très bien', 'bon', 'merci', 'merci beaucoup', 'parfait', 'euh',
    // German
    'ja', 'genau', 'gut', 'sehr gut', 'alles klar', 'klar', 'danke', 'danke schön', 'dankeschön', 'vielen dank', 'perfekt', 'ähm', 'äh', 'aha',
    // Norwegian
    'jada', 'javel', 'ja vel', 'greit', 'helt greit', 'den er grei', 'fint', 'flott', 'veldig bra', 'kjempebra', 'supert', 'topp', 'skjønner', 'jeg skjønner', 'takk', 'takk for det', 'takk for hjelpen', 'tusen takk', 'mange takk', 'takk skal du ha', 'tusen takk for hjelpen',
    // Russian
    'да', 'хорошо', 'ладно', 'ага', 'угу', 'ну', 'понятно', 'ясно', 'спасибо', 'большое спасибо', 'спасибо большое', 'отлично',
    // Indonesian, Vietnamese
    'ya', 'iya', 'oke', 'baik', 'baiklah', 'terima kasih', 'makasih',
    'vâng', 'dạ', 'ừ', 'được rồi', 'cảm ơn', 'cám ơn', 'cảm ơn bạn',
    // Arabic, Hebrew
    'نعم', 'أجل', 'حسنا', 'طيب', 'تمام', 'شكرا', 'شكرا لك', 'شكرا جزيلا',
    'כן', 'טוב', 'בסדר', 'אוקיי', 'אוקי', 'תודה', 'תודה רבה',
    // Japanese, Korean, Chinese
    'はい', 'うん', 'ええ', 'そう', 'そうですね', 'なるほど', 'オッケー', 'ありがとう', 'ありがとうございます', 'ありがとうございました', 'どうも', 'えっと', 'あの',
    '네', '예', '응', '음', '어', '그래', '그래요', '좋아요', '알겠습니다', '고마워요', '고맙습니다', '감사합니다',
    '好', '好的', '嗯', '是', '是的', '对', '對', '行', '可以', '谢谢', '謝謝', '谢谢你', '謝謝你', '谢谢大家', '謝謝大家'
  ];
  // Things people do say, and Whisper hears in a breath.
  const STOCK = [
    'bye', 'bye bye', 'i\'m going to go', 'i\'ll be right back', 'we\'ll be right back', 'see you', 'see you next time', 'see you later', 'i\'m sorry'
  ];

  // Lower case, without punctuation and without the vowel marks some write in Arabic and Hebrew.
  const plain = (text) => String(text || '').normalize('NFC').replace(/\p{Mn}/gu, '').toLocaleLowerCase().replace(/[\p{P}\p{S}\s]+/gu, (run) => (/['’]/.test(run) && run.length === 1 ? "'" : ' ')).trim();
  const NEVER = new Set(NEVER_SAID.map(plain));
  const FILL = new Set(FILLERS.map(plain));
  const LINES = new Set([...NEVER, ...FILL, ...STOCK.map(plain)]);
  const FILL_WORDS = Math.max(...Array.from(FILL, (line) => line.split(' ').length));

  /** True for a sentence made of nothing but fillers, thanks and agreement: "Okay, thank you." */
  function isFiller(text) {
    let rest = plain(text).split(' ');
    if (!rest[0]) return false;
    while (rest.length) {
      let take = Math.min(FILL_WORDS, rest.length);
      while (take && !FILL.has(rest.slice(0, take).join(' '))) take -= 1;
      if (!take) return false;
      rest = rest.slice(take);
    }
    return true;
  }

  /** True while the words so far may still turn out to be one of Whisper's lines: "I'm going to". */
  function mayBeSilence(text) {
    const bare = plain(text);
    return isFiller(bare) || Array.from(LINES).some((line) => (line + ' ').startsWith(bare + ' '));
  }

  const SHORT_CLIP_SECONDS = 1.5;
  // The defaults of Whisper's own code.
  const NO_SPEECH = 0.6;
  const NO_WORDS = -1;
  const MAYBE_NO_SPEECH = 0.3;

  // "en-US", "en" and "English" are one language. Some have two codes, or a name of Whisper's own.
  const SAME = { iw: 'he', in: 'id', jw: 'jv', nb: 'no', nn: 'no', nynorsk: 'no', fil: 'tl', tagalog: 'tl', yue: 'zh', cantonese: 'zh', myanmar: 'my' };
  let names;
  function sameLanguage(one, other) {
    if (names === undefined) {
      try { names = new Intl.DisplayNames(['en'], { type: 'language', fallback: 'none' }); } catch (_error) { names = null; }
    }
    const all = (language) => {
      const code = String(language).toLowerCase().split(/[-_]/)[0];
      const base = SAME[code] || code;
      let name = '';
      try { name = (names && names.of(base)) || ''; } catch (_error) { /* it is a name already */ }
      return [base, name.toLowerCase()].filter(Boolean);
    };
    const mine = all(other);
    return all(one).some((form) => mine.includes(form));
  }

  /**
   * Why a transcript holds nothing the user said, or '' when it does:
   *   'empty'      no words, or a note about a sound;
   *   'subtitle'   a line from subtitles;
   *   'no_speech'  Whisper rates it as no speech itself;
   *   'stock', 'language'   a short clip that hardly held a voice, and one of
   *                Whisper's usual lines, or a language nobody speaks here.
   * @param {string} text
   * @param {Object} [clip] - { seconds, quiet, noSpeech, logprob, language, languages }: how much voice
   *   the microphone heard, and whether it was barely above the room; what Whisper said of it; and
   *   the languages of the user. A rule whose numbers are missing does not apply.
   */
  function silenceReason(text, clip) {
    // "[BLANK_AUDIO]", "(music)" and notes stand for sounds, not words.
    const bare = plain(String(text || '').replace(/\[[^\]]*\]|\([^)]*\)|\*[^*]*\*|[♪♫]/g, ' '));
    if (!bare) return 'empty';
    if (NEVER.has(bare)) return 'subtitle';
    if (!clip) return '';
    if (clip.noSpeech > NO_SPEECH && clip.logprob < NO_WORDS) return 'no_speech';
    const weak = clip.quiet === true || clip.noSpeech > MAYBE_NO_SPEECH;
    if (!weak || !(clip.seconds < SHORT_CLIP_SECONDS)) return '';
    if (LINES.has(bare) || isFiller(bare)) return 'stock';
    const spoken = clip.languages || [];
    return clip.language && spoken.length && !spoken.some((one) => sameLanguage(clip.language, one)) ? 'language' : '';
  }

  const api = Object.freeze({
    SAMPLE_RATE, PARTIAL_EVERY_MS, PARTIAL_TIMEOUT_MS, FINAL_TIMEOUT_MS, ENDPOINTS, WHISPER_PROVIDERS, REFUSALS, isRefusal,
    wav, buildRequest, classify, readReply, transcribe, words, join, endsSentence, createAgreement,
    SHORT_CLIP_SECONDS, silenceReason, isFiller, mayBeSilence
  });

  root.FsbVoiceTranscribe = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
