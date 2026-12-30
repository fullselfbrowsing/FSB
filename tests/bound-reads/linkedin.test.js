'use strict';

const assert = require('node:assert/strict');
const { test } = require('node:test');
const { createBoundReadPage } = require('../helpers/bound-read-harness.js');

const ME = 'urn:li:fsd_profile:ACoFixtureMe';
const FRIEND = 'urn:li:fsd_profile:ACoFixtureFriend';
const CONVERSATION = 'urn:li:msg_conversation:(' + ME + ',2-Zml4dHVyZQ==)';
const API = 'https://www.linkedin.com/voyager/api';
const QUERY = API + '/voyagerMessagingGraphQL/graphql?queryId=';
const MAILBOX = '&variables=(mailboxUrn:urn%3Ali%3Afsd_profile%3AACoFixtureMe)';
// LinkedIn's own page sends the "=" of a conversation ID as it is.
const THREAD = '&variables=(conversationUrn:urn%3Ali%3Amsg_conversation%3A%28urn%3Ali%3Afsd_profile%3AACoFixtureMe%2C2-Zml4dHVyZQ==%29)';
const PROFILE = API + '/identity/dash/profiles?q=memberIdentity&memberIdentity=grace-fixture'
  + '&decorationId=com.linkedin.voyager.dash.deco.identity.profile.WebTopCardCore-';

const text = value => ({ text: value, attributes: [] });
const image = name => ({ rootUrl: 'https://media.example/' + name + '-', artifacts: [
  { width: 100, fileIdentifyingUrlPathSegment: '100' }, { width: 400, fileIdentifyingUrlPathSegment: '400' },
  { width: 200, fileIdentifyingUrlPathSegment: '200' }
] });
const person = (urn, first, last) => ({ hostIdentityUrn: urn, participantType: { organization: null, custom: null, agent: null,
  member: { firstName: text(first), lastName: text(last), profilePicture: image(first) } } });
const page = (urn, type) => ({ hostIdentityUrn: urn, participantType: { member: null, organization: null, custom: null, agent: null, ...type } });
const ada = person(ME, 'Ada', 'Fixture');
const grace = person(FRIEND, 'Grace', 'Fixture');

const me = {
  plainId: 4242, premiumSubscriber: true,
  miniProfile: {
    firstName: 'Ada', lastName: 'Fixture', occupation: 'Engineer', publicIdentifier: 'ada-fixture',
    entityUrn: 'urn:li:fs_miniProfile:ACoFixtureMe', dashEntityUrn: ME,
    picture: { 'com.linkedin.common.VectorImage': image('Ada') }
  }
};
const profile = {
  firstName: 'Grace', lastName: 'Fixture', headline: 'Admiral', publicIdentifier: 'grace-fixture', entityUrn: FRIEND,
  profilePicture: { displayImageReference: { vectorImage: image('Grace') } },
  geoLocation: { geo: { defaultLocalizedNameWithoutCountryName: 'Arlington', country: { defaultLocalizedName: 'United States' } } },
  premium: true, influencer: false, creator: true, memberRelationship: { internal: true }
};
const message = (id, extra) => ({
  entityUrn: 'urn:li:msg_message:(' + ME + ',2-' + id + ')', deliveredAt: 1782864000123, subject: null, body: text('Hello'),
  sender: grace, conversation: { entityUrn: CONVERSATION }, backendConversationUrn: 'urn:li:messagingThread:2-Zml4dHVyZQ==', ...extra
});
const conversation = (extra, id) => ({
  entityUrn: id ? 'urn:li:msg_conversation:(' + ME + ',2-' + id + ')' : CONVERSATION, title: null, read: false,
  notificationStatus: 'ACTIVE', lastActivityAt: 1782864000999, conversationParticipants: [grace, ada],
  messages: { elements: [message('last')] }, ...extra
});
const rows = (field, elements) => ({ data: { [field]: { metadata: { newSyncToken: 'fixture' }, elements } } });
const conversations = (...elements) => rows('messengerConversationsBySyncToken', elements);
const messages = (...elements) => rows('messengerMessagesBySyncToken', elements);
const counts = (...elements) => rows('messengerMailboxCountsByMailbox', elements);

// Answers /me with the signed-in member and every other route with one fixture.
const answer = (fixture, member = me) => request => request.url === API + '/me' ? { json: member } : fixture;
const respond = request => {
  if (request.url === API + '/me') return { json: me };
  if (request.url.startsWith(PROFILE)) return { json: { elements: [profile] } };
  if (request.url.startsWith(QUERY + 'messengerConversations.')) return { json: conversations(conversation()) };
  if (request.url.startsWith(QUERY + 'messengerMessages.')) return { json: messages(message('one')) };
  if (request.url.startsWith(QUERY + 'messengerMailboxCounts.')) return { json: counts({ category: 'INBOX', unreadConversationCount: 3 }) };
};
const createPage = options => createBoundReadPage({
  app: 'linkedin', url: 'https://www.linkedin.com/feed/', cookies: 'lang=v=2&lang=en-us; JSESSIONID="ajax:7301"',
  secrets: ['ajax:7301'], respond, ...options
});
const linkedin = createPage();

const READS = {
  'linkedin.get_current_user': {},
  'linkedin.get_user_profile': { public_identifier: 'grace-fixture' },
  'linkedin.list_conversations': {},
  'linkedin.get_conversation_messages': { conversation_urn: CONVERSATION },
  'linkedin.get_mailbox_counts': {}
};
const MESSAGING = ['linkedin.list_conversations', 'linkedin.get_conversation_messages', 'linkedin.get_mailbox_counts'];
const OF_THE_MEMBER = ['linkedin.get_current_user', ...MESSAGING];

async function refuses(slug, reason, overrides, { args = READS[slug], code = 'RECIPE_DOM_FALLBACK_PENDING', sent, on = linkedin } = {}) {
  const { result, requests } = await on.invoke(slug, args, overrides);
  assert.equal(result.success, false, slug + ' must refuse: ' + reason);
  assert.equal(result.code, code, slug + ' ' + JSON.stringify(result));
  if (reason) assert.equal(result.reason, reason, slug);
  assert.equal(result.data, undefined);
  if (sent !== undefined) assert.equal(requests.length, sent, slug + ' ' + reason);
  return requests;
}

test('every read passes the shared guards and sends only its own requests', async () => {
  const expected = {
    'linkedin.get_current_user': [API + '/me'],
    'linkedin.get_user_profile': [PROFILE + '18'],
    'linkedin.list_conversations': [API + '/me', QUERY + 'messengerConversations.0d5e6781bbee71c3e51c8843c6519f48' + MAILBOX],
    'linkedin.get_conversation_messages': [API + '/me', QUERY + 'messengerMessages.5846eeb71c981f11e0134cb6626cc314' + THREAD],
    'linkedin.get_mailbox_counts': [API + '/me', QUERY + 'messengerMailboxCounts.fc528a5a81a76dff212a4a3d2d48e84b' + MAILBOX]
  };
  for (const [slug, args] of Object.entries(READS)) {
    const { requests } = await linkedin.checkGuards(slug, args);
    assert.deepEqual(requests.map(request => request.url), expected[slug]);
    for (const request of requests) {
      const messaging = request.url.startsWith(QUERY);
      assert.equal(request.method, 'GET');
      assert.equal(request.source, 'page');
      assert.equal(request.credentials, 'include');
      assert.deepEqual(request.headers, {
        Accept: messaging ? 'application/graphql' : 'application/json', 'csrf-token': 'ajax:7301',
        'x-restli-protocol-version': '2.0.0', ...(messaging ? {} : { 'x-li-lang': 'en_US' })
      });
    }
  }
});

test('returns the signed-in member', async () => {
  const { result } = await linkedin.invoke('linkedin.get_current_user', {});
  assert.deepEqual(result.data, { user: {
    plain_id: 4242, first_name: 'Ada', last_name: 'Fixture', occupation: 'Engineer', public_identifier: 'ada-fixture',
    profile_urn: ME, profile_picture_url: 'https://media.example/Ada-400', is_premium: true
  } });
});

test('returns a profile by its public name or its ID', async () => {
  const expected = { profile: {
    first_name: 'Grace', last_name: 'Fixture', headline: 'Admiral', public_identifier: 'grace-fixture', profile_urn: FRIEND,
    profile_picture_url: 'https://media.example/Grace-400', location: 'Arlington', country: 'United States',
    is_premium: true, is_influencer: false, is_creator: true
  } };
  for (const identifier of ['grace-fixture', 'Grace-Fixture', 'ACoFixtureFriend']) {
    const { result } = await linkedin.invoke('linkedin.get_user_profile', { public_identifier: identifier },
      { respond: () => ({ json: { elements: [profile] } }) });
    assert.deepEqual(result.data, expected);
  }
  for (const identifier of ['jos\u00e9-fixture', 'jos%C3%A9-fixture']) {
    const { result, requests } = await linkedin.invoke('linkedin.get_user_profile', { public_identifier: identifier },
      { respond: () => ({ json: { elements: [{ ...profile, publicIdentifier: 'jos\u00e9-fixture' }] } }) });
    assert.equal(result.success, true);
    assert.match(requests[0].url, /&memberIdentity=jos%C3%A9-fixture&/);
  }
});

test('sets each flag only when LinkedIn does', async () => {
  for (const premiumSubscriber of [false, undefined]) {
    const { result } = await linkedin.invoke('linkedin.get_current_user', {}, { respond: answer(undefined, { ...me, premiumSubscriber }) });
    assert.equal(result.data.user.is_premium, false);
  }
  for (const set of ['premium', 'influencer', 'creator', 'none']) {
    for (const unset of [false, undefined]) {
      const flag = name => name === set || unset;
      const { result } = await linkedin.invoke('linkedin.get_user_profile', READS['linkedin.get_user_profile'], { respond: () => ({ json: {
        elements: [{ ...profile, premium: flag('premium'), influencer: flag('influencer'), creator: flag('creator') }] } }) });
      const { is_premium: premium, is_influencer: influencer, is_creator: creator } = result.data.profile;
      assert.deepEqual({ premium, influencer, creator },
        { premium: set === 'premium', influencer: set === 'influencer', creator: set === 'creator' });
    }
  }
  for (const read of [false, undefined]) {
    const { result } = await linkedin.invoke('linkedin.list_conversations', {}, { respond: answer({ json: conversations(conversation({ read })) }) });
    assert.equal(result.data.conversations[0].is_read, false);
  }
});

test('lists conversations with their title, last message and participants', async () => {
  const { result } = await linkedin.invoke('linkedin.list_conversations', {}, { respond: answer({ json: conversations(
    conversation(),
    conversation({ title: 'Fixture group', read: true, notificationStatus: 'MUTE', messages: { elements: [] } }, 'group'),
    conversation({ conversationParticipants: [
      ada, page('urn:li:fsd_company:77', { organization: { name: text('Fixture Works'), logo: image('Works') } }),
      page('urn:li:msg_sponsoredParticipant:1', { custom: { name: text('Fixture Ads'), image: image('Ads') } }),
      page('urn:li:fsd_agent:1', { agent: { name: text('Fixture Agent'), profilePicture: image('Agent') } })
    ] }, 'pages'),
    conversation({ conversationParticipants: [ada] }, 'self')
  ) }) });
  const people = {
    ada: { name: 'Ada Fixture', profile_urn: ME, profile_picture_url: 'https://media.example/Ada-400' },
    grace: { name: 'Grace Fixture', profile_urn: FRIEND, profile_picture_url: 'https://media.example/Grace-400' }
  };
  const [direct, group, pages, self] = result.data.conversations;
  assert.equal(result.data.may_have_more, false);
  assert.deepEqual(direct, {
    conversation_urn: CONVERSATION, title: 'Grace Fixture', last_message_text: 'Hello', last_message_at: 1782864000123,
    is_read: false, notification_status: 'ACTIVE', participants: [people.grace, people.ada]
  });
  assert.deepEqual([group.title, group.is_read, group.notification_status, group.last_message_text, group.last_message_at],
    ['Fixture group', true, 'MUTE', '', 1782864000999]);
  assert.equal(pages.title, 'Fixture Works, Fixture Ads, Fixture Agent');
  assert.deepEqual(pages.participants.slice(1).map(item => item.profile_picture_url),
    ['Works', 'Ads', 'Agent'].map(name => 'https://media.example/' + name + '-400'));
  assert.equal(self.title, 'Ada Fixture');
});

test('returns the messages of one conversation', async () => {
  const { conversation: _omitted, ...withoutConversation } = message('two', { subject: 'Offer', sender: ada });
  const { result } = await linkedin.invoke('linkedin.get_conversation_messages', READS['linkedin.get_conversation_messages'],
    { respond: answer({ json: messages(message('one'), withoutConversation) }) });
  assert.deepEqual(result.data, { may_have_more: false, messages: [
    { message_urn: 'urn:li:msg_message:(' + ME + ',2-one)', text: 'Hello', sender_name: 'Grace Fixture',
      sender_profile_urn: FRIEND, delivered_at: 1782864000123, subject: '' },
    { message_urn: 'urn:li:msg_message:(' + ME + ',2-two)', text: 'Hello', sender_name: 'Ada Fixture',
      sender_profile_urn: ME, delivered_at: 1782864000123, subject: 'Offer' }
  ] });
  const { requests } = await linkedin.invoke('linkedin.get_conversation_messages',
    { conversation_urn: CONVERSATION.replace('Zml4dHVyZQ', 'a+b/c_d-e') }, { respond: answer({ json: messages() }) });
  assert.match(requests[1].url, /%2C2-a%2Bb%2Fc_d-e==%29\)$/);
});

test('returns the unread counts', async () => {
  const { result } = await linkedin.invoke('linkedin.get_mailbox_counts', {}, { respond: answer({ json: counts(
    { category: 'INBOX', unreadConversationCount: 3 }, { category: 'MESSAGE_REQUEST_PENDING', unreadConversationCount: 0 }) }) });
  assert.deepEqual(result.data, { counts: [
    { category: 'INBOX', unread_count: 3 }, { category: 'MESSAGE_REQUEST_PENDING', unread_count: 0 }] });
});

test('accepts empty lists and says when LinkedIn may have more', async () => {
  const lists = { 'linkedin.list_conversations': ['conversations', conversations, id => conversation({}, id)],
    'linkedin.get_conversation_messages': ['messages', messages, id => message(id)] };
  for (const [slug, [field, wrap, row]] of Object.entries(lists)) {
    for (const [length, more] of [[0, false], [19, false], [20, true]]) {
      const { result } = await linkedin.invoke(slug, READS[slug],
        { respond: answer({ json: wrap(...Array.from({ length }, (_value, index) => row('n' + index))) }) });
      assert.equal(result.data[field].length, length);
      assert.equal(result.data.may_have_more, more);
    }
  }
});

test('refuses invalid arguments before any request', async () => {
  for (const identifier of ['a/b', 'a b', 'a?b', '..%2Fme', '%', '%25']) {
    await refuses('linkedin.get_user_profile', 'linkedin-public-identifier-invalid', {},
      { args: { public_identifier: identifier }, code: 'RECIPE_SCHEMA_INVALID', sent: 0 });
  }
  // An ID that names no conversation reads back as an empty one, so an ID with other characters must stop here.
  for (const urn of ['urn:li:msg_conversation:fixture', CONVERSATION + ',extra:1', CONVERSATION.replace('2-', '2-),x:('),
    CONVERSATION.replaceAll('=', '%3D'), CONVERSATION.replace('==', '\u2026'), encodeURIComponent(CONVERSATION)]) {
    await refuses('linkedin.get_conversation_messages', 'linkedin-conversation-urn-invalid', {},
      { args: { conversation_urn: urn }, code: 'RECIPE_SCHEMA_INVALID', sent: 0 });
  }
});

test('reports a signed-out browser', async () => {
  for (const slug of Object.keys(READS)) {
    await refuses(slug, 'linkedin-signed-out', {}, { code: 'RECIPE_LOGGED_OUT', sent: 0, on: createPage({ cookies: 'lang=en' }) });
  }
  for (const slug of OF_THE_MEMBER) {
    for (const status of [401, 403]) {
      await refuses(slug, 'linkedin-signed-out', { respond: () => ({ status }) }, { code: 'RECIPE_LOGGED_OUT', sent: 1 });
    }
    await refuses(slug, undefined, { respond: () => ({ type: 'opaqueredirect' }) }, { code: 'RECIPE_LOGGED_OUT', sent: 1 });
  }
});

test('stops when the page shows another member', async () => {
  const embedded = (request, data) => '<code id="datalet-bpr-guid-1">{"request":"/voyager/api/other","status":200,"body":"bpr-guid-1"}</code>'
    + '<code id="bpr-guid-1">{"data":{"*miniProfile":"urn:li:fs_miniProfile:ACoUnrelated"}}</code>'
    + '<code id="datalet-bpr-guid-2">' + JSON.stringify({ request, status: 200, body: 'bpr-guid-2' }) + '</code>'
    + '<code id="bpr-guid-2">' + JSON.stringify({ data, included: [] }) + '</code>';
  const shapes = id => [{ '*miniProfile': 'urn:li:fs_miniProfile:' + id }, { miniProfile: { entityUrn: 'urn:li:fs_miniProfile:' + id } }];
  for (const slug of OF_THE_MEMBER) {
    for (const data of shapes('ACoFixtureOther')) {
      await refuses(slug, 'linkedin-account-mismatch', {}, { sent: 1, on: createPage({ html: embedded('/voyager/api/me', data) }) });
    }
    for (const data of [...shapes('ACoFixtureMe'), {}]) {
      const { result } = await createPage({ html: embedded('/voyager/api/me', data) }).invoke(slug, READS[slug]);
      assert.equal(result.success, true, JSON.stringify(result));
    }
  }
});

test('stops when LinkedIn does not name the member', async () => {
  const { dashEntityUrn: _omitted, ...miniProfile } = me.miniProfile;
  for (const member of [{}, [], { ...me, miniProfile }, { ...me, miniProfile: { ...miniProfile, dashEntityUrn: 'urn:li:fsd_company:1' } }]) {
    for (const slug of OF_THE_MEMBER) {
      await refuses(slug, 'linkedin-member-missing', { respond: answer(undefined, member) }, { sent: 1 });
    }
  }
});

test('reads only the conversations of the signed-in member', async () => {
  const slug = 'linkedin.get_conversation_messages';
  const other = CONVERSATION.replace('ACoFixtureMe', 'ACoFixtureOther');
  await refuses(slug, 'linkedin-conversation-of-another-member', {}, { args: { conversation_urn: other }, sent: 1 });
  await refuses('linkedin.list_conversations', 'linkedin-conversation-mismatch',
    { respond: answer({ json: conversations(conversation(), conversation({ entityUrn: other })) }) });
  for (const row of [
    message('one', { conversation: { entityUrn: CONVERSATION.replace('2-', '2-other') } }),
    message('one', { conversation: null, backendConversationUrn: 'urn:li:messagingThread:2-other' }),
    message('one', { conversation: null, backendConversationUrn: null }),
    message('one', { entityUrn: 'urn:li:msg_message:(urn:li:fsd_profile:ACoFixtureOther,2-one)' })
  ]) {
    await refuses(slug, 'linkedin-message-mismatch', { respond: answer({ json: messages(message('zero'), row) }) });
  }
});

test('refuses error envelopes and malformed answers', async () => {
  const fields = { 'linkedin.list_conversations': 'messengerConversationsBySyncToken',
    'linkedin.get_conversation_messages': 'messengerMessagesBySyncToken', 'linkedin.get_mailbox_counts': 'messengerMailboxCountsByMailbox' };
  for (const slug of MESSAGING) {
    for (const json of [{ ...rows(fields[slug], []), errors: [{ message: 'fixture' }] }, {}, [], { data: null },
      rows('messengerOther', []), rows(fields[slug], null), rows(fields[slug], [null])]) {
      await refuses(slug, 'linkedin-messaging-shape-mismatch', { respond: answer({ json }) });
    }
  }
  for (const row of [{ category: 'INBOX' }, { category: 'INBOX', unreadConversationCount: '3' }, { unreadConversationCount: 3 }]) {
    await refuses('linkedin.get_mailbox_counts', 'linkedin-mailbox-count-shape-mismatch', { respond: answer({ json: counts(row) }) });
  }
  for (const [json, reason] of [
    [{}, 'linkedin-profile-shape-mismatch'], [{ elements: [] }, 'linkedin-profile-not-found'],
    [{ elements: [{ ...profile, publicIdentifier: 'someone-else' }] }, 'linkedin-profile-mismatch'],
    [{ elements: [null] }, 'linkedin-profile-mismatch'], [{ elements: [profile, profile] }, 'linkedin-profile-mismatch']
  ]) {
    await refuses('linkedin.get_user_profile', reason, { respond: () => ({ json }) }, { sent: 1 });
  }
});

test('tries the next reviewed version only when LinkedIn no longer serves one', async () => {
  const versions = {
    'linkedin.list_conversations': [conversations(conversation()), ['messengerConversations.0d5e6781bbee71c3e51c8843c6519f48',
      'messengerConversations.05bbed349f58585b3270fc478e2fc81c'], 'linkedin-conversations-unavailable'],
    'linkedin.get_conversation_messages': [messages(message('one')), ['messengerMessages.5846eeb71c981f11e0134cb6626cc314',
      'messengerMessages.b88ffdf26effae7a346a4df9ee0e764c'], 'linkedin-messages-unavailable'],
    'linkedin.get_mailbox_counts': [null, ['messengerMailboxCounts.fc528a5a81a76dff212a4a3d2d48e84b'], 'linkedin-mailbox-counts-unavailable'],
    'linkedin.get_user_profile': [{ elements: [profile] }, ['WebTopCardCore-18', 'WebTopCardCore-19'], 'linkedin-profile-unavailable']
  };
  for (const [slug, [json, names, reason]] of Object.entries(versions)) {
    const tried = requests => requests.map(request => request.url).filter(url => url !== API + '/me')
      .map(url => names.find(name => url.includes(name)));
    for (const status of [400, 404, 410, 500]) {
      if (json) {
        const { result, requests } = await linkedin.invoke(slug, READS[slug],
          { respond: request => request.url.includes(names[0]) ? { status } : answer({ json })(request) });
        assert.equal(result.success, true, JSON.stringify(result));
        assert.deepEqual(tried(requests), names);
      }
      // A 410 must not reach the router, which would switch the read off for the session.
      assert.deepEqual(tried(await refuses(slug, reason, { respond: answer({ status }) })), names);
    }
    for (const [status, code] of [[401, 'RECIPE_LOGGED_OUT'], [429, 'RECIPE_RATE_LIMITED'], [503, 'RECIPE_HTTP_5XX']]) {
      assert.deepEqual(tried(await refuses(slug, undefined, { respond: answer({ status }) }, { code })), names.slice(0, 1));
    }
  }
});

test('tells a hidden profile from a lost session', async () => {
  const slug = 'linkedin.get_user_profile';
  await refuses(slug, 'linkedin-profile-unavailable', { respond: answer({ status: 403 }) }, { sent: 2 });
  await refuses(slug, 'linkedin-signed-out', { respond: () => ({ status: 403 }) }, { code: 'RECIPE_LOGGED_OUT', sent: 2 });
});

test('allows only the reviewed queries on the messaging and profile routes', () => {
  const allows = (slug, url) => Boolean(globalThis.FsbPageKit.matchRequest(linkedin.handlers[slug].boundRead.requests, { url }, 'https://www.linkedin.com'));
  for (const slug of Object.keys(READS)) {
    // LinkedIn's web client also changes data with a GET to this route.
    assert.equal(allows(slug, QUERY + 'messengerConversations.0000000000000000000000000000000a' + MAILBOX), false);
    assert.equal(allows(slug, API + '/voyagerMessagingGraphQL/graphql?variables=()'), false);
    assert.equal(allows(slug, API + '/identity/dash/profiles?q=viewee&decorationId=com.linkedin.voyager.dash.deco.identity.profile.WebTopCardCore-18'), false);
    assert.equal(allows(slug, QUERY + 'messengerMessages.5846eeb71c981f11e0134cb6626cc314' + THREAD), slug === 'linkedin.get_conversation_messages');
  }
});
