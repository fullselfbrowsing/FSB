'use strict';

/**
 * The frozen wire contract of the website assistant (/api/concierge).
 *
 * One plain, deeply frozen data object: the refusal reasons and their HTTP
 * statuses, the event names of the answer stream, the request bounds, the pages
 * and links the assistant may name, and the tools the model is given.
 *
 * MIRROR: showcase/angular/src/app/core/assistant/assistant-contract.ts holds the
 * part the browser needs. tests/concierge-assistant-contract.test.js compares the
 * two, so both change in the same commit.
 */

const { deepFreeze } = require('../trial/contract');

// The closed refusal enum. Each upstream reason is one the shared classifier gives.
const HTTP_STATUS_BY_REASON = {
  disabled: 503,
  not_configured: 503,
  invalid_request: 400,
  unsupported_media_type: 415,
  payload_too_large: 413,
  origin_refused: 403,
  rate_limited: 429,
  daily_limit: 429,
  busy: 503,
  spend_cap_reached: 503,
  not_found: 404,
  aborted: 499,
  timeout: 504,
  upstream_rate_limited: 502,
  upstream_auth: 502,
  upstream_billing: 502,
  unavailable_model: 502,
  upstream_rejected: 502,
  upstream_unavailable: 502,
  upstream_error: 502,
  invalid_response: 502,
  server_error: 500,
};

// Links that leave this website. The model names one; the browser owns the address
// and opens it only after the visitor agrees.
const LINKS = [
  'chromeWebStore',
  'releases',
  'issues',
  'newIssue',
  'repository',
  'clawhub',
  'clientGuide',
  'toolReference',
  'troubleshootingGuide',
];

// The questions on the Support page that can be opened, by their id there.
const SUPPORT_QUESTIONS = ['install', 'browsers', 'mcp', 'safety', 'costs'];

const CONTRACT = deepFreeze({
  BASE_PATH: '/api/concierge',
  PATHS: { ask: '/ask', speech: '/speech', status: '/status' },

  REASONS: Object.keys(HTTP_STATUS_BY_REASON),
  HTTP_STATUS_BY_REASON,

  // The answer is a server-sent event stream. `step` says what is being done, `text`
  // carries the whole answer so far, `act` asks the browser to do one thing. `done` holds
  // { ignored: true } for words that were spoken, but not to the assistant.
  EVENTS: ['step', 'text', 'act', 'done', 'error'],
  STEPS: ['searching', 'reading', 'answering'],
  ACTS: ['goToPage', 'openFaq', 'proposeLink'],

  LIMITS: {
    BODY_BYTES: 16 * 1024,
    QUESTION_CHARS: 600,
    HISTORY_TURNS: 3,
    HISTORY_ANSWER_CHARS: 900,
    QUERY_CHARS: 160,
    ISSUE_TITLE_CHARS: 120,
    ISSUE_BODY_CHARS: 1200,
    ANSWER_CHARS: 1400,
    SECTION_MAX: 40,
    // One recording: a WAV file, 16 kHz, 16 bits, one channel. The browser cuts at 26 s.
    SPEECH_SECONDS: 30,
  },

  LINKS,
  SUPPORT_QUESTIONS,
});

module.exports = { CONTRACT };
