/**
 * The autopilot's agent loop, built on pi. background.js runs it for every task.
 *
 * The turns are pi's (@earendil-works/pi-agent-core, bundled into
 * dist/pi/agent.js): ask the model, run the calls one at a time, send the
 * results back. The model call itself runs in the offscreen document
 * (offscreen/pi-host.js, pi-ai) and streams back over a port; in Safari, which
 * has no such page, the same host runs in this worker. Retries, the three
 * wire formats, cache marks and reasoning replay are pi-ai's.
 *
 * FSB's rules sit on pi's hooks. A run ends with one terminal message, the
 * session fields the dashboard and the heartbeat read, and the MCP snapshot.
 *   beforeToolCall  after a call that is not "ok" the rest of the reply is
 *                   skipped; a completion claim can be held; no call starts
 *                   after the time limit
 *   finishTurn      notes, the step and time limits, the trim, the end
 *                   (before a trim drops anything, the model writes a summary
 *                   of what goes: summarise)
 *   the model call  output cap, the time limit, the request scrub, and the
 *                   wrap-up turn, where the model writes the report
 *
 * What pi adds for the bar on the page (utils/heads-up-controller.js): a
 * follow-up in the same conversation starts from the history the last run left
 * (ai/loop-session-store.js), a message sent while a task works reaches the
 * model after the calls in progress (steer; a closing call waits until the
 * model has read it), and calls that type wait while the user types there.
 *
 * A task spoken in voice mode (utils/voice-session.js) starts on its first
 * words. The rest arrives through heard(). Until the sentence is over, reads
 * and navigation run, everything else and a closing call wait, and a reply
 * with no call waits for more words.
 *
 * Loads ai/loop-context.js, ai/loop-provider.js, ai/loop-tools.js,
 * ai/loop-session-store.js and dist/pi/agent.js.
 * One global, assigned last so a failed load leaves no half-defined loop: FsbPiLoop.
 */
(function initPiLoop(root) {
  'use strict';

  const cjs = (typeof module !== 'undefined' && module.exports && typeof require === 'function') ? require : null;
  if (!cjs && typeof importScripts === 'function') {
    if (!root.FsbLoopContext) importScripts('ai/loop-context.js');
    if (!root.FsbLoopProvider) importScripts('ai/loop-provider.js');
    if (!root.FsbLoopTools) importScripts('ai/loop-tools.js');
    if (!root.FsbLoopSessionStore) importScripts('ai/loop-session-store.js');
    if (!root.FsbPi) importScripts('dist/pi/agent.js');
  }
  const Context = cjs ? cjs('./loop-context.js') : root.FsbLoopContext;
  const Provider = cjs ? cjs('./loop-provider.js') : root.FsbLoopProvider;
  const Tools = cjs ? cjs('./loop-tools.js') : root.FsbLoopTools;
  const Store = cjs ? cjs('./loop-session-store.js') : root.FsbLoopSessionStore;
  if (cjs && !root.FsbPi) cjs('../dist/pi/agent.js');
  const Pi = root.FsbPi;
  if (!Context || !Provider || !Tools || !Store || !Pi || typeof Pi.Agent !== 'function') throw new Error('agent-loop-pi: a loop module failed to load');

  // Provisional constants, kept in one place.
  const LIMITS = {
    wrapUpMs: 45000,               // time held back for the model's closing report
    wrapUpLocalMs: 300000,         // the same for LM Studio, where one call can take minutes
    wrapUpShare: 0.25,             // and never more than this share of the time limit
    retries: 3,                    // pi-ai's own retries of a 429, a 5xx or a dropped connection
    retryDelayMaxMs: 30000,
    callMs: 120000,                // one model call, before pi-ai gives up on it
    callLocalMs: 300000,
    summaryMs: 60000,              // the summary before a trim: the longest one call may take
    summaryLocalMs: 300000,        // the same for LM Studio
    summaryShare: 0.15,            // all summaries of a run together, as a share of its time limit
    summaryLeastMs: 15000,         // with less time than this for one, the trim goes without
    summaryMargin: 4096,           // tokens of the window a summary request leaves free, as pi-ai does before it lowers maxTokens
    titleTokens: 50,               // the short title of a long task
    titleMs: 8000,
    modelAskMs: 10000,             // the offscreen document names the model
    outputCapMax: 16384,           // the output cap may grow to this after a reply that used it all up on reasoning
    outsideEndMs: 8000,            // how long to wait for whoever ended the session to say so
    finalOverlayMs: 900,
    saveMs: 2000,                  // the longest the terminal message waits on saving the history
    speechMs: 30000,               // a sentence counts as over when nothing was heard of it for this long
    speechPollMs: 100
  };
  const REASONS = { step: 'iteration_limit_exceeded', time: 'time_limit_exceeded' };
  const BUSY_TEXT = 'Another task is already running in this tab. Stop it, or wait for it to finish, then try again.';
  // A closing call made before the model read the user's message (steer) is answered with this.
  const UNREAD_HOLD = 'not accepted yet: the user sent you a message while you were working. It follows these results. Read it, then end the run again if the task is still finished.';
  // A call that waited while the user wrote a message is answered with this.
  const STEERED_HOLD = 'not run: the user sent you a message while this call waited. It follows these results. Read it first.';
  // Reading the page settles a "sent, no change seen". A screenshot does not: it may never reach the model.
  const PAGE_READS = { read_page: 1, get_page_snapshot: 1, get_text: 1, get_attribute: 1, read_sheet: 1 };
  // The provider's own reasons for a refusal, as pi-ai records them (rawStopReason).
  const REFUSALS = /^(refusal|content_filter|SAFETY|RECITATION|PROHIBITED_CONTENT|BLOCKLIST|SPII|sensitive)$/;
  const NO_SETTINGS = { providerKey: '', model: '', timeLimitMs: 600000, windowTokens: 128000, outputCap: 4096, maxSteps: 1, capabilityTools: false, loginTools: false, earlier: '' };
  const END = { action: 'end' };
  const live = new Map();    // sessionId -> run, for steer()
  const early = new Map();   // sessionId -> messages for a run that is not live yet

  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  function log(level, text, data) {
    try { if (typeof automationLogger !== 'undefined' && automationLogger && typeof automationLogger[level] === 'function') automationLogger[level](text, data || {}); } catch (_error) { /* logging never breaks a run */ }
  }

  // ---- pi messages ---------------------------------------------------------
  const note = (text) => ({ role: 'user', content: [{ type: 'text', text }], timestamp: Date.now() });
  const textOf = (message) => (Array.isArray(message && message.content) ? message.content : []).filter((b) => b && b.type === 'text').map((b) => b.text).join('\n').trim();
  const callsOf = (message) => (Array.isArray(message && message.content) ? message.content : []).filter((b) => b && b.type === 'toolCall').map((b) => ({ id: b.id, name: b.name, args: b.arguments || {} }));
  const failedTurn = (message) => !!message && message.role === 'assistant' && (message.stopReason === 'error' || message.stopReason === 'aborted');
  // What a message weighs in a request: its role and content, image bytes left out.
  const slim = (messages) => messages.filter((m) => m.role !== 'system').map((m) => ({
    role: m.role, content: Array.isArray(m.content) ? m.content.map((b) => (b && b.type === 'image' ? { type: 'image' } : b)) : m.content
  }));
  const estimate = (messages) => Context.estimateTokens(slim(messages));
  function withoutImages(messages) {
    for (const m of messages) if (m.role === 'toolResult' && Array.isArray(m.content) && m.content.some((b) => b && b.type === 'image')) m.content = m.content.filter((b) => b && b.type !== 'image');
  }
  function withoutReasoning(run) {
    run.agent.state.messages = run.agent.state.messages.map((m) => (m.role === 'assistant' && Array.isArray(m.content) && m.content.some((b) => b && b.type === 'thinking')
      ? Object.assign({}, m, { content: m.content.filter((b) => !(b && b.type === 'thinking')) }) : m));
  }
  // The error or aborted reply that ended pi's run, taken off the history so the run can go on.
  function dropFailedTail(agent) {
    const messages = agent.state.messages;
    if (failedTurn(messages[messages.length - 1])) agent.state.messages = messages.slice(0, -1);
  }

  // The HTTP status in a provider error as pi-ai words it ("429: ...", "401 Incorrect API key").
  function statusOf(text) {
    const m = /^\s*(\d{3})\b/.exec(text) || /"code"\s*:\s*(\d{3})\b/.exec(text) || /\bstatus(?: code)?:?\s*(\d{3})\b/i.exec(text);
    return m ? Number(m[1]) : 0;
  }

  // ---- the run -------------------------------------------------------------
  // A run hears a stop from here on, so run() creates it before its first
  // await. What depends on the settings comes with configure().
  function createRun(sessionId, session, options) {
    const controller = new AbortController();
    session._stopAbortController = controller;   // cleanupSession aborts it, which is how a stop reaches the run
    const run = {
      sessionId, session, options,
      signal: controller.signal, tokenScale: 1,
      history: [],   // Tools.signIn writes its note here; each turn hands it to pi
      step: 0, shots: [], knownTabs: new Set(), notes: [],
      spawned: new Set(),   // tabs this run's own calls opened (loop-tools.js scope)
      failures: 0, tally: {}, debt: null, refusalAsked: false, lastUrl: '', lastLine: '', reason: '', persistedTab: session.tabId,
      usage: { input: 0, output: 0, cost: 0 }, ended: false,
      modelCalls: 0, metering: Promise.resolve(), accountClosed: false,   // for meter() and closeAccount()
      agent: null, model: null, batch: null, ending: null, limit: null, wrapping: null, report: '',
      // The conversation this run continues; MCP run_task runs have none.
      conversation: session.conversationId && options.source !== 'mcp' ? session.conversationId : null,
      earlier: null, saved: false,
      unread: new Set(),  // the user's messages (steer) pi has not yet put in the history
      spoken: null,       // the last message with words of an unfinished sentence (heard)
      begun: false,       // the first message is written: words that come now need one of their own
      titled: false,
      // Text the user gave besides this task: the tasks of the earlier runs in
      // the conversation and the messages sent while it works. A password field
      // takes these as well as the task (loop-tools.js dispatch).
      given: []
    };
    run.stopped = () => controller.signal.aborted || session.status !== 'running' || options.activeSessions.get(sessionId) !== session;
    run.tabBusy = (tabId) => tabBusy(options.activeSessions, tabId, sessionId);
    // The marker in session storage is how a restarted service worker learns
    // what this run was doing. Writes are queued so they land in order.
    let writes = Promise.resolve();
    const store = (work) => { writes = writes.then(work).catch(() => {}); return writes; };
    run.setInFlight = (action) => {
      session._inFlightAction = action;
      const marker = { sessionId, tabId: session.tabId, step: run.step + (action && action.phase === 'model' ? 1 : 0), action, at: Date.now() };
      return store(() => chrome.storage.session.set({ ['fsb_run_' + sessionId]: marker }));
    };
    run.clearMarker = () => store(() => chrome.storage.session.remove('fsb_run_' + sessionId));
    // Whoever takes the session away mid-run (a user stop, a closed tab) sends
    // the terminal message. The lifecycle bus says whether one was sent.
    const bus = root.fsbAutomationLifecycleBus && root.fsbAutomationLifecycleBus.addEventListener ? root.fsbAutomationLifecycleBus : null;
    let heard = null;
    const listen = (event) => {
      if (run.ended || !event || !event.detail || event.detail.sessionId !== sessionId) return;
      run.terminalSeen = true;
      controller.abort();   // whatever the run is waiting on, it is over
      if (heard) heard();
    };
    for (const name of ['automationComplete', 'automationError']) if (bus) bus.addEventListener(name, listen);
    run.unwatch = () => { for (const name of ['automationComplete', 'automationError']) if (bus) bus.removeEventListener(name, listen); };
    run.terminalFromElsewhere = (ms) => new Promise((resolve) => {
      if (run.terminalSeen || !bus) return resolve(true);   // with no bus there is no way to tell
      const timer = setTimeout(() => resolve(false), ms);
      heard = () => { clearTimeout(timer); resolve(true); };
    });
    return run;
  }

  // The tools, the prompt and the limits, once the settings are loaded and the
  // model is known. `model` is null for a run that will not start.
  function configure(run, settings, model) {
    const { session } = run;
    const now = Math.min(Date.now(), session.startTime || Date.now());   // the limit runs from when the session was created
    const reserve = Math.min(settings.providerKey === 'lmstudio' ? LIMITS.wrapUpLocalMs : LIMITS.wrapUpMs, Math.floor(settings.timeLimitMs * LIMITS.wrapUpShare));
    // The free trial's model reads text only, so no screenshot is sent to be
    // refused. Settled before the tools are listed, so that the screenshot
    // tool is not offered to it (`images`).
    if (model && settings.providerKey === 'fsb' && Array.isArray(model.input) && model.input.indexOf('image') === -1) run.noImages = true;
    // `watched`: a run started from the bar, whose tabs the harness brings forward (loop-tools.js WATCHED_TEXT).
    const tools = Tools.project({ capabilities: settings.capabilityTools, logins: settings.loginTools, watched: !(run.options && run.options.source === 'mcp'), images: !run.noImages, spoken: !!session.voice });
    const system = Context.systemPrompt({ capabilities: settings.capabilityTools, logins: settings.loginTools, voice: !!session.voice });
    const budget = Context.budget(settings.windowTokens, Context.estimateTokens(system) + Context.estimateTokens(tools), settings.outputCap);
    Object.assign(run, {
      settings, tools, system, budget,
      declared: new Set(tools.map((tool) => tool.name)),
      hardDeadline: now + settings.timeLimitMs,
      deadline: now + settings.timeLimitMs - reserve,   // normal steps stop here; the report may run to hardDeadline
      resultChars: budget.resultChars, outputCap: settings.outputCap,
      summaryLeft: Math.floor(settings.timeLimitMs * LIMITS.summaryShare)   // time the summaries before a trim may still take
    });
  }

  function overlay(run, phase, detail) {
    const { session, options, settings } = run;
    if (typeof options.sendSessionStatus !== 'function' || typeof session.tabId !== 'number') return;
    const step = Math.max(1, Math.min(phase === 'acting' ? run.step : run.step + 1, settings.maxSteps));
    try {
      Promise.resolve(options.sendSessionStatus(session.tabId, {
        sessionId: run.sessionId, phase, taskName: session.task, taskSummary: session.taskSummary || null,
        iteration: step, maxIterations: settings.maxSteps, statusText: 'Step ' + step + '/' + settings.maxSteps + ': ' + detail, visualReason: detail,
        animatedHighlights: session.animatedActionHighlights,
        progress: { mode: 'indeterminate', label: phase === 'thinking' ? 'Planning' : null, eta: null }
      })).catch(() => {});
    } catch (_error) { /* the overlay is presentation only */ }
  }

  // ---- what the task used ----------------------------------------------------
  // FSB's own count of a task's tokens (utils/session-accounting.js), which it
  // keeps by task. Every model call is one entry, a summary before a trim as
  // well. A call that broke off has tokens nobody reported, so it goes in
  // without a number and the task is then estimated. A call the provider
  // refused with an HTTP error used none.
  const accountOf = (run) => 'autopilot:' + run.sessionId;
  function meter(run, reply) {
    const tokens = root.fsbTaskTokens;
    if (!tokens || (failedTurn(reply) && statusOf(String(reply.errorMessage || '')) >= 400)) return;
    const u = (!failedTurn(reply) && reply && reply.usage) || {};
    const total = (u.input || 0) + (u.cacheRead || 0) + (u.cacheWrite || 0) + (u.output || 0);
    run.modelCalls += 1;
    // 'pi': its usage has one shape for every provider, already added up here.
    const counted = tokens.response(run.sessionId, run.modelCalls, 'pi', total ? { usage: { totalTokens: total, cachedReadTokens: u.cacheRead || 0 } } : {});
    run.metering = Promise.all([run.metering, counted]).catch(() => {});
  }

  // The run is over, and its count becomes the task's token report. Once for
  // each run, however it ended: a stop and a closed tab end it without
  // finalize(). A call the stop broke off is in the count without a number.
  async function closeAccount(run) {
    if (run.accountClosed || !root.fsbTaskTokens || !run.modelCalls) return;
    run.accountClosed = true;
    await run.metering;
    await root.fsbTaskTokens.finishAutopilot(run.sessionId, run.modelCalls);
  }

  // ---- endings -------------------------------------------------------------
  /**
   * Ends the run: records the outcome on the session, writes the result to the
   * conversation log, sends the one terminal message and cleans up.
   */
  async function finalize(run, end) {
    if (run.ended || run.terminalSeen) return;   // one terminal message per run, whoever sends it
    run.ended = true;
    const { session, sessionId, options } = run;
    const text = Context.resultText(end);
    const failed = end.outcome === 'error';
    // Fixed labels for FSB's failure diagnostics (utils/failure-classifier.js). A tab that is busy is a refusal, not a failure.
    if (failed && end.reason !== 'tab_busy' && root.FsbFailureClassifier) root.FsbFailureClassifier.terminal(end.stage || 'task', end.status, (session.actionHistory || []).length > 0);
    const stopped = end.outcome === 'stopped';
    const details = { outcome: end.outcome, reason: end.reason || null, summary: end.summary || null, blocker: end.blocker || null, nextStep: end.nextStep || null, result: text, error: failed ? text : null };
    Object.assign(session, {
      status: end.outcome === 'success' ? 'completed' : end.outcome, outcome: failed ? 'failure' : end.outcome, outcomeDetails: details,
      result: end.summary || text, completionMessage: failed ? null : text, error: failed ? text : null,
      _stopAbortController: null, _inFlightAction: null   // our own cleanup below must not read as a stop
    });
    log('info', 'Pi loop ended', { sessionId, outcome: end.outcome, reason: end.reason || null, steps: run.step, inputTokens: run.usage.input, outputTokens: run.usage.output });
    // A run on the free trial moved its meter: the panel and the next start read it from storage.
    // One the trial was paused for may have moved nothing, but only the server knows whether that
    // pause ends with the day or with the month.
    if ((run.modelCalls || end.reason === 'trial_paused') && typeof Provider.trialSettle === 'function') Provider.trialSettle(run.settings).catch(() => {});
    try {
      if (typeof automationLogger !== 'undefined' && automationLogger.saveSession) {
        automationLogger.logSessionEnd(sessionId, session.status, (session.actionHistory || []).length, Date.now() - (session.startTime || Date.now()));
        automationLogger.saveSession(sessionId, session);
      }
    } catch (_error) { /* non-fatal */ }
    try {
      if (stopped && typeof options.endSessionOverlays === 'function') await options.endSessionOverlays(session, 'safety');
      if (typeof options.persistSession === 'function') await options.persistSession(sessionId, session);
      if (typeof root.fsbPersistTerminalMessageToConversation === 'function' && session.conversationId) {
        await root.fsbPersistTerminalMessageToConversation(session.conversationId, sessionId, text);
      }
    } catch (_error) { /* the terminal message below must still go out */ }
    await keep(run);   // before the terminal message: a queued follow-up starts as soon as it arrives
    // The user's messages the model never read: the run failed, or was closed,
    // before its next turn. They go back with the terminal message, and the
    // bar puts them back in its text box.
    const unread = handBack(run);
    try {
      const sent = root.fsbBroadcastAutomationLifecycle(Object.assign({
        action: failed ? 'automationError' : 'automationComplete',
        sessionId, tabId: typeof session.tabId === 'number' ? session.tabId : null,
        conversationId: session.conversationId || null, historySessionId: session.historySessionId || sessionId,
        result: text, partial: end.outcome === 'partial' || stopped, stopped,
        error: details.error, reason: details.reason, outcome: end.outcome, blocker: details.blocker, nextStep: details.nextStep,
        outcomeDetails: details, task: session.task
      }, unread.length ? { unread } : {}));
      if (sent && typeof sent.catch === 'function') sent.catch(() => {});
    } catch (error) { log('warn', 'Pi loop could not send its terminal message', { sessionId, error: error && error.message }); }
    await closeAccount(run);
    await sleep(LIMITS.finalOverlayMs);   // let the final overlay state render before cleanup clears it
    await Tools.endRecording(sessionId);   // after that final frame (cleanupSession repeats this)
    try { if (typeof options.cleanupSession === 'function') await options.cleanupSession(sessionId, end.keepOverlay ? { preserveFinalOverlay: true } : undefined); } catch (_error) { /* non-fatal */ }
  }

  // The texts of the user's messages the model never read, handed over once.
  // The words of a spoken task are the task itself, which the bar has.
  function handBack(run) {
    const texts = Array.from(run.unread).filter((message) => !message.spoken).map(textOf);
    run.unread.clear();
    return texts;
  }

  // Saves what this run leaves for the next task in its conversation, once.
  async function keep(run) {
    if (run.session.quiet) return;   // it began on words that were not meant for FSB
    if (!run.conversation || !run.agent || run.saved) return;   // not run.kept: that is the answer Context.keepAnswer holds
    run.saved = true;
    try { await Promise.race([Store.save(run.conversation, run.agent.state.messages), sleep(LIMITS.saveMs)]); } catch (_error) { /* the next task starts without it */ }
  }

  // ---- the model call ------------------------------------------------------
  // Every secret FSB filled in any tab is hidden from the request as it
  // leaves (vault/secret-registry.js). The system message (the prompt and the
  // tool schemas) stays as it is. A scrub that throws stops the request.
  function scrubbed(request) {
    const secrets = root.fsbSecretRegistry;
    const all = request.context && Array.isArray(request.context.messages) ? request.context.messages : [];
    if (!secrets) return request;
    const head = all.filter((m) => m && m.role === 'system');
    const messages = all.filter((m) => !(m && m.role === 'system'));
    let clean = messages;
    if (typeof secrets.scrubRequest === 'function') clean = secrets.scrubRequest({ messages }).messages;
    else if (typeof secrets.scrub === 'function') clean = secrets.scrub(null, messages);
    return clean === messages ? request : Object.assign({}, request, { context: Object.assign({}, request.context, { messages: head.concat(clean) }) });
  }

  // Where a model call goes: Chrome's offscreen document, over a runtime port.
  // A browser without such a page (Safari) has the host in this worker, where
  // its build loads it, and the two ends are joined here (utils/port-pair.js).
  const connect = () => {
    const host = root.FsbPortPair && root.FsbPiHost;
    if (host) {
      const [mine, theirs] = root.FsbPortPair.create(Pi.PORT_NAME);
      host.serve(theirs);
      return mine;
    }
    const caps = root.FsbPlatform && root.FsbPlatform.caps;
    if (caps && caps.offscreen === false) throw new Error('The autopilot did not load. Reload FSB and try again.');
    return chrome.runtime.connect({ name: Pi.PORT_NAME });
  };
  const viaPort = Pi.portStreamFn({ connect, prepare: scrubbed });

  // What every model call asks of pi-ai besides the messages.
  function callOptions({ providerKey, model }, signal, maxTokens) {
    const options = {
      signal, maxTokens,
      maxRetries: LIMITS.retries, maxRetryDelayMs: LIMITS.retryDelayMaxMs, timeoutMs: providerKey === 'lmstudio' ? LIMITS.callLocalMs : LIMITS.callMs
    };
    // Temperature 0, but none for Claude, which answers one with a 400 from
    // Opus 4.7 on, nor for OpenAI's reasoning models, which do the same.
    // pi-ai drops it only for the Claude models its table marks.
    const refuses = providerKey === 'anthropic' || (providerKey === 'openai' && /^(gpt-[5-9](?:$|[.-])|gpt-daybreak-|o\d+(?:$|[.-]))/i.test(String(model)));
    if (!refuses) options.temperature = 0;
    return options;
  }

  // Pi's stream function for this run: the port to the offscreen document,
  // with the run's output cap, its time limit and, on the last turn, no tools.
  function streamFor(run) {
    return function stream(model, context, options) {
      run.setInFlight({ phase: 'model' });
      overlay(run, 'thinking', run.wrapping ? 'Writing the report' : (run.lastLine || 'Planning the next step'));
      const controller = new AbortController();
      const outer = options && options.signal;
      const cancel = () => controller.abort();
      if (outer && outer.aborted) controller.abort(); else if (outer) outer.addEventListener('abort', cancel, { once: true });
      // The time limit ends a call that is still running, and a call with no
      // time left is never sent. Before the report it is the step deadline,
      // and the run goes on to the report.
      const expire = () => { if (!run.wrapping) run.limit = 'time'; controller.abort(); };
      const left = run.deadline - Date.now();
      if (left <= 0) expire();
      const timer = left > 0 ? setTimeout(expire, left) : null;
      const extra = callOptions(run.settings, controller.signal, run.outputCap);
      if (run.wrapping) extra.toolChoice = 'none';
      const events = viaPort(model, context, Object.assign({}, options, extra));
      const settle = () => { clearTimeout(timer); if (outer) outer.removeEventListener('abort', cancel); };
      events.result().then(settle, settle);
      return events;
    };
  }

  /**
   * The model's summary of what a trim is about to drop (Context.trim), or ''
   * when there is none: the trim then goes on as it does without one. Nothing
   * that goes wrong here ends the run. One call with no tools, on its own
   * short prompt and with no cache write, limited in time each and all
   * together, so a slow local model gets one and then plain trims. Its tokens
   * and cost count; it is not a step.
   */
  async function summarise(run, history) {
    const { settings, budget } = run;
    const local = settings.providerKey === 'lmstudio';
    const ms = Math.min(local ? LIMITS.summaryLocalMs : LIMITS.summaryMs, run.summaryLeft, run.deadline - Date.now());
    if (!budget.summaryTokens || ms < LIMITS.summaryLeastMs) return '';
    const startedAt = Date.now();
    const controller = new AbortController();
    const cancel = () => controller.abort();
    let timer = null;
    let result = { text: '', refused: 'it did not fit the window' };
    let usage = {};
    try {
      // The summary, and twice the room a reply of the run gets, since a model that still reasons spends output on
      // that first. Never more than the model may write.
      const maxTokens = run.capFixed ? run.outputCap : Math.min(run.model.maxTokens || Infinity, budget.summaryTokens + 2 * run.outputCap);
      const chars = Math.floor((settings.windowTokens - maxTokens - LIMITS.summaryMargin) / run.tokenScale) * 4;
      const request = Context.summaryRequest(history, { task: run.session.task, tokens: budget.summaryTokens, chars });
      if (request) {
        run.setInFlight({ phase: 'model' });
        overlay(run, 'thinking', 'Summarising earlier steps');
        run.signal.addEventListener('abort', cancel, { once: true });
        if (run.signal.aborted) cancel();
        timer = setTimeout(cancel, ms);
        if (typeof root.ensureLatticeOffscreen === 'function') await root.ensureLatticeOffscreen();
        const context = Pi.normalizeContext({ systemPrompt: request.system, messages: [note(request.text)] });
        // No reasoning, where the model can go without. Found live: at the provider's default, 3 of 15 summaries spent
        // their whole allowance on it and were lost. Without it each took 2 to 5 seconds.
        const reply = await viaPort(run.model, context, Object.assign(callOptions(settings, controller.signal, maxTokens), { apiKey: run.apiKey, sessionId: run.sessionId, cacheRetention: 'none', reasoning: 'off' })).result();
        meter(run, reply);
        usage = (reply && reply.usage) || {};
        result = Context.readSummary(reply, budget.summaryTokens, request.text);
      }
    } catch (error) {
      result = { text: '', refused: (error && error.message) || String(error) };
    } finally {
      clearTimeout(timer);
      run.signal.removeEventListener('abort', cancel);
      run.summaryLeft -= Date.now() - startedAt;
    }
    const input = (usage.input || 0) + (usage.cacheRead || 0) + (usage.cacheWrite || 0);
    if (input || usage.output) Provider.recordUsage(run, { input, output: usage.output || 0, cost: usage.cost }, true);
    if (!run.stopped()) {
      log(result.text ? 'info' : 'warn', result.text ? 'Pi loop summarised earlier steps' : 'Pi loop trims without a summary', {
        sessionId: run.sessionId, step: run.step, ms: Date.now() - startedAt, inputTokens: input, outputTokens: usage.output || 0,
        chars: result.text.length, invented: result.invented || 0, reason: result.text ? null : Context.clip(result.refused, 200)
      });
    }
    return result.text;
  }

  // What the provider said, without the JSON pi-ai quotes it in: "401: invalid x-api-key".
  function plainly(text) {
    const at = text.search(/[{"]/);
    let said = null;
    try { said = at < 0 ? null : JSON.parse(text.slice(at)); } catch (_error) { /* not quoted */ }
    while (said && typeof said === 'object') said = said.error || said.message;
    const status = statusOf(text);
    return typeof said === 'string' && said ? (status ? status + ': ' : '') + said : text;
  }

  /**
   * One model call with no tools and no run of its own: the control panel's
   * connection test, and the short title of a long task. It goes the way a
   * run's calls go: the model the offscreen document resolves, its port, and
   * the scrub of filled secrets. One attempt, so an answer or a refusal comes
   * back at once. It never throws.
   * @param {Object} want - { providerKey, model, endpoint, apiKey, system, text,
   *   maxTokens, ms, signal, resolved }. `endpoint` is the user's own address,
   *   for LM Studio and custom. `resolved` is the model of a run already going.
   *   `reasoning: 'off'` asks for none. `firstWords` takes the first piece of a
   *   reply as the answer and drops the rest.
   * @returns {Promise<{ok: boolean, text: string, error: string, status: number, timedOut: boolean, input: number, output: number, cost: ?Object}>}
   *   `input`, `output` and `cost` are what FsbLoopProvider counts (costOf).
   */
  async function ask(want) {
    const answer = { ok: false, text: '', error: '', status: 0, timedOut: false, input: 0, output: 0, cost: null };
    const controller = new AbortController();
    const cancel = () => controller.abort();
    if (want.signal) want.signal.addEventListener('abort', cancel, { once: true });
    if (want.signal && want.signal.aborted) cancel();
    const timer = setTimeout(() => { answer.timedOut = true; cancel(); }, want.ms);
    try {
      const model = want.resolved || await resolveModel(want);
      if (want.resolved && typeof root.ensureLatticeOffscreen === 'function') await root.ensureLatticeOffscreen();
      const options = Object.assign(callOptions(want, controller.signal, want.maxTokens), { apiKey: want.apiKey || '', maxRetries: 0, cacheRetention: 'none' }, want.reasoning ? { reasoning: want.reasoning } : {});
      const events = viaPort(model, Pi.normalizeContext({ systemPrompt: want.system || '', messages: [note(want.text)] }), options);
      if (want.firstWords) {
        for await (const event of events) if (/_delta$/.test(event.type) && event.delta) { answer.ok = true; cancel(); return answer; }
      }
      const reply = await events.result();
      const usage = reply.usage || {};
      answer.input = (usage.input || 0) + (usage.cacheRead || 0) + (usage.cacheWrite || 0);
      answer.output = usage.output || 0;
      if (answer.input || answer.output) answer.cost = usage.cost || null;
      if (failedTurn(reply)) throw new Error(reply.errorMessage || 'the provider returned no reply');
      return Object.assign(answer, { ok: true, text: textOf(reply) });
    } catch (error) {
      const text = String((error && error.message) || error);
      return Object.assign(answer, { status: statusOf(text), error: answer.timedOut ? 'The provider did not answer within ' + Math.round(want.ms / 1000) + ' seconds.' : plainly(text) });
    } finally {
      clearTimeout(timer);
      if (want.signal) want.signal.removeEventListener('abort', cancel);
    }
  }

  /**
   * The short title the pill on the page shows for a long task. It runs beside
   * the task and never holds it up: without a title the pill shows the task
   * itself. Its tokens and cost count for the run; it is not a step.
   */
  async function titleFor(run) {
    const { session, settings } = run;
    const task = String(session.task || '').replace(/\s+/g, ' ').trim();
    if (task.length <= 40) return;
    // A local reasoning model can spend all of so small an allowance on its reasoning.
    if (settings.providerKey === 'lmstudio') { session.taskSummary = task.length <= 60 ? task : task.slice(0, 57).trimEnd() + '...'; return; }
    const reply = await ask({
      providerKey: settings.providerKey, model: settings.model, resolved: run.model, apiKey: run.apiKey, reasoning: 'off',
      system: 'Summarize this browser automation task in under 10 words. Return only the summary, nothing else.', text: task,
      maxTokens: LIMITS.titleTokens, ms: LIMITS.titleMs, signal: run.signal
    });
    if (reply.input || reply.output) Provider.recordUsage(run, reply, true);
    if (reply.input || reply.output) meter(run, { usage: { input: reply.input, output: reply.output } });
    if (reply.text) session.taskSummary = reply.text.length <= 60 ? reply.text : reply.text.slice(0, 40);
    else if (!run.stopped()) log('debug', 'Pi loop has no title for the task', { sessionId: run.sessionId, timedOut: reply.timedOut, status: reply.status });
  }

  // Once, beside the run, when the whole task is known.
  function title(run) {
    if (run.titled || speaking(run)) return;
    run.titled = true;
    titleFor(run).catch(() => {});
  }

  // Decides what a provider error means: { retry }, { failed: text, status }, { refused: text }.
  async function recover(run, message) {
    const text = String(message.errorMessage || 'the provider returned no reply');
    const status = statusOf(text);
    const error = { status, message: text, providerError: text };
    if (REFUSALS.test(String(message.rawStopReason || '')) || /prompt blocked/i.test(text)) return { refused: textOf(message) || text };
    // The free trial's server says in its own words why it refused (utils/fsb-trial.js).
    const trial = await Provider.trialRefusal(run.settings, text);
    if (trial) return { failed: trial.text, status, reason: trial.reason };
    if (status === 401 || status === 403) return { failed: 'API key invalid or expired. Please check your API key in settings.', status };
    const messages = run.agent.state.messages;
    const sentImages = messages.some((m) => m.role === 'toolResult' && Array.isArray(m.content) && m.content.some((b) => b && b.type === 'image'));
    if (sentImages && Provider.imageRejection(error)) {
      for (const shot of run.shots) shot.data = null;                // retry without images, and take no more
      run.noImages = true;
      withoutImages(messages);
      withoutReasoning(run);
      run.agent.steer(note(Context.NOTES.noImages));
      return { retry: true };
    }
    if (!run.reasoningDropped && Provider.reasoningRejection(error)) {
      run.reasoningDropped = true;
      withoutReasoning(run);
      return { retry: true };
    }
    if (status === 400 && run.outputCap > run.settings.outputCap) { run.outputCap = run.settings.outputCap; run.capFixed = true; return { retry: true }; }   // the raised cap may be what was rejected
    if (!run.overflowTrimmed && (status === 400 || status === 413) && /context|too long|too many tokens|token limit|exceeds/i.test(text)) {
      run.overflowTrimmed = true;                                    // the history was larger than estimated: shorten hard, once
      if (await fit(run, null, true)) return { retry: true };
    }
    if (status === 400 || status === 404 || status === 413 || status === 422) return { failed: 'API rejected request (' + status + '): ' + Context.clip(text, 300), status };
    if (status === 429) return { failed: 'The model provider is rate limiting this key. The run stopped after ' + (LIMITS.retries + 1) + ' attempts. Wait a minute and try again.', status };
    return { failed: 'API call failed: ' + text, status };
  }

  // ---- counters: notes for the model, never a stop --------------------------
  // `failures` is the run of failed calls in a row; any ok ends it. `tally` is
  // kept per page address: how often each exact call went out with no
  // confirmed effect. A confirmed effect clears that call's entry. A call
  // that succeeds and keeps returning the same thing is counted as well
  // (Context.sameResult).
  function count(run, call, outcome, text) {
    const steps = Context.LIMITS.noteSteps;
    const last = steps[steps.length - 1];
    const label = Context.toolLabel(call.name, call.args);
    const bucket = run.tally[run.lastUrl] || (run.tally[run.lastUrl] = {});
    const key = call.name + ' ' + Context.clip(JSON.stringify(Context.bare(call.args)), 200);
    const same = Context.sameResult(run, run.lastUrl, call, text);
    if (outcome.kind === 'ok') {
      run.failures = 0;
      if (outcome !== Tools.OUTCOME.unchecked) delete bucket[key];
      if (same.note) run.notes.push(same.note);
      if (same.count === last) log('warn', 'would_stop', { sessionId: run.sessionId, counter: 'same_result', count: same.count, step: run.step, action: label, url: run.lastUrl });
      return;
    }
    const entry = bucket[key] || (bucket[key] = { count: 0, label });
    entry.count += 1;
    const repeated = steps.indexOf(entry.count) >= 0;
    if (repeated) run.notes.push(Context.NOTES.repeats(entry.count, '"' + label + '"'));
    if (entry.count === last) log('warn', 'would_stop', { sessionId: run.sessionId, counter: 'repeats', count: entry.count, step: run.step, action: label, url: run.lastUrl });
    if (outcome.kind !== 'failed' && outcome.kind !== 'undelivered') return;
    run.failures += 1;
    if (steps.indexOf(run.failures) >= 0 && !repeated) run.notes.push(Context.NOTES.failures(run.failures));
    if (run.failures === last) log('warn', 'would_stop', { sessionId: run.sessionId, counter: 'failures', count: run.failures, step: run.step, action: label, url: run.lastUrl });
  }

  const tried = (run) => Object.keys(run.tally[run.lastUrl] || {}).map((key) => run.tally[run.lastUrl][key]).filter((entry) => entry.count > 1).map((entry) => entry.label + ' (' + entry.count + ' times)');

  // ---- a sentence that is not over ------------------------------------------
  // Whether the user is still saying the task. One that nothing was heard of
  // for a while counts as over: the end of it may never come.
  function speaking(run) {
    const voice = run.session.voice;
    return !!voice && voice.open === true && Date.now() - voice.at < LIMITS.speechMs;
  }

  // Waits for the end of the sentence, or with `any` for its next words. The
  // user takes that time, so it does not count against the run's.
  async function untilSaid(run, any) {
    const from = Date.now();
    while (speaking(run) && !run.stopped() && !(any && run.unread.size)) await sleep(LIMITS.speechPollMs);
    if (Date.now() > from) Tools.giveBack(run, Date.now() - from);
  }

  // Words the model has not read yet: what it wrote before them may be wrong now.
  const unheard = (run) => !!run.spoken && run.unread.has(run.spoken);

  // ---- the hooks -------------------------------------------------------------
  // One page tool.
  async function act(run, call) {
    const batch = run.batch;
    // While the user types in the bar on the page, a call that types waits: the
    // two would mix (utils/heads-up-controller.js).
    const bar = Tools.isRead(call.name) ? null : root.fsbHeadsUp;
    if (bar) {
      const waited = await bar.hold({ tabId: run.session.tabId, keyboard: Tools.usesKeyboard(call.name), stopped: () => run.stopped() });
      Tools.giveBack(run, waited);
      if (waited && run.unread.size) {
        batch.halted = Context.NOTES.skipped;
        return { content: [{ type: 'text', text: STEERED_HOLD }], details: { outcome: 'held' }, isError: true };
      }
    }
    const tokens = root.fsbTaskTokens;
    const counted = tokens ? await tokens.begin({ scope: accountOf(run), explicit: true, client: 'Autopilot', callId: call.id, tool: call.name, args: call.args }) : null;
    let result = null;
    try { result = await Tools.execute(run, call); } finally { if (counted) await tokens.end(counted, { text: result ? result.text : '' }); }
    if (bar) bar.settled(run.session.tabId);
    if (result.stopped) { batch.halted = Context.NOTES.skipped; return { content: [{ type: 'text', text: result.text }], details: { stopped: true }, isError: true }; }
    count(run, call, result.outcome, result.text);
    const kind = result.outcome.kind;
    if (kind === 'ok' && PAGE_READS[call.name] && run.debt) { run.debt = null; batch.paid = true; }
    if (kind === 'sent' || kind === 'unknown') run.debt = '"' + Context.toolLabel(call.name, call.args) + '" was sent and its effect was not seen.';
    if (kind !== 'ok') batch.halted = Context.NOTES.skipped;
    const content = [{ type: 'text', text: result.text }];
    const shot = call.name === 'capture_screenshot' ? run.shots.find((s) => s.callId === call.id && s.data) : null;
    if (shot) content.push({ type: 'image', data: shot.data, mimeType: shot.mimeType });
    return { content, details: { outcome: kind, url: run.lastUrl }, isError: result.isError };   // the address is for the summary before a trim
  }

  // FSB's tools as pi tools. The three closing tools only end the run:
  // beforeCall decides whether a claim is accepted.
  function piTools(run) {
    const closed = async () => ({ content: [{ type: 'text', text: 'Accepted. The run ends here.' }], details: { ending: true } });
    return run.tools.map((tool) => ({
      name: tool.name, label: tool.name, description: tool.description, parameters: tool.inputSchema,
      execute: Tools.isTerminal(tool.name) ? closed : (id, args) => act(run, { id, name: tool.name, args: args || {} })
    }));
  }

  // Before each call of a reply, in order.
  async function beforeCall(run, hook) {
    const notes = Context.NOTES;
    const batch = run.batch;
    const call = { id: hook.toolCall.id, name: hook.toolCall.name, args: hook.args || {} };
    if (run.ending || run.wrapping || !batch) return { block: true, reason: notes.skipped };   // the run is over
    if (batch.halted) return { block: true, reason: batch.halted };
    if (run.session.voice && !Tools.isEarly(call.name)) {
      await untilSaid(run);
      if (run.stopped()) { batch.halted = notes.skipped; return { block: true, reason: notes.skipped }; }
      if (unheard(run) && !Tools.isTerminal(call.name)) { batch.halted = notes.skipped; return { block: true, reason: STEERED_HOLD }; }
    }
    if (Tools.isTerminal(call.name)) {
      // A message from the user that arrived while this reply was on its way
      // is read first. pi's loop ends a turn that closes the run without
      // reading its queue, so an accepted call here would lose it.
      if (run.unread.size) { batch.halted = notes.skipped; return { block: true, reason: UNREAD_HOLD }; }
      // A completion claim written before the model saw the page, or one whose summary reports a refusal, is asked for again.
      // So is the closing call of a spoken task with more text beside it than in it.
      const spoken = !!run.session.voice;
      const beside = textOf(hook.assistantMessage);   // this turn's text is not kept until it ends
      const held = (call.name !== 'complete_task' ? null : (run.debt ? notes.claimHeld(run.debt) : (batch.owed && batch.paid ? notes.claimAfterRead : Context.refusalHold(run, call))))
        || (spoken ? Context.besideHold(run, call, beside) : null);
      if (held) { batch.halted = notes.skipped; return { block: true, reason: held }; }
      run.ending = Context.endingFor(call, beside, run.kept, spoken);
      return undefined;
    }
    if (run.stopped()) { batch.halted = notes.skipped; return { block: true, reason: notes.skipped }; }
    if (Date.now() >= run.deadline) { batch.halted = notes.outOfTime; return { block: true, reason: notes.outOfTime }; }
    overlay(run, 'acting', Tools.statusLine(run, textOf(hook.assistantMessage), [call]));
    return undefined;
  }

  // Pi's events: each reply is counted, and a call that failed before it ran
  // (an unknown tool, arguments that do not fit) halts the rest of the reply.
  function onEvent(run, event) {
    if (event.type === 'message_end' && event.message && event.message.role === 'user') run.unread.delete(event.message);   // in the history now
    if (event.type === 'message_end' && event.message && event.message.role === 'assistant' && !failedTurn(event.message)) {
      const message = event.message;
      // A reply cut off at the output limit runs none of its calls: pi fails them itself, and finishTurn words their results.
      run.batch = { owed: !!run.debt, paid: false, halted: null };
      const u = message.usage || {};
      const input = (u.input || 0) + (u.cacheRead || 0) + (u.cacheWrite || 0);
      // Tokens are estimated from characters. The provider's own count corrects the estimate (images aside).
      if (input > 0 && !run.shots.some((shot) => shot.data)) run.tokenScale = Math.max(1, input / (run.budget.headTokens + estimate(run.agent.state.messages.slice(0, -1))));
      Provider.recordUsage(run, { input, output: u.output || 0, cost: u.cost });
    }
    if (event.type === 'message_end' && event.message && event.message.role === 'assistant') meter(run, event.message);
    if (event.type === 'tool_execution_end' && event.isError && run.batch && !run.batch.halted) {
      run.batch.halted = Context.NOTES.skipped;
      if (!run.ending && !run.wrapping) Tools.noteRefusal(run, event.toolName);
    }
  }

  // What changed while the model was not looking: the address, new tabs.
  async function observe(run) {
    const notes = [];
    const tab = await Tools.tabInfo(run.session.tabId);
    if (tab && tab.url && run.lastUrl && tab.url !== run.lastUrl) notes.push(Context.NOTES.redirect(tab.url));
    if (tab && tab.url) run.lastUrl = tab.url;
    for (const opened of await Tools.newTabs(run)) notes.push(Context.NOTES.newTab(opened));
    return notes;
  }

  /**
   * Shortens old tool results once the history passes its share of the
   * window (Context.trim). The history is changed in place, in pi's list and
   * in the turn's, so later requests extend the shortened one. Before that the
   * model is given what is about to go and writes a summary (summarise), which
   * the trim note carries. A newer summary replaces the one before it.
   * `hard` halves the history, after a provider said it was too long or sent
   * nothing back: it is refusing already, so no summary is asked of it.
   */
  async function fit(run, turn, hard) {
    const agent = run.agent;
    const all = agent.state.messages;
    const head = all.filter((m) => m.role === 'system');
    const body = all.filter((m) => m.role !== 'system');
    const size = estimate(body);
    if (!hard && size * run.tokenScale <= run.budget.trimAt) return false;
    // Context.trim measures whole messages, pi's bookkeeping included: it is
    // asked to remove what the trim must save, not to reach a share of the size.
    const whole = Context.estimateTokens(body);
    const target = hard ? Math.floor(whole / 2) : whole - (size - Math.floor(run.budget.trimTo / run.tokenScale));
    // Whole steps go only when shortening leaves the history past the trim line.
    const limit = hard ? target : whole - (size - Math.floor(run.budget.trimAt / run.tokenScale));
    const trimmed = Context.trim(body, target, tried(run), limit);
    if (!trimmed.changed) return false;
    const added = trimmed.history.pop();
    const summary = hard ? '' : await summarise(run, body);
    if (run.stopped()) return false;   // stopped meanwhile: the next task in the conversation gets the history whole
    const next = head.concat(summary ? Context.withoutSummary(trimmed.history) : trimmed.history);
    if (turn) turn.context.messages.splice(0, turn.context.messages.length, ...next);
    agent.state.messages = next;
    agent.steer(note(summary ? Context.summaryNote(added.content, summary) : added.content));
    log('info', 'Pi loop shortened old tool results', { sessionId: run.sessionId, step: run.step, tokens: estimate(next), removedSteps: trimmed.removed, summary: !!summary });
    return true;
  }

  // After each reply and its calls: notes, limits, the trim. Ending the turn
  // with END hands the run back to drive().
  async function finishTurn(run, turn) {
    const message = turn.message;
    if (failedTurn(message)) return undefined;                    // pi ends the run; drive() decides what it means
    const notes = Context.NOTES;
    if (run.wrapping) { run.report = textOf(message) || Context.reportFromCalls(callsOf(message)); return END; }
    if (run.ending || run.stopped()) return END;
    const { session, options } = run;
    const calls = callsOf(message);
    const text = textOf(message);
    // No call because the words so far said too little: that is no step, and no answer to keep.
    const listening = calls.length === 0 && message.stopReason !== 'length' && (speaking(run) || unheard(run));
    if (listening) {
      run.step -= 1;
      session.iterationCount = run.step;
      await untilSaid(run, true);
      if (run.stopped()) return END;
    } else Context.keepAnswer(run, text, calls.length, message.stopReason === 'length');   // for the next reply's closing call
    const blank = listening ? {} : Context.blankReply(run, message.stopReason === 'length' || (calls.length === 0 && !text));
    if (blank.end) { run.ending = blank.end; return END; }
    if (calls.length === 0) {
      // A reply with no text and no call is not kept in the history.
      if (!text) {
        const drop = (list) => { const at = list.lastIndexOf(message); if (at >= 0) list.splice(at, 1); };
        drop(turn.context.messages);
        run.agent.state.messages = run.agent.state.messages.filter((m) => m !== message);
      }
      // A reply cut off before any text or call spent its whole allowance on reasoning: give the next one more room.
      const cutOff = message.stopReason === 'length';
      const spent = cutOff && !text && !run.capFixed && run.outputCap < LIMITS.outputCapMax;
      if (spent) run.outputCap = Math.min(run.outputCap * 2, LIMITS.outputCapMax);
      if (!listening || !run.unread.size) run.notes.push(spent ? notes.cutOffEmpty : (cutOff ? notes.cutOff : (text ? notes.textOnly : notes.empty)));
    } else if (message.stopReason === 'length') {
      for (const result of turn.toolResults) result.content = [{ type: 'text', text: notes.cutOffCall }];
    }
    // Images were sent once. Anthropic keeps them in the history; elsewhere they go.
    if (run.settings.providerKey !== 'anthropic') {
      const older = turn.context.messages.filter((m) => turn.toolResults.indexOf(m) < 0);
      withoutImages(older);
      for (const shot of run.shots) if (!turn.toolResults.some((r) => r.toolCallId === shot.callId)) shot.data = null;
    }
    if (run.notes.length) run.agent.steer(note(run.notes.splice(0).join('\n')));
    if (!run.stopped() && session.tabId !== run.persistedTab && typeof options.persistSession === 'function') {
      run.persistedTab = session.tabId;
      await options.persistSession(run.sessionId, session);
    }
    if (run.stopped()) return END;
    if (run.step + 1 >= run.settings.maxSteps) { run.limit = 'step'; return END; }   // the last step is the report
    if (Date.now() >= run.deadline) { run.limit = 'time'; return END; }
    const seen = await observe(run);
    if (seen.length) run.agent.steer(note(seen.join('\n')));
    if (!speaking(run) && !(await Tools.signIn(run))) return END;
    for (const entry of run.history.splice(0)) run.agent.steer(note(entry.content));
    await fit(run, turn, blank.trim);
    if (run.stopped()) return END;                                // the summary before a trim takes time
    if (Date.now() >= run.deadline) { run.limit = 'time'; return END; }
    return { action: 'continue' };
  }

  // ---- driving the run --------------------------------------------------------
  // The last model call of a run at a limit: the model writes the report.
  async function wrapUp(run, first) {
    const limit = run.limit;
    run.deadline = run.hardDeadline;
    run.wrapping = limit;
    const agent = run.agent;
    dropFailedTail(agent);
    if (first) await agent.prompt(first.concat([note(Context.NOTES.wrapUp(limit))]));
    else { agent.steer(note(Context.NOTES.wrapUp(limit))); await agent.continue(); }
    if (run.internal) throw run.internal;
    if (run.stopped()) return;
    log('info', 'Pi loop reached its ' + limit + ' limit', { sessionId: run.sessionId, steps: run.step, modelReport: !!run.report });
    await finalize(run, { outcome: 'stopped', reason: REASONS[limit], summary: run.report || Context.fallbackReport(limit, run.step, run.session._lastActionSummary) });
  }

  async function drive(run, first) {
    const agent = run.agent;
    if (run.stopped()) return;   // during the summary of a long earlier history (start)
    if (run.settings.maxSteps <= 1) { run.limit = 'step'; return wrapUp(run, [first]); }
    if (!speaking(run) && !(await Tools.signIn(run))) return;
    await agent.prompt([first].concat(run.history.splice(0).map((entry) => note(entry.content))));
    for (;;) {
      if (run.internal) throw run.internal;
      if (run.ended || run.stopped()) return;
      if (run.ending) return finalize(run, run.ending);
      if (run.limit) return wrapUp(run, null);
      const messages = agent.state.messages;
      const last = messages[messages.length - 1];
      if (!last || last.role !== 'assistant' || last.stopReason !== 'error') return;   // aborted: a stop; run() takes it from here
      dropFailedTail(agent);
      const next = await recover(run, last);
      if (next.refused) return finalize(run, { outcome: 'error', reason: 'model_refused', error: 'The model declined to continue with this task. It said: ' + Context.clip(next.refused, 300) });
      if (next.failed) return finalize(run, { outcome: 'error', reason: next.reason || 'error', error: next.failed, stage: 'provider', status: next.status });
      log('warn', 'Pi loop sending the model call again', { sessionId: run.sessionId, step: run.step, error: Context.clip(last.errorMessage || '', 200) });
      await agent.continue();
    }
  }

  // The model the offscreen document resolves for a provider and model id.
  // `endpoint` is the user's own address, which only LM Studio and custom have.
  async function resolveModel({ providerKey, model, endpoint, windowTokens }) {
    const platform = root.FsbPlatform;
    if (platform && platform.held) throw new Error(platform.aiUnavailable().error);   // Enterprise mode came on as the run began
    if (platform && platform.caps && platform.caps.builtInAI === false) throw platform.unavailable('built-in AI');
    const base = cjs ? cjs('./universal-provider.js') : root;
    const baseUrl = providerKey === 'custom' ? endpoint : (providerKey === 'lmstudio' ? base.normalizeProviderBaseUrl('lmstudio', endpoint) + '/v1' : undefined);
    if (typeof root.ensureLatticeOffscreen === 'function') await root.ensureLatticeOffscreen();
    return Pi.askOverPort(connect, { type: 'model', request: { provider: providerKey, id: model, baseUrl, contextWindow: windowTokens, maxTokens: LIMITS.outputCapMax } }, LIMITS.modelAskMs);
  }

  async function start(run, model) {
    const { session, options, settings } = run;
    const tab = await Tools.tabInfo(session.tabId);
    if (run.stopped()) return null;   // before anything is turned on or paid for; drive() ends it
    run.lastUrl = (tab && tab.url) || '';
    for (const id of Tools.scope(run)) run.knownTabs.add(id);
    const keyField = settings.instance.config.keyField;
    run.apiKey = (keyField && settings.instance.settings[keyField]) || '';
    run.model = model;
    // A hook that throws is a fault in this file, not a provider error: the
    // run ends as an internal error instead of reading it as a failed call.
    const guard = (work, fallback) => async (...args) => {
      try { return await work(...args); } catch (error) { run.internal = run.internal || error; run.agent.abort(); return fallback; }
    };
    run.agent = new Pi.Agent({
      initialState: { systemPrompt: run.system, model, thinkingLevel: 'off', tools: piTools(run), messages: run.earlier || [] },
      streamFn: streamFor(run),
      getApiKey: () => run.apiKey,
      sessionId: run.sessionId,
      toolExecution: 'sequential',
      steeringMode: 'all',
      followUpMode: 'all',
      beforeToolCall: guard((hook) => beforeCall(run, hook), { block: true, reason: Context.NOTES.skipped }),
      finishTurn: guard((turn) => finishTurn(run, turn), END),
      prepareRequest: async () => { if (typeof root.ensureLatticeOffscreen === 'function') await root.ensureLatticeOffscreen(); }
    });
    for (const message of run.unread) run.agent.steer(message);   // sent while the run started: Pi adds them to the first request
    run.agent.subscribe(guard((event) => onEvent(run, event)));
    run.signal.addEventListener('abort', () => run.agent.abort(), { once: true });
    if (typeof options.startKeepAlive === 'function') options.startKeepAlive();
    log('info', 'Pi loop started', { sessionId: run.sessionId, provider: settings.providerKey, model: settings.model, api: model.api, tools: run.tools.length, maxSteps: settings.maxSteps, timeLimitMs: settings.timeLimitMs, windowTokens: settings.windowTokens, earlierMessages: run.earlier ? run.earlier.length : 0 });
    title(run);
    if (run.earlier) await fit(run, null, false);   // an earlier history may already be past the trim line
    title(run);   // the sentence may have ended meanwhile
    run.begun = true;
    return note(Context.firstMessage({ task: session.task, url: run.lastUrl, title: tab && (root.FsbPlatform && root.FsbPlatform.pageTitle ? root.FsbPlatform.pageTitle(tab.title) : tab.title), earlier: settings.earlier, speaking: speaking(run) }));
  }

  // A tab runs one task at a time. True when another session is already working in this tab.
  function tabBusy(activeSessions, tabId, exceptId) {
    return Array.from(activeSessions).some(([id, other]) => id !== exceptId && other && other.status === 'running'
      && other.tabId === tabId && other._loopStarted === true);
  }

  /**
   * Entry point, called from handleStartAutomation.
   * @param {string} sessionId
   * @param {Object} options - What the loop needs from background.js, and `source`: 'mcp' for run_task
   */
  async function run(sessionId, options) {
    const session = options && options.activeSessions ? options.activeSessions.get(sessionId) : null;
    if (!session) { early.delete(sessionId); return; }
    // handleStartAutomation checks this before it creates the session. Checked
    // again here before the first await, so of two runs started together exactly one wins.
    const busy = tabBusy(options.activeSessions, session.tabId, sessionId);
    session._loopStarted = true;   // tabBusy reads this
    const state = createRun(sessionId, session, options);
    let settings = null, model = null, failure = null;
    try {
      settings = await Provider.loadSettings(session, Object.assign({ sessionId }, options));
      if (!busy) {
        const stored = settings.instance.settings;
        model = await resolveModel(Object.assign({ endpoint: settings.providerKey === 'custom' ? stored.customEndpoint : stored.lmstudioBaseUrl }, settings));
        if (model && model.contextWindow > 0) settings.windowTokens = model.contextWindow;
      }
    } catch (error) { failure = error; }
    configure(state, settings || NO_SETTINGS, model);
    if (state.conversation && !busy && !failure) {
      try { state.earlier = await Store.load(state.conversation); } catch (_error) { state.earlier = null; }
      if (state.earlier) {
        settings.earlier = '';   // the history itself replaces the summary of earlier runs
        state.given.push(...Context.tasksIn(state.earlier.filter((m) => m && m.role === 'user').map(textOf)));
      }
    }
    live.set(sessionId, state);
    // The user watches a run started from the bar, so its tab is kept in front
    // of them until they go elsewhere (utils/run-attention.js). An MCP client's
    // run is not begun there, and its tabs open as its model asks.
    const attention = options.source === 'mcp' || busy ? null : root.fsbRunAttention;
    if (attention) attention.begin(sessionId, () => session.tabId);
    const unwatchBoxes = Tools.watchBoxes(state);   // "Leave site?" and a page's own boxes wait for the user
    for (const message of takeEarly(sessionId)) take(state, message);
    try {
      // A session that ended while the run was still starting starts nothing.
      if (!state.stopped()) {
        if (busy) await finalize(state, { outcome: 'error', reason: 'tab_busy', keepOverlay: true, error: BUSY_TEXT });
        else if (failure) await finalize(state, { outcome: 'error', reason: 'error', error: (failure && failure.message) || String(failure), stage: 'setup' });
        else await drive(state, await start(state, model));
      }
      // Something took the session away. A user stop or a closed tab sends the
      // terminal message itself. If nothing does, this run sends it.
      if (!state.ended && (session.status === 'running' || !(await state.terminalFromElsewhere(LIMITS.outsideEndMs)))) {
        await finalize(state, { outcome: 'stopped', reason: 'session_closed', summary: 'The run was closed before it finished.' });
      }
    } catch (error) {
      log('error', 'Pi loop failed', { sessionId, error: (error && error.message) || String(error), stack: error && error.stack ? String(error.stack).slice(0, 600) : null });
      await finalize(state, { outcome: 'error', reason: 'error', error: 'The run stopped on an internal error: ' + ((error && error.message) || error) });
    } finally {
      live.delete(sessionId);
      if (attention) attention.end(sessionId);
      unwatchBoxes();
      Tools.restIcon(state);
      if (state.agent) state.agent.abort();
      await keep(state);   // a run that ended without finalize (a stop, a closed tab) still leaves its history
      state.shots.length = 0;
      state.unwatch();
      await state.clearMarker();
      await closeAccount(state);
    }
  }

  // Unread until the model gets it. Its text may go into a password field (loop-tools.js dispatch).
  function take(state, message) {
    state.unread.add(message);
    state.given.push(textOf(message));
  }

  function takeEarly(sessionId) {
    const messages = early.get(sessionId) || [];
    early.delete(sessionId);
    return messages;
  }

  /**
   * A message from the user to a running task. Pi hands it to the model after
   * the calls in progress finish, and a closing call waits until it has (see
   * beforeCall). Returns false when no pi run is working on that session, and
   * once the run is closing or writing its report: the model can no longer
   * act on it then, so the bar queues it as the next task instead.
   *
   * A run takes a while from its session to its first model call. A message
   * sent meanwhile is kept for that call. `starting`: the caller knows that
   * the session is at work, so its run is still to come.
   */
  function steer(sessionId, text, starting) {
    const state = live.get(sessionId);
    const words = String(text || '').trim();
    if (!words || (!state && starting !== true)) return false;
    const message = Object.assign(note(words), { fromUser: true });   // a trim keeps it (loop-context.js trim)
    if (!state) { early.set(sessionId, (early.get(sessionId) || []).concat(message)); return true; }
    if (state.ended || state.stopped()) return false;
    if (state.ending || state.wrapping || state.limit) return false;
    take(state, message);
    if (state.agent) state.agent.steer(message);   // else start() does, as soon as there is one
    return true;
  }

  /**
   * The words of a task that began before the user had finished saying it:
   * `more`, the ones that came next, or `final`, the whole sentence. The whole
   * sentence becomes the task. `session` is the session itself, for one whose
   * run is not live yet: its task just grows. False when the run is over or
   * no longer listens, and the words are the caller's again.
   */
  function heard(sessionId, words, session) {
    const state = live.get(sessionId);
    const target = state ? state.session : session;
    const final = typeof words.final === 'string';
    const said = String(final ? words.final : words.more || '').trim();
    if (!said || !target || !target.voice || target.voice.open !== true) return false;
    if (state && (state.ended || state.stopped() || state.ending || state.wrapping || state.limit)) return false;
    target.voice.at = Date.now();
    target.task = final ? said : (String(target.task || '').trim() + ' ' + said);
    target.commands = [target.task];
    if (final) target.voice.open = false;
    if (!state || !state.begun) return true;
    if (!final && unheard(state)) { state.spoken.content[0].text += ' ' + said; return true; }   // not read yet: it grows
    const message = Object.assign(note((final ? Context.SPOKEN.final : Context.SPOKEN.more) + said), { fromUser: true, spoken: true });
    state.spoken = message;
    take(state, message);
    if (state.agent) state.agent.steer(message);
    title(state);
    return true;
  }

  /**
   * The texts of the messages a run took but never read, for a terminal
   * message someone else sends: after a user stop, background.js sends it, and
   * the run's own is never sent. Handed over once; empty when there are none.
   */
  function takeUnread(sessionId) {
    const state = live.get(sessionId);
    return state ? handBack(state) : takeEarly(sessionId).map(textOf);
  }

  const api = { run, steer, heard, takeUnread, tabBusy, ask, BUSY_TEXT, LIMITS, REASONS };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.FsbPiLoop = api;
})(typeof globalThis !== 'undefined' ? globalThis : self);
