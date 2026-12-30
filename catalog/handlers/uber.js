(function (global) {
  'use strict';

  /**
   * Uber rider reads.
   *
   * The selected www.uber.com page runs the lookups that Uber's own pages run. Uber Eats
   * and every ride or payment change are left out.
   */

  var UBER_ORIGIN = 'https://www.uber.com';
  var UBER_SERVICE = 'uber.com';

  var EMPTY_PARAMS = schema({});
  var SEARCH_LOCATIONS_PARAMS = schema({
    query: { type: 'string', pattern: '\\S', description: 'Search text such as an airport, landmark, or address' },
    latitude: latitude('Latitude for the search center'),
    longitude: longitude('Longitude for the search center'),
    type: {
      description: 'Search type. Defaults to PICKUP.',
      type: 'string',
      enum: ['PICKUP', 'DROPOFF']
    }
  }, ['query', 'latitude', 'longitude']);
  // Uber's page never asks without a position, because the answer depends on it.
  var TRAVEL_STATUS_PARAMS = schema({
    latitude: latitude('Current latitude'),
    longitude: longitude('Current longitude')
  }, ['latitude', 'longitude']);
  var PAST_ACTIVITIES_PARAMS = schema({
    show_only_trip: {
      description: 'Only show trips (exclude Uber Eats, etc.). Default false.',
      type: 'boolean'
    }
  });
  var PRODUCT_SUGGESTIONS_PARAMS = schema({
    type: {
      description: 'Suggestion type. Defaults to DEFAULT.',
      type: 'string',
      enum: ['DEFAULT', 'CUSTOM']
    }
  });

  function latitude(description) {
    return { type: 'number', minimum: -90, maximum: 90, description: description };
  }

  function longitude(description) {
    return { type: 'number', minimum: -180, maximum: 180, description: description };
  }

  function schema(properties, required) {
    var out = {
      type: 'object',
      properties: properties || {},
      additionalProperties: false
    };
    if (required && required.length) { out.required = required; }
    return out;
  }

  function fallback(slug, reason) {
    var code = 'RECIPE_DOM_FALLBACK_PENDING';
    return { success: false, code: code, errorCode: code, error: code, slug: slug, reason: reason, fellBackToDom: true };
  }

  function isObject(value) {
    return !!value && typeof value === 'object' && !Array.isArray(value);
  }

  function str(value) {
    return value === undefined || value === null ? '' : String(value);
  }

  // Uber gives amounts in units of 1/100000. An absent amount is empty, an unreadable one is null.
  function moneyFromAmountE5(raw) {
    if (raw === undefined || raw === null) { return ''; }
    if (!/^-?\d+$/.test(str(raw.amountE5))) { return null; }
    var amount = (Number(raw.amountE5) / 100000).toFixed(2);
    var currency = str(raw.currencyCode);
    return currency === 'USD' ? '$' + amount + ' USD' : (amount + ' ' + currency).trim();
  }

  // Uber keeps the answers that it draws the page from in this page global, for 24 hours. A new page may still wait for them.
  async function shownUserInPage() {
    const entries = function () {
      return Object.entries(globalThis.__preload_cache__ || {})
        .filter(function (entry) { return entry[0].startsWith('["getCurrentUser",'); }).map(function (entry) { return entry[1]; });
    };
    await Promise.allSettled(entries().map(function (entry) { return entry?.promise; }));
    const shown = entries().map(function (entry) { return entry?.data?.data?.user; }).find(function (user) { return user?.firstName; });
    return { success: true, user: shown ? { firstName: shown.firstName, lastName: shown.lastName, pictureName: shown.pictureName } : null };
  }

  async function lookupInPage(request) {
    const kit = globalThis.FsbPageKit.open(request);

    // Uber's client sends every call as a POST with this constant header.
    async function send(name, body) {
      const response = await kit.fetchJson('/api/' + name + '?localeCode=en', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-csrf-token': 'x' },
        body: JSON.stringify(body)
      });
      if (!response.success) { return response; }
      return response.data?.status === 'success' ? { success: true, status: response.status, data: response.data.data }
        : kit.failure('uber-api-error-envelope');
    }

    if (request.ofAccount) {
      const current = await send('getCurrentUser', {});
      if (!current.success) { return current; }
      const user = current.data?.user;
      const shown = request.shownUser;
      // Uber's own pages take a visitor without a first name as signed out.
      if (!user?.firstName) {
        if (!request.signedOutToo) { return kit.failure('uber-signed-out', 'RECIPE_LOGGED_OUT'); }
      } else if (!shown) {
        return kit.failure('uber-account-unknown');
      } else if (['firstName', 'lastName', 'pictureName'].some(function (key) {
        // Chrome leaves null properties out of the arguments of a page function.
        return (shown[key] ?? null) !== (user[key] ?? null);
      })) {
        // The browser holds one Uber session. A tab from before an account change still shows the other account.
        // No account ID is known in this answer, and nothing shows that pictureUrl stays the same between two answers.
        return kit.failure('uber-account-changed');
      }
      if (request.lookup === 'getCurrentUser') { return current; }
    }
    return send(request.lookup, request.body);
  }

  function lookupRule(lookup, purpose) {
    return { method: 'POST', origin: UBER_ORIGIN, path: '/api/' + lookup, query: { localeCode: ['en'] }, purpose: purpose };
  }

  var ACCOUNT_RULE = lookupRule('getCurrentUser', 'Returns the name and picture of the signed-in user.');

  // read: { params, lookup, purpose, ofAccount, signedOutToo, body(args), parse(data) }
  function uberRead(action, read) {
    var slug = 'uber.' + action;
    return {
      tier: 'T1a',
      origin: UBER_ORIGIN,
      sideEffectClass: 'read',
      params: read.params,
      boundRead: {
        requests: read.lookup === 'getCurrentUser' ? [ACCOUNT_RULE]
          : (read.ofAccount ? [ACCOUNT_RULE] : []).concat(lookupRule(read.lookup, read.purpose)),
        async execute(args, ctx) {
          var shown = read.ofAccount ? await ctx.runInPage(shownUserInPage, {}, { world: 'MAIN' }) : null;
          if (shown && !shown.success) { return shown; }
          var response = await ctx.runInPage(lookupInPage, {
            lookup: read.lookup, body: read.body ? read.body(args) : {}, ofAccount: read.ofAccount === true,
            signedOutToo: read.signedOutToo === true, shownUser: shown && shown.user
          });
          if (!response.success) { return response; }
          var data = read.parse(response.data);
          return data ? { success: true, status: response.status, data: data } : fallback(slug, 'uber-api-shape-mismatch');
        }
      },
      async handle(args, ctx) {
        if (typeof ctx?.executeBoundPageRead !== 'function') { return fallback(slug, 'uber-page-read-primitive-unavailable'); }
        return ctx.executeBoundPageRead({ origin: ctx.origin, namespace: 'uber', action: action, args: args || {} }, ctx.tabId);
      }
    };
  }

  // One malformed row makes the whole answer unreadable.
  function mapRows(rows, isRow, map) {
    return Array.isArray(rows) && rows.every(function (row) { return isObject(row) && isRow(row); }) ? rows.map(map) : null;
  }

  function mapCurrentUser(data) {
    return { user: {
      first_name: str(data.user.firstName),
      last_name: str(data.user.lastName),
      picture_url: str(data.user.pictureUrl)
    } };
  }

  // Uber's page never shows the row with this ID.
  var HIDDEN_LOCATION_ID = 'fd796b38-76c7-4ecc-bb27-f20128c696b7';

  function mapLocations(data) {
    var locations = mapRows(data, function (raw) { return !!str(raw.id); }, function (raw) {
      return {
        id: str(raw.id),
        address_line1: str(raw.addressLine1),
        address_line2: str(raw.addressLine2),
        provider: str(raw.provider),
        type: str(raw.type),
        tag: str(raw.tag),
        categories: Array.isArray(raw.categories) ? raw.categories.map(str) : []
      };
    });
    return locations && { locations: locations.filter(function (place) { return place.id !== HIDDEN_LOCATION_ID; }) };
  }

  function mapTravelStatus(data) {
    return typeof data?.isUserTraveling === 'boolean' ? { is_traveling: data.isUserTraveling } : null;
  }

  function mapPastActivities(data) {
    var activities = mapRows(data?.pastActivities, function (raw) { return !!str(raw.title); }, function (raw) {
      return {
        title: str(raw.title),
        subtitle: str(raw.subTitle),
        amount: str(raw.tertiaryTitle),
        order_type: str(raw.orderType),
        details_url: str(raw.detailsUrl),
        rebook_url: str(raw.ctaUrl),
        thumbnail_url: str(raw.thumbnailImageUrl),
        map_url: str(raw.cardImageUrl)
      };
    });
    return activities && { activities: activities };
  }

  // These are the fields that Uber's page shows for the trip.
  function mapUpcoming(data) {
    var trip = data?.upcomingTrip;
    if (!isObject(data) || (trip && !str(trip.title))) { return null; }
    return {
      has_upcoming_trip: !!trip,
      upcoming_trip: trip ? {
        title: str(trip.title),
        subtitle: str(trip.subTitle),
        detail: str(trip.tertiaryTitle),
        details_url: str(trip.ctaUrl),
        image_url: str(trip.imageUrl)
      } : null
    };
  }

  function mapProductSuggestions(data) {
    var suggestions = mapRows(data?.suggestions, function (raw) { return !!str(raw.primaryText); }, function (raw) {
      return {
        name: str(raw.primaryText),
        description: str(raw.secondaryText),
        type: str(raw.type),
        url: str(raw.url),
        image_url: str(raw.imageUrl)
      };
    });
    return suggestions && { suggestions: suggestions };
  }

  var MEMBERSHIP_ATTRIBUTES = [
    'membership_member_state',
    'savings_member_cycle_savings',
    'offering_member_billing_type',
    'membership_member_acquisition_price',
    'membership_member_start_date',
    'savings_average_monthly_savings',
    'offering_monthly_offering_price',
    'savings_nonmember_potential_savings',
    'membership_member_cycle_start_date',
    'membership_member_signup_country_iso2'
  ];

  // Uber leaves out what does not apply, such as the savings of a rider without Uber One.
  function mapMembership(data) {
    var response = data?.response;
    if (!isObject(response) || !MEMBERSHIP_ATTRIBUTES.some(function (name) { return Object.hasOwn(response, name); })) { return null; }
    var membership = {
      average_monthly_savings: moneyFromAmountE5(response.savings_average_monthly_savings),
      monthly_price: moneyFromAmountE5(response.offering_monthly_offering_price),
      potential_savings: moneyFromAmountE5(response.savings_nonmember_potential_savings)
    };
    return Object.values(membership).includes(null) ? null : { membership: membership };
  }

  // Uber's page ignores the products unless the answer carries its own success status.
  function mapEnabledProducts(data) {
    if (data?.status !== 'success' || !isObject(data.enabledProducts)) { return null; }
    return { products: Object.entries(data.enabledProducts).map(function (entry) {
      return { product_key: entry[0], title: str(entry[1]?.defaultTitle) || entry[0] };
    }) };
  }

  var handlers = {
    'uber.get_current_user': uberRead('get_current_user', {
      params: EMPTY_PARAMS, lookup: 'getCurrentUser', ofAccount: true, parse: mapCurrentUser
    }),
    'uber.search_locations': uberRead('search_locations', {
      // The answer to a signed-in rider can hold their saved places.
      params: SEARCH_LOCATIONS_PARAMS, lookup: 'pudoLocationSearch', ofAccount: true, signedOutToo: true,
      purpose: 'Searches places near a point. Uber runs it as a cached query while the user types.',
      body: function (args) {
        return { latitude: args.latitude, longitude: args.longitude, query: args.query.trim(), type: args.type || 'PICKUP' };
      },
      parse: mapLocations
    }),
    'uber.get_travel_status': uberRead('get_travel_status', {
      params: TRAVEL_STATUS_PARAMS, lookup: 'getUserTravelStatus', ofAccount: true,
      purpose: 'Tells whether the signed-in user is traveling at the given position.',
      body: function (args) { return { location: { latitude: args.latitude, longitude: args.longitude } }; },
      parse: mapTravelStatus
    }),
    'uber.get_membership': uberRead('get_membership', {
      params: EMPTY_PARAMS, lookup: 'getMembershipAttributes', ofAccount: true,
      purpose: 'Returns the named Uber One attributes of the signed-in user.',
      body: function () { return { responseAttributes: MEMBERSHIP_ATTRIBUTES }; },
      parse: mapMembership
    }),
    'uber.get_past_activities': uberRead('get_past_activities', {
      params: PAST_ACTIVITIES_PARAMS, lookup: 'getPastActivities', ofAccount: true,
      purpose: 'Lists the recent trips and orders of the signed-in user.',
      body: function (args) { return { cityId: 1, localeCode: 'en', showOnlyTrip: args.show_only_trip === true }; },
      parse: mapPastActivities
    }),
    'uber.get_enabled_products': uberRead('get_enabled_products', {
      params: EMPTY_PARAMS, lookup: 'getMapHeroEnabledProducts',
      purpose: 'Lists the products that Uber offers in the region of the visitor.',
      parse: mapEnabledProducts
    }),
    'uber.get_upcoming_activities': uberRead('get_upcoming_activities', {
      params: EMPTY_PARAMS, lookup: 'getUpcomingActivities', ofAccount: true,
      purpose: 'Returns the next trip of the signed-in user.',
      body: function () { return { cityId: 1, localeCode: 'en' }; },
      parse: mapUpcoming
    }),
    'uber.get_product_suggestions': uberRead('get_product_suggestions', {
      params: PRODUCT_SUGGESTIONS_PARAMS, lookup: 'getProductSuggestions',
      purpose: 'Lists the Uber products that the site suggests to the visitor.',
      body: function (args) { return { type: args.type || 'DEFAULT' }; },
      parse: mapProductSuggestions
    })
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
            service: UBER_SERVICE,
            sideEffectClass: handlers[slug].sideEffectClass,
            params: handlers[slug].params
          }
        });
      }
    }
  }

  global.FsbHandlerUber = handlers;
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = handlers;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this);
