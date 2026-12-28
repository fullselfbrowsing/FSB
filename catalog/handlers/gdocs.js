(function (global) {
  'use strict';

  /**
   * Google Docs reads and guarded mutations.
   *
   * The selected Docs page sends every read to the Drive API v3 with its own Google session, as
   * the page's own client does. Document and comment mutations stay switched off until their
   * request bodies have been confirmed in a live browser.
   */

  var ORIGIN = 'https://docs.google.com';
  var SERVICE = 'docs.google.com';
  var DRIVE_ORIGIN = 'https://clients6.google.com';
  var FALLBACK_CODE = 'RECIPE_DOM_FALLBACK_PENDING';
  var DOCUMENT_MIME_TYPE = 'application/vnd.google-apps.document';
  var DOCUMENT_FIELDS = 'id,name,mimeType,modifiedTime,createdTime,trashed,starred,shared,ownedByMe,webViewLink,owners(displayName,emailAddress),lastModifyingUser(displayName,emailAddress)';
  var DOCUMENT_LIST_FIELDS = 'nextPageToken,files(' + DOCUMENT_FIELDS + ')';
  var COMMENT_FIELDS = 'id,author(displayName,emailAddress,photoLink),content,createdTime,modifiedTime,resolved,quotedFileContent(mimeType,value),anchor,replies(id,author(displayName,emailAddress,photoLink),content,createdTime,modifiedTime,action)';
  var COMMENT_LIST_FIELDS = 'nextPageToken,comments(' + COMMENT_FIELDS + ')';
  var INT_LIMIT = 9007199254740991;

  var STRING = { type: 'string' };
  var BOOLEAN = { type: 'boolean' };
  var EMPTY_PARAMS = schema({}, []);
  var DOCUMENT_ID_OPTIONAL = { type: 'string', description: 'Google Docs document ID. Defaults to the document open in the current editor tab.' };
  var DOCUMENT_ID_REQUIRED = { type: 'string', description: 'Google Docs document ID' };
  var GET_DOCUMENT_PARAMS = schema({
    document_id: DOCUMENT_ID_OPTIONAL,
    tab_id: { type: 'string', description: 'Optional tab ID to mark as selected' }
  }, []);
  var GET_DOCUMENT_TEXT_PARAMS = schema({ document_id: DOCUMENT_ID_OPTIONAL }, []);
  var LIST_COMMENTS_PARAMS = schema({
    document_id: DOCUMENT_ID_OPTIONAL,
    status: { type: 'string', enum: ['open', 'resolved', 'all'] },
    include_orphaned: BOOLEAN,
    page_size: intField('Maximum comments to return', 1, 100),
    page_token: STRING,
    include_deleted: BOOLEAN
  }, []);
  var LIST_RECENT_PARAMS = schema({
    page_size: intField('Maximum documents to return', 1, 100),
    page_token: STRING,
    include_trashed: BOOLEAN
  }, []);
  var SEARCH_PARAMS = schema({
    query: { type: 'string', minLength: 1, description: 'Search text to match against document titles and indexed content' },
    page_size: intField('Maximum documents to return', 1, 100),
    page_token: STRING,
    include_trashed: BOOLEAN
  }, ['query']);

  var COPY_DOCUMENT_PARAMS = schema({
    document_id: { type: 'string', description: 'Google Docs document ID to copy' },
    name: STRING,
    folder_id: STRING,
    description: STRING
  }, ['document_id']);
  var CREATE_COMMENT_PARAMS = schema({
    document_id: DOCUMENT_ID_OPTIONAL,
    content: { type: 'string', minLength: 1 },
    quoted_text: STRING
  }, ['content']);
  var CREATE_DOCUMENT_PARAMS = schema({
    name: { type: 'string', minLength: 1 },
    folder_id: STRING,
    description: STRING
  }, ['name']);
  var COMMENT_ID_PARAMS = schema({
    document_id: DOCUMENT_ID_OPTIONAL,
    comment_id: { type: 'string', description: 'Comment thread ID' }
  }, ['comment_id']);
  var DELETE_DOCUMENT_PARAMS = schema({
    document_id: { type: 'string', description: 'Google Docs document ID to delete permanently' }
  }, ['document_id']);
  var DELETE_REPLY_PARAMS = schema({
    document_id: DOCUMENT_ID_OPTIONAL,
    comment_id: { type: 'string', description: 'Comment thread ID' },
    reply_id: { type: 'string', description: 'Reply ID' }
  }, ['comment_id', 'reply_id']);
  var REPLY_PARAMS = schema({
    document_id: DOCUMENT_ID_OPTIONAL,
    comment_id: { type: 'string', description: 'Comment thread ID' },
    content: { type: 'string', minLength: 1 }
  }, ['comment_id', 'content']);
  var RESTORE_TRASH_PARAMS = schema({
    document_id: { type: 'string', description: 'Google Docs document ID' }
  }, ['document_id']);
  var UPDATE_TITLE_PARAMS = schema({
    document_id: { type: 'string', description: 'Google Docs document ID to rename' },
    title: { type: 'string', minLength: 1 }
  }, ['document_id', 'title']);

  function schema(properties, required) {
    var out = {
      type: 'object',
      properties: properties || {},
      additionalProperties: false
    };
    if (required && required.length) { out.required = required; }
    return out;
  }

  function intField(description, min, max) {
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
      reason: reason || 'gdocs-auth-or-shape-mismatch',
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

  function driveQueryValue(value) {
    return String(value || '').replace(/\\/g, '\\\\').replace(/'/g, "\\'");
  }

  function clampInt(value, fallbackValue, min, max) {
    var n = Number(value);
    if (!Number.isFinite(n)) { n = fallbackValue; }
    n = Math.floor(n);
    if (n < min) { return min; }
    if (n > max) { return max; }
    return n;
  }

  // The document in the tab's address. An account number (/u/1/) or a Workspace domain (/a/example.com/)
  // can stand in front of it. A published page (/d/e/...) carries no Drive ID.
  function openDocument(tabUrl) {
    var url = new URL(tabUrl);
    var match = /^(?:\/a\/[^/]+)?\/document\/(?:u\/\d+\/)?d\/(?!e\/)([\w-]+)(?:\/|$)/.exec(url.pathname);
    return match ? { id: match[1], tabId: url.searchParams.get('tab') || '' } : { id: '', tabId: '' };
  }

  // Runs in the selected page. Google's gapi client signs a page's requests this way. The session
  // cookie, the signature and the API key stay here, and only Drive's answers are returned.
  async function readDriveInPage(request) {
    const kit = globalThis.FsbPageKit.open(request);

    // Each Docs page holds its settings in one script: the signed-in account, that account's number
    // in this browser, and the API keys of the page's clients.
    function settingsIn(text) {
      const start = text.split('_docs_flag_initialData=')[1] || '';
      const settings = kit.parseJson(start.split('; _docs_flag_cek=')[0]);
      return kit.isObject(settings) ? settings : {};
    }

    const scripts = kit.inlineScripts('_docs_flag_initialData=');
    const settings = scripts.length === 1 ? settingsIn(scripts[0]) : {};
    const accountNumber = settings.gaia_session_id;
    if (accountNumber === '') { return kit.failure('gdocs-signed-out', 'RECIPE_LOGGED_OUT'); }
    const email = settings['docs-offline-ue'];
    const key = kit.isObject(settings['docs-api-keys']) && settings['docs-api-keys'].esignature_projector_approvals_api_key;
    if (!/^\d+$/.test(accountNumber) || !email || !key) { return kit.failure('gdocs-page-settings-unavailable'); }
    const session = kit.cookie('SAPISID') || kit.cookie('__Secure-3PAPISID');
    if (!session) { return kit.failure('gdocs-signed-out', 'RECIPE_LOGGED_OUT'); }

    const seconds = Math.floor(Date.now() / 1000);
    async function sign(name, value) {
      const digest = await crypto.subtle.digest('SHA-1', new TextEncoder().encode([seconds, value, request.origin].join(' ')));
      return name + ' ' + seconds + '_' + Array.from(new Uint8Array(digest), function (byte) { return byte.toString(16).padStart(2, '0'); }).join('');
    }
    const signatures = await Promise.all([
      ['SAPISIDHASH', session], ['SAPISID1PHASH', kit.cookie('__Secure-1PAPISID')], ['SAPISID3PHASH', kit.cookie('__Secure-3PAPISID')]
    ].filter(function (part) { return part[1]; }).map(function (part) { return sign(part[0], part[1]); }));
    const headers = { Authorization: signatures.join(' '), 'X-Goog-AuthUser': accountNumber };

    function driveUrl(path, query) {
      return 'https://clients6.google.com/drive/v3' + path + '?' + new URLSearchParams(Object.assign({}, query, { key: key }));
    }
    // A missing document must not count as a retired route.
    function checked(result) {
      return request.documentId && (result.status === 404 || result.status === 410)
        ? kit.failure('gdocs-document-unavailable') : result;
    }

    // The editor page holds the document in script chunks. The result is '' if the page does not show
    // this document to this account.
    async function documentModel() {
      const page = await kit.fetchText('/document/u/' + accountNumber + '/d/' + request.documentId + '/edit', { headers: { Accept: 'text/html' } });
      return page.success && page.text.includes("'docid': '" + request.documentId + "'") && settingsIn(page.text)['docs-offline-ue'] === email
        ? page.text.split('DOCS_modelChunk = {').slice(1).map(function (chunk) { return chunk.split('</script>')[0]; }).join('\n') : '';
    }

    // Google's export marks each comment and reply in the text with [a], [b] and so on, and lists them after
    // the end. omitted is null if the list cannot be told from text of the document's own.
    async function withoutComments(text) {
      if (!/^\[a\]/m.test(text)) { return { text: text, omitted: 0 }; }
      const start = text.indexOf('\n[a]', text.indexOf('[a]') + 1);
      const model = start === -1 ? '' : await documentModel();
      if (!model || model.includes('[a]')) { return { text: text, omitted: null }; }
      const marks = text.slice(start).match(/^\[[a-z]+\]/gm);
      return { omitted: marks.length, text: marks.reduce(function (body, mark) {
        const parts = body.split(mark);
        return parts.length === 2 && !model.includes(mark) ? parts.join('') : body;
      }, text.slice(0, start)) };
    }

    // An account number can pass to another account after the page has loaded, so Drive has to name
    // the account that the page shows.
    const [account, main] = await Promise.all([
      kit.fetchJson(driveUrl('/about', { fields: 'user(displayName,emailAddress,permissionId,photoLink),storageQuota' }), { headers }),
      request.path && kit.fetchJson(driveUrl(request.path, request.query), { headers }).then(checked)
    ]);
    if (!account.success) { return account; }
    const user = kit.isObject(account.data) && kit.isObject(account.data.user) ? account.data.user : {};
    if (String(user.emailAddress).toLowerCase() !== email.toLowerCase()) { return kit.failure('gdocs-account-mismatch'); }
    if (!main) { return { success: true, account: account.data }; }
    if (!main.success) { return main; }
    const out = { success: true, data: main.data };

    if (request.exportText) {
      // Drive converts only native documents. An uploaded Word file can be open in the same editor.
      if (main.data?.mimeType !== 'application/vnd.google-apps.document') { return kit.failure('gdocs-document-not-native'); }
      const text = checked(await kit.fetchText(driveUrl(request.path + '/export', { mimeType: 'text/plain' }),
        { headers: Object.assign({ Accept: 'text/plain' }, headers) }));
      if (text.status === 403 || (text.success && !text.contentType.startsWith('text/plain'))) {
        return kit.failure('gdocs-document-export-refused');
      }
      if (!text.success) { return text; }
      out.text = await withoutComments(text.text.replace(/\r\n/g, '\n'));
    }

    const anchors = request.findAnchors && Array.isArray(main.data?.comments)
      ? main.data.comments.map(function (comment) { return comment?.anchor; }).filter(function (anchor) { return /^kix\./.test(anchor); }) : [];
    if (anchors.length) {
      // The document names the anchor of each comment whose text it still has.
      const model = await documentModel();
      if (model) { out.lostAnchors = anchors.filter(function (anchor) { return !model.includes('"' + anchor + '"'); }); }
    } else {
      out.lostAnchors = [];
    }
    return out;
  }

  async function readDrive(ctx, input, project) {
    var result = await ctx.runInPage(readDriveInPage, input);
    if (result.success !== true) { return result; }
    var data = project(result);
    return data ? { success: true, status: 200, data: data } : ctx.failure('gdocs-drive-shape-mismatch');
  }

  // Finds the document that a read is about, then reads path below /files/<id>.
  async function readDocument(args, ctx, input, project) {
    var documentId = args.document_id || openDocument(ctx.tabUrl).id;
    if (!documentId) { return ctx.failure('gdocs-document-id-unavailable'); }
    if (!/^[\w-]+$/.test(documentId)) { return ctx.failure('gdocs-document-id-invalid', 'RECIPE_SCHEMA_INVALID'); }
    return readDrive(ctx, Object.assign({}, input, {
      documentId: documentId, path: '/files/' + documentId + (input.path || '')
    }), function (result) { return project(result, documentId); });
  }

  // tabs holds only the selected tab: Drive has no list of a document's tabs.
  function readMetadata(args, ctx, selectedField) {
    return readDocument(args, ctx, { query: { fields: DOCUMENT_FIELDS, supportsAllDrives: 'true' } }, function (result, documentId) {
      if (!isObject(result.data) || result.data.id !== documentId) { return null; }
      var tab = selectedTab(args.tab_id, openDocument(ctx.tabUrl), documentId);
      var out = { document: mapDocument(result.data), tabs: [tab], tabs_complete: false };
      out[selectedField] = tab;
      return out;
    });
  }

  function readText(args, ctx) {
    return readDocument(args, ctx, { query: { fields: 'id,name,mimeType', supportsAllDrives: 'true' }, exportText: true }, function (result, documentId) {
      return result.data.id !== documentId ? null
        : { document_id: documentId, title: str(result.data.name), text: result.text.text, comments_omitted: result.text.omitted };
    });
  }

  function readComments(args, ctx) {
    var query = { fields: COMMENT_LIST_FIELDS, pageSize: String(clampInt(args.page_size, 50, 1, 100)) };
    if (args.include_deleted === true) { query.includeDeleted = 'true'; }
    if (args.page_token) { query.pageToken = args.page_token; }
    var status = args.status || 'open';
    return readDocument(args, ctx, { path: '/comments', query: query, findAnchors: args.include_orphaned !== true }, function (result) {
      if (!isObject(result.data) || !Array.isArray(result.data.comments)) { return null; }
      var comments = result.data.comments.map(mapComment).filter(function (comment) {
        return status === 'all' || comment.resolved === (status === 'resolved');
      });
      var kept = comments.filter(function (comment) { return !list(result.lostAnchors).includes(comment.anchor); });
      return {
        comments: kept,
        // null: the document's comment positions could not be read, so nothing was left out.
        orphaned_omitted: result.lostAnchors ? comments.length - kept.length : null,
        next_page_token: str(result.data.nextPageToken)
      };
    });
  }

  function readDocuments(args, ctx, clause, orderBy) {
    var clauses = ["mimeType = '" + DOCUMENT_MIME_TYPE + "'"].concat(clause || []);
    if (args.include_trashed !== true) { clauses.push('trashed = false'); }
    var query = {
      q: clauses.join(' and '), pageSize: String(clampInt(args.page_size, 20, 1, 100)), fields: DOCUMENT_LIST_FIELDS,
      supportsAllDrives: 'true', includeItemsFromAllDrives: 'true'
    };
    if (orderBy) { query.orderBy = orderBy; }
    if (args.page_token) { query.pageToken = args.page_token; }
    return readDrive(ctx, { path: '/files', query: query }, function (result) {
      return isObject(result.data) && Array.isArray(result.data.files)
        ? { documents: result.data.files.map(mapDocument), next_page_token: str(result.data.nextPageToken) } : null;
    });
  }

  function mapUser(user) {
    user = isObject(user) ? user : {};
    return {
      display_name: str(user.displayName),
      email: str(user.emailAddress),
      permission_id: str(user.permissionId),
      photo_link: str(user.photoLink)
    };
  }

  function mapStorageQuota(quota) {
    quota = isObject(quota) ? quota : {};
    return {
      limit_bytes: str(quota.limit),
      usage_bytes: str(quota.usage),
      usage_in_drive_bytes: str(quota.usageInDrive),
      usage_in_trash_bytes: str(quota.usageInDriveTrash)
    };
  }

  function mapDocument(file) {
    file = isObject(file) ? file : {};
    var owners = list(file.owners);
    var owner = isObject(owners[0]) ? owners[0] : {};
    var modifier = isObject(file.lastModifyingUser) ? file.lastModifyingUser : {};
    return {
      id: str(file.id),
      title: str(file.name),
      mime_type: str(file.mimeType),
      created_time: str(file.createdTime),
      modified_time: str(file.modifiedTime),
      trashed: bool(file.trashed),
      starred: bool(file.starred),
      shared: bool(file.shared),
      owned_by_me: bool(file.ownedByMe),
      web_view_link: str(file.webViewLink),
      owner: str(owner.displayName),
      owner_email: str(owner.emailAddress),
      last_modified_by: str(modifier.displayName)
    };
  }

  // Of a named tab only the ID is known, so its position is left out. Without an ID, the document shows its first tab.
  function selectedTab(requestedId, open, documentId) {
    var openTabId = open.id === documentId ? open.tabId : '';
    var id = requestedId || openTabId;
    if (!id) { return { id: '', title: 'Main body', index: 0, parent_id: '', is_current_tab: true }; }
    return { id: id, title: id === openTabId ? 'Current tab' : '', is_current_tab: true };
  }

  function mapReply(reply) {
    reply = isObject(reply) ? reply : {};
    var author = isObject(reply.author) ? reply.author : {};
    return {
      id: str(reply.id),
      author: str(author.displayName),
      author_email: str(author.emailAddress),
      content: str(reply.content),
      created_time: str(reply.createdTime),
      modified_time: str(reply.modifiedTime),
      action: str(reply.action)
    };
  }

  function mapComment(comment) {
    comment = isObject(comment) ? comment : {};
    var author = isObject(comment.author) ? comment.author : {};
    var quoted = isObject(comment.quotedFileContent) ? comment.quotedFileContent : {};
    return {
      id: str(comment.id),
      author: str(author.displayName),
      author_email: str(author.emailAddress),
      content: str(comment.content),
      created_time: str(comment.createdTime),
      modified_time: str(comment.modifiedTime),
      resolved: bool(comment.resolved),
      quoted_text: str(quoted.value),
      anchor: str(comment.anchor),
      replies: list(comment.replies).map(mapReply)
    };
  }

  function guarded(slug, sideEffectClass, params, reason) {
    return {
      tier: 'T1a',
      origin: ORIGIN,
      sideEffectClass: sideEffectClass,
      params: params,
      async handle() {
        return fallback(slug, reason);
      }
    };
  }

  function driveGet(path, query) {
    return Object.assign({ method: 'GET', origin: DRIVE_ORIGIN, path: '/drive/v3' + path, credentials: 'include' }, query ? { query: query } : {});
  }

  function boundRead(action, params, requests, execute, maxBytes) {
    return {
      tier: 'T1a',
      origin: ORIGIN,
      sideEffectClass: 'read',
      params: params,
      boundRead: { requests: [driveGet('/about')].concat(requests), maxBytes: maxBytes, execute: execute },
      async handle(args, ctx) {
        if (typeof ctx?.executeBoundPageRead !== 'function') {
          return fallback('gdocs.' + action, 'gdocs-page-read-unavailable');
        }
        return ctx.executeBoundPageRead({ origin: ctx.origin, namespace: 'gdocs', action: action, args: args || {} }, ctx.tabId);
      }
    };
  }

  var EDITOR_PAGE = { method: 'GET', origin: 'tab', path: '/document/u/*/d/*/edit' };
  // The editor page of a long document exceeds the default limit of 4 MB.
  var EDITOR_PAGE_BYTES = 16 * 1024 * 1024;

  var handlers = {
    'gdocs.get_current_document': boundRead('get_current_document', EMPTY_PARAMS, [driveGet('/files/*')], function (args, ctx) {
      return readMetadata(args, ctx, 'active_tab');
    }),

    'gdocs.get_current_user': boundRead('get_current_user', EMPTY_PARAMS, [], function (_args, ctx) {
      return readDrive(ctx, {}, function (result) {
        return { user: mapUser(result.account.user), storage_quota: mapStorageQuota(result.account.storageQuota) };
      });
    }),

    'gdocs.get_document': boundRead('get_document', GET_DOCUMENT_PARAMS, [driveGet('/files/*')], function (args, ctx) {
      return readMetadata(args, ctx, 'selected_tab');
    }),

    'gdocs.get_document_text': boundRead('get_document_text', GET_DOCUMENT_TEXT_PARAMS, [
      driveGet('/files/*'), driveGet('/files/*/export', { mimeType: ['text/plain'] }), EDITOR_PAGE
    ], readText, EDITOR_PAGE_BYTES),

    'gdocs.list_comments': boundRead('list_comments', LIST_COMMENTS_PARAMS, [
      driveGet('/files/*/comments'), EDITOR_PAGE
    ], readComments, EDITOR_PAGE_BYTES),

    'gdocs.list_recent_documents': boundRead('list_recent_documents', LIST_RECENT_PARAMS, [driveGet('/files')], function (args, ctx) {
      return readDocuments(args, ctx, null, 'viewedByMeTime desc,modifiedTime desc');
    }),

    'gdocs.search_documents': boundRead('search_documents', SEARCH_PARAMS, [driveGet('/files')], function (args, ctx) {
      var text = driveQueryValue(args.query);
      return readDocuments(args, ctx, "(name contains '" + text + "' or fullText contains '" + text + "')");
    }),

    'gdocs.copy_document': guarded('gdocs.copy_document', 'write', COPY_DOCUMENT_PARAMS, 'gdocs-copy-document-live-uat-required'),
    'gdocs.create_comment': guarded('gdocs.create_comment', 'write', CREATE_COMMENT_PARAMS, 'gdocs-create-comment-live-uat-required'),
    'gdocs.create_document': guarded('gdocs.create_document', 'write', CREATE_DOCUMENT_PARAMS, 'gdocs-create-document-live-uat-required'),
    'gdocs.delete_comment': guarded('gdocs.delete_comment', 'destructive', COMMENT_ID_PARAMS, 'gdocs-delete-comment-live-uat-required'),
    'gdocs.delete_document': guarded('gdocs.delete_document', 'destructive', DELETE_DOCUMENT_PARAMS, 'gdocs-delete-document-live-uat-required'),
    'gdocs.delete_reply': guarded('gdocs.delete_reply', 'destructive', DELETE_REPLY_PARAMS, 'gdocs-delete-reply-live-uat-required'),
    'gdocs.reopen_comment': guarded('gdocs.reopen_comment', 'write', COMMENT_ID_PARAMS, 'gdocs-reopen-comment-live-uat-required'),
    'gdocs.reply_to_comment': guarded('gdocs.reply_to_comment', 'write', REPLY_PARAMS, 'gdocs-reply-to-comment-live-uat-required'),
    'gdocs.resolve_comment': guarded('gdocs.resolve_comment', 'write', COMMENT_ID_PARAMS, 'gdocs-resolve-comment-live-uat-required'),
    'gdocs.restore_document': guarded('gdocs.restore_document', 'write', RESTORE_TRASH_PARAMS, 'gdocs-restore-document-live-uat-required'),
    'gdocs.trash_document': guarded('gdocs.trash_document', 'write', RESTORE_TRASH_PARAMS, 'gdocs-trash-document-live-uat-required'),
    'gdocs.update_document_title': guarded('gdocs.update_document_title', 'write', UPDATE_TITLE_PARAMS, 'gdocs-update-document-title-live-uat-required')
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

  global.FsbHandlerGdocs = handlers;

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = handlers;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this);
