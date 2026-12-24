/**
 * Speech to words with the user's own key: one request to OpenRouter's or
 * OpenAI's transcription endpoint, its reply, and what FSB makes of the words.
 *
 * Neither endpoint streams. Words show while the user speaks because the
 * sentence so far is sent again every PARTIAL_EVERY_MS, and only the words two
 * transcripts in a row agree on are passed along (createAgreement).
 *
 * Whisper answers silence with a few stock lines. isSilenceAnswer() knows them.
 *
 * Pure: no chrome.* calls, no storage, no logging. Used by
 * offscreen/voice-host.js; the key is handed in with each call.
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

  const ENDPOINTS = Object.freeze({
    openrouter: 'https://openrouter.ai/api/v1/audio/transcriptions',
    openai: 'https://api.openai.com/v1/audio/transcriptions'
  });

  // Another engine is the answer to these; to the rest, another try.
  const REFUSALS = Object.freeze(['auth', 'billing', 'missing_model']);
  const isRefusal = (reason) => REFUSALS.includes(reason);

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

  function buildRequest({ service, model, key, samples, rate }) {
    const body = new FormData();
    body.append('file', new Blob([wav(samples, rate)], { type: 'audio/wav' }), 'speech.wav');
    body.append('model', model);
    body.append('response_format', 'json');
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

  /** { ok: true, text } or { ok: false, reason }. OpenRouter can report a failure as HTTP 200 with an error object. */
  function readReply(status, text, key) {
    let body = null;
    try { body = JSON.parse(text); } catch (_error) { /* judged by its status */ }
    const error = body && typeof body === 'object' ? body.error : null;
    if (status !== 200) return no(classify(status, error ? errorText(error) : text));
    if (error) return no(Number.isInteger(error.code) ? classify(error.code, errorText(error)) : 'unavailable');
    if (!body || typeof body.text !== 'string' || body.text.length > TEXT_MAX_CHARS) return no('invalid');
    if (key && body.text.includes(key)) return no('invalid');
    return { ok: true, text: body.text.trim() };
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
    try {
      const { url, init } = buildRequest(options);
      const response = await doFetch(url, Object.assign(init, { credentials: 'omit', cache: 'no-store', redirect: 'error', signal: controller.signal }));
      return readReply(response.status, await response.text(), options.key);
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
  // Whisper's answers to silence
  // ---------------------------------------------------------------------------

  // Lines from video subtitles nobody says to a browser.
  const NEVER_SAID = [
    'thanks for watching', 'thank you for watching', 'thank you so much for watching', 'please subscribe', 'like and subscribe',
    'please like and subscribe', 'subtitles by the amara org community', 'untertitel der amara org community', 'untertitelung des zdf für funk',
    'sous titres réalisés par la communauté d\'amara org', 'subtítulos realizados por la comunidad de amara org', 'legendas pela comunidade amara org',
    'sottotitoli creati dalla comunità amara org', 'продолжение следует', 'субтитры сделал dimatorzok', 'редактор субтитров а семкин корректор а егорова',
    'ご視聴ありがとうございました', '시청해주셔서 감사합니다', '谢谢观看', '謝謝觀看'
  ];
  // Things people do say, so they count as silence only on a short quiet clip.
  const WHEN_QUIET = [
    'thank you', 'thank you very much', 'thanks', 'you', 'bye', 'bye bye', 'okay', 'ok', 'so', 'oh', 'hmm', 'mm', 'uh', 'the', 'yeah',
    'gracias', 'merci', 'danke', 'vielen dank', 'obrigado', 'спасибо', 'ありがとうございました', '감사합니다', '谢谢', '謝謝', 'شكرا', 'תודה', 'terima kasih', 'cảm ơn'
  ];
  const plain = (text) => String(text || '').toLocaleLowerCase().replace(/[\p{P}\p{S}\s]+/gu, (run) => (/['’]/.test(run) && run.length === 1 ? "'" : ' ')).trim();
  const NEVER = new Set(NEVER_SAID.map(plain));
  const QUIET = new Set(WHEN_QUIET.map(plain));
  const SHORT_CLIP_SECONDS = 1.5;

  /**
   * True when a transcript holds nothing the user said.
   * @param {string} text
   * @param {Object} [clip] - { seconds, quiet }: how much speech the detector heard, and whether it was barely above the room
   */
  function isSilenceAnswer(text, clip) {
    // "[BLANK_AUDIO]", "(music)" and notes stand for sounds, not words.
    const bare = plain(String(text || '').replace(/\[[^\]]*\]|\([^)]*\)|\*[^*]*\*|[♪♫]/g, ' '));
    if (!bare || NEVER.has(bare)) return true;
    return !!clip && clip.quiet === true && clip.seconds < SHORT_CLIP_SECONDS && QUIET.has(bare);
  }

  const api = Object.freeze({
    SAMPLE_RATE, PARTIAL_EVERY_MS, PARTIAL_TIMEOUT_MS, FINAL_TIMEOUT_MS, ENDPOINTS, WHISPER_PROVIDERS, REFUSALS, isRefusal,
    wav, buildRequest, classify, readReply, transcribe, words, join, endsSentence, createAgreement, isSilenceAnswer
  });

  root.FsbVoiceTranscribe = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
