/**
 * The fields of a session record, with what each holds before anything happened.
 *
 * createSession(overrides) fills in what a caller leaves out. The MCP session
 * recorder (utils/mcp-session-recorder.js) uses it for the record it keeps of
 * an outside agent's session. An autopilot session is built where the task
 * starts (background.js handleStartAutomation), a replay where it starts.
 */

'use strict';

var SESSION_FIELDS = {
  sessionId: '',
  task: '',
  tabId: null,
  originalTabId: null,
  startUrl: null,
  status: 'idle',
  startTime: 0,
  maxIterations: 20,
  actionHistory: [],
  iterationCount: 0,
  lastUrl: null,
  allowedTabs: [],
  animatedActionHighlights: true,
  conversationId: null,
  uiSurface: null,
  historySessionId: null,
  lastTask: '',
  lastCommandAt: 0,
  commandCount: 0,
  commands: [],
  totalCost: 0,
  totalInputTokens: 0,
  totalOutputTokens: 0,
  completionMessage: null,
  error: null,
  result: null,
  outcome: null,
  outcomeDetails: null,
  mode: 'autopilot'   // autopilot, mcp-manual, mcp-agent or dashboard-remote
};

function createSession(overrides) {
  // A copy, so no two sessions share an array.
  return Object.assign(JSON.parse(JSON.stringify(SESSION_FIELDS)), overrides || {});
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { createSession, SESSION_FIELDS };
}
