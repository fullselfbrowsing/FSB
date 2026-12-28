(function (global) {
  'use strict';

  /**
   * Home Depot first-party T1 head.
   *
   * Product, store, cart and saved-item reads are single GraphQL queries that the
   * selected page sends to the site's own gateway. A cart read uses the page's
   * signed-in session, which never leaves the page. The cart mutation is registered
   * only as guarded fail-closed.
   */

  var HOMEDEPOT_ORIGIN = 'https://www.homedepot.com';
  var HOMEDEPOT_SERVICE = 'homedepot.com';
  var GQL_URL = 'https://apionline.homedepot.com/federation-gateway/graphql';
  var INT_LIMIT = 9007199254740991;
  var STORE_PAGE_SIZE = 20;
  // Empty means the store that the page has selected. No store has the ID zero.
  var STORE_ID = /^(?!0+$)\d{0,4}$/;
  // Next to one of these cart errors the site shows no delivery cost. A charge of zero then means unknown, not free.
  var DELIVERY_COST_ERRORS = ['CART_ERR_175', 'CART_ERR_311', 'CART_ERR_312', 'CART_ERR_312_1', 'CART_ERR_314'];

  var EMPTY_PARAMS = schema({});
  var ITEM_PARAMS = schema({
    item_id: { type: 'string', minLength: 1, description: 'Home Depot product item ID' },
    store_id: { type: 'string', description: 'Store ID for local pricing and fulfillment' }
  }, ['item_id']);
  var SEARCH_PARAMS = schema({
    keyword: { type: 'string', minLength: 1, description: 'Search keyword' },
    store_id: { type: 'string', description: 'Store ID for local pricing and availability' }
  }, ['keyword']);
  var STORE_SEARCH_PARAMS = schema({
    zip_code: { type: 'string', minLength: 1, description: 'ZIP code to search near' },
    radius: { type: 'number', description: 'Search radius in miles' }
  }, ['zip_code']);
  var ADD_TO_CART_PARAMS = schema({
    item_id: { type: 'string', minLength: 1, description: 'Product item ID to add' },
    quantity: integerSchema('Quantity to add', 1, INT_LIMIT),
    store_id: { type: 'string', description: 'Store ID for fulfillment' }
  }, ['item_id']);

  var SEARCH_QUERY = 'query searchModel($keyword: String, $navParam: String, $storeId: String, $isBrandPricingPolicyCompliant: Boolean) {\n' +
    '  searchModel(keyword: $keyword, navParam: $navParam, channel: DESKTOP, storefilter: ALL, storeId: $storeId, isBrandPricingPolicyCompliant: $isBrandPricingPolicyCompliant) {\n' +
    '    metadata { searchRedirect }\n' +
    '    searchReport { totalProducts keyword correctedKeyword }\n' +
    '    products(startIndex: 0, pageSize: 24) {\n' +
    '      itemId\n' +
    '      identifiers { productLabel brandName modelNumber canonicalUrl }\n' +
    '      media { images { url } }\n' +
    '      pricing(storeId: $storeId, isBrandPricingPolicyCompliant: $isBrandPricingPolicyCompliant) { value original unitOfMeasure }\n' +
    '      reviews { ratingsReviews { averageRating totalReviews } }\n' +
    '      availabilityType { type }\n' +
    '    }\n' +
    '  }\n' +
    '}';

  var PRODUCT_QUERY = 'query productClientOnlyProduct($itemId: String!, $storeId: String, $isBrandPricingPolicyCompliant: Boolean) {\n' +
    '  product(itemId: $itemId) {\n' +
    '    itemId\n' +
    '    identifiers { productLabel storeSkuNumber brandName modelNumber parentId canonicalUrl }\n' +
    '    details { description }\n' +
    '    media { images { url } }\n' +
    '    pricing(storeId: $storeId, isBrandPricingPolicyCompliant: $isBrandPricingPolicyCompliant) { value original unitOfMeasure }\n' +
    '    reviews { ratingsReviews { averageRating totalReviews } }\n' +
    '    availabilityType { type discontinued }\n' +
    '    fulfillment(storeId: $storeId) { fulfillmentOptions { type } }\n' +
    '  }\n' +
    '}';

  var STORE_SEARCH_QUERY = 'query storeSearch($lat: String, $lng: String, $pagesize: String, $storeSearchInput: String) {\n' +
    '  storeSearch(lat: $lat, lng: $lng, pagesize: $pagesize, storeSearchInput: $storeSearchInput) {\n' +
    '    stores {\n' +
    '      storeId name phone distance\n' +
    '      address { street city state postalCode }\n' +
    '      storeHours { monday { open close } tuesday { open close } wednesday { open close } thursday { open close } friday { open close } saturday { open close } sunday { open close } }\n' +
    '    }\n' +
    '  }\n' +
    '}';

  var CART_QUERY = 'query getCart($requestContext: RequestContext) {\n' +
    '  cartInfo(requestContext: $requestContext) {\n' +
    '    cartId itemCount messages { shortDesc }\n' +
    '    items { id quantity selectedFulfillment product { itemId identifiers { productLabel brandName canonicalUrl } pricing { value } media { images { url } } } }\n' +
    '    totals { total totalWithNoDiscount totalDiscount deliveryCharge }\n' +
    '    localization { primaryStoreId deliveryZip }\n' +
    '  }\n' +
    '}';

  var SAVED_ITEMS_QUERY = 'query getAllSaveForLaterItems($requestContext: RequestContext) {\n' +
    '  saveForLaterList(requestContext: $requestContext) {\n' +
    '    itemCount\n' +
    '    items { quantity product { media { images { url } } identifiers { itemId canonicalUrl brandName productLabel modelNumber storeSkuNumber productType } pricing { original value } } }\n' +
    '  }\n' +
    '}';

  // The experience name selects the gateway schema, so it belongs to the query.
  var GATEWAY_READS = {
    search_products: {
      operation: 'searchModel', field: 'searchModel', experience: 'general-merchandise', query: SEARCH_QUERY,
      purpose: 'Searches the public product catalog; the keyword travels in the GraphQL body.'
    },
    get_product: {
      operation: 'productClientOnlyProduct', field: 'product', experience: 'general-merchandise', query: PRODUCT_QUERY,
      purpose: 'Reads one public product; the item ID travels in the GraphQL body.'
    },
    search_stores: {
      operation: 'storeSearch', field: 'storeSearch', experience: 'store-finder', query: STORE_SEARCH_QUERY,
      purpose: 'Finds stores near a ZIP code, as the store finder page does.'
    },
    get_cart: {
      operation: 'getCart', field: 'cartInfo', experience: 'my-cart', query: CART_QUERY, needsAccount: true,
      purpose: 'Reads the signed-in cart with the query the cart page sends on every view.'
    },
    get_saved_items: {
      operation: 'getAllSaveForLaterItems', field: 'saveForLaterList', experience: 'my-cart', query: SAVED_ITEMS_QUERY, needsAccount: true,
      purpose: 'Reads the signed-in saved-for-later list with the query the cart page sends.'
    }
  };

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
      reason: reason || 'homedepot-shape-mismatch',
      fellBackToDom: true
    });
  }

  function isObject(value) {
    return !!value && typeof value === 'object' && !Array.isArray(value);
  }

  function list(value) {
    return Array.isArray(value) ? value : [];
  }

  function str(value) {
    return value === undefined || value === null ? '' : String(value);
  }

  function num(value) {
    var n = Number(value);
    return Number.isFinite(n) ? n : 0;
  }

  // Home Depot sends no price for some products. Zero would read as free.
  function price(value) {
    return typeof value === 'number' && Number.isFinite(value) ? value : null;
  }

  function trimString(value) {
    return str(value).trim();
  }

  function boundedRadius(value) {
    var n = Number(value);
    if (!Number.isFinite(n)) { n = 25; }
    if (n < 1) { n = 1; }
    return n;
  }

  // Some answers pad a store ID to four digits. The site itself uses the short form.
  function plainStoreId(value) {
    return trimString(value).replace(/^0+/, '');
  }

  // Sends one gateway query with the headers of the site's own data client. The session stays here.
  async function queryGatewayInPage(request) {
    const kit = globalThis.FsbPageKit.open(request);
    // Raw values, as the site sends them. null: two copies that disagree.
    function cookie(name) {
      const values = new Set(document.cookie.split(';').map(part => part.trim())
        .filter(part => part.startsWith(name + '=')).map(part => part.slice(name.length + 1)));
      return values.size > 1 ? null : [...values][0] || '';
    }
    function decode(text) {
      try { return JSON.parse(atob(text)) || {}; } catch (_err) { return {}; }
    }

    const headers = {
      'Accept': '*/*',
      'Content-Type': 'application/json',
      'x-experience-name': request.experience,
      'x-hd-dc': 'origin',
      'x-debug': 'false',
      'x-current-url': location.pathname
    };
    const variables = { ...request.variables };

    if (request.needsAccount) {
      const profile = cookie('THD_USER');
      const session = cookie('THD_USER_SESSION');
      const customer = cookie('THD_CUSTOMER');
      const storefront = cookie('THD_STOREFRONT');
      const accounts = cookie('THD_SAS');
      if ([profile, session, customer, storefront, accounts].includes(null)) {
        return kit.failure('homedepot-session-ambiguous');
      }
      // A partner storefront keeps its own cart under another identity.
      if (storefront) { return kit.failure('homedepot-storefront-session-unsupported'); }
      if (!(profile && session) && !customer) { return kit.failure('homedepot-signed-out', 'RECIPE_LOGGED_OUT'); }
      // The cart page asks for this cart in place of the account's own one.
      if (request.field === 'cartInfo' && kit.storage('localStorage', 'exchangeCartId')) {
        return kit.failure('homedepot-exchange-cart-unsupported');
      }
      const user = decode(profile.replace(/^"|"$/g, ''));
      const claims = decode(customer.split('.')[0]);
      const type = String(user.customerType || claims.c || (accounts ? 'MULTIPLE' : 'B2C'));
      const kind = type.toUpperCase();
      // For a B2X customer the site sends no identity headers, only the cookies.
      if (kind !== 'B2X') { headers['x-thd-customer-token'] = session || customer; }
      if (kind === 'B2B') {
        Object.assign(headers, {
          'x-svoc-id': user.svocCustomerAccountId || claims.t || '',
          'x-user-id': user.userId || claims.u || '',
          'x-customer-type': type,
          'x-customer-role': claims.r || '',
          'x-segment-id': claims.g || ''
        });
      } else if (kind !== 'B2C' && kind !== 'B2X') {
        return kit.failure('homedepot-account-type-unsupported');
      }
    }

    // Some brands let Home Depot show its own price to a signed-in customer only. The site sets this flag for one.
    if ('storeId' in variables) {
      const has = name => cookie(name) !== '';
      variables.isBrandPricingPolicyCompliant = (has('THD_USER') && has('THD_USER_SESSION')) || has('THD_CUSTOMER') || has('THD_STOREFRONT');
    }
    if (variables.storeId === '') {
      const selected = /^0*([1-9]\d{0,3})\+/.exec(kit.parseJson(kit.cookie('THD_LOCALIZER'))?.THD_LOCSTORE);
      if (!selected) { return kit.failure('homedepot-store-not-selected'); }
      variables.storeId = selected[1];
    }

    const response = await kit.fetchJson(request.url, { method: 'POST', headers: headers,
      body: JSON.stringify({ operationName: request.operation, variables: variables, query: request.query }) });
    // The gateway's bot filter answers 206 or 403, and sometimes 401.
    if (response.status === 206 || response.status === 403 || (response.status === 401 && !request.needsAccount)) {
      return kit.failure('homedepot-request-refused');
    }
    if (!response.success) { return response; }
    const value = response.data?.data?.[request.field];
    const errors = [].concat(response.data?.errors || [], response.data?.error || []);
    // Next to a complete cart, Home Depot reports its cart messages, such as a stock limit, as errors.
    const cartMessages = request.field === 'cartInfo' && value?.items?.length
      && errors.every(entry => entry?.extensions?.cart_info_errors?.length);
    if (errors.length && !cartMessages) {
      const missing = value == null && errors.every(entry => /ItemId: \d+ not found|records? not found/i.test(entry?.message));
      return kit.failure(missing ? 'homedepot-record-not-found' : 'homedepot-graphql-errors');
    }
    if (!kit.isObject(value)) { return kit.failure('homedepot-graphql-shape-mismatch'); }
    const cartErrors = errors.flatMap(entry => entry.extensions.cart_info_errors);
    return { success: true, status: response.status, data: { ...value, cartErrors: cartErrors } };
  }

  function mapProductSummary(raw) {
    var p = raw || {};
    var identifiers = p.identifiers || {};
    var media = p.media || {};
    var pricing = p.pricing || {};
    var reviews = (p.reviews && p.reviews.ratingsReviews) || {};
    var availability = p.availabilityType || {};
    return {
      item_id: str(p.itemId),
      name: str(identifiers.productLabel),
      brand: str(identifiers.brandName),
      model_number: str(identifiers.modelNumber),
      url: str(identifiers.canonicalUrl),
      image_url: str(list(media.images)[0] && list(media.images)[0].url),
      price: price(pricing.value),
      original_price: price(pricing.original ?? pricing.value),
      unit_of_measure: str(pricing.unitOfMeasure),
      average_rating: str(reviews.averageRating),
      total_reviews: str(reviews.totalReviews),
      availability_type: str(availability.type)
    };
  }

  function mapProductDetail(raw) {
    var p = raw || {};
    var summary = mapProductSummary(p);
    var identifiers = p.identifiers || {};
    var details = p.details || {};
    var availability = p.availabilityType || {};
    var fulfillment = p.fulfillment || {};
    summary.description = str(details.description);
    summary.store_sku = str(identifiers.storeSkuNumber);
    summary.parent_id = str(identifiers.parentId);
    summary.discontinued = availability.discontinued === true;
    summary.fulfillment_options = list(fulfillment.fulfillmentOptions).map(function (option) {
      return str(option && option.type);
    }).filter(Boolean);
    return summary;
  }

  function mapStore(raw) {
    var s = raw || {};
    var address = s.address || {};
    var hours = {};
    var rawHours = isObject(s.storeHours) ? s.storeHours : {};
    for (var day in rawHours) {
      if (Object.prototype.hasOwnProperty.call(rawHours, day)) {
        var h = rawHours[day] || {};
        hours[day] = str(h.open) + '-' + str(h.close);
      }
    }
    return {
      store_id: plainStoreId(s.storeId),
      store_name: str(s.name),
      phone: str(s.phone),
      street: str(address.street),
      city: str(address.city),
      state: str(address.state),
      postal_code: str(address.postalCode),
      hours: hours
    };
  }

  function mapCartTotals(raw) {
    var t = raw || {};
    return {
      total: t.total === undefined ? null : t.total,
      subtotal: t.totalWithNoDiscount === undefined ? null : t.totalWithNoDiscount,
      discount: t.totalDiscount === undefined ? null : t.totalDiscount,
      delivery_charge: t.deliveryCharge === undefined ? null : t.deliveryCharge
    };
  }

  function mapCartItem(raw) {
    var item = raw || {};
    var product = item.product || {};
    var identifiers = product.identifiers || {};
    var pricing = product.pricing || {};
    var media = product.media || {};
    return {
      id: str(item.id),
      item_id: str(product.itemId),
      quantity: num(item.quantity),
      name: str(identifiers.productLabel),
      brand: str(identifiers.brandName),
      price: price(pricing.value),
      image_url: str(list(media.images)[0] && list(media.images)[0].url),
      url: str(identifiers.canonicalUrl),
      fulfillment_type: str(item.selectedFulfillment)
    };
  }

  function mapSavedItem(raw) {
    var item = raw || {};
    var product = item.product || {};
    var identifiers = product.identifiers || {};
    var pricing = product.pricing || {};
    var media = product.media || {};
    return {
      item_id: str(identifiers.itemId),
      name: str(identifiers.productLabel),
      brand: str(identifiers.brandName),
      model_number: str(identifiers.modelNumber),
      price: price(pricing.value),
      original_price: price(pricing.original ?? pricing.value),
      quantity: num(item.quantity),
      image_url: str(list(media.images)[0] && list(media.images)[0].url),
      url: str(identifiers.canonicalUrl),
      product_type: str(identifiers.productType),
      store_sku: str(identifiers.storeSkuNumber)
    };
  }

  function queryGateway(ctx, read, variables) {
    return ctx.runInPage(queryGatewayInPage, {
      url: GQL_URL + '?opname=' + read.operation, operation: read.operation, field: read.field, experience: read.experience,
      query: read.query, needsAccount: read.needsAccount, variables: variables
    });
  }

  function gatewayRead(action, params, execute) {
    var read = GATEWAY_READS[action];
    return {
      tier: 'T1a',
      origin: HOMEDEPOT_ORIGIN,
      sideEffectClass: 'read',
      params: params,
      boundRead: {
        requests: [{
          method: 'POST', origin: 'https://apionline.homedepot.com', path: '/federation-gateway/graphql', credentials: 'include',
          query: { opname: [read.operation] }, graphql: [read.operation], purpose: read.purpose
        }],
        execute: execute
      },
      async handle(args, ctx) {
        if (typeof ctx?.executeBoundPageRead !== 'function') {
          return fallback('homedepot.' + action, 'homedepot-page-read-primitive-unavailable');
        }
        return ctx.executeBoundPageRead({
          origin: ctx.origin, namespace: 'homedepot', action: action, args: args || {}
        }, ctx.tabId);
      }
    };
  }

  function guarded(slug, params, reason) {
    return {
      tier: 'T1a',
      origin: HOMEDEPOT_ORIGIN,
      sideEffectClass: 'write',
      params: params,
      async handle() {
        return fallback(slug, reason || 'unverified-homedepot-mutation');
      }
    };
  }

  async function searchProducts(args, ctx) {
    var read = GATEWAY_READS.search_products;
    var keyword = trimString(args.keyword);
    var storeId = trimString(args.store_id);
    if (!keyword) { return ctx.failure('homedepot-invalid-keyword', 'RECIPE_SCHEMA_INVALID'); }
    if (!STORE_ID.test(storeId)) { return ctx.failure('homedepot-invalid-store-id', 'RECIPE_SCHEMA_INVALID'); }
    storeId = plainStoreId(storeId);
    var result = await queryGateway(ctx, read, { keyword: keyword, storeId: storeId });
    // A keyword that names a category, such as "hammer", gets a link to the category in place of products.
    var redirect = result.success === true && !list(result.data.products).length && result.data.metadata?.searchRedirect;
    if (redirect) {
      var category = /^\/b\/(?:[^?]*\/)?(N-[A-Za-z0-9]+)(?:\?|$)/.exec(redirect);
      if (!category) { return ctx.failure('homedepot-search-redirected'); }
      result = await queryGateway(ctx, read, { navParam: category[1], storeId: storeId });
    }
    if (result.success !== true) { return result; }
    var report = result.data.searchReport;
    var products = result.data.products || [];
    if (!Array.isArray(products) || !Number.isInteger(report?.totalProducts) || (!products.length && report.totalProducts)) {
      return ctx.failure('homedepot-graphql-shape-mismatch');
    }
    result.data = {
      products: products.map(mapProductSummary),
      total_products: report.totalProducts,
      // Home Depot can replace a keyword. The products are then for the replacement.
      keyword: str(report.correctedKeyword || report.keyword || keyword)
    };
    return result;
  }

  async function getProduct(args, ctx) {
    var itemId = trimString(args.item_id);
    var storeId = trimString(args.store_id);
    if (!/^\d{1,12}$/.test(itemId)) { return ctx.failure('homedepot-invalid-item-id', 'RECIPE_SCHEMA_INVALID'); }
    if (!STORE_ID.test(storeId)) { return ctx.failure('homedepot-invalid-store-id', 'RECIPE_SCHEMA_INVALID'); }
    var result = await queryGateway(ctx, GATEWAY_READS.get_product, { itemId: itemId, storeId: plainStoreId(storeId) });
    if (result.success !== true) { return result; }
    var product = mapProductDetail(result.data);
    if (product.item_id !== itemId || !product.name) { return ctx.failure('homedepot-product-mismatch'); }
    result.data = { product: product };
    return result;
  }

  async function searchStores(args, ctx) {
    var zip = trimString(args.zip_code);
    // The store finder reads a shorter number as a store ID.
    if (!/^\d{5}$/.test(zip)) { return ctx.failure('homedepot-invalid-zip-code', 'RECIPE_SCHEMA_INVALID'); }
    var radius = boundedRadius(args.radius);
    var result = await queryGateway(ctx, GATEWAY_READS.search_stores,
      { lat: '', lng: '', pagesize: String(STORE_PAGE_SIZE), storeSearchInput: zip });
    if (result.reason === 'homedepot-record-not-found') { return { success: true, status: 200, data: { stores: [], truncated: false } }; }
    if (result.success !== true) { return result; }
    var stores = result.data.stores;
    if (!Array.isArray(stores) || !stores.every(function (store) { return Number.isFinite(parseFloat(store?.distance)); })) {
      return ctx.failure('homedepot-graphql-shape-mismatch');
    }
    var near = stores.filter(function (store) { return parseFloat(store.distance) <= radius; });
    // The answer holds the nearest stores only. A full page inside the radius can hide more.
    result.data = { stores: near.map(mapStore), truncated: near.length >= STORE_PAGE_SIZE };
    return result;
  }

  // An answer without items is incomplete, unless it says that the cart or list is empty.
  function accountItems(owner, saysEmpty) {
    var items = owner.items || [];
    return Array.isArray(items) && (items.length || (saysEmpty && !owner.itemCount)) ? items : null;
  }

  async function getCart(args, ctx) {
    var result = await queryGateway(ctx, GATEWAY_READS.get_cart, { requestContext: { isBrandPricingPolicyCompliant: true } });
    if (result.success !== true) { return result; }
    var cart = result.data;
    var items = accountItems(cart, cart.itemCount === 0 || list(cart.messages).some(function (message) {
      return message?.shortDesc === 'Empty Shopping Cart';
    }));
    if (!items) { return ctx.failure('homedepot-graphql-shape-mismatch'); }
    var localization = cart.localization || {};
    var totals = mapCartTotals(cart.totals);
    if (!totals.delivery_charge && cart.cartErrors.some(function (entry) { return DELIVERY_COST_ERRORS.includes(entry.errorCode); })) {
      totals.delivery_charge = null;
    }
    result.data = {
      cart_id: items.length ? cart.cartId ?? null : null,
      item_count: num(cart.itemCount),
      items: items.map(mapCartItem),
      totals: totals,
      delivery_zip: str(localization.deliveryZip),
      store_id: str(localization.primaryStoreId),
      messages: cart.cartErrors.map(function (entry) { return str(entry.description || entry.errorCode); })
    };
    return result;
  }

  async function getSavedItems(args, ctx) {
    var result = await queryGateway(ctx, GATEWAY_READS.get_saved_items, { requestContext: { isBrandPricingPolicyCompliant: true } });
    if (result.success !== true) { return result; }
    var saved = result.data;
    var items = accountItems(saved, saved.itemCount === 0 || saved.itemCount === null);
    if (!items) { return ctx.failure('homedepot-graphql-shape-mismatch'); }
    result.data = { item_count: num(saved.itemCount), items: items.map(mapSavedItem) };
    return result;
  }

  async function getStoreContext(args, ctx) {
    if (typeof ctx?.executeBoundPageRead !== 'function') {
      return fallback('homedepot.get_store_context', 'homedepot-page-read-primitive-unavailable');
    }
    return ctx.executeBoundPageRead({
      origin: HOMEDEPOT_ORIGIN, namespace: 'homedepot', action: 'get_store_context', args: args || {}
    }, ctx.tabId);
  }

  var handlers = {
    'homedepot.add_to_cart': guarded(
      'homedepot.add_to_cart',
      ADD_TO_CART_PARAMS,
      'unverified-homedepot-add-to-cart-mutation'
    ),
    'homedepot.search_products': gatewayRead('search_products', SEARCH_PARAMS, searchProducts),
    'homedepot.get_product': gatewayRead('get_product', ITEM_PARAMS, getProduct),
    'homedepot.search_stores': gatewayRead('search_stores', STORE_SEARCH_PARAMS, searchStores),
    'homedepot.get_cart': gatewayRead('get_cart', EMPTY_PARAMS, getCart),
    'homedepot.get_saved_items': gatewayRead('get_saved_items', EMPTY_PARAMS, getSavedItems),
    'homedepot.get_store_context': {
      tier: 'T1a',
      origin: HOMEDEPOT_ORIGIN,
      sideEffectClass: 'read',
      params: EMPTY_PARAMS,
      handle: getStoreContext
    }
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
            service: HOMEDEPOT_SERVICE,
            sideEffectClass: handlers[slug].sideEffectClass,
            params: handlers[slug].params
          }
        });
      }
    }
  }

  global.FsbHandlerHomedepot = handlers;
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = handlers;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this);
