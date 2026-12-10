'use strict';

const assert = require('node:assert/strict');
const { test } = require('node:test');
const wikipedia = require('../catalog/recipes/pilot/wikipedia.get_article_sections.json');
const jira = require('../catalog/recipes/pilot/jira.search_issues.json');
const wikipediaHandler = require('../extension/catalog/handlers/wikipedia.js')[wikipedia.id];
const jiraHandler = require('../extension/catalog/handlers/jira.js')[jira.id];
const { executeBoundSpec } = require('../extension/utils/capability-fetch.js');
const { interpretRecipe } = require('../extension/utils/capability-interpreter.js');
const { classifyRecipeBroken } = require('../extension/utils/capability-rot-detector.js');
const compiler = import('../scripts/capability-recipe-compile.mjs');

globalThis.jmespath = require('../extension/lib/jmespath.min.js');

const wikiArgs = { title: 'Walking & cycling / routes' };
const wikiResponse = {
  parse: { title: wikiArgs.title, sections: [{ index: '1', line: 'Equipment', anchor: 'Equipment' }] }
};
const jiraOrigin = 'https://sample-team.atlassian.net';
const jiraArgs = { jql: 'project = DEMO AND text ~ "a & b"' };
const jiraFirstPage = { issues: [{ key: 'DEMO-101' }], nextPageToken: 'page+2/=' };
const jiraSecondPage = { issues: [{ key: 'DEMO-102' }], isLast: true };

async function replayPair(recipe, handler, args, payload, origin = recipe.origin) {
  const tabId = 7;
  const requests = [];
  const worlds = [];
  const original = { fetch: globalThis.fetch, chrome: globalThis.chrome, location: globalThis.location };
  globalThis.location = { origin };
  globalThis.fetch = async (url, init) => {
    const { method, headers, credentials, body, redirect, mode } = init;
    requests.push({ url, method, headers, credentials, body, redirect, mode });
    const response = new Response(JSON.stringify(payload), {
      headers: { 'Content-Type': 'application/json' }
    });
    Object.defineProperty(response, 'url', { value: url });
    return response;
  };
  globalThis.chrome = {
    tabs: { get: async id => {
      assert.equal(id, tabId);
      return { id, url: origin + '/current-tab' };
    } },
    scripting: { executeScript: async ({ world, target, func, args: scriptArgs }) => {
      assert.equal(target.tabId, tabId);
      worlds.push(world);
      return [{ result: await func(...scriptArgs) }];
    } }
  };
  try {
    const legacy = await handler.handle(args, { origin, tabId, executeBoundSpec });
    const bound = interpretRecipe(recipe, args, { trustedProvenance: 'bundled', tabOrigin: origin });
    assert.equal(bound.success, true, JSON.stringify(bound));
    const migrated = await executeBoundSpec(bound.spec, tabId);

    // The v3 transport additionally pins the origin. The data sent to the
    // vendor and the existing cookie policy must otherwise match exactly.
    assert.deepEqual(worlds, ['MAIN', 'ISOLATED']);
    assert.equal(requests.length, 2);
    const [previous, current] = requests;
    assert.equal(current.mode, 'same-origin');
    assert.equal(current.credentials, 'include');
    assert.equal(new URL(current.url).origin, origin);
    assert.deepEqual(current, { ...previous, mode: 'same-origin' });

    const verdict = classifyRecipeBroken(migrated, recipe);
    assert.equal(!verdict.code, legacy.success);
    if (legacy.success) {
      assert.equal(migrated.finalUrl, legacy.finalUrl);
      assert.equal(migrated.status, legacy.status);
      assert.deepEqual(migrated.data, legacy.data);
    }
    return { legacy, migrated, request: current };
  } finally {
    for (const [name, value] of Object.entries(original)) {
      if (value === undefined) { delete globalThis[name]; }
      else { globalThis[name] = value; }
    }
  }
}

test('both checked-in pilot recipes can be reproduced from the shipped handlers', async () => {
  const { compileReadCandidate } = await compiler;
  for (const [recipe, handler] of [[wikipedia, wikipediaHandler], [jira, jiraHandler]]) {
    const { expectedShape, extract, pagination, tenantFamily } = recipe;
    const result = await compileReadCandidate(recipe.id, handler, {
      origin: recipe.origin, tenantFamily, expectedShape, extract, pagination
    });
    assert.equal(result.status, 'candidate', result.reason);
    assert.deepEqual(result.recipe, recipe);
  }
});

test('Wikipedia article sections preserve the escaped request and the full response', async () => {
  await compiler;
  const { migrated, request } = await replayPair(wikipedia, wikipediaHandler, wikiArgs, wikiResponse);
  assert.equal(new URL(request.url).searchParams.get('page'), wikiArgs.title);
  assert.deepEqual(migrated.data, wikiResponse);
});

test('Jira consumes the exact cursor returned by page one', async () => {
  await compiler;
  const first = await replayPair(jira, jiraHandler, jiraArgs, jiraFirstPage, jiraOrigin);
  const firstQuery = new URL(first.request.url).searchParams;
  assert.equal(firstQuery.get('maxResults'), '20');
  assert.equal(firstQuery.has('nextPageToken'), false);
  assert.equal(first.migrated.data.is_last, false);
  assert.equal(first.migrated.nextCursor, jiraFirstPage.nextPageToken);
  assert.equal(first.migrated.nextCursor, first.legacy.data.next_page_token);

  const second = await replayPair(jira, jiraHandler, {
    ...jiraArgs, max_results: 15, next_page_token: first.migrated.nextCursor
  }, jiraSecondPage, jiraOrigin);
  const secondQuery = new URL(second.request.url).searchParams;
  assert.equal(secondQuery.get('maxResults'), '15');
  assert.equal(secondQuery.get('nextPageToken'), jiraFirstPage.nextPageToken);
  assert.equal(second.migrated.data.is_last, true);
  assert.equal(second.migrated.nextCursor, null);
});

test('Jira normalizes absent, empty and non-string tokens while preserving an explicit false last-page flag', async () => {
  await compiler;
  const cases = [
    [{ issues: [], isLast: false }, false],
    [{ issues: [], nextPageToken: '' }, true],
    [{ issues: [], nextPageToken: ['not-a-token'], isLast: 'false' }, true],
    [{ issues: [], nextPageToken: 12 }, true]
  ];
  for (const [payload, isLast] of cases) {
    const { migrated } = await replayPair(jira, jiraHandler, jiraArgs, payload, jiraOrigin);
    assert.equal(migrated.data.next_page_token, null);
    assert.equal(migrated.data.is_last, isLast);
    assert.equal(migrated.nextCursor, null);
  }
  const oversizeToken = 'x'.repeat(jira.params.properties.next_page_token.maxLength + 1);
  const { migrated } = await replayPair(jira, jiraHandler, jiraArgs, {
    issues: [], nextPageToken: oversizeToken
  }, jiraOrigin);
  assert.equal(migrated.nextCursor, null);
});

test('pilot shape checks reject misleading vendor success envelopes', async () => {
  await compiler;
  for (const payload of [{}, { parse: {}, error: { code: 'missingtitle' } }]) {
    const { legacy } = await replayPair(wikipedia, wikipediaHandler, wikiArgs, payload);
    assert.equal(legacy.success, false);
  }
  for (const payload of [{ issues: {} }, { issues: [], errorMessages: ['Rejected'] }, ['invalid']]) {
    const { legacy } = await replayPair(jira, jiraHandler, jiraArgs, payload, jiraOrigin);
    assert.equal(legacy.success, false);
  }
});
