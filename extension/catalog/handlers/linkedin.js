(function (global) {
  'use strict';

  /**
   * LinkedIn reads through Voyager, the API of LinkedIn's own web client.
   *
   * The selected page sends every request with its session cookies. LinkedIn does not
   * document Voyager. Its web client also marks conversations as read with a GET to the
   * messaging route, so each read names the exact queries that it may send.
   * Sending a message stays guarded until its request body is confirmed.
   */

  var ORIGIN = 'https://www.linkedin.com';
  var SERVICE = 'linkedin.com';
  var VOYAGER = '/voyager/api';
  var MESSAGING = '/voyagerMessagingGraphQL/graphql';

  // Reviewed versions of each query, in the order in which a read tries them.
  var VERSIONS = {
    get_user_profile: [
      'com.linkedin.voyager.dash.deco.identity.profile.WebTopCardCore-18',
      'com.linkedin.voyager.dash.deco.identity.profile.WebTopCardCore-19'
    ],
    list_conversations: [
      'messengerConversations.0d5e6781bbee71c3e51c8843c6519f48',
      'messengerConversations.05bbed349f58585b3270fc478e2fc81c'
    ],
    get_conversation_messages: [
      'messengerMessages.5846eeb71c981f11e0134cb6626cc314',
      'messengerMessages.b88ffdf26effae7a346a4df9ee0e764c'
    ],
    get_mailbox_counts: ['messengerMailboxCounts.fc528a5a81a76dff212a4a3d2d48e84b']
  };

  var EMPTY_PARAMS = schema({}, []);
  var PROFILE_PARAMS = schema({
    public_identifier: {
      type: 'string',
      minLength: 1,
      description: 'Public profile identifier from linkedin.com/in/<public_identifier>'
    }
  }, ['public_identifier']);
  var CONVERSATION_PARAMS = schema({
    conversation_urn: {
      type: 'string',
      minLength: 1,
      description: 'LinkedIn conversation URN'
    }
  }, ['conversation_urn']);
  var SEND_MESSAGE_PARAMS = schema({
    conversation_urn: {
      type: 'string',
      minLength: 1,
      description: 'LinkedIn conversation URN'
    },
    text: {
      type: 'string',
      minLength: 1,
      description: 'Message text to send'
    }
  }, ['conversation_urn', 'text']);

  function schema(properties, required) {
    var out = {
      type: 'object',
      properties: properties || {},
      additionalProperties: false
    };
    if (required && required.length) { out.required = required; }
    return out;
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

  // Runs in the selected tab, so it cannot use anything declared outside it.
  async function readInPage(request) {
    var kit = FsbPageKit.open(request);
    var identifier = kit.args.public_identifier;
    var conversation = kit.args.conversation_urn;
    // An ID that names no conversation reads back as an empty one, so an encoded ID must stop here.
    var conversationParts = /^urn:li:msg_conversation:\((urn:li:fsd_profile:[\w-]+),([\w=+\/-]+)\)$/.exec(conversation);
    if (request.action === 'get_conversation_messages' && !conversationParts) {
      return kit.failure('linkedin-conversation-urn-invalid', 'RECIPE_SCHEMA_INVALID');
    }
    if (request.action === 'get_user_profile') {
      // A name copied from the address bar can be percent-encoded.
      try { identifier = decodeURIComponent(identifier); } catch (_err) { identifier = ''; }
      if (!/^[^\s\/?#\\%]+$/.test(identifier)) {
        return kit.failure('linkedin-public-identifier-invalid', 'RECIPE_SCHEMA_INVALID');
      }
    }

    // LinkedIn expects the JSESSIONID cookie, without its quotes, in the csrf-token header.
    var csrf = kit.cookie('JSESSIONID').replace(/"/g, '');
    if (!csrf) { return signedOut(); }

    if (request.action === 'get_user_profile') { return readProfile(); }
    var member = await readMember();
    if (!member.success) { return member; }
    if (request.action === 'get_current_user') { return done({ user: mapCurrentUser(member.data) }); }
    if (request.action === 'list_conversations') { return readConversations(); }
    if (request.action === 'get_mailbox_counts') { return readCounts(); }
    return readMessages();

    function done(data) {
      return { success: true, status: 200, data: data };
    }

    function signedOut() {
      return kit.failure('linkedin-signed-out', 'RECIPE_LOGGED_OUT');
    }

    function str(value) {
      return value === undefined || value === null ? '' : String(value);
    }

    function num(value) {
      return Number.isFinite(Number(value)) ? Number(value) : 0;
    }

    // Rest.li reserves parentheses, which encodeURIComponent leaves as they are.
    function encode(value) {
      return encodeURIComponent(value).replace(/\(/g, '%28').replace(/\)/g, '%29');
    }

    function get(path, headers) {
      return kit.fetchJson('/voyager/api' + path, {
        headers: Object.assign({ 'csrf-token': csrf, 'x-restli-protocol-version': '2.0.0' }, headers)
      });
    }

    function getRest(path) {
      return get(path, { Accept: 'application/json', 'x-li-lang': 'en_US' });
    }

    // LinkedIn answers 400, 404, 410 or 500 for a version that it no longer serves.
    async function getServedVersion(send, refused) {
      for (var version of request.versions) {
        var result = await send(version);
        if (![400, 404, 410, 500].includes(result.status)) { return result; }
      }
      return kit.failure(refused);
    }

    async function readMember() {
      var me = await getRest('/me');
      if (me.status === 401 || me.status === 403) { return signedOut(); }
      if (!me.success) { return me; }
      var mini = kit.isObject(me.data) && kit.isObject(me.data.miniProfile) ? me.data.miniProfile : {};
      if (!/^urn:li:fsd_profile:[\w-]+$/.test(mini.dashEntityUrn)) { return kit.failure('linkedin-member-missing'); }
      var shown = shownMemberId();
      if (shown && 'urn:li:fsd_profile:' + shown !== mini.dashEntityUrn) { return kit.failure('linkedin-account-mismatch'); }
      return { success: true, urn: mini.dashEntityUrn, data: me.data };
    }

    // Some pages embed the answer to their own /me request. LinkedIn has one session per browser, so another
    // member there means that the session changed after this page was loaded. Without that answer this returns ''.
    function shownMemberId() {
      var requests = Array.from(document.querySelectorAll('code'))
        .filter(function (code) { return code.id.startsWith('datalet-'); })
        .map(function (code) { return kit.parseJson(code.textContent); });
      var me = requests.find(function (item) { return kit.isObject(item) && item.request === '/voyager/api/me'; });
      var body = me && document.getElementById(me.body);
      var data = body && (kit.parseJson(body.textContent) || {}).data || {};
      return str(data['*miniProfile'] || (data.miniProfile && data.miniProfile.entityUrn)).split(':').pop();
    }

    // Returns the rows of one messaging query.
    async function readMessaging(variable, urn, field, refused) {
      // LinkedIn's own page sends the "=" at the end of a conversation ID as it is. One client got a 400 for "%3D".
      var variables = '(' + variable + ':' + encode(urn).replace(/%3D/g, '=') + ')';
      var result = await getServedVersion(function (queryId) {
        return get('/voyagerMessagingGraphQL/graphql?queryId=' + queryId + '&variables=' + variables, { Accept: 'application/graphql' });
      }, refused);
      if (!result.success) { return result; }
      var body = kit.isObject(result.data) ? result.data : {};
      var rows = kit.isObject(body.data) && kit.isObject(body.data[field]) ? body.data[field].elements : null;
      if ((Array.isArray(body.errors) && body.errors.length) || !Array.isArray(rows) || !rows.every(kit.isObject)) {
        return kit.failure('linkedin-messaging-shape-mismatch');
      }
      return { success: true, rows: rows };
    }

    async function readConversations() {
      var result = await readMessaging('mailboxUrn', member.urn, 'messengerConversationsBySyncToken',
        'linkedin-conversations-unavailable');
      if (!result.success) { return result; }
      if (!result.rows.every(function (row) { return str(row.entityUrn).startsWith('urn:li:msg_conversation:(' + member.urn + ','); })) {
        return kit.failure('linkedin-conversation-mismatch');
      }
      // LinkedIn returns the 20 newest conversations, and no cursor.
      return done({ conversations: result.rows.map(mapConversation), may_have_more: result.rows.length >= 20 });
    }

    async function readMessages() {
      if (conversationParts[1] !== member.urn) { return kit.failure('linkedin-conversation-of-another-member'); }
      var result = await readMessaging('conversationUrn', conversation, 'messengerMessagesBySyncToken',
        'linkedin-messages-unavailable');
      if (!result.success) { return result; }
      if (!result.rows.every(function (row) {
        return str(row.entityUrn).startsWith('urn:li:msg_message:(' + member.urn + ',')
          && (row.conversation ? row.conversation.entityUrn === conversation
            : row.backendConversationUrn === 'urn:li:messagingThread:' + conversationParts[2]);
      })) {
        return kit.failure('linkedin-message-mismatch');
      }
      // LinkedIn returns the 20 newest messages, and no cursor.
      return done({ messages: result.rows.map(mapMessage), may_have_more: result.rows.length >= 20 });
    }

    async function readCounts() {
      var result = await readMessaging('mailboxUrn', member.urn, 'messengerMailboxCountsByMailbox',
        'linkedin-mailbox-counts-unavailable');
      if (!result.success) { return result; }
      if (!result.rows.every(function (row) { return row.category && Number.isInteger(row.unreadConversationCount); })) {
        return kit.failure('linkedin-mailbox-count-shape-mismatch');
      }
      return done({ counts: result.rows.map(function (row) {
        return { category: str(row.category), unread_count: row.unreadConversationCount };
      }) });
    }

    async function readProfile() {
      var result = await getServedVersion(function (decorationId) {
        return getRest('/identity/dash/profiles?q=memberIdentity&memberIdentity=' + encode(identifier) + '&decorationId=' + decorationId);
      }, 'linkedin-profile-unavailable');
      if (result.status === 403) {
        // LinkedIn answers 403 for a profile it does not show and also for a lost session.
        var viewer = await readMember();
        return viewer.success ? kit.failure('linkedin-profile-unavailable') : viewer;
      }
      if (!result.success) { return result; }
      var elements = kit.isObject(result.data) ? result.data.elements : null;
      if (!Array.isArray(elements)) { return kit.failure('linkedin-profile-shape-mismatch'); }
      if (!elements.length) { return kit.failure('linkedin-profile-not-found'); }
      var profile = kit.isObject(elements[0]) ? elements[0] : {};
      if (elements.length > 1 || (str(profile.publicIdentifier).toLowerCase() !== identifier.toLowerCase()
          && profile.entityUrn !== 'urn:li:fsd_profile:' + identifier)) {
        return kit.failure('linkedin-profile-mismatch');
      }
      return done({ profile: mapProfile(profile) });
    }

    function vectorUrl(vector) {
      if (!kit.isObject(vector) || !Array.isArray(vector.artifacts)) { return ''; }
      var largest = vector.artifacts.slice().sort(function (a, b) { return num(b.width) - num(a.width); })[0];
      return vector.rootUrl && largest ? vector.rootUrl + str(largest.fileIdentifyingUrlPathSegment) : '';
    }

    function mapCurrentUser(data) {
      var mini = data.miniProfile;
      return {
        plain_id: num(data.plainId),
        first_name: str(mini.firstName),
        last_name: str(mini.lastName),
        occupation: str(mini.occupation),
        public_identifier: str(mini.publicIdentifier),
        profile_urn: mini.dashEntityUrn,
        profile_picture_url: vectorUrl(mini.picture && mini.picture['com.linkedin.common.VectorImage']),
        is_premium: data.premiumSubscriber === true
      };
    }

    function mapProfile(profile) {
      var image = profile.profilePicture && profile.profilePicture.displayImageReference;
      var geo = (profile.geoLocation && profile.geoLocation.geo) || {};
      return {
        first_name: str(profile.firstName),
        last_name: str(profile.lastName),
        headline: str(profile.headline),
        public_identifier: str(profile.publicIdentifier),
        profile_urn: str(profile.entityUrn),
        profile_picture_url: vectorUrl(image && image.vectorImage),
        location: str(geo.defaultLocalizedNameWithoutCountryName),
        country: str(geo.country && geo.country.defaultLocalizedName),
        is_premium: profile.premium === true,
        is_influencer: profile.influencer === true,
        is_creator: profile.creator === true
      };
    }

    function textOf(value) {
      return str(value && value.text);
    }

    // A participant is a member, a page, an advertiser or an assistant.
    function mapParticipant(participant) {
      var type = (participant && participant.participantType) || {};
      var person = type.member;
      var other = type.organization || type.custom || type.agent || {};
      return {
        name: person ? (textOf(person.firstName) + ' ' + textOf(person.lastName)).trim() : textOf(other.name),
        profile_urn: str(participant && participant.hostIdentityUrn),
        profile_picture_url: vectorUrl(person ? person.profilePicture : other.logo || other.image || other.profilePicture)
      };
    }

    function mapConversation(row) {
      var participants = (row.conversationParticipants || []).map(mapParticipant);
      var others = participants.filter(function (item) { return item.profile_urn !== member.urn; });
      var last = (row.messages && row.messages.elements && row.messages.elements[0]) || {};
      return {
        conversation_urn: row.entityUrn,
        // Only a named group has a title of its own.
        title: str(row.title) || (others.length ? others : participants).map(function (item) { return item.name; })
          .filter(Boolean).join(', '),
        last_message_text: textOf(last.body),
        last_message_at: num(last.deliveredAt || row.lastActivityAt),
        is_read: row.read === true,
        notification_status: str(row.notificationStatus),
        participants: participants
      };
    }

    function mapMessage(row) {
      var sender = mapParticipant(row.sender);
      return {
        message_urn: row.entityUrn,
        text: textOf(row.body),
        sender_name: sender.name,
        sender_profile_urn: sender.profile_urn,
        delivered_at: num(row.deliveredAt),
        subject: str(row.subject)
      };
    }
  }

  function pageRead(action, params, path, query) {
    var requests = [{ method: 'GET', origin: ORIGIN, path: VOYAGER + '/me' }];
    if (path) { requests.push({ method: 'GET', origin: ORIGIN, path: VOYAGER + path, query: query }); }
    return {
      tier: 'T1a',
      origin: ORIGIN,
      sideEffectClass: 'read',
      params: params,
      boundRead: {
        requests: requests,
        execute: function (args, ctx) {
          return ctx.runInPage(readInPage, { args: args, action: action, versions: VERSIONS[action] });
        }
      },
      handle: function (args, ctx) {
        return ctx.executeBoundPageRead({ origin: ctx.origin, namespace: 'linkedin', action: action, args: args || {} }, ctx.tabId);
      }
    };
  }

  function guarded(slug, params) {
    return {
      tier: 'T1a',
      origin: ORIGIN,
      sideEffectClass: 'write',
      params: params,
      async handle() {
        return fallback(slug, 'unverified-linkedin-send-message-mutation');
      }
    };
  }

  var handlers = {
    'linkedin.get_current_user': pageRead('get_current_user', EMPTY_PARAMS),
    'linkedin.get_user_profile': pageRead('get_user_profile', PROFILE_PARAMS, '/identity/dash/profiles',
      { q: ['memberIdentity'], decorationId: VERSIONS.get_user_profile }),
    'linkedin.list_conversations': pageRead('list_conversations', EMPTY_PARAMS, MESSAGING,
      { queryId: VERSIONS.list_conversations }),
    'linkedin.get_conversation_messages': pageRead('get_conversation_messages', CONVERSATION_PARAMS, MESSAGING,
      { queryId: VERSIONS.get_conversation_messages }),
    'linkedin.get_mailbox_counts': pageRead('get_mailbox_counts', EMPTY_PARAMS, MESSAGING,
      { queryId: VERSIONS.get_mailbox_counts }),
    'linkedin.send_message': guarded('linkedin.send_message', SEND_MESSAGE_PARAMS)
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

  global.FsbHandlerLinkedin = handlers;

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = handlers;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this);
