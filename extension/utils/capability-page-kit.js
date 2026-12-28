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
        var options = {
          method: method,
          headers: Object.assign({ Accept: 'application/json' }, init.headers),
          credentials: rule.credentials || (sameOrigin ? 'include' : 'omit'),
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
      jwtClaims: jwtClaims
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

  // Reads the claims for account matching. The service verifies the signature.
  function jwtClaims(token) {
    try {
      var part = String(token).split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
      var bytes = Uint8Array.from(atob(part), function (char) { return char.charCodeAt(0); });
      var claims = JSON.parse(new TextDecoder().decode(bytes));
      return isObject(claims) ? claims : null;
    } catch (_err) {
      return null;
    }
  }

  var kit = Object.freeze({ open: open, failure: failure, matchRequest: matchRequest });
  scope.FsbPageKit = kit;
  if (typeof module !== 'undefined' && module.exports) { module.exports = kit; }

  // The dispatcher reads this completion value to confirm which document it reached.
  return scope.location ? scope.location.origin : null;
})(globalThis);
