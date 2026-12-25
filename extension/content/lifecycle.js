// content/lifecycle.js -- MutationObserver, SPA navigation detection, background port
// Depends on: init.js, utils.js, dom-state.js, visual-feedback.js, messaging.js, dom-analysis.js
(function() {
  if (window.__FSB_SKIP_INIT__) return;

  const FSB = window.FSB;
  const logger = FSB.logger;

  // ============================================================================
  // DIRECT LOGIN HANDLER (Passwords Beta)
  // ============================================================================

  async function executeDirectLogin({ usernameSelector, passwordSelector, submitSelector, username, password }) {
    let filledUsername = false;
    let filledPassword = false;

    function findElement(selector) {
      if (!selector) return null;
      try {
        return document.querySelector(selector);
      } catch {
        return null;
      }
    }

    function setInputValue(el, value) {
      if (!el || !value) return false;
      el.focus();
      el.dispatchEvent(new FocusEvent('focus', { bubbles: true }));

      const nativeInputValueSetter = Object.getOwnPropertyDescriptor(
        window.HTMLInputElement.prototype, 'value'
      )?.set;

      if (nativeInputValueSetter) {
        nativeInputValueSetter.call(el, value);
      } else {
        el.value = value;
      }

      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
      el.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true }));
      el.dispatchEvent(new KeyboardEvent('keyup', { bubbles: true }));
      el.dispatchEvent(new FocusEvent('blur', { bubbles: true }));
      return true;
    }

    // Fill username
    if (usernameSelector && username) {
      const usernameEl = findElement(usernameSelector);
      if (usernameEl) {
        filledUsername = setInputValue(usernameEl, username);
      } else {
        const fallbackSelectors = [
          'input[type="email"]',
          'input[name="email"]',
          'input[name="username"]',
          'input[name="login"]',
          'input[type="text"][autocomplete="username"]',
          'input[type="text"][autocomplete*="user"]',
          'input[type="text"][name*="user"]',
          'input[type="text"][name*="login"]'
        ];
        for (const sel of fallbackSelectors) {
          const el = document.querySelector(sel);
          if (el && el.offsetParent !== null) {
            filledUsername = setInputValue(el, username);
            if (filledUsername) break;
          }
        }
      }
    }

    // Fill password
    if (passwordSelector && password) {
      const passwordEl = findElement(passwordSelector);
      if (passwordEl) {
        filledPassword = setInputValue(passwordEl, password);
      } else {
        const el = document.querySelector('input[type="password"]');
        if (el && el.offsetParent !== null) {
          filledPassword = setInputValue(el, password);
        }
      }
    }

    // Click submit button
    if (submitSelector || filledUsername || filledPassword) {
      await new Promise(r => setTimeout(r, 200));

      const submitEl = findElement(submitSelector);
      if (submitEl) {
        submitEl.click();
      } else {
        const fallbackSubmit = [
          'button[type="submit"]',
          'input[type="submit"]',
          'button[name="login"]',
          'button[name="submit"]'
        ];
        for (const sel of fallbackSubmit) {
          const el = document.querySelector(sel);
          if (el && el.offsetParent !== null) {
            el.click();
            break;
          }
        }
      }
    }

    return { success: true, filledUsername, filledPassword };
  }

  // In a frame (the page outline reads frames when asked to), the signals of
  // the page stay with the top document: the background keeps one port and
  // one ready state for a tab, and takes a DOM-change notice as the tab's.
  let inFrame = false;
  try { inFrame = window !== window.top; } catch (_) { inFrame = true; }

  // ============================================================================
  // DOM MUTATION OBSERVER
  // ============================================================================

  // Intelligent DOM change filtering
  let lastNotificationTime = 0;
  let accumulatedChanges = 0;
  let significantChangeTimeout = null;

  // Helper to check if mutation is significant
  function isSignificantMutation(mutation) {
    // Ignore pure style changes
    if (mutation.type === 'attributes' && mutation.attributeName === 'style') {
      return false;
    }

    // Ignore changes to invisible elements
    if (mutation.target.nodeType === Node.ELEMENT_NODE) {
      const styles = window.getComputedStyle(mutation.target);
      if (styles.display === 'none' || styles.visibility === 'hidden') {
        return false;
      }
    }

    // Ignore changes in script/style tags
    if (mutation.target.tagName === 'SCRIPT' || mutation.target.tagName === 'STYLE') {
      return false;
    }

    // Ignore attribute changes on non-interactive elements
    if (mutation.type === 'attributes' &&
        !['INPUT', 'BUTTON', 'A', 'SELECT', 'TEXTAREA'].includes(mutation.target.tagName)) {
      const importantAttrs = ['id', 'class', 'data-testid', 'aria-label', 'href', 'src'];
      if (!importantAttrs.includes(mutation.attributeName)) {
        return false;
      }
    }

    return true;
  }

  // Set up mutation observer for dynamic content
  const observer = new MutationObserver((mutations) => {
    // Filter out insignificant mutations
    const significantMutations = mutations.filter(isSignificantMutation);

    if (significantMutations.length === 0) return;

    accumulatedChanges += significantMutations.length;

    // Clear existing timeout
    if (significantChangeTimeout) {
      clearTimeout(significantChangeTimeout);
    }

    // Batch DOM change notifications
    significantChangeTimeout = setTimeout(() => {
      const now = Date.now();
      const timeSinceLastNotification = now - lastNotificationTime;

      // Only notify if we have significant changes and enough time has passed
      if (accumulatedChanges > 5 && timeSinceLastNotification > 1000) {
        logger.logDOMOperation(FSB.sessionId, 'significant_changes', { changeCount: accumulatedChanges });

        chrome.runtime.sendMessage({
          action: 'domChanged',
          changeCount: accumulatedChanges,
          significantChanges: true
        });

        lastNotificationTime = now;
        accumulatedChanges = 0;
      }
    }, 500); // Wait 500ms to batch changes
  });

  // Start observing - with null check for fast-loading pages
  if (document.body) {
    if (!inFrame) observer.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true
    });
    logger.logInit('mutation_observer', 'started', { target: 'document.body' });
    // Initialize element cache observer
    FSB.elementCache.initialize();
  } else {
    // Body not ready yet, wait for it
    logger.logInit('mutation_observer', 'waiting', { reason: 'document.body not ready' });
    const startObserver = () => {
      if (document.body) {
        if (!inFrame) observer.observe(document.body, {
          childList: true,
          subtree: true,
          attributes: true
        });
        logger.logInit('mutation_observer', 'started_after_dom', {});
        FSB.elementCache.initialize();
      }
    };

    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', startObserver);
    } else {
      setTimeout(startObserver, 100);
    }
  }

  logger.logInit('content_script', 'loaded', { version: chrome?.runtime?.getManifest?.().version || 'unknown', url: window.location.href });

  // ============================================================================
  // SPA NAVIGATION DETECTION
  // ============================================================================

  // Google-specific SPA navigation detection
  if (!inFrame && window.location.hostname.includes('google.com')) {
    const originalPushState = history.pushState;
    history.pushState = function(...args) {
      originalPushState.apply(this, args);
      chrome.runtime.sendMessage({
        action: 'spaNavigation',
        url: args[2],
        method: 'pushState'
      }).catch((err) => {
        try {
          if (typeof automationLogger !== 'undefined' && automationLogger && typeof automationLogger.debug === 'function') {
            automationLogger.debug('[FSB DOM] SPA navigation sendMessage failed', {
              method: 'pushState',
              err: (typeof redactForLog === 'function') ? redactForLog(err) : { kind: 'error', message: err && err.message ? err.message : '' }
            });
          }
          if (typeof logDebugToRing === 'function') {
            logDebugToRing('DOM', 'spa-navigation', 'SPA navigation sendMessage failed', { method: 'pushState' });
          }
        } catch (loggerErr) { /* logger missing in some realms */ }
      });
    };

    const originalReplaceState = history.replaceState;
    history.replaceState = function(...args) {
      originalReplaceState.apply(this, args);
      chrome.runtime.sendMessage({
        action: 'spaNavigation',
        url: args[2],
        method: 'replaceState'
      }).catch((err) => {
        try {
          if (typeof automationLogger !== 'undefined' && automationLogger && typeof automationLogger.debug === 'function') {
            automationLogger.debug('[FSB DOM] SPA navigation sendMessage failed', {
              method: 'replaceState',
              err: (typeof redactForLog === 'function') ? redactForLog(err) : { kind: 'error', message: err && err.message ? err.message : '' }
            });
          }
          if (typeof logDebugToRing === 'function') {
            logDebugToRing('DOM', 'spa-navigation', 'SPA navigation sendMessage failed', { method: 'replaceState' });
          }
        } catch (loggerErr) { /* logger missing in some realms */ }
      });
    };

    window.addEventListener('popstate', () => {
      chrome.runtime.sendMessage({
        action: 'spaNavigation',
        url: window.location.href,
        method: 'popstate'
      }).catch((err) => {
        try {
          if (typeof automationLogger !== 'undefined' && automationLogger && typeof automationLogger.debug === 'function') {
            automationLogger.debug('[FSB DOM] SPA navigation sendMessage failed', {
              method: 'popstate',
              err: (typeof redactForLog === 'function') ? redactForLog(err) : { kind: 'error', message: err && err.message ? err.message : '' }
            });
          }
          if (typeof logDebugToRing === 'function') {
            logDebugToRing('DOM', 'spa-navigation', 'SPA navigation sendMessage failed', { method: 'popstate' });
          }
        } catch (loggerErr) { /* logger missing in some realms */ }
      });
    });

    logger.logInit('spa_detection', 'enabled', { hostname: 'google.com' });
  }

  // ============================================================================
  // BACKGROUND PORT CONNECTION
  // ============================================================================

  let backgroundPort = null;
  let reconnectAttempts = 0;
  const MAX_RECONNECT_ATTEMPTS = 5;

  function establishBackgroundConnection() {
    if (inFrame) return;
    logger.debug('[FSB Content] establishBackgroundConnection called');

    // Check if extension context is still valid
    try {
      if (!chrome.runtime?.id) {
        logger.warn('[FSB Content] Extension context invalid, cannot establish connection');
        return;
      }
      logger.debug('[FSB Content] Extension context valid', { id: chrome.runtime.id });
    } catch (e) {
      logger.warn('[FSB Content] Extension context check failed', { error: e.message });
      return;
    }

    try {
      logger.debug('[FSB Content] Attempting chrome.runtime.connect...');
      backgroundPort = chrome.runtime.connect({ name: 'content-script' });
      logger.debug('[FSB Content] Port created', { success: !!backgroundPort });

      backgroundPort.onDisconnect.addListener(() => {
        backgroundPort = null;
        const lastError = chrome.runtime.lastError;
        logger.warn('Background port disconnected', {
          error: lastError?.message,
          reconnectAttempts
        });

        // Clean up lingering overlays
        try {
          FSB.viewportGlow.destroy();
          FSB.progressOverlay.destroy();
          FSB.actionGlowOverlay.destroy();
          if (FSB._overlayWatchdogTimer) {
            clearTimeout(FSB._overlayWatchdogTimer);
            FSB._overlayWatchdogTimer = null;
          }
          if (FSB.overlayState && FSB.overlayState.lifecycle !== 'cleared') {
            FSB.overlayState = Object.assign({}, FSB.overlayState, {
              reconnecting: true
            });
          }
          FSB.lastActionStatusText = null;
        } catch (cleanupErr) {
          // Non-blocking
        }

        // Reconnect with exponential backoff
        if (reconnectAttempts < MAX_RECONNECT_ATTEMPTS) {
          const delay = Math.min(1000 * Math.pow(2, reconnectAttempts), 10000);
          setTimeout(() => {
            reconnectAttempts++;
            establishBackgroundConnection();
          }, delay);
        }
      });

      backgroundPort.onMessage.addListener((msg) => {
        if (msg.type === 'heartbeat') {
          backgroundPort.postMessage({
            type: 'heartbeat-ack',
            timestamp: Date.now()
          });
        }
      });

      // Reset reconnect counter on successful connection
      reconnectAttempts = 0;

      // Send ready signal via port
      backgroundPort.postMessage({
        type: 'ready',
        url: window.location.href,
        readyState: document.readyState,
        timestamp: Date.now()
      });

      logger.logComm(FSB.sessionId, 'send', 'port_ready', true, {});
    } catch (e) {
      logger.error('Failed to establish background connection', { error: e.message });
    }
  }

  // ============================================================================
  // BF CACHE RECOVERY (pageshow / pagehide)
  // ============================================================================

  // When Chrome moves a page into BF cache (Chrome 123+), it proactively closes
  // all extension message ports. The JS context survives -- FSB namespace,
  // MutationObserver, DOM state are all intact (per D-03). Only the port dies.
  // On restore, pageshow fires with event.persisted=true. We reset the port
  // and reconnect immediately, bypassing the onDisconnect exponential backoff.

  // When this page last began to leave for another one. An action that finds
  // it set while it ran answers from a page that is on its way out
  // (content/actions.js detectChanges, content/messaging.js _fsbUnloading).
  // It can stay set on a page that stays: a link that turned out to be a
  // download, a "Leave site?" answered with stay. So it is compared with the
  // time an action began, never read as "leaving now". Main frame only: a
  // frame that goes is not the tab's navigation.
  if (!inFrame) {
    window.addEventListener('beforeunload', (event) => {
      FSB._unloadStartedAt = Date.now();
      FSB._unloadEvent = event || null;
    });
    // Whether the page asked the browser to ask "Leave site?" as it last began
    // to leave. Read from the event afterwards, when every listener of the
    // page has had it. What was answered cannot be seen from here.
    FSB.askedToLeave = () => {
      const event = FSB._unloadEvent;
      return !!event && (event.defaultPrevented === true || !!event.returnValue);
    };
  }

  window.addEventListener('pageshow', (event) => {
    if (event.persisted) {
      FSB._unloadStartedAt = 0;
      FSB._unloadEvent = null;
      logger.info('[FSB Content] BF cache restore detected via pageshow', {
        url: window.location.href,
        hadPort: !!backgroundPort,
        fsbHealthy: !!(window.FSB && window.FSB._modules)
      });

      // Port is dead from BF cache entry -- null it and reset backoff counter
      backgroundPort = null;
      reconnectAttempts = 0;

      // Re-establish port immediately (not via onDisconnect backoff)
      establishBackgroundConnection();
    }
  });

  window.addEventListener('pagehide', (event) => {
    if (event.persisted) {
      logger.debug('[FSB Content] Page entering BF cache (pagehide persisted)', {
        url: window.location.href
      });
      // Port will be closed by Chrome -- nothing to do here except log.
      // The pageshow handler above will reconnect when restored.
    }
  });

  // ============================================================================
  // READY SIGNAL
  // ============================================================================

  // Signal to background script that content script is fully initialized and ready
  logger.debug('[FSB Content] About to start sendReadySignal IIFE');
  (async function sendReadySignal() {
    if (inFrame) return;
    logger.debug('[FSB Content] sendReadySignal started');

    // Strategy 1: Port-based connection
    try {
      establishBackgroundConnection();
    } catch (portError) {
      console.error('[FSB Content] Port connection failed:', portError.message);
    }

    // Strategy 2: Message-based fallback with retries
    logger.debug('[FSB Content] Starting message-based ready signal attempts');
    for (let attempt = 1; attempt <= 5; attempt++) {
      try {
        logger.debug('[FSB Content] Sending contentScriptReady', { attempt });
        await chrome.runtime.sendMessage({
          action: 'contentScriptReady',
          timestamp: Date.now(),
          url: window.location.href,
          readyState: document.readyState,
          attempt
        });
        logger.debug('[FSB Content] contentScriptReady sent successfully', { attempt });
        logger.logComm(FSB.sessionId, 'send', 'contentScriptReady', true, { attempt });

        // Confirmation ping
        await new Promise(resolve => setTimeout(resolve, 50));
        await chrome.runtime.sendMessage({
          action: 'contentScriptConfirmation',
          timestamp: Date.now(),
          url: window.location.href
        });
        logger.logComm(FSB.sessionId, 'send', 'contentScriptConfirmation', true, {});
        break;
      } catch (e) {
        if (attempt < 5) {
          await new Promise(r => setTimeout(r, 100 * Math.pow(2, attempt - 1)));
        } else {
          logger.error('All ready signal attempts failed', { error: e.message });
        }
      }
    }
  })();

  // ============================================================================
  // EXPORT TO NAMESPACE
  // ============================================================================

  FSB.executeDirectLogin = executeDirectLogin;
  FSB.establishBackgroundConnection = establishBackgroundConnection;

  window.FSB._modules['lifecycle'] = { loaded: true, timestamp: Date.now() };
})();
