(function (global) {
  'use strict';

  /**
   * Slack handlers: ten reads, one active write and thirteen guarded writes.
   *
   * Slack's web client signs in with two values. The HttpOnly "d" cookie rides on every
   * same-origin request. The xoxc token of each workspace sits in the page's local storage
   * and goes into the form body, never into a header.
   *
   * READS run in the selected page through the boundRead contract. The page function takes the
   * token of the workspace that the tab's URL names and posts one documented Web API method to
   * https://app.slack.com/api/. Storage layout and URL rule come from the web client that Slack
   * serves (build of 2026-12-28); arguments and response fields come from
   * https://docs.slack.dev/reference/methods. That client sends its ordinary calls to the host
   * in teams[id].url, so whether app.slack.com/api/ takes the token needs a signed-in tab. The
   * token stays in the page.
   *
   * slack.chat.postMessage (write) still builds bound specs for ctx.executeBoundSpec: it looks
   * for the token in the HTML of the app root, then posts the message. That token lookup has
   * not been confirmed in a signed-in tab.
   *
   * The other writes are guarded: handle() returns RECIPE_DOM_FALLBACK_PENDING and sends
   * nothing. slack.send_message is one of them, and is a different slug from the active
   * slack.chat.postMessage. app.slack.com is a sensitive origin, so every write also needs the
   * mutating opt-in before it reaches a handler.
   *
   * No diagnostic line in this module names a token. The service worker reads
   * global.FsbHandlerSlack after importScripts, the module registers its slugs in
   * FsbCapabilityCatalog at load, and Node tests require() the exported object.
   */

  var SLACK_ORIGIN = 'https://app.slack.com';
  var CONVERSATIONS_LIST_PARAMS = {
    type: 'object',
    properties: {
      types: { type: 'string', minLength: 1 },
      limit: { type: 'integer', minimum: 1, maximum: 1000 }
    },
    additionalProperties: false
  };
  var LIST_CHANNELS_PARAMS = {
    type: 'object',
    properties: {
      limit: { type: 'integer', minimum: 1, maximum: 1000 },
      types: { type: 'string', minLength: 1 },
      cursor: { type: 'string' },
      exclude_archived: { type: 'boolean' }
    },
    additionalProperties: false
  };
  var LIST_MEMBERS_PARAMS = {
    type: 'object',
    properties: {
      channel: { type: 'string', minLength: 1 },
      limit: { type: 'integer', minimum: 1, maximum: 1000 },
      cursor: { type: 'string' }
    },
    required: ['channel'],
    additionalProperties: false
  };
  var CHANNEL_INFO_PARAMS = {
    type: 'object',
    properties: {
      channel: { type: 'string', minLength: 1 }
    },
    required: ['channel'],
    additionalProperties: false
  };
  var POST_MESSAGE_PARAMS = {
    type: 'object',
    properties: {
      channel: { type: 'string', minLength: 1 },
      text: { type: 'string', minLength: 1 }
    },
    required: ['channel', 'text'],
    additionalProperties: false
  };
  // ---- Phase 41 (DEPTH-02) GUARDED-WRITE params schema ----------------------
  // Props mirrored EXACTLY from the opentabs__slack__send_message.json descriptor
  // (channel + text required, thread_ts optional). additionalProperties:false -- the
  // AI cannot smuggle extra fields into a credentialed same-origin write. This scaffolds
  // the params a single live-capture flips to executable; the slack.send_message handler
  // below is fail-closed today (it NEVER calls callSlackMethod or ctx.executeBoundSpec).
  var SEND_MESSAGE_PARAMS = {
    type: 'object',
    properties: {
      channel: { type: 'string', minLength: 1 },
      text: { type: 'string', minLength: 1 },
      thread_ts: { type: 'string' }
    },
    required: ['channel', 'text'],
    additionalProperties: false
  };
  var STRING = { type: 'string' };
  var STRING_ID = { type: 'string', minLength: 1 };
  var BOOLEAN = { type: 'boolean' };
  var LIMIT_100 = { type: 'integer', minimum: 1, maximum: 100 };
  var LIMIT_1000 = { type: 'integer', minimum: 1, maximum: 1000 };
  var POSITIVE_INTEGER = { type: 'integer', minimum: 1, maximum: 9007199254740991 };

  function slackSchema(properties, required) {
    var out = {
      type: 'object',
      properties: properties || {},
      additionalProperties: false
    };
    if (required && required.length) { out.required = required; }
    return out;
  }

  var USER_PROFILE_PARAMS = slackSchema({ user: STRING_ID }, ['user']);
  var LIST_USERS_PARAMS = slackSchema({ limit: LIMIT_1000, cursor: STRING }, []);
  var LIST_FILES_PARAMS = slackSchema({
    channel: STRING,
    count: LIMIT_100,
    page: POSITIVE_INTEGER,
    types: STRING,
    user: STRING
  }, []);
  var READ_MESSAGES_PARAMS = slackSchema({
    channel: STRING_ID,
    limit: LIMIT_1000,
    oldest: STRING,
    latest: STRING,
    cursor: STRING
  }, ['channel']);
  var READ_THREAD_PARAMS = slackSchema({
    channel: STRING_ID,
    ts: STRING_ID,
    limit: LIMIT_1000,
    cursor: STRING
  }, ['channel', 'ts']);
  var SEARCH_MESSAGES_PARAMS = slackSchema({
    query: STRING_ID,
    count: POSITIVE_INTEGER,
    page: POSITIVE_INTEGER,
    sort: { type: 'string', enum: ['score', 'timestamp'] },
    sort_dir: { type: 'string', enum: ['asc', 'desc'] }
  }, ['query']);
  var REACTION_PARAMS = slackSchema({ channel: STRING_ID, ts: STRING_ID, name: STRING_ID }, ['channel', 'ts', 'name']);
  var CREATE_CHANNEL_PARAMS = slackSchema({
    name: { type: 'string', minLength: 1, maxLength: 80, pattern: '^[a-z0-9][a-z0-9_-]*$' },
    is_private: BOOLEAN,
    topic: { type: 'string', minLength: 1, maxLength: 250 }
  }, ['name']);
  var MESSAGE_TS_PARAMS = slackSchema({ channel: STRING_ID, ts: STRING_ID }, ['channel', 'ts']);
  var EDIT_MESSAGE_PARAMS = slackSchema({ channel: STRING_ID, ts: STRING_ID, text: STRING_ID }, ['channel', 'ts', 'text']);
  var INVITE_TO_CHANNEL_PARAMS = slackSchema({ channel: STRING_ID, user: STRING_ID }, ['channel', 'user']);
  var OPEN_DM_PARAMS = slackSchema({ users: STRING_ID }, ['users']);
  var SET_CHANNEL_PURPOSE_PARAMS = slackSchema({
    channel: STRING_ID,
    purpose: { type: 'string', minLength: 1, maxLength: 250 }
  }, ['channel', 'purpose']);
  var SET_CHANNEL_TOPIC_PARAMS = slackSchema({
    channel: STRING_ID,
    topic: { type: 'string', minLength: 1, maxLength: 250 }
  }, ['channel', 'topic']);
  var UPLOAD_FILE_PARAMS = slackSchema({
    channel: STRING_ID,
    content: { type: 'string', minLength: 1, maxLength: 20000000 },
    is_base64: BOOLEAN,
    filename: STRING_ID,
    title: STRING,
    initial_comment: STRING,
    filetype: STRING
  }, ['channel', 'content', 'filename']);

  // Runs in the selected page. Chrome sends only this function's source, so it holds
  // everything that the reads share. request.method is the Web API method of one read.
  async function readInPage(request) {
    var kit = globalThis.FsbPageKit.open(request);
    var args = kit.args;
    var teams = kit.parseJson(kit.storage('localStorage', 'localConfig_v2'))?.teams;

    function hasToken(team) {
      return typeof team?.token === 'string' && team.token.startsWith('xoxc-');
    }

    if (!kit.isObject(teams) || !Object.values(teams).some(hasToken)) {
      return kit.failure('slack-signed-out', 'RECIPE_LOGGED_OUT');
    }
    // One browser can hold several workspaces. Slack's client also takes the current one from
    // the second path segment: T... for a workspace, E... for an Enterprise organization.
    var teamId = /^\/[^/]+\/([TE][A-Z0-9]{8,})(?:\/|$)/.exec(globalThis.location.pathname)?.[1];
    if (!teamId) { return kit.failure('slack-workspace-not-selected'); }
    var team = teams[teamId];
    if (!hasToken(team)) { return kit.failure('slack-workspace-signed-out', 'RECIPE_LOGGED_OUT'); }
    if (team.id !== teamId) { return kit.failure('slack-workspace-mismatch'); }

    // Slack accepts fewer than 1000 items per page. The cursor leads to the rest.
    function limit(fallback) {
      return Math.min(args.limit || fallback, 999);
    }

    function string(value) {
      return typeof value === 'string' ? value : '';
    }

    function number(value) {
      return Number.isFinite(value) ? value : null;
    }

    function isList(value) {
      return Array.isArray(value) && value.every(kit.isObject);
    }

    function nextPage(data) {
      return { next_cursor: string(data.response_metadata?.next_cursor) };
    }

    function paging(value) {
      return kit.isObject(value)
        ? { count: number(value.count), total: number(value.total), page: number(value.page), pages: number(value.pages) }
        : undefined;
    }

    // A direct message has no name, only the user on the other side. Absent fields stay absent.
    function mapChannel(channel) {
      return {
        id: string(channel.id),
        name: string(channel.name),
        is_channel: channel.is_channel === true,
        is_private: channel.is_private === true,
        is_im: channel.is_im === true,
        is_mpim: channel.is_mpim === true,
        is_archived: channel.is_archived,
        is_member: channel.is_member,
        user: channel.is_im ? string(channel.user) : undefined,
        num_members: number(channel.num_members),
        topic: { value: string(channel.topic?.value) },
        purpose: { value: string(channel.purpose?.value) }
      };
    }

    function join(parts, separator) {
      return parts.filter(Boolean).join(separator || '\n');
    }

    // The words in layout blocks, at any depth. Mentions and links use the notation of a message's text.
    function wordsIn(value) {
      if (Array.isArray(value)) { return join(value.map(wordsIn)); }
      // An action_id marks a control. The labels of buttons and menus are not what the message says.
      if (!kit.isObject(value) || value.action_id) { return ''; }
      switch (value.type) {
        case 'rich_text_section':
        case 'rich_text_preformatted':
        case 'rich_text_quote': return value.elements.map(wordsIn).join('');
        case 'url':
        case 'link': return value.text ? '<' + value.url + '|' + value.text + '>' : string(value.url);
        case 'user': return '<@' + value.user_id + '>';
        case 'usergroup': return '<!subteam^' + value.usergroup_id + '>';
        case 'channel': return '<#' + value.channel_id + '>';
        case 'broadcast': return '<!' + value.range + '>';
        case 'emoji': return ':' + value.name + ':' + (value.skin_tone ? ':skin-tone-' + value.skin_tone + ':' : '');
        case 'date': return string(value.fallback) || '<!date^' + value.timestamp + '^' + value.format + '>';
        case 'color': return string(value.value);
        // A row is one line and keeps its empty cells, so that every value stays in its column.
        case 'table':
        case 'data_table': return join([string(value.caption)].concat(value.rows.map(function (row) {
          return row.map(function (cell) { return wordsIn(cell).replace(/\n+/g, ' '); }).join(' | ');
        })));
      }
      return join(Object.entries(value).map(function (entry) {
        // A fallback repeats a block for clients that cannot show it.
        if (entry[0] === 'fallback') { return ''; }
        // Slack shows the status of a task as an icon next to its title.
        if (entry[0] === 'title' && value.task_id) { return join([string(value.title), string(value.status)], ': '); }
        return (/^(text|title|caption|alt_text)$/.test(entry[0]) && string(entry[1])) || wordsIn(entry[1]);
      }));
    }

    // Without what only a message's text spells out: names of mentions, escapes, style marks and list markers.
    // The marks go first, because a typed number can follow one, as in "*1. Goals*".
    function bare(words) {
      return words.replace(/(<[@#!][^|<>]*)\|[^<>]*/g, '$1').replace(/&(?:amp|lt|gt);|[*_~`<>&\u2022\u25e6\u25aa\ufe0e]/g, '')
        .replace(/^ *(?:(?:\d+|[a-z]{1,4})\. )+/gm, '').replace(/\s/g, '');
    }

    // Slack shows the blocks of a message, and its text may be empty or a short notification.
    // The rich_text block of a typed message repeats the text. A search match does not say whether
    // an app posted it, so the words decide: a block that says anything else is kept.
    function messageText(message) {
      var text = string(message.text);
      var shown = wordsIn(isList(message.blocks) && message.blocks.filter(function (block) {
        return block.type !== 'rich_text' || bare(wordsIn(block)) !== bare(text);
      }));
      return shown.includes(text) ? shown : join([text, shown]);
    }

    function mapAttachments(attachments) {
      return isList(attachments) ? attachments.map(function (attachment) {
        var fields = isList(attachment.fields) ? attachment.fields.map(function (field) {
          return join([string(field.title), string(field.value)], ': ');
        }) : [];
        return {
          title: string(attachment.title),
          text: join([string(attachment.pretext), string(attachment.text)].concat(fields, wordsIn(attachment.blocks)))
            || string(attachment.fallback)
        };
      }) : undefined;
    }

    function mapMessage(message) {
      return {
        type: string(message.type) || 'message',
        subtype: message.subtype,
        user: message.user || undefined,
        bot_id: message.bot_id || undefined,
        username: message.username || undefined,
        text: messageText(message),
        ts: message.ts,
        thread_ts: message.thread_ts,
        reply_count: message.reply_count,
        files: isList(message.files) ? message.files.map(function (file) {
          return { id: string(file.id), name: string(file.name) };
        }) : undefined,
        attachments: mapAttachments(message.attachments)
      };
    }

    function mapUser(user) {
      return {
        id: string(user.id),
        name: string(user.name),
        real_name: string(user.real_name),
        is_admin: user.is_admin === true,
        is_bot: user.is_bot === true,
        deleted: user.deleted === true
      };
    }

    function readMessages(data) {
      return isList(data.messages) && data.messages.every(function (message) { return string(message.ts); }) && {
        messages: data.messages.map(mapMessage),
        has_more: data.has_more === true,
        // A free workspace hides older messages and gives no cursor to them.
        is_limited: data.is_limited === true || undefined,
        response_metadata: nextPage(data)
      };
    }

    // fields() lists the arguments, and project() returns null or false for an answer that does
    // not have the documented shape. A failure from project() goes back as it is.
    var read = {
      'conversations.list': {
        fields: function () {
          return { types: args.types || request.types, limit: limit(100), cursor: args.cursor, exclude_archived: args.exclude_archived };
        },
        project: function (data) {
          return isList(data.channels) && { channels: data.channels.map(mapChannel), response_metadata: nextPage(data) };
        }
      },
      'conversations.members': {
        fields: function () { return { channel: args.channel, limit: limit(100), cursor: args.cursor }; },
        project: function (data) {
          return Array.isArray(data.members) && data.members.every(string)
            && { members: data.members, response_metadata: nextPage(data) };
        }
      },
      'conversations.info': {
        fields: function () { return { channel: args.channel, include_num_members: true }; },
        project: function (data) {
          return kit.isObject(data.channel) && (data.channel.id === args.channel
            ? { channel: mapChannel(data.channel) } : kit.failure('slack-channel-mismatch'));
        }
      },
      'conversations.history': {
        fields: function () {
          return { channel: args.channel, limit: limit(20), oldest: args.oldest, latest: args.latest,
            inclusive: args.oldest || args.latest ? true : undefined, cursor: args.cursor };
        },
        project: readMessages
      },
      'conversations.replies': {
        fields: function () { return { channel: args.channel, ts: args.ts, limit: limit(20), cursor: args.cursor }; },
        // ts names the parent, so every message must belong to that thread.
        project: function (data) {
          var thread = readMessages(data);
          return thread && (thread.messages.every(function (message) { return (message.thread_ts || message.ts) === args.ts; })
            ? thread : kit.failure('slack-thread-mismatch'));
        }
      },
      'users.info': {
        fields: function () { return { user: args.user }; },
        project: function (data) {
          var user = data.user;
          if (!kit.isObject(user)) { return null; }
          if (user.id !== args.user) { return kit.failure('slack-user-mismatch'); }
          var profile = { display_name: '', title: '', phone: '', email: '', status_text: '', status_emoji: '', image_72: '' };
          Object.keys(profile).forEach(function (name) { profile[name] = string(user.profile?.[name]); });
          return { user: Object.assign(mapUser(user), { tz: string(user.tz), profile: profile }) };
        }
      },
      'users.list': {
        fields: function () { return { limit: limit(100), cursor: args.cursor }; },
        project: function (data) {
          return isList(data.members) && { members: data.members.map(mapUser), response_metadata: nextPage(data) };
        }
      },
      'files.list': {
        fields: function () {
          return { channel: args.channel, count: args.count || 20, page: args.page || 1, types: args.types, user: args.user };
        },
        project: function (data) {
          return isList(data.files) && {
            files: data.files.map(function (file) {
              return {
                id: string(file.id),
                name: string(file.name),
                title: string(file.title) || string(file.name),
                filetype: string(file.filetype),
                size: number(file.size),
                user: string(file.user),
                created: number(file.created),
                permalink: string(file.permalink)
              };
            }),
            paging: paging(data.paging)
          };
        }
      },
      'search.messages': {
        fields: function () {
          return { query: args.query, count: Math.min(args.count || 20, 100), page: args.page || 1,
            sort: args.sort || 'score', sort_dir: args.sort_dir || 'desc' };
        },
        project: function (data) {
          var found = data.messages;
          return isList(found?.matches) && Number.isFinite(found.total) && { messages: {
            total: found.total,
            matches: found.matches.map(function (match) {
              return {
                channel: { id: string(match.channel?.id), name: string(match.channel?.name) },
                user: string(match.user),
                username: string(match.username),
                text: messageText(match),
                ts: string(match.ts),
                permalink: string(match.permalink),
                attachments: mapAttachments(match.attachments)
              };
            }),
            paging: paging(found.paging)
          } };
        }
      }
    }[request.method];

    var form = new URLSearchParams({ token: team.token });
    Object.entries(read.fields()).forEach(function (field) {
      if (field[1] !== undefined && field[1] !== '') { form.append(field[0], String(field[1])); }
    });
    var response = await kit.fetchJson(request.origin + '/api/' + request.method, {
      method: 'POST', body: form.toString(), headers: { 'Content-Type': 'application/x-www-form-urlencoded' }
    });
    if (!response.success) { return response; }

    // Slack reports an error with HTTP 200 and ok: false.
    if (response.data?.ok !== true) {
      var error = string(response.data?.error);
      if (['not_authed', 'invalid_auth', 'token_revoked', 'token_expired', 'account_inactive', 'user_removed_from_team'].includes(error)) {
        return kit.failure('slack-session-rejected', 'RECIPE_LOGGED_OUT');
      }
      return kit.failure(/^[a-z_]{1,60}$/.test(error) ? 'slack-' + error.replace(/_/g, '-') : 'slack-error-response');
    }
    var data = read.project(response.data);
    if (!data) { return kit.failure('slack-response-shape'); }
    return data.success === false ? data : { success: true, status: response.status, data: data };
  }

  // types is the default of a conversation list.
  function slackRead(action, method, params, types) {
    return {
      tier: 'T1a',
      origin: SLACK_ORIGIN,
      sideEffectClass: 'read',
      params: params,
      boundRead: {
        requests: [{ method: 'POST', origin: SLACK_ORIGIN, path: '/api/' + method,
          purpose: 'Slack takes the workspace token in a form body. ' + method + ' only returns data.' }],
        execute: function (args, ctx) {
          return ctx.runInPage(readInPage, { args: args, method: method, types: types });
        }
      },
      handle: function (args, ctx) {
        return ctx.executeBoundPageRead({ origin: ctx.origin, namespace: 'slack', action: action, args: args || {} }, ctx.tabId);
      }
    };
  }

  // A read-only same-origin GET that slack.chat.postMessage issues first to obtain the xoxc token
  // from the page response (from:'response'). The token extraction is [ASSUMED] --
  // the real page location is captured live in Task 4. Returns an executeBoundSpec-
  // shaped spec.
  function buildXoxcProbeSpec() {
    return {
      // [ASSUMED-ENDPOINT: capture live in 29-03 Task 4] -- the client boot page
      // whose state carries the per-workspace xoxc token.
      url: SLACK_ORIGIN + '/',
      method: 'GET',
      headers: { 'Accept': 'text/html' },
      body: null,
      query: {},
      authStrategy: 'same-origin-cookie',
      origin: SLACK_ORIGIN,
      extract: '@'
    };
  }

  // Pull the xoxc token out of an executeBoundSpec result WITHOUT ever logging it.
  // [ASSUMED] carrier field -- the live capture (Task 4) replaces this with the real
  // location. Returns a string token or null. Never console-logs the value.
  function readXoxcToken(probeResult) {
    if (!probeResult || probeResult.success !== true) { return null; }
    var d = probeResult.data;
    if (d && typeof d === 'object') {
      // [ASSUMED-ENDPOINT: capture live in 29-03 Task 4] -- candidate carriers.
      if (typeof d.xoxc === 'string') { return d.xoxc; }
      if (typeof d.api_token === 'string') { return d.api_token; }
    }
    var text = (typeof probeResult.text === 'string') ? probeResult.text : '';
    if (text) {
      var patterns = [
        /"xoxc"\s*:\s*"([^"]+)"/,
        /"api_token"\s*:\s*"([^"]+)"/,
        /(xoxc-[A-Za-z0-9-]+)/i
      ];
      for (var i = 0; i < patterns.length; i++) {
        var m = patterns[i].exec(text);
        if (m && m[1]) { return m[1]; }
      }
    }
    return null;
  }

  // Build a form-encoded body placing the scraped token in the BODY (Slack puts the
  // token in the body, never a header). Extra fields (channel, text, ...) ride along.
  // The token value is embedded in the returned string but NEVER logged.
  function buildSlackBody(token, fields) {
    var parts = [];
    if (token) {
      // [ASSUMED-ENDPOINT: capture live in 29-03 Task 4] -- the exact body field name
      // Slack's web client uses for the token ('token' is the documented field).
      parts.push('token=' + encodeURIComponent(token));
    }
    var f = fields || {};
    for (var k in f) {
      if (Object.prototype.hasOwnProperty.call(f, k) && f[k] != null) {
        parts.push(encodeURIComponent(k) + '=' + encodeURIComponent(String(f[k])));
      }
    }
    return parts.join('&');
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

  // Slack answers a signed-out or stale session with HTTP 200 and { ok: false }.
  // executeBoundSpec counts that as success, so a send that Slack refused would look
  // sent. A failed request is returned unchanged.
  function guardSlackShape(result, slug) {
    if (!result || result.success !== true) {
      return result;   // pin / fetch failure -> return verbatim; do NOT mask it.
    }
    var d = result.data;
    if (d && typeof d === 'object' && d.ok === false) {
      return typedRecipeError('RECIPE_DOM_FALLBACK_PENDING', {
        slug: slug,
        reason: 'slack-logged-out-or-rot',
        fellBackToDom: true
      });
    }
    return result;
  }

  // Used by slack.chat.postMessage: find the xoxc token, then POST the Web API method with
  // the token in the body. The browser attaches the session cookie.
  async function callSlackMethod(slug, method, fields, ctx) {
    // Step 1 -- from:'response' xoxc scrape (the pin applies to this read too).
    var probe = await ctx.executeBoundSpec(buildXoxcProbeSpec(), ctx.tabId);
    if (probe && probe.success === false) {
      return probe;   // pin / fetch failure -> return verbatim; do NOT proceed.
    }
    var xoxc = readXoxcToken(probe);
    if (!xoxc) {
      return typedRecipeError('RECIPE_DOM_FALLBACK_PENDING', {
        slug: slug,
        method: method,
        reason: 'missing-slack-xoxc',
        fellBackToDom: true
      });
    }

    // Step 2 -- the web-API POST. Token in the BODY, not a header. Content-Type is
    // form-encoded (Slack's web client posts form data). NO xoxc in any header.
    var spec = {
      // [ASSUMED-ENDPOINT: capture live in 29-03 Task 4] -- Slack's same-origin web
      // API method path (e.g. /api/conversations.list).
      url: SLACK_ORIGIN + '/api/' + method,
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'Accept': 'application/json' },
      body: buildSlackBody(xoxc, fields),
      query: {},
      authStrategy: 'same-origin-cookie',
      origin: SLACK_ORIGIN,
      extract: '@'
    };
    return await ctx.executeBoundSpec(spec, ctx.tabId);
  }

  function guardedSlackMutation(slug, sideEffectClass, params, reason) {
    return {
      tier: 'T1a',
      origin: SLACK_ORIGIN,
      sideEffectClass: sideEffectClass,
      params: params,
      async handle(args, ctx) {
        return typedRecipeError('RECIPE_DOM_FALLBACK_PENDING', {
          slug: slug,
          reason: reason || 'unverified-slack-mutation',
          fellBackToDom: true
        });
      }
    };
  }

  var handlers = {
    'slack.conversations.list': slackRead('conversations.list', 'conversations.list', CONVERSATIONS_LIST_PARAMS, 'public_channel,private_channel'),
    'slack.list_channels': slackRead('list_channels', 'conversations.list', LIST_CHANNELS_PARAMS, 'public_channel'),
    'slack.list_members': slackRead('list_members', 'conversations.members', LIST_MEMBERS_PARAMS),
    'slack.get_channel_info': slackRead('get_channel_info', 'conversations.info', CHANNEL_INFO_PARAMS),
    'slack.get_user_profile': slackRead('get_user_profile', 'users.info', USER_PROFILE_PARAMS),
    'slack.list_users': slackRead('list_users', 'users.list', LIST_USERS_PARAMS),
    'slack.list_files': slackRead('list_files', 'files.list', LIST_FILES_PARAMS),
    'slack.read_messages': slackRead('read_messages', 'conversations.history', READ_MESSAGES_PARAMS),
    'slack.read_thread': slackRead('read_thread', 'conversations.replies', READ_THREAD_PARAMS),
    'slack.search_messages': slackRead('search_messages', 'search.messages', SEARCH_MESSAGES_PARAMS),

    // ---- slack.chat.postMessage (write) ------------------------------------
    // A mutating call -- inherits the resume-sidecar + RECOVERY_AMBIGUOUS
    // classification inside executeBoundSpec (T-29-10); never blind-retried here.
    // guardSlackShape applies because Slack wraps auth failures in an HTTP-200
    // {ok:false} envelope, which would otherwise report the send as a success
    // even though nothing was posted.
    'slack.chat.postMessage': {
      tier: 'T1a',
      origin: SLACK_ORIGIN,
      sideEffectClass: 'write',
      params: POST_MESSAGE_PARAMS,
      async handle(args, ctx) {
        var a = args || {};
        var res = await callSlackMethod('slack.chat.postMessage', 'chat.postMessage', {
          channel: a.channel,
          text: a.text
        }, ctx);
        return guardSlackShape(res, 'slack.chat.postMessage');
      }
    },

    // ======================================================================
    // Phase 41 (DEPTH-02) -- the slack.send_message GUARDED WRITE (FAIL-CLOSED).
    // ----------------------------------------------------------------------
    // slack.send_message is the BREADTH write slug (it UPGRADES
    // opentabs__slack__send_message.json -- service slack.com, write/dom -- dom->T1a)
    // and is DISTINCT from the live-proven EXECUTABLE slack.chat.postMessage above (a
    // 29-03 hand slug with NO opentabs descriptor). The two do NOT collide: distinct
    // slugs, the upgrade harness asserts send_message resolves T1a byte-exact while
    // chat.postMessage still resolves its executable head.
    //
    // The NEW write ships FAIL-CLOSED, the github.issues.create pattern (github.js:
    // 111-123): handle() returns the dual-field RECIPE_DOM_FALLBACK_PENDING (reason
    // unverified-slack-send-message-mutation, fellBackToDom:true) and NEVER calls
    // callSlackMethod or ctx.executeBoundSpec -- so NO mutation fires (and NO xoxc is
    // scraped: it fails closed before any probe). It is fail-closed EVEN THOUGH
    // chat.postMessage is the live-proven executable exception -- the new breadth write
    // body is [ASSUMED-ENDPOINT] until 41-HUMAN-UAT.md confirms it.
    //
    // SC2: app.slack.com is SENSITIVE (service-denylist.json: https://*.slack.com), so a
    // T1a write here is mutating-gated by the DENY-04 posture-B consent re-gate BEFORE
    // tier dispatch -- proven end-to-end through the live roster in
    // tests/sensitive-write-import-gate.test.js. The gate-allow and the handler-fail-close
    // are DISTINCT concerns (the gate proves consent posture; the handler proves
    // no-mutation-without-capture).

    // ---- Slack mutation/destructive breadth slugs (fail-closed) ------------
    'slack.add_reaction': guardedSlackMutation('slack.add_reaction', 'write', REACTION_PARAMS, 'unverified-slack-add-reaction-mutation'),
    'slack.create_channel': guardedSlackMutation('slack.create_channel', 'write', CREATE_CHANNEL_PARAMS, 'unverified-slack-create-channel-mutation'),
    'slack.delete_message': guardedSlackMutation('slack.delete_message', 'destructive', MESSAGE_TS_PARAMS, 'unverified-slack-delete-message-mutation'),
    'slack.edit_message': guardedSlackMutation('slack.edit_message', 'write', EDIT_MESSAGE_PARAMS, 'unverified-slack-edit-message-mutation'),
    'slack.invite_to_channel': guardedSlackMutation('slack.invite_to_channel', 'write', INVITE_TO_CHANNEL_PARAMS, 'unverified-slack-invite-to-channel-mutation'),
    'slack.open_dm': guardedSlackMutation('slack.open_dm', 'write', OPEN_DM_PARAMS, 'unverified-slack-open-dm-mutation'),
    'slack.pin_message': guardedSlackMutation('slack.pin_message', 'write', MESSAGE_TS_PARAMS, 'unverified-slack-pin-message-mutation'),
    'slack.remove_reaction': guardedSlackMutation('slack.remove_reaction', 'destructive', REACTION_PARAMS, 'unverified-slack-remove-reaction-mutation'),
    'slack.send_message': guardedSlackMutation('slack.send_message', 'write', SEND_MESSAGE_PARAMS, 'unverified-slack-send-message-mutation'),
    'slack.set_channel_purpose': guardedSlackMutation('slack.set_channel_purpose', 'write', SET_CHANNEL_PURPOSE_PARAMS, 'unverified-slack-set-channel-purpose-mutation'),
    'slack.set_channel_topic': guardedSlackMutation('slack.set_channel_topic', 'write', SET_CHANNEL_TOPIC_PARAMS, 'unverified-slack-set-channel-topic-mutation'),
    'slack.unpin_message': guardedSlackMutation('slack.unpin_message', 'destructive', MESSAGE_TS_PARAMS, 'unverified-slack-unpin-message-mutation'),
    'slack.upload_file': guardedSlackMutation('slack.upload_file', 'write', UPLOAD_FILE_PARAMS, 'unverified-slack-upload-file-mutation')
  };

  // ---- Self-registration into the catalog (shipped SW path) ----------------
  // IN-03 note: the head registers descriptor.service as the app subdomain
  // 'app.slack.com' (the first-party origin the spec pins), whereas the breadth
  // opentabs__slack__*.json descriptor records the bare registrable domain
  // 'slack.com'. These are intentionally different fields -- resolve() upgrades
  // dom->T1a on the byte-exact SLUG (not the service string), and the origin-pin
  // uses the spec's origin, so the distinction is cosmetic, not a mismatch.
  if (typeof FsbCapabilityCatalog !== 'undefined' && FsbCapabilityCatalog
      && typeof FsbCapabilityCatalog.registerHandler === 'function') {
    for (var slug in handlers) {
      if (Object.prototype.hasOwnProperty.call(handlers, slug)) {
        FsbCapabilityCatalog.registerHandler(slug, {
          tier: 'T1a',
          handler: handlers[slug],
          origin: handlers[slug].origin,
          params: handlers[slug].params,
          descriptor: { slug: slug, service: 'app.slack.com', sideEffectClass: handlers[slug].sideEffectClass, params: handlers[slug].params }
        });
      }
    }
  }

  global.FsbHandlerSlack = handlers;   // SW importScripts consumer reads this global
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = handlers;         // Node tests require() this
  }
})(typeof globalThis !== 'undefined' ? globalThis : this);
