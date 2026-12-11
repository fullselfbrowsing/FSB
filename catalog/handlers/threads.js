(function (global) {
  'use strict';

  // The old web request has no supported post lookup contract.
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

  function unavailableRead() {
    return {
      tier: 'T1a',
      origin: ORIGIN,
      sideEffectClass: 'read',
      executionAvailable: false,
      params: THREAD_PARAMS,
      async handle() {
        return fallback('threads.get_thread', 'threads-post-transport-unconfirmed');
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
    'threads.get_thread': unavailableRead(),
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
