(function (scope) {
  'use strict';

  /**
   * Shared helpers for reviewed bound reads.
   *
   * The bound-read dispatcher injects this file into the isolated world of the
   * selected page before it runs a handler's page function, so session values can
   * stay in the page. The extension worker loads the same file only for matchRequest,
   * which keeps one definition of the reviewed request list.
   *
   * A page function calls FsbPageKit.open(request) and uses the returned helpers.
   * Every request must match an entry of the handler's boundRead.requests list.
   */

  var DEFAULT_MAX_BYTES = 4 * 1024 * 1024;
  var DEFAULT_TIMEOUT_MS = 15000;
  // Leaves a token enough life for the requests of one read.
  var TOKEN_MARGIN_SECONDS = 60;

  function isObject(value) {
    return !!value && typeof value === 'object' && !Array.isArray(value);
  }

  function failure(reason, code, extra) {
    code = code || 'RECIPE_DOM_FALLBACK_PENDING';
    var out = { success: false, code: code, errorCode: code, error: code, reason: reason };
    if (code === 'RECIPE_DOM_FALLBACK_PENDING') { out.fellBackToDom = true; }
    return Object.assign(out, extra || {});
  }

  function escapeRegExp(text) {
    return text.replace(/[.*+?^${}()|[\]\\\/]/g, '\\$&');
  }

  // "*" stays inside one path segment. A final "**" covers the rest of the path.
  function pathMatches(pattern, pathname) {
    var rest = pattern.endsWith('/**');
    var source = (rest ? pattern.slice(0, -3) : pattern).split('*').map(escapeRegExp).join('[^/]+');
    return new RegExp('^' + source + (rest ? '/.+' : '') + '$').test(pathname);
  }

  // "tab" is the selected page's origin. "https://*.example.com" covers its subdomains.
  function originMatches(rule, origin, tabOrigin) {
    if (rule === 'tab') { return origin === tabOrigin; }
    if (!rule.startsWith('https://*.')) { return origin === rule; }
    return new RegExp('^https://(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\\.)+' + escapeRegExp(rule.slice(10)) + '$').test(origin);
  }

  function graphqlMatches(names, body) {
    var payload;
    try { payload = JSON.parse(body); } catch (_err) { return false; }
    var operations = Array.isArray(payload) ? payload : [payload];
    return operations.length > 0 && operations.every(function (operation) {
      if (!isObject(operation) || !names.includes(operation.operationName)) { return false; }
      if (operation.query === undefined) { return true; }
      return typeof operation.query === 'string'
        && !/(?:^|[}\s,])(?:mutation|subscription)\b/.test(operation.query.replace(/#[^\n\r]*/g, ' '));
    });
  }

  function matchRequest(rules, request, tabOrigin) {
    var target;
    try { target = new URL(request.url); } catch (_err) { return null; }
    if (target.protocol !== 'https:' || target.username || target.password || target.hash || !Array.isArray(rules)) { return null; }
    var method = String(request.method || 'GET').toUpperCase();
    return rules.find(function (rule) {
      return rule.method === method && originMatches(rule.origin, target.origin, tabOrigin)
        && pathMatches(rule.path, target.pathname)
        && (method !== 'GET' || request.body == null)
        && Object.entries(rule.query || {}).every(function (entry) {
          var values = target.searchParams.getAll(entry[0]);
          return values.length > 0 && values.every(function (value) { return entry[1].includes(value); });
        })
        && (!rule.graphql || graphqlMatches(rule.graphql, request.body));
    }) || null;
  }

  function open(request) {
    var rules = request.requests;
    var maxBytes = request.maxBytes || DEFAULT_MAX_BYTES;

    async function readText(response) {
      if (!response.body) { return { text: '' }; }
      var reader = response.body.getReader();
      var decoder = new TextDecoder();
      var remaining = maxBytes;
      var text = '';
      try {
        while (true) {
          var chunk = await reader.read();
          if (chunk.done) { return { text: text + decoder.decode() }; }
          remaining -= chunk.value.byteLength;
          if (remaining < 0) {
            reader.cancel().catch(function () {});
            return { exceeded: true };
          }
          text += decoder.decode(chunk.value, { stream: true });
        }
      } finally {
        reader.releaseLock();
      }
    }

    // Returns { success: true, status, url, text } or a failure the caller can return as is.
    async function fetchText(url, init) {
      init = init || {};
      if (scope.location.origin !== request.origin) { return failure('page-origin-changed', 'RECIPE_ORIGIN_MISMATCH'); }
      var target;
      try { target = new URL(url, request.origin).href; } catch (_err) { return failure('invalid-request-url', 'RECIPE_SCHEMA_INVALID'); }
      var method = String(init.method || 'GET').toUpperCase();
      var body = init.body === undefined ? null : init.body;
      var rule = matchRequest(rules, { method: method, url: target, body: body }, request.origin);
      if (!rule) { return failure('unreviewed-request', 'RECIPE_SCHEMA_INVALID'); }
      var sameOrigin = new URL(target).origin === request.origin;
      var follow = rule.redirect === 'follow';
      var controller = new AbortController();
      var timer = setTimeout(function () { controller.abort(); }, init.timeoutMs || DEFAULT_TIMEOUT_MS);
      try {
        // 'include' would also send the target of a redirect the cookies that it shares with the page.
        var options = {
          method: method,
          headers: Object.assign({ Accept: 'application/json' }, init.headers),
          credentials: rule.credentials || (sameOrigin ? (follow ? 'same-origin' : 'include') : 'omit'),
          mode: sameOrigin && !follow ? 'same-origin' : 'cors',
          redirect: follow ? 'follow' : 'manual',
          cache: 'no-store',
          signal: controller.signal
        };
        if (body !== null) { options.body = body; }
        var response = await scope.fetch(target, options);
        var moved = response.type === 'opaqueredirect' || (response.status >= 300 && response.status < 400)
          || (!follow && response.redirected);
        if (moved) { return { success: false, redirected: true }; }
        if (response.url !== target && !(follow && matchRequest(rules, { method: 'GET', url: response.url.split('#')[0] }, request.origin))) {
          if (response.body) { response.body.cancel().catch(function () {}); }
          return follow ? { success: false, redirected: true } : failure('response-url-mismatch');
        }
        if (!response.ok) {
          if (response.body) { response.body.cancel().catch(function () {}); }
          if (response.status < 400) { return failure('unexpected-http-status'); }
          var retryAfter = response.headers.get('retry-after');
          return Object.assign({ success: false, status: response.status },
            retryAfter && retryAfter.length <= 128 ? { headers: { 'retry-after': retryAfter } } : {});
        }
        var read = await readText(response);
        if (read.exceeded) { return failure('response-too-large', 'RECIPE_RESPONSE_TOO_LARGE'); }
        return { success: true, status: response.status, url: response.url, text: read.text,
          contentType: response.headers.get('content-type') || '' };
      } catch (_err) {
        return controller.signal.aborted ? failure('request-timeout', 'RECIPE_TIMEOUT')
          : failure('request-failed', 'RECIPE_NETWORK_ERROR');
      } finally {
        clearTimeout(timer);
      }
    }

    // As fetchText, plus the parsed body as data. xssiPrefix removes a known guard such as ")]}'".
    async function fetchJson(url, init) {
      var result = await fetchText(url, init);
      if (!result.success) { return result; }
      var text = result.text;
      var prefix = init && init.xssiPrefix;
      if (prefix && text.startsWith(prefix)) { text = text.slice(prefix.length); }
      try {
        return { success: true, status: result.status, url: result.url, data: JSON.parse(text) };
      } catch (_err) {
        return failure('response-is-not-json');
      }
    }

    return {
      args: request.args || {},
      failure: failure,
      isObject: isObject,
      fetchText: fetchText,
      fetchJson: fetchJson,
      parseJson: parseJson,
      cookie: cookie,
      storage: storage,
      inlineScripts: inlineScripts,
      jwtClaims: jwtClaims,
      microsoftToken: microsoftToken
    };
  }

  function parseJson(text) {
    try { return JSON.parse(text); } catch (_err) { return undefined; }
  }

  // An absent or ambiguous cookie reads as an empty string.
  function cookie(name) {
    var prefix = name + '=';
    var values = scope.document.cookie.split(';').map(function (part) { return part.trimStart(); })
      .filter(function (part) { return part.startsWith(prefix); });
    if (values.length !== 1) { return ''; }
    try { return decodeURIComponent(values[0].slice(prefix.length)); } catch (_err) { return values[0].slice(prefix.length); }
  }

  function storage(area, key) {
    if (area !== 'localStorage' && area !== 'sessionStorage') { return null; }
    try { return scope[area].getItem(key); } catch (_err) { return null; }
  }

  function inlineScripts(marker, limitBytes) {
    var limit = limitBytes || DEFAULT_MAX_BYTES;
    return Array.from(scope.document.querySelectorAll('script'))
      .filter(function (script) { return !script.getAttribute('src'); })
      .map(function (script) { return script.textContent || ''; })
      .filter(function (text) { return text.length <= limit && (!marker || text.includes(marker)); });
  }

  function base64Bytes(text) {
    return Uint8Array.from(atob(String(text).replace(/-/g, '+').replace(/_/g, '/')), function (char) { return char.charCodeAt(0); });
  }

  // Reads the claims for account matching. The service verifies the signature.
  function jwtClaims(token) {
    try {
      var claims = JSON.parse(new TextDecoder().decode(base64Bytes(String(token).split('.')[1])));
      return isObject(claims) ? claims : null;
    } catch (_err) {
      return null;
    }
  }

  // msal-browser lists the accounts of an origin under msal.account.keys and each app's credentials under
  // msal.token.keys.<client>. Since 4.19 a schema number follows "msal.". An account list has no clientId here.
  // An app without stored credentials has no list, so its active-account marker is what shows that it is there.
  function msalIndexes() {
    var found = [];
    ['localStorage', 'sessionStorage'].forEach(function (area) {
      try {
        for (var i = 0; i < scope[area].length; i += 1) {
          var key = scope[area].key(i);
          var match = /^msal\.(?:(?:\d+\.)?(?:account\.keys|token\.keys\.(.+))|(.+)\.active-account-filters)$/.exec(key);
          if (match) { found.push({ area: area, key: key, clientId: match[1] || match[2], isMarker: !!match[2] }); }
        }
      } catch (_err) { /* The page blocks this storage area. */ }
    });
    return found;
  }

  // Since version 4, msal-browser encrypts localStorage entries unless the user chose to stay signed in. The key
  // comes from a session cookie, and each entry derives its own, which is why the library keeps the IV at zero.
  // null: from an earlier browser session, which the library discards. undefined: cannot be opened.
  async function decryptMsalEntry(entry, key, clientId) {
    try {
      var session = JSON.parse(cookie('msal.cache.encryption'));
      if (session.id && session.id !== entry.id) { return null; }
      var subtle = scope.crypto.subtle;
      var base = await subtle.importKey('raw', base64Bytes(session.key), 'HKDF', false, ['deriveKey']);
      var derived = await subtle.deriveKey({ name: 'HKDF', hash: 'SHA-256', salt: base64Bytes(entry.nonce),
        info: new TextEncoder().encode(key.includes(clientId) ? clientId : '') }, base, { name: 'AES-GCM', length: 256 }, false, ['decrypt']);
      var bytes = await subtle.decrypt({ name: 'AES-GCM', iv: new Uint8Array(12) }, derived, base64Bytes(entry.data));
      return JSON.parse(new TextDecoder().decode(bytes));
    } catch (_err) {
      return undefined;
    }
  }

  /**
   * Finds a bearer token in the page's msal-browser cache for the account the page has active. A page that marks
   * none must have exactly one account, counting accounts whose sign-in is not in web storage. The library's lookup
   * rules apply: same app, account and tenant, granted scope.
   *
   *   request.resource    the exact audience in lower case, such as https://graph.microsoft.com
   *   request.anyScope    the permissions the endpoint documents; the token needs one of them
   *   request.clientIds   optional; the page's app IDs. Without it every app on the origin must agree on one account.
   *
   * Returns { success, token, account: { homeAccountId, localAccountId, tenantId, username } } or a failure.
   */
  async function microsoftToken(request) {
    var names = request.anyScope.map(function (name) { return name.toLowerCase(); });
    var accounts = new Map();
    var tokens = [];
    var apps = [];
    // Home account IDs of the account entries and of the ID tokens.
    var users = [];
    var owners = [];
    var otherApps = '';

    // null: absent. A string: the reason why an entry that is there cannot be used.
    async function read(index, key) {
      var text = storage(index.area, key);
      if (text === null) { return null; }
      var entry = parseJson(text);
      if (isObject(entry) && entry.nonce) {
        entry = await decryptMsalEntry(entry, key, index.clientId);
        if (!entry) { return entry === null ? null : 'microsoft-cache-encrypted'; }
      }
      return isObject(entry) && typeof entry.homeAccountId === 'string' && (!index.clientId || (entry.clientId === index.clientId
        && [entry.credentialType, entry.realm, entry.secret].every(function (value) { return typeof value === 'string'; })))
        ? entry : 'microsoft-cache-unknown-format';
    }

    function isReason(entry) { return typeof entry === 'string'; }

    function homeId(entry) { return entry.homeAccountId; }

    function isMarked(active, account) {
      return account && account.homeAccountId === active.homeAccountId && (!active.tenantId || account.tenantId === active.tenantId)
        && (!active.localAccountId || account.localAccountId === active.localAccountId);
    }

    // A scope is <resource>/<permission>, or service::<host>::<policy> for some personal accounts. The resource can
    // end in a slash of its own, and a bare permission belongs to Microsoft Graph.
    function grants(target) {
      return String(target).toLowerCase().split(/\s+/).some(function (value) {
        var parts = /^(?:(.+?)\/?(?:\/|::))?([^/:]+)$/.exec(value);
        return parts && (parts[1] || 'https://graph.microsoft.com') === request.resource && names.includes(parts[2]);
      });
    }

    for (var index of msalIndexes()) {
      var text = storage(index.area, index.key);
      // An app the caller did not name is not read, but what it lists shows which accounts are its own.
      if (index.clientId && request.clientIds && !request.clientIds.includes(index.clientId)) {
        otherApps += String(text).toLowerCase();
        continue;
      }
      var keys = index.isMarker ? { idToken: [], accessToken: [] } : parseJson(text);
      var lists = index.clientId ? [keys && keys.idToken, keys && keys.accessToken] : [keys, []];
      if (!lists.every(Array.isArray)) { return failure('microsoft-cache-unknown-format'); }
      var entries = await Promise.all(lists[0].map(read.bind(null, index)));
      // With one sign-in unread, the others are not known to be the only ones.
      var problem = entries.find(isReason);
      if (problem) { return failure(problem); }
      index.signIns = entries.filter(Boolean);
      if (index.clientId) {
        apps.push(index);
        owners = owners.concat(index.signIns.map(homeId));
      } else {
        users = users.concat(index.signIns.map(homeId));
      }
      tokens = tokens.concat(await Promise.all(lists[1].map(read.bind(null, index))));
    }

    var markers = apps.map(function (app) {
      var active = parseJson(storage(app.area, 'msal.' + app.clientId + '.active-account-filters'));
      // The filters can outlive the account they name. The library then has no active account.
      if (!active || !users.includes(active.homeAccountId)) { active = null; }
      app.signIns.forEach(function (id) {
        var claims = jwtClaims(id.secret) || {};
        var account = { homeAccountId: id.homeAccountId, tenantId: id.realm, localAccountId: claims.oid || claims.sub || '',
          username: claims.preferred_username || claims.upn || '' };
        // Signing out removes the account's own entry. Other apps on the origin can keep its tokens.
        if (users.includes(id.homeAccountId) && (!active || isMarked(active, account))) {
          accounts.set(account.homeAccountId + '|' + account.tenantId, account);
        }
      });
      return active;
    });
    // A broker can sign an account in and keep its ID token out of web storage. The account still counts, so that
    // another one cannot stand in for it.
    markers.forEach(function (active) {
      if (active && !Array.from(accounts.values()).some(isMarked.bind(null, active))) { accounts.set(active.homeAccountId, undefined); }
    });
    if (!accounts.size || markers.includes(null)) {
      users.forEach(function (user) {
        if (!owners.includes(user) && !otherApps.includes(user.toLowerCase())) { accounts.set(user, undefined); }
      });
    }

    if (accounts.size > 1) { return failure('microsoft-account-ambiguous'); }
    if (!accounts.size) { return failure('microsoft-signed-out', 'RECIPE_LOGGED_OUT'); }
    var account = accounts.values().next().value;
    var matches = tokens.filter(function (entry) {
      return account && isObject(entry) && entry.credentialType === 'AccessToken' && entry.homeAccountId === account.homeAccountId
        && entry.realm === account.tenantId && grants(entry.target)
        // The library sets a resource on tokens for one named service, and more components on tokens with extra
        // attributes. Since 5.32 every token lists the client capabilities it was requested with.
        && (!entry.resource || entry.resource === request.resource)
        && Object.keys(entry.additionalCacheKeyComponents || {}).every(function (name) { return name === 'clientCapabilities'; });
    });
    if (!matches.length) { return failure(tokens.find(isReason) || 'microsoft-token-missing'); }
    // An upgraded library leaves replaced tokens in its older index, some with a later expiry than the current one.
    var token = matches.filter(function (entry) {
      return Number(entry.expiresOn) >= Date.now() / 1000 + TOKEN_MARGIN_SECONDS;
    }).sort(function (a, b) { return Number(b.cachedAt) - Number(a.cachedAt); })[0];
    return token ? { success: true, token: token.secret, account: account } : failure('microsoft-token-expired');
  }

  var kit = Object.freeze({ open: open, failure: failure, matchRequest: matchRequest });
  scope.FsbPageKit = kit;
  if (typeof module !== 'undefined' && module.exports) { module.exports = kit; }

  // The dispatcher reads this completion value to confirm which document it reached.
  return scope.location ? scope.location.origin : null;
})(globalThis);
