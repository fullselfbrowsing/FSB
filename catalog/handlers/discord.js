(function (global) {
  'use strict';

  /**
   * Discord same-origin API read head.
   *
   * Discord's web client keeps its session token in a module of the page's webpack
   * cache. Each read sends one kind of GET to https://discord.com/api/v9 through the
   * bound fetch primitive, whose Discord auth source reads the token inside the page
   * and never returns it to the service worker. The token is the one the open tab
   * uses, so a read runs as the account that the tab shows. Mutations stay guarded
   * until their method, path, body and auth carrier are confirmed live.
   */

  var ORIGIN = 'https://discord.com';
  var SERVICE = 'discord.com';
  var API_PATH = '/api/v9';
  var SEARCH_MAX_OFFSET = 9975;
  var SEARCH_MAX_CONTENT = 1024;
  // A channel holds at most 250 pins, and the last page can be empty.
  var PIN_PAGE_SIZE = 50;
  var MAX_PIN_PAGES = 6;

  var STRING_ID = { type: 'string', minLength: 1 };
  var STRING = { type: 'string' };
  var BOOLEAN = { type: 'boolean' };
  var INTEGER = { type: 'integer', minimum: -9007199254740991, maximum: 9007199254740991 };
  var LIMIT_25 = { type: 'integer', minimum: 1, maximum: 25 };
  var LIMIT_100 = { type: 'integer', minimum: 1, maximum: 100 };
  var LIMIT_200 = { type: 'integer', minimum: 1, maximum: 200 };
  var LIMIT_1000 = { type: 'integer', minimum: 1, maximum: 1000 };
  var EMPTY_PARAMS = schema({}, []);

  var CHANNEL_PARAMS = schema({ channel: STRING_ID }, ['channel']);
  var GUILD_PARAMS = schema({ guild_id: STRING_ID }, ['guild_id']);
  var MESSAGE_PARAMS = schema({ channel: STRING_ID, message_id: STRING_ID }, ['channel', 'message_id']);
  var REACTION_PARAMS = schema({ channel: STRING_ID, message_id: STRING_ID, emoji: STRING_ID }, ['channel', 'message_id', 'emoji']);
  var USER_PROFILE_PARAMS = schema({ user_id: STRING_ID }, ['user_id']);
  var LIST_GUILDS_PARAMS = schema({ limit: LIMIT_200, before: STRING, after: STRING }, []);
  var LIST_MEMBERS_PARAMS = schema({ guild_id: STRING_ID, limit: LIMIT_1000, after: STRING }, ['guild_id']);
  var READ_MESSAGES_PARAMS = schema({
    channel: STRING_ID,
    limit: LIMIT_100,
    before: STRING,
    after: STRING,
    around: STRING
  }, ['channel']);
  var READ_THREAD_PARAMS = schema({
    thread_id: STRING_ID,
    limit: LIMIT_100,
    before: STRING,
    after: STRING
  }, ['thread_id']);
  var SEARCH_MESSAGES_PARAMS = schema({
    guild_id: STRING_ID,
    content: STRING,
    author_id: STRING,
    channel_id: STRING,
    has: STRING,
    limit: LIMIT_25,
    offset: INTEGER
  }, ['guild_id']);

  var CREATE_CHANNEL_PARAMS = schema({
    guild_id: STRING_ID,
    name: STRING_ID,
    type: INTEGER,
    topic: STRING,
    parent_id: STRING,
    nsfw: BOOLEAN
  }, ['guild_id', 'name']);
  var CREATE_THREAD_PARAMS = schema({
    channel: STRING_ID,
    name: STRING_ID,
    message_id: STRING,
    auto_archive_duration: INTEGER
  }, ['channel', 'name']);
  var EDIT_CHANNEL_PARAMS = schema({
    channel: STRING_ID,
    name: STRING,
    topic: STRING,
    nsfw: BOOLEAN,
    parent_id: STRING
  }, ['channel']);
  var EDIT_MESSAGE_PARAMS = schema({
    channel: STRING_ID,
    message_id: STRING_ID,
    content: STRING_ID
  }, ['channel', 'message_id', 'content']);
  var OPEN_DM_PARAMS = schema({
    recipient_ids: { type: 'array', minItems: 1, items: STRING }
  }, ['recipient_ids']);
  var SEND_MESSAGE_PARAMS = schema({
    channel: STRING_ID,
    content: STRING_ID,
    reply_to: STRING
  }, ['channel', 'content']);
  var UPLOAD_FILE_PARAMS = schema({
    channel: STRING_ID,
    content: STRING_ID,
    filename: STRING_ID,
    is_base64: BOOLEAN,
    initial_comment: STRING
  }, ['channel', 'content', 'filename']);

  // The fields that Discord documents for each object. The API also sends internal ones,
  // such as the phone number of the signed-in user.
  var USER_FIELDS = names('id username discriminator global_name avatar bot system mfa_enabled banner accent_color bio '
    + 'locale verified email flags premium_type public_flags avatar_decoration_data collectibles primary_guild');
  var GUILD_FIELDS = names('id name icon splash discovery_splash owner owner_id permissions region afk_channel_id afk_timeout '
    + 'widget_enabled widget_channel_id verification_level default_message_notifications explicit_content_filter roles emojis '
    + 'features mfa_level application_id system_channel_id system_channel_flags rules_channel_id max_presences max_members '
    + 'vanity_url_code description banner premium_tier premium_subscription_count preferred_locale public_updates_channel_id '
    + 'max_video_channel_users max_stage_video_channel_users approximate_member_count approximate_presence_count '
    + 'welcome_screen nsfw_level stickers premium_progress_bar_enabled safety_alerts_channel_id incidents_data');
  var ROLE_FIELDS = names('id name color colors hoist icon unicode_emoji position permissions managed mentionable tags flags');
  var CHANNEL_FIELDS = names('id type guild_id position permission_overwrites name topic nsfw last_message_id bitrate user_limit '
    + 'rate_limit_per_user recipients icon owner_id application_id managed parent_id last_pin_timestamp rtc_region '
    + 'video_quality_mode message_count member_count thread_metadata member default_auto_archive_duration permissions flags '
    + 'total_message_sent available_tags applied_tags default_reaction_emoji default_thread_rate_limit_per_user '
    + 'default_sort_order default_forum_layout');
  var MESSAGE_FIELDS = names('id channel_id author content timestamp edited_timestamp tts mention_everyone mentions mention_roles '
    + 'mention_channels attachments embeds reactions pinned webhook_id type activity application application_id flags '
    + 'message_reference message_snapshots referenced_message interaction_metadata interaction thread components sticker_items '
    + 'position role_subscription_data resolved poll call');
  var SEARCH_FIELDS = names('total_results messages doing_deep_historical_index documents_indexed threads members');

  function names(text) { return text.split(' '); }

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
      reason: reason || 'discord-api-auth-or-rot',
      fellBackToDom: true
    });
  }

  function encodeSegment(value) {
    return encodeURIComponent(String(value));
  }

  function valueOrDefault(value, fallbackValue) {
    return value === undefined || value === null ? fallbackValue : value;
  }

  function buildQuery(pairs) {
    var parts = [];
    for (var i = 0; i < pairs.length; i++) {
      var key = pairs[i][0];
      var value = pairs[i][1];
      if (value === undefined || value === null || value === '') { continue; }
      parts.push(encodeURIComponent(key) + '=' + encodeURIComponent(String(value)));
    }
    return parts.length ? ('?' + parts.join('&')) : '';
  }

  function buildGetSpec(endpoint, pairs) {
    return {
      url: ORIGIN + API_PATH + endpoint + buildQuery(pairs || []),
      method: 'GET',
      headers: { 'Accept': 'application/json' },
      body: null,
      query: {},
      authStrategy: 'same-origin-cookie',
      authSource: { from: 'discord-webpack-token', header: 'Authorization' },
      origin: ORIGIN,
      extract: '@'
    };
  }

  function isErrorObject(data) {
    return !!data && typeof data === 'object' && !Array.isArray(data)
      && (typeof data.code === 'number' || typeof data.message === 'string');
  }

  // Runs in the MAIN world, where the web app keeps its modules. It reports whether the
  // tab is signed in and as whom, and never touches the token.
  function readSessionInPage() {
    var session = { success: true, loaded: false, signedIn: false, userId: '' };
    var chunks = globalThis.webpackChunkdiscord_app;
    if (!chunks) { return session; }
    // The runtime runs an entry once per chunk ID, so every call needs a new ID.
    chunks.push([[Symbol()], {}, function (load) {
      Object.values(load.c).some(function (module) {
        try {
          var store = module.exports.default;
          if (store.constructor.displayName !== 'AuthenticationStore') { return false; }
          session.signedIn = store.isAuthenticated();
          session.userId = store.getId() || '';
          session.loaded = true;
          return true;
        } catch (_err) {
          return false;
        }
      });
    }]);
    return session;
  }

  function isObject(value) {
    return !!value && typeof value === 'object' && !Array.isArray(value);
  }

  function isId(value) {
    return typeof value === 'string' && /^[1-9]\d{0,19}$/.test(value);
  }

  function isEntity(value) {
    return isObject(value) && isId(value.id);
  }

  function pick(source, fields) {
    var out = {};
    fields.forEach(function (name) {
      if (source[name] !== undefined) { out[name] = source[name]; }
    });
    return out;
  }

  function toUser(raw) { return pick(raw, USER_FIELDS); }

  function toRole(raw) { return pick(raw, ROLE_FIELDS); }

  function toGuild(raw) {
    var guild = pick(raw, GUILD_FIELDS);
    if (raw.roles) { guild.roles = raw.roles.map(toRole); }
    return guild;
  }

  function toChannel(raw) {
    var channel = pick(raw, CHANNEL_FIELDS);
    if (raw.recipients) { channel.recipients = raw.recipients.map(toUser); }
    return channel;
  }

  function toMessage(raw) {
    var message = pick(raw, MESSAGE_FIELDS);
    message.author = toUser(raw.author);
    if (raw.mentions) { message.mentions = raw.mentions.map(toUser); }
    if (raw.referenced_message) { message.referenced_message = toMessage(raw.referenced_message); }
    if (raw.thread) { message.thread = toChannel(raw.thread); }
    return message;
  }

  // Undefined stands for a response that does not answer the request.
  function toList(data, project, belongs) {
    return Array.isArray(data) && data.every(function (entry) { return isEntity(entry) && (!belongs || belongs(entry)); })
      ? data.map(project) : undefined;
  }

  function toMessages(data, channelId) {
    return toList(data, toMessage, function (message) {
      return isObject(message.author) && (!channelId || message.channel_id === channelId);
    });
  }

  async function readSession(ctx) {
    var session = await ctx.runInPage(readSessionInPage, {}, { world: 'MAIN' });
    if (session.success !== true) { return session; }
    if (!session.loaded) { return ctx.failure('discord-web-app-not-loaded'); }
    if (!session.signedIn) { return ctx.failure('discord-signed-out', 'RECIPE_LOGGED_OUT'); }
    // The client learns the account from its first server message after sign-in.
    return isId(session.userId) ? session : ctx.failure('discord-web-app-not-loaded');
  }

  // The spec carries no schemaVersion: version 3 runs in the isolated world, where the
  // modules that hold the token cannot be reached.
  async function getJson(ctx, endpoint, pairs) {
    var spec = buildGetSpec(endpoint, pairs);
    spec.url = new URL(spec.url).href;
    spec.timeoutMs = 12000;
    var result = await ctx.executeBoundSpec(spec);
    if (result.success !== true) { return result; }
    if ((result.status === 404 || result.status === 410) && !endpoint.startsWith('/users/@me')) {
      return ctx.failure('discord-item-not-found', 'RECIPE_HTTP_NOT_FOUND');
    }
    if (result.redirected || result.status >= 400 || result.truncated) {
      return { success: false, status: result.status, redirected: result.redirected,
        bodyLimitExceeded: result.truncated === true, headers: result.headers };
    }
    if (result.finalUrl !== spec.url) { return ctx.failure('discord-response-url-mismatch'); }
    // Search answers 202 without results while it builds the index of a server.
    if (result.status === 202) { return ctx.failure('discord-search-index-not-ready'); }
    if (isErrorObject(result.data)) { return ctx.failure('discord-api-auth-or-rot'); }
    return result;
  }

  async function read(ctx, endpoint, pairs, project) {
    var session = await readSession(ctx);
    if (!session.success) { return session; }
    var result = await getJson(ctx, endpoint, pairs);
    if (!result.success) { return result; }
    var data = project(result.data, session);
    return data === undefined ? ctx.failure('discord-api-shape-mismatch')
      : { success: true, status: result.status, data: data };
  }

  function readItem(ctx, endpoint, pairs, id, project) {
    return read(ctx, endpoint, pairs, function (data) {
      return isEntity(data) && data.id === id ? project(data) : undefined;
    });
  }

  function hasInvalidId(args) {
    return ['channel', 'guild_id', 'thread_id', 'message_id', 'author_id', 'channel_id'].some(function (name) {
      return args[name] && !isId(args[name]);
    }) || ['before', 'after', 'around'].some(function (name) {
      // As a cursor, 0 stands for the beginning of time.
      return args[name] && args[name] !== '0' && !isId(args[name]);
    });
  }

  function boundRead(action, params, endpoint, execute, query) {
    var rule = { method: 'GET', origin: ORIGIN, path: API_PATH + endpoint };
    if (query) { rule.query = query; }
    return {
      tier: 'T1a',
      origin: ORIGIN,
      sideEffectClass: 'read',
      params: params,
      boundRead: {
        requests: [rule],
        execute: async function (args, ctx) {
          return hasInvalidId(args) ? ctx.failure('invalid-discord-id', 'RECIPE_SCHEMA_INVALID') : execute(args, ctx);
        }
      },
      handle: function (args, ctx) {
        return ctx.executeBoundPageRead({ origin: ctx.origin, namespace: 'discord', action: action, args: args || {} }, ctx.tabId);
      }
    };
  }

  function getUserProfile(args, ctx) {
    var self = args.user_id === '@me';
    if (!self && !isId(args.user_id)) { return ctx.failure('invalid-discord-id', 'RECIPE_SCHEMA_INVALID'); }
    return read(ctx, '/users/' + args.user_id, [], function (data, session) {
      return isEntity(data) && data.id === (self ? session.userId : args.user_id) ? toUser(data) : undefined;
    });
  }

  function readHistory(args, ctx) {
    if ([args.before, args.after, args.around].filter(Boolean).length > 1) {
      return ctx.failure('discord-accepts-one-message-cursor', 'RECIPE_SCHEMA_INVALID');
    }
    var channelId = args.channel || args.thread_id;
    return read(ctx, '/channels/' + channelId + '/messages', [
      ['limit', valueOrDefault(args.limit, 50)], ['before', args.before], ['after', args.after], ['around', args.around]
    ], function (data) { return toMessages(data, channelId); });
  }

  async function getMessage(args, ctx) {
    // Discord serves GET /messages/{id} to bots only.
    var result = await read(ctx, '/channels/' + args.channel + '/messages', [['around', args.message_id], ['limit', 3]],
      function (data) { return toMessages(data, args.channel); });
    if (!result.success) { return result; }
    var message = result.data.find(function (entry) { return entry.id === args.message_id; });
    return message ? { success: true, status: result.status, data: { message: message } }
      : ctx.failure('discord-message-not-found', 'RECIPE_HTTP_NOT_FOUND');
  }

  async function listPinnedMessages(args, ctx) {
    var session = await readSession(ctx);
    if (!session.success) { return session; }
    var messages = [];
    var before;
    for (var page = 0; page < MAX_PIN_PAGES; page += 1) {
      var result = await getJson(ctx, '/channels/' + args.channel + '/messages/pins', [['limit', PIN_PAGE_SIZE], ['before', before]]);
      if (!result.success) { return result; }
      var pins = isObject(result.data) && result.data.items;
      var found = Array.isArray(pins) && pins.every(isObject)
        ? toMessages(pins.map(function (pin) { return pin.message; }), args.channel) : undefined;
      if (!found || typeof result.data.has_more !== 'boolean') { return ctx.failure('discord-api-shape-mismatch'); }
      messages = messages.concat(found);
      if (!result.data.has_more) { return { success: true, status: result.status, data: messages }; }
      var next = pins.length ? pins[pins.length - 1].pinned_at : '';
      if (!next || next === before) { break; }
      before = next;
    }
    return ctx.failure('discord-pin-list-incomplete');
  }

  function searchMessages(args, ctx) {
    if (args.offset < 0 || args.offset > SEARCH_MAX_OFFSET || (args.content || '').length > SEARCH_MAX_CONTENT) {
      return ctx.failure('invalid-discord-search', 'RECIPE_SCHEMA_INVALID');
    }
    return read(ctx, '/guilds/' + args.guild_id + '/messages/search', [
      ['content', args.content],
      ['author_id', args.author_id],
      ['channel_id', args.channel_id],
      ['has', args.has],
      ['limit', valueOrDefault(args.limit, 25)],
      ['offset', args.offset]
    ], function (data) {
      if (!isObject(data) || !Number.isInteger(data.total_results) || !Array.isArray(data.messages)) { return undefined; }
      var found = pick(data, SEARCH_FIELDS);
      found.messages = data.messages.map(function (group) { return toMessages(group); });
      if (data.threads) { found.threads = data.threads.map(toChannel); }
      // Without include_nsfw, Discord leaves these channels out. The web app sets it only once the user
      // has agreed for the server and passed its age check. This read checks neither, so it says so.
      found.age_restricted_channels_searched = false;
      // A match for a channel can be in one of its threads. The answer lists the threads of its messages.
      function matches(message) {
        return (!args.author_id || message.author.id === args.author_id)
          && (!args.channel_id || message.channel_id === args.channel_id || (found.threads || []).some(function (thread) {
            return thread.id === message.channel_id && thread.parent_id === args.channel_id;
          }));
      }
      return found.messages.every(function (group) { return group && group.every(matches); }) ? found : undefined;
    });
  }

  function guarded(slug, sideEffectClass, params, reason) {
    return {
      tier: 'T1a',
      origin: ORIGIN,
      sideEffectClass: sideEffectClass,
      params: params,
      async handle() {
        return fallback(slug, reason || 'unverified-discord-mutation');
      }
    };
  }

  var handlers = {
    'discord.get_channel_info': boundRead('get_channel_info', CHANNEL_PARAMS, '/channels/*', function (args, ctx) {
      return readItem(ctx, '/channels/' + args.channel, [], args.channel, toChannel);
    }),
    'discord.get_guild_info': boundRead('get_guild_info', GUILD_PARAMS, '/guilds/*', function (args, ctx) {
      return readItem(ctx, '/guilds/' + args.guild_id, [['with_counts', true]], args.guild_id, toGuild);
    }, { with_counts: ['true'] }),
    'discord.get_user_profile': boundRead('get_user_profile', USER_PROFILE_PARAMS, '/users/*', getUserProfile),
    'discord.list_channels': boundRead('list_channels', GUILD_PARAMS, '/guilds/*/channels', function (args, ctx) {
      return read(ctx, '/guilds/' + args.guild_id + '/channels', [], function (data) {
        return toList(data, toChannel, function (channel) { return !channel.guild_id || channel.guild_id === args.guild_id; });
      });
    }),
    'discord.list_dms': boundRead('list_dms', EMPTY_PARAMS, '/users/@me/channels', function (args, ctx) {
      return read(ctx, '/users/@me/channels', [], function (data) { return toList(data, toChannel); });
    }),
    'discord.list_guilds': boundRead('list_guilds', LIST_GUILDS_PARAMS, '/users/@me/guilds', function (args, ctx) {
      return read(ctx, '/users/@me/guilds', [
        ['limit', valueOrDefault(args.limit, 200)], ['before', args.before], ['after', args.after]
      ], function (data) { return toList(data, toGuild); });
    }),
    'discord.list_pinned_messages': boundRead('list_pinned_messages', CHANNEL_PARAMS, '/channels/*/messages/pins', listPinnedMessages),
    'discord.list_roles': boundRead('list_roles', GUILD_PARAMS, '/guilds/*/roles', function (args, ctx) {
      return read(ctx, '/guilds/' + args.guild_id + '/roles', [], function (data) {
        var roles = toList(data, toRole);
        // The @everyone role has the ID of its server. Discord promises no order.
        return roles && roles.some(function (role) { return role.id === args.guild_id; })
          ? roles.sort(function (a, b) { return a.position - b.position; }) : undefined;
      });
    }),
    'discord.read_messages': boundRead('read_messages', READ_MESSAGES_PARAMS, '/channels/*/messages', readHistory),
    'discord.read_thread': boundRead('read_thread', READ_THREAD_PARAMS, '/channels/*/messages', readHistory),
    'discord.search_messages': boundRead('search_messages', SEARCH_MESSAGES_PARAMS, '/guilds/*/messages/search', searchMessages),
    'discord.get_message': boundRead('get_message', MESSAGE_PARAMS, '/channels/*/messages', getMessage),

    // Not bound: Discord gives this route to applications with the GUILD_MEMBERS intent, and
    // nothing shows that it answers for a signed-in user.
    'discord.list_members': {
      tier: 'T1a',
      origin: ORIGIN,
      sideEffectClass: 'read',
      params: LIST_MEMBERS_PARAMS,
      async handle(args, ctx) {
        var slug = 'discord.list_members';
        if (!ctx || typeof ctx.executeBoundSpec !== 'function') {
          return fallback(slug, 'discord-execute-bound-spec-unavailable');
        }
        var result = await ctx.executeBoundSpec(buildGetSpec('/guilds/' + encodeSegment(args.guild_id) + '/members', [
          ['limit', valueOrDefault(args.limit, 100)], ['after', args.after]
        ]), ctx.tabId);
        if (!result || result.success !== true) { return result; }
        if (result.redirected || Number(result.status || 0) >= 400 || isErrorObject(result.data)) {
          return fallback(slug, 'discord-api-auth-or-rot');
        }
        return Array.isArray(result.data) ? result : fallback(slug, 'discord-api-shape-mismatch');
      }
    },

    'discord.add_reaction': guarded('discord.add_reaction', 'write', REACTION_PARAMS, 'unverified-discord-add-reaction-mutation'),
    'discord.create_channel': guarded('discord.create_channel', 'write', CREATE_CHANNEL_PARAMS, 'unverified-discord-create-channel-mutation'),
    'discord.create_thread': guarded('discord.create_thread', 'write', CREATE_THREAD_PARAMS, 'unverified-discord-create-thread-mutation'),
    'discord.delete_channel': guarded('discord.delete_channel', 'destructive', CHANNEL_PARAMS, 'unverified-discord-delete-channel-mutation'),
    'discord.delete_message': guarded('discord.delete_message', 'destructive', MESSAGE_PARAMS, 'unverified-discord-delete-message-mutation'),
    'discord.edit_channel': guarded('discord.edit_channel', 'write', EDIT_CHANNEL_PARAMS, 'unverified-discord-edit-channel-mutation'),
    'discord.edit_message': guarded('discord.edit_message', 'write', EDIT_MESSAGE_PARAMS, 'unverified-discord-edit-message-mutation'),
    'discord.open_dm': guarded('discord.open_dm', 'write', OPEN_DM_PARAMS, 'unverified-discord-open-dm-mutation'),
    'discord.pin_message': guarded('discord.pin_message', 'write', MESSAGE_PARAMS, 'unverified-discord-pin-message-mutation'),
    'discord.remove_reaction': guarded('discord.remove_reaction', 'destructive', REACTION_PARAMS, 'unverified-discord-remove-reaction-mutation'),
    'discord.send_message': guarded('discord.send_message', 'write', SEND_MESSAGE_PARAMS, 'unverified-discord-send-message-mutation'),
    'discord.unpin_message': guarded('discord.unpin_message', 'destructive', MESSAGE_PARAMS, 'unverified-discord-unpin-message-mutation'),
    'discord.upload_file': guarded('discord.upload_file', 'write', UPLOAD_FILE_PARAMS, 'unverified-discord-upload-file-mutation')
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

  global.FsbHandlerDiscord = handlers;
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = handlers;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this);
