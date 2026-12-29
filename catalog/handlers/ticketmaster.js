(function (global) {
  'use strict';

  /**
   * Ticketmaster same-origin T1 head.
   *
   * Public event reads use first-party Ticketmaster pages through executeBoundSpec.
   * The order list uses the JSON routes that the My Tickets page calls, inside the page.
   * Buying tickets remains guarded fail-closed until live mutation-body UAT records
   * the real purchase request shape and redaction proof.
   */

  var TICKETMASTER_ORIGIN = 'https://www.ticketmaster.com';
  var TICKETMASTER_SERVICE = 'www.ticketmaster.com';
  var DOCUMENT_ACCEPT = 'text/html,application/json';
  var INT_LIMIT = 9007199254740991;
  var FALLBACK_CODE = 'RECIPE_DOM_FALLBACK_PENDING';

  var SEARCH_PARAMS = schema({
    keyword: { type: 'string', minLength: 1, description: 'Artist, team, event, or venue to search for' },
    city: { type: 'string', description: 'City to filter events by' },
    start_date: { type: 'string', description: 'Earliest event date (YYYY-MM-DD)' },
    end_date: { type: 'string', description: 'Latest event date (YYYY-MM-DD)' }
  }, ['keyword']);

  var EVENT_PARAMS = schema({
    event_id: { type: 'string', minLength: 1, description: 'The event ID to fetch' }
  }, ['event_id']);

  var ORDERS_PARAMS = schema({
    status: {
      type: 'string',
      enum: ['upcoming', 'past', 'cancelled'],
      description: 'Filter orders by status'
    },
    limit: integerSchema('Maximum number of orders to return', 1, 50)
  }, []);

  var ORDERS_REQUESTS = [
    { method: 'GET', origin: 'https://identity.ticketmaster.com', path: '/json/signed-in', credentials: 'include', query: { hard: ['true'] } },
    { method: 'GET', origin: 'https://identity.ticketmaster.com', path: '/json/user', credentials: 'include', query: { hard: ['false'] } },
    { method: 'GET', origin: TICKETMASTER_ORIGIN, path: '/api/user/orders', query: { archive: ['false', 'true'] } }
  ];

  var BUY_PARAMS = schema({
    event_id: { type: 'string', minLength: 1, description: 'The event to buy tickets for' },
    quantity: integerSchema('Number of tickets to buy', 1, INT_LIMIT),
    price_level: { type: 'string', description: 'Seating section or price level' }
  }, ['event_id', 'quantity']);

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
      reason: reason || 'ticketmaster-response-shape-mismatch',
      fellBackToDom: true
    });
  }

  function appendQuery(parts, key, value) {
    if (value === undefined || value === null || value === '') { return; }
    parts.push(encodeURIComponent(key) + '=' + encodeURIComponent(String(value)));
  }

  function buildQuery(pairs) {
    var parts = [];
    for (var i = 0; i < (pairs || []).length; i++) {
      appendQuery(parts, pairs[i][0], pairs[i][1]);
    }
    return parts.length ? '?' + parts.join('&') : '';
  }

  function encPath(value) {
    return encodeURIComponent(String(value === undefined || value === null ? '' : value));
  }

  function htmlSpec(path) {
    return {
      url: TICKETMASTER_ORIGIN + path,
      method: 'GET',
      headers: { 'Accept': DOCUMENT_ACCEPT },
      body: null,
      query: {},
      authStrategy: 'same-origin-cookie',
      origin: TICKETMASTER_ORIGIN,
      extract: '@'
    };
  }

  function resultText(result) {
    if (!result) { return ''; }
    if (typeof result.text === 'string') { return result.text; }
    if (typeof result.body === 'string') { return result.body; }
    if (typeof result.data === 'string') { return result.data; }
    if (result.data && typeof result.data === 'object') {
      try { return JSON.stringify(result.data); } catch (e) { return ''; }
    }
    return '';
  }

  function looksLikeTicketmaster(text) {
    var t = String(text || '').toLowerCase();
    return t.indexOf('ticketmaster') !== -1 ||
      t.indexOf('tm_event') !== -1 ||
      t.indexOf('__next_data__') !== -1 ||
      t.indexOf('eventid') !== -1;
  }

  function stripHtml(value) {
    return String(value || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
  }

  function decodeEntities(value) {
    return String(value || '')
      .replace(/&quot;/g, '"')
      .replace(/&#34;/g, '"')
      .replace(/&#x27;/g, "'")
      .replace(/&#39;/g, "'")
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&amp;/g, '&');
  }

  function titleFromHtml(text) {
    var m = String(text || '').match(/<title[^>]*>([\s\S]*?)<\/title>/i);
    return m && m[1] ? stripHtml(decodeEntities(m[1])) : '';
  }

  function cleanTicketmasterTitle(title) {
    var t = String(title || '').replace(/\s*\|\s*Ticketmaster.*$/i, '').trim();
    return t.replace(/\s*Tickets\s*$/i, '').trim();
  }

  function parseJsonScript(text, id) {
    var re = new RegExp("<script[^>]+id=[\"']" + id + "[\"'][^>]*>([\\s\\S]*?)<\\/script>", 'i');
    var m = String(text || '').match(re);
    if (!m || !m[1]) { return null; }
    try { return JSON.parse(decodeEntities(m[1]).trim()); } catch (e) { return null; }
  }

  function nested(obj, path) {
    var cur = obj;
    for (var i = 0; i < path.length; i++) {
      if (!cur || typeof cur !== 'object') { return undefined; }
      cur = cur[path[i]];
    }
    return cur;
  }

  function firstString(values) {
    for (var i = 0; i < values.length; i++) {
      var v = values[i];
      if (v !== undefined && v !== null && String(v) !== '') { return String(v); }
    }
    return '';
  }

  // Returns null when the page has no event list that can be read. An empty list means no events.
  function extractEventHints(text, limit) {
    var max = Math.max(1, Math.min(Number(limit) || 10, 25));
    var out = [];
    var seen = {};
    var next = parseJsonScript(text, '__NEXT_DATA__');
    var candidates = [];
    if (next) {
      candidates.push(nested(next, ['props', 'pageProps', 'events']));
      candidates.push(nested(next, ['props', 'pageProps', 'initialState', 'events']));
      candidates.push(nested(next, ['props', 'pageProps', 'data', 'events']));
    }
    var lists = candidates.filter(Array.isArray);
    for (var c = 0; c < lists.length; c++) {
      var list = lists[c];
      for (var i = 0; i < list.length && out.length < max; i++) {
        var item = list[i] || {};
        var id = firstString([item.id, item.eventId, item.event_id]);
        var name = firstString([item.name, item.title]);
        if (!id && !name) { continue; }
        var key = id || name;
        if (seen[key]) { continue; }
        seen[key] = true;
        out.push({ id: id, name: name });
      }
    }
    var empty = lists.length > 0 && lists.every(function (list) { return list.length === 0; });
    return out.length || empty ? out : null;
  }

  async function readTicketmaster(slug, path, ctx, args, decode) {
    if (!ctx || typeof ctx.executeBoundSpec !== 'function') {
      return fallback(slug, 'ticketmaster-execute-bound-spec-unavailable');
    }
    var spec = htmlSpec(path);
    return decode(await ctx.executeBoundSpec(spec, ctx.tabId), args, spec.url);
  }

  function searchPath(args) {
    return '/search' + buildQuery([
      ['q', args.keyword],
      ['city', args.city],
      ['startDateTime', args.start_date],
      ['endDateTime', args.end_date]
    ]);
  }

  function eventPath(args) {
    return '/event/' + encPath(args.event_id);
  }

  function readHandler(slug, params, endpoint, buildPath, project) {
    function decode(result, args, url) {
      if (!result || result.success !== true) {
        return fallback(slug, 'ticketmaster-request-failed');
      }
      if (result.redirected || (typeof result.status === 'number' && result.status >= 400)) {
        return fallback(slug, 'ticketmaster-http-error');
      }
      var text = resultText(result);
      if (!text || !looksLikeTicketmaster(text)) {
        return fallback(slug, 'ticketmaster-response-shape-mismatch');
      }
      return project({ result: result, text: text, url: url }, args);
    }

    return {
      tier: 'T1a',
      origin: TICKETMASTER_ORIGIN,
      sideEffectClass: 'read',
      params: params,
      htmlContract: Object.freeze({ endpoint: endpoint, accept: DOCUMENT_ACCEPT, buildPath: buildPath, decode: decode }),
      handle: function(args, ctx) {
        args = args || {};
        return readTicketmaster(slug, buildPath(args), ctx, args, decode);
      }
    };
  }

  // Runs in the page. Sends what My Tickets sends, with the same client headers, and returns one row
  // per event of an order, as that page shows them.
  async function readOrdersInPage(request) {
    var kit = globalThis.FsbPageKit.open(request);
    var args = kit.args;
    var identity = 'https://identity.ticketmaster.com/json/';
    var client = { headers: { 'tm-integrator-id': 'prd1741.iccp', 'tm-placement-id': 'mytmlogin' } };

    var session = await kit.fetchJson(identity + 'signed-in?hard=true', client);
    if (!session.success) { return session; }
    if (!kit.isObject(session.data) || session.data.signedIn !== true) {
      return kit.failure('ticketmaster-signed-out', 'RECIPE_LOGGED_OUT');
    }
    // An error arrives here as a 200 with an error object, so the address decides.
    async function readUser() {
      var answer = await kit.fetchJson(identity + 'user?hard=false', client);
      if (!answer.success) { return answer; }
      var email = kit.isObject(answer.data) && answer.data.emailAddress;
      return typeof email === 'string' && email ? { success: true, email: email } : kit.failure('ticketmaster-user-unavailable');
    }
    var user = await readUser();
    if (!user.success) { return user; }

    function byId(items) { return new Map(items.map(function (item) { return [String(item.id), item]; })); }

    function project(card, archive) {
      var order = card.order;
      var event = card.event;
      var venue = card.venue;
      var change = card.link.eventChangeStatus;
      // A date that the tab hides can be a placeholder. Past Events ignores dateStatus and shows a date by default.
      // Upcoming Events follows dateStatus, has no default, and needs a venue time zone and, for a range, an end.
      var display = ['tba', 'multiDate', 'rangeDate'].includes(event.dateStatus) ? event.dateStatus : event.dateDisplay;
      var dated = archive ? ['showDate', 'showDateTime'].includes(event.dateDisplay || 'showDateTime')
        : venue.timezone && (['showDate', 'showDateTime'].includes(display) || display === 'rangeDate' && event.endDateTime);
      var start = dated && event.startDateTime || null;
      // My Tickets shows a 17-digit order number in groups of four, without the cop-order- prefix.
      var digits = /^(?:cop-order-)?(\d{17})$/.exec(order.reference);
      return {
        id: String(order.id),
        reference: digits ? digits[1].match(/.{1,4}/g).join('-') : order.reference || null,
        status: change === 'eventCancelled' ? 'cancelled' : archive ? 'past' : 'upcoming',
        created_at: order.createdDateTime || null,
        event_id: card.link.id ? String(card.link.id) : null,
        event_name: event.title || null,
        start_date_time: start,
        start_time_known: !!start && display === 'showDateTime',
        end_date_time: start && event.endDateTime || null,
        timezone: venue.timezone || null,
        postponed: change === 'eventPostponed',
        rescheduled: change === 'eventRescheduled',
        venue: { name: venue.name || null, city: venue.city || null, state: venue.state || null, country: venue.country || null }
      };
    }

    // archive=false is the Upcoming Events tab and archive=true the Past Events tab. Either can hold a cancelled event.
    var tabs = args.status === 'upcoming' ? [false] : args.status === 'past' ? [true] : [false, true];
    var rows = [];
    for (var archive of tabs) {
      var list = await kit.fetchJson('/api/user/orders?archive=' + archive, { headers: {
        'x-tmlangcode': 'en-us', 'x-tmregion': '200', 'X-TMPlatform': 'global', 'X-TMClient-App': 'marketplace_fe', 'X-Username': user.email
      } });
      if (!list.success) { return list; }
      var body = list.data;
      if (!kit.isObject(body) || ![body.orders, body.events, body.venues].every(Array.isArray)
          || !body.orders.every(function (order) { return kit.isObject(order) && order.id && Array.isArray(order.events); })) {
        return kit.failure('ticketmaster-orders-response-mismatch');
      }
      var events = byId(body.events);
      var venues = byId(body.venues);
      var cards = body.orders.flatMap(function (order) {
        return order.events.map(function (link) {
          var event = link.id ? events.get(String(link.id)) : {};
          return { order: order, link: link, event: event, venue: event && venues.get(String(event.venueId)) || {} };
        });
      });
      // My Tickets lists a link without an event ID, but it cannot show an ID that the answer does not describe.
      if (!cards.every(function (card) { return card.event; })) { return kit.failure('ticketmaster-orders-response-mismatch'); }
      var direction = archive ? -1 : 1;
      cards.sort(function (a, b) {
        var first = a.event.startDateTime;
        var second = b.event.startDateTime;
        if (!first || !second) { return (first ? 0 : 1) - (second ? 0 : 1); }
        return direction * (Date.parse(first) - Date.parse(second));
      });
      cards.forEach(function (card) { rows.push(project(card, archive)); });
    }
    // Another tab can change the session between the two lists.
    if (tabs.length > 1) {
      var after = await readUser();
      if (!after.success) { return after; }
      if (after.email !== user.email) { return kit.failure('ticketmaster-account-changed'); }
    }
    if (args.status) { rows = rows.filter(function (row) { return row.status === args.status; }); }
    return { success: true, status: 200, data: { orders: rows.slice(0, args.limit), total: rows.length } };
  }

  function guardedWrite(slug, params, reason) {
    return {
      tier: 'T1a',
      origin: TICKETMASTER_ORIGIN,
      sideEffectClass: 'write',
      params: params,
      async handle() {
        return fallback(slug, reason || 'unverified-ticketmaster-mutation');
      }
    };
  }

  var handlers = {
    'ticketmaster.search_events': readHandler('ticketmaster.search_events', SEARCH_PARAMS, '/search', searchPath, function(read) {
      var events = extractEventHints(read.text);
      if (!events) {
        return fallback('ticketmaster.search_events', 'ticketmaster-events-not-available-in-response');
      }
      return {
        success: true,
        status: read.result.status,
        data: {
          search_url: read.url,
          events: events,
          navigated: false
        }
      };
    }),
    'ticketmaster.get_event': readHandler('ticketmaster.get_event', EVENT_PARAMS, '/event/{{event_id}}', eventPath, function(read, args) {
      var title = cleanTicketmasterTitle(titleFromHtml(read.text));
      return {
        success: true,
        status: read.result.status,
        data: {
          event: {
            id: String(args.event_id || ''),
            name: title || String(args.event_id || ''),
            event_url: read.url
          }
        }
      };
    }),
    'ticketmaster.list_orders': {
      tier: 'T1a',
      origin: TICKETMASTER_ORIGIN,
      sideEffectClass: 'read',
      params: ORDERS_PARAMS,
      boundRead: {
        requests: ORDERS_REQUESTS,
        execute: function(args, ctx) { return ctx.runInPage(readOrdersInPage, { args: args }); }
      },
      handle: function(args, ctx) {
        return ctx.executeBoundPageRead({
          origin: ctx.origin, namespace: 'ticketmaster', action: 'list_orders', args: args || {}
        }, ctx.tabId);
      }
    },
    'ticketmaster.buy_tickets': guardedWrite(
      'ticketmaster.buy_tickets',
      BUY_PARAMS,
      'unverified-ticketmaster-buy-tickets-mutation'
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
            service: TICKETMASTER_SERVICE,
            sideEffectClass: handlers[slug].sideEffectClass,
            params: handlers[slug].params
          }
        });
      }
    }
  }

  global.FsbHandlerTicketmaster = handlers;
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = handlers;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this);
