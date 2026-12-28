(function (global) {
  'use strict';

  /**
   * Threads READ head and guarded write.
   *
   * threads.com renders a post and its first replies into JSON script blocks of the
   * post page. The read loads that page with the selected tab's own session.
   */

  var ORIGIN = 'https://www.threads.com';
  var SERVICE = 'www.threads.net';

  var THREAD_PARAMS = schema({
    thread_id: { type: 'string', minLength: 1, description: 'Thread ID to retrieve' }
  }, ['thread_id']);
  var CREATE_PARAMS = schema({
    text: { type: 'string', minLength: 1, description: 'The text content of the thread to post' },
    reply_to_id: { type: 'string', description: 'Thread ID to reply to (omit to start a new thread)' }
  }, ['text']);

  function schema(properties, required) {
    var out = {
      type: 'object',
      properties: properties || {},
      additionalProperties: false
    };
    if (required && required.length) out.required = required;
    return out;
  }

  function typedRecipeError(code, extra) {
    var out = { success: false, code: code, errorCode: code, error: code };
    if (extra) {
      for (var k in extra) {
        if (Object.prototype.hasOwnProperty.call(extra, k)) out[k] = extra[k];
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

  // A post link carries the numeric post ID in base 64, always 11 characters for a Threads post.
  function postCode(id) {
    if (!/^[1-9]\d{18}$/.test(id)) { return /^[A-Za-z0-9_-]{11}$/.test(id) ? id : ''; }
    var alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
    var code = '';
    for (var rest = BigInt(id); rest > 0; rest /= BigInt(64)) { code = alphabet[Number(rest % BigInt(64))] + code; }
    return code;
  }

  async function readThreadInPage(request) {
    const kit = globalThis.FsbPageKit.open(request);
    const code = kit.args.code;

    // The blocks list modules as arrays that start with the module's name.
    function modules(blocks, name) {
      const found = [];
      function visit(node) {
        if (Array.isArray(node) && node[0] === name) { found.push(node); }
        else if (node && typeof node === 'object') { Object.values(node).forEach(visit); }
      }
      blocks.filter(function (text) { return text.includes('"' + name + '"'); })
        .forEach(function (text) { visit(kit.parseJson(text)); });
      return found;
    }

    // Zeros mean that the page names no account.
    function accountOf(blocks) {
      const user = modules(blocks, 'CurrentUserInitialData').map(function (entry) { return entry[2]; }).find(kit.isObject);
      return user && typeof user.USER_ID === 'string' ? [user.ACCOUNT_ID, user.USER_ID, user.NON_FACEBOOK_USER_ID].join() : '';
    }

    function nodes(connection) {
      return connection ? connection.edges.map(function (edge) { return edge.node; }).filter(Boolean) : [];
    }

    // As a number, an ID of this length would already be rounded.
    function isId(value) { return typeof value === 'string' && /^\d+$/.test(value); }

    function project(post) {
      const text = post.caption ? post.caption.text : '';
      if (!isId(post.pk) || !post.user.username || typeof text !== 'string') { throw new Error('unknown post shape'); }
      return { id: post.pk, text: text, author: post.user.username };
    }

    const shown = accountOf(kit.inlineScripts());
    // A visitor has no user cookie. With one, the read needs to know which account the page shows.
    if (!shown || (!/[1-9]/.test(shown) && kit.cookie('ds_user_id'))) { return kit.failure('threads-account-unknown'); }

    const page = await kit.fetchText('/t/' + code, { headers: { Accept: 'text/html' } });
    if (page.status === 404 || page.status === 410) { return kit.failure('threads-post-unavailable'); }
    if (!page.success) { return page; }

    const blocks = Array.from(page.text.matchAll(/<script\b[^>]*\btype="application\/json"[^>]*>([\s\S]*?)<\/script>/g),
      function (match) { return match[1]; });
    const account = accountOf(blocks);
    if (!account) { return kit.failure('threads-page-unrecognized'); }
    if (account !== shown) {
      return /[1-9]/.test(account) ? kit.failure('threads-account-changed') : kit.failure('threads-signed-out', 'RECIPE_LOGGED_OUT');
    }

    try {
      const results = modules(blocks, 'RelayPrefetchedStreamCache').map(function (entry) { return entry[3]?.[1]?.__bbox?.result; })
        .filter(function (result) { return result?.data?.media; });
      const target = results.map(function (result) { return result.data.media; })
        .find(function (media) { return media.code === code; });
      if (!target) {
        // An existing post moves to /@author/post/<code>. A missing one stays here or lands on the home page.
        const exists = new URL(page.url).pathname.endsWith('/post/' + code);
        return kit.failure(exists ? 'threads-post-not-loaded' : 'threads-post-unavailable');
      }
      // Without this, a removed post would look like one that has only a picture.
      if (target.text_post_app_info.is_post_unavailable) { return kit.failure('threads-post-unavailable'); }
      const below = results.find(function (result) {
        return result.data.media.id === target.id && result.data.media.text_post_app_info?.direct_replies;
      });
      if (!below) { return kit.failure('threads-replies-not-loaded'); }

      const info = below.data.media.text_post_app_info;
      // The author's own next posts come first, as on the page. Every item is a reply with its follow-ups.
      const lists = [info.self_thread].concat(nodes(info.pinned_replies), nodes(info.direct_replies))
        .filter(Boolean).map(function (item) { return item.posts; });
      const replies = new Map();
      lists.forEach(function (list) {
        // Each post in a list answers the one before it. Not every page names the parent itself.
        let before = target.pk;
        list.edges.forEach(function (edge) {
          const post = edge.node;
          const parent = post?.text_post_app_info.reply_to_post_id || before;
          before = post?.pk;
          if (!post || post.pk === target.pk || post.text_post_app_info.is_post_unavailable) { return; }
          replies.set(post.pk, Object.assign(project(post), { reply_to_id: isId(parent) ? parent : null }));
        });
      });
      return { success: true, status: page.status, data: { thread: Object.assign(project(target), {
        replies: Array.from(replies.values()),
        reply_count: target.text_post_app_info.direct_reply_count,
        // The page brings the first replies and loads the rest while the reader scrolls.
        has_more_replies: below.extensions?.is_final !== true
          || lists.concat(info.direct_replies).some(function (list) { return list.page_info.has_next_page; })
      }) } };
    } catch (_err) {
      return kit.failure('threads-page-unrecognized');
    }
  }

  function getThread() {
    return {
      tier: 'T1a',
      origin: ORIGIN,
      sideEffectClass: 'read',
      params: THREAD_PARAMS,
      boundRead: {
        requests: [
          { method: 'GET', origin: ORIGIN, path: '/t/*', redirect: 'follow' },
          // Where the short link leads: the post, or the home page with an error.
          { method: 'GET', origin: ORIGIN, path: '/@*/post/*' },
          { method: 'GET', origin: ORIGIN, path: '/', query: { error: ['invalid_post'] } }
        ],
        async execute(args, ctx) {
          var code = postCode(args.thread_id);
          return code ? ctx.runInPage(readThreadInPage, { args: { code: code } })
            : typedRecipeError('RECIPE_SCHEMA_INVALID', { reason: 'invalid-threads-post-id' });
        }
      },
      async handle(args, ctx) {
        return ctx.executeBoundPageRead({
          origin: ctx.origin, namespace: 'threads', action: 'get_thread', args: args || {}
        }, ctx.tabId);
      }
    };
  }

  function guarded(slug, params, reason) {
    return {
      tier: 'T1a',
      origin: ORIGIN,
      sideEffectClass: 'write',
      params: params,
      async handle() {
        return fallback(slug, reason || 'unverified-threads-mutation');
      }
    };
  }

  var handlers = {
    'threads.get_thread': getThread(),
    'threads.create_thread': guarded('threads.create_thread', CREATE_PARAMS, 'unverified-threads-create-thread-mutation')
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

  global.FsbHandlerThreads = handlers;

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = handlers;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this);
