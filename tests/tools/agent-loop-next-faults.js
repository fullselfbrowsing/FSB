'use strict';

/**
 * Plants one fault at a time in the next agent loop and checks that
 * tests/agent-loop-e2e.test.js notices. Every fault must be caught.
 *
 *   node tests/tools/agent-loop-next-faults.js            run every fault
 *   node tests/tools/agent-loop-next-faults.js <id> ...   run the named faults
 *
 * Each fault breaks a single rule of the loop. See loop-fault-runner.js for
 * what counts as caught. FSB_LOADER picks the loader (default: worker); a
 * fault that only shows under the timer driver names it.
 */

const runner = require('./loop-fault-runner.js');

const CORE = 'ai/agent-loop-next.js';
const CONTEXT = 'ai/loop-context.js';
const PROVIDER = 'ai/loop-provider.js';
const TOOLS = 'ai/loop-tools.js';
const BACKGROUND = 'background.js';
const BRIDGE = 'ws/mcp-bridge-client.js';

const FAULTS = [
  // ---- limits --------------------------------------------------------------
  { id: 'step-limit-off-by-one', file: CORE, find: 'if (run.step + 1 >= run.settings.maxSteps) return wrapUp(', replace: 'if (run.step >= run.settings.maxSteps) return wrapUp(' },
  { id: 'time-limit-not-checked', file: CORE, find: 'if (remainingMs <= 0) return { budget: true };', replace: 'void 0;' },
  { id: 'no-time-held-for-report', file: CORE, find: 'deadline: now + settings.timeLimitMs - reserve,', replace: 'deadline: now + settings.timeLimitMs,' },
  { id: 'report-keeps-step-deadline', file: CORE, find: 'run.deadline = run.hardDeadline;', replace: 'void 0;' },
  { id: 'report-text-ignored', file: CORE, find: "const report = asked.reply ? (asked.reply.text || Context.reportFromCalls(asked.reply.calls)) : '';", replace: "const report = '';" },
  { id: 'call-started-after-limit', file: CORE, find: 'if (Date.now() >= run.deadline) { halted = notes.outOfTime;', replace: 'if (false) { halted = notes.outOfTime;' },
  { id: 'model-timeout-not-clamped', file: PROVIDER, find: 'const timeoutMs = Math.min(adaptive, remaining);', replace: 'const timeoutMs = adaptive;' },
  { id: 'tool-wait-ignores-budget', file: TOOLS, find: 'Math.min(left, cap));', replace: 'Math.min(cap, cap));' },
  { id: 'per-call-cap', file: TOOLS, find: 'callMs: 150000,', replace: 'callMs: 15000,' },
  { id: 'mcp-margin', file: PROVIDER, find: 'mcpReplyMarginMs: 30000,', replace: 'mcpReplyMarginMs: 15000,' },
  { id: 'time-from-run-start', file: CORE, find: 'const now = Math.min(Date.now(), session.startTime || Date.now());', replace: 'const now = Date.now();' },
  { id: 'mcp-cap-missing', file: PROVIDER, find: "if (options && options.source === 'mcp') timeLimitMs", replace: 'if (false) timeLimitMs' },
  { id: 'lmstudio-default-minutes', file: PROVIDER, find: 'lmstudioMinutes: 30,', replace: 'lmstudioMinutes: 10,' },
  { id: 'stored-minutes-ignored', file: PROVIDER, find: '(storedMinutes > 0 ? storedMinutes :', replace: '(false ? storedMinutes :' },
  // ---- endings -------------------------------------------------------------
  { id: 'text-and-empty-notes-swapped', file: CORE, find: '(reply.text ? notes.textOnly : notes.empty)', replace: '(reply.text ? notes.empty : notes.textOnly)' },
  { id: 'empty-assistant-turn-stored', file: CORE, find: 'if (reply.text) run.history.push(Provider.assistantMessage(providerKey, response));', replace: 'run.history.push(Provider.assistantMessage(providerKey, response));' },
  { id: 'cut-off-calls-run', file: CORE, find: 'let halted = reply.cutOff ? notes.cutOffCall : null;', replace: 'let halted = null;' },
  { id: 'cut-off-not-detected', file: PROVIDER, find: '/^(max_tokens|length|MAX_TOKENS)$/', replace: '/^(never)$/' },
  { id: 'refusal-not-terminal', file: CORE, find: 'if (reply.refused) return finalize(', replace: 'if (false) return finalize(' },
  { id: 'refusal-not-detected', file: PROVIDER, find: '/^(refusal|content_filter|SAFETY|RECITATION|PROHIBITED_CONTENT|BLOCKLIST|SPII)$/', replace: '/^(never)$/' },
  { id: 'init-failure-silent', file: CORE, find: "await finalize(state, { outcome: 'error', reason: 'error', error: (failure && failure.message) || String(failure) });", replace: 'void 0;' },
  { id: 'closed-session-silent', file: CORE, find: "if (!state.ended && (session.status === 'running' ||", replace: "if (false && (session.status === 'running' ||" },
  { id: 'silent-end-not-noticed', file: CORE, find: "(session.status === 'running' || !(await state.terminalFromElsewhere(LIMITS.outsideEndMs)))", replace: "(session.status === 'running')" },
  { id: 'stop-message-not-heard', file: CORE, find: 'run.terminalSeen = true;\n      controller.abort();', replace: 'controller.abort();' },
  { id: 'stopped-not-partial', file: CORE, find: "partial: end.outcome === 'partial' || stopped, stopped,", replace: "partial: end.outcome === 'partial', stopped," },
  { id: 'conversation-not-written', file: CORE, find: "if (typeof root.fsbPersistTerminalMessageToConversation === 'function' && session.conversationId) {", replace: 'if (false) {' },
  { id: 'cleanup-not-delayed', file: CORE, find: 'finalOverlayMs: 900', replace: 'finalOverlayMs: 0' },
  { id: 'stuck-stop-returns', file: CORE, find: 'count(run, call, result.outcome);', replace: "count(run, call, result.outcome); if (run.failures >= 8) return finalize(run, { outcome: 'stopped', reason: 'stuck_failures', summary: 'stuck' });" },
  // ---- sent, no change seen ------------------------------------------------
  { id: 'claim-accepted-with-debt', file: CORE, find: '(run.debt ? notes.claimHeld(run.debt) :', replace: '(false ? notes.claimHeld(run.debt) :' },
  { id: 'claim-beside-read-accepted', file: CORE, find: '(owed && paid ? notes.claimAfterRead : Context.refusalHold(run, call))', replace: '(Context.refusalHold(run, call))' },
  { id: 'partial-held-like-a-claim', file: CORE, find: "const held = call.name !== 'complete_task' ? null :", replace: 'const held = false ? null :' },
  { id: 'read-does-not-settle', file: CORE, find: '{ run.debt = null; paid = true; }', replace: '{ paid = true; }' },
  { id: 'sent-opens-no-debt', file: CORE, find: "if (kind === 'sent' || kind === 'unknown') run.debt =", replace: "if (kind === 'unknown') run.debt =" },
  { id: 'unknown-opens-no-debt', file: CORE, find: "if (kind === 'sent' || kind === 'unknown') run.debt =", replace: "if (kind === 'sent') run.debt =" },
  { id: 'sent-does-not-halt', file: CORE, find: "if (kind !== 'ok') halted = notes.skipped;", replace: "if (kind === 'failed' || kind === 'undelivered') halted = notes.skipped;" },
  { id: 'failure-does-not-halt', file: CORE, find: "if (kind !== 'ok') halted = notes.skipped;", replace: "if (kind === 'sent' || kind === 'unknown') halted = notes.skipped;" },
  // ---- counters ------------------------------------------------------------
  { id: 'failure-notes-off', file: CORE, find: 'if (steps.indexOf(run.failures) >= 0 && !repeated)', replace: 'if (false)' },
  { id: 'ok-keeps-failure-streak', file: CORE, find: 'run.failures = 0;', replace: 'void 0;' },
  { id: 'repeat-notes-off', file: CORE, find: "if (repeated) run.notes.push(Context.NOTES.repeats(", replace: 'if (false) run.notes.push(Context.NOTES.repeats(' },
  { id: 'tally-not-per-address', file: CORE, find: 'const bucket = run.tally[run.lastUrl] || (run.tally[run.lastUrl] = {});', replace: "const bucket = run.tally[''] || (run.tally[''] = {});" },
  { id: 'confirmed-effect-keeps-tally', file: CORE, find: 'if (outcome !== Tools.OUTCOME.unchecked) delete bucket[key];', replace: 'void 0;' },
  { id: 'would-stop-repeats-unlogged', file: CORE, find: "if (entry.count === last) log('warn', 'would_stop',", replace: "if (false) log('warn', 'would_stop'," },
  { id: 'would-stop-failures-unlogged', file: CORE, find: "if (run.failures === last) log('warn', 'would_stop',", replace: "if (false) log('warn', 'would_stop'," },
  { id: 'note-steps', file: CONTEXT, find: 'noteSteps: [3, 5, 8]', replace: 'noteSteps: [3, 5, 9]' },
  // ---- provider errors -----------------------------------------------------
  { id: 'rate-limit-uncapped', file: CORE, find: 'if (run.tries[kind] >= waits.length) {', replace: 'if (false) {' },
  { id: 'rate-limit-waits', file: CORE, find: 'rateWaits: [5000, 15000, 30000],', replace: 'rateWaits: [500, 15000, 30000],' },
  { id: 'network-retries', file: CORE, find: 'networkWaits: [2000, 5000],', replace: 'networkWaits: [2000],' },
  { id: 'auth-error-retried', file: CORE, find: 'if (status === 401 || status === 403) return', replace: 'if (status === 403) return' },
  { id: 'bad-request-retried', file: CORE, find: 'if (status === 400 || status === 404 || status === 413 || status === 422) return', replace: 'if (status === 404 || status === 413 || status === 422) return' },
  { id: 'retry-count-not-reset', file: CORE, find: 'run.tries = { rate: 0, network: 0 };', replace: 'void 0;' },
  { id: 'image-rejection-not-retried', file: CORE, find: 'if (sentImages && Provider.imageRejection(error)) {', replace: 'if (false) {' },
  { id: 'reasoning-rejection-not-retried', file: CORE, find: 'if (!run.reasoningDropped && Provider.reasoningRejection(error)) {', replace: 'if (false) {' },
  // ---- observation, context ------------------------------------------------
  { id: 'redirect-note-dropped', file: CORE, find: 'notes.push(Context.NOTES.redirect(tab.url));', replace: 'void 0;' },
  { id: 'new-tab-note-dropped', file: CORE, find: 'notes.push(Context.NOTES.newTab(opened));', replace: 'void 0;' },
  { id: 'moved-page-not-said', file: TOOLS, find: 'return done(outcome, movedBefore + detail(', replace: 'return done(outcome, detail(' },
  { id: 'never-trims', file: CORE, find: 'if (!hard && size * run.tokenScale <= run.budget.trimAt) return false;', replace: 'if (!hard) return false;' },
  { id: 'trim-removes-below-line', file: CORE, find: 'tried(run), Math.floor(run.budget.trimAt / run.tokenScale));', replace: 'tried(run));' },
  { id: 'trim-never-removes-steps', file: CONTEXT, find: 'const removing = size > (limitTokens > targetTokens ? limitTokens : targetTokens);', replace: 'const removing = false;' },
  { id: 'trim-removes-newest', file: CONTEXT, find: 'for (let i = 1; removing && i < until && size > targetTokens; i += 1) {', replace: 'for (let i = 1; removing && i < next.length && size > targetTokens; i += 1) {' },
  { id: 'trim-removes-past-target', file: CONTEXT, find: 'for (let i = 1; removing && i < until && size > targetTokens; i += 1) {', replace: 'for (let i = 1; removing && i < until; i += 1) {' },
  { id: 'trim-splits-steps', file: CONTEXT, find: 'while (end < until && !isAssistant(next[end])) end += 1;', replace: 'void 0;' },
  { id: 'trim-removal-unsaid', file: CONTEXT, find: 'NOTES.trimmed((tried || []).slice(0, 6), removed, changed)', replace: 'NOTES.trimmed((tried || []).slice(0, 6), 0, changed)' },
  { id: 'blank-never-ends', file: CONTEXT, find: 'if (run.blanks >= LIMITS.blankEnd) return', replace: 'if (false) return' },
  { id: 'blank-no-hard-trim', file: CONTEXT, find: 'return { trim: run.blanks === LIMITS.blankTrim, end: null };', replace: 'return { trim: false, end: null };' },
  { id: 'blank-count-not-reset', file: CONTEXT, find: 'run.blanks = blank ? (run.blanks || 0) + 1 : 0;', replace: 'run.blanks = blank ? (run.blanks || 0) + 1 : (run.blanks || 0);' },
  { id: 'blank-cut-off-not-counted', file: CORE, find: 'Context.blankReply(run, reply.cutOff || (reply.calls.length === 0 && !reply.text));', replace: 'Context.blankReply(run, reply.calls.length === 0 && !reply.text);' },
  { id: 'blank-ending-ignored', file: CORE, find: 'if (blank.end) return finalize(run, blank.end);', replace: 'void 0;' },
  { id: 'blank-trim-ignored', file: CORE, find: 'if (blank.trim) fit(run, true);', replace: 'void 0;' },
  { id: 'trim-threshold', file: CONTEXT, find: 'trimAt: 0.5,', replace: 'trimAt: 5,' },
  { id: 'trim-touches-newest', file: CONTEXT, find: 'trimKeepSteps: 2,', replace: 'trimKeepSteps: 0,' },
  { id: 'trim-keeps-no-excerpt', file: CONTEXT, find: 'readExcerpt: 1200,', replace: 'readExcerpt: 0,' },
  { id: 'trim-forgets-what-was-tried', file: CONTEXT, find: "(tried.length ? ' Already tried without a confirmed effect: ' + tried.join('; ') + '.' : '')", replace: "('')" },
  { id: 'trim-keeps-reasoning', file: CONTEXT, find: 'const kept = withoutReasoning(next);', replace: 'const kept = next;' },
  { id: 'result-not-capped', file: TOOLS, find: 'const cut = body && body.length > max ?', replace: 'const cut = false ?' },
  { id: 'window-from-discovery-ignored', file: PROVIDER, find: "if (typeof size === 'number' && size > 0) return size;", replace: 'void 0;' },
  { id: 'small-window-default', file: PROVIDER, find: 'smallWindow: 32000,', replace: 'smallWindow: 128000,' },
  { id: 'follow-up-block-dropped', file: PROVIDER, find: 'if (session.conversationId) earlier = Context.earlierBlock(', replace: 'if (false) earlier = Context.earlierBlock(' },
  { id: 'follow-up-cap', file: CONTEXT, find: 'earlierChars: 1500,', replace: 'earlierChars: 15000,' },
  { id: 'first-message-lacks-page', file: CONTEXT, find: "parts.push('Current page: ' +", replace: "void ('Current page: ' +" },
  { id: 'prompt-loses-a-pinned-phrase', file: CONTEXT, find: 'RECIPE_DOM_FALLBACK_PENDING, RECIPE_LEARN_PENDING or RECIPE_EXPIRED, that capability', replace: 'RECIPE_DOM_FALLBACK_PENDING or RECIPE_LEARN_PENDING, that capability' },
  { id: 'prompt-names-run-task', file: CONTEXT, find: 'do the same task with the page tools instead.', replace: 'do the same task with run_task or the page tools instead.' },
  { id: 'overlay-ignores-model-words', file: CONTEXT, find: 'if (line) return clip(line, LIMITS.overlayChars);', replace: 'void 0;' },
  { id: 'restart-text-lacks-action', file: CONTEXT, find: "(inFlight.label || inFlight.tool || 'an action')", replace: "('an action')" },
  // ---- requests ------------------------------------------------------------
  { id: 'anthropic-history-not-marked', file: PROVIDER, find: 'if (extra) {\n        conversation = conversation.slice();', replace: 'if (false) {\n        conversation = conversation.slice();' },
  { id: 'gemini-turns-not-merged', file: PROVIDER, find: 'if (extra) contents = mergeGeminiTurns(contents);', replace: 'void 0;' },
  { id: 'gemini-output-cap-missing', file: PROVIDER, find: 'generationConfig: extra ? { temperature: 0, maxOutputTokens: cap } : { temperature: 0 }', replace: 'generationConfig: { temperature: 0 }' },
  { id: 'output-cap', file: PROVIDER, find: 'outputCap: 4096,', replace: 'outputCap: 1024,' },
  // old-call-shape-differs(-chat) held the seeded 'Begin.' turn byte-equal to
  // the old loop's request. That loop is gone, so they were retired with it.
  { id: 'note-dropped-chat', file: PROVIDER, find: 'if (note) messages.push(userMessage(note));', replace: 'void 0;' },
  { id: 'note-dropped-anthropic', file: PROVIDER, find: "if (note) blocks.push({ type: 'text', text: note });", replace: 'void 0;' },
  { id: 'note-dropped-gemini', file: PROVIDER, find: "if (note) turns.push({ role: 'user', parts: [{ text: note }] });", replace: 'void 0;' },
  { id: 'error-flag-missing', file: PROVIDER, find: 'r.isError ? { is_error: true } : {}', replace: '{}' },
  { id: 'broken-arguments-stored', file: PROVIDER, find: "{ arguments: '{}' }", replace: '{ arguments: text }' },
  { id: 'screenshots-resent', file: CORE, find: "if (settings.providerKey !== 'anthropic') shot.data = null;", replace: 'void 0;' },
  { id: 'anthropic-drops-screenshots', file: CORE, find: "if (settings.providerKey !== 'anthropic') shot.data = null;", replace: 'shot.data = null;' },
  { id: 'screenshot-cap', file: PROVIDER, find: 'screenshotsPerRun: 12', replace: 'screenshotsPerRun: 13' },
  { id: 'capability-switch-ignored', file: PROVIDER, find: 'capabilityTools: stored.fsbLoopCapabilityTools !== false,', replace: 'capabilityTools: true,' },
  { id: 'usage-not-tracked', file: PROVIDER, find: "if (typeof initializeAnalytics === 'function') initializeAnalytics()", replace: 'if (false) initializeAnalytics()' },
  // ---- tools ---------------------------------------------------------------
  { id: 'narration-tool-declared', file: TOOLS, find: "'close_tab', 'report_progress', 'search_memory',", replace: "'close_tab', 'search_memory'," },
  { id: 'mcp-field-declared', file: TOOLS, find: "const HIDDEN_FIELDS = ['visual_reason',", replace: "const HIDDEN_FIELDS = [" },
  { id: 'multi-agent-text-kept', file: TOOLS, find: ".replace(/\\s*Multi-agent:[\\s\\S]*$/, '')", replace: '' },
  { id: 'same-result-note-missing', file: CORE, find: 'if (same.note) run.notes.push(same.note);', replace: 'void 0;' },
  { id: 'same-result-note-for-failures', file: CORE, find: "const same = Context.sameResult(run, run.lastUrl, call, text);\n    if (outcome.kind === 'ok') {", replace: "const same = Context.sameResult(run, run.lastUrl, call, text);\n    if (same.note) run.notes.push(same.note);\n    if (outcome.kind === 'ok') {" },
  { id: 'same-result-would-stop-not-logged', file: CORE, find: "if (same.count === last) log('warn', 'would_stop'", replace: "if (false) log('warn', 'would_stop'" },
  { id: 'same-result-wrong-text', file: CORE, find: 'count(run, call, result.outcome, result.text);', replace: 'count(run, call, result.outcome, call.name);' },
  { id: 'same-result-not-per-address', file: CONTEXT, find: 'const page = book[address] || (book[address] = {});', replace: 'const page = book.all || (book.all = {});' },
  { id: 'same-result-not-in-a-row', file: CONTEXT, find: 'if (!entry || entry.hash !== hash) {', replace: 'if (!entry) {' },
  { id: 'same-result-no-later-notes', file: CONTEXT, find: ' || (entry.count > last && entry.count % last === 0);', replace: ';' },
  { id: 'same-result-every-call', file: CONTEXT, find: "const key = call.name + ' ' + fingerprint(JSON.stringify(call.args || {}));", replace: "const key = 'any';" },
  { id: 'execute-js-shared-text', file: TOOLS, find: 'const description = (own.description || plainText(t.description))', replace: 'const description = (plainText(t.description))' },
  { id: 'execute-js-shared-field', file: TOOLS, find: 'own.fields && own.fields[key] ? own.fields[key] :', replace: 'false ? own.fields[key] :' },
  { id: 'execute-js-first', file: TOOLS, find: 'const ordered = shared.filter((t) => !LOOP_TEXT[t.name]).concat(fallbacks, vaultTools());', replace: 'const ordered = shared.concat(vaultTools());' },
  { id: 'capability-tools-not-declared', file: TOOLS, find: '? tools : tools.concat(CAPABILITY_TOOLS);', replace: '? tools : tools;' },
  { id: 'unknown-tool-run', file: TOOLS, find: 'if (!run.declared.has(call.name)) return done(', replace: 'if (false) return done(' },
  { id: 'broken-arguments-run', file: TOOLS, find: 'if (call.argsParseError) return done(', replace: 'if (false) return done(' },
  { id: 'stop-does-not-end-wait', file: TOOLS, find: "run.signal.addEventListener('abort', onStop, { once: true });", replace: 'void 0;' },
  { id: 'navigation-not-waited-out', file: TOOLS, find: '      await settle(run, landed);\n      after = (await tabInfo(landed)) || after;', replace: '      void 0;' },
  { id: 'foreign-tab-allowed', file: TOOLS, find: "if (call.name === 'switch_tab' && !scope(run).has(Number(args.tabId))) {", replace: 'if (false) {' },
  { id: 'all-tabs-listed', file: TOOLS, find: '.filter((t) => allowed.has(t.id))', replace: '.filter(() => true)' },
  { id: 'run-stays-on-old-tab', file: TOOLS, find: 'session.tabId = target;   // settle() then makes sure the page script is there', replace: 'void 0;' },
  { id: 'opened-tab-not-bound', file: TOOLS, find: "if (call.name === 'open_tab' && session.agentId && reg && typeof reg.bindTab === 'function') {", replace: 'if (false) {' },
  { id: 'spawn-not-bracketed', file: TOOLS, find: "const token = maySpawn && provenance && typeof provenance.begin === 'function' ?", replace: 'const token = false ?' },
  { id: 'action-marker-not-set', file: TOOLS, find: "if (acts) run.setInFlight({ phase: 'tool',", replace: "if (false) run.setInFlight({ phase: 'tool'," },
  { id: 'marker-step', file: CORE, find: "step: run.step + (action && action.phase === 'model' ? 1 : 0),", replace: 'step: run.step,' },
  { id: 'marker-left-behind', file: CORE, find: 'await state.clearMarker();', replace: 'void 0;' },
  // ---- classification ------------------------------------------------------
  { id: 'no-receiver-reads-as-success', file: TOOLS, find: 'if (r.bfCacheDetected === true || /Receiving end', replace: 'if (/Receiving end' },
  { id: 'sent-reads-as-ok', file: TOOLS, find: "if (r.mayHaveExecuted === true || r.outcome === 'unknown') return moved ? OUTCOME.changed : OUTCOME.sent;", replace: "if (r.mayHaveExecuted === true || r.outcome === 'unknown') return OUTCOME.unchecked;" },
  { id: 'value-not-recognised', file: TOOLS, find: 'if (VALUE_TOOLS[name] && (', replace: 'if (false && (' },
  { id: 'page-signal-counts-as-change', file: TOOLS, find: "'dataStateChanged', 'openChanged', 'elementLost', 'relatedVisibilityChanged'];", replace: "'dataStateChanged', 'openChanged', 'elementLost', 'relatedVisibilityChanged', 'contentChanged'];" },
  { id: 'typed-fallback-is-a-failure', file: TOOLS, find: 'if (TYPED_FALLBACKS[r.code] || TYPED_FALLBACKS[r.reason] || TYPED_FALLBACKS[r.errorCode]) return OUTCOME.undelivered;', replace: 'void 0;' },
  { id: 'timeout-is-a-failure', file: TOOLS, find: 'if (f.left && (f.left.expired || f.left.late)) return moved ? OUTCOME.changed : OUTCOME.unknown;', replace: "if (f.left && (f.left.expired || f.left.late)) return failed('timed out');" },
  { id: 'no-effect-flag-ignored', file: TOOLS, find: 'if (r.hadEffect === false) return OUTCOME.sent;', replace: 'void 0;' },
  { id: 'blocked-debugger-is-a-failure', file: TOOLS, find: "(r.retryable === true || r.code === 'TAB_NOT_FOREGROUND' || r.code === 'SCREENSHOT_DEBUGGER_BUSY')) return OUTCOME.undelivered;", replace: '(false)) return OUTCOME.undelivered;' },
  // ---- one task per tab, drivers -------------------------------------------
  { id: 'busy-tab-not-checked', file: CORE, find: 'const busy = tabBusy(options.activeSessions, session.tabId, sessionId);', replace: 'const busy = false;' },
  { id: 'old-loop-not-seen-as-busy', file: CORE, find: '(other._nextLoop === true || !!other.agentState)', replace: '(other._nextLoop === true)' },
  { id: 'refused-run-clears-overlay', file: CORE, find: 'end.keepOverlay ? { preserveFinalOverlay: true } : undefined', replace: 'undefined' },
  { id: 'timer-driver-takes-one-step', file: CORE, env: { FSB_DRIVER: 'timer' }, find: 'if (more) run.session._nextIterationTimer = setTimeout(tick, 0); else resolve();', replace: 'resolve();' },
  { id: 'module-load-not-required', file: CORE, find: "if (!root.FsbLoopTools) importScripts('ai/loop-tools.js');", replace: 'void 0;' },
  // ---- found by review: one fault per fix ------------------------------------
  { id: 'reply-after-stop-honoured', file: CORE, find: 'if (asked.stopped || run.stopped()) return false;   // a reply that arrives', replace: 'if (asked.stopped) return false;   // a reply that arrives' },
  { id: 'claim-after-stop-honoured', file: CORE, find: 'if (ending) return run.stopped() ? false : finalize(run, ending);', replace: 'if (ending) return finalize(run, ending);' },
  { id: 'heard-message-does-not-abort', file: CORE, find: 'controller.abort();   // whatever the run is waiting on, it is over', replace: 'void 0;' },
  { id: 'malformed-reply-accepted', file: CORE, find: 'if (reply.malformed) throw new Error(', replace: 'if (false) throw new Error(' },
  { id: 'prompt-block-not-a-refusal', file: PROVIDER, find: "(blocked ? 'SAFETY' : '')", replace: "('')" },
  { id: 'gemini-ids-repeat', file: PROVIDER, find: "c.id = 'gemini-call-' + (serial || 0) + '-' + i;", replace: 'void 0;' },
  { id: 'prompt-names-undeclared-tool', file: CONTEXT, find: 'Never type made-up credentials and never create an account.', replace: 'Never type made-up credentials. Use fill_credential at most once.' },
  { id: 'screenshot-settles-debt', file: CORE, find: 'get_attribute: 1, read_sheet: 1 };', replace: 'get_attribute: 1, read_sheet: 1, capture_screenshot: 1 };' },
  { id: 'images-captured-after-rejection', file: TOOLS, find: "if (call.name === 'capture_screenshot' && run.noImages) return", replace: 'if (false) return' },
  { id: 'image-rejection-not-said', file: CORE, find: '.concat([Provider.userMessage(Context.NOTES.noImages)])', replace: '' },
  { id: 'broken-claim-accepted', file: CORE, find: 'if (Tools.isTerminal(call.name) && !call.argsParseError) {', replace: 'if (Tools.isTerminal(call.name)) {' },
  { id: 'short-results-shortened', file: CONTEXT, find: 'trimWorth: 400,', replace: 'trimWorth: 40,' },
  { id: 'trim-miscounts-savings', file: CONTEXT, find: 'size -= Math.ceil((JSON.stringify(before).length - JSON.stringify(after).length) / 4);', replace: 'size -= Math.ceil((before.length - after.length) / 16);' },
  { id: 'reads-trimmed-first', file: CONTEXT, find: 'const order = slots.filter((s) => SNAPSHOT_TOOLS[s.name]).concat(slots.filter((s) => !SNAPSHOT_TOOLS[s.name] && !READ_TOOLS[s.name]), slots.filter((s) => READ_TOOLS[s.name]));', replace: 'const order = slots.filter((s) => READ_TOOLS[s.name]).concat(slots.filter((s) => !READ_TOOLS[s.name]));' },
  { id: 'token-count-ignored', file: CORE, find: 'if (reply.usage.input > 0 && !run.shots.some((shot) => shot.data)) run.tokenScale =', replace: 'if (false) run.tokenScale =' },
  { id: 'overflow-not-retried', file: CORE, find: 'if (!run.overflowTrimmed && (status === 400 || status === 413) &&', replace: 'if (false && (status === 400 || status === 413) &&' },
  { id: 'output-cap-never-grows', file: CORE, find: 'if (spent) run.outputCap = Math.min(run.outputCap * 2, LIMITS.outputCapMax);', replace: 'void 0;' },
  { id: 'output-cap-ceiling', file: CORE, find: 'outputCapMax: 16384,', replace: 'outputCapMax: 65536,' },
  { id: 'rejected-cap-kept', file: CORE, find: 'if (status === 400 && run.outputCap > run.settings.outputCap) {', replace: 'if (false) {' },
  { id: 'busy-ignores-the-tab', file: CORE, find: '&& other.tabId === tabId && (other._nextLoop === true', replace: '&& (other._nextLoop === true' },
  { id: 'busy-not-checked-at-start', file: BACKGROUND, find: "if (typeof FsbLoop.tabBusy === 'function' && FsbLoop.tabBusy(activeSessions, targetTabId)) {", replace: 'if (false) {' },
  { id: 'history-records-a-success', file: TOOLS, find: "const success = outcome.kind === 'ok';", replace: 'const success = true;' },
  { id: 'history-not-recorded', file: TOOLS, find: 'session.actionHistory.push({ tool: call.name,', replace: 'void ({ tool: call.name,' },
  { id: 'typed-text-in-label', file: CONTEXT, find: "const target = (typed ? '' : a.text) ||", replace: 'const target = a.text ||' },
  { id: 'sent-adds-to-streak', file: CORE, find: "if (outcome.kind !== 'failed' && outcome.kind !== 'undelivered') return;", replace: 'void 0;' },
  { id: 'undelivered-not-in-streak', file: CORE, find: "if (outcome.kind !== 'failed' && outcome.kind !== 'undelivered') return;", replace: "if (outcome.kind !== 'failed') return;" },
  { id: 'failed-reservation-ignored', file: TOOLS, find: 'if (!bound || bound.success === false) {', replace: 'if (false) {' },
  { id: 'session-not-saved', file: CORE, find: 'automationLogger.saveSession(sessionId, session);', replace: 'void 0;' },
  { id: 'final-status-not-persisted', file: CORE, find: "if (typeof options.persistSession === 'function') await options.persistSession(sessionId, session);", replace: 'void 0;' },
  { id: 'status-always-completed', file: CORE, find: "status: end.outcome === 'success' ? 'completed' : end.outcome, outcome: failed ? 'failure' : end.outcome,", replace: "status: 'completed', outcome: 'success'," },
  { id: 'usage-not-on-session', file: PROVIDER, find: 'Object.assign(session, { iterationCount: run.step, totalInputTokens: run.usage.input,', replace: 'void ({ iterationCount: run.step, totalInputTokens: run.usage.input,' },
  { id: 'cost-not-counted', file: PROVIDER, find: "if (typeof estimate === 'function') run.usage.cost +=", replace: 'if (false) run.usage.cost +=' },
  { id: 'page-script-not-put-back', file: TOOLS, find: "if (typeof root.ensureContentScriptInjected === 'function') await bounded(", replace: 'if (false) await bounded(' },
  { id: 'single-file-injected', file: TOOLS, find: 'session.tabId = target;   // settle() then makes sure the page script is there', replace: "session.tabId = target; chrome.scripting.executeScript({ target: { tabId: target }, files: ['content/messaging.js'] });" },
  { id: 'finished-task-returned', file: BRIDGE, find: " && (record.status === 'in_progress' || record.status === 'partial'))", replace: ')' },
  // ---- the restart path and the MCP snapshot --------------------------------
  { id: 'restart-ignores-marker', file: BACKGROUND, find: '? FsbLoopContext.restartText(runMarker)', replace: "? 'Session interrupted by service worker restart. Automation cannot resume.'" },
  { id: 'restart-not-recorded', file: BACKGROUND, find: 'fsbRecordInterruptedRun(persistedSession, runMarker, interruptedText);', replace: 'void 0;' },
  { id: 'restart-keeps-marker', file: BACKGROUND, find: "await chrome.storage.session.remove('fsb_run_' + sessionId);", replace: 'void 0;' },
  { id: 'restart-snapshot-without-action', file: BACKGROUND, find: "status: 'partial',\n        in_flight_action: inFlightAction,", replace: "status: 'partial'," },
  { id: 'snapshot-not-found-by-agent', file: BRIDGE, find: "if (!snapshot && typeof store.hydrate === 'function') {", replace: 'if (false) {' },
  { id: 'heartbeat-lacks-action', file: BRIDGE, find: 'in_flight_action: (session && session._inFlightAction) || null,', replace: 'in_flight_action: null,' },
  { id: 'snapshot-lacks-agent', file: BRIDGE, find: "agent_id: snapshotAgentId,\n            status: 'in_progress',\n            started_at: heartbeatStartedAt,\n            last_heartbeat_at: heartbeatStartedAt,", replace: "status: 'in_progress',\n            started_at: heartbeatStartedAt,\n            last_heartbeat_at: heartbeatStartedAt," },
  { id: 'reconnect-result-lacks-action', file: BRIDGE, find: 'in_flight_action: (snapshot && snapshot.in_flight_action) || null };', replace: 'in_flight_action: null };' },
  // ---- what v0.9.99 gave the autopilot ---------------------------------------
  { id: 'card-tools-not-declared', file: TOOLS, find: 'registry().concat(vaultTools()).filter(', replace: 'registry().filter(' },
  { id: 'card-fill-outlives-the-wait', file: TOOLS, find: 'stillRunning: () => !run.stopped() && (!wanted || wanted()),', replace: 'stillRunning: () => !run.stopped(),' },
  { id: 'card-tools-without-session', file: TOOLS, find: '      sessionId: run.sessionId\n    });', replace: '    });' },
  { id: 'result-not-scrubbed-again', file: TOOLS, find: 'raw = scrub(tabId, raw);', replace: 'void 0;' },
  { id: 'request-not-scrubbed', file: PROVIDER, find: 'const requestBody = scrubRequest(buildRequestBody(', replace: 'const requestBody = ((body) => body)(buildRequestBody(' },
  { id: 'sign-in-skipped', file: CORE, find: 'if (!(await Tools.signIn(run))) return false;', replace: 'void 0;' },
  { id: 'sign-in-stop-ignored', file: CORE, find: 'if (!(await Tools.signIn(run))) return false;', replace: 'await Tools.signIn(run);' },
  { id: 'sign-in-stop-ignored-step', file: TOOLS, find: 'if (left.stopped || run.stopped()) return false;', replace: 'void 0;' },
  { id: 'sign-in-note-dropped', file: TOOLS, find: "if (typeof left.value === 'string' && left.value) run.history.push(", replace: 'if (false) run.history.push(' },
  { id: 'actions-not-recorded', file: TOOLS, find: 'const recording = await recordStart(run, call, tabId);', replace: 'const recording = false;' },
  { id: 'unset-attribute-silent', file: TOOLS, find: "if (name === 'get_attribute') {", replace: 'if (false) {' },
  { id: 'report-in-call-dropped', file: CORE, find: '(asked.reply.text || Context.reportFromCalls(asked.reply.calls))', replace: 'asked.reply.text' },
  { id: 'recording-not-ended', file: CORE, find: 'await Tools.endRecording(sessionId);', replace: 'void 0;' },
  { id: 'refusal-claim-not-held', file: CORE, find: 'notes.claimAfterRead : Context.refusalHold(run, call)));', replace: 'notes.claimAfterRead : null));' },
  // Stage 3: the answer written beside a closing call, and made-up passwords.
  { id: 'closing-text-dropped', file: CORE, find: 'ending = Context.endingFor(call, reply.text);', replace: 'ending = Context.endingFor(call);' },
  { id: 'closing-text-replaces-summary', file: CONTEXT, find: "return !summary || extra.includes(summary) ? extra : summary + '\\n\\n' + extra;", replace: 'return extra;' },
  { id: 'closing-announcement-kept', file: CONTEXT, find: 'if (extra.length <= summary.length) return summary;', replace: 'if (!extra) return summary;' },
  { id: 'guessed-password-unmarked', file: TOOLS, find: '? Object.assign({}, args, { refuseSecret: true }) : args;', replace: '? args : args;' },
  { id: 'given-password-marked', file: TOOLS, find: "!String(session.task || '').includes(String(args.text || ''))", replace: 'true' },
  { id: 'refusal-held-every-time', file: CONTEXT, find: 'run.refusalAsked = true;', replace: 'void 0;' },
  { id: 'moved-page-not-settled', file: TOOLS, find: '|| raw.navigationTriggered || movedHere ||', replace: '|| raw.navigationTriggered ||' },
  { id: 'refusal-note-dropped', file: TOOLS, find: "(LOOP_NOTES[t.name] ? ' ' + LOOP_NOTES[t.name] : '')", replace: "''" }
];

const overridesFor = (id) => runner.overridesFor(FAULTS, id);

module.exports = { FAULTS, overridesFor };

if (require.main === module) {
  runner.runFaults({ suite: 'tests/agent-loop-e2e.test.js', faults: FAULTS, faultVariable: 'FSB_NEXT_FAULT', env: { FSB_LOADER: process.env.FSB_LOADER || 'worker', FSB_DRIVER: process.env.FSB_DRIVER || 'chain' } }, process.argv.slice(2));
}
