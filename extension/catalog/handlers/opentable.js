(function (global) {
  'use strict';

  // OpenTable has no public API for diners. The reads use the data that OpenTable puts into its
  // own pages, and the availability query that those pages send.

  var ORIGIN = 'https://www.opentable.com';
  var SERVICE = 'www.opentable.com';
  var INT_LIMIT = 9007199254740991;
  var FALLBACK_CODE = 'RECIPE_DOM_FALLBACK_PENDING';

  // OpenTable accepts this query only by its hash, and changes the hash every few months. A 409
  // can mean an old hash or a refusal by its bot protection, and the answer does not say which.
  var AVAILABILITY_HASH = '9d41be178447f0688ceebc509e9e1d8b68c48c02e37a6a5fe313a8231975a4a0';

  var RESERVATIONS_PAGE = { method: 'GET', origin: ORIGIN, path: '/user/dining-dashboard' };
  var RESTAURANT_PAGE = { method: 'GET', origin: ORIGIN, path: '/restaurant/profile/*' };
  var SEARCH_PAGE = { method: 'GET', origin: ORIGIN, path: '/s' };
  var AVAILABILITY_QUERY = {
    method: 'POST',
    origin: ORIGIN,
    path: '/dapi/fe/gql',
    query: { optype: ['query'], opname: ['RestaurantsAvailability'] },
    graphql: ['RestaurantsAvailability'],
    purpose: 'Reads the open times of restaurants. It selects, holds and books nothing.'
  };

  var SEARCH_PARAMS = schema({
    location: { type: 'string', minLength: 1, description: 'City, neighborhood, or restaurant name to search' },
    date: { type: 'string', description: 'Reservation date (YYYY-MM-DD)' },
    time: { type: 'string', description: 'Desired time (HH:MM, 24h)' },
    party_size: integerSchema('Number of diners', 1, INT_LIMIT)
  }, ['location']);

  var RESTAURANT_PARAMS = schema({
    restaurant_id: { type: 'string', minLength: 1, description: 'The restaurant ID to fetch' },
    date: { type: 'string', description: 'Reservation date (YYYY-MM-DD) for live availability' },
    party_size: integerSchema('Party size for live availability', 1, INT_LIMIT)
  }, ['restaurant_id']);

  var RESERVATIONS_PARAMS = schema({
    status: {
      type: 'string',
      enum: ['upcoming', 'completed', 'cancelled'],
      description: 'Filter reservations by status'
    },
    limit: integerSchema('Maximum number of reservations to return', 1, 50)
  }, []);

  var RESERVE_PARAMS = schema({
    restaurant_id: { type: 'string', minLength: 1, description: 'The restaurant to reserve at' },
    date: { type: 'string', minLength: 1, description: 'Reservation date (YYYY-MM-DD)' },
    time: { type: 'string', minLength: 1, description: 'Reservation time (HH:MM, 24h)' },
    party_size: integerSchema('Number of diners', 1, INT_LIMIT)
  }, ['restaurant_id', 'date', 'time', 'party_size']);

  var CANCEL_PARAMS = schema({
    reservation_id: { type: 'string', minLength: 1, description: 'The reservation ID to cancel' },
    reason: { type: 'string', description: 'Optional cancellation reason' }
  }, ['reservation_id']);

  function schema(properties, required) {
    var out = {
      type: 'object',
      properties: properties || {},
      additionalProperties: false
    };
    if (required && required.length) { out.required = required; }
    return out;
  }

  function integerSchema(description, min, max) {
    return {
      type: 'integer',
      minimum: min === undefined ? -INT_LIMIT : min,
      maximum: max === undefined ? INT_LIMIT : max,
      description: description
    };
  }

  function typedRecipeError(code, extra) {
    var out = { success: false, code: code, errorCode: code, error: code };
    if (extra) {
      for (var k in extra) {
        if (Object.prototype.hasOwnProperty.call(extra, k)) { out[k] = extra[k]; }
      }
    }
    return out;
  }

  function fallback(slug, reason) {
    return typedRecipeError(FALLBACK_CODE, {
      slug: slug,
      reason: reason || 'opentable-api-shape-mismatch',
      fellBackToDom: true
    });
  }

  // Runs in the selected tab, so it cannot use anything declared outside it.
  async function readOpenTableInPage(request) {
    var kit = FsbPageKit.open(request);

    // Every OpenTable page carries its data as JSON in one script element.
    function pageData(doc) {
      var script = doc.querySelector('#primary-window-vars');
      return (script && kit.parseJson(script.textContent)?.windowVariables) || {};
    }

    async function openPage(path) {
      var response = await kit.fetchText(path, { headers: { Accept: 'text/html' } });
      if (!response.success) { return response; }
      var data = pageData(new DOMParser().parseFromString(response.text, 'text/html'));
      // Without the data, the answer is an error page or a check that asks for a person.
      return kit.isObject(data.__INITIAL_STATE__)
        ? { success: true, status: response.status, state: data.__INITIAL_STATE__, csrfToken: data.__CSRF_TOKEN__ }
        : kit.failure('opentable-page-data-missing');
    }

    var page = await openPage(request.path);
    if (page.status === 403) { return kit.failure('opentable-verification-required'); }

    if (request.view === 'reservations') {
      // A signed-out visitor is sent to the sign-in page.
      var profile = page.success && page.state.authentication?.isAuthenticated === true && page.state.header?.userProfile;
      if (page.redirected || (page.success && !profile)) { return kit.failure('opentable-signed-out', 'RECIPE_LOGGED_OUT'); }
      if (!page.success) { return page; }
      // The browser has one OpenTable sign-in, so only a tab opened before a change of account can
      // show another one. Search pages add the account later by script and name none here.
      var shown = pageData(document).__INITIAL_STATE__?.header?.userProfile;
      if (shown && (!shown.gpid || shown.gpid !== profile.gpid)) { return kit.failure('opentable-account-mismatch'); }

      var dashboard = page.state.diningDashboard;
      if (dashboard?.hasError !== false || !Array.isArray(dashboard.upcomingReservations)
          || !Array.isArray(dashboard.pastReservations)) {
        return kit.failure('opentable-reservations-unavailable');
      }
      var entries = dashboard.upcomingReservations.map(function (item) { return [item, 'upcoming']; })
        .concat(dashboard.pastReservations.map(function (item) { return [item, 'completed']; }));
      if (entries.some(function (entry) {
        // Without its state, a cancelled reservation would count as an active one.
        return !Number.isInteger(entry[0].confirmationNumber) || !entry[0].restaurantName
          || typeof entry[0].reservationState !== 'string' || !entry[0].reservationState
          || !/^\d{4}-\d\d-\d\dT\d\d:\d\d/.test(entry[0].dateTime);
      })) {
        return kit.failure('opentable-reservation-shape-mismatch');
      }
      return { success: true, status: page.status, data: {
        more_past: !!dashboard.nextPastReservationsUrl,
        reservations: entries.map(function (entry) {
          var state = entry[0].reservationState;
          return {
            id: String(entry[0].confirmationNumber),
            status: /cancel/i.test(state) ? 'cancelled' : /no[\s_-]?show/i.test(state) ? 'no_show' : entry[1],
            opentable_status: state,
            restaurant_id: String(entry[0].restaurantId || ''),
            restaurant_name: entry[0].restaurantName,
            date: entry[0].dateTime.slice(0, 10),
            time: entry[0].dateTime.slice(11, 16),
            party_size: entry[0].partySize
          };
        })
      } };
    }

    var search = request.view === 'search';
    if (page.redirected) { return kit.failure('opentable-page-redirected'); }
    if (!search && (page.status === 404 || page.status === 410)) { return kit.failure('opentable-restaurant-unavailable'); }
    if (!page.success) { return page; }
    var results = page.state.multiSearch;
    var found = search ? results?.restaurants : [page.state.restaurantProfile?.restaurant];
    if (search && (!Array.isArray(found) || results.isServerError === true || !Number.isInteger(results.totalRestaurantCount))) {
      return kit.failure('opentable-search-unavailable');
    }
    if (found.some(function (item) { return !Number.isInteger(item?.restaurantId) || !item.name; })) {
      return kit.failure('opentable-restaurant-shape-mismatch');
    }
    if (!search && String(found[0].restaurantId) !== request.restaurantId) { return kit.failure('opentable-restaurant-id-mismatch'); }

    function plainText(html) {
      var text = String(html || '').replace(/\s*<br\s*\/?>\s*/gi, '\n');
      return new DOMParser().parseFromString(text, 'text/html').body.textContent.trim();
    }

    function restaurant(item) {
      var address = item.address || {};
      var reviews = item.statistics?.reviews;
      return {
        id: String(item.restaurantId),
        name: item.name,
        url: request.origin + '/restaurant/profile/' + item.restaurantId,
        description: plainText(item.description),
        cuisine: item.primaryCuisine?.name || '',
        price_range: item.priceBand?.name || '',
        neighborhood: item.neighborhood?.name || '',
        address: [address.line1, address.line2, address.city, address.state, address.postCode].filter(Boolean).join(', '),
        phone: item.contactInformation?.formattedPhoneNumber || '',
        rating: reviews?.ratings?.overall?.rating ?? null,
        review_count: reviews?.allTimeTextReviewCount ?? null
      };
    }

    // OpenTable's own scripts drop an empty entry and read a missing list as an empty one.
    function present(list) { return (list || []).filter(Boolean); }

    // An item with several sizes has no price of its own.
    function menuItem(item) {
      return {
        name: item.title,
        description: item.description || '',
        price: item.price || null,
        options: present(item.variationGroups).flatMap(function (group) { return present(group.items); }).map(function (option) {
          return { name: option.title, price: option.price || null };
        })
      };
    }

    function menu(value) {
      return {
        name: value.title,
        description: value.description || '',
        currency_code: value.currency?.code || '',
        sections: present(value.sections).map(function (section) {
          return { name: section.title, description: section.description || '', items: present(section.items).map(menuItem) };
        })
      };
    }

    // One query covers at most 20 restaurants.
    var ids = found.slice(0, 20).map(function (item) { return item.restaurantId; });
    var defaults = page.state.availability || {};
    var pageDate = String(defaults.availabilityDate || '').slice(0, 10);
    var availability = {
      checked: false,
      reason: null,
      date: request.date || pageDate,
      // Late in the evening the page starts at the next possible time, such as 23:30. That suits only its own date.
      time: request.time || (request.date && request.date !== pageDate ? '19:00' : String(defaults.availabilityTime || '').slice(11, 16)),
      party_size: request.partySize || defaults.availabilityPartySize || null,
      // OpenTable can return only the few open times closest to the requested one.
      may_omit_times: true
    };
    var times = {};

    // The details stay useful when OpenTable refuses this query, so a refusal is reported beside them.
    async function readTimes() {
      if (!ids.length) { return 'opentable-no-results'; }
      if (!availability.date || !availability.time || !availability.party_size) { return 'opentable-availability-defaults-missing'; }
      // A search page can come without the token that the query needs.
      var csrfToken = page.csrfToken || (search && (await openPage('/restaurant/profile/' + ids[0])).csrfToken);
      if (!csrfToken) { return 'opentable-availability-token-missing'; }
      // For one restaurant, ask as OpenTable's full list does: from 00:00 to 23:55, and for all 96 quarter-hours
      // of the day. A client that sends only the minutes gets about five times.
      var minutes = availability.time.slice(0, 2) * 60 + Number(availability.time.slice(3));
      var quarters = Math.floor(minutes / 15);
      var range = search ? { backwardMinutes: 150, forwardMinutes: 150 } : {
        backwardMinutes: minutes, forwardMinutes: 1435 - minutes, backwardTimeslots: quarters, forwardTimeslots: 96 - quarters
      };
      var response = await kit.fetchJson('/dapi/fe/gql?optype=query&opname=RestaurantsAvailability', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-csrf-token': csrfToken,
          'ot-page-group': search ? 'search' : 'rest-profile',
          'ot-page-type': search ? 'multi-search' : 'restprofilepage'
        },
        body: JSON.stringify({
          operationName: 'RestaurantsAvailability',
          variables: Object.assign({
            restaurantIds: ids, date: availability.date, time: availability.time, partySize: availability.party_size,
            // OpenTable's pages choose the database by the data centre that served them.
            databaseRegion: page.state.domain?.otEnv === 'prod-rs' ? 'EU' : 'NA',
            onlyPop: false, forwardDays: 0, requireTimes: false, requireTypes: ['Standard', 'Experience'],
            privilegedAccess: [], includeAvailableSpaces: false, restaurantAvailabilityTokens: [], loyaltyRedemptionTiers: []
          }, range),
          extensions: { persistedQuery: { version: 1, sha256Hash: request.availabilityHash } }
        })
      });
      if (response.status >= 400) { return 'opentable-availability-http-' + response.status; }
      if (!response.success) { return response.reason || 'opentable-availability-redirected'; }
      var rows = response.data?.data?.availability;
      if (response.data?.errors || !Array.isArray(rows)) { return 'opentable-availability-error'; }

      // Slot times are minutes before or after the requested time.
      var start = Date.parse(availability.date + 'T' + availability.time + 'Z');
      rows.forEach(function (row) {
        var day = present(row?.availabilityDays).find(function (value) { return value.dayOffset === 0; });
        var open = day?.slots?.filter(function (slot) { return slot?.isAvailable === true; });
        if (!open?.every(function (slot) { return Number.isInteger(slot.timeOffsetMinutes); })) { return; }
        times[row.restaurantId] = {
          slots: open.map(function (slot) {
            var at = new Date(start + slot.timeOffsetMinutes * 60000).toISOString();
            return { date: at.slice(0, 10), time: at.slice(11, 16), type: slot.type || '', seating: slot.attributes || [] };
          }),
          no_slots_reasons: day.noTimesReasons || []
        };
      });
      if (!ids.some(function (id) { return times[id]; })) { return 'opentable-availability-no-answer'; }
      availability.checked = true;
      return null;
    }
    availability.reason = await readTimes();

    // An empty list means that OpenTable found no open time. null means that the times are unknown.
    var restaurants = found.map(function (item, index) {
      return Object.assign(restaurant(item), times[item.restaurantId] || { slots: null, no_slots_reasons: [
        index < ids.length ? availability.reason || 'opentable-availability-no-answer' : 'opentable-availability-not-checked'
      ] });
    });
    if (search) {
      return { success: true, status: page.status, data: {
        area: results.metro?.name || '',
        restaurants: restaurants,
        total_results: results.totalRestaurantCount,
        truncated: results.totalRestaurantCount > restaurants.length,
        availability: availability
      } };
    }

    var item = found[0];
    var features = item.features || {};
    var menus = page.state.restaurantProfile.menus;
    return { success: true, status: page.status, data: {
      restaurant: Object.assign(restaurants[0], {
        cuisines: (item.cuisines || []).map(function (cuisine) { return cuisine.name; }),
        hours: plainText(item.hoursOfOperation),
        dining_style: item.diningStyle || '',
        dress_code: item.dressCode || '',
        parking: plainText(item.parkingDetails),
        website: item.website || '',
        // OpenTable's own rule. A listing only describes the restaurant, metro 58 is for restaurants that take
        // reservations only on their own website, and state 1 is an active restaurant.
        bookable: item.type !== 'Listing' && item.metro?.metroId !== 58 && item.stateId === 1
          && !features.networkNonBookable && !(features.waitlistV2Only && features.waitlistV2Enabled),
        permanently_closed: features.permanentlyClosed === true,
        max_party_size: features.reservationMaxPartySize ?? null,
        max_advance_days: item.maxAdvanceDays ?? null,
        menus: present(menus?.menuData).map(menu),
        menu_url: menus?.menuInfo?.url || ''
      }),
      availability: availability
    } };
  }

  function isDate(value) {
    var date = new Date(value + 'T00:00:00Z');
    return /^\d{4}-\d\d-\d\d$/.test(value) && !isNaN(date) && date.toISOString().slice(0, 10) === value;
  }

  async function listReservations(args, ctx) {
    var result = await ctx.runInPage(readOpenTableInPage, { view: 'reservations', path: RESERVATIONS_PAGE.path });
    if (!result.success) { return result; }
    var matches = result.data.reservations.filter(function (item) { return !args.status || item.status === args.status; });
    var reservations = matches.slice(0, args.limit);
    return { success: true, status: result.status, data: {
      reservations: reservations,
      // OpenTable puts only the latest past reservations on this page.
      truncated: matches.length > reservations.length || (args.status !== 'upcoming' && result.data.more_past)
    } };
  }

  async function getRestaurant(args, ctx) {
    if (!/^[1-9]\d{0,9}$/.test(args.restaurant_id) || (args.date !== undefined && !isDate(args.date))) {
      return ctx.failure('opentable-invalid-restaurant-request', 'RECIPE_SCHEMA_INVALID');
    }
    return ctx.runInPage(readOpenTableInPage, {
      view: 'restaurant', path: '/restaurant/profile/' + args.restaurant_id, restaurantId: args.restaurant_id,
      date: args.date, partySize: args.party_size, availabilityHash: AVAILABILITY_HASH
    });
  }

  async function searchRestaurants(args, ctx) {
    var term = args.location.replace(/\s+/g, ' ').trim();
    if (!term || (args.date !== undefined && !isDate(args.date))
        || (args.time !== undefined && !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(args.time))) {
      return ctx.failure('opentable-invalid-search', 'RECIPE_SCHEMA_INVALID');
    }
    var query = new URLSearchParams({ term: term });
    if (args.party_size) { query.set('covers', String(args.party_size)); }
    // OpenTable takes the date and time as one value. Its own pages normally start at 19:00.
    if (args.date) { query.set('dateTime', args.date + 'T' + (args.time || '19:00') + ':00'); }
    return ctx.runInPage(readOpenTableInPage, {
      view: 'search', path: SEARCH_PAGE.path + '?' + query,
      date: args.date, time: args.time, partySize: args.party_size, availabilityHash: AVAILABILITY_HASH
    });
  }

  function pageRead(action, params, requests, execute) {
    return {
      tier: 'T1a',
      origin: ORIGIN,
      sideEffectClass: 'read',
      params: params,
      boundRead: { requests: requests, execute: execute },
      handle: function (args, ctx) {
        return ctx.executeBoundPageRead({ origin: ctx.origin, namespace: 'opentable', action: action, args: args || {} }, ctx.tabId);
      }
    };
  }

  function guarded(slug, sideEffectClass, params) {
    return {
      tier: 'T1a',
      origin: ORIGIN,
      sideEffectClass: sideEffectClass,
      params: params,
      async handle() {
        return fallback(slug, 'opentable-mutation-uat-required');
      }
    };
  }

  var handlers = {
    'opentable.search_restaurants': pageRead('search_restaurants', SEARCH_PARAMS,
      [SEARCH_PAGE, RESTAURANT_PAGE, AVAILABILITY_QUERY], searchRestaurants),
    'opentable.get_restaurant': pageRead('get_restaurant', RESTAURANT_PARAMS,
      [RESTAURANT_PAGE, AVAILABILITY_QUERY], getRestaurant),
    'opentable.list_reservations': pageRead('list_reservations', RESERVATIONS_PARAMS, [RESERVATIONS_PAGE], listReservations),
    'opentable.reserve_table': guarded('opentable.reserve_table', 'write', RESERVE_PARAMS),
    'opentable.cancel_reservation': guarded('opentable.cancel_reservation', 'destructive', CANCEL_PARAMS)
  };

  if (typeof FsbCapabilityCatalog !== 'undefined' && FsbCapabilityCatalog
      && typeof FsbCapabilityCatalog.registerHandler === 'function') {
    for (var slug in handlers) {
      if (Object.prototype.hasOwnProperty.call(handlers, slug)) {
        FsbCapabilityCatalog.registerHandler(slug, {
          tier: 'T1a',
          handler: handlers[slug],
          origin: handlers[slug].origin,
          params: handlers[slug].params,
          descriptor: {
            slug: slug,
            service: SERVICE,
            sideEffectClass: handlers[slug].sideEffectClass,
            params: handlers[slug].params
          }
        });
      }
    }
  }

  global.FsbHandlerOpentable = handlers;
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = handlers;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this);
