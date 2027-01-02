function getMcpVisualSessionManager() {
  if (!mcpVisualSessionManager) {
    throw new Error('MCP visual session manager unavailable');
  }
  return mcpVisualSessionManager;
}

function resolveMcpVisualSessionTabId(sessionToken) {
  const token = String(sessionToken || '').trim();
  if (!token) return null;
  const session = getMcpVisualSessionManager().getSession(token);
  return session && Number.isFinite(session.tabId) && session.tabId > 0
    ? Number(session.tabId)
    : null;
}

function getMcpVisualSessionFinalClearDelayMs() {
  const delay = Number(MCP_VISUAL_SESSION_FINAL_CLEAR_DELAY_MS);
  return Number.isFinite(delay) && delay > 0 ? delay : 3200;
}

function clearPendingMcpVisualSessionFinalization(sessionToken) {
  const token = String(sessionToken || '').trim();
  if (!token) return false;
  const pending = mcpVisualSessionFinalizationTimers.get(token);
  if (!pending) return false;
  clearTimeout(pending.timerId);
  mcpVisualSessionFinalizationTimers.delete(token);
  return true;
}

function isMcpVisualSessionFinalizing(sessionToken) {
  const token = String(sessionToken || '').trim();
  return !!token && mcpVisualSessionFinalizationTimers.has(token);
}

function buildMcpVisualSessionNotFoundError(sessionToken) {
  return {
    success: false,
    errorCode: 'visual_session_not_found',
    error: 'The visual-session token does not match an active client-owned visual session',
    sessionToken: sessionToken || null,
  };
}

function isContentSurfaceReadyForTab(tabId) {
  if (!Number.isFinite(tabId) || tabId <= 0) return false;
  const portInfo = contentScriptPorts.get(tabId);
  if (portInfo && Date.now() - portInfo.lastHeartbeat < 10000) {
    return true;
  }
  const readyStatus = contentScriptReadyStatus.get(tabId);
  return !!(readyStatus && readyStatus.ready);
}

async function readPersistedMcpVisualSessions() {
  try {
    const stored = await chrome.storage.session.get([MCP_VISUAL_SESSION_STORAGE_KEY]);
    const records = stored?.[MCP_VISUAL_SESSION_STORAGE_KEY];
    return records && typeof records === 'object' ? records : {};
  } catch (error) {
    automationLogger.warn('Failed to read persisted MCP visual sessions', {
      error: error?.message || String(error),
    });
    return {};
  }
}

async function writePersistedMcpVisualSessions(records) {
  try {
    const nextRecords = records && typeof records === 'object' ? records : {};
    if (Object.keys(nextRecords).length === 0) {
      await chrome.storage.session.remove(MCP_VISUAL_SESSION_STORAGE_KEY);
      return;
    }
    await chrome.storage.session.set({
      [MCP_VISUAL_SESSION_STORAGE_KEY]: nextRecords,
    });
  } catch (error) {
    automationLogger.warn('Failed to write persisted MCP visual sessions', {
      error: error?.message || String(error),
    });
  }
}

async function persistMcpVisualSessionRecord(session) {
  const record = serializeMcpVisualSessionRecord(session);
  if (!record?.sessionToken) return null;
  const records = await readPersistedMcpVisualSessions();
  records[record.sessionToken] = record;
  await writePersistedMcpVisualSessions(records);
  return record;
}

async function removePersistedMcpVisualSessionRecord(sessionToken) {
  const token = String(sessionToken || '').trim();
  if (!token) return false;
  const records = await readPersistedMcpVisualSessions();
  if (!Object.prototype.hasOwnProperty.call(records, token)) {
    return false;
  }
  delete records[token];
  await writePersistedMcpVisualSessions(records);
  return true;
}

async function clearMcpVisualSession(sessionToken, options = {}) {
  const manager = getMcpVisualSessionManager();
  if (!options.skipTimerCancel) {
    clearPendingMcpVisualSessionFinalization(sessionToken);
  }

  const clearedSession = manager.endSession(sessionToken, {
    reason: options.reason,
    lastUpdateAt: options.lastUpdateAt,
  });
  if (!clearedSession) {
    await removePersistedMcpVisualSessionRecord(sessionToken);
    return null;
  }

  await removePersistedMcpVisualSessionRecord(clearedSession.sessionToken);

  if (!options.skipStatusBroadcast) {
    await sendSessionStatus(
      clearedSession.tabId,
      buildMcpVisualSessionClearStatus(clearedSession, {
        reason: options.reason,
      }),
    );
  }

  return clearedSession;
}

function scheduleMcpVisualSessionClear(sessionToken, options = {}) {
  const token = String(sessionToken || '').trim();
  if (!token) return 0;

  clearPendingMcpVisualSessionFinalization(token);

  const requestedDelayMs = Number(options.delayMs);
  const delayMs = Number.isFinite(requestedDelayMs) && requestedDelayMs >= 0
    ? requestedDelayMs
    : getMcpVisualSessionFinalClearDelayMs();
  const timerId = setTimeout(async () => {
    mcpVisualSessionFinalizationTimers.delete(token);
    try {
      await clearMcpVisualSession(token, {
        reason: options.reason,
        skipTimerCancel: true,
      });
    } catch (error) {
      automationLogger.debug('MCP visual-session clear failed', {
        sessionToken: token,
        error: error?.message || String(error),
      });
    }
  }, delayMs);

  mcpVisualSessionFinalizationTimers.set(token, {
    timerId,
    reason: options.reason || 'ended',
    scheduledAt: Date.now(),
    clearAt: Date.now() + delayMs,
  });

  return delayMs;
}

async function replayMcpVisualSessionForTab(tabId, options = {}) {
  if (!Number.isFinite(tabId) || tabId <= 0) return null;

  const manager = getMcpVisualSessionManager();
  const sessionToken = manager.getTokenForTab(tabId);
  if (!sessionToken) return null;

  const session = manager.getSession(sessionToken);
  if (!session) {
    await removePersistedMcpVisualSessionRecord(sessionToken);
    return null;
  }

  const replayPlan = planMcpVisualSessionReplay(session, {
    now: Number.isFinite(options.now) ? options.now : Date.now(),
  });
  if (replayPlan.action === 'clear') {
    await clearMcpVisualSession(sessionToken, {
      reason: replayPlan.reason,
      lastUpdateAt: Number.isFinite(options.now) ? options.now : Date.now(),
    });
    return {
      cleared: true,
      reason: replayPlan.reason,
      sessionToken,
    };
  }

  if (replayPlan.mode === 'final' && !isMcpVisualSessionFinalizing(sessionToken)) {
    scheduleMcpVisualSessionClear(sessionToken, {
      reason: session.finalClearReason || session.reason || 'complete',
      delayMs: replayPlan.clearAfterMs,
    });
  }

  await sendSessionStatus(tabId, replayPlan.status);
  return {
    replayed: true,
    mode: replayPlan.mode,
    sessionToken,
    version: replayPlan.session?.version || session.version,
  };
}

function hasExplicitMcpVisualSession(tabId) {
  try {
    return !!getMcpVisualSessionManager().getTokenForTab(tabId);
  } catch (_error) {
    return false;
  }
}

// Implicit (visual_reason/client) sessions broadcast once, at tick time. A tick
// recorded by open_tab or navigate lands before the destination page has a
// content script, so without a replay the overlay stays dark until the next
// action. An explicit start_visual_session session on the same tab wins.
function replayMcpVisualLifecycleForTab(tabId) {
  if (hasExplicitMcpVisualSession(tabId)) return Promise.resolve(null);
  if (typeof MCPVisualSessionLifecycleUtils === 'undefined'
      || typeof MCPVisualSessionLifecycleUtils.replayVisualSessionLifecycleForTab !== 'function') {
    return Promise.resolve(null);
  }
  return MCPVisualSessionLifecycleUtils.replayVisualSessionLifecycleForTab(tabId);
}

async function restorePersistedMcpVisualSessions() {
  if (!mcpVisualSessionManager) return;

  const manager = getMcpVisualSessionManager();
  const now = Date.now();
  const storedRecords = await readPersistedMcpVisualSessions();
  const nextRecords = {};
  const entries = Object.values(storedRecords).sort((left, right) => {
    const leftTime = Number(left?.lastUpdateAt) || 0;
    const rightTime = Number(right?.lastUpdateAt) || 0;
    return leftTime - rightTime;
  });

  for (const rawRecord of entries) {
    const replayPlan = planMcpVisualSessionReplay(rawRecord, { now });
    const rawToken = String(rawRecord?.sessionToken || '').trim();

    if (replayPlan.action !== 'replay' || !replayPlan.session?.sessionToken) {
      await clearMcpVisualSession(rawToken || replayPlan.session?.sessionToken, {
        reason: replayPlan.reason || 'timeout',
        lastUpdateAt: now,
        skipStatusBroadcast: true,
      });
      continue;
    }

    const restored = manager.restoreSession(replayPlan.session);
    if (!restored?.session) continue;

    if (restored.replacedSession?.sessionToken) {
      clearPendingMcpVisualSessionFinalization(restored.replacedSession.sessionToken);
      delete nextRecords[restored.replacedSession.sessionToken];
    }

    nextRecords[restored.session.sessionToken] = serializeMcpVisualSessionRecord(restored.session);

    if (replayPlan.mode === 'final') {
      scheduleMcpVisualSessionClear(restored.session.sessionToken, {
        reason: restored.session.finalClearReason || restored.session.reason || 'complete',
        delayMs: replayPlan.clearAfterMs,
      });
    }

    if (isContentSurfaceReadyForTab(restored.session.tabId)) {
      await replayMcpVisualSessionForTab(restored.session.tabId, { now });
    }
  }

  await writePersistedMcpVisualSessions(nextRecords);
  automationLogger.debug('MCP visual sessions restored', {
    count: Object.keys(nextRecords).length,
  });
}
