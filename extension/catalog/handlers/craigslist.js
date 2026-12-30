(function (global) {
  'use strict';

  /**
   * Craigslist first-party API READ head.
   *
   * The account, billing and chat reads run in the selected accounts.craigslist.org page
   * and call the same first-party API hosts as the site's own scripts. Saved-search counts
   * come from the accounts host itself. Posting and payment mutations stay guarded
   * fail-closed until live mutation-body UAT records their exact shapes.
   */

  var ORIGIN = 'https://accounts.craigslist.org';
  var SERVICE = 'craigslist.org';
  var WAPI_BASE = 'https://wapi.craigslist.org/web/v8';
  var CAPI_BASE = 'https://capi.craigslist.org/web/v8';
  var INT_LIMIT = 9007199254740991;

  var EMPTY_PARAMS = schema({}, []);
  var CARD_ID_PARAMS = schema({
    card_id: { type: 'string', minLength: 1, description: 'Payment card ID' }
  }, ['card_id']);
  var CONVERSATION_PARAMS = schema({
    conversation_id: integerSchema('Conversation ID to retrieve messages for', 1)
  }, ['conversation_id']);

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
      reason: reason || 'craigslist-api-shape-mismatch',
      fellBackToDom: true
    });
  }

  function isObject(value) {
    return !!value && typeof value === 'object' && !Array.isArray(value);
  }

  function list(value) {
    return Array.isArray(value) ? value : [];
  }

  function num(value) {
    var n = Number(value);
    return Number.isFinite(n) ? n : 0;
  }

  function accountsSpec(endpoint) {
    return {
      url: ORIGIN + endpoint,
      method: 'GET',
      headers: { 'Accept': 'application/json' },
      body: null,
      query: {},
      authStrategy: 'same-origin-cookie',
      origin: ORIGIN,
      extract: '@'
    };
  }

  async function readAccountsJson(slug, ctx, endpoint, mapper) {
    if (!ctx || typeof ctx.executeBoundSpec !== 'function') {
      return fallback(slug, 'craigslist-execute-bound-spec-unavailable');
    }
    var res = await ctx.executeBoundSpec(accountsSpec(endpoint), ctx.tabId);
    if (!res || res.success !== true) {
      return fallback(slug, 'craigslist-accounts-read-failed');
    }
    if (res.redirected || res.status === 401 || res.status === 403 ||
        (typeof res.status === 'number' && res.status >= 400)) {
      return fallback(slug, 'craigslist-logged-out-or-http-error');
    }
    try {
      return { success: true, data: mapper(res.data) };
    } catch (_err) {
      return fallback(slug, 'craigslist-accounts-shape-mismatch');
    }
  }

  // Runs in the selected account page. Chat answers carry an access token, so every answer is projected here.
  async function readAccountInPage(request) {
    var kit = globalThis.FsbPageKit.open(request);
    var isObject = kit.isObject;
    var action = request.action;

    // The site keeps "userId:email" of the signed-in user in this cookie. The session cookie itself is HttpOnly.
    var login = kit.cookie('cl_login');
    if (!login) { return kit.failure('craigslist-signed-out', 'RECIPE_LOGGED_OUT'); }

    async function read(url) {
      var response = await kit.fetchJson(url + '?lang=en');
      if (!response.success) { return response; }
      if (kit.cookie('cl_login') !== login) { return kit.failure('craigslist-account-changed'); }
      var body = response.data;
      if (Array.isArray(body?.errors) && body.errors.length) { return kit.failure('craigslist-api-errors'); }
      if (!isObject(body?.data)) { return kit.failure('craigslist-api-data-missing'); }
      return { success: true, status: response.status, data: body.data };
    }

    function mismatch() { return kit.failure('craigslist-api-shape-mismatch'); }
    function text(value) { return value === undefined || value === null ? '' : String(value); }
    function isDigits(value) { return typeof value === 'string' && /^\d+$/.test(value); }

    // Chat and message IDs arrive as digit strings. One that a number cannot hold exactly stays a string.
    function numericId(value) { return Number.isSafeInteger(Number(value)) ? Number(value) : value; }

    function isMessage(message, chatId) {
      return isObject(message) && message.chatId === chatId && typeof message.type === 'string' && typeof message.content === 'string'
        && typeof message.timestamp === 'number' && Number.isFinite(new Date(message.timestamp * 1000).getTime());
    }
    function messageDate(message) { return new Date(message.timestamp * 1000).toISOString(); }
    // The content of an image message is only an internal image ID.
    function messageText(message) { return message.type === 'image' ? '[image]' : message.content.replace(/\r\n/g, '\n'); }

    function isChat(chat) {
      return isObject(chat) && isDigits(chat.chatId) && isDigits(String(chat.postingId)) && typeof chat.postingLabel === 'string'
        && typeof chat.posterHandle === 'string' && typeof chat.responderHandle === 'string'
        && ['poster', 'responder'].includes(chat.role) && Number.isInteger(chat.unreadCount)
        && (!chat.lastUserMessage || isMessage(chat.lastUserMessage, chat.chatId));
    }

    var answer = await read(request.url);
    if (!answer.success) { return answer; }
    var data = answer.data;

    if (action === 'get_current_user') {
      var account = /^([^:]+):(.+)$/.exec(login);
      if (!account || text(data.userEmail).toLowerCase() !== account[2].toLowerCase()) {
        return kit.failure('craigslist-account-mismatch');
      }
      answer.data = { userId: account[1], email: account[2], defaultAreaId: Number(data.defaultAreaId) || 0 };
      return answer;
    }

    if (action === 'list_renewable_postings') {
      if (!Array.isArray(data.ids) || !Array.isArray(data.uuids)
          || !data.ids.every(function(id) { return isDigits(String(id)); })
          || !data.uuids.every(function(uuid) { return typeof uuid === 'string' && !!uuid; })) { return mismatch(); }
      answer.data = { ids: data.ids.map(Number), uuids: data.uuids };
      return answer;
    }

    if (!Array.isArray(data.items)) { return mismatch(); }

    if (action === 'list_payment_cards') {
      if (!data.items.every(function(card) { return isObject(card) && !!card.id && !!card.card_number_last_four; })) { return mismatch(); }
      answer.data = {
        cards: data.items.map(function(card) {
          return {
            id: text(card.id),
            cardVendorName: text(card.card_vendor_name),
            cardNumberLastFour: text(card.card_number_last_four),
            cardExpireDate: text(card.card_expire_date),
            firstName: text(card.first_name),
            lastName: text(card.last_name),
            address: text(card.address),
            city: text(card.city),
            subnational: text(card.subnational),
            postalCode: text(card.postal_code),
            country: text(card.country),
            // The site sets is_default to 1 and tests both flags for truth.
            isDefault: !!card.is_default,
            isExpired: !!card.is_expired
          };
        }),
        canBulkPost: !!data.can_bulk_post
      };
      return answer;
    }

    if (!data.items.every(isChat)) { return mismatch(); }

    if (action === 'list_chat_conversations') {
      answer.data = {
        conversations: data.items.map(function(chat) {
          var last = chat.lastUserMessage;
          return {
            conversationId: numericId(chat.chatId),
            postingId: Number(chat.postingId),
            postingTitle: chat.postingLabel,
            otherPartyName: chat.role === 'poster' ? chat.responderHandle : chat.posterHandle,
            lastMessageDate: last ? messageDate(last) : '',
            lastMessagePreview: last ? messageText(last) : '',
            unreadCount: chat.unreadCount,
            // The site's script reads no archived flag from this answer. Hidden is the closest state it knows.
            isArchived: chat.hidden === true
          };
        }),
        postingCount: Number(data.postingCount) || 0
      };
      return answer;
    }

    // A message names only the role of its sender. The conversation says which role is the user's.
    var chatId = String(kit.args.conversation_id);
    var chat = data.items.find(function(item) { return item.chatId === chatId; });
    if (!chat) { return kit.failure('craigslist-conversation-not-found'); }
    answer = await read(request.url + '/' + chatId);
    if (answer.status === 404 || answer.status === 410) { return kit.failure('craigslist-conversation-not-found'); }
    if (!answer.success) { return answer; }
    var items = answer.data.items;
    var expired = answer.data.expiredMessages;
    if (!Array.isArray(items) || !items.every(function(message) { return isMessage(message, chatId)
        && isDigits(message.messageId) && ['poster', 'responder', 'system'].includes(message.role); })) { return mismatch(); }
    var names = { poster: chat.posterHandle, responder: chat.responderHandle, system: 'system' };
    answer.data = {
      // The other types are control entries, such as read receipts and reactions, which the site does not list.
      messages: items.filter(function(message) { return ['text', 'image', 'system'].includes(message.type); }).map(function(message) {
        return {
          messageId: numericId(message.messageId),
          conversationId: numericId(message.chatId),
          senderName: names[message.role],
          text: messageText(message),
          date: messageDate(message),
          isFromMe: message.role === chat.role
        };
      })
    };
    // The service deletes old messages and only says which ones are gone.
    if (Array.isArray(expired) && expired.length) { answer.data.expiredMessageCount = expired.length; }
    return answer;
  }

  function mapSavedSearchCount(raw) {
    var s = isObject(raw) ? raw : {};
    return {
      id: num(s.id),
      count: num(s.count)
    };
  }

  function guarded(slug, sideEffectClass, params, reason) {
    return {
      tier: 'T1a',
      origin: ORIGIN,
      sideEffectClass: sideEffectClass,
      params: params || EMPTY_PARAMS,
      async handle() {
        return fallback(slug, reason || ('unverified-' + slug.replace(/\./g, '-') + '-mutation'));
      }
    };
  }

  function accountRequest(url) {
    var target = new URL(url);
    return { method: 'GET', origin: target.origin, path: target.pathname, credentials: 'include', query: { lang: ['en'] } };
  }

  // The first URL is the route to read. A second one covers a resource below it.
  function accountRead(action, params, urls) {
    return {
      tier: 'T1a',
      origin: ORIGIN,
      sideEffectClass: 'read',
      params: params,
      boundRead: {
        requests: urls.map(accountRequest),
        execute: function(args, ctx) {
          return ctx.runInPage(readAccountInPage, { action: action, url: urls[0], args: args });
        }
      },
      handle: function(args, ctx) {
        return ctx.executeBoundPageRead({ origin: ctx.origin, namespace: 'craigslist', action: action, args: args || {} }, ctx.tabId);
      }
    };
  }

  var handlers = {
    'craigslist.get_current_user': accountRead('get_current_user', EMPTY_PARAMS, [WAPI_BASE + '/user/info']),
    'craigslist.get_saved_search_counts': {
      tier: 'T1a',
      origin: ORIGIN,
      sideEffectClass: 'read',
      params: EMPTY_PARAMS,
      async handle(_args, ctx) {
        return readAccountsJson('craigslist.get_saved_search_counts', ctx, '/savesearch/counts', function(data) {
          return { searches: list(data).map(mapSavedSearchCount) };
        });
      }
    },
    'craigslist.list_renewable_postings': accountRead('list_renewable_postings', EMPTY_PARAMS,
      [WAPI_BASE + '/postings/bulk-action/renew/list']),
    'craigslist.list_payment_cards': accountRead('list_payment_cards', EMPTY_PARAMS, [WAPI_BASE + '/user/billing/payment-cards']),
    'craigslist.list_chat_conversations': accountRead('list_chat_conversations', EMPTY_PARAMS, [CAPI_BASE + '/chat']),
    'craigslist.get_chat_messages': accountRead('get_chat_messages', CONVERSATION_PARAMS, [CAPI_BASE + '/chat', CAPI_BASE + '/chat/*']),
    'craigslist.renew_all_postings': guarded(
      'craigslist.renew_all_postings',
      'write',
      EMPTY_PARAMS,
      'unverified-craigslist-renew-all-postings-mutation'
    ),
    'craigslist.set_default_payment_card': guarded(
      'craigslist.set_default_payment_card',
      'write',
      CARD_ID_PARAMS,
      'unverified-craigslist-set-default-payment-card-mutation'
    ),
    'craigslist.delete_payment_card': guarded(
      'craigslist.delete_payment_card',
      'destructive',
      CARD_ID_PARAMS,
      'unverified-craigslist-delete-payment-card-mutation'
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
            service: SERVICE,
            sideEffectClass: handlers[slug].sideEffectClass,
            params: handlers[slug].params
          }
        });
      }
    }
  }

  global.FsbHandlerCraigslist = handlers;
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = handlers;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this);
