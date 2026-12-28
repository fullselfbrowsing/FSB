'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createBoundReadPage } = require('../helpers/bound-read-harness.js');
const { createDocument } = require('../helpers/mini-dom.js');

const APP = 'https://notebook.google.com';
const RPC = '/_/LabsTailwindUi/data/batchexecute';
const NOTEBOOK = '11111111-1111-4111-8111-111111111111';
const OTHER = '22222222-2222-4222-8222-222222222222';
const SOURCE = '33333333-3333-4333-8333-333333333333';
const SESSION = '44444444-4444-4444-8444-444444444444';
const TOKEN = 'fixture-token:1700000000000';
const SID = '-8123456789012345678';
const BUILD = 'boq_labs-tailwind-frontend_20300101.00_p0';
const args = { notebook_id: NOTEBOOK };

// The row layouts follow the recorded answers named in the handler. All values are invented.
const metadata = [1, true, true, null, null, [1700000900, 5], 1, false, [1700000100, 0], null, null, null, false, true, 1];
const source = (id, title, words, type, tokens, drive = null) =>
  [[id], title, [null, words, [1700000200, 0], ['revision', [1700000200, 0]], type, null, 1, null, tokens, drive], [null, 2]];
const notebook = ['Tide tables', [
  source(SOURCE, 'Harbour log', 1200, 3, 1900), source(OTHER, 'https://harbour.example', null, 5, null), source(SESSION, 'Chart', 40, 99, 60)
], NOTEBOOK, 'icon', null, metadata];
const withSources = sources => [notebook[0], sources, ...notebook.slice(2)];
const shared = ['', null, OTHER, '', null, [3, true, true, null, null, [1700000800, 0], 1, false, [1700000050, 0]]];
const people = [['ada@fixture.example', 1, [], ['Ada', 'https://avatar.example/ada']], ['bob@fixture.example', 2, [], ['Bob', null]],
  ['cy@fixture.example', 3, []]];

const sessionNote = 'Google may return only the most recent session, whatever the limit.';
const project = [NOTEBOOK, null, [2, null, null, [1, null, null, null, null, null, null, null, null, null, [1]]], null, 0];
const reads = [
  { action: 'list_notebooks', args: {}, rpc: 'wXbhsf', params: [null, 1, null, [2]], data: [[notebook, shared]], result: { notebooks: [
    { id: NOTEBOOK, title: 'Tide tables', is_owner: true, has_sources: true, source_count: 3, created_at_seconds: 1700000100, last_viewed_at_seconds: 1700000900 },
    { id: OTHER, title: '', is_owner: false, has_sources: false, source_count: 0, created_at_seconds: 1700000050, last_viewed_at_seconds: 1700000800 }
  ] } },
  { action: 'get_notebook', args, rpc: 'rLM1Ne', params: project, data: [notebook], result: { notebook: {
    id: NOTEBOOK, title: 'Tide tables', is_owner: true, has_sources: true, source_count: 3, created_at_seconds: 1700000100, last_viewed_at_seconds: 1700000900
  } } },
  { action: 'list_sources', args, rpc: 'rLM1Ne', params: project, data: [notebook], result: { sources: [
    { id: SOURCE, title: 'Harbour log', type: 'pdf', word_count: 1200 },
    { id: OTHER, title: 'https://harbour.example', type: 'website', word_count: 0 },
    { id: SESSION, title: 'Chart', type: 'unknown_99', word_count: 40 }
  ] } },
  { action: 'navigate_to_notebook', args, rpc: 'rLM1Ne', params: project, data: [notebook],
    result: { url: APP + '/notebook/' + NOTEBOOK, navigated: false } },
  { action: 'get_notes', args, rpc: 'cFji9', params: [NOTEBOOK], data: [[
    ['note-1', ['note-1', 'High water at noon', [1, '900', [1700000300, 7]], null, 'Tides']], ['note-2', null, 2], ['note-3', 'Old note']
  ], [1700000400, 9]], result: { notes: [
    { id: 'note-1', title: 'Tides', content: 'High water at noon', last_edited_at_seconds: 1700000300 },
    { id: 'note-3', title: '', content: 'Old note', last_edited_at_seconds: 0 }
  ], sync_token_seconds: 1700000400 } },
  { action: 'get_notebook_guide', args, rpc: 'VfAZjd', params: [NOTEBOOK, [2]],
    data: [[['A summary of the tides.'], [[['When is high water?', 'Explain when high water occurs.']]], null, null, null, [[0.5]]]],
    result: { summary: 'A summary of the tides.', suggested_questions: [{ question: 'When is high water?', prompt: 'Explain when high water occurs.' }] } },
  { action: 'get_project_details', args, rpc: 'JFMDGd', params: [NOTEBOOK, [2]], data: [people, [true], 1000, true, null, null, [3, true, true], false],
    result: { collaborators: [
      { email: 'ada@fixture.example', name: 'Ada', avatar_url: 'https://avatar.example/ada', role: 'owner' },
      { email: 'bob@fixture.example', name: 'Bob', avatar_url: '', role: 'editor' },
      { email: 'cy@fixture.example', name: '', avatar_url: '', role: 'viewer' }
    ], is_public: true, max_collaborators: 1000 } },
  { action: 'list_chat_sessions', args, rpc: 'hPTbtc', params: [[], null, NOTEBOOK, 20], data: [[[SESSION]]],
    result: { sessions: [{ id: SESSION }], has_more: false, note: sessionNote } }
];

const accounts = {
  'ada@fixture.example': { S06Grb: '900000000000000000001', oPEP7c: 'ada@fixture.example', QrtxK: '0', SNlM0e: TOKEN, FdrFJe: SID },
  'bob@fixture.example': { S06Grb: '900000000000000000002', oPEP7c: 'bob@fixture.example', QrtxK: '1', SNlM0e: 'bob-' + TOKEN, FdrFJe: SID }
};
const signedIn = { ...accounts['ada@fixture.example'], cfb2h: BUILD, eptZe: '/_/LabsTailwindUi/' };
const wiz = state => 'window.WIZ_global_data = ' + JSON.stringify(state) + ';';

// The answer as Google frames it with rt=c. Lengths are not read.
const answer = (rpc, payload, status) => ({ text: ")]}'\n\n120\n" + JSON.stringify([
  ['wrb.fr', rpc, payload === null ? null : JSON.stringify(payload), null, null, status ? [status] : null, 'generic'], ['di', 11], ['af.httprm', 11, '1', 2]
]) + '\n25\n' + JSON.stringify([['e', 4, null, null, 130]]) + '\n' });

function openPage(respond, { state = signedIn, scripts = [wiz(state)], url = APP + '/', lang, isolatedGlobals } = {}) {
  const document = Object.assign(createDocument('<script>window.other = 1;</script>'
    + scripts.map(text => '<script data-id="_gd">' + text + '</script>').join(''), { lang }), { cookie: '' });
  return createBoundReadPage({ app: 'notebooklm', url, document, respond, isolatedGlobals, secrets: [TOKEN, SID] });
}

const read = (action, input, respond, options) => openPage(respond, options).invoke('notebooklm.' + action, input);

// Answers as Google does: for the account in authuser, or the first one, and only with that account's token.
const google = request => {
  const query = new URL(request.url).searchParams;
  const account = accounts[query.get('authuser')] || accounts['ada@fixture.example'];
  if (new URLSearchParams(request.body).get('at') !== account.SNlM0e) return { status: 400 };
  const title = account.S06Grb.endsWith('2') ? 'Bob notebook' : 'Ada notebook';
  return answer(query.get('rpcids'), query.get('rpcids') === 'wXbhsf' ? [[[title, ...notebook.slice(1)]]] : [[title, ...notebook.slice(1)]]);
};

for (const entry of reads) {
  test(entry.action + ' sends one declared RPC for the page account', async () => {
    const page = openPage(() => answer(entry.rpc, entry.data));
    const { result, requests } = await page.checkGuards('notebooklm.' + entry.action, entry.args);
    assert.deepEqual(result.data, entry.result);
    // The rule must name the RPC: the same address also serves the delete and share methods.
    const { requests: declared } = page.handlers['notebooklm.' + entry.action].boundRead;
    assert.deepEqual(declared.map(({ purpose, ...rule }) => rule), [{ method: 'POST', origin: 'tab', path: RPC, query: { rpcids: [entry.rpc] } }]);
    // GetProject changes the order of the user's recent notebooks, and the reviewed purpose has to say so.
    if (entry.rpc === 'rLM1Ne') assert.match(declared[0].purpose, /moves the notebook to the top of the recent list/);
    assert.equal(requests.length, 1);
    const [request] = requests;
    const url = new URL(request.url);
    assert.equal(url.origin + url.pathname, APP + RPC);
    assert.deepEqual(Object.fromEntries(url.searchParams), { rpcids: entry.rpc, 'source-path': entry.args.notebook_id ? '/notebook/' + NOTEBOOK : '/',
      bl: BUILD, 'f.sid': SID, hl: 'en', authuser: 'ada@fixture.example', rt: 'c' });
    assert.deepEqual([request.method, request.credentials, request.source], ['POST', 'include', 'page']);
    assert.deepEqual(request.headers, { Accept: 'application/json', 'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8', 'X-Same-Domain': '1' });
    const body = Object.fromEntries(new URLSearchParams(request.body));
    assert.deepEqual(Object.keys(body), ['f.req', 'at']);
    assert.equal(body.at, TOKEN);
    const [[[rpc, params, ...rest]]] = JSON.parse(body['f.req']);
    assert.deepEqual([rpc, JSON.parse(params), ...rest], [entry.rpc, entry.params, null, 'generic']);
  });

  test(entry.action + ' refuses signed-out pages, RPC errors and changed layouts', async () => {
    const run = (respond, options) => read(entry.action, entry.args, respond, options);
    const signedOut = await run(() => undefined, { state: { ...signedIn, S06Grb: '', QrtxK: '', oPEP7c: undefined, SNlM0e: undefined } });
    assert.equal(signedOut.result.code, 'RECIPE_LOGGED_OUT');
    assert.equal(signedOut.requests.length, 0);
    for (const [fixture, code, reason] of [
      [answer(entry.rpc, null, 16), 'RECIPE_LOGGED_OUT', 'notebooklm-signed-out'],
      [answer(entry.rpc, null, 3), 'RECIPE_DOM_FALLBACK_PENDING', 'notebooklm-rpc-invalid-request'],
      [answer(entry.rpc, null, 5), 'RECIPE_DOM_FALLBACK_PENDING', 'notebooklm-rpc-not-found'],
      [answer(entry.rpc, null, 7), 'RECIPE_DOM_FALLBACK_PENDING', 'notebooklm-rpc-no-access'],
      [answer(entry.rpc, null, 8), 'RECIPE_DOM_FALLBACK_PENDING', 'notebooklm-rpc-rate-limited'],
      [answer(entry.rpc, null, 13), 'RECIPE_DOM_FALLBACK_PENDING', 'notebooklm-rpc-error-13'],
      [answer(entry.rpc, null), 'RECIPE_DOM_FALLBACK_PENDING', 'notebooklm-rpc-error-0'],
      [{ status: 400 }, 'RECIPE_DOM_FALLBACK_PENDING', 'notebooklm-reload-page'],
      [answer('AbCdEf', entry.data), 'RECIPE_DOM_FALLBACK_PENDING', 'notebooklm-response-mismatch'],
      [{ text: answer(entry.rpc, entry.data).text + answer(entry.rpc, entry.data).text }, 'RECIPE_DOM_FALLBACK_PENDING', 'notebooklm-response-mismatch'],
      [answer(entry.rpc, { rows: [] }), 'RECIPE_DOM_FALLBACK_PENDING', 'notebooklm-response-mismatch'],
      [answer(entry.rpc, ['changed']), 'RECIPE_DOM_FALLBACK_PENDING', 'notebooklm-response-mismatch'],
      [answer(entry.rpc, [['changed']]), 'RECIPE_DOM_FALLBACK_PENDING', 'notebooklm-response-mismatch']
    ]) {
      const { result } = await run(() => fixture);
      assert.deepEqual([result.success, result.code, result.reason, result.data], [false, code, reason, undefined], JSON.stringify(fixture));
    }
  });
}

test('get_current_user returns the page account without a request', async () => {
  const { result, requests } = await openPage(() => undefined).checkGuards('notebooklm.get_current_user');
  assert.deepEqual(result.data, { user: { user_id: '900000000000000000001', email: 'ada@fixture.example' } });
  assert.equal(requests.length, 0);
  const signedOut = await read('get_current_user', {}, () => undefined, { state: { ...signedIn, S06Grb: '' } });
  assert.equal(signedOut.result.code, 'RECIPE_LOGGED_OUT');
});

test('a tab of the second account reads and links that account', async () => {
  const bob = { state: { ...signedIn, ...accounts['bob@fixture.example'] }, url: APP + '/notebook/' + OTHER + '?authuser=1' };
  const list = await read('list_notebooks', {}, google, bob);
  assert.equal(list.result.data.notebooks[0].title, 'Bob notebook');
  assert.equal(new URL(list.requests[0].url).searchParams.get('authuser'), 'bob@fixture.example');
  assert.equal((await read('get_current_user', {}, google, bob)).result.data.user.email, 'bob@fixture.example');
  assert.equal((await read('navigate_to_notebook', args, google, bob)).result.data.url, APP + '/notebook/' + NOTEBOOK + '?authuser=1');
  assert.equal((await read('list_notebooks', {}, google)).result.data.notebooks[0].title, 'Ada notebook');
});

test('the page state must be complete, unique and from this app', async () => {
  const missing = Object.keys(signedIn).map(key => [wiz({ ...signedIn, [key]: undefined })]);
  for (const scripts of [[], [wiz(signedIn), wiz(signedIn)], ['window.WIZ_global_data = {broken};'], [wiz({ ...signedIn, eptZe: '/_/OtherUi/' })], ...missing]) {
    for (const [action, input] of [['get_current_user', {}], ['get_notebook', args]]) {
      const { result, requests } = await read(action, input, () => undefined, { scripts });
      assert.deepEqual([result.success, result.reason, requests.length], [false, 'notebooklm-page-state-missing', 0], scripts.join());
    }
  }
});

test('the former host and the language of the page are kept', async () => {
  const former = 'https://notebooklm.google.com';
  const { result, requests } = await read('navigate_to_notebook', args, google, { url: former + '/', lang: 'de' });
  assert.equal(result.data.url, former + '/notebook/' + NOTEBOOK);
  assert.ok(requests[0].url.startsWith(former + RPC + '?'));
  assert.equal(new URL(requests[0].url).searchParams.get('hl'), 'de');
});

test('other Google hosts are refused', async () => {
  for (const origin of ['https://docs.google.com', 'https://notebook.google.com.example', 'https://my-notebook.google.com']) {
    const { result, requests } = await openPage(google).run('notebooklm.list_notebooks', {}, { origin, tabUrl: origin + '/' });
    assert.deepEqual([result.code, requests.length], ['RECIPE_ORIGIN_MISMATCH', 0], origin);
  }
});

test('a notebook that was not requested is refused', async () => {
  const other = [notebook[0], notebook[1], OTHER, ...notebook.slice(3)];
  for (const action of ['get_notebook', 'list_sources', 'navigate_to_notebook']) {
    const { result } = await read(action, args, () => answer('rLM1Ne', [other]));
    assert.deepEqual([result.success, result.reason], [false, 'notebooklm-response-mismatch'], action);
  }
});

test('empty notebooks give empty lists', async () => {
  const empty = ['', null, NOTEBOOK, '', null, metadata];
  for (const [action, rpc, data, expected] of [
    ['list_notebooks', 'wXbhsf', [[]], { notebooks: [] }],
    ['list_sources', 'rLM1Ne', [empty], { sources: [] }],
    ['get_notes', 'cFji9', [null, [1700000400, 0]], { notes: [], sync_token_seconds: 1700000400 }],
    ['get_notebook_guide', 'VfAZjd', [], { summary: '', suggested_questions: [] }],
    ['get_project_details', 'JFMDGd', [[], [true], 1000], { collaborators: [], is_public: true, max_collaborators: 1000 }],
    ['list_chat_sessions', 'hPTbtc', [[]], { sessions: [], has_more: false, note: sessionNote }]
  ]) {
    const { result } = await read(action, action === 'list_notebooks' ? {} : args, () => answer(rpc, data));
    assert.deepEqual(result.data, expected, action);
  }
});

test('one changed row refuses the whole list', async () => {
  for (const [action, rpc, data] of [
    ['list_notebooks', 'wXbhsf', [[notebook, ['Renumbered', null, null, OTHER, null, metadata]]]],
    ...[[SOURCE, 'Flat row'], source('source-1', 'No UUID', 40, 3, 60), [[SOURCE], 'No metadata', null, [null, 2]]]
      .map(row => ['list_sources', 'rLM1Ne', [withSources([...notebook[1], row])]]),
    ['get_notes', 'cFji9', [[['note-1', { content: 'Moved' }]], [1700000400, 0]]],
    ['get_notes', 'cFji9', [[[null, 'Note without an ID']], [1700000400, 0]]],
    ['get_notes', 'cFji9', [[['note-1', null, 3]], [1700000400, 0]]],
    ['get_notebook_guide', 'VfAZjd', [[['Summary'], [[['Question without a prompt']]]]]],
    ['get_notebook_guide', 'VfAZjd', [[['Summary'], [[[null, 'Prompt without a question']]]]]],
    ['get_notebook_guide', 'VfAZjd', [[['Summary'], [['Flat question', 'Flat prompt']]]]],
    ['get_notebook_guide', 'VfAZjd', [[[['Nested summary']], [[]]]]],
    ['get_project_details', 'JFMDGd', [people.slice(1), null, 1000, true]],
    ['get_project_details', 'JFMDGd', [[...people, 'dee@fixture.example'], null, 1000, true]],
    ['get_project_details', 'JFMDGd', []],
    ['list_chat_sessions', 'hPTbtc', [[[SESSION], ['session']]]]
  ]) {
    const { result } = await read(action, action === 'list_notebooks' ? {} : args, () => answer(rpc, data));
    assert.deepEqual([result.success, result.reason], [false, 'notebooklm-response-mismatch'], action);
  }
});

test('a notebook list of more than 4 MB is read, and the page waits 25 seconds for it', async () => {
  const waits = [];
  const isolatedGlobals = { setTimeout: (run, delay) => { waits.push(delay); return setTimeout(run, delay); } };
  const long = withSources([source(SOURCE, 'x'.repeat(5 * 1024 * 1024), 1, 3, 1)]);
  const { result } = await read('list_notebooks', {}, () => answer('wXbhsf', [[long]]), { isolatedGlobals });
  assert.equal(result.data?.notebooks[0].source_count, 1, result.code);
  assert.deepEqual(waits, [25000, 25000], 'one request for each tier');
});

test('every source type has its name', async () => {
  const sheet = 'application/vnd.google-apps.spreadsheet';
  const cases = [[1, 'google_doc'], [2, 'google_slides'], [3, 'pdf'], [4, 'text'], [5, 'website'], [6, 'powerpoint'], [7, 'google_sheet'],
    [8, 'markdown'], [9, 'youtube'], [10, 'audio'], [11, 'word'], [12, 'excel'], [13, 'image'], [14, 'google_drive'], [15, 'gmail'],
    [16, 'csv'], [17, 'epub'], [18, 'gemini_chat'], [19, 'ai_mode_chat'], [20, 'expert_intelligence'], [21, 'unknown_21'],
    [14, 'google_sheet', sheet], [14, 'pdf', 'application/pdf'], [14, 'google_drive', 'text/plain'], [5, 'website', sheet]];
  const rows = cases.map(([type, , mime]) => source(SOURCE, 'Source', 1, type, 1, mime && ['fixture-file', 4, mime, '']));
  const { result } = await read('list_sources', args, () => answer('rLM1Ne', [withSources(rows)]));
  assert.deepEqual(result.data.sources.map(found => found.type), cases.map(([, name]) => name));
});

test('public access comes from the access setting, not from the sharing permission', async () => {
  for (const [access, expected] of [[null, false], [[false], false], [[true], true]]) {
    const { result } = await read('get_project_details', args, () => answer('JFMDGd', [people, access, 1000, true]));
    assert.equal(result.data.is_public, expected);
  }
});

test('the chat session limit is sent and applied, and an incomplete list says so', async () => {
  const { result, requests } = await read('list_chat_sessions', { ...args, limit: 1 }, () => answer('hPTbtc', [[[SESSION], [OTHER]]]));
  assert.deepEqual(result.data, { sessions: [{ id: SESSION }], has_more: true, note: sessionNote });
  assert.deepEqual(JSON.parse(JSON.parse(new URLSearchParams(requests[0].body).get('f.req'))[0][0][1]), [[], null, NOTEBOOK, 1]);
  const paged = await read('list_chat_sessions', args, () => answer('hPTbtc', [[[SESSION]], 'fixture-page-2']));
  assert.deepEqual(paged.result.data, { sessions: [{ id: SESSION }], has_more: true, note: sessionNote });
});

test('invalid arguments send nothing', async () => {
  const cases = [['list_notebooks', { page: 2 }], ['get_current_user', { user: 'bob' }],
    ...[0, 101, 1.5, '5'].map(limit => ['list_chat_sessions', { ...args, limit }]),
    ...['get_notebook', 'list_sources', 'navigate_to_notebook', 'get_notes', 'get_notebook_guide', 'get_project_details', 'list_chat_sessions']
      .flatMap(action => [{}, { notebook_id: 7 }, { notebook_id: '../' + NOTEBOOK }, { notebook_id: NOTEBOOK + '?a=1' }].map(input => [action, input]))];
  for (const [action, input] of cases) {
    for (const tier of ['T1b', 'T1a']) {
      const { result, requests } = await openPage(() => undefined).run('notebooklm.' + action, input, { tier });
      assert.deepEqual([result.success, requests.length], [false, 0], action + JSON.stringify(input));
      if (tier === 'T1a') assert.equal(result.code, 'RECIPE_SCHEMA_INVALID');
    }
  }
});
