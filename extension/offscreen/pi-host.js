/**
 * The offscreen half of pi: the provider calls of the autopilot's agent loop.
 *
 * The service worker runs pi's agent loop (dist/pi/agent.js). Each model call
 * comes here over a chrome.runtime port named "fsb-pi" and runs through
 * @earendil-works/pi-ai. The events go back over the same port, each delta
 * without its `partial` message and the final message whole. Closing the port
 * aborts the call. This is the pattern of pi-agent-core's proxy.ts, with a
 * port in place of HTTP.
 *
 * Only three of pi-ai's wire formats are bundled: OpenAI chat completions,
 * Anthropic messages and Google generative AI. Model facts (context window,
 * output limit, prices) come from pi-ai's tables for xAI, OpenAI, Anthropic,
 * Google and OpenRouter. xAI and OpenAI models are sent in the chat
 * completions format, as FSB has always sent them. LM Studio, custom
 * endpoints and models the tables do not list are described here as chat
 * completions models. The free trial (utils/fsb-trial.js) is FSB's own server
 * in OpenRouter's shape, with the one model it serves described here.
 *
 * esbuild.config.js bundles this file into extension/dist/offscreen/pi-host.js,
 * which offscreen/lattice-host.html loads. One global: FsbPiHost.
 *
 * Safari has no offscreen document. Its worker loads the same bundle beside
 * the loop (scripts/build-safari.mjs, WORKER_LOADS), and the loop reaches
 * serve() through a port pair of its own (ai/agent-loop-pi.js), not through
 * the runtime.
 */
import { streamSimple as streamOpenAICompletions } from '@earendil-works/pi-ai/api/openai-completions';
import { streamSimple as streamAnthropicMessages } from '@earendil-works/pi-ai/api/anthropic-messages';
import { streamSimple as streamGoogleGenerativeAI } from '@earendil-works/pi-ai/api/google-generative-ai';
import { XAI_MODELS } from '@earendil-works/pi-ai/providers/xai.models';
import { OPENAI_MODELS } from '@earendil-works/pi-ai/providers/openai.models';
import { ANTHROPIC_MODELS } from '@earendil-works/pi-ai/providers/anthropic.models';
import { GOOGLE_MODELS } from '@earendil-works/pi-ai/providers/google.models';
import { OPENROUTER_MODELS } from '@earendil-works/pi-ai/providers/openrouter.models';

const PORT_NAME = 'fsb-pi';
const TAG = '[FSB pi-host]';

const STREAMS = {
  'openai-completions': streamOpenAICompletions,
  'anthropic-messages': streamAnthropicMessages,
  'google-generative-ai': streamGoogleGenerativeAI
};

// The free trial: FSB's server answers in OpenRouter's shape at this address
// (FsbTrial.API_BASE_URL; a test keeps the two the same) and serves this one
// model. The facts are those pi-ai lists for its sister versions, with two of
// the trial's own: it is given text only, since the trial promises to send no
// screenshot, and a window a quarter of the model's, which bounds what one call
// can cost. The prices are OpenRouter's list prices, for the cost a run shows;
// the server meters what each call really cost.
const TRIAL_BASE_URL = 'https://full-selfbrowsing.com/api/trial/v1';
const TRIAL_MODELS = {
  'deepseek/deepseek-v4.1-flash-1214': {
    id: 'deepseek/deepseek-v4.1-flash-1214', name: 'DeepSeek V4.1 Flash', api: 'openai-completions', provider: 'openrouter',
    baseUrl: TRIAL_BASE_URL, reasoning: true,
    thinkingLevelMap: { off: 'none', minimal: null, low: 'low', medium: null, high: 'high', xhigh: null, max: 'max' },
    input: ['text'],
    cost: { input: 0.02, output: 0.1, cacheRead: 0.018, cacheWrite: 0 },
    contextWindow: 262144, maxTokens: 8192,
    compat: { thinkingFormat: 'openrouter', supportsStrictMode: true, sendSessionAffinityHeaders: true, requiresReasoningContentOnAssistantMessages: true }
  }
};

// FSB's provider keys and what each means to pi-ai.
const PROVIDERS = {
  xai: { provider: 'xai', api: 'openai-completions', baseUrl: 'https://api.x.ai/v1', table: XAI_MODELS },
  openai: { provider: 'openai', api: 'openai-completions', baseUrl: 'https://api.openai.com/v1', table: OPENAI_MODELS },
  anthropic: { provider: 'anthropic', api: 'anthropic-messages', baseUrl: 'https://api.anthropic.com', table: ANTHROPIC_MODELS },
  gemini: { provider: 'google', api: 'google-generative-ai', baseUrl: 'https://generativelanguage.googleapis.com/v1beta', table: GOOGLE_MODELS },
  openrouter: { provider: 'openrouter', api: 'openai-completions', baseUrl: 'https://openrouter.ai/api/v1', table: OPENROUTER_MODELS },
  fsb: { provider: 'openrouter', api: 'openai-completions', baseUrl: TRIAL_BASE_URL, table: TRIAL_MODELS, only: true },
  lmstudio: { provider: 'lmstudio', api: 'openai-completions', baseUrl: 'http://localhost:1234/v1', table: null },
  custom: { provider: 'custom', api: 'openai-completions', baseUrl: '', table: null }
};

const FREE = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 };

/**
 * A listed model, set to reason as its provider does by default. Pi's agent
 * runs at thinking level "off", which pi-ai sends as an explicit off:
 * OpenRouter's reasoning effort "none", Anthropic's disabled thinking. Found
 * live: the same model on the same task reasoned on every call when no
 * reasoning setting was sent, and on none of pi's. An "off" mapped to null
 * makes pi-ai leave the field out. Gemini has no such switch, so a Gemini model is described as one
 * that does not reason, and no thinkingConfig goes out. The replay of a
 * model's own reasoning (OpenRouter's reasoning_details, Anthropic's signed
 * thinking, Gemini's thought signatures) does not depend on either.
 */
function atDefaultReasoning(listed) {
  const model = Object.assign({}, listed);
  if (!model.reasoning) return model;
  model.listedLevels = Object.assign({}, model.thinkingLevelMap);
  if (model.api === 'google-generative-ai') model.reasoning = false;
  else model.thinkingLevelMap = Object.assign({}, model.thinkingLevelMap, { off: null });
  return model;
}

/**
 * The model for a call that asks for `reasoning: 'off'`: the summary before a
 * trim (ai/agent-loop-pi.js). Pi's agent never asks for it. The model gets the
 * levels its table lists back, and pi-ai sends an explicit off, or the lowest
 * level where the model has no off. Gemini is always asked for the lowest,
 * since the tables do not say which Gemini models refuse an off. A model with
 * no listed levels is sent as it is.
 */
function withoutReasoning(model, options) {
  delete options.reasoning;
  if (!model.listedLevels) return model;
  if (model.listedLevels.off === null || model.api === 'google-generative-ai') options.reasoning = 'minimal';
  return Object.assign({}, model, { reasoning: true, thinkingLevelMap: model.listedLevels });
}

/**
 * The pi model for an FSB provider and model id.
 * @param {{provider: string, id: string, baseUrl?: string, contextWindow?: number, maxTokens?: number}} request
 *   contextWindow and maxTokens describe a model the tables do not list.
 */
function resolveModel(request) {
  const want = request || {};
  const entry = PROVIDERS[want.provider];
  if (!entry) throw new Error('Unknown provider: ' + want.provider);
  const id = String(want.id || '').trim();
  if (!id) throw new Error('No model is selected for ' + want.provider + '.');
  const baseUrl = String(want.baseUrl || entry.baseUrl || '').replace(/\/+$/, '').replace(/\/chat\/completions$/, '');
  if (!baseUrl) throw new Error('No endpoint is set for ' + want.provider + '.');
  const listed = entry.table ? entry.table[id] : null;
  // The trial serves the models of its table and no other, at its own address.
  if (entry.only && !listed) throw new Error('Complimentary Credits do not offer ' + id + '.');
  if (entry.only) return atDefaultReasoning(listed);
  if (listed && listed.api === entry.api) return atDefaultReasoning(listed);
  if (listed && STREAMS[listed.api] && entry.provider === 'openrouter') return atDefaultReasoning(listed);
  if (listed) {
    // Listed for another format (xAI and OpenAI list the Responses API): keep
    // the facts, send it as chat completions, and drop the format's settings.
    return {
      id, name: listed.name || id, api: entry.api, provider: entry.provider, baseUrl: listed.baseUrl || baseUrl,
      reasoning: false, input: listed.input || ['text'], cost: listed.cost || FREE,
      contextWindow: listed.contextWindow, maxTokens: listed.maxTokens,
      inputLimits: listed.inputLimits
    };
  }
  return {
    id, name: id, api: entry.api, provider: entry.provider, baseUrl,
    reasoning: false, input: want.input || ['text', 'image'], cost: FREE,
    contextWindow: want.contextWindow > 0 ? want.contextWindow : 128000,
    maxTokens: want.maxTokens > 0 ? want.maxTokens : 16384
  };
}

// An event as it goes over the port: deltas without the partial message,
// the final message whole.
function wireEvent(event) {
  const out = { type: event.type };
  if (typeof event.contentIndex === 'number') out.contentIndex = event.contentIndex;
  switch (event.type) {
    case 'text_delta': case 'thinking_delta': case 'toolcall_delta': out.delta = event.delta; break;
    case 'text_end': case 'thinking_end': out.content = event.content; break;
    case 'toolcall_start': {
      const block = event.partial && event.partial.content ? event.partial.content[event.contentIndex] : null;
      out.id = block && block.id ? block.id : '';
      out.toolName = block && block.name ? block.name : '';
      break;
    }
    case 'toolcall_end': out.toolCall = event.toolCall; break;
    case 'done': out.reason = event.reason; out.message = event.message; break;
    case 'error': out.reason = event.reason; out.error = event.error; break;
    default: break;
  }
  return out;
}

function failure(model, reason, text) {
  return {
    type: 'error', reason,
    error: {
      role: 'assistant', content: [], api: model && model.api, provider: model && model.provider, model: model && model.id,
      usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } },
      stopReason: reason, errorMessage: text, timestamp: Date.now()
    }
  };
}

async function stream(port, request, controller) {
  let model = request.model || {};
  const send = (event) => { try { port.postMessage({ type: 'event', event }); } catch (_error) { controller.abort(); } };
  const run = STREAMS[model.api];
  if (typeof run !== 'function') { send(failure(model, 'error', 'This build cannot send the "' + model.api + '" format.')); return; }
  // The status of a refused request, so the worker can read it from the
  // error text even where the provider's own message leaves it out.
  let refusedWith = 0;
  const onResponse = (response) => { if (response && response.status >= 400) refusedWith = response.status; };
  const options = Object.assign({}, request.options || {}, { signal: controller.signal, onResponse });
  // LM Studio, and some custom endpoints, take no key; the SDK insists on one.
  if (!options.apiKey && (model.provider === 'lmstudio' || model.provider === 'custom')) options.apiKey = 'not-needed';
  if (options.reasoning === 'off') model = withoutReasoning(model, options);
  try {
    const events = run(model, request.context || { messages: [] }, options);
    for await (const event of events) {
      if (controller.signal.aborted) return;
      const wired = wireEvent(event);
      if (wired.type === 'error' && wired.error && refusedWith && !/^\s*\d{3}\b/.test(String(wired.error.errorMessage || ''))) {
        wired.error = Object.assign({}, wired.error, { errorMessage: refusedWith + ': ' + (wired.error.errorMessage || 'the provider refused the request') });
      }
      send(wired);
      if (event.type === 'done' || event.type === 'error') return;
    }
  } catch (error) {
    // pi-ai encodes failures as events; this is a failure of the host itself.
    if (!controller.signal.aborted) send(failure(model, 'error', (error && error.message) || String(error)));
  }
}

/** Answers one port: a model call ("stream") or a question ("model"). */
function serve(port) {
  const controller = new AbortController();
  let started = false;
  port.onDisconnect.addListener(() => controller.abort());
  port.onMessage.addListener((message) => {
    if (started || !message || typeof message !== 'object') return;
    started = true;
    // The worker closes the port once it has the final event.
    if (message.type === 'stream') { stream(port, message, controller); return; }
    let answer;
    try {
      if (message.type === 'model') answer = { type: 'answer', value: resolveModel(message.request) };
      else answer = { type: 'answer', error: 'Unknown request: ' + message.type };
    } catch (error) {
      answer = { type: 'answer', error: (error && error.message) || String(error) };
    }
    try { port.postMessage(answer); } catch (_error) { /* the asker left */ }
  });
}

function install(runtime) {
  runtime.onConnect.addListener((port) => {
    if (!port || port.name !== PORT_NAME) return;
    // Only this extension's own worker may ask. A content script and a frame
    // on a page carry the extension's id too, and both have a tab.
    if (!port.sender || port.sender.id !== runtime.id || port.sender.tab) { try { port.disconnect(); } catch (_error) { /* closed */ } return; }
    serve(port);
  });
}

globalThis.FsbPiHost = Object.freeze({ PORT_NAME, PROVIDERS, resolveModel, wireEvent, serve, install });

if (typeof chrome !== 'undefined' && chrome.runtime && chrome.runtime.onConnect && chrome.runtime.id) {
  install(chrome.runtime);
  console.log(TAG, 'pi provider host ready');
}
