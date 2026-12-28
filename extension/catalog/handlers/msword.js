(function (global) {
  'use strict';

  /**
   * Microsoft Word reads.
   *
   * The page function runs in the selected Word tab. It takes the token that the page cached
   * for its active account, sends the declared request and returns only the projected result.
   * Files come from Microsoft Graph. The recent and shared lists come from the Office service
   * that Word's home page uses, because Graph retires its own versions of both. Changes stay
   * guarded, because no request body for them has been confirmed with a signed-in account.
   */

  var MSWORD_ORIGIN = 'https://word.cloud.microsoft';
  var MSWORD_SERVICE = 'word.cloud.microsoft';
  var GRAPH_ORIGIN = 'https://graph.microsoft.com';
  var FALLBACK_CODE = 'RECIPE_DOM_FALLBACK_PENDING';

  var EMPTY_PARAMS = schema({}, []);
  var ITEM_ID_PARAMS = schema({
    item_id: stringParam('File or folder ID')
  }, ['item_id']);
  var LIST_CHILDREN_PARAMS = schema({
    item_id: { type: 'string', description: 'Folder ID; omit for drive root' },
    top: integerParam('Maximum results to return', 1, 200),
    order_by: { type: 'string', description: 'Optional sort expression, such as name asc' }
  }, []);
  var TOP50_PARAMS = schema({
    top: integerParam('Maximum results to return', 1, 50)
  }, []);
  var RECENT_PARAMS = schema({
    limit: integerParam('Maximum recent documents to return', 1, 50)
  }, []);
  var SEARCH_PARAMS = schema({
    query: stringParam('Search query text'),
    top: integerParam('Maximum results to return', 1, 50)
  }, ['query']);

  var APPEND_PARAMS = schema({
    item_id: stringParam('File ID of the .docx document to append to'),
    paragraphs: stringArrayParam('Text paragraphs to append at the end of the document')
  }, ['item_id', 'paragraphs']);
  var COPY_PARAMS = schema({
    item_id: stringParam('File or folder ID to copy'),
    destination_id: { type: 'string', description: 'Optional destination folder ID' },
    name: { type: 'string', description: 'Optional copied item name' }
  }, ['item_id']);
  var CREATE_DOCUMENT_PARAMS = schema({
    path: stringParam('Destination path for the new .docx document'),
    paragraphs: stringArrayParam('Initial document paragraphs')
  }, ['path', 'paragraphs']);
  var CREATE_FOLDER_PARAMS = schema({
    name: stringParam('Folder name'),
    parent_id: { type: 'string', description: 'Optional parent folder ID; omit for drive root' }
  }, ['name']);
  var CREATE_SHARING_LINK_PARAMS = schema({
    item_id: stringParam('File or folder ID'),
    type: { type: 'string', description: 'Link type, such as view or edit' },
    scope: { type: 'string', description: 'Link scope, such as anonymous or organization' }
  }, ['item_id']);
  var DELETE_PERMISSION_PARAMS = schema({
    item_id: stringParam('File or folder ID'),
    permission_id: stringParam('Permission ID to delete')
  }, ['item_id', 'permission_id']);
  var MOVE_ITEM_PARAMS = schema({
    item_id: stringParam('File or folder ID to move'),
    destination_id: stringParam('Destination parent folder ID')
  }, ['item_id', 'destination_id']);
  var RENAME_ITEM_PARAMS = schema({
    item_id: stringParam('File or folder ID to rename'),
    name: stringParam('New file or folder name')
  }, ['item_id', 'name']);
  var REPLACE_TEXT_PARAMS = schema({
    item_id: stringParam('File ID of the .docx document'),
    find: stringParam('Text to search for'),
    replace: { type: 'string', description: 'Replacement text' }
  }, ['item_id', 'find', 'replace']);
  var RESTORE_VERSION_PARAMS = schema({
    item_id: stringParam('File ID'),
    version_id: stringParam('Version ID to restore')
  }, ['item_id', 'version_id']);
  var UPDATE_DOCUMENT_PARAMS = schema({
    item_id: stringParam('File ID of the .docx document to update'),
    paragraphs: stringArrayParam('New text paragraphs for the document body')
  }, ['item_id', 'paragraphs']);
  var UPDATE_FILE_CONTENT_PARAMS = schema({
    item_id: stringParam('File ID to replace'),
    content: { type: 'string', description: 'New file content' },
    content_type: { type: 'string', description: 'Optional MIME type for the new content' }
  }, ['item_id', 'content']);
  var UPLOAD_FILE_PARAMS = schema({
    path: stringParam('Destination path in OneDrive'),
    content: { type: 'string', description: 'File content to upload' },
    content_type: { type: 'string', description: 'Optional MIME type for the uploaded content' }
  }, ['path', 'content']);

  var DRIVE_ITEM_SELECT = '$select=id,name,folder,file,size,lastModifiedDateTime,webUrl,parentReference,createdDateTime,description';
  var USER_SCOPES = ['User.Read', 'User.ReadWrite', 'User.Read.All', 'User.ReadWrite.All'];
  var FILE_SCOPES = ['Files.Read', 'Files.ReadWrite', 'Files.Read.All', 'Files.ReadWrite.All', 'Sites.Read.All', 'Sites.ReadWrite.All'];
  var SHARE_SCOPES = ['Files.ReadWrite', 'Files.ReadWrite.All', 'Sites.ReadWrite.All'];

  function schema(properties, required) {
    var out = {
      type: 'object',
      properties: properties || {},
      additionalProperties: false
    };
    if (required && required.length) { out.required = required; }
    return out;
  }

  function stringParam(description) {
    return { type: 'string', minLength: 1, description: description };
  }

  function integerParam(description, min, max) {
    return { type: 'integer', minimum: min, maximum: max, description: description };
  }

  function stringArrayParam(description) {
    return {
      type: 'array',
      minItems: 1,
      items: { type: 'string' },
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
      reason: reason,
      fellBackToDom: true
    });
  }

  // Runs in the selected tab. route.path names a request to Graph, route.officePath one to the Office service.
  async function readWordInPage(request) {
    var kit = globalThis.FsbPageKit.open(request);
    var route = request.route;

    function text(value) { return typeof value === 'string' ? value : ''; }
    function count(value) { return typeof value === 'number' ? value : 0; }
    // A 410 for one deleted item would otherwise switch the read off for every item.
    function isGone(result) { return result.status === 404 || result.status === 410; }

    function item(fields) {
      return Object.assign({
        id: '', name: '', size: 0, is_folder: false, mime_type: '', web_url: '', created_at: '',
        last_modified_at: '', parent_path: '', parent_id: '', description: ''
      }, fields);
    }

    function driveItem(raw) {
      return item({
        id: text(raw.id),
        name: text(raw.name),
        size: count(raw.size),
        is_folder: !!raw.folder,
        mime_type: text(raw.file?.mimeType),
        web_url: text(raw.webUrl),
        created_at: text(raw.createdDateTime),
        last_modified_at: text(raw.lastModifiedDateTime),
        parent_path: text(raw.parentReference?.path),
        parent_id: text(raw.parentReference?.id),
        description: text(raw.description)
      });
    }

    // Graph replaces grantedTo with grantedToV2, which can also name a group. A link can have several people.
    function grantee(identities) {
      var who = identities?.user || identities?.group || identities?.siteUser || identities?.siteGroup;
      return text(who?.displayName);
    }

    var project = {
      item: driveItem,
      user: function (raw) {
        return { id: text(raw.id), display_name: text(raw.displayName), email: text(raw.mail) || text(raw.userPrincipalName) };
      },
      drive: function (raw) {
        return {
          id: text(raw.id),
          name: text(raw.name),
          drive_type: text(raw.driveType),
          quota: {
            total: count(raw.quota?.total),
            used: count(raw.quota?.used),
            remaining: count(raw.quota?.remaining),
            state: text(raw.quota?.state)
          }
        };
      },
      permission: function (raw) {
        var people = [raw.grantedToV2 || raw.grantedTo].concat(raw.grantedToIdentitiesV2 || raw.grantedToIdentities || []);
        return {
          id: text(raw.id),
          roles: Array.isArray(raw.roles) ? raw.roles.map(text) : [],
          link_url: text(raw.link?.webUrl),
          link_type: text(raw.link?.type),
          granted_to: people.map(grantee).filter(Boolean).join(', ')
        };
      },
      version: function (raw) {
        return { id: text(raw.id), last_modified_at: text(raw.lastModifiedDateTime), size: count(raw.size) };
      },
      recent: function (raw) {
        var name = text(raw.title);
        var ending = text(raw.extension).replace(/^\.?(?=.)/, '.');
        return item({
          id: text(raw.onedrive_info?.item_id),
          name: name && !name.toLowerCase().endsWith(ending.toLowerCase()) ? name + ending : name,
          size: count(raw.file_size),
          // url is the storage address for desktop apps.
          web_url: text(raw.web_url) || text(raw.url),
          created_at: text(raw.creation_info?.timestamp),
          last_modified_at: text(raw.modification_info?.timestamp)
        });
      },
      shared: function (raw) {
        return item({
          id: text(raw.ItemId),
          name: text(raw.FileName),
          size: count(raw.FileSizeInBytes),
          web_url: text(raw.WebUrl) || text(raw.DocumentUrl),
          created_at: text(raw.CreatedDate),
          last_modified_at: text(raw.LastModifiedDate)
        });
      }
    }[route.type];

    function isPersonal(session) { return session.account.tenantId === '9188040d-6c67-4c5b-b112-36a304b66dad'; }

    // Word asks for one token for a personal account and for another one for a work account.
    async function officeSession() {
      var session = await kit.microsoftToken({ resource: 'service::officeapps.live.com', anyScope: ['mbi_ssl_short'] });
      if (session.success || session.reason === 'microsoft-token-expired') { return session; }
      session = await kit.microsoftToken({ resource: 'https://api.office.net', anyScope: ['.default'] });
      return session.success && isPersonal(session) ? kit.failure('microsoft-token-missing') : session;
    }

    // Word keeps the lists of a tenant in the EU Data Boundary on a host of their own. It also uses that host
    // when it cannot tell. Without these headers the lookup leaves the marker out.
    async function officeHost(session, headers) {
      if (isPersonal(session)) { return 'https://recent.svc.cloud.microsoft'; }
      var tenant = await kit.fetchJson('https://odc.officeapps.live.com/odc/v2.1/federationprovider?domain=' + encodeURIComponent(session.account.tenantId),
        { headers: Object.assign({}, headers, { 'X-Office-Application': '160', 'Enlightened-Hrd-Client': '1' }) });
      return !tenant.success || /(?<!non-?)eudb/i.test(text(tenant.data?.configProviderName))
        ? 'https://eu.recent.svc.cloud.microsoft' : 'https://recent.svc.cloud.microsoft';
    }

    // The service can leave the list out when it has no documents. Any other reply without one is refused.
    function isEmptyReply(body) {
      return kit.isObject(body) && Object.keys(body).sort().join() === 'delta_token,diagnostics_data,response_code'
        && body.response_code === 1 && !!text(body.delta_token) && body.diagnostics_data?.http_status_code === 200;
    }

    // Word stays signed out only on its landing page, and signs in if the address asks for it or holds the answer.
    // It decides that once and then cleans the address, so this uses the one that the document was loaded with.
    function startedSignedOut() {
      var loaded = globalThis.performance.getEntriesByType('navigation')[0];
      var address = new URL(loaded.name);
      // Word's own sign-in returns through /auth.html, which leaves no trace in the address. A sign-out that passes there
      // goes on to /, and the server's redirect from / drops the referrer.
      var signedIn = loaded.type === 'navigate' && globalThis.document.referrer.startsWith(address.origin + '/auth.html');
      return !signedIn && /^\/(?:[a-z]{2,3}-(?:[a-z]{2}|[a-z]{4})(?:-[a-z]+)?\/?)?$/i.test(address.pathname)
        && !/[?&](?:login_hint|adpLoginHint|prompt)=|[?&#]state=/.test(address.search + address.hash);
    }

    // The server can name the account it rendered this page for in either element, or say that there is none. All
    // tabs share the token cache, so another tab may have switched accounts since then.
    function inline(id) { return kit.parseJson(globalThis.document.getElementById(id)?.textContent); }
    var shown = inline('ahp-auth-bootstrap');
    if (shown?.experience === 'signedOut' && startedSignedOut()) { return kit.failure('msword-signed-out', 'RECIPE_LOGGED_OUT'); }
    var session = route.officePath ? await officeSession()
      : await kit.microsoftToken({ resource: 'https://graph.microsoft.com', anyScope: request.anyScope });
    if (!session.success) { return session; }
    var startup = inline('ahp-startup-context');
    var named = [[shown?.account, 'homeAccountId'], [startup, 'homeAccountId'], [startup, 'tenantId']];
    if (named.some(function ([source, key]) {
      return source && String(source[key]).toLowerCase() !== session.account[key].toLowerCase();
    })) { return kit.failure('msword-account-mismatch'); }

    var address, headers;
    if (!route.officePath) {
      address = 'https://graph.microsoft.com/v1.0' + route.path;
      headers = { Authorization: 'Bearer ' + session.token };
    } else {
      // Word sends its build number, and this older one when the page names none.
      var build = /\bbuildVersion:"(?!unknown")([\w.-]+)"/.exec(kit.inlineScripts('buildVersion').join());
      var office = { 'X-Office-Platform': 'Web', 'X-Office-Version': build ? build[1] : '16.0.8516.1000' };
      address = await officeHost(session, office) + route.officePath;
      headers = Object.assign(office, { Authorization: (isPersonal(session) ? 't=' : 'Bearer ') + session.token, 'X-Office-Application': '184' });
    }
    var response = await kit.fetchJson(address, { headers: headers });
    // The arguments cannot cause this. Word's own page has received it for a personal account.
    if (route.officePath && response.status === 400) { return kit.failure('msword-office-list-refused'); }
    if (!route.officePath && route.type !== 'user' && isGone(response)) { return kit.failure('msword-item-not-found'); }
    if (!response.success) { return response; }

    var body = response.data;
    var rows = !route.list ? [body] : route.type === 'recent' ? (isEmptyReply(body) ? [] : body?.documents?.items)
      : route.type === 'shared' ? body?.shared_documents : body?.value;
    if (!kit.isObject(body) || body.error || body.error_data?.message || !Array.isArray(rows) || !rows.every(kit.isObject)) {
      return kit.failure('msword-response-shape-mismatch');
    }
    var records = rows.map(project).filter(function (record) { return route.officePath ? record.name || record.web_url : record.id; });
    // An Office list can hold a row that names no document. Graph always sends an ID.
    if (route.officePath ? rows.length && !records.length : records.length < rows.length) {
      return kit.failure('msword-response-shape-mismatch');
    }
    // OneDrive changes the case of personal IDs between responses.
    if (route.id && records[0].id.toLowerCase() !== route.id.toLowerCase()) { return kit.failure('msword-item-mismatch'); }

    var data;
    if (route.list) {
      data = { [route.list]: records.slice(0, route.limit),
        has_more: !!body['@odata.nextLink'] || rows.length >= route.limit };
    } else if (route.content) {
      if (!body.file) { return kit.failure('msword-item-is-not-a-file'); }
      // The address carries its own access key, so it gets no token and stays in the page.
      address = text(body['@microsoft.graph.downloadUrl']);
      if (!address) { return kit.failure('msword-download-url-unavailable'); }
      response = await kit.fetchText(address, { headers: { Accept: 'text/plain, */*' }, timeoutMs: 25000 });
      if (isGone(response)) { return kit.failure('msword-item-not-found'); }
      if (!response.success) { return response; }
      // The decoder puts U+FFFD where the bytes are not UTF-8.
      if (/[\u0000\ufffd]/.test(response.text)) { return kit.failure('msword-file-is-not-utf8-text'); }
      data = { content: response.text, size: count(body.size) };
    } else {
      data = { [route.type]: records[0] };
      if (route.active) {
        var driveId = text(body.parentReference?.driveId);
        if (!driveId || (route.webOrigin && !records[0].web_url.startsWith(route.webOrigin + '/'))) {
          return kit.failure('msword-document-mismatch');
        }
        data.drive_id = driveId;
      }
    }
    return { success: true, status: response.status, data: data };
  }

  function isPageOrigin(origin) {
    return /^https:\/\/(?:word\.cloud\.microsoft|[a-z0-9-]+\.sharepoint\.com)$/.test(origin);
  }

  function isItemId(value) {
    return typeof value === 'string' && /^[A-Za-z0-9!_-]+$/.test(value);
  }

  function boundRead(slug, params, contract, routeFor) {
    return {
      tier: 'T1a',
      origin: MSWORD_ORIGIN,
      sideEffectClass: 'read',
      params: params,
      boundRead: Object.assign({
        execute: function (args, ctx) {
          if (args.item_id && !isItemId(args.item_id)) { return ctx.failure('msword-invalid-item-id', 'RECIPE_SCHEMA_INVALID'); }
          var route = routeFor(args, ctx);
          return route.success === false ? route
            : ctx.runInPage(readWordInPage, { route: route, anyScope: route.anyScope || FILE_SCOPES });
        }
      }, contract),
      handle: function (args, ctx) {
        return ctx.executeBoundPageRead({ origin: ctx.origin, namespace: 'msword', action: slug.slice(7), args: args || {} }, ctx.tabId);
      }
    };
  }

  function graph(paths, downloads) {
    return {
      requests: paths.map(function (path) { return { method: 'GET', origin: GRAPH_ORIGIN, path: '/v1.0' + path }; }).concat(downloads || []),
      matchesOrigin: isPageOrigin,
      exampleOrigin: MSWORD_ORIGIN
    };
  }

  function officeList(path) {
    return { requests: [
      { method: 'GET', origin: 'https://recent.svc.cloud.microsoft', path: path },
      { method: 'GET', origin: 'https://eu.recent.svc.cloud.microsoft', path: path },
      { method: 'GET', origin: 'https://odc.officeapps.live.com', path: '/odc/v2.1/federationprovider', credentials: 'omit' }
    ] };
  }

  function itemPath(id) {
    return '/me/drive/items/' + encodeURIComponent(id);
  }

  function activeDocumentRoute(_args, ctx) {
    var url = new URL(ctx.tabUrl);
    if (url.origin === MSWORD_ORIGIN) {
      // Word reads these names without regard to case.
      var query = {};
      url.searchParams.forEach(function (value, name) { query[name.toLowerCase()] = value; });
      if (isItemId(query.driveid) && isItemId(query.docid)) {
        return { type: 'item', active: true, id: query.docid,
          path: '/drives/' + encodeURIComponent(query.driveid) + '/items/' + encodeURIComponent(query.docid) + '?' + DRIVE_ITEM_SELECT };
      }
    } else if (url.pathname.includes('/:w:/')) {
      var shareId = 'u!' + btoa(url.href).replace(/=+$/, '').replace(/\//g, '_').replace(/\+/g, '-');
      return { type: 'item', active: true, webOrigin: url.origin, anyScope: SHARE_SCOPES,
        path: '/shares/' + shareId + '/driveItem?' + DRIVE_ITEM_SELECT };
    }
    return ctx.failure('msword-document-context-unavailable');
  }

  function fallbackRead(slug, params, reason) {
    return {
      tier: 'T1a',
      origin: MSWORD_ORIGIN,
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
      origin: MSWORD_ORIGIN,
      sideEffectClass: sideEffectClass,
      params: params,
      async handle() {
        return fallback(slug, reason);
      }
    };
  }

  var handlers = {
    'msword.get_active_document': boundRead('msword.get_active_document', EMPTY_PARAMS, graph(['/drives/*/items/*', '/shares/*/driveItem']), activeDocumentRoute),
    'msword.get_current_user': boundRead('msword.get_current_user', EMPTY_PARAMS, graph(['/me']), function () {
      return { path: '/me?$select=id,displayName,mail,userPrincipalName', type: 'user', anyScope: USER_SCOPES };
    }),
    'msword.get_document_text': fallbackRead('msword.get_document_text', ITEM_ID_PARAMS, 'msword-docx-binary-parser-unavailable'),
    // Microsoft creates the OneDrive of a licensed user who has none yet when /me/drive is read.
    'msword.get_drive': boundRead('msword.get_drive', EMPTY_PARAMS, graph(['/me/drive']), function () {
      return { path: '/me/drive', type: 'drive' };
    }),
    'msword.get_file_content': boundRead('msword.get_file_content', ITEM_ID_PARAMS, graph(['/me/drive/items/*'], [
      { method: 'GET', origin: 'https://*.sharepoint.com', path: '/personal/*/_layouts/15/download.aspx', credentials: 'omit' },
      { method: 'GET', origin: 'https://my.microsoftpersonalcontent.com', path: '/personal/*/_layouts/15/download.aspx', credentials: 'omit' },
      { method: 'GET', origin: 'https://*.files.1drv.com', path: '/*', credentials: 'omit' },
      { method: 'GET', origin: 'https://*.files.1drv.com', path: '/*/**', credentials: 'omit' }
    ]), function (args) {
      return { path: itemPath(args.item_id), type: 'item', id: args.item_id, content: true };
    }),
    'msword.get_item': boundRead('msword.get_item', ITEM_ID_PARAMS, graph(['/me/drive/items/*']), function (args) {
      return { path: itemPath(args.item_id) + '?' + DRIVE_ITEM_SELECT, type: 'item', id: args.item_id };
    }),
    'msword.list_children': boundRead('msword.list_children', LIST_CHILDREN_PARAMS, graph(['/me/drive/root/children', '/me/drive/items/*/children']), function (args) {
      return { path: (args.item_id ? itemPath(args.item_id) : '/me/drive/root') + '/children?$top=' + (args.top || 20) + '&' + DRIVE_ITEM_SELECT +
        (args.order_by ? '&$orderby=' + encodeURIComponent(args.order_by) : ''), type: 'item', list: 'items' };
    }),
    'msword.list_permissions': boundRead('msword.list_permissions', ITEM_ID_PARAMS, graph(['/me/drive/items/*/permissions']), function (args) {
      return { path: itemPath(args.item_id) + '/permissions', type: 'permission', list: 'permissions' };
    }),
    'msword.list_recent_documents': boundRead('msword.list_recent_documents', RECENT_PARAMS, officeList('/ocs/v2/recent/docs'), function (args) {
      var limit = args.limit || 10;
      return { officePath: '/ocs/v2/recent/docs?apps=Word&show=' + limit + '&sort=Date&rs=en', type: 'recent', list: 'items', limit: limit };
    }),
    'msword.list_shared_with_me': boundRead('msword.list_shared_with_me', TOP50_PARAMS, officeList('/ocs/docs/v2.0/sharedwithme'), function (args) {
      var limit = args.top || 10;
      return { officePath: '/ocs/docs/v2.0/sharedwithme?apps=Word,Excel,PowerPoint,OneNote,Visio,Pdf&show=' + limit + '&rs=en', type: 'shared', list: 'items', limit: limit };
    }),
    'msword.list_versions': boundRead('msword.list_versions', ITEM_ID_PARAMS, graph(['/me/drive/items/*/versions']), function (args) {
      return { path: itemPath(args.item_id) + '/versions', type: 'version', list: 'versions' };
    }),
    'msword.search_files': boundRead('msword.search_files', SEARCH_PARAMS, graph(['/me/drive/root/search(*)']), function (args) {
      return { path: "/me/drive/root/search(q='" + encodeURIComponent(args.query.replace(/'/g, "''")) + "')?$top=" + (args.top || 10),
        type: 'item', list: 'items' };
    }),

    'msword.append_to_document': guarded('msword.append_to_document', 'write', APPEND_PARAMS, 'unverified-msword-append-to-document-mutation'),
    'msword.copy_item': guarded('msword.copy_item', 'write', COPY_PARAMS, 'unverified-msword-copy-item-mutation'),
    'msword.create_document': guarded('msword.create_document', 'write', CREATE_DOCUMENT_PARAMS, 'unverified-msword-create-document-mutation'),
    'msword.create_folder': guarded('msword.create_folder', 'write', CREATE_FOLDER_PARAMS, 'unverified-msword-create-folder-mutation'),
    'msword.create_sharing_link': guarded('msword.create_sharing_link', 'write', CREATE_SHARING_LINK_PARAMS, 'unverified-msword-create-sharing-link-mutation'),
    'msword.delete_item': guarded('msword.delete_item', 'destructive', ITEM_ID_PARAMS, 'unverified-msword-delete-item-mutation'),
    'msword.delete_permission': guarded('msword.delete_permission', 'destructive', DELETE_PERMISSION_PARAMS, 'unverified-msword-delete-permission-mutation'),
    'msword.get_preview_url': guarded('msword.get_preview_url', 'write', ITEM_ID_PARAMS, 'unverified-msword-get-preview-url-post'),
    'msword.move_item': guarded('msword.move_item', 'write', MOVE_ITEM_PARAMS, 'unverified-msword-move-item-mutation'),
    'msword.rename_item': guarded('msword.rename_item', 'write', RENAME_ITEM_PARAMS, 'unverified-msword-rename-item-mutation'),
    'msword.replace_text_in_document': guarded('msword.replace_text_in_document', 'write', REPLACE_TEXT_PARAMS, 'unverified-msword-replace-text-in-document-mutation'),
    'msword.restore_version': guarded('msword.restore_version', 'write', RESTORE_VERSION_PARAMS, 'unverified-msword-restore-version-mutation'),
    'msword.update_document': guarded('msword.update_document', 'write', UPDATE_DOCUMENT_PARAMS, 'unverified-msword-update-document-mutation'),
    'msword.update_file_content': guarded('msword.update_file_content', 'write', UPDATE_FILE_CONTENT_PARAMS, 'unverified-msword-update-file-content-mutation'),
    'msword.upload_file': guarded('msword.upload_file', 'write', UPLOAD_FILE_PARAMS, 'unverified-msword-upload-file-mutation')
  };

  if (global.FsbCapabilityCatalog && typeof global.FsbCapabilityCatalog.registerHandler === 'function') {
    for (var slug in handlers) {
      if (Object.prototype.hasOwnProperty.call(handlers, slug)) {
        global.FsbCapabilityCatalog.registerHandler(slug, {
          tier: 'T1a',
          handler: handlers[slug],
          origin: handlers[slug].origin,
          params: handlers[slug].params,
          descriptor: {
            slug: slug,
            service: MSWORD_SERVICE,
            sideEffectClass: handlers[slug].sideEffectClass,
            params: handlers[slug].params
          }
        });
      }
    }
  }

  global.FsbHandlerMsword = handlers;
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = handlers;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this);
