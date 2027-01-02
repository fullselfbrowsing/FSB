'use strict';

const assert = require('node:assert/strict');
const { test } = require('node:test');
const { createBoundReadPage } = require('../helpers/bound-read-harness.js');

const origin = 'https://www.uber.com';
const url = origin + '/us/en/';
const ada = { firstName: 'Ada', lastName: 'Rider', hasUberEmail: false, pictureName: 'ada-1.jpeg', pictureUrl: 'https://images.example/ada-1.jpeg' };
const place = { latitude: 37.7749, longitude: -122.4194 };
const usd = amountE5 => ({ amountE5, currencyCode: 'USD' });

const answers = {
  getCurrentUser: { user: ada },
  pudoLocationSearch: [
    { id: 'place-sfo', addressLine1: 'San Francisco International Airport (SFO)', addressLine2: 'San Francisco, CA', provider: 'google_places',
      type: 'LOCATION', tag: 'AIRPORT', categories: ['AIRPORT', 'place'], source: 'SEARCH' },
    { id: 'fd796b38-76c7-4ecc-bb27-f20128c696b7', addressLine1: 'A row that the page leaves out' },
    { id: 'place-home', addressLine1: '1 Fixture Street', savedPlacesMeta: { tag: 'HOME', label: 'Home' } }],
  getUserTravelStatus: { isUserTraveling: true, cityId: 25 },
  getMembershipAttributes: { response: { membership_member_state: { value: 'Active' }, savings_average_monthly_savings: usd('3000000'),
    offering_monthly_offering_price: usd('999000'), savings_nonmember_potential_savings: usd('1250000') } },
  getPastActivities: { pastActivities: [
    { title: 'Ferry Building', subTitle: 'Dec 20, 6:04 PM', tertiaryTitle: '$17.46', orderType: 'ORDER_TYPE_MOBILITY', detailsUrl: 'https://riders.uber.com/trips/trip-1',
      ctaUrl: 'https://m.uber.com/looking?drop=1', thumbnailImageUrl: 'https://images.example/uberx.png', cardImageUrl: 'https://images.example/map.png', uuid: 'trip-1' },
    { title: 'Fixture Kitchen', orderType: 'ORDER_TYPE_EATS' }] },
  getMapHeroEnabledProducts: { status: 'success', enabledProducts: { RIDE: { defaultTitle: 'Ride' }, CONNECT: { defaultTitle: 'Courier' }, RENT: {} } },
  getUpcomingActivities: { upcomingTrip: { title: 'Oakland Airport', subTitle: 'Tomorrow, 7:30 AM', tertiaryTitle: 'UberX', imageUrl: 'https://images.example/trip.png',
    ctaUrl: 'https://riders.uber.com/trips/trip-2', uuid: 'trip-2' } },
  getProductSuggestions: { suggestions: [{ primaryText: 'Reserve', secondaryText: 'Reserve your ride in advance.', type: 'NAVIGATION_ITEM_TYPE_UBER_RESERVE',
    url: 'https://www.uber.com/us/en/ride/how-it-works/reserve/', imageUrl: 'https://images.example/reserve.png', isPromo: false }] }
};

// Each read: arguments, the lookup it sends, its body and its result.
const reads = {
  'uber.get_current_user': [{}, 'getCurrentUser', {},
    { user: { first_name: 'Ada', last_name: 'Rider', picture_url: 'https://images.example/ada-1.jpeg' } }],
  'uber.get_travel_status': [place, 'getUserTravelStatus', { location: place }, { is_traveling: true }],
  'uber.get_membership': [{}, 'getMembershipAttributes', { responseAttributes: ['membership_member_state', 'savings_member_cycle_savings',
    'offering_member_billing_type', 'membership_member_acquisition_price', 'membership_member_start_date', 'savings_average_monthly_savings',
    'offering_monthly_offering_price', 'savings_nonmember_potential_savings', 'membership_member_cycle_start_date', 'membership_member_signup_country_iso2'] },
    { membership: { average_monthly_savings: '$30.00 USD', monthly_price: '$9.99 USD', potential_savings: '$12.50 USD' } }],
  'uber.get_past_activities': [{}, 'getPastActivities', { cityId: 1, localeCode: 'en', showOnlyTrip: false }, { activities: [
    { title: 'Ferry Building', subtitle: 'Dec 20, 6:04 PM', amount: '$17.46', order_type: 'ORDER_TYPE_MOBILITY', details_url: 'https://riders.uber.com/trips/trip-1',
      rebook_url: 'https://m.uber.com/looking?drop=1', thumbnail_url: 'https://images.example/uberx.png', map_url: 'https://images.example/map.png' },
    { title: 'Fixture Kitchen', subtitle: '', amount: '', order_type: 'ORDER_TYPE_EATS', details_url: '', rebook_url: '', thumbnail_url: '', map_url: '' }] }],
  'uber.get_upcoming_activities': [{}, 'getUpcomingActivities', { cityId: 1, localeCode: 'en' }, { has_upcoming_trip: true, upcoming_trip: {
    title: 'Oakland Airport', subtitle: 'Tomorrow, 7:30 AM', detail: 'UberX', details_url: 'https://riders.uber.com/trips/trip-2', image_url: 'https://images.example/trip.png' } }],
  'uber.search_locations': [{ query: ' SFO ', ...place }, 'pudoLocationSearch', { ...place, query: 'SFO', type: 'PICKUP' }, { locations: [
    { id: 'place-sfo', address_line1: 'San Francisco International Airport (SFO)', address_line2: 'San Francisco, CA', provider: 'google_places',
      type: 'LOCATION', tag: 'AIRPORT', categories: ['AIRPORT', 'place'] },
    { id: 'place-home', address_line1: '1 Fixture Street', address_line2: '', provider: '', type: '', tag: '', categories: [] }] }],
  // Uber sends an object, and Chrome sorts its keys on the way out of the page.
  'uber.get_enabled_products': [{}, 'getMapHeroEnabledProducts', {}, { products: [
    { product_key: 'CONNECT', title: 'Courier' }, { product_key: 'RENT', title: 'RENT' }, { product_key: 'RIDE', title: 'Ride' }] }],
  'uber.get_product_suggestions': [{}, 'getProductSuggestions', { type: 'DEFAULT' }, { suggestions: [{ name: 'Reserve', description: 'Reserve your ride in advance.',
    type: 'NAVIGATION_ITEM_TYPE_UBER_RESERVE', url: 'https://www.uber.com/us/en/ride/how-it-works/reserve/', image_url: 'https://images.example/reserve.png' }] }]
};
const publicReads = ['uber.get_enabled_products', 'uber.get_product_suggestions'];
const accountReads = Object.keys(reads).filter(slug => !publicReads.includes(slug));
// A signed-out visitor can search places too, but the answer to a rider can hold saved places.
const openToVisitors = ['uber.search_locations', ...publicReads];

const lookupOf = request => new URL(request.url).pathname.replace('/api/', '');
const envelope = data => ({ json: { status: 'success', data } });
// The page keeps each answer under the lookup, its arguments and its options.
const userKey = JSON.stringify(['getCurrentUser', {}, { chainWithBootstrap: true, skipBootstrapOnNonEdgeCachedPages: true,
  skipOnBootstrapCondition: 'bootstrapData?.is_logged_in === false' }]);
const preload = data => ({ __preload_cache__: {
  '["getMapHeroEnabledProducts",{},{"chainWithBootstrap":true,"skipBootstrapOnNonEdgeCachedPages":true}]':
    { data: { status: 'success', data: answers.getMapHeroEnabledProducts } },
  [userKey]: { data: { status: 'success', data } } } });

function uberPage(changes = {}, globals = preload({ user: ada })) {
  return createBoundReadPage({ app: 'uber', url, globals, respond: request => {
    const data = { ...answers, ...changes }[lookupOf(request)];
    return data && (data.reply || envelope(data));
  } });
}

test('each read sends its declared lookup and returns the promised fields', async () => {
  const page = uberPage();
  for (const [slug, [args, lookup, body, data]] of Object.entries(reads)) {
    const { result, requests } = await page.checkGuards(slug, args);
    assert.deepEqual(result, { success: true, status: 200, data, tier: 'T1b' }, slug);
    const sent = requests.map(request => [request.method, request.url, JSON.parse(request.body)]);
    const post = (name, value) => ['POST', `${origin}/api/${name}?localeCode=en`, value];
    const check = accountReads.includes(slug) && lookup !== 'getCurrentUser' ? [post('getCurrentUser', {})] : [];
    assert.deepEqual(sent, [...check, post(lookup, body)], slug);
    for (const request of requests) {
      assert.deepEqual([request.headers['x-csrf-token'], request.headers['Content-Type'], request.credentials, request.redirect],
        ['x', 'application/json', 'include', 'manual']);
    }
  }
});

test('arguments reach the lookup', async () => {
  const page = uberPage();
  for (const [slug, args, field, value] of [
    ['uber.search_locations', { query: 'SFO', ...place, type: 'DROPOFF' }, 'type', 'DROPOFF'],
    ['uber.get_past_activities', { show_only_trip: true }, 'showOnlyTrip', true],
    ['uber.get_product_suggestions', { type: 'CUSTOM' }, 'type', 'CUSTOM']
  ]) {
    const { result, requests } = await page.invoke(slug, args);
    assert.equal(result.success, true);
    assert.equal(JSON.parse(requests.at(-1).body)[field], value);
  }
  for (const [slug, args] of [
    ['uber.search_locations', { query: ' ', ...place }], ['uber.search_locations', { query: 'SFO', latitude: 91, longitude: 0 }],
    ['uber.search_locations', { query: 'SFO', ...place, type: 'STOP' }], ['uber.get_travel_status', {}],
    ['uber.get_travel_status', { latitude: 1, longitude: -181 }], ['uber.get_past_activities', { show_only_trip: 'yes' }]
  ]) {
    for (const tier of ['T1a', 'T1b']) {
      const { result, requests } = await page.run(slug, args, { tier });
      assert.equal(result.code, 'RECIPE_SCHEMA_INVALID', slug + JSON.stringify(args));
      assert.deepEqual(requests, []);
    }
  }
});

test('an account read stops for a signed-out visitor, and the others do not need a user', async () => {
  for (const signedOut of [{}, { user: null }, { user: { hasUberEmail: false } }]) {
    const page = uberPage({ getCurrentUser: signedOut }, preload(signedOut));
    for (const slug of accountReads.filter(slug => !openToVisitors.includes(slug))) {
      const { result, requests } = await page.invoke(slug, reads[slug][0]);
      assert.equal(result.code, 'RECIPE_LOGGED_OUT', slug);
      assert.deepEqual(requests.map(lookupOf), ['getCurrentUser']);
    }
    for (const slug of openToVisitors) assert.equal((await page.invoke(slug, reads[slug][0])).result.success, true, slug);
  }
});

test('an account read refuses a tab that shows another account or none', async () => {
  for (const other of [{ firstName: 'Grace' }, { lastName: 'Driver' }, { pictureName: 'ada-2.jpeg' }]) {
    const page = uberPage({}, preload({ user: { ...ada, ...other } }));
    for (const slug of accountReads) {
      const { result, requests } = await page.invoke(slug, reads[slug][0]);
      assert.equal(result.reason, 'uber-account-changed', slug);
      assert.deepEqual(requests.map(lookupOf), ['getCurrentUser']);
    }
  }
  // Without a user in the page, nothing ties the answer to the tab. The page itself drops the user after 24 hours.
  for (const globals of [{}, { __preload_cache__: {} }, preload({}), preload({ user: {} })]) {
    const page = uberPage({}, globals);
    for (const slug of accountReads) {
      const { result, requests } = await page.invoke(slug, reads[slug][0]);
      assert.equal(result.reason, 'uber-account-unknown', slug);
      assert.deepEqual(requests.map(lookupOf), ['getCurrentUser']);
    }
    for (const slug of publicReads) assert.equal((await page.invoke(slug, reads[slug][0])).result.success, true, slug);
  }
});

test('another picture address alone does not refuse the tab', async () => {
  // The limit of the check: two accounts with the same names and picture name look the same.
  for (const user of [ada, { ...ada, pictureName: undefined }, { ...ada, pictureName: null }, { ...ada, lastName: null }]) {
    const page = uberPage({ getCurrentUser: { user } }, preload({ user: { ...user, pictureUrl: 'https://images.example/other.jpeg' } }));
    for (const slug of accountReads) assert.equal((await page.invoke(slug, reads[slug][0])).result.success, true, slug);
  }
});

test('the account check waits for a page that is still loading its user', async () => {
  const entry = {};
  entry.promise = new Promise(resolve => setTimeout(resolve, 20)).then(() => { entry.data = { status: 'success', data: { user: ada } }; });
  const { result } = await uberPage({}, { __preload_cache__: { [userKey]: entry } }).invoke('uber.get_past_activities');
  assert.equal(result.success, true);
});

test('an answer without a trip is not an error', async () => {
  for (const none of [{}, { upcomingTrip: null }]) {
    const { result } = await uberPage({ getUpcomingActivities: none }).invoke('uber.get_upcoming_activities');
    assert.deepEqual(result.data, { has_upcoming_trip: false, upcoming_trip: null });
  }
});

test('membership amounts keep their currency and stay empty when Uber sends none', async () => {
  const { result } = await uberPage({ getMembershipAttributes: { response: { membership_member_state: { value: 'Inactive' },
    offering_monthly_offering_price: { amountE5: '599000', currencyCode: 'GBP' }, savings_nonmember_potential_savings: { amountE5: 1250000 } } } })
    .invoke('uber.get_membership');
  assert.deepEqual(result.data.membership, { average_monthly_savings: '', monthly_price: '5.99 GBP', potential_savings: '12.50' });
});

test('an error or an unknown answer never becomes a result', async () => {
  // Present but unreadable amounts, such as one wrapped like membership_member_state.
  const unreadable = [{ value: usd('999000') }, usd('abc'), usd(''), usd({ low: 999000, high: 0 }), { currencyCode: 'USD' }, '9.99'];
  const amounts = ['savings_average_monthly_savings', 'offering_monthly_offering_price', 'savings_nonmember_potential_savings'];
  const refused = { reply: { json: { status: 'failure', data: { code: 500, message: 'Internal Server Error' } } } };
  const malformed = {
    pudoLocationSearch: [{}, [null], [{ addressLine1: 'No ID' }]],
    getUserTravelStatus: [{}, { isUserTraveling: 'false' }],
    getMembershipAttributes: [{}, { response: null }, { response: {} }, ...amounts.flatMap(name => unreadable.map(amount =>
      ({ response: { ...answers.getMembershipAttributes.response, [name]: amount } })))],
    getPastActivities: [{}, { pastActivities: {} }, { pastActivities: [...answers.getPastActivities.pastActivities, { subTitle: 'No title' }] }],
    getMapHeroEnabledProducts: [{ status: 'success' }, { status: 'success', enabledProducts: [] }, { status: 'failure', enabledProducts: {} },
      { enabledProducts: { RIDE: { defaultTitle: 'Ride' } } }],
    getUpcomingActivities: [[], { upcomingTrip: { uuid: 'trip-2' } }],
    getProductSuggestions: [{}, { suggestions: [{ type: 'NAVIGATION_ITEM_TYPE_RIDE' }] }]
  };
  for (const [slug, [args, lookup]] of Object.entries(reads)) {
    const failed = await uberPage({ [lookup]: refused }).invoke(slug, args);
    assert.equal(failed.result.reason, 'uber-api-error-envelope', slug);
    if (accountReads.includes(slug)) {
      assert.equal((await uberPage({ getCurrentUser: refused }).invoke(slug, args)).result.reason, 'uber-api-error-envelope', slug);
    }
    for (const data of malformed[lookup] || []) {
      const { result } = await uberPage({ [lookup]: data }).invoke(slug, args);
      assert.equal(result.reason, 'uber-api-shape-mismatch', slug + ' ' + JSON.stringify(data));
      assert.equal(result.data, undefined);
    }
  }
});
