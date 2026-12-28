'use strict';

const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const { test } = require('node:test');
const { createBoundReadPage } = require('../helpers/bound-read-harness.js');

const NOW = 1767225600;
const SESSION = 'fixture-session/cookie';
const SESSION_1P = 'fixture-session/first-party';
const SESSION_3P = 'fixture-session/third-party';
const KEY = 'fixture-drive-key';
const EMAIL = 'ada@fixture.example';
const ID = '1fixture-Document_id';
const DOCS = 'application/vnd.google-apps.document';
const DRIVE = 'https://clients6.google.com/drive/v3';
const hash = session => createHash('sha1').update(`${NOW} ${session} https://docs.google.com`).digest('hex');
const SIGNED = `SAPISIDHASH ${NOW}_${hash(SESSION)} SAPISID1PHASH ${NOW}_${hash(SESSION_1P)} SAPISID3PHASH ${NOW}_${hash(SESSION_3P)}`;
const DOCUMENT_FIELDS = 'id,name,mimeType,modifiedTime,createdTime,trashed,starred,shared,ownedByMe,webViewLink,owners(displayName,emailAddress),lastModifyingUser(displayName,emailAddress)';
const COMMENT_FIELDS = 'nextPageToken,comments(id,author(displayName,emailAddress,photoLink),content,createdTime,modifiedTime,resolved,quotedFileContent(mimeType,value),anchor,replies(id,author(displayName,emailAddress,photoLink),content,createdTime,modifiedTime,action))';
const EDITOR = `https://docs.google.com/document/u/0/d/${ID}/edit`;
const ACCOUNT = {
  user: { displayName: 'Ada Fixture', emailAddress: EMAIL, permissionId: '42', photoLink: 'https://photos.example/ada' },
  storageQuota: { limit: '100', usage: '20', usageInDrive: '10', usageInDriveTrash: '1' }
};
const FILE = {
  id: ID, name: 'Launch notes', mimeType: DOCS, createdTime: '2026-01-01T00:00:00.000Z', modifiedTime: '2026-01-02T00:00:00.000Z',
  trashed: false, starred: true, shared: true, ownedByMe: false, webViewLink: `https://docs.google.com/document/d/${ID}/edit`,
  owners: [{ displayName: 'Grace Fixture', emailAddress: 'grace@fixture.example' }],
  lastModifyingUser: { displayName: 'Ada Fixture', emailAddress: EMAIL }
};
const DOCUMENT = {
  id: ID, title: 'Launch notes', mime_type: DOCS, created_time: FILE.createdTime, modified_time: FILE.modifiedTime,
  trashed: false, starred: true, shared: true, owned_by_me: false, web_view_link: FILE.webViewLink,
  owner: 'Grace Fixture', owner_email: 'grace@fixture.example', last_modified_by: 'Ada Fixture'
};
const COMMENTS = [
  { id: 'open', content: 'Check this', resolved: false, createdTime: '2026-01-03', modifiedTime: '2026-01-04', anchor: 'kix.aaaaaaaaaaaa',
    author: { displayName: 'Grace Fixture', emailAddress: 'grace@fixture.example' }, quotedFileContent: { mimeType: 'text/html', value: 'launch' },
    replies: [{ id: 'reply', content: 'Done', createdTime: '2026-01-04', modifiedTime: '2026-01-04', action: 'resolve', author: { displayName: 'Ada Fixture' } }] },
  { id: 'orphan', content: 'Old text', resolved: false, anchor: 'kix.bbbbbbbbbbbb' },
  { id: 'whole-document', content: 'Nice' },
  { id: 'resolved', content: 'Fixed', resolved: true, anchor: 'kix.cccccccccccc' }
];

function settings(changes) {
  const value = { gaia_session_id: '0', 'docs-offline-ue': EMAIL, 'docs-api-keys': { docs_apiary_client_key: 'other', esignature_projector_approvals_api_key: KEY }, ...changes };
  return `_docs_flag_initialData=${JSON.stringify(value)}; _docs_flag_cek=''; if (window['DOCS_timing']) {}`;
}

// Google sends the document in chunks, with other scripts between them. A document without comments has no doco_anchor.
function editorPage({ id = ID, text = 'First line', anchors = ['kix.aaaaaaaaaaaa', 'kix.cccccccccccc'], ...changes } = {}) {
  const chunks = [[{ ty: 'is', ibi: 1, s: text }],
    anchors.map(anchor => ({ ty: 'as', st: 'doco_anchor', si: 1, ei: 2, sm: { das_a: { cv: { op: 'set', opValue: [anchor] } } } }))];
  return `<script>${settings(changes)}</script><script>var config = {'docid': '${id}', 'ear': true}; var DOCS_modelChunk;</script>`
    + chunks.map(commands => `<script>DOCS_modelChunk = ${JSON.stringify({ parts: [{ commands }], revision: 10 })}; DOCS_modelChunkLoadStart = new Date().getTime();</script>`
      + '<script>DOCS_modelChunk = undefined; b[a] = "kix.bbbbbbbbbbbb";</script>').join('');
}

// answers replaces the answer of one route: about, files, file, comments, export or editor.
function docsPage(options = {}, answers = {}) {
  const usual = {
    about: { json: ACCOUNT }, files: { json: { files: [FILE], nextPageToken: 'next' } }, file: { json: FILE },
    comments: { json: { comments: COMMENTS, nextPageToken: 'more' } },
    export: { text: '\ufeffFirst line\r\nSecond line', headers: { 'Content-Type': 'text/plain; charset=utf-8' } },
    editor: { text: editorPage() }, ...answers
  };
  return createBoundReadPage({
    app: 'gdocs', url: `https://docs.google.com/document/d/${ID}/edit?tab=t.1`, cookies: `SAPISID=${SESSION}; __Secure-1PAPISID=${SESSION_1P}; __Secure-3PAPISID=${SESSION_3P}`,
    scripts: ['var DOCS_timing = {};', settings()], secrets: [SESSION, SESSION_1P, SESSION_3P, KEY, hash(SESSION), hash(SESSION_1P), hash(SESSION_3P)],
    isolatedGlobals: { Date: { now: () => NOW * 1000 + 999 } },
    respond({ url }) {
      const { origin, pathname } = new URL(url);
      if (origin === 'https://docs.google.com') return usual.editor;
      const route = pathname.replace('/drive/v3', '').replace(ID, 'ID');
      return usual[{ '/about': 'about', '/files': 'files', '/files/ID': 'file', '/files/ID/comments': 'comments', '/files/ID/export': 'export' }[route]];
    },
    ...options
  });
}

const routes = requests => requests.map(({ url }) => { const { origin, pathname } = new URL(url); return origin + pathname; });
const query = request => { const values = Object.fromEntries(new URL(request.url).searchParams); assert.equal(values.key, KEY); delete values.key; return values; };
const ABOUT_QUERY = { fields: 'user(displayName,emailAddress,permissionId,photoLink),storageQuota' };

async function refused(page, slug, args, reason, code = 'RECIPE_DOM_FALLBACK_PENDING') {
  const { result, requests } = await page.invoke('gdocs.' + slug, args);
  assert.equal(result.success, false);
  assert.equal(result.reason, reason);
  assert.equal(result.code, code);
  return requests;
}

test('Every read signs its Drive requests like the gapi client and answers for the account of the page', async () => {
  const { result, requests } = await docsPage().checkGuards('gdocs.get_current_user');
  assert.deepEqual(result.data, {
    user: { display_name: 'Ada Fixture', email: EMAIL, permission_id: '42', photo_link: 'https://photos.example/ada' },
    storage_quota: { limit_bytes: '100', usage_bytes: '20', usage_in_drive_bytes: '10', usage_in_trash_bytes: '1' }
  });
  assert.equal(requests.length, 1);
  assert.deepEqual(routes(requests), [DRIVE + '/about']);
  assert.deepEqual(query(requests[0]), ABOUT_QUERY);
  assert.equal(requests[0].source, 'page');
  assert.equal(requests[0].credentials, 'include');
  assert.equal(requests[0].headers.Authorization, SIGNED);
  assert.equal(requests[0].headers['X-Goog-AuthUser'], '0');

  const second = docsPage({ url: 'https://docs.google.com/document/u/1/', scripts: [settings({ gaia_session_id: '1' })] });
  assert.equal((await second.invoke('gdocs.get_current_user')).requests[0].headers['X-Goog-AuthUser'], '1');
  for (const [cookies, signature] of [
    ['SAPISID=' + SESSION, `SAPISIDHASH ${NOW}_${hash(SESSION)}`],
    ['__Secure-3PAPISID=' + SESSION_3P, `SAPISIDHASH ${NOW}_${hash(SESSION_3P)} SAPISID3PHASH ${NOW}_${hash(SESSION_3P)}`]
  ]) assert.equal((await docsPage({ cookies }).invoke('gdocs.get_current_user')).requests[0].headers.Authorization, signature);
});

test('Signed-out pages, unknown settings and another account are refused by every read', async () => {
  const reads = [['get_current_user', {}], ['get_current_document', {}], ['get_document', {}], ['get_document_text', {}], ['list_comments', {}], ['list_recent_documents', {}], ['search_documents', { query: 'launch' }]];
  for (const [slug, args] of reads) {
    for (const [options, reason, code] of [
      [{ scripts: [settings({ gaia_session_id: '', 'docs-offline-ue': undefined })] }, 'gdocs-signed-out', 'RECIPE_LOGGED_OUT'],
      [{ cookies: '' }, 'gdocs-signed-out', 'RECIPE_LOGGED_OUT'],
      [{ scripts: [] }, 'gdocs-page-settings-unavailable'],
      [{ scripts: [settings(), settings({ gaia_session_id: '1' })] }, 'gdocs-page-settings-unavailable'],
      [{ scripts: [settings().replace('":', '"')] }, 'gdocs-page-settings-unavailable'],
      [{ scripts: [settings({ gaia_session_id: undefined })] }, 'gdocs-page-settings-unavailable'],
      [{ scripts: [settings({ 'docs-offline-ue': undefined })] }, 'gdocs-page-settings-unavailable'],
      [{ scripts: [settings({ 'docs-api-keys': {} })] }, 'gdocs-page-settings-unavailable']
    ]) assert.deepEqual(await refused(docsPage(options), slug, args, reason, code), []);
    for (const json of [{ ...ACCOUNT, user: { ...ACCOUNT.user, emailAddress: 'grace@fixture.example' } }, {}, null, { error: { code: 403 } }]) {
      await refused(docsPage({}, { about: { json } }), slug, args, 'gdocs-account-mismatch');
    }
    // Drive can turn the session or the key down. That is not another account.
    await refused(docsPage({}, { about: { status: 401 } }), slug, args, 'http-401', 'RECIPE_LOGGED_OUT');
    await refused(docsPage({}, { about: { status: 403 } }), slug, args, 'http-403', 'RECIPE_FORBIDDEN');
  }
  const upperCase = docsPage({ scripts: [settings({ 'docs-offline-ue': 'Ada@Fixture.example' })] });
  assert.equal((await upperCase.invoke('gdocs.get_current_user')).result.success, true);
});

test('Document metadata comes from the open or the named document', async () => {
  const { result, requests } = await docsPage().checkGuards('gdocs.get_document');
  const tab = { id: 't.1', title: 'Current tab', is_current_tab: true };
  assert.deepEqual(result.data, { document: DOCUMENT, selected_tab: tab, tabs: [tab], tabs_complete: false });
  assert.deepEqual(routes(requests), [DRIVE + '/about', DRIVE + '/files/' + ID]);
  assert.deepEqual(query(requests[1]), { fields: DOCUMENT_FIELDS, supportsAllDrives: 'true' });
  assert.equal(requests[1].headers.Authorization, SIGNED);

  const current = await docsPage().checkGuards('gdocs.get_current_document');
  assert.deepEqual(current.result.data, { document: DOCUMENT, active_tab: tab, tabs: [tab], tabs_complete: false });

  const main = { id: '', title: 'Main body', index: 0, parent_id: '', is_current_tab: true };
  for (const [url, args, expected] of [
    [`https://docs.google.com/document/u/1/d/${ID}/edit`, {}, main],
    [`https://docs.google.com/a/fixture.example/document/d/${ID}/edit`, {}, main],
    ['https://docs.google.com/document/d/another-document/edit?tab=t.7', { document_id: ID }, main],
    [undefined, { tab_id: 't.2' }, { ...tab, id: 't.2', title: '' }]
  ]) assert.deepEqual((await docsPage(url && { url }).invoke('gdocs.get_document', args)).result.data.selected_tab, expected);

  const other = docsPage({}, { file: { json: { ...FILE, id: 'another-document' } } });
  await refused(other, 'get_document', {}, 'gdocs-drive-shape-mismatch');
  await refused(other, 'get_document_text', {}, 'gdocs-drive-shape-mismatch');
});

test('Reads of one document need a valid ID and report a missing document', async () => {
  for (const slug of ['get_document', 'get_document_text', 'list_comments']) {
    for (const url of ['https://docs.google.com/document/u/0/', 'https://docs.google.com/document/d/e/2PACX-fixture/pub', `https://docs.google.com/spreadsheets/d/${ID}/edit`]) {
      assert.deepEqual(await refused(docsPage({ url }), slug, {}, 'gdocs-document-id-unavailable'), []);
    }
    assert.deepEqual(await refused(docsPage(), slug, { document_id: '../about' }, 'gdocs-document-id-invalid', 'RECIPE_SCHEMA_INVALID'), []);
    const route = slug === 'list_comments' ? 'comments' : 'file';
    for (const status of [404, 410]) await refused(docsPage({}, { [route]: { status } }), slug, {}, 'gdocs-document-unavailable');
    const forbidden = await docsPage({}, { [route]: { status: 403 } }).invoke('gdocs.' + slug);
    assert.equal(forbidden.result.code, 'RECIPE_FORBIDDEN');
  }
});

test('Document text is the plain-text export of a native document', async () => {
  const { result, requests } = await docsPage().checkGuards('gdocs.get_document_text', { document_id: ID });
  assert.deepEqual(result.data, { document_id: ID, title: 'Launch notes', text: 'First line\nSecond line', comments_omitted: 0 });
  assert.deepEqual(routes(requests), [DRIVE + '/about', DRIVE + '/files/' + ID, DRIVE + '/files/' + ID + '/export']);
  assert.deepEqual(query(requests[1]), { fields: 'id,name,mimeType', supportsAllDrives: 'true' });
  assert.deepEqual(query(requests[2]), { mimeType: 'text/plain' });
  assert.deepEqual(requests[2].headers, { Accept: 'text/plain', Authorization: SIGNED, 'X-Goog-AuthUser': '0' });

  const word = docsPage({}, { file: { json: { ...FILE, mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' } } });
  assert.equal((await refused(word, 'get_document_text', {}, 'gdocs-document-not-native')).length, 2);
  for (const [answer, reason] of [[{ status: 403 }, 'gdocs-document-export-refused'], [{ text: '<html>Sign in</html>' }, 'gdocs-document-export-refused'], [{ status: 404 }, 'gdocs-document-unavailable']]) {
    await refused(docsPage({}, { export: answer }), 'get_document_text', {}, reason);
  }
  const busy = await docsPage({}, { export: { status: 503 } }).invoke('gdocs.get_document_text');
  assert.equal(busy.result.success, false);
  const long = docsPage({}, { export: { text: 'x'.repeat(16 * 1024 * 1024 + 1), headers: { 'Content-Type': 'text/plain' } } });
  await refused(long, 'get_document_text', {}, 'response-too-large', 'RECIPE_RESPONSE_TOO_LARGE');
});

test('Document text leaves out the comments that the export adds', async () => {
  const read = async (text, editor) => {
    const page = docsPage({}, { export: { text: text.replaceAll('\n', '\r\n'), headers: { 'Content-Type': 'text/plain' } }, editor });
    const { result, requests } = await page.invoke('gdocs.get_document_text');
    return [result.data.text, result.data.comments_omitted, routes(requests).slice(3).join()];
  };
  // The layout of a public document: footnotes, then the comments. A comment can span lines, and a reply has its own mark.
  const body = 'Inbox zero[a][b] helps[1]\nfoo[x] is fast[c]\n\n\n[1] A footnote\n';
  const notes = '\n[a]I think this is harmful.\n\n\nOpinions vary\n[b]1 total reaction\nAda reacted at 07/12/2025\n[c][a] again';
  const own = 'Inbox zero helps\nfoo[x] is fast';
  const clean = 'Inbox zero helps[1]\nfoo[x] is fast\n\n\n[1] A footnote\n';
  for (const text of [own, own + 'x'.repeat(5 * 1024 * 1024)]) {
    assert.deepEqual(await read(body + notes, { text: editorPage({ text }) }), [clean, 3, EDITOR]);
  }
  assert.deepEqual(await read('[a]\nAfter an image\n[a]Nice', { text: editorPage({ text: '*\nAfter an image' }) }), ['\nAfter an image', 1, EDITOR]);

  // The 24th comment is marked [x]. Beside another [x] it cannot be told apart, so both stay.
  const marks = Array.from({ length: 27 }, (_, index) => index < 26 ? `[${String.fromCharCode(97 + index)}]` : '[aa]');
  assert.deepEqual(await read(`[x] done${marks.join('')}\n${marks.map(mark => mark + 'Yes').join('\n')}`, { text: editorPage({ text: 'done' }) }),
    ['[x] done[x]', 27, EDITOR]);
  const quoted = await read('He said [sic] so[a]\n[a]Why\n[sic] here?', { text: editorPage({ text: 'He said [sic] so' }) });
  assert.equal(quoted[0], 'He said [sic] so');

  // Lettered lines of the document's own stay, and so does a list whose origin cannot be checked.
  const quiz = 'Pick one:\n[a] red\n[b] blue\nPick another:\n[a] tea\n[b] milk';
  assert.deepEqual(await read(quiz, { text: editorPage({ text: quiz }) }), [quiz, null, EDITOR]);
  for (const editor of [{ status: 404 }, { text: '<html>Sign in</html>' }, { text: editorPage({ text: own, id: 'another' }) },
    { text: editorPage({ text: own, 'docs-offline-ue': 'grace@fixture.example' }) }]) {
    assert.deepEqual(await read(body + notes, editor), [body + notes, null, EDITOR]);
  }
  assert.deepEqual(await read('No mark in the text\n[a]Nice'), ['No mark in the text\n[a]Nice', null, '']);
  assert.deepEqual(await read('return b[a]; [1]'), ['return b[a]; [1]', 0, '']);
});

test('Comments are filtered by status and by whether their text still exists', async () => {
  const { result, requests } = await docsPage().checkGuards('gdocs.list_comments');
  const plain = { author: '', author_email: '', created_time: '', modified_time: '', resolved: false, quoted_text: '', anchor: '', replies: [] };
  assert.deepEqual(result.data, {
    comments: [
      { id: 'open', author: 'Grace Fixture', author_email: 'grace@fixture.example', content: 'Check this', created_time: '2026-01-03', modified_time: '2026-01-04',
        resolved: false, quoted_text: 'launch', anchor: 'kix.aaaaaaaaaaaa',
        replies: [{ id: 'reply', author: 'Ada Fixture', author_email: '', content: 'Done', created_time: '2026-01-04', modified_time: '2026-01-04', action: 'resolve' }] },
      { ...plain, id: 'whole-document', content: 'Nice' }
    ],
    orphaned_omitted: 1, next_page_token: 'more'
  });
  assert.deepEqual(routes(requests), [DRIVE + '/about', `${DRIVE}/files/${ID}/comments`, EDITOR]);
  assert.deepEqual(query(requests[1]), { fields: COMMENT_FIELDS, pageSize: '50' });
  assert.equal(requests[2].headers.Authorization, undefined);

  const ids = async (args, answers) => {
    const read = await docsPage({}, answers).invoke('gdocs.list_comments', args);
    return [read.result.data.comments.map(comment => comment.id).join(), read.result.data.orphaned_omitted, read.requests.length, read.requests[1]];
  };
  assert.deepEqual((await ids({ status: 'resolved' })).slice(0, 2), ['resolved', 0]);
  assert.deepEqual((await ids({ status: 'all' })).slice(0, 2), ['open,whole-document,resolved', 1]);
  assert.deepEqual((await ids({ status: 'all', include_orphaned: true })).slice(0, 3), ['open,orphan,whole-document,resolved', 0, 2]);
  assert.deepEqual((await ids({}, { comments: { json: { comments: [COMMENTS[2]] } } })).slice(0, 3), ['whole-document', 0, 2]);
  const paged = (await ids({ page_size: 7, page_token: 'token+1', include_deleted: true }))[3];
  assert.deepEqual(query(paged), { fields: COMMENT_FIELDS, pageSize: '7', pageToken: 'token+1', includeDeleted: 'true' });

  // Only a kix. anchor names a place in the text. An app can store an anchor of its own through Drive.
  const foreign = { id: 'foreign', content: 'From an app', anchor: '{"r":"head"}' };
  assert.deepEqual((await ids({}, { comments: { json: { comments: [foreign, COMMENTS[1]] } } })).slice(0, 2), ['foreign', 1]);
  // All commented text is gone from a short document, and a long one has a page of more than 4 MB.
  for (const page of [{ anchors: [] }, { text: 'x'.repeat(5 * 1024 * 1024), anchors: [] }]) {
    assert.deepEqual((await ids({}, { editor: { text: editorPage(page) } })).slice(0, 2), ['whole-document', 2]);
  }
  const second = docsPage({ scripts: [settings({ gaia_session_id: '1' })] });
  assert.equal(routes((await second.invoke('gdocs.list_comments')).requests)[2], EDITOR.replace('/u/0/', '/u/1/'));

  // Without a usable editor page nothing is left out, and the answer says so.
  for (const editor of [{ status: 404 }, { type: 'opaqueredirect' }, { text: '<html>Sign in</html>' }, { text: editorPage({ id: 'another' }) },
    { text: editorPage({ 'docs-offline-ue': 'grace@fixture.example' }) }, { text: editorPage().replaceAll('DOCS_modelChunk = {', 'other = {') }]) {
    assert.deepEqual((await ids({}, { editor })).slice(0, 2), ['open,orphan,whole-document', null]);
  }
  await refused(docsPage({}, { comments: { json: { error: { code: 500 } } } }), 'list_comments', {}, 'gdocs-drive-shape-mismatch');
});

test('People that Drive leaves out are returned as empty names', async () => {
  const { owners, ...unowned } = FILE;
  const { lastModifyingUser, ...unmodified } = FILE;
  for (const [json, blank] of [[unowned, { owner: '', owner_email: '' }], [unmodified, { last_modified_by: '' }]]) {
    const { result } = await docsPage({}, { file: { json } }).invoke('gdocs.get_document');
    assert.deepEqual(result.data.document, { ...DOCUMENT, ...blank });
  }
  const { author, ...reply } = COMMENTS[0].replies[0];
  const { result } = await docsPage({}, { comments: { json: { comments: [{ ...COMMENTS[0], replies: [reply] }] } } }).invoke('gdocs.list_comments');
  assert.deepEqual(result.data.comments[0].replies,
    [{ id: 'reply', author: '', author_email: '', content: 'Done', created_time: '2026-01-04', modified_time: '2026-01-04', action: 'resolve' }]);
});

test('Document lists send the reviewed Drive queries from any Docs page', async () => {
  const listFields = `nextPageToken,files(${DOCUMENT_FIELDS})`;
  const shared = { fields: listFields, supportsAllDrives: 'true', includeItemsFromAllDrives: 'true' };
  const home = { url: 'https://docs.google.com/document/u/0/' };
  const recent = await docsPage(home).checkGuards('gdocs.list_recent_documents');
  assert.deepEqual(recent.result.data, { documents: [DOCUMENT], next_page_token: 'next' });
  assert.deepEqual(routes(recent.requests), [DRIVE + '/about', DRIVE + '/files']);
  assert.deepEqual(query(recent.requests[1]), { ...shared, pageSize: '20', orderBy: 'viewedByMeTime desc,modifiedTime desc', q: `mimeType = '${DOCS}' and trashed = false` });

  const args = { query: "Ada's \\ plan", page_size: 5, page_token: 'token', include_trashed: true };
  const search = await docsPage(home).checkGuards('gdocs.search_documents', args);
  assert.deepEqual(search.result.data, { documents: [DOCUMENT], next_page_token: 'next' });
  assert.deepEqual(query(search.requests[1]), { ...shared, pageSize: '5', pageToken: 'token',
    q: `mimeType = '${DOCS}' and (name contains 'Ada\\'s \\\\ plan' or fullText contains 'Ada\\'s \\\\ plan')` });
  assert.match(query((await docsPage(home).invoke('gdocs.search_documents', { query: 'x' })).requests[1]).q, / and trashed = false$/);

  const last = await docsPage(home, { files: { json: { files: [] } } }).invoke('gdocs.search_documents', { query: 'nothing' });
  assert.deepEqual(last.result.data, { documents: [], next_page_token: '' });
  for (const json of [{}, null, { files: {} }]) {
    await refused(docsPage(home, { files: { json } }), 'list_recent_documents', {}, 'gdocs-drive-shape-mismatch');
  }
  // Drive can refuse the list although it has named the account.
  for (const files of [{ status: 403 }, { status: 500 }, { text: '<html>Sign in</html>' }]) {
    for (const [slug, args] of [['list_recent_documents', {}], ['search_documents', { query: 'x' }]]) {
      const { result, requests } = await docsPage(home, { files }).invoke('gdocs.' + slug, args);
      assert.equal(result.success, false);
      assert.equal(result.data, undefined);
      assert.equal(requests.length, 2);
    }
  }
});
