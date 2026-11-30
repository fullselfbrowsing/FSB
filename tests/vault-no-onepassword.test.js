'use strict';

/**
 * FSB keeps logins, one-time codes and cards in its own vault, built into
 * the extension. The 1Password connection that came before it never
 * reached a release and has been removed; this test keeps its name out of
 * everything FSB ships, documents or tests.
 *
 *   1. No tracked file under SCANNED_PATHS matches /1password|onepassword/i,
 *      apart from the text ALLOWED lists.
 *   2. Each allowed text is still in its file exactly once, so the list
 *      cannot outlive the text it covers or quietly cover a second copy.
 *   3. The scan reads something: git lists tracked files under every
 *      scanned path, and the pattern finds the spellings it is meant for.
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

// Everything FSB ships, documents or tests. Only files git tracks are read,
// so an mcp/build or node_modules left over from an older local build does
// not count, and neither does a scratch file nobody committed.
const SCANNED_PATHS = Object.freeze([
  'extension/', // the extension, its README and its eight locale catalogs
  'mcp/src/',
  'mcp/build/', // the build files git tracks; the rest of build/ is generated
  'mcp/ai/',
  'mcp/README.md',
  'mcp/CHANGELOG.md',
  'mcp/package.json', // the dependency lists the server is published with
  'mcp/package-lock.json',
  'mcp/server.json',
  'skills/',
  'plugins/', // the Grok plugin carries its own copy of the FSB skill
  'design-system/',
  'showcase/angular/src/', // the site's pages and its xlf catalogs
  'showcase/angular/scripts/', // the llms sources and the site's checks
  'showcase/angular/public/', // the llms files built from those sources
  'store-assets/',
  'docs/',
  'scripts/', // the copy and translation checks, and their protected names
  'tests/',
  'README.md',
  'DESIGN.md',
  'CHANGELOG.md',
  'package.json',
  'package-lock.json',
]);

// Not scanned, on purpose:
// - .planning/ is the record of how FSB was built, including the 1Password
//   work the vault replaced. It is history, not product text.
// - The benchmark data (mind2web/), the site capability descriptors
//   (catalog/) and the vendored site plugins (vendor/) may name 1Password
//   as a website or a product, which says nothing about FSB's vault.
//
// CHANGELOG.md and mcp/CHANGELOG.md are scanned whole, with nothing allowed.
// The connection never reached a release, so no released entry names it,
// and the entries for the release in development describe the built-in
// vault without naming what it replaced.

// The test's own name, which the test chain (package.json), the chain's
// contract (tests/delegation-phase-contract.test.js) and comments that
// point here have to spell. It is removed from every file before the scan.
const OWN_NAME = 'vault-no-onepassword';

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
    text: "// FSB's 1Password connection was never released; the builds that had it",
    why: 'the comment says whose storage keys the one-time cleanup removes',
  },
  {
    file: 'extension/background.js',
    text: "const RETIRED_SIGN_IN_STORAGE_KEYS = ['fsbOnePasswordLoggedIn', 'fsbOnePasswordAccountName', 'fsbOnePasswordDisconnectPending'];",
    why: 'the unreleased builds that had the connection wrote these keys, so the cleanup has to name them to remove them',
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

function trackedFiles() {
  const out = execFileSync('git', ['ls-files', '-z', '--', ...SCANNED_PATHS], {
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
  const files = trackedFiles();

  console.log('\n--- the scan reads something ---');
  const empty = SCANNED_PATHS.filter((scanned) => !files.some((file) => (scanned.endsWith('/') ? file.startsWith(scanned) : file === scanned)));
  check(empty.length === 0, `git tracks files under every scanned path${empty.length ? '; nothing under: ' + empty.join(', ') : ''}`);
  check(files.length > 1000, `the scan covers ${files.length} tracked files`);
  check(files.includes(SELF), 'this test is tracked, so it is part of what it scans');
  const meant = ['Sign in with 1Password', '@1password/sdk', 'fsbOnePasswordLoggedIn', 'ONEPASSWORD_ACCOUNT', '~/.fsb/onepassword.json'];
  check(meant.every((sample) => PATTERN.test(sample)), 'the pattern finds the product name and its identifier spellings');
  check(!PATTERN.test('password') && !PATTERN.test('one password per site'), 'the pattern leaves ordinary uses of "password" alone');

  console.log('\n--- allowed text is still there, once ---');
  const sources = new Map();
  const missing = [];
  for (const file of files) {
    try {
      sources.set(file, fs.readFileSync(path.join(ROOT, file), 'utf8'));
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
    let text = original.split(OWN_NAME).join('');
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
