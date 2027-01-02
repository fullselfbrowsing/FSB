(function (global) {
  'use strict';

  /**
   * Figma same-origin API READ head.
   *
   * Figma's web app serves its internal API from the first-party
   * https://www.figma.com/api path. Account reads bind to the selected tab.
   * Other reads use same-origin credentials and shape guards. File/comment
   * mutations remain guarded fail-closed until live mutation-body UAT records the
   * exact request safety evidence.
   */

  var FIGMA_ORIGIN = 'https://www.figma.com';
  var FIGMA_SERVICE = 'figma.com';
  var API_BASE = FIGMA_ORIGIN + '/api';
  var FALLBACK_CODE = 'RECIPE_DOM_FALLBACK_PENDING';

  var EMPTY_PARAMS = schema({}, []);
  var FILE_KEY_PARAMS = schema({
    file_key: stringField('Figma file key')
  }, ['file_key']);
  var TEAM_PARAMS = schema({
    team_id: stringField('Figma team ID')
  }, ['team_id']);
  var FOLDER_PARAMS = schema({
    folder_id: stringField('Figma folder or project ID')
  }, ['folder_id']);
  var CREATE_FILE_PARAMS = schema({
    name: stringField('Name for the new file'),
    folder_id: stringField('Folder or project ID to create the file in'),
    editor_type: { type: 'string', description: 'Editor type: design, figjam, or slides' }
  }, ['name', 'folder_id']);
  var UPDATE_FILE_PARAMS = schema({
    file_key: stringField('Figma file key'),
    name: { type: 'string', description: 'New file name' },
    description: { type: 'string', description: 'New file description' }
  }, ['file_key']);
  var POST_COMMENT_PARAMS = schema({
    file_key: stringField('Figma file key'),
    message: stringField('Comment text to post')
  }, ['file_key', 'message']);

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
      reason: reason || 'figma-auth-or-shape-mismatch',
      fellBackToDom: true
    });
  }

  function encodeSegment(value) {
    return encodeURIComponent(String(value || ''));
  }

  function apiSpec(path) {
    return {
      url: API_BASE + path,
      method: 'GET',
      headers: { 'Accept': 'application/json' },
      body: null,
      query: {},
      authStrategy: 'same-origin-cookie',
      origin: FIGMA_ORIGIN,
      extract: '@'
    };
  }

  function isObject(value) {
    return !!value && typeof value === 'object' && !Array.isArray(value);
  }

  function list(value) {
    return Array.isArray(value) ? value : [];
  }

  function str(value) {
    return value === undefined || value === null ? '' : String(value);
  }

  function resultFailed(result) {
    var status = Number(result && result.status || 0);
    return !result || result.success !== true || result.redirected || status === 401 || status === 403 || status >= 400;
  }

  function looksLikeError(data) {
    return isObject(data) && (
      data.error === true ||
      typeof data.message === 'string' ||
      Array.isArray(data.errors) ||
      data.success === false
    );
  }

  function metaOf(data) {
    return isObject(data) && Object.prototype.hasOwnProperty.call(data, 'meta') ? data.meta : data;
  }

  function withData(result, data) {
    var out = {};
    for (var key in result) {
      if (Object.prototype.hasOwnProperty.call(result, key)) { out[key] = result[key]; }
    }
    out.data = data;
    return out;
  }

  function mapFile(f) {
    f = f || {};
    return {
      key: str(f.key),
      name: str(f.name),
      description: f.description === undefined ? null : f.description,
      editor_type: str(f.editor_type || 'design'),
      team_id: str(f.team_id),
      folder_id: str(f.folder_id),
      creator_id: str(f.creator_id),
      created_at: str(f.created_at),
      updated_at: str(f.updated_at),
      thumbnail_url: f.thumbnail_url === undefined ? null : f.thumbnail_url,
      url: str(f.url || f.edit_url),
      link_access: str(f.link_access),
      trashed_at: f.trashed_at === undefined ? null : f.trashed_at
    };
  }

  function mapProject(p) {
    p = p || {};
    return {
      id: str(p.id),
      name: str(p.name)
    };
  }

  function mapComponent(c) {
    c = c || {};
    return {
      key: str(c.key),
      name: str(c.name),
      description: str(c.description),
      node_id: str(c.node_id),
      thumbnail_url: c.thumbnail_url === undefined ? null : c.thumbnail_url,
      containing_frame: str(c.containing_frame && c.containing_frame.name),
      created_at: str(c.created_at),
      updated_at: str(c.updated_at)
    };
  }

  function mapVersion(v) {
    v = v || {};
    return {
      id: str(v.id),
      created_at: str(v.created_at),
      label: str(v.label),
      description: str(v.description),
      user_handle: str(v.user && v.user.handle)
    };
  }

  function mapComment(c) {
    c = c || {};
    return {
      id: str(c.id),
      message: str(c.message),
      user_id: str(c.user_id || (c.user && c.user.id)),
      user_handle: str(c.user_handle || (c.user && c.user.handle)),
      created_at: str(c.created_at),
      resolved_at: c.resolved_at === undefined ? null : c.resolved_at,
      parent_id: c.parent_id === undefined || c.parent_id === null ? null : str(c.parent_id)
    };
  }

  function parseApiData(result, slug) {
    if (resultFailed(result)) { return fallback(slug, 'figma-http-auth-or-rot'); }
    var data = result.data;
    if ((!isObject(data) && !Array.isArray(data)) || looksLikeError(data)) {
      return fallback(slug, 'figma-api-error-envelope');
    }
    return data;
  }

  async function callApi(slug, ctx, path) {
    if (!ctx || typeof ctx.executeBoundSpec !== 'function') {
      return fallback(slug, 'figma-execute-bound-spec-unavailable');
    }
    var result = await ctx.executeBoundSpec(apiSpec(path), ctx.tabId);
    var data = parseApiData(result, slug);
    if (data && data.success === false) { return data; }
    return { result: result, data: data };
  }

  function readHandler(slug, params, run) {
    return {
      tier: 'T1a',
      origin: FIGMA_ORIGIN,
      sideEffectClass: 'read',
      params: params || EMPTY_PARAMS,
      async handle(args, ctx) {
        try {
          return await run(args || {}, ctx || {}, slug);
        } catch (_err) {
          return fallback(slug, 'figma-handler-map-failed');
        }
      }
    };
  }

  function accountRead(slug, params) {
    return readHandler(slug, params, function(args, ctx) {
      if (typeof ctx.executeBoundPageRead !== 'function') {
        return fallback(slug, 'figma-page-read-primitive-unavailable');
      }
      return ctx.executeBoundPageRead({
        origin: FIGMA_ORIGIN,
        namespace: 'figma',
        action: slug.slice('figma.'.length),
        args: args
      }, ctx.tabId);
    });
  }

  function guarded(slug, params, reason) {
    return {
      tier: 'T1a',
      origin: FIGMA_ORIGIN,
      sideEffectClass: 'write',
      params: params || EMPTY_PARAMS,
      async handle() {
        return fallback(slug, reason);
      }
    };
  }

  var handlers = {
    'figma.get_current_user': accountRead('figma.get_current_user', EMPTY_PARAMS),
    'figma.list_teams': accountRead('figma.list_teams', EMPTY_PARAMS),
    'figma.get_team_info': accountRead('figma.get_team_info', TEAM_PARAMS),
    'figma.list_team_projects': readHandler('figma.list_team_projects', TEAM_PARAMS, async function(args, ctx, slug) {
      var api = await callApi(slug, ctx, '/teams/' + encodeSegment(args.team_id) + '/projects');
      if (!api || api.success === false) { return api; }
      var meta = metaOf(api.data);
      return withData(api.result, { projects: list(isObject(meta) ? meta.projects : null).map(mapProject) });
    }),
    'figma.list_files': accountRead('figma.list_files', FOLDER_PARAMS),
    'figma.get_file': readHandler('figma.get_file', FILE_KEY_PARAMS, async function(args, ctx, slug) {
      var api = await callApi(slug, ctx, '/files/' + encodeSegment(args.file_key) + '/meta');
      if (!api || api.success === false) { return api; }
      return withData(api.result, { file: mapFile(metaOf(api.data)) });
    }),
    'figma.get_file_components': readHandler('figma.get_file_components', FILE_KEY_PARAMS, async function(args, ctx, slug) {
      var api = await callApi(slug, ctx, '/files/' + encodeSegment(args.file_key) + '/components');
      if (!api || api.success === false) { return api; }
      var meta = metaOf(api.data);
      return withData(api.result, { components: list(isObject(meta) ? meta.components : null).map(mapComponent) });
    }),
    'figma.list_file_versions': readHandler('figma.list_file_versions', FILE_KEY_PARAMS, async function(args, ctx, slug) {
      var api = await callApi(slug, ctx, '/files/' + encodeSegment(args.file_key) + '/versions');
      if (!api || api.success === false) { return api; }
      var meta = metaOf(api.data);
      return withData(api.result, { versions: list(isObject(meta) ? meta.versions : null).map(mapVersion) });
    }),
    'figma.list_comments': readHandler('figma.list_comments', FILE_KEY_PARAMS, async function(args, ctx, slug) {
      var api = await callApi(slug, ctx, '/file/' + encodeSegment(args.file_key) + '/comments');
      if (!api || api.success === false) { return api; }
      return withData(api.result, { comments: list(metaOf(api.data)).map(mapComment) });
    }),
    'figma.list_recent_files': accountRead('figma.list_recent_files', EMPTY_PARAMS),
    'figma.create_file': guarded('figma.create_file', CREATE_FILE_PARAMS, 'unverified-figma-create-file-mutation'),
    'figma.update_file': guarded('figma.update_file', UPDATE_FILE_PARAMS, 'unverified-figma-update-file-mutation'),
    'figma.trash_file': guarded('figma.trash_file', FILE_KEY_PARAMS, 'unverified-figma-trash-file-mutation'),
    'figma.post_comment': guarded('figma.post_comment', POST_COMMENT_PARAMS, 'unverified-figma-post-comment-mutation')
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
            service: FIGMA_SERVICE,
            sideEffectClass: handlers[slug].sideEffectClass,
            params: handlers[slug].params
          }
        });
      }
    }
  }

  global.FsbHandlerFigma = handlers;
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = handlers;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this);
