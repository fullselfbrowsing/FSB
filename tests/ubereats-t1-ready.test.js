#!/usr/bin/env node
'use strict';

const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const handlerPath = path.join(ROOT, 'catalog', 'handlers', 'ubereats.js');
const extensionHandlerPath = path.join(ROOT, 'extension', 'catalog', 'handlers', 'ubereats.js');
const handlers = require(handlerPath);

const READ_SLUGS = [
  'ubereats.list_restaurants',
  'ubereats.get_menu',
  'ubereats.list_orders'
];

const GUARDED_SLUGS = [
  'ubereats.place_order',
  'ubereats.cancel_order'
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

(async function main() {
  const src = fs.readFileSync(handlerPath, 'utf8');
  check(fs.existsSync(extensionHandlerPath), 'extension Uber Eats handler mirror exists');
  check(fs.existsSync(extensionHandlerPath) && fs.readFileSync(extensionHandlerPath, 'utf8') === src,
    'extension Uber Eats handler mirror matches catalog handler');
  check(!/chrome\.(scripting|tabs|cookies|webRequest)|\bfetch\s*\(|\bXMLHttpRequest\b|Authorization|Bearer|document\.cookie|localStorage|sessionStorage|window\.location/i.test(src),
    'Uber Eats handler has no direct browser credential, storage, navigation, or network primitive');
  check(READ_SLUGS.every((slug) => handlers[slug]
      && handlers[slug].tier === 'T1a'
      && handlers[slug].origin === 'https://www.ubereats.com'
      && handlers[slug].sideEffectClass === 'read'
      && typeof handlers[slug].handle === 'function'),
    'Uber Eats read slugs are T1a reads pinned to www.ubereats.com');
  check(handlers['ubereats.place_order']
      && handlers['ubereats.place_order'].sideEffectClass === 'write'
      && handlers['ubereats.cancel_order']
      && handlers['ubereats.cancel_order'].sideEffectClass === 'destructive',
    'Uber Eats mutation slugs are guarded T1a write/destructive handlers');

  for (const slug of READ_SLUGS) {
    const reads = [];
    let otherCalls = 0;
    const answer = { success: true, status: 200, data: {} };
    const args = { fixture: slug };
    const out = await handlers[slug].handle(args, {
      origin: 'https://www.ubereats.com',
      tabId: 9,
      async executeBoundSpec() { otherCalls++; },
      async executeBoundPageRead(request, tabId) { reads.push([request, tabId]); return answer; },
    });
    check(handlers[slug].executionAvailable !== false && out === answer && otherCalls === 0
      && JSON.stringify(reads) === JSON.stringify([[{
        origin: 'https://www.ubereats.com', namespace: 'ubereats', action: slug.split('.')[1], args
      }, 9]]),
      slug + ' hands the read to the reviewed page contract and to nothing else');
    check(handlers[slug].boundRead.requests.length > 0 && handlers[slug].boundRead.requests.every((rule) =>
      rule.method === 'POST' && rule.origin === 'https://www.ubereats.com' && /^\/_p\/api\/get[A-Za-z]+V1$/.test(rule.path)),
      slug + ' may only call the getter endpoints of the Uber Eats site');
  }

  const guardedCalls = [];
  const guardedCtx = { async executeBoundSpec() { guardedCalls.push('executeBoundSpec'); } };
  const placeOrder = await handlers['ubereats.place_order'].handle({
    restaurant_id: 'store-1',
    items: [{ item_id: 'item-1', quantity: 1 }],
    delivery_address: '123 Market St'
  }, guardedCtx);
  const cancelOrder = await handlers['ubereats.cancel_order'].handle({ order_id: 'order-1' }, guardedCtx);
  check(GUARDED_SLUGS.every((slug) => handlers[slug].tier === 'T1a'
      && handlers[slug].origin === 'https://www.ubereats.com'
      && typeof handlers[slug].handle === 'function'),
    'Uber Eats guarded slugs are registered as T1a handlers');
  check(placeOrder && placeOrder.success === false
      && placeOrder.code === 'RECIPE_DOM_FALLBACK_PENDING'
      && placeOrder.errorCode === placeOrder.code
      && placeOrder.error === placeOrder.code
      && placeOrder.fellBackToDom === true
      && cancelOrder && cancelOrder.success === false
      && cancelOrder.code === 'RECIPE_DOM_FALLBACK_PENDING'
      && cancelOrder.errorCode === cancelOrder.code
      && cancelOrder.error === cancelOrder.code
      && cancelOrder.fellBackToDom === true,
    'Uber Eats guarded writes return typed fail-closed fallback results');
  check(guardedCalls.length === 0,
    'Uber Eats guarded writes never call executeBoundSpec without live mutation evidence');

  console.log('Uber Eats handler checks: ' + passed + ' passed, ' + failed + ' failed');
  if (failed) process.exit(1);
})().catch((err) => {
  console.error(err && err.stack ? err.stack : err);
  process.exit(1);
});
