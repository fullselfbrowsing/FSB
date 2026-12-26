'use strict';

/**
 * One streamed round with the model, through OpenRouter's chat completions endpoint.
 *
 * streamRound never rejects. It resolves to
 *   { ok: true, text, toolCalls, usage, upstreamStatus } or
 *   { ok: false, reason, text, usage, upstreamStatus, billed },
 * where reason is one of the contract's. onText receives the raw text so far.
 *
 * - One POST, no retry of its own: OpenRouter moves on to the next provider or to the
 *   fallback model before the first token.
 * - Only providers that keep nothing and train on nothing (provider.zdr and
 *   data_collection), none above the configured price, the quickest first.
 * - Reasoning is off: these are short answers from passages, and the wait is the cost.
 * - Error bodies are read as a bounded slice for classification only.
 */

const { readBounded } = require('../jev/upstream');
const { classifyStatus: classifyTrialStatus } = require('../trial/upstream');

// The free trial's classifier, which names a key whose credit limit is spent after the
// trial. Here that is the assistant's own spending stop.
function classifyStatus(status, text) {
  const reason = classifyTrialStatus(status, text);
  return reason === 'trial_paused' ? 'spend_cap_reached' : reason;
}

const ERROR_SLICE_BYTES = 4096;
const MAX_STREAM_BYTES = 512 * 1024;
const MAX_TEXT_CHARS = 8000;
const MAX_TOOL_CALLS = 4;
const MAX_ARGUMENT_CHARS = 4000;
const MAX_REPORTED_COST_USD = 1;

function plausible(value, max) {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= max ? value : null;
}

function requestBody({ config, messages, tools, toolChoice, maxTokens }) {
  return JSON.stringify({
    ...(config.fallbackModel ? { models: [config.model, config.fallbackModel] } : { model: config.model }),
    messages,
    tools,
    tool_choice: toolChoice,
    max_tokens: maxTokens,
    temperature: 0.2,
    stream: true,
    usage: { include: true },
    reasoning: { enabled: false },
    provider: {
      zdr: true,
      data_collection: 'deny',
      sort: 'latency',
      max_price: { prompt: config.maxUsdPerMtokIn, completion: config.maxUsdPerMtokOut },
    },
  });
}

/** Collects stream chunks into text, tool calls and usage. Returns a reason on an error chunk. */
function createCollector(onText) {
  const state = { text: '', calls: new Map(), usage: { promptTokens: null, completionTokens: null, costUsd: null }, finished: false };
  function take(chunk) {
    if (chunk === null || typeof chunk !== 'object') return null;
    if (chunk.error) return Number.isSafeInteger(chunk.error.code) ? classifyStatus(chunk.error.code, String(chunk.error.message || '')) : 'upstream_error';
    if (chunk.usage && typeof chunk.usage === 'object') {
      state.usage = {
        promptTokens: plausible(chunk.usage.prompt_tokens, 1e7),
        completionTokens: plausible(chunk.usage.completion_tokens, 1e7),
        costUsd: plausible(chunk.usage.cost, MAX_REPORTED_COST_USD),
      };
    }
    const choice = Array.isArray(chunk.choices) ? chunk.choices[0] : null;
    if (!choice) return null;
    if (choice.finish_reason) state.finished = true;
    const delta = choice.delta && typeof choice.delta === 'object' ? choice.delta : {};
    if (typeof delta.content === 'string' && delta.content && state.text.length < MAX_TEXT_CHARS) {
      state.text += delta.content;
      onText(state.text);
    }
    for (const part of Array.isArray(delta.tool_calls) ? delta.tool_calls : []) {
      const at = Number.isSafeInteger(part.index) ? part.index : state.calls.size;
      if (!state.calls.has(at)) {
        if (state.calls.size >= MAX_TOOL_CALLS) continue;
        state.calls.set(at, { id: '', name: '', arguments: '' });
      }
      const call = state.calls.get(at);
      if (typeof part.id === 'string' && part.id) call.id = part.id.slice(0, 128);
      if (part.function && typeof part.function.name === 'string' && part.function.name) call.name = part.function.name.slice(0, 64);
      if (part.function && typeof part.function.arguments === 'string' && call.arguments.length < MAX_ARGUMENT_CHARS) call.arguments += part.function.arguments;
    }
    return null;
  }
  return { state, take };
}

/**
 * @param {{config: object, messages: object[], tools: object[], toolChoice: string, maxTokens: number,
 *   signal: AbortSignal, fetchImpl: Function, onText?: Function}} args
 */
async function streamRound({ config, messages, tools, toolChoice, maxTokens, signal, fetchImpl, onText = () => {} }) {
  const { state, take } = createCollector(onText);
  let upstreamStatus = null;
  let reader = null;
  // Once the request is accepted it may be billed, whatever happens after. Leaving before
  // the first byte says nothing about that, so it counts as billed too.
  let sent = false;
  let billed = false;
  const failed = (reason) => ({
    ok: false, reason, text: state.text, usage: state.usage, upstreamStatus,
    billed: billed || (sent && upstreamStatus === null && signal.aborted),
  });
  const stopped = () => (signal.reason === 'timeout' ? 'timeout' : 'aborted');
  // Not every body stops by itself when the request is aborted, so the reading does.
  let onAbort;
  const aborted = new Promise((resolve) => {
    onAbort = () => resolve(null);
    signal.addEventListener('abort', onAbort, { once: true });
  });
  try {
    if (signal.aborted) return failed(stopped());
    sent = true;
    const response = await Promise.race([aborted, fetchImpl(config.upstreamUrl, {
      method: 'POST',
      headers: { Authorization: `Bearer ${config.apiKey}`, 'Content-Type': 'application/json', Accept: 'text/event-stream' },
      body: requestBody({ config, messages, tools, toolChoice, maxTokens }),
      signal,
      redirect: 'error',
    })]);
    if (response === null) return failed(stopped());
    upstreamStatus = response.status;
    if (upstreamStatus !== 200) {
      const { text } = await readBounded(response, ERROR_SLICE_BYTES);
      return failed(classifyStatus(upstreamStatus, text));
    }
    billed = true;
    reader = response.body.getReader();
    const decoder = new TextDecoder();
    let rest = '';
    let bytes = 0;
    for (;;) {
      const read = await Promise.race([aborted, reader.read()]);
      if (read === null || signal.aborted) return failed(stopped());
      if (read.done) break;
      bytes += read.value.byteLength;
      if (bytes > MAX_STREAM_BYTES) return failed('invalid_response');
      const lines = (rest + decoder.decode(read.value, { stream: true })).split(/\r?\n/);
      rest = lines.pop();
      for (const line of lines) {
        if (!line.startsWith('data:')) continue; // blank lines and ": OPENROUTER PROCESSING"
        const data = line.slice(5).trim();
        if (data === '[DONE]') { state.finished = true; continue; }
        let chunk;
        try { chunk = JSON.parse(data); } catch (_ignored) { continue; }
        const reason = take(chunk);
        if (reason) return failed(reason);
      }
    }
    if (!state.finished) return failed('invalid_response');
    // Neither the answer nor an action may carry the credential.
    const toolCalls = [...state.calls.values()].filter((call) => call.name);
    if (state.text.includes(config.apiKey) || toolCalls.some((call) => call.arguments.includes(config.apiKey))) return failed('invalid_response');
    return { ok: true, text: state.text, toolCalls, usage: state.usage, upstreamStatus };
  } catch (_ignored) {
    return failed(signal.aborted ? stopped() : 'upstream_error');
  } finally {
    signal.removeEventListener('abort', onAbort);
    if (reader) reader.cancel().catch(() => {});
  }
}

module.exports = { streamRound, requestBody };
