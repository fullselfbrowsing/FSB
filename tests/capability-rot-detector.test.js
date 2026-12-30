'use strict';

/**
 * Phase 32 Plan 01 (v0.9.99 Native Capability Catalog -- Self-Healing Fallback +
 * Recipe-Rot) -- capability-rot-detector taxonomy + expectedShape unit suite.
 * WAVE 0: this file is authored BEFORE extension/utils/capability-rot-detector.js
 * exists (Plan 02 creates it). A clean RED here is the CORRECT and EXPECTED Wave 0
 * state: requiring the not-yet-created module throws MODULE_NOT_FOUND, which this
 * harness detects and reports as a single deterministic non-crash failure. The
 * full assertion body below is the HEAL-02 / HEAL-04 contract the detector must
 * satisfy once it lands; every check() runs GREEN in Plan 02 with zero edits here.
 *
 * Proves (RED now, GREEN in Plan 02):
 *
 *   - HEAL-04 taxonomy (D-01, RESEARCH Pattern 2 decision table): classifyRecipeBroken
 *     keys off the executeBoundSpec normalized result shape (capability-fetch.js
 *     :336-384) to distinguish recipe-broken (4xx/5xx, fetch-failed, expectedShape-
 *     mismatch) from a legitimate no-results (200 + valid shape + empty set --
 *     RETURNED VERBATIM, never masked) from logged-out (redirected:true -> surfaced,
 *     NOT healed).
 *   - HEAL-04 never-mask guard (RESEARCH Open Question 1 / Pitfall 2): a present-but-
 *     empty container of the EXPECTED kind (e.g. data:[] under expectedShape:'@') is
 *     a REAL empty outcome -> broken === false ("0 results passes"). Only a missing
 *     path / wrong-kind body (login-HTML, null where an object/array was expected)
 *     fails expectedShape -> RECIPE_RESPONSE_SHAPE_INVALID ("login-HTML fails").
 *   - T-32-PASS security passthrough (Pitfall 3): a dual-field RECIPE_ORIGIN_MISMATCH
 *     (and a RECIPE_CONSENT_REQUIRED) result classifies NOT broken -- a security
 *     rejection MUST NEVER be healed away as a rot.
 *   - HEAL-02 expectedShape (D-05/D-06, RESEARCH Pattern 3): validateExpectedShape
 *     asserts the read PATH resolves to a present container (structure, never values);
 *     a present non-empty value passes; a present empty array/object of the expected
 *     kind passes (conservative D-06); a null / missing path fails.
 *   - T-32-LEAK (V7 redaction posture): the suite reads result.data / result.text
 *     fields but NEVER console.logs a raw body -- modeling the no-body-in-logs posture
 *     the Plan-02 detector must follow.
 *
 * Zero-framework FSB convention (tests/capability-recipe-schema.test.js +
 * tests/tool-definitions-parity.test.js): module-level passed/failed counters,
 * synchronous check(cond,msg), process.exit(failed>0?1:0). ASCII-only, NO emojis.
 * globalThis.jmespath is set to the vendored engine (mirrors capability-router.test
 * .js:84) so the detector's validateExpectedShape reaches getFSBJmespath().
 *
 * Run: node tests/capability-rot-detector.test.js
 */

const fs = require('fs');
const path = require('path');

const REPO_ROOT = path.join(__dirname, '..');
const DETECTOR_PATH = path.join(REPO_ROOT, 'extension', 'utils', 'capability-rot-detector.js');
const JMESPATH_PATH = path.join(REPO_ROOT, 'extension', 'lib', 'jmespath.min.js');
const INTERP_PATH = path.join(REPO_ROOT, 'extension', 'utils', 'capability-interpreter.js');

let passed = 0;
let failed = 0;

function check(cond, msg) {
  if (cond) {
    passed++;
    console.log('  PASS:', msg);
  } else {
    failed++;
    console.error('  FAIL:', msg);
  }
}

// ---- Set the jmespath engine global the way the SW + capability-router.test.js
//      do (capability-router.test.js:84). The detector's validateExpectedShape
//      reaches it via FsbCapabilityInterpreter.getFSBJmespath() (which returns the
//      lowercase `jmespath` global). Load the interpreter too so getFSBJmespath
//      resolves if the detector routes through it. In Wave 0 RED the detector
//      require() below fails first; these still load so the harness is structurally
//      valid the moment the module appears.
globalThis.jmespath = require(JMESPATH_PATH);
const FsbInterp = require(INTERP_PATH);
globalThis.FsbCapabilityInterpreter = FsbInterp;

// ---- Require the detector under test. A MODULE_NOT_FOUND is the CLEAN Wave 0 RED.
let DETECTOR = null;
let detectorLoadError = null;
try {
  DETECTOR = require(DETECTOR_PATH);
} catch (err) {
  detectorLoadError = err;
}

if (!DETECTOR || typeof DETECTOR.classifyRecipeBroken !== 'function'
    || typeof DETECTOR.validateExpectedShape !== 'function') {
  // Wave 0 RED: the module does not exist yet (Plan 02). Report a single
  // deterministic failure and exit non-zero WITHOUT crashing -- the require
  // structure itself is proven valid (jmespath + interpreter loaded). The full
  // assertion body below goes GREEN once capability-rot-detector.js exports both
  // classifyRecipeBroken() and validateExpectedShape().
  const why = detectorLoadError && detectorLoadError.code === 'MODULE_NOT_FOUND'
    ? 'capability-rot-detector.js not yet created (expected Wave 0 RED; Plan 02 lands it)'
    : ('capability-rot-detector.js did not export classifyRecipeBroken()+validateExpectedShape() ('
        + (detectorLoadError && detectorLoadError.message ? detectorLoadError.message : 'no export')
        + ')');
  check(false, 'HEAL-02/04: ' + why);
  console.log('  passed:', passed);
  console.log('  failed:', failed);
  process.exit(failed > 0 ? 1 : 0);
}

const classifyRecipeBroken = DETECTOR.classifyRecipeBroken;
const validateExpectedShape = DETECTOR.validateExpectedShape;

// A minimal recipe carrying the conservative expectedShape='@' assertion (the read
// path itself resolving -- RESEARCH Pattern 3). extract:'@' mirrors the github-
// notifications shape. capturedAt is the optional ISO rot-age stamp (D-05).
const RECIPE_WITH_SHAPE = {
  schemaVersion: 2,
  id: 'github.notifications',
  origin: 'https://github.com',
  endpoint: '/notifications',
  method: 'GET',
  authStrategy: 'same-origin-cookie',
  extract: '@',
  expectedShape: '@',
  capturedAt: '2026-01-01T00:00:00.000Z'
};
// A recipe whose expectedShape requires the `items` key path to resolve.
const RECIPE_WITH_ITEMS_SHAPE = {
  schemaVersion: 2,
  id: 'github.notifications.items',
  origin: 'https://github.com',
  endpoint: '/notifications',
  method: 'GET',
  authStrategy: 'same-origin-cookie',
  extract: 'items',
  expectedShape: 'items'
};

// ===========================================================================
// (A) classifyRecipeBroken -- the full HEAL-04 decision table (RESEARCH Pattern 2).
//     Each synthetic result mirrors an executeBoundSpec normalized shape
//     (capability-fetch.js: success :377-384, failure :336/:356/:359, pin :293).
// ===========================================================================
console.log('\n--- (A) classifyRecipeBroken taxonomy (HEAL-04, RESEARCH Pattern 2 decision table) ---');

const httpCases = [
  [400, 'RECIPE_BAD_INPUT', false],
  [401, 'RECIPE_LOGGED_OUT', false],
  [403, 'RECIPE_FORBIDDEN', false],
  [404, 'RECIPE_HTTP_NOT_FOUND', false],
  [408, 'RECIPE_TIMEOUT', false],
  [410, 'RECIPE_ENDPOINT_RETIRED', true],
  [422, 'RECIPE_BAD_INPUT', false],
  [429, 'RECIPE_RATE_LIMITED', false],
  [503, 'RECIPE_HTTP_5XX', false]
];
for (const [status, code, broken] of httpCases) {
  const verdict = classifyRecipeBroken({ success: true, status }, RECIPE_WITH_SHAPE);
  check(verdict.code === code && verdict.status === status && verdict.broken === broken,
    'RUN-03: HTTP ' + status + ' maps to ' + code + ' with quarantine=' + broken);
}
const rateLimited = classifyRecipeBroken({
  success: true, status: 429, headers: {'retry-after': '7', 'authorization': 'private'}, data: {private: true}
}, RECIPE_WITH_SHAPE);
check(rateLimited.retryAfterMs === 7_000 && !('headers' in rateLimited) && !('data' in rateLimited),
  'RUN-03: normalize numeric Retry-After without retaining headers or the response body');
const retryDate = new Date(Date.now() + 60_000).toUTCString();
const unavailable = classifyRecipeBroken({ status: 503, headers: {'retry-after': retryDate} }, RECIPE_WITH_SHAPE);
check(unavailable.retryAfterMs >= 58_000 && unavailable.retryAfterMs <= 60_000,
  'RUN-03: normalize an HTTP date in Retry-After');
const malformedRetry = classifyRecipeBroken({ status: 429, headers: {'retry-after': '1.5'} }, RECIPE_WITH_SHAPE);
check(!Object.hasOwn(malformedRetry, 'retryAfterMs'), 'RUN-03: malformed retry timing stays absent');

for (const [result, code] of [
  [{success: false, failureKind: 'timeout'}, 'RECIPE_TIMEOUT'],
  [{success: false, failureKind: 'network'}, 'RECIPE_NETWORK_ERROR'],
  [{success: false, failureKind: 'origin'}, 'RECIPE_ORIGIN_MISMATCH'],
  [{success: true, status: 200, bodyLimitExceeded: true}, 'RECIPE_RESPONSE_TOO_LARGE']
]) {
  const verdict = classifyRecipeBroken(result, RECIPE_WITH_SHAPE);
  check(!verdict.broken && verdict.code === code, 'RUN-03: ' + code + ' does not quarantine the operation');
}
const projectionMiss = classifyRecipeBroken({
  success: true, status: 200, projectionMiss: true, data: {raw: []}
}, RECIPE_WITH_ITEMS_SHAPE);
check(!projectionMiss.broken && projectionMiss.code === null,
  'RUN-03: a projection miss can return bounded raw data without a false shape failure');

// 302->login (redirected:true) -> logged-out -> surfaced verbatim, NOT healed.
const vRedir = classifyRecipeBroken({ success: true, redirected: true, status: 200 }, RECIPE_WITH_SHAPE);
check(vRedir && vRedir.broken === false,
  'HEAL-04: success:true redirected:true -> broken === false (logged-out is surfaced, NOT healed)');
check(vRedir && vRedir.code === 'RECIPE_LOGGED_OUT',
  "HEAL-04: a 302->login carries code 'RECIPE_LOGGED_OUT' (the load-bearing logged-out line, D-01)");
const missingAuth = classifyRecipeBroken({ success: false, failureKind: 'auth' }, RECIPE_WITH_SHAPE);
check(!missingAuth.broken && missingAuth.code === 'RECIPE_LOGGED_OUT',
  'RUN-03: a missing local session reports login required without demoting the route');

// 200 + valid shape + EMPTY set -> legitimate no-results -> RETURNED VERBATIM.
// The load-bearing HEAL-04 "never mask a real no-results" line: data:[] under
// expectedShape:'@' is a present-but-empty container of the expected kind -> NOT
// broken (RESEARCH Open Question 1 / Pitfall 2 -- "0 results passes").
const vEmpty = classifyRecipeBroken({ success: true, status: 200, data: [] }, RECIPE_WITH_SHAPE);
check(vEmpty && vEmpty.broken === false,
  'HEAL-04: 0 results passes -- success:true status:200 data:[] under expectedShape "@" -> broken === false (a real empty outcome is NEVER masked)');

// An HTML login document from a JSON read is an invalid response shape.
const vLoginHtml = classifyRecipeBroken(
  { success: true, status: 200, data: '<html>login</html>' },
  RECIPE_WITH_ITEMS_SHAPE
);
check(vLoginHtml && !vLoginHtml.broken && vLoginHtml.code === 'RECIPE_RESPONSE_SHAPE_INVALID',
  'RUN-03: a login document is a shape failure and does not demote the recipe');

// data:null where the expectedShape path needs a container -> broken -> RECIPE_RESPONSE_SHAPE_INVALID.
const vNullData = classifyRecipeBroken(
  { success: true, status: 200, data: null },
  RECIPE_WITH_ITEMS_SHAPE
);
check(vNullData && vNullData.broken === true && vNullData.code === 'RECIPE_RESPONSE_SHAPE_INVALID',
  "HEAL-04: success:true status:200 data:null under expectedShape 'items' -> broken === true (RECIPE_RESPONSE_SHAPE_INVALID)");

// A bundled recipe can meet the same reply when one ID has no record or the site lists an error.
// That says nothing about the next call, so the operation stays available.
const BUNDLED_WITH_ITEMS_SHAPE = Object.assign({}, RECIPE_WITH_ITEMS_SHAPE, { schemaVersion: 3 });
for (const [result, what] of [
  [{ success: true, status: 200, data: null }, 'a null record'],
  [{ success: true, status: 200, data: { errors: ['Unknown ID'] } }, 'an errors list'],
  [{ success: false, status: 200, responseShapeMismatch: true }, 'a refused response shape'],
  [{ success: false, status: 200, responseShapeMismatch: true, responseJsonMissing: true }, 'a body that is not JSON']
]) {
  const verdict = classifyRecipeBroken(result, BUNDLED_WITH_ITEMS_SHAPE);
  check(verdict.broken === false && verdict.code === 'RECIPE_RESPONSE_SHAPE_INVALID',
    'HEAL-04: ' + what + ' from a bundled recipe is a typed shape failure without quarantine');
}
check(classifyRecipeBroken({ success: true, status: 410 }, BUNDLED_WITH_ITEMS_SHAPE).broken === true,
  'HEAL-04: a retired endpoint still quarantines a bundled recipe');

// A 200 response containing markup fails even the weakest shape assertion.
const vHtmlAt = classifyRecipeBroken(
  { success: true, status: 200, redirected: false, data: '<html>login</html>' },
  RECIPE_WITH_SHAPE
);
check(vHtmlAt && !vHtmlAt.broken && vHtmlAt.code === 'RECIPE_RESPONSE_SHAPE_INVALID',
  'RUN-03: markup fails shape "@" while the route remains eligible');
const vDoctypeAt = classifyRecipeBroken(
  { success: true, status: 200, redirected: false, data: null, text: '<!DOCTYPE html><html><body>Sign in</body></html>' },
  RECIPE_WITH_SHAPE
);
check(vDoctypeAt && !vDoctypeAt.broken && vDoctypeAt.code === 'RECIPE_RESPONSE_SHAPE_INVALID',
  'RUN-03: a document in the text channel also fails shape "@" without quarantine');

// WR-01 never-mask GUARD (the load-bearing inverse): the HTML sniff is STRUCTURE-ONLY
// and must NEVER turn a real JSON outcome -- including an EMPTY one -- into a false
// rot. A genuine JSON object / array (parsed from r.json) is never a raw HTML string,
// so these MUST stay NOT broken under expectedShape:'@'.
const vRealObjAt = classifyRecipeBroken(
  { success: true, status: 200, redirected: false, data: { id: 1, title: 'real' } },
  RECIPE_WITH_SHAPE
);
check(vRealObjAt && vRealObjAt.broken === false,
  'WR-01 never-mask: a real JSON object under expectedShape "@" -> broken === false (a real result is NEVER masked as rot)');
const vEmptyArrAt = classifyRecipeBroken(
  { success: true, status: 200, redirected: false, data: [] },
  RECIPE_WITH_SHAPE
);
check(vEmptyArrAt && vEmptyArrAt.broken === false,
  'WR-01 never-mask: an EMPTY JSON array under expectedShape "@" -> broken === false (a genuine 0-results outcome still passes)');
const vEmptyObjAt = classifyRecipeBroken(
  { success: true, status: 200, redirected: false, data: {} },
  RECIPE_WITH_SHAPE
);
check(vEmptyObjAt && vEmptyObjAt.broken === false,
  'WR-01 never-mask: an EMPTY JSON object under expectedShape "@" -> broken === false (a genuine empty container still passes)');
// A JSON STRING value that is NOT HTML (e.g. an endpoint that legitimately returns a
// bare JSON string) still passes -- the sniff is narrow to HTML-document strings, so a
// non-HTML string body is not mis-flagged.
const vPlainStrAt = classifyRecipeBroken(
  { success: true, status: 200, redirected: false, data: 'ok' },
  RECIPE_WITH_SHAPE
);
check(vPlainStrAt && vPlainStrAt.broken === false,
  'WR-01 never-mask: a non-HTML string body ("ok") under expectedShape "@" -> broken === false (the sniff is narrow to HTML documents)');

const vFetchFail = classifyRecipeBroken({ success: false, error: 'no result from page fetch' }, RECIPE_WITH_SHAPE);
check(!vFetchFail.broken && vFetchFail.code === 'RECIPE_NETWORK_ERROR',
  'RUN-03: a fetch without a usable result reports a network error and remains eligible');

// A bare success with no expectedShape and a present body -> NOT broken.
const vOk = classifyRecipeBroken({ success: true, status: 200, data: { ok: true } },
  { schemaVersion: 2, id: 'x', origin: 'https://x.com', endpoint: '/y', method: 'GET', authStrategy: 'none' });
check(vOk && vOk.broken === false,
  'HEAL-04: success:true status:200 with a present body and no expectedShape -> broken === false (returned verbatim)');

// ===========================================================================
// (B) Security passthrough (T-32-PASS, Pitfall 3, threat T-32-PASS): a typed
//     RECIPE_ORIGIN_MISMATCH / RECIPE_CONSENT_REQUIRED dual-field rejection is NOT
//     a rot and MUST NOT trigger a fallback. A security rejection must never be
//     healed away.
// ===========================================================================
console.log('\n--- (B) typed security passthrough is NOT a rot (T-32-PASS, Pitfall 3) ---');

const vOriginPin = classifyRecipeBroken(
  { success: false, code: 'RECIPE_ORIGIN_MISMATCH', errorCode: 'RECIPE_ORIGIN_MISMATCH', error: 'RECIPE_ORIGIN_MISMATCH' },
  RECIPE_WITH_SHAPE
);
check(vOriginPin && vOriginPin.broken === false,
  'T-32-PASS: RECIPE_ORIGIN_MISMATCH passthrough (not broken) -- a security rejection is NOT a rot and MUST NOT fall back');

const vConsent = classifyRecipeBroken(
  { success: false, code: 'RECIPE_CONSENT_REQUIRED', errorCode: 'RECIPE_CONSENT_REQUIRED', error: 'RECIPE_CONSENT_REQUIRED' },
  RECIPE_WITH_SHAPE
);
check(vConsent && vConsent.broken === false,
  'T-32-PASS: RECIPE_CONSENT_REQUIRED passthrough (not broken) -- a consent rejection is NOT a rot and MUST NOT fall back');

const vPlainFail = classifyRecipeBroken({ success: false, error: 'executeScript failed: page threw' }, RECIPE_WITH_SHAPE);
check(!vPlainFail.broken && vPlainFail.code === 'RECIPE_NETWORK_ERROR',
  'RUN-03: an unclassified transport failure remains eligible for a later read');

// ===========================================================================
// (C) validateExpectedShape -- the conservative structural predicate (HEAL-02,
//     D-06, RESEARCH Pattern 3): assert the read PATH resolves to a present
//     container, NEVER that values are non-empty.
// ===========================================================================
console.log('\n--- (C) validateExpectedShape conservative structural predicate (HEAL-02, D-06) ---');

// A present non-empty value passes.
check(validateExpectedShape({ items: [{ id: 1 }] }, 'items') === true,
  'HEAL-02: validateExpectedShape -- a present non-empty value at the path passes');
check(validateExpectedShape({ ok: true }, '@') === true,
  'HEAL-02: validateExpectedShape -- a present non-empty object under "@" passes');

// A present EMPTY array/object of the EXPECTED kind passes (conservative D-06 --
// "0 results" is shape-intact, never a false RECIPE_RESPONSE_SHAPE_INVALID).
check(validateExpectedShape([], '@') === true,
  'HEAL-02: validateExpectedShape -- a present empty array under "@" passes (conservative D-06: 0 results is shape-intact)');
check(validateExpectedShape({ items: [] }, 'items') === true,
  'HEAL-02: validateExpectedShape -- a present empty array at the expected path passes (never a false RECIPE_RESPONSE_SHAPE_INVALID)');

// A null / missing path / wrong-kind fails.
check(validateExpectedShape(null, '@') === false,
  'HEAL-02: validateExpectedShape -- a null body fails (no container resolves)');
check(validateExpectedShape({ other: 1 }, 'items') === false,
  'HEAL-02: validateExpectedShape -- a missing path fails (the items key does not resolve)');
check(validateExpectedShape('<html>login</html>', 'items') === false,
  'HEAL-02: validateExpectedShape -- a login-HTML string body fails the items path (wrong kind)');

console.log('  passed:', passed);
console.log('  failed:', failed);
process.exit(failed > 0 ? 1 : 0);
