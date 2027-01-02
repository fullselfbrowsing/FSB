'use strict';

const assert = require('node:assert/strict');
const { test } = require('node:test');
const { createBoundReadPage } = require('../helpers/bound-read-harness.js');

const mail = 'https://outlook.cloud.microsoft/mail/';
const graph = 'https://graph.microsoft.com';
const rest = 'https://outlook.office.com';
const app = '9199bf20-a13f-4107-85dc-02114787ef48';
const personalApp = '2821b473-fe24-4c86-ba16-62834d6e80c3';
const tokens = { graph: 'fixture-graph-token', rest: 'fixture-rest-token', other: 'fixture-other-token' };
const everything = ['User.Read', 'Mail.ReadWrite', 'Calendars.ReadWrite'];
const past = -60;

// The plain msal-browser cache of one account. grants lists its tokens as [resource, permissions, secret, lifetime].
function account(name, grants, clientId = app) {
  const home = name + '-oid.fixture-tenant';
  const entry = { homeAccountId: home, environment: 'login.windows.net', realm: 'fixture-tenant', clientId };
  // A sign-in name can have capitals that the address in the URL does not have.
  const claims = Buffer.from(JSON.stringify({ oid: name + '-oid', preferred_username: name + '@Fixture.example' })).toString('base64url');
  // As in MSAL, every key starts with the home account ID.
  return { name, entry, entries: {
    [home + '-account']: { ...entry, localAccountId: name + '-oid' },
    [home + '-id']: { ...entry, credentialType: 'IdToken', secret: 'e30.' + claims + '.fixture' },
    ...Object.fromEntries(grants.map(([resource, permissions, secret, lifetime = 3600], index) => [home + '-access-' + index, { ...entry,
      credentialType: 'AccessToken', tokenType: 'Bearer', secret, cachedAt: '1', expiresOn: String(Math.floor(Date.now() / 1000) + lifetime),
      target: ['openid', ...permissions.map(permission => resource + '/' + permission)].join(' ') }]))
  } };
}

function cache(accounts, active) {
  const keys = (kind, owners = accounts) => owners.flatMap(({ entries }) => Object.keys(entries).filter(key => key.includes(kind)));
  const indexes = accounts.map(({ entry: { clientId } }) => {
    const owners = accounts.filter(({ entry }) => entry.clientId === clientId);
    return ['msal.token.keys.' + clientId, { idToken: keys('-id', owners), accessToken: keys('-access-', owners), refreshToken: [] }];
  });
  return { ...Object.assign({}, ...accounts.map(({ entries }) => entries)), 'msal.account.keys': keys('-account'), ...Object.fromEntries(indexes),
    ...(active ? { ['msal.' + active.entry.clientId + '.active-account-filters']: { homeAccountId: active.entry.homeAccountId, localAccountId: active.name + '-oid',
      tenantId: active.entry.realm } } : {}) };
}

const ada = account('ada', [[graph, everything, tokens.graph]]);
// What many work accounts have: a narrow Graph token beside a broad Outlook REST token.
const narrow = account('ada', [[graph, ['User.Read'], tokens.graph], [rest, everything, tokens.rest]]);

function outlook(options = {}) {
  return createBoundReadPage({ app: 'outlook', url: mail, localStorage: cache([ada]), secrets: Object.values(tokens), ...options });
}

const person = (name, address) => ({ emailAddress: { name, address } });
const message = { id: 'AAMkAGI2-msg_1=', subject: 'Quarterly close', from: person('Ben', 'ben@fixture.example'), toRecipients: [person('Ada', 'ada@fixture.example')],
  receivedDateTime: '2026-12-01T09:00:00Z', isRead: false, hasAttachments: true, importance: 'high', bodyPreview: 'Numbers attached' };
const messageSummary = { id: message.id, subject: 'Quarterly close', from: { name: 'Ben', address: 'ben@fixture.example' },
  to: [{ name: 'Ada', address: 'ada@fixture.example' }], received_at: '2026-12-01T09:00:00Z', is_read: false, has_attachments: true, importance: 'high',
  preview: 'Numbers attached' };
const event = { id: 'AAMkAGI2-evt_1=', subject: 'Planning', bodyPreview: 'Agenda', start: { dateTime: '2026-12-02T10:00:00.0000000', timeZone: 'UTC' },
  end: { dateTime: '2026-12-02T11:00:00.0000000', timeZone: 'UTC' }, isAllDay: false, location: { displayName: 'Room 1' }, organizer: person('Ben', 'ben@fixture.example'),
  isCancelled: false, isOnlineMeeting: true, onlineMeeting: { joinUrl: 'https://meet.fixture.example/1' }, showAs: 'busy', type: 'occurrence',
  responseStatus: { response: 'notResponded', time: '0001-01-01T00:00:00Z' }, webLink: 'https://outlook.fixture.example/evt' };
const eventSummary = { id: event.id, subject: 'Planning', start: { date_time: '2026-12-02T10:00:00.0000000', time_zone: 'UTC' },
  end: { date_time: '2026-12-02T11:00:00.0000000', time_zone: 'UTC' }, is_all_day: false, location: 'Room 1', organizer: { name: 'Ben', address: 'ben@fixture.example' },
  is_cancelled: false, show_as: 'busy', is_online_meeting: true, online_meeting_url: 'https://meet.fixture.example/1', type: 'occurrence',
  response_status: 'notResponded', web_link: 'https://outlook.fixture.example/evt', preview: 'Agenda' };
const summaryFields = 'id,subject,from,toRecipients,receivedDateTime,isRead,hasAttachments,importance,bodyPreview';
const eventFields = 'id,subject,bodyPreview,start,end,isAllDay,location,organizer,isCancelled,isOnlineMeeting,onlineMeeting,showAs,type,responseStatus,webLink';
const attachment = { id: 'AAMkAGI2-att_1=', name: 'notes.txt', contentType: 'text/plain', size: 6, isInline: false };
const internal = { '@odata.context': graph + '/v1.0/$metadata#internal', '@odata.etag': 'internal', changeKey: 'internal' };

// slug: [args, path, query, response, result]. A list response stands for its rows.
const reads = {
  get_message: [{ message_id: message.id }, '/me/messages/AAMkAGI2-msg_1%3D',
    { $select: summaryFields + ',ccRecipients,bccRecipients,body,webLink,conversationId,categories,flag' },
    { ...message, ccRecipients: [person('Cy', 'cy@fixture.example')], bccRecipients: [person('Dee', 'dee@fixture.example')],
      body: { contentType: 'html', content: '<p>Numbers</p>' }, webLink: 'https://outlook.fixture.example/msg', conversationId: 'AAQk-1', categories: ['Blue'],
      flag: { flagStatus: 'flagged' } },
    { message: { ...messageSummary, cc: [{ name: 'Cy', address: 'cy@fixture.example' }], bcc: [{ name: 'Dee', address: 'dee@fixture.example' }], body_type: 'html',
      body: '<p>Numbers</p>', web_link: 'https://outlook.fixture.example/msg', conversation_id: 'AAQk-1', categories: ['Blue'], flag_status: 'flagged' } }],
  list_messages: [{ folder_id: 'SentItems', limit: 2, skip: 4, filter: 'isRead eq false or isDraft eq true' }, '/me/mailFolders/SentItems/messages',
    { $select: summaryFields, $filter: 'receivedDateTime ge 1900-01-01T00:00:00Z and (isRead eq false or isDraft eq true)', $orderby: 'receivedDateTime desc',
      $top: '2', $skip: '4', $count: 'true' }, [message], { messages: [messageSummary], total_count: 9, has_more: false }],
  search_messages: [{ query: 'subject:"quarterly close" \\ 50% & more', limit: 3 }, '/me/messages',
    { $search: '"subject:\\"quarterly close\\" \\\\ 50% & more"', $select: summaryFields, $top: '3' }, [message],
    { messages: [messageSummary], total_count: 9, has_more: false }],
  list_folders: [{ parent_folder_id: 'AAMk-folder', include_hidden: true }, '/me/mailFolders/AAMk-folder/childFolders',
    { $select: 'id,displayName,parentFolderId,childFolderCount,unreadItemCount,totalItemCount', $top: '50', includeHiddenFolders: 'true' },
    [{ id: 'AAMk-child', displayName: 'Invoices', parentFolderId: 'AAMk-folder', childFolderCount: 1, unreadItemCount: 2, totalItemCount: 3 }],
    { folders: [{ id: 'AAMk-child', display_name: 'Invoices', parent_folder_id: 'AAMk-folder', child_folder_count: 1, unread_count: 2, total_count: 3 }],
      total_count: 9, has_more: false }],
  list_attachments: [{ message_id: message.id }, '/me/messages/AAMkAGI2-msg_1%3D/attachments', { $select: 'id,name,contentType,size,isInline' }, [attachment],
    { attachments: [{ id: attachment.id, name: 'notes.txt', content_type: 'text/plain', size: 6, is_inline: false }], total_count: 9, has_more: false }],
  get_attachment_content: [{ message_id: message.id, attachment_id: attachment.id }, '/me/messages/AAMkAGI2-msg_1%3D/attachments/AAMkAGI2-att_1%3D', {},
    { '@odata.type': '#microsoft.graph.fileAttachment', ...attachment, contentId: 'internal', contentBytes: Buffer.from('Gr\u00fc\u00dfe').toString('base64') },
    { name: 'notes.txt', content_type: 'text/plain', size: 6, encoding: 'text', content: 'Gr\u00fc\u00dfe' }],
  list_calendars: [{}, '/me/calendars', { $select: 'id,name,color,hexColor,isDefaultCalendar,canEdit,canShare,canViewPrivateItems,owner', $top: '50' },
    [{ id: 'AAMk-cal', name: 'Calendar', color: 'lightBlue', hexColor: '#0078d4', isDefaultCalendar: true, canEdit: true, canShare: false, canViewPrivateItems: true,
      owner: { name: 'Ada', address: 'ada@fixture.example' } }],
    { calendars: [{ id: 'AAMk-cal', name: 'Calendar', color: 'lightBlue', hex_color: '#0078d4', is_default: true, can_edit: true, can_share: false,
      can_view_private_items: true, owner: { name: 'Ada', address: 'ada@fixture.example' } }], total_count: 9, has_more: false }],
  list_events: [{ calendar_id: 'AAMk-cal', limit: 5, skip: 10, filter: 'isCancelled eq false', time_zone: 'America/New_York' }, '/me/calendars/AAMk-cal/events',
    { $select: eventFields, $orderby: 'start/dateTime', $top: '5', $skip: '10', $filter: 'isCancelled eq false', $count: 'true' }, [event],
    { events: [eventSummary], total_count: 9, has_more: false }],
  get_event: [{ event_id: event.id, time_zone: 'Central Standard Time (Mexico)' }, '/me/events/AAMkAGI2-evt_1%3D',
    { $select: eventFields + ',body,attendees,importance,sensitivity,categories,isReminderOn,reminderMinutesBeforeStart,hasAttachments,responseRequested,'
      + 'seriesMasterId,recurrence,createdDateTime,lastModifiedDateTime' },
    { ...event, body: { contentType: 'html', content: '<p>Agenda</p>' }, attendees: [{ type: 'optional', status: { response: 'tentativelyAccepted' },
      ...person('Cy', 'cy@fixture.example') }], importance: 'low', sensitivity: 'private', categories: ['Red'], isReminderOn: true, reminderMinutesBeforeStart: 15,
      hasAttachments: true, responseRequested: true, seriesMasterId: 'AAMk-series', recurrence: null, createdDateTime: '2026-11-01T08:00:00Z',
      lastModifiedDateTime: '2026-11-02T08:00:00Z' },
    { event: { ...eventSummary, body_type: 'html', body: '<p>Agenda</p>', attendees: [{ name: 'Cy', address: 'cy@fixture.example', type: 'optional',
      response: 'tentativelyAccepted' }], importance: 'low', sensitivity: 'private', categories: ['Red'], is_reminder_on: true, reminder_minutes_before_start: 15,
      has_attachments: true, response_requested: true, series_master_id: 'AAMk-series', is_recurring: true, created_at: '2026-11-01T08:00:00Z',
      last_modified_at: '2026-11-02T08:00:00Z' } }],
  get_calendar_view: [{ start: '2026-12-02T00:00:00-05:00', end: '2026-12-03T00:00' }, '/me/calendarView', { startDateTime: '2026-12-02T00:00:00-05:00',
    endDateTime: '2026-12-03T00:00', $select: eventFields, $orderby: 'start/dateTime', $top: '50' }, [event], { events: [eventSummary], total_count: 9, has_more: false }]
};
const envelope = body => Array.isArray(body) ? { ...internal, '@odata.count': 9, value: body.map(row => ({ ...row, ...internal })) } : { ...internal, ...body };

// The REST reference spells the same names and enumerations in PascalCase, and HTML in capitals.
const enumerations = /^(?:contentType|importance|flagStatus|color|showAs|type|response|sensitivity)$/;
const pascal = text => text[0].toUpperCase() + text.slice(1);
function asRest(value, name) {
  if (Array.isArray(value)) return value.map(row => asRest(row));
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([key, entry]) => [pascal(key), asRest(entry, key)]));
  return enumerations.test(name) && !value.includes('/') ? value === 'html' ? 'HTML' : pascal(value) : value;
}

function sent(request) {
  const url = new URL(request.url);
  return { method: request.method, path: url.origin + url.pathname, query: Object.fromEntries(url.searchParams), headers: request.headers, credentials: request.credentials };
}
const expected = (base, path, query, token, args) => [{ method: 'GET', path: base + path, query, credentials: 'omit', headers: {
  Accept: 'application/json', Authorization: 'Bearer ' + token, ...(args.time_zone ? { Prefer: 'outlook.timezone="' + args.time_zone + '"' } : {}) } }];

test('the profile comes from Graph', async () => {
  const profile = { ...internal, id: 'ada-oid', displayName: 'Ada', mail: null, userPrincipalName: 'ada@fixture.example' };
  const page = outlook({ respond: () => ({ json: profile }) });
  const { result, requests } = await page.checkGuards('outlook.get_current_user');
  assert.deepEqual(requests.map(sent), expected(graph + '/v1.0', '/me', { $select: 'id,displayName,mail,userPrincipalName' }, tokens.graph, {}));
  assert.deepEqual(result, { success: true, status: 200, tier: 'T1b', data: { user: { id: 'ada-oid', display_name: 'Ada', email: 'ada@fixture.example' } } });
  profile.mail = 'ada.b@fixture.example';
  assert.equal((await page.invoke('outlook.get_current_user')).result.data.user.email, 'ada.b@fixture.example');
  const restOnly = outlook({ localStorage: cache([account('ada', [[rest, everything, tokens.rest]])]) });
  assert.equal((await restOnly.invoke('outlook.get_current_user')).result.reason, 'microsoft-token-missing');
});

test('mail and calendar reads send one documented Graph request and return the promised fields', async () => {
  for (const [action, [args, path, query, body, data]] of Object.entries(reads)) {
    const { result, requests } = await outlook({ respond: () => ({ json: envelope(body) }) }).checkGuards('outlook.' + action, args);
    assert.deepEqual(requests.map(sent), expected(graph + '/v1.0', path, query, tokens.graph, args), action);
    assert.deepEqual(result, { success: true, status: 200, data, tier: 'T1b' }, action);
  }
});

test('a read uses Outlook REST when only that token has the permission, with the same result', async () => {
  for (const [action, [args, path, { $select, ...query }, body, data]] of Object.entries(reads)) {
    // Lists of messages and events select their fields, because a full row holds the whole body. The reference does not
    // document every calendar field, so all of them are read.
    const isSelected = /messages|folders|attachments|events|view/.test(action);
    const fields = $select?.split(',').map(pascal).join(',');
    const response = asRest(envelope(body));
    if (action === 'list_calendars') response.Value.forEach(row => { delete row.HexColor; delete row.IsDefaultCalendar; });
    // The $metadata of the service has the meeting fields of Graph. Its older OnlineMeetingUrl is null for a Teams meeting.
    for (const row of response.Value || [response]) if (row.OnlineMeeting) row.OnlineMeetingUrl = null;
    const { Value, ...rows } = response;
    const respond = ({ url }) => {
      const selected = new URL(url).searchParams.get('$select')?.split(',');
      const pick = row => selected ? Object.fromEntries(Object.entries(row).filter(([key]) => selected.includes(key))) : row;
      return { json: Value ? { ...rows, value: Value.map(pick) } : rows };
    };
    const { result, requests } = await outlook({ localStorage: cache([narrow]), respond }).checkGuards('outlook.' + action, args);
    assert.deepEqual(requests.map(sent), expected(rest + '/api/v2.0', path,
      isSelected ? { ...query, $select: fields } : query, tokens.rest, args), action);
    if (action === 'list_calendars') {
      // is_default is left out rather than reported as false.
      const { is_default: _unknown, ...calendar } = data.calendars[0];
      assert.deepEqual(result.data, { ...data, calendars: [{ ...calendar, hex_color: '' }] });
    } else {
      assert.deepEqual(result.data, data, action);
    }
  }
});

test('defaults, further pages and other attachment types', async () => {
  const invoke = async (action, args, body) => {
    const { result, requests } = await outlook({ respond: () => ({ json: body }) }).invoke('outlook.' + action, args);
    return { result, url: new URL(requests[0].url) };
  };
  const inbox = await invoke('list_messages', {}, { value: [], '@odata.nextLink': graph + '/v1.0/me/mailFolders/Inbox/messages?$skip=10' });
  assert.equal(inbox.url.pathname + inbox.url.search, '/v1.0/me/mailFolders/Inbox/messages?%24select=' + encodeURIComponent(summaryFields)
    + '&%24orderby=receivedDateTime%20desc&%24top=10&%24count=true');
  assert.deepEqual(inbox.result.data, { messages: [], has_more: true });
  for (const [action, args, path, top] of [['list_folders', {}, '/me/mailFolders', '50'], ['list_events', {}, '/me/events', '10'],
    ['search_messages', { query: 'budget' }, '/me/messages', '10'], ['get_calendar_view', { calendar_id: 'AAMk-cal', start: '2026-12-02T00:00:00Z',
      end: '2026-12-03T00:00:00.5+05:30', limit: 100 }, '/me/calendars/AAMk-cal/calendarView', '100']]) {
    const { url, result } = await invoke(action, args, { value: [] });
    assert.deepEqual([url.pathname, url.searchParams.get('$top'), url.searchParams.has('includeHiddenFolders')], ['/v1.0' + path, top, false]);
    assert.equal(result.data.has_more, false);
  }
  const ids = { message_id: message.id, attachment_id: attachment.id };
  const image = await invoke('get_attachment_content', ids, { ...attachment, name: 'a.png', contentType: 'image/png', contentBytes: 'iVBORw==' });
  assert.deepEqual(image.result.data, { name: 'a.png', content_type: 'image/png', size: 6, encoding: 'base64', content: 'iVBORw==' });
  const attached = await invoke('get_attachment_content', ids, { ...attachment, '@odata.type': '#microsoft.graph.itemAttachment', contentType: null });
  assert.deepEqual([attached.result.success, attached.result.reason], [false, 'outlook-attachment-is-not-a-file']);
  // Office.js convertToRestId turns the / and + of an Exchange Web Services ID into - and _.
  const exchange = await invoke('get_message', { message_id: 'AAMk+a/b+/=' }, { ...message, id: 'AAMk_a-b_-=' });
  assert.equal(exchange.url.pathname, '/v1.0/me/messages/AAMk_a-b_-%3D');
  assert.equal(exchange.result.data.message.id, 'AAMk_a-b_-=');
  assert.equal((await invoke('get_message', { message_id: 'AAMk+a/b+/=' }, { ...message, id: 'AAMk-a_b-_=' })).result.reason, 'outlook-item-mismatch');
  assert.equal((await invoke('list_folders', { parent_folder_id: 'AAMk+a/b=' }, { value: [] })).url.pathname, '/v1.0/me/mailFolders/AAMk_a-b%3D/childFolders');
  // Every yes/no field with the opposite of its value in the fixtures above. A single event is not a recurring one.
  const flip = row => Object.fromEntries(Object.entries(row).map(([key, value]) => [key, typeof value === 'boolean' ? !value : value]));
  for (const [action, rows] of [['list_messages', 'messages'], ['list_attachments', 'attachments'], ['list_calendars', 'calendars'], ['list_events', 'events']]) {
    const [args, , , [row], data] = reads[action];
    assert.deepEqual((await invoke(action, args, { value: [flip(row)] })).result.data[rows], [flip(data[rows][0])], action);
  }
  const [eventArgs, , , fullEvent, { event: eventDetail }] = reads.get_event;
  const single = await invoke('get_event', eventArgs, { ...flip(fullEvent), type: 'singleInstance' });
  assert.deepEqual(single.result.data.event, { ...flip(eventDetail), type: 'singleInstance' });
  // An event that does not say whether it is an online meeting is not reported as an offline one.
  const { isOnlineMeeting: _flag, onlineMeeting: _link, ...unstated } = { ...event, onlineMeetingUrl: null };
  const { is_online_meeting: _known, online_meeting_url: _url, ...summary } = eventSummary;
  assert.deepEqual((await invoke('list_events', {}, { value: [unstated, { ...event, isOnlineMeeting: false, onlineMeeting: null }] })).result.data.events,
    [summary, { ...eventSummary, is_online_meeting: false, online_meeting_url: '' }]);
  assert.equal('is_online_meeting' in (await invoke('get_event', { event_id: event.id }, unstated)).result.data.event, false);
});

test('a read uses the account that the page has active and refuses to guess', async () => {
  const ben = account('ben', [[graph, everything, tokens.other], [rest, everything, tokens.other]]);
  const read = async options => (await outlook({ respond: () => ({ json: { value: [] } }), ...options }).invoke('outlook.list_messages'));
  for (const [active, token] of [[ada, tokens.graph], [ben, tokens.other]]) {
    assert.equal((await read({ localStorage: cache([ben, ada], active) })).requests[0].headers.Authorization, 'Bearer ' + token);
  }
  const both = account('ada', [[rest, everything, tokens.rest], [graph, everything, tokens.graph]]);
  assert.equal((await read({ localStorage: cache([both]) })).requests[0].headers.Authorization, 'Bearer ' + tokens.graph);
  // Ada's Graph token has expired, and her Outlook REST token has not.
  const renewed = account('ada', [[graph, everything, tokens.graph, past], [rest, everything, tokens.rest]]);
  assert.equal((await read({ localStorage: cache([renewed]) })).requests[0].headers.Authorization, 'Bearer ' + tokens.rest);
  for (const [reason, options] of [
    ['microsoft-signed-out', { localStorage: {} }],
    ['microsoft-account-ambiguous', { localStorage: cache([ada, ben]) }],
    ['microsoft-token-missing', { localStorage: cache([account('ada', [[graph, ['User.Read'], tokens.graph]]), ben], ada) }],
    ['microsoft-token-missing', { localStorage: cache([account('ada', [[graph, ['Mail.ReadBasic'], tokens.graph]])]) }],
    ['microsoft-token-expired', { localStorage: cache([account('ada', [[graph, everything, tokens.graph, past]])]) }],
    ['microsoft-token-expired', { localStorage: cache([account('ada', [[graph, ['User.Read'], tokens.graph], [rest, everything, tokens.rest, past]])]) }],
    ['outlook-other-mailbox-open', { url: mail + 'team@fixture.example/' }],
    ['outlook-other-mailbox-open', { url: 'https://outlook.cloud.microsoft/calendar/team%40fixture.example/view/week' }],
    ['outlook-other-mailbox-open', { url: mail + '1/inbox' }]
  ]) {
    const { result, requests } = await read(options);
    assert.deepEqual([result.reason, result.code, requests], [reason, reason === 'microsoft-signed-out' ? 'RECIPE_LOGGED_OUT' : 'RECIPE_DOM_FALLBACK_PENDING', []]);
  }
  for (const url of [mail + '0/inbox', mail + 'Ada@fixture.example/', mail + 'inbox/id/AAQk%2F1', 'https://outlook.cloud.microsoft/calendar/view/week']) {
    assert.equal((await read({ url })).result.success, true, url);
  }
});

// From the Graph permission tables. The ReadBasic permissions leave out body text, previews and attachments, so they count only for folders
// and calendars.
const accepted = action => ({
  get_current_user: ['User.Read', 'User.ReadWrite', 'User.Read.All', 'User.ReadWrite.All'],
  list_folders: ['Mail.ReadBasic', 'Mail.Read', 'Mail.ReadWrite'],
  list_calendars: ['Calendars.ReadBasic', 'Calendars.Read', 'Calendars.Read.Shared', 'Calendars.ReadWrite']
})[action] || (/message|attachment/.test(action) ? ['Mail.Read', 'Mail.ReadWrite'] : ['Calendars.Read', 'Calendars.ReadWrite']);

// The token that a read sends, or the reason why it sends none.
async function chosen(action, localStorage) {
  const { result, requests } = await outlook({ localStorage, respond: () => ({ json: {} }) }).invoke('outlook.' + action, reads[action]?.[0]);
  assert.ok(requests.length < 2, 'A read sends one token');
  return requests.length ? requests[0].headers.Authorization.replace('Bearer ', '') : result.reason;
}

test('each read uses the Graph token only with a permission that its route documents', async () => {
  const actions = ['get_current_user', ...Object.keys(reads)];
  for (const permission of new Set(actions.flatMap(accepted))) {
    const localStorage = cache([account('ada', [[graph, [permission], tokens.graph], [rest, everything, tokens.rest]])]);
    for (const action of actions) {
      const other = action === 'get_current_user' ? 'microsoft-token-missing' : tokens.rest;
      assert.equal(await chosen(action, localStorage), accepted(action).includes(permission) ? tokens.graph : other, action + ' with ' + permission);
    }
  }
});

test('a token listed only as .default is the last resort', async () => {
  const bare = ['.default'];
  for (const [action, expectedToken, ...grants] of [
    ['get_current_user', tokens.graph, [graph, bare, tokens.graph], [rest, bare, tokens.rest]],
    ['list_events', tokens.graph, [graph, bare, tokens.graph]],
    // A work account's Graph token often lacks mail and calendar permissions, so Outlook REST goes first.
    ['list_messages', tokens.rest, [graph, bare, tokens.graph], [rest, bare, tokens.rest]],
    ['list_messages', tokens.rest, [graph, ['User.Read'], tokens.graph], [rest, bare, tokens.rest]],
    // A token that names the permission wins.
    ['list_messages', tokens.graph, [graph, ['Mail.Read'], tokens.graph], [rest, bare, tokens.rest]],
    ['list_messages', tokens.rest, [graph, ['User.Read', '.default'], tokens.graph], [rest, ['Mail.ReadWrite', '.default'], tokens.rest]],
    // The page renews that token, so another one does not stand in for it.
    ['list_messages', 'microsoft-token-expired', [graph, ['User.Read', '.default'], tokens.graph], [rest, ['Mail.ReadWrite', '.default'], tokens.rest, past]],
    ['list_messages', 'microsoft-token-expired', [graph, ['User.Read'], tokens.graph], [rest, bare, tokens.rest, past]]
  ]) {
    assert.equal(await chosen(action, cache([account('ada', grants)])), expectedToken, action + ' ' + JSON.stringify(grants));
  }
});

test('work and personal sign-ins count, and those of an unrelated app do not', async () => {
  const unrelated = account('ben', [[graph, everything, tokens.other]], 'fixture-unrelated-app');
  for (const clientId of [app, personalApp]) {
    assert.equal(await chosen('list_messages', cache([unrelated, account('ada', [[graph, everything, tokens.graph]], clientId)])), tokens.graph);
  }
  assert.equal(await chosen('list_messages', cache([unrelated])), 'microsoft-signed-out');
});

test('a response that does not answer the request is refused', async () => {
  const invoke = async (action, args, fixture) => (await outlook({ respond: () => fixture }).invoke('outlook.' + action, args)).result;
  for (const [action, [args, , , body]] of Object.entries({ ...reads, get_current_user: [{}, '', {}, {}] })) {
    for (const json of [{ error: { code: 'ErrorAccessDenied', message: 'internal' } }, null, [],
      ...(Array.isArray(body) ? [{ value: [{ id: 'ok' }, null] }, { value: [{ id: 7 }] }] : [{ id: 7 }])]) {
      const result = await invoke(action, args, { json, text: JSON.stringify(json) });
      assert.deepEqual([result.success, result.reason, result.data], [false, 'outlook-response-shape', undefined], action);
    }
    if (/^get_(?:message|event|attachment)/.test(action)) {
      assert.equal((await invoke(action, args, { json: { ...body, id: 'AAMk-another' } })).reason, 'outlook-item-mismatch', action);
      for (const status of [404, 410]) {
        const missing = await invoke(action, args, { status });
        assert.deepEqual([missing.code, missing.reason], ['RECIPE_HTTP_NOT_FOUND', 'outlook-item-not-found'], action);
      }
    }
  }
  // Without an item in the request, 410 means that the route itself is gone.
  assert.equal((await invoke('list_calendars', {}, { status: 410 })).code, 'RECIPE_ENDPOINT_RETIRED');
  assert.equal((await invoke('list_messages', { filter: 'nonsense' }, { status: 400 })).code, 'RECIPE_BAD_INPUT');
});

test('arguments that cannot be sent are refused before any request', async () => {
  const range = { start: '2026-12-02T00:00:00Z', end: '2026-12-03T00:00:00Z' };
  for (const [reason, action, args] of [
    ...['', '..', 'AAMk%3D', 'a b', 'a?b'].map(message_id => ['outlook-invalid-id', 'get_message', { message_id }]),
    ['outlook-invalid-id', 'list_attachments', { message_id: '..' }],
    ['outlook-invalid-id', 'get_attachment_content', { message_id: message.id, attachment_id: '.' }],
    ['outlook-invalid-id', 'get_event', { event_id: '..' }],
    ['outlook-invalid-id', 'list_events', { calendar_id: '..' }],
    ['outlook-invalid-id', 'get_calendar_view', { ...range, calendar_id: '..' }],
    ['outlook-invalid-id', 'list_messages', { folder_id: '../..' }],
    ['outlook-invalid-id', 'list_folders', { parent_folder_id: 'Inbox/..' }],
    ['outlook-empty-query', 'search_messages', { query: '  ' }],
    ...['', 'tomorrow', '2026-12-02', '2026-13-02T00:00:00Z'].map(start => ['outlook-invalid-date-time', 'get_calendar_view', { ...range, start }]),
    ['outlook-invalid-date-time', 'get_calendar_view', { ...range, end: 'later' }],
    ...['UTC"', 'UTC\r\nX: 1', 'Zone\u00e9'].map(time_zone => ['outlook-invalid-time-zone', 'list_events', { time_zone }])
  ]) {
    const { result, requests } = await outlook({ respond: () => assert.fail('No request expected') }).invoke('outlook.' + action, args);
    assert.deepEqual([result.code, result.reason, requests], ['RECIPE_SCHEMA_INVALID', reason, []], action + ' ' + JSON.stringify(args));
  }
});
