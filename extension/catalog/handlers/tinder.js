(function (global) {
  'use strict';

  /**
   * Tinder reads.
   *
   * The web app at tinder.com keeps its API token and a device ID in page storage and
   * sends both to api.gotinder.com. Each read runs in the selected page, so neither
   * value reaches the extension worker. Swipe, message, profile and location changes
   * stay guarded until a live check records their request bodies.
   */

  var ORIGIN = 'https://www.tinder.com';
  // www.tinder.com only redirects here, so no signed-in page has the www origin.
  var APP_ORIGIN = 'https://tinder.com';
  var API_ORIGIN = 'https://api.gotinder.com';
  var SERVICE = 'tinder.com';
  var INT_LIMIT = 9007199254740991;

  var STRING = { type: 'string', minLength: 1 };
  var EMPTY_PARAMS = schema({}, []);
  var USER_ID_PARAMS = schema({
    user_id: { type: 'string', minLength: 1, description: 'Tinder user ID' }
  }, ['user_id']);
  var USER_ID_SWIPE_PARAMS = schema({
    user_id: { type: 'string', minLength: 1, description: 'Tinder user ID' },
    content_hash: { type: 'string', description: 'Recommendation content hash' },
    s_number: numberSchema('Swipe sequence number')
  }, ['user_id']);
  var LIST_MATCHES_PARAMS = schema({
    count: integerSchema('Results per page', 1, 100),
    page_token: { type: 'string', description: 'Pagination token' }
  }, []);
  var UPDATES_PARAMS = schema({
    last_activity_date: { type: 'string', description: 'ISO timestamp cursor' }
  }, []);
  var MESSAGE_ID_PARAMS = schema({
    message_id: STRING
  }, ['message_id']);
  var MATCH_ID_PARAMS = schema({
    match_id: STRING
  }, ['match_id']);
  var MATCH_MESSAGE_PARAMS = schema({
    match_id: STRING,
    message: { type: 'string', minLength: 1 }
  }, ['match_id', 'message']);
  var LOCATION_PARAMS = schema({
    lat: numberSchema('Latitude'),
    lon: numberSchema('Longitude')
  }, ['lat', 'lon']);
  var UPDATE_PROFILE_PARAMS = schema({
    bio: { type: 'string' },
    age_filter_min: integerSchema('Minimum age filter', 18, 100),
    age_filter_max: integerSchema('Maximum age filter', 18, 100),
    distance_filter: integerSchema('Distance filter in miles', 1, 500),
    gender_filter: integerSchema('Gender filter'),
    discoverable: { type: 'boolean' }
  }, []);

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

  function numberSchema(description) {
    return {
      type: 'number',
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

  // Runs in the selected page, which keeps the token and the device ID.
  async function readTinderInPage(request) {
    var kit = globalThis.FsbPageKit.open(request);
    var isObject = kit.isObject;
    // A browser profile has one Tinder session. Signing out empties this value.
    var token = kit.storage('localStorage', 'TinderWeb/APIToken');
    if (!token) { return kit.failure('tinder-signed-out', 'RECIPE_LOGGED_OUT'); }

    // With one of these settings on, Tinder's page adds an automation check or a client
    // fingerprint to every request. A read has neither, so it stops instead of leaving them out.
    var stored = kit.parseJson(kit.storage('localStorage', 'TinderWeb/ConfigService'));
    var settings = isObject(stored) && isObject(stored.levers) ? stored.levers : {};
    if (isOn('integrity.agent_signals_enabled') || isOn('integrity.csh_v1_enabled')) {
      return kit.failure('tinder-page-check-required');
    }

    function isOn(name) { return Array.isArray(settings[name]) && settings[name][0] === true; }

    function text(value) { return value === undefined || value === null ? '' : String(value); }

    // Zero is a real gender code and a real distance, so a missing number stays null.
    function number(value) { return typeof value === 'number' ? value : null; }

    function flag(value) { return typeof value === 'boolean' ? value : null; }

    function list(value) { return Array.isArray(value) ? value.filter(isObject) : []; }

    function names(value) { return list(value).map(function (item) { return text(item.name); }); }

    // Tinder's page takes the ID of a profile from either field.
    function userId(user) {
      var id = isObject(user) ? user._id || user.id : '';
      return typeof id === 'string' ? id : '';
    }

    function mapPhoto(photo) {
      return {
        id: text(photo.id),
        url: text(photo.url),
        processedFiles: list(photo.processedFiles).map(function (file) {
          return { url: text(file.url), height: number(file.height), width: number(file.width) };
        })
      };
    }

    function mapProfile(user) {
      return {
        id: userId(user),
        name: text(user.name),
        bio: text(user.bio),
        birth_date: text(user.birth_date),
        gender: number(user.gender),
        jobs: list(user.jobs).map(function (job) {
          return { company: text(job.company && job.company.name), title: text(job.title && job.title.name) };
        }),
        schools: names(user.schools).map(function (name) { return { name: name }; }),
        photos: list(user.photos).map(mapPhoto),
        verified: list(user.badges).some(function (badge) { return badge.type === 'selfie_verified'; }),
        distance_mi: number(user.distance_mi)
      };
    }

    function mapMatch(match) {
      return {
        id: match._id,
        // A group match has no single person.
        person: userId(match.person) ? mapProfile(match.person) : null,
        created_date: text(match.created_date),
        last_activity_date: text(match.last_activity_date),
        // With this setting on, the page takes a match out of its lists from this time on.
        archived: isOn('postmatch.match_expiration_enabled') && !!match.archive_at && match.archive_at <= Date.now(),
        message_count: number(match.message_count),
        // The page takes these messages for the latest ones and loads older ones from another route.
        may_have_older_messages: true,
        messages: list(match.messages).map(function (message) {
          return {
            id: text(message._id),
            match_id: text(message.match_id),
            from: text(message.from),
            to: text(message.to),
            message: text(message.message),
            sent_date: text(message.sent_date)
          };
        })
      };
    }

    // Each returns null when the reply does not have the expected shape.
    var project = {
      get_current_user: function (data) {
        var user = data.user;
        return userId(user) ? { profile: Object.assign(mapProfile(user), {
          custom_gender: text(user.custom_gender),
          age_filter_min: number(user.age_filter_min),
          age_filter_max: number(user.age_filter_max),
          distance_filter: number(user.distance_filter),
          gender_filter: number(user.gender_filter),
          discoverable: flag(user.discoverable),
          create_date: text(user.create_date),
          interests: names(user.user_interests && user.user_interests.selected_interests)
        }) } : null;
      },
      get_user: function (data) {
        return userId(data.results) === request.args.user_id
          ? { profile: mapProfile(data.results) } : null;
      },
      get_fast_match_count: function (data) {
        // For a range, the page shows the count with a plus sign: it is the lower bound.
        return typeof data.count === 'number' ? { count: data.count, is_range: flag(data.is_range) } : null;
      },
      get_fast_match_preview: function (data) {
        if (!Array.isArray(data.results) || !data.results.every(function (item) { return isObject(item) && isObject(item.user); })) {
          return null;
        }
        // The page reads no cursor and no total here, so a cut list cannot be told from a complete one.
        return { preview: data.results.map(function (item) {
          var photo = list(item.user.photos)[0];
          return { user_id: userId(item.user), teaser: text(item.teaser && item.teaser.string), photo: photo ? mapPhoto(photo) : null };
        }), count: data.results.length, may_have_more: true };
      },
      get_recommendations: function (data) {
        // With no profile to show, Tinder sends the delay before the next try and no list.
        var results = data.results === undefined && typeof data.timeout === 'number' ? [] : data.results;
        if (!Array.isArray(results) || !results.every(isObject)) { return null; }
        // The page also skips the cards of other types.
        var cards = results.filter(function (item) { return item.type === 'user'; });
        return cards.every(function (item) { return userId(item.user); }) ? { recommendations: cards.map(function (item) {
          var teasers = list(item.teasers);
          // The page itself reads only the single teaser.
          if (!teasers.length) { teasers = list([item.teaser]); }
          return {
            profile: mapProfile(Object.assign({}, item, item.user, { _id: userId(item.user) })),
            content_hash: text(item.content_hash),
            s_number: number(item.s_number),
            teasers: teasers.map(function (teaser) { return { type: text(teaser.type), string: text(teaser.string) }; })
          };
        }), count: cards.length } : null;
      },
      list_matches: function (data) {
        if (!Array.isArray(data.matches) || !data.matches.every(function (match) {
          return isObject(match) && typeof match._id === 'string' && !!match._id;
        })) { return null; }
        // The page also drops matches that have ended.
        var matches = data.matches.filter(function (match) { return !match.closed && !match.dead; });
        return { matches: matches.map(mapMatch), next_page_token: text(data.next_page_token), count: matches.length };
      }
    };

    var response = await kit.fetchJson(request.url, { headers: {
      'X-Auth-Token': token,
      'persistent-device-id': text(kit.storage('localStorage', 'TinderWeb/uuid')),
      platform: 'web',
      // The web client of December 2026. It derives app-version from its version number.
      'app-version': '1074500',
      'tinder-version': '7.45.0',
      'x-supported-image-formats': 'webp,jpeg'
    } });
    var isUser = request.action === 'get_user';
    if (isUser && (response.status === 404 || response.status === 410)) { return kit.failure('tinder-user-unavailable'); }
    if (!response.success) { return response; }

    // A profile by ID comes as { status, results }, every other reply as { meta: { status }, data }.
    var body = isObject(response.data) ? response.data : {};
    var status = isUser ? body.status : body.meta && body.meta.status;
    if (body.error || (status !== undefined && status !== 200)) { return kit.failure('tinder-error-response'); }
    var data = isUser ? body : body.data;
    var result = isObject(data) ? project[request.action](data) : null;
    return result ? { success: true, status: response.status, data: result } : kit.failure('tinder-api-shape-mismatch');
  }

  // route returns the path and query, or an empty string when an argument is unusable.
  function readHandler(action, params, rule, route) {
    return {
      tier: 'T1a',
      origin: ORIGIN,
      sideEffectClass: 'read',
      params: params,
      boundRead: {
        requests: [Object.assign({ method: 'GET', origin: API_ORIGIN }, rule)],
        matchesOrigin: function (origin) { return origin === APP_ORIGIN; },
        exampleOrigin: APP_ORIGIN,
        execute: function (args, ctx) {
          var target = route(args);
          return target ? ctx.runInPage(readTinderInPage, { action: action, args: args, url: API_ORIGIN + target })
            : ctx.failure('invalid-tinder-arguments', 'RECIPE_SCHEMA_INVALID');
        }
      },
      handle: function (args, ctx) {
        return ctx.executeBoundPageRead({ origin: ctx.origin, namespace: 'tinder', action: action, args: args || {} }, ctx.tabId);
      }
    };
  }

  function guardedHandler(slug, sideEffectClass, params) {
    return {
      tier: 'T1a',
      origin: ORIGIN,
      sideEffectClass: sideEffectClass,
      params: params || EMPTY_PARAMS,
      async handle() {
        return fallback(slug, 'tinder-mutation-body-uat-required');
      }
    };
  }

  var handlers = {
    'tinder.get_current_user': readHandler('get_current_user', EMPTY_PARAMS, { path: '/v2/profile', query: { include: ['user'] } },
      function () { return '/v2/profile?include=user'; }),
    'tinder.get_fast_match_count': readHandler('get_fast_match_count', EMPTY_PARAMS, { path: '/v2/fast-match/count' },
      function () { return '/v2/fast-match/count'; }),
    // The singular /v2/fast-match/teaser returns one image URL and a count, without a list.
    'tinder.get_fast_match_preview': readHandler('get_fast_match_preview', EMPTY_PARAMS, { path: '/v2/fast-match/teasers' },
      function () { return '/v2/fast-match/teasers'; }),
    'tinder.get_recommendations': readHandler('get_recommendations', EMPTY_PARAMS, { path: '/v2/recs/core' },
      function () { return '/v2/recs/core?locale=en'; }),
    'tinder.get_user': readHandler('get_user', USER_ID_PARAMS, { path: '/user/*' }, function (args) {
      return /^[0-9a-f]{24}$/i.test(args.user_id) ? '/user/' + args.user_id : '';
    }),
    'tinder.list_matches': readHandler('list_matches', LIST_MATCHES_PARAMS, { path: '/v2/matches' }, function (args) {
      return '/v2/matches?count=' + (args.count || 20) + '&locale=en&is_tinder_u=false' +
        (args.page_token ? '&page_token=' + encodeURIComponent(args.page_token) : '');
    }),
    'tinder.get_metadata': guardedHandler('tinder.get_metadata', 'write', EMPTY_PARAMS),
    'tinder.get_updates': guardedHandler('tinder.get_updates', 'write', UPDATES_PARAMS),
    'tinder.like_message': guardedHandler('tinder.like_message', 'write', MESSAGE_ID_PARAMS),
    'tinder.like_user': guardedHandler('tinder.like_user', 'write', USER_ID_SWIPE_PARAMS),
    'tinder.pass_user': guardedHandler('tinder.pass_user', 'write', USER_ID_SWIPE_PARAMS),
    'tinder.send_message': guardedHandler('tinder.send_message', 'write', MATCH_MESSAGE_PARAMS),
    'tinder.super_like_user': guardedHandler('tinder.super_like_user', 'write', USER_ID_PARAMS),
    'tinder.unmatch': guardedHandler('tinder.unmatch', 'destructive', MATCH_ID_PARAMS),
    'tinder.update_location': guardedHandler('tinder.update_location', 'write', LOCATION_PARAMS),
    'tinder.update_profile': guardedHandler('tinder.update_profile', 'write', UPDATE_PROFILE_PARAMS)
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
            service: SERVICE,
            sideEffectClass: handlers[slug].sideEffectClass,
            params: handlers[slug].params
          }
        });
      }
    }
  }

  global.FsbHandlerTinder = handlers;
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = handlers;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this);
