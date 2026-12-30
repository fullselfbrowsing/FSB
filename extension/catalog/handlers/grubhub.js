(function (global) {
  'use strict';

  // Reads send the requests that www.grubhub.com itself sends to its API, from the selected tab
  // and with that tab's session cookies. Grubhub documents some of these routes, for partners.
  // Placing and cancelling an order stay guarded.

  var GRUBHUB_ORIGIN = 'https://www.grubhub.com';
  var GRUBHUB_API = 'https://api-gtm.grubhub.com';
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

  // The page functions below run in the selected tab and cannot use anything declared outside them.

  async function listRestaurantsInPage(request) {
    var kit = globalThis.FsbPageKit.open(request);
    var api = request.requests[0].origin;
    var limit = kit.args.limit || 20;
    var latitude;
    var longitude;

    if (kit.args.address !== undefined) {
      var address = kit.args.address.trim();
      if (!address) { return kit.failure('grubhub-address-required', 'RECIPE_SCHEMA_INVALID'); }
      var geocoded = await kit.fetchJson(api + '/geocode?' + new URLSearchParams({ address: address }));
      if (!geocoded.success) { return geocoded; }
      if (!Array.isArray(geocoded.data)) { return kit.failure('grubhub-geocode-shape-mismatch'); }
      // The site prefers street-level matches and otherwise takes what it gets.
      var streets = geocoded.data.filter(function (place) {
        return kit.isObject(place) && Array.isArray(place.types) && place.types.some(function (type) {
          return ['street_address', 'premise', 'subpremise'].includes(type);
        });
      });
      var places = new Map((streets.length ? streets : geocoded.data).filter(kit.isObject).map(function (place) {
        return [place.latitude + ' ' + place.longitude, place];
      }));
      if (!places.size) { return kit.failure('grubhub-address-not-found', 'RECIPE_SCHEMA_INVALID'); }
      if (places.size > 1) { return kit.failure('grubhub-address-ambiguous', 'RECIPE_SCHEMA_INVALID'); }
      var place = places.values().next().value;
      latitude = place.latitude;
      longitude = place.longitude;
    } else {
      // The site keeps the chosen address obfuscated, but its search page has the position in the URL.
      var shown = new URLSearchParams(globalThis.location.pathname === '/search' ? globalThis.location.search : '');
      latitude = shown.get('latitude');
      longitude = shown.get('longitude');
      if (!latitude || !longitude) { return kit.failure('grubhub-address-required', 'RECIPE_SCHEMA_INVALID'); }
    }
    latitude = parseFloat(latitude);
    longitude = parseFloat(longitude);
    if (!(Math.abs(latitude) <= 90 && Math.abs(longitude) <= 180)) { return kit.failure('grubhub-location-invalid'); }

    var query = (kit.args.query || '').trim();
    var restaurants = new Map();
    var page = 0;
    var pages = 1;
    while (page < pages && restaurants.size < limit) {
      page += 1;
      var response = await kit.fetchJson(api + '/restaurants/search/search_listing?' + new URLSearchParams(Object.assign({
        orderMethod: 'delivery', locationMode: 'DELIVERY', facetSet: 'umamiV6', sortSetId: 'umamiV3',
        pageSize: 36, pageNum: page, hideHateos: true, searchMetrics: true, countOmittingTimes: true, sponsoredSize: 0,
        location: 'POINT(' + longitude + ' ' + latitude + ')', preciseLocation: true
      }, query ? { queryText: query } : { sorts: 'default' })));
      if (!response.success) { return response; }
      var data = response.data;
      if (!kit.isObject(data) || !Array.isArray(data.results) || !kit.isObject(data.pager) || !Number.isInteger(data.pager.total_pages)
          || !data.results.every(function (row) { return kit.isObject(row) && row.restaurant_id && typeof row.name === 'string'; })) {
        return kit.failure('grubhub-search-shape-mismatch');
      }
      data.results.forEach(function (row) {
        var ratings = row.ratings || {};
        var fee = row.delivery_fee && row.delivery_fee.price;
        restaurants.set(String(row.restaurant_id), {
          id: String(row.restaurant_id),
          name: row.name,
          cuisines: Array.isArray(row.cuisines) ? row.cuisines : [],
          rating: ratings.too_few ? null : Number(ratings.actual_rating_value) || null,
          is_open: typeof row.open === 'boolean' ? row.open : null,
          delivery_fee: typeof fee === 'number' ? fee / 100 : null,
          delivery_minutes: Number(row.delivery_time_estimate) || null
        });
      });
      pages = data.pager.total_pages;
    }
    return { success: true, status: 200, data: {
      restaurants: Array.from(restaurants.values()).slice(0, limit),
      has_more: restaurants.size > limit || page < pages
    } };
  }

  async function getRestaurantInPage(request) {
    var kit = globalThis.FsbPageKit.open(request);
    var id = kit.args.restaurant_id;
    if (!/^\d{1,20}$/.test(id)) { return kit.failure('grubhub-restaurant-id-invalid', 'RECIPE_SCHEMA_INVALID'); }
    var response = await kit.fetchJson(request.requests[0].origin + '/restaurants/' + id + '?' + new URLSearchParams({
      orderType: 'standard', version: 4, variationId: 'rtpFreeItems',
      hideChoiceCategories: true, hideUnavailableMenuItems: true, hideMenuItems: false
    }));
    if (response.status === 404 || response.status === 410) { return kit.failure('grubhub-restaurant-unavailable'); }
    if (!response.success) { return response; }
    var restaurant = kit.isObject(response.data) && response.data.restaurant;
    var categories = restaurant && restaurant.menu_category_list;
    if (!restaurant || typeof restaurant.name !== 'string' || !Array.isArray(categories)
        || !categories.every(function (category) { return kit.isObject(category) && Array.isArray(category.menu_item_list); })) {
      return kit.failure('grubhub-restaurant-shape-mismatch');
    }
    if (String(restaurant.id) !== id) { return kit.failure('grubhub-restaurant-mismatch'); }

    function cents(money) { return money && money.amount; }

    // Delivery decides, as in list_restaurants and as the site does by default.
    var availability = response.data.restaurant_availability || {};
    var isOpen = typeof availability.open_delivery === 'boolean' ? availability.open_delivery : availability.open;
    return { success: true, status: response.status, data: { restaurant: {
      id: id,
      name: restaurant.name,
      is_open: typeof isOpen === 'boolean' ? isOpen : null,
      menu: categories.flatMap(function (category) {
        return category.menu_item_list.map(function (item) {
          // As on the site: a price for delivery comes first. Without one the larger general price counts,
          // because a base price of zero means that a required choice sets the lowest price.
          var delivery = [cents(item.delivery_minimum_price_variation), cents(item.delivery_price)].filter(Number.isFinite);
          var general = [cents(item.price), cents(item.minimum_price_variation)].filter(Number.isFinite);
          var price = delivery.length ? delivery[0] : Math.max.apply(null, general);
          return {
            id: String(item.id),
            name: item.name,
            category: category.name,
            description: item.description || '',
            price: Number.isFinite(price) ? price / 100 : null
          };
        });
      })
    } } };
  }

  async function listOrdersInPage(request) {
    var kit = globalThis.FsbPageKit.open(request);
    var api = request.requests[0].origin;
    var limit = kit.args.limit || 20;
    var wanted = kit.args.status;
    // The site counts an order as active for this long after it was placed or, if scheduled, was due.
    // OUT_FOR_DELIVERY and PICKUP_READY do not extend it: a restaurant need not report the end of an order.
    var activeSince = Date.now() - 4 * 60 * 60 * 1000;
    var cancelled = ['CANCELLED', 'CANCELED', 'POSTCHECKOUT_CANCELLED', 'REJECTED', 'FUTURE_CANCELLED'];
    var delivered = ['FULFILLED', 'COMPLETED'];

    // Grubhub writes the same 16-byte ID as a UUID or as base64url.
    function uuid(value) {
      var hex = /^[\w-]{22}$/.test(value)
        ? Array.from(atob(value.replace(/-/g, '+').replace(/_/g, '/')), function (char) {
          return char.charCodeAt(0).toString(16).padStart(2, '0');
        }).join('')
        : String(value).toLowerCase().replace(/-/g, '');
      return /^[0-9a-f]{32}$/.test(hex) ? hex.replace(/^(.{8})(.{4})(.{4})(.{4})/, '$1-$2-$3-$4-') : '';
    }

    // Takes an order or a checked-out cart. A cart has its progress in status.
    function project(order) {
      var due = kit.isObject(order) && ((order.asap && order.time_placed) || order.when_for || order.time_placed);
      var time = new Date(due || NaN).getTime();
      if (!due || !order.id || !Array.isArray(order.restaurants) || Number.isNaN(time)) { return null; }
      var progress = order.order_status || order.status || null;
      var total = order.charges && order.charges.diner_grand_total;
      return {
        id: String(order.id),
        // The site keeps a scheduled order whose payment failed open until the diner fixes it.
        status: cancelled.includes(order.state) || cancelled.includes(progress) ? 'cancelled'
          : delivered.includes(progress) || (time < activeSince && progress !== 'FUTURE_PROCESS_FAILED') ? 'completed' : 'active',
        order_status: progress,
        restaurant_name: order.restaurants.map(function (restaurant) { return restaurant.name; }).join(', '),
        total: typeof total === 'number' ? total / 100 : null,
        placed_at: order.time_placed || null,
        scheduled_for: order.asap ? null : order.when_for || null
      };
    }

    var account = kit.parseJson(kit.storage('localStorage', 'ngStorage-account'));
    if (!kit.isObject(account) || !account.ud_id) { return kit.failure('grubhub-signed-out', 'RECIPE_LOGGED_OUT'); }
    var session = await kit.fetchJson(api + '/session');
    if (!session.success) { return session; }
    var credential = kit.isObject(session.data) && session.data.credential;
    if (!credential || !credential.ud_id) { return kit.failure('grubhub-signed-out', 'RECIPE_LOGGED_OUT'); }
    var diner = uuid(credential.ud_id);
    if (!diner || diner !== uuid(account.ud_id)) { return kit.failure('grubhub-account-mismatch'); }

    var orders = new Map();
    var hasMore = false;
    var hasGroceryOrders = false;

    // An order keeps the ID of its cart, so the order replaces a cart that is still listed.
    function add(row) {
      var key = uuid(row.id) || row.id;
      if (!wanted || row.status === wanted) { orders.set(key, row); } else { orders.delete(key); }
    }

    // The site shows checked-out carts as open orders. Other carts are not ordered yet.
    var held = await kit.fetchJson(api + '/carts');
    if (!held.success) { return held; }
    var carts = kit.isObject(held.data) && Object.values(held.data.carts || {}).filter(function (cart) {
      return kit.isObject(cart) && cart.state === 'CHECKOUT_COMPLETE';
    }).map(project);
    if (!carts || !carts.every(Boolean)) { return kit.failure('grubhub-carts-shape-mismatch'); }
    carts.forEach(add);

    // It also lists upcoming scheduled orders apart from the order history.
    for (var scheduled of [true, false]) {
      var page = 0;
      var pages = 1;
      while (page < pages) {
        // The first page is always read, because it can settle a cart that already fills the limit.
        if ((page && orders.size >= limit) || page === 5) {
          hasMore = true;
          break;
        }
        page += 1;
        var response = await kit.fetchJson(api + '/diners/' + diner + '/search_listing?' + new URLSearchParams([
          ['pageNum', page], ['pageSize', 20], ['facet', 'scheduled:' + scheduled], ['facet', 'orderType:ALL'],
          ['includePartnerOrders', true], ['sorts', 'default']
        ]), { timeoutMs: 25000 });
        if (!response.success) { return response; }
        var data = response.data;
        var rows = kit.isObject(data) && Array.isArray(data.results) && data.results.map(project);
        if (!rows || !rows.every(Boolean) || !kit.isObject(data.pager) || !Number.isInteger(data.pager.total_pages)) {
          return kit.failure('grubhub-orders-shape-mismatch');
        }
        rows.forEach(add);
        // Grocery orders live on a partner page. The site shows only a link to them here.
        hasGroceryOrders = hasGroceryOrders || (Array.isArray(data.partner_results) && data.partner_results.length > 0);
        pages = data.pager.total_pages;
      }
    }
    return { success: true, status: 200, data: {
      orders: Array.from(orders.values()).slice(0, limit),
      has_more: hasMore || orders.size > limit,
      omits_grocery_orders: hasGroceryOrders
    } };
  }

  function pageRead(action, params, paths, execute) {
    return {
      tier: 'T1a',
      origin: GRUBHUB_ORIGIN,
      sideEffectClass: 'read',
      params: params,
      boundRead: {
        requests: paths.map(function (path) {
          return { method: 'GET', origin: GRUBHUB_API, path: path, credentials: 'include' };
        }),
        execute: execute
      },
      handle: function (args, ctx) {
        return ctx.executeBoundPageRead({ origin: ctx.origin, namespace: 'grubhub', action: action, args: args || {} }, ctx.tabId);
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
    'grubhub.list_restaurants': pageRead('list_restaurants', LIST_RESTAURANTS_PARAMS,
      ['/geocode', '/restaurants/search/search_listing'],
      function (args, ctx) { return ctx.runInPage(listRestaurantsInPage, { args: args }); }),
    'grubhub.get_restaurant': pageRead('get_restaurant', GET_RESTAURANT_PARAMS, ['/restaurants/*'],
      function (args, ctx) { return ctx.runInPage(getRestaurantInPage, { args: args }); }),
    'grubhub.list_orders': pageRead('list_orders', LIST_ORDERS_PARAMS, ['/session', '/carts', '/diners/*/search_listing'],
      function (args, ctx) { return ctx.runInPage(listOrdersInPage, { args: args }); }),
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
