#!/usr/bin/env node
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const ROOT = path.resolve(__dirname, '..');
const HANDLER_PATH = path.join(ROOT, 'catalog', 'handlers', 'linkedin.js');
const EXT_HANDLER_PATH = path.join(ROOT, 'extension', 'catalog', 'handlers', 'linkedin.js');
const FETCH_PATH = path.join(ROOT, 'extension', 'utils', 'capability-fetch.js');
const CATALOG_PATH = path.join(ROOT, 'extension', 'utils', 'capability-catalog.js');
const INDEX_PATH = path.join(ROOT, 'extension', 'catalog', 'recipe-index.generated.js');
const REPORT_PATH = path.join(ROOT, 'scripts', 'report-t1-readiness.mjs');
const EVIDENCE_PATH = path.join(ROOT, 'catalog', 'write-activation-evidence.json');
const DESCRIPTORS_DIR = path.join(ROOT, 'catalog', 'descriptors');

const ORIGIN = 'https://www.linkedin.com';
const READ_SLUGS = [
  'linkedin.get_current_user',
  'linkedin.get_user_profile',
  'linkedin.list_conversations',
  'linkedin.get_conversation_messages',
  'linkedin.get_mailbox_counts',
];
const GUARDED_SLUGS = ['linkedin.send_message'];
const ALL_SLUGS = READ_SLUGS.concat(GUARDED_SLUGS);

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

function freshRequire(filePath) {
  delete require.cache[require.resolve(filePath)];
  return require(filePath);
}

function descriptorFor(slug) {
  return JSON.parse(fs.readFileSync(path.join(
    DESCRIPTORS_DIR,
    'opentabs__' + slug.replace('.', '__') + '.json'
  ), 'utf8'));
}

function bySlug(rows, slug) {
  return rows.find((row) => row && row.slug === slug) || null;
}

async function testStaticShape(handlers) {
  check(fs.existsSync(HANDLER_PATH), 'catalog LinkedIn handler exists');
  check(fs.existsSync(EXT_HANDLER_PATH), 'extension LinkedIn handler exists');

  const src = fs.readFileSync(HANDLER_PATH, 'utf8');
  const extSrc = fs.existsSync(EXT_HANDLER_PATH) ? fs.readFileSync(EXT_HANDLER_PATH, 'utf8') : '';
  check(src === extSrc, 'extension LinkedIn handler mirror matches catalog handler');
  check(Object.keys(handlers).sort().join(',') === ALL_SLUGS.slice().sort().join(','),
    'LinkedIn handler exports all six descriptor slugs');
  check(!/\bfetch\s*\(/.test(src), 'handler does not issue direct network calls');
  check(!/\bchrome\.(tabs|scripting|cookies|webRequest)\b/.test(src),
    'handler does not call privileged chrome APIs');
  check(!/\bnew\s+XMLHttpRequest\b|\bXMLHttpRequest\s*\(/.test(src),
    'handler does not construct XHR requests');
  check(!/\beval\s*\(/.test(src), 'handler does not use dynamic eval');

  const fetchSrc = fs.readFileSync(FETCH_PATH, 'utf8');
  check(/stripQuotes\s*===\s*true/.test(fetchSrc) && /replace\(/.test(fetchSrc),
    'capability fetcher supports quote-stripping cookie CSRF tokens');

  for (const slug of ALL_SLUGS) {
    const entry = handlers[slug];
    const desc = descriptorFor(slug);
    check(entry && entry.tier === 'T1a', slug + ' is T1a');
    check(entry && entry.origin === ORIGIN, slug + ' pins www.linkedin.com origin');
    check(entry && entry.params && entry.params.additionalProperties === false,
      slug + ' has a closed params schema');
    check(desc.backing === 'handler', slug + ' descriptor is handler-backed');
    check(entry && entry.sideEffectClass === desc.sideEffectClass,
      slug + ' sideEffectClass matches descriptor');
  }
}

async function testFetcherStripQuotes() {
  const fetchMod = freshRequire(FETCH_PATH);
  const priorDocument = global.document;
  const priorFetch = global.fetch;
  let captured = null;

  try {
    global.document = {
      cookie: 'JSESSIONID=%22ajax%3A123%22; li_at=redacted',
      querySelector() { return null; },
    };
    global.fetch = async function fetchStub(url, init) {
      captured = { url, init };
      return {
        ok: true,
        status: 200,
        url,
        type: 'basic',
        async text() { return '{"ok":true}'; },
      };
    };

    const out = await fetchMod.capabilityFetchInPage({
      url: ORIGIN + '/voyager/api/me',
      method: 'GET',
      headers: { Accept: 'application/json' },
      authStrategy: 'same-origin-cookie',
      csrfSource: {
        from: 'cookie',
        selector: 'JSESSIONID',
        header: 'csrf-token',
        stripQuotes: true,
      },
    });

    check(out && out.ok === true
        && captured
        && captured.init
        && captured.init.headers
        && captured.init.headers['csrf-token'] === 'ajax:123',
      'capabilityFetchInPage strips LinkedIn JSESSIONID quotes before setting csrf-token');
  } finally {
    if (priorDocument === undefined) delete global.document;
    else global.document = priorDocument;
    if (priorFetch === undefined) delete global.fetch;
    else global.fetch = priorFetch;
  }
}

// tests/bound-reads/linkedin.test.js checks what each read sends, returns and refuses.
async function testReads(handlers) {
  const args = {
    'linkedin.get_user_profile': { public_identifier: 'grace-hopper' },
    'linkedin.get_conversation_messages': { conversation_urn: 'urn:li:msg_conversation:(urn:li:fsd_profile:ACoAda,2-test)' },
  };
  for (const slug of READ_SLUGS) {
    const calls = [];
    const answer = { success: false, code: 'FIXTURE' };
    const out = await handlers[slug].handle(args[slug] || {}, {
      tabId: 318,
      origin: ORIGIN,
      async executeBoundSpec() { calls.push('spec'); },
      async executeBoundPageRead(...call) { calls.push(call); return answer; },
    });
    check(out === answer && JSON.stringify(calls) === JSON.stringify([[{
      origin: ORIGIN, namespace: 'linkedin', action: slug.slice('linkedin.'.length), args: args[slug] || {},
    }, 318]]), slug + ' makes one page-bound read and returns its answer');
    const requests = handlers[slug].boundRead.requests;
    check(requests.every((rule) => rule.method === 'GET' && rule.origin === ORIGIN
        && (rule.path === '/voyager/api/me' || (rule.query && (rule.query.queryId || rule.query.decorationId)))),
      slug + ' declares only same-origin GET requests with pinned queries');
  }
}

async function testFailClosedPaths(handlers) {
  const calls = [];
  const guarded = await handlers['linkedin.send_message'].handle({
    conversation_urn: 'urn:li:msg_conversation:(urn:li:fsd_profile:ACoAda,1)',
    text: 'Hello',
  }, {
    async executeBoundSpec() { calls.push('spec'); },
    async executeBoundPageRead() { calls.push('page'); },
  });
  check(calls.length === 0
      && guarded && guarded.success === false
      && guarded.code === 'RECIPE_DOM_FALLBACK_PENDING'
      && guarded.errorCode === guarded.code
      && guarded.error === guarded.code
      && guarded.reason === 'unverified-linkedin-send-message-mutation'
      && guarded.fellBackToDom === true,
    'linkedin.send_message is guarded fail-closed and calls no executor');
}

async function testReadiness() {
  delete global.FsbRecipeIndex;
  delete global.FsbCapabilityCatalog;
  delete global.FsbHandlerLinkedin;

  const catalog = freshRequire(INDEX_PATH);
  global.FsbRecipeIndex = catalog;
  const Catalog = freshRequire(CATALOG_PATH);
  freshRequire(EXT_HANDLER_PATH);
  if (typeof Catalog.seedHeadHandlers === 'function') Catalog.seedHeadHandlers();

  const readResolved = Catalog.resolve('linkedin.get_current_user', ORIGIN);
  const guardedResolved = Catalog.resolve('linkedin.send_message', ORIGIN);
  check(readResolved && readResolved.tier === 'T1b'
      && readResolved.recipe.pageRead.action === 'get_current_user'
      && typeof readResolved.legacyHandler.handler.handle === 'function',
    'resolver selects the bundled recipe for linkedin.get_current_user and keeps its rollback handler');
  check(guardedResolved && guardedResolved.tier === 'T1a'
      && guardedResolved.descriptor
      && guardedResolved.descriptor.sideEffectClass === 'write',
    'resolver upgrades linkedin.send_message while preserving write classification');

  const reportMod = await import(pathToFileURL(REPORT_PATH).href);
  const report = reportMod.reportReadiness(catalog);
  for (const slug of READ_SLUGS) {
    const row = bySlug(report.rows, slug);
    check(row && row.readiness === 't1-ready'
        && row.resolvedTier === 'T1b'
        && row.hasRecipeProof === true,
      slug + ' reports t1-ready with recipe proof');
  }
  for (const slug of GUARDED_SLUGS) {
    const row = bySlug(report.rows, slug);
    check(row && row.readiness === 't1-guarded-fail-closed'
        && row.resolvedTier === 'T1a'
        && row.proof === 'handler',
      slug + ' reports guarded fail-closed with handler proof');
  }

  const evidence = JSON.parse(fs.readFileSync(EVIDENCE_PATH, 'utf8'));
  const guardedSet = new Set((evidence.guardedWrites || []).map((row) => row.slug));
  check(guardedSet.has('linkedin.send_message'),
    'write activation evidence includes linkedin.send_message');
}

(async function run() {
  console.log('--- LinkedIn T1 readiness proof ---');

  const handlers = freshRequire(HANDLER_PATH);
  await testStaticShape(handlers);
  await testFetcherStripQuotes();
  await testReads(handlers);
  await testFailClosedPaths(handlers);
  await testReadiness();

  console.log('\nlinkedin-t1-ready: ' + passed + ' passed, ' + failed + ' failed');
  process.exit(failed > 0 ? 1 : 0);
})().catch((err) => {
  console.error('  FAIL: linkedin test threw:', err && err.stack ? err.stack : err);
  process.exit(1);
});
