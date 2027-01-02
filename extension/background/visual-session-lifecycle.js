async function updateMcpVisualSessionProgress(sessionToken, message) {
  const manager = getMcpVisualSessionManager();
  if (isMcpVisualSessionFinalizing(sessionToken)) {
    return null;
  }

  const now = Date.now();
  const updatedSession = manager.updateSession(sessionToken, {
    detail: message,
    lastUpdateAt: now,
    phase: 'acting',
    lifecycle: 'running',
    statusText: message,
    taskSummary: '',
    result: '',
    reason: '',
    display: null,
    progress: null,
    animatedHighlights: true,
    finalClearAt: null,
    finalClearReason: '',
  });
  if (!updatedSession) {
    return null;
  }

  await persistMcpVisualSessionRecord(updatedSession);
  await sendSessionStatus(updatedSession.tabId, buildMcpVisualSessionStatus(updatedSession));

  return updatedSession;
}

async function finalizeMcpVisualSession(sessionToken, options = {}) {
  const manager = getMcpVisualSessionManager();
  if (isMcpVisualSessionFinalizing(sessionToken)) {
    return null;
  }

  const currentSession = manager.getSession(sessionToken);
  if (!currentSession) {
    return null;
  }

  const result = options.result === 'partial'
    ? 'partial'
    : (options.result === 'error' ? 'error' : 'success');
  const summary = String(options.summary || '').trim();
  const blocker = String(options.blocker || '').trim();
  const nextStep = String(options.nextStep || '').trim();
  const reason = String(options.reason || '').trim();
  const now = Date.now();

  let statusText = summary || currentSession.detail || currentSession.task;
  let taskSummary = summary || currentSession.task;
  let phase = result === 'error' ? 'error' : 'complete';
  let display = null;
  let progress = null;

  if (result === 'success') {
    statusText = summary || 'Task completed';
    display = {
      title: taskSummary,
      subtitle: currentSession.task && currentSession.task !== taskSummary ? currentSession.task : 'Completed',
      detail: 'Task completed',
    };
  } else if (result === 'partial') {
    statusText = blocker || summary || 'Task partially completed';
    display = {
      title: taskSummary,
      subtitle: blocker || 'External blocker',
      detail: nextStep || reason || 'Manual follow-up required',
    };
    progress = { mode: 'indeterminate', label: 'Partial' };
  } else {
    statusText = reason || 'Task ended with an error';
    taskSummary = currentSession.task;
    display = {
      title: currentSession.task,
      subtitle: 'Task failed',
      detail: reason || 'Task ended with an error',
    };
    progress = { mode: 'indeterminate', label: 'Error' };
  }

  const clearReason = result === 'success'
    ? 'complete'
    : (result === 'partial' ? (reason || 'partial') : (reason || 'error'));
  const finalClearAt = now + getMcpVisualSessionFinalClearDelayMs();

  const finalizedSession = manager.updateSession(sessionToken, {
    detail: statusText,
    lastUpdateAt: now,
    phase,
    lifecycle: 'final',
    result,
    statusText,
    taskSummary,
    reason: reason || '',
    display: display || null,
    progress: progress || null,
    animatedHighlights: false,
    finalClearAt,
    finalClearReason: clearReason,
  });
  if (!finalizedSession) {
    return null;
  }

  await persistMcpVisualSessionRecord(finalizedSession);
  await sendSessionStatus(finalizedSession.tabId, buildMcpVisualSessionStatus(finalizedSession));
  const clearsAfterMs = scheduleMcpVisualSessionClear(finalizedSession.sessionToken, {
    reason: clearReason,
    delayMs: Math.max(0, finalClearAt - now),
  });

  return {
    session: finalizedSession,
    clearsAfterMs,
  };
}

async function handleMcpVisualSessionTaskStatus(request, sender, sendResponse) {
  try {
    const tool = String(request?.tool || '').trim();
    const sessionToken = String(request?.sessionToken || request?.session_token || '').trim();
    if (!sessionToken) {
      sendResponse({
        success: false,
        errorCode: 'mcp_route_invalid_params',
        error: `${tool || 'visual-session task status'} requires sessionToken`,
      });
      return true;
    }

    if (tool === 'report_progress') {
      const message = String(request?.message || '').trim();
      if (!message) {
        sendResponse({
          success: false,
          errorCode: 'mcp_route_invalid_params',
          error: 'report_progress requires message',
        });
        return true;
      }

      const updatedSession = await updateMcpVisualSessionProgress(sessionToken, message);
      if (!updatedSession) {
        sendResponse(buildMcpVisualSessionNotFoundError(sessionToken));
        return true;
      }

      sendResponse({
        success: true,
        tool: 'report_progress',
        hadEffect: true,
        message,
        sessionToken: updatedSession.sessionToken,
        version: updatedSession.version,
        clientLabel: updatedSession.clientLabel,
        tabId: updatedSession.tabId,
      });
      return true;
    }

    if (tool === 'complete_task') {
      const summary = String(request?.summary || '').trim();
      if (!summary) {
        sendResponse({
          success: false,
          errorCode: 'mcp_route_invalid_params',
          error: 'complete_task requires summary',
        });
        return true;
      }

      const finalized = await finalizeMcpVisualSession(sessionToken, {
        result: 'success',
        summary,
      });
      if (!finalized?.session) {
        sendResponse(buildMcpVisualSessionNotFoundError(sessionToken));
        return true;
      }

      sendResponse({
        success: true,
        tool: 'complete_task',
        status: 'completed',
        hadEffect: true,
        summary,
        sessionToken: finalized.session.sessionToken,
        version: finalized.session.version,
        clientLabel: finalized.session.clientLabel,
        tabId: finalized.session.tabId,
        clearsAfterMs: finalized.clearsAfterMs,
      });
      return true;
    }

    if (tool === 'partial_task') {
      const summary = String(request?.summary || '').trim();
      const blocker = String(request?.blocker || '').trim();
      const nextStep = String(request?.nextStep || request?.next_step || '').trim();
      const reason = String(request?.reason || '').trim();
      if (!summary || !blocker) {
        sendResponse({
          success: false,
          errorCode: 'mcp_route_invalid_params',
          error: 'partial_task requires summary and blocker',
        });
        return true;
      }

      const finalized = await finalizeMcpVisualSession(sessionToken, {
        result: 'partial',
        summary,
        blocker,
        nextStep,
        reason,
      });
      if (!finalized?.session) {
        sendResponse(buildMcpVisualSessionNotFoundError(sessionToken));
        return true;
      }

      sendResponse({
        success: true,
        tool: 'partial_task',
        status: 'partial',
        hadEffect: true,
        summary,
        blocker,
        ...(nextStep ? { nextStep } : {}),
        ...(reason ? { reason } : {}),
        sessionToken: finalized.session.sessionToken,
        version: finalized.session.version,
        clientLabel: finalized.session.clientLabel,
        tabId: finalized.session.tabId,
        clearsAfterMs: finalized.clearsAfterMs,
      });
      return true;
    }

    if (tool === 'fail_task') {
      const reason = String(request?.reason || '').trim();
      if (!reason) {
        sendResponse({
          success: false,
          errorCode: 'mcp_route_invalid_params',
          error: 'fail_task requires reason',
        });
        return true;
      }

      const finalized = await finalizeMcpVisualSession(sessionToken, {
        result: 'error',
        reason,
      });
      if (!finalized?.session) {
        sendResponse(buildMcpVisualSessionNotFoundError(sessionToken));
        return true;
      }

      sendResponse({
        success: false,
        tool: 'fail_task',
        status: 'failed',
        hadEffect: true,
        error: reason,
        reason,
        sessionToken: finalized.session.sessionToken,
        version: finalized.session.version,
        clientLabel: finalized.session.clientLabel,
        tabId: finalized.session.tabId,
        clearsAfterMs: finalized.clearsAfterMs,
      });
      return true;
    }

    sendResponse({
      success: false,
      errorCode: 'mcp_route_invalid_params',
      error: `Unsupported visual-session task status tool: ${tool || 'unknown'}`,
    });
  } catch (error) {
    sendResponse({
      success: false,
      error: error.message || String(error),
    });
  }
  return true;
}

async function handleStartMcpVisualSession(request, sender, sendResponse) {
  try {
    const manager = getMcpVisualSessionManager();
    const tabId = Number.isFinite(request?.tabId)
      ? Number(request.tabId)
      : (Number.isFinite(sender?.tab?.id) ? Number(sender.tab.id) : null);

    if (!Number.isFinite(tabId) || tabId <= 0) {
      sendResponse({
        success: false,
        errorCode: 'no_active_tab',
        error: 'No active tab available for visual session',
      });
      return true;
    }

    const clientLabel = normalizeMcpVisualClientLabel(request?.clientLabel);
    if (!clientLabel) {
      sendResponse({
        success: false,
        errorCode: 'invalid_client_label',
        error: 'Unapproved MCP client label',
        clientLabel: request?.clientLabel || null,
        allowedClients: getAllowedMcpVisualClientLabels(),
      });
      return true;
    }

    const task = String(request?.task || '').trim();
    if (!task) {
      sendResponse({
        success: false,
        errorCode: 'mcp_route_invalid_params',
        error: 'start_visual_session requires task',
      });
      return true;
    }

    let tab = null;
    try {
      tab = await chrome.tabs.get(tabId);
    } catch (_) {
      tab = null;
    }

    const tabUrl = tab?.url || '';
    if (isRestrictedURL(tabUrl)) {
      sendResponse({
        success: false,
        errorCode: 'restricted_active_tab',
        error: 'Active tab is restricted',
        currentUrl: tabUrl,
        pageType: typeof getPageTypeDescriptionForMcp === 'function'
          ? getPageTypeDescriptionForMcp(tabUrl)
          : 'Restricted page',
        tool: 'start_visual_session',
        validRecoveryTools: ['navigate', 'open_tab', 'switch_tab', 'list_tabs'],
      });
      return true;
    }

    if (findActiveAutomationSessionForTab(tabId)) {
      sendResponse({
        success: false,
        errorCode: 'visual_surface_busy',
        error: 'FSB automation already owns the active visual surface on this tab',
        tabId,
      });
      return true;
    }

    const started = manager.startSession({
      clientLabel,
      tabId,
      task,
      detail: request?.detail,
      // Phase 240 D-09: thread agentId so the cross-agent reject /
      // same-agent resume branch in McpVisualSessionManager.startSession
      // fires on production dispatch (not just direct unit-test calls).
      agentId: typeof request?.agentId === 'string' && request.agentId ? request.agentId : null,
    });
    if (!started?.session) {
      sendResponse({
        success: false,
        errorCode: started?.errorCode || 'action_rejected',
        error: 'Failed to start MCP visual session',
        clientLabel,
      });
      return true;
    }

    if (started.replacedSession?.sessionToken) {
      clearPendingMcpVisualSessionFinalization(started.replacedSession.sessionToken);
      await removePersistedMcpVisualSessionRecord(started.replacedSession.sessionToken);
    }

    const startedSession = manager.updateSession(started.session.sessionToken, {
      lastUpdateAt: Date.now(),
      phase: 'planning',
      lifecycle: 'running',
      statusText: request?.detail || 'Ready to begin',
      taskSummary: '',
      result: '',
      reason: '',
      display: null,
      progress: null,
      animatedHighlights: true,
      finalClearAt: null,
      finalClearReason: '',
    }) || started.session;

    await persistMcpVisualSessionRecord(startedSession);
    await sendSessionStatus(tabId, buildMcpVisualSessionStatus(startedSession));

    sendResponse({
      success: true,
      sessionToken: startedSession.sessionToken,
      clientLabel: startedSession.clientLabel,
      tabId: startedSession.tabId,
    });
  } catch (error) {
    sendResponse({
      success: false,
      error: error.message || String(error),
    });
  }
  return true;
}

async function handleEndMcpVisualSession(request, sender, sendResponse) {
  try {
    const sessionToken = String(request?.sessionToken || request?.session_token || '').trim();
    if (!sessionToken) {
      sendResponse({
        success: false,
        errorCode: 'mcp_route_invalid_params',
        error: 'end_visual_session requires sessionToken',
      });
      return true;
    }

    clearPendingMcpVisualSessionFinalization(sessionToken);

    const clearedSession = await clearMcpVisualSession(sessionToken, {
      reason: request?.reason,
    });

    if (!clearedSession) {
      sendResponse({
        success: true,
        sessionToken,
        cleared: false,
        ignored: true,
      });
      return true;
    }

    sendResponse({
      success: true,
      sessionToken: clearedSession.sessionToken,
      cleared: true,
      tabId: clearedSession.tabId,
    });
  } catch (error) {
    sendResponse({
      success: false,
      error: error.message || String(error),
    });
  }
  return true;
}

if (typeof globalThis !== 'undefined') {
  globalThis.handleStartMcpVisualSession = handleStartMcpVisualSession;
  globalThis.handleEndMcpVisualSession = handleEndMcpVisualSession;
  globalThis.handleMcpVisualSessionTaskStatus = handleMcpVisualSessionTaskStatus;
  globalThis.resolveMcpVisualSessionTabId = resolveMcpVisualSessionTabId;
}
