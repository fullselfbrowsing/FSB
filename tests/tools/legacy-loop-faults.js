'use strict';

/**
 * Plants one fault at a time in today's agent loop and checks that
 * tests/agent-loop-legacy-e2e.test.js notices. Every fault must be caught.
 *
 *   node tests/tools/legacy-loop-faults.js            run every fault
 *   node tests/tools/legacy-loop-faults.js <id> ...   run the named faults
 *
 * See loop-fault-runner.js for what counts as caught.
 * FSB_LOADER picks the loader (default: worker).
 */

const runner = require('./loop-fault-runner.js');

const LOOP = 'ai/agent-loop.js';
const EXECUTOR = 'ai/tool-executor.js';

const FAULTS = [
  { id: 'attempt-stop-threshold', file: LOOP, find: 'var _META_FORCE_STOP_THRESHOLD = 6;', replace: 'var _META_FORCE_STOP_THRESHOLD = 60;' },
  { id: 'step-limit-comparison', file: LOOP, find: 'if (iterCount >= iterLimit) {', replace: 'if (iterCount > iterLimit) {' },
  { id: 'time-limit-check', file: LOOP, find: 'if (elapsed >= timeLimit) {', replace: 'if (false && elapsed >= timeLimit) {' },
  { id: 'repeat-stop-threshold', file: LOOP, find: 'var actionRepeatForceStopThreshold = 5;', replace: 'var actionRepeatForceStopThreshold = 50;' },
  { id: 'goal-stop-threshold', file: LOOP, find: 'var goalForceStop = state.goalProgressWarningCount >= 2;', replace: 'var goalForceStop = state.goalProgressWarningCount >= 20;' },
  { id: 'no-change-stop-threshold', file: LOOP, find: 'if (state.stuckWarningCount >= forceStopThreshold) {', replace: 'if (state.stuckWarningCount >= forceStopThreshold * 10) {' },
  { id: 'stuck-note-dropped', file: LOOP, find: "session.messages.push({ role: 'user', content: stuckResult.hint });", replace: 'void 0;' },
  { id: 'turn-window-size', file: LOOP, find: 'const TURN_WINDOW_MESSAGES = 12;', replace: 'const TURN_WINDOW_MESSAGES = 4;' },
  { id: 'seed-turn-anthropic', file: LOOP, find: ": [{ role: 'user', content: 'Begin.' }];", replace: ': [];' },
  { id: 'seed-turn-gemini', file: LOOP, find: "geminiContents = [{ role: 'user', parts: [{ text: 'Begin.' }] }];", replace: 'geminiContents = [];' },
  { id: 'seed-turn-chat', file: LOOP, find: ".concat([{ role: 'user', content: 'Begin.' }])", replace: '.concat([])' },
  { id: 'anthropic-tool-cache-mark', file: LOOP, find: "return { ...tool, cache_control: { type: 'ephemeral' } };", replace: 'return tool;' },
  { id: 'output-cap', file: LOOP, find: '        temperature: 0,\n        max_tokens: 4096', replace: '        temperature: 0,\n        max_tokens: 1024' },
  { id: 'text-reply-outcome', file: LOOP, find: "var terminalOutcome = createTerminalOutcome('success', {", replace: "var terminalOutcome = createTerminalOutcome('partial', {" },
  { id: 'empty-result-text', file: LOOP, find: "return terminal.summary || 'Task completed.';", replace: "return terminal.summary || 'Done.';" },
  { id: 'partial-blocker-dropped', file: LOOP, find: "if (terminal.blocker) partialParts.push('Blocker: ' + terminal.blocker);", replace: 'void 0;' },
  { id: 'fail-task-outcome', file: LOOP, find: "var errorOutcome = createTerminalOutcome('error', {", replace: "var errorOutcome = createTerminalOutcome('partial', {" },
  { id: 'malformed-args-run', file: LOOP, find: 'if (call.argsParseError) {', replace: 'if (false && call.argsParseError) {' },
  { id: 'first-result-dropped', file: LOOP, find: 'session.messages.push(resultMsg);', replace: 'if (ti > 0) session.messages.push(resultMsg);' },
  { id: 'rate-limit-wait', file: LOOP, find: 'setTimeout(function() { runAgentIteration(sessionId, options); }, 5000);', replace: 'setTimeout(function() { runAgentIteration(sessionId, options); }, 500);' },
  { id: 'network-retry-count', file: LOOP, find: 'session.agentState.iterationCount--;', replace: 'void 0;' },
  { id: 'auth-error-retried', file: LOOP, find: 'if (errStatus === 401 || errStatus === 403) {', replace: 'if (errStatus === 403) {' },
  { id: 'bad-request-retried', file: LOOP, find: 'if (errStatus === 400) {', replace: 'if (errStatus === 4000) {' },
  { id: 'usage-not-tracked', file: LOOP, find: "bgAnalytics.trackUsage(model, inputTokens, outputTokens, true, 'automation', providerKey);", replace: 'void 0;' },
  { id: 'tab-not-switched', file: LOOP, find: 'session.tabId = newTabId;', replace: 'void 0;' },
  { id: 'no-receiver-result', file: EXECUTOR, find: 'result: { bfCacheDetected: true, currentUrl: tab?.url }', replace: "result: { bfCacheDetected: false, currentUrl: tab?.url }" },
  // Added after review: areas the first 26 did not reach.
  { id: 'usage-arguments-swapped', file: LOOP, find: "bgAnalytics.trackUsage(model, inputTokens, outputTokens, true, 'automation', providerKey);", replace: "bgAnalytics.trackUsage(model, outputTokens, inputTokens, true, 'automation', providerKey);" },
  { id: 'forbidden-retried', file: LOOP, find: 'if (errStatus === 401 || errStatus === 403) {', replace: 'if (errStatus === 401) {' },
  { id: 'conversation-id-dropped', file: LOOP, find: "conversationId: sess.conversationId || null,\n        historySessionId: sess.historySessionId || sid,", replace: "conversationId: null,\n        historySessionId: sess.historySessionId || sid," },
  { id: 'final-persist-dropped', file: LOOP, find: 'await persist(sessionId, session);\n        await finalizeSession(sessionId, session, successOutcome);', replace: 'await finalizeSession(sessionId, session, successOutcome);' },
  { id: 'summary-lines', file: LOOP, find: 'const TURN_WINDOW_SUMMARY_LINES = 8;', replace: 'const TURN_WINDOW_SUMMARY_LINES = 1;' },
  { id: 'narration-throws', file: LOOP, find: 'result = { success: true, hadEffect: false, error: null, navigationTriggered: false, result: { displayed: true } };', replace: "throw new TypeError('boom');" },
  { id: 'step-crashes-before-try', file: LOOP, find: 'session.agentState.iterationCount++;\n  var iterNum', replace: 'null.x;\n  var iterNum' },
  { id: 'conversation-persist-dropped', file: LOOP, find: 'await helperHost.fsbPersistTerminalMessageToConversation(_convId, sid, _content);', replace: 'void 0;' },
  { id: 'screenshot-delivery-not-recorded', file: LOOP, find: '_al_ScreenshotAttachments.markDelivered(sessionId, session.messages);', replace: 'void 0;' },
  { id: 'snapshot-budget', file: LOOP, find: 'options: { charBudget: 12000, maxElements: 80 }', replace: 'options: { charBudget: 6000, maxElements: 80 }' },
  { id: 'capability-call-unrouted', file: EXECUTOR, find: 'if (CAPABILITY_TOOL_NAMES.has(name)) {', replace: 'if (false) {' },
  { id: 'init-failure-keeps-overlay', file: LOOP, find: "await options.endSessionOverlays(session, 'error');", replace: 'void 0;' },
  { id: 'opened-tab-not-bound', file: LOOP, find: 'var openTabBinding = await openTabRegistry.bindTab(openTabAgentId, newTabId);', replace: 'var openTabBinding = { success: true };' },
  { id: 'cleanup-not-delayed', file: LOOP, find: 'await sleep(900);', replace: 'await sleep(0);' }
];

const overridesFor = (id) => runner.overridesFor(FAULTS, id);

module.exports = { FAULTS, overridesFor };

if (require.main === module) {
  runner.runFaults({ suite: 'tests/agent-loop-legacy-e2e.test.js', faults: FAULTS, faultVariable: 'FSB_LEGACY_FAULT', env: { FSB_LOADER: process.env.FSB_LOADER || 'worker' } }, process.argv.slice(2));
}
