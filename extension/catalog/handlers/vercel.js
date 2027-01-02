(function (global) {
  'use strict';

  /**
   * Phase 48 (T1R-06/T1R-07) -- Vercel same-origin READ head.
   *
   * The vendored Vercel runtime builds requests against the first-party /api path
   * on vercel.com and relies on the browser session cookie. This module ports only
   * non-mutating GET reads and leaves environment-variable reads out of the T1 batch.
   */

  var VERCEL_ORIGIN = 'https://vercel.com';
  var VERCEL_API_BASE = VERCEL_ORIGIN + '/api';
  var USER_ENDPOINT = '/api/www/user';
  var PROJECTS_ENDPOINT = '/api/v9/projects';
  var PAGE_TIMESTAMP = { type: 'integer', minimum: 0, maximum: Number.MAX_SAFE_INTEGER };

  var GET_USER_PARAMS = {
    type: 'object',
    properties: {},
    additionalProperties: false
  };
  var LIST_TEAMS_PARAMS = {
    type: 'object',
    properties: {
      limit: { type: 'number' },
      since: { type: 'string' }
    },
    additionalProperties: false
  };
  var LIST_PROJECTS_PARAMS = {
    type: 'object',
    properties: {
      limit: { type: 'number' },
      from: { type: 'string' },
      until: PAGE_TIMESTAMP,
      search: { type: 'string' }
    },
    additionalProperties: false
  };
  var GET_PROJECT_PARAMS = {
    type: 'object',
    properties: { project: { type: 'string' } },
    required: ['project'],
    additionalProperties: false
  };
  var LIST_DEPLOYMENTS_PARAMS = {
    type: 'object',
    properties: {
      project: { type: 'string' },
      target: { type: 'string', enum: ['production', 'preview'] },
      state: { type: 'string', enum: ['BUILDING', 'ERROR', 'INITIALIZING', 'QUEUED', 'READY', 'CANCELED'] },
      limit: { type: 'number' },
      from: { type: 'string' },
      until: PAGE_TIMESTAMP
    },
    additionalProperties: false
  };
  var GET_DEPLOYMENT_PARAMS = {
    type: 'object',
    properties: { deployment_id: { type: 'string' } },
    required: ['deployment_id'],
    additionalProperties: false
  };
  var LIST_DOMAINS_PARAMS = {
    type: 'object',
    properties: { project: { type: 'string' } },
    required: ['project'],
    additionalProperties: false
  };

  function typedRecipeError(code, extra) {
    var out = { success: false, code: code, errorCode: code, error: code };
    if (extra) {
      for (var k in extra) {
        if (Object.prototype.hasOwnProperty.call(extra, k)) { out[k] = extra[k]; }
      }
    }
    return out;
  }

  function buildQuery(pairs) {
    var parts = [];
    for (var i = 0; i < pairs.length; i++) {
      var key = pairs[i][0];
      var value = pairs[i][1];
      if (value === undefined || value === null) { continue; }
      parts.push(encodeURIComponent(key) + '=' + encodeURIComponent(String(value)));
    }
    return parts.length ? ('?' + parts.join('&')) : '';
  }

  function buildGetSpec(url) {
    return {
      url: url,
      method: 'GET',
      headers: { 'Accept': 'application/json' },
      body: null,
      query: {},
      authStrategy: 'same-origin-cookie',
      origin: VERCEL_ORIGIN,
      extract: '@'
    };
  }

  function looksLikeVercelError(data) {
    return !!data && typeof data === 'object' && !Array.isArray(data)
      && (typeof data.error === 'string'
        || typeof data.message === 'string'
        || (!!data.error && typeof data.error === 'object'));
  }

  function isObject(value) {
    return !!value && typeof value === 'object' && !Array.isArray(value);
  }

  function hasAnyKey(data, keys) {
    for (var i = 0; i < keys.length; i++) {
      if (Object.prototype.hasOwnProperty.call(data, keys[i])) { return true; }
    }
    return false;
  }

  function unreadable(slug) {
    return typedRecipeError('RECIPE_DOM_FALLBACK_PENDING', {
      slug: slug,
      reason: 'vercel-logged-out-or-rot',
      fellBackToDom: true
    });
  }

  function guardObject(result, slug, keys) {
    if (!result || result.success !== true) { return result; }
    var data = result.data;
    return isObject(data) && !looksLikeVercelError(data) && hasAnyKey(data, keys) ? result : unreadable(slug);
  }

  function guardCollection(result, slug, key) {
    if (!result || result.success !== true) { return result; }
    var data = result.data;
    return isObject(data) && Array.isArray(data[key]) && !looksLikeVercelError(data) ? result : unreadable(slug);
  }

  function pickScalars(record, keys) {
    var fields = {};
    for (var key of keys) {
      if (!Object.hasOwn(record, key)) { continue; }
      var value = record[key];
      if (value === null || typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
        fields[key] = value;
      }
    }
    return fields;
  }

  function userSummary(data) {
    var user = data.user ?? data;
    if (!isObject(user) || looksLikeVercelError(user)
        || !['uid', 'id', 'email', 'username'].some(function(key) {
          return typeof user[key] === 'string' && user[key].trim().length > 0;
        })) { return null; }
    var profile = pickScalars(user, ['uid', 'id', 'email', 'username', 'name', 'avatar', 'defaultTeamId']);
    if (isObject(user.billing)) { profile.billing = pickScalars(user.billing, ['plan']); }
    return user === data ? profile : { user: profile };
  }

  function deploymentSummary(deployment) {
    return pickScalars(deployment, ['id', 'name', 'url', 'readyState', 'readySubstate', 'target', 'createdAt', 'readyAt']);
  }

  function projectSummary(project) {
    // The project document can include environment values, deploy hooks and bypass credentials.
    var summary = pickScalars(project, ['id', 'name', 'accountId', 'framework', 'nodeVersion',
      'createdAt', 'updatedAt', 'live', 'paused']);
    if (project.link === null) {
      summary.link = null;
    } else if (isObject(project.link)) {
      summary.link = pickScalars(project.link, ['type', 'org', 'repo', 'repoId', 'projectId',
        'projectName', 'projectNameWithNamespace', 'projectNamespace', 'name', 'owner', 'slug',
        'uuid', 'workspaceUuid', 'productionBranch']);
    }
    if (Array.isArray(project.latestDeployments)) {
      summary.latestDeployments = project.latestDeployments.filter(isObject).map(deploymentSummary);
    }
    if (isObject(project.targets)) {
      summary.targets = Object.fromEntries(Object.entries(project.targets)
        .filter(function(entry) { return entry[1] === null || isObject(entry[1]); })
        .map(function([name, deployment]) { return [name, deployment && deploymentSummary(deployment)]; }));
    }
    return summary;
  }

  function projectPage(data) {
    if (!Array.isArray(data.projects) || !data.projects.every(isObject)) { return null; }
    var page = { projects: data.projects.map(projectSummary) };
    if (isObject(data.pagination)) { page.pagination = pickScalars(data.pagination, ['count', 'next', 'prev']); }
    return page;
  }

  function metadataDecoder(slug, project) {
    return function(result) {
      if (!result || result.success !== true) { return result; }
      var payload = result.data;
      if (result.status >= 400 || result.redirected || result.truncated || result.bodyLimitExceeded
          || !isObject(payload) || looksLikeVercelError(payload)) { return unreadable(slug); }
      var data = project(payload);
      return data ? { success: true, status: result.status, finalUrl: result.finalUrl, data: data } : unreadable(slug);
    };
  }

  var decodeUser = metadataDecoder('vercel.get_user', userSummary);
  var decodeProjects = metadataDecoder('vercel.list_projects', projectPage);

  var handlers = {
    'vercel.get_user': {
      tier: 'T1a',
      origin: VERCEL_ORIGIN,
      sideEffectClass: 'read',
      params: GET_USER_PARAMS,
      responseContract: { kind: 'vercel-web', endpoint: USER_ENDPOINT, query: {}, decode: decodeUser },
      async handle(args, ctx) {
        var res = await ctx.executeBoundSpec(buildGetSpec(VERCEL_ORIGIN + USER_ENDPOINT), ctx.tabId);
        return decodeUser(res);
      }
    },

    'vercel.list_teams': {
      tier: 'T1a',
      origin: VERCEL_ORIGIN,
      sideEffectClass: 'read',
      params: LIST_TEAMS_PARAMS,
      async handle(args, ctx) {
        var a = args || {};
        var url = VERCEL_API_BASE + '/v2/teams' + buildQuery([
          ['limit', a.limit],
          ['since', a.since]
        ]);
        var res = await ctx.executeBoundSpec(buildGetSpec(url), ctx.tabId);
        return guardCollection(res, 'vercel.list_teams', 'teams');
      }
    },

    'vercel.list_projects': {
      tier: 'T1a',
      origin: VERCEL_ORIGIN,
      sideEffectClass: 'read',
      params: LIST_PROJECTS_PARAMS,
      responseContract: {
        kind: 'vercel-web',
        endpoint: PROJECTS_ENDPOINT,
        query: { limit: '{{limit?}}', from: '{{from?}}', until: '{{until?}}', search: '{{search?}}' },
        decode: decodeProjects
      },
      async handle(args, ctx) {
        var a = args || {};
        var url = VERCEL_ORIGIN + PROJECTS_ENDPOINT + buildQuery([
          ['limit', a.limit],
          ['from', a.from],
          ['until', a.until],
          ['search', a.search]
        ]);
        var res = await ctx.executeBoundSpec(buildGetSpec(url), ctx.tabId);
        return decodeProjects(res);
      }
    },

    'vercel.get_project': {
      tier: 'T1a',
      origin: VERCEL_ORIGIN,
      sideEffectClass: 'read',
      params: GET_PROJECT_PARAMS,
      async handle(args, ctx) {
        var a = args || {};
        var url = VERCEL_API_BASE + '/v9/projects/' + encodeURIComponent(String(a.project));
        var res = await ctx.executeBoundSpec(buildGetSpec(url), ctx.tabId);
        return guardObject(res, 'vercel.get_project', ['id', 'name']);
      }
    },

    'vercel.list_deployments': {
      tier: 'T1a',
      origin: VERCEL_ORIGIN,
      sideEffectClass: 'read',
      params: LIST_DEPLOYMENTS_PARAMS,
      async handle(args, ctx) {
        var a = args || {};
        var url = VERCEL_API_BASE + '/v6/deployments' + buildQuery([
          ['limit', a.limit],
          ['from', a.from],
          ['until', a.until],
          ['projectId', a.project],
          ['target', a.target],
          ['state', a.state]
        ]);
        var res = await ctx.executeBoundSpec(buildGetSpec(url), ctx.tabId);
        return guardCollection(res, 'vercel.list_deployments', 'deployments');
      }
    },

    'vercel.get_deployment': {
      tier: 'T1a',
      origin: VERCEL_ORIGIN,
      sideEffectClass: 'read',
      params: GET_DEPLOYMENT_PARAMS,
      async handle(args, ctx) {
        var a = args || {};
        var url = VERCEL_API_BASE + '/v13/deployments/' + encodeURIComponent(String(a.deployment_id));
        var res = await ctx.executeBoundSpec(buildGetSpec(url), ctx.tabId);
        return guardObject(res, 'vercel.get_deployment', ['uid', 'id', 'name', 'url']);
      }
    },

    'vercel.list_domains': {
      tier: 'T1a',
      origin: VERCEL_ORIGIN,
      sideEffectClass: 'read',
      params: LIST_DOMAINS_PARAMS,
      async handle(args, ctx) {
        var a = args || {};
        var url = VERCEL_API_BASE + '/v9/projects/' + encodeURIComponent(String(a.project)) + '/domains';
        var res = await ctx.executeBoundSpec(buildGetSpec(url), ctx.tabId);
        return guardCollection(res, 'vercel.list_domains', 'domains');
      }
    }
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
          descriptor: { slug: slug, service: 'vercel.com', sideEffectClass: handlers[slug].sideEffectClass, params: handlers[slug].params }
        });
      }
    }
  }

  global.FsbHandlerVercel = handlers;
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = handlers;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this);
