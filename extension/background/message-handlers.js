// What the message router in background.js does for the longer actions: one
// function per action, named after it. The router stays the list of the actions
// the worker accepts, and hands each of these the same three arguments.
//
// What a function returns, the router returns. One that replies later returns true
// at once, which keeps the reply channel open, so none of them may be async.

function fsbOnEnsureLegacyAgent(request, sender, sendResponse) {
  // Phase 240 D-02: FSB's own surfaces (headsup, autopilot) use a constant
  // agentId via the registry's getOrRegisterLegacyAgent, which mints the
  // agent if missing or returns the existing record. The registry accepts
  // only those two names (T-240-04 mitigation).
  const surface = (request && typeof request.surface === 'string') ? request.surface : null;
  if (!globalThis.fsbAgentRegistryInstance) {
    sendResponse({ success: false, error: 'agent_registry_not_initialized' });
    return true;
  }
  globalThis.fsbAgentRegistryInstance.getOrRegisterLegacyAgent(surface)
    .then((result) => {
      if (result && result.error) {
        sendResponse({ success: false, error: result.error, surface: result.surface || surface });
        return;
      }
      sendResponse({
        success: true,
        agentId: result.agentId,
        ownershipToken: (result && result.ownershipToken) || null
      });
    })
    .catch((err) => {
      sendResponse({ success: false, error: (err && err.message) || String(err) });
    });
  return true; // async response
}

function fsbOnGetMcpClients(request, sender, sendResponse) {
  (async () => {
    try {
      const result = await fsbReadCachedMcpClients();
      sendResponse({
        success: true,
        clients: result.clients,
        refreshOutcome: result.refreshOutcome,
        compatibilityExpiresAt: result.compatibilityExpiresAt
      });
    } catch (_error) {
      sendResponse({ success: false, error: 'mcp_client_inventory_unavailable' });
    }
  })();
  return true;
}

function fsbOnRefreshMcpCompatibility(request, sender, sendResponse) {
  let exactRequest = false;
  try {
    const keys = Reflect.ownKeys(request);
    const action = Object.getOwnPropertyDescriptor(request, 'action');
    exactRequest = keys.length === 1
      && keys[0] === 'action'
      && action
      && action.enumerable
      && Object.prototype.hasOwnProperty.call(action, 'value')
      && action.value === 'refreshMcpCompatibility';
  } catch (_error) { /* reject malformed runtime input below */ }
  if (!exactRequest) {
    sendResponse({ success: false, error: 'mcp_client_inventory_unavailable' });
    return false;
  }
  (async () => {
    try {
      const result = await fsbRefreshMcpCompatibility();
      sendResponse({
        success: true,
        clients: result.clients,
        refreshOutcome: result.refreshOutcome,
        compatibilityExpiresAt: result.compatibilityExpiresAt
      });
    } catch (_error) {
      sendResponse({ success: false, error: 'mcp_client_inventory_unavailable' });
    }
  })();
  return true;
}

function fsbOnReloadMcpBridgePairing(request, sender, sendResponse) {
  // Pairing credentials cross only from the trusted options page directly
  // into chrome.storage.session. Runtime messages carry no secret data.
  const forbiddenPairingFields = ['pairingCode', 'secret', 'token'];
  if (forbiddenPairingFields.some((field) => Object.prototype.hasOwnProperty.call(request, field))) {
    sendResponse({ success: false, errorCode: 'pairing_secret_in_runtime_message' });
    return false;
  }
  if (!mcpBridgeClient || typeof mcpBridgeClient.reloadPairingAndReconnect !== 'function') {
    sendResponse({ success: false, errorCode: 'mcp_bridge_pairing_reload_unavailable' });
    return false;
  }
  (async () => {
    try {
      const result = await mcpBridgeClient.reloadPairingAndReconnect();
      sendResponse({
        success: true,
        pairingStatus: result && result.pairingStatus
          ? result.pairingStatus
          : mcpBridgeClient.getState().pairingStatus
      });
    } catch (error) {
      sendResponse({
        success: false,
        errorCode: error && typeof error.code === 'string'
          ? error.code
          : 'mcp_bridge_pairing_reload_failed'
      });
    }
  })();
  return true;
}

function fsbOnContentScriptReady(request, sender, sendResponse) {
  // Content script signals it's ready and message listener is registered
  debugLog('[FSB Background] contentScriptReady received', { tab: sender.tab?.id, frame: sender.frameId });
  const tabId = sender.tab?.id;
  const frameId = sender.frameId;
  if (tabId) {
    // Only track main frame (frameId: 0) readiness for health checks
    // Iframe signals are logged but don't mark the tab as ready
    if (frameId === 0) {
      contentScriptReadyStatus.set(tabId, {
        ready: true,
        timestamp: Date.now(),
        url: request.url || sender.url,
        frameId: frameId
      });
      contentScriptAbsentTabs.delete(tabId);
      debugLog('[FSB Background] Tab marked as ready:', tabId);
      automationLogger.logInit('content_script', 'ready', { tabId, frameId, readyState: request.readyState, retry: request.retry || false });
      replayMcpVisualSessionForTab(tabId, { now: Date.now(), source: 'contentScriptReady' })
        .then((replayed) => replayed || replayMcpVisualLifecycleForTab(tabId))
        .catch((error) => {
          automationLogger.debug('MCP visual-session replay on contentScriptReady failed', {
            tabId,
            error: error?.message || String(error),
          });
        });
        globalThis.fsbHeadsUp.restore(tabId).catch(() => {});
    } else {
      debugLog('[FSB Background] Iframe ready ignored, frame:', frameId);
      automationLogger.debug('Iframe content script ready (ignored)', { tabId, frameId });
    }
  }
  sendResponse({ success: true });
  return;
}

function fsbOnContentScriptConfirmation(request, sender, sendResponse) {
  // Content script sends confirmation ping to verify bidirectional communication
  const confirmTabId = sender.tab?.id;
  const confirmFrameId = sender.frameId;
  if (confirmTabId) {
    // Only track main frame confirmations
    if (confirmFrameId === 0) {
      const existingStatus = contentScriptReadyStatus.get(confirmTabId);
      if (existingStatus) {
        existingStatus.confirmed = true;
        existingStatus.confirmTimestamp = Date.now();
        contentScriptReadyStatus.set(confirmTabId, existingStatus);
      }
      automationLogger.logComm(null, 'receive', 'confirmation', true, { tabId: confirmTabId, frameId: confirmFrameId });
    }
    // Silently ignore iframe confirmations
  }
  sendResponse({ success: true });
  return;
}

function fsbOnSpaNavigation(request, sender, sendResponse) {
  // Content script detected SPA navigation (Google, etc.)
  const spaTabId = sender.tab?.id;
  if (spaTabId) {
    const status = contentScriptReadyStatus.get(spaTabId);
    if (status) {
      status.url = request.url;
      status.lastSpaNav = Date.now();
    }
    automationLogger.logComm(null, 'receive', 'spa_navigation', true, {
      tabId: spaTabId,
      url: request.url,
      method: request.method
    });
  }
  sendResponse({ success: true });
  return;
}

function fsbOnContentScriptError(request, sender, sendResponse) {
  // Content script encountered an error during initialization
  automationLogger.logInit('content_script', 'failed', {
    tabId: sender.tab?.id,
    url: request.url,
    error: request.error,
    stack: request.stack,
    filename: request.filename,
    lineno: request.lineno,
    colno: request.colno
  });
  sendResponse({ success: true });
  return;
}

function fsbOnDeleteSessionHistory(request, sender, sendResponse) {
  const sessionId = typeof request.sessionId === 'string' ? request.sessionId.trim() : '';
  if (!sessionId) {
    sendResponse({ success: false, error: 'Session ID is required' });
    return;
  }
  (async () => {
    try {
      const isJournalSession = globalThis.FsbMcpLatticeJournal &&
        typeof globalThis.FsbMcpLatticeJournal.hasSession === 'function' &&
        await globalThis.FsbMcpLatticeJournal.hasSession(sessionId);
      const deleted = isJournalSession
        ? await globalThis.FsbMcpLatticeJournal.deleteSession(sessionId)
        : await automationLogger.deleteSession(sessionId);
      // Its page recording goes with it.
      if (deleted && globalThis.FsbPageRecorderHost) {
        globalThis.FsbPageRecorderHost.onHistoryDeleted([sessionId]);
      }
      sendResponse(deleted
        ? { success: true }
        : { success: false, error: 'Failed to delete session history' });
    } catch (error) {
      sendResponse({ success: false, error: error?.message || 'Failed to delete session history' });
    }
  })();
  return true;
}

function fsbOnClearSessionHistory(request, sender, sendResponse) {
  (async () => {
    try {
      if (globalThis.FsbMcpLatticeJournal &&
          typeof globalThis.FsbMcpLatticeJournal.clearSessions === 'function') {
        await globalThis.FsbMcpLatticeJournal.clearSessions();
      }
      const cleared = await automationLogger.clearAllSessions();
      if (cleared && globalThis.FsbPageRecorderHost) globalThis.FsbPageRecorderHost.onHistoryCleared();
      sendResponse(cleared
        ? { success: true }
        : { success: false, error: 'Failed to clear session history' });
    } catch (error) {
      sendResponse({ success: false, error: error?.message || 'Failed to clear session history' });
    }
  })();
  return true;
}

function fsbOnGetSessionReplayData(request, sender, sendResponse) {
  // Get structured replay data for session visualization
  (async () => {
    try {
      const isJournalSession = globalThis.FsbMcpLatticeJournal &&
        typeof globalThis.FsbMcpLatticeJournal.hasSession === 'function' &&
        await globalThis.FsbMcpLatticeJournal.hasSession(request.sessionId);
      const replay = isJournalSession && typeof globalThis.FsbMcpLatticeJournal.getReplayData === 'function'
        ? await globalThis.FsbMcpLatticeJournal.getReplayData(request.sessionId)
        : await automationLogger.getReplayData(request.sessionId);
      sendResponse({ replay });
    } catch (error) {
      sendResponse({ replay: null, error: error.message });
    }
  })();
  return true; // Will respond asynchronously
}

function fsbOnExportSessionHumanReadable(request, sender, sendResponse) {
  // Export session as human-readable text report
  (async () => {
    try {
      const isJournalSession = globalThis.FsbMcpLatticeJournal &&
        typeof globalThis.FsbMcpLatticeJournal.hasSession === 'function' &&
        await globalThis.FsbMcpLatticeJournal.hasSession(request.sessionId);
      const text = isJournalSession && typeof globalThis.FsbMcpLatticeJournal.exportHumanReadable === 'function'
        ? await globalThis.FsbMcpLatticeJournal.exportHumanReadable(request.sessionId)
        : await automationLogger.exportHumanReadable(request.sessionId);
      sendResponse({ text });
    } catch (error) {
      sendResponse({ text: null, error: error.message });
    }
  })();
  return true; // Will respond asynchronously
}

function fsbOnGetSessionDetail(request, sender, sendResponse) {
  (async () => {
    try {
      const journal = globalThis.FsbMcpLatticeJournal;
      const detail = journal && typeof journal.getSessionDetail === 'function'
        ? await journal.getSessionDetail({
          sessionId: request.sessionId,
          afterSequence: request.afterSequence,
          limit: request.limit
        })
        : null;
      if (detail) {
        sendResponse({ success: true, ...detail });
        return;
      }
      const session = await automationLogger.loadSession(request.sessionId);
      sendResponse(session
        ? { success: true, session, events: [], nextSequence: null, hasMore: false, legacy: true }
        : { success: false, error: 'Session not found' });
    } catch (error) {
      sendResponse({ success: false, error: error?.message || 'Failed to load session detail' });
    }
  })();
  return true;
}

function fsbOnReadSessionArtifact(request, sender, sendResponse) {
  (async () => {
    try {
      const artifact = globalThis.FsbMcpLatticeJournal &&
        typeof globalThis.FsbMcpLatticeJournal.readSessionArtifact === 'function'
        ? await globalThis.FsbMcpLatticeJournal.readSessionArtifact({
          sessionId: request.sessionId,
          artifactId: request.artifactId,
          offset: request.offset,
          limit: request.limit
        })
        : null;
      sendResponse(artifact
        ? { success: true, artifact }
        : { success: false, error: 'Session artifact not found' });
    } catch (error) {
      sendResponse({ success: false, error: error?.message || 'Failed to read session artifact' });
    }
  })();
  return true;
}
