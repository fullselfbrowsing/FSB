'use strict';

const assert = require('node:assert/strict');
const { test } = require('node:test');
const { createBoundReadPage } = require('../helpers/bound-read-harness.js');

const origin = 'https://www.kayak.com';
const formToken = 'fixture-form-token';
const searchId = 'fixture-search-id';
const pageState = { serverData: { global: { formtoken: formToken }, authState: { loggedInSession: false, userInfoState: null } } };
const html = state => '<script id="jsonData_R9DataStorage" type="application/json">' + JSON.stringify(state) + '</script>';

const airport = (ap, cityonly) => ({ id: ap, ap, loctype: 'ap', cityonly, displayname: cityonly + ' (' + ap + ')' });
const located = (airportCode, display) => ({ locations: [{ airportCode, display }], isNearby: false });
const money = price => ({ price, currency: 'USD', localizedPrice: '$' + price });

const flightAnswer = {
  searchId, status: 'complete', totalCount: 1606, filteredCount: 829, pageNumber: 1, priceMode: 'per-person',
  searchStatus: { tripType: 'roundtrip', passengerDetails: Array(2).fill({ type: 'ADT', age: 35 }), legs: [
    { origin: located('SFO', 'San Francisco'), destination: { locations: [{ airportCode: 'NYC', display: 'New York', metroForCodes: ['JFK', 'EWR', 'LGA'] }] }, date: '2027-02-10' },
    { origin: located('NYC', 'New York'), destination: located('SFO', 'San Francisco'), date: '2027-02-17' }
  ] },
  results: [
    { type: 'inlineAd', resultId: 'fixture-ad' },
    { type: 'core', resultId: 'fixture-trip', legs: [{ id: 'out' }, { id: 'back' }], bookingOptions: [
      { providerCode: 'AGENCY', displayPrice: money(260), fees: { totalPrice: money(520) } },
      { providerCode: 'AA1', displayPrice: money(231), fees: { totalPrice: money(462) }, bookingUrl: { url: '/book/flight?code=' + searchId } }
    ] },
    { type: 'core', resultId: 'fixture-info', legs: [{ id: 'out' }, { id: 'back' }], bookingOptions: [{ providerCode: 'AA1' }] }
  ],
  legs: {
    out: { departure: '2027-02-10T08:00:00', arrival: '2027-02-10T18:40:00', duration: 460, segments: [{ id: 's1' }, { id: 's2' }] },
    back: { departure: '2027-02-17T09:00:00', arrival: '2027-02-17T12:30:00', duration: 390, segments: [{ id: 's3' }] }
  },
  segments: {
    s1: { airline: 'AA', flightNumber: '10', origin: 'SFO', destination: 'ORD' },
    s2: { airline: 'AA', flightNumber: '20', origin: 'ORD', destination: 'JFK' },
    s3: { airline: 'ZZ', flightNumber: '30', origin: 'EWR', destination: 'SFO' }
  },
  airlines: { AA: { name: 'Fixture Air' }, ZZ: { name: 'Second Air' } },
  providers: { AA1: { displayName: 'Fixture Air' }, AGENCY: { displayName: 'Fixture Agency' } }
};

// With nightly-base prices KAYAK's totalPrice is one night with taxes, not the price of the stay.
const hotelAnswer = {
  searchId, status: 'complete', totalCount: 83, filteredCount: 40, priceModes: { current: 'nightly-base', default: 'nightly-total' },
  searchFormStatus: { rooms: 1, adults: 2, checkin: '2027-02-10', checkout: '2027-02-12', childAges: [],
    searchLocation: { cityId: '22863', cityName: 'Austin', hotelId: '14777', regionId: '131', airportCode: 'AUS', destinationName: 'Austin, Texas, United States' } },
  results: [
    { resultType: 'display', layout: '728x90' },
    { resultType: 'core', hid: 14777, resultId: '14777', localizedHotelName: 'Fixture Inn', stars: 3, rating: { score: 8.4 }, providers: [
      { providerCode: 'ONE', localizedProviderName: 'First Agency', price: money(120), totalPrice: money(141) },
      { providerCode: 'TWO', localizedProviderName: 'Second Agency', price: money(110), totalPrice: money(129), bookingUrl: '/book/hotel?searchId=' + searchId }
    ] },
    { resultType: 'core', hid: 14778, resultId: '14778', localizedHotelName: 'Full House' }
  ]
};
const [display, inn, full] = hotelAnswer.results;
const separator = { position: 1, localizedTitle: 'There are not many results for your search' };

const reads = {
  'kayak.search_flights': {
    args: { origin: 'SFO', destination: 'NYC', depart_date: '2027-02-10', return_date: '2027-02-17', passengers: 2 },
    poll: '/i/api/search/dynamic/flights/poll', answer: flightAnswer
  },
  'kayak.search_hotels': {
    args: { destination: 'Austin', check_in: '2027-02-10', check_out: '2027-02-12' },
    poll: '/i/api/search/dynamic/hotels/poll', answer: hotelAnswer
  }
};
const places = { 'san francisco': [airport('SFO', 'San Francisco'), airport('OAK', 'Oakland')], nyc: [airport('NYC', 'New York')],
  Austin: [{ id: '22863', loctype: 'city', ctid: 22863, rid: 131, displayname: 'Austin, Texas, United States' }, { loctype: 'hotel', hid: 14777, ctid: 22863 }] };

// Pauses and requests pass on a fixture clock. options.takes gives the time of each request, which ends at its limit.
function open(slug, options = {}) {
  let now = 0;
  let sent = 0;
  let limit;
  const { poll, answer } = reads[slug];
  const page = createBoundReadPage({
    app: 'kayak', url: origin + '/', html: options.html ?? html(pageState), secrets: [formToken, searchId],
    isolatedGlobals: { Date: { now: () => now }, setTimeout: (run, delay) => {
      if (delay !== 2500) {
        limit = { at: now + delay, run };
        return undefined;
      }
      now += delay;
      return setTimeout(run, 0);
    } },
    respond({ url, body }) {
      const { pathname, searchParams } = new URL(url);
      now += options.takes?.(sent++) ?? 0;
      if (now >= limit.at) {
        now = limit.at;
        limit.run();
        throw new Error('The request was aborted');
      }
      if (pathname === '/mvm/smartyv2/search') return options.lookup ?? { json: options.places ?? places[searchParams.get('where')] ?? [] };
      if (pathname !== poll) return undefined;
      const started = JSON.parse(body).userSearchParams.searchId === searchId;
      if (!started) return { json: { searchId, status: 'first-phase', totalCount: 0 } };
      return options.poll ?? { json: { ...answer, ...options.answer } };
    }
  });
  return { page, elapsed: () => now };
}

test('A KAYAK flight search follows one search to its end', async () => {
  const slug = 'kayak.search_flights';
  const { args, poll } = reads[slug];
  const { page, elapsed } = open(slug);
  const { result, requests } = await page.checkGuards(slug, args);
  assert.equal(elapsed() % 2500, 0);
  assert.ok(elapsed() > 0, 'The search pauses between two requests');
  assert.deepEqual(result.data, {
    flights: [{ id: 'fixture-trip', carrier: 'Fixture Air, Second Air', fare: 231, currency: 'USD', provider: 'Fixture Air', legs: [
      { origin: 'SFO', destination: 'JFK', departure: '2027-02-10T08:00:00', arrival: '2027-02-10T18:40:00', duration_minutes: 460, stops: 1 },
      { origin: 'EWR', destination: 'SFO', departure: '2027-02-17T09:00:00', arrival: '2027-02-17T12:30:00', duration_minutes: 390, stops: 0 }
    ] }],
    origin: { code: 'SFO', name: 'San Francisco' }, destination: { code: 'NYC', name: 'New York' },
    fare_basis: 'per-person', complete: true, total_results: 829, has_more: true
  });
  const leg = (from, to, date) => ({ origin: { airports: [from], locationType: 'airports' }, destination: { airports: [to], locationType: 'airports' }, date, flex: 'exact' });
  const search = { legs: [leg('SFO', 'NYC', '2027-02-10'), leg('NYC', 'SFO', '2027-02-17')], passengers: ['ADT', 'ADT'],
    passengerDetails: [{ ptc: 'ADT' }, { ptc: 'ADT' }], sortMode: 'price_a' };
  const body = userSearchParams => ({ filterParams: {}, userSearchParams, searchMetaData: { pageNumber: 1, searchTypes: [], priceMode: 'per-person' } });
  assert.deepEqual(requests.map(request => request.method + ' ' + request.url), Array(2).fill('POST ' + origin + poll));
  assert.deepEqual(requests.map(request => JSON.parse(request.body)), [body(search), body({ ...search, searchId })]);
  for (const { headers } of requests) {
    assert.deepEqual([headers['X-CSRF'], headers['Content-Type']], [formToken, 'application/json']);
  }
});

test('A KAYAK hotel search resolves the place and returns nightly prices', async () => {
  const slug = 'kayak.search_hotels';
  const { args, poll } = reads[slug];
  const { result, requests } = await open(slug).page.checkGuards(slug, args);
  assert.deepEqual(result.data, {
    hotels: [{ id: '14777', name: 'Fixture Inn', price: 110, currency: 'USD', provider: 'Second Agency', stars: 3, rating: 8.4 }],
    destination: 'Austin, Texas, United States', price_basis: 'nightly-base', complete: true, total_results: 40, has_more: true
  });
  assert.deepEqual(requests.map(request => request.method + ' ' + request.url), [
    'GET ' + origin + '/mvm/smartyv2/search?f=j&s=50&lc=en&lc_cc=US&where=Austin', ...Array(2).fill('POST ' + origin + poll)
  ]);
  const body = extra => ({ filterParams: {}, sortParams: { sortMode: 'rank_a' }, userSearchParams: {
    searchLocation: { locationType: 'city', locationQuery: '22863' }, adults: '2', rooms: '1', childAges: [],
    checkin: '2027-02-10', checkout: '2027-02-12', pageType: 'results', ...extra
  }, priceMode: 'nightly-base', pageNumber: 1, metadata: { impressionCount: 1 } });
  assert.deepEqual(requests.slice(1).map(request => JSON.parse(request.body)), [body(), body({ searchId })]);
  assert.equal(requests[1].headers['X-CSRF'], formToken);

  const party = await open(slug, { answer: { searchFormStatus: { ...hotelAnswer.searchFormStatus, adults: 3 } } }).page.invoke(slug, { ...args, guests: 3 });
  assert.equal(party.result.success, true);
  assert.equal(JSON.parse(party.requests[1].body).userSearchParams.adults, '3');

  for (const [place, locationType, locationQuery] of [
    [{ loctype: 'hotel', hid: 14777, ctid: 22863 }, 'hotel', '14777'],
    [{ loctype: 'reg', rid: 131 }, 'region', '131'],
    [{ loctype: 'ap', ap: 'AUS', ctid: 22863 }, 'airport', 'AUS']
  ]) {
    const searched = await open(slug, { places: [place] }).page.invoke(slug, { ...args, destination: 'Bath & Wells' });
    assert.equal(searched.result.success, true, locationType);
    assert.equal(new URL(searched.requests[0].url).searchParams.get('where'), 'Bath & Wells');
    assert.deepEqual(JSON.parse(searched.requests[1].body).userSearchParams.searchLocation, { locationType, locationQuery });
  }
});

test('KAYAK hotels after the separator are not matches', async () => {
  const slug = 'kayak.search_hotels';
  const other = { ...inn, hid: 14779, localizedHotelName: 'Other Option' };
  for (const [results, ids] of [[[inn, other, display, other], ['14777']], [[display, other, other], []]]) {
    const { result } = await open(slug, { answer: { results, resultSeparator: separator } }).page.invoke(slug, reads[slug].args);
    assert.deepEqual([result.data.hotels.map(hotel => hotel.id), result.data.total_results, result.data.has_more, result.data.complete],
      [ids, ids.length, false, true]);
  }
});

test('KAYAK flight places can be names, and a one-way search has one leg', async () => {
  const slug = 'kayak.search_flights';
  const { legs: roundTrip, passengerDetails } = flightAnswer.searchStatus;
  const oneWay = { priceMode: 'total', searchStatus: { legs: roundTrip.slice(0, 1), passengerDetails: passengerDetails.slice(0, 1) } };
  const { result, requests } = await open(slug, { answer: oneWay }).page.invoke(slug, { origin: 'san francisco', destination: 'nyc', depart_date: '2027-02-10' });
  assert.equal(result.data.fare_basis, 'total', 'KAYAK decides what a fare covers');
  assert.deepEqual(requests.slice(0, 2).map(request => request.url), ['san%20francisco', 'nyc']
    .map(text => origin + '/mvm/smartyv2/search?f=j&s=airportonly&where=' + text));
  const { legs, passengers } = JSON.parse(requests[2].body).userSearchParams;
  assert.deepEqual([legs.length, legs[0].origin.airports, legs[0].destination.airports, passengers], [1, ['SFO'], ['NYC'], ['ADT']]);
});

test('KAYAK searches refuse an answer they cannot trust', async () => {
  const status = flightAnswer.searchStatus;
  const flightLegs = status.legs;
  const form = hotelAnswer.searchFormStatus;
  const cases = [
    ['kayak-form-token-missing', { html: '<main>Are you a robot?</main>' }],
    ['kayak-form-token-missing', { html: html({ serverData: { global: {} } }) }],
    ['kayak-page-session-expired', { poll: { status: 401 } }],
    ['kayak-verification-required', { poll: { status: 403, json: { code: 'BOT_CAPTCHA_REDIRECT' } } }],
    ['kayak-verification-required', { poll: { type: 'opaqueredirect' } }],
    ['kayak-api-shape-mismatch', { answer: { searchId: '' } }],
    ['kayak-api-shape-mismatch', { answer: { status: undefined } }],
    ['kayak-api-shape-mismatch', { answer: { filteredCount: undefined } }],
    ['kayak-api-shape-mismatch', { answer: { results: [] } }],
    ['kayak-api-shape-mismatch', { answer: { results: [{ type: 'core', resultType: 'core' }] } }]
  ];
  const flightCases = [
    ['kayak-search-mismatch', { answer: { searchStatus: { ...status, legs: flightLegs.slice(0, 1) } } }],
    ['kayak-search-mismatch', { answer: { searchStatus: { ...status, passengerDetails: status.passengerDetails.slice(1) } } }],
    ['kayak-search-mismatch', { answer: { searchStatus: { ...status, legs: [{ ...flightLegs[0], date: '2027-02-11' }, flightLegs[1]] } } }],
    ['kayak-search-mismatch', { answer: { searchStatus: { ...status, legs: [{ ...flightLegs[0], origin: located('OAK', 'Oakland') }, flightLegs[1]] } } }],
    ['kayak-search-mismatch', { answer: { searchStatus: { ...status, legs: [{ ...flightLegs[0], destination: located('BOS', 'Boston') }, flightLegs[1]] } } }]
  ];
  const hotelCases = [
    ['kayak-page-session-expired', { lookup: { status: 401 } }],
    ['kayak-verification-required', { lookup: { status: 403, json: { code: 'BOT_CAPTCHA_REDIRECT' } } }],
    ['kayak-verification-required', { lookup: { type: 'opaqueredirect' } }],
    ['kayak-place-not-found', { places: [] }],
    ['kayak-place-type-unsupported', { places: [{ loctype: 'lm', ctid: 22863 }, places.Austin[0]] }],
    ['kayak-api-shape-mismatch', { places: { items: [] } }],
    ['kayak-api-shape-mismatch', { answer: { resultSeparator: {} } }],
    ['kayak-api-shape-mismatch', { answer: { results: [full], filteredCount: 1 } }],
    ...[{ checkin: '2027-02-09' }, { checkout: '2027-02-13' }, { adults: 1 }, { searchLocation: { ...form.searchLocation, cityId: '1' } }]
      .map(changed => ['kayak-search-mismatch', { answer: { searchFormStatus: { ...form, ...changed } } }])
  ];
  for (const [slug, list] of [['kayak.search_flights', [...cases, ...flightCases]], ['kayak.search_hotels', [...cases, ...hotelCases]]]) {
    for (const [reason, options] of list) {
      const { result, requests } = await open(slug, options).page.invoke(slug, reads[slug].args);
      const label = slug + ' ' + JSON.stringify(options).slice(0, 120);
      assert.deepEqual([result.success, result.reason, result.code, result.data], [false, reason, 'RECIPE_DOM_FALLBACK_PENDING', undefined], label);
      if (options.lookup || reason === 'kayak-form-token-missing' || reason.startsWith('kayak-place')) {
        assert.ok(requests.every(request => request.method === 'GET'), label + ' starts no search');
      } else if (reason === 'kayak-verification-required') assert.equal(requests.filter(request => request.method === 'POST').length, 2, 'A refused search is not repeated');
    }
  }
});

test('A KAYAK search says when it did not finish or found nothing', async () => {
  for (const [slug, list] of [['kayak.search_flights', 'flights'], ['kayak.search_hotels', 'hotels']]) {
    const { args } = reads[slug];
    // An MCP call gives up after 30 s, and the last case never gets the answer to its fifth request.
    for (const takes of [() => 0, () => 3000, () => 4000, () => 6500, index => index < 4 ? 1000 : 60000]) {
      const { page, elapsed } = open(slug, { answer: { status: 'second-phase' }, takes });
      const partial = await page.run(slug, args);
      assert.deepEqual([partial.result.data?.[list].length, partial.result.data?.complete], [1, false], slug + ' ' + takes);
      assert.ok(elapsed() > 17500 && elapsed() <= 25000, slug + ' ' + takes + ' took ' + elapsed());
    }
    const silent = await open(slug, { takes: () => 60000 }).page.run(slug, args);
    assert.deepEqual([silent.result.success, silent.result.code], [false, 'RECIPE_TIMEOUT']);
    const unfinished = await open(slug, { answer: { status: 'second-phase', results: undefined, filteredCount: 0 } }).page.invoke(slug, args);
    assert.deepEqual([unfinished.result.reason, unfinished.result.code], ['kayak-search-unfinished', 'RECIPE_TIMEOUT']);
    // KAYAK can hide every result it found.
    const none = await open(slug, { answer: { results: [], filteredCount: 0 } }).page.invoke(slug, args);
    assert.deepEqual([none.result.data[list], none.result.data.complete, none.result.data.total_results, none.result.data.has_more], [[], true, 0, false]);
    const all = await open(slug, { answer: { filteredCount: 2 } }).page.invoke(slug, args);
    assert.deepEqual([all.result.data[list].length, all.result.data.total_results, all.result.data.has_more], [1, 2, false]);
  }
});

test('KAYAK searches check their arguments before any request', async () => {
  const flights = reads['kayak.search_flights'].args;
  const hotels = reads['kayak.search_hotels'].args;
  for (const [slug, args] of [
    ...['10.02.2027', '2027-02-30', '2027-13-01'].map(date => ['kayak.search_flights', { origin: 'SFO', destination: 'NYC', depart_date: date }]),
    ['kayak.search_flights', { ...flights, return_date: '2027-02-09' }],
    ['kayak.search_flights', { ...flights, return_date: 'later' }],
    ['kayak.search_flights', { ...flights, passengers: 10 }],
    ['kayak.search_hotels', { ...hotels, check_in: 'today' }],
    ['kayak.search_hotels', { ...hotels, check_out: hotels.check_in }],
    ['kayak.search_hotels', { ...hotels, guests: 100 }]
  ]) {
    const { result, requests } = await open(slug).page.invoke(slug, args);
    assert.deepEqual([result.success, result.code, requests.length], [false, 'RECIPE_SCHEMA_INVALID', 0], JSON.stringify(args));
  }
});

test('KAYAK place lookups stay limited to suggestions', () => {
  const handlers = require('../../catalog/handlers/kayak.js');
  assert.deepEqual(['flights', 'hotels'].map(kind => handlers['kayak.search_' + kind].boundRead.requests[0].query),
    [{ f: ['j'], s: ['airportonly'] }, { f: ['j'], s: ['50'] }]);
});

test('Saved KAYAK alerts stay off until their fields are known', async () => {
  const handler = require('../../catalog/handlers/kayak.js')['kayak.get_price_alert'];
  assert.equal(handler.executionAvailable, false);
  assert.equal(handler.boundRead, undefined);
  assert.equal((await handler.handle({ alert_id: '1' }, {})).reason, 'kayak-read-transport-unconfirmed');
});
