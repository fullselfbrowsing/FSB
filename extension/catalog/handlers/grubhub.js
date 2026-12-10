(function (global) {
  'use strict';

  // Grubhub capability definitions. Direct read transport has no confirmed vendor contract.

  var GRUBHUB_ORIGIN = 'https://www.grubhub.com';
  var GRUBHUB_SERVICE = 'www.grubhub.com';
  var INT_LIMIT = 9007199254740991;

  var LIST_RESTAURANTS_PARAMS = schema({
    address: { type: 'string', description: 'Delivery address to find restaurants for' },
    query: { type: 'string', description: 'Search term (cuisine, dish, or restaurant name)' },
    limit: integerSchema('Maximum number of restaurants to return', 1, 50)
  });
  var GET_RESTAURANT_PARAMS = schema({
    restaurant_id: { type: 'string', minLength: 1, description: 'The restaurant ID to fetch' }
  }, ['restaurant_id']);
  var LIST_ORDERS_PARAMS = schema({
    status: {
      type: 'string',
      enum: ['active', 'completed', 'cancelled'],
      description: 'Filter orders by status'
    },
    limit: integerSchema('Maximum number of orders to return', 1, 50)
  });
  var PLACE_ORDER_PARAMS = schema({
    restaurant_id: { type: 'string', minLength: 1, description: 'The restaurant to order from' },
    items: {
      type: 'array',
      minItems: 1,
      items: schema({
        item_id: { type: 'string', description: 'Menu item ID' },
        quantity: integerSchema('Quantity of this item', 1, INT_LIMIT)
      }, ['item_id', 'quantity']),
      description: 'The cart items to order'
    },
    delivery_address: { type: 'string', minLength: 1, description: 'The address to deliver to' },
    tip_amount: { type: 'number', description: 'Optional tip amount in dollars' }
  }, ['restaurant_id', 'items', 'delivery_address']);
  var CANCEL_ORDER_PARAMS = schema({
    order_id: { type: 'string', minLength: 1, description: 'The order ID to cancel' },
    reason: { type: 'string', description: 'Optional cancellation reason' }
  }, ['order_id']);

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
      reason: reason || 'grubhub-shape-mismatch',
      fellBackToDom: true
    });
  }

  function unavailableRead(slug, params) {
    return {
      tier: 'T1a',
      origin: GRUBHUB_ORIGIN,
      sideEffectClass: 'read',
      executionAvailable: false,
      params: params,
      async handle() {
        return fallback(slug, 'grubhub-read-transport-unconfirmed');
      }
    };
  }

  function guarded(slug, sideEffectClass, params, reason) {
    return {
      tier: 'T1a',
      origin: GRUBHUB_ORIGIN,
      sideEffectClass: sideEffectClass,
      params: params,
      async handle() {
        return fallback(slug, reason);
      }
    };
  }

  var handlers = {
    'grubhub.list_restaurants': unavailableRead('grubhub.list_restaurants', LIST_RESTAURANTS_PARAMS),
    'grubhub.get_restaurant': unavailableRead('grubhub.get_restaurant', GET_RESTAURANT_PARAMS),
    'grubhub.list_orders': unavailableRead('grubhub.list_orders', LIST_ORDERS_PARAMS),
    'grubhub.place_order': guarded(
      'grubhub.place_order',
      'write',
      PLACE_ORDER_PARAMS,
      'unverified-grubhub-paid-order-mutation'
    ),
    'grubhub.cancel_order': guarded(
      'grubhub.cancel_order',
      'destructive',
      CANCEL_ORDER_PARAMS,
      'unverified-grubhub-cancel-order-mutation'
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
            service: GRUBHUB_SERVICE,
            sideEffectClass: handlers[slug].sideEffectClass,
            params: handlers[slug].params
          }
        });
      }
    }
  }

  global.FsbHandlerGrubhub = handlers;
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = handlers;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this);
