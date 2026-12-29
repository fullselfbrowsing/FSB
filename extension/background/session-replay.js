const FSB_REPLAY_CHECKPOINT_KIND = 'fsb-lattice-replay-checkpoint/v1';
const FSB_REPLAY_TAB_LOAD_TIMEOUT_MS = 30000;
const FSB_PENDING_MCP_REPLAY_KEY = 'fsbPendingMcpReplayApprovals';
const FSB_MCP_REPLAY_APPROVAL_TTL_MS = 10 * 60 * 1000;
const FSB_REPLAY_TERMINAL_STATUSES = new Set(['replay_completed', 'replay_failed', 'replay_stopped']);
const FSB_REPLAY_LEAD_IN_MS = 750;
const FSB_REPLAY_TAIL_MS = 750;
const FSB_REPLAY_MAX_RECORDED_GAP_MS = 30000;
const FSB_REPLAY_CHECKPOINT_CATALOG_KEY = 'fsbLatticeReplayCheckpointRunsV2';
const FSB_REPLAY_SEEK_EPSILON_MS = 250;
const FSB_REPLAY_SPEEDS = Object.freeze([0.5, 1, 2, 4, 8]);
let fsbReplayStartPending = false;
let fsbPendingMcpReplayApprovalTail = Promise.resolve();
const FSB_REPLAY_LEGACY_TOOL_MAP = Object.freeze({
  rightClick: 'right_click',
  doubleClick: 'double_click',
  type: 'type_text',
  clearInput: 'clear_input',
  pressEnter: 'press_enter',
  keyPress: 'press_key',
  selectOption: 'select_option',
  toggleCheckbox: 'check_box',
  searchGoogle: 'search',
  siteSearch: 'search',
  goBack: 'go_back',
  goForward: 'go_forward',
  waitForElement: 'wait_for_element',
  dragdrop: 'drag_drop',
  dropfile: 'drop_file'
});

function getReplayDelay(tool) {
  const normalized = FSB_REPLAY_LEGACY_TOOL_MAP[tool] || tool;
  if (['navigate', 'search', 'go_back', 'go_forward', 'mcp:go-back'].includes(normalized)) return 1500;
  if (['click', 'double_click', 'right_click', 'click_at', 'double_click_at'].includes(normalized)) return 500;
  if (['type_text', 'press_key', 'press_enter', 'insert_text'].includes(normalized)) return 300;
  return 200;
}

function fsbReplayActionLabel(step) {
  const normalized = FSB_REPLAY_LEGACY_TOOL_MAP[step?.tool] || step?.tool;
  const statusTool = {
    type_text: 'type',
    press_enter: 'pressEnter',
    press_key: 'keyPress',
    select_option: 'selectOption',
    check_box: 'toggleCheckbox',
    clear_input: 'clearInput',
    wait_for_element: 'waitForElement',
    double_click: 'doubleClick',
    right_click: 'rightClick',
    go_back: 'goBack',
    go_forward: 'goForward',
    move_mouse: 'moveMouse',
    open_tab: 'openNewTab',
    switch_tab: 'switchToTab',
    close_tab: 'closeTab',
    get_text: 'getText',
    get_attribute: 'getAttribute'
  }[normalized] || normalized;
  const status = getActionStatus(statusTool, step?.arguments || {});
  if (status !== 'Working') return status;
  const slug = step?.capability?.slug || step?.arguments?.slug;
  return slug ? `Calling ${shorten(slug, 40)}` : 'Replaying recorded action';
}

function fsbReplayNormalizeSpeed(value) {
  const speed = Number(value);
  return FSB_REPLAY_SPEEDS.includes(speed) ? speed : 2;
}

function fsbReplayBuildTimeline(steps) {
  const replaySteps = Array.isArray(steps) ? steps : [];
  const offsets = [];
  let elapsed = FSB_REPLAY_LEAD_IN_MS;
  for (let index = 0; index < replaySteps.length; index++) {
    if (index === 0) {
      offsets.push(elapsed);
      continue;
    }
    const previous = replaySteps[index - 1];
    const current = replaySteps[index];
    const recordedGap = Number.isFinite(previous?.timestamp) && Number.isFinite(current?.timestamp)
      ? current.timestamp - previous.timestamp
      : NaN;
    const fallbackGap = getReplayDelay(previous?.tool);
    const gap = Number.isFinite(recordedGap) && recordedGap > 0
      ? Math.min(recordedGap, FSB_REPLAY_MAX_RECORDED_GAP_MS)
      : fallbackGap;
    elapsed += Math.max(1, gap);
    offsets.push(elapsed);
  }
  return {
    offsets,
    durationMs: offsets.length > 0 ? offsets[offsets.length - 1] + FSB_REPLAY_TAIL_MS : 0
  };
}

function fsbReplayPlaybackSnapshot(session) {
  const playback = session?.playback;
  if (!playback) return null;
  const durationMs = Math.max(0, Number(playback.durationMs) || 0);
  const positionMs = Math.max(0, Math.min(durationMs, Math.round(playback.positionMs || 0)));
  return {
    speed: fsbReplayNormalizeSpeed(playback.speed),
    paused: playback.paused === true,
    positionMs,
    interpolationTargetMs: Math.max(
      positionMs,
      Math.min(durationMs, Math.round(playback.interpolationTargetMs || positionMs))
    )
  };
}

function fsbReplayOrigin(url) {
  try {
    const parsed = new URL(String(url || ''));
    return parsed.protocol === 'http:' || parsed.protocol === 'https:' ? parsed.origin : null;
  } catch (_error) {
    return null;
  }
}

function fsbReplayClone(value, fallback) {
  try {
    return JSON.parse(JSON.stringify(value === undefined ? fallback : value));
  } catch (_error) {
    return fallback;
  }
}

function fsbReplayIsExecutable(step) {
  const availability = step?.replay?.availability;
  return availability === 'ready' || availability === 'approval-once' || availability === 'approval-per-step';
}

function fsbReplayIsTruncated(prepared) {
  const retainedSteps = Array.isArray(prepared?.steps) ? prepared.steps.length : 0;
  return prepared?.truncated === true ||
    (Number.isFinite(prepared?.totalSourceSteps) && prepared.totalSourceSteps > retainedSteps);
}

function fsbReplayTruncatedMessage(prepared) {
  const retainedSteps = Array.isArray(prepared?.steps) ? prepared.steps.length : 0;
  const totalSourceSteps = Number.isFinite(prepared?.totalSourceSteps)
    ? Math.max(retainedSteps, prepared.totalSourceSteps)
    : retainedSteps;
  return `Only the latest ${retainedSteps} of ${totalSourceSteps} recorded calls are available. ` +
    'Earlier browser state is missing, so this recording is inspect-only and cannot be replayed safely.';
}

function fsbReplayAssertExecutablePreparation(prepared) {
  if (fsbReplayIsTruncated(prepared)) throw new Error(fsbReplayTruncatedMessage(prepared));
  if (!(prepared?.steps || []).some(fsbReplayIsExecutable)) {
    throw new Error('This verified recording has no executable steps');
  }
  return prepared;
}

function fsbReplayIsWriteRisk(step) {
  return !['read', 'navigation'].includes(step?.replay?.risk);
}

function fsbReplayPublicPreparation(prepared) {
  const lastRun = prepared?.replay?.lastRun;
  const pausedSession = lastRun?.id ? activeSessions.get(lastRun.id) : null;
  const pausedStep = pausedSession?.status === 'replay_paused'
    ? pausedSession.replaySteps[pausedSession.currentStep]
    : null;
  const bootstrapTab = fsbReplayBootstrapTab(prepared);
  const replaySteps = prepared.steps || [];
  const totalSourceSteps = Number.isFinite(prepared.totalSourceSteps)
    ? Math.max(replaySteps.length, prepared.totalSourceSteps)
    : replaySteps.length;
  const truncated = fsbReplayIsTruncated(prepared);
  const publicSteps = replaySteps.map((step) => {
    const publicStep = {
      id: step.id,
      index: step.index,
      tool: step.tool,
      route: step.route,
      arguments: fsbReplayClone(step.arguments, {}),
      success: step.success !== false,
      target: fsbReplayClone(step.target, {}),
      capability: fsbReplayClone(step.capability, null),
      replay: fsbReplayClone(step.replay, null)
    };
    if (truncated) {
      publicStep.replay = {
        risk: 'inspect-only',
        availability: 'unsupported',
        reason: fsbReplayTruncatedMessage(prepared)
      };
    }
    return publicStep;
  });
  return {
    success: true,
    verified: prepared.verified === true,
    sessionId: prepared.sessionId,
    manifestHash: prepared.replay.manifestHash,
    integrity: prepared.replay.integrity,
    provenance: prepared.replay.provenance,
    startUrl: bootstrapTab?.startUrl || prepared.startUrl,
    bootstrapTab: bootstrapTab?.id || null,
    tabs: fsbReplayClone(prepared.tabs, []),
    counts: truncated ? {
      total: replaySteps.length,
      executable: 0,
      approvalRequired: 0,
      blocked: replaySteps.length
    } : prepared.counts,
    totalSourceSteps,
    truncated,
    pendingDecision: pausedStep ? {
      sessionId: pausedSession.replaySessionId,
      tabId: pausedSession.tabId,
      stepId: pausedStep.id,
      stepNumber: pausedStep.index + 1,
      tool: pausedStep.tool,
      error: pausedSession.replayRun?.error || 'The previous write could not be proven complete.'
    } : null,
    steps: publicSteps
  };
}

// The worker's own start of an MCP replay on builds without the bar (see
// fsbStartMcpReplayWithoutApproval). Only this worker holds the object, so no
// runtime message can present it as its sender.
const FSB_MCP_REPLAY_SENDER = Object.freeze({ id: 'fsb-mcp-replay' });

function fsbReplayIsTrustedUiSender(sender) {
  if (typeof FSB_MCP_REPLAY_SENDER !== 'undefined' && sender === FSB_MCP_REPLAY_SENDER) return true;
  // The origin of this extension, as the browser spells it: chrome-extension://<id>/
  // on Chromium. On Safari it is safari-web-extension://<uuid>/ and runtime.id is
  // not part of it, so a prefix built from the id never matched a page there.
  const extensionPrefix = chrome.runtime.getURL('');
  return !!(sender && sender.id === chrome.runtime.id && extensionPrefix &&
    typeof sender.url === 'string' && sender.url.startsWith(extensionPrefix));
}

async function fsbReadPendingMcpReplayApprovals() {
  if (!chrome.storage?.session) return [];
  return fsbMutatePendingMcpReplayApprovals((approvals) => ({ approvals, value: approvals }));
}

async function fsbWritePendingMcpReplayApprovals(approvals) {
  if (!chrome.storage?.session) throw new Error('Replay approval storage is unavailable');
  if (approvals.length > 0) {
    await chrome.storage.session.set({ [FSB_PENDING_MCP_REPLAY_KEY]: approvals.slice(-10) });
  } else {
    await chrome.storage.session.remove(FSB_PENDING_MCP_REPLAY_KEY);
  }
}

function fsbMutatePendingMcpReplayApprovals(mutator) {
  const run = async () => {
    if (!chrome.storage?.session) throw new Error('Replay approval storage is unavailable');
    const stored = await chrome.storage.session.get(FSB_PENDING_MCP_REPLAY_KEY);
    const now = Date.now();
    const current = Array.isArray(stored?.[FSB_PENDING_MCP_REPLAY_KEY])
      ? stored[FSB_PENDING_MCP_REPLAY_KEY]
          .filter((item) => item && item.expiresAt > now)
          .slice(-10)
      : [];
    const mutation = await mutator(current.slice());
    const approvals = Array.isArray(mutation?.approvals) ? mutation.approvals : current;
    await fsbWritePendingMcpReplayApprovals(approvals);
    return mutation?.value;
  };
  const next = fsbPendingMcpReplayApprovalTail.then(run, run);
  fsbPendingMcpReplayApprovalTail = next.catch(() => {});
  return next;
}

async function fsbRemovePendingMcpReplayApproval(requestId) {
  return fsbMutatePendingMcpReplayApprovals((approvals) => {
    const removed = approvals.find((item) => item.requestId === requestId) || null;
    return {
      approvals: approvals.filter((item) => item.requestId !== requestId),
      value: removed
    };
  });
}

// On builds without the bar (FsbPlatform.built.builtInAI === false), nothing
// can show the approval card, so an MCP replay starts at once with the scopes
// that card grants. The agent asking could already run every recorded step
// itself with the direct MCP tools, so the card added no protection there.
// Enterprise mode turns the autopilot off but not this card: it must not take
// an approval away from the user, so these two read what the build has.
async function fsbStartMcpReplayWithoutApproval(sessionId, prepared, preview) {
  const approvedScopes = ['write'];
  (preview.steps || [])
    .filter((step) => step.replay?.availability === 'approval-per-step')
    .forEach((step) => approvedScopes.push('step:' + step.id));
  let started = null;
  await handleReplaySession({
    sessionId,
    manifestHash: prepared.replay.manifestHash,
    approvedScopes
  }, FSB_MCP_REPLAY_SENDER, (response) => { started = response; });
  if (!started) throw new Error('Replay startup did not return a result');
  if (started.success !== true) return started;
  return {
    success: true,
    status: 'started',
    sessionId,
    replaySessionId: started.sessionId,
    tabId: started.tabId,
    totalSteps: started.totalSteps,
    manifestHash: started.manifestHash,
    counts: preview.counts,
    tabCount: Math.max(1, preview.tabs?.length || 0),
    message: 'Verified replay started. FSB runs MCP-only in this version, so no approval is asked. FSB opens the recorded tabs itself. Follow the run with get_session_detail and the replaySessionId; a step whose outcome is unclear stops the replay.'
  };
}

async function requestMcpSessionReplay(sessionId) {
  const prepared = await prepareSessionReplay(sessionId);
  fsbReplayAssertExecutablePreparation(prepared);
  const preview = fsbReplayPublicPreparation(prepared);
  if (globalThis.FsbPlatform?.built?.builtInAI === false) {
    return fsbStartMcpReplayWithoutApproval(sessionId, prepared, preview);
  }
  const requestId = globalThis.crypto && typeof globalThis.crypto.randomUUID === 'function'
    ? globalThis.crypto.randomUUID()
    : `mcp-replay-${Date.now()}-${Math.random().toString(36).slice(2, 12)}`;
  const candidate = {
    requestId,
    sessionId,
    manifestHash: prepared.replay.manifestHash,
    createdAt: Date.now(),
    expiresAt: Date.now() + FSB_MCP_REPLAY_APPROVAL_TTL_MS,
    preview
  };
  const approval = await fsbMutatePendingMcpReplayApprovals((approvals) => {
    const existing = approvals.find((item) =>
      item.sessionId === sessionId && item.manifestHash === prepared.replay.manifestHash
    );
    return existing
      ? { approvals, value: existing }
      : { approvals: approvals.concat(candidate), value: candidate };
  });
  // The user answers on the page in front of them. Where nothing can be drawn
  // the request waits for the next bar they open (utils/heads-up-controller.js).
  const [front] = await chrome.tabs.query({ active: true, lastFocusedWindow: true }).catch(() => []);
  const shown = !!front && !isRestrictedURL(front.url) && await globalThis.fsbHeadsUp.offerReplay(front.id, approval);
  return {
    success: true,
    status: 'approval_required',
    requestId: approval.requestId,
    sessionId,
    manifestHash: approval.manifestHash,
    counts: approval.preview.counts,
    tabCount: Math.max(1, approval.preview.tabs?.length || 0),
    message: shown
      ? 'Verified replay is waiting for one approval on the page the user is looking at. Target pages will open automatically after approval.'
      : 'Verified replay is waiting for one approval. The user sees it when they click the FSB icon on a website. Target pages will open automatically after approval.'
  };
}

async function fsbGetMcpReplayApproval(requestId, manifestHash) {
  const pending = await fsbReadPendingMcpReplayApprovals();
  const approval = pending.find((item) => item.requestId === requestId) || null;
  if (!approval) throw new Error('Replay approval request is missing or expired');
  if (!manifestHash || manifestHash !== approval.manifestHash) {
    throw new Error('Replay approval hash mismatch');
  }
  return approval;
}

async function fsbApprovePendingMcpReplay(request, sender) {
  const approval = await fsbGetMcpReplayApproval(request.requestId, request.manifestHash);
  const approvedScopes = ['write'];
  (approval.preview.steps || [])
    .filter((step) => step.replay?.availability === 'approval-per-step')
    .forEach((step) => approvedScopes.push('step:' + step.id));
  let replayResponse = null;
  await handleReplaySession({
    sessionId: approval.sessionId,
    manifestHash: approval.manifestHash,
    approvedScopes
  }, sender, (response) => { replayResponse = response; });
  if (!replayResponse) throw new Error('Replay startup did not return a result');
  if (replayResponse.success === true) {
    await fsbRemovePendingMcpReplayApproval(approval.requestId);
  }
  return replayResponse;
}

async function prepareSessionReplay(sessionId) {
  if (!globalThis.FsbLatticeReplay || typeof globalThis.FsbLatticeReplay.prepareReplay !== 'function') {
    throw new Error('Lattice replay support is unavailable');
  }
  const prepared = await globalThis.FsbLatticeReplay.prepareReplay(sessionId);
  if (!prepared || prepared.verified !== true) throw new Error('Replay integrity verification failed');
  return prepared;
}

async function handlePrepareSessionReplay(request, sender, sendResponse) {
  try {
    if (!fsbReplayIsTrustedUiSender(sender)) {
      throw new Error('Replay preview requires the extension UI');
    }
    const prepared = await prepareSessionReplay(request && request.sessionId);
    sendResponse(fsbReplayPublicPreparation(prepared));
  } catch (error) {
    automationLogger.warn('Replay preparation failed', {
      sessionId: request && request.sessionId,
      error: error && error.message
    });
    sendResponse({ success: false, error: error && error.message ? error.message : String(error) });
  }
}

async function fsbReplayWaitForTab(tabId) {
  if (typeof pageLoadWatcher !== 'undefined' && pageLoadWatcher &&
      typeof pageLoadWatcher.waitForTabComplete === 'function') {
    await pageLoadWatcher.waitForTabComplete(tabId, FSB_REPLAY_TAB_LOAD_TIMEOUT_MS);
  } else {
    const deadline = Date.now() + FSB_REPLAY_TAB_LOAD_TIMEOUT_MS;
    let ready = false;
    while (Date.now() < deadline) {
      const tab = await chrome.tabs.get(tabId);
      if (tab && tab.status === 'complete') {
        ready = true;
        break;
      }
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
    if (!ready) throw new Error('Replay tab did not finish loading');
  }
  const injected = await ensureContentScriptInjected(tabId);
  if (injected !== true) {
    throw new Error('Replay tab content script did not become ready');
  }
}

async function fsbReplayCreateOwnedTab(startUrl) {
  await Promise.resolve(globalThis.fsbAgentRegistryReady).catch(() => {});
  const registry = globalThis.fsbAgentRegistryInstance;
  if (!registry || typeof registry.registerAgent !== 'function' || typeof registry.bindTab !== 'function') {
    throw new Error('Replay tab ownership registry is unavailable');
  }
  const registration = await registry.registerAgent();
  if (!registration || registration.error || !registration.agentId) {
    throw new Error(registration?.error || 'Could not reserve a replay agent');
  }
  let tab = null;
  try {
    tab = await chrome.tabs.create({ url: startUrl, active: true });
    if (!tab || !Number.isFinite(tab.id)) throw new Error('Could not create a replay tab');
    const binding = await registry.bindTab(registration.agentId, tab.id);
    if (!binding || binding.success === false) throw new Error(binding?.error || 'Could not own the replay tab');
    await fsbReplayWaitForTab(tab.id);
    tab = await chrome.tabs.get(tab.id);
    return {
      tab,
      agentId: registration.agentId,
      ownershipToken: binding.ownershipToken || null
    };
  } catch (error) {
    if (tab && Number.isFinite(tab.id)) {
      try { await chrome.tabs.remove(tab.id); } catch (_tabError) { /* newly-created tab may already be gone */ }
    }
    try { await registry.releaseAgent(registration.agentId, 'replay_start_failed'); } catch (_agentError) { /* best-effort */ }
    throw error;
  }
}

async function fsbReplayCreateAdditionalOwnedTab(session, logicalTab, startUrl, active) {
  const registry = globalThis.fsbAgentRegistryInstance;
  if (!registry || typeof registry.bindTab !== 'function' || !session?.replayAgentId) {
    throw new Error('Replay tab ownership registry is unavailable');
  }
  let tab = null;
  try {
    tab = await chrome.tabs.create({ url: startUrl, active: active === true });
    if (!tab || !Number.isFinite(tab.id)) throw new Error(`Could not create replay tab ${logicalTab}`);
    const binding = await registry.bindTab(session.replayAgentId, tab.id);
    if (!binding || binding.success === false) {
      throw new Error(binding?.error || `Could not own replay tab ${logicalTab}`);
    }
    await fsbReplayWaitForTab(tab.id);
    tab = await chrome.tabs.get(tab.id);
    return {
      logicalTab,
      tabId: tab.id,
      ownershipToken: binding.ownershipToken || null,
      expectedOrigin: fsbReplayOrigin(tab.url || tab.pendingUrl) || fsbReplayOrigin(startUrl)
    };
  } catch (error) {
    if (Number.isFinite(tab?.id)) {
      try { await chrome.tabs.remove(tab.id); } catch (_tabError) { /* failed replay tab may already be gone */ }
    }
    throw error;
  }
}

async function fsbReplayReleaseAgentId(agentId, reason = 'replay_terminal') {
  if (!agentId) return true;
  const registry = globalThis.fsbAgentRegistryInstance;
  if (!registry || typeof registry.releaseAgent !== 'function') return false;
  try {
    const released = await registry.releaseAgent(agentId, reason);
    if (released === true || released?.released === true) return true;
    return typeof registry.hasAgent === 'function' && registry.hasAgent(agentId) !== true;
  } catch (_error) {
    return false;
  }
}

async function fsbReplayReleaseAgent(session, reason = 'replay_terminal') {
  return fsbReplayReleaseAgentId(session?.replayAgentId, reason);
}

function fsbReplayLogicalTab(step) {
  const logicalTab = typeof step?.target?.logicalTab === 'string' ? step.target.logicalTab : 'primary';
  return /^[A-Za-z0-9_-]{1,64}$/.test(logicalTab) ? logicalTab : 'primary';
}

function fsbReplayTabPlan(session, logicalTab) {
  return session?.replayTabPlan?.[logicalTab] || null;
}

function fsbReplayBootstrapTab(prepared) {
  const plans = Array.isArray(prepared?.tabs)
    ? prepared.tabs.filter((tab) => tab && typeof tab.id === 'string')
    : [];
  if (plans.length === 0 && globalThis.FsbLatticeReplay?.isReplayableUrl(prepared?.startUrl)) {
    plans.push({
      id: 'primary',
      order: 0,
      startUrl: prepared.startUrl,
      startOrigin: fsbReplayOrigin(prepared.startUrl),
      startUrlState: 'ready'
    });
  }
  const plansById = new Map(plans.map((plan) => [plan.id, plan]));
  for (const step of prepared?.steps || []) {
    if (!fsbReplayIsExecutable(step)) continue;
    const plan = plansById.get(fsbReplayLogicalTab(step));
    if (plan && globalThis.FsbLatticeReplay?.isReplayableUrl(plan.startUrl)) return plan;
  }
  return null;
}

async function fsbReplayEnsureTargetTab(session, step) {
  const logicalTab = fsbReplayLogicalTab(step);
  if (session.replayTabs?.[logicalTab]) return session.replayTabs[logicalTab];
  const plan = fsbReplayTabPlan(session, logicalTab);
  if (!plan || !globalThis.FsbLatticeReplay?.isReplayableUrl(plan.startUrl)) {
    throw new Error(`Replay tab ${logicalTab} does not contain a safe HTTP(S) starting URL`);
  }
  const shouldActivate = step?.tool === 'switch_tab' || step?.arguments?.active === true;
  const state = await fsbReplayCreateAdditionalOwnedTab(session, logicalTab, plan.startUrl, shouldActivate);
  session.replayTabs[logicalTab] = state;
  return state;
}

function fsbReplayExecutionParams(step, tabId) {
  const args = fsbReplayClone(step?.arguments, {});
  const params = args && typeof args === 'object' && !Array.isArray(args) ? args : {};
  ['agentId', 'agent_id', 'ownershipToken', 'ownership_token', 'tabId', 'tab_id',
    'targetTabId', 'target_tab_id'].forEach((key) => delete params[key]);
  const normalizedTool = FSB_REPLAY_LEGACY_TOOL_MAP[step?.tool] || step?.tool;
  if (normalizedTool === 'switch_tab' || normalizedTool === 'close_tab') params.tabId = tabId;
  return params;
}

function fsbReplayTabResult(tool, tab, extra) {
  let domain = '';
  try { domain = new URL(tab?.url || '').hostname; } catch (_error) { /* keep empty */ }
  return Object.assign({
    success: true,
    tool,
    tabId: tab?.id ?? null,
    url: tab?.url || '',
    domain,
    title: tab?.title || ''
  }, extra || {});
}

async function fsbReplayAssertTarget(session, step) {
  const tabState = await fsbReplayEnsureTargetTab(session, step);
  const normalizedTool = FSB_REPLAY_LEGACY_TOOL_MAP[step?.tool] || step?.tool;
  if (normalizedTool === 'close_tab' && tabState.closed === true) {
    return {
      tab: null,
      tabState,
      currentUrl: '',
      currentOrigin: tabState.expectedOrigin || step?.target?.origin || null,
      alreadyClosed: true
    };
  }
  const tab = await chrome.tabs.get(tabState.tabId);
  const currentUrl = (tab && (tab.url || tab.pendingUrl)) || '';
  const currentOrigin = fsbReplayOrigin(currentUrl);
  if (!currentOrigin) throw new Error('Replay target became restricted or unavailable');
  const expectedOrigin = step?.target?.origin || tabState.expectedOrigin || null;
  if (expectedOrigin && currentOrigin !== expectedOrigin) {
    const error = new Error(`Replay paused because the target origin changed from ${expectedOrigin} to ${currentOrigin}`);
    error.code = 'replay_origin_mismatch';
    throw error;
  }
  return { tab, tabState, currentUrl, currentOrigin };
}

async function fsbReplayDispatchMessage(session, step, args, targetState, currentOrigin) {
  if (typeof dispatchMcpMessageRoute !== 'function' || typeof mcpBridgeClient === 'undefined') {
    throw new Error(`No shared MCP message route is available for ${step.tool}`);
  }
  const replayClient = Object.create(mcpBridgeClient);
  replayClient._getActiveTab = () => chrome.tabs.get(targetState.tabId);
  const payload = Object.assign({}, args, {
    agentId: session.replayAgentId,
    ownershipToken: targetState.ownershipToken,
    tab_id: targetState.tabId
  });
  if (step.tool === 'mcp:capabilities-invoke') {
    payload.slug = args.slug;
    payload.params = args.params || {};
    payload.origin = currentOrigin;
  }
  return dispatchMcpMessageRoute({ type: step.tool, payload, client: replayClient });
}

async function fsbReplayDispatchStep(session, step, targetState, currentOrigin) {
  const args = fsbReplayExecutionParams(step, targetState.tabId);
  const normalizedTool = FSB_REPLAY_LEGACY_TOOL_MAP[step.tool] || step.tool;
  if (normalizedTool === 'close_tab' && targetState.closed === true) {
    return fsbReplayTabResult('close_tab', null, { alreadyClosed: true, recovered: true });
  }
  // Tab creation already happened in fsbReplayEnsureTargetTab. Re-dispatching
  // the recorded open_tab would create a duplicate and lose logical mapping.
  if (normalizedTool === 'open_tab') {
    const tab = await chrome.tabs.get(targetState.tabId);
    return fsbReplayTabResult('open_tab', tab);
  }
  if (normalizedTool === 'switch_tab') {
    const tab = await chrome.tabs.update(targetState.tabId, { active: true });
    return fsbReplayTabResult('switch_tab', tab);
  }
  if (typeof step.tool === 'string' && step.tool.startsWith('mcp:') &&
      typeof hasMcpMessageRoute === 'function' && hasMcpMessageRoute(step.tool)) {
    return fsbReplayDispatchMessage(session, step, args, targetState, currentOrigin);
  }
  let tool = normalizedTool;
  if (tool === 'invoke_capability') {
    return fsbReplayDispatchMessage(
      session,
      Object.assign({}, step, { tool: 'mcp:capabilities-invoke' }),
      args,
      targetState,
      currentOrigin
    );
  }
  if (tool === 'moveMouse') {
    return sendMessageWithRetry(targetState.tabId, { action: 'executeAction', tool: 'moveMouse', params: args });
  }
  const definition = typeof getToolByName === 'function' ? getToolByName(tool) : null;
  if (!definition || typeof mcpBridgeClient === 'undefined' ||
      typeof mcpBridgeClient._handleExecuteAction !== 'function') {
    throw new Error(`No shared browser replay handler is available for ${step.tool}`);
  }
  // The page knows its actions by their wire verb, the name a call from an MCP
  // client arrives under (mcp/src/tools/manual.ts).
  return mcpBridgeClient._handleExecuteAction({
    tool: definition._route === 'content' && definition._contentVerb ? definition._contentVerb : tool,
    params: Object.assign({}, args, { tab_id: targetState.tabId }),
    agentId: session.replayAgentId,
    ownershipToken: targetState.ownershipToken
  });
}

function fsbReplayCheckpointState(session, marker, step) {
  return {
    kind: FSB_REPLAY_CHECKPOINT_KIND,
    replaySessionId: session.replaySessionId,
    originalSessionId: session.originalSessionId,
    manifestHash: session.manifestHash,
    targetTabId: session.tabId,
    logicalTabs: Object.values(session.replayTabs || {})
      .filter((tab) => tab && tab.closed !== true)
      .map((tab) => ({
        logicalTab: tab.logicalTab,
        tabId: tab.tabId,
        expectedOrigin: tab.expectedOrigin || null
      })),
    replayAgentId: session.replayAgentId,
    nextStep: session.currentStep,
    approvedScopes: session.approvedScopes.slice(),
    previousReceiptCid: session.previousReceiptCid || null,
    startedAt: session.startTime,
    expectedOrigin: session.expectedOrigin || null,
    playback: fsbReplayPlaybackSnapshot(session),
    decisionRequired: session.status === 'replay_paused',
    currentStepId: step?.id || null,
    currentStepRisk: step?.replay?.risk || null,
    writeInFlight: step ? fsbReplayIsWriteRisk(step) : false,
    _currentStepName: marker
  };
}

async function fsbReplayPersistCheckpoint(session, marker, step) {
  if (!session._latticeAdapter) return null;
  const state = fsbReplayCheckpointState(session, marker, step);
  if (typeof session._latticeAdapter.serializeAndPersist === 'function') {
    return session._latticeAdapter.serializeAndPersist(state);
  }
  return session._latticeAdapter.serialize(state);
}

function fsbReplayTopologySnapshot(session) {
  return Object.values(session.replayTabs || {})
    .filter((tab) => tab && tab.closed !== true && Number.isFinite(tab.tabId))
    .map((tab) => ({
      logicalTab: tab.logicalTab,
      tabId: tab.tabId,
      expectedOrigin: tab.expectedOrigin || null
    }));
}

async function fsbReplayPersistRun(session, replayRun, playbackSnapshot) {
  if (!globalThis.FsbLatticeReplay || typeof globalThis.FsbLatticeReplay.persistReplayRun !== 'function') return false;
  const persistedRun = fsbReplayClone(replayRun || session.replayRun, {});
  persistedRun.playback = fsbReplayClone(playbackSnapshot || fsbReplayPlaybackSnapshot(session), null);
  persistedRun.targetTabId = Number.isFinite(session.tabId) ? session.tabId : null;
  persistedRun.expectedOrigin = session.expectedOrigin || null;
  persistedRun.logicalTabs = fsbReplayTopologySnapshot(session);
  const persistenceResult = await globalThis.FsbLatticeReplay.persistReplayRun(
    session.originalSessionId,
    persistedRun
  );
  if (!persistenceResult) return false;
  return persistedRun;
}

async function fsbReplayRecordCheckpointNow(session, step, result, success, status, options) {
  options = options && typeof options === 'object' ? options : {};
  const attemptNumber = session.replayRun.steps.filter((row) => row.stepId === step.id).length + 1;
  const resultProjection = session.resultProjectionByStepId?.[step.id];
  const checkpointResult = status === 'executed' && resultProjection &&
      globalThis.fsbMcpSessionRecorder?.projectJournalResult
    ? globalThis.fsbMcpSessionRecorder.projectJournalResult(
      result || {},
      step.arguments || {},
      resultProjection
    )
    : (result || {});
  const checkpoint = await globalThis.FsbLatticeReplay.checkpointReplayStep({
    replaySessionId: session.replaySessionId,
    manifestHash: session.manifestHash,
    sourceReceiptCid: session.sourceReceiptCid,
    previousReceiptCid: session.previousReceiptCid,
    attemptNumber,
    step,
    result: checkpointResult,
    success: success !== false
  });
  const recordedResultHash = step.resultHash || null;
  const row = {
    stepId: step.id,
    index: step.index,
    tool: step.tool,
    attemptNumber,
    status,
    success: success !== false,
    recordedResultHash,
    resultHash: checkpoint.resultHash,
    match: recordedResultHash ? recordedResultHash === checkpoint.resultHash : null,
    receipt: checkpoint.receipt,
    receiptCid: checkpoint.receiptCid,
    completedAt: Date.now()
  };
  const nextStep = Number.isFinite(options.nextStep) ? options.nextStep : session.currentStep;
  const stagedRun = fsbReplayClone(session.replayRun, {});
  stagedRun.steps = Array.isArray(stagedRun.steps) ? stagedRun.steps : [];
  stagedRun.steps.push(row);
  stagedRun.nextStep = nextStep;
  stagedRun.previousReceiptCid = checkpoint.receiptCid;
  if (typeof options.replayStatus === 'string') stagedRun.status = options.replayStatus;
  if (Object.prototype.hasOwnProperty.call(options, 'replayError')) stagedRun.error = options.replayError;
  const stagedPlayback = fsbReplayPlaybackSnapshot(session);
  if (stagedPlayback && Number.isFinite(options.playbackPositionMs)) {
    stagedPlayback.positionMs = Math.max(
      0,
      Math.min(session.playback?.durationMs || 0, Math.round(options.playbackPositionMs))
    );
    stagedPlayback.interpolationTargetMs = stagedPlayback.positionMs;
  }
  if (stagedPlayback && typeof options.playbackPaused === 'boolean') {
    stagedPlayback.paused = options.playbackPaused;
  }
  const persistedRun = await fsbReplayPersistRun(session, stagedRun, stagedPlayback);
  if (persistedRun === false) throw new Error('Replay run persistence is unavailable');
  session.previousReceiptCid = checkpoint.receiptCid;
  session.replayRun = persistedRun;
  session.currentStep = nextStep;
  if (session.playback && stagedPlayback) {
    session.playback.positionMs = stagedPlayback.positionMs;
    session.playback.interpolationTargetMs = stagedPlayback.interpolationTargetMs;
    session.playback.paused = stagedPlayback.paused === true;
  }
  return row;
}

async function fsbReplayRecordCheckpoint(session, step, result, success, status, options) {
  return fsbReplayQueueMutation(
    session,
    () => fsbReplayRecordCheckpointNow(session, step, result, success, status, options)
  );
}

function fsbReplayOverlayTabIds(session) {
  const ids = new Set();
  if (Number.isFinite(session?.tabId)) ids.add(session.tabId);
  Object.values(session?.replayTabs || {}).forEach((tab) => {
    if (tab && tab.closed !== true && Number.isFinite(tab.tabId)) ids.add(tab.tabId);
  });
  return Array.from(ids);
}

function fsbReplayHandleClosedTab(session, tabId) {
  if (session?.isReplay !== true || !Number.isFinite(tabId)) return false;
  const replayTabs = Object.values(session.replayTabs || {});
  let matched = session.tabId === tabId;
  replayTabs.forEach((tab) => {
    if (!tab || tab.tabId !== tabId) return;
    tab.closed = true;
    tab.ownershipToken = null;
    matched = true;
  });
  if (!matched) return false;

  const currentPrimary = session.tabId !== tabId
    ? replayTabs.find((tab) => tab && tab.closed !== true && tab.tabId === session.tabId)
    : null;
  const replacement = currentPrimary || replayTabs.find((tab) => (
    tab && tab.closed !== true && Number.isFinite(tab.tabId) && tab.tabId !== tabId
  )) || null;
  session.tabId = replacement?.tabId ?? null;
  session.expectedOrigin = replacement?.expectedOrigin ?? null;
  session.ownershipToken = replacement?.ownershipToken ?? null;
  return true;
}

function fsbReplayHandleRemovedTab(session, tabId) {
  if (!fsbReplayHandleClosedTab(session, tabId)) return false;
  const shouldStopPausedPlayback = session.status === 'replaying' &&
    session.playback?.paused === true &&
    fsbReplayOverlayTabIds(session).length === 0 &&
    session._replayFinalizing !== true;
  if (shouldStopPausedPlayback) {
    fsbReplayFinalize(
      session,
      'replay_stopped',
      new Error('Replay stopped because its last browser tab was closed')
    ).catch((error) => {
      automationLogger.warn('Failed to finalize replay after its last tab closed', {
        sessionId: session.replaySessionId,
        error: error?.message || String(error)
      });
    });
  }
  return true;
}

function fsbReplayPlaybackStatus(session) {
  if (session?.status === 'replay_paused') return 'decision';
  return session?.playback?.paused === true ? 'paused' : 'playing';
}

async function fsbReplayBroadcastOverlay(session, step, index, label, finalState) {
  if (!session) return [];
  const playback = session.playback || {};
  const durationMs = Math.max(0, Number(playback.durationMs) || 0);
  const positionMs = Math.max(0, Math.min(durationMs, Number(playback.positionMs) || 0));
  const progressPercent = durationMs > 0
    ? Math.round((positionMs / durationMs) * 100)
    : Math.round((((index || 0) + 1) / Math.max(1, session.totalSteps || 1)) * 100);
  const version = (session._replayOverlayVersion || 0) + 1;
  session._replayOverlayVersion = version;
  const terminal = finalState && typeof finalState === 'object' ? finalState : null;
  const playbackStatus = terminal?.status || fsbReplayPlaybackStatus(session);
  const currentStep = Math.max(0, Math.min(session.totalSteps || 0, Number(index) + 1 || 0));
  const statusData = {
    sessionId: session.replaySessionId,
    sessionToken: session.replaySessionId,
    version,
    phase: terminal?.phase || 'acting',
    lifecycle: terminal ? 'final' : 'running',
    result: terminal?.result || null,
    taskName: session.task,
    statusText: label || (playbackStatus === 'paused' ? 'Replay paused' : fsbReplayActionLabel(step)),
    progress: {
      mode: 'determinate',
      percent: terminal?.result === 'success' ? 100 : progressPercent,
      label: terminal
        ? (terminal.result === 'success' ? 'Done' : (terminal.status === 'stopped' ? 'Stopped' : 'Error'))
        : ''
    },
    animatedHighlights: !terminal && playbackStatus === 'playing',
    clientLabel: 'Replay',
    replay: {
      sessionId: session.replaySessionId,
      status: playbackStatus,
      speed: fsbReplayNormalizeSpeed(playback.speed),
      positionMs: terminal?.result === 'success' ? durationMs : positionMs,
      interpolationTargetMs: terminal?.result === 'success'
        ? durationMs
        : Math.max(positionMs, Math.min(durationMs, Number(playback.interpolationTargetMs) || positionMs)),
      durationMs,
      currentStep,
      totalSteps: session.totalSteps,
      forwardSeekOnly: true
    }
  };
  const tabIds = fsbReplayOverlayTabIds(session);
  await Promise.allSettled(tabIds.map((tabId) => sendSessionStatus(tabId, statusData)));
  return tabIds;
}

function fsbReplayBroadcastProgress(session, step, index, label) {
  fsbReplayBroadcastOverlay(session, step, index, label).catch(() => {});
}

function fsbReplayWakePlayback(session) {
  const wake = session?.playback?._wake;
  if (typeof wake === 'function') wake();
}

function fsbReplaySettlePlaybackWait(session, anchor = session?.playback?._waitAnchor, now = Date.now()) {
  const playback = session?.playback;
  if (!playback || !anchor || playback._waitAnchor !== anchor) return false;
  const elapsedWallMs = Math.max(0, now - anchor.startedAt);
  playback.positionMs = Math.max(
    playback.positionMs,
    Math.min(anchor.targetMs, anchor.positionBeforeWait + (elapsedWallMs * anchor.speed))
  );
  playback._waitAnchor = null;
  return true;
}

function fsbReplayHasPendingControls(session) {
  return Number(session?._replayControlPendingCount) > 0;
}

function fsbReplayQueueMutation(session, operation) {
  const prior = session._replayMutationTail || Promise.resolve();
  const operationPromise = prior.then(operation);
  const settledTail = operationPromise.then(() => undefined, () => undefined);
  session._replayMutationTail = settledTail;
  settledTail.then(() => {
    if (session._replayMutationTail === settledTail) session._replayMutationTail = null;
  });
  return operationPromise;
}

function fsbReplayQueueControl(session, operation) {
  session._replayControlPendingCount = Math.max(0, Number(session._replayControlPendingCount) || 0) + 1;

  const operationPromise = fsbReplayQueueMutation(session, operation);
  let settledTail;
  const release = () => {
    session._replayControlPendingCount = Math.max(
      0,
      (Number(session._replayControlPendingCount) || 0) - 1
    );
    if (session._replayControlTail === settledTail && !fsbReplayHasPendingControls(session)) {
      session._replayControlTail = null;
    }
    fsbReplayWakePlayback(session);
  };
  settledTail = operationPromise.then(release, release);
  session._replayControlTail = settledTail;

  // Freeze the authoritative clock at the instant the command is accepted.
  // The queued operation snapshots this settled position, and waking the timer
  // prevents the executor from crossing a timeline boundary behind the barrier.
  fsbReplaySettlePlaybackWait(session);
  fsbReplayWakePlayback(session);
  return operationPromise;
}

async function fsbReplayAwaitControls(session) {
  while (fsbReplayHasPendingControls(session)) {
    const tail = session._replayControlTail;
    if (!tail) break;
    await tail;
  }
}

function fsbReplayWaitForWake(session, timeoutMs) {
  return new Promise((resolve) => {
    const playback = session?.playback;
    if (!playback) {
      resolve(0);
      return;
    }
    const startedAt = Date.now();
    let timer = null;
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      if (timer !== null) clearTimeout(timer);
      if (playback._wake === finish) playback._wake = null;
      resolve(Math.max(0, Date.now() - startedAt));
    };
    playback._wake = finish;
    if (Number.isFinite(timeoutMs)) timer = setTimeout(finish, Math.max(0, timeoutMs));
  });
}

async function fsbReplayWaitForPlayback(session, step, index) {
  const playback = session?.playback;
  if (!playback) return true;
  const targetMs = Math.max(0, Number(playback.timeline?.[index]) || 0);
  while (activeSessions.get(session.replaySessionId) === session &&
      !session.isTerminating && session.status === 'replaying') {
    if (playback.paused === true) {
      playback.interpolationTargetMs = playback.positionMs;
      fsbReplayBroadcastProgress(session, step, index, 'Replay paused');
      await fsbReplayWaitForWake(session, null);
      continue;
    }
    const remaining = targetMs - playback.positionMs;
    if (remaining <= 0) {
      playback.interpolationTargetMs = playback.positionMs;
      return true;
    }
    const speed = fsbReplayNormalizeSpeed(playback.speed);
    playback.interpolationTargetMs = targetMs;
    fsbReplayBroadcastProgress(session, step, index, `Next: ${fsbReplayActionLabel(step)}`);
    // Broadcast one timing anchor, then sleep directly to the target. The UI
    // interpolates position locally and control actions wake this timer.
    const wallDelay = Math.max(1, Math.ceil(remaining / speed));
    const waitAnchor = {
      startedAt: Date.now(),
      positionBeforeWait: playback.positionMs,
      speed,
      targetMs
    };
    playback._waitAnchor = waitAnchor;
    const elapsedWallMs = await fsbReplayWaitForWake(session, wallDelay);
    fsbReplaySettlePlaybackWait(session, waitAnchor, waitAnchor.startedAt + elapsedWallMs);
  }
  return false;
}

async function fsbReplayWaitUntilRunnable(session, step, index) {
  while (activeSessions.get(session?.replaySessionId) === session &&
      !session.isTerminating && session.status === 'replaying') {
    const canContinue = await fsbReplayWaitForPlayback(session, step, index);
    if (!canContinue) return false;
    await fsbReplayAwaitControls(session);
    if (activeSessions.get(session.replaySessionId) !== session ||
        session.isTerminating || session.status !== 'replaying') {
      return false;
    }
    if (fsbReplayHasPendingControls(session) || session.playback?.paused === true) continue;
    return true;
  }
  return false;
}

async function fsbReplayPauseForDecision(session, step, error, options = {}) {
  if (globalThis.FsbPlatform?.built?.builtInAI === false) {
    // Retry, Skip and Stop are offered only in the bar's card, which this
    // build does not have, so the replay stops here as the Stop choice would.
    const reason = error?.message || String(error || 'Replay step outcome is ambiguous');
    const stepNumber = Number.isInteger(step?.index) ? step.index + 1 : (session.currentStep || 0) + 1;
    await fsbReplayFinalize(session, 'replay_stopped',
      new Error(`Replay stopped at step ${stepNumber}: ${reason}`));
    return;
  }
  session.status = 'replay_paused';
  fsbReplayWakePlayback(session);
  const replayError = error?.message || String(error || 'Replay step outcome is ambiguous');
  if (options.checkpoint !== false) {
    await fsbReplayPersistCheckpoint(session, 'BEFORE_TOOL_EXECUTION', step);
  }
  if (options.persist !== false) {
    await fsbReplayQueueMutation(session, async () => {
      const stagedRun = fsbReplayClone(session.replayRun, {});
      stagedRun.status = 'paused';
      stagedRun.error = replayError;
      const stagedPlayback = fsbReplayPlaybackSnapshot(session);
      if (stagedPlayback) {
        stagedPlayback.paused = true;
        stagedPlayback.interpolationTargetMs = stagedPlayback.positionMs;
      }
      const persistedRun = await fsbReplayPersistRun(session, stagedRun, stagedPlayback);
      if (persistedRun === false) throw new Error('Replay run persistence is unavailable');
      session.replayRun = persistedRun;
      if (session.playback && stagedPlayback) {
        session.playback.paused = true;
        session.playback.interpolationTargetMs = stagedPlayback.interpolationTargetMs;
      }
    });
  } else if (session.playback) {
    session.playback.paused = true;
    session.playback.interpolationTargetMs = session.playback.positionMs;
  }
  fsbReplayBroadcastProgress(session, step, session.currentStep, 'Replay needs a decision');
  try {
    await fsbBroadcastAutomationLifecycle({
      action: 'replayDecisionRequired',
      sessionId: session.replaySessionId,
      tabId: session.tabId,
      stepId: step.id,
      stepNumber: step.index + 1,
      tool: step.tool,
      error: session.replayRun.error,
      choices: ['retry', 'skip', 'stop']
    });
  } catch (_broadcastError) { /* recovery UI may attach later */ }
}

async function fsbReplayFinalize(session, status, error) {
  if (session._replayFinalizing === true) return;
  session._replayFinalizing = true;
  session.status = status;
  fsbReplayWakePlayback(session);
  let terminalPersisted = false;
  try {
    const persistedRun = await fsbReplayQueueMutation(session, async () => {
      const stagedRun = fsbReplayClone(session.replayRun, {});
      stagedRun.status = status;
      stagedRun.finishedAt = Date.now();
      stagedRun.error = error ? (error.message || String(error)) : null;
      stagedRun.nextStep = session.currentStep;
      const stagedPlayback = fsbReplayPlaybackSnapshot(session);
      if (stagedPlayback) {
        stagedPlayback.paused = false;
        if (status === 'replay_completed') stagedPlayback.positionMs = session.playback.durationMs;
        stagedPlayback.interpolationTargetMs = stagedPlayback.positionMs;
      }
      const committedRun = await fsbReplayPersistRun(session, stagedRun, stagedPlayback);
      if (committedRun === false) return false;
      session.replayRun = committedRun;
      if (session.playback && stagedPlayback) {
        session.playback.paused = false;
        session.playback.positionMs = stagedPlayback.positionMs;
        session.playback.interpolationTargetMs = stagedPlayback.interpolationTargetMs;
      }
      return committedRun;
    });
    terminalPersisted = persistedRun !== false;
  } catch (_persistError) { /* retain recovery data until terminal state is durable */ }
  await fsbReplayBroadcastOverlay(
    session,
    session.replaySteps[Math.min(session.currentStep, Math.max(0, session.replaySteps.length - 1))] || null,
    Math.max(0, Math.min(session.currentStep, Math.max(0, session.totalSteps - 1))),
    status === 'replay_completed'
      ? 'Replay complete'
      : (error?.message || (status === 'replay_stopped' ? 'Replay stopped' : 'Replay failed')),
    {
      status: status === 'replay_completed' ? 'completed' : (status === 'replay_stopped' ? 'stopped' : 'failed'),
      phase: status === 'replay_completed' ? 'complete' : 'error',
      result: status === 'replay_completed' ? 'success' : 'error'
    }
  );
  const ownershipReleased = await fsbReplayReleaseAgent(session);
  if (terminalPersisted && ownershipReleased &&
      session._latticeAdapter && typeof session._latticeAdapter.clearSnapshots === 'function') {
    try {
      await session._latticeAdapter.clearSnapshots();
    } catch (_clearError) { /* retained snapshot will be retried after the next worker wake */ }
  }
  const successful = session.replayRun.steps.filter((row) => row.status === 'executed' && row.success).length;
  const blocked = session.replayRun.steps.filter((row) => row.status === 'blocked' || row.status === 'skipped').length;
  if (status === 'replay_completed') {
    try {
      await fsbBroadcastAutomationLifecycle({
        action: 'automationComplete',
        sessionId: session.replaySessionId,
        tabId: session.tabId,
        conversationId: null,
        historySessionId: session.originalSessionId,
        result: `Verified replay complete: ${successful} step${successful === 1 ? '' : 's'} executed.${blocked ? ` ${blocked} inspect-only or skipped.` : ''}`
      });
    } catch (_error) { /* UI may not be listening */ }
  } else {
    try {
      await fsbBroadcastAutomationLifecycle({
        action: 'automationError',
        sessionId: session.replaySessionId,
        tabId: session.tabId,
        error: error?.message || (status === 'replay_stopped' ? 'Replay stopped.' : 'Replay failed.')
      });
    } catch (_error) { /* UI may not be listening */ }
  }
  automationLogger.logSessionEnd(
    session.replaySessionId,
    status,
    session.actionHistory.length,
    Date.now() - session.startTime
  );
  await cleanupSession(session.replaySessionId, { preserveFinalOverlay: true });
}

async function executeReplaySequence(replaySessionId) {
  const session = activeSessions.get(replaySessionId);
  if (!session || session.status !== 'replaying') return;
  for (let i = session.currentStep; i < session.replaySteps.length; i++) {
    if (!activeSessions.has(replaySessionId) || session.isTerminating || session.status !== 'replaying') return;
    session.currentStep = i;
    session.replayRun.nextStep = i;
    const step = session.replaySteps[i];
    const canContinue = await fsbReplayWaitUntilRunnable(session, step, i);
    if (!canContinue || !activeSessions.has(replaySessionId) ||
        session.isTerminating || session.status !== 'replaying') return;
    if (session.playback) session.playback.interpolationTargetMs = session.playback.positionMs;
    fsbReplayBroadcastProgress(session, step, i);

    let verdict;
    try {
      verdict = await globalThis.FsbLatticeReplay.authorizeReplayStep(step, session.approvedScopes);
    } catch (error) {
      await fsbReplayFinalize(session, 'replay_failed', error);
      return;
    }
    const authorizedCanContinue = await fsbReplayWaitUntilRunnable(session, step, i);
    if (!authorizedCanContinue) return;
    if (!fsbReplayIsExecutable(step)) {
      try {
        const blockedPositionMs = session.playback
          ? Math.max(session.playback.positionMs, Number(session.playback.timeline?.[i]) || 0)
          : 0;
        await fsbReplayRecordCheckpoint(session, step, {
          blocked: true,
          reason: step.replay?.reason || verdict?.reason || 'Inspect-only replay step'
        }, false, 'blocked', {
          nextStep: i + 1,
          playbackPositionMs: blockedPositionMs
        });
      } catch (error) {
        await fsbReplayFinalize(session, 'replay_failed', error);
        return;
      }
      continue;
    }
    if (!verdict || verdict.allow !== true) {
      await fsbReplayFinalize(session, 'replay_failed', new Error(verdict?.reason || 'Replay step was not approved'));
      return;
    }

    let target;
    session._replayRiskCheckpointStepId = null;
    try {
      while (true) {
        const targetCanContinue = await fsbReplayWaitUntilRunnable(session, step, i);
        if (!targetCanContinue) return;
        target = await fsbReplayAssertTarget(session, step);
        if (fsbReplayHasPendingControls(session) || session.playback?.paused === true) continue;
        fsbReplayBroadcastProgress(session, step, i);
        if (fsbReplayIsWriteRisk(step) && session._replayRiskCheckpointStepId !== step.id) {
          await fsbReplayPersistCheckpoint(session, 'BEFORE_TOOL_EXECUTION', step);
          session._replayRiskCheckpointStepId = step.id;
        }
        if (fsbReplayHasPendingControls(session) || session.playback?.paused === true) continue;
        break;
      }
    } catch (error) {
      await fsbReplayFinalize(session, 'replay_failed', error);
      return;
    }
    if (session.isTerminating || !activeSessions.has(replaySessionId)) return;

    let result;
    try {
      result = await fsbReplayDispatchStep(session, step, target.tabState, target.currentOrigin);
    } catch (error) {
      result = { success: false, error: error?.message || String(error), ambiguous: true };
    }
    const success = !(result && result.success === false);
    session.actionHistory.push({
      timestamp: Date.now(),
      tool: step.tool,
      params: fsbReplayClone(step.arguments, {}),
      result: slimActionResult(result),
      replayStep: i + 1
    });
    const riskyFailure = !success && fsbReplayIsWriteRisk(step);
    if (!success && riskyFailure) {
      session.status = 'replay_paused';
    }
    const normalizedTool = FSB_REPLAY_LEGACY_TOOL_MAP[step.tool] || step.tool;
    const logicalTab = fsbReplayLogicalTab(step);
    if (success && normalizedTool === 'close_tab') {
      fsbReplayHandleClosedTab(session, target.tabState.tabId);
    } else if (success) {
      try {
        const currentTab = await chrome.tabs.get(target.tabState.tabId);
        target.tabState.expectedOrigin = fsbReplayOrigin(currentTab?.url || currentTab?.pendingUrl) ||
          target.tabState.expectedOrigin;
      } catch (_error) { /* a later per-tab origin check reports the missing tab */ }
    }
    const nextStep = success ? i + 1 : i;
    const nextPositionMs = success && session.playback
      ? Math.max(session.playback.positionMs, Number(session.playback.timeline?.[i]) || 0)
      : session.playback?.positionMs;
    try {
      const checkpointOptions = {
        nextStep,
        playbackPositionMs: nextPositionMs
      };
      if (riskyFailure) {
        checkpointOptions.replayStatus = 'paused';
        checkpointOptions.replayError = result?.error || `Replay step ${i + 1} failed`;
        checkpointOptions.playbackPaused = true;
      }
      await fsbReplayRecordCheckpoint(session, step, result || {}, success, 'executed', checkpointOptions);
    } catch (error) {
      await fsbReplayPauseForDecision(session, step, error, {
        checkpoint: session._replayRiskCheckpointStepId !== step.id
      });
      return;
    }
    if (success && normalizedTool === 'close_tab') delete session.replayTabs[logicalTab];
    if (session.isTerminating || !activeSessions.has(replaySessionId)) return;

    if (!success) {
      const failure = new Error(result?.error || `Replay step ${i + 1} failed`);
      if (riskyFailure) {
        await fsbReplayPauseForDecision(session, step, failure, {
          checkpoint: false,
          persist: false
        });
      } else {
        await fsbReplayFinalize(session, 'replay_failed', failure);
      }
      return;
    }

  }
  await fsbReplayFinalize(session, 'replay_completed');
}

function fsbReplayBuildSession(prepared, replaySessionId, owned, approvedScopes, priorRun, bootstrapTab) {
  const adapter = globalThis.FsbLatticeRuntimeAdapter?.createFsbLatticeRuntimeAdapter({
    sessionId: replaySessionId,
    fixedSlots: true,
    catalogKey: FSB_REPLAY_CHECKPOINT_CATALOG_KEY
  });
  const startTime = priorRun?.startedAt || Date.now();
  const tabPlan = {};
  (prepared.tabs || []).forEach((tab) => {
    if (tab?.id) tabPlan[tab.id] = fsbReplayClone(tab, null);
  });
  if (Object.keys(tabPlan).length === 0) {
    tabPlan.primary = {
      id: 'primary',
      startUrl: prepared.startUrl,
      startOrigin: fsbReplayOrigin(prepared.startUrl),
      startUrlState: 'ready'
    };
  }
  const bootstrapLogicalTab = bootstrapTab?.id || 'primary';
  const bootstrapStartUrl = bootstrapTab?.startUrl || prepared.startUrl;
  const ownedTab = owned?.tab || null;
  const bootstrapState = ownedTab ? {
    logicalTab: bootstrapLogicalTab,
    tabId: ownedTab.id,
    ownershipToken: owned.ownershipToken || null,
    expectedOrigin: fsbReplayOrigin(ownedTab.url) || fsbReplayOrigin(bootstrapStartUrl)
  } : null;
  const timeline = fsbReplayBuildTimeline(prepared.steps);
  const resumeStep = Number.isFinite(priorRun?.nextStep) ? priorRun.nextStep : 0;
  const fallbackPosition = resumeStep > 0
    ? Number(timeline.offsets[Math.min(resumeStep - 1, Math.max(0, timeline.offsets.length - 1))]) || 0
    : 0;
  const priorPlayback = priorRun?.playback && typeof priorRun.playback === 'object'
    ? priorRun.playback
    : {};
  const playback = {
    speed: fsbReplayNormalizeSpeed(priorPlayback.speed),
    paused: priorPlayback.paused === true,
    positionMs: Math.max(
      0,
      Math.min(
        timeline.durationMs,
        Number.isFinite(priorPlayback.positionMs) ? priorPlayback.positionMs : fallbackPosition
      )
    ),
    durationMs: timeline.durationMs,
    timeline: timeline.offsets,
    interpolationTargetMs: Math.max(
      0,
      Math.min(timeline.durationMs, Number(priorPlayback.interpolationTargetMs) || fallbackPosition)
    ),
    _wake: null,
    _waitAnchor: null
  };
  playback.interpolationTargetMs = Math.max(playback.positionMs, playback.interpolationTargetMs);
  return {
    replaySessionId,
    task: `Replay: ${prepared.replay.manifest.task || 'MCP agent session'}`,
    tabId: ownedTab?.id ?? null,
    replayAgentId: owned.agentId,
    ownershipToken: owned.ownershipToken || null,
    replayTabs: bootstrapState ? { [bootstrapLogicalTab]: bootstrapState } : {},
    replayTabPlan: tabPlan,
    status: 'replaying',
    startTime,
    actionHistory: [],
    isReplay: true,
    originalSessionId: prepared.sessionId,
    manifestHash: prepared.replay.manifestHash,
    sourceReceiptCid: prepared.receiptCid,
    previousReceiptCid: priorRun?.previousReceiptCid || prepared.receiptCid,
    replaySteps: prepared.steps,
    resultProjectionByStepId: fsbReplayClone(prepared.resultProjectionByStepId, {}),
    currentStep: priorRun?.nextStep || 0,
    totalSteps: prepared.steps.length,
    approvedScopes: Array.isArray(approvedScopes) ? approvedScopes.slice() : [],
    expectedOrigin: fsbReplayOrigin(ownedTab?.url) || fsbReplayOrigin(bootstrapStartUrl),
    playback,
    _replayMutationTail: null,
    _replayControlPendingCount: 0,
    _replayControlTail: null,
    replayRun: priorRun || {
      id: replaySessionId,
      manifestHash: prepared.replay.manifestHash,
      sourceReceiptCid: prepared.receiptCid,
      targetTabId: ownedTab?.id ?? null,
      startedAt: startTime,
      status: 'running',
      nextStep: 0,
      previousReceiptCid: prepared.receiptCid,
      steps: []
    },
    _latticeAdapter: adapter || null
  };
}

async function fsbReplayAbortFailedStart(owned, session, error) {
  if (session) {
    session.status = 'replay_failed';
    let terminalPersisted = false;
    try {
      const persistedRun = await fsbReplayQueueMutation(session, async () => {
        const stagedRun = fsbReplayClone(session.replayRun, {});
        stagedRun.status = 'replay_failed';
        stagedRun.error = error?.message || String(error || 'Replay start failed');
        stagedRun.finishedAt = Date.now();
        const committedRun = await fsbReplayPersistRun(session, stagedRun);
        if (committedRun === false) return false;
        session.replayRun = committedRun;
        return committedRun;
      });
      terminalPersisted = persistedRun !== false;
    } catch (_persistError) { /* retain recovery data until terminal state is durable */ }
    const ownershipReleased = await fsbReplayReleaseAgent(session, 'replay_start_failed');
    if (terminalPersisted && ownershipReleased &&
        session._latticeAdapter && typeof session._latticeAdapter.clearSnapshots === 'function') {
      await session._latticeAdapter.clearSnapshots().catch(() => {});
    }
    await cleanupSession(session.replaySessionId).catch(() => {});
  } else if (owned?.agentId) {
    await fsbReplayReleaseAgentId(owned.agentId, 'replay_start_failed');
  }
  if (Number.isFinite(owned?.tab?.id)) {
    try { await chrome.tabs.remove(owned.tab.id); } catch (_tabError) { /* the fresh tab may already be gone */ }
  }
}

function fsbReplayStartExecution(session) {
  const execution = executeReplaySequence(session.replaySessionId);
  session._replayExecutionPromise = execution;
  execution.catch((error) => {
    const current = activeSessions.get(session.replaySessionId);
    if (current) fsbReplayFinalize(current, 'replay_failed', error).catch(() => {});
  }).finally(() => {
    if (session._replayExecutionPromise === execution) session._replayExecutionPromise = null;
  });
}

async function handleReplaySession(request, sender, sendResponse) {
  let owned = null;
  let session = null;
  let startClaimed = false;
  try {
    if (!fsbReplayIsTrustedUiSender(sender)) {
      throw new Error('Replay execution requires an extension UI confirmation');
    }
    if (fsbReplayStartPending) {
      sendResponse({ success: false, error: 'Another automation is already running' });
      return;
    }
    for (const sess of activeSessions.values()) {
      if (['running', 'replaying', 'replay_paused'].includes(sess.status)) {
        sendResponse({ success: false, error: 'Another automation is already running' });
        return;
      }
    }
    fsbReplayStartPending = true;
    startClaimed = true;
    const prepared = await prepareSessionReplay(request && request.sessionId);
    if (request?.manifestHash && request.manifestHash !== prepared.replay.manifestHash) {
      throw new Error('The replay changed after preview; review it again before starting');
    }
    fsbReplayAssertExecutablePreparation(prepared);
    const bootstrapTab = fsbReplayBootstrapTab(prepared);
    if (!bootstrapTab) {
      throw new Error('The recording does not contain a safe HTTP(S) starting URL');
    }
    owned = await fsbReplayCreateOwnedTab(bootstrapTab.startUrl);
    const replaySessionId = `replay_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    session = fsbReplayBuildSession(
      prepared,
      replaySessionId,
      owned,
      Array.isArray(request?.approvedScopes) ? request.approvedScopes : [],
      undefined,
      bootstrapTab
    );
    activeSessions.set(replaySessionId, session);
    startKeepAlive();
    automationLogger.logSessionStart(replaySessionId, session.task, owned.tab.id);
    await fsbReplayPersistCheckpoint(session, 'BEFORE_NEXT_ITERATION_SCHEDULE', null);
    const persistedRun = await fsbReplayPersistRun(session);
    if (persistedRun === false) throw new Error('Replay run persistence is unavailable');
    session.replayRun = persistedRun;
    sendResponse({
      success: true,
      sessionId: replaySessionId,
      tabId: owned.tab.id,
      totalSteps: prepared.steps.length,
      manifestHash: prepared.replay.manifestHash
    });
    setTimeout(() => {
      if (activeSessions.get(replaySessionId) === session && session.status === 'replaying') {
        fsbReplayStartExecution(session);
      }
    }, 0);
  } catch (error) {
    await fsbReplayAbortFailedStart(owned, session, error);
    automationLogger.error('Failed to start replay session', { error: error && error.message });
    sendResponse({ success: false, error: error && error.message ? error.message : String(error) });
  } finally {
    if (startClaimed) fsbReplayStartPending = false;
  }
}

async function handleReplayStepDecision(request, sender, sendResponse) {
  if (!fsbReplayIsTrustedUiSender(sender)) {
    sendResponse({ success: false, error: 'Replay decisions require the extension UI' });
    return;
  }
  const session = activeSessions.get(request && request.sessionId);
  if (!session || session.status !== 'replay_paused') {
    sendResponse({ success: false, error: 'No paused replay is awaiting a decision' });
    return;
  }
  const decision = request && request.decision;
  if (!['retry', 'skip', 'stop'].includes(decision)) {
    sendResponse({ success: false, error: 'Replay decision must be Retry, Skip, or Stop' });
    return;
  }
  try {
    const step = session.replaySteps[session.currentStep];
    if (decision === 'stop') {
      sendResponse({ success: true, decision });
      await fsbReplayFinalize(session, 'replay_stopped', new Error('Replay stopped after an ambiguous write'));
      return;
    }
    if (decision === 'skip') {
      const normalizedTool = FSB_REPLAY_LEGACY_TOOL_MAP[step?.tool] || step?.tool;
      const logicalTab = fsbReplayLogicalTab(step);
      await fsbReplayRecordCheckpoint(session, step, { decision: 'skip', skipped: true }, false, 'skipped', {
        nextStep: session.currentStep + 1,
        replayStatus: 'running',
        replayError: null,
        playbackPaused: false
      });
      if (normalizedTool === 'close_tab' && session.replayTabs?.[logicalTab]?.closed === true) {
        delete session.replayTabs[logicalTab];
      }
      session.status = 'replaying';
      await fsbReplayPersistCheckpoint(session, 'BEFORE_NEXT_ITERATION_SCHEDULE', null);
    } else {
      await fsbReplayQueueMutation(session, async () => {
        const stagedRun = fsbReplayClone(session.replayRun, {});
        stagedRun.status = 'running';
        stagedRun.error = null;
        stagedRun.nextStep = session.currentStep;
        const stagedPlayback = fsbReplayPlaybackSnapshot(session);
        if (stagedPlayback) {
          stagedPlayback.paused = false;
          stagedPlayback.interpolationTargetMs = stagedPlayback.positionMs;
        }
        const persistedRun = await fsbReplayPersistRun(session, stagedRun, stagedPlayback);
        if (persistedRun === false) throw new Error('Replay run persistence is unavailable');
        session.replayRun = persistedRun;
        if (session.playback && stagedPlayback) {
          session.playback.paused = false;
          session.playback.interpolationTargetMs = stagedPlayback.interpolationTargetMs;
        }
      });
      session.status = 'replaying';
      await fsbReplayPersistCheckpoint(session, 'BEFORE_NEXT_ITERATION_SCHEDULE', null);
    }
    sendResponse({ success: true, decision, nextStep: session.currentStep });
    fsbReplayWakePlayback(session);
    fsbReplayStartExecution(session);
  } catch (error) {
    sendResponse({ success: false, error: error && error.message ? error.message : String(error) });
  }
}

function fsbReplayCanControl(session, sender) {
  if (fsbReplayIsTrustedUiSender(sender)) return true;
  const senderTabId = sender?.tab?.id;
  return Number.isFinite(senderTabId) && fsbReplayOverlayTabIds(session).includes(senderTabId);
}

async function handleReplayControl(request, sender, sendResponse) {
  const session = activeSessions.get(request?.sessionId);
  if (!session || session.isReplay !== true || !['replaying', 'replay_paused'].includes(session.status)) {
    sendResponse({ success: false, error: 'Replay is no longer active' });
    return;
  }
  if (!fsbReplayCanControl(session, sender)) {
    sendResponse({ success: false, error: 'Replay controls are only available on an owned replay tab' });
    return;
  }
  if (session.status === 'replay_paused') {
    sendResponse({ success: false, error: 'Choose Retry, Skip, or Stop in the FSB card on the page' });
    return;
  }
  if (!session.playback) {
    sendResponse({ success: false, error: 'Replay playback state is unavailable' });
    return;
  }
  const command = request?.command;
  try {
    if (!['pause', 'play', 'setSpeed', 'seek'].includes(command)) {
      throw new Error('Unknown replay control');
    }
    if (command === 'setSpeed' && !FSB_REPLAY_SPEEDS.includes(Number(request?.speed))) {
      throw new Error('Replay speed must be 0.5x, 1x, 2x, 4x, or 8x');
    }
    if (command === 'seek' && !Number.isFinite(Number(request?.positionMs))) {
      throw new Error('Replay seek position is invalid');
    }

    const committedPlayback = await fsbReplayQueueControl(session, async () => {
      if (activeSessions.get(session.replaySessionId) !== session ||
          session.isTerminating || session.status !== 'replaying') {
        throw new Error('Replay is no longer active');
      }
      const currentPlayback = session.playback;
      const stagedPlayback = fsbReplayPlaybackSnapshot(session);
      if (!currentPlayback || !stagedPlayback) {
        throw new Error('Replay playback state is unavailable');
      }
      if (command === 'pause') {
        stagedPlayback.paused = true;
        stagedPlayback.interpolationTargetMs = stagedPlayback.positionMs;
      } else if (command === 'play') {
        stagedPlayback.paused = false;
        stagedPlayback.interpolationTargetMs = stagedPlayback.positionMs;
      } else if (command === 'setSpeed') {
        stagedPlayback.speed = Number(request.speed);
      } else {
        const requestedPosition = Number(request.positionMs);
        if (requestedPosition < currentPlayback.positionMs - FSB_REPLAY_SEEK_EPSILON_MS) {
          throw new Error('Replay can only seek forward because completed browser actions cannot be undone');
        }
        stagedPlayback.positionMs = Math.max(
          stagedPlayback.positionMs,
          Math.min(currentPlayback.durationMs, requestedPosition)
        );
        stagedPlayback.interpolationTargetMs = stagedPlayback.positionMs;
      }

      const persistedRun = await fsbReplayPersistRun(session, session.replayRun, stagedPlayback);
      if (persistedRun === false) throw new Error('Replay run persistence is unavailable');
      if (activeSessions.get(session.replaySessionId) !== session ||
          session.isTerminating || session.status !== 'replaying') {
        throw new Error('Replay is no longer active');
      }
      session.replayRun = persistedRun;
      currentPlayback.speed = stagedPlayback.speed;
      currentPlayback.paused = stagedPlayback.paused;
      currentPlayback.positionMs = Math.max(currentPlayback.positionMs, stagedPlayback.positionMs);
      currentPlayback.interpolationTargetMs = Math.max(
        currentPlayback.positionMs,
        stagedPlayback.interpolationTargetMs
      );
      const step = session.replaySteps[session.currentStep] || null;
      fsbReplayBroadcastProgress(
        session,
        step,
        Math.min(session.currentStep, Math.max(0, session.totalSteps - 1)),
        currentPlayback.paused
          ? 'Replay paused'
          : `Replaying at ${fsbReplayNormalizeSpeed(currentPlayback.speed)}x`
      );
      return fsbReplayPlaybackSnapshot(session);
    });
    sendResponse({ success: true, playback: committedPlayback });
  } catch (error) {
    sendResponse({ success: false, error: error?.message || String(error) });
  }
}

async function fsbReplayReclaimOwnedTab(state, tab) {
  const registry = globalThis.fsbAgentRegistryInstance;
  if (!registry || typeof registry.bindTab !== 'function') {
    throw new Error('Replay recovery cannot access tab ownership');
  }
  let agentId = state.replayAgentId;
  const currentOwner = typeof registry.getOwner === 'function' ? registry.getOwner(tab.id) : null;
  if (currentOwner && currentOwner !== agentId) {
    throw new Error('Replay recovery refused a tab now owned by another agent');
  }
  if (!agentId) {
    throw new Error('Replay recovery could not reserve an agent');
  }
  const binding = await registry.bindTab(agentId, tab.id);
  if (!binding || binding.success === false) {
    throw new Error(binding?.error || 'Replay recovery could not reclaim its tab');
  }
  return { tab, agentId, ownershipToken: binding.ownershipToken || null };
}

async function fsbReplayReclaimOwnedTabs(state, options) {
  options = options && typeof options === 'object' ? options : {};
  const recorded = Array.isArray(state.logicalTabs)
    ? state.logicalTabs
    : [{ logicalTab: 'primary', tabId: state.targetTabId, expectedOrigin: state.expectedOrigin || null }];
  const allowMissingCloseLogicalTab = typeof options.allowMissingCloseLogicalTab === 'string'
    ? options.allowMissingCloseLogicalTab
    : null;
  const replayTabs = {};
  let agentId = state.replayAgentId;
  let bootstrapOwned = null;
  let bootstrapLogicalTab = null;
  let firstOwned = null;
  let firstLogicalTab = null;
  const eligibleTabs = [];
  const registry = globalThis.fsbAgentRegistryInstance;
  try {
    for (const item of recorded) {
      const logicalTab = item.logicalTab || 'primary';
      let tab;
      try {
        tab = await chrome.tabs.get(item.tabId);
      } catch (error) {
        if (logicalTab === allowMissingCloseLogicalTab) {
          replayTabs[logicalTab] = {
            logicalTab,
            tabId: item.tabId,
            ownershipToken: null,
            expectedOrigin: item.expectedOrigin || null,
            closed: true
          };
          continue;
        }
        throw new Error(`Replay recovery target ${logicalTab} is missing or restricted`);
      }
      if (!tab || !fsbReplayOrigin(tab.url || tab.pendingUrl)) {
        throw new Error(`Replay recovery target ${logicalTab} is missing or restricted`);
      }
      eligibleTabs.push({ item, tab });
    }

    if (allowMissingCloseLogicalTab &&
        !eligibleTabs.some(({ item }) => (item.logicalTab || 'primary') === allowMissingCloseLogicalTab) &&
        !replayTabs[allowMissingCloseLogicalTab]) {
      replayTabs[allowMissingCloseLogicalTab] = {
        logicalTab: allowMissingCloseLogicalTab,
        tabId: null,
        ownershipToken: null,
        expectedOrigin: null,
        closed: true
      };
    }

    if (!registry || typeof registry.bindTab !== 'function') {
      throw new Error('Replay recovery cannot access tab ownership');
    }
    if (!agentId || typeof registry.hasAgent !== 'function' || !registry.hasAgent(agentId)) {
      if (typeof registry.registerAgent !== 'function') {
        throw new Error('Replay recovery cannot reserve an agent');
      }
      const registration = await registry.registerAgent();
      if (!registration || registration.error || !registration.agentId) {
        throw new Error(registration?.error || 'Replay recovery could not reserve an agent');
      }
      agentId = registration.agentId;
    }

    for (const { item, tab } of eligibleTabs) {
      const reclaimed = await fsbReplayReclaimOwnedTab(
        Object.assign({}, state, { replayAgentId: agentId }),
        tab
      );
      agentId = reclaimed.agentId;
      const logicalTab = item.logicalTab || 'primary';
      replayTabs[logicalTab] = {
        logicalTab,
        tabId: tab.id,
        ownershipToken: reclaimed.ownershipToken || null,
        expectedOrigin: item.expectedOrigin || fsbReplayOrigin(tab.url || tab.pendingUrl)
      };
      if (!firstOwned) {
        firstOwned = reclaimed;
        firstLogicalTab = logicalTab;
      }
      if (tab.id === state.targetTabId) {
        bootstrapOwned = reclaimed;
        bootstrapLogicalTab = logicalTab;
      }
    }
  } catch (error) {
    const failedAgentId = agentId;
    if (failedAgentId && registry && typeof registry.releaseAgent === 'function') {
      try { await registry.releaseAgent(failedAgentId, 'replay_recovery_failed'); } catch (_releaseError) { /* preserve original recovery failure */ }
    }
    throw error;
  }
  return {
    owned: bootstrapOwned || firstOwned || { tab: null, agentId, ownershipToken: null },
    replayTabs,
    bootstrapLogicalTab: bootstrapLogicalTab || firstLogicalTab || null
  };
}

async function fsbReplayClearRecoverySnapshots(replaySessionId) {
  if (!replaySessionId || typeof globalThis.FsbLatticeRuntimeAdapter?.createFsbLatticeRuntimeAdapter !== 'function') {
    return;
  }
  const adapter = globalThis.FsbLatticeRuntimeAdapter.createFsbLatticeRuntimeAdapter({
    sessionId: replaySessionId,
    fixedSlots: true,
    catalogKey: FSB_REPLAY_CHECKPOINT_CATALOG_KEY
  });
  if (adapter && typeof adapter.clearSnapshots === 'function') {
    await adapter.clearSnapshots();
  }
}

async function fsbReplayReleaseRecoveredTerminalAgent(agentId) {
  return fsbReplayReleaseAgentId(agentId, 'replay_terminal');
}

async function fsbReplayCleanupFailedRecovery(replaySessionId, session, owned, checkpointAgentId) {
  if (session) {
    session.status = 'replay_failed';
    if (session.replayRun) session.replayRun.status = 'replay_failed';
  }
  const recoveryAgentId = session?.replayAgentId || owned?.agentId || checkpointAgentId || null;
  const ownershipReleased = await fsbReplayReleaseAgentId(
    recoveryAgentId,
    session ? 'replay_terminal' : 'replay_recovery_failed'
  );
  if (session && activeSessions.get(replaySessionId) === session) {
    try {
      await cleanupSession(replaySessionId);
    } catch (_cleanupError) {
      activeSessions.delete(replaySessionId);
    } finally {
      if (activeSessions.get(replaySessionId) === session) activeSessions.delete(replaySessionId);
      const hasActiveSession = [...activeSessions.values()].some((candidate) =>
        candidate.status === 'running' || candidate.status === 'replaying'
      );
      if (!hasActiveSession) stopKeepAlive();
    }
  }
  return ownershipReleased;
}

function fsbOnGetPendingMcpReplayApprovals(request, sender, sendResponse) {
  if (!fsbReplayIsTrustedUiSender(sender)) {
    sendResponse({ success: false, error: 'Replay approvals require the extension UI' });
    return;
  }
  (async () => {
    try {
      sendResponse({ success: true, approvals: await fsbReadPendingMcpReplayApprovals() });
    } catch (error) {
      sendResponse({ success: false, error: error?.message || String(error) });
    }
  })();
  return true;
}

function fsbOnApproveMcpReplay(request, sender, sendResponse) {
  if (!fsbReplayIsTrustedUiSender(sender)) {
    sendResponse({ success: false, error: 'Replay approval requires the extension UI' });
    return;
  }
  (async () => {
    try {
      sendResponse(await fsbApprovePendingMcpReplay(request, sender));
    } catch (error) {
      sendResponse({ success: false, error: error?.message || String(error) });
    }
  })();
  return true;
}

function fsbOnCancelMcpReplay(request, sender, sendResponse) {
  if (!fsbReplayIsTrustedUiSender(sender)) {
    sendResponse({ success: false, error: 'Replay cancellation requires the extension UI' });
    return;
  }
  (async () => {
    try {
      await fsbRemovePendingMcpReplayApproval(request.requestId);
      sendResponse({ success: true });
    } catch (error) {
      sendResponse({ success: false, error: error?.message || String(error) });
    }
  })();
  return true;
}
