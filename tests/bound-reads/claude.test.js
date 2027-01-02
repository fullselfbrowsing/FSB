'use strict';

const assert = require('node:assert/strict');
const { test } = require('node:test');
const { createBoundReadPage } = require('../helpers/bound-read-harness.js');

const origin = 'https://claude.ai';
const id = tail => '01900000-0000-7000-8000-0000000000' + tail;
const work = id('01');
const personal = id('02');
const conversationId = id('0a');
const projectId = id('0b');
const root = '00000000-0000-4000-8000-000000000000';

const listRow = {
  uuid: conversationId, name: 'Launch plan', summary: 'Fixture summary', model: 'claude-fixture-5', created_at: '2026-01-01T00:00:00Z',
  updated_at: '2026-01-02T00:00:00Z', is_starred: true, is_temporary: false, platform: 'CLAUDE_AI', settings: { enabled_web_search: true },
  current_leaf_message_uuid: id('1b'), project: { uuid: projectId, name: 'Research' }
};
const tree = {
  ...listRow, project: undefined, project_uuid: projectId,
  chat_messages: [
    { uuid: id('1a'), sender: 'human', index: 0, text: '', content: [{ type: 'text', text: 'Hello' }], created_at: '2026-01-01T00:00:01Z',
      parent_message_uuid: root, attachments: [], files: [] },
    { uuid: id('1b'), sender: 'assistant', index: 1, text: '', created_at: '2026-01-01T00:00:02Z', parent_message_uuid: id('1a'), content: [
      { type: 'thinking', thinking: 'private notes' }, { type: 'text', text: 'Let me check.' },
      { type: 'tool_use', name: 'web_search', input: { query: 'fixture' } }, { type: 'tool_result', content: [{ type: 'text', text: 'raw result' }] },
      { type: 'text', text: 'Here it is.' }
    ] },
    { uuid: id('1c'), sender: 'human', index: 2, text: 'Thanks', created_at: '2026-01-01T00:00:03Z', parent_message_uuid: id('1b') }
  ]
};
const project = {
  uuid: projectId, name: 'Research', description: 'Notes', is_private: true, is_starred: false, created_at: '2026-01-01T00:00:00Z',
  updated_at: '2026-01-02T00:00:00Z', archived_at: '2026-01-03T00:00:00Z', docs_count: 2, files_count: 1, prompt_template: 'internal', creator: { uuid: id('0f') }
};
const start = {
  account: {
    uuid: id('0c'), email_address: 'ada@fixture.example', full_name: 'Ada Fixture', display_name: null, created_at: '2025-01-01T00:00:00Z', is_verified: true,
    settings: { voice_language_code: 'en' },
    memberships: [
      { organization: { uuid: personal, claude_ai_bootstrap_models_config: [{ model: 'claude-personal-only', name: 'Personal' }] } },
      { organization: { uuid: work, claude_ai_bootstrap_models_config: [
        { model: 'claude-older-4', name: 'Claude Older 4', description: 'Earlier model' }, { model: 'claude-retired-3', name: 'Retired', inactive: true }] } }
    ]
  },
  model_selector_config: [
    { models: [
      { id: 'claude-fixture-5', name: 'Fixture 5', description: 'Everyday work', section: 'main' },
      { id: 'claude-gone-4', name: 'Gone 4', section: 'deprecated', disabled: true },
      { id: 'claude-grey-4', name: 'Grey 4', section: 'overflow', disabled_reason: 'plan' }] },
    { models: [{ id: 'claude-fixture-5', name: 'Fixture 5 for code' }, { id: 'claude-code-5', name: 'Code 5', description: null }] }
  ]
};

const orgPath = '/api/organizations/' + work;
const startUrl = '/api/bootstrap/' + work + '/app_start?statsig_hashing_algorithm=djb2';
const expectedConversation = {
  uuid: conversationId, name: 'Launch plan', summary: 'Fixture summary', model: 'claude-fixture-5', created_at: '2026-01-01T00:00:00Z',
  updated_at: '2026-01-02T00:00:00Z', is_starred: true, project_uuid: projectId
};
const expectedProject = {
  uuid: projectId, name: 'Research', description: 'Notes', is_private: true, is_starred: false, created_at: '2026-01-01T00:00:00Z',
  updated_at: '2026-01-02T00:00:00Z', archived_at: '2026-01-03T00:00:00Z', docs_count: 2, files_count: 1
};

// Each read: slug, arguments, the only request, the answer and the exact result.
const reads = [
  ['get_current_user', {}, startUrl, start, { account: { uuid: id('0c'), email_address: 'ada@fixture.example', full_name: 'Ada Fixture',
    display_name: null, created_at: '2025-01-01T00:00:00Z', is_verified: true } }],
  ['list_models', {}, startUrl, start, { models: [
    { model: 'claude-fixture-5', name: 'Fixture 5', description: 'Everyday work' }, { model: 'claude-code-5', name: 'Code 5', description: '' }] }],
  ['list_conversations', {}, orgPath + '/chat_conversations_v2?limit=10000&offset=0',
    { data: [listRow, { ...listRow, uuid: id('0e'), is_starred: false, model: undefined, project: undefined }], has_more: false },
    { conversations: [expectedConversation, { ...expectedConversation, uuid: id('0e'), is_starred: false, model: '', project_uuid: null }], has_more: false }],
  ['get_conversation', { conversation_uuid: conversationId },
    orgPath + '/chat_conversations/' + conversationId + '?tree=True&rendering_mode=messages&render_all_tools=true&consistency=strong', tree,
    { ...expectedConversation, messages: [
      { uuid: id('1a'), text: 'Hello', sender: 'human', index: 0, created_at: '2026-01-01T00:00:01Z', parent_message_uuid: root },
      { uuid: id('1b'), text: 'Let me check.\n\nHere it is.', sender: 'assistant', index: 1, created_at: '2026-01-01T00:00:02Z', parent_message_uuid: id('1a') },
      { uuid: id('1c'), text: 'Thanks', sender: 'human', index: 2, created_at: '2026-01-01T00:00:03Z', parent_message_uuid: id('1b') }] }],
  ['list_projects', {}, orgPath + '/projects', [project, { ...project, uuid: id('0d'), is_private: false, is_starred: true }],
    { projects: [expectedProject, { ...expectedProject, uuid: id('0d'), is_private: false, is_starred: true }] }],
  ['get_project', { project_uuid: projectId }, orgPath + '/projects/' + projectId, project, { project: expectedProject }]
];

function openPage(options = {}) {
  const opened = options.opened ?? [origin + '/edge-api/bootstrap/' + work + '/app_start', origin + '/assets/index.js'];
  return createBoundReadPage({
    app: 'claude', url: origin + '/new', cookies: 'theme=dark; lastActiveOrg=' + work + '; device=fixture-device', secrets: [work, 'fixture-device'],
    isolatedGlobals: { performance: { getEntriesByType: type => type === 'resource' ? opened.map(name => ({ name })) : [] } },
    respond: ({ url }) => {
      const read = reads.find(item => origin + item[2] === url);
      return read && { json: read[3] };
    },
    ...options
  });
}

async function refused(page, action, args, reason, overrides = {}) {
  const { result, requests } = await page.invoke('claude.' + action, args, overrides);
  assert.equal(result.success, false, action);
  assert.equal(result.data, undefined);
  assert.equal(result.reason, reason, action);
  return { result, requests };
}

for (const [action, args, url, , expected] of reads) {
  test('claude.' + action + ' sends one request for the open organization', async () => {
    const { result, requests } = await openPage().checkGuards('claude.' + action, args);
    assert.deepEqual(result.data, expected);
    assert.deepEqual(requests.map(({ source, method, url: sent, body, credentials, redirect }) => ({ source, method, url: sent, body, credentials, redirect })),
      [{ source: 'page', method: 'GET', url: origin + url, body: null, credentials: 'include', redirect: 'manual' }]);
  });

  test('claude.' + action + ' refuses an unproven organization before any request', async () => {
    for (const [options, reason, code] of [
      [{ cookies: 'theme=dark' }, 'claude-signed-out', 'RECIPE_LOGGED_OUT'],
      [{ cookies: 'lastActiveOrg=../account' }, 'claude-organization-unknown', 'RECIPE_DOM_FALLBACK_PENDING'],
      // Another tab switched the shared cookie, but this one still shows the personal organization.
      [{ opened: [origin + '/api/organizations/' + personal + '/projects?limit=30', origin + '/api/organizations/discoverable'] },
        'claude-tab-organization-differs', 'RECIPE_DOM_FALLBACK_PENDING'],
      [{ opened: [origin + '/edge-api/bootstrap/' + personal + '/app_start?growthbook_format=sdk'] },
        'claude-tab-organization-differs', 'RECIPE_DOM_FALLBACK_PENDING'],
      // This tab had the cookie's organization open earlier and has moved on to the personal one.
      [{ opened: [work, personal].map(uuid => origin + '/api/organizations/' + uuid + '/projects').concat(origin + '/assets/late.js') },
        'claude-tab-organization-differs', 'RECIPE_DOM_FALLBACK_PENDING']
    ]) {
      const { result, requests } = await refused(openPage(options), action, args, reason);
      assert.equal(result.code, code);
      assert.deepEqual(requests, []);
    }
  });
}

test('A page without recorded requests, or that moved to the organization of the cookie, follows the cookie', async () => {
  for (const opened of [[], [personal, work].map(uuid => origin + '/api/organizations/' + uuid)]) {
    const { result } = await openPage({ opened }).invoke('claude.list_projects');
    assert.equal(result.success, true);
  }
});

test('Claude reads refuse IDs that are not UUIDs, and accept upper case', async () => {
  const page = openPage();
  for (const [action, field] of [['get_conversation', 'conversation_uuid'], ['get_project', 'project_uuid']]) {
    for (const value of ['Launch plan', '../../account', conversationId + '/x', conversationId + '?tree=True']) {
      const { result, requests } = await refused(page, action, { [field]: value }, 'invalid-claude-uuid');
      assert.equal(result.code, 'RECIPE_SCHEMA_INVALID');
      assert.deepEqual(requests, []);
    }
  }
  const { result } = await page.invoke('claude.get_project', { project_uuid: projectId.toUpperCase() });
  assert.equal(result.data.project.uuid, projectId);
});

test('One missing conversation or project does not retire the read', async () => {
  const page = openPage();
  for (const [action, args] of [['get_conversation', { conversation_uuid: conversationId }], ['get_project', { project_uuid: projectId }]]) {
    for (const status of [404, 410]) await refused(page, action, args, 'claude-item-unavailable', { respond: () => ({ status }) });
    assert.equal((await page.invoke('claude.' + action, args)).result.success, true);
  }
  for (const [status, code] of [[403, 'RECIPE_FORBIDDEN'], [404, 'RECIPE_HTTP_NOT_FOUND']]) {
    const { result } = await page.invoke('claude.list_projects', {}, { respond: () => ({ status }) });
    assert.equal(result.code, code);
  }
});

test('Claude reads refuse an answer that does not match the request', async () => {
  const page = openPage();
  const error = { type: 'error', error: { type: 'not_found_error', message: 'Not found' } };
  const conversation = { conversation_uuid: conversationId };
  const selected = { ...start.account, memberships: [start.account.memberships[0]] };
  for (const [action, args, json, reason] of [
    ['get_conversation', conversation, error, 'claude-item-mismatch'],
    ['get_conversation', conversation, { ...tree, uuid: id('ff') }, 'claude-item-mismatch'],
    ['get_conversation', conversation, { ...tree, chat_messages: undefined }, 'claude-conversation-shape-mismatch'],
    ['get_conversation', conversation, { ...tree, chat_messages: [{ sender: 'human' }] }, 'claude-conversation-shape-mismatch'],
    ['get_project', { project_uuid: projectId }, { ...project, uuid: id('ff') }, 'claude-item-mismatch'],
    ['list_conversations', {}, error, 'claude-conversations-shape-mismatch'],
    ['list_conversations', {}, [listRow], 'claude-conversations-shape-mismatch'],
    ['list_conversations', {}, { data: [listRow, null], has_more: false }, 'claude-conversations-shape-mismatch'],
    // Without the flag a list that was cut off would look complete.
    ['list_conversations', {}, { data: [listRow], cursor: 'next' }, 'claude-conversations-shape-mismatch'],
    ['list_projects', {}, error, 'claude-projects-shape-mismatch'],
    ['list_projects', {}, [{ name: 'No ID' }], 'claude-projects-shape-mismatch'],
    ['get_current_user', {}, error, 'claude-account-mismatch'],
    ['get_current_user', {}, { account: { ...start.account, uuid: undefined } }, 'claude-account-mismatch'],
    ['get_current_user', {}, { ...start, account: selected }, 'claude-account-mismatch'],
    ['list_models', {}, { ...start, account: selected }, 'claude-account-mismatch'],
    ['list_models', {}, { ...start, model_selector_config: [{ surface: 'chat' }] }, 'claude-models-missing']
  ]) await refused(page, action, args, reason, { respond: () => ({ json }) });
  await refused(page, 'get_conversation', conversation, 'claude-item-mismatch', { respond: () => ({ text: 'null' }) });
});

test('A conversation list says when it is incomplete', async () => {
  const page = openPage();
  for (const json of [{ data: [listRow], has_more: true }, { data: [], has_more: false }]) {
    const { result } = await page.invoke('claude.list_conversations', {}, { respond: () => ({ json }) });
    assert.equal(result.data.has_more, json.has_more);
    assert.equal(result.data.conversations.length, json.data.length);
  }
});

test('A conversation above the default size limit is read in full', async () => {
  const text = 'x'.repeat(5 * 1024 * 1024);
  const json = { ...tree, chat_messages: [{ ...tree.chat_messages[0], content: [{ type: 'text', text }] }] };
  const { result } = await openPage().invoke('claude.get_conversation', { conversation_uuid: conversationId }, { respond: () => ({ json }) });
  assert.equal(result.success, true, result.reason);
  assert.equal(result.data.messages[0].text.length, text.length);
});

test('An unverified account is not reported as verified', async () => {
  const json = { ...start, account: { ...start.account, is_verified: false } };
  const { result } = await openPage().invoke('claude.get_current_user', {}, { respond: () => ({ json }) });
  assert.equal(result.data.account.is_verified, false);
});

test('Models fall back to the older list of the open organization', async () => {
  const { result } = await openPage().invoke('claude.list_models', {}, { respond: () => ({ json: { account: start.account } }) });
  assert.deepEqual(result.data, { models: [{ model: 'claude-older-4', name: 'Claude Older 4', description: 'Earlier model' }] });
});

test('A project without counts does not report zero documents', async () => {
  const { docs_count, files_count, ...rest } = project;
  const { result } = await openPage().invoke('claude.get_project', { project_uuid: projectId }, { respond: () => ({ json: rest }) });
  assert.deepEqual(result.data.project, { ...expectedProject, docs_count: null, files_count: null });
});
