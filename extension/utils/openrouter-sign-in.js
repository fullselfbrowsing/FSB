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

  /** Whether chrome.identity can run the flow now. */
  function identityReady(scope) {
    const identity = scope && scope.chrome && scope.chrome.identity;
    return !!(identity && typeof identity.launchWebAuthFlow === 'function' && typeof identity.getRedirectURL === 'function');
  }

  /**
   * Whether this browser can sign in: the built-in autopilot on, Web Crypto,
   * and chrome.identity now or as the optional permission the manifest lists.
   */
  function available(scope) {
    const g = scope || root;
    const caps = g.FsbPlatform && g.FsbPlatform.caps;
    if (caps && caps.builtInAI === false) return false;
    if (!(g.crypto && g.crypto.subtle && typeof g.crypto.subtle.digest === 'function')) return false;
    if (identityReady(g)) return true;
    const chromeApi = g.chrome;
    let optional = [];
    try { optional = (chromeApi.runtime.getManifest().optional_permissions) || []; } catch (_error) { optional = []; }
    return !!(chromeApi && chromeApi.permissions && typeof chromeApi.permissions.request === 'function' && optional.indexOf('identity') >= 0);
  }

  const api = Object.freeze({ AUTH_URL, KEYS_URL, KEY_LABEL, REDIRECT_PATH, REASONS, createPkce, authUrl, readCallback, exchange, signIn, fingerprint, identityReady, available });
  root.FsbOpenRouterSignIn = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : self);
