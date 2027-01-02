'use strict';

const assert = require('node:assert/strict');
const { test } = require('node:test');
const { createBoundReadPage } = require('../helpers/bound-read-harness.js');

const origin = 'https://www.ticketmaster.com';
const identity = 'https://identity.ticketmaster.com/json/';
const slug = 'ticketmaster.list_orders';

// The field names are the ones that the My Tickets scripts read from these answers.
const user = { hmacUserId: 'fixture-user-hash', emailAddress: 'ada@fixture.example', firstName: 'Fixturefirst', lastName: 'Fixturelast',
  phoneNumber: '5550100' };
const hall = { id: 'venue-1', name: 'Fixture Hall', city: 'Austin', state: 'TX', country: 'US', timezone: 'America/Chicago' };
const event = (id, startDateTime, more) => ({ id, internalId: 'internal-' + id, title: 'Event ' + id, type: 'event', venueId: 'venue-1',
  datePartition: 'fixture', dateDisplay: 'showDateTime', imageUrl: 'https://images.example/fixture.jpg', startDateTime, ...more });
const order = (id, events) => ({ id, reference: 'REF-' + id, createdDateTime: '2026-10-01T12:00:00Z', classification: 'primary',
  origin: 'fixture-origin', system: 'fixture-system', events });
const upcoming = {
  correlationId: 'fixture-correlation',
  orders: [
    order('o-3', [{ id: 'e-tba', eventChangeStatus: 'eventPostponed' }]),
    order('o-2', [{ id: 'e-late', eventChangeStatus: 'eventRescheduled' }, { id: 'e-gone', eventChangeStatus: 'eventCancelled' }]),
    order('o-1', [{ id: 'e-soon' }]),
    order('o-0', [{}])
  ],
  events: [event('e-late', '2027-06-01T01:00:00Z', { dateDisplay: 'showDate' }), event('e-gone', '2027-03-01T01:00:00Z'),
    event('e-soon', '2027-02-01T01:00:00Z'), event('e-tba', undefined, { dateStatus: 'tba' })],
  venues: [hall]
};
const past = {
  correlationId: 'fixture-correlation',
  orders: [order('p-1', [{ id: 'e-old' }]), order('p-2', [{ id: 'e-fest' }])],
  events: [event('e-old', '2025-01-01T01:00:00Z'),
    event('e-fest', '2026-08-01T01:00:00Z', { endDateTime: '2026-08-03T01:00:00Z', dateStatus: 'rangeDate', venueId: 'unlisted' })],
  venues: [hall]
};

function answer(replies = {}) {
  return ({ url }, index) => {
    if (url === identity + 'signed-in?hard=true') return replies.session || { json: { signedIn: true } };
    if (url === identity + 'user?hard=false') return (index > 1 ? replies.userAfter : replies.user) || { json: user };
    if (url === origin + '/api/user/orders?archive=false') return replies.upcoming || { json: upcoming };
    if (url === origin + '/api/user/orders?archive=true') return replies.past || { json: past };
  };
}
const pageFor = replies => createBoundReadPage({ app: 'ticketmaster', url: origin + '/user/orders', respond: answer(replies),
  secrets: Object.values(user) });
const rowsFor = async (args, replies) => (await pageFor(replies).invoke(slug, args)).result.data;
const ids = data => data.orders.map(row => row.id + ':' + row.event_id + ':' + row.status);

const venue = { name: 'Fixture Hall', city: 'Austin', state: 'TX', country: 'US' };
const soon = { id: 'o-1', reference: 'REF-o-1', status: 'upcoming', created_at: '2026-10-01T12:00:00Z', event_id: 'e-soon',
  event_name: 'Event e-soon', start_date_time: '2027-02-01T01:00:00Z', start_time_known: true, end_date_time: null,
  timezone: 'America/Chicago', postponed: false, rescheduled: false, venue };

test('Ticketmaster orders send the requests of My Tickets and share the bound-read refusals', async () => {
  const { result, requests } = await pageFor().checkGuards(slug);
  assert.deepEqual(ids(result.data), ['o-1:e-soon:upcoming', 'o-2:e-gone:cancelled', 'o-2:e-late:upcoming', 'o-3:e-tba:upcoming',
    'o-0:null:upcoming', 'p-2:e-fest:past', 'p-1:e-old:past']);
  assert.equal(result.data.total, 7);
  assert.deepEqual(result.data.orders[0], soon);

  const client = { Accept: 'application/json', 'tm-integrator-id': 'prd1741.iccp', 'tm-placement-id': 'mytmlogin' };
  const site = { Accept: 'application/json', 'x-tmlangcode': 'en-us', 'x-tmregion': '200', 'X-TMPlatform': 'global',
    'X-TMClient-App': 'marketplace_fe', 'X-Username': user.emailAddress };
  assert.deepEqual(requests.map(({ source, method, url, headers, body, credentials }) => ({ source, method, url, headers, body, credentials })), [
    [identity + 'signed-in?hard=true', client], [identity + 'user?hard=false', client],
    [origin + '/api/user/orders?archive=false', site], [origin + '/api/user/orders?archive=true', site],
    [identity + 'user?hard=false', client]
  ].map(([url, headers]) => ({ source: 'page', method: 'GET', url, headers, body: null, credentials: 'include' })));
});

test('Ticketmaster orders filter by status and limit', async () => {
  // Only a read of both lists checks at the end that the account is still the same.
  const cases = [
    [{ status: 'upcoming' }, ['o-1:e-soon:upcoming', 'o-2:e-late:upcoming', 'o-3:e-tba:upcoming', 'o-0:null:upcoming'], 4, ['false']],
    [{ status: 'past' }, ['p-2:e-fest:past', 'p-1:e-old:past'], 2, ['true']],
    [{ status: 'cancelled' }, ['o-2:e-gone:cancelled'], 1, ['false', 'true', 'user']],
    [{ status: 'past', limit: 1 }, ['p-2:e-fest:past'], 2, ['true']]
  ];
  for (const [args, expected, total, lists] of cases) {
    const { result, requests } = await pageFor().invoke(slug, args);
    assert.deepEqual(ids(result.data), expected);
    assert.equal(result.data.total, total);
    assert.deepEqual(requests.slice(2).map(({ url }) => new URL(url).searchParams.get('archive') || 'user'), lists);
  }
  const cancelledLater = { json: { ...past, orders: [order('p-1', [{ id: 'e-old', eventChangeStatus: 'eventCancelled' }])] } };
  assert.deepEqual(ids(await rowsFor({ status: 'cancelled' }, { past: cancelledLater })), ['o-2:e-gone:cancelled', 'p-1:e-old:cancelled']);
  const none = { json: { orders: [], events: [], venues: [] } };
  assert.deepEqual(await rowsFor({}, { upcoming: none, past: none }), { orders: [], total: 0 });
});

test('Ticketmaster orders show only the dates that My Tickets shows', async () => {
  const data = await rowsFor({});
  const dates = id => {
    const row = data.orders.find(item => item.event_id === id);
    return [row.start_date_time, row.start_time_known, row.end_date_time, row.postponed, row.rescheduled];
  };
  assert.deepEqual(dates('e-tba'), [null, false, null, true, false]);
  assert.deepEqual(dates('e-late'), ['2027-06-01T01:00:00Z', false, null, false, true]);
  assert.deepEqual(dates('e-fest'), ['2026-08-01T01:00:00Z', false, '2026-08-03T01:00:00Z', false, false]);
  assert.deepEqual(data.orders.find(row => row.event_id === 'e-fest').venue, { name: null, city: null, state: null, country: null });

  const start = '2026-08-01T01:00:00Z';
  const endDateTime = '2026-08-03T01:00:00Z';
  const hidden = [null, false, null];
  // Each case: the event, then start_date_time, start_time_known and end_date_time on the upcoming and on the past tab.
  const cases = [
    [{}, [start, true, null], [start, true, null]],
    [{ endDateTime }, [start, true, endDateTime], [start, true, endDateTime]],
    [{ dateDisplay: 'showDate', endDateTime }, [start, false, endDateTime], [start, false, endDateTime]],
    [{ dateDisplay: 'showNone', endDateTime }, hidden, hidden],
    [{ dateDisplay: 'showNone', dateStatus: 'rangeDate', endDateTime }, [start, false, endDateTime], hidden],
    [{ dateDisplay: undefined }, hidden, [start, false, null]],
    [{ dateStatus: 'tba', endDateTime }, hidden, [start, false, endDateTime]],
    [{ dateStatus: 'multiDate' }, hidden, [start, false, null]],
    [{ dateStatus: 'rangeDate' }, hidden, [start, false, null]],
    [{ venueId: 'unlisted' }, hidden, [start, true, null]]
  ];
  for (const [more, ...expected] of cases) {
    const list = { json: { orders: [order('o-1', [{ id: 'e-1' }])], events: [event('e-1', start, more)], venues: [hall] } };
    for (const [index, status] of ['upcoming', 'past'].entries()) {
      const [row] = (await rowsFor({ status }, { [status]: list })).orders;
      assert.deepEqual([row.start_date_time, row.start_time_known, row.end_date_time], expected[index], status + JSON.stringify(more));
    }
  }
});

test('Ticketmaster orders join events and venues by ID as the page does, whether it is text or a number', async () => {
  for (const [link, item] of [['7', 7], [7, '7']]) {
    const mixed = { json: { orders: [order(1, [{ id: link }])], events: [event(item, '2027-02-01T01:00:00Z', { venueId: link })],
      venues: [{ ...hall, id: item }] } };
    const [row] = (await rowsFor({ status: 'upcoming' }, { upcoming: mixed })).orders;
    assert.deepEqual([row.id, row.event_id, row.event_name, row.venue], ['1', '7', 'Event 7', venue]);
  }
});

test('Ticketmaster orders give the order number that My Tickets shows', async () => {
  const cases = [
    ['cop-order-12345678901234567', '1234-5678-9012-3456-7'],
    ['12345678901234567', '1234-5678-9012-3456-7'],
    ['cop-order-1234567890123456', 'cop-order-1234567890123456'],
    ['123456789012345678', '123456789012345678'],
    ['12-34567/ABC', '12-34567/ABC'],
    [undefined, null]
  ];
  for (const [reference, shown] of cases) {
    const list = { json: { ...past, orders: [{ ...order('p-1', [{ id: 'e-old' }]), reference }] } };
    assert.equal((await rowsFor({ status: 'past' }, { past: list })).orders[0].reference, shown);
  }
});

test('Ticketmaster orders refuse a missing sign-in, a changed account, a malformed answer and invalid arguments', async () => {
  const mismatch = 'ticketmaster-orders-response-mismatch';
  const cases = [
    [{ session: { json: { signedIn: false } } }, 'RECIPE_LOGGED_OUT', 'ticketmaster-signed-out', 1],
    [{ session: { json: null } }, 'RECIPE_LOGGED_OUT', 'ticketmaster-signed-out', 1],
    [{ user: { json: { responseCode: 400, errorType: 'Invalid Request', message: 'OauthToken is absent' } } },
      'RECIPE_DOM_FALLBACK_PENDING', 'ticketmaster-user-unavailable', 2],
    ...[{ correlationId: 'fixture-correlation' }, { ...upcoming, venues: undefined }, { ...upcoming, orders: [{ events: [] }] },
      { ...upcoming, orders: [{ id: 'o-1' }] }, { ...upcoming, orders: [order('o-1', [{ id: 'e-soon' }, { id: 'e-unknown' }])] },
      []].map(json => [{ upcoming: { json } }, 'RECIPE_DOM_FALLBACK_PENDING', mismatch, 3]),
    // One list alone would hide orders, so a failure of the second one fails the read.
    [{ past: { json: { correlationId: 'fixture-correlation' } } }, 'RECIPE_DOM_FALLBACK_PENDING', mismatch, 4],
    // The two lists must belong to one account.
    [{ userAfter: { json: { ...user, emailAddress: 'grace@fixture.example' } } }, 'RECIPE_DOM_FALLBACK_PENDING', 'ticketmaster-account-changed', 5],
    [{ userAfter: { json: { responseCode: 400, message: 'OauthToken is absent' } } }, 'RECIPE_DOM_FALLBACK_PENDING', 'ticketmaster-user-unavailable', 5]
  ];
  for (const [replies, code, reason, sent] of cases) {
    const { result, requests } = await pageFor(replies).invoke(slug, {});
    assert.deepEqual([result.success, result.code, result.reason, requests.length], [false, code, reason, sent]);
    assert.equal(result.data, undefined);
  }
  // A failure of any step keeps its own code. An outage of the sign-in service does not mean that the user is signed out.
  for (const [index, step] of ['session', 'user', 'upcoming', 'past', 'userAfter'].entries()) {
    for (const [status, code, wait] of [[401, 'RECIPE_LOGGED_OUT'], [429, 'RECIPE_RATE_LIMITED', 5000], [503, 'RECIPE_HTTP_5XX']]) {
      const headers = wait ? { 'retry-after': '5' } : {};
      const { result, requests } = await pageFor({ [step]: { status, headers } }).invoke(slug, {});
      assert.deepEqual([result.success, result.code, result.retryAfterMs, result.data, requests.length],
        [false, code, wait, undefined, index + 1], step + ' ' + status);
    }
  }
  for (const args of [{ status: 'refunded' }, { limit: 0 }, { limit: 51 }, { page: 2 }]) {
    for (const tier of ['T1b', 'T1a']) {
      const { result, requests } = await pageFor().run(slug, args, { tier });
      assert.equal(result.code, 'RECIPE_SCHEMA_INVALID');
      assert.deepEqual(requests, []);
    }
  }
});
