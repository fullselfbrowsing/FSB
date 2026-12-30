'use strict';

/**
 * The chat request a free-trial call may send upstream.
 *
 * buildChatBody builds the upstream body from an allowlist: nothing a caller
 * writes goes upstream because it was there. OpenRouter runs two things on the
 * account of the key that asks, whatever model is named:
 *   - a tool whose type is not `function` (web search, a sandbox, image
 *     generation, another model), and
 *   - a message part that is not text (a file is read by a paid parser).
 * The trial's clients send neither, so both are refused; so are a role nobody
 * sends and a call that asks for no stream. Keys this module does not know are
 * dropped, so a client may add a field without being refused.
 *
 * Three things go upstream as the caller wrote them, because their inside is
 * not this module's to know: a tool's `parameters` and a `json_schema` (both
 * are JSON Schema), and the entries of `reasoning_details` (the model's own
 * reasoning, which a client sends back as it got it, encrypted or not).
 *
 * scanJson bounds what JSON.parse may build before it runs: two megabytes of
 * `[[],[],...]` parse into hundreds of thousands of objects.
 *
 * A refusal names its rule with a word from RULES, for the log. Nothing of the
 * request is ever part of it. The router applies four of them itself: `body`
 * and `json` to what it read, the two scan rules, and `size` to what it built.
 */

const { KEEP_NOTHING } = require('./upstream');

const MAX_MESSAGES = 4000;
// Commas and opening brackets outside strings: never fewer than the values a
// body holds. A long run of the autopilot stays under about ten thousand.
const MAX_JSON_ITEMS = 100000;
const MAX_JSON_DEPTH = 64;
const MAX_NAME_CHARS = 256;
const MAX_WORD_CHARS = 64;
const MAX_CACHE_KEY_CHARS = 512;
const MAX_STOPS = 16;

const ROLES = Object.freeze(['system', 'developer', 'user', 'assistant', 'tool']);
// The model's own reasoning, as a client sends it back on an assistant message.
const REASONING_TEXT_FIELDS = Object.freeze(['reasoning', 'reasoning_content', 'reasoning_text', 'reasoning_opaque']);
const TOOL_CHOICES = Object.freeze(['auto', 'none', 'required']);
const RESPONSE_FORMATS = Object.freeze(['text', 'json_object', 'json_schema']);
const RULES = Object.freeze([
  'json',
  'json_items',
  'json_depth',
  'body',
  'stream',
  'messages',
  'role',
  'content',
  'part',
  'tool_calls',
  'tools',
  'tool_choice',
  'field',
  'size',
]);

function isPlainObject(value) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function hasOwn(value, key) {
  return Object.prototype.hasOwnProperty.call(value, key);
}

/** A field a caller set. `null` is how many clients write "not set". */
function given(source, key) {
  return hasOwn(source, key) && source[key] !== undefined && source[key] !== null;
}

function isText(value, maxChars) {
  return typeof value === 'string' && value.length > 0 && value.length <= maxChars;
}

function isFiniteNumber(value) {
  return typeof value === 'number' && Number.isFinite(value);
}

/**
 * Whether a JSON text is small enough to parse: null, or the rule it breaks.
 *
 * One pass over the bytes. Outside a string, a comma or an opening bracket
 * counts one item and a bracket moves the depth; inside one, a backslash skips
 * the byte after it. A byte of a multi-byte character is never one of these,
 * so the bytes need no decoding.
 */
function scanJson(bytes, maxItems = MAX_JSON_ITEMS, maxDepth = MAX_JSON_DEPTH) {
  let items = 1;
  let depth = 0;
  let inString = false;
  for (let i = 0; i < bytes.length; i += 1) {
    const byte = bytes[i];
    if (inString) {
      if (byte === 0x5c) i += 1;
      else if (byte === 0x22) inString = false;
    } else if (byte === 0x22) {
      inString = true;
    } else if (byte === 0x2c) {
      items += 1;
      if (items > maxItems) return 'json_items';
    } else if (byte === 0x5b || byte === 0x7b) {
      items += 1;
      depth += 1;
      if (items > maxItems) return 'json_items';
      if (depth > maxDepth) return 'json_depth';
    } else if (byte === 0x5d || byte === 0x7d) {
      depth -= 1;
    }
  }
  return null;
}

/** A cache mark on a text part: its type and, where a provider takes one, how long it lasts. Null for anything else. */
function cleanCacheControl(mark) {
  if (!isPlainObject(mark) || !isText(mark.type, MAX_WORD_CHARS)) return null;
  const clean = { type: mark.type };
  if (isText(mark.ttl, MAX_WORD_CHARS)) clean.ttl = mark.ttl;
  return clean;
}

/** The parts of a message's content: text only. Returns the rule a part breaks instead. */
function cleanParts(parts) {
  const out = [];
  for (const part of parts) {
    if (!isPlainObject(part) || part.type !== 'text' || typeof part.text !== 'string') return 'part';
    const clean = { type: 'text', text: part.text };
    const mark = cleanCacheControl(part.cache_control);
    if (mark !== null) clean.cache_control = mark;
    out.push(clean);
  }
  return out;
}

/** The calls an assistant message made: function calls only. */
function cleanToolCalls(calls) {
  if (!Array.isArray(calls)) return 'tool_calls';
  const out = [];
  for (const call of calls) {
    if (!isPlainObject(call) || call.type !== 'function' || !isPlainObject(call.function)) return 'tool_calls';
    // A client replays a turn as the model made it, and a model now and then
    // makes a call without a name or an ID. Such a call is still part of the
    // talk: refused, it would end the run at every later step.
    const { name } = call.function;
    if (typeof call.id !== 'string' || typeof name !== 'string' || name.length > MAX_NAME_CHARS) return 'tool_calls';
    if (typeof call.function.arguments !== 'string') return 'tool_calls';
    out.push({ id: call.id, type: 'function', function: { name, arguments: call.function.arguments } });
  }
  return out;
}

function cleanMessage(message) {
  if (!isPlainObject(message)) return 'messages';
  if (!ROLES.includes(message.role)) return 'role';
  const clean = { role: message.role };

  if (hasOwn(message, 'content') && message.content !== undefined) {
    const { content } = message;
    if (typeof content === 'string' || content === null) {
      clean.content = content;
    } else if (Array.isArray(content)) {
      const parts = cleanParts(content);
      if (typeof parts === 'string') return parts;
      clean.content = parts;
    } else {
      return 'content';
    }
  }
  if (given(message, 'name')) {
    if (!isText(message.name, MAX_NAME_CHARS)) return 'field';
    clean.name = message.name;
  }

  if (message.role === 'assistant') {
    if (given(message, 'tool_calls')) {
      const calls = cleanToolCalls(message.tool_calls);
      if (typeof calls === 'string') return calls;
      clean.tool_calls = calls;
    }
    for (const field of REASONING_TEXT_FIELDS) {
      if (!given(message, field)) continue;
      if (typeof message[field] !== 'string') return 'field';
      clean[field] = message[field];
    }
    if (given(message, 'reasoning_details')) {
      const details = message.reasoning_details;
      if (!Array.isArray(details) || !details.every(isPlainObject)) return 'field';
      clean.reasoning_details = details;
    }
  }
  if (message.role === 'tool' && given(message, 'tool_call_id')) {
    if (typeof message.tool_call_id !== 'string') return 'field';
    clean.tool_call_id = message.tool_call_id;
  }
  return clean;
}

/** The tools a caller declares: functions only, each with a name. */
function cleanTools(tools) {
  if (!Array.isArray(tools)) return 'tools';
  const out = [];
  for (const tool of tools) {
    if (!isPlainObject(tool) || tool.type !== 'function' || !isPlainObject(tool.function)) return 'tools';
    const declared = tool.function;
    if (!isText(declared.name, MAX_NAME_CHARS)) return 'tools';
    const fn = { name: declared.name };
    if (given(declared, 'description')) {
      if (typeof declared.description !== 'string') return 'tools';
      fn.description = declared.description;
    }
    if (given(declared, 'parameters')) {
      if (!isPlainObject(declared.parameters)) return 'tools';
      fn.parameters = declared.parameters;
    }
    if (given(declared, 'strict')) {
      if (typeof declared.strict !== 'boolean') return 'tools';
      fn.strict = declared.strict;
    }
    out.push({ type: 'function', function: fn });
  }
  return out;
}

function cleanToolChoice(choice) {
  if (typeof choice === 'string') return TOOL_CHOICES.includes(choice) ? choice : null;
  if (!isPlainObject(choice) || choice.type !== 'function' || !isPlainObject(choice.function)) return null;
  if (!isText(choice.function.name, MAX_NAME_CHARS)) return null;
  return { type: 'function', function: { name: choice.function.name } };
}

function cleanReasoning(reasoning) {
  if (!isPlainObject(reasoning)) return null;
  const clean = {};
  if (given(reasoning, 'effort')) {
    if (!isText(reasoning.effort, MAX_WORD_CHARS)) return null;
    clean.effort = reasoning.effort;
  }
  if (given(reasoning, 'max_tokens')) {
    if (!Number.isSafeInteger(reasoning.max_tokens) || reasoning.max_tokens < 0) return null;
    clean.max_tokens = reasoning.max_tokens;
  }
  for (const flag of ['exclude', 'enabled']) {
    if (!given(reasoning, flag)) continue;
    if (typeof reasoning[flag] !== 'boolean') return null;
    clean[flag] = reasoning[flag];
  }
  return clean;
}

function cleanResponseFormat(format) {
  if (!isPlainObject(format) || !RESPONSE_FORMATS.includes(format.type)) return null;
  if (format.type !== 'json_schema') return { type: format.type };
  return isPlainObject(format.json_schema) ? { type: 'json_schema', json_schema: format.json_schema } : null;
}

function cleanStop(stop) {
  if (typeof stop === 'string') return stop;
  if (!Array.isArray(stop) || stop.length > MAX_STOPS || !stop.every((word) => typeof word === 'string')) return null;
  return stop.slice();
}

// The fields a caller may set beside its messages, each with the check that
// gives the value to send, or null for one that is not acceptable.
const FIELDS = Object.freeze([
  ['tool_choice', cleanToolChoice, 'tool_choice'],
  ['parallel_tool_calls', (value) => (typeof value === 'boolean' ? value : null), 'field'],
  ['temperature', (value) => (isFiniteNumber(value) ? value : null), 'field'],
  ['top_p', (value) => (isFiniteNumber(value) ? value : null), 'field'],
  ['stop', cleanStop, 'field'],
  ['seed', (value) => (Number.isSafeInteger(value) ? value : null), 'field'],
  ['reasoning', cleanReasoning, 'field'],
  ['reasoning_effort', (value) => (isText(value, MAX_WORD_CHARS) ? value : null), 'field'],
  ['response_format', cleanResponseFormat, 'field'],
  ['prompt_cache_key', (value) => (isText(value, MAX_CACHE_KEY_CHARS) ? value : null), 'field'],
]);

/**
 * The request that goes upstream for a parsed chat request body.
 *
 * The model, the output limit, the providers that may answer, the stream and
 * the usage settings are set here. The caller's own model, routing, fallback
 * models, plugins, search options and user name are never read.
 *
 * @param {unknown} parsed - the caller's body, parsed
 * @param {object} config - the trial config
 * @returns {{body: object}|{refused: string}} the body, or the rule (of RULES) the request breaks
 */
function buildChatBody(parsed, config) {
  if (!isPlainObject(parsed)) return { refused: 'body' };
  // The answer is metered while it streams; a call that waits for a whole
  // answer cannot be told from one that hangs.
  if (parsed.stream !== true) return { refused: 'stream' };

  const asked = parsed.messages;
  if (!Array.isArray(asked) || asked.length === 0 || asked.length > MAX_MESSAGES) return { refused: 'messages' };
  const messages = [];
  for (const message of asked) {
    const clean = cleanMessage(message);
    if (typeof clean === 'string') return { refused: clean };
    messages.push(clean);
  }

  const body = { model: config.chatModel, messages };
  if (given(parsed, 'tools')) {
    const tools = cleanTools(parsed.tools);
    if (typeof tools === 'string') return { refused: tools };
    body.tools = tools;
  }
  for (const [field, clean, rule] of FIELDS) {
    if (!given(parsed, field)) continue;
    const value = clean(parsed[field]);
    if (value === null) return { refused: rule };
    body[field] = value;
  }

  const limit = [parsed.max_completion_tokens, parsed.max_tokens].find((value) => Number.isSafeInteger(value) && value > 0);
  body.max_tokens = Math.min(limit === undefined ? config.maxOutputTokens : limit, config.maxOutputTokens);
  // The model's reasoning is output as well, and is given no more room than
  // the answer has: a call is held for that many output tokens.
  if (body.reasoning && body.reasoning.max_tokens > body.max_tokens) body.reasoning.max_tokens = body.max_tokens;
  body.usage = { include: true };
  body.provider = {
    ...KEEP_NOTHING,
    max_price: { prompt: config.inputUsdPerMtokCeiling, completion: config.outputUsdPerMtokCeiling },
  };
  body.stream = true;
  body.stream_options = { include_usage: true };
  return { body };
}

module.exports = {
  buildChatBody,
  scanJson,
  RULES,
  ROLES,
  MAX_MESSAGES,
  MAX_JSON_ITEMS,
  MAX_JSON_DEPTH,
};
