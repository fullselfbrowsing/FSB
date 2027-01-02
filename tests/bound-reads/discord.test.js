'use strict';

const assert = require('node:assert/strict');
const { test } = require('node:test');
const { createBoundReadPage } = require('../helpers/bound-read-harness.js');

const origin = 'https://discord.com';
const api = origin + '/api/v9';
const token = 'fixture.session.token';
const ME = '100000000000000001';
const ADA = '100000000000000002';
const GUILD = '200000000000000001';
const CHANNEL = '300000000000000001';
const THREAD = '300000000000000002';
const MESSAGE = '400000000000000002';

// The module cache of the web app build of 2026-12-23: the store is a default export, the token
// module exports its functions directly, and the translation module answers to any name.
class AuthenticationStore {
  static displayName = 'AuthenticationStore';
  constructor(id, value) { Object.assign(this, { id, value }); }
  getId() { return this.id; }
  getToken() { return this.value; }
  isAuthenticated() { return this.value !== null; }
}

function webApp({ id = ME, value = token, started = true, store = new AuthenticationStore(id, value) } = {}) {
  const seen = new Set();
  const modules = {
    7: { exports: { default: new Proxy(function () {}, { get: () => () => ({ locale: 'en-US' }) }) } },
    9: { get exports() { throw new ReferenceError('Cannot access a module before initialization'); } },
    11: { exports: null },
    46653: { exports: { default: store } },
    247775: { exports: { getToken: () => value } }
  };
  return { webpackChunkdiscord_app: { push([ids, , run]) {
    // As in the runtime: an entry whose chunks are all loaded does not run again.
    if (!started || ids.every(chunk => seen.has(chunk))) return;
    ids.forEach(chunk => seen.add(chunk));
    run({ c: modules });
  } } };
}

const pageFor = (respond, options) => createBoundReadPage({ app: 'discord', url: origin + '/channels/' + GUILD + '/' + CHANNEL,
  globals: webApp(), secrets: [token], respond: request => typeof respond === 'function' ? respond(request) : respond, ...options });

// Each raw object carries a field that Discord does not document, marked internal.
const internal = { analytics_id: 'internal', phone: '+15550100' };
const user = (id, extra) => ({ id, username: 'user' + id.slice(-1), discriminator: '0', global_name: null, avatar: null, public_flags: 0, ...extra });
const ada = user(ADA, { global_name: 'Ada', bot: true, banner: 'a_06c16474723fe537' });
const raw = value => ({ ...value, ...internal });
const message = (id, extra) => ({ id, channel_id: CHANNEL, type: 0, content: 'Hello', timestamp: '2026-12-20T10:00:00.000000+00:00',
  edited_timestamp: null, pinned: false, mention_everyone: false, mention_roles: [], embeds: [{ type: 'rich', title: 'Release' }],
  attachments: [{ id: '500000000000000001', filename: 'plan.pdf', size: 12, url: 'https://cdn.discordapp.com/attachments/plan.pdf' }],
  author: ada, mentions: [user(ME)], ...extra });
const rawMessage = value => raw({ ...value, author: raw(value.author), mentions: value.mentions.map(raw) });
const channel = { id: CHANNEL, type: 0, guild_id: GUILD, position: 1, name: 'general', topic: null, nsfw: false, parent_id: null,
  permission_overwrites: [], last_message_id: MESSAGE };
const membership = { id: THREAD, user_id: ME, join_timestamp: '2026-12-20T10:05:00.000000+00:00', flags: 1 };
const thread = { id: THREAD, type: 11, guild_id: GUILD, parent_id: CHANNEL, owner_id: ADA, name: 'Launch', last_message_id: MESSAGE,
  message_count: 1, member_count: 5, rate_limit_per_user: 2, total_message_sent: 1, applied_tags: ['900000000000000001'], member: membership,
  thread_metadata: { archived: false, auto_archive_duration: 1440, archive_timestamp: '2026-12-20T10:00:00.000000+00:00', locked: false } };
// A forwarded message has no content of its own. The original is in its snapshot.
const forward = message('400000000000000003', { content: '', embeds: [], attachments: [], flags: 16384,
  message_reference: { type: 1, message_id: '400000000000000009', channel_id: '300000000000000099' },
  message_snapshots: [{ message: { type: 0, content: 'Ship it', embeds: [], attachments: [], timestamp: '2026-12-19T10:00:00.000000+00:00',
    edited_timestamp: null, flags: 0, mentions: [], mention_roles: [], components: [] } }],
  reactions: [{ count: 2, count_details: { burst: 0, normal: 2 }, me: false, me_burst: false, emoji: { id: null, name: 'ship' }, burst_colors: [] }] });
const poll = message('400000000000000001', { content: '', webhook_id: ADA, sticker_items: [{ id: '700000000000000001', name: 'Wave', format_type: 1 }],
  poll: { question: { text: 'Ship today?' }, answers: [{ answer_id: 1, poll_media: { text: 'Yes' } }], expiry: '2026-12-21T10:00:00.000000+00:00', allow_multiselect: false, layout_type: 1 },
  components: [{ type: 1, id: 1, components: [{ type: 2, id: 2, style: 5, label: 'Open plan', url: 'https://fixture.example/plan' }] }] });
const reply = { type: 19, message_reference: { type: 0, message_id: poll.id, channel_id: CHANNEL, guild_id: GUILD } };
const dm = { id: '300000000000000009', type: 1, last_message_id: null, recipients: [ada] };
const role = { id: GUILD, name: '@everyone', color: 0, position: 0, permissions: '104324673', managed: false, mentionable: false, flags: 0 };
const admin = { ...role, id: '600000000000000001', name: 'Admin', position: 1, hoist: true };
const guild = { id: GUILD, name: 'Fixture', icon: null, owner_id: ADA, features: ['COMMUNITY'], description: null, premium_tier: 1,
  premium_subscription_count: 3, verification_level: 1, approximate_member_count: 42, approximate_presence_count: 7, roles: [role], vanity_url_code: 'fixture',
  banner: 'b_9a1c', emojis: [{ id: '800000000000000001', name: 'ship', animated: false }] };
const partialGuild = { id: GUILD, name: 'Fixture', icon: null, owner: false, permissions: '36953089', features: [] };
const me = user(ME, { email: 'ada@fixture.example', verified: true, mfa_enabled: true, locale: 'en-US', bio: 'Hi' });

const reads = [
  ['discord.get_channel_info', { channel: CHANNEL }, '/channels/' + CHANNEL, raw(channel), channel],
  ['discord.get_guild_info', { guild_id: GUILD }, '/guilds/' + GUILD + '?with_counts=true', raw({ ...guild, roles: [raw(role)] }), guild],
  ['discord.get_user_profile', { user_id: ADA }, '/users/' + ADA, raw(ada), ada],
  ['discord.get_user_profile', { user_id: '@me' }, '/users/@me', raw(me), me],
  ['discord.list_channels', { guild_id: GUILD }, '/guilds/' + GUILD + '/channels', [raw(channel)], [channel]],
  ['discord.list_dms', {}, '/users/@me/channels', [raw({ ...dm, recipients: [raw(ada)] })], [dm]],
  ['discord.list_guilds', {}, '/users/@me/guilds?limit=200', [raw(partialGuild)], [partialGuild]],
  ['discord.list_guilds', { limit: 5, after: GUILD }, '/users/@me/guilds?limit=5&after=' + GUILD, [], []],
  ['discord.list_guilds', { after: '0' }, '/users/@me/guilds?limit=200&after=0', [], []],
  ['discord.list_roles', { guild_id: GUILD }, '/guilds/' + GUILD + '/roles', [raw(admin), raw(role)], [role, admin]],
  ['discord.read_messages', { channel: CHANNEL }, '/channels/' + CHANNEL + '/messages?limit=50',
    [rawMessage(forward), rawMessage(message(MESSAGE, { ...reply, referenced_message: rawMessage(poll), thread: raw({ ...thread, id: MESSAGE }) }))],
    [forward, message(MESSAGE, { ...reply, referenced_message: poll, thread: { ...thread, id: MESSAGE } })]],
  ...['before', 'after', 'around'].map(cursor => ['discord.read_messages', { channel: CHANNEL, limit: 2, [cursor]: MESSAGE },
    '/channels/' + CHANNEL + '/messages?limit=2&' + cursor + '=' + MESSAGE, [], []]),
  // As a cursor, 0 stands for the beginning of time.
  ['discord.read_messages', { channel: CHANNEL, after: '0' }, '/channels/' + CHANNEL + '/messages?limit=50&after=0', [], []],
  ['discord.read_thread', { thread_id: THREAD, limit: 10, before: MESSAGE }, '/channels/' + THREAD + '/messages?limit=10&before=' + MESSAGE,
    [rawMessage(message('400000000000000001', { channel_id: THREAD }))], [message('400000000000000001', { channel_id: THREAD })]],
  ['discord.read_thread', { thread_id: THREAD, after: '0' }, '/channels/' + THREAD + '/messages?limit=50&after=0', [], []],
  ['discord.get_message', { channel: CHANNEL, message_id: MESSAGE }, '/channels/' + CHANNEL + '/messages?around=' + MESSAGE + '&limit=3',
    ['400000000000000003', MESSAGE, '400000000000000001'].map(id => rawMessage(message(id))), { message: message(MESSAGE) }],
  ['discord.list_pinned_messages', { channel: CHANNEL }, '/channels/' + CHANNEL + '/messages/pins?limit=50',
    { items: [{ pinned_at: '2026-12-21T10:00:00.000000+00:00', message: rawMessage(message(MESSAGE)) }], has_more: false }, [message(MESSAGE)]],
  ['discord.search_messages', { guild_id: GUILD }, '/guilds/' + GUILD + '/messages/search?limit=25',
    raw({ total_results: 31, messages: [[rawMessage(message(MESSAGE))]], doing_deep_historical_index: true, documents_indexed: 90,
      threads: [raw(thread)], members: [membership] }),
    { total_results: 31, messages: [[message(MESSAGE)]], doing_deep_historical_index: true, documents_indexed: 90, threads: [thread], members: [membership],
      age_restricted_channels_searched: false }]
];
const argsFor = Object.fromEntries(reads.map(([slug, args]) => [slug, args]).reverse());

async function refuses(slug, args, respond, reason, code = 'RECIPE_DOM_FALLBACK_PENDING', options) {
  const { result, requests } = await pageFor(respond, options).invoke(slug, args);
  assert.deepEqual([result.success, result.reason, result.code, result.data], [false, reason, code, undefined], slug + ' ' + JSON.stringify(result));
  return requests;
}

test('Discord reads send one GET and return the documented fields', async () => {
  for (const [slug, args, path, json, expected] of reads) {
    const { result, requests } = await pageFor({ json }).checkGuards(slug, args);
    assert.deepEqual(result.data, expected);
    assert.deepEqual(requests, [{ source: 'page', url: api + path, method: 'GET', headers: { Accept: 'application/json', Authorization: token },
      body: null, credentials: 'include', mode: undefined, redirect: 'manual' }]);
  }
});

test('Discord reads need a signed-in web app', async () => {
  const none = () => assert.fail('No request may be sent');
  const states = [
    [undefined, 'discord-web-app-not-loaded'],
    [webApp({ started: false }), 'discord-web-app-not-loaded'],
    [webApp({ id: null }), 'discord-web-app-not-loaded'],
    // A store that changed its interface is not a signed-out user.
    [webApp({ store: { constructor: AuthenticationStore, getId: () => ME } }), 'discord-web-app-not-loaded'],
    [webApp({ id: null, value: null }), 'discord-signed-out', 'RECIPE_LOGGED_OUT'],
    [webApp({ value: null }), 'discord-signed-out', 'RECIPE_LOGGED_OUT']
  ];
  for (const slug of Object.keys(argsFor)) {
    for (const [globals, reason, code] of states) await refuses(slug, argsFor[slug], none, reason, code, { globals });
  }
});

test('Discord reads run as the account that the tab holds', async () => {
  const other = pageFor(({ headers }) => ({ json: headers.Authorization === 'other.session.token' ? raw(ada) : raw(me) }),
    { globals: webApp({ id: ADA, value: 'other.session.token' }), secrets: ['other.session.token'] });
  assert.equal((await other.invoke('discord.get_user_profile', { user_id: '@me' })).result.data.id, ADA);
  await refuses('discord.get_user_profile', { user_id: '@me' }, { json: ada }, 'discord-api-shape-mismatch');
});

test('Discord reads refuse an answer that belongs to another item or has the wrong shape', async () => {
  const otherId = '300000000000000099';
  const cases = [
    ['discord.get_channel_info', { ...channel, id: otherId }, []],
    ['discord.get_guild_info', { ...guild, id: otherId }, { id: null }],
    ['discord.get_user_profile', { ...ada, id: otherId }, null],
    ['discord.list_channels', [channel, { ...channel, guild_id: otherId }], { channels: [] }, [null]],
    ['discord.list_dms', {}, [{ type: 1 }]],
    ['discord.list_guilds', {}, ['guild']],
    ['discord.list_roles', [admin], {}],
    ['discord.read_messages', [message(MESSAGE, { channel_id: otherId })], [message(MESSAGE, { author: null })], {}],
    ['discord.read_thread', [message(MESSAGE)], {}],
    ['discord.get_message', [message(MESSAGE, { channel_id: otherId })], {}],
    ['discord.list_pinned_messages', [message(MESSAGE)], { items: [message(MESSAGE)], has_more: false }, { items: [null], has_more: false },
      { items: [] }, { items: [{ pinned_at: '', message: message(MESSAGE, { channel_id: otherId }) }], has_more: false }],
    ['discord.search_messages', { messages: [] }, { total_results: 1 }, { total_results: 1, messages: [message(MESSAGE)] },
      { total_results: 1, messages: [[null]] }, []]
  ];
  assert.deepEqual(cases.map(([slug]) => slug).sort(), Object.keys(argsFor).sort());
  for (const [slug, ...answers] of cases) {
    for (const json of answers) await refuses(slug, argsFor[slug], { json }, 'discord-api-shape-mismatch');
    await refuses(slug, argsFor[slug], { json: { message: '401: Unauthorized', code: 0 } }, 'discord-api-auth-or-rot');
    await refuses(slug, argsFor[slug], { json: [], finalUrl: api + '/users/@me' }, 'discord-response-url-mismatch');
  }
  await refuses('discord.get_message', argsFor['discord.get_message'], { json: [message('400000000000000001')] },
    'discord-message-not-found', 'RECIPE_HTTP_NOT_FOUND');
});

test('Discord HTTP failures keep their meaning', async () => {
  for (const slug of Object.keys(argsFor)) {
    const named = Object.keys(argsFor[slug]).length > 0;
    for (const status of [404, 410]) {
      const { result } = await pageFor({ status, json: { message: 'Unknown Channel', code: 10003 } }).invoke(slug, argsFor[slug]);
      assert.equal(result.code, named || status === 404 ? 'RECIPE_HTTP_NOT_FOUND' : 'RECIPE_ENDPOINT_RETIRED', slug);
      assert.equal(result.reason, named ? 'discord-item-not-found' : 'http-' + status);
    }
    const denied = await pageFor({ status: 403, json: { message: 'Missing Access', code: 50001 } }).invoke(slug, argsFor[slug]);
    assert.equal(denied.result.code, 'RECIPE_FORBIDDEN');
    const moved = await pageFor({ type: 'opaqueredirect' }).invoke(slug, argsFor[slug]);
    assert.equal(moved.result.code, 'RECIPE_LOGGED_OUT');
    const limited = await pageFor({ status: 429, headers: { 'retry-after': '3' }, json: { retry_after: 2.5 } }).invoke(slug, argsFor[slug]);
    assert.deepEqual([limited.result.code, limited.result.retryAfterMs], ['RECIPE_RATE_LIMITED', 3000]);
  }
  const large = await pageFor({ text: ' '.repeat(4 * 1024 * 1024 + 1) }).invoke('discord.list_dms');
  assert.equal(large.result.code, 'RECIPE_RESPONSE_TOO_LARGE');
});

test('Discord pins are read to the end', async () => {
  const pin = (minute, id) => ({ pinned_at: '2026-12-21T10:0' + minute + ':00.000000+00:00', message: message(id) });
  const pages = [{ items: [pin(9, '400000000000000009'), pin(8, '400000000000000008')], has_more: true }, { items: [pin(1, '400000000000000001')], has_more: false }];
  const args = argsFor['discord.list_pinned_messages'];
  const page = pageFor(({ url }) => ({ json: pages[url.includes('before') ? 1 : 0] }));
  const { result, requests } = await page.checkGuards('discord.list_pinned_messages', args);
  assert.deepEqual(result.data.map(entry => entry.id), ['400000000000000009', '400000000000000008', '400000000000000001']);
  assert.deepEqual(requests.map(request => request.url), ['?limit=50', '?limit=50&before=2026-12-21T10%3A08%3A00.000000%2B00%3A00']
    .map(query => api + '/channels/' + CHANNEL + '/messages/pins' + query));

  const last = await pageFor(({ url }) => url.includes('before') ? { status: 503 } : { json: pages[0] }).invoke('discord.list_pinned_messages', args);
  assert.deepEqual([last.result.code, last.result.data], ['RECIPE_HTTP_5XX', undefined]);
  // The list must not end early without saying so.
  assert.equal((await refuses('discord.list_pinned_messages', args, { json: pages[0] }, 'discord-pin-list-incomplete')).length, 2);
  await refuses('discord.list_pinned_messages', args, { json: { items: [], has_more: true } }, 'discord-pin-list-incomplete');
  let minute = 0;
  const endless = createBoundReadPage({ app: 'discord', url: origin + '/channels/@me', globals: webApp(), secrets: [token],
    respond: () => ({ json: { items: [pin(minute = (minute + 1) % 10, MESSAGE)], has_more: true } }) });
  const stopped = await endless.run('discord.list_pinned_messages', args);
  assert.deepEqual([stopped.result.reason, stopped.requests.length], ['discord-pin-list-incomplete', 6]);
});

test('Discord search applies its filters and reports an index that is not ready', async () => {
  const args = { guild_id: GUILD, content: "Ada's plan & notes", author_id: ADA, channel_id: CHANNEL, has: 'link', limit: 10, offset: 25 };
  // A match can be in a thread of the channel.
  const inThread = message('400000000000000001', { channel_id: THREAD });
  const answer = { total_results: 27, messages: [[message(MESSAGE)], [inThread]], doing_deep_historical_index: false, threads: [thread] };
  const { result, requests } = await pageFor({ json: answer }).invoke('discord.search_messages', args);
  assert.deepEqual(result.data, { ...answer, age_restricted_channels_searched: false });
  assert.equal(requests[0].url, api + '/guilds/' + GUILD + '/messages/search?content=Ada%27s%20plan%20%26%20notes&author_id=' + ADA
    + '&channel_id=' + CHANNEL + '&has=link&limit=10&offset=25');
  for (const wrong of [
    { messages: [[message(MESSAGE)], [message(MESSAGE, { author: user(ME) })]] },
    { messages: [[message(MESSAGE, { channel_id: '300000000000000099' })]] },
    { threads: undefined },
    { threads: [{ ...thread, id: '300000000000000099' }] },
    { threads: [{ ...thread, parent_id: '300000000000000099' }] }
  ]) await refuses('discord.search_messages', args, { json: { ...answer, ...wrong } }, 'discord-api-shape-mismatch');
  await refuses('discord.search_messages', { guild_id: GUILD }, { status: 202,
    json: { message: 'Index not yet available. Try again later', code: 110000, documents_indexed: 0, retry_after: 2 } }, 'discord-search-index-not-ready');
  // An age-restricted channel gives no matches without include_nsfw, so an empty result must say that such channels were left out.
  const none = await pageFor({ json: { total_results: 0, messages: [] } }).invoke('discord.search_messages', { guild_id: GUILD, channel_id: CHANNEL });
  assert.deepEqual(none.result.data, { total_results: 0, messages: [], age_restricted_channels_searched: false });
});

test('Discord arguments are checked before any request', async () => {
  const none = () => assert.fail('No request may be sent');
  const cases = [
    ...Object.entries(argsFor).flatMap(([slug, args]) => Object.keys(args)
      .flatMap(name => ['../users/@me', '1/../2', '@me ', '00', '1'.repeat(21), ...(name === 'before' ? [] : ['0'])]
        .map(value => [slug, { ...args, [name]: value }]))),
    ['discord.get_channel_info', { channel: '@me' }],
    ['discord.list_guilds', { before: 'x' }],
    ['discord.list_guilds', { after: 'x' }],
    ['discord.read_messages', { channel: CHANNEL, around: 'x' }],
    ['discord.read_messages', { channel: CHANNEL, before: MESSAGE, after: MESSAGE }, 'discord-accepts-one-message-cursor'],
    ['discord.search_messages', { guild_id: GUILD, author_id: 'x' }],
    ['discord.search_messages', { guild_id: GUILD, channel_id: 'x' }],
    ['discord.search_messages', { guild_id: GUILD, channel_id: '0' }],
    ['discord.search_messages', { guild_id: GUILD, offset: -1 }, 'invalid-discord-search'],
    ['discord.search_messages', { guild_id: GUILD, offset: 9976 }, 'invalid-discord-search'],
    ['discord.search_messages', { guild_id: GUILD, content: 'a'.repeat(1025) }, 'invalid-discord-search']
  ].filter(([slug, args]) => typeof (args.limit ?? 1) === 'number');
  for (const [slug, args, reason = 'invalid-discord-id'] of cases) await refuses(slug, args, none, reason, 'RECIPE_SCHEMA_INVALID');
  // The router sends a call with an empty value to the handler, which leaves the value out.
  const empty = await pageFor({ json: [] }).run('discord.read_messages', { channel: CHANNEL, before: '', after: MESSAGE });
  assert.deepEqual([empty.result.success, empty.requests[0].url], [true, api + '/channels/' + CHANNEL + '/messages?limit=50&after=' + MESSAGE]);
  const edge = await pageFor({ json: { total_results: 9990, messages: [] } }).invoke('discord.search_messages', { guild_id: GUILD, offset: 9975, content: 'a'.repeat(1024) });
  assert.equal(edge.result.success, true);
});
