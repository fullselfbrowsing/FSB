'use strict';

const assert = require('node:assert/strict');
const { test } = require('node:test');
const { createBoundReadPage } = require('../helpers/bound-read-harness.js');

const origin = 'https://www.eventbrite.com';
const SEARCH = 'eventbrite.search_events';
const EVENT = 'eventbrite.get_event';
const ORDERS = 'eventbrite.list_orders';
const csrf = 'fixture-csrf-value';
const email = 'ada@fixture.example';
const secrets = [csrf, email, 'Ada', 'fixture-barcode', 'fixture-user-id'];

// The state script that Eventbrite's search and account pages carry on one line.
const stateScript = user => '\n    window.__SERVER_DATA__ = ' + JSON.stringify({ env: 'fixture; }', user }) + ';\n    window.other = {};\n';
const pageFor = (respond, options = {}) => createBoundReadPage({ app: 'eventbrite', url: origin + '/d/online/pottery/',
  cookies: 'G=fixture; csrftoken=' + csrf, secrets, respond, ...options });
const money = (major, currency = 'USD') => ({ display: major, currency, value: Math.round(Number(major) * 100), major_value: major });
const time = local => ({ timezone: 'America/Chicago', utc: local + 'Z', local });

async function refuses(slug, args, respond, reason, options) {
  const { result, requests } = await pageFor(respond, options).invoke(slug, args);
  assert.equal(result.success, false, reason);
  assert.equal(result.reason, reason);
  assert.equal(result.data, undefined);
  return { result, requests };
}

const event = {
  id: '1000000000001', name: { text: 'Clay night', html: '<b>Clay night</b>' }, description: { text: 'Internal copy' },
  summary: 'Make a bowl', url: 'https://www.eventbrite.co.uk/e/clay-night-tickets-1000000000001', status: 'live',
  start: time('2027-01-25T18:00:00'), end: time('2027-01-25T20:00:00'), hide_start_date: false, hide_end_date: false,
  currency: 'USD', online_event: false, is_free: false, is_series: false, organization_id: '77', capacity: null,
  organizer: { _type: 'organizer', id: '501', name: 'Fixture Pottery', url: origin + '/o/fixture-pottery-501', organization_id: '77' },
  venue: { id: '601', name: 'Kiln Hall', address: { city: 'Austin', localized_address_display: '1 Kiln Road, Austin, TX 78701' } },
  ticket_classes: [
    { id: '701', name: 'Early bird', description: 'First ten seats', cost: money('24.00'), fee: money('3.18'), tax: money('0.00'),
      free: false, donation: false, on_sale_status: 'UNAVAILABLE', event_id: '1000000000001', payment_constraints: [] },
    { id: '702', name: 'Observer', description: null, cost: null, fee: null, tax: null, free: true, donation: false, on_sale_status: 'AVAILABLE' }
  ]
};
const eventResult = {
  id: '1000000000001', name: 'Clay night', summary: 'Make a bowl', url: event.url, status: 'live', start: event.start, end: event.end,
  is_online: false, is_free: false, is_series: false, currency: 'USD',
  organizer: { id: '501', name: 'Fixture Pottery', url: origin + '/o/fixture-pottery-501' },
  venue: { name: 'Kiln Hall', address: '1 Kiln Road, Austin, TX 78701' },
  ticket_types: [
    { id: '701', name: 'Early bird', description: 'First ten seats', price: 24, fee: 3.18, tax: 0, is_free: false, is_donation: false, status: 'UNAVAILABLE' },
    { id: '702', name: 'Observer', description: null, price: null, fee: null, tax: null, is_free: true, is_donation: false, status: 'AVAILABLE' }
  ]
};

test('Eventbrite event returns details, organizer, schedule and ticket types', async () => {
  // Event data is public, so a signed-out page can read it too.
  const page = pageFor(() => ({ json: event }), { cookies: '' });
  const { result, requests } = await page.checkGuards(EVENT, { event_id: event.id });
  assert.deepEqual(result.data, { event: eventResult });
  assert.deepEqual(requests.map(({ method, url, headers, credentials, redirect }) => ({ method, url, headers, credentials, redirect })),
    [{ method: 'GET', url: origin + '/api/v3/events/1000000000001/?expand=organizer,venue,ticket_classes',
      headers: { Accept: 'application/json', 'X-Requested-With': 'XMLHttpRequest' }, credentials: 'include', redirect: 'manual' }]);

  const bare = { ...event, venue: null, organizer: null, online_event: true, hide_start_date: true, hide_end_date: true, ticket_classes: [] };
  const online = await pageFor(() => ({ json: bare })).invoke(EVENT, { event_id: event.id });
  assert.deepEqual(online.result.data.event, { ...eventResult, venue: null, organizer: null, is_online: true, start: null, end: null, ticket_types: [] });
});

test('Eventbrite event refuses another, removed or unreadable event', async () => {
  const args = { event_id: event.id };
  for (const status of [404, 410]) {
    const { result } = await refuses(EVENT, args, () => ({ status, json: { error: 'NOT_FOUND', status_code: status } }), 'eventbrite-event-unavailable');
    assert.notEqual(result.code, 'RECIPE_ENDPOINT_RETIRED');
  }
  for (const json of [{ ...event, id: '1000000000002' }, { error: 'NOT_FOUND', status_code: 404 }, []]) {
    await refuses(EVENT, args, () => ({ json }), 'eventbrite-event-id-mismatch');
  }
  for (const change of [{ ticket_classes: undefined }, { name: undefined }, { name: { text: '' } }]) {
    await refuses(EVENT, args, () => ({ json: { ...event, ...change } }), 'eventbrite-event-shape-mismatch');
  }
});

const found = (id, extra) => ({
  id, eid: id, name: 'Clay night', summary: 'Make a bowl', url: origin + '/e/clay-night-tickets-' + id, timezone: 'America/Chicago',
  start_date: '2027-01-25', start_time: '18:00', end_date: '2027-01-25', end_time: '20:00', hide_start_date: false, hide_end_date: false,
  is_online_event: false, debug_info: {}, primary_venue_id: '601',
  primary_organizer: { _type: 'destination_profile', id: '501', name: 'Fixture Pottery', url: origin + '/o/501', followed_by_you: true },
  primary_venue: { id: '601', name: 'Kiln Hall', address: { city: 'Austin', localized_address_display: '1 Kiln Road, Austin, TX 78701' } },
  ticket_availability: { is_free: false, is_sold_out: false, has_available_tickets: true,
    minimum_ticket_price: money('24.00'), maximum_ticket_price: money('36.50') },
  ...extra
});
const rows = [
  { id: '1000000000001', name: 'Clay night', summary: 'Make a bowl', url: origin + '/e/clay-night-tickets-1000000000001',
    start: { local: '2027-01-25T18:00', timezone: 'America/Chicago' }, end: { local: '2027-01-25T20:00', timezone: 'America/Chicago' },
    is_online: false, organizer: { id: '501', name: 'Fixture Pottery', url: origin + '/o/501' },
    venue: { name: 'Kiln Hall', address: '1 Kiln Road, Austin, TX 78701' },
    tickets: { is_free: false, is_sold_out: false, min_price: 24, max_price: 36.5, currency: 'USD' } },
  { id: '1000000000002', name: 'Clay night', summary: 'Make a bowl', url: origin + '/e/clay-night-tickets-1000000000002',
    start: null, end: null, is_online: true, organizer: null, venue: null, tickets: null }
];
rows.push({ ...rows[0], id: '1000000000003', url: origin + '/e/clay-night-tickets-1000000000003',
  tickets: { is_free: true, is_sold_out: true, min_price: null, max_price: null, currency: null } });
// Eventbrite leaves primary_venue out for an online event.
const matches = [found('1000000000001'), found('1000000000002', { hide_start_date: true, hide_end_date: true, is_online_event: true,
  primary_organizer: null, primary_venue: undefined, ticket_availability: null }),
  found('1000000000003', { ticket_availability: { is_free: true, is_sold_out: true, minimum_ticket_price: null, maximum_ticket_price: null } })];
const place = (id, name, subtitle, place_type) => ({ _type: 'place', id, name, subtitle, place_type, upcoming_event_count: 3 });
// Eventbrite lists places by their number of events, not by how well the name fits. Each word can match the start of
// any part of a name, so "MI" finds Mississippi, and "Kansas" finds Kansas City in Missouri.
const kansas = [place('71', 'Kansas City', 'Missouri, United States', 'locality'), place('72', 'Kansas City', 'Kansas, United States', 'locality')];
const places = {
  'Austin, Texas': [place('11', 'Austin', 'Texas, United States', 'locality')],
  Austin: [place('11', 'Austin', 'Texas, United States', 'locality'), place('12', 'Austintown', 'Ohio, United States', 'locality')],
  york: [place('21', 'New York', 'United States, North America', 'region'), place('22', 'York', 'England', 'region'),
    place('23', 'York', 'York, United Kingdom', 'locality')],
  'Brooklyn, New York': [place('31', 'Brooklyn', 'New York, United States', 'borough')],
  'Jackson, MI': [place('51', 'Jackson', 'Mississippi, United States', 'locality'), place('52', 'Jackson', 'Michigan, United States', 'locality')],
  'Jackson, Michigan': [place('52', 'Jackson', 'Michigan, United States', 'locality'), place('53', 'South Jackson', 'Michigan, United States', 'locality')],
  'Kansas City, Kansas': kansas,
  'Kansas City, Kan': kansas,
  'London, United Kingdom': [place('61', 'London', 'Greater London, United Kingdom', 'locality')],
  'New York City': [place('41', 'East Garden City', 'New York, United States', 'locality')],
  LA: []
};
function searchService(change = {}) {
  return request => {
    const url = new URL(request.url);
    if (url.pathname.endsWith('/places/')) return { json: change.places || { places: places[url.searchParams.get('q')] } };
    const sent = JSON.parse(request.body);
    return { json: { event_search: { ...sent.event_search, ...change.used }, current_user_id: 'fixture-user-id',
      events: { results: matches, pagination: { page_size: 20, object_count: 10000, page_number: 1, page_count: 49 }, ...change.events } } };
  };
}

test('Eventbrite search sends the search of the site and says that more exist', async () => {
  const page = pageFor(searchService(), { scripts: [stateScript({ isAuthenticated: false, email: null })] });
  const args = { keyword: ' clay & "wheel" ', city: 'Austin', start_date: '2099-01-10', end_date: '2099-01-31' };
  const { result, requests } = await page.checkGuards(SEARCH, args);
  assert.deepEqual(result.data, { events: rows, city: 'Austin, Texas, United States', truncated: true });
  assert.deepEqual(requests.map(({ method, url, headers }) => [method, url, headers['X-Requested-With']]), [
    ['GET', origin + '/api/v3/destination/search/places/?q=Austin', 'XMLHttpRequest'],
    ['POST', origin + '/api/v3/destination/search/', 'XMLHttpRequest']
  ]);
  const { headers, credentials, body } = requests[1];
  assert.deepEqual([headers['Content-Type'], headers['X-CSRFToken'], credentials], ['application/json', csrf, 'include']);
  assert.deepEqual(JSON.parse(body), { browse_surface: 'search',
    event_search: { q: 'clay & "wheel"', dates: ['current_future'], date_range: { from: '2099-01-10', to: '2099-01-31' }, places: ['11'],
      page: 1, page_size: 20, dedup: true },
    'expand.destination_event': ['primary_venue', 'ticket_availability', 'primary_organizer'] });

  const last = await pageFor(searchService({ events: { results: [], pagination: { page_number: 1, page_count: 1 } } })).invoke(SEARCH, { keyword: 'clay' });
  assert.deepEqual(last.result.data, { events: [], city: null, truncated: false });
  const { event_search: plain } = JSON.parse(last.requests[0].body);
  assert.deepEqual([last.requests.length, plain.date_range, plain.places], [1, undefined, undefined]);
});

test('Eventbrite search fills the open end of a date range', async () => {
  for (const [args, range] of [[{ start_date: '2099-01-10' }, { from: '2099-01-10', to: '9999-12-31' }],
    [{ end_date: '2099-01-31' }, { from: '1970-01-01', to: '2099-01-31' }]]) {
    const { result, requests } = await pageFor(searchService()).invoke(SEARCH, { keyword: 'clay', ...args });
    assert.equal(result.success, true);
    assert.deepEqual(JSON.parse(requests[0].body).event_search.date_range, range);
  }
});

test('Eventbrite search refuses a range that has ended everywhere', async t => {
  let now;
  t.mock.method(Date, 'now', () => now);
  const args = { keyword: 'clay', start_date: '2099-01-10', end_date: '2099-01-31' };
  now = Date.UTC(2099, 1, 1, 11, 59);
  const { result } = await pageFor(searchService()).invoke(SEARCH, args);
  assert.equal(result.success, true);
  now = Date.UTC(2099, 1, 1, 12);
  const { result: late, requests } = await refuses(SEARCH, args, () => undefined, 'eventbrite-past-events-not-searchable');
  assert.equal(late.code, 'RECIPE_SCHEMA_INVALID');
  assert.deepEqual(requests, []);
});

test('Eventbrite search uses only a city with the requested name', async () => {
  for (const [city, id, label, query = city] of [['york', '23', 'York, York, United Kingdom'],
    ['Austin, TX', '11', 'Austin, Texas, United States', 'Austin, Texas'],
    [' Brooklyn , NY', '31', 'Brooklyn, New York, United States', 'Brooklyn, New York'],
    ['Jackson, MI', '52', 'Jackson, Michigan, United States', 'Jackson, Michigan'],
    ['Kansas City, Kansas', '72', 'Kansas City, Kansas, United States'],
    ['London, uk', '61', 'London, Greater London, United Kingdom', 'London, United Kingdom']]) {
    const { result, requests } = await pageFor(searchService()).invoke(SEARCH, { keyword: 'clay', city });
    assert.equal(result.data.city, label);
    assert.equal(requests[0].url, origin + '/api/v3/destination/search/places/?q=' + encodeURIComponent(query));
    assert.deepEqual(JSON.parse(requests[1].body).event_search.places, [id]);
  }
  for (const [city, suggestions] of [['New York City', ['East Garden City, New York, United States']],
    ['Kansas City, Kan', ['Kansas City, Missouri, United States', 'Kansas City, Kansas, United States']], ['LA', []]]) {
    const { result, requests } = await refuses(SEARCH, { keyword: 'clay', city }, searchService(), 'eventbrite-city-not-found');
    assert.deepEqual(result.suggestions, suggestions);
    assert.equal(requests.length, 1);
  }
});

test('Eventbrite search refuses an answer to another search', async () => {
  const args = { keyword: 'clay', city: 'Austin', start_date: '2099-01-10' };
  for (const used of [{ q: 'glass' }, { places: undefined }, { places: ['12'] }, { date_range: undefined },
    { date_range: { from: '2099-01-10', to: '2099-01-31' } }, { date_range: { from: '2099-01-01', to: '9999-12-31' } }]) {
    await refuses(SEARCH, args, searchService({ used }), 'eventbrite-search-changed');
  }
  for (const events of [{ results: undefined }, { pagination: undefined }, { results: [found('')] }, { results: [found('1', { name: '' })] }]) {
    await refuses(SEARCH, args, searchService({ events }), 'eventbrite-search-shape-mismatch');
  }
  await refuses(SEARCH, { keyword: 'clay' }, () => ({ json: { error: 'ARGUMENTS_ERROR', status_code: 400 } }), 'eventbrite-search-shape-mismatch');
  await refuses(SEARCH, args, searchService({ places: { error: 'ARGUMENTS_ERROR' } }), 'eventbrite-places-shape-mismatch');
  for (const cookies of ['', 'csrftoken=' + csrf + '; csrftoken=second']) {
    const { requests } = await refuses(SEARCH, args, searchService(), 'eventbrite-csrf-token-missing', { cookies });
    assert.deepEqual(requests, []);
  }
});

const attendee = extra => ({ id: '801', cancelled: false, refunded: false, status: 'Attending', profile: { name: 'Ada Fixture', email },
  barcodes: [{ barcode: 'fixture-barcode', status: 'unused' }], ...extra });
const order = (id, extra) => ({ id, status: 'placed', created: '2026-12-01T10:00:00Z', changed: '2026-12-01T10:00:05Z',
  name: 'Ada Fixture', first_name: 'Ada', email, event_id: event.id, event, costs: { gross: money('54.36'), base_price: money('48.00') },
  attendees: [attendee(), attendee()], ...extra });
const orderRow = (id, extra) => ({ id, status: 'placed', cancelled: false, created: '2026-12-01T10:00:00Z',
  event: { id: event.id, name: 'Clay night', url: event.url, status: 'live', start: event.start, end: event.end, is_online: false },
  ticket_count: 2, cancelled_ticket_count: 0, total: 54.36, currency: 'USD', ...extra });
const ordersPage = (orders, continuation) => ({ json: { orders, pagination: { object_count: 60, page_number: 1, page_size: 50,
  page_count: continuation ? 2 : 1, has_more_items: Boolean(continuation), ...(continuation && { continuation }) } } });
const signedIn = { scripts: [stateScript({ isAuthenticated: true, email: 'Ada@Fixture.example' })] };
const account = { json: { id: 'fixture-user-id', name: 'Ada Fixture', emails: [{ email: 'old@fixture.example', primary: false }, { email, primary: true }] } };
const accountUrl = origin + '/api/v3/users/me/';
const ordersUrl = accountUrl + 'orders/?time_filter=';
const forAccount = respond => request => request.url === accountUrl ? account : respond(request);

test('Eventbrite orders belong to the account of the page', async () => {
  const unsettled = { ...event, hide_start_date: true, hide_end_date: true };
  const page = pageFor(forAccount(() => ordersPage([order('9001'), order('9002', { costs: undefined, event: unsettled })])), signedIn);
  const { result, requests } = await page.checkGuards(ORDERS, { status: 'upcoming' });
  assert.deepEqual(result.data, { orders: [orderRow('9001'), orderRow('9002', { total: null, currency: null,
    event: { ...orderRow('9002').event, start: null, end: null } })], truncated: false });
  assert.deepEqual(requests.map(({ method, url, credentials, headers }) => [method, url, credentials, headers['X-CSRFToken'], headers['X-Requested-With']]),
    [accountUrl, ordersUrl + 'current_future&expand=event,attendees', accountUrl].map(url => ['GET', url, 'include', csrf, 'XMLHttpRequest']));

  // A page without the state script has nothing to compare, so the session decides.
  const plain = await pageFor(() => ordersPage([order('9001')])).invoke(ORDERS, {});
  assert.deepEqual(plain.requests.map(request => request.url), [ordersUrl + 'all&expand=event,attendees']);
  assert.equal(plain.result.data.orders.length, 1);
});

test('Eventbrite orders refuse a signed-out page and another account', async () => {
  const out = await refuses(ORDERS, {}, () => undefined, 'eventbrite-signed-out', { scripts: [stateScript({ isAuthenticated: false, email: null })] });
  assert.equal(out.result.code, 'RECIPE_LOGGED_OUT');
  assert.deepEqual(out.requests, []);
  for (const [status, options] of [[403, {}], [403, signedIn], [401, {}]]) {
    const { result, requests } = await refuses(ORDERS, {}, () => ({ status, json: { error: 'NOT_AUTHORIZED', status_code: status } }), 'eventbrite-signed-out', options);
    assert.equal(result.code, 'RECIPE_LOGGED_OUT');
    assert.equal(requests.length, 1);
  }
  for (const json of [{ emails: [{ email: 'grace@fixture.example' }] }, { emails: [] }, { error: 'NOT_AUTHORIZED' }]) {
    const { requests } = await refuses(ORDERS, {}, () => ({ json }), 'eventbrite-account-mismatch', signedIn);
    assert.deepEqual(requests.map(request => request.url), [accountUrl]);
  }
  for (const [reason, script] of [['eventbrite-page-state-unreadable', 'window.__SERVER_DATA__ = load();'],
    ['eventbrite-account-unknown', stateScript({ isAuthenticated: true, email: null })]]) {
    const { requests } = await refuses(ORDERS, {}, () => undefined, reason, { scripts: [script] });
    assert.deepEqual(requests, []);
  }
});

test('Eventbrite orders refuse a session that changes during the read', async () => {
  const other = { json: { emails: [{ email: 'grace@fixture.example' }] } };
  const signedOut = { status: 403, json: { error: 'NOT_AUTHORIZED', status_code: 403 } };
  // One page can already belong to the other account, so the check does not depend on the number of pages.
  for (const pages of [1, 2]) {
    for (const [later, reason] of [[other, 'eventbrite-account-mismatch'], [signedOut, 'eventbrite-signed-out']]) {
      const { requests } = await refuses(ORDERS, {}, (request, index) => request.url !== accountUrl
        ? ordersPage([order(String(9000 + index))], index < pages && 'next') : index ? later : account, reason, signedIn);
      assert.equal(requests.length, pages + 2);
    }
  }
});

test('Eventbrite orders separate cancelled orders from the others', async () => {
  const cancelled = {
    9101: { attendees: [attendee({ cancelled: true }), attendee({ cancelled: true, refunded: true })] },
    9102: { attendees: [] },
    9103: { event: { ...event, status: 'canceled' } }
  };
  // A partial refund leaves the ticket valid.
  const orders = [order('9001', { attendees: [attendee({ cancelled: true }), attendee({ refunded: true })] }),
    ...Object.entries(cancelled).map(([id, extra]) => order(id, extra))];
  const details = { 9001: [2, 1, 'live'], 9101: [2, 2, 'live'], 9102: [0, 0, 'live'], 9103: [2, 0, 'canceled'] };
  for (const [status, filter, ids] of [['cancelled', 'all', ['9101', '9102', '9103']], ['past', 'past', ['9001']],
    ['upcoming', 'current_future', ['9001']], [undefined, 'all', ['9001', '9101', '9102', '9103']]]) {
    const { result, requests } = await pageFor(() => ordersPage(orders)).invoke(ORDERS, status ? { status } : {});
    assert.deepEqual(result.data.orders.map(item => item.id), ids);
    assert.deepEqual(result.data.orders.map(item => item.cancelled), ids.map(id => id !== '9001'));
    assert.deepEqual(result.data.orders.map(item => [item.ticket_count, item.cancelled_ticket_count, item.event.status]), ids.map(id => details[id]));
    assert.equal(new URL(requests[0].url).searchParams.get('time_filter'), filter);
  }
});

test('Eventbrite orders follow the pages up to the limit', async () => {
  const token = 'next/page=2&';
  const paged = request => new URL(request.url).searchParams.get('continuation') === token ? ordersPage([order('9003')])
    : ordersPage([order('9001'), order('9002')], token);
  const all = await pageFor(paged).invoke(ORDERS, {});
  assert.deepEqual([all.result.data.orders.map(item => item.id), all.result.data.truncated, all.requests.length], [['9001', '9002', '9003'], false, 2]);
  for (const [limit, count] of [[1, 1], [2, 1]]) {
    const cut = await pageFor(paged).invoke(ORDERS, { limit });
    assert.deepEqual([cut.result.data.orders.length, cut.result.data.truncated, cut.requests.length], [limit, true, count]);
  }
  const whole = await pageFor(() => ordersPage([order('9001'), order('9002')])).invoke(ORDERS, { limit: 1 });
  assert.deepEqual([whole.result.data.orders.length, whole.result.data.truncated], [1, true]);
  const many = await pageFor(() => ordersPage(Array.from({ length: 60 }, (_, index) => order(String(9200 + index))))).invoke(ORDERS, {});
  assert.deepEqual([many.result.data.orders.length, many.result.data.truncated], [50, true]);
  // A filter that matches nothing must not read an unlimited history.
  const long = await pageFor(() => ordersPage([order('9001')], token)).invoke(ORDERS, { status: 'cancelled' });
  assert.deepEqual([long.result.data, long.requests.length], [{ orders: [], truncated: true }, 5]);
});

test('Eventbrite orders refuse an unreadable list', async () => {
  const full = ordersPage([order('9001')]).json;
  for (const json of [{ error: 'ARGUMENTS_ERROR' }, { ...full, orders: undefined }, { ...full, pagination: undefined }, { ...full, pagination: {} },
    ...[{ id: '' }, { event: undefined }, { attendees: undefined }].map(change => ({ ...full, orders: [order('9001', change)] }))]) {
    await refuses(ORDERS, {}, () => ({ json }), 'eventbrite-orders-shape-mismatch');
  }
  await refuses(ORDERS, {}, () => ({ json: [] }), 'eventbrite-account-shape-mismatch');
});

test('Eventbrite reads send nothing for an invalid argument', async () => {
  const cases = [[EVENT, { event_id: 'evt-1' }], [EVENT, { event_id: '1/../../users/me' }], [SEARCH, { keyword: '  ' }],
    ...['2099-02-30', '01/10/2027', '2027-1-1'].map(start_date => [SEARCH, { keyword: 'clay', start_date }]),
    [SEARCH, { keyword: 'clay', end_date: 'tomorrow' }], [SEARCH, { keyword: 'clay', start_date: '2099-02-01', end_date: '2099-01-01' }]];
  for (const [slug, args] of cases) {
    const { result, requests } = await pageFor(() => undefined).invoke(slug, args);
    assert.equal(result.code, 'RECIPE_SCHEMA_INVALID', JSON.stringify(args));
    assert.deepEqual(requests, []);
  }
});
