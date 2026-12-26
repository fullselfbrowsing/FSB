/**
 * Two ends of a port inside one worker, for a host that Chrome keeps behind a
 * chrome.runtime port.
 *
 * Chrome runs the autopilot's model calls and the microphone in its offscreen
 * document, and the worker talks to them over runtime ports. Safari has no
 * such page, so its build loads those hosts into the worker itself and joins
 * each to its caller with a pair made here (ai/agent-loop-pi.js).
 *
 * The ends behave as a runtime port's do, so neither side can tell: a message
 * arrives as a JSON copy, a turn later and in order, those posted just before
 * a disconnect included. An end that disconnected hears nothing more and
 * cannot post, and the other end hears onDisconnect once.
 *
 * scripts/build-safari.mjs inlines this file into Safari's worker; Chrome's
 * never loads it. One global: FsbPortPair.
 */
(function (root) {
  'use strict';

  function listeners() {
    const heard = new Set();
    return {
      addListener(fn) { if (typeof fn === 'function') heard.add(fn); },
      removeListener(fn) { heard.delete(fn); },
      hasListener(fn) { return heard.has(fn); },
      // One listener that throws does not keep the message from the others.
      fire(...args) {
        for (const fn of Array.from(heard)) {
          try { fn(...args); } catch (error) { try { console.error('[FSB] A port listener failed:', error); } catch (_error) { /* no console */ } }
        }
      }
    };
  }

  // As a runtime port carries it: what JSON cannot hold does not arrive.
  function copy(message) {
    return message === undefined ? undefined : JSON.parse(JSON.stringify(message));
  }

  /**
   * @param {string} name the port's name, as both ends read it
   * @returns {Array<Object>} the two ends
   */
  function create(name) {
    const make = () => ({ name: String(name || ''), onMessage: listeners(), onDisconnect: listeners(), closed: false });
    const ends = [make(), make()];
    const link = (from, to) => {
      from.postMessage = (message) => {
        if (from.closed) throw new Error('Attempting to use a disconnected port object');
        const sent = copy(message);
        Promise.resolve().then(() => { if (!to.closed) to.onMessage.fire(sent, to); });
      };
      from.disconnect = () => {
        if (from.closed) return;
        from.closed = true;
        Promise.resolve().then(() => { if (!to.closed) { to.closed = true; to.onDisconnect.fire(to); } });
      };
    };
    link(ends[0], ends[1]);
    link(ends[1], ends[0]);
    return ends;
  }

  const api = Object.freeze({ create });
  root.FsbPortPair = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : self);
