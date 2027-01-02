(function (global) {
  'use strict';

  /**
   * PowerPoint Microsoft Graph READ head.
   *
   * File and user reads go to Microsoft Graph, and the recent and shared lists to the Office service that the
   * start page uses. They run in the page with the token the page holds for its active account, so the token
   * stays there. Only get_download_url still receives a token through the bounded page read and puts it in a
   * read-only spec. Writes and PPTX edits stay guarded.
   */

  var POWERPOINT_ORIGIN = 'https://powerpoint.cloud.microsoft';
  var POWERPOINT_SERVICE = 'powerpoint.cloud.microsoft';
  var GRAPH_BASE = 'https://graph.microsoft.com/v1.0';
  var FALLBACK_CODE = 'RECIPE_DOM_FALLBACK_PENDING';
  // The page signs work and personal accounts in with this one app.
  var PAGE_CLIENT_IDS = ['2821b473-fe24-4c86-ba16-62834d6e80c3'];
  var USER_SCOPES = ['User.Read', 'User.ReadWrite', 'User.Read.All', 'User.ReadWrite.All'];
  // The page requests .default for its own drive calls. That token carries whatever Files permissions the app has.
  var DRIVE_SCOPES = ['Files.Read', 'Files.ReadWrite', 'Files.Read.All', 'Files.ReadWrite.All',
    'Sites.Read.All', 'Sites.ReadWrite.All', '.default'];

  var STRING = { type: 'string' };
  var INTEGER = { type: 'integer', minimum: 1, maximum: 9007199254740991 };
  var EMPTY_PARAMS = schema({}, []);
  var ITEM_ID_PARAMS = schema({
    item_id: field('Item ID of the PowerPoint file or OneDrive item')
  }, ['item_id']);
  var SLIDE_PARAMS = schema({
    item_id: field('Item ID of the PowerPoint file'),
    slide_number: INTEGER
  }, ['item_id', 'slide_number']);
  var DOWNLOAD_PARAMS = schema({
    item_id: field('Item ID of the file'),
    format: { type: 'string', enum: ['pdf', 'jpg', 'png'] }
  }, ['item_id']);
  var LIST_CHILDREN_PARAMS = schema({
    folder_id: field('Folder item ID; defaults to root'),
    top: { type: 'integer', minimum: 1, maximum: 200 }
  }, []);
  var TOP50_PARAMS = schema({
    top: { type: 'integer', minimum: 1, maximum: 50 }
  }, []);
  var SEARCH_PARAMS = schema({
    query: field('Search query text'),
    top: { type: 'integer', minimum: 1, maximum: 50 }
  }, ['query']);

  var COPY_PARAMS = schema({
    item_id: field('Item ID to copy'),
    name: STRING,
    destination_folder_id: STRING
  }, ['item_id']);
  var CREATE_FOLDER_PARAMS = schema({
    name: field('Folder name'),
    parent_folder_id: STRING
  }, ['name']);
  var CREATE_PRESENTATION_PARAMS = schema({
    name: field('Presentation file name'),
    folder_id: STRING
  }, ['name']);
  var CREATE_LINK_PARAMS = schema({
    item_id: field('Item ID'),
    type: { type: 'string', enum: ['view', 'edit', 'embed'] },
    scope: { type: 'string', enum: ['anonymous', 'organization', 'users'] }
  }, ['item_id', 'type']);
  var DELETE_PERMISSION_PARAMS = schema({
    item_id: field('Item ID'),
    permission_id: field('Permission ID')
  }, ['item_id', 'permission_id']);
  var MOVE_PARAMS = schema({
    item_id: field('Item ID'),
    destination_folder_id: field('Destination folder ID')
  }, ['item_id', 'destination_folder_id']);
  var RENAME_PARAMS = schema({
    item_id: field('Item ID'),
    name: field('New file or folder name')
  }, ['item_id', 'name']);
  var UPDATE_NOTES_PARAMS = schema({
    item_id: field('Item ID of the PowerPoint file'),
    slide_number: INTEGER,
    notes: STRING
  }, ['item_id', 'slide_number', 'notes']);
  var UPDATE_TEXT_PARAMS = schema({
    item_id: field('Item ID of the PowerPoint file'),
    slide_number: INTEGER,
    text: STRING
  }, ['item_id', 'slide_number', 'text']);

  function field(description) {
    return { type: 'string', description: description };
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

  function encodeSegment(value) {
    return encodeURIComponent(String(value || ''));
  }

  function buildQuery(pairs) {
    var parts = [];
    for (var i = 0; i < (pairs || []).length; i++) {
      var key = pairs[i][0];
      var value = pairs[i][1];
      if (value === undefined || value === null || value === '') { continue; }
      parts.push(encodeURIComponent(key) + '=' + encodeURIComponent(String(value)));
    }
    return parts.length ? '?' + parts.join('&') : '';
  }

  function graphGetSpec(path, pairs, graphToken) {
    return {
      url: GRAPH_BASE + path + buildQuery(pairs || []),
      method: 'GET',
      headers: {
        'Accept': 'application/json',
        'Authorization': 'Bearer ' + graphToken
      },
      body: null,
      query: {},
      authStrategy: 'none',
      credentials: 'omit',
      origin: POWERPOINT_ORIGIN,
      extract: '@'
    };
  }

  async function authContext(ctx, slug) {
    if (!ctx || typeof ctx.executeBoundPageRead !== 'function') {
      return fallback(slug, 'powerpoint-page-read-primitive-unavailable');
    }
    var result = await ctx.executeBoundPageRead({
      origin: POWERPOINT_ORIGIN,
      namespace: 'powerpoint',
      action: 'auth_context',
      args: {}
    }, ctx.tabId);
    if (!result || result.success !== true) {
      return result || fallback(slug, 'powerpoint-auth-context-unavailable');
    }
    var data = result.data || {};
    var graphToken = typeof data.graph_token === 'string' ? data.graph_token : '';
    var driveId = typeof data.drive_id === 'string' ? data.drive_id : '';
    if (!graphToken || !driveId) {
      return fallback(slug, 'powerpoint-auth-context-incomplete');
    }
    return {
      success: true,
      graphToken: graphToken,
      driveId: driveId,
      itemId: typeof data.item_id === 'string' ? data.item_id : ''
    };
  }

  function looksLikeGraphError(data) {
    return !!data && typeof data === 'object' && !Array.isArray(data)
      && (Object.prototype.hasOwnProperty.call(data, 'error')
        || Array.isArray(data.errors)
        || typeof data.message === 'string');
  }

  function withMappedData(result, mapped) {
    var out = {};
    for (var k in result) {
      if (Object.prototype.hasOwnProperty.call(result, k)) { out[k] = result[k]; }
    }
    out.data = mapped;
    return out;
  }

  function mapGraphResult(result, slug, mapper) {
    if (!result || result.success !== true) { return result; }
    if (result.redirected || result.status === 401 || result.status === 403) {
      return fallback(slug, 'powerpoint-graph-auth-failed');
    }
    var data = result.data;
    if (!data || typeof data !== 'object' || Array.isArray(data) || looksLikeGraphError(data)) {
      return fallback(slug, 'powerpoint-graph-shape-mismatch');
    }
    try {
      return withMappedData(result, mapper ? mapper(data) : data);
    } catch (err) {
      return fallback(slug, 'powerpoint-map-shape-mismatch');
    }
  }

  async function graphRead(slug, args, ctx, requestForAuth, mapper) {
    if (!ctx || typeof ctx.executeBoundSpec !== 'function') {
      return fallback(slug, 'powerpoint-execute-bound-spec-unavailable');
    }
    var auth = await authContext(ctx, slug);
    if (!auth || auth.success !== true) { return auth; }
    var req = requestForAuth(args || {}, auth);
    if (req && req.fallbackReason) { return fallback(slug, req.fallbackReason); }
    var result = await ctx.executeBoundSpec(graphGetSpec(req.path, req.pairs || [], auth.graphToken), ctx.tabId);
    return mapGraphResult(result, slug, mapper);
  }

  // Throwing makes mapGraphResult report a shape mismatch.
  function listOf(rows) {
    if (!Array.isArray(rows)) { throw new TypeError('not a list'); }
    return rows;
  }

  function idOf(data) {
    if (typeof data.id !== 'string' || !data.id) { throw new TypeError('no id'); }
    return data.id;
  }

  function hasNextPage(data) {
    return !!data['@odata.nextLink'];
  }

  function mapUser(data) {
    return { user: {
      id: idOf(data),
      display_name: data.displayName || '',
      email: data.mail || data.userPrincipalName || ''
    } };
  }

  function mapDrive(data) {
    var quota = data.quota || {};
    return { drive: {
      id: idOf(data),
      name: data.name || '',
      drive_type: data.driveType || '',
      total_bytes: quota.total || 0,
      used_bytes: quota.used || 0,
      remaining_bytes: quota.remaining || 0,
      state: quota.state || ''
    } };
  }

  function displayName(identity) {
    return (identity && identity.user && identity.user.displayName)
      || (identity && identity.application && identity.application.displayName)
      || '';
  }

  function mapDriveItem(item) {
    item = item || {};
    return {
      id: item.id || '',
      name: item.name || '',
      size: item.size || 0,
      web_url: item.webUrl || '',
      mime_type: item.file && item.file.mimeType ? item.file.mimeType : '',
      is_folder: !!item.folder,
      created_by: displayName(item.createdBy),
      created_at: item.createdDateTime || '',
      modified_by: displayName(item.lastModifiedBy),
      modified_at: item.lastModifiedDateTime || ''
    };
  }

  function mapDriveItems(data) {
    return { items: listOf(data.value).map(mapDriveItem), has_more: hasNextPage(data) };
  }

  function mapPermission(permission) {
    permission = permission || {};
    // Graph is replacing grantedTo with grantedToV2, which also names groups. One grantee can appear as both user
    // and siteUser, with an email only on the second.
    var grantee = permission.grantedToV2 || {};
    var identities = [(permission.grantedTo || {}).user, grantee.user, grantee.group, grantee.siteUser, grantee.siteGroup];
    var first = function(name) {
      return identities.reduce(function(found, identity) { return found || (identity || {})[name] || ''; }, '');
    };
    var link = permission.link || {};
    return {
      id: permission.id || '',
      roles: permission.roles || [],
      granted_to: first('displayName'),
      granted_to_email: first('email'),
      link_url: link.webUrl || '',
      link_type: link.type || '',
      link_scope: link.scope || ''
    };
  }

  function mapPermissions(data) {
    return { permissions: listOf(data.value).map(mapPermission), has_more: hasNextPage(data) };
  }

  function mapThumbnailSize(size) {
    size = size || {};
    return {
      url: size.url || '',
      width: size.width || 0,
      height: size.height || 0
    };
  }

  function mapThumbnails(data) {
    return { thumbnails: listOf(data.value).map(function(set) {
      set = set || {};
      return {
        small: mapThumbnailSize(set.small),
        medium: mapThumbnailSize(set.medium),
        large: mapThumbnailSize(set.large)
      };
    }) };
  }

  function mapVersion(version) {
    version = version || {};
    return {
      id: version.id || '',
      modified_by: version.lastModifiedBy && version.lastModifiedBy.user
        ? version.lastModifiedBy.user.displayName || ''
        : '',
      modified_at: version.lastModifiedDateTime || '',
      size: version.size || 0
    };
  }

  function mapVersions(data) {
    return { versions: listOf(data.value).map(mapVersion), has_more: hasNextPage(data) };
  }

  // The service gives a title with or without its extension, and an extension with or without its dot. A file without
  // a title stays without a name.
  function fileName(title, extension) {
    if (!title) { return ''; }
    var suffix = extension ? '.' + extension.replace(/^\./, '') : '';
    return title.toLowerCase().endsWith(suffix.toLowerCase()) ? title : title + suffix;
  }

  function mapRecentFile(row) {
    var created = row.creation_info || {};
    var modified = row.modification_info || {};
    return mapDriveItem({
      id: (row.onedrive_info || {}).item_id,
      name: fileName(row.title, row.extension),
      size: row.file_size,
      webUrl: row.web_url || row.url,
      createdBy: { user: { displayName: (created.user_info || {}).display_name } },
      createdDateTime: created.timestamp,
      lastModifiedBy: { user: { displayName: (modified.user_info || {}).display_name } },
      lastModifiedDateTime: modified.timestamp
    });
  }

  function mapSharedFile(row) {
    var item = mapDriveItem({
      id: row.ItemId,
      name: fileName(row.FileName, row.FileExtension),
      size: row.FileSizeInBytes,
      webUrl: row.WebUrl || row.DocumentUrl,
      createdBy: { user: { displayName: row.CreatedByUserName } },
      createdDateTime: row.CreatedDate,
      lastModifiedDateTime: row.LastModifiedDate
    });
    item.shared_by = row.SharedByUserName || '';
    return item;
  }

  function mapDownloadUrl(data) {
    return {
      download_url: data['@microsoft.graph.downloadUrl'] || '',
      name: data.name || ''
    };
  }

  // Reads Graph with one of request.scopes. Without scopes it reads a list of the start page, as that page does.
  async function readInPage(request) {
    const kit = globalThis.FsbPageKit.open(request);
    // The server can name the account it rendered this page for in either element, or say that there is none. All
    // tabs share the token cache, so another tab may have switched accounts since then.
    const inline = function(id) { return kit.parseJson(globalThis.document.getElementById(id)?.textContent); };
    // PowerPoint stays signed out only on its start page, and signs in if the address asks for it or holds the answer.
    // It decides that once and then cleans the address, so this uses the one that the document was loaded with.
    const startedSignedOut = function() {
      const loaded = globalThis.performance.getEntriesByType('navigation')[0];
      const address = new URL(loaded.name);
      // The page's own sign-in returns through /auth.html, which leaves no trace in the address. A sign-out that passes
      // there goes on to /, and the server's redirect from / drops the referrer.
      const signedIn = loaded.type === 'navigate' && globalThis.document.referrer.startsWith(address.origin + '/auth.html');
      return !signedIn && /^\/(?:[a-z]{2,3}-(?:[a-z]{2}|[a-z]{4})(?:-[a-z]+)?\/?)?$/i.test(address.pathname)
        && !/[?&](?:login_hint|adpLoginHint|prompt)=|[?&#]state=/.test(address.search + address.hash);
    };
    const shown = inline('ahp-auth-bootstrap');
    if (shown?.experience === 'signedOut' && startedSignedOut()) { return kit.failure('powerpoint-signed-out', 'RECIPE_LOGGED_OUT'); }
    const findToken = function(resource, scopes) {
      return kit.microsoftToken({ resource: resource, anyScope: scopes, clientIds: request.clientIds });
    };
    let scheme = 'Bearer ';
    let session;
    if (request.scopes) {
      session = await findToken('https://graph.microsoft.com', request.scopes);
    } else {
      // A work account sends an ordinary bearer token here. An account in the personal tenant sends a ticket instead,
      // even when it has such a token.
      const office = await findToken('https://api.office.net', ['.default']);
      session = office;
      if (!office.success || office.account.tenantId === '9188040d-6c67-4c5b-b112-36a304b66dad') {
        session = await findToken('service::officeapps.live.com', ['mbi_ssl_short']);
        scheme = 't=';
        // Without a ticket, a failed first lookup says more, such as that the token of a work account expired.
        if (session.reason === 'microsoft-token-missing' && !office.success) { session = office; }
      }
    }
    if (!session.success) { return session; }
    const startup = inline('ahp-startup-context');
    const named = [[shown?.account, 'homeAccountId'], [startup, 'homeAccountId'], [startup, 'tenantId']];
    if (named.some(function([source, key]) {
      return source && String(source[key]).toLowerCase() !== session.account[key].toLowerCase();
    })) { return kit.failure('powerpoint-account-mismatch'); }

    let origin = request.scopes ? 'https://graph.microsoft.com' : 'https://recent.svc.cloud.microsoft';
    const headers = request.scopes ? {} : { 'X-Office-Platform': 'Web', 'X-Office-Version': '16.0.8516.1000' };
    if (!request.scopes && scheme === 'Bearer ') {
      const tenant = await kit.fetchJson('https://odc.officeapps.live.com/odc/v2.1/federationprovider?domain='
        + encodeURIComponent(session.account.tenantId),
      { headers: Object.assign({ 'X-Office-Application': '160', 'Enlightened-Hrd-Client': '1' }, headers) });
      // The wrong host could answer with an empty list, so an unknown region is a failure.
      if (!tenant.success || !kit.isObject(tenant.data)) { return kit.failure('powerpoint-tenant-region-unknown'); }
      const provider = String(tenant.data.configProviderName || '').toLowerCase().replace(/[^a-z0-9]/g, '');
      if (provider.includes('eudb') && !provider.includes('noneudb')) { origin = 'https://eu.recent.svc.cloud.microsoft'; }
    }
    if (!request.scopes) { headers['X-Office-Application'] = '186'; }
    headers.Authorization = scheme + session.token;
    const response = await kit.fetchJson(origin + request.path, { headers: headers });
    return response.success ? { success: true, status: response.status, data: response.data } : response;
  }

  function boundRead(action, params, requests, execute) {
    return {
      tier: 'T1a',
      origin: POWERPOINT_ORIGIN,
      sideEffectClass: 'read',
      params: params,
      boundRead: { requests: requests, execute: execute },
      handle: function(args, ctx) {
        return ctx.executeBoundPageRead({
          origin: ctx.origin, namespace: 'powerpoint', action: action, args: args || {}
        }, ctx.tabId);
      }
    };
  }

  function getRequest(origin, path) {
    return { method: 'GET', origin: origin, path: path };
  }

  // Personal drive IDs come back in either case, and sometimes without their leading zeros.
  function sameId(left, right) {
    return String(left).toLowerCase().replace(/^0+/, '') === String(right).toLowerCase().replace(/^0+/, '');
  }

  // The drive that the tab's URL names, read as the page reads it, or else the user's own drive.
  function tabDrive(tabUrl) {
    var id = '';
    new URL(tabUrl).searchParams.forEach(function(value, name) {
      if (!id && name.toLowerCase() === 'driveid') { id = value; }
    });
    return { id: id, path: id ? '/drives/' + encodeSegment(id) : '/me/drive' };
  }

  // requestFor(args, drive) returns { path, pairs, id }. id is what the answer must carry.
  function graphBoundRead(action, params, paths, scopes, requestFor, mapper) {
    return boundRead(action, params, paths.map(function(path) {
      return getRequest('https://graph.microsoft.com', '/v1.0' + path);
    }), async function(args, ctx) {
      if ([args.item_id, args.query].some(function(value) { return value !== undefined && !value.trim(); })) {
        return ctx.failure('powerpoint-argument-blank', 'RECIPE_SCHEMA_INVALID');
      }
      var req = requestFor(args, tabDrive(ctx.tabUrl));
      var result = await ctx.runInPage(readInPage, {
        path: '/v1.0' + req.path + buildQuery(req.pairs), scopes: scopes, clientIds: PAGE_CLIENT_IDS
      });
      // One missing file must not retire the read for the session.
      if (result.status === 404 || result.status === 410) {
        return ctx.failure('powerpoint-item-not-found', 'RECIPE_HTTP_NOT_FOUND');
      }
      if (result.success && req.id && !(result.data && sameId(result.data.id, req.id))) {
        return ctx.failure('powerpoint-item-mismatch');
      }
      return mapGraphResult(result, ctx.slug, mapper);
    });
  }

  function driveRead(action, params, suffix, requestFor, mapper) {
    return graphBoundRead(action, params, ['/drives/*' + suffix, '/me/drive' + suffix], DRIVE_SCOPES, requestFor, mapper);
  }

  // The recent-file service can leave the list out when the account has no files. Any other reply without one is refused.
  function isEmptyRecentReply(data) {
    return Object.keys(data).sort().join() === 'delta_token,diagnostics_data,response_code' && data.response_code === 1
      && typeof data.delta_token === 'string' && data.delta_token !== '' && data.diagnostics_data?.http_status_code === 200;
  }

  function fileListRead(action, path, query, rowsOf, mapRow) {
    return boundRead(action, TOP50_PARAMS, [
      getRequest('https://odc.officeapps.live.com', '/odc/v2.1/federationprovider'),
      getRequest('https://recent.svc.cloud.microsoft', path),
      getRequest('https://eu.recent.svc.cloud.microsoft', path)
    ], async function(args, ctx) {
      var top = args.top || 10;
      // One row more than asked for shows whether the list goes on.
      var pairs = [['apps', 'Word,Excel,PowerPoint,OneNote,Visio,Pdf'], ['show', top + 1]].concat(query, [['rs', 'en']]);
      var result = await ctx.runInPage(readInPage, { path: path + buildQuery(pairs), clientIds: PAGE_CLIENT_IDS });
      return mapGraphResult(result, ctx.slug, function(data) {
        var rows = listOf(rowsOf(data));
        var items = rows.slice(0, top).map(mapRow);
        if (!items.every(function(item) { return item.name || item.web_url; })) { throw new TypeError('not a file'); }
        return { items: items, has_more: rows.length > top };
      });
    });
  }

  function fallbackRead(slug, params, reason) {
    return {
      tier: 'T1a',
      origin: POWERPOINT_ORIGIN,
      sideEffectClass: 'read',
      params: params || EMPTY_PARAMS,
      async handle() {
        return fallback(slug, reason);
      }
    };
  }

  function guarded(slug, sideEffectClass, params, reason) {
    return {
      tier: 'T1a',
      origin: POWERPOINT_ORIGIN,
      sideEffectClass: sideEffectClass,
      params: params,
      async handle() {
        return fallback(slug, reason || 'unverified-powerpoint-mutation');
      }
    };
  }

  function itemPath(drivePath, itemId, suffix) {
    return drivePath + '/items/' + encodeSegment(itemId) + (suffix || '');
  }

  var DRIVE_ITEM_SELECT = 'id,name,size,webUrl,file,folder,createdBy,createdDateTime,lastModifiedBy,lastModifiedDateTime';

  var handlers = {
    'powerpoint.get_current_user': graphBoundRead('get_current_user', EMPTY_PARAMS, ['/me'], USER_SCOPES, function() {
      return { path: '/me', pairs: [['$select', 'displayName,mail,userPrincipalName,id']] };
    }, mapUser),
    // Microsoft creates the OneDrive of a licensed user who has none yet when /me/drive is read.
    'powerpoint.get_drive': driveRead('get_drive', EMPTY_PARAMS, '', function(_args, drive) {
      return { path: drive.path, pairs: [['$select', 'id,name,driveType,quota']], id: drive.id };
    }, mapDrive),
    'powerpoint.get_item': driveRead('get_item', ITEM_ID_PARAMS, '/items/*', function(args, drive) {
      return { path: itemPath(drive.path, args.item_id), pairs: [['$select', DRIVE_ITEM_SELECT]], id: args.item_id };
    }, function(data) { return { item: mapDriveItem(data) }; }),
    'powerpoint.list_children': graphBoundRead('list_children', LIST_CHILDREN_PARAMS, [
      '/drives/*/root/children', '/me/drive/root/children', '/drives/*/items/*/children', '/me/drive/items/*/children'
    ], DRIVE_SCOPES, function(args, drive) {
      var folder = (args.folder_id || '').trim();
      return {
        path: folder ? itemPath(drive.path, folder, '/children') : drive.path + '/root/children',
        pairs: [['$top', args.top || 20], ['$select', DRIVE_ITEM_SELECT]]
      };
    }, mapDriveItems),
    'powerpoint.list_recent': fileListRead('list_recent', '/ocs/v2/recent/docs', [['sort', 'Date']], function(data) {
      return isEmptyRecentReply(data) ? [] : (data.documents || {}).items;
    }, mapRecentFile),
    'powerpoint.list_shared_with_me': fileListRead('list_shared_with_me', '/ocs/docs/v2.0/sharedwithme', [], function(data) {
      return data.shared_documents;
    }, mapSharedFile),
    'powerpoint.search_files': graphBoundRead('search_files', SEARCH_PARAMS, [
      "/me/drive/root/search(q='*')"
    ], DRIVE_SCOPES, function(args) {
      var q = encodeURIComponent(args.query.replace(/'/g, "''"));
      return {
        path: "/me/drive/root/search(q='" + q + "')",
        pairs: [['$top', args.top || 10], ['$select', DRIVE_ITEM_SELECT]]
      };
    }, mapDriveItems),
    'powerpoint.get_download_url': {
      tier: 'T1a',
      origin: POWERPOINT_ORIGIN,
      sideEffectClass: 'read',
      params: DOWNLOAD_PARAMS,
      async handle(args, ctx) {
        var a = args || {};
        if (a.format) {
          return fallback('powerpoint.get_download_url', 'powerpoint-format-download-requires-binary-redirect');
        }
        return graphRead('powerpoint.get_download_url', a, ctx, function(reqArgs, auth) {
          return { path: itemPath('/drives/' + encodeSegment(auth.driveId), reqArgs.item_id), pairs: [] };
        }, mapDownloadUrl);
      }
    },
    'powerpoint.get_thumbnails': driveRead('get_thumbnails', ITEM_ID_PARAMS, '/items/*/thumbnails', function(args, drive) {
      return { path: itemPath(drive.path, args.item_id, '/thumbnails') };
    }, mapThumbnails),
    'powerpoint.list_permissions': driveRead('list_permissions', ITEM_ID_PARAMS, '/items/*/permissions', function(args, drive) {
      return { path: itemPath(drive.path, args.item_id, '/permissions') };
    }, mapPermissions),
    'powerpoint.list_versions': driveRead('list_versions', ITEM_ID_PARAMS, '/items/*/versions', function(args, drive) {
      return { path: itemPath(drive.path, args.item_id, '/versions') };
    }, mapVersions),
    'powerpoint.get_slides': fallbackRead('powerpoint.get_slides', ITEM_ID_PARAMS, 'powerpoint-pptx-binary-parser-unavailable'),
    'powerpoint.get_slide_content': fallbackRead('powerpoint.get_slide_content', SLIDE_PARAMS, 'powerpoint-pptx-binary-parser-unavailable'),
    'powerpoint.get_slide_notes': fallbackRead('powerpoint.get_slide_notes', SLIDE_PARAMS, 'powerpoint-pptx-binary-parser-unavailable'),

    'powerpoint.copy_item': guarded('powerpoint.copy_item', 'write', COPY_PARAMS, 'unverified-powerpoint-copy-item-mutation'),
    'powerpoint.create_folder': guarded('powerpoint.create_folder', 'write', CREATE_FOLDER_PARAMS, 'unverified-powerpoint-create-folder-mutation'),
    'powerpoint.create_presentation': guarded('powerpoint.create_presentation', 'write', CREATE_PRESENTATION_PARAMS, 'unverified-powerpoint-create-presentation-mutation'),
    'powerpoint.create_sharing_link': guarded('powerpoint.create_sharing_link', 'write', CREATE_LINK_PARAMS, 'unverified-powerpoint-create-sharing-link-mutation'),
    'powerpoint.delete_item': guarded('powerpoint.delete_item', 'destructive', ITEM_ID_PARAMS, 'unverified-powerpoint-delete-item-mutation'),
    'powerpoint.delete_permission': guarded('powerpoint.delete_permission', 'destructive', DELETE_PERMISSION_PARAMS, 'unverified-powerpoint-delete-permission-mutation'),
    'powerpoint.delete_slide': guarded('powerpoint.delete_slide', 'destructive', SLIDE_PARAMS, 'unverified-powerpoint-delete-slide-mutation'),
    'powerpoint.get_preview_url': guarded('powerpoint.get_preview_url', 'write', ITEM_ID_PARAMS, 'unverified-powerpoint-preview-url-post'),
    'powerpoint.move_item': guarded('powerpoint.move_item', 'write', MOVE_PARAMS, 'unverified-powerpoint-move-item-mutation'),
    'powerpoint.rename_item': guarded('powerpoint.rename_item', 'write', RENAME_PARAMS, 'unverified-powerpoint-rename-item-mutation'),
    'powerpoint.update_slide_notes': guarded('powerpoint.update_slide_notes', 'write', UPDATE_NOTES_PARAMS, 'unverified-powerpoint-update-slide-notes-mutation'),
    'powerpoint.update_slide_text': guarded('powerpoint.update_slide_text', 'write', UPDATE_TEXT_PARAMS, 'unverified-powerpoint-update-slide-text-mutation')
  };

  if (global.FsbCapabilityCatalog && typeof global.FsbCapabilityCatalog.registerHandler === 'function') {
    for (var slug in handlers) {
      if (Object.prototype.hasOwnProperty.call(handlers, slug)) {
        global.FsbCapabilityCatalog.registerHandler(slug, {
          tier: 'T1a',
          handler: handlers[slug],
          origin: POWERPOINT_ORIGIN,
          descriptor: {
            slug: slug,
            service: POWERPOINT_SERVICE,
            sideEffectClass: handlers[slug].sideEffectClass,
            params: handlers[slug].params
          }
        });
      }
    }
  }

  global.FsbHandlerPowerpoint = handlers;

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = handlers;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this);
