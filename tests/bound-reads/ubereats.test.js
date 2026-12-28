'use strict';

const assert = require('node:assert/strict');
const { test } = require('node:test');
const { createBoundReadPage } = require('../helpers/bound-read-harness.js');

const origin = 'https://www.ubereats.com';
const RESTAURANTS = 'ubereats.list_restaurants';
const MENU = 'ubereats.get_menu';
const ORDERS = 'ubereats.list_orders';

const session = 'fixture-session-value';
const uuid = number => '0f1e2d3c-4b5a-4978-8796-' + String(number).padStart(12, '0');
const shortId = id => Buffer.from(id.replace(/-/g, ''), 'hex').toString('base64url');
// A place that is known by name. Its name is not part of the formatted address.
const place = { latitude: 12.5, longitude: -3.25, address: { address1: 'Fixture Station', address2: '7 Fixture Row, Exampleton, EX 00001',
  title: 'Fixture Station', subtitle: '7 Fixture Row, Exampleton, EX 00001', eaterFormattedAddress: '7 Fixture Row, Exampleton, EX 00001, US',
  aptOrSuite: 'fixture-apartment' } };
const cookies = (value = place) => 'sid=' + session + '; uev2.loc=' + encodeURIComponent(JSON.stringify(value)) + '; other=1';

const ok = data => ({ json: { status: 'success', data } });
const refusal = (code, message) => ({ json: { status: 'failure', data: { message, code, meta: {} } } });
const endpoint = request => new URL(request.url).pathname.replace('/_p/api/', '');

// answers maps an endpoint to its data, to a whole fixture, or to a function of the request body and its place in the read.
function pageFor(answers, options = {}) {
  return createBoundReadPage({ app: 'ubereats', url: origin + '/feed', cookies: cookies(),
    secrets: [session, 'fixture-apartment', 'Ada Fixture', '+1555', 'fixture-user-uuid'],
    respond(request, index) {
      const answer = answers[endpoint(request)];
      const value = typeof answer === 'function' ? answer(JSON.parse(request.body), index) : answer;
      return value && (value.json || value.status || value.text !== undefined ? value : ok(value));
    }, ...options });
}
const sent = requests => requests.map(request => [endpoint(request), JSON.parse(request.body)]);

async function refuses(slug, args, answers, reason, options) {
  const { result, requests } = await pageFor(answers, options).invoke(slug, args);
  assert.equal(result.success, false, reason);
  assert.equal(result.reason, reason);
  assert.equal(result.data, undefined);
  return { result, requests };
}

// The field layouts below follow answers that the site gave a signed-in browser.
const item = (number, title, price, extra) => ({ uuid: uuid(number), title, itemDescription: title + ' description', price,
  imageUrl: 'https://images.example/' + number + '.jpeg', isSoldOut: false, isAvailable: true, ...extra });
const block = (title, catalogItems, type = 'VERTICAL_GRID') => ({ type, payload: { standardItemsPayload: { title: { text: title }, catalogItems } } });
const store = extra => ({ uuid: uuid(1), title: 'Fixture Grill', currencyCode: 'EUR', isOpen: true, isOrderable: true,
  storeMerchantTypeInfo: { isMultiLevel: false }, catalogSectionPagingInfo: { isFirstPage: true },
  catalogSectionsMap: { [uuid(90)]: [
    block('Featured items', [item(12, 'Lemonade', 250), item(11, 'Burger', 1087.5)], 'HORIZONTAL_GRID'),
    block('Mains', [item(11, 'Burger', 1087.5), item(13, 'Wrap', 1012.5, { isSoldOut: true })]),
    { type: 'BANNER', payload: {} },
    block('Drinks', [item(12, 'Lemonade', 250, { itemDescription: null, imageUrl: null }), item(14, 'Tea', 199, { isAvailable: false })])
  ] }, ...extra });
const menuItem = (number, name, price, category, sold_out, extra) => ({ item_id: uuid(number), name, price,
  description: name + ' description', image_url: 'https://images.example/' + number + '.jpeg', category, sold_out, ...extra });

test('Uber Eats menu lists each item once, in its own category, with the price that the site shows', async () => {
  const id = uuid(1);
  const { result, requests } = await pageFor({ getStoreV1: store() }).checkGuards(MENU, { restaurant_id: id });
  assert.deepEqual(result.data, { restaurant_id: id, restaurant_name: 'Fixture Grill', is_orderable: true, currency_code: 'EUR', menu: [
    menuItem(11, 'Burger', 10.88, 'Mains', false), menuItem(13, 'Wrap', 10.12, 'Mains', true),
    menuItem(12, 'Lemonade', 2.5, 'Drinks', false, { description: '', image_url: '' }), menuItem(14, 'Tea', 1.99, 'Drinks', true)
  ], truncated: false });
  assert.deepEqual(requests.map(({ method, url, credentials, redirect, headers }) => ({ method, url, credentials, redirect, headers })), [{
    method: 'POST', url: origin + '/_p/api/getStoreV1', credentials: 'include', redirect: 'manual',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json', 'x-csrf-token': 'x' }
  }]);
  const body = { storeUuid: id, diningMode: 'DELIVERY', time: { asap: true }, cbType: 'EATER_ENDORSED' };
  assert.deepEqual(sent(requests), [['getStoreV1', body]]);

  // The ID can also be the end of a store link, or be written in upper case.
  for (const restaurant_id of [shortId(id), id.toUpperCase(), ' ' + id + ' ']) {
    const other = await pageFor({ getStoreV1: store() }).invoke(MENU, { restaurant_id });
    assert.deepEqual(sent(other.requests), [['getStoreV1', body]]);
    assert.equal(other.result.data.restaurant_id, id);
  }
});

test('Uber Eats menu reports currency, orderability and a partial menu', async () => {
  // The site sends hundredths for the yen too. It prints this price as 13,200.
  const bouquet = { a: [block('Flowers', [item(11, 'Bouquet', 1320000)])] };
  const cases = [
    [{ currencyCode: 'JPY', catalogSectionsMap: bouquet }, { price: 13200, is_orderable: true, truncated: false }],
    [{ isOrderable: false }, { price: 10.88, is_orderable: false, truncated: false }],
    [{ catalogSectionPagingInfo: { isFirstPage: true, offset: 60 } }, { price: 10.88, is_orderable: true, truncated: true }],
    [{ storeMerchantTypeInfo: { isMultiLevel: true } }, { price: 10.88, is_orderable: true, truncated: true }]
  ];
  for (const [extra, expected] of cases) {
    const { data } = (await pageFor({ getStoreV1: store(extra) }).invoke(MENU, { restaurant_id: uuid(1) })).result;
    assert.deepEqual({ price: data.menu[0].price, is_orderable: data.is_orderable, truncated: data.truncated }, expected);
  }
});

test('Uber Eats menu refuses another store, a missing menu and a bad ID', async () => {
  const args = { restaurant_id: uuid(1) };
  const cases = [
    [store({ uuid: uuid(2) }), 'ubereats-restaurant-mismatch'],
    [store({ catalogSectionsMap: {} }), 'ubereats-menu-missing'],
    [store({ catalogSectionsMap: undefined }), 'ubereats-response-shape-mismatch'],
    [store({ catalogSectionsMap: { a: [block('Mains', [item(11, '', 100)])] } }), 'ubereats-response-shape-mismatch'],
    [store({ catalogSectionsMap: { a: [block('Mains', [item(11, 'Burger', null)])] } }), 'ubereats-response-shape-mismatch'],
    [store({ currencyCode: undefined }), 'ubereats-response-shape-mismatch'],
    [refusal('404', 'invalid_store_uuid'), 'ubereats-restaurant-not-found'],
    [refusal(500, 'fixture'), 'ubereats-request-refused'],
    [{ json: { data: store() } }, 'ubereats-request-refused'],
    [{ json: [] }, 'ubereats-response-shape-mismatch']
  ];
  for (const [answer, reason] of cases) await refuses(MENU, args, { getStoreV1: answer }, reason);
  // A bot check answers 403. It must not look like a missing store.
  const challenged = await pageFor({ getStoreV1: { status: 403, text: '<title>Just a moment...</title>' } }).invoke(MENU, args);
  assert.equal(challenged.result.code, 'RECIPE_FORBIDDEN');

  for (const restaurant_id of ['Fixture Grill', '../getUserV1', uuid(1) + '0', shortId(uuid(1)).slice(1)]) {
    const { result, requests } = await refuses(MENU, { restaurant_id }, {}, 'ubereats-invalid-restaurant-id');
    assert.equal(result.code, 'RECIPE_SCHEMA_INVALID');
    assert.deepEqual(requests, []);
  }
});

const user = { uuid: 'fixture-user-uuid', isLoggedIn: true, firstName: 'Ada Fixture' };
const pastOrder = (number, extra, info = {}) => ({
  baseEaterOrder: { uuid: uuid(number), isCancelled: false, isCompleted: true, completedAt: '2026-11-02T19:40:00.500Z', currencyCode: 'EUR',
    orderStateChanges: [{ type: 'CREATED', stateChangeTime: '2026-11-02T19:05:00.000Z' }, { type: 'COMPLETED', stateChangeTime: '2026-11-02T19:40:00.500Z' }],
    shoppingCart: { items: [{ title: 'Burger', quantity: 2 }, { title: 'Tea', quantity: 1 }] }, ...extra },
  storeInfo: { title: 'Store ' + number }, fareInfo: { totalPrice: 1632.9999999999998 },
  customerInfos: [{ firstName: 'Ada Fixture', phone: '+1555' }], ...info
});
const history = (orders, hasMore) => ({ orderUuids: orders.map(order => order.baseEaterOrder.uuid),
  ordersMap: Object.fromEntries(orders.map(order => [order.baseEaterOrder.uuid, order])), meta: { hasMore } });
const activeOrder = (number, orderPhase) => ({ uuid: uuid(number), contacts: [{ type: 'COURIER', phoneNumber: '+1555' }],
  orderInfo: { orderPhase, storeInfo: { name: 'Store ' + number }, customerInfos: [{ firstName: 'Ada Fixture' }] },
  activeOrderOverview: { items: [{ title: 'Burger', quantity: 1 }, { title: 'Tea', quantity: 3 }] },
  analytics: { data: { order_total: '15.63', order_currency: 'EUR', order_creation_time: '1795296139949' } } });
const canceled = pastOrder(23, { isCancelled: true, isCompleted: false, completedAt: null, orderStateChanges: null, shoppingCart: null, currencyCode: null },
  { fareInfo: null, storeInfo: null });
const pages = { '': history([pastOrder(21), pastOrder(22)], true), [uuid(22)]: history([canceled, pastOrder(24)], false) };
const orderAnswers = { getUserV1: user, getActiveOrdersV1: { orders: [activeOrder(20, 'ACTIVE')] }, getPastOrdersV1: body => pages[body.lastWorkflowUUID] };
const pastRow = number => ({ id: uuid(number), status: 'completed', restaurant_name: 'Store ' + number, total: 16.33, currency_code: 'EUR',
  created_at: '2026-11-02T19:05:00.000Z', completed_at: '2026-11-02T19:40:00.500Z', item_count: 3 });
const activeRow = { id: uuid(20), status: 'active', restaurant_name: 'Store 20', total: 15.63, currency_code: 'EUR',
  created_at: new Date(1795296139949).toISOString(), completed_at: null, item_count: 4 };
const canceledRow = { id: uuid(23), status: 'cancelled', restaurant_name: '', total: null, currency_code: '', created_at: null,
  completed_at: null, item_count: null };

const askUser = ['getUserV1', { shouldGetSubsMetadata: true }];
const askActive = ['getActiveOrdersV1', { orderUuid: null, timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
  showAppUpsellIllustration: true, isDirectTracking: false }];
const askPast = last => ['getPastOrdersV1', { lastWorkflowUUID: last }];

test('Uber Eats orders join the current orders and every page of the history', async () => {
  const { result, requests } = await pageFor(orderAnswers).checkGuards(ORDERS);
  assert.deepEqual(result.data, { orders: [activeRow, pastRow(21), pastRow(22), canceledRow, pastRow(24)], truncated: false });
  assert.deepEqual(sent(requests), [askUser, askActive, askPast(''), askPast(uuid(22)), askUser]);
});

test('Uber Eats orders apply the status and the limit', async () => {
  const cases = [
    [{ status: 'active' }, [activeRow], false, [askUser, askActive, askPast(''), askUser]],
    [{ status: 'completed' }, [pastRow(21), pastRow(22), pastRow(24)], false, [askUser, askActive, askPast(''), askPast(uuid(22)), askUser]],
    [{ status: 'cancelled' }, [canceledRow], false, [askUser, askActive, askPast(''), askPast(uuid(22)), askUser]],
    // Only matching orders count toward the limit. This one is on the second page.
    [{ status: 'cancelled', limit: 1 }, [canceledRow], false, [askUser, askActive, askPast(''), askPast(uuid(22)), askUser]],
    [{ limit: 3 }, [activeRow, pastRow(21), pastRow(22)], true, [askUser, askActive, askPast(''), askUser]],
    [{ status: 'completed', limit: 1 }, [pastRow(21)], true, [askUser, askActive, askPast(''), askUser]],
    [{ limit: 4 }, [activeRow, pastRow(21), pastRow(22), canceledRow], true, [askUser, askActive, askPast(''), askPast(uuid(22)), askUser]]
  ];
  for (const [args, orders, truncated, expected] of cases) {
    const { result, requests } = await pageFor(orderAnswers).invoke(ORDERS, args);
    assert.deepEqual(result.data, { orders, truncated }, JSON.stringify(args));
    assert.deepEqual(sent(requests), expected);
  }
  // A search for a rare status stops after ten pages and says that older orders are unread.
  let number = 100;
  const endless = await pageFor({ ...orderAnswers, getPastOrdersV1: () => history([pastOrder(number += 1)], true) }).run(ORDERS, { status: 'cancelled' });
  assert.deepEqual(endless.result.data, { orders: [], truncated: true });
  assert.equal(endless.requests.length, 13);
  // Answers of 3 seconds stop the paging in time. Slower ones still leave time for the first page.
  for (const [answerTime, count] of [[3000, 2], [6000, 1]]) {
    let clock = 0;
    const slow = await pageFor({ getUserV1: () => { clock += answerTime; return user; },
      getActiveOrdersV1: () => { clock += answerTime; return { orders: [] }; },
      getPastOrdersV1: (_body, index) => { clock += answerTime; return history([pastOrder(index)], true); }
    }, { isolatedGlobals: { Date: class extends Date { static now() { return clock; } } } }).run(ORDERS);
    assert.deepEqual([slow.result.data?.orders.length, slow.result.data?.truncated, slow.requests.length], [count, true, count + 3]);
  }
  // The history starts with the newest orders, so a page without an unfinished one ends the search for them.
  const open = number => pastOrder(number, { isCompleted: false });
  const later = { '': history([open(25)], true), [uuid(25)]: history([open(27), pastOrder(28)], true), [uuid(28)]: history([pastOrder(29)], true) };
  const active = await pageFor({ ...orderAnswers, getPastOrdersV1: body => later[body.lastWorkflowUUID] }).invoke(ORDERS, { status: 'active' });
  assert.deepEqual(active.result.data.orders.map(order => order.id), [uuid(20), uuid(25), uuid(27)]);
  assert.equal(active.result.data.truncated, false);
  assert.deepEqual(sent(active.requests), [askUser, askActive, askPast(''), askPast(uuid(25)), askPast(uuid(28)), askUser]);
});

test('Uber Eats orders handle an ended order, an unfinished one and an empty account', async () => {
  const orders = [[21, 'COMPLETED'], [31, 'CANCELED'], [41, 'SCHEDULED'], [51, 'COMPLETED']].map(([number, phase]) => activeOrder(number, phase));
  const page = pageFor({ ...orderAnswers, getActiveOrdersV1: { orders },
    getPastOrdersV1: history([pastOrder(21), pastOrder(25, { isCompleted: false }), pastOrder(26, { completedAt: null })], false) });
  const ended = await page.invoke(ORDERS);
  assert.deepEqual(ended.result.data.orders.map(order => [order.id, order.status]),
    [[uuid(21), 'completed'], [uuid(31), 'cancelled'], [uuid(41), 'active'], [uuid(51), 'completed'], [uuid(25), 'active'], [uuid(26), 'completed']]);
  assert.deepEqual(ended.result.data.orders[0], pastRow(21));
  assert.deepEqual(ended.result.data.orders.slice(4).map(order => order.completed_at), [null, null]);
  // A status finds the same orders as the full list, also those that are not in the history yet.
  for (const status of ['active', 'completed', 'cancelled']) {
    const { data } = (await page.invoke(ORDERS, { status })).result;
    assert.deepEqual(data, { orders: ended.result.data.orders.filter(order => order.status === status), truncated: false });
  }
  const empty = await pageFor({ ...orderAnswers, getActiveOrdersV1: { orders: [] }, getPastOrdersV1: history([], false) }).invoke(ORDERS);
  assert.deepEqual(empty.result.data, { orders: [], truncated: false });
});

test('Uber Eats orders refuse a signed-out session and unreadable orders', async () => {
  const forbidden = refusal(403, 'fixture');
  const missing = refusal(3, 'errorString missing user uuid when fetching orders');
  const signedOut = [[{ getUserV1: { isLoggedIn: false } }, 1], [{ getUserV1: {} }, 1], [{ getUserV1: forbidden }, 1],
    [{ getActiveOrdersV1: missing }, 2], [{ getPastOrdersV1: missing }, 3]];
  for (const [answers, count] of signedOut) {
    const { result, requests } = await refuses(ORDERS, {}, { ...orderAnswers, ...answers }, 'ubereats-signed-out');
    assert.equal(result.code, 'RECIPE_LOGGED_OUT');
    assert.equal(requests.length, count);
  }
  const other = history([pastOrder(21)], false);
  other.ordersMap[uuid(21)].baseEaterOrder.uuid = uuid(22);
  const unreadable = [{ getActiveOrdersV1: {} }, { getActiveOrdersV1: { orders: [{}] } }, { getPastOrdersV1: {} }, { getPastOrdersV1: other },
    { getPastOrdersV1: { orderUuids: [uuid(21)], ordersMap: {}, meta: {} } },
    { getPastOrdersV1: history([pastOrder(21, { isCancelled: undefined })], false) },
    { getPastOrdersV1: history([pastOrder(21, { isCompleted: undefined })], false) }];
  for (const answers of unreadable) await refuses(ORDERS, {}, { ...orderAnswers, ...answers }, 'ubereats-response-shape-mismatch');
});

test('Uber Eats orders refuse an account that changes during the read', async () => {
  const cases = [[{ ...user, uuid: 'fixture-other-uuid' }, 'ubereats-account-changed'], [{ ...user, uuid: undefined }, 'ubereats-account-changed'],
    [{ isLoggedIn: false }, 'ubereats-signed-out']];
  for (const [later, reason] of cases) {
    const { requests } = await refuses(ORDERS, {}, { ...orderAnswers, getUserV1: (_body, index) => index ? later : user }, reason);
    assert.equal(requests.length, 5);
  }
  // Two answers without an ID do not show that the account stayed the same.
  await refuses(ORDERS, {}, { ...orderAnswers, getUserV1: { ...user, uuid: undefined } }, 'ubereats-account-changed');
});

const badge = (badgeType, text) => ({ badgeType, text });
const card = (number, meta, rating = '4.3') => ({ storeUuid: uuid(number), title: { text: 'Store ' + number }, meta, rating: { text: rating },
  actionUrl: '/store/store-' + number + '/' + shortId(uuid(number)) });
const row = (number, extra) => ({ id: uuid(number), name: 'Store ' + number, url: origin + '/store/store-' + number + '/' + shortId(uuid(number)),
  rating: 4.3, delivery_time: '', delivery_fee: '', sponsored: false, closed: false, pickup: false, section: '', ...extra });
const opens = [{ text: 'Opens 9:30 AM' }];
const pickup = '?diningMode=PICKUP';
const tracked = (storeAvailablityState, isOrderable) => ({ storePayload: { storeAvailablityState, isOrderable } });
// The shelf of shops uses a plain title, has no rating and keeps the state under another name.
const shop = (number, meta, trackingCode) => ({ ...card(number, meta), title: 'Store ' + number, rating: undefined, trackingCode });
const feed = extra => ({ title: '\u201cPizza & P\u00e2t\u00e9\u201d', currencyCode: 'EUR', meta: { offset: 78, hasMore: true }, feedItems: [
  { type: 'REGULAR_CAROUSEL', carousel: { header: { title: { text: 'More near you' } }, stores: [card(1, []), card(4, [badge('CLOSED', 'Closed')], ''),
    { ...card(5, [badge('FARE', '1.99 Delivery Fee')]), meta2: opens }] } },
  { type: 'DIVIDER' },
  { type: 'FEATURED_STORES', payload: { header: { title: { text: 'Stores near you' } }, stores: [shop(1, [], tracked('NOT_ACCEPTING_ORDERS', true)),
    shop(7, [badge('ETD', '70 min')], tracked('NOT_ACCEPTING_ORDERS', true)), shop(8, [badge('ETD', 'by 10:00 AM')], tracked('STORE_CLOSED', false))] } },
  { type: 'REGULAR_STORE', store: card(1, [badge('SPONSORED', 'Sponsored'), badge('FARE', '1.99 Delivery Fee'), badge('ETD', '20 min')]) },
  { type: 'REGULAR_STORE', store: { ...card(2, [badge('MembershipBenefit', '0 Delivery Fee'), badge('ETD', '11:13PM')], 'New'), meta2: opens } },
  { type: 'MINI_STORE_WITH_ITEMS', miniStoreWithItems: { store: card(3, null), items: [] } },
  { type: 'REGULAR_STORE', store: { ...card(6, [badge('DISTANCE', '8.6 km')]), actionUrl: card(6).actionUrl + pickup, meta2: [] } }
], ...extra });
const rows = [row(1, { sponsored: true, delivery_fee: '1.99 Delivery Fee', delivery_time: '20 min' }),
  row(2, { delivery_fee: '0 Delivery Fee', delivery_time: '11:13PM', rating: null }), row(3),
  row(6, { url: row(6).url + pickup, pickup: true }), row(4, { closed: true, rating: null, section: 'More near you' }),
  row(5, { closed: true, delivery_fee: '1.99 Delivery Fee', section: 'More near you' }),
  row(7, { delivery_time: '70 min', rating: null, section: 'Stores near you' }), row(8, { closed: true, rating: null, section: 'Stores near you' })];
const askSearch = query => ['getSearchFeedV1', { userQuery: query, date: '', startTime: 0, endTime: 0, sortAndFilters: [], vertical: 'ALL',
  searchSource: 'SEARCH_BAR', displayType: 'SEARCH_RESULTS', searchType: 'GLOBAL_SEARCH', keyName: '', cacheKey: '', recaptchaToken: '' }];
const askFeed = ['getFeedV1', { cacheKey: '', feedSessionCount: { announcementCount: 0, announcementLabel: '' } }];

test('Uber Eats restaurant search returns the results for the delivery address on the site', async () => {
  const { result, requests } = await pageFor({ getUserV1: user, getSearchFeedV1: feed() }).checkGuards(RESTAURANTS, { query: ' pizza & pate ' });
  assert.deepEqual(result.data, { restaurants: rows, truncated: true });
  assert.deepEqual(sent(requests), [askUser, askSearch('pizza & pate')]);

  const page = pageFor({ getFeedV1: feed({ title: 'All stores', isInServiceArea: true, meta: { hasMore: false } }) });
  const home = await page.checkGuards(RESTAURANTS);
  assert.deepEqual(home.result.data, { restaurants: rows, truncated: false });
  assert.deepEqual(sent(home.requests), [askFeed]);
  const limited = await page.invoke(RESTAURANTS, { query: ' ', limit: 2 });
  assert.deepEqual(limited.result.data, { restaurants: rows.slice(0, 2), truncated: true });
});

test('Uber Eats restaurants tell a closed store from one that does not deliver now', async () => {
  const ahead = badge('CLOSED_ETA', 'Schedule ahead');
  const opening = badge('ETD', 'Opens 11:00 AM \u2022 Schedule ahead');
  const unavailable = badge('ETD', 'Currently unavailable');
  const promotion = [badge('SIGNPOSTS', 'Items on sale')];
  const cases = [
    // The site gives this state to stores that are open.
    [[badge('ETD', '13 min')], promotion, tracked('NOT_ACCEPTING_ORDERS', true), false, '13 min'],
    [[unavailable], [], tracked('NOT_ACCEPTING_ORDERS', false), false, ''],
    [[ahead], promotion, tracked('NO_COURIERS_NEARBY', false), false, ''],
    [[ahead, unavailable], promotion, tracked('NO_COURIERS_NEARBY', false), false, ''],
    [[ahead, opening], promotion, tracked('STORE_CLOSED', false), true, ''],
    [[badge('CLOSED', 'Closed')], [], tracked('STORE_CLOSED', false), true, ''],
    [[badge('ETD', 'Too far to deliver')], [{ text: 'Too far to deliver' }], tracked('TOO_FAR_TO_DELIVER', false), false, ''],
    // Some answers have no state.
    [[badge('CLOSED', 'Closed')], [], null, true, ''],
    [[], opens, null, true, ''],
    [[badge('DISTANCE', '8.6 km')], promotion, null, false, ''],
    [[ahead, unavailable], promotion, null, false, '']
  ];
  const feedItems = cases.map(([meta, meta2, tracking], index) => ({ type: 'REGULAR_STORE', store: { ...card(index + 1, meta), meta2, tracking } }));
  const { data } = (await pageFor({ getFeedV1: feed({ feedItems }) }).invoke(RESTAURANTS)).result;
  assert.deepEqual(data.restaurants.map(store => [store.closed, store.delivery_time]), cases.map(entry => entry.slice(3)));
});

test('Uber Eats restaurants use the address on the site and never another one', async () => {
  const answers = { getFeedV1: feed() };
  for (const address of [' ', '7 fixture row', '7 Fixture Row, Exampleton', 'Exampleton, EX 00001', 'Fixture Station, Exampleton']) {
    assert.equal((await pageFor(answers).invoke(RESTAURANTS, { address })).result.success, true, address);
  }
  for (const field of ['eaterFormattedAddress', 'address1', 'address2', 'title', 'subtitle']) {
    const page = pageFor(answers, { cookies: cookies({ ...place, address: { [field]: 'Fixture Station' } }) });
    assert.equal((await page.invoke(RESTAURANTS, { address: 'Fixture Station' })).result.success, true, field);
  }
  for (const address of ['70 Fixture Row, Exampleton', '7 Fixture Row, Otherville', '7 Fixt', 'Fixture Row 7']) {
    const { result, requests } = await refuses(RESTAURANTS, { address }, {}, 'ubereats-delivery-address-differs');
    assert.deepEqual(requests, []);
    assert.ok(!JSON.stringify(result).includes('Exampleton'), 'The refusal must not reveal the address on the site');
  }
  const missing = ['sid=' + session, cookies(null), cookies({ ...place, latitude: undefined }), cookies({ ...place, longitude: '1' }),
    cookies() + '; ' + cookies(), 'uev2.loc=broken'];
  for (const value of missing) {
    assert.deepEqual((await refuses(RESTAURANTS, {}, {}, 'ubereats-delivery-address-missing', { cookies: value })).requests, []);
  }
});

test('Uber Eats restaurants refuse an answer to another question', async () => {
  const cases = [[feed({ title: 'All stores' }), 'ubereats-search-changed'], [feed({ title: undefined }), 'ubereats-search-changed'],
    [feed({ title: '\u201cpizza\u201d', isInServiceArea: false }), 'ubereats-outside-service-area'],
    [feed({ feedItems: undefined }), 'ubereats-response-shape-mismatch'],
    [feed({ feedItems: [{ type: 'REGULAR_STORE' }] }), 'ubereats-response-shape-mismatch'],
    [feed({ feedItems: [{ type: 'REGULAR_STORE', store: { title: { text: 'Store 1' } } }] }), 'ubereats-response-shape-mismatch']];
  for (const [answer, reason] of cases) await refuses(RESTAURANTS, { query: 'pizza' }, { getUserV1: user, getSearchFeedV1: answer }, reason);
});

test('Uber Eats restaurants search only for a signed-in user', async () => {
  // Signed out, the site has answered a search for pizza with stores like these, under the title of a real answer.
  const stores = ['Fixture Mart', 'Fixture Crafts'].map((title, index) => ({ type: 'REGULAR_STORE',
    store: { ...card(index + 1, [badge('ETD', '30 min')]), title: { text: title } } }));
  const unrelated = feed({ title: '\u201cpizza\u201d', feedItems: stores });
  for (const visitor of [{ isLoggedIn: false }, {}, refusal(403, 'fixture')]) {
    const { result, requests } = await refuses(RESTAURANTS, { query: 'pizza' }, { getUserV1: visitor, getSearchFeedV1: unrelated }, 'ubereats-signed-out');
    assert.equal(result.code, 'RECIPE_LOGGED_OUT');
    assert.deepEqual(sent(requests), [askUser]);
  }
});

test('Uber Eats reads keep the locale of the tab', async () => {
  const cases = [['/', ''], ['/fr-en/feed', '?localeCode=fr-en'], ['/mx', '?localeCode=mx'], ['/store/fixture/1', '']];
  for (const [path, query] of cases) {
    const { requests } = await pageFor({ getFeedV1: feed() }, { url: origin + path }).invoke(RESTAURANTS);
    assert.deepEqual(requests.map(request => request.url), [origin + '/_p/api/getFeedV1' + query]);
  }
});
