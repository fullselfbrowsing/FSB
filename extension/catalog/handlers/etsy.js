(function (global) {
  'use strict';

  // Etsy's API needs an app key, so the listing and search reads use the JSON-LD that Etsy puts
  // in its own pages. The orders read has no confirmed page contract.

  var ETSY_ORIGIN = 'https://www.etsy.com';
  var ETSY_SERVICE = 'www.etsy.com';
  var INT_LIMIT = 9007199254740991;

  var SORT_ORDER = {
    relevance: 'most_relevant',
    price_low_to_high: 'price_asc',
    price_high_to_low: 'price_desc',
    newest: 'date_desc'
  };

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

  // Etsy can add a locale in front of these paths, and a title after a listing ID.
  function pageRules(path) {
    return [path, '/*' + path].map(function (value) {
      return { method: 'GET', origin: ETSY_ORIGIN, path: value, redirect: 'follow' };
    });
  }

  // Runs in the selected tab, so it cannot use anything declared outside it. JSON-LD has plain
  // numbers and an ISO currency in every locale, which the visible prices do not.
  async function readListingsInPage(request) {
    var kit = FsbPageKit.open(request);
    var page = await kit.fetchText(request.path, { headers: { Accept: 'text/html' } });
    // Both pages are public, so neither answer means that the user is signed out.
    if (page.redirected) { return kit.failure('etsy-page-redirected'); }
    if (page.status === 403) { return kit.failure('etsy-verification-required'); }
    // Etsy answers 410 for a removed listing, which would otherwise count as a retired route.
    if (!request.search && (page.status === 404 || page.status === 410)) { return kit.failure('etsy-listing-unavailable'); }
    if (!page.success) { return page; }

    var wanted = new URL(request.path, request.origin);
    var shown = new URL(page.url);
    if (request.search && (!shown.pathname.endsWith(wanted.pathname)
        || shown.searchParams.get('q') !== wanted.searchParams.get('q'))) {
      return kit.failure('etsy-search-changed');
    }

    function listingId(url) {
      var match = /\/listing\/(\d+)(?:\/|$)/.exec(new URL(url, request.origin).pathname);
      return match ? match[1] : '';
    }

    // The JSON-LD text keeps HTML entities such as &#39;.
    function plainText(value) {
      return new DOMParser().parseFromString(value || '', 'text/html').body.textContent.trim();
    }

    function amount(value) {
      return value === undefined || value === null || !Number.isFinite(Number(value)) ? null : Number(value);
    }

    // On its own page, a listing with variations has a price range. It is in an AggregateOffer or, for
    // a discounted listing, in the price specification of an Offer. An old price has a priceType there.
    function listing(product) {
      var offer = product.offers || {};
      var current = [].concat(offer.priceSpecification || []).find(function (spec) { return !spec.priceType; }) || {};
      return {
        id: listingId(product.url),
        title: plainText(product.name),
        price: amount(offer.price === undefined ? offer.lowPrice : offer.price),
        price_max: amount(offer.highPrice === undefined ? current.maxPrice : offer.highPrice),
        currency_code: offer.priceCurrency || '',
        shop_name: plainText(product.brand && product.brand.name),
        availability: String(offer.availability || '').split('/').pop(),
        url: product.url
      };
    }

    var doc = new DOMParser().parseFromString(page.text, 'text/html');
    var nodes = Array.from(doc.querySelectorAll('script[type="application/ld+json"]')).flatMap(function (script) {
      return kit.parseJson(script.textContent);
    }).filter(kit.isObject);
    var list = nodes.find(function (node) { return node['@type'] === 'ItemList'; });
    if (request.search && !(list && Array.isArray(list.itemListElement) && Number.isInteger(list.numberOfItems))) {
      return kit.failure('etsy-search-results-missing');
    }
    // Etsy ignores a category that it does not know, and lists all categories under the same URL.
    // A page that is limited to the category links to the level above it.
    var parent = wanted.pathname.slice(0, wanted.pathname.lastIndexOf('/'));
    if (request.search && parent && !Array.from(doc.querySelectorAll('a[data-breadcrumb-link]')).some(function (link) {
      return new URL(link.getAttribute('href') || '', request.origin).pathname.endsWith(parent);
    })) { return kit.failure('etsy-category-unknown'); }
    var products = request.search ? list.itemListElement.map(function (entry) { return entry.item; })
      : nodes.filter(function (node) { return node['@type'] === 'Product'; });
    var listings = products.map(listing);
    if (listings.some(function (item) { return !item.id || !item.title; })) {
      return kit.failure('etsy-listing-shape-mismatch');
    }
    if (!request.search) { return { success: true, status: page.status, data: { listings: listings } }; }

    // A card link says ls=a for an ad and ls=s for a result. One listing can have both.
    var sponsored = {};
    doc.querySelectorAll('a[data-listing-link]').forEach(function (link) {
      var href = link.getAttribute('href') || '';
      var source = new URL(href, request.origin).searchParams.get('ls');
      if (source === 's') { sponsored[listingId(href)] = false; }
      if (source === 'a' && sponsored[listingId(href)] === undefined) { sponsored[listingId(href)] = true; }
    });
    listings.forEach(function (item) {
      item.sponsored = item.id in sponsored ? sponsored[item.id] : null;
      // A search gives one price and does not say when it is only the lowest one.
      delete item.price_max;
    });
    return { success: true, status: page.status, data: { listings: listings, total_results: list.numberOfItems } };
  }

  // "Home & Living/Kitchen & Dining" and "home-and-living/kitchen-and-dining" name the same category.
  function categoryPath(category) {
    return category.split('/').map(function (part) {
      return part.toLowerCase().replace(/['\u2019]/g, '').replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
    }).join('/');
  }

  async function searchListings(args, ctx) {
    var query = args.query.replace(/\s+/g, ' ').trim();
    var category = args.category && args.category.trim() ? '/' + categoryPath(args.category) : '';
    if (!query || /\/(?:\/|$)/.test(category)) { return ctx.failure('etsy-invalid-search', 'RECIPE_SCHEMA_INVALID'); }
    var params = new URLSearchParams({ q: query });
    if (args.sort) { params.set('order', SORT_ORDER[args.sort]); }
    var result = await ctx.runInPage(readListingsInPage, { path: '/search' + category + '?' + params, search: true });
    if (!result.success) { return result; }
    // Etsy sends only the first few results with the page and adds the others by script.
    var listings = result.data.listings.slice(0, args.limit);
    var total = result.data.total_results;
    return { success: true, status: result.status,
      data: { listings: listings, total_results: total, truncated: total > listings.length } };
  }

  async function getListing(args, ctx) {
    if (!/^\d{1,20}$/.test(args.listing_id)) { return ctx.failure('etsy-invalid-listing-id', 'RECIPE_SCHEMA_INVALID'); }
    var result = await ctx.runInPage(readListingsInPage, { path: '/listing/' + args.listing_id });
    if (!result.success) { return result; }
    // For some removed listings Etsy answers 200 without a product.
    if (!result.data.listings.length) { return ctx.failure('etsy-listing-unavailable'); }
    var listing = result.data.listings.find(function (item) { return item.id === args.listing_id; });
    return listing ? { success: true, status: result.status, data: { listing: listing } }
      : ctx.failure('etsy-listing-id-mismatch');
  }

  function pageRead(slug, params, paths, execute) {
    return {
      tier: 'T1a',
      origin: ETSY_ORIGIN,
      sideEffectClass: 'read',
      params: params,
      boundRead: { requests: paths.flatMap(pageRules), execute: execute },
      handle: function (args, ctx) {
        return ctx.executeBoundPageRead({
          origin: ctx.origin, namespace: 'etsy', action: slug.slice('etsy.'.length), args: args || {}
        }, ctx.tabId);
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
    'etsy.search_listings': pageRead('etsy.search_listings', SEARCH_PARAMS, ['/search', '/search/**'], searchListings),
    'etsy.get_listing': pageRead('etsy.get_listing', LISTING_PARAMS, ['/listing/*', '/listing/*/*'], getListing),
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
