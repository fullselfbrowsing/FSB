(function (global) {
  'use strict';

  /**
   * Instagram same-origin READ head.
   *
   * Executable: public profile pages, public post pages, and the search box of a
   * signed-in tab. Social, feed, direct-message, and mutation rows stay guarded
   * fail-closed until live request-shape evidence activates them.
   */

  var ORIGIN = 'https://www.instagram.com';
  var SERVICE = 'instagram.com';
  var ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';

  function schema(properties, required) {
    return {
      type: 'object',
      properties: properties,
      required: required || [],
      additionalProperties: false
    };
  }

  var USERNAME_PARAMS = schema({
    username: { type: 'string', minLength: 1, description: 'Instagram username without @' }
  }, ['username']);
  var POST_PARAMS = schema({
    media_id: { type: 'string', minLength: 1, description: 'Instagram numeric media ID' }
  }, ['media_id']);
  var SEARCH_PARAMS = schema({
    query: { type: 'string', minLength: 1, description: 'Search query text' }
  }, ['query']);
  var HASHTAG_SEARCH_PARAMS = schema({
    query: { type: 'string', minLength: 1, description: 'Hashtag search query without #' },
    count: { type: 'integer', minimum: 1, maximum: 50, description: 'Maximum number of hashtags to return' }
  }, ['query']);
  var EMPTY_PARAMS = schema({}, []);
  var USER_ID_PARAMS = schema({
    user_id: { type: 'string', minLength: 1, description: 'Instagram numeric user ID' }
  }, ['user_id']);
  var MEDIA_ID_PARAMS = schema({
    media_id: { type: 'string', minLength: 1, description: 'Instagram numeric media ID' }
  }, ['media_id']);
  var COMMENT_PARAMS = schema({
    media_id: { type: 'string', minLength: 1, description: 'Instagram numeric media ID' },
    text: { type: 'string', minLength: 1, description: 'Comment text' }
  }, ['media_id', 'text']);
  var FEED_PARAMS = schema({
    max_id: { type: 'string', description: 'Pagination cursor from a previous response' }
  }, []);
  var MESSAGE_PARAMS = schema({
    thread_id: { type: 'string', minLength: 1, description: 'Conversation thread ID' },
    text: { type: 'string', minLength: 1, description: 'Message text to send' }
  }, ['thread_id', 'text']);

  function typedRecipeError(code, extra) {
    var out = { success: false, code: code, errorCode: code, error: code };
    if (extra) {
      Object.keys(extra).forEach(function (key) { out[key] = extra[key]; });
    }
    return out;
  }

  function fallback(slug, reason) {
    return typedRecipeError('RECIPE_DOM_FALLBACK_PENDING', {
      slug: slug,
      reason: reason || 'instagram-public-shape-mismatch',
      fellBackToDom: true
    });
  }

  function spec(path, accept) {
    return {
      schemaVersion: 3,
      timeoutMs: 15000,
      url: ORIGIN + path,
      method: 'GET',
      headers: { 'Accept': accept },
      body: null,
      query: {},
      authStrategy: 'same-origin-cookie',
      origin: ORIGIN,
      extract: '@'
    };
  }

  function htmlDecode(value) {
    var named = { quot: '"', apos: "'", amp: '&', lt: '<', gt: '>', nbsp: ' ' };
    return String(value || '').replace(/&(?:#x([0-9a-fA-F]+)|#([0-9]+)|(quot|apos|amp|lt|gt|nbsp));/g, function (_match, hex, decimal, name) {
      return name ? named[name] : String.fromCodePoint(hex ? parseInt(hex, 16) : Number(decimal));
    });
  }

  function oneLine(value) {
    return String(value || '').replace(/\s+/g, ' ').trim();
  }

  function attrValue(attrs, name) {
    var quoted = new RegExp('\\b' + name + '\\s*=\\s*([\'"])([\\s\\S]*?)\\1', 'i').exec(attrs || '');
    if (quoted) return htmlDecode(quoted[2]);
    var bare = new RegExp('\\b' + name + '\\s*=\\s*([^\\s>]+)', 'i').exec(attrs || '');
    return bare ? htmlDecode(bare[1]) : '';
  }

  function metaContent(html, key, value) {
    var re = /<meta\b([^>]*)>/gi;
    var match;
    while ((match = re.exec(String(html || ''))) !== null) {
      var attrs = match[1] || '';
      if (attrValue(attrs, key).toLowerCase() === String(value || '').toLowerCase()) {
        return attrValue(attrs, 'content');
      }
    }
    return '';
  }

  function parseJsonLd(html, types) {
    var wanted = {};
    (types || []).forEach(function (type) { wanted[String(type).toLowerCase()] = true; });
    var re = /<script\b([^>]*)>([\s\S]*?)<\/script>/gi;
    var match;
    while ((match = re.exec(String(html || ''))) !== null) {
      if (attrValue(match[1] || '', 'type').toLowerCase() !== 'application/ld+json') continue;
      try {
        var parsed = JSON.parse(htmlDecode(match[2] || '').trim());
        var list = Array.isArray(parsed) ? parsed : (parsed && Array.isArray(parsed['@graph']) ? parsed['@graph'] : [parsed]);
        for (var i = 0; i < list.length; i++) {
          var type = list[i] && list[i]['@type'];
          if (Array.isArray(type)) {
            for (var j = 0; j < type.length; j++) if (wanted[String(type[j]).toLowerCase()]) return list[i];
          } else if (wanted[String(type || '').toLowerCase()]) {
            return list[i];
          }
        }
      } catch (e) {
        // Public pages can omit or change structured metadata.
      }
    }
    return null;
  }

  function hashtagQuery(value) {
    return str(value).trim().replace(/^#+/, '').trim();
  }

  function urlParts(value) {
    try {
      var url = new URL(value, ORIGIN);
      return url.origin === ORIGIN ? url.pathname.split('/').filter(Boolean) : [];
    }
    catch (e) { return []; }
  }

  function compactNumber(value) {
    var m = /^([0-9]+(?:\.[0-9]+)?)([kmb])?$/i.exec(String(value || '').replace(/,/g, '').trim());
    if (!m) return null;
    var n = Number(m[1]);
    if (!Number.isFinite(n)) return null;
    var suffix = String(m[2] || '').toLowerCase();
    if (suffix === 'k') n *= 1000;
    else if (suffix === 'm') n *= 1000000;
    else if (suffix === 'b') n *= 1000000000;
    return Math.round(n);
  }

  function profileStats(description) {
    var m = /([0-9][0-9,\.]*[kmb]?)\s+Followers?,\s+([0-9][0-9,\.]*[kmb]?)\s+Following,\s+([0-9][0-9,\.]*[kmb]?)\s+Posts?/i.exec(String(description || ''));
    return {
      follower_count: m ? compactNumber(m[1]) : null,
      following_count: m ? compactNumber(m[2]) : null,
      post_count: m ? compactNumber(m[3]) : null
    };
  }

  function captionUsername(value) {
    var m = /-\s*([A-Za-z0-9._]{1,30})\s+on\s+[A-Z][a-z]+/i.exec(String(value || ''));
    return m ? m[1] : '';
  }

  function captionText(value) {
    var text = oneLine(value);
    var quoted = /["\u201c]([\s\S]*?)["\u201d]\.?$/.exec(text);
    if (quoted) return quoted[1].trim();
    var colon = /:\s*["\u201c]?([\s\S]*?)["\u201d]?\s*$/.exec(text);
    return colon ? colon[1].trim() : text;
  }

  function mediaIdToShortcode(mediaId) {
    var raw = String(mediaId || '').split('_')[0].trim();
    if (!/^[0-9]+$/.test(raw)) return '';
    try {
      var value = BigInt(raw);
      if (value < 0n) return '';
      if (value === 0n) return ALPHABET.charAt(0);
      var out = '';
      while (value > 0n) {
        out = ALPHABET.charAt(Number(value % 64n)) + out;
        value = value / 64n;
      }
      return out;
    } catch (e) {
      return '';
    }
  }

  function parsePost(html, args) {
    var ld = parseJsonLd(html, ['SocialMediaPosting', 'ImageObject', 'VideoObject', 'Article']);
    var title = metaContent(html, 'property', 'og:title') || metaContent(html, 'name', 'twitter:title');
    var description = metaContent(html, 'property', 'og:description') || metaContent(html, 'name', 'description');
    var image = metaContent(html, 'property', 'og:image') || metaContent(html, 'name', 'twitter:image');
    var url = metaContent(html, 'property', 'og:url');
    var parts = urlParts(url);
    var shortcode = '';
    var owner = '';
    for (var i = 0; i < parts.length; i++) {
      if ((parts[i] === 'p' || parts[i] === 'reel' || parts[i] === 'tv') && parts[i + 1]) {
        shortcode = parts[i + 1];
        owner = parts[i - 1] || '';
      }
    }
    if (!shortcode || shortcode !== mediaIdToShortcode(args && args.media_id)) return null;
    var author = ld && ld.author && typeof ld.author === 'object' ? ld.author : null;
    var authorName = String((author && author.name) || '').trim();
    // The title holds only the author's display name, which can contain another account's handle.
    var authorUsername = String((author && author.alternateName ? String(author.alternateName).replace(/^@+/, '') : '') || owner || captionUsername(description) || '').trim();
    var caption = String((ld && (ld.articleBody || ld.caption || ld.description)) || captionText(description || title) || '').trim();
    if (!shortcode || (!caption && !image && !authorUsername && !authorName)) return null;
    return {
      post: {
        media_id: String(args && args.media_id || ''),
        shortcode: shortcode,
        caption: oneLine(caption),
        url: url || (ORIGIN + '/p/' + encodeURIComponent(shortcode) + '/'),
        image_url: image || '',
        author: { username: authorUsername, full_name: authorName }
      }
    };
  }

  function str(value) {
    return value === undefined || value === null ? '' : String(value);
  }

  function normalizeUser(item) {
    var user = item && item.user;
    if (!user || !user.pk || !user.username) return null;
    return {
      id: str(user.pk),
      username: str(user.username),
      full_name: str(user.full_name),
      profile_pic_url: str(user.profile_pic_url),
      verified: user.is_verified === true
    };
  }

  function normalizeHashtag(item) {
    var hashtag = item && item.hashtag;
    if (!hashtag || !hashtag.name) return null;
    // The search box shows a rounded count such as "1.2M posts".
    var shown = /^([0-9][0-9,.]*[KMB]?) posts?$/i.exec(str(hashtag.search_result_subtitle));
    return {
      name: str(hashtag.name),
      media_count: Number.isInteger(hashtag.media_count) ? hashtag.media_count : (shown ? compactNumber(shown[1]) : null)
    };
  }

  function normalizePlace(item) {
    var place = item && item.place;
    if (!place || !place.title) return null;
    return {
      id: str(place.location && place.location.pk),
      title: str(place.title),
      subtitle: str(place.subtitle),
      slug: str(place.slug)
    };
  }

  // An absent section reads as empty. Returns null for an unknown shape.
  function mapSection(list, normalizer) {
    if (list === undefined || list === null) return [];
    var items = Array.isArray(list) ? list.map(normalizer) : [null];
    return items.includes(null) ? null : items;
  }

  // Runs in the selected page. The request carries no cookies, because the signed-out profile page is
  // the one known to embed the profile record.
  async function readProfileInPage(request) {
    var kit = globalThis.FsbPageKit.open(request);
    var username = kit.args.username;
    // The post count comes from the English description.
    var page = await kit.fetchText('/' + encodeURIComponent(username) + '/',
      { headers: { Accept: 'text/html', 'Accept-Language': 'en-US,en;q=0.9' } });
    // Without cookies, a refusal says nothing about the user's own session.
    if (page.redirected || [401, 403, 404, 410].includes(page.status)) { return kit.failure('instagram-profile-not-public'); }
    if (!page.success) { return page; }

    function findUser(value) {
      if (!value || typeof value !== 'object') { return null; }
      var user = value.xig_user_by_username;
      // A second record under this name holds only the posts.
      if (user && String(user.username).toLowerCase() === username.toLowerCase()) { return user; }
      for (var child of Object.values(value)) {
        var found = findUser(child);
        if (found) { return found; }
      }
      return null;
    }

    var doc = new DOMParser().parseFromString(page.text, 'text/html');
    var user = null;
    for (var script of doc.querySelectorAll('script[type="application/json"]')) {
      user = user || (script.textContent.includes('"xig_user_by_username"') ? findUser(kit.parseJson(script.textContent)) : null);
    }
    // Instagram sends the same page for a missing, a restricted and a temporarily refused profile.
    if (!user) { return kit.failure('instagram-profile-not-public'); }
    var description = doc.querySelector('meta[property="og:description"]');
    return {
      success: true, status: page.status, description: description ? description.getAttribute('content') : '',
      username: user.username, full_name: user.full_name, biography: user.biography, profile_pic_url: user.profile_pic_url,
      is_verified: user.is_verified, follower_count: user.follower_count, following_count: user.following_count,
      all_media_count: user.all_media_count
    };
  }

  async function readProfile(args, ctx) {
    var username = str(args.username).replace(/^[@\/\s]+|[\/\s]+$/g, '');
    if (!/^[A-Za-z0-9._]{1,30}$/.test(username)) return ctx.failure('instagram-username-invalid', 'RECIPE_SCHEMA_INVALID');
    var found = await ctx.runInPage(readProfileInPage, { args: { username: username } });
    if (found.success !== true) return found;
    var shown = profileStats(found.description);
    function count(value, rounded) { return Number.isInteger(value) ? value : rounded; }
    return { success: true, status: found.status, data: { user: {
      username: found.username,
      full_name: str(found.full_name),
      biography: str(found.biography),
      url: ORIGIN + '/' + found.username + '/',
      profile_pic_url: str(found.profile_pic_url),
      follower_count: count(found.follower_count, shown.follower_count),
      following_count: count(found.following_count, shown.following_count),
      post_count: count(found.all_media_count, shown.post_count),
      verified: found.is_verified === true
    } } };
  }

  // Runs in the selected page. The session tokens in its bootstrap data stay there.
  async function searchInPage(request) {
    var kit = globalThis.FsbPageKit.open(request);
    var userId = kit.cookie('ds_user_id');
    if (!userId) { return kit.failure('instagram-signed-out', 'RECIPE_LOGGED_OUT'); }

    // The page lists its modules as [name, dependencies, data, id] inside JSON scripts.
    function findModule(value, name) {
      if (!value || typeof value !== 'object') { return null; }
      if (value[0] === name && kit.isObject(value[2])) { return value[2]; }
      for (var child of Object.values(value)) {
        var found = findModule(child, name);
        if (found) { return found; }
      }
      return null;
    }
    function moduleData(name) {
      for (var text of kit.inlineScripts('["' + name + '",')) {
        var found = findModule(kit.parseJson(text), name);
        if (found) { return found; }
      }
      return {};
    }

    // Another tab can change the signed-in account. The cookie follows it, this page does not.
    if (moduleData('PolarisViewer').id !== userId) { return kit.failure('instagram-account-unconfirmed'); }
    var pageToken = moduleData('DTSGInitialData').token;
    var lsd = moduleData('LSD').token;
    var csrf = kit.cookie('csrftoken');
    if (!pageToken || !lsd || !csrf) { return kit.failure('instagram-page-state-unavailable'); }

    var response = await kit.fetchJson('/api/graphql', {
      method: 'POST',
      xssiPrefix: 'for (;;);',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded', 'X-CSRFToken': csrf, 'X-FB-LSD': lsd,
        'X-FB-Friendly-Name': 'PolarisSearchBoxRefetchableQuery', 'X-IG-App-ID': '936619743392459'
      },
      body: new URLSearchParams({
        fb_dtsg: pageToken,
        lsd: lsd,
        fb_api_caller_class: 'RelayModern',
        fb_api_req_friendly_name: 'PolarisSearchBoxRefetchableQuery',
        server_timestamps: 'true',
        variables: JSON.stringify({
          data: {
            context: 'blended', include_reel: 'true', query: kit.args.query, rank_token: '',
            search_session_id: crypto.randomUUID(), search_surface: 'web_top_search'
          },
          hasQuery: true
        }),
        // Instagram's stored query. Its ID changes over time.
        doc_id: '27706427925724183'
      }).toString()
    });
    if (response.redirected) { return kit.failure('instagram-search-redirected'); }
    if (!response.success) { return response; }

    var body = kit.isObject(response.data) ? response.data : {};
    var errors = Array.isArray(body.errors) ? body.errors : [];
    var error = Number(body.error || (errors[0] && errors[0].code));
    // A session that ended on the server gets the code of any rejected query, so its message decides.
    if (error === 1357001 || /logged out/i.test(errors[0] && errors[0].message)) { return kit.failure('instagram-signed-out', 'RECIPE_LOGGED_OUT'); }
    if (error === 1357004) { return kit.failure('instagram-page-token-expired'); }
    if (error === 1675004) { return { success: false, status: 429 }; }
    if (body.error || errors.length) { return kit.failure('instagram-search-refused'); }
    var found = body.data && body.data.xdt_api__v1__fbsearch__topsearch_connection;
    if (!found || !Array.isArray(found.users)) { return kit.failure('instagram-search-shape-mismatch'); }
    // The answer can also carry the user's recent searches, which stay in the page.
    return { success: true, status: response.status, users: found.users, hashtags: found.hashtags, places: found.places };
  }

  async function runSearch(query, ctx, project) {
    if (!query) return ctx.failure('instagram-query-required', 'RECIPE_SCHEMA_INVALID');
    var found = await ctx.runInPage(searchInPage, { args: { query: query } });
    if (found.success !== true) return found;
    var data = project(found);
    if (Object.values(data).includes(null)) return ctx.failure('instagram-search-shape-mismatch');
    return { success: true, status: found.status, data: data };
  }

  function searchAll(args, ctx) {
    var query = str(args.query).trim();
    return runSearch(query, ctx, function (found) {
      return {
        query: query,
        users: mapSection(found.users, normalizeUser),
        hashtags: mapSection(found.hashtags, normalizeHashtag),
        places: mapSection(found.places, normalizePlace)
      };
    });
  }

  function searchUsers(args, ctx) {
    var query = str(args.query).trim();
    return runSearch(query, ctx, function (found) {
      return { query: query, users: mapSection(found.users, normalizeUser) };
    });
  }

  async function searchHashtags(args, ctx) {
    var query = hashtagQuery(args.query);
    // The search box offers hashtags for text that starts with "#".
    var result = await runSearch(query && '#' + query, ctx, function (found) {
      return { query: query, hashtags: mapSection(found.hashtags, normalizeHashtag) };
    });
    if (result.success !== true) return result;
    // These are only suggestions, so an empty list does not mean that no such hashtag exists.
    if (!result.data.hashtags.length) return ctx.failure('instagram-no-hashtag-suggestions');
    result.data.hashtags = result.data.hashtags.slice(0, args.count || 20);
    return result;
  }

  function guardHtml(result, slug) {
    // A deleted post must not mark the read itself as retired.
    if (result && [404, 410].includes(result.status)) return fallback(slug, 'instagram-post-unavailable');
    if (!result || result.success !== true) return result;
    if (result.redirected || (typeof result.status === 'number' && result.status >= 400)) {
      return fallback(slug, 'instagram-redirect-or-http-error');
    }
    if (typeof result.text !== 'string' || result.text.indexOf('<') === -1) {
      return fallback(slug, 'instagram-public-html-shape-mismatch');
    }
    return { success: true, text: result.text, status: result.status, finalUrl: result.finalUrl, redirected: result.redirected };
  }

  async function readPost(args, ctx) {
    var shortcode = mediaIdToShortcode(args.media_id);
    if (!shortcode) return fallback(ctx.slug, 'instagram-invalid-args');
    var checked = guardHtml(await ctx.executeBoundSpec(spec('/p/' + encodeURIComponent(shortcode) + '/', 'text/html')), ctx.slug);
    if (!checked || checked.success !== true) return checked;
    var data = parsePost(checked.text, args);
    if (!data) return fallback(ctx.slug, 'instagram-public-html-shape-mismatch');
    return { success: true, status: checked.status, finalUrl: checked.finalUrl, redirected: checked.redirected, data: data };
  }

  function boundRead(action, params, request, execute) {
    return {
      tier: 'T1a',
      origin: ORIGIN,
      sideEffectClass: 'read',
      params: params,
      boundRead: { requests: [Object.assign({ origin: ORIGIN }, request)], execute: execute },
      handle: function (args, ctx) {
        return ctx.executeBoundPageRead({ origin: ctx.origin, namespace: 'instagram', action: action, args: args || {} }, ctx.tabId);
      }
    };
  }

  var POST_PAGE = { method: 'GET', path: '/p/*/' };
  var PROFILE_PAGE = { method: 'GET', path: '/*/', credentials: 'omit' };
  var SEARCH_QUERY = {
    method: 'POST', path: '/api/graphql',
    purpose: 'Runs PolarisSearchBoxRefetchableQuery, the search box query, which only reads. Its name and ID travel in the form body.'
  };

  function guarded(slug, params, reason) {
    return {
      tier: 'T1a',
      origin: ORIGIN,
      sideEffectClass: 'write',
      params: params,
      async handle(args, ctx) {
        return fallback(slug, reason);
      }
    };
  }

  var handlers = {
    'instagram.get_post': boundRead('get_post', POST_PARAMS, POST_PAGE, readPost),
    'instagram.get_user_profile': boundRead('get_user_profile', USERNAME_PARAMS, PROFILE_PAGE, readProfile),
    'instagram.search': boundRead('search', SEARCH_PARAMS, SEARCH_QUERY, searchAll),
    'instagram.search_hashtags': boundRead('search_hashtags', HASHTAG_SEARCH_PARAMS, SEARCH_QUERY, searchHashtags),
    'instagram.search_users': boundRead('search_users', SEARCH_PARAMS, SEARCH_QUERY, searchUsers),
    'instagram.create_comment': guarded('instagram.create_comment', COMMENT_PARAMS, 'unverified-instagram-create-comment-mutation'),
    'instagram.follow_user': guarded('instagram.follow_user', USER_ID_PARAMS, 'unverified-instagram-follow-user-mutation'),
    'instagram.get_home_feed': guarded('instagram.get_home_feed', FEED_PARAMS, 'unverified-instagram-home-feed-request-shape'),
    'instagram.get_suggested_users': guarded('instagram.get_suggested_users', EMPTY_PARAMS, 'unverified-instagram-suggested-users-request-shape'),
    'instagram.like_post': guarded('instagram.like_post', MEDIA_ID_PARAMS, 'unverified-instagram-like-post-mutation'),
    'instagram.save_post': guarded('instagram.save_post', MEDIA_ID_PARAMS, 'unverified-instagram-save-post-mutation'),
    'instagram.send_message': guarded('instagram.send_message', MESSAGE_PARAMS, 'unverified-instagram-send-message-mutation'),
    'instagram.unfollow_user': guarded('instagram.unfollow_user', USER_ID_PARAMS, 'unverified-instagram-unfollow-user-mutation'),
    'instagram.unlike_post': guarded('instagram.unlike_post', MEDIA_ID_PARAMS, 'unverified-instagram-unlike-post-mutation'),
    'instagram.unsave_post': guarded('instagram.unsave_post', MEDIA_ID_PARAMS, 'unverified-instagram-unsave-post-mutation')
  };

  if (typeof FsbCapabilityCatalog !== 'undefined' && FsbCapabilityCatalog &&
      typeof FsbCapabilityCatalog.registerHandler === 'function') {
    Object.keys(handlers).forEach(function (slug) {
      FsbCapabilityCatalog.registerHandler(slug, {
        tier: 'T1a',
        handler: handlers[slug],
        origin: handlers[slug].origin,
        params: handlers[slug].params,
        descriptor: { slug: slug, service: SERVICE, sideEffectClass: handlers[slug].sideEffectClass, params: handlers[slug].params }
      });
    });
  }

  global.FsbHandlerInstagram = handlers;
  if (typeof module !== 'undefined' && module.exports) module.exports = handlers;
})(typeof globalThis !== 'undefined' ? globalThis : this);
