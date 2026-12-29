/**
 * Page recorder host (service worker).
 *
 * Starts, feeds and finishes page recordings for automation sessions:
 *  - action hooks (MCP bridge, Autopilot loop) call noteActionStart and
 *    noteActionEnd; the first action on a tab starts a track and injects
 *    content/page-recorder.js into that tab;
 *  - every new document on a recorded tab is injected again on commit;
 *  - content scripts stream capture chunks over the 'fsb-page-recorder' port,
 *    which are written to utils/page-recording-store.js and acknowledged;
 *  - tracks end when the visual session clears; recordings finish when the
 *    session ends (Autopilot) or a minute after the last track (MCP);
 *  - recordings are linked to their session-history row, deleted with it, and
 *    pruned with the MCP retention setting;
 *  - every chunk and marker is written only as the vault's read guard leaves
 *    it (vault/secret-registry.js scrubRecording), so a secret FSB filled
 *    into a tab is kept out of its recording by the rules tool results follow,
 *    whichever field or text shows it.
 *
 * Live state is mirrored to chrome.storage.session so a restarted service
 * worker keeps recording. Everything stays on this device.
 */
(function (globalScope) {
  'use strict';

  var PORT_NAME = 'fsb-page-recorder';
  var STATE_KEY = 'fsbPageRecorderState';
  var INDEX_KEY = 'fsbPageRecordingIndex';
  var ENABLED_KEY = 'fsbPageRecordingEnabled';
  // The MCP session recording switch: with it off an MCP session gets no
  // history row, and a recording is only ever watched from its history row.
  var MCP_HISTORY_KEY = 'fsbMcpSessionRecordingEnabled';
  var RETENTION_DAYS_KEY = 'fsbMcpSessionRetentionDays';
  var SESSION_INDEX_KEY = 'fsbSessionIndex';
  var FINALIZE_ALARM_PREFIX = 'fsbPageRecording:finalize:';
  var SWEEP_ALARM = 'fsbPageRecording:sweep';
  var RECORDER_FILES = ['dist/content/page-recorder-capture.js', 'content/page-recorder.js'];

  var DAY_MS = 24 * 60 * 60 * 1000;
  var MCP_FINALIZE_DELAY_MS = 60 * 1000;
  var REJOIN_WINDOW_MS = 30 * 60 * 1000;
  var NEW_TRACK_WAIT_MS = 400;
  var PENDING_END_MS = 2000;
  var HELLO_FALLBACK_MS = 1000;
  var DEFAULT_RETENTION_DAYS = 30;
  // The longest an action waits for its recording to start. The work goes on
  // after that; the action never waits on a stalled injection or database.
  var START_BUDGET_MS = 1500;
  var ROLLED_OVER = 'history-rolled-over';
  var INTERRUPTED = 'session-interrupted';

  var _deps = {
    chrome: null,
    store: null,
    now: function () { return Date.now(); },
    setTimeout: function (fn, ms) { return setTimeout(fn, ms); },
    clearTimeout: function (handle) { clearTimeout(handle); },
    startBudgetMs: START_BUDGET_MS,
    recorder: function () { return globalScope.fsbMcpSessionRecorder || null; },
    journal: function () { return globalScope.FsbMcpLatticeJournal || null; },
    logger: function () { return globalScope.automationLogger || null; },
    secrets: function () { return globalScope.fsbSecretRegistry || null; }
  };

  // Persisted (chrome.storage.session): live recordings keyed by correlation,
  // and which recording each recorded tab belongs to.
  var _state = { recordings: {}, tabs: {} };
  var _ports = new Map(); // tabId -> port entry for its current document
  var nextPortOrder = 0;
  var _pendingEnds = new Map(); // tabId -> action end that arrived before its start
  var _injecting = new Map(); // tabId:documentId -> track and in-flight injection
  var _lastCommittedDocument = new WeakMap(); // track -> current top-level document ID
  var _pendingStarts = new Set();
  var _firstBatchWaiters = new Map(); // tabId -> Set of pending callbacks
  var _creating = new Map(); // correlation -> in-flight ensureRecording
  var enterprise;
  var captureEpoch = 0;
  var _enabled = true;
  var _mcpHistory = true;
  var _restorePromise = null;
  var _persistTimer = null;
  var _indexTimer = null;
  var _initialized = false;

  function chromeApi() {
    return _deps.chrome || globalScope.chrome;
  }

  function store() {
    return _deps.store || globalScope.FsbPageRecordingStore;
  }

  function now() {
    return _deps.now();
  }

  function warn(message, error) {
    try { console.warn('[FSB PageRecorder] ' + message, error && error.message ? error.message : (error || '')); } catch (_e) { /* no console */ }
  }

  // ---------------------------------------------------------------------------
  // State persistence
  // ---------------------------------------------------------------------------

  function restored() {
    if (_restorePromise) return _restorePromise;
    _restorePromise = (async function () {
      var bootAt = now();
      if (enterprise) await enterprise.ready;
      try {
        var api = chromeApi();
        if (api && api.storage && api.storage.session) {
          var bag = await api.storage.session.get(STATE_KEY);
          var saved = bag && bag[STATE_KEY];
          if (saved && typeof saved === 'object') {
            _state.recordings = saved.recordings && typeof saved.recordings === 'object' ? saved.recordings : {};
            _state.tabs = saved.tabs && typeof saved.tabs === 'object' ? saved.tabs : {};
            closeInterruptedAutopilot();
          }
          closeAbandonedLive(bootAt);
        }
        if (api && api.storage && api.storage.local) {
          var settings = enterprise ? enterprise.current.values : await api.storage.local.get([ENABLED_KEY, MCP_HISTORY_KEY]);
          _enabled = !(settings && settings[ENABLED_KEY] === false);
          _mcpHistory = !(settings && settings[MCP_HISTORY_KEY] === false);
          // The worker may have stopped before an opt-out was mirrored to
          // session storage. Retire those tracks before a later opt-in.
          if (!_enabled) await setEnabled(false, enterprise?.current.enabled ? 'enterprise-mode' : 'recording-disabled');
          else if (!_mcpHistory) await setMcpHistory(false);
        }
      } catch (error) {
        warn('state restore failed', error);
      }
    })();
    return _restorePromise;
  }

  function persistSoon() {
    if (_persistTimer) return;
    _persistTimer = _deps.setTimeout(function () {
      _persistTimer = null;
      persistNow();
    }, 200);
  }

  async function persistNow() {
    try {
      var api = chromeApi();
      if (api && api.storage && api.storage.session) {
        var value = {};
        value[STATE_KEY] = { recordings: _state.recordings, tabs: _state.tabs };
        await api.storage.session.set(value);
      }
    } catch (error) {
      warn('state persist failed', error);
    }
  }

  function indexSoon() {
    if (_indexTimer) return;
    _indexTimer = _deps.setTimeout(function () {
      _indexTimer = null;
      writeIndexNow();
    }, 500);
  }

  async function writeIndexNow() {
    try {
      var summary = await store().buildIndexSummary();
      var value = {};
      value[INDEX_KEY] = summary;
      await chromeApi().storage.local.set(value);
      return summary;
    } catch (error) {
      warn('index write failed', error);
      return null;
    }
  }

  // An Autopilot run never outlives the worker that ran it: a restarted worker
  // marks the session stopped without finishing it here. Saved state is read
  // once per worker, so an Autopilot recording found in it belongs to a run
  // that has ended. Close it at once, or its tab would go on recording the
  // pages the user opens there afterwards. MCP recordings carry on: their
  // tracks end with the visual session, whose alarms outlive the worker.
  function closeInterruptedAutopilot() {
    var closed = [];
    Object.keys(_state.recordings).forEach(function (correlation) {
      var rec = _state.recordings[correlation];
      if (!rec || rec.driver !== 'autopilot') return;
      Object.keys(_state.tabs).forEach(function (tabId) {
        if (_state.tabs[tabId] && _state.tabs[tabId].correlation === correlation) delete _state.tabs[tabId];
      });
      delete _state.recordings[correlation];
      closed.push(rec.recordingId);
    });
    if (!closed.length) return;
    persistSoon();
    // Not awaited: the end of an Autopilot run waits on restored(), and a slow
    // database must not hold it. The state above is already settled.
    Promise.all(closed.map(function (recordingId) {
      return store().finishRecording(recordingId, now(), INTERRUPTED)
        .catch(function (error) { warn('interrupted finish failed', error); });
    })).then(indexSoon);
  }

  // A live row the restored state does not hold was left behind: by a browser
  // restart, an extension reload or an update (each clears
  // chrome.storage.session), or by a worker that stopped before it saved the
  // row's state. Nothing records into it again, since a later start makes a
  // new row or reopens a finished one, so it closes now, at its last write.
  // Left live it would read as recording in the player and stay out of reach
  // of pruning, eviction and Clear history until the daily sweep found it six
  // hours quiet. Rows made since this worker started are never touched. Not
  // awaited, as in closeInterruptedAutopilot.
  function closeAbandonedLive(bootAt) {
    var db = store();
    if (!db || typeof db.listRecordings !== 'function' || typeof db.finishRecording !== 'function') return;
    db.listRecordings().then(function (rows) {
      var live = {};
      Object.keys(_state.recordings).forEach(function (correlation) {
        var rec = _state.recordings[correlation];
        if (rec && rec.recordingId) live[rec.recordingId] = true;
      });
      var abandoned = rows.filter(function (row) {
        return row && row.status === db.STATUS_RECORDING && !live[row.id] &&
          !_creating.has(row.correlation) && (row.startedAt || 0) < bootAt;
      });
      if (!abandoned.length) return null;
      return Promise.all(abandoned.map(function (row) {
        return db.finishRecording(row.id, row.updatedAt || row.startedAt || bootAt, INTERRUPTED)
          .catch(function (error) { warn('abandoned finish failed', error); });
      })).then(indexSoon);
    }).catch(function (error) { warn('abandoned live sweep failed', error); });
  }

  // ---------------------------------------------------------------------------
  // Helpers
  // ---------------------------------------------------------------------------

  function correlationFor(input) {
    if (input.driver === 'autopilot') return input.sessionId ? 'ap:' + input.sessionId : null;
    if (typeof input.agentId === 'string' && input.agentId) {
      return 'mcp:' + input.agentId + ':' + (typeof input.recordingRunId === 'string' && input.recordingRunId ? input.recordingRunId : 'legacy');
    }
    return null;
  }

  function recordableUrl(url) {
    var parsed;
    try {
      parsed = new URL(String(url || ''));
    } catch (_error) {
      return { ok: false, reason: 'restricted-page', origin: null };
    }
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return { ok: false, reason: 'restricted-page', origin: null };
    }
    var host = parsed.hostname.toLowerCase();
    if (host === 'chromewebstore.google.com' || (host === 'chrome.google.com' && parsed.pathname.indexOf('/webstore') === 0)) {
      return { ok: false, reason: 'restricted-page', origin: parsed.origin };
    }
    return { ok: true, origin: parsed.origin };
  }

  function originAndPath(href) {
    try {
      var parsed = new URL(String(href || ''));
      return parsed.origin + parsed.pathname;
    } catch (_error) {
      return null;
    }
  }

  // Captions and labels never carry typed text (it sits in quotes) or secrets.
  function sanitizeLabel(text) {
    if (typeof text !== 'string' || !text.trim()) return '';
    var recorder = _deps.recorder();
    var clean = text;
    if (recorder && typeof recorder.sanitizeSummaryTextForPersistence === 'function') {
      try { clean = recorder.sanitizeSummaryTextForPersistence(text, 400); } catch (_error) { clean = text; }
    }
    return String(clean)
      .replace(/"[^"]*"/g, '"…"')
      .replace(/“[^”]*”/g, '“…”')
      .replace(/'[^']{2,}'/g, '\'…\'')
      .trim()
      .slice(0, 160);
  }

  function sensitivePatterns() {
    var recorder = _deps.recorder();
    return recorder && recorder.SENSITIVE_FIELD_PATTERNS ? recorder.SENSITIVE_FIELD_PATTERNS : null;
  }

  function recordingForTab(tabId) {
    var info = _state.tabs[tabId];
    var rec = info && _state.recordings[info.correlation];
    var track = rec && rec.tracks[tabId];
    return rec && track ? { rec: rec, track: track } : null;
  }

  function recordingEnabled(driver) {
    return !enterprise?.current?.enabled && _enabled && (driver === 'autopilot' || _mcpHistory);
  }

  function trackIsCurrent(rec, track) {
    var current = recordingForTab(track.tabId);
    return recordingEnabled(rec.driver) && track.live && current && current.rec === rec && current.track === track;
  }

  function cancelStarts(matches, reason) {
    _pendingStarts.forEach(function (start) {
      if (matches(start)) {
        start.cancelled = reason;
        _pendingStarts.delete(start);
      }
    });
  }

  function hasPendingStart(correlation) {
    return Array.from(_pendingStarts).some(function (start) { return start.correlation === correlation; });
  }

  function recordingById(recordingId) {
    var found = null;
    Object.keys(_state.recordings).forEach(function (key) {
      if (_state.recordings[key].recordingId === recordingId) found = _state.recordings[key];
    });
    return found;
  }

  function sendToTab(tabId, message) {
    return sendToPort(_ports.get(tabId), message);
  }

  function sendToPort(entry, message) {
    if (!entry || !entry.port) return false;
    try {
      entry.port.postMessage(message);
      return true;
    } catch (_error) {
      return false;
    }
  }

  // value with every secret FSB filled into tabId hidden, as the read guard
  // hides them from tool results (vault/secret-registry.js scrubRecording): a
  // password or card number in a field the recorder's own patterns do not
  // take for a secret, or a page that shows the value as text. The capture
  // kit's own node ids (strings such as "737") and snapshot and stream ids
  // are left as they are, as are its times and sizes, so a short PIN equal
  // to one of them changes nothing. null when the scrub failed, so nothing
  // unscrubbed is written.
  function scrubbed(tabId, value) {
    var registry = _deps.secrets();
    if (!registry || typeof registry.scrubRecording !== 'function') return value;
    try {
      return registry.scrubRecording(Number.isFinite(tabId) ? tabId : null, value);
    } catch (error) {
      warn('scrub failed', error);
      return null;
    }
  }

  function appendMarker(rec, track, kind, data, t) {
    return store().appendMarkers(rec.recordingId, [{
      t: Number.isFinite(t) ? t : now(),
      trackId: track ? track.trackId : null,
      kind: kind,
      data: scrubbed(track ? track.tabId : null, data || {}) || {}
    }]).catch(function (error) { warn('marker write failed', error); });
  }

  // ---------------------------------------------------------------------------
  // Recordings and tracks
  // ---------------------------------------------------------------------------

  function tracksFromRow(row) {
    var tracks = {};
    Object.keys((row && row.tracks) || {}).forEach(function (trackId) {
      var t = row.tracks[trackId];
      if (!Number.isFinite(t.tabId)) return;
      tracks[t.tabId] = {
        trackId: trackId,
        tabId: t.tabId,
        segment: Number.isFinite(t.segments) ? t.segments - 1 : -1,
        live: false,
        startedAt: t.startedAt
      };
    });
    return tracks;
  }

  async function ensureRecording(input) {
    var correlation = correlationFor(input);
    if (!correlation) return null;
    if (_state.recordings[correlation]) {
      cancelFinalize(_state.recordings[correlation].recordingId);
      return _state.recordings[correlation];
    }
    if (_creating.has(correlation)) {
      var shared = await _creating.get(correlation);
      // An earlier start may have abandoned its lookup just before this one joined.
      if (!shared && hasPendingStart(correlation)) return ensureRecording(input);
      return shared;
    }
    var pending = (async function () {
      var reuse = await store().findRecordingByCorrelation(correlation);
      if (!hasPendingStart(correlation)) return null;
      var row = null;
      // A recording closed because its history row rolled over stays closed:
      // reopening it would keep the old row's link and roll over again.
      if (reuse && !reuse.truncated && reuse.status === store().STATUS_FINISHED &&
          reuse.endReason !== ROLLED_OVER && reuse.endReason !== 'enterprise-mode' &&
          now() - (reuse.endedAt || 0) < REJOIN_WINDOW_MS) {
        row = await store().reopenRecording(reuse.id);
      }
      if (!row) {
        row = await store().createRecording({
          correlation: correlation,
          driver: input.driver === 'autopilot' ? 'autopilot' : 'mcp',
          agentId: input.agentId || null,
          recordingRunId: input.recordingRunId || null,
          historySessionId: input.driver === 'autopilot' ? input.sessionId : null,
          startedAt: now()
        });
      }
      var rec = {
        recordingId: row.id,
        correlation: correlation,
        driver: row.driver,
        agentId: row.agentId,
        recordingRunId: row.recordingRunId,
        historySessionId: row.historySessionId || null,
        startedAt: row.startedAt,
        tracks: tracksFromRow(row)
      };
      _state.recordings[correlation] = rec;
      persistSoon();
      return rec;
    })();
    _creating.set(correlation, pending);
    try {
      return await pending;
    } finally {
      _creating.delete(correlation);
    }
  }

  function nextTrackId(rec, logicalTab) {
    if (typeof logicalTab === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(logicalTab)) return logicalTab;
    var used = new Set(Object.keys(rec.tracks).map(function (tabId) { return rec.tracks[tabId].trackId; }));
    if (!used.has('primary')) return 'primary';
    for (var n = 2; n < 1000; n++) {
      if (!used.has('tab-' + n)) return 'tab-' + n;
    }
    return 'tab-' + now();
  }

  async function ensureTrack(rec, start, logicalTab) {
    var tabId = start.tabId;
    // A tab belongs to one recording at a time.
    var current = _state.tabs[tabId];
    if (current && current.correlation !== rec.correlation) await endTrack(tabId, 'reassigned');
    if (start.cancelled || !recordingEnabled(rec.driver) || _state.recordings[rec.correlation] !== rec) return null;
    var existing = rec.tracks[tabId];
    if (existing && existing.live) return { track: existing, created: false };
    var track = {
      trackId: existing ? existing.trackId : nextTrackId(rec, logicalTab),
      tabId: tabId,
      segment: existing ? existing.segment : -1,
      live: true,
      startedAt: existing ? existing.startedAt : now()
    };
    rec.tracks[tabId] = track;
    _state.tabs[tabId] = { correlation: rec.correlation };
    persistSoon();
    await store().upsertTrack(rec.recordingId, { trackId: track.trackId, tabId: tabId, startedAt: track.startedAt, endedAt: null });
    return { track: track, created: true };
  }

  async function endTrack(tabId, reason) {
    var found = recordingForTab(tabId);
    delete _state.tabs[tabId];
    _pendingEnds.delete(tabId);
    sendToTab(tabId, { type: 'stop', reason: 'track-ended' });
    if (!found) {
      persistSoon();
      return;
    }
    var rec = found.rec;
    var track = found.track;
    if (track.live) {
      track.live = false;
      track.endedAt = now();
      await store().upsertTrack(rec.recordingId, { trackId: track.trackId, endedAt: track.endedAt }).catch(function () {});
      appendMarker(rec, track, 'track-end', { reason: reason || 'ended' });
    }
    persistSoon();
    var anyLive = Object.keys(rec.tracks).some(function (key) { return rec.tracks[key].live; });
    if (!anyLive && rec.driver === 'mcp') scheduleFinalize(rec);
  }

  function scheduleFinalize(rec) {
    try {
      chromeApi().alarms.create(FINALIZE_ALARM_PREFIX + rec.recordingId, { when: now() + MCP_FINALIZE_DELAY_MS });
    } catch (error) {
      warn('finalize alarm failed', error);
    }
  }

  function cancelFinalize(recordingId) {
    try { chromeApi().alarms.clear(FINALIZE_ALARM_PREFIX + recordingId); } catch (_error) { /* no alarm */ }
  }

  async function finalizeRecording(rec, reason) {
    if (!rec || _state.recordings[rec.correlation] !== rec) return;
    delete _state.recordings[rec.correlation];
    var tabIds = Object.keys(rec.tracks).filter(function (key) { return rec.tracks[key].live; });
    for (var i = 0; i < tabIds.length; i++) {
      var tabId = Number(tabIds[i]);
      if (_state.tabs[tabId] && _state.tabs[tabId].correlation === rec.correlation) {
        var port = _ports.get(tabId);
        if (port && (reason === 'enterprise-mode' || reason === 'recording-disabled')) port.stopped = true;
        sendToTab(tabId, { type: 'stop', reason: reason || 'finished' });
        delete _state.tabs[tabId];
      }
      rec.tracks[tabIds[i]].live = false;
    }
    cancelFinalize(rec.recordingId);
    persistSoon();
    await linkRecording(rec, null);
    await store().finishRecording(rec.recordingId, now(), reason || 'finished').catch(function (error) { warn('finish failed', error); });
    indexSoon();
  }

  // ---------------------------------------------------------------------------
  // History linking
  // ---------------------------------------------------------------------------

  async function resolveHistoryId(rec, hint) {
    if (rec.driver === 'autopilot') return rec.historySessionId || null;
    try {
      if (rec.recordingRunId) {
        var bag = await chromeApi().storage.local.get(SESSION_INDEX_KEY);
        var index = Array.isArray(bag && bag[SESSION_INDEX_KEY]) ? bag[SESSION_INDEX_KEY] : [];
        for (var i = 0; i < index.length; i++) {
          var row = index[i];
          if (row && row.storageBackend === 'journal-v2' && row.agentId === rec.agentId &&
              row.recordingRunId === rec.recordingRunId && typeof row.id === 'string') {
            return row.id;
          }
        }
      }
      var recorder = _deps.recorder();
      var tabId = hint && Number.isFinite(hint.tabId) ? hint.tabId : null;
      if (tabId === null) {
        var liveTab = Object.keys(rec.tracks).find(function (key) { return rec.tracks[key].live; });
        tabId = liveTab ? Number(liveTab) : null;
      }
      if (!rec.recordingRunId && recorder && typeof recorder.resolveOpenSessionId === 'function' && tabId !== null) {
        return await recorder.resolveOpenSessionId(rec.agentId, tabId);
      }
    } catch (error) {
      warn('history lookup failed', error);
    }
    return null;
  }

  async function linkRecording(rec, hint) {
    var id = await resolveHistoryId(rec, hint);
    if (!id || id === rec.historySessionId) return rec.historySessionId;
    if (rec.historySessionId && rec.driver === 'mcp' && !rec.recordingRunId) {
      // A legacy MCP session rolled over to a new history row: close this
      // recording; the next action starts one for the new row.
      await finalizeRecording(rec, ROLLED_OVER);
      return rec.historySessionId;
    }
    rec.historySessionId = id;
    persistSoon();
    await store().linkHistorySession(rec.recordingId, id).catch(function (error) { warn('link failed', error); });
    indexSoon();
    return id;
  }

  // ---------------------------------------------------------------------------
  // Injection and the content port
  // ---------------------------------------------------------------------------

  async function inject(rec, track, documentId) {
    if (!trackIsCurrent(rec, track) || rec.truncated) return false;
    var tabId = track.tabId;
    var key = tabId + ':' + (documentId || 'top');
    var prior = _injecting.get(key);
    if (prior && prior.track === track) return prior.pending;
    var target = documentId ? { tabId: tabId, documentIds: [documentId] } : { tabId: tabId, frameIds: [0] };
    var pending = (async function () {
      await chromeApi().scripting.executeScript({
        target: target,
        files: RECORDER_FILES,
        world: 'ISOLATED',
        injectImmediately: true
      });
      return true;
    })().catch(function (error) {
      warn('inject failed', error);
      if (trackIsCurrent(rec, track)) appendMarker(rec, track, 'gap', { reason: 'inject-blocked' });
      return false;
    });
    var injection = { track: track, pending: pending };
    _injecting.set(key, injection);
    try {
      return await pending;
    } finally {
      if (_injecting.get(key) === injection) _injecting.delete(key);
    }
  }

  async function attachTab(rec, track) {
    var tabId = track.tabId;
    // A recording at its size limit keeps its timeline but takes no new page.
    if (rec.truncated) {
      appendMarker(rec, track, 'gap', { reason: 'recording-full' });
      return false;
    }
    var tab = null;
    try { tab = await chromeApi().tabs.get(tabId); } catch (_error) { tab = null; }
    if (!tab || !trackIsCurrent(rec, track)) return false;
    var verdict = recordableUrl(tab.url || tab.pendingUrl);
    if (!verdict.ok) {
      appendMarker(rec, track, 'gap', { reason: verdict.reason, origin: verdict.origin });
      return false;
    }
    return inject(rec, track, null);
  }

  function waitForFirstBatch(tabId, ms) {
    return new Promise(function (resolve) {
      var list = _firstBatchWaiters.get(tabId) || new Set();
      var timer;
      var finish = function () {
        if (!list.delete(finish)) return;
        if (!list.size) _firstBatchWaiters.delete(tabId);
        _deps.clearTimeout(timer);
        resolve();
      };
      list.add(finish);
      _firstBatchWaiters.set(tabId, list);
      timer = _deps.setTimeout(finish, ms);
    });
  }

  function releaseFirstBatchWaiters(tabId) {
    var list = _firstBatchWaiters.get(tabId);
    if (!list) return;
    list.forEach(function (fn) { fn(); });
  }

  function onConnect(port) {
    if (!port || port.name !== PORT_NAME) return;
    var api = chromeApi();
    var sender = port.sender || {};
    var tabId = sender.tab && sender.tab.id;
    if (!Number.isFinite(tabId) || sender.frameId !== 0 || (sender.id && api.runtime && sender.id !== api.runtime.id)) {
      try { port.disconnect(); } catch (_error) { /* already gone */ }
      return;
    }
    var connectedTrack = recordingForTab(tabId);
    var entry = {
      port: port,
      tabId: tabId,
      documentId: sender.documentId || null,
      connectedTrack: connectedTrack && connectedTrack.track,
      captureEpoch: captureEpoch,
      order: ++nextPortOrder,
      disconnected: false,
      recordingId: null,
      trackId: null,
      segment: null,
      lastAckedSeq: -1,
      stopped: false
    };
    // A reconnect posts hello and replays its retry buffer immediately.
    // Process them in port order, including writes that outlast disconnect.
    var pending = Promise.resolve();
    port.onMessage.addListener(function (message) {
      pending = pending.then(function () { return handlePortMessage(entry, message); });
    });
    port.onDisconnect.addListener(function () {
      entry.disconnected = true;
      if (_ports.get(tabId) === entry) _ports.delete(tabId);
    });
  }

  async function handlePortMessage(entry, message) {
    if (entry.stopped) return;
    var m = message || {};
    try {
      await restored();
      if (entry.stopped || entry.captureEpoch !== captureEpoch || enterprise?.current?.enabled) {
        entry.stopped = true;
        sendToPort(entry, { type: 'stop', reason: 'recording-disabled' });
        return;
      }
      switch (m.type) {
        case 'hello': await onHello(entry, m); break;
        case 'batch': await onBatch(entry, m); break;
        case 'marker': await onContentMarker(entry, m.kind, m.data, m.t); break;
        case 'gap': await onContentMarker(entry, 'gap', { reason: String(m.reason || 'unknown') }); break;
        case 'error': warn('content error: ' + String(m.message || '').slice(0, 200)); break;
        default: break;
      }
    } catch (error) {
      warn('port message failed', error);
    }
  }

  async function onHello(entry, m) {
    var found = recordingForTab(entry.tabId);
    var currentPort = _ports.get(entry.tabId);
    if (!found || !trackIsCurrent(found.rec, found.track) ||
        (entry.connectedTrack && entry.connectedTrack !== found.track) ||
        (currentPort && currentPort.order > entry.order)) {
      entry.stopped = true;
      sendToPort(entry, { type: 'stop', reason: 'not-recording' });
      return;
    }
    var rec = found.rec;
    var track = found.track;
    // Stopped before start, so a full recording costs this page no snapshot.
    if (rec.truncated) {
      entry.stopped = true;
      appendMarker(rec, track, 'gap', { reason: 'recording-full' });
      sendToPort(entry, { type: 'stop', reason: 'recording-full' });
      return;
    }
    var contentType = String(m.contentType || '');
    if (contentType && !/^(text\/html|application\/xhtml\+xml)/i.test(contentType)) {
      entry.stopped = true;
      appendMarker(rec, track, 'gap', { reason: 'not-html' });
      sendToPort(entry, { type: 'stop', reason: 'not-html' });
      return;
    }
    var resume = m.resume;
    var documentId = _lastCommittedDocument.get(track);
    if ((documentId && entry.documentId && documentId !== entry.documentId) ||
        (resume && (resume.recordingId !== rec.recordingId || resume.trackId !== track.trackId ||
          !Number.isSafeInteger(resume.segment) || resume.segment < 0))) {
      entry.stopped = true;
      sendToPort(entry, { type: 'stop', reason: 'not-recording' });
      return;
    }
    entry.track = track;
    if (!entry.disconnected) _ports.set(entry.tabId, entry);
    var segment;
    if (resume) {
      segment = m.resume.segment;
      if (segment > track.segment) {
        track.segment = segment;
        persistSoon();
      }
      entry.lastAckedSeq = Number.isSafeInteger(m.resume.lastAckedSeq) ? m.resume.lastAckedSeq : -1;
    } else {
      track.segment += 1;
      segment = track.segment;
      persistSoon();
      store().upsertTrack(rec.recordingId, { trackId: track.trackId, segments: segment + 1 }).catch(function () {});
      appendMarker(rec, track, 'navigation', { url: originAndPath(m.href) });
    }
    entry.recordingId = rec.recordingId;
    entry.trackId = track.trackId;
    entry.segment = segment;
    var start = {
      type: 'start',
      recordingId: rec.recordingId,
      trackId: track.trackId,
      segment: segment,
      limits: {}
    };
    var patterns = sensitivePatterns();
    if (patterns) start.patterns = patterns;
    sendToPort(entry, start);
  }

  async function onBatch(entry, m) {
    if (!entry.recordingId || m.recordingId !== entry.recordingId || !Number.isSafeInteger(m.seq) || m.seq < 0) return;
    var clean = scrubbed(entry.tabId, Array.isArray(m.chunks) ? m.chunks : []);
    if (!clean) {
      // Not written, and this document records no more: a later chunk
      // would build on the one left out.
      entry.stopped = true;
      if (_ports.get(entry.tabId) === entry) releaseFirstBatchWaiters(entry.tabId);
      var failed = recordingById(entry.recordingId);
      if (failed) appendMarker(failed, entry.track, 'gap', { reason: 'scrub-failed' });
      sendToPort(entry, { type: 'stop', reason: 'scrub-failed' });
      return;
    }
    var chunks = clean.map(function (chunk) {
      return Object.assign({}, chunk, { trackId: entry.trackId, segment: entry.segment });
    });
    var result;
    try {
      result = await store().appendChunks(entry.recordingId, chunks, {
        trackId: entry.trackId, segment: entry.segment, seq: m.seq, lastAckedSeq: entry.lastAckedSeq
      });
    } catch (error) {
      // The document retains this batch and its successors. Its next port
      // will replay them against the checkpoint committed with the chunks.
      entry.stopped = true;
      try { entry.port.disconnect(); } catch (_error) { /* already disconnected */ }
      warn('batch write failed', error);
      return;
    }
    if (_ports.get(entry.tabId) === entry) releaseFirstBatchWaiters(entry.tabId);
    if (result.missing) {
      entry.stopped = true;
      sendToPort(entry, { type: 'stop', reason: 'not-recording' });
      return;
    }
    if (result.posterFrameKey && globalScope.prepareRecordingPoster) {
      // Poster encoding is best effort and must not delay the recorder's ACK.
      globalScope.prepareRecordingPoster(entry.recordingId).catch(error => warn('poster unavailable', error));
    }
    if (result && result.truncated) {
      // Remembered so later documents are neither injected nor started.
      var full = recordingById(entry.recordingId);
      if (full && !full.truncated) {
        full.truncated = true;
        persistSoon();
      }
      if (full) appendMarker(full, entry.track, 'gap', { reason: 'recording-full' });
      entry.stopped = true;
      sendToPort(entry, { type: 'stop', reason: 'recording-full' });
    } else {
      entry.lastAckedSeq = Math.max(entry.lastAckedSeq, m.seq);
      sendToPort(entry, { type: 'ack', seq: m.seq });
    }
    indexSoon();
  }

  async function onContentMarker(entry, kind, data, t) {
    var rec = recordingById(entry.recordingId);
    if (rec && entry.track) await appendMarker(rec, entry.track, String(kind || 'note'), data || {}, t);
  }

  // ---------------------------------------------------------------------------
  // Action hooks
  // ---------------------------------------------------------------------------

  // Both drivers await this before running the action, so it resolves within
  // the start budget even when the injection or the database stalls (a page
  // showing a JS dialog takes no injection until it closes).
  function noteActionStart(input) {
    var work = startAction(input);
    var timer = null;
    var budget = new Promise(function (resolve) {
      timer = _deps.setTimeout(resolve, _deps.startBudgetMs);
    });
    return Promise.race([work, budget]).then(function () {
      if (timer !== null) _deps.clearTimeout(timer);
    });
  }

  async function startAction(input) {
    var info = input || {};
    var correlation = correlationFor(info);
    var tabId = info.tabId;
    var driver = info.driver === 'autopilot' ? 'autopilot' : 'mcp';
    if (!correlation || !Number.isFinite(tabId) || !recordingEnabled(driver)) return;
    // A close or opt-out can arrive while this action is waiting on the database.
    // Other tabs in the same recording still own their own pending starts.
    cancelStarts(function (other) { return other.tabId === tabId && other.correlation !== correlation; }, 'reassigned');
    var start = { tabId: tabId, correlation: correlation, agentId: info.agentId, driver: driver };
    _pendingStarts.add(start);
    var rec;
    try {
      await restored();
      if (start.cancelled || !recordingEnabled(driver)) return;
      rec = await ensureRecording(info);
      if (!rec || start.cancelled) return;
      var result = await ensureTrack(rec, start, info.logicalTab);
      if (!result || start.cancelled || !trackIsCurrent(rec, result.track)) return;
      if (result.created) {
        var attached = await attachTab(rec, result.track);
        if (attached && trackIsCurrent(rec, result.track)) await waitForFirstBatch(tabId, NEW_TRACK_WAIT_MS);
        if (start.cancelled || !trackIsCurrent(rec, result.track)) return;
      }
      var data = { actionId: info.actionId || null, tool: info.tool || null, label: sanitizeLabel(info.reason || '') };
      appendMarker(rec, result.track, 'action-start', data);
      sendToTab(info.tabId, { type: 'mark', kind: 'action-start', data: data });
      var pendingEnd = _pendingEnds.get(info.tabId);
      var pendingOwner = pendingEnd && correlationFor(pendingEnd);
      if (pendingEnd && (!pendingOwner || pendingOwner === correlation) &&
          pendingEnd.actionId === info.actionId && now() - pendingEnd.at <= PENDING_END_MS) {
        _pendingEnds.delete(info.tabId);
        await finishAction(rec, result.track, pendingEnd);
      }
    } catch (error) {
      warn('action start failed', error);
    } finally {
      _pendingStarts.delete(start);
      if (rec && start.cancelled && !hasPendingStart(correlation) &&
          !Object.values(rec.tracks).some(function (track) { return track.live; })) {
        await finalizeRecording(rec, start.cancelled);
      }
    }
  }

  async function noteActionEnd(input) {
    var info = input || {};
    var epoch = captureEpoch;
    try {
      await restored();
      if (epoch !== captureEpoch || enterprise?.current?.enabled) return;
      if (!Number.isFinite(info.tabId)) return;
      if (!_enabled || (info.driver !== 'autopilot' && info.agentId && !_mcpHistory)) return;
      var correlation = correlationFor(info);
      var found = recordingForTab(info.tabId);
      if (!found || !trackIsCurrent(found.rec, found.track) ||
          (correlation && found.rec.correlation !== correlation)) {
        // open_tab / switch_tab report the end before the new tab's start.
        _pendingEnds.set(info.tabId, Object.assign({}, info, { at: now() }));
        return;
      }
      await finishAction(found.rec, found.track, info);
    } catch (error) {
      warn('action end failed', error);
    }
  }

  async function finishAction(rec, track, info) {
    appendMarker(rec, track, 'action-end', {
      actionId: info.actionId || null,
      tool: info.tool || null,
      success: info.success !== false
    });
    sendToTab(track.tabId, { type: 'settle', actionId: info.actionId || null });
    await linkRecording(rec, { tabId: track.tabId });
  }

  async function onVisualSessionCleared(entry, reason) {
    try {
      var tabId = entry && Number(entry.tabId);
      if (!Number.isFinite(tabId)) return;
      function sameOwner(owner) {
        return (!entry.driver || owner.driver === entry.driver) &&
          (!entry.agentId || !owner.agentId || owner.agentId === entry.agentId);
      }
      cancelStarts(function (start) { return start.tabId === tabId && sameOwner(start); }, reason || 'cleared');
      await restored();
      var found = recordingForTab(tabId);
      if (found && !sameOwner(found.rec)) return;
      await endTrack(tabId, reason || 'cleared');
    } catch (error) {
      warn('track end failed', error);
    }
  }

  async function finalizeAutopilotSession(sessionId) {
    try {
      cancelStarts(function (start) { return start.correlation === 'ap:' + sessionId; }, 'session-ended');
      await restored();
      var rec = _state.recordings['ap:' + sessionId];
      if (rec) await finalizeRecording(rec, 'session-ended');
    } catch (error) {
      warn('autopilot finalize failed', error);
    }
  }

  // ---------------------------------------------------------------------------
  // Deletion, retention, housekeeping
  // ---------------------------------------------------------------------------

  async function onHistoryDeleted(historySessionIds) {
    try {
      await store().deleteByHistorySessionIds((historySessionIds || []).filter(Boolean));
      await writeIndexNow();
    } catch (error) {
      warn('history delete follow-up failed', error);
    }
  }

  async function onHistoryCleared() {
    try {
      await store().clearAll({ keepLive: true });
      await writeIndexNow();
    } catch (error) {
      warn('history clear follow-up failed', error);
    }
  }

  async function historyExists(id) {
    try {
      var journal = _deps.journal();
      if (journal && typeof journal.hasSession === 'function' && await journal.hasSession(id)) return true;
    } catch (_error) { /* fall through */ }
    try {
      var logger = _deps.logger();
      if (logger && typeof logger.loadSession === 'function' && await logger.loadSession(id)) return true;
    } catch (_error) { /* fall through */ }
    return false;
  }

  function idsOf(index) {
    var ids = new Set();
    (Array.isArray(index) ? index : []).forEach(function (row) {
      if (row && typeof row.id === 'string') ids.add(row.id);
    });
    return ids;
  }

  // Every history-removal path (count caps, retention, journal budget, user
  // deletes) rewrites the session index; follow it, confirming each id is
  // really gone before deleting its recording.
  async function followSessionIndex(oldIndex, newIndex) {
    var before = idsOf(oldIndex);
    var after = idsOf(newIndex);
    var removed = [];
    before.forEach(function (id) { if (!after.has(id)) removed.push(id); });
    var gone = [];
    for (var i = 0; i < removed.length; i++) {
      if (!(await historyExists(removed[i]))) gone.push(removed[i]);
    }
    if (gone.length) {
      await store().deleteByHistorySessionIds(gone);
      indexSoon();
    }
    // New index rows may be the history row a live MCP recording waits for.
    var keys = Object.keys(_state.recordings);
    for (var k = 0; k < keys.length; k++) {
      var rec = _state.recordings[keys[k]];
      if (rec && !rec.historySessionId && rec.driver === 'mcp') await linkRecording(rec, null);
    }
  }

  async function retentionDays() {
    try {
      var bag = await chromeApi().storage.local.get(RETENTION_DAYS_KEY);
      var days = Math.round(Number(bag && bag[RETENTION_DAYS_KEY]));
      if (!Number.isFinite(days)) return DEFAULT_RETENTION_DAYS;
      return Math.min(365, Math.max(1, days));
    } catch (_error) {
      return DEFAULT_RETENTION_DAYS;
    }
  }

  async function housekeeping() {
    try {
      var days = await retentionDays();
      await store().pruneOlderThan(now() - days * DAY_MS, { driver: 'mcp' });
      var bag = await chromeApi().storage.local.get(SESSION_INDEX_KEY);
      var known = Array.from(idsOf(bag && bag[SESSION_INDEX_KEY]));
      await store().sweepOrphans({ knownHistoryIds: known, now: now() });
      await writeIndexNow();
    } catch (error) {
      warn('housekeeping failed', error);
    }
  }

  async function setEnabled(enabled, reason = 'recording-disabled') {
    _enabled = enabled !== false;
    if (_enabled) return;
    cancelStarts(function () { return true; }, reason);
    // Turning recording off stops every live recording and keeps what exists.
    var finishing = Object.values(_state.recordings).map(function (rec) {
      return finalizeRecording(rec, reason);
    });
    await Promise.all([persistNow()].concat(finishing));
  }

  // Turning MCP session recording off stops live MCP recordings. Each is linked
  // first, so a run whose history row already exists stays watchable.
  async function setMcpHistory(enabled) {
    _mcpHistory = enabled !== false;
    if (_mcpHistory) return;
    cancelStarts(function (start) { return start.driver === 'mcp'; }, 'mcp-history-disabled');
    var finishing = Object.values(_state.recordings).filter(function (rec) {
      return rec.driver === 'mcp';
    }).map(function (rec) {
      return finalizeRecording(rec, 'mcp-history-disabled');
    });
    await Promise.all([persistNow()].concat(finishing));
  }

  // ---------------------------------------------------------------------------
  // Chrome event wiring
  // ---------------------------------------------------------------------------

  // A navigation can be the event that wakes a stopped service worker, so the
  // saved state is restored before deciding whether this tab is recorded.
  function onCommitted(details) {
    if (!details || details.frameId !== 0 || details.documentLifecycle === 'prerender') return null;
    return restored().then(function () {
      var found = recordingForTab(details.tabId);
      if (!found || !trackIsCurrent(found.rec, found.track)) return;
      _lastCommittedDocument.set(found.track, details.documentId || null);
      if (found.rec.truncated) {
        appendMarker(found.rec, found.track, 'gap', { reason: 'recording-full' });
        return;
      }
      var verdict = recordableUrl(details.url);
      if (!verdict.ok) {
        appendMarker(found.rec, found.track, 'gap', { reason: verdict.reason, origin: verdict.origin });
        return;
      }
      inject(found.rec, found.track, details.documentId || null);
      if (details.documentId) {
        var documentId = details.documentId;
        _deps.setTimeout(function () {
          var port = _ports.get(details.tabId);
          if (_lastCommittedDocument.get(found.track) === documentId &&
              (!port || port.documentId !== documentId || port.track !== found.track)) {
            inject(found.rec, found.track, documentId);
          }
        }, HELLO_FALLBACK_MS);
      }
    }).catch(function (error) { warn('navigation follow failed', error); });
  }

  function onAlarm(alarm) {
    var name = alarm && alarm.name;
    if (typeof name !== 'string') return;
    if (name.indexOf(FINALIZE_ALARM_PREFIX) === 0) {
      restored().then(function () {
        var rec = recordingById(name.slice(FINALIZE_ALARM_PREFIX.length));
        if (!rec) return null;
        var anyLive = Object.keys(rec.tracks).some(function (key) { return rec.tracks[key].live; });
        return anyLive ? null : finalizeRecording(rec, 'idle');
      }).catch(function (error) { warn('finalize alarm failed', error); });
    } else if (name === SWEEP_ALARM) {
      housekeeping();
    }
  }

  function onStorageChanged(changes, area) {
    if (area !== 'local' || !changes) return;
    if (!enterprise && changes[ENABLED_KEY]) {
      restored().then(function () { return setEnabled(changes[ENABLED_KEY].newValue !== false); });
    }
    if (!enterprise && changes[MCP_HISTORY_KEY]) {
      var mcpHistoryChange = changes[MCP_HISTORY_KEY];
      restored().then(function () { return setMcpHistory(mcpHistoryChange.newValue !== false); })
        .catch(function (error) { warn('MCP recording switch follow failed', error); });
    }
    if (changes[SESSION_INDEX_KEY]) {
      var change = changes[SESSION_INDEX_KEY];
      restored().then(function () { return followSessionIndex(change.oldValue, change.newValue); })
        .catch(function (error) { warn('index follow failed', error); });
    }
  }

  function onTabRemoved(tabId) {
    releaseFirstBatchWaiters(tabId);
    cancelStarts(function (start) { return start.tabId === tabId; }, 'tab-closed');
    return restored().then(function () {
      if (_state.tabs[tabId]) return endTrack(tabId, 'tab-closed');
      return null;
    });
  }

  function init() {
    if (_initialized) return;
    var api = chromeApi();
    if (!api || !api.runtime) return;
    _initialized = true;
    enterprise = globalScope.FsbEnterpriseMode;
    var policyChanges = restored();
    enterprise?.subscribe(function (state, previous) {
      if (state.enabled !== Boolean(previous?.enabled)) {
        // Retire disconnected ports too: their message queues can outlive the tab.
        captureEpoch++;
        _pendingEnds.clear();
      }
      if (!previous) return;
      var pageChanged = previous.values[ENABLED_KEY] !== state.values[ENABLED_KEY];
      var mcpChanged = previous.values[MCP_HISTORY_KEY] !== state.values[MCP_HISTORY_KEY];
      if (!pageChanged && !mcpChanged) return;
      policyChanges = policyChanges.then(async function () {
        if (pageChanged) await setEnabled(state.values[ENABLED_KEY], state.enabled ? 'enterprise-mode' : 'recording-disabled');
        if (mcpChanged) await setMcpHistory(state.values[MCP_HISTORY_KEY]);
      }).catch(function (error) { warn('recording policy update failed', error); });
    });
    try { api.runtime.onConnect.addListener(onConnect); } catch (error) { warn('onConnect unavailable', error); }
    try { api.webNavigation.onCommitted.addListener(onCommitted); } catch (error) { warn('webNavigation unavailable', error); }
    try { api.tabs.onRemoved.addListener(onTabRemoved); } catch (error) { warn('tabs.onRemoved unavailable', error); }
    try { api.storage.onChanged.addListener(onStorageChanged); } catch (error) { warn('storage.onChanged unavailable', error); }
    try { api.alarms.onAlarm.addListener(onAlarm); } catch (error) { warn('alarms unavailable', error); }
    try {
      api.alarms.get(SWEEP_ALARM, function (existing) {
        if (!existing) api.alarms.create(SWEEP_ALARM, { delayInMinutes: 5, periodInMinutes: 24 * 60 });
      });
    } catch (error) {
      warn('sweep alarm failed', error);
    }
    restored();
  }

  var api = {
    PORT_NAME: PORT_NAME,
    INDEX_KEY: INDEX_KEY,
    ENABLED_KEY: ENABLED_KEY,
    RECORDER_FILES: RECORDER_FILES.slice(),
    init: init,
    noteActionStart: noteActionStart,
    noteActionEnd: noteActionEnd,
    onVisualSessionCleared: onVisualSessionCleared,
    finalizeAutopilotSession: finalizeAutopilotSession,
    onHistoryDeleted: onHistoryDeleted,
    onHistoryCleared: onHistoryCleared,
    housekeeping: housekeeping,
    _test: {
      START_BUDGET_MS: START_BUDGET_MS,
      recordableUrl: recordableUrl,
      sanitizeLabel: sanitizeLabel,
      correlationFor: correlationFor,
      onConnect: onConnect,
      onCommitted: onCommitted,
      onAlarm: onAlarm,
      onStorageChanged: onStorageChanged,
      onTabRemoved: onTabRemoved,
      followSessionIndex: followSessionIndex,
      persistNow: persistNow,
      restored: restored,
      writeIndexNow: writeIndexNow,
      state: function () { return _state; },
      ports: function () { return _ports; },
      tabsAwaitingFirstBatch: function () { return _firstBatchWaiters.size; },
      setDeps: function (deps) {
        Object.keys(deps || {}).forEach(function (key) { _deps[key] = deps[key]; });
      },
      reset: function () {
        _state = { recordings: {}, tabs: {} };
        _ports.clear();
        _pendingEnds.clear();
        _injecting.clear();
        _pendingStarts.clear();
        _firstBatchWaiters.clear();
        _creating.clear();
        _enabled = true;
        _mcpHistory = true;
        _restorePromise = null;
        _persistTimer = null;
        _indexTimer = null;
        _initialized = false;
      }
    }
  };

  globalScope.FsbPageRecorderHost = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else init();
})(typeof self !== 'undefined' ? self : globalThis);
