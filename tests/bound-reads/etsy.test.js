'use strict';

const assert = require('node:assert/strict');
const { test } = require('node:test');
const { createBoundReadPage } = require('../helpers/bound-read-harness.js');

const origin = 'https://www.etsy.com';
const SEARCH = 'etsy.search_listings';
const LISTING = 'etsy.get_listing';

// The field layout follows JSON-LD that Etsy served in 2025 and 2026. A browser keeps script
// text as it is, and mini-dom decodes it, so the fixture escapes the ampersands once more.
const jsonLd = data => '<script type="application/ld+json">' + JSON.stringify(data).replace(/&/g, '&amp;') + '</script>';
const offer = (price, currency = 'USD') => ({ '@type': 'Offer', price, priceCurrency: currency, availability: 'https://schema.org/InStock' });
const product = (id, name, shop, offers) => ({ '@type': 'Product', name, url: origin + '/listing/' + id + '/fixture-title',
  sku: id, brand: { '@type': 'Brand', name: shop }, offers });
const itemList = (products, numberOfItems) => ({ '@context': 'https://schema.org', '@type': 'ItemList', numberOfItems,
  itemListElement: products.map((item, index) => ({ '@type': 'ListItem', position: index + 1, item })) });
const card = (id, source) => '<div data-listing-card-v2 data-listing-id="' + id + '"><a data-listing-link href="' + origin
  + '/listing/' + id + '/fixture-title?click_key=fixture&amp;ls=' + source + '&amp;ref=search_grid"><h3>Card</h3></a></div>';
// A search page links to every level above its category, and has no such link without one.
const breadcrumb = (...paths) => paths.map(path => '<a href="' + origin + path + '?ref=cat_breadcrumb&amp;q=mug&amp;explicit=1"'
  + ' title="Category" data-async-filter data-breadcrumb-link>Category</a>').join('');
const pageFor = respond => createBoundReadPage({ app: 'etsy', url: origin + '/cart', respond });

const mugs = [product('1000000001', 'Clay mug &quot;Dawn&quot;', 'FixturePottery', offer('34.87')),
  product('1000000002', 'Blue mug', 'SecondShop', offer('12.00')),
  product('1000000003', 'Green mug', 'ThirdShop', offer('9.10'))];
const results = '<main>' + card('1000000001', 'a') + card('1000000002', 'a') + card('1000000001', 's')
  + card('1000000001', 'a') + '</main>'
  + jsonLd({ '@type': 'FAQPage' }) + jsonLd(itemList(mugs, 1534));
const rows = [
  { id: '1000000001', title: 'Clay mug "Dawn"', price: 34.87, currency_code: 'USD', shop_name: 'FixturePottery',
    availability: 'InStock', url: origin + '/listing/1000000001/fixture-title', sponsored: false },
  { id: '1000000002', title: 'Blue mug', price: 12, currency_code: 'USD', shop_name: 'SecondShop',
    availability: 'InStock', url: origin + '/listing/1000000002/fixture-title', sponsored: true },
  { id: '1000000003', title: 'Green mug', price: 9.1, currency_code: 'USD', shop_name: 'ThirdShop',
    availability: 'InStock', url: origin + '/listing/1000000003/fixture-title', sponsored: null }
];

async function refuses(slug, args, fixture, reason) {
  const { result } = await pageFor(() => fixture).invoke(slug, args);
  assert.equal(result.success, false, reason);
  assert.equal(result.reason, reason);
  assert.equal(result.data, undefined);
}

test('Etsy search returns the results in the page and says that more exist', async () => {
  const page = pageFor(() => ({ text: results }));
  const { result, requests } = await page.checkGuards(SEARCH, { query: 'clay mug' });
  assert.deepEqual(result.data, { listings: rows, total_results: 1534, truncated: true });
  assert.deepEqual(requests.map(({ method, url, credentials, headers }) => ({ method, url, credentials, headers })),
    [{ method: 'GET', url: origin + '/search?q=clay+mug', credentials: 'same-origin', headers: { Accept: 'text/html' } }]);

  const all = await pageFor(() => ({ text: jsonLd(itemList(mugs, 3)) })).invoke(SEARCH, { query: 'clay mug' });
  assert.equal(all.result.data.truncated, false);
  const cut = await pageFor(() => ({ text: jsonLd(itemList(mugs, 3)) })).invoke(SEARCH, { query: 'clay mug', limit: 2 });
  assert.deepEqual([cut.result.data.listings.length, cut.result.data.truncated], [2, true]);
  const none = await pageFor(() => ({ text: jsonLd(itemList([], 0)) })).invoke(SEARCH, { query: 'clay mug' });
  assert.deepEqual(none.result.data, { listings: [], total_results: 0, truncated: false });
});

test('Etsy search sends the category, order and limit', async () => {
  const cases = [
    [{ sort: 'relevance' }, '/search?q=mug+%26+cup&order=most_relevant'],
    [{ sort: 'price_low_to_high' }, '/search?q=mug+%26+cup&order=price_asc'],
    [{ sort: 'price_high_to_low' }, '/search?q=mug+%26+cup&order=price_desc'],
    [{ sort: 'newest', limit: 2 }, '/search?q=mug+%26+cup&order=date_desc'],
    [{ category: 'Home & Living' }, '/search/home-and-living?q=mug+%26+cup', ['/search']],
    [{ category: 'home-and-living/kitchen-and-dining' }, '/search/home-and-living/kitchen-and-dining?q=mug+%26+cup',
      ['/search', '/search/home-and-living']],
    [{ category: 'Books, Movies & Music' }, '/search/books-movies-and-music?q=mug+%26+cup', ['/search']],
    [{ category: "Clothing/Women's Clothing" }, '/search/clothing/womens-clothing?q=mug+%26+cup', ['/search', '/search/clothing']],
    [{ category: 'Shoes/Men\u2019s Shoes' }, '/search/shoes/mens-shoes?q=mug+%26+cup', ['/search', '/search/shoes']]
  ];
  for (const [extra, path, parents = []] of cases) {
    const { result, requests } = await pageFor(() => ({ text: breadcrumb(...parents) + results })).invoke(SEARCH, { query: ' mug  & cup ', ...extra });
    assert.deepEqual(requests.map(request => request.url), [origin + path]);
    assert.deepEqual(result.data.listings, rows.slice(0, extra.limit));
  }
});

test('Etsy search refuses a page that does not answer the request', async () => {
  const args = { query: 'mug', category: 'Jewelry' };
  const local = await pageFor(() => ({ text: breadcrumb('/uk/search') + results,
    finalUrl: origin + '/uk/search/jewelry?q=mug' })).invoke(SEARCH, args);
  assert.equal(local.result.success, true);
  for (const path of ['/search?q=mug', '/search/jewelry?q=ring', '/search/jewelry']) {
    await refuses(SEARCH, args, { text: results, finalUrl: origin + path }, 'etsy-search-changed');
  }
  await refuses(SEARCH, args, { text: results, finalUrl: origin + '/market/mug' }, 'etsy-page-redirected');
  await refuses(SEARCH, args, { status: 403, text: 'Please enable JS and disable any ad blocker' }, 'etsy-verification-required');
  for (const text of ['<main>Results</main>', '<script type="application/ld+json">{</script>', jsonLd(mugs[0]),
    jsonLd({ '@type': 'ItemList', numberOfItems: 3 }), jsonLd(itemList(mugs))]) {
    await refuses(SEARCH, args, { text }, 'etsy-search-results-missing');
  }
  // Etsy lists every category for a name it does not know, at the requested URL.
  await refuses(SEARCH, args, { text: '<a href="/search?q=mug">mug</a>' + results }, 'etsy-category-unknown');
  await refuses(SEARCH, { query: 'mug', category: 'Jewelry/Mugs' }, { text: breadcrumb('/search') + results }, 'etsy-category-unknown');
  // Only a listing can be removed. The search route itself must still be able to count as retired.
  const retired = await pageFor(() => ({ status: 410 })).invoke(SEARCH, args);
  assert.equal(retired.result.code, 'RECIPE_ENDPOINT_RETIRED');
  await refuses(SEARCH, args, { text: breadcrumb('/search') + jsonLd(itemList([{ ...mugs[0], url: origin + '/shop/FixturePottery' }], 1)) }, 'etsy-listing-shape-mismatch');
  await refuses(SEARCH, args, { text: breadcrumb('/search') + jsonLd(itemList([{ ...mugs[0], name: '' }], 1)) }, 'etsy-listing-shape-mismatch');
});

test('Etsy listing returns the product in its own page', async () => {
  const id = '1000000002';
  const range = { '@type': 'AggregateOffer', lowPrice: '12.00', highPrice: '18.50', priceCurrency: 'USD', availability: 'https://schema.org/InStock' };
  const text = jsonLd({ '@type': 'BreadcrumbList' }) + jsonLd({ ...mugs[1], offers: range });
  const page = pageFor(() => ({ text, finalUrl: origin + '/de/listing/' + id + '/fixture-title' }));
  const { result, requests } = await page.checkGuards(LISTING, { listing_id: id });
  const { sponsored, ...listing } = rows[1];
  assert.deepEqual(result.data, { listing: { ...listing, price_max: 18.5 } });
  assert.deepEqual(requests.map(({ method, url }) => [method, url]), [['GET', origin + '/listing/' + id]]);

  const soldOut = { ...mugs[0], offers: { ...offer('34.87'), availability: 'https://schema.org/OutOfStock' } };
  const sold = await pageFor(() => ({ text: jsonLd(soldOut) })).invoke(LISTING, { listing_id: '1000000001' });
  const { availability, price, price_max } = sold.result.data.listing;
  assert.deepEqual({ availability, price, price_max }, { availability: 'OutOfStock', price: 34.87, price_max: null });
});

test('Etsy listing returns the price range of an Offer, with or without a discount', async () => {
  const spec = fields => ({ '@type': 'UnitPriceSpecification', priceCurrency: 'USD', ...fields });
  const old = { priceType: 'https://schema.org/StrikethroughPrice', price: '15.00' };
  const range = [spec({ minPrice: '12.00', maxPrice: '18.50' }), spec({ ...old, minPrice: '15.00', maxPrice: '23.10' })];
  for (const [priceSpecification, max] of [[range[0], 18.5], [range, 18.5], [[...range].reverse(), 18.5], [spec(old), null]]) {
    const text = jsonLd({ ...mugs[1], offers: { ...offer('12.00'), priceSpecification } });
    const { result } = await pageFor(() => ({ text })).invoke(LISTING, { listing_id: '1000000002' });
    assert.deepEqual([result.data.listing.price, result.data.listing.price_max], [12, max]);
  }
});

test('Etsy listing refuses another, removed or unreadable listing', async () => {
  const args = { listing_id: '1000000001' };
  await refuses(LISTING, args, { text: jsonLd(mugs[1]) }, 'etsy-listing-id-mismatch');
  for (const status of [200, 404, 410]) {
    await refuses(LISTING, args, { status, text: '<main>This item is unavailable</main>' }, 'etsy-listing-unavailable');
  }
  await refuses(LISTING, args, { text: jsonLd(mugs[0]), finalUrl: origin + '/shop/FixturePottery' }, 'etsy-page-redirected');
  await refuses(LISTING, args, { status: 403, text: 'Please enable JS and disable any ad blocker' }, 'etsy-verification-required');
});

test('Etsy reads send nothing for an invalid argument', async () => {
  const cases = [[SEARCH, { query: '  ' }], [SEARCH, { query: 'mug', category: '../cart' }], [SEARCH, { query: 'mug', category: 'jewelry/' }],
    [LISTING, { listing_id: '1/../../cart' }], [LISTING, { listing_id: 'mug' }]];
  for (const [slug, args] of cases) {
    const { result, requests } = await pageFor(() => undefined).invoke(slug, args);
    assert.equal(result.code, 'RECIPE_SCHEMA_INVALID', JSON.stringify(args));
    assert.deepEqual(requests, []);
  }
});
