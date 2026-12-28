'use strict';

const assert = require('node:assert/strict');
const { test } = require('node:test');
const { createBoundReadPage } = require('../helpers/bound-read-harness.js');

const origin = 'https://www.doordash.com';
const csrf = 'fixture-csrf-value';
const cookies = `dd_cx_logged_in=true; csrf_token=${csrf}`;
const clone = value => JSON.parse(JSON.stringify(value));

const consumer = {
  id: '9100000001', userId: '9200000002', firstName: 'Ada', lastName: 'Fixture', email: 'ada@example.invalid', phoneNumber: '+15025550100',
  timezone: 'US/Eastern', defaultCountry: 'US', isGuest: false,
  defaultAddress: { id: '31', street: '1 Test Way', city: 'Sampleton', state: 'KY', zipCode: '40000', printableAddress: '1 Test Way, Sampleton, KY 40000' }
};
const addresses = [
  { id: '31', addressId: '41', street: '1 Test Way', city: 'Sampleton', subpremise: 'Apt 2', state: 'KY', zipCode: '40000', country: 'United States',
    lat: 38.25, lng: -85.75, timezone: 'US/Eastern', shortname: 'Test Way', printableAddress: '1 Test Way, Sampleton, KY 40000', driverInstructions: 'Ring twice' },
  { id: '32', addressId: '42', street: '9 Other Rd', city: 'Sampleton', subpremise: null, state: 'KY', zipCode: '40001', country: 'United States',
    lat: 38.5, lng: -85.5, timezone: 'US/Eastern', shortname: '9 Other Rd', printableAddress: '9 Other Rd, Sampleton, KY 40001', driverInstructions: null }
];
// Over three orders in a row no two flags agree and none stays the same. Order 3 is cancelled.
// Order 5 has no nested object. Every part of an order is optional in the plugin's types, and one such order must not fail the page.
const flag = (number, ...rows) => rows.includes(number % 3);
const bare = { creator: null, deliveryAddress: null, store: null, paymentCard: null, grandTotal: null, orders: null };
const bareResult = { creator_name: '', delivery_address_id: '', store_id: '', store_name: '', payment_card_type: '', payment_card_last4: '',
  grand_total_display: '', grand_total_cents: 0, items: [] };
const order = number => ({
  id: String(5000 + number), orderUuid: `uuid-${number}`, deliveryUuid: `delivery-${number}`, createdAt: '2026-12-01T18:00:00Z',
  submittedAt: '2026-12-01T18:01:00Z', cancelledAt: number === 3 ? '2026-12-01T18:05:00Z' : null, fulfilledAt: number === 3 ? null : '2026-12-01T18:40:00Z',
  isGroup: flag(number, 0), isGift: flag(number, 1), isPickup: flag(number, 2), isRetail: flag(number, 0, 1), isReorderable: flag(number, 1, 2),
  fulfillmentType: 'Any', creator: { firstName: 'Ada', lastName: 'Fixture' }, deliveryAddress: { id: '31' },
  store: { id: '71', name: 'Fixture Kitchen' }, paymentCard: { last4: '4242', type: 'Visa' }, grandTotal: { unitAmount: 2788, displayString: '$27.88' },
  orders: [{ items: [{ id: '81', name: 'Soup', quantity: 2, originalItemPrice: 700 }] }, { items: [{ id: '82', name: 'Bread', quantity: 1, originalItemPrice: 350 }] }],
  ...(number === 5 && bare)
});
const orderResult = number => ({
  id: String(5000 + number), order_uuid: `uuid-${number}`, delivery_uuid: `delivery-${number}`, created_at: '2026-12-01T18:00:00Z',
  submitted_at: '2026-12-01T18:01:00Z', cancelled_at: number === 3 ? '2026-12-01T18:05:00Z' : null, fulfilled_at: number === 3 ? null : '2026-12-01T18:40:00Z',
  is_group: flag(number, 0), is_gift: flag(number, 1), is_pickup: flag(number, 2), is_retail: flag(number, 0, 1), is_reorderable: flag(number, 1, 2),
  fulfillment_type: 'Any', store_name: 'Fixture Kitchen', store_id: '71', creator_name: 'Ada Fixture',
  delivery_address_id: '31', payment_card_type: 'Visa', payment_card_last4: '4242', grand_total_display: '$27.88', grand_total_cents: 2788,
  items: [{ id: '81', name: 'Soup', quantity: 2, original_item_price: 700 }, { id: '82', name: 'Bread', quantity: 1, original_item_price: 350 }],
  ...(number === 5 && bareResult)
});
const paymentMethods = [
  { id: '61', isDefault: false, type: 'Visa', last4: '4242', expYear: 2030, expMonth: 12, metadata: { isDashCard: true, isHsaFsaCard: false } },
  { id: '62', isDefault: true, type: 'PayPal', last4: null, expYear: null, expMonth: null, metadata: null },
  { id: '63', isDefault: false, type: 'MasterCard', last4: '4444', expYear: 2031, expMonth: 6, metadata: { isDashCard: false, isHsaFsaCard: true } }
];
const history = Array.from({ length: 130 }, (_, index) => order(index));

const body = request => JSON.parse(request.body);
const operationNames = requests => requests.map(request => body(request).operationName);

// data holds the answer of each query. The order history follows offset and limit, with at most pageLimit rows.
function openPage({ data = {}, pageLimit = 50, ...options } = {}) {
  const answers = { consumer, getAvailableAddresses: addresses, getPaymentMethodList: paymentMethods,
    getHasNewNotifications: { hasNewNotifications: true, numUnreadNotifications: 3 }, ...data };
  return createBoundReadPage({
    app: 'doordash', url: origin + '/orders', cookies, secrets: [csrf],
    respond(request) {
      const { operationName, variables } = body(request);
      const rows = answers.getConsumerOrdersWithDetails
        || history.slice(variables.offset, variables.offset + Math.min(variables.limit, pageLimit));
      return { json: { data: { [operationName]: clone(operationName === 'getConsumerOrdersWithDetails' ? rows : answers[operationName]) } } };
    },
    ...options
  });
}

const reads = {
  'doordash.get_current_user': { query: 'consumer', data: { consumer: {
    id: '9100000001', user_id: '9200000002', first_name: 'Ada', last_name: 'Fixture', email: 'ada@example.invalid', phone_number: '+15025550100',
    timezone: 'US/Eastern', default_country: 'US', is_guest: false,
    default_address: { id: '31', street: '1 Test Way', city: 'Sampleton', state: 'KY', zip_code: '40000', printable_address: '1 Test Way, Sampleton, KY 40000' }
  } } },
  'doordash.list_addresses': { query: 'getAvailableAddresses', data: { addresses: [
    { id: '31', address_id: '41', street: '1 Test Way', city: 'Sampleton', subpremise: 'Apt 2', state: 'KY', zip_code: '40000', country: 'United States',
      lat: 38.25, lng: -85.75, timezone: 'US/Eastern', shortname: 'Test Way', printable_address: '1 Test Way, Sampleton, KY 40000', driver_instructions: 'Ring twice' },
    { id: '32', address_id: '42', street: '9 Other Rd', city: 'Sampleton', subpremise: '', state: 'KY', zip_code: '40001', country: 'United States',
      lat: 38.5, lng: -85.5, timezone: 'US/Eastern', shortname: '9 Other Rd', printable_address: '9 Other Rd, Sampleton, KY 40001', driver_instructions: null }
  ] } },
  'doordash.list_orders': { query: 'getConsumerOrdersWithDetails', args: { offset: 4, limit: 3, include_cancelled: false },
    variables: { offset: 4, limit: 3, includeCancelled: false }, data: { orders: [4, 5, 6].map(orderResult), next_offset: 7 } },
  'doordash.get_order': { query: 'getConsumerOrdersWithDetails', args: { order_id: '5003' },
    variables: { offset: 0, limit: 20, includeCancelled: true }, data: { order: orderResult(3) } },
  'doordash.list_payment_methods': { query: 'getPaymentMethodList', data: { payment_methods: [
    { id: '61', is_default: false, type: 'Visa', last4: '4242', exp_year: '2030', exp_month: '12', is_dash_card: true, is_hsa_fsa_card: false },
    { id: '62', is_default: true, type: 'PayPal', last4: '', exp_year: '', exp_month: '', is_dash_card: false, is_hsa_fsa_card: false },
    { id: '63', is_default: false, type: 'MasterCard', last4: '4444', exp_year: '2031', exp_month: '6', is_dash_card: false, is_hsa_fsa_card: true }
  ] } },
  'doordash.get_notifications': { query: 'getHasNewNotifications', data: { status: { has_new_notifications: true, num_unread_notifications: 3 } } }
};

// The fixtures answer in full whatever a query selects, so only its exact text shows that it asks for every field the
// result needs. The payment query leaves out metadata.paypalAccount on purpose.
const sessionBody = { operationName: 'consumer', variables: {}, query: 'query consumer { consumer { id isGuest } }' };
const queries = {
  consumer: 'query consumer { consumer { id userId firstName lastName email phoneNumber timezone defaultCountry isGuest '
    + 'defaultAddress { id street city state zipCode printableAddress } } }',
  getAvailableAddresses: 'query getAvailableAddresses { getAvailableAddresses { id addressId street city subpremise state zipCode country '
    + 'lat lng timezone shortname printableAddress driverInstructions } }',
  getConsumerOrdersWithDetails: 'query getConsumerOrdersWithDetails($offset: Int!, $limit: Int!, $includeCancelled: Boolean) '
    + '{ getConsumerOrdersWithDetails(offset: $offset, limit: $limit, includeCancelled: $includeCancelled) '
    + '{ id orderUuid deliveryUuid createdAt submittedAt cancelledAt fulfilledAt isGroup isGift isPickup isRetail fulfillmentType isReorderable '
    + 'creator { firstName lastName } deliveryAddress { id } store { id name } orders { items { id name quantity originalItemPrice } } '
    + 'paymentCard { last4 type } grandTotal { unitAmount displayString } } }',
  getPaymentMethodList: 'query getPaymentMethodList { getPaymentMethodList { id isDefault type last4 expYear expMonth '
    + 'metadata { isDashCard isHsaFsaCard } } }',
  getHasNewNotifications: 'query getHasNewNotifications { getHasNewNotifications { hasNewNotifications numUnreadNotifications } }'
};

function assertFailure(result, reason, code = 'RECIPE_DOM_FALLBACK_PENDING') {
  assert.deepEqual({ success: result.success, code: result.code, reason: result.reason, data: result.data }, { success: false, code, reason, data: undefined });
}

test('Each DoorDash read asks whose session answers and then sends one query', async () => {
  for (const [slug, read] of Object.entries(reads)) {
    const { result, requests } = await openPage().checkGuards(slug, read.args);
    assert.deepEqual(result.data, read.data, slug);
    const ownBody = { operationName: read.query, variables: read.variables || {}, query: queries[read.query] };
    assert.deepEqual(requests.map(body), read.query === 'consumer' ? [ownBody] : [sessionBody, ownBody], slug);
    for (const request of requests) {
      const { operationName } = body(request);
      assert.equal(request.url, `${origin}/graphql/${operationName}?operation=${operationName}`);
      assert.deepEqual([request.method, request.credentials, request.source], ['POST', 'include', 'page']);
      assert.deepEqual(request.headers, { Accept: 'application/json', 'Content-Type': 'application/json',
        'x-channel-id': 'marketplace', 'x-experience-id': 'doordash', 'x-csrftoken': csrf });
    }
  }
});

test('A signed-out page or a guest session never reads as an account', async () => {
  for (const [slug, read] of Object.entries(reads)) {
    for (const signedOut of ['', `csrf_token=${csrf}`, `dd_cx_logged_in=false; csrf_token=${csrf}`]) {
      const { result, requests } = await openPage({ cookies: signedOut }).invoke(slug, read.args);
      assertFailure(result, 'doordash-signed-out', 'RECIPE_LOGGED_OUT');
      assert.deepEqual(requests, []);
    }
    const guest = await openPage({ data: { consumer: { ...consumer, isGuest: true } } }).invoke(slug, read.args);
    assertFailure(guest.result, 'doordash-signed-out', 'RECIPE_LOGGED_OUT');
    assert.deepEqual(operationNames(guest.requests), ['consumer']);
    for (const unknown of [null, { ...consumer, isGuest: null }, { ...consumer, id: '' }]) {
      const refused = await openPage({ data: { consumer: unknown } }).invoke(slug, read.args);
      assertFailure(refused.result, 'doordash-graphql-shape-mismatch');
      assert.equal(refused.requests.length, 1);
    }
  }
});

test('A page without a CSRF cookie leaves the decision to the server', async () => {
  const { result, requests } = await openPage({ cookies: 'dd_cx_logged_in=true' }).invoke('doordash.get_notifications');
  assert.equal(result.success, true);
  assert.ok(requests.every(request => !('x-csrftoken' in request.headers)));
});

test('Errors, malformed answers and HTTP failures of the second query are refused', async () => {
  const malformed = {
    'doordash.list_addresses': [null, {}, [null], [{ street: '1 Test Way' }]],
    'doordash.list_orders': [{ orderDetails: [] }, [null], [{ orderUuid: 'uuid-1' }]],
    'doordash.get_order': [{ orderDetails: [] }, [null], [{ orderUuid: 'uuid-1' }]],
    'doordash.list_payment_methods': [null, [{ last4: '4242' }]],
    'doordash.get_notifications': [null, [], { hasNewNotifications: 'yes', numUnreadNotifications: 3 }, { hasNewNotifications: true }]
  };
  const session = { json: { data: { consumer } } };
  for (const [slug, answers] of Object.entries(malformed)) {
    const { args, query } = reads[slug];
    const page = openPage();
    const second = fixture => page.invoke(slug, args, { respond: (request, index) => index ? fixture : session });
    for (const answer of answers) assertFailure((await second({ json: { data: { [query]: answer } } })).result, 'doordash-graphql-shape-mismatch');
    assertFailure((await second({ json: { data: null } })).result, 'doordash-graphql-shape-mismatch');
    assertFailure((await second({ json: { errors: [{ message: 'fixture' }], data: { [query]: [] } } })).result, 'doordash-graphql-errors');
    for (const [status, code] of [[401, 'RECIPE_LOGGED_OUT'], [403, 'RECIPE_FORBIDDEN'], [429, 'RECIPE_RATE_LIMITED']]) {
      const { result } = await second({ status });
      assert.deepEqual([result.success, result.code], [false, code]);
    }
  }
  const denied = await openPage().invoke('doordash.get_current_user', {}, { respond: () => ({ json: { errors: [{ message: 'fixture' }], data: { consumer } } }) });
  assertFailure(denied.result, 'doordash-graphql-errors');
});

test('Empty answers are results', async () => {
  const data = { consumer: { ...consumer, defaultAddress: null }, getAvailableAddresses: [], getConsumerOrdersWithDetails: [], getPaymentMethodList: [],
    getHasNewNotifications: { hasNewNotifications: false, numUnreadNotifications: 0 } };
  for (const [slug, expected] of [['list_addresses', { addresses: [] }], ['list_payment_methods', { payment_methods: [] }],
    ['list_orders', { orders: [], next_offset: null }], ['get_notifications', { status: { has_new_notifications: false, num_unread_notifications: 0 } }],
    ['get_current_user', { consumer: { ...reads['doordash.get_current_user'].data.consumer, default_address: null } }]]) {
    assert.deepEqual((await openPage({ data }).invoke('doordash.' + slug)).result.data, expected);
  }
});

test('The order list says where to continue, also when DoorDash returns fewer orders than asked', async () => {
  const defaults = await openPage().invoke('doordash.list_orders');
  assert.deepEqual(body(defaults.requests[1]).variables, { offset: 0, limit: 10, includeCancelled: true });
  assert.equal(defaults.result.data.next_offset, 10);
  const short = await openPage({ pageLimit: 20 }).invoke('doordash.list_orders', { offset: 5, limit: 50 });
  assert.deepEqual([short.result.data.orders.length, short.result.data.next_offset], [20, 25]);
});

test('An order is found by either ID in the 100 latest orders', async () => {
  const offsets = requests => requests.slice(1).map(request => body(request).variables.offset);
  const page = openPage({ pageLimit: 15 });
  const found = await page.invoke('doordash.get_order', { order_id: ' uuid-47 ' });
  assert.deepEqual(found.result.data, { order: orderResult(47) });
  assert.deepEqual(offsets(found.requests), [0, 15, 30, 45]);
  assert.deepEqual(operationNames(found.requests).filter(name => name === 'consumer').length, 1);

  const older = await openPage().invoke('doordash.get_order', { order_id: 'uuid-120' });
  assertFailure(older.result, 'doordash-order-not-in-recent-history');
  assert.deepEqual(offsets(older.requests), [0, 20, 40, 60, 80]);
  const few = history.slice(0, 3);
  const missing = await openPage().invoke('doordash.get_order', { order_id: 'uuid-9' }, { respond: request => {
    const { operationName, variables } = body(request);
    return { json: { data: { [operationName]: operationName === 'consumer' ? consumer : few.slice(variables.offset) } } };
  } });
  assertFailure(missing.result, 'doordash-order-not-found');
});

test('Card fields hold four digits or nothing', async () => {
  for (const last4 of ['4242424242424242', 'ada@example.invalid', '42']) {
    const cards = [{ ...paymentMethods[0], last4 }];
    const orders = [{ ...order(1), paymentCard: { type: 'Visa', last4 } }];
    const page = openPage({ data: { getPaymentMethodList: cards, getConsumerOrdersWithDetails: orders } });
    assert.equal((await page.invoke('doordash.list_payment_methods')).result.data.payment_methods[0].last4, '');
    assert.equal((await page.invoke('doordash.list_orders')).result.data.orders[0].payment_card_last4, '');
    assert.equal((await page.invoke('doordash.get_order', { order_id: 'uuid-1' })).result.data.order.payment_card_last4, '');
  }
});

test('Invalid arguments send nothing', async () => {
  const page = openPage();
  for (const [slug, args] of [['get_order', {}], ['get_order', { order_id: '' }], ['get_order', { order_id: '  ' }], ['get_order', { order_id: 5003 }],
    ['list_orders', { limit: 0 }], ['list_orders', { limit: 51 }], ['list_orders', { offset: -1 }], ['list_orders', { offset: 1.5 }],
    ['list_orders', { include_cancelled: 'no' }], ['list_addresses', { account: '1' }]]) {
    for (const tier of ['T1a', 'T1b']) {
      const { result, requests } = await page.run('doordash.' + slug, args, { tier });
      assert.deepEqual([result.success, result.code, requests], [false, 'RECIPE_SCHEMA_INVALID', []], JSON.stringify([slug, args]));
    }
  }
});
