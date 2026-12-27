/**
 * Loop provider for the autopilot's agent loop (ai/agent-loop-pi.js).
 *
 * What a run needs to know before its first step (loadSettings), the count of
 * each model call (recordUsage), the two provider refusals the loop can
 * answer by sending less, and what the free trial's own refusals mean
 * (trialRefusal). The model call itself is pi's: offscreen/pi-host.js.
 * One global: FsbLoopProvider.
 */
(function initLoopProvider(root) {
  'use strict';

  const cjs = (typeof module !== 'undefined' && module.exports && typeof require === 'function') ? require : null;
  const base = cjs ? cjs('./universal-provider.js') : root;
  const Context = cjs ? cjs('./loop-context.js') : root.FsbLoopContext;
  // The free trial: the provider of an install without a key of its own.
  if (!cjs && !root.FsbTrial && typeof importScripts === 'function') importScripts('utils/fsb-trial.js');
  const Trial = cjs ? cjs('../utils/fsb-trial.js') : root.FsbTrial;
  // The user's own keys, encrypted where they are saved.
  if (!cjs && !root.FsbProviderKeys && typeof importScripts === 'function') importScripts('utils/provider-keys.js');
  const Keys = cjs ? cjs('../utils/provider-keys.js') : root.FsbProviderKeys;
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
    ['claude-', 200000], ['gemini-', 1000000], ['deepseek-v4.1-flash', 262144]
  ];

  const SETTING_KEYS = [
    'provider', 'modelProvider', 'modelName', 'model',
    'apiKey', 'openaiApiKey', 'anthropicApiKey', 'geminiApiKey', 'openrouterApiKey', 'customApiKey', 'fsbTrialId',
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
    // An install that never chose runs on the free trial (utils/fsb-trial.js).
    const providerKey = own.providerKey || stored.modelProvider || stored.provider || Trial.PROVIDER;
    const trial = providerKey === Trial.PROVIDER;
    // The trial serves one model, whatever was saved for another provider.
    const model = trial ? Trial.CONTRACT.CHAT_MODEL
      : (own.model || stored.modelName || stored.model || (providerKey === 'lmstudio' ? '' : 'grok-4-1-fast'));
    if (providerKey === 'lmstudio' && !model) throw new Error('LM Studio model not configured. Select a discovered model in Settings.');
    if (trial) {
      // The trial's key is its trial ID, made here if the install has none yet.
      stored.fsbTrialId = await Trial.ensureId(chrome.storage.local);
      if (!stored.fsbTrialId) throw new Error('Complimentary Credits could not start in this browser. Add an API key of your own in settings.');
    }
    const storedMinutes = parseInt(stored.timeLimit, 10);
    let timeLimitMs = (storedMinutes > 0 ? storedMinutes : (providerKey === 'lmstudio' ? LIMITS.lmstudioMinutes : LIMITS.defaultMinutes)) * 60000;
    if (options && options.source === 'mcp') timeLimitMs = Math.min(timeLimitMs, LIMITS.mcpCapMs) - LIMITS.mcpReplyMarginMs;
    let earlier = '';
    if (session.conversationId) earlier = Context.earlierBlock(stored.fsbConversationMessages, session.conversationId, options && options.sessionId);
    const keyField = (providerConfigs()[providerKey] || {}).keyField;
    // Only the key this run calls with is decrypted.
    if (keyField) stored[keyField] = await Keys.open(keyField, stored[keyField]);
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
    // The free trial needs no key, so an install that never chose is not asked for one.
    const providerKey = stored.modelProvider || stored.provider || Trial.PROVIDER;
    const { keyField } = providerConfigs()[providerKey] || {};
    // A key that no longer opens is as good as none: it has to be entered again.
    return NAMES[providerKey] && keyField && !(await Keys.open(keyField, stored[keyField])) ? NAMES[providerKey] : '';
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

  // What the user is told when the free trial's server refuses a call.
  const TRIAL_SENTENCES = {
    trial_spent: 'Your Complimentary Credits are used up. Add an API key of your own in settings to keep going.',
    trial_expired: 'Your Complimentary Credits have expired. Add an API key of your own in settings to keep going.',
    trial_paused: 'Complimentary Credits are paused until next month. Add an API key of your own in settings to keep going now.',
    new_id_limit: 'No more Complimentary Credits can start on this network today. Try again tomorrow, or add an API key of your own in settings.',
    cooldown: 'Complimentary Credits are not available right now. Try again later, or add an API key of your own in settings.',
    busy: 'Complimentary Credits are busy right now. Wait a minute and try again.',
    request: 'Complimentary Credits could not take this request.',
    retry: 'The model behind Complimentary Credits did not answer. Try again.'
  };

  /**
   * A refusal of the free trial's server, read from a failed call's text:
   * { reason, text } with the words for the user, or null when the run is not
   * on the trial or the text names no refusal. A refusal that holds the trial
   * back (over, paused, a full day, not available) is kept in the stored state,
   * so the panel and the next start know it too.
   */
  async function trialRefusal(settings, text, nowMs) {
    if (!settings || settings.providerKey !== Trial.PROVIDER) return null;
    const reason = Trial.reasonIn(text);
    if (!reason) return null;
    const cls = Trial.classOf(reason);
    if (cls !== 'retry' && cls !== 'request' && cls !== 'silent') {
      try {
        const stored = (await chrome.storage.local.get([Trial.KEYS.state])) || {};
        const now = typeof nowMs === 'number' ? nowMs : Date.now();
        await chrome.storage.local.set({ [Trial.KEYS.state]: Trial.applyRefusal(stored[Trial.KEYS.state], reason, null, now) });
      } catch (_error) { /* the run's answer does not wait on storage */ }
    }
    const sentence = TRIAL_SENTENCES[reason]
      || (reason === 'busy' || reason === 'rate_limited' ? TRIAL_SENTENCES.busy : TRIAL_SENTENCES[cls])
      || TRIAL_SENTENCES.retry;
    return { reason, text: sentence };
  }

  // Asks the server how the trial stands and keeps the answer. Resolves to
  // { reply, state }: the server's reply (null without a trial ID, and while
  // Enterprise mode holds the autopilot: nothing is asked then) and the state
  // now stored. An answer that is no answer about the trial (the server away,
  // a busy minute) changes nothing.
  async function askTrial(nowMs) {
    const stored = (await chrome.storage.local.get([Trial.KEYS.id, Trial.KEYS.state])) || {};
    if ((root.FsbPlatform && root.FsbPlatform.held) || !Trial.isTrialId(stored[Trial.KEYS.id])) return { reply: null, state: Trial.normalizeState(stored[Trial.KEYS.state]) };
    const reply = await Trial.status({ trialId: stored[Trial.KEYS.id] });
    if (reply.ok !== true && Trial.classOf(reply.reason) !== 'over') return { reply, state: Trial.normalizeState(stored[Trial.KEYS.state]) };
    // Read again: a refusal of the run may have been kept meanwhile.
    const latest = (await chrome.storage.local.get([Trial.KEYS.state])) || {};
    const state = Trial.applyStatus(latest[Trial.KEYS.state], reply, typeof nowMs === 'number' ? nowMs : Date.now());
    await chrome.storage.local.set({ [Trial.KEYS.state]: state });
    return { reply, state };
  }

  /**
   * After a run on the free trial: ask the server how the trial stands and
   * keep the answer, so the panel's meter and the next start are current.
   * Resolves to the new state, or null when the run was not on the trial.
   */
  async function trialSettle(settings, nowMs) {
    if (!settings || settings.providerKey !== Trial.PROVIDER) return null;
    try {
      const asked = await askTrial(nowMs);
      return asked.reply === null ? null : asked.state;
    } catch (_error) {
      return null;
    }
  }

  /**
   * Why a task cannot start on the free trial: 'trial_spent' or
   * 'trial_expired' once the trial is over, else ''. The stored state says so
   * first, and costs no call while the trial runs. Before the user is told,
   * the server is asked once more, since it alone knows: its word counts, and
   * what is stored only where it gives none.
   */
  async function trialOver(nowMs) {
    let stored = {};
    try { stored = (await chrome.storage.local.get(['provider', 'modelProvider', Trial.KEYS.state])) || {}; } catch (_error) { return ''; }
    if ((stored.modelProvider || stored.provider || Trial.PROVIDER) !== Trial.PROVIDER) return '';
    const now = typeof nowMs === 'number' ? nowMs : Date.now();
    const before = Trial.view(stored[Trial.KEYS.state], now);
    if (!before.over) return '';
    let asked = null;
    try { asked = await askTrial(now); } catch (_error) { asked = null; }
    const reply = asked && asked.reply;
    if (reply && reply.ok === true) return Trial.CONTRACT.OVER_STATES.includes(reply.state) ? 'trial_' + reply.state : '';
    return before.reason;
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

  const api = { LIMITS, WINDOW_BY_PREFIX, SETTING_KEYS, TRIAL_SENTENCES, contextWindow, loadSettings, missingKey, trialRefusal, trialSettle, trialOver, costOf, recordUsage, userMessage, imageRejection, reasoningRejection };
  root.FsbLoopProvider = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : self);
