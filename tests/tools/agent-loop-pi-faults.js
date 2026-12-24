'use strict';

/**
 * Plants one fault at a time in the autopilot's agent loop and checks that its
 * tests notice. Every fault must be caught.
 *
 *   node tests/tools/agent-loop-pi-faults.js            run every fault
 *   node tests/tools/agent-loop-pi-faults.js <id> ...   run the named faults
 *
 * Faults in the adapter (ai/agent-loop-pi.js), in the worker half of the port
 * (dist/pi/agent.js) and in background.js are for tests/agent-loop-pi-e2e.test.js.
 * Faults in the offscreen host (dist/offscreen/pi-host.js) are for
 * tests/pi-bundles.test.mjs, which runs the real host against a local server.
 * Faults in the saved histories (ai/loop-session-store.js) are for
 * tests/loop-session-store.test.js, except the ones only a whole run can show.
 * The bundles are what loads, so their anchors are esbuild's text of
 * pi/port-stream.js and offscreen/pi-host.js: rebuild before running this.
 * See loop-fault-runner.js for what counts as caught. FSB_LOADER picks the
 * loader (default: worker).
 */

const runner = require('./loop-fault-runner.js');

const CORE = 'ai/agent-loop-pi.js';
const PORT = 'dist/pi/agent.js';
const HOST = 'dist/offscreen/pi-host.js';
const BACKGROUND = 'background.js';
const BUNDLES = 'tests/pi-bundles.test.mjs';
const STORE = 'ai/loop-session-store.js';
const STORE_SUITE = 'tests/loop-session-store.test.js';
const TOOLS = 'ai/loop-tools.js';
const CONTEXT = 'ai/loop-context.js';

const FAULTS = [
  // ---- limits --------------------------------------------------------------
  { id: 'step-limit-off-by-one', file: CORE, find: "if (run.step + 1 >= run.settings.maxSteps) { run.limit = 'step';", replace: "if (run.step >= run.settings.maxSteps) { run.limit = 'step';" },
  { id: 'step-limit-of-one-runs-a-step', file: CORE, find: 'if (run.settings.maxSteps <= 1) {', replace: 'if (false) {' },
  // Not planted: the deadline check at the end of a turn. Without it the next
  // model call is never sent (streamFor expires it at once) and the run goes
  // to its report the same way, so no scenario can tell the two apart.
  { id: 'no-time-held-for-report', file: CORE, find: 'deadline: now + settings.timeLimitMs - reserve,', replace: 'deadline: now + settings.timeLimitMs,' },
  { id: 'report-keeps-step-deadline', file: CORE, find: 'run.deadline = run.hardDeadline;', replace: 'void 0;' },
  { id: 'report-text-ignored', file: CORE, find: 'run.report = textOf(message) || Context.reportFromCalls(callsOf(message));', replace: "run.report = '';" },
  { id: 'report-in-call-dropped', file: CORE, find: 'textOf(message) || Context.reportFromCalls(callsOf(message))', replace: 'textOf(message)' },
  { id: 'report-turn-keeps-tools', file: CORE, find: "if (run.wrapping) extra.toolChoice = 'none';", replace: 'void 0;' },
  { id: 'call-started-after-limit', file: CORE, find: 'if (Date.now() >= run.deadline) { batch.halted = notes.outOfTime;', replace: 'if (false) { batch.halted = notes.outOfTime;' },
  { id: 'model-call-runs-past-limit', file: CORE, find: 'const timer = left > 0 ? setTimeout(expire, left) : null;', replace: 'const timer = null;' },
  { id: 'expired-call-not-a-limit', file: CORE, find: "const expire = () => { if (!run.wrapping) run.limit = 'time'; controller.abort(); };", replace: 'const expire = () => { controller.abort(); };' },
  { id: 'time-from-run-start', file: CORE, find: 'const now = Math.min(Date.now(), session.startTime || Date.now());', replace: 'const now = Date.now();' },
  { id: 'local-call-cap', file: CORE, find: "timeoutMs: providerKey === 'lmstudio' ? LIMITS.callLocalMs : LIMITS.callMs", replace: 'timeoutMs: LIMITS.callMs' },
  // ---- the model call ------------------------------------------------------
  { id: 'no-retries-asked', file: CORE, find: 'maxRetries: LIMITS.retries,', replace: 'maxRetries: 0,' },
  { id: 'temperature-for-reasoning-models', file: CORE, find: "|| (providerKey === 'openai' &&", replace: "|| (false &&" },
  { id: 'temperature-for-claude', file: CORE, find: "const refuses = providerKey === 'anthropic' ||", replace: 'const refuses = false ||' },
  { id: 'request-not-scrubbed', file: CORE, find: 'Pi.portStreamFn({ connect, prepare: scrubbed })', replace: 'Pi.portStreamFn({ connect })' },
  { id: 'scrub-request-unused', file: CORE, find: "if (typeof secrets.scrubRequest === 'function') clean =", replace: 'if (false) clean =' },
  { id: 'host-window-ignored', file: CORE, find: 'if (model && model.contextWindow > 0) settings.windowTokens = model.contextWindow;', replace: 'void 0;' },
  { id: 'status-not-read', file: CORE, find: 'const m = /^\\s*(\\d{3})\\b/.exec(text) ||', replace: 'const m =' },
  { id: 'refusal-read-as-failure', file: CORE, find: "if (REFUSALS.test(String(message.rawStopReason || '')) || /prompt blocked/i.test(text)) return", replace: 'if (false) return' },
  { id: 'key-error-generic', file: CORE, find: "if (status === 401 || status === 403) return { failed: 'API key invalid", replace: "if (false) return { failed: 'API key invalid" },
  { id: 'rate-limit-generic', file: CORE, find: 'if (status === 429) return', replace: 'if (false) return' },
  { id: 'cap-not-raised', file: CORE, find: 'if (spent) run.outputCap = Math.min(run.outputCap * 2, LIMITS.outputCapMax);', replace: 'void 0;' },
  { id: 'raised-cap-kept', file: CORE, find: 'if (status === 400 && run.outputCap > run.settings.outputCap) {', replace: 'if (false) {' },
  { id: 'overflow-not-shortened', file: CORE, find: 'if (await fit(run, null, true)) return { retry: true };', replace: 'void 0;' },
  { id: 'reasoning-rejection-final', file: CORE, find: 'if (!run.reasoningDropped && Provider.reasoningRejection(error)) {', replace: 'if (false) {' },
  { id: 'image-rejection-resends-images', file: CORE, find: '      withoutImages(messages);\n', replace: '' },
  { id: 'image-rejection-final', file: CORE, find: 'if (sentImages && Provider.imageRejection(error)) {', replace: 'if (false) {' },
  // ---- holds and halts -------------------------------------------------------
  { id: 'claim-after-send-accepted', file: CORE, find: '(run.debt ? notes.claimHeld(run.debt) :', replace: '(false ? notes.claimHeld(run.debt) :' },
  { id: 'claim-beside-read-accepted', file: CORE, find: '(batch.owed && batch.paid ? notes.claimAfterRead :', replace: '(false ? notes.claimAfterRead :' },
  { id: 'refusal-claim-not-held', file: CORE, find: ': Context.refusalHold(run, call)));', replace: ': null));' },
  { id: 'halt-ignored', file: CORE, find: 'if (batch.halted) return { block: true, reason: batch.halted };', replace: 'void 0;' },
  { id: 'failed-call-does-not-halt', file: CORE, find: 'if (kind !== \'ok\') batch.halted = Context.NOTES.skipped;', replace: 'void 0;' },
  { id: 'read-does-not-pay', file: CORE, find: 'if (kind === \'ok\' && PAGE_READS[call.name] && run.debt) { run.debt = null; batch.paid = true; }', replace: 'void 0;' },
  { id: 'send-leaves-no-debt', file: CORE, find: "if (kind === 'sent' || kind === 'unknown') run.debt =", replace: 'if (false) run.debt =' },
  { id: 'unrun-call-does-not-halt', file: CORE, find: "if (event.type === 'tool_execution_end' && event.isError && run.batch && !run.batch.halted)", replace: 'if (false)' },
  { id: 'cut-off-calls-unworded', file: CORE, find: 'for (const result of turn.toolResults) result.content = [{ type: \'text\', text: notes.cutOffCall }];', replace: 'void 0;' },
  { id: 'closing-text-dropped', file: CORE, find: 'run.ending = Context.endingFor(call, textOf(hook.assistantMessage), run.kept);', replace: "run.ending = Context.endingFor(call, '', run.kept);" },
  { id: 'empty-reply-kept', file: CORE, find: 'run.agent.state.messages = run.agent.state.messages.filter((m) => m !== message);', replace: 'void 0;' },
  { id: 'notes-not-sent', file: CORE, find: "if (run.notes.length) run.agent.steer(note(run.notes.splice(0).join('\\n')));", replace: 'void 0;' },
  // ---- counters ----------------------------------------------------------------
  { id: 'repeat-note-missing', file: CORE, find: 'if (repeated) run.notes.push(', replace: 'if (false) run.notes.push(' },
  { id: 'failure-note-missing', file: CORE, find: 'if (steps.indexOf(run.failures) >= 0 && !repeated) run.notes.push(', replace: 'if (false) run.notes.push(' },
  { id: 'sent-counts-as-failure', file: CORE, find: "if (outcome.kind !== 'failed' && outcome.kind !== 'undelivered') return;", replace: "if (outcome.kind !== 'failed' && outcome.kind !== 'undelivered' && outcome.kind !== 'sent') return;" },
  { id: 'success-keeps-streak', file: CORE, find: 'run.failures = 0;', replace: 'void 0;' },
  { id: 'effect-keeps-count', file: CORE, find: 'if (outcome !== Tools.OUTCOME.unchecked) delete bucket[key];', replace: 'void 0;' },
  { id: 'count-not-per-address', file: CORE, find: 'const bucket = run.tally[run.lastUrl] || (run.tally[run.lastUrl] = {});', replace: 'const bucket = run.tally.all || (run.tally.all = {});' },
  { id: 'would-stop-not-logged', file: CORE, find: "if (run.failures === last) log('warn', 'would_stop'", replace: "if (false) log('warn', 'would_stop'" },
  // ---- context -------------------------------------------------------------------
  { id: 'no-trim', file: CORE, find: 'fit(run, turn, blank.trim);', replace: 'void 0;' },
  { id: 'trim-forgets-tries', file: CORE, find: 'const trimmed = Context.trim(body, target, tried(run), limit);', replace: 'const trimmed = Context.trim(body, target, [], limit);' },
  { id: 'trim-removes-below-line', file: CORE, find: "const limit = hard ? target : whole - (size - Math.floor(run.budget.trimAt / run.tokenScale));", replace: 'const limit = target;' },
  { id: 'trim-drops-user-messages', file: CONTEXT, find: 'if (isUsers(next[j]) || isSummary(next[j])) continue;', replace: 'if (isTask(next[j]) || isSummary(next[j])) continue;' },
  { id: 'user-message-unmarked', file: CORE, find: 'Object.assign(note(words), { fromUser: true })', replace: 'note(words)' },
  { id: 'blank-cut-off-not-counted', file: CORE, find: "Context.blankReply(run, message.stopReason === 'length' || (calls.length === 0 && !text));", replace: 'Context.blankReply(run, calls.length === 0 && !text);' },
  { id: 'blank-ending-ignored', file: CORE, find: 'if (blank.end) { run.ending = blank.end; return END; }', replace: 'void 0;' },
  { id: 'blank-trim-ignored', file: CORE, find: 'fit(run, turn, blank.trim);', replace: 'fit(run, turn, false);' },
  // ---- the summary before a trim ---------------------------------------------------
  { id: 'summary-never-asked', file: CORE, find: "const summary = hard ? '' : await summarise(run, body);", replace: "const summary = '';" },
  { id: 'summary-on-emergency-trim', file: CORE, find: "const summary = hard ? '' : await summarise(run, body);", replace: 'const summary = await summarise(run, body);' },
  { id: 'summary-not-kept', file: CORE, find: 'agent.steer(note(summary ? Context.summaryNote(added.content, summary) : added.content));', replace: 'agent.steer(note(added.content));' },
  { id: 'summary-not-scrubbed', file: CORE, find: 'const reply = await viaPort(run.model, context,', replace: 'const reply = await Pi.portStreamFn({ connect })(run.model, context,' },
  { id: 'summary-counted-as-step', file: CORE, find: 'Provider.recordUsage(run, { input, output: usage.output || 0 }, true);', replace: 'Provider.recordUsage(run, { input, output: usage.output || 0 });' },
  { id: 'summary-not-counted', file: CORE, find: 'if (input || usage.output) Provider.recordUsage(', replace: 'if (false) Provider.recordUsage(' },
  { id: 'summary-failure-ends-run', file: CORE, find: "result = { text: '', refused: (error && error.message) || String(error) };", replace: 'throw error;' },
  { id: 'summary-budget-ignored', file: CORE, find: 'run.summaryLeft -= Date.now() - startedAt;', replace: 'void 0;' },
  { id: 'summary-call-unbounded', file: CORE, find: 'timer = setTimeout(cancel, ms);', replace: 'timer = null;' },
  { id: 'summary-when-time-is-short', file: CORE, find: 'if (!budget.summaryTokens || ms < LIMITS.summaryLeastMs) return', replace: 'if (!budget.summaryTokens || ms <= 0) return' },
  { id: 'summary-local-like-remote', file: CORE, find: 'Math.min(local ? LIMITS.summaryLocalMs : LIMITS.summaryMs,', replace: 'Math.min(LIMITS.summaryMs,' },
  { id: 'summary-outlives-stop', file: CORE, find: "run.signal.addEventListener('abort', cancel, { once: true });", replace: 'void 0;' },
  { id: 'summary-stop-loses-reads', file: CORE, find: 'if (run.stopped()) return false;   // stopped meanwhile', replace: 'void 0;   // stopped meanwhile' },
  { id: 'summary-stop-then-asks', file: CORE, find: 'if (run.stopped()) return;   // during the summary', replace: 'void 0;   // during the summary' },
  { id: 'summary-old-one-stays', file: CORE, find: 'summary ? Context.withoutSummary(trimmed.history) : trimmed.history', replace: 'trimmed.history' },
  { id: 'summary-writes-cache', file: CORE, find: ", cacheRetention: 'none', reasoning: 'off' }", replace: ", reasoning: 'off' }" },
  { id: 'summary-without-task', file: CORE, find: '{ task: run.session.task, tokens:', replace: "{ task: '', tokens:" },
  { id: 'summary-without-address', file: CORE, find: 'details: { outcome: kind, url: run.lastUrl }', replace: 'details: { outcome: kind }' },
  { id: 'summary-removed-by-trim', file: CONTEXT, find: 'if (isUsers(next[j]) || isSummary(next[j])) continue;', replace: 'if (isUsers(next[j])) continue;' },
  { id: 'summary-from-excerpts', file: CONTEXT, find: "removed at an earlier point)' : text, result: true }", replace: "removed at an earlier point)' : clip(text, 2000), result: true }" },
  { id: 'summary-reasons', file: CORE, find: ", cacheRetention: 'none', reasoning: 'off' }", replace: ", cacheRetention: 'none' }" },
  { id: 'summary-keeps-made-up-figure', file: CONTEXT, find: 'return unshown.length === 0;', replace: 'return true;' },
  { id: 'summary-made-up-believed', file: CONTEXT, find: 'if (invented.size > 2 || !text)', replace: 'if (!text)' },
  { id: 'summary-drops-counts', file: CONTEXT, find: '.filter((number) => isFigure(number) && !shown.has(number.value))', replace: '.filter((number) => !shown.has(number.value))' },
  { id: 'summary-drops-other-spelling', file: CONTEXT, find: "value: digits.includes('.') ? digits.replace(/\\.?0+$/, '') : digits", replace: 'value: found' },
  { id: 'summary-drops-addresses', file: CONTEXT, find: "numbersIn(line.replace(/https?:\\/\\/\\S+/g, ' '))", replace: 'numbersIn(line)' },
  { id: 'summary-room-over-model', file: CORE, find: 'Math.min(run.model.maxTokens || Infinity, budget.summaryTokens + 2 * run.outputCap)', replace: '(budget.summaryTokens + 2 * run.outputCap)' },
  { id: 'summary-marker-missing', file: CORE, find: "run.setInFlight({ phase: 'model' });\n        overlay(run, 'thinking', 'Summarising earlier steps');", replace: "overlay(run, 'thinking', 'Summarising earlier steps');" },
  { id: 'summary-not-updated', file: CONTEXT, find: 'const previous = lastSummary(history);', replace: "const previous = '';" },
  // ---- one call beside the runs, and the title of a long task ------------------------
  { id: 'ask-empty-piece-passes', file: CORE, find: '/_delta$/.test(event.type) && event.delta', replace: '/_delta$/.test(event.type)' },
  { id: 'ask-waits-for-whole-reply', file: CORE, find: 'if (want.firstWords) {', replace: 'if (false) {' },
  { id: 'ask-refusal-passes', file: CORE, find: "if (failedTurn(reply)) throw new Error(reply.errorMessage || 'the provider returned no reply');", replace: 'void 0;' },
  { id: 'ask-quotes-raw-json', file: CORE, find: "'The provider did not answer within ' + Math.round(want.ms / 1000) + ' seconds.' : plainly(text) }", replace: "'The provider did not answer within ' + Math.round(want.ms / 1000) + ' seconds.' : text }" },
  { id: 'ask-status-dropped', file: CORE, find: "return typeof said === 'string' && said ? (status ? status + ': ' : '') + said : text;", replace: "return typeof said === 'string' && said ? said : text;" },
  { id: 'ask-unbounded', file: CORE, find: 'const timer = setTimeout(() => { answer.timedOut = true; cancel(); }, want.ms);', replace: 'const timer = null;' },
  { id: 'ask-timeout-reads-as-abort', file: CORE, find: 'answer.timedOut = true; cancel();', replace: 'cancel();' },
  { id: 'ask-cannot-be-called-off', file: CORE, find: "if (want.signal) want.signal.addEventListener('abort', cancel, { once: true });", replace: 'void 0;' },
  { id: 'ask-retries', file: CORE, find: "apiKey: want.apiKey || '', maxRetries: 0, cacheRetention: 'none' }", replace: "apiKey: want.apiKey || '', cacheRetention: 'none' }" },
  { id: 'ask-ignores-address', file: CORE, find: "const baseUrl = providerKey === 'custom' ? endpoint :", replace: "const baseUrl = providerKey === 'custom' ? undefined :" },
  { id: 'ask-local-address-as-typed', file: CORE, find: "base.normalizeProviderBaseUrl('lmstudio', endpoint) + '/v1'", replace: 'endpoint' },
  { id: 'title-never-asked', file: CORE, find: 'titleFor(run).catch(() => {});', replace: 'void 0;' },
  { id: 'title-for-short-task', file: CORE, find: 'if (task.length <= 40) return;', replace: 'void 0;' },
  { id: 'title-holds-run-up', file: CORE, find: 'titleFor(run).catch(() => {});', replace: 'await titleFor(run).catch(() => {});' },
  { id: 'title-asked-of-local-model', file: CORE, find: "if (settings.providerKey === 'lmstudio') { session.taskSummary =", replace: 'if (false) { session.taskSummary =' },
  { id: 'title-reasons', file: CORE, find: "apiKey: run.apiKey, reasoning: 'off',\n", replace: 'apiKey: run.apiKey,\n' },
  { id: 'title-not-counted', file: CORE, find: 'if (reply.input || reply.output) Provider.recordUsage(run, reply, true);', replace: 'void 0;' },
  { id: 'title-counted-as-step', file: CORE, find: 'if (reply.input || reply.output) Provider.recordUsage(run, reply, true);', replace: 'if (reply.input || reply.output) Provider.recordUsage(run, reply);' },
  { id: 'title-not-metered', file: CORE, find: 'if (reply.input || reply.output) meter(run, { usage: { input: reply.input, output: reply.output } });', replace: 'void 0;' },
  { id: 'title-too-long-kept', file: CORE, find: 'reply.text.length <= 60 ? reply.text : reply.text.slice(0, 40)', replace: 'reply.text' },
  { id: 'summary-trusted', file: CONTEXT, find: "noteText + '\\n\\n' + SUMMARY_TRUST + '\\n'", replace: "noteText + '\\n\\nSummary:\\n'" },
  { id: 'summary-cut-off-kept', file: CONTEXT, find: "if (m.stopReason === 'length') return refuse(", replace: "if (false) return refuse(" },
  { id: 'summary-tool-call-kept', file: CONTEXT, find: "if (blocks.some((b) => b && b.type === 'toolCall')) return refuse(", replace: "if (false) return refuse(" },
  { id: 'summary-page-closes-tags', file: CONTEXT, find: 'for (const part of parts) part.text = fenced(part.text);', replace: 'void 0;' },
  { id: 'summary-speaks-as-harness', file: CONTEXT, find: ".replace(/^([ \\t]*)Note:/gim, '$1Noted:')", replace: '' },
  { id: 'summary-over-its-limit', file: CONTEXT, find: 'if (text.length <= most) return', replace: 'if (text) return' },
  { id: 'summary-request-too-long', file: CONTEXT, find: 'for (const part of results) if (part.text.length > level)', replace: 'for (const part of results) if (false)' },
  { id: 'trim-not-in-turn', file: CORE, find: 'if (turn) turn.context.messages.splice(0, turn.context.messages.length, ...next);', replace: 'void 0;' },
  { id: 'provider-count-ignored', file: CORE, find: 'if (input > 0 && !run.shots.some((shot) => shot.data)) run.tokenScale =', replace: 'if (false) run.tokenScale =' },
  { id: 'address-change-unsaid', file: CORE, find: 'if (tab && tab.url && run.lastUrl && tab.url !== run.lastUrl) notes.push(', replace: 'if (false) notes.push(' },
  { id: 'new-tab-unannounced', file: CORE, find: 'for (const opened of await Tools.newTabs(run)) notes.push(Context.NOTES.newTab(opened));', replace: 'void 0;' },
  { id: 'screenshot-not-attached', file: CORE, find: 'if (shot) content.push({ type: \'image\', data: shot.data, mimeType: shot.mimeType });', replace: 'void 0;' },
  { id: 'images-kept-everywhere', file: CORE, find: "if (run.settings.providerKey !== 'anthropic') {", replace: 'if (false) {' },
  { id: 'images-dropped-for-anthropic', file: CORE, find: "if (run.settings.providerKey !== 'anthropic') {", replace: 'if (true) {' },
  // ---- sign-in, recording, the marker ------------------------------------------
  { id: 'sign-in-first-skipped', file: CORE, find: '    if (!(await Tools.signIn(run))) return;\n', replace: '' },
  { id: 'sign-in-stop-ignored', file: CORE, find: '    if (!(await Tools.signIn(run))) return;\n', replace: '    await Tools.signIn(run);\n' },
  { id: 'sign-in-later-unsaid', file: CORE, find: 'for (const entry of run.history.splice(0)) run.agent.steer(note(entry.content));', replace: 'void 0;' },
  { id: 'recording-not-ended', file: CORE, find: 'await Tools.endRecording(sessionId);', replace: 'void 0;' },
  { id: 'marker-left', file: CORE, find: 'await state.clearMarker();', replace: 'void 0;' },
  { id: 'marker-misses-model', file: CORE, find: "run.setInFlight({ phase: 'model' });\n      overlay(run, 'thinking', run.wrapping", replace: "overlay(run, 'thinking', run.wrapping" },
  // ---- stop, closing, busy -----------------------------------------------------
  { id: 'stop-does-not-abort', file: CORE, find: "run.signal.addEventListener('abort', () => run.agent.abort(), { once: true });", replace: 'void 0;' },
  { id: 'closed-session-unreported', file: CORE, find: "if (!state.ended && (session.status === 'running' || !(await state.terminalFromElsewhere(LIMITS.outsideEndMs)))) {", replace: 'if (false) {' },
  { id: 'early-stop-starts-anyway', file: CORE, find: '      if (!state.stopped()) {\n        if (busy)', replace: '      if (true) {\n        if (busy)' },
  { id: 'early-stop-turns-things-on', file: CORE, find: 'if (run.stopped()) return null;', replace: 'void 0;' },
  { id: 'stop-heard-only-after-setup', file: CORE, find: '    const state = createRun(sessionId, session, options);\n', replace: '    const state = createRun(sessionId, session, options); state.unwatch(); session._stopAbortController = null;\n' },
  { id: 'busy-ignores-loops', file: CORE, find: 'other._loopStarted === true', replace: 'false' },
  { id: 'busy-not-checked', file: CORE, find: 'const busy = tabBusy(options.activeSessions, session.tabId, sessionId);', replace: 'const busy = false;' },
  { id: 'steer-takes-anything', file: CORE, find: "if (!words || (!state && starting !== true)) return false;", replace: "if (!state && starting !== true) return false;" },
  { id: 'steer-after-the-end', file: CORE, find: 'if (state.ended || state.stopped()) return false;', replace: 'void 0;' },
  { id: 'steer-to-any-session', file: CORE, find: '(!state && starting !== true)', replace: 'false' },
  { id: 'early-message-dropped', file: CORE, find: 'for (const message of takeEarly(sessionId)) take(state, message);', replace: 'takeEarly(sessionId);' },
  { id: 'message-before-agent-unsent', file: CORE, find: 'for (const message of run.unread) run.agent.steer(message);', replace: 'void 0;' },
  { id: 'early-message-not-handed-back', file: CORE, find: 'takeEarly(sessionId).map(textOf);', replace: '[];' },
  { id: 'early-message-outlives-session', file: CORE, find: 'if (!session) { early.delete(sessionId); return; }', replace: 'if (!session) return;' },
  { id: 'start-not-told', file: BACKGROUND, find: 'FsbPiLoop.steer(request.sessionId, request.text, starting);', replace: 'FsbPiLoop.steer(request.sessionId, request.text);' },
  { id: 'unreached-page-drops-unread', file: BACKGROUND, find: '          ...(unread.length ? { unread } : {})\n', replace: '' },
  { id: 'steer-during-report', file: CORE, find: 'if (state.ending || state.wrapping || state.limit) return false;', replace: 'void 0;' },
  { id: 'claim-before-message-read', file: CORE, find: 'if (run.unread.size) { batch.halted = notes.skipped; return { block: true, reason: UNREAD_HOLD }; }', replace: 'void 0;' },
  { id: 'unread-not-handed-back', file: CORE, find: '}, unread.length ? { unread } : {}));', replace: '}, {}));' },
  { id: 'message-never-marked-read', file: CORE, find: "if (event.type === 'message_end' && event.message && event.message.role === 'user') run.unread.delete(event.message);", replace: 'void 0;' },
  { id: 'stop-takes-no-unread', file: CORE, find: 'return state ? handBack(state) : takeEarly(sessionId).map(textOf);', replace: 'return state ? [] : takeEarly(sessionId).map(textOf);' },
  { id: 'stop-drops-unread', file: BACKGROUND, find: '        timestamp: Date.now(),\n        ...(unread.length ? { unread } : {})\n', replace: '        timestamp: Date.now()\n' },
  { id: 'steered-password-refused', file: CORE, find: '    state.given.push(textOf(message));\n', replace: '' },
  { id: 'earlier-task-password-refused', file: CORE, find: 'state.given.push(...earlierTasks(state.earlier));', replace: 'void 0;' },
  // visual_reason: the user sees it, the page and the counters never do.
  { id: 'reason-not-declared', file: TOOLS, find: "const HIDDEN_FIELDS = ['client',", replace: "const HIDDEN_FIELDS = ['visual_reason', 'client'," },
  { id: 'reason-missing-accepted', file: TOOLS, find: 'if (!reason && def &&', replace: 'if (false && def &&' },
  { id: 'reason-reaches-page', file: TOOLS, find: 'const args = Context.bare(call.args);', replace: 'const args = call.args || {};' },
  { id: 'reason-in-action-history', file: TOOLS, find: 'params: Context.bare(call.args), result:', replace: 'params: call.args, result:' },
  { id: 'reason-not-first', file: CONTEXT, find: "const reason = (calls || []).map(reasonOf).find(Boolean) || last;", replace: "const reason = String(text || '').trim() ? '' : ((calls || []).map(reasonOf).find(Boolean) || last);" },
  { id: 'last-reason-forgotten', file: TOOLS, find: 'Context.overlayLine(text, calls, run.reason)', replace: "Context.overlayLine(text, calls, '')" },
  { id: 'last-reason-never-kept', file: TOOLS, find: 'if (reason) run.reason = scrub(tabId, reason);', replace: 'void 0;' },
  { id: 'status-line-not-scrubbed', file: TOOLS, find: 'run.lastLine = scrub(run.session.tabId, Context.overlayLine(text, calls, run.reason));', replace: 'run.lastLine = Context.overlayLine(text, calls, run.reason);' },
  { id: 'status-not-marked-as-reason', file: CORE, find: "': ' + detail, visualReason: detail,", replace: "': ' + detail," },
  { id: 'status-of-the-first-call-only', file: CORE, find: "overlay(run, 'acting', Tools.statusLine(run, textOf(hook.assistantMessage), [call]));", replace: "overlay(run, 'acting', run.lastLine);" },
  { id: 'reason-hides-a-repeat', file: CORE, find: 'JSON.stringify(Context.bare(call.args)), 200)', replace: 'JSON.stringify(call.args), 200)' },
  { id: 'reason-hides-a-same-result', file: CONTEXT, find: 'fingerprint(JSON.stringify(bare(call.args)))', replace: 'fingerprint(JSON.stringify(call.args))' },
  { id: 'tick-sends-the-pill-too', file: TOOLS, find: 'isFinal: false, broadcast: false });', replace: 'isFinal: false });' },
  { id: 'tick-names-the-tool', file: TOOLS, find: "visualReason: run.reason || Context.toolLabel(call.name, call.args), driver:", replace: "visualReason: 'autopilot-tool-dispatch:' + call.name, driver:" },
  { id: 'recording-label-is-the-tool', file: TOOLS, find: 'reason: scrub(tabId, Context.reasonOf(call) || Context.toolLabel(call.name, call.args))', replace: 'reason: call.name' },
  { id: 'same-result-note-missing', file: CORE, find: 'if (same.note) run.notes.push(same.note);', replace: 'void 0;' },
  { id: 'same-result-note-for-failures', file: CORE, find: "const same = Context.sameResult(run, run.lastUrl, call, text);\n    if (outcome.kind === 'ok') {", replace: "const same = Context.sameResult(run, run.lastUrl, call, text);\n    if (same.note) run.notes.push(same.note);\n    if (outcome.kind === 'ok') {" },
  { id: 'same-result-would-stop-not-logged', file: CORE, find: "if (same.count === last) log('warn', 'would_stop'", replace: "if (false) log('warn', 'would_stop'" },
  { id: 'same-result-wrong-text', file: CORE, find: 'count(run, call, result.outcome, result.text);', replace: 'count(run, call, result.outcome, call.name);' },
  { id: 'execute-js-shared-text', file: TOOLS, find: 'const description = (own.description || plainText(t.description))', replace: 'const description = (plainText(t.description))' },
  { id: 'execute-js-first', file: TOOLS, find: 'const ordered = shared.filter((t) => !LOOP_TEXT[t.name]).concat(fallbacks, vaultTools());', replace: 'const ordered = shared.concat(vaultTools());' },
  { id: 'answer-not-kept', file: CONTEXT, find: "run.kept = calls > 0 ? '' : (!said ? before : (cutOff ? '' : said));", replace: "run.kept = '';" },
  { id: 'kept-through-calls', file: CONTEXT, find: "run.kept = calls > 0 ? '' : (!said ? before : (cutOff ? '' : said));", replace: "run.kept = calls > 0 ? before : (!said ? before : (cutOff ? '' : said));" },
  { id: 'kept-dropped-by-empty-reply', file: CONTEXT, find: "run.kept = calls > 0 ? '' : (!said ? before : (cutOff ? '' : said));", replace: "run.kept = calls > 0 ? '' : (!said ? '' : (cutOff ? '' : said));" },
  { id: 'kept-cut-off-text', file: CONTEXT, find: "run.kept = calls > 0 ? '' : (!said ? before : (cutOff ? '' : said));", replace: "run.kept = calls > 0 ? '' : (!said ? before : said);" },
  { id: 'kept-not-used', file: CONTEXT, find: 'const extra = text(kept).length > text(said).length ? text(kept) : text(said);', replace: 'const extra = text(said);' },
  { id: 'kept-over-longer-said', file: CONTEXT, find: 'const extra = text(kept).length > text(said).length ? text(kept) : text(said);', replace: 'const extra = text(kept) || text(said);' },
  { id: 'text-only-note-unchanged', file: CONTEXT, find: 'so nothing happened on the page. If it is your answer, end the run with complete_task and put the answer in its summary. Otherwise continue with a tool call, or end with partial_task or fail_task.', replace: 'so nothing happened. Continue with a tool call, or end the run with complete_task, partial_task or fail_task.' },
  { id: 'pi-kept-not-passed', file: CORE, find: 'run.ending = Context.endingFor(call, textOf(hook.assistantMessage), run.kept);', replace: 'run.ending = Context.endingFor(call, textOf(hook.assistantMessage));' },
  { id: 'pi-answer-never-kept', file: CORE, find: "    Context.keepAnswer(run, text, calls.length, message.stopReason === 'length');   // for the next reply's closing call\n", replace: '' },
  { id: 'pi-cut-off-not-told', file: CORE, find: "Context.keepAnswer(run, text, calls.length, message.stopReason === 'length');", replace: 'Context.keepAnswer(run, text, calls.length, false);' },
  { id: 'address-only-on-change', file: TOOLS, find: "if (facts.urlAfter && (NAVIGATION[name] || facts.urlAfter !== facts.urlBefore)) lines.push('address: ' + facts.urlAfter);", replace: "if (facts.urlAfter && facts.urlAfter !== facts.urlBefore) lines.push('address: ' + facts.urlAfter);" },
  { id: 'bounce-unsaid', file: TOOLS, find: 'if (facts.asked && facts.urlAfter && !sameAddress(facts.asked, facts.urlAfter)) {', replace: 'if (false) {' },
  { id: 'asked-not-recorded', file: TOOLS, find: "&& call.args && typeof call.args.url === 'string') facts.asked = call.args.url;", replace: "&& call.args && typeof call.args.url === 'string') facts.asked = '';" },
  { id: 'same-address-strict', file: TOOLS, find: 'return host(a) === host(b) && path(a) === path(b);', replace: 'return a.href === b.href;' },
  { id: 'no-option-hint-kept', file: TOOLS, find: "if (typeof s === 'string' && !(noOption && /may have been removed/i.test(s))) lines.push(", replace: "if (typeof s === 'string') lines.push(" },
  { id: 'removed-hint-always-dropped', file: TOOLS, find: "if (typeof s === 'string' && !(noOption && /may have been removed/i.test(s))) lines.push(", replace: "if (typeof s === 'string' && !/may have been removed/i.test(s)) lines.push(" },
  { id: 'scope-takes-the-agents-tabs', file: TOOLS, find: 'if (run.spawned.has(id)) ids.add(id);', replace: 'ids.add(id);' },
  { id: 'spawned-tab-not-noted', file: TOOLS, find: 'opened: (id) => { run.spawned.add(id); if (attention) attention.spawned(run.sessionId, id); }', replace: 'opened: null' },
  // ---- which tab the user is shown (utils/run-attention.js) ------------------
  { id: 'model-keeps-the-active-flag', file: TOOLS, find: "const own = LOOP_TEXT[t.name] || (watched && WATCHED_TEXT[t.name]) || {};", replace: 'const own = LOOP_TEXT[t.name] || {};' },
  { id: 'run-task-loses-the-active-flag', file: TOOLS, find: 'const watched = !(options && options.watched === false);', replace: 'const watched = true;' },
  { id: 'run-task-list-is-the-bar-list', file: CORE, find: "watched: !(run.options && run.options.source === 'mcp') });", replace: 'watched: true });' },
  { id: 'model-flag-reaches-the-browser', file: TOOLS, find: "marked = Object.assign({}, marked, { active: false }, here", replace: 'marked = Object.assign({}, marked, here' },
  { id: 'run-task-flag-dropped', file: TOOLS, find: "if ((call.name === 'open_tab' || call.name === 'switch_tab') && !waitedFor(run)) {", replace: "if (call.name === 'open_tab' || call.name === 'switch_tab') {" },
  { id: 'new-tab-in-the-focused-window', file: TOOLS, find: '? { windowId: here.windowId, index: here.index + 1 } : {});', replace: '? {} : {});' },
  { id: 'tab-not-brought-forward', file: TOOLS, find: 'if (attention) await attention.moved(run.sessionId, left ? left.windowId : null);', replace: 'void 0;' },
  { id: 'dead-flag-advised', file: TOOLS, find: 'if (!waitedFor(run)) raw = watchedAdvice(raw);', replace: 'void 0;' },
  { id: 'run-task-advice-changed', file: TOOLS, find: 'if (!waitedFor(run)) raw = watchedAdvice(raw);', replace: 'raw = watchedAdvice(raw);' },
  { id: 'run-tab-not-brought-back', file: TOOLS, find: "if (attention && call.name !== 'open_tab' && call.name !== 'switch_tab') await attention.acting(run.sessionId, before);", replace: 'void 0;' },
  { id: 'spawned-tab-counts-as-leaving', file: TOOLS, find: ' if (attention) attention.spawned(run.sessionId, id); }', replace: ' }' },
  { id: 'run-task-run-watched', file: CORE, find: "const attention = options.source === 'mcp' || busy ? null : root.fsbRunAttention;", replace: 'const attention = busy ? null : root.fsbRunAttention;' },
  { id: 'run-never-watched', file: CORE, find: 'if (attention) attention.begin(sessionId, () => session.tabId);', replace: 'void 0;' },
  { id: 'switch-into-a-busy-tab', file: TOOLS, find: "call.name === 'switch_tab' && run.tabBusy(Number(args.tabId))", replace: 'false' },
  { id: 'insert-text-unmarked', file: TOOLS, find: "call.name === 'type_text' || call.name === 'insert_text'", replace: "call.name === 'type_text'" },
  { id: 'given-text-ignored', file: TOOLS, find: '[session.task].concat(run.given || [])', replace: '[session.task]' },
  { id: 'hook-fault-read-as-provider', file: CORE, find: 'try { return await work(...args); } catch (error) { run.internal = run.internal || error; run.agent.abort(); return fallback; }', replace: 'return work(...args);' },
  { id: 'internal-error-not-raised', file: CORE, find: '    for (;;) {\n      if (run.internal) throw run.internal;\n', replace: '    for (;;) {\n' },
  // ---- conversations that carry on, streaming -----------------------------------
  { id: 'history-not-loaded', file: CORE, find: 'try { state.earlier = await Store.load(state.conversation); }', replace: 'try { state.earlier = null; }' },
  { id: 'history-not-saved', file: CORE, find: 'await Promise.race([Store.save(run.conversation, run.agent.state.messages), sleep(LIMITS.saveMs)]);', replace: 'void 0;' },
  { id: 'history-for-mcp', file: CORE, find: "conversation: session.conversationId && options.source !== 'mcp' ? session.conversationId : null,", replace: 'conversation: session.conversationId || null,' },
  { id: 'summary-beside-history', file: CORE, find: "settings.earlier = '';   // the history itself replaces the summary of earlier runs", replace: 'void 0;' },
  { id: 'answer-blocks-saving', file: CORE, find: 'if (!run.conversation || !run.agent || run.saved) return;', replace: 'if (!run.conversation || !run.agent || run.saved || run.kept) return;' },
  { id: 'history-not-fitted', file: CORE, find: 'if (run.earlier) await fit(run, null, false);', replace: 'void 0;' },
  { id: 'history-not-in-run', file: CORE, find: 'messages: run.earlier || [] },', replace: 'messages: [] },' },
  { id: 'store-ignores-log', file: STORE, find: 'if (gone.length) drop(gone).catch(() => {});', replace: 'void 0;' },
  { id: 'store-keeps-images', file: STORE, suite: STORE_SUITE, find: "if (!Array.isArray(m.content) || !m.content.some((b) => b && b.type === 'image')) return m;", replace: 'return m;' },
  { id: 'store-keeps-failed-replies', file: STORE, suite: STORE_SUITE, find: ".filter((m) => m && m.role !== 'system' && !failed(m))", replace: ".filter((m) => m && m.role !== 'system')" },
  { id: 'store-keeps-open-calls', file: STORE, suite: STORE_SUITE, find: 'if (pending.size === 0) end = i + 1;', replace: 'end = i + 1;' },
  { id: 'store-no-size-cap', file: STORE, suite: STORE_SUITE, find: 'while (JSON.stringify(list).length > LIMITS.chars) {', replace: 'while (false) {' },
  { id: 'store-no-count-cap', file: STORE, suite: STORE_SUITE, find: 'if (ids.length > LIMITS.conversations) await backend.remove(ids.slice(LIMITS.conversations));', replace: 'void 0;' },
  { id: 'store-resave-not-newest', file: STORE, suite: STORE_SUITE, find: 'const ids = [conversationId].concat((await order()).filter((id) => id !== conversationId));', replace: 'const ids = (await order()).filter((id) => id !== conversationId).concat([conversationId]);' },
  { id: 'store-reads-order-record', file: STORE, suite: STORE_SUITE, find: "const validId = (id) => typeof id === 'string' && id.length > 0 && id !== ORDER;", replace: "const validId = (id) => typeof id === 'string';" },
  { id: 'store-empty-save-kept', file: STORE, suite: STORE_SUITE, find: 'if (!kept || kept.length === 0) { await dropNow([conversationId]); return false; }', replace: 'if (!kept) return false;' },
  { id: 'store-log-other-area', file: STORE, suite: STORE_SUITE, find: "if (area !== 'local' || !changes || !changes[LOG_KEY]) return;", replace: 'if (!changes || !changes[LOG_KEY]) return;' },
  { id: 'store-load-skips-queue', file: STORE, suite: STORE_SUITE, find: '    await queue;\n', replace: '' },
  // ---- typing in the bar while it works ------------------------------------------
  { id: 'typing-never-holds', file: CORE, find: 'const bar = Tools.isRead(call.name) ? null : root.fsbHeadsUp;', replace: 'const bar = null;' },
  { id: 'reads-wait-too', file: CORE, find: 'const bar = Tools.isRead(call.name) ? null : root.fsbHeadsUp;', replace: 'const bar = root.fsbHeadsUp;' },
  { id: 'every-call-needs-keys', file: CORE, find: 'keyboard: Tools.usesKeyboard(call.name)', replace: 'keyboard: true' },
  { id: 'hold-spends-the-run', file: CORE, find: '      Tools.giveBack(run, waited);\n', replace: '' },
  { id: 'mcp-run-gets-time-back', file: TOOLS, find: 'if (!(ms > 0) || waitedFor(run)) return;', replace: 'if (!(ms > 0)) return;' },
  { id: 'held-call-runs-anyway', file: CORE, find: 'if (waited && run.unread.size) {', replace: 'if (false) {' },
  { id: 'focus-not-given-back', file: CORE, find: '    if (bar) bar.settled(run.session.tabId);\n', replace: '' },
  // ---- messages while it works: background.js ------------------------------------
  { id: 'steer-from-content-script', file: BACKGROUND, find: 'const fromExtensionPage = !!sender && sender.id === chrome.runtime.id && !sender.tab;', replace: 'const fromExtensionPage = !!sender && sender.id === chrome.runtime.id;' },
  { id: 'steer-from-any-extension', file: BACKGROUND, find: 'const fromExtensionPage = !!sender && sender.id === chrome.runtime.id && !sender.tab;', replace: 'const fromExtensionPage = !!sender && !sender.tab;' },
  // ---- the worker half of the port (the bundle) ---------------------------------
  { id: 'port-drops-tool-choice', file: PORT, find: '    "identity",\n    "toolChoice"\n', replace: '    "identity"\n' },
  { id: 'port-skips-prepare', file: PORT, find: 'request = settings.prepare(request);', replace: 'void 0;' },
  { id: 'port-left-open', file: PORT, find: 'if (event.type === "done" || event.type === "error") end(null);', replace: 'if (event.type === "done" || event.type === "error") { over = true; stream.end(); }' },
  // ---- background.js ------------------------------------------------------------
  { id: 'busy-tab-gets-a-session', file: BACKGROUND, find: 'if (FsbPiLoop.tabBusy(activeSessions, targetTabId)) {', replace: 'if (false) {' },
  { id: 'spawned-tab-run-not-told', file: BACKGROUND, find: "if (typeof intent.opened === 'function') intent.opened(tab.id);", replace: 'void 0;' },
  { id: 'stopped-start-shows-pill', file: BACKGROUND, find: '    }, () => !isSessionTerminating(sessionId));\n', replace: '    });\n' },
  { id: 'stopped-start-blames-page', file: BACKGROUND, find: 'if (!finalHealthCheck && !isSessionTerminating(sessionId)) {', replace: 'if (!finalHealthCheck) {' },
  { id: 'late-end-takes-next-pill', file: BACKGROUND, find: 'endSessionOverlays: (ended, reason) => endSessionOverlays(ended, reason, overlayTakenFrom(sessionId)),', replace: 'endSessionOverlays,' },
  { id: 'missing-loop-unnoticed', file: BACKGROUND, find: "if (typeof FsbPiLoop === 'undefined' || !FsbPiLoop || typeof FsbPiLoop.run !== 'function') {", replace: 'if (false) {' },
  { id: 'loop-not-loaded', file: BACKGROUND, find: "\ntry { importScripts('ai/agent-loop-pi.js'); }", replace: "\ntry { void 'ai/agent-loop-pi.js'; }" },
  // ---- the offscreen host (the bundle, run by pi-bundles.test.mjs) ---------------
  { id: 'host-serves-strangers', file: HOST, suite: BUNDLES, find: 'if (!port.sender || port.sender.id !== runtime.id)', replace: 'if (false)' },
  { id: 'host-keeps-call-on-close', file: HOST, suite: BUNDLES, find: 'port.onDisconnect.addListener(() => controller.abort());', replace: 'void 0;' },
  { id: 'host-sends-listed-format', file: HOST, suite: BUNDLES, find: 'if (listed && listed.api === entry.api) return atDefaultReasoning(listed);', replace: 'if (listed) return atDefaultReasoning(listed);' },
  { id: 'host-sends-reasoning-off', file: HOST, suite: BUNDLES, find: 'else model.thinkingLevelMap = Object.assign({}, model.thinkingLevelMap, { off: null });', replace: 'else void 0;' },
  { id: 'host-sends-gemini-thinking-off', file: HOST, suite: BUNDLES, find: 'if (model.api === "google-generative-ai") model.reasoning = false;', replace: 'if (false) model.reasoning = false;' },
  { id: 'host-reasoning-off-for-listed-format', file: HOST, suite: BUNDLES, find: 'if (listed && listed.api === entry.api) return atDefaultReasoning(listed);', replace: 'if (listed && listed.api === entry.api) return Object.assign({}, listed);' },
  { id: 'host-reasoning-off-for-openrouter-format', file: HOST, suite: BUNDLES, find: 'entry.provider === "openrouter") return atDefaultReasoning(listed);', replace: 'entry.provider === "openrouter") return Object.assign({}, listed);' },
  { id: 'host-summary-reasons', file: HOST, suite: BUNDLES, find: 'if (options.reasoning === "off") model = withoutReasoning(model, options);', replace: 'if (options.reasoning === "off") delete options.reasoning;' },
  { id: 'host-asks-off-where-there-is-none', file: HOST, suite: BUNDLES, find: 'if (model.listedLevels.off === null || model.api === "google-generative-ai") options.reasoning = "minimal";', replace: 'void 0;' },
  { id: 'host-window-fixed', file: HOST, suite: BUNDLES, find: 'contextWindow: want.contextWindow > 0 ? want.contextWindow : 128e3,', replace: 'contextWindow: 128e3,' },
  { id: 'host-keeps-endpoint-path', file: HOST, suite: BUNDLES, find: '.replace(/\\/chat\\/completions$/, "")', replace: '' },
  { id: 'host-no-local-key', file: HOST, suite: BUNDLES, find: 'options.apiKey = "not-needed";', replace: 'void 0;' },
  { id: 'host-drops-status', file: HOST, suite: BUNDLES, find: 'if (wired.type === "error" && wired.error && refusedWith', replace: 'if (false' }
];

const overridesFor = (id) => runner.overridesFor(FAULTS, id);

module.exports = { FAULTS, overridesFor };

if (require.main === module) {
  runner.runFaults({ suite: 'tests/agent-loop-pi-e2e.test.js', faults: FAULTS, faultVariable: 'FSB_PI_FAULT', env: { FSB_LOADER: process.env.FSB_LOADER || 'worker' } }, process.argv.slice(2));
}
