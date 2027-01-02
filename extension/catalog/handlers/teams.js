(function (global) {
  'use strict';

  /**
   * Microsoft Teams (personal accounts).
   *
   * Microsoft Graph has no chat routes for personal accounts, so the reads use the chat
   * service behind teams.live.com, as the web app does. The page exchanges its own
   * sign-in for a short-lived chat token, which never leaves the page. Writes stay
   * guarded because no live check has confirmed their requests.
   */

  var TEAMS_ORIGIN = 'https://teams.live.com';
  var TEAMS_SERVICE = 'teams.live.com';
  var FALLBACK_CODE = 'RECIPE_DOM_FALLBACK_PENDING';

  function schema(properties, required) {
    var out = {
      type: 'object',
      properties: properties || {},
      additionalProperties: false
    };
    if (required && required.length) { out.required = required; }
    return out;
  }

  var STRING = { type: 'string' };
  var STRING_ID = { type: 'string', minLength: 1 };
  var EMPTY_PARAMS = schema({}, []);
  var PAGE_SIZE_50 = { type: 'integer', minimum: 1, maximum: 50 };
  var PAGE_SIZE_200 = { type: 'integer', minimum: 1, maximum: 200 };
  var CONVERSATION_PARAMS = schema({ conversation_id: STRING_ID }, ['conversation_id']);
  var LIST_CONVERSATIONS_PARAMS = schema({ page_size: PAGE_SIZE_50 }, []);
  var READ_MESSAGES_PARAMS = schema({
    conversation_id: STRING_ID,
    page_size: PAGE_SIZE_200
  }, ['conversation_id']);
  var CREATE_CHAT_PARAMS = schema({
    members: { type: 'array', minItems: 1, items: STRING_ID },
    topic: STRING
  }, ['members']);
  var MESSAGE_PARAMS = schema({
    conversation_id: STRING_ID,
    message_id: STRING_ID
  }, ['conversation_id', 'message_id']);
  var EDIT_MESSAGE_PARAMS = schema({
    conversation_id: STRING_ID,
    message_id: STRING_ID,
    text: STRING_ID
  }, ['conversation_id', 'message_id', 'text']);
  var MEMBER_PARAMS = schema({
    conversation_id: STRING_ID,
    user: STRING_ID
  }, ['conversation_id', 'user']);
  var SEND_MESSAGE_PARAMS = schema({
    conversation_id: STRING_ID,
    text: STRING_ID
  }, ['conversation_id', 'text']);
  var TOPIC_PARAMS = schema({
    conversation_id: STRING_ID,
    topic: STRING_ID
  }, ['conversation_id', 'topic']);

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
      reason: reason,
      fellBackToDom: true
    });
  }

  async function readTeamsInPage(request) {
    const kit = globalThis.FsbPageKit.open(request);
    const args = request.args;
    const chatService = '/api/chatsvc/consumer/v1/';
    const conversationId = args.conversation_id;
    const pageSize = args.page_size || 20;

    function text(value) { return typeof value === 'string' ? value : ''; }

    function hasIds(items) {
      return Array.isArray(items) && items.every(function (item) { return kit.isObject(item) && text(item.id); });
    }

    // Thread and message properties hold epoch milliseconds, composetime an ISO date.
    function isoTime(value) {
      const date = new Date(/^\d+$/.test(value) ? Number(value) : value || NaN);
      return Number.isNaN(date.getTime()) ? '' : date.toISOString();
    }

    function mapConversation(id, properties) {
      return {
        id: id,
        topic: text(properties.topic),
        title: text(properties.topic),
        chat_type: text(properties.threadType),
        created_at: isoTime(properties.createdat)
      };
    }

    function mapMessage(message) {
      const properties = message.properties || {};
      return {
        id: message.id,
        created_at: isoTime(message.composetime),
        last_modified_at: isoTime(properties.edittime),
        deleted_at: isoTime(properties.deletetime),
        from: {
          user_id: text(message.from).split('/contacts/').pop(),
          display_name: text(message.imdisplayname)
        },
        importance: text(properties.importance),
        subject: text(properties.subject),
        body_type: message.messagetype === 'Text' ? 'text' : 'html',
        body: text(message.content)
      };
    }

    // A reply's ID ends in ";messageid=<first message>". As in the web app, the link stands in for a missing ID.
    function conversationOf(message) {
      const link = text(message.conversationLink).split('/').pop();
      return (text(message.conversationid) || decodeURIComponent(link)).split(';')[0];
    }

    // All tabs share the active account, so another tab may have switched it while this one still
    // shows the old account. A sign-in hint in the URL is the only account that this page names.
    function namesOtherAccount(email) {
      return Array.from(new URL(location.href).searchParams).some(function (entry) {
        // The web app does not escape the address in its links, so a plus sign reads as a space.
        const hint = entry[1].replace(/ /g, '+').toLowerCase();
        return /^login_?hint$/i.test(entry[0]) && hint && hint !== email.toLowerCase();
      });
    }

    // A remote setting decides which of two exchanges the web app uses, and it caches the
    // Microsoft token of that one only.
    async function chatSession() {
      let version = 'v2.0';
      let session = await kit.microsoftToken({ resource: 'https://auth.fl.teams.microsoft.com', anyScope: ['teams.auth.readwrite'] });
      if (session.reason === 'microsoft-token-missing') {
        version = 'v1.0';
        session = await kit.microsoftToken({ resource: 'service::api.fl.spaces.skype.com', anyScope: ['MBI_SSL'] });
      }
      if (!session.success) { return session; }
      const username = session.account.username;
      if (username && namesOtherAccount(username)) { return kit.failure('teams-account-mismatch'); }
      const response = await kit.fetchJson('/api/auth/' + version + '/authz/consumer', { method: 'POST', headers: {
        // The older token is not a JWT, and the web app escapes it for the header.
        Authorization: 'Bearer ' + (version === 'v1.0' ? encodeURI(session.token) : session.token),
        'ms-teams-authz-type': 'TokenRefresh'
      } });
      if (!response.success) { return response; }
      const issued = response.data && (response.data.skypeToken || response.data.tokens);
      const token = text(issued && (issued.skypeToken || issued.skypetoken));
      if (!token) { return kit.failure('teams-chat-token-missing'); }
      // Without a username in the sign-in, the exchange is the first to name the account.
      const email = username || text(issued.signinname);
      return namesOtherAccount(email) ? kit.failure('teams-account-mismatch')
        : { success: true, status: response.status, token: token, email: email };
    }

    // The router retires a capability on 410, so a missing conversation needs its own failure.
    async function chatGet(session, path) {
      const response = await kit.fetchJson(chatService + path, { headers: {
        Authentication: 'skypetoken=' + session.token, 'ms-ic3-product': 'tfl', 'ms-ic3-additional-product': 'Sfl'
      } });
      return conversationId && (response.status === 404 || response.status === 410)
        ? kit.failure('teams-conversation-not-found') : response;
    }

    async function chatThread(session) {
      const response = await chatGet(session, 'threads/' + encodeURIComponent(conversationId) + '?view=msnp24Equivalent');
      const thread = response.data;
      return !response.success || (kit.isObject(thread) && thread.id === conversationId && kit.isObject(thread.properties) && hasIds(thread.members))
        ? response : kit.failure('teams-response-shape');
    }

    // Conversation IDs look like 19:<name>@thread.v2 or 48:notes.
    if (conversationId !== undefined && !/^\d+:\S+$/.test(conversationId)) {
      return kit.failure('invalid-teams-conversation-id', 'RECIPE_SCHEMA_INVALID');
    }
    const session = await chatSession();
    if (!session.success) { return session; }
    const claims = kit.jwtClaims(session.token) || {};
    if (request.action === 'get_current_user') {
      if (!text(claims.skypeid)) { return kit.failure('teams-user-id-missing'); }
      // The name and the address are empty when Teams does not state them; the ID never is.
      return { success: true, status: session.status, data: { user: {
        id: '8:' + claims.skypeid, display_name: text(claims.display_name), mail: session.email
      } } };
    }

    if (request.action === 'get_conversation_details') {
      const response = await chatThread(session);
      if (!response.success) { return response; }
      const thread = response.data;
      return { success: true, status: response.status, data: {
        conversation: Object.assign(mapConversation(thread.id, thread.properties), { creator: text(thread.properties.creator) }),
        members: thread.members.map(function (member) {
          return { user_id: member.id, display_name: text(member.friendlyName), roles: member.role ? [member.role] : [] };
        })
      } };
    }

    const list = request.action === 'list_conversations' ? 'conversations' : 'messages';
    // Teams keeps the messages of a one-to-one chat from Skype under the other person's ID.
    let source = conversationId;
    if (list === 'messages' && conversationId.endsWith('@oneToOne.skype')) {
      const response = await chatThread(session);
      if (!response.success) { return response; }
      const members = response.data.members;
      const others = members.filter(function (member) { return member.id !== '8:' + claims.skypeid; });
      if (members.length !== 2 || others.length !== 1) { return kit.failure('teams-counterpart-missing'); }
      source = others[0].id;
    }
    const paging = '&pageSize=' + pageSize + '&startTime=1';
    const response = await chatGet(session, list === 'conversations'
      ? 'users/ME/conversations?view=msnp24Equivalent' + paging + '&targetType=' + encodeURIComponent('Thread|Passport')
      : 'users/ME/conversations/' + encodeURIComponent(source) + '/messages?view=msnp24Equivalent'
        // As in the web app, only chats and Teams' own conversations are asked for message properties.
        + (/^(?:19|48):/.test(source) ? '|supportsMessageProperties' : '') + paging);
    if (!response.success) { return response; }
    const items = response.data && response.data[list];
    if (!hasIds(items)) {
      return kit.failure('teams-response-shape');
    }
    // Skipped items count towards the page size, so a short page can still have older ones.
    const hasMore = !!(response.data._metadata && response.data._metadata.backwardLink);

    if (list === 'conversations') {
      // Teams keeps notifications, mentions and call logs in conversations of their own.
      const conversations = items.filter(function (item) {
        return !item.id.startsWith('48:') || item.id === '48:notes';
      }).map(function (item) {
        return Object.assign(mapConversation(item.id, item.threadProperties || {}), {
          last_updated_at: isoTime(item.lastMessage && item.lastMessage.composetime)
        });
      });
      return { success: true, status: response.status, data: {
        conversations: conversations, chats: conversations, count: conversations.length, has_more: hasMore
      } };
    }

    const names = [source, conversationId.split(';')[0]];
    if (!items.every(function (item) { return names.includes(conversationOf(item)); })) {
      return kit.failure('teams-conversation-mismatch');
    }
    // The rest are joins, calls and other events, whose content is markup for the web app.
    const messages = items.filter(function (item) { return /^(?:Text$|RichText)/.test(item.messagetype); }).map(mapMessage);
    return { success: true, status: response.status, data: { messages: messages, count: messages.length, has_more: hasMore } };
  }

  function readHandler(action, params, paths) {
    var requests = ['v2.0', 'v1.0'].map(function (version) {
      return { method: 'POST', origin: TEAMS_ORIGIN, path: '/api/auth/' + version + '/authz/consumer',
        purpose: 'Exchanges the sign-in of the page for a short-lived chat token; changes no chat data.' };
    }).concat((paths || []).map(function (path) {
      return { method: 'GET', origin: TEAMS_ORIGIN, path: '/api/chatsvc/consumer/v1/' + path };
    }));
    return {
      tier: 'T1a',
      origin: TEAMS_ORIGIN,
      sideEffectClass: 'read',
      params: params,
      boundRead: {
        requests: requests,
        execute: function (args, ctx) { return ctx.runInPage(readTeamsInPage, { action: action, args: args }); }
      },
      handle: function (args, ctx) {
        return ctx.executeBoundPageRead({ origin: ctx.origin, namespace: 'teams', action: action, args: args || {} }, ctx.tabId);
      }
    };
  }

  function guarded(slug, sideEffectClass, params, reason) {
    return {
      tier: 'T1a',
      origin: TEAMS_ORIGIN,
      sideEffectClass: sideEffectClass,
      params: params,
      async handle() {
        return fallback(slug, reason || 'unverified-teams-mutation');
      }
    };
  }

  var handlers = {
    'teams.get_current_user': readHandler('get_current_user', EMPTY_PARAMS),
    'teams.list_conversations': readHandler('list_conversations', LIST_CONVERSATIONS_PARAMS, ['users/ME/conversations']),
    'teams.get_conversation_details': readHandler('get_conversation_details', CONVERSATION_PARAMS, ['threads/*']),
    'teams.read_messages': readHandler('read_messages', READ_MESSAGES_PARAMS, ['threads/*', 'users/ME/conversations/*/messages']),

    'teams.create_chat': guarded('teams.create_chat', 'write', CREATE_CHAT_PARAMS),
    'teams.delete_message': guarded('teams.delete_message', 'destructive', MESSAGE_PARAMS),
    'teams.edit_message': guarded('teams.edit_message', 'write', EDIT_MESSAGE_PARAMS),
    'teams.invite_to_channel': guarded('teams.invite_to_channel', 'write', MEMBER_PARAMS),
    'teams.remove_member': guarded('teams.remove_member', 'destructive', MEMBER_PARAMS),
    'teams.send_message': guarded('teams.send_message', 'write', SEND_MESSAGE_PARAMS),
    'teams.set_channel_topic': guarded('teams.set_channel_topic', 'write', TOPIC_PARAMS)
  };

  if (global.FsbCapabilityCatalog && typeof global.FsbCapabilityCatalog.registerHandler === 'function') {
    for (var slug in handlers) {
      if (Object.prototype.hasOwnProperty.call(handlers, slug)) {
        global.FsbCapabilityCatalog.registerHandler(slug, {
          tier: 'T1a',
          handler: handlers[slug],
          origin: TEAMS_ORIGIN,
          params: handlers[slug].params,
          descriptor: {
            slug: slug,
            service: TEAMS_SERVICE,
            sideEffectClass: handlers[slug].sideEffectClass,
            params: handlers[slug].params
          }
        });
      }
    }
  }

  global.FsbHandlerTeams = handlers;

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = handlers;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this);
