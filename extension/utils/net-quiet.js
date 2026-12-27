/**
 * Which requests a page starts while an agent's action runs, and when the
 * last of them ends.
 *
 * A click that fetches something changes the page only when the answer
 * arrives. The content script cannot see the page's own requests (it runs in
 * another world), so an action used to wait a fixed 450 ms in case one was on
 * its way. FSB already holds a debugger session on an agent's tab
 * (utils/debugger-sessions.js), and that session can report the tab's
 * requests: the action then waits for the requests it started and for no
 * others (ws/mcp-tool-dispatcher.js wrapWithChangeReport).
 *
 * The Network domain is on only while a watch is open, so a page's requests
 * do not wake the service worker between actions. A network capture
 * (utils/network-capture.js) uses the domain on the same session: whichever
 * of the two ends last switches it off. A tab with no ready session
 * (Safari, a tab the agent does not hold, DevTools in the way) gets no watch,
 * and the caller keeps its fixed wait.
 */
(function initNetQuiet(root) {
  'use strict';

  // The kinds of request whose answer usually changes what the page shows.
  // Images, fonts, media, pings, sockets and event streams are left out: they
  // either change nothing an agent reads, or never end.
  const COUNTED_TYPES = new Set(['XHR', 'Fetch', 'Document', 'Script']);
  const ENABLE_TIMEOUT_MS = 300;

  // How many bytes an answer says its body has, or null when it does not say.
  function announcedLength(response) {
    for (const [name, value] of Object.entries((response && response.headers) || {})) {
      if (name.toLowerCase() === 'content-length' && /^\s*\d+\s*$/.test(value)) return Number(value);
    }
    return null;
  }

  // tabId -> { entries: the open watches, enabled: the one Network.enable they share }
  const watches = new Map();

  function command(tabId, method, timeoutMs) {
    let timer = null;
    return Promise.race([
      root.chrome.debugger.sendCommand({ tabId }, method, {}),
      new Promise((_, reject) => { timer = setTimeout(() => reject(new Error(`${method} timed out`)), timeoutMs); })
    ]).finally(() => clearTimeout(timer));
  }

  function switchOff(tabId) {
    const sessions = root.FsbDebuggerSessions;
    if (!sessions || !sessions.isReady(tabId) || root.FsbNetworkCapture?.usesNetwork?.(tabId)) return;
    command(tabId, 'Network.disable', ENABLE_TIMEOUT_MS).catch(() => {});
  }

  /** True while a watch is open on the tab, so the domain has to stay on. */
  function watching(tabId) {
    return watches.has(tabId);
  }

  function createWatch(tabId) {
    // requestId -> { loaderId, frameId, length, received }: the document and
    // the frame it is for, how long its answer says it is, and how much came.
    const inFlight = new Map();
    let seen = 0;
    let lastActivityAt = 0;
    let lost = false;
    let waiters = [];
    const settle = () => {
      if (inFlight.size > 0 && !lost) return;
      const pending = waiters;
      waiters = [];
      for (const waiter of pending) waiter(true);
    };
    const over = (requestId) => {
      if (!inFlight.delete(requestId)) return;
      lastActivityAt = Date.now();
      settle();
    };
    return {
      tabId,
      started(requestId, loaderId, frameId) {
        // A redirect reports the same request again.
        if (!inFlight.has(requestId)) seen += 1;
        inFlight.set(requestId, { loaderId, frameId, length: null, received: 0 });
        lastActivityAt = Date.now();
      },
      // Chrome says that a request has ended once the page has read its answer.
      // A page may never read one (it only looks at the status, or at nothing),
      // and with no-store Chrome does not read it either. An answer that has
      // arrived whole is over all the same.
      answered(requestId, { length = null, bytes = 0 }) {
        const request = inFlight.get(requestId);
        if (!request) return;
        if (length !== null) request.length = length;
        request.received += bytes;
        if (request.length !== null && request.received >= request.length) over(requestId);
      },
      ended: over,
      // Requests whose end this session will not report.
      forget(matches) {
        let forgotten = false;
        for (const [requestId, request] of inFlight) {
          if (!matches(request)) continue;
          inFlight.delete(requestId);
          forgotten = true;
        }
        if (!forgotten) return;
        lastActivityAt = Date.now();
        settle();
      },
      // The session went away: nothing more can be learned, so nobody waits.
      drop() {
        lost = true;
        inFlight.clear();
        settle();
      },
      handle: {
        /** How many counted requests began since the watch opened. */
        seen: () => seen,
        /** True while one of them has not ended. */
        busy: () => !lost && inFlight.size > 0,
        /** When a counted request last began or ended (Date.now()), 0 for never. */
        lastActivityAt: () => lastActivityAt,
        /** Resolves true once none is in flight, false at `deadlineAt` (Date.now()). */
        idle(deadlineAt) {
          if (lost || inFlight.size === 0) return Promise.resolve(true);
          const left = deadlineAt - Date.now();
          if (!(left > 0)) return Promise.resolve(false);
          return new Promise((resolve) => {
            let timer = null;
            const waiter = (value) => { clearTimeout(timer); resolve(value); };
            timer = setTimeout(() => {
              waiters = waiters.filter((entry) => entry !== waiter);
              resolve(false);
            }, left);
            waiters.push(waiter);
          });
        },
        end: null
      }
    };
  }

  /**
   * Opens a watch on the tab's requests. Resolves null when the tab has no
   * ready debugger session or the Network domain cannot be switched on.
   */
  async function watch(tabId) {
    const sessions = root.FsbDebuggerSessions;
    if (!Number.isFinite(tabId) || !sessions || typeof sessions.isReady !== 'function') return null;
    if (!root.chrome || !root.chrome.debugger || typeof root.chrome.debugger.sendCommand !== 'function') return null;
    if (!sessions.isReady(tabId)) return null;
    const entry = createWatch(tabId);
    const shared = watches.get(tabId) || { entries: new Set(), enabled: null };
    // Ends these watches' hold on the tab, once: later ones start afresh.
    const letGo = () => {
      if (watches.get(tabId) !== shared) return;
      watches.delete(tabId);
      switchOff(tabId);
    };
    // Registered before the command, so no request slips in between.
    watches.set(tabId, shared);
    shared.entries.add(entry);
    entry.handle.end = () => {
      if (shared.entries.delete(entry) && shared.entries.size === 0) letGo();
    };
    if (!shared.enabled) shared.enabled = command(tabId, 'Network.enable', ENABLE_TIMEOUT_MS);
    try {
      // Every watch waits for it: one that opened while the domain was being
      // switched on sees no more than the first when that fails.
      await shared.enabled;
    } catch (_error) {
      shared.entries.delete(entry);
      letGo();
      return null;
    }
    return entry.handle;
  }

  function handleEvent(source, method, params) {
    const set = source && watches.get(source.tabId)?.entries;
    if (!set || !params) return;
    if (method === 'Network.requestWillBeSent') {
      if (!COUNTED_TYPES.has(params.type)) return;
      // An extension's own files, FSB's among them, which a content script
      // loads into the page.
      if (/^chrome-extension:/i.test(params.request?.url || '')) return;
      for (const entry of set) entry.started(params.requestId, params.loaderId, params.frameId);
    } else if (method === 'Network.responseReceived') {
      const length = announcedLength(params.response);
      for (const entry of set) entry.answered(params.requestId, { length });
    } else if (method === 'Network.dataReceived') {
      for (const entry of set) entry.answered(params.requestId, { bytes: Number(params.encodedDataLength) || 0 });
    } else if (method === 'Network.loadingFinished' || method === 'Network.loadingFailed') {
      for (const entry of set) entry.ended(params.requestId);
    } else if (method === 'Page.frameNavigated') {
      // A new page in the tab: what the page before it had asked for is over,
      // though its process may be gone before it could say so. (The Page
      // domain is on for utils/dialog-watch.js.)
      const frame = params.frame;
      if (!frame || frame.parentId || !frame.loaderId) return;
      for (const entry of set) entry.forget((request) => request.loaderId !== frame.loaderId);
    } else if (method === 'Page.frameDetached') {
      // A frame that was removed, or that moved to a process of its own (one
      // from another site does as its document arrives): this session hears
      // no more of it, not even that its document has arrived.
      for (const entry of set) entry.forget((request) => request.frameId === params.frameId);
    }
  }

  function handleDetach(source) {
    const set = source && watches.get(source.tabId)?.entries;
    if (!set) return;
    watches.delete(source.tabId);
    for (const entry of set) entry.drop();
  }

  root.chrome?.debugger?.onEvent?.addListener(handleEvent);
  root.chrome?.debugger?.onDetach?.addListener(handleDetach);

  const api = { watch, watching, _handleEvent: handleEvent, _handleDetach: handleDetach, COUNTED_TYPES };
  root.FsbNetQuiet = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : self);
