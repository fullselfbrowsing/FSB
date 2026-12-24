/**
 * Run attention: which tab of an autopilot run the user is shown
 * (self.FsbRunAttention; wired up as fsbRunAttention).
 *
 * The rule. The tab an autopilot run works in is the active tab of its window.
 * The harness sees to that, not the model: in such a run open_tab and
 * switch_tab take no `active` (WATCHED_TEXT in ai/loop-tools.js). When the user goes to
 * another tab, the run is left to work in the background and nothing pulls the
 * user back. It is followed again once the user returns to its tab.
 *
 * Whose choice an activation was. chrome.tabs.onActivated does not say who
 * brought a tab forward. Three are not the user's:
 *   the run's own tab       this module asked for it, or the user came back;
 *   a tab the run's call just opened (`spawned`)
 *                           Chrome brings a link's new tab forward by itself;
 *   the tab Chrome picks after such a tab closes.
 * Every other activation in the run's window is the user leaving.
 *
 * Windows. Only tabs change. A window is raised in one case: the run moves to
 * a tab in another window while the window it leaves has the focus. The user
 * was looking at that one, so the view goes along. With another application in
 * front no window has the focus, and none is raised.
 *
 * Scope. ai/agent-loop-pi.js calls begin() for a run started from the bar.
 * An MCP client's run_task run never begins here, so every other call is a
 * no-op for it and its tabs open as its model asks, as before.
 *
 * create(deps) makes an instance. deps:
 *   chrome   tabs and windows;
 *   now      a clock, for tests.
 */
(function (root) {
  'use strict';

  // How long after one of the run's calls opened a tab its coming forward is
  // the browser's doing.
  const SPAWN_MS = 3000;
  // How long after such a tab closed the tab Chrome picks next is not the
  // user's choice.
  const CLOSE_MS = 1000;

  function create(deps) {
    const chromeApi = deps.chrome;
    const now = deps.now || Date.now;
    const runs = new Map();   // sessionId -> { tab(), away, windowId, spawned, closedAt, changes, ready }

    async function tabInfo(tabId) {
      try { return await chromeApi.tabs.get(tabId); } catch (_error) { return null; }
    }

    async function front(tabId) {
      try {
        await chromeApi.tabs.update(tabId, { active: true });
        return true;
      } catch (_error) {
        return false;   // the tab is gone; the run finds that out by itself
      }
    }

    /**
     * A run starts. `tab` returns the tab it works in now. A run that starts
     * in a tab the user is not on, such as a queued follow-up, starts as left.
     */
    function begin(sessionId, tab) {
      const run = { tab, away: false, windowId: null, spawned: new Map(), closedAt: 0, changes: 0, ready: null };
      runs.set(sessionId, run);
      const seen = run.changes;
      run.ready = tabInfo(tab()).then((info) => {
        if (!info || runs.get(sessionId) !== run) return;
        if (run.windowId === null) run.windowId = info.windowId;
        // An activation that came meanwhile knows better than this read.
        if (run.changes === seen && info.active === false) run.away = true;
      });
      return run.ready;
    }

    function end(sessionId) {
      runs.delete(sessionId);
    }

    /** One of the run's calls opened this tab. */
    function spawned(sessionId, tabId) {
      const run = runs.get(sessionId);
      if (run && Number.isInteger(tabId)) run.spawned.set(tabId, now());
    }

    /**
     * The run went to another tab (open_tab, switch_tab). Brings it forward
     * unless the user has left. `fromWindowId`: the window of the tab it left.
     * Resolves whether the tab was shown.
     */
    async function moved(sessionId, fromWindowId) {
      const run = runs.get(sessionId);
      if (!run) return false;
      await run.ready;
      const info = await tabInfo(run.tab());
      if (!info || runs.get(sessionId) !== run) return false;
      run.windowId = info.windowId;
      // It went into the tab the user is on: they are with the run again.
      if (info.active === true) run.away = false;
      if (run.away) return false;
      if (info.active === false && !await front(info.id)) return false;
      if (Number.isInteger(fromWindowId) && fromWindowId !== info.windowId) {
        try {
          const left = await chromeApi.windows.get(fromWindowId);
          if (left && left.focused === true) await chromeApi.windows.update(info.windowId, { focused: true });
        } catch (_error) { /* the tab is in front in its own window */ }
      }
      return true;
    }

    /**
     * Before a call of the run in its tab. `info`: that tab, as chrome.tabs.get
     * gave it. A tab that is behind another without the user having left, such
     * as behind one its last click opened, comes forward. Resolves whether it did.
     */
    async function acting(sessionId, info) {
      const run = runs.get(sessionId);
      if (!run || !info) return false;
      await run.ready;
      if (runs.get(sessionId) !== run || info.id !== run.tab()) return false;
      run.windowId = info.windowId;
      if (info.active === true) run.away = false;
      if (run.away || info.active !== false) return false;
      return front(info.id);
    }

    /** chrome.tabs.onActivated. */
    function onActivated(activeInfo) {
      if (!activeInfo || !Number.isInteger(activeInfo.tabId)) return;
      const { tabId, windowId } = activeInfo;
      for (const [sessionId, run] of runs) {
        const mine = run.tab();
        if (tabId === mine) {
          run.away = false;
          run.windowId = windowId;
          run.changes += 1;
          continue;
        }
        if (run.windowId !== null && run.windowId !== windowId) continue;   // another window's tabs
        const opened = run.spawned.get(tabId);
        if (opened !== undefined && now() - opened < SPAWN_MS) continue;
        if (now() - run.closedAt < CLOSE_MS) continue;
        if (run.windowId === windowId) {
          run.away = true;
          run.changes += 1;
          continue;
        }
        // The window of the run's tab is not read yet.
        const seen = run.changes;
        tabInfo(mine).then((info) => {
          if (!info || runs.get(sessionId) !== run || run.changes !== seen || run.tab() !== mine) return;
          if (info.windowId === windowId && info.active === false) run.away = true;
        });
      }
    }

    /** chrome.tabs.onRemoved. */
    function onRemoved(tabId) {
      for (const run of runs.values()) {
        if (run.spawned.delete(tabId)) run.closedAt = now();
      }
    }

    /** Whether the user has left the run, for tests and logs. */
    function away(sessionId) {
      const run = runs.get(sessionId);
      return !!run && run.away;
    }

    return { begin, end, spawned, moved, acting, onActivated, onRemoved, away };
  }

  const exported = { create, SPAWN_MS, CLOSE_MS };
  root.FsbRunAttention = exported;
  if (typeof module !== 'undefined' && module.exports) module.exports = exported;
})(typeof globalThis !== 'undefined' ? globalThis : self);
