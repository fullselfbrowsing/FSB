(function (global) {
  'use strict';

  /**
   * Grafana same-origin READ head.
   *
   * The dashboard reads use the signed-in session of the selected Grafana Cloud
   * stack. The grafana.com origin identifies the bundled app in the catalog.
   */

  var ORIGIN = 'https://grafana.com';
  var SERVICE = 'grafana.com';
  var INT_LIMIT = 9007199254740991;

  var STRING = { type: 'string' };
  var LIST_DASHBOARDS_PARAMS = schema({
    folder: { type: 'string', description: 'Folder ID or title to filter by' },
    tag: { type: 'string', description: 'Dashboard tag to filter by' },
    limit: integerField('Maximum number of dashboards to return', 1, 100)
  }, []);
  var GET_DASHBOARD_PARAMS = schema({
    uid: { type: 'string', minLength: 1, description: 'The dashboard UID to fetch' }
  }, ['uid']);
  var QUERY_METRICS_PARAMS = schema({
    datasource: { type: 'string', minLength: 1, description: 'The data source UID or name to query' },
    query: { type: 'string', minLength: 1, description: 'The query expression' },
    from: STRING,
    to: STRING
  }, ['datasource', 'query']);

  function schema(properties, required) {
    var out = {
      type: 'object',
      properties: properties || {},
      additionalProperties: false
    };
    if (required && required.length) { out.required = required; }
    return out;
  }

  function integerField(description, min, max) {
    return {
      type: 'integer',
      minimum: min === undefined ? -INT_LIMIT : min,
      maximum: max === undefined ? INT_LIMIT : max,
      description: description
    };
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
      reason: reason || 'grafana-api-shape-mismatch',
      fellBackToDom: true
    });
  }

  function isObject(value) {
    return !!value && typeof value === 'object' && !Array.isArray(value);
  }

  function encodeSegment(value) {
    return encodeURIComponent(String(value));
  }

  function appendQuery(parts, key, value) {
    if (value === undefined || value === null || value === '') { return; }
    parts.push(encodeURIComponent(key) + '=' + encodeURIComponent(String(value)));
  }

  function buildQuery(pairs) {
    var parts = [];
    for (var i = 0; i < (pairs || []).length; i++) {
      appendQuery(parts, pairs[i][0], pairs[i][1]);
    }
    return parts.length ? '?' + parts.join('&') : '';
  }

  function getSpec(origin, path, pairs) {
    return {
      url: origin + '/api' + path + buildQuery(pairs || []),
      method: 'GET',
      headers: { 'Accept': 'application/json' },
      body: null,
      query: {},
      authStrategy: 'same-origin-cookie',
      origin: origin,
      extract: '@'
    };
  }

  function failedHttp(result) {
    var status = Number(result && result.status || 0);
    return !result || result.success !== true || result.redirected ||
      status === 401 || status === 403 || status >= 400;
  }

  function looksLikeError(data) {
    return isObject(data) && (
      typeof data.error === 'string' ||
      typeof data.message === 'string' ||
      Array.isArray(data.errors)
    );
  }

  function guardResult(result, slug, accepts) {
    if (!result || result.success !== true) { return result; }
    if (failedHttp(result)) { return fallback(slug, 'grafana-http-auth-or-rot'); }
    var data = result.data;
    if (data === undefined || data === null || looksLikeError(data)) {
      return fallback(slug, 'grafana-api-shape-mismatch');
    }
    if (typeof accepts === 'function' && !accepts(data)) {
      return fallback(slug, 'grafana-api-shape-mismatch');
    }
    return result;
  }

  function acceptsMetricsResult(data) {
    return isObject(data) && (
      Array.isArray(data.series) ||
      Array.isArray(data.frames) ||
      Array.isArray(data.results) ||
      isObject(data.results)
    );
  }

  function isReadOnlyMetricQuery(value) {
    var raw = String(value || '').trim();
    if (!raw || raw.length > 4096) { return false; }
    if (/;\s*\S/.test(raw)) { return false; }
    if (/\b(ALTER|ATTACH|CALL|CREATE|DELETE|DETACH|DROP|EXEC|GRANT|INSERT|MERGE|OPTIMIZE|REPLACE|REVOKE|TRUNCATE|UPDATE|VACUUM)\b/i.test(raw)) {
      return false;
    }
    return true;
  }

  function isCloudStackOrigin(origin) {
    return typeof origin === 'string' && /^https:\/\/[a-z][a-z0-9]{0,62}\.grafana\.net$/.test(origin);
  }

  function isUid(value) {
    return typeof value === 'string' && /^[a-z0-9_-]{1,40}$/i.test(value);
  }

  function isSearchHit(hit, type) {
    return isObject(hit) && hit.type === type && isUid(hit.uid) && typeof hit.title === 'string' && !!hit.title;
  }

  async function readStackJson(ctx, path, query) {
    var spec = getSpec(ctx.origin, path, query);
    spec.schemaVersion = 3;
    spec.timeoutMs = 12000;
    var result = await ctx.executeBoundSpec(spec, ctx.tabId);
    if (result?.success === false) { return result; }
    if (!result) { return fallback(ctx.slug, 'grafana-response-unavailable'); }
    if (result.redirected || result.status >= 400 || result.truncated || result.bodyLimitExceeded) {
      return { success: false, status: result.status, redirected: result.redirected,
        bodyLimitExceeded: result.truncated === true || result.bodyLimitExceeded === true, headers: result.headers };
    }
    if (result.finalUrl !== spec.url || !Number.isInteger(result.status) || result.status < 200 || result.status >= 300
        || (!isObject(result.data) && !Array.isArray(result.data)) || looksLikeError(result.data) || result.data.success === false) {
      return fallback(ctx.slug, 'grafana-api-shape-mismatch');
    }
    return { success: true, status: result.status, finalUrl: result.finalUrl, data: result.data };
  }

  async function getDashboard(args, ctx) {
    if (!isUid(args.uid)) { return typedRecipeError('RECIPE_SCHEMA_INVALID', { reason: 'invalid-grafana-dashboard-uid' }); }
    var result = await readStackJson(ctx, '/dashboards/uid/' + encodeSegment(args.uid));
    if (result.success !== true) { return result; }
    var dashboard = result.data.dashboard;
    var uid = dashboard?.uid;
    if (dashboard?.kind === 'Dashboard' && typeof dashboard.apiVersion === 'string'
        && dashboard.apiVersion.startsWith('dashboard.grafana.app/') && isObject(dashboard.spec)) {
      uid = dashboard.metadata?.name;
    }
    if (!isObject(dashboard) || uid !== args.uid) {
      return fallback(ctx.slug, 'grafana-dashboard-uid-mismatch');
    }
    result.data = isObject(result.data.meta) ? { dashboard: dashboard, meta: result.data.meta } : { dashboard: dashboard };
    return result;
  }

  async function listDashboards(args, ctx) {
    var folder = typeof args.folder === 'string' ? args.folder.trim() : '';
    var folderId = /^\d+$/.test(folder) ? Number(folder) : undefined;
    if ((args.folder !== undefined && typeof args.folder !== 'string') || folder.length > 1024
        || (folderId !== undefined && !Number.isSafeInteger(folderId))
        || (args.tag !== undefined && (typeof args.tag !== 'string' || args.tag.length > 1024))
        || (args.limit !== undefined && (!Number.isSafeInteger(args.limit) || args.limit < 1 || args.limit > 100))) {
      return typedRecipeError('RECIPE_SCHEMA_INVALID', { reason: 'invalid-grafana-dashboard-filter' });
    }

    var folderUid;
    if (folder && folderId === undefined) {
      var folderLimit = 1000;
      var found = await readStackJson(ctx, '/search', [['type', 'dash-folder'], ['query', folder], ['limit', folderLimit]]);
      if (found.success !== true) { return found; }
      if (!Array.isArray(found.data) || found.data.length >= folderLimit
          || !found.data.every(function(hit) { return isSearchHit(hit, 'dash-folder'); })) {
        return fallback(ctx.slug, 'grafana-folder-search-inconclusive');
      }
      var matches = found.data.filter(function(hit) { return hit.title.toLowerCase() === folder.toLowerCase(); });
      if (!matches.length) {
        return { success: true, status: found.status, finalUrl: found.finalUrl, data: { dashboards: [] } };
      }
      if (matches.length > 1) { return fallback(ctx.slug, 'grafana-folder-title-ambiguous'); }
      folderUid = matches[0].uid;
    }

    var result = await readStackJson(ctx, '/search', [
      ['type', 'dash-db'], ['folderIds', folderId], ['folderUIDs', folderUid], ['tag', args.tag], ['limit', args.limit]
    ]);
    if (result.success !== true) { return result; }
    if (!Array.isArray(result.data) || (args.limit !== undefined && result.data.length > args.limit)
        || !result.data.every(function(hit) {
          return isSearchHit(hit, 'dash-db') && (folderUid === undefined || hit.folderUid === folderUid)
            && (folderId === undefined || hit.folderId === folderId || (folderId === 0 && hit.folderId == null && !hit.folderUid));
        })) {
      return fallback(ctx.slug, 'grafana-dashboard-search-scope-mismatch');
    }
    result.data = { dashboards: result.data.map(function(hit) {
      var dashboard = { uid: hit.uid, title: hit.title, type: hit.type };
      ['url', 'uri', 'folderUid', 'folderTitle', 'folderUrl'].forEach(function(key) {
        if (typeof hit[key] === 'string') { dashboard[key] = hit[key]; }
      });
      ['id', 'folderId'].forEach(function(key) {
        if (Number.isSafeInteger(hit[key])) { dashboard[key] = hit[key]; }
      });
      if (typeof hit.isStarred === 'boolean') { dashboard.isStarred = hit.isStarred; }
      if (Array.isArray(hit.tags)) { dashboard.tags = hit.tags.filter(function(tag) { return typeof tag === 'string'; }); }
      return dashboard;
    }) };
    return result;
  }

  function cloudDashboardHandler(action, params, run) {
    var slug = 'grafana.' + action;
    return {
      tier: 'T1a',
      origin: ORIGIN,
      sideEffectClass: 'read',
      params: params,
      cloudDashboardRead: {
        matchesOrigin: isCloudStackOrigin,
        execute(args, ctx) {
          return run(args, Object.assign({ slug: slug }, ctx));
        }
      },
      async handle(args, ctx) {
        if (!isCloudStackOrigin(ctx?.origin)) {
          return typedRecipeError('RECIPE_ORIGIN_MISMATCH', { reason: 'grafana-cloud-stack-required' });
        }
        if (typeof ctx.executeBoundPageRead !== 'function') {
          return fallback(slug, 'grafana-page-read-primitive-unavailable');
        }
        return ctx.executeBoundPageRead({
          origin: ctx.origin, namespace: 'grafana', action: action, args: args || {}
        }, ctx.tabId);
      }
    };
  }

  var handlers = {
    'grafana.list_dashboards': cloudDashboardHandler('list_dashboards', LIST_DASHBOARDS_PARAMS, listDashboards),
    'grafana.get_dashboard': cloudDashboardHandler('get_dashboard', GET_DASHBOARD_PARAMS, getDashboard),
    'grafana.query_metrics': {
      tier: 'T1a',
      origin: ORIGIN,
      sideEffectClass: 'read',
      params: QUERY_METRICS_PARAMS,
      async handle(args, ctx) {
        var a = args || {};
        if (!isReadOnlyMetricQuery(a.query)) {
          return fallback('grafana.query_metrics', 'grafana-read-only-query-required');
        }
        if (!ctx || typeof ctx.executeBoundSpec !== 'function') {
          return fallback('grafana.query_metrics', 'grafana-execute-bound-spec-unavailable');
        }
        var res = await ctx.executeBoundSpec(getSpec(ORIGIN, '/ds/query', [
          ['datasource', a.datasource],
          ['query', a.query],
          ['from', a.from],
          ['to', a.to]
        ]), ctx.tabId);
        return guardResult(res, 'grafana.query_metrics', acceptsMetricsResult);
      }
    }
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

  global.FsbHandlerGrafana = handlers;

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = handlers;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this);
