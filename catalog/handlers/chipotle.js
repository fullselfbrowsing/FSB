(function (global) {
  'use strict';

  /**
   * Chipotle public services READ head.
   *
   * chipotle.com loads restaurants, menus and the ordering status from its public gateway, also for
   * signed-out visitors. These reads send the site's own web key and no cookies. The page also sets up
   * bot protection for its own requests to this host. These reads run outside the page's scripts and
   * carry nothing from it. The answers hold no account data. Customer, payment, rewards, order-history,
   * page-state and restaurant-search rows stay in the discovery tail.
   */

  var CHIPOTLE_ORIGIN = 'https://www.chipotle.com';
  var CHIPOTLE_SERVICE = 'chipotle.com';
  var SERVICES_BASE = 'https://services.chipotle.com';
  // The public web key in the site's script (orderweb-cdn.chipotle.com/js/app.js).
  var SUBSCRIPTION_KEY = 'b4d9f36380184a3788857063bce25d6a';
  var INT_LIMIT = 9007199254740991;

  var STATUS_PATH = '/onlineorderingstatus';
  var RESTAURANT_PATH = '/restaurant/v3/restaurant/*';
  var MENU_PATH = '/menuinnovation/v1/restaurants/*/onlinemenu';
  var MEALS_PATH = '/menuinnovation/v1/restaurants/*/onlinemeals';
  var MENU_DETAILS_PATH = '/menu-metadata/v1/menu-metadata';

  // The gateway answers an unknown country with the US status. The UK site has its own gateway.
  var COUNTRIES = ['US', 'CA'];

  var COUNTRY_PARAMS = schema({
    country: { type: 'string', description: 'Country code (default "US")' }
  });
  var RESTAURANT_PARAMS = schema({
    restaurant_id: {
      type: 'integer',
      minimum: -INT_LIMIT,
      maximum: INT_LIMIT,
      description: 'Restaurant ID (from find_restaurants)'
    }
  }, ['restaurant_id']);

  function schema(properties, required) {
    var out = {
      type: 'object',
      properties: properties || {},
      additionalProperties: false
    };
    if (required && required.length) { out.required = required; }
    return out;
  }

  // Text that Chipotle leaves out reads as '', a number as null.
  function str(value) {
    return value === undefined || value === null ? '' : String(value);
  }

  function num(value) {
    return Number.isFinite(value) ? value : null;
  }

  function list(value) {
    return Array.isArray(value) ? value : [];
  }

  function mapAddress(a) {
    return {
      type: str(a.addressType),
      line1: str(a.addressLine1),
      line2: str(a.addressLine2).trim(),
      city: str(a.locality),
      state: str(a.administrativeArea),
      zip: str(a.postalCode),
      country: str(a.countryCode),
      latitude: num(a.latitude),
      longitude: num(a.longitude)
    };
  }

  function mapRestaurant(r) {
    return {
      id: r.restaurantNumber,
      name: str(r.restaurantName),
      status: str(r.restaurantStatus),
      distance: num(r.distance),
      addresses: list(r.addresses).map(mapAddress),
      phone: str(r.phoneNumber),
      online_ordering: r.onlineOrdering?.onlineOrderingEnabled === true,
      has_chipotlane: r.chipotlane?.chipotlanePickupEnabled === true
    };
  }

  function mapHour(h) {
    return {
      day_of_week: str(h.dayOfWeek),
      open_time: str(h.openDateTime),
      close_time: str(h.closeDateTime)
    };
  }

  function mapPreconfiguredMeal(meal) {
    return {
      id: meal.mealId,
      name: meal.mealName,
      type: str(meal.mealType),
      description: str(meal.description)
    };
  }

  // Runs in the selected tab, so it cannot use anything declared outside it.
  function fetchServicesInPage(request) {
    return FsbPageKit.open(request).fetchJson(request.url, {
      headers: { 'Ocp-Apim-Subscription-Key': request.subscriptionKey }
    });
  }

  async function readServices(ctx, path, query) {
    var result = await ctx.runInPage(fetchServicesInPage, {
      url: SERVICES_BASE + path + '?' + new URLSearchParams(query),
      subscriptionKey: SUBSCRIPTION_KEY
    });
    // No sign-in is involved, so neither answer means that the user is signed out.
    return result.redirected || result.status === 401 ? ctx.failure('chipotle-services-refused') : result;
  }

  async function readRestaurantRoute(ctx, path, restaurantId, query) {
    if (restaurantId < 1) { return ctx.failure('chipotle-invalid-restaurant-id', 'RECIPE_SCHEMA_INVALID'); }
    var result = await readServices(ctx, path.replace('*', restaurantId), query);
    return result.status === 404 || result.status === 410 ? ctx.failure('chipotle-restaurant-not-found') : result;
  }

  async function getOrderingStatus(args, ctx) {
    var country = (args.country || 'US').trim().toUpperCase();
    if (!COUNTRIES.includes(country)) { return ctx.failure('chipotle-unsupported-country', 'RECIPE_SCHEMA_INVALID'); }
    var result = await readServices(ctx, STATUS_PATH, { country: country });
    if (!result.success) { return result; }
    // The gateway mixes IsOnline and isWebOrderingOnline. The site ignores the case of the first letter.
    var flags = ['isOnline', 'isWebOrderingOnline', 'deliveryOnline', 'isWebDeliveryOnline'].map(function (name) {
      return result.data?.[name] ?? result.data?.[name[0].toUpperCase() + name.slice(1)];
    });
    if (flags.some(function (flag) { return typeof flag !== 'boolean'; })) {
      return ctx.failure('chipotle-services-shape-mismatch');
    }
    return { success: true, status: result.status, data: {
      online_ordering: flags[0] && flags[1],
      delivery: flags[2] && flags[3],
      // The status has no flag for these two.
      group_order: null,
      catering: null
    } };
  }

  async function getRestaurant(args, ctx) {
    var result = await readRestaurantRoute(ctx, RESTAURANT_PATH, args.restaurant_id,
      { embed: 'addresses,realHours,onlineOrdering,chipotlane,sustainability' });
    if (!result.success) { return result; }
    if (result.data?.restaurantNumber !== args.restaurant_id) { return ctx.failure('chipotle-services-shape-mismatch'); }
    return { success: true, status: result.status, data: {
      restaurant: mapRestaurant(result.data),
      hours: list(result.data.realHours).map(mapHour)
    } };
  }

  async function getMenu(args, ctx) {
    var result = await readRestaurantRoute(ctx, MENU_PATH, args.restaurant_id,
      { channelId: 'web', includeUnavailableItems: 'true' });
    if (!result.success) { return result; }
    var entrees = result.data?.entrees;
    if (result.data?.restaurantId !== args.restaurant_id || !Array.isArray(entrees) || entrees.some(function (item) {
      return !item?.itemId || !item.itemName || !Number.isFinite(item.unitPrice) || typeof item.isItemAvailable !== 'boolean';
    })) { return ctx.failure('chipotle-services-shape-mismatch'); }
    // The site takes the images from this second document. Without it the prices still stand.
    var details = await readServices(ctx, MENU_DETAILS_PATH, { channel: 'web', region: 'US' });
    return { success: true, status: result.status, data: {
      restaurant_id: args.restaurant_id,
      items: entrees.map(function (item) {
        return {
          id: item.itemId,
          name: item.itemName,
          description: str(item.itemType),
          price: item.unitPrice,
          // The details count only the filling: 180 for a chicken burrito and 0 for a veggie one.
          calories: '',
          image_url: str(details.data?.items?.[item.itemId]?.thumbnailUrl),
          is_available: item.isItemAvailable
        };
      })
    } };
  }

  async function getPreconfiguredMeals(args, ctx) {
    var result = await readRestaurantRoute(ctx, MEALS_PATH, args.restaurant_id, { includeUnavailableItems: 'true' });
    if (!result.success) { return result; }
    if (!Array.isArray(result.data) || result.data.some(function (meal) { return !meal?.mealId || !meal.mealName; })) {
      return ctx.failure('chipotle-services-shape-mismatch');
    }
    return { success: true, status: result.status, data: { meals: result.data.map(mapPreconfiguredMeal) } };
  }

  function servicesRequest(path, query) {
    return { method: 'GET', origin: SERVICES_BASE, path: path, credentials: 'omit', query: query };
  }

  function readHandler(action, params, requests, execute) {
    return {
      tier: 'T1a',
      origin: CHIPOTLE_ORIGIN,
      sideEffectClass: 'read',
      params: params,
      boundRead: { requests: requests, execute: execute },
      handle: function (args, ctx) {
        return ctx.executeBoundPageRead({
          origin: ctx.origin, namespace: 'chipotle', action: action, args: args || {}
        }, ctx.tabId);
      }
    };
  }

  var handlers = {
    'chipotle.get_ordering_status': readHandler('get_ordering_status', COUNTRY_PARAMS,
      [servicesRequest(STATUS_PATH, { country: COUNTRIES })], getOrderingStatus),
    'chipotle.get_restaurant': readHandler('get_restaurant', RESTAURANT_PARAMS,
      [servicesRequest(RESTAURANT_PATH)], getRestaurant),
    'chipotle.get_menu': readHandler('get_menu', RESTAURANT_PARAMS, [
      servicesRequest(MENU_PATH, { channelId: ['web'] }),
      servicesRequest(MENU_DETAILS_PATH, { channel: ['web'], region: ['US'] })
    ], getMenu),
    'chipotle.get_preconfigured_meals': readHandler('get_preconfigured_meals', RESTAURANT_PARAMS,
      [servicesRequest(MEALS_PATH)], getPreconfiguredMeals)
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
            service: CHIPOTLE_SERVICE,
            sideEffectClass: handlers[slug].sideEffectClass,
            params: handlers[slug].params
          }
        });
      }
    }
  }

  global.FsbHandlerChipotle = handlers;
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = handlers;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this);
