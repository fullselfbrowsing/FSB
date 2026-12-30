(function (global) {
  'use strict';

  /**
   * GitHub issue heads for the signed-in github.com tab.
   *
   * github.issues.list reads GitHub's own issue search page. github.issues.create stays
   * closed until GitHub's web mutation has been recorded, so that a placeholder request can
   * never report an issue that was not created. github.notifications is a separate recipe.
   */

  var GITHUB_ORIGIN = 'https://github.com';
  var ISSUES_LIST_PARAMS = {
    type: 'object',
    properties: {
      query: { type: 'string', minLength: 1 }
    },
    additionalProperties: false
  };
  var ISSUES_CREATE_PARAMS = {
    type: 'object',
    properties: {
      repositoryId: { type: 'string', minLength: 1 },
      title: { type: 'string', minLength: 1 },
      body: { type: 'string' }
    },
    required: ['repositoryId', 'title'],
    additionalProperties: false
  };

  function typedRecipeError(code, extra) {
    var out = { success: false, code: code, errorCode: code, error: code };
    if (extra) {
      for (var k in extra) {
        if (Object.prototype.hasOwnProperty.call(extra, k)) { out[k] = extra[k]; }
      }
    }
    return out;
  }

  // Runs in the page. The search document names the account it was rendered for and embeds the
  // results, so one response settles both.
  async function listAssignedIssuesInPage(request) {
    var kit = globalThis.FsbPageKit.open(request);

    function accountOf(doc) {
      var meta = doc.querySelector('meta[name="user-login"]');
      return meta && meta.getAttribute('content');
    }

    // Titles and labels arrive as HTML, with <em> around the matched words.
    function plainText(html) {
      return new DOMParser().parseFromString(html, 'text/html').body.textContent;
    }

    var login = accountOf(document);
    if (login === null) { return kit.failure('github-account-unknown'); }
    if (!login) { return kit.failure('github-signed-out', 'RECIPE_LOGGED_OUT'); }

    // GitHub answers many searches with a wrong list and no error. A second or negated assignee widens
    // the search to other people, and is:pr replaces is:issue. The hyphen in -word has no effect.
    // Nothing matches when a filter stands in parentheses or beside OR, AND or NOT, when parentheses
    // follow a filter name, when an operator has no word to act on, or when there are more than five
    // operators. A filter name with a space after its colon matches nothing either, or is ignored.
    // GitHub documents that a hyphen before no: does not work, nor does NOT before a number or a date,
    // such as 404 or 2026-12-28T10:00Z.
    var query = (kit.args.query || '').trim();
    var ownFilters = ['assignee:@me', 'assignee:' + login.toLowerCase()];
    var words = query.match(/(?:[a-z-]+:|-)?\(|\)|(?:"[^"]*"|[^\s()])+/gi) || [];
    var operators = { OR: '|', AND: '&', NOT: '!' };
    // An operator needs a space on both sides. GitHub reads the NOT of (NOT word) as a plain word, but
    // the NOT of NOT"word" as an operator, which the signs below would miss.
    var touching = /(?:^|[\s"()])(?:OR|AND|NOT)["()]|["()](?:OR|AND|NOT)(?:$|[\s"()])/.test(query.replace(/"[^"]*"/g, '"'));
    var filterName = new RegExp('^-?(?:archived|assignee|author|base|category|closed|commenter|comments|created|draft|has|head|in'
      + '|interactions|involves|is|label|language|linked|mentions|merged|milestone|no|org|project|reactions|reason|repo|review'
      + '|review-involves|review-requested|reviewed-by|sort|state|status|team|team-review-requested|team-review-requested-user'
      + '|type|updated|user|user-review-requested):', 'i');
    var depth = 0;
    // One sign per word: f is a filter, u may be one, w is text, x is a word that GitHub would misread.
    // GitHub reads any other name:value as text, so -read:org finds read:org. It may add filters, so u
    // passes only where a filter and a word both narrow the search.
    var shape = words.map(function (word, index) {
      var filter = word.toLowerCase();
      var name = (filterName.exec(word) || [''])[0];
      if (word === '(') { depth += 1; }
      if (word === ')') { depth -= 1; }
      if (/^(?:[()]|OR|AND|NOT)$/.test(word)) { return operators[word] || word; }
      if (/\($/.test(word) || name === word || /^(?:is|type):"?(?:pr|pull|pull-request)"?$/.test(filter)
          || (/assignee:|no:assignee|^-no:/.test(filter) && !ownFilters.includes(filter)) || (!name && /^-[^-]/.test(word))
          || (words[index - 1] === 'NOT' && /^[^\p{L}]*\d(?:[^\p{L}]|[TZ])*$/u.test(word))) { return 'x'; }
      if (name || /^[a-z-]+:(?!\/\/)./i.test(word)) { return depth > 0 ? 'x' : name ? 'f' : 'u'; }
      return 'w';
    }).join('');
    // GitHub ignores parentheses around text. That changes nothing while every word narrows the search,
    // except after NOT. OR works only when it joins all words, or a group followed by NOT words.
    var narrows = /^(?:[fu]|!?w(?:&!?w)*)*$/.test(shape.replace(/[()]/g, '')) && !/![()]/.test(shape);
    var widens = /^f*(?:w(?:\|w)+f*|\(w(?:\|w)+\)(?:f|!w)*)$/.test(shape);
    var unsupported = touching || !(narrows || widens) || shape.split(/[|&!]/).length > 6;
    if (unsupported) { return kit.failure('github-query-unsupported', 'RECIPE_SCHEMA_INVALID'); }
    // GitHub limits the text to 256 characters and does not count filters. Longer text matches nothing.
    var text = words.filter(function (word) { return !filterName.test(word); }).join(' ');
    if (text.length > 256) { return kit.failure('github-query-too-long', 'RECIPE_SCHEMA_INVALID'); }
    var search = 'is:issue assignee:' + login + ' ' + (query || 'is:open');

    // Without X-Requested-With, GitHub can send a signed-in page that loads its data later.
    var response = await kit.fetchText('/search?type=issues&q=' + encodeURIComponent(search) + '&p=1',
      { headers: { Accept: 'text/html', 'X-Requested-With': 'XMLHttpRequest' } });
    if (!response.success) { return response; }
    var doc = new DOMParser().parseFromString(response.text, 'text/html');
    var answeredFor = accountOf(doc);
    if (answeredFor === '') { return kit.failure('github-signed-out', 'RECIPE_LOGGED_OUT'); }
    if (answeredFor !== login) { return kit.failure('github-account-mismatch'); }

    var script = doc.querySelector('script[data-target="react-app.embeddedData"]');
    var embedded = script && kit.parseJson(script.textContent);
    var found = embedded?.payload?.blackbirdSearchRoute;
    if (!kit.isObject(found) || found.type !== 'issues' || found.page !== 1 || !Number.isInteger(found.result_count)
        || !Array.isArray(found.errors) || !Array.isArray(found.results)) {
      return kit.failure('github-search-response');
    }
    if (found.errors.length) { return kit.failure('github-search-error'); }

    var issues = [];
    for (var row of found.results) {
      var repository = row?.repo?.repository;
      if (row?.issue?.issue?.pull_request_id !== null || !Number.isInteger(row.number) || !repository?.owner_login
          || !repository.name || typeof row.hl_title !== 'string' || typeof row.state !== 'string' || !Array.isArray(row.labels)) {
        return kit.failure('github-search-response');
      }
      var fullName = repository.owner_login + '/' + repository.name;
      issues.push({
        number: row.number,
        title: plainText(row.hl_title),
        state: row.state,
        repository: fullName,
        html_url: request.origin + '/' + fullName + '/issues/' + row.number,
        user_login: row.author_name,
        labels: row.labels.map(plainText),
        comments: row.num_comments,
        created_at: row.created
      });
    }
    return {
      success: true,
      status: response.status,
      data: {
        issues: issues,
        total_count: found.result_count,
        // One page holds ten results. The other two fields say that GitHub may have left some out.
        incomplete: found.result_count > issues.length || found.protected_org_logins?.length > 0
          || found.warn_limited_results === true,
        query: search
      }
    };
  }

  var handlers = {
    // ---- github.issues.list (read) -----------------------------------------
    'github.issues.list': {
      tier: 'T1a',
      origin: GITHUB_ORIGIN,
      sideEffectClass: 'read',
      params: ISSUES_LIST_PARAMS,
      boundRead: {
        requests: [{ method: 'GET', origin: GITHUB_ORIGIN, path: '/search', query: { type: ['issues'], p: ['1'] } }],
        execute: function (args, ctx) { return ctx.runInPage(listAssignedIssuesInPage, { args: args }); }
      },
      handle: function (args, ctx) {
        return ctx.executeBoundPageRead({ origin: ctx.origin, namespace: 'github', action: 'issues.list', args: args || {} }, ctx.tabId);
      }
    },

    // ---- github.issues.create (write) --------------------------------------
    // The write slug remains discoverable, but the current endpoint/body were only
    // assumed. Fail closed so the model uses DOM tools instead of stamping success for
    // a placeholder mutation.
    'github.issues.create': {
      tier: 'T1a',
      origin: GITHUB_ORIGIN,
      sideEffectClass: 'write',
      params: ISSUES_CREATE_PARAMS,
      async handle(args, ctx) {
        return typedRecipeError('RECIPE_DOM_FALLBACK_PENDING', {
          slug: 'github.issues.create',
          reason: 'unverified-github-create-mutation',
          fellBackToDom: true
        });
      }
    }
  };

  // ---- Self-registration into the catalog (shipped SW path) ----------------
  // A T1a head handler registers its slug -> entry into FsbCapabilityCatalog at load,
  // AFTER the catalog module loads (background.js importScripts order). typeof-guarded
  // so the module loads cleanly under the Node test harness (the catalog global may be
  // absent there -> the test require()s the slug-keyed object directly).
  if (typeof FsbCapabilityCatalog !== 'undefined' && FsbCapabilityCatalog
      && typeof FsbCapabilityCatalog.registerHandler === 'function') {
    for (var slug in handlers) {
      if (Object.prototype.hasOwnProperty.call(handlers, slug)) {
        FsbCapabilityCatalog.registerHandler(slug, {
          tier: 'T1a',
          handler: handlers[slug],
          origin: handlers[slug].origin,
          params: handlers[slug].params,
          descriptor: { slug: slug, service: 'github.com', sideEffectClass: handlers[slug].sideEffectClass, params: handlers[slug].params }
        });
      }
    }
  }

  global.FsbHandlerGithub = handlers;   // SW importScripts consumer reads this global
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = handlers;          // Node tests require() this
  }
})(typeof globalThis !== 'undefined' ? globalThis : this);
