(function (global) {
  'use strict';

  /**
   * Expedia public same-origin search-page READ head.
   *
   * Each read returns the link of an Expedia search page for the caller to open. The
   * link depends only on the arguments, so nothing is sent to Expedia and no account is
   * involved. Account, trips, typeahead, and GraphQL hotel rows stay in the discovery
   * tail until their authenticated page state is reviewed.
   *
   * The /go/ links are the ones Expedia documents for other sites:
   * https://developers.expediagroup.com/white-label-travel-platform/traffic-growth/deeplinking
   */

  var EXPEDIA_ORIGIN = 'https://www.expedia.com';
  var EXPEDIA_SERVICE = 'expedia.com';
  var INT_LIMIT = 9007199254740991;
  var FLIGHT_CLASS = { coach: 3, business: 2, first: 1 };
  // The region numbers in the "View all sailings" links of Expedia's cruise destination pages.
  var CRUISE_REGIONS = new Map([
    ['alaska', 1], ['africa', 2], ['bahamas', 7], ['bermuda', 8], ['caribbean', 9], ['europe', 15], ['asia', 19],
    ['hawaii', 21], ['mexico', 24], ['canada', 26], ['new england', 26], ['australia', 29], ['new zealand', 29],
    ['middle east', 31], ['south america', 32], ['central america', 42], ['south pacific', 44], ['panama canal', 49],
    ['galapagos', 60], ['arctic', 65], ['antarctic', 65], ['antarctica', 65]
  ]);

  var FLIGHT_PARAMS = schema({
    origin: { type: 'string', minLength: 1, description: 'Origin airport code or city name' },
    destination: { type: 'string', minLength: 1, description: 'Destination airport code or city name' },
    departure_date: { type: 'string', minLength: 1, description: 'Departure date in YYYY-MM-DD format' },
    return_date: { type: 'string', description: 'Return date in YYYY-MM-DD format' },
    adults: integerSchema('Number of adults', 1, 6),
    cabin_class: {
      type: 'string',
      enum: ['coach', 'premium-economy', 'business', 'first'],
      description: 'Cabin class'
    }
  }, ['origin', 'destination', 'departure_date']);

  var CAR_PARAMS = schema({
    pickup_location: { type: 'string', minLength: 1, description: 'Pickup location airport code or city' },
    pickup_date: { type: 'string', minLength: 1, description: 'Pickup date in YYYY-MM-DD format' },
    dropoff_date: { type: 'string', minLength: 1, description: 'Drop-off date in YYYY-MM-DD format' },
    pickup_time: { type: 'string', description: 'Pickup time in HH:MM format, 24-hour (default "10:00")' },
    dropoff_time: { type: 'string', description: 'Drop-off time in HH:MM format, 24-hour (default "10:00"). A same-day rental must end after the pickup time' }
  }, ['pickup_location', 'pickup_date', 'dropoff_date']);

  var PACKAGE_PARAMS = schema({
    origin: { type: 'string', minLength: 1, description: 'Origin city or airport code' },
    destination: { type: 'string', minLength: 1, description: 'Destination city or airport code' },
    departure_date: { type: 'string', minLength: 1, description: 'Departure date in YYYY-MM-DD format' },
    return_date: { type: 'string', minLength: 1, description: 'Return date in YYYY-MM-DD format' },
    adults: integerSchema('Number of adults', 1, 6)
  }, ['origin', 'destination', 'departure_date', 'return_date']);

  var ACTIVITY_PARAMS = schema({
    destination: { type: 'string', minLength: 1, description: 'Destination name' },
    region_id: { type: 'string', description: 'Gaia region ID for the destination' },
    start_date: { type: 'string', description: 'Start date in YYYY-MM-DD format' },
    end_date: { type: 'string', description: 'End date in YYYY-MM-DD format' }
  }, ['destination']);

  var CRUISE_PARAMS = schema({
    destination: {
      type: 'string',
      description: 'Cruise region: Africa, Alaska, Antarctica, Arctic, Asia, Australia, Bahamas, Bermuda, Canada, Caribbean, '
        + 'Central America, Europe, Galapagos, Hawaii, Mexico, Middle East, New England, New Zealand, Panama Canal, '
        + 'South America or South Pacific. Separate several with commas. For the Mediterranean, use Europe.'
    },
    departure_month: { type: 'string', description: 'Departure month in YYYY-MM format' }
  });

  var HOTEL_NAV_PARAMS = schema({
    hotel_name: { type: 'string', minLength: 1, description: 'Hotel name to search for on Expedia' },
    region_id: { type: 'string', description: 'Gaia region ID for the destination' },
    check_in_date: { type: 'string', description: 'Check-in date in YYYY-MM-DD format' },
    check_out_date: { type: 'string', description: 'Check-out date in YYYY-MM-DD format' },
    adults: integerSchema('Number of adults', 1, 14)
  }, ['hotel_name']);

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

  function appendQuery(parts, key, value) {
    if (value === undefined || value === null || value === '') { return; }
    parts.push(encodeURIComponent(key) + '=' + encodeURIComponent(String(value)));
  }

  function buildQuery(pairs) {
    var parts = [];
    for (var i = 0; i < (pairs || []).length; i++) {
      appendQuery(parts, pairs[i][0], pairs[i][1]);
    }
    return parts.length ? '?' + parts.join('&') : '';
  }

  function isDate(value) {
    var date = /^\d{4}-\d{2}-\d{2}$/.test(value) ? new Date(value + 'T00:00:00Z') : null;
    return !!date && !isNaN(date) && date.toISOString().slice(0, 10) === value;
  }

  function isDateRange(first, last) {
    return isDate(first) && isDate(last) && first <= last;
  }

  // Expedia writes a whole hour as 10AM and any other time as 1030AM.
  function clockTime(value) {
    var match = /^([01]?\d|2[0-3]):([0-5]\d)$/.exec(value);
    if (!match) { return ''; }
    var hour = String(Number(match[1]) % 12 || 12);
    return (match[2] === '00' ? hour : hour.padStart(2, '0') + match[2]) + (Number(match[1]) < 12 ? 'AM' : 'PM');
  }

  function flightLeg(from, to, date) {
    var parts = date.split('-').map(Number);
    return 'from:' + from + ',to:' + to + ',departure:' + parts[1] + '/' + parts[2] + '/' + parts[0] + 'TANYT';
  }

  function flightPath(args) {
    // Expedia needs both dates in the path. A one-way link repeats the departure date.
    var back = args.return_date || args.departure_date;
    if (!isDateRange(args.departure_date, back)) { return invalid('dates'); }
    var trip = args.return_date ? 'roundtrip' : 'oneway';
    var adults = args.adults || 1;
    // The documented link has no premium economy class, so this one opens the results page itself.
    if (args.cabin_class === 'premium-economy') {
      return '/Flights-Search' + buildQuery([
        ['trip', trip],
        ['leg1', flightLeg(args.origin, args.destination, args.departure_date)],
        ['leg2', args.return_date && flightLeg(args.destination, args.origin, args.return_date)],
        ['options', 'cabinclass:premium_economy'],
        ['passengers', 'adults:' + adults + ',infantinlap:N'],
        ['mode', 'search']
      ]);
    }
    return '/go/flight/search/' + trip + '/' + args.departure_date + '/' + back + buildQuery([
      ['FromAirport', args.origin],
      ['ToAirport', args.destination],
      ['NumAdult', adults],
      ['Class', FLIGHT_CLASS[args.cabin_class]]
    ]);
  }

  function carPath(args) {
    if (!isDateRange(args.pickup_date, args.dropoff_date)) { return invalid('dates'); }
    var from = args.pickup_time || '10:00';
    var to = args.dropoff_time || '10:00';
    var pickup = clockTime(from);
    var dropoff = clockTime(to);
    if (!pickup || !dropoff) { return invalid('time'); }
    // The hour can have one digit, so the times are padded before they are compared.
    if (args.pickup_date === args.dropoff_date && to.padStart(5, '0') <= from.padStart(5, '0')) { return invalid('time'); }
    // A three-letter code is an airport. Any other text is a place, searched within 10 miles.
    var isAirport = /^(?:[A-Z]{3}|[a-z]{3})$/.test(args.pickup_location);
    return '/go/car/search/' + (isAirport ? 'Airport' : 'Place') + '/' + args.pickup_date + '/' + args.dropoff_date + buildQuery([
      ['PickUpLoc', args.pickup_location],
      isAirport ? ['DiffDropLoc', 0] : ['Distance', 10],
      ['PickUpTime', pickup],
      ['DropTime', dropoff]
    ]);
  }

  function packagePath(args) {
    if (!isDateRange(args.departure_date, args.return_date) || args.departure_date === args.return_date) { return invalid('dates'); }
    return '/go/package/search/FlightHotel/' + args.departure_date + '/' + args.return_date + buildQuery([
      ['FromAirport', args.origin],
      ['Destination', args.destination],
      ['NumRoom', 1],
      ['NumAdult', args.adults || 2]
    ]);
  }

  function activityPath(args) {
    if ((args.start_date || args.end_date) && !isDateRange(args.start_date, args.end_date || args.start_date)) { return invalid('dates'); }
    if (args.region_id && !/^\d+$/.test(args.region_id)) { return invalid('region'); }
    // The documented link has no region, so a region ID goes to the results page itself.
    return (args.region_id ? '/things-to-do/search' : '/go/activity/search') + buildQuery([
      ['location', args.destination],
      ['rid', args.region_id],
      ['startDate', args.start_date],
      ['endDate', args.end_date]
    ]);
  }

  function cruisePath(args) {
    var month = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(args.departure_month);
    if (args.departure_month && !month) { return invalid('month'); }
    // Expedia names some regions in pairs, such as Canada / New England. A comma before "and" leaves an empty name.
    var names = (args.destination || '').toLowerCase().split(/[\/,&]|\band\b/).filter(function (name) { return name.trim(); });
    var regions = names.map(function (name) { return CRUISE_REGIONS.get(name.trim().replace(/^the /, '')); });
    if ((args.destination && !names.length) || regions.includes(undefined)) { return invalid('cruise-destination'); }
    // The old /Cruise-Search address drops the destination and dates and redirects here. The siid is Expedia's US site.
    return '/swift/cruise' + buildQuery([
      ['siid', 1207601],
      ['destinations', Array.from(new Set(regions)).join(',')],
      ['startdate', month && month[2] + '-01-' + month[1]],
      ['enddate', month && month[2] + '-' + new Date(Date.UTC(month[1], month[2], 0)).getUTCDate() + '-' + month[1]]
    ]);
  }

  function hotelPath(args) {
    if ((args.check_in_date || args.check_out_date)
        && (!isDateRange(args.check_in_date, args.check_out_date) || args.check_in_date === args.check_out_date)) { return invalid('dates'); }
    if (args.region_id && !/^\d+$/.test(args.region_id)) { return invalid('region'); }
    return '/Hotel-Search' + buildQuery([
      ['destination', args.hotel_name],
      ['regionId', args.region_id],
      // Expedia searches by region ID when there is one, so the property filter names the hotel.
      ['hotelName', args.region_id && args.hotel_name],
      ['startDate', args.check_in_date],
      ['endDate', args.check_out_date],
      ['rooms', 1],
      ['adults', args.adults || 2]
    ]);
  }

  function invalid(field) {
    return { reason: 'expedia-invalid-' + field };
  }

  // pathForArgs returns the path of the link, or invalid() for arguments Expedia cannot use.
  function searchLinkHandler(action, params, pathForArgs) {
    return {
      tier: 'T1a',
      origin: EXPEDIA_ORIGIN,
      sideEffectClass: 'read',
      params: params,
      boundRead: {
        requests: [],
        execute: async function (args, ctx) {
          var isBlank = (params.required || []).some(function (name) { return !args[name].trim(); });
          var path = isBlank ? invalid('blank') : pathForArgs(args);
          if (path.reason) { return ctx.failure(path.reason, 'RECIPE_SCHEMA_INVALID'); }
          // A tab can leave Expedia before Chrome updates its address, so the page confirms where it is.
          var page = await ctx.runInPage(function () { return { success: true }; });
          return page.success ? { success: true, status: 200, data: { search_url: EXPEDIA_ORIGIN + path, navigated: false } } : page;
        }
      },
      handle: function (args, ctx) {
        return ctx.executeBoundPageRead({ origin: ctx.origin, namespace: 'expedia', action: action, args: args || {} }, ctx.tabId);
      }
    };
  }

  var handlers = {
    'expedia.search_flights': searchLinkHandler('search_flights', FLIGHT_PARAMS, flightPath),
    'expedia.search_car_rentals': searchLinkHandler('search_car_rentals', CAR_PARAMS, carPath),
    'expedia.search_packages': searchLinkHandler('search_packages', PACKAGE_PARAMS, packagePath),
    'expedia.search_activities': searchLinkHandler('search_activities', ACTIVITY_PARAMS, activityPath),
    'expedia.search_cruises': searchLinkHandler('search_cruises', CRUISE_PARAMS, cruisePath),
    'expedia.navigate_to_hotel': searchLinkHandler('navigate_to_hotel', HOTEL_NAV_PARAMS, hotelPath)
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
            service: EXPEDIA_SERVICE,
            sideEffectClass: handlers[slug].sideEffectClass,
            params: handlers[slug].params
          }
        });
      }
    }
  }

  global.FsbHandlerExpedia = handlers;
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = handlers;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this);
