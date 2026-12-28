(function (global) {
  'use strict';

  /**
   * Snowflake same-origin read head.
   *
   * Snowsight executes SQL through the app server of the account that the tab shows.
   * The metadata lists and get_query run in the selected page, which keeps the account
   * record there. run_query and get_object_details send their request through the
   * router's bounded primitives, and run_query accepts read-only SQL forms only.
   * Every read fails closed when page state or a response shape is unavailable.
   */

  var ORIGIN = 'https://app.snowflake.com';
  var SERVICE = 'app.snowflake.com';
  var INT_LIMIT = 9007199254740991;
  // A SHOW statement can list 10,000 objects, and a result chunk can be as large.
  var MAX_RESULT_BYTES = 16 * 1024 * 1024;
  var SUBMIT_REQUEST = {
    method: 'POST', origin: 'https://*.app.snowflake.com', path: '/v1/queries', credentials: 'include',
    purpose: 'Runs one SHOW statement, which only lists metadata.'
  };
  var RESULT_REQUEST = {
    method: 'GET', origin: 'https://*.app.snowflake.com', path: '/v1/queries/*', credentials: 'include',
    query: { includeFirstChunkData: ['true'] }
  };
  var CHUNK_REQUEST = {
    method: 'GET', origin: 'https://*.app.snowflake.com', path: '/v1/queries/*/chunks/*', credentials: 'include'
  };

  var STRING = { type: 'string', minLength: 1 };
  var OPTIONAL_STRING = { type: 'string' };
  var EMPTY_PARAMS = schema({}, []);
  var DATABASE_PARAMS = schema({ database: STRING }, ['database']);
  var TABLES_PARAMS = schema({
    database: STRING,
    schema: STRING,
    pattern: OPTIONAL_STRING
  }, ['database', 'schema']);
  var OBJECT_PARAMS = schema({ objectName: STRING }, ['objectName']);
  var QUERY_PARAMS = schema({
    query: STRING,
    database: OPTIONAL_STRING,
    schema: OPTIONAL_STRING,
    warehouse: OPTIONAL_STRING,
    role: OPTIONAL_STRING,
    maxRows: integerSchema('Maximum rows to return', 1, 10000)
  }, ['query']);
  var QUERY_CHUNK_PARAMS = schema({
    queryId: STRING,
    chunkIndex: integerSchema('Chunk index to fetch', 0, INT_LIMIT)
  }, ['queryId', 'chunkIndex']);
  var ENTITY_PARAMS = schema({
    limit: integerSchema('Maximum entities to return', 1, 100),
    cursor: OPTIONAL_STRING
  }, []);
  var SEARCH_PARAMS = schema({ query: STRING }, ['query']);
  var DATABASE_COLUMNS = { name: 'name', owner: 'owner', kind: 'kind', created_on: 'created_on', comment: 'comment' };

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
      minimum: min,
      maximum: max,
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
      reason: reason || 'snowflake-logged-out-or-rot',
      fellBackToDom: true
    });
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

  function num(value) {
    var n = Number(value);
    return Number.isFinite(n) ? n : 0;
  }

  function positiveInt(value, fallbackValue, max) {
    var n = Number(value);
    if (!Number.isFinite(n) || n < 1) { n = fallbackValue; }
    n = Math.floor(n);
    return n > max ? max : n;
  }

  function quoteIdent(value) {
    var s = String(value || '').trim();
    if (!/^[A-Za-z_][A-Za-z0-9_$]*$/.test(s)) { return null; }
    return '"' + s.replace(/"/g, '""') + '"';
  }

  function qualifiedName(value, minParts, maxParts) {
    var parts = String(value || '').split('.');
    if (parts.length < minParts || parts.length > maxParts) { return null; }
    var quoted = [];
    for (var i = 0; i < parts.length; i++) {
      var q = quoteIdent(parts[i]);
      if (!q) { return null; }
      quoted.push(q);
    }
    return quoted.join('.');
  }

  function exactName(value) {
    return '"' + value.replace(/"/g, '""') + '"';
  }

  // Snowflake stores a name that was created without quotes in upper case. Spaces around a name are rarely part of it.
  function storedName(value) {
    var name = value.trim();
    return exactName(/^[A-Za-z_][A-Za-z0-9_$]*$/.test(name) ? name.toUpperCase() : name);
  }

  // A backslash starts an escape sequence inside a Snowflake string literal.
  function stringLiteral(value) {
    return "'" + value.replace(/\\/g, '\\\\').replace(/'/g, "''") + "'";
  }

  function normalizeReadSql(sql) {
    var s = String(sql || '').trim();
    s = s.replace(/;+\s*$/, '').trim();
    if (!s || s.indexOf(';') !== -1) { return ''; }
    var first = (/^([A-Za-z]+)/.exec(s) || [])[1];
    first = first ? first.toUpperCase() : '';
    if (first === 'SELECT' || first === 'SHOW' || first === 'DESCRIBE' ||
        first === 'DESC' || first === 'EXPLAIN') {
      return s;
    }
    if (first === 'WITH' && !/\b(INSERT|UPDATE|DELETE|MERGE|CREATE|DROP|ALTER|TRUNCATE|COPY|GRANT|REVOKE|CALL|EXECUTE|PUT|REMOVE|USE)\b/i.test(s)) {
      return s;
    }
    return '';
  }

  function rawRowsToObjects(rawRows, columns) {
    var rows = [];
    var cols = list(columns);
    var raw = list(rawRows);
    for (var i = 0; i < raw.length; i++) {
      var row = {};
      var arr = list(raw[i]);
      for (var j = 0; j < cols.length; j++) {
        var name = cols[j] && cols[j].name ? String(cols[j].name) : 'column_' + j;
        row[name] = arr[j] === undefined ? null : arr[j];
      }
      rows.push(row);
    }
    return rows;
  }

  function parseFirstChunk(value) {
    if (!value || typeof value !== 'string') { return []; }
    try {
      var parsed = JSON.parse(value);
      return Array.isArray(parsed) ? parsed : [];
    } catch (_e) {
      return [];
    }
  }

  function queryColumns(raw) {
    return list(raw && raw.result && raw.result.resultColumnMetadata).map(function (c) {
      c = c || {};
      return {
        name: str(c.name),
        typeName: str(c.typeName),
        nullable: c.nullable === undefined ? true : c.nullable === true,
        precision: num(c.precision),
        scale: num(c.scale)
      };
    });
  }

  function totalRows(result) {
    var r = result && result.result;
    var chunks = list(r && r.chunkFileMetadatas);
    if (chunks.length) {
      return chunks.reduce(function (sum, chunk) {
        return sum + num(chunk && chunk.rowCount);
      }, 0);
    }
    return num(r && r.firstChunkRowCount);
  }

  function queryExecution(raw) {
    var status = raw && raw.status ? raw.status : {};
    var result = raw && raw.result ? raw.result : {};
    return {
      queryId: str(raw && raw.queryId),
      status: 'SUCCESS',
      durationMs: num(status.totalDuration),
      warehouseName: str(status.warehouseName),
      statementType: str(result.statementType),
      error: null
    };
  }

  function responseData(result, slug, reason) {
    if (!result || result.success !== true) { return result; }
    if (result.redirected || result.status === 401 || result.status === 403 ||
        (typeof result.status === 'number' && result.status >= 400)) {
      return fallback(slug, reason || 'snowflake-http-error');
    }
    if (!isObject(result.data)) { return fallback(slug, reason || 'snowflake-shape-mismatch'); }
    return result.data;
  }

  async function pageRead(slug, action, args, ctx) {
    if (!ctx || typeof ctx.executeBoundPageRead !== 'function') {
      return fallback(slug, 'snowflake-page-read-primitive-unavailable');
    }
    return ctx.executeBoundPageRead({
      origin: ORIGIN,
      namespace: 'snowflake',
      action: action,
      args: args || {}
    }, ctx.tabId);
  }

  async function getContext(slug, ctx) {
    var res = await pageRead(slug, 'get_context', {}, ctx);
    if (!res || res.success !== true) { return res; }
    var data = res.data;
    if (!isObject(data) || !data.appServerUrl || !data.decodedUserKey) {
      return fallback(slug, 'snowflake-context-unavailable');
    }
    return data;
  }

  function buildQuerySpec(context, sql, options) {
    var body = {
      sqlText: sql,
      asyncExec: false,
      sequenceId: 0,
      querySubmissionTime: Date.now()
    };
    options = options || {};
    if (options.database) { body.database = options.database; }
    if (options.schema) { body.schema = options.schema; }
    if (options.warehouse) { body.warehouse = options.warehouse; }
    if (options.role) { body.role = options.role; }
    return {
      url: String(context.appServerUrl).replace(/\/$/, '') + '/v1/queries',
      method: 'POST',
      headers: {
        'Accept': 'application/json',
        'Content-Type': 'application/json',
        'x-snowflake-context': context.decodedUserKey
      },
      body: JSON.stringify(body),
      query: {},
      authStrategy: 'same-origin-cookie',
      origin: ORIGIN,
      extract: '@'
    };
  }

  function buildChunkSpec(context, queryId, chunkIndex) {
    return {
      url: String(context.appServerUrl).replace(/\/$/, '') + '/v1/queries/' +
        encodeURIComponent(String(queryId)) + '/chunks/' + encodeURIComponent(String(chunkIndex)),
      method: 'GET',
      headers: {
        'Accept': 'application/json',
        'x-snowflake-context': context.decodedUserKey
      },
      body: null,
      query: {},
      authStrategy: 'same-origin-cookie',
      origin: ORIGIN,
      extract: null
    };
  }

  function parseChunkRows(result, slug) {
    if (!result || result.success !== true) { return result; }
    if (result.redirected || result.status === 401 || result.status === 403 ||
        (typeof result.status === 'number' && result.status >= 400)) {
      return fallback(slug, 'snowflake-chunk-http-error');
    }
    if (Array.isArray(result.data)) { return result.data; }
    var text = typeof result.text === 'string' ? result.text : '';
    if (!text) { return []; }
    try {
      var parsed = JSON.parse('[' + text + ']');
      return Array.isArray(parsed) ? parsed : [];
    } catch (_e) {
      return fallback(slug, 'snowflake-chunk-shape-mismatch');
    }
  }

  async function executeQuery(slug, sql, args, ctx) {
    if (!ctx || typeof ctx.executeBoundSpec !== 'function') {
      return fallback(slug, 'snowflake-execute-bound-spec-unavailable');
    }
    var safeSql = normalizeReadSql(sql);
    if (!safeSql) { return fallback(slug, 'snowflake-read-only-sql-required'); }
    var context = await getContext(slug, ctx);
    if (!context || context.success === false) { return context; }

    var res = await ctx.executeBoundSpec(buildQuerySpec(context, safeSql, args || {}), ctx.tabId);
    var raw = responseData(res, slug, 'snowflake-query-http-error');
    if (!raw || raw.success === false) { return raw; }
    if (!isObject(raw) || !raw.status || raw.status.summary !== 'SUCCESS') {
      return fallback(slug, 'snowflake-query-failed-or-shape-mismatch');
    }

    return {
      context: context,
      raw: raw,
      columns: queryColumns(raw),
      rows: parseFirstChunk(raw.result && raw.result.firstChunkData),
      totalRows: totalRows(raw),
      chunkFileCount: num(raw.result && raw.result.chunkFileCount),
      execution: queryExecution(raw)
    };
  }

  async function executeQueryResponse(slug, sql, args, ctx, mapResult) {
    var result = await executeQuery(slug, sql, args, ctx);
    if (!result || result.success === false) { return result; }
    return { success: true, status: 200, data: mapResult(result, args || {}) };
  }

  function mapTableColumn(row) {
    row = list(row);
    return {
      name: str(row[0]),
      type: str(row[1]),
      kind: str(row[2]) || 'COLUMN',
      nullable: str(row[3]) || 'Y',
      default: row[4] ? str(row[4]) : null,
      primaryKey: str(row[5]) || 'N',
      uniqueKey: str(row[6]) || 'N',
      comment: row[7] ? str(row[7]) : null
    };
  }

  // Runs in the page. Reads one chunk of a stored result when it gets args, and runs a SHOW statement otherwise.
  async function readResultInPage(request) {
    const kit = globalThis.FsbPageKit.open(request);

    function isRowList(value) {
      return Array.isArray(value) && value.every(row => Array.isArray(row)
        && row.every(cell => cell === null || typeof cell !== 'object'));
    }

    function isQueryId(value) {
      return /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value);
    }

    // The tab's own key selects one of the accounts that this browser is signed in to.
    const accounts = kit.parseJson(kit.storage('localStorage', 'loggedInAccounts'));
    const contextKey = kit.storage('sessionStorage', 'snowflakeContext');
    const account = kit.isObject(accounts) && accounts[contextKey];
    if (!kit.isObject(account) || !(account.expiresAt > Date.now())) {
      return kit.failure('snowflake-signed-out', 'RECIPE_LOGGED_OUT');
    }
    const shown = location.pathname.split('/').slice(1, 3).join('/').toLowerCase();
    if (![account.snowflakeOrgName + '/' + account.accountAlias, account.region + '/' + account.account]
      .some(name => name.toLowerCase() === shown)) {
      return kit.failure('snowflake-account-mismatch');
    }

    const endpoint = account.appServerUrl + '/v1/queries';
    const headers = {
      'X-Snowflake-Context': contextKey,
      'X-Snowflake-Context-Encoded': '1#' + encodeURIComponent((account.decodedUsername || account.username) + '::' + account.url)
    };

    // A chunk is the rows without the enclosing brackets.
    async function readChunk(queryId, index) {
      const response = await kit.fetchText(endpoint + '/' + queryId + '/chunks/' + index, { headers });
      if (response.status === 404 || response.status === 410) { return kit.failure('snowflake-result-not-found'); }
      if (!response.success) { return response; }
      const rows = kit.parseJson('[' + response.text + ']');
      return isRowList(rows) ? { success: true, rows } : kit.failure('snowflake-response-shape');
    }

    if (request.args) {
      if (!isQueryId(kit.args.queryId)) { return kit.failure('snowflake-invalid-query-id', 'RECIPE_SCHEMA_INVALID'); }
      const chunk = await readChunk(kit.args.queryId, kit.args.chunkIndex);
      return chunk.success ? { success: true, status: 200, data: { rows: chunk.rows, rowCount: chunk.rows.length } } : chunk;
    }

    function tabValue(key) {
      const value = kit.storage('sessionStorage', key);
      return value && value !== 'null' ? value : undefined;
    }

    function summaryOf(response) {
      return response.success && kit.isObject(response.data) && kit.isObject(response.data.status) ? response.data.status.summary : '';
    }

    function isRefused(response) {
      return response.status === 422 || summaryOf(response) === 'ERROR';
    }

    async function submit(sqlText) {
      let response = await kit.fetchJson(endpoint, {
        method: 'POST',
        headers: { ...headers, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sqlText,
          executionContext: { role: tabValue('currentrole'), secondaryRoles: tabValue('currentsecondaryroles') },
          deadlineInMs: 12000
        }),
        timeoutMs: 20000
      });
      for (let tries = 0; tries < 20 && summaryOf(response) === 'RUNNING' && isQueryId(response.data.queryId); tries += 1) {
        const queryId = response.data.queryId;
        await new Promise(resolve => setTimeout(resolve, 500));
        response = await kit.fetchJson(endpoint + '/' + queryId + '?includeFirstChunkData=true', { headers });
        if (summaryOf(response) && response.data.queryId !== queryId) { return kit.failure('snowflake-query-mismatch'); }
      }
      return response;
    }

    let response;
    for (const statement of request.statements) {
      response = await submit(statement);
      if (!isRefused(response)) { break; }
    }
    if (isRefused(response)) { return kit.failure(request.refusal); }
    // The app server sends 410 when it lost the session that ran the query.
    if (response.status === 410) { return kit.failure('snowflake-query-session-lost'); }
    if (!response.success) { return response; }
    if (summaryOf(response) === 'RUNNING') { return kit.failure('snowflake-query-still-running', 'RECIPE_TIMEOUT'); }
    const { queryId, result } = response.data || {};
    if (summaryOf(response) !== 'SUCCESS' || !isQueryId(queryId) || !kit.isObject(result) || !Array.isArray(result.resultColumnMetadata)) {
      return kit.failure('snowflake-response-shape');
    }

    // The answer can hold only part of the first chunk, and no other chunk.
    const chunks = Array.isArray(result.chunkFileMetadatas) && result.chunkFileMetadatas.length
      ? result.chunkFileMetadatas.map(chunk => chunk.rowCount || 0) : [result.firstChunkRowCount || 0];
    let rows = [];
    for (let index = 0; index < chunks.length; index += 1) {
      let part = index === 0 ? kit.parseJson(result.firstChunkData || '[]') : null;
      if (!isRowList(part) || part.length !== chunks[index]) {
        const chunk = await readChunk(queryId, index);
        if (!chunk.success) { return chunk; }
        part = chunk.rows;
      }
      if (part.length !== chunks[index]) { return kit.failure('snowflake-response-shape'); }
      rows = rows.concat(part);
    }

    // The server sends a timestamp as seconds since 1970.
    function cellText(cell, base) {
      return /^TIMESTAMP/.test(base) && /^\d{10}(?:\.\d+)?$/.test(cell)
        ? new Date(Math.round(cell * 1000)).toISOString() : String(cell ?? '');
    }

    const names = result.resultColumnMetadata.map(column => column.name);
    const fields = Object.entries(request.columns).map(([field, column]) => [field, names.indexOf(column)]);
    if (fields.some(([, position]) => position < 0) || rows.some(row => row.length !== names.length)) {
      return kit.failure('snowflake-response-shape');
    }
    return { success: true, status: 200, data: {
      [request.listName]: rows.map(row => Object.fromEntries(fields.map(([field, position]) =>
        [field, cellText(row[position], result.resultColumnMetadata[position].base)]))),
      truncated: rows.length >= 10000
    } };
  }

  function pageBoundRead(action, params, requests, execute) {
    return {
      tier: 'T1a',
      origin: ORIGIN,
      sideEffectClass: 'read',
      params: params,
      boundRead: { requests: requests, maxBytes: MAX_RESULT_BYTES, execute: execute },
      handle: function (args, ctx) {
        return ctx.executeBoundPageRead({ origin: ctx.origin, namespace: 'snowflake', action: action, args: args || {} }, ctx.tabId);
      }
    };
  }

  // statementFor(args, quote) builds the SHOW statement with one way of quoting object names.
  function showRead(action, params, listName, columns, statementFor) {
    return pageBoundRead(action, params, [SUBMIT_REQUEST, RESULT_REQUEST, CHUNK_REQUEST], function (args, ctx) {
      if ((params.required || []).some(function (name) { return !args[name].trim(); })) {
        return ctx.failure('snowflake-blank-argument', 'RECIPE_SCHEMA_INVALID');
      }
      var exact = statementFor(args, exactName);
      var stored = statementFor(args, storedName);
      return ctx.runInPage(readResultInPage, {
        statements: exact === stored ? [exact] : [exact, stored],
        refusal: args.database ? 'snowflake-object-not-found-or-denied' : 'snowflake-statement-refused',
        listName: listName,
        columns: columns
      });
    });
  }

  function pageReadHandler(action, params) {
    return readHandler('snowflake.' + action, params, function (args, ctx) {
      return pageRead('snowflake.' + action, action, args, ctx);
    });
  }

  function readHandler(slug, params, fn) {
    return {
      tier: 'T1a',
      origin: ORIGIN,
      sideEffectClass: 'read',
      params: params,
      async handle(args, ctx) {
        return fn(args || {}, ctx);
      }
    };
  }

  var handlers = {
    'snowflake.diagnose': pageReadHandler('diagnose', EMPTY_PARAMS),
    'snowflake.get_session': pageReadHandler('get_session', EMPTY_PARAMS),
    'snowflake.browse_data': showRead('browse_data', EMPTY_PARAMS, 'databases', DATABASE_COLUMNS, function () {
      return 'SHOW DATABASES LIMIT 10000';
    }),
    'snowflake.search_data': showRead('search_data', SEARCH_PARAMS, 'databases', DATABASE_COLUMNS, function (args) {
      var pattern = args.query.indexOf('%') === -1 ? '%' + args.query + '%' : args.query;
      return 'SHOW DATABASES LIKE ' + stringLiteral(pattern) + ' LIMIT 10000';
    }),
    'snowflake.list_schemas': showRead('list_schemas', DATABASE_PARAMS, 'schemas', {
      name: 'name', database_name: 'database_name', owner: 'owner', created_on: 'created_on', comment: 'comment'
    }, function (args, quote) {
      return 'SHOW SCHEMAS IN DATABASE ' + quote(args.database) + ' LIMIT 10000';
    }),
    'snowflake.list_tables': showRead('list_tables', TABLES_PARAMS, 'tables', {
      name: 'name', database_name: 'database_name', schema_name: 'schema_name', kind: 'kind', owner: 'owner',
      rows: 'rows', created_on: 'created_on', comment: 'comment'
    }, function (args, quote) {
      return 'SHOW TABLES' + (args.pattern ? ' LIKE ' + stringLiteral(args.pattern) : '')
        + ' IN SCHEMA ' + quote(args.database) + '.' + quote(args.schema) + ' LIMIT 10000';
    }),
    // SHOW WAREHOUSES has no LIMIT clause.
    'snowflake.list_warehouses': showRead('list_warehouses', EMPTY_PARAMS, 'warehouses', {
      name: 'name', state: 'state', type: 'type', size: 'size', auto_suspend: 'auto_suspend', auto_resume: 'auto_resume',
      owner: 'owner', running: 'running', queued: 'queued'
    }, function () {
      return 'SHOW WAREHOUSES';
    }),
    'snowflake.list_shared_objects': showRead('list_shared_objects', EMPTY_PARAMS, 'shares', {
      name: 'name', kind: 'kind', databaseName: 'database_name', ownerAccount: 'owner_account',
      created_on: 'created_on', comment: 'comment'
    }, function () {
      return 'SHOW SHARES LIMIT 10000';
    }),
    'snowflake.get_object_details': readHandler('snowflake.get_object_details', OBJECT_PARAMS, async function (args, ctx) {
      var objectName = qualifiedName(args.objectName, 3, 3);
      if (!objectName) { return fallback('snowflake.get_object_details', 'snowflake-invalid-object-name'); }
      return executeQueryResponse('snowflake.get_object_details', 'DESCRIBE TABLE ' + objectName, args, ctx, function (result) {
        return { columns: result.rows.map(mapTableColumn) };
      });
    }),
    'snowflake.run_query': readHandler('snowflake.run_query', QUERY_PARAMS, async function (args, ctx) {
      var maxRows = positiveInt(args.maxRows, 100, 10000);
      var result = await executeQuery('snowflake.run_query', args.query, args, ctx);
      if (!result || result.success === false) { return result; }
      var rawRows = result.rows.slice();
      if (result.chunkFileCount > 1 && rawRows.length < maxRows) {
        var start = rawRows.length === 0 ? 0 : 1;
        for (var i = start; i < result.chunkFileCount; i++) {
          var chunk = await ctx.executeBoundSpec(buildChunkSpec(result.context, result.execution.queryId, i), ctx.tabId);
          var rows = parseChunkRows(chunk, 'snowflake.run_query');
          if (!rows || rows.success === false) { return rows; }
          rawRows = rawRows.concat(rows);
          if (rawRows.length >= maxRows) { break; }
        }
      }
      var limited = rawRows.slice(0, maxRows);
      return {
        success: true,
        status: 200,
        data: {
          columns: result.columns.map(function (c) {
            return { name: c.name, typeName: c.typeName, nullable: c.nullable };
          }),
          rows: rawRowsToObjects(limited, result.columns),
          execution: result.execution,
          rowCount: limited.length,
          totalRows: result.totalRows,
          truncated: rawRows.length > maxRows || result.totalRows > maxRows
        }
      };
    }),
    'snowflake.get_query': pageBoundRead('get_query', QUERY_CHUNK_PARAMS, [CHUNK_REQUEST], function (args, ctx) {
      return ctx.runInPage(readResultInPage, { args: args });
    }),
    'snowflake.list_worksheets': pageReadHandler('list_worksheets', ENTITY_PARAMS),
    'snowflake.list_folders': pageReadHandler('list_folders', ENTITY_PARAMS),
    'snowflake.list_dashboards': pageReadHandler('list_dashboards', ENTITY_PARAMS)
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

  global.FsbHandlerSnowflake = handlers;
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = handlers;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this);
