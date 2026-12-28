'use strict';

const assert = require('node:assert/strict');
const { test } = require('node:test');
const { createBoundReadPage } = require('../helpers/bound-read-harness.js');

const origin = 'https://chatgpt.com';
const chatId = '0a1b2c3d-1111-4222-8333-444455556666';
const encode = value => Buffer.from(JSON.stringify(value)).toString('base64url');
// The claims sit in this namespace. A workspace token names the workspace as chatgpt_account_id.
const tokenFor = (accountId, userId) => ['fixture-header', encode({ exp: 1798761600,
  'https://api.openai.com/auth': { chatgpt_account_id: accountId, user_id: userId, chatgpt_plan_type: 'team' } }), 'signature'].join('.');
const sessionFor = (accountId, userId, accessToken = tokenFor(accountId, userId)) => ({ accessToken,
  account: { id: accountId, planType: 'team', structure: 'workspace' }, user: { id: userId, name: 'Ada Fixture', email: 'ada@fixture.example' } });
const token = tokenFor('account-team', 'user-ada');
const session = sessionFor('account-team', 'user-ada');
const seconds = Date.parse('2026-12-01T10:00:00.000Z') / 1000;

function openChat({ page = { authStatus: 'logged_in', session }, answers = {}, ...options } = {}) {
  return createBoundReadPage({
    app: 'chatgpt', url: origin + '/c/' + chatId,
    html: page ? `<script id="client-bootstrap" type="application/json">${JSON.stringify(page)}</script>` : '<main></main>',
    secrets: [token, 'fixture-renewed'],
    respond(request) {
      const path = new URL(request.url).pathname;
      if (path === '/api/auth/session') { return answers.session || { json: session }; }
      if (path.startsWith('/public-api/gizmos/discovery/')) { return answers.category?.(new URL(request.url).searchParams.get('cursor')); }
      return answers.backend;
    },
    ...options
  });
}

const rawGpt = { id: 'g-abc123', short_url: 'g-abc123-recipe-helper', display: { name: 'Recipe Helper', description: 'Plans meals',
  prompt_starters: ['Dinner?'] }, author: { user_id: 'user-bo', display_name: 'Bo' }, num_interactions: 12, tags: ['public'],
  created_at: '2026-01-02T03:04:05Z', updated_at: '2026-02-02T03:04:05Z', instructions: 'internal-instructions' };
const gpt = { id: 'g-abc123', name: 'Recipe Helper', description: 'Plans meals', short_url: 'g-abc123-recipe-helper', author_name: 'Bo',
  num_interactions: 12, tags: ['public'], created_at: '2026-01-02T03:04:05Z', updated_at: '2026-02-02T03:04:05Z' };
// The store lists projects beside GPTs. Its page leaves them out.
const project = { resource: { gizmo: { ...rawGpt, id: 'g-p-0123456789abcdef0123456789abcdef', gizmo_type: 'snorlax' } } };
const cut = (title, count, cursor, id = 'g-abc123', locale) => ({ info: { id: title.toLowerCase(), title, display_group: title, locale },
  list: { items: [project, ...Array.from({ length: count }, () => ({ resource: { gizmo: { ...rawGpt, id, gizmo_type: 'gpt' } } }))], cursor } });

const message = (id, role, parts, values) => ({ id, author: { role }, content: { content_type: 'text', parts },
  create_time: seconds, metadata: {}, ...values });
const node = (id, parent, children, value = null) => ({ id, parent, children, message: value });
const conversation = {
  conversation_id: chatId, title: 'Dinner', create_time: seconds, update_time: seconds + 60.5, is_archived: true, is_starred: true,
  default_model_slug: 'auto', current_node: 'n5', moderation_results: ['internal-moderation'],
  mapping: {
    root: node('root', null, ['n1']),
    n1: node('n1', 'root', ['n2'], message('m1', 'system', [''])),
    n2: node('n2', 'n1', ['n3', 'n4'], message('m2', 'user', ['What is', 'for dinner?'])),
    n3: node('n3', 'n2', [], message('m3', 'assistant', ['An abandoned answer'])),
    n4: node('n4', 'n2', ['call'], message('m4', 'assistant', ['Soup.'], { metadata: { model_slug: 'model-a' } })),
    // The web app writes a tool result as code, with a text and no parts.
    call: node('call', 'n4', ['n5'], message('m-call', 'tool', undefined, { content: { content_type: 'code', text: 'internal-call' } })),
    n5: node('n5', 'call', [], message('m5', 'user', [{ content_type: 'image_asset_pointer' }], { content: { content_type: 'multimodal_text',
      parts: [{ content_type: 'image_asset_pointer' }] }, create_time: null }))
  }
};
const sent = (id, role, text, values) => ({ id, role, content_type: 'text', text, model: '', create_time: '2026-12-01T10:00:00.000Z', ...values });

const accountEntry = (id, plan, values) => ({ account: { account_id: id, plan_type: plan, structure: 'workspace', is_deactivated: false },
  entitlement: { subscription_plan: plan + '-subscription', has_active_subscription: plan !== 'free' }, features: [plan + '_feature'],
  can_access_with_session: true, ...values });
const accounts = { account_ordering: ['account-home', 'account-team'],
  accounts: { 'account-home': accountEntry('account-home', 'free'), 'account-team': accountEntry('account-team', 'team') } };

const row = values => ({ id: 'chat-1', title: 'Dinner', create_time: '2026-12-01T10:00:00Z', update_time: '2026-12-02T10:00:00Z',
  is_archived: false, is_starred: null, gizmo_id: null, snippet: null, ...values });
const listed = values => ({ id: 'chat-1', title: 'Dinner', create_time: '2026-12-01T10:00:00Z', update_time: '2026-12-02T10:00:00Z',
  is_archived: false, is_starred: false, gizmo_id: '', snippet: '', ...values });

// [action, args, path and query, response, projection]
const reads = [
  ['discover_gpts', { limit: 1 }, '/public-api/gizmos/discovery',
    { locale: 'de', cuts: [cut('Featured', 2, null), cut('Writing', 1, 'more'), cut('Research', 1, null)] },
    { categories: [{ title: 'Featured', gpts: [gpt], has_more: true }, { title: 'Writing', gpts: [gpt], has_more: true },
      { title: 'Research', gpts: [gpt], has_more: false }] }],
  ['get_account_info', {}, '/backend-api/accounts/check/v4-2023-04-27', accounts,
    { plan_type: 'team-subscription', is_paid: true, features: ['team_feature'] }],
  ['get_beta_features', {}, '/backend-api/settings/beta_features', { browsing: true, plugins: false, note: 'text' },
    { features: { browsing: true, plugins: false } }],
  ['get_conversation', { conversation_id: chatId }, '/backend-api/conversation/' + chatId, conversation,
    { conversation: { id: chatId, title: 'Dinner', create_time: '2026-12-01T10:00:00.000Z', update_time: '2026-12-01T10:01:00.500Z',
      is_archived: true, is_starred: true, default_model: 'auto', messages: [
        sent('m2', 'user', 'What is\nfor dinner?'), sent('m4', 'assistant', 'Soup.', { model: 'model-a' }),
        sent('m5', 'user', '', { content_type: 'multimodal_text', create_time: '' })] } }],
  ['get_current_user', {}, '/backend-api/me', { id: 'user-ada', email: 'ada@fixture.example', name: 'Ada Fixture',
    picture: 'https://images.fixture.example/ada', country: 'DE', created: seconds, phone_number: 'internal-phone', orgs: { data: ['internal-org'] } },
    { user: { id: 'user-ada', email: 'ada@fixture.example', name: 'Ada Fixture', picture: 'https://images.fixture.example/ada', country: 'DE',
      created: '2026-12-01T10:00:00.000Z' } }],
  ['get_custom_instructions', {}, '/backend-api/user_system_messages', { name_user_message: 'Ada', role_user_message: '',
    other_user_message: 'Likes soup', traits_model_message: 'Keep answers brief', personality_type_selection: 'internal-personality' },
    { enabled: true, about_user: 'Nickname: Ada\nMore about you: Likes soup', about_model: 'Keep answers brief' }],
  ['get_gpt', { gpt_id: 'g-abc123-recipe-helper' }, '/backend-api/gizmos/g-abc123', { gizmo: rawGpt, tools: [], files: ['internal-file'] }, { gpt }],
  ['get_memories', {}, '/backend-api/memories?include_memory_entries=true', { memory_max_tokens: 9000, memory_num_tokens: 40, memories: [
    { id: 'memory-1', content: 'Likes soup', created_timestamp: seconds, updated_at: '2026-12-03T10:00:00.123456Z', conversation_id: 'internal-chat' },
    { id: 'memory-2', content: 'Lives by the sea', created_at: seconds, updated_at: seconds }] },
    { memory_max_tokens: 9000, memory_num_tokens: 40, memories: [
      { id: 'memory-1', content: 'Likes soup', created_at: '2026-12-01T10:00:00.000Z', updated_at: '2026-12-03T10:00:00.123456Z' },
      { id: 'memory-2', content: 'Lives by the sea', created_at: '2026-12-01T10:00:00.000Z', updated_at: '2026-12-01T10:00:00.000Z' }] }],
  ['get_prompt_library', {}, '/backend-api/prompt_library/', { items: [{ id: 'prompt-1', title: 'Plan', description: 'Plan a week',
    prompt: 'Plan my week', category: 'Home', rank: 'internal-rank' }] },
    { prompts: [{ id: 'prompt-1', title: 'Plan', description: 'Plan a week', prompt: 'Plan my week', category: 'Home' }] }],
  ['list_conversations', { offset: 5, limit: 3, order: 'created' }, '/backend-api/conversations?offset=5&limit=3&order=created',
    { items: [row({ is_starred: true, gizmo_id: 'g-abc123', snippet: 'Soup.', workspace_id: 'internal-workspace' })], total: 6, offset: 5, limit: 3 },
    { conversations: [listed({ is_starred: true, gizmo_id: 'g-abc123', snippet: 'Soup.' })], total: 6 }],
  ['list_models', {}, '/backend-api/models?iim=false&include_icons=false&is_gizmo=false', { default_model_slug: 'auto', categories: ['internal-category'],
    models: [{ slug: 'model-a', title: 'Model A', max_tokens: 64000, tags: ['fast'], enabled_tools: ['search'] }, { slug: 'model-b' }] },
    { default_model: 'auto', models: [{ slug: 'model-a', title: 'Model A', max_tokens: 64000, tags: ['fast'], enabled_tools: ['search'] },
      { slug: 'model-b', title: '', max_tokens: 0, tags: [], enabled_tools: [] }] }],
  ['list_shared_conversations', { offset: 2 }, '/backend-api/shared_conversations?offset=2&limit=25&order=created',
    { items: [{ id: 'share-1', title: 'Dinner', create_time: '2026-12-01T10:00:00Z', workspace_id: 'internal-workspace' }] },
    { conversations: [listed({ id: 'share-1', update_time: '' })], total: null }],
  ['search_conversations', { query: 'soup & "salad"', limit: 1 }, '/backend-api/conversations/search?query=soup+%26+%22salad%22&limit=1',
    { cursor: 'next', items: [{ conversation_id: chatId, title: 'Dinner', update_time: seconds, is_archived: true, is_starred: null,
      payload: { kind: 'internal-kind', snippet: 'Soup.' } }] },
    { cursor: 'next', has_more: true, conversations: [listed({ id: chatId, create_time: '', update_time: '2026-12-01T10:00:00.000Z',
      is_archived: true, snippet: 'Soup.' })] }]
];

const failureOf = async (options, action, args = {}) => {
  const { result, requests } = await openChat(options).invoke('chatgpt.' + action, args);
  assert.equal(result.success, false, action);
  assert.equal(result.data, undefined);
  return { reason: result.reason, code: result.code, requests: requests.length };
};

for (const [action, args, target, json, expected] of reads) {
  test(`chatgpt.${action} reads the account of the open page and returns the projection`, async () => {
    const { result, requests } = await openChat({ answers: { backend: { json } } }).checkGuards('chatgpt.' + action, args);
    assert.deepEqual(result, { success: true, status: 200, data: expected, tier: 'T1b' });
    const common = { source: 'page', method: 'GET', body: null, credentials: 'include', mode: 'same-origin', redirect: 'manual' };
    assert.deepEqual(requests, [
      { ...common, url: origin + '/api/auth/session', headers: { Accept: 'application/json' } },
      { ...common, url: origin + target, headers: { Accept: 'application/json', Authorization: 'Bearer ' + token,
        'ChatGPT-Account-Id': 'account-team' } }
    ]);
    // An error with status 200, a body of another kind and a body without the promised content are refused.
    for (const body of [{ ...json, error: 'fixture-error' }, { ...json, detail: 'Unauthorized' }, [], 'text', null, {}]) {
      const failed = await failureOf({ answers: { backend: { json: body } } }, action, args);
      assert.match(failed.reason, /^chatgpt-/, JSON.stringify(body));
      assert.equal(failed.requests, 2);
    }
    const limited = await openChat({ answers: { backend: { status: 429, headers: { 'retry-after': '30' } } } }).invoke('chatgpt.' + action, args);
    assert.equal(limited.result.status, 429);
  });
}

test('ChatGPT reads use the web app defaults', async () => {
  for (const [action, args, query] of [
    ['list_conversations', {}, '?offset=0&limit=28&order=updated'],
    ['list_shared_conversations', {}, '?offset=0&limit=25&order=created'], ['search_conversations', { query: 'soup' }, '?query=soup&limit=28']
  ]) {
    const [, , , json] = reads.find(read => read[0] === action);
    const { result, requests } = await openChat({ answers: { backend: { json } } }).invoke('chatgpt.' + action, args);
    assert.equal(result.success, true, action);
    assert.equal(new URL(requests[1].url).search, query);
  }
});

test('ChatGPT continues a store category up to the limit and starts it again for a locale', async () => {
  const store = { json: { locale: 'en', cuts: [cut('Featured', 3, null), cut('Writing & Art', 1, 'more', 'g-abc123', 'de')] } };
  const writing = '/public-api/gizmos/discovery/writing%20%26%20art?limit=';
  const featured = '/public-api/gizmos/discovery/featured?limit=';
  const [first, next] = ['g-abc123', 'g-next'];
  const nextPage = (count, cursor) => () => ({ json: cut('Writing & Art', count, cursor, next) });
  const emptyFirst = cursor => cursor === 'later' ? nextPage(2, null)() : { json: { list: { items: [], cursor: 'later' } } };
  const alwaysEmpty = cursor => () => ({ json: { list: { items: [], cursor } } });
  // [arguments, answer for a cursor, requests after the store list, GPTs of Writing & Art, has_more]
  for (const [args, category, targets, ids, more] of [
    // Featured has no further page, so its short list is complete.
    [{ limit: 4 }, nextPage(2, null), [writing + '4&locale=de&cursor=more'], [first, next, next], false],
    [{ limit: 4 }, nextPage(2, 'later'), [writing + '4&locale=de&cursor=more'], [first, next, next], true],
    [{ limit: 4 }, nextPage(4, null), [writing + '4&locale=de&cursor=more'], [first, next, next, next], true],
    // The project on the first page does not count toward the limit.
    [{ limit: 2 }, nextPage(1, null), [writing + '2&locale=de&cursor=more'], [first, next], false],
    [{ limit: 1 }, undefined, [], [first], true],
    [{}, nextPage(10, null), [writing + '10&locale=de&cursor=more'], [first, ...Array(9).fill(next)], true],
    // An empty page is followed once.
    [{ limit: 4 }, emptyFirst, [writing + '4&locale=de&cursor=more', writing + '4&locale=de&cursor=later'], [first, next, next], false],
    [{ limit: 4 }, alwaysEmpty('later'), [writing + '4&locale=de&cursor=more', writing + '4&locale=de&cursor=later'], [first], true],
    [{ limit: 4 }, alwaysEmpty(null), [writing + '4&locale=de&cursor=more'], [first], false],
    // The first page is in the store's own language, so none of it is kept.
    [{ limit: 2, locale: 'de-DE' }, nextPage(3, null), [featured + '2&locale=de-DE', writing + '2&locale=de-DE'], [next, next], true],
    [{ locale: 'de-DE' }, emptyFirst, [featured, writing, featured, writing].map((path, index) =>
      path + '10&locale=de-DE' + (index > 1 ? '&cursor=later' : '')), [next, next], false]
  ]) {
    const { result, requests } = await openChat({ answers: { backend: store, category } }).checkGuards('chatgpt.discover_gpts', args);
    assert.deepEqual(requests.slice(1).map(request => request.url.slice(origin.length)), ['/public-api/gizmos/discovery', ...targets]);
    for (const request of requests.slice(1)) {
      assert.equal(request.headers.Authorization, 'Bearer ' + token);
      assert.equal(request.headers['ChatGPT-Account-Id'], 'account-team');
    }
    const [other, wanted] = result.data.categories;
    assert.deepEqual([wanted.title, wanted.gpts.map(item => item.id), wanted.has_more], ['Writing & Art', ids, more], JSON.stringify(args));
    if (!args.locale) { assert.deepEqual([other.title, other.gpts.length, other.has_more], ['Featured', Math.min(3, args.limit || 10), args.limit < 3]); }
  }
  // A category without a language of its own continues in that of the store, if the store names one.
  for (const locale of ['en', undefined]) {
    const { requests } = await openChat({ answers: { backend: { json: { locale, cuts: [cut('Writing', 1, 'more')] } }, category: nextPage(1, null) } })
      .invoke('chatgpt.discover_gpts');
    assert.equal(requests[2].url, origin + '/public-api/gizmos/discovery/writing?limit=10' + (locale ? '&locale=en' : '') + '&cursor=more');
  }
  // One refused page stops the read, also when it follows an empty one. A category that is gone must not retire it.
  for (const answer of [fixture => () => fixture, fixture => cursor => cursor === 'later' ? fixture : emptyFirst(cursor)]) {
    const fails = async fixture => (await openChat({ answers: { backend: store, category: answer(fixture) } })
      .invoke('chatgpt.discover_gpts', { limit: 3 })).result;
    for (const status of [404, 410]) {
      const gone = await fails({ status });
      assert.deepEqual([gone.success, gone.reason, gone.code], [false, 'chatgpt-category-not-found', 'RECIPE_DOM_FALLBACK_PENDING']);
    }
    assert.equal((await fails({ status: 429 })).status, 429);
    for (const json of [{}, { list: {} }, null, { ...cut('Writing & Art', 3, null), error: 'fixture-error' }]) {
      assert.equal((await fails({ json })).reason, 'chatgpt-backend-shape-mismatch');
    }
  }
});

test('ChatGPT lists skip rows without an ID, as the web app does', async () => {
  for (const action of ['list_conversations', 'list_shared_conversations']) {
    const { result } = await openChat({ answers: { backend: { json: { items: [null, { title: 'No ID' }, row()], total: 3 } } } })
      .invoke('chatgpt.' + action);
    assert.deepEqual(result.data, { conversations: [listed()], total: 3 });
  }
});

test('ChatGPT reads stop when the page or the session is signed out', async () => {
  const signedOut = { reason: 'chatgpt-signed-out', code: 'RECIPE_LOGGED_OUT' };
  for (const [action, args] of reads) {
    assert.deepEqual(await failureOf({ page: { authStatus: 'logged_out', session: null } }, action, args), { ...signedOut, requests: 0 });
  }
  for (const json of [{}, { WARNING_BANNER: 'fixture' }, null, { ...session, error: 'RefreshAccessTokenError' }]) {
    assert.deepEqual(await failureOf({ answers: { session: { json } } }, 'get_memories'), { ...signedOut, requests: 1 });
    // The anonymous home page has no embedded session.
    assert.deepEqual(await failureOf({ page: null, answers: { session: { json } } }, 'get_memories'), { ...signedOut, requests: 1 });
  }
});

test('ChatGPT reads refuse a session of another workspace or user', async () => {
  const refused = async options => (({ reason, requests }) => [reason, requests])(await failureOf(options, 'list_conversations'));
  for (const other of [sessionFor('account-home', 'user-ada'), sessionFor('account-team', 'user-bo'),
    // The claims decide, even when the fields beside the token still name the account and the user on the page.
    { ...session, accessToken: tokenFor('account-home', 'user-ada') }, { ...session, accessToken: tokenFor('account-team', 'user-bo') }]) {
    assert.deepEqual(await refused({ answers: { session: { json: other } } }), ['chatgpt-account-mismatch', 1]);
  }
  for (const page of [null, { authStatus: 'logged_in' }, { authStatus: 'logged_in', session: { accessToken: 'fixture-opaque', user: session.user } }]) {
    assert.deepEqual(await refused({ page }), ['chatgpt-page-account-unknown', 1]);
  }
  // A page and a session that both name no user are not known to be the same user.
  const nameless = { accessToken: 'fixture-opaque', account: session.account };
  assert.deepEqual(await refused({ page: { authStatus: 'logged_in', session: nameless }, answers: { session: { json: nameless } } }),
    ['chatgpt-page-account-unknown', 1]);
});

test('ChatGPT accepts a renewed token and a token without claims for the same account', async () => {
  const [, , , json] = reads.find(read => read[0] === 'get_current_user');
  const renewed = token + '.fixture-renewed';
  // The web app reads these two claims when a token does not have the first two.
  const other = ['fixture-renewed', encode({ 'https://api.openai.com/auth': { account_id: 'account-team', chatgpt_user_id: 'user-ada' } }),
    'signature'].join('.');
  for (const [accessToken, page] of [[renewed, session], ['fixture-renewed', { ...session, accessToken: 'fixture-opaque' }],
    [other, { accessToken: other }]]) {
    const { result, requests } = await openChat({ page: { authStatus: 'logged_in', session: page },
      answers: { session: { json: { ...session, accessToken } }, backend: { json } } }).invoke('chatgpt.get_current_user');
    assert.equal(result.success, true);
    assert.equal(requests[1].headers.Authorization, 'Bearer ' + accessToken);
    assert.equal(requests[1].headers['ChatGPT-Account-Id'], 'account-team');
  }
});

test('ChatGPT refuses a response for another account, user, chat or GPT', async () => {
  for (const [action, args, json, reason] of [
    ['get_account_info', {}, { ...accounts, accounts: { 'account-home': accounts.accounts['account-home'] } }, 'chatgpt-account-not-listed'],
    // The key stands in only for a missing ID, and only for the account it names.
    ['get_account_info', {}, { accounts: { 'account-team': accountEntry('account-home', 'free') } }, 'chatgpt-account-not-listed'],
    ['get_account_info', {}, { accounts: { 'account-home': accountEntry(null, 'free'), 'account-team': {} } }, 'chatgpt-account-not-listed'],
    ['get_account_info', {}, { accounts: { 'account-team': accountEntry('account-team', 'team', { entitlement: null }) } }, 'chatgpt-backend-shape-mismatch'],
    ['get_current_user', {}, { id: 'user-bo', email: 'bo@fixture.example' }, 'chatgpt-user-mismatch'],
    ['get_conversation', { conversation_id: chatId }, { ...conversation, conversation_id: 'chat-2' }, 'chatgpt-conversation-mismatch'],
    ['get_conversation', { conversation_id: chatId }, { ...conversation, current_node: 'gone' }, 'chatgpt-backend-shape-mismatch'],
    ['get_conversation', { conversation_id: chatId }, { ...conversation, mapping: undefined }, 'chatgpt-backend-shape-mismatch'],
    ['get_gpt', { gpt_id: 'g-abc123' }, { gizmo: { ...rawGpt, id: 'g-other' } }, 'chatgpt-gpt-mismatch'],
    ['get_beta_features', {}, { note: 'text' }, 'chatgpt-backend-shape-mismatch'],
    ['get_custom_instructions', {}, { enabled: true }, 'chatgpt-backend-shape-mismatch']
  ]) assert.equal((await failureOf({ answers: { backend: { json } } }, action, args)).reason, reason, action);
});

test('ChatGPT reports a missing chat or GPT without retiring the read', async () => {
  for (const status of [404, 410]) {
    const answers = { backend: { status } };
    const code = 'RECIPE_DOM_FALLBACK_PENDING';
    assert.deepEqual(await failureOf({ answers }, 'get_conversation', { conversation_id: chatId }),
      { reason: 'chatgpt-conversation-not-found', code, requests: 2 });
    assert.deepEqual(await failureOf({ answers }, 'get_gpt', { gpt_id: 'g-abc123' }), { reason: 'chatgpt-gpt-not-found', code, requests: 2 });
  }
});

test('ChatGPT reads a GPT by every form of its ID', async () => {
  const hex = '0123456789abcdef0123456789abcdef';
  const uuid = '01234567-89ab-cdef-0123-456789abcdef';
  for (const [gpt_id, id] of [['g-abc123', 'g-abc123'], ['g-_' + hex, 'g-_' + hex], ['g-_' + hex + '-support-desk', 'g-_' + hex],
    ['g-p-' + hex + '-garden', 'g-p-' + hex], ['g-p-' + uuid, 'g-p-' + uuid], ['g-p-' + uuid + '-garden', 'g-p-' + uuid]]) {
    const { result, requests } = await openChat({ answers: { backend: { json: { gizmo: { ...rawGpt, id } } } } })
      .invoke('chatgpt.get_gpt', { gpt_id });
    assert.equal(requests[1]?.url, origin + '/backend-api/gizmos/' + id);
    assert.equal(result.data.gpt.id, id);
  }
});

test('ChatGPT rejects invalid arguments before any request', async () => {
  for (const [action, args, reason] of [
    ['get_conversation', { conversation_id: '..' }, 'chatgpt-invalid-conversation-id'],
    ['get_conversation', { conversation_id: chatId + '/share' }, 'chatgpt-invalid-conversation-id'],
    ['get_gpt', { gpt_id: 'recipe-helper' }, 'chatgpt-invalid-gpt-id'], ['get_gpt', { gpt_id: 'g-abc123/../me' }, 'chatgpt-invalid-gpt-id'],
    ['discover_gpts', { cursor: 10 }, 'chatgpt-store-has-no-cursor'],
    ['get_conversation', {}], ['get_gpt', { gpt_id: '' }], ['search_conversations', {}], ['search_conversations', { query: 'a', limit: 0 }],
    ['list_conversations', { offset: -1 }], ['list_conversations', { order: 'title' }], ['list_shared_conversations', { limit: 101 }]
  ]) {
    const { result, requests } = await openChat().run('chatgpt.' + action, args);
    assert.deepEqual([result.success, result.code, requests.length], [false, 'RECIPE_SCHEMA_INVALID', 0], JSON.stringify(args));
    // The parameter schema refuses the others before the page is entered.
    if (reason) { assert.equal(result.reason, reason); }
  }
});

test('ChatGPT reads the plan and the instructions in every documented form', async () => {
  const read = async (action, json) => (await openChat({ answers: { backend: { json } } }).invoke('chatgpt.' + action)).result.data;
  // [plan, fields of the entry, fields of the session's account, is_paid]
  for (const [plan, values, account, paid] of [
    ['free', {}, {}, false], ['free_workspace', {}, {}, false], ['family_basic_free', {}, {}, false], ['guest', {}, {}, false], ['plus', {}, {}, true],
    ['unknown', {}, {}, false], ['', {}, {}, false],
    // A managed plan can have no subscription of its own.
    ['enterprise', { entitlement: { subscription_plan: 'enterprise-subscription', has_active_subscription: false } }, {}, true],
    ['free_workspace', {}, { isPaid: true }, true], ['plus', {}, { isPaid: false }, false], ['free', { is_paid: true }, { isPaid: false }, true],
    // The account beside the token can be another one than the token's.
    ['free', {}, { id: 'account-home', isPaid: true }, false]
  ]) {
    const { result } = await openChat({ answers: { session: { json: { ...session, account: { ...session.account, ...account } } },
      backend: { json: { accounts: { 'account-team': accountEntry('account-team', plan, values) } } } } }).invoke('chatgpt.get_account_info');
    assert.deepEqual([result.data.plan_type, result.data.is_paid], [plan + '-subscription', paid], JSON.stringify([plan, values, account]));
  }
  // A workspace without an ID of its own is known by its key.
  for (const id of [null, undefined]) {
    assert.deepEqual(await read('get_account_info', { ...accounts, accounts: { ...accounts.accounts, 'account-team': accountEntry(id, 'enterprise') } }),
      { plan_type: 'enterprise-subscription', is_paid: true, features: ['enterprise_feature'] });
  }
  assert.deepEqual(await read('get_custom_instructions', { enabled: false, about_user_message: 'Ada', about_model_message: 'Brief' }),
    { enabled: false, about_user: 'Ada', about_model: 'Brief' });
  // A user who has set nothing still has a complete answer.
  assert.deepEqual(await read('get_custom_instructions', { name_user_message: null, traits_model_message: null }),
    { enabled: true, about_user: '', about_model: '' });
});

test('ChatGPT reads a chat larger than the default limit and survives a loop in its tree', async () => {
  const args = { conversation_id: chatId };
  const large = structuredClone(conversation);
  large.mapping.n3.message.content.parts = ['x'.repeat(5 * 1024 * 1024)];
  assert.equal((await openChat({ answers: { backend: { json: large } } }).invoke('chatgpt.get_conversation', args)).result.success, true);
  const looped = { ...structuredClone(conversation), is_archived: false, is_starred: null };
  looped.mapping.n5.children = ['n2'];
  delete looped.mapping.n1;
  const { result } = await openChat({ answers: { backend: { json: looped } } }).invoke('chatgpt.get_conversation', args);
  const { messages, is_archived, is_starred } = result.data.conversation;
  assert.deepEqual([messages.map(item => item.id), is_archived, is_starred], [['m2', 'm4', 'm5'], false, false]);
});

test('ChatGPT search keeps to the limit and says that more chats match', async () => {
  const items = ['chat-1', 'chat-2', 'chat-3'].map(conversation_id => ({ conversation_id, title: 'Dinner' }));
  const search = async (limit, cursor) => (await openChat({ answers: { backend: { json: { items, cursor } } } })
    .invoke('chatgpt.search_conversations', { query: 'dinner', limit })).result.data;
  const two = await search(2, null);
  assert.deepEqual([two.conversations.map(item => item.id), two.cursor, two.has_more], [['chat-1', 'chat-2'], '', true]);
  assert.equal((await search(3, null)).has_more, false);
});
