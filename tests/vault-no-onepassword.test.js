'use strict';

/**
 * FSB keeps logins, one-time codes and cards in its own vault, built into
 * the extension. The 1Password connection that came before it never
 * reached a release and has been removed; this test keeps its name out of
 * everything FSB ships, documents or tests.
 *
 *   1. No tracked file outside NOT_SCANNED matches /1password|onepassword/i,
 *      apart from the text ALLOWED lists.
 *   2. Each allowed text is still in its file exactly once, so the list
 *      cannot outlive the text it covers or quietly cover a second copy.
 *   3. The scan reads something: it covers every path in MUST_COVER, each
 *      path it leaves out is still tracked, and the pattern finds the
 *      spellings it is meant for.
 *
 * Run: node tests/vault-no-onepassword.test.js
 */

const { execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const SELF = 'tests/vault-no-onepassword.test.js';

// What the test looks for: the product name and its identifier spellings
// (onePassword, ONEPASSWORD_, @1password/sdk, onepassword.json).
const PATTERN = /1password|onepassword/i;

// Every file git tracks is scanned, but for the paths below. Only tracked
// files are read, so an mcp/build or node_modules left over from an older
// local build does not count, and neither does a scratch file nobody
// committed. Not scanned, on purpose:
const NOT_SCANNED = Object.freeze([
  // The record of how FSB was built, including the 1Password work the
  // vault replaced. It is history, not product text.
  '.planning',
  'android/.planning',
  // The iPhone app's planning record, kept like Android's: its research
  // may name other password managers.
  'ios/.planning',
  // The benchmark data, the site capability descriptors and the vendored
  // site plugins may name 1Password as a website or a product, which says
  // nothing about FSB's vault.
  'mind2web',
  'catalog',
  'vendor',
  // The code graph a tool builds from the repo; it is regenerated, never
  // written by hand, and follows the code it was built from.
  'graphify-out',
]);

// Paths the scan must reach: what FSB ships, publishes (mcp/package.json
// "files" included) and documents. A failure here means a change to
// NOT_SCANNED, or a move, took one of them out of the scan.
const MUST_COVER = Object.freeze([
  'extension/', // the extension, its README and its eight locale catalogs
  'mcp/src/',
  'android/app/src/main/', // the phone app and its words in fourteen languages
  'android/README.md',
  'android/docs/',
  'mcp/build/', // the build files git tracks; the rest of build/ is generated
  'mcp/ai/',
  'mcp/native-host/',
  'mcp/data/',
  'mcp/assets/',
  'mcp/README.md',
  'mcp/CHANGELOG.md',
  'mcp/package.json',
  'mcp/server.json',
  'skills/',
  'plugins/', // the Grok plugin carries its own copy of the FSB skill
  '.claude/skills/', // the design skill
  '.cursor-plugin/',
  'glama.json',
  'design-system/',
  'showcase/angular/src/', // the site's pages and its xlf catalogs
  'showcase/angular/public/', // the llms files
  'showcase/server/',
  'store-assets/',
  'docs/',
  'scripts/',
  'tests/',
  '.github/',
  'README.md',
  'AGENTS.md',
  'CONTRIBUTING.md',
  'DESIGN.md',
  'CHANGELOG.md',
  'package.json',
]);

//
// CHANGELOG.md and mcp/CHANGELOG.md are scanned whole, with nothing allowed.
// The connection never reached a release, so no released entry names it,
// and the entries for the release in development describe the built-in
// vault without naming what it replaced.

// The test's own path, which the test chain (package.json), the chain's
// contract (tests/delegation-phase-contract.test.js) and comments that
// point here have to spell. That exact spelling is removed from every file
// before the scan; the bare name anywhere else still counts.
const OWN_PATH = SELF;

// The only text that may still name 1Password. Each entry is an exact
// string, removed from its file before the scan, that must appear in that
// file exactly once. Add an entry, with its reason, only for text that has
// to carry the name.
const ALLOWED = Object.freeze([
  {
    file: SELF,
    wholeFile: true,
    why: 'this test spells what it looks for',
  },
  {
    file: 'design-system/sources.md',
    text: '| FSB · 1Password vault | 1795515086-6b34 |',
    why: 'the design canvas is still called this; its row records that the built-in vault superseded it',
  },
  {
    file: 'extension/background.js',
    text: "const RETIRED_SIGN_IN_STORAGE_KEYS = ['fsbOnePasswordLoggedIn', 'fsbOnePasswordAccountName', 'fsbOnePasswordDisconnectPending'];",
    why: 'the unreleased builds that had the connection wrote these keys, so the cleanup has to name them to remove them',
  },
  {
    file: 'android/app/src/main/java/com/fullselfbrowsing/phone/safety/SensitiveApps.kt',
    text: '"com.onepassword.android",',
    why: 'the phone app knows the 1Password app by its package name, to mark it Sensitive',
  },
  {
    file: 'android/app/src/test/java/com/fullselfbrowsing/phone/safety/AppAccessTest.kt',
    text: '"com.onepassword.android",',
    why: 'the test of that list',
  },
  {
    file: 'android/docs/phone-capabilities.md',
    text: 'Google Authenticator and 1Password',
    why: 'the guide names the apps on that list',
  },
]);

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

function countOf(haystack, needle) {
  return haystack.split(needle).length - 1;
}

function trackedFiles(pathspecs) {
  const out = execFileSync('git', ['ls-files', '-z', '--', ...pathspecs], {
    cwd: ROOT,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  });
  return out.split('\0').filter(Boolean);
}

// Every line of `text` that still matches PATTERN, as "line: text".
function mentions(text) {
  const found = [];
  text.split('\n').forEach((line, index) => {
    if (PATTERN.test(line)) found.push(`${index + 1}: ${line.trim().slice(0, 160)}`);
  });
  return found;
}

function main() {
  const files = trackedFiles(['.', ...NOT_SCANNED.map((excluded) => ':(exclude)' + excluded)]);

  console.log('\n--- the scan reads something ---');
  const uncovered = MUST_COVER.filter((wanted) => !files.some((file) => (wanted.endsWith('/') ? file.startsWith(wanted) : file === wanted)));
  check(uncovered.length === 0, `the scan reaches every path FSB ships, publishes or documents${uncovered.length ? '; not reached: ' + uncovered.join(', ') : ''}`);
  const gone = NOT_SCANNED.filter((excluded) => trackedFiles([excluded]).length === 0);
  check(gone.length === 0, `every path left out is still tracked, so no exclusion outlives its reason${gone.length ? '; none tracked under: ' + gone.join(', ') : ''}`);
  check(files.length > 1000 && !files.some((file) => NOT_SCANNED.some((excluded) => file === excluded || file.startsWith(excluded + '/'))),
    `the scan covers ${files.length} tracked files, none under the paths left out`);
  check(files.includes(SELF), 'this test is tracked, so it is part of what it scans');
  const meant = ['Sign in with 1Password', '@1password/sdk', 'fsbOnePasswordLoggedIn', 'ONEPASSWORD_ACCOUNT', '~/.fsb/onepassword.json'];
  check(meant.every((sample) => PATTERN.test(sample)), 'the pattern finds the product name and its identifier spellings');
  check(!PATTERN.test('password') && !PATTERN.test('one password per site'), 'the pattern leaves ordinary uses of "password" alone');

  console.log('\n--- allowed text is still there, once ---');
  const sources = new Map();
  const missing = [];
  for (const file of files) {
    try {
      const filename = path.join(ROOT, file);
      // Git tracks the link text for Safari's generated Resources directory.
      const source = fs.lstatSync(filename).isSymbolicLink()
        ? fs.readlinkSync(filename)
        : fs.readFileSync(filename, 'utf8');
      sources.set(file, source);
    } catch (error) {
      // Deleted in the working tree but not yet in the index: nothing to read.
      if (error && error.code === 'ENOENT') missing.push(file);
      else throw error;
    }
  }
  for (const entry of ALLOWED) {
    if (entry.wholeFile) {
      check(sources.has(entry.file), `${entry.file} is scanned and allowed whole: ${entry.why}`);
      continue;
    }
    const source = sources.get(entry.file) || '';
    const count = countOf(source, entry.text);
    check(count === 1, `${entry.file} has its allowed text exactly once (found ${count}): ${entry.why}`);
  }

  console.log('\n--- nothing else names 1Password ---');
  const offenders = [];
  for (const [file, original] of sources) {
    const entries = ALLOWED.filter((entry) => entry.file === file);
    if (entries.some((entry) => entry.wholeFile)) continue;
    let text = original.split(OWN_PATH).join('');
    for (const entry of entries) text = text.split(entry.text).join('');
    for (const line of mentions(text)) offenders.push(`${file}:${line}`);
  }
  if (offenders.length) {
    console.error('  Mentions of 1Password outside the allowlist:');
    for (const line of offenders) console.error('    ' + line);
  }
  check(offenders.length === 0, `no scanned file names 1Password outside the allowlist (${offenders.length} found)`);
  if (missing.length) console.log(`  (skipped ${missing.length} tracked files deleted in the working tree: ${missing.join(', ')})`);

  console.log(`\nvault-no-onepassword: ${passed} passed, ${failed} failed`);
  process.exit(failed > 0 ? 1 : 0);
}

try {
  main();
} catch (error) {
  console.error('vault-no-onepassword: crashed:', error && error.stack ? error.stack : error);
  process.exit(1);
}
