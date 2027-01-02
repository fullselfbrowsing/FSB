'use strict';

const assert = require('node:assert/strict');
const { test } = require('node:test');
const { createBoundReadPage } = require('../helpers/bound-read-harness.js');

const origin = 'https://www.fiverr.com';
const SELLER = 'fiverr.get_seller_profile';
const CONVERSATION = 'fiverr.get_conversation';

// The page state, the route list and the seller data follow Fiverr pages archived in 2024 and 2026.
const secrets = ['fixture-csrf', 'ada@fixture.example', 'fixture-guid'];
const routes = { homepage: '/', inbox: '/inbox(.:format)', inbox_home_page: '/inbox', logout: '/logout(.:format)', mcp_page: '/mcp',
  resend_activation: '/resend_activation', mfa: '/mfa(/:stage_id)(.:format)', seller_page: '/:username', short_user: '/:id(.:format)', gig_page: '/:username/:slug' };
const context = { userId: 501, userGuid: 'fixture-guid', csrfToken: 'fixture-csrf', currency: 'EUR' };
const activation = { isPro: false, email: 'ada@fixture.example', username: 'Ada_Buyer', showCodeActivationMessage: false };

function pageFor({ state = {}, routeList = routes, respond = () => undefined }) {
  const blocks = { FiverrContext: context, UserActivationMessage: activation, ...state };
  const scripts = Object.entries(blocks).filter(([, value]) => value).map(([name, value]) => (name === 'FiverrContext'
    ? '\n    window.initialData = window.initialData || {};\n' : '') + '    window.initialData.' + name + ' = ' + JSON.stringify(value) + ';\n');
  if (routeList) scripts.push(JSON.stringify(routeList));
  return createBoundReadPage({ app: 'fiverr', url: origin + '/inbox', secrets, scripts, respond });
}

async function refuses(slug, args, options, reason, code = 'RECIPE_DOM_FALLBACK_PENDING') {
  const { result, requests } = await pageFor(options).invoke(slug, args);
  assert.deepEqual([result.success, result.code, result.reason, result.data], [false, code, reason, undefined], JSON.stringify(args));
  return requests;
}

const gig = { gig_id: 9001, title: 'make a fixture logo', seller_name: 'pixel.craft', seller_display_name: 'Pixel Craft', seller_country: 'GB',
  seller_level: 'level_two_seller', is_pro: false, buying_review_rating: 4.9, buying_review_rating_count: 120, price_i: 25,
  num_of_packages: 3, gig_url: '/pixel.craft/make-a-fixture-logo', assets: [{ cloud_img_main_gig: 'https://img.example/1.jpg' }] };
const sellerProps = { seller: {
  user: { id: '1001', name: 'pixel.craft', joinedAt: 1538394513, profile: { displayName: 'Pixel Craft' },
    address: { countryName: 'United Kingdom', countryCode: 'GB' } },
  approvedGigsCount: 2, oneLinerTitle: 'Brand designer', description: 'Logos &amp; <b>brands</b>.\r\n\r\nWrite first.', isVerified: false, isPro: true,
  rating: { score: 4.9, count: 340 }, achievementLevel: 'LEVEL_TWO', sellerLevel: 'LEVEL_TRS'
}, currency: { name: 'EUR', rate: 0.98 }, rollouts: { fixture: true }, gigsData: [gig, { gig_id: 9002 }] };
const island = props => '<html><script type="application/json" id="perseus-translations">{}</script><script type="application/json" id="perseus-initial-props">\n'
  + JSON.stringify(props) + '\n</script></html>';

test('Fiverr returns a public seller profile with the gigs on it', async () => {
  const page = pageFor({ respond: () => ({ text: island(sellerProps) }) });
  const { result, requests } = await page.checkGuards(SELLER, { username: '@Pixel.Craft' });
  assert.deepEqual(requests.map(({ method, url, credentials, headers }) => ({ method, url, credentials, headers })),
    [{ method: 'GET', url: origin + '/Pixel.Craft', credentials: 'include', headers: { Accept: 'text/html' } }]);
  assert.deepEqual(result.data, { seller: {
    username: 'pixel.craft', display_name: 'Pixel Craft', joined_at: '1538394513', is_pro: true, is_verified: false, level: 'LEVEL_TRS',
    country: 'United Kingdom', one_liner: 'Brand designer', description: 'Logos & brands . Write first.', rating: 4.9, ratings_count: 340,
    approved_gigs_count: 2,
    gigs: [{ gig_id: 9001, title: 'make a fixture logo', url: origin + '/pixel.craft/make-a-fixture-logo', seller_name: 'pixel.craft',
      seller_display_name: 'Pixel Craft', seller_level: 'level_two_seller', seller_country: 'GB', is_pro: false, rating: 4.9,
      ratings_count: 120, price: 25, currency: 'USD', num_packages: 3, image: 'https://img.example/1.jpg' }]
  } });
  // The profile is public, so it needs no account.
  const visitor = await pageFor({ state: { FiverrContext: { currency: 'USD' } }, respond: () => ({ text: island(sellerProps) }) })
    .invoke(SELLER, { username: 'pixel.craft' });
  assert.equal(visitor.result.success, true);
});

test('Fiverr opens no page of its own in place of a seller', async () => {
  for (const username of ['logout', 'LogOut', 'logout.json', 'resend_activation', 'mcp', 'inbox', 'mfa']) {
    assert.deepEqual(await refuses(SELLER, { username }, {}, 'fiverr-reserved-username', 'RECIPE_SCHEMA_INVALID'), []);
  }
  for (const username of ['mcp.design', 'logout_design']) {
    const props = { seller: { user: { name: username } } };
    const { result } = await pageFor({ respond: () => ({ text: island(props) }) }).invoke(SELLER, { username });
    assert.equal(result.data.seller.username, username);
  }
  assert.deepEqual(await refuses(SELLER, { username: 'pixel.craft' }, { routeList: null }, 'fiverr-page-routes-missing'), []);
});

test('Fiverr refuses a page that does not show the requested seller', async () => {
  const args = { username: 'pixel.craft' };
  const homePage = { rollouts: {}, buyerAssumedLanguage: 'en', userWasLoggedIn: false };
  const other = { seller: { ...sellerProps.seller, user: { ...sellerProps.seller.user, name: 'pixel.craft2' } } };
  for (const [fixture, reason] of [
    [{ text: island(homePage) }, 'fiverr-seller-not-found'], [{ status: 404 }, 'fiverr-seller-not-found'],
    [{ status: 410 }, 'fiverr-seller-not-found'], [{ type: 'opaqueredirect' }, 'fiverr-seller-not-found'],
    [{ text: island(other) }, 'fiverr-seller-mismatch'], [{ status: 403, text: 'px-captcha' }, 'fiverr-verification-required'],
    [{ text: '<main>Fixture</main>' }, 'fiverr-seller-page-data-missing'], [{ text: island(null) }, 'fiverr-seller-page-data-missing']
  ]) await refuses(SELLER, args, { respond: () => fixture }, reason);
});

const contactRows = [{ username: 'someone_else', displayName: 'Someone', conversationId: 'thread-9', unreadCount: 7 },
  { username: 'pixel.craft', displayName: 'Pixel Craft', userId: 1001, conversationId: 'thread-1', unreadCount: 2, excerpt: 'Second' }];
const attachment = { file_name: 'brief.pdf', download_url: 'https://www.fiverr.com/files/fixture-file' };
const thread = { conversationId: 'thread-1', lastPage: false, messages: [
  { id: 'm3', sender: null, recipient: null, body: 'Offer expired', createdAt: 1782864300000, type: 'system' },
  { id: 'm2', sender: 'pixel.craft', recipient: 'ada_buyer', body: 'Formatted', bodyUnformatted: 'Is x < 5 and y > 3?\nYes', createdAt: 1782864200000,
    type: 'text', attachments: [attachment] },
  { id: 'm1', sender: 'ada_buyer', recipient: 'pixel.craft', body: 'Hello\nPut x < 5 and y > 3 in a <div>, not &lt;p&gt;', createdAt: 1782864100000, type: 'text', attachments: [] }
] };
const inbox = (conversation = thread, contacts = contactRows) => ({ url }) => {
  const path = new URL(url).pathname;
  if (path === '/inbox/contacts') return { json: contacts };
  if (/^\/inbox\/contacts\/[^/]+\/conversation$/.test(path)) return conversation.status ? conversation : { json: conversation };
};

test('Fiverr returns the conversation of the account on the page, oldest message first', async () => {
  const { result, requests } = await pageFor({ respond: inbox() }).checkGuards(CONVERSATION, { username: 'pixel.craft' });
  const headers = { Accept: 'application/json', 'X-Requested-With': 'XMLHttpRequest' };
  assert.deepEqual(requests.map(({ method, url, credentials, body, headers }) => ({ method, url, credentials, body, headers })),
    ['/inbox/contacts', '/inbox/contacts/pixel.craft/conversation'].map(path => ({ method: 'GET', url: origin + path, credentials: 'include', body: null, headers })));
  assert.deepEqual(result.data, { conversation: {
    username: 'pixel.craft', display_name: 'Pixel Craft', conversation_id: 'thread-1', unread_count: 2, last_page: false, messages: [
      { id: 'm1', sender: 'ada_buyer', recipient: 'pixel.craft', body: 'Hello\nPut x < 5 and y > 3 in a <div>, not &lt;p&gt;', created_at: '1782864100000', type: 'text', attachment_count: 0 },
      { id: 'm2', sender: 'pixel.craft', recipient: 'ada_buyer', body: 'Is x < 5 and y > 3?\nYes', created_at: '1782864200000', type: 'text', attachment_count: 1 },
      { id: 'm3', sender: '', recipient: '', body: 'Offer expired', created_at: '1782864300000', type: 'system', attachment_count: 0 }
    ]
  } });
});

test('Fiverr reads an older conversation that the contact page does not list', async () => {
  const state = { UserActivationMessage: null, FloatingChat: { currentUsername: 'ada_buyer', currency: {} } };
  const { result } = await pageFor({ state, respond: inbox({ ...thread, lastPage: true }, contactRows.slice(0, 1)) })
    .invoke(CONVERSATION, { username: '@pixel.craft' });
  const { username, display_name, unread_count, last_page } = result.data.conversation;
  assert.deepEqual({ username, display_name, unread_count, last_page },
    { username: 'pixel.craft', display_name: 'pixel.craft', unread_count: null, last_page: true });
});

test('Fiverr reads a conversation in which only one side has written', async () => {
  for (const sender of ['ada_buyer', 'pixel.craft']) {
    const messages = thread.messages.filter(message => message.sender === sender);
    const { result } = await pageFor({ respond: inbox({ ...thread, messages }) }).invoke(CONVERSATION, { username: 'pixel.craft' });
    assert.deepEqual(result.data.conversation.messages.map(message => message.sender), [sender]);
  }
});

test('Fiverr reads no conversation without a known account', async () => {
  const args = { username: 'pixel.craft' };
  for (const [state, reason, code] of [
    [{ FiverrContext: { ...context, userId: undefined } }, 'fiverr-signed-out', 'RECIPE_LOGGED_OUT'],
    [{ FiverrContext: { ...context, userId: 0 } }, 'fiverr-signed-out', 'RECIPE_LOGGED_OUT'],
    [{ FiverrContext: null }, 'fiverr-page-state-missing'],
    [{ UserActivationMessage: { ...activation, username: '' } }, 'fiverr-account-name-missing']
  ]) assert.deepEqual(await refuses(CONVERSATION, args, { state }, reason, code), []);
});

test('Fiverr refuses a conversation of another account, contact or shape', async () => {
  const args = { username: 'pixel.craft' };
  const between = (sender, recipient) => ({ ...thread, messages: [{ id: 'm1', sender, recipient, body: 'Private', createdAt: 1 }] });
  for (const [conversation, reason, contacts] of [
    [between('pixel.craft', 'second_account'), 'fiverr-conversation-mismatch'],
    [between('ada_buyer', 'someone_else'), 'fiverr-conversation-mismatch'],
    [{ ...thread, conversationId: 'thread-9' }, 'fiverr-conversation-mismatch'],
    [{ ...thread, messages: [] }, 'fiverr-conversation-mismatch'],
    [{ conversationId: null, messages: [] }, 'fiverr-conversation-missing'],
    [{ error: 'fixture' }, 'fiverr-conversation-missing'],
    [{ status: 404 }, 'fiverr-conversation-missing'],
    [{ status: 410 }, 'fiverr-conversation-missing'],
    [{ conversationId: 'thread-1' }, 'fiverr-conversation-shape-mismatch'],
    [{ conversationId: 'thread-1', messages: ['Hello'] }, 'fiverr-conversation-shape-mismatch'],
    [thread, 'fiverr-conversations-shape-mismatch', { error: 'fixture' }]
  ]) await refuses(CONVERSATION, args, { respond: inbox(conversation, contacts) }, reason);
});

test('Fiverr reports a failed request as that failure', async () => {
  for (const [slug, failing] of [[SELLER, '/pixel.craft'], [CONVERSATION, '/inbox/contacts'], [CONVERSATION, '/inbox/contacts/pixel.craft/conversation']]) {
    for (const [status, code] of [[503, 'RECIPE_HTTP_5XX'], [429, 'RECIPE_RATE_LIMITED']]) {
      const respond = request => new URL(request.url).pathname === failing ? { status } : inbox()(request);
      const { result } = await pageFor({ respond }).invoke(slug, { username: 'pixel.craft' });
      assert.deepEqual([result.success, result.code], [false, code], failing);
    }
  }
});

test('Fiverr reads may request only their own routes', () => {
  const { handlers } = pageFor({});
  const paths = slug => handlers[slug].boundRead.requests.map(({ method, origin, path }) => method + ' ' + origin + path);
  assert.deepEqual(paths(SELLER), ['GET ' + origin + '/*']);
  assert.deepEqual(paths(CONVERSATION), ['GET ' + origin + '/inbox/contacts', 'GET ' + origin + '/inbox/contacts/*/conversation']);
});

test('Fiverr sends nothing for an invalid username', async () => {
  for (const slug of [SELLER, CONVERSATION]) {
    for (const username of ['  ', '@', '..', 'pixel/craft', 'pixel craft', 'pixel?craft', 'x'.repeat(51), 'https://www.fiverr.com/pixel.craft']) {
      assert.deepEqual(await refuses(slug, { username }, {}, 'fiverr-invalid-username', 'RECIPE_SCHEMA_INVALID'), []);
    }
  }
});
