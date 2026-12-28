(function (global) {
  'use strict';

  // Shopify Admin reads for the store that the selected tab shows, plus guarded order writes.

  var ORIGIN = 'https://admin.shopify.com';
  var SERVICE = 'shopify.com';
  var INT_LIMIT = 9007199254740991;
  var FALLBACK_CODE = 'RECIPE_DOM_FALLBACK_PENDING';
  // The REST Admin API returns this many rows without a limit.
  var DEFAULT_LIMIT = 50;
  // The REST Admin API returns at most this many variants of a product.
  var VARIANT_CAP = 100;
  // A title search stops after 20 pages of 250 titles, or once the read has taken 18 seconds.
  // An MCP caller waits 30 seconds, which leaves time for the page in flight and the details.
  var SEARCH_PAGE_SIZE = 250;
  var SEARCH_PAGES = 20;
  var SEARCH_MS = 18000;
  var PRODUCT_FIELDS = 'id,title,handle,vendor,product_type,status,created_at,updated_at,published_at,tags,variants';
  var ORDER_FIELDS = 'id,name,order_number,created_at,updated_at,closed_at,cancelled_at,financial_status,fulfillment_status,'
    + 'total_price,currency,line_items';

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

  function isObject(value) {
    return !!value && typeof value === 'object' && !Array.isArray(value);
  }

  function isId(value) {
    return Number.isSafeInteger(value) && value > 0;
  }

  function amount(value) {
    return typeof value === 'string' && value.trim() && Number.isFinite(Number(value)) ? Number(value) : null;
  }

  function copyText(source, keys) {
    return Object.fromEntries(keys.map(function (key) { return [key, typeof source[key] === 'string' ? source[key] : null]; }));
  }

  // Shopify answers an admin address with ".json" added to it with the REST Admin API resource behind the page:
  // https://help.shopify.com/en/manual/shopify-admin/using-json
  async function readStoreJson(ctx, path, query, missing) {
    // The address names the store, so a merchant with several stores reads the one on screen.
    var store = /^\/store\/([a-z0-9][a-z0-9-]*)(?:\/|$)/.exec(new URL(ctx.tabUrl).pathname);
    if (!store) { return ctx.failure('shopify-store-not-selected'); }
    var url = ORIGIN + '/store/' + store[1] + path + '.json?' + new URLSearchParams(query);
    var result = await ctx.executeBoundSpec({
      schemaVersion: 3, url: url, method: 'GET', headers: { 'Accept': 'application/json' }, body: null, query: {},
      authStrategy: 'same-origin-cookie', origin: ORIGIN, extract: '@', timeoutMs: 15000
    });
    if (result.success !== true) { return result; }
    if (missing && (result.status === 404 || result.status === 410)) { return ctx.failure(missing); }
    if (result.redirected || result.status >= 400 || result.bodyLimitExceeded) {
      return { success: false, status: result.status, redirected: result.redirected,
        bodyLimitExceeded: result.bodyLimitExceeded === true, headers: result.headers };
    }
    if (result.finalUrl !== url || result.status !== 200 || !isObject(result.data)) {
      return ctx.failure('shopify-response-mismatch');
    }
    return { success: true, status: result.status, store: store[1], data: result.data, link: result.headers && result.headers.link };
  }

  async function readStoreList(ctx, path, query, missing) {
    var result = await readStoreJson(ctx, '/' + path, query, missing);
    if (!result.success) { return result; }
    var items = result.data[path.split('/').pop()];
    if (!Array.isArray(items) || !items.every(function (item) { return isObject(item) && isId(item.id); })) {
      return ctx.failure('shopify-response-mismatch');
    }
    var link = result.link || '';
    // Shopify's own query for the next page. A page_info request can fail when other parameters are added to it.
    var next = /<[^>]*\?([^>]*\bpage_info=[^>]*)>;\s*rel="?next/.exec(link);
    return { success: true, status: result.status, store: result.store, items: items,
      next: next && Object.fromEntries(new URLSearchParams(next[1])),
      // A link back without a link forward marks the last page, even when that page is full.
      more: /rel="?next/.test(link) || (items.length >= query.limit && !/rel="?previous/.test(link)) };
  }

  // A handle can consist of digits, so a number that is not a collection ID is tried as a handle.
  async function findCollection(ctx, name) {
    if (/^[1-9]\d*$/.test(name)) {
      var known = await readStoreJson(ctx, '/collections/' + name, { fields: 'id' }, 'shopify-collection-not-found');
      if (known.success) {
        return isObject(known.data.collection) && String(known.data.collection.id) === name ? { success: true, id: name }
          : ctx.failure('shopify-response-mismatch');
      }
      if (known.reason !== 'shopify-collection-not-found') { return known; }
    }
    for (var kind of ['custom_collections', 'smart_collections']) {
      var result = await readStoreList(ctx, kind, { handle: name, fields: 'id,handle' });
      if (!result.success) { return result; }
      var match = result.items.find(function (item) { return item.handle === name; });
      if (match) { return { success: true, id: match.id }; }
    }
    return ctx.failure('shopify-collection-not-found');
  }

  // Finds product IDs by title, in one collection or the whole store. These addresses have no title search.
  // The collection is part of the path, because an ignored collection_id filter would list the whole store.
  async function findProducts(ctx, collection, words, wanted, stopAt) {
    var path = collection ? 'collections/' + collection + '/products' : 'products';
    var found = { success: true, items: [], ids: [], searched: 0 };
    var seen = new Set();
    var lastId = 1;
    var pages = 0;
    // The store is read in ID order. A collection has its own order, which only the link to the next page continues.
    var query = Object.assign({ limit: words.length ? SEARCH_PAGE_SIZE : wanted }, collection ? {} : { since_id: lastId },
      { fields: 'id,title' });
    do {
      var result = await readStoreList(ctx, path, query, collection && 'shopify-collection-products-unavailable');
      if (!result.success) { return result; }
      for (var product of result.items) {
        if ((collection ? seen.has(product.id) : product.id <= lastId) || typeof product.title !== 'string') {
          return ctx.failure('shopify-response-mismatch');
        }
        seen.add(product.id);
        lastId = product.id;
        var title = product.title.toLowerCase();
        if (words.every(function (word) { return title.includes(word); })) { found.ids.push(product.id); }
      }
      found.status = result.status;
      found.store = result.store;
      found.searched = seen.size;
      found.more = result.more;
      query = collection ? result.next : Object.assign({}, query, { since_id: lastId });
      pages += 1;
    } while (found.more && query && found.ids.length < wanted && pages < SEARCH_PAGES && Date.now() < stopAt);
    return found;
  }

  // Shopify tracks no stock for a variant whose inventory_management is null, so its quantity means nothing.
  function isVariant(variant) {
    return isObject(variant) && isId(variant.id) && amount(variant.price) !== null
      && (variant.inventory_management === null
        || (typeof variant.inventory_management === 'string' && Number.isInteger(variant.inventory_quantity)));
  }

  function isProduct(product) {
    return typeof product.title === 'string' && Array.isArray(product.variants) && product.variants.every(isVariant);
  }

  function mapVariant(variant) {
    var quantity = variant.inventory_management === null ? null : variant.inventory_quantity;
    return Object.assign({ id: String(variant.id) }, copyText(variant, ['title', 'sku']), {
      price: amount(variant.price),
      inventory_quantity: quantity,
      available: quantity === null || quantity > 0 || variant.inventory_policy === 'continue'
    });
  }

  function mapProduct(product) {
    var variants = product.variants.map(mapVariant);
    var prices = variants.map(function (variant) { return variant.price; });
    var tracked = variants.filter(function (variant) { return variant.inventory_quantity !== null; });
    return Object.assign({ id: String(product.id) }, copyText(product, ['title', 'handle', 'vendor', 'product_type', 'status']), {
      price: prices.length ? Math.min.apply(null, prices) : null,
      price_max: prices.length ? Math.max.apply(null, prices) : null,
      in_stock: variants.some(function (variant) { return variant.inventory_quantity === null || variant.inventory_quantity > 0; }),
      inventory_quantity: tracked.length
        ? tracked.reduce(function (total, variant) { return total + variant.inventory_quantity; }, 0) : null,
      variants_may_be_incomplete: variants.length >= VARIANT_CAP,
      tags: String(product.tags || '').split(',').map(function (tag) { return tag.trim(); }).filter(Boolean)
    }, copyText(product, ['created_at', 'updated_at', 'published_at']));
  }

  function isOrder(order) {
    return typeof order.name === 'string' && amount(order.total_price) !== null && Array.isArray(order.line_items)
      && ['closed_at', 'cancelled_at', 'fulfillment_status'].every(function (key) {
        return order[key] === null || typeof order[key] === 'string';
      });
  }

  function mapOrder(order) {
    return Object.assign({
      id: String(order.id),
      order_number: isId(order.order_number) ? String(order.order_number) : null,
      status: order.cancelled_at ? 'cancelled' : order.closed_at ? 'closed' : 'open',
      total_price: amount(order.total_price),
      line_item_count: order.line_items.length
    }, copyText(order, ['name', 'financial_status', 'currency', 'created_at', 'updated_at', 'closed_at', 'cancelled_at']), {
      // The REST Admin API returns null while no item is fulfilled.
      fulfillment_status: order.fulfillment_status || 'unfulfilled'
    });
  }

  async function listProducts(args, ctx) {
    var stopAt = Date.now() + SEARCH_MS;
    var limit = args.limit || DEFAULT_LIMIT;
    var words = (args.query || '').toLowerCase().split(/\s+/).filter(Boolean);
    var name = (args.collection || '').trim();
    var collection = name ? await findCollection(ctx, name) : null;
    if (collection && !collection.success) { return collection; }
    var found = collection || words.length ? await findProducts(ctx, collection && collection.id, words, limit + 1, stopAt) : null;
    if (found && !found.success) { return found; }
    var ids = found && found.ids.slice(0, limit);
    // Without any ID the filter would list every product.
    var result = ids && !ids.length ? found
      : await readStoreList(ctx, 'products', Object.assign({ limit: limit + 1, fields: PRODUCT_FIELDS }, ids && { ids: ids.join(',') }));
    if (!result.success) { return result; }
    if (!result.items.every(isProduct) || (ids && !result.items.every(function (item) { return ids.includes(item.id); }))) {
      return ctx.failure('shopify-response-mismatch');
    }
    var products = ids
      ? ids.map(function (id) { return result.items.find(function (item) { return item.id === id; }); }).filter(Boolean)
      : result.items.slice(0, limit);
    var data = {
      store: result.store,
      products: products.map(mapProduct),
      // Also true when Shopify leaves out the details of a product that was found.
      has_more: found ? found.more || found.ids.length > products.length : result.more
    };
    if (words.length) { data.products_searched = found.searched; }
    return { success: true, status: result.status, data: data };
  }

  async function getProduct(args, ctx) {
    if (!/^[1-9]\d{0,15}$/.test(args.product_id)) { return ctx.failure('shopify-invalid-product-id', 'RECIPE_SCHEMA_INVALID'); }
    var result = await readStoreJson(ctx, '/products/' + args.product_id, { fields: PRODUCT_FIELDS + ',body_html' },
      'shopify-product-not-found');
    if (!result.success) { return result; }
    var product = result.data.product;
    if (!isObject(product) || String(product.id) !== args.product_id || !isProduct(product)) {
      return ctx.failure('shopify-response-mismatch');
    }
    return { success: true, status: result.status, data: { store: result.store, product: Object.assign(mapProduct(product), {
      description_html: product.body_html || '',
      variants: product.variants.map(mapVariant)
    }) } };
  }

  async function listOrders(args, ctx) {
    var limit = args.limit || DEFAULT_LIMIT;
    // Without a status the REST Admin API returns open orders only.
    var status = args.status || 'any';
    var result = await readStoreList(ctx, 'orders', { status: status, limit: limit + 1, fields: ORDER_FIELDS });
    if (!result.success) { return result; }
    if (!result.items.every(isOrder) || result.items.some(function (order) {
      return (status === 'open' && order.closed_at) || (status === 'closed' && !order.closed_at)
        || (status === 'cancelled' && !order.cancelled_at);
    })) { return ctx.failure('shopify-response-mismatch'); }
    return { success: true, status: result.status, data: {
      store: result.store, orders: result.items.slice(0, limit).map(mapOrder), has_more: result.more
    } };
  }

  function storeRead(action, params, paths, execute) {
    return {
      tier: 'T1a',
      origin: ORIGIN,
      sideEffectClass: 'read',
      params: params,
      boundRead: {
        requests: paths.map(function (path) { return { method: 'GET', origin: ORIGIN, path: '/store/*/' + path + '.json' }; }),
        execute: execute
      },
      handle: function (args, ctx) {
        return ctx.executeBoundPageRead({ origin: ctx.origin, namespace: 'shopify', action: action, args: args || {} }, ctx.tabId);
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
    'shopify.list_products': storeRead('list_products', LIST_PRODUCTS_PARAMS,
      ['products', 'collections/*', 'collections/*/products', 'custom_collections', 'smart_collections'], listProducts),
    'shopify.get_product': storeRead('get_product', GET_PRODUCT_PARAMS, ['products/*'], getProduct),
    'shopify.list_orders': storeRead('list_orders', LIST_ORDERS_PARAMS, ['orders'], listOrders),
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
