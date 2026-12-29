/**
 * Unit tests for transformManifest() in scripts/build-safari.mjs
 *
 * The Safari manifest transform is allowlist-driven on purpose: an
 * unclassified permission must be a HARD ERROR, so that adding a permission to
 * extension/manifest.json without deciding what Safari should do breaks the
 * Safari build immediately rather than silently shipping a permission Safari
 * ignores. The negative case at the bottom is the point of this file.
 *
 * Run: node tests/build-safari-manifest.test.js
 */

'use strict';

const fs = require('fs');
const path = require('path');

let passed = 0;
let failed = 0;
function passAssert(cond, msg) {
  if (cond) { passed++; console.log('  PASS:', msg); }
  else { failed++; console.error('  FAIL:', msg); }
}
function passAssertEqual(a, b, msg) { passAssert(a === b, msg + ' (got ' + JSON.stringify(a) + ')'); }

(async function run() {
  const mod = await import('../scripts/build-safari.mjs');
  const { transformManifest } = mod;
  const SRC = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'extension', 'manifest.json'), 'utf8'));

  console.log('\n=== 1. blocked permissions are stripped ===');
  const out = transformManifest(SRC);
  for (const p of ['debugger', 'offscreen', 'search', 'system.memory']) {
    passAssert(!out.permissions.includes(p), `permission stripped: ${p}`);
  }

  console.log('\n=== 2. required permissions survive / are added ===');
  for (const p of ['activeTab', 'scripting', 'storage', 'unlimitedStorage', 'tabs', 'windows', 'webNavigation', 'alarms', 'clipboardWrite']) {
    passAssert(out.permissions.includes(p), `permission kept: ${p}`);
  }
  passAssert(out.permissions.includes('nativeMessaging'), 'nativeMessaging present');
  passAssertEqual(out.permissions.filter((p) => p === 'nativeMessaging').length, 1,
    'nativeMessaging is not duplicated when the Chrome manifest already declares it');
  passAssertEqual(
    transformManifest({ ...SRC, permissions: SRC.permissions.filter((p) => p !== 'nativeMessaging') })
      .permissions.includes('nativeMessaging'),
    true,
    'nativeMessaging is added even when the Chrome manifest omits it');

  console.log('\n=== 3. side_panel key removed ===');
  passAssertEqual(out.side_panel, undefined, 'side_panel key deleted');
  // The Chrome manifest drops side_panel while Chrome runs MCP-only. One that
  // declares it again must still lose it in the Safari build.
  passAssertEqual(
    transformManifest({ ...SRC, side_panel: { default_path: 'ui/sidepanel.html' } }).side_panel,
    undefined,
    'a side_panel key in the Chrome manifest is still deleted');

  console.log('\n=== 4. no action.default_popup ===');
  passAssertEqual(out.action && out.action.default_popup, undefined,
    'no default_popup: Safari only fires action.onClicked when none is declared');

  console.log('\n=== 5. CSP names the MCP bridge ===');
  const csp = out.content_security_policy && out.content_security_policy.extension_pages;
  passAssert(typeof csp === 'string' && csp.includes('ws://localhost:7225'),
    'extension_pages CSP allows ws://localhost:7225');
  passAssert(csp.includes("script-src 'self'"), "CSP keeps script-src 'self'");
  passAssert(csp.includes("script-src 'self' 'wasm-unsafe-eval'"), "the vault can run its Argon2 WebAssembly");
  // Naming connect-src at all only NARROWS what Chrome allows by default, and
  // the local-provider paths (lmstudioBaseUrl, customEndpoint) dial plain HTTP.
  passAssert(csp.includes('http:'), 'CSP still allows http: so local LLM providers keep working');
  passAssert(csp.split(/[\s;]+/).includes('ws:'), 'CSP preserves plain WebSocket connections');

  console.log('\n=== 6. Safari minimum version ===');
  passAssertEqual(out.browser_specific_settings.safari.strict_min_version, '18.0',
    'strict_min_version 18.0');

  console.log('\n=== 7. what Safari leaves out is not in web_accessible_resources ===');
  const war = (out.web_accessible_resources || []).flatMap((w) => w.resources || []);
  passAssert(!war.some((r) => r.startsWith('offscreen/')), 'no offscreen/ resource advertised');
  passAssert(!war.some((r) => r.startsWith('test-data')), 'no test data is open to web pages');

  // Safari runs the autopilot since 1.1.0, so the frame of Heads up is one of
  // the two pages of FSB's own a website may hold, beside the vault's sheet.
  passAssertEqual(JSON.stringify(war.filter(r => r.startsWith('ui/'))),
    JSON.stringify(['ui/credential-sheet.html', 'ui/heads-up.html']),
    'websites can hold the vault sheet and the Heads up frame, and no other page of FSB');
  passAssertEqual(out.options_page, 'ui/control_panel.html', 'toolbar destination ships as options page');

  console.log('\n=== 7b. optional permissions ===');
  // identity is behind "Sign in with OpenRouter". Safari has no such API, and
  // the button hides itself where the permission cannot be asked for.
  passAssert((SRC.optional_permissions || []).includes('identity'), 'the Chrome manifest asks for identity on request');
  passAssertEqual(out.optional_permissions, undefined, 'the Safari manifest has no optional permission');
  let optionalThrew = null;
  try {
    transformManifest({ ...SRC, optional_permissions: ['identity', 'bookmarks'] });
  } catch (e) { optionalThrew = e; }
  passAssert(optionalThrew && /unclassified optional permission/i.test(optionalThrew.message)
    && optionalThrew.message.includes('bookmarks') && !optionalThrew.message.includes('identity,'),
    'an optional permission nobody decided on is a hard error that names it');

  console.log('\n=== 8. content_scripts pass through byte-identical ===');
  passAssertEqual(JSON.stringify(out.content_scripts), JSON.stringify(SRC.content_scripts),
    'content_scripts unchanged');
  passAssertEqual(out.content_scripts, undefined, 'no script runs on every page: the worker injects its own where it acts');
  for (const k of ['manifest_version', 'name', 'version', 'description', 'homepage_url']) {
    passAssertEqual(JSON.stringify(out[k]), JSON.stringify(SRC[k]), `${k} unchanged`);
  }

  console.log('\n=== 9. transform does not mutate its input ===');
  const before = JSON.stringify(SRC);
  transformManifest(SRC);
  passAssertEqual(JSON.stringify(SRC), before, 'input manifest object is not mutated');

  console.log('\n=== 10. NEGATIVE: an unclassified permission is a hard error ===');
  let threw = null;
  try {
    transformManifest({ ...SRC, permissions: [...SRC.permissions, 'bookmarks'] });
  } catch (e) { threw = e; }
  passAssert(threw !== null, 'unknown permission throws');
  passAssert(threw && /unclassified permission/i.test(threw.message) && threw.message.includes('bookmarks'),
    'error names the offending permission');

  console.log('\n---');
  console.log('passed:', passed, 'failed:', failed);
  if (failed > 0) process.exit(1);
})().catch((e) => { console.error('TEST HARNESS ERROR:', e); process.exit(1); });
