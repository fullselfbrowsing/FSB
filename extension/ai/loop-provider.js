/**
 * Loop provider for the autopilot's agent loop (ai/agent-loop-next.js).
 *
 * Run settings, the request for each of the three wire shapes, the reply
 * reader, and the history entries a step appends. callProviderWithTools lives
 * here too: called with six arguments it sends what the old loop
 * (ai/agent-loop.js, since removed) sent; the seventh argument turns on what
 * the loop needs.
 * One global: FsbLoopProvider.
 */
(function initLoopProvider(root) {
  'use strict';

  const cjs = (typeof module !== 'undefined' && module.exports && typeof require === 'function') ? require : null;
  const adapter = cjs ? cjs('./tool-use-adapter.js') : root;
  const base = cjs ? cjs('./universal-provider.js') : root;
  const Context = cjs ? cjs('./loop-context.js') : root.FsbLoopContext;
  const providerConfigs = () => (typeof PROVIDER_CONFIGS !== 'undefined' ? PROVIDER_CONFIGS : (base.PROVIDER_CONFIGS || {}));
  const screenshots = () => root.FsbScreenshotAttachments || (cjs ? cjs('./screenshot-attachments.js') : null);

  // Provisional constants, kept in one place.
  const LIMITS = {
    outputCap: 4096,
    defaultMinutes: 10,
    lmstudioMinutes: 30,        // local calls take 180 to 300 s each
    mcpCapMs: 600000,           // both MCP run_task timers fire at 600 s
    mcpReplyMarginMs: 30000,    // so the result reaches the caller before they do, counting the start-up before the run
    defaultWindow: 128000,
    smallWindow: 32000,         // LM Studio and custom endpoints with an unknown model
    screenshotsPerRun: 12
  };

  // Context window by model-id prefix, used when discovery has no value.
  // Longer prefixes first.
  const WINDOW_BY_PREFIX = [
    ['grok-4-1-fast', 2000000], ['grok-4-fast', 2000000], ['grok-code', 256000], ['grok-4', 256000], ['grok-', 131072],
    ['gpt-4.1', 1000000], ['gpt-5', 272000], ['gpt-4o', 128000], ['chatgpt-4o', 128000], ['gpt-4-turbo', 128000], ['o3', 200000], ['o4', 200000],
    ['claude-', 200000], ['gemini-', 1000000]
  ];

  const SETTING_KEYS = [
    'provider', 'modelProvider', 'modelName', 'model',
    'apiKey', 'openaiApiKey', 'anthropicApiKey', 'geminiApiKey', 'openrouterApiKey', 'customApiKey',
    'customEndpoint', 'lmstudioBaseUrl',
    'timeLimit', 'fsbDiscoveryCache', 'fsbConversationMessages', 'fsbLoopCapabilityTools', 'fsbLoopDriver'
  ];

  function contextWindow(providerKey, model, discoveryCache) {
    const cache = discoveryCache && typeof discoveryCache === 'object' ? discoveryCache : {};
    for (const key of Object.keys(cache)) {
      if (key.indexOf(providerKey + ':') !== 0) continue;
      const models = cache[key] && cache[key].result && cache[key].result.models;
      const hit = Array.isArray(models) ? models.find((m) => m && m.id === model) : null;
      const size = hit && (hit.contextWindow || (hit.raw && (hit.raw.max_input_tokens || hit.raw.context_length)));
      if (typeof size === 'number' && size > 0) return size;
    }
    const id = String(model || '').toLowerCase().split('/').pop();
    for (const [prefix, size] of WINDOW_BY_PREFIX) if (id.indexOf(prefix) === 0) return size;
    return (providerKey === 'lmstudio' || providerKey === 'custom') ? LIMITS.smallWindow : LIMITS.defaultWindow;
  }

  /**
   * Everything a run needs to know before its first step.
   * @param {Object} session - The session created by handleStartAutomation
   * @param {Object} options - Loop options; options.source is 'mcp' for run_task
   */
  async function loadSettings(session, options) {
    let stored = {};
    try { stored = (await chrome.storage.local.get(SETTING_KEYS)) || {}; } catch (_error) { stored = {}; }
    const providerKey = stored.modelProvider || stored.provider || 'xai';
    const model = stored.modelName || stored.model || (providerKey === 'lmstudio' ? '' : 'grok-4-1-fast');
    if (providerKey === 'lmstudio' && !model) throw new Error('LM Studio model not configured. Select a discovered model in Settings.');
    const storedMinutes = parseInt(stored.timeLimit, 10);
    let timeLimitMs = (storedMinutes > 0 ? storedMinutes : (providerKey === 'lmstudio' ? LIMITS.lmstudioMinutes : LIMITS.defaultMinutes)) * 60000;
    if (options && options.source === 'mcp') timeLimitMs = Math.min(timeLimitMs, LIMITS.mcpCapMs) - LIMITS.mcpReplyMarginMs;
    let earlier = '';
    if (session.conversationId) earlier = Context.earlierBlock(stored.fsbConversationMessages, session.conversationId, options && options.sessionId);
    const keyField = (providerConfigs()[providerKey] || {}).keyField;
    return {
      providerKey, model, earlier, timeLimitMs,
      windowTokens: contextWindow(providerKey, model, stored.fsbDiscoveryCache),
      outputCap: LIMITS.outputCap,
      maxSteps: Math.max(1, parseInt(session.maxIterations, 10) || 100),
      capabilityTools: stored.fsbLoopCapabilityTools !== false,
      driver: (options && options.driver) || (stored.fsbLoopDriver === 'timer' ? 'timer' : 'chain'),
      // The shape callProviderWithTools reads its key and endpoints from.
      instance: { model, config: { keyField: keyField || null }, settings: stored }
    };
  }

  // ---- Gemini ---------------------------------------------------------------
  // Standard {role, content} messages to Gemini {role, parts}. Same rules as
  // the old loop's convertToGeminiFormat.
  function convertToGeminiFormat(msg) {
    if (msg.role === 'tool' || (Array.isArray(msg.content) && msg.content.some((b) => b.type === 'tool_result'))) {
      if (msg.parts) return msg;
      if (msg.role === 'tool') {
        return { role: 'user', parts: [{ functionResponse: { name: msg.name || '', response: typeof msg.content === 'string' ? { result: msg.content } : msg.content } }] };
      }
      const resultParts = (msg.content || []).filter((b) => b.type === 'tool_result').map((b) => ({
        functionResponse: { name: b.name || '', response: typeof b.content === 'string' ? { result: b.content } : b.content }
      }));
      return { role: 'user', parts: resultParts.length > 0 ? resultParts : [{ text: JSON.stringify(msg.content) }] };
    }
    if (msg.role === 'assistant' || msg.role === 'model') {
      if (msg.parts) return { role: 'model', parts: msg.parts };
      if (msg.tool_calls) {
        const parts = msg.tool_calls.map((tc) => ({
          functionCall: { name: tc.function.name, args: typeof tc.function.arguments === 'string' ? JSON.parse(tc.function.arguments) : tc.function.arguments }
        }));
        if (msg.content) parts.unshift({ text: msg.content });
        return { role: 'model', parts };
      }
      if (Array.isArray(msg.content)) {
        const parts = msg.content.map((block) => (block.type === 'tool_use'
          ? { functionCall: { name: block.name, args: block.input || {} } }
          : { text: block.text || JSON.stringify(block) }));
        return { role: 'model', parts };
      }
      return { role: 'model', parts: [{ text: msg.content || '' }] };
    }
    if (msg.role === 'user') {
      if (msg.parts) return msg;
      return { role: 'user', parts: [{ text: typeof msg.content === 'string' ? msg.content : JSON.stringify(msg.content) }] };
    }
    return { role: 'user', parts: [{ text: msg.content || '' }] };
  }

  // Gemini wants every function response for one model turn in a single user
  // turn. Adjacent user turns of the same kind are joined: function responses
  // with function responses, text with text. A harness note stays a turn of
  // its own after the responses, which is how the old loop has always sent
  // its hints.
  function mergeGeminiTurns(contents) {
    const kind = (turn) => ((turn.parts || []).some((part) => part && part.functionResponse) ? 'responses' : 'text');
    const merged = [];
    for (const turn of contents) {
      const last = merged[merged.length - 1];
      if (last && turn.role === 'user' && last.role === 'user' && kind(last) === kind(turn)) last.parts = last.parts.concat(turn.parts || []);
      else merged.push({ role: turn.role, parts: (turn.parts || []).slice() });
    }
    return merged;
  }

  // ---- request ---------------------------------------------------------------
  /**
   * The provider request body. Without `extra` this is what the old loop
   * (ai/agent-loop.js, since removed) built. With `extra` (the loop): the output cap is a
   * field on every provider, Gemini turns are merged, and Anthropic gets a
   * third cache mark on the newest block so the growing history is read from
   * cache as well as the tools and the system prompt.
   */
  function buildRequestBody(model, messages, tools, providerKey, extra) {
    const formattedTools = adapter.formatToolsForProvider(tools, providerKey);
    const cap = (extra && extra.outputCap) || LIMITS.outputCap;
    let requestBody;
    if (providerKey === 'anthropic') {
      const systemMsg = messages.find((m) => m.role === 'system');
      let conversation = messages.filter((m) => m.role !== 'system');
      if (conversation.length === 0) conversation = [{ role: 'user', content: 'Begin.' }];
      if (extra) {
        conversation = conversation.slice();
        const last = conversation[conversation.length - 1];
        const blocks = typeof last.content === 'string' ? [{ type: 'text', text: last.content }] : last.content.slice();
        blocks[blocks.length - 1] = Object.assign({}, blocks[blocks.length - 1], { cache_control: { type: 'ephemeral' } });
        conversation[conversation.length - 1] = Object.assign({}, last, { content: blocks });
      }
      requestBody = {
        model,
        system: [{ type: 'text', text: systemMsg ? systemMsg.content : '', cache_control: { type: 'ephemeral' } }],
        messages: conversation,
        tools: formattedTools.map((tool, i) => (i === formattedTools.length - 1 ? Object.assign({}, tool, { cache_control: { type: 'ephemeral' } }) : tool)),
        max_tokens: cap
      };
    } else if (providerKey === 'gemini') {
      const systemMsg = messages.find((m) => m.role === 'system');
      let contents = messages.filter((m) => m.role !== 'system').map(convertToGeminiFormat);
      if (contents.length === 0) contents = [{ role: 'user', parts: [{ text: 'Begin.' }] }];
      if (extra) contents = mergeGeminiTurns(contents);
      requestBody = {
        contents,
        tools: formattedTools,
        systemInstruction: systemMsg ? { parts: [{ text: systemMsg.content }] } : undefined,
        generationConfig: extra ? { temperature: 0, maxOutputTokens: cap } : { temperature: 0 }
      };
    } else {
      // Local chat templates reject a request with no user message, so one is
      // seeded after the system messages when the history has none.
      let chatMessages = messages;
      if (Array.isArray(messages) && !messages.some((m) => m && m.role === 'user')) {
        let insertAt = 0;
        while (insertAt < messages.length && messages[insertAt] && messages[insertAt].role === 'system') insertAt += 1;
        chatMessages = messages.slice(0, insertAt).concat([{ role: 'user', content: 'Begin.' }]).concat(messages.slice(insertAt));
      }
      requestBody = { model, messages: chatMessages, tools: formattedTools, temperature: 0, max_tokens: cap };
    }
    return base.normalizeProviderChatRequest(providerKey, model, requestBody);
  }

  // The request once more as it leaves, with every secret FSB filled in any
  // tab hidden (vault/secret-registry.js). Tool schemas, roles, ids and tool
  // names stay as they are.
  // A scrub that throws stops the request: it is never sent unchecked.
  function scrubRequest(body) {
    const secrets = root.fsbSecretRegistry;
    if (secrets && typeof secrets.scrubRequest === 'function') return secrets.scrubRequest(body);
    if (secrets && typeof secrets.scrub === 'function') return secrets.scrub(null, body);
    return body;
  }

  /**
   * Send one request through the offscreen Lattice bridge.
   *
   * The timeout is the adaptive one for the request size. `extra.remainingMs`
   * clamps it to the run's time budget: when the clamp is the smaller value
   * and the call times out, the error carries `budget: true`, which means the
   * run is out of time, not that the provider was slow.
   *
   * @param {Object} providerInstance - { model, config: { keyField }, settings }
   * @param {string} model
   * @param {string|null} apiKey - Unused, kept for the old call shape
   * @param {Array<Object>} messages
   * @param {Array<Object>} tools
   * @param {string} providerKey
   * @param {{outputCap?: number, remainingMs?: number, signal?: AbortSignal, attempt?: number}} [extra]
   * @returns {Promise<Object>} The provider's raw response body
   */
  async function callProviderWithTools(providerInstance, model, apiKey, messages, tools, providerKey, extra) {
    const requestBody = scrubRequest(buildRequestBody(model, messages, tools, providerKey, extra));
    const cfg = providerInstance.config || {};
    const settings = providerInstance.settings || {};
    const adaptive = base.calculateAdaptiveTimeout(requestBody, providerInstance.model, (extra && extra.attempt) || 0, providerKey);
    const remaining = extra && typeof extra.remainingMs === 'number' ? Math.max(1, Math.floor(extra.remainingMs)) : Infinity;
    const timeoutMs = Math.min(adaptive, remaining);
    const bridgeOptions = { mode: 'autopilot', timeoutMs };
    if (extra && extra.signal) bridgeOptions.signal = extra.signal;
    const startedAt = Date.now();
    const log = (level, text, more) => {
      if (typeof automationLogger === 'undefined') return;
      automationLogger[level](text, Object.assign({ phase: 'agent-tools', provider: providerKey, model: providerInstance.model, timeoutMs, elapsedMs: Date.now() - startedAt }, more || {}));
    };
    log('debug', 'Provider bridge request dispatch');
    try {
      const response = await executeViaBridge(providerKey, {
        apiKey: settings[cfg.keyField] || '',
        model: providerInstance.model,
        baseUrl: providerKey === 'custom' ? settings.customEndpoint
          : providerKey === 'lmstudio' ? (base.normalizeProviderBaseUrl('lmstudio', settings.lmstudioBaseUrl) + '/v1')
            : undefined
      }, requestBody, bridgeOptions);
      log('debug', 'Provider bridge request completed');
      return response;
    } catch (error) {
      if (error && error.code === 'timeout' && remaining < adaptive) error.budget = true;
      log('error', 'Provider bridge request failed', { status: (error && error.status) || null, errorKind: error && typeof error.code === 'string' ? error.code : 'provider_request_failed' });
      throw error;
    }
  }

  // ---- reply -------------------------------------------------------------------
  /**
   * One provider response as { text, calls, cutOff, refused, malformed, usage }.
   * `malformed` means the body held no reply at all (an error object sent with
   * a 200, for example); the loop treats that as a failed call, not as an
   * empty reply. `serial` makes Gemini call ids unique across steps: Gemini
   * often sends none, and the adapter's stand-in repeats in every reply.
   */
  function readReply(providerKey, response, serial) {
    const body = response && typeof response === 'object' ? response : {};
    const calls = adapter.parseToolCalls(body, providerKey) || [];
    let text = '';
    let finish = '';
    let malformed = false;
    if (providerKey === 'anthropic') {
      malformed = !Array.isArray(body.content);
      text = (body.content || []).filter((b) => b.type === 'text').map((b) => b.text).join('\n');
      finish = body.stop_reason || '';
    } else if (providerKey === 'gemini') {
      const candidate = (body.candidates || [])[0];
      const blocked = body.promptFeedback && body.promptFeedback.blockReason;
      malformed = !candidate && !blocked;
      text = ((candidate && candidate.content && candidate.content.parts) || []).filter((p) => typeof p.text === 'string' && !p.thought).map((p) => p.text).join('\n');
      finish = (candidate && candidate.finishReason) || (blocked ? 'SAFETY' : '');
      calls.forEach((c, i) => { if (/^gemini-call-\d+$/.test(String(c.id))) c.id = 'gemini-call-' + (serial || 0) + '-' + i; });
    } else {
      const choice = (body.choices || [])[0];
      malformed = !choice || !choice.message;
      text = choice && choice.message && typeof choice.message.content === 'string' ? choice.message.content : '';
      finish = (choice && choice.finish_reason) || '';
    }
    const usage = adapter.extractUsage(body, providerKey) || {};
    return {
      text: text.trim(), calls, finish, malformed,
      cutOff: /^(max_tokens|length|MAX_TOKENS)$/.test(finish),
      refused: /^(refusal|content_filter|SAFETY|RECITATION|PROHIBITED_CONTENT|BLOCKLIST|SPII)$/.test(finish),
      usage: { input: usage.input || 0, output: usage.output || 0 }
    };
  }

  // Counts one model step: tokens, cost, the analytics the control panel
  // reads, and the session fields the heartbeat and the dashboard read. A
  // model call that is not a step of the run (the pi engine's summary) passes
  // `beside`: its tokens and cost count, the step does not.
  function recordUsage(run, usage, beside) {
    const { session, settings } = run;
    if (!beside) run.step += 1;
    run.usage.input += usage.input;
    run.usage.output += usage.output;
    try {
      const estimate = cjs ? cjs('./cost-tracker.js').estimateCost : root.estimateCost;
      if (typeof estimate === 'function') run.usage.cost += estimate(settings.model, usage.input, usage.output, settings.providerKey) || 0;
      if (typeof initializeAnalytics === 'function') initializeAnalytics().trackUsage(settings.model, usage.input, usage.output, true, 'automation', settings.providerKey);
    } catch (_error) { /* accounting never breaks a run */ }
    Object.assign(session, { iterationCount: run.step, totalInputTokens: run.usage.input, totalOutputTokens: run.usage.output, totalCost: run.usage.cost });
  }

  // ---- history entries ----------------------------------------------------------
  const userMessage = (text) => ({ role: 'user', content: text });
  // The assistant turn as the provider returned it. In the chat shape a call
  // whose arguments were cut off mid-JSON is stored with empty arguments, so
  // the history stays valid to send back.
  function assistantMessage(providerKey, response) {
    const message = adapter.formatAssistantMessage(response, providerKey);
    if (!Array.isArray(message.tool_calls)) return message;
    const calls = message.tool_calls.map((call) => {
      const text = call && call.function && call.function.arguments;
      if (typeof text !== 'string') return call;
      try { JSON.parse(text); return call; } catch (_error) { return Object.assign({}, call, { function: Object.assign({}, call.function, { arguments: '{}' }) }); }
    });
    return Object.assign({}, message, { tool_calls: calls });
  }

  /**
   * The entries that answer one assistant turn: one result per call, in call
   * order, plus an optional harness note. Anthropic gets a single user turn
   * holding every result with the note after them. Gemini gets one user turn
   * holding every result, then the note as a turn of its own. The chat shape
   * gets one tool message per call and the note as a user message.
   * @param {Array<{id: string, name: string, text: string, isError: boolean}>} results
   */
  function resultMessages(providerKey, results, note) {
    if (providerKey === 'anthropic') {
      const blocks = results.map((r) => Object.assign({ type: 'tool_result', tool_use_id: r.id, content: r.text }, r.isError ? { is_error: true } : {}));
      if (note) blocks.push({ type: 'text', text: note });
      return [{ role: 'user', content: blocks }];
    }
    if (providerKey === 'gemini') {
      const turns = [{ role: 'user', parts: results.map((r) => ({ functionResponse: { id: r.id, name: r.name, response: { result: r.text } } })) }];
      if (note) turns.push({ role: 'user', parts: [{ text: note }] });
      return turns;
    }
    const messages = results.map((r) => ({ role: 'tool', tool_call_id: r.id, name: r.name, content: r.text }));
    if (note) messages.push(userMessage(note));
    return messages;
  }

  /**
   * Adds the screenshots that still hold their image to an outgoing copy of
   * the messages. The caller decides how long an image is held: for Anthropic
   * it stays for the whole run, so the history never changes behind a reply;
   * for the other shapes it is dropped once sent. Image bytes are never
   * written into the history itself.
   */
  function withScreenshots(providerKey, model, messages, shots) {
    const store = screenshots();
    const wanted = (shots || []).filter((s) => s.data);
    if (!store || wanted.length === 0) return { messages, sent: [] };
    return { messages: store.attachForProvider(messages, wanted, providerKey, model), sent: wanted };
  }

  // The code for a provider's refusal of image input, or null.
  function imageRejection(error) {
    const store = screenshots();
    return store && typeof store.classifyImageRejection === 'function' ? store.classifyImageRejection(error) : null;
  }

  // Anthropic: a reasoning block was replayed against a history it was not written for.
  function reasoningRejection(error) {
    const detail = [error && error.message, error && error.providerError].filter(Boolean).map(String).join(' ');
    return !!error && error.status === 400 && /signature/i.test(detail) && /thinking/i.test(detail);
  }

  const api = {
    LIMITS, WINDOW_BY_PREFIX, SETTING_KEYS, contextWindow, loadSettings, convertToGeminiFormat, mergeGeminiTurns,
    buildRequestBody, callProviderWithTools, readReply, recordUsage, userMessage, assistantMessage, resultMessages,
    withScreenshots, imageRejection, reasoningRejection
  };
  root.FsbLoopProvider = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : self);
