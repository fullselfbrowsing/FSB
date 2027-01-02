(function (global) {
  'use strict';

  /**
   * ChatGPT READ head for the web app's own backend.
   *
   * Each read runs in the selected page. It takes the access token from the session
   * endpoint, checks that the token belongs to the user and workspace the page shows, and
   * sends one GET. The GPT store read can add one or two GETs for each category. Conversation
   * and custom-instruction writes are not in this handler.
   */

  var ORIGIN = 'https://chatgpt.com';
  var SERVICE = 'chatgpt.com';
  // The conversation endpoint returns every branch of a chat, and long chats exceed the default limit.
  var MAX_CONVERSATION_BYTES = 32 * 1024 * 1024;
  var INT_LIMIT = 9007199254740991;

  var EMPTY_PARAMS = schema({});
  var CONVERSATION_PARAMS = schema({
    conversation_id: { type: 'string', minLength: 1, description: 'Conversation ID (UUID)' }
  }, ['conversation_id']);
  var GPT_PARAMS = schema({
    gpt_id: { type: 'string', minLength: 1, description: 'GPT ID (for example, g-alKfVrz9K)' }
  }, ['gpt_id']);
  var DISCOVER_GPTS_PARAMS = schema({
    cursor: integerSchema('Pagination cursor', 0),
    limit: integerSchema('Number of results per category', 1, 50),
    locale: { type: 'string', description: 'Locale for results' }
  });
  var LIST_CONVERSATIONS_PARAMS = schema({
    offset: integerSchema('Pagination offset', 0),
    limit: integerSchema('Number of conversations to return', 1, 100),
    order: { type: 'string', enum: ['updated', 'created'], description: 'Sort order' }
  });
  var LIST_SHARED_CONVERSATIONS_PARAMS = schema({
    offset: integerSchema('Pagination offset', 0),
    limit: integerSchema('Number of shared conversations to return', 1, 100)
  });
  var SEARCH_CONVERSATIONS_PARAMS = schema({
    query: { type: 'string', minLength: 1, description: 'Search query text' },
    limit: integerSchema('Maximum results to return', 1, 100)
  }, ['query']);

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

  // Runs in the selected page and declares everything it uses, so the access token stays there.
  async function readBackendInPage(request) {
    var kit = globalThis.FsbPageKit.open(request);
    var args = kit.args;
    var isObject = kit.isObject;

    function str(value) { return value === undefined || value === null ? '' : String(value); }
    function num(value) { return Number.isFinite(Number(value)) ? Number(value) : 0; }
    function list(value) { return Array.isArray(value) ? value : []; }
    // The backend sends Unix seconds in some fields and ISO 8601 text in others.
    function time(value) {
      if (typeof value !== 'number') { return str(value); }
      return value > 0 ? new Date(value * 1000).toISOString() : '';
    }

    // As in the web app, the token's claims come before the fields beside it.
    function identity(session) {
      var claims = kit.jwtClaims(session?.accessToken)?.['https://api.openai.com/auth'];
      return {
        accountId: claims?.chatgpt_account_id || claims?.account_id || session?.account?.id,
        userId: claims?.user_id || claims?.chatgpt_user_id || session?.user?.id
      };
    }

    function mapConversationListItem(c) {
      return {
        id: str(c.id || c.conversation_id),
        title: str(c.title),
        create_time: time(c.create_time),
        update_time: time(c.update_time),
        is_archived: c.is_archived === true,
        is_starred: c.is_starred === true,
        gizmo_id: str(c.gizmo_id),
        snippet: str(c.snippet || c.payload?.snippet)
      };
    }

    function mapGpt(g) {
      return {
        id: str(g.id),
        name: str(g.display?.name),
        description: str(g.display?.description),
        short_url: str(g.short_url),
        author_name: str(g.author?.display_name),
        num_interactions: num(g.num_interactions),
        tags: list(g.tags).map(str),
        created_at: str(g.created_at),
        updated_at: str(g.updated_at)
      };
    }

    // The messages from the start of the chat to its current node, without the abandoned branches.
    function activeMessages(data) {
      var parents = new Map();
      Object.entries(data.mapping).forEach(function (entry) {
        list(entry[1].children).forEach(function (child) { parents.set(child, entry[0]); });
      });
      var branch = new Set();
      for (var id = data.current_node; id && !branch.has(id); id = parents.get(id)) { branch.add(id); }
      return Array.from(branch).reverse().map(function (nodeId) {
        return data.mapping[nodeId].message;
      }).filter(function (message) {
        return list(message?.content?.parts).length > 0;
      }).map(function (message) {
        return {
          id: str(message.id),
          role: str(message.author?.role),
          content_type: str(message.content.content_type),
          text: message.content.parts.filter(function (part) { return typeof part === 'string'; }).join('\n'),
          model: str(message.metadata?.model_slug),
          create_time: time(message.create_time)
        };
      }).filter(function (message) { return message.text || message.role !== 'system'; });
    }

    function projectPage(data) {
      return Array.isArray(data.items) && {
        // The web app also leaves out rows without an ID.
        conversations: data.items.filter(function (item) { return typeof item?.id === 'string'; }).map(mapConversationListItem),
        total: Number.isFinite(data.total) ? data.total : null
      };
    }

    // Sends one GET for the current account. missing is the reason to report when the route names something that is gone.
    async function get(path, query, missing) {
      var url = new URL(path, request.origin);
      url.search = new URLSearchParams(query);
      var response = await kit.fetchJson(url.href, {
        headers: { 'Authorization': 'Bearer ' + session.data.accessToken, 'ChatGPT-Account-Id': current.accountId },
        timeoutMs: 25000
      });
      if (missing && (response.status === 404 || response.status === 410)) { return kit.failure(missing); }
      var refused = response.success && (!isObject(response.data) || response.data.error || response.data.detail);
      return refused ? kit.failure('chatgpt-backend-shape-mismatch') : response;
    }

    // Each entry returns its request, or a reason for refusing the arguments. project returns the result, a failure,
    // a reason for refusing the response, or false when the shape is wrong.
    var reads = {
      discover_gpts: function () {
        // The store sends each category's first page. It has no cursor for the whole list.
        if (args.cursor) { return 'chatgpt-store-has-no-cursor'; }
        var limit = args.limit || 10;
        // The lists also hold projects, which the store page leaves out.
        function gptsOf(items) {
          return items.map(function (item) { return item.resource.gizmo; })
            .filter(function (gizmo) { return gizmo.gizmo_type !== 'snorlax'; });
        }
        async function categoryPage(cut, locale, cursor) {
          var own = await get(request.path + '/' + encodeURIComponent(cut.info.id), Object.assign({ limit: limit },
            locale && { locale: locale }, cursor && { cursor: cursor }), 'chatgpt-category-not-found');
          if (!own.success) { return own; }
          return Array.isArray(own.data.list?.items) ? own : kit.failure('chatgpt-backend-shape-mismatch');
        }
        return {
          project: async function (data) {
            if (!Array.isArray(data.cuts)) { return false; }
            var categories = await Promise.all(data.cuts.map(async function (cut) {
              // Only the list of a single category takes a locale, so a locale starts each category again.
              var list = args.locale ? { items: [] } : cut.list;
              // The web app continues a category in its own language, or else in that of the store.
              var locale = args.locale || (cut.info.locale ?? data.locale);
              var gpts = gptsOf(list.items);
              if (args.locale || (list.cursor && gpts.length < limit)) {
                // As in the web app, the next page is added to the first, and an empty page is followed once.
                var next = await categoryPage(cut, locale, list.cursor);
                if (next.success && !next.data.list.items.length && next.data.list.cursor) {
                  next = await categoryPage(cut, locale, next.data.list.cursor);
                }
                if (!next.success) { return next; }
                list = next.data.list;
                gpts = gpts.concat(gptsOf(list.items));
              }
              return { title: str(cut.info.title), gpts: gpts.slice(0, limit).map(mapGpt), has_more: gpts.length > limit || !!list.cursor };
            }));
            return categories.find(function (category) { return category.success === false; }) || { categories: categories };
          }
        };
      },
      get_account_info: function () {
        return {
          project: function (data) {
            if (!isObject(data.accounts)) { return false; }
            // A workspace can come without an ID of its own. The web app then takes the key it is listed under.
            var entry = Object.entries(data.accounts).find(function (item) {
              return item[1].account && (item[1].account.account_id ?? item[0]) === current.accountId;
            })?.[1];
            if (!entry) { return 'chatgpt-account-not-listed'; }
            // As in the web app, the session says whether the account is paid, and otherwise its plan does.
            var account = session.data.account?.id === current.accountId ? session.data.account : {};
            return isObject(entry.entitlement) && {
              plan_type: str(entry.entitlement.subscription_plan),
              is_paid: entry.is_paid ?? account.isPaid ?? !/^$|free|guest|unknown/.test(str(entry.account.plan_type)),
              features: list(entry.features).map(str)
            };
          }
        };
      },
      get_beta_features: function () {
        return {
          project: function (data) {
            var flags = Object.entries(data).filter(function (entry) { return typeof entry[1] === 'boolean'; });
            return flags.length > 0 && { features: Object.fromEntries(flags) };
          }
        };
      },
      get_conversation: function () {
        if (!/^[\w-]+$/.test(args.conversation_id)) { return 'chatgpt-invalid-conversation-id'; }
        return {
          id: args.conversation_id,
          missing: 'chatgpt-conversation-not-found',
          project: function (data) {
            if (data.conversation_id !== args.conversation_id) { return 'chatgpt-conversation-mismatch'; }
            return isObject(data.mapping?.[data.current_node]) && {
              conversation: {
                id: data.conversation_id,
                title: str(data.title),
                create_time: time(data.create_time),
                update_time: time(data.update_time),
                is_archived: data.is_archived === true,
                is_starred: data.is_starred === true,
                default_model: str(data.default_model_slug),
                messages: activeMessages(data)
              }
            };
          }
        };
      },
      get_current_user: function () {
        return {
          project: function (data) {
            if (data.id !== current.userId) { return 'chatgpt-user-mismatch'; }
            return {
              user: {
                id: data.id,
                email: str(data.email),
                name: str(data.name),
                picture: str(data.picture),
                country: str(data.country),
                created: time(data.created)
              }
            };
          }
        };
      },
      get_custom_instructions: function () {
        return {
          project: function (data) {
            // The settings page now splits "about you" into three fields. The about_* names come from its earlier form.
            var about = [['Nickname', data.name_user_message], ['Occupation', data.role_user_message],
              ['More about you', data.other_user_message]];
            return Object.keys(data).some(function (key) { return /_(?:user|model)_message$/.test(key); }) && {
              // The web app treats a missing flag as on.
              enabled: data.enabled !== false,
              about_user: str(data.about_user_message) || about.filter(function (field) { return field[1]; })
                .map(function (field) { return field.join(': '); }).join('\n'),
              about_model: str(data.about_model_message || data.traits_model_message)
            };
          }
        };
      },
      get_gpt: function () {
        // A GPT link carries a name after the ID, as in g-alKfVrz9K-canva. The ID of a business agent starts with g-_,
        // and that of a project with g-p-, which can be followed by a UUID.
        var id = /^(g-(?:p-[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}|(?:p-)?\w+))(?:-|$)/.exec(args.gpt_id)?.[1];
        if (!id) { return 'chatgpt-invalid-gpt-id'; }
        return {
          id: id,
          missing: 'chatgpt-gpt-not-found',
          project: function (data) {
            if (!isObject(data.gizmo)) { return false; }
            return data.gizmo.id === id ? { gpt: mapGpt(data.gizmo) } : 'chatgpt-gpt-mismatch';
          }
        };
      },
      get_memories: function () {
        return {
          query: { include_memory_entries: true },
          project: function (data) {
            return Array.isArray(data.memories) && {
              memories: data.memories.map(function (memory) {
                return {
                  id: str(memory.id),
                  content: str(memory.content),
                  created_at: time(memory.created_at || memory.created_timestamp),
                  updated_at: time(memory.updated_at)
                };
              }),
              memory_max_tokens: num(data.memory_max_tokens),
              memory_num_tokens: num(data.memory_num_tokens)
            };
          }
        };
      },
      get_prompt_library: function () {
        return {
          project: function (data) {
            return Array.isArray(data.items) && {
              prompts: data.items.map(function (prompt) {
                return {
                  id: str(prompt.id),
                  title: str(prompt.title),
                  description: str(prompt.description),
                  prompt: str(prompt.prompt),
                  category: str(prompt.category)
                };
              })
            };
          }
        };
      },
      list_conversations: function () {
        return {
          query: { offset: args.offset || 0, limit: args.limit || 28, order: args.order || 'updated' },
          project: projectPage
        };
      },
      list_models: function () {
        return {
          // What the web app asks for when it fills the model picker of a chat.
          query: { iim: false, include_icons: false, is_gizmo: false },
          project: function (data) {
            return Array.isArray(data.models) && {
              models: data.models.map(function (model) {
                return {
                  slug: str(model.slug),
                  title: str(model.title),
                  max_tokens: num(model.max_tokens),
                  tags: list(model.tags).map(str),
                  enabled_tools: list(model.enabled_tools).map(str)
                };
              }),
              default_model: str(data.default_model_slug)
            };
          }
        };
      },
      list_shared_conversations: function () {
        return {
          query: { offset: args.offset || 0, limit: args.limit || 25, order: 'created' },
          project: projectPage
        };
      },
      search_conversations: function () {
        var limit = args.limit || 28;
        return {
          query: { query: args.query, limit: limit },
          project: function (data) {
            return Array.isArray(data.items) && {
              conversations: data.items.slice(0, limit).map(mapConversationListItem),
              cursor: str(data.cursor),
              has_more: data.items.length > limit || !!data.cursor
            };
          }
        };
      }
    };

    // The session the page was loaded with. The session endpoint can already name another user or workspace when the
    // user changed it in another tab, because this page reloads only when it is shown again.
    var page = kit.parseJson(document.getElementById('client-bootstrap')?.textContent);
    if (page?.authStatus === 'logged_out') { return kit.failure('chatgpt-signed-out', 'RECIPE_LOGGED_OUT'); }
    var read = reads[request.action]();
    if (typeof read === 'string') { return kit.failure(read, 'RECIPE_SCHEMA_INVALID'); }

    var session = await kit.fetchJson('/api/auth/session');
    if (!session.success) { return session; }
    // A signed-out session is an object without a token. An expired one names an error.
    if (!session.data?.accessToken || session.data.error) { return kit.failure('chatgpt-signed-out', 'RECIPE_LOGGED_OUT'); }
    var shown = identity(page?.session);
    var current = identity(session.data);
    if (!shown.accountId || !shown.userId) { return kit.failure('chatgpt-page-account-unknown'); }
    if (shown.accountId !== current.accountId || shown.userId !== current.userId) { return kit.failure('chatgpt-account-mismatch'); }

    var response = await get(request.path.replace('*', read.id), read.query, read.missing);
    if (!response.success) { return response; }
    var data = await read.project(response.data);
    if (!isObject(data)) { return kit.failure(data || 'chatgpt-backend-shape-mismatch'); }
    return data.success === false ? data : { success: true, status: response.status, data: data };
  }

  function getRule(path) {
    return { method: 'GET', origin: ORIGIN, path: path };
  }

  function readHandler(action, params, path, contract) {
    return {
      tier: 'T1a',
      origin: ORIGIN,
      sideEffectClass: 'read',
      params: params,
      boundRead: Object.assign({
        requests: ['/api/auth/session', path].map(getRule),
        execute: function (args, ctx) {
          return ctx.runInPage(readBackendInPage, { action: action, args: args, path: path });
        }
      }, contract),
      handle: function (args, ctx) {
        return ctx.executeBoundPageRead({ origin: ctx.origin, namespace: 'chatgpt', action: action, args: args || {} }, ctx.tabId);
      }
    };
  }

  var handlers = {
    'chatgpt.discover_gpts': readHandler('discover_gpts', DISCOVER_GPTS_PARAMS, '/public-api/gizmos/discovery',
      { requests: ['/api/auth/session', '/public-api/gizmos/discovery', '/public-api/gizmos/discovery/*'].map(getRule) }),
    'chatgpt.get_account_info': readHandler('get_account_info', EMPTY_PARAMS, '/backend-api/accounts/check/v4-2023-04-27'),
    'chatgpt.get_beta_features': readHandler('get_beta_features', EMPTY_PARAMS, '/backend-api/settings/beta_features'),
    'chatgpt.get_conversation': readHandler('get_conversation', CONVERSATION_PARAMS, '/backend-api/conversation/*',
      { maxBytes: MAX_CONVERSATION_BYTES }),
    'chatgpt.get_current_user': readHandler('get_current_user', EMPTY_PARAMS, '/backend-api/me'),
    'chatgpt.get_custom_instructions': readHandler('get_custom_instructions', EMPTY_PARAMS, '/backend-api/user_system_messages'),
    'chatgpt.get_gpt': readHandler('get_gpt', GPT_PARAMS, '/backend-api/gizmos/*'),
    'chatgpt.get_memories': readHandler('get_memories', EMPTY_PARAMS, '/backend-api/memories'),
    'chatgpt.get_prompt_library': readHandler('get_prompt_library', EMPTY_PARAMS, '/backend-api/prompt_library/'),
    'chatgpt.list_conversations': readHandler('list_conversations', LIST_CONVERSATIONS_PARAMS, '/backend-api/conversations'),
    'chatgpt.list_models': readHandler('list_models', EMPTY_PARAMS, '/backend-api/models'),
    'chatgpt.list_shared_conversations': readHandler('list_shared_conversations', LIST_SHARED_CONVERSATIONS_PARAMS,
      '/backend-api/shared_conversations'),
    'chatgpt.search_conversations': readHandler('search_conversations', SEARCH_CONVERSATIONS_PARAMS,
      '/backend-api/conversations/search')
  };

  function registerAll() {
    var catalog = global.FsbCapabilityCatalog;
    if (!catalog || typeof catalog.registerHandler !== 'function') { return; }
    for (var slug in handlers) {
      if (!Object.prototype.hasOwnProperty.call(handlers, slug)) { continue; }
      catalog.registerHandler(slug, {
        tier: 'T1a',
        handler: handlers[slug],
        origin: ORIGIN,
        params: handlers[slug].params,
        descriptor: {
          slug: slug,
          service: SERVICE,
          sideEffectClass: 'read',
          params: handlers[slug].params
        }
      });
    }
  }

  global.FsbHandlerChatgpt = handlers;
  registerAll();

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = handlers;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this);
