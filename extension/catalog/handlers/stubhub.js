(function (global) {
  'use strict';

  // StubHub capability definitions. Direct read transport has no confirmed vendor contract.

  var STUBHUB_ORIGIN = 'https://www.stubhub.com';
  var STUBHUB_SERVICE = 'www.stubhub.com';
  var INT_LIMIT = 9007199254740991;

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
      reason: reason || 'stubhub-json-shape-mismatch',
      fellBackToDom: true
    });
  }

  function unavailableRead(slug, params) {
    return {
      tier: 'T1a',
      origin: STUBHUB_ORIGIN,
      sideEffectClass: 'read',
      executionAvailable: false,
      params: params,
      async handle() {
        return fallback(slug, 'stubhub-read-transport-unconfirmed');
      }
    };
  }

  var handlers = {
    'stubhub.search_events': unavailableRead('stubhub.search_events', SEARCH_PARAMS),
    'stubhub.get_listing': unavailableRead('stubhub.get_listing', LISTING_PARAMS),
    'stubhub.list_orders': unavailableRead('stubhub.list_orders', ORDERS_PARAMS)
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
