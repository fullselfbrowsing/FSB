/**
 * JavaScript dialogs in FSB-controlled tabs.
 *
 * alert(), confirm(), prompt() and the "Leave site?" dialog of a beforeunload
 * handler block their page. Until the dialog is answered, the page's scripts,
 * FSB's content script and every debugger command that needs the renderer
 * wait. In a tab FSB controls, Chrome waits for the answer even while the tab
 * is in the background; it brings the tab forward only for "Leave site?".
 *
 * Chrome reports a dialog to FSB's debugger session only when the session's
 * Page domain was enabled before the dialog opened, so debugger-sessions.js
 * calls enable() as soon as it holds a tab. This module keeps the open dialog
 * of each tab. The MCP bridge uses it to refuse calls that would wait on the
 * page and to say why, and to answer the dialog when the agent asks with the
 * keyboard tools. FSB never answers a dialog on its own, except that close_tab
 * closes a tab whose page asks "Leave site?", since closing the tab leaves it
 * (a close that close_tab refuses answers nothing).
 *
 * The built-in autopilot does not answer dialogs either. It listens to
 * onOpened and onClosed, waits for the user's answer and tells its model what
 * that was (ai/loop-tools.js watchBoxes).
 *
 * Safari has no debugger, so nothing can hold a dialog open there. A guard in
 * the page (background.js fsbDialogGuardInPage) answers each at once instead:
 * confirm and prompt with Cancel. The action's answer reports them, and
 * noteAnswered keeps the last one dismissed on each tab. When the agent's
 * very next call is press_key Enter or press_enter, stepFor answers it with
 * { arm }: carryOut presses nothing and arms the next dialog on the tab to be
 * accepted, and takeArmed hands that to the next action (insert_text before
 * it sets a prompt's reply). Any other action lets the dismissed dialog go,
 * invoke_capability with a capability that writes among them
 * (forgetDismissed); reads (refusal) keep it, a capability that reads too.
 */
(function initDialogWatch(root) {
  'use strict';

  const TYPES = new Set(['alert', 'confirm', 'prompt', 'beforeunload']);
  const TEXT_LIMIT = 200;
  const COMMAND_TIMEOUT_MS = 2000;
  // Page.enable answers at once unless a dialog is already open.
  const ENABLE_TIMEOUT_MS = 1000;

  const open = new Map();
  // A dialog FSB told an agent about that closed without FSB answering it:
  // the user answered it, or its page went away. When the agent's next call
  // on the tab answers a dialog, it presses nothing on the page.
  const closedUnanswered = new Map();
  const openListeners = new Set();
  const closeListeners = new Set();
  // Safari: the last confirm or prompt the page guard answered with Cancel,
  // and the accept an agent asked for, by tab (see the header).
  const dismissed = new Map();
  const armed = new Map();
  const ARM_TTL_MS = 60000;

  // The shape chrome events have, so the navigation waits can listen() to it.
  const eventOf = (listeners) => Object.freeze({
    addListener(listener) { if (typeof listener === 'function') listeners.add(listener); },
    removeListener(listener) { listeners.delete(listener); },
    hasListener(listener) { return listeners.has(listener); }
  });
  // Listeners get (tabId, dialog) for each dialog that opens.
  const onOpened = eventOf(openListeners);
  // And (tabId, dialog, accepted) once it is gone: true for OK or Leave, false
  // for Cancel or Stay, null when it went without an answer FSB saw (its page,
  // its tab or FSB's debugger session went away). Never a prompt's reply.
  // A box in a tab behind another waits like one in front. Chrome answers an
  // alert or a confirm there by itself, but not with a debugger on the tab.
  const onClosed = eventOf(closeListeners);

  function tell(listeners, ...args) {
    for (const listener of [...listeners]) {
      try { listener(...args); } catch (_error) { /* one listener never stops the rest */ }
    }
  }

  function clip(text) {
    const value = typeof text === 'string' ? text.replace(/\s+/g, ' ').trim() : '';
    return value.length > TEXT_LIMIT ? `${value.slice(0, TEXT_LIMIT - 1)}…` : value;
  }

  // What a result says about a dialog: never the page URL, nor a prompt answer.
  function describe(dialog) {
    const shown = { type: dialog.type, message: dialog.message };
    if (dialog.type === 'prompt') shown.defaultPrompt = dialog.defaultPrompt;
    return shown;
  }

  function send(tabId, method, params, timeoutMs = COMMAND_TIMEOUT_MS) {
    let timer;
    return Promise.race([
      root.chrome.debugger.sendCommand({ tabId }, method, params || {}),
      new Promise((_, reject) => { timer = setTimeout(() => reject(new Error(`${method} timed out`)), timeoutMs); })
    ]).finally(() => clearTimeout(timer));
  }

  // Takes the open dialog of a tab out and tells who listens. Every way a
  // dialog goes comes through here, so each is told once.
  function takeOut(tabId, accepted) {
    const dialog = open.get(tabId);
    if (!dialog) return null;
    open.delete(tabId);
    tell(closeListeners, tabId, describe(dialog), typeof accepted === 'boolean' ? accepted : null);
    return dialog;
  }

  function forget(tabId, accepted) {
    closedUnanswered.delete(tabId);
    dismissed.delete(tabId);
    armed.delete(tabId);
    takeOut(tabId, accepted);
  }

  // The dialog went away without FSB answering it.
  function gone(tabId, accepted) {
    const dialog = takeOut(tabId, accepted);
    if (dialog && dialog.reported && !dialog.answering) closedUnanswered.set(tabId, describe(dialog));
  }

  // The open dialog of a tab, marked as one an agent has been told about.
  function told(tabId) {
    const dialog = open.get(tabId);
    if (dialog) dialog.reported = true;
    return dialog;
  }

  function handleEvent(source, method, params) {
    const tabId = source && source.tabId;
    if (!Number.isFinite(tabId)) return;
    if (method === 'Page.javascriptDialogOpening') {
      const type = params && TYPES.has(params.type) ? params.type : 'alert';
      const dialog = { type, message: clip(params && params.message), openedAt: Date.now() };
      if (type === 'prompt') {
        dialog.defaultPrompt = clip(params && params.defaultPrompt);
        // Results show the shortened copy; the answer gives the page its own text.
        dialog.rawDefaultPrompt = params && typeof params.defaultPrompt === 'string' ? params.defaultPrompt : '';
      }
      takeOut(tabId);   // one whose close went unseen
      open.set(tabId, dialog);
      closedUnanswered.delete(tabId);
      tell(openListeners, tabId, describe(dialog));
    } else if (method === 'Page.javascriptDialogClosed') {
      gone(tabId, params && params.result);
    } else if (method === 'Inspector.targetCrashed') {
      gone(tabId);
    } else if (method === 'Page.frameNavigated' && params && params.frame && !params.frame.parentId) {
      // A new document in the main frame: the old one's dialog went with it.
      gone(tabId);
    }
  }

  // Sends Page.enable on a tab FSB holds a debugger session on. Best effort:
  // false when the command failed or did not answer in time.
  //
  // Page.enable does not answer while a dialog is open, so one kept from
  // before this call has closed unseen: FSB detached on its own (which fires
  // no onDetach), and its close came while no session listened. A dialog that
  // opens while the command is on its way replaces the kept one and stays.
  async function enable(tabId) {
    const kept = open.get(tabId);
    try {
      await send(tabId, 'Page.enable', {}, ENABLE_TIMEOUT_MS);
    } catch (_error) {
      return false;
    }
    if (kept && open.get(tabId) === kept) gone(tabId);
    return true;
  }

  function current(tabId) {
    const dialog = open.get(tabId);
    return dialog ? describe(dialog) : null;
  }

  function named(dialog) {
    const text = dialog.message ? ` ("${dialog.message}")` : '';
    switch (dialog.type) {
      case 'beforeunload': return 'A "Leave site?" dialog';
      case 'confirm': return `A JavaScript confirm dialog${text}`;
      case 'prompt': return `A JavaScript prompt${text}`;
      default: return `A JavaScript alert${text}`;
    }
  }

  function howToAnswer(dialog) {
    switch (dialog.type) {
      case 'beforeunload':
        return 'press_key Enter leaves the page, losing changes it did not save, and press_key Escape stays on it.';
      case 'confirm':
        return 'press_key Enter accepts it (OK), and press_key Escape dismisses it (Cancel).';
      case 'prompt':
        return 'insert_text sets the reply, press_key Enter accepts the prompt, and press_key Escape dismisses it.';
      default:
        return 'press_key Enter or press_key Escape closes it.';
    }
  }

  // Also the check of a call that reaches the page: after one, a dialog that
  // closed earlier no longer stops an answer.
  function refusal(tabId, tool, reason) {
    const dialog = told(tabId);
    if (!dialog) {
      closedUnanswered.delete(tabId);
      // A read does not let a dismissed Safari dialog go: an agent reads the
      // page before it decides to accept (stepFor's dismissedStep).
      // invoke_capability checks here too, for a capability that reads or
      // writes; one that writes lets the dialog go itself (forgetDismissed).
      return null;
    }
    const blocked = reason || `${tool} cannot run until it is answered`;
    return {
      success: false,
      errorCode: 'DIALOG_OPEN',
      tool,
      tabId,
      dialog: describe(dialog),
      error: `${named(dialog)} is open on this tab, and its page waits for the answer, so ${blocked}.`,
      recoveryHint: `Answer it first: ${howToAnswer(dialog)} close_tab closes the tab instead.`
    };
  }

  // What a keyboard call says to a dialog: 'accept', 'dismiss', or null for
  // another key or a key with a modifier.
  function keyAnswer(tool, p) {
    if (tool === 'press_enter') return 'accept';
    if (tool !== 'press_key') return null;
    const key = typeof p.key === 'string' ? p.key.trim().toLowerCase() : '';
    // The MCP server sends ctrl, shift and alt as ctrlKey, shiftKey and altKey.
    if (['ctrl', 'shift', 'alt', 'meta'].some((name) => p[`${name}Key`] === true || p[name] === true)) return null;
    if (key === 'enter' || key === 'return') return 'accept';
    if (key === 'escape' || key === 'esc') return 'dismiss';
    return null;
  }

  // What a call may do on a tab with an open dialog: null when none is open;
  // otherwise { refusal }, { answer: { accept } }, { promptText } or { close }.
  // { alreadyClosed } is an answer to a dialog that closed without FSB.
  // open_tab and switch_tab never ask: they leave the page alone.
  function stepFor(tabId, tool, params) {
    const dialog = open.get(tabId);
    const p = params || {};
    if (!dialog) {
      const closed = closedUnanswered.get(tabId);
      if (!closed) return dismissedStep(tabId, tool, p);
      closedUnanswered.delete(tabId);
      const answers = keyAnswer(tool, p) || (tool === 'insert_text' && closed.type === 'prompt');
      return answers ? { alreadyClosed: closed } : null;
    }
    if (tool === 'close_tab') return { close: true };
    if (tool === 'press_enter' || tool === 'press_key') {
      const said = keyAnswer(tool, p);
      if (said) return { answer: { accept: said === 'accept' } };
      return { refusal: refusal(tabId, tool, 'only press_key Enter or press_key Escape, without modifiers, reaches it') };
    }
    if (tool === 'insert_text') {
      if (dialog.type === 'prompt') return { promptText: typeof p.text === 'string' ? p.text : String(p.text ?? '') };
      return { refusal: refusal(tabId, tool, 'insert_text cannot type into the page, and only a prompt takes text') };
    }
    return { refusal: refusal(tabId, tool) };
  }

  // Safari: what the call right after a dismissed confirm or prompt does.
  // press_key Enter or press_enter arms the next dialog to be accepted, and
  // insert_text keeps a prompt's reply for it; any other action lets it go.
  // Reads never come here, so reading the page first keeps it.
  function dismissedStep(tabId, tool, p) {
    const entry = dismissed.get(tabId);
    if (!entry) return null;
    if (tool === 'insert_text' && entry.dialog.type === 'prompt') {
      entry.promptText = typeof p.text === 'string' ? p.text : String(p.text ?? '');
      return { arm: { accept: false, dialog: entry.dialog, promptText: entry.promptText } };
    }
    dismissed.delete(tabId);
    if (keyAnswer(tool, p) !== 'accept') return null;
    return { arm: { accept: true, dialog: entry.dialog,
      ...(typeof entry.promptText === 'string' ? { promptText: entry.promptText } : {}) } };
  }

  // Safari: the dialogs an action's answer reports (content/messaging.js).
  // The last confirm or prompt decides: one answered with Cancel waits for
  // the agent's next call, one accepted needs nothing more.
  function noteAnswered(tabId, dialogs) {
    if (!Number.isFinite(tabId)) return;
    const list = Array.isArray(dialogs) ? dialogs : [dialogs];
    let last = null;
    for (const dialog of list) {
      if (dialog && (dialog.type === 'confirm' || dialog.type === 'prompt')) last = dialog;
    }
    if (!last) return;
    if (last.answer === 'accepted') {
      dismissed.delete(tabId);
      return;
    }
    const shown = { type: last.type, message: clip(last.message) };
    if (last.type === 'prompt') shown.defaultPrompt = clip(last.defaultPrompt);
    dismissed.set(tabId, { dialog: shown });
  }

  // Safari: an action that does not come through stepFor, invoke_capability
  // with a capability that writes, lets a dismissed dialog go as any other
  // action does, so a later press_key Enter is pressed on the page.
  function forgetDismissed(tabId) {
    dismissed.delete(tabId);
  }

  // Safari: the accept an agent asked for, for the next action on the tab to
  // carry to the page guard as its dialogPolicy; null when there is none or
  // it is over a minute old. Taken once.
  function takeArmed(tabId) {
    const policy = armed.get(tabId);
    armed.delete(tabId);
    if (!policy || policy.until <= Date.now()) return null;
    return { accept: true, ...(typeof policy.promptText === 'string' ? { promptText: policy.promptText } : {}) };
  }

  // Page.handleJavaScriptDialog. A prompt accepted without text of its own is
  // answered with the text it showed, as Enter in its field would.
  async function answer(tabId, { accept, promptText } = {}) {
    const dialog = open.get(tabId);
    if (!dialog) return { answered: false };
    const command = { accept: accept === true };
    // Its close event is FSB's own answer.
    dialog.answering = true;
    if (command.accept && dialog.type === 'prompt') {
      command.promptText = typeof promptText === 'string'
        ? promptText
        : (typeof dialog.promptText === 'string' ? dialog.promptText : dialog.rawDefaultPrompt || '');
    }
    try {
      await send(tabId, 'Page.handleJavaScriptDialog', command);
    } catch (error) {
      // "No dialog is showing": it was answered or closed meanwhile.
      if (/no dialog is showing/i.test(error && error.message)) {
        forget(tabId);
        return { answered: false, dialog: describe(dialog), closedMeanwhile: true };
      }
      dialog.answering = false;
      throw error;
    }
    if (open.get(tabId) === dialog) forget(tabId, command.accept);
    return { answered: true, dialog: describe(dialog), accepted: command.accept };
  }

  // Carries out a step from stepFor that answers the dialog or keeps a
  // prompt's text. Never touches the page otherwise.
  async function carryOut(tabId, tool, step) {
    if (step && step.arm) {
      if (step.arm.accept !== true) {
        return {
          success: true,
          tool,
          tabId,
          dialog: step.arm.dialog,
          note: 'Nothing was typed on the page: the prompt was already answered with Cancel. It takes this text '
            + 'when press_key Enter accepts the next prompt; then repeat the action that opened it.'
        };
      }
      armed.set(tabId, { promptText: step.arm.promptText, until: Date.now() + ARM_TTL_MS });
      return {
        success: true,
        tool,
        tabId,
        dialog: { ...step.arm.dialog, answer: 'accept next' },
        note: 'Nothing was pressed on the page: this browser answers a dialog as soon as it opens, and this one '
          + 'was answered with Cancel. The next dialog on this tab will be accepted, so repeat the action that '
          + 'opened it within a minute.'
      };
    }
    if (step && step.alreadyClosed) {
      return {
        success: true,
        tool,
        tabId,
        dialog: step.alreadyClosed,
        note: 'The dialog had already closed, so nothing was pressed. Read the page before acting on it.'
      };
    }
    if (step && typeof step.promptText === 'string') {
      const dialog = open.get(tabId);
      if (!dialog) return { success: true, tool, tabId, note: 'The prompt had already closed, so the text went nowhere.' };
      dialog.promptText = step.promptText;
      return {
        success: true,
        tool,
        tabId,
        dialog: describe(dialog),
        note: 'The prompt takes this text when press_key Enter accepts it.'
      };
    }
    const accept = !!(step && step.answer && step.answer.accept);
    let outcome;
    try {
      outcome = await answer(tabId, { accept });
    } catch (error) {
      const failed = refusal(tabId, tool, `FSB could not answer it (${error && error.message ? error.message : String(error)})`);
      return failed || { success: false, errorCode: 'DIALOG_OPEN', tool, tabId, error: 'FSB could not answer the dialog.' };
    }
    if (!outcome.answered) {
      return {
        success: true,
        tool,
        tabId,
        ...(outcome.dialog ? { dialog: outcome.dialog } : {}),
        note: 'The dialog had already closed, so nothing was pressed. Read the page before acting on it.'
      };
    }
    const shown = { ...outcome.dialog, answer: outcome.accepted ? 'accepted' : 'dismissed' };
    const result = { success: true, tool, tabId, dialog: shown };
    if (outcome.dialog.type === 'beforeunload') {
      result.note = outcome.accepted
        ? 'The page is leaving. Read it, or call list_tabs, to see where the tab is now.'
        : 'The page stays, and the navigation that asked was cancelled.';
    }
    return result;
  }

  // What the result of a tool gains when a dialog opened while it ran.
  function openedDuring(tool, dialog) {
    return {
      dialog: describe(dialog),
      note: `${named(dialog)} opened during ${tool}, and the page waits for the answer before anything else runs there. ${howToAnswer(dialog)}`
    };
  }

  // The same for the dialog open on a tab now, or null when there is none.
  function duringTool(tabId, tool) {
    const dialog = told(tabId);
    return dialog ? openedDuring(tool, dialog) : null;
  }

  // Runs an action, and ends it when a dialog opens on its tab: the action
  // cannot finish until the dialog is answered, and the call that answers it
  // would wait behind this one. The action's own answer, which comes after
  // the dialog closes, is dropped.
  async function race(tabId, tool, run) {
    // One that opened after the call was checked: the action would wait.
    if (open.has(tabId)) return refusal(tabId, tool);
    let listener;
    const opened = new Promise((resolve) => {
      listener = (openedTabId, dialog) => { if (openedTabId === tabId) resolve(dialog); };
      openListeners.add(listener);
    });
    const running = Promise.resolve().then(run);
    try {
      const winner = await Promise.race([
        running.then((result) => ({ result })),
        opened.then((dialog) => ({ dialog }))
      ]);
      if (!winner.dialog) return winner.result;
      running.catch(() => { /* answered after the dialog closed; nobody waits for it */ });
      return { success: true, tool, tabId, ...openedDuring(tool, told(tabId) || winner.dialog) };
    } finally {
      openListeners.delete(listener);
    }
  }

  // close_tab: Chrome does not close a tab while "Leave site?" is open on it.
  // One already open asks about a navigation, and a tab closed while that
  // navigation commits stays open, so it is answered with Stay. The close
  // then asks for itself, and closing the tab leaves the page anyway, so that
  // one is answered with Leave. Chrome closes a tab with any other dialog by
  // itself.
  //
  // refuse(), when given, is close_tab's own check (the active tab without
  // allow_active), asked only while "Leave site?" is open: Chrome brings such
  // a tab forward, and Stay would cancel the navigation for a close that is
  // then refused. Its refusal is the answer, and the dialog stays open. A
  // check that fails counts as none; the close route reports a tab that is gone.
  async function closing(tabId, run, refuse) {
    const leave = (openedTabId, dialog) => {
      if (openedTabId === tabId && dialog.type === 'beforeunload') answer(tabId, { accept: true }).catch(() => {});
    };
    const asking = open.get(tabId);
    if (asking && asking.type === 'beforeunload') {
      let refused = null;
      if (typeof refuse === 'function') {
        try { refused = await refuse(); } catch (_error) { refused = null; }
      }
      if (refused) return refused;
      await answer(tabId, { accept: false }).catch(() => {});
    }
    openListeners.add(leave);
    try {
      return await run();
    } finally {
      openListeners.delete(leave);
    }
  }

  // A navigation FSB started that a dialog stopped, usually "Leave site?".
  function blockedNavigation(tool, tabId, dialog) {
    const held = told(tabId);
    const shown = dialog && TYPES.has(dialog.type) ? dialog : (held || { type: 'alert', message: '' });
    const action = tool === 'refresh' ? 'reload' : 'navigation';
    const lead = shown.type === 'beforeunload'
      ? `The page asks "Leave site?" before it ${tool === 'refresh' ? 'reloads' : 'leaves'}, and the ${action} waits for the answer.`
      : `${named(shown)} opened during ${tool}, and the ${action} waits until it is answered.`;
    return {
      success: false,
      errorCode: 'DIALOG_OPEN',
      tool,
      tabId,
      dialog: describe(shown),
      error: lead,
      recoveryHint: `Answer it first: ${howToAnswer(shown)}`
    };
  }

  root.chrome?.debugger?.onEvent?.addListener(handleEvent);
  root.chrome?.debugger?.onDetach?.addListener((source) => { if (source) forget(source.tabId); });
  root.chrome?.tabs?.onRemoved?.addListener((tabId) => forget(tabId));

  const api = {
    enable,
    current,
    refusal,
    stepFor,
    answer,
    carryOut,
    race,
    duringTool,
    closing,
    blockedNavigation,
    onOpened,
    onClosed,
    handleEvent,
    forget: (tabId) => forget(tabId),
    noteAnswered,
    forgetDismissed,
    takeArmed
  };
  root.FsbDialogWatch = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : self);
