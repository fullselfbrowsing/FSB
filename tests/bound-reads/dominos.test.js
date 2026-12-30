'use strict';

const assert = require('node:assert/strict');
const { test } = require('node:test');
const { createBoundReadPage } = require('../helpers/bound-read-harness.js');

const origin = 'https://www.dominos.com';
const slug = 'dominos.get_deal';
const cart = '11111111-2222-4333-8444-555555555555';
const args = { deal_code: '9999', store_id: '4321', cart_id: cart };
const cookies = 'serviceMethod=CARRYOUT; storeId=4321; cartId=' + cart + '; cartHash=fixture-hash; accessToken=fixture-token';
const deal = { code: '9999', virtualCode: null, name: 'Fixture deal', description: 'Two fixture pizzas',
  detailImageBase: { url: '/cms/assets/fixture-deal?im=Resize=(750)' } };

function pageFor(payload, options) {
  return createBoundReadPage({ app: 'dominos', url: origin + '/menu', cookies, secrets: ['fixture-hash', 'fixture-token'],
    respond: () => ({ json: payload }), ...options });
}

test('get_deal reads one deal for the cart that the page shows', async () => {
  const page = pageFor({ data: { deal: { ...deal, price: 'unreturned' } }, extensions: { traceId: 'unreturned' } });
  const { result, requests } = await page.checkGuards(slug, args);
  assert.deepEqual(result, { success: true, tier: 'T1b', data: { deal: { code: '9999', name: 'Fixture deal',
    description: 'Two fixture pizzas', image: origin + '/cms/assets/fixture-deal?im=Resize=(750)' } } });
  assert.equal(requests.length, 1);
  const { body, ...request } = requests[0];
  assert.deepEqual(request, { source: 'page', url: origin + '/api/web-bff/graphql', method: 'POST',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json', 'x-dpz-api': 'Deal' },
    credentials: 'include', mode: 'same-origin', redirect: 'manual' });
  // The server rejected the image and visualDescription fields of the OpenTabs query on 2026-12-28.
  assert.deepEqual(JSON.parse(body), { operationName: 'Deal', variables: { dealCode: '9999', storeId: '4321', cartId: cart },
    query: 'query Deal($dealCode: String!, $storeId: String!, $cartId: String!) { deal(dealCode: $dealCode, storeId: $storeId,'
      + ' cartId: $cartId) { code virtualCode name description detailImageBase { url } } }' });
});

test('get_deal accepts the spellings of one deal and a missing image', async () => {
  for (const [code, answer, image, expected] of [
    ['fixturemix', { code: 'FIXTUREMIX' }, null, ''],
    ['VIRTUAL1', { virtualCode: 'VIRTUAL1' }, { url: 'https://cache.fixture.example/deal.jpg' }, 'https://cache.fixture.example/deal.jpg']
  ]) {
    const { result } = await pageFor({ data: { deal: { ...deal, ...answer, detailImageBase: image } } })
      .invoke(slug, { ...args, deal_code: code });
    assert.equal(result.data.deal.code, answer.code || '9999');
    assert.equal(result.data.deal.image, expected);
  }
});

test('get_deal sends nothing unless the page shows the requested cart and store', async () => {
  const other = '99999999-2222-4333-8444-555555555555';
  for (const [jar, change, reason] of [
    ['', {}, 'dominos-cart-unknown'],
    ['storeId=4321', {}, 'dominos-cart-unknown'],
    ['cartId=' + cart, {}, 'dominos-cart-unknown'],
    [cookies + '; cartId=' + other, {}, 'dominos-cart-unknown'],
    [cookies, { cart_id: other }, 'dominos-cart-mismatch'],
    [cookies, { store_id: '1234' }, 'dominos-cart-mismatch']
  ]) {
    const { result, requests } = await pageFor({}, { cookies: jar, respond: () => assert.fail('No request expected') })
      .invoke(slug, { ...args, ...change });
    assert.deepEqual([result.code, result.reason, result.data], ['RECIPE_DOM_FALLBACK_PENDING', reason, undefined]);
    assert.ok(!JSON.stringify(result).includes(cart));
    assert.deepEqual(requests, []);
  }
  for (const invalid of [{ ...args, deal_code: '' }, { ...args, cart_id: 7 }, { deal_code: '9999' }, { ...args, extra: true }]) {
    // The two tiers describe an invalid argument in different words.
    for (const tier of ['T1b', 'T1a']) {
      const { result, requests } = await pageFor({}).run(slug, invalid, { tier });
      assert.equal(result.code, 'RECIPE_SCHEMA_INVALID');
      assert.deepEqual(requests, []);
    }
  }
});

test('get_deal refuses errors, another deal and a malformed answer', async () => {
  const error = code => ({ message: 'fixture', path: ['deal'], extensions: { code } });
  for (const [payload, reason] of [
    // The site's deal page looks for the first code, its cart for the second. An invented cart got the second on 2026-12-28.
    [{ errors: [error('deal.not.found')], data: { deal: null } }, 'dominos-deal-unavailable'],
    [{ errors: [error('resource.not.found')], data: { deal: null } }, 'dominos-cart-or-deal-not-found'],
    [{ errors: [error('bad.request')] }, 'dominos-graphql-errors'],
    [{ errors: [error('fixture.other')], data: { deal } }, 'dominos-graphql-errors'],
    [{ data: { deal: { ...deal, code: '8888' } } }, 'dominos-graphql-shape-mismatch'],
    [{ data: { deal: { ...deal, code: null } } }, 'dominos-graphql-shape-mismatch'],
    [{ data: { deal: null } }, 'dominos-graphql-shape-mismatch'],
    [{ data: null }, 'dominos-graphql-data-missing'],
    [[], 'dominos-graphql-shape-mismatch']
  ]) {
    const { result } = await pageFor(payload).invoke(slug, args);
    assert.deepEqual([result.success, result.reason, result.data], [false, reason, undefined]);
  }
});
