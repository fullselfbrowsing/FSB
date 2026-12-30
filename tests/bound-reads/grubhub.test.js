'use strict';

const assert = require('node:assert/strict');
const { test } = require('node:test');
const { createBoundReadPage } = require('../helpers/bound-read-harness.js');

const origin = 'https://www.grubhub.com';
const api = 'https://api-gtm.grubhub.com';
const LIST = 'grubhub.list_restaurants';
const DETAIL = 'grubhub.get_restaurant';
const ORDERS = 'grubhub.list_orders';

const DINER = '00112233-4455-6677-8899-aabbccddeeff';
const DINER_BASE64URL = 'ABEiM0RVZneImaq7zN3u_w';
const OTHER_DINER = '00112233-4455-6677-8899-aabbccddee00';
const token = 'fixture-session-token';

const HOUR = 60 * 60 * 1000;
const now = Date.now();
const at = hours => new Date(now + hours * HOUR).toISOString();

const pageFor = (respond, options) => createBoundReadPage({ app: 'grubhub', url: origin + '/', secrets: [token], respond, ...options });
const pathOf = url => new URL(url).pathname;
const queryOf = url => [...new URL(url).searchParams].map(entry => entry.join('=')).join('&');

test('Grubhub reads declare only the routes they need', () => {
  const { handlers } = pageFor();
  for (const [slug, paths] of [[LIST, ['/geocode', '/restaurants/search/search_listing']], [DETAIL, ['/restaurants/*']],
    [ORDERS, ['/session', '/carts', '/diners/*/search_listing']]]) {
    assert.deepEqual(handlers[slug].boundRead.requests, paths.map(path => ({ method: 'GET', origin: api, path, credentials: 'include' })));
  }
});

async function refuses(page, slug, args, reason, code = 'RECIPE_DOM_FALLBACK_PENDING') {
  const { result, requests } = await page.invoke(slug, args);
  assert.deepEqual([result.success, result.reason, result.code, result.data], [false, reason, code, undefined]);
  return requests;
}

// Search rows and places carry the fields that the site and public clients read.
const searchRow = (id, extra) => ({ restaurant_id: String(id), name: 'Fixture Kitchen ' + id, cuisines: ['Pizza', 'Italian'],
  ratings: { actual_rating_value: 4.62, rating_count: 210, too_few: false }, open: true, delivery: true,
  delivery_fee: { price: 299, currency: 'USD' }, delivery_time_estimate: 35, logo: 'https://media.fixture.example/logo.png', ...extra });
const kitchen = (id, extra) => ({ id: String(id), name: 'Fixture Kitchen ' + id, cuisines: ['Pizza', 'Italian'],
  rating: 4.62, is_open: true, delivery_fee: 2.99, delivery_minutes: 35, ...extra });
const listing = (results, totalPages = 1) => ({ results, pager: { current_page: 1, total_pages: totalPages }, stats: { total_results: results.length } });
const place = (extra) => ({ street_address1: '100 Example Ave', address_locality: 'New York', address_region: 'NY',
  postal_code: '10018', latitude: '40.7536', longitude: '-73.9846', types: ['street_address'], ...extra });
const searchQuery = 'orderMethod=delivery&locationMode=DELIVERY&facetSet=umamiV6&sortSetId=umamiV3&pageSize=36&pageNum=1'
  + '&hideHateos=true&searchMetrics=true&countOmittingTimes=true&sponsoredSize=0&location=POINT(-73.9846 40.7536)&preciseLocation=true';
const respondSearch = (rows, places = [place()]) => ({ url }) => {
  if (pathOf(url) === '/geocode') return { json: places };
  if (pathOf(url) === '/restaurants/search/search_listing') return { json: listing(rows) };
};

test('Grubhub restaurants are listed for an address', async () => {
  const rows = [searchRow(101), searchRow(102, { ratings: { actual_rating_value: 5, too_few: true }, open: false, delivery_fee: { price: 0 } }),
    { restaurant_id: 103, name: 'Fixture Corner' }];
  const page = pageFor(respondSearch(rows, [place({ types: ['locality'], latitude: '1' }), place()]));
  const { result, requests } = await page.checkGuards(LIST, { address: ' 100 Example Ave & 7th, NY ', query: ' thin crust ' });
  assert.deepEqual(result.data, { restaurants: [kitchen(101), kitchen(102, { rating: null, is_open: false, delivery_fee: 0 }),
    { id: '103', name: 'Fixture Corner', cuisines: [], rating: null, is_open: null, delivery_fee: null, delivery_minutes: null }],
  has_more: false });
  assert.deepEqual(requests.map(({ url }) => [pathOf(url), queryOf(url)]), [
    ['/geocode', 'address=100 Example Ave & 7th, NY'],
    ['/restaurants/search/search_listing', searchQuery + '&queryText=thin crust']
  ]);
  for (const request of requests) {
    assert.deepEqual([new URL(request.url).origin, request.method, request.credentials, request.headers],
      [api, 'GET', 'include', { Accept: 'application/json' }]);
  }
});

test('Grubhub restaurants use the position in the open search page when no address is given', async () => {
  const respond = respondSearch([searchRow(101)]);
  const shown = origin + '/search?orderMethod=delivery&latitude=40.7536&longitude=-73.9846&preciseLocation=true';
  const { result, requests } = await pageFor(respond, { url: shown }).invoke(LIST, {});
  assert.deepEqual(result.data, { restaurants: [kitchen(101)], has_more: false });
  assert.deepEqual(requests.map(({ url }) => queryOf(url)), [searchQuery + '&sorts=default']);

  for (const url of [origin + '/', origin + '/search?latitude=40.7536', origin + '/restaurant/fixture/101?latitude=40.7536&longitude=-73.9846',
    origin + '/search/fixture?latitude=40.7536&longitude=-73.9846']) {
    assert.deepEqual(await refuses(pageFor(respond, { url }), LIST, {}, 'grubhub-address-required', 'RECIPE_SCHEMA_INVALID'), []);
  }
  for (const position of ['latitude=140&longitude=-73.9846', 'latitude=40.7536&longitude=-273.9846']) {
    assert.deepEqual(await refuses(pageFor(respond, { url: origin + '/search?' + position }), LIST, {}, 'grubhub-location-invalid'), []);
  }
});

test('Grubhub restaurants refuse an address without one clear position', async () => {
  const args = { address: '100 Example Ave' };
  assert.deepEqual(await refuses(pageFor(), LIST, { address: '  ' }, 'grubhub-address-required', 'RECIPE_SCHEMA_INVALID'), []);
  for (const [places, reason, code] of [
    [[], 'grubhub-address-not-found', 'RECIPE_SCHEMA_INVALID'],
    [[place(), place({ latitude: '42.7882', address_locality: 'Holland' })], 'grubhub-address-ambiguous', 'RECIPE_SCHEMA_INVALID'],
    [[place({ latitude: null })], 'grubhub-location-invalid'],
    [{ error: 'fixture' }, 'grubhub-geocode-shape-mismatch']
  ]) {
    const requests = await refuses(pageFor(respondSearch([searchRow(101)], places)), LIST, args, reason, code);
    assert.deepEqual(requests.map(({ url }) => pathOf(url)), ['/geocode']);
  }
  // A town has no street-level match, and one place listed twice is still one place.
  for (const places of [[place({ types: ['locality'] })], [place(), place({ types: ['premise'] })]]) {
    assert.equal((await pageFor(respondSearch([searchRow(101)], places)).invoke(LIST, args)).result.success, true);
  }
});

test('Grubhub restaurants follow the pages up to the limit and say when more exist', async () => {
  const respond = ({ url }) => {
    if (pathOf(url) === '/geocode') return { json: [place()] };
    const first = (Number(new URL(url).searchParams.get('pageNum')) - 1) * 36;
    return { json: listing(Array.from({ length: 36 }, (_, index) => searchRow(first + index + 1)), 2) };
  };
  for (const [limit, count, sent, hasMore] of [[undefined, 20, 1, true], [2, 2, 1, true], [36, 36, 1, true], [50, 50, 2, true]]) {
    const { result, requests } = await pageFor(respond).invoke(LIST, { address: 'x', ...(limit && { limit }) });
    assert.deepEqual([result.data.restaurants.length, requests.length - 1, result.data.has_more], [count, sent, hasMore]);
    assert.equal(result.data.restaurants.at(-1).id, String(count));
  }
  for (const json of [{}, { results: [] }, { ...listing([]), results: null }, listing([{ name: 'No ID' }]), listing([{ restaurant_id: '1' }])]) {
    const page = pageFor(({ url }) => ({ json: pathOf(url) === '/geocode' ? [place()] : json }));
    await refuses(page, LIST, { address: 'x' }, 'grubhub-search-shape-mismatch');
  }
});

// The layout follows Grubhub's partner documentation: articles 115005145266, 115004586863 and, for the delivery
// and pickup prices, 360028811992.
const amount = value => ({ amount: value, currency: 'USD' });
const detail = {
  restaurant_availability: { restaurant_id: '101', open: true, open_delivery: true, open_pickup: false, available_for_delivery: true,
    delivery_fee: amount(0) },
  restaurant: { id: '101', name: 'Fixture Kitchen', address: { locality: 'Holland', region: 'MI' }, menu_category_list: [
    { id: 7, name: 'Pizza', menu_item_list: [
      { id: '71', name: 'Cheese Pizza', description: '', price: amount(0), minimum_price_variation: amount(100),
        maximum_price_variation: amount(45100), available: true },
      { id: 72, name: 'White Pizza', description: 'Ricotta', price: amount(1250), minimum_price_variation: amount(0), available: true }
    ] },
    { id: 8, name: 'Drinks', menu_item_list: [{ id: '81', name: 'Water', price: amount(0) }, { id: '82', name: 'Tea' }] },
    { id: 9, name: 'Tacos', menu_item_list: [
      { id: '91', name: 'Taco Box', price: amount(1299), delivery_price: amount(1429), pickup_price: amount(1299),
        minimum_price_variation: amount(1299), delivery_minimum_price_variation: amount(1579), pickup_minimum_price_variation: amount(1299) },
      { id: '92', name: 'Soft Taco', price: amount(599), delivery_price: amount(549), pickup_price: amount(599),
        minimum_price_variation: amount(599), delivery_minimum_price_variation: null }
    ] }
  ] }
};

test('Grubhub returns one restaurant with its menu', async () => {
  const { result, requests } = await pageFor(() => ({ json: detail })).checkGuards(DETAIL, { restaurant_id: '101' });
  assert.deepEqual(result.data, { restaurant: { id: '101', name: 'Fixture Kitchen', is_open: true, menu: [
    { id: '71', name: 'Cheese Pizza', category: 'Pizza', description: '', price: 1 },
    { id: '72', name: 'White Pizza', category: 'Pizza', description: 'Ricotta', price: 12.5 },
    { id: '81', name: 'Water', category: 'Drinks', description: '', price: 0 },
    { id: '82', name: 'Tea', category: 'Drinks', description: '', price: null },
    { id: '91', name: 'Taco Box', category: 'Tacos', description: '', price: 15.79 },
    { id: '92', name: 'Soft Taco', category: 'Tacos', description: '', price: 5.49 }
  ] } });
  assert.deepEqual(requests.map(({ method, url, credentials }) => ({ method, url, credentials })), [{ method: 'GET', credentials: 'include',
    url: api + '/restaurants/101?orderType=standard&version=4&variationId=rtpFreeItems&hideChoiceCategories=true'
      + '&hideUnavailableMenuItems=true&hideMenuItems=false' }]);
  // Open for pickup only is closed for delivery. The general flag counts when there is no delivery flag.
  for (const [availability, isOpen] of [[{ open: true, open_delivery: false, open_pickup: true }, false], [{ open: false }, false],
    [{ open: true }, true], [undefined, null]]) {
    const { result: shown } = await pageFor(() => ({ json: { ...detail, restaurant_availability: availability } })).invoke(DETAIL, { restaurant_id: '101' });
    assert.equal(shown.data.restaurant.is_open, isOpen, JSON.stringify(availability));
  }
});

test('Grubhub refuses a restaurant that is not the requested one', async () => {
  const args = { restaurant_id: '101' };
  for (const id of ['search', '../session', '101/menu_items', ' 101', '1e3']) {
    const requests = await refuses(pageFor(), DETAIL, { restaurant_id: id }, 'grubhub-restaurant-id-invalid', 'RECIPE_SCHEMA_INVALID');
    assert.deepEqual(requests, []);
  }
  // A removed restaurant must not count as a retired route.
  for (const status of [404, 410]) await refuses(pageFor(() => ({ status })), DETAIL, args, 'grubhub-restaurant-unavailable');
  await refuses(pageFor(() => ({ json: { ...detail, restaurant: { ...detail.restaurant, id: '102' } } })), DETAIL, args, 'grubhub-restaurant-mismatch');
  for (const restaurant of [undefined, { id: '101' }, { ...detail.restaurant, menu_category_list: null },
    { ...detail.restaurant, menu_category_list: [{ id: 7 }] }]) {
    await refuses(pageFor(() => ({ json: { restaurant } })), DETAIL, args, 'grubhub-restaurant-shape-mismatch');
  }
});

// The site's own sample order has state COMPLETED and order_status CONFIRMED, so neither alone means delivered.
const order = (id, placed, extra) => ({ id, order_number: '90000000000000' + id, time_placed: at(placed), start_time: at(placed),
  when_for: at(placed), asap: true, scheduled: false, state: 'COMPLETED', order_status: 'CONFIRMED', charges: { diner_grand_total: 2475 },
  restaurants: [{ id: '101', name: 'Fixture Kitchen' }], fulfillment_info: { type: 'DELIVERY', delivery_info: { phone: '555-0100' } }, ...extra });
const signedIn = { localStorage: { 'ngStorage-account': { ud_id: DINER_BASE64URL, dinerReturning: true } } };
const session = (udId = DINER) => ({ json: { credential: { ud_id: udId, email: 'ada@fixture.example' }, session_handle: { access_token: token } } });
const respondOrders = (upcoming, past, extra, carts) => ({ url }) => {
  if (pathOf(url) === '/session') return session();
  if (pathOf(url) === '/carts') return { json: { carts } };
  if (pathOf(url) === '/diners/' + DINER + '/search_listing') {
    return { json: { ...listing(new URL(url).searchParams.get('facet') === 'scheduled:true' ? upcoming : past), ...extra } };
  }
};

test('Grubhub lists the orders of the signed-in diner with their status', async () => {
  const due = at(20);
  const upcoming = [order('u1', -1, { asap: false, scheduled: true, when_for: due, order_status: 'ANTICIPATED' }),
    order('u2', -30, { asap: false, scheduled: true, when_for: due, state: 'CANCELLED' })];
  const past = [order('p1', -1, { order_status: 'OUT_FOR_DELIVERY' }), order('p2', -2, { order_status: 'FULFILLED' }), order('p3', -48),
    order('p4', -1, { state: 'POSTCHECKOUT_CANCELLED' }), order('p5', -1, { order_status: 'REJECTED' }),
    // Ordered days ahead and due an hour ago.
    order('p6', -72, { asap: false, when_for: at(-1), restaurants: [{ name: 'Fixture Kitchen' }, { name: 'Second Kitchen' }] }),
    order('p7', -1, { order_status: 'COMPLETED' }), order('p8', -1, { order_status: 'CANCELED' })];
  const page = pageFor(respondOrders(upcoming, past), signedIn);
  const { result, requests } = await page.checkGuards(ORDERS);
  assert.deepEqual(result.data.orders.map(({ id, status }) => id + ' ' + status),
    ['u1 active', 'u2 cancelled', 'p1 active', 'p2 completed', 'p3 completed', 'p4 cancelled', 'p5 cancelled', 'p6 active',
      'p7 completed', 'p8 cancelled']);
  assert.deepEqual(result.data.orders[0], { id: 'u1', status: 'active', order_status: 'ANTICIPATED', restaurant_name: 'Fixture Kitchen',
    total: 24.75, placed_at: upcoming[0].time_placed, scheduled_for: due });
  assert.deepEqual([result.data.orders[2].scheduled_for, result.data.orders[7].restaurant_name], [null, 'Fixture Kitchen, Second Kitchen']);
  assert.deepEqual([result.data.has_more, result.data.omits_grocery_orders], [false, false]);
  const query = scheduled => 'pageNum=1&pageSize=20&facet=scheduled:' + scheduled + '&facet=orderType:ALL&includePartnerOrders=true&sorts=default';
  assert.deepEqual(requests.map(({ url }) => [pathOf(url), queryOf(url)]), [['/session', ''], ['/carts', ''],
    ['/diners/' + DINER + '/search_listing', query(true)], ['/diners/' + DINER + '/search_listing', query(false)]]);
  for (const request of requests) {
    assert.deepEqual([new URL(request.url).origin, request.method, request.credentials, request.headers],
      [api, 'GET', 'include', { Accept: 'application/json' }]);
  }
  for (const [status, ids] of [['active', 'u1 p1 p6'], ['completed', 'p2 p3 p7'], ['cancelled', 'u2 p4 p5 p8']]) {
    const filtered = await page.invoke(ORDERS, { status });
    assert.equal(filtered.result.data.orders.map(({ id }) => id).join(' '), ids);
  }
});

test('Grubhub orders stop being active four hours after they were placed or due', async () => {
  const running = { order_status: 'OUT_FOR_DELIVERY' };
  const ahead = hours => ({ asap: false, when_for: at(hours) });
  const past = [order('placed in', -3.9, running), order('placed out', -4.1, running), order('due in', -72, ahead(-3.9)), order('due out', -72, ahead(-4.1))];
  const { result } = await pageFor(respondOrders([], past), signedIn).invoke(ORDERS, {});
  assert.deepEqual(result.data.orders.map(({ id, status }) => id + ' ' + status),
    ['placed in active', 'placed out completed', 'due in active', 'due out completed']);
});

// The layout follows the GET /carts example in partner article 115004586823. State and status come from the site's scripts.
const CART_ID = 'ASNFZ4mrze8BI0VniavN7w';
const CART_UUID = '01234567-89ab-cdef-0123-456789abcdef';
const cart = (id, due, extra) => ({ id, diner_id: DINER_BASE64URL, group_id: id, when_for: at(due), currency: 'USD',
  charges: { lines: { diner_total: 2000, line_items: [] }, diner_subtotal: 2000, diner_grand_total: 2475 }, restaurant_ids: ['101'],
  restaurants: [{ id: '101', name: 'Fixture Kitchen', badges: [] }], time_placed: at(-30), edit_window_close: null,
  state: 'CHECKOUT_COMPLETE', status: 'FUTURE_SCHEDULED', asap: false, ...extra });
const cartMap = (...rows) => Object.fromEntries(rows.map(row => [row.id, row]));

test('Grubhub lists scheduled orders that are still carts', async () => {
  const carts = cartMap(cart(CART_ID, 20), cart('c2', 30, { status: 'FUTURE_CANCELLED' }), cart('c3', -48, { status: 'FUTURE_PROCESS_FAILED' }),
    cart('c4', 1, { asap: true, time_placed: null, status: 'ASAP_PROCESSED' }),
    // The bag the diner is filling is not an order.
    cart('open', 1, { state: 'ACTIVE', status: 'ACTIVE', asap: true, time_placed: null, charges: null, restaurant_ids: [], restaurants: [] }));
  const list = async (past, args, upcoming = []) =>
    (await pageFor(respondOrders(upcoming, past, {}, carts), signedIn).invoke(ORDERS, args)).result.data;
  const { orders, has_more: hasMore } = await list([order('p1', -48)], {});
  assert.deepEqual(orders.map(({ id, status }) => id + ' ' + status),
    [CART_ID + ' active', 'c2 cancelled', 'c3 active', 'c4 active', 'p1 completed']);
  assert.deepEqual(orders[0], { id: CART_ID, status: 'active', order_status: 'FUTURE_SCHEDULED', restaurant_name: 'Fixture Kitchen',
    total: 24.75, placed_at: carts[CART_ID].time_placed, scheduled_for: carts[CART_ID].when_for });
  assert.equal(hasMore, false);
  assert.deepEqual((await list([], { status: 'active' })).orders.map(({ id }) => id), [CART_ID, 'c3', 'c4']);

  // The history writes the same ID as a UUID, and what it says about the order counts.
  const sent = [order(CART_UUID, -30, { asap: false, when_for: at(-1), order_status: 'FULFILLED' })];
  assert.deepEqual((await list(sent, {})).orders.map(({ id, status }) => id + ' ' + status).slice(0, 2), [CART_UUID + ' completed', 'c2 cancelled']);
  assert.deepEqual((await list(sent, { status: 'active' })).orders.map(({ id }) => id), ['c3', 'c4']);

  // That also holds when the carts alone reach the limit, and for an order in the scheduled list.
  const stopped = [order(CART_UUID, -30, { asap: false, scheduled: true, when_for: at(20), state: 'CANCELLED' })];
  for (const [upcoming, past, status] of [[[], sent, 'completed'], [stopped, [], 'cancelled']]) {
    const first = async args => (await list(past, { limit: 1, ...args }, upcoming)).orders.map(row => row.id + ' ' + row.status);
    assert.deepEqual([await first(), await first({ status: 'active' })], [[CART_UUID + ' ' + status], ['c3 active']]);
  }
  const only = await pageFor(respondOrders([], [], {}, cartMap(cart(CART_ID, 20))), signedIn).invoke(ORDERS, { limit: 1 });
  assert.deepEqual([only.result.data.orders.length, only.result.data.has_more], [1, false]);
});

test('Grubhub orders are refused when the carts cannot be read', async () => {
  const past = respondOrders([], [order('p1', -1)]);
  const withCarts = fixture => pageFor(request => pathOf(request.url) === '/carts' ? fixture : past(request), signedIn);
  for (const json of [[], { carts: { c1: { state: 'CHECKOUT_COMPLETE' } } }, { carts: cartMap(cart('c1', 20, { restaurants: null })) }]) {
    const requests = await refuses(withCarts({ json }), ORDERS, {}, 'grubhub-carts-shape-mismatch');
    assert.deepEqual(requests.map(({ url }) => pathOf(url)), ['/session', '/carts']);
  }
  const { result } = await withCarts({ status: 403 }).invoke(ORDERS, {});
  assert.deepEqual([result.success, result.code, result.data], [false, 'RECIPE_FORBIDDEN', undefined]);
  // A diner without a cart.
  for (const json of [{}, { carts: null }, { carts: {} }]) {
    assert.equal((await withCarts({ json }).invoke(ORDERS, {})).result.data.orders.length, 1);
  }
});

test('Grubhub order lists follow the pages and say when they are incomplete', async () => {
  const respond = ({ url }) => {
    if (pathOf(url) === '/session') return session();
    if (pathOf(url) === '/carts') return { json: { carts: {} } };
    const query = new URL(url).searchParams;
    if (query.get('facet') === 'scheduled:true') return { json: listing([], 0) };
    const first = (Number(query.get('pageNum')) - 1) * 20;
    return { json: listing(Array.from({ length: 20 }, (_, index) => order('p' + (first + index), -48)), 9) };
  };
  for (const [args, count, pages, hasMore] of [[{}, 20, 1, true], [{ limit: 3 }, 3, 1, true], [{ limit: 50 }, 50, 3, true],
    [{ status: 'cancelled' }, 0, 5, true], [{ status: 'active' }, 0, 5, true]]) {
    const { result, requests } = await pageFor(respond, signedIn).invoke(ORDERS, args);
    assert.deepEqual([result.data.orders.length, requests.length - 3, result.data.has_more], [count, pages, hasMore], JSON.stringify(args));
  }
  // An order made days ahead can be on a later page and still be on its way.
  const older = ({ url }) => {
    const fixture = respond({ url });
    if (new URL(url).searchParams.get('pageNum') !== '2') return fixture;
    return { json: listing([order('late', -72, { asap: false, when_for: at(-1), order_status: 'OUT_FOR_DELIVERY' })], 2) };
  };
  const active = await pageFor(older, signedIn).invoke(ORDERS, { status: 'active' });
  assert.deepEqual([active.result.data.orders.map(({ id }) => id), active.result.data.has_more], [['late'], false]);
  const last = await pageFor(respondOrders([], [order('p1', -5), order('p2', -6), order('p3', -7)]), signedIn).invoke(ORDERS, { limit: 2 });
  assert.deepEqual([last.result.data.orders.map(({ id }) => id), last.result.data.has_more], [['p1', 'p2'], true]);
  const grocery = await pageFor(respondOrders([], [], { partner_results: [{}] }), signedIn).invoke(ORDERS, {});
  assert.deepEqual(grocery.result.data, { orders: [], has_more: false, omits_grocery_orders: true });
  // One page with grocery orders is enough, whichever list it is in and whatever follows.
  for (const shown of ['true', 'false']) {
    const mixed = ({ url }) => {
      const query = new URL(url).searchParams;
      if (!query.has('pageNum')) return respondOrders([], [])({ url });
      const first = query.get('facet') === 'scheduled:' + shown && query.get('pageNum') === '1';
      return { json: { ...listing([], 2), partner_results: first ? [{}] : [] } };
    };
    const { result, requests } = await pageFor(mixed, signedIn).invoke(ORDERS, {});
    assert.deepEqual([result.data.omits_grocery_orders, requests.length], [true, 6], shown);
  }
});

test('Grubhub orders need the diner that the tab shows', async () => {
  for (const localStorage of [{}, { 'ngStorage-account': 'null' }, { 'ngStorage-account': '{' }, { 'ngStorage-account': {} }]) {
    assert.deepEqual(await refuses(pageFor(respondOrders([], []), { localStorage }), ORDERS, {}, 'grubhub-signed-out', 'RECIPE_LOGGED_OUT'), []);
  }
  for (const [json, reason, code] of [
    [{ credential: null, session_handle: { access_token: token } }, 'grubhub-signed-out', 'RECIPE_LOGGED_OUT'],
    [{ credential: { email: 'guest@fixture.example' } }, 'grubhub-signed-out', 'RECIPE_LOGGED_OUT'],
    [{ credential: { ud_id: OTHER_DINER } }, 'grubhub-account-mismatch'],
    [{ credential: { ud_id: 'fixture' } }, 'grubhub-account-mismatch']
  ]) {
    const requests = await refuses(pageFor(() => ({ json }), signedIn), ORDERS, {}, reason, code);
    assert.deepEqual(requests.map(({ url }) => pathOf(url)), ['/session']);
  }
  for (const udId of [DINER, DINER.toUpperCase(), DINER_BASE64URL]) {
    const page = pageFor(respondOrders([], []), { localStorage: { 'ngStorage-account': { ud_id: udId } } });
    assert.equal((await page.invoke(ORDERS, {})).result.success, true, udId);
  }
});

test('Grubhub reads report a refused request and do not repeat it', async () => {
  for (const [slug, args] of [[LIST, { address: 'x' }], [DETAIL, { restaurant_id: '101' }], [ORDERS, {}]]) {
    const { result, requests } = await pageFor(() => ({ status: 403, json: { error: 'blocked' } }), signedIn).invoke(slug, args);
    assert.deepEqual([result.success, result.code, requests.length], [false, 'RECIPE_FORBIDDEN', 1]);
  }
});

test('Grubhub refuses a malformed order list and bad arguments', async () => {
  for (const extra of [{ results: null }, { pager: null }, { results: [{}] }, { results: [order('', -1)] },
    { results: [{ ...order('p1', -1), restaurants: null }] }, { results: [{ ...order('p1', -1), time_placed: 'soon' }] }]) {
    await refuses(pageFor(respondOrders([], [], extra), signedIn), ORDERS, {}, 'grubhub-orders-shape-mismatch');
  }
  const page = pageFor(undefined, signedIn);
  for (const [slug, args] of [[ORDERS, { status: 'late' }], [ORDERS, { limit: 0 }], [LIST, { limit: 51 }], [DETAIL, {}], [DETAIL, { restaurant_id: 101 }]]) {
    for (const tier of ['T1a', 'T1b']) {
      const { result, requests } = await page.run(slug, args, { tier });
      assert.deepEqual([result.success, result.code, requests], [false, 'RECIPE_SCHEMA_INVALID', []]);
    }
  }
});
