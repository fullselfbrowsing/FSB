/**
 * Visibility lease for FSB-controlled tabs.
 *
 * A tab that is not the active tab of an on-screen window is hidden. Chrome
 * gives a hidden page no animation frames, delivers no IntersectionObserver or
 * ResizeObserver callbacks, runs no CSS transitions and slows its timers to
 * one a second, then one a minute. A page that renders only while visible
 * stays empty there, and native input sent to it is dropped.
 *
 * FSB holds a debugger session on every tab an agent controls. Through that
 * session this module asks Chrome to treat the page as visible and focused
 * (Emulation.setFocusEmulationEnabled). The tab stays where it is: it is not
 * activated, its window is not raised, and the user's tab keeps the real focus.
 * Chrome ends the override by itself when the debugger session ends.
 *
 * A page that renders costs CPU, so the lease lapses after a few minutes
 * without agent activity on the tab, and the agent's next action takes it
 * again. Advanced Settings can turn background rendering off.
 */
(function initVisibilityLease(root) {
  'use strict';

  // Stored setting; anything but false means on.
  const SETTING_KEY = 'fsbBackgroundRenderingEnabled';
  const COMMAND_TIMEOUT_MS = 1500;
  // The smallest screencast Chrome accepts. Its frames are never acknowledged.
  const PUMP_PARAMS = { format: 'jpeg', quality: 1, maxWidth: 16, maxHeight: 16, everyNthFrame: 1 };
  // Resolves once the page has drawn a frame.
  const SETTLE_EXPRESSION = 'new Promise(function (resolve) { requestAnimationFrame(function () { requestAnimationFrame(function () { resolve(true); }); }); })';

  const timing = {
    // The lease lapses after this long without agent activity on the tab.
    leaseIdleMs: 3 * 60 * 1000,
    // The frame pump stops after this long without agent activity on the tab.
    pumpIdleMs: 8000,
    // The longest wait for the first frame of a page that was hidden.
    settleMs: 500,
    // After Chrome refuses the override, activity on the tab waits this long
    // before asking again.
    retryAfterMs: 10000
  };

  const leases = new Map();
  const refusedAt = new Map();
  // null until the stored setting has been read.
  let enabled = null;
  let reading = null;

  function log(message, data) {
    root.automationLogger?.debug(message, data);
  }

  function send(tabId, method, params, timeoutMs = COMMAND_TIMEOUT_MS) {
    let timer;
    return Promise.race([
      root.chrome.debugger.sendCommand({ tabId }, method, params || {}),
      new Promise((_, reject) => { timer = setTimeout(() => reject(new Error(`${method} timed out`)), timeoutMs); })
    ]).finally(() => clearTimeout(timer));
  }

  function settingEnabled() {
    if (enabled !== null) return Promise.resolve(enabled);
    if (!reading) {
      reading = Promise.resolve()
        .then(() => root.chrome.storage.local.get(SETTING_KEY))
        .then(stored => !stored || stored[SETTING_KEY] !== false, () => true)
        .then(value => {
          // A change seen while the read was in flight is newer.
          if (enabled === null) enabled = value;
          reading = null;
          return enabled;
        });
    }
    return reading;
  }

  // An agent owns the tab and FSB's debugger session is attached to it.
  function controlled(tabId) {
    return !!(root.FsbDebuggerSessions?.isAttachedTo?.(tabId) && root.fsbAgentRegistryInstance?.getOwner?.(tabId));
  }

  function current(tabId, lease) {
    return leases.get(tabId) === lease;
  }

  function armIdle(tabId, lease) {
    clearTimeout(lease.idleTimer);
    lease.idleTimer = setTimeout(() => lapse(tabId, lease), timing.leaseIdleMs);
  }

  // Turn the override on, protect the tab from discard and, for a page that
  // was hidden until now, wait until it has drawn under the override.
  function take(tabId, lease) {
    lease.taking = (async () => {
      // Given back while the setting was read: nothing to turn on.
      if (!(await settingEnabled()) || !current(tabId, lease)) return false;
      await send(tabId, 'Emulation.setFocusEmulationEnabled', { enabled: true });
      if (!current(tabId, lease)) return false;
      lease.held = true;
      refusedAt.delete(tabId);
      let url = '';
      // A discarded tab loses its page, and its debugger session with it.
      try {
        const tab = await root.chrome.tabs.get(tabId);
        url = tab.pendingUrl || tab.url || '';
        if (tab.autoDiscardable !== false) {
          await root.chrome.tabs.update(tabId, { autoDiscardable: false });
          if (current(tabId, lease)) lease.restoreDiscardable = true;
          else root.chrome.tabs.update(tabId, { autoDiscardable: true }).catch(() => {});
        }
      } catch (_error) { /* the override still holds */ }
      // Pages react to becoming visible: they lay out, load lazy content and
      // start observers. Reading one before its first frame can miss that.
      if (url && !url.startsWith('about:blank') && current(tabId, lease)) {
        pump(tabId, lease);
        await send(tabId, 'Runtime.evaluate',
          { expression: SETTLE_EXPRESSION, awaitPromise: true, returnByValue: true }, timing.settleMs).catch(() => {});
      }
      if (!current(tabId, lease)) return false;
      log('Visibility lease held', { tabId });
      return true;
    })().catch(error => {
      refusedAt.set(tabId, Date.now());
      // A command that timed out may still land; this one is sent after it.
      send(tabId, 'Emulation.setFocusEmulationEnabled', { enabled: false }).catch(() => {});
      log('Visibility lease unavailable', { tabId, error: error && error.message });
      return false;
    }).then(held => {
      if (current(tabId, lease)) {
        lease.taking = null;
        if (held) armIdle(tabId, lease);
        else forget(tabId, lease, false);
      }
      return held;
    });
    return lease.taking;
  }

  /**
   * Take the lease for a tab FSB's debugger is attached to. Resolves true when
   * the page renders as a visible one, false when it does not (setting off,
   * the command refused, the session gone). Never throws: without the lease
   * the tab is driven hidden, as before.
   */
  function hold(tabId) {
    const existing = leases.get(tabId);
    if (existing) {
      if (existing.taking) return existing.taking;
      armIdle(tabId, existing);
      return Promise.resolve(existing.held);
    }
    const lease = {
      held: false, taking: null, pumping: null, pumpTimer: null, idleTimer: null, busy: 0, restoreDiscardable: false
    };
    leases.set(tabId, lease);
    return take(tabId, lease);
  }

  /**
   * Agent activity on a tab. Keeps the lease from lapsing, takes it again
   * after it lapsed, takes it for a controlled tab that has none yet, and keeps
   * frames coming for a few seconds. Resolves true when the page renders as a
   * visible one.
   */
  async function touch(tabId) {
    if (enabled === false) return false;
    let lease = leases.get(tabId);
    if (!lease) {
      if (!controlled(tabId)) return false;
      const refused = refusedAt.get(tabId);
      if (refused !== undefined && Date.now() - refused < timing.retryAfterMs) return false;
      if (!(await hold(tabId))) return false;
      lease = leases.get(tabId);
    } else if (lease.taking && !(await lease.taking)) {
      return false;
    }
    if (!lease || !lease.held || !current(tabId, lease)) return false;
    armIdle(tabId, lease);
    await pump(tabId, lease);
    return current(tabId, lease);
  }

  /**
   * Keep frames coming while the agent works on the tab. Under the override
   * alone, a background tab on Linux composites about once a second and
   * consecutive screenshots stall. An unacknowledged screencast keeps the
   * compositor running: Chrome sends three tiny frames and then no more, while
   * the page renders at the display rate. Each call restarts a quiet-period
   * timer; the pump stops when it runs out.
   */
  function pump(tabId, lease) {
    clearTimeout(lease.pumpTimer);
    lease.pumpTimer = setTimeout(() => quiet(tabId, lease), timing.pumpIdleMs);
    if (!lease.pumping) {
      const starting = send(tabId, 'Page.startScreencast', PUMP_PARAMS).then(() => true, () => {
        if (lease.pumping === starting) lease.pumping = null;
        return false;
      });
      lease.pumping = starting;
    }
    return lease.pumping;
  }

  function quiet(tabId, lease) {
    if (lease.busy > 0) {
      pump(tabId, lease);
      return;
    }
    clearTimeout(lease.pumpTimer);
    lease.pumpTimer = null;
    if (!lease.pumping) return;
    lease.pumping = null;
    if (current(tabId, lease)) send(tabId, 'Page.stopScreencast').catch(() => {});
  }

  /**
   * Run work with frames coming, lease or no lease. Chrome stalls every second
   * Page.captureScreenshot of a hidden tab whose page is not animating: the
   * capture waits for a frame that never comes. A screencast for the length of
   * the work prevents that, and does not make the page visible.
   */
  async function withFrames(tabId, work) {
    const lease = leases.get(tabId);
    if (lease?.pumping) {
      lease.busy += 1;
      pump(tabId, lease);
      try {
        return await work();
      } finally {
        lease.busy -= 1;
      }
    }
    let started = false;
    try {
      await send(tabId, 'Page.startScreencast', PUMP_PARAMS);
      started = true;
    } catch (_error) { /* the work runs without it */ }
    try {
      return await work();
    } finally {
      // Leave it running if the standing pump took over in the meantime.
      if (started && !leases.get(tabId)?.pumping) send(tabId, 'Page.stopScreencast').catch(() => {});
    }
  }

  function forget(tabId, lease, tabGone) {
    clearTimeout(lease.idleTimer);
    clearTimeout(lease.pumpTimer);
    if (current(tabId, lease)) leases.delete(tabId);
    if (!tabGone && lease.restoreDiscardable) {
      lease.restoreDiscardable = false;
      root.chrome.tabs.update(tabId, { autoDiscardable: true }).catch(() => {});
    }
  }

  // Turn the override off and keep the debugger session. The commands leave
  // together, so a lease taken again right after is sent after both.
  function giveBack(tabId, lease) {
    const wasOn = lease.held || !!lease.taking;
    const pumping = !!lease.pumping;
    lease.pumping = null;
    forget(tabId, lease, false);
    if (pumping) send(tabId, 'Page.stopScreencast').catch(() => {});
    if (!wasOn) return Promise.resolve();
    return send(tabId, 'Emulation.setFocusEmulationEnabled', { enabled: false }).then(() => {}, () => {});
  }

  // No agent activity for a while: the page rests as a hidden one again.
  function lapse(tabId, lease) {
    if (!current(tabId, lease)) return;
    if (lease.taking || lease.busy > 0) {
      armIdle(tabId, lease);
      return;
    }
    giveBack(tabId, lease);
    log('Visibility lease lapsed', { tabId });
  }

  /** Give the lease back while keeping the debugger session. */
  async function release(tabId) {
    const lease = leases.get(tabId);
    if (lease) await giveBack(tabId, lease);
  }

  /** The debugger session ended or the tab closed: Chrome has already dropped the override. */
  function drop(tabId, tabGone) {
    refusedAt.delete(tabId);
    const lease = leases.get(tabId);
    if (!lease) return;
    lease.pumping = null;
    forget(tabId, lease, tabGone);
    log('Visibility lease ended', { tabId });
  }

  function onSettingChanged(changes, area) {
    if (area !== 'local' || !changes || !Object.prototype.hasOwnProperty.call(changes, SETTING_KEY)) return;
    enabled = changes[SETTING_KEY].newValue !== false;
    if (enabled) return;
    refusedAt.clear();
    for (const [tabId, lease] of [...leases]) giveBack(tabId, lease);
    log('Background rendering turned off', {});
  }

  root.chrome?.debugger?.onDetach?.addListener(source => drop(source.tabId, false));
  root.chrome?.tabs?.onRemoved?.addListener(tabId => drop(tabId, true));
  root.chrome?.storage?.onChanged?.addListener(onSettingChanged);

  const api = {
    SETTING_KEY,
    hold, touch, release, withFrames,
    // For the module that owns the debugger session: Chrome reports a detach
    // the extension did not ask for, but not one it asked for itself.
    ended: tabId => drop(tabId, false),
    isHeld: tabId => leases.get(tabId)?.held === true,
    isPumping: tabId => !!leases.get(tabId)?.pumping,
    _setTimingForTest: overrides => Object.assign(timing, overrides)
  };
  root.FsbVisibilityLease = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : self);
