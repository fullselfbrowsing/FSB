'use strict';

const assert = require('node:assert/strict');
const { test } = require('node:test');
const { createBoundReadPage } = require('../helpers/bound-read-harness.js');

const RIDES = 'lyft.list_rides';
const TYPES = 'lyft.list_ride_types';
const www = 'https://www.lyft.com';
const help = 'https://help.lyft.com';
const pageWith = props => '<html><body><script id="__NEXT_DATA__" type="application/json">'
  + JSON.stringify({ props }) + '</script></body></html>';

async function refuses(page, slug, args, reason, code = 'RECIPE_DOM_FALLBACK_PENDING') {
  const { result, requests } = await page.invoke(slug, args);
  assert.equal(result.success, false, reason);
  assert.equal(result.reason, reason);
  assert.equal(result.code, code);
  assert.equal(result.data, undefined);
  return requests;
}

async function refusesArguments(page, slug, cases) {
  for (const args of cases) {
    for (const tier of ['T1a', 'T1b']) {
      const { result, requests } = await page.run(slug, args, { tier });
      assert.deepEqual([result.success, result.code, requests.length], [false, 'RECIPE_SCHEMA_INVALID', 0], tier + JSON.stringify(args));
    }
  }
}

// The layout and the ride type names follow the city pages that www.lyft.com served on 2026-12-28.
const cityList = regions => pageWith({ pageProps: { componentBasedContextState: { supportedCitiesContext: { riderCities: { regions } } } } });
const cities = cityList({
  US: [
    { name: 'Colorado', cities: [{ name: 'Aurora', slug: 'denver-co' }, { name: 'Denver', slug: 'denver-co' }] },
    { name: 'District of Columbia', cities: [{ name: 'Washington D.C.', slug: 'washington-dc' }] },
    { name: 'Hawaii', cities: [{ name: 'Hilo', slug: 'big-island-hi' }] },
    { name: 'Missouri', cities: [{ name: 'St. Louis', slug: 'st-louis-mo' }] },
    { name: 'New York', cities: [{ name: 'Buffalo', slug: 'buffalo-ny' }, { name: 'New York City', slug: 'new-york-city-ny' }] },
    { name: 'North Dakota', cities: [{ name: 'Bismarck', slug: 'bismarck-nd' }] }
  ],
  CA: [
    { name: 'Ontario', cities: [{ name: 'Aurora', slug: 'greater-toronto-area-on' }] },
    { name: 'Quebec', cities: [{ name: 'L\u00e9ry', slug: 'montreal-qc' }] }
  ],
  EU: [{ name: 'France', cities: [{ name: 'Paris', slug: 'paris-france', useSlugAsIs: true }] }]
});
const rideModeSelectorContent = { lyft: { name: 'Standard' }, 'wait & save': { name: 'Wait & Save' }, 'extra comfort': { name: 'Extra Comfort' },
  xl: { name: 'XL' }, xxl: { name: 'XXL' }, black: { name: 'Black' }, 'black suv': { name: 'Black SUV' } };
const cityPage = (slug, regionsData, content = { rideModeSelectorContent }) =>
  pageWith({ pageProps: { pathname: '/rider/cities/' + slug, regionsData, commonData: { content } } });
const denver = { cityName: 'Denver', regionCode: 'DEN', rideTypes: ['standard', 'plus', 'premier', 'lux', 'luxsuv', 'line'] };
const typesPage = (city, list = cities) => createBoundReadPage({ app: 'lyft', url: www + '/rider',
  respond: ({ url }) => url === www + '/rider/cities' ? { text: list }
    : typeof city === 'function' ? city(url.slice((www + '/rider/cities/').length)) : city });
const trip = { pickup: '1701 Wynkoop St, Denver, CO 80202, USA', dropoff: 'Boulder, CO' };

test('Lyft lists the ride types of the pickup city as the city page shows them', async () => {
  const { result, requests } = await typesPage({ text: cityPage('denver-co', denver) }).checkGuards(TYPES, trip);
  assert.deepEqual(result.data, { city: 'Denver', ride_types: [
    { id: 'standard', name: 'Standard' }, { id: 'premier', name: 'Extra Comfort' }, { id: 'plus', name: 'XL' },
    { id: 'lux', name: 'Black' }, { id: 'luxsuv', name: 'Black SUV' }] });
  assert.deepEqual(requests.map(({ method, url, headers, body }) => ({ method, url, headers, body })),
    ['/rider/cities', '/rider/cities/denver-co'].map(path => ({ method: 'GET', url: www + path, headers: { Accept: 'text/html' }, body: null })));

  const small = { cityName: 'Bismarck', regionCode: 'BIS', rideTypes: ['standard', 'plus', 'premier'] };
  const bismarck = await typesPage({ text: cityPage('bismarck-nd', small) }).invoke(TYPES, { ...trip, pickup: 'Bismarck' });
  assert.deepEqual(bismarck.result.data.ride_types.map(type => type.id), ['standard', 'premier', 'plus']);
});

test('Lyft finds the city of an address', async () => {
  const cases = {
    'Denver': 'denver-co', 'Union Station, denver': 'denver-co', '1 Main St, Denver CO': 'denver-co', 'Aurora, Colorado': 'denver-co',
    'Aurora, ON L4G 1A1, Canada': 'greater-toronto-area-on', '1600 Pennsylvania Ave NW, Washington, DC 20500': 'washington-dc',
    'Washington, D.C.': 'washington-dc', 'Big Island, HI': 'big-island-hi', 'St. Louis, MO 63101': 'st-louis-mo', 'St Louis, Missouri': 'st-louis-mo',
    'New York': 'new-york-city-ny', '350 5th Ave, New York, NY 10118': 'new-york-city-ny', 'New York, New York': 'new-york-city-ny',
    'New York City, NY': 'new-york-city-ny', 'Buffalo, New York': 'buffalo-ny', 'Lery, QC': 'montreal-qc', 'L\u00e9ry, Quebec': 'montreal-qc', 'Rue de Rivoli, Paris, France': 'paris-france'
  };
  const page = typesPage(slug => ({ text: cityPage(slug, denver) }));
  for (const [pickup, slug] of Object.entries(cases)) {
    const { result, requests } = await page.invoke(TYPES, { ...trip, pickup });
    assert.equal(result.success, true, pickup);
    assert.equal(requests[1].url, www + '/rider/cities/' + slug, pickup);
  }
  // The dropoff never decides the city.
  for (const [pickup, reason] of [['Aurora', 'lyft-pickup-city-needs-a-state'], ['Paris, TX', 'lyft-pickup-city-not-listed'],
    ['Denver, NC', 'lyft-pickup-city-not-listed'], ['East Denver, CO', 'lyft-pickup-city-not-listed'], ['Denver International Airport', 'lyft-pickup-city-not-listed'],
    ['Denverton, CO', 'lyft-pickup-city-not-listed'], ['Poughkeepsie, New York', 'lyft-pickup-city-not-listed'], [' ', 'lyft-pickup-city-not-listed']]) {
    const requests = await refuses(page, TYPES, { pickup, dropoff: 'Denver, CO' }, reason, 'RECIPE_SCHEMA_INVALID');
    assert.equal(requests.length, 1, pickup);
  }
});

test('Lyft refuses a city page that does not answer the request', async () => {
  for (const [city, reason] of [
    [{ status: 404 }, 'lyft-city-page-missing'],
    [{ status: 410 }, 'lyft-city-page-missing'],
    [{ text: '<html>Rider</html>' }, 'lyft-page-state-missing'],
    [{ text: cityPage('bismarck-nd', denver) }, 'lyft-city-page-mismatch'],
    [{ text: cityPage('denver-co', null) }, 'lyft-city-has-no-ride-types'],
    [{ text: cityPage('denver-co', { cityName: 'Denver' }) }, 'lyft-city-has-no-ride-types'],
    [{ text: cityPage('denver-co', { ...denver, rideTypes: ['line'] }) }, 'lyft-ride-types-shape'],
    [{ text: cityPage('denver-co', { rideTypes: ['standard'] }) }, 'lyft-ride-types-shape'],
    [{ text: cityPage('denver-co', denver, {}) }, 'lyft-ride-types-shape']
  ]) await refuses(typesPage(city), TYPES, trip, reason);
  await refuses(typesPage(undefined, pageWith({ pageProps: {} })), TYPES, trip, 'lyft-city-list-missing');
  await refusesArguments(typesPage(undefined), TYPES, [{}, { pickup: 'Denver' }, { ...trip, pickup: '' }, { ...trip, extra: 1 }]);
});

// The field layout follows the ReadTripHistoryResponse type in Lyft's help client.
const USER = '900000000000000001';
const TOKEN = 'fixture-xsrf-token';
const helpPage = user => pageWith({ locals: { '@lyft/service-plugin-geoip-region': { country: 'US' },
  ...(user === undefined ? {} : { '@lyft/service-plugin-envoy-auth': user }) } });
const riderPage = helpPage({ id: USER, isShellUser: false });
const row = (id, fields) => ({ trip_row: { id, title: 'Fixture Ave', start_time: '1798000000000', end_time: '1798001200000', timezone: 'America/Denver',
  total_money: { amount: 1478, currency: 'USD', exponent: 2 }, detail_provider: 1, cancel_role: 0, ride_state: 4, rider_id: USER, ...fields } });
const list = (rows, next) => ({ json: { has_more: !!next, ...(next ? { next_page_start_time: next } : {}),
  sections: [{ start_time: '1798000000000', groupings: [{ rows }] }] } });
const ridesPage = (pages, options = {}) => {
  const replies = [].concat(pages);
  return createBoundReadPage({ app: 'lyft', url: help + '/hc/en-us/riderautomations?ride_selector=true', html: riderPage,
    cookies: 'theme=light; XSRF-TOKEN=' + TOKEN, secrets: [USER, TOKEN],
    respond: ({ method }, index) => method === 'GET' ? { text: options.session || riderPage } : replies[index - 1], ...options });
};
const ride = (id, fields) => ({ id, status: 'completed', title: 'Fixture Ave', start_time: '2026-12-23T04:26:40.000Z',
  end_time: '2026-12-23T04:46:40.000Z', fare: 14.78, currency: 'USD', ...fields });
const bodies = requests => requests.slice(1).map(request => JSON.parse(request.body));

test('Lyft lists the rides of the signed-in rider with the request of its own ride picker', async () => {
  const page = ridesPage(list([row('1001'), row('1002', { ride_state: 2, cancel_role: 2, end_time: undefined, total_money: undefined })]));
  const { result, requests } = await page.checkGuards(RIDES);
  assert.deepEqual(result.data, { rides: [ride('1001'), ride('1002', { status: 'cancelled', end_time: null, fare: null, currency: null })] });
  assert.deepEqual(requests.map(({ method, url, headers, body, credentials }) => ({ method, url, headers, body, credentials })), [
    { method: 'GET', url: help + '/hc/en-us', headers: { Accept: 'text/html' }, body: null, credentials: 'include' },
    { method: 'POST', url: help + '/api/ridehistory/v1/triphistory', body: '{"source":4}', credentials: 'include',
      headers: { Accept: 'application/json', 'Content-Type': 'application/json', 'X-XSRF-TOKEN': TOKEN } }]);

  const plain = await ridesPage(list([row('1001')]), { cookies: '' }).invoke(RIDES);
  assert.equal('X-XSRF-TOKEN' in plain.requests[1].headers, false);
  const none = await ridesPage({ json: { has_more: false } }).invoke(RIDES);
  assert.deepEqual(none.result.data, { rides: [] });
});

test('Lyft reads the status, time and money forms of a ride', async () => {
  const rows = [
    row('1', { ride_state: 'DROPPED_OFF', cancel_role: 'CANCEL_ROLE_UNKNOWN', start_time: 1798000000, end_time: '1798001200' }),
    row('2', { ride_state: 0, cancel_role: 1 }), row('3', { ride_state: 'CANCELLED_BY_DRIVER' }), row('4', { ride_state: 5 }),
    row('5', { ride_state: undefined, cancel_role: undefined }), row('6', { ride_state: 1, end_time: undefined }), row('7', { ride_state: 6 }),
    row('8', { ride_state: 0, end_time: undefined }), row(''), { bill_row: { id: '9' } }, { pending_charge_row: { id: '10' } }
  ];
  const statuses = async status => (await ridesPage(list(rows)).invoke(RIDES, status ? { status } : {})).result.data.rides.map(item => item.id + ' ' + item.status);
  assert.deepEqual(await statuses(), ['1 completed', '2 cancelled', '3 cancelled', '4 cancelled', '5 completed', '6 active', '7 active', '8 unknown']);
  assert.deepEqual(await statuses('completed'), ['1 completed', '5 completed', '8 unknown']);
  assert.deepEqual(await statuses('cancelled'), ['2 cancelled', '3 cancelled', '4 cancelled', '8 unknown']);
  assert.deepEqual(await statuses('active'), ['6 active', '7 active', '8 unknown']);
  const { result } = await ridesPage(list([rows[0]])).invoke(RIDES);
  assert.deepEqual(result.data.rides, [ride('1')]);

  const amounts = [{ amount: 36, currency: 'USD' }, { amount: '1478', currency: 'CAD', exponent: '2' }, { amount: '1234', currency: 'USD', exponent: '3' }];
  const priced = await ridesPage(list(amounts.map((money, index) => row(String(index + 1), { total_money: money })))).invoke(RIDES);
  assert.deepEqual(priced.result.data.rides.map(item => [item.fare, item.currency]), [[0.36, 'USD'], [14.78, 'CAD'], [1.234, 'USD']]);

  for (const [status, body] of [['active', { source: 4, include_incomplete_rides: true }], ['completed', { source: 4 }], ['cancelled', { source: 4 }]]) {
    assert.deepEqual(bodies((await ridesPage(list(rows)).invoke(RIDES, { status })).requests), [body]);
  }
});

test('Lyft pages through older rides, filters before the limit and says when more exist', async () => {
  const first = list([row('1'), row('2', { cancel_role: 2 })], '1797900000000');
  const second = list([row('3', { cancel_role: 2 }), row('4')], 1797800000000);
  const last = list([row('5', { cancel_role: 2 })]);
  const cases = [
    [{ status: 'cancelled' }, ['2', '3', '5'], 3, undefined],
    [{ status: 'cancelled', limit: 2 }, ['2', '3'], 3, true],
    [{ limit: 1 }, ['1'], 1, true],
    [{ limit: 5 }, ['1', '2', '3', '4', '5'], 3, undefined]
  ];
  for (const [args, ids, calls, truncated] of cases) {
    const { result, requests } = await ridesPage([first, second, last]).invoke(RIDES, args);
    assert.deepEqual(result.data.rides.map(item => item.id), ids);
    assert.equal(result.data.truncated, truncated);
    assert.deepEqual(bodies(requests), [{ source: 4 }, { source: 4, start_time: '1797900000000' }, { source: 4, start_time: '1797800000000' }].slice(0, calls));
  }
  const endless = ridesPage([], { respond: ({ method }) => method === 'GET' ? { text: riderPage } : list([row('1')], '1797900000000') });
  for (const [args, rides, calls] of [[{}, 20, 21], [{ status: 'cancelled' }, 0, 30]]) {
    const { result, requests } = await endless.invoke(RIDES, args);
    assert.deepEqual([result.data.rides.length, result.data.truncated, bodies(requests).length], [rides, true, calls]);
  }
  // No page is asked for after 10 seconds, so that the rides found so far are back before the read has to end.
  // A sign-in check that takes longer than that still leaves the first page.
  for (const [answerTime, calls] of [[2000, 4], [9000, 1], [13000, 1]]) {
    let clock = 0;
    const slow = ridesPage([], { isolatedGlobals: { Date: class extends Date { static now() { return clock; } } },
      respond: ({ method }, index) => {
        clock += answerTime;
        return method === 'GET' ? { text: riderPage } : list([row(String(index), { ride_state: index === 1 ? 1 : 4 })], '1797900000000');
      } });
    const { result, requests } = await slow.invoke(RIDES, { status: 'active', limit: 1 });
    assert.deepEqual([result.data?.rides.map(item => item.id), result.data?.truncated, bodies(requests).length], [['1'], true, calls]);
  }
  const noCursor = await ridesPage({ json: { ...list([row('1')]).json, has_more: true } }).invoke(RIDES);
  assert.deepEqual([noCursor.result.data.truncated, noCursor.requests.length], [true, 2]);
});

test('Lyft checks the sign-in in the language in use', async () => {
  for (const [path, cookies, opened] of [
    ['/hc/es-us', 'NEXT_LOCALE=es', '/hc/es-us'], ['/hc/fr-ca/riderautomations/1001?a=1', 'NEXT_LOCALE=fr', '/hc/fr-ca'],
    ['/hc/de-de', '', '/hc/de-de'], ['/rides/1001', 'theme=light; NEXT_LOCALE=es', '/hc/es-us'], ['/rides/1001', '', '/hc/en-us']
  ]) {
    const { result, requests } = await ridesPage(list([row('1001')]), { url: help + path, cookies }).invoke(RIDES);
    assert.deepEqual([result.success, requests[0].url], [true, help + opened], path);
  }
});

test('Lyft refuses rides without a full, unchanged sign-in', async () => {
  const elsewhere = await ridesPage([], { url: www + '/rider' }).run(RIDES);
  assert.deepEqual([elsewhere.result.code, elsewhere.requests], ['RECIPE_ORIGIN_MISMATCH', []]);
  const cases = [
    [{ html: helpPage() }, 'lyft-signed-out', 'RECIPE_LOGGED_OUT', 0],
    [{ html: helpPage({ id: '0' }) }, 'lyft-signed-out', 'RECIPE_LOGGED_OUT', 0],
    [{ html: helpPage({ id: USER, isShellUser: true }) }, 'lyft-signed-out', 'RECIPE_LOGGED_OUT', 0],
    [{ html: '<main>Help</main>' }, 'lyft-page-state-missing', undefined, 0],
    [{ session: helpPage() }, 'lyft-signed-out', 'RECIPE_LOGGED_OUT', 1],
    [{ session: '<html>Help</html>' }, 'lyft-page-state-missing', undefined, 1],
    [{ session: helpPage({ id: '900000000000000002' }) }, 'lyft-account-changed', undefined, 1]
  ];
  for (const [options, reason, code, calls] of cases) {
    const requests = await refuses(ridesPage(list([row('1')]), options), RIDES, {}, reason, code);
    assert.equal(requests.length, calls, reason);
  }
});

test('Lyft refuses a malformed ride list and invalid arguments', async () => {
  for (const json of [{}, [], { error: 'fixture' }, { data: { sections: [] } }]) {
    await refuses(ridesPage({ json }), RIDES, {}, 'lyft-ride-list-shape');
  }
  const denied = await ridesPage({ status: 403, json: {} }).invoke(RIDES);
  assert.equal(denied.result.success, false);
  const later = await ridesPage([list([row('1')], '1797900000000'), { status: 500, json: {} }]).invoke(RIDES);
  assert.equal(later.result.success, false);
  await refusesArguments(ridesPage(list([])), RIDES, [{ limit: 0 }, { limit: 51 }, { status: 'done' }, { page: 2 }]);
});
