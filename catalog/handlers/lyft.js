(function (global) {
  'use strict';

  // Lyft capability definitions. Direct read transport has no confirmed vendor contract.

  var LYFT_ORIGIN = 'https://www.lyft.com';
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
    'lyft.list_ride_types': unavailableRead('lyft.list_ride_types', RIDE_TYPES_PARAMS),
    'lyft.get_ride_estimate': unavailableRead('lyft.get_ride_estimate', ESTIMATE_PARAMS),
    'lyft.list_rides': unavailableRead('lyft.list_rides', RIDES_PARAMS),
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
