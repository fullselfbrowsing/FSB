'use strict';

const assert = require('node:assert/strict');
const { test } = require('node:test');
const { createBoundReadPage } = require('../helpers/bound-read-harness.js');

// Routes, the login cookie and the chat fields follow the site's public scripts of 2026-12-14
// (manifest.js and accountNg.js). The card, renewal and area fields follow the vendored plugin. Every value is invented.
const WAPI = 'https://wapi.craigslist.org/web/v8';
const CAPI = 'https://capi.craigslist.org/web/v8';
const USER = 'craigslist.get_current_user';
const CARDS = 'craigslist.list_payment_cards';
const RENEWABLE = 'craigslist.list_renewable_postings';
const CHATS = 'craigslist.list_chat_conversations';
const MESSAGES = 'craigslist.get_chat_messages';
const TOKEN = 'chat-access-token-that-stays-in-the-page';
const cookies = 'cl_b=4|fixture; cl_login=4711%3Aada%40fixture.example; cl_def_hp=fixture';

const message = (messageId, role, content, extra) => ({ messageId, chatId: '7001', timestamp: 1798000000, type: 'text', role, content, ...extra });
const chat = extra => ({
  chatId: '7001', accessToken: TOKEN, postingId: 7800000001, postingLabel: 'Oak desk', postingUrl: 'https://fixture.craigslist.org/fuo/d/7800000001.html',
  postingImageIds: '3:fixture', posterHandle: 'Ada', responderHandle: 'Ben', role: 'poster', lastModified: '9002', lastRead: '9001',
  expirationTime: 1799000000, unreadCount: 2, favorite: false, hidden: false, messageTTLDays: 30,
  lastUserMessage: message('9002', 'responder', 'Is it still\r\navailable?'), ...extra
});
const chats = [
  chat(),
  chat({ chatId: '9007199254740993', postingId: '7800000002', postingLabel: 'Lamp', role: 'responder', hidden: true, unreadCount: 0,
    lastUserMessage: message('9005', 'poster', '3:fixture_image', { type: 'image', chatId: '9007199254740993' }) }),
  chat({ chatId: '7003', postingLabel: 'Chair', lastUserMessage: null })
];
const messages = [
  message('9001', 'poster', 'Hello'),
  message('9002', 'responder', 'Is it still\r\navailable?'),
  message('9003', 'poster', '9002', { type: 'receipt' }),
  message('9004', 'responder', '3:fixture_image', { type: 'image' }),
  message('9006', 'poster', '+1', { type: 'reaction', refId: '9002' }),
  message('9007', 'poster', '1', { type: 'hide' }),
  message('9007199254740993', 'system', 'This posting was removed', { type: 'system' })
];
const card = { id: 'card-1', card_vendor_name: 'Visa', card_number_last_four: '4242', card_expire_date: '0929', first_name: 'Ada', last_name: 'Fixture',
  address: '1 Test St', city: 'Oakville', subnational: 'CA', postal_code: '90001', country: 'US', is_default: 1, is_expired: 0, internal_ref: 'unreturned' };

const answers = {
  [WAPI + '/user/info']: { apiVersion: 'v8', userEmail: 'Ada@fixture.example', defaultAreaId: 3, passwordless: 1, forumHandle: null },
  [WAPI + '/user/billing/payment-cards']: { items: [card, { ...card, id: 'card-2', is_default: 0, is_expired: 1 }], can_bulk_post: true },
  [WAPI + '/postings/bulk-action/renew/list']: { ids: [7800000001, '7800000002'], uuids: ['uuid-1', 'uuid-2'] },
  [CAPI + '/chat']: { items: chats, postingCount: 2 },
  [CAPI + '/chat/7001']: { items: messages }
};
const envelope = data => ({ json: { apiVersion: 8, data, errors: [] } });

// changed maps a route to { data } for the body or to a whole response fixture.
function pageFor(changed = {}, options = {}) {
  return createBoundReadPage({
    app: 'craigslist', url: 'https://accounts.craigslist.org/login/home?show_tab=postings', cookies, secrets: [TOKEN],
    respond({ url }) {
      const route = url.replace(/\?lang=en$/, '');
      const change = changed[route];
      if (change) return change.data === undefined ? change : envelope(change.data);
      return route in answers ? envelope(answers[route]) : undefined;
    },
    ...options
  });
}

async function refuses(slug, args, page, expected, requestCount) {
  const { result, requests } = await page.invoke(slug, args);
  assert.equal(result.success, false, JSON.stringify(expected));
  assert.equal(result.data, undefined);
  for (const [key, value] of Object.entries(expected)) assert.equal(result[key], value);
  if (requestCount !== undefined) assert.equal(requests.length, requestCount);
}

const projected = {
  [USER]: { userId: '4711', email: 'ada@fixture.example', defaultAreaId: 3 },
  [CARDS]: { canBulkPost: true, cards: [['card-1', true, false], ['card-2', false, true]].map(([id, isDefault, isExpired]) => ({
    id, cardVendorName: 'Visa', cardNumberLastFour: '4242', cardExpireDate: '0929', firstName: 'Ada', lastName: 'Fixture', address: '1 Test St',
    city: 'Oakville', subnational: 'CA', postalCode: '90001', country: 'US', isDefault, isExpired })) },
  [RENEWABLE]: { ids: [7800000001, 7800000002], uuids: ['uuid-1', 'uuid-2'] },
  [CHATS]: { postingCount: 2, conversations: [
    { conversationId: 7001, postingId: 7800000001, postingTitle: 'Oak desk', otherPartyName: 'Ben', lastMessageDate: '2026-12-23T04:26:40.000Z',
      lastMessagePreview: 'Is it still\navailable?', unreadCount: 2, isArchived: false },
    { conversationId: '9007199254740993', postingId: 7800000002, postingTitle: 'Lamp', otherPartyName: 'Ada', lastMessageDate: '2026-12-23T04:26:40.000Z',
      lastMessagePreview: '[image]', unreadCount: 0, isArchived: true },
    { conversationId: 7003, postingId: 7800000001, postingTitle: 'Chair', otherPartyName: 'Ben', lastMessageDate: '', lastMessagePreview: '',
      unreadCount: 2, isArchived: false }] },
  [MESSAGES]: { messages: [
    { messageId: 9001, senderName: 'Ada', text: 'Hello', isFromMe: true },
    { messageId: 9002, senderName: 'Ben', text: 'Is it still\navailable?', isFromMe: false },
    { messageId: 9004, senderName: 'Ben', text: '[image]', isFromMe: false },
    { messageId: '9007199254740993', senderName: 'system', text: 'This posting was removed', isFromMe: false }
  ].map(item => ({ ...item, conversationId: 7001, date: '2026-12-23T04:26:40.000Z' })) }
};
const routes = {
  [USER]: ['/user/info'], [CARDS]: ['/user/billing/payment-cards'], [RENEWABLE]: ['/postings/bulk-action/renew/list'],
  [CHATS]: ['/chat'], [MESSAGES]: ['/chat', '/chat/7001']
};
const argsFor = slug => slug === MESSAGES ? { conversation_id: 7001 } : {};

test('Craigslist reads send the site\'s own requests and return only the promised fields', async () => {
  for (const [slug, paths] of Object.entries(routes)) {
    const { result, requests } = await pageFor().checkGuards(slug, argsFor(slug));
    assert.deepEqual(result.data, projected[slug], slug);
    const base = paths[0] === '/chat' ? CAPI : WAPI;
    assert.deepEqual(requests, paths.map(path => ({ source: 'page', url: base + path + '?lang=en', method: 'GET',
      headers: { Accept: 'application/json' }, body: null, credentials: 'include', mode: 'cors', redirect: 'manual' })), slug);
  }
});

test('Craigslist reads need the signed-in user and stop when the user changes', async () => {
  for (const slug of Object.keys(routes)) {
    const args = argsFor(slug);
    await refuses(slug, args, pageFor({}, { cookies: 'cl_b=4|fixture' }), { code: 'RECIPE_LOGGED_OUT' }, 0);
    // An expired session answers 401 while the login cookie is still there.
    await refuses(slug, args, pageFor({}, { respond: () => ({ status: 401, json: { data: { items: [] }, errors: [{ message: 'no session' }] } }) }),
      { code: 'RECIPE_LOGGED_OUT' }, 1);
    const document = { cookie: cookies };
    const switched = pageFor({}, { document, respond({ url }) {
      document.cookie = 'cl_login=4712%3Aeve%40fixture.example';
      return envelope(answers[url.replace(/\?lang=en$/, '')]);
    } });
    for (const tier of ['T1b', 'T1a']) {
      document.cookie = cookies;
      const { result, requests } = await switched.run(slug, args, { tier });
      assert.equal(result.reason, 'craigslist-account-changed', slug);
      assert.equal(result.data, undefined);
      assert.equal(requests.length, 1);
    }
  }
  for (const data of [{ userEmail: 'eve@fixture.example', defaultAreaId: 3 }, { defaultAreaId: 3 }]) {
    await refuses(USER, {}, pageFor({ [WAPI + '/user/info']: { data } }), { reason: 'craigslist-account-mismatch' });
  }
});

test('Craigslist reads refuse an error envelope and an unknown shape', async () => {
  for (const [slug, paths] of Object.entries(routes)) {
    const url = (paths[0] === '/chat' ? CAPI : WAPI) + paths.at(-1);
    const args = argsFor(slug);
    await refuses(slug, args, pageFor({ [url]: { json: { data: answers[url], errors: [{ message: 'fixture' }] } } }), { reason: 'craigslist-api-errors' });
    await refuses(slug, args, pageFor({ [url]: { json: { apiVersion: 8, errors: [] } } }), { reason: 'craigslist-api-data-missing' });
    if (slug !== USER) await refuses(slug, args, pageFor({ [url]: { data: {} } }), { reason: 'craigslist-api-shape-mismatch' });
  }
  const chatRow = extra => ({ items: [chat(extra)], postingCount: 1 });
  const messageRow = extra => ({ items: [messages[0], { ...messages[1], ...extra }] });
  const cases = [
    [RENEWABLE, WAPI + '/postings/bulk-action/renew/list', [{ ids: [7800000001] }, { ids: ['new'], uuids: ['uuid-1'] }, { ids: [1], uuids: [null] }]],
    [CARDS, WAPI + '/user/billing/payment-cards', [{ items: [null] }, { items: [{ ...card, id: undefined }] },
      { items: [{ ...card, card_number_last_four: undefined }] }]],
    // The first row has no last message, whose own chatId would refuse the row too. The last row has the field names of the
    // vendored plugin, which the site does not send.
    [CHATS, CAPI + '/chat', [chatRow({ chatId: 7001, lastUserMessage: null }), chatRow({ role: 'owner' }), chatRow({ lastUserMessage: { chatId: '7001', type: 'text' } }),
      chatRow({ lastUserMessage: message('9005', 'poster', 'From another chat', { chatId: '7003' }) }), chatRow({ postingId: null }),
      chatRow({ postingLabel: undefined }), chatRow({ posterHandle: undefined }), chatRow({ responderHandle: undefined }), chatRow({ unreadCount: '2' }),
      { items: [{ conversationId: 7001, postingId: 7800000001, postingTitle: 'Oak desk', otherPartyName: 'Ben' }], postingCount: 1 }]],
    [MESSAGES, CAPI + '/chat/7001', [messageRow({ chatId: '7003' }), messageRow({ role: 'owner' }), messageRow({ timestamp: null }),
      messageRow({ content: undefined }), messageRow({ type: undefined }), messageRow({ messageId: 9002 })]]
  ];
  for (const [slug, url, bodies] of cases) {
    for (const data of bodies) await refuses(slug, argsFor(slug), pageFor({ [url]: { data } }), { reason: 'craigslist-api-shape-mismatch' });
  }
});

test('Craigslist empty lists are answers', async () => {
  const empty = [
    [CARDS, WAPI + '/user/billing/payment-cards', { items: [] }, { cards: [], canBulkPost: false }],
    [RENEWABLE, WAPI + '/postings/bulk-action/renew/list', { ids: [], uuids: [] }, { ids: [], uuids: [] }],
    [CHATS, CAPI + '/chat', { items: [], postingCount: 0 }, { conversations: [], postingCount: 0 }],
    [MESSAGES, CAPI + '/chat/7001', { items: [], expiredMessages: [{ messageId: '9001', role: 'poster' }, { messageId: '9002', role: 'responder' }] },
      { messages: [], expiredMessageCount: 2 }]
  ];
  for (const [slug, url, data, expected] of empty) {
    const { result } = await pageFor({ [url]: { data } }).invoke(slug, argsFor(slug));
    assert.deepEqual(result.data, expected);
  }
});

test('Craigslist messages come only from a conversation of this user', async () => {
  const responder = await pageFor({ [CAPI + '/chat']: { data: { items: [chat({ role: 'responder' })], postingCount: 0 } } }).invoke(MESSAGES, { conversation_id: 7001 });
  assert.deepEqual(responder.result.data.messages.map(({ senderName, isFromMe }) => [senderName, isFromMe]),
    [['Ada', false], ['Ben', true], ['Ben', true], ['system', false]]);

  await refuses(MESSAGES, { conversation_id: 7009 }, pageFor(), { reason: 'craigslist-conversation-not-found' }, 1);
  for (const status of [404, 410]) {
    await refuses(MESSAGES, { conversation_id: 7001 }, pageFor({ [CAPI + '/chat/7001']: { status } }), { reason: 'craigslist-conversation-not-found' }, 2);
  }
  await refuses(MESSAGES, { conversation_id: 7001 }, pageFor({ [CAPI + '/chat/7001']: { status: 401 } }), { code: 'RECIPE_LOGGED_OUT' }, 2);
  for (const args of [{}, { conversation_id: 0 }, { conversation_id: 1.5 }, { conversation_id: '7001' }, { conversation_id: 'search' }, { conversation_id: 2 ** 53 }]) {
    for (const tier of ['T1b', 'T1a']) {
      const { result, requests } = await pageFor().run(MESSAGES, args, { tier });
      assert.equal(result.code, 'RECIPE_SCHEMA_INVALID', JSON.stringify(args));
      assert.deepEqual(requests, []);
    }
  }
});
