#!/usr/bin/env node
'use strict';

const fs = require('node:fs');
const path = require('node:path');

const REPO_ROOT = path.resolve(__dirname, '..');
const HANDLER_PATH = path.join(REPO_ROOT, 'catalog', 'handlers', 'etsy.js');
const EXT_HANDLER_PATH = path.join(REPO_ROOT, 'extension', 'catalog', 'handlers', 'etsy.js');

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

function readSource(file) {
  return fs.readFileSync(file, 'utf8');
}

(async function main() {
  console.log('--- Etsy T1 head-handler proof ---');

  check(fs.existsSync(HANDLER_PATH), 'catalog/handlers/etsy.js exists');
  check(fs.existsSync(EXT_HANDLER_PATH), 'extension/catalog/handlers/etsy.js exists');
  const etsy = require(HANDLER_PATH);
  const src = readSource(HANDLER_PATH);

  check(fs.existsSync(EXT_HANDLER_PATH) && readSource(EXT_HANDLER_PATH) === src,
    'extension Etsy handler matches catalog handler byte-for-byte');
  check(!/\bfetch\s*\(|\bnew\s+XMLHttpRequest\b|\bXMLHttpRequest\s*\(|chrome\.(?:scripting|tabs|cookies|webRequest)/.test(src),
    'etsy.js performs no direct network or privileged browser API calls');
  check(!/document\.cookie|localStorage|sessionStorage|Authorization|Bearer|window\.location|document\.querySelector/i.test(src),
    'etsy.js reads no cookies, storage, credential headers, DOM selectors, or navigation globals');

  const readSlugs = ['etsy.search_listings', 'etsy.get_listing', 'etsy.list_orders'];
  const writeSlugs = ['etsy.add_to_cart', 'etsy.checkout'];
  check(readSlugs.every((slug) => etsy[slug]
      && etsy[slug].tier === 'T1a'
      && etsy[slug].origin === 'https://www.etsy.com'
      && etsy[slug].sideEffectClass === 'read'
      && typeof etsy[slug].handle === 'function'),
    'Etsy read slugs are registered as T1a reads pinned to www.etsy.com');
  check(writeSlugs.every((slug) => etsy[slug]
      && etsy[slug].tier === 'T1a'
      && etsy[slug].origin === 'https://www.etsy.com'
      && etsy[slug].sideEffectClass === 'write'
      && typeof etsy[slug].handle === 'function'),
    'Etsy cart and checkout slugs are registered as guarded T1a writes');

  for (const slug of ['etsy.search_listings', 'etsy.get_listing']) {
    const calls = [];
    const answer = { success: true, data: {} };
    const out = await etsy[slug].handle({ fixture: true }, { origin: 'https://www.etsy.com', tabId: 7,
      async executeBoundPageRead(...args) { calls.push(args); return answer; } });
    check(etsy[slug].executionAvailable === undefined && out === answer && JSON.stringify(calls) === JSON.stringify([[
      { origin: 'https://www.etsy.com', namespace: 'etsy', action: slug.slice(5), args: { fixture: true } }, 7]]),
      slug + ' hands its request to the bound page read');
    check(etsy[slug].boundRead.requests.every((rule) => rule.method === 'GET' && rule.origin === 'https://www.etsy.com'
        && /^(?:\/\*)?\/(?:search|listing)(?:\/|$)/.test(rule.path)),
      slug + ' can only request Etsy search and listing pages');
  }

  let transportCalls = 0;
  const orders = await etsy['etsy.list_orders'].handle({}, {
    async executeBoundSpec() { transportCalls++; },
    async executeBoundPageRead() { transportCalls++; },
  });
  check(etsy['etsy.list_orders'].executionAvailable === false && transportCalls === 0
    && orders && orders.code === 'RECIPE_DOM_FALLBACK_PENDING' && orders.reason === 'etsy-read-transport-unconfirmed',
    'etsy.list_orders does not request an unsupported endpoint');

  const guardedCalls = [];
  const guardedCtx = { async executeBoundSpec() { guardedCalls.push('executeBoundSpec'); } };
  const addToCart = await etsy['etsy.add_to_cart'].handle({ listing_id: '123', quantity: 1 }, guardedCtx);
  const checkout = await etsy['etsy.checkout'].handle({ shipping_address: '123 Main St' }, guardedCtx);
  check(addToCart && addToCart.success === false
      && addToCart.code === 'RECIPE_DOM_FALLBACK_PENDING'
      && addToCart.errorCode === addToCart.code
      && addToCart.error === addToCart.code
      && addToCart.fellBackToDom === true
      && addToCart.reason === 'unverified-etsy-add-to-cart-mutation',
    'etsy.add_to_cart returns a typed guarded fail-closed result');
  check(checkout && checkout.success === false
      && checkout.code === 'RECIPE_DOM_FALLBACK_PENDING'
      && checkout.errorCode === checkout.code
      && checkout.error === checkout.code
      && checkout.fellBackToDom === true
      && checkout.reason === 'unverified-etsy-checkout-payment-mutation',
    'etsy.checkout returns a typed guarded fail-closed result');
  check(guardedCalls.length === 0,
    'Etsy guarded writes never call executeBoundSpec without live mutation evidence');

  console.log(`Etsy handler checks: ${passed} passed, ${failed} failed`);
  if (failed) process.exit(1);
})().catch((err) => {
  console.error(err && err.stack ? err.stack : err);
  process.exit(1);
});
