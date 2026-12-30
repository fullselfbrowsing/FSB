'use strict';

const assert = require('node:assert/strict');
const { test } = require('node:test');
const { createBoundReadPage } = require('../helpers/bound-read-harness.js');

const slug = 'airbnb.list_message_threads';
const hash = '31642b504bdf364466e248d568f73e479aaa4e4e97aeac5c6def14740bb529ba';
const viewer = '900104';
const attributes = values => '_user_attributes=' + encodeURIComponent(JSON.stringify(values));
const signedIn = attributes({ curr: 'USD', id: Number(viewer), id_str: viewer });
const tag = userThreadTagName => ({ __typename: 'UserThreadTag', userThreadTagName, additionalValues: null });
const words = (...parts) => ({ components: parts.map(text => ({ text, type: null })) });

const thread = (number, extra) => ({
  id: 'thread-' + number, messageThreadType: 'HOME_BOOKING', inboxVisibility: 'VISIBLE', userThreadTags: [tag('traveling')],
  inboxTitle: words('Host ' + number), inboxDescription: words('Trip ' + number), inboxListingImageUrl: null,
  mostRecentInboxActivityAtMsFromROS: String(1790000000000 - number), participants: { edges: [] },
  messageData: { messages: [{ id: 'message-' + number, contentPreview: { content: 'Fixture message' } }] }, ...extra
});
const row = number => ({ id: 'thread-' + number, thread_type: 'HOME_BOOKING', title: 'Host ' + number, description: 'Trip ' + number,
  is_unread: false, updated_at_ms: String(1790000000000 - number), participants: [], listing_image_url: null });
const connection = (nodes, pageInfo) => ({ json: { data: { node: { messagingInbox: {
  inboxItems: { edges: nodes.map(node => ({ node })), pageInfo: { hasNextPage: false, endCursor: null, ...pageInfo } }, priorityItems: null
} } } } });
const variablesOf = request => JSON.parse(new URL(request.url).searchParams.get('variables'));
const numbers = count => Array.from({ length: count }, (_, index) => index + 1);

// The page size and cursor of each request when the inbox is read from the start.
const pages = count => numbers(count).map(page => [15, page === 1 ? undefined : 'cursor-' + 15 * (page - 1)]);
const pagesOf = requests => requests.map(variablesOf).map(sent => [sent.numRequestedThreads, sent.endCursor]);

// An inbox that honours the page size and the cursor.
const inbox = nodes => request => {
  const { numRequestedThreads, endCursor } = variablesOf(request);
  const start = endCursor ? Number(endCursor.slice('cursor-'.length)) : 0;
  const end = Math.min(start + numRequestedThreads, nodes.length);
  return connection(nodes.slice(start, end), { hasNextPage: end < nodes.length, endCursor: 'cursor-' + end });
};

function open(respond, cookie = signedIn) {
  const document = { cookie: 'bev=fixture; ' + cookie };
  return { document, page: createBoundReadPage({ app: 'airbnb', url: 'https://www.airbnb.com/guest/messages', document,
    secrets: [viewer, btoa('Viewer:' + viewer)], respond }) };
}

test('Airbnb threads come from one inbox request of the signed-in viewer', async () => {
  const full = thread(1, {
    userThreadTags: [tag('unread'), tag('support')], inboxTitle: words('Ada', ' and Grace'), inboxListingImageUrl: 'https://a0.muscache.com/fixture.jpg',
    participants: { edges: [{ node: { accountId: viewer, enrichedParticipantInfo: { name: 'Ada' } } }, { node: { accountId: '2', enrichedParticipantInfo: null } },
      { node: { accountId: '3', enrichedParticipantInfo: { name: 'Grace' } } }] }
  });
  const { page } = open(() => connection([full, null, thread(2, { inboxTitle: null, inboxDescription: null, userThreadTags: null, messageThreadType: null })]));
  const { result, requests } = await page.checkGuards(slug);
  assert.deepEqual(result.data, { threads: [
    { ...row(1), title: 'Ada and Grace', is_unread: true, participants: ['Ada', 'Grace'], listing_image_url: 'https://a0.muscache.com/fixture.jpg' },
    { ...row(2), title: '', description: '', thread_type: '' }
  ], has_next_page: false });

  assert.equal(requests.length, 1);
  const [request] = requests;
  const url = new URL(request.url);
  assert.equal(request.source, 'page');
  assert.equal(request.method, 'GET');
  assert.equal(request.credentials, 'include');
  assert.equal(url.origin + url.pathname, 'https://www.airbnb.com/api/v3/ViaductInboxData/' + hash);
  assert.deepEqual([...url.searchParams.keys()], ['operationName', 'locale', 'currency', 'variables', 'extensions']);
  assert.equal(url.searchParams.get('operationName'), 'ViaductInboxData');
  assert.equal(url.searchParams.get('locale'), 'en');
  assert.equal(url.searchParams.get('currency'), 'USD');
  assert.deepEqual(JSON.parse(url.searchParams.get('extensions')), { persistedQuery: { version: 1, sha256Hash: hash } });
  assert.deepEqual(request.headers, {
    Accept: 'application/json', 'Content-Type': 'application/json', 'X-Airbnb-API-Key': 'd306zoyjsyarp7ifhu67rjxn52tv0t20',
    'X-Airbnb-GraphQL-Platform': 'web', 'X-Airbnb-GraphQL-Platform-Client': 'minimalist-niobe',
    'X-Airbnb-Supports-Airlock-V2': 'true', 'X-CSRF-Without-Token': '1'
  });
  assert.deepEqual(page.handlers[slug].boundRead.requests, [
    { method: 'GET', origin: 'https://www.airbnb.com', path: '/api/v3/ViaductInboxData/' + hash, query: { operationName: ['ViaductInboxData'] } }
  ]);
  // The values that the Airbnb inbox sends, except that it sets getPriorityInbox to load priority threads a
  // second time, and two optional flags, getMessageCelebration and includeAiaThreadPills. It names no viewer.
  assert.deepEqual(variablesOf(request), {
    getParticipants: true, numRequestedThreads: 15, numPriorityThreads: 20, getPriorityInbox: false, useUserThreadTag: true,
    originType: 'USER_INBOX', threadVisibility: 'UNARCHIVED', threadTagFilters: [], priorityThreadTagFilters: [{ userThreadTagName: 'priority' }],
    query: null, getLastReads: true, getThreadState: true, skipThreadInteractiveFields: true, numRequestedMessages: 1,
    getInboxFields: true, getInboxOnlyFields: true, getMessageFields: true, getThreadOnlyFields: true
  });
});

test('Airbnb threads are read in pages of 15 and the result says when more are left', async () => {
  const { page } = open(inbox(numbers(40).map(number => thread(number))));
  for (const [limit, sent, returned, hasNextPage] of [
    [undefined, 1, 15, true], [3, 1, 3, true], [15, 1, 15, true], [20, 2, 20, true],
    // The last page holds more threads than the limit leaves room for.
    [32, 3, 32, true], [40, 3, 40, false], [100, 3, 40, false]
  ]) {
    const { result, requests } = await page.invoke(slug, limit ? { limit } : {});
    assert.deepEqual(pagesOf(requests), pages(sent));
    assert.deepEqual(result.data, { threads: numbers(returned).map(row), has_next_page: hasNextPage });
  }
  // A new message moved thread 15 while the pages were read.
  const moved = await page.invoke(slug, { limit: 30 }, { respond: request => variablesOf(request).endCursor
    ? connection([thread(15), thread(16)]) : connection(numbers(15).map(number => thread(number)), { hasNextPage: true, endCursor: 'cursor-15' }) });
  assert.deepEqual(moved.result.data.threads, numbers(16).map(row));
  // Without a cursor the read stops, and the result still says that more threads exist.
  const stuck = await page.invoke(slug, { limit: 30 }, { respond: () => connection([thread(1)], { hasNextPage: true }) });
  assert.equal(stuck.requests.length, 1);
  assert.deepEqual(stuck.result.data, { threads: [row(1)], has_next_page: true });
});

test('Airbnb threads match the filter and leave out what the inbox hides', async () => {
  const silent = { messageData: { messages: [{ contentPreview: null, isSoftDelete: false }] } };
  const { page } = open(() => connection([
    thread(1), thread(2, { userThreadTags: [tag('support')] }), thread(3, { inboxVisibility: 'HIDDEN' }), thread(4, { inboxVisibility: null, ...silent }),
    thread(5, { inboxVisibility: 'FIXTURE_CONDITIONAL' }), thread(6, { inboxVisibility: 'FIXTURE_CONDITIONAL', ...silent }),
    thread(7, { inboxVisibility: 'FIXTURE_CONDITIONAL', messageData: { messages: [{ contentPreview: null, isSoftDelete: true }] } }),
    thread(8, { userThreadTags: [tag('traveling'), tag('archived')] })
  ]));
  for (const [filter, tagFilters, shown] of [
    ['all', [], [1, 2, 4, 5, 7]],
    ['traveling', [{ userThreadTagName: 'traveling' }], [1, 4, 5, 7]],
    ['support', [{ userThreadTagName: 'support' }], [2]]
  ]) {
    const { result, requests } = await page.invoke(slug, { filter });
    const sent = variablesOf(requests[0]);
    assert.deepEqual(sent.threadTagFilters, tagFilters);
    assert.deepEqual(sent.priorityThreadTagFilters, [...tagFilters, { userThreadTagName: 'priority' }]);
    assert.deepEqual(result.data.threads, shown.map(row), filter);
  }
});

test('Airbnb threads left out do not use up the limit', async () => {
  const hidden = number => thread(number, { inboxVisibility: 'HIDDEN' });
  const visible = number => thread(number);
  for (const [nodes, args, sent, shown, hasNextPage] of [
    [[...numbers(10).map(hidden), visible(11), visible(12)], { limit: 1 }, 1, [11], true],
    [[visible(1), hidden(2)], { limit: 1 }, 1, [1], false],
    [[...numbers(15).map(hidden), visible(16)], {}, 2, [16], false],
    [[visible(1), ...numbers(15).map(number => hidden(number + 1)), visible(17), visible(18)], { limit: 2 }, 2, [1, 17], true],
    [[thread(1, { userThreadTags: [] }), visible(2)], { limit: 1, filter: 'traveling' }, 1, [2], false]
  ]) {
    const { result, requests } = await open(inbox(nodes)).page.invoke(slug, args);
    assert.deepEqual(pagesOf(requests), pages(sent));
    assert.deepEqual(result.data, { threads: shown.map(row), has_next_page: hasNextPage });
  }
  // The read ends in an inbox of hidden threads, and the result says that more threads exist.
  const { result, requests } = await open(inbox(numbers(200).map(hidden))).page.invoke(slug, { limit: 1 });
  assert.deepEqual(pagesOf(requests), pages(10));
  assert.deepEqual(result.data, { threads: [], has_next_page: true });
});

test('Airbnb threads survive an error only in a part that the inbox can miss', async () => {
  const listed = connection([thread(1), null, thread(3, { messageData: { messages: [null] } })]).json;
  listed.data.node.messagingInbox.priorityItems = { edges: [{ node: thread(4) }] };
  const node = index => ['node', 'messagingInbox', 'inboxItems', 'edges', index, 'node'];
  const message = index => [...node(index), 'messageData', 'messages', 0];
  const avatar = { message: 'unreturned detail', path: [...node(0), 'inboxAvatarPresentation', 'badge'] };
  const { page } = open(() => undefined);
  for (const path of [
    avatar.path, [...message(0), 'hydratedContent', 'content'],
    ...['inboxAvatarPresentation', 'inboxKicker', 'useMarkdownRenderer', 'hostingResponseTime', 'threadContent', 'threadEmptyView',
      'lastReactionV2', 'lastMessageReads'].map(part => [...node(0), part]),
    ...['presentationStyle', 'hydratedContent', 'entityHighlights', 'contextualConfig', 'celebrationType', 'celebrationExpiresAtMs',
      'senderInfoOverride'].map(part => [...message(0), part])
  ]) {
    const { result } = await page.invoke(slug, {}, { respond: () => ({ json: { ...listed, errors: [{ ...avatar, path }] } }) });
    assert.deepEqual(result.data, { threads: [1, 3].map(row), has_next_page: false }, path.join('.'));
  }
  for (const path of [
    undefined, [], 'node', ['node'], node(0).slice(0, 4), node(0), [...node(0), 'inboxTitle'], [...node(0), 'participants', 'edges', 0, 'node'],
    [...node(0), 'messageData'], message(0), [...message(0), 'contentPreview'], [...node(0), 'fixtureField'],
    // A message part on a thread, and a thread part on a message.
    [...node(0), 'hydratedContent'], [...message(0), 'threadContent'],
    ['node', 'messagingInbox', 'priorityItems', 'edges', 0, 'node', 'threadContent'],
    // The failed part took its thread or its message with it.
    [...node(1), 'threadContent'], [...node(9), 'threadContent'], [...message(2), 'hydratedContent']
  ]) {
    const { result } = await page.invoke(slug, {}, { respond: () => ({ json: { ...listed, errors: [avatar, { message: 'unreturned detail', path }] } }) });
    assert.equal(result.reason, 'airbnb-graphql-errors', String(path));
    assert.equal(JSON.stringify(result).includes('unreturned'), false);
  }
});

test('Airbnb threads need a signed-in viewer who stays the same', async () => {
  // Airbnb gives a signed-out visitor the first of these cookies.
  for (const cookie of [attributes({ curr: 'USD' }), attributes(null), '_user_attributes=fixture', 'other=1']) {
    const { result, requests } = await open(() => undefined, cookie).page.invoke(slug);
    assert.equal(result.code, 'RECIPE_LOGGED_OUT', cookie);
    assert.deepEqual(requests, []);
  }
  const { page } = open(() => ({ json: { data: { node: null }, extensions: { traceId: 'fixture' } } }));
  assert.equal((await page.invoke(slug)).result.code, 'RECIPE_LOGGED_OUT');

  for (const [change, limit] of [[1, 5], [2, 30]]) {
    let sent = 0;
    const { document, page: switching } = open(request => {
      sent += 1;
      if (sent === change) document.cookie = attributes({ curr: 'USD', id_str: '900105' });
      return inbox(numbers(40).map(number => thread(number)))(request);
    });
    const { result, requests } = await switching.run(slug, { limit });
    assert.equal(result.reason, 'airbnb-account-changed');
    assert.equal(result.data, undefined);
    assert.equal(requests.length, change);
  }
});

test('Airbnb threads refuse bad arguments, error envelopes and unknown shapes', async () => {
  const { page } = open(() => undefined);
  for (const args of [{ limit: 0 }, { limit: 101 }, { limit: 1.5 }, { filter: 'hosting' }, { cursor: 'x' }]) {
    for (const tier of ['T1b', 'T1a']) {
      const { result, requests } = await page.run(slug, args, { tier });
      assert.equal(result.code, 'RECIPE_SCHEMA_INVALID', JSON.stringify(args));
      assert.deepEqual(requests, []);
    }
  }
  const listed = connection([thread(1)]).json;
  const errors = [{ message: 'unreturned detail', extensions: { classification: 'ValidationError' } }];
  const legacy = { data: { node: { messagingInbox: { threads: { edges: [], pageInfo: { hasNextPage: false } } } } } };
  const incomplete = structuredClone(listed);
  delete incomplete.data.node.messagingInbox.inboxItems.pageInfo;
  for (const [json, reason] of [
    [{ errors, data: null }, 'airbnb-graphql-errors'], [{ ...listed, errors }, 'airbnb-graphql-errors'],
    [null, 'airbnb-threads-shape-mismatch'], [{}, 'airbnb-threads-shape-mismatch'], [legacy, 'airbnb-threads-shape-mismatch'],
    [incomplete, 'airbnb-threads-shape-mismatch'], [connection([thread(1, { id: null })]).json, 'airbnb-threads-shape-mismatch']
  ]) {
    const { result } = await page.invoke(slug, {}, { respond: () => ({ text: JSON.stringify(json) }) });
    assert.equal(result.success, false);
    assert.equal(result.reason, reason, JSON.stringify(json));
    assert.equal(JSON.stringify(result).includes('unreturned'), false);
  }
  // A failed second page must not pass for a complete list.
  const partial = await page.invoke(slug, { limit: 30 }, { respond: request => variablesOf(request).endCursor
    ? { status: 503 } : inbox(numbers(40).map(number => thread(number)))(request) });
  assert.equal(partial.result.success, false);
  assert.equal(partial.result.data, undefined);
  assert.equal(partial.requests.length, 2);
});
