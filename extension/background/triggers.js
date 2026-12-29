function fsbTriggerObserveWatchdogName(triggerId) {
  return FSB_TRIGGER_OBSERVE_WATCHDOG_PREFIX + triggerId;
}

function fsbTriggerSnapshotId(snap) {
  return snap && typeof snap.trigger_id === 'string' && snap.trigger_id ? snap.trigger_id : null;
}

function fsbTriggerIsLiveObserveSnapshot(snap) {
  if (!snap || snap.status !== 'armed') return false;
  return snap.watch === 'live-observe' || snap.watch === 'live_observe' || snap.mode === 'live-observe';
}

function fsbTriggerIsRefreshPollSnapshot(snap) {
  if (!snap || snap.status !== 'armed') return false;
  return snap.watch === 'refresh-poll' || snap.watch === 'refresh_poll' || snap.mode === 'refresh-poll';
}

const fsbTriggerRefreshPollTabLocks = new Map();
const fsbTriggerRefreshPollPendingTabRescans = new Map();

function fsbTriggerValidateRefreshPollOwnership(snap) {
  const tabId = Number(snap && snap.target_tab_id);
  const rawAgentId = snap && snap.agent_id;
  const agentId = (typeof rawAgentId === 'string') ? rawAgentId.trim() : '';
  const base = {
    requestedTabId: Number.isFinite(tabId) ? tabId : snap && snap.target_tab_id,
    requestingAgentId: agentId || rawAgentId || null
  };

  if (!Number.isFinite(tabId)) {
    return Object.assign({ ok: false, code: 'INVALID_TAB_ID' }, base);
  }
  if (!agentId) {
    return Object.assign({ ok: false, code: 'AGENT_NOT_REGISTERED' }, base, {
      requestedTabId: tabId,
      requestingAgentId: agentId || null
    });
  }

  const registry = globalThis && globalThis.fsbAgentRegistryInstance;
  if (!registry) {
    return Object.assign({ ok: false, code: 'AGENT_REGISTRY_UNAVAILABLE' }, base, {
      requestedTabId: tabId,
      requestingAgentId: agentId
    });
  }

  if (typeof registry.hasAgent === 'function' && registry.hasAgent(agentId) === false) {
    return {
      ok: false,
      code: 'AGENT_NOT_REGISTERED',
      requestedTabId: tabId,
      requestingAgentId: agentId
    };
  }

  const owner = (typeof registry.getOwner === 'function') ? registry.getOwner(tabId) : null;
  if (owner && owner !== agentId) {
    return {
      ok: false,
      code: 'TAB_NOT_OWNED',
      ownerAgentId: owner,
      requestedTabId: tabId,
      requestingAgentId: agentId
    };
  }

  const snapshotOwnershipToken = snap && typeof snap.ownership_token === 'string'
    ? snap.ownership_token
    : (snap && typeof snap.ownershipToken === 'string' ? snap.ownershipToken : undefined);
  const tabMetadata = (typeof registry.getTabMetadata === 'function') ? registry.getTabMetadata(tabId) : null;
  const registryOwnershipToken = tabMetadata && typeof tabMetadata.ownershipToken === 'string'
    ? tabMetadata.ownershipToken
    : null;
  if (registryOwnershipToken && !snapshotOwnershipToken) {
    return {
      ok: false,
      code: 'TAB_NOT_OWNED',
      ownerAgentId: owner || null,
      requestedTabId: tabId,
      requestingAgentId: agentId
    };
  }

  if (typeof registry.isOwnedBy === 'function' && registry.isOwnedBy(tabId, agentId, snapshotOwnershipToken) === false) {
    return {
      ok: false,
      code: 'TAB_NOT_OWNED',
      ownerAgentId: owner || null,
      requestedTabId: tabId,
      requestingAgentId: agentId
    };
  }

  return { ok: true, tabId, agentId, registry };
}

function fsbTriggerExtractKind(snap) {
  const condition = snap && snap.condition && typeof snap.condition === 'object' ? snap.condition : {};
  return snap.extract || condition.extract || 'text';
}

function fsbTriggerAttrName(snap) {
  const condition = snap && snap.condition && typeof snap.condition === 'object' ? snap.condition : {};
  return snap.attrName || snap.attribute || condition.attrName || condition.attribute || null;
}

function fsbTriggerObserveMessage(snap) {
  return {
    action: 'triggerObserveStart',
    trigger_id: fsbTriggerSnapshotId(snap),
    selector: snap.selector,
    extract: fsbTriggerExtractKind(snap),
    attrName: fsbTriggerAttrName(snap)
  };
}

async function fsbTriggerArmObserveWatchdog(triggerId) {
  if (!triggerId || !chrome.alarms || typeof chrome.alarms.create !== 'function') return;
  try {
    const created = chrome.alarms.create(fsbTriggerObserveWatchdogName(triggerId), {
      periodInMinutes: FSB_TRIGGER_OBSERVE_WATCHDOG_PERIOD_MINUTES
    });
    if (created && typeof created.catch === 'function') {
      created.catch(function() { /* best-effort */ });
    }
  } catch (_e) { /* best-effort */ }
}

async function fsbTriggerClearObserveWatchdog(triggerId) {
  if (!triggerId || !chrome.alarms || typeof chrome.alarms.clear !== 'function') return;
  try {
    const cleared = chrome.alarms.clear(fsbTriggerObserveWatchdogName(triggerId));
    if (cleared && typeof cleared.catch === 'function') {
      cleared.catch(function() { /* best-effort */ });
    }
  } catch (_e) { /* best-effort */ }
}

async function fsbTriggerSendTabMessage(tabId, payload) {
  if (!Number.isFinite(Number(tabId)) || !chrome.tabs || typeof chrome.tabs.sendMessage !== 'function') {
    return { ok: false, reason: 'tabs_unavailable' };
  }
  try {
    await chrome.tabs.sendMessage(Number(tabId), payload);
    return { ok: true };
  } catch (err) {
    return { ok: false, reason: 'send_failed', error: err && err.message ? err.message : String(err) };
  }
}

// Build a short human-readable caption from a trigger snapshot for the
// on-page progress overlay. Auto-derived (no caller input) so the trigger tool
// schema stays free of visual_reason. Output is single-line, ~80 chars max.
function fsbTriggerBuildCaption(snap) {
  if (!snap || typeof snap !== 'object') return 'Watching DOM for change';
  const selector = typeof snap.selector === 'string' && snap.selector ? snap.selector : 'element';
  const condition = (snap.condition && typeof snap.condition === 'object') ? snap.condition : {};
  const watch = snap.watch || snap.mode || 'live-observe';
  const watchSuffix = watch === 'refresh-poll'
    ? (Number.isFinite(Number(snap.poll_interval_ms))
        ? ' (poll ' + Math.round(Number(snap.poll_interval_ms) / 1000) + 's)'
        : ' (poll)')
    : ' (live)';

  let detail = 'changed';
  if (condition.combinator) {
    const kids = Array.isArray(condition.conditions) ? condition.conditions.length : 0;
    detail = String(condition.combinator).toUpperCase() + ' of ' + kids + ' conditions';
  } else {
    const kind = String(condition.kind || '').toLowerCase();
    if (kind === 'threshold') {
      const op = condition.operator || '>=';
      const target = condition.target != null ? String(condition.target) : '?';
      const hyst = Number.isFinite(Number(condition.hysteresis)) && Number(condition.hysteresis) > 0
        ? ' ±' + condition.hysteresis
        : '';
      detail = op + ' ' + target + hyst;
    } else if (kind === 'equals') {
      detail = '= ' + (condition.value != null ? String(condition.value) : '?');
    } else if (kind === 'contains') {
      const v = condition.value != null ? String(condition.value) : '';
      detail = 'contains "' + (v.length > 24 ? v.slice(0, 21) + '...' : v) + '"';
    } else if (kind === 'regex') {
      const p = condition.pattern != null ? String(condition.pattern) : '';
      detail = '/' + (p.length > 24 ? p.slice(0, 21) + '...' : p) + '/';
    } else if (kind === 'percent_change' || kind === 'delta_percent') {
      detail = '±' + (condition.percent != null ? String(condition.percent) : '?') + '%';
    } else if (kind === 'changed' || !kind) {
      detail = 'changed';
    } else {
      detail = kind;
    }
  }
  const caption = 'Watching ' + selector + ' ' + detail + watchSuffix;
  return caption.length > 120 ? caption.slice(0, 117) + '...' : caption;
}

// Count active vs terminal triggers on a given tab. Used to drive both the
// toolbar watch claim and the in-page TriggerBadge tally. Reads from
// FsbTriggerStore.hydrate() which is the same source of truth list_triggers
// exposes, so both presentations stay consistent with MCP-visible state.
async function fsbTriggerCountsForTab(tabId) {
  const numericTabId = Number(tabId);
  if (!Number.isFinite(numericTabId)
      || typeof FsbTriggerStore === 'undefined'
      || !FsbTriggerStore
      || typeof FsbTriggerStore.hydrate !== 'function') {
    return { watching: 0, fired: 0 };
  }
  let envelope = null;
  try {
    envelope = await FsbTriggerStore.hydrate();
  } catch (_e) {
    return { watching: 0, fired: 0 };
  }
  const records = envelope && envelope.records && typeof envelope.records === 'object'
    ? envelope.records
    : {};
  let watching = 0;
  let fired = 0;
  const keys = Object.keys(records);
  for (let i = 0; i < keys.length; i++) {
    const snap = records[keys[i]];
    if (!snap || typeof snap !== 'object') continue;
    if (Number(snap.target_tab_id) !== numericTabId) continue;
    if (snap.status === 'armed' || snap.status === 'needs_attention' || snap.status === 'blocked') {
      watching++;
    } else if (snap.status === 'fired') {
      fired++;
    }
  }
  return { watching, fired };
}

async function fsbTriggerSyncActionIconWatchingForTab(tabId) {
  const counts = await fsbTriggerCountsForTab(tabId);
  try {
    if (globalThis.fsbActionIcon) {
      globalThis.fsbActionIcon.setWatching(counts.watching > 0, Number(tabId));
    }
  } catch (_e) { /* icon is presentation-only */ }
  return counts;
}

async function fsbTriggerStartObserveForSnapshot(snap, reason) {
  const triggerId = fsbTriggerSnapshotId(snap);
  const tabId = Number(snap && snap.target_tab_id);
  if (!triggerId || !Number.isFinite(tabId) || !snap.selector) {
    return { ok: false, reason: 'invalid_snapshot' };
  }
  await ensureContentScriptInjected(tabId);
  const observeResult = await fsbTriggerSendTabMessage(tabId, fsbTriggerObserveMessage(snap));
  const caption = fsbTriggerBuildCaption(snap);
  const counts = await fsbTriggerSyncActionIconWatchingForTab(tabId);
  const pulseResult = await fsbTriggerSendTabMessage(tabId, {
    action: 'triggerPulseStart',
    selector: snap.selector,
    reason: reason || 'trigger-watch',
    trigger_id: triggerId,
    caption: caption,
    watch_mode: snap.watch || snap.mode || 'live-observe',
    counts: counts
  });
  await fsbTriggerArmObserveWatchdog(triggerId);
  return { ok: observeResult.ok !== false, observe: observeResult, pulse: pulseResult };
}

async function fsbTriggerStopObserveForSnapshot(snap) {
  const triggerId = fsbTriggerSnapshotId(snap);
  const tabId = Number(snap && snap.target_tab_id);
  if (!triggerId || !Number.isFinite(tabId)) return;
  await fsbTriggerSendTabMessage(tabId, { action: 'triggerObserveStop', trigger_id: triggerId });
  const counts = await fsbTriggerSyncActionIconWatchingForTab(tabId);
  await fsbTriggerSendTabMessage(tabId, {
    action: 'triggerPulseStop',
    trigger_id: triggerId,
    counts: counts
  });
}

function fsbTriggerCopyReportedAttributes(attributes) {
  if (!attributes || typeof attributes !== 'object' || Array.isArray(attributes)) return null;
  const out = {};
  Object.keys(attributes).slice(0, 50).forEach((name) => {
    const value = attributes[name];
    if (typeof name === 'string' && typeof value === 'string') {
      out[name] = value.slice(0, FSB_TRIGGER_REPORTED_TEXT_MAX);
    }
  });
  return Object.keys(out).length ? out : null;
}

async function fsbTriggerWaitForRefreshPollReady(tabId) {
  if (typeof pageLoadWatcher !== 'undefined'
      && pageLoadWatcher
      && typeof pageLoadWatcher.waitForPageReady === 'function') {
    try {
      const ready = await pageLoadWatcher.waitForPageReady(tabId, {
        maxWait: 30000,
        requireDOMStable: false
      });
      if (ready && ready.success !== false) return ready;
    } catch (_err) { /* fall through to explicit tab completion polling */ }
  }

  if (!chrome.tabs || typeof chrome.tabs.get !== 'function') {
    return { success: false, method: 'tabs-unavailable' };
  }

  const deadline = Date.now() + 30000;
  while (Date.now() < deadline) {
    try {
      const tab = await chrome.tabs.get(tabId);
      if (!tab || tab.status === 'complete') {
        return { success: true, method: 'tabs.get' };
      }
    } catch (err) {
      return { success: false, method: 'tabs.get-error', error: err && err.message ? err.message : String(err) };
    }
    await new Promise(resolve => setTimeout(resolve, 250));
  }
  return { success: false, method: 'tabs.get-timeout' };
}

async function fsbTriggerSendRefreshPollRead(tabId, snap) {
  if (!Number.isFinite(Number(tabId)) || !chrome.tabs || typeof chrome.tabs.sendMessage !== 'function') {
    return { ok: false, success: false, reason: 'tabs_unavailable' };
  }
  const numericTabId = Number(tabId);
  await ensureContentScriptInjected(tabId);
  return chrome.tabs.sendMessage(numericTabId, {
    action: 'triggerRead',
    selector: snap.selector,
    extract: fsbTriggerExtractKind(snap),
    attrName: fsbTriggerAttrName(snap)
  }, { frameId: 0 });
}


async function fsbTriggerGetRefreshPollTabState(tabId) {
  if (!chrome.tabs || typeof chrome.tabs.get !== 'function') {
    return { blocked: false, url: '' };
  }
  try {
    const tab = await chrome.tabs.get(tabId);
    const url = tab && (typeof tab.url === 'string' ? tab.url : (typeof tab.pendingUrl === 'string' ? tab.pendingUrl : ''));
    if (!url || isRestrictedURL(url)) {
      return { blocked: true, blocked_reason: 'restricted_url', url: url || '' };
    }
    return { blocked: false, url };
  } catch (err) {
    return {
      blocked: true,
      blocked_reason: 'restricted_url',
      url: '',
      error: err && err.message ? err.message : String(err)
    };
  }
}

function fsbTriggerBuildBlockedAttention(snap, blockedReason, url, extra) {
  return Object.assign({
    selector: snap && snap.selector,
    code: 'TRIGGER_PAGE_BLOCKED',
    blocked_reason: blockedReason || 'challenge',
    url: typeof url === 'string' ? url : ''
  }, extra || {});
}

async function fsbTriggerMarkRefreshPollAttention(triggerId, snap, reason, extra) {
  if (!triggerId || typeof triggerId !== 'string') {
    return { ok: false, reason: 'invalid_trigger_id' };
  }
  if (typeof FsbTriggerStore === 'undefined' || !FsbTriggerStore || typeof FsbTriggerStore.writeSnapshot !== 'function') {
    return { ok: false, reason: 'store_unavailable' };
  }
  const now = Date.now();
  if (reason === 'blocked') {
    snap.status = 'blocked';
  } else {
    snap.status = 'needs_attention';
  }
  snap.attention_reason = reason;
  snap.attention_at = now;
  snap.last_attention = Object.assign({ reason, at: now }, extra || {});
  await FsbTriggerStore.writeSnapshot(triggerId, snap);
  return { ok: true, action: snap.status, reason };
}

function fsbTriggerCollectDueRefreshPollSnapshots(records, tabId, nowMs, requiredTriggerId) {
  if (!records || typeof records !== 'object') return [];
  const out = [];
  const numericTabId = Number(tabId);
  const keys = Object.keys(records);
  for (let i = 0; i < keys.length; i++) {
    const key = keys[i];
    let snapshot = records[key];
    if (!fsbTriggerIsRefreshPollSnapshot(snapshot)) continue;
    if (Number(snapshot.target_tab_id) !== numericTabId) continue;
    const triggerId = fsbTriggerSnapshotId(snapshot) || key;
    if (triggerId === requiredTriggerId || Number(snapshot.next_poll_at || 0) <= nowMs) {
      if (!fsbTriggerSnapshotId(snapshot) && typeof key === 'string' && key) {
        snapshot = Object.assign({ trigger_id: key }, snapshot);
      }
      out.push(snapshot);
    }
  }
  return out;
}

function fsbTriggerAddRefreshPollCandidate(candidates, seen, snap, fallbackTriggerId, tabId) {
  if (!fsbTriggerIsRefreshPollSnapshot(snap)) return;
  if (Number(snap.target_tab_id) !== Number(tabId)) return;
  const triggerId = fsbTriggerSnapshotId(snap) || fallbackTriggerId;
  if (!triggerId || seen[triggerId]) return;
  seen[triggerId] = true;
  candidates.push({ triggerId, snap });
}

async function fsbTriggerReadRefreshPollRecords() {
  if (typeof FsbTriggerStore === 'undefined' || !FsbTriggerStore) return {};
  if (typeof FsbTriggerStore.hydrate === 'function') {
    const envelope = await FsbTriggerStore.hydrate();
    return envelope && envelope.records && typeof envelope.records === 'object'
      ? envelope.records
      : {};
  }
  return {};
}

async function fsbTriggerWithRefreshPollTabLock(tabId, task) {
  const key = String(Number(tabId));
  const existing = fsbTriggerRefreshPollTabLocks.get(key);
  if (existing) {
    fsbTriggerRefreshPollPendingTabRescans.set(key, true);
    return existing;
  }
  const promise = Promise.resolve()
    .then(async () => {
      const result = await task();
      while (fsbTriggerRefreshPollPendingTabRescans.get(key)) {
        fsbTriggerRefreshPollPendingTabRescans.delete(key);
        await fsbTriggerRunRefreshPollTabBatchUnlocked(Number(tabId), null, null);
      }
      return result;
    })
    .finally(() => {
      if (fsbTriggerRefreshPollTabLocks.get(key) === promise) {
        fsbTriggerRefreshPollTabLocks.delete(key);
      }
      fsbTriggerRefreshPollPendingTabRescans.delete(key);
    });
  fsbTriggerRefreshPollTabLocks.set(key, promise);
  return promise;
}

async function fsbTriggerEvaluateRefreshPollAfterReload(triggerId, snap, tabId, preReloadTab, postReloadTab) {
  if (!fsbTriggerIsRefreshPollSnapshot(snap)) {
    return { ok: true, ignored: true };
  }
  if (!snap.selector) {
    return fsbTriggerMarkRefreshPollAttention(triggerId, snap, 'invalid_selector');
  }
  if (postReloadTab && postReloadTab.blocked) {
    return fsbTriggerMarkRefreshPollAttention(triggerId, snap, 'blocked',
      fsbTriggerBuildBlockedAttention(snap, 'restricted_url', postReloadTab.url, { error: postReloadTab.error }));
  }

  let readResult;
  try {
    readResult = await fsbTriggerSendRefreshPollRead(tabId, snap);
  } catch (err) {
    return fsbTriggerMarkRefreshPollAttention(triggerId, snap, 'read_failed', {
      selector: snap.selector,
      error: err && err.message ? err.message : String(err)
    });
  }

  if (readResult && readResult.code === 'TRIGGER_PAGE_BLOCKED') {
    return fsbTriggerMarkRefreshPollAttention(triggerId, snap, 'blocked',
      fsbTriggerBuildBlockedAttention(snap, readResult.blocked_reason, readResult.url));
  }
  if (readResult && (readResult.code === 'ELEMENT_NOT_FOUND' || readResult.reason === 'element_not_found')) {
    return fsbTriggerMarkRefreshPollAttention(triggerId, snap, 'element_not_found', { selector: snap.selector, code: 'ELEMENT_NOT_FOUND' });
  }
  if (!readResult || readResult.success === false || readResult.ok === false || !readResult.value || typeof readResult.value !== 'object') {
    return fsbTriggerMarkRefreshPollAttention(triggerId, snap, 'read_failed', {
      selector: snap.selector,
      code: readResult && readResult.code,
      error: readResult && (readResult.error || readResult.reason)
    });
  }

  const value = readResult.value;
  const now = Date.now();
  snap.reported_value = (typeof value.text === 'string')
    ? value.text.slice(0, FSB_TRIGGER_REPORTED_TEXT_MAX)
    : snap.last_value;
  const attrs = fsbTriggerCopyReportedAttributes(value.attributes);
  if (attrs) snap.reported_attributes = attrs;
  const reportedUrl = fsbTriggerFirstString(
    readResult && readResult.url,
    readResult && readResult.current_url,
    postReloadTab && postReloadTab.url,
    preReloadTab && preReloadTab.url,
    snap.reported_url,
    snap.url
  );
  if (reportedUrl) snap.reported_url = reportedUrl;
  snap.last_reported_at = now;
  await FsbTriggerStore.writeSnapshot(triggerId, snap);

  let seamResult = { ok: false, reason: 'lifecycle_unavailable' };
  if (typeof FsbTriggerLifecycle !== 'undefined'
      && FsbTriggerLifecycle
      && typeof FsbTriggerLifecycle.handleTriggerAlarm === 'function'
      && FsbTriggerLifecycle.TRIGGER_ALARM_PREFIX) {
    seamResult = await FsbTriggerLifecycle.handleTriggerAlarm({
      name: FsbTriggerLifecycle.TRIGGER_ALARM_PREFIX + triggerId
    });
  }
  await fsbTriggerSyncActionIconWatchingForTab(tabId);

  if (seamResult && seamResult.action !== 'fired'
      && typeof FsbTriggerLifecycle !== 'undefined'
      && FsbTriggerLifecycle
      && typeof FsbTriggerLifecycle.scheduleNextRefreshPollAlarm === 'function') {
    const latestSnap = await FsbTriggerStore.readSnapshot(triggerId);
    if (fsbTriggerIsRefreshPollSnapshot(latestSnap) && latestSnap.status === 'armed') {
      await fsbTriggerSendTabMessage(tabId, {
        action: 'triggerPulseStart',
        selector: latestSnap.selector,
        reason: 'refresh-poll'
      });
      await FsbTriggerLifecycle.scheduleNextRefreshPollAlarm(latestSnap, Date.now());
      await FsbTriggerStore.writeSnapshot(triggerId, latestSnap);
    }
  }

  return { ok: true, action: 'evaluated', result: seamResult };
}

async function fsbTriggerRunRefreshPollTabBatch(requiredTriggerId, requiredSnap) {
  const tabId = Number(requiredSnap && requiredSnap.target_tab_id);
  if (!Number.isFinite(tabId)) {
    return fsbTriggerRunRefreshPollTick(requiredTriggerId, requiredSnap);
  }
  return fsbTriggerWithRefreshPollTabLock(tabId, () => (
    fsbTriggerRunRefreshPollTabBatchUnlocked(tabId, requiredTriggerId, requiredSnap)
  ));
}

async function fsbTriggerRunRefreshPollTabBatchUnlocked(tabId, requiredTriggerId, requiredSnap) {
  if (typeof FsbTriggerStore === 'undefined'
      || !FsbTriggerStore
      || typeof FsbTriggerStore.writeSnapshot !== 'function'
      || typeof FsbTriggerStore.readSnapshot !== 'function') {
    return { ok: false, reason: 'store_unavailable' };
  }

  const records = await fsbTriggerReadRefreshPollRecords();
  const dueSnapshots = fsbTriggerCollectDueRefreshPollSnapshots(records, tabId, Date.now(), requiredTriggerId);
  const seen = {};
  const candidates = [];
  for (let i = 0; i < dueSnapshots.length; i++) {
    fsbTriggerAddRefreshPollCandidate(candidates, seen, dueSnapshots[i], null, tabId);
  }
  fsbTriggerAddRefreshPollCandidate(candidates, seen, requiredSnap, requiredTriggerId, tabId);

  const results = {};
  const eligible = [];
  for (let i = 0; i < candidates.length; i++) {
    const item = candidates[i];
    if (!item.snap.selector) {
      results[item.triggerId] = await fsbTriggerMarkRefreshPollAttention(item.triggerId, item.snap, 'invalid_selector');
      continue;
    }
    const ownership = fsbTriggerValidateRefreshPollOwnership(item.snap);
    if (!ownership || ownership.ok !== true) {
      results[item.triggerId] = await fsbTriggerMarkRefreshPollAttention(
        item.triggerId,
        item.snap,
        'ownership_failed',
        ownership || { code: 'OWNERSHIP_VALIDATION_FAILED' }
      );
      continue;
    }
    eligible.push({ triggerId: item.triggerId, snap: item.snap, ownership });
  }

  if (!eligible.length) {
    return { ok: true, action: 'refresh_poll_batch_empty', tab_id: tabId, results };
  }

  if (!chrome.tabs || typeof chrome.tabs.reload !== 'function') {
    for (let i = 0; i < eligible.length; i++) {
      const item = eligible[i];
      results[item.triggerId] = await fsbTriggerMarkRefreshPollAttention(item.triggerId, item.snap, 'read_failed', {
        selector: item.snap.selector,
        code: 'TABS_UNAVAILABLE',
        requestedTabId: tabId,
        requestingAgentId: item.ownership.agentId
      });
    }
    return { ok: true, action: 'refresh_poll_batch_attention', tab_id: tabId, results };
  }

  const preReloadTab = await fsbTriggerGetRefreshPollTabState(tabId);
  if (preReloadTab && preReloadTab.blocked) {
    for (let i = 0; i < eligible.length; i++) {
      const item = eligible[i];
      results[item.triggerId] = await fsbTriggerMarkRefreshPollAttention(item.triggerId, item.snap, 'blocked',
        fsbTriggerBuildBlockedAttention(item.snap, 'restricted_url', preReloadTab.url, { error: preReloadTab.error }));
    }
    return { ok: true, action: 'refresh_poll_batch_blocked', tab_id: tabId, results };
  }

  const registry = eligible[0] && eligible[0].ownership && eligible[0].ownership.registry;
  if (registry && typeof registry.stampAgentNavigation === 'function') {
    try {
      registry.stampAgentNavigation(tabId);
    } catch (_err) { /* best-effort navigation stamp */ }
  }

  let postReloadTab = null;
  try {
    await chrome.tabs.reload(tabId);
    await fsbTriggerWaitForRefreshPollReady(tabId);
    postReloadTab = await fsbTriggerGetRefreshPollTabState(tabId);
  } catch (err) {
    for (let i = 0; i < eligible.length; i++) {
      const item = eligible[i];
      results[item.triggerId] = await fsbTriggerMarkRefreshPollAttention(item.triggerId, item.snap, 'read_failed', {
        selector: item.snap.selector,
        error: err && err.message ? err.message : String(err)
      });
    }
    return { ok: true, action: 'refresh_poll_batch_attention', tab_id: tabId, results };
  }

  if (postReloadTab && postReloadTab.blocked) {
    for (let i = 0; i < eligible.length; i++) {
      const item = eligible[i];
      results[item.triggerId] = await fsbTriggerMarkRefreshPollAttention(item.triggerId, item.snap, 'blocked',
        fsbTriggerBuildBlockedAttention(item.snap, 'restricted_url', postReloadTab.url, { error: postReloadTab.error }));
    }
    return { ok: true, action: 'refresh_poll_batch_blocked', tab_id: tabId, results };
  }

  for (let i = 0; i < eligible.length; i++) {
    const item = eligible[i];
    try {
      const latestSnap = await FsbTriggerStore.readSnapshot(item.triggerId);
      if (!fsbTriggerIsRefreshPollSnapshot(latestSnap) || Number(latestSnap.target_tab_id) !== Number(tabId)) {
        results[item.triggerId] = { ok: true, ignored: true };
        continue;
      }
      results[item.triggerId] = await fsbTriggerEvaluateRefreshPollAfterReload(
        item.triggerId,
        latestSnap,
        tabId,
        preReloadTab,
        postReloadTab
      );
    } catch (err) {
      results[item.triggerId] = await fsbTriggerMarkRefreshPollAttention(item.triggerId, item.snap, 'read_failed', {
        selector: item.snap.selector,
        error: err && err.message ? err.message : String(err)
      });
    }
  }

  return {
    ok: true,
    action: 'refresh_poll_batch',
    tab_id: tabId,
    batch_size: eligible.length,
    results
  };
}

async function fsbTriggerRunRefreshPollTick(triggerId, snap) {
  if (!triggerId || typeof triggerId !== 'string') {
    return { ok: false, reason: 'invalid_trigger_id' };
  }
  if (!fsbTriggerIsRefreshPollSnapshot(snap)) {
    return { ok: true, ignored: true };
  }
  if (!snap.selector) {
    return fsbTriggerMarkRefreshPollAttention(triggerId, snap, 'invalid_selector');
  }
  if (typeof FsbTriggerStore === 'undefined'
      || !FsbTriggerStore
      || typeof FsbTriggerStore.writeSnapshot !== 'function'
      || typeof FsbTriggerStore.readSnapshot !== 'function') {
    return { ok: false, reason: 'store_unavailable' };
  }

  const ownership = fsbTriggerValidateRefreshPollOwnership(snap);
  if (!ownership || ownership.ok !== true) {
    return fsbTriggerMarkRefreshPollAttention(
      triggerId,
      snap,
      'ownership_failed',
      ownership || { code: 'OWNERSHIP_VALIDATION_FAILED' }
    );
  }
  const tabId = ownership.tabId;
  const registry = ownership.registry;

  if (!chrome.tabs || typeof chrome.tabs.reload !== 'function') {
    return fsbTriggerMarkRefreshPollAttention(triggerId, snap, 'read_failed', {
      selector: snap.selector,
      code: 'TABS_UNAVAILABLE',
      requestedTabId: tabId,
      requestingAgentId: ownership.agentId
    });
  }

  const preReloadTab = await fsbTriggerGetRefreshPollTabState(tabId);
  if (preReloadTab && preReloadTab.blocked) {
    return fsbTriggerMarkRefreshPollAttention(triggerId, snap, 'blocked',
      fsbTriggerBuildBlockedAttention(snap, 'restricted_url', preReloadTab.url, { error: preReloadTab.error }));
  }

  if (registry && typeof registry.stampAgentNavigation === 'function') {
    try {
      registry.stampAgentNavigation(tabId);
    } catch (_err) { /* best-effort navigation stamp */ }
  }

  let readResult;
  let postReloadTab = null;
  try {
    await chrome.tabs.reload(tabId);
    await fsbTriggerWaitForRefreshPollReady(tabId);

    postReloadTab = await fsbTriggerGetRefreshPollTabState(tabId);
    if (postReloadTab && postReloadTab.blocked) {
      return fsbTriggerMarkRefreshPollAttention(triggerId, snap, 'blocked',
        fsbTriggerBuildBlockedAttention(snap, 'restricted_url', postReloadTab.url, { error: postReloadTab.error }));
    }

    readResult = await fsbTriggerSendRefreshPollRead(tabId, snap);
  } catch (err) {
    return fsbTriggerMarkRefreshPollAttention(triggerId, snap, 'read_failed', {
      selector: snap.selector,
      error: err && err.message ? err.message : String(err)
    });
  }

  if (readResult && readResult.code === 'TRIGGER_PAGE_BLOCKED') {
    return fsbTriggerMarkRefreshPollAttention(triggerId, snap, 'blocked',
      fsbTriggerBuildBlockedAttention(snap, readResult.blocked_reason, readResult.url));
  }
  if (readResult && (readResult.code === 'ELEMENT_NOT_FOUND' || readResult.reason === 'element_not_found')) {
    return fsbTriggerMarkRefreshPollAttention(triggerId, snap, 'element_not_found', { selector: snap.selector, code: 'ELEMENT_NOT_FOUND' });
  }
  if (!readResult || readResult.success === false || readResult.ok === false || !readResult.value || typeof readResult.value !== 'object') {
    return fsbTriggerMarkRefreshPollAttention(triggerId, snap, 'read_failed', {
      selector: snap.selector,
      code: readResult && readResult.code,
      error: readResult && (readResult.error || readResult.reason)
    });
  }

  const value = readResult.value;
  const now = Date.now();
  snap.reported_value = (typeof value.text === 'string')
    ? value.text.slice(0, FSB_TRIGGER_REPORTED_TEXT_MAX)
    : snap.last_value;
  const attrs = fsbTriggerCopyReportedAttributes(value.attributes);
  if (attrs) snap.reported_attributes = attrs;
  const reportedUrl = fsbTriggerFirstString(
    readResult && readResult.url,
    readResult && readResult.current_url,
    postReloadTab && postReloadTab.url,
    preReloadTab && preReloadTab.url,
    snap.reported_url,
    snap.url
  );
  if (reportedUrl) snap.reported_url = reportedUrl;
  snap.last_reported_at = now;
  await FsbTriggerStore.writeSnapshot(triggerId, snap);

  let seamResult = { ok: false, reason: 'lifecycle_unavailable' };
  if (typeof FsbTriggerLifecycle !== 'undefined'
      && FsbTriggerLifecycle
      && typeof FsbTriggerLifecycle.handleTriggerAlarm === 'function'
      && FsbTriggerLifecycle.TRIGGER_ALARM_PREFIX) {
    seamResult = await FsbTriggerLifecycle.handleTriggerAlarm({
      name: FsbTriggerLifecycle.TRIGGER_ALARM_PREFIX + triggerId
    });
  }
  await fsbTriggerSyncActionIconWatchingForTab(tabId);

  if (seamResult && seamResult.action !== 'fired'
      && typeof FsbTriggerLifecycle !== 'undefined'
      && FsbTriggerLifecycle
      && typeof FsbTriggerLifecycle.scheduleNextRefreshPollAlarm === 'function') {
    const latestSnap = await FsbTriggerStore.readSnapshot(triggerId);
    if (fsbTriggerIsRefreshPollSnapshot(latestSnap) && latestSnap.status === 'armed') {
      await fsbTriggerSendTabMessage(tabId, {
        action: 'triggerPulseStart',
        selector: latestSnap.selector,
        reason: 'refresh-poll'
      });
      await FsbTriggerLifecycle.scheduleNextRefreshPollAlarm(latestSnap, Date.now());
      await FsbTriggerStore.writeSnapshot(triggerId, latestSnap);
    }
  }

  return { ok: true, action: 'evaluated', result: seamResult };
}

async function fsbTriggerHandleRefreshPollAlarm(alarm) {
  if (typeof FsbTriggerLifecycle === 'undefined'
      || !FsbTriggerLifecycle
      || !FsbTriggerLifecycle.TRIGGER_ALARM_PREFIX
      || !alarm
      || typeof alarm.name !== 'string'
      || !alarm.name.startsWith(FsbTriggerLifecycle.TRIGGER_ALARM_PREFIX)) {
    return { handled: false };
  }

  const triggerId = alarm.name.slice(FsbTriggerLifecycle.TRIGGER_ALARM_PREFIX.length);
  if (!triggerId) {
    return { handled: false, reason: 'malformed_alarm_name' };
  }

  if (typeof FsbTriggerStore === 'undefined' || !FsbTriggerStore || typeof FsbTriggerStore.readSnapshot !== 'function') {
    return { handled: false, reason: 'store_unavailable' };
  }

  try {
    const snap = await FsbTriggerStore.readSnapshot(triggerId);
    if (!fsbTriggerIsRefreshPollSnapshot(snap)) {
      return { handled: false };
    }
    const result = await fsbTriggerRunRefreshPollTabBatch(triggerId, snap);
    return Object.assign({ handled: true }, result || {});
  } catch (err) {
    try {
      if (typeof FsbTriggerStore !== 'undefined'
          && FsbTriggerStore
          && typeof FsbTriggerStore.readSnapshot === 'function'
          && typeof FsbTriggerStore.writeSnapshot === 'function') {
        const latestSnap = await FsbTriggerStore.readSnapshot(triggerId);
        if (fsbTriggerIsRefreshPollSnapshot(latestSnap)) {
          await fsbTriggerMarkRefreshPollAttention(triggerId, latestSnap, 'refresh_poll_failed', {
            error: err && err.message ? err.message : String(err)
          });
        }
      }
    } catch (_markErr) { /* preserve the original failure result */ }
    return {
      handled: true,
      ok: false,
      reason: 'refresh_poll_failed',
      error: err && err.message ? err.message : String(err)
    };
  }
}

async function fsbTriggerHandleValueReport(request, sender) {
  const triggerId = request && typeof request.trigger_id === 'string' ? request.trigger_id : null;
  if (!triggerId) return { ok: false, reason: 'invalid_trigger_id' };
  if (typeof FsbTriggerStore === 'undefined' || !FsbTriggerStore || typeof FsbTriggerStore.readSnapshot !== 'function') {
    return { ok: false, reason: 'store_unavailable' };
  }

  const snap = await FsbTriggerStore.readSnapshot(triggerId);
  if (!snap || snap.status !== 'armed') {
    return { ok: true, ignored: true };
  }

  const senderTabId = sender && sender.tab ? Number(sender.tab.id) : null;
  if (Number.isFinite(Number(snap.target_tab_id))
      && (!Number.isFinite(senderTabId) || Number(snap.target_tab_id) !== senderTabId)) {
    return { ok: true, ignored: true, reason: 'foreign_tab' };
  }

  const value = request.value && typeof request.value === 'object' ? request.value : {};
  const now = Date.now();
  snap.reported_value = (typeof value.text === 'string')
    ? value.text.slice(0, FSB_TRIGGER_REPORTED_TEXT_MAX)
    : snap.last_value;
  const attrs = fsbTriggerCopyReportedAttributes(value.attributes);
  if (attrs) snap.reported_attributes = attrs;
  const reportedUrl = fsbTriggerFirstString(
    request && request.url,
    request && request.current_url,
    request && request.href,
    sender && sender.tab && sender.tab.url,
    snap.reported_url,
    snap.url
  );
  if (reportedUrl) snap.reported_url = reportedUrl;
  snap.last_reported_at = now;
  await FsbTriggerStore.writeSnapshot(triggerId, snap);

  let seamResult = { ok: false, reason: 'lifecycle_unavailable' };
  if (typeof FsbTriggerLifecycle !== 'undefined'
      && FsbTriggerLifecycle
      && typeof FsbTriggerLifecycle.handleTriggerAlarm === 'function'
      && FsbTriggerLifecycle.TRIGGER_ALARM_PREFIX) {
    seamResult = await FsbTriggerLifecycle.handleTriggerAlarm({
      name: FsbTriggerLifecycle.TRIGGER_ALARM_PREFIX + triggerId
    });
  }

  await fsbTriggerArmObserveWatchdog(triggerId);

  if (seamResult && seamResult.action === 'fired') {
    await fsbTriggerClearObserveWatchdog(triggerId);
    await fsbTriggerStopObserveForSnapshot(Object.assign({}, snap, {
      target_tab_id: Number.isFinite(senderTabId) ? senderTabId : snap.target_tab_id
    }));
  }

  return { ok: true, result: seamResult };
}

async function fsbTriggerRearmLiveObserversForTab(tabId, reason) {
  if (typeof FsbTriggerStore === 'undefined'
      || !FsbTriggerStore
      || typeof FsbTriggerStore.listArmedSnapshots !== 'function') {
    return { ok: false, reason: 'store_unavailable' };
  }
  const armed = await FsbTriggerStore.listArmedSnapshots();
  const owned = (Array.isArray(armed) ? armed : []).filter((snap) => {
    return fsbTriggerIsLiveObserveSnapshot(snap) && Number(snap.target_tab_id) === Number(tabId);
  });
  for (const snap of owned) {
    try {
      await fsbTriggerStartObserveForSnapshot(snap, reason || 'rearm');
    } catch (err) {
      console.warn('[FSB TRG] live-observe re-arm failed (non-blocking):', err && err.message);
    }
  }
  return { ok: true, rearmed: owned.length };
}

async function fsbTriggerHandleObserveWatchdog(alarm) {
  const triggerId = alarm && typeof alarm.name === 'string'
    ? alarm.name.slice(FSB_TRIGGER_OBSERVE_WATCHDOG_PREFIX.length)
    : '';
  if (!triggerId
      || typeof FsbTriggerStore === 'undefined'
      || !FsbTriggerStore
      || typeof FsbTriggerStore.readSnapshot !== 'function') {
    return { ok: false, reason: 'invalid_watchdog' };
  }
  const snap = await FsbTriggerStore.readSnapshot(triggerId);
  if (!fsbTriggerIsLiveObserveSnapshot(snap)) {
    await fsbTriggerClearObserveWatchdog(triggerId);
    return { ok: true, ignored: true };
  }
  const now = Date.now();
  const lastSeen = Number(snap.last_reported_at || snap.last_evaluated_at || snap.armed_at || 0);
  if (Number.isFinite(lastSeen) && lastSeen > 0 && now - lastSeen <= FSB_TRIGGER_OBSERVE_STALE_MS) {
    return { ok: true, stale: false };
  }
  return fsbTriggerStartObserveForSnapshot(snap, 'watchdog');
}

function fsbTriggerFirstString() {
  for (let i = 0; i < arguments.length; i++) {
    const value = arguments[i];
    if (typeof value === 'string' && value.trim()) return value.trim();
  }
  return null;
}

function fsbTriggerFirstFiniteTabId() {
  for (let i = 0; i < arguments.length; i++) {
    // Number(null) === 0 and Number('') === 0: an absent candidate must never
    // coerce into tab id 0. Skip nullish/empty candidates before coercion.
    if (arguments[i] == null || arguments[i] === '') continue;
    const value = Number(arguments[i]);
    if (Number.isFinite(value)) return value;
  }
  return null;
}

function fsbTriggerReadSnapshotAgentId(snap) {
  return fsbTriggerFirstString(
    snap && snap.agent_id,
    snap && snap.agentId
  );
}

function fsbTriggerReadSnapshotOwnershipToken(snap) {
  return fsbTriggerFirstString(
    snap && snap.ownership_token,
    snap && snap.ownershipToken
  );
}

function fsbTriggerReadRegistryOwner(registry, tabId) {
  if (!registry || tabId == null || !Number.isFinite(Number(tabId))) return null;
  try {
    if (typeof registry.findAgentByTabId === 'function') {
      const found = registry.findAgentByTabId(Number(tabId));
      if (typeof found === 'string' && found) return found;
      if (found && typeof found === 'object') {
        const fromFound = fsbTriggerFirstString(found.agentId, found.agent_id);
        if (fromFound) return fromFound;
      }
    }
  } catch (_err) { /* fall through to getOwner */ }
  try {
    if (typeof registry.getOwner === 'function') {
      return fsbTriggerFirstString(registry.getOwner(Number(tabId)));
    }
  } catch (_err) { /* best-effort owner read */ }
  return null;
}

function fsbTriggerReadRegistryOwnershipToken(registry, tabId) {
  if (!registry || tabId == null || !Number.isFinite(Number(tabId)) || typeof registry.getTabMetadata !== 'function') return null;
  try {
    const meta = registry.getTabMetadata(Number(tabId));
    return fsbTriggerFirstString(meta && meta.ownershipToken, meta && meta.ownership_token);
  } catch (_err) {
    return null;
  }
}

function fsbTriggerAccessDeniedContext(base, extra) {
  return Object.assign({
    source: base && base.source,
    tabId: base && base.tabId,
    agentId: base && base.agentId,
    ownershipToken: base && base.ownershipToken,
    accessDenied: true,
    errorCode: 'TRIGGER_ACCESS_DENIED'
  }, extra || {});
}

async function fsbTriggerOwnerContext(payload, sender) {
  const input = (payload && typeof payload === 'object') ? payload : {};
  const source = fsbTriggerFirstString(input.source) || 'unknown';
  const tabId = fsbTriggerFirstFiniteTabId(
    input.tabId,
    input.tab_id,
    input.target_tab_id,
    sender && sender.tab && sender.tab.id
  );

  if (source === 'autopilot') {
    const base = { source, tabId, agentId: null, ownershipToken: null };
    if (tabId === null) return base;

    const registry = globalThis && globalThis.fsbAgentRegistryInstance;
    if (!registry) return Object.assign(base, { registry: null });

    let ownerAgentId = fsbTriggerReadRegistryOwner(registry, tabId);
    if (ownerAgentId && ownerAgentId !== 'legacy:autopilot') {
      return fsbTriggerAccessDeniedContext(Object.assign(base, { agentId: 'legacy:autopilot' }), {
        ownerAgentId,
        requestedTabId: tabId,
        requestingAgentId: 'legacy:autopilot'
      });
    }

    let ownershipToken = fsbTriggerReadRegistryOwnershipToken(registry, tabId);
    if (!ownerAgentId
        && typeof registry.getOrRegisterLegacyAgent === 'function'
        && typeof registry.bindTab === 'function') {
      try {
        const legacy = await registry.getOrRegisterLegacyAgent('autopilot');
        const legacyAgentId = fsbTriggerFirstString(legacy && legacy.agentId, legacy && legacy.agent_id);
        if (legacyAgentId) {
          const bindResult = await registry.bindTab(legacyAgentId, Number(tabId));
          if (bindResult === false) {
            ownerAgentId = fsbTriggerReadRegistryOwner(registry, tabId);
            if (ownerAgentId && ownerAgentId !== legacyAgentId) {
              return fsbTriggerAccessDeniedContext(Object.assign(base, { agentId: legacyAgentId }), {
                ownerAgentId,
                requestedTabId: tabId,
                requestingAgentId: legacyAgentId
              });
            }
          } else {
            ownerAgentId = fsbTriggerFirstString(bindResult && bindResult.agentId, legacyAgentId);
            ownershipToken = fsbTriggerFirstString(bindResult && bindResult.ownershipToken, ownershipToken);
          }
        }
      } catch (_err) { /* best-effort legacy bind */ }
    }

    if (!ownerAgentId) ownerAgentId = fsbTriggerReadRegistryOwner(registry, tabId) || 'legacy:autopilot';
    ownershipToken = fsbTriggerFirstString(ownershipToken, fsbTriggerReadRegistryOwnershipToken(registry, tabId));
    return { source, tabId: Number(tabId), agentId: ownerAgentId, ownershipToken, registry };
  }

  return {
    source,
    tabId,
    agentId: fsbTriggerFirstString(input.agentId, input.agent_id),
    ownershipToken: fsbTriggerFirstString(input.ownershipToken, input.ownership_token)
  };
}

function fsbTriggerSnapshotVisibleToContext(snap, context) {
  if (!snap || typeof snap !== 'object') return false;
  if (context && context.accessDenied) return false;

  const snapshotAgentId = fsbTriggerReadSnapshotAgentId(snap);
  const contextAgentId = fsbTriggerFirstString(context && context.agentId, context && context.agent_id);
  if (!snapshotAgentId || !contextAgentId) return true;
  if (snapshotAgentId !== contextAgentId) return false;

  const snapshotToken = fsbTriggerReadSnapshotOwnershipToken(snap);
  const contextToken = fsbTriggerFirstString(context && context.ownershipToken, context && context.ownership_token);
  if (snapshotToken && !contextToken) return false;
  if (snapshotToken && contextToken && snapshotToken !== contextToken) return false;
  return true;
}

function fsbTriggerProjectFiniteDuration(from, to) {
  const start = Number(from);
  const end = Number(to);
  if (!Number.isFinite(start) || !Number.isFinite(end)) return null;
  return Math.max(0, Math.floor(end - start));
}

function fsbTriggerProjectRemaining(deadlineAt, now) {
  const deadline = Number(deadlineAt);
  const baseNow = Number(now);
  if (!Number.isFinite(deadline) || !Number.isFinite(baseNow)) return null;
  return Math.max(0, Math.floor(deadline - baseNow));
}

function fsbTriggerProjectCurrentValue(snap) {
  if (!snap || typeof snap !== 'object') return null;
  if (snap.reported_value !== undefined && snap.reported_value !== null) return snap.reported_value;
  if (snap.last_value !== undefined && snap.last_value !== null) return snap.last_value;
  return snap.baseline !== undefined ? snap.baseline : null;
}

function fsbTriggerProjectLastEvent(snap) {
  if (!snap || typeof snap !== 'object') return null;
  return snap.last_event || snap.last_fire_event || null;
}

function fsbTriggerProjectFireCount(snap) {
  const count = Number(snap && snap.fire_count);
  return Number.isFinite(count) && count > 0 ? count : 0;
}

function fsbTriggerIsTerminalStatus(status) {
  return status === 'fired' || status === 'timed_out' || status === 'stopped';
}

function fsbTriggerProjectTriggerStatus(snap, now) {
  const baseNow = Number.isFinite(Number(now)) ? Number(now) : Date.now();
  return {
    trigger_id: snap && snap.trigger_id,
    status: snap && snap.status,
    outcome: snap && (snap.outcome || snap.status || null),
    watch: snap && (snap.watch || snap.mode || null),
    condition: snap && snap.condition,
    target_tab_id: snap && snap.target_tab_id,
    agent_id: fsbTriggerReadSnapshotAgentId(snap),
    initial_value: snap && snap.baseline !== undefined ? snap.baseline : null,
    current_value: fsbTriggerProjectCurrentValue(snap),
    last_event: fsbTriggerProjectLastEvent(snap),
    fire_count: fsbTriggerProjectFireCount(snap),
    last_fired_at: snap && snap.last_fired_at,
    timed_out_at: snap && snap.timed_out_at,
    terminal_reason: snap && snap.terminal_reason,
    detached: snap && snap.detached === true,
    detached_at: snap && snap.detached_at,
    armed_at: snap && snap.armed_at,
    deadline_at: snap && snap.deadline_at,
    elapsed_ms: fsbTriggerProjectFiniteDuration(snap && snap.armed_at, baseNow),
    remaining_ms: fsbTriggerProjectRemaining(snap && snap.deadline_at, baseNow),
    last_evaluated_at: snap && snap.last_evaluated_at,
    last_reported_at: snap && snap.last_reported_at,
    attention_reason: snap && snap.attention_reason,
    last_attention: snap && snap.last_attention
  };
}

function fsbTriggerProjectTriggerSummary(snap, now, options) {
  const baseNow = Number.isFinite(Number(now)) ? Number(now) : Date.now();
  const includeEvent = (options && options.include_events === true)
    || fsbTriggerIsTerminalStatus(snap && snap.status);
  return {
    trigger_id: snap && snap.trigger_id,
    status: snap && snap.status,
    outcome: snap && (snap.outcome || snap.status || null),
    watch: snap && (snap.watch || snap.mode || null),
    agent_id: fsbTriggerReadSnapshotAgentId(snap),
    target_tab_id: snap && snap.target_tab_id,
    age_ms: fsbTriggerProjectFiniteDuration(snap && snap.armed_at, baseNow),
    remaining_ms: fsbTriggerProjectRemaining(snap && snap.deadline_at, baseNow),
    last_event: includeEvent ? fsbTriggerProjectLastEvent(snap) : null,
    fire_count: fsbTriggerProjectFireCount(snap),
    last_fired_at: snap && snap.last_fired_at,
    timed_out_at: snap && snap.timed_out_at,
    terminal_reason: snap && snap.terminal_reason,
    detached: snap && snap.detached === true,
    last_evaluated_at: snap && snap.last_evaluated_at,
    last_reported_at: snap && snap.last_reported_at,
    attention_reason: snap && snap.attention_reason
  };
}

function fsbTriggerNormalizeListStatuses(params) {
  const input = params && (params.statuses || params.status);
  if (Array.isArray(input)) {
    const filtered = input.map((value) => fsbTriggerFirstString(value)).filter(Boolean);
    if (filtered.length) return new Set(filtered);
  }
  const one = fsbTriggerFirstString(input);
  if (one) return new Set([one]);
  const defaults = new Set(['armed', 'needs_attention', 'blocked']);
  if (params && params.include_terminal === true) {
    defaults.add('fired');
    defaults.add('timed_out');
    defaults.add('stopped');
  }
  return defaults;
}

function fsbTriggerMergeParamsAndContext(params, context) {
  return Object.assign({}, params || {}, context || {});
}

async function fsbTriggerHandleToolStatus(params, context) {
  const triggerId = fsbTriggerFirstString(params && params.trigger_id);
  if (!triggerId) {
    return { success: false, errorCode: 'INVALID_TRIGGER_ID' };
  }

  let ownerContext = await fsbTriggerOwnerContext(
    fsbTriggerMergeParamsAndContext(params, context),
    context && context.sender
  );
  if (ownerContext && ownerContext.accessDenied) {
    return { success: false, errorCode: 'TRIGGER_ACCESS_DENIED', trigger_id: triggerId };
  }

  if (typeof FsbTriggerStore === 'undefined'
      || !FsbTriggerStore
      || typeof FsbTriggerStore.readSnapshot !== 'function') {
    return { success: false, errorCode: 'TRIGGER_STORE_UNAVAILABLE', trigger_id: triggerId };
  }

  const snap = await FsbTriggerStore.readSnapshot(triggerId);
  if (!snap) {
    return { success: false, errorCode: 'TRIGGER_NOT_FOUND', trigger_id: triggerId };
  }

  if (ownerContext
      && ownerContext.source === 'autopilot'
      && !Number.isFinite(Number(ownerContext.tabId))
      && Number.isFinite(Number(snap.target_tab_id))) {
    ownerContext = await fsbTriggerOwnerContext(
      fsbTriggerMergeParamsAndContext(Object.assign({}, params || {}, { target_tab_id: snap.target_tab_id }), context),
      context && context.sender
    );
  }

  if (!fsbTriggerSnapshotVisibleToContext(snap, ownerContext)) {
    return { success: false, errorCode: 'TRIGGER_ACCESS_DENIED', trigger_id: triggerId };
  }

  return { success: true, status: fsbTriggerProjectTriggerStatus(snap, Date.now()) };
}

async function fsbTriggerHandleToolList(params, context) {
  let ownerContext = await fsbTriggerOwnerContext(
    fsbTriggerMergeParamsAndContext(params, context),
    context && context.sender
  );
  if (ownerContext && ownerContext.accessDenied) {
    return { success: false, errorCode: 'TRIGGER_ACCESS_DENIED', triggers: [] };
  }

  if (typeof FsbTriggerStore === 'undefined'
      || !FsbTriggerStore
      || typeof FsbTriggerStore.hydrate !== 'function') {
    return { success: false, errorCode: 'TRIGGER_STORE_UNAVAILABLE', triggers: [] };
  }

  const wanted = fsbTriggerNormalizeListStatuses(params);
  const summaryOptions = { include_events: params && params.include_events === true };
  const envelope = await FsbTriggerStore.hydrate();
  const records = (envelope && envelope.records && typeof envelope.records === 'object') ? envelope.records : {};
  const now = Date.now();
  const triggers = [];
  const keys = Object.keys(records);
  for (let i = 0; i < keys.length; i++) {
    const snap = records[keys[i]];
    if (!snap || !wanted.has(snap.status)) continue;

    let perSnapshotContext = ownerContext;
    if (ownerContext
        && ownerContext.source === 'autopilot'
        && !Number.isFinite(Number(ownerContext.tabId))
        && Number.isFinite(Number(snap.target_tab_id))) {
      perSnapshotContext = await fsbTriggerOwnerContext(
        fsbTriggerMergeParamsAndContext(Object.assign({}, params || {}, { target_tab_id: snap.target_tab_id }), context),
        context && context.sender
      );
      if (perSnapshotContext && perSnapshotContext.accessDenied) continue;
    }

    if (fsbTriggerSnapshotVisibleToContext(snap, perSnapshotContext)) {
      triggers.push(fsbTriggerProjectTriggerSummary(snap, now, summaryOptions));
    }
  }
  return { success: true, triggers };
}

function fsbTriggerCleanupOk(result) {
  return result && result.ok === false ? false : true;
}

function fsbTriggerCleanupError(err) {
  return err && err.message ? err.message : String(err);
}

async function fsbTriggerHandleToolStop(params, context) {
  const triggerId = fsbTriggerFirstString(params && params.trigger_id);
  if (!triggerId) {
    return { success: false, errorCode: 'INVALID_TRIGGER_ID' };
  }

  if (typeof FsbTriggerStore === 'undefined'
      || !FsbTriggerStore
      || typeof FsbTriggerStore.readSnapshot !== 'function') {
    return { success: false, errorCode: 'TRIGGER_STORE_UNAVAILABLE', trigger_id: triggerId };
  }

  const snap = await FsbTriggerStore.readSnapshot(triggerId);
  if (!snap) {
    return { success: true, stopped: false, idempotent: true, trigger_id: triggerId, status: 'not_found' };
  }

  let ownerContext = await fsbTriggerOwnerContext(
    fsbTriggerMergeParamsAndContext(Object.assign({}, params || {}, { target_tab_id: snap.target_tab_id }), context),
    context && context.sender
  );
  if ((ownerContext && ownerContext.accessDenied) || !fsbTriggerSnapshotVisibleToContext(snap, ownerContext)) {
    return { success: false, errorCode: 'TRIGGER_ACCESS_DENIED', trigger_id: triggerId };
  }

  const cleanup = {
    observe: { ok: true, skipped: true },
    watchdog: { ok: false, skipped: true },
    lifecycle: { ok: false, skipped: true }
  };

  const terminal = fsbTriggerIsTerminalStatus(snap.status);
  if (!terminal || snap.status === 'timed_out') {
    try {
      const observeResult = await fsbTriggerStopObserveForSnapshot(snap);
      cleanup.observe = { ok: fsbTriggerCleanupOk(observeResult), result: observeResult };
    } catch (err) {
      cleanup.observe = { ok: false, error: fsbTriggerCleanupError(err) };
    }
  }

  try {
    const watchdogResult = await fsbTriggerClearObserveWatchdog(triggerId);
    cleanup.watchdog = { ok: fsbTriggerCleanupOk(watchdogResult), result: watchdogResult };
  } catch (err) {
    cleanup.watchdog = { ok: false, error: fsbTriggerCleanupError(err) };
  }

  try {
    if (typeof FsbTriggerLifecycle !== 'undefined'
        && FsbTriggerLifecycle
        && typeof FsbTriggerLifecycle.clearTrigger === 'function') {
      const lifecycleResult = await FsbTriggerLifecycle.clearTrigger(triggerId);
      cleanup.lifecycle = { ok: fsbTriggerCleanupOk(lifecycleResult), result: lifecycleResult };
    } else {
      cleanup.lifecycle = { ok: false, reason: 'lifecycle_unavailable' };
    }
  } catch (err) {
    cleanup.lifecycle = { ok: false, error: fsbTriggerCleanupError(err) };
  }
  await fsbTriggerSyncActionIconWatchingForTab(snap.target_tab_id);

  if (terminal) {
    return {
      success: true,
      stopped: false,
      idempotent: true,
      trigger_id: triggerId,
      status: snap.status,
      cleanup
    };
  }

  return { success: true, stopped: true, trigger_id: triggerId, cleanup };
}

async function fsbTriggerMarkTimedOutForMcp(triggerId, context) {
  const safeTriggerId = fsbTriggerFirstString(triggerId);
  if (!safeTriggerId) {
    return { success: false, errorCode: 'INVALID_TRIGGER_ID' };
  }

  if (typeof FsbTriggerStore === 'undefined'
      || !FsbTriggerStore
      || typeof FsbTriggerStore.readSnapshot !== 'function') {
    return { success: false, errorCode: 'TRIGGER_STORE_UNAVAILABLE', trigger_id: safeTriggerId };
  }

  const snap = await FsbTriggerStore.readSnapshot(safeTriggerId);
  if (!snap) {
    return {
      success: true,
      outcome: 'timed_out',
      trigger_id: safeTriggerId,
      status: { trigger_id: safeTriggerId, status: 'timed_out', outcome: 'timed_out' },
      cleanup: { missing: true }
    };
  }

  const ownerContext = await fsbTriggerOwnerContext(
    fsbTriggerMergeParamsAndContext(Object.assign({}, context || {}, { trigger_id: safeTriggerId, target_tab_id: snap.target_tab_id }), context),
    context && context.sender
  );
  if ((ownerContext && ownerContext.accessDenied) || !fsbTriggerSnapshotVisibleToContext(snap, ownerContext)) {
    return { success: false, errorCode: 'TRIGGER_ACCESS_DENIED', trigger_id: safeTriggerId };
  }

  const cleanup = {
    observe: { ok: true, skipped: true },
    watchdog: { ok: false, skipped: true },
    lifecycle: { ok: false, skipped: true }
  };
  const terminal = snap.status === 'fired' || snap.status === 'stopped' || snap.status === 'timed_out';

  if (!terminal) {
    try {
      const observeResult = await fsbTriggerStopObserveForSnapshot(snap);
      cleanup.observe = { ok: fsbTriggerCleanupOk(observeResult), result: observeResult };
    } catch (err) {
      cleanup.observe = { ok: false, error: fsbTriggerCleanupError(err) };
    }
  }

  try {
    const watchdogResult = await fsbTriggerClearObserveWatchdog(safeTriggerId);
    cleanup.watchdog = { ok: fsbTriggerCleanupOk(watchdogResult), result: watchdogResult };
  } catch (err) {
    cleanup.watchdog = { ok: false, error: fsbTriggerCleanupError(err) };
  }

  let lifecycleResult = null;
  try {
    if (typeof FsbTriggerLifecycle !== 'undefined'
        && FsbTriggerLifecycle
        && typeof FsbTriggerLifecycle.markTriggerTimedOut === 'function') {
      lifecycleResult = await FsbTriggerLifecycle.markTriggerTimedOut(safeTriggerId, {
        timed_out_at: Date.now(),
        last_event: null
      });
      cleanup.lifecycle = { ok: fsbTriggerCleanupOk(lifecycleResult), result: lifecycleResult };
    } else {
      cleanup.lifecycle = { ok: false, reason: 'lifecycle_unavailable' };
    }
  } catch (err) {
    cleanup.lifecycle = { ok: false, error: fsbTriggerCleanupError(err) };
  }
  await fsbTriggerSyncActionIconWatchingForTab(snap.target_tab_id);

  const latestSnap = (lifecycleResult && lifecycleResult.snapshot)
    || (await FsbTriggerStore.readSnapshot(safeTriggerId))
    || snap;
  return {
    success: true,
    outcome: latestSnap && latestSnap.status === 'fired' ? 'fired' : 'timed_out',
    trigger_id: safeTriggerId,
    status: fsbTriggerProjectTriggerStatus(latestSnap, Date.now()),
    cleanup
  };
}

function fsbTriggerValidateToolCondition(condition, nested) {
  if (!condition || typeof condition !== 'object' || Array.isArray(condition)) {
    return { ok: false, errorCode: 'TRIGGER_CONDITION_INVALID', reason: 'condition_required' };
  }

  const combinator = fsbTriggerFirstString(condition.combinator);
  if (combinator) {
    const upper = combinator.toUpperCase();
    if (nested || (upper !== 'AND' && upper !== 'OR') || !Array.isArray(condition.conditions) || condition.conditions.length === 0) {
      return { ok: false, errorCode: 'TRIGGER_CONDITION_INVALID', reason: 'compound_invalid' };
    }
    for (let i = 0; i < condition.conditions.length; i++) {
      const child = fsbTriggerValidateToolCondition(condition.conditions[i], true);
      if (!child.ok) return child;
    }
    return { ok: true };
  }

  const rawKind = fsbTriggerFirstString(condition.kind);
  const kind = rawKind === 'delta_percent' ? 'percent_change' : rawKind;
  if (['changed', 'threshold', 'equals', 'regex', 'contains', 'percent_change'].indexOf(kind) === -1) {
    return { ok: false, errorCode: 'TRIGGER_CONDITION_INVALID', reason: 'kind_invalid' };
  }

  if (kind === 'threshold') {
    const operator = fsbTriggerFirstString(condition.operator);
    if (['>=', '<=', '>', '<'].indexOf(operator) === -1 || condition.target === undefined || condition.target === null) {
      return { ok: false, errorCode: 'TRIGGER_CONDITION_INVALID', reason: 'threshold_invalid' };
    }
  }
  if (kind === 'regex' && typeof condition.pattern !== 'string') {
    return { ok: false, errorCode: 'TRIGGER_CONDITION_INVALID', reason: 'regex_invalid' };
  }
  if ((kind === 'contains' || kind === 'equals') && condition.value === undefined) {
    return { ok: false, errorCode: 'TRIGGER_CONDITION_INVALID', reason: kind + '_invalid' };
  }
  if (kind === 'percent_change' && !Number.isFinite(Number(condition.percent))) {
    return { ok: false, errorCode: 'TRIGGER_CONDITION_INVALID', reason: 'percent_change_invalid' };
  }

  return { ok: true };
}

function fsbTriggerNormalizeToolCondition(condition) {
  if (!condition || typeof condition !== 'object' || Array.isArray(condition)) {
    return condition;
  }
  const normalized = Object.assign({}, condition);
  const rawKind = fsbTriggerFirstString(normalized.kind);
  if (rawKind === 'delta_percent') {
    normalized.kind = 'percent_change';
  }
  if (Array.isArray(normalized.conditions)) {
    normalized.conditions = normalized.conditions.map(fsbTriggerNormalizeToolCondition);
  }
  return normalized;
}

function fsbTriggerNormalizeToolWatch(value) {
  const raw = fsbTriggerFirstString(value) || 'live-observe';
  if (raw === 'refresh_poll') return 'refresh-poll';
  if (raw === 'live_observe') return 'live-observe';
  if (raw === 'refresh-poll' || raw === 'live-observe') return raw;
  return null;
}

function fsbTriggerToolAttrName(params) {
  return fsbTriggerFirstString(
    params && params.attrName,
    params && params.attr_name,
    params && params.attribute
  );
}

function fsbTriggerToolExtract(params, condition) {
  return fsbTriggerFirstString(
    params && params.extract,
    condition && condition.extract
  ) || 'text';
}

function fsbTriggerCopyIntervalAliases(params, spec) {
  ['poll_interval_ms', 'pollIntervalMs', 'interval_ms', 'intervalMs'].forEach((key) => {
    if (params && Object.prototype.hasOwnProperty.call(params, key)) {
      spec[key] = params[key];
    }
  });
}

function fsbTriggerReadResultValue(readResult) {
  if (!readResult || readResult.success === false || readResult.ok === false) return null;
  if (readResult.value && typeof readResult.value === 'object') return readResult.value;
  return null;
}

const FSB_TRIGGER_TAB_WATCH_CONFLICT_ACTIVE_STATUSES = {
  armed: true,
  needs_attention: true,
  blocked: true
};

async function fsbTriggerFindTabWatchConflict(targetTabId, requestedWatch, ownerContext) {
  const normalizedRequestedWatch = fsbTriggerNormalizeToolWatch(requestedWatch);
  const normalizedTabId = Number(targetTabId);
  if (!Number.isFinite(normalizedTabId) || !normalizedRequestedWatch) return null;
  if (typeof FsbTriggerStore === 'undefined'
      || !FsbTriggerStore
      || typeof FsbTriggerStore.hydrate !== 'function') {
    return null;
  }

  let envelope = null;
  try {
    envelope = await FsbTriggerStore.hydrate();
  } catch (_err) {
    return null;
  }
  const records = envelope && envelope.records && typeof envelope.records === 'object'
    ? envelope.records
    : {};
  const keys = Object.keys(records);
  for (let i = 0; i < keys.length; i++) {
    const snap = records[keys[i]];
    if (!snap || typeof snap !== 'object') continue;
    if (!FSB_TRIGGER_TAB_WATCH_CONFLICT_ACTIVE_STATUSES[snap.status]) continue;
    if (Number(snap.target_tab_id) !== normalizedTabId) continue;
    if (!fsbTriggerSnapshotVisibleToContext(snap, ownerContext)) continue;

    const existingWatch = fsbTriggerNormalizeToolWatch(snap.watch || snap.mode);
    if (!existingWatch || existingWatch === normalizedRequestedWatch) continue;
    return snap;
  }
  return null;
}

async function fsbTriggerHandleToolArm(params, context) {
  const safeParams = (params && typeof params === 'object') ? params : {};
  const sender = context && context.sender;
  const tabId = fsbTriggerFirstFiniteTabId(
    safeParams.tab_id,
    safeParams.target_tab_id,
    safeParams.tabId,
    context && context.tab_id,
    context && context.target_tab_id,
    context && context.tabId,
    sender && sender.tab && sender.tab.id
  );

  const ownerContext = await fsbTriggerOwnerContext(
    fsbTriggerMergeParamsAndContext(Object.assign({}, safeParams, { target_tab_id: tabId }), context),
    sender
  );
  if (ownerContext && ownerContext.accessDenied) {
    return { success: false, errorCode: 'TRIGGER_ACCESS_DENIED' };
  }

  const selector = fsbTriggerFirstString(safeParams.selector);
  if (!selector) {
    return { success: false, errorCode: 'TRIGGER_SELECTOR_INVALID' };
  }
  // fsbTriggerFirstFiniteTabId returns a finite number or null; the old
  // Number.isFinite(Number(tabId)) guard was unreachable for null because
  // Number(null) === 0 is finite.
  if (tabId === null) {
    return { success: false, errorCode: 'INVALID_TAB_ID' };
  }

  let condition = fsbTriggerNormalizeToolCondition(safeParams.condition);
  const conditionValidation = fsbTriggerValidateToolCondition(condition);
  if (!conditionValidation.ok) {
    return Object.assign({ success: false }, conditionValidation);
  }

  const watch = fsbTriggerNormalizeToolWatch(safeParams.watch || safeParams.mode);
  if (!watch) {
    return { success: false, errorCode: 'TRIGGER_WATCH_INVALID' };
  }

  const watchConflict = await fsbTriggerFindTabWatchConflict(Number(tabId), watch, ownerContext);
  if (watchConflict) {
    return {
      success: false,
      error: 'TRIGGER_TAB_WATCH_CONFLICT',
      code: 'TRIGGER_TAB_WATCH_CONFLICT',
      errorCode: 'TRIGGER_TAB_WATCH_CONFLICT',
      target_tab_id: Number(tabId),
      existing_trigger_id: watchConflict.trigger_id || watchConflict.id || null,
      existing_watch: watchConflict.watch || watchConflict.mode || null,
      requested_watch: watch
    };
  }

  const extract = fsbTriggerToolExtract(safeParams, condition);
  const attrName = fsbTriggerToolAttrName(safeParams) || fsbTriggerAttrName({ condition });
  if (extract === 'attribute' && attrName && condition && typeof condition === 'object'
      && !fsbTriggerFirstString(condition.attribute, condition.attrName, condition.attr_name)) {
    condition = Object.assign({}, condition, { attribute: attrName });
  }
  const locale = fsbTriggerFirstString(safeParams.locale);
  const decimalSeparator = fsbTriggerFirstString(safeParams.decimal_separator);
  if (condition && typeof condition === 'object' && (locale || decimalSeparator)) {
    const parseCondition = Object.assign({}, condition);
    let copiedParseOption = false;
    if (locale && !Object.prototype.hasOwnProperty.call(parseCondition, 'locale')) {
      parseCondition.locale = locale;
      copiedParseOption = true;
    }
    if (decimalSeparator && !Object.prototype.hasOwnProperty.call(parseCondition, 'decimal_separator')) {
      parseCondition.decimal_separator = decimalSeparator;
      copiedParseOption = true;
    }
    if (copiedParseOption) condition = parseCondition;
  }
  const readShape = { selector, condition, extract, attrName };
  const readResult = await fsbTriggerSendRefreshPollRead(Number(tabId), readShape);
  if (readResult && readResult.code === 'TRIGGER_PAGE_BLOCKED') {
    return Object.assign({ success: false, errorCode: 'TRIGGER_PAGE_BLOCKED' }, readResult);
  }
  if (readResult && (readResult.code === 'ELEMENT_NOT_FOUND' || readResult.reason === 'element_not_found')) {
    return Object.assign({ success: false, errorCode: 'ELEMENT_NOT_FOUND' }, readResult);
  }
  const value = fsbTriggerReadResultValue(readResult);
  if (!value || typeof value.text !== 'string') {
    return {
      success: false,
      errorCode: 'TRIGGER_READ_FAILED',
      reason: readResult && (readResult.reason || readResult.error || readResult.code)
    };
  }

  const triggerId = fsbTriggerFirstString(safeParams.trigger_id)
    || (typeof crypto !== 'undefined' && crypto && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : ('trigger_' + Date.now().toString(36)));
  const spec = {
    trigger_id: triggerId,
    condition,
    selector,
    baseline: value.text,
    reported_value: value.text,
    target_tab_id: Number(tabId),
    agent_id: ownerContext && ownerContext.agentId,
    ownership_token: ownerContext && ownerContext.ownershipToken,
    watch,
    extract,
    attrName
  };
  const attrs = fsbTriggerCopyReportedAttributes(value.attributes);
  if (attrs) spec.reported_attributes = attrs;
  fsbTriggerCopyIntervalAliases(safeParams, spec);
  // Thread the tool's rearm_on_fire opt-in into the spec; copyArmMetadata
  // (trigger-manager.js) persists it onto the snapshot and the fire path keeps
  // watching instead of terminally disarming. Without this copy every trigger
  // disarmed on first fire regardless of the caller's parameter.
  if (safeParams.rearm_on_fire === true) spec.rearm_on_fire = true;

  const triggerManager = (typeof FsbTriggerManager !== 'undefined') ? FsbTriggerManager : null;
  if (!triggerManager || typeof triggerManager.armTrigger !== 'function') {
    return { success: false, errorCode: 'TRIGGER_MANAGER_UNAVAILABLE', trigger_id: triggerId };
  }

  const armResult = await FsbTriggerManager.armTrigger(spec);
  if (!armResult || armResult.ok === false || armResult.error || armResult.code) {
    return Object.assign({
      success: false,
      errorCode: (armResult && (armResult.code || armResult.error)) || 'TRIGGER_ARM_FAILED',
      trigger_id: triggerId
    }, armResult || {});
  }

  let snapshot = null;
  if (typeof FsbTriggerStore !== 'undefined'
      && FsbTriggerStore
      && typeof FsbTriggerStore.readSnapshot === 'function') {
    snapshot = await FsbTriggerStore.readSnapshot(triggerId);
  }
  if (!snapshot) snapshot = Object.assign({ status: 'armed', armed_at: Date.now() }, spec);

  if (fsbTriggerIsLiveObserveSnapshot(snapshot)) {
    await fsbTriggerStartObserveForSnapshot(snapshot, 'trigger-arm');
  } else if (fsbTriggerIsRefreshPollSnapshot(snapshot)) {
    await fsbTriggerSyncActionIconWatchingForTab(tabId);
    await fsbTriggerSendTabMessage(Number(tabId), {
      action: 'triggerPulseStart',
      selector: snapshot.selector,
      reason: 'trigger-arm'
    });
  }

  return {
    success: true,
    trigger_id: triggerId,
    status: fsbTriggerProjectTriggerStatus(snapshot, Date.now())
  };
}

async function fsbTriggerDispatchToolRequest(toolName, params, context) {
  switch (toolName) {
    case 'trigger':
      return fsbTriggerHandleToolArm(params, context);
    case 'stop_trigger':
      return fsbTriggerHandleToolStop(params, context);
    case 'get_trigger_status':
      return fsbTriggerHandleToolStatus(params, context);
    case 'list_triggers':
      return fsbTriggerHandleToolList(params, context);
    default:
      return { success: false, errorCode: 'TRIGGER_TOOL_UNKNOWN', tool: toolName };
  }
}

globalThis.fsbTriggerMarkTimedOutForMcp = fsbTriggerMarkTimedOutForMcp;
globalThis.fsbTriggerToolHandlersForTest = { fsbTriggerOwnerContext: fsbTriggerOwnerContext, fsbTriggerSnapshotVisibleToContext: fsbTriggerSnapshotVisibleToContext, fsbTriggerProjectTriggerStatus: fsbTriggerProjectTriggerStatus, fsbTriggerProjectTriggerSummary: fsbTriggerProjectTriggerSummary, fsbTriggerValidateToolCondition: fsbTriggerValidateToolCondition, fsbTriggerHandleToolStatus: fsbTriggerHandleToolStatus, fsbTriggerHandleToolList: fsbTriggerHandleToolList, fsbTriggerHandleToolStop: fsbTriggerHandleToolStop, fsbTriggerMarkTimedOutForMcp: fsbTriggerMarkTimedOutForMcp, fsbTriggerHandleToolArm: fsbTriggerHandleToolArm, fsbTriggerDispatchToolRequest: fsbTriggerDispatchToolRequest };

async function fsbTriggerArmLiveObserveForTest(spec) {
  const safeSpec = spec && typeof spec === 'object' ? spec : {};
  if (typeof FsbTriggerLifecycle === 'undefined'
      || !FsbTriggerLifecycle
      || typeof FsbTriggerLifecycle.armTrigger !== 'function') {
    return { ok: false, reason: 'lifecycle_unavailable' };
  }
  const now = typeof safeSpec.now === 'number' ? safeSpec.now : Date.now();
  const triggerId = safeSpec.trigger_id || ('test-live-observe-' + now);
  const ttl = typeof FsbTriggerLifecycle.FSB_TRIGGER_DEFAULT_TTL_MS === 'number'
    ? FsbTriggerLifecycle.FSB_TRIGGER_DEFAULT_TTL_MS
    : 21600000;
  const snapshot = {
    trigger_id: triggerId,
    status: 'armed',
    watch: 'live-observe',
    condition: safeSpec.condition || { kind: 'changed' },
    baseline: safeSpec.baseline == null ? null : safeSpec.baseline,
    last_value: safeSpec.baseline == null ? null : safeSpec.baseline,
    was_satisfied: false,
    selector: safeSpec.selector,
    extract: safeSpec.extract || (safeSpec.condition && safeSpec.condition.extract) || 'text',
    attrName: safeSpec.attrName || (safeSpec.condition && safeSpec.condition.attribute) || null,
    target_tab_id: safeSpec.target_tab_id,
    agent_id: safeSpec.agent_id || 'test-trigger-agent',
    armed_at: now,
    deadline_at: now + ttl,
    alarm_name: FsbTriggerLifecycle.TRIGGER_ALARM_PREFIX + triggerId
  };
  const armed = await FsbTriggerLifecycle.armTrigger(snapshot);
  if (armed && armed.ok !== false) {
    await fsbTriggerStartObserveForSnapshot(snapshot, 'test-arm');
  }
  return Object.assign({ snapshot }, armed || {});
}

globalThis.fsbTriggerArmLiveObserveForTest = fsbTriggerArmLiveObserveForTest;
globalThis.fsbTriggerHandleRefreshPollForTest = fsbTriggerHandleRefreshPollAlarm;
