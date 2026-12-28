'use strict';

const assert = require('node:assert/strict');
const { test } = require('node:test');
const { createBoundReadPage } = require('../helpers/bound-read-harness.js');

const origin = 'https://bitbucket.org';
const DIFF = 'bitbucket.get_pull_request_diff';
const args = { workspace: 'fixture-team', repo_slug: 'fixture.repo', pull_request_id: 615 };
const api = '/!api/2.0/repositories/fixture-team/fixture.repo';
const target = '/diff/fixture-team/fixture.repo:13fada9ab078%0D9c5c85803bfb?from_pullrequest_id=615&topic=true';
const diff = 'diff --git a/settings.json b/settings.json\nindex b0e7fee..f702665 100644\n--- a/settings.json\n+++ b/settings.json\n'
  + '@@ -1 +1 @@\n-{ "name": "caf\u00e9" }\n+{ "name": "<b>tea</b>" }\n';
const plain = { 'Content-Type': 'text/plain' };
const csrf = 'fixture-csrf-value';

// The attribute follows the page head that Bitbucket serves on each of its app pages.
const head = user => '<head><meta id="bb-bootstrap" data-current-user="'
  + JSON.stringify(user).replace(/"/g, '&quot;') + '"></head><main></main>';
const signedIn = head({ username: 'fixture-user', uuid: '{00000000-0000-4000-8000-000000000001}', isAuthenticated: true });
const signedOut = head({ isAuthenticated: false, isKbdShortcutsEnabled: true, isSshEnabled: false });
const pageFor = (respond, html = signedIn) => createBoundReadPage({
  app: 'bitbucket', url: origin + '/fixture-team/workspace/overview/', html, cookies: 'csrftoken=' + csrf, secrets: [csrf], respond
});
const redirected = (fixture = {}) => ({ text: diff, headers: plain, finalUrl: origin + api + target, redirected: true, ...fixture });

async function refuses(fixture, expected) {
  const { result } = await pageFor(() => fixture).invoke(DIFF, args);
  assert.equal(result.success, false);
  assert.equal(result.data, undefined);
  for (const [key, value] of Object.entries(expected)) assert.equal(result[key], value, JSON.stringify(expected));
}

test('Bitbucket returns the diff that the pull request redirects to', async () => {
  const { result, requests } = await pageFor(() => redirected()).checkGuards(DIFF, args);
  assert.deepEqual(result, { success: true, status: 200, data: { diff }, tier: 'T1b' });
  assert.deepEqual(requests, [{ source: 'page', url: origin + api + '/pullrequests/615/diff', method: 'GET',
    headers: { Accept: 'text/plain,*/*' }, body: null, credentials: 'same-origin', mode: 'cors', redirect: 'follow' }]);

  const empty = await pageFor(() => redirected({ text: '' })).invoke(DIFF, args);
  assert.deepEqual(empty.result.data, { diff: '' });
  // A page without the account element leaves the decision to the API.
  const bare = await pageFor(() => redirected(), '<main></main>').invoke(DIFF, args);
  assert.equal(bare.result.success, true);
});

test('Bitbucket accepts a workspace and a repository by UUID', async () => {
  const uuid = '{47b154f6-a82d-4e03-99ce-44fb75b4827c}';
  const path = '/!api/2.0/repositories/' + encodeURIComponent(uuid) + '/' + encodeURIComponent(uuid);
  const { result, requests } = await pageFor(() => redirected({ finalUrl: origin + path + target }))
    .invoke(DIFF, { ...args, workspace: uuid, repo_slug: uuid });
  assert.equal(result.data.diff, diff);
  assert.deepEqual(requests.map(request => request.url), [origin + path + '/pullrequests/615/diff']);
});

test('Bitbucket sends nothing when the page is signed out or an argument is invalid', async () => {
  const out = await pageFor(() => undefined, signedOut).invoke(DIFF, args);
  assert.equal(out.result.code, 'RECIPE_LOGGED_OUT');
  assert.equal(out.result.reason, 'bitbucket-signed-out');
  assert.deepEqual(out.requests, []);
  for (const change of [{ workspace: '..' }, { workspace: 'a/b' }, { workspace: '' }, { repo_slug: '..' }, { repo_slug: 'a/b' },
    { repo_slug: 'a%2Fb' }, { repo_slug: '' }, { pull_request_id: 0 }, { pull_request_id: -1 }]) {
    const { result, requests } = await pageFor(() => undefined).invoke(DIFF, { ...args, ...change });
    assert.equal(result.code, 'RECIPE_SCHEMA_INVALID', JSON.stringify(change));
    assert.equal(result.reason, 'invalid-bitbucket-pull-request');
    assert.deepEqual(requests, []);
  }
  // The parameter schema refuses these on both routes, so the handler does not check the type again.
  for (const id of ['615', 1.5, null, 1e16]) {
    for (const [tier, reason] of [['T1a', 'handler-params'], ['T1b', 'invoke-params']]) {
      const { result, requests } = await pageFor(() => undefined).run(DIFF, { ...args, pull_request_id: id }, { tier });
      assert.deepEqual([result.code, result.reason, requests], ['RECIPE_SCHEMA_INVALID', reason, []], tier + ' ' + id);
    }
  }
});

test('Bitbucket refuses a redirect that does not lead to the requested diff', async () => {
  for (const path of [api + target.replace('615', '616'), api + target.split('?')[0], api.replace('fixture.repo', 'other') + target,
    api + '2' + target, api + '/pullrequests/615/diff']) {
    await refuses(redirected({ finalUrl: origin + path }), { reason: 'bitbucket-diff-mismatch' });
  }
  for (const finalUrl of [origin + '/account/signin/?next=' + api, 'https://unrelated.example' + api + target, origin + api + '/pullrequests/615']) {
    await refuses(redirected({ finalUrl }), { code: 'RECIPE_LOGGED_OUT', reason: 'redirected' });
  }
});

test('Bitbucket refuses a body that is not a diff', async () => {
  const error = JSON.stringify({ type: 'error', error: { message: 'Something went wrong' } });
  for (const fixture of [{ headers: { 'Content-Type': 'text/html' } }, { headers: { 'Content-Type': 'text/html' }, text: '' },
    { text: '<html>Sign in</html>' }, { text: error }]) {
    await refuses(redirected(fixture), { reason: 'bitbucket-diff-shape-mismatch' });
  }
});

test('Bitbucket names a missing pull request and an oversized diff', async () => {
  for (const status of [404, 410]) {
    await refuses({ status, text: 'Not Found', headers: plain }, { code: 'RECIPE_HTTP_NOT_FOUND', reason: 'bitbucket-pull-request-unavailable' });
  }
  await refuses(redirected({ status: 555 }), { code: 'RECIPE_RESPONSE_TOO_LARGE', reason: 'bitbucket-diff-too-large' });
  await refuses(redirected({ text: diff + 'x'.repeat(4 * 1024 * 1024) }), { code: 'RECIPE_RESPONSE_TOO_LARGE' });
  // The API answers 500 when the source repository is gone.
  await refuses({ status: 500, json: { type: 'error' } }, { code: 'RECIPE_HTTP_5XX', status: 500 });
});
