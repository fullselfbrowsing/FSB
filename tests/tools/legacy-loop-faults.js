'use strict';

/**
 * Plants one fault at a time in today's agent loop and checks that
 * tests/agent-loop-legacy-e2e.test.js notices.
 *
 *   node tests/tools/legacy-loop-faults.js            run every fault
 *   node tests/tools/legacy-loop-faults.js <id> ...   run the named faults
 *
 * A fault is a one-site edit applied to the source text as the harness loads
 * it; nothing on disk changes. The bar is MIN_CAUGHT of the faults caught.
 * FSB_LOADER picks the loader (default: worker).
 */

const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const MIN_CAUGHT = 24;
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
  { id: 'no-receiver-result', file: EXECUTOR, find: 'result: { bfCacheDetected: true, currentUrl: tab?.url }', replace: "result: { bfCacheDetected: false, currentUrl: tab?.url }" }
];

function apply(fault, source) {
  const parts = source.split(fault.find);
  if (parts.length !== 2) throw new Error('fault ' + fault.id + ': its anchor matches ' + (parts.length - 1) + ' times in ' + fault.file + ', expected 1');
  return parts.join(fault.replace);
}

function overridesFor(id) {
  const fault = FAULTS.find((f) => f.id === id);
  if (!fault) throw new Error('unknown fault: ' + id);
  return { [fault.file]: (source) => apply(fault, source) };
}

function main(ids) {
  const root = path.join(__dirname, '..', '..');
  const suite = path.join(root, 'tests', 'agent-loop-legacy-e2e.test.js');
  const chosen = ids.length ? FAULTS.filter((f) => ids.includes(f.id)) : FAULTS;
  let caught = 0;
  let stale = 0;
  for (const fault of chosen) {
    try {
      apply(fault, fs.readFileSync(path.join(root, 'extension', fault.file), 'utf8'));
    } catch (error) {
      stale += 1;
      process.stdout.write('  STALE:  ' + fault.id + ' (' + error.message + ')\n');
      continue;
    }
    const run = spawnSync(process.execPath, [suite], {
      cwd: root, encoding: 'utf8', timeout: 180000,
      env: Object.assign({}, process.env, { FSB_LEGACY_FAULT: fault.id, FSB_LOADER: process.env.FSB_LOADER || 'worker' })
    });
    const noticed = run.status !== 0;
    if (noticed) caught += 1;
    const first = (run.stdout || '').split('\n').find((line) => line.startsWith('  FAIL: '));
    process.stdout.write((noticed ? '  CAUGHT: ' : '  MISSED: ') + fault.id + (first ? '  <- ' + first.slice(8, 120) : (run.error ? '  <- ' + run.error.message : '')) + '\n');
  }
  const bar = ids.length ? chosen.length : MIN_CAUGHT;
  process.stdout.write('\n=== Faults: ' + caught + ' of ' + chosen.length + ' caught, ' + stale + ' stale (bar: ' + bar + ') ===\n');
  process.exit(caught >= bar && stale === 0 ? 0 : 1);
}

module.exports = { FAULTS, MIN_CAUGHT, overridesFor };

if (require.main === module) main(process.argv.slice(2));
