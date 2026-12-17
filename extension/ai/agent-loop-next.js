/**
 * The autopilot's agent loop. background.js runs it for every task; it
 * replaced ai/agent-loop.js, which is gone.
 *
 * One run is one async function: ask the model, run the calls it made, tell
 * it what happened, repeat. A run ends when the model says so (complete_task,
 * partial_task, fail_task), at the step or time limit (the model then writes
 * the report), on a provider error, or when the user stops it. Nothing ends a
 * run for looking stuck: two counters add notes for the model and log what
 * the old stops would have done.
 *
 * The history is append-only. Each request extends the one before it, except
 * across a trim, so providers can serve the earlier part from cache.
 *
 * Loads ai/loop-context.js, ai/loop-provider.js and ai/loop-tools.js.
 * One global, assigned last so a failed load leaves no half-defined loop: FsbLoop.
 */
(function initLoop(root) {
  'use strict';

  const cjs = (typeof module !== 'undefined' && module.exports && typeof require === 'function') ? require : null;
  if (!cjs && typeof importScripts === 'function') {
    if (!root.FsbLoopContext) importScripts('ai/loop-context.js');
    if (!root.FsbLoopProvider) importScripts('ai/loop-provider.js');
    if (!root.FsbLoopTools) importScripts('ai/loop-tools.js');
  }
  const Context = cjs ? cjs('./loop-context.js') : root.FsbLoopContext;
  const Provider = cjs ? cjs('./loop-provider.js') : root.FsbLoopProvider;
  const Tools = cjs ? cjs('./loop-tools.js') : root.FsbLoopTools;
  if (!Context || !Provider || !Tools) throw new Error('agent-loop-next: a loop module failed to load');

  // Provisional constants, kept in one place.
  const LIMITS = {
    wrapUpMs: 45000,               // time held back for the model's closing report
    wrapUpLocalMs: 300000,         // the same for LM Studio, where one call can take minutes
    wrapUpShare: 0.25,             // and never more than this share of the time limit
    rateWaits: [5000, 15000, 30000],
    networkWaits: [2000, 5000],
    outputCapMax: 16384,           // the output cap may grow to this after a reply that used it all up on reasoning
    outsideEndMs: 8000,            // how long to wait for whoever ended the session to say so
    finalOverlayMs: 900
  };
  const REASONS = { step: 'iteration_limit_exceeded', time: 'time_limit_exceeded' };
  const BUSY_TEXT = 'Another task is already running in this tab. Stop it, or wait for it to finish, then try again.';
  // Reading the page settles a "sent, no change seen". A screenshot does not: it may never reach the model.
  const PAGE_READS = { read_page: 1, get_page_snapshot: 1, get_text: 1, get_attribute: 1, read_sheet: 1 };
  const NO_SETTINGS = { providerKey: '', model: '', timeLimitMs: 600000, windowTokens: 128000, outputCap: 4096, maxSteps: 1, capabilityTools: false, driver: 'chain', earlier: '' };

  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  function log(level, text, data) {
    try { if (typeof automationLogger !== 'undefined' && automationLogger && typeof automationLogger[level] === 'function') automationLogger[level](text, data || {}); } catch (_error) { /* logging never breaks a run */ }
  }

  function createRun(sessionId, session, options, settings) {
    const controller = new AbortController();
    session._stopAbortController = controller;   // cleanupSession aborts it, which is how a stop reaches the run
    const now = Math.min(Date.now(), session.startTime || Date.now());   // the limit runs from when the session was created
    const reserve = Math.min(settings.providerKey === 'lmstudio' ? LIMITS.wrapUpLocalMs : LIMITS.wrapUpMs, Math.floor(settings.timeLimitMs * LIMITS.wrapUpShare));
    const tools = Tools.project({ capabilities: settings.capabilityTools });
    const system = Context.systemPrompt({ capabilities: settings.capabilityTools });
    const budget = Context.budget(settings.windowTokens, Context.estimateTokens(system) + Context.estimateTokens(tools), settings.outputCap);
    const run = {
      sessionId, session, options, settings, tools, system, budget,
      declared: new Set(tools.map((tool) => tool.name)),
      signal: controller.signal,
      hardDeadline: now + settings.timeLimitMs,
      deadline: now + settings.timeLimitMs - reserve,   // normal steps stop here; the report may run to hardDeadline
      resultChars: budget.resultChars, outputCap: settings.outputCap, tokenScale: 1,
      history: [], step: 0, shots: [], knownTabs: new Set(), notes: [],
      failures: 0, tally: {}, debt: null, refusalAsked: false, lastUrl: '', lastLine: '', persistedTab: session.tabId,
      usage: { input: 0, output: 0, cost: 0 }, tries: { rate: 0, network: 0 }, ended: false
    };
    run.stopped = () => controller.signal.aborted || session.status !== 'running' || options.activeSessions.get(sessionId) !== session;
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

  function overlay(run, phase, detail) {
    const { session, options, settings } = run;
    if (typeof options.sendSessionStatus !== 'function' || typeof session.tabId !== 'number') return;
    const step = Math.max(1, Math.min(phase === 'acting' ? run.step : run.step + 1, settings.maxSteps));
    try {
      Promise.resolve(options.sendSessionStatus(session.tabId, {
        sessionId: run.sessionId, phase, taskName: session.task, taskSummary: session.taskSummary || null,
        iteration: step, maxIterations: settings.maxSteps, statusText: 'Step ' + step + '/' + settings.maxSteps + ': ' + detail,
        animatedHighlights: session.animatedActionHighlights,
        progress: { mode: 'indeterminate', label: phase === 'thinking' ? 'Planning' : null, eta: null }
      })).catch(() => {});
    } catch (_error) { /* the overlay is presentation only */ }
  }

  // ---- endings -------------------------------------------------------------
  /**
   * Ends the run: records the outcome on the session, writes the result to the
   * conversation log, sends the one terminal message and cleans up.
   * Always resolves to false, so a step can return it.
   */
  async function finalize(run, end) {
    if (run.ended || run.terminalSeen) return false;   // one terminal message per run, whoever sends it
    run.ended = true;
    const { session, sessionId, options } = run;
    const text = Context.resultText(end);
    const failed = end.outcome === 'error';
    const stopped = end.outcome === 'stopped';
    const details = { outcome: end.outcome, reason: end.reason || null, summary: end.summary || null, blocker: end.blocker || null, nextStep: end.nextStep || null, result: text, error: failed ? text : null };
    Object.assign(session, {
      status: end.outcome === 'success' ? 'completed' : end.outcome, outcome: failed ? 'failure' : end.outcome, outcomeDetails: details,
      result: end.summary || text, completionMessage: failed ? null : text, error: failed ? text : null,
      _stopAbortController: null, _inFlightAction: null   // our own cleanup below must not read as a stop
    });
    log('info', 'Next loop ended', { sessionId, outcome: end.outcome, reason: end.reason || null, steps: run.step, inputTokens: run.usage.input, outputTokens: run.usage.output });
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
    try {
      const sent = root.fsbBroadcastAutomationLifecycle({
        action: failed ? 'automationError' : 'automationComplete',
        sessionId, tabId: typeof session.tabId === 'number' ? session.tabId : null,
        conversationId: session.conversationId || null, historySessionId: session.historySessionId || sessionId,
        result: text, partial: end.outcome === 'partial' || stopped, stopped,
        error: details.error, reason: details.reason, outcome: end.outcome, blocker: details.blocker, nextStep: details.nextStep,
        outcomeDetails: details, task: session.task
      });
      if (sent && typeof sent.catch === 'function') sent.catch(() => {});
    } catch (error) { log('warn', 'Next loop could not send its terminal message', { sessionId, error: error && error.message }); }
    await sleep(LIMITS.finalOverlayMs);   // let the final overlay state render before cleanup clears it
    await Tools.endRecording(sessionId);   // after that final frame (cleanupSession repeats this)
    try { if (typeof options.cleanupSession === 'function') await options.cleanupSession(sessionId, end.keepOverlay ? { preserveFinalOverlay: true } : undefined); } catch (_error) { /* non-fatal */ }
    return false;
  }

  // ---- the model call ------------------------------------------------------
  // Decides what a failed model call means. Resolves to null to try again.
  async function recover(run, error, sentImages) {
    if (run.signal.aborted || (error && error.code === 'aborted')) return { stopped: true };
    if (error && error.budget) return { budget: true };
    const status = error && error.status;
    const message = (error && error.message) || String(error);
    if (status === 401 || status === 403) return { failed: 'API key invalid or expired. Please check your API key in settings.' };
    if (sentImages && Provider.imageRejection(error)) {
      for (const shot of run.shots) shot.data = null;                // retry without images, and take no more
      run.noImages = true;
      run.history = Context.withoutReasoning(run.history).concat([Provider.userMessage(Context.NOTES.noImages)]);
      return null;
    }
    if (!run.reasoningDropped && Provider.reasoningRejection(error)) {
      run.reasoningDropped = true;
      run.history = Context.withoutReasoning(run.history);
      return null;
    }
    const detail = message + ' ' + String((error && error.providerError) || '');
    if (status === 400 && run.outputCap > run.settings.outputCap) { run.outputCap = run.settings.outputCap; run.capFixed = true; return null; }   // the raised cap may be what was rejected
    if (!run.overflowTrimmed && (status === 400 || status === 413) && /context|too long|too many tokens|token limit|exceeds/i.test(detail)) {
      run.overflowTrimmed = true;                                    // the history was larger than estimated: shorten hard, once
      if (fit(run, true)) return null;
    }
    if (status === 400 || status === 404 || status === 413 || status === 422) return { failed: 'API rejected request (' + status + '): ' + Context.clip(String((error && error.providerError) || message), 300) };
    const kind = status === 429 ? 'rate' : 'network';
    const waits = kind === 'rate' ? LIMITS.rateWaits : LIMITS.networkWaits;
    if (run.tries[kind] >= waits.length) {
      return { failed: kind === 'rate' ? 'The model provider is rate limiting this key. The run stopped after ' + (waits.length + 1) + ' attempts. Wait a minute and try again.' : 'API call failed: ' + message };
    }
    log('warn', 'Next loop retrying the model call', { sessionId: run.sessionId, kind, attempt: run.tries[kind] + 1, status: status || null });
    const left = await Tools.pause(run, waits[run.tries[kind]++]);
    return left.stopped ? { stopped: true } : (left.expired ? { budget: true } : null);
  }

  // One model reply, with retries. Resolves to { reply, response }, or to
  // { stopped }, { budget } (out of time) or { failed: text }.
  async function ask(run) {
    const { settings } = run;
    for (;;) {
      if (run.stopped()) return { stopped: true };
      const remainingMs = run.deadline - Date.now();
      if (remainingMs <= 0) return { budget: true };
      const out = Provider.withScreenshots(settings.providerKey, settings.model, run.history, run.shots);
      const messages = [{ role: 'system', content: run.system }].concat(out.messages);
      try {
        const response = await Provider.callProviderWithTools(settings.instance, settings.model, null, messages, run.tools, settings.providerKey,
          { outputCap: run.outputCap, remainingMs, signal: run.signal, attempt: run.tries.network });
        const reply = Provider.readReply(settings.providerKey, response, run.step + 1);
        if (reply.malformed) throw new Error('the provider answered without a reply: ' + Context.clip(JSON.stringify(response), 200));
        // Tokens are estimated from characters. The provider's own count corrects the estimate (images aside).
        if (reply.usage.input > 0 && !run.shots.some((shot) => shot.data)) run.tokenScale = Math.max(1, reply.usage.input / (run.budget.headTokens + Context.estimateTokens(run.history)));
        for (const shot of out.sent) if (settings.providerKey !== 'anthropic') shot.data = null;   // sent once; Anthropic keeps it in history
        run.tries = { rate: 0, network: 0 };
        return { response, reply };
      } catch (error) {
        const next = await recover(run, error, out.sent.length > 0);
        if (next) return next;
      }
    }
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
    const key = call.name + ' ' + Context.clip(JSON.stringify(call.args || {}), 200);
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

  // ---- one step ------------------------------------------------------------
  // What changed while the model was not looking: the address, new tabs.
  async function observe(run) {
    const notes = [];
    const tab = await Tools.tabInfo(run.session.tabId);
    if (tab && tab.url && run.lastUrl && tab.url !== run.lastUrl) notes.push(Context.NOTES.redirect(tab.url));
    if (tab && tab.url) run.lastUrl = tab.url;
    for (const opened of await Tools.newTabs(run)) notes.push(Context.NOTES.newTab(opened));
    if (notes.length) run.history.push(Provider.userMessage(notes.join('\n')));
  }

  // Trims the history past its share of the window; `hard` halves it.
  function fit(run, hard) {
    const size = Context.estimateTokens(run.history);
    if (!hard && size * run.tokenScale <= run.budget.trimAt) return false;
    const trimmed = hard ? Context.trim(run.history, Math.floor(size / 2), tried(run)) : Context.trim(run.history, Math.floor(run.budget.trimTo / run.tokenScale), tried(run), Math.floor(run.budget.trimAt / run.tokenScale));
    if (!trimmed.changed) return false;
    run.history = trimmed.history;
    log('info', 'Next loop shortened old tool results', { sessionId: run.sessionId, step: run.step, tokens: Context.estimateTokens(run.history), removedSteps: trimmed.removed });
    return true;
  }

  async function proceed(run) {
    const { session, options } = run;
    if (!run.stopped() && session.tabId !== run.persistedTab && typeof options.persistSession === 'function') {
      run.persistedTab = session.tabId;
      await options.persistSession(run.sessionId, session);
    }
    return !run.stopped();
  }

  // The last model call of a run at a limit: the model writes the report.
  async function wrapUp(run, limit) {
    run.deadline = run.hardDeadline;
    run.history.push(Provider.userMessage(Context.NOTES.wrapUp(limit)));
    run.setInFlight({ phase: 'model' });
    overlay(run, 'thinking', 'Writing the report');
    const asked = await ask(run);
    if (asked.stopped || run.stopped()) return false;
    if (asked.reply) Provider.recordUsage(run, asked.reply.usage);
    const report = asked.reply ? (asked.reply.text || Context.reportFromCalls(asked.reply.calls)) : '';
    log('info', 'Next loop reached its ' + limit + ' limit', { sessionId: run.sessionId, steps: run.step, modelReport: !!report });
    return finalize(run, { outcome: 'stopped', reason: REASONS[limit], summary: report || Context.fallbackReport(limit, run.step, run.session._lastActionSummary) });
  }

  // Runs the reply's calls in order and answers every one of them.
  async function react(run, asked) {
    const { reply, response } = asked;
    const { providerKey } = run.settings;
    const notes = Context.NOTES;
    run.lastLine = Context.overlayLine(reply.text, reply.calls);
    run.session.lastAiReasoning = run.lastLine;
    const kept = Context.keepAnswer(run, reply.text, reply.calls.length, reply.cutOff);
    if (reply.refused) return finalize(run, { outcome: 'error', reason: 'model_refused', error: 'The model declined to continue with this task.' + (reply.text ? ' It said: ' + Context.clip(reply.text, 300) : '') });
    const blank = Context.blankReply(run, reply.cutOff || (reply.calls.length === 0 && !reply.text));
    if (blank.end) return finalize(run, blank.end);
    if (blank.trim) fit(run, true);
    if (reply.calls.length === 0) {
      if (reply.text) run.history.push(Provider.assistantMessage(providerKey, response));
      // A reply cut off before any text or call spent its whole allowance on reasoning: give the next one more room.
      const spent = reply.cutOff && !reply.text && !run.capFixed && run.outputCap < LIMITS.outputCapMax;
      if (spent) run.outputCap = Math.min(run.outputCap * 2, LIMITS.outputCapMax);
      run.history.push(Provider.userMessage(spent ? notes.cutOffEmpty : (reply.cutOff ? notes.cutOff : (reply.text ? notes.textOnly : notes.empty))));
      return proceed(run);
    }
    run.history.push(Provider.assistantMessage(providerKey, response));
    const results = [];
    const owed = !!run.debt;                              // a "sent" from an earlier reply is still unsettled
    let paid = false;                                     // a read in this reply settled it
    let halted = reply.cutOff ? notes.cutOffCall : null;  // why the rest of the reply is skipped
    let ending = null;
    for (const call of reply.calls) {
      if (halted) { results.push({ id: call.id, name: call.name, text: halted, isError: true }); continue; }
      if (Tools.isTerminal(call.name) && !call.argsParseError) {   // with broken arguments it is answered as an error below
        // A completion claim written before the model saw the page, or one whose summary reports a refusal, is asked for again.
        const held = call.name !== 'complete_task' ? null : (run.debt ? notes.claimHeld(run.debt) : (owed && paid ? notes.claimAfterRead : Context.refusalHold(run, call)));
        if (!held) { ending = Context.endingFor(call, reply.text, kept); break; }
        results.push({ id: call.id, name: call.name, text: held, isError: true });
        halted = notes.skipped;
        continue;
      }
      if (run.stopped()) return false;
      if (Date.now() >= run.deadline) { halted = notes.outOfTime; results.push({ id: call.id, name: call.name, text: halted, isError: true }); continue; }
      overlay(run, 'acting', reply.text ? run.lastLine : Context.toolLabel(call.name, call.args));
      const result = await Tools.execute(run, call);
      if (result.stopped) return false;
      results.push(result);
      count(run, call, result.outcome, result.text);
      const kind = result.outcome.kind;
      if (kind === 'ok' && PAGE_READS[call.name] && run.debt) { run.debt = null; paid = true; }
      if (kind === 'sent' || kind === 'unknown') run.debt = '"' + Context.toolLabel(call.name, call.args) + '" was sent and its effect was not seen.';
      if (kind !== 'ok') halted = notes.skipped;
    }
    if (ending) return run.stopped() ? false : finalize(run, ending);
    run.history.push.apply(run.history, Provider.resultMessages(providerKey, results, run.notes.splice(0).join('\n')));
    return proceed(run);
  }

  // Resolves to true when there is another step to take.
  async function step(run) {
    if (run.stopped()) return false;
    if (run.step + 1 >= run.settings.maxSteps) return wrapUp(run, 'step');   // the last step is the report
    await observe(run);
    if (!(await Tools.signIn(run))) return false;
    fit(run);
    run.setInFlight({ phase: 'model' });
    overlay(run, 'thinking', run.lastLine || 'Planning the next step');
    const asked = await ask(run);
    if (asked.stopped || run.stopped()) return false;   // a reply that arrives after the session was taken away is dropped
    if (asked.failed) return finalize(run, { outcome: 'error', reason: 'error', error: asked.failed });
    if (asked.budget) return wrapUp(run, 'time');   // no time left for a normal step
    Provider.recordUsage(run, asked.reply.usage);
    return react(run, asked);
  }

  function drive(run) {
    if (run.settings.driver !== 'timer') return (async () => { while (await step(run)) { /* next step */ } })();
    // Fallback driver: one timer per step, as the old loop did, so every step
    // starts from a fresh task and resets the service worker's idle timer.
    return new Promise((resolve, reject) => {
      const tick = () => step(run).then((more) => {
        if (more) run.session._nextIterationTimer = setTimeout(tick, 0); else resolve();
      }, reject);
      tick();
    });
  }

  async function start(run) {
    const { session, options, settings } = run;
    const tab = await Tools.tabInfo(session.tabId);
    run.lastUrl = (tab && tab.url) || '';
    for (const id of Tools.scope(run)) run.knownTabs.add(id);
    run.history.push(Provider.userMessage(Context.firstMessage({ task: session.task, url: run.lastUrl, title: tab && tab.title, earlier: settings.earlier })));
    session.providerConfig = { providerKey: settings.providerKey, model: settings.model };
    if (typeof options.startKeepAlive === 'function') options.startKeepAlive();
    log('info', 'Next loop started', { sessionId: run.sessionId, provider: settings.providerKey, model: settings.model, tools: run.tools.length, maxSteps: settings.maxSteps, timeLimitMs: settings.timeLimitMs, windowTokens: settings.windowTokens, driver: settings.driver });
  }

  // A tab runs one task at a time. True when another session is already working in this tab.
  function tabBusy(activeSessions, tabId, exceptId) {
    return Array.from(activeSessions).some(([id, other]) => id !== exceptId && other && other.status === 'running'
      && other.tabId === tabId && (other._nextLoop === true || !!other.agentState));
  }

  /**
   * Entry point, called from handleStartAutomation in place of runAgentLoop.
   * @param {string} sessionId
   * @param {Object} options - The same callbacks runAgentLoop takes, plus `source` ('mcp' for run_task)
   */
  async function run(sessionId, options) {
    const session = options && options.activeSessions ? options.activeSessions.get(sessionId) : null;
    if (!session) return;
    // handleStartAutomation checks this before it creates the session. Checked
    // again here before the first await, so of two runs started together exactly one wins.
    const busy = tabBusy(options.activeSessions, session.tabId, sessionId);
    session._nextLoop = true;
    let settings = null, failure = null;
    try { settings = await Provider.loadSettings(session, Object.assign({ sessionId }, options)); } catch (error) { failure = error; }
    const state = createRun(sessionId, session, options, settings || NO_SETTINGS);
    try {
      if (busy) {
        await finalize(state, { outcome: 'error', reason: 'tab_busy', keepOverlay: true, error: BUSY_TEXT });
      } else if (failure) {
        await finalize(state, { outcome: 'error', reason: 'error', error: (failure && failure.message) || String(failure) });
      } else {
        await start(state);
        await drive(state);
        // Something took the session away mid-run. A user stop or a closed tab
        // sends the terminal message itself. If nothing does, this run sends it.
        if (!state.ended && (session.status === 'running' || !(await state.terminalFromElsewhere(LIMITS.outsideEndMs)))) {
          await finalize(state, { outcome: 'stopped', reason: 'session_closed', summary: 'The run was closed before it finished.' });
        }
      }
    } catch (error) {
      log('error', 'Next loop failed', { sessionId, error: (error && error.message) || String(error), stack: error && error.stack ? String(error.stack).slice(0, 600) : null });
      await finalize(state, { outcome: 'error', reason: 'error', error: 'The run stopped on an internal error: ' + ((error && error.message) || error) });
    } finally {
      state.shots.length = 0;
      state.unwatch();
      await state.clearMarker();
    }
  }

  const api = { run, tabBusy, BUSY_TEXT, LIMITS, REASONS };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.FsbLoop = api;
})(typeof globalThis !== 'undefined' ? globalThis : self);
