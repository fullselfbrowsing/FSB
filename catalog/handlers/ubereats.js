(function (global) {
  'use strict';

  // The reads call the JSON endpoints that the Uber Eats site itself uses. Uber does not document them.

  var UBEREATS_ORIGIN = 'https://www.ubereats.com';
  var UBEREATS_SERVICE = 'www.ubereats.com';
  var INT_LIMIT = 9007199254740991;

  var LIST_RESTAURANTS_PARAMS = schema({
    address: { description: 'Delivery address to find restaurants for', type: 'string' },
    query: { description: 'Search term (cuisine, dish, or restaurant name)', type: 'string' },
    limit: integerSchema('Maximum number of restaurants to return', 1, 50)
  });
  var RESTAURANT_ID_PARAMS = schema({
    restaurant_id: {
      type: 'string',
      minLength: 1,
      description: 'The restaurant ID to fetch the menu for'
    }
  }, ['restaurant_id']);
  var LIST_ORDERS_PARAMS = schema({
    status: {
      description: 'Filter orders by status',
      type: 'string',
      enum: ['active', 'completed', 'cancelled']
    },
    limit: integerSchema('Maximum number of orders to return', 1, 50)
  });
  var CANCEL_ORDER_PARAMS = schema({
    order_id: { type: 'string', minLength: 1, description: 'The order ID to cancel' },
    reason: { description: 'Optional cancellation reason', type: 'string' }
  }, ['order_id']);
  var PLACE_ORDER_PARAMS = schema({
    restaurant_id: { type: 'string', minLength: 1, description: 'The restaurant to order from' },
    items: {
      minItems: 1,
      type: 'array',
      items: schema({
        item_id: { type: 'string', description: 'Menu item ID' },
        quantity: integerSchema('Quantity of this item', 1, INT_LIMIT)
      }, ['item_id', 'quantity']),
      description: 'The cart items to order'
    },
    delivery_address: { type: 'string', minLength: 1, description: 'The address to deliver to' },
    tip_amount: { description: 'Optional tip amount in dollars', type: 'number' }
  }, ['restaurant_id', 'items', 'delivery_address']);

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
      reason: reason || 'ubereats-api-shape-mismatch',
      fellBackToDom: true
    });
  }

  // Runs in the selected tab, so it cannot use anything declared outside it.
  async function readUberEatsInPage(request) {
    var kit = FsbPageKit.open(request);
    var args = kit.args;
    var limit = args.limit || 20;
    // Outside the United States a path starts with a locale such as /fr-en.
    var locale = /^\/([a-z]{2}(?:-[a-z]{2})?)(?:\/|$)/.exec(location.pathname);

    // Uber Eats reports most errors with HTTP 200 and a status word.
    async function call(name, body) {
      var response = await kit.fetchJson('/_p/api/' + name + (locale ? '?localeCode=' + locale[1] : ''), {
        method: 'POST',
        // A fixed value that the site itself sends, not a session token.
        headers: { 'Content-Type': 'application/json', 'x-csrf-token': 'x' },
        body: JSON.stringify(body)
      });
      if (!response.success) { return response; }
      var answer = kit.isObject(response.data) ? response.data : {};
      if (!kit.isObject(answer.data)) { return kit.failure('ubereats-response-shape-mismatch'); }
      if (answer.status === 'success') { return { success: true, status: response.status, data: answer.data }; }
      var code = String(answer.data.code);
      if (code === '401' || code === '403' || /missing user uuid/i.test(answer.data.message)) {
        return kit.failure('ubereats-signed-out', 'RECIPE_LOGGED_OUT');
      }
      return kit.failure(name === 'getStoreV1' && code === '404' ? 'ubereats-restaurant-not-found' : 'ubereats-request-refused');
    }

    // Returns a failure for a visitor who is signed out.
    async function readUser() {
      var user = await call('getUserV1', { shouldGetSubsMetadata: true });
      return user.success && user.data.isLoggedIn !== true ? kit.failure('ubereats-signed-out', 'RECIPE_LOGGED_OUT') : user;
    }

    // Most labels are objects with a text field. The stores on the FEATURED_STORES shelf have a plain string as title.
    function text(value) {
      var label = kit.isObject(value) ? value.text : value;
      return typeof label === 'string' ? label.trim() : '';
    }

    // Lower-case words without accents or punctuation, for comparing what a person typed.
    function words(value) {
      return value.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
    }

    // Amounts are in hundredths of the main unit, also in a currency without minor units: 1320000 shows as 13,200 yen.
    // They can carry a fraction such as 1632.9999999999998. Uber Eats rounds a half to the even neighbour, so 1012.5
    // shows as 10.12 and 1087.5 as 10.88.
    function money(amount, currency) {
      if (typeof amount !== 'number' || !/^[A-Z]{3}$/.test(currency)) { return null; }
      var rounded = Math.round(amount);
      if (amount % 1 === 0.5 && rounded % 2) { rounded -= 1; }
      return rounded / 100;
    }

    function isoTime(value) {
      var time = new Date(value || NaN);
      return Number.isNaN(time.getTime()) ? null : time.toISOString();
    }

    function quantity(items) {
      return Array.isArray(items) ? items.reduce(function (sum, item) { return sum + item.quantity; }, 0) : null;
    }

    async function readMenu() {
      var response = await call('getStoreV1', {
        storeUuid: request.storeUuid, diningMode: 'DELIVERY', time: { asap: true }, cbType: 'EATER_ENDORSED'
      });
      if (!response.success) { return response; }
      var store = response.data;
      if (store.uuid !== request.storeUuid) { return kit.failure('ubereats-restaurant-mismatch'); }
      if (!kit.isObject(store.catalogSectionsMap)) { return kit.failure('ubereats-response-shape-mismatch'); }

      var items = new Map();
      Object.values(store.catalogSectionsMap).flat().forEach(function (block) {
        var content = block.payload && block.payload.standardItemsPayload;
        ((content && content.catalogItems) || []).forEach(function (item) {
          // Featured, reordered and discounted items come first and appear again in their own category.
          items.delete(item.uuid);
          items.set(item.uuid, {
            item_id: item.uuid,
            name: item.title,
            price: money(item.price, store.currencyCode),
            description: item.itemDescription || '',
            image_url: item.imageUrl || '',
            category: text(content.title),
            sold_out: item.isSoldOut === true || item.isAvailable === false
          });
        });
      });
      var menu = Array.from(items.values());
      if (!menu.length) { return kit.failure('ubereats-menu-missing'); }
      if (menu.some(function (item) { return !item.item_id || !item.name || item.price === null; })) {
        return kit.failure('ubereats-response-shape-mismatch');
      }
      return { success: true, status: response.status, data: {
        restaurant_id: store.uuid,
        restaurant_name: store.title,
        is_orderable: store.isOrderable === true,
        currency_code: store.currencyCode,
        menu: menu,
        // A shop with aisles sends only its first items, and the offset where the next ones start.
        truncated: (store.storeMerchantTypeInfo || {}).isMultiLevel === true || 'offset' in (store.catalogSectionPagingInfo || {})
      } };
    }

    async function readOrders() {
      // The whole read has 27 seconds and one request can take 15, so no further history page starts after 10.
      var deadline = Date.now() + 10000;
      // An empty list must not stand for a visitor who is signed out.
      var user = await readUser();
      if (!user.success) { return user; }

      // An order can be in both lists. The history knows more about it and is read last.
      var orders = new Map();
      function matching() {
        return Array.from(orders.values()).filter(function (order) { return !args.status || order.status === args.status; });
      }

      var current = await call('getActiveOrdersV1', {
        orderUuid: null, timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
        showAppUpsellIllustration: true, isDirectTracking: false
      });
      if (!current.success) { return current; }
      if (!Array.isArray(current.data.orders) || !current.data.orders.every(function (order) { return order.uuid; })) {
        return kit.failure('ubereats-response-shape-mismatch');
      }
      current.data.orders.forEach(function (order) {
        var info = order.orderInfo || {};
        var facts = (order.analytics || {}).data || {};
        orders.set(order.uuid, {
          id: order.uuid,
          // The endpoint is known to answer ACTIVE and COMPLETED. The word for a canceled order is an assumption.
          status: info.orderPhase === 'COMPLETED' ? 'completed' : /^CANCEL/.test(info.orderPhase) ? 'cancelled' : 'active',
          restaurant_name: (info.storeInfo || {}).name || '',
          total: facts.order_total ? Number(facts.order_total) : null,
          currency_code: facts.order_currency || '',
          created_at: isoTime(Number(facts.order_creation_time)),
          completed_at: null,
          item_count: quantity((order.activeOrderOverview || {}).items)
        });
      });

      var more = false;
      var last = '';
      // Uber Eats sends ten orders at a time, newest first, and has no filter for the status.
      for (var page = 0; page < 10; page += 1) {
        var past = await call('getPastOrdersV1', { lastWorkflowUUID: last });
        if (!past.success) { return past; }
        var ids = past.data.orderUuids;
        var known = past.data.ordersMap;
        if (!Array.isArray(ids) || !ids.every(function (id) {
          var order = known[id] && known[id].baseEaterOrder;
          return order && order.uuid === id && typeof order.isCancelled === 'boolean' && typeof order.isCompleted === 'boolean';
        })) { return kit.failure('ubereats-response-shape-mismatch'); }
        ids.forEach(function (id) {
          var order = known[id].baseEaterOrder;
          var created = (order.orderStateChanges || []).find(function (change) { return change.type === 'CREATED'; }) || {};
          orders.set(id, {
            id: id,
            status: order.isCancelled ? 'cancelled' : order.isCompleted ? 'completed' : 'active',
            restaurant_name: (known[id].storeInfo || {}).title || '',
            total: money((known[id].fareInfo || {}).totalPrice, order.currencyCode),
            currency_code: order.currencyCode || '',
            created_at: isoTime(created.stateChangeTime),
            completed_at: order.isCompleted ? isoTime(order.completedAt) : null,
            item_count: quantity((order.shoppingCart || {}).items)
          });
        });
        more = ids.length > 0 && (past.data.meta || {}).hasMore !== false;
        // Unfinished orders are the newest, so a page without one ends the search for active orders.
        if (args.status === 'active' && !ids.some(function (id) { return orders.get(id).status === 'active'; })) { more = false; }
        if (!more || matching().length >= limit || Date.now() >= deadline) { break; }
        last = ids[ids.length - 1];
      }
      // Another tab can change the session during the read. The orders must all belong to one account.
      var after = await readUser();
      if (!after.success) { return after; }
      if (!after.data.uuid || after.data.uuid !== user.data.uuid) { return kit.failure('ubereats-account-changed'); }
      var list = matching();
      return { success: true, status: user.status, data: { orders: list.slice(0, limit), truncated: more || list.length > limit } };
    }

    async function readRestaurants() {
      // The site searches near the delivery address that is set on it. A read must not change that address.
      var place = kit.parseJson(kit.cookie('uev2.loc'));
      if (!kit.isObject(place) || !Number.isFinite(place.latitude) || !Number.isFinite(place.longitude)) {
        return kit.failure('ubereats-delivery-address-missing');
      }
      var address = place.address || {};
      var lines = [address.eaterFormattedAddress, address.address1, address.address2, address.title, address.subtitle]
        .filter(Boolean).map(function (line) { return ' ' + words(line) + ' '; });
      var isSame = (args.address || '').split(',').map(words).filter(Boolean).every(function (part) {
        return lines.some(function (line) { return line.includes(' ' + part + ' '); });
      });
      if (!isSame) { return kit.failure('ubereats-delivery-address-differs'); }

      var query = (args.query || '').trim();
      if (query) {
        // Signed out, a search for pizza has returned unrelated stores under the title of a real answer.
        var user = await readUser();
        if (!user.success) { return user; }
      }
      var response = query ? await call('getSearchFeedV1', {
        userQuery: query, date: '', startTime: 0, endTime: 0, sortAndFilters: [], vertical: 'ALL', searchSource: 'SEARCH_BAR',
        displayType: 'SEARCH_RESULTS', searchType: 'GLOBAL_SEARCH', keyName: '', cacheKey: '', recaptchaToken: ''
      }) : await call('getFeedV1', { cacheKey: '', feedSessionCount: { announcementCount: 0, announcementLabel: '' } });
      if (!response.success) { return response; }
      var feed = response.data;
      if (!Array.isArray(feed.feedItems)) { return kit.failure('ubereats-response-shape-mismatch'); }
      // The title names the query that was answered. It does not prove that the stores match it.
      if (query && !words(String(feed.title)).includes(words(query))) { return kit.failure('ubereats-search-changed'); }
      if (feed.isInServiceArea === false) { return kit.failure('ubereats-outside-service-area'); }

      // The other branches of a chain are in a carousel, which comes after the direct results here.
      var found = [];
      feed.feedItems.forEach(function (item) {
        if (item.type === 'REGULAR_STORE') { found.push({ store: item.store, section: '' }); }
        if (item.type === 'MINI_STORE_WITH_ITEMS') { found.push({ store: item.miniStoreWithItems.store, section: '' }); }
      });
      feed.feedItems.forEach(function (item) {
        if (item.type !== 'REGULAR_CAROUSEL' && item.type !== 'FEATURED_STORES') { return; }
        var shelf = item.type === 'FEATURED_STORES' ? item.payload : item.carousel;
        (shelf.stores || []).forEach(function (store) {
          found.push({ store: store, section: text((shelf.header || {}).title) });
        });
      });

      var restaurants = new Map();
      found.forEach(function (entry) {
        var store = entry.store;
        function badge(type) {
          return text((store.meta || []).find(function (item) { return item.badgeType === type; }));
        }
        if (restaurants.has(store.storeUuid)) { return; }
        // Missing in some answers. A known state decides whether the store is closed.
        var facts = (store.tracking || store.trackingCode || {}).storePayload || {};
        var state = facts.storeAvailablityState;
        // A store that does not deliver now can have a text such as "Opens 11:00 AM" in place of the delivery time.
        var deliveryTime = facts.isOrderable === false || badge('CLOSED_ETA') ? '' : badge('ETD');
        var link = store.actionUrl ? new URL(store.actionUrl, request.origin) : null;
        restaurants.set(store.storeUuid, {
          id: store.storeUuid,
          name: text(store.title),
          url: link ? link.href : '',
          rating: Number(text(store.rating)) || null,
          delivery_time: deliveryTime,
          delivery_fee: badge('FARE') || badge('MembershipBenefit'),
          sponsored: !!badge('SPONSORED'),
          // A closed store can lack the badge. Without a state, it has no delivery time and a line that says when it opens.
          // Promotions stand in the same place, marked SIGNPOSTS.
          closed: !!badge('CLOSED') || (state ? state === 'STORE_CLOSED' : !deliveryTime && (store.meta2 || []).some(function (line) {
            return line.badgeType !== 'SIGNPOSTS' && text(line);
          })),
          // The site also lists stores that do not deliver to the address, with a link that opens in pickup mode.
          pickup: !!link && link.searchParams.get('diningMode') === 'PICKUP',
          section: entry.section
        });
      });
      var list = Array.from(restaurants.values());
      if (list.some(function (item) { return !item.id || !item.name; })) { return kit.failure('ubereats-response-shape-mismatch'); }
      return { success: true, status: response.status, data: {
        restaurants: list.slice(0, limit),
        truncated: list.length > limit || (feed.meta || {}).hasMore === true
      } };
    }

    // A field that is not where it is expected throws.
    try {
      return await { menu: readMenu, orders: readOrders, restaurants: readRestaurants }[request.read]();
    } catch (_err) {
      return kit.failure('ubereats-response-shape-mismatch');
    }
  }

  // A store link ends in the same ID, written as base64url.
  function storeUuid(id) {
    var value = id.trim();
    if (/^[\w-]{22}$/.test(value)) {
      value = Array.from(atob(value.replace(/-/g, '+').replace(/_/g, '/')), function (char) {
        return char.charCodeAt(0).toString(16).padStart(2, '0');
      }).join('').replace(/^(.{8})(.{4})(.{4})(.{4})/, '$1-$2-$3-$4-');
    }
    return /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value) ? value.toLowerCase() : '';
  }

  // endpoints maps each endpoint name to the reason why calling it changes nothing.
  function pageRead(slug, params, read, endpoints) {
    return {
      tier: 'T1a',
      origin: UBEREATS_ORIGIN,
      sideEffectClass: 'read',
      params: params,
      boundRead: {
        requests: Object.keys(endpoints).map(function (name) {
          return { method: 'POST', origin: UBEREATS_ORIGIN, path: '/_p/api/' + name, purpose: endpoints[name] };
        }),
        // The home feed of a large city is close to 3 MB.
        maxBytes: 8 * 1024 * 1024,
        execute: function (args, ctx) {
          if (read !== 'menu') { return ctx.runInPage(readUberEatsInPage, { read: read, args: args }); }
          var id = storeUuid(args.restaurant_id);
          return id ? ctx.runInPage(readUberEatsInPage, { read: read, storeUuid: id })
            : ctx.failure('ubereats-invalid-restaurant-id', 'RECIPE_SCHEMA_INVALID');
        }
      },
      handle: function (args, ctx) {
        return ctx.executeBoundPageRead({
          origin: ctx.origin, namespace: 'ubereats', action: slug.slice('ubereats.'.length), args: args || {}
        }, ctx.tabId);
      }
    };
  }

  function guarded(slug, sideEffectClass, params, reason) {
    return {
      tier: 'T1a',
      origin: UBEREATS_ORIGIN,
      sideEffectClass: sideEffectClass,
      params: params,
      async handle() {
        return fallback(slug, reason);
      }
    };
  }

  var handlers = {
    'ubereats.list_restaurants': pageRead('ubereats.list_restaurants', LIST_RESTAURANTS_PARAMS, 'restaurants', {
      getUserV1: 'Tells whether the session is signed in.',
      getSearchFeedV1: 'Searches stores near the delivery address in the session.',
      getFeedV1: 'Lists the stores of the home page for that address.'
    }),
    'ubereats.get_menu': pageRead('ubereats.get_menu', RESTAURANT_ID_PARAMS, 'menu', {
      getStoreV1: 'Loads one store page with its menu.'
    }),
    'ubereats.list_orders': pageRead('ubereats.list_orders', LIST_ORDERS_PARAMS, 'orders', {
      getUserV1: 'Tells whether the session is signed in.',
      getActiveOrdersV1: 'Lists the orders that are under way.',
      getPastOrdersV1: 'Lists one page of the order history.'
    }),
    'ubereats.place_order': guarded(
      'ubereats.place_order',
      'write',
      PLACE_ORDER_PARAMS,
      'unverified-ubereats-place-order-payment-mutation'
    ),
    'ubereats.cancel_order': guarded(
      'ubereats.cancel_order',
      'destructive',
      CANCEL_ORDER_PARAMS,
      'unverified-ubereats-cancel-order-mutation'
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
            service: UBEREATS_SERVICE,
            sideEffectClass: handlers[slug].sideEffectClass,
            params: handlers[slug].params
          }
        });
      }
    }
  }

  global.FsbHandlerUbereats = handlers;
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = handlers;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this);
