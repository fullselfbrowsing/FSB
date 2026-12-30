'use strict';

const assert = require('node:assert/strict');
const { test } = require('node:test');
const { createBoundReadPage } = require('../helpers/bound-read-harness.js');

const slug = 'github.issues.list';
const formToken = 'fixture-authenticity-token';

const account = login => `<meta name="user-login" content="${login}">`;
const row = {
  author_name: 'ada-fixture', author_avatar_url: 'https://avatars.githubusercontent.com/u/1?s=48&v=4', id: '9001',
  issue: { issue: { pull_request_id: null } },
  repo: { repository: { id: 1, name: 'engine.js', owner_id: 2, owner_login: 'fixture-org', updated_at: '2026-12-20T08:00:00.000Z', has_issues: true } },
  labels: ['bug', 'R&amp;D'], num_comments: 3, number: 42, state: 'open', state_reason: null,
  hl_title: '<em>Escape</em> &quot;&lt;host&gt;&quot; &amp; keep it', hl_text: 'Private body text',
  created: '2026-12-18T02:52:48.000Z', reviewable_state: null, merged: null
};
const route = {
  header_redesign_enabled: false, results: [row], type: 'issues', page: 1, page_count: 1, elapsed_millis: 20, errors: [],
  result_count: 1, facets: [], protected_org_logins: [], topics: null, query_id: '', logged_in: true, metadata: null,
  warn_limited_results: false
};

// The document GitHub returns for /search. Like GitHub, it writes <, > and & in the JSON as \u escapes.
function searchPage(found, login = 'Octo-Fixture') {
  const json = JSON.stringify({ payload: { blackbirdSearchRoute: found }, title: 'Issue search results' })
    .replace(/[<>&]/g, char => '\\u00' + char.charCodeAt(0).toString(16));
  return { text: '<html><head>' + account(login) + '</head><body><input name="authenticity_token" value="' + formToken + '">' +
    '<react-app app-name="blackbird-search"><script type="application/json" data-target="react-app.embeddedData">' + json +
    '</script></react-app></body></html>' };
}

const open = (respond, html = account('Octo-Fixture')) => createBoundReadPage({
  app: 'github', url: 'https://github.com/fixture-org/engine.js', secrets: [formToken], respond,
  html: html + '<input name="authenticity_token" value="' + formToken + '">'
});
const searchOf = request => new URL(request.url).searchParams.get('q');

// The filters on GitHub's documentation pages for issue searches and for sorting. "assignee" is tested on its own.
const filterNames = ['archived', 'author', 'base', 'category', 'closed', 'commenter', 'comments', 'created', 'draft', 'has', 'head',
  'in', 'interactions', 'involves', 'is', 'label', 'language', 'linked', 'mentions', 'merged', 'milestone', 'no', 'org', 'project',
  'reactions', 'reason', 'repo', 'review', 'review-involves', 'review-requested', 'reviewed-by', 'sort', 'state', 'status', 'team',
  'team-review-requested', 'team-review-requested-user', 'type', 'updated', 'user', 'user-review-requested'];

test('the default read lists the open issues assigned to the account in the tab', async () => {
  const page = open(() => searchPage(route));
  const { result, requests } = await page.checkGuards(slug);
  assert.equal(requests.length, 1);
  const { url, method, body, headers, credentials } = requests[0];
  assert.deepEqual({ url, method, body, headers, credentials }, {
    url: 'https://github.com/search?type=issues&q=is%3Aissue%20assignee%3AOcto-Fixture%20is%3Aopen&p=1',
    method: 'GET', body: null, headers: { Accept: 'text/html', 'X-Requested-With': 'XMLHttpRequest' }, credentials: 'include'
  });
  assert.deepEqual(result.data, {
    issues: [{
      number: 42, title: 'Escape "<host>" & keep it', state: 'open', repository: 'fixture-org/engine.js',
      html_url: 'https://github.com/fixture-org/engine.js/issues/42', user_login: 'ada-fixture', labels: ['bug', 'R&D'],
      comments: 3, created_at: '2026-12-18T02:52:48.000Z'
    }],
    total_count: 1, incomplete: false, query: 'is:issue assignee:Octo-Fixture is:open'
  });
});

test('a query narrows the assigned issues and replaces the open filter', async () => {
  const page = open(() => searchPage({ ...route, results: [], result_count: 0 }));
  for (const query of ['is:closed label:"good first issue" repo:fixture-org/engine.js', 'Assignee:@me is:open',
    'assignee:octo-fixture assignee-picker crash', '-is:pr order for (host)', 'is:private', 'type:Proposal',
    'crash OR hang label:bug', '(crash OR hang) NOT flaky label:bug', 'crash AND NOT hang', 'label:bug NOT crash',
    'crash OR hang OR panic', 'label:bug (crash OR hang) -label:docs', 'crash AND (hang NOT flaky)', 'main() (host) --web',
    '"crash OR" label:"bug OR (docs)"', 'web ( NOT crash )', '(crash) AND (web)', 'web\nNOT\ncrash', '"(NOT crash)" (ORDER)',
    'TypeError: crash', '"label:" crash', 'crash OR https://fixture.example/log', 'a OR b OR c OR d OR e OR f',
    'read:org', 'std::vector NOT crash label:bug', 'crash NOT "read:org"', '404 OR 500', 'crash NOT 5xx', 'NOT "error 404" 502',
    '(crash OR hang) assignee:@me', ...filterNames.map(name => '(crash OR hang) ' + name + ':fixture'),
    Array(20).fill('-label:fixture-label').join(' ') + ' crash', 'label:bug ' + 'x'.repeat(256)]) {
    const { result, requests } = await page.invoke(slug, { query: ' ' + query + ' ' });
    assert.equal(searchOf(requests[0]), 'is:issue assignee:Octo-Fixture ' + query);
    assert.deepEqual(result.data, { issues: [], total_count: 0, incomplete: false, query: searchOf(requests[0]) });
  }
});

test('a query that GitHub would answer with a wrong list is refused before any request', async () => {
  const page = open(() => searchPage(route));
  const refused = {
    'github-query-too-long': ['x'.repeat(257), 'read:' + 'x'.repeat(252)],
    'github-query-unsupported': [
      // Another person's issues, or pull requests.
      'assignee:ben-fixture', 'label:bug -assignee:octo-fixture', '(ASSIGNEE:"ben-fixture")', 'assignee:(ben-fixture)', 'no:assignee',
      'is:pr is:open', 'type:pr', 'is:pull-request',
      // A filter in a group or beside an operator.
      '(label:bug OR label:enhancement)', '(label:bug)AND(label:docs)', 'crash (is:open label:docs)', 'label:(bug OR enhancement)',
      'label:(bug)', 'NOT label:bug', 'crash NOT -label:"good first issue"', 'label:bug OR crash', 'crash AND label:bug',
      // An operator without a word, or too many operators.
      'OR crash', 'crash NOT', 'crash OR AND hang', 'NOT NOT crash', 'a OR b OR c OR d OR e OR f OR g',
      // An operator that touches a parenthesis or a quotation mark.
      'web (NOT crash)', '(NOT crash) web', 'web AND (NOT crash)', '(crash)AND(web)', 'crash OR(web)', '(crash OR hang)NOT web',
      'crash (web AND)', 'crash OR NOT"web"', '"crash"OR "web"',
      // A filter name without its value.
      'Label: "bug"', 'crash state:', '-label: bug', 'assignee: octo-fixture', ...filterNames.map(name => name + ': fixture'),
      // A word with a colon that is no filter today: GitHub searches for it as text.
      '-read:org', 'crash -std::vector', '-localhost:3000', '(crash OR hang) read:org', '(crash OR hang) localhost:3000',
      'read:org crash OR hang', 'crash OR hang read:org', 'crash OR read:org', 'NOT read:org', '(read:org) crash',
      // An exclusion that GitHub documents as not working.
      'crash NOT 404', 'NOT 500', '(crash OR hang) NOT 2026-12-28', 'NOT 2026-12-28T10:00:00Z crash', 'crash AND NOT "404"', '-no:label',
      // An exclusion that GitHub drops.
      '-crash', 'crash -"hang"', 'crash OR -hang', '-(crash OR hang)', 'NOT (crash OR hang)', 'NOT (crash hang)',
      // OR together with other words.
      '(crash OR hang) AND (docs OR web)', '(crash OR hang) (docs OR web)', '(crash OR hang) web', 'web AND (crash OR hang)',
      'crash OR hang web', 'crash AND hang OR web', 'crash OR (hang AND web)', 'crash OR (hang NOT web)', 'crash OR NOT hang'
    ]
  };
  for (const [reason, query] of Object.entries(refused).flatMap(([key, queries]) => queries.map(query => [key, query]))) {
    const { result, requests } = await page.invoke(slug, { query });
    assert.deepEqual([result.code, result.reason, requests.length], ['RECIPE_SCHEMA_INVALID', reason, 0], query);
  }
  for (const [args, tier] of [{ query: '' }, { query: 7 }, { page: 2 }].flatMap(args => [[args, 'T1b'], [args, 'T1a']])) {
    const { result, requests } = await page.run(slug, args, { tier });
    assert.equal(result.code, 'RECIPE_SCHEMA_INVALID');
    assert.deepEqual(requests, []);
  }
});

test('the read reports a list that GitHub cut short', async () => {
  for (const partial of [{ result_count: 25, page_count: 3 }, { protected_org_logins: ['sso-fixture'] }, { warn_limited_results: true }]) {
    const { result } = await open(() => searchPage({ ...route, ...partial })).invoke(slug);
    assert.equal(result.data.incomplete, true, JSON.stringify(partial));
    assert.equal(result.data.total_count, partial.result_count || 1);
    assert.equal(result.data.issues.length, 1);
  }
});

test('the read needs one signed-in account, shown by the tab and named in the answer', async () => {
  for (const [html, code, reason] of [[account(''), 'RECIPE_LOGGED_OUT', 'github-signed-out'],
    ['<main></main>', 'RECIPE_DOM_FALLBACK_PENDING', 'github-account-unknown']]) {
    const { result, requests } = await open(() => searchPage(route), html).invoke(slug);
    assert.deepEqual([result.code, result.reason, requests.length], [code, reason, 0]);
  }
  for (const [login, code, reason] of [['', 'RECIPE_LOGGED_OUT', 'github-signed-out'],
    ['ben-fixture', 'RECIPE_DOM_FALLBACK_PENDING', 'github-account-mismatch']]) {
    const { result } = await open(() => searchPage(route, login)).invoke(slug);
    assert.deepEqual([result.code, result.reason, result.data], [code, reason, undefined]);
  }
});

test('an unexpected answer is a failure, not an empty or partial list', async () => {
  const withRow = change => ({ ...route, result_count: 2, results: [row, { ...row, ...change }] });
  for (const found of [undefined, { ...route, type: 'repositories' }, { ...route, page: 2 }, { ...route, results: undefined },
    { ...route, result_count: undefined }, { ...route, errors: undefined }, withRow({ issue: { issue: { pull_request_id: 5 } } }),
    withRow({ issue: undefined }), withRow({ repo: {} }), withRow({ number: null }), withRow({ hl_title: null }),
    withRow({ state: undefined }), withRow({ labels: null })]) {
    const { result } = await open(() => searchPage(found)).invoke(slug);
    assert.deepEqual([result.reason, result.data], ['github-search-response', undefined], JSON.stringify(found));
  }
  const failed = await open(() => searchPage({ ...route, errors: ['fixture'] })).invoke(slug);
  assert.deepEqual([failed.result.reason, failed.result.data], ['github-search-error', undefined]);
  const shell = await open(() => ({ text: '<html>' + account('Octo-Fixture') + '</html>' })).invoke(slug);
  assert.equal(shell.result.reason, 'github-search-response');
});
