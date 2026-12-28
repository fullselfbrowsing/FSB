'use strict';

const assert = require('node:assert/strict');
const { test } = require('node:test');
const { createBoundReadPage } = require('../helpers/bound-read-harness.js');

const origin = 'https://www.zillow.com';
const MARKET = 'zillow.get_market_overview';
const SALE = 'zillow.search_for_sale';
const RENT = 'zillow.search_for_rent';
const SOLD = 'zillow.search_recently_sold';
const secrets = ['fixture-user@example.test', 'Fixture User', 'fixture-guid', 'fixture-csrf'];

// The page layout, names and defaults follow search pages that Zillow served between January and
// December 2026. The answer uses long filter names and leaves out unknown and default filters.
const anyValue = { min: null, max: null };
const on = { value: true };
const off = { value: false };
const FILTERS = {
  price: ['price', anyValue], mp: ['monthlyPayment', anyValue], beds: ['beds', anyValue], baths: ['baths', anyValue], sqft: ['sqft', anyValue],
  sort: ['sortSelection', { value: 'personalizedsort' }], doz: ['doz', { value: 'any' }],
  fsba: ['isForSaleByAgent', on], fsbo: ['isForSaleByOwner', on], nc: ['isNewConstruction', on], cmsn: ['isComingSoon', on],
  auc: ['isAuction', on], fore: ['isForSaleForeclosure', on], fr: ['isForRent', off], rs: ['isRecentlySold', off], open: ['isOpenHousesOnly', off],
  sf: ['isSingleFamily', on], con: ['isCondo', on], tow: ['isTownhouse', on], mf: ['isMultiFamily', on], land: ['isLotLand', on],
  manu: ['isManufactured', on], apa: ['isApartment', on], apco: ['isApartmentOrCondo', on]
};
const regionBounds = { west: -98.09, east: -97.54, south: 30.06, north: 30.51 };
const mapBounds = { west: -97.8, east: -97.7, south: 30.2, north: 30.3 };

const home = {
  zpid: '1000001', id: '1000001', statusType: 'FOR_SALE', statusText: 'House for sale', price: '$525,000', unformattedPrice: 525000,
  address: '1 Fixture St, Austin, TX 78701', addressStreet: '1 Fixture St', addressCity: 'Austin', addressState: 'TX', addressZipcode: '78701',
  beds: 3, baths: 2.5, area: 1800, latLong: { latitude: 30.25, longitude: -97.75 }, imgSrc: 'https://photos.zillowstatic.com/fp/fixture.jpg',
  detailUrl: origin + '/homedetails/1-Fixture-St/1000001_zpid/', has3DModel: true, isSaved: true, zestimate: 530000,
  brokerName: 'Fixture Realty', hdpData: { homeInfo: { zpid: 1000001, homeType: 'SINGLE_FAMILY', homeStatus: 'FOR_SALE',
    daysOnZillow: 5, rentZestimate: 2600, taxAssessedValue: 410000 } }
};
const homeResult = {
  zpid: '1000001', address: '1 Fixture St, Austin, TX 78701', street: '1 Fixture St', city: 'Austin', state: 'TX', zipcode: '78701',
  price: '$525,000', price_raw: 525000, beds: 3, baths: 2.5, sqft: 1800, status: 'FOR_SALE', status_text: 'House for sale',
  home_type: 'SINGLE_FAMILY', days_on_zillow: 5, date_sold: '', zestimate: 530000, rent_zestimate: 2600, tax_assessed_value: 410000,
  latitude: 30.25, longitude: -97.75, image_url: 'https://photos.zillowstatic.com/fp/fixture.jpg',
  detail_url: origin + '/homedetails/1-Fixture-St/1000001_zpid/', has_3d_model: true
};

const sentSearch = url => JSON.parse(new URL(url).searchParams.get('searchQueryState'));
const html = state => ({ text: '<!DOCTYPE html><title>Fixture</title><script id="__NEXT_DATA__" type="application/json">'
  + JSON.stringify({ props: { pageProps: { searchPageState: state } }, page: '/render/[...urlPath]' }) + '</script>' });

// Answers a request as Zillow does. change edits the page before it is sent.
function searchPage(url, { rows = [home], total = 42, totalPages = 2, change } = {}) {
  const sent = sentSearch(url);
  const same = (a, b) => ['value', 'min', 'max'].every(key => (a[key] ?? null) === (b[key] ?? null));
  const filterState = Object.fromEntries(Object.entries(sent.filterState).filter(([name, value]) => FILTERS[name] && !same(value, FILTERS[name][1]))
    .map(([name, value]) => [FILTERS[name][0], value]));
  const region = sent.regionSelection?.[0];
  const state = {
    queryState: { isMapVisible: true, mapBounds: sent.mapBounds || regionBounds, regionSelection: sent.regionSelection, pagination: sent.pagination, filterState },
    defaultFilterState: Object.fromEntries(Object.values(FILTERS)),
    user: { isLoggedIn: true, email: secrets[0], displayName: secrets[1], guid: secrets[2] },
    regionState: { regionInfo: region ? [{ ...region, regionName: 'Austin' }] : [{ regionName: 'Austin TX 78701' }], regionBounds: region && regionBounds },
    cat1: { searchResults: { listResults: rows, mapResults: [], relaxedResults: [{ ...home, zpid: '9999999' }] },
      searchList: { totalResultCount: total, totalPages, resultsPerPage: 41, shareConfig: { csrfToken: secrets[3] } } },
    categoryTotals: { cat1: { totalResultCount: total } }
  };
  change?.(state);
  return html(state);
}
const pageFor = respond => createBoundReadPage({ app: 'zillow', url: origin + '/austin-tx/', secrets, respond });
const answering = options => pageFor(({ url }) => searchPage(url, options));

test('Zillow searches load the public search page and return its listings', async () => {
  const saleOnly = kept => Object.fromEntries(['fsba', 'fsbo', 'nc', 'cmsn', 'auc', 'fore'].map(name => [name, { value: name === kept }]));
  const cases = [
    [SALE, '/homes/for_sale/', {}],
    ['zillow.search_by_owner', '/homes/for_sale/', saleOnly('fsbo')],
    ['zillow.search_new_construction', '/homes/for_sale/', saleOnly('nc')],
    ['zillow.search_foreclosures', '/homes/for_sale/', saleOnly('fore')],
    ['zillow.search_open_houses', '/homes/for_sale/', { open: on }],
    [RENT, '/homes/for_rent/', { ...saleOnly(), fr: on }],
    [SOLD, '/homes/recently_sold/', { ...saleOnly(), rs: on }]
  ];
  for (const [slug, path, filterState] of cases) {
    const { result, requests } = await answering().checkGuards(slug, { region_id: 10221 });
    assert.deepEqual(result.data, { total: 42, page: 1, total_pages: 2, listings: [homeResult] }, slug);
    assert.equal(requests.length, 1);
    const [{ method, url, headers, credentials, body }] = requests;
    assert.deepEqual({ method, headers, credentials, body }, { method: 'GET', headers: { Accept: 'text/html' }, credentials: 'include', body: null });
    assert.equal(url.split('?')[0], origin + path);
    assert.deepEqual([...new URL(url).searchParams.keys()], ['searchQueryState']);
    assert.deepEqual(sentSearch(url), { isMapVisible: true, isListVisible: true, filterState, regionSelection: [{ regionId: 10221, regionType: 6 }] }, slug);
  }
});

test('Zillow searches send every filter under the name that Zillow uses', async () => {
  const homeTypes = { sf: 'single_family', con: 'condo', tow: 'townhouse', mf: 'multi_family', land: 'lot_land', manu: 'manufactured' };
  const only = kept => ({ ...Object.fromEntries([...Object.keys(homeTypes), 'apa'].map(name => [name, { value: name === kept }])),
    ...(kept === 'con' ? {} : { apco: off }) });
  const ranges = { min_price: 400000, max_price: 600000, min_beds: 2, max_beds: 4, min_baths: 2, min_sqft: 900, max_sqft: 2500 };
  const sentRanges = { beds: { min: 2, max: 4 }, baths: { min: 2, max: null }, sqft: { min: 900, max: 2500 } };
  const cases = [
    [SALE, ranges, { ...sentRanges, price: { min: 400000, max: 600000 } }],
    [RENT, ranges, { ...sentRanges, mp: { min: 400000, max: 600000 } }],
    [SOLD, { max_price: 600000, min_beds: 0 }, { price: { min: null, max: 600000 }, beds: { min: 0, max: null } }],
    ...['days', 'pricea', 'priced', 'zest'].map(sort => [SALE, { sort }, { sort: { value: sort } }]),
    ...Object.entries({ pricea: 'paymenta', priced: 'paymentd', days: 'days' }).map(([sort, value]) => [RENT, { sort }, { sort: { value } }]),
    [SOLD, { sort: 'pricea' }, { sort: { value: 'pricea' } }],
    ...Object.entries(homeTypes).map(([name, home_type]) => [SALE, { home_type }, only(name)])
  ];
  for (const [slug, args, expected] of cases) {
    const { result, requests } = await answering().invoke(slug, { map_bounds: mapBounds, page: 2, ...args });
    assert.equal(result.success, true, JSON.stringify([args, result]));
    assert.equal(result.data.page, 2);
    const sent = sentSearch(requests[0].url);
    assert.deepEqual([sent.mapBounds, sent.pagination, sent.regionSelection], [mapBounds, { currentPage: 2 }, undefined]);
    for (const [name, value] of Object.entries(expected)) assert.deepEqual(sent.filterState[name], value, slug + ' ' + name);
    const known = new Set(['fsba', 'fsbo', 'nc', 'cmsn', 'auc', 'fore', 'fr', 'rs', ...Object.keys(expected)]);
    assert.deepEqual(Object.keys(sent.filterState).filter(name => !known.has(name)), []);
  }
  for (const [region_type, regionType] of Object.entries({ city: 6, county: 4, zipcode: 7, neighborhood: 8, state: 2, address: 0 })) {
    const { result, requests } = await answering().invoke(SALE, { region_id: 5, region_type, map_bounds: mapBounds });
    assert.equal(result.success, true);
    assert.deepEqual(sentSearch(requests[0].url).regionSelection, [{ regionId: 5, regionType }]);
  }
});

test('Zillow rental buildings and sold homes keep their price, link and date', async () => {
  const building = { zpid: '30.25--97.75', statusType: 'FOR_RENT', statusText: 'Fixture Tower', address: '2 Fixture Ave, Austin, TX', isBuilding: true,
    units: [{ price: '$1,705+', beds: '0', roomForRent: false }, { price: '$1,225+', beds: '1', roomForRent: false },
      { price: '$2,000+', beds: '3', roomForRent: false }],
    latLong: { latitude: 30.25, longitude: -97.75 }, detailUrl: '/apartments/austin-tx/fixture-tower/Cfixture/' };
  const rent = await answering({ rows: [building] }).invoke(RENT, { map_bounds: mapBounds });
  const { price, price_raw, beds, detail_url, status_text } = rent.result.data.listings[0];
  assert.deepEqual({ price, price_raw, beds, detail_url, status_text }, { price: '$1,225+', price_raw: 1225, beds: 1,
    detail_url: origin + '/apartments/austin-tx/fixture-tower/Cfixture/', status_text: 'Fixture Tower' });

  const { price: _listPrice, ...unpriced } = home;
  const sold = { ...unpriced, statusType: 'SOLD', soldPrice: '$530,000', unformattedPrice: 530000,
    hdpData: { homeInfo: { homeType: 'LOT', homeStatus: 'RECENTLY_SOLD', dateSold: Date.parse('2026-12-07T08:00:00Z') } } };
  const past = await answering({ rows: [sold] }).invoke(SOLD, { map_bounds: mapBounds });
  const row = past.result.data.listings[0];
  assert.deepEqual([row.price, row.price_raw, row.date_sold, row.status], ['$530,000', 530000, '2026-12-07', 'SOLD']);

  const none = await answering({ rows: [], total: 0, totalPages: 0 }).invoke(SOLD, { map_bounds: mapBounds });
  assert.deepEqual(none.result.data, { total: 0, page: 1, total_pages: 0, listings: [] });
  const other = await answering({ change: state => {
    Object.assign(state, { cat2: state.cat1, cat1: undefined, categoryTotals: { cat1: { totalResultCount: 42 }, cat2: { totalResultCount: 42 } } });
  } }).invoke('zillow.search_by_owner', { map_bounds: mapBounds });
  assert.equal(other.result.data.listings.length, 1);
});

test('Zillow searches refuse a page that answers another search', async () => {
  const args = { region_id: 10221, max_price: 600000, home_type: 'condo', sort: 'days', page: 2 };
  assert.equal((await answering().invoke(SALE, args)).result.success, true);
  const cases = [
    ['zillow-search-changed', state => { delete state.queryState.filterState.price; }],
    ['zillow-search-changed', state => { state.queryState.filterState.price.min = 100000; }],
    ['zillow-search-changed', state => { delete state.queryState.filterState.isTownhouse; }],
    ['zillow-search-changed', state => { state.queryState.filterState.sortSelection = { value: 'priced' }; }],
    ['zillow-search-changed', state => { state.queryState.filterState.beds = { min: 3, max: null }; }],
    ['zillow-search-changed', state => { delete state.queryState.pagination; }],
    ['zillow-region-mismatch', state => { state.regionState.regionInfo[0].regionId = 13271; }],
    ['zillow-region-mismatch', state => { state.regionState.regionInfo[0].regionType = 7; }],
    ['zillow-region-mismatch', state => { state.regionState.regionInfo = []; }],
    ['zillow-region-mismatch', state => { delete state.queryState.regionSelection; }],
    ['zillow-region-mismatch', state => { state.queryState.regionSelection = [{ regionId: 13271, regionType: 6 }]; }],
    ['zillow-region-mismatch', state => { state.queryState.regionSelection = [{ regionId: 10221, regionType: 7 }]; }],
    ['zillow-region-mismatch', state => { state.queryState.regionSelection = [{ regionId: 10221, regionType: 6 }, { regionId: 13271, regionType: 6 }]; }],
    ['zillow-page-out-of-range', state => { state.cat1.searchList.totalPages = 1; }],
    ['zillow-results-split', state => { state.categoryTotals.cat2 = { totalResultCount: 7 }; }],
    ['zillow-search-state-missing', state => { delete state.queryState; }],
    ['zillow-search-state-missing', state => { delete state.defaultFilterState; }],
    ['zillow-search-state-missing', state => { delete state.categoryTotals.cat1; }],
    ['zillow-search-state-missing', state => { delete state.cat1.searchResults.listResults; }],
    ['zillow-listing-shape-mismatch', state => { delete state.cat1.searchResults.listResults[0].zpid; }]
  ];
  for (const [reason, change] of cases) {
    const { result } = await pageFor(({ url }) => searchPage(url, { rows: [{ ...home }], change })).invoke(SALE, args);
    assert.deepEqual([result.success, result.reason, result.data], [false, reason, undefined], change.toString());
  }
  // A search by map alone must not come back limited to a region.
  const limited = await answering({ change: state => { state.queryState.regionSelection = [{ regionId: 13271, regionType: 6 }]; } }).invoke(SALE, { map_bounds: mapBounds });
  assert.deepEqual([limited.result.reason, limited.result.data], ['zillow-region-mismatch', undefined]);
  // Every side of the area must be the one that was sent, or the region's own when no area was sent.
  for (const search of [{ region_id: 10221 }, { map_bounds: mapBounds }, { region_id: 10221, map_bounds: mapBounds }]) {
    for (const side of ['west', 'east', 'south', 'north']) {
      for (const shift of [0.01, -0.01]) {
        const { result } = await answering({ change: ({ queryState }) => {
          queryState.mapBounds = { ...queryState.mapBounds, [side]: queryState.mapBounds[side] + shift };
        } }).invoke(SALE, search);
        assert.deepEqual([result.reason, result.data], ['zillow-search-changed', undefined], JSON.stringify([search, side, shift]));
      }
    }
  }
  // The order, and the filter that apartments share with condos, are Zillow's choice when they were not sent.
  const chosen = await answering({ change: state => {
    Object.assign(state.queryState.filterState, { sortSelection: { value: 'mostrecentchange' }, isApartmentOrCondo: off });
  } }).invoke(SALE, { region_id: 10221 });
  assert.equal(chosen.result.success, true);
});

test('Zillow searches name a block, a redirect and an HTTP failure as what they are', async () => {
  for (const [fixture, reason] of [
    [{ status: 403, text: '<title>Access to this page has been denied</title>' }, 'zillow-verification-required'],
    [{ type: 'opaqueredirect' }, 'zillow-search-redirected'],
    [{ text: '<title>Zillow</title>' }, 'zillow-search-state-missing']
  ]) {
    const { result } = await pageFor(() => fixture).invoke(SALE, { region_id: 10221 });
    assert.deepEqual([result.code, result.reason], ['RECIPE_DOM_FALLBACK_PENDING', reason]);
  }
  for (const [status, code] of [[429, 'RECIPE_RATE_LIMITED'], [503, 'RECIPE_HTTP_5XX']]) {
    const { result } = await pageFor(() => ({ status })).invoke(SALE, { region_id: 10221 });
    assert.deepEqual([result.code, result.status], [code, status]);
  }
});

test('Zillow market overview counts three searches of one region', async () => {
  const totals = { '/homes/for_sale/': 4610, '/homes/for_rent/': 875, '/homes/recently_sold/': 0 };
  const respond = ({ url }) => searchPage(url, { total: totals[new URL(url).pathname] });
  const args = { region_id: 92636, region_type: 'zipcode' };
  const { result, requests } = await pageFor(respond).checkGuards(MARKET, args);
  assert.deepEqual(result.data, { for_sale_total: 4610, for_rent_total: 875, recently_sold_total: 0 });
  assert.deepEqual(requests.map(({ url }) => new URL(url).pathname), Object.keys(totals));
  assert.deepEqual(requests.map(({ url }) => { const { fr, rs } = sentSearch(url).filterState; return [fr, rs]; }), [[undefined, undefined], [on, undefined], [undefined, on]]);
  for (const { url } of requests) assert.deepEqual(sentSearch(url).regionSelection, [{ regionId: 92636, regionType: 7 }]);

  const partial = await pageFor((request, index) => index === 2 ? { status: 503 } : respond(request)).invoke(MARKET, args);
  assert.deepEqual([partial.result.success, partial.result.data], [false, undefined]);
});

test('Zillow reads send nothing for an invalid search', async () => {
  const cases = [
    [SALE, {}, 'zillow-region-or-map-bounds-required'],
    [SALE, { region_id: 0 }], [SALE, { region_id: -5 }], [SALE, { region_id: 5, region_type: 'planet' }], [SALE, { region_id: 5, region_type: 'constructor' }],
    [SALE, { region_id: 5, min_price: 2, max_price: 1 }], [RENT, { region_id: 5, max_price: -1 }], [SALE, { region_id: 5, min_beds: 4, max_beds: 2 }],
    [SALE, { map_bounds: { ...mapBounds, east: -99 } }], [SALE, { map_bounds: { ...mapBounds, north: 95 } }],
    [SALE, { map_bounds: { ...mapBounds, south: 30.3 } }], [SALE, { map_bounds: { ...mapBounds, west: -200 } }],
    [MARKET, { region_id: 0 }]
  ];
  for (const [slug, args, reason = 'zillow-invalid-search'] of cases) {
    const { result, requests } = await pageFor(() => undefined).invoke(slug, args);
    assert.deepEqual([result.code, result.reason], ['RECIPE_SCHEMA_INVALID', reason], JSON.stringify(args));
    assert.deepEqual(requests, []);
  }
});
