(function (global) {
  'use strict';

  /**
   * OneNote reads through Microsoft Graph.
   *
   * The page function runs in the selected onenote.cloud.microsoft tab. It takes the Graph
   * token that the page cached for its active account, sends one GET and returns only the
   * projected result. The create operations stay guarded, because no request body for them
   * has been confirmed with a signed-in account.
   */

  var ONENOTE_ORIGIN = 'https://onenote.cloud.microsoft';
  var ONENOTE_SERVICE = 'onenote.cloud.microsoft';
  var FALLBACK_CODE = 'RECIPE_DOM_FALLBACK_PENDING';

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
    var out = { type: 'string', minLength: 1 };
    if (description) { out.description = description; }
    return out;
  }

  function intField(description, min, max) {
    return {
      type: 'integer',
      minimum: min === undefined ? 1 : min,
      maximum: max === undefined ? 100 : max,
      description: description
    };
  }

  var EMPTY_PARAMS = schema({});
  var NOTEBOOK_ID_PARAMS = schema({
    notebook_id: stringField('Notebook ID')
  }, ['notebook_id']);
  var SECTION_ID_PARAMS = schema({
    section_id: stringField('Section ID')
  }, ['section_id']);
  var SECTION_GROUP_ID_PARAMS = schema({
    section_group_id: stringField('Section group ID')
  }, ['section_group_id']);
  var LIST_NOTEBOOKS_PARAMS = schema({
    order_by: { type: 'string', description: 'OData $orderby expression' },
    top: intField('Maximum notebooks to return', 1, 100)
  });
  var RECENT_NOTEBOOKS_PARAMS = schema({
    include_personal: {
      type: 'boolean',
      description: 'Include personal notebooks in addition to business notebooks'
    }
  });
  var LIST_CHILDREN_PARAMS = schema({
    notebook_id: { type: 'string', description: 'Notebook ID to filter by' },
    top: intField('Maximum rows to return', 1, 100)
  });
  var CREATE_NOTEBOOK_PARAMS = schema({
    display_name: stringField('Name for the new notebook')
  }, ['display_name']);
  var CREATE_SECTION_PARAMS = schema({
    notebook_id: stringField('Notebook ID'),
    display_name: stringField('Name for the new section')
  }, ['notebook_id', 'display_name']);
  var CREATE_SECTION_GROUP_PARAMS = schema({
    notebook_id: stringField('Notebook ID'),
    display_name: stringField('Name for the new section group')
  }, ['notebook_id', 'display_name']);
  var CREATE_PAGE_PARAMS = schema({
    section_id: stringField('Section ID'),
    html: stringField('Page content as HTML')
  }, ['section_id', 'html']);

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

  // Runs in the selected page. Chrome sends only this function's source, so it holds every mapper.
  async function readInPage(request) {
    var kit = globalThis.FsbPageKit.open(request);
    var route = request.route;

    function text(value) {
      return typeof value === 'string' ? value : '';
    }

    function person(identity) {
      return { id: text(identity?.user?.id), display_name: text(identity?.user?.displayName) };
    }

    // The fields that notebooks, sections and section groups share.
    function entity(item) {
      return {
        id: item.id,
        display_name: text(item.displayName),
        created_at: text(item.createdDateTime),
        last_modified_at: text(item.lastModifiedDateTime),
        created_by: person(item.createdBy),
        last_modified_by: person(item.lastModifiedBy)
      };
    }

    function child(item) {
      return Object.assign(entity(item), {
        parent_notebook_id: text(item.parentNotebook?.id),
        parent_notebook_name: text(item.parentNotebook?.displayName)
      });
    }

    var project = {
      user: function (item) {
        return {
          id: item.id,
          display_name: text(item.displayName),
          email: text(item.mail) || text(item.userPrincipalName),
          given_name: text(item.givenName),
          surname: text(item.surname),
          preferred_language: text(item.preferredLanguage)
        };
      },
      notebook: function (item) {
        return Object.assign(entity(item), {
          is_default: item.isDefault === true,
          is_shared: item.isShared === true,
          user_role: text(item.userRole),
          sections_url: text(item.sectionsUrl),
          section_groups_url: text(item.sectionGroupsUrl),
          web_url: text(item.links?.oneNoteWebUrl?.href)
        });
      },
      recent_notebook: function (item) {
        return {
          display_name: item.displayName,
          last_accessed_time: text(item.lastAccessedTime),
          source_service: text(item.sourceService),
          web_url: text(item.links?.oneNoteWebUrl?.href)
        };
      },
      section: function (item) {
        return Object.assign(child(item), { is_default: item.isDefault === true, pages_url: text(item.pagesUrl) });
      },
      section_group: function (item) {
        return Object.assign(child(item), {
          sections_url: text(item.sectionsUrl), section_groups_url: text(item.sectionGroupsUrl)
        });
      }
    }[route.type];

    // The page obeys signedOut only when it loads on its start page without a sign-in hint or the state of
    // a sign-in answer. Otherwise it signs in from the cache. It then changes its address, so this needs
    // the one it was loaded from.
    function startsSignedOut() {
      var loaded = new URL(globalThis.performance.getEntriesByType('navigation')[0].name);
      return /^\/(?:[a-z]{2,3}(?:-[a-z]+)+\/?)?$/i.test(loaded.pathname)
        && !new URLSearchParams(loaded.hash.slice(1)).has('state')
        && !['login_hint', 'adpLoginHint', 'prompt', 'state'].some(function (name) { return loaded.searchParams.has(name); });
    }

    // The server can name the account it rendered this page for in either element, or say that there
    // is none. All tabs share the token cache, so another tab may have switched accounts since then.
    function inline(id) { return kit.parseJson(globalThis.document.getElementById(id)?.textContent); }
    var shown = inline('ahp-auth-bootstrap');
    if (shown?.experience === 'signedOut' && startsSignedOut()) {
      return kit.failure('onenote-signed-out', 'RECIPE_LOGGED_OUT');
    }
    var session = await kit.microsoftToken({
      resource: 'https://graph.microsoft.com',
      anyScope: route.type === 'user' ? ['User.Read', 'User.ReadWrite', 'User.Read.All', 'User.ReadWrite.All']
        : ['Notes.Create', 'Notes.Read', 'Notes.ReadWrite', 'Notes.Read.All', 'Notes.ReadWrite.All']
    });
    if (!session.success) { return session; }
    var startup = inline('ahp-startup-context');
    var named = [[shown?.account, 'homeAccountId'], [startup, 'homeAccountId'], [startup, 'tenantId']];
    if (named.some(function ([source, key]) {
      return source && String(source[key]).toLowerCase() !== session.account[key].toLowerCase();
    })) { return kit.failure('onenote-account-mismatch'); }

    // OneNote's own page waits 30 seconds for its Graph requests, but a read ends after 27.
    var response = await kit.fetchJson('https://graph.microsoft.com/v1.0/me' + route.path, {
      headers: { Authorization: 'Bearer ' + session.token }, timeoutMs: 25000
    });
    // A 410 for one deleted item would otherwise switch the read off for every item.
    if ((response.status === 404 || response.status === 410) && (route.id || route.notebookId)) {
      return kit.failure('onenote-item-not-found');
    }
    if (!response.success) { return response; }

    var body = response.data;
    var rows = route.list ? body?.value : [body];
    if (!kit.isObject(body) || body.error || !Array.isArray(rows) || !rows.every(function (item) {
      return kit.isObject(item) && text(route.type === 'recent_notebook' ? item.displayName : item.id);
    })) {
      return kit.failure('onenote-graph-shape-mismatch');
    }

    function differs(id, wanted) {
      return text(id).toLowerCase() !== wanted.toLowerCase();
    }
    if ((route.id && differs(body.id, route.id)) || (route.notebookId && rows.some(function (item) {
      return item.parentNotebook && differs(item.parentNotebook.id, route.notebookId);
    }))) {
      return kit.failure('onenote-item-mismatch');
    }

    if (!route.list) { return { success: true, status: response.status, data: { [route.type]: project(body) } }; }
    // Graph documents a next link only for requests without $top, so a full page counts as incomplete too.
    // The limit on recent notebooks is not documented, so has_more is never false for them.
    var more = !!body['@odata.nextLink'] || rows.length === route.top;
    return { success: true, status: response.status,
      data: Object.assign({ [route.list]: rows.map(project) }, more || route.top ? { has_more: more } : {}) };
  }

  // A dot segment would change the path. OneNote IDs hold no slash and no space.
  function isId(value) {
    return !/[\s\/\\]/.test(value) && !/^\.*$/.test(value);
  }

  // Properties to sort by, each with an optional asc or desc.
  function isSort(value) {
    return value.split(',').every(function (part) {
      return /^\s*[a-z]+(?:\/[a-z]+)*(?:\s+(?:asc|desc))?\s*$/i.test(part);
    });
  }

  function itemRoute(collection, type, id) {
    return isId(id) ? { path: '/onenote/' + collection + '/' + encodeURIComponent(id), type: type, id: id } : null;
  }

  function childrenRoute(collection, type, list, args) {
    var id = args.notebook_id;
    if (id && !isId(id)) { return null; }
    var top = args.top || 20;
    return { path: '/onenote' + (id ? '/notebooks/' + encodeURIComponent(id) : '') + '/' + collection + '?$top=' + top,
      type: type, list: list, notebookId: id, top: top };
  }

  // paths are relative to the signed-in user. route returns null for an argument that Graph cannot take.
  function readHandler(action, params, paths, route) {
    return {
      tier: 'T1a',
      origin: ONENOTE_ORIGIN,
      sideEffectClass: 'read',
      params: params,
      boundRead: {
        requests: paths.map(function (path) {
          return { method: 'GET', origin: 'https://graph.microsoft.com', path: '/v1.0/me' + path };
        }),
        async execute(args, ctx) {
          var target = route(args);
          return target ? ctx.runInPage(readInPage, { route: target })
            : ctx.failure('invalid-onenote-arguments', 'RECIPE_SCHEMA_INVALID');
        }
      },
      async handle(args, ctx) {
        if (typeof ctx?.executeBoundPageRead !== 'function') {
          return fallback('onenote.' + action, 'onenote-page-read-primitive-unavailable');
        }
        return ctx.executeBoundPageRead({
          origin: ctx.origin, namespace: 'onenote', action: action, args: args || {}
        }, ctx.tabId);
      }
    };
  }

  function guarded(slug, sideEffectClass, params, reason) {
    return {
      tier: 'T1a',
      origin: ONENOTE_ORIGIN,
      sideEffectClass: sideEffectClass,
      params: params,
      async handle() {
        return fallback(slug, reason || 'unverified-onenote-mutation');
      }
    };
  }

  var handlers = {
    'onenote.get_current_user': readHandler('get_current_user', EMPTY_PARAMS, [''], function () {
      return { path: '?$select=id,displayName,mail,userPrincipalName,givenName,surname,preferredLanguage', type: 'user' };
    }),
    'onenote.list_notebooks': readHandler('list_notebooks', LIST_NOTEBOOKS_PARAMS, ['/onenote/notebooks'], function (args) {
      var sort = args.order_by || 'lastModifiedDateTime desc';
      var top = args.top || 20;
      return isSort(sort) ? { path: '/onenote/notebooks?$orderby=' + encodeURIComponent(sort) + '&$top=' + top,
        type: 'notebook', list: 'notebooks', top: top } : null;
    }),
    'onenote.get_notebook': readHandler('get_notebook', NOTEBOOK_ID_PARAMS, ['/onenote/notebooks/*'], function (args) {
      return itemRoute('notebooks', 'notebook', args.notebook_id);
    }),
    'onenote.get_recent_notebooks': readHandler('get_recent_notebooks', RECENT_NOTEBOOKS_PARAMS, [
      '/onenote/notebooks/getRecentNotebooks(includePersonalNotebooks=true)',
      '/onenote/notebooks/getRecentNotebooks(includePersonalNotebooks=false)'
    ], function (args) {
      return { path: '/onenote/notebooks/getRecentNotebooks(includePersonalNotebooks=' + (args.include_personal !== false) + ')',
        type: 'recent_notebook', list: 'notebooks' };
    }),
    'onenote.list_sections': readHandler('list_sections', LIST_CHILDREN_PARAMS, [
      '/onenote/sections', '/onenote/notebooks/*/sections'
    ], function (args) {
      return childrenRoute('sections', 'section', 'sections', args);
    }),
    'onenote.get_section': readHandler('get_section', SECTION_ID_PARAMS, ['/onenote/sections/*'], function (args) {
      return itemRoute('sections', 'section', args.section_id);
    }),
    'onenote.list_section_groups': readHandler('list_section_groups', LIST_CHILDREN_PARAMS, [
      '/onenote/sectionGroups', '/onenote/notebooks/*/sectionGroups'
    ], function (args) {
      return childrenRoute('sectionGroups', 'section_group', 'section_groups', args);
    }),
    'onenote.get_section_group': readHandler('get_section_group', SECTION_GROUP_ID_PARAMS, ['/onenote/sectionGroups/*'], function (args) {
      return itemRoute('sectionGroups', 'section_group', args.section_group_id);
    }),

    'onenote.create_notebook': guarded('onenote.create_notebook', 'write', CREATE_NOTEBOOK_PARAMS, 'unverified-onenote-create-notebook-mutation'),
    'onenote.create_page': guarded('onenote.create_page', 'write', CREATE_PAGE_PARAMS, 'unverified-onenote-create-page-mutation'),
    'onenote.create_section': guarded('onenote.create_section', 'write', CREATE_SECTION_PARAMS, 'unverified-onenote-create-section-mutation'),
    'onenote.create_section_group': guarded('onenote.create_section_group', 'write', CREATE_SECTION_GROUP_PARAMS, 'unverified-onenote-create-section-group-mutation')
  };

  if (global.FsbCapabilityCatalog && typeof global.FsbCapabilityCatalog.registerHandler === 'function') {
    for (var slug in handlers) {
      if (Object.prototype.hasOwnProperty.call(handlers, slug)) {
        global.FsbCapabilityCatalog.registerHandler(slug, {
          tier: 'T1a',
          handler: handlers[slug],
          origin: ONENOTE_ORIGIN,
          params: handlers[slug].params,
          descriptor: {
            slug: slug,
            service: ONENOTE_SERVICE,
            sideEffectClass: handlers[slug].sideEffectClass,
            params: handlers[slug].params
          }
        });
      }
    }
  }

  global.FsbHandlerOnenote = handlers;
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = handlers;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this);
