/**
 * The worker's side of a model call that runs in the offscreen document.
 *
 * Pi's agent loop takes the model call as a function (`streamFn`). This one
 * sends the request to offscreen/pi-host.js over a chrome.runtime port and
 * turns what comes back into the event stream the loop reads. One port per
 * call: closing it is how a stop reaches the provider request.
 *
 * The host sends each delta without the `partial` message, to keep the
 * messages small, and the final message whole. The partial is rebuilt here,
 * the way pi-agent-core's own proxy client does it.
 *
 * Bundled into extension/dist/pi/agent.js by esbuild.config.js.
 */
import { createAssistantMessageEventStream, ToolCallArgumentsStream } from '@earendil-works/pi-ai';

export const PORT_NAME = 'fsb-pi';

// The options that are plain data and mean something to the provider call.
// Functions (onPayload, signal, fetch) cannot cross the port.
const OPTION_FIELDS = [
  'temperature', 'samplingParams', 'maxTokens', 'reasoning', 'cacheRetention', 'sessionId', 'headers',
  'metadata', 'thinkingBudgets', 'maxRetries', 'maxRetryDelayMs', 'timeoutMs', 'apiKey', 'identity', 'toolChoice'
];

export function portOptions(options) {
  const out = {};
  for (const key of OPTION_FIELDS) if (options && options[key] !== undefined) out[key] = options[key];
  return out;
}

function emptyMessage(model) {
  return {
    role: 'assistant', stopReason: 'pending', content: [],
    api: model.api, provider: model.provider, model: model.id,
    usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } },
    timestamp: Date.now()
  };
}

// One event from the host, applied to the partial message. Returns the event
// the loop reads, or null for one that does not fit what came before.
export function applyEvent(event, partial, toolArguments) {
  const at = event.contentIndex;
  const block = partial.content[at];
  switch (event.type) {
    case 'start': return { type: 'start', partial };
    case 'text_start': partial.content[at] = { type: 'text', text: '' }; return { type: 'text_start', contentIndex: at, partial };
    case 'text_delta':
      if (!block || block.type !== 'text') return null;
      block.text += event.delta;
      return { type: 'text_delta', contentIndex: at, delta: event.delta, partial };
    case 'text_end':
      if (!block || block.type !== 'text') return null;
      if (typeof event.content === 'string') block.text = event.content;
      return { type: 'text_end', contentIndex: at, content: block.text, partial };
    case 'thinking_start': partial.content[at] = { type: 'thinking', thinking: '' }; return { type: 'thinking_start', contentIndex: at, partial };
    case 'thinking_delta':
      if (!block || block.type !== 'thinking') return null;
      block.thinking += event.delta;
      return { type: 'thinking_delta', contentIndex: at, delta: event.delta, partial };
    case 'thinking_end':
      if (!block || block.type !== 'thinking') return null;
      if (typeof event.content === 'string') block.thinking = event.content;
      return { type: 'thinking_end', contentIndex: at, content: block.thinking, partial };
    case 'toolcall_start':
      partial.content[at] = { type: 'toolCall', id: event.id || '', name: event.toolName || '', arguments: {} };
      toolArguments.set(at, new ToolCallArgumentsStream());
      return { type: 'toolcall_start', contentIndex: at, partial };
    case 'toolcall_delta': {
      const args = toolArguments.get(at);
      if (!block || block.type !== 'toolCall' || !args) return null;
      partial.content[at] = Object.assign({}, block, { arguments: args.append(event.delta) });
      return { type: 'toolcall_delta', contentIndex: at, delta: event.delta, partial };
    }
    case 'toolcall_end':
      if (!block || block.type !== 'toolCall') return null;
      partial.content[at] = Object.assign({}, block, event.toolCall || {});
      toolArguments.delete(at);
      return { type: 'toolcall_end', contentIndex: at, toolCall: partial.content[at], partial };
    case 'done': return { type: 'done', reason: event.reason, message: event.message };
    case 'error': return { type: 'error', reason: event.reason, error: event.error };
    default: return null;
  }
}

/**
 * One question to the host and its one answer, such as the model to use.
 * Resolves to the answer's `value`; rejects with its `error`, when the port
 * closes first, or after `timeoutMs`.
 */
export function askOverPort(connect, message, timeoutMs) {
  return new Promise((resolve, reject) => {
    let port = null;
    let done = false;
    const timer = setTimeout(() => finish(new Error('The offscreen document did not answer in time.')), timeoutMs || 10000);
    const finish = (error, value) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      try { if (port) port.disconnect(); } catch (_error) { /* already closed */ }
      if (error) reject(error); else resolve(value);
    };
    try { port = connect(); } catch (error) { finish(error); return; }
    port.onMessage.addListener((reply) => {
      if (!reply || reply.type !== 'answer') return;
      finish(reply.error ? new Error(reply.error) : null, reply.value);
    });
    port.onDisconnect.addListener(() => finish(new Error('The offscreen document closed before it answered.')));
    try { port.postMessage(message); } catch (error) { finish(error); }
  });
}

/**
 * A pi stream function that runs the call in the offscreen document.
 * @param {{connect: function(): Object, prepare?: function(Object): Object}} settings
 *   connect opens the port (chrome.runtime.connect, or a stand-in in tests).
 *   prepare gets { model, context, options } before it is sent and returns
 *   what to send; if it throws, nothing is sent and the call ends in an error.
 */
export function portStreamFn(settings) {
  return function streamOverPort(model, context, options) {
    const stream = createAssistantMessageEventStream();
    const partial = emptyMessage(model);
    const toolArguments = new Map();
    const signal = options && options.signal;
    let port = null;
    let over = false;
    const end = (reason, text) => {
      if (over) return;
      over = true;
      if (signal) signal.removeEventListener('abort', onAbort);
      if (reason) {
        partial.stopReason = reason;
        partial.errorMessage = text;
        stream.push({ type: 'error', reason, error: partial });
      }
      stream.end();
      if (port) { try { port.disconnect(); } catch (_error) { /* already closed */ } }
    };
    const onAbort = () => end('aborted', 'Request aborted');
    if (signal && signal.aborted) { end('aborted', 'Request aborted'); return stream; }
    if (signal) signal.addEventListener('abort', onAbort, { once: true });
    let request;
    try {
      request = { type: 'stream', model, context, options: portOptions(options) };
      if (settings && typeof settings.prepare === 'function') request = settings.prepare(request);
      port = settings.connect();
    } catch (error) {
      end('error', (error && error.message) || String(error));
      return stream;
    }
    port.onMessage.addListener((message) => {
      if (over || !message || message.type !== 'event' || !message.event) return;
      const event = applyEvent(message.event, partial, toolArguments);
      if (!event) return;
      stream.push(event);
      if (event.type === 'done' || event.type === 'error') end(null);
    });
    port.onDisconnect.addListener(() => end('error', 'The offscreen document closed before the reply finished.'));
    try { port.postMessage(request); } catch (error) { end('error', (error && error.message) || String(error)); }
    return stream;
  };
}
