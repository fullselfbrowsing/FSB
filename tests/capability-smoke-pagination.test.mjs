import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { test } from 'node:test';
import vm from 'node:vm';
import { bitbucketPaginationCase, paginationCase, runInWorker } from '../scripts/capability-smoke.mjs';

const workspace = '1234567890123456789';
const asana = paginationCase('--asana-pilot', workspace);
const jira = paginationCase('--jira-pilot', 'https://example.atlassian.net');
const cursor = 'opaque-cursor+/=';

async function simulateWorker(entry, pages, { url = entry.url + '/test', sideEffectClass = 'read' } = {}) {
  const calls = [];
  const removed = [];
  const tabId = 19;
  const worker = vm.runInNewContext('(' + runInWorker.toString() + ')', {
    URL,
    FsbRecipeIndex: {
      descriptors: [{ slug: entry.slug, service: new URL(entry.url).hostname, sideEffectClass }]
    },
    chrome: {
      tabs: {
        get: async id => {
          assert.equal(id, tabId);
          return { id, url, status: 'complete' };
        },
        remove: async id => { removed.push(id); }
      }
    },
    mcpBridgeClient: {
      _handleCapabilitiesInvoke: async request => {
        calls.push(structuredClone(request));
        return pages[calls.length - 1];
      }
    }
  });
  return { verdict: structuredClone(await worker(entry, Date.now() + 1000, tabId)), calls, removed };
}

function asanaPage(gid, nextCursor = null, extras = {}) {
  return { success: true, tier: 'T1b', data: { data: [{ gid, name: 'private record' }] }, nextCursor, ...extras };
}

test('the Asana option pins the app origin and accepts a bounded numeric workspace GID', () => {
  assert.equal(asana.url, 'https://app.asana.com');
  assert.equal(asana.slug, 'asana.list_projects');
  assert.deepEqual(asana.params, { workspace_gid: workspace, limit: 1 });
  assert.deepEqual(asana.expect.path, ['data']);
  for (const value of [undefined, 42, '', 'not-a-gid', ' 42', '42.0', '4e2', '1'.repeat(33), '42/other']) {
    assert.equal(paginationCase('--asana-pilot', value), null);
  }
});

test('Asana passes the opaque cursor as the second offset and emits only a verdict', async () => {
  const { verdict, calls, removed } = await simulateWorker(asana, [asanaPage('100', cursor), asanaPage('200')]);
  assert.deepEqual(verdict, { tier: 'T1b', outcome: 'pass' });
  assert.deepEqual(calls, [
    { slug: 'asana.list_projects', params: { workspace_gid: workspace, limit: 1 }, tab_id: 19, origin: asana.url },
    { slug: 'asana.list_projects', params: { workspace_gid: workspace, limit: 1, offset: cursor }, tab_id: 19, origin: asana.url }
  ]);
  assert.deepEqual(removed, [19]);
  assert.doesNotMatch(JSON.stringify(verdict), /private|123456789|opaque|100|200/);
});

test('the pagination gate rejects a duplicate GID or a legacy result on either page', async () => {
  const cases = [
    [[asanaPage('100', cursor), asanaPage('100')], 'unexpected-page-result', 2],
    [[asanaPage('100', cursor, { tier: 'T1a' })], 'unexpected-route', 1],
    [[asanaPage('100', cursor), asanaPage('200', null, { tier: 'T1a' })], 'unexpected-route', 2],
    [[asanaPage('100')], 'second-page-unavailable', 1],
    [[asanaPage('100', cursor), asanaPage('')], 'unexpected-page-result', 2]
  ];
  for (const [pages, outcome, calls] of cases) {
    const actual = await simulateWorker(asana, pages);
    assert.equal(actual.verdict.outcome, outcome);
    assert.equal(actual.calls.length, calls);
  }
});

test('the Asana runner does not invoke on another active origin, a write, or an expired session', async () => {
  const redirected = await simulateWorker(asana, [], { url: 'https://different.test' });
  assert.equal(redirected.verdict.outcome, 'origin-mismatch');
  assert.equal(redirected.calls.length, 0);
  const write = await simulateWorker(asana, [], { sideEffectClass: 'write' });
  assert.equal(write.verdict.outcome, 'read-policy-blocked');
  assert.equal(write.calls.length, 0);
  const loggedOut = await simulateWorker(asana, [{ success: false, code: 'RECIPE_LOGGED_OUT' }]);
  assert.equal(loggedOut.verdict.outcome, 'login-required');
  assert.equal(loggedOut.calls.length, 1);
});

test('Jira continues to send the cursor as next_page_token and honors is_last', async () => {
  assert.equal(jira.url, 'https://example.atlassian.net');
  const record = (key, nextCursor, is_last) => ({
    success: true, tier: 'T1b', data: { issues: [{ key }], is_last }, nextCursor
  });
  const completed = await simulateWorker(jira, [record('DEMO-1', cursor, false), record('DEMO-2', null, true)]);
  assert.deepEqual(completed.verdict, { tier: 'T1b', outcome: 'pass' });
  assert.deepEqual(completed.calls[1].params, { ...jira.params, next_page_token: cursor });
  const last = await simulateWorker(jira, [record('DEMO-1', cursor, true)]);
  assert.equal(last.verdict.outcome, 'second-page-unavailable');
  assert.equal(last.calls.length, 1);
});

test('Bitbucket preserves the query and sends both pagination values for a distinct second file', async () => {
  const params = { workspace: 'fixture-team', search_query: 'private query' };
  const entry = bitbucketPaginationCase(params);
  assert.equal(entry.url, 'https://bitbucket.org');
  assert.equal(bitbucketPaginationCase({ ...params, workspace: 'evil.example/team' }), null);
  assert.equal(bitbucketPaginationCase({ ...params, next_cursor: cursor }), null);
  const row = (path, fields) => ({
    success: true, tier: 'T1a', data: { matched_files: [{ path }], ...fields }
  });
  const first = row('fixtures/one.js', { next_cursor: cursor, request_id: 'fixture-request', has_more: true });
  const second = row('fixtures/two.js', { has_more: false });
  const completed = await simulateWorker(entry, [first, second]);
  assert.deepEqual(completed.verdict, { tier: 'T1a', outcome: 'pass' });
  assert.deepEqual(completed.calls[1].params, {
    ...params, pagelen: 1, request_id: 'fixture-request', next_cursor: cursor
  });
  assert.doesNotMatch(JSON.stringify(completed.verdict), /fixture|private|opaque/);
  const missingPair = await simulateWorker(entry, [row('fixtures/one.js', { next_cursor: cursor, has_more: true })]);
  assert.equal(missingPair.verdict.outcome, 'second-page-unavailable');
  assert.equal(missingPair.calls.length, 1);
});

test('the CLI rejects a noninteractive Asana run without printing its workspace argument', () => {
  const result = spawnSync(process.execPath, [
    'scripts/capability-smoke.mjs', 'unused.zip', '--asana-pilot', workspace
  ], { encoding: 'utf8' });
  assert.equal(result.status, 2);
  assert.equal(result.stdout, '');
  assert.match(result.stderr, /requires an interactive terminal/);
  assert.doesNotMatch(result.stderr, new RegExp(workspace));
});
