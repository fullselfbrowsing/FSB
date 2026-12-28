'use strict';

const assert = require('node:assert/strict');
const { test } = require('node:test');
const { createBoundReadPage } = require('../helpers/bound-read-harness.js');

const SLUG = 'threads.get_thread';
const ORIGIN = 'https://www.threads.com';
const ID = '3123456789012345678';
const CODE = 'CtYv2acXPNO';
const LANDING = ORIGIN + '/@ada/post/' + CODE;
const SESSION = { lsd: 'fixture-lsd-token', csrf: 'fixture-csrf-token' };
const ACCOUNT = '17800000000000001';
const VISITOR = '0';

const script = (attributes, value) => '<script type="application/json" ' + attributes + '>' + JSON.stringify(value).replace(/<\//g, '<\\/') + '</script>';
const scheduled = box => ({ require: [['ScheduledServerJS', 'handle', null, [{ __bbox: box }, { __bbox: null }]]] });
const accountBlock = (id, ids) => scheduled({ define: [
  ['cr:310', ['CurrentUserInitialData'], { __rc: ['RunWWW', null] }, -1],
  ['LSD', [], { token: SESSION.lsd }, 323],
  ['InstagramSecurityConfig', [], { csrf_token: SESSION.csrf }, 7467],
  ['CurrentUserInitialData', [], { ACCOUNT_ID: id, USER_ID: id, NAME: '', NON_FACEBOOK_USER_ID: id, APP_ID: '238260118697367', ...ids }, 270]
] });
const resultBlock = (query, media, extensions = { is_final: true }) => scheduled({ require: [
  ['RelayPrefetchedStreamCache', 'next', [], ['adp_' + query + 'RelayPreloader_fixture',
    { __bbox: { complete: true, result: { data: { media }, extensions }, sequence_number: 0 } }]],
  ['CometResourceScheduler', 'registerHighPriHashes', null, []]
] });

const post = (pk, username, text, parent, info) => ({
  pk, id: pk + '_1', code: 'code-' + pk, user: { pk: '1', username, full_name: 'Private detail' }, organic_tracking_token: 'internal',
  caption: text === null ? null : { text, pk: '2' },
  text_post_app_info: { is_reply: true, reply_to_post_id: parent, is_post_unavailable: false, direct_reply_count: 0, ...info }
});
const list = (posts, more = false) => ({ edges: posts.map(node => ({ node, cursor: null })), page_info: { end_cursor: null, has_next_page: more } });
const thread = (posts, more) => ({ __typename: 'XDTTextAppThreadView', fetch_token: 'internal', posts: list(posts, more) });

function postPage(change = {}) {
  const target = { ...post(ID, 'ada', 'Hello </script> world', null, { is_reply: false, direct_reply_count: 5 }), code: CODE, ...change.target };
  const below = { self_thread: thread([]), pinned_replies: { edges: [] },
    direct_replies: list([thread([post('11', 'grace', 'First', ID)])]), has_unavailable_replies: false, ...change.below };
  const blocks = change.blocks || [
    script('data-sjs', resultBlock('BarcelonaPostPageUpwardQuery', { pk: ID, id: target.id, user: { pk: '1' }, text_post_app_info: { reply_level: 0 } })),
    script('nonce="n" data-content-len="1" data-sjs', resultBlock('BarcelonaPostPageDownwardQuery', { id: change.belowId || target.id, text_post_app_info: below }, change.extensions)),
    script('data-sjs', resultBlock('BarcelonaPostPageTargetQuery', target))
  ];
  return '<!DOCTYPE html><html><script nonce="n">requireLazy([])</script>'
    + (change.account === null ? '' : script('data-sjs', accountBlock(change.account || ACCOUNT, change.ids))) + blocks.join('') + '</html>';
}

const page = ({ account = ACCOUNT, cookies = account === VISITOR ? '' : 'ds_user_id=' + account,
  scripts = [JSON.stringify(accountBlock(account))], ...fixture } = {}) => createBoundReadPage({
  app: 'threads', url: ORIGIN + '/@grace', cookies, scripts: ['window.x = "CurrentUserInitialData"', ...scripts],
  secrets: [...Object.values(SESSION), ACCOUNT],
  respond: ({ url }) => url === ORIGIN + '/t/' + CODE ? { text: postPage(), finalUrl: LANDING, redirected: true, ...fixture } : undefined
});
const read = (fixture, id = CODE) => page(fixture).invoke(SLUG, { thread_id: id });

test('a post is read by short code or numeric ID with its replies', async () => {
  const replies = {
    self_thread: thread([post(ID, 'ada', 'Hello', null), post('10', 'ada', 'Second part', ID)]),
    pinned_replies: { edges: [{ node: thread([post('12', 'linus', 'Pinned', ID)]) }] },
    direct_replies: list([
      thread([post('11', 'grace', 'First', ID), post('13', 'ada', null, '11')]),
      thread([post('12', 'linus', 'Pinned', ID)]),
      thread([{ ...post('14', 'gone', 'Hidden', ID), user: null, text_post_app_info: { is_post_unavailable: true } }]),
      null
    ])
  };
  const fixture = { text: postPage({ below: replies }) };
  const passed = await page(fixture).checkGuards(SLUG, { thread_id: CODE });
  assert.deepEqual(passed.requests, [{ source: 'page', url: ORIGIN + '/t/' + CODE, method: 'GET', headers: { Accept: 'text/html' },
    body: null, credentials: 'same-origin', mode: 'cors', redirect: 'follow' }]);
  assert.deepEqual(passed.result.data, { thread: {
    id: ID, text: 'Hello </script> world', author: 'ada',
    replies: [
      { id: '10', text: 'Second part', author: 'ada', reply_to_id: ID },
      { id: '12', text: 'Pinned', author: 'linus', reply_to_id: ID },
      { id: '11', text: 'First', author: 'grace', reply_to_id: ID },
      { id: '13', text: '', author: 'ada', reply_to_id: '11' }
    ],
    reply_count: 5, has_more_replies: false
  } });
  assert.deepEqual(await read(fixture, ID), passed);
  assert.deepEqual(await read({ ...fixture, finalUrl: undefined, redirected: false }), passed);
});

// Recorded pages differ: some name only the author a reply answers, others also give the ID of the post.
test('a reply without a parent ID answers the post before it', async () => {
  const chain = (...posts) => thread(posts.map(entry => entry && post(entry[0], 'grace', 'Text', entry[1], entry[2])));
  const { result } = await read({ text: postPage({ below: {
    self_thread: chain([ID], ['10'], ['11']),
    direct_replies: list([chain(['12'], ['13'], ['14']), chain(['15'], ['16', undefined, { is_post_unavailable: true }], ['17']),
      chain(['18'], null, ['19']), chain(['20'], ['21', '12'], ['22', Number(ID)])])
  } }) });
  assert.deepEqual(result.data.thread.replies.map(reply => [reply.id, reply.reply_to_id]), [
    ['10', ID], ['11', '10'], ['12', ID], ['13', '12'], ['14', '13'], ['15', ID], ['17', '16'],
    ['18', ID], ['19', null], ['20', ID], ['21', '12'], ['22', null]
  ]);
});

test('a visitor reads a public post', async () => {
  const { result } = await read({ account: VISITOR, text: postPage({ account: VISITOR, below: { direct_replies: list([]) } }) });
  assert.deepEqual(result.data.thread.replies, []);
});

test('missing replies are announced', async () => {
  const one = [post('11', 'grace', 'First', ID)];
  for (const change of [
    { below: { direct_replies: list([thread(one)], true) } },
    { below: { direct_replies: list([thread(one, true)]) } },
    { below: { self_thread: thread(one, true) } },
    { extensions: { is_final: false } }, { extensions: null }
  ]) {
    const { result } = await read({ text: postPage(change) });
    assert.equal(result.data.thread.has_more_replies, true, JSON.stringify(change).slice(0, 200));
    assert.equal(result.data.thread.replies.length, 1);
  }
});

test('an answer for another account, post or shape is refused', async () => {
  const other = '17800000000000002';
  const pending = 'RECIPE_DOM_FALLBACK_PENDING';
  for (const [name, fixture, reason, code = pending] of [
    ['unknown tab account', { scripts: [], cookies: '' }, 'threads-account-unknown'],
    ['signed-in tab without an account ID', { account: VISITOR, cookies: 'ds_user_id=' + ACCOUNT, text: postPage({ account: VISITOR }) }, 'threads-account-unknown'],
    ['expired session', { text: postPage({ account: VISITOR }) }, 'threads-signed-out', 'RECIPE_LOGGED_OUT'],
    ...['ACCOUNT_ID', 'USER_ID', 'NON_FACEBOOK_USER_ID'].map(field =>
      ['another ' + field, { text: postPage({ ids: { [field]: other } }) }, 'threads-account-changed']),
    ['signed in since', { account: VISITOR }, 'threads-account-changed'],
    ['no account in the answer', { text: postPage({ account: null }) }, 'threads-page-unrecognized'],
    ['login page', { finalUrl: ORIGIN + '/login/?next=x' }, 'redirected', 'RECIPE_LOGGED_OUT'],
    ['missing post, empty shell', { finalUrl: undefined, redirected: false, text: postPage({ blocks: [] }) }, 'threads-post-unavailable'],
    ['missing post, home page', { finalUrl: ORIGIN + '/?error=invalid_post', text: postPage({ blocks: [] }) }, 'threads-post-unavailable'],
    ['missing post, 404', { status: 404 }, 'threads-post-unavailable'],
    ['removed post, 410', { status: 410 }, 'threads-post-unavailable'],
    ['removed post, still in the page', { text: postPage({ target: { caption: null, text_post_app_info: { is_post_unavailable: true } } }) }, 'threads-post-unavailable'],
    ['another post', { finalUrl: ORIGIN + '/@ada/post/CtYv2acXPNP', text: postPage({ target: { code: 'CtYv2acXPNP' } }) }, 'threads-post-unavailable'],
    ['another post in the data', { text: postPage({ target: { code: 'CtYv2acXPNP' } }) }, 'threads-post-not-loaded'],
    ['no data', { text: postPage({ blocks: [] }) }, 'threads-post-not-loaded'],
    ['replies of another post', { text: postPage({ belowId: '9_9' }) }, 'threads-replies-not-loaded'],
    ['no reply list', { text: postPage({ below: { direct_replies: null } }) }, 'threads-replies-not-loaded'],
    ['rounded post ID', { text: postPage({ target: { pk: Number(ID) } }) }, 'threads-page-unrecognized'],
    ['post ID with its author', { text: postPage({ target: { pk: ID + '_1' } }) }, 'threads-page-unrecognized'],
    ['post without an author', { text: postPage({ target: { user: { pk: '1' } } }) }, 'threads-page-unrecognized'],
    ['reply without text', { text: postPage({ below: { direct_replies: list([thread([post('11', 'grace', 7, ID)])]) } }) }, 'threads-page-unrecognized']
  ]) {
    const { result, requests } = await read(fixture);
    assert.equal(result.success, false, name);
    assert.equal(result.code, code, name + ': ' + JSON.stringify(result));
    assert.equal(result.reason, reason, name);
    assert.equal(result.data, undefined, name);
    assert.equal(requests.length, reason === 'threads-account-unknown' ? 0 : 1, name);
  }
});

test('an ID that is no Threads post ID sends nothing', async () => {
  for (const id of ['abc', '18051764653727630', ID + '0', ID + '_1', '../../login', CODE + '/x', LANDING]) {
    const { result, requests } = await read({}, id);
    assert.equal(result.success, false);
    assert.equal(result.code, 'RECIPE_SCHEMA_INVALID', String(id) + JSON.stringify(result));
    assert.deepEqual(requests, []);
  }
});
