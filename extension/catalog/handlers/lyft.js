(function (global) {
  'use strict';

  // Lyft no longer books or prices rides on the web. Its help site still lists the rider's own
  // rides, and its public city pages list the ride types of a city. Fares and pickup times have
  // no confirmed web contract.

  var LYFT_ORIGIN = 'https://www.lyft.com';
  var LYFT_HELP_ORIGIN = 'https://help.lyft.com';
  var LYFT_SERVICE = 'lyft.com';
  var INT_LIMIT = 9007199254740991;
  var FALLBACK_CODE = 'RECIPE_DOM_FALLBACK_PENDING';

  var RIDE_TYPES_PARAMS = schema({
    pickup: { type: 'string', minLength: 1, description: 'Pickup location or address' },
    dropoff: { type: 'string', minLength: 1, description: 'Dropoff location or address' }
  }, ['pickup', 'dropoff']);

  var ESTIMATE_PARAMS = schema({
    pickup: { type: 'string', minLength: 1, description: 'Pickup location or address' },
    dropoff: { type: 'string', minLength: 1, description: 'Dropoff location or address' },
    ride_type_id: { type: 'string', minLength: 1, description: 'The ride type to estimate' }
  }, ['pickup', 'dropoff', 'ride_type_id']);

  var RIDES_PARAMS = schema({
    status: {
      type: 'string',
      enum: ['active', 'completed', 'cancelled'],
      description: 'Filter rides by status'
    },
    limit: integerSchema('Maximum number of rides to return', 1, 50)
  }, []);

  var REQUEST_RIDE_PARAMS = schema({
    pickup: { type: 'string', minLength: 1, description: 'Pickup location or address' },
    dropoff: { type: 'string', minLength: 1, description: 'Dropoff location or address' },
    ride_type_id: { type: 'string', minLength: 1, description: 'The ride type to book' },
    payment_method_id: { type: 'string', description: 'Optional payment method to charge' }
  }, ['pickup', 'dropoff', 'ride_type_id']);

  var CANCEL_RIDE_PARAMS = schema({
    ride_id: { type: 'string', minLength: 1, description: 'The ride ID to cancel' },
    reason: { type: 'string', description: 'Optional cancellation reason' }
  }, ['ride_id']);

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
      reason: reason || 'lyft-json-shape-mismatch',
      fellBackToDom: true
    });
  }

  function unavailableRead(slug, params) {
    return {
      tier: 'T1a',
      origin: LYFT_ORIGIN,
      sideEffectClass: 'read',
      executionAvailable: false,
      params: params,
      async handle() {
        return fallback(slug, 'lyft-read-transport-unconfirmed');
      }
    };
  }

  function boundRead(action, params, contract) {
    return {
      tier: 'T1a',
      origin: LYFT_ORIGIN,
      sideEffectClass: 'read',
      params: params,
      boundRead: contract,
      handle: function (args, ctx) {
        return ctx.executeBoundPageRead({ origin: ctx.origin, namespace: 'lyft', action: action, args: args || {} }, ctx.tabId);
      }
    };
  }

  // Runs in the selected tab, so it cannot use anything declared outside it. Lyft lists ride types
  // by city, so only the pickup decides the answer.
  async function readRideTypesInPage(request) {
    const kit = globalThis.FsbPageKit.open(request);
    // Lyft's ID and the key of its display name, in the order of the city page. That page also
    // leaves out "line", which has no display name.
    const TYPES = [['standard', 'lyft'], ['premier', 'extra comfort'], ['plus', 'xl'], ['lux', 'black'], ['luxsuv', 'black suv']];

    async function pageProps(path) {
      const response = await kit.fetchText(path, { headers: { Accept: 'text/html' } });
      if (!response.success) { return response; }
      const node = new DOMParser().parseFromString(response.text, 'text/html').getElementById('__NEXT_DATA__');
      const state = kit.parseJson(node ? node.textContent : '');
      return state?.props?.pageProps ? { success: true, props: state.props.pageProps } : kit.failure('lyft-page-state-missing');
    }

    // Ends with a space, so that a prefix always ends at a word.
    function words(text) {
      return text.normalize('NFD').replace(/[\u0300-\u036f.']/g, '').toLowerCase().split(/[^a-z0-9]+/).filter(Boolean).join(' ') + ' ';
    }

    const index = await pageProps('/rider/cities');
    if (!index.success) { return index; }
    const regions = index.props.componentBasedContextState?.supportedCitiesContext?.riderCities?.regions;
    if (!kit.isObject(regions)) { return kit.failure('lyft-city-list-missing'); }

    const parts = kit.args.pickup.split(',');
    // Lyft lists New York only as "New York City". At the end of an address, "New York" alone can also be the state.
    const tails = parts.map((_part, at) => words(parts.slice(at).join(' '))
      .replace(at ? /^new york (?=ny |new york )/ : /^new york (?=ny |new york |$)/, 'new york city '));
    const slugs = new Set();
    for (const state of Object.values(regions).flat()) {
      for (const city of state.cities) {
        const name = words(city.name);
        // A slug such as "denver-co" ends with the state's abbreviation.
        const full = [name + words(state.name), name + words(city.slug.slice(city.slug.lastIndexOf('-') + 1)), words(city.slug)];
        if (tails.some(tail => tail === name || full.some(place => tail.startsWith(place)))) { slugs.add(city.slug); }
      }
    }
    if (slugs.size === 0) { return kit.failure('lyft-pickup-city-not-listed', 'RECIPE_SCHEMA_INVALID'); }
    if (slugs.size > 1) { return kit.failure('lyft-pickup-city-needs-a-state', 'RECIPE_SCHEMA_INVALID'); }

    const path = '/rider/cities/' + encodeURIComponent([...slugs][0]);
    const page = await pageProps(path);
    if (page.status === 404 || page.status === 410) { return kit.failure('lyft-city-page-missing'); }
    if (!page.success) { return page; }
    const region = page.props.regionsData;
    if (page.props.pathname !== path) { return kit.failure('lyft-city-page-mismatch'); }
    if (!Array.isArray(region?.rideTypes)) { return kit.failure('lyft-city-has-no-ride-types'); }
    const names = page.props.commonData?.content?.rideModeSelectorContent;
    const rideTypes = TYPES.filter(type => region.rideTypes.includes(type[0])).map(type => ({ id: type[0], name: names?.[type[1]]?.name }));
    if (!rideTypes.length || !region.cityName || !rideTypes.every(type => type.name)) { return kit.failure('lyft-ride-types-shape'); }
    return { success: true, status: 200, data: { city: region.cityName, ride_types: rideTypes } };
  }

  // Runs in the selected help.lyft.com tab. It sends the query of Lyft's own ride picker.
  async function readRidesInPage(request) {
    const kit = globalThis.FsbPageKit.open(request);
    // Lyft's ride picker also stops after 30 pages.
    const MAX_PAGES = 30;
    // A read that takes 27 seconds fails and loses its rides, and one request can take 15. A page of rides
    // that is asked for within 10 seconds is always back in time.
    const deadline = Date.now() + 10000;
    const STATES = ['RIDE_STATE_UNKNOWN', 'IN_PROGRESS', 'CANCELLED_BY_RIDER', 'CANCELLED_BY_DRIVER', 'DROPPED_OFF', 'SYSTEM_LAPSED', 'SCHEDULED'];
    const CANCEL_ROLES = ['CANCEL_ROLE_UNKNOWN', 'DRIVER', 'RIDER'];
    const wanted = kit.args.status;
    const limit = kit.args.limit || 20;

    // Every help page carries the user it was rendered for.
    function userOf(page) {
      const node = page.getElementById('__NEXT_DATA__');
      const state = kit.parseJson(node ? node.textContent : '');
      if (!kit.isObject(state?.props?.locals)) { return kit.failure('lyft-page-state-missing'); }
      const user = state.props.locals['@lyft/service-plugin-envoy-auth'];
      // Lyft calls a partly signed-in user a shell user and asks for a full sign-in before it lists rides.
      if (!user?.id || String(user.id) === '0' || user.isShellUser) { return kit.failure('lyft-signed-out', 'RECIPE_LOGGED_OUT'); }
      return { success: true, id: String(user.id) };
    }

    // Lyft sends times in seconds or milliseconds, and 64-bit numbers as text.
    function isoTime(value) {
      const time = Number(value);
      return time > 0 ? new Date(time < 1e12 ? time * 1000 : time).toISOString() : null;
    }

    function statusOf(row) {
      const state = STATES[row.ride_state] || row.ride_state;
      const role = CANCEL_ROLES[row.cancel_role] || row.cancel_role;
      if (role === 'DRIVER' || role === 'RIDER' || /^CANCELLED_BY_|^SYSTEM_LAPSED$/.test(state)) { return 'cancelled'; }
      if (state === 'IN_PROGRESS' || state === 'SCHEDULED') { return 'active'; }
      return state === 'DROPPED_OFF' || row.end_time ? 'completed' : 'unknown';
    }

    const shown = userOf(document);
    if (!shown.success) { return shown; }
    // Nothing confirms that a ride's optional rider_id names the signed-in account, so check that the
    // session still belongs to this page's user. Opening a help page sets the language of all of
    // lyft.com, so open the tab's own. Pages such as /rides/<id> name none and follow the cookie.
    const language = /^\/hc\/([^/]+)/.exec(location.pathname)?.[1] || (kit.cookie('NEXT_LOCALE') || 'en') + '-us';
    const current = await kit.fetchText('/hc/' + encodeURIComponent(language), { headers: { Accept: 'text/html' } });
    if (!current.success) { return current; }
    const session = userOf(new DOMParser().parseFromString(current.text, 'text/html'));
    if (!session.success) { return session; }
    if (session.id !== shown.id) { return kit.failure('lyft-account-changed'); }

    const headers = { 'Content-Type': 'application/json' };
    const xsrf = kit.cookie('XSRF-TOKEN');
    if (xsrf) { headers['X-XSRF-TOKEN'] = xsrf; }
    const query = { source: 4 };
    // The ride picker does not send this field, which its request type defines.
    if (wanted === 'active') { query.include_incomplete_rides = true; }

    const rides = [];
    let more = true;
    // The first page is always asked for. Otherwise a slow sign-in check would look like an account without rides.
    for (let page = 0; page < MAX_PAGES && more && rides.length <= limit && (page === 0 || Date.now() < deadline); page++) {
      const response = await kit.fetchJson('/api/ridehistory/v1/triphistory', { method: 'POST', headers: headers, body: JSON.stringify(query) });
      if (!response.success) { return response; }
      const data = response.data;
      if (!kit.isObject(data) || (typeof data.has_more !== 'boolean' && !Array.isArray(data.sections))) { return kit.failure('lyft-ride-list-shape'); }
      const rows = (data.sections || []).flatMap(section => section.groupings || []).flatMap(grouping => grouping.rows || []);
      // Other rows are bills and pending charges. Lyft also skips a trip without an ID.
      for (const row of rows.map(entry => entry.trip_row).filter(trip => trip && trip.id)) {
        const status = statusOf(row);
        // A ride of unknown status stays in a filtered list, marked as such.
        if (wanted && status !== wanted && status !== 'unknown') { continue; }
        const money = row.total_money;
        rides.push({
          id: row.id,
          status: status,
          title: row.title || '',
          start_time: isoTime(row.start_time),
          end_time: isoTime(row.end_time),
          fare: money ? Number(money.amount) / Math.pow(10, money.exponent || 2) : null,
          currency: money ? money.currency : null
        });
      }
      more = data.has_more === true;
      if (more && !data.next_page_start_time) { break; }
      query.start_time = String(data.next_page_start_time);
    }
    const result = { rides: rides.slice(0, limit) };
    if (more || rides.length > limit) { result.truncated = true; }
    return { success: true, status: 200, data: result };
  }

  function guarded(slug, sideEffectClass, params) {
    return {
      tier: 'T1a',
      origin: LYFT_ORIGIN,
      sideEffectClass: sideEffectClass,
      params: params,
      async handle() {
        return fallback(slug, 'lyft-mutation-uat-required');
      }
    };
  }

  var handlers = {
    'lyft.list_ride_types': boundRead('list_ride_types', RIDE_TYPES_PARAMS, {
      requests: [
        { method: 'GET', origin: LYFT_ORIGIN, path: '/rider/cities' },
        { method: 'GET', origin: LYFT_ORIGIN, path: '/rider/cities/*' }
      ],
      execute: function (args, ctx) { return ctx.runInPage(readRideTypesInPage, { args: args }); }
    }),
    'lyft.get_ride_estimate': unavailableRead('lyft.get_ride_estimate', ESTIMATE_PARAMS),
    'lyft.list_rides': boundRead('list_rides', RIDES_PARAMS, {
      requests: [
        { method: 'GET', origin: LYFT_HELP_ORIGIN, path: '/hc/*' },
        { method: 'POST', origin: LYFT_HELP_ORIGIN, path: '/api/ridehistory/v1/triphistory',
          purpose: 'The ride picker of the help site lists past rides with this query' }
      ],
      // www.lyft.com no longer shows rides, so only a help tab will do.
      matchesOrigin: function (origin) { return origin === LYFT_HELP_ORIGIN; },
      exampleOrigin: LYFT_HELP_ORIGIN,
      execute: function (args, ctx) { return ctx.runInPage(readRidesInPage, { args: args }); }
    }),
    'lyft.request_ride': guarded('lyft.request_ride', 'write', REQUEST_RIDE_PARAMS),
    'lyft.cancel_ride': guarded('lyft.cancel_ride', 'destructive', CANCEL_RIDE_PARAMS)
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
            service: LYFT_SERVICE,
            sideEffectClass: handlers[slug].sideEffectClass,
            params: handlers[slug].params
          }
        });
      }
    }
  }

  global.FsbHandlerLyft = handlers;
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = handlers;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this);
