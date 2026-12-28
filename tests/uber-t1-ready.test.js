#!/usr/bin/env node
'use strict';

const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');

const ROOT = path.resolve(__dirname, '..');
const handlerPath = path.join(ROOT, 'catalog', 'handlers', 'uber.js');
const extensionHandlerPath = path.join(ROOT, 'extension', 'catalog', 'handlers', 'uber.js');
const readinessPath = path.join(ROOT, 'scripts', 'report-t1-readiness.mjs');
const portContractPath = path.join(ROOT, 'scripts', 'verify-t1-port-contract.mjs');
const catalogPath = path.join(ROOT, 'extension', 'catalog', 'recipe-index.generated.js');
const searchPath = path.join(ROOT, 'extension', 'utils', 'capability-search.js');
const handlers = require(handlerPath);

const READ_SLUGS = [
  'uber.get_current_user',
  'uber.search_locations',
  'uber.get_travel_status',
  'uber.get_membership',
  'uber.get_past_activities',
  'uber.get_enabled_products',
  'uber.get_upcoming_activities',
  'uber.get_product_suggestions'
];

let passed = 0;
let failed = 0;

function check(condition, message) {
  if (condition) {
    passed++;
    console.log('PASS:', message);
  } else {
    failed++;
    console.error('FAIL:', message);
  }
}

function rowBySlug(rows, slug) {
  return rows.find((row) => row && row.slug === slug) || null;
}

(async function main() {
  const src = fs.readFileSync(handlerPath, 'utf8');
  check(fs.existsSync(extensionHandlerPath), 'extension Uber handler mirror exists');
  check(fs.existsSync(extensionHandlerPath) && fs.readFileSync(extensionHandlerPath, 'utf8') === src,
    'extension Uber handler mirror matches catalog handler');
  check(!/chrome\.(scripting|tabs|cookies|webRequest)|\bfetch\s*\(|\bXMLHttpRequest\b|Authorization|Bearer|document\.cookie|localStorage|sessionStorage|window\.location/i.test(src),
    'Uber handler has no direct browser credential, storage, navigation, or network primitive');
  check(READ_SLUGS.every((slug) => handlers[slug]
      && handlers[slug].tier === 'T1a'
      && handlers[slug].origin === 'https://www.uber.com'
      && handlers[slug].sideEffectClass === 'read'
      && typeof handlers[slug].handle === 'function'),
    'Uber read slugs are T1a reads pinned to www.uber.com');
  check(!Object.keys(handlers).some((slug) => slug.indexOf('ubereats.') === 0),
    'Uber rideshare handler does not expose Uber Eats slugs');

  // tests/bound-reads/uber.test.js covers the requests, the results and the refusals of both routes.
  const bound = [];
  const answer = { success: true, status: 200, data: {} };
  const ctx = { origin: 'https://www.uber.com', tabId: 701, executeBoundPageRead: async (...sent) => { bound.push(sent); return answer; } };
  for (const slug of READ_SLUGS) {
    bound.length = 0;
    const out = await handlers[slug].handle({ probe: slug }, ctx);
    check(out === answer && bound.length === 1 && bound[0][1] === 701
        && JSON.stringify(bound[0][0]) === JSON.stringify({ origin: 'https://www.uber.com', namespace: 'uber', action: slug.slice(5), args: { probe: slug } }),
      slug + ' runs one read in the selected www.uber.com tab');
  }

  const unavailableOut = await handlers['uber.get_enabled_products'].handle({}, {});
  check(unavailableOut && unavailableOut.success === false
      && unavailableOut.code === 'RECIPE_DOM_FALLBACK_PENDING',
    'Uber reads fail closed when the selected-page read is unavailable');

  const searchSrc = fs.readFileSync(searchPath, 'utf8');
  check(READ_SLUGS.every((slug) => searchSrc.indexOf("'" + slug + "': true") !== -1),
    'capability search labels all Uber read slugs t1-ready');

  const catalog = require(catalogPath);
  const readinessMod = await import(pathToFileURL(readinessPath).href);
  const report = readinessMod.reportReadiness(catalog);
  const rows = READ_SLUGS.map((slug) => rowBySlug(report.rows, slug));
  check(rows.every((row) => row
      && row.readiness === 't1-ready'
      && row.resolvedTier === 'T1a'
      && row.proof === 'handler'
      && row.originClass === 'sensitive'
      && row.routeFeasibility === 'same-site-subdomain-proven'),
    'readiness report marks Uber reads as sensitive same-site T1 handler rows');

  const portMod = await import(pathToFileURL(portContractPath).href);
  const portResult = await portMod.validateCurrentT1PortGate(catalog, { report, rows });
  check(portResult.failures.length === 0,
    'targeted Uber T1 port-contract validation passes' +
    (portResult.failures.length ? ': ' + portResult.failures.join(' | ') : ''));

  console.log('Uber handler checks: ' + passed + ' passed, ' + failed + ' failed');
  if (failed) process.exit(1);
})().catch((err) => {
  console.error(err && err.stack ? err.stack : err);
  process.exit(1);
});
