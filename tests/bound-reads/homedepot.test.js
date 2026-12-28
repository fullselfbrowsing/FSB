'use strict';

const assert = require('node:assert/strict');
const { test } = require('node:test');
const { createBoundReadPage } = require('../helpers/bound-read-harness.js');

const gateway = 'https://apionline.homedepot.com/federation-gateway/graphql?opname=';
const encode = value => Buffer.from(JSON.stringify(value)).toString('base64');

// Cookies as the site's customer and localizer modules write them. All values are invented.
const sessionToken = 'fixture-session-token.signature==';
const profile = { customerType: 'B2C', userId: 'fixture-user', svocCustomerAccountId: 'fixture-svoc', logonId: 'ada@fixture.example' };
const claims = { u: 'fixture-old-user', c: 'B2B', r: 'ADMIN', g: 'fixture-segment', t: 'fixture-old-svoc' };
const customer = encode(claims) + '.fixture-customer-signature';
const localizer = store => encodeURIComponent(JSON.stringify({ WORKFLOW: 'GEO_LOCATION', THD_FORCE_LOC: '0', THD_LOCSTORE: store, THD_STRFINDERZIP: '33135' }));
const signedIn = { THD_USER: '"' + encode(profile) + '"', THD_USER_SESSION: sessionToken };
const calleOcho = { THD_LOCALIZER: localizer('0277+Miami (Calle Ocho) - Miami, FL+') };
const secrets = [sessionToken, customer, encode(profile), encode(claims), ...Object.values(profile).slice(1), ...Object.values(claims).slice(3)];

const pricing = { value: 79.97, original: 99.97, unitOfMeasure: 'each' };
const product = {
  itemId: '312610058',
  identifiers: { productLabel: '20V Drill', brandName: 'Fixture Tools', modelNumber: 'FT-1', storeSkuNumber: '1000123456', parentId: '900', canonicalUrl: '/p/Drill/312610058' },
  details: { description: 'A drill.' }, media: { images: [{ url: 'https://images.thdstatic.com/drill_<SIZE>.jpg' }, { url: 'second' }] }, pricing,
  reviews: { ratingsReviews: { averageRating: '4.6', totalReviews: '128' } }, availabilityType: { type: 'Shared', discontinued: false },
  fulfillment: { fulfillmentOptions: [{ type: 'pickup' }, { type: 'delivery' }] }
};
const day = { open: '6:00', close: '22:00' };
const store = (storeId, distance) => ({ storeId, name: 'Miami (Calle Ocho)', phone: '(305)555-0100', distance,
  address: { street: '1 Fixture St', city: 'Miami', state: 'FL', postalCode: '33135' }, storeHours: { monday: day, sunday: { open: '7:00', close: '20:00' } } });
const answers = {
  searchModel: { searchModel: { searchReport: { totalProducts: 731, keyword: 'cordless drill' },
    products: [product, { itemId: '205440279', pricing: { value: 12.5, original: null } }, { itemId: '305440279', pricing: null }] } },
  productClientOnlyProduct: { product },
  storeSearch: { storeSearch: { stores: [store('0277', '0.00'), store('6856', '1.88'), store('0230', '25.40')] } },
  getCart: { cartInfo: { cartId: 'H1', itemCount: 2, messages: null, totals: { total: 159.94, totalWithNoDiscount: 199.94, totalDiscount: 40, deliveryCharge: null },
    localization: { primaryStoreId: 277, deliveryZip: '33135' },
    items: [{ id: 'line-1', quantity: '2', selectedFulfillment: 'BOPIS', product: { ...product, pricing: { value: 79.97 } } }] } },
  getAllSaveForLaterItems: { saveForLaterList: { itemCount: 1, items: [{ quantity: '3', product: { ...product, pricing: { original: 129, value: 99 },
    identifiers: { ...product.identifiers, itemId: '312610058', productType: 'MERCHANDISE' } } }] } }
};
const respond = ({ url }) => {
  const data = url.startsWith(gateway) && answers[url.slice(gateway.length)];
  return data && { json: { data } };
};
const open = (cookies, options) => createBoundReadPage({ app: 'homedepot', url: 'https://www.homedepot.com/cart?from=menu', secrets, respond,
  cookies: Array.isArray(cookies) ? cookies.join('; ') : Object.entries(cookies).map(([name, value]) => name + '=' + value).join('; '), ...options });
const answer = data => ({ respond: () => ({ json: { data } }) });

const baseHeaders = experience => ({ 'Accept': '*/*', 'Content-Type': 'application/json', 'x-experience-name': experience,
  'x-hd-dc': 'origin', 'x-debug': 'false', 'x-current-url': '/cart' });

function assertRequest(requests, operation, variables, query, headers) {
  assert.equal(requests.length, 1);
  const { body, ...request } = requests[0];
  assert.deepEqual(request, { source: 'page', url: gateway + operation, method: 'POST', headers, credentials: 'include', mode: 'cors', redirect: 'manual' });
  const sent = JSON.parse(body);
  assert.deepEqual({ ...sent, query: sent.query.replace(/\s+/g, ' ') }, { operationName: operation, variables, query });
}

const summary = { item_id: '312610058', name: '20V Drill', brand: 'Fixture Tools', model_number: 'FT-1', url: '/p/Drill/312610058',
  image_url: 'https://images.thdstatic.com/drill_<SIZE>.jpg', price: 79.97, original_price: 99.97, unit_of_measure: 'each',
  average_rating: '4.6', total_reviews: '128', availability_type: 'Shared' };

test('product reads use the store that the page has selected and send no identity', async () => {
  const page = open({ ...signedIn, ...calleOcho });
  const search = await page.checkGuards('homedepot.search_products', { keyword: ' cordless drill ' });
  assertRequest(search.requests, 'searchModel', { keyword: 'cordless drill', storeId: '277', isBrandPricingPolicyCompliant: true },
    'query searchModel($keyword: String, $navParam: String, $storeId: String, $isBrandPricingPolicyCompliant: Boolean) { searchModel(keyword: $keyword, navParam: $navParam, channel: DESKTOP, storefilter: ALL, '
    + 'storeId: $storeId, isBrandPricingPolicyCompliant: $isBrandPricingPolicyCompliant) { metadata { searchRedirect } searchReport { totalProducts keyword correctedKeyword } products(startIndex: 0, pageSize: 24) { itemId '
    + 'identifiers { productLabel brandName modelNumber canonicalUrl } media { images { url } } '
    + 'pricing(storeId: $storeId, isBrandPricingPolicyCompliant: $isBrandPricingPolicyCompliant) { value original unitOfMeasure } '
    + 'reviews { ratingsReviews { averageRating totalReviews } } availabilityType { type } } } }', baseHeaders('general-merchandise'));
  const sparse = (id, price) => ({ item_id: id, name: '', brand: '', model_number: '', url: '', image_url: '', price, original_price: price,
    unit_of_measure: '', average_rating: '', total_reviews: '', availability_type: '' });
  assert.deepEqual(search.result.data, { total_products: 731, keyword: 'cordless drill', products: [summary, sparse('205440279', 12.5), sparse('305440279', null)] });

  const detail = await page.checkGuards('homedepot.get_product', { item_id: '312610058' });
  assertRequest(detail.requests, 'productClientOnlyProduct', { itemId: '312610058', storeId: '277', isBrandPricingPolicyCompliant: true },
    'query productClientOnlyProduct($itemId: String!, $storeId: String, $isBrandPricingPolicyCompliant: Boolean) { product(itemId: $itemId) { itemId '
    + 'identifiers { productLabel storeSkuNumber brandName modelNumber parentId canonicalUrl } details { description } media { images { url } } '
    + 'pricing(storeId: $storeId, isBrandPricingPolicyCompliant: $isBrandPricingPolicyCompliant) { value original unitOfMeasure } '
    + 'reviews { ratingsReviews { averageRating totalReviews } } availabilityType { type discontinued } '
    + 'fulfillment(storeId: $storeId) { fulfillmentOptions { type } } } }', baseHeaders('general-merchandise'));
  assert.deepEqual(detail.result.data, { product: { ...summary, description: 'A drill.', store_sku: '1000123456', parent_id: '900',
    discontinued: false, fulfillment_options: ['pickup', 'delivery'] } });

  const variables = async (from, args) => JSON.parse((await from.invoke('homedepot.get_product', { item_id: '312610058', ...args })).requests[0].body).variables;
  assert.equal((await variables(page, { store_id: ' 0121 ' })).storeId, '121', 'The argument wins over the selected store');
  assert.equal((await variables(page, { store_id: ' ' })).storeId, '277');
  assert.equal((await variables(open({ THD_LOCALIZER: localizer('6672+Fixture - Phoenix, AZ+') }))).storeId, '6672');
  for (const cookies of [{}, { THD_LOCALIZER: 'not-json' }, { THD_LOCALIZER: localizer('') }, { THD_LOCALIZER: localizer('Cumberland') }]) {
    const { result, requests } = await open(cookies).invoke('homedepot.search_products', { keyword: 'drill' });
    assert.equal(result.reason, 'homedepot-store-not-selected');
    assert.deepEqual(requests, []);
  }
});

test('product reads ask for the signed-in price only in a signed-in page', async () => {
  const { THD_USER, THD_USER_SESSION } = signedIn;
  for (const [cookies, expected] of [
    [{}, false], [{ THD_USER }, false], [{ THD_USER_SESSION }, false], [signedIn, true], [{ THD_CUSTOMER: customer }, true],
    [{ THD_STOREFRONT: 'header.partner.signature' }, true], [['THD_CUSTOMER=one', 'THD_CUSTOMER=other'], true]
  ]) {
    const page = open(Array.isArray(cookies) ? [...cookies, 'THD_LOCALIZER=' + calleOcho.THD_LOCALIZER] : { ...cookies, ...calleOcho });
    for (const [slug, args] of [['homedepot.search_products', { keyword: 'drill' }], ['homedepot.get_product', { item_id: '312610058', store_id: '121' }]]) {
      const { requests } = await page.invoke(slug, args);
      assert.equal(JSON.parse(requests[0].body).variables.isBrandPricingPolicyCompliant, expected, slug + ' ' + JSON.stringify(cookies));
    }
  }
});

test('a keyword that names a category returns the products of that category', async () => {
  const page = open(calleOcho);
  const redirectTo = searchRedirect => ({ metadata: { searchRedirect }, searchReport: null, products: [] });
  const search = (...models) => page.invoke('homedepot.search_products', { keyword: 'hammer' },
    { respond: (request, index) => ({ json: { data: { searchModel: models[index] } } }) });
  const hammers = redirectTo('/b/Tools-Hand-Tools-Hammers/N-5yc1vZc98g?NCNI-5');
  const category = { metadata: { searchRedirect: null }, searchReport: { totalProducts: 955, keyword: null }, products: [product] };

  const { result, requests } = await search(hammers, category);
  assert.deepEqual(requests.map(request => JSON.parse(request.body).variables), [{ keyword: 'hammer', storeId: '277', isBrandPricingPolicyCompliant: false },
    { navParam: 'N-5yc1vZc98g', storeId: '277', isBrandPricingPolicyCompliant: false }]);
  assert.deepEqual(result.data, { products: [summary], total_products: 955, keyword: 'hammer' });
  assert.equal((await search({ ...category, metadata: hammers.metadata })).requests.length, 1, 'Products win over a link');

  const incomplete = await search(hammers, hammers);
  assert.deepEqual([incomplete.result.reason, incomplete.requests.length], ['homedepot-graphql-shape-mismatch', 2]);
  for (const link of ['/c/tool-rental', '/b/Tools/N-5yc1vZc1xy/Ntk-elasticplus/Ntt-hammer?NCNI-5', 'https://elsewhere.example/b/Tools/N-5yc1vZc1xy']) {
    const refused = await search(redirectTo(link));
    assert.deepEqual([refused.result.reason, refused.requests.length], ['homedepot-search-redirected', 1]);
  }
});

test('a search names the keyword that its products are for', async () => {
  const searchReport = { totalProducts: 173, keyword: 'qzxv9 blorptastic', correctedKeyword: 'qzxv9 plastic' };
  const { result } = await open(calleOcho).invoke('homedepot.search_products', { keyword: 'qzxv9 blorptastic' },
    answer({ searchModel: { metadata: { searchRedirect: null }, searchReport, products: [product] } }));
  assert.deepEqual(result.data, { products: [summary], total_products: 173, keyword: 'qzxv9 plastic' });
});

test('store search asks the store finder and applies the radius to its answer', async () => {
  const page = open(calleOcho);
  const near = await page.checkGuards('homedepot.search_stores', { zip_code: '33135' });
  assertRequest(near.requests, 'storeSearch', { lat: '', lng: '', pagesize: '20', storeSearchInput: '33135' },
    'query storeSearch($lat: String, $lng: String, $pagesize: String, $storeSearchInput: String) { '
    + 'storeSearch(lat: $lat, lng: $lng, pagesize: $pagesize, storeSearchInput: $storeSearchInput) { stores { storeId name phone distance '
    + 'address { street city state postalCode } storeHours { '
    + ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'].map(name => name + ' { open close } ').join('') + '} } } }',
    baseHeaders('store-finder'));
  const mapped = { store_name: 'Miami (Calle Ocho)', phone: '(305)555-0100', street: '1 Fixture St', city: 'Miami', state: 'FL', postal_code: '33135',
    hours: { monday: '6:00-22:00', sunday: '7:00-20:00' } };
  assert.deepEqual(near.result.data, { stores: [{ store_id: '277', ...mapped }, { store_id: '6856', ...mapped }], truncated: false });

  const ids = async (radius, overrides) => {
    const { data } = (await page.invoke('homedepot.search_stores', { zip_code: '33135', radius }, overrides)).result;
    return [data.stores.length, data.truncated];
  };
  assert.deepEqual(await ids(1), [1, false]);
  assert.deepEqual(await ids(30), [3, false]);
  const fullPage = answer({ storeSearch: { stores: Array.from({ length: 20 }, (_, index) => store(String(100 + index), String(index))) } });
  assert.deepEqual(await ids(25, fullPage), [20, true]);
  assert.deepEqual(await ids(10, fullPage), [11, false]);
  assert.deepEqual(await ids(25, answer({ storeSearch: { stores: [] } })), [0, false]);
  const rural = answer({ storeSearch: { stores: [store('3101', '118.40'), store('3102', '142.00'), store('3103', '210.75')] } });
  assert.deepEqual([await ids(100, rural), await ids(150, rural), await ids(250, rural)], [[0, false], [2, false], [3, false]]);

  const noRecords = { message: 'Store Search records not found' };
  const failing = (storeSearch, ...errors) => ({ respond: () => ({ json: { data: { storeSearch }, errors } }) });
  assert.deepEqual(await ids(25, failing(null, noRecords)), [0, false]);
  for (const overrides of [failing(null, noRecords, { message: 'Service unavailable' }), failing(null, { message: '404: Not Found' }),
    failing({ stores: [store('0277', '0.00')] }, { message: 'Phone not found' }), failing({ stores: [store('0277', '0.00')] }, noRecords)]) {
    const { result } = await page.invoke('homedepot.search_stores', { zip_code: '33135' }, overrides);
    assert.equal(result.reason, 'homedepot-graphql-errors', 'A failed lookup is not an area without stores');
  }
});

const accountReads = {
  'homedepot.get_cart': ['getCart', 'query getCart($requestContext: RequestContext) { cartInfo(requestContext: $requestContext) { cartId itemCount messages { shortDesc } '
    + 'items { id quantity selectedFulfillment product { itemId identifiers { productLabel brandName canonicalUrl } pricing { value } media { images { url } } } } '
    + 'totals { total totalWithNoDiscount totalDiscount deliveryCharge } localization { primaryStoreId deliveryZip } } }'],
  'homedepot.get_saved_items': ['getAllSaveForLaterItems', 'query getAllSaveForLaterItems($requestContext: RequestContext) { saveForLaterList(requestContext: $requestContext) { itemCount '
    + 'items { quantity product { media { images { url } } identifiers { itemId canonicalUrl brandName productLabel modelNumber storeSkuNumber productType } pricing { original value } } } } }']
};

test('cart reads carry the identity that the page itself sends', async () => {
  const page = open({ ...signedIn, THD_CUSTOMER: customer });
  const variables = { requestContext: { isBrandPricingPolicyCompliant: true } };
  const token = { 'x-thd-customer-token': sessionToken };
  const business = { ...signedIn, THD_USER: encode({ ...profile, customerType: 'B2B' }), THD_CUSTOMER: customer };
  for (const [slug, [operation, query]] of Object.entries(accountReads)) {
    const { requests, result } = await page.checkGuards(slug);
    assertRequest(requests, operation, variables, query, { ...baseHeaders('my-cart'), ...token });
    assert.deepEqual(result.data, slug === 'homedepot.get_cart' ? {
      cart_id: 'H1', item_count: 2, delivery_zip: '33135', store_id: '277',
      items: [{ id: 'line-1', item_id: '312610058', quantity: 2, name: '20V Drill', brand: 'Fixture Tools', price: 79.97,
        image_url: summary.image_url, url: summary.url, fulfillment_type: 'BOPIS' }],
      totals: { total: 159.94, subtotal: 199.94, discount: 40, delivery_charge: null }, messages: []
    } : { item_count: 1, items: [{ item_id: '312610058', name: '20V Drill', brand: 'Fixture Tools', model_number: 'FT-1', price: 99, original_price: 129,
      quantity: 3, image_url: summary.image_url, url: summary.url, product_type: 'MERCHANDISE', store_sku: '1000123456' }] });

    const identities = [
      [business, { ...token, 'x-svoc-id': 'fixture-svoc', 'x-user-id': 'fixture-user', 'x-customer-type': 'B2B', 'x-customer-role': 'ADMIN', 'x-segment-id': 'fixture-segment' }],
      [{ THD_CUSTOMER: customer }, { 'x-thd-customer-token': customer, 'x-svoc-id': 'fixture-old-svoc', 'x-user-id': 'fixture-old-user',
        'x-customer-type': 'B2B', 'x-customer-role': 'ADMIN', 'x-segment-id': 'fixture-segment' }],
      [{ ...signedIn, THD_USER: 'unreadable' }, token],
      [{ ...business, THD_USER: encode({ ...profile, customerType: 'B2X' }) }, {}],
      [{ THD_CUSTOMER: encode({ ...claims, c: 'B2X' }) + '.fixture-customer-signature' }, {}]
    ];
    for (const [cookies, identity] of identities) {
      const sent = await open(cookies).invoke(slug);
      assert.equal(sent.result.success, true);
      assert.deepEqual(sent.requests[0].headers, { ...baseHeaders('my-cart'), ...identity });
    }
  }
});

test('cart reads refuse a missing or unclear account before any request', async () => {
  const refusals = [
    [{}, 'homedepot-signed-out'], [{ THD_USER_SESSION: sessionToken }, 'homedepot-signed-out'], [{ THD_USER: signedIn.THD_USER }, 'homedepot-signed-out'],
    ...['THD_USER', 'THD_USER_SESSION', 'THD_CUSTOMER', 'THD_STOREFRONT', 'THD_SAS'].map(name => [
      [...Object.entries({ ...signedIn, THD_CUSTOMER: customer, [name]: 'one' }).map(pair => pair.join('=')), name + '=other'], 'homedepot-session-ambiguous']),
    [{ ...signedIn, THD_STOREFRONT: 'header.partner.signature' }, 'homedepot-storefront-session-unsupported'],
    [{ THD_USER: encode({ userId: 'fixture-user' }), THD_USER_SESSION: sessionToken, THD_SAS: 'fixture' }, 'homedepot-account-type-unsupported'],
    [{ ...signedIn, THD_USER: encode({ ...profile, customerType: 'B2Z' }) }, 'homedepot-account-type-unsupported']
  ];
  for (const slug of Object.keys(accountReads)) {
    for (const [cookies, reason] of refusals) {
      const { result, requests } = await open(cookies).invoke(slug);
      assert.equal(result.reason, reason);
      assert.equal(result.code, reason === 'homedepot-signed-out' ? 'RECIPE_LOGGED_OUT' : 'RECIPE_DOM_FALLBACK_PENDING');
      assert.deepEqual(requests, []);
    }
  }
  const exchange = open(signedIn, { localStorage: { exchangeCartId: 'fixture-exchange-cart' } });
  const { result, requests } = await exchange.invoke('homedepot.get_cart');
  assert.equal(result.reason, 'homedepot-exchange-cart-unsupported');
  assert.deepEqual(requests, []);
  assert.equal((await exchange.invoke('homedepot.get_saved_items')).result.success, true, 'The saved list has no cart ID');
});

test('a cart keeps its items and passes on the messages that Home Depot sends as errors', async () => {
  const page = open(signedIn);
  const cartError = (...cartErrors) => ({ message: 'CART_ERR', extensions: { cart_info_errors: cartErrors } });
  const message = cartError({ errorCode: 'CART_ERR_151', description: 'The store you chose does not have this item.', correlationType: 'cartLineItem', correlationId: 'line-1', inventory: 1 });
  const invoke = async (slug, data, ...errors) => (await page.invoke(slug, {}, { respond: () => ({ json: { data, errors } }) })).result;
  const { cartInfo } = answers.getCart;
  const plain = await page.invoke('homedepot.get_cart');
  assert.deepEqual((await invoke('homedepot.get_cart', { cartInfo }, message, cartError({ errorCode: 'CART_ERR_115', description: null }))).data,
    { ...plain.result.data, messages: ['The store you chose does not have this item.', 'CART_ERR_115'] });

  const deliveryCharge = async (charge, errorCode) => (await invoke('homedepot.get_cart',
    { cartInfo: { ...cartInfo, totals: { ...cartInfo.totals, deliveryCharge: charge } } }, message, cartError({ errorCode }))).data.totals.delivery_charge;
  for (const errorCode of ['CART_ERR_175', 'CART_ERR_311', 'CART_ERR_312', 'CART_ERR_312_1', 'CART_ERR_314']) {
    assert.equal(await deliveryCharge(0, errorCode), null, 'The site shows no delivery cost next to this error');
    assert.equal(await deliveryCharge(8.99, errorCode), 8.99);
  }
  assert.equal(await deliveryCharge(0, 'CART_ERR_115'), 0, 'Free delivery stays free next to another message');

  for (const [slug, data, ...errors] of [
    ['homedepot.get_cart', { cartInfo }, message, { message: 'Service unavailable' }],
    ['homedepot.get_cart', { cartInfo }, cartError()],
    ['homedepot.get_cart', { cartInfo: null }, message],
    ['homedepot.get_cart', { cartInfo: { ...cartInfo, itemCount: 0, items: [] } }, message],
    ['homedepot.get_saved_items', answers.getAllSaveForLaterItems, message]
  ]) {
    assert.equal((await invoke(slug, data, ...errors)).reason, 'homedepot-graphql-errors');
  }
});

test('an empty cart or list is reported only when Home Depot says so', async () => {
  const page = open(signedIn);
  const invoke = async (slug, data) => (await page.invoke(slug, {}, answer(data))).result;
  const emptyCart = { cartId: 'empty', itemCount: null, messages: [{ shortDesc: 'Empty Shopping Cart' }], items: null, totals: null, localization: null };
  for (const cartInfo of [emptyCart, { ...emptyCart, items: [] }, { cartId: 'H1', itemCount: 0, items: null }, { cartId: 'H1', itemCount: 0, items: [] }]) {
    assert.deepEqual((await invoke('homedepot.get_cart', { cartInfo })).data, { cart_id: null, item_count: 0, items: [],
      totals: { total: null, subtotal: null, discount: null, delivery_charge: null }, delivery_zip: '', store_id: '', messages: [] });
  }
  for (const saveForLaterList of [{ itemCount: 0, items: null }, { itemCount: null, items: null }, { itemCount: 0, items: [] }]) {
    assert.deepEqual((await invoke('homedepot.get_saved_items', { saveForLaterList })).data, { item_count: 0, items: [] });
  }
  const cart = answers.getCart.cartInfo;
  for (const cartInfo of [{}, { items: [] }, { ...emptyCart, messages: null }, { ...emptyCart, messages: [{ shortDesc: 'Item removed' }] },
    { ...emptyCart, items: [], messages: [{ shortDesc: 'Service degraded' }] }, { ...emptyCart, itemCount: 2 }, { ...cart, items: null }, { ...cart, items: [] }, { ...cart, items: {} }, null, []]) {
    assert.equal((await invoke('homedepot.get_cart', { cartInfo })).reason, 'homedepot-graphql-shape-mismatch');
  }
  for (const saveForLaterList of [{}, { items: [] }, { itemCount: 2, items: null }, { itemCount: 2, items: [] }, null]) {
    assert.equal((await invoke('homedepot.get_saved_items', { saveForLaterList })).reason, 'homedepot-graphql-shape-mismatch');
  }
});

const everyRead = {
  'homedepot.search_products': ['searchModel', { keyword: 'drill' }], 'homedepot.get_product': ['productClientOnlyProduct', { item_id: '312610058' }],
  'homedepot.search_stores': ['storeSearch', { zip_code: '33135' }], 'homedepot.get_cart': ['getCart', {}],
  'homedepot.get_saved_items': ['getAllSaveForLaterItems', {}]
};

test('a refused, failed or mismatched answer never becomes a result', async () => {
  const page = open({ ...signedIn, ...calleOcho });
  const refusedBody = { data: { 'Generic Errors API': null } };
  for (const [slug, [operation, args]] of Object.entries(everyRead)) {
    const data = answers[operation];
    const cases = [
      [{ status: 206, json: refusedBody }, 'homedepot-request-refused'], [{ status: 206, json: { data } }, 'homedepot-request-refused'],
      [{ status: 403 }, 'homedepot-request-refused'], [{ json: refusedBody }, 'homedepot-graphql-shape-mismatch'], [{ json: null }, 'homedepot-graphql-shape-mismatch'],
      [{ json: { data, errors: [{ message: 'Service unavailable' }] } }, 'homedepot-graphql-errors'],
      [{ json: { data, error: [{ message: 'Generic errors' }] } }, 'homedepot-graphql-errors']
    ];
    for (const [fixture, reason] of cases) {
      const { result } = await page.invoke(slug, args, { respond: () => fixture });
      assert.equal(result.reason, reason, slug + ' ' + JSON.stringify(fixture));
      assert.equal(result.code, 'RECIPE_DOM_FALLBACK_PENDING');
    }
    const unauthorized = (await page.invoke(slug, args, { respond: () => ({ status: 401 }) })).result;
    assert.equal(unauthorized.code, accountReads[slug] ? 'RECIPE_LOGGED_OUT' : 'RECIPE_DOM_FALLBACK_PENDING', 'A public read has no session to lose');
  }

  const reasonOf = async (slug, fixture) => (await page.invoke(slug, everyRead[slug][1], { respond: () => ({ json: fixture }) })).result.reason;
  assert.equal(await reasonOf('homedepot.get_product', { data: { product: null }, errors: [{ message: 'ItemId: 312610058 not found' }] }), 'homedepot-record-not-found');
  assert.equal(await reasonOf('homedepot.get_product', { data: { product: { ...product, reviews: null } }, errors: [{ message: 'ItemId: 312610058 not found' }] }), 'homedepot-graphql-errors');
  assert.equal(await reasonOf('homedepot.get_product', { data: { product: null }, errors: [{ message: 'ItemId: 312610058 not found' }, { message: 'Service unavailable' }] }), 'homedepot-graphql-errors');
  assert.equal(await reasonOf('homedepot.get_product', { data: { product: { ...product, itemId: '205440279' } } }), 'homedepot-product-mismatch');
  assert.equal(await reasonOf('homedepot.get_product', { data: { product: { itemId: '312610058' } } }), 'homedepot-product-mismatch');
  for (const searchModel of [{}, { searchReport: { totalProducts: 9 }, products: null }, { searchReport: { totalProducts: 9 }, products: [] },
    { searchReport: null, products: [] }, { searchReport: null, products: [product] }, { searchReport: { totalProducts: 0 }, products: {} }]) {
    assert.equal(await reasonOf('homedepot.search_products', { data: { searchModel } }), 'homedepot-graphql-shape-mismatch');
  }
  for (const stores of [null, [{ storeId: '121' }], [null]]) {
    assert.equal(await reasonOf('homedepot.search_stores', { data: { storeSearch: { stores } } }), 'homedepot-graphql-shape-mismatch');
  }
  const none = await page.invoke('homedepot.search_products', { keyword: 'zzz' }, answer({ searchModel: { searchReport: { totalProducts: 0, keyword: null }, products: null } }));
  assert.deepEqual(none.result.data, { products: [], total_products: 0, keyword: 'zzz' });
});

test('invalid arguments are refused before any request', async () => {
  const page = open(calleOcho);
  for (const [slug, args, reason] of [
    ['homedepot.search_products', { keyword: '  ' }, 'homedepot-invalid-keyword'],
    ['homedepot.search_products', { keyword: 'drill', store_id: '121x' }, 'homedepot-invalid-store-id'],
    ['homedepot.search_products', { keyword: 'drill', store_id: '0' }, 'homedepot-invalid-store-id'],
    ['homedepot.get_product', { item_id: '312610058', store_id: '12345' }, 'homedepot-invalid-store-id'],
    ['homedepot.get_product', { item_id: '312610058', store_id: '0000' }, 'homedepot-invalid-store-id'],
    ['homedepot.get_product', { item_id: '/p/312610058' }, 'homedepot-invalid-item-id'],
    ['homedepot.search_stores', { zip_code: '277' }, 'homedepot-invalid-zip-code'],
    ['homedepot.search_stores', { zip_code: 'Miami' }, 'homedepot-invalid-zip-code']
  ]) {
    const { result, requests } = await page.invoke(slug, args);
    assert.deepEqual([result.code, result.reason], ['RECIPE_SCHEMA_INVALID', reason]);
    assert.deepEqual(requests, []);
  }
});
