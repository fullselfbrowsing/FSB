'use strict';

const assert = require('node:assert/strict');
const { test } = require('node:test');
const { createBoundReadPage } = require('../helpers/bound-read-harness.js');

const origin = 'https://teams.live.com';
const chat = origin + '/api/chatsvc/consumer/v1/';
const app = '4b3e8f46-56d3-427f-b1e2-d239b2ea6bca';
const tenant = '9188040d-6c67-4c5b-b112-36a304b66dad';
const current = 'https://auth.fl.teams.microsoft.com/teams.auth.readwrite';
const older = 'service::api.fl.spaces.skype.com::MBI_SSL';
const group = '19:fixture-group@thread.v2';
const direct = '19:fixture-direct@unq.gbl.spaces';
const jwt = claims => ['e30', Buffer.from(JSON.stringify(claims)).toString('base64url'), 'fixture'].join('.');
const microsoftToken = 'fixture-microsoft-token';
const otherToken = 'fixture-other-account-token';
const chatToken = jwt({ skypeid: 'live:.cid.ada', display_name: 'Ada Fixture', rgn: 'amer' });
const inSeconds = seconds => String(Math.floor(Date.now() / 1000) + seconds);

const user = name => ({ homeAccountId: name + '-oid.' + tenant, environment: 'login.windows.net', realm: tenant, clientId: app });

// The msal-browser cache of the Teams web app. Each token is { of, scope, secret, expires }.
function msal({ users = ['ada'], active = 'ada', tokens = [{}], named = true, email } = {}) {
  const store = { 'msal.account.keys': users.map(name => 'account-' + name) };
  for (const name of users) {
    store['account-' + name] = { ...user(name), localAccountId: name + '-oid' };
    store['id-' + name] = { ...user(name), credentialType: 'IdToken', secret: jwt({ oid: name + '-oid', ...(named && { preferred_username: email || name + '@fixture.example' }) }) };
  }
  tokens.forEach(({ of = 'ada', scope = current, secret = microsoftToken, expires = 3600 }, index) => {
    store['access-' + index] = { ...user(of), credentialType: 'AccessToken', tokenType: 'Bearer', secret, target: scope, cachedAt: inSeconds(-60), expiresOn: inSeconds(expires) };
  });
  store['msal.token.keys.' + app] = { idToken: users.map(name => 'id-' + name), accessToken: tokens.map((_, index) => 'access-' + index), refreshToken: [] };
  if (active) store['msal.' + app + '.active-account-filters'] = { homeAccountId: user(active).homeAccountId, localAccountId: active + '-oid', tenantId: tenant };
  return store;
}

const conversations = [
  { id: group, type: 'Conversation', version: 3, threadProperties: { topic: 'Fixture group', threadType: 'chat', memberCount: '3', createdat: '1767348000000' },
    lastMessage: { id: '1767434400000', composetime: '2026-01-03T10:00:00.0000000Z', content: 'Private preview', imdisplayname: 'Ben' } },
  { id: '48:notifications', type: 'Conversation', threadProperties: { threadType: 'streamofnotifications' }, lastMessage: {} },
  { id: '48:notes', type: 'Conversation', threadProperties: { threadType: 'streamofnotes' }, lastMessage: {} },
  { id: direct, type: 'Conversation', threadProperties: { threadType: 'chat', createdat: 1767348000000 }, lastMessage: { composetime: '2026-01-01T10:00:00Z' } }
];
const mapped = (id, topic, type, created, updated) => ({ id, topic, title: topic, chat_type: type, created_at: created, ...(updated === undefined ? {} : { last_updated_at: updated }) });
const day = '2026-01-02T10:00:00.000Z';

const thread = { id: group, type: 'Thread', properties: { topic: 'Fixture group', threadType: 'chat', creator: '8:live:.cid.ada', createdat: '1767348000000' }, members: [
  { id: '8:live:.cid.ada', userLink: 'https://notifications.fixture.example/v1/users/8:live:.cid.ada', role: 'Admin' },
  { id: '8:live:.cid.ben', role: 'User', friendlyName: 'Ben Fixture' }] };

const message = (id, extra) => ({ id, conversationid: group, composetime: '2026-01-02T10:00:00.0000000Z', messagetype: 'RichText/Html', content: '<p>Hello</p>',
  from: chat + 'users/ME/contacts/8:live:.cid.ben', imdisplayname: 'Ben Fixture', properties: {}, clientmessageid: 'internal', ...extra });
const messages = [
  message('5', { messagetype: 'RichText/Media_Card', content: '<URIObject type="SWIFT.1"/>' }),
  message('4', { messagetype: 'Text', content: 'Plain', properties: { importance: 'high', subject: 'Fixture subject', edittime: '1767348000000' } }),
  message('3', { messagetype: 'ThreadActivity/AddMember', content: '<addmember/>' }),
  message('2', { content: '', properties: { deletetime: 1767348000000 } }),
  message('1', { messagetype: 'RichText' })
];

const answers = {
  'users/ME/conversations': { conversations, _metadata: { totalCount: 4, backwardLink: chat + 'users/ME/conversations?syncState=older' } },
  ['threads/' + encodeURIComponent(group)]: thread,
  ['users/ME/conversations/' + encodeURIComponent(group) + '/messages']: { messages, _metadata: {} }
};
const issued = { skypeToken: { skypetoken: chatToken, expiresIn: 86400 } };
const service = overrides => ({ url, method }) => {
  if (method === 'POST') return { json: issued, ...overrides?.exchange };
  const path = url.slice(chat.length).split('?')[0];
  return { json: answers[path], ...overrides?.chat };
};
const teams = options => createBoundReadPage({ app: 'teams', url: origin + '/v2/', localStorage: msal(), secrets: [microsoftToken, otherToken, chatToken], respond: service(), ...options });

const reads = {
  'teams.get_current_user': [{}],
  'teams.list_conversations': [{ page_size: 4 }, 'users/ME/conversations?view=msnp24Equivalent&pageSize=4&startTime=1&targetType=Thread%7CPassport'],
  'teams.get_conversation_details': [{ conversation_id: group }, 'threads/19%3Afixture-group%40thread.v2?view=msnp24Equivalent'],
  'teams.read_messages': [{ conversation_id: group }, 'users/ME/conversations/19%3Afixture-group%40thread.v2/messages?view=msnp24Equivalent|supportsMessageProperties&pageSize=20&startTime=1']
};
const results = {
  'teams.get_current_user': { user: { id: '8:live:.cid.ada', display_name: 'Ada Fixture', mail: 'ada@fixture.example' } },
  'teams.list_conversations': (list => ({ conversations: list, chats: list, count: 3, has_more: true }))([
    mapped(group, 'Fixture group', 'chat', day, '2026-01-03T10:00:00.000Z'),
    mapped('48:notes', '', 'streamofnotes', '', ''),
    mapped(direct, '', 'chat', day, '2026-01-01T10:00:00.000Z')]),
  'teams.get_conversation_details': { conversation: { ...mapped(group, 'Fixture group', 'chat', day), creator: '8:live:.cid.ada' }, members: [
    { user_id: '8:live:.cid.ada', display_name: '', roles: ['Admin'] }, { user_id: '8:live:.cid.ben', display_name: 'Ben Fixture', roles: ['User'] }] },
  'teams.read_messages': { count: 4, has_more: false, messages: [
    { id: '5', body: '<URIObject type="SWIFT.1"/>' },
    { id: '4', last_modified_at: day, importance: 'high', subject: 'Fixture subject', body_type: 'text', body: 'Plain' },
    { id: '2', deleted_at: day, body: '' },
    { id: '1' }
  ].map(expected => ({ created_at: day, last_modified_at: '', deleted_at: '', from: { user_id: '8:live:.cid.ben', display_name: 'Ben Fixture' },
    importance: '', subject: '', body_type: 'html', body: '<p>Hello</p>', ...expected })) }
};

const refused = async (options, slug, args, reason, code = 'RECIPE_DOM_FALLBACK_PENDING') => {
  const { result, requests } = await teams(options).invoke(slug, args);
  assert.deepEqual([result.success, result.code, result.reason, result.data], [false, code, reason, undefined], reason);
  return requests;
};

function assertExchange(request, version, bearer) {
  assert.deepEqual([request.source, request.method, request.url, request.body, request.credentials, request.mode, request.redirect],
    ['page', 'POST', `${origin}/api/auth/${version}/authz/consumer`, null, 'include', 'same-origin', 'manual']);
  assert.deepEqual(request.headers, { Accept: 'application/json', Authorization: 'Bearer ' + bearer, 'ms-teams-authz-type': 'TokenRefresh' });
}

for (const [slug, [args, path]] of Object.entries(reads)) {
  test(slug + ' exchanges the sign-in of the page and sends one request', async () => {
    const { result, requests } = await teams().checkGuards(slug, args);
    assert.deepEqual(result.data, results[slug]);
    assert.equal(requests.length, path ? 2 : 1);
    assertExchange(requests[0], 'v2.0', microsoftToken);
    if (!path) return;
    assert.deepEqual([requests[1].source, requests[1].method, requests[1].url, requests[1].redirect], ['page', 'GET', chat + path, 'manual']);
    assert.deepEqual(requests[1].headers, { Accept: 'application/json', Authentication: 'skypetoken=' + chatToken,
      'ms-ic3-product': 'tfl', 'ms-ic3-additional-product': 'Sfl' });
  });
}

test('the token belongs to the active account', async () => {
  const both = { users: ['ben', 'ada'], tokens: [{ of: 'ben', secret: otherToken }, {}] };
  const { result, requests } = await teams({ localStorage: msal(both) }).invoke('teams.get_current_user');
  assert.equal(result.data.user.mail, 'ada@fixture.example');
  assertExchange(requests[0], 'v2.0', microsoftToken);

  for (const [cache, reason, code] of [
    [{ ...both, active: null }, 'microsoft-account-ambiguous'],
    [{ users: ['ben', 'ada'], tokens: [{ of: 'ben', secret: otherToken }] }, 'microsoft-token-missing'],
    [{ tokens: [{ expires: 30 }, { scope: older }] }, 'microsoft-token-expired'],
    [{ tokens: [{ scope: older, expires: 30 }] }, 'microsoft-token-expired'],
    [{ tokens: [{ scope: 'https://graph.microsoft.com/User.Read' }] }, 'microsoft-token-missing'],
    [{ users: [], active: null, tokens: [] }, 'microsoft-signed-out', 'RECIPE_LOGGED_OUT']
  ]) {
    for (const [slug, [args]] of Object.entries(reads)) assert.deepEqual(await refused({ localStorage: msal(cache) }, slug, args, reason, code), []);
  }
});

test('the older exchange serves a page that caches only its token', async () => {
  const secret = 'fixture"compact=token';
  const page = teams({ localStorage: msal({ tokens: [{ scope: older, secret }] }), secrets: [secret, encodeURI(secret), chatToken],
    respond: service({ exchange: { json: { tokens: { skypeToken: chatToken, expiresIn: 86400 } } } }) });
  const { result, requests } = await page.invoke('teams.get_current_user');
  assert.deepEqual(result.data, results['teams.get_current_user']);
  assertExchange(requests[0], 'v1.0', 'fixture%22compact=token');
});

test('an answer that is not the requested data is refused', async () => {
  for (const json of [null, {}, { status: { code: 40120, text: 'Fixture' } }, { errorCode: 'UserLicenseNotPresentForbidden', message: 'Fixture' }, { skypeToken: { skypetoken: 7 } }]) {
    for (const [slug, [args]] of Object.entries(reads)) {
      assert.equal((await refused({ respond: service({ exchange: { json } }) }, slug, args, 'teams-chat-token-missing')).length, 1);
    }
  }
  for (const skypetoken of ['fixture-opaque', jwt({ rgn: 'amer' })]) {
    await refused({ respond: service({ exchange: { json: { skypeToken: { skypetoken } } } }) }, 'teams.get_current_user', {}, 'teams-user-id-missing');
  }
  const envelope = { errorCode: 403, message: 'Fixture' };
  for (const [slug, malformed] of Object.entries({
    'teams.list_conversations': [null, envelope, { conversations: {} }, { conversations: [{ threadProperties: {} }] }, { conversations: [null] }],
    'teams.read_messages': [null, envelope, { messages: 'none' }, { messages: [{ content: 'No ID' }] }],
    'teams.get_conversation_details': [null, envelope, { ...thread, id: direct }, { ...thread, members: undefined }, { ...thread, properties: undefined },
      { ...thread, members: [...thread.members, { userLink: thread.members[0].userLink, role: 'User' }] }]
  })) {
    for (const json of malformed) await refused({ respond: service({ chat: { json } }) }, slug, reads[slug][0], 'teams-response-shape');
  }
});

test('messages belong to the requested conversation', async () => {
  const link = id => 'https://notifications.fixture.example/v1/users/ME/conversations/' + id;
  const answer = extra => service({ chat: { json: { messages: [message('2', extra), message('1')] } } });
  const byLink = id => ({ conversationid: undefined, conversationLink: link(id) });
  for (const extra of [
    { conversationid: group + ';messageid=1', conversationLink: link(group + ';messageid=1') },
    byLink(group), byLink(group + ';messageid=1'), byLink(encodeURIComponent(group))
  ]) {
    for (const conversation_id of [group, group + ';messageid=1']) {
      const { result } = await teams({ respond: answer(extra) }).invoke('teams.read_messages', { conversation_id });
      assert.equal(result.data?.count, 2, JSON.stringify([extra, result.reason]));
    }
  }
  for (const extra of [{ conversationid: direct }, { conversationid: direct + ';messageid=1' }, byLink(direct), byLink(direct + ';messageid=1'), { conversationid: undefined }]) {
    await refused({ respond: answer(extra) }, 'teams.read_messages', { conversation_id: group }, 'teams-conversation-mismatch');
  }
});

test('a one-to-one chat from Skype is read under the ID of the other person', async () => {
  const skype = '19:fixture_skype@oneToOne.skype';
  const [ada, ben] = ['8:live:.cid.ada', '8:live:.cid.ben'];
  const link = id => ({ conversationid: undefined, conversationLink: chat + 'users/ME/conversations/' + id });
  const answer = (extra, members = [ada, ben], id = skype) => ({ url, method }) => method === 'POST' ? { json: issued } : url.includes('/threads/')
    ? { json: { id, properties: { threadType: 'chat' }, members: members.map(member => ({ id: member, role: 'Admin' })) } }
    : { json: { messages: [message('1', extra)] } };

  const args = { conversation_id: skype };
  for (const members of [[ada, ben], [ben, ada]]) {
    const { result, requests } = await teams({ respond: answer({ conversationid: ben }, members) }).checkGuards('teams.read_messages', args);
    assert.deepEqual([result.data.count, result.data.messages[0].body], [1, '<p>Hello</p>']);
    assert.deepEqual(requests.slice(1).map(({ method, url }) => [method, url]), [
      ['GET', chat + 'threads/19%3Afixture_skype%40oneToOne.skype?view=msnp24Equivalent'],
      ['GET', chat + 'users/ME/conversations/8%3Alive%3A.cid.ben/messages?view=msnp24Equivalent&pageSize=20&startTime=1']]);
  }
  for (const extra of [link(ben), { conversationid: skype }, link(skype)]) {
    const { result } = await teams({ respond: answer(extra) }).invoke('teams.read_messages', args);
    assert.equal(result.data?.count, 1, JSON.stringify([extra, result.reason]));
  }
  for (const id of [ada, group, '8:live:.cid.cy']) {
    await refused({ respond: answer({ conversationid: id }) }, 'teams.read_messages', args, 'teams-conversation-mismatch');
  }
  for (const [members, id, reason] of [
    [[ada], skype, 'teams-counterpart-missing'], [[ada, ben, '8:live:.cid.cy'], skype, 'teams-counterpart-missing'],
    [[ben], skype, 'teams-counterpart-missing'], [[ben, '8:live:.cid.cy'], skype, 'teams-counterpart-missing'],
    [[ada, ben], direct, 'teams-response-shape'], [[ada, undefined], skype, 'teams-response-shape']
  ]) {
    assert.equal((await refused({ respond: answer({ conversationid: ben }, members, id) }, 'teams.read_messages', args, reason)).length, 2);
  }
  await refused({ respond: service({ chat: { status: 404 } }) }, 'teams.read_messages', args, 'teams-conversation-not-found');
});

test('message properties are requested where the web app requests them', async () => {
  for (const [conversation_id, flag] of [['48:notes', '|supportsMessageProperties'], ['8:live:.cid.ben', ''], ['28:fixture-bot', '']]) {
    const page = teams({ respond: service({ chat: { json: { messages: [message('1', { conversationid: conversation_id })] } } }) });
    const { result, requests } = await page.invoke('teams.read_messages', { conversation_id });
    assert.equal(result.data?.count, 1);
    assert.equal(requests[1].url, `${chat}users/ME/conversations/${encodeURIComponent(conversation_id)}/messages?view=msnp24Equivalent${flag}&pageSize=20&startTime=1`);
  }
});

test('the user keeps an ID when Teams states no name or address', async () => {
  const skypetoken = jwt({ skypeid: 'live:.cid.ada', rgn: 'amer' });
  for (const [cache, signinname, mail] of [
    [msal(), 'alias@fixture.example', 'ada@fixture.example'],
    [msal({ named: false }), 'ada@fixture.example', 'ada@fixture.example'],
    [msal({ named: false }), undefined, '']
  ]) {
    const page = teams({ localStorage: cache, secrets: [microsoftToken, skypetoken], respond: service({ exchange: { json: { skypeToken: { skypetoken, signinname } } } }) });
    const { result } = await page.invoke('teams.get_current_user');
    assert.deepEqual(result.data, { user: { id: '8:live:.cid.ada', display_name: '', mail } });
  }
});

test('a page that names another account is refused', async () => {
  for (const query of ['?login_hint=ben@fixture.example', '?tenantId=' + tenant + '&loginHint=ben%40fixture.example']) {
    for (const [slug, [args]] of Object.entries(reads)) {
      assert.deepEqual(await refused({ url: origin + '/v2/' + query }, slug, args, 'teams-account-mismatch'), []);
    }
  }
  for (const query of ['?loginHint=Ada%40fixture.example', '?login_hint=']) {
    const { result } = await teams({ url: origin + '/v2/' + query }).invoke('teams.get_current_user');
    assert.deepEqual(result.data, results['teams.get_current_user']);
  }

  const plus = 'ada+work@fixture.example';
  for (const query of ['?login_hint=' + plus, '?loginHint=' + encodeURIComponent(plus)]) {
    const { result } = await teams({ url: origin + '/v2/' + query, localStorage: msal({ email: plus }) }).invoke('teams.get_current_user');
    assert.equal(result.data?.user.mail, plus, result.reason);
  }
  assert.deepEqual(await refused({ url: origin + '/v2/?login_hint=' + plus, localStorage: msal({ email: 'adawork@fixture.example' }) },
    'teams.get_current_user', {}, 'teams-account-mismatch'), []);
});

test('the exchange names the account when the sign-in has no username', async () => {
  const page = signinname => ({ url: origin + '/v2/?login_hint=ada@fixture.example', localStorage: msal({ named: false }),
    respond: request => request.method === 'POST' ? { json: { skypeToken: { skypetoken: chatToken, signinname } } } : service()(request) });
  for (const [slug, [args]] of Object.entries(reads)) {
    const { result } = await teams(page('Ada@fixture.example')).invoke(slug, args);
    assert.equal(result.success, true, slug + ' ' + result.reason);
    for (const signinname of ['ben@fixture.example', undefined]) {
      assert.equal((await refused(page(signinname), slug, args, 'teams-account-mismatch')).length, 1);
    }
  }
});

test('a missing conversation does not retire the read', async () => {
  for (const status of [404, 410]) {
    for (const slug of ['teams.get_conversation_details', 'teams.read_messages']) {
      await refused({ respond: service({ chat: { status } }) }, slug, { conversation_id: group }, 'teams-conversation-not-found');
    }
  }
});

test('invalid arguments send nothing', async () => {
  for (const [slug, args] of [
    ['teams.get_conversation_details', {}],
    ['teams.get_conversation_details', { conversation_id: 'Fixture group' }],
    ['teams.read_messages', { conversation_id: '../threads' }],
    ['teams.read_messages', { conversation_id: group, page_size: 201 }],
    ['teams.list_conversations', { page_size: 0 }],
    ['teams.list_conversations', { page_size: 51 }]
  ]) {
    // The two tiers name a schema failure differently, so each runs on its own.
    for (const tier of ['T1a', 'T1b']) {
      const { result, requests } = await teams().run(slug, args, { tier });
      assert.deepEqual([result.success, result.code, requests], [false, 'RECIPE_SCHEMA_INVALID', []], slug + ' ' + JSON.stringify(args));
    }
  }
});
