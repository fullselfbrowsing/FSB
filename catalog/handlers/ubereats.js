(function (global) {
  'use strict';

  // Uber Eats capability definitions. Direct read transport has no confirmed vendor contract.

  var UBEREATS_ORIGIN = 'https://www.ubereats.com';
  var UBEREATS_SERVICE = 'www.ubereats.com';
  var INT_LIMIT = 9007199254740991;

  var LIST_RESTAURANTS_PARAMS = schema({
    address: { description: 'Delivery address to find restaurants for', type: 'string' },
    query: { description: 'Search term (cuisine, dish, or restaurant name)', type: 'string' },
    limit: integerSchema('Maximum number of restaurants to return', 1, 50)
  });
  var RESTAURANT_ID_PARAMS = schema({
    restaurant_id: {
      type: 'string',
      minLength: 1,
      description: 'The restaurant ID to fetch the menu for'
    }
  }, ['restaurant_id']);
  var LIST_ORDERS_PARAMS = schema({
    status: {
      description: 'Filter orders by status',
      type: 'string',
      enum: ['active', 'completed', 'cancelled']
    },
    limit: integerSchema('Maximum number of orders to return', 1, 50)
  });
  var CANCEL_ORDER_PARAMS = schema({
    order_id: { type: 'string', minLength: 1, description: 'The order ID to cancel' },
    reason: { description: 'Optional cancellation reason', type: 'string' }
  }, ['order_id']);
  var PLACE_ORDER_PARAMS = schema({
    restaurant_id: { type: 'string', minLength: 1, description: 'The restaurant to order from' },
    items: {
      minItems: 1,
      type: 'array',
      items: schema({
        item_id: { type: 'string', description: 'Menu item ID' },
        quantity: integerSchema('Quantity of this item', 1, INT_LIMIT)
      }, ['item_id', 'quantity']),
      description: 'The cart items to order'
    },
    delivery_address: { type: 'string', minLength: 1, description: 'The address to deliver to' },
    tip_amount: { description: 'Optional tip amount in dollars', type: 'number' }
  }, ['restaurant_id', 'items', 'delivery_address']);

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
      reason: reason || 'ubereats-api-shape-mismatch',
      fellBackToDom: true
    });
  }

  function unavailableRead(slug, params) {
    return {
      tier: 'T1a',
      origin: UBEREATS_ORIGIN,
      sideEffectClass: 'read',
      executionAvailable: false,
      params: params,
      async handle() {
        return fallback(slug, 'ubereats-read-transport-unconfirmed');
      }
    };
  }

  function guarded(slug, sideEffectClass, params, reason) {
    return {
      tier: 'T1a',
      origin: UBEREATS_ORIGIN,
      sideEffectClass: sideEffectClass,
      params: params,
      async handle() {
        return fallback(slug, reason);
      }
    };
  }

  var handlers = {
    'ubereats.list_restaurants': unavailableRead('ubereats.list_restaurants', LIST_RESTAURANTS_PARAMS),
    'ubereats.get_menu': unavailableRead('ubereats.get_menu', RESTAURANT_ID_PARAMS),
    'ubereats.list_orders': unavailableRead('ubereats.list_orders', LIST_ORDERS_PARAMS),
    'ubereats.place_order': guarded(
      'ubereats.place_order',
      'write',
      PLACE_ORDER_PARAMS,
      'unverified-ubereats-place-order-payment-mutation'
    ),
    'ubereats.cancel_order': guarded(
      'ubereats.cancel_order',
      'destructive',
      CANCEL_ORDER_PARAMS,
      'unverified-ubereats-cancel-order-mutation'
    )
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
            service: UBEREATS_SERVICE,
            sideEffectClass: handlers[slug].sideEffectClass,
            params: handlers[slug].params
          }
        });
      }
    }
  }

  global.FsbHandlerUbereats = handlers;
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = handlers;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this);
