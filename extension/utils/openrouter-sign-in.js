/**
 * Sign in with OpenRouter, for the control panel's OpenRouter group.
 *
 * OAuth with PKCE through chrome.identity.launchWebAuthFlow: OpenRouter shows
 * its own sign-in and consent page in a window Chrome opens, then sends a
 * one-time code to the extension's chromiumapp.org redirect. The code and the
 * verifier are exchanged for an API key the user owns and can delete in their
 * OpenRouter account. options.js saves that key like a pasted one
 * (openrouterApiKey). https://openrouter.ai/docs/use-cases/oauth-pkce
 *
 * `identity` is an optional permission: options.js asks for it on the click
 * (it carries no warning, so Chrome grants it without a prompt), and the
 * required permissions stay as they were.
 *
 * Safari has no chrome.identity. There the page opens in a tab, and the way back
 * is an address on this Mac that nothing answers (tabFlow, decision 0070).
 *
 * Nothing here writes storage or logs the key. One global: FsbOpenRouterSignIn.
 */
(function initOpenRouterSignIn(root) {
  'use strict';

  const AUTH_URL = 'https://openrouter.ai/auth';
  const KEYS_URL = 'https://openrouter.ai/api/v1/auth/keys';
  const REDIRECT_PATH = 'openrouter';
  const KEY_LABEL = 'FSB';

  // Why a sign-in did not finish. options.js picks the line it shows from this.
  const REASONS = Object.freeze({ cancelled: 'cancelled', refused: 'refused', unreachable: 'unreachable', failed: 'failed' });

  function fail(reason, detail) {
    const error = new Error(detail || reason);
    error.reason = reason;
    return error;
  }

  function base64url(bytes) {
    let text = '';
    for (let i = 0; i < bytes.length; i += 1) text += String.fromCharCode(bytes[i]);
    return root.btoa(text).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }

  function randomText(cryptoApi, size) {
    const bytes = new Uint8Array(size);
    cryptoApi.getRandomValues(bytes);
    return base64url(bytes);
  }

  /** A fresh verifier, its S256 challenge and a state value. */
  async function createPkce(cryptoApi) {
    const verifier = randomText(cryptoApi, 32);
    const digest = await cryptoApi.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
    return { verifier, challenge: base64url(new Uint8Array(digest)), state: randomText(cryptoApi, 16) };
  }

  function authUrl({ redirectUri, challenge, state }) {
    const url = new URL(AUTH_URL);
    url.searchParams.set('callback_url', redirectUri);
    url.searchParams.set('code_challenge', challenge);
    url.searchParams.set('code_challenge_method', 'S256');
    url.searchParams.set('state', state);
    url.searchParams.set('key_label', KEY_LABEL);
    return url.toString();
  }

  /**
   * The code from the redirect. It must come back to the redirect this sign-in
   * asked for, carrying the state it sent: anything else is refused.
   */
  function readCallback(responseUrl, { redirectUri, state }) {
    let url;
    try { url = new URL(responseUrl); } catch (_error) { throw fail(REASONS.failed, 'no redirect came back'); }
    const expected = new URL(redirectUri);
    if (url.origin !== expected.origin || url.pathname !== expected.pathname) throw fail(REASONS.failed, 'the redirect is not the one asked for');
    const code = url.searchParams.get('code');
    if (!code) throw fail(url.searchParams.has('error') ? REASONS.cancelled : REASONS.failed, 'the redirect carries no code');
    if (url.searchParams.get('state') !== state) throw fail(REASONS.failed, 'the state does not match');
    return code;
  }

  /** Trades the code for a key. */
  async function exchange({ code, verifier, fetchFn }) {
    let response;
    try {
      response = await fetchFn(KEYS_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code, code_verifier: verifier, code_challenge_method: 'S256' })
      });
    } catch (error) {
      throw fail(REASONS.unreachable, String((error && error.message) || error));
    }
    // 400: the method does not match; 403: a wrong or expired code or verifier.
    if (!response || !response.ok) throw fail(response && (response.status === 400 || response.status === 403) ? REASONS.refused : REASONS.failed, 'HTTP ' + (response ? response.status : 'none'));
    let body = null;
    try { body = await response.json(); } catch (_error) { body = null; }
    const key = body && typeof body.key === 'string' ? body.key.trim() : '';
    if (!key) throw fail(REASONS.failed, 'the reply carries no key');
    return key;
  }

  /**
   * The whole flow, from the user's click. Resolves with the key; rejects with
   * an error whose `reason` is one of REASONS.
   */
  async function signIn({ identity, cryptoApi, fetchFn }) {
    const redirectUri = identity.getRedirectURL(REDIRECT_PATH);
    const pkce = await createPkce(cryptoApi);
    let responseUrl;
    try {
      responseUrl = await identity.launchWebAuthFlow({ url: authUrl({ redirectUri, challenge: pkce.challenge, state: pkce.state }), interactive: true });
    } catch (error) {
      // Chrome rejects when the window is closed, and when the page cannot load.
      const message = String((error && error.message) || error);
      throw fail(/could not be loaded/i.test(message) ? REASONS.unreachable : REASONS.cancelled, message);
    }
    const code = readCallback(responseUrl, { redirectUri, state: pkce.state });
    return exchange({ code, verifier: pkce.verifier, fetchFn });
  }

  /**
   * A short one-way fingerprint of a key. The panel keeps it, not the key, to
   * tell the key OpenRouter issued from one typed into the field later.
   */
  async function fingerprint(key, cryptoApi) {
    if (typeof key !== 'string' || !key) return '';
    const digest = await cryptoApi.subtle.digest('SHA-256', new TextEncoder().encode('fsb-openrouter-sign-in:' + key));
    return Array.from(new Uint8Array(digest).slice(0, 8), (b) => b.toString(16).padStart(2, '0')).join('');
  }

  const LOCAL_ORIGINS = Object.freeze({ origins: ['http://localhost/*'] });

  // A port nobody has a service on: one of the 16384 that are never assigned.
  function freshPort(cryptoApi) {
    const pick = new Uint16Array(1);
    cryptoApi.getRandomValues(pick);
    return 49152 + (pick[0] % 16384);
  }

  /**
   * chrome.identity's two calls for a browser without it (Safari). OpenRouter's
   * page opens in a tab and sends the code to a localhost address on a random
   * port. FSB reads the address as the tab leaves for it, closes the tab, and
   * goes back to the page that asked. Nothing listens there, so the code reaches
   * no server on the way, and without the verifier, which stays in this page, it
   * is of no use to anybody. FSB sees the address only where it has access to
   * localhost: LOCAL_ORIGINS, asked for on the click (options.js).
   */
  function tabFlow(chromeApi, { cryptoApi = root.crypto, everyMs = 1000 } = {}) {
    const base = 'http://localhost:' + freshPort(cryptoApi) + '/';
    return {
      getRedirectURL: (path) => base + (path || ''),
      async launchWebAuthFlow({ url }) {
        const back = new URL(new URL(url).searchParams.get('callback_url'));
        const home = await chromeApi.tabs.getCurrent().catch(() => null);
        const beside = home ? { windowId: home.windowId, index: home.index + 1 } : {};
        return new Promise((resolve, reject) => {
          let tabId = null;
          let timer = null;
          const finish = (settle, value) => {
            clearInterval(timer);
            chromeApi.webNavigation.onBeforeNavigate.removeListener(onNavigate);
            chromeApi.tabs.onUpdated.removeListener(onUpdated);
            chromeApi.tabs.onRemoved.removeListener(onRemoved);
            settle(value);
          };
          // Safari may try a plain address over https first, so the host, the
          // port and the path decide.
          const see = (id, address) => {
            if (id !== tabId || !address) return;
            let at;
            try { at = new URL(address); } catch (_error) { return; }
            if (at.hostname !== back.hostname || at.port !== back.port || at.pathname !== back.pathname) return;
            finish(resolve, back.href + at.search);
            // The user's page first: closing the tab in front would let the browser pick one.
            Promise.resolve(home && chromeApi.tabs.update(home.id, { active: true })).catch(() => {})
              .then(() => chromeApi.tabs.remove(tabId)).catch(() => { /* closed already */ });
          };
          const onNavigate = (details) => { if (details.frameId === 0) see(details.tabId, details.url); };
          const onUpdated = (id, change) => see(id, change.url);
          const onRemoved = (id) => { if (id === tabId) finish(reject, new Error('the tab was closed')); };
          chromeApi.webNavigation.onBeforeNavigate.addListener(onNavigate);
          chromeApi.tabs.onUpdated.addListener(onUpdated);
          chromeApi.tabs.onRemoved.addListener(onRemoved);
          chromeApi.tabs.create(Object.assign({ url, active: true }, beside)).then((tab) => {
            tabId = tab.id;
            // Neither event is promised for a page that cannot load, so the tab
            // itself is asked too.
            timer = setInterval(() => {
              chromeApi.tabs.get(tabId).then((now) => see(tabId, now.pendingUrl || now.url), () => onRemoved(tabId));
            }, everyMs);
          }, (error) => finish(reject, error));
        });
      }
    };
  }

  /** Whether chrome.identity can run the flow now. */
  function identityReady(scope) {
    const identity = scope && scope.chrome && scope.chrome.identity;
    return !!(identity && typeof identity.launchWebAuthFlow === 'function' && typeof identity.getRedirectURL === 'function');
  }

  /** Whether the flow runs in a tab: Safari, which has no chrome.identity. */
  function inTab(scope) {
    const g = scope || root;
    return !identityReady(g) && !!g.FsbPlatform && g.FsbPlatform.id === 'safari'
      && !!(g.chrome && g.chrome.tabs && g.chrome.webNavigation && g.chrome.permissions);
  }

  /**
   * Whether this browser can sign in: the built-in autopilot on, Web Crypto,
   * and chrome.identity now, as the optional permission the manifest lists, or
   * a tab in its place.
   */
  function available(scope) {
    const g = scope || root;
    const caps = g.FsbPlatform && g.FsbPlatform.caps;
    if (caps && caps.builtInAI === false) return false;
    if (!(g.crypto && g.crypto.subtle && typeof g.crypto.subtle.digest === 'function')) return false;
    if (identityReady(g) || inTab(g)) return true;
    const chromeApi = g.chrome;
    let optional = [];
    try { optional = (chromeApi.runtime.getManifest().optional_permissions) || []; } catch (_error) { optional = []; }
    return !!(chromeApi && chromeApi.permissions && typeof chromeApi.permissions.request === 'function' && optional.indexOf('identity') >= 0);
  }

  const api = Object.freeze({ AUTH_URL, KEYS_URL, KEY_LABEL, REDIRECT_PATH, REASONS, createPkce, authUrl, readCallback, exchange, LOCAL_ORIGINS, signIn, tabFlow, inTab, fingerprint, identityReady, available });
  root.FsbOpenRouterSignIn = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : self);
