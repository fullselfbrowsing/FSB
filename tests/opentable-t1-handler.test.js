#!/usr/bin/env node
'use strict';

/**
 * OpenTable T1 head proof.
 *
 * Run: node tests/opentable-t1-handler.test.js
 */

const fs = require('fs');
const path = require('path');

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

function makeCtx(options) {
  const calls = [];
  const opts = options || {};
  return {
    calls,
    ctx: {
      origin: 'https://www.opentable.com',
      tabId: 77,
      async executeBoundSpec(spec, tabId) {
        calls.push({ spec, tabId });
        if (Object.prototype.hasOwnProperty.call(opts, 'data')) {
          return { success: true, status: 200, data: opts.data };
        }
        const url = spec && spec.url ? spec.url : '';
        if (url.indexOf('/v1/restaurants/search') !== -1) {
          return {
            success: true,
            status: 200,
            data: {
              restaurants: [{
                id: 'rest-1',
                name: 'River House',
                neighborhood: 'Louisville',
                cuisine: 'Seafood',
                rating: 4.7,
                slots: ['18:00', '18:30']
              }]
            }
          };
        }
        if (url.indexOf('/v1/restaurants/rest-1') !== -1) {
          return {
            success: true,
            status: 200,
            data: {
              restaurant: {
                id: 'rest-1',
                name: 'River House',
                slots: [{ time: '19:00' }]
              }
            }
          };
        }
        if (url.indexOf('/v1/reservations') !== -1) {
          return {
            success: true,
            status: 200,
            data: {
              reservations: [{
                id: 'res-1',
                status: 'upcoming',
                restaurant_id: 'rest-1',
                restaurant_name: 'River House',
                date: '2026-07-10',
                time: '19:00',
                party_size: 2
              }]
            }
          };
        }
        return { success: true, status: 200, data: {} };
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
    let transportCalls = 0;
    const out = await ot[slug].handle({}, {
      async executeBoundSpec() { transportCalls++; },
      async executeBoundPageRead() { transportCalls++; },
    });
    check(ot[slug].executionAvailable === false && transportCalls === 0
      && out && out.code === 'RECIPE_DOM_FALLBACK_PENDING' && out.reason === 'opentable-read-transport-unconfirmed',
      slug + ' does not request an unsupported endpoint');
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
