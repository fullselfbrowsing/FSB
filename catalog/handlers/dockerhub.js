(function (global) {
  'use strict';

  // Docker Hub's bounded reads use the selected Hub tab for both requests.
  var ORIGIN = 'https://hub.docker.com';
  var SERVICE = 'hub.docker.com';
  var INT_LIMIT = 9007199254740991;

  var STRING = { type: 'string' };
  var EMPTY_PARAMS = schema({}, []);
  var NAMESPACE_REPOSITORY_PARAMS = schema({
    namespace: { type: 'string', description: 'Namespace (user or organization, e.g., "library" for official images)' },
    repository: { type: 'string', description: 'Repository name (e.g., "nginx")' }
  }, ['namespace', 'repository']);
  var TAG_PARAMS = schema({
    namespace: { type: 'string', description: 'Namespace (e.g., "library" for official images)' },
    repository: { type: 'string', description: 'Repository name (e.g., "nginx")' },
    tag: { type: 'string', description: 'Tag name (e.g., "latest", "alpine")' }
  }, ['namespace', 'repository', 'tag']);
  var USERNAME_PARAMS = schema({
    username: { type: 'string', description: 'Docker Hub username' }
  }, ['username']);
  var LIST_ORGANIZATIONS_PARAMS = schema({
    page: integerSchema('Page number (default 1)', 1),
    page_size: integerSchema('Results per page (default 25, max 100)', 1, 100)
  }, []);
  var LIST_REPOSITORIES_PARAMS = schema({
    namespace: { type: 'string', description: 'Namespace (user or org). Defaults to the authenticated user.' },
    page: integerSchema('Page number (default 1)', 1),
    page_size: integerSchema('Results per page (default 25, max 100)', 1, 100),
    ordering: { type: 'string', enum: ['name', '-name', 'last_updated', '-last_updated'], description: 'Sort order' }
  }, []);
  var LIST_TAGS_PARAMS = schema({
    namespace: { type: 'string', description: 'Namespace (e.g., "library" for official images, or username/org)' },
    repository: { type: 'string', description: 'Repository name (e.g., "nginx")' },
    page: integerSchema('Page number (default 1)', 1),
    page_size: integerSchema('Results per page (default 25, max 100)', 1, 100)
  }, ['namespace', 'repository']);
  var SEARCH_REPOSITORIES_PARAMS = schema({
    query: { type: 'string', minLength: 1, description: 'Search query' },
    page: integerSchema('Page number (default 1)', 1),
    page_size: integerSchema('Results per page (default 25, max 100)', 1, 100)
  }, ['query']);
  var SEARCH_CATALOG_PARAMS = schema({
    query: { type: 'string', minLength: 1, description: 'Search query' },
    from: integerSchema('Offset for pagination (default 0)', 0),
    size: integerSchema('Number of results to return (default 25, max 100)', 1, 100),
    type: { type: 'string', enum: ['image', 'model', 'extension'], description: 'Filter by content type' },
    source: { type: 'string', enum: ['official', 'verified_publisher', 'community'], description: 'Filter by source type' }
  }, ['query']);

  var CREATE_REPOSITORY_PARAMS = schema({
    namespace: { type: 'string', description: 'Namespace (user or org). Defaults to the authenticated user.' },
    name: { type: 'string', description: 'Repository name (lowercase, alphanumeric, hyphens, underscores)' },
    description: { type: 'string', description: 'Short description (max 100 chars)' },
    full_description: { type: 'string', description: 'Full description in Markdown' },
    is_private: { type: 'boolean', description: 'Whether the repository is private (default false)' }
  }, ['name']);
  var UPDATE_REPOSITORY_PARAMS = schema({
    namespace: STRING,
    repository: STRING,
    description: { type: 'string', description: 'New short description' },
    full_description: { type: 'string', description: 'New full description in Markdown' },
    is_private: { type: 'boolean', description: 'Change visibility' }
  }, ['namespace', 'repository']);
  var DELETE_REPOSITORY_PARAMS = schema({
    namespace: STRING,
    repository: STRING
  }, ['namespace', 'repository']);

  function integerSchema(description, min, max) {
    return {
      type: 'integer',
      minimum: min === undefined ? -INT_LIMIT : min,
      maximum: max === undefined ? INT_LIMIT : max,
      description: description
    };
  }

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
      reason: reason || 'dockerhub-api-shape-mismatch',
      fellBackToDom: true
    });
  }

  function readHandler(slug, params) {
    return {
      tier: 'T1a',
      origin: ORIGIN,
      sideEffectClass: 'read',
      params: params,
      async handle(args, ctx) {
        if (!ctx || typeof ctx.executeBoundPageRead !== 'function') {
          return fallback(slug, 'dockerhub-page-read-unavailable');
        }
        return ctx.executeBoundPageRead({
          origin: ORIGIN, namespace: 'dockerhub', action: slug.slice('dockerhub.'.length), args: args || {}
        }, ctx.tabId);
      }
    };
  }

  function guarded(slug, sideEffectClass, params) {
    return {
      tier: 'T1a',
      origin: ORIGIN,
      sideEffectClass: sideEffectClass,
      params: params,
      async handle() {
        return fallback(slug, 'dockerhub-mutation-body-uat-required');
      }
    };
  }

  var handlers = {
    'dockerhub.get_current_user': readHandler('dockerhub.get_current_user', EMPTY_PARAMS),
    'dockerhub.get_repository': readHandler('dockerhub.get_repository', NAMESPACE_REPOSITORY_PARAMS),
    'dockerhub.get_tag': readHandler('dockerhub.get_tag', TAG_PARAMS),
    'dockerhub.get_user_profile': readHandler('dockerhub.get_user_profile', USERNAME_PARAMS),
    'dockerhub.list_organizations': readHandler('dockerhub.list_organizations', LIST_ORGANIZATIONS_PARAMS),
    'dockerhub.list_repositories': readHandler('dockerhub.list_repositories', LIST_REPOSITORIES_PARAMS),
    'dockerhub.list_tags': readHandler('dockerhub.list_tags', LIST_TAGS_PARAMS),
    'dockerhub.search_catalog': readHandler('dockerhub.search_catalog', SEARCH_CATALOG_PARAMS),
    'dockerhub.search_repositories': readHandler('dockerhub.search_repositories', SEARCH_REPOSITORIES_PARAMS),
    'dockerhub.create_repository': guarded('dockerhub.create_repository', 'write', CREATE_REPOSITORY_PARAMS),
    'dockerhub.update_repository': guarded('dockerhub.update_repository', 'write', UPDATE_REPOSITORY_PARAMS),
    'dockerhub.delete_repository': guarded('dockerhub.delete_repository', 'destructive', DELETE_REPOSITORY_PARAMS)
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = handlers;
  }
  global.FsbHandlerDockerhub = handlers;

  if (global.FsbCapabilityCatalog && typeof global.FsbCapabilityCatalog.registerHandler === 'function') {
    Object.keys(handlers).forEach(function(slug) {
      global.FsbCapabilityCatalog.registerHandler(slug, {
        tier: 'T1a',
        handler: handlers[slug],
        origin: ORIGIN,
        descriptor: { slug: slug, service: SERVICE, sideEffectClass: handlers[slug].sideEffectClass || 'read' }
      });
    });
  }
})(typeof globalThis !== 'undefined' ? globalThis : this);
