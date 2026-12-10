(function (global) {
  'use strict';

  // Eventbrite capability definitions. Direct read transport has no confirmed vendor contract.

  var ORIGIN = 'https://www.eventbrite.com';
  var SERVICE = 'www.eventbrite.com';
  var INT_LIMIT = 9007199254740991;

  var SEARCH_PARAMS = schema({
    keyword: { type: 'string', minLength: 1, description: 'Event, organizer, or topic to search for' },
    city: { type: 'string', description: 'City to filter events by' },
    start_date: { type: 'string', description: 'Earliest event date (YYYY-MM-DD)' },
    end_date: { type: 'string', description: 'Latest event date (YYYY-MM-DD)' }
  }, ['keyword']);

  var EVENT_PARAMS = schema({
    event_id: { type: 'string', minLength: 1, description: 'The event ID to fetch' }
  }, ['event_id']);

  var ORDERS_PARAMS = schema({
    status: { type: 'string', enum: ['upcoming', 'past', 'cancelled'], description: 'Filter orders by status' },
    limit: integerSchema('Maximum number of orders to return', 1, 50)
  }, []);

  var REGISTER_PARAMS = schema({
    event_id: { type: 'string', minLength: 1, description: 'The event to register for' },
    ticket_type_id: { type: 'string', minLength: 1, description: 'The ticket type to purchase' },
    quantity: integerSchema('Number of tickets to register', 1, INT_LIMIT)
  }, ['event_id', 'ticket_type_id', 'quantity']);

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
      reason: reason || 'eventbrite-api-shape-mismatch',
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
        return fallback(slug, 'eventbrite-read-transport-unconfirmed');
      }
    };
  }

  function guarded(slug, sideEffectClass, params, reason) {
    return {
      tier: 'T1a',
      origin: ORIGIN,
      sideEffectClass: sideEffectClass,
      params: params,
      async handle() {
        return fallback(slug, reason);
      }
    };
  }

  var handlers = {
    'eventbrite.search_events': unavailableRead('eventbrite.search_events', SEARCH_PARAMS),
    'eventbrite.get_event': unavailableRead('eventbrite.get_event', EVENT_PARAMS),
    'eventbrite.list_orders': unavailableRead('eventbrite.list_orders', ORDERS_PARAMS),
    'eventbrite.register_for_event': guarded(
      'eventbrite.register_for_event',
      'write',
      REGISTER_PARAMS,
      'unverified-eventbrite-register-for-event-payment-mutation'
    )
  };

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

  global.FsbHandlerEventbrite = handlers;

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = handlers;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this);
