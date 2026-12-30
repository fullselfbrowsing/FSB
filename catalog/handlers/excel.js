(function (global) {
  'use strict';

  /**
   * Excel for the web reads through Microsoft Graph.
   *
   * Each read runs in the selected page, as the account that the page has active, and covers the workbook in
   * that page's address. The access token never leaves the page. Workbook changes, recalculation, formula
   * evaluation and the sign-in reset stay guarded until a live test proves their request bodies.
   */

  var EXCEL_ORIGIN = 'https://excel.cloud.microsoft';
  var EXCEL_SERVICE = 'excel.cloud.microsoft';
  var GRAPH_ORIGIN = 'https://graph.microsoft.com';
  var FALLBACK_CODE = 'RECIPE_DOM_FALLBACK_PENDING';

  // The permissions that Graph documents for each route.
  var USER_SCOPES = ['User.Read', 'User.ReadWrite', 'User.Read.All', 'User.ReadWrite.All'];
  var CELL_SCOPES = ['Files.ReadWrite'];
  var ALL_TABLES_SCOPES = ['Files.Read', 'Files.ReadWrite'];
  var SHARE_SCOPES = ['Files.ReadWrite', 'Files.ReadWrite.All', 'Sites.ReadWrite.All'];
  var FILE_SCOPES = SHARE_SCOPES.concat(['Files.Read', 'Files.Read.All', 'Sites.Read.All']);

  var SHARE_PATH = '/shares/*/driveItem';
  var FILE_PATH = '/drives/*/items/*';
  var ALL_TABLES_ROUTE = '/tables';
  // Graph documents these two for work and school accounts only.
  var WORK_ONLY_ROUTES = [ALL_TABLES_ROUTE, "/worksheets('{worksheet}')/usedRange"];

  var EMPTY_PARAMS = schema({}, []);
  var WORKSHEET_PARAMS = schema({
    worksheet: field('Worksheet name')
  }, ['worksheet']);
  var RANGE_PARAMS = schema({
    worksheet: field('Worksheet name'),
    address: field('Range address in A1 notation')
  }, ['worksheet', 'address']);
  var TABLE_PARAMS = schema({
    table: field('Table name or ID')
  }, ['table']);
  var LIST_TABLES_PARAMS = schema({
    worksheet: { type: 'string', description: 'Optional worksheet name to filter tables by' }
  }, []);
  var CHART_PARAMS = schema({
    worksheet: field('Worksheet name'),
    chart: field('Chart name')
  }, ['worksheet', 'chart']);
  var ADD_NAMED_ITEM_PARAMS = schema({
    name: field('Name for the named item'),
    reference: field('Range reference or named value/formula'),
    comment: { type: 'string', description: 'Optional comment for the named item' }
  }, ['name', 'reference']);
  var ADD_TABLE_COLUMN_PARAMS = schema({
    table: field('Table name or ID'),
    values: matrix('2D column values'),
    index: integer('Zero-based column insertion index')
  }, ['table', 'values']);
  var ADD_TABLE_ROW_PARAMS = schema({
    table: field('Table name or ID'),
    values: matrix('2D row values'),
    index: integer('Zero-based insertion index')
  }, ['table', 'values']);
  var ADD_WORKSHEET_PARAMS = schema({
    name: { type: 'string', description: 'Optional worksheet name' }
  }, []);
  var CALCULATE_PARAMS = schema({
    calculation_type: { type: 'string', enum: ['Recalculate', 'Full', 'FullRebuild'] }
  }, []);
  var CLEAR_RANGE_PARAMS = schema({
    worksheet: field('Worksheet name'),
    address: field('Range address in A1 notation'),
    apply_to: { type: 'string', enum: ['All', 'Contents', 'Formats'] }
  }, ['worksheet', 'address']);
  var CREATE_CHART_PARAMS = schema({
    worksheet: field('Worksheet name'),
    type: field('Chart type'),
    source_data: field('Source data range in A1 notation'),
    series_by: { type: 'string', enum: ['Auto', 'Columns', 'Rows'] }
  }, ['worksheet', 'type', 'source_data']);
  var CREATE_TABLE_PARAMS = schema({
    address: field('Range address containing the table data'),
    has_headers: { type: 'boolean' }
  }, ['address']);
  var DELETE_RANGE_PARAMS = schema({
    worksheet: field('Worksheet name'),
    address: field('Range address in A1 notation'),
    shift: { type: 'string', enum: ['Up', 'Left'] }
  }, ['worksheet', 'address', 'shift']);
  var DELETE_TABLE_ROW_PARAMS = schema({
    table: field('Table name or ID'),
    index: integer('Zero-based row index to delete')
  }, ['table', 'index']);
  var DELETE_WORKSHEET_PARAMS = schema({
    name: field('Worksheet name')
  }, ['name']);
  var EVALUATE_FORMULA_PARAMS = schema({
    worksheet: field('Worksheet name'),
    formula: field('Formula to evaluate')
  }, ['worksheet', 'formula']);
  var INSERT_RANGE_PARAMS = schema({
    worksheet: field('Worksheet name'),
    address: field('Range address in A1 notation'),
    shift: { type: 'string', enum: ['Down', 'Right'] }
  }, ['worksheet', 'address', 'shift']);
  var SORT_RANGE_PARAMS = schema({
    worksheet: field('Worksheet name'),
    address: field('Range address in A1 notation'),
    fields: {
      type: 'array',
      minItems: 1,
      items: schema({
        key: integer('Zero-based column index to sort by'),
        ascending: { type: 'boolean' }
      }, ['key'])
    },
    has_headers: { type: 'boolean' }
  }, ['worksheet', 'address', 'fields']);
  var UPDATE_RANGE_PARAMS = schema({
    worksheet: field('Worksheet name'),
    address: field('Range address in A1 notation'),
    values: matrix('2D values to write'),
    formulas: matrix('2D formulas to write'),
    number_format: {
      type: 'array',
      items: { type: 'array', items: { type: 'string' } }
    }
  }, ['worksheet', 'address']);
  var UPDATE_WORKSHEET_PARAMS = schema({
    name: field('Current worksheet name'),
    new_name: { type: 'string' },
    position: integer('New zero-based worksheet position'),
    visibility: { type: 'string', enum: ['Visible', 'Hidden', 'VeryHidden'] }
  }, ['name']);

  function field(description) {
    return { type: 'string', description: description };
  }

  function integer(description) {
    return { type: 'integer', minimum: 0, maximum: 9007199254740991, description: description };
  }

  function matrix(description) {
    return {
      type: 'array',
      items: { type: 'array', items: {} },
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
    return typedRecipeError(FALLBACK_CODE, {
      slug: slug,
      reason: reason,
      fellBackToDom: true
    });
  }

  function isExcelPageOrigin(origin) {
    return origin === EXCEL_ORIGIN || /^https:\/\/[a-z0-9-]+\.sharepoint\.com$/.test(origin);
  }

  // Runs in the selected page. request.path is relative to the workbook. Without it, the workbook file is read.
  async function readGraphInPage(request) {
    var kit = globalThis.FsbPageKit.open(request);
    var page = new URL(location.href);
    var isSharePoint = page.hostname.endsWith('.sharepoint.com');

    // The MCP server waits 30 seconds for an answer.
    var deadline = Date.now() + 25000;

    // Excel's start page can name the account that its server signed in, in either of two elements. All tabs share
    // the active account in storage, so another tab can have changed it since. The page of an open workbook is one
    // static file for everyone. It names no account, so there the active account decides.
    function inline(id) { return kit.parseJson(document.getElementById(id)?.textContent); }

    // The page obeys signedOut only when it loads on its start page, without a sign-in hint or the state of a
    // sign-in answer. Otherwise it signs in from the cache. It then changes its address, so this needs the one it
    // was loaded from.
    function startsSignedOut() {
      var loaded = new URL(performance.getEntriesByType('navigation')[0].name);
      return /^\/(?:[a-z]{2,3}(?:-[a-z]+)+\/?)?$/i.test(loaded.pathname)
        && !new URLSearchParams(loaded.hash.slice(1)).has('state')
        && !['login_hint', 'adpLoginHint', 'prompt', 'state'].some(function(name) { return loaded.searchParams.has(name); });
    }

    var shown = inline('ahp-auth-bootstrap');
    if (shown?.experience === 'signedOut' && startsSignedOut()) { return kit.failure('excel-signed-out', 'RECIPE_LOGGED_OUT'); }
    var session = await kit.microsoftToken({ resource: 'https://graph.microsoft.com', anyScope: request.scopes });
    if (!session.success) { return session; }
    var startup = inline('ahp-startup-context');
    var named = [[shown?.account, 'homeAccountId'], [startup, 'homeAccountId'], [startup, 'tenantId']];
    if (named.some(function([source, key]) {
      return source && String(source[key]).toLowerCase() !== session.account[key].toLowerCase();
    })) { return kit.failure('excel-account-mismatch'); }
    var isPersonal = session.account.tenantId === '9188040d-6c67-4c5b-b112-36a304b66dad';

    async function get(path) {
      var response = await kit.fetchJson('https://graph.microsoft.com/v1.0' + path,
        { headers: { Authorization: 'Bearer ' + session.token }, timeoutMs: Math.max(1, deadline - Date.now()) });
      if (response.status === 404 || response.status === 410) {
        return kit.failure('excel-resource-not-found', 'RECIPE_HTTP_NOT_FOUND');
      }
      return response.success && (!kit.isObject(response.data) || response.data.error)
        ? kit.failure('excel-graph-response-shape') : response;
    }

    if (request.isUser) {
      var user = await get('/me?$select=displayName,mail,userPrincipalName,id');
      // The ID is the account's object ID. For a personal account it is the last 16 digits of that.
      var id = user.success && String(user.data.id || '').replace(/-/g, '').toLowerCase();
      return user.success && !(id && session.account.localAccountId.replace(/-/g, '').toLowerCase().endsWith(id))
        ? kit.failure('excel-account-mismatch') : user;
    }
    if (isPersonal && request.isWorkOnly) { return kit.failure('excel-personal-workbook-unsupported'); }

    var driveId = page.searchParams.get('driveId');
    var itemId = page.searchParams.get('docId');
    var file = null;
    if (isSharePoint) {
      if (!page.pathname.includes('/:x:/')) { return kit.failure('excel-workbook-not-open'); }
      var shareId = btoa(String.fromCharCode.apply(null, new TextEncoder().encode(page.href)))
        .replace(/=+$/, '').replace(/\//g, '_').replace(/\+/g, '-');
      file = await get('/shares/u!' + shareId + '/driveItem?$select=id,name,parentReference');
      if (!file.success) { return file; }
      driveId = file.data.parentReference && file.data.parentReference.driveId;
      itemId = file.data.id;
    }
    if (!driveId || !itemId) { return kit.failure(file ? 'excel-graph-response-shape' : 'excel-workbook-not-open'); }
    var filePath = '/drives/' + encodeURIComponent(driveId) + '/items/' + encodeURIComponent(itemId);
    if (!request.path) {
      file = file || await get(filePath + '?$select=id,name');
      if (!file.success) { return file; }
      // OneDrive does not keep the case of its IDs.
      if (String(file.data.id).toLowerCase() !== itemId.toLowerCase()) { return kit.failure('excel-workbook-mismatch'); }
      return { success: true, status: file.status, data: { drive_id: driveId, item_id: itemId, name: file.data.name } };
    }

    // Graph asks clients to read the rows and columns of a table in batches.
    function batchPath(skip) {
      var batch = request.isPaged ? (request.path.includes('?') ? '&' : '?') + '$top=100&$skip=' + skip : '';
      return filePath + '/workbook' + request.path + batch;
    }
    var response = await get(batchPath(0));
    // Graph refuses the content of a workbook in a personal OneDrive with 401, although the sign-in is valid.
    if (isPersonal && response.status === 401) { return kit.failure('excel-personal-workbook-unsupported'); }
    // Graph returns no cells for an address of whole rows or columns. The used part of that address has them.
    if (response.success && response.data.values === null && request.usedPath) {
      var whole = response;
      response = await get(filePath + '/workbook' + request.usedPath);
      // The address exists, so this means that all of its cells are empty.
      if (response.code === 'RECIPE_HTTP_NOT_FOUND') {
        return { success: true, status: whole.status, data: {
          address: whole.data.address, rowCount: 0, columnCount: 0, values: [], formulas: [], text: [], numberFormat: []
        } };
      }
    }
    if (!response.success || !Array.isArray(response.data.value)) { return response; }

    var last = response.data;
    var entries = last.value;
    // A full batch or a link means that more can follow.
    function isUnfinished() { return !!last['@odata.nextLink'] || (request.isPaged && last.value.length >= 100); }
    for (var count = 0; request.isPaged && isUnfinished() && count < 20; count++) {
      var next = await get(batchPath(entries.length));
      // Out of time or space. The entries so far go out as an incomplete list.
      if (next.code === 'RECIPE_TIMEOUT' || next.code === 'RECIPE_RESPONSE_TOO_LARGE') { break; }
      if (!next.success) { return next; }
      if (!Array.isArray(next.data.value)) { return kit.failure('excel-graph-response-shape'); }
      var joined = entries.concat(next.data.value);
      // The dispatcher refuses a larger result as a whole.
      if (new TextEncoder().encode(JSON.stringify({ value: joined, isTruncated: true })).byteLength > request.maxBytes) { break; }
      last = next.data;
      entries = joined;
    }
    return { success: true, status: response.status, data: { value: entries, isTruncated: isUnfinished() } };
  }

  // Fills the arguments into a route. Returns an empty string when one is blank.
  function fillRoute(route, args) {
    var isComplete = true;
    var path = route.replace(/\{(\w+)\}/g, function(_match, name) {
      var value = typeof args[name] === 'string' ? args[name] : '';
      isComplete = isComplete && !!value.trim();
      return encodeURIComponent(value.replace(/'/g, "''"));
    });
    return isComplete ? path : '';
  }

  // paths lists every Graph route that the read may use.
  function graphRead(action, params, paths, requestFor, mapper) {
    return {
      tier: 'T1a',
      origin: EXCEL_ORIGIN,
      sideEffectClass: 'read',
      params: params,
      boundRead: {
        requests: paths.map(function(path) { return { method: 'GET', origin: GRAPH_ORIGIN, path: '/v1.0' + path }; }),
        matchesOrigin: isExcelPageOrigin,
        exampleOrigin: EXCEL_ORIGIN,
        execute: async function(args, ctx) {
          var request = requestFor(args, ctx);
          if (!request) { return ctx.failure('invalid-excel-arguments', 'RECIPE_SCHEMA_INVALID'); }
          var result = await ctx.runInPage(readGraphInPage, request);
          if (result.success !== true) { return result; }
          var data = mapper(result.data);
          return data ? { success: true, status: result.status, data: data } : ctx.failure('excel-graph-response-shape');
        }
      },
      async handle(args, ctx) {
        if (!ctx || typeof ctx.executeBoundPageRead !== 'function') {
          return fallback('excel.' + action, 'excel-page-read-primitive-unavailable');
        }
        return ctx.executeBoundPageRead({
          origin: ctx.origin, namespace: 'excel', action: action, args: args || {}
        }, ctx.tabId);
      }
    };
  }

  // Uses the first of the routes whose arguments are all present.
  function workbookRead(action, params, routes, mapper, options) {
    options = options || {};
    var paths = routes.map(function(route) { return FILE_PATH + '/workbook' + route.replace(/\{\w+\}/g, '*'); });
    if (options.hasUsedPart) { paths.push(paths[0] + '/usedRange'); }
    return graphRead(action, params, [SHARE_PATH].concat(paths), function(args, ctx) {
      var route = routes.find(function(candidate) { return fillRoute(candidate, args); });
      var path = route && fillRoute(route, args);
      return path ? {
        path: path + (options.query || ''),
        usedPath: options.hasUsedPart ? path + '/usedRange' : '',
        isPaged: !!options.isPaged,
        isWorkOnly: WORK_ONLY_ROUTES.includes(route),
        // On SharePoint the token must also cover the sharing route.
        scopes: route === ALL_TABLES_ROUTE && ctx.origin === EXCEL_ORIGIN ? ALL_TABLES_SCOPES : CELL_SCOPES
      } : null;
    }, mapper);
  }

  function mapUser(data) {
    return { user: {
      id: data.id,
      display_name: data.displayName || '',
      email: data.mail || data.userPrincipalName || ''
    } };
  }

  function mapWorksheet(w) {
    return {
      id: w.id || '',
      name: w.name,
      position: w.position || 0,
      visibility: w.visibility || 'Visible'
    };
  }

  function mapRange(r) {
    var hasCells = [r.values, r.formulas, r.text, r.numberFormat].every(function(cells) {
      return Array.isArray(cells) && cells.length === r.rowCount;
    });
    return hasCells && typeof r.address === 'string' ? { range: {
      address: r.address,
      row_count: r.rowCount,
      column_count: r.columnCount || 0,
      values: r.values,
      formulas: r.formulas,
      text: r.text,
      number_format: r.numberFormat
    } } : null;
  }

  function mapTable(t) {
    return {
      id: t.id || '',
      name: t.name,
      show_headers: t.showHeaders !== false,
      show_totals: !!t.showTotals,
      style: t.style || ''
    };
  }

  function mapTableColumn(c) {
    return {
      id: c.id || '',
      name: c.name,
      index: c.index || 0
    };
  }

  function mapTableRow(r) {
    return {
      index: r.index,
      values: r.values
    };
  }

  function mapNamedItem(n) {
    return {
      name: n.name,
      type: n.type || '',
      value: String(n.value === undefined || n.value === null ? '' : n.value),
      visible: n.visible !== false
    };
  }

  function mapChart(c) {
    return {
      id: c.id || '',
      name: c.name,
      height: c.height || 0,
      width: c.width || 0,
      top: c.top || 0,
      left: c.left || 0
    };
  }

  function hasName(entry) { return !!entry && typeof entry.name === 'string'; }

  function isTableRow(entry) { return !!entry && Number.isInteger(entry.index) && Array.isArray(entry.values); }

  function listMapper(key, mapper, isEntry) {
    return function(data) {
      if (!Array.isArray(data.value) || !data.value.every(isEntry || hasName)) { return null; }
      var out = {};
      out[key] = data.value.map(mapper);
      if (data.isTruncated) { out.truncated = true; }
      return out;
    };
  }

  function guarded(slug, sideEffectClass, params, reason) {
    return {
      tier: 'T1a',
      origin: EXCEL_ORIGIN,
      sideEffectClass: sideEffectClass,
      params: params,
      async handle() {
        return fallback(slug, reason || 'unverified-excel-mutation');
      }
    };
  }

  var handlers = {
    'excel.get_current_user': graphRead('get_current_user', EMPTY_PARAMS, ['/me'], function() {
      return { isUser: true, scopes: USER_SCOPES };
    }, mapUser),
    'excel.get_range': workbookRead('get_range', RANGE_PARAMS,
      ["/worksheets('{worksheet}')/range(address='{address}')"], mapRange, { hasUsedPart: true }),
    'excel.get_table_columns': workbookRead('get_table_columns', TABLE_PARAMS,
      ["/tables('{table}')/columns"], listMapper('columns', mapTableColumn),
      // Without this, each column brings all of its cells.
      { isPaged: true, query: '?$select=id,name,index' }),
    'excel.get_table_rows': workbookRead('get_table_rows', TABLE_PARAMS,
      ["/tables('{table}')/rows"], listMapper('rows', mapTableRow, isTableRow), { isPaged: true }),
    'excel.get_used_range': workbookRead('get_used_range', WORKSHEET_PARAMS,
      ["/worksheets('{worksheet}')/usedRange"], mapRange),
    'excel.get_workbook_info': graphRead('get_workbook_info', EMPTY_PARAMS, [SHARE_PATH, FILE_PATH], function(_args, ctx) {
      return { scopes: ctx.origin === EXCEL_ORIGIN ? FILE_SCOPES : SHARE_SCOPES };
    }, function(workbook) { return hasName(workbook) ? { workbook: workbook } : null; }),
    'excel.list_charts': workbookRead('list_charts', WORKSHEET_PARAMS,
      ["/worksheets('{worksheet}')/charts"], listMapper('charts', mapChart)),
    'excel.list_named_items': workbookRead('list_named_items', EMPTY_PARAMS,
      ['/names'], listMapper('named_items', mapNamedItem)),
    'excel.list_tables': workbookRead('list_tables', LIST_TABLES_PARAMS,
      ["/worksheets('{worksheet}')/tables", ALL_TABLES_ROUTE], listMapper('tables', mapTable)),
    'excel.list_worksheets': workbookRead('list_worksheets', EMPTY_PARAMS,
      ['/worksheets'], listMapper('worksheets', mapWorksheet)),

    'excel.add_named_item': guarded('excel.add_named_item', 'write', ADD_NAMED_ITEM_PARAMS, 'unverified-excel-add-named-item-mutation'),
    'excel.add_table_column': guarded('excel.add_table_column', 'write', ADD_TABLE_COLUMN_PARAMS, 'unverified-excel-add-table-column-mutation'),
    'excel.add_table_row': guarded('excel.add_table_row', 'write', ADD_TABLE_ROW_PARAMS, 'unverified-excel-add-table-row-mutation'),
    'excel.add_worksheet': guarded('excel.add_worksheet', 'write', ADD_WORKSHEET_PARAMS, 'unverified-excel-add-worksheet-mutation'),
    'excel.calculate_workbook': guarded('excel.calculate_workbook', 'write', CALCULATE_PARAMS, 'unverified-excel-calculate-workbook-mutation'),
    'excel.clear_range': guarded('excel.clear_range', 'write', CLEAR_RANGE_PARAMS, 'unverified-excel-clear-range-mutation'),
    'excel.create_chart': guarded('excel.create_chart', 'write', CREATE_CHART_PARAMS, 'unverified-excel-create-chart-mutation'),
    'excel.create_table': guarded('excel.create_table', 'write', CREATE_TABLE_PARAMS, 'unverified-excel-create-table-mutation'),
    'excel.delete_chart': guarded('excel.delete_chart', 'destructive', CHART_PARAMS, 'unverified-excel-delete-chart-mutation'),
    'excel.delete_range': guarded('excel.delete_range', 'destructive', DELETE_RANGE_PARAMS, 'unverified-excel-delete-range-mutation'),
    'excel.delete_table': guarded('excel.delete_table', 'destructive', TABLE_PARAMS, 'unverified-excel-delete-table-mutation'),
    'excel.delete_table_row': guarded('excel.delete_table_row', 'destructive', DELETE_TABLE_ROW_PARAMS, 'unverified-excel-delete-table-row-mutation'),
    'excel.delete_worksheet': guarded('excel.delete_worksheet', 'destructive', DELETE_WORKSHEET_PARAMS, 'unverified-excel-delete-worksheet-mutation'),
    'excel.evaluate_formula': guarded('excel.evaluate_formula', 'write', EVALUATE_FORMULA_PARAMS, 'unverified-excel-evaluate-formula-temp-cell-mutation'),
    'excel.insert_range': guarded('excel.insert_range', 'write', INSERT_RANGE_PARAMS, 'unverified-excel-insert-range-mutation'),
    'excel.reauthenticate': guarded('excel.reauthenticate', 'write', EMPTY_PARAMS, 'unverified-excel-reauthenticate-cache-clear-reload'),
    'excel.sort_range': guarded('excel.sort_range', 'write', SORT_RANGE_PARAMS, 'unverified-excel-sort-range-mutation'),
    'excel.update_range': guarded('excel.update_range', 'write', UPDATE_RANGE_PARAMS, 'unverified-excel-update-range-mutation'),
    'excel.update_worksheet': guarded('excel.update_worksheet', 'write', UPDATE_WORKSHEET_PARAMS, 'unverified-excel-update-worksheet-mutation')
  };

  if (global.FsbCapabilityCatalog && typeof global.FsbCapabilityCatalog.registerHandler === 'function') {
    for (var slug in handlers) {
      if (Object.prototype.hasOwnProperty.call(handlers, slug)) {
        global.FsbCapabilityCatalog.registerHandler(slug, {
          tier: 'T1a',
          handler: handlers[slug],
          origin: EXCEL_ORIGIN,
          descriptor: {
            slug: slug,
            service: EXCEL_SERVICE,
            sideEffectClass: handlers[slug].sideEffectClass,
            params: handlers[slug].params
          }
        });
      }
    }
  }

  global.FsbHandlerExcel = handlers;

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = handlers;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this);
