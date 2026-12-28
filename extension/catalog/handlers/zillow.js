(function (global) {
  'use strict';

  /**
   * Zillow listing reads.
   *
   * Zillow's search pages are public. A page takes its whole search from the searchQueryState
   * parameter and carries the results as JSON, so each read loads the page a person would open.
   * Account, saved-home, autocomplete and address-resolution reads have no handler here.
   */

  var ZILLOW_ORIGIN = 'https://www.zillow.com';
  var ZILLOW_SERVICE = 'zillow.com';
  var INT_LIMIT = 9007199254740991;

  var REGION_TYPE_MAP = {
    city: 6,
    county: 4,
    zipcode: 7,
    neighborhood: 8,
    state: 2,
    address: 0
  };

  // Zillow writes these short names in its addresses and answers with the long ones. Filters
  // that are not listed here have one name.
  var URL_FILTER_NAMES = {
    sortSelection: 'sort',
    monthlyPayment: 'mp',
    isForSaleByAgent: 'fsba',
    isForSaleByOwner: 'fsbo',
    isNewConstruction: 'nc',
    isComingSoon: 'cmsn',
    isAuction: 'auc',
    isForSaleForeclosure: 'fore',
    isForRent: 'fr',
    isRecentlySold: 'rs',
    isOpenHousesOnly: 'open',
    isSingleFamily: 'sf',
    isCondo: 'con',
    isTownhouse: 'tow',
    isMultiFamily: 'mf',
    isLotLand: 'land',
    isManufactured: 'manu',
    isApartment: 'apa',
    isApartmentOrCondo: 'apco'
  };

  var SALE_FILTERS = ['isForSaleByAgent', 'isForSaleByOwner', 'isNewConstruction', 'isComingSoon', 'isAuction', 'isForSaleForeclosure'];

  var HOME_FILTERS = {
    single_family: 'isSingleFamily',
    condo: 'isCondo',
    townhouse: 'isTownhouse',
    multi_family: 'isMultiFamily',
    lot_land: 'isLotLand',
    manufactured: 'isManufactured'
  };

  // Zillow orders rentals by monthly payment. Its price orders are for sales.
  var RENT_SORTS = { pricea: 'paymenta', priced: 'paymentd' };

  var SEARCHES = {
    search_for_sale: { path: '/homes/for_sale/', filters: {} },
    search_by_owner: { path: '/homes/for_sale/', filters: onlySaleFilter('isForSaleByOwner') },
    search_new_construction: { path: '/homes/for_sale/', filters: onlySaleFilter('isNewConstruction') },
    search_foreclosures: { path: '/homes/for_sale/', filters: onlySaleFilter('isForSaleForeclosure') },
    search_open_houses: { path: '/homes/for_sale/', filters: { isOpenHousesOnly: { value: true } } },
    search_for_rent: { path: '/homes/for_rent/', filters: Object.assign(onlySaleFilter(), { isForRent: { value: true } }) },
    search_recently_sold: { path: '/homes/recently_sold/', filters: Object.assign(onlySaleFilter(), { isRecentlySold: { value: true } }) }
  };

  var MARKET_TOTALS = {
    for_sale_total: 'search_for_sale',
    for_rent_total: 'search_for_rent',
    recently_sold_total: 'search_recently_sold'
  };

  var MAP_BOUNDS_SCHEMA = withProps({
    west: { type: 'number', description: 'Western longitude' },
    east: { type: 'number', description: 'Eastern longitude' },
    south: { type: 'number', description: 'Southern latitude' },
    north: { type: 'number', description: 'Northern latitude' }
  }, ['west', 'east', 'south', 'north']);

  var SEARCH_PARAMS = withProps({
    region_id: integerSchema('Zillow region ID from search_locations'),
    region_type: { type: 'string', description: 'Region type: city, county, zipcode, neighborhood, state, or address' },
    map_bounds: MAP_BOUNDS_SCHEMA,
    min_price: { type: 'number', description: 'Minimum price in dollars' },
    max_price: { type: 'number', description: 'Maximum price in dollars' },
    min_beds: integerSchema('Minimum bedrooms'),
    max_beds: integerSchema('Maximum bedrooms'),
    min_baths: integerSchema('Minimum bathrooms'),
    min_sqft: { type: 'number', description: 'Minimum square footage' },
    max_sqft: { type: 'number', description: 'Maximum square footage' },
    home_type: {
      type: 'string',
      enum: ['single_family', 'condo', 'townhouse', 'multi_family', 'lot_land', 'manufactured'],
      description: 'Property type filter'
    },
    sort: {
      type: 'string',
      enum: ['globalrelevanceex', 'days', 'pricea', 'priced', 'zest', 'zesta', 'size', 'lot', 'beds', 'baths'],
      description: 'Sort order'
    },
    page: integerSchema('Page number', 1)
  });

  var MARKET_PARAMS = withProps({
    region_id: integerSchema('Zillow region ID from search_locations'),
    region_type: { type: 'string', description: 'Region type: city, county, zipcode, neighborhood, state, or address' }
  }, ['region_id']);

  function integerSchema(description, min, max) {
    return {
      type: 'integer',
      minimum: min === undefined ? -INT_LIMIT : min,
      maximum: max === undefined ? INT_LIMIT : max,
      description: description
    };
  }

  function withProps(properties, required) {
    return {
      type: 'object',
      properties: properties,
      required: required || [],
      additionalProperties: false
    };
  }

  // Every sale filter is on by default, so a search for one kind turns the others off.
  function onlySaleFilter(kept) {
    return Object.fromEntries(SALE_FILTERS.map(function (name) { return [name, { value: name === kept }]; }));
  }

  // Returns null when the arguments do not describe a search.
  function searchState(args, action) {
    var filters = Object.assign({}, SEARCHES[action].filters);
    var isRent = action === 'search_for_rent';
    if (args.sort) { filters.sortSelection = { value: isRent && RENT_SORTS[args.sort] || args.sort }; }
    if (args.home_type) {
      Object.values(HOME_FILTERS).concat('isApartment').forEach(function (name) {
        filters[name] = { value: name === HOME_FILTERS[args.home_type] };
      });
      // Apartments and condos also share a filter, which is off only when both of them are off.
      if (args.home_type !== 'condo') { filters.isApartmentOrCondo = { value: false }; }
    }

    // Zillow filters rent by monthly payment. Its price filter is for sales.
    var ranges = [
      [isRent ? 'monthlyPayment' : 'price', args.min_price, args.max_price],
      ['beds', args.min_beds, args.max_beds],
      ['baths', args.min_baths, undefined],
      ['sqft', args.min_sqft, args.max_sqft]
    ];
    if (ranges.some(function (range) { return range[1] < 0 || range[2] < 0 || range[1] > range[2]; })) { return null; }
    ranges.forEach(function (range) {
      if (range[1] !== undefined || range[2] !== undefined) {
        filters[range[0]] = { min: range[1] ?? null, max: range[2] ?? null };
      }
    });

    var state = { isMapVisible: true, isListVisible: true, filterState: filters };
    if (args.page > 1) { state.pagination = { currentPage: args.page }; }
    if (args.region_id !== undefined) {
      var regionType = args.region_type || 'city';
      if (args.region_id < 1 || !Object.hasOwn(REGION_TYPE_MAP, regionType)) { return null; }
      state.regionSelection = [{ regionId: args.region_id, regionType: REGION_TYPE_MAP[regionType] }];
    }
    var bounds = args.map_bounds;
    if (bounds) {
      if (!(bounds.west >= -180 && bounds.west < bounds.east && bounds.east <= 180
          && bounds.south >= -90 && bounds.south < bounds.north && bounds.north <= 90)) { return null; }
      state.mapBounds = { west: bounds.west, east: bounds.east, south: bounds.south, north: bounds.north };
    }
    return state;
  }

  function searchUrl(state, action) {
    var filters = Object.fromEntries(Object.entries(state.filterState).map(function (entry) {
      return [URL_FILTER_NAMES[entry[0]] || entry[0], entry[1]];
    }));
    return SEARCHES[action].path + '?searchQueryState='
      + encodeURIComponent(JSON.stringify(Object.assign({}, state, { filterState: filters })));
  }

  // Runs in the selected tab, so it cannot use anything declared outside it. The page also holds
  // the account's name, email and phone number, which stay there.
  async function readSearchInPage(request) {
    var kit = FsbPageKit.open(request);
    var wanted = request.state;
    var page = await kit.fetchText(request.url, { headers: { Accept: 'text/html' } });
    // The search is public, so neither answer means that the user is signed out.
    if (page.redirected) { return kit.failure('zillow-search-redirected'); }
    if (page.status === 403) { return kit.failure('zillow-verification-required'); }
    if (!page.success) { return page; }

    var script = new DOMParser().parseFromString(page.text, 'text/html').getElementById('__NEXT_DATA__');
    var found = kit.parseJson(script?.textContent)?.props?.pageProps?.searchPageState;
    var category = found?.cat1 ? 'cat1' : 'cat2';
    var rows = found?.[category]?.searchResults?.listResults;
    var totalPages = found?.[category]?.searchList?.totalPages;
    var total = found?.categoryTotals?.[category]?.totalResultCount;
    var answered = found?.queryState;
    if (!Array.isArray(rows) || !Number.isInteger(total) || !Number.isInteger(totalPages)
        || !kit.isObject(answered?.filterState) || !kit.isObject(found.defaultFilterState)) {
      return kit.failure('zillow-search-state-missing');
    }

    var pageNumber = wanted.pagination ? wanted.pagination.currentPage : 1;
    if (pageNumber > 1 && pageNumber > totalPages) { return kit.failure('zillow-page-out-of-range'); }

    // The page must report the region that was sent and no other. regionInfo shows that Zillow knows it.
    var region = wanted.regionSelection?.[0];
    var reported = answered.regionSelection || [];
    function isRegion(item) { return item.regionId === region.regionId && item.regionType === region.regionType; }
    var sameRegion = region
      ? reported.length === 1 && isRegion(reported[0]) && (found.regionState?.regionInfo || []).some(isRegion)
      : !reported.length;
    if (!sameRegion) { return kit.failure('zillow-region-mismatch'); }

    // Zillow drops a filter it does not understand and answers with every home, so the search it
    // reports must be the one that was sent. It leaves out a filter that has the default value,
    // and it can choose the order and the shared apartment and condo filter itself.
    var expected = Object.assign({}, found.defaultFilterState, wanted.filterState);
    var applied = Object.assign({}, found.defaultFilterState, answered.filterState);
    var sameFilters = Object.keys(Object.assign({}, expected, applied)).every(function (name) {
      if (!wanted.filterState[name] && (name === 'sortSelection' || name === 'isApartmentOrCondo')) { return true; }
      return ['value', 'min', 'max'].every(function (key) { return (applied[name]?.[key] ?? null) === (expected[name]?.[key] ?? null); });
    });
    // For a region without map bounds, Zillow searches the bounds of the region.
    var bounds = wanted.mapBounds || found.regionState?.regionBounds;
    var sameBounds = ['west', 'east', 'south', 'north'].every(function (side) {
      return Math.abs(answered.mapBounds?.[side] - bounds?.[side]) < 1e-6;
    });
    if (!sameFilters || !sameBounds || (answered.pagination?.currentPage || 1) !== pageNumber) {
      return kit.failure('zillow-search-changed');
    }

    // Zillow has counted agent listings and other listings apart. One list then misses homes.
    var otherTotal = found.categoryTotals[category === 'cat1' ? 'cat2' : 'cat1']?.totalResultCount;
    if (otherTotal && otherTotal !== total) { return kit.failure('zillow-results-split'); }
    if (rows.some(function (row) { return !row?.zpid; })) { return kit.failure('zillow-listing-shape-mismatch'); }

    function num(value) {
      var n = Number(value);
      return Number.isFinite(n) ? n : 0;
    }

    // The unit types of an apartment building each have a starting price such as "$1,700+".
    function startingPrice(unit) { return Number(String(unit.price).replace(/[$,+]/g, '')) || Infinity; }

    function listing(row) {
      var home = row.hdpData?.homeInfo || {};
      var position = row.latLong || home;
      // The cheapest unit type stands for the building. It is not always the first one.
      var unit = (row.units || []).sort(function (a, b) { return startingPrice(a) - startingPrice(b); })[0] || {};
      return {
        zpid: String(row.zpid),
        address: row.address || '',
        street: row.addressStreet || home.streetAddress || '',
        city: row.addressCity || home.city || '',
        state: row.addressState || home.state || '',
        zipcode: row.addressZipcode || home.zipcode || '',
        price: row.price || row.soldPrice || unit.price || '',
        price_raw: num(row.unformattedPrice || home.price || startingPrice(unit)),
        beds: num(row.beds || home.bedrooms || unit.beds),
        baths: num(row.baths || home.bathrooms),
        sqft: num(row.area || home.livingArea),
        status: row.statusType || home.homeStatus || '',
        status_text: row.statusText || '',
        home_type: home.homeType || '',
        days_on_zillow: num(home.daysOnZillow),
        date_sold: home.dateSold ? new Date(home.dateSold).toISOString().slice(0, 10) : '',
        zestimate: num(row.zestimate || home.zestimate),
        rent_zestimate: num(home.rentZestimate),
        tax_assessed_value: num(home.taxAssessedValue),
        latitude: num(position.latitude),
        longitude: num(position.longitude),
        image_url: row.imgSrc || '',
        detail_url: row.detailUrl ? new URL(row.detailUrl, request.origin).href : '',
        has_3d_model: !!row.has3DModel
      };
    }

    return { success: true, status: page.status,
      data: { total: total, page: pageNumber, total_pages: totalPages, listings: rows.map(listing) } };
  }

  async function runSearch(args, ctx, action) {
    if (args.region_id === undefined && !args.map_bounds) {
      return ctx.failure('zillow-region-or-map-bounds-required', 'RECIPE_SCHEMA_INVALID');
    }
    var state = searchState(args, action);
    if (!state) { return ctx.failure('zillow-invalid-search', 'RECIPE_SCHEMA_INVALID'); }
    return ctx.runInPage(readSearchInPage, { url: searchUrl(state, action), state: state });
  }

  async function readMarketOverview(args, ctx) {
    var totals = {};
    for (var name of Object.keys(MARKET_TOTALS)) {
      var result = await runSearch(args, ctx, MARKET_TOTALS[name]);
      if (!result.success) { return result; }
      totals[name] = result.data.total;
    }
    return { success: true, status: result.status, data: totals };
  }

  // searches: the entries of SEARCHES whose pages the read loads.
  function pageRead(action, params, searches, execute) {
    return {
      tier: 'T1a',
      origin: ZILLOW_ORIGIN,
      sideEffectClass: 'read',
      params: params,
      boundRead: {
        requests: searches.map(function (name) { return { method: 'GET', origin: ZILLOW_ORIGIN, path: SEARCHES[name].path }; }),
        exampleArgs: [{ region_id: 1 }].concat(params.properties.map_bounds ? { map_bounds: { west: -1, east: 1, south: -1, north: 1 } } : []),
        execute: execute
      },
      handle: function (args, ctx) {
        return ctx.executeBoundPageRead({
          origin: ctx.origin, namespace: 'zillow', action: action, args: args || {}
        }, ctx.tabId);
      }
    };
  }

  var handlers = {
    'zillow.get_market_overview': pageRead('get_market_overview', MARKET_PARAMS, Object.values(MARKET_TOTALS), readMarketOverview)
  };
  Object.keys(SEARCHES).forEach(function (action) {
    handlers['zillow.' + action] = pageRead(action, SEARCH_PARAMS, [action], function (args, ctx) {
      return runSearch(args, ctx, action);
    });
  });

  if (typeof FsbCapabilityCatalog !== 'undefined' && FsbCapabilityCatalog
      && typeof FsbCapabilityCatalog.registerHandler === 'function') {
    for (var slug in handlers) {
      if (Object.prototype.hasOwnProperty.call(handlers, slug)) {
        FsbCapabilityCatalog.registerHandler(slug, {
          tier: 'T1a',
          handler: handlers[slug],
          origin: handlers[slug].origin,
          params: handlers[slug].params,
          descriptor: { slug: slug, service: ZILLOW_SERVICE, sideEffectClass: handlers[slug].sideEffectClass, params: handlers[slug].params }
        });
      }
    }
  }

  global.FsbHandlerZillow = handlers;
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = handlers;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this);
