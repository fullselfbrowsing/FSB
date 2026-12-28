'use strict';

const assert = require('node:assert/strict');
const { test } = require('node:test');
const { createBoundReadPage } = require('../helpers/bound-read-harness.js');

const slug = 'bsky.search_posts';
const route = '/xrpc/app.bsky.feed.searchPosts';
const appView = 'https://api.bsky.app';
const server = 'https://fixturecap.us-east.host.bsky.network';
const did = 'did:plc:fixtureada';
const otherDid = 'did:plc:fixturegrace';

const now = Math.floor(Date.now() / 1000);
const token = (sub, exp = now + 3600) => 'e30.' + Buffer.from(JSON.stringify({ sub, exp })).toString('base64url') + '.fixture-signature';
const access = token(did);
const otherAccess = token(otherDid);

// An account as the web client stores it under BSKY_STORAGE.
const account = overrides => ({ service: 'https://bsky.social/', did, handle: 'ada.example', accessJwt: access,
  refreshJwt: 'fixture-refresh-ada', active: true, pdsUrl: server + '/', isSelfHosted: false, ...overrides });
const other = overrides => account({ did: otherDid, handle: 'grace.example', accessJwt: otherAccess, refreshJwt: 'fixture-refresh-grace', ...overrides });
const stored = (accounts, currentAccount = accounts[0]) => ({ BSKY_STORAGE: { colorMode: 'system', session: { accounts, currentAccount } } });

const record = { $type: 'app.bsky.feed.post', text: 'Rain at noon', createdAt: '2026-12-01T12:00:00.000Z', langs: ['en'] };
const counts = { bookmarkCount: 0, replyCount: 1, repostCount: 2, likeCount: 3, quoteCount: 4, indexedAt: '2026-12-01T12:00:01.000Z', labels: [] };
const quoted = { $type: 'app.bsky.embed.record#viewRecord', uri: 'at://' + did + '/app.bsky.feed.post/quoted', cid: 'fixture-cid-2', value: record };
const post = { uri: 'at://' + otherDid + '/app.bsky.feed.post/found', cid: 'fixture-cid-1', record, ...counts };
const author = { did: otherDid, handle: 'grace.example', displayName: 'Grace', labels: [] };
const page1 = { posts: [{ ...post, author, embed: { $type: 'app.bsky.embed.record#view', record: { ...quoted, author } } }],
  cursor: 'fixture-cursor', hitsTotal: 41 };
// The same page for a signed-in reader, who follows the author, liked the post and wrote the quoted one.
const followed = { ...author, viewer: { muted: false, blockedBy: false, following: 'at://' + did + '/app.bsky.graph.follow/1' } };
const reply = { posts: [{ ...post, author: followed, viewer: { like: 'at://' + did + '/app.bsky.feed.like/1', threadMuted: false }, viewCount: 90,
  embed: { $type: 'app.bsky.embed.record#view', record: { ...quoted, author: followed } } }], cursor: 'fixture-cursor', hitsTotal: 41,
  detectedQueryLanguages: [] };

const open = (localStorage, json = reply) => createBoundReadPage({ app: 'bsky', url: 'https://bsky.app/search?q=rain', localStorage,
  secrets: [access, otherAccess, 'fixture-refresh', 'fixture-signature'], respond: () => ({ json }) });
const search = (localStorage, args = { q: 'rain' }) => open(localStorage).invoke(slug, args);
const refused = async (localStorage, args, code, reason) => {
  const { result, requests } = await search(localStorage, args);
  assert.deepEqual([result.success, result.code, result.reason, requests], [false, code, reason, []]);
};

test('a signed-in search goes to the server of the account and returns the public fields', async () => {
  const { result, requests } = await open(stored([account(), other()])).checkGuards(slug, { q: 'rain & "snow"' });
  assert.deepEqual(requests, [{ source: 'page', url: server + route + '?q=rain%20%26%20%22snow%22', method: 'GET', body: null,
    headers: { Accept: 'application/json', Authorization: 'Bearer ' + access, 'atproto-proxy': 'did:web:api.bsky.app#bsky_appview' },
    credentials: 'omit', mode: 'cors', redirect: 'manual' }]);
  assert.deepEqual(result.data, page1);
});

test('every filter keeps its name and an empty one is left out', async () => {
  const args = { q: 'rain', sort: 'top', author: 'grace.example', lang: 'en', domain: 'news.example', url: 'https://news.example/a?b=1',
    tag: 'weather', since: '2026-12-01', until: '2026-12-20T00:00:00Z', cursor: 'a+b=', limit: 100 };
  const { requests } = await search(stored([account()]), args);
  assert.deepEqual([...new URL(requests[0].url).searchParams], Object.entries(args).map(([key, value]) => [key, String(value)]));
  // The router gives empty strings to the handler, which shares the route.
  const empty = await open(stored([account()])).run(slug, { q: 'rain', author: '', since: '', until: '', cursor: '' });
  assert.equal(empty.requests[0].url, server + route + '?q=rain');
});

test('the search uses the account that the page has selected', async () => {
  const otherServer = 'https://fixturestem.us-west.host.bsky.network';
  for (const [localStorage, origin, sent] of [
    [stored([account(), other({ pdsUrl: otherServer + '/' })], { did: otherDid }), otherServer, otherAccess],
    // The client reads only the did of currentAccount. A token there can be out of date.
    [stored([account(), other()], account({ accessJwt: otherAccess })), server, access],
    // The client falls back to the sign-in server until it knows the account's own.
    [stored([account({ pdsUrl: undefined })]), 'https://bsky.social', access]
  ]) {
    const { result, requests } = await search(localStorage);
    assert.equal(result.success, true, JSON.stringify(result));
    assert.deepEqual(requests.map(({ url, headers }) => [url, headers.Authorization]), [[origin + route + '?q=rain', 'Bearer ' + sent]]);
  }
});

test('a token that is out of date or names another account is not sent', async () => {
  for (const [accessJwt, reason] of [
    [token(did, now - 5), 'bsky-session-expired'], [token(did, now + 50), 'bsky-session-expired'], [undefined, 'bsky-session-expired'], ['fixture', 'bsky-session-expired'],
    [otherAccess, 'bsky-session-account-mismatch']
  ]) await refused(stored([account({ accessJwt })]), { q: 'rain' }, 'RECIPE_DOM_FALLBACK_PENDING', reason);
});

test('a refused signed-in search is not repeated without the account', async () => {
  for (const [status, code] of [[401, 'RECIPE_LOGGED_OUT'], [403, 'RECIPE_FORBIDDEN'], [400, 'RECIPE_BAD_INPUT']]) {
    const { result, requests } = await open(stored([account()])).invoke(slug, { q: 'rain' },
      { respond: ({ url }) => url.startsWith(server) ? { status } : { json: page1 } });
    assert.deepEqual([result.success, result.code, requests.length], [false, code, 1]);
  }
});

test('without a usable account the search is anonymous and stops after one page', async () => {
  const signedOut = [undefined, { BSKY_STORAGE: '{' }, stored([]), stored([account()], null),
    stored([account({ accessJwt: undefined, refreshJwt: undefined }), other()])];
  // Only Bluesky's own servers are declared. A name that merely resembles one never gets the token.
  const elsewhere = ['https://pds.fixture.example/', 'https://host.bsky.network/', 'https://fixturehost.bsky.network/',
    'https://fixturecap.host.bsky.network.fixture.example/', 'http://fixturecap.us-east.host.bsky.network/'
  ].map(pdsUrl => stored([account({ pdsUrl })]));
  // Until the client knows an account's server, the sign-in server stands in for it.
  elsewhere.push(stored([account({ service: 'https://pds.fixture.example/', pdsUrl: undefined })]));
  for (const [states, code, reason] of [[signedOut, 'RECIPE_LOGGED_OUT', 'bsky-signed-out'],
    [elsewhere, 'RECIPE_DOM_FALLBACK_PENDING', 'bsky-account-server-not-supported']]) {
    for (const localStorage of states) {
      const { result, requests } = await search(localStorage);
      assert.deepEqual(result.data, page1);
      assert.deepEqual(requests, [{ source: 'page', url: appView + route + '?q=rain', method: 'GET', body: null,
        headers: { Accept: 'application/json' }, credentials: 'omit', mode: 'cors', redirect: 'manual' }]);
      await refused(localStorage, { q: 'rain', cursor: 'fixture-cursor' }, code, reason);
    }
  }
  const closed = await open(undefined).invoke(slug, { q: 'rain' }, { respond: () => ({ status: 403 }) });
  assert.equal(closed.result.code, 'RECIPE_FORBIDDEN');
});

test('a reply without readable posts is refused', async () => {
  const [found] = reply.posts;
  for (const json of [null, [], { error: 'AuthMissing', message: 'Authentication Required' }, { posts: {} }, { posts: [null] },
    { posts: [{ ...found, uri: undefined }] }, { posts: [{ ...found, author: undefined }] }, { posts: [found, { ...found, record: 'text' }] },
    { ...reply, cursor: 7 }]) {
    const { result } = await open(stored([account()]), json).invoke(slug, { q: 'rain' });
    assert.deepEqual([result.success, result.reason, result.data], [false, 'bsky-search-shape-mismatch', undefined], JSON.stringify(json));
  }
  const none = await open(stored([account()]), { posts: [] }).invoke(slug, { q: 'rain' });
  assert.deepEqual(none.result.data, { posts: [] });
});

test('invalid arguments send nothing', async () => {
  for (const args of [{}, { q: '' }, { q: ' ' }, { q: 'rain', since: 'last week' }, { q: 'rain', since: 'Dec 1 2026' },
    { q: 'rain', until: '2026-13-40' }, { q: 'rain', limit: 101 }, { q: 'rain', sort: 'recent' }, { q: 'rain', mentions: 'ada.example' }]) {
    for (const tier of ['T1a', 'T1b']) {
      const { result, requests } = await open(stored([account()])).run(slug, args, { tier });
      assert.deepEqual([result.success, result.code, requests], [false, 'RECIPE_SCHEMA_INVALID', []], JSON.stringify(args));
    }
  }
});
