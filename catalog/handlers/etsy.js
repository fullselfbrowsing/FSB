(function (global) {
  'use strict';

  // Etsy capability definitions. Direct read transport has no confirmed vendor contract.

  var ETSY_ORIGIN = 'https://www.etsy.com';
  var ETSY_SERVICE = 'www.etsy.com';
  var INT_LIMIT = 9007199254740991;

  var SEARCH_PARAMS = schema({
    query: { type: 'string', minLength: 1, description: 'Search keywords (item name, material, or style)' },
    category: { type: 'string', description: 'Category to filter by' },
    sort: {
      type: 'string',
      enum: ['relevance', 'price_low_to_high', 'price_high_to_low', 'newest'],
      description: 'Result ordering'
    },
    limit: integerSchema('Maximum number of listings to return', 1, 50)
  }, ['query']);

  var LISTING_PARAMS = schema({
    listing_id: { type: 'string', minLength: 1, description: 'The Etsy listing ID to fetch' }
  }, ['listing_id']);

  var LIST_ORDERS_PARAMS = schema({
    status: {
      type: 'string',
      enum: ['paid', 'shipped', 'delivered', 'cancelled'],
      description: 'Filter orders by status'
    },
    limit: integerSchema('Maximum number of orders to return', 1, 50)
  });

  var ADD_TO_CART_PARAMS = schema({
    listing_id: { type: 'string', minLength: 1, description: 'The listing ID to add to the cart' },
    quantity: integerSchema('Quantity to add (default 1)', 1, INT_LIMIT),
    variation: { type: 'string', description: 'Optional product variation (size, color)' }
  }, ['listing_id']);

  var CHECKOUT_PARAMS = schema({
    shipping_address: { type: 'string', minLength: 1, description: 'The address to ship to' },
    payment_method_id: { type: 'string', description: 'Optional saved payment method ID to charge' }
  }, ['shipping_address']);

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
      reason: reason || 'etsy-same-origin-shape-mismatch',
      fellBackToDom: true
    });
  }

  function unavailableRead(slug, params) {
    return {
      tier: 'T1a',
      origin: ETSY_ORIGIN,
      sideEffectClass: 'read',
      executionAvailable: false,
      params: params,
      async handle() {
        return fallback(slug, 'etsy-read-transport-unconfirmed');
      }
    };
  }

  function guarded(slug, params, reason) {
    return {
      tier: 'T1a',
      origin: ETSY_ORIGIN,
      sideEffectClass: 'write',
      params: params,
      async handle() {
        return fallback(slug, reason);
      }
    };
  }

  var handlers = {
    'etsy.search_listings': unavailableRead('etsy.search_listings', SEARCH_PARAMS),
    'etsy.get_listing': unavailableRead('etsy.get_listing', LISTING_PARAMS),
    'etsy.list_orders': unavailableRead('etsy.list_orders', LIST_ORDERS_PARAMS),
    'etsy.add_to_cart': guarded(
      'etsy.add_to_cart',
      ADD_TO_CART_PARAMS,
      'unverified-etsy-add-to-cart-mutation'
    ),
    'etsy.checkout': guarded(
      'etsy.checkout',
      CHECKOUT_PARAMS,
      'unverified-etsy-checkout-payment-mutation'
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
            service: ETSY_SERVICE,
            sideEffectClass: handlers[slug].sideEffectClass,
            params: handlers[slug].params
          }
        });
      }
    }
  }

  global.FsbHandlerEtsy = handlers;
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = handlers;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this);
