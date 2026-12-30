'use strict';

// Response fixtures follow the examples on https://docs.slack.dev/reference/methods, and blocks
// those on https://docs.slack.dev/reference/block-kit/blocks. The stored configuration follows
// the web client's own reader (client-boot, 2026-12-28).

const assert = require('node:assert/strict');
const { test } = require('node:test');
const { createBoundReadPage } = require('../helpers/bound-read-harness.js');

const TEAM = 'T0FIXTURE1';
const OTHER = 'T0FIXTURE2';
const ORG = 'E0FIXTURE3';
const tokens = { [TEAM]: 'xoxc-1-fixture-alpha', [OTHER]: 'xoxc-2-fixture-beta', [ORG]: 'xoxc-3-fixture-gamma' };
const team = id => ({ id, name: 'Fixture ' + id, url: 'https://fixture.slack.com/', user_id: 'U0FIXTURE1', token: tokens[id] });
// Another workspace comes first and is the last active one, so neither can stand in for the URL.
const config = { teams: { [OTHER]: team(OTHER), [TEAM]: team(TEAM), [ORG]: team(ORG) }, lastActiveTeamId: OTHER };

const channel = {
  id: 'C012AB3CD', name: 'general', is_channel: true, is_im: false, is_mpim: false, is_private: false, is_archived: false,
  is_member: true, creator: 'U012A3CDE', topic: { value: 'Announcements', creator: '', last_set: 0 },
  purpose: { value: 'For the team', creator: '', last_set: 0 }, num_members: 4
};
const mappedChannel = {
  id: 'C012AB3CD', name: 'general', is_channel: true, is_private: false, is_im: false, is_mpim: false, is_archived: false,
  is_member: true, num_members: 4, topic: { value: 'Announcements' }, purpose: { value: 'For the team' }
};
// is_private and is_mpim differ here, so neither can stand in for the other.
const privateChannel = { ...channel, id: 'C061EG9SL', name: 'layoffs', is_private: true };
const mappedPrivateChannel = { ...mappedChannel, id: 'C061EG9SL', name: 'layoffs', is_private: true };
const groupMessage = {
  ...channel, id: 'G0AKFJBEU', name: 'mpdm-ada--grace--1', is_channel: false, is_mpim: true, is_private: true, is_archived: true, is_member: false
};
const mappedGroupMessage = {
  ...mappedChannel, id: 'G0AKFJBEU', name: 'mpdm-ada--grace--1', is_channel: false, is_mpim: true, is_private: true, is_archived: true, is_member: false
};
const parentTs = '1482960137.003543';
const parent = { type: 'message', user: 'U061F7AUR', text: 'island', thread_ts: parentTs, reply_count: 1, unread_count: 0, ts: parentTs };
const reply = { type: 'message', user: 'U061F7AUR', text: 'one island', thread_ts: parentTs, parent_user_id: 'U061F7AUR', ts: '1483037603.017503' };
const mapped = ({ type, user, text, ts, thread_ts, reply_count }) =>
  JSON.parse(JSON.stringify({ type, user, text, ts, thread_ts, reply_count }));
const user = {
  id: 'W012A3CDE', team_id: TEAM, name: 'spengler', deleted: false, real_name: 'Egon Spengler', tz: 'America/Los_Angeles',
  profile: { avatar_hash: 'ge3b51ca72de', status_text: 'Print is dead', status_emoji: ':books:', display_name: 'spengler',
    email: 'spengler@fixture.example', image_72: 'https://fixture.example/72.jpg' },
  is_admin: true, is_owner: false, is_bot: false, has_2fa: false
};
const mappedUser = { id: 'W012A3CDE', name: 'spengler', real_name: 'Egon Spengler', is_admin: true, is_bot: false, deleted: false };
const otherFlags = { id: 'W07QCRPA4', is_admin: false, is_bot: true, deleted: true };
const file = {
  id: 'F0S43P1CZ', created: 1531763254, name: 'billair.gif', title: 'Bill in the air', filetype: 'gif', user: 'U061F7AUR',
  size: 144538, url_private: 'https://fixture.example/private.gif', permalink: 'https://fixture.example/billair.gif'
};
const paging = { count: 20, total: 47, page: 1, pages: 3 };
const match = {
  channel: { id: 'C12345678', is_private: false, name: 'general' }, iid: 'cb64bdaa', team: TEAM, text: 'The meaning of life',
  permalink: 'https://fixture.slack.com/archives/C12345678/p1508284197000015', ts: '1508284197.000015', type: 'message',
  user: 'U2U85N1RV', username: 'roach'
};
const cursor = { response_metadata: { next_cursor: 'bmV4dA==' } };

// For each read: arguments, method, form fields, response, result.
const reads = {
  'slack.conversations.list': [{}, 'conversations.list', { types: 'public_channel,private_channel', limit: '100' },
    { channels: [channel], ...cursor }, { channels: [mappedChannel], ...cursor }],
  'slack.list_channels': [{ limit: 20, cursor: 'a+b=', exclude_archived: true }, 'conversations.list',
    { types: 'public_channel', limit: '20', cursor: 'a+b=', exclude_archived: 'true' },
    { channels: [channel, privateChannel, groupMessage] },
    { channels: [mappedChannel, mappedPrivateChannel, mappedGroupMessage], response_metadata: { next_cursor: '' } }],
  'slack.list_members': [{ channel: 'C012AB3CD' }, 'conversations.members', { channel: 'C012AB3CD', limit: '100' },
    { members: ['U023BECGF', 'W012A3CDE'], ...cursor }, { members: ['U023BECGF', 'W012A3CDE'], ...cursor }],
  'slack.get_channel_info': [{ channel: 'C012AB3CD' }, 'conversations.info', { channel: 'C012AB3CD', include_num_members: 'true' },
    { channel }, { channel: mappedChannel }],
  'slack.get_user_profile': [{ user: 'W012A3CDE' }, 'users.info', { user: 'W012A3CDE' }, { user },
    { user: { ...mappedUser, tz: 'America/Los_Angeles', profile: { display_name: 'spengler', title: '', phone: '',
      email: 'spengler@fixture.example', status_text: 'Print is dead', status_emoji: ':books:', image_72: 'https://fixture.example/72.jpg' } } }],
  'slack.list_users': [{ limit: 2 }, 'users.list', { limit: '2' }, { members: [user, { ...user, ...otherFlags }], ...cursor },
    { members: [mappedUser, { ...mappedUser, ...otherFlags }], ...cursor }],
  'slack.list_files': [{ user: 'U061F7AUR' }, 'files.list', { count: '20', page: '1', user: 'U061F7AUR' }, { files: [file], paging },
    { files: [{ id: 'F0S43P1CZ', name: 'billair.gif', title: 'Bill in the air', filetype: 'gif', size: 144538, user: 'U061F7AUR',
      created: 1531763254, permalink: 'https://fixture.example/billair.gif' }], paging }],
  'slack.read_messages': [{ channel: 'C012AB3CD' }, 'conversations.history', { channel: 'C012AB3CD', limit: '20' },
    { messages: [reply, parent], has_more: true, pin_count: 0, ...cursor },
    { messages: [mapped(reply), mapped(parent)], has_more: true, ...cursor }],
  'slack.read_thread': [{ channel: 'C012AB3CD', ts: parentTs }, 'conversations.replies', { channel: 'C012AB3CD', ts: parentTs, limit: '20' },
    { messages: [parent, reply], has_more: false },
    { messages: [mapped(parent), mapped(reply)], has_more: false, response_metadata: { next_cursor: '' } }],
  'slack.search_messages': [{ query: 'life & "everything"' }, 'search.messages',
    { query: 'life & "everything"', count: '20', page: '1', sort: 'score', sort_dir: 'desc' },
    { query: 'life', messages: { matches: [match], total: 47, paging, pagination: { page_count: 3 } } },
    { messages: { total: 47, matches: [{ channel: { id: 'C12345678', name: 'general' }, user: 'U2U85N1RV', username: 'roach',
      text: match.text, ts: match.ts, permalink: match.permalink }], paging } }]
};

function pageFor(options = {}) {
  return createBoundReadPage({
    app: 'slack', url: 'https://app.slack.com/client/' + TEAM + '/C012AB3CD', localStorage: { localConfig_v2: config },
    secrets: Object.values(tokens),
    respond: () => ({ json: { ok: true, channels: [], messages: { matches: [], total: 0 }, members: [], files: [] } }),
    ...options
  });
}
const answer = body => ({ respond: () => ({ json: body }) });
const fields = request => Object.fromEntries(new URLSearchParams(request.body));

for (const [slug, [args, method, form, response, expected]] of Object.entries(reads)) {
  test(slug + ' posts ' + method + ' for the open workspace', async () => {
    const page = pageFor(answer({ ok: true, ...response }));
    const { result, requests } = await page.checkGuards(slug, args);
    assert.deepEqual(result.data, expected);
    assert.equal(requests.length, 1);
    const [request] = requests;
    assert.equal(request.url, 'https://app.slack.com/api/' + method);
    assert.equal(request.method, 'POST');
    assert.deepEqual([request.source, request.credentials, request.redirect], ['page', 'include', 'manual']);
    assert.deepEqual(request.headers, { Accept: 'application/json', 'Content-Type': 'application/x-www-form-urlencoded' });
    assert.deepEqual(fields(request), { token: tokens[TEAM], ...form });

    const contract = page.handlers[slug].boundRead;
    assert.deepEqual(contract.requests.map(rule => rule.origin + rule.path), ['https://app.slack.com/api/' + method]);

    for (const body of [{ ok: true }, [], null, { ...response, ok: 'true' }]) {
      const { result: refused } = await page.invoke(slug, args, answer(body));
      assert.equal(refused.success, false, JSON.stringify(body));
      assert.equal(refused.data, undefined);
    }
  });
}

test('Slack reads use the workspace in the tab URL and no other', async () => {
  const url = path => 'https://app.slack.com' + path;
  const read = async (path, localConfig = config) => {
    const { result, requests } = await pageFor({ url: url(path), localStorage: localConfig ? { localConfig_v2: localConfig } : {} })
      .invoke('slack.list_users', {});
    return result.success ? fields(requests[0]).token : (assert.deepEqual(requests, []), [result.code, result.reason]);
  };
  for (const [path, id] of [['/client/' + OTHER, OTHER], ['/client/' + ORG + '/C012AB3CD', ORG], ['/huddle/' + TEAM + '/C012AB3CD', TEAM]]) {
    assert.equal(await read(path), tokens[id], path);
  }
  const without = id => ({ ...config, teams: Object.fromEntries(Object.entries(config.teams).filter(([key]) => key !== id)) });
  const open = '/client/' + TEAM + '/C012AB3CD';
  const cases = [
    [open, null, 'RECIPE_LOGGED_OUT', 'slack-signed-out'],
    [open, 'not json', 'RECIPE_LOGGED_OUT', 'slack-signed-out'],
    // Signing out removes the teams and leaves the rest of the configuration.
    [open, { lastActiveTeamId: TEAM, prevTeams: { [TEAM]: { id: TEAM, isExpired: true } } }, 'RECIPE_LOGGED_OUT', 'slack-signed-out'],
    ['/client', { teams: {} }, 'RECIPE_LOGGED_OUT', 'slack-signed-out'],
    [open, without(TEAM), 'RECIPE_LOGGED_OUT', 'slack-workspace-signed-out'],
    [open, { teams: { ...config.teams, [TEAM]: { ...team(TEAM), token: undefined } } }, 'RECIPE_LOGGED_OUT', 'slack-workspace-signed-out'],
    [open, { teams: { ...config.teams, [TEAM]: { ...team(TEAM), token: 'xoxp-4-fixture-delta' } } }, 'RECIPE_LOGGED_OUT', 'slack-workspace-signed-out'],
    [open, { teams: { [TEAM]: team(OTHER) } }, 'RECIPE_DOM_FALLBACK_PENDING', 'slack-workspace-mismatch'],
    ['/', config, 'RECIPE_DOM_FALLBACK_PENDING', 'slack-workspace-not-selected'],
    ['/client', { teams: { [TEAM]: team(TEAM) } }, 'RECIPE_DOM_FALLBACK_PENDING', 'slack-workspace-not-selected'],
    ['/client/C012AB3CD?team=' + TEAM, config, 'RECIPE_DOM_FALLBACK_PENDING', 'slack-workspace-not-selected']
  ];
  for (const [path, stored, ...expected] of cases) assert.deepEqual(await read(path, stored), expected, path + ' ' + JSON.stringify(expected));
});

test('Slack error envelopes become typed failures', async () => {
  const page = pageFor();
  const rejected = ['not_authed', 'invalid_auth', 'token_revoked', 'token_expired', 'account_inactive', 'user_removed_from_team'];
  for (const [error, code, reason] of [
    ...rejected.map(error => [error, 'RECIPE_LOGGED_OUT', 'slack-session-rejected']),
    ['channel_not_found', 'RECIPE_DOM_FALLBACK_PENDING', 'slack-channel-not-found'],
    ['enterprise_is_restricted', 'RECIPE_DOM_FALLBACK_PENDING', 'slack-enterprise-is-restricted'],
    ['No query passed ' + tokens[TEAM], 'RECIPE_DOM_FALLBACK_PENDING', 'slack-error-response']
  ]) {
    const { result } = await page.invoke('slack.read_messages', reads['slack.read_messages'][0], answer({ ok: false, error, messages: [parent] }));
    assert.deepEqual([result.success, result.code, result.reason, result.data], [false, code, reason, undefined], error);
  }
  const { result } = await page.invoke('slack.list_users', {}, { respond: () => ({ status: 429, headers: { 'retry-after': '30' } }) });
  assert.deepEqual([result.code, result.retryAfterMs], ['RECIPE_RATE_LIMITED', 30000]);
});

test('Slack reads refuse an answer about something else', async () => {
  const page = pageFor();
  for (const [slug, body, reason] of [
    ['slack.get_channel_info', { channel: { ...channel, id: 'C0OTHER000' } }, 'slack-channel-mismatch'],
    ['slack.get_user_profile', { user: { ...user, id: 'W0OTHER000' } }, 'slack-user-mismatch'],
    ['slack.read_thread', { messages: [parent, { ...reply, thread_ts: '1400000000.000001' }] }, 'slack-thread-mismatch'],
    ['slack.read_thread', { messages: [{ ...parent, ts: '1400000000.000001', thread_ts: undefined }] }, 'slack-thread-mismatch'],
    ['slack.read_messages', { messages: [{ type: 'message', text: 'no timestamp' }] }, 'slack-response-shape'],
    ['slack.list_channels', { channels: [null] }, 'slack-response-shape'],
    ['slack.list_members', { members: [{ id: 'U023BECGF' }] }, 'slack-response-shape'],
    ['slack.search_messages', { messages: { matches: [match] } }, 'slack-response-shape']
  ]) {
    const { result } = await page.invoke(slug, reads[slug][0], answer({ ok: true, ...body }));
    assert.deepEqual([result.success, result.reason, result.data], [false, reason, undefined], slug);
  }
  // A message without replies has no thread_ts and is its own thread.
  const { result } = await page.invoke('slack.read_thread', reads['slack.read_thread'][0],
    answer({ ok: true, messages: [{ ...parent, thread_ts: undefined }] }));
  assert.equal(result.success, true);
});

test('Slack reads send every argument and the documented limits', async () => {
  const page = pageFor();
  const sent = async (slug, args) => fields((await page.run(slug, args)).requests[0]);
  // A filter, page or limit that got lost would return other data without any sign of it.
  const channelId = 'C012AB3CD';
  for (const [slug, args, added] of [
    ['slack.conversations.list', { types: 'mpim', limit: 3 }],
    ['slack.list_channels', { types: 'private_channel,im', limit: 3, cursor: 'bmV4dA==', exclude_archived: false }],
    ['slack.list_members', { channel: channelId, limit: 3, cursor: 'bmV4dA==' }],
    ['slack.list_users', { limit: 3, cursor: 'bmV4dA==' }],
    ['slack.list_files', { channel: channelId, count: 5, page: 3, types: 'images,pdfs', user: 'U061F7AUR' }],
    ['slack.read_messages', { channel: channelId, limit: 3, oldest: '1482960137.003543', latest: '1483037603.017503', cursor: 'bmV4dA==' },
      { inclusive: 'true' }],
    ['slack.read_thread', { channel: channelId, ts: parentTs, limit: 3, cursor: 'bmV4dA==' }],
    ['slack.search_messages', { query: 'life', count: 5, page: 3, sort: 'timestamp', sort_dir: 'asc' }]
  ]) {
    assert.deepEqual(Object.keys(args).sort(), Object.keys(page.handlers[slug].params.properties).sort(), slug + ' has another argument');
    const form = Object.fromEntries(Object.entries(args).map(([name, value]) => [name, String(value)]));
    assert.deepEqual(await sent(slug, args), { token: tokens[TEAM], ...form, ...added }, slug);
  }
  assert.equal((await sent('slack.list_channels', { limit: 1000 })).limit, '999');
  assert.equal((await sent('slack.search_messages', { query: 'x', count: 500 })).count, '100');
  assert.equal((await sent('slack.list_channels', { types: 'im' })).types, 'im');
  assert.deepEqual(await sent('slack.list_users', { cursor: '' }), { token: tokens[TEAM], limit: '100' });
  // The descriptor promises both bounds inclusive, and Slack excludes them by default.
  for (const bound of ['oldest', 'latest']) {
    const form = await sent('slack.read_messages', { channel: 'C012AB3CD', [bound]: parentTs });
    assert.deepEqual([form[bound], form.inclusive], [parentTs, 'true']);
  }
});

test('Slack reads keep what a caller needs to go on', async () => {
  const page = pageFor();
  const direct = await page.invoke('slack.list_channels', { types: 'im' }, answer({ ok: true,
    channels: [{ id: 'D0C0F7S8Y', created: 1498500348, is_im: true, user: 'U0BS9U4SV', is_user_deleted: false }] }));
  assert.deepEqual(direct.result.data.channels, [{ id: 'D0C0F7S8Y', name: '', is_channel: false, is_private: false, is_im: true,
    is_mpim: false, user: 'U0BS9U4SV', num_members: null, topic: { value: '' }, purpose: { value: '' } }]);

  const history = await page.invoke('slack.read_messages', { channel: 'C012AB3CD' }, answer({ ok: true, is_limited: true, has_more: false,
    messages: [{ type: 'message', subtype: 'bot_message', bot_id: 'B0FIXTURE1', username: 'alerts', text: '', ts: parentTs,
      attachments: [{ title: 'Disk full', fallback: 'Disk is 98% full', id: 1 }], files: [{ id: 'F0RDC39U1', name: 'graph.png', size: 1 }] }] }));
  assert.deepEqual(history.result.data, { has_more: false, is_limited: true, response_metadata: { next_cursor: '' },
    messages: [{ type: 'message', subtype: 'bot_message', bot_id: 'B0FIXTURE1', username: 'alerts', text: '', ts: parentTs,
      files: [{ id: 'F0RDC39U1', name: 'graph.png' }], attachments: [{ title: 'Disk full', text: 'Disk is 98% full' }] }] });
});

test('Slack messages return the words of their blocks and attachments', async () => {
  const page = pageFor();
  const plain = text => ({ type: 'plain_text', text, emoji: true });
  const section = (...elements) => ({ type: 'rich_text_section', elements });
  const word = text => ({ type: 'text', text });
  const richText = (...elements) => ({ type: 'rich_text', block_id: 'b1', elements });
  const list = (style, indent, item) => ({ type: 'rich_text_list', style, indent, elements: [section(word(item))] });
  const row = (...cells) => cells.map(text => text ? { type: 'raw_text', text } : richText(section()));
  const rich = richText(
    section({ type: 'user', user_id: 'U012AB3CD' }, word(' and '), { type: 'usergroup', usergroup_id: 'S0123456789' }, word(' in '),
      { type: 'channel', channel_id: 'C012AB3CD' }, word(' '), { type: 'broadcast', range: 'here' }, { type: 'emoji', name: 'sunny' }),
    { type: 'rich_text_list', style: 'bullet', elements: [section({ type: 'link', url: 'https://fixture.example/a', text: 'the log' }),
      section({ type: 'link', url: 'https://fixture.example/b' })] },
    { type: 'rich_text_quote', elements: [{ type: 'date', timestamp: 1810314000, format: '{date_long}', fallback: 'May 14, 2027' }, word(' or '),
      { type: 'date', timestamp: 1810314000, format: '{date_long}' }] },
    { type: 'rich_text_preformatted', elements: [word('exit '), { type: 'color', value: '#2eb67d' }] }
  );
  // What a person types is stored twice: as rich text, and as text with marks, escapes and names of mentions.
  const typedText = 'Hello &lt;Ada&gt; *bold _both_* ~gone~ `code` <https://fixture.example/a|the log> <https://fixture.example/b?x=1&amp;y=2> '
    + '<#C012AB3CD|general> <!subteam^S0123456789|@eng> :wave::skin-tone-2:\n*1. Goals*\n&gt; 2. quoted\n1. max. 3 people\n    a. Nested\n'
    + '        \u25aa\ufe0e Deep\n    \u25e6 Also\n\u2022 Last';
  const typed = richText(
    section(word('Hello <Ada> '), { ...word('bold '), style: { bold: true } }, { ...word('both'), style: { bold: true, italic: true } }, word(' '),
      { ...word('gone'), style: { strike: true } }, word(' '), { ...word('code'), style: { code: true } }, word(' '),
      { type: 'link', url: 'https://fixture.example/a', text: 'the log' }, word(' '),
      { type: 'link', url: 'https://fixture.example/b?x=1&y=2', text: '' }, word(' '), { type: 'channel', channel_id: 'C012AB3CD' }, word(' '),
      { type: 'usergroup', usergroup_id: 'S0123456789' }, word(' '), { type: 'emoji', name: 'wave', skin_tone: 2 }, word('\n'),
      { ...word('1. Goals'), style: { bold: true } }, word('\n')),
    { type: 'rich_text_quote', elements: [word('2. quoted')] },
    list('ordered', 0, 'max. 3 people'), list('ordered', 1, 'Nested'), list('bullet', 2, 'Deep'), list('bullet', 1, 'Also'), list('bullet', 0, 'Last')
  );
  const table = { type: 'table', rows: [row('Name', 'Mon', 'Tue'), row('Ada', '', 'on call'), row('Grace', 'on call', '')] };
  const tableText = 'Name | Mon | Tue\nAda |  | on call\nGrace | on call | ';
  const dataTable = { type: 'data_table', caption: 'Runs', rows: [row('Action', 'Run', 'Note'),
    [{ type: 'action_cell', element: { type: 'button', action_id: 'a3', text: plain('Open') }, fallback: { type: 'raw_text', text: 'Open' } },
      { type: 'raw_number', value: 1250, text: '1,250' }, richText(section(word('slow')), section(word('retried')))]] };
  const stage = { type: 'section', text: { type: 'mrkdwn', text: 'Stage: Negotiation' } };
  const layout = { type: 'layout', label: 'Deal', rows: [{ items: [{ block: stage, width: 'wide' }] }], fallback: [stage] };
  const task = { task_id: 't2', title: 'Fetching refunds', status: 'error', output: richText(section(word('No answer'))),
    sources: [{ type: 'url', url: 'https://fixture.example/c', text: 'Status page' }] };
  const taskText = 'Fetching refunds: error\nNo answer\n<https://fixture.example/c|Status page>';
  const plan = { type: 'plan', title: 'Report', tasks: [{ task_id: 't1', title: 'Fetched sales', status: 'complete' }, task] };
  const alert = [
    { type: 'header', block_id: 'b2', text: plain('Deploy failed') },
    { type: 'section', text: { type: 'mrkdwn', text: '*api* on main' }, fields: [plain('Env: prod'), plain('Run: 7')],
      accessory: { type: 'overflow', action_id: 'a1', options: [{ text: plain('Mute'), value: 'mute' }] } },
    { type: 'context', elements: [{ type: 'image', image_url: 'https://fixture.example/i.png', alt_text: 'clock' }, plain('2 minutes ago')] },
    { type: 'divider' },
    table,
    { type: 'actions', elements: [{ type: 'button', action_id: 'a2', text: plain('Retry'), value: 'retry-7' }] }
  ];
  const alertText = 'Deploy failed\n*api* on main\nEnv: prod\nRun: 7\nclock\n2 minutes ago\n' + tableText;
  const attached = [
    { fallback: '[no preview available]', id: 1, blocks: [{ type: 'section', text: plain('Disk full') }] },
    { fallback: 'x', id: 2, title: 'Build 7', pretext: 'CI', text: 'broken', fields: [{ title: 'State', value: 'failed', short: true }, { value: 'main' }] }
  ];
  const attachedTexts = [{ title: '', text: 'Disk full' }, { title: 'Build 7', text: 'CI\nbroken\nState: failed\nmain' }];
  const person = { subtype: undefined, bot_id: undefined, user: 'U061F7AUR' };
  const cases = [
    [{ text: '', blocks: alert }, alertText],
    [{ blocks: alert }, alertText],
    // The notification text stays, unless the blocks already contain it.
    [{ text: 'api is down', blocks: alert }, 'api is down\n' + alertText],
    [{ text: 'Deploy failed', blocks: alert }, alertText],
    // An app's rich text is not in its notification text, even when both start alike.
    [{ text: 'Deploy failed', blocks: [richText(section(word('Deploy of api failed with exit code 7. Owner: '), { type: 'user', user_id: 'U012AB3CD' }))] },
      'Deploy failed\nDeploy of api failed with exit code 7. Owner: <@U012AB3CD>'],
    [{ text: 'Step 17 failed', blocks: [richText(section(word('7 failed')))] }, 'Step 17 failed\n7 failed'],
    [{ text: '', blocks: [rich] }, '<@U012AB3CD> and <!subteam^S0123456789> in <#C012AB3CD> <!here>:sunny:\n'
      + '<https://fixture.example/a|the log>\nhttps://fixture.example/b\nMay 14, 2027 or <!date^1810314000^{date_long}>\nexit #2eb67d'],
    [{ text: '', blocks: [dataTable, layout] }, 'Runs\nAction | Run | Note\n | 1,250 | slow retried\nStage: Negotiation'],
    [{ text: '', blocks: [plan, { type: 'task_card', ...task }] }, 'Report\nFetched sales: complete\n' + taskText + '\n' + taskText],
    [{ text: '', attachments: attached }, '', attachedTexts],
    [{ ...person, text: typedText, blocks: [typed] }, typedText],
    [{ ...person, text: typedText, blocks: [typed, table] }, typedText + '\n' + tableText]
  ];
  for (const [message, text, attachments] of cases) {
    const posted = { type: 'message', subtype: 'bot_message', bot_id: 'B0FIXTURE1', ts: parentTs, ...message };
    for (const [slug, body] of [
      ['slack.read_messages', { messages: [posted] }],
      ['slack.read_thread', { messages: [posted] }],
      ['slack.search_messages', { messages: { matches: [{ ...match, text: undefined, ...message }], total: 1 } }]
    ]) {
      const { result } = await page.invoke(slug, reads[slug][0], answer({ ok: true, ...body }));
      const [found] = result.data.messages.matches || result.data.messages;
      assert.deepEqual([found.text, found.attachments], [text, attachments], slug + ' ' + text);
    }
  }
});

test('Slack reads refuse invalid arguments before any request', async () => {
  const page = pageFor();
  for (const [slug, args] of [
    ['slack.list_channels', { limit: 0 }], ['slack.list_channels', { limit: 1001 }], ['slack.conversations.list', { cursor: 'x' }],
    ['slack.get_channel_info', {}], ['slack.get_user_profile', { user: '' }], ['slack.read_thread', { channel: 'C012AB3CD' }],
    ['slack.search_messages', { query: 'x', sort: 'relevance' }], ['slack.list_files', { count: 101 }]
  ]) {
    for (const tier of ['T1a', 'T1b']) {
      const { result, requests } = await page.run(slug, args, { tier });
      assert.deepEqual([result.code, requests], ['RECIPE_SCHEMA_INVALID', []], slug + ' ' + JSON.stringify(args));
    }
  }
});

const SEND = 'slack.chat.postMessage';
const message = { channel: 'C012AB3CD', text: 'Lunch & "more" at 12?' };
const posted = { ok: true, channel: 'C012AB3CD', ts: '1503435956.000247', message: { type: 'message', text: message.text, ts: '1503435956.000247' } };
// https://docs.slack.dev/reference/methods/auth.test
const identity = id => ({ ok: true, url: 'https://fixture.slack.com/', team: 'Fixture', user: 'grace', team_id: id, user_id: 'U0FIXTURE1' });
const shell = (...ids) => '<html><script>boot(' + JSON.stringify(ids.map(id => ({ api_token: tokens[id] }))) + ')</script></html>';

// Sends one message through the router. html is the app root, whose content Slack does not document.
async function send({ html = shell(TEAM), identify = { json: identity(TEAM) }, reply = { json: posted }, isolatedGlobals, ...overrides } = {}) {
  const logged = [];
  const methods = ['log', 'info', 'warn', 'error', 'debug'];
  const original = methods.map(name => console[name]);
  methods.forEach(name => { console[name] = (...parts) => logged.push(parts); });
  try {
    const page = pageFor({ secrets: [], recipes: { [SEND]: { id: SEND } }, isolatedGlobals });
    const { result, requests } = await page.run(SEND, message, { tier: 'T1a', allowUnexpected: true, respond: request => ({
      'https://app.slack.com/': { text: html },
      'https://app.slack.com/api/auth.test': identify,
      'https://app.slack.com/api/chat.postMessage': reply
    })[request.url], ...overrides });
    assert.doesNotMatch(JSON.stringify([result, logged]), /xoxc-/, 'The token left the request');
    return { result, requests, sent: requests.filter(request => request.url.endsWith('chat.postMessage')).length };
  } finally {
    methods.forEach((name, index) => { console[name] = original[index]; });
  }
}

test('A Slack message goes out with the token of the workspace in the tab URL', async () => {
  const { result, requests } = await send();
  assert.equal(result.success, true);
  assert.deepEqual(result.data, posted);
  assert.deepEqual(requests.map(({ method, url }) => method + ' ' + url), ['GET https://app.slack.com/',
    'POST https://app.slack.com/api/auth.test', 'POST https://app.slack.com/api/chat.postMessage']);
  assert.deepEqual(fields(requests[1]), { token: tokens[TEAM] });
  assert.deepEqual(fields(requests[2]), { token: tokens[TEAM], ...message });
  for (const request of requests) assert.doesNotMatch(JSON.stringify([request.url, request.headers]), /xoxc-/);
  const org = await send({ html: shell(ORG), identify: { json: identity(ORG) }, tabUrl: 'https://app.slack.com/client/' + ORG });
  assert.equal(fields(org.requests[2]).token, tokens[ORG]);
});

test('A Slack message is not sent when the workspace is not proven', async () => {
  const PENDING = 'RECIPE_DOM_FALLBACK_PENDING';
  for (const [options, code, reason, steps] of [
    [{ tabUrl: 'https://app.slack.com/' }, PENDING, 'slack-workspace-not-selected', 0],
    [{ tabUrl: 'https://app.slack.com/client?next=/client/' + TEAM }, PENDING, 'slack-workspace-not-selected', 0],
    // What Slack serves to the public: no token, and only the name of the storage that holds it.
    [{ html: '<html><script>JSON.parse(localStorage.localConfig_v2)</script></html>' }, PENDING, 'missing-slack-xoxc', 1],
    [{ html: shell(TEAM, OTHER) }, PENDING, 'slack-workspace-ambiguous', 1],
    [{ html: shell(OTHER, TEAM) }, PENDING, 'slack-workspace-ambiguous', 1],
    [{ html: shell(OTHER), identify: { json: identity(OTHER) } }, PENDING, 'slack-workspace-unconfirmed', 2],
    [{ identify: { json: { ...identity(TEAM), ok: false } } }, PENDING, 'slack-workspace-unconfirmed', 2],
    [{ identify: { text: '<html>Sign in</html>' } }, PENDING, 'slack-workspace-unconfirmed', 2],
    [{ identify: { json: { ok: false, error: 'invalid_auth' } } }, 'RECIPE_LOGGED_OUT', 'slack-session-rejected', 2],
    [{ identify: { status: 503 } }, 'RECIPE_HTTP_5XX', 'http-503', 2],
    [{ respond: request => request.method === 'GET' ? { text: shell(TEAM) } : undefined }, 'RECIPE_NETWORK_ERROR', 'network', 2]
  ]) {
    const { result, requests, sent } = await send(options);
    assert.deepEqual([result.success, result.code, result.reason, requests.length, sent], [false, code, reason, steps, 0], reason);
  }
  // A token that appears twice is still one token.
  assert.equal((await send({ html: shell(TEAM, TEAM) })).result.success, true);
});

test('A Slack message is not offered to the page of another site', async () => {
  for (const tabUrl of ['https://unrelated.example/', 'https://unrelated.example/client/' + TEAM,
    'https://app.slack.com.unrelated.example/client/' + TEAM, 'https://fixture.slack.com/client/' + TEAM]) {
    const { result, requests } = await send({ tabUrl, origin: new URL(tabUrl).origin });
    assert.deepEqual([result.success, result.code, result.reason, result.fellBackToDom, requests.length],
      [false, 'RECIPE_ORIGIN_MISMATCH', 'slack-tab-origin', undefined, 0], tabUrl);
  }
});

test('A Slack message that Slack refuses is reported with the error word', async () => {
  for (const word of ['channel_not_found', 'not_in_channel', 'msg_too_long', 'restricted_action', 'is_archived']) {
    const { result, sent } = await send({ reply: { json: { ok: false, error: word } } });
    assert.deepEqual([result.success, result.code, result.reason, result.error, sent],
      [false, 'RECIPE_WRITE_REFUSED', 'slack-' + word.replace(/_/g, '-'), 'Slack refused the message: ' + word + '. Nothing was posted.', 1]);
    assert.equal(result.fellBackToDom, undefined);
  }
  const limits = [{ status: 429, headers: { 'retry-after': '30' } },
    { json: { ok: false, error: 'ratelimited' } }, { json: { ok: false, error: 'rate_limited' } }];
  for (const [index, reply] of limits.entries()) {
    const { result } = await send({ reply });
    assert.deepEqual([result.code, result.retryAfterMs], ['RECIPE_RATE_LIMITED', index ? undefined : 30000]);
  }
  const { result } = await send({ reply: { json: { ok: false, error: 'token_revoked' } } });
  assert.deepEqual([result.code, result.reason], ['RECIPE_LOGGED_OUT', 'slack-session-rejected']);
});

test('A Slack message with an unknown outcome does not invite a second one', async () => {
  const lost = request => request.url.endsWith('chat.postMessage') ? undefined
    : request.method === 'GET' ? { text: shell(TEAM) } : { json: identity(TEAM) };
  for (const options of [
    { respond: lost }, { reply: { status: 502, text: '<html>Bad gateway</html>' } },
    { reply: { status: 500, json: { ok: false, error: 'service_unavailable' } } },
    { reply: { json: { ok: false, error: 'fatal_error' } } }, { reply: { json: { ok: false, error: 'internal_error' } } },
    { reply: { text: '<html>' + tokens[TEAM] + '</html>' } }, { reply: { json: {} } }, { reply: { json: { ...posted, ok: 'true' } } },
    { reply: { json: { ok: false, error: 'Bad token ' + tokens[TEAM] } } }, { reply: { type: 'opaqueredirect' } }
  ]) {
    const { result, sent } = await send(options);
    const where = JSON.stringify(options);
    assert.deepEqual([result.success, result.code, result.mayHaveExecuted, result.data, sent],
      [false, 'RECOVERY_AMBIGUOUS', true, undefined, 1], where);
    assert.match(result.error, /may have been posted\. Check the channel before sending it again/, where);
  }
});

test('A page that replaces Slack during a send gets neither the token nor the message', async () => {
  // The tab's address still says Slack, because the new page commits after the worker has looked at it.
  const elsewhere = 'https://unrelated.example/';
  const steps = ['https://app.slack.com/', 'https://app.slack.com/api/auth.test'];
  for (const done of [0, 1, 2]) {
    const location = new URL(done ? 'https://app.slack.com/client/' + TEAM : elsewhere);
    const { result, requests } = await send({ isolatedGlobals: { location }, afterRequest: request => {
      if (request.url === steps[done - 1]) location.href = elsewhere;
    } });
    assert.deepEqual([result.success, result.code, result.mayHaveExecuted, requests.map(request => request.url)],
      [false, 'RECIPE_ORIGIN_MISMATCH', undefined, steps.slice(0, done)]);
  }
});

test('A Slack send stops when the tab has left Slack and ends before the MCP call does', async () => {
  const moved = { success: false, code: 'RECIPE_ORIGIN_MISMATCH', errorCode: 'RECIPE_ORIGIN_MISMATCH', error: 'RECIPE_ORIGIN_MISMATCH' };
  const answers = [{ success: true, status: 200, text: shell(TEAM) }, { success: true, status: 200, data: identity(TEAM) }, moved];
  const specs = [];
  const result = await pageFor().handlers[SEND].handle(message, {
    tabId: 7, url: 'https://app.slack.com/client/' + TEAM, executeBoundSpec: async spec => answers[specs.push(spec) - 1]
  });
  assert.deepEqual(result, moved);
  // An MCP call waits 30 seconds. A post that outlasts it would be reported as a plain timeout.
  assert.ok(specs.reduce((total, spec) => total + spec.timeoutMs, 0) < 30000);
});
