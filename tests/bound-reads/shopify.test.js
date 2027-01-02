'use strict';

// Shopify serves the REST Admin API resource behind an admin page when ".json" is added to its address
// (https://help.shopify.com/en/manual/shopify-admin/using-json). The rows and filters below follow
// https://shopify.dev/docs/api/admin-rest/latest/resources/product.md, .../order.md and .../collection.md, with invented values.

const assert = require('node:assert/strict');
const { test } = require('node:test');
const { createBoundReadPage } = require('../helpers/bound-read-harness.js');

const base = 'https://admin.shopify.com/store/fixture-store';

const variant = (id, price, fields) => ({ id, product_id: 1, title: 'Size ' + id, sku: 'SKU-' + id, price, position: 1,
  inventory_policy: 'deny', inventory_management: 'shopify', inventory_quantity: 0, old_inventory_quantity: 0, ...fields });
const product = (id, title, fields) => ({ id, title, body_html: '<p>' + title + '</p>', vendor: 'Fixture Vendor', product_type: 'Mugs',
  created_at: '2026-01-02T03:04:05-05:00', handle: 'product-' + id, updated_at: '2026-02-03T04:05:06-05:00', published_at: null,
  template_suffix: null, tags: 'kitchen, sale', status: 'draft', admin_graphql_api_id: 'gid://shopify/Product/' + id,
  variants: [variant(id * 10, '12.50', { inventory_quantity: 3 })], images: [], ...fields });
const order = (id, fields) => ({ id, name: '#' + id, order_number: 1000 + id, email: 'buyer@fixture.example', token: 'fixture-order-token',
  order_status_url: 'https://fixture.example/orders/key', customer: { first_name: 'Fixture' }, created_at: '2026-03-04T05:06:07-05:00',
  updated_at: '2026-03-05T05:06:07-05:00', closed_at: null, cancelled_at: null, financial_status: 'paid', fulfillment_status: null,
  total_price: '238.47', currency: 'EUR', line_items: [{ id: 1 }, { id: 2 }], ...fields });
const mapped = (id, title) => ({ id: String(id), title, handle: 'product-' + id, vendor: 'Fixture Vendor', product_type: 'Mugs', status: 'draft',
  price: 12.5, price_max: 12.5, in_stock: true, inventory_quantity: 3, variants_may_be_incomplete: false, tags: ['kitchen', 'sale'],
  created_at: '2026-01-02T03:04:05-05:00', updated_at: '2026-02-03T04:05:06-05:00', published_at: null });

const catalog = [product(11, 'Blue Coffee Mug'), product(12, 'Red Mug'), product(13, 'Coffee mug, blue'), product(14, 'Plate')];
const orders = [order(31), order(32, { closed_at: '2026-03-06T05:06:07-05:00', fulfillment_status: 'fulfilled' }),
  order(33, { cancelled_at: '2026-03-07T05:06:07-05:00', closed_at: '2026-03-07T05:06:07-05:00' })];
const inStatus = { any: () => true, open: row => !row.closed_at, closed: row => row.closed_at, cancelled: row => row.cancelled_at };

// Answers as the REST Admin API documents it. store: { products, custom, smart, members, orders }
// products.json ignores collection_id here, so a read that relied on it would list the whole store.
function shop(store = {}) {
  const state = { products: catalog, orders, members: { 71: [13, 12], 2024: [14] },
    custom: [{ id: 71, handle: 'summer-mugs' }], smart: [{ id: 2024, handle: 'on-sale' }, { id: 73, handle: '2025' }], ...store };
  return ({ url }) => {
    const { pathname, searchParams } = new URL(url);
    const path = pathname.replace('/store/fixture-store/', '');
    const param = name => searchParams.get(name);
    const single = /^(products|collections)\/(\d+)\.json$/.exec(path);
    if (single) {
      const rows = single[1] === 'products' ? state.products : [...state.custom, ...state.smart];
      const row = rows.find(item => String(item.id) === single[2]);
      return row ? { json: { [single[1].slice(0, -1)]: row } } : { status: 404, json: { errors: 'Not Found' } };
    }
    const limit = Number(param('limit') || 50);
    // Members come in the collection's own order, without variants, and continue only through the Link header.
    // Beside page_info only the parameters of that link are allowed (https://shopify.dev/docs/api/admin-rest/usage/pagination.md).
    const members = /^collections\/(\d+)\/products\.json$/.exec(path);
    if (members) {
      const kept = state.linkFields ? '&fields=' + encodeURIComponent(state.linkFields) : '';
      if (param('page_info') && [...searchParams.keys()].some(key => !['limit', 'page_info', kept && 'fields'].includes(key))) {
        return { status: 400, json: { errors: 'Invalid parameter' } };
      }
      const from = Number((param('page_info') || 'at+0').slice(3));
      const all = state.members[members[1]];
      const link = (at, rel) => '<https://fixture-store.myshopify.com/admin/api/2026-10/' + path + '?limit=' + limit + kept
        + '&page_info=' + encodeURIComponent('at+' + at) + '>; rel="' + rel + '"';
      const links = [...from ? [link(Math.max(0, from - limit), 'previous')] : [], ...from + limit < all.length ? [link(from + limit, 'next')] : []];
      return { headers: links.length ? { link: links.join(', ') } : {}, json: { products: all.slice(from, from + limit)
        .map(id => ({ ...state.products.find(row => row.id === id), variants: undefined })) } };
    }
    if (path === 'custom_collections.json' || path === 'smart_collections.json') {
      const key = path.slice(0, -5);
      return { json: { [key]: state[key.split('_')[0]].filter(row => row.handle === param('handle')) } };
    }
    if (path === 'products.json') {
      const ids = param('ids') && param('ids').split(',').map(Number);
      return { json: { products: state.products.filter(row => row.id > Number(param('since_id') || 0)
        && (!ids || ids.includes(row.id))).slice(0, limit) } };
    }
    if (path === 'orders.json') return { json: { orders: state.orders.filter(inStatus[param('status') || 'open']).slice(0, limit) } };
  };
}

const open = (respond = shop(), url = base + '/products?selectedView=all') => createBoundReadPage({ app: 'shopify', url, respond });
const sent = requests => requests.map(({ url }) => decodeURIComponent(url.replace(base, '')));
const ids = rows => rows.map(row => row.id);
const listFields = 'id,title,handle,vendor,product_type,status,created_at,updated_at,published_at,tags,variants';
const orderFields = 'id,name,order_number,created_at,updated_at,closed_at,cancelled_at,financial_status,fulfillment_status,total_price,currency,line_items';

async function refuses(respond, slug, args, expected, count) {
  const { result, requests } = await open(respond).invoke(slug, args);
  assert.equal(result.success, false);
  assert.equal(result.code, expected.code);
  if (expected.reason) assert.equal(result.reason, expected.reason);
  assert.equal(result.data, undefined);
  if (count !== undefined) assert.equal(requests.length, count);
  return result;
}
// The two tiers name a schema error differently.
async function refusesSchema(slug, args) {
  for (const tier of ['T1a', 'T1b']) {
    const { result, requests } = await open().run(slug, args, { tier });
    assert.equal(result.code, 'RECIPE_SCHEMA_INVALID');
    assert.deepEqual(requests, []);
  }
}
const mismatch = { code: 'RECIPE_DOM_FALLBACK_PENDING', reason: 'shopify-response-mismatch' };

test('get_product reads one product of the store in the tab address', async () => {
  const page = open(shop({ products: [product(11, 'Mug', { variants: [variant(1, '10.50', { inventory_quantity: -2 }),
    variant(2, '24.50', { inventory_quantity: 5, sku: null }), variant(3, '9.00', { inventory_management: null, inventory_quantity: -7 }),
    variant(4, '10.00', { inventory_policy: 'continue' })] })] }));
  const { result, requests } = await page.checkGuards('shopify.get_product', { product_id: '11' });
  assert.deepEqual(requests.map(({ source, method, headers, body, credentials, redirect }) => ({ source, method, headers, body, credentials, redirect })),
    [{ source: 'page', method: 'GET', headers: { Accept: 'application/json' }, body: null, credentials: 'include', redirect: 'manual' }]);
  assert.deepEqual(sent(requests), ['/products/11.json?fields=' + listFields + ',body_html']);
  assert.deepEqual(result.data, { store: 'fixture-store', product: { ...mapped(11, 'Mug'), price: 9, price_max: 24.5, inventory_quantity: 3,
    description_html: '<p>Mug</p>', variants: [
      { id: '1', title: 'Size 1', sku: 'SKU-1', price: 10.5, inventory_quantity: -2, available: false },
      { id: '2', title: 'Size 2', sku: null, price: 24.5, inventory_quantity: 5, available: true },
      { id: '3', title: 'Size 3', sku: 'SKU-3', price: 9, inventory_quantity: null, available: true },
      { id: '4', title: 'Size 4', sku: 'SKU-4', price: 10, inventory_quantity: 0, available: true }
    ] } });
});

test('stock and the variant cap are reported as they are', async () => {
  const read = async variants => (await open(shop({ products: [product(11, 'Mug', { variants })] }))
    .invoke('shopify.get_product', { product_id: '11' })).result.data.product;
  const soldOut = await read([variant(1, '9.00', { inventory_policy: 'continue' })]);
  assert.deepEqual([soldOut.in_stock, soldOut.inventory_quantity], [false, 0]);
  const untracked = await read([variant(1, '9.00', { inventory_management: null })]);
  assert.deepEqual([untracked.in_stock, untracked.inventory_quantity], [true, null]);
  const many = count => Array.from({ length: count }, (_, index) => variant(index + 1, '9.00'));
  assert.equal((await read(many(99))).variants_may_be_incomplete, false);
  assert.equal((await read(many(100))).variants_may_be_incomplete, true);
});

test('every read uses the store of the selected tab and refuses a tab without one', async () => {
  for (const [slug, args] of [['shopify.get_product', { product_id: '11' }], ['shopify.list_products', {}], ['shopify.list_orders', {}]]) {
    const other = open(request => shop()({ url: request.url.replace('/store/second-shop/', '/store/fixture-store/') }),
      'https://admin.shopify.com/store/second-shop');
    const { result, requests } = await other.invoke(slug, args);
    assert.equal(result.data.store, 'second-shop');
    assert.ok(requests.every(({ url }) => url.startsWith('https://admin.shopify.com/store/second-shop/')));
    for (const path of ['/', '/organization/1/stores', '/store/', '/stores/fixture-store', '/store/fixture_store', '/store/Fixture%2F..']) {
      const refused = await open(shop(), 'https://admin.shopify.com' + path).invoke(slug, args);
      assert.equal(refused.result.reason, 'shopify-store-not-selected');
      assert.deepEqual(refused.requests, []);
    }
  }
});

test('failed answers become typed failures', async () => {
  for (const [slug, args] of [['shopify.get_product', { product_id: '11' }], ['shopify.list_products', {}],
    ['shopify.list_products', { query: 'mug' }], ['shopify.list_products', { collection: 'summer-mugs' }], ['shopify.list_orders', {}]]) {
    await refuses(() => ({ type: 'opaqueredirect' }), slug, args, { code: 'RECIPE_LOGGED_OUT' }, 1);
    await refuses(() => ({ status: 401 }), slug, args, { code: 'RECIPE_LOGGED_OUT' }, 1);
    await refuses(() => ({ status: 403 }), slug, args, { code: 'RECIPE_FORBIDDEN' }, 1);
    const limited = await refuses(() => ({ status: 429, headers: { 'retry-after': '2' } }), slug, args, { code: 'RECIPE_RATE_LIMITED' }, 1);
    assert.equal(limited.retryAfterMs, 2000);
    for (const answer of [{ text: '<html>Sign in</html>' }, { json: { errors: 'Not Found' } }, { json: [] }, { json: {} },
      { ...shop()({ url: base + '/products.json' }), finalUrl: 'https://admin.shopify.com/store/other/products.json' }]) {
      await refuses(() => answer, slug, args, mismatch, 1);
    }
  }
  // A collection ID that could not be checked is not tried as a handle.
  await refuses(({ url }) => url.includes('/collections/71.json') ? { status: 403 } : shop()({ url }), 'shopify.list_products',
    { collection: '71' }, { code: 'RECIPE_FORBIDDEN' }, 1);
  await refuses(() => ({ text: '"' + 'x'.repeat(4 * 1024 * 1024) + '"' }), 'shopify.list_products', {}, { code: 'RECIPE_RESPONSE_TOO_LARGE' }, 1);
});

test('get_product refuses another product, a missing one and an invalid ID', async () => {
  const args = { product_id: '11' };
  for (const status of [404, 410]) {
    const page = open(({ url }) => url.includes('/99.json') ? { status } : shop()({ url }));
    assert.equal((await page.invoke('shopify.get_product', { product_id: '99' })).result.reason, 'shopify-product-not-found');
    assert.equal((await page.invoke('shopify.get_product', args)).result.success, true, 'A missing product must not retire the route');
  }
  for (const row of [product(12, 'Red Mug'), null, { ...catalog[0], title: undefined }, { ...catalog[0], variants: undefined },
    ...[{ price: null }, { price: 'free' }, { id: 'x' }, { inventory_management: undefined }, { inventory_quantity: undefined }]
      .map(fields => ({ ...catalog[0], variants: [variant(1, '9.00', fields)] }))]) {
    await refuses(() => ({ json: { product: row } }), 'shopify.get_product', args, mismatch, 1);
  }
  for (const product_id of ['0', '011', '11/../../orders', '11?fields=id', 'gid://shopify/Product/11', ' 11', '1'.repeat(17)]) {
    await refuses(shop(), 'shopify.get_product', { product_id }, { code: 'RECIPE_SCHEMA_INVALID', reason: 'shopify-invalid-product-id' }, 0);
  }
});

test('list_products returns the store catalog and says when there is more', async () => {
  const { result, requests } = await open().checkGuards('shopify.list_products', {});
  assert.deepEqual(sent(requests), ['/products.json?limit=51&fields=' + listFields]);
  assert.deepEqual(result.data, { store: 'fixture-store', has_more: false,
    products: catalog.map(({ id, title }) => mapped(id, title)) });

  const read = async (respond, args) => (await open(respond).invoke('shopify.list_products', args)).result.data;
  const limited = await read(shop(), { limit: 3 });
  assert.deepEqual([ids(limited.products), limited.has_more], [['11', '12', '13'], true]);
  assert.equal((await read(shop(), { limit: 4 })).has_more, false);
  // A server with a smaller page size than requested still announces the next page.
  const link = '<' + base + '/products.json?limit=2&page_info=abc>; rel="next"';
  assert.equal((await read(() => ({ json: { products: catalog.slice(0, 2) }, headers: { link } }), {})).has_more, true);
  assert.equal((await read(() => ({ json: { products: catalog }, headers: { link: link.replace('next', 'previous') } }), {})).has_more, false);
  assert.deepEqual(await read(shop({ products: [] }), {}), { store: 'fixture-store', products: [], has_more: false });
  await refuses(() => ({ json: { products: [catalog[0], { ...catalog[1], id: '12' }] } }), 'shopify.list_products', {}, mismatch, 1);
  for (const args of [{ limit: 0 }, { limit: 101 }, { page: 2 }]) await refusesSchema('shopify.list_products', args);
});

test('list_products lists the members of a collection ID or handle', async () => {
  const lookup = (kind, handle) => '/' + kind + '_collections.json?handle=' + handle + '&fields=id,handle';
  const list = (id, ids) => ['/collections/' + id + '/products.json?limit=51&fields=id,title', '/products.json?limit=51&fields=' + listFields + '&ids=' + ids];
  for (const [collection, expected, requests] of [
    ['71', ['13', '12'], ['/collections/71.json?fields=id', ...list(71, '13,12')]],
    [' summer-mugs ', ['13', '12'], [lookup('custom', 'summer-mugs'), ...list(71, '13,12')]],
    ['on-sale', ['14'], [lookup('custom', 'on-sale'), lookup('smart', 'on-sale'), ...list(2024, '14')]]
  ]) {
    const page = await open().checkGuards('shopify.list_products', { collection });
    assert.deepEqual(ids(page.result.data.products), expected);
    assert.deepEqual([page.result.data.has_more, page.result.data.products_searched], [false, undefined]);
    assert.deepEqual(sent(page.requests), requests);
  }
  const limited = await open().invoke('shopify.list_products', { collection: '71', limit: 1 });
  assert.deepEqual([ids(limited.result.data.products), limited.result.data.has_more], [['13'], true]);
  const empty = await open(shop({ members: { 71: [] } })).invoke('shopify.list_products', { collection: '71' });
  assert.deepEqual([empty.result.data, empty.requests.length], [{ store: 'fixture-store', products: [], has_more: false }, 2]);
  // Without this address there is no list of members, and the whole store must not take its place.
  for (const status of [404, 410]) {
    const page = open(({ url }) => url.includes('/collections/71/') ? { status } : shop()({ url }));
    const { result, requests } = await page.invoke('shopify.list_products', { collection: '71' });
    assert.deepEqual([result.reason, result.data, requests.length], ['shopify-collection-products-unavailable', undefined, 2]);
    assert.equal((await page.invoke('shopify.list_products', {})).result.success, true, 'A missing collection must not retire the route');
  }
  // Digits can be a handle.
  const digits = await open(shop({ members: { 73: [11] } })).invoke('shopify.list_products', { collection: '2025' });
  assert.deepEqual(ids(digits.result.data.products), ['11']);
  const missing = { code: 'RECIPE_DOM_FALLBACK_PENDING', reason: 'shopify-collection-not-found' };
  await refuses(shop(), 'shopify.list_products', { collection: 'a&limit=1' }, missing, 2);
  await refuses(shop(), 'shopify.list_products', { collection: '999' }, missing, 3);
  await refuses(() => ({ json: { collection: { id: 72 } } }), 'shopify.list_products', { collection: '71' }, mismatch, 1);
  // An ignored handle filter must not select some other collection.
  await refuses(({ url }) => ({ json: { [/(\w+)\.json/.exec(url)[1]]: [{ id: 72, handle: 'winter-mugs' }] } }),
    'shopify.list_products', { collection: 'summer-mugs' }, missing, 2);
});

test('list_products searches every title for all words of the query', async () => {
  const page = open();
  const { result, requests } = await page.checkGuards('shopify.list_products', { query: ' blue  MUG ' });
  assert.deepEqual(sent(requests), ['/products.json?limit=250&since_id=1&fields=id,title',
    '/products.json?limit=51&fields=' + listFields + '&ids=11,13']);
  assert.deepEqual(result.data, { store: 'fixture-store', has_more: false, products_searched: 4,
    products: [mapped(11, 'Blue Coffee Mug'), mapped(13, 'Coffee mug, blue')] });

  const none = await page.invoke('shopify.list_products', { query: 'teapot' });
  assert.deepEqual(none.result.data, { store: 'fixture-store', products: [], has_more: false, products_searched: 4 });
  assert.equal(none.requests.length, 1);
  assert.equal((await page.invoke('shopify.list_products', { query: '  ' })).result.data.products.length, 4);
  // Shopify can leave out a product that the titles named.
  const partial = await open(({ url }) => shop()({ url: url.replace(/(&ids=11)\D.*/, '$1') })).invoke('shopify.list_products', { query: 'mug' });
  assert.deepEqual([ids(partial.result.data.products), partial.result.data.has_more], [['11'], true]);

  // The match sits on the second page of titles.
  const many = Array.from({ length: 6000 }, (_, index) => ({ id: index + 100, title: index === 260 ? 'Rare Teapot' : 'Plate', variants: [] }));
  const later = await open(shop({ products: many.slice(0, 300) })).invoke('shopify.list_products', { query: 'teapot' });
  assert.deepEqual([ids(later.result.data.products), later.result.data.has_more, later.result.data.products_searched], [['360'], false, 300]);
  assert.match(sent(later.requests)[1], /since_id=349&/);
  const enough = await open(shop({ products: many })).invoke('shopify.list_products', { query: 'plate', limit: 2 });
  assert.deepEqual([ids(enough.result.data.products), enough.result.data.has_more, enough.requests.length], [['100', '101'], true, 2]);
  // A very large catalog ends the search early, and the answer says so.
  const stopped = await open(shop({ products: many })).invoke('shopify.list_products', { query: 'bowl' });
  assert.deepEqual(stopped.result.data, { store: 'fixture-store', products: [], has_more: true, products_searched: 5000 });
  assert.equal(stopped.requests.length, 20);

  // Ignored filters must not pass for a search result.
  await refuses(({ url }) => shop()({ url: url.replace(/&ids=.*/, '') }), 'shopify.list_products', { query: 'blue' }, mismatch, 2);
  await refuses(() => ({ json: { products: many.slice(0, 250) } }), 'shopify.list_products', { query: 'bowl' }, mismatch, 2);
});

test('list_products searches the titles of one collection through its cursor', async () => {
  const args = { query: 'mug', collection: '71' };
  const both = await open().checkGuards('shopify.list_products', { ...args, query: 'red mug' });
  assert.deepEqual([ids(both.result.data.products), both.result.data.has_more, both.result.data.products_searched], [['12'], false, 2]);
  assert.equal(sent(both.requests)[1], '/collections/71/products.json?limit=250&fields=id,title');

  // 600 members in descending order. The matches sit on the second and the third page, and a Mug outside the collection stays out.
  const rows = Array.from({ length: 601 }, (_, index) => product(index + 100, [100, 150, 400].includes(index + 100) ? 'Mug' : 'Plate'));
  const members = rows.slice(1).map(row => row.id).reverse();
  const store = shop({ products: rows, members: { 71: members } });
  // The next page takes the query of Shopify's link, which names fields only where the address supports them.
  for (const [linkFields, kept] of [[undefined, ''], ['id,title', '&fields=id%2Ctitle']]) {
    const { result, requests } = await open(shop({ products: rows, members: { 71: members }, linkFields })).invoke('shopify.list_products', args);
    assert.deepEqual(result.data, { store: 'fixture-store', has_more: false, products_searched: 600, products: [mapped(400, 'Mug'), mapped(150, 'Mug')] });
    assert.deepEqual(requests.slice(1, 4).map(({ url }) => new URL(url).search), ['?limit=250&fields=id%2Ctitle',
      '?limit=250' + kept + '&page_info=at%2B250', '?limit=250' + kept + '&page_info=at%2B500']);
  }
  // A full last page links back and not forward, so nothing is missing.
  const full = await open(shop({ products: rows, members: { 71: members.slice(0, 500) } })).invoke('shopify.list_products', args);
  assert.deepEqual([ids(full.result.data.products), full.result.data.has_more, full.result.data.products_searched], [['400'], false, 500]);
  // Without a cursor the rest of the collection stays unread, and the answer says so.
  const cut = await open(request => ({ ...store(request), headers: {} })).invoke('shopify.list_products', args);
  assert.deepEqual(cut.result.data, { store: 'fixture-store', products: [], has_more: true, products_searched: 250 });
  // An ignored cursor repeats the first page.
  await refuses(({ url }) => store({ url: url.replace(/&page_info=[^&]*/, '') }), 'shopify.list_products', args, mismatch, 3);
});

test('a slow title search answers with what it found before the read has to end', async t => {
  // The answers move the clock, so the limit of the whole read applies here as in Chrome.
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  const slowShop = (store, answerTime) => open(request => {
    t.mock.timers.tick(answerTime(request));
    return shop(store)(request);
  });
  const products = Array.from({ length: 6000 }, (_, index) => product(index + 100, index < 40 ? 'Mug' : 'Plate'));
  for (const [answerTime, pages] of [[5900, 3], [1500, 10]]) {
    const { result, requests } = await slowShop({ products }, () => answerTime).invoke('shopify.list_products', { query: 'mug' });
    assert.equal(result.success, true, result.reason);
    assert.deepEqual([result.data.products.length, result.data.has_more, result.data.products_searched], [40, true, pages * 250]);
    assert.equal(requests.length, pages + 1, 'the pages of titles and the details');
  }
  // The first page of titles is read even when the collection lookup took the whole time.
  const late = await slowShop({}, ({ url }) => url.includes('_collections.json') ? 8000 : 2000)
    .invoke('shopify.list_products', { query: 'plate', collection: 'on-sale' });
  assert.deepEqual([ids(late.result.data.products), late.result.data.has_more], [['14'], false]);
});

test('list_orders returns orders without customer data', async () => {
  const { result, requests } = await open().checkGuards('shopify.list_orders', {});
  assert.deepEqual(sent(requests), ['/orders.json?status=any&limit=51&fields=' + orderFields]);
  const row = (id, fields) => ({ id: String(id), name: '#' + id, order_number: String(1000 + id), status: 'open', financial_status: 'paid', fulfillment_status: 'unfulfilled',
    total_price: 238.47, currency: 'EUR', line_item_count: 2, created_at: '2026-03-04T05:06:07-05:00', updated_at: '2026-03-05T05:06:07-05:00',
    closed_at: null, cancelled_at: null, ...fields });
  assert.deepEqual(result.data, { store: 'fixture-store', has_more: false, orders: [row(31),
    row(32, { status: 'closed', closed_at: '2026-03-06T05:06:07-05:00', fulfillment_status: 'fulfilled' }),
    row(33, { status: 'cancelled', closed_at: '2026-03-07T05:06:07-05:00', cancelled_at: '2026-03-07T05:06:07-05:00' })] });

  for (const [status, expected] of [['open', ['31']], ['closed', ['32', '33']], ['cancelled', ['33']], ['any', ['31', '32', '33']]]) {
    const filtered = await open().invoke('shopify.list_orders', { status });
    assert.deepEqual(ids(filtered.result.data.orders), expected);
    assert.ok(filtered.requests[0].url.includes('?status=' + status + '&'));
    // A server that ignores the filter answers with every order.
    if (status !== 'any') await refuses(() => ({ json: { orders } }), 'shopify.list_orders', { status }, mismatch, 1);
  }
  const limited = await open().invoke('shopify.list_orders', { limit: 2 });
  assert.deepEqual([ids(limited.result.data.orders), limited.result.data.has_more], [['31', '32'], true]);
  for (const fields of [{ id: '31' }, { name: 31 }, { total_price: null }, { line_items: null }, { closed_at: undefined }, { cancelled_at: undefined },
    { fulfillment_status: undefined }]) {
    await refuses(() => ({ json: { orders: [order(31, fields)] } }), 'shopify.list_orders', {}, mismatch, 1);
  }
  const unnumbered = await open(shop({ orders: [order(31, { order_number: undefined })] })).invoke('shopify.list_orders', {});
  assert.equal(unnumbered.result.data.orders[0].order_number, null);
  for (const args of [{ status: 'paid' }, { limit: 101 }]) await refusesSchema('shopify.list_orders', args);
});
