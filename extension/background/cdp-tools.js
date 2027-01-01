/**
 * Handle CDP-based text insertion for stubborn editors (Slack, Notion, Google Docs, etc.)
 * Uses Chrome DevTools Protocol for guaranteed keystroke delivery
 * @param {Object} request - The request object containing text to insert
 * @param {Object} sender - The message sender
 * @param {Function} sendResponse - Function to send response
 */
function isCdpDebuggerContention(error) {
  const message = error && error.message ? error.message : String(error || '');
  return /another debugger|already attached|debugger is busy|target is being debugged/i.test(message);
}

function cdpDebuggerBusyError(tabId, cause) {
  const leaseApi = globalThis.FsbCdpLease;
  const error = leaseApi && typeof leaseApi.busyError === 'function'
    ? leaseApi.busyError(tabId)
    : new Error(`The debugger for tab ${tabId} is busy. Retry the operation.`);
  error.code = 'SCREENSHOT_DEBUGGER_BUSY';
  error.retryable = true;
  if (cause) error.cause = cause;
  return error;
}

function cdpFailureResult(error, extra) {
  return Object.assign({
    success: false,
    error: error && error.message ? error.message : String(error),
    code: error && error.code ? error.code : undefined,
    retryable: Boolean(error && error.retryable)
  }, extra || {});
}

// Native input, typing, capture and file uploads act on web pages only. A click
// in an extension page, such as FSB's own Control Panel, would change settings
// around the settings tool's rules; read routes refuse these pages too. The
// refusal for a tab that shows one, or is on its way to one, or null.
function extensionPageInTab(tab) {
  const shown = tab ? [tab.url, tab.pendingUrl] : [];
  const extensionPage = shown.find((url) => typeof url === 'string' && /^(?:chrome-extension|moz-extension|safari-web-extension):\/\//i.test(url));
  if (!extensionPage) return null;
  return {
    success: false,
    errorCode: 'restricted_active_tab',
    error: 'Extension pages cannot be automated. Change FSB settings with the settings tool.',
    currentUrl: extensionPage,
    pageType: extensionPage.startsWith('safari-web-extension:') ? 'Safari extension page' : 'Chrome extension page'
  };
}

async function attachFsbDebugger(tabId, operation) {
  if (globalThis.FsbDebuggerSessions) {
    try {
      await globalThis.FsbDebuggerSessions.attach({ tabId }, '1.3');
    } catch (error) {
      if (isCdpDebuggerContention(error)) throw cdpDebuggerBusyError(tabId, error);
      throw error;
    }
    return;
  }
  // The per-tab lease makes it safe to release FSB's own warm Input-domain
  // attachment. A foreign owner is never detached.
  if (keyboardEmulator && keyboardEmulator.isAttachedTo(tabId)) {
    automationLogger.debug(`${operation}: detaching FSB KeyboardEmulator before attaching`, { tabId });
    await keyboardEmulator.detachDebugger(tabId);
  }
  try {
    await chrome.debugger.attach({ tabId }, '1.3');
  } catch (error) {
    if (isCdpDebuggerContention(error)) throw cdpDebuggerBusyError(tabId, error);
    throw error;
  }
}

const EXECUTE_JS_DEBUGGER_TIMEOUT_MS = 10000;

/**
 * Run execute_js code through FSB's debugger session, for a page whose policy
 * (a Content Security Policy without 'unsafe-eval', or Trusted Types) refused
 * to compile it. That policy does not govern DevTools evaluation. The caller
 * passes only a non-incognito tab its agent owns, where FSB already holds a
 * debugger session. Returns execute_js's result shape. Throws only when the
 * code cannot have run (no lease, no debugger); once evaluation starts, every
 * outcome is a result.
 * @param {number} tabId
 * @param {string} code
 */
async function evaluateExecuteJsWithDebugger(tabId, code) {
  // The page function itself (ai/tool-executor.js), so the results and the check
  // for disabled controls are the same. The code is written in as a function,
  // because the page's policy refused to compile it from a string.
  const expression = '(' + fsbRunGuardedPageScript + ")('', 'function', function () {\n" + code + '\n})';
  return globalThis.FsbCdpLease.run(tabId, async () => {
    await attachFsbDebugger(tabId, 'execute_js');
    let timer;
    try {
      const response = await Promise.race([
        chrome.debugger.sendCommand({ tabId }, 'Runtime.evaluate', {
          expression,
          returnByValue: true,
          awaitPromise: false,
          timeout: EXECUTE_JS_DEBUGGER_TIMEOUT_MS
        }),
        new Promise(resolve => { timer = setTimeout(() => resolve(null), EXECUTE_JS_DEBUGGER_TIMEOUT_MS + 2000); })
      ]);
      // Neither unknown outcome below carries an errorCode. With one, a dialog
      // the code opened would no longer count as its effect
      // (ws/mcp-tool-dispatcher.js _withOpenedDialog).
      if (!response) {
        return { success: false, outcome: 'unknown', mayHaveExecuted: true, tool: 'execute_js',
          error: 'execute_js did not finish within 10 seconds. The code may still be running in the page.' };
      }
      if (response.exceptionDetails) {
        // A compile error (the code never ran) or a terminated run.
        const details = response.exceptionDetails;
        const description = details.exception && typeof details.exception.description === 'string'
          ? details.exception.description.split('\n')[0]
          : '';
        return { success: false, tool: 'execute_js', errorCode: 'EXECUTE_JS_SCRIPT_ERROR',
          error: description || details.text || 'execute_js threw an exception' };
      }
      const value = response.result ? response.result.value : undefined;
      if (value && Array.isArray(value.blocked) && value.blocked.length > 0) return blockedPageScriptResult(value);
      if (value && typeof value.error === 'string') {
        return { success: false, tool: 'execute_js', errorCode: 'EXECUTE_JS_SCRIPT_ERROR', error: value.error };
      }
      return { success: true, result: value && typeof value.value === 'string' ? value.value : 'undefined', tool: 'execute_js' };
    } catch (error) {
      return { success: false, outcome: 'unknown', mayHaveExecuted: true, tool: 'execute_js',
        error: `execute_js could not finish through the debugger: ${(error && error.message) || String(error)}` };
    } finally {
      clearTimeout(timer);
      // Keeps the session of a tab an agent owns; detaches only one this call made.
      if (globalThis.FsbDebuggerSessions) await globalThis.FsbDebuggerSessions.detach({ tabId }).catch(() => {});
      else await chrome.debugger.detach({ tabId }).catch(() => {});
    }
  }, { timeoutMs: 10000, holdMs: EXECUTE_JS_DEBUGGER_TIMEOUT_MS + 5000 });
}

// Chrome's native input and a user's mouse share pointer capture. Let an
// already-grabbed pill settle before sending the agent's gesture to the page.
async function withPagePointerInput(tabId, verb, dispatch) {
  const gestures = ['cdpMouseClick', 'cdpMouseMove', 'cdpMouseClickAndHold', 'cdpMouseDrag', 'cdpMouseDragVariableSpeed',
    'cdpMouseWheel', 'cdpClickAt', 'cdpDoubleClickAt', 'cdpClickAndHold', 'cdpDrag', 'cdpDragVariableSpeed', 'cdpScrollAt'];
  if (!tabId || !gestures.includes(verb)) return dispatch();

  // Runs in the content script's isolated world. The count also covers a pill
  // that first appears during input. Only the main frame hosts the status pill.
  function routePointer(active) {
    window.__fsbPagePointerInputs = Math.max(0, (window.__fsbPagePointerInputs || 0) + (active ? 1 : -1));
    const placement = window.FSB?.progressOverlay?.placement;
    if (!placement) return;
    placement.updateHitTesting();
    if (active && placement.drag) {
      return new Promise(resolve => placement.drag.events.signal.addEventListener('abort', () => resolve(), { once: true }));
    }
  }

  let documentId;
  try {
    const [injection] = await chrome.scripting.executeScript({
      target: { tabId }, injectImmediately: true, func: routePointer, args: [true]
    });
    documentId = injection.documentId;
  } catch (_error) {
    // A page that disallows content scripts cannot host the pill.
    return dispatch();
  }
  try {
    return await dispatch();
  } finally {
    // A navigation discards the old document's routing state with it.
    const target = documentId ? { tabId, documentIds: [documentId] } : { tabId };
    await chrome.scripting.executeScript({ target, injectImmediately: true, func: routePointer, args: [false] }).catch(() => {});
  }
}

async function runLegacyCdpMessageWithLease(handler, request, sender, sendResponse) {
  const tabId = sender && sender.tab ? sender.tab.id : null;
  const dispatch = () => handler(request, sender, sendResponse);
  if (!tabId || !globalThis.FsbCdpLease || typeof globalThis.FsbCdpLease.acquire !== 'function') {
    return withPagePointerInput(tabId, request.action, dispatch);
  }
  try {
    return await withPagePointerInput(tabId, request.action, async () => {
      // Start the bounded debugger lease after any human drag has finished.
      if (handler !== handleCDPInsertTextUnlocked) await requireForegroundNativeInput(tabId);
      const lease = await globalThis.FsbCdpLease.acquire(tabId, {
        timeoutMs: 10000,
        holdMs: cdpToolLeaseHoldMs(request)
      });
      try {
        return await dispatch();
      } finally {
        lease.release();
      }
    });
  } catch (error) {
    sendResponse(cdpFailureResult(error));
  }
}

async function handleCDPInsertText(request, sender, sendResponse) {
  return runLegacyCdpMessageWithLease(handleCDPInsertTextUnlocked, request, sender, sendResponse);
}

async function prepareCdpTextTarget(tabId, selector, position, refuseSecret = false) {
  if (!selector && position === 'caret') return (refuseSecret && await refuseFocusedSecret(tabId)) || { success: true };
  // A hung page (an open dialog, a busy main thread) holds the injection until
  // it recovers. Give up well before the MCP call does, and make a script that
  // runs after that do nothing, so no text is sent once the caller has moved on.
  const deadline = Date.now() + 6000;
  const injection = chrome.scripting.executeScript({
    target: { tabId },
    func: (css, placement, notAfter, refuse) => {
      if (Date.now() > notAfter) return { success: false, expired: true };
      // chrome.dom reaches closed shadow roots; without it only open ones are visible.
      const shadowOf = (node) => {
        try {
          const root = globalThis.chrome?.dom?.openOrClosedShadowRoot?.(node);
          if (root) return root;
        } catch (_error) { /* chrome.dom accepts HTML elements only */ }
        return node?.shadowRoot || null;
      };
      const editable = 'input:not([type="hidden"]), textarea, [contenteditable="true"], [contenteditable=""]';
      const notOneField = { success: false, error: 'Selector must identify exactly one editable field' };
      let element;
      try {
        if (css) {
          // "host >>> field" steps into each named host's shadow root.
          const parts = css.split('>>>').map(part => part.trim());
          let scope = document;
          for (const part of parts.slice(0, -1)) {
            const host = scope.querySelector(part);
            scope = host && shadowOf(host);
            if (!scope) return notOneField;
          }
          const matches = Array.from(scope.querySelectorAll(parts[parts.length - 1]));
          if (matches.length !== 1) return notOneField;
          element = matches[0];
        } else {
          element = document.activeElement;
          // Focus inside a web component is reported as its host.
          while (element && shadowOf(element)?.activeElement) element = shadowOf(element).activeElement;
        }
      } catch (error) {
        return { success: false, error: `Invalid editable selector: ${error.message}` };
      }
      // Canvas editors (Google Docs) keep focus in a nested text-event frame
      // this script cannot reach. The key and insert events go to that focused
      // frame, so its own editor handles the selection.
      if (!css && element?.tagName === 'IFRAME') return {
        success: true, nestedFrame: true,
        docsCanvas: globalThis.location?.hostname === 'docs.google.com' && location.pathname.startsWith('/document/') &&
          element.classList?.contains('docs-texteventtarget-iframe') === true
      };
      if (element?.isContentEditable) {
        element = element.closest('[contenteditable="true"], [contenteditable=""]') || element;
      } else if (element && !['INPUT', 'TEXTAREA'].includes(element.tagName)) {
        let candidates = element.querySelectorAll(editable);
        // A web component keeps its field in its shadow root.
        if (candidates.length === 0 && shadowOf(element)) candidates = shadowOf(element).querySelectorAll(editable);
        if (candidates.length !== 1) return { success: false, error: 'Target is not one editable field' };
        element = candidates[0];
      }
      if (!element || (!['INPUT', 'TEXTAREA'].includes(element.tagName) && !element.isContentEditable)) {
        return { success: false, error: 'Target is not editable' };
      }
      if (refuse) {
        // As the page scripts tell, or by the same signs in a document without them.
        const known = globalThis.FSB?.isSecretField;
        const dots = known ? '' : getComputedStyle(element).getPropertyValue('-webkit-text-security');
        if (known ? known(element) : element.type === 'password' || (dots && dots !== 'none')) return { success: false, secret: true };
      }
      try {
        element.focus();
        const previous = ['INPUT', 'TEXTAREA'].includes(element.tagName) ? element.value : element.innerText;
        let keyboardEnd = false;
        if (placement === 'end' || placement === 'replace_all') {
          if (typeof element.setSelectionRange === 'function') {
            const at = placement === 'end' ? element.value.length : 0;
            try {
              element.setSelectionRange(at, placement === 'end' ? at : element.value.length);
            } catch (error) {
              if (error.name !== 'InvalidStateError') throw error;
              // Email/number inputs expose the method but reject selection.
              // CDP can position their caret with a native key instead.
              keyboardEnd = true;
            }
          } else {
            const selection = window.getSelection();
            const range = document.createRange();
            range.selectNodeContents(element);
            if (placement === 'end') range.collapse(false);
            selection.removeAllRanges();
            selection.addRange(range);
          }
        }
        return { success: true, previous, keyboardEnd };
      } catch (error) {
        return { success: false, mayHaveExecuted: false,
          error: `Unable to prepare editable field: ${error.message}` };
      }
    },
    args: [selector || null, position, deadline, refuseSecret]
  });
  const results = await cdpPageAnswer(injection, 6000);
  if (results === null) return cdpPageUnresponsive('locating the editable field');
  const [result] = results || [];
  const found = result?.result || { success: false, error: 'Unable to inspect editable field' };
  if (found.secret) return cdpSecretNotGiven();
  // The keys go to a frame the lookup did not see into.
  return (refuseSecret && found.nestedFrame && await refuseFocusedSecret(tabId)) || found;
}

/** What an injection answers, or null when the page takes longer than that. */
async function cdpPageAnswer(injection, ms) {
  injection.catch(() => {});
  let timer;
  const expired = new Promise(resolve => { timer = setTimeout(() => resolve(null), ms); });
  return Promise.race([injection, expired]).finally(() => clearTimeout(timer));
}

function cdpPageUnresponsive(doing) {
  return { success: false, errorCode: 'PAGE_UNRESPONSIVE', retryable: true,
    error: `The page did not respond while ${doing}. No text was sent.` };
}

// The answer content/actions.js type gives for the same case, word for word.
function cdpSecretNotGiven() {
  return { success: false, code: 'SECRET_NOT_GIVEN', hadEffect: false,
    error: 'This is a password field, and the task does not give this text. The autopilot never guesses a password: if the task needs a sign-in, end with partial_task and name the sign-in as the blocker.' };
}

/**
 * Text the task does not give goes where the caret is: null when it may, else
 * the refusal. Only the frame that holds the focus counts. Without an answer
 * from the page nothing is typed.
 */
async function refuseFocusedSecret(tabId) {
  const probe = async (allFrames) => {
    const answers = await cdpPageAnswer(chrome.scripting.executeScript({
      target: { tabId, allFrames },
      injectImmediately: true,
      func: () => {
        const shadowOf = (node) => {
          try {
            const root = globalThis.chrome?.dom?.openOrClosedShadowRoot?.(node);
            if (root) return root;
          } catch (_error) { /* chrome.dom accepts HTML elements only */ }
          return node?.shadowRoot || null;
        };
        let field = document.activeElement;
        while (field && shadowOf(field)?.activeElement) field = shadowOf(field).activeElement;
        const inFrame = ['IFRAME', 'FRAME'].includes(field?.tagName);
        // As the page scripts tell, or by the same signs in a frame without them.
        const known = globalThis.FSB?.isSecretField;
        let secret = false;
        if (known) secret = known(field);
        else if (['INPUT', 'TEXTAREA'].includes(field?.tagName)) {
          const dots = getComputedStyle(field).getPropertyValue('-webkit-text-security');
          secret = field.type === 'password' || (!!dots && dots !== 'none');
        }
        return { secret, inFrame, hasFocus: document.hasFocus() };
      }
    }), 3000);
    return answers && answers.map(answer => answer?.result).filter(Boolean);
  };
  let frames = await probe(false);
  if (frames?.[0]?.inFrame) frames = await probe(true);
  if (frames === null) return cdpPageUnresponsive('checking the focused field');
  if (!frames.length) return { success: false, error: 'Unable to inspect the focused field. No text was sent.' };
  // A frame keeps its own active element when the focus is elsewhere. In a tab
  // in the background no frame has the focus, so any of them counts.
  const focused = frames.filter(frame => frame.hasFocus);
  return (focused.length ? focused : frames).some(frame => frame.secret) ? cdpSecretNotGiven() : null;
}

async function recoverStalledTabNavigation(tabId, stillPending, { allowCrash = true } = {}) {
  // A slow network can delay a commit too; terminate only a renderer that cannot answer.
  // The probe skips the document_idle wait so a page that is still parsing can answer.
  let probeTimer;
  const probe = chrome.scripting.executeScript({ target: { tabId }, func: () => true, injectImmediately: true });
  const responsive = await Promise.race([
    probe.then(() => true, () => true),
    new Promise(resolve => { probeTimer = setTimeout(() => resolve(false), 500); })
  ]).finally(() => clearTimeout(probeTimer));
  globalThis.automationLogger?.debug('Navigation renderer responsiveness probe', { tabId, responsive });
  if (responsive || !stillPending()) return false;
  let lease;
  let attached = false;
  try {
    lease = await globalThis.FsbCdpLease.acquire(tabId, { timeoutMs: 1000, holdMs: 5000 });
    if (!stillPending()) return false;
    // Preserve an established FSB session: attaching a fresh inspector to an
    // already-busy renderer may queue Runtime commands behind the busy task.
    const reuseOwnedSession = globalThis.FsbDebuggerSessions?.isAttachedTo(tabId) ||
      (typeof keyboardEmulator !== 'undefined' && keyboardEmulator?.isAttachedTo(tabId));
    if (!reuseOwnedSession) {
      await attachFsbDebugger(tabId, 'navigation recovery');
      attached = true;
    }
    globalThis.automationLogger?.debug('Navigation renderer recovery attached', { tabId, reused: !!reuseOwnedSession });
    if (!stillPending()) return false;
    let commandTimer;
    try {
      await Promise.race([
        chrome.debugger.sendCommand({ tabId }, 'Runtime.terminateExecution'),
        new Promise((_, reject) => { commandTimer = setTimeout(() => reject(new Error('Navigation recovery timed out')), 2000); })
      ]).finally(() => clearTimeout(commandTimer));
    } catch (error) {
      // Chrome 156 refuses Runtime.terminateExecution from extension debugger
      // clients. Crashing the hung renderer before the navigation is requested
      // lets it commit in a fresh one, and the tab keeps its id. Once the
      // navigation is pending the crash no longer frees the tab, so callers
      // allow it only before then.
      if (!allowCrash || !/not allowed for untrusted clients/i.test((error && error.message) || String(error))) throw error;
      if (!stillPending()) return false;
      // A crash also takes down any tab sharing the renderer process, so a
      // long task gets one more second to finish first.
      let graceTimer;
      const answered = await Promise.race([
        probe.then(() => true, () => true),
        new Promise(resolve => { graceTimer = setTimeout(() => resolve(false), 1000); })
      ]).finally(() => clearTimeout(graceTimer));
      if (answered || !stillPending()) return false;
      globalThis.automationLogger?.debug('Navigation renderer crash requested', { tabId });
      return await crashStalledRenderer(tabId);
    }
    return true;
  } finally {
    if (attached) {
      try { await (globalThis.FsbDebuggerSessions || chrome.debugger).detach({ tabId }); } catch (_error) { /* target may have navigated */ }
    }
    lease?.release();
  }
}

// Page.crash never answers. The debugger stays attached and reports
// Inspector.targetCrashed instead. Resolves true on that event, or false if
// Chrome refuses the crash or the short bound passes first. The navigation
// goes ahead either way.
function crashStalledRenderer(tabId) {
  return new Promise(resolve => {
    const onEvent = chrome.debugger.onEvent;
    let timer;
    const listener = (source, method) => {
      if (source && source.tabId === tabId && method === 'Inspector.targetCrashed') done(true);
    };
    let settled = false;
    const done = (crashed, error) => {
      clearTimeout(timer);
      if (onEvent && typeof onEvent.removeListener === 'function') onEvent.removeListener(listener);
      if (!settled) globalThis.automationLogger?.debug('Navigation renderer crash result', { tabId, crashed, error });
      settled = true;
      resolve(crashed);
    };
    if (onEvent && typeof onEvent.addListener === 'function') onEvent.addListener(listener);
    timer = setTimeout(() => done(false, 'No crash reported'), 1000);
    Promise.resolve(chrome.debugger.sendCommand({ tabId }, 'Page.crash'))
      .catch(error => done(false, (error && error.message) || String(error)));
  });
}

async function requireForegroundNativeInput(tabId) {
  // A platform without native input (Safari: no chrome.debugger) never sends
  // any. The caller's CDP attach fails and it falls back to DOM events, which
  // need no focus, so refusing here would only block that fallback.
  if (globalThis.FsbPlatform?.caps?.trustedInput === false) return;
  // Under the visibility lease Chrome delivers native input to the tab where
  // it is, and the user's own tab keeps the real focus.
  if (globalThis.FsbVisibilityLease && await globalThis.FsbVisibilityLease.touch(tabId)) return;
  const tab = await chrome.tabs.get(tabId);
  const window = await chrome.windows.get(tab.windowId);
  if (!tab.active || !window.focused || window.state === 'minimized') {
    throw Object.assign(new Error('Native keyboard and mouse input requires the tab in the foreground. Use switch_tab with active:true, then retry.'), {
      code: 'TAB_NOT_FOREGROUND', retryable: true, outcome: 'failed', mayHaveExecuted: false
    });
  }
}

async function dispatchCdpTextInsertion(tabId, text, position = 'caret', selector = null, options = {}) {
  if (!['caret', 'end', 'replace_all'].includes(position)) {
    return { success: false, error: 'Invalid insertion position' };
  }
  // Code editors keep their own cursor, so a DOM selection cannot move it, and
  // EditContext editors (Monaco 0.57+) have no text field for the lookup to find.
  const prepared = options.editorOwnsCaret && !selector && position !== 'caret'
    ? { success: true, editorOwnsCaret: true }
    : await prepareCdpTextTarget(tabId, selector, position, options.refuseSecret === true);
  if (!prepared.success) return prepared;
  const needsKeys = position !== 'caret' &&
    (prepared.keyboardEnd || prepared.nestedFrame || prepared.editorOwnsCaret);
  if (needsKeys) await requireForegroundNativeInput(tabId);
  const isMac = typeof navigator !== 'undefined' &&
    (/Macintosh/.test(navigator.userAgent || '') || /Mac/.test(navigator.platform || ''));
  const modifiers = isMac ? 4 : 2;
  // Once the caller has been told the outcome, no further step may reach the page.
  let abandoned = false;
  let inputSent = false;
  const send = async (method, params) => {
    if (needsKeys) await requireForegroundNativeInput(tabId);
    if (abandoned) throw new Error('Text input was abandoned after the page stopped responding.');
    inputSent = true;
    return chrome.debugger.sendCommand({ tabId }, method, params);
  };
  const input = (async () => {
    if (position === 'end' && prepared.keyboardEnd) {
      const endKey = { key: 'End', code: 'End', windowsVirtualKeyCode: 35, nativeVirtualKeyCode: 35 };
      await send('Input.dispatchKeyEvent', {
        type: 'keyDown', ...endKey, commands: ['moveToEndOfDocument']
      });
      await send('Input.dispatchKeyEvent', { type: 'keyUp', ...endKey });
    }
    if (position === 'end' && (prepared.nestedFrame || prepared.editorOwnsCaret)) {
      // The caret is in a frame the lookup could not reach, or in an editor
      // that ignores DOM selection, so move it with the editor's own
      // end-of-document shortcut.
      const endKey = isMac
        ? { key: 'ArrowDown', code: 'ArrowDown', windowsVirtualKeyCode: 40, nativeVirtualKeyCode: 40 }
        : { key: 'End', code: 'End', windowsVirtualKeyCode: 35, nativeVirtualKeyCode: 35 };
      await send('Input.dispatchKeyEvent', {
        type: 'keyDown', modifiers, ...endKey,
        ...(prepared.docsCanvas ? {} : { commands: ['moveToEndOfDocument'] })
      });
      await send('Input.dispatchKeyEvent', { type: 'keyUp', modifiers, ...endKey });
    }
    if (position === 'replace_all' && needsKeys) {
      await send('Input.dispatchKeyEvent', {
        type: 'keyDown', modifiers, key: 'a', code: 'KeyA',
        windowsVirtualKeyCode: 65, nativeVirtualKeyCode: 65,
        // Docs handles the shortcut itself; Blink's selectAll command selects its hidden input.
        ...(prepared.docsCanvas ? {} : { commands: ['selectAll'] })
      });
      await send('Input.dispatchKeyEvent', {
        type: 'keyUp', modifiers, key: 'a', code: 'KeyA',
        windowsVirtualKeyCode: 65, nativeVirtualKeyCode: 65
      });
      if (prepared.docsCanvas) {
        await new Promise(resolve => setTimeout(resolve, 150));
        const backspace = { key: 'Backspace', code: 'Backspace', windowsVirtualKeyCode: 8, nativeVirtualKeyCode: 8 };
        await send('Input.dispatchKeyEvent', { type: 'keyDown', ...backspace });
        await send('Input.dispatchKeyEvent', { type: 'keyUp', ...backspace });
      }
    }
    await send('Input.insertText', { text });
  })();
  input.catch(() => {});
  // Sent input cannot be recalled. A page that stops answering here leaves the
  // outcome unknown, which must be reported before the MCP call times out.
  let timer;
  const stalled = new Promise((_, reject) => {
    timer = setTimeout(() => {
      abandoned = true;
      reject(new Error('The page did not acknowledge the text input in time.'));
    }, 8000);
  });
  try {
    await Promise.race([input, stalled]);
  } catch (error) {
    // Input may already have reached the page, so a partial edit is possible.
    if (error && typeof error === 'object') error.mayHaveExecuted = inputSent;
    throw error;
  } finally {
    clearTimeout(timer);
  }
  return { success: true, text, length: text.length, position, mayHaveExecuted: true };
}

async function handleCDPInsertTextUnlocked(request, sender, sendResponse) {
  const tabId = sender.tab?.id;
  const { text, clearFirst, selector, editorOwnsCaret } = request;
  const position = request.position || (clearFirst ? 'replace_all' : 'caret');

  if (!tabId) {
    sendResponse({ success: false, error: 'No tab ID available' });
    return;
  }

  if (!text) {
    sendResponse({ success: false, error: 'No text provided' });
    return;
  }

  let debuggerAttached = false;
  let textInserted = false;

  try {
    automationLogger.logActionExecution(null, 'cdpInsertText', 'start', { tabId, textLength: text.length });

    await attachFsbDebugger(tabId, 'cdpInsertText');
    debuggerAttached = true;

    const inserted = await dispatchCdpTextInsertion(tabId, text, position, selector,
      { editorOwnsCaret: editorOwnsCaret === true });
    if (!inserted.success) {
      await (globalThis.FsbDebuggerSessions || chrome.debugger).detach({ tabId });
      debuggerAttached = false;
      sendResponse(inserted);
      return;
    }
    textInserted = true;

    // Detach debugger
    await (globalThis.FsbDebuggerSessions || chrome.debugger).detach({ tabId });
    debuggerAttached = false;

    automationLogger.logActionExecution(null, 'cdpInsertText', 'complete', { success: true, tabId, textLength: text.length });
    sendResponse({
      success: true,
      text: text,
      method: 'cdp',
      length: text.length
    });

  } catch (error) {
    automationLogger.logActionExecution(null, 'cdpInsertText', 'complete', { success: false, tabId, error: error.message });

    // Try to detach debugger if it was attached
    if (debuggerAttached) {
      try {
        await (globalThis.FsbDebuggerSessions || chrome.debugger).detach({ tabId });
      } catch (detachError) {
        automationLogger.debug('Debugger already detached', { tabId });
      }
    }

    // Attach and target failures happen before any input and keep their
    // retryable classification.
    const failure = cdpFailureResult(error, { method: 'cdp' });
    sendResponse(textInserted || error?.mayHaveExecuted
      ? { ...failure, outcome: 'unknown', mayHaveExecuted: true, retryable: false }
      : failure);
  }
}

/**
 * Handle CDP-based mouse click at viewport coordinates.
 * Uses Chrome DevTools Protocol Input.dispatchMouseEvent for precise click delivery.
 * @param {Object} request - { x, y, shiftKey, ctrlKey, altKey }
 * @param {Object} sender - The message sender
 * @param {Function} sendResponse - Function to send response
 */
async function handleCDPMouseClick(request, sender, sendResponse) {
  return runLegacyCdpMessageWithLease(handleCDPMouseClickUnlocked, request, sender, sendResponse);
}

async function handleCDPMouseClickUnlocked(request, sender, sendResponse) {
  const tabId = sender.tab?.id;
  const { x, y, shiftKey, ctrlKey, altKey } = request;

  if (!tabId) {
    sendResponse({ success: false, error: 'No tab ID available' });
    return;
  }

  // T-181-01: Validate coordinates are finite numbers
  if (!Number.isFinite(x) || !Number.isFinite(y)) {
    sendResponse({ success: false, error: 'x and y must be finite numbers' });
    return;
  }

  let debuggerAttached = false;

  try {
    automationLogger.logActionExecution(null, 'cdpMouseClick', 'start', { tabId, x, y });

    await attachFsbDebugger(tabId, 'cdpMouseClick');
    debuggerAttached = true;

    const modifiers = (altKey ? 1 : 0) | (ctrlKey ? 2 : 0) | (shiftKey ? 8 : 0);

    // Mouse pressed
    await chrome.debugger.sendCommand({ tabId }, 'Input.dispatchMouseEvent', {
      type: 'mousePressed', x, y, button: 'left', clickCount: 1, modifiers
    });

    // Mouse released
    await chrome.debugger.sendCommand({ tabId }, 'Input.dispatchMouseEvent', {
      type: 'mouseReleased', x, y, button: 'left', clickCount: 1, modifiers
    });

    await (globalThis.FsbDebuggerSessions || chrome.debugger).detach({ tabId });
    debuggerAttached = false;

    automationLogger.logActionExecution(null, 'cdpMouseClick', 'complete', { success: true, tabId, x, y });
    sendResponse({ success: true, x, y });

  } catch (error) {
    automationLogger.logActionExecution(null, 'cdpMouseClick', 'complete', { success: false, tabId, error: error.message });
    if (debuggerAttached) {
      try { await (globalThis.FsbDebuggerSessions || chrome.debugger).detach({ tabId }); } catch (_e) { /* ignore */ }
    }
    sendResponse(cdpFailureResult(error));
  }
}

/**
 * Move the mouse pointer to viewport coordinates with native input. The page's
 * :hover state follows only real pointer input, so hover uses this.
 * @param {Object} request - { x, y }
 * @param {Object} sender - The message sender
 * @param {Function} sendResponse - Function to send response
 */
async function handleCDPMouseMove(request, sender, sendResponse) {
  return runLegacyCdpMessageWithLease(handleCDPMouseMoveUnlocked, request, sender, sendResponse);
}

async function handleCDPMouseMoveUnlocked(request, sender, sendResponse) {
  const tabId = sender.tab?.id;
  const { x, y } = request;

  if (!tabId) {
    sendResponse({ success: false, error: 'No tab ID available' });
    return;
  }
  if (!Number.isFinite(x) || !Number.isFinite(y)) {
    sendResponse({ success: false, error: 'x and y must be finite numbers' });
    return;
  }

  let debuggerAttached = false;
  try {
    await attachFsbDebugger(tabId, 'cdpMouseMove');
    debuggerAttached = true;
    await chrome.debugger.sendCommand({ tabId }, 'Input.dispatchMouseEvent', {
      type: 'mouseMoved', x, y, button: 'none'
    });
    await (globalThis.FsbDebuggerSessions || chrome.debugger).detach({ tabId });
    debuggerAttached = false;
    sendResponse({ success: true, x, y });
  } catch (error) {
    if (debuggerAttached) {
      try { await (globalThis.FsbDebuggerSessions || chrome.debugger).detach({ tabId }); } catch (_e) { /* ignore */ }
    }
    sendResponse(cdpFailureResult(error));
  }
}

/**
 * Handle CDP-based mouse click and hold at viewport coordinates.
 * Presses mouse button, waits for holdMs, then releases.
 * @param {Object} request - { x, y, holdMs }
 * @param {Object} sender - The message sender
 * @param {Function} sendResponse - Function to send response
 */
async function handleCDPMouseClickAndHold(request, sender, sendResponse) {
  return runLegacyCdpMessageWithLease(handleCDPMouseClickAndHoldUnlocked, request, sender, sendResponse);
}

async function handleCDPMouseClickAndHoldUnlocked(request, sender, sendResponse) {
  const tabId = sender.tab?.id;
  const { x, y } = request;
  const holdMs = request.holdMs || 5000;

  if (!tabId) {
    sendResponse({ success: false, error: 'No tab ID available' });
    return;
  }

  // T-181-01: Validate coordinates are finite numbers
  if (!Number.isFinite(x) || !Number.isFinite(y)) {
    sendResponse({ success: false, error: 'x and y must be finite numbers' });
    return;
  }

  let debuggerAttached = false;

  try {
    automationLogger.logActionExecution(null, 'cdpMouseClickAndHold', 'start', { tabId, x, y, holdMs });

    await attachFsbDebugger(tabId, 'cdpMouseClickAndHold');
    debuggerAttached = true;

    // Mouse pressed
    await chrome.debugger.sendCommand({ tabId }, 'Input.dispatchMouseEvent', {
      type: 'mousePressed', x, y, button: 'left', clickCount: 1
    });

    // Hold for specified duration
    await new Promise(r => setTimeout(r, holdMs));

    // Mouse released
    await chrome.debugger.sendCommand({ tabId }, 'Input.dispatchMouseEvent', {
      type: 'mouseReleased', x, y, button: 'left', clickCount: 1
    });

    await (globalThis.FsbDebuggerSessions || chrome.debugger).detach({ tabId });
    debuggerAttached = false;

    automationLogger.logActionExecution(null, 'cdpMouseClickAndHold', 'complete', { success: true, tabId, x, y, holdMs });
    sendResponse({ success: true, x, y, holdMs });

  } catch (error) {
    automationLogger.logActionExecution(null, 'cdpMouseClickAndHold', 'complete', { success: false, tabId, error: error.message });
    if (debuggerAttached) {
      try { await (globalThis.FsbDebuggerSessions || chrome.debugger).detach({ tabId }); } catch (_e) { /* ignore */ }
    }
    sendResponse(cdpFailureResult(error));
  }
}

/**
 * Handle CDP-based mouse drag from start to end coordinates.
 * Presses at start, moves in steps with linear interpolation, releases at end.
 * @param {Object} request - { startX, startY, endX, endY, steps, stepDelayMs, shiftKey, ctrlKey, altKey }
 * @param {Object} sender - The message sender
 * @param {Function} sendResponse - Function to send response
 */
async function handleCDPMouseDrag(request, sender, sendResponse) {
  return runLegacyCdpMessageWithLease(handleCDPMouseDragUnlocked, request, sender, sendResponse);
}

async function handleCDPMouseDragUnlocked(request, sender, sendResponse) {
  const tabId = sender.tab?.id;
  const { startX, startY, endX, endY, shiftKey, ctrlKey, altKey } = request;
  const steps = request.steps || 10;
  const stepDelayMs = request.stepDelayMs || 20;

  if (!tabId) {
    sendResponse({ success: false, error: 'No tab ID available' });
    return;
  }

  // T-181-01: Validate coordinates are finite numbers
  if (!Number.isFinite(startX) || !Number.isFinite(startY) ||
      !Number.isFinite(endX) || !Number.isFinite(endY)) {
    sendResponse({ success: false, error: 'All coordinates must be finite numbers' });
    return;
  }

  let debuggerAttached = false;

  try {
    automationLogger.logActionExecution(null, 'cdpMouseDrag', 'start', { tabId, startX, startY, endX, endY, steps });

    await attachFsbDebugger(tabId, 'cdpMouseDrag');
    debuggerAttached = true;

    const modifiers = (altKey ? 1 : 0) | (ctrlKey ? 2 : 0) | (shiftKey ? 8 : 0);

    // Mouse pressed at start position
    await chrome.debugger.sendCommand({ tabId }, 'Input.dispatchMouseEvent', {
      type: 'mousePressed', x: startX, y: startY, button: 'left', clickCount: 1, modifiers
    });

    // Move in steps with linear interpolation
    for (let i = 1; i <= steps; i++) {
      const progress = i / steps;
      const currentX = startX + (endX - startX) * progress;
      const currentY = startY + (endY - startY) * progress;
      await chrome.debugger.sendCommand({ tabId }, 'Input.dispatchMouseEvent', {
        type: 'mouseMoved', x: currentX, y: currentY, button: 'left', modifiers
      });
      if (i < steps) {
        await new Promise(r => setTimeout(r, stepDelayMs));
      }
    }

    // Mouse released at end position
    await chrome.debugger.sendCommand({ tabId }, 'Input.dispatchMouseEvent', {
      type: 'mouseReleased', x: endX, y: endY, button: 'left', clickCount: 1, modifiers
    });

    await (globalThis.FsbDebuggerSessions || chrome.debugger).detach({ tabId });
    debuggerAttached = false;

    automationLogger.logActionExecution(null, 'cdpMouseDrag', 'complete', { success: true, tabId, startX, startY, endX, endY, steps });
    sendResponse({ success: true, startX, startY, endX, endY, steps });

  } catch (error) {
    automationLogger.logActionExecution(null, 'cdpMouseDrag', 'complete', { success: false, tabId, error: error.message });
    if (debuggerAttached) {
      try { await (globalThis.FsbDebuggerSessions || chrome.debugger).detach({ tabId }); } catch (_e) { /* ignore */ }
    }
    sendResponse(cdpFailureResult(error));
  }
}

/**
 * Handle CDP-based mouse drag with variable speed between steps.
 * Same as drag but delay per step is randomized between minDelayMs and maxDelayMs.
 * @param {Object} request - { startX, startY, endX, endY, steps, minDelayMs, maxDelayMs }
 * @param {Object} sender - The message sender
 * @param {Function} sendResponse - Function to send response
 */
async function handleCDPMouseDragVariableSpeed(request, sender, sendResponse) {
  return runLegacyCdpMessageWithLease(handleCDPMouseDragVariableSpeedUnlocked, request, sender, sendResponse);
}

async function handleCDPMouseDragVariableSpeedUnlocked(request, sender, sendResponse) {
  const tabId = sender.tab?.id;
  const { startX, startY, endX, endY } = request;
  const steps = request.steps || 20;
  const minDelayMs = request.minDelayMs || 5;
  const maxDelayMs = request.maxDelayMs || 40;

  if (!tabId) {
    sendResponse({ success: false, error: 'No tab ID available' });
    return;
  }

  // T-181-01: Validate coordinates are finite numbers
  if (!Number.isFinite(startX) || !Number.isFinite(startY) ||
      !Number.isFinite(endX) || !Number.isFinite(endY)) {
    sendResponse({ success: false, error: 'All coordinates must be finite numbers' });
    return;
  }

  let debuggerAttached = false;

  try {
    automationLogger.logActionExecution(null, 'cdpMouseDragVariableSpeed', 'start', { tabId, startX, startY, endX, endY, steps });

    await attachFsbDebugger(tabId, 'cdpMouseDragVariableSpeed');
    debuggerAttached = true;

    // Mouse pressed at start position
    await chrome.debugger.sendCommand({ tabId }, 'Input.dispatchMouseEvent', {
      type: 'mousePressed', x: startX, y: startY, button: 'left', clickCount: 1
    });

    // Move in steps with variable-speed delays
    for (let i = 1; i <= steps; i++) {
      const progress = i / steps;
      const currentX = startX + (endX - startX) * progress;
      const currentY = startY + (endY - startY) * progress;
      await chrome.debugger.sendCommand({ tabId }, 'Input.dispatchMouseEvent', {
        type: 'mouseMoved', x: currentX, y: currentY, button: 'left'
      });
      if (i < steps) {
        const delay = Math.floor(Math.random() * (maxDelayMs - minDelayMs + 1)) + minDelayMs;
        await new Promise(r => setTimeout(r, delay));
      }
    }

    // Mouse released at end position
    await chrome.debugger.sendCommand({ tabId }, 'Input.dispatchMouseEvent', {
      type: 'mouseReleased', x: endX, y: endY, button: 'left', clickCount: 1
    });

    await (globalThis.FsbDebuggerSessions || chrome.debugger).detach({ tabId });
    debuggerAttached = false;

    automationLogger.logActionExecution(null, 'cdpMouseDragVariableSpeed', 'complete', { success: true, tabId, startX, startY, endX, endY, steps });
    sendResponse({ success: true, startX, startY, endX, endY, steps });

  } catch (error) {
    automationLogger.logActionExecution(null, 'cdpMouseDragVariableSpeed', 'complete', { success: false, tabId, error: error.message });
    if (debuggerAttached) {
      try { await (globalThis.FsbDebuggerSessions || chrome.debugger).detach({ tabId }); } catch (_e) { /* ignore */ }
    }
    sendResponse(cdpFailureResult(error));
  }
}

/**
 * Handle CDP-based mouse wheel event at viewport coordinates.
 * Dispatches a mouseWheel event with specified delta values.
 * @param {Object} request - { x, y, deltaX, deltaY }
 * @param {Object} sender - The message sender
 * @param {Function} sendResponse - Function to send response
 */
async function handleCDPMouseWheel(request, sender, sendResponse) {
  return runLegacyCdpMessageWithLease(handleCDPMouseWheelUnlocked, request, sender, sendResponse);
}

async function handleCDPMouseWheelUnlocked(request, sender, sendResponse) {
  const tabId = sender.tab?.id;
  const { x, y } = request;
  const deltaX = request.deltaX || 0;
  const deltaY = (typeof request.deltaY === 'number') ? request.deltaY : -120;

  if (!tabId) {
    sendResponse({ success: false, error: 'No tab ID available' });
    return;
  }

  // T-181-01: Validate coordinates are finite numbers
  if (!Number.isFinite(x) || !Number.isFinite(y)) {
    sendResponse({ success: false, error: 'x and y must be finite numbers' });
    return;
  }

  let debuggerAttached = false;

  try {
    automationLogger.logActionExecution(null, 'cdpMouseWheel', 'start', { tabId, x, y, deltaX, deltaY });

    await attachFsbDebugger(tabId, 'cdpMouseWheel');
    debuggerAttached = true;

    // Dispatch mouseWheel event
    await chrome.debugger.sendCommand({ tabId }, 'Input.dispatchMouseEvent', {
      type: 'mouseWheel', x, y, deltaX, deltaY
    });

    await (globalThis.FsbDebuggerSessions || chrome.debugger).detach({ tabId });
    debuggerAttached = false;

    automationLogger.logActionExecution(null, 'cdpMouseWheel', 'complete', { success: true, tabId, x, y, deltaX, deltaY });
    sendResponse({ success: true, x, y, deltaX, deltaY });

  } catch (error) {
    automationLogger.logActionExecution(null, 'cdpMouseWheel', 'complete', { success: false, tabId, error: error.message });
    if (debuggerAttached) {
      try { await (globalThis.FsbDebuggerSessions || chrome.debugger).detach({ tabId }); } catch (_e) { /* ignore */ }
    }
    sendResponse(cdpFailureResult(error));
  }
}

/**
 * Phase 34 (UPLOAD-01/02/04): set a real file from a disk PATH on an
 * <input type="file"> via CDP DOM.setFileInputFiles -- the only mechanism that
 * can populate a file input from disk (page JS is forbidden from setting
 * input.value or reading the filesystem). Shared by BOTH front doors (the MCP
 * dispatcher route and the autopilot executeBackgroundTool case) so the
 * sensitive-path denylist + audit chokepoint (security posture A) covers both.
 * Mirrors the executeCDPToolDirect attach / stale-retry / detach seam.
 *
 * @param {number} tabId    target tab (gate-resolved / owned)
 * @param {string} selector CSS selector for the file input (or a container holding one)
 * @param {string} filePath ABSOLUTE disk path; relative / ~ paths are rejected
 * @param {{allowManagedScreenshot?:boolean}} options private MCP screenshot authorization
 * @returns {Promise<{success:boolean, method?:string, selector?:string, file?:string, hadEffect?:boolean, error?:string, reason?:string}>}
 */
async function executeUploadFile(tabId, selector, filePath, options = {}) {
  if (!tabId) return { success: false, error: 'No tab ID available' };
  const leaseApi = globalThis.FsbCdpLease;
  if (!leaseApi || typeof leaseApi.run !== 'function') {
    return executeUploadFileUnlocked(tabId, selector, filePath, options);
  }
  try {
    return await leaseApi.run(
      tabId,
      () => executeUploadFileUnlocked(tabId, selector, filePath, options),
      { timeoutMs: 10000 }
    );
  } catch (error) {
    return {
      success: false,
      error: error && error.message ? error.message : String(error),
      code: error && error.code ? error.code : undefined,
      retryable: Boolean(error && error.retryable)
    };
  }
}

async function executeUploadFileUnlocked(tabId, selector, filePath, options = {}) {
  const denylist = (typeof globalThis !== 'undefined') ? globalThis.FsbUploadPathDenylist : null;
  const auditLog = (typeof globalThis !== 'undefined') ? globalThis.FsbAuditLog : null;

  // Best-effort target origin for the audit (never throws).
  let origin = '';
  let tab = null;
  try {
    tab = await chrome.tabs.get(tabId);
    if (tab && tab.url) { try { origin = new URL(tab.url).origin; } catch (_e) { origin = ''; } }
  } catch (_e) { /* tab gone */ }

  // FSB's Control Panel has file inputs of its own. There is no audit record for
  // this: the Control Panel lists the audited origins as sites to give or refuse
  // consent. MCP's route reads the code from `code` (createMcpUploadFailure).
  const extensionPage = extensionPageInTab(tab);
  if (extensionPage) {
    automationLogger.logActionExecution(null, 'cdpUploadFile', 'complete', { success: false, tabId, blocked: true, reason: 'extension-page' });
    return { ...extensionPage, code: extensionPage.errorCode };
  }

  async function audit(outcome, decision, errName) {
    if (!auditLog || typeof auditLog.append !== 'function') return;
    try {
      // The audit-log whitelist has no path field by design; persist origin +
      // outcome + decision only. The full path could leak filesystem structure
      // and must not be written to any durable logs.
      const rec = { ts: Date.now(), origin, slug: 'upload_file', method: 'upload', sideEffectClass: 'mutating', consentDecision: decision, outcome };
      if (errName) rec.error = errName;
      const p = auditLog.append(rec);
      if (p && typeof p.catch === 'function') p.catch(() => {});
    } catch (_e) { /* audit is best-effort, never blocks the action */ }
  }

  if (!tabId) return { success: false, error: 'No tab ID available' };
  if (typeof selector !== 'string' || !selector.trim()) {
    return { success: false, error: 'upload_file requires a selector (CSS selector for the file input)' };
  }
  if (typeof filePath !== 'string' || !filePath.trim()) {
    return { success: false, error: 'upload_file requires file_path (an absolute path to the file)' };
  }

  // Security posture A: sensitive-path denylist (shared chokepoint, both front doors).
  // Fail closed if the module failed to load or its contract is incomplete.
  if (!denylist
      || typeof denylist.isAbsolutePath !== 'function'
      || typeof denylist.classify !== 'function'
      || typeof denylist.basenameOf !== 'function') {
    automationLogger.logActionExecution(null, 'cdpUploadFile', 'complete', { success: false, tabId, blocked: true, reason: 'denylist-unavailable' });
    await audit('blocked', 'denylist-unavailable', null);
    return { success: false, error: 'upload_file blocked: sensitive-path denylist unavailable', reason: 'denylist-unavailable' };
  }

  let absolutePath = false;
  try {
    absolutePath = denylist.isAbsolutePath(filePath);
  } catch (error) {
    automationLogger.logActionExecution(null, 'cdpUploadFile', 'complete', { success: false, tabId, blocked: true, reason: 'denylist-error' });
    await audit('blocked', 'denylist-error', (error && error.name) ? error.name : 'Error');
    return { success: false, error: 'upload_file blocked: sensitive-path denylist failed while checking the path', reason: 'denylist-error' };
  }
  if (!absolutePath) {
    await audit('blocked', 'non-absolute-path', null);
    return { success: false, error: 'upload_file requires an ABSOLUTE file path (relative or ~ paths cannot be resolved by the browser)' };
  }

  try {
    const verdict = denylist.classify(filePath, {
      allowManagedScreenshot: options.allowManagedScreenshot === true
    });
    if (verdict && verdict.denied) {
      automationLogger.logActionExecution(null, 'cdpUploadFile', 'complete', { success: false, tabId, blocked: true, reason: verdict.reason });
      await audit('blocked', verdict.reason || 'sensitive-path', null);
      return { success: false, error: 'upload_file blocked: the path matches a sensitive-path denylist rule (' + (verdict.reason || 'sensitive-path') + '); uploading secrets is not permitted', reason: verdict.reason };
    }
  } catch (error) {
    automationLogger.logActionExecution(null, 'cdpUploadFile', 'complete', { success: false, tabId, blocked: true, reason: 'denylist-error' });
    await audit('blocked', 'denylist-error', (error && error.name) ? error.name : 'Error');
    return { success: false, error: 'upload_file blocked: sensitive-path denylist failed while classifying the path', reason: 'denylist-error' };
  }

  let fileName = '';
  const redactPathForUploadLog = (value) => String(value).split(filePath).join(fileName || '[redacted-file-path]');
  let debuggerAttached = false;
  try {
    fileName = denylist.basenameOf(filePath);
    automationLogger.logActionExecution(null, 'cdpUploadFile', 'start', { tabId, selector, file: fileName });

    // Safari has no CDP, so DOM.setFileInputFiles does not exist. The container
    // app reads the bytes -- but ONLY inside a folder the user granted, because
    // App Sandbox forbids reading arbitrary absolute paths -- and a content
    // script sets them on the input via DataTransfer.
    //
    // This sits AFTER the denylist + audit gate above on purpose: a denied path
    // must never reach the native host. The bookmark containment check in the
    // app is a SECOND, independent constraint, not a replacement for the gate.
    //
    // globalThis.FsbPlatform is undefined on Chrome and in the chokepoint test
    // harness, so Chrome always continues to the CDP path below.
    if (globalThis.FsbPlatform && globalThis.FsbPlatform.caps && globalThis.FsbPlatform.caps.cdp === false) {
      const reader = globalThis.FsbNativeFileReader;
      if (!reader || typeof reader.readFile !== 'function') {
        automationLogger.logActionExecution(null, 'cdpUploadFile', 'complete', { success: false, tabId, blocked: true, reason: 'native-reader-unavailable' });
        await audit('blocked', 'native-reader-unavailable', null);
        return { success: false, error: 'upload_file blocked: the native file reader is unavailable', reason: 'native-reader-unavailable' };
      }

      // The gate above only saw filePath. A symlink in a granted folder can
      // name a secret under an innocent path, so the reader re-runs the same
      // rules on the path the host actually opened.
      const read = await reader.readFile(filePath, {
        screenResolvedPath: (resolvedPath) => denylist.classify(resolvedPath, {
          allowManagedScreenshot: options.allowManagedScreenshot === true
        })
      });
      if (!read || read.ok !== true) {
        const readReason = (read && read.reason) ? read.reason : 'native-read-failed';
        automationLogger.logActionExecution(null, 'cdpUploadFile', 'complete', { success: false, tabId, blocked: true, reason: readReason });
        await audit('blocked', readReason, null);
        return {
          success: false,
          error: 'upload_file blocked: ' + ((read && read.message) ? read.message : 'the file could not be read'),
          reason: readReason
        };
      }

      // Inject + send once, deliberately NOT sendMessageWithRetry: a retry after
      // a lost reply would set the file again and fire a second change event,
      // which on auto-upload inputs is a double upload. frameId 0 because that
      // is the only frame the content scripts are injected into.
      if (typeof ensureContentScriptInjected === 'function') {
        await ensureContentScriptInjected(tabId);
      }
      const applied = await chrome.tabs.sendMessage(tabId, {
        action: 'executeAction',
        tool: 'domSetFileInput',
        params: { selector, name: read.name, mime: read.mime, dataB64: read.dataB64 }
      }, { frameId: 0 });
      if (!applied || applied.success === false) {
        const appliedMsg = (applied && applied.error) ? applied.error : 'the page did not accept the file';
        automationLogger.logActionExecution(null, 'cdpUploadFile', 'complete', { success: false, tabId, error: redactPathForUploadLog(appliedMsg) });
        await audit('error', 'allow', null);
        return { success: false, error: 'upload_file failed: ' + redactPathForUploadLog(appliedMsg) };
      }

      automationLogger.logActionExecution(null, 'cdpUploadFile', 'complete', { success: true, tabId, selector, file: fileName });
      await audit('success', 'allow', null);
      // trusted:false is not cosmetic -- a site gating on event.isTrusted will
      // reject this even though input.files is genuinely populated.
      return {
        success: true,
        method: 'dom_set_file_input',
        selector,
        file: fileName,
        size: read.size,
        trusted: false,
        degraded: true,
        hadEffect: true
      };
    }

    await attachFsbDebugger(tabId, 'upload_file');
    debuggerAttached = true;

    const doc = await chrome.debugger.sendCommand({ tabId }, 'DOM.getDocument', { depth: 0 });
    const rootNodeId = doc && doc.root && doc.root.nodeId;
    if (!rootNodeId) throw new Error('could not resolve the document root');

    const q = await chrome.debugger.sendCommand({ tabId }, 'DOM.querySelector', { nodeId: rootNodeId, selector });
    let nodeId = q && q.nodeId;
    if (!nodeId) throw new Error('no element matched selector: ' + selector);

    // Ensure the node is a file input; if not, look for a descendant
    // input[type=file] (handles styled dropzones / labels that wrap a hidden one).
    let isFileInput = false;
    try {
      const desc = await chrome.debugger.sendCommand({ tabId }, 'DOM.describeNode', { nodeId });
      const node = desc && desc.node;
      if (node && node.nodeName === 'INPUT') {
        const attrs = node.attributes || [];
        for (let i = 0; i + 1 < attrs.length; i += 2) {
          if (attrs[i] === 'type' && String(attrs[i + 1]).toLowerCase() === 'file') { isFileInput = true; break; }
        }
      }
    } catch (_e) { /* describeNode best-effort */ }

    if (!isFileInput) {
      const q2 = await chrome.debugger.sendCommand({ tabId }, 'DOM.querySelector', { nodeId, selector: 'input[type="file"]' });
      if (q2 && q2.nodeId) { nodeId = q2.nodeId; isFileInput = true; }
    }
    if (!isFileInput) {
      throw new Error('selector did not resolve to an <input type="file"> (or a container holding one): ' + selector);
    }

    // Set the file by absolute path -- the browser process performs the disk
    // read and fires input/change natively.
    await chrome.debugger.sendCommand({ tabId }, 'DOM.setFileInputFiles', { nodeId, files: [filePath] });

    // The upload has succeeded. Leave the detach to the finally block (which
    // swallows detach errors) so a detach hiccup can never flip a real success
    // into a reported failure -- a false negative could trigger a retry / double
    // upload.
    automationLogger.logActionExecution(null, 'cdpUploadFile', 'complete', { success: true, tabId, selector, file: fileName });
    await audit('success', 'allow', null);
    return { success: true, method: 'cdp_set_file_input', selector, file: fileName, hadEffect: true };
  } catch (error) {
    const msg = error && error.message ? error.message : String(error);
    const redactedMsg = redactPathForUploadLog(msg);
    automationLogger.logActionExecution(null, 'cdpUploadFile', 'complete', { success: false, tabId, error: redactedMsg });
    await audit('error', 'allow', (error && error.name) ? error.name : 'Error');
    if (error && error.code === 'SCREENSHOT_DEBUGGER_BUSY') {
      return {
        success: false,
        error: error.message,
        code: error.code,
        retryable: true
      };
    }
    return { success: false, error: 'upload_file failed: ' + redactedMsg };
  } finally {
    if (debuggerAttached) {
      try { await (globalThis.FsbDebuggerSessions || chrome.debugger).detach({ tabId }); } catch (_e) { /* ignore */ }
    }
  }
}

/**
 * #156: page-side probe for cdpClickAt. Serialized via toString() and run with
 * Runtime.evaluate, so it must stay self-contained (no closures).
 * Walks from the hit-tested element up through ancestors (crossing shadow
 * roots) and reports a disabled form control, aria-disabled="true", or inert.
 * Only form controls are tested with :disabled. The browser already applies
 * fieldset inheritance, including the first-<legend> exemption, to each
 * control, so matching the <fieldset> itself would wrongly refuse an enabled
 * control in its legend.
 * @returns {{disabled: boolean, reason?: string, tag?: string, text?: string}}
 */
function fsbDisabledTargetProbe(x, y) {
  var el = document.elementFromPoint(x, y);
  while (el && el.shadowRoot && typeof el.shadowRoot.elementFromPoint === 'function') {
    var inner = el.shadowRoot.elementFromPoint(x, y);
    if (!inner || inner === el) break;
    el = inner;
  }
  var controlTags = { BUTTON: true, INPUT: true, SELECT: true, TEXTAREA: true, OPTION: true, OPTGROUP: true };
  var node = el;
  while (node) {
    if (node.nodeType === 1) {
      var reason = null;
      if (controlTags[node.tagName]) {
        try { if (node.matches(':disabled')) reason = 'native_disabled'; } catch (_e) { /* :disabled unsupported */ }
      }
      if (!reason && node.getAttribute('aria-disabled') === 'true') reason = 'aria_disabled';
      if (!reason && node.hasAttribute('inert')) reason = 'inert';
      if (reason) {
        return {
          disabled: true,
          reason: reason,
          tag: node.tagName,
          text: String(node.innerText || node.textContent || '').trim().slice(0, 60)
        };
      }
    }
    node = node.parentNode || node.host || null;
  }
  return { disabled: false };
}

/**
 * Page-side probe for cdpScrollAt: where the page and the scroll container
 * under (x, y) currently sit, plus the URL, where map apps keep their zoom
 * level. Stuck detection compares one scroll_at call's position with the
 * next, so a wheel tick that moved something reads as a new action and a tick
 * that moved nothing reads as a repeat. Serialized via toString() and run
 * with Runtime.evaluate, so it must stay self-contained (no closures).
 * @returns {{url: string, scrollX: number, scrollY: number, containerTop: number|null, containerLeft: number|null}}
 */
function fsbWheelPositionProbe(x, y) {
  var el = document.elementFromPoint(x, y);
  while (el && el.shadowRoot && typeof el.shadowRoot.elementFromPoint === 'function') {
    var inner = el.shadowRoot.elementFromPoint(x, y);
    if (!inner || inner === el) break;
    el = inner;
  }
  var container = null;
  for (var node = el; node && !container; node = node.parentNode || node.host || null) {
    // The window's own scroll position covers <html> and <body>.
    if (node.nodeType !== 1 || node === document.documentElement || node === document.body) continue;
    if (node.scrollHeight <= node.clientHeight && node.scrollWidth <= node.clientWidth) continue;
    var style = getComputedStyle(node);
    if (/auto|scroll|overlay/.test(style.overflowY + ' ' + style.overflowX)) container = node;
  }
  return {
    url: location.href,
    scrollX: Math.round(window.scrollX),
    scrollY: Math.round(window.scrollY),
    containerTop: container ? Math.round(container.scrollTop) : null,
    containerLeft: container ? Math.round(container.scrollLeft) : null
  };
}

/**
 * Direct CDP tool dispatcher for tool-executor.js CDP routing.
 *
 * Called from ai/tool-executor.js via the cdpHandler wrapper:
 *   executeCDPToolDirect({ tool: cdpVerb, params: params }, tabId)
 *
 * Routes each _cdpVerb from tool-definitions.js to the corresponding
 * chrome.debugger CDP commands. Returns a Promise with structured result.
 *
 * Unlike the handleCDP* message-handler functions (which use sendResponse
 * callbacks), this function uses async/await with direct return values.
 *
 * @param {Object} request - { tool: string (cdpVerb), params: Object }
 * @param {number} tabId - Chrome tab ID to execute against
 * @returns {Promise<Object>} { success, method, error?, ... }
 */
async function executeCDPToolDirect(request, tabId) {
  if (!tabId) return { success: false, error: 'No tab ID available' };
  // Chrome ends the session of an agent's tab when another extension opens a
  // frame on the page (utils/debugger-sessions.js). Without it a background tab
  // takes no native input, so it is taken again here, outside the lease.
  const refusal = await globalThis.FsbDebuggerSessions?.ensure?.(tabId);
  if (refusal?.code === 'FOREIGN_EXTENSION_FRAME') return cdpFailureResult(refusal);
  const dispatch = () => executeCDPToolDirectUnlocked(request, tabId);
  const leaseApi = globalThis.FsbCdpLease;
  if (!leaseApi || typeof leaseApi.run !== 'function') {
    return withPagePointerInput(tabId, request.tool, dispatch);
  }
  try {
    return await withPagePointerInput(tabId, request.tool, () => leaseApi.run(
      tabId, dispatch, { timeoutMs: 10000, holdMs: cdpToolLeaseHoldMs(request.params) }
    ));
  } catch (error) {
    return cdpFailureResult(error);
  }
}

// Hold and drag verbs run for as long as the caller asks; the lease watchdog
// has to outlast them.
function cdpToolLeaseHoldMs(params) {
  const p = params || {};
  const perStepMs = (Number(p.stepDelayMs) || Number(p.maxDelayMs) || 0) + 50;
  return 20000 + (Number(p.holdMs) || 0) + (Number(p.steps) || 0) * perStepMs;
}

async function executeCDPToolDirectUnlocked(request, tabId) {
  const { tool: verb, params } = request;

  if (!tabId) {
    return { success: false, error: 'No tab ID available' };
  }

  if (typeof chrome !== 'undefined' && chrome.tabs && typeof chrome.tabs.get === 'function') {
    const refusal = extensionPageInTab(await chrome.tabs.get(tabId).catch(() => null));
    if (refusal) return refusal;
  }

  // MCP calls this handler directly, bypassing ai/tool-executor.js. Keep the
  // Safari route here too, inside the lease and after the extension-page guard.
  const platform = globalThis.FsbPlatform;
  const domVerb = platform?.caps?.trustedInput === false
    ? platform.CDP_DOM_FALLBACKS?.[verb]
    : null;
  if (domVerb) {
    const answer = await sendMessageWithRetry(tabId, {
      action: 'executeAction', tool: domVerb, params: params || {}
    });
    // The bridge reads an answer without a verdict as success.
    return answer && typeof answer === 'object' ? answer : emptyPageAnswer(true);
  }

  // Attach only after the caller owns the per-tab lease. Internal warm
  // attachments may be released, but external debugger owners are preserved.
  async function attachDebugger() {
    if (verb !== 'cdpInsertText') await requireForegroundNativeInput(tabId);
    await attachFsbDebugger(tabId, `executeCDPToolDirect:${verb}`);
  }

  switch (verb) {

    // -----------------------------------------------------------------
    // cdpCaptureScreenshot: actual Chromium-composited page image
    // -----------------------------------------------------------------
    case 'cdpCaptureScreenshot': {
      const engine = globalThis.FsbScreenshotCapture;
      if (!engine || typeof engine.capture !== 'function') {
        return {
          success: false,
          error: 'Screenshot capture engine unavailable',
          code: 'SCREENSHOT_CAPTURE_FAILED',
          retryable: false
        };
      }
      // The default wait before the picture ends once the page is at rest, as
      // it does for MCP clients (utils/screenshot-capture.js settleScript).
      return await engine.capture(params || {}, tabId, { skipLease: true, adaptiveSettle: true });
    }

    // -----------------------------------------------------------------
    // cdpClickAt: mousePressed + mouseReleased at (x, y) with modifiers
    // -----------------------------------------------------------------
    case 'cdpClickAt': {
      const { x, y, shiftKey, ctrlKey, altKey } = params || {};
      // T-182-01: Validate coordinates are finite numbers
      if (!Number.isFinite(x) || !Number.isFinite(y)) {
        return { success: false, error: 'cdpClickAt: x and y must be finite numbers' };
      }
      let debuggerAttached = false;
      try {
        automationLogger.logActionExecution(null, 'cdpClickAt', 'start', { tabId, x, y });
        await attachDebugger();
        debuggerAttached = true;

        const modifiers = (altKey ? 1 : 0) | (ctrlKey ? 2 : 0) | (shiftKey ? 8 : 0);

        // #156: trusted CDP clicks bypass the content-side readiness checks, so
        // a click refused by `click` (aria-disabled / disabled) could still land
        // via click_at. Probe the hit target first and refuse disabled controls.
        // Probe failures fail open (canvas apps, cross-origin frames).
        let disabledProbe = null;
        try {
          const probeEval = await chrome.debugger.sendCommand({ tabId }, 'Runtime.evaluate', {
            expression: '(' + fsbDisabledTargetProbe.toString() + ')(' + JSON.stringify(x) + ',' + JSON.stringify(y) + ')',
            returnByValue: true
          });
          disabledProbe = probeEval && probeEval.result ? probeEval.result.value : null;
        } catch (_probeErr) { disabledProbe = null; }
        if (disabledProbe && disabledProbe.disabled) {
          automationLogger.logActionExecution(null, 'cdpClickAt', 'complete', { success: false, tabId, x, y, blocked: 'target_disabled', reason: disabledProbe.reason });
          return {
            success: false,
            hadEffect: false,
            blocked: true,
            code: 'TARGET_DISABLED',
            reason: disabledProbe.reason,
            target: { tag: disabledProbe.tag || null, text: disabledProbe.text || null },
            error: 'Click refused: the element at (' + x + ', ' + y + ') is disabled (' + disabledProbe.reason + '). ' +
              'The page is blocking this action; do not report it as done. Satisfy the precondition first or call fail_task.'
          };
        }

        await chrome.debugger.sendCommand({ tabId }, 'Input.dispatchMouseEvent', {
          type: 'mousePressed', x, y, button: 'left', clickCount: 1, modifiers
        });
        await chrome.debugger.sendCommand({ tabId }, 'Input.dispatchMouseEvent', {
          type: 'mouseReleased', x, y, button: 'left', clickCount: 1, modifiers
        });

        await (globalThis.FsbDebuggerSessions || chrome.debugger).detach({ tabId });
        debuggerAttached = false;

        automationLogger.logActionExecution(null, 'cdpClickAt', 'complete', { success: true, tabId, x, y });
        return { success: true, method: 'cdp_direct', x, y };
      } catch (error) {
        automationLogger.logActionExecution(null, 'cdpClickAt', 'complete', { success: false, tabId, error: error.message });
        return cdpFailureResult(error);
      } finally {
        if (debuggerAttached) {
          try { await (globalThis.FsbDebuggerSessions || chrome.debugger).detach({ tabId }); } catch (_e) { /* ignore */ }
        }
      }
    }

    // -----------------------------------------------------------------
    // cdpClickAndHold: mousePressed, wait holdMs, mouseReleased
    // -----------------------------------------------------------------
    case 'cdpClickAndHold': {
      const { x, y } = params || {};
      const holdMs = (params && params.holdMs) || 5000;
      // T-182-01: Validate coordinates
      if (!Number.isFinite(x) || !Number.isFinite(y)) {
        return { success: false, error: 'cdpClickAndHold: x and y must be finite numbers' };
      }
      let debuggerAttached = false;
      try {
        automationLogger.logActionExecution(null, 'cdpClickAndHold', 'start', { tabId, x, y, holdMs });
        await attachDebugger();
        debuggerAttached = true;

        await chrome.debugger.sendCommand({ tabId }, 'Input.dispatchMouseEvent', {
          type: 'mousePressed', x, y, button: 'left', clickCount: 1
        });
        await new Promise(r => setTimeout(r, holdMs));
        await chrome.debugger.sendCommand({ tabId }, 'Input.dispatchMouseEvent', {
          type: 'mouseReleased', x, y, button: 'left', clickCount: 1
        });

        await (globalThis.FsbDebuggerSessions || chrome.debugger).detach({ tabId });
        debuggerAttached = false;

        automationLogger.logActionExecution(null, 'cdpClickAndHold', 'complete', { success: true, tabId, x, y, holdMs });
        return { success: true, method: 'cdp_direct', x, y, holdMs };
      } catch (error) {
        automationLogger.logActionExecution(null, 'cdpClickAndHold', 'complete', { success: false, tabId, error: error.message });
        return cdpFailureResult(error);
      } finally {
        if (debuggerAttached) {
          try { await (globalThis.FsbDebuggerSessions || chrome.debugger).detach({ tabId }); } catch (_e) { /* ignore */ }
        }
      }
    }

    // -----------------------------------------------------------------
    // cdpDrag: mousePressed at start, mouseMoved steps, mouseReleased at end
    // -----------------------------------------------------------------
    case 'cdpDrag': {
      const { startX, startY, endX, endY, shiftKey, ctrlKey, altKey } = params || {};
      const steps = (params && params.steps) || 10;
      const stepDelayMs = (params && params.stepDelayMs) || 20;
      // T-182-01: Validate coordinates
      if (!Number.isFinite(startX) || !Number.isFinite(startY) ||
          !Number.isFinite(endX) || !Number.isFinite(endY)) {
        return { success: false, error: 'cdpDrag: all coordinates must be finite numbers' };
      }
      let debuggerAttached = false;
      try {
        automationLogger.logActionExecution(null, 'cdpDrag', 'start', { tabId, startX, startY, endX, endY, steps });
        await attachDebugger();
        debuggerAttached = true;

        const modifiers = (altKey ? 1 : 0) | (ctrlKey ? 2 : 0) | (shiftKey ? 8 : 0);

        await chrome.debugger.sendCommand({ tabId }, 'Input.dispatchMouseEvent', {
          type: 'mousePressed', x: startX, y: startY, button: 'left', clickCount: 1, modifiers
        });
        for (let i = 1; i <= steps; i++) {
          const progress = i / steps;
          const currentX = startX + (endX - startX) * progress;
          const currentY = startY + (endY - startY) * progress;
          await chrome.debugger.sendCommand({ tabId }, 'Input.dispatchMouseEvent', {
            type: 'mouseMoved', x: currentX, y: currentY, button: 'left', modifiers
          });
          if (i < steps) {
            await new Promise(r => setTimeout(r, stepDelayMs));
          }
        }
        await chrome.debugger.sendCommand({ tabId }, 'Input.dispatchMouseEvent', {
          type: 'mouseReleased', x: endX, y: endY, button: 'left', clickCount: 1, modifiers
        });

        await (globalThis.FsbDebuggerSessions || chrome.debugger).detach({ tabId });
        debuggerAttached = false;

        automationLogger.logActionExecution(null, 'cdpDrag', 'complete', { success: true, tabId, startX, startY, endX, endY, steps });
        return { success: true, method: 'cdp_direct', startX, startY, endX, endY, steps };
      } catch (error) {
        automationLogger.logActionExecution(null, 'cdpDrag', 'complete', { success: false, tabId, error: error.message });
        return cdpFailureResult(error);
      } finally {
        if (debuggerAttached) {
          try { await (globalThis.FsbDebuggerSessions || chrome.debugger).detach({ tabId }); } catch (_e) { /* ignore */ }
        }
      }
    }

    // -----------------------------------------------------------------
    // cdpDragVariableSpeed: same as cdpDrag but randomized step delays
    // -----------------------------------------------------------------
    case 'cdpDragVariableSpeed': {
      const { startX, startY, endX, endY } = params || {};
      const steps = (params && params.steps) || 20;
      const minDelayMs = (params && params.minDelayMs) || 5;
      const maxDelayMs = (params && params.maxDelayMs) || 40;
      // T-182-01: Validate coordinates
      if (!Number.isFinite(startX) || !Number.isFinite(startY) ||
          !Number.isFinite(endX) || !Number.isFinite(endY)) {
        return { success: false, error: 'cdpDragVariableSpeed: all coordinates must be finite numbers' };
      }
      let debuggerAttached = false;
      try {
        automationLogger.logActionExecution(null, 'cdpDragVariableSpeed', 'start', { tabId, startX, startY, endX, endY, steps });
        await attachDebugger();
        debuggerAttached = true;

        await chrome.debugger.sendCommand({ tabId }, 'Input.dispatchMouseEvent', {
          type: 'mousePressed', x: startX, y: startY, button: 'left', clickCount: 1
        });
        for (let i = 1; i <= steps; i++) {
          const progress = i / steps;
          const currentX = startX + (endX - startX) * progress;
          const currentY = startY + (endY - startY) * progress;
          await chrome.debugger.sendCommand({ tabId }, 'Input.dispatchMouseEvent', {
            type: 'mouseMoved', x: currentX, y: currentY, button: 'left'
          });
          if (i < steps) {
            const delay = Math.floor(Math.random() * (maxDelayMs - minDelayMs + 1)) + minDelayMs;
            await new Promise(r => setTimeout(r, delay));
          }
        }
        await chrome.debugger.sendCommand({ tabId }, 'Input.dispatchMouseEvent', {
          type: 'mouseReleased', x: endX, y: endY, button: 'left', clickCount: 1
        });

        await (globalThis.FsbDebuggerSessions || chrome.debugger).detach({ tabId });
        debuggerAttached = false;

        automationLogger.logActionExecution(null, 'cdpDragVariableSpeed', 'complete', { success: true, tabId, startX, startY, endX, endY, steps });
        return { success: true, method: 'cdp_direct', startX, startY, endX, endY, steps };
      } catch (error) {
        automationLogger.logActionExecution(null, 'cdpDragVariableSpeed', 'complete', { success: false, tabId, error: error.message });
        return cdpFailureResult(error);
      } finally {
        if (debuggerAttached) {
          try { await (globalThis.FsbDebuggerSessions || chrome.debugger).detach({ tabId }); } catch (_e) { /* ignore */ }
        }
      }
    }

    // -----------------------------------------------------------------
    // cdpScrollAt: mouseWheel event at (x, y) with deltaX/deltaY
    // -----------------------------------------------------------------
    case 'cdpScrollAt': {
      const { x, y } = params || {};
      const deltaX = (params && params.deltaX) || 0;
      const deltaY = (params && typeof params.deltaY === 'number') ? params.deltaY : -120;
      // T-182-01: Validate coordinates
      if (!Number.isFinite(x) || !Number.isFinite(y)) {
        return { success: false, error: 'cdpScrollAt: x and y must be finite numbers' };
      }
      let debuggerAttached = false;
      try {
        automationLogger.logActionExecution(null, 'cdpScrollAt', 'start', { tabId, x, y, deltaX, deltaY });
        await attachDebugger();
        debuggerAttached = true;

        await chrome.debugger.sendCommand({ tabId }, 'Input.dispatchMouseEvent', {
          type: 'mouseWheel', x, y, deltaX, deltaY
        });

        // The scroll_at tool asks where the tick left the view, so stuck
        // detection can tell a tick that moved something from one that did
        // not. Read right away: the scroll may still be animating, but each
        // call sees at least the previous tick's result, and that call-to-call
        // change is all the comparison needs. Remote control does not ask, so
        // its wheel events stay one round trip. A failed probe only drops the
        // position.
        let position = null;
        if (params && params.reportPosition === true) {
          try {
            const positionEval = await chrome.debugger.sendCommand({ tabId }, 'Runtime.evaluate', {
              expression: '(' + fsbWheelPositionProbe.toString() + ')(' + JSON.stringify(x) + ',' + JSON.stringify(y) + ')',
              returnByValue: true
            });
            position = positionEval && positionEval.result ? (positionEval.result.value || null) : null;
          } catch (_positionErr) { position = null; }
        }

        await (globalThis.FsbDebuggerSessions || chrome.debugger).detach({ tabId });
        debuggerAttached = false;

        automationLogger.logActionExecution(null, 'cdpScrollAt', 'complete', { success: true, tabId, x, y, deltaX, deltaY });
        const scrollResult = { success: true, method: 'cdp_direct', x, y, deltaX, deltaY };
        if (position) scrollResult.position = position;
        return scrollResult;
      } catch (error) {
        automationLogger.logActionExecution(null, 'cdpScrollAt', 'complete', { success: false, tabId, error: error.message });
        return cdpFailureResult(error);
      } finally {
        if (debuggerAttached) {
          try { await (globalThis.FsbDebuggerSessions || chrome.debugger).detach({ tabId }); } catch (_e) { /* ignore */ }
        }
      }
    }

    // -----------------------------------------------------------------
    // cdpInsertText: Input.insertText with optional clearFirst
    // -----------------------------------------------------------------
    case 'cdpInsertText': {
      const { text, clearFirst, selector } = params || {};
      const position = params?.position || (clearFirst ? 'replace_all' : 'caret');
      if (!text) {
        return { success: false, error: 'cdpInsertText: no text provided' };
      }
      let debuggerAttached = false;
      let textInserted = false;
      try {
        automationLogger.logActionExecution(null, 'cdpInsertText', 'start', { tabId, textLength: text.length });
        await attachDebugger();
        debuggerAttached = true;

        // Marked by the autopilot: text its task does not give (ai/loop-tools.js dispatch).
        const inserted = await dispatchCdpTextInsertion(tabId, text, position, selector,
          { refuseSecret: params.refuseSecret === true });
        if (!inserted.success) return inserted;
        textInserted = true;

        await (globalThis.FsbDebuggerSessions || chrome.debugger).detach({ tabId });
        debuggerAttached = false;

        automationLogger.logActionExecution(null, 'cdpInsertText', 'complete', { success: true, tabId, textLength: text.length });
        return { success: true, method: 'cdp_direct', text, length: text.length };
      } catch (error) {
        automationLogger.logActionExecution(null, 'cdpInsertText', 'complete', { success: false, tabId, error: error.message });
        const failure = cdpFailureResult(error);
        return textInserted || error?.mayHaveExecuted
          ? { ...failure, outcome: 'unknown', mayHaveExecuted: true, retryable: false }
          : failure;
      } finally {
        if (debuggerAttached) {
          try { await (globalThis.FsbDebuggerSessions || chrome.debugger).detach({ tabId }); } catch (_e) { /* ignore */ }
        }
      }
    }

    // -----------------------------------------------------------------
    // cdpDoubleClickAt: two rapid clicks with clickCount=2 on second
    // -----------------------------------------------------------------
    case 'cdpDoubleClickAt': {
      const { x, y } = params || {};
      // T-182-01: Validate coordinates
      if (!Number.isFinite(x) || !Number.isFinite(y)) {
        return { success: false, error: 'cdpDoubleClickAt: x and y must be finite numbers' };
      }
      let debuggerAttached = false;
      try {
        automationLogger.logActionExecution(null, 'cdpDoubleClickAt', 'start', { tabId, x, y });
        await attachDebugger();
        debuggerAttached = true;

        // First click
        await chrome.debugger.sendCommand({ tabId }, 'Input.dispatchMouseEvent', {
          type: 'mousePressed', x, y, button: 'left', clickCount: 1
        });
        await chrome.debugger.sendCommand({ tabId }, 'Input.dispatchMouseEvent', {
          type: 'mouseReleased', x, y, button: 'left', clickCount: 1
        });

        // Second click with clickCount=2
        await chrome.debugger.sendCommand({ tabId }, 'Input.dispatchMouseEvent', {
          type: 'mousePressed', x, y, button: 'left', clickCount: 2
        });
        await chrome.debugger.sendCommand({ tabId }, 'Input.dispatchMouseEvent', {
          type: 'mouseReleased', x, y, button: 'left', clickCount: 2
        });

        await (globalThis.FsbDebuggerSessions || chrome.debugger).detach({ tabId });
        debuggerAttached = false;

        automationLogger.logActionExecution(null, 'cdpDoubleClickAt', 'complete', { success: true, tabId, x, y });
        return { success: true, method: 'cdp_direct', x, y };
      } catch (error) {
        automationLogger.logActionExecution(null, 'cdpDoubleClickAt', 'complete', { success: false, tabId, error: error.message });
        return cdpFailureResult(error);
      } finally {
        if (debuggerAttached) {
          try { await (globalThis.FsbDebuggerSessions || chrome.debugger).detach({ tabId }); } catch (_e) { /* ignore */ }
        }
      }
    }

    // -----------------------------------------------------------------
    // Unknown verb
    // -----------------------------------------------------------------
    default:
      return { success: false, error: `Unknown CDP verb: ${verb}` };
  }
}

/**
 * Insert through the selected code editor's API in the page's JavaScript world.
 * @param {Object} request - The request object containing text to insert
 * @param {Object} sender - The message sender
 * @param {Function} sendResponse - Function to send response
 */
async function handleMonacoEditorInsert(request, sender, sendResponse) {
  const tabId = sender.tab?.id;
  const { text, clearFirst = true, selector } = request;

  if (!tabId || !text) {
    sendResponse({ success: false, error: !tabId ? 'No tab ID' : 'No text provided' });
    return;
  }

  try {
    const results = await chrome.scripting.executeScript({
      target: { tabId },
      world: 'MAIN',
      args: [text, clearFirst, selector || null, Date.now() + 6000],
      func: (codeText, replaceAll, css, notAfter) => {
        if (Date.now() > notAfter) return { success: false, retryable: true, mayHaveExecuted: false,
          error: 'Editor API lookup expired before any edit was sent' };
        const target = css ? document.querySelector(css) : document.activeElement;
        // Attempt 1: Monaco editor API
        if (typeof monaco !== 'undefined' && monaco.editor) {
          const editors = typeof monaco.editor.getEditors === 'function'
            ? monaco.editor.getEditors() : [];
          // A selector must identify its editor; never edit another model on the page.
          const candidates = css ? editors.filter(e => {
            const node = e.getDomNode?.();
            return node && (node === target || node.contains(target) || target?.contains(node));
          }) : editors;
          const editor = candidates.find(e => e.hasTextFocus?.()) || (candidates.length === 1 ? candidates[0] : null);
          if (editor) {
            const model = editor.getModel();
            if (model) {
              const fullRange = model.getFullModelRange();
              const editRange = replaceAll ? fullRange : {
                startLineNumber: fullRange.endLineNumber,
                startColumn: fullRange.endColumn,
                endLineNumber: fullRange.endLineNumber,
                endColumn: fullRange.endColumn
              };
              editor.executeEdits('fsb-automation', [{
                range: editRange,
                text: codeText
              }]);
              // Move cursor to end
              const lastLine = model.getLineCount();
              const lastCol = model.getLineMaxColumn(lastLine);
              editor.setPosition({ lineNumber: lastLine, column: lastCol });
              return { success: true, method: 'monaco_executeEdits' };
            }
          }
          // Fallback: try models directly
          const models = typeof monaco.editor.getModels === 'function'
            ? monaco.editor.getModels() : [];
          if (!css && editors.length === 0 && models.length === 1) {
            const model = models[0];
            const fullRange = model.getFullModelRange();
            const editRange = replaceAll ? fullRange : {
              startLineNumber: fullRange.endLineNumber,
              startColumn: fullRange.endColumn,
              endLineNumber: fullRange.endLineNumber,
              endColumn: fullRange.endColumn
            };
            model.pushEditOperations([], [{
              range: editRange,
              text: codeText
            }], () => null);
            return { success: true, method: 'monaco_pushEditOperations' };
          }
        }

        // Attempt 2: CodeMirror 6 API
        const cmElement = target?.closest('.cm-editor') || target?.querySelector('.cm-editor');
        const cmContent = cmElement?.querySelector('.cm-content');
        const view = cmContent?.cmTile?.root?.view || cmContent?.cmView?.rootView?.view ||
          cmContent?.cmView?.view || cmElement?.cmView?.view;
        if (view) {
          view.dispatch({
            changes: { from: replaceAll ? 0 : view.state.doc.length, to: view.state.doc.length, insert: codeText },
            selection: { anchor: (replaceAll ? 0 : view.state.doc.length) + codeText.length }
          });
          return { success: true, method: 'codemirror6_dispatch' };
        }

        const cm5 = target?.closest('.CodeMirror') || target?.querySelector('.CodeMirror');
        if (cm5?.CodeMirror) {
          const editor = cm5.CodeMirror;
          const doc = editor.getDoc();
          const end = { line: doc.lastLine(), ch: doc.getLine(doc.lastLine()).length };
          doc.replaceRange(codeText, replaceAll ? { line: doc.firstLine(), ch: 0 } : end, end, '+input');
          editor.setCursor(editor.posFromIndex(editor.getValue().length));
          return { success: true, method: 'codemirror5_replaceRange' };
        }

        const aceElement = target?.closest('.ace_editor') || target?.querySelector('.ace_editor');
        const aceEditor = aceElement?.env?.editor;
        if (aceEditor) {
          if (replaceAll) aceEditor.setValue(codeText, -1);
          else {
            const session = aceEditor.session;
            const row = session.getLength() - 1;
            session.insert({ row, column: session.getLine(row).length }, codeText);
          }
          aceEditor.navigateFileEnd();
          return { success: true, method: 'ace_session_insert' };
        }

        return { success: false, error: 'No editor API found on page' };
      }
    });

    const result = results?.[0]?.result;
    if (result?.success) {
      sendResponse(result);
    } else {
      sendResponse({ success: false, error: result?.error || 'Editor API injection returned no result' });
    }
  } catch (error) {
    sendResponse({ success: false, error: error.message });
  }
}
