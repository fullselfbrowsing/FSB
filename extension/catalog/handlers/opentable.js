(function (global) {
  'use strict';

  // OpenTable capability definitions. Direct read transport has no confirmed vendor contract.

  var ORIGIN = 'https://www.opentable.com';
  var SERVICE = 'www.opentable.com';
  var INT_LIMIT = 9007199254740991;
  var FALLBACK_CODE = 'RECIPE_DOM_FALLBACK_PENDING';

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

  function unavailableRead(slug, params) {
    return {
      tier: 'T1a',
      origin: ORIGIN,
      sideEffectClass: 'read',
      executionAvailable: false,
      params: params,
      async handle() {
        return fallback(slug, 'opentable-read-transport-unconfirmed');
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
    'opentable.search_restaurants': unavailableRead('opentable.search_restaurants', SEARCH_PARAMS),
    'opentable.get_restaurant': unavailableRead('opentable.get_restaurant', RESTAURANT_PARAMS),
    'opentable.list_reservations': unavailableRead('opentable.list_reservations', RESERVATIONS_PARAMS),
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
