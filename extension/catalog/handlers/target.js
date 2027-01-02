(function (global) {
  'use strict';

  /**
   * Target product search and product details.
   *
   * Target's pages load prices and search results from its catalog service, so the page HTML does
   * not hold them. Both reads send the request that the page itself sends, with the page's own key
   * and store. Account, order, cart, list and store data come from other services and have no
   * handler here.
   */

  var TARGET_ORIGIN = 'https://www.target.com';
  var CATALOG_ORIGIN = 'https://redsky.target.com';
  var TARGET_SERVICE = 'target.com';
  var INT_LIMIT = 9007199254740991;
  // The service answers 400 above this offset, and Target's own page stops there too.
  var MAX_OFFSET = 1199;

  var SEARCH_PARAMS = schema({
    keyword: { type: 'string', minLength: 1, description: 'Search keyword' },
    count: integerSchema('Number of results to return', 1, 24),
    offset: integerSchema('Result offset for pagination', 0, INT_LIMIT)
  }, ['keyword']);

  var PRODUCT_PARAMS = schema({
    tcin: { type: 'string', minLength: 1, description: 'Target item number (TCIN)' }
  }, ['tcin']);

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

  // Runs in the selected tab, so it cannot use anything declared outside it.
  async function readCatalogInPage(request) {
    var kit = FsbPageKit.open(request);
    var query = request.query;

    function get(value, path) {
      return path.split('.').reduce(function (part, key) {
        return part === undefined || part === null ? undefined : part[key];
      }, value);
    }

    // The service sends titles with entities and descriptions with markup.
    function plainText(value) {
      var html = String(value || '').replace(/<(?:br|\/?(?:p|li|div))\b/gi, ' $&');
      return new DOMParser().parseFromString(html, 'text/html').body.textContent.replace(/\s+/g, ' ').trim();
    }

    // The service writes a trademark sign in the keyword as " tm".
    function fold(text) {
      return String(text || '').normalize('NFKC').toLowerCase().replace(/\s+/g, '');
    }

    // A size or colour of a product has no ratings of its own. The page shows those of the product.
    function ratings(product) {
      return get(product, 'ratings_and_reviews.statistics') || get(search ? product.parent : found, 'ratings_and_reviews.statistics');
    }

    function summary(product) {
      var statistics = ratings(product);
      return {
        tcin: product.tcin,
        title: plainText(get(product, 'item.product_description.title')),
        price: get(product, 'price.formatted_current_price') || '',
        brand: plainText(get(product, 'item.primary_brand.name')),
        rating: get(statistics, 'rating.average') || 0,
        review_count: get(statistics, 'review_count') ?? get(statistics, 'rating.count') ?? 0,
        image_url: get(product, 'item.enrichment.image_info.primary_image.url') || '',
        url: request.origin + '/p/-/A-' + product.tcin
      };
    }

    // Each Target page carries the key and the routes of its own app. The cart page, for example,
    // has another key and no product route.
    var literal = /'__CONFIG__':[^"]*JSON\.parse\(("[^"\\]*(?:\\[^][^"\\]*)*")\)/.exec(kit.inlineScripts("'__CONFIG__'")[0]);
    var catalog = get(literal && kit.parseJson(kit.parseJson(literal[1])), 'services.redskyAggregations');
    if (!get(catalog, 'apiKey')
        || catalog.baseUrl + '/' + get(catalog, 'apis.product.endpointPaths.' + request.route) !== request.url) {
      return kit.failure('target-catalog-not-on-page');
    }
    // The page keeps the store it shows here. The sddStore cookie is the same-day delivery store.
    var store = /^DSI_(\d+)\|/.exec(kit.cookie('fiatsCookie'));
    if (!store) { return kit.failure('target-store-unknown'); }

    var search = query.keyword !== undefined;
    var context = { key: catalog.apiKey, channel: 'WEB', visitor_id: kit.cookie('visitorId') || '0', pricing_store_id: store[1] };
    context[search ? 'store_ids' : 'store_id'] = store[1];
    var answer = await kit.fetchJson(request.url + '?' + new URLSearchParams(Object.assign(context, query)));
    // Target's bot protection refuses a search with this status.
    if (answer.status === 435) { return kit.failure('target-request-blocked', 'RECIPE_FORBIDDEN'); }
    // Target also answers 404 at times for an item that it sells, so this does not mean that the item is unknown.
    if (!search && (answer.status === 404 || answer.status === 410)) { return kit.failure('target-product-not-returned'); }
    if (!answer.success) { return answer; }

    var found = get(answer.data, search ? 'data.search' : 'data.product');
    var products;
    if (search) {
      var metadata = get(found, 'search_response.metadata');
      products = get(found, 'products');
      if (!Array.isArray(products) || fold(get(metadata, 'keyword')) !== fold(query.keyword) || metadata.offset !== query.offset
          || !Number.isInteger(metadata.total_results)) {
        return kit.failure('target-search-shape-mismatch');
      }
    } else {
      // For one size or colour, the service answers with the whole product and lists it as a child.
      products = [found].concat(get(found, 'children') || []).filter(function (product) { return get(product, 'tcin') === query.tcin; });
      if (products.length !== 1) { return kit.failure('target-product-mismatch'); }
    }
    var items = products.map(summary);
    if (items.some(function (item) { return !/^\d+$/.test(item.tcin) || !item.title; })) {
      return kit.failure('target-product-shape-mismatch');
    }
    // The page also accepts data that comes with errors. A price, rating or brand that such an error lost cannot
    // be reported as absent. An error without a path may concern any price or rating. An unrated product has the
    // rating 0. Many products have no brand, so only an error that names the brand counts for it.
    var errorPaths = (get(answer.data, 'errors') || []).map(function (error) { return (error.path || []).concat('').join('.'); });
    function lost(path) {
      return errorPaths.some(function (failed) { return path.startsWith(failed) || failed.startsWith(path); });
    }
    // An error about the whole list means that the service left out a product it could not load.
    if (errorPaths.includes('search.products.') || items.some(function (item, index) {
      var place = search ? 'search.products.' + index + '.'
        : products[0] === found ? 'product.' : 'product.children.' + found.children.indexOf(products[0]) + '.';
      return (!item.price && lost(place + 'price.'))
        || (!item.brand && errorPaths.some(function (failed) { return failed.startsWith(place + 'item.primary_brand.'); }))
        || (typeof get(ratings(products[index]), 'rating.average') !== 'number'
          && (lost(place + 'ratings_and_reviews.') || lost((search ? place + 'parent.' : 'product.') + 'ratings_and_reviews.')));
    })) {
      return kit.failure('target-answer-incomplete');
    }
    if (search) {
      return { success: true, status: answer.status, data: { products: items, total_results: metadata.total_results } };
    }
    var details = get(products[0], 'item.product_description');
    return { success: true, status: answer.status, data: { product: Object.assign(items[0], {
      description: plainText(details.downstream_description),
      bullet_descriptions: (details.bullet_descriptions || []).map(plainText)
    }) } };
  }

  function catalogRead(action, params, route, path, buildQuery) {
    return {
      tier: 'T1a',
      origin: TARGET_ORIGIN,
      sideEffectClass: 'read',
      params: params,
      boundRead: {
        requests: [{ method: 'GET', origin: CATALOG_ORIGIN, path: path, credentials: 'include' }],
        async execute(args, ctx) {
          var query = buildQuery(args);
          return query ? ctx.runInPage(readCatalogInPage, { route: route, url: CATALOG_ORIGIN + path, query: query })
            : ctx.failure('target-invalid-arguments', 'RECIPE_SCHEMA_INVALID');
        }
      },
      async handle(args, ctx) {
        return ctx.executeBoundPageRead({ origin: ctx.origin, namespace: 'target', action: action, args: args || {} }, ctx.tabId);
      }
    };
  }

  function searchQuery(args) {
    var keyword = args.keyword.trim();
    var offset = args.offset || 0;
    if (!keyword || offset > MAX_OFFSET) { return null; }
    return {
      keyword: keyword,
      count: args.count || 10,
      offset: offset,
      default_purchasability_filter: true,
      include_dmc_dmr: true,
      page: '/s/' + keyword,
      platform: 'desktop',
      // Some keywords, such as "gift cards", otherwise return a category link instead of products.
      redirect: false,
      spellcheck: true
    };
  }

  function productQuery(args) {
    return /^\d+$/.test(args.tcin) ? { tcin: args.tcin, has_pricing_store_id: true, page: '/p/A-' + args.tcin } : null;
  }

  var handlers = {
    'target.search_products': catalogRead('search_products', SEARCH_PARAMS, 'plpSearchV2',
      '/redsky_aggregations/v1/web/plp_search_v2', searchQuery),
    'target.get_product': catalogRead('get_product', PRODUCT_PARAMS, 'pdpClientV1',
      '/redsky_aggregations/v1/web/pdp_client_v1', productQuery)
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
            service: TARGET_SERVICE,
            sideEffectClass: handlers[slug].sideEffectClass,
            params: handlers[slug].params
          }
        });
      }
    }
  }

  global.FsbHandlerTarget = handlers;
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = handlers;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this);
