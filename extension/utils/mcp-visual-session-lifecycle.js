/**
 * extension/utils/mcp-visual-session-lifecycle.js
 *
 * v0.9.62 implicit visual-session lifecycle helpers.
 *
 * Source-of-truth references:
 *   - .planning/v0.9.62-CONTRACT.md       (field-bundle keys: visual_reason, client, is_final;
 *                                          badge allowlist citation; error names)
 *   - .planning/phases/256-sliding-window-lifecycle-implicit-start-60s-death-timer-sw-eviction-replay/256-CONTEXT.md
 *                                         (per-tab entry shape; alarm + storage namespace decisions;
 *                                          MV3 SW-startup restore semantics; chrome.tabs.onRemoved cleanup)
 *
 * Purpose:
 *   Pure-helper module that owns the v0.9.62 sliding-window lifecycle state machine.
 *   Per-tab persistence in chrome.storage.session under key mcpVisualSession:<tabId>.
 *   MV3 SW-survivable death timers via chrome.alarms named mcpVisualDeath:<tabId>.
 *   Auto-clear, re-arm, restore-after-SW-eviction, and tab-close-cleanup paths.
 *
 * Important boot-order note:
 *   Importing this module does NOT change runtime behaviour on its own. Phase 256
 *   Plan 03 wires the chokepoint integration (recordVisualSessionTick calls), the
 *   chrome.alarms.onAlarm listener, the chrome.tabs.onRemoved listener, and the
 *   SW-startup restoreVisualSessionLifecyclesFromStorage call. This module exposes
 *   the helpers; the SW glue layer drives them.
 *
 * Namespace discipline (collision avoidance confirmed 2026-05-11):
 *   - Storage key prefix mcpVisualSession: does NOT collide with v0.9.36's single
 *     storage key 'fsbMcpVisualSessions' (background.js line 2098, map shape).
 *   - Alarm name prefix mcpVisualDeath: does NOT collide with 'fsb-mcp-bridge-reconnect'
 *     (MCP_RECONNECT_ALARM).
 *
 * Defense in depth:
 *   - Phase 255 (mcp/src/tools/manual.ts) rejects bad client labels with
 *     BADGE_NOT_ALLOWED at the MCP server schema layer BEFORE the bridge forwards
 *     payloads to the extension SW. recordVisualSessionTick re-runs
 *     normalizeMcpVisualClientLabel anyway (T-256-01-01) so a future caller-bypass
 *     surface cannot smuggle a freeform label into the overlay.
 *   - v0.9.60 ownership gating in _handleExecuteAction is the primary defense
 *     against cross-agent hijack on a single tab. recordVisualSessionTick still
 *     checks entry.agentId vs caller agentId on update (T-256-01-04) as
 *     belt-and-suspenders before mutating state.
 *
 * Module export pattern mirrors extension/utils/mcp-visual-session.js (v0.9.36 utils):
 *   - IIFE wraps the surface.
 *   - Public functions and constants attach to a single global namespace
 *     (globalThis.MCPVisualSessionLifecycleUtils) for SW (importScripts) consumers.
 *   - CommonJS module.exports for Node test access.
 *
 * ASCII only. No emojis. No em-dashes between sentences (uses -- per project conventions).
 */
(function(global) {
  'use strict';

  /**
   * chrome.storage.session key prefix for the v0.9.62 per-tab lifecycle entry.
   * Full key shape: 'mcpVisualSession:<tabId>'.
   */
  var MCP_VISUAL_LIFECYCLE_STORAGE_KEY_PREFIX = 'mcpVisualSession:';

  /**
   * chrome.alarms name prefix for the v0.9.62 sliding-window death timer.
   * Full name shape: 'mcpVisualDeath:<tabId>'.
   *
   * Chrome MV3 production-build alarm minimum delay is 30 seconds. The v0.9.62
   * sliding-window TTL is 60 seconds, so the death timer is comfortably above the
   * minimum and the alarm fires reliably. Test environments that load this module
   * via Node mock the chrome.alarms surface entirely.
   */
  var MCP_VISUAL_LIFECYCLE_ALARM_PREFIX = 'mcpVisualDeath:';

  /**
   * Sliding-window TTL for the implicit visual session, in milliseconds.
   * deadlineAt = lastTickAt + MCP_VISUAL_LIFECYCLE_DEATH_MS.
   *
   * Matches the v0.9.36 MCP_VISUAL_SESSION_DEGRADE_AFTER_MS (60_000 ms) so the
   * implicit lifecycle window aligns with the explicit-session degrade window
   * the overlay renderer already knows about.
   */
  var MCP_VISUAL_LIFECYCLE_DEATH_MS = 60000;

  // Worker-local capture permits. Clearing a session invalidates even ticks
  // still awaiting storage or a page broadcast; a newer tick supersedes an
  // older one without letting its late result stop the newer capture.
  var captureEpochs = new Map();

  // Storage and alarms are shared by all generations on a tab. Finish an old
  // cleanup (including the recorder's asynchronous stop) before a new tick can
  // publish its session. Other tabs have independent queues.
  var tabMutations = new Map();

  function mutateTab(storageKey, operation) {
    var previous = tabMutations.get(storageKey) || Promise.resolve();
    var result = previous.then(operation);
    // A failed operation must neither strand the queue nor leak a rejection.
    var settled = result.then(function () {}, function () {});
    tabMutations.set(storageKey, settled);
    settled.then(function () {
      if (tabMutations.get(storageKey) === settled) tabMutations.delete(storageKey);
    });
    return result;
  }

  /**
   * Compose the per-tab chrome.storage.session key.
   * @param {number} tabId
   * @returns {string|null} 'mcpVisualSession:<tabId>' on a finite positive integer; null otherwise.
   */
  function storageKeyForTab(tabId) {
    var numericTabId = Number(tabId);
    if (!Number.isFinite(numericTabId) || numericTabId <= 0) return null;
    return MCP_VISUAL_LIFECYCLE_STORAGE_KEY_PREFIX + String(numericTabId);
  }

  /**
   * Compose the per-tab chrome.alarms name.
   * @param {number} tabId
   * @returns {string|null} 'mcpVisualDeath:<tabId>' on a finite positive integer; null otherwise.
   */
  function alarmNameForTab(tabId) {
    var numericTabId = Number(tabId);
    if (!Number.isFinite(numericTabId) || numericTabId <= 0) return null;
    return MCP_VISUAL_LIFECYCLE_ALARM_PREFIX + String(numericTabId);
  }

  /**
   * Resolve the v0.9.36 utils module from the SW global or CommonJS scope.
   * The lifecycle module is loaded via importScripts AFTER mcp-visual-session.js
   * in extension/background.js, so global.MCPVisualSessionUtils is set at module
   * evaluation time in the SW. In Node tests the caller assigns
   * global.MCPVisualSessionUtils = require('.../mcp-visual-session.js') before
   * requiring this file.
   *
   * @returns {object} The v0.9.36 utils export object.
   * @throws {Error} If the v0.9.36 utils module is not loaded.
   */
  function getVisualSessionUtils() {
    var utils = global && global.MCPVisualSessionUtils;
    if (!utils || typeof utils !== 'object') {
      throw new Error('MCPVisualSessionUtils is not loaded; mcp-visual-session.js must be importScripts-ed before mcp-visual-session-lifecycle.js');
    }
    return utils;
  }

  /**
   * Best-effort no-throw wrapper around chrome.storage.session.get for a single key.
   * @param {string} key
   * @returns {Promise<object|null>} Stored entry on success; null when absent or on error.
   */
  async function readStorageEntry(key) {
    if (typeof chrome === 'undefined' || !chrome.storage || !chrome.storage.session) return null;
    try {
      var bag = await chrome.storage.session.get(key);
      var entry = bag && bag[key];
      return entry && typeof entry === 'object' ? entry : null;
    } catch (_error) {
      return null;
    }
  }

  /**
   * Best-effort no-throw wrapper around chrome.storage.session.set.
   * @param {string} key
   * @param {object} entry
   * @returns {Promise<boolean>} True on success; false on error or missing chrome.storage.session.
   */
  async function writeStorageEntry(key, entry) {
    if (typeof chrome === 'undefined' || !chrome.storage || !chrome.storage.session) return false;
    try {
      var payload = {};
      payload[key] = entry;
      await chrome.storage.session.set(payload);
      return true;
    } catch (_error) {
      return false;
    }
  }

  /**
   * Best-effort no-throw wrapper around chrome.storage.session.remove.
   * @param {string} key
   * @returns {Promise<boolean>} True on success; false on error or missing chrome.storage.session.
   */
  async function deleteStorageEntry(key) {
    if (typeof chrome === 'undefined' || !chrome.storage || !chrome.storage.session) return false;
    try {
      await chrome.storage.session.remove(key);
      return true;
    } catch (_error) {
      return false;
    }
  }

  /**
   * Best-effort no-throw wrapper around chrome.alarms.clear for a single alarm name.
   * @param {string} name
   * @returns {Promise<boolean>} True on success (whether or not an alarm existed); false on error.
   */
  async function clearAlarm(name) {
    if (typeof chrome === 'undefined' || !chrome.alarms || typeof chrome.alarms.clear !== 'function') return false;
    try {
      await chrome.alarms.clear(name);
      return true;
    } catch (_error) {
      return false;
    }
  }

  /**
   * Best-effort no-throw wrapper around chrome.alarms.create.
   * @param {string} name
   * @param {object} alarmInfo  Chrome alarmInfo object; we pass { when: deadlineAt }.
   * @returns {Promise<boolean>} True on success; false on error.
   */
  async function createAlarm(name, alarmInfo) {
    if (typeof chrome === 'undefined' || !chrome.alarms || typeof chrome.alarms.create !== 'function') return false;
    try {
      await chrome.alarms.create(name, alarmInfo);
      return true;
    } catch (_error) {
      return false;
    }
  }

  /**
   * Compose a v0.9.36-compatible "session" object from a lifecycle entry so we can
   * reuse buildMcpVisualSessionStatus / buildMcpVisualSessionClearStatus from the
   * v0.9.36 utils module. Keeps the overlay payload byte-compatible with what the
   * existing content-script renderer already accepts.
   *
   * @param {object} entry Lifecycle entry from storage.
   * @returns {object|null} Synthetic v0.9.36 session shape, or null if entry is missing.
   */
  function composeSessionShapeFromEntry(entry) {
    if (!entry || typeof entry !== 'object') return null;
    var lastUpdateAt = Number.isFinite(entry.lastTickAt) ? Number(entry.lastTickAt) : Date.now();
    return {
      // Older entries still need to clear the token their page received.
      sessionToken: entry.sessionToken || 'lifecycle:' + String(entry.tabId),
      clientLabel: entry.client,
      agentId: typeof entry.agentId === 'string' ? entry.agentId : '',
      tabId: Number(entry.tabId),
      task: entry.visualReason || 'FSB Automating',
      visualReason: entry.visualReason || '',
      detail: '',
      version: Number.isSafeInteger(entry.version) && entry.version > 0 ? entry.version : 1,
      createdAt: Number.isFinite(entry.startedAt) ? Number(entry.startedAt) : lastUpdateAt,
      lastUpdateAt: lastUpdateAt,
      phase: 'planning',
      lifecycle: 'running',
      statusText: entry.visualReason || 'Working',
      animatedHighlights: true
    };
  }

  /**
   * Broadcast the running-state overlay payload via the SW-global sendSessionStatus.
   * sendSessionStatus is defined in extension/background.js (line 512) and is
   * available because both files share the SW global scope via importScripts.
   *
   * @param {object} entry Lifecycle entry from storage.
   * @param {function(): boolean} isCurrent Guards delivery if the page needs reinjection.
   * @returns {Promise<boolean>} True if a broadcast was attempted; false on missing sendSessionStatus.
   */
  async function broadcastRunningStatus(entry, isCurrent) {
    var utils = getVisualSessionUtils();
    if (typeof utils.buildMcpVisualSessionStatus !== 'function') return false;
    var sessionShape = composeSessionShapeFromEntry(entry);
    if (!sessionShape) return false;
    var statusData = utils.buildMcpVisualSessionStatus(sessionShape, {});
    if (!statusData) return false;
    var sender = global && typeof global.sendSessionStatus === 'function' ? global.sendSessionStatus : null;
    if (!sender) return false;
    try {
      await sender(sessionShape.tabId, statusData, isCurrent);
      return true;
    } catch (_error) {
      return false;
    }
  }

  /**
   * Broadcast the clear-state overlay payload via the SW-global sendSessionStatus.
   * Uses buildMcpVisualSessionClearStatus which returns phase: 'ended', mapped to
   * lifecycle: 'cleared' by extension/utils/overlay-state.js for the content-script
   * renderer at extension/content/messaging.js line 1106.
   *
   * @param {object} entry Lifecycle entry from storage.
   * @param {string} reason Clear reason string (default 'timeout').
   * @returns {Promise<boolean>} True if a broadcast was attempted; false on missing sendSessionStatus.
   */
  async function broadcastClearStatus(entry, reason) {
    var utils = getVisualSessionUtils();
    if (typeof utils.buildMcpVisualSessionClearStatus !== 'function') return false;
    var sessionShape = composeSessionShapeFromEntry(entry);
    if (!sessionShape) return false;
    var clearStatus = utils.buildMcpVisualSessionClearStatus(sessionShape, {
      version: sessionShape.version + 1,
      reason: reason || 'timeout'
    });
    if (!clearStatus) return false;
    var sender = global && typeof global.sendSessionStatus === 'function' ? global.sendSessionStatus : null;
    if (!sender) return false;
    try {
      await sender(sessionShape.tabId, clearStatus);
      return true;
    } catch (_error) {
      return false;
    }
  }

  /**
   * Tell the page's bar that an agent works in the tab, or no longer does, for
   * the mark on the tab's icon (utils/heads-up-controller.js outside). Never
   * waited for: the mark is presentation only.
   *
   * @param {object} entry Lifecycle entry from storage.
   * @param {boolean} working
   */
  function noteTabWork(entry, working) {
    try {
      var bar = global && global.fsbHeadsUp;
      if (!bar || typeof bar.outside !== 'function') return;
      Promise.resolve(bar.outside(Number(entry.tabId), entry.agentId, working)).catch(function () {});
    } catch (_error) { /* presentation only */ }
  }

  /**
   * Trim and normalise a visual_reason string from caller input.
   * @param {*} raw
   * @returns {string} Trimmed string (possibly empty).
   */
  function normalizeVisualReason(raw) {
    return String(raw == null ? '' : raw).trim();
  }

  /**
   * Record a single visual-session lifecycle tick for the given tab + agent.
   *
   * Satisfies TIMEOUT-01 (implicit start on first action call) and TIMEOUT-02
   * (sliding 60s death-timer re-arm on every subsequent action call).
   *
   * @param {number} tabId Chrome tab id (finite positive integer).
   * @param {string} agentId v0.9.60 agent identity (agent_<uuid>).
   * @param {object} fields  { visualReason: string, client: string, isFinal?: boolean, broadcast?: boolean }.
   *   broadcast: false keeps the entry and its timer and sends the page nothing. The
   *   autopilot uses it: its loop sends the pill its own status.
   * @param {object} [options] { awaitPage: false } answers once the session is stored and its
   *   timer armed, without waiting for the page to acknowledge the overlay. The message to the
   *   page has left by then; `told` on the result settles when the page answered or gave up.
   *   A page that is still loading, or one a dialog blocks, takes up to 2.5 s to do either.
   * @returns {Promise<object>} { ok: true, entry, action: 'created'|'updated', alarmArmed, isCurrent } on success;
   *   isCurrent() synchronously fences capture against cleanup or newer ticks.
   *                            { ok: false, reason: string } on validation / state errors.
   */
  async function recordVisualSessionTick(tabId, agentId, fields, options) {
    var numericTabId = Number(tabId);
    if (!Number.isFinite(numericTabId) || numericTabId <= 0) {
      return { ok: false, reason: 'invalid_tab_id' };
    }
    if (typeof agentId !== 'string' || agentId.trim().length === 0) {
      return { ok: false, reason: 'invalid_agent_id' };
    }
    var trimmedAgentId = agentId.trim();
    if (!fields || typeof fields !== 'object') {
      return { ok: false, reason: 'invalid_fields' };
    }

    var trimmedReason = normalizeVisualReason(fields.visualReason);
    if (!trimmedReason) {
      return { ok: false, reason: 'invalid_visual_reason' };
    }

    var utils = getVisualSessionUtils();
    var canonicalClient = (typeof utils.normalizeMcpVisualClientLabel === 'function')
      ? utils.normalizeMcpVisualClientLabel(fields.client)
      : null;
    if (!canonicalClient) {
      // T-256-01-01 defense in depth. Phase 255 BADGE_NOT_ALLOWED is the primary
      // gate at the MCP server schema layer; this is the second layer in case a
      // future caller-bypass surface emerges.
      return { ok: false, reason: 'client_not_allowed' };
    }

    var storageKey = storageKeyForTab(numericTabId);
    var alarmName = alarmNameForTab(numericTabId);
    if (!storageKey || !alarmName) {
      return { ok: false, reason: 'invalid_tab_id' };
    }

    var epoch = captureEpochs.get(storageKey);
    if (!epoch) {
      epoch = {};
      captureEpochs.set(storageKey, epoch);
    }
    var permit = {};
    var isCurrent = function () {
      return captureEpochs.get(storageKey) === epoch && epoch.permit === permit;
    };
    var result = await mutateTab(storageKey, async function () {
      var existingEntry = await readStorageEntry(storageKey);

      if (existingEntry && existingEntry.agentId && existingEntry.agentId !== trimmedAgentId) {
        // T-256-01-04 defense in depth. v0.9.60 ownership gate in the dispatcher
        // is the primary defense; this is the second layer that prevents lifecycle
        // state from being mutated by a non-owner even if the dispatcher gate is
        // bypassed in a future code path.
        return { ok: false, reason: 'agent_mismatch' };
      }

      if (captureEpochs.get(storageKey) !== epoch) {
        return { ok: false, reason: 'session_cleared', isCurrent: isCurrent };
      }
      epoch.permit = permit;

      var now = Date.now();
      var deadlineAt = now + MCP_VISUAL_LIFECYCLE_DEATH_MS;
      var previousVersion = existingEntry?.version;
      var nextEntry = {
        tabId: numericTabId,
        agentId: trimmedAgentId,
        client: existingEntry?.client || canonicalClient,
        sessionToken: existingEntry?.sessionToken || 'lifecycle:' + utils.createMcpVisualSessionToken(),
        version: Number.isSafeInteger(previousVersion) && previousVersion > 0 ? previousVersion + 1 : 1,
        visualReason: trimmedReason,
        startedAt: Number.isFinite(existingEntry?.startedAt) ? existingEntry.startedAt : now,
        lastTickAt: now,
        deadlineAt: deadlineAt,
        isFinal: fields.isFinal === true,
        driver: existingEntry?.driver || (fields.driver === 'autopilot' ? 'autopilot' : 'mcp')
      };

      var wrote = await writeStorageEntry(storageKey, nextEntry);
      if (!wrote) {
        return { ok: false, reason: 'storage_write_failed', isCurrent: isCurrent };
      }
      if (!nextEntry.isFinal) noteTabWork(nextEntry, true);

      // Always re-arm the death timer: clear any prior alarm then create the new one.
      await clearAlarm(alarmName);
      var armed = await createAlarm(alarmName, { when: deadlineAt });
      return { ok: true, entry: nextEntry, action: existingEntry ? 'updated' : 'created', alarmArmed: armed, isCurrent: isCurrent };
    });
    // A slow page must not hold up cleanup or the next tick's state changes.
    if (fields.broadcast !== false && result.ok && result.isCurrent()) {
      var told = broadcastRunningStatus(result.entry, result.isCurrent);
      if (options && options.awaitPage === false) result.told = told.catch(function () { return false; });
      else await told;
    }
    return result;
  }

  // Called inside the tab's mutation queue with its current storage entry.
  async function clearStoredSession(storageKey, alarmName, entry, reason, skipBroadcast) {
    if (!entry) {
      await clearAlarm(alarmName);
      return { ok: true, action: 'noop' };
    }

    if (!skipBroadcast) await broadcastClearStatus(entry, reason);
    await deleteStorageEntry(storageKey);
    await clearAlarm(alarmName);
    noteTabWork(entry, false);

    // This tab's page-recording track ends with its visual session.
    try {
      if (global.FsbPageRecorderHost && typeof global.FsbPageRecorderHost.onVisualSessionCleared === 'function') {
        await global.FsbPageRecorderHost.onVisualSessionCleared(entry, reason);
      }
    } catch (_e) { /* best-effort */ }

    return { ok: true, action: 'cleared', entry: entry };
  }

  // Check and update the deadline in the same queue as action ticks.
  async function reconcileSessionDeadline(storageKey, alarmName, entry) {
    var deadlineAt = Number(entry.deadlineAt);
    var remainingMs = deadlineAt - Date.now();
    if (Number.isFinite(remainingMs) && remainingMs > 0) {
      await createAlarm(alarmName, { when: deadlineAt });
      if (entry.isFinal !== true) noteTabWork(entry, true);   // a worker that was restarted knows it again
      return { ok: true, action: 'rescheduled', entry: entry, remainingMs: remainingMs };
    }

    // Revoke old captures while allowing a tick queued behind expiry to start
    // a new session. Explicit clears still invalidate the entire epoch.
    var epoch = captureEpochs.get(storageKey);
    if (epoch) delete epoch.permit;
    var reason = Number.isFinite(remainingMs) ? 'timeout' : 'malformed_entry';
    var cleared = await clearStoredSession(storageKey, alarmName, entry, reason);
    if (reason === 'malformed_entry') cleared.reason = reason;
    return cleared;
  }

  /**
   * Clear the visual session for a tab (auto-clear path or explicit clear).
   *
   * Behaviour:
   *   - Deletes the storage entry.
   *   - Clears the matching alarm.
   *   - Broadcasts the v0.9.36-compatible clear-status payload to the tab's
   *     content script (unless options.skipBroadcast is true).
   *   - Missing entry is a no-op (still clears the alarm for safety).
   *   - options.agentId, when given, limits the clear to an entry that agent
   *     owns. Another agent's entry is left alone (no-op), so a session ending
   *     on a tab cannot take down an overlay a different agent is driving.
   *
   * @param {number} tabId
   * @param {object} options { reason?: string, skipBroadcast?: boolean, agentId?: string }
   * @returns {Promise<object>} { ok: true, action: 'cleared'|'noop', entry?: object } on success;
   *                            { ok: false, reason: string } on validation errors.
   */
  async function clearVisualSession(tabId, options) {
    var storageKey = storageKeyForTab(tabId);
    var alarmName = alarmNameForTab(tabId);
    if (!storageKey || !alarmName) {
      return { ok: false, reason: 'invalid_tab_id' };
    }

    var opts = options || {};
    var reason = (typeof opts.reason === 'string' && opts.reason.trim().length > 0) ? opts.reason.trim() : 'timeout';
    var skipBroadcast = opts.skipBroadcast === true;
    var ownerAgentId = (typeof opts.agentId === 'string' && opts.agentId.trim().length > 0) ? opts.agentId.trim() : null;
    // Invalidate before any await, including the clear-status broadcast. A clear
    // limited to one agent cannot know the owner yet, so it invalidates in the
    // queue once the entry shows that agent owns it; it must not cancel ticks
    // another agent has queued on this tab.
    if (!ownerAgentId) captureEpochs.delete(storageKey);

    return mutateTab(storageKey, async function () {
      var entry = await readStorageEntry(storageKey);
      if (ownerAgentId && entry) {
        if (entry.agentId !== ownerAgentId) {
          return { ok: true, action: 'noop', entry: entry };
        }
        captureEpochs.delete(storageKey);
      }
      return clearStoredSession(storageKey, alarmName, entry, reason, skipBroadcast);
    });
  }

  /**
   * Clear every visual session owned by one agent (terminal-time teardown).
   *
   * Called from the delegation controller's terminal commit (via the
   * background-injected releaseVisualSessions callback) so the overlay dies
   * the moment a delegated run settles instead of waiting out the 60s death
   * timer. Scans chrome.storage.session directly because the agent registry
   * has already released the agent's tab bindings by the time the terminal
   * commits, so the storage entries are the only remaining tab source.
   *
   * @param {string} agentId v0.9.60 agent identity that owns the entries.
   * @param {object} options Forwarded to clearVisualSession ({ reason?, skipBroadcast? }).
   * @returns {Promise<object>} { ok: true, cleared: number } on success;
   *                            { ok: false, reason: string } on validation or read errors.
   */
  async function clearVisualSessionsForAgent(agentId, options) {
    if (typeof agentId !== 'string' || agentId.trim().length === 0) {
      return { ok: false, reason: 'invalid_agent_id' };
    }
    var trimmedAgentId = agentId.trim();

    if (typeof chrome === 'undefined' || !chrome.storage || !chrome.storage.session) {
      return { ok: true, cleared: 0 };
    }

    var bag = null;
    try {
      bag = await chrome.storage.session.get(null);
    } catch (_error) {
      return { ok: false, reason: 'storage_read_failed' };
    }
    if (!bag || typeof bag !== 'object') {
      return { ok: true, cleared: 0 };
    }

    var cleared = 0;
    var keys = Object.keys(bag);
    for (var i = 0; i < keys.length; i++) {
      var key = keys[i];
      if (key.indexOf(MCP_VISUAL_LIFECYCLE_STORAGE_KEY_PREFIX) !== 0) continue;
      var entry = bag[key];
      if (!entry || typeof entry !== 'object' || entry.agentId !== trimmedAgentId) continue;
      var tabId = Number(entry.tabId);
      if (!Number.isFinite(tabId) || tabId <= 0) {
        tabId = Number(key.slice(MCP_VISUAL_LIFECYCLE_STORAGE_KEY_PREFIX.length));
      }
      if (!Number.isFinite(tabId) || tabId <= 0) continue;
      var result = await clearVisualSession(tabId, options);
      if (result && result.ok === true && result.action === 'cleared') cleared += 1;
    }

    return { ok: true, cleared: cleared };
  }

  /**
   * Tab-close cleanup hook. Called from Plan 03's chrome.tabs.onRemoved listener.
   *
   * Drops the storage entry and the alarm without broadcasting (the tab is gone;
   * sendSessionStatus would fail anyway).
   *
   * @param {number} tabId
   * @returns {Promise<object>} Result from clearVisualSession with skipBroadcast: true.
   */
  async function handleVisualSessionLifecycleTabRemoved(tabId) {
    return clearVisualSession(tabId, { reason: 'tab_closed', skipBroadcast: true });
  }

  /**
   * Handle a chrome.alarms.onAlarm event for an mcpVisualDeath:<tabId> alarm.
   *
   * Satisfies TIMEOUT-03 (auto-clear after the 60s sliding window). Startup
   * restore checks the same deadline. Explicit clears and tab removals use
   * clearVisualSession / handleVisualSessionLifecycleTabRemoved.
   *
   * Behaviour:
   *   - Returns { ok: false, reason: 'not_our_alarm' } if alarm.name does not
   *     match MCP_VISUAL_LIFECYCLE_ALARM_PREFIX. Plan 03's onAlarm fan-out
   *     should pre-filter, but this is defense-in-depth.
   *   - Returns { ok: false, reason: 'malformed_alarm_name' } if the tabId
   *     suffix cannot be parsed as a finite positive integer.
   *   - Returns { ok: true, action: 'noop_no_entry' } if the storage entry has
   *     already been cleared by another path (tab close, explicit clear, or
   *     Phase 257 is_final immediate-clear).
   *   - If Date.now() >= entry.deadlineAt, clears the session via
   *     the same mutation queue that updates the deadline.
   *   - If Date.now() < entry.deadlineAt (Chrome alarm fired early or clock
   *     skew, T-256-01-06), reschedules a fresh alarm with when=entry.deadlineAt
   *     and DOES NOT delete the storage entry. Returns { ok: true, action:
   *     'rescheduled', entry, remainingMs }.
   *
   * @param {{ name: string }} alarm Chrome alarm object.
   * @returns {Promise<object>} Outcome descriptor (see Behaviour above).
   */
  async function handleVisualSessionLifecycleAlarm(alarm) {
    if (!alarm || typeof alarm !== 'object' || typeof alarm.name !== 'string') {
      return { ok: false, reason: 'not_our_alarm' };
    }
    if (alarm.name.indexOf(MCP_VISUAL_LIFECYCLE_ALARM_PREFIX) !== 0) {
      return { ok: false, reason: 'not_our_alarm' };
    }

    var suffix = alarm.name.slice(MCP_VISUAL_LIFECYCLE_ALARM_PREFIX.length);
    var tabId = Number(suffix);
    if (!Number.isFinite(tabId) || tabId <= 0) {
      return { ok: false, reason: 'malformed_alarm_name' };
    }

    var storageKey = storageKeyForTab(tabId);
    if (!storageKey) {
      return { ok: false, reason: 'malformed_alarm_name' };
    }

    return mutateTab(storageKey, async function () {
      var entry = await readStorageEntry(storageKey);
      if (!entry) return { ok: true, action: 'noop_no_entry' };
      return reconcileSessionDeadline(storageKey, alarm.name, entry);
    });
  }

  /**
   * Replay every persisted lifecycle entry on SW startup.
   *
   * Satisfies TIMEOUT-04 (MV3 SW-eviction replay): the death-timer arithmetic
   * does NOT silently reset on SW wake -- alarms are re-armed with the ORIGINAL
   * deadlineAt so the sliding window survives SW eviction transparently.
   *
   * Behaviour:
   *   - Reads all keys from chrome.storage.session.
   *   - Filters to those matching MCP_VISUAL_LIFECYCLE_STORAGE_KEY_PREFIX.
   *   - Drops malformed entries (missing tabId / agentId / client / deadlineAt
   *     or wrong types) via chrome.storage.session.remove.
   *   - Rechecks each entry in the tab's queue before expiring it or rearming
   *     the alarm at its current deadline.
   *
   * Plan 03 calls this once at SW startup. Subsequent SW wakes from the alarm
   * fire route through handleVisualSessionLifecycleAlarm.
   *
   * @returns {Promise<object>} { ok: true, restored: number, cleared: number, dropped: number }.
   */
  async function restoreVisualSessionLifecyclesFromStorage() {
    var counters = { restored: 0, cleared: 0, dropped: 0 };

    if (typeof chrome === 'undefined' || !chrome.storage || !chrome.storage.session) {
      return Object.assign({ ok: true }, counters);
    }

    var bag = null;
    try {
      bag = await chrome.storage.session.get(null);
    } catch (_error) {
      return Object.assign({ ok: false, reason: 'storage_read_failed' }, counters);
    }
    if (!bag || typeof bag !== 'object') {
      return Object.assign({ ok: true }, counters);
    }

    for (const key of Object.keys(bag)) {
      if (!key.startsWith(MCP_VISUAL_LIFECYCLE_STORAGE_KEY_PREFIX)) continue;

      await mutateTab(key, async function () {
        // An action or alarm may have changed this entry since the startup scan.
        var latest;
        try {
          latest = await chrome.storage.session.get(key);
        } catch (_error) {
          return;
        }
        if (!latest || !Object.hasOwn(latest, key)) return;
        var entry = latest[key];
        var tabId = Number(key.slice(MCP_VISUAL_LIFECYCLE_STORAGE_KEY_PREFIX.length));
        var alarmName = alarmNameForTab(tabId);
        if (!entry || typeof entry !== 'object' || !alarmName || Number(entry.tabId) !== tabId
            || typeof entry.agentId !== 'string' || !entry.agentId.trim()
            || typeof entry.client !== 'string' || !entry.client.trim()
            || !Number.isFinite(Number(entry.deadlineAt))) {
          await deleteStorageEntry(key);
          counters.dropped += 1;
          return;
        }

        var result = await reconcileSessionDeadline(key, alarmName, entry);
        if (result.action === 'cleared') counters.cleared += 1;
        else counters.restored += 1;
      });
    }

    return Object.assign({ ok: true }, counters);
  }

  /**
   * Re-send the running overlay to a tab whose page has just (re)loaded.
   *
   * recordVisualSessionTick broadcasts once, at tick time. A tick recorded by
   * open_tab or navigate lands before the destination page has a content
   * script, so that broadcast has nowhere to go and the overlay stays dark
   * until the next action. background.js calls this when the tab finishes
   * loading and when the page's content script reports ready.
   *
   * Behaviour:
   *   - No entry: no-op.
   *   - Elapsed or malformed deadline: clearVisualSession(tabId, { reason: 'timeout' }).
   *   - isFinal entry: no-op. Its clear already ran or is about to; replaying
   *     it would bring a finished overlay back.
   *   - Otherwise broadcasts the running status. Storage and the death alarm are
   *     left alone, so a page load never extends the 60 s window.
   *
   * @param {number} tabId
   * @param {object} options { now?: number }
   * @returns {Promise<object>} { ok: true, action: 'noop'|'cleared'|'replayed', entry? };
   *                            { ok: false, reason: 'invalid_tab_id' }.
   */
  async function replayVisualSessionLifecycleForTab(tabId, options) {
    var storageKey = storageKeyForTab(tabId);
    if (!storageKey) {
      return { ok: false, reason: 'invalid_tab_id' };
    }

    var entry = await readStorageEntry(storageKey);
    if (!entry) {
      return { ok: true, action: 'noop' };
    }

    var opts = options || {};
    var now = Number.isFinite(opts.now) ? Number(opts.now) : Date.now();
    var deadlineAt = Number(entry.deadlineAt);
    if (!Number.isFinite(deadlineAt) || now >= deadlineAt) {
      await clearVisualSession(tabId, { reason: 'timeout' });
      return { ok: true, action: 'cleared', entry: entry };
    }

    if (entry.isFinal === true) {
      return { ok: true, action: 'noop', entry: entry };
    }

    var sent = await broadcastRunningStatus(entry);
    return { ok: true, action: sent ? 'replayed' : 'noop', entry: entry };
  }

  // --- Module exports (mirrors v0.9.36 utils export pattern at mcp-visual-session.js:553-575) ---

  var exportsObj = {
    MCP_VISUAL_LIFECYCLE_STORAGE_KEY_PREFIX: MCP_VISUAL_LIFECYCLE_STORAGE_KEY_PREFIX,
    MCP_VISUAL_LIFECYCLE_ALARM_PREFIX: MCP_VISUAL_LIFECYCLE_ALARM_PREFIX,
    MCP_VISUAL_LIFECYCLE_DEATH_MS: MCP_VISUAL_LIFECYCLE_DEATH_MS,
    recordVisualSessionTick: recordVisualSessionTick,
    clearVisualSession: clearVisualSession,
    clearVisualSessionsForAgent: clearVisualSessionsForAgent,
    handleVisualSessionLifecycleTabRemoved: handleVisualSessionLifecycleTabRemoved,
    handleVisualSessionLifecycleAlarm: handleVisualSessionLifecycleAlarm,
    restoreVisualSessionLifecyclesFromStorage: restoreVisualSessionLifecyclesFromStorage,
    replayVisualSessionLifecycleForTab: replayVisualSessionLifecycleForTab
  };

  global.MCPVisualSessionLifecycleUtils = exportsObj;

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = exportsObj;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this);
