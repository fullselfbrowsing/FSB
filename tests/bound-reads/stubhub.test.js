'use strict';

const assert = require('node:assert/strict');
const { test } = require('node:test');
const { createBoundReadPage } = require('../helpers/bound-read-harness.js');

const ORIGIN = 'https://www.stubhub.com';
const HOUR = 3600000;
// Values that StubHub keeps in its page data: a visitor token, tracking IDs and the checkout signature.
const secrets = ['fixture-user-token', 'fixture-query-id', 'fixture-checkout-hash'];

// The page escapes "<" in its data, as StubHub does.
const pageHtml = index => '<html><head><title>StubHub</title></head><body><main>Tickets</main><script id="index-data" type="application/json">'
  + JSON.stringify(index).replace(/</g, '\\u003c') + '</script></body></html>';

function event(eventId, start, offsetHours, extra = {}) {
  return {
    eventId, queryId: 'fixture-query-id', userToken: 'fixture-user-token', name: 'Fixture Band ' + eventId,
    url: `${ORIGIN}/fixture-band-tickets/event/${eventId}/?qid=fixture-query-id&index=stubhub&ut=fixture-user-token`,
    formattedDate: 'Oct 01', formattedTime: '8:00 PM', isTbd: false, isDateConfirmed: true, isTimeConfirmed: true, eventState: 1,
    venueName: 'Fixture Hall', formattedVenueLocation: 'Springfield, IL, USA', venueCity: 'Springfield', countryName: 'USA',
    contextSensitiveFormattedMinPrice: '$45', hasActiveListings: true, isMultidayEvent: false,
    eventMetadata: { common: { eventStartDateTime: Date.parse(start), venueTimeZoneOffset: String(offsetHours * HOUR) } },
    ...extra
  };
}

const london = event(1003, '2027-02-03T19:30:00Z', 0, { formattedVenueLocation: undefined, venueCity: 'London', venueStateProvince: '',
  countryName: 'United Kingdom', contextSensitiveFormattedMinPrice: undefined, formattedMinPrice: '\u00a338' });
delete london.eventMetadata.common.venueTimeZoneOffset;
const EVENTS = [
  // 8 PM in Illinois on 1 February is already 2 February in UTC.
  event(1001, '2027-02-02T02:00:00Z', -6),
  // A relocated event links to its replacement.
  event(1002, '2027-02-02T23:30:00Z', 11, { formattedVenueLocation: 'Montr\u00e9al, QC, Canada', venueCity: 'Montr\u00e9al', isTimeConfirmed: false,
    eventState: 5, url: ORIGIN + '/fixture-band-tickets/event/1012/?ut=fixture-user-token' }),
  london,
  event(1004, '2027-02-04T15:00:00Z', -6, { formattedVenueLocation: undefined, venueStateProvince: 'IL', isMultidayEvent: true, contextSensitiveFormattedMinPrice: '', hasActiveListings: false,
    url: 'https://partner.example/event/1004/' })
];

const searchIndex = (keyword, items = EVENTS, totalCount = items.length, extra = {}) => ({
  appName: 'viagogo-find', sellSearch: false, sortedBy: 3, searchGuid: 'fixture-query-id',
  searchKeyword: JSON.stringify(keyword).slice(1, -1), topSearchResults: { entityType: 0 },
  eventGrids: { 0: { items, totalCount, pageIndex: 0, pageSize: 20, remaining: 0 } }, ...extra
});

function searchPage(index) {
  return createBoundReadPage({
    app: 'stubhub', url: ORIGIN + '/', secrets,
    respond: request => ({ text: pageHtml(index || searchIndex(new URL(request.url).searchParams.get('q'))) })
  });
}

const EVENT_URL = ORIGIN + '/fixture-band-tickets/event/1001/';

function listing(id, extra = {}) {
  return {
    id, listingId: id, eventId: 1001, section: '214', row: 'N', seat: '_', seatFrom: '5', seatTo: '8', availableTickets: 4,
    availableQuantities: [1, 2, 4], rawPrice: 58.75, price: '$59', formattedTotalPrice: '$118', buyerCurrencyCode: 'USD', listingCurrencyCode: 'GBP',
    gridListingPriceAndFeeDisclosure: { message: 'incl. fees', hasValue: true }, ticketTypeName: 'Mobile Transfer ticket',
    listingNotes: [{ formattedListingNoteContent: 'Clear view', showToBuyer: true }, { formattedListingNoteContent: 'Seller memo', showToBuyer: false }],
    hideSeatAndRowInfo: false, showRecentlySold: false, aipHash: 'fixture-checkout-hash', ...extra
  };
}

const eventIndex = (extra = {}) => ({
  appName: 'viagogo-event', eventId: 1001, eventName: 'Fixture Band', venueName: 'Fixture Hall', venueCity: 'Springfield',
  formattedLocalEventDateTime: '2027-02-01T20:00:00', eventState: 1, isDateConfirmed: true, isTimeConfirmed: true, isDateTimeTba: false,
  grid: { eventId: 1001, items: [listing(9001), listing(9002, { hideSeatAndRowInfo: true, row: 'Z', soldXTimeAgoSiteMessage: { message: 'Sold 2 hours ago' } })],
    quantity: 2, currentPage: 1, pageSize: 40, totalCount: 153 },
  ...extra
});

const listingPage = (index = eventIndex(), url = EVENT_URL) => createBoundReadPage({
  app: 'stubhub', url, secrets, respond: () => ({ text: pageHtml(index) })
});

function refused(outcome, reason, requests = 1) {
  assert.equal(outcome.result.success, false);
  assert.equal(outcome.result.reason, reason, JSON.stringify(outcome.result));
  assert.equal(outcome.requests.length, requests);
}

test('search_events reads the results that StubHub embeds in its search page', async () => {
  const { result, requests } = await searchPage().checkGuards('stubhub.search_events', { keyword: ' Fixture Band ' });
  assert.equal(requests.length, 1);
  const [request] = requests;
  assert.equal(request.url, ORIGIN + '/secure/Search?q=Fixture%20Band&dates=0%2Cnull%2Cnull');
  assert.deepEqual([request.source, request.method, request.body, request.headers.Accept, request.credentials],
    ['page', 'GET', null, 'text/html', 'include']);
  const link = id => `${ORIGIN}/fixture-band-tickets/event/${id}/`;
  assert.deepEqual(result.data, {
    events: [
      { id: '1001', name: 'Fixture Band 1001', status: 'scheduled', date: '2027-02-01', date_confirmed: true, time: '20:00', venue: 'Fixture Hall', city: 'Springfield',
        location: 'Springfield, IL, USA', url: link(1001), lowest_price: '$45', has_tickets: true },
      { id: '1002', name: 'Fixture Band 1002', status: 'relocated', date: '2027-02-03', date_confirmed: true, time: null, venue: 'Fixture Hall', city: 'Montr\u00e9al',
        location: 'Montr\u00e9al, QC, Canada', url: link(1012), lowest_price: '$45', has_tickets: true },
      { id: '1003', name: 'Fixture Band 1003', status: 'scheduled', date: '2027-02-03', date_confirmed: true, time: '19:30', venue: 'Fixture Hall', city: 'London',
        location: 'London, United Kingdom', url: link(1003), lowest_price: '\u00a338', has_tickets: true },
      { id: '1004', name: 'Fixture Band 1004', status: 'scheduled', date: '2027-02-04', date_confirmed: true, time: null, venue: 'Fixture Hall', city: 'Springfield',
        location: 'Springfield, IL, USA', url: null, lowest_price: null, has_tickets: false }
    ],
    total_count: 4, checked_count: 4, truncated: false
  });
});

test('search_events filters by city and by the local date at the venue', async () => {
  const today = new Date().toISOString().slice(0, 10);
  const shift = (day, days) => new Date(Date.parse(day) + days * 24 * HOUR).toISOString().slice(0, 10);
  for (const [args, dates, ids] of [
    [{ start_date: '2027-02-01', end_date: '2027-02-01' }, '4,2027-01-31,2027-02-03', ['1001']],
    [{ start_date: '2027-02-03', end_date: '2027-02-03' }, '4,2027-02-02,2027-02-05', ['1002', '1003']],
    [{ start_date: '2027-02-04' }, '4,2027-02-03,' + shift('2027-02-04', 3652), ['1004']],
    [{ end_date: '2099-12-31' }, `4,${shift(today, -1)},2100-01-02`, ['1001', '1002', '1003', '1004']],
    [{ end_date: '2020-01-01' }, '4,2019-12-31,2020-01-03', []],
    [{ city: 'montreal' }, '0,null,null', ['1002']],
    [{ city: 'Springfield, IL' }, '0,null,null', ['1001', '1004']],
    [{ city: 'Springfield, Illinois' }, '0,null,null', ['1001', '1004']],
    [{ city: 'London, UK' }, '0,null,null', ['1003']],
    [{ city: 'Spring' }, '0,null,null', []]
  ]) {
    const { result, requests } = await searchPage().invoke('stubhub.search_events', { keyword: 'Fixture', ...args });
    assert.equal(new URL(requests[0].url).searchParams.get('dates'), dates);
    assert.deepEqual(result.data.events.map(entry => entry.id), ids, JSON.stringify(args));
    // StubHub's own count covers other cities and dates, so it is not returned here.
    assert.deepEqual([result.data.total_count, result.data.checked_count, result.data.truncated], [null, 4, false]);
  }
  // The router sends calls with empty arguments to the handler only.
  const { result, requests } = await searchPage().run('stubhub.search_events', { keyword: 'Fixture', city: '', start_date: '', end_date: '' });
  assert.equal(new URL(requests[0].url).searchParams.get('dates'), '0,null,null');
  assert.deepEqual([result.data.events.length, result.data.total_count], [4, 4]);
});

test('search_events prefers the region that was asked for and says when it matched only the city name, or nothing', async () => {
  const place = (id, formattedVenueLocation) => event(id, '2027-02-05T00:30:00Z', -5, { formattedVenueLocation, venueCity: formattedVenueLocation.split(',')[0] });
  // StubHub writes a region for venues in the USA and often none for other countries.
  const items = [...EVENTS, place(1006, 'London, ON, Canada'), place(1007, 'Athens, Greece'), place(1008, 'Birmingham, United Kingdom'), place(1009, 'Las Vegas, NV, USA')];
  const all = ['Springfield, IL, USA', 'Montr\u00e9al, QC, Canada', 'London, United Kingdom', 'London, ON, Canada', 'Athens, Greece', 'Birmingham, United Kingdom', 'Las Vegas, NV, USA'];
  for (const [args, ids, places, regionMatched] of [
    [{ city: 'London' }, ['1003', '1006']],
    [{ city: 'London, ON' }, ['1006']],
    [{ city: 'Las Vegas,NV' }, ['1009']],
    [{ city: 'Athens, Greece' }, ['1007']],
    [{ city: 'Athens, GA' }, ['1007'], all, false],
    [{ city: 'Birmingham, AL' }, ['1008'], all, false],
    [{ city: 'Las Vegas, NM' }, ['1009'], all, false],
    [{ city: 'Las Vegas, Nevada' }, ['1009'], all, false],
    [{ city: 'Montreal, Quebec' }, ['1002'], all, false],
    [{ city: 'Paris, TX' }, [], all],
    [{ city: 'Londres' }, [], all],
    [{ city: 'Londres', start_date: '2027-02-04', end_date: '2027-02-04' }, [], [all[0], ...all.slice(3)]]
  ]) {
    const { result } = await searchPage(searchIndex('Fixture', items)).invoke('stubhub.search_events', { keyword: 'Fixture', ...args });
    assert.deepEqual(result.data.events.map(entry => entry.id), ids, JSON.stringify(args));
    assert.deepEqual([result.data.checked_locations, result.data.city_region_matched], [places, regionMatched], JSON.stringify(args));
  }
});

test('search_events says when a date is provisional or an event has changed', async () => {
  for (const [extra, status, confirmed, time] of [
    [{ isDateConfirmed: false }, 'scheduled', false, null],
    [{ isDateConfirmed: undefined }, 'scheduled', false, null],
    [{ eventState: 2 }, 'postponed', false, null],
    [{ eventState: 3 }, 'cancelled', true, '20:00'],
    [{ eventState: 4 }, 'rescheduled', true, '20:00'],
    [{ eventState: 6 }, 'relocated_and_rescheduled', true, '20:00'],
    [{ eventState: 9 }, 'duplicate', true, '20:00'],
    [{ eventState: 10 }, 'does_not_exist', true, '20:00'],
    [{ eventState: 77 }, null, true, '20:00']
  ]) {
    const { result } = await searchPage(searchIndex('Fixture', [event(1001, '2027-02-02T02:00:00Z', -6, extra)])).invoke('stubhub.search_events', { keyword: 'Fixture' });
    const [entry] = result.data.events;
    assert.deepEqual([entry.status, entry.date, entry.date_confirmed, entry.time], [status, '2027-02-01', confirmed, time], JSON.stringify(extra));
  }
});

test('search_events keeps an undated event and says when StubHub has more results', async () => {
  const undated = event(1005, '2027-02-02T02:00:00Z', -6, { eventMetadata: {} });
  for (const [args, total] of [[{}, 7140], [{ start_date: '2027-01-01' }, null]]) {
    const { result } = await searchPage(searchIndex('Fixture', [undated], 7140)).invoke('stubhub.search_events', { keyword: 'Fixture', ...args });
    const [{ date, date_confirmed: confirmed, time }] = result.data.events;
    assert.deepEqual([date, confirmed, time], [null, false, null]);
    assert.deepEqual([result.data.total_count, result.data.checked_count, result.data.truncated], [total, 1, true]);
  }
  const none = await searchPage(searchIndex('Fixture', [])).invoke('stubhub.search_events', { keyword: 'Fixture' });
  assert.deepEqual(none.result.data, { events: [], total_count: 0, checked_count: 0, truncated: false });
});

test('search_events checks that the page answered the requested keyword', async () => {
  for (const keyword of ['AC/DC & "Friends"', 'Beyonc\u00e9  <Live>']) {
    const { result, requests } = await searchPage().invoke('stubhub.search_events', { keyword });
    assert.equal(result.success, true, JSON.stringify(result));
    assert.equal(new URL(requests[0].url).searchParams.get('q'), keyword);
  }
  for (const index of [searchIndex('Another Band'), searchIndex('Fixture', EVENTS, 4, { searchKeyword: undefined, isExploreMode: true })]) {
    refused(await searchPage(index).invoke('stubhub.search_events', { keyword: 'Fixture' }), 'stubhub-search-mismatch');
  }
});

test('search_events rejects page data it cannot read', async () => {
  for (const index of [{}, null, searchIndex('Fixture', EVENTS, 'many'), searchIndex('Fixture', {}, 4), searchIndex('Fixture', [], 15),
    searchIndex('Fixture', [event(1001, '2027-02-02T02:00:00Z', -6, { name: '' })]), searchIndex('Fixture', [event('1001', '2027-02-02T02:00:00Z', -6)])]) {
    const page = createBoundReadPage({ app: 'stubhub', url: ORIGIN + '/', respond: () => ({ text: pageHtml(index) }) });
    refused(await page.invoke('stubhub.search_events', { keyword: 'Fixture' }), 'stubhub-search-shape-mismatch');
  }
});

test('get_listing reads one listing from the event page open in the tab', async () => {
  const { result, requests } = await listingPage(eventIndex(), EVENT_URL + '?quantity=4&qid=fixture-query-id').checkGuards('stubhub.get_listing', { listing_id: '9001' });
  assert.equal(requests.length, 1);
  const [request] = requests;
  assert.equal(request.url, EVENT_URL + '?listingId=9001&quantity=4');
  assert.deepEqual([request.source, request.method, request.headers.Accept], ['page', 'GET', 'text/html']);
  assert.deepEqual(result.data, { listing: {
    id: '9001', price: '$59', price_amount: 58.75, currency: 'USD', price_note: 'incl. fees', section: '214', row: 'N', seat_from: '5', seat_to: '8',
    quantity: 4, sellable_quantities: [1, 2, 4], ticket_type: 'Mobile Transfer ticket', notes: ['Clear view'], sold: false,
    event_id: '1001', event_name: 'Fixture Band', event_status: 'scheduled', event_date: '2027-02-01T20:00:00', event_date_confirmed: true, venue: 'Fixture Hall', city: 'Springfield',
    url: EVENT_URL + '?listingId=9001&quantity=4'
  } });
});

test('get_listing prefers the listing StubHub opens, and respects sold and hidden seats', async () => {
  const opened = await listingPage(eventIndex({ eventListing: listing(9050, { price: '$310', rawPrice: 310 }) })).invoke('stubhub.get_listing', { listing_id: '9050' });
  assert.deepEqual([opened.result.data.listing.id, opened.result.data.listing.price_amount], ['9050', 310]);
  const { result } = await listingPage().invoke('stubhub.get_listing', { listing_id: '9002' });
  const { row, seat_from: from, seat_to: to, section, sold } = result.data.listing;
  assert.deepEqual([row, from, to, section, sold], [null, null, null, '214', true]);
  const flagged = await listingPage(eventIndex({ eventListing: listing(9050, { showRecentlySold: true }) })).invoke('stubhub.get_listing', { listing_id: '9050' });
  assert.equal(flagged.result.data.listing.sold, true);
});

test('get_listing says when the event date is provisional or the event has changed', async () => {
  for (const [extra, status, date, confirmed] of [
    [{ isDateConfirmed: false, isTimeConfirmed: false, isDateTimeTba: true }, 'scheduled', '2027-02-01', false],
    [{ isDateConfirmed: false }, 'scheduled', '2027-02-01', false],
    [{ isTimeConfirmed: false }, 'scheduled', '2027-02-01', true],
    [{ isDateTimeTba: true }, 'scheduled', '2027-02-01', true],
    [{ eventState: 2 }, 'postponed', '2027-02-01', false],
    [{ eventState: 3 }, 'cancelled', '2027-02-01T20:00:00', true],
    [{ formattedLocalEventDateTime: '' }, 'scheduled', null, false]
  ]) {
    const { result } = await listingPage(eventIndex(extra)).invoke('stubhub.get_listing', { listing_id: '9001' });
    const { event_status: gotStatus, event_date: gotDate, event_date_confirmed: gotConfirmed } = result.data.listing;
    assert.deepEqual([gotStatus, gotDate, gotConfirmed], [status, date, confirmed], JSON.stringify(extra));
  }
});

test('get_listing accepts the address forms of an event page', async () => {
  for (const [url, path] of [[ORIGIN + '/event/1001', '/event/1001/'], [ORIGIN + '/ph/fixture-band-tickets/event/1001/?quantity=0', '/ph/fixture-band-tickets/event/1001/']]) {
    const { result, requests } = await listingPage(eventIndex(), url).invoke('stubhub.get_listing', { listing_id: '9001' });
    assert.equal(result.success, true, JSON.stringify(result));
    assert.equal(requests[0].url, ORIGIN + path + '?listingId=9001');
  }
  for (const url of [ORIGIN + '/', ORIGIN + '/fixture-band-tickets/performer/1001/', ORIGIN + '/event/1001/checkout']) {
    refused(await listingPage(eventIndex(), url).invoke('stubhub.get_listing', { listing_id: '9001' }), 'stubhub-event-page-required', 0);
  }
});

test('get_listing refuses a listing that the event page does not hold', async () => {
  for (const [index, reason] of [
    [eventIndex(), 'stubhub-listing-not-on-event-page'],
    [eventIndex({ requestedListingUnavailable: false }), 'stubhub-listing-not-on-event-page'],
    [eventIndex({ requestedListingUnavailable: true }), 'stubhub-listing-unavailable'],
    [eventIndex({ eventListing: listing(9050, { eventId: 1002 }) }), 'stubhub-listing-not-on-event-page'],
    [eventIndex({ eventId: 1002, eventListing: listing(9050) }), 'stubhub-event-mismatch'],
    [eventIndex({ eventListing: listing(9050, { price: '' }) }), 'stubhub-listing-shape-mismatch'],
    [eventIndex({ grid: { items: null } }), 'stubhub-listing-shape-mismatch'],
    [{}, 'stubhub-listing-shape-mismatch']
  ]) refused(await listingPage(index).invoke('stubhub.get_listing', { listing_id: '9050' }), reason);
  for (const status of [404, 410]) {
    refused(await listingPage().invoke('stubhub.get_listing', { listing_id: '9001' }, { respond: () => ({ status }) }), 'stubhub-event-not-found');
  }
});

test('both reads stop at a bot check', async () => {
  for (const status of [202, 403, 405]) {
    const challenge = { respond: () => ({ status, text: '<html>Please enable JS</html>' }) };
    refused(await searchPage().invoke('stubhub.search_events', { keyword: 'Fixture' }, challenge), 'stubhub-verification-required');
    refused(await listingPage().invoke('stubhub.get_listing', { listing_id: '9001' }, challenge), 'stubhub-verification-required');
  }
});

test('invalid arguments send no request', async () => {
  for (const args of [{ keyword: '  ' }, { keyword: 'Fixture', start_date: '02/01/2027' }, { keyword: 'Fixture', end_date: '2027-02-30' },
    { keyword: 'Fixture', start_date: '2027-02-02', end_date: '2027-02-01' }]) {
    const { result, requests } = await searchPage().invoke('stubhub.search_events', args);
    assert.deepEqual([result.code, requests.length], ['RECIPE_SCHEMA_INVALID', 0], JSON.stringify(args));
  }
  for (const id of ['0', 'abc', '9001/../1', '9001&quantity=9', '12345678901234567']) {
    const { result, requests } = await listingPage().invoke('stubhub.get_listing', { listing_id: id });
    assert.deepEqual([result.code, requests.length], ['RECIPE_SCHEMA_INVALID', 0], id);
  }
});
