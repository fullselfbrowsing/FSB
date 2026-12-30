'use strict';

const assert = require('node:assert/strict');
const { test } = require('node:test');
const { createBoundReadPage } = require('../helpers/bound-read-harness.js');

// The shapes are those of public answers and pages of 2026-12-28. The values are invented.
const service = 'https://redsky.target.com';
const searchPath = 'redsky_aggregations/v1/web/plp_search_v2';
const productPath = 'redsky_aggregations/v1/web/pdp_client_v1';
const key = 'fixture-catalog-key';
const visitor = 'FIXTUREVISITOR01';
// The header store is 1234. The same-day delivery store differs on purpose.
const cookies = 'sddStore=DSI_9999|DSN_Other|DSZ_00002|server; fiatsCookie=DSI_1234|DSN_Fixture%20West|DSZ_00001|server; visitorId=' + visitor;

function configScript(catalog) {
  const literal = value => 'deepFreeze(JSON.parse(' + JSON.stringify(JSON.stringify(value)) + '))';
  const services = { other: { apiKey: 'another-key', note: 'a "quoted" note' }, redskyAggregations: catalog };
  return "Object.defineProperties(window, {\n  '__CONFIG__': { configurable: false, value: " + literal({ services })
    + ", writable: false },\n  '__TGT_DATA__': { configurable: false, value: " + literal({ formFactor: 'desktop' }) + ', writable: false }\n});';
}
const routes = endpointPaths => ({ baseUrl: service, apiKey: key, apis: { product: { endpointPaths } } });
const catalogPage = configScript(routes({ plpSearchV2: searchPath, pdpClientV1: productPath }));
const cartPage = configScript(routes({ plpSearchV2: searchPath }));

const image = name => 'https://target.scene7.com/is/image/Target/' + name;
const item = (title, name, more) => ({
  enrichment: { buy_url: 'https://www.target.com/p/fixture/-/A-1', image_info: { primary_image: { url: image(name) } } },
  primary_brand: { name: 'Fixture &#38; Co' }, product_description: { title, ...more }
});
const ratings = (average, count, review_count) => ({ ratings_and_reviews: { statistics: { rating: { average, count }, ...(review_count !== undefined && { review_count }) } } });

const towels = { tcin: '10000001', item: item('Fixture Towels&#8482; - 6 Rolls', 'towels'), price: { formatted_current_price: '$16.99' },
  parent: { tcin: '10000000', item: item('Fixture Towels', 'all'), price: { formatted_current_price: 'See price in cart' }, ...ratings(4.7, 309) } };
const napkins = { tcin: '10000002', item: item('Fixture Napkins', 'napkins'), price: { formatted_current_price: '$3.19' }, ...ratings(4.5, 18) };
const searchAnswer = (metadata, more) => ({ data: { search: { products: [towels, napkins],
  search_response: { metadata: { keyword: 'paper & towels', offset: 24, count: 2, total_results: 247, ...metadata } }, ...more } } });

const small = { tcin: '20000001', item: item('Fixture Lamp, small', 'small', {
  downstream_description: 'A small lamp.<br /><br />In the box<br /><b>Bulb</b>, 8&#34; cable',
  bullet_descriptions: ['<B>Height:</B> 12 Inches', '<B>Finish:</B> Black &#38; Gold']
}), price: { formatted_current_price: '$20.00' } };
const large = { tcin: '20000002', item: item('Fixture Lamp, large', 'large'), price: { formatted_current_price: '$45.00' } };
const lamp = { tcin: '20000000', item: item('Fixture Lamp', 'lamp', { downstream_description: 'Two sizes' }),
  price: { formatted_current_price: '$20.00 - $45.00' }, ...ratings(3.9, 506, 155), children: [large, small] };
const productAnswer = (product, more) => ({ data: { product: { ...lamp, ...product } }, ...more });
const without = (value, name) => ({ ...value, [name]: undefined });
// As the service does it: a lost value is null and the error names it. An error about the product list leaves the other
// products in it. An empty path stands for an error without one.
function partial(answer, ...paths) {
  const json = structuredClone(answer);
  json.errors = paths.map(path => {
    if (!path.length) return { message: 'No product found with tcin 10000009', extensions: { classification: 'DataFetchingException' } };
    if (path.at(-1) !== 'products') path.slice(0, -1).reduce((part, name) => part[name], json.data)[path.at(-1)] = null;
    return { message: 'Exception while fetching data (/' + path.join('/') + ')', path, extensions: { classification: 'DataFetchingException' } };
  });
  return { status: 206, json };
}
const { errors } = partial({ data: { product: {} } }, ['product', 'financing_options']).json;

const pageFor = (respond, options) => createBoundReadPage({ app: 'target', url: 'https://www.target.com/', cookies,
  scripts: ['window.__FLAGS__ = JSON.parse("{}");', catalogPage], secrets: [key, visitor], respond, ...options });
const search = { keyword: ' paper & towels ', count: 2, offset: 24 };
const product = { tcin: '20000001' };

async function refuses(reason, slug, args, respond, options) {
  const { result, requests } = await pageFor(respond || (() => assert.fail('no request expected')), options).invoke(slug, args);
  assert.equal(result.success, false, reason);
  assert.equal(result.reason, reason);
  assert.equal(result.data, undefined);
  return { result, requests };
}

test('a search asks for the store in the page header and returns the products of that page', async () => {
  const page = pageFor(() => ({ json: searchAnswer() }));
  const { result, requests } = await page.checkGuards('target.search_products', search);
  assert.equal(requests.length, 1);
  const { url, method, credentials, body, source } = requests[0];
  assert.deepEqual({ method, credentials, body, source }, { method: 'GET', credentials: 'include', body: null, source: 'page' });
  assert.equal(url.split('?')[0], service + '/' + searchPath);
  assert.deepEqual(Object.fromEntries(new URL(url).searchParams), {
    key, channel: 'WEB', visitor_id: visitor, pricing_store_id: '1234', store_ids: '1234', keyword: 'paper & towels', count: '2', offset: '24',
    default_purchasability_filter: 'true', include_dmc_dmr: 'true', page: '/s/paper & towels', platform: 'desktop', redirect: 'false', spellcheck: 'true'
  });
  assert.deepEqual(result.data, { total_results: 247, products: [
    { tcin: '10000001', title: 'Fixture Towels\u2122 - 6 Rolls', price: '$16.99', brand: 'Fixture & Co', rating: 4.7, review_count: 309,
      image_url: image('towels'), url: 'https://www.target.com/p/-/A-10000001' },
    { tcin: '10000002', title: 'Fixture Napkins', price: '$3.19', brand: 'Fixture & Co', rating: 4.5, review_count: 18,
      image_url: image('napkins'), url: 'https://www.target.com/p/-/A-10000002' }
  ] });
});

test('a search has defaults, works on the cart page and can be empty', async () => {
  const page = pageFor(() => ({ json: searchAnswer({ keyword: 'zz', offset: 0, total_results: 0 }, { products: [] }) }),
    { scripts: [cartPage], cookies: cookies.replace(/; visitorId=.*/, '') });
  const { result, requests } = await page.invoke('target.search_products', { keyword: 'zz' });
  assert.deepEqual(result.data, { products: [], total_results: 0 });
  const sent = new URL(requests[0].url).searchParams;
  assert.deepEqual([sent.get('count'), sent.get('offset'), sent.get('visitor_id')], ['10', '0', '0']);
});

test('a search reaches the last offset that the service accepts', async () => {
  const { result, requests } = await pageFor(() => ({ json: searchAnswer({ offset: 1199 }) }))
    .invoke('target.search_products', { ...search, offset: 1199 });
  assert.equal(result.success, true);
  assert.equal(new URL(requests[0].url).searchParams.get('offset'), '1199');
});

// Archived answers of 2023 and 2024 return the sign in the keyword as " tm".
test('a title with a trademark sign can be the next keyword', async () => {
  const keyword = 'Fixture Towels\u2122 - 6 Rolls';
  const { result, requests } = await pageFor(() => ({ json: searchAnswer({ keyword: 'Fixture Towels tm - 6 Rolls', offset: 0 }) }))
    .invoke('target.search_products', { keyword });
  assert.equal(result.data?.products.length, 2);
  assert.equal(new URL(requests[0].url).searchParams.get('keyword'), keyword);
});

test('a refusal by the bot protection is named', async () => {
  for (const [slug, args] of [['target.search_products', search], ['target.get_product', product]]) {
    const { result } = await refuses('target-request-blocked', slug, args, () => ({ status: 435, text: '<title>Access to this page has been denied</title>' }));
    assert.equal(result.code, 'RECIPE_FORBIDDEN');
  }
});

test('a product read returns the size that was asked for, with the ratings of its product', async () => {
  const page = pageFor(() => ({ json: productAnswer() }));
  const { result, requests } = await page.checkGuards('target.get_product', product);
  const [address, query] = requests[0].url.split('?');
  assert.equal(address, service + '/' + productPath);
  // Chrome sorts the keys of what a page function receives, so the order of the parameters is not the handler's.
  assert.deepEqual(query.split('&').sort(), ['channel=WEB', 'has_pricing_store_id=true', 'key=' + key, 'page=%2Fp%2FA-20000001',
    'pricing_store_id=1234', 'store_id=1234', 'tcin=20000001', 'visitor_id=' + visitor]);
  assert.equal(requests[0].credentials, 'include');
  assert.deepEqual(result.data, { product: {
    tcin: '20000001', title: 'Fixture Lamp, small', description: 'A small lamp. In the box Bulb, 8" cable', price: '$20.00', brand: 'Fixture & Co',
    rating: 3.9, review_count: 155, image_url: image('small'), bullet_descriptions: ['Height: 12 Inches', 'Finish: Black & Gold'],
    url: 'https://www.target.com/p/-/A-20000001'
  } });
  const whole = await page.invoke('target.get_product', { tcin: '20000000' });
  assert.deepEqual([whole.result.data.product.title, whole.result.data.product.price], ['Fixture Lamp', '$20.00 - $45.00']);
});

test('a product without sizes, ratings or a price is still a product', async () => {
  const answer = { data: { product: { tcin: '10000002', item: napkins.item } } };
  const { result } = await pageFor(() => ({ json: answer })).invoke('target.get_product', { tcin: '10000002' });
  const { title, price, rating, review_count, description, bullet_descriptions } = result.data.product;
  assert.deepEqual({ title, price, rating, review_count, description, bullet_descriptions },
    { title: 'Fixture Napkins', price: '', rating: 0, review_count: 0, description: '', bullet_descriptions: [] });
  // Two guests gave stars and nobody wrote a review.
  answer.data.product = { ...answer.data.product, ...ratings(5, 2, 0) };
  const rated = await pageFor(() => ({ json: answer })).invoke('target.get_product', { tcin: '10000002' });
  assert.deepEqual([rated.result.data.product.rating, rated.result.data.product.review_count], [5, 0]);
});

test('a page without the route, the key or the store sends nothing', async () => {
  for (const scripts of [[], ['window.__CONFIG__ = {};'], [cartPage], [configScript({ ...routes({ pdpClientV1: productPath }), apiKey: '' })],
    [configScript({ ...routes({ pdpClientV1: productPath }), baseUrl: 'https://other.target.com' })],
    [configScript(routes({ pdpClientV1: productPath.replace('v1', 'v2') }))]]) {
    assert.deepEqual((await refuses('target-catalog-not-on-page', 'target.get_product', product, null, { scripts })).requests, []);
  }
  for (const value of ['', 'visitorId=' + visitor, 'sddStore=DSI_9999|DSN_Other|DSZ_00002', 'fiatsCookie=DSI_|DSN_|DSZ_',
    cookies + '; fiatsCookie=DSI_5678|DSN_Second|DSZ_00003']) {
    for (const [slug, args] of [['target.get_product', product], ['target.search_products', search]]) {
      assert.deepEqual((await refuses('target-store-unknown', slug, args, null, { cookies: value })).requests, []);
    }
  }
});

test('invalid arguments send nothing', async () => {
  for (const [slug, args] of [['target.search_products', { keyword: '  ' }], ['target.search_products', { keyword: 'lamp', offset: 1200 }],
    ['target.get_product', { tcin: 'A-20000001' }], ['target.get_product', { tcin: '../20000001' }]]) {
    const { result, requests } = await refuses('target-invalid-arguments', slug, args);
    assert.equal(result.code, 'RECIPE_SCHEMA_INVALID');
    assert.deepEqual(requests, []);
  }
});

test('an item that is not returned and an answer for something else are refused', async () => {
  // The first body is for an unknown item. In archived answers of 2025 and 2026 the second also comes for items that exist.
  for (const [status, json] of [[404, { errors: [{ message: 'No product found with tcin 20000001' }] }],
    [404, { errors: [{ message: 'Not Found' }], data: {} }], [410, {}]]) {
    await refuses('target-product-not-returned', 'target.get_product', product, () => ({ status, json }));
  }
  for (const answer of [null, { errors }, { data: { product: null } }, productAnswer({ children: [large] }), productAnswer({ children: [small, small] })]) {
    await refuses('target-product-mismatch', 'target.get_product', product, () => ({ json: answer }));
  }
  await refuses('target-product-shape-mismatch', 'target.get_product', product, () => ({ json: productAnswer({ children: [{ tcin: '20000001' }] }) }));
  // The third answer is what a keyword such as "gift cards" gets when the page may be sent to a category.
  for (const answer of [null, { errors }, { data: { search: { products: [], search_response: { metadata: {
    keyword: 'paper & towels', redirect_url: 'http://www.target.com/c/fixture/-/N-1' } } } } },
  searchAnswer({ keyword: 'lamps' }), searchAnswer({ offset: 0 }), searchAnswer({ total_results: null }), searchAnswer({}, { products: null })]) {
    await refuses('target-search-shape-mismatch', 'target.search_products', search, () => ({ json: answer }));
  }
  for (const entry of [{}, without(towels, 'item'), { ...towels, tcin: 'A-1' }]) {
    await refuses('target-product-shape-mismatch', 'target.search_products', search, () => ({ json: searchAnswer({}, { products: [napkins, entry] }) }));
  }
});

// The cases marked "archived" are in the Wayback Machine's partial answers of 2023 to 2026.
test('a partial answer is refused only when an error lost a product, or a price, rating or brand that the result reports', async () => {
  const whole = { tcin: '20000000' };
  const unrated = productAnswer({ ratings_and_reviews: undefined });
  const unpriced = productAnswer({ price: undefined, children: [large, without(small, 'price')] });
  const second = ['product', 'children', 1];
  for (const [answer, path, price, rating, args = product] of [
    [productAnswer(), ['product', 'finds_posts'], '$20.00', 3.9],
    [productAnswer(), [], '$20.00', 3.9],
    [unrated, ['product', 'finds_posts'], '$20.00', 0],                  // archived
    [productAnswer(ratings(0, 0)), [], '$20.00', 0],
    [unrated, [...second, 'financing_options'], '$20.00', 0],            // archived
    [unrated, ['product', 'children', 0, 'price'], '$20.00', 0],         // archived
    [unpriced, ['product', 'children', 0, 'price'], '', 3.9],
    [unpriced, ['product', 'children', 0, 'price'], '', 3.9, whole],
    [productAnswer(), [...second, 'price']],
    [productAnswer(), [...second, 'price', 'formatted_current_price']],
    [productAnswer(), ['product', 'price'], null, null, whole],
    [productAnswer(), ['product', 'ratings_and_reviews']],
    [productAnswer(), ['product', 'ratings_and_reviews', 'statistics', 'rating', 'average']],
    [unrated, [...second, 'ratings_and_reviews']],
    [unrated, []],
    [productAnswer({ children: [large, { ...small, item: without(small.item, 'primary_brand') }] }),
      ['product', 'children', 0, 'item', 'primary_brand'], '$20.00', 3.9],
    [productAnswer(), [...second, 'item', 'primary_brand', 'canonical_url'], '$20.00', 3.9],
    [productAnswer(), [...second, 'item', 'primary_brand']],
    [productAnswer(), [...second, 'item', 'primary_brand', 'name']],
    [productAnswer(), ['product', 'item', 'primary_brand'], null, null, whole]
  ]) {
    const respond = () => partial(answer, ['product', 'esp'], path);
    if (!price && !rating) { await refuses('target-answer-incomplete', 'target.get_product', args, respond); continue; }
    const { result } = await pageFor(respond).invoke('target.get_product', args);
    assert.deepEqual([result.data?.product.price, result.data?.product.rating], [price, rating], path.join('.'));
  }

  const listed = entry => searchAnswer({}, { products: [napkins, entry] });
  const unbranded = listed({ ...napkins, item: without(napkins.item, 'primary_brand') });
  const unratedTowels = listed({ ...towels, parent: without(towels.parent, 'ratings_and_reviews') });
  for (const [answer, path, price, rating] of [
    [unratedTowels, [1, 'parent', 'price'], '$16.99', 0],                // archived
    [unratedTowels, [1, 'parent', 'promotions'], '$16.99', 0],           // archived
    [listed(without(towels, 'price')), [1, 'parent', 'price'], '', 4.7],
    [listed({ ...napkins, ...ratings(0, 0) }), null, '$3.19', 0],        // archived
    [listed({ ...towels, parent: { ...towels.parent, ...ratings(0, 0) } }), null, '$16.99', 0],   // archived
    [listed(towels), []],                                                // archived
    [listed(towels), [1, 'price']],                                      // archived
    [listed(towels), [1, 'parent', 'ratings_and_reviews']],
    [listed(towels), [1, 'parent']],
    [unratedTowels, [1, 'ratings_and_reviews']],
    [unratedTowels, null],
    [unbranded, null, '$3.19', 4.5],
    [unbranded, [1, 'promotions'], '$3.19', 4.5],
    [listed(towels), [1, 'item', 'primary_brand']]                       // archived
  ]) {
    const respond = () => partial(answer, path ? ['search', 'products', ...path] : []);
    if (!price && !rating) { await refuses('target-answer-incomplete', 'target.search_products', search, respond); continue; }
    const { result } = await pageFor(respond).invoke('target.search_products', search);
    assert.deepEqual([result.data?.products[1].price, result.data?.products[1].rating], [price, rating], path?.join('.'));
  }
});
