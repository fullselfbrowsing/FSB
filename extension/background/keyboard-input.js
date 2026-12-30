// Global keyboard emulator instance
let keyboardEmulator = null;

// Screenshot capture calls this only while holding the per-tab CDP lease. It
// may release FSB's own warm keyboard attachment, but never detaches DevTools
// or another extension's debugger owner.
globalThis.FsbReleaseOwnedDebuggerForTab = async function(tabId) {
  if (keyboardEmulator && keyboardEmulator.isAttachedTo(tabId)) {
    await keyboardEmulator.detachDebugger(tabId);
  }
};

/**
 * Initialize keyboard emulator if not already initialized
 */
function initializeKeyboardEmulator() {
  if (!keyboardEmulator) {
    keyboardEmulator = new KeyboardEmulator();
  }
  return keyboardEmulator;
}

// Reconcile the KeyboardEmulator when Chrome initiates a debugger detach on its
// attached tab (navigation, canceled_by_user banner dismissal, target crash/close).
// Without this, a Chrome-side detach would leave the emulator's
// debuggerAttached/attachedTabId/attachPromise stale and poison the next attach.
// Mirrors the network-capture.js onDetach style; registered once at boot beside the
// onRemoved/onSuspend cleanup. Guarded + non-throwing so a reconcile failure never
// disrupts other onDetach concerns.
if (chrome.debugger && chrome.debugger.onDetach && typeof chrome.debugger.onDetach.addListener === 'function') {
  chrome.debugger.onDetach.addListener((source) => {
    try {
      if (keyboardEmulator && source && typeof keyboardEmulator.handleExternalDetach === 'function') {
        keyboardEmulator.handleExternalDetach(source.tabId);
      }
    } catch (err) {
      console.warn('[FSB KeyboardEmulator] onDetach reconcile failed (non-blocking):', err && err.message);
    }
  });
}

/**
 * Handle keyboard emulator actions from content scripts
 * @param {Object} request - The keyboard action request
 * @param {Object} sender - The message sender
 * @param {Function} sendResponse - Response callback
 */
async function handleKeyboardDebuggerAction(request, sender, sendResponse) {
  const emulator = initializeKeyboardEmulator();
  let tabId;
  let cdpLease = null;
  let keyboardStarted = false;

  try {
    const { method, key, keys, text, specialKey, modifiers = {}, delay = 50 } = request;
    tabId = sender.tab.id;

    await requireForegroundNativeInput(tabId);
    if (method === 'checkForeground') {
      sendResponse({ success: true });
      return;
    }

    if (globalThis.FsbCdpLease && typeof globalThis.FsbCdpLease.acquire === 'function') {
      cdpLease = await globalThis.FsbCdpLease.acquire(tabId, {
        timeoutMs: 10000,
        holdMs: keyboardActionLeaseHoldMs(method, text, keys, delay)
      });
    }

    automationLogger.logActionExecution(null, `keyboard_${method}`, 'start', { tabId, key, specialKey });

    let result;
    keyboardStarted = true;

    switch (method) {
      case 'pressKey':
        if (!key) {
          throw new Error('Key parameter is required for pressKey');
        }
        result = await emulator.pressKey(tabId, key, modifiers, request.commands);
        break;

      case 'pressKeySequence':
        if (!keys || !Array.isArray(keys)) {
          throw new Error('Keys array is required for pressKeySequence');
        }
        result = await emulator.pressKeySequence(tabId, keys, modifiers, delay);
        break;

      case 'typeText':
        if (!text || typeof text !== 'string') {
          throw new Error('Text parameter is required for typeText');
        }
        result = await emulator.typeText(tabId, text, delay);
        break;

      case 'sendSpecialKey':
        if (!specialKey || typeof specialKey !== 'string') {
          throw new Error('SpecialKey parameter is required for sendSpecialKey');
        }
        result = await emulator.sendSpecialKey(tabId, specialKey);
        break;

      default:
        throw new Error(`Unknown keyboard emulator method: ${method}`);
    }

    // Release the keyboard operation; controlled tabs keep their debugger session.
    await emulator.detachDebugger(tabId);

    automationLogger.logActionExecution(null, `keyboard_${method}`, 'complete', { tabId, success: result.success });

    sendResponse({
      success: result.success,
      result: result,
      method: method,
      tabId: tabId,
      code: result && result.code ? result.code : undefined,
      retryable: Boolean(result && result.retryable),
      error: result?.error,
      mayHaveExecuted: result?.mayHaveExecuted
    });

  } catch (error) {
    // Release the keyboard operation even on error.
    if (tabId && keyboardStarted) {
      try {
        await emulator.detachDebugger(tabId);
      } catch (detachErr) {
        // Ignore detach errors during cleanup
      }
    }
    automationLogger.logActionExecution(null, `keyboard_${request.method}`, 'complete', { success: false, error: error.message });
    sendResponse({
      success: false,
      error: error.message || 'Keyboard emulator action failed',
      method: request.method,
      code: error && error.code ? error.code : undefined,
      retryable: Boolean(error && error.retryable)
    });
  } finally {
    if (cdpLease) cdpLease.release();
  }
}

// Typing holds the debugger for every key. Budget each one generously (the
// inter-key delay, the key down/up gap, and two CDP round trips) so a long
// string is never handed to the next CDP caller part-way through.
function keyboardActionLeaseHoldMs(method, text, keys, delay) {
  let presses = 1;
  if (method === 'typeText' && typeof text === 'string') presses = text.length;
  if (method === 'pressKeySequence' && Array.isArray(keys)) presses = keys.length;
  const perPressMs = (Number.isFinite(delay) ? Math.max(0, delay) : 50) + 100;
  return 20000 + presses * perPressMs;
}
