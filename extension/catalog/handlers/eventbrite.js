(function (global) {
  'use strict';

  // Eventbrite serves its v3 API on its own website under /api/v3, with the session of the page.
  // Event and search data is public. Orders belong to the signed-in account.
  // Eventbrite's own scripts send X-Requested-With on every call, so the reads do too.

  var ORIGIN = 'https://www.eventbrite.com';
  var SERVICE = 'www.eventbrite.com';
  var INT_LIMIT = 9007199254740991;

  // Eventbrite compares each word of a city with the start of its own names, so "MI" also finds Mississippi
  // while "TX" and "UK" find nothing.
  var REGION_NAMES = {
    __proto__: null, usa: 'United States', us: 'United States', uk: 'United Kingdom',
    al: 'Alabama', ak: 'Alaska', az: 'Arizona', ar: 'Arkansas', ca: 'California', co: 'Colorado', ct: 'Connecticut',
    de: 'Delaware', dc: 'District of Columbia', fl: 'Florida', ga: 'Georgia', hi: 'Hawaii', id: 'Idaho', il: 'Illinois',
    in: 'Indiana', ia: 'Iowa', ks: 'Kansas', ky: 'Kentucky', la: 'Louisiana', me: 'Maine', md: 'Maryland',
    ma: 'Massachusetts', mi: 'Michigan', mn: 'Minnesota', ms: 'Mississippi', mo: 'Missouri', mt: 'Montana',
    ne: 'Nebraska', nv: 'Nevada', nh: 'New Hampshire', nj: 'New Jersey', nm: 'New Mexico', ny: 'New York',
    nc: 'North Carolina', nd: 'North Dakota', oh: 'Ohio', ok: 'Oklahoma', or: 'Oregon', pa: 'Pennsylvania',
    ri: 'Rhode Island', sc: 'South Carolina', sd: 'South Dakota', tn: 'Tennessee', tx: 'Texas', ut: 'Utah',
    vt: 'Vermont', va: 'Virginia', wa: 'Washington', wv: 'West Virginia', wi: 'Wisconsin', wy: 'Wyoming'
  };

  var SEARCH_PARAMS = schema({
    keyword: { type: 'string', minLength: 1, description: 'Event, organizer, or topic to search for' },
    city: { type: 'string', description: 'City to filter events by' },
    start_date: { type: 'string', description: 'Earliest event date (YYYY-MM-DD)' },
    end_date: { type: 'string', description: 'Latest event date (YYYY-MM-DD)' }
  }, ['keyword']);

  var EVENT_PARAMS = schema({
    event_id: { type: 'string', minLength: 1, description: 'The event ID to fetch' }
  }, ['event_id']);

  var ORDERS_PARAMS = schema({
    status: { type: 'string', enum: ['upcoming', 'past', 'cancelled'], description: 'Filter orders by status' },
    limit: integerSchema('Maximum number of orders to return', 1, 50)
  }, []);

  var REGISTER_PARAMS = schema({
    event_id: { type: 'string', minLength: 1, description: 'The event to register for' },
    ticket_type_id: { type: 'string', minLength: 1, description: 'The ticket type to purchase' },
    quantity: integerSchema('Number of tickets to register', 1, INT_LIMIT)
  }, ['event_id', 'ticket_type_id', 'quantity']);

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
      reason: reason,
      fellBackToDom: true
    });
  }

  // The page functions run in the selected tab, so they cannot use anything declared outside them.
  async function readEventInPage(request) {
    var kit = FsbPageKit.open(request);
    var id = kit.args.event_id;
    var response = await kit.fetchJson('/api/v3/events/' + id + '/?expand=organizer,venue,ticket_classes',
      { headers: { 'X-Requested-With': 'XMLHttpRequest' } });
    // A removed event must not count as a retired route.
    if (response.status === 404 || response.status === 410) { return kit.failure('eventbrite-event-unavailable'); }
    if (!response.success) { return response; }
    var event = response.data;
    if (!kit.isObject(event) || event.id !== id) { return kit.failure('eventbrite-event-id-mismatch'); }
    if (!kit.isObject(event.name) || !event.name.text || !Array.isArray(event.ticket_classes)) {
      return kit.failure('eventbrite-event-shape-mismatch');
    }

    function amount(money) {
      return money ? Number(money.major_value) : null;
    }

    return { success: true, status: response.status, data: { event: {
      id: event.id,
      name: event.name.text,
      summary: event.summary,
      url: event.url,
      status: event.status,
      // Organizers can hide a date that is not settled yet.
      start: event.hide_start_date ? null : event.start,
      end: event.hide_end_date ? null : event.end,
      is_online: event.online_event,
      is_free: event.is_free,
      is_series: event.is_series,
      currency: event.currency,
      organizer: event.organizer && { id: event.organizer.id, name: event.organizer.name, url: event.organizer.url },
      venue: event.venue && { name: event.venue.name, address: event.venue.address.localized_address_display },
      ticket_types: event.ticket_classes.map(function (ticket) {
        return {
          id: ticket.id,
          name: ticket.name,
          description: ticket.description,
          price: amount(ticket.cost),
          fee: amount(ticket.fee),
          tax: amount(ticket.tax),
          is_free: ticket.free,
          is_donation: ticket.donation,
          status: ticket.on_sale_status
        };
      })
    } } };
  }

  // Sends the request of Eventbrite's own search page.
  async function searchEventsInPage(request) {
    var kit = FsbPageKit.open(request);
    var search = request.search;
    var token = kit.cookie('csrftoken');
    if (!token) { return kit.failure('eventbrite-csrf-token-missing'); }

    var place = null;
    if (request.city.length) {
      var found = await kit.fetchJson('/api/v3/destination/search/places/?q=' + encodeURIComponent(request.city.join(', ')),
        { headers: { 'X-Requested-With': 'XMLHttpRequest' } });
      if (!found.success) { return found; }
      if (!kit.isObject(found.data) || !Array.isArray(found.data.places)) { return kit.failure('eventbrite-places-shape-mismatch'); }
      // The first suggestion can be another city: "york" gives New York, and "Kansas City, Kansas" the one in Missouri.
      var wanted = request.city.map(function (part) { return part.toLowerCase(); });
      var named = found.data.places.filter(function (item) {
        var regions = item.subtitle.toLowerCase().split(', ');
        return item.name.toLowerCase() === wanted[0]
          && wanted.slice(1).every(function (region) { return regions.includes(region); });
      });
      place = named.find(function (item) { return item.place_type === 'locality'; }) || named[0];
      if (!place) {
        return kit.failure('eventbrite-city-not-found', undefined, { suggestions: found.data.places.map(placeName) });
      }
      search.places = [place.id];
    }

    var response = await kit.fetchJson('/api/v3/destination/search/', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'XMLHttpRequest', 'X-CSRFToken': token },
      body: JSON.stringify({
        browse_surface: 'search',
        event_search: search,
        'expand.destination_event': ['primary_venue', 'ticket_availability', 'primary_organizer']
      })
    });
    if (!response.success) { return response; }
    var used = kit.isObject(response.data) && response.data.event_search;
    var events = kit.isObject(response.data) && response.data.events;
    if (!kit.isObject(used) || !kit.isObject(events) || !Array.isArray(events.results) || !kit.isObject(events.pagination)
        || events.results.some(function (event) { return !event.id || !event.name; })) {
      return kit.failure('eventbrite-search-shape-mismatch');
    }
    // The answer repeats the search it ran.
    if (filters(used) !== filters(search)) { return kit.failure('eventbrite-search-changed'); }

    function placeName(item) {
      return item.name + ', ' + item.subtitle;
    }

    function filters(value) {
      var range = value.date_range || {};
      return JSON.stringify([value.q, value.places || [], range.from, range.to]);
    }

    function moment(date, time, timezone) {
      return { local: date + 'T' + time, timezone: timezone };
    }

    function amount(money) {
      return money ? Number(money.major_value) : null;
    }

    return { success: true, status: response.status, data: {
      events: events.results.map(function (event) {
        var organizer = event.primary_organizer;
        var venue = event.primary_venue;
        var tickets = event.ticket_availability;
        return {
          id: event.id,
          name: event.name,
          summary: event.summary,
          url: event.url,
          start: event.hide_start_date ? null : moment(event.start_date, event.start_time, event.timezone),
          end: event.hide_end_date ? null : moment(event.end_date, event.end_time, event.timezone),
          is_online: event.is_online_event,
          organizer: organizer && { id: organizer.id, name: organizer.name, url: organizer.url },
          // The answer has no venue field for an online event.
          venue: venue ? { name: venue.name, address: venue.address.localized_address_display } : null,
          tickets: tickets && {
            is_free: tickets.is_free,
            is_sold_out: tickets.is_sold_out,
            min_price: amount(tickets.minimum_ticket_price),
            max_price: amount(tickets.maximum_ticket_price),
            currency: tickets.minimum_ticket_price ? tickets.minimum_ticket_price.currency : null
          }
        };
      }),
      city: place && placeName(place),
      truncated: events.pagination.page_number < events.pagination.page_count
    } };
  }

  async function listOrdersInPage(request) {
    var kit = FsbPageKit.open(request);
    var status = kit.args.status;
    var limit = kit.args.limit || 50;
    var maxPages = 5;

    // Some pages name the account they were served to. Another tab can have changed the session since.
    var user = {};
    var script = kit.inlineScripts('window.__SERVER_DATA__ = ')[0];
    if (script) {
      var match = /window\.__SERVER_DATA__ = (\{.*\});?[ \t]*$/m.exec(script);
      var state = match && kit.parseJson(match[1]);
      if (!kit.isObject(state)) { return kit.failure('eventbrite-page-state-unreadable'); }
      user = state.user || {};
    }
    if (user.isAuthenticated === false) { return kit.failure('eventbrite-signed-out', 'RECIPE_LOGGED_OUT'); }
    if (user.isAuthenticated && !user.email) { return kit.failure('eventbrite-account-unknown'); }

    async function readMine(path) {
      var response = await kit.fetchJson('/api/v3/users/me/' + path,
        { headers: { 'X-Requested-With': 'XMLHttpRequest', 'X-CSRFToken': kit.cookie('csrftoken') } });
      // Without a session, Eventbrite answers 403 for the account's own data.
      if (response.status === 401 || response.status === 403) { return kit.failure('eventbrite-signed-out', 'RECIPE_LOGGED_OUT'); }
      if (response.success && !kit.isObject(response.data)) { return kit.failure('eventbrite-account-shape-mismatch'); }
      return response;
    }

    async function checkAccount() {
      if (!user.email) { return { success: true }; }
      var response = await readMine('');
      if (!response.success) { return response; }
      var same = Array.isArray(response.data.emails) && response.data.emails.some(function (entry) {
        return String(entry.email).toLowerCase() === user.email.toLowerCase();
      });
      return same ? response : kit.failure('eventbrite-account-mismatch');
    }

    var account = await checkAccount();
    if (!account.success) { return account; }

    // The API filters by time only. A cancelled order stays in the list with its attendees cancelled, and
    // Eventbrite calls an order without attendees inactive. A refund can be partial and leave the ticket valid.
    function isCancelled(order) {
      return order.event.status === 'canceled' || order.attendees.every(function (attendee) { return attendee.cancelled; });
    }

    var timeFilter = { upcoming: 'current_future', past: 'past' }[status] || 'all';
    var orders = [];
    var continuation = '';
    var response;
    for (var page = 0; page < maxPages && (page === 0 || continuation) && orders.length < limit; page++) {
      response = await readMine('orders/?time_filter=' + timeFilter + '&expand=event,attendees'
        + (continuation && '&continuation=' + encodeURIComponent(continuation)));
      if (!response.success) { return response; }
      var pagination = response.data.pagination;
      if (!kit.isObject(pagination) || typeof pagination.has_more_items !== 'boolean' || !Array.isArray(response.data.orders)
          || response.data.orders.some(function (order) {
            return !order.id || !kit.isObject(order.event) || !kit.isObject(order.event.name) || !Array.isArray(order.attendees);
          })) {
        return kit.failure('eventbrite-orders-shape-mismatch');
      }
      orders = orders.concat(response.data.orders.filter(function (order) {
        return !status || isCancelled(order) === (status === 'cancelled');
      }));
      continuation = pagination.has_more_items && pagination.continuation;
    }
    // The session can also change while the orders are read.
    account = await checkAccount();
    if (!account.success) { return account; }

    return { success: true, status: response.status, data: {
      orders: orders.slice(0, limit).map(function (order) {
        var event = order.event;
        var gross = order.costs && order.costs.gross;
        return {
          id: order.id,
          status: order.status,
          cancelled: isCancelled(order),
          created: order.created,
          event: {
            id: event.id,
            name: event.name.text,
            url: event.url,
            status: event.status,
            start: event.hide_start_date ? null : event.start,
            end: event.hide_end_date ? null : event.end,
            is_online: event.online_event
          },
          ticket_count: order.attendees.length,
          cancelled_ticket_count: order.attendees.filter(function (attendee) { return attendee.cancelled; }).length,
          total: gross ? Number(gross.major_value) : null,
          currency: gross ? gross.currency : null
        };
      }),
      truncated: pagination.has_more_items || orders.length > limit
    } };
  }

  function getEvent(args, ctx) {
    if (!/^\d{1,20}$/.test(args.event_id)) { return ctx.failure('eventbrite-invalid-event-id', 'RECIPE_SCHEMA_INVALID'); }
    return ctx.runInPage(readEventInPage, { args: args });
  }

  function isDate(value) {
    var time = /^\d{4}-\d{2}-\d{2}$/.test(value) ? Date.parse(value) : NaN;
    return !isNaN(time) && new Date(time).toISOString().slice(0, 10) === value;
  }

  function searchEvents(args, ctx) {
    var search = { q: args.keyword.trim(), dates: ['current_future'], page: 1, page_size: 20, dedup: true };
    // The API needs both ends of a range.
    var from = args.start_date || '1970-01-01';
    var to = args.end_date || '9999-12-31';
    if (!search.q || !isDate(from) || !isDate(to) || from > to) {
      return ctx.failure('eventbrite-invalid-search', 'RECIPE_SCHEMA_INVALID');
    }
    // The search leaves out finished events. A day ends last at UTC-12.
    if (to < new Date(Date.now() - 12 * 60 * 60 * 1000).toISOString().slice(0, 10)) {
      return ctx.failure('eventbrite-past-events-not-searchable', 'RECIPE_SCHEMA_INVALID');
    }
    var city = (args.city || '').split(',').map(function (part) { return part.trim(); }).filter(Boolean)
      .map(function (part, index) { return index && REGION_NAMES[part.toLowerCase()] || part; });
    if (args.start_date || args.end_date) { search.date_range = { from: from, to: to }; }
    return ctx.runInPage(searchEventsInPage, { search: search, city: city });
  }

  function listOrders(args, ctx) {
    return ctx.runInPage(listOrdersInPage, { args: args });
  }

  function pageRead(slug, params, requests, execute) {
    return {
      tier: 'T1a',
      origin: ORIGIN,
      sideEffectClass: 'read',
      params: params,
      boundRead: { requests: requests, execute: execute },
      handle: function (args, ctx) {
        return ctx.executeBoundPageRead({
          origin: ctx.origin, namespace: 'eventbrite', action: slug.slice('eventbrite.'.length), args: args || {}
        }, ctx.tabId);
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
    'eventbrite.search_events': pageRead('eventbrite.search_events', SEARCH_PARAMS, [
      { method: 'GET', origin: ORIGIN, path: '/api/v3/destination/search/places/' },
      { method: 'POST', origin: ORIGIN, path: '/api/v3/destination/search/', purpose: 'Runs the public event search of the Eventbrite search page' }
    ], searchEvents),
    'eventbrite.get_event': pageRead('eventbrite.get_event', EVENT_PARAMS, [
      { method: 'GET', origin: ORIGIN, path: '/api/v3/events/*/' }
    ], getEvent),
    'eventbrite.list_orders': pageRead('eventbrite.list_orders', ORDERS_PARAMS, [
      { method: 'GET', origin: ORIGIN, path: '/api/v3/users/me/' },
      { method: 'GET', origin: ORIGIN, path: '/api/v3/users/me/orders/' }
    ], listOrders),
    'eventbrite.register_for_event': guarded(
      'eventbrite.register_for_event',
      'write',
      REGISTER_PARAMS,
      'unverified-eventbrite-register-for-event-payment-mutation'
    )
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

  global.FsbHandlerEventbrite = handlers;

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = handlers;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this);
