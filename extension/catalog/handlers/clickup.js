(function (global) {
  'use strict';

  var ORIGIN = 'https://app.clickup.com';
  var SERVICE = 'app.clickup.com';

  var EMPTY_PARAMS = schema({}, []);
  var WORKSPACE_PARAMS = schema({
    workspace_id: stringField('Workspace ID. Defaults to the current workspace.')
  }, []);
  var SPACE_ID_PARAMS = schema({
    space_id: stringField('Space ID')
  }, ['space_id']);
  var FOLDER_ID_PARAMS = schema({
    folder_id: stringField('Folder ID')
  }, ['folder_id']);
  var LIST_ID_PARAMS = schema({
    list_id: stringField('List ID')
  }, ['list_id']);
  var FOLDERS_PARAMS = schema({
    space_id: stringField('Space ID to list folders for'),
    include_archived: boolField('Whether to include archived folders')
  }, ['space_id']);
  var LISTS_PARAMS = schema({
    folder_id: stringField('Folder ID to list lists for'),
    include_archived: boolField('Whether to include archived lists')
  }, ['folder_id']);
  var SPACES_PARAMS = schema({
    workspace_id: stringField('Workspace ID. Defaults to the current workspace.'),
    include_archived: boolField('Whether to include archived spaces')
  }, []);

  function schema(properties, required) {
    var out = {
      type: 'object',
      properties: properties || {},
      additionalProperties: false
    };
    if (required && required.length) { out.required = required; }
    return out;
  }

  function stringField(description) {
    return { type: 'string', minLength: 1, description: description };
  }

  function boolField(description) {
    return { type: 'boolean', description: description };
  }

  // Runs in the selected page and declares everything it uses, so the workspace token stays there.
  async function readClickUpInPage(request) {
    var ACCOUNT_API = 'https://id.app.clickup.com';
    var kit = globalThis.FsbPageKit.open(request);
    var args = kit.args;

    // The web app looks for the workspace in the URL first, then in the tab's own session storage.
    function selectedWorkspace() {
      var match = /^\/(?:(\d+)(?:\/|$)|t\/(\d+)\/[^/]+(?:\/syncup)?\/?$)/.exec(location.pathname);
      return match ? match[1] || match[2] : kit.storage('sessionStorage', 'teamId') || '';
    }

    function text(value) {
      return value === undefined || value === null ? '' : String(value);
    }

    function nullableText(value) {
      return value === undefined || value === null ? null : String(value);
    }

    function person(user) {
      return {
        id: Number(user?.id) || 0, username: text(user?.username), email: text(user?.email), color: text(user?.color),
        initials: text(user?.initials), profile_picture: nullableText(user?.profilePicture)
      };
    }

    function member(row) {
      return Object.assign(person(row.user), { role: Number(row.role) || 0 });
    }

    function workspace(row) {
      return {
        id: text(row.id), name: text(row.name), color: text(row.color), plan_id: text(row.plan_id),
        member_count: Number(row.billed_users_this_cycle) || 0, date_created: text(row.date_created), owner: person(row.owner)
      };
    }

    function space(row) {
      return {
        id: text(row.id), name: text(row.name), color: text(row.color), private: row.private === true,
        archived: row.archived === true, date_created: text(row.date_created), multiple_assignees: row.multiple_assignees === true
      };
    }

    function folder(row) {
      return {
        id: text(row.id), name: text(row.name), orderindex: Number(row.orderindex) || 0, archived: row.archived === true,
        hidden: row.hidden === true, space_id: text(row.project_id), date_updated: text(row.date_updated)
      };
    }

    // ClickUp names the folder and the space of a list by ID, or as an object that holds the ID.
    function list(row) {
      var count = row.taskcount ?? row.task_count;
      return {
        id: text(row.id), name: text(row.name), orderindex: Number(row.orderindex) || 0, archived: row.archived === true,
        due_date: nullableText(row.due_date), start_date: nullableText(row.start_date),
        folder_id: text(row.category?.id ?? row.category), space_id: text(row.project_id ?? row.project?.id),
        date_updated: text(row.date_updated), task_count: count === undefined || count === null ? null : Number(count)
      };
    }

    function fraction(value) {
      return Math.min(Math.max(Number(value) || 0, 0), 1);
    }

    // As the page shows it: the mean of the key results, or the goal's own value when it has none.
    function progress(row) {
      if (!Array.isArray(row.key_results) || !row.key_results.length) { return fraction(row.percent_completed); }
      return row.key_results.reduce(function (sum, target) {
        var start = target.steps_start ?? 0;
        var counted = target.steps_end !== undefined && target.steps_current !== undefined && target.steps_end !== start;
        return sum + fraction(counted ? (target.steps_current - start) / (target.steps_end - start) : target.percent_completed);
      }, 0) / row.key_results.length;
    }

    function goal(row) {
      return {
        id: text(row.id), name: text(row.name), description: text(row.description), color: text(row.color),
        date_created: text(row.date_created), due_date: nullableText(row.due_date),
        percent_completed: Math.round(progress(row) * 10000) / 100,
        owner_id: Number(row.creator) || 0, folder_id: nullableText(row.folder_id), multiple_owners: row.multiple_owners === true,
        key_result_count: Array.isArray(row.key_results) ? row.key_results.length : Number(row.key_result_count) || 0
      };
    }

    function customField(row) {
      return { id: text(row.id), name: text(row.name), type: text(row.type), required: row.required === true };
    }

    // An entry without an ID, or with another ID than requested, means that this is not the expected answer.
    function one(name, row, map, id) {
      var item = kit.isObject(row) && map(row);
      return item && item.id && (!id || item.id === id) ? { [name]: item } : null;
    }

    function many(name, rows, map) {
      var items = Array.isArray(rows) && rows.every(kit.isObject) && rows.map(map);
      return items && items.every(function (item) { return item.id; }) ? { [name]: items } : null;
    }

    // A caller that did not ask for archived entries never gets them, even if ClickUp ignores the parameter.
    function current(rows) {
      return Array.isArray(rows) ? rows.filter(function (row) { return args.include_archived || row?.archived !== true; }) : null;
    }

    if (!kit.storage('localStorage', 'refresh_token_meta') && !kit.storage('localStorage', 'refresh_token') && !kit.cookie('cu_session_meta')) {
      return kit.failure('clickup-signed-out', 'RECIPE_LOGGED_OUT');
    }
    // With this token the page may act for another account than the cookies that the requests below use.
    if (kit.storage('localStorage', 'preloaded-ws-jwt-token')) { return kit.failure('clickup-session-ambiguous'); }
    // Every ID is a number, so none needs encoding in a request.
    if (Object.keys(args).some(function (name) { return name.endsWith('_id') && !/^\d+$/.test(args[name]); })) {
      return kit.failure('clickup-id-invalid', 'RECIPE_SCHEMA_INVALID');
    }
    var workspaceId = args.workspace_id || selectedWorkspace();
    var archived = 'include_archived=' + (args.include_archived === true);

    // Each path is the route that the ClickUp web app uses for the same data.
    var read = {
      get_current_user: {
        path: '/user/v1/user?include_teams=true&include_invited_by=true',
        result: function (data) {
          return one('user', data?.user, function (user) { return Object.assign(person(user), { timezone: text(user.timezone) }); });
        }
      },
      get_workspace: {
        path: '/team/v1/team/' + workspaceId + '?include_plan_info=false',
        result: function (data) { return one('workspace', data, workspace, workspaceId); }
      },
      get_workspace_members: {
        path: '/user/v1/team/' + workspaceId + '/member',
        result: function (data) { return many('members', data?.members, member); }
      },
      get_spaces: {
        path: '/hierarchy/v1/project?team=' + workspaceId + '&' + archived,
        result: function (data) { return many('spaces', current(data), space); }
      },
      get_space: {
        path: '/hierarchy/v1/project/' + args.space_id,
        result: function (data) { return one('space', data, space, args.space_id); }
      },
      get_folders: {
        path: '/hierarchy/v1/project/' + args.space_id + '/category?' + archived,
        result: function (data) { return many('folders', current(data?.categories), folder); }
      },
      get_folder: {
        path: '/hierarchy/v1/category/' + args.folder_id + '?v2=true',
        result: function (data) { return one('folder', data, folder, args.folder_id); }
      },
      // The web app reads the lists of a folder from the folder itself.
      get_lists: {
        path: '/hierarchy/v1/category/' + args.folder_id + '?v2=true&' + archived,
        result: function (data) {
          return one('folder', data, folder, args.folder_id) && many('lists', current(data.subcategories), function (row) {
            return list(Object.assign({ category: data.id, project_id: data.project_id }, row));
          });
        }
      },
      get_list: {
        path: '/hierarchy/v1/subcategory/' + args.list_id,
        result: function (data) { return one('list', data, list, args.list_id); }
      },
      // A goal is either at the top level or in a goal folder. The web app asks for archived goals too and hides them at first.
      get_goals: {
        path: '/goals/v1/team/' + workspaceId + '/goal?all_goals=true&archived=true&completed=true&v2=true',
        result: function (data) {
          if (!Array.isArray(data?.goals)) { return null; }
          var rows = data.goals.concat((data.folders || []).flatMap(function (row) { return row.goals || []; }));
          return many('goals', current(Array.from(new Map(rows.map(function (row) { return [row?.id, row]; })).values())), goal);
        }
      },
      get_custom_fields: {
        path: '/customFields/v1/team/' + workspaceId + '/fields',
        result: function (data) { return many('fields', data?.fields, customField); }
      }
    }[request.read];

    // ClickUp answers 400 when the session cookies are missing.
    function sessionResult(response) {
      return response.status === 400 || response.status === 401 ? kit.failure('clickup-session-refused', 'RECIPE_LOGGED_OUT') : response;
    }

    function workspaceResult(response) {
      return [403, 404, 410].includes(response.status) ? kit.failure('clickup-workspace-unavailable') : response;
    }

    var response;
    if (request.read === 'get_current_user') {
      // The page records when its access cookie ends and renews it without a new sign-in, perhaps during this request. The web
      // app sends the request only while the cookie has 30 seconds left, so after that a refusal does not mean signed out.
      var access = kit.parseJson(kit.storage('localStorage', 'access_token_meta'));
      var expired = typeof access?.expires === 'number' && access.expires * 1000 - 30000 <= Date.now();
      response = sessionResult(await kit.fetchJson(ACCOUNT_API + read.path));
      if (expired && response.code === 'RECIPE_LOGGED_OUT') { return kit.failure('clickup-token-expired'); }
    } else {
      if (!/^\d+$/.test(workspaceId)) { return kit.failure('clickup-workspace-not-open'); }
      // As the web app does on load: find the workspace's API host, then exchange the session for a workspace token.
      var shard = workspaceResult(await kit.fetchJson(ACCOUNT_API + '/shard/v1/handshake/' + workspaceId));
      if (!shard.success) { return shard; }
      var apiBase = shard.data?.appEnvironment?.apiUrlBase;
      if (!apiBase || text(shard.data.workspaceId) !== workspaceId) { return kit.failure('clickup-workspace-mismatch'); }

      var exchange = workspaceResult(sessionResult(await kit.fetchJson(
        ACCOUNT_API + '/data/v3/workspaces/' + workspaceId + '/authentication/access_tokens', { method: 'POST' })));
      if (!exchange.success) { return exchange; }
      var token = exchange.data?.token;
      if (!token || typeof token !== 'string') { return kit.failure('clickup-token-missing'); }
      var claimed = kit.jwtClaims(token)?.workspace_id;
      if (claimed && text(claimed) !== workspaceId) { return kit.failure('clickup-workspace-mismatch'); }

      response = await kit.fetchJson(apiBase + read.path, { headers: { Authorization: 'Bearer ' + token } });
      // The token is new, so ClickUp refused the data, not the session. It uses 401 as well as 404 for that.
      if ([401, 403, 404, 410].includes(response.status)) {
        return kit.failure(args.space_id || args.folder_id || args.list_id ? 'clickup-item-unavailable' : 'clickup-data-unavailable');
      }
      if (!args.workspace_id && selectedWorkspace() !== workspaceId) {
        return kit.failure('clickup-workspace-changed', 'RECIPE_ORIGIN_MISMATCH');
      }
    }
    if (!response.success) { return response; }
    var result = read.result(response.data);
    return result ? { success: true, status: response.status, data: result } : kit.failure('clickup-response-mismatch');
  }

  var ACCOUNT_API = 'https://id.app.clickup.com';
  var WORKSPACE_SESSION = [
    { method: 'GET', origin: ACCOUNT_API, path: '/shard/v1/handshake/*' },
    { method: 'POST', origin: ACCOUNT_API, path: '/data/v3/workspaces/*/authentication/access_tokens', credentials: 'include',
      purpose: 'Issues a short-lived token for one workspace, as the web app does on load; changes no data' }
  ];

  function readHandler(action, params, requests) {
    return {
      tier: 'T1a',
      origin: ORIGIN,
      sideEffectClass: 'read',
      params: params,
      boundRead: {
        requests: requests,
        execute: function (args, ctx) { return ctx.runInPage(readClickUpInPage, { read: action, args: args }); }
      },
      handle: function (args, ctx) {
        return ctx.executeBoundPageRead({ origin: ctx.origin, namespace: 'clickup', action: action, args: args || {} }, ctx.tabId);
      }
    };
  }

  // Each workspace has its API on one of several ClickUp hosts.
  function workspaceRead(action, params, path) {
    return readHandler(action, params, WORKSPACE_SESSION.concat({ method: 'GET', origin: 'https://*.clickup.com', path: path }));
  }

  var handlers = {
    'clickup.get_current_user': readHandler('get_current_user', EMPTY_PARAMS, [
      { method: 'GET', origin: ACCOUNT_API, path: '/user/v1/user', credentials: 'include' }
    ]),
    'clickup.get_custom_fields': workspaceRead('get_custom_fields', WORKSPACE_PARAMS, '/customFields/v1/team/*/fields'),
    'clickup.get_folder': workspaceRead('get_folder', FOLDER_ID_PARAMS, '/hierarchy/v1/category/*'),
    'clickup.get_folders': workspaceRead('get_folders', FOLDERS_PARAMS, '/hierarchy/v1/project/*/category'),
    'clickup.get_goals': workspaceRead('get_goals', WORKSPACE_PARAMS, '/goals/v1/team/*/goal'),
    'clickup.get_list': workspaceRead('get_list', LIST_ID_PARAMS, '/hierarchy/v1/subcategory/*'),
    'clickup.get_lists': workspaceRead('get_lists', LISTS_PARAMS, '/hierarchy/v1/category/*'),
    'clickup.get_space': workspaceRead('get_space', SPACE_ID_PARAMS, '/hierarchy/v1/project/*'),
    'clickup.get_spaces': workspaceRead('get_spaces', SPACES_PARAMS, '/hierarchy/v1/project'),
    'clickup.get_workspace': workspaceRead('get_workspace', WORKSPACE_PARAMS, '/team/v1/team/*'),
    'clickup.get_workspace_members': workspaceRead('get_workspace_members', WORKSPACE_PARAMS, '/user/v1/team/*/member')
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

  global.FsbHandlerClickup = handlers;

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = handlers;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this);
