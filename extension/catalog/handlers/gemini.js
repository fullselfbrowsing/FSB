(function (global) {
  'use strict';

  /**
   * Gemini same-origin READ head.
   *
   * Reads run in the selected gemini.google.com page. Conversation mutations stay
   * guarded fail-closed until live mutation-body UAT records the volatile body
   * shape, token carriers, consent behavior, and redaction proof.
   */

  var ORIGIN = 'https://gemini.google.com';
  var SERVICE = 'gemini.google.com';
  var FALLBACK_CODE = 'RECIPE_DOM_FALLBACK_PENDING';

  var EMPTY_PARAMS = schema({}, []);
  var CONVERSATION_PARAMS = schema({
    conversation_id: { type: 'string', description: 'Expected ID of the open Gemini conversation' }
  }, []);
  var CREATE_CONVERSATION_PARAMS = schema({
    text: { type: 'string', minLength: 1, description: 'Initial message text to start the conversation' },
    model_id: { type: 'string', description: 'Model ID to use' }
  }, ['text']);
  var SEND_MESSAGE_PARAMS = schema({
    text: { type: 'string', minLength: 1, description: 'Message text to send to Gemini' },
    conversation_id: { type: 'string', description: 'Conversation ID to continue' },
    response_id: { type: 'string', description: 'Response ID from the previous turn' },
    response_choice_id: { type: 'string', description: 'Response choice ID from the previous turn' },
    model_id: { type: 'string', description: 'Model ID to use' }
  }, ['text']);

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
    return typedRecipeError(FALLBACK_CODE, {
      slug: slug,
      reason: reason || 'gemini-auth-or-shape-mismatch',
      fellBackToDom: true
    });
  }

  // Runs in the page, so the page token never leaves it. otAQ7b is GetUserStatus in Gemini's own client.
  // The answer is positional: 0 default mode, 14 account status, 15 models, 17 capabilities, 24 picker policy.
  async function readModelsInPage(request) {
    var kit = globalThis.FsbPageKit.open(request);
    var signedOut = kit.failure('gemini-signed-out', 'RECIPE_LOGGED_OUT');
    var script = kit.inlineScripts('WIZ_global_data').find(function (text) {
      return /^\s*window\.WIZ_global_data\s*=/.test(text);
    }) || '';
    var page = kit.parseJson(script.slice(script.indexOf('=') + 1).replace(/;\s*$/, ''));
    if (!kit.isObject(page)) { return kit.failure('gemini-page-state-missing'); }
    if (!page.SNlM0e) { return signedOut; }

    // The page's RPC base carries the account index, as its address does. /u/1/ is the second account.
    var base = /^(?:\/u\/(\d+))?\/_\/BardChatUi\/$/.exec(page.eptZe);
    var shown = /^\/u\/(\d+)(?:\/|$)/.exec(globalThis.location.pathname);
    if (!base || Number(base[1] || 0) !== Number(shown ? shown[1] : 0)) { return kit.failure('gemini-account-mismatch'); }

    var query = new URLSearchParams({ rpcids: 'otAQ7b', 'source-path': globalThis.location.pathname,
      bl: page.cfb2h || '', 'f.sid': page.FdrFJe || '', hl: 'en', rt: 'c' });
    var authuser = new URLSearchParams(globalThis.location.search).get('authuser');
    if (authuser) { query.set('authuser', authuser); }
    var response = await kit.fetchText(page.eptZe + 'data/batchexecute?' + query, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8',
        'X-Same-Domain': '1',
        'x-goog-ext-525001261-jspb': '[1,null,null,null,null,null,null,null,[4,5,6,8]]',
        'x-goog-ext-73010989-jspb': '[0]'
      },
      body: new URLSearchParams({ 'f.req': '[[["otAQ7b","[]",null,"generic"]]]', at: page.SNlM0e }).toString()
    });
    // Google refuses an old page token with 400. The app renews its copy in memory, out of reach here.
    if (response.status === 400) { return kit.failure('gemini-reload-page'); }
    // Gemini's client takes 403 on this call as signed out. In a frame the same refusal is code 7.
    if (response.status === 403) { return signedOut; }
    if (!response.success) { return response; }

    // Each frame is one line. The other lines hold the frame lengths.
    var row = response.text.split('\n').flatMap(function (line) {
      return line.startsWith('[[') && kit.parseJson(line) || [];
    }).find(function (item) { return item[0] === 'wrb.fr' && item[1] === 'otAQ7b'; });
    if (row && row[2] === null && Array.isArray(row[5]) && row[5][0] === 7) { return signedOut; }
    var answer = row && typeof row[2] === 'string' ? kit.parseJson(row[2]) : null;
    if (!Array.isArray(answer)) { return kit.failure('gemini-models-refused'); }
    // An expired session still gets the models of a visitor.
    if (answer[14] === 1016) { return signedOut; }
    // 1040 is an account that has not accepted the terms. Gemini's client still serves it when the page sets this flag.
    var termsWaived = answer[14] === 1040 && page.lYMXHb === true;
    if (answer[14] && answer[14] !== 1000 && !termsWaived) { return kit.failure('gemini-account-restricted'); }

    // With capability 201 Gemini's picker follows the policy, where a model with a variant key has no row at 15.
    // Its header holds the key at 3, name at 4, description at 5 and an upgrade lock at 14. Surface 1 or none is Chat.
    var policy = Array.isArray(answer[17]) && answer[17].includes(201) && answer[24] && answer[24][1] || [];
    var variants = policy.filter(function (entry) {
      var surfaces = entry[3] || [];
      // The picker hides keys with this prefix.
      return entry[0][3] && !entry[0][14] && (!surfaces.length || surfaces.includes(1)) && !/^remy_p13n_/.test(entry[0][3]);
    }).map(function (entry) { return entry[0].slice(3, 6); });
    var models = Array.isArray(answer[15]) ? answer[15].concat(variants) : null;
    if (!models || !models.length || !models.every(function (model) {
      return Array.isArray(model) && model[0] && typeof model[0] === 'string' && model[1] && typeof model[1] === 'string';
    })) { return kit.failure('gemini-models-missing'); }
    // A row at 15 keeps its mode at 17.
    var chosen = Math.max(0, models.findIndex(function (model) { return model[17] === answer[0]; }));
    return { success: true, status: response.status, data: { models: models.map(function (model, index) {
      return { id: model[0], display_name: model[1], description: model[2] || '', is_default: index === chosen };
    }) } };
  }

  function readHandler(slug, params, run) {
    return {
      tier: 'T1a',
      origin: ORIGIN,
      sideEffectClass: 'read',
      params: params || EMPTY_PARAMS,
      async handle(args, ctx) {
        try {
          return await run(args || {}, ctx || {}, slug);
        } catch (_err) {
          return fallback(slug, 'gemini-handler-map-failed');
        }
      }
    };
  }

  function guarded(slug, params, reason) {
    return {
      tier: 'T1a',
      origin: ORIGIN,
      sideEffectClass: 'write',
      params: params || EMPTY_PARAMS,
      async handle() {
        return fallback(slug, reason);
      }
    };
  }

  function conversationRead(action, params) {
    var slug = 'gemini.' + action;
    return readHandler(slug, params, async function(args, ctx) {
      if (typeof ctx.executeBoundPageRead !== 'function') {
        return fallback(slug, 'gemini-page-read-primitive-unavailable');
      }
      return ctx.executeBoundPageRead({ origin: ORIGIN, namespace: 'gemini', action: action, args: args }, ctx.tabId);
    });
  }

  var handlers = {
    'gemini.get_current_user': readHandler('gemini.get_current_user', EMPTY_PARAMS, async function(args, ctx, slug) {
      if (typeof ctx?.executeBoundPageRead !== 'function') {
        return fallback(slug, 'gemini-page-read-primitive-unavailable');
      }
      return ctx.executeBoundPageRead({ origin: ORIGIN, namespace: 'gemini', action: 'get_current_user', args: args }, ctx.tabId);
    }),
    'gemini.list_models': {
      tier: 'T1a',
      origin: ORIGIN,
      sideEffectClass: 'read',
      params: EMPTY_PARAMS,
      boundRead: {
        requests: ['', '/u/*'].map(function (account) {
          return { method: 'POST', origin: ORIGIN, path: account + '/_/BardChatUi/data/batchexecute',
            query: { rpcids: ['otAQ7b'] }, purpose: 'GetUserStatus returns the account status and its models' };
        }),
        execute: function (_args, ctx) { return ctx.runInPage(readModelsInPage); }
      },
      handle: function (args, ctx) {
        return ctx.executeBoundPageRead({ origin: ctx.origin, namespace: 'gemini', action: 'list_models', args: args || {} }, ctx.tabId);
      }
    },
    'gemini.list_conversations': conversationRead('list_conversations', EMPTY_PARAMS),
    'gemini.get_conversation': conversationRead('get_conversation', CONVERSATION_PARAMS),
    'gemini.create_conversation': guarded(
      'gemini.create_conversation',
      CREATE_CONVERSATION_PARAMS,
      'unverified-gemini-create-conversation-mutation'
    ),
    'gemini.send_message': guarded(
      'gemini.send_message',
      SEND_MESSAGE_PARAMS,
      'unverified-gemini-send-message-mutation'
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

  global.FsbHandlerGemini = handlers;
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = handlers;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this);
