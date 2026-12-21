/**
 * The messages of each conversation with the autopilot (self.FsbConversationLog):
 * pure helpers over one stored envelope, and update(), the one way the worker
 * writes it. utils/heads-up-controller.js uses it, and background.js for a
 * run's last message.
 *
 * Storage key: 'fsbConversationMessages' (CONTEXT D-01 + D-02).
 * Envelope: { v: 1, byConv: { '<convId>': log, ... }, lru: ['<convId>', ...] }.
 * Log: { v: 1, messages: [{role, content, timestamp, kind}, ...], lastWriteAt, createdAt,
 *        outcome? }. outcome: how the last task ended, for a run that leaves no
 *        session behind (a coding agent's). The next task clears it.
 * Cap: 50 conversations; tail-eviction on 51st insert (D-04).
 *
 * The caller passes the storage area, so tests need no chrome.
 *
 * Loaded by the service worker as a classic script; exports for Node tests.
 */
(function(global) {
  'use strict';

  var STORAGE_KEY = 'fsbConversationMessages';
  var DEFAULT_CAP = 50;
  var ENVELOPE_VERSION = 1;
  var ALLOWED_ROLES = { user: true, assistant: true };
  var ALLOWED_KINDS = { text: true, progress: true, tool: true, error: true };
  var ALLOWED_OUTCOMES = ['done', 'stopped', 'failed'];

  /**
   * Produce a fresh empty envelope. New object every call so callers cannot
   * accidentally share state through a shared reference.
   * @returns {object} { v: 1, byConv: {}, lru: [] }
   */
  function emptyEnvelope() {
    return { v: ENVELOPE_VERSION, byConv: {}, lru: [] };
  }

  /**
   * Defensive shape check. Required at every public-API entry so corrupted
   * envelopes (e.g., from DevTools-mutated storage) degrade safely.
   * @param {*} env
   * @returns {boolean}
   */
  function isValidEnvelope(env) {
    if (!env || typeof env !== 'object') return false;
    if (env.v !== ENVELOPE_VERSION) return false;
    if (!env.byConv || typeof env.byConv !== 'object') return false;
    if (!Array.isArray(env.lru)) return false;
    return true;
  }

  /**
   * Normalize a conversationId. Returns null on invalid input.
   * @param {*} convId
   * @returns {string|null}
   */
  function _normalizeConvId(convId) {
    if (typeof convId !== 'string') return null;
    if (convId.length === 0) return null;
    return convId;
  }

  /**
   * Move the convId to the head of the LRU list (MRU position). Idempotent on
   * missing. Mutates envelope.lru in place.
   * @param {object} envelope
   * @param {string} convId
   */
  function _touchLru(envelope, convId) {
    if (!isValidEnvelope(envelope)) return;
    var key = _normalizeConvId(convId);
    if (key === null) return;
    var idx = envelope.lru.indexOf(key);
    if (idx !== -1) envelope.lru.splice(idx, 1);
    envelope.lru.unshift(key);
  }

  /**
   * Drop entries beyond `cap` from the tail (LRU end). Idempotent. Also reaps
   * any byConv entries not present in the lru array (defense vs corruption).
   * Mutates envelope in place.
   * @param {object} envelope
   * @param {number} cap
   */
  function _enforceLruCap(envelope, cap) {
    if (!isValidEnvelope(envelope)) return;
    var effectiveCap = (typeof cap === 'number' && cap >= 0) ? cap : DEFAULT_CAP;
    while (envelope.lru.length > effectiveCap) {
      var tailKey = envelope.lru.pop();
      if (tailKey) delete envelope.byConv[tailKey];
    }
    var lruSet = {};
    for (var i = 0; i < envelope.lru.length; i++) lruSet[envelope.lru[i]] = true;
    var byConvKeys = Object.keys(envelope.byConv);
    for (var j = 0; j < byConvKeys.length; j++) {
      if (!lruSet[byConvKeys[j]]) delete envelope.byConv[byConvKeys[j]];
    }
  }

  /**
   * Validate a message payload. Rejects unknown role or kind values, missing
   * content, or non-numeric timestamp.
   * @param {*} msg
   * @returns {boolean}
   */
  function _isValidMessage(msg) {
    if (!msg || typeof msg !== 'object') return false;
    if (typeof msg.role !== 'string' || !ALLOWED_ROLES[msg.role]) return false;
    if (typeof msg.content !== 'string') return false;
    if (typeof msg.timestamp !== 'number' || !Number.isFinite(msg.timestamp)) return false;
    if (typeof msg.kind !== 'string' || !ALLOWED_KINDS[msg.kind]) return false;
    // QT-wnz Codex-4 -- OPTIONAL sessionId + terminal fields. Validate ONLY
    // when defined (preserves backward-compat: existing rows without these
    // fields keep validating).
    if (msg.sessionId !== undefined && typeof msg.sessionId !== 'string') return false;
    if (msg.terminal !== undefined && typeof msg.terminal !== 'boolean') return false;
    return true;
  }

  /**
   * Append a message to the per-convId log. Lazy-creates the per-convId log on
   * first call. Updates lastWriteAt + LRU. Enforces cap. Mutates envelope in
   * place.
   * @param {object} envelope
   * @param {string} convId
   * @param {{role:string, content:string, timestamp:number, kind:string}} msg
   * @returns {boolean} true on success, false on invalid input
   */
  function appendMessage(envelope, convId, msg) {
    if (!isValidEnvelope(envelope)) return false;
    var key = _normalizeConvId(convId);
    if (key === null) return false;
    if (!_isValidMessage(msg)) return false;
    var log = envelope.byConv[key];
    var now = Date.now();
    if (!log || typeof log !== 'object' || !Array.isArray(log.messages)) {
      log = {
        v: ENVELOPE_VERSION,
        messages: [],
        lastWriteAt: now,
        createdAt: now
      };
      envelope.byConv[key] = log;
    }
    // QT-wnz Codex-4 -- conditionally include sessionId + terminal so rows
    // without these fields look identical to pre-wnz rows (backward-compat
    // for getMessages consumers + on-disk envelope shape).
    var row = {
      role: msg.role,
      content: msg.content,
      timestamp: msg.timestamp,
      kind: msg.kind
    };
    if (typeof msg.sessionId === 'string') row.sessionId = msg.sessionId;
    if (msg.terminal === true) row.terminal = true;
    log.messages.push(row);
    if (msg.role === 'user') delete log.outcome;
    log.lastWriteAt = now;
    _touchLru(envelope, key);
    _enforceLruCap(envelope, DEFAULT_CAP);
    return true;
  }

  /**
   * Peek-only fetch. NO mutation. Returns an empty array on missing.
   * @param {object} envelope
   * @param {string} convId
   * @returns {Array}
   */
  function getMessages(envelope, convId) {
    if (!isValidEnvelope(envelope)) return [];
    var key = _normalizeConvId(convId);
    if (key === null) return [];
    var log = envelope.byConv[key];
    if (!log || !Array.isArray(log.messages)) return [];
    var out = [];
    for (var i = 0; i < log.messages.length; i++) {
      var m = log.messages[i];
      // QT-wnz Codex-4 -- conditionally include sessionId + terminal so
      // legacy consumers see identical shape; new consumers see the
      // optional fields when present.
      var row = { role: m.role, content: m.content, timestamp: m.timestamp, kind: m.kind };
      if (typeof m.sessionId === 'string') row.sessionId = m.sessionId;
      if (m.terminal === true) row.terminal = true;
      out.push(row);
    }
    return out;
  }

  /**
   * Notes how a conversation's last task ended. False when it has no messages
   * or the outcome is none of ALLOWED_OUTCOMES.
   * @param {object} envelope
   * @param {string} convId
   * @param {string} outcome
   * @returns {boolean}
   */
  function setOutcome(envelope, convId, outcome) {
    if (!getMessages(envelope, convId).length || ALLOWED_OUTCOMES.indexOf(outcome) < 0) return false;
    envelope.byConv[convId].outcome = outcome;
    return true;
  }

  /**
   * @param {object} envelope
   * @param {string} convId
   * @returns {string|null} null when nothing says how it ended
   */
  function getOutcome(envelope, convId) {
    if (!getMessages(envelope, convId).length) return null;
    var outcome = envelope.byConv[convId].outcome;
    return ALLOWED_OUTCOMES.indexOf(outcome) < 0 ? null : outcome;
  }

  /**
   * QT-wnz Codex-4 -- idempotency check for terminal completion messages.
   * Returns true if any message in convId's log has sessionId === sessionId
   * AND terminal === true. Used by utils/heads-up-controller.js to
   * skip a second write when the run already wrote its own terminal.
   *
   * @param {object} envelope
   * @param {string} convId
   * @param {string} sessionId
   * @returns {boolean}
   */
  function hasTerminalForSession(envelope, convId, sessionId) {
    if (!isValidEnvelope(envelope)) return false;
    var key = _normalizeConvId(convId);
    if (key === null) return false;
    if (typeof sessionId !== 'string' || sessionId.length === 0) return false;
    var log = envelope.byConv[key];
    if (!log || !Array.isArray(log.messages)) return false;
    for (var i = 0; i < log.messages.length; i++) {
      var m = log.messages[i];
      if (m && m.sessionId === sessionId && m.terminal === true) return true;
    }
    return false;
  }

  /**
   * Remove the conversation log entry from byConv + the lru order. Idempotent
   * on missing. Mutates envelope in place.
   * @param {object} envelope
   * @param {string} convId
   */
  function dropConversationMessages(envelope, convId) {
    if (!isValidEnvelope(envelope)) return;
    var key = _normalizeConvId(convId);
    if (key === null) return;
    delete envelope.byConv[key];
    var idx = envelope.lru.indexOf(key);
    if (idx !== -1) envelope.lru.splice(idx, 1);
  }

  // Writes in turn: a run's last message comes from two places at once.
  var writes = Promise.resolve();

  /**
   * Reads the stored envelope, lets change() edit it, and writes it back,
   * after every update asked for before it. change() returns false when there
   * is nothing to write.
   * @param {{get:function, set:function}} area - chrome.storage.local
   * @param {function(object): *} change
   * @returns {Promise<void>}
   */
  function update(area, change) {
    var task = writes.then(async function () {
      var bag = await area.get(STORAGE_KEY);
      var envelope = isValidEnvelope(bag[STORAGE_KEY]) ? bag[STORAGE_KEY] : emptyEnvelope();
      if (change(envelope) === false) return;
      var next = {};
      next[STORAGE_KEY] = envelope;
      await area.set(next);
    });
    writes = task.catch(function () {});
    return task;
  }

  var exportsObj = {
    STORAGE_KEY: STORAGE_KEY,
    DEFAULT_CAP: DEFAULT_CAP,
    ENVELOPE_VERSION: ENVELOPE_VERSION,
    emptyEnvelope: emptyEnvelope,
    isValidEnvelope: isValidEnvelope,
    appendMessage: appendMessage,
    getMessages: getMessages,
    dropConversationMessages: dropConversationMessages,
    hasTerminalForSession: hasTerminalForSession,
    setOutcome: setOutcome,
    getOutcome: getOutcome,
    _touchLru: _touchLru,
    _enforceLruCap: _enforceLruCap,
    update: update
  };

  global.FsbConversationLog = exportsObj;

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = exportsObj;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this);
