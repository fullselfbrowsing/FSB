(function (global) {
  'use strict';

  // StubHub reads. The search and event pages are public and embed their data as JSON in
  // script#index-data, which StubHub's own scripts read. Each read requests that page from the selected tab.
  // A bot check answers with 202, 403 or 405 instead of the page, and the user has to pass it in the tab.

  var STUBHUB_ORIGIN = 'https://www.stubhub.com';
  var STUBHUB_SERVICE = 'www.stubhub.com';
  var INT_LIMIT = 9007199254740991;
  // The names come from StubHub's scripts. They do not name 1, which its pages use for an event without a change.
  var EVENT_STATES = {
    1: 'scheduled', 2: 'postponed', 3: 'cancelled', 4: 'rescheduled', 5: 'relocated', 6: 'relocated_and_rescheduled',
    9: 'duplicate', 10: 'does_not_exist'
  };

  var SEARCH_PARAMS = schema({
    keyword: { type: 'string', minLength: 1, description: 'Artist, team, event, or venue to search for' },
    city: { type: 'string', description: 'City to filter events by' },
    start_date: { type: 'string', description: 'Earliest event date (YYYY-MM-DD)' },
    end_date: { type: 'string', description: 'Latest event date (YYYY-MM-DD)' }
  }, ['keyword']);

  var LISTING_PARAMS = schema({
    listing_id: { type: 'string', minLength: 1, description: 'The listing ID to fetch' }
  }, ['listing_id']);

  var ORDERS_PARAMS = schema({
    status: {
      description: 'Filter orders by status',
      type: 'string',
      enum: ['upcoming', 'past', 'cancelled']
    },
    limit: integerSchema('Maximum number of orders to return', 1, 50)
  }, []);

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

  function fallback(slug, reason) {
    var code = 'RECIPE_DOM_FALLBACK_PENDING';
    return { success: false, code: code, errorCode: code, error: code, slug: slug, reason: reason, fellBackToDom: true };
  }

  async function searchEventsInPage(request) {
    var kit = globalThis.FsbPageKit.open(request);
    var args = kit.args;
    var response = await kit.fetchText(request.path, { headers: { Accept: 'text/html' } });
    if ([202, 403, 405].includes(response.status)) { return kit.failure('stubhub-verification-required'); }
    if (!response.success) { return response; }
    var island = new DOMParser().parseFromString(response.text, 'text/html').getElementById('index-data');
    var index = island && kit.parseJson(island.textContent);
    // The search page shows its results from grid 0.
    var grid = index && index.eventGrids && index.eventGrids['0'];
    if (!grid || !Array.isArray(grid.items) || !Number.isInteger(grid.totalCount)
        || (!grid.items.length && grid.totalCount !== 0)) {
      return kit.failure('stubhub-search-shape-mismatch');
    }

    function text(value) { return typeof value === 'string' && value.trim() ? value.trim() : null; }
    function plain(value) {
      return value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().replace(/\s+/g, ' ').toLowerCase();
    }

    // StubHub stores the keyword with a second level of JSON escapes.
    var keyword = kit.parseJson('"' + index.searchKeyword + '"');
    if (typeof keyword !== 'string' || plain(keyword) !== plain(args.keyword)) { return kit.failure('stubhub-search-mismatch'); }

    var events = [];
    for (var item of grid.items) {
      if (!kit.isObject(item) || !Number.isSafeInteger(item.eventId) || !text(item.name)) {
        return kit.failure('stubhub-search-shape-mismatch');
      }
      var common = (item.eventMetadata && item.eventMetadata.common) || {};
      // The start is UTC. StubHub omits the venue's offset when it is zero.
      var start = Number.isFinite(common.eventStartDateTime)
        ? new Date(common.eventStartDateTime + Number(common.venueTimeZoneOffset || 0)).toISOString() : '';
      var date = start.slice(0, 10) || null;
      var location = text(item.formattedVenueLocation)
        || [item.venueCity, item.venueStateProvince, item.countryName].filter(text).join(', ') || null;
      if (date && ((args.start_date && date < args.start_date) || (args.end_date && date > args.end_date))) { continue; }
      var status = request.states[item.eventState] || null;
      // StubHub strikes out the date of a postponed event.
      var dateConfirmed = !!date && item.isDateConfirmed === true && status !== 'postponed';
      // The query of this link carries tracking values, so only its path is returned. A relocated event links to
      // its replacement, so the ID in the path can differ.
      var link = /^https:\/\/www\.stubhub\.com(\/[^?#]*\/event\/\d+\/?)(?:[?#]|$)/.exec(item.url);
      events.push({
        id: String(item.eventId),
        name: text(item.name),
        status: status,
        date: date,
        date_confirmed: dateConfirmed,
        time: dateConfirmed && item.isTimeConfirmed !== false && item.isMultidayEvent !== true ? start.slice(11, 16) : null,
        venue: text(item.venueName),
        city: text(item.venueCity),
        location: location,
        url: link ? request.origin + link[1] : null,
        // StubHub has sent this display price under both names.
        lowest_price: text(item.contextSensitiveFormattedMinPrice) || text(item.formattedMinPrice),
        has_tickets: item.hasActiveListings === true
      });
    }
    function inCity(name) {
      return events.filter(function (event) { return (plain(event.location || '') + ',').startsWith(name + ','); });
    }
    var city = plain(args.city || '').replace(/\s*,\s*/g, ', ');
    var exact = city ? inCity(city) : events;
    // StubHub writes "Las Vegas, NV, USA". For "Las Vegas, Nevada" only the city name can match.
    var matches = !exact.length && city.includes(',') ? inCity(city.split(',')[0]) : exact;
    var data = {
      events: matches,
      // StubHub counts every city and a wider range of dates than the caller asked for.
      total_count: city || args.start_date || args.end_date ? null : grid.totalCount,
      checked_count: grid.items.length,
      truncated: grid.totalCount > grid.items.length
    };
    // StubHub can write a city in another language, such as Wien for Vienna.
    if (city && !exact.length) {
      data.checked_locations = Array.from(new Set(events.map(function (event) { return event.location; }).filter(Boolean)));
      // A city name alone can mean another place: Athens in Greece for "Athens, GA".
      if (matches.length) { data.city_region_matched = false; }
    }
    return { success: true, status: response.status, data: data };
  }

  async function getListingInPage(request) {
    var kit = globalThis.FsbPageKit.open(request);
    var response = await kit.fetchText(request.path, { headers: { Accept: 'text/html' } });
    if ([202, 403, 405].includes(response.status)) { return kit.failure('stubhub-verification-required'); }
    if (response.status === 404 || response.status === 410) { return kit.failure('stubhub-event-not-found'); }
    if (!response.success) { return response; }
    var island = new DOMParser().parseFromString(response.text, 'text/html').getElementById('index-data');
    var index = island && kit.parseJson(island.textContent);
    if (!index || !index.grid || !Array.isArray(index.grid.items)) { return kit.failure('stubhub-listing-shape-mismatch'); }
    if (String(index.eventId) !== request.eventId) { return kit.failure('stubhub-event-mismatch'); }

    // The page opens eventListing when its address names a listing. The grid holds only the first page.
    var item = [index.eventListing].concat(index.grid.items).find(function (entry) {
      return kit.isObject(entry) && String(entry.id) === kit.args.listing_id && String(entry.eventId) === request.eventId;
    });
    if (!item) {
      return kit.failure(index.requestedListingUnavailable === true ? 'stubhub-listing-unavailable' : 'stubhub-listing-not-on-event-page');
    }

    function text(value) { return typeof value === 'string' && value.trim() ? value.trim() : null; }
    if (!text(item.price)) { return kit.failure('stubhub-listing-shape-mismatch'); }
    // StubHub does not show the row and seats of these listings to buyers.
    var hidden = item.hideSeatAndRowInfo === true;
    var status = request.states[index.eventState] || null;
    var date = text(index.formattedLocalEventDateTime);
    var dateConfirmed = !!date && index.isDateConfirmed === true && status !== 'postponed';
    var timeConfirmed = dateConfirmed && index.isTimeConfirmed !== false && index.isDateTimeTba !== true;
    return { success: true, status: response.status, data: { listing: {
      id: kit.args.listing_id,
      price: text(item.price),
      price_amount: Number.isFinite(item.rawPrice) ? item.rawPrice : null,
      currency: text(item.buyerCurrencyCode),
      price_note: text((item.gridListingPriceAndFeeDisclosure || {}).message),
      section: text(item.section),
      row: hidden ? null : text(item.row),
      seat_from: hidden ? null : text(item.seatFrom),
      seat_to: hidden ? null : text(item.seatTo),
      quantity: Number.isInteger(item.availableTickets) ? item.availableTickets : null,
      sellable_quantities: Array.isArray(item.availableQuantities) ? item.availableQuantities.filter(Number.isInteger) : [],
      ticket_type: text(item.ticketTypeName),
      notes: (Array.isArray(item.listingNotes) ? item.listingNotes : []).filter(function (note) {
        return note && note.showToBuyer === true && text(note.formattedListingNoteContent);
      }).map(function (note) { return text(note.formattedListingNoteContent); }),
      sold: item.showRecentlySold === true || !!item.soldXTimeAgoSiteMessage,
      event_id: request.eventId,
      event_name: text(index.eventName),
      event_status: status,
      event_date: date && !timeConfirmed ? date.slice(0, 10) : date,
      event_date_confirmed: dateConfirmed,
      venue: text(index.venueName),
      city: text(index.venueCity),
      url: request.origin + request.path
    } } };
  }

  function isDate(value) {
    var time = /^20\d{2}-\d{2}-\d{2}$/.test(value) ? Date.parse(value) : NaN;
    return Number.isFinite(time) && new Date(time).toISOString().slice(0, 10) === value;
  }

  function shiftDate(value, days) {
    return new Date(Date.parse(value) + days * 86400000).toISOString().slice(0, 10);
  }

  // The site keeps events that start between 00:00 UTC on two dates. A venue's local date can be one day
  // off, so the range sent is wider and the page function applies the exact local dates.
  function dateFilter(start, end) {
    // StubHub remembers an earlier filter, so "all dates" is sent as well.
    if (!start && !end) { return '0,null,null'; }
    // No source shows how StubHub reads a range without an end, so a missing end is sent as ten years after the start.
    var today = new Date().toISOString().slice(0, 10);
    var from = start || (end < today ? end : today);
    return '4,' + shiftDate(from, -1) + ',' + shiftDate(end || shiftDate(from, 3650), 2);
  }

  function searchEvents(args, ctx) {
    if (typeof args.keyword !== 'string' || !args.keyword.trim()) {
      return ctx.failure('stubhub-keyword-required', 'RECIPE_SCHEMA_INVALID');
    }
    if ([args.start_date, args.end_date].some(function (date) { return date && !isDate(date); })
        || (args.start_date && args.end_date && args.start_date > args.end_date)) {
      return ctx.failure('stubhub-date-range-invalid', 'RECIPE_SCHEMA_INVALID');
    }
    return ctx.runInPage(searchEventsInPage, { args: args, states: EVENT_STATES,
      path: '/secure/Search?q=' + encodeURIComponent(args.keyword.trim()) + '&dates=' + encodeURIComponent(dateFilter(args.start_date, args.end_date)) });
  }

  function getListing(args, ctx) {
    if (!/^[1-9]\d{0,15}$/.test(args.listing_id)) {
      return ctx.failure('stubhub-listing-id-invalid', 'RECIPE_SCHEMA_INVALID');
    }
    // StubHub shows a listing on its event's page, so the listing must belong to the event open in the tab.
    var tab = new URL(ctx.tabUrl);
    var event = /^((?:\/[^\/]+){0,2}\/event\/([1-9]\d{0,15}))\/?$/.exec(tab.pathname);
    if (!event) { return ctx.failure('stubhub-event-page-required'); }
    var quantity = tab.searchParams.get('quantity');
    return ctx.runInPage(getListingInPage, { args: args, states: EVENT_STATES, eventId: event[2],
      path: event[1] + '/?listingId=' + args.listing_id + (/^[1-9]\d?$/.test(quantity) ? '&quantity=' + quantity : '') });
  }

  function boundRead(action, params, paths, execute) {
    return {
      tier: 'T1a',
      origin: STUBHUB_ORIGIN,
      sideEffectClass: 'read',
      params: params,
      boundRead: {
        requests: paths.map(function (path) { return { method: 'GET', origin: 'tab', path: path }; }),
        execute: execute
      },
      handle: function (args, ctx) {
        return ctx.executeBoundPageRead({ origin: ctx.origin, namespace: 'stubhub', action: action, args: args || {} }, ctx.tabId);
      }
    };
  }

  var handlers = {
    'stubhub.search_events': boundRead('search_events', SEARCH_PARAMS, ['/secure/Search'], searchEvents),
    'stubhub.get_listing': boundRead('get_listing', LISTING_PARAMS,
      ['/event/*/', '/*/event/*/', '/*/*/event/*/'], getListing),
    // No source shows which page or fields hold a buyer's orders.
    'stubhub.list_orders': {
      tier: 'T1a',
      origin: STUBHUB_ORIGIN,
      sideEffectClass: 'read',
      executionAvailable: false,
      params: ORDERS_PARAMS,
      async handle() {
        return fallback('stubhub.list_orders', 'stubhub-read-transport-unconfirmed');
      }
    }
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
            service: STUBHUB_SERVICE,
            sideEffectClass: handlers[slug].sideEffectClass,
            params: handlers[slug].params
          }
        });
      }
    }
  }

  global.FsbHandlerStubhub = handlers;
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = handlers;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this);
