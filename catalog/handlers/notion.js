(function (global) {
  'use strict';

  /**
   * Notion handlers: four reads and four writes.
   *
   * Notion powers its UI with a same-origin POST-only RPC, https://app.notion.com/api/v3/<op>.
   * The HttpOnly token_v2 cookie authenticates it; this module never reads that cookie.
   *
   * READS run in the selected page through the boundRead contract. The request and
   * response shapes come from the web client that Notion serves (23.13.20261224) and from
   * anonymous requests for public pages on 2026-12-28. The page function sends the
   * active-user header for the account that the selected tab uses.
   *
   * WRITES ask the same page function for the account, the workspace and the record they
   * name. They then build one bound spec for ctx.executeBoundSpec, which pins the active
   * tab before any side effect.
   *
   * ACTIVE WRITES (2026-06-29 live UAT): 4 write slugs are activated against the
   * observed same-origin runtime: app.notion.com POST /api/v3/saveTransactions.
   * Title/icon/cover property writes use command:"set" for array/string property
   * paths; object-shaped metadata updates use command:"update". Each write reads the
   * resulting record back. notion.append_block is mutating in practice but is still
   * classified as sideEffectClass:'read' in its descriptor, so it stays out of this
   * activation patch.
   *
   * Module shell: the dual-export IIFE mirror of capability-interpreter.js:372-385 --
   * the service worker reads global.FsbHandlerNotion after importScripts and the
   * module self-registers its slugs into FsbCapabilityCatalog at load; Node tests
   * require() the module.exports slug-keyed object. Eval-free, no browser scripting/
   * tabs APIs, no worker network of its own. NO EMOJIS, ASCII-only source.
   */

  var NOTION_ORIGIN = 'https://app.notion.com';
  var GET_SPACES_PARAMS = {
    type: 'object',
    properties: {},
    additionalProperties: false
  };
  var LOAD_PAGE_PARAMS = {
    type: 'object',
    properties: {
      pageId: { type: 'string', minLength: 1 },
      limit: { type: 'integer', minimum: 1, maximum: 100 },
      cursor: { type: 'object' }
    },
    required: ['pageId'],
    additionalProperties: false
  };
  // ---- Phase 40 (DEPTH-01) closed params schemas for the 2 new READ slugs ----
  // From the opentabs__notion__*.json descriptor props. additionalProperties:false.
  var SEARCH_PARAMS = {
    type: 'object',
    properties: {
      query: { type: 'string', minLength: 1 },
      limit: { type: 'integer', minimum: 1, maximum: 100 }
    },
    required: ['query'],
    additionalProperties: false
  };
  var GET_DATABASE_PARAMS = {
    type: 'object',
    properties: {
      database_id: { type: 'string', minLength: 1 }
    },
    required: ['database_id'],
    additionalProperties: false
  };

  // ---- Active write params schemas -----------------------------------------
  // Props mirrored EXACTLY from the opentabs__notion__create_page/update_page/
  // create_database/create_database_item.json descriptors. The required fields are set;
  // additionalProperties:false everywhere -- the AI cannot smuggle extra fields into a
  // credentialed same-origin RPC. NOTE: notion.append_block is sideEffectClass:'read'
  // in its descriptor -> it is NOT activated in this write patch.
  var CREATE_PAGE_PARAMS = {
    type: 'object',
    properties: {
      title: { type: 'string', minLength: 1 },
      parent_page_id: { type: 'string' },
      icon: { type: 'string' },
      content: { type: 'string' }
    },
    required: ['title'],
    additionalProperties: false
  };
  var UPDATE_PAGE_PARAMS = {
    type: 'object',
    properties: {
      page_id: { type: 'string', minLength: 1 },
      title: { type: 'string' },
      icon: { type: 'string' },
      cover: { type: 'string' }
    },
    required: ['page_id'],
    additionalProperties: false
  };
  var CREATE_DATABASE_ITEM_PARAMS = {
    type: 'object',
    properties: {
      database_id: { type: 'string', minLength: 1 },
      title: { type: 'string', minLength: 1 },
      properties: {
        type: 'object',
        propertyNames: { type: 'string' },
        additionalProperties: { type: 'string' }
      }
    },
    required: ['database_id', 'title'],
    additionalProperties: false
  };
  var CREATE_DATABASE_PARAMS = {
    type: 'object',
    properties: {
      parent_page_id: { type: 'string', minLength: 1 },
      title: { type: 'string', minLength: 1 },
      properties: {
        type: 'object',
        propertyNames: { type: 'string' },
        additionalProperties: { type: 'string' }
      }
    },
    required: ['parent_page_id', 'title'],
    additionalProperties: false
  };

  // Runs in the selected page. Chrome sends only this function's source, so it holds
  // every helper that the four reads share.
  async function readInPage(request) {
    var kit = globalThis.FsbPageKit.open(request);
    var args = kit.args;

    function uuid(value) {
      var hex = String(value).replace(/-/g, '').toLowerCase();
      return /^[0-9a-f]{32}$/.test(hex) ? hex.replace(/^(.{8})(.{4})(.{4})(.{4})/, '$1-$2-$3-$4-') : '';
    }

    function invalid(reason) {
      return kit.failure(reason, 'RECIPE_SCHEMA_INVALID');
    }

    function isLimit(value) {
      return value === undefined || (Number.isInteger(value) && value >= 1 && value <= 100);
    }

    // Every tab shares the cookies and the stored current user. With several accounts, the tab
    // itself must name one: the account it switched to, or the stored user when that is the
    // only account this tab has shown a workspace for.
    function selectedAccount() {
      var switched = uuid(kit.storage('sessionStorage', 'activeUserId'));
      var stored = uuid(kit.parseJson(kit.storage('localStorage', 'LRU:KeyValueStore2:current-user-id'))?.value);
      var accounts;
      if (/(?:^|;\s*)notion_users=[^;]/.test(globalThis.document.cookie)) {
        // A repeated cookie reads as empty, so it fails here like any other unreadable list.
        var listed = kit.parseJson(kit.cookie('notion_users'));
        if (!Array.isArray(listed) || !listed.every(uuid)) { return kit.failure('notion-account-ambiguous'); }
        accounts = listed.map(uuid);
      } else {
        accounts = [uuid(kit.cookie('notion_user_id'))].filter(Boolean);
        if (accounts.length && stored && stored !== accounts[0]) { return kit.failure('notion-account-ambiguous'); }
      }
      if (!accounts.length) { return kit.failure('notion-signed-out', 'RECIPE_LOGGED_OUT'); }
      var shown = accounts.filter(function (id) { return kit.storage('sessionStorage', 'sessionSidebarSpaceId:' + id); });
      var id = switched || (accounts.length === 1 ? accounts[0] : shown.length === 1 && shown[0] === stored ? stored : '');
      return accounts.includes(id) ? { success: true, id: id } : kit.failure('notion-account-ambiguous');
    }

    var account = selectedAccount();
    if (!account.success) { return account; }

    async function rpc(op, body, headers) {
      var response = await kit.fetchJson(request.origin + '/api/v3/' + op, {
        method: 'POST', body: JSON.stringify(body),
        headers: Object.assign({}, headers, { 'Content-Type': 'application/json', 'x-notion-active-user-header': account.id })
      });
      if (!response.success) { return response; }
      return kit.isObject(response.data) && !response.data.isNotionError && !response.data.errorId
        ? response : kit.failure('notion-error-response');
    }

    // Notion's client also reads an older record map without a version, which nests records
    // differently. Read here, that one would look empty.
    function isRecordMap(map) {
      return kit.isObject(map) && map.__version__ === 3;
    }

    // A record map holds { spaceId, value: { value: record, role } }. A record that the
    // account cannot open has no inner value.
    function record(map, table, id) {
      var value = map?.[table]?.[id]?.value?.value;
      return kit.isObject(value) && value.id === id ? value : null;
    }

    // Notion's client names a known workspace in the header, which routes to its data region.
    function syncRecord(table, id, spaceId) {
      return rpc('syncRecordValues', { requests: [{ pointer: { table: table, id: id }, version: -1 }] },
        spaceId ? { 'x-notion-space-id': spaceId } : {});
    }

    function string(value) {
      return typeof value === 'string' ? value : '';
    }

    function dateText(date) {
      return [date?.start_date, date?.start_time, date?.end_date && '\u2192', date?.end_date, date?.end_time, date?.time_zone]
        .filter(Boolean).join(' ');
    }

    // Notion stores an inline equation, date or page mention as one placeholder character. The
    // value is in the decoration beside it. A mention of anything else keeps the placeholder.
    function plainText(richText, map) {
      return Array.isArray(richText) ? richText.map(function (part) {
        var text = string(part && part[0]);
        if ((text !== '\u204d' && text !== '\u2023') || !Array.isArray(part[1])) { return text; }
        return part[1].map(function (mark) {
          if (mark[0] === 'e') { return string(mark[1]); }
          if (mark[0] === 'd') { return dateText(mark[1]); }
          var page = mark[0] === 'p' && record(map, 'block', mark[1]);
          // Two titles can mention each other, so a mention inside this title is not followed.
          return page ? title(page, Object.assign({}, map, { block: {} })) : '';
        }).find(Boolean) || text;
      }).join('') : '';
    }

    function time(value) {
      return Number.isFinite(value) ? new Date(value).toISOString() : '';
    }

    // A linked database block names its collection only through its views.
    function collectionId(item, map) {
      return [item.collection_id].concat((Array.isArray(item.view_ids) ? item.view_ids : []).map(function (id) {
        return record(map, 'collection_view', id)?.format?.collection_pointer?.id;
      })).find(uuid);
    }

    // A database block is named by its collection.
    function title(item, map) {
      return plainText(item.properties?.title, map) || plainText(record(map, 'collection', collectionId(item, map))?.name, map);
    }

    // get_database needs the collection ID, so a database block keeps it.
    function mapRecord(item, map) {
      var collection = collectionId(item, map);
      return Object.assign({
        id: item.id,
        type: string(item.type),
        parent_id: string(item.parent_id),
        created_time: time(item.created_time),
        last_edited_time: time(item.last_edited_time)
      }, collection ? { collection_id: collection } : {});
    }

    function mapPage(item, map) {
      return Object.assign(mapRecord(item, map), {
        title: title(item, map),
        icon: string(item.format?.page_icon),
        cover: string(item.format?.page_cover),
        parent_type: string(item.parent_table),
        created_by: string(item.created_by_id),
        last_edited_by: string(item.last_edited_by_id),
        url: request.origin + '/p/' + item.id.replace(/-/g, '')
      });
    }

    // A person has only an ID in the response, and so has a page that Notion did not send.
    function mentionedIds(richText) {
      return (Array.isArray(richText) ? richText : []).flatMap(function (part) {
        return Array.isArray(part?.[1]) ? part[1] : [];
      }).map(function (mark) { return /^[pu]$/.test(mark?.[0]) ? uuid(mark[1]) : ''; }).filter(Boolean);
    }

    // A row can keep the value of a deleted column, so the schema decides what to list. An unset
    // status or checkbox is not stored, but Notion still shows a value for it. Without the
    // schema, each stored value has only the ID of its column.
    function rowProperties(row, map) {
      var stored = row.properties || {};
      var schema = record(map, 'collection', row.parent_id)?.schema;
      return Object.keys(schema || stored).filter(function (id) {
        return id !== 'title' && !schema?.[id]?.hide_in_property_list;
      }).flatMap(function (id) {
        var column = schema?.[id];
        var unset = string({ status: column?.defaultOption, checkbox: 'No' }[column?.type]);
        if (!stored[id] && !unset) { return []; }
        var targets = mentionedIds(stored[id]);
        return [Object.assign({ id: id, name: string(column?.name), type: string(column?.type), value: plainText(stored[id], map) || unset },
          targets.length ? { target_ids: targets } : {})];
      });
    }

    // Notion never sends the rows of a database along with a page.
    function isDatabase(item) {
      return /^collection_view/.test(item.type);
    }

    // A copy of a synced block and a link to a page only point to the block that they show.
    function targetId(item) {
      var pointer = { transclusion_reference: 'transclusion_reference_pointer', alias: 'alias_pointer' }[item.type];
      return uuid(item.format?.[pointer]?.id);
    }

    // Notion never sends the content of a toggle or toggle heading along with its page. Other
    // blocks can get theirs from another chunk, unless this chunk is the only one. A child page
    // is a separate read.
    function mapBlock(item, map, onlyChunk) {
      var content = Array.isArray(item.content) ? item.content : [];
      var leftOut = item.type !== 'page' && (onlyChunk || item.type === 'toggle' || item.format?.toggleable === true)
        && content.some(function (id) { return !map.block[id]; });
      var target = targetId(item);
      var shown = record(map, 'block', target);
      var block = Object.assign(mapRecord(item, map), {
        text: title(shown || item, map),
        has_children: content.length > 0
      });
      if (target) { block.target_id = target; }
      if (target && item.type === 'transclusion_reference') {
        block.has_children = true;
        leftOut = !shown;
      }
      if (leftOut) { block.children_loaded = false; }
      if (isDatabase(item)) { block.rows_loaded = false; }
      if (item.type === 'to_do') { block.checked = plainText(item.properties?.checked) === 'Yes'; }
      if (item.type === 'bookmark') { block.link = plainText(item.properties?.link); }
      // An uploaded file has a storage address that does not open on its own.
      var source = plainText(item.properties?.source) || string(item.format?.drive_properties?.url);
      var uploaded = /^https:\/\/(prod-(files-secure|notion-temporary-files)[^/]*\.amazonaws\.com|s3[^/]*\.amazonaws\.com\/(secure|temporary)\.notion-static\.com)\//;
      if (/^https?:/i.test(source) && !uploaded.test(source)) { block.link = source; }
      if (item.type === 'table_row') {
        // The table holds the column order. Notion's client falls back to the row's own keys.
        var order = record(map, 'block', item.parent_id)?.format?.table_block_column_order;
        block.cells = (Array.isArray(order) ? order : Object.keys(item.properties || {})).map(function (id) {
          return plainText(item.properties?.[id], map);
        });
      }
      return block;
    }

    // Notion answers for one data region and names the requests that cover the others.
    async function getSpaces() {
      var spaces = new Map();
      var pending = [{ op: 'getSpacesInitial', request: {} }];
      var status;
      for (var sent = 0; pending.length; sent++) {
        if (sent === 20) { return kit.failure('notion-workspace-list-incomplete'); }
        var next = pending.shift();
        var response = await rpc(next.op, next.request, next.headers);
        if (!response.success) { return response; }
        status = response.status;
        var users = response.data.users;
        var fanout = response.data.fanoutData || [];
        if (!kit.isObject(users) || !Array.isArray(fanout)
            || !fanout.every(function (item) { return kit.isObject(item?.request); })) {
          return kit.failure('notion-response-shape');
        }
        var map = users[account.id];
        if (!sent && !map) { return kit.failure('notion-account-mismatch'); }
        if (map && !isRecordMap(map)) { return kit.failure('notion-response-shape'); }
        Object.keys(map?.space || {}).forEach(function (id) {
          var space = record(map, 'space', id);
          if (space) {
            spaces.set(id, { id: id, name: string(space.name), icon: string(space.icon),
              plan_type: string(space.plan_type), subscription_tier: string(space.subscription_tier) });
          }
        });
        fanout.forEach(function (item) { pending.push({ op: 'getSpacesFanout', request: item.request, headers: item.headers }); });
      }
      // An empty list could also be an answer that this code does not understand.
      if (!spaces.size) { return kit.failure('notion-workspaces-not-found'); }
      return { success: true, status: status, data: { spaces: Array.from(spaces.values()) } };
    }

    async function loadPage() {
      var pageId = uuid(args.pageId);
      var cursor = args.cursor === undefined ? { stack: [] } : args.cursor;
      // A cursor starts with the page it continues.
      if (!pageId || !isLimit(args.limit) || !Array.isArray(cursor?.stack)
          || (cursor.stack.length && cursor.stack[0]?.[0]?.id !== pageId)) {
        return invalid('invalid-notion-page-arguments');
      }
      var response = await rpc('loadCachedPageChunkV2', {
        page: { id: pageId }, cursor: { stack: cursor.stack, cellId: cursor.cellId }, verticalColumns: false
      });
      if (response.status === 404 || response.status === 410) { return kit.failure('notion-page-not-found'); }
      if (!response.success) { return response; }
      var map = response.data.recordMap;
      var cursors = response.data.cursors;
      if (!isRecordMap(map) || !Array.isArray(cursors)
          || !cursors.every(function (item) { return Array.isArray(item?.stack); })) {
        return kit.failure('notion-response-shape');
      }
      var page = record(map, 'block', pageId);
      if (!page) { return kit.failure('notion-page-not-found'); }

      // Consecutive chunks overlap, but a chunk can still add blocks inside one that an earlier
      // chunk sent. So nothing is dropped here, and a caller merges chunks by block ID.
      cursors = cursors.filter(function (item) { return item.stack.length; });
      var onlyChunk = !cursor.stack.length && !cursors.length;
      var seen = new Set([pageId]);
      function walk(ids) {
        return (Array.isArray(ids) ? ids : []).flatMap(function (id) {
          var block = seen.has(id) ? null : record(map, 'block', id);
          if (!block) { return []; }
          seen.add(id);
          // The content of a child page belongs to that page.
          return [block].concat(block.type === 'page' ? [] : walk(block.content));
        });
      }
      // An original on this page keeps its place. One from elsewhere follows the first copy of it.
      function withOriginals(list) {
        return list.flatMap(function (block) {
          return [block].concat(block.type === 'transclusion_reference' ? withOriginals(walk([targetId(block)])) : []);
        });
      }
      var blocks = withOriginals([page].concat(walk(page.content))).slice(1).map(function (block) {
        return mapBlock(block, map, onlyChunk);
      });

      var data = {
        page: mapPage(page, map),
        blocks: blocks.slice(0, args.limit),
        cursors: cursors
      };
      if (page.parent_table === 'collection') { data.page.properties = rowProperties(page, map); }
      if (isDatabase(page)) { data.page.rows_loaded = false; }
      // Notion sets the chunk size itself, so the limit applies to the returned blocks.
      if (data.blocks.length < blocks.length) { data.omitted_blocks = blocks.length - data.blocks.length; }
      return { success: true, status: response.status, data: data };
    }

    function sidebarWorkspace() {
      return uuid(kit.storage('sessionStorage', 'sessionSidebarSpaceId:' + account.id));
    }

    // The page in the address names the workspace. Other views keep it in sessionStorage.
    async function selectedWorkspace() {
      var segment = globalThis.location.pathname.split('/').filter(Boolean).pop() || '';
      var pageId = uuid(segment.slice(-32)) || uuid(segment);
      if (pageId) {
        var response = await syncRecord('block', pageId);
        if (!response.success) { return response; }
        if (!isRecordMap(response.data.recordMap)) { return kit.failure('notion-response-shape'); }
        var page = record(response.data.recordMap, 'block', pageId);
        if (page) { return { success: true, id: uuid(page.space_id) }; }
      }
      return { success: true, id: sidebarWorkspace() };
    }

    async function search() {
      if (typeof args.query !== 'string' || !args.query.trim() || !isLimit(args.limit)) {
        return invalid('invalid-notion-search-arguments');
      }
      var workspace = await selectedWorkspace();
      if (!workspace.success) { return workspace; }
      if (!workspace.id) { return kit.failure('notion-workspace-unresolved'); }
      var response = await rpc('search', {
        type: 'BlocksInSpace', query: args.query, spaceId: workspace.id, limit: args.limit || 10,
        filters: {
          isDeletedOnly: false, excludeTemplates: true, navigableBlockContentOnly: true, requireEditPermissions: false,
          includePublicPagesWithoutExplicitAccess: false, ancestors: [], createdBy: [], editedBy: [],
          lastEditedTime: {}, createdTime: {}, inTeams: [], excludeSurrogateCollections: false, excludedParentCollectionIds: []
        },
        sort: { field: 'relevance' }, source: 'quick_find'
      }, { 'x-notion-space-id': workspace.id });
      if (!response.success) { return response; }
      var found = response.data;
      if (!Array.isArray(found.results) || !Number.isInteger(found.total) || !isRecordMap(found.recordMap)
          || !found.results.every(function (item) { return !!uuid(item?.id); })) {
        return kit.failure('notion-response-shape');
      }
      if (found.results.some(function (item) { return item.spaceId !== undefined && item.spaceId !== workspace.id; })) {
        return kit.failure('notion-workspace-mismatch');
      }
      return { success: true, status: response.status, data: {
        total: found.total,
        pages: found.results.map(function (item) {
          return mapPage(record(found.recordMap, 'block', item.id) || { id: item.id }, found.recordMap);
        })
      } };
    }

    async function getDatabase() {
      var id = uuid(args.database_id);
      if (!id) { return invalid('invalid-notion-database-id'); }
      var response = await syncRecord('collection', id);
      if (!response.success) { return response; }
      if (!isRecordMap(response.data.recordMap)) { return kit.failure('notion-response-shape'); }
      var collection = record(response.data.recordMap, 'collection', id);
      if (!collection) { return kit.failure('notion-database-not-found'); }
      if (!kit.isObject(collection.schema)) { return kit.failure('notion-response-shape'); }
      return { success: true, status: response.status, data: { database: {
        id: id,
        name: plainText(collection.name),
        icon: string(collection.icon),
        properties: Object.keys(collection.schema).map(function (key) {
          var property = collection.schema[key];
          return { id: key, name: string(property?.name), type: string(property?.type),
            options: (Array.isArray(property?.options) ? property.options : []).map(function (option) {
              return { id: string(option?.id), value: string(option?.value), color: string(option?.color) };
            }) };
        }),
        parent_id: string(collection.parent_id)
      } } };
    }

    // The account and workspace of a write. A record that the write names decides the workspace.
    // A new page at the top level names none, so it goes to the workspace that the tab shows, or
    // to the only one there is.
    async function writeTarget() {
      if (args.table) {
        var id = uuid(args.id);
        if (!id) { return invalid('invalid-notion-record-id'); }
        var response = await syncRecord(args.table, id, args.spaceId);
        if (!response.success) { return response; }
        var map = response.data.recordMap;
        if (!isRecordMap(map)) { return kit.failure('notion-response-shape'); }
        var item = record(map, args.table, id);
        if (!item) { return kit.failure('notion-record-not-found'); }
        if (!uuid(item.space_id)) { return kit.failure('notion-workspace-unresolved'); }
        return { success: true, data: { userId: account.id, spaceId: uuid(item.space_id), record: {
          id: id, title: title(item, map) || plainText(item.name, map), parentId: uuid(item.parent_id), schema: item.schema
        } } };
      }
      var workspace = await selectedWorkspace();
      if (!workspace.success) { return workspace; }
      // The open page can be a public one from a workspace that this account is not in.
      if (!workspace.id || workspace.id !== sidebarWorkspace()) {
        var listed = await getSpaces();
        if (!listed.success) { return listed; }
        var spaces = listed.data.spaces;
        workspace = spaces.find(function (item) { return item.id === workspace.id; }) || (spaces.length === 1 && spaces[0]);
        if (!workspace) { return kit.failure('notion-workspace-unresolved'); }
      }
      return { success: true, data: { userId: account.id, spaceId: workspace.id } };
    }

    return { getSpaces: getSpaces, loadPage: loadPage, search: search, get_database: getDatabase, write_target: writeTarget }[request.action]();
  }

  function readHandler(action, params, operations) {
    return {
      tier: 'T1a',
      origin: NOTION_ORIGIN,
      sideEffectClass: 'read',
      params: params,
      boundRead: {
        requests: Object.keys(operations).map(function (op) {
          return { method: 'POST', origin: NOTION_ORIGIN, path: '/api/v3/' + op, purpose: operations[op] };
        }),
        execute: function (args, ctx) { return ctx.runInPage(readInPage, { action: action, args: args }); }
      },
      async handle(args, ctx) {
        if (typeof ctx?.executeBoundPageRead !== 'function') {
          return rpcFallback('notion.' + action, 'notion-page-read-unavailable');
        }
        return ctx.executeBoundPageRead({
          origin: ctx.origin, namespace: 'notion', action: action, args: args || {}
        }, ctx.tabId);
      }
    };
  }

  var SYNC_PURPOSE = 'Reads the current version of records by table and ID.';
  var SPACES_PURPOSE = 'Lists the workspaces of the signed-in accounts.';
  var FANOUT_PURPOSE = 'Continues the workspace list in another data region.';

  // The writes find their account, workspace and record with this read. The catalog has to know
  // it, but it is no capability: search does not list it, and a direct call is refused.
  var writeTarget = readHandler('write_target', GET_SPACES_PARAMS, {
    syncRecordValues: SYNC_PURPOSE,
    getSpacesInitial: SPACES_PURPOSE,
    getSpacesFanout: FANOUT_PURPOSE
  });
  writeTarget.handle = async function () { return rpcFallback('notion.write_target', 'notion-internal-read'); };
  // An MCP call waits 30 seconds. A write reads its target, saves and reads the record back, and
  // has to end within that time: a caller that gave up would repeat a write that still goes through.
  writeTarget.boundRead.timeoutMs = 7000;
  // A save has to leave within the first limit, and gets an answer or ends within the second.
  var SAVE_START_MS = 3000;
  var SAVE_TIMEOUT_MS = 10000;

  // Build a POST /api/v3/<op> RPC spec for a write. The token_v2 cookie rides same-origin; the
  // body is the op's JSON request. For saveTransactions, Notion also expects the
  // active user and space ids in first-party headers; readTarget supplies both.
  function buildRpcSpec(op, requestBody, extraHeaders) {
    var headers = { 'Content-Type': 'application/json', 'Accept': 'application/json' };
    if (extraHeaders) {
      for (var k in extraHeaders) {
        if (Object.prototype.hasOwnProperty.call(extraHeaders, k) && extraHeaders[k]) {
          headers[k] = extraHeaders[k];
        }
      }
    }
    return {
      url: NOTION_ORIGIN + '/api/v3/' + op,
      method: 'POST',
      headers: headers,
      body: JSON.stringify(requestBody || {}),
      query: {},
      authStrategy: 'same-origin-cookie',
      origin: NOTION_ORIGIN,
      sendBefore: Date.now() + SAVE_START_MS,
      timeoutMs: SAVE_TIMEOUT_MS,
      extract: '@'
    };
  }

  // ---- Phase 40 (DEPTH-01) typed-error helper + logged-out guard ------------
  function typedRecipeError(code, extra) {
    var out = { success: false, code: code, errorCode: code, error: code };
    if (extra) {
      for (var k in extra) {
        if (Object.prototype.hasOwnProperty.call(extra, k)) { out[k] = extra[k]; }
      }
    }
    return out;
  }

  // A Notion error envelope carries isNotionError, a string `errorId` or a string `name` (e.g.
  // { name: 'ValidationError' }, the shape notion-api.ts parses on a non-ok response). It can
  // come with a 200, which would otherwise pass the "non-null object" check. A legitimate
  // /api/v3 body carries none of the three.
  function looksLikeNotionError(data) {
    return !!data && typeof data === 'object' && !Array.isArray(data)
      && (!!data.isNotionError || typeof data.name === 'string' || typeof data.errorId === 'string');
  }

  function rpcFallback(slug, reason, result) {
    var extra = { slug: slug, reason: reason, fellBackToDom: true };
    if (result && typeof result.status === 'number') {
      extra.status = result.status;
    }
    return typedRecipeError('RECIPE_DOM_FALLBACK_PENDING', extra);
  }

  function randomUuid() {
    var c = global.crypto || (typeof crypto !== 'undefined' ? crypto : null);
    if (c && typeof c.randomUUID === 'function') {
      return c.randomUUID();
    }
    return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, function (ch) {
      var r = Math.floor(Math.random() * 16);
      var v = ch === 'x' ? r : ((r & 0x3) | 0x8);
      return v.toString(16);
    });
  }

  function compactId(id) {
    return String(id || '').replace(/-/g, '');
  }

  function notionUrl(id) {
    return NOTION_ORIGIN + '/p/' + compactId(id);
  }

  function hasOwn(obj, key) {
    return Object.prototype.hasOwnProperty.call(obj, key);
  }

  function isPlainObject(value) {
    return !!value && typeof value === 'object' && !Array.isArray(value);
  }

  async function readTarget(ctx, slug, target) {
    if (typeof ctx?.executeBoundPageRead !== 'function') { return rpcFallback(slug, 'notion-page-read-unavailable'); }
    return ctx.executeBoundPageRead({ origin: ctx.origin, namespace: 'notion', action: 'write_target', args: target }, ctx.tabId);
  }

  function sessionHeaders(session) {
    return {
      'x-notion-active-user-header': session.userId,
      'x-notion-space-id': session.spaceId
    };
  }

  // FSB reports a typed error before it sends anything, and Notion redirects a signed-out request.
  function wasRefused(result) {
    return !!result && (!!result.code || result.redirected === true
      || (result.status >= 400 && result.status < 500 && result.status !== 408));
  }

  function unconfirmed(result, slug, reason, record) {
    return Object.assign(result, typedRecipeError('RECOVERY_AMBIGUOUS', {
      slug: slug, reason: reason, outcome: 'unknown', mayHaveExecuted: true, retryable: false,
      error: 'Notion may have saved this change, but FSB could not confirm it. Check ' + notionUrl(record.pageId || record.id)
        + ' before you repeat the write. Record ID: ' + record.id + '.'
    }));
  }

  // Saves the operations and reads the record back. As soon as Notion may have the change, the
  // result must not look like a plain failure: the caller would repeat the write and create a
  // second record. respond(title) builds the result, with the ID of the record.
  async function saveRecord(ctx, slug, session, operations, record, respond) {
    var saved = null;
    var timer;
    try {
      // Both limits run in the page, and Chrome can hold the page back. After this wait no save is
      // sent any more, so the caller can check Notion and trust what it finds.
      saved = await Promise.race([ctx.executeBoundSpec(buildRpcSpec('saveTransactions', {
        requestId: randomUuid(),
        transactions: [{
          id: randomUuid(),
          spaceId: session.spaceId,
          operations: operations
        }]
      }, sessionHeaders(session)), ctx.tabId), new Promise(function (resolve) { timer = setTimeout(resolve, SAVE_START_MS + SAVE_TIMEOUT_MS); })]);
    } catch (_err) { /* The request may have left. */ }
    clearTimeout(timer);
    // The router would turn the held-back request into a timeout, which reads as if it may have been sent.
    if (saved?.error === 'request-held-back') {
      return typedRecipeError('RECIPE_NOT_SENT', { slug: slug, reason: 'notion-tab-held-back',
        error: 'The Notion tab did not respond in time, so nothing was sent to Notion. You can repeat the write.' });
    }
    var answered = saved?.success === true && saved.status >= 200 && saved.status < 300;
    if (wasRefused(saved) || (answered && looksLikeNotionError(saved.data))) {
      return rpcFallback(slug, 'notion-save-transactions-failed', saved);
    }
    // Without a JSON answer only a new record proves the save. An updated page was there before.
    if (!answered || (record.existed && !isPlainObject(saved.data))) {
      return unconfirmed(respond(), slug, 'notion-save-unconfirmed', record);
    }

    var found = await readTarget(ctx, slug, { table: record.table, id: record.id, spaceId: session.spaceId });
    if (found.success) { return respond(found.data.record.title); }
    if (!isPlainObject(saved.data) || found.reason === 'notion-record-not-found') {
      return unconfirmed(respond(), slug, 'notion-saved-record-missing', record);
    }
    return Object.assign(respond(), {
      verified: false,
      note: 'Notion accepted this change, but FSB could not read the record back. Do not repeat the write.'
    });
  }

  function nowMs() {
    return Date.now();
  }

  function editedBy(session, timestamp) {
    return {
      last_edited_time: timestamp,
      last_edited_by_id: session.userId,
      last_edited_by_table: 'notion_user'
    };
  }

  function blockArgs(blockId, type, parentId, parentTable, session, extra) {
    var t = nowMs();
    var args = {
      type: type,
      id: blockId,
      version: 1,
      parent_id: parentId,
      parent_table: parentTable || 'block',
      alive: true,
      created_time: t,
      created_by_id: session.userId,
      created_by_table: 'notion_user',
      last_edited_time: t,
      last_edited_by_id: session.userId,
      last_edited_by_table: 'notion_user',
      space_id: session.spaceId
    };
    if (extra) {
      for (var k in extra) {
        if (hasOwn(extra, k)) { args[k] = extra[k]; }
      }
    }
    return args;
  }

  function editorPermission(session) {
    return [{ type: 'user_permission', role: 'editor', user_id: session.userId }];
  }

  function textProperty(value) {
    return [[String(value)]];
  }

  var PROPERTY_TYPES = {
    text: 'text',
    number: 'number',
    select: 'select',
    multi_select: 'multi_select',
    checkbox: 'checkbox',
    url: 'url',
    email: 'email',
    phone: 'phone_number'
  };

  function schemaPropId(schema) {
    var id = compactId(randomUuid()).slice(0, 4);
    while (schema && hasOwn(schema, id)) {
      id = compactId(randomUuid()).slice(0, 4);
    }
    return id;
  }

  function buildCollectionSchema(properties, slug) {
    var schema = { title: { name: 'Name', type: 'title' } };
    var props = properties || {};
    for (var name in props) {
      if (!hasOwn(props, name)) { continue; }
      var raw = String(props[name] || '').toLowerCase();
      var notionType = PROPERTY_TYPES[raw];
      if (!notionType) {
        return {
          error: rpcFallback(slug, 'notion-unsupported-property-type')
        };
      }
      schema[schemaPropId(schema)] = { name: name, type: notionType };
    }
    return { schema: schema };
  }

  function findSchemaEntry(schema, propName) {
    if (!isPlainObject(schema)) { return null; }
    var needle = String(propName || '').toLowerCase();
    for (var id in schema) {
      if (!hasOwn(schema, id)) { continue; }
      var def = schema[id];
      var name = def && typeof def.name === 'string' ? def.name.toLowerCase() : '';
      if (name === needle) {
        return { id: id, def: def };
      }
    }
    return null;
  }

  // Names the values that would be lost, or saved as something else, although the row is created:
  // an unknown or repeated column, a second title, or a type that plain text cannot express.
  function unsettableColumns(schema, title, properties) {
    var settable = Object.values(PROPERTY_TYPES).concat('status');
    var used = [];
    return Object.keys(properties || {}).filter(function (name) {
      var column = findSchemaEntry(schema, name);
      if (!column) { return true; }
      if (column.id === 'title') { return properties[name] !== title; }
      var repeated = used.includes(column.id);
      used.push(column.id);
      return repeated || !settable.includes(column.def.type)
        || (column.def.type === 'checkbox' && !/^(yes|no|true|false)$/i.test(properties[name]));
    });
  }

  function mapDatabaseProperties(schema, title, properties) {
    var out = { title: textProperty(title) };
    var props = properties || {};
    for (var propName in props) {
      if (!hasOwn(props, propName)) { continue; }
      var entry = findSchemaEntry(schema, propName);
      if (entry.id === 'title') { continue; }
      var def = entry.def || {};
      var propType = typeof def.type === 'string' ? def.type : 'text';
      var propValue = String(props[propName]);
      if (propType === 'select' || propType === 'multi_select') {
        var options = Array.isArray(def.options) ? def.options : [];
        var match = null;
        for (var i = 0; i < options.length; i++) {
          var option = options[i] || {};
          if (String(option.value || '').toLowerCase() === propValue.toLowerCase()) {
            match = option;
            break;
          }
        }
        out[entry.id] = match && match.id ? [[propValue, [['a', match.id]]]] : textProperty(propValue);
      } else if (propType === 'checkbox') {
        var normalized = propValue.toLowerCase();
        out[entry.id] = textProperty(normalized === 'true' || normalized === 'yes' ? 'Yes' : 'No');
      } else {
        out[entry.id] = textProperty(propValue);
      }
    }
    return out;
  }

  function pageResponse(id, title) {
    return {
      success: true,
      page: {
        id: id,
        url: notionUrl(id),
        title: title || null
      },
      data: {
        pageId: id,
        pageUrl: notionUrl(id),
        title: title || null
      }
    };
  }

  function databaseResponse(id, title) {
    return {
      success: true,
      database: {
        id: id,
        title: title || null
      },
      data: {
        databaseId: id,
        title: title || null
      }
    };
  }

  function itemResponse(id, title) {
    return {
      success: true,
      item: {
        id: id,
        title: title || null
      },
      data: {
        itemId: id,
        title: title || null
      }
    };
  }

  var handlers = {
    'notion.getSpaces': readHandler('getSpaces', GET_SPACES_PARAMS, {
      getSpacesInitial: SPACES_PURPOSE,
      getSpacesFanout: FANOUT_PURPOSE
    }),
    'notion.loadPage': readHandler('loadPage', LOAD_PAGE_PARAMS, {
      loadCachedPageChunkV2: 'Loads one chunk of a page and its blocks.'
    }),
    'notion.search': readHandler('search', SEARCH_PARAMS, {
      syncRecordValues: SYNC_PURPOSE,
      search: 'Searches the pages of one workspace.'
    }),
    'notion.get_database': readHandler('get_database', GET_DATABASE_PARAMS, {
      syncRecordValues: SYNC_PURPOSE
    }),

    // ======================================================================
    // Active Notion writes (2026-06-29 live UAT).
    // ----------------------------------------------------------------------
    // These slugs are the UAT-smoked Notion mutations that work through
    // app.notion.com POST /api/v3/saveTransactions. Only ctx.executeBoundSpec sends the
    // mutation. The account, the workspace and the named record come from the page read
    // above, and a write that cannot resolve them sends nothing.
    //
    // NOTE: notion.append_block is mutating in practice, but its descriptor is still
    // sideEffectClass:'read'. It stays out of this activation patch.

    // ---- notion.create_page (write) ---------------------------------------
    'notion.create_page': {
      tier: 'T1a',
      origin: NOTION_ORIGIN,
      sideEffectClass: 'write',
      params: CREATE_PAGE_PARAMS,
      async handle(args, ctx) {
        var a = args || {};
        var target = await readTarget(ctx, 'notion.create_page', a.parent_page_id ? { table: 'block', id: a.parent_page_id } : {});
        if (!target.success) { return target; }
        var session = target.data;
        var pageId = randomUuid();
        var parentId = a.parent_page_id ? session.record.id : session.spaceId;
        var parentTable = a.parent_page_id ? 'block' : 'space';
        var parentListPath = a.parent_page_id ? ['content'] : ['pages'];
        var operations = [
          {
            pointer: { table: 'block', id: pageId, spaceId: session.spaceId },
            command: 'set',
            path: [],
            args: blockArgs(pageId, 'page', parentId, parentTable, session, {
              permissions: editorPermission(session)
            })
          },
          {
            pointer: { table: 'block', id: pageId, spaceId: session.spaceId },
            command: 'set',
            path: ['properties', 'title'],
            args: textProperty(a.title)
          },
          {
            pointer: { table: parentTable, id: parentId, spaceId: session.spaceId },
            command: 'listAfter',
            path: parentListPath,
            args: { id: pageId }
          }
        ];
        if (a.icon !== undefined) {
          operations.push({
            pointer: { table: 'block', id: pageId, spaceId: session.spaceId },
            command: 'set',
            path: ['format', 'page_icon'],
            args: a.icon
          });
        }
        if (a.content) {
          var blockId = randomUuid();
          operations.push({
            pointer: { table: 'block', id: blockId, spaceId: session.spaceId },
            command: 'set',
            path: [],
            args: blockArgs(blockId, 'text', pageId, 'block', session, {
              properties: { title: textProperty(a.content) }
            })
          });
          operations.push({
            pointer: { table: 'block', id: pageId, spaceId: session.spaceId },
            command: 'listAfter',
            path: ['content'],
            args: { id: blockId }
          });
        }
        return saveRecord(ctx, 'notion.create_page', session, operations, { table: 'block', id: pageId }, function (title) {
          return pageResponse(pageId, title || a.title);
        });
      }
    },

    // ---- notion.update_page (write) ---------------------------------------
    'notion.update_page': {
      tier: 'T1a',
      origin: NOTION_ORIGIN,
      sideEffectClass: 'write',
      params: UPDATE_PAGE_PARAMS,
      async handle(args, ctx) {
        var a = args || {};
        var target = await readTarget(ctx, 'notion.update_page', { table: 'block', id: a.page_id });
        if (!target.success) { return target; }
        var session = target.data;
        var pageId = session.record.id;
        var operations = [];
        if (a.title !== undefined) {
          operations.push({
            pointer: { table: 'block', id: pageId, spaceId: session.spaceId },
            command: 'set',
            path: ['properties', 'title'],
            args: textProperty(a.title)
          });
        }
        if (a.icon !== undefined) {
          operations.push({
            pointer: { table: 'block', id: pageId, spaceId: session.spaceId },
            command: 'set',
            path: ['format', 'page_icon'],
            args: a.icon
          });
        }
        if (a.cover !== undefined) {
          operations.push({
            pointer: { table: 'block', id: pageId, spaceId: session.spaceId },
            command: 'set',
            path: ['format', 'page_cover'],
            args: a.cover
          });
        }
        operations.push({
          pointer: { table: 'block', id: pageId, spaceId: session.spaceId },
          command: 'update',
          path: [],
          args: editedBy(session, nowMs())
        });
        return saveRecord(ctx, 'notion.update_page', session, operations, { table: 'block', id: pageId, existed: true }, function (title) {
          return pageResponse(pageId, title ?? a.title ?? session.record.title);
        });
      }
    },

    // ---- notion.create_database (write) -----------------------------------
    'notion.create_database': {
      tier: 'T1a',
      origin: NOTION_ORIGIN,
      sideEffectClass: 'write',
      params: CREATE_DATABASE_PARAMS,
      async handle(args, ctx) {
        var a = args || {};
        var target = await readTarget(ctx, 'notion.create_database', { table: 'block', id: a.parent_page_id });
        if (!target.success) { return target; }
        var session = target.data;
        var parentId = session.record.id;
        var builtSchema = buildCollectionSchema(a.properties, 'notion.create_database');
        if (builtSchema.error) { return builtSchema.error; }

        var collectionId = randomUuid();
        var collectionViewPageId = randomUuid();
        var collectionViewId = randomUuid();
        var t = nowMs();
        var operations = [
          {
            pointer: { table: 'collection', id: collectionId, spaceId: session.spaceId },
            command: 'set',
            path: [],
            args: {
              id: collectionId,
              version: 1,
              name: textProperty(a.title),
              schema: builtSchema.schema,
              parent_id: collectionViewPageId,
              parent_table: 'block',
              alive: true,
              space_id: session.spaceId
            }
          },
          {
            pointer: { table: 'block', id: collectionViewPageId, spaceId: session.spaceId },
            command: 'set',
            path: [],
            args: {
              type: 'collection_view_page',
              id: collectionViewPageId,
              version: 1,
              collection_id: collectionId,
              view_ids: [collectionViewId],
              parent_id: parentId,
              parent_table: 'block',
              alive: true,
              created_time: t,
              created_by_id: session.userId,
              created_by_table: 'notion_user',
              last_edited_time: t,
              last_edited_by_id: session.userId,
              last_edited_by_table: 'notion_user',
              space_id: session.spaceId,
              permissions: editorPermission(session)
            }
          },
          {
            pointer: { table: 'collection_view', id: collectionViewId, spaceId: session.spaceId },
            command: 'set',
            path: [],
            args: {
              id: collectionViewId,
              version: 1,
              type: 'table',
              name: 'Default view',
              parent_id: collectionViewPageId,
              parent_table: 'block',
              alive: true,
              page_sort: [],
              space_id: session.spaceId
            }
          },
          {
            pointer: { table: 'block', id: parentId, spaceId: session.spaceId },
            command: 'listAfter',
            path: ['content'],
            args: { id: collectionViewPageId }
          }
        ];
        return saveRecord(ctx, 'notion.create_database', session, operations,
          { table: 'collection', id: collectionId, pageId: collectionViewPageId }, function (title) {
            return databaseResponse(collectionId, title || a.title);
          });
      }
    },

    // ---- notion.create_database_item (write) ------------------------------
    'notion.create_database_item': {
      tier: 'T1a',
      origin: NOTION_ORIGIN,
      sideEffectClass: 'write',
      params: CREATE_DATABASE_ITEM_PARAMS,
      async handle(args, ctx) {
        var a = args || {};
        var target = await readTarget(ctx, 'notion.create_database_item', { table: 'collection', id: a.database_id });
        if (!target.success) { return target; }
        var session = target.data;
        var database = session.record;
        var parentId = database.parentId;
        if (!parentId) {
          return rpcFallback('notion.create_database_item', 'notion-database-parent-missing');
        }
        var unsettable = unsettableColumns(database.schema, a.title, a.properties);
        if (unsettable.length) {
          return typedRecipeError('RECIPE_SCHEMA_INVALID', { slug: 'notion.create_database_item', reason: 'notion-column-not-settable',
            error: 'FSB cannot set these columns as given: ' + unsettable.join(', ') + '. Nothing was created. Name each column once, as '
              + 'get_database lists it. Only text, number, select, multi-select, status, checkbox (yes or no), URL, email and phone columns can be set.' });
        }
        var itemId = randomUuid();
        var itemProperties = mapDatabaseProperties(database.schema || {}, a.title, a.properties);
        var operations = [
          {
            pointer: { table: 'block', id: itemId, spaceId: session.spaceId },
            command: 'set',
            path: [],
            args: blockArgs(itemId, 'page', database.id, 'collection', session, {
              properties: itemProperties
            })
          },
          {
            pointer: { table: 'block', id: parentId, spaceId: session.spaceId },
            command: 'listAfter',
            path: ['content'],
            args: { id: itemId }
          }
        ];
        return saveRecord(ctx, 'notion.create_database_item', session, operations, { table: 'block', id: itemId }, function (title) {
          return itemResponse(itemId, title || a.title);
        });
      }
    }
  };

  // ---- Self-registration into the catalog (shipped SW path) ----------------
  // IN-03 note: the head registers descriptor.service as the app subdomain
  // 'app.notion.com' (the first-party origin the spec pins), whereas the breadth
  // opentabs__notion__*.json descriptor records the bare registrable domain
  // 'notion.so'. These are intentionally different fields -- resolve() upgrades
  // dom->T1a on the byte-exact SLUG (not the service string), and the origin-pin
  // uses the spec's origin, so the distinction is cosmetic, not a mismatch.
  if (typeof FsbCapabilityCatalog !== 'undefined' && FsbCapabilityCatalog
      && typeof FsbCapabilityCatalog.registerHandler === 'function') {
    var entries = Object.assign({ 'notion.write_target': writeTarget }, handlers);
    for (var slug in entries) {
      if (Object.prototype.hasOwnProperty.call(entries, slug)) {
        FsbCapabilityCatalog.registerHandler(slug, {
          tier: 'T1a',
          handler: entries[slug],
          origin: entries[slug].origin,
          params: entries[slug].params,
          descriptor: { slug: slug, service: 'app.notion.com', sideEffectClass: entries[slug].sideEffectClass, params: entries[slug].params }
        });
      }
    }
  }

  global.FsbHandlerNotion = handlers;   // SW importScripts consumer reads this global
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = handlers;          // Node tests require() this
  }
})(typeof globalThis !== 'undefined' ? globalThis : this);
