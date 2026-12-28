'use strict';

/**
 * Fixtures follow the client that www.starbucks.com served on 2026-12-28: its GraphQL sender and card loader
 * (app-assets/shared.b59fd31f02b3e705cb8c.js) and its cart pricing (app-assets/coreApp.f627fb08cb6985e13111.js).
 */

const assert = require('node:assert/strict');
const { test } = require('node:test');
const { createBoundReadPage } = require('../helpers/bound-read-harness.js');

const origin = 'https://www.starbucks.com';
const orchestra = origin + '/apiproxy/v1/orchestra/';
const HOUR = 3600000;
const cookieFor = session => 's_check=' + encodeURIComponent(JSON.stringify(session));
const signedIn = cookieFor({ value: 'fixture-session-value', short: Date.now() + HOUR, extended: Date.now() + 24 * HOUR });

function open(respond, options) {
  return createBoundReadPage({ app: 'starbucks', url: origin + '/menu', cookies: signedIn, secrets: ['fixture-session-value'],
    respond, ...options });
}

function refused(result, code, reason) {
  assert.equal(result.success, false, JSON.stringify(result));
  assert.equal(result.code, code);
  assert.equal(result.reason, reason);
  assert.equal(result.data, undefined);
}

const cards = () => [
  { cardId: 'fixture-card-1', cardNumber: '6000000000000001', nickname: 'My Card (0001)', balance: { amount: 12.34, currency: 'USD' },
    isPrimary: true, isDigital: false, autoReloadProfile: { amount: 25 },
    imageUrls: { iosLargeHighRes: 'http://globalassets.starbucks.com/fixture/large.png', imageIcon: 'https://globalassets.starbucks.com/fixture/icon.png' } },
  { cardId: 'fixture-card-2', cardNumber: '6000000000000002', nickname: null, balance: { amount: 0, currency: 'USD' },
    isPrimary: false, isDigital: true, imageUrls: null }
];
const cardList = list => ({ json: { data: { user: { storedValueCardList: list } } } });

const order = { store_number: '53646-283069', items: [{ sku: '11186315', quantity: 2, child_skus: ['11020123'] }, { sku: '11062035', quantity: 1 }] };
const KEYS = ['11186315-0', '11186315-1', '11062035-2'];

function priceOrder(body, changes = {}) {
  const items = JSON.parse(body).variables.order.cart.items.map((item, index) => ({ key: item.key, quantity: item.quantity, isAvailable: true,
    label: item.commerce.sku === '11186315' ? 'Iced Caffe Latte' : 'Butter Croissant', price: index < 2 ? 6.25 : 3.95,
    priceLabel: index < 2 ? '$6.25' : '$3.95', calories: index < 2 ? '130 Calories' : '250 Calories',
    masterImageUrl: 'https://globalassets.starbucks.com/fixture/' + index + '.jpg', offers: [] })).reverse();
  return { __typename: 'PricedOrder', orderId: 'fixture-order', expiresIn: 300, cart: { items, offers: [] }, store: { name: 'Fixture' },
    summary: { label: 'Total', price: 17.44, priceLabel: '$17.44',
      lineItems: [{ key: 'subtotal', label: 'Subtotal', price: 16.45, priceLabel: '$16.45' }, { key: 'tax', label: 'Tax', price: 0.99, priceLabel: '$0.99' }] },
    ...changes };
}
const pricing = change => ({ body }) => ({ json: { data: { priceOrder: change ? change(priceOrder(body)) : priceOrder(body) } } });

function checkSender(request, operation, variables) {
  assert.equal(request.source, 'page');
  assert.equal(request.method, 'POST');
  assert.equal(request.url, orchestra + operation);
  assert.equal(request.credentials, 'include');
  assert.deepEqual(request.headers, { Accept: 'application/json', 'Content-Type': 'application/json', 'X-Requested-With': 'XMLHttpRequest' });
  assert.deepEqual(JSON.parse(request.body), { variables });
}

test('get_cards returns the card list that the site loads for the signed-in account', async () => {
  const page = open(() => cardList(cards()));
  const { result, requests } = await page.checkGuards('starbucks.get_cards');
  assert.equal(requests.length, 1);
  checkSender(requests[0], 'get-stored-value-card-list', {});
  assert.deepEqual(result.data, { cards: [
    { card_id: 'fixture-card-1', card_number: '6000000000000001', nickname: 'My Card (0001)', balance_amount: 12.34, balance_currency: 'USD',
      is_primary: true, is_digital: false, card_image_url: 'https://globalassets.starbucks.com/fixture/large.png' },
    { card_id: 'fixture-card-2', card_number: '6000000000000002', nickname: '', balance_amount: 0, balance_currency: 'USD',
      is_primary: false, is_digital: true, card_image_url: '' }
  ] });
  assert.deepEqual((await page.invoke('starbucks.get_cards', {}, { respond: () => cardList([]) })).result.data, { cards: [] });

  const [card] = cards();
  const { cardNumber, ...unnumbered } = card;
  const partial = await page.invoke('starbucks.get_cards', {}, { respond: () => cardList([card, { ...card, cardNumber: null }, unnumbered]) });
  assert.deepEqual(partial.result.data.cards.map(item => [item.card_number, item.balance_amount]), [[cardNumber, 12.34], ['', 12.34], ['', 12.34]]);

  for (const json of [null, {}, { data: null }, { data: { user: null } }, { data: { user: { storedValueCardList: null } } },
    ...[{ ...card, balance: null }, { ...card, balance: { amount: null } }, { ...card, cardId: null }, null]
      .map(broken => cardList([card, broken]).json)]) {
    refused((await page.invoke('starbucks.get_cards', {}, { respond: () => ({ json }) })).result,
      'RECIPE_DOM_FALLBACK_PENDING', 'starbucks-cards-shape-mismatch');
  }
});

test('price_order prices each unit as the cart page does and matches the prices by key', async () => {
  const page = open(pricing());
  const { result, requests } = await page.checkGuards('starbucks.price_order', order);
  assert.equal(requests.length, 1);
  const latte = { quantity: 1, commerce: { sku: '11186315' }, childItems: [{ quantity: 1, commerce: { sku: '11020123' } }] };
  checkSender(requests[0], 'price-order', { order: {
    cart: { items: [{ key: KEYS[0], ...latte }, { key: KEYS[1], ...latte }, { key: KEYS[2], quantity: 1, commerce: { sku: '11062035' }, childItems: [] }], offers: [] },
    fulfillment: { consumptionType: 'CONSUME_OUT_OF_STORE', collectionType: 'IN_STORE' },
    storeNumber: '53646-283069', enableTransparentPricing: true, enableNextGenLoyalty: true
  } });
  // The fixture answers in reverse order, so the names and pictures prove the match by key.
  const item = (name, price, calories, index) => ({ name, quantity: 1, price_label: '$' + price, price, calories,
    image_url: 'https://globalassets.starbucks.com/fixture/' + index + '.jpg' });
  assert.deepEqual(result.data, {
    items: [item('Iced Caffe Latte', 6.25, '130 Calories', 0), item('Iced Caffe Latte', 6.25, '130 Calories', 1), item('Butter Croissant', 3.95, '250 Calories', 2)],
    subtotal: '$16.45', tax: '$0.99', total: '$17.44', order_id: 'fixture-order', expires_in_seconds: 300
  });

  const plain = await page.invoke('starbucks.price_order', order, { respond: pricing(priced => ({ ...priced, summary: { price: 17.4, lineItems: null } })) });
  assert.deepEqual([plain.result.data.total, plain.result.data.subtotal, plain.result.data.tax], ['$17.40', '', '']);
});

test('price_order refuses an order that the site would not price', async () => {
  const page = open(pricing());
  const changeItem = change => priced => ({ ...priced, cart: { items: priced.cart.items.map((item, index) => index ? item : change(item)) } });
  for (const [change, reason] of [
    [() => ({ __typename: 'OpenAPIError', code: 'STORE_CLOSED' }), 'starbucks-store-closed'],
    [() => ({ __typename: 'OpenAPIError', code: 'ITEMS_NOT_FOUND' }), 'starbucks-items-not-found'],
    [() => ({ __typename: 'OpenAPIError', code: 'internal text' }), 'starbucks-price-order-refused'],
    [() => ({ __typename: 'OpenAPIError' }), 'starbucks-price-order-refused'],
    ...[false, null, undefined].map(isAvailable => [changeItem(item => ({ ...item, isAvailable })), 'starbucks-item-unavailable-at-store']),
    [changeItem(item => ({ ...item, isAvailable: false, price: null })), 'starbucks-item-unavailable-at-store'],
    [changeItem(item => ({ ...item, key: 'another-item' })), 'starbucks-price-order-shape-mismatch'],
    [changeItem(() => null), 'starbucks-price-order-shape-mismatch'],
    [changeItem(item => ({ ...item, price: null })), 'starbucks-price-order-shape-mismatch'],
    [priced => ({ ...priced, cart: { items: priced.cart.items.slice(1) } }), 'starbucks-price-order-shape-mismatch'],
    [priced => ({ ...priced, cart: { items: [...priced.cart.items, { key: 'extra', price: 1 }] } }), 'starbucks-price-order-shape-mismatch'],
    [priced => ({ ...priced, cart: null }), 'starbucks-price-order-shape-mismatch'],
    [priced => ({ ...priced, summary: null }), 'starbucks-price-order-shape-mismatch'],
    [priced => ({ ...priced, summary: { lineItems: [] } }), 'starbucks-price-order-shape-mismatch'],
    [priced => ({ ...priced, orderId: null }), 'starbucks-price-order-shape-mismatch'],
    [() => null, 'starbucks-price-order-shape-mismatch']
  ]) {
    refused((await page.invoke('starbucks.price_order', order, { respond: pricing(change) })).result, 'RECIPE_DOM_FALLBACK_PENDING', reason);
  }

  // The site takes the name of a refusal from the first error, and a special case before the code, which can be a number.
  const message = 'This store is closed right now.';
  for (const [errors, reason] of [
    [[{ message, code: 'STORE_CLOSED' }, { message, code: 'ITEMS_UNAVAILABLE' }], 'starbucks-store-closed'],
    [[{ message, code: '110000', specialCase: 'STORE_UNAVAILABLE' }], 'starbucks-store-unavailable'],
    [[{ message, code: 'UNEXPECTED_ERROR', specialCase: 'ADD_IN_LIMIT' }], 'starbucks-add-in-limit'],
    [[{ message, code: '110000' }], 'starbucks-query-error'],
    [[{ message, code: message }], 'starbucks-query-error']
  ]) {
    const { result } = await page.invoke('starbucks.price_order', order, { respond: () => ({ json: { data: { priceOrder: null }, errors } }) });
    refused(result, 'RECIPE_DOM_FALLBACK_PENDING', reason);
    assert.ok(!JSON.stringify(result).includes(message));
  }

  for (const [args, reason] of [
    [{ ...order, store_number: ' ' }, 'starbucks-blank-store-or-sku'],
    [{ ...order, items: [{ sku: '', quantity: 1 }] }, 'starbucks-blank-store-or-sku'],
    [{ ...order, items: [{ sku: '11186315', quantity: 1, child_skus: [' '] }] }, 'starbucks-blank-store-or-sku'],
    [{ ...order, items: [{ sku: '11186315', quantity: 12 }, { sku: '11062035', quantity: 1 }] }, 'starbucks-cart-limit-is-12-items'],
    [{ ...order, items: [{ sku: '11186315', quantity: Number.MAX_SAFE_INTEGER }] }, 'starbucks-cart-limit-is-12-items']
  ]) {
    const { result, requests } = await page.invoke('starbucks.price_order', args);
    refused(result, 'RECIPE_SCHEMA_INVALID', reason);
    assert.deepEqual(requests, []);
  }
  const full = await page.invoke('starbucks.price_order', { ...order, items: [{ sku: '11186315', quantity: 12 }] });
  assert.equal(full.result.data.items.length, 12);
});

test('Both account reads need the signed-in session that the page itself uses', async () => {
  const past = Date.now() - HOUR;
  const future = Date.now() + HOUR;
  for (const [slug, args, answer] of [['starbucks.get_cards', {}, () => cardList(cards())], ['starbucks.price_order', order, pricing()]]) {
    for (const cookies of ['', 's_check=broken', cookieFor(null), cookieFor({ value: 'v', guest: future }),
      cookieFor({ value: 'v', short: past, extended: past })]) {
      const { result, requests } = await open(answer, { cookies, secrets: [] }).invoke(slug, args);
      refused(result, 'RECIPE_LOGGED_OUT', 'starbucks-signed-out');
      assert.deepEqual(requests, []);
    }
    for (const session of [{ short: future, extended: past }, { short: past, extended: future }]) {
      assert.equal((await open(answer, { cookies: 'other=1; ' + cookieFor(session) }).invoke(slug, args)).result.success, true);
    }

    const page = open(answer);
    for (const fixture of [
      // The answer that the service gave to a signed-out request for the card list on 2026-12-28.
      { status: 403, json: { roleProvided: 'public', roleRequired: 'user:limited', type: 'authorize-operation' } },
      { status: 401 },
      { json: { errors: [{ message: 'Unauthorized' }], data: null } },
      { json: { errors: [{ message: 'Other', code: 'STORE_CLOSED' }, { message: 'forbidden' }] } }
    ]) {
      refused((await page.invoke(slug, args, { respond: () => fixture })).result, 'RECIPE_LOGGED_OUT', 'starbucks-signed-out');
    }
    // The site drops an answer that carries an error, even beside data.
    for (const errors of [[{ message: 'fixture-internal-detail' }], [null]]) {
      const failed = await page.invoke(slug, args, { respond: request => ({ json: { ...answer(request).json, errors } }) });
      refused(failed.result, 'RECIPE_DOM_FALLBACK_PENDING', 'starbucks-query-error');
      assert.ok(!JSON.stringify(failed.result).includes('fixture-internal-detail'));
    }
  }
});

test('navigate_to_checkout opens the cart page in the selected tab', async () => {
  const cart = origin + '/menu/cart';
  const noRequest = () => assert.fail('The browser loads the page itself');
  const guarded = await open(noRequest).checkGuards('starbucks.navigate_to_checkout');
  assert.deepEqual(guarded.result.data, { navigated: true, checkout_url: cart });

  for (const [url, loads] of [[origin + '/menu', true], [origin + '/menu/cart/guest/checkout', true], [cart, false], [cart + '/', false], [cart + '#payment-summary', false]]) {
    const visited = [];
    const location = Object.defineProperty(new URL(url), 'href', { set: target => visited.push(target) });
    // A visitor who is not signed in has a cart too.
    const { result, requests } = await open(noRequest, { url, cookies: '', isolatedGlobals: { location } }).run('starbucks.navigate_to_checkout');
    assert.deepEqual(result.data, { navigated: loads, checkout_url: cart });
    assert.deepEqual(visited, loads ? [cart] : []);
    assert.deepEqual(requests, []);
  }
});
