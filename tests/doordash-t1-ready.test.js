#!/usr/bin/env node
'use strict';

const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const handlerPath = path.join(ROOT, 'catalog', 'handlers', 'doordash.js');
const extensionHandlerPath = path.join(ROOT, 'extension', 'catalog', 'handlers', 'doordash.js');
const descriptorsDir = path.join(ROOT, 'catalog', 'descriptors');
const handlers = require(handlerPath);

const READ_SLUGS = [
  'doordash.get_current_user',
  'doordash.list_addresses',
  'doordash.list_orders',
  'doordash.get_order',
  'doordash.list_payment_methods',
  'doordash.get_notifications'
];

const MUTATION_SLUGS = [
  'doordash.bookmark_store',
  'doordash.mark_notifications_read',
  'doordash.unbookmark_store',
  'doordash.update_default_address',
  'doordash.update_profile'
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

function readJson(file) {
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

function descriptorForSlug(slug) {
  return readJson(path.join(descriptorsDir, 'opentabs__' + slug.replace('.', '__') + '.json'));
}

async function main() {
  const src = fs.readFileSync(handlerPath, 'utf8');
  check(fs.existsSync(extensionHandlerPath), 'extension DoorDash handler mirror exists');
  check(fs.existsSync(extensionHandlerPath) && fs.readFileSync(extensionHandlerPath, 'utf8') === src,
    'extension DoorDash handler mirror matches catalog handler');
  check(READ_SLUGS.every((slug) => handlers[slug] && handlers[slug].tier === 'T1a'
    && handlers[slug].origin === 'https://www.doordash.com'
    && handlers[slug].sideEffectClass === 'read'
    && typeof handlers[slug].handle === 'function'),
    'DoorDash promoted slugs are T1a read handlers pinned to www.doordash.com');
  check(MUTATION_SLUGS.every((slug) => !handlers[slug]),
    'DoorDash mutation slugs remain outside the T1 handler');
  check(!/chrome\.(scripting|tabs|cookies|webRequest)|\bfetch\s*\(|\bXMLHttpRequest\b|Authorization|Bearer|document\.cookie|localStorage|sessionStorage/i.test(src),
    'DoorDash handler has no direct browser credential, storage, or network primitive');
  check(READ_SLUGS.every((slug) => descriptorForSlug(slug).backing === 'handler'),
    'DoorDash promoted descriptors are handler-backed');
  check(MUTATION_SLUGS.every((slug) => descriptorForSlug(slug).backing !== 'handler'),
    'DoorDash mutation descriptors are not handler-backed');

  // tests/bound-reads/doordash.test.js covers the page requests, refusals and projections.
  for (const slug of READ_SLUGS) {
    const calls = [];
    const pageResult = { success: true, status: 200, data: { fixture: slug } };
    const args = { fixture: slug };
    const out = await handlers[slug].handle(args, {
      origin: 'https://www.doordash.com',
      tabId: 101,
      async executeBoundSpec(spec) { calls.push({ spec }); },
      async executeBoundPageRead(request, tabId) {
        calls.push({ request, tabId });
        return pageResult;
      }
    });
    check(out === pageResult && JSON.stringify(calls) === JSON.stringify([{
      request: { origin: 'https://www.doordash.com', namespace: 'doordash', action: slug.slice('doordash.'.length), args },
      tabId: 101
    }]), slug + ' delegates once to its page-bound read and returns the result unchanged');
    const requests = handlers[slug].boundRead.requests;
    check(requests.length <= 2 && requests[0].path === '/graphql/consumer'
      && requests.every((rule) => rule.method === 'POST' && rule.origin === 'https://www.doordash.com'
        && rule.graphql.length === 1 && rule.path === '/graphql/' + rule.graphql[0]
        && JSON.stringify(rule.query) === JSON.stringify({ operation: rule.graphql })),
      slug + ' may send only the session query and its own named query');
  }
}

main().then(() => {
  console.log('passed:', passed, 'failed:', failed);
  process.exit(failed ? 1 : 0);
}, (err) => {
  console.error(err && err.stack || err);
  process.exit(1);
});
