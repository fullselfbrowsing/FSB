(function (global) {
  'use strict';

  // Shopify capability definitions. Direct read transport has no confirmed vendor contract.

  var ORIGIN = 'https://admin.shopify.com';
  var SERVICE = 'shopify.com';
  var INT_LIMIT = 9007199254740991;
  var FALLBACK_CODE = 'RECIPE_DOM_FALLBACK_PENDING';

  var LIST_PRODUCTS_PARAMS = schema({
    collection: { type: 'string', description: 'Collection handle or ID to filter by' },
    query: { type: 'string', description: 'Search term to filter products by title' },
    limit: integerSchema('Maximum number of products to return', 1, 100)
  }, []);
  var GET_PRODUCT_PARAMS = schema({
    product_id: { type: 'string', minLength: 1, description: 'The product ID to retrieve' }
  }, ['product_id']);
  var LIST_ORDERS_PARAMS = schema({
    status: { type: 'string', enum: ['open', 'closed', 'cancelled', 'any'], description: 'Filter orders by status' },
    limit: integerSchema('Maximum number of orders to return', 1, 100)
  }, []);
  var CREATE_ORDER_PARAMS = schema({
    line_items: {
      minItems: 1,
      type: 'array',
      items: schema({
        variant_id: { type: 'string', description: 'The product variant ID' },
        quantity: integerSchema('Quantity of this variant', 1, INT_LIMIT)
      }, ['variant_id', 'quantity']),
      description: 'The line items to order'
    },
    shipping_address: { type: 'string', minLength: 1, description: 'The address to ship to' },
    payment_method_id: { type: 'string', description: 'Optional saved payment method ID to charge' }
  }, ['line_items', 'shipping_address']);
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
    return typedRecipeError(FALLBACK_CODE, {
      slug: slug,
      reason: reason || 'shopify-auth-or-shape-mismatch',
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
        return fallback(slug, 'shopify-read-transport-unconfirmed');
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
    'shopify.list_products': unavailableRead('shopify.list_products', LIST_PRODUCTS_PARAMS),
    'shopify.get_product': unavailableRead('shopify.get_product', GET_PRODUCT_PARAMS),
    'shopify.list_orders': unavailableRead('shopify.list_orders', LIST_ORDERS_PARAMS),
    'shopify.create_order': guarded('shopify.create_order', 'write', CREATE_ORDER_PARAMS, 'unverified-shopify-create-order-payment-mutation'),
    'shopify.cancel_order': guarded('shopify.cancel_order', 'destructive', CANCEL_ORDER_PARAMS, 'unverified-shopify-cancel-order-destructive-mutation')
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

  global.FsbHandlerShopify = handlers;

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = handlers;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this);
