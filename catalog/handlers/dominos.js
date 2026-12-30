(function (global) {
  'use strict';

  /**
   * Domino's same-origin GraphQL READ head.
   *
   * Ports only explicit-input menu/store/deal reads over the first-party
   * /api/web-bff/graphql endpoint. The Deal query names a cart, so get_deal
   * accepts only the cart that the selected page shows. Cart mutations, order
   * placement, checkout navigation, account profile, saved addresses/cards, and
   * loyalty rows stay in the discovery tail until their state carriers or
   * mutation evidence are separately reviewed.
   */

  var DOMINOS_ORIGIN = 'https://www.dominos.com';
  var DOMINOS_SERVICE = 'dominos.com';
  var GQL_ENDPOINT = '/api/web-bff/graphql';
  var GQL_URL = DOMINOS_ORIGIN + GQL_ENDPOINT;
  // The site's own Deal query, cut down to the returned fields and the codes that identify the deal.
  var DEAL_QUERY = 'query Deal($dealCode: String!, $storeId: String!, $cartId: String!) { deal(dealCode: $dealCode, storeId: $storeId, cartId: $cartId) { code virtualCode name description detailImageBase { url } } }';
  var INT_LIMIT = 9007199254740991;

  var EMPTY_PARAMS = schema({});
  var SEARCH_ADDRESS_PARAMS = schema({
    address: { type: 'string', minLength: 1, description: 'Address text to autocomplete' },
    service_method: {
      type: 'string',
      enum: ['DELIVERY', 'CARRYOUT'],
      description: 'Service method: DELIVERY or CARRYOUT'
    }
  }, ['address', 'service_method']);
  var FIND_STORES_PARAMS = schema({
    place_id: { type: 'string', minLength: 1, description: 'Google Place ID from search_address results' },
    service_method: {
      type: 'string',
      enum: ['DELIVERY', 'CARRYOUT'],
      description: 'Filter by service method'
    }
  }, ['place_id']);
  var MENU_CATEGORIES_PARAMS = schema({
    store_id: { type: 'string', description: 'Store ID to get store-specific menu categories' }
  });
  var CATEGORY_PRODUCTS_PARAMS = schema({
    category_id: { type: 'string', minLength: 1, description: 'Category ID' },
    store_id: { type: 'string', description: 'Store ID for store-specific pricing and availability' }
  }, ['category_id']);
  var PRODUCT_PARAMS = schema({
    product_code: { type: 'string', minLength: 1, description: 'Product code/SKU' },
    store_id: { type: 'string', minLength: 1, description: 'Store ID for store-specific details' }
  }, ['product_code', 'store_id']);
  var DEAL_PARAMS = schema({
    deal_code: { type: 'string', minLength: 1, description: 'Deal/coupon code' },
    store_id: { type: 'string', minLength: 1, description: 'Store ID' },
    cart_id: { type: 'string', minLength: 1, description: 'Cart ID' }
  }, ['deal_code', 'store_id', 'cart_id']);

  function schema(properties, required) {
    var out = {
      type: 'object',
      properties: properties || {},
      additionalProperties: false
    };
    if (required && required.length) { out.required = required; }
    return out;
  }

  function intSchema(description, min, max) {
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
      reason: reason || 'dominos-graphql-shape-mismatch',
      fellBackToDom: true
    });
  }

  function gqlSpec(operationName, query, variables) {
    return {
      url: GQL_URL,
      method: 'POST',
      headers: {
        'Accept': 'application/json',
        'Content-Type': 'application/json',
        'x-dpz-api': operationName
      },
      body: JSON.stringify({
        operationName: operationName,
        variables: variables || {},
        query: query
      }),
      query: {},
      authStrategy: 'same-origin-cookie',
      origin: DOMINOS_ORIGIN,
      extract: '@'
    };
  }

  function projectGraphqlResponse(result, slug, parser) {
    if (!result || result.success !== true) { return result; }
    if (result.redirected || result.status === 401 || result.status === 403 ||
        (typeof result.status === 'number' && result.status >= 500)) {
      return fallback(slug, 'dominos-logged-out-or-http-error');
    }
    var body = result.data;
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      return fallback(slug, 'dominos-graphql-shape-mismatch');
    }
    if (Array.isArray(body.errors) && body.errors.length) {
      return fallback(slug, 'dominos-graphql-errors');
    }
    if (!body.data || typeof body.data !== 'object' || Array.isArray(body.data)) {
      return fallback(slug, 'dominos-graphql-data-missing');
    }
    if (body.success === false || body.data.success === false) {
      return fallback(slug, 'dominos-graphql-shape-mismatch');
    }
    var parsed = parser(body.data);
    if (!parsed) { return fallback(slug, 'dominos-graphql-shape-mismatch'); }
    return { success: true, data: parsed };
  }

  function str(value) {
    return value === undefined || value === null ? '' : String(value);
  }

  function num(value) {
    var n = Number(value);
    return Number.isFinite(n) ? n : 0;
  }

  function bool(value) {
    return value === true;
  }

  function list(value) {
    return Array.isArray(value) ? value : [];
  }

  function mapSuggestion(raw) {
    var s = raw || {};
    return {
      place_id: str(s.placeId),
      main_text: str(s.mainText),
      secondary_text: str(s.secondaryText)
    };
  }

  function mapCustomerLocation(raw) {
    var l = raw || {};
    return {
      street_address: str(l.streetAddress),
      zip_code: str(l.zipCode),
      city: str(l.city),
      state: str(l.state)
    };
  }

  function mapStore(raw) {
    var s = raw || {};
    return {
      id: str(s.id),
      store_name: str(s.storeName || s.address),
      street: str(s.street),
      city: str(s.city),
      region: str(s.region),
      postal_code: str(s.postalCode),
      phone: str(s.phone),
      latitude: num(s.latitude),
      longitude: num(s.longitude),
      eta_minutes: str(s.etaMinutes),
      estimated_wait_minutes: str(s.estimatedWaitMinutes),
      distance: str(s.distance),
      is_open: bool(s.isOpen),
      open_label: str(s.openLabel),
      allows_delivery: bool(s.allowDeliveryOrders),
      allows_carside: bool(s.allowCarsideDelivery)
    };
  }

  function mapCategory(raw) {
    var c = raw || {};
    return {
      id: str(c.id),
      name: str(c.name),
      image: str(c.image),
      is_new: bool(c.isNew)
    };
  }

  function mapProduct(raw) {
    var p = raw || {};
    return {
      id: str(p.id),
      code: str(p.code),
      name: str(p.name),
      description: str(p.description),
      product_type: str(p.productType),
      price: num(p.price),
      size: str(p.size),
      image: str(p.image),
      is_popular: bool(p.isPopular),
      max_quantity: num(p.maxQuantity),
      is_build_your_own: bool(p.isBuildYourOwn)
    };
  }

  function mapProductBuilder(raw) {
    var p = raw || {};
    return {
      name: str(p.name),
      description: str(p.description),
      product_type: str(p.productType),
      min_quantity: num(p.minQuantity),
      max_quantity: num(p.maxQuantity),
      selected_size: str(p.selectedSize),
      size_label: str(p.sizeLabel)
    };
  }

  function mapDeal(d) {
    var image = d.detailImageBase && d.detailImageBase.url;
    return {
      code: str(d.code),
      name: str(d.name),
      description: str(d.description),
      // The site stores many images under a path without a host.
      image: image ? new URL(image, DOMINOS_ORIGIN).href : ''
    };
  }

  function isDeal(deal, code) {
    return !!deal && [deal.code, deal.virtualCode].some(function (value) {
      return str(value).toUpperCase() === code.toUpperCase();
    });
  }

  // Runs in the page. The site itself reads its cart and store from these two cookies.
  function readDealInPage(request) {
    var kit = globalThis.FsbPageKit.open(request);
    var cartId = kit.cookie('cartId');
    var storeId = kit.cookie('storeId');
    if (!cartId || !storeId) { return kit.failure('dominos-cart-unknown'); }
    if (cartId !== kit.args.cart_id || storeId !== kit.args.store_id) { return kit.failure('dominos-cart-mismatch'); }
    return kit.fetchJson(request.spec.url, { method: request.spec.method, headers: request.spec.headers, body: request.spec.body });
  }

  async function readDeal(args, ctx) {
    var spec = gqlSpec('Deal', DEAL_QUERY, { dealCode: args.deal_code, storeId: args.store_id, cartId: args.cart_id });
    var result = await ctx.runInPage(readDealInPage, { args: args, spec: spec });
    var codes = list(result.success && result.data && result.data.errors).map(function (error) { return error?.extensions?.code; });
    if (codes.includes('deal.not.found')) { return fallback(ctx.slug, 'dominos-deal-unavailable'); }
    // The server sends this code for an unknown cart, so it does not prove that the deal is missing.
    if (codes.includes('resource.not.found')) { return fallback(ctx.slug, 'dominos-cart-or-deal-not-found'); }
    return projectGraphqlResponse(result, ctx.slug, function (data) {
      return isDeal(data.deal, args.deal_code) ? { deal: mapDeal(data.deal) } : null;
    });
  }

  async function callGraphql(slug, operationName, query, variables, ctx, parser) {
    if (!ctx || typeof ctx.executeBoundSpec !== 'function') {
      return fallback(slug, 'dominos-execute-bound-spec-unavailable');
    }
    var res = await ctx.executeBoundSpec(gqlSpec(operationName, query, variables), ctx.tabId);
    return projectGraphqlResponse(res, slug, parser);
  }

  function readHandler(slug, operationName, query, variableFn, params, parser) {
    var handler = {
      tier: 'T1a',
      origin: DOMINOS_ORIGIN,
      sideEffectClass: 'read',
      params: params || EMPTY_PARAMS,
      async handle(args, ctx) {
        var a = args || {};
        return callGraphql(slug, operationName, query, variableFn ? variableFn(a) : {}, ctx, parser);
      }
    };
    handler.queryContract = reviewedQuery(slug, operationName, query, handler.params, variableFn, parser);
    return handler;
  }

  function reviewedQuery(slug, operationName, query, params, bindVariables, parser) {
    var markers = Object.fromEntries(Object.keys(params.properties).map(function (name) {
      var optional = !(params.required || []).includes(name);
      return [name, '{{' + name + (optional ? '?' : '') + '}}'];
    }));
    var template = bindVariables(markers);
    function bind(args) { return gqlSpec(operationName, query, bindVariables(args)); }
    return Object.freeze({
      operationName: operationName,
      query: query,
      bind: bind,
      decode: function (result) { return projectGraphqlResponse(result, slug, parser); },
      matches: function (recipe) {
        var request = recipe.request;
        var graphql = request && request.graphql;
        var header = request && request.header;
        return recipe.id === slug && recipe.schemaVersion === 3 && recipe.origin === DOMINOS_ORIGIN
          && recipe.endpoint === GQL_ENDPOINT && recipe.method === 'POST' && recipe.authStrategy === 'same-origin-cookie'
          && recipe.responseDecoder === 'dominos-graphql'
          && Object.keys(recipe).length === 9
          && JSON.stringify(recipe.params) === JSON.stringify(params)
          && request && Object.keys(request).length === 2
          && header && Object.keys(header).length === 2 && header.Accept === 'application/json'
          && header['Content-Type'] === 'application/json'
          && graphql && Object.keys(graphql).length === 3 && graphql.operationName === operationName && graphql.query === query
          && JSON.stringify(graphql.variables) === JSON.stringify(template);
      },
      matchesBound: function (spec) {
        var decoder = spec.reviewedDecoder;
        if (!decoder || decoder.id !== slug || !decoder.args || decoder.kind !== 'dominos-graphql'
            || Object.keys(decoder).length !== 3 || spec.schemaVersion !== 3
            || spec.origin !== DOMINOS_ORIGIN || spec.url !== GQL_URL || spec.method !== 'POST'
            || spec.authStrategy !== 'same-origin-cookie' || spec.credentials !== 'include'
            || !spec.headers || Object.keys(spec.headers).length !== 3
            || spec.headers.Accept !== 'application/json' || spec.headers['Content-Type'] !== 'application/json'
            || spec.headers['x-dpz-api'] !== operationName
            || Object.keys(spec).some(function (key) {
              return !['schemaVersion', 'url', 'origin', 'method', 'authStrategy', 'credentials', 'headers', 'body', 'reviewedDecoder'].includes(key);
            })) {
          return false;
        }
        var args = decoder.args;
        if (typeof args !== 'object' || Array.isArray(args)
            || (params.required || []).some(function (key) { return !Object.hasOwn(args, key); })
            || Object.keys(args).some(function (key) {
              if (!Object.hasOwn(params.properties, key)) { return true; }
              var param = params.properties[key];
              var value = args[key];
              return typeof value !== 'string' || value.length < (param.minLength || 0)
                || (param.enum && !param.enum.includes(value));
            })) {
          return false;
        }
        return typeof spec.body === 'string' && new TextEncoder().encode(spec.body).length <= 65536
          && spec.body === bind(args).body;
      }
    });
  }

  var handlers = {
    'dominos.search_address': readHandler(
      'dominos.search_address',
      'PlaceIdByAddress',
      'query PlaceIdByAddress($address: String!, $serviceMethod: ServiceMethod!) { getPlaceIdByAddress(address: $address, serviceMethod: $serviceMethod) { suggestions { placeId mainText secondaryText } } }',
      function (a) { return { address: a.address, serviceMethod: a.service_method }; },
      SEARCH_ADDRESS_PARAMS,
      function (data) {
        var payload = data.getPlaceIdByAddress;
        if (!payload || !Array.isArray(payload.suggestions)) { return null; }
        return { suggestions: payload.suggestions.map(mapSuggestion) };
      }
    ),
    'dominos.find_stores_by_address': readHandler(
      'dominos.find_stores_by_address',
      'StoresByPlaceId',
      'query StoresByPlaceId($placeId: String, $serviceMethod: ServiceMethod) { storesByPlaceId(placeId: $placeId, serviceMethod: $serviceMethod) { customerLocation { streetAddress zipCode city state } stores { id storeName etaMinutes latitude longitude estimatedWaitMinutes address postalCode region street city distance isOpen openLabel allowCarsideDelivery allowDeliveryOrders phone } } }',
      function (a) { return { placeId: a.place_id, serviceMethod: a.service_method }; },
      FIND_STORES_PARAMS,
      function (data) {
        var payload = data.storesByPlaceId;
        if (!payload || !Array.isArray(payload.stores)) { return null; }
        return {
          stores: payload.stores.map(mapStore),
          customer_location: mapCustomerLocation(payload.customerLocation)
        };
      }
    ),
    'dominos.get_menu_categories': readHandler(
      'dominos.get_menu_categories',
      'CategoryV2',
      'query CategoryV2($storeId: String) { categoriesV2(storeId: $storeId) { id image isNew name } }',
      function (a) { return { storeId: a.store_id }; },
      MENU_CATEGORIES_PARAMS,
      function (data) {
        if (!Array.isArray(data.categoriesV2)) { return null; }
        return { categories: data.categoriesV2.map(mapCategory) };
      }
    ),
    'dominos.get_category_products': readHandler(
      'dominos.get_category_products',
      'Products',
      'query Products($categoryId: String!, $storeId: String) { category(categoryId: $categoryId, storeId: $storeId) { name products { description productType code price size id image isPopular name maxQuantity isBuildYourOwn } } }',
      function (a) { return { categoryId: a.category_id, storeId: a.store_id }; },
      CATEGORY_PRODUCTS_PARAMS,
      function (data) {
        var category = data.category;
        if (!category || !Array.isArray(category.products)) { return null; }
        return {
          category_name: str(category.name),
          products: category.products.map(mapProduct)
        };
      }
    ),
    'dominos.get_product': readHandler(
      'dominos.get_product',
      'Product',
      'query Product($input: ProductBuilderInput!) { product(input: $input) { description name productType minQuantity maxQuantity selectedSize sizeLabel } }',
      function (a) { return { input: { productCode: a.product_code, storeId: a.store_id } }; },
      PRODUCT_PARAMS,
      function (data) {
        if (!data.product || typeof data.product !== 'object') { return null; }
        return mapProductBuilder(data.product);
      }
    ),
    'dominos.get_deal': {
      tier: 'T1a',
      origin: DOMINOS_ORIGIN,
      sideEffectClass: 'read',
      params: DEAL_PARAMS,
      boundRead: {
        requests: [{ method: 'POST', origin: DOMINOS_ORIGIN, path: GQL_ENDPOINT, graphql: ['Deal'],
          purpose: 'Reads one deal. The site changes the cart with other operations.' }],
        execute: readDeal
      },
      handle(args, ctx) {
        return ctx.executeBoundPageRead({ origin: ctx.origin, namespace: 'dominos', action: 'get_deal', args: args || {} }, ctx.tabId);
      }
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
            service: DOMINOS_SERVICE,
            sideEffectClass: handlers[slug].sideEffectClass,
            params: handlers[slug].params
          }
        });
      }
    }
  }

  global.FsbHandlerDominos = handlers;
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = handlers;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this);
