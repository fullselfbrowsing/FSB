(function (global) {
  'use strict';

  /**
   * DoorDash same-origin GraphQL READ head.
   *
   * The selected www.doordash.com page sends the account, address, order,
   * payment-method and notification queries of the signed-in customer. Changes to
   * favorites, the profile, the default address and notifications are not included.
   */

  var DOORDASH_ORIGIN = 'https://www.doordash.com';
  var DOORDASH_SERVICE = 'doordash.com';
  var INT_LIMIT = 9007199254740991;

  var EMPTY_PARAMS = schema({});
  var LIST_ORDERS_PARAMS = schema({
    offset: integerSchema('Pagination offset (default 0)', 0),
    limit: integerSchema('Number of orders to return (default 10, max 50)', 1, 50),
    include_cancelled: { type: 'boolean', description: 'Include cancelled orders (default true)' }
  });
  var ORDER_ID_PARAMS = schema({
    order_id: { type: 'string', minLength: 1, description: 'Order ID to look up' }
  }, ['order_id']);

  // Each query is named after the field it reads.
  var QUERIES = {
    consumer: 'query consumer { consumer { id userId firstName lastName email phoneNumber timezone defaultCountry isGuest defaultAddress { id street city state zipCode printableAddress } } }',
    getAvailableAddresses: 'query getAvailableAddresses { getAvailableAddresses { id addressId street city subpremise state zipCode country lat lng timezone shortname printableAddress driverInstructions } }',
    getConsumerOrdersWithDetails: 'query getConsumerOrdersWithDetails($offset: Int!, $limit: Int!, $includeCancelled: Boolean) { getConsumerOrdersWithDetails(offset: $offset, limit: $limit, includeCancelled: $includeCancelled) { id orderUuid deliveryUuid createdAt submittedAt cancelledAt fulfilledAt isGroup isGift isPickup isRetail fulfillmentType isReorderable creator { firstName lastName } deliveryAddress { id } store { id name } orders { items { id name quantity originalItemPrice } } paymentCard { last4 type } grandTotal { unitAmount displayString } } }',
    getPaymentMethodList: 'query getPaymentMethodList { getPaymentMethodList { id isDefault type last4 expYear expMonth metadata { isDashCard isHsaFsaCard } } }',
    getHasNewNotifications: 'query getHasNewNotifications { getHasNewNotifications { hasNewNotifications numUnreadNotifications } }'
  };
  var SESSION = { name: 'consumer', query: 'query consumer { consumer { id isGuest } }' };

  var ORDER_BATCH = 20;
  var ORDER_SEARCH_DEPTH = 100;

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

  function bool(value) {
    return value === true;
  }

  function nullableStr(value) {
    return value === undefined || value === null ? null : String(value);
  }

  // A full card number must never leave through a field that promises four digits.
  function lastFour(value) {
    return /^\d{4}$/.test(str(value)) ? String(value) : '';
  }

  function mapAddress(a) {
    return {
      id: str(a.id),
      address_id: str(a.addressId),
      street: str(a.street),
      city: str(a.city),
      subpremise: str(a.subpremise),
      state: str(a.state),
      zip_code: str(a.zipCode),
      country: str(a.country),
      lat: num(a.lat),
      lng: num(a.lng),
      timezone: str(a.timezone),
      shortname: str(a.shortname),
      printable_address: str(a.printableAddress),
      driver_instructions: nullableStr(a.driverInstructions)
    };
  }

  function mapConsumer(c) {
    return {
      id: str(c.id),
      user_id: str(c.userId),
      first_name: str(c.firstName),
      last_name: str(c.lastName),
      email: str(c.email),
      phone_number: str(c.phoneNumber),
      timezone: str(c.timezone),
      default_country: str(c.defaultCountry),
      is_guest: bool(c.isGuest),
      default_address: c.defaultAddress ? {
        id: str(c.defaultAddress.id),
        street: str(c.defaultAddress.street),
        city: str(c.defaultAddress.city),
        state: str(c.defaultAddress.state),
        zip_code: str(c.defaultAddress.zipCode),
        printable_address: str(c.defaultAddress.printableAddress)
      } : null
    };
  }

  function mapOrderItem(item) {
    item = item || {};
    return {
      id: str(item.id),
      name: str(item.name),
      quantity: num(item.quantity),
      original_item_price: num(item.originalItemPrice)
    };
  }

  function mapOrder(o) {
    var items = [];
    var suborders = list(o.orders);
    for (var i = 0; i < suborders.length; i++) {
      var subItems = list(suborders[i] && suborders[i].items);
      for (var j = 0; j < subItems.length; j++) {
        items.push(mapOrderItem(subItems[j]));
      }
    }
    var store = o.store || {};
    var creator = o.creator || {};
    var deliveryAddress = o.deliveryAddress || {};
    var paymentCard = o.paymentCard || {};
    var grandTotal = o.grandTotal || {};
    return {
      id: str(o.id),
      order_uuid: str(o.orderUuid),
      delivery_uuid: str(o.deliveryUuid),
      created_at: str(o.createdAt),
      submitted_at: str(o.submittedAt),
      cancelled_at: nullableStr(o.cancelledAt),
      fulfilled_at: nullableStr(o.fulfilledAt),
      is_group: bool(o.isGroup),
      is_gift: bool(o.isGift),
      is_pickup: bool(o.isPickup),
      is_retail: bool(o.isRetail),
      is_reorderable: bool(o.isReorderable),
      fulfillment_type: str(o.fulfillmentType),
      store_name: str(store.name),
      store_id: str(store.id),
      creator_name: [creator.firstName, creator.lastName].filter(Boolean).join(' '),
      delivery_address_id: str(deliveryAddress.id),
      items: items,
      payment_card_type: str(paymentCard.type),
      payment_card_last4: lastFour(paymentCard.last4),
      grand_total_display: str(grandTotal.displayString),
      grand_total_cents: num(grandTotal.unitAmount)
    };
  }

  function mapPaymentMethod(p) {
    var meta = p.metadata || {};
    return {
      id: str(p.id),
      is_default: bool(p.isDefault),
      type: str(p.type),
      last4: lastFour(p.last4),
      exp_year: str(p.expYear),
      exp_month: str(p.expMonth),
      is_dash_card: bool(meta.isDashCard),
      is_hsa_fsa_card: bool(meta.isHsaFsaCard)
    };
  }

  // Runs in the selected page. The session cookie is HttpOnly, so the page sees only a marker that
  // can outlive it. Guests have a profile too, so the first query asks whose session answers.
  async function runQueriesInPage(request) {
    var kit = FsbPageKit.open(request);
    var marker = kit.cookie('dd_cx_logged_in');
    if (!marker || marker === 'false') { return kit.failure('doordash-signed-out', 'RECIPE_LOGGED_OUT'); }
    var headers = { 'Content-Type': 'application/json', 'x-channel-id': 'marketplace', 'x-experience-id': 'doordash' };
    var csrf = kit.cookie('csrf_token');
    if (csrf) { headers['x-csrftoken'] = csrf; }

    var response;
    var data;
    for (var i = 0; i < request.operations.length; i++) {
      var operation = request.operations[i];
      response = await kit.fetchJson('/graphql/' + operation.name + '?operation=' + operation.name, {
        method: 'POST', headers: headers,
        body: JSON.stringify({ operationName: operation.name, variables: operation.variables || {}, query: operation.query })
      });
      if (!response.success) { return response; }
      if (Array.isArray(response.data?.errors) && response.data.errors.length) { return kit.failure('doordash-graphql-errors'); }
      data = response.data?.data?.[operation.name];
      if (operation.name === 'consumer') {
        if (!kit.isObject(data) || !data.id || typeof data.isGuest !== 'boolean') { return kit.failure('doordash-graphql-shape-mismatch'); }
        if (data.isGuest) { return kit.failure('doordash-signed-out', 'RECIPE_LOGGED_OUT'); }
      }
    }
    return { success: true, status: response.status, data: data };
  }

  function succeed(result, data) {
    return { success: true, status: result.status, data: data };
  }

  async function readRows(ctx, operations) {
    var result = await ctx.runInPage(runQueriesInPage, { operations: operations });
    if (!result.success) { return result; }
    var valid = Array.isArray(result.data) && result.data.every(function (row) { return isObject(row) && row.id; });
    return valid ? result : ctx.failure('doordash-graphql-shape-mismatch');
  }

  function ordersQuery(offset, limit, includeCancelled) {
    return { name: 'getConsumerOrdersWithDetails', query: QUERIES.getConsumerOrdersWithDetails,
      variables: { offset: offset, limit: limit, includeCancelled: includeCancelled } };
  }

  async function getCurrentUser(args, ctx) {
    var result = await ctx.runInPage(runQueriesInPage, { operations: [{ name: 'consumer', query: QUERIES.consumer }] });
    return result.success ? succeed(result, { consumer: mapConsumer(result.data) }) : result;
  }

  async function listAddresses(args, ctx) {
    var result = await readRows(ctx, [SESSION, { name: 'getAvailableAddresses', query: QUERIES.getAvailableAddresses }]);
    return result.success ? succeed(result, { addresses: result.data.map(mapAddress) }) : result;
  }

  async function listPaymentMethods(args, ctx) {
    var result = await readRows(ctx, [SESSION, { name: 'getPaymentMethodList', query: QUERIES.getPaymentMethodList }]);
    return result.success ? succeed(result, { payment_methods: result.data.map(mapPaymentMethod) }) : result;
  }

  async function getNotifications(args, ctx) {
    var result = await ctx.runInPage(runQueriesInPage,
      { operations: [SESSION, { name: 'getHasNewNotifications', query: QUERIES.getHasNewNotifications }] });
    if (!result.success) { return result; }
    var status = result.data;
    if (!isObject(status) || typeof status.hasNewNotifications !== 'boolean' || !Number.isInteger(status.numUnreadNotifications)) {
      return ctx.failure('doordash-graphql-shape-mismatch');
    }
    return succeed(result, { status: {
      has_new_notifications: status.hasNewNotifications,
      num_unread_notifications: status.numUnreadNotifications
    } });
  }

  // The server may return fewer orders than it was asked for, so only an empty page is the end.
  async function listOrders(args, ctx) {
    var offset = args.offset || 0;
    var result = await readRows(ctx, [SESSION, ordersQuery(offset, args.limit || 10, args.include_cancelled !== false)]);
    if (!result.success) { return result; }
    var count = result.data.length;
    return succeed(result, { orders: result.data.map(mapOrder), next_offset: count ? offset + count : null });
  }

  // No single-order query is known to return these fields, so this searches the recent history.
  async function getOrder(args, ctx) {
    var target = args.order_id.trim();
    if (!target) { return ctx.failure('doordash-order-id-required', 'RECIPE_SCHEMA_INVALID'); }
    var offset = 0;
    while (offset < ORDER_SEARCH_DEPTH) {
      var operation = ordersQuery(offset, ORDER_BATCH, true);
      var result = await readRows(ctx, offset ? [operation] : [SESSION, operation]);
      if (!result.success) { return result; }
      if (!result.data.length) { return ctx.failure('doordash-order-not-found'); }
      var match = result.data.find(function (order) { return str(order.id) === target || str(order.orderUuid) === target; });
      if (match) { return succeed(result, { order: mapOrder(match) }); }
      offset += result.data.length;
    }
    return ctx.failure('doordash-order-not-in-recent-history');
  }

  function queryRule(name, purpose) {
    return { method: 'POST', origin: DOORDASH_ORIGIN, path: '/graphql/' + name, query: { operation: [name] },
      graphql: [name], purpose: purpose };
  }

  var SESSION_RULE = queryRule('consumer', 'Reads the profile of the signed-in customer.');
  var ORDERS_RULE = queryRule('getConsumerOrdersWithDetails', 'Reads a page of the order history.');

  function readHandler(action, params, requests, execute) {
    return {
      tier: 'T1a',
      origin: DOORDASH_ORIGIN,
      sideEffectClass: 'read',
      params: params,
      boundRead: { requests: requests, execute: execute },
      handle: function (args, ctx) {
        return ctx.executeBoundPageRead({ origin: ctx.origin, namespace: 'doordash', action: action, args: args || {} }, ctx.tabId);
      }
    };
  }

  var handlers = {
    'doordash.get_current_user': readHandler('get_current_user', EMPTY_PARAMS, [SESSION_RULE], getCurrentUser),
    'doordash.list_addresses': readHandler('list_addresses', EMPTY_PARAMS,
      [SESSION_RULE, queryRule('getAvailableAddresses', 'Reads the saved delivery addresses.')], listAddresses),
    'doordash.list_orders': readHandler('list_orders', LIST_ORDERS_PARAMS, [SESSION_RULE, ORDERS_RULE], listOrders),
    'doordash.get_order': readHandler('get_order', ORDER_ID_PARAMS, [SESSION_RULE, ORDERS_RULE], getOrder),
    'doordash.list_payment_methods': readHandler('list_payment_methods', EMPTY_PARAMS,
      [SESSION_RULE, queryRule('getPaymentMethodList', 'Reads the saved payment methods.')], listPaymentMethods),
    'doordash.get_notifications': readHandler('get_notifications', EMPTY_PARAMS,
      [SESSION_RULE, queryRule('getHasNewNotifications', 'Reads the unread notification count.')], getNotifications)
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
            service: DOORDASH_SERVICE,
            sideEffectClass: handlers[slug].sideEffectClass,
            params: handlers[slug].params
          }
        });
      }
    }
  }

  global.FsbHandlerDoordash = handlers;
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = handlers;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this);
