(function (global) {
  'use strict';

  // Kayak capability definitions. Direct read transport has no confirmed vendor contract.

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
    'kayak.search_flights': unavailableRead('kayak.search_flights', FLIGHT_PARAMS),
    'kayak.search_hotels': unavailableRead('kayak.search_hotels', HOTEL_PARAMS),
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
