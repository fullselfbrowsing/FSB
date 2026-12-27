/** Shared debugger connections for FSB-controlled tabs. Callers hold the CDP lease. */
(function initDebuggerSessions(root) {
  'use strict';

  const sessions = new Map();
  const retained = new Set();
  // Sessions Chrome would not end when asked: it answers no command, not even
  // that one, while another extension's frame is on the page. The next attach
  // ends them first; Chrome would call the tab taken.
  const stranded = new Set();

  function owned(tabId) {
    return !!root.fsbAgentRegistryInstance?.getOwner?.(tabId);
  }

  // Chrome gives an extension no session on a page that holds a frame of
  // another extension, and ends the one it has when such a frame comes. Found
  // live: iCloud Passwords shows its list of logins in one on every page with a
  // login field, and leaves it there unseen once the field loses the focus.
  const fromForeignFrame = error => /extension:\/\/ URL of different extension/i.test(error?.message || '');
  const ATTACH_ATTEMPTS = 4;

  // Runs in the page, in each of its frames. Takes out the frames other
  // extensions put there, or only the hidden ones, and says how many.
  // The session brings the window its focus back (utils/visibility-lease.js),
  // and a field that has the focus would hear of it: the list would come right
  // back. So that field does not hear of the window's next focus.
  function takeOutForeignFrames(ownUrl, hiddenOnly) {
    const foreign = [];
    const search = (scope) => {
      for (const element of scope.querySelectorAll('*')) {
        if (!(element instanceof HTMLElement)) continue;
        if (/^i?frame$/.test(element.localName) && /^[a-z-]+-extension:\/\//i.test(element.src)) {
          if (!element.src.startsWith(ownUrl)) foreign.push(element);
          continue;
        }
        // A content script can look into closed roots as well.
        const shadow = globalThis.chrome?.dom?.openOrClosedShadowRoot?.(element) || element.shadowRoot;
        if (shadow) search(shadow);
      }
    };
    search(document);
    // One that is only scrolled out of view is not hidden.
    const shows = (frame) => {
      const rect = frame.getBoundingClientRect();
      return rect.width > 1 && rect.height > 1 && rect.right + scrollX > 0 && rect.bottom + scrollY > 0
        && frame.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true });
    };
    let taken = 0;
    for (const frame of foreign) {
      if (hiddenOnly && shows(frame)) continue;
      // With nothing else in its shadow root, the element that has the root
      // goes too: no empty box may stay over the page.
      const scope = frame.getRootNode();
      const alone = scope.host && [...scope.querySelectorAll('*')]
        .every((other) => other.contains(frame) || /^(style|link|script)$/.test(other.localName));
      (alone ? scope.host : frame).remove();
      taken += 1;
    }
    const armedAt = performance.now();
    let windowAt = null;
    const hush = (event) => {
      if (event.target === window) windowAt = event.timeStamp;
      else if (windowAt !== null && event.timeStamp - windowAt < 50) event.stopImmediatePropagation();
      if (event.type === 'focusin' || performance.now() - armedAt > 2000) {
        window.removeEventListener('focus', hush, true);
        window.removeEventListener('focusin', hush, true);
      }
    };
    window.addEventListener('focus', hush, true);
    window.addEventListener('focusin', hush, true);
    return taken;
  }

  // How many frames went. Only a tab an agent controls is touched, and in the
  // one in front a list that shows stays: the user can be using it.
  async function clearForeignFrames(tabId) {
    if (!owned(tabId)) return 0;
    const tab = await root.chrome.tabs.get(tabId);
    const inFront = tab.active && (await root.chrome.windows.get(tab.windowId)).state !== 'minimized';
    let timer;
    const answers = await Promise.race([
      root.chrome.scripting.executeScript({
        target: { tabId, allFrames: true },
        injectImmediately: true,
        func: takeOutForeignFrames,
        args: [root.chrome.runtime.getURL(''), inFront]
      }),
      new Promise(resolve => { timer = setTimeout(() => resolve([]), 1000); })
    ]).finally(() => clearTimeout(timer));
    return answers.reduce((sum, answer) => sum + (answer.result || 0), 0);
  }

  async function attachPastForeignFrames(target, protocol) {
    const tabId = target.tabId;
    let cleared = 0;
    for (let attempt = 1; ; attempt++) {
      try {
        if (stranded.has(tabId)) {
          await root.chrome.debugger.detach(target).catch(error => { if (fromForeignFrame(error)) throw error; });
          stranded.delete(tabId);
        }
        return await root.chrome.debugger.attach(target, protocol);
      } catch (error) {
        if (!fromForeignFrame(error)) throw error;
        const now = attempt < ATTACH_ATTEMPTS ? await clearForeignFrames(tabId).catch(() => 0) : 0;
        cleared += now;
        if (attempt >= ATTACH_ATTEMPTS || !cleared) {
          root.automationLogger?.debug('Another extension\'s frame keeps the debugger out', { tabId, cleared });
          throw Object.assign(new Error('Another browser extension has a frame of its own open on this page, often a password manager\'s list of logins. While it is open, Chrome lets FSB take no screenshot and send no native keys, text or clicks. Close it with press_key Escape or by moving the focus to another element, then retry.'), {
            code: 'FOREIGN_EXTENSION_FRAME', retryable: true, cause: error
          });
        }
        // They are gone from the page, and Chrome notices a moment later.
        if (!now) await new Promise(resolve => setTimeout(resolve, 50));
      }
    }
  }

  async function attach(target, protocol = '1.3') {
    const tabId = target.tabId;
    if (owned(tabId)) retained.add(tabId);
    const existing = sessions.get(tabId);
    if (existing) return existing.attaching;
    const state = { ready: false };
    sessions.set(tabId, state);
    state.attaching = attachPastForeignFrames(target, protocol).catch(error => {
      if (sessions.get(tabId) === state) sessions.delete(tabId);
      throw error;
    });
    return state.attaching;
  }

  async function detach(target, force = false) {
    const tabId = target.tabId;
    if (!force && (retained.has(tabId) || owned(tabId))) return;
    const state = sessions.get(tabId);
    if (!state) return; // Never detach a debugger this module did not attach.
    await state.attaching.catch(() => {});
    if (sessions.get(tabId) !== state) return;
    sessions.delete(tabId);
    // Chrome drops the visibility override together with the session.
    root.FsbVisibilityLease?.ended(tabId);
    try {
      await root.chrome.debugger.detach(target);
    } catch (error) {
      if (fromForeignFrame(error)) stranded.add(tabId);
      throw error;
    }
  }

  async function establish(tabId) {
    let timer;
    try {
      retained.add(tabId);
      await attach({ tabId });
      const state = sessions.get(tabId);
      if (state?.ready) {
        // A no-op while the lease is held; takes it again after it lapsed.
        await root.FsbVisibilityLease?.hold(tabId);
        return;
      }
      // Browser-side attach success precedes renderer initialization. Require
      // a renderer acknowledgement before allowing an action to start a loop.
      await Promise.race([
        root.chrome.debugger.sendCommand({ tabId }, 'Runtime.enable'),
        new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('Debugger session initialization timed out')), 2000); })
      ]);
      if (!state || sessions.get(tabId) !== state) throw new Error('Debugger detached during session initialization');
      state.ready = true;
      root.automationLogger?.debug('Controlled tab debugger established', { tabId });
      // Chrome reports a JavaScript dialog only to a session whose Page domain
      // was on before the dialog opened (dialog-watch.js). Best effort.
      await root.FsbDialogWatch?.enable(tabId);
      // From here the page renders as a visible one, wherever its tab is.
      // Taken before the caller navigates, so the destination page never
      // sees a hidden document.
      await root.FsbVisibilityLease?.hold(tabId);
    } catch (error) {
      retained.delete(tabId);
      try { await detach({ tabId }, true); } catch (_error) { /* target may have closed */ }
      throw error;
    } finally {
      clearTimeout(timer);
    }
  }

  async function retain(tabId) {
    const lease = await root.FsbCdpLease.acquire(tabId, { timeoutMs: 1000, holdMs: 5000 });
    try {
      await establish(tabId).catch(error => {
        if (!fromForeignFrame(error)) throw error;
        // The frame came while the session was opened: once more, past it.
        return establish(tabId);
      });
    } finally {
      lease.release();
    }
  }

  /**
   * Before an action: take the session of an agent's tab again if Chrome ended
   * it. Resolves to the refusal, or to null. Callers do not hold the CDP lease.
   */
  async function ensure(tabId) {
    if (root.FsbPlatform?.caps?.cdp === false || !owned(tabId) || sessions.get(tabId)?.ready) return null;
    try {
      await retain(tabId);
      return null;
    } catch (error) {
      root.automationLogger?.debug('Controlled tab debugger initialization failed', { tabId, error: error.message });
      return error;
    }
  }

  async function releaseUnowned() {
    for (const tabId of retained) {
      if (owned(tabId)) continue;
      retained.delete(tabId);
      await root.FsbCdpLease.run(tabId, async () => {
        // Ownership may change while waiting for an in-flight operation.
        if (!owned(tabId) && !retained.has(tabId)) await detach({ tabId });
      }).catch(() => {});
    }
  }

  function ended(tabId) {
    sessions.delete(tabId);
    retained.delete(tabId);
    stranded.delete(tabId);
  }

  root.chrome?.debugger?.onDetach?.addListener(source => ended(source.tabId));
  root.chrome?.tabs?.onRemoved?.addListener(tabId => ended(tabId));

  const api = { attach, detach, retain, ensure, releaseUnowned, takeOutForeignFrames,
    isAttachedTo: tabId => sessions.has(tabId),
    isReady: tabId => sessions.get(tabId)?.ready === true };
  root.FsbDebuggerSessions = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : self);
