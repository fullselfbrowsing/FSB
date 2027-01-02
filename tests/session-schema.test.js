/**
 * ai/session-schema.js: the record the MCP session recorder starts from.
 *
 * Run: node tests/session-schema.test.js
 */

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createSession, SESSION_FIELDS } = require('../extension/ai/session-schema.js');
const { readWorkerSource } = require('./helpers/worker-source.js');

const read = (file) => fs.readFileSync(path.join(__dirname, '..', 'extension', file), 'utf8');

test('a session starts with every field at its default', () => {
  assert.deepEqual(createSession(), SESSION_FIELDS);
  const session = createSession();
  assert.deepEqual([session.status, session.maxIterations, session.mode, session.animatedActionHighlights],
    ['idle', 20, 'autopilot', true]);
  assert.deepEqual([session.actionHistory, session.commands, session.allowedTabs], [[], [], []]);
  assert.deepEqual([session.totalCost, session.totalInputTokens, session.totalOutputTokens], [0, 0, 0]);
});

test('what the caller knows wins over the defaults', () => {
  const session = createSession({ sessionId: 's1', task: 'Read the page', tabId: 7, mode: 'mcp-agent', client: 'claude' });
  assert.deepEqual([session.sessionId, session.task, session.tabId, session.mode, session.client],
    ['s1', 'Read the page', 7, 'mcp-agent', 'claude']);
  assert.equal(session.status, 'idle');
});

test('two sessions share no array, and the defaults stay as they are', () => {
  const [one, two] = [createSession(), createSession()];
  one.actionHistory.push({ tool: 'click' });
  one.allowedTabs.push(1);
  assert.deepEqual([two.actionHistory, two.allowedTabs, SESSION_FIELDS.actionHistory], [[], [], []]);
});

// The first loop's state (stuck counters, page hashes, its own resume record)
// went with it. A field nobody reads makes the next reader look for a reader.
test('nothing the first loop kept for itself comes back', () => {
  const gone = ['stateHistory', 'failedAttempts', 'failedActionDetails', 'lastDOMHash', 'lastDOMSignals', 'stuckCounter',
    'consecutiveNoProgressCount', 'urlHistory', 'actionSequences', 'sequenceRepeatCount', 'agentResumeState', 'resumeSummary',
    'safetyConfig', '_nextIterationTimer', 'conversationSessions'];
  const sources = [readWorkerSource(), ...['ai/session-schema.js', 'ai/agent-loop-pi.js', 'ws/mcp-bridge-client.js'].map(read)];
  for (const name of gone) {
    assert.deepEqual(sources.map((source) => source.includes(name)), [false, false, false, false], name);
  }
});
