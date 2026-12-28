(function (global) {
  'use strict';

  var BITBUCKET_ORIGIN = 'https://bitbucket.org';
  var BITBUCKET_SERVICE = 'bitbucket.org';
  var BITBUCKET_API_BASE = BITBUCKET_ORIGIN + '/!api/2.0';
  var FALLBACK_CODE = 'RECIPE_DOM_FALLBACK_PENDING';
  var WORKSPACE_ID = /^(?:[a-z0-9_-]+|\{[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}\})$/i;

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
    var out = { type: 'string' };
    if (description) { out.description = description; }
    return out;
  }

  function intField(description) {
    var out = {
      type: 'integer',
      minimum: -9007199254740991,
      maximum: 9007199254740991
    };
    if (description) { out.description = description; }
    return out;
  }

  function boolField(description) {
    var out = { type: 'boolean' };
    if (description) { out.description = description; }
    return out;
  }

  var EMPTY_PARAMS = schema({});
  var PAGE_PARAMS = {
    page: intField('Page number for pagination (default 1)'),
    pagelen: intField('Number of results per page (default 25, max 100)')
  };
  var WORKSPACE = stringField('Workspace slug or UUID');
  var REPO_SLUG = stringField('Repository slug');
  var PR_ID = intField('Pull request ID');
  var PIPELINE_UUID = stringField('Pipeline UUID');

  function withPaging(properties) {
    var out = {};
    var k;
    for (k in properties) {
      if (Object.prototype.hasOwnProperty.call(properties, k)) { out[k] = properties[k]; }
    }
    for (k in PAGE_PARAMS) {
      if (Object.prototype.hasOwnProperty.call(PAGE_PARAMS, k)) { out[k] = PAGE_PARAMS[k]; }
    }
    return out;
  }

  var LIST_WORKSPACES_PARAMS = schema(withPaging({}));
  var WORKSPACE_PARAMS = schema(withPaging({ workspace: WORKSPACE }), ['workspace']);
  var LIST_REPOSITORIES_PARAMS = schema(withPaging({
    workspace: WORKSPACE,
    query: stringField('Bitbucket query language filter')
  }), ['workspace']);
  var REPOSITORY_PARAMS = schema({
    workspace: WORKSPACE,
    repo_slug: REPO_SLUG
  }, ['workspace', 'repo_slug']);
  var LIST_BRANCHES_PARAMS = schema(withPaging({
    workspace: WORKSPACE,
    repo_slug: REPO_SLUG,
    query: stringField('Filter branches by name (Bitbucket query language)')
  }), ['workspace', 'repo_slug']);
  var LIST_COMMITS_PARAMS = schema(withPaging({
    workspace: WORKSPACE,
    repo_slug: REPO_SLUG,
    branch: stringField('Branch or tag name to filter commits by')
  }), ['workspace', 'repo_slug']);
  var LIST_PULL_REQUESTS_PARAMS = schema(withPaging({
    workspace: WORKSPACE,
    repo_slug: REPO_SLUG,
    state: {
      type: 'string',
      enum: ['OPEN', 'MERGED', 'DECLINED', 'SUPERSEDED'],
      description: 'Pull request state filter (default OPEN)'
    }
  }), ['workspace', 'repo_slug']);
  var PULL_REQUEST_PARAMS = schema({
    workspace: WORKSPACE,
    repo_slug: REPO_SLUG,
    pull_request_id: PR_ID
  }, ['workspace', 'repo_slug', 'pull_request_id']);
  var LIST_PR_COMMENTS_PARAMS = schema(withPaging({
    workspace: WORKSPACE,
    repo_slug: REPO_SLUG,
    pull_request_id: PR_ID
  }), ['workspace', 'repo_slug', 'pull_request_id']);
  var LIST_PIPELINES_PARAMS = schema(withPaging({
    workspace: WORKSPACE,
    repo_slug: REPO_SLUG,
    sort: stringField('Sort field')
  }), ['workspace', 'repo_slug']);
  var PIPELINE_PARAMS = schema({
    workspace: WORKSPACE,
    repo_slug: REPO_SLUG,
    pipeline_uuid: PIPELINE_UUID
  }, ['workspace', 'repo_slug', 'pipeline_uuid']);
  var LIST_PIPELINE_STEPS_PARAMS = schema(withPaging({
    workspace: WORKSPACE,
    repo_slug: REPO_SLUG,
    pipeline_uuid: PIPELINE_UUID
  }), ['workspace', 'repo_slug', 'pipeline_uuid']);
  var GET_COMMIT_PARAMS = schema({
    workspace: WORKSPACE,
    repo_slug: REPO_SLUG,
    commit_hash: stringField('Full or short commit SHA')
  }, ['workspace', 'repo_slug', 'commit_hash']);
  var GET_FILE_CONTENT_PARAMS = schema({
    workspace: WORKSPACE,
    repo_slug: REPO_SLUG,
    path: stringField('File path relative to repository root'),
    ref: stringField('Branch name, tag, or commit SHA')
  }, ['workspace', 'repo_slug', 'path']);
  var SEARCH_CODE_PARAMS = schema({
    workspace: WORKSPACE,
    search_query: stringField('Search term, at most 1024 characters (keep it unchanged when paging)'),
    pagelen: {
      type: 'integer',
      minimum: 1,
      maximum: 100,
      description: 'Maximum number of matched files per page (1 to 100, default 50)'
    },
    request_id: stringField('Pass back the previous response\'s request_id, together with next_cursor, to fetch the next page'),
    next_cursor: stringField('Pass back the previous response\'s next_cursor, together with request_id, to fetch the next page')
  }, ['workspace', 'search_query']);

  var CREATE_BRANCH_PARAMS = schema({
    workspace: WORKSPACE,
    repo_slug: REPO_SLUG,
    name: stringField('New branch name'),
    target_hash: stringField('Commit hash to branch from, or branch name')
  }, ['workspace', 'repo_slug', 'name', 'target_hash']);
  var CREATE_PULL_REQUEST_PARAMS = schema({
    workspace: WORKSPACE,
    repo_slug: REPO_SLUG,
    title: stringField('Pull request title'),
    source_branch: stringField('Source branch name'),
    destination_branch: stringField('Destination branch name'),
    description: stringField('Pull request description in Markdown'),
    close_source_branch: boolField('Whether to delete the source branch after merge'),
    reviewers: { type: 'array', items: { type: 'string' }, description: 'Reviewer UUIDs' }
  }, ['workspace', 'repo_slug', 'title', 'source_branch']);
  var CREATE_REPOSITORY_PARAMS = schema({
    workspace: WORKSPACE,
    repo_slug: stringField('Repository slug (URL-friendly name)'),
    scm: stringField('Source control type'),
    is_private: boolField('Whether the repository is private'),
    description: stringField('Repository description'),
    has_issues: boolField('Whether to enable the issue tracker'),
    has_wiki: boolField('Whether to enable the wiki')
  }, ['workspace', 'repo_slug']);
  var CREATE_PR_COMMENT_PARAMS = schema({
    workspace: WORKSPACE,
    repo_slug: REPO_SLUG,
    pull_request_id: PR_ID,
    content: stringField('Comment content in Markdown')
  }, ['workspace', 'repo_slug', 'pull_request_id', 'content']);
  var DELETE_BRANCH_PARAMS = schema({
    workspace: WORKSPACE,
    repo_slug: REPO_SLUG,
    name: stringField('Branch name to delete')
  }, ['workspace', 'repo_slug', 'name']);
  var MERGE_PULL_REQUEST_PARAMS = schema({
    workspace: WORKSPACE,
    repo_slug: REPO_SLUG,
    pull_request_id: PR_ID,
    merge_strategy: {
      type: 'string',
      enum: ['merge_commit', 'squash', 'fast_forward'],
      description: 'Merge strategy'
    },
    close_source_branch: boolField('Whether to delete the source branch after merge'),
    message: stringField('Merge commit message')
  }, ['workspace', 'repo_slug', 'pull_request_id']);
  var UPDATE_PULL_REQUEST_PARAMS = schema({
    workspace: WORKSPACE,
    repo_slug: REPO_SLUG,
    pull_request_id: PR_ID,
    title: stringField('New pull request title'),
    description: stringField('New pull request description in Markdown'),
    destination_branch: stringField('New destination branch name'),
    close_source_branch: boolField('Whether to delete the source branch after merge'),
    reviewers: { type: 'array', items: { type: 'string' }, description: 'Reviewer UUIDs' }
  }, ['workspace', 'repo_slug', 'pull_request_id']);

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
    return encodeURIComponent(String(value));
  }

  function buildQuery(pairs) {
    var parts = [];
    for (var i = 0; i < pairs.length; i++) {
      var key = pairs[i][0];
      var value = pairs[i][1];
      if (value === undefined || value === null || value === '') { continue; }
      parts.push(encodeURIComponent(key) + '=' + encodeURIComponent(String(value)));
    }
    return parts.length ? ('?' + parts.join('&')) : '';
  }

  function buildGetSpec(url) {
    return {
      url: url,
      method: 'GET',
      headers: { 'Accept': 'application/json' },
      body: null,
      query: {},
      authStrategy: 'same-origin-cookie',
      origin: BITBUCKET_ORIGIN,
      extract: '@'
    };
  }

  function looksLikeBitbucketError(data) {
    return !!data && typeof data === 'object' && !Array.isArray(data)
      && (data.type === 'error'
        || Object.prototype.hasOwnProperty.call(data, 'error')
        || typeof data.message === 'string'
        || Array.isArray(data.errors));
  }

  function guardPage(result, slug) {
    if (!result || result.success !== true) { return result; }
    var data = result.data;
    var ok = !!data && typeof data === 'object' && !Array.isArray(data)
      && Array.isArray(data.values)
      && !looksLikeBitbucketError(data);
    return ok ? result : fallback(slug, 'bitbucket-logged-out-or-shape-mismatch');
  }

  function guardObject(result, slug) {
    if (!result || result.success !== true) { return result; }
    var data = result.data;
    var ok = !!data && typeof data === 'object' && !Array.isArray(data)
      && !looksLikeBitbucketError(data)
      && (Object.prototype.hasOwnProperty.call(data, 'uuid')
        || Object.prototype.hasOwnProperty.call(data, 'slug')
        || Object.prototype.hasOwnProperty.call(data, 'name')
        || Object.prototype.hasOwnProperty.call(data, 'id')
        || Object.prototype.hasOwnProperty.call(data, 'hash')
        || Object.prototype.hasOwnProperty.call(data, 'type'));
    return ok ? result : fallback(slug, 'bitbucket-logged-out-or-shape-mismatch');
  }

  function copyOwn(source) {
    var out = {};
    for (var k in source) {
      if (Object.prototype.hasOwnProperty.call(source, k)) { out[k] = source[k]; }
    }
    return out;
  }

  // /user/workspaces pages workspace_access entries ({ administrator, workspace }).
  // Each value is flattened to its workspace object plus the administrator flag so
  // callers keep the workspace shape; the API may omit `name`, so it defaults to ''.
  function guardWorkspaceAccess(result, slug) {
    var page = guardPage(result, slug);
    if (!page || page.success !== true) { return page; }
    var data = copyOwn(page.data);
    data.values = [];
    page.data.values.forEach(function(value) {
      var ws = value && value.workspace;
      if (!ws || typeof ws !== 'object' || Array.isArray(ws)) { return; }
      var out = copyOwn(ws);
      if (out.name === undefined || out.name === null) { out.name = ''; }
      out.administrator = value.administrator === true;
      data.values.push(out);
    });
    var mapped = copyOwn(page);
    mapped.data = data;
    return mapped;
  }

  function readHandler(slug, params, pathBuilder, guard) {
    return {
      tier: 'T1a',
      origin: BITBUCKET_ORIGIN,
      sideEffectClass: 'read',
      params: params,
      async handle(args, ctx) {
        if (!ctx || typeof ctx.executeBoundSpec !== 'function') {
          return fallback(slug, 'bitbucket-execute-bound-spec-unavailable');
        }
        var url = BITBUCKET_API_BASE + pathBuilder(args || {});
        var res = await ctx.executeBoundSpec(buildGetSpec(url), ctx.tabId);
        return guard(res, slug);
      }
    };
  }

  function guarded(slug, sideEffectClass, params, reason) {
    return {
      tier: 'T1a',
      origin: BITBUCKET_ORIGIN,
      sideEffectClass: sideEffectClass,
      params: params,
      async handle(args, ctx) {
        return fallback(slug, reason);
      }
    };
  }

  var CODE_SEARCH_TERM_MAX = 1024;
  var CODE_SEARCH_ENDPOINT = '/!api/2.0/workspaces/{{workspace}}/codesearch';
  var CODE_SEARCH_HEADERS = Object.freeze({ Accept: 'application/json', 'Content-Type': 'application/json' });
  var CODE_SEARCH_CSRF = Object.freeze({ from: 'cookie', selector: 'csrftoken', header: 'X-CSRFToken' });

  function isPlainObject(value) {
    return !!value && typeof value === 'object' && !Array.isArray(value);
  }

  function listOf(value) {
    return Array.isArray(value) ? value : [];
  }

  function textOf(value) {
    return value === undefined || value === null ? '' : String(value);
  }

  function numbersOf(value) {
    return listOf(value).filter(function(n) { return typeof n === 'number' && Number.isFinite(n); });
  }

  // Builds the codesearch body, or returns null when the args cannot form a valid
  // request. The URL workspace scopes the search, so the body never carries a
  // namespace filter. Paging sends the previous response's id as request_id with
  // its next_cursor; the server rejects a cursor without request_id.
  function codeSearchBody(a) {
    var term = textOf(a.search_query).trim();
    if (!term || term.length > CODE_SEARCH_TERM_MAX) { return null; }
    var requestId = textOf(a.request_id);
    var nextCursor = textOf(a.next_cursor);
    if (nextCursor && !requestId) { return null; }
    var body = { query: { search_term: term } };
    if (a.pagelen !== undefined && a.pagelen !== null && a.pagelen !== '') {
      var size = Math.trunc(Number(a.pagelen));
      // max_results must be a JSON integer from 1 to 100; a string is rejected.
      if (Number.isFinite(size)) { body.config = { max_results: Math.min(100, Math.max(1, size)) }; }
    }
    if (nextCursor) {
      body.request_id = requestId;
      body.pagination = { next_cursor: nextCursor };
    }
    return body;
  }

  // Bitbucket's web app is Django-based, so a session-cookie POST may need the
  // csrftoken cookie echoed as X-CSRFToken. The header is only added when the
  // cookie exists.
  function codeSearchSpec(workspace, body) {
    return {
      url: BITBUCKET_ORIGIN + CODE_SEARCH_ENDPOINT.replace('{{workspace}}', encodeSegment(workspace)),
      method: 'POST',
      headers: copyOwn(CODE_SEARCH_HEADERS),
      body: JSON.stringify(body),
      query: {},
      authStrategy: 'same-origin-cookie',
      csrfSource: CODE_SEARCH_CSRF,
      origin: BITBUCKET_ORIGIN,
      extract: '@'
    };
  }

  function mapCodeSearchChunk(c) {
    c = isPlainObject(c) ? c : {};
    var range = isPlainObject(c.line_range) ? c.line_range : null;
    return {
      source_code: textOf(c.source_code),
      line_range: range ? {
        start: typeof range.start === 'number' ? range.start : null,
        end: typeof range.end === 'number' ? range.end : null
      } : null,
      matched_line_numbers: numbersOf(c.matched_line_numbers),
      matched_ranges: listOf(c.matched_ranges).filter(Array.isArray).map(numbersOf)
    };
  }

  // branch_or_tag_name and is_default_branch are omitted when unknown, and
  // language can be null; those stay null rather than guessing a value.
  function mapCodeSearchFile(f) {
    f = isPlainObject(f) ? f : {};
    return {
      path: textOf(f.path),
      name: textOf(f.name),
      language: typeof f.language === 'string' ? f.language : null,
      url: textOf(f.url),
      repository_id: textOf(f.repositoryId),
      version: textOf(f.version),
      branch_or_tag_name: typeof f.branch_or_tag_name === 'string' ? f.branch_or_tag_name : null,
      is_default_branch: typeof f.is_default_branch === 'boolean' ? f.is_default_branch : null,
      matched_chunks: listOf(f.matched_chunks).map(mapCodeSearchChunk)
    };
  }

  function mapCodeSearchRepository(r) {
    r = isPlainObject(r) ? r : {};
    return { url: textOf(r.url), host: textOf(r.host), ns: textOf(r.ns), name: textOf(r.name) };
  }

  // Maps only the response fields Bitbucket documents as stable; total_count is
  // approximate and only meaningful on the first page.
  function guardCodeSearch(result, slug) {
    if (!result || result.success !== true) { return result; }
    var data = result.data;
    if (!isPlainObject(data) || looksLikeBitbucketError(data) || !Array.isArray(data.matched_files)) {
      return fallback(slug, 'bitbucket-logged-out-or-shape-mismatch');
    }
    var pagination = isPlainObject(data.pagination) ? data.pagination : {};
    var metadata = isPlainObject(data.metadata) ? data.metadata : {};
    var mapped = copyOwn(result);
    mapped.data = {
      request_id: textOf(data.id),
      next_cursor: textOf(pagination.next_cursor),
      has_more: pagination.has_more === true,
      total_count: typeof metadata.total_count === 'number' && Number.isFinite(metadata.total_count)
        ? metadata.total_count : null,
      repositories: listOf(data.repositories).map(mapCodeSearchRepository),
      matched_files: data.matched_files.map(mapCodeSearchFile)
    };
    return mapped;
  }

  // Atlassian enforces repository permissions and the workspace in the URL.
  // Only the lexical term, page size and returned cursor pair enter the body.
  var codeSearchContract = Object.freeze({
    kind: 'bitbucket-code-search',
    endpoint: CODE_SEARCH_ENDPOINT,
    headers: CODE_SEARCH_HEADERS,
    matches: function (recipe) {
      var request = recipe.request;
      var headers = request && request.header;
      return recipe.schemaVersion === 3 && recipe.id === 'bitbucket.search_code'
        && recipe.origin === BITBUCKET_ORIGIN && recipe.endpoint === CODE_SEARCH_ENDPOINT
        && recipe.responseDecoder === 'bitbucket-code-search' && recipe.method === 'POST'
        && recipe.authStrategy === 'same-origin-cookie' && !recipe.tenantFamily
        && !recipe.sessionContext && !recipe.dashboardRead
        && JSON.stringify(recipe.emptyAsMissing) === '["request_id","next_cursor"]'
        && !!headers && Object.keys(request).length === 1 && Object.keys(headers).length === 2
        && headers.Accept === CODE_SEARCH_HEADERS.Accept && headers['Content-Type'] === CODE_SEARCH_HEADERS['Content-Type'];
    },
    bind: function (args) {
      var workspace = args.workspace;
      var body = codeSearchBody(args);
      if (typeof workspace !== 'string' || !WORKSPACE_ID.test(workspace) || !body) {
        return null;
      }
      return codeSearchSpec(workspace, body);
    },
    decode: function (result) { return guardCodeSearch(result, 'bitbucket.search_code'); }
  });

  function codeSearchHandler(slug) {
    return {
      tier: 'T1a',
      origin: BITBUCKET_ORIGIN,
      sideEffectClass: 'read',
      params: SEARCH_CODE_PARAMS,
      responseContract: codeSearchContract,
      async handle(args, ctx) {
        var a = args || {};
        var body = codeSearchBody(a);
        if (!textOf(a.workspace).trim() || !body) {
          return fallback(slug, 'bitbucket-search-code-invalid-args');
        }
        if (!ctx || typeof ctx.executeBoundSpec !== 'function') {
          return fallback(slug, 'bitbucket-execute-bound-spec-unavailable');
        }
        var res = await ctx.executeBoundSpec(codeSearchSpec(a.workspace, body), ctx.tabId);
        return guardCodeSearch(res, slug);
      }
    };
  }

  // Runs in the selected page. Bitbucket answers with a redirect to the diff between the two commits
  // of the pull request, and the target keeps the repository path and names the pull request.
  async function readPullRequestDiffInPage(request) {
    var kit = globalThis.FsbPageKit.open(request);
    var bootstrap = document.getElementById('bb-bootstrap');
    var user = bootstrap && kit.parseJson(bootstrap.getAttribute('data-current-user'));
    if (user && user.isAuthenticated === false) { return kit.failure('bitbucket-signed-out', 'RECIPE_LOGGED_OUT'); }

    var id = String(kit.args.pull_request_id);
    var repository = request.origin + '/!api/2.0/repositories/' + encodeURIComponent(kit.args.workspace)
      + '/' + encodeURIComponent(kit.args.repo_slug);
    var response = await kit.fetchText(repository + '/pullrequests/' + id + '/diff',
      { headers: { Accept: 'text/plain,*/*' }, timeoutMs: 30000 });
    if (response.status === 404 || response.status === 410) {
      return kit.failure('bitbucket-pull-request-unavailable', 'RECIPE_HTTP_NOT_FOUND');
    }
    // Bitbucket documents 555 for a diff that is too large to produce in time.
    if (response.status === 555) { return kit.failure('bitbucket-diff-too-large', 'RECIPE_RESPONSE_TOO_LARGE'); }
    if (!response.success) { return response; }
    if (!response.url.startsWith(repository + '/diff/') || new URL(response.url).searchParams.get('from_pullrequest_id') !== id) {
      return kit.failure('bitbucket-diff-mismatch');
    }
    // A pull request without changes has an empty diff.
    if (!/^text\/plain\b/i.test(response.contentType) || (response.text && !response.text.startsWith('diff --git '))) {
      return kit.failure('bitbucket-diff-shape-mismatch');
    }
    return { success: true, status: response.status, data: { diff: response.text } };
  }

  function getPullRequestDiff(args, ctx) {
    if (!WORKSPACE_ID.test(args.workspace) || !(WORKSPACE_ID.test(args.repo_slug) || /^(?!\.\.?$)[\w.-]+$/.test(args.repo_slug))
        || args.pull_request_id < 1) {
      return ctx.failure('invalid-bitbucket-pull-request', 'RECIPE_SCHEMA_INVALID');
    }
    return ctx.runInPage(readPullRequestDiffInPage, { args: args });
  }

  function repoPath(a) {
    return '/repositories/' + encodeSegment(a.workspace) + '/' + encodeSegment(a.repo_slug);
  }

  var handlers = {
    'bitbucket.approve_pull_request': guarded(
      'bitbucket.approve_pull_request', 'write', PULL_REQUEST_PARAMS,
      'unverified-bitbucket-approve-pull-request-mutation'),
    'bitbucket.create_branch': guarded(
      'bitbucket.create_branch', 'write', CREATE_BRANCH_PARAMS,
      'unverified-bitbucket-create-branch-mutation'),
    'bitbucket.create_pr_comment': guarded(
      'bitbucket.create_pr_comment', 'write', CREATE_PR_COMMENT_PARAMS,
      'unverified-bitbucket-create-pr-comment-mutation'),
    'bitbucket.create_pull_request': guarded(
      'bitbucket.create_pull_request', 'write', CREATE_PULL_REQUEST_PARAMS,
      'unverified-bitbucket-create-pull-request-mutation'),
    'bitbucket.create_repository': guarded(
      'bitbucket.create_repository', 'write', CREATE_REPOSITORY_PARAMS,
      'unverified-bitbucket-create-repository-mutation'),
    'bitbucket.decline_pull_request': guarded(
      'bitbucket.decline_pull_request', 'write', PULL_REQUEST_PARAMS,
      'unverified-bitbucket-decline-pull-request-mutation'),
    'bitbucket.delete_branch': guarded(
      'bitbucket.delete_branch', 'destructive', DELETE_BRANCH_PARAMS,
      'unverified-bitbucket-delete-branch-mutation'),
    'bitbucket.merge_pull_request': guarded(
      'bitbucket.merge_pull_request', 'write', MERGE_PULL_REQUEST_PARAMS,
      'unverified-bitbucket-merge-pull-request-mutation'),
    'bitbucket.update_pull_request': guarded(
      'bitbucket.update_pull_request', 'write', UPDATE_PULL_REQUEST_PARAMS,
      'unverified-bitbucket-update-pull-request-mutation'),

    'bitbucket.get_commit': readHandler('bitbucket.get_commit', GET_COMMIT_PARAMS, function(a) {
      return repoPath(a) + '/commit/' + encodeSegment(a.commit_hash);
    }, guardObject),
    'bitbucket.get_file_content': {
      tier: 'T1a',
      origin: BITBUCKET_ORIGIN,
      sideEffectClass: 'read',
      params: GET_FILE_CONTENT_PARAMS,
      async handle(args, ctx) {
        if (!ctx || typeof ctx.executeBoundPageRead !== 'function') {
          return fallback('bitbucket.get_file_content', 'bitbucket-page-read-primitive-unavailable');
        }
        return ctx.executeBoundPageRead({
          origin: BITBUCKET_ORIGIN, namespace: 'bitbucket', action: 'get_file_content', args: args || {}
        }, ctx.tabId);
      }
    },
    'bitbucket.get_pipeline': readHandler('bitbucket.get_pipeline', PIPELINE_PARAMS, function(a) {
      return repoPath(a) + '/pipelines/' + encodeSegment(a.pipeline_uuid);
    }, guardObject),
    'bitbucket.get_pull_request': readHandler('bitbucket.get_pull_request', PULL_REQUEST_PARAMS, function(a) {
      return repoPath(a) + '/pullrequests/' + encodeSegment(a.pull_request_id);
    }, guardObject),
    'bitbucket.get_pull_request_diff': {
      tier: 'T1a',
      origin: BITBUCKET_ORIGIN,
      sideEffectClass: 'read',
      params: PULL_REQUEST_PARAMS,
      boundRead: {
        requests: [
          { method: 'GET', origin: BITBUCKET_ORIGIN, path: '/!api/2.0/repositories/*/*/pullrequests/*/diff', redirect: 'follow' },
          { method: 'GET', origin: BITBUCKET_ORIGIN, path: '/!api/2.0/repositories/*/*/diff/**' }
        ],
        execute: getPullRequestDiff
      },
      async handle(args, ctx) {
        if (!ctx || typeof ctx.executeBoundPageRead !== 'function') {
          return fallback('bitbucket.get_pull_request_diff', 'bitbucket-page-read-primitive-unavailable');
        }
        return ctx.executeBoundPageRead({
          origin: BITBUCKET_ORIGIN, namespace: 'bitbucket', action: 'get_pull_request_diff', args: args || {}
        }, ctx.tabId);
      }
    },
    'bitbucket.get_repository': readHandler('bitbucket.get_repository', REPOSITORY_PARAMS, function(a) {
      return repoPath(a);
    }, guardObject),
    'bitbucket.get_user_profile': readHandler('bitbucket.get_user_profile', EMPTY_PARAMS, function() {
      return '/user';
    }, guardObject),
    'bitbucket.list_branches': readHandler('bitbucket.list_branches', LIST_BRANCHES_PARAMS, function(a) {
      return repoPath(a) + '/refs/branches' + buildQuery([
        ['page', a.page], ['pagelen', a.pagelen], ['q', a.query]
      ]);
    }, guardPage),
    'bitbucket.list_commits': readHandler('bitbucket.list_commits', LIST_COMMITS_PARAMS, function(a) {
      return repoPath(a) + '/commits' + buildQuery([
        ['page', a.page], ['pagelen', a.pagelen], ['include', a.branch]
      ]);
    }, guardPage),
    'bitbucket.list_pipeline_steps': readHandler('bitbucket.list_pipeline_steps', LIST_PIPELINE_STEPS_PARAMS, function(a) {
      return repoPath(a) + '/pipelines/' + encodeSegment(a.pipeline_uuid) + '/steps/' + buildQuery([
        ['page', a.page], ['pagelen', a.pagelen]
      ]);
    }, guardPage),
    'bitbucket.list_pipelines': readHandler('bitbucket.list_pipelines', LIST_PIPELINES_PARAMS, function(a) {
      return repoPath(a) + '/pipelines/' + buildQuery([
        ['page', a.page], ['pagelen', a.pagelen], ['sort', a.sort]
      ]);
    }, guardPage),
    'bitbucket.list_pr_comments': readHandler('bitbucket.list_pr_comments', LIST_PR_COMMENTS_PARAMS, function(a) {
      return repoPath(a) + '/pullrequests/' + encodeSegment(a.pull_request_id) + '/comments' + buildQuery([
        ['page', a.page], ['pagelen', a.pagelen]
      ]);
    }, guardPage),
    'bitbucket.list_pull_requests': readHandler('bitbucket.list_pull_requests', LIST_PULL_REQUESTS_PARAMS, function(a) {
      return repoPath(a) + '/pullrequests' + buildQuery([
        ['state', a.state], ['page', a.page], ['pagelen', a.pagelen]
      ]);
    }, guardPage),
    'bitbucket.list_repositories': readHandler('bitbucket.list_repositories', LIST_REPOSITORIES_PARAMS, function(a) {
      return '/repositories/' + encodeSegment(a.workspace) + buildQuery([
        ['page', a.page], ['pagelen', a.pagelen], ['q', a.query]
      ]);
    }, guardPage),
    'bitbucket.list_tags': readHandler('bitbucket.list_tags', schema(withPaging({
      workspace: WORKSPACE,
      repo_slug: REPO_SLUG
    }), ['workspace', 'repo_slug']), function(a) {
      return repoPath(a) + '/refs/tags' + buildQuery([
        ['page', a.page], ['pagelen', a.pagelen]
      ]);
    }, guardPage),
    'bitbucket.list_workspace_members': readHandler('bitbucket.list_workspace_members', WORKSPACE_PARAMS, function(a) {
      return '/workspaces/' + encodeSegment(a.workspace) + '/members' + buildQuery([
        ['page', a.page], ['pagelen', a.pagelen]
      ]);
    }, guardPage),
    // The cross-workspace /workspaces listing is retired; /user/workspaces lists
    // the workspaces the signed-in user can access.
    'bitbucket.list_workspaces': readHandler('bitbucket.list_workspaces', LIST_WORKSPACES_PARAMS, function(a) {
      return '/user/workspaces' + buildQuery([
        ['page', a.page], ['pagelen', a.pagelen]
      ]);
    }, guardWorkspaceAccess),
    // The old GET code-search route is retired; POST /codesearch replaces it.
    'bitbucket.search_code': codeSearchHandler('bitbucket.search_code')
  };

  if (typeof FsbCapabilityCatalog !== 'undefined' && FsbCapabilityCatalog
      && typeof FsbCapabilityCatalog.registerHandler === 'function') {
    for (var slug in handlers) {
      if (Object.prototype.hasOwnProperty.call(handlers, slug)) {
        FsbCapabilityCatalog.registerHandler(slug, {
          tier: 'T1a',
          handler: handlers[slug],
          origin: handlers[slug].origin,
          params: handlers[slug].params,
          descriptor: {
            slug: slug,
            service: BITBUCKET_SERVICE,
            sideEffectClass: handlers[slug].sideEffectClass,
            params: handlers[slug].params
          }
        });
      }
    }
  }

  global.FsbHandlerBitbucket = handlers;
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = handlers;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this);
