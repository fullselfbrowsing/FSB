(function (global) {
  'use strict';

  /**
   * Google Maps same-origin read head.
   *
   * Maps read rows are either deterministic URL builders, same-origin public page
   * reads, or reads of the map in the selected tab. A read that names a view returns
   * its URL and leaves the tab where it is. The one catalog write row stays guarded
   * fail-closed until live mutation evidence says otherwise.
   */

  var ORIGIN = 'https://www.google.com';
  var SERVICE = 'www.google.com';
  var MAPS_DOCUMENT_ACCEPT = 'text/html,application/xhtml+xml,application/json';
  var FALLBACK_CODE = 'RECIPE_DOM_FALLBACK_PENDING';
  var INT_LIMIT = 9007199254740991;
  var LAYER_CODES = { traffic: 1, transit: 2, bicycling: 3, terrain: 4 };
  // The viewport that the search request describes, with half of its vertical field of view in radians.
  var SEARCH_VIEWPORT = '!3m2!1i1024!2i768!4f13.1';
  var SEARCH_HALF_VIEW = 13.1 / 2 * Math.PI / 180;
  // Without these result fields Maps answers with bare identifiers and no names or addresses.
  var SEARCH_FIELDS = '!10b1!12m22!1m3!18b1!30b1!34e1!2m3!5m1!6e2!20e3!4b0!10b1!12b1!13b1!16b1!17m1!3e1' +
    '!20m3!5e2!6b1!14b1!46m1!1b0!96b1!19m4!2m3!1i360!2i120!4i8';

  var EMPTY_PARAMS = schema({}, []);
  var QUERY_PARAMS = schema({
    query: stringField('Place name or address')
  }, ['query']);
  var DIRECTIONS_PARAMS = schema({
    origin: stringField('Starting point'),
    destination: stringField('Destination'),
    travel_mode: travelModeField()
  }, ['origin', 'destination']);
  var MAP_URL_PARAMS = schema({
    type: { type: 'string', enum: ['location', 'search', 'place', 'directions'], description: 'Maps URL type' },
    query: { type: 'string', description: 'Search query or place name' },
    lat: { type: 'number', description: 'Latitude' },
    lng: { type: 'number', description: 'Longitude' },
    zoom: integerField('Zoom level', 1, 21),
    origin: { type: 'string', description: 'Directions origin' },
    destination: { type: 'string', description: 'Directions destination' },
    travel_mode: travelModeField()
  }, ['type']);
  var LOCATION_PARAMS = schema({
    lat: { type: 'number', description: 'Latitude' },
    lng: { type: 'number', description: 'Longitude' },
    zoom: integerField('Zoom level', 1, 21)
  }, ['lat', 'lng']);
  var OPTIONAL_LOCATION_PARAMS = schema({
    lat: { type: 'number', description: 'Latitude' },
    lng: { type: 'number', description: 'Longitude' },
    zoom: integerField('Zoom level', 1, 21)
  }, []);
  var SEARCH_PARAMS = schema({
    query: stringField('Search query'),
    lat: { type: 'number', description: 'Latitude' },
    lng: { type: 'number', description: 'Longitude' },
    zoom: integerField('Zoom level', 1, 21)
  }, ['query']);
  var NEARBY_PARAMS = schema({
    category: stringField('Place category'),
    lat: { type: 'number', description: 'Latitude' },
    lng: { type: 'number', description: 'Longitude' },
    zoom: integerField('Zoom level', 1, 21)
  }, ['category']);
  var SEARCH_PLACES_PARAMS = schema({
    query: stringField('Search query'),
    lat: { type: 'number', description: 'Latitude' },
    lng: { type: 'number', description: 'Longitude' },
    radius: integerField('Search radius in meters', -INT_LIMIT, INT_LIMIT),
    max_results: integerField('Maximum results', 1, 20)
  }, ['query']);
  var LAYER_PARAMS = schema({
    layer: { type: 'string', enum: ['traffic', 'transit', 'bicycling', 'terrain'], description: 'Maps layer' }
  }, ['layer']);
  var ZOOM_PARAMS = schema({
    zoom: integerField('Target zoom level', 1, 21)
  }, ['zoom']);
  var TRAVEL_MODE_PARAMS = schema({
    travel_mode: travelModeField()
  }, ['travel_mode']);

  function schema(properties, required) {
    var out = {
      type: 'object',
      properties: properties || {},
      additionalProperties: false
    };
    if (required && required.length) { out.required = required; }
    return out;
  }

  function stringField(description) {
    return { type: 'string', minLength: 1, description: description };
  }

  function integerField(description, minimum, maximum) {
    return {
      type: 'integer',
      minimum: minimum === undefined ? -INT_LIMIT : minimum,
      maximum: maximum === undefined ? INT_LIMIT : maximum,
      description: description
    };
  }

  function travelModeField() {
    return {
      type: 'string',
      enum: ['driving', 'transit', 'walking', 'bicycling'],
      description: 'Travel mode'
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
      reason: reason || 'gmaps-handler-unavailable',
      fellBackToDom: true
    });
  }

  function isObject(value) {
    return !!value && typeof value === 'object' && !Array.isArray(value);
  }

  function list(value) {
    return Array.isArray(value) ? value : [];
  }

  function str(value) {
    return value === undefined || value === null ? '' : String(value);
  }

  function finiteNumber(value, fallbackValue) {
    var n = Number(value);
    return Number.isFinite(n) ? n : fallbackValue;
  }

  function intValue(value, fallbackValue, min, max) {
    var n = Number(value);
    if (!Number.isFinite(n)) { n = fallbackValue; }
    n = Math.floor(n);
    if (min !== undefined && n < min) { n = min; }
    if (max !== undefined && n > max) { n = max; }
    return n;
  }

  function enc(value) {
    return encodeURIComponent(str(value));
  }

  function travelMode(value) {
    var mode = str(value) || 'driving';
    return /^(driving|transit|walking|bicycling)$/.test(mode) ? mode : 'driving';
  }

  function buildSearchPath(query, lat, lng, zoom) {
    var q = enc(query);
    if (Number.isFinite(Number(lat)) && Number.isFinite(Number(lng))) {
      return '/maps/search/' + q + '/@' + Number(lat) + ',' + Number(lng) + ',' + intValue(zoom, 15, 1, 21) + 'z';
    }
    return '/maps/search/' + q;
  }

  function buildDirectionsPath(origin, destination, mode) {
    var modeMap = { driving: '0', transit: '1', walking: '2', bicycling: '3' };
    var code = modeMap[travelMode(mode)] || '0';
    return '/maps/dir/' + enc(origin) + '/' + enc(destination) + '/data=!4m2!4m1!3e' + code;
  }

  function buildPlacePath(query) {
    return '/maps/place/' + enc(query);
  }

  function buildLocationPath(lat, lng, zoom) {
    return '/maps/@' + finiteNumber(lat, 0) + ',' + finiteNumber(lng, 0) + ',' + intValue(zoom, 15, 1, 21) + 'z';
  }

  function buildMapUrl(args) {
    args = args || {};
    if (args.type === 'location') {
      return ORIGIN + buildLocationPath(args.lat, args.lng, args.zoom);
    }
    if (args.type === 'search') {
      return ORIGIN + buildSearchPath(args.query || '', args.lat, args.lng, args.zoom);
    }
    if (args.type === 'place') {
      return ORIGIN + buildPlacePath(args.query || '');
    }
    if (args.type === 'directions') {
      return ORIGIN + buildDirectionsPath(args.origin || '', args.destination || args.query || '', args.travel_mode);
    }
    return ORIGIN + '/maps';
  }

  function ok(data, status) {
    return { success: true, status: status || 200, data: data };
  }

  function htmlSpec(url) {
    return {
      url: url,
      method: 'GET',
      headers: { 'Accept': MAPS_DOCUMENT_ACCEPT },
      body: null,
      query: {},
      authStrategy: 'same-origin-cookie',
      origin: ORIGIN,
      extract: null
    };
  }

  function resultFailed(result) {
    var status = Number(result && result.status || 0);
    return !result || result.success !== true || result.redirected || status === 401 || status === 403 || status >= 400;
  }

  function resultText(result) {
    if (!result) { return ''; }
    if (typeof result.text === 'string') { return result.text; }
    if (typeof result.body === 'string') { return result.body; }
    if (typeof result.data === 'string') { return result.data; }
    if (isObject(result.data) || Array.isArray(result.data)) {
      try { return JSON.stringify(result.data); } catch (e) { return ''; }
    }
    return '';
  }

  async function readPage(slug, action, args, ctx) {
    if (!ctx || typeof ctx.executeBoundPageRead !== 'function') {
      return fallback(slug, 'gmaps-page-read-primitive-unavailable');
    }
    return ctx.executeBoundPageRead({
      origin: ORIGIN,
      namespace: 'gmaps',
      action: action,
      args: args || {}
    }, ctx.tabId);
  }

  function extractState(text) {
    var match = str(text).match(/window\.APP_INITIALIZATION_STATE\s*=\s*(\[[\s\S]*?\]);\s*(?:window|var|<\/script>)/);
    if (!match || !match[1]) { return null; }
    try { return JSON.parse(match[1]); } catch (e) { return null; }
  }

  function extractEmbeddedData(state) {
    var inner = state && state[3];
    if (!Array.isArray(inner)) { return null; }
    for (var i = 0; i < inner.length; i++) {
      if (typeof inner[i] === 'string' && inner[i].length > 100) {
        try { return JSON.parse(inner[i].replace(/^\)\]\}'\n/, '')); } catch (e) { /* try next */ }
      }
    }
    return null;
  }

  function mapPlaceDetail(raw) {
    raw = raw || {};
    return {
      name: str(raw.name),
      place_id: str(raw.place_id),
      address: str(raw.address),
      lat: finiteNumber(raw.lat, 0),
      lng: finiteNumber(raw.lng, 0),
      rating: finiteNumber(raw.rating, 0),
      review_count: finiteNumber(raw.review_count, 0),
      phone: str(raw.phone),
      website: str(raw.website),
      type: str(raw.type),
      price_level: str(raw.price_level),
      hours: list(raw.hours).map(str),
      url: str(raw.url)
    };
  }

  function extractPlaceFromState(state, query, url) {
    var data = extractEmbeddedData(state);
    if (!data) { return { name: query, url: url }; }
    var first = data[0];
    if (!Array.isArray(first) || first.length < 2) { return { name: query, url: url }; }

    var out = {
      name: typeof first[1] === 'string' ? first[1] : query,
      place_id: typeof first[0] === 'string' ? first[0] : '',
      lat: 0,
      lng: 0,
      url: url
    };
    var viewport = first[2];
    if (Array.isArray(viewport) && Array.isArray(viewport[0]) && viewport[0].length >= 3) {
      if (typeof viewport[0][2] === 'number') { out.lat = viewport[0][2]; }
      if (typeof viewport[0][1] === 'number') { out.lng = viewport[0][1]; }
    }
    var coords = first[3];
    if (Array.isArray(coords) && coords.length >= 4) {
      if (typeof coords[2] === 'number' && typeof coords[3] === 'number') {
        out.lat = coords[2];
        out.lng = coords[3];
      }
    }
    return out;
  }

  // Runs in the page. Maps keeps the centre in its address as @lat,lng,15z. In satellite view the third
  // number is the height of the ground in view, such as 1500m. Street View and tilted views have no zoom
  // level. Until Maps has put a centre there, the page's inline start state has it.
  function readMapPageInPage(request) {
    const kit = globalThis.FsbPageKit.open(request);
    const path = globalThis.location.pathname;
    if (!/^\/maps(?:\/|$)/.test(path)) { return kit.failure('gmaps-page-required'); }
    const inline = (name, pattern) => {
      const found = kit.inlineScripts(name).map(text => pattern.exec(text)).find(Boolean);
      return found && kit.parseJson(found[1]);
    };
    // Each zoom level halves the metres per pixel, from 156543 on the equator at level 0.
    const zoomFor = (lat, metres, pixels) => {
      const zoom = Math.log2(156543 * Math.cos(lat * Math.PI / 180) * pixels / metres);
      return Math.round(Math.min(Math.max(zoom, 1), 21) * 10) / 10;
    };
    const shown = /\/@(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?),(\d+(?:\.\d+)?)([a-z])/.exec(path);
    let center = null;
    if (shown) {
      center = { lat: Number(shown[1]), lng: Number(shown[2]) };
      if (shown[4] === 'z') { center.zoom = Number(shown[3]); }
      if (shown[4] === 'm') { center.zoom = zoomFor(center.lat, Number(shown[3]), globalThis.innerHeight); }
    } else {
      // It opens with [[altitude, longitude, latitude], tilt, [1024, 768], field of view].
      const start = inline('APP_INITIALIZATION_STATE', /window\.APP_INITIALIZATION_STATE\s*=\s*\[(\[(?:[^\[\]]|\[[^\[\]]*\])*\])/);
      const camera = start?.[0];
      if ([0, 1, 2].every(index => Number.isFinite(camera?.[index]))) {
        center = { lat: camera[2], lng: camera[1] };
        // A map is seen at 13.1 degrees. Street View is wider and has no zoom level.
        if (start[3] === 13.1) {
          center.zoom = zoomFor(center.lat, 2 * camera[0] * Math.tan(13.1 / 2 * Math.PI / 180), 768);
        }
      }
    }
    // The page's own search route carries its account, language and region.
    const searchPath = inline('APP_OPTIONS', /window\.APP_OPTIONS\s*=\s*\[[^\[]*\[("\/search\?[^"]*")/) || '';
    return { success: true, data: { center: center, searchPath: searchPath } };
  }

  async function searchPlacesInPage(request) {
    const kit = globalThis.FsbPageKit.open(request);
    const reply = await kit.fetchJson(request.url, { xssiPrefix: ")]}'" });
    if (!reply.success) { return reply; }
    const text = value => typeof value === 'string' ? value : '';
    const number = value => Number.isFinite(value) ? value : 0;
    const rows = reply.data?.[0]?.[1];
    if (!Array.isArray(rows) || !rows.length) { return kit.failure('gmaps-search-shape-mismatch'); }
    const places = rows.map(row => row?.[14]).filter(place => text(place?.[11]));
    // Maps answers an empty search with one row that has an event ID, but no route (4), list header (10) or place (14).
    const isEmpty = rows.length === 1 && text(rows[0]?.[8]) && ![4, 10, 14].some(index => rows[0][index]);
    if (!places.length && !isEmpty) { return kit.failure('gmaps-search-shape-mismatch'); }
    const isFirst = (place, index) => !place[10] || places.findIndex(other => other[10] === place[10]) === index;
    const found = places.filter(isFirst).slice(0, request.limit).map(place => ({
      name: place[11],
      place_id: text(place[10]),
      address: Array.isArray(place[2]) ? place[2].filter(text).join(', ') : '',
      rating: number(place[4]?.[7]),
      review_count: number(place[4]?.[8]),
      type: text(place[13]?.[0]),
      lat: number(place[9]?.[2]),
      lng: number(place[9]?.[3]),
      // For example "Closed", a middle dot and the next opening time.
      open_now: text(place[203]?.[1]?.[4]?.[0]).split(/[\u00b7\u22c5]/)[0].trim(),
      price_level: ''
    }));
    // Maps gives no total, so a full list may go on.
    return { success: true, status: reply.status, data: { places: found, may_have_more: places.length >= request.limit } };
  }

  function hasInvalidArguments(args) {
    var words = args.query === undefined ? args.category : args.query;
    return (words !== undefined && !words.trim()) || Math.abs(args.lat) > 90 || Math.abs(args.lng) > 180 || args.radius < 1;
  }

  // A missing coordinate or zoom comes from the map on screen.
  function targetArea(args, center) {
    return {
      lat: args.lat === undefined && center ? center.lat : args.lat,
      lng: args.lng === undefined && center ? center.lng : args.lng,
      zoom: args.zoom === undefined && center ? center.zoom : args.zoom
    };
  }

  function centerMissing(ctx) {
    return fallback(ctx.slug, 'gmaps-map-center-unavailable');
  }

  function mapUrl(path) {
    return ok({ url: ORIGIN + path, success: true, navigated: false });
  }

  function searchView(query, args, page, ctx) {
    var area = targetArea(args, page.center);
    if ((area.lat === undefined) !== (area.lng === undefined)) { return centerMissing(ctx); }
    return mapUrl(buildSearchPath(query, area.lat, area.lng, area.zoom));
  }

  function shareLocation(args, page, ctx) {
    var area = targetArea(args, page.center);
    if (area.lat === undefined || area.lng === undefined) { return centerMissing(ctx); }
    return ok({
      url: ORIGIN + buildLocationPath(area.lat, area.lng, area.zoom),
      lat: area.lat,
      lng: area.lng,
      zoom: intValue(area.zoom, 15, 1, 21)
    });
  }

  function layerView(args, page, ctx) {
    var center = page.center;
    if (!center) { return centerMissing(ctx); }
    return mapUrl('/maps/@' + center.lat + ',' + center.lng + ',' + (center.zoom === undefined ? 15 : center.zoom) +
      'z/data=!5m1!1e' + LAYER_CODES[args.layer]);
  }

  function zoomView(args, page, ctx) {
    var center = page.center;
    return center ? mapUrl(buildLocationPath(center.lat, center.lng, args.zoom)) : centerMissing(ctx);
  }

  async function searchPlaces(args, page, ctx) {
    var area = targetArea(args, page.center);
    if (area.lat === undefined || area.lng === undefined) { return centerMissing(ctx); }
    if (!page.searchPath) { return fallback(ctx.slug, 'gmaps-search-route-missing'); }
    var limit = args.max_results || 10;
    // The request takes a camera altitude. This one shows the radius above and below the centre.
    var altitude = Math.round((args.radius || 5000) / Math.tan(SEARCH_HALF_VIEW));
    var url = new URL(page.searchPath, ORIGIN);
    // Signed out, a page opened with authuser=1 lists 0 and then 1. Nothing shows which one Google would use.
    if (new Set(url.searchParams.getAll('authuser')).size > 1) { return fallback(ctx.slug, 'gmaps-account-ambiguous'); }
    url.searchParams.set('q', args.query);
    url.searchParams.set('pb', '!4m12!1m3!1d' + altitude + '!2d' + area.lng + '!3d' + area.lat + '!2m3!1f0!2f0!3f0' +
      SEARCH_VIEWPORT + '!7i' + limit + '!8i0' + SEARCH_FIELDS);
    var result = await ctx.runInPage(searchPlacesInPage, { url: url.href, limit: limit });
    if (result.success) { result.data.query = args.query; }
    return result;
  }

  var placeDocument = Object.freeze({
    endpoint: '/maps/place/{{query}}',
    accept: MAPS_DOCUMENT_ACCEPT,
    queryKeys: Object.freeze(['authuser', 'hl', 'gl', 'entry']),
    pathPattern: /^\/maps\/place\/[^/]+$/,
    bind: function(args) {
      return ORIGIN + buildPlacePath(args.query || '') + '?authuser=0&hl=en&gl=us&entry=ttu';
    },
    decode: function(result, args) {
      var slug = 'gmaps.get_place_details';
      if (resultFailed(result)) { return fallback(slug, 'gmaps-place-details-request-failed'); }
      var state = extractState(resultText(result));
      if (!state) { return fallback(slug, 'gmaps-place-state-missing'); }
      var query = args.query || '';
      return ok({
        place: mapPlaceDetail(extractPlaceFromState(state, query, ORIGIN + buildPlacePath(query)))
      }, result.status);
    }
  });

  async function handlePlaceDetails(args, ctx) {
    var slug = 'gmaps.get_place_details';
    args = args || {};
    if (!ctx || typeof ctx.executeBoundSpec !== 'function') {
      return fallback(slug, 'gmaps-execute-bound-spec-unavailable');
    }
    var result = await ctx.executeBoundSpec(htmlSpec(placeDocument.bind(args)), ctx.tabId);
    return placeDocument.decode(result, args);
  }

  function directRead(params, fn) {
    return {
      tier: 'T1a',
      origin: ORIGIN,
      sideEffectClass: 'read',
      params: params,
      async handle(args) {
        return ok(fn(args || {}));
      }
    };
  }

  function pageRead(slug, params, action) {
    return {
      tier: 'T1a',
      origin: ORIGIN,
      sideEffectClass: 'read',
      params: params,
      async handle(args, ctx) {
        return readPage(slug, action, args || {}, ctx);
      }
    };
  }

  // A read of the selected Maps tab. Every one starts from the map on screen.
  function mapRead(action, params, run, requests) {
    var slug = 'gmaps.' + action;
    return {
      tier: 'T1a',
      origin: ORIGIN,
      sideEffectClass: 'read',
      params: params,
      boundRead: {
        requests: requests || [],
        execute: async function(args, ctx) {
          if (hasInvalidArguments(args)) {
            return typedRecipeError('RECIPE_SCHEMA_INVALID', { slug: slug, reason: 'invalid-gmaps-arguments' });
          }
          var page = await ctx.runInPage(readMapPageInPage);
          return page.success ? run(args, page.data, ctx) : page;
        }
      },
      async handle(args, ctx) {
        return readPage(slug, action, args, ctx);
      }
    };
  }

  function readHandler(params, fn) {
    return {
      tier: 'T1a',
      origin: ORIGIN,
      sideEffectClass: 'read',
      params: params,
      handle: fn
    };
  }

  function guarded(slug, params) {
    return {
      tier: 'T1a',
      origin: ORIGIN,
      sideEffectClass: 'write',
      params: params,
      async handle() {
        return fallback(slug, 'unverified-gmaps-set-travel-mode-mutation');
      }
    };
  }

  var handlers = {
    'gmaps.get_current_view': pageRead('gmaps.get_current_view', EMPTY_PARAMS, 'get_current_view'),
    'gmaps.get_directions_info': pageRead('gmaps.get_directions_info', EMPTY_PARAMS, 'get_directions_info'),
    'gmaps.get_directions_url': directRead(DIRECTIONS_PARAMS, function(args) {
      return { url: ORIGIN + buildDirectionsPath(args.origin, args.destination, args.travel_mode) };
    }),
    'gmaps.get_map_url': directRead(MAP_URL_PARAMS, function(args) {
      return { url: buildMapUrl(args) };
    }),
    'gmaps.get_place_details': readHandler(QUERY_PARAMS, handlePlaceDetails),
    'gmaps.get_place_url': directRead(QUERY_PARAMS, function(args) {
      return { url: ORIGIN + buildPlacePath(args.query) };
    }),
    'gmaps.navigate_to_directions': directRead(DIRECTIONS_PARAMS, function(args) {
      return { url: ORIGIN + buildDirectionsPath(args.origin, args.destination, args.travel_mode), success: true, navigated: false };
    }),
    'gmaps.navigate_to_location': directRead(LOCATION_PARAMS, function(args) {
      return { url: ORIGIN + buildLocationPath(args.lat, args.lng, args.zoom), success: true, navigated: false };
    }),
    'gmaps.navigate_to_place': directRead(QUERY_PARAMS, function(args) {
      return { url: ORIGIN + buildPlacePath(args.query), success: true, navigated: false };
    }),
    'gmaps.navigate_to_search': mapRead('navigate_to_search', SEARCH_PARAMS, function(args, page, ctx) {
      return searchView(args.query, args, page, ctx);
    }),
    'gmaps.search_nearby': mapRead('search_nearby', NEARBY_PARAMS, function(args, page, ctx) {
      return searchView(args.category + ' nearby', args, page, ctx);
    }),
    'gmaps.search_places': mapRead('search_places', SEARCH_PLACES_PARAMS, searchPlaces, [
      { method: 'GET', origin: ORIGIN, path: '/search', query: { tbm: ['map'] } }
    ]),
    'gmaps.set_travel_mode': guarded('gmaps.set_travel_mode', TRAVEL_MODE_PARAMS),
    'gmaps.share_location': mapRead('share_location', OPTIONAL_LOCATION_PARAMS, shareLocation),
    'gmaps.toggle_layer': mapRead('toggle_layer', LAYER_PARAMS, layerView),
    'gmaps.zoom_map': mapRead('zoom_map', ZOOM_PARAMS, zoomView)
  };

  handlers['gmaps.get_place_details'].documentRead = placeDocument;

  if (global.FsbCapabilityCatalog && typeof global.FsbCapabilityCatalog.registerHandler === 'function') {
    for (var slug in handlers) {
      if (Object.prototype.hasOwnProperty.call(handlers, slug)) {
        global.FsbCapabilityCatalog.registerHandler(slug, {
          tier: 'T1a',
          handler: handlers[slug],
          origin: ORIGIN,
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

  global.FsbHandlerGmaps = handlers;

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = handlers;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this);
