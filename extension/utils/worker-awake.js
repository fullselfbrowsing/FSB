/**
 * Safari only: looks after what keeps the worker loaded while a task runs.
 *
 * Safari unloads an extension's worker thirty seconds after the last event it
 * got, unless a page holds a port to it and the worker wrote to one of its
 * ports within the last two minutes (WebKit: unloadBackgroundContentIfPossible).
 * Every page that FSB's scripts run in holds such a port (content/lifecycle.js),
 * and background.js writes to each of them every three seconds. So the worker
 * stays for as long as one of those pages does, and a task's own tab is one.
 *
 * What that leaves is a task with no such page: its tab shows something FSB's
 * scripts cannot run in, or they are not in yet. While something holds the
 * worker (a task, later the microphone), this module looks every twenty
 * seconds. With no page left it puts FSB's scripts into the tabs at work, and
 * it logs when the hold is lost and when it is back, so a task that was cut
 * short can be read from an exported log.
 *
 * scripts/build-safari.mjs inlines this file into Safari's worker; Chrome's
 * never loads it. One global: FsbWorkerAwake.
 */
(function (root) {
  'use strict';

  const EVERY_MS = 20000;

  /**
   * @param {Object} deps
   *   pages()        how many pages hold a port to the worker now
   *   tabs()         the ids of the tabs at work
   *   inject(tabId)  puts FSB's scripts into a tab; may reject
   *   log(message, data)
   *   everyMs, setInterval, clearInterval: for tests
   */
  function create(deps) {
    const every = deps.everyMs > 0 ? deps.everyMs : EVERY_MS;
    const setTick = deps.setInterval || ((fn, ms) => setInterval(fn, ms));
    const clearTick = deps.clearInterval || ((id) => clearInterval(id));
    const log = typeof deps.log === 'function' ? deps.log : () => {};
    const reasons = new Set();
    let timer = null;
    let held = null;       // what the last look found; null before the first
    let looking = null;

    function note(now, pages) {
      if (held === now) return;
      const first = held === null;
      held = now;
      if (!now) log('No page holds the worker: Safari may unload it', { reasons: Array.from(reasons) });
      else if (!first) log('A page holds the worker again', { pages });
    }

    /** One look. Resolves whether a page holds the worker when it is done. */
    function look() {
      if (looking) return looking;
      looking = (async () => {
        let pages = deps.pages();
        if (pages === 0) {
          note(false, 0);
          for (const tabId of deps.tabs()) {
            try { await deps.inject(tabId); } catch (_error) { /* a page FSB cannot run in */ }
          }
          pages = deps.pages();
        }
        if (pages > 0) note(true, pages);
        return pages > 0;
      })().finally(() => { looking = null; });
      return looking;
    }

    /** Something needs the worker from now on: a task, the microphone. */
    function hold(reason) {
      reasons.add(String(reason));
      if (timer !== null) return;
      timer = setTick(() => { look().catch(() => {}); }, every);
      look().catch(() => {});
    }

    function release(reason) {
      reasons.delete(String(reason));
      if (reasons.size || timer === null) return;
      clearTick(timer);
      timer = null;
      held = null;
    }

    return { hold, release, look, holding: () => reasons.size > 0 };
  }

  const api = Object.freeze({ create, EVERY_MS });
  root.FsbWorkerAwake = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : self);
