(function (global) {
  'use strict';

  /**
   * Claude same-origin API head.
   *
   * Reads use Claude's first-party /api paths with same-origin cookies. All but the
   * organization list run in the selected page, for the organization that it has open.
   * Mutations remain guarded fail-closed until live mutation-body UAT records their
   * exact request shape.
   */

  var ORIGIN = 'https://claude.ai';
  var SERVICE = 'claude.ai';
  var API_BASE = ORIGIN + '/api';
  var FALLBACK_CODE = 'RECIPE_DOM_FALLBACK_PENDING';
  var UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
  // A conversation of 2,447 messages has been measured at 8.1 MB.
  var MAX_BYTES = 16 * 1024 * 1024;
  var START_QUERY = '?statsig_hashing_algorithm=djb2';

  var EMPTY_PARAMS = schema({}, []);
  var CONVERSATION_PARAMS = schema({
    conversation_uuid: stringField('UUID of the conversation')
  }, ['conversation_uuid']);
  var PROJECT_PARAMS = schema({
    project_uuid: stringField('Project UUID')
  }, ['project_uuid']);
  var CREATE_CONVERSATION_PARAMS = schema({
    message: stringField('Initial message to send in the new conversation'),
    model: { type: 'string', description: 'Model to use' }
  }, ['message']);
  var CREATE_PROJECT_PARAMS = schema({
    name: stringField('Project name'),
    description: { type: 'string', description: 'Project description' }
  }, ['name']);
  var SEND_MESSAGE_PARAMS = schema({
    conversation_uuid: stringField('UUID of the conversation'),
    message: stringField('Message text to send'),
    model: { type: 'string', description: 'Model to use' }
  }, ['conversation_uuid', 'message']);
  var UPDATE_CONVERSATION_PARAMS = schema({
    conversation_uuid: stringField('UUID of the conversation'),
    name: stringField('New name for the conversation')
  }, ['conversation_uuid', 'name']);
  var UPDATE_PROJECT_PARAMS = schema({
    project_uuid: stringField('Project UUID'),
    name: { type: 'string', description: 'New project name' },
    description: { type: 'string', description: 'New project description' }
  }, ['project_uuid']);

  function schema(properties, required) {
    var out = {
      type: 'object',
      properties: properties || {},
      additionalProperties: false
    };
    if (required && required.length) { out.required = required; }
    return out;
  }

  function stringField(description) {
    return { type: 'string', minLength: 1, description: description };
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
    return typedRecipeError(FALLBACK_CODE, {
      slug: slug,
      reason: reason || 'claude-api-shape-mismatch',
      fellBackToDom: true
    });
  }

  function str(value) {
    return value === undefined || value === null ? '' : String(value);
  }

  function list(value) {
    return Array.isArray(value) ? value : [];
  }

  function isObject(value) {
    return !!value && typeof value === 'object' && !Array.isArray(value);
  }

  function apiSpec(path) {
    return {
      url: API_BASE + path,
      method: 'GET',
      headers: { 'Accept': 'application/json' },
      body: null,
      query: {},
      authStrategy: 'same-origin-cookie',
      origin: ORIGIN,
      extract: '@'
    };
  }

  function resultFailed(result) {
    var status = Number(result && result.status || 0);
    return !result || result.success !== true || result.redirected ||
      status === 401 || status === 403 || status >= 400;
  }

  function parseData(result) {
    if (!result) { return null; }
    if (result.data !== undefined && result.data !== null) { return result.data; }
    if (typeof result.text === 'string' && result.text) {
      try { return JSON.parse(result.text); } catch (e) { return null; }
    }
    return null;
  }

  function errorEnvelope(data) {
    return isObject(data) && (
      data.error === true ||
      isObject(data.error) ||
      Array.isArray(data.errors) ||
      data.success === false
    );
  }

  async function callApi(slug, ctx, path) {
    if (!ctx || typeof ctx.executeBoundSpec !== 'function') {
      return fallback(slug, 'claude-execute-bound-spec-unavailable');
    }
    var result = await ctx.executeBoundSpec(apiSpec(path), ctx.tabId);
    if (resultFailed(result)) { return fallback(slug, 'claude-http-error'); }
    var data = parseData(result);
    if (data === null || data === undefined || errorEnvelope(data)) {
      return fallback(slug, 'claude-api-shape-mismatch');
    }
    return { success: true, result: result, data: data };
  }

  function withData(result, data) {
    return {
      success: true,
      status: result && result.status,
      data: data
    };
  }

  function mapOrganization(o) {
    o = o || {};
    return {
      uuid: str(o.uuid),
      name: str(o.name),
      billing_type: o.billing_type === undefined ? null : o.billing_type,
      capabilities: list(o.capabilities).map(str),
      rate_limit_tier: str(o.rate_limit_tier),
      created_at: str(o.created_at)
    };
  }

  // Runs in the selected page from its source text, so it uses nothing declared outside it.
  async function readOrganizationInPage(request) {
    var kit = globalThis.FsbPageKit.open(request);
    // claude.ai names the organization the user works in here. The cookie is absent when signed out.
    var organization = kit.cookie('lastActiveOrg').toLowerCase();
    if (!organization) { return kit.failure('claude-signed-out', 'RECIPE_LOGGED_OUT'); }
    if (!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(organization)) { return kit.failure('claude-organization-unknown'); }

    // All tabs share the cookie. The page's latest request shows which organization this tab has open now.
    var opened = performance.getEntriesByType('resource').map(function (entry) {
      return /^https:\/\/claude\.ai\/(?:edge-)?api\/(?:organizations|bootstrap)\/([0-9a-f-]{36})(?:[/?]|$)/.exec(entry.name);
    }).filter(Boolean).pop();
    if (opened && opened[1] !== organization) { return kit.failure('claude-tab-organization-differs'); }

    var response = await kit.fetchJson(request.url.replace('{organization}', organization));
    if (!response.success) {
      return request.id && (response.status === 404 || response.status === 410) ? kit.failure('claude-item-unavailable') : response;
    }
    var data = response.data || {};

    function text(value) { return value === undefined || value === null ? '' : String(value); }
    function count(value) { return Number.isFinite(value) ? value : null; }
    function nullable(value) { return value === undefined ? null : value; }
    function isRecord(value) { return kit.isObject(value) && typeof value.uuid === 'string' && !!value.uuid; }
    function areRecords(value) { return Array.isArray(value) && value.every(isRecord); }
    function done(result) { return { success: true, status: response.status, data: result }; }

    function conversation(item) {
      return {
        uuid: item.uuid, name: text(item.name), summary: text(item.summary), model: text(item.model),
        created_at: text(item.created_at), updated_at: text(item.updated_at), is_starred: item.is_starred === true,
        project_uuid: item.project_uuid || (item.project && item.project.uuid) || null
      };
    }

    function message(item) {
      // A reply that used tools has several text blocks. Its own text field is usually empty.
      var blocks = Array.isArray(item.content) ? item.content : [];
      return {
        uuid: item.uuid,
        text: text(item.text) || blocks.filter(function (block) { return block && block.type === 'text'; })
          .map(function (block) { return text(block.text); }).join('\n\n'),
        sender: text(item.sender), index: count(item.index), created_at: text(item.created_at),
        parent_message_uuid: text(item.parent_message_uuid)
      };
    }

    function project(item) {
      return {
        uuid: item.uuid, name: text(item.name), description: text(item.description),
        is_private: item.is_private === true, is_starred: item.is_starred === true,
        created_at: text(item.created_at), updated_at: text(item.updated_at), archived_at: nullable(item.archived_at),
        docs_count: count(item.docs_count), files_count: count(item.files_count)
      };
    }

    if (request.id && data.uuid !== request.id) { return kit.failure('claude-item-mismatch'); }
    if (request.action === 'list_conversations') {
      // Without the flag a list that was cut off would look complete.
      if (!areRecords(data.data) || typeof data.has_more !== 'boolean') { return kit.failure('claude-conversations-shape-mismatch'); }
      return done({ conversations: data.data.map(conversation), has_more: data.has_more });
    }
    if (request.action === 'get_conversation') {
      if (!areRecords(data.chat_messages)) { return kit.failure('claude-conversation-shape-mismatch'); }
      return done(Object.assign(conversation(data), { messages: data.chat_messages.map(message) }));
    }
    if (request.action === 'list_projects') {
      return areRecords(data) ? done({ projects: data.map(project) }) : kit.failure('claude-projects-shape-mismatch');
    }
    if (request.action === 'get_project') { return done({ project: project(data) }); }

    // The remaining reads use the start-up data. It must describe a member of the requested organization.
    var account = data.account;
    var membership = isRecord(account) && Array.isArray(account.memberships) && account.memberships.find(function (item) {
      return item && item.organization && item.organization.uuid === organization;
    });
    if (!membership) { return kit.failure('claude-account-mismatch'); }
    if (request.action === 'get_current_user') {
      return done({ account: {
        uuid: account.uuid, email_address: text(account.email_address), full_name: nullable(account.full_name),
        display_name: nullable(account.display_name), created_at: text(account.created_at), is_verified: account.is_verified === true
      } });
    }

    // The model picker reads model_selector_config, one list per surface. The older list misses newer models.
    var configured = Array.isArray(data.model_selector_config)
      ? data.model_selector_config.flatMap(function (surface) { return surface && Array.isArray(surface.models) ? surface.models : []; })
      : membership.organization.claude_ai_bootstrap_models_config;
    var models = new Map();
    (Array.isArray(configured) ? configured : []).forEach(function (item) {
      var id = item && (item.id || item.model);
      if (!id || models.has(id) || item.disabled === true || item.disabled_reason || item.inactive === true) { return; }
      models.set(id, { model: text(id), name: text(item.name), description: text(item.description) });
    });
    return models.size ? done({ models: Array.from(models.values()) }) : kit.failure('claude-models-missing');
  }

  // The first "*" of the route is the organization, which only the page fills in. A second one is the requested ID.
  function organizationRead(action, params, route, query) {
    var idField = params.required && params.required[0];
    return {
      tier: 'T1a',
      origin: ORIGIN,
      sideEffectClass: 'read',
      params: params,
      boundRead: {
        requests: [{ method: 'GET', origin: ORIGIN, path: route }],
        maxBytes: MAX_BYTES,
        execute: function(args, ctx) {
          var id = idField ? String(args[idField]).toLowerCase() : '';
          if (idField && !UUID.test(id)) { return ctx.failure('invalid-claude-uuid', 'RECIPE_SCHEMA_INVALID'); }
          return ctx.runInPage(readOrganizationInPage, {
            action: action, id: id,
            url: ORIGIN + route.replace('*', '{organization}').replace('*', id) + query
          });
        }
      },
      async handle(args, ctx) {
        if (!ctx || typeof ctx.executeBoundPageRead !== 'function') {
          return fallback('claude.' + action, 'claude-page-read-primitive-unavailable');
        }
        return ctx.executeBoundPageRead({
          origin: ctx.origin, namespace: 'claude', action: action, args: args || {}
        }, ctx.tabId);
      }
    };
  }

  function guarded(slug, params, sideEffectClass, reason) {
    return {
      tier: 'T1a',
      origin: ORIGIN,
      sideEffectClass: sideEffectClass || 'write',
      params: params,
      async handle() {
        return fallback(slug, reason);
      }
    };
  }

  var handlers = {
    'claude.list_organizations': {
      tier: 'T1a',
      origin: ORIGIN,
      sideEffectClass: 'read',
      params: EMPTY_PARAMS,
      async handle(_args, ctx) {
        var slug = 'claude.list_organizations';
        var api = await callApi(slug, ctx, '/organizations');
        if (!api || api.success === false) { return api; }
        if (!Array.isArray(api.data)) { return fallback(slug, 'claude-organizations-shape-mismatch'); }
        return withData(api.result, { organizations: api.data.map(mapOrganization) });
      }
    },
    'claude.get_current_user': organizationRead('get_current_user', EMPTY_PARAMS, '/api/bootstrap/*/app_start', START_QUERY),
    'claude.list_models': organizationRead('list_models', EMPTY_PARAMS, '/api/bootstrap/*/app_start', START_QUERY),
    // One request with this limit returns the whole conversation list; the answer says when it does not.
    'claude.list_conversations': organizationRead('list_conversations', EMPTY_PARAMS,
      '/api/organizations/*/chat_conversations_v2', '?limit=10000&offset=0'),
    // As when claude.ai opens a conversation, the strong read includes a message that was just sent.
    'claude.get_conversation': organizationRead('get_conversation', CONVERSATION_PARAMS,
      '/api/organizations/*/chat_conversations/*', '?tree=True&rendering_mode=messages&render_all_tools=true&consistency=strong'),
    'claude.list_projects': organizationRead('list_projects', EMPTY_PARAMS, '/api/organizations/*/projects', ''),
    'claude.get_project': organizationRead('get_project', PROJECT_PARAMS, '/api/organizations/*/projects/*', ''),

    'claude.create_conversation': guarded('claude.create_conversation', CREATE_CONVERSATION_PARAMS, 'write', 'unverified-claude-create-conversation-mutation'),
    'claude.create_project': guarded('claude.create_project', CREATE_PROJECT_PARAMS, 'write', 'unverified-claude-create-project-mutation'),
    'claude.delete_conversation': guarded('claude.delete_conversation', CONVERSATION_PARAMS, 'destructive', 'unverified-claude-delete-conversation-mutation'),
    'claude.delete_project': guarded('claude.delete_project', PROJECT_PARAMS, 'destructive', 'unverified-claude-delete-project-mutation'),
    'claude.send_message': guarded('claude.send_message', SEND_MESSAGE_PARAMS, 'write', 'unverified-claude-send-message-mutation'),
    'claude.update_conversation': guarded('claude.update_conversation', UPDATE_CONVERSATION_PARAMS, 'write', 'unverified-claude-update-conversation-mutation'),
    'claude.update_project': guarded('claude.update_project', UPDATE_PROJECT_PARAMS, 'write', 'unverified-claude-update-project-mutation')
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

  global.FsbHandlerClaude = handlers;
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = handlers;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this);
