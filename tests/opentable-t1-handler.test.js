#!/usr/bin/env node
'use strict';

/**
 * OpenTable T1 head proof.
 *
 * Run: node tests/opentable-t1-handler.test.js
 */

const fs = require('fs');
const path = require('path');

const FsbCapabilityBoundRead = require('../extension/utils/capability-bound-read.js');

const REPO_ROOT = path.resolve(__dirname, '..');
const HANDLER_PATH = path.join(REPO_ROOT, 'catalog', 'handlers', 'opentable.js');
const EXT_HANDLER_PATH = path.join(REPO_ROOT, 'extension', 'catalog', 'handlers', 'opentable.js');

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

function makeCtx() {
  const calls = [];
  return {
    calls,
    ctx: {
      origin: 'https://www.opentable.com',
      tabId: 77,
      async executeBoundSpec(spec, tabId) {
        calls.push({ spec, tabId });
        return { success: true, status: 200, data: {} };
      },
      async executeBoundPageRead(request, tabId) {
        calls.push({ request, tabId });
        return { success: true, status: 200, data: { fixture: request.action } };
      }
    }
  };
}

(async function run() {
  console.log('--- OpenTable T1 handler proof ---');

  check(fs.existsSync(HANDLER_PATH), 'catalog/handlers/opentable.js exists');
  check(fs.existsSync(EXT_HANDLER_PATH), 'extension/catalog/handlers/opentable.js exists');
  if (!fs.existsSync(HANDLER_PATH)) {
    console.log('\nopentable-t1-handler: ' + passed + ' passed, ' + failed + ' failed');
    process.exit(1);
  }

  const src = fs.readFileSync(HANDLER_PATH, 'utf8');
  const extSrc = fs.existsSync(EXT_HANDLER_PATH) ? fs.readFileSync(EXT_HANDLER_PATH, 'utf8') : '';
  const ot = require(HANDLER_PATH);

  check(extSrc === src, 'extension OpenTable handler matches catalog handler byte-for-byte');

  const readSlugs = [
    'opentable.search_restaurants',
    'opentable.get_restaurant',
    'opentable.list_reservations'
  ];
  const guardedSlugs = [
    'opentable.reserve_table',
    'opentable.cancel_reservation'
  ];

  check(readSlugs.every(function(slug) {
    return ot[slug] && ot[slug].tier === 'T1a'
      && ot[slug].sideEffectClass === 'read'
      && ot[slug].origin === 'https://www.opentable.com'
      && ot[slug].params
      && typeof ot[slug].handle === 'function';
  }), 'OpenTable read slugs are T1a entries pinned to www.opentable.com');

  check(guardedSlugs.every(function(slug) {
    return ot[slug] && ot[slug].tier === 'T1a'
      && (ot[slug].sideEffectClass === 'write' || ot[slug].sideEffectClass === 'destructive')
      && ot[slug].origin === 'https://www.opentable.com'
      && ot[slug].params
      && typeof ot[slug].handle === 'function';
  }), 'OpenTable reservation mutations are registered as guarded T1a entries');

  check(!/chrome\.(scripting|tabs)|\bfetch\s*\(|\bXMLHttpRequest\s*\(/.test(src),
    'opentable.js contains no Chrome tab/scripting API or direct network primitive');
  check(!/Authorization|Bearer|getAuth|getCookie|document\.cookie|localStorage|sessionStorage/i.test(src),
    'opentable.js contains no credential scraping or injected auth header path');
  check(!/console\.\w+\([^)]*\b(token|secret|cookie|csrf|authorization|bearer|session)\b/i.test(src),
    'opentable.js does not console-log secret-bearing identifiers');

  for (const slug of readSlugs) {
    const read = makeCtx();
    const action = slug.slice('opentable.'.length);
    const args = { fixture: action };
    const out = await ot[slug].handle(args, read.ctx);
    check(ot[slug].executionAvailable === undefined && JSON.stringify(read.calls) === JSON.stringify([{
      request: { origin: 'https://www.opentable.com', namespace: 'opentable', action, args }, tabId: 77
    }]) && out.success === true && out.data.fixture === action, slug + ' makes one read in the selected page');
    check(FsbCapabilityBoundRead.contractProblems(ot[slug]).length === 0
      && ot[slug].boundRead.requests.every(rule => rule.origin === 'https://www.opentable.com'
        && (rule.method === 'GET' || String(rule.graphql) === 'RestaurantsAvailability')),
      slug + ' declares only OpenTable pages and the availability query');
  }

  const reserve = makeCtx();
  const reserveOut = await ot['opentable.reserve_table'].handle({
    restaurant_id: 'rest-1',
    date: '2026-07-10',
    time: '19:00',
    party_size: 2
  }, reserve.ctx);
  const cancel = makeCtx();
  const cancelOut = await ot['opentable.cancel_reservation'].handle({
    reservation_id: 'res-1'
  }, cancel.ctx);
  check(reserve.calls.length === 0 && cancel.calls.length === 0
    && reserveOut && reserveOut.success === false
    && reserveOut.code === 'RECIPE_DOM_FALLBACK_PENDING'
    && reserveOut.errorCode === 'RECIPE_DOM_FALLBACK_PENDING'
    && reserveOut.error === 'RECIPE_DOM_FALLBACK_PENDING'
    && reserveOut.fellBackToDom === true
    && cancelOut && cancelOut.success === false
    && cancelOut.code === 'RECIPE_DOM_FALLBACK_PENDING'
    && cancelOut.fellBackToDom === true,
    'OpenTable reservation mutations are guarded fail-closed and call no executor');

  console.log('\nopentable-t1-handler: ' + passed + ' passed, ' + failed + ' failed');
  process.exit(failed > 0 ? 1 : 0);
})().catch(function(err) {
  console.error('  FAIL: opentable-t1-handler threw:', err && err.stack ? err.stack : err);
  process.exit(1);
});
