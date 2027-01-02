(function (global) {
  'use strict';

  /**
   * NotebookLM handlers. Google renamed the app to Gemini Notebook in July 2026 and
   * redirects notebooklm.google.com to notebook.google.com. Both hosts serve the same RPC.
   *
   * READS run in the selected page and call the batchexecute methods that the web client
   * itself uses. The row layouts below come from recorded answers in
   * github.com/teng-lin/notebooklm-py, commit 7ea1676d4baea254de4d1c7d985ce2dd1e99b631.
   * WRITES are guarded: none of them sends a request.
   */

  var ORIGIN = 'https://notebooklm.google.com';
  var APP_ORIGIN = 'https://notebook.google.com';
  var SERVICE = 'notebooklm.google.com';
  var FALLBACK_CODE = 'RECIPE_DOM_FALLBACK_PENDING';
  var UUID = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/;
  // The notebook list repeats every source of every notebook.
  var MAX_RESPONSE_BYTES = 16 * 1024 * 1024;

  var EMPTY_PARAMS = schema({}, []);
  var NOTEBOOK_ID_PARAMS = schema({
    notebook_id: stringField('Notebook UUID')
  }, ['notebook_id']);
  var LIST_CHAT_SESSIONS_PARAMS = schema({
    notebook_id: stringField('Notebook UUID'),
    limit: { type: 'integer', minimum: 1, maximum: 100, description: 'Max results' }
  }, ['notebook_id']);
  var ADD_SOURCE_TEXT_PARAMS = schema({
    notebook_id: stringField('Notebook UUID'),
    title: stringField('Title for the text source'),
    text: stringField('Text content to add as a source')
  }, ['notebook_id', 'title', 'text']);
  var ADD_SOURCE_URL_PARAMS = schema({
    notebook_id: stringField('Notebook UUID'),
    url: stringField('Website URL to add as a source')
  }, ['notebook_id', 'url']);
  var COPY_NOTEBOOK_PARAMS = NOTEBOOK_ID_PARAMS;
  var CREATE_NOTE_PARAMS = schema({
    notebook_id: stringField('Notebook UUID'),
    content: stringField('Note content')
  }, ['notebook_id', 'content']);
  var CREATE_NOTEBOOK_PARAMS = schema({
    title: { type: 'string', description: 'Notebook title' }
  }, []);
  var DELETE_NOTEBOOK_PARAMS = schema({
    notebook_ids: { type: 'array', minItems: 1, items: { type: 'string' }, description: 'Notebook UUIDs to delete' }
  }, ['notebook_ids']);
  var DELETE_NOTES_PARAMS = schema({
    notebook_id: stringField('Notebook UUID'),
    note_ids: { type: 'array', minItems: 1, items: { type: 'string' }, description: 'Note UUIDs to delete' }
  }, ['notebook_id', 'note_ids']);
  var DELETE_SOURCES_PARAMS = schema({
    notebook_id: stringField('Notebook UUID'),
    source_ids: { type: 'array', minItems: 1, items: { type: 'string' }, description: 'Source UUIDs to delete' }
  }, ['notebook_id', 'source_ids']);
  var RENAME_NOTEBOOK_PARAMS = schema({
    notebook_id: stringField('Notebook UUID'),
    title: stringField('New notebook title')
  }, ['notebook_id', 'title']);
  var UPDATE_NOTE_PARAMS = schema({
    notebook_id: stringField('Notebook UUID'),
    note_id: stringField('Note UUID'),
    content: stringField('New note content')
  }, ['notebook_id', 'note_id', 'content']);

  var SOURCE_TYPES = {
    1: 'google_doc',
    2: 'google_slides',
    3: 'pdf',
    4: 'text',
    5: 'website',
    6: 'powerpoint',
    7: 'google_sheet',
    8: 'markdown',
    9: 'youtube',
    10: 'audio',
    11: 'word',
    12: 'excel',
    13: 'image',
    14: 'google_drive',
    15: 'gmail',
    16: 'csv',
    17: 'epub',
    18: 'gemini_chat',
    19: 'ai_mode_chat',
    20: 'expert_intelligence'
  };
  // Type 14 is any Drive file. Its MIME type can be more precise.
  var DRIVE_TYPES = { 'application/vnd.google-apps.spreadsheet': 'google_sheet', 'application/pdf': 'pdf' };
  var ROLES = { 1: 'owner', 2: 'editor', 3: 'viewer' };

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

  // Runs in the selected page. The request token belongs to the page's account and stays here.
  async function readNotebookPage(request) {
    const kit = globalThis.FsbPageKit.open(request);
    const states = kit.inlineScripts('WIZ_global_data')
      .map(text => /^\s*window\.WIZ_global_data\s*=\s*(\{[\s\S]*\});\s*$/.exec(text))
      .map(match => match && kit.parseJson(match[1])).filter(kit.isObject);
    const state = states[0];
    if (states.length !== 1 || state.eptZe !== '/_/LabsTailwindUi/') { return kit.failure('notebooklm-page-state-missing'); }
    if (state.S06Grb === '') { return kit.failure('notebooklm-signed-out', 'RECIPE_LOGGED_OUT'); }
    if (![state.S06Grb, state.oPEP7c, state.QrtxK, state.SNlM0e, state.FdrFJe, state.cfb2h]
      .every(value => typeof value === 'string' && value)) { return kit.failure('notebooklm-page-state-missing'); }
    const account = { user_id: state.S06Grb, email: state.oPEP7c, index: state.QrtxK };
    const rpc = request.rpc;
    if (!rpc) { return { success: true, status: 200, account: account }; }

    // Without authuser Google answers for the default account of the browser.
    const query = new URLSearchParams({ rpcids: rpc.id, 'source-path': rpc.path, bl: state.cfb2h, 'f.sid': state.FdrFJe,
      hl: document.documentElement.getAttribute('lang') || 'en', authuser: state.oPEP7c, rt: 'c' });
    const body = new URLSearchParams({ 'f.req': JSON.stringify([[[rpc.id, JSON.stringify(rpc.params), null, 'generic']]]), at: state.SNlM0e });
    const response = await kit.fetchText('/_/LabsTailwindUi/data/batchexecute?' + query, {
      method: 'POST', timeoutMs: 25000, body: body.toString(),
      headers: { 'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8', 'X-Same-Domain': '1' }
    });
    // Google answers 400 to an expired request token. Only a reload gives the page a new one.
    if (response.status === 400) { return kit.failure('notebooklm-reload-page'); }
    if (!response.success) { return response; }

    // The answer is a list of JSON lines, each after a line with its length.
    const frames = response.text.split('\n').map(line => kit.parseJson(line)).filter(Array.isArray).flat()
      .filter(frame => Array.isArray(frame) && frame[0] === 'wrb.fr' && frame[1] === rpc.id);
    if (frames.length !== 1) { return kit.failure('notebooklm-response-mismatch'); }
    if (frames[0][2] === null) {
      const code = Array.isArray(frames[0][5]) ? Number(frames[0][5][0]) : 0;
      if (code === 16) { return kit.failure('notebooklm-signed-out', 'RECIPE_LOGGED_OUT'); }
      const names = { 3: 'invalid-request', 5: 'not-found', 7: 'no-access', 8: 'rate-limited' };
      return kit.failure('notebooklm-rpc-' + (names[code] || 'error-' + code));
    }
    const data = kit.parseJson(frames[0][2]);
    return Array.isArray(data) ? { success: true, status: response.status, account: account, data: data }
      : kit.failure('notebooklm-response-mismatch');
  }

  // A response leaves an empty list out. Anything else that is not a list is a changed layout.
  function rows(value) {
    return value === undefined || value === null ? [] : Array.isArray(value) ? value : null;
  }

  function seconds(timestamp) {
    return Array.isArray(timestamp) && Number.isSafeInteger(timestamp[0]) ? timestamp[0] : 0;
  }

  // [title, sources, id, emoji, null, metadata]. Metadata has the user's role at 0, the last visit at 5 and
  // the creation time at 8.
  function isNotebook(row) {
    return Array.isArray(row) && !!rows(row[1]) && UUID.test(row[2]) && Array.isArray(row[5]);
  }

  function mapNotebook(row) {
    var sources = rows(row[1]);
    return {
      id: row[2],
      title: row[0] || '',
      is_owner: row[5][0] === 1,
      has_sources: sources.length > 0,
      source_count: sources.length,
      created_at_seconds: seconds(row[5][8]),
      last_viewed_at_seconds: seconds(row[5][5])
    };
  }

  function requestedNotebook(data, args) {
    return isNotebook(data[0]) && data[0][2] === args.notebook_id ? data[0] : null;
  }

  function getCurrentUser(data, args, account) {
    return { user: { user_id: account.user_id, email: account.email } };
  }

  function listNotebooks(data) {
    var found = rows(data[0]);
    return found && found.every(isNotebook) ? { notebooks: found.map(mapNotebook) } : null;
  }

  function getNotebook(data, args) {
    var row = requestedNotebook(data, args);
    return row && { notebook: mapNotebook(row) };
  }

  // [[id], title, metadata, status]. Metadata has the word count at 1, the content type at 4 and
  // [file ID, kind, MIME type] of a Drive file at 9.
  function listSources(data, args) {
    var row = requestedNotebook(data, args);
    var sources = row && rows(row[1]);
    if (!sources || !sources.every(function(source) {
      return Array.isArray(source) && Array.isArray(source[0]) && UUID.test(source[0][0]) && Array.isArray(source[2]);
    })) { return null; }
    return { sources: sources.map(function(source) {
      var code = source[2][4];
      var type = SOURCE_TYPES[code] || 'unknown_' + code;
      if (code === 14 && source[2][9]) { type = DRIVE_TYPES[source[2][9][2]] || type; }
      return { id: source[0][0], title: source[1] || '', type: type, word_count: source[2][1] || 0 };
    }) };
  }

  // [id, [id, content, [kind, author, last edit], null, title]], or [id, content] in an old notebook.
  // A deleted note is [id, null, 2].
  function getNotes(data) {
    var found = rows(data[0]);
    if (!found || !found.every(Array.isArray)) { return null; }
    var notes = found.filter(function(row) { return row[1] !== null || row[2] !== 2; })
      .map(function(row) { return Array.isArray(row[1]) ? row[1] : row; });
    if (!notes.every(function(note) { return typeof note[0] === 'string' && typeof note[1] === 'string'; })) { return null; }
    return {
      notes: notes.map(function(note) {
        return { id: note[0], title: note[4] || '', content: note[1], last_edited_at_seconds: seconds(note[2] && note[2][2]) };
      }),
      sync_token_seconds: seconds(data[1])
    };
  }

  // [[summary], [[[question, prompt], ...]], ...]
  function getNotebookGuide(data) {
    var guide = rows(data[0]);
    var summary = guide && rows(guide[0]);
    var block = guide && rows(guide[1]);
    var questions = block && rows(block[0]);
    if (!summary || (summary.length && typeof summary[0] !== 'string') || !questions || !questions.every(function(question) {
      return Array.isArray(question) && typeof question[0] === 'string' && typeof question[1] === 'string';
    })) { return null; }
    return {
      summary: summary[0] || '',
      suggested_questions: questions.map(function(question) { return { question: question[0], prompt: question[1] }; })
    };
  }

  // [[[email, role, [], [name, avatar]], ...], [is public], collaborator limit, ...]. The web client accepts an
  // empty list, but no list without an owner. An answer without the limit too says nothing about public access.
  function getProjectDetails(data) {
    var people = rows(data[0]);
    if (!people || !people.every(Array.isArray)) { return null; }
    if (people.length ? !people.some(function(person) { return person[1] === 1; }) : !Number.isSafeInteger(data[2])) { return null; }
    return {
      collaborators: people.map(function(person) {
        var profile = person[3] || [];
        return { email: person[0] || '', name: profile[0] || '', avatar_url: profile[1] || '', role: ROLES[person[1]] || 'unknown' };
      }),
      is_public: !!data[1] && data[1][0] === true,
      max_collaborators: Number.isSafeInteger(data[2]) ? data[2] : null
    };
  }

  // [[[id], ...], next page token]. All recorded answers hold one session and no token, for any limit.
  function listChatSessions(data, args) {
    var limit = args.limit || 20;
    var sessions = rows(data[0]);
    if (!sessions || !sessions.every(function(session) { return Array.isArray(session) && UUID.test(session[0]); })) { return null; }
    return {
      sessions: sessions.slice(0, limit).map(function(session) { return { id: session[0] }; }),
      has_more: !!data[1] || sessions.length > limit,
      note: 'Google may return only the most recent session, whatever the limit.'
    };
  }

  // Returns the address without leaving the page. The caller decides when to open it.
  function navigateToNotebook(data, args, account, origin) {
    return requestedNotebook(data, args) && {
      url: origin + '/notebook/' + args.notebook_id + (account.index === '0' ? '' : '?authuser=' + encodeURIComponent(account.index)),
      navigated: false
    };
  }

  function guarded(slug, params, sideEffectClass) {
    return {
      tier: 'T1a',
      origin: ORIGIN,
      sideEffectClass: sideEffectClass || 'write',
      params: params,
      async handle() {
        return fallback(slug, 'unverified-' + slug.replace(/\./g, '-') + '-mutation');
      }
    };
  }

  function isNotebookOrigin(origin) {
    return origin === APP_ORIGIN || origin === ORIGIN;
  }

  // rpc is { id, purpose, params(args) }, or absent when the page itself has the answer.
  function readHandler(action, params, project, rpc) {
    return {
      tier: 'T1a',
      origin: ORIGIN,
      sideEffectClass: 'read',
      params: params,
      boundRead: {
        requests: rpc ? [{ method: 'POST', origin: 'tab', path: '/_/LabsTailwindUi/data/batchexecute', query: { rpcids: [rpc.id] }, purpose: rpc.purpose }] : [],
        matchesOrigin: isNotebookOrigin,
        exampleOrigin: APP_ORIGIN,
        maxBytes: MAX_RESPONSE_BYTES,
        execute: async function(args, ctx) {
          var id = args.notebook_id;
          if (id !== undefined && !UUID.test(id)) { return ctx.failure('invalid-notebook-id', 'RECIPE_SCHEMA_INVALID'); }
          var path = id ? '/notebook/' + id : '/';
          var result = await ctx.runInPage(readNotebookPage, rpc ? { rpc: { id: rpc.id, params: rpc.params(args), path: path } } : {});
          if (!result.success) { return result; }
          var data = project(result.data, args, result.account, ctx.origin);
          return data ? { success: true, status: result.status, data: data } : ctx.failure('notebooklm-response-mismatch');
        }
      },
      handle: function(args, ctx) {
        return ctx.executeBoundPageRead({ origin: ctx.origin, namespace: 'notebooklm', action: action, args: args || {} }, ctx.tabId);
      }
    };
  }

  // The web client marks each of these methods as free of side effects. That does not prove that nothing is stored:
  // GetProject also moves the notebook to the top of the recent list, and it is not confirmed whether Google keeps
  // the answer of GenerateNotebookGuide.
  var GET_PROJECT = {
    id: 'rLM1Ne',
    purpose: 'GetProject returns one notebook with its sources. Like opening it, this moves the notebook to the top of the recent list.',
    params: function(args) { return [args.notebook_id, null, [2, null, null, [1, null, null, null, null, null, null, null, null, null, [1]]], null, 0]; }
  };

  var handlers = {
    'notebooklm.get_current_user': readHandler('get_current_user', EMPTY_PARAMS, getCurrentUser),
    'notebooklm.list_notebooks': readHandler('list_notebooks', EMPTY_PARAMS, listNotebooks, {
      id: 'wXbhsf',
      purpose: 'ListRecentlyViewedProjects returns the notebooks of the home page.',
      params: function() { return [null, 1, null, [2]]; }
    }),
    'notebooklm.get_notebook': readHandler('get_notebook', NOTEBOOK_ID_PARAMS, getNotebook, GET_PROJECT),
    'notebooklm.get_notebook_guide': readHandler('get_notebook_guide', NOTEBOOK_ID_PARAMS, getNotebookGuide, {
      id: 'VfAZjd',
      purpose: 'GenerateNotebookGuide returns the summary and questions that the app shows for an open notebook.',
      params: function(args) { return [args.notebook_id, [2]]; }
    }),
    'notebooklm.get_notes': readHandler('get_notes', NOTEBOOK_ID_PARAMS, getNotes, {
      id: 'cFji9',
      purpose: 'GetNotes returns the saved notes of one notebook.',
      params: function(args) { return [args.notebook_id]; }
    }),
    'notebooklm.get_project_details': readHandler('get_project_details', NOTEBOOK_ID_PARAMS, getProjectDetails, {
      id: 'JFMDGd',
      purpose: 'GetProjectDetails returns the sharing settings of one notebook.',
      params: function(args) { return [args.notebook_id, [2]]; }
    }),
    'notebooklm.list_chat_sessions': readHandler('list_chat_sessions', LIST_CHAT_SESSIONS_PARAMS, listChatSessions, {
      id: 'hPTbtc',
      purpose: 'ListChatSessions returns the chat session IDs of one notebook.',
      params: function(args) { return [[], null, args.notebook_id, args.limit || 20]; }
    }),
    'notebooklm.list_sources': readHandler('list_sources', NOTEBOOK_ID_PARAMS, listSources, GET_PROJECT),
    'notebooklm.navigate_to_notebook': readHandler('navigate_to_notebook', NOTEBOOK_ID_PARAMS, navigateToNotebook, GET_PROJECT),

    'notebooklm.add_source_text': guarded('notebooklm.add_source_text', ADD_SOURCE_TEXT_PARAMS, 'write'),
    'notebooklm.add_source_url': guarded('notebooklm.add_source_url', ADD_SOURCE_URL_PARAMS, 'write'),
    'notebooklm.copy_notebook': guarded('notebooklm.copy_notebook', COPY_NOTEBOOK_PARAMS, 'write'),
    'notebooklm.create_note': guarded('notebooklm.create_note', CREATE_NOTE_PARAMS, 'write'),
    'notebooklm.create_notebook': guarded('notebooklm.create_notebook', CREATE_NOTEBOOK_PARAMS, 'write'),
    'notebooklm.rename_notebook': guarded('notebooklm.rename_notebook', RENAME_NOTEBOOK_PARAMS, 'write'),
    'notebooklm.update_note': guarded('notebooklm.update_note', UPDATE_NOTE_PARAMS, 'write'),
    'notebooklm.delete_notebook': guarded('notebooklm.delete_notebook', DELETE_NOTEBOOK_PARAMS, 'destructive'),
    'notebooklm.delete_notes': guarded('notebooklm.delete_notes', DELETE_NOTES_PARAMS, 'destructive'),
    'notebooklm.delete_sources': guarded('notebooklm.delete_sources', DELETE_SOURCES_PARAMS, 'destructive')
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

  global.FsbHandlerNotebooklm = handlers;

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = handlers;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this);
