(function(global) {
  'use strict';

  /**
   * Phase 237 plan 01 + 02 -- agent registry foundation with storage write-
   * through and SW-wake reconciliation.
   *
   * Keystone module that owns "who owns which tab" for v0.9.60 multi-agent
   * tab concurrency.
   *
   *   - In-memory Maps (agents, tabOwners, tabsByAgent)
   *   - registerAgent / releaseAgent / bindTab / releaseTab
   *   - isOwnedBy / getOwner / getAgentTabs / listAgents
   *   - formatAgentIdForDisplay (D-02 canonical 6-char prefix helper)
   *   - withRegistryLock (4-line promise-chain mutex; serializes all
   *     mutating ops within the single-threaded MV3 service worker)
   *   - chrome.storage.session write-through under FSB_AGENT_REGISTRY_STORAGE_KEY
   *     in versioned envelope { v: 1, records: { ... } } (AGENT-02)
   *   - hydrate() rebuilds Maps from storage and reconciles against
   *     chrome.tabs.query({}); ghost records are dropped from BOTH in-memory
   *     Maps AND storage. Each drop emits an agent:reaped event through the
   *     existing Phase 211 LOG-04 ring buffer via rateLimitedWarn (AGENT-03).
   *
   * Background.js wiring lands in plan 03.
   *
   * Per CONTEXT.md D-01: file path is utils/, sibling to mcp-visual-session.js
   * (the legacy sunset directory is intentionally avoided).
   *
   * Per CONTEXT.md D-03: ghost-record drops emit through rateLimitedWarn with
   * per-reason category 'agent-reaped-<reason>' so different drop reasons
   * surface independently in the diagnostics ring.
   *
   * Per CONTEXT.md D-04: registry is connection-agnostic in Phase 237.
   * The MCP-transport linkage field lands cleanly in Phase 241.
   */

  // ---- Constants ----------------------------------------------------------

  var FSB_AGENT_REGISTRY_STORAGE_KEY = 'fsbAgentRegistry';
  var FSB_AGENT_REGISTRY_PAYLOAD_VERSION = 1;
  var FSB_AGENT_ID_PREFIX = 'agent_';
  var FSB_AGENT_DISPLAY_HEX_LENGTH = 6;
  var FSB_AGENT_LOG_PREFIX = 'AGT';
  var FSB_AGENT_REAP_RATE_LIMIT_CATEGORY_BASE = 'agent-reaped';
  var FSB_DELEGATION_ID_PATTERN = /^[A-Za-z0-9_-]{8,128}$/;
  var FSB_HOLD_LEASE_VERSION = 2;
  var FSB_HOLD_LEASE_LEGACY_VERSION = 1;
  var FSB_HOLD_LEASE_MS = 5 * 60 * 1000;
  var FSB_DELEGATION_RELEASE_RECEIPT_VERSION = 1;
  var FSB_DELEGATION_RELEASE_RECEIPT_LIMIT = 128;
  var FSB_AGENT_ID_MAX_LENGTH = 128;
  var FSB_AGENT_RECORD_LIMIT = 64;
  var FSB_AGENT_TAB_LIMIT = 4096;
  var FSB_OWNERSHIP_TOKEN_MAX_LENGTH = 256;
  var FSB_CONNECTION_ID_MAX_LENGTH = 128;
  var FSB_STAGED_RELEASE_MAX_FUTURE_MS = 5 * 60 * 1000;
  // Tabs an MCP agent opened (open_tab, navigate with no tab) or that its
  // actions spawned are remembered here, so that when the agent leaves, the
  // tab becomes an orphan any agent may list, close or take over. Tabs the
  // user opened are never marked and stay closed to agents.
  var FSB_AGENT_OPENED_TAB_LIMIT = 200;
  var FSB_AGENT_OPENED_TAB_ORIGINS = ['opened', 'spawned'];
  // Chrome tab ids are signed integers. A release count cannot truthfully
  // exceed the complete positive id space, so reject larger persisted proof.
  var FSB_DELEGATION_RELEASED_TAB_COUNT_MAX = 0x7fffffff;

  // Phase 241 plan 01: cap + grace constants ---------------------------------
  // D-05: cap is persisted in chrome.storage.local under fsbAgentCap so it
  // survives SW restart. NOT chrome.storage.session (which is wiped on wake).
  // D-07: 10s grace. The Chrome alarms API minimum delay is 30s (Chrome 120+),
  // so we MUST use setTimeout for the staged release; hydrate-time recovery
  // covers SW eviction.
  var FSB_AGENT_CAP_STORAGE_KEY = 'fsbAgentCap';
  // Compatibility mirror consumed by the anonymous telemetry collector. The
  // registry Map is authoritative; this storage value is always replaced with
  // `_agents.size` and is never incremented/decremented independently.
  var FSB_ACTIVE_AGENT_COUNT_STORAGE_KEY = 'fsbActiveAgentsCount';
  var FSB_AGENT_CAP_DEFAULT = 8;
  var FSB_AGENT_CAP_MIN = 1;
  var FSB_AGENT_CAP_MAX = 64;
  var RECONNECT_GRACE_MS = 10000;

  // LOG-04 category constants (D-04, D-09, Q3 resolution).
  var FSB_AGENT_CAP_REACHED_CATEGORY = 'agent-cap-reached';
  var FSB_AGENT_CAP_LOWERED_CATEGORY = 'agent-cap-lowered-grandfathered';
  var FSB_AGENT_GRACE_EXPIRED_CATEGORY = 'agent-grace-expired';

  // Phase 243 WR-02: module-scope guards for the chrome.storage.onChanged cap
  // listener. _capListenerAttached ensures at most ONE listener is attached
  // per SW classloader lifetime. _capListenerLiveSelf is the live registry
  // instance the listener should mutate; refreshed every constructor call so
  // re-instantiation (test harness or post-SW-wake) routes events to the
  // latest registry without leaking stale `self` captures into the listener.
  var _capListenerAttached = false;
  var _capListenerLiveSelf = null;

  function _clampCap(v) {
    if (typeof v !== 'number' || !Number.isFinite(v)) return FSB_AGENT_CAP_DEFAULT;
    var i = Math.floor(v);
    if (i < FSB_AGENT_CAP_MIN) return FSB_AGENT_CAP_MIN;
    if (i > FSB_AGENT_CAP_MAX) return FSB_AGENT_CAP_MAX;
    return i;
  }

  // ---- Storage helpers (mirror background.js:563-591 with v: 1 envelope) --
  //
  // Both helpers reference globalThis.chrome lazily so the module loads
  // cleanly under Node test harnesses where chrome is mocked AFTER module
  // load. Reads distinguish a genuinely absent registry from corrupt or
  // unreadable authority; writes retain their legacy best-effort mode unless
  // an authority transition explicitly requests strict persistence.

  function _getChrome() {
    return (typeof globalThis !== 'undefined' && globalThis.chrome) ? globalThis.chrome : null;
  }

  function _getCapRecommendationModule() {
    if (global && global.FsbAgentCapRecommendation) return global.FsbAgentCapRecommendation;
    if (typeof globalThis !== 'undefined' && globalThis.FsbAgentCapRecommendation) {
      return globalThis.FsbAgentCapRecommendation;
    }
    return null;
  }

  async function _resolveRecommendedCap() {
    var recommendation = _getCapRecommendationModule();
    if (recommendation && typeof recommendation.getRecommendedAgentCap === 'function') {
      try {
        return _clampCap(await recommendation.getRecommendedAgentCap());
      } catch (_e) {
        return FSB_AGENT_CAP_DEFAULT;
      }
    }
    return FSB_AGENT_CAP_DEFAULT;
  }

  async function readPersistedAgentRegistry() {
    var c = _getChrome();
    if (!c || !c.storage || !c.storage.session || typeof c.storage.session.get !== 'function') {
      throw new Error('Agent registry session storage unavailable');
    }
    var stored;
    try {
      stored = await c.storage.session.get([FSB_AGENT_REGISTRY_STORAGE_KEY]);
    } catch (_error) {
      throw new Error('Agent registry session storage read failed');
    }
    if (!isPlainObject(stored)) {
      throw new Error('Agent registry session storage response is corrupt');
    }
    if (!Object.prototype.hasOwnProperty.call(stored, FSB_AGENT_REGISTRY_STORAGE_KEY)) {
      return null;
    }
    var payload = stored[FSB_AGENT_REGISTRY_STORAGE_KEY];
    if (!isPlainObject(payload)) {
      throw new Error('Agent registry persisted envelope is corrupt');
    }
    if (payload.v !== FSB_AGENT_REGISTRY_PAYLOAD_VERSION) {
      throw new Error('Agent registry persisted envelope version is unsupported');
    }
    return payload;
  }

  async function readDurablyTerminalDelegations(delegationIds) {
    var out = new Set();
    if (delegationIds.length === 0) return out;
    try {
      var eventStore = global && global.FsbDelegationEventStore;
      if ((!eventStore || typeof eventStore.readDurablyTerminalDelegations !== 'function')
        && typeof require === 'function') {
        eventStore = require('./delegation-event-store.js');
      }
      if (!eventStore || typeof eventStore.readDurablyTerminalDelegations !== 'function') return out;
      var terminalIds = await eventStore.readDurablyTerminalDelegations(delegationIds);
      if (!Array.isArray(terminalIds)) return out;
      terminalIds.forEach(function(delegationId) {
        if (delegationIds.indexOf(delegationId) !== -1) out.add(delegationId);
      });
    } catch (_error) { /* inability to prove terminal keeps receipts unacknowledged */ }
    return out;
  }

  async function writePersistedAgentRegistry(records, extras, strict) {
    var c = _getChrome();
    if (!c || !c.storage || !c.storage.session) {
      if (strict === true) throw new Error('Agent registry session storage unavailable');
      return;
    }
    try {
      var nextRecords = (records && typeof records === 'object') ? records : {};
      var nextExtras = (extras && typeof extras === 'object') ? extras : {};
      if (Object.keys(nextRecords).length === 0 && Object.keys(nextExtras).length === 0) {
        if (typeof c.storage.session.remove === 'function') {
          await c.storage.session.remove(FSB_AGENT_REGISTRY_STORAGE_KEY);
        } else if (strict === true) {
          throw new Error('Agent registry session removal unavailable');
        }
        return;
      }
      var envelope = {
        v: FSB_AGENT_REGISTRY_PAYLOAD_VERSION,
        records: nextRecords
      };
      // Phase 240 D-04: additive extras (tabMetadata) carried at the
      // envelope's top level. v: 1 unchanged because older readers ignore
      // unknown fields.
      if (nextExtras && typeof nextExtras === 'object') {
        Object.keys(nextExtras).forEach(function(key) {
          envelope[key] = nextExtras[key];
        });
      }
      var payload = {};
      payload[FSB_AGENT_REGISTRY_STORAGE_KEY] = envelope;
      if (typeof c.storage.session.set === 'function') {
        await c.storage.session.set(payload);
      } else if (strict === true) {
        throw new Error('Agent registry session write unavailable');
      }
    } catch (error) {
      if (strict === true) throw error;
      // best-effort; do not throw
    }
  }

  // ---- Diagnostic emission (RESEARCH.md Pattern 5 Option A; CONTEXT.md D-03)
  //
  // Lazy-references globalThis.rateLimitedWarn so a module load order issue
  // (Pitfall 5) does not crash the reaping path. Reaping is mandatory; the
  // diagnostic is best-effort.

  function emitAgentReapedEvent(agentId, tabId, reason) {
    var event = {
      type: 'agent:reaped',
      agentId: agentId,
      tabId: tabId,
      reason: reason,
      timestamp: Date.now(),
      agentIdShort: formatAgentIdForDisplay(agentId)
    };
    if (typeof globalThis !== 'undefined' && typeof globalThis.rateLimitedWarn === 'function') {
      try {
        globalThis.rateLimitedWarn(
          FSB_AGENT_LOG_PREFIX,
          FSB_AGENT_REAP_RATE_LIMIT_CATEGORY_BASE + '-' + reason,
          'agent reaped',
          { agentIdShort: event.agentIdShort, tabId: tabId, reason: reason }
        );
      } catch (_e) { /* swallow */ }
    }
    return event;
  }

  // ---- Promise-chain mutex (RESEARCH.md Pattern 3 verbatim) ---------------
  //
  // Module-scope (NOT instance-scope). The MV3 service worker is single-
  // threaded; one chain serializes all callers across all registry instances.
  // After SW eviction, the chain is reborn as Promise.resolve() -- correct
  // because no operations are in-flight on a freshly-spawned SW.
  //
  // The .then(fn, fn) shape runs the next handler whether the prior one
  // fulfilled or rejected, so a single thrown handler does NOT poison the
  // chain. The .catch(() => {}) on assignment ensures _registryChain itself
  // never holds a rejected promise (which would leak to UnhandledRejection).

  var _registryChain = Promise.resolve();
  function withRegistryLock(fn) {
    var next = _registryChain.then(fn, fn);
    _registryChain = next.catch(function() { /* swallow so chain continues */ });
    return next;
  }

  // ---- Display helper (D-02 canonical) ------------------------------------
  //
  // Single source of truth for short-prefix display. UI / log call sites
  // MUST use this helper rather than slicing IDs locally. Phase 243 (badge)
  // and Phase 244 (MCP tool descriptions) both consume it.

  function formatAgentIdForDisplay(agentId) {
    if (typeof agentId !== 'string') return '';
    if (agentId.indexOf(FSB_AGENT_ID_PREFIX) !== 0) return '';
    var hex = agentId.slice(FSB_AGENT_ID_PREFIX.length).replace(/-/g, '');
    return FSB_AGENT_ID_PREFIX + hex.slice(0, FSB_AGENT_DISPLAY_HEX_LENGTH);
  }

  // ---- AgentRecord helpers ------------------------------------------------

  function isPositiveInteger(value) {
    return Number.isSafeInteger(value) && value > 0;
  }

  function isPlainObject(value) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
    var proto = Object.getPrototypeOf(value);
    return proto === Object.prototype || proto === null;
  }

  function hasExactKeys(value, expected) {
    if (!isPlainObject(value)) return false;
    var actual = Object.keys(value).sort();
    var wanted = expected.slice().sort();
    return actual.length === wanted.length && actual.every(function(key, index) {
      return key === wanted[index];
    });
  }

  function hasOnlyKeys(value, allowed) {
    if (!isPlainObject(value)) return false;
    var permitted = new Set(allowed);
    return Object.keys(value).every(function(key) { return permitted.has(key); });
  }

  function canonicalPersistedAgentRecords(value) {
    if (!isPlainObject(value)) {
      throw new Error('Agent registry records envelope is corrupt');
    }
    var agentIds = Object.keys(value);
    if (agentIds.length > FSB_AGENT_RECORD_LIMIT) {
      throw new Error('Agent registry record capacity exceeded');
    }
    var seenTabs = new Set();
    var records = Object.create(null);
    agentIds.forEach(function(agentId) {
      var record = value[agentId];
      if (typeof agentId !== 'string'
        || agentId.length === 0
        || agentId.length > FSB_AGENT_ID_MAX_LENGTH
        || !hasOnlyKeys(record, [
          'agentId', 'createdAt', 'tabIds', 'windowId', 'legacy', 'connectionId',
          'clientInfo', 'selectedTabId'
        ])
        || record.agentId !== agentId
        || !Number.isSafeInteger(record.createdAt)
        || record.createdAt < 0
        || !Array.isArray(record.tabIds)
        || record.tabIds.length > FSB_AGENT_TAB_LIMIT) {
        throw new Error('Agent registry record is corrupt');
      }
      var tabIds = [];
      record.tabIds.forEach(function(tabId) {
        if (!isPositiveInteger(tabId) || seenTabs.has(tabId)) {
          throw new Error('Agent registry tab authority is corrupt');
        }
        seenTabs.add(tabId);
        tabIds.push(tabId);
      });
      if (record.windowId !== undefined && !Number.isSafeInteger(record.windowId)) {
        throw new Error('Agent registry record window is corrupt');
      }
      if (record.legacy !== undefined && record.legacy !== true) {
        throw new Error('Agent registry legacy marker is corrupt');
      }
      if (record.connectionId !== undefined
        && (typeof record.connectionId !== 'string'
          || record.connectionId.length === 0
          || record.connectionId.length > FSB_CONNECTION_ID_MAX_LENGTH)) {
        throw new Error('Agent registry connection identity is corrupt');
      }
      if (record.clientInfo !== undefined) {
        if (!hasOnlyKeys(record.clientInfo, ['name', 'version'])
          || Object.keys(record.clientInfo).length === 0
          || (record.clientInfo.name !== undefined
            && (typeof record.clientInfo.name !== 'string' || record.clientInfo.name.length > 256))
          || (record.clientInfo.version !== undefined
            && (typeof record.clientInfo.version !== 'string' || record.clientInfo.version.length > 256))) {
          throw new Error('Agent registry client identity is corrupt');
        }
      }
      if (record.selectedTabId !== undefined
        && (!isPositiveInteger(record.selectedTabId) || tabIds.indexOf(record.selectedTabId) === -1)) {
        throw new Error('Agent registry selected tab is corrupt');
      }
      var canonical = {
        agentId: agentId,
        createdAt: record.createdAt,
        tabIds: tabIds
      };
      ['windowId', 'legacy', 'connectionId', 'selectedTabId'].forEach(function(key) {
        if (record[key] !== undefined) canonical[key] = record[key];
      });
      if (record.clientInfo !== undefined) canonical.clientInfo = Object.assign({}, record.clientInfo);
      records[agentId] = canonical;
    });
    return records;
  }

  function canonicalPersistedDelegations(value, records) {
    if (!isPlainObject(value)) {
      throw new Error('Agent registry delegation envelope is corrupt');
    }
    var delegations = Object.create(null);
    var seenAgents = new Set();
    Object.keys(value).forEach(function(delegationId) {
      var agentId = value[delegationId];
      if (!isDelegationId(delegationId)
        || typeof agentId !== 'string'
        || !Object.prototype.hasOwnProperty.call(records, agentId)
        || records[agentId].agentId !== agentId
        || seenAgents.has(agentId)) {
        throw new Error('Agent registry delegation mapping is corrupt');
      }
      seenAgents.add(agentId);
      delegations[delegationId] = agentId;
    });
    return delegations;
  }

  function canonicalPersistedTabMetadata(value, tabOwners, records) {
    if (!isPlainObject(value)) {
      throw new Error('Agent registry tab metadata envelope is corrupt');
    }
    var metadata = Object.create(null);
    var keys = Object.keys(value);
    if (keys.length !== tabOwners.size) {
      throw new Error('Agent registry tab metadata coverage is corrupt');
    }
    keys.forEach(function(tabIdKey) {
      if (!/^[1-9][0-9]*$/.test(tabIdKey)) {
        throw new Error('Agent registry tab metadata identity is corrupt');
      }
      var tabId = Number(tabIdKey);
      var row = value[tabIdKey];
      var ownerAgentId = tabOwners.get(tabId);
      var ownerRecord = ownerAgentId ? records[ownerAgentId] : null;
      var isCurrent = hasExactKeys(row, [
        'ownershipToken', 'incognito', 'windowId', 'boundAt', 'forced',
        'lastAgentNavigationAt'
      ]);
      var isForcedLegacy = hasExactKeys(row, [
        'ownershipToken', 'incognito', 'windowId', 'boundAt', 'forced'
      ]);
      var isOriginalLegacy = hasExactKeys(row, [
        'ownershipToken', 'incognito', 'windowId', 'boundAt'
      ]);
      if (!isPositiveInteger(tabId)
        || String(tabId) !== tabIdKey
        || !tabOwners.has(tabId)
        || (!isCurrent && !isForcedLegacy && !isOriginalLegacy)
        || typeof row.ownershipToken !== 'string'
        || row.ownershipToken.length === 0
        || row.ownershipToken.length > FSB_OWNERSHIP_TOKEN_MAX_LENGTH
        || typeof row.incognito !== 'boolean'
        || (row.windowId !== null && !Number.isSafeInteger(row.windowId))
        || (row.windowId !== null
          && (!ownerRecord || !Number.isSafeInteger(ownerRecord.windowId)))
        || !Number.isSafeInteger(row.boundAt)
        || row.boundAt < 0
        || (row.forced !== undefined && typeof row.forced !== 'boolean')
        || (row.lastAgentNavigationAt !== undefined
          && row.lastAgentNavigationAt !== null
          && (!Number.isSafeInteger(row.lastAgentNavigationAt)
            || row.lastAgentNavigationAt < 0))) {
        throw new Error('Agent registry tab metadata is corrupt');
      }
      metadata[tabIdKey] = {
        ownershipToken: row.ownershipToken,
        incognito: row.incognito,
        windowId: row.windowId,
        boundAt: row.boundAt,
        forced: row.forced === true,
        lastAgentNavigationAt: Number.isSafeInteger(row.lastAgentNavigationAt)
          ? row.lastAgentNavigationAt
          : null
      };
    });
    return metadata;
  }

  function canonicalPersistedStagedReleases(value, records, nowMs) {
    if (!isPlainObject(value)) {
      throw new Error('Agent registry staged release envelope is corrupt');
    }
    var connectionIds = Object.keys(value);
    if (connectionIds.length > FSB_AGENT_RECORD_LIMIT) {
      throw new Error('Agent registry staged release capacity exceeded');
    }
    var staged = Object.create(null);
    var changed = false;
    connectionIds.forEach(function(connectionId) {
      var entry = value[connectionId];
      if (typeof connectionId !== 'string'
        || connectionId.length === 0
        || connectionId.length > FSB_CONNECTION_ID_MAX_LENGTH
        || !hasExactKeys(entry, ['deadline', 'agentIds'])
        || !Number.isSafeInteger(entry.deadline)
        || entry.deadline < 0
        || entry.deadline > nowMs + FSB_STAGED_RELEASE_MAX_FUTURE_MS
        || !Array.isArray(entry.agentIds)
        || entry.agentIds.length === 0
        || entry.agentIds.length > FSB_AGENT_RECORD_LIMIT) {
        throw new Error('Agent registry staged release is corrupt');
      }
      var seen = new Set();
      var liveAgentIds = [];
      entry.agentIds.forEach(function(agentId) {
        if (typeof agentId !== 'string'
          || agentId.length === 0
          || agentId.length > FSB_AGENT_ID_MAX_LENGTH
          || seen.has(agentId)) {
          throw new Error('Agent registry staged release identity is corrupt');
        }
        seen.add(agentId);
        var record = records[agentId];
        if (!record) {
          changed = true;
          return;
        }
        if (record.connectionId !== connectionId) {
          throw new Error('Agent registry staged release mapping is corrupt');
        }
        liveAgentIds.push(agentId);
      });
      Object.keys(records).forEach(function(agentId) {
        if (records[agentId].connectionId === connectionId && !seen.has(agentId)) {
          throw new Error('Agent registry staged release coverage is corrupt');
        }
      });
      if (liveAgentIds.length === 0) {
        changed = true;
        return;
      }
      staged[connectionId] = {
        deadline: entry.deadline,
        agentIds: liveAgentIds
      };
    });
    return { staged: staged, changed: changed };
  }

  // The agentOpenedTabs block is a convenience, not authority: a bad row is
  // dropped instead of quarantining the registry, and a missing block means
  // no tab is an orphan. Never throws.
  function canonicalPersistedAgentOpenedTabs(value) {
    var out = new Map();
    if (!isPlainObject(value)) return out;
    Object.keys(value).forEach(function(tabIdKey) {
      if (out.size >= FSB_AGENT_OPENED_TAB_LIMIT) return;
      if (!/^[1-9][0-9]*$/.test(tabIdKey)) return;
      var tabId = Number(tabIdKey);
      var row = value[tabIdKey];
      if (!isPositiveInteger(tabId)
        || String(tabId) !== tabIdKey
        || !hasExactKeys(row, ['origin', 'orphanedAt'])
        || FSB_AGENT_OPENED_TAB_ORIGINS.indexOf(row.origin) === -1
        || (row.orphanedAt !== null
          && (!Number.isSafeInteger(row.orphanedAt) || row.orphanedAt < 0))) {
        return;
      }
      out.set(tabId, { origin: row.origin, orphanedAt: row.orphanedAt });
    });
    return out;
  }

  function isDelegationId(value) {
    return typeof value === 'string' && FSB_DELEGATION_ID_PATTERN.test(value);
  }

  function cloneRecord(record) {
    if (!record || typeof record !== 'object') return null;
    try {
      return JSON.parse(JSON.stringify(record));
    } catch (_err) {
      return null;
    }
  }

  function mintAgentId() {
    if (typeof crypto !== 'undefined' && crypto && typeof crypto.randomUUID === 'function') {
      return FSB_AGENT_ID_PREFIX + crypto.randomUUID();
    }
    // Defensive fallback. Should never trigger in MV3 SW or Node 18+ (both
    // expose crypto.randomUUID natively). Kept so the module never throws.
    var rand = Math.random().toString(16).slice(2, 10);
    var stamp = Date.now().toString(16);
    return FSB_AGENT_ID_PREFIX + stamp + '-' + rand;
  }

  // Phase 240 D-04: per-bindTab opaque ownershipToken. Defense-in-depth so a
  // stolen agentId alone does not pass the dispatch gate. Distinct generator
  // from mintAgentId -- token format is a bare UUID (no agent_ prefix).
  function mintOwnershipToken() {
    if (typeof crypto !== 'undefined' && crypto && typeof crypto.randomUUID === 'function') {
      return crypto.randomUUID();
    }
    var rand = Math.random().toString(16).slice(2, 10);
    var stamp = Date.now().toString(16);
    return stamp + '-' + rand;
  }

  // ---- AgentRegistry constructor ------------------------------------------
  //
  // Mirrors mcp-visual-session.js:85-88 -- the v0.9.36 storage-keyed manager
  // pattern. Three Maps form the in-memory authoritative state:
  //
  //   _agents      : agentId  -> AgentRecord { agentId, createdAt, tabIds,
  //                    selectedTabId? }
  //   _tabOwners   : tabId    -> agentId      (AUTHORITATIVE owner index)
  //   _tabsByAgent : agentId  -> Set<tabId>   (reverse index for fast lookup)
  //
  // _hydrated flips true after hydrate() runs (plan 02 enforces "must hydrate
  // before serving requests"; in plan 01 the flag is informational only).

  function AgentRegistry(options) {
    options = options || {};
    this._agents = new Map();
    this._tabOwners = new Map();
    this._tabsByAgent = new Map();
    // Phase 240 D-04: per-tab metadata cache. tabId -> {ownershipToken,
    // incognito, windowId, boundAt}. Sibling Map (not nested in agent record)
    // so getTabMetadata stays a single Map.get(tabId) sync read for the
    // dispatch gate's same-microtask discipline (D-07).
    this._tabMetadata = new Map();
    // Phase 61: the server delegation id is correlation only. Extension-
    // minted agent ids remain authoritative for tab ownership. Both indexes
    // are kept so one-to-one conflicts fail without scanning or ambiguity.
    this._delegations = new Map();
    this._delegationByAgent = new Map();
    // Held tabs leave active automation ownership but remain reserved here.
    // Lease expiry never deletes these indexes; only exact restore/release may
    // transition them.
    this._holdLeases = new Map();
    this._heldTabDelegations = new Map();
    this._heldTabTokens = new Map();
    // Exact idempotency proof for the narrow window between registry release
    // and delegation-ledger terminal commit. Bounded and secret-free.
    this._delegationReleaseReceipts = new Map();
    this._now = typeof options.now === 'function' ? options.now : Date.now;
    this._hydrated = false;
    this._hydrationFailed = false;
    // Phase 241 plan 01: cap + grace state.
    // _cachedCap is the in-memory mirror of chrome.storage.local fsbAgentCap.
    // It is read sync on every claim under withRegistryLock; cross-context
    // updates arrive through the chrome.storage.onChanged subscriber.
    this._cachedCap = FSB_AGENT_CAP_DEFAULT;
    // _stagedReleases keys connectionId -> { deadline, timeoutId, agentIds }.
    // Persisted shape (sans timeoutId) lives under the registry envelope's
    // stagedReleases sibling block per Q2 resolution.
    this._stagedReleases = new Map();
    // tabId -> { origin: 'opened'|'spawned', orphanedAt: number|null }.
    // orphanedAt is set when the agent holding the tab is released; an
    // unowned tab with orphanedAt set is an orphan. Persisted with the
    // envelope as agentOpenedTabs.
    this._agentOpenedTabs = new Map();
    // tabId -> agentId while close_tab closes an orphan. Memory only: bindTab
    // refuses a claimed tab, so a close and a takeover cannot interleave.
    this._orphanCloseClaims = new Map();
    // Best-effort cross-context subscriber. Guards on chrome.storage.onChanged
    // availability so Node test harnesses without the API still construct.
    this._subscribeToCapChanges();
  }

  AgentRegistry.prototype._assertWritable = function() {
    if (this._hydrationFailed === true) {
      throw new Error('Agent registry hydration failed; mutations are quarantined');
    }
  };

  AgentRegistry.prototype._quarantineHydrationFailure = function() {
    this._agents.clear();
    this._tabOwners.clear();
    this._tabsByAgent.clear();
    this._tabMetadata.clear();
    this._delegations.clear();
    this._delegationByAgent.clear();
    this._holdLeases.clear();
    this._heldTabDelegations.clear();
    this._heldTabTokens.clear();
    this._delegationReleaseReceipts.clear();
    this._stagedReleases.forEach(function(entry) {
      if (entry && entry.timeoutId) {
        try { clearTimeout(entry.timeoutId); } catch (_error) { /* best-effort */ }
      }
    });
    this._stagedReleases.clear();
    this._agentOpenedTabs.clear();
    this._orphanCloseClaims.clear();
    this._hydrated = false;
    this._hydrationFailed = true;
  };

  // Marks the tabs an agent leaves behind as orphans. Called with the lock
  // held, before the agent's owner rows are deleted.
  AgentRegistry.prototype._orphanAgentTabs = function(agentId) {
    var self = this;
    var ownedTabs = this._tabsByAgent.get(agentId);
    if (!ownedTabs) return;
    var now = Date.now();
    ownedTabs.forEach(function(tabId) {
      var marker = self._agentOpenedTabs.get(tabId);
      if (marker && self._tabOwners.get(tabId) === agentId) marker.orphanedAt = now;
    });
  };

  // Keeps at most FSB_AGENT_OPENED_TAB_LIMIT markers, dropping the oldest
  // orphan first, then the oldest marker. A dropped marker only makes its
  // tab count as the user's.
  AgentRegistry.prototype._capAgentOpenedTabs = function() {
    var self = this;
    while (this._agentOpenedTabs.size > FSB_AGENT_OPENED_TAB_LIMIT) {
      var victim = null;
      this._agentOpenedTabs.forEach(function(marker, tabId) {
        if (victim === null && Number.isSafeInteger(marker.orphanedAt)) victim = tabId;
      });
      if (victim === null) victim = this._agentOpenedTabs.keys().next().value;
      self._agentOpenedTabs.delete(victim);
    }
  };

  // ---- Public API ---------------------------------------------------------

  /**
   * Register a new agent. ALWAYS mints a fresh agent_<full-uuid> via
   * crypto.randomUUID(). Caller-supplied ids are IGNORED (AGENT-01).
   * Caller-supplied opts are IGNORED in plan 01 (D-04 -- the registry is
   * connection-agnostic in Phase 237).
   *
   * @returns Promise<{ agentId, agentIdShort }>
   */
  AgentRegistry.prototype.registerAgent = function(/* opts ignored */) {
    var self = this;
    return withRegistryLock(async function() {
      self._assertWritable();
      // Phase 241 D-03: cap-check + insert atomic under withRegistryLock.
      // Sync reads inside the lock so 20-concurrent claims serialize cleanly.
      // Caller (mcp-tool-dispatcher.js handleAgentRegisterRoute) branches on
      // result.code per D-03's typed-error contract.
      var cap = self.getCap();
      var active = self._agents.size;
      if (active >= cap) {
        // D-04: emit one rate-limited LOG-04 diagnostic per rejection.
        // Wrapped in try/catch (Pitfall 5) so a missing globalThis.rateLimitedWarn
        // never poisons the cap-check path.
        try {
          if (typeof globalThis !== 'undefined' && typeof globalThis.rateLimitedWarn === 'function') {
            globalThis.rateLimitedWarn(
              FSB_AGENT_LOG_PREFIX,
              FSB_AGENT_CAP_REACHED_CATEGORY,
              'agent cap reached',
              { cap: cap, active: active }
            );
          }
        } catch (_e) { /* swallow */ }
        return { error: 'AGENT_CAP_REACHED', code: 'AGENT_CAP_REACHED', cap: cap, active: active };
      }
      var agentId = mintAgentId();
      var mintAttempts = 1;
      while ((self._agents.has(agentId)
          || hasDelegationReleaseReceiptForAgent(self, agentId))
        && mintAttempts < 8) {
        agentId = mintAgentId();
        mintAttempts += 1;
      }
      if (self._agents.has(agentId) || hasDelegationReleaseReceiptForAgent(self, agentId)) {
        throw new Error('Agent registry could not mint a fresh identity');
      }
      var record = {
        agentId: agentId,
        createdAt: Date.now(),
        tabIds: []
      };
      self._agents.set(agentId, record);
      self._tabsByAgent.set(agentId, new Set());
      await self._persist();
      return {
        agentId: agentId,
        agentIdShort: formatAgentIdForDisplay(agentId)
      };
    });
  };

  // An agent that was let go works nowhere any more, so the toolbar icon stops
  // moving for it (utils/action-icon.js endActivity).
  function restIcon(agentId) {
    try {
      var icon = typeof globalThis !== 'undefined' ? globalThis.fsbActionIcon : null;
      if (icon && typeof icon.endActivity === 'function') icon.endActivity(agentId);
    } catch (_error) { /* the icon is presentation-only */ }
  }

  /**
   * Release an agent. Removes the agent and ALL of its tab bindings.
   * Idempotent: returns false if agentId is unknown, no throw.
   *
   * @returns Promise<boolean>
   */
  AgentRegistry.prototype.releaseAgent = function(agentId, _reason) {
    var self = this;
    return withRegistryLock(async function() {
      self._assertWritable();
      if (typeof agentId !== 'string' || !self._agents.has(agentId)) {
        return false;
      }
      var delegationId = self._delegationByAgent.get(agentId);
      if (delegationId) {
        // Generic bridge/grace release cannot dissolve a controller-owned
        // delegated agent, active or held. Exact cleanup requires both ids.
        return false;
      }
      self._orphanAgentTabs(agentId);
      var ownedTabs = self._tabsByAgent.get(agentId);
      if (ownedTabs) {
        ownedTabs.forEach(function(tabId) {
          if (self._tabOwners.get(tabId) === agentId) {
            self._tabOwners.delete(tabId);
            // Phase 240: also wipe per-tab metadata so a recycled tabId does
            // not surface stale token bytes to a future bindTab.
            self._tabMetadata.delete(tabId);
          }
        });
      }
      self._tabsByAgent.delete(agentId);
      self._agents.delete(agentId);
      self._removeDelegationForAgent(agentId);
      restIcon(agentId);
      await self._persist();
      return true;
    });
  };

  /**
   * Bind one daemon-minted delegation id to one already extension-minted
   * agent id. Authorization belongs to DelegationController; callers must
   * reach this method only through bindRegisteredAgent.
   */
  AgentRegistry.prototype.bindDelegation = function(input) {
    var self = this;
    return withRegistryLock(async function() {
      self._assertWritable();
      if (!hasExactKeys(input, ['delegationId', 'agentId'])
        || !isDelegationId(input.delegationId)
        || typeof input.agentId !== 'string'
        || !self._agents.has(input.agentId)) {
        return { ok: false, code: 'delegation_binding_rejected' };
      }
      var mappedAgent = self._delegations.get(input.delegationId);
      var mappedDelegation = self._delegationByAgent.get(input.agentId);
      if ((mappedAgent && mappedAgent !== input.agentId)
        || (mappedDelegation && mappedDelegation !== input.delegationId)) {
        return { ok: false, code: 'delegation_binding_conflict' };
      }
      if (mappedAgent === input.agentId && mappedDelegation === input.delegationId) {
        return {
          ok: true,
          code: 'delegation_already_bound',
          delegationId: input.delegationId,
          agentId: input.agentId
        };
      }
      // A half-index can exist only after memory corruption. Refuse to
      // repair it implicitly because choosing either side would broaden
      // authority.
      if (mappedAgent || mappedDelegation) {
        return { ok: false, code: 'delegation_binding_conflict' };
      }
      if (self._delegationReleaseReceipts.has(input.delegationId)) {
        return { ok: false, code: 'delegation_binding_conflict' };
      }
      var shadow = self._cloneAuthorityState();
      shadow._delegations.set(input.delegationId, input.agentId);
      shadow._delegationByAgent.set(input.agentId, input.delegationId);
      try {
        await shadow._persist(true);
      } catch (_error) {
        try { await self._persist(); } catch (_ignored) { /* best-effort */ }
        return { ok: false, code: 'delegation_binding_persistence_failed' };
      }
      self._adoptAuthorityState(shadow);
      return {
        ok: true,
        code: 'delegation_bound',
        delegationId: input.delegationId,
        agentId: input.agentId
      };
    });
  };

  /** Exact read of the extension agent mapped to a server delegation. */
  AgentRegistry.prototype.getAgentForDelegation = function(delegationId) {
    if (!isDelegationId(delegationId)) return null;
    var agentId = this._delegations.get(delegationId);
    if (!agentId || !this._agents.has(agentId)) return null;
    if (this._delegationByAgent.get(agentId) !== delegationId) return null;
    return agentId;
  };

  /** Return one bounded, internally exact snapshot for wake reconciliation. */
  AgentRegistry.prototype.listDelegationMappings = function() {
    if (this._hydrationFailed === true) {
      throw new Error('Agent registry hydration failed; mappings are quarantined');
    }
    if (this._delegations.size > FSB_AGENT_RECORD_LIMIT
      || this._delegationByAgent.size !== this._delegations.size) {
      throw new Error('Agent registry delegation mapping is corrupt');
    }
    var self = this;
    var seenAgents = new Set();
    var rows = [];
    this._delegations.forEach(function(agentId, delegationId) {
      if (!isDelegationId(delegationId)
        || typeof agentId !== 'string'
        || agentId.length === 0
        || agentId.length > FSB_AGENT_ID_MAX_LENGTH
        || !self._agents.has(agentId)
        || self._delegationByAgent.get(agentId) !== delegationId
        || seenAgents.has(agentId)) {
        throw new Error('Agent registry delegation mapping is corrupt');
      }
      seenAgents.add(agentId);
      rows.push({ delegationId: delegationId, agentId: agentId });
    });
    return rows.sort(function(left, right) {
      return left.delegationId.localeCompare(right.delegationId);
    });
  };

  /** Read exact release proof for controller wake reconciliation. */
  AgentRegistry.prototype.getDelegationReleaseReceipt = function(input) {
    if (!hasExactKeys(input, ['delegationId', 'agentId'])
      || !isDelegationId(input.delegationId)
      || typeof input.agentId !== 'string') return null;
    var receipt = canonicalDelegationReleaseReceipt(
      this._delegationReleaseReceipts.get(input.delegationId),
      input.delegationId
    );
    if (!receipt
      || receipt.agentId !== input.agentId
      || this._agents.has(receipt.agentId)
      || this._delegations.has(receipt.delegationId)
      || this._delegationByAgent.has(receipt.agentId)) return null;
    var duplicateAgent = false;
    this._delegationReleaseReceipts.forEach(function(other, delegationId) {
      if (delegationId !== input.delegationId
        && other
        && other.agentId === receipt.agentId) duplicateAgent = true;
    });
    if (duplicateAgent) return null;
    return Object.assign({}, receipt);
  };

  /** Fail closed after a dependent authority rejects wake reconciliation. */
  AgentRegistry.prototype.quarantineAuthority = function() {
    this._quarantineHydrationFailure();
  };

  /**
   * Return the complete active ownership snapshot for the exact mapping.
   * Missing token metadata makes the whole lookup fail closed as an empty
   * set; callers must never seal a partial token mapping.
   */
  AgentRegistry.prototype.getDelegationOwnedTabs = function(input) {
    if (!hasExactKeys(input, ['delegationId', 'agentId'])
      || !isDelegationId(input.delegationId)
      || this.getAgentForDelegation(input.delegationId) !== input.agentId) {
      return [];
    }
    var owned = this._tabsByAgent.get(input.agentId);
    if (!owned) return [];
    var out = [];
    var self = this;
    var valid = true;
    owned.forEach(function(tabId) {
      var meta = self._tabMetadata.get(tabId);
      if (self._tabOwners.get(tabId) !== input.agentId
        || !meta
        || typeof meta.ownershipToken !== 'string'
        || meta.ownershipToken.length === 0
        || meta.ownershipToken.length > FSB_OWNERSHIP_TOKEN_MAX_LENGTH) {
        valid = false;
        return;
      }
      out.push({ tabId: tabId, ownershipToken: meta.ownershipToken });
    });
    this._tabOwners.forEach(function(ownerAgentId, tabId) {
      if (ownerAgentId === input.agentId && !owned.has(tabId)) valid = false;
    });
    var record = this._agents.get(input.agentId);
    var recordTabIds = record && canonicalRecordTabIds(record.tabIds);
    var ownedTabIds = Array.from(owned).sort(function(a, b) { return a - b; });
    if (!recordTabIds
      || recordTabIds.length !== ownedTabIds.length
      || recordTabIds.some(function(tabId, index) { return tabId !== ownedTabIds[index]; })) {
      valid = false;
    }
    if (!valid || out.length !== owned.size) return [];
    return out.sort(function(a, b) { return a.tabId - b.tabId; });
  };

  /** Exact, mutation-free read used only to reconcile a supervisor-held run. */
  AgentRegistry.prototype.getDelegationHoldLease = function(input) {
    if (!hasExactKeys(input, ['delegationId', 'agentId'])
      || !isDelegationId(input.delegationId)
      || this.getAgentForDelegation(input.delegationId) !== input.agentId) {
      return { ok: false, code: 'resume_ownership_lost' };
    }
    var lease = this._holdLeases.get(input.delegationId);
    if (!lease
      || lease.delegationId !== input.delegationId
      || lease.agentId !== input.agentId
      || !Number.isSafeInteger(lease.expiresAt)) {
      return { ok: false, code: 'resume_ownership_lost' };
    }
    if (lease.v !== FSB_HOLD_LEASE_VERSION) {
      return { ok: false, code: 'resume_ownership_lost', disposition: 'cancel_required' };
    }
    if (this._now() >= lease.expiresAt) {
      return { ok: false, code: 'hold_expired' };
    }
    var ownedTabs = canonicalOwnedTabs(lease.ownedTabs);
    var tabSecurity = canonicalHeldTabSecurity(lease.tabSecurity);
    var exact = !!ownedTabs
      && securityMatchesOwnedTabs(tabSecurity, ownedTabs)
      && ownedTabs.some(function(tab) { return tab.tabId === lease.activeTabId; });
    var self = this;
    if (exact) {
      exact = ownedTabs.every(function(tab) {
        return self._heldTabDelegations.get(tab.tabId) === input.delegationId
          && self._heldTabTokens.get(tab.tabId) === tab.ownershipToken
          && !self._tabOwners.has(tab.tabId)
          && !self._tabMetadata.has(tab.tabId);
      });
    }
    var exactTabIds = new Set((ownedTabs || []).map(function(tab) { return tab.tabId; }));
    this._heldTabDelegations.forEach(function(delegationId, tabId) {
      if (delegationId === input.delegationId && !exactTabIds.has(tabId)) exact = false;
    });
    var activeTabs = this._tabsByAgent.get(input.agentId);
    var record = this._agents.get(input.agentId);
    if (!activeTabs
      || activeTabs.size !== 0
      || !record
      || !Array.isArray(record.tabIds)
      || record.tabIds.length !== 0) {
      exact = false;
    }
    if (!exact) return { ok: false, code: 'resume_ownership_lost' };
    return {
      ok: true,
      code: 'hold_lease_present',
      activeTabId: lease.activeTabId,
      ownedTabs: ownedTabs.map(function(tab) {
        return { tabId: tab.tabId, ownershipToken: tab.ownershipToken };
      }),
      expiresAt: lease.expiresAt
    };
  };

  AgentRegistry.prototype._cloneAuthorityState = function() {
    var shadow = Object.create(AgentRegistry.prototype);
    shadow._agents = new Map();
    this._agents.forEach(function(record, agentId) {
      shadow._agents.set(agentId, cloneRecord(record));
    });
    shadow._tabOwners = new Map(this._tabOwners);
    shadow._tabsByAgent = new Map();
    this._tabsByAgent.forEach(function(tabIds, agentId) {
      shadow._tabsByAgent.set(agentId, new Set(tabIds));
    });
    shadow._tabMetadata = new Map();
    this._tabMetadata.forEach(function(meta, tabId) {
      shadow._tabMetadata.set(tabId, Object.assign({}, meta));
    });
    shadow._delegations = new Map(this._delegations);
    shadow._delegationByAgent = new Map(this._delegationByAgent);
    shadow._holdLeases = new Map();
    this._holdLeases.forEach(function(lease, delegationId) {
      shadow._holdLeases.set(delegationId, cloneRecord(lease));
    });
    shadow._heldTabDelegations = new Map(this._heldTabDelegations);
    shadow._heldTabTokens = new Map(this._heldTabTokens);
    shadow._delegationReleaseReceipts = new Map();
    this._delegationReleaseReceipts.forEach(function(receipt, delegationId) {
      shadow._delegationReleaseReceipts.set(delegationId, cloneRecord(receipt));
    });
    shadow._stagedReleases = new Map();
    this._stagedReleases.forEach(function(entry, connectionId) {
      shadow._stagedReleases.set(connectionId, {
        deadline: entry.deadline,
        timeoutId: entry.timeoutId,
        agentIds: Array.isArray(entry.agentIds) ? entry.agentIds.slice() : []
      });
    });
    shadow._agentOpenedTabs = new Map();
    this._agentOpenedTabs.forEach(function(marker, tabId) {
      shadow._agentOpenedTabs.set(tabId, { origin: marker.origin, orphanedAt: marker.orphanedAt });
    });
    shadow._hydrationFailed = this._hydrationFailed;
    return shadow;
  };

  AgentRegistry.prototype._adoptAuthorityState = function(shadow) {
    this._agents = shadow._agents;
    this._tabOwners = shadow._tabOwners;
    this._tabsByAgent = shadow._tabsByAgent;
    this._tabMetadata = shadow._tabMetadata;
    this._delegations = shadow._delegations;
    this._delegationByAgent = shadow._delegationByAgent;
    this._holdLeases = shadow._holdLeases;
    this._heldTabDelegations = shadow._heldTabDelegations;
    this._heldTabTokens = shadow._heldTabTokens;
    this._delegationReleaseReceipts = shadow._delegationReleaseReceipts;
    if (shadow._agentOpenedTabs instanceof Map) this._agentOpenedTabs = shadow._agentOpenedTabs;
    this._hydrationFailed = shadow._hydrationFailed === true;
    if (typeof globalThis !== 'undefined' && globalThis.FsbDebuggerSessions) {
      globalThis.FsbDebuggerSessions.releaseUnowned().catch(() => {});
    }
    // Safari: a tab no agent owns lets the user's own dialogs through again.
    if (typeof globalThis !== 'undefined' && typeof globalThis.fsbReleaseUnownedDialogGuards === 'function') {
      globalThis.fsbReleaseUnownedDialogGuards().catch(function() {});
    }
  };

  function canonicalOwnedTabs(value) {
    if (!Array.isArray(value)
      || value.length === 0
      || value.length > FSB_AGENT_TAB_LIMIT) return null;
    var seen = new Set();
    var out = [];
    for (var index = 0; index < value.length; index += 1) {
      var tab = value[index];
      if (!hasExactKeys(tab, ['tabId', 'ownershipToken'])
        || !isPositiveInteger(tab.tabId)
        || typeof tab.ownershipToken !== 'string'
        || tab.ownershipToken.length === 0
        || tab.ownershipToken.length > FSB_OWNERSHIP_TOKEN_MAX_LENGTH
        || seen.has(tab.tabId)) {
        return null;
      }
      seen.add(tab.tabId);
      out.push({ tabId: tab.tabId, ownershipToken: tab.ownershipToken });
    }
    return out.sort(function(a, b) { return a.tabId - b.tabId; });
  }

  /**
   * Validate the complete security snapshot carried by a v2 hold lease.
   * These fields are deliberately closed and lossless: resume must restore
   * the exact metadata that the dispatch gate trusted before the hold.
   */
  function canonicalHeldTabSecurity(value) {
    if (!Array.isArray(value)
      || value.length === 0
      || value.length > FSB_AGENT_TAB_LIMIT) return null;
    var seen = new Set();
    var out = [];
    for (var index = 0; index < value.length; index += 1) {
      var row = value[index];
      if (!hasExactKeys(row, [
        'tabId', 'ownershipToken', 'incognito', 'windowId', 'boundAt', 'forced',
        'lastAgentNavigationAt'
      ])
        || !isPositiveInteger(row.tabId)
        || typeof row.ownershipToken !== 'string'
        || row.ownershipToken.length === 0
        || row.ownershipToken.length > FSB_OWNERSHIP_TOKEN_MAX_LENGTH
        || typeof row.incognito !== 'boolean'
        || (row.windowId !== null && !Number.isSafeInteger(row.windowId))
        || !Number.isSafeInteger(row.boundAt)
        || row.boundAt < 0
        || typeof row.forced !== 'boolean'
        || (row.lastAgentNavigationAt !== null
          && (!Number.isSafeInteger(row.lastAgentNavigationAt) || row.lastAgentNavigationAt < 0))
        || seen.has(row.tabId)) {
        return null;
      }
      seen.add(row.tabId);
      out.push({
        tabId: row.tabId,
        ownershipToken: row.ownershipToken,
        incognito: row.incognito,
        windowId: row.windowId,
        boundAt: row.boundAt,
        forced: row.forced,
        lastAgentNavigationAt: row.lastAgentNavigationAt
      });
    }
    return out.sort(function(left, right) { return left.tabId - right.tabId; });
  }

  function securityMatchesOwnedTabs(securityRows, ownedTabs) {
    if (!securityRows || !ownedTabs || securityRows.length !== ownedTabs.length) return false;
    for (var index = 0; index < securityRows.length; index += 1) {
      if (securityRows[index].tabId !== ownedTabs[index].tabId
        || securityRows[index].ownershipToken !== ownedTabs[index].ownershipToken) {
        return false;
      }
    }
    return true;
  }

  function sameOwnedTabs(left, right) {
    if (!left || !right || left.length !== right.length) return false;
    for (var index = 0; index < left.length; index += 1) {
      if (left[index].tabId !== right[index].tabId
        || left[index].ownershipToken !== right[index].ownershipToken) {
        return false;
      }
    }
    return true;
  }

  /**
   * Convert the complete active ownership set into one durable, unclaimable
   * five-minute hold lease. The controller has already proved active-tab UI
   * eligibility and confirmed daemon hold; this method performs no browser
   * active-tab query.
   */
  AgentRegistry.prototype.sealHoldLease = function(input) {
    var self = this;
    return withRegistryLock(async function() {
      self._assertWritable();
      if (!hasExactKeys(input, ['delegationId', 'agentId', 'activeTabId', 'ownedTabs', 'expiresAt'])
        || !isDelegationId(input.delegationId)
        || typeof input.agentId !== 'string'
        || !isPositiveInteger(input.activeTabId)) {
        return { ok: false, code: 'hold_lease_invalid' };
      }
      if (self.getAgentForDelegation(input.delegationId) !== input.agentId
        || self._holdLeases.has(input.delegationId)) {
        return { ok: false, code: 'hold_lease_mapping_changed' };
      }
      var supplied = canonicalOwnedTabs(input.ownedTabs);
      if (!supplied || !supplied.some(function(tab) { return tab.tabId === input.activeTabId; })) {
        return { ok: false, code: 'hold_lease_invalid' };
      }
      var registryNow = self._now();
      if (!Number.isSafeInteger(registryNow)
        || !Number.isSafeInteger(input.expiresAt)
        || input.expiresAt < registryNow
        || input.expiresAt > registryNow + FSB_HOLD_LEASE_MS) {
        return { ok: false, code: 'hold_lease_invalid' };
      }
      // The controller computes the deadline immediately before this locked
      // call. Deriving issuedAt from that deadline preserves an exact five-
      // minute lease without assuming two Date.now() calls share a millisecond.
      var fixedExpiresAt = input.expiresAt;
      var issuedAt = fixedExpiresAt - FSB_HOLD_LEASE_MS;
      var current = canonicalOwnedTabs(self.getDelegationOwnedTabs({
        delegationId: input.delegationId,
        agentId: input.agentId
      }));
      if (!sameOwnedTabs(supplied, current)) {
        return { ok: false, code: 'hold_lease_mapping_changed' };
      }
      var tabSecurity = canonicalHeldTabSecurity(supplied.map(function(tab) {
        var meta = self._tabMetadata.get(tab.tabId);
        return meta ? {
          tabId: tab.tabId,
          ownershipToken: meta.ownershipToken,
          incognito: meta.incognito,
          windowId: meta.windowId,
          boundAt: meta.boundAt,
          forced: meta.forced,
          lastAgentNavigationAt: Number.isSafeInteger(meta.lastAgentNavigationAt)
            ? meta.lastAgentNavigationAt
            : null
        } : null;
      }));
      if (!securityMatchesOwnedTabs(tabSecurity, supplied)) {
        return { ok: false, code: 'hold_lease_mapping_changed' };
      }
      for (var index = 0; index < supplied.length; index += 1) {
        if (self._heldTabDelegations.has(supplied[index].tabId)) {
          return { ok: false, code: 'hold_lease_mapping_changed' };
        }
      }

      var shadow = self._cloneAuthorityState();
      var lease = {
        v: FSB_HOLD_LEASE_VERSION,
        delegationId: input.delegationId,
        agentId: input.agentId,
        activeTabId: input.activeTabId,
        ownedTabs: supplied.map(function(tab) {
          return { tabId: tab.tabId, ownershipToken: tab.ownershipToken };
        }),
        tabSecurity: tabSecurity,
        issuedAt: issuedAt,
        expiresAt: fixedExpiresAt
      };
      supplied.forEach(function(tab) {
        shadow._tabOwners.delete(tab.tabId);
        shadow._tabMetadata.delete(tab.tabId);
        shadow._heldTabDelegations.set(tab.tabId, input.delegationId);
        shadow._heldTabTokens.set(tab.tabId, tab.ownershipToken);
      });
      shadow._tabsByAgent.set(input.agentId, new Set());
      var record = shadow._agents.get(input.agentId);
      if (!record) return { ok: false, code: 'hold_lease_mapping_changed' };
      record.tabIds = [];
      delete record.selectedTabId;
      shadow._holdLeases.set(input.delegationId, lease);

      try {
        await shadow._persist(true);
      } catch (_error) {
        // If a storage implementation applied then rejected, best-effort
        // rewrite of the still-authoritative pre-seal state narrows the
        // ambiguous failure. In-memory ownership was never changed.
        try { await self._persist(); } catch (_ignored) { /* best-effort */ }
        return { ok: false, code: 'hold_lease_persistence_failed' };
      }
      self._adoptAuthorityState(shadow);
      return {
        ok: true,
        code: 'hold_lease_sealed',
        expiresAt: fixedExpiresAt
      };
    });
  };

  function canonicalLiveTabIds(value) {
    if (!Array.isArray(value)
      || value.length === 0
      || value.length > FSB_AGENT_TAB_LIMIT) return null;
    var seen = new Set();
    var out = [];
    for (var index = 0; index < value.length; index += 1) {
      if (!isPositiveInteger(value[index]) || seen.has(value[index])) return null;
      seen.add(value[index]);
      out.push(value[index]);
    }
    return out.sort(function(a, b) { return a - b; });
  }

  function canonicalRecordTabIds(value) {
    if (!Array.isArray(value)) return null;
    if (value.length === 0) return [];
    return canonicalLiveTabIds(value);
  }

  /** Restore every exact held tab/token pair, or restore none. */
  AgentRegistry.prototype.restoreHoldLease = function(input) {
    var self = this;
    return withRegistryLock(async function() {
      self._assertWritable();
      if (!hasExactKeys(input, ['delegationId', 'agentId', 'liveTabIds'])
        || !isDelegationId(input.delegationId)
        || typeof input.agentId !== 'string') {
        return { ok: false, code: 'resume_ownership_lost' };
      }
      var lease = self._holdLeases.get(input.delegationId);
      if (!lease
        || self.getAgentForDelegation(input.delegationId) !== input.agentId
        || lease.agentId !== input.agentId
        || lease.delegationId !== input.delegationId
        || lease.v !== FSB_HOLD_LEASE_VERSION) {
        return { ok: false, code: 'resume_ownership_lost' };
      }
      if (self._now() >= lease.expiresAt) {
        return { ok: false, code: 'hold_expired', disposition: 'cancel_required' };
      }
      var liveTabIds = canonicalLiveTabIds(input.liveTabIds);
      var ownedTabs = canonicalOwnedTabs(lease.ownedTabs);
      var tabSecurity = canonicalHeldTabSecurity(lease.tabSecurity);
      if (!securityMatchesOwnedTabs(tabSecurity, ownedTabs)) {
        return { ok: false, code: 'resume_ownership_lost' };
      }
      var heldTabIds = ownedTabs.map(function(tab) { return tab.tabId; })
        .sort(function(a, b) { return a - b; });
      if (!liveTabIds
        || liveTabIds.length !== heldTabIds.length
        || liveTabIds.some(function(tabId, index) { return tabId !== heldTabIds[index]; })) {
        return { ok: false, code: 'resume_ownership_lost' };
      }
      var exact = ownedTabs.every(function(tab) {
        return self._heldTabDelegations.get(tab.tabId) === input.delegationId
          && self._heldTabTokens.get(tab.tabId) === tab.ownershipToken
          && !self._tabOwners.has(tab.tabId)
          && !self._tabMetadata.has(tab.tabId);
      });
      var leaseTabIds = new Set(ownedTabs.map(function(tab) { return tab.tabId; }));
      self._heldTabDelegations.forEach(function(delegationId, tabId) {
        if (delegationId === input.delegationId && !leaseTabIds.has(tabId)) exact = false;
      });
      self._holdLeases.forEach(function(candidate, delegationId) {
        if (candidate && candidate.agentId === input.agentId && delegationId !== input.delegationId) {
          exact = false;
        }
      });
      if (!exact) return { ok: false, code: 'resume_ownership_lost' };

      var shadow = self._cloneAuthorityState();
      var activeTabs = shadow._tabsByAgent.get(input.agentId) || new Set();
      var record = shadow._agents.get(input.agentId);
      if (!record) return { ok: false, code: 'resume_ownership_lost' };
      var securityByTab = new Map(tabSecurity.map(function(row) { return [row.tabId, row]; }));
      ownedTabs.forEach(function(tab) {
        var security = securityByTab.get(tab.tabId);
        activeTabs.add(tab.tabId);
        shadow._tabOwners.set(tab.tabId, input.agentId);
        var restoredMetadata = {
          ownershipToken: security.ownershipToken,
          incognito: security.incognito,
          windowId: security.windowId,
          boundAt: security.boundAt,
          forced: security.forced
        };
        if (security.lastAgentNavigationAt !== null) {
          restoredMetadata.lastAgentNavigationAt = security.lastAgentNavigationAt;
        }
        shadow._tabMetadata.set(tab.tabId, restoredMetadata);
        shadow._heldTabDelegations.delete(tab.tabId);
        shadow._heldTabTokens.delete(tab.tabId);
      });
      shadow._tabsByAgent.set(input.agentId, activeTabs);
      record.tabIds = Array.from(activeTabs);
      record.selectedTabId = lease.activeTabId;
      shadow._holdLeases.delete(input.delegationId);
      try {
        await shadow._persist(true);
      } catch (_error) {
        try { await self._persist(); } catch (_ignored) { /* best-effort */ }
        return { ok: false, code: 'resume_ownership_lost' };
      }
      self._adoptAuthorityState(shadow);
      return { ok: true, code: 'hold_lease_restored' };
    });
  };

  function emitDelegationReleaseMismatch(input, reason) {
    try {
      if (typeof globalThis !== 'undefined' && typeof globalThis.rateLimitedWarn === 'function') {
        globalThis.rateLimitedWarn(
          FSB_AGENT_LOG_PREFIX,
          'delegation-release-mismatch',
          'delegation release rejected',
          {
            delegationId: input && typeof input.delegationId === 'string' ? input.delegationId : null,
            agentIdShort: input ? formatAgentIdForDisplay(input.agentId) : '',
            reason: reason
          }
        );
      }
    } catch (_error) { /* diagnostics never broaden release authority */ }
  }

  function canonicalDelegationReleaseReceipt(value, delegationId) {
    if (!hasExactKeys(value, [
      'v', 'delegationId', 'agentId', 'releasedTabCount', 'releasedAt', 'acknowledged'
    ])
      || value.v !== FSB_DELEGATION_RELEASE_RECEIPT_VERSION
      || value.delegationId !== delegationId
      || !isDelegationId(value.delegationId)
      || typeof value.agentId !== 'string'
      || value.agentId.length === 0
      || value.agentId.length > FSB_AGENT_ID_MAX_LENGTH
      || !Number.isSafeInteger(value.releasedTabCount)
      || value.releasedTabCount < 0
      || value.releasedTabCount > FSB_DELEGATION_RELEASED_TAB_COUNT_MAX
      || !Number.isSafeInteger(value.releasedAt)
      || value.releasedAt < 0
      || typeof value.acknowledged !== 'boolean') {
      return null;
    }
    return {
      v: FSB_DELEGATION_RELEASE_RECEIPT_VERSION,
      delegationId: value.delegationId,
      agentId: value.agentId,
      releasedTabCount: value.releasedTabCount,
      releasedAt: value.releasedAt,
      acknowledged: value.acknowledged
    };
  }

  function pruneDelegationReleaseReceipts(receipts, targetSize) {
    targetSize = Number.isSafeInteger(targetSize)
      ? targetSize
      : FSB_DELEGATION_RELEASE_RECEIPT_LIMIT;
    if (receipts.size <= targetSize) return;
    var ordered = Array.from(receipts.entries()).filter(function(entry) {
      return entry[1].acknowledged === true;
    }).sort(function(left, right) {
      var timeDifference = left[1].releasedAt - right[1].releasedAt;
      return timeDifference || left[0].localeCompare(right[0]);
    });
    while (receipts.size > targetSize && ordered.length > 0) {
      receipts.delete(ordered.shift()[0]);
    }
  }

  function hasDelegationReleaseReceiptForAgent(registry, agentId) {
    var found = false;
    registry._delegationReleaseReceipts.forEach(function(receipt) {
      if (receipt && receipt.agentId === agentId) found = true;
    });
    return found;
  }

  /**
   * Release only one exact delegation/agent mapping. Active and held tabs
   * are validated first, then removed as one distinct union under the lock.
   */
  AgentRegistry.prototype.releaseDelegation = function(input) {
    var self = this;
    return withRegistryLock(async function() {
      self._assertWritable();
      if (!hasExactKeys(input, ['delegationId', 'agentId'])
        || !isDelegationId(input.delegationId)
        || typeof input.agentId !== 'string') {
        emitDelegationReleaseMismatch(input, 'mapping_mismatch');
        return { ok: false, code: 'delegation_mapping_mismatch', releasedTabCount: 0 };
      }
      var priorReceipt = self._delegationReleaseReceipts.get(input.delegationId);
      if (priorReceipt) {
        if (priorReceipt.agentId !== input.agentId || self._agents.has(input.agentId)) {
          emitDelegationReleaseMismatch(input, 'receipt_agent_mismatch');
          return { ok: false, code: 'delegation_mapping_mismatch', releasedTabCount: 0 };
        }
        return {
          ok: true,
          code: 'delegation_already_released',
          releasedTabCount: priorReceipt.releasedTabCount
        };
      }
      if (self.getAgentForDelegation(input.delegationId) !== input.agentId) {
        emitDelegationReleaseMismatch(input, 'mapping_mismatch');
        return { ok: false, code: 'delegation_mapping_mismatch', releasedTabCount: 0 };
      }
      pruneDelegationReleaseReceipts(
        self._delegationReleaseReceipts,
        FSB_DELEGATION_RELEASE_RECEIPT_LIMIT - 1
      );
      if (self._delegationReleaseReceipts.size >= FSB_DELEGATION_RELEASE_RECEIPT_LIMIT) {
        return {
          ok: false,
          code: 'delegation_release_persistence_failed',
          releasedTabCount: 0
        };
      }
      var activeTabs = self._tabsByAgent.get(input.agentId) || new Set();
      var activeExact = true;
      activeTabs.forEach(function(tabId) {
        var meta = self._tabMetadata.get(tabId);
        if (self._tabOwners.get(tabId) !== input.agentId
          || !meta
          || typeof meta.ownershipToken !== 'string'
          || meta.ownershipToken.length === 0) {
          activeExact = false;
        }
      });
      self._tabOwners.forEach(function(ownerAgentId, tabId) {
        if (ownerAgentId === input.agentId && !activeTabs.has(tabId)) activeExact = false;
      });
      var record = self._agents.get(input.agentId);
      var recordTabIds = record && canonicalRecordTabIds(record.tabIds);
      var activeTabIds = Array.from(activeTabs).sort(function(a, b) { return a - b; });
      if (!recordTabIds
        || recordTabIds.length !== activeTabIds.length
        || recordTabIds.some(function(tabId, index) { return tabId !== activeTabIds[index]; })) {
        activeExact = false;
      }
      var lease = self._holdLeases.get(input.delegationId) || null;
      var heldExact = !lease || (lease.agentId === input.agentId
        && lease.delegationId === input.delegationId
        && lease.ownedTabs.every(function(tab) {
          return self._heldTabDelegations.get(tab.tabId) === input.delegationId
            && self._heldTabTokens.get(tab.tabId) === tab.ownershipToken
            && !self._tabOwners.has(tab.tabId);
        }));
      var leaseTabIds = new Set(lease ? lease.ownedTabs.map(function(tab) { return tab.tabId; }) : []);
      self._heldTabDelegations.forEach(function(delegationId, tabId) {
        if (delegationId === input.delegationId && !leaseTabIds.has(tabId)) heldExact = false;
      });
      self._holdLeases.forEach(function(candidate, delegationId) {
        if (candidate && candidate.agentId === input.agentId && delegationId !== input.delegationId) {
          heldExact = false;
        }
      });
      if (!activeExact || !heldExact) {
        emitDelegationReleaseMismatch(input, 'ownership_mismatch');
        return { ok: false, code: 'delegation_mapping_mismatch', releasedTabCount: 0 };
      }

      var releasedTabIds = new Set(activeTabs);
      if (lease) {
        lease.ownedTabs.forEach(function(tab) { releasedTabIds.add(tab.tabId); });
      }
      var releasedAt = self._now();
      if (!Number.isSafeInteger(releasedAt) || releasedAt < 0) {
        return {
          ok: false,
          code: 'delegation_release_persistence_failed',
          releasedTabCount: 0
        };
      }
      var shadow = self._cloneAuthorityState();
      activeTabs.forEach(function(tabId) {
        shadow._tabOwners.delete(tabId);
        shadow._tabMetadata.delete(tabId);
      });
      if (lease) {
        lease.ownedTabs.forEach(function(tab) {
          shadow._heldTabDelegations.delete(tab.tabId);
          shadow._heldTabTokens.delete(tab.tabId);
        });
        shadow._holdLeases.delete(input.delegationId);
      }
      shadow._tabsByAgent.delete(input.agentId);
      shadow._agents.delete(input.agentId);
      shadow._delegations.delete(input.delegationId);
      shadow._delegationByAgent.delete(input.agentId);
      shadow._delegationReleaseReceipts.set(input.delegationId, {
        v: FSB_DELEGATION_RELEASE_RECEIPT_VERSION,
        delegationId: input.delegationId,
        agentId: input.agentId,
        releasedTabCount: releasedTabIds.size,
        releasedAt: releasedAt,
        acknowledged: false
      });
      pruneDelegationReleaseReceipts(shadow._delegationReleaseReceipts);
      try {
        await shadow._persist(true);
      } catch (_error) {
        try { await self._persist(); } catch (_ignored) { /* best-effort */ }
        return { ok: false, code: 'delegation_release_persistence_failed', releasedTabCount: 0 };
      }
      self._adoptAuthorityState(shadow);
      restIcon(input.agentId);
      return {
        ok: true,
        code: 'delegation_released',
        releasedTabCount: releasedTabIds.size
      };
    });
  };

  /** Mark an exact release proof stale only after the ledger is terminal. */
  AgentRegistry.prototype.acknowledgeDelegationRelease = function(input) {
    var self = this;
    return withRegistryLock(async function() {
      self._assertWritable();
      if (!hasExactKeys(input, ['delegationId', 'agentId'])
        || !isDelegationId(input.delegationId)
        || typeof input.agentId !== 'string') {
        return false;
      }
      var receipt = self._delegationReleaseReceipts.get(input.delegationId);
      if (!receipt || receipt.agentId !== input.agentId) return false;
      if (receipt.acknowledged === true) return true;
      var terminalDelegations = await readDurablyTerminalDelegations([input.delegationId]);
      if (!terminalDelegations.has(input.delegationId)) return false;
      var shadow = self._cloneAuthorityState();
      var shadowReceipt = shadow._delegationReleaseReceipts.get(input.delegationId);
      shadowReceipt.acknowledged = true;
      pruneDelegationReleaseReceipts(shadow._delegationReleaseReceipts);
      try {
        await shadow._persist(true);
      } catch (_error) {
        try { await self._persist(); } catch (_ignored) { /* best-effort */ }
        return false;
      }
      self._adoptAuthorityState(shadow);
      return true;
    });
  };

  AgentRegistry.prototype._removeDelegationForAgent = function(agentId) {
    var delegationId = this._delegationByAgent.get(agentId);
    if (!delegationId) return false;
    if (this._delegations.get(delegationId) !== agentId) return false;
    this._delegationByAgent.delete(agentId);
    this._delegations.delete(delegationId);
    return true;
  };

  /**
   * Phase 240 D-02 carve-out from Phase 238 D-12 (caller-id-ignored). FSB's
   * own surfaces use constant agentIds: 'legacy:headsup' for the bar on the
   * page and 'legacy:autopilot' for a run no surface claims, so
   * cleanup-on-reload writes the same row back. This is the ONLY API that
   * accepts a caller-supplied agentId; everything else mints fresh via
   * registerAgent.
   *
   * Idempotent: a second call for the same surface returns the existing
   * agentId without minting a duplicate record. Unknown surfaces return an
   * { error: 'unknown_legacy_surface' } object so the caller can surface a
   * typed rejection upstream.
   *
   * Note: ownershipToken is null at register time -- tokens are minted
   * per-bindTab. The first bindTab for the legacy agent yields the token.
   *
   * @returns Promise<{agentId, ownershipToken: null} | {error, surface}>
   */
  AgentRegistry.prototype.getOrRegisterLegacyAgent = function(surface) {
    var agentId = surface === 'headsup'
      ? 'legacy:headsup'
      : (surface === 'autopilot' ? 'legacy:autopilot' : null);
    if (!agentId) {
      return Promise.resolve({ error: 'unknown_legacy_surface', surface: surface });
    }
    var self = this;
    return withRegistryLock(async function() {
      self._assertWritable();
      if (hasDelegationReleaseReceiptForAgent(self, agentId)) {
        return { error: 'agent_release_receipt_conflict', surface: surface };
      }
      if (self._agents.has(agentId)) {
        return { agentId: agentId, ownershipToken: null };
      }
      if (self._agents.size >= FSB_AGENT_RECORD_LIMIT) {
        return { error: 'agent_cap_reached', surface: surface };
      }
      var record = {
        agentId: agentId,
        createdAt: Date.now(),
        tabIds: [],
        legacy: true
      };
      self._agents.set(agentId, record);
      self._tabsByAgent.set(agentId, new Set());
      await self._persist();
      return { agentId: agentId, ownershipToken: null };
    });
  };

  /**
   * Bind a tab to an agent. Tab gets a single owner; if the tab is already
   * owned, this call returns false (Phase 240 enforces displacement vs reject
   * semantics at the dispatch gate; Phase 237 was structural only). Returns
   * false on unknown agent or invalid tabId, no throw.
   *
   * Phase 240 D-04: bindTab now mints a fresh ownershipToken (UUID), reads
   * the tab's incognito flag and windowId via chrome.tabs.get (await-able
   * inside the registry mutex; NOT called from the dispatch gate), and
   * caches the metadata in self._tabMetadata. The return shape changes from
   * boolean true to { agentId, tabId, ownershipToken } on success; false on
   * failure is preserved (truthy-check callers continue to work).
   *
   * Phase 240 Open Q2 (per-agent windowId pin): the agent's record stamps
   * its first-bound tab's windowId. Subsequent binds in a different window
   * leave the pin unchanged (set-once invariant). The dispatch gate uses
   * getAgentWindowId to detect cross-window dispatch.
   *
   * Phase 241 D-01: optional 3rd argument `opts` carries flags for the
   * forced-pool routing path. `opts.forced === true` is stored on the per-tab
   * metadata so observability / audit can distinguish background-fired binds
   * (chrome.tabs.onCreated forced-pool) from explicit tool-triggered binds.
   * Plan 02 wires the call site; the registry simply records the flag.
   *
   * `opts.origin` ('opened' or 'spawned') marks a tab the agent created, so
   * the tab becomes an orphan when the agent leaves (_orphanAgentTabs).
   * Binding an orphan takes it over: the mark stays and the tab is no longer
   * an orphan. A tab bound to a delegated run or a legacy surface loses its
   * mark: it is the user's from then on. A tab that close_tab is closing
   * (claimOrphanForClose) cannot be bound.
   *
   * @returns Promise<{agentId, tabId, ownershipToken} | false>
   */
  AgentRegistry.prototype.bindTab = function(agentId, tabId, opts) {
    var self = this;
    var forced = !!(opts && opts.forced === true);
    var origin = (opts && FSB_AGENT_OPENED_TAB_ORIGINS.indexOf(opts.origin) !== -1)
      ? opts.origin
      : null;
    return withRegistryLock(async function() {
      self._assertWritable();
      if (typeof agentId !== 'string' || !self._agents.has(agentId)) {
        return false;
      }
      if (!isPositiveInteger(tabId)) {
        return false;
      }
      var existingTabs = self._tabsByAgent.get(agentId);
      if (!(existingTabs instanceof Set)) return false;
      if (!existingTabs.has(tabId) && existingTabs.size >= FSB_AGENT_TAB_LIMIT) return false;
      // A whole missing metadata block is the only supported legacy shape.
      // Refuse to create a partial modern block until those token-less legacy
      // bindings have been explicitly released.
      if (self._tabOwners.size > 0 && self._tabMetadata.size !== self._tabOwners.size) {
        return false;
      }
      if (self._heldTabDelegations.has(tabId)) {
        return false;
      }
      if (self._orphanCloseClaims.has(tabId)) {
        return false;
      }
      // If another agent already owns this tab, refuse silently. Phase 240
      // ships the dispatch-gate enforcement that decides displace-vs-reject.
      var currentOwner = self._tabOwners.get(tabId);
      if (currentOwner && currentOwner !== agentId) {
        return false;
      }

      // Phase 240 D-04: read incognito + windowId once at bind time. Wrapped
      // in try/catch (Pitfall 1): if chrome.tabs.get throws or chrome.tabs is
      // missing, we default both fields to safe values and proceed -- the
      // gate's incognito branch will not trip on the false-default, but the
      // dispatch gate continues to enforce ownershipToken match.
      var incognitoFlag = false;
      var winId = null;
      var c = _getChrome();
      if (c && c.tabs && typeof c.tabs.get === 'function') {
        try {
          var tabInfo = await c.tabs.get(tabId);
          incognitoFlag = !!(tabInfo && tabInfo.incognito === true);
          if (tabInfo && Number.isSafeInteger(tabInfo.windowId)) {
            winId = tabInfo.windowId;
          }
        } catch (_e) {
          // Tab may have closed between caller's intent and our get; bind
          // still proceeds with safe defaults. Subsequent dispatch through
          // Plan 02's gate handles staleness via isOwnedBy=false.
        }
      }

      // Phase 240 D-04: mint a fresh per-bindTab ownershipToken.
      var token = mintOwnershipToken();

      self._tabOwners.set(tabId, agentId);
      var ownedTabs = self._tabsByAgent.get(agentId);
      if (!ownedTabs) {
        ownedTabs = new Set();
        self._tabsByAgent.set(agentId, ownedTabs);
      }
      ownedTabs.add(tabId);
      var record = self._agents.get(agentId);
      if (record) {
        record.tabIds = Array.from(ownedTabs);
        record.selectedTabId = tabId;
        // Phase 240 Open Q2: per-agent window pinning. Set ONCE on first
        // bindTab; never overwritten. Dispatch gate consumes via
        // getAgentWindowId for cross-window detection.
        if (!Number.isSafeInteger(record.windowId) && Number.isSafeInteger(winId)) {
          record.windowId = winId;
        }
      }
      // Phase 240 D-04: cache per-tab metadata for the gate's sync read path.
      // Phase 241 D-01: stamp `forced` so observability can distinguish
      // chrome.tabs.onCreated openerTabId-routed binds from explicit ones.
      self._tabMetadata.set(tabId, {
        ownershipToken: token,
        incognito: incognitoFlag,
        windowId: winId,
        boundAt: Date.now(),
        forced: forced
      });
      var userRun = !!(record && record.legacy === true) || self._delegationByAgent.has(agentId);
      var marker = self._agentOpenedTabs.get(tabId);
      if (userRun || incognitoFlag) {
        self._agentOpenedTabs.delete(tabId);
      } else if (origin) {
        self._agentOpenedTabs.set(tabId, { origin: origin, orphanedAt: null });
        self._capAgentOpenedTabs();
      } else if (marker) {
        marker.orphanedAt = null;
      }

      await self._persist();
      if (!incognitoFlag && typeof globalThis !== 'undefined' && globalThis.FsbDebuggerSessions) {
        try { await globalThis.FsbDebuggerSessions.retain(tabId); }
        catch (_e) { /* Browsing remains available when DevTools owns the tab. */ }
      }
      return {
        agentId: agentId,
        tabId: tabId,
        ownershipToken: token
      };
    });
  };

  /**
   * Release a tab binding. IDEMPOTENT: a no-op for never-owned or already-
   * released tabs (Pitfall 6). Returns true if a binding was removed,
   * false otherwise. Never throws.
   *
   * Phase 237 does NOT release the agent when its last tab is released --
   * that lifecycle decision belongs to Phase 241 (reconnect grace).
   *
   * @returns Promise<boolean>
   */
  AgentRegistry.prototype.releaseTab = function(tabId) {
    var self = this;
    return withRegistryLock(async function() {
      self._assertWritable();
      // A released or closed tab is no longer an agent's tab, orphan or not.
      var hadMarker = self._agentOpenedTabs.delete(tabId);
      if (self._heldTabDelegations.has(tabId) || !self._tabOwners.has(tabId)) {
        // No-op path: do NOT persist. Idempotency guarantee. Forgetting an
        // orphan's mark is the one change written back.
        if (hadMarker) await self._persist();
        return false;
      }
      var agentId = self._tabOwners.get(tabId);
      self._tabOwners.delete(tabId);
      // Phase 240 Pitfall 2: wipe per-tab metadata at release. A subsequent
      // bindTab on the same tabId mints a fresh ownershipToken; queued
      // requests carrying the OLD token fail isOwnedBy as the desired TOCTOU
      // defense.
      self._tabMetadata.delete(tabId);
      var ownedTabs = self._tabsByAgent.get(agentId);
      if (ownedTabs) {
        ownedTabs.delete(tabId);
        var record = self._agents.get(agentId);
        if (record) {
          record.tabIds = Array.from(ownedTabs);
          if (record.selectedTabId === tabId) {
            var nextSelected = ownedTabs.values().next();
            if (nextSelected && nextSelected.done === false && Number.isSafeInteger(nextSelected.value)) {
              record.selectedTabId = nextSelected.value;
            } else {
              delete record.selectedTabId;
            }
          }
        }
        // Phase 241 D-10 / POOL-04: when the pool drains to zero, release the
        // agent record itself. Inlined (cannot call releaseAgent from inside
        // the mutex -- would re-enter the promise chain and deadlock per
        // RESEARCH Pattern 4 anti-pattern).
        if (ownedTabs.size === 0) {
          var mappedDelegation = self._delegationByAgent.get(agentId);
          if (mappedDelegation && self._delegations.get(mappedDelegation) === agentId) {
            // Preserve controller correlation after ownership loss. Exact
            // releaseDelegation will remove the empty agent record/mapping.
            var mappedRecord = self._agents.get(agentId);
            if (mappedRecord) {
              mappedRecord.tabIds = [];
              delete mappedRecord.selectedTabId;
            }
          } else {
            self._tabsByAgent.delete(agentId);
            self._agents.delete(agentId);
          }
        }
      }
      await self._persist();
      return true;
    });
  };

  /**
   * Synchronous read: is this tab owned by this agent?
   * Read-only path; no mutex needed.
   *
   * Phase 240 D-04: optional 3rd argument ownershipToken. When provided, the
   * stored token at _tabMetadata.get(tabId).ownershipToken MUST also match.
   * When omitted (undefined), the back-compat Phase 237 contract holds: the
   * (tabId, agentId) pair alone determines ownership. The dispatch gate
   * ALWAYS passes a token; legacy callers that have not been audited yet
   * keep working via the back-compat path.
   */
  AgentRegistry.prototype.isOwnedBy = function(tabId, agentId, ownershipToken) {
    if (this._tabOwners.get(tabId) !== agentId) return false;
    if (ownershipToken === undefined) return true;
    var meta = this._tabMetadata.get(tabId);
    if (!meta) return false;
    return meta.ownershipToken === ownershipToken;
  };

  /**
   * Synchronous read: who owns this tab? Returns the full agentId or null.
   */
  AgentRegistry.prototype.getOwner = function(tabId) {
    var owner = this._tabOwners.get(tabId);
    return owner || null;
  };

  /**
   * Phase 241 D-01: Synchronous reverse lookup -- given a tabId, return its
   * owning agentId or null. Used by background.js chrome.tabs.onCreated for
   * forced-pool routing (Plan 02). Wraps the existing _tabOwners reverse map;
   * no mutex needed (read-only path).
   */
  AgentRegistry.prototype.findAgentByTabId = function(tabId) {
    if (typeof tabId !== 'number' || !Number.isFinite(tabId)) return null;
    return this._tabOwners.get(tabId) || null;
  };

  /**
   * Phase 241 D-08-prep: stamp a per-bridge-connect connectionId onto an
   * existing agent record. Carrier for Plan 02's bridge wiring -- the bridge
   * mints a UUID at onopen and threads it into agent:register; the dispatcher
   * forwards that to here. stageReleaseByConnectionId then iterates _agents
   * and snapshots agentIds whose record.connectionId matches.
   *
   * Sync write -- no mutex needed (single-property mutation on an already-
   * existing record). Persist is fire-and-forget so the call site stays sync;
   * the persistence is for SW-eviction recovery only (the dispatch path does
   * NOT depend on connectionId being on disk to function).
   *
   * Returns true on success, false if agentId is unknown or args are not strings.
   */
  AgentRegistry.prototype.stampConnectionId = function(agentId, connectionId) {
    if (this._hydrationFailed === true) return false;
    if (typeof agentId !== 'string'
      || typeof connectionId !== 'string'
      || connectionId.length === 0
      || connectionId.length > FSB_CONNECTION_ID_MAX_LENGTH) return false;
    var record = this._agents.get(agentId);
    if (!record) return false;
    var stagedTarget = this._stagedReleases.get(connectionId);
    if (stagedTarget
      && (!Array.isArray(stagedTarget.agentIds)
        || stagedTarget.agentIds.indexOf(agentId) === -1)) return false;
    var conflictsWithStagedRelease = false;
    this._stagedReleases.forEach(function(entry, stagedConnectionId) {
      if (stagedConnectionId !== connectionId
        && entry
        && Array.isArray(entry.agentIds)
        && entry.agentIds.indexOf(agentId) !== -1) {
        conflictsWithStagedRelease = true;
      }
    });
    if (conflictsWithStagedRelease) return false;
    record.connectionId = connectionId;
    // Best-effort persist; never throw. The mutator is sync from the caller's
    // perspective so the bridge does not need to await it.
    try {
      var p = this._persist();
      if (p && typeof p.catch === 'function') {
        p.catch(function() { /* best-effort */ });
      }
    } catch (_e) { /* swallow */ }
    return true;
  };

  /**
   * Stamp sanitized MCP initialize identity onto an existing live record.
   * clientInfo is descriptive evidence only; ownership and authorization
   * continue to depend exclusively on the minted agent id and tab token.
   */
  AgentRegistry.prototype.stampClientInfo = function(agentId, clientInfo) {
    if (this._hydrationFailed === true) return false;
    if (typeof agentId !== 'string' || !isPlainObject(clientInfo)) return false;
    var next = {};
    if (typeof clientInfo.name === 'string' && clientInfo.name.length <= 256) {
      next.name = clientInfo.name;
    } else if (clientInfo.name !== undefined) {
      return false;
    }
    if (typeof clientInfo.version === 'string' && clientInfo.version.length <= 256) {
      next.version = clientInfo.version;
    } else if (clientInfo.version !== undefined) {
      return false;
    }
    if (Object.keys(next).length === 0) return false;
    var record = this._agents.get(agentId);
    if (!record) return false;
    record.clientInfo = next;
    try {
      var p = this._persist();
      if (p && typeof p.catch === 'function') {
        p.catch(function() { /* best-effort */ });
      }
    } catch (_e) { /* swallow */ }
    return true;
  };

  /**
   * Move every MCP agent still stamped with an older bridge connection onto
   * the current one. stampConnectionId runs only when an agent registers, so
   * without this a reconnect leaves stale stamps and the next disconnect
   * stages no release at all. Agents in a pending staged release keep their
   * stamp (that release decides them), as do delegated runs. Nothing is
   * re-stamped once the current connection has itself been staged.
   *
   * @returns Promise<number> how many agents were re-stamped
   */
  AgentRegistry.prototype.restampStaleConnections = function(connectionId) {
    var self = this;
    return withRegistryLock(async function() {
      self._assertWritable();
      if (typeof connectionId !== 'string'
        || connectionId.length === 0
        || connectionId.length > FSB_CONNECTION_ID_MAX_LENGTH
        || self._stagedReleases.has(connectionId)) return 0;
      var staged = new Set();
      self._stagedReleases.forEach(function(entry) {
        if (entry && Array.isArray(entry.agentIds)) {
          entry.agentIds.forEach(function(agentId) { staged.add(agentId); });
        }
      });
      var restamped = 0;
      self._agents.forEach(function(record, agentId) {
        if (!record
          || typeof record.connectionId !== 'string'
          || record.connectionId === connectionId
          || staged.has(agentId)
          || self._delegationByAgent.has(agentId)) return;
        record.connectionId = connectionId;
        restamped += 1;
      });
      if (restamped > 0) await self._persist();
      return restamped;
    });
  };

  /**
   * Synchronous read: is this tab an orphan, a tab an agent opened and then
   * left? Any registered agent may close or take over an orphan.
   */
  AgentRegistry.prototype.isOrphanTab = function(tabId) {
    if (this._hydrationFailed === true) return false;
    var marker = this._agentOpenedTabs.get(tabId);
    return !!(marker
      && Number.isSafeInteger(marker.orphanedAt)
      && !this._tabOwners.has(tabId)
      && !this._heldTabDelegations.has(tabId));
  };

  /**
   * Synchronous read: every orphan tab, ordered by tab id.
   *
   * @returns {Array<{tabId:number, origin:string, orphanedAt:number}>}
   */
  AgentRegistry.prototype.listOrphanTabs = function() {
    var self = this;
    var out = [];
    this._agentOpenedTabs.forEach(function(marker, tabId) {
      if (self.isOrphanTab(tabId)) {
        out.push({ tabId: tabId, origin: marker.origin, orphanedAt: marker.orphanedAt });
      }
    });
    return out.sort(function(a, b) { return a.tabId - b.tabId; });
  };

  /**
   * The user brought an unowned agent tab forward or navigated it: from now
   * on it is the user's, and agents may no longer close it. A tab an agent
   * holds keeps its mark.
   *
   * @returns Promise<boolean> true when a mark was dropped
   */
  AgentRegistry.prototype.forgetOrphanTab = function(tabId) {
    var self = this;
    return withRegistryLock(async function() {
      if (self._hydrationFailed === true) return false;
      if (!self._agentOpenedTabs.has(tabId) || self._tabOwners.has(tabId)) return false;
      self._agentOpenedTabs.delete(tabId);
      await self._persist();
      return true;
    });
  };

  /**
   * Reserve an orphan for close_tab. While reserved, bindTab refuses the tab,
   * so no agent takes it over mid-close. Fails when the tab is not an orphan
   * or another close holds it.
   *
   * @returns Promise<boolean>
   */
  AgentRegistry.prototype.claimOrphanForClose = function(tabId, agentId) {
    var self = this;
    return withRegistryLock(async function() {
      if (self._hydrationFailed === true) return false;
      if (typeof agentId !== 'string' || !self._agents.has(agentId)) return false;
      if (self._orphanCloseClaims.has(tabId) || !self.isOrphanTab(tabId)) return false;
      self._orphanCloseClaims.set(tabId, agentId);
      return true;
    });
  };

  /** Drop a close reservation taken by claimOrphanForClose. */
  AgentRegistry.prototype.releaseOrphanCloseClaim = function(tabId, agentId) {
    if (this._orphanCloseClaims.get(tabId) !== agentId) return false;
    this._orphanCloseClaims.delete(tabId);
    return true;
  };

  /**
   * Phase 241 D-08: Stage a deferred release for ALL agents currently stamped
   * with the given connectionId. Uses setTimeout (the Chrome alarms API
   * minimum is 30s, below the 10s default grace window). Persists the deadline +
   * agentIds snapshot to chrome.storage.session under the registry envelope's
   * stagedReleases sibling block, so SW eviction during the grace window does
   * not strand agents -- hydrate-time recovery (Pitfall 1) re-fires or
   * reschedules based on the persisted deadline.
   *
   * The agentIds snapshot is captured AT STAGE TIME (Q2 resolution): a fresh
   * agent claimed under a different connection_id between stage and expiry is
   * NOT swept up by an older grace timer.
   *
   * Returns true if at least one matching agent was found and a timer
   * scheduled; false on unknown / empty match.
   *
   * @param {string} connectionId
   * @param {number} [graceMs] -- defaults to RECONNECT_GRACE_MS (10s)
   * @returns Promise<boolean>
   */
  AgentRegistry.prototype.stageReleaseByConnectionId = function(connectionId, graceMs) {
    var self = this;
    return withRegistryLock(async function() {
      self._assertWritable();
      if (typeof connectionId !== 'string'
        || !connectionId
        || connectionId.length > FSB_CONNECTION_ID_MAX_LENGTH) return false;
      var ms = (typeof graceMs === 'number' && Number.isFinite(graceMs) && graceMs > 0)
        ? graceMs
        : RECONNECT_GRACE_MS;
      if (!Number.isSafeInteger(ms) || ms > FSB_STAGED_RELEASE_MAX_FUTURE_MS) return false;
      var agentIds = [];
      self._agents.forEach(function(record, agentId) {
        if (record && record.connectionId === connectionId) agentIds.push(agentId);
      });
      if (agentIds.length === 0) return false;
      // Phase 241 WR-01: Clear any prior timer for this connectionId so we
      // don't leak it. Without this, a duplicated onclose / replay path that
      // re-stages without an intervening cancelStagedRelease would orphan
      // the previous timeoutId; that orphan eventually fires and releases
      // the replacement entry's snapshot prematurely.
      var prior = self._stagedReleases.get(connectionId);
      if (prior && prior.timeoutId) {
        try { clearTimeout(prior.timeoutId); } catch (_e) { /* swallow */ }
      }
      var deadline = Date.now() + ms;
      var timeoutId = setTimeout(function() {
        self._fireStagedRelease(connectionId).catch(function() { /* best-effort */ });
      }, ms);
      // setTimeout returns a Timer object in Node (with unref) and a number in
      // browsers. unref keeps long-grace test harnesses from hanging the
      // process when the test cancels but Node still sees a pending timer.
      if (timeoutId && typeof timeoutId.unref === 'function') {
        try { timeoutId.unref(); } catch (_e) { /* swallow */ }
      }
      self._stagedReleases.set(connectionId, {
        deadline: deadline,
        timeoutId: timeoutId,
        agentIds: agentIds.slice()
      });
      await self._persist();
      return true;
    });
  };

  /**
   * Phase 241 D-08: Cancel a staged release. Called from the bridge's onopen
   * when the same connectionId reconnects within the grace window. Clears
   * the in-memory timer and persisted entry. Idempotent: returns false if no
   * staged entry exists for this connectionId.
   *
   * @param {string} connectionId
   * @returns Promise<boolean>
   */
  AgentRegistry.prototype.cancelStagedRelease = function(connectionId) {
    var self = this;
    return withRegistryLock(async function() {
      self._assertWritable();
      if (typeof connectionId !== 'string') return false;
      var staged = self._stagedReleases.get(connectionId);
      if (!staged) return false;
      if (staged.timeoutId) {
        try { clearTimeout(staged.timeoutId); } catch (_e) { /* swallow */ }
      }
      self._stagedReleases.delete(connectionId);
      await self._persist();
      return true;
    });
  };

  /**
   * Phase 241 D-09: Fire a staged release. Called by setTimeout at expiry AND
   * by hydrate-time recovery when a persisted deadline has already passed.
   *
   * CRITICAL: Inlines the releaseAgent steps (clears _tabOwners, _tabMetadata,
   * _tabsByAgent, _agents). Does NOT call releaseAgent -- that would re-enter
   * withRegistryLock and deadlock the promise chain (RESEARCH Pattern 4 anti-
   * pattern).
   *
   * Pitfall 3: snapshot agentIds may include records that are no longer
   * present (e.g., explicitly released between stage and expiry, or never
   * rehydrated after SW eviction); skip those silently. Also defensive
   * against an agent whose connectionId was re-stamped under a fresh bridge
   * connection -- only releases agents whose CURRENT connectionId still
   * matches.
   *
   * Emits one rate-limited LOG-04 'agent-grace-expired' per released agent.
   *
   * @param {string} connectionId
   * @returns Promise<boolean>
   */
  AgentRegistry.prototype._fireStagedRelease = function(connectionId) {
    var self = this;
    return withRegistryLock(async function() {
      self._assertWritable();
      var staged = self._stagedReleases.get(connectionId);
      if (!staged) return false;
      var agentIds = Array.isArray(staged.agentIds) ? staged.agentIds : [];
      var releasedAny = false;
      agentIds.forEach(function(agentId) {
        var record = self._agents.get(agentId);
        // Pitfall 3: skip agents already gone, or agents whose connectionId
        // has been re-stamped (a fresh bridge took over before the timer
        // fired). The current-connection-id filter is the safety net.
        if (!record) return;
        if (record.connectionId !== connectionId) return;
        var mappedDelegation = self._delegationByAgent.get(agentId);
        if (mappedDelegation) return;
        self._orphanAgentTabs(agentId);
        var ownedTabs = self._tabsByAgent.get(agentId);
        var poolSize = ownedTabs ? ownedTabs.size : 0;
        if (ownedTabs) {
          ownedTabs.forEach(function(tabId) {
            if (self._tabOwners.get(tabId) === agentId) {
              self._tabOwners.delete(tabId);
              self._tabMetadata.delete(tabId);
            }
          });
        }
        self._tabsByAgent.delete(agentId);
        self._agents.delete(agentId);
        self._removeDelegationForAgent(agentId);
        restIcon(agentId);
        releasedAny = true;
        try {
          if (typeof globalThis !== 'undefined'
              && globalThis.FsbTriggerLifecycle
              && typeof globalThis.FsbTriggerLifecycle.handleTriggerOwnerReleased === 'function') {
            var cleanup = globalThis.FsbTriggerLifecycle.handleTriggerOwnerReleased(agentId);
            if (cleanup && typeof cleanup.catch === 'function') {
              cleanup.catch(function() { /* best-effort */ });
            }
          }
        } catch (_cleanupError) { /* best-effort */ }
        // D-09: one LOG-04 event per released agent in the connection.
        try {
          if (typeof globalThis !== 'undefined' && typeof globalThis.rateLimitedWarn === 'function') {
            globalThis.rateLimitedWarn(
              FSB_AGENT_LOG_PREFIX,
              FSB_AGENT_GRACE_EXPIRED_CATEGORY,
              'agent grace expired',
              { agentId: agentId, connectionId: connectionId, poolSize: poolSize }
            );
          }
        } catch (_e) { /* swallow */ }
      });
      self._stagedReleases.delete(connectionId);
      await self._persist();
      return releasedAny;
    });
  };

  /**
   * Phase 241 D-05: Synchronous read of the cached cap value (the in-memory
   * mirror of chrome.storage.local fsbAgentCap). Defense-in-depth: also
   * applies _clampCap on the read path so a poisoned cache (e.g., from a
   * malformed onChanged event) cannot leak an out-of-range cap to callers.
   */
  AgentRegistry.prototype.getCap = function() {
    return _clampCap(this._cachedCap);
  };

  /**
   * Phase 241 D-05 / D-06: Set the cap, clamping to [MIN, MAX]. Writes to
   * chrome.storage.local under fsbAgentCap (best-effort; storage failures do
   * not throw because the in-memory cache is still updated). When the new cap
   * is below the current active count, emits ONE LOG-04 event with category
   * 'agent-cap-lowered-grandfathered' carrying { previousCap, newCap,
   * activeAtChange } per Q3 resolution.
   *
   * Returns the clamped cap value applied.
   */
  AgentRegistry.prototype.setCap = function(value) {
    var clamped = _clampCap(value);
    var previousCap = _clampCap(this._cachedCap);
    var activeAtChange = this._agents.size;
    this._cachedCap = clamped;
    var c = _getChrome();
    if (c && c.storage && c.storage.local && typeof c.storage.local.set === 'function') {
      try {
        var payload = {};
        payload[FSB_AGENT_CAP_STORAGE_KEY] = clamped;
        var ret = c.storage.local.set(payload);
        if (ret && typeof ret.catch === 'function') {
          ret.catch(function() { /* best-effort */ });
        }
      } catch (_e) { /* best-effort */ }
    }
    // Q3: diagnostic-only emission when M > newCap. No eviction.
    if (clamped < activeAtChange) {
      try {
        if (typeof globalThis !== 'undefined' && typeof globalThis.rateLimitedWarn === 'function') {
          globalThis.rateLimitedWarn(
            FSB_AGENT_LOG_PREFIX,
            FSB_AGENT_CAP_LOWERED_CATEGORY,
            'agent cap lowered while agents active (grandfathered)',
            { previousCap: previousCap, newCap: clamped, activeAtChange: activeAtChange }
          );
        }
      } catch (_e) { /* swallow */ }
    }
    return clamped;
  };

  /**
   * Phase 241: Synchronous test convenience. True iff the registry can accept
   * one more agent under the current cap (active < cap). Read-only; not used
   * by registerAgent (which performs the same check inside the mutex).
   */
  AgentRegistry.prototype.canAcceptNewAgent = function() {
    return this._agents.size < this.getCap();
  };

  /**
   * Return the exact number of live registry records. This is the authoritative
   * active-agent count; callers must not maintain a second lifecycle counter.
   */
  AgentRegistry.prototype.getActiveAgentCount = function() {
    return this._agents.size;
  };

  /**
   * Reconcile the legacy chrome.storage.local telemetry mirror from registry
   * state. Every lifecycle mutation reaches `_persist()`, including last-tab
   * drain, explicit release, reconnect-grace expiry, and hydrate-time reaping.
   */
  AgentRegistry.prototype._reconcileActiveAgentCount = async function() {
    var c = _getChrome();
    if (!c || !c.storage || !c.storage.local || typeof c.storage.local.set !== 'function') return;
    try {
      var payload = {};
      payload[FSB_ACTIVE_AGENT_COUNT_STORAGE_KEY] = this.getActiveAgentCount();
      await c.storage.local.set(payload);
    } catch (_e) { /* best-effort telemetry mirror */ }
  };

  /**
   * Phase 241 D-05: Best-effort hydrate of the cached cap from
   * chrome.storage.local. Called from hydrate() before serving requests so
   * the SW wakes with the operator-configured cap (not the static default).
   * If fsbAgentCap is missing, seeds the cap from the RAM-based recommendation
   * helper and persists it. Errors are swallowed; the fallback 8 stands when
   * storage or memory detection is unavailable.
   */
  AgentRegistry.prototype._loadCapFromStorage = async function() {
    var c = _getChrome();
    if (!c || !c.storage || !c.storage.local || typeof c.storage.local.get !== 'function') {
      this._cachedCap = await _resolveRecommendedCap();
      return;
    }
    try {
      var stored = await c.storage.local.get([FSB_AGENT_CAP_STORAGE_KEY]);
      var hasStoredCap = !!(stored && Object.prototype.hasOwnProperty.call(stored, FSB_AGENT_CAP_STORAGE_KEY));
      var raw = stored && stored[FSB_AGENT_CAP_STORAGE_KEY];
      if (typeof raw === 'number' && Number.isFinite(raw)) {
        this._cachedCap = _clampCap(raw);
        return;
      }
      if (hasStoredCap) {
        return;
      }
      this._cachedCap = await _resolveRecommendedCap();
      if (typeof c.storage.local.set === 'function') {
        var payload = {};
        payload[FSB_AGENT_CAP_STORAGE_KEY] = this._cachedCap;
        await c.storage.local.set(payload);
      }
    } catch (_e) {
      try {
        this._cachedCap = await _resolveRecommendedCap();
      } catch (_inner) { /* keep fallback default */ }
    }
  };

  /**
   * Phase 241 D-05: Install a chrome.storage.onChanged listener so the SW's
   * in-memory cap cache is refreshed whenever any other extension context
   * (the Control Panel) writes a new value. Read-only listener
   * (does NOT write back) so no cross-context loop is possible (Pitfall 4).
   * Best-effort; never throws if chrome.storage.onChanged is absent.
   *
   * Phase 243 WR-02 hardening: guarded by a module-scope flag so at most ONE
   * listener is attached per SW classloader lifetime. SW restarts construct
   * a fresh AgentRegistry; without the guard each wake would attach a new
   * listener on top of (potentially) any references Chrome retained, and
   * tests that build multiple registries in a single Node process would
   * register N listeners that all close over different `self` captures.
   * The latest registry's `self` is mirrored onto the closure so storage
   * events drive the live instance's cache.
   */
  AgentRegistry.prototype._subscribeToCapChanges = function() {
    var self = this;
    // Always update the latest-instance reference so storage events route to
    // the live registry even if a fresh registry replaces a prior one.
    _capListenerLiveSelf = self;
    if (_capListenerAttached) return;
    var c = _getChrome();
    if (!c || !c.storage || !c.storage.onChanged ||
        typeof c.storage.onChanged.addListener !== 'function') {
      return;
    }
    try {
      c.storage.onChanged.addListener(function(changes, area) {
        if (area !== 'local') return;
        if (!changes || !changes[FSB_AGENT_CAP_STORAGE_KEY]) return;
        var next = changes[FSB_AGENT_CAP_STORAGE_KEY].newValue;
        if (typeof next !== 'number' || !Number.isFinite(next)) return;
        var live = _capListenerLiveSelf;
        if (live) live._cachedCap = _clampCap(next);
      });
      _capListenerAttached = true;
    } catch (_e) { /* swallow */ }
  };

  /**
   * Phase 240 D-04: Synchronous read of per-tab metadata. The dispatch gate
   * (Plan 02) consumes this for the same-microtask discipline -- no
   * chrome.tabs.get round-trip at dispatch time. Returns a SHALLOW CLONE so
   * the caller cannot mutate live registry state. Returns null if the tab
   * is not bound (or its metadata was wiped at releaseTab).
   *
   * Phase 243 D-03 (BG-04): also surfaces lastAgentNavigationAt so the
   * webNavigation.onCommitted listener can suppress agent-driven nav
   * (Phase 242 back transitionType auto_bookmark false-positive) within
   * 500ms of the stamp.
   *
   * @returns {{ownershipToken, incognito, windowId, boundAt, forced, lastAgentNavigationAt} | null}
   */
  AgentRegistry.prototype.getTabMetadata = function(tabId) {
    var meta = this._tabMetadata.get(tabId);
    if (!meta) return null;
    return {
      ownershipToken: meta.ownershipToken,
      incognito: meta.incognito,
      windowId: meta.windowId,
      boundAt: meta.boundAt,
      // Phase 241 D-01: forced flag surfaces to observability callers so
      // chrome.tabs.onCreated openerTabId-routed binds are auditable.
      forced: meta.forced === true,
      // Phase 243 D-03 (BG-04): per-tab agent-initiated nav timestamp used by
      // the webNavigation.onCommitted listener to suppress emissions within
      // a 500ms window after a programmatic chrome.tabs.update / goBack.
      lastAgentNavigationAt: typeof meta.lastAgentNavigationAt === 'number'
        ? meta.lastAgentNavigationAt
        : 0
    };
  };

  /**
   * Phase 243 D-03 (BG-04): Stamp Date.now() onto the per-tab metadata so
   * the webNavigation.onCommitted listener can suppress its
   * 'agent-tab-user-navigation' emission for navigations that the agent
   * itself initiated (the Phase 242 `back` route fires Chrome
   * transitionType `auto_bookmark`, indistinguishable from a user-clicked
   * bookmark; a tight suppression window past the stamp is treated as
   * agent-driven and suppressed).
   *
   * Single source of truth for the suppression window: the constant
   * AGENT_NAV_SUPPRESSION_MS is exported from
   * extension/utils/agent-nav-emission.js (currently 500ms). The boundary
   * is INCLUSIVE there (`now - stamp <= AGENT_NAV_SUPPRESSION_MS`
   * suppresses; strictly greater emits). Do NOT redeclare the value in
   * this file; consult agent-nav-emission.js for the authoritative number.
   *
   * Idempotent re-stamping: a second call simply moves the timestamp
   * forward.
   *
   * Phase 243 WR-04: bound-tab guard. If the tab has no metadata entry yet
   * (i.e. it has never been bound to an agent), the stamp is SILENTLY
   * SKIPPED rather than auto-creating a partial metadata bucket. An unbound
   * tab cannot be the target of an agent-driven navigation in normal flow,
   * and an auto-created bucket would surface partial metadata
   * (ownershipToken / incognito / windowId / boundAt all undefined) that
   * downstream consumers of getTabMetadata could mis-interpret. The
   * suppression contract is preserved: a tab without a metadata bucket
   * also has no `lastAgentNavigationAt`, so the BG-04 helper's elapsed
   * check (now - 0 > 500) cleanly emits as user-initiated.
   *
   * Sync write (no mutex). The persisted envelope is refreshed best-effort
   * via _persist() so SW eviction during the suppression window does not
   * lose the stamp; the registry mutex serializes the storage write
   * naturally because _persist is itself fire-and-forget here.
   *
   * Callers: any code path that invokes chrome.tabs.update({url}) or
   * chrome.tabs.goBack on an agent-owned tab MUST call this helper BEFORE
   * the chrome API call. Concrete sites:
   *   - extension/background.js handleStartAutomation smart-tab navigation
   *     (chrome.tabs.update({url})). Phase 243 plan 02 wires this.
   *   - extension/ws/mcp-tool-dispatcher.js handleNavigateRoute
   *     (chrome.tabs.update({url})). Owned by Phase 243 plan 01; verified
   *     during integration.
   *   - extension/ws/mcp-tool-dispatcher.js handleNavigationHistoryRoute
   *     (chrome.tabs.goBack / goForward / reload). Phase 243 plan 02 wires
   *     this.
   *   - extension/ws/mcp-tool-dispatcher.js handleBackRoute (Phase 242 back
   *     route, chrome.tabs.goBack). Phase 243 plan 02 wires this.
   *   - extension/ai/tool-executor.js navigate / go_back autopilot path.
   *     Phase 243 plan 02 wires this.
   * Note: switch_tab does NOT navigate (it only changes active state); no
   * stamp needed.
   */
  AgentRegistry.prototype.stampAgentNavigation = function(tabId) {
    if (this._hydrationFailed === true) return;
    var id = (typeof tabId === 'number') ? tabId : Number(tabId);
    if (!Number.isFinite(id)) return;
    // Phase 243 WR-04: bound-tab guard. Stamp only when a metadata bucket
    // already exists (created by bindTab); silently skip otherwise so we
    // never surface partial metadata.
    var meta = this._tabMetadata.get(id);
    if (!meta) return;
    meta.lastAgentNavigationAt = Date.now();
    // Best-effort persist; fire-and-forget so the caller stays sync.
    try {
      var p = this._persist();
      if (p && typeof p.catch === 'function') {
        p.catch(function() { /* best-effort */ });
      }
    } catch (_e) { /* swallow */ }
  };

  /**
   * Phase 240: synchronous existence check. Used by the dispatch gate to
   * validate that the requesting agentId is registered before consulting
   * tab ownership. Cheaper than listAgents().some(...) and avoids the
   * defensive-clone allocation.
   */
  AgentRegistry.prototype.hasAgent = function(agentId) {
    return typeof agentId === 'string' && this._agents.has(agentId);
  };

  /**
   * Phase 240 Open Q2: synchronous read of the agent's pinned windowId.
   * The pin is set ONCE on the agent's first bindTab and never overwritten.
   * The dispatch gate consumes this to detect cross-window dispatch under
   * D-05's TAB_OUT_OF_SCOPE { reason: 'cross_window' } branch. Returns null
   * if the agent has not yet bound any tab (or chrome.tabs.get failed at
   * the time of first bind so windowId is unknown).
   */
  AgentRegistry.prototype.getAgentWindowId = function(agentId) {
    var record = this._agents.get(agentId);
    if (!record) return null;
    return Number.isSafeInteger(record.windowId) ? record.windowId : null;
  };

  /**
   * Synchronous read: which tabs does this agent own? Returns an array
   * (never the live Set) or null if the agent is unknown.
   */
  AgentRegistry.prototype.getAgentTabs = function(agentId) {
    var ownedTabs = this._tabsByAgent.get(agentId);
    if (!ownedTabs) return null;
    return Array.from(ownedTabs);
  };

  /**
   * Synchronous read: which tab is selected for this agent's implicit
   * no-tab_id calls? Returns null when the agent is unknown, owns no tabs, or
   * the persisted selected tab no longer belongs to the agent.
   */
  AgentRegistry.prototype.getSelectedTabId = function(agentId) {
    var record = this._agents.get(agentId);
    if (!record || !Number.isSafeInteger(record.selectedTabId)) return null;
    var ownedTabs = this._tabsByAgent.get(agentId);
    if (!ownedTabs || !ownedTabs.has(record.selectedTabId)) return null;
    return record.selectedTabId;
  };

  /**
   * Synchronous read: list all agents. Returns shallow CLONES so callers
   * cannot mutate live records. Order is insertion order (Map semantics).
   */
  AgentRegistry.prototype.listAgents = function() {
    var out = [];
    this._agents.forEach(function(record) {
      var clone = cloneRecord(record);
      if (clone) out.push(clone);
    });
    return out;
  };

  /**
   * Hydrate the registry from chrome.storage.session and reconcile against
   * the live tab set. Idempotent (second call is a no-op). Gated by
   * withRegistryLock so concurrent registerAgent / bindTab / etc. calls
   * cannot interleave with the rebuild + reconcile pass.
   *
   * Steps (RESEARCH.md Pattern 4):
   *   1. Rebuild Maps from { v: 1, records: { ... } } envelope
   *   2. Query chrome.tabs.query({}) to build liveTabIds Set
   *   3. Drop records whose tabIds are not in the live set; if all of an
   *      agent's tabs are ghosts, drop the agent record too. Conservative
   *      posture if chrome.tabs.query throws: do NOT drop anything.
   *   4. Emit one rateLimitedWarn('AGT', 'agent-reaped-<reason>', ...) per
   *      drop with redactedContext { agentIdShort, tabId, reason }.
   *   5. If any records were reaped, write the reconciled snapshot back to
   *      storage so memory and disk stay in sync.
   */
  AgentRegistry.prototype.hydrate = function() {
    if (this._hydrated) return Promise.resolve();
    var self = this;
    return withRegistryLock(async function() {
      if (self._hydrated) return; // double-check after lock acquisition
      self._hydrationFailed = false;
      try {

      // Phase 241 D-05: load configurable cap from chrome.storage.local before
      // serving any registerAgent calls so the SW wakes with the operator-set
      // cap rather than the static default.
      await self._loadCapFromStorage();

      var payload = await readPersistedAgentRegistry();
      var records = payload ? canonicalPersistedAgentRecords(payload.records) : {};

      // Step 1: rebuild Maps from persisted records.
      Object.keys(records).forEach(function(agentId) {
        var record = records[agentId];
        var tabIds = record.tabIds.slice();
        var rebuilt = {
          agentId: record.agentId,
          createdAt: record.createdAt,
          tabIds: tabIds.slice()
        };
        // Phase 240 Open Q2: restore the agent's pinned windowId (set-once)
        // across SW eviction so cross-window detection survives wake-up.
        if (Number.isSafeInteger(record.windowId)) {
          rebuilt.windowId = record.windowId;
        }
        // Phase 240 D-02: preserve legacy flag for synthesized legacy:* rows.
        if (record.legacy === true) {
          rebuilt.legacy = true;
        }
        // Phase 241 D-08: restore stamped connectionId so hydrate-time
        // staged-release recovery can match agents on the persisted snapshot.
        if (typeof record.connectionId === 'string') {
          rebuilt.connectionId = record.connectionId;
        }
        if (isPlainObject(record.clientInfo)) {
          var restoredClientInfo = {};
          if (typeof record.clientInfo.name === 'string') restoredClientInfo.name = record.clientInfo.name;
          if (typeof record.clientInfo.version === 'string') restoredClientInfo.version = record.clientInfo.version;
          if (Object.keys(restoredClientInfo).length > 0) {
            rebuilt.clientInfo = restoredClientInfo;
          }
        }
        if (Number.isSafeInteger(record.selectedTabId) && tabIds.indexOf(record.selectedTabId) !== -1) {
          rebuilt.selectedTabId = record.selectedTabId;
        }
        self._agents.set(agentId, rebuilt);
        self._tabsByAgent.set(agentId, new Set(tabIds));
        tabIds.forEach(function(tabId) { self._tabOwners.set(tabId, agentId); });
      });

      // Phase 61: a present delegation map is authority, not a cleanup hint.
      // Any malformed, unknown, or conflicting row quarantines the complete
      // registry instead of being silently omitted and rewritten.
      var persistedDelegations = payload
        && Object.prototype.hasOwnProperty.call(payload, 'delegations')
        ? canonicalPersistedDelegations(payload.delegations, records)
        : {};
      Object.keys(persistedDelegations).forEach(function(delegationId) {
        var agentId = persistedDelegations[delegationId];
        self._delegations.set(delegationId, agentId);
        self._delegationByAgent.set(agentId, delegationId);
      });

      var releaseReceiptStateChanged = false;
      var persistedReleaseReceipts = (payload && isPlainObject(payload.delegationReleaseReceipts))
        ? payload.delegationReleaseReceipts : {};
      if (payload && payload.delegationReleaseReceipts !== undefined
        && !isPlainObject(payload.delegationReleaseReceipts)) {
        throw new Error('Agent registry release receipt envelope is corrupt');
      }
      var restoredReleaseReceipts = new Map();
      var restoredReceiptAgents = new Set();
      Object.keys(persistedReleaseReceipts).forEach(function(delegationId) {
        var receipt = canonicalDelegationReleaseReceipt(
          persistedReleaseReceipts[delegationId],
          delegationId
        );
        if (!receipt
          || self._delegations.has(delegationId)
          || self._delegationByAgent.has(receipt.agentId)
          || self._agents.has(receipt.agentId)
          || restoredReceiptAgents.has(receipt.agentId)) {
          throw new Error('Agent registry release receipt is corrupt');
        }
        restoredReceiptAgents.add(receipt.agentId);
        restoredReleaseReceipts.set(delegationId, receipt);
      });
      var durablyTerminalDelegations = await readDurablyTerminalDelegations(
        Array.from(restoredReleaseReceipts.keys())
      );
      restoredReleaseReceipts.forEach(function(receipt, delegationId) {
        var durablyAcknowledged = durablyTerminalDelegations.has(delegationId);
        if (receipt.acknowledged !== durablyAcknowledged) {
          receipt.acknowledged = durablyAcknowledged;
          releaseReceiptStateChanged = true;
        }
      });
      if (restoredReleaseReceipts.size > FSB_DELEGATION_RELEASE_RECEIPT_LIMIT) {
        pruneDelegationReleaseReceipts(restoredReleaseReceipts);
        releaseReceiptStateChanged = true;
      }
      if (restoredReleaseReceipts.size > FSB_DELEGATION_RELEASE_RECEIPT_LIMIT) {
        throw new Error('Agent registry release receipt capacity exceeded');
      }
      restoredReleaseReceipts.forEach(function(receipt, delegationId) {
        self._delegationReleaseReceipts.set(delegationId, receipt);
      });

      // Phase 240 D-04: rebuild _tabMetadata from the envelope's tabMetadata
      // block (sibling to records). Phase 240 Pitfall 6: stale Phase 237
      // envelopes have no tabMetadata; those tabs fail isOwnedBy on next
      // dispatch (token-aware path) and naturally rebind on the next
      // bindTab call. Token-less back-compat callers continue to pass.
      var persistedTabMetadata = payload
        && Object.prototype.hasOwnProperty.call(payload, 'tabMetadata')
        ? canonicalPersistedTabMetadata(payload.tabMetadata, self._tabOwners, records)
        : null;
      var tabMetadataStateChanged = false;
      if (persistedTabMetadata) {
      Object.keys(persistedTabMetadata).forEach(function(tabIdKey) {
        var meta = persistedTabMetadata[tabIdKey];
        var tabId = Number(tabIdKey);
        var restoredMetadata = {
          ownershipToken: meta.ownershipToken,
          incognito: meta.incognito,
          windowId: meta.windowId,
          boundAt: meta.boundAt,
          // Phase 241 D-01: restore forced audit flag from the persisted block.
          forced: meta.forced
        };
        if (meta.lastAgentNavigationAt !== null) {
          restoredMetadata.lastAgentNavigationAt = meta.lastAgentNavigationAt;
        }
        self._tabMetadata.set(tabId, restoredMetadata);
      });
        tabMetadataStateChanged = Object.keys(persistedTabMetadata).some(function(tabIdKey) {
          var original = payload.tabMetadata[tabIdKey];
          return !Object.prototype.hasOwnProperty.call(original, 'forced')
            || !Object.prototype.hasOwnProperty.call(original, 'lastAgentNavigationAt');
        });
      }

      // Phase 61: hydrate sealed leases without consulting active-tab UI
      // state. Expired leases remain sealed and cancellation-required; time
      // alone never makes a possibly-human-controlled tab claimable.
      var holdLeaseStateChanged = false;
      var persistedHoldLeases = (payload && isPlainObject(payload.holdLeases))
        ? payload.holdLeases : {};
      if (payload && payload.holdLeases !== undefined && !isPlainObject(payload.holdLeases)) {
        throw new Error('Agent registry hold lease envelope is corrupt');
      }
      Object.keys(persistedHoldLeases).forEach(function(delegationId) {
        var raw = persistedHoldLeases[delegationId];
        var mappedAgent = self.getAgentForDelegation(delegationId);
        if (!mappedAgent) {
          throw new Error('Agent registry mapped hold lease is corrupt');
        }
        if (!isPlainObject(raw)
          || raw.delegationId !== delegationId
          || raw.agentId !== mappedAgent) {
          throw new Error('Agent registry mapped hold lease is corrupt');
        }
        var tabs = canonicalOwnedTabs(raw.ownedTabs);
        var isCurrentLease = hasExactKeys(raw, [
          'v', 'delegationId', 'agentId', 'activeTabId', 'ownedTabs', 'tabSecurity', 'issuedAt', 'expiresAt'
        ]) && raw.v === FSB_HOLD_LEASE_VERSION;
        var isLegacyLease = hasExactKeys(raw, [
          'v', 'delegationId', 'agentId', 'activeTabId', 'ownedTabs', 'issuedAt', 'expiresAt'
        ]) && raw.v === FSB_HOLD_LEASE_LEGACY_VERSION;
        var tabSecurity = isCurrentLease ? canonicalHeldTabSecurity(raw.tabSecurity) : null;
        var identifiable = isDelegationId(delegationId)
          && isPositiveInteger(raw.activeTabId)
          && tabs
          && tabs.some(function(tab) { return tab.tabId === raw.activeTabId; })
          && Number.isSafeInteger(raw.issuedAt)
          && Number.isSafeInteger(raw.expiresAt)
          && raw.expiresAt === raw.issuedAt + FSB_HOLD_LEASE_MS;
        if (!identifiable) {
          throw new Error('Agent registry mapped hold lease is corrupt');
        }
        var resumable = isCurrentLease && securityMatchesOwnedTabs(tabSecurity, tabs);
        var cancellationOnly = raw.v === FSB_HOLD_LEASE_LEGACY_VERSION
          || (raw.v === FSB_HOLD_LEASE_VERSION && !resumable);
        if (!resumable && !cancellationOnly) {
          throw new Error('Agent registry mapped hold lease version is unsupported');
        }
        if (tabs.some(function(tab) {
          return self._tabOwners.has(tab.tabId) || self._heldTabDelegations.has(tab.tabId);
        })) {
          throw new Error('Agent registry mapped hold lease conflicts with tab authority');
        }
        var lease = {
          v: resumable ? FSB_HOLD_LEASE_VERSION : FSB_HOLD_LEASE_LEGACY_VERSION,
          delegationId: delegationId,
          agentId: raw.agentId,
          activeTabId: raw.activeTabId,
          ownedTabs: tabs,
          issuedAt: raw.issuedAt,
          expiresAt: raw.expiresAt
        };
        if (resumable) lease.tabSecurity = tabSecurity;
        if ((raw.v === FSB_HOLD_LEASE_VERSION && !resumable)
          || (raw.v === FSB_HOLD_LEASE_LEGACY_VERSION && !isLegacyLease)) {
          holdLeaseStateChanged = true;
        }
        self._holdLeases.set(delegationId, lease);
        tabs.forEach(function(tab) {
          self._heldTabDelegations.set(tab.tabId, delegationId);
          self._heldTabTokens.set(tab.tabId, tab.ownershipToken);
        });
      });

      // Orphan marks are a convenience, not authority: a bad row is dropped
      // and rewritten, never a reason to quarantine. A mark on a tab an agent
      // holds is not an orphan, and a delegated run's or held tab is the
      // user's.
      var agentOpenedTabsChanged = false;
      if (payload && Object.prototype.hasOwnProperty.call(payload, 'agentOpenedTabs')) {
        var restoredMarks = canonicalPersistedAgentOpenedTabs(payload.agentOpenedTabs);
        if (!isPlainObject(payload.agentOpenedTabs)
          || Object.keys(payload.agentOpenedTabs).length !== restoredMarks.size) {
          agentOpenedTabsChanged = true;
        }
        restoredMarks.forEach(function(marker, tabId) {
          var holder = self._tabOwners.get(tabId);
          var holderRecord = holder ? self._agents.get(holder) : null;
          if (self._heldTabDelegations.has(tabId)
            || (holder && (self._delegationByAgent.has(holder)
              || (holderRecord && holderRecord.legacy === true)))) {
            agentOpenedTabsChanged = true;
            return;
          }
          if (holder && marker.orphanedAt !== null) {
            marker.orphanedAt = null;
            agentOpenedTabsChanged = true;
          }
          self._agentOpenedTabs.set(tabId, marker);
        });
      }

      // Phase 241 Pitfall 1 -- recover staged releases before any early return
      // from the chrome.tabs unavailability paths below. Recovery does not
      // require chrome.tabs.query.
      var stagedReleaseResult = payload
        && Object.prototype.hasOwnProperty.call(payload, 'stagedReleases')
        ? canonicalPersistedStagedReleases(payload.stagedReleases, records, Date.now())
        : { staged: {}, changed: false };
      self._recoverStagedReleasesFromPayload(stagedReleaseResult.staged);

      // Step 2: query live tabs. If chrome.tabs.query is unavailable or throws,
      // be conservative: keep everything (do not reap).
      var c = _getChrome();
      if (!c || !c.tabs || typeof c.tabs.query !== 'function') {
        await self._reconcileActiveAgentCount();
        self._hydrated = true;
        return;
      }
      var liveTabs;
      try {
        liveTabs = await c.tabs.query({});
      } catch (_e) {
        await self._reconcileActiveAgentCount();
        self._hydrated = true;
        return;
      }
      var liveTabIds = new Set();
      (liveTabs || []).forEach(function(t) {
        if (t && typeof t.id === 'number') liveTabIds.add(t.id);
      });

      // Step 3: drop ghost records.
      var reapedThisWake = [];
      var tabOwnerSnapshot = Array.from(self._tabOwners.entries());
      tabOwnerSnapshot.forEach(function(entry) {
        var tabId = entry[0];
        var agentId = entry[1];
        if (!liveTabIds.has(tabId)) {
          reapedThisWake.push({ agentId: agentId, tabId: tabId, reason: 'tab_not_found' });
          self._tabOwners.delete(tabId);
          // Phase 240: ghost reap also wipes _tabMetadata so a future bindTab
          // on a recycled tabId mints fresh state and the dispatch gate sees
          // no stale token / window / incognito snapshot.
          self._tabMetadata.delete(tabId);
          var setRef = self._tabsByAgent.get(agentId);
          if (setRef) {
            setRef.delete(tabId);
            // If this was the agent's last tab, the entire record is a ghost.
            // Phase 241 owns the "agent legitimately has no tabs" lifecycle;
            // here on hydrate specifically, an agent with all-ghost tabs IS
            // itself a ghost.
            if (setRef.size === 0) {
              var mappedDelegation = self._delegationByAgent.get(agentId);
              if (mappedDelegation && self._delegations.get(mappedDelegation) === agentId) {
                var mappedRecord = self._agents.get(agentId);
                if (mappedRecord) {
                  mappedRecord.tabIds = [];
                  delete mappedRecord.selectedTabId;
                }
              } else {
                self._tabsByAgent.delete(agentId);
                self._agents.delete(agentId);
              }
            } else {
              var rec = self._agents.get(agentId);
              if (rec) {
                rec.tabIds = Array.from(setRef);
                if (rec.selectedTabId === tabId) {
                  delete rec.selectedTabId;
                }
              }
            }
          }
        }
      });

      // Marks of tabs that closed while the worker slept.
      self._agentOpenedTabs.forEach(function(_marker, tabId) {
        if (!liveTabIds.has(tabId)) {
          self._agentOpenedTabs.delete(tabId);
          agentOpenedTabsChanged = true;
        }
      });

      // Step 4: emit one diagnostic event per reaped record (rate-limited).
      reapedThisWake.forEach(function(reap) {
        emitAgentReapedEvent(reap.agentId, reap.tabId, reap.reason);
      });

      // Step 5: write reconciled snapshot back if anything changed.
      if (reapedThisWake.length > 0
        || agentOpenedTabsChanged
        || tabMetadataStateChanged
        || stagedReleaseResult.changed
        || holdLeaseStateChanged
        || releaseReceiptStateChanged) {
        await self._persist();
      } else {
        await self._reconcileActiveAgentCount();
      }

      self._hydrated = true;
      } catch (error) {
        self._quarantineHydrationFailure();
        throw error;
      }
    });
  };

  /**
   * Phase 241 Pitfall 1: hydrate-time recovery for staged releases.
   *
   * setTimeout dies on SW eviction; the Chrome alarms API cannot fill the
   * gap (30s floor vs 10s default grace). The persisted stagedReleases envelope is
   * the recovery mechanism: at hydrate time, scan the block and either fire
   * immediately (deadline passed during eviction) or schedule a fresh
   * setTimeout for the remaining time. The persisted timeoutId is
   * intentionally NOT carried across (Q2); a fresh DOM timer is always
   * allocated post-wake.
   *
   * Called from inside hydrate's withRegistryLock turn. Cannot call
   * _fireStagedRelease synchronously here -- it re-enters the same lock and
   * deadlocks the promise chain. The "deadline passed" branch defers the
   * fire to a 0ms setTimeout so it runs AFTER the hydrate lock releases.
   */
  AgentRegistry.prototype._recoverStagedReleasesFromPayload = function(persistedStaged) {
    var self = this;
    var nowMs = Date.now();
    Object.keys(persistedStaged).forEach(function(connId) {
      var entry = persistedStaged[connId];
      var snapshot = entry.agentIds.slice();
      if (entry.deadline <= nowMs) {
        // Re-stored on the in-memory map so the deferred fire can locate it
        // (the fire path reads deadline + agentIds via this map's entry).
        self._stagedReleases.set(connId, {
          deadline: entry.deadline,
          timeoutId: null,
          agentIds: snapshot
        });
        var t = setTimeout(function() {
          self._fireStagedRelease(connId).catch(function() { /* best-effort */ });
        }, 0);
        if (t && typeof t.unref === 'function') {
          try { t.unref(); } catch (_e) { /* swallow */ }
        }
      } else {
        var remaining = entry.deadline - nowMs;
        var timeoutId = setTimeout(function() {
          self._fireStagedRelease(connId).catch(function() { /* best-effort */ });
        }, remaining);
        if (timeoutId && typeof timeoutId.unref === 'function') {
          try { timeoutId.unref(); } catch (_e) { /* swallow */ }
        }
        self._stagedReleases.set(connId, {
          deadline: entry.deadline,
          timeoutId: timeoutId,
          agentIds: snapshot
        });
      }
    });
  };

  /**
   * Write-through helper. Serializes the live in-memory Maps into a plain
   * object keyed by agentId and writes the { v: 1, records } envelope to
   * chrome.storage.session under FSB_AGENT_REGISTRY_STORAGE_KEY. When the
   * registry is empty, writePersistedAgentRegistry removes the key entirely
   * (no stale envelope).
   *
   * Called from inside withRegistryLock by registerAgent / bindTab /
   * releaseTab / releaseAgent and from hydrate Step 5.
   */
  AgentRegistry.prototype._persist = async function(strict) {
    this._assertWritable();
    var records = Object.create(null);
    var self = this;
    this._agents.forEach(function(record, agentId) {
      var tabSet = self._tabsByAgent.get(agentId);
      if (!(tabSet instanceof Set)) {
        throw new Error('Agent registry tab index is corrupt');
      }
      tabSet.forEach(function(tabId) {
        if (self._tabOwners.get(tabId) !== agentId) {
          throw new Error('Agent registry tab authority is corrupt');
        }
      });
      var stored = {
        agentId: record.agentId,
        createdAt: record.createdAt,
        tabIds: tabSet ? Array.from(tabSet) : []
      };
      // Phase 240 Open Q2: per-agent windowId pin survives the round-trip
      // so the dispatch gate's cross-window check holds across SW eviction.
      if (Number.isSafeInteger(record.windowId)) {
        stored.windowId = record.windowId;
      }
      // Phase 240 D-02: legacy flag survives so listAgents callers can
      // distinguish synthesized legacy:* records from fresh-minted ones.
      if (record.legacy === true) {
        stored.legacy = true;
      }
      // Phase 241 D-08: connectionId stamped on the agent record (for grace
      // staging by connectionId on disconnect). Persisted so the hydrate-time
      // recovery path can match staged releases against rehydrated agents.
      if (typeof record.connectionId === 'string') {
        stored.connectionId = record.connectionId;
      }
      if (isPlainObject(record.clientInfo)) {
        var storedClientInfo = {};
        if (typeof record.clientInfo.name === 'string') storedClientInfo.name = record.clientInfo.name;
        if (typeof record.clientInfo.version === 'string') storedClientInfo.version = record.clientInfo.version;
        if (Object.keys(storedClientInfo).length > 0) {
          stored.clientInfo = storedClientInfo;
        }
      }
      if (Number.isSafeInteger(record.selectedTabId) && tabSet && tabSet.has(record.selectedTabId)) {
        stored.selectedTabId = record.selectedTabId;
      }
      records[agentId] = stored;
    });
    this._tabOwners.forEach(function(agentId, tabId) {
      var tabSet = self._tabsByAgent.get(agentId);
      if (!self._agents.has(agentId) || !(tabSet instanceof Set) || !tabSet.has(tabId)) {
        throw new Error('Agent registry tab authority is corrupt');
      }
    });
    records = canonicalPersistedAgentRecords(records);

    // Phase 240 D-04: per-tab metadata block. Top-level (sibling to records)
    // because metadata is keyed by tabId not agentId. Hydrate rebuilds
    // _tabMetadata from this block; missing block is treated as empty for
    // graceful fall-through on stale Phase 237 envelopes (Pitfall 6).
    var tabMetadata = Object.create(null);
    var hasTabMetadata = false;
    this._tabMetadata.forEach(function(meta, tabId) {
      tabMetadata[String(tabId)] = {
        ownershipToken: meta.ownershipToken,
        incognito: meta.incognito,
        windowId: meta.windowId,
        boundAt: meta.boundAt,
        // Phase 241 D-01: persist forced so the audit flag survives SW wake.
        forced: meta.forced === true,
        lastAgentNavigationAt: Number.isSafeInteger(meta.lastAgentNavigationAt)
          && meta.lastAgentNavigationAt >= 0
          ? meta.lastAgentNavigationAt
          : null
      };
      hasTabMetadata = true;
    });
    if (hasTabMetadata) {
      tabMetadata = canonicalPersistedTabMetadata(tabMetadata, this._tabOwners, records);
    }

    // Phase 241 Q2: stagedReleases block keyed by connectionId. timeoutId is
    // intentionally NOT persisted (DOM timer ids do not survive SW eviction).
    // The deadline + agentIds snapshot is enough for hydrate-time recovery
    // (Pattern 4: fire immediately if deadline passed, else schedule fresh
    // setTimeout for the remaining time).
    var stagedReleases = Object.create(null);
    var hasStagedReleases = false;
    this._stagedReleases.forEach(function(entry, connId) {
      stagedReleases[connId] = {
        deadline: entry.deadline,
        agentIds: Array.isArray(entry.agentIds) ? entry.agentIds.slice() : []
      };
      hasStagedReleases = true;
    });
    if (hasStagedReleases) {
      var canonicalStaged = canonicalPersistedStagedReleases(stagedReleases, records, Date.now());
      stagedReleases = canonicalStaged.staged;
      hasStagedReleases = Object.keys(stagedReleases).length > 0;
    }

    // Phase 61: additive v1 delegation correlation map. Older readers ignore
    // the sibling field; newer readers validate both one-to-one indexes on
    // hydrate before accepting any row.
    var delegations = Object.create(null);
    var hasDelegations = false;
    this._delegations.forEach(function(agentId, delegationId) {
      if (self._delegationByAgent.get(agentId) !== delegationId || !self._agents.has(agentId)) {
        throw new Error('Agent registry delegation mapping is corrupt');
      }
      delegations[delegationId] = agentId;
      hasDelegations = true;
    });
    this._delegationByAgent.forEach(function(delegationId, agentId) {
      if (self._delegations.get(delegationId) !== agentId) {
        throw new Error('Agent registry delegation mapping is corrupt');
      }
    });
    if (hasDelegations) {
      delegations = canonicalPersistedDelegations(delegations, records);
    }

    var delegationReleaseReceipts = Object.create(null);
    var hasDelegationReleaseReceipts = false;
    var releaseReceiptAgents = new Set();
    if (this._delegationReleaseReceipts.size > FSB_DELEGATION_RELEASE_RECEIPT_LIMIT) {
      throw new Error('Agent registry release receipt capacity exceeded');
    }
    this._delegationReleaseReceipts.forEach(function(raw, delegationId) {
      var receipt = canonicalDelegationReleaseReceipt(raw, delegationId);
      if (!receipt
        || self._delegations.has(delegationId)
        || self._delegationByAgent.has(receipt.agentId)
        || self._agents.has(receipt.agentId)
        || releaseReceiptAgents.has(receipt.agentId)) {
        throw new Error('Agent registry release receipt is corrupt');
      }
      releaseReceiptAgents.add(receipt.agentId);
      delegationReleaseReceipts[delegationId] = receipt;
      hasDelegationReleaseReceipts = true;
    });

    var holdLeases = Object.create(null);
    var hasHoldLeases = false;
    this._holdLeases.forEach(function(lease, delegationId) {
      if (!lease
        || self._delegations.get(delegationId) !== lease.agentId
        || self._delegationByAgent.get(lease.agentId) !== delegationId) {
        throw new Error('Agent registry hold lease mapping is corrupt');
      }
      var ownedTabs = canonicalOwnedTabs(lease.ownedTabs);
      if (!ownedTabs
        || lease.delegationId !== delegationId
        || !isPositiveInteger(lease.activeTabId)
        || !ownedTabs.some(function(tab) { return tab.tabId === lease.activeTabId; })
        || !Number.isSafeInteger(lease.issuedAt)
        || !Number.isSafeInteger(lease.expiresAt)
        || lease.expiresAt !== lease.issuedAt + FSB_HOLD_LEASE_MS) {
        throw new Error('Agent registry hold lease is corrupt');
      }
      var storedLease = {
        v: lease.v,
        delegationId: lease.delegationId,
        agentId: lease.agentId,
        activeTabId: lease.activeTabId,
        ownedTabs: ownedTabs.map(function(tab) {
          return { tabId: tab.tabId, ownershipToken: tab.ownershipToken };
        }),
        issuedAt: lease.issuedAt,
        expiresAt: lease.expiresAt
      };
      if (lease.v === FSB_HOLD_LEASE_VERSION) {
        var tabSecurity = canonicalHeldTabSecurity(lease.tabSecurity);
        if (!securityMatchesOwnedTabs(tabSecurity, ownedTabs)) {
          throw new Error('Agent registry hold lease security metadata is corrupt');
        }
        storedLease.tabSecurity = tabSecurity;
      } else if (lease.v !== FSB_HOLD_LEASE_LEGACY_VERSION) {
        throw new Error('Agent registry hold lease version is unsupported');
      }
      holdLeases[delegationId] = storedLease;
      hasHoldLeases = true;
    });

    // Orphan marks: written only while there are any, so an envelope with
    // none keeps its earlier shape.
    var agentOpenedTabs = Object.create(null);
    var hasAgentOpenedTabs = false;
    if (this._agentOpenedTabs instanceof Map) {
      this._agentOpenedTabs.forEach(function(marker, tabId) {
        if (!isPositiveInteger(tabId)
          || !marker
          || FSB_AGENT_OPENED_TAB_ORIGINS.indexOf(marker.origin) === -1) return;
        agentOpenedTabs[String(tabId)] = {
          origin: marker.origin,
          orphanedAt: Number.isSafeInteger(marker.orphanedAt) && marker.orphanedAt >= 0
            ? marker.orphanedAt
            : null
        };
        hasAgentOpenedTabs = true;
      });
    }

    var extras = null;
    if (hasTabMetadata
      || hasStagedReleases
      || hasDelegations
      || hasDelegationReleaseReceipts
      || hasHoldLeases
      || hasAgentOpenedTabs) {
      extras = {};
      if (hasTabMetadata) extras.tabMetadata = tabMetadata;
      if (hasStagedReleases) extras.stagedReleases = stagedReleases;
      if (hasDelegations) extras.delegations = delegations;
      if (hasDelegationReleaseReceipts) {
        extras.delegationReleaseReceipts = delegationReleaseReceipts;
      }
      if (hasHoldLeases) extras.holdLeases = holdLeases;
      if (hasAgentOpenedTabs) extras.agentOpenedTabs = agentOpenedTabs;
    }
    await writePersistedAgentRegistry(records, extras, strict === true);
    await this._reconcileActiveAgentCount();
    if (typeof globalThis !== 'undefined' && globalThis.FsbDebuggerSessions) {
      // Do not hold the registry mutex while waiting for an in-flight CDP operation.
      globalThis.FsbDebuggerSessions.releaseUnowned().catch(() => {});
    }
    // Safari: a tab no agent owns lets the user's own dialogs through again.
    if (typeof globalThis !== 'undefined' && typeof globalThis.fsbReleaseUnownedDialogGuards === 'function') {
      globalThis.fsbReleaseUnownedDialogGuards().catch(function() {});
    }
  };

  /**
   * Test-only hook. Clears all in-memory state. NOT called from production
   * code. Plan 03 integration adds a grep guard against accidental use.
   *
   * Note: the module-scope _registryChain self-heals via .catch(() => {}),
   * so resetting it here is unnecessary.
   */
  AgentRegistry.prototype._resetForTests = function() {
    this._agents.clear();
    this._tabOwners.clear();
    this._tabsByAgent.clear();
    // Phase 240: also clear the per-tab metadata cache.
    this._tabMetadata.clear();
    this._delegations.clear();
    this._delegationByAgent.clear();
    this._holdLeases.clear();
    this._heldTabDelegations.clear();
    this._heldTabTokens.clear();
    this._delegationReleaseReceipts.clear();
    // Phase 241: clear staged releases and any pending grace timers.
    if (this._stagedReleases) {
      this._stagedReleases.forEach(function(entry) {
        if (entry && entry.timeoutId) {
          try { clearTimeout(entry.timeoutId); } catch (_e) { /* swallow */ }
        }
      });
      this._stagedReleases.clear();
    }
    if (this._agentOpenedTabs) this._agentOpenedTabs.clear();
    if (this._orphanCloseClaims) this._orphanCloseClaims.clear();
    this._hydrated = false;
    this._hydrationFailed = false;
  };

  // ---- Export shape (mirrors mcp-visual-session.js:505-527) ---------------
  //
  // Both globalThis (for SW importScripts) AND module.exports (for Node test
  // harness). The module is loadable in either environment.

  var exportsObj = {
    AgentRegistry: AgentRegistry,
    formatAgentIdForDisplay: formatAgentIdForDisplay,
    withRegistryLock: withRegistryLock,
    FSB_AGENT_REGISTRY_STORAGE_KEY: FSB_AGENT_REGISTRY_STORAGE_KEY,
    FSB_AGENT_REGISTRY_PAYLOAD_VERSION: FSB_AGENT_REGISTRY_PAYLOAD_VERSION,
    FSB_AGENT_ID_PREFIX: FSB_AGENT_ID_PREFIX,
    FSB_AGENT_DISPLAY_HEX_LENGTH: FSB_AGENT_DISPLAY_HEX_LENGTH,
    FSB_AGENT_LOG_PREFIX: FSB_AGENT_LOG_PREFIX,
    FSB_HOLD_LEASE_MS: FSB_HOLD_LEASE_MS,
    FSB_AGENT_REAP_RATE_LIMIT_CATEGORY_BASE: FSB_AGENT_REAP_RATE_LIMIT_CATEGORY_BASE,
    FSB_ACTIVE_AGENT_COUNT_STORAGE_KEY: FSB_ACTIVE_AGENT_COUNT_STORAGE_KEY,
    // _internal: test-only hooks. NOT to be consumed by production callers.
    _internal: {
      emitAgentReapedEvent: emitAgentReapedEvent,
      resolveRecommendedCap: _resolveRecommendedCap,
      readPersistedAgentRegistry: readPersistedAgentRegistry,
      writePersistedAgentRegistry: writePersistedAgentRegistry
    }
  };

  global.FsbAgentRegistry = exportsObj;

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = exportsObj;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this);
