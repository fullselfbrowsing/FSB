/**
 * FSB v0.10.0-attempt-2 Phase 6 Plan 06-03 -- Lattice provider bridge shim.
 *
 * SW-side counterpart to the offscreen `lattice-provider-execute` handler
 * (extension/offscreen/lattice-host.js), which runs the control panel's Test
 * connection. This module wraps chrome.runtime.sendMessage to that handler and
 * unwraps the response envelope. The autopilot's model calls do not come through
 * here: they go over a port to offscreen/pi-host.js.
 *
 * Locked decisions (CONTEXT.md):
 *   Q1: handler uses return true + sendResponse (request-response); bridge
 *       awaits chrome.runtime.sendMessage directly.
 *   Q2: per-call crypto.randomUUID requestId; AbortSignal -> companion
 *       {type:'lattice-provider-abort', requestId} message.
 *   Q3: handler instantiates adapter per call (no caching).
 *
 * Envelope shape:
 *   success: {ok: true, response: ProviderRunResponse}
 *   error: {ok: false, error: {kind, message, status?, providerError?}}
 *     kind in: 'aborted' | 'adapter_error' | 'host_unreachable' |
 *              'invalid_provider'
 *
 * SECURITY: NEVER log config.apiKey. The error message + providerError
 * fields may contain xAI's masked echo (e.g. 'xa***cy') but the full key
 * is never surfaced in logs.
 */

'use strict';

(function (globalScope) {
  const BRIDGE_TAG = '[FSB lattice-provider-bridge]';

  function finitePositiveMs(value) {
    return (typeof value === 'number' && Number.isFinite(value) && value > 0) ? value : 0;
  }

  function makeAbortError(timedOut, timeoutMs) {
    const err = new Error(timedOut ? ('API request timed out after ' + timeoutMs + 'ms') : 'aborted by caller');
    err.code = timedOut ? 'timeout' : 'aborted';
    return err;
  }

  function waitForRuntimeMessage(message, signal, timedOutRef, timeoutMs) {
    return new Promise((resolve, reject) => {
      let settled = false;
      let onAbortReject = null;

      function finish(fn, value) {
        if (settled) return;
        settled = true;
        if (signal && onAbortReject) {
          try { signal.removeEventListener('abort', onAbortReject); } catch (_e) { /* swallow */ }
        }
        fn(value);
      }

      if (signal) {
        if (signal.aborted) {
          reject(makeAbortError(timedOutRef && timedOutRef.value === true, timeoutMs));
          return;
        }
        onAbortReject = function () {
          finish(reject, makeAbortError(timedOutRef && timedOutRef.value === true, timeoutMs));
        };
        signal.addEventListener('abort', onAbortReject, { once: true });
      }

      try {
        chrome.runtime.sendMessage(message).then(
          (envelope) => finish(resolve, envelope),
          (err) => finish(reject, err)
        );
      } catch (err) {
        finish(reject, err);
      }
    });
  }

  /**
   * executeViaBridge -- send a provider-execute envelope to the offscreen
   * Lattice host and await the response.
   *
   * SECURITY: Callers MUST NOT log config.apiKey in their catch blocks
   * (Plan 06-03 T-06-03-01 mitigation). The bridge itself never logs the
   * key; the propagated err.providerError may contain provider-side masked
   * echoes (e.g. xAI's 'xa***cy') but never the full key.
   *
   * @param {string} providerKey - xai|openai|anthropic|gemini|openrouter|lmstudio|custom
   * @param {Object} config - { apiKey, model, baseUrl?, headers? }
   * @param {Object} opts - { signal?: AbortSignal, timeoutMs?: number, ensureOffscreen?: Function }
   * @returns {Promise<Object>} Lattice's ProviderRunResponse
   * @throws Error with .code in {'aborted','timeout','adapter_error','host_unreachable','invalid_provider'}
   */
  async function executeViaBridge(providerKey, config, opts) {
    // MCP-only builds have no built-in AI. The offscreen host stays up for
    // session replay, so provider calls are refused here instead.
    const platform = globalScope.FsbPlatform;
    if (platform && platform.caps && platform.caps.builtInAI === false) {
      throw platform.unavailable('built-in AI');
    }
    opts = opts || {};
    const callerSignal = opts.signal;
    const timeoutMs = finitePositiveMs(opts.timeoutMs);
    const timeoutState = { value: false };
    const ensureOffscreen = (typeof opts.ensureOffscreen === 'function')
      ? opts.ensureOffscreen
      : globalScope.ensureLatticeOffscreen;

    let timeoutId = null;
    let localController = null;
    let callerAbort = null;
    let signal = callerSignal;

    if (callerSignal && callerSignal.aborted) {
      const err = new Error('aborted by caller (pre-aborted signal)');
      err.code = 'aborted';
      throw err;
    }

    if (timeoutMs && typeof AbortController !== 'undefined') {
      localController = new AbortController();
      signal = localController.signal;
      if (callerSignal) {
        callerAbort = function () {
          try { localController.abort(); } catch (_e) { /* swallow */ }
        };
        callerSignal.addEventListener('abort', callerAbort, { once: true });
      }
      timeoutId = setTimeout(function () {
        timeoutState.value = true;
        try { localController.abort(); } catch (_e) { /* swallow */ }
      }, timeoutMs);
    }

    async function ensureHostIfAvailable() {
      if (typeof ensureOffscreen !== 'function') return false;
      await ensureOffscreen();
      return true;
    }

    function hostUnreachableError(value) {
      const err = new Error('Offscreen Lattice host unreachable: ' + (value && value.message ? value.message : value));
      err.code = 'host_unreachable';
      return err;
    }

    async function sendExecuteEnvelope() {
      try {
        return await waitForRuntimeMessage({
          type: 'lattice-provider-execute',
          requestId: requestId,
          provider: providerKey,
          config: config
        }, signal, timeoutState, timeoutMs);
      } catch (sendErr) {
        if (sendErr && (sendErr.code === 'aborted' || sendErr.code === 'timeout')) {
          throw sendErr;
        }
        throw hostUnreachableError(sendErr);
      }
    }

    const requestId = (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function')
      ? crypto.randomUUID()
      : ('req-' + Date.now() + '-' + Math.random().toString(36).slice(2));

    let onAbort = null;
    if (signal) {
      onAbort = function () {
        try {
          chrome.runtime.sendMessage({ type: 'lattice-provider-abort', requestId: requestId });
        } catch (_e) {
          /* offscreen may have evicted; swallow */
        }
      };
      signal.addEventListener('abort', onAbort, { once: true });
    }

    try {
      let envelope;
      await ensureHostIfAvailable();
      try {
        envelope = await sendExecuteEnvelope();
      } catch (sendErr) {
        if (!sendErr || sendErr.code !== 'host_unreachable' || typeof ensureOffscreen !== 'function') {
          throw sendErr;
        }
        await ensureHostIfAvailable();
        envelope = await sendExecuteEnvelope();
      }

      if (!envelope || typeof envelope !== 'object') {
        if (typeof ensureOffscreen === 'function') {
          await ensureHostIfAvailable();
          envelope = await sendExecuteEnvelope();
        }
        if (!envelope || typeof envelope !== 'object') {
          const err = new Error('Offscreen Lattice host returned no envelope');
          err.code = 'host_unreachable';
          throw err;
        }
      }

      if (envelope.ok === true) {
        // Phase 6 WR-02 -- an ok:true envelope without a response is an error, not
        // an undefined result that would read as "Connected" in Test connection.
        const r = envelope.response;
        if (r === undefined || r === null) {
          const err = new Error('Offscreen Lattice host returned empty response in success envelope');
          err.code = 'adapter_error';
          throw err;
        }
        return r;
      }

      // ok: false -- typed error envelope
      //
      // Phase 6 WR-04 -- error.status goes from the envelope onto the thrown Error.
      const errObj = envelope.error || {};
      const timedOutAbort = errObj.kind === 'aborted' && timeoutState.value === true;
      const err = new Error(timedOutAbort ? ('API request timed out after ' + timeoutMs + 'ms') : (errObj.message || 'bridge call failed'));
      err.code = timedOutAbort ? 'timeout' : (errObj.kind || 'adapter_error');
      err.status = errObj.status;
      err.providerError = errObj.providerError;
      throw err;
    } finally {
      if (timeoutId !== null) {
        try { clearTimeout(timeoutId); } catch (_e) { /* swallow */ }
      }
      if (callerAbort && callerSignal) {
        try { callerSignal.removeEventListener('abort', callerAbort); } catch (_e) { /* swallow */ }
      }
      if (onAbort && signal) {
        try { signal.removeEventListener('abort', onAbort); } catch (_e) { /* swallow */ }
      }
    }
  }

  // Dual export: classic-SW global + Node CJS (Phase 5 Plan 05-05 idiom)
  globalScope.executeViaBridge = executeViaBridge;
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = { executeViaBridge: executeViaBridge };
  }

  // Boot log so an MV3 reload visibly confirms the bridge global is registered.
  // Logged exactly once at module evaluation time.
  try {
    console.log(BRIDGE_TAG, 'boot: Phase 7 bridge shim registered (unconditional; legacy fallback removed)');
  } catch (_e) { /* swallow if console unavailable in test env */ }
})(typeof globalThis !== 'undefined' ? globalThis : (typeof self !== 'undefined' ? self : this));
