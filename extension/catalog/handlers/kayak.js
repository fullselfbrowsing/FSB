(function (global) {
  'use strict';

  // The searches send the requests of KAYAK's own results pages. KAYAK lists saved alerts at
  // /i/api/alerts/v2/fetchAlerts, but the fields of an alert are not known, so that read stays off.

  var KAYAK_ORIGIN = 'https://www.kayak.com';
  var KAYAK_SERVICE = 'www.kayak.com';
  var INT_LIMIT = 9007199254740991;

  var FLIGHT_PARAMS = schema({
    origin: { type: 'string', minLength: 1, description: 'Departure airport or city' },
    destination: { type: 'string', minLength: 1, description: 'Arrival airport or city' },
    depart_date: { type: 'string', minLength: 1, description: 'Departure date (YYYY-MM-DD)' },
    return_date: { type: 'string', description: 'Return date (YYYY-MM-DD) for a round trip' },
    passengers: integerSchema('Number of passengers', 1)
  }, ['origin', 'destination', 'depart_date']);

  var HOTEL_PARAMS = schema({
    destination: { type: 'string', minLength: 1, description: 'City, region, or hotel name to search' },
    check_in: { type: 'string', minLength: 1, description: 'Check-in date (YYYY-MM-DD)' },
    check_out: { type: 'string', minLength: 1, description: 'Check-out date (YYYY-MM-DD)' },
    guests: integerSchema('Number of guests', 1)
  }, ['destination', 'check_in', 'check_out']);

  var ALERT_ID_PARAMS = schema({
    alert_id: { type: 'string', minLength: 1, description: 'The price alert ID to fetch' }
  }, ['alert_id']);

  var CREATE_ALERT_PARAMS = schema({
    kind: {
      type: 'string',
      enum: ['flight', 'hotel'],
      description: 'Whether to watch a flight or a hotel route'
    },
    origin: { type: 'string', description: 'Departure airport or city (for a flight alert)' },
    destination: {
      type: 'string',
      minLength: 1,
      description: 'Destination airport, city, or hotel area to watch'
    },
    target_price: { type: 'number', description: 'Optional price threshold to notify below' }
  }, ['kind', 'destination']);

  function integerSchema(description, min, max) {
    return {
      type: 'integer',
      minimum: min === undefined ? -INT_LIMIT : min,
      maximum: max === undefined ? INT_LIMIT : max,
      description: description
    };
  }

  function schema(properties, required) {
    var out = {
      type: 'object',
      properties: properties || {},
      additionalProperties: false
    };
    if (required && required.length) { out.required = required; }
    return out;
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
    return typedRecipeError('RECIPE_DOM_FALLBACK_PENDING', {
      slug: slug,
      reason: reason || 'kayak-api-shape-mismatch',
      fellBackToDom: true
    });
  }

  function unavailableRead(slug, params) {
    return {
      tier: 'T1a',
      origin: KAYAK_ORIGIN,
      sideEffectClass: 'read',
      executionAvailable: false,
      params: params,
      async handle() {
        return fallback(slug, 'kayak-read-transport-unconfirmed');
      }
    };
  }

  // Runs in the selected page. The answer is the first page of the finished search, as KAYAK shows it.
  async function searchInPage(request) {
    var kit = globalThis.FsbPageKit.open(request);
    var args = kit.args;
    var isFlight = request.kind === 'flights';
    // An MCP call waits 30 s for its result, so the whole read ends within 25 s.
    var deadline = Date.now() + 25000;
    var token;
    try {
      token = JSON.parse(document.getElementById('jsonData_R9DataStorage').textContent).serverData.global.formtoken;
    } catch (_err) { /* A page without KAYAK's state, such as its bot check. */ }
    if (!token || typeof token !== 'string') { return kit.failure('kayak-form-token-missing'); }

    // Searching needs no account, so a refusal concerns the page session or KAYAK's bot check.
    function refusal(response) {
      if (response.status === 401) { return kit.failure('kayak-page-session-expired'); }
      return response.status === 403 || response.redirected ? kit.failure('kayak-verification-required') : response;
    }

    async function findPlace(text) {
      // Capitals name an airport or a metropolitan area by its IATA code.
      if (isFlight && /^[A-Z]{3}$/.test(text)) { return { success: true, id: text }; }
      var response = await kit.fetchJson('/mvm/smartyv2/search?f=j&s=' + (isFlight ? 'airportonly' : '50&lc=en&lc_cc=US')
        + '&where=' + encodeURIComponent(text));
      if (!response.success) { return refusal(response); }
      if (!Array.isArray(response.data)) { return kit.failure('kayak-api-shape-mismatch'); }
      // The first suggestion is KAYAK's best match. A later one could be another place.
      var place = response.data[0];
      if (!kit.isObject(place)) { return kit.failure('kayak-place-not-found'); }
      var known = isFlight ? { type: 'airports', id: place.ap } : {
        city: { type: 'city', id: place.ctid, echo: 'cityId' },
        reg: { type: 'region', id: place.rid, echo: 'regionId' },
        hotel: { type: 'hotel', id: place.hid, echo: 'hotelId' },
        ap: { type: 'airport', id: place.ap, echo: 'airportCode' }
      }[place.loctype];
      return known && known.id ? { success: true, type: known.type, id: String(known.id), echo: known.echo }
        : kit.failure('kayak-place-type-unsupported');
    }

    var places = await Promise.all((isFlight ? [args.origin, args.destination] : [args.destination]).map(findPlace));
    var failed = places.find(function (place) { return !place.success; });
    if (failed) { return failed; }

    var legs = [];
    var body;
    if (isFlight) {
      legs.push({ from: places[0].id, to: places[1].id, date: args.depart_date });
      if (args.return_date) { legs.push({ from: places[1].id, to: places[0].id, date: args.return_date }); }
      var adults = Array(args.passengers || 1).fill('ADT');
      body = {
        filterParams: {},
        userSearchParams: {
          legs: legs.map(function (leg) {
            return { origin: { airports: [leg.from], locationType: 'airports' },
              destination: { airports: [leg.to], locationType: 'airports' }, date: leg.date, flex: 'exact' };
          }),
          passengers: adults,
          passengerDetails: adults.map(function (type) { return { ptc: type }; }),
          sortMode: 'price_a'
        },
        searchMetaData: { pageNumber: 1, searchTypes: [], priceMode: 'per-person' }
      };
    } else {
      body = {
        filterParams: {},
        sortParams: { sortMode: 'rank_a' },
        userSearchParams: {
          searchLocation: { locationType: places[0].type, locationQuery: places[0].id },
          adults: String(args.guests || 2), rooms: '1', childAges: [],
          checkin: args.check_in, checkout: args.check_out, pageType: 'results'
        },
        priceMode: 'nightly-base',
        pageNumber: 1,
        metadata: { impressionCount: 1 }
      };
    }

    // The first request starts the search. The next ones follow it by its ID until every provider has answered.
    var data;
    while (true) {
      var response = await kit.fetchJson('/i/api/search/dynamic/' + request.kind + '/poll', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-CSRF': token },
        body: JSON.stringify(body),
        timeoutMs: deadline - Date.now()
      });
      // A late answer leaves the previous one as the result.
      if (data && response.code === 'RECIPE_TIMEOUT') { break; }
      if (!response.success) { return refusal(response); }
      data = response.data;
      if (!kit.isObject(data) || !data.searchId || typeof data.status !== 'string') { return kit.failure('kayak-api-shape-mismatch'); }
      // The pause must leave time for one more request.
      if (data.status === 'complete' || deadline - Date.now() <= 5000) { break; }
      body.userSearchParams.searchId = data.searchId;
      await new Promise(function (resolve) { setTimeout(resolve, 2500); });
    }

    function cheapest(offers, field) {
      return offers.filter(function (offer) { return offer[field] && typeof offer[field].price === 'number'; })
        .sort(function (a, b) { return a[field].price - b[field].price; })[0];
    }

    function flight(result) {
      var offer = cheapest(result.bookingOptions, 'displayPrice');
      if (!offer) { return null; }
      var carriers = [];
      var trips = result.legs.map(function (reference) {
        var leg = data.legs[reference.id];
        var segments = leg.segments.map(function (segment) { return data.segments[segment.id]; });
        segments.forEach(function (segment) {
          var airline = data.airlines[segment.airline];
          var name = airline ? airline.name : segment.airline;
          if (!carriers.includes(name)) { carriers.push(name); }
        });
        return { origin: segments[0].origin, destination: segments[segments.length - 1].destination,
          departure: leg.departure, arrival: leg.arrival, duration_minutes: leg.duration, stops: segments.length - 1 };
      });
      var provider = data.providers[offer.providerCode];
      return { id: result.resultId, carrier: carriers.join(', '), fare: offer.displayPrice.price,
        currency: offer.displayPrice.currency, provider: provider ? provider.displayName : offer.providerCode, legs: trips };
    }

    function hotel(result) {
      // KAYAK leaves out providers while it has no rate for a hotel.
      var offer = cheapest(result.providers || [], 'price');
      return offer ? { id: String(result.hid), name: result.localizedHotelName, price: offer.price.price,
        currency: offer.price.currency, provider: offer.localizedProviderName, stars: result.stars,
        rating: result.rating ? result.rating.score : null } : null;
    }

    try {
      // KAYAK fills a page with few or no matches with other options, which start at the separator.
      var separator = data.resultSeparator;
      var matches = separator ? data.results.slice(0, separator.position) : data.results || [];
      // It also places advertisements between the core results.
      var rows = matches.filter(function (result) { return (isFlight ? result.type : result.resultType) === 'core'; });
      // KAYAK shows filteredCount results. totalCount adds those it hides by default, such as much longer flights.
      var total = separator ? rows.length : data.filteredCount;
      var found = rows.map(isFlight ? flight : hotel).filter(Boolean);
      var output;
      if (isFlight) {
        var asked = data.searchStatus.legs;
        var located = function (place, code) {
          return place.locations.find(function (location) { return location.airportCode === code; });
        };
        if (asked.length !== legs.length || !legs.every(function (leg, index) {
          return asked[index].date === leg.date && located(asked[index].origin, leg.from) && located(asked[index].destination, leg.to);
        }) || data.searchStatus.passengerDetails.length !== adults.length) { return kit.failure('kayak-search-mismatch'); }
        output = { flights: found, fare_basis: data.priceMode || null,
          origin: { code: legs[0].from, name: located(asked[0].origin, legs[0].from).display },
          destination: { code: legs[0].to, name: located(asked[0].destination, legs[0].to).display } };
      } else {
        var form = data.searchFormStatus;
        if (form.checkin !== args.check_in || form.checkout !== args.check_out || Number(form.adults) !== (args.guests || 2)
            || String(form.searchLocation[places[0].echo]) !== places[0].id) { return kit.failure('kayak-search-mismatch'); }
        // The code is returned as it is, because its meaning changed: nightly-base left out taxes and fees in 2025,
        // and only taxes in October 2026.
        var modes = data.priceModes || {};
        output = { hotels: found, price_basis: modes.current || modes.default || null, destination: form.searchLocation.destinationName };
      }
      if (!found.length && data.status !== 'complete') { return kit.failure('kayak-search-unfinished', 'RECIPE_TIMEOUT'); }
      if (typeof total !== 'number' || (separator && typeof separator.position !== 'number') || (total && !found.length)) {
        return kit.failure('kayak-api-shape-mismatch');
      }
      return { success: true, status: 200, data: Object.assign(output, {
        complete: data.status === 'complete', total_results: total, has_more: total > rows.length
      }) };
    } catch (_err) {
      return kit.failure('kayak-api-shape-mismatch');
    }
  }

  function isDate(text) {
    var time = Date.parse(text);
    return /^\d{4}-\d{2}-\d{2}$/.test(text) && time === time && new Date(time).toISOString().slice(0, 10) === text;
  }

  function searchRead(kind, params, suggestions, isValid) {
    return {
      tier: 'T1a',
      origin: KAYAK_ORIGIN,
      sideEffectClass: 'read',
      params: params,
      boundRead: {
        requests: [
          { method: 'GET', origin: 'tab', path: '/mvm/smartyv2/search', query: { f: ['j'], s: [suggestions] } },
          { method: 'POST', origin: 'tab', path: '/i/api/search/dynamic/' + kind + '/poll',
            purpose: 'Runs a price search. It books nothing and creates no alert.' }
        ],
        execute: function (args, ctx) {
          return isValid(args) ? ctx.runInPage(searchInPage, { kind: kind, args: args })
            : ctx.failure('kayak-search-arguments', 'RECIPE_SCHEMA_INVALID');
        }
      },
      handle: function (args, ctx) {
        return ctx.executeBoundPageRead({ origin: ctx.origin, namespace: 'kayak', action: 'search_' + kind, args: args || {} }, ctx.tabId);
      }
    };
  }

  // KAYAK's search form takes at most nine flight passengers.
  function isFlightSearch(args) {
    return isDate(args.depart_date) && !(args.passengers > 9)
      && (args.return_date === undefined || (isDate(args.return_date) && args.return_date >= args.depart_date));
  }

  function isHotelSearch(args) {
    return isDate(args.check_in) && isDate(args.check_out) && args.check_out > args.check_in && !(args.guests > 99);
  }

  function guarded(slug, sideEffectClass, params) {
    return {
      tier: 'T1a',
      origin: KAYAK_ORIGIN,
      sideEffectClass: sideEffectClass,
      params: params,
      async handle() {
        return fallback(slug, 'kayak-price-alert-write-uat-required');
      }
    };
  }

  var handlers = {
    'kayak.search_flights': searchRead('flights', FLIGHT_PARAMS, 'airportonly', isFlightSearch),
    'kayak.search_hotels': searchRead('hotels', HOTEL_PARAMS, '50', isHotelSearch),
    'kayak.get_price_alert': unavailableRead('kayak.get_price_alert', ALERT_ID_PARAMS),
    'kayak.create_price_alert': guarded('kayak.create_price_alert', 'write', CREATE_ALERT_PARAMS)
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
            service: KAYAK_SERVICE,
            sideEffectClass: handlers[slug].sideEffectClass,
            params: handlers[slug].params
          }
        });
      }
    }
  }

  global.FsbHandlerKayak = handlers;
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = handlers;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this);
