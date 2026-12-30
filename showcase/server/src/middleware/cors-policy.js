'use strict';

/**
 * Which pages may call the server from a browser (CORS).
 *
 * The free trial (/api/trial) is for FSB's own clients: the extension, whose
 * pages have an extension origin, and the Android app, which sends no Origin
 * at all. A web page that could call it would start trials and spend FSB's
 * budget from each visitor's address, so no http(s) origin is allowed there,
 * nor the `null` origin of a sandboxed frame. An extension's ID differs by
 * install and by browser, so the scheme decides, not the ID. Every other
 * route keeps the open policy it had.
 *
 * A browser enforces this; anything else can send any Origin it likes. The
 * limits on trial IDs and networks are what holds against those.
 */

const cors = require('cors');
const { isTrialPath } = require('./global-json-parser');

const EXTENSION_SCHEMES = Object.freeze(['chrome-extension', 'moz-extension', 'safari-web-extension']);

function extensionOrigin() {
  return /^(chrome-extension|moz-extension|safari-web-extension):\/\/[a-z0-9._-]{1,128}$/i;
}

/** Whether a request with this Origin header may use the free trial. */
function trialOriginAllowed(origin) {
  if (origin === undefined) return true;
  return typeof origin === 'string' && extensionOrigin().test(origin);
}

/** A fixed word for an Origin header, for a log line: never the origin itself. */
function originKind(origin) {
  if (origin === undefined) return 'none';
  if (typeof origin !== 'string') return 'other';
  if (origin === 'null') return 'null';
  if (/^https:\/\//i.test(origin)) return 'https';
  if (/^http:\/\//i.test(origin)) return 'http';
  if (extensionOrigin().test(origin)) return 'extension';
  return 'other';
}

/** The CORS middleware of the whole app: the free trial by origin scheme, everything else as before. */
function createCorsPolicy() {
  return cors((req, done) => {
    if (isTrialPath(req.path)) {
      // An origin that is not allowed gets no CORS header and no preflight
      // answer: the request goes on to the router, which refuses it.
      done(null, { origin: trialOriginAllowed(req.headers.origin), credentials: false });
      return;
    }
    done(null, { origin: true, credentials: true });
  });
}

module.exports = { createCorsPolicy, trialOriginAllowed, originKind, EXTENSION_SCHEMES };
