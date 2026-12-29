(function (global) {
  'use strict';

  /**
   * Grafana same-origin READ head.
   *
   * Dashboard and metric reads use the signed-in session of the selected Grafana Cloud
   * stack. The grafana.com origin identifies the bundled app in the catalog.
   */

  var ORIGIN = 'https://grafana.com';
  var SERVICE = 'grafana.com';
  var INT_LIMIT = 9007199254740991;
  var DATASOURCE_LIST_LIMIT = 5000;
  var METRICS_REF_ID = 'A';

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

  function looksLikeError(data) {
    return isObject(data) && (
      typeof data.error === 'string' ||
      typeof data.message === 'string' ||
      Array.isArray(data.errors)
    );
  }

  function isReadOnlyMetricQuery(value) {
    if (!value || value.length > 4096) { return false; }
    var expression = value.replace(/"(?:\\[\s\S]|[^"\\])*"|'(?:\\[\s\S]|[^'\\])*'|`[^`]*`/g, '');
    if (expression.includes(';')) { return false; }
    if (/^\s*(?:ALTER|ATTACH|CALL|CREATE|DELETE|DETACH|DROP|EXEC|GRANT|INSERT|MERGE|OPTIMIZE|REPLACE|REVOKE|TRUNCATE|UPDATE|VACUUM)\s+/i.test(expression)) {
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

  async function readStackJson(ctx, path, query, body) {
    var spec = getSpec(ctx.origin, path, query);
    spec.schemaVersion = 3;
    spec.timeoutMs = 12000;
    if (body !== undefined) {
      spec.method = 'POST';
      spec.headers['Content-Type'] = 'application/json';
      spec.body = JSON.stringify(body);
    }
    // The reply carries the parsed address. A browser writes an apostrophe in a query as %27.
    spec.url = new URL(spec.url).href;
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

  function metricRangeBound(value, defaultValue) {
    if (value === undefined || value === '') { return defaultValue; }
    if (typeof value !== 'string' || value.length > 64) { return null; }
    var time = value.trim();
    if (/^now(?:[+-]\d+[smhdwMy])*(?:\/[smhdwMy])?$/.test(time)) { return time; }
    if (/^-?\d{1,16}$/.test(time)) {
      var millis = Number(time);
      return Number.isSafeInteger(millis) && Math.abs(millis) <= 8640000000000000 ? String(millis) : null;
    }
    if (!/^\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,3})?)?(?:Z|[+-]\d{2}:\d{2})?)?$/.test(time)) { return null; }
    var date = time.slice(0, 10);
    var day = Date.parse(date);
    if (!Number.isFinite(day) || new Date(day).toISOString().slice(0, 10) !== date) { return null; }
    var timestamp = Date.parse(time);
    return Number.isFinite(timestamp) ? String(timestamp) : null;
  }

  // JSON has no NaN or infinity. Grafana sends null and lists those rows here, one entry per field.
  // Returns null for an entry that is not null or an object of row numbers.
  function specialNumbers(entities, fieldCount, rowCount) {
    if (!Array.isArray(entities) || entities.length !== fieldCount) { return null; }
    var projected = entities.map(function (entry) {
      if (entry === null) { return null; }
      if (!isObject(entry)) { return undefined; }
      var kinds = ['NaN', 'Inf', 'NegInf', 'Undef'].filter(function (kind) { return entry[kind] != null; });
      var valid = kinds.every(function (kind) {
        return Array.isArray(entry[kind]) && entry[kind].every(function (row) {
          return Number.isInteger(row) && row >= 0 && row < rowCount;
        });
      });
      return valid ? Object.fromEntries(kinds.map(function (kind) { return [kind, entry[kind]]; })) : undefined;
    });
    return projected.includes(undefined) ? null : projected;
  }

  function metricFrame(frame) {
    var schema = frame?.schema;
    var columns = frame?.data?.values;
    if (!Array.isArray(schema?.fields) || !Array.isArray(columns) || schema.fields.length !== columns.length
        || (schema.refId !== undefined && schema.refId !== METRICS_REF_ID)) { return null; }
    var count = columns[0]?.length;
    var fields = schema.fields.map(function (field, index) {
      var type = field?.type;
      var column = columns[index];
      if (typeof field?.name !== 'string' || !['time', 'number', 'string', 'boolean'].includes(type)
          || !Array.isArray(column) || column.length !== count) { return null; }
      var valueType = type === 'time' ? 'number' : type;
      if (column.some(function (value) {
        return value !== null && (typeof value !== valueType || (valueType === 'number' && !Number.isFinite(value)));
      })) { return null; }
      var result = { name: field.name, type: type };
      if (isObject(field.labels)) {
        result.labels = Object.fromEntries(Object.entries(field.labels).filter(function (entry) {
          return typeof entry[1] === 'string';
        }));
      }
      if (typeof field.config?.unit === 'string') { result.config = { unit: field.config.unit }; }
      return result;
    });
    if (fields.some(function (field) { return !field; })
        || (fields.length && (!fields.some(function (field) { return field.type === 'time'; })
          || !fields.some(function (field) { return field.type === 'number'; })))) { return null; }
    var projected = { refId: METRICS_REF_ID, fields: fields };
    if (typeof schema.name === 'string') { projected.name = schema.name; }
    var data = { values: columns };
    if (frame.data.entities != null) {
      data.entities = specialNumbers(frame.data.entities, fields.length, count);
      if (!data.entities) { return null; }
    }
    return { schema: projected, data: data };
  }

  async function queryMetrics(args, ctx) {
    var from = metricRangeBound(args.from, 'now-1h');
    var to = metricRangeBound(args.to, 'now');
    if (Object.keys(args).some(function (key) { return !Object.hasOwn(QUERY_METRICS_PARAMS.properties, key); })
        || typeof args.datasource !== 'string' || !args.datasource.trim() || args.datasource.length > 1024
        || !from || !to || (Number.isFinite(Number(from)) && Number.isFinite(Number(to)) && Number(from) >= Number(to))) {
      return typedRecipeError('RECIPE_SCHEMA_INVALID', { reason: 'invalid-grafana-metrics-arguments' });
    }
    var expr = typeof args.query === 'string' ? args.query.trim() : '';
    if (!isReadOnlyMetricQuery(expr)) { return fallback(ctx.slug, 'grafana-read-only-query-required'); }

    var sources = await readStackJson(ctx, '/datasources');
    if (sources.success !== true) { return sources; }
    if (!Array.isArray(sources.data) || sources.data.length >= DATASOURCE_LIST_LIMIT) {
      return fallback(ctx.slug, 'grafana-datasource-list-inconclusive');
    }
    var matches = sources.data.filter(function (source) {
      return source?.uid === args.datasource || source?.name === args.datasource;
    });
    if (matches.length !== 1 || !isUid(matches[0].uid)) {
      return fallback(ctx.slug, 'grafana-datasource-unresolved');
    }
    var source = matches[0];
    var target = { refId: METRICS_REF_ID, datasource: { uid: source.uid, type: source.type },
      expr: expr, intervalMs: 1000, maxDataPoints: 1000 };
    if (source.type === 'prometheus') {
      Object.assign(target, { range: true, instant: false, format: 'time_series' });
    } else if (source.type === 'loki') {
      Object.assign(target, { queryType: 'range', maxLines: 1000 });
    } else {
      return fallback(ctx.slug, 'grafana-metrics-datasource-unsupported');
    }

    var result = await readStackJson(ctx, '/ds/query', null, { from: from, to: to, queries: [target] });
    if (result.success !== true) { return result; }
    var results = result.data.results;
    var metrics = results?.[METRICS_REF_ID];
    if (!isObject(results) || Object.keys(results).length !== 1 || !isObject(metrics)
        || metrics.error || metrics.errorSource || (metrics.status !== undefined && metrics.status !== 200)
        || !Array.isArray(metrics.frames)) {
      return fallback(ctx.slug, 'grafana-metrics-response-mismatch');
    }
    var frames = metrics.frames.map(metricFrame);
    if (frames.some(function (frame) { return !frame; })) { return fallback(ctx.slug, 'grafana-metrics-response-mismatch'); }
    result.data = { results: { [METRICS_REF_ID]: { frames: frames } } };
    return result;
  }

  // Every stack request goes to the selected stack's own API.
  var STACK_REQUESTS = {
    get_dashboard: [{ method: 'GET', origin: 'tab', path: '/api/dashboards/uid/*' }],
    list_dashboards: [{ method: 'GET', origin: 'tab', path: '/api/search' }],
    query_metrics: [
      { method: 'GET', origin: 'tab', path: '/api/datasources' },
      { method: 'POST', origin: 'tab', path: '/api/ds/query',
        purpose: 'Runs a read-only Prometheus or Loki query; the query text travels in the body.' }
    ]
  };

  function cloudStackHandler(action, params, run) {
    var slug = 'grafana.' + action;
    return {
      tier: 'T1a',
      origin: ORIGIN,
      sideEffectClass: 'read',
      params: params,
      boundRead: {
        requests: STACK_REQUESTS[action],
        matchesOrigin: isCloudStackOrigin,
        exampleOrigin: 'https://fixturestack.grafana.net',
        execute: run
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
    'grafana.list_dashboards': cloudStackHandler('list_dashboards', LIST_DASHBOARDS_PARAMS, listDashboards),
    'grafana.get_dashboard': cloudStackHandler('get_dashboard', GET_DASHBOARD_PARAMS, getDashboard),
    'grafana.query_metrics': cloudStackHandler('query_metrics', QUERY_METRICS_PARAMS, queryMetrics)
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
