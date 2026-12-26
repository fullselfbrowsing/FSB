/**
 * Loop provider for the autopilot's agent loop (ai/agent-loop-pi.js).
 *
 * What a run needs to know before its first step (loadSettings), the count of
 * each model call (recordUsage), and the two provider refusals the loop can
 * answer by sending less. The model call itself is pi's: offscreen/pi-host.js.
 * One global: FsbLoopProvider.
 */
(function initLoopProvider(root) {
  'use strict';

  const cjs = (typeof module !== 'undefined' && module.exports && typeof require === 'function') ? require : null;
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
    'timeLimit', 'fsbDiscoveryCache', 'fsbConversationMessages', 'fsbLoopCapabilityTools', 'enableLogin'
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
    // A run of voice mode has an engine of its own, whatever the bar's is (utils/voice-models.js).
    const own = session.engine || {};
    const providerKey = own.providerKey || stored.modelProvider || stored.provider || 'xai';
    const model = own.model || stored.modelName || stored.model || (providerKey === 'lmstudio' ? '' : 'grok-4-1-fast');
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
      loginTools: stored.enableLogin === true,
      // Where the model call finds its key and endpoints.
      instance: { model, config: { keyField: keyField || null }, settings: stored }
    };
  }

  const NAMES = { xai: 'xAI', openai: 'OpenAI', anthropic: 'Anthropic', gemini: 'Gemini', openrouter: 'OpenRouter' };

  /** The chosen provider's name while its key is not set, else ''. Local and custom endpoints can do without one. */
  async function missingKey() {
    const stored = (await chrome.storage.local.get(SETTING_KEYS)) || {};
    const providerKey = stored.modelProvider || stored.provider || 'xai';
    const { keyField } = providerConfigs()[providerKey] || {};
    return NAMES[providerKey] && keyField && !stored[keyField] ? NAMES[providerKey] : '';
  }

  /**
   * What one model call cost, in USD. The reply carries its price (`cost`, from
   * pi-ai): what the provider billed where it says so (OpenRouter), else its
   * list price. A model without either is looked up in FSB's own price table.
   * One that is in no table costs 0: the price of another model would be made
   * up. LM Studio runs on the user's own computer and costs nothing.
   * @param {{providerKey: string, model: string}} settings
   * @param {{input: number, output: number, cost: ?Object}} usage
   */
  function costOf(settings, usage) {
    if (settings.providerKey === 'lmstudio') return 0;
    const price = usage.cost || {};
    if (price.total > 0) return price.total;
    if (price.totalFromProvider) return 0;   // billed at nothing, a free model
    const table = root.fsbMcpPricing;
    const listed = table ? table.estimateMcpCost({ model: settings.model, tokensIn: usage.input, tokensOut: usage.output }) : null;
    return (listed && listed.cost) || 0;
  }

  // Counts one model step: tokens, cost, the analytics the control panel
  // reads, and the session fields the heartbeat and the dashboard read. A
  // model call that is not a step of the run (the summary before a trim) passes
  // `beside`: its tokens and cost count, the step does not.
  function recordUsage(run, usage, beside) {
    const { session, settings } = run;
    if (!beside) run.step += 1;
    run.usage.input += usage.input;
    run.usage.output += usage.output;
    try {
      const cost = costOf(settings, usage);
      run.usage.cost += cost;
      if (typeof initializeAnalytics === 'function') initializeAnalytics().trackUsage(settings.model, usage.input, usage.output, true, 'automation', settings.providerKey, cost);
    } catch (_error) { /* accounting never breaks a run */ }
    Object.assign(session, { iterationCount: run.step, totalInputTokens: run.usage.input, totalOutputTokens: run.usage.output, totalCost: run.usage.cost });
  }

  const userMessage = (text) => ({ role: 'user', content: text });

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

  const api = { LIMITS, WINDOW_BY_PREFIX, SETTING_KEYS, contextWindow, loadSettings, missingKey, costOf, recordUsage, userMessage, imageRejection, reasoningRejection };
  root.FsbLoopProvider = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : self);
