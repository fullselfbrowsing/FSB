(function (global) {
  'use strict';

  /**
   * X public READ head.
   *
   * A post comes from X's documented oEmbed API, which answers anonymous callers. A
   * profile comes from the tags that the X web client writes into the head of the open
   * profile page. The client signs its own API requests, so timelines, search, bookmarks,
   * engagement lists and writes stay in the discovery tail.
   */

  var X_ORIGIN = 'https://x.com';
  var X_SERVICE = 'x.com';

  var TWEET_PARAMS = withProps({
    tweet_id: { type: 'string', minLength: 1, description: 'Tweet ID' }
  }, ['tweet_id']);

  var USER_PROFILE_PARAMS = withProps({
    screen_name: { type: 'string', minLength: 1, description: 'Username without @' }
  }, ['screen_name']);

  function withProps(properties, required) {
    return {
      type: 'object',
      properties: properties,
      required: required || [],
      additionalProperties: false
    };
  }

  async function readTweetInPage(request) {
    var kit = globalThis.FsbPageKit.open(request);
    var id = kit.args.tweet_id;
    if (typeof id !== 'string' || !/^[1-9]\d{0,19}$/.test(id)) { return kit.failure('invalid-x-tweet-id', 'RECIPE_SCHEMA_INVALID'); }
    var response = await kit.fetchJson('https://publish.x.com/oembed?' + new URLSearchParams({
      url: 'https://x.com/i/status/' + id, omit_script: 'true', dnt: 'true', lang: 'en'
    }));
    if (response.status === 404 || response.status === 410) { return kit.failure('x-tweet-not-public'); }
    if (!response.success) { return response; }

    var embed = kit.isObject(response.data) ? response.data : {};
    var link = /^https:\/\/x\.com\/(\w{1,20})\/status\/(\d+)$/.exec(embed.url);
    if (!link || link[2] !== id || embed.author_url !== 'https://x.com/' + link[1]
        || typeof embed.author_name !== 'string' || typeof embed.html !== 'string') {
      return kit.failure('x-tweet-response-mismatch');
    }
    // <blockquote><p>text</p>&mdash; name (@handle) <a href="post link">March 21, 2006</a></blockquote>
    var page = new DOMParser().parseFromString(embed.html.replace(/<br\s*\/?>/gi, '\n'), 'text/html');
    var body = page.querySelector('p');
    var dateLink = Array.from(page.querySelectorAll('a')).pop();
    var day = dateLink && dateLink.getAttribute('href').split('?')[0] === embed.url ? Date.parse(dateLink.textContent + ' UTC') : NaN;
    if (!body || !Number.isFinite(day)) { return kit.failure('x-tweet-response-mismatch'); }
    var date = new Date(day).toISOString().slice(0, 10);
    // A Snowflake ID holds its creation time. Earlier IDs were a plain sequence of up to 11 digits.
    var time = id.length > 11 ? new Date(Number(BigInt(id) >> BigInt(22)) + 1288834974657).toISOString() : '';
    var text = body.textContent.trim();
    // X cuts a long post and marks the cut with an ellipsis. Media links can follow it.
    Array.from(body.querySelectorAll('a')).forEach(function (anchor) {
      if (/^(?:https?:|pic\.)/.test(anchor.textContent)) { anchor.remove(); }
    });
    return { success: true, status: response.status, data: { tweet: {
      id: id,
      text: text,
      text_may_be_truncated: body.textContent.trim().endsWith('\u2026'),
      url: embed.url,
      created_at: time.startsWith(date) ? time : date,
      author: { name: embed.author_name, screen_name: link[1] }
    } } };
  }

  function readProfileInPage(request) {
    var kit = globalThis.FsbPageKit.open(request);
    var wanted = String(kit.args.screen_name).trim().replace(/^@/, '').toLowerCase();
    if (!/^\w{1,20}$/.test(wanted)) { return kit.failure('invalid-x-screen-name', 'RECIPE_SCHEMA_INVALID'); }

    function meta(attribute, key) {
      var tag = document.querySelector('meta[' + attribute + '="' + key + '"]');
      return (tag && tag.getAttribute('content')) || '';
    }

    // Only a loaded profile has the username tag. Missing and suspended accounts have none.
    var screenName = meta('property', 'profile:username');
    var name = meta('name', 'author');
    if (screenName.toLowerCase() !== wanted || !name) {
      return kit.failure(location.pathname.split('/')[1].toLowerCase() === wanted ? 'x-profile-not-available' : 'x-profile-not-open');
    }
    // Without a bio, the description is a generated summary and the card text does not repeat it.
    var description = meta('name', 'description');
    var card = meta('name', 'twitter:description');
    var user = {
      screen_name: screenName,
      name: name,
      description: card && description.startsWith(card) ? description : '',
      url: 'https://x.com/' + screenName,
      // X's own logo is the default image and has no alternative text.
      avatar_url: meta('property', 'og:image:alt') ? meta('property', 'og:image') : ''
    };
    // The badge sits beside the name in the page header.
    var heading = Array.from(document.querySelectorAll('h1')).find(function (h1) { return h1.textContent.trim() === name.trim(); });
    if (heading) {
      user.verified = Array.from(heading.parentNode.querySelectorAll('use')).some(function (icon) {
        return /^#icon-verified-/.test(icon.getAttribute('href'));
      });
    }
    // The header shows the counts as links, abbreviated from 10,000 and in the language of the page. The label follows the count.
    [['followers_count', 'verified_followers'], ['following_count', 'following']].forEach(function (field) {
      var link = document.querySelector('a[href="/' + screenName + '/' + field[1] + '"]');
      var count = link && Array.from(link.querySelectorAll('span')).find(function (span) { return !span.children.length; });
      if (count) { user[field[0]] = count.textContent; }
    });
    return { success: true, status: 200, data: { user: user } };
  }

  function pageRead(action, params, requests, readInPage) {
    return {
      tier: 'T1a',
      origin: X_ORIGIN,
      sideEffectClass: 'read',
      params: params,
      boundRead: {
        requests: requests,
        execute: function (args, ctx) { return ctx.runInPage(readInPage, { args: args }); }
      },
      handle: function (args, ctx) {
        return ctx.executeBoundPageRead({ origin: ctx.origin, namespace: 'x', action: action, args: args || {} }, ctx.tabId);
      }
    };
  }

  var handlers = {
    'x.get_tweet': pageRead('get_tweet', TWEET_PARAMS, [
      { method: 'GET', origin: 'https://publish.x.com', path: '/oembed', credentials: 'omit' }
    ], readTweetInPage),
    'x.get_user_profile': pageRead('get_user_profile', USER_PROFILE_PARAMS, [], readProfileInPage)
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
          descriptor: { slug: slug, service: X_SERVICE, sideEffectClass: handlers[slug].sideEffectClass, params: handlers[slug].params }
        });
      }
    }
  }

  global.FsbHandlerX = handlers;
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = handlers;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this);
