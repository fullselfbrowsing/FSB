(function (global) {
  'use strict';

  /**
   * Google Drive READ head.
   *
   * Reads use the Drive v3 API through the API client that the selected Drive page
   * loads for itself, for the account that the page shows. The writes return a typed
   * fallback, because no live request has confirmed their bodies.
   */

  var ORIGIN = 'https://drive.google.com';
  var SERVICE = 'drive.google.com';
  var API_ORIGIN = 'https://clients6.google.com';
  var FILE_FIELDS = 'kind,id,name,mimeType,modifiedTime,createdTime,size,parents,trashed,starred,shared,webViewLink,iconLink,description,owners(displayName,emailAddress),lastModifyingUser(displayName,emailAddress)';
  var FILE_LIST_FIELDS = 'kind,nextPageToken,files(' + FILE_FIELDS + ')';
  var PERMISSION_LIST_FIELDS = 'kind,nextPageToken,permissions(id,type,role,emailAddress,displayName,domain)';
  var FALLBACK_CODE = 'RECIPE_DOM_FALLBACK_PENDING';
  var INT_LIMIT = 9007199254740991;

  var STRING = { type: 'string' };
  var STRING_ID = { type: 'string', minLength: 1 };
  var BOOLEAN = { type: 'boolean' };
  var EMPTY_PARAMS = schema({}, []);
  var FILE_ID_PARAMS = schema({
    file_id: { type: 'string', description: 'File or folder ID' }
  }, ['file_id']);
  var GET_FILE_PARAMS = FILE_ID_PARAMS;
  var LIST_FILES_PARAMS = schema({
    parent_id: { type: 'string', description: 'Parent folder ID to list contents of. Defaults to root.' },
    page_size: integer(1, 1000, 'Maximum number of files to return'),
    page_token: STRING,
    order_by: STRING,
    include_trashed: BOOLEAN
  }, []);
  var SEARCH_FILES_PARAMS = schema({
    query: { type: 'string', minLength: 1, description: 'Search text to match against file names and content' },
    mime_type: STRING,
    page_size: integer(1, 1000, 'Maximum number of files to return'),
    page_token: STRING,
    include_trashed: BOOLEAN
  }, ['query']);

  var COPY_FILE_PARAMS = schema({
    file_id: { type: 'string', description: 'File ID to copy' },
    name: STRING,
    parent_id: STRING
  }, ['file_id']);
  var CREATE_FILE_PARAMS = schema({
    name: STRING_ID,
    mime_type: STRING,
    parent_id: STRING,
    description: STRING
  }, ['name']);
  var CREATE_FOLDER_PARAMS = schema({
    name: STRING_ID,
    parent_id: STRING,
    description: STRING
  }, ['name']);
  var CREATE_PERMISSION_PARAMS = schema({
    file_id: STRING_ID,
    type: { type: 'string', enum: ['user', 'group', 'domain', 'anyone'] },
    role: { type: 'string', enum: ['reader', 'commenter', 'writer', 'fileOrganizer', 'organizer'] },
    email: STRING,
    domain: STRING,
    send_notification: BOOLEAN
  }, ['file_id', 'type', 'role']);
  var DELETE_PERMISSION_PARAMS = schema({
    file_id: STRING_ID,
    permission_id: STRING_ID
  }, ['file_id', 'permission_id']);
  var MOVE_FILE_PARAMS = schema({
    file_id: STRING_ID,
    from_parent_id: STRING_ID,
    to_parent_id: STRING_ID
  }, ['file_id', 'from_parent_id', 'to_parent_id']);
  var UPDATE_FILE_PARAMS = schema({
    file_id: STRING_ID,
    name: STRING,
    description: STRING,
    starred: BOOLEAN
  }, ['file_id']);

  function schema(properties, required) {
    var out = {
      type: 'object',
      properties: properties || {},
      additionalProperties: false
    };
    if (required && required.length) { out.required = required; }
    return out;
  }

  function integer(min, max, description) {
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
    return typedRecipeError(FALLBACK_CODE, {
      slug: slug,
      reason: reason || 'gdrive-auth-or-shape-mismatch',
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

  function bool(value) {
    return value === true;
  }

  function mapUser(user) {
    user = user || {};
    return {
      display_name: str(user.displayName),
      email: str(user.emailAddress),
      permission_id: str(user.permissionId),
      photo_link: str(user.photoLink)
    };
  }

  function mapStorageQuota(quota) {
    quota = quota || {};
    return {
      limit: str(quota.limit),
      usage: str(quota.usage),
      usage_in_drive: str(quota.usageInDrive),
      usage_in_drive_trash: str(quota.usageInDriveTrash)
    };
  }

  function mapPerson(person) {
    person = person || {};
    return {
      display_name: str(person.displayName),
      email: str(person.emailAddress)
    };
  }

  function mapFile(file) {
    file = file || {};
    return {
      id: str(file.id),
      name: str(file.name),
      mime_type: str(file.mimeType),
      modified_time: str(file.modifiedTime),
      created_time: str(file.createdTime),
      size: str(file.size),
      parents: list(file.parents).map(str),
      trashed: bool(file.trashed),
      starred: bool(file.starred),
      shared: bool(file.shared),
      web_view_link: str(file.webViewLink),
      icon_link: str(file.iconLink),
      description: file.description === undefined ? null : file.description,
      owners: list(file.owners).map(mapPerson),
      last_modifying_user: mapPerson(file.lastModifyingUser)
    };
  }

  function mapPermission(permission) {
    permission = permission || {};
    return {
      id: str(permission.id),
      type: str(permission.type),
      role: str(permission.role),
      email: str(permission.emailAddress),
      display_name: str(permission.displayName),
      domain: str(permission.domain)
    };
  }

  // Google can leave out an empty list. Every entry has an ID.
  function mapRows(rows, mapper) {
    rows = [].concat(rows || []);
    return rows.every(function(row) { return isObject(row) && row.id; }) && rows.map(mapper);
  }

  function mapFileList(data) {
    var files = mapRows(data.files, mapFile);
    return files && { files: files, next_page_token: str(data.nextPageToken) };
  }

  function isFileId(value) {
    return !value || /^[\w-]+$/.test(value);
  }

  function quoted(value) {
    return "'" + value.replace(/\\/g, '\\\\').replace(/'/g, "\\'") + "'";
  }

  // Without corpora, Google searches the "user" corpus. That leaves out shared-drive files that the user neither opened
  // nor was given directly. "allDrives" holds them, but Google can answer such a search incompletely.
  function fileListQuery(args, filter, pageSize, orderBy) {
    return {
      q: filter + (args.include_trashed ? '' : ' and trashed = false'),
      pageSize: args.page_size || pageSize,
      pageToken: args.page_token || undefined,
      orderBy: orderBy,
      fields: FILE_LIST_FIELDS,
      supportsAllDrives: true,
      includeItemsFromAllDrives: true
    };
  }

  // The Google API client is a page global, so this runs in the MAIN world, without the page kit. The method, host
  // and path come from the declared requests. The client signs each request with the browser's Google session.
  async function readDriveInPage(request) {
    function failed(reason, code) { return { success: false, reason: reason, code: code }; }

    // Drive's server writes the account into an inline script: number, user ID, email, locale and a flag for a visitor.
    // Read the text, because Drive's own code replaces the nested arrays of window.__initData with its message objects.
    const bootstrap = Array.from(document.querySelectorAll('script'))
      .map(function (script) { return /^__initData = (.*);$/s.exec(script.textContent); }).find(Boolean);
    const account = (bootstrap && JSON.parse(bootstrap[1])?.[0]?.[9]?.[35]) || [];
    // The client signs with one of these cookies.
    if (account[4] || !/(?:^|;\s*)(?:SAPISID|__Secure-[13]PAPISID)=[^;]/.test(document.cookie)) {
      return failed('gdrive-signed-out', 'RECIPE_LOGGED_OUT');
    }
    if (!account[2]) { return failed('gdrive-account-unknown'); }
    const gapi = window.gapi;
    if (!gapi || !gapi.client || typeof gapi.client.request !== 'function') { return failed('gdrive-api-client-unavailable'); }

    async function get(rule, kind, params) {
      let timer;
      const response = await Promise.race([
        gapi.client.request({
          method: rule.method, root: rule.origin, path: rule.path.replace('*', request.fileId),
          // The browser key that Drive's own page contains.
          params: Object.assign({ key: 'AIzaSyD_InbmSFufIEps5UAt2NmB_3LvBH3Sz_8' }, params),
          // Drive reads an absent number as 0.
          authType: '1p', headers: { 'X-Goog-AuthUser': String(account[0] || 0) }
        }).then(function (value) { return value; }, function (error) { return error; }),
        new Promise(function (resolve) { timer = setTimeout(resolve, 15000, null); })
      ]);
      clearTimeout(timer);
      if (!response) { return failed('gdrive-request-timeout', 'RECIPE_TIMEOUT'); }
      if (!response.status) { return failed('gdrive-request-failed', 'RECIPE_NETWORK_ERROR'); }
      // On a route that names no file, these mean that the route is gone.
      if (rule !== aboutRule && request.fileId && (response.status === 404 || response.status === 410)) { return failed('gdrive-file-not-found'); }
      if (response.status >= 400) { return { success: false, status: response.status }; }
      const data = response.result;
      if (response.status !== 200 || !data || data.kind !== kind) { return failed('gdrive-response-shape'); }
      return { success: true, status: 200, data: data };
    }

    // After a new sign-in in another tab, the number can belong to somebody else. Only /about names the account that
    // answers, so it comes first and must name the one that this page was built for.
    const [aboutRule, rule] = request.requests;
    const about = await get(aboutRule, 'drive#about', rule ? { fields: 'kind,user(emailAddress)' } : request.params);
    if (!about.success) { return about; }
    if (String(about.data.user?.emailAddress).toLowerCase() !== account[2].toLowerCase()) { return failed('gdrive-account-mismatch'); }
    if (!rule) { return about; }

    const params = request.params;
    let permissions = [];
    for (let page = 0; page < 20; page += 1) {
      const answer = await get(rule, request.kind, params);
      // list_permissions has no cursor, so it reads every page.
      if (!answer.success || request.kind !== 'drive#permissionList') { return answer; }
      permissions = permissions.concat(answer.data.permissions || []);
      if (!answer.data.nextPageToken) { return { success: true, status: 200, data: { permissions: permissions } }; }
      params.pageToken = answer.data.nextPageToken;
    }
    return failed('gdrive-permissions-incomplete');
  }

  // path is null when /about is the read itself. query(args) returns the query parameters. project(data, args) returns
  // nothing when the response does not answer the request.
  function readHandler(action, params, path, kind, query, project) {
    return {
      tier: 'T1a',
      origin: ORIGIN,
      sideEffectClass: 'read',
      params: params,
      boundRead: {
        requests: ['/about'].concat(path || []).map(function(route) { return { method: 'GET', origin: API_ORIGIN, path: '/drive/v3' + route }; }),
        async execute(args, ctx) {
          if (!isFileId(args.file_id) || !isFileId(args.parent_id) || args.file_id === '') {
            return ctx.failure('invalid-gdrive-file-id', 'RECIPE_SCHEMA_INVALID');
          }
          var result = await ctx.runInPage(readDriveInPage, { fileId: args.file_id || args.parent_id, kind: kind, params: query(args) }, { world: 'MAIN' });
          if (result.success !== true) { return result.reason ? ctx.failure(result.reason, result.code) : result; }
          var data = project(result.data, args);
          return data ? { success: true, status: result.status, data: data } : ctx.failure('gdrive-response-mismatch');
        }
      },
      handle: function(args, ctx) {
        return ctx.executeBoundPageRead({ origin: ctx.origin, namespace: 'gdrive', action: action, args: args || {} }, ctx.tabId);
      }
    };
  }

  function guarded(slug, sideEffectClass, params, reason) {
    return {
      tier: 'T1a',
      origin: ORIGIN,
      sideEffectClass: sideEffectClass,
      params: params,
      async handle() {
        return fallback(slug, reason || 'gdrive-mutation-uat-required');
      }
    };
  }

  var handlers = {
    'gdrive.get_current_user': readHandler('get_current_user', EMPTY_PARAMS, null, 'drive#about', function() {
      return { fields: 'kind,user(displayName,emailAddress,permissionId,photoLink),storageQuota' };
    }, function(data) {
      return data.user.permissionId && isObject(data.storageQuota) && {
        user: mapUser(data.user),
        storage_quota: mapStorageQuota(data.storageQuota)
      };
    }),
    'gdrive.get_file': readHandler('get_file', GET_FILE_PARAMS, '/files/*', 'drive#file', function() {
      return { fields: FILE_FIELDS, supportsAllDrives: true };
    }, function(data, args) {
      // "root" is Drive's alias for the My Drive folder.
      return data.id && (data.id === args.file_id || args.file_id === 'root') && { file: mapFile(data) };
    }),
    'gdrive.get_storage_quota': readHandler('get_storage_quota', EMPTY_PARAMS, null, 'drive#about', function() {
      return { fields: 'kind,user(emailAddress),storageQuota' };
    }, function(data) {
      return isObject(data.storageQuota) && { storage_quota: mapStorageQuota(data.storageQuota) };
    }),
    'gdrive.list_files': readHandler('list_files', LIST_FILES_PARAMS, '/files', 'drive#fileList', function(args) {
      return fileListQuery(args, quoted(args.parent_id || 'root') + ' in parents', 50, args.order_by || 'modifiedTime desc');
    }, mapFileList),
    'gdrive.list_permissions': readHandler('list_permissions', FILE_ID_PARAMS, '/files/*/permissions', 'drive#permissionList', function() {
      return { fields: PERMISSION_LIST_FIELDS, pageSize: 100, supportsAllDrives: true };
    }, function(data) {
      var permissions = mapRows(data.permissions, mapPermission);
      return permissions && { permissions: permissions };
    }),
    'gdrive.search_files': readHandler('search_files', SEARCH_FILES_PARAMS, '/files', 'drive#fileList', function(args) {
      return fileListQuery(args, 'fullText contains ' + quoted(args.query)
        + (args.mime_type ? ' and mimeType = ' + quoted(args.mime_type) : ''), 20);
    }, mapFileList),

    'gdrive.copy_file': guarded('gdrive.copy_file', 'write', COPY_FILE_PARAMS, 'unverified-gdrive-copy-file-mutation'),
    'gdrive.create_file': guarded('gdrive.create_file', 'write', CREATE_FILE_PARAMS, 'unverified-gdrive-create-file-mutation'),
    'gdrive.create_folder': guarded('gdrive.create_folder', 'write', CREATE_FOLDER_PARAMS, 'unverified-gdrive-create-folder-mutation'),
    'gdrive.create_permission': guarded('gdrive.create_permission', 'write', CREATE_PERMISSION_PARAMS, 'unverified-gdrive-create-permission-mutation'),
    'gdrive.delete_file': guarded('gdrive.delete_file', 'destructive', FILE_ID_PARAMS, 'unverified-gdrive-delete-file-mutation'),
    'gdrive.delete_permission': guarded('gdrive.delete_permission', 'destructive', DELETE_PERMISSION_PARAMS, 'unverified-gdrive-delete-permission-mutation'),
    'gdrive.empty_trash': guarded('gdrive.empty_trash', 'destructive', EMPTY_PARAMS, 'unverified-gdrive-empty-trash-mutation'),
    'gdrive.move_file': guarded('gdrive.move_file', 'write', MOVE_FILE_PARAMS, 'unverified-gdrive-move-file-mutation'),
    'gdrive.restore_file': guarded('gdrive.restore_file', 'write', FILE_ID_PARAMS, 'unverified-gdrive-restore-file-mutation'),
    'gdrive.trash_file': guarded('gdrive.trash_file', 'write', FILE_ID_PARAMS, 'unverified-gdrive-trash-file-mutation'),
    'gdrive.update_file': guarded('gdrive.update_file', 'write', UPDATE_FILE_PARAMS, 'unverified-gdrive-update-file-mutation')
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

  global.FsbHandlerGdrive = handlers;

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = handlers;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this);
