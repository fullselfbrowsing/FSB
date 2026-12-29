(function(global) {
  'use strict';

  // Classify transport outcomes separately from evidence that a route has
  // changed. The detector never logs or returns response contents.

  function getReadPathEngine() {
    if (typeof FsbCapabilityInterpreter !== 'undefined'
        && FsbCapabilityInterpreter
        && typeof FsbCapabilityInterpreter.getFSBJmespath === 'function') {
      var fromInterp = FsbCapabilityInterpreter.getFSBJmespath();
      if (fromInterp && typeof fromInterp.search === 'function') { return fromInterp; }
    }
    if (typeof jmespath !== 'undefined' && jmespath && typeof jmespath.search === 'function') {
      return jmespath;
    }
    return null;
  }

  // ---- _looksLikeHtmlDocument -- structural auth-wall sniff (WR-01, D-06) -----
  //
  // A STRUCTURE-ONLY predicate (NEVER a value assertion): is `data` a STRING that
  // is an HTML document rather than a JSON payload? A credentialed JSON-API recipe
  // (every synthesized learned recipe carries expectedShape:'@' + extract:'@' and
  // parses r.json; the bundled JSON recipes likewise) whose body comes back as an
  // HTML STRING is a near-certain auth-wall: a 200 login page / SPA shell served in
  // place of the JSON the recipe expects. This closes the WR-01 masking-as-success
  // gap for the weakest assertion (expectedShape:'@'), where search(data,'@')
  // returns the whole non-null string and the shape would otherwise PASS.
  //
  // CONSERVATIVE (D-06): this reads the TYPE and the single leading structural
  // marker only -- never a value/field. A real JSON result is an object / array /
  // number / boolean / null (parsed from r.json), NEVER a raw markup STRING, so this
  // can never turn a legitimate (possibly-empty) JSON outcome into a false
  // RECIPE_EXPIRED. The rule is intentionally simple and wide on the markup side: a
  // string whose first non-whitespace character is '<' is a markup/document body
  // (the canonical auth-wall forms are '<!doctype html>' and '<html ...>'), which a
  // JSON-API recipe must never receive. Even in the rare event a JSON endpoint
  // legitimately returned a bare JSON string literal beginning with '<', flagging it
  // and routing to the DOM backstop is the recoverable direction (D-06), not a
  // masked false success.
  //
  // V7: reads the body TYPE/leading char for the sniff only; NEVER logs the body.

  function _looksLikeHtmlDocument(data) {
    if (typeof data !== 'string') { return false; }
    // Strip leading whitespace (incl. a UTF-8 BOM) before reading the first marker.
    var trimmed = data.replace(/^[\s﻿]+/, '');
    return trimmed.charAt(0) === '<';
  }

  // ---- validateExpectedShape -- the conservative structural predicate ---------
  //
  // HEAL-02 / D-06. Assert ONLY that the recipe's expectedShape read PATH resolves
  // to a PRESENT container of the expected kind -- NEVER that any value is non-
  // empty. The "present" predicate (RESEARCH Open Question 1, the load-bearing
  // HEAL-04 line):
  //
  //   - resolved !== null && resolved !== undefined  -> PRESENT.
  //   - an EMPTY array or EMPTY object that the path resolves to is a REAL empty
  //     result -> PRESENT (returns true). A genuine "0 results" outcome is shape-
  //     intact and MUST NOT be a false RECIPE_EXPIRED that masks the real result.
  //   - a missing path / null / undefined / wrong-kind body (e.g. a login-HTML
  //     STRING where the path needed a container) -> NOT present (returns false).
  //
  // Engine-absent degrade: if no read-path engine is reachable, return true
  // (conservative -- a missing engine must not produce a flood of false
  // RECIPE_EXPIRED; the DOM fallback is the backstop, D-06).
  //
  // V7: NEVER log `data`, the resolved value, or any body here.

  function validateExpectedShape(data, expectedShape) {
    if (typeof expectedShape !== 'string' || !expectedShape) {
      // No assertion to make -> nothing fails the shape (conservative).
      return true;
    }
    var engine = getReadPathEngine();
    if (!engine) {
      // No read-path engine: degrade to shape-passes (D-06). Do NOT manufacture a
      // RECIPE_EXPIRED just because the engine is missing.
      return true;
    }
    var resolved;
    try {
      resolved = engine.search(data, expectedShape);
    } catch (shapeErr) {
      // A read-path evaluation failure is treated CONSERVATIVELY as shape-passes:
      // an engine throw is not evidence of recipe rot (it is an engine/path edge),
      // and the backstop is the DOM fallback, not a false-positive RECIPE_EXPIRED.
      return true;
    }
    // PRESENT predicate: any non-null/undefined value -- INCLUDING an empty array
    // or empty object -- is a present container of the expected kind (a real,
    // possibly-empty, result). null / undefined (missing path, wrong-kind body
    // that does not resolve, explicit null) is NOT present.
    return resolved !== null && resolved !== undefined;
  }

  var HTTP_OUTCOMES = {
    400: 'RECIPE_BAD_INPUT',
    401: 'RECIPE_LOGGED_OUT',
    403: 'RECIPE_FORBIDDEN',
    404: 'RECIPE_HTTP_NOT_FOUND',
    408: 'RECIPE_TIMEOUT',
    410: 'RECIPE_ENDPOINT_RETIRED',
    422: 'RECIPE_BAD_INPUT',
    429: 'RECIPE_RATE_LIMITED'
  };

  var TRANSPORT_OUTCOMES = {
    auth: 'RECIPE_LOGGED_OUT',
    timeout: 'RECIPE_TIMEOUT',
    network: 'RECIPE_NETWORK_ERROR'
  };

  function retryAfterMs(headers) {
    var value = headers && headers['retry-after'];
    if (typeof value !== 'string') { return null; }
    value = value.trim();
    var delay = /^\d+$/.test(value) ? Number(value) * 1000
      : /^(?:Mon|Tue|Wed|Thu|Fri|Sat|Sun)(?:, |[a-z]+, | )/.test(value) ? Date.parse(value) - Date.now()
      : NaN;
    return Number.isSafeInteger(delay) ? Math.max(0, delay) : null;
  }

  function classifyTransportFailure(result) {
    if (!result || typeof result !== 'object') { return null; }
    if (result.failureKind === 'origin' || result.code === 'RECIPE_ORIGIN_MISMATCH') {
      return { broken: false, code: 'RECIPE_ORIGIN_MISMATCH', reason: 'origin-mismatch' };
    }
    if (result.redirected === true) {
      return { broken: false, code: 'RECIPE_LOGGED_OUT', reason: 'redirected' };
    }
    var status = result.status;
    if (Number.isInteger(status) && status >= 400 && status <= 599) {
      // A missing resource can depend on the supplied ID. Reserve route quarantine
      // for a retired endpoint or a response contract that has changed.
      var verdict = {
        broken: status === 410,
        code: HTTP_OUTCOMES[status] || (status >= 500 ? 'RECIPE_HTTP_5XX' : 'RECIPE_HTTP_4XX'),
        reason: 'http-' + status,
        status: status
      };
      if (status === 408 || status === 429 || status >= 500) {
        var delay = retryAfterMs(result.headers);
        if (delay !== null) { verdict.retryAfterMs = delay; }
      }
      return verdict;
    }
    if (result.bodyLimitExceeded === true) {
      return { broken: false, code: 'RECIPE_RESPONSE_TOO_LARGE', reason: 'response-too-large' };
    }
    if (Object.prototype.hasOwnProperty.call(TRANSPORT_OUTCOMES, result.failureKind)) {
      return { broken: false, code: TRANSPORT_OUTCOMES[result.failureKind], reason: result.failureKind };
    }
    return null;
  }

  function classifyRecipeBroken(result, recipe) {
    if (!result || typeof result !== 'object') {
      return { broken: false, code: 'RECIPE_NETWORK_ERROR', reason: 'no-result' };
    }
    if (result.success === false && /^RECIPE_/.test(result.code || result.errorCode || '')) {
      return { broken: false, code: null, reason: 'typed-passthrough' };
    }
    var transport = classifyTransportFailure(result);
    if (transport) { return transport; }

    // An unknown ID or a refused query can answer 200 with a null record or an
    // errors list. That says nothing about the next call, so a bundled recipe stays
    // available. HTTP 410 is what retires it.
    if (result.responseShapeMismatch === true) {
      return { broken: false, code: 'RECIPE_RESPONSE_SHAPE_INVALID', reason: 'response-shape-mismatch' };
    }
    if (result.success === false) {
      return { broken: false, code: 'RECIPE_NETWORK_ERROR', reason: 'fetch-failed' };
    }
    // The transport kept the raw bounded JSON after a failed projection.
    // Applying the projected shape assertion to that payload would discard it.
    if (result.projectionMiss === true) {
      return { broken: false, code: null, reason: 'projection-miss' };
    }
    if (recipe && typeof recipe.expectedShape === 'string' && recipe.expectedShape) {
      if (_looksLikeHtmlDocument(result.data) || _looksLikeHtmlDocument(result.text)) {
        // Login pages can arrive as 200 HTML. Reject that shape without
        // treating it as proof of a changed recipe contract.
        return { broken: false, code: 'RECIPE_RESPONSE_SHAPE_INVALID', reason: 'html-body-under-json-recipe' };
      }
      if (!validateExpectedShape(result.data, recipe.expectedShape)) {
        // Learned recipes use schema 1 or 2. A mismatch retires them, so that they are learned again.
        return { broken: recipe.schemaVersion !== 3, code: 'RECIPE_RESPONSE_SHAPE_INVALID', reason: 'expectedShape-mismatch' };
      }
    }
    return { broken: false, code: null, reason: 'ok' };
  }

  // ---- Export shape (dual-export IIFE; mirror capability-catalog.js:312-326) ---

  var exportsObj = {
    classifyRecipeBroken: classifyRecipeBroken,
    classifyTransportFailure: classifyTransportFailure,
    validateExpectedShape: validateExpectedShape
  };

  global.FsbCapabilityRotDetector = exportsObj;   // SW importScripts consumer reads this global

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = exportsObj;                   // Node tests require() this
  }
})(typeof globalThis !== 'undefined' ? globalThis : this);
