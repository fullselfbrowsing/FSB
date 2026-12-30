'use strict';

// Fixture shapes follow the answers that services.chipotle.com gave to signed-out requests on
// 2026-12-28. The values are invented, except the public web key.

const assert = require('node:assert/strict');
const { test } = require('node:test');
const { createBoundReadPage } = require('../helpers/bound-read-harness.js');

const origin = 'https://www.chipotle.com';
const services = 'https://services.chipotle.com';
const statusUrl = services + '/onlineorderingstatus?country=US';
const restaurantUrl = services + '/restaurant/v3/restaurant/4321?embed=addresses%2CrealHours%2ConlineOrdering%2Cchipotlane%2Csustainability';
const menuUrl = services + '/menuinnovation/v1/restaurants/4321/onlinemenu?channelId=web&includeUnavailableItems=true';
const detailsUrl = services + '/menu-metadata/v1/menu-metadata?channel=web&region=US';
const mealsUrl = services + '/menuinnovation/v1/restaurants/4321/onlinemeals?includeUnavailableItems=true';
// The site's script names this gatewaySubscriptionKey and uses it for the US and Canada. The UK has another key.
const webKey = 'b4d9f36380184a3788857063bce25d6a';
const store = { restaurant_id: 4321 };

const status = { IsOnline: true, DeliveryOnline: true, isWebOrderingOnline: true, isWebDeliveryOnline: false, isRewardsOnline: true };
const restaurant = {
  restaurantNumber: 4321, restaurantName: 'Fixture Square', restaurantStatus: 'OPEN', operationalPatch: 'Internal Patch',
  addresses: [{ addressType: 'MAIN', addressLine1: '1 Fixture Way', addressLine2: ' ', locality: 'Exampleton',
    administrativeArea: 'CO', postalCode: '80000', countryCode: 'US', latitude: 39.5, longitude: -104.5 }],
  realHours: [
    { dayOfWeek: 'Monday', openDateTime: '2026-12-28T10:45:00', closeDateTime: '2026-12-28T23:00:00' },
    { dayOfWeek: 'Friday', openDateTime: null, closeDateTime: null }
  ],
  onlineOrdering: { onlineOrderingEnabled: true, restaurantTerminalSiteId: 99 },
  chipotlane: { chipotlanePickupEnabled: false }
};
const entree = { itemCategory: 'Entree', itemType: 'Burrito', itemId: 'CMG-9001', itemName: 'Fixture Burrito', posId: 7,
  unitPrice: 10.25, unitDeliveryPrice: 13.35, isItemAvailable: true, contents: [] };
const menu = { restaurantId: 4321, entrees: [entree, { ...entree, itemId: 'CMG-9002', itemName: 'Sold Out Bowl', itemType: 'Bowl', isItemAvailable: false }],
  sides: [], drinks: [], nonFoodItems: [] };
const details = { items: { 'CMG-9001': { thumbnailUrl: origin + '/content/dam/fixture/order.png',
  nutrition: [{ name: 'Calories', value: '180', unit: 'cal' }, { name: 'Portion', value: '4', unit: 'oz' }] } } };
const meals = [{ mealId: 'fixture-meal', mealName: 'Fixture Family Meal', mealType: 'BuildYourOwn',
  description: 'Rice, beans and salsa', mealPrice: 40, loyaltyCampaign: '' }];

const answers = { [statusUrl]: status, [restaurantUrl]: restaurant, [menuUrl]: menu, [detailsUrl]: details, [mealsUrl]: meals };

// changes replaces the answer of a URL with another fixture.
function page(changes = {}) {
  return createBoundReadPage({ app: 'chipotle', url: origin + '/order/build', cookies: 'session=fixture-session',
    localStorage: { 'cmg-vuex': { customer: { jwt: 'fixture-customer-token' } } },
    secrets: ['fixture-session', 'fixture-customer-token'],
    respond: ({ url }) => changes[url] || (answers[url] && { json: answers[url] }) });
}

async function refusal(slug, args, changes) {
  const { result, requests } = await page(changes).invoke(slug, args);
  assert.equal(result.success, false, JSON.stringify(result));
  return { ...result, urls: requests.map(request => request.url) };
}

const reads = [
  ['chipotle.get_ordering_status', {}, [statusUrl],
    { online_ordering: true, delivery: false, group_order: null, catering: null }],
  ['chipotle.get_restaurant', store, [restaurantUrl], {
    restaurant: {
      id: 4321, name: 'Fixture Square', status: 'OPEN', distance: null,
      addresses: [{ type: 'MAIN', line1: '1 Fixture Way', line2: '', city: 'Exampleton', state: 'CO', zip: '80000',
        country: 'US', latitude: 39.5, longitude: -104.5 }],
      phone: '', online_ordering: true, has_chipotlane: false
    },
    hours: [
      { day_of_week: 'Monday', open_time: '2026-12-28T10:45:00', close_time: '2026-12-28T23:00:00' },
      { day_of_week: 'Friday', open_time: '', close_time: '' }
    ]
  }],
  ['chipotle.get_menu', store, [menuUrl, detailsUrl], { restaurant_id: 4321, items: [
    { id: 'CMG-9001', name: 'Fixture Burrito', description: 'Burrito', price: 10.25, calories: '',
      image_url: origin + '/content/dam/fixture/order.png', is_available: true },
    { id: 'CMG-9002', name: 'Sold Out Bowl', description: 'Bowl', price: 10.25, calories: '', image_url: '', is_available: false }
  ] }],
  ['chipotle.get_preconfigured_meals', store, [mealsUrl], { meals: [
    { id: 'fixture-meal', name: 'Fixture Family Meal', type: 'BuildYourOwn', description: 'Rice, beans and salsa' }
  ] }]
];

test('each Chipotle read sends only the web key and returns the promised fields', async () => {
  for (const [slug, args, urls, data] of reads) {
    const { result, requests } = await page().checkGuards(slug, args);
    assert.deepEqual(result.data, data, slug);
    assert.deepEqual(requests.map(request => request.url), urls, slug);
    for (const request of requests) {
      assert.equal(request.source, 'page');
      assert.equal(request.method, 'GET');
      assert.equal(request.body, null);
      assert.equal(request.credentials, 'omit');
      assert.deepEqual(Object.keys(request.headers).sort(), ['Accept', 'Ocp-Apim-Subscription-Key']);
      assert.equal(request.headers['Ocp-Apim-Subscription-Key'], webKey);
    }
  }
});

test('a restaurant keeps its phone, distance, pickup lane and closed online ordering', async () => {
  // The observed answers had no phone or distance. Those two names come from the vendored plugin's types.
  const other = { ...restaurant, phoneNumber: '555-0100', distance: 2.5,
    onlineOrdering: { onlineOrderingEnabled: false }, chipotlane: { chipotlanePickupEnabled: true } };
  const { result } = await page({ [restaurantUrl]: { json: other } }).invoke('chipotle.get_restaurant', store);
  const { phone, distance, online_ordering, has_chipotlane } = result.data.restaurant;
  assert.deepEqual({ phone, distance, online_ordering, has_chipotlane },
    { phone: '555-0100', distance: 2.5, online_ordering: false, has_chipotlane: true });
});

test('ordering status needs both the general and the web switch, in either letter case', async () => {
  const cases = [
    [{ IsOnline: false }, { online_ordering: false, delivery: false }],
    [{ isWebOrderingOnline: false }, { online_ordering: false, delivery: false }],
    [{ isWebDeliveryOnline: true }, { online_ordering: true, delivery: true }],
    [{ isWebDeliveryOnline: true, DeliveryOnline: false }, { online_ordering: true, delivery: false }]
  ];
  for (const [change, expected] of cases) {
    const { result } = await page({ [statusUrl]: { json: { ...status, ...change } } }).invoke('chipotle.get_ordering_status', {});
    assert.deepEqual(result.data, { ...expected, group_order: null, catering: null });
  }
  const { IsOnline, ...rest } = status;
  const lower = await page({ [statusUrl]: { json: { ...rest, isOnline: IsOnline } } }).invoke('chipotle.get_ordering_status', {});
  assert.equal(lower.result.data.online_ordering, true);
});

test('ordering status refuses a country that this gateway does not serve', async () => {
  const canada = services + '/onlineorderingstatus?country=CA';
  const { result, requests } = await page({ [canada]: { json: status } }).invoke('chipotle.get_ordering_status', { country: 'ca' });
  assert.equal(result.success, true);
  assert.deepEqual(requests.map(request => request.url), [canada]);
  for (const country of ['GB', 'ZZ', 'US&country=CA']) {
    const refused = await refusal('chipotle.get_ordering_status', { country });
    assert.equal(refused.code, 'RECIPE_SCHEMA_INVALID');
    assert.equal(refused.reason, 'chipotle-unsupported-country');
    assert.deepEqual(refused.urls, []);
  }
});

test('restaurant reads refuse an invalid number before any request', async () => {
  for (const [slug] of reads.slice(1)) {
    for (const restaurant_id of [0, -5]) {
      const refused = await refusal(slug, { restaurant_id });
      assert.equal(refused.code, 'RECIPE_SCHEMA_INVALID', slug + ' ' + restaurant_id);
      assert.equal(refused.reason, 'chipotle-invalid-restaurant-id');
      assert.deepEqual(refused.urls, []);
    }
  }
});

test('an unknown restaurant is a typed refusal and leaves the read switched on', async () => {
  for (const [slug, args, [url]] of reads.slice(1)) {
    for (const code of [404, 410]) {
      const refused = await refusal(slug, args, { [url]: { status: code, text: 'Restaurant not found.' } });
      assert.equal(refused.code, 'RECIPE_DOM_FALLBACK_PENDING');
      assert.equal(refused.reason, 'chipotle-restaurant-not-found');
      assert.equal(refused.urls.length, 1);
    }
  }
});

test('a refused web key does not read as signed out, and other failures keep their status', async () => {
  for (const [slug, args, [url]] of reads) {
    for (const fixture of [{ status: 401 }, { type: 'opaqueredirect' }]) {
      const refused = await refusal(slug, args, { [url]: fixture });
      assert.equal(refused.reason, 'chipotle-services-refused', slug);
    }
    const limited = await refusal(slug, args, { [url]: { status: 429, headers: { 'retry-after': '30' } } });
    assert.equal(limited.code, 'RECIPE_RATE_LIMITED');
    assert.equal(limited.retryAfterMs, 30000);
    assert.equal((await refusal(slug, args, { [url]: { status: 403 } })).code, 'RECIPE_FORBIDDEN');
  }
});

test('an answer for another restaurant or with another shape is refused', async () => {
  const envelope = { message: 'No Restaurant was found.', category: 'NotFound', errorCode: 'RES-0001' };
  const { isWebOrderingOnline, ...partialStatus } = status;
  const cases = {
    'chipotle.get_ordering_status': [envelope, null, [], partialStatus, { ...status, IsOnline: 'true' }],
    'chipotle.get_restaurant': [envelope, null, [restaurant], { ...restaurant, restaurantNumber: 1 }],
    'chipotle.get_menu': [envelope, null, { ...menu, restaurantId: 1 }, { restaurantId: 4321 },
      ...['itemId', 'itemName', 'unitPrice', 'isItemAvailable'].map(key => ({ ...menu, entrees: [entree, { ...entree, [key]: undefined }] }))],
    'chipotle.get_preconfigured_meals': [envelope, null, { meals }, [{ ...meals[0], mealId: undefined }], [{ ...meals[0], mealName: undefined }]]
  };
  for (const [slug, args, [url]] of reads) {
    for (const json of cases[slug]) {
      const refused = await refusal(slug, args, { [url]: { text: JSON.stringify(json) } });
      assert.equal(refused.reason, 'chipotle-services-shape-mismatch', slug + ' ' + JSON.stringify(json));
      assert.deepEqual(refused.urls, [url]);
    }
  }
});

test('the menu keeps its prices when the image document fails, and passes a large body', async () => {
  for (const fixture of [{ status: 503 }, { text: '<html></html>' }, { json: {} }]) {
    const { result } = await page({ [detailsUrl]: fixture }).invoke('chipotle.get_menu', store);
    assert.equal(result.success, true);
    assert.deepEqual(result.data.items.map(item => [item.price, item.image_url]), [[10.25, ''], [10.25, '']]);
  }
  // A live menu has 65 entrees and about 740 KB.
  const large = { ...menu, entrees: Array.from({ length: 65 }, () => ({ ...entree, contents: ['x'.repeat(12000)] })) };
  const { result } = await page({ [menuUrl]: { json: large } }).invoke('chipotle.get_menu', store);
  assert.equal(result.data.items.length, 65);
});
