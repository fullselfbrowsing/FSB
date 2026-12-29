'use strict';

const assert = require('node:assert/strict');
const { test } = require('node:test');
const { tsImport } = require('tsx/esm/api');
const { createBoundReadPage } = require('../helpers/bound-read-harness.js');

const origin = 'https://app.notion.com';
const api = origin + '/api/v3/';
const id = n => `${String(n).repeat(8)}-${String(n).repeat(4)}-4${String(n).repeat(3)}-8${String(n).repeat(3)}-${String(n).repeat(12)}`;
const [user, otherUser, space, otherSpace, page, block, nested, child, collection] = [1, 2, 3, 4, 5, 6, 7, 8, 9].map(id);
const pageUrl = `${origin}/p/fixture/Fixture-page-${page.replaceAll('-', '')}`;
const token = 'fixture-session-token';
const cookies = (...users) => `theme=dark; token_v2=${token}; notion_users=${encodeURIComponent(JSON.stringify(users))}`;
const currentUser = value => ({ 'LRU:KeyValueStore2:current-user-id': { timestamp: 1, value, important: true } });
const created = Date.UTC(2026, 0, 2);
const iso = '2026-01-02T00:00:00.000Z';

// Notion nests each record under value.value beside its role.
const entry = (value, spaceId = space) => ({ spaceId, value: { value: { version: 1, alive: true, space_id: spaceId, ...value }, role: 'editor' } });
const recordMap = tables => ({ __version__: 3, ...Object.fromEntries(Object.entries(tables).map(([table, records]) =>
  [table, Object.fromEntries(records.map(record => [record.value.value?.id ?? record.id, record]))])) });
// The older record map that Notion's client also accepts has no version and no value.value.
const unversioned = (table, { value }) => ({ [table]: { [value.value.id]: value } });
const blockOf = (blockId, type, extra) => entry({ id: blockId, type, parent_id: page, parent_table: 'block', created_time: created, last_edited_time: created, ...extra });
const pageRecord = blockOf(page, 'page', { properties: { title: [['Fixture '], ['page', [['b']]]] }, content: [block, id('a'), child, collection, id('c')],
  parent_id: space, parent_table: 'space', created_by_id: user, last_edited_by_id: otherUser, format: { page_icon: '/icon.png', page_cover: '/cover.png' } });
const mappedPage = { id: page, type: 'page', title: 'Fixture page', icon: '/icon.png', cover: '/cover.png', parent_id: space, parent_type: 'space',
  created_time: iso, last_edited_time: iso, created_by: user, last_edited_by: otherUser, url: origin + '/p/' + page.replaceAll('-', '') };
const synced = tables => ({ json: { recordMap: recordMap(tables) } });
const op = request => request.url.slice(api.length);
const body = request => JSON.parse(request.body);
const errorEnvelope = { json: { isNotionError: true, errorId: id('b'), name: 'UnauthorizedError', message: 'Something went wrong. (401)' } };

const notion = options => createBoundReadPage({ app: 'notion', url: pageUrl, cookies: cookies(user), secrets: [token],
  respond: () => assert.fail('No request expected'), ...options });

function assertPosts(requests, operations, account = user) {
  assert.deepEqual(requests.map(op), operations);
  for (const { source, method, headers, credentials, mode, redirect } of requests) {
    assert.deepEqual([source, method, credentials, mode, redirect], ['page', 'POST', 'include', 'same-origin', 'manual']);
    assert.equal(headers['Content-Type'], 'application/json');
    assert.equal(headers['x-notion-active-user-header'], account);
  }
}

const refused = async (options, slug, args, reason, code = 'RECIPE_DOM_FALLBACK_PENDING') => {
  const { result, requests } = await notion(options).invoke(slug, args);
  assert.deepEqual([result.success, result.code, result.reason, result.data], [false, code, reason, undefined], reason);
  return requests;
};

const spaceOf = (spaceId, name, extra) => entry({ id: spaceId, name, ...extra }, spaceId);
const databaseRecord = entry({ id: collection, name: [['Fixture '], ['board']], icon: '/board.png', parent_id: block, parent_table: 'block', schema: {
  title: { name: 'Name', type: 'title' },
  ';|^m': { name: 'Status', type: 'select', options: [{ id: '1', color: 'pink', value: 'Not started' }] }
} });

const examples = {
  'notion.getSpaces': { args: {}, respond: () => ({ json: { users: { [user]: recordMap({ space: [spaceOf(space, 'Fixture')] }) } } }) },
  'notion.loadPage': { args: { pageId: page }, respond: () => ({ json: { cursors: [], recordMap: recordMap({ block: [pageRecord] }), spaceId: space } }) },
  'notion.search': { args: { query: 'roadmap' }, respond: request => op(request) === 'syncRecordValues' ? synced({ block: [pageRecord] })
    : { json: { results: [], total: 0, recordMap: recordMap({}) } } },
  'notion.get_database': { args: { database_id: collection }, respond: () => synced({ collection: [databaseRecord] }) }
};

test('every Notion read shares the bound-read refusals', async () => {
  for (const [slug, { args, respond }] of Object.entries(examples)) await notion({ respond }).checkGuards(slug, args);
});

test('getSpaces lists the selected account across data regions', async () => {
  const page = notion({ cookies: cookies(user, otherUser), sessionStorage: { activeUserId: user }, respond: request => {
    if (op(request) === 'getSpacesInitial') {
      return { json: { fanoutData: [{ request: { cell: 'two' }, headers: { 'x-notion-cell': 'two', 'x-notion-active-user-header': otherUser } }], users: {
        [user]: recordMap({ space: [spaceOf(space, 'Fixture', { icon: '/icon.png', plan_type: 'team', subscription_tier: 'business', invite_link_code: 'internal' }),
          { id: id('c'), spaceId: id('c'), value: { role: 'none' } }], notion_user: [entry({ id: user, email: 'fixture@example.com' })] }),
        [otherUser]: recordMap({ space: [spaceOf(id('d'), 'Other account')] })
      } } };
    }
    assert.deepEqual(body(request), { cell: 'two' });
    assert.equal(request.headers['x-notion-cell'], 'two');
    return { json: { users: { [user]: recordMap({ space: [spaceOf(otherSpace, 'Second')] }) } } };
  } });
  const { result, requests } = await page.invoke('notion.getSpaces', {});
  assertPosts(requests, ['getSpacesInitial', 'getSpacesFanout']);
  assert.deepEqual(body(requests[0]), {});
  assert.deepEqual(result.data, { spaces: [
    { id: space, name: 'Fixture', icon: '/icon.png', plan_type: 'team', subscription_tier: 'business' },
    { id: otherSpace, name: 'Second', icon: '', plan_type: '', subscription_tier: '' }
  ] });

  // Only the last region has a workspace of this account.
  const regions = { one: {}, two: { [user]: recordMap({ space: [spaceOf(otherSpace, 'Second')] }) } };
  const elsewhere = await notion({ respond: request => ({ json: op(request) === 'getSpacesFanout' ? { users: regions[body(request).cell] }
    : { users: { [user]: recordMap({ notion_user: [entry({ id: user })] }) }, fanoutData: Object.keys(regions).map(cell => ({ request: { cell } })) } }) })
    .invoke('notion.getSpaces', {});
  assert.deepEqual(elsewhere.result.data.spaces.map(item => item.id), [otherSpace]);
});

test('getSpaces refuses a partial or foreign list', async () => {
  const users = { [user]: recordMap({ space: [spaceOf(space, 'Fixture')] }) };
  const fanoutData = [{ request: {}, headers: {} }];
  await refused({ respond: () => ({ json: { users: { [otherUser]: users[user] } } }) }, 'notion.getSpaces', {}, 'notion-account-mismatch');
  for (const json of [{}, { users, fanoutData: {} }, { users, fanoutData: [null] }, { users: { [user]: unversioned('space', spaceOf(space, 'Fixture')) } }]) {
    await refused({ respond: () => ({ json }) }, 'notion.getSpaces', {}, 'notion-response-shape');
  }
  for (const tables of [{}, { notion_user: [entry({ id: user })] }, { space: [{ id: space, value: { role: 'none' } }] }]) {
    await refused({ respond: () => ({ json: { users: { [user]: recordMap(tables) } } }) }, 'notion.getSpaces', {}, 'notion-workspaces-not-found');
  }
  const endless = await refused({ respond: () => ({ json: { users, fanoutData } }) }, 'notion.getSpaces', {}, 'notion-workspace-list-incomplete');
  assert.equal(endless.length, 20);
  const { result } = await notion({ respond: request => op(request) === 'getSpacesInitial' ? { json: { users, fanoutData } } : { status: 503 } }).invoke('notion.getSpaces', {});
  assert.deepEqual([result.success, result.data], [false, undefined]);
});

test('loadPage returns the page, its blocks in document order and the next cursors', async () => {
  const cursor = { stack: [[{ table: 'block', id: page, index: 76, spaceId: space }]], cellId: 'fixture-cell' };
  const views = [entry({ id: id('b'), type: 'table' }), entry({ id: id('d'), type: 'board', format: { collection_pointer: { table: 'collection', id: id('e'), spaceId: space } } })];
  const blocks = [pageRecord, blockOf(collection, 'collection_view', { collection_id: id('e') }), blockOf(id('c'), 'collection_view', { view_ids: [id('b'), id('d')] }),
    blockOf(child, 'page', { properties: { title: [['Child']] }, content: [id('f')] }), blockOf(id('f'), 'text', { parent_id: child }),
    blockOf(nested, 'to_do', { parent_id: block, properties: { title: [['Nested']] } }),
    blockOf(block, 'bulleted_list', { properties: { title: [['See '], ['this', [['a', 'https://example.com']]]] }, content: [nested], crdt_data: { internal: true } }),
    { id: id('a'), spaceId: space, value: { role: 'none' } }, blockOf(space, 'page', { id: space, parent_id: otherSpace })];
  const respond = () => ({ json: { cursors: [cursor, { stack: [] }], spaceId: space, dedupeSessionId: id('b'),
    recordMap: recordMap({ block: blocks, collection_view: views, collection: [entry({ id: id('e'), name: [['Tasks']], schema: {} })] }) } });
  const common = { parent_id: page, created_time: iso, last_edited_time: iso };
  const mapped = [
    { ...common, id: block, type: 'bulleted_list', text: 'See this', has_children: true },
    { ...common, id: nested, type: 'to_do', text: 'Nested', has_children: false, parent_id: block, checked: false },
    { ...common, id: child, type: 'page', text: 'Child', has_children: true },
    { ...common, id: collection, type: 'collection_view', text: 'Tasks', has_children: false, rows_loaded: false, collection_id: id('e') },
    { ...common, id: id('c'), type: 'collection_view', text: 'Tasks', has_children: false, rows_loaded: false, collection_id: id('e') }
  ];

  const first = await notion({ respond }).invoke('notion.loadPage', { pageId: page.replaceAll('-', '').toUpperCase() });
  assertPosts(first.requests, ['loadCachedPageChunkV2']);
  assert.deepEqual(body(first.requests[0]), { page: { id: page }, cursor: { stack: [] }, verticalColumns: false });
  assert.deepEqual(first.result.data, { page: mappedPage, blocks: mapped, cursors: [cursor] });

  const next = await notion({ respond }).invoke('notion.loadPage', { pageId: page, limit: 1, cursor: { ...cursor, extra: 'dropped' } });
  assert.deepEqual(body(next.requests[0]).cursor, cursor);
  assert.deepEqual(next.result.data, { page: mappedPage, blocks: [mapped[0]], cursors: [cursor], omitted_blocks: 4 });
});

test('loadPage marks the blocks whose content Notion left out', async () => {
  const [toggle, heading, open, list, missing] = [block, nested, collection, id('c'), id('d')];
  const headingOf = (blockId, toggleable) => blockOf(blockId, 'sub_header', { format: { toggleable }, content: [missing] });
  const blocks = [blockOf(page, 'page', { content: [toggle, heading, open, id('e'), list, child] }), blockOf(toggle, 'toggle', { content: [missing] }),
    headingOf(heading, true), blockOf(open, 'toggle', { content: [id('a')] }), blockOf(id('a'), 'text', { parent_id: open }), blockOf(id('e'), 'toggle'),
    blockOf(list, 'bulleted_list', { content: [missing] }), blockOf(child, 'page', { content: [missing] })];
  const cursor = { stack: [[{ table: 'block', id: page, index: 5, spaceId: space }]], cellId: 'fixture-cell' };
  // While other chunks exist, one of them may hold the content of the list.
  for (const [args, cursors, marked] of [[{}, [], [toggle, heading, list]], [{}, [cursor], [toggle, heading]], [{ cursor }, [{ stack: [] }], [toggle, heading]]]) {
    const { result } = await notion({ respond: () => ({ json: { cursors, recordMap: recordMap({ block: blocks }) } }) })
      .invoke('notion.loadPage', { pageId: page, ...args });
    assert.deepEqual(result.data.blocks.map(item => item.id), [toggle, heading, open, id('a'), id('e'), list, child]);
    assert.deepEqual(result.data.blocks.filter(item => 'children_loaded' in item).map(item => [item.id, item.has_children, item.children_loaded]),
      marked.map(blockId => [blockId, true, false]));
  }
});

const loadBlocks = async (blocks, pageId = page) => {
  const { result } = await notion({ respond: () => ({ json: { cursors: [], recordMap: recordMap({ block: blocks }) } }) }).invoke('notion.loadPage', { pageId });
  return result.data;
};

test('loadPage returns table cells, checkbox states and link targets', async () => {
  const [table, unordered, linked, unknown] = [block, nested, child, id('b')];
  const checkbox = (blockId, checked) => blockOf(blockId, 'to_do', { properties: { title: [['Task']], ...checked && { checked: [[checked]] } } });
  const alias = (blockId, target) => blockOf(blockId, 'alias', { format: { alias_pointer: { table: 'block', id: target, spaceId: space } } });
  const row = (blockId, parentId, properties) => blockOf(blockId, 'table_row', { parent_id: parentId, properties });
  const roots = [blockOf(table, 'table', { format: { table_block_column_order: ['b;:B', 'A=a|'] }, content: [id('a'), id('c'), id('d')] }),
    blockOf(unordered, 'table', { content: [id('e')] }), checkbox(id('f'), 'Yes'), checkbox(id(0), 'No'), checkbox(id(1)), alias(id(2), linked), alias(id(3), unknown),
    blockOf(id(4), 'bookmark', { properties: { title: [['Fixture site']], link: [['https://example.com/a']] } })];
  const { blocks } = await loadBlocks([blockOf(page, 'page', { content: roots.map(item => item.value.value.id) }), ...roots,
    blockOf(linked, 'page', { parent_id: id('c'), properties: { title: [['Linked page']] } }),
    row(id('a'), table, { 'A=a|': [['Ada '], ['Lovelace', [['b']]]], 'b;:B': [['Name']] }), row(id('c'), table, { 'A=a|': [['Only the second']] }), row(id('d'), table),
    row(id('e'), unordered, { 'b;:B': [['One']], 'A=a|': [['Two']] })]);
  assert.deepEqual(blocks.map(({ id, parent_id, created_time, last_edited_time, ...fields }) => [id, fields]), [
    [table, { type: 'table', text: '', has_children: true }],
    [id('a'), { type: 'table_row', text: '', has_children: false, cells: ['Name', 'Ada Lovelace'] }],
    [id('c'), { type: 'table_row', text: '', has_children: false, cells: ['', 'Only the second'] }],
    [id('d'), { type: 'table_row', text: '', has_children: false, cells: ['', ''] }],
    [unordered, { type: 'table', text: '', has_children: true }],
    [id('e'), { type: 'table_row', text: '', has_children: false, cells: ['One', 'Two'] }],
    ...[[id('f'), true], [id(0), false], [id(1), false]].map(([blockId, checked]) => [blockId, { type: 'to_do', text: 'Task', has_children: false, checked }]),
    [id(2), { type: 'alias', text: 'Linked page', has_children: false, target_id: linked }],
    [id(3), { type: 'alias', text: '', has_children: false, target_id: unknown }],
    [id(4), { type: 'bookmark', text: 'Fixture site', has_children: false, link: 'https://example.com/a' }]
  ]);
});

const mention = (...mark) => ['\u2023', [mark]];

test('loadPage and search read inline equations, dates and page mentions', async () => {
  const day = mention('d', { type: 'date', start_date: '2026-02-11' });
  const database = blockOf(child, 'collection_view_page', { collection_id: collection });
  const titled = blockOf(page, 'page', { content: [block, nested], properties: { title: [['Standup '], day, [' with '], mention('p', id('a'), space)] } });
  // The mentioned page mentions the first page in its own title.
  const back = blockOf(id('a'), 'page', { properties: { title: [['Notes on '], mention('p', page, space)] } });
  const texts = [
    [[['An equation: '], ['\u204d', [['e', 'y = mx + b']]]], 'An equation: y = mx + b'],
    [[['\u204d', [['h', 'blue'], ['e', 'x = \\frac{a}{b}']]]], 'x = \\frac{a}{b}'],
    [[mention('d', { type: 'daterange', start_date: '2026-02-11', end_date: '2026-02-13' })], '2026-02-11 \u2192 2026-02-13'],
    [[mention('d', { type: 'datetime', start_date: '2026-02-11', start_time: '09:00', time_zone: 'Europe/Paris' })], '2026-02-11 09:00 Europe/Paris'],
    [[mention('d', { type: 'datetimerange', start_date: '2026-02-11', start_time: '09:00', end_date: '2026-02-12', end_time: '17:30', time_zone: 'Europe/Paris' })],
      '2026-02-11 09:00 \u2192 2026-02-12 17:30 Europe/Paris'],
    [[['See '], mention('p', child, space)], 'See Fixture board'],
    // Without a readable target, the placeholder shows that something is missing.
    [[mention('p', id('b'), space), [' and '], mention('u', user)], '\u2023 and \u2023'],
    [[['\u2023'], [' typed']], '\u2023 typed']
  ];
  const row = blockOf(nested, 'table_row', { properties: { a: [['Due '], day], b: [['\u204d', [['e', 'E = mc^2']]]], c: [mention('p', child, space)] } });
  for (const [title, text] of texts) {
    const tables = { block: [titled, back, database, blockOf(block, 'text', { properties: { title } }), row], collection: [databaseRecord] };
    const { result } = await notion({ respond: () => ({ json: { cursors: [], recordMap: recordMap(tables) } }) }).invoke('notion.loadPage', { pageId: page });
    assert.equal(result.data.page.title, 'Standup 2026-02-11 with Notes on \u2023');
    assert.deepEqual([result.data.blocks[0].text, result.data.blocks[1].cells], [text, ['Due 2026-02-11', 'E = mc^2', 'Fixture board']]);
  }
  const found = { json: { results: [{ id: page, spaceId: space }, { id: child, spaceId: space }], total: 2,
    recordMap: recordMap({ block: [titled, back, database], collection: [entry({ id: collection, name: [['Sprint '], day, [' '], mention('p', id('a'), space)] })] }) } };
  const { result } = await notion({ respond: request => op(request) === 'search' ? found : synced({ block: [titled] }) }).invoke('notion.search', { query: 'standup' });
  assert.deepEqual(result.data.pages.map(item => item.title), ['Standup 2026-02-11 with Notes on \u2023', 'Sprint 2026-02-11 Notes on \u2023']);
});

test('loadPage returns the column values of a database row', async () => {
  const [known, unknown] = [id('a'), id('b')];
  const day = mention('d', { type: 'daterange', start_date: '2026-02-11', end_date: '2026-02-13' });
  // Each column has its schema entry, its stored value and the fields expected beside its ID, name and type.
  const columns = {
    status: [{ type: 'status', defaultOption: 'Not started', options: [{ id: '1', value: 'Not started' }, { id: '2', value: 'Done' }] }, undefined, { value: 'Not started' }],
    set: [{ type: 'status', defaultOption: 'Not started' }, [['Done']], { value: 'Done' }],
    'K{tS': [{ type: 'multi_select', options: [{ id: '1', color: 'pink', value: 'One' }] }, [['One,Two']], { value: 'One,Two' }],
    due: [{ type: 'date', date_format: 'relative' }, [day], { value: '2026-02-11 \u2192 2026-02-13' }],
    owner: [{ type: 'person' }, [mention('u', user), [','], mention('u', otherUser)], { value: '\u2023,\u2023', target_ids: [user, otherUser] }],
    epic: [{ type: 'relation', collection_id: id('c') }, [mention('p', known, space), [','], mention('p', unknown, space)], { value: 'Epic,\u2023', target_ids: [known, unknown] }],
    yes: [{ type: 'checkbox' }, [['Yes']], { value: 'Yes' }],
    no: [{ type: 'checkbox' }, undefined, { value: 'No' }],
    points: [{ type: 'number', number_format: 'dollar' }, [['42.5']], { value: '42.5' }],
    cleared: [{ type: 'text' }, [['']], { value: '' }],
    // Neither column has a value that this read could return.
    never: [{ type: 'text' }],
    total: [{ type: 'formula', formula2: { code: 'internal' } }],
    hidden: [{ type: 'text', hide_in_property_list: true }, [['internal']]]
  };
  const pick = map => Object.fromEntries(Object.entries(columns).map(([key, column]) => [key, map(key, column)]).filter(([, value]) => value));
  const schema = { title: { name: 'Task', type: 'title' }, ...pick((key, [column]) => ({ name: 'Column ' + key, ...column })) };
  const properties = { title: [['Write tests']], deleted: [['Old value']], ...pick((key, [, value]) => value) };
  const row = blockOf(page, 'page', { parent_id: collection, parent_table: 'collection', properties });
  const epic = blockOf(known, 'page', { properties: { title: [['Epic']] } });
  const load = async (record, tables) => (await notion({ respond: () => ({ json: { cursors: [], recordMap: recordMap({ block: [record, epic], ...tables }) } }) })
    .invoke('notion.loadPage', { pageId: page })).result.data.page;
  const collectionOf = value => ({ collection: [entry({ id: collection, name: [['Tasks']], deleted_schema: { deleted: { name: 'Old', type: 'text' } }, schema: value })] });

  const loaded = await load(row, collectionOf(schema));
  assert.deepEqual([loaded.title, loaded.parent_id, loaded.parent_type], ['Write tests', collection, 'collection']);
  assert.deepEqual(loaded.properties, Object.entries(columns).filter(([, [, , expected]]) => expected)
    .map(([key, [{ type }, , expected]]) => ({ id: key, name: 'Column ' + key, type, ...expected })));
  assert.deepEqual((await load(blockOf(page, 'page', { parent_id: collection, parent_table: 'collection' }), collectionOf({ title: schema.title }))).properties, []);

  // Without the schema, get_database can still name the columns by ID.
  assert.deepEqual((await load(row)).properties, Object.keys(properties).filter(key => key !== 'title').map(key => ({ id: key, name: '', type: '',
    ...{ deleted: { value: 'Old value' }, hidden: { value: 'internal' } }[key] || columns[key][2] })));

  const found = { json: { results: [{ id: page }], total: 1, recordMap: recordMap({ block: [row], ...collectionOf(schema) }) } };
  const { result } = await notion({ respond: request => op(request) === 'search' ? found : synced({ block: [row] }) }).invoke('notion.search', { query: 'tests' });
  assert.equal('properties' in result.data.pages[0], false);
});

test('loadPage marks a database opened by its own ID', async () => {
  for (const type of ['collection_view', 'collection_view_page', 'page']) {
    const data = await loadBlocks([blockOf(page, type, { collection_id: collection })]);
    assert.deepEqual([data.page.type, data.page.rows_loaded, data.blocks], [type, type === 'page' ? undefined : false, []]);
  }
});

test('loadPage links embedded content but not uploaded files', async () => {
  const drive = 'https://drive.google.com/file/d/fixture/view';
  const cases = [
    ['video', 'https://www.youtube.com/watch?v=fixture'], ['drive', 'https://docs.google.com/spreadsheets/d/fixture/edit'],
    ['image', 'https://s3.amazonaws.com/example-bucket/chart.png'],
    ...['attachment:fixture:clip.mp4', 'https://prod-files-secure.s3.us-west-2.amazonaws.com/fixture/clip.mp4',
      'https://prod-notion-temporary-files-usw2.s3.us-west-2.amazonaws.com/fixture/clip.mp4',
      'https://s3-us-west-2.amazonaws.com/secure.notion-static.com/fixture/clip.mp4'].map(source => ['video', source, undefined])
  ];
  const blocks = cases.map(([type, source], index) => blockOf(id(index), type, { parent_id: id('b'), properties: { source: [[source]] } }));
  // A Drive file can name its address only in its format.
  blocks.push(blockOf(id('a'), 'drive', { format: { drive_properties: { url: drive } } }), blockOf(id('c'), 'embed'));
  const data = await loadBlocks([blockOf(id('b'), 'page', { content: blocks.map(item => item.value.value.id) }), ...blocks], id('b'));
  assert.deepEqual(data.blocks.map(item => item.link), [...cases.map(item => item.length === 3 ? undefined : item[1]), drive, undefined]);
});

test('loadPage follows a synced block copy to its original', async () => {
  const copy = (blockId, target) => blockOf(blockId, 'transclusion_reference', { format: { transclusion_reference_pointer: { table: 'block', id: target, spaceId: space } } });
  const original = (blockId, parentId, textId) => [blockOf(blockId, 'transclusion_container', { parent_id: parentId, content: [textId] }),
    blockOf(textId, 'text', { parent_id: blockId, properties: { title: [['Synced text']] } })];
  const [elsewhere, elsewhereText, here, hereText, closed, absent] = [block, nested, child, collection, id('a'), id('b')];
  const [first, second, early, unreadable, missing] = [id('c'), id('d'), id('e'), id('f'), id(0)];
  const records = [blockOf(page, 'page', { content: [first, early, second, here, unreadable, missing] }),
    copy(first, elsewhere), copy(early, here), copy(second, elsewhere), copy(unreadable, closed), copy(missing, absent),
    ...original(elsewhere, otherSpace, elsewhereText), ...original(here, page, hereText), { id: closed, spaceId: space, value: { role: 'none' } }];
  // The original of another page follows its first copy. The one on this page keeps its own place.
  assert.deepEqual((await loadBlocks(records)).blocks.map(item => [item.id, item.text, item.has_children, item.target_id, item.children_loaded]), [
    [first, '', true, elsewhere, undefined], [elsewhere, '', true, undefined, undefined], [elsewhereText, 'Synced text', false, undefined, undefined],
    [early, '', true, here, undefined], [second, '', true, elsewhere, undefined],
    [here, '', true, undefined, undefined], [hereText, 'Synced text', false, undefined, undefined],
    [unreadable, '', true, closed, false], [missing, '', true, absent, false]
  ]);
  const byCopy = await loadBlocks(records, second);
  assert.deepEqual([byCopy.page.id, byCopy.blocks.map(item => item.id)], [second, [elsewhere, elsewhereText]]);

  // A copy can be pasted into the original of another synced block.
  const outer = blockOf(id(1), 'transclusion_container', { parent_id: otherSpace, content: [id(2)] });
  const inner = await loadBlocks([blockOf(page, 'page', { content: [first] }), copy(first, id(1)), outer, copy(id(2), elsewhere),
    ...original(elsewhere, otherSpace, elsewhereText)]);
  assert.deepEqual(inner.blocks.map(item => item.id), [first, id(1), id(2), elsewhere, elsewhereText]);
});

test('loadPage checks its arguments and the returned page', async () => {
  const foreign = { stack: [[{ table: 'block', id: block, index: 1 }]] };
  for (const args of [{ pageId: 'fixture' }, { pageId: page + '/../x' }, { pageId: page, cursor: {} }, { pageId: page, cursor: { stack: 'x' } },
    { pageId: page, cursor: { stack: [[]] } }, { pageId: page, cursor: foreign }]) {
    assert.deepEqual(await refused({}, 'notion.loadPage', args, 'invalid-notion-page-arguments', 'RECIPE_SCHEMA_INVALID'), []);
  }
  const answers = [
    [{ cursors: [], recordMap: { __version__: 3 } }, 'notion-page-not-found'],
    [{ cursors: [], recordMap: recordMap({ block: [{ id: page, value: { role: 'none' } }] }) }, 'notion-page-not-found'],
    [{ cursors: [], recordMap: { __version__: 3, block: { [page]: blockOf(block, 'page') } } }, 'notion-page-not-found'],
    [{ cursors: [], recordMap: unversioned('block', pageRecord) }, 'notion-response-shape'],
    [{ recordMap: recordMap({ block: [pageRecord] }) }, 'notion-response-shape'],
    [{ cursors: [{}], recordMap: recordMap({ block: [pageRecord] }) }, 'notion-response-shape'],
    [{ cursors: [] }, 'notion-response-shape']
  ];
  for (const [json, reason] of answers) await refused({ respond: () => ({ json }) }, 'notion.loadPage', { pageId: page }, reason);
  // Notion answers 404 for an unknown page. Neither status may retire the read for other pages.
  for (const status of [404, 410]) {
    const json = { ...errorEnvelope.json, name: 'PageLookupMissError' };
    await refused({ respond: () => ({ status, json }) }, 'notion.loadPage', { pageId: page }, 'notion-page-not-found');
  }
});

test('search stays in the workspace of the page that the tab shows', async () => {
  const database = blockOf(child, 'collection_view_page', { collection_id: collection });
  const page = notion({ sessionStorage: { ['sessionSidebarSpaceId:' + user]: otherSpace }, respond: request => {
    if (op(request) === 'syncRecordValues') return synced({ block: [pageRecord] });
    return { json: { total: 3, trackEventProperties: {}, recordMap: recordMap({ block: [pageRecord, database], collection: [databaseRecord] }),
      results: [{ id: mappedPage.id, score: 2, spaceId: space, highlight: { title: 'Fixture' } }, { id: child, score: 1 }] } };
  } });
  const { result, requests } = await page.invoke('notion.search', { query: 'road "map"', limit: 2 });
  assertPosts(requests, ['syncRecordValues', 'search']);
  assert.deepEqual(body(requests[0]), { requests: [{ pointer: { table: 'block', id: mappedPage.id }, version: -1 }] });
  assert.equal(requests[1].headers['x-notion-space-id'], space);
  assert.deepEqual(body(requests[1]), {
    type: 'BlocksInSpace', query: 'road "map"', spaceId: space, limit: 2,
    filters: { isDeletedOnly: false, excludeTemplates: true, navigableBlockContentOnly: true, requireEditPermissions: false,
      includePublicPagesWithoutExplicitAccess: false, ancestors: [], createdBy: [], editedBy: [], lastEditedTime: {}, createdTime: {},
      inTeams: [], excludeSurrogateCollections: false, excludedParentCollectionIds: [] },
    sort: { field: 'relevance' }, source: 'quick_find'
  });
  assert.deepEqual(result.data, { total: 3, pages: [mappedPage, { id: child, type: 'collection_view_page', title: 'Fixture board', icon: '', cover: '',
    parent_id: mappedPage.id, parent_type: 'block', created_time: iso, last_edited_time: iso, created_by: '', last_edited_by: '',
    collection_id: collection, url: origin + '/p/' + child.replaceAll('-', '') }] });
});

test('search uses the workspace of the tab outside a page and refuses an unknown one', async () => {
  const empty = { json: { results: [], total: 0, recordMap: recordMap({}) } };
  const sessionStorage = { ['sessionSidebarSpaceId:' + user]: otherSpace };
  const home = await notion({ url: origin + '/home', sessionStorage, respond: () => empty }).invoke('notion.search', { query: 'roadmap' });
  assertPosts(home.requests, ['search']);
  assert.deepEqual([body(home.requests[0]).spaceId, body(home.requests[0]).limit], [otherSpace, 10]);
  assert.deepEqual(home.result.data, { total: 0, pages: [] });

  const lastVisited = { 'LRU:KeyValueStore2:lastVisitedRouteSpaceId': { value: otherSpace } };
  assert.deepEqual(await refused({ url: origin + '/home', localStorage: lastVisited }, 'notion.search', { query: 'roadmap' }, 'notion-workspace-unresolved'), []);
  const unreadable = await refused({ respond: () => synced({}) }, 'notion.search', { query: 'roadmap' }, 'notion-workspace-unresolved');
  assert.deepEqual(unreadable.map(op), ['syncRecordValues']);
  // An answer that cannot be read must not hand the search to the stored workspace.
  const older = await refused({ sessionStorage, respond: () => ({ json: { recordMap: unversioned('block', pageRecord) } }) }, 'notion.search', { query: 'roadmap' }, 'notion-response-shape');
  assert.deepEqual(older.map(op), ['syncRecordValues']);
});

test('search reads a dashed page address and keeps a result without a record', async () => {
  const { result, requests } = await notion({ url: `${origin}/p/${page}`, sessionStorage: { ['sessionSidebarSpaceId:' + user]: otherSpace },
    respond: request => op(request) === 'syncRecordValues' ? synced({ block: [pageRecord] })
      : { json: { results: [{ id: child, spaceId: space }], total: 1, recordMap: recordMap({}) } } }).invoke('notion.search', { query: 'roadmap' });
  assertPosts(requests, ['syncRecordValues', 'search']);
  assert.deepEqual([body(requests[0]).requests[0].pointer.id, body(requests[1]).spaceId], [page, space]);
  assert.deepEqual(result.data, { total: 1, pages: [{ id: child, type: '', title: '', icon: '', cover: '', parent_id: '', parent_type: '',
    created_time: '', last_edited_time: '', created_by: '', last_edited_by: '', url: origin + '/p/' + child.replaceAll('-', '') }] });
});

test('search checks its arguments and every result', async () => {
  assert.deepEqual(await refused({}, 'notion.search', { query: '  ' }, 'invalid-notion-search-arguments', 'RECIPE_SCHEMA_INVALID'), []);
  const result = { id: page, spaceId: space };
  for (const [json, reason] of [
    [{ results: [{ ...result, spaceId: otherSpace }], total: 1, recordMap: recordMap({}) }, 'notion-workspace-mismatch'],
    [{ results: {}, total: 0, recordMap: recordMap({}) }, 'notion-response-shape'],
    [{ results: [{}], total: 1, recordMap: recordMap({}) }, 'notion-response-shape'],
    [{ results: [result], recordMap: recordMap({}) }, 'notion-response-shape'],
    [{ results: [result], total: 1, recordMap: unversioned('block', pageRecord) }, 'notion-response-shape'],
    [{ results: [result], total: 1 }, 'notion-response-shape'],
    [errorEnvelope.json, 'notion-error-response']
  ]) {
    await refused({ respond: request => op(request) === 'search' ? { json } : synced({ block: [pageRecord] }) }, 'notion.search', { query: 'roadmap' }, reason);
  }
});

test('get_database projects the collection that was asked for', async () => {
  const { result, requests } = await notion({ respond: examples['notion.get_database'].respond }).invoke('notion.get_database', { database_id: collection });
  assertPosts(requests, ['syncRecordValues']);
  assert.deepEqual(body(requests[0]), { requests: [{ pointer: { table: 'collection', id: collection }, version: -1 }] });
  assert.deepEqual(result.data, { database: { id: collection, name: 'Fixture board', icon: '/board.png', parent_id: block, properties: [
    { id: 'title', name: 'Name', type: 'title', options: [] },
    { id: ';|^m', name: 'Status', type: 'select', options: [{ id: '1', value: 'Not started', color: 'pink' }] }
  ] } });

  assert.deepEqual(await refused({}, 'notion.get_database', { database_id: 'fixture' }, 'invalid-notion-database-id', 'RECIPE_SCHEMA_INVALID'), []);
  for (const [answer, reason] of [
    [synced({}), 'notion-database-not-found'],
    [synced({ collection: [{ id: collection, value: { role: 'none' } }] }), 'notion-database-not-found'],
    [{ json: { recordMap: { __version__: 3, collection: { [collection]: entry({ id: block, schema: {} }) } } } }, 'notion-database-not-found'],
    [{ json: { recordMap: unversioned('collection', databaseRecord) } }, 'notion-response-shape'],
    [synced({ collection: [entry({ id: collection })] }), 'notion-response-shape'],
    [{ json: { results: [] } }, 'notion-response-shape']
  ]) await refused({ respond: () => answer }, 'notion.get_database', { database_id: collection }, reason);
});

test('every read refuses a signed-out, ambiguous or rejected account', async () => {
  const sidebar = { ['sessionSidebarSpaceId:' + user]: space };
  for (const [slug, { args, respond }] of Object.entries(examples)) {
    for (const signedOut of ['', 'notion_users=[]', 'notion_users=%5B%5D; theme=dark']) {
      assert.deepEqual(await refused({ cookies: signedOut, localStorage: currentUser(user) }, slug, args, 'notion-signed-out', 'RECIPE_LOGGED_OUT'), []);
    }
    for (const options of [
      {}, { sessionStorage: sidebar }, { localStorage: currentUser(user) }, { localStorage: currentUser(otherUser), sessionStorage: sidebar },
      // This tab has used both accounts, so the stored user does not say which one it shows.
      { localStorage: currentUser(user), sessionStorage: { ...sidebar, ['sessionSidebarSpaceId:' + otherUser]: otherSpace } },
      { localStorage: currentUser(user), sessionStorage: { activeUserId: id('d') } },
      // Neither an unreadable account list nor a contradicted notion_user_id names the account.
      ...['x', '%5B', JSON.stringify([user, 'x'])].map(list => ({ cookies: `notion_user_id=${user}; notion_users=${list}` })),
      { cookies: `notion_user_id=${user}; ${cookies(user, otherUser)}; ${cookies(user, otherUser)}` },
      { cookies: `notion_user_id=${otherUser}`, localStorage: currentUser(user), sessionStorage: sidebar },
      { cookies: `notion_user_id=${otherUser}`, sessionStorage: { activeUserId: user } }
    ]) {
      assert.deepEqual(await refused({ cookies: cookies(user, otherUser), ...options }, slug, args, 'notion-account-ambiguous'), []);
    }
    for (const options of [
      { cookies: `notion_user_id=${user}` },
      { cookies: `notion_user_id=${user}; notion_users=`, localStorage: currentUser(user), sessionStorage: { activeUserId: user } },
      { cookies: cookies(otherUser, user), localStorage: currentUser(user), sessionStorage: sidebar },
      { cookies: cookies(otherUser, user), localStorage: currentUser(otherUser), sessionStorage: { activeUserId: user } }
    ]) {
      const { result, requests } = await notion({ ...options, respond }).invoke(slug, args);
      assert.equal(result.success, true, slug);
      assertPosts(requests, requests.map(op));
    }
    // Status 200 alone does not make an error envelope or a null body an answer.
    for (const answer of [errorEnvelope, { text: 'null', headers: { 'Content-Type': 'application/json' } }]) {
      await refused({ respond: () => answer }, slug, args, 'notion-error-response');
    }
  }
});

// ---- Writes. They run through the real router, so the account, the workspace and the outcome are the ones a caller gets.

const writes = {
  'notion.create_page': { parent_page_id: page, title: 'New page', content: 'First line', icon: 'N' },
  'notion.update_page': { page_id: page, title: 'New title', icon: 'N', cover: '/cover.png' },
  'notion.create_database': { parent_page_id: page, title: 'New database', properties: { Notes: 'text' } },
  'notion.create_database_item': { database_id: collection, title: 'New row', properties: { status: 'Not started' } }
};
const writeRecipes = Object.fromEntries(Object.keys(writes).map(slug => [slug, { id: 'unused', schemaVersion: 1 }]));
const usersOf = (...spaceIds) => ({ [user]: recordMap({ space: spaceIds.map(spaceId => spaceOf(spaceId, 'Fixture')) }) });

// Keeps what saveTransactions writes, so a record is read back only if it was really saved. save and readBack replace those answers.
// With stores: false, Notion answers without saving.
function notionServer({ spaceId = otherSpace, spaces = [space, otherSpace], save = () => ({ json: {} }), stores = true, readBack,
  schema = databaseRecord.value.value.schema } = {}) {
  const records = Object.fromEntries([[page, 'block', { properties: { title: [['Old title']] } }],
    [collection, 'collection', { schema, parent_id: child, name: [['Tasks']] }]]
    .map(([recordId, table, value]) => [table + recordId, { id: recordId, space_id: spaceId, ...value }]));
  let saved = false;
  return request => {
    if (op(request) === 'getSpacesInitial') return { json: { users: usersOf(...spaces) } };
    if (op(request) === 'saveTransactions') {
      const answer = save();
      saved = true;
      if (stores && (answer.status ?? 200) < 300) {
        for (const { pointer, path, command, args } of body(request).transactions[0].operations) {
          const key = pointer.table + pointer.id;
          if (!path.length) records[key] = { ...records[key], ...args };
          else if (command === 'set') records[key] = { ...records[key], [path[0]]: { ...records[key][path[0]], [path[1]]: args } };
        }
      }
      return answer;
    }
    assert.equal(op(request), 'syncRecordValues');
    if (saved && readBack) return readBack;
    const { table, id: recordId } = body(request).requests[0].pointer;
    const found = records[table + recordId];
    return synced(found ? { [table]: [entry(found, found.space_id)] } : {});
  };
}

const write = async (slug, args = writes[slug], server = {}, options = {}) => {
  const answered = await notion({ recipes: writeRecipes, respond: notionServer(server), ...options }).run(slug, args, { tier: 'T1a' });
  const save = answered.requests.find(request => op(request) === 'saveTransactions');
  return { ...answered, operations: answered.requests.map(op), save, saved: save && body(save).transactions[0] };
};
const newId = ({ saved }) => saved.operations[0].pointer.id;
const link = recordId => origin + '/p/' + recordId.replaceAll('-', '');

test('a write uses the account of the tab and the workspace of the record it names', async () => {
  // The tab shows another workspace, and both the other account and the other workspace sort first.
  const options = { cookies: cookies(user, otherUser), sessionStorage: { activeUserId: otherUser, ['sessionSidebarSpaceId:' + otherUser]: space } };
  const results = {
    'notion.create_page': written => ({ pageId: newId(written), pageUrl: link(newId(written)), title: 'New page' }),
    'notion.update_page': () => ({ pageId: page, pageUrl: link(page), title: 'New title' }),
    'notion.create_database': written => ({ databaseId: newId(written), title: 'New database' }),
    'notion.create_database_item': written => ({ itemId: newId(written), title: 'New row' })
  };
  for (const [slug, args] of Object.entries(writes)) {
    // Notion's links carry IDs without dashes.
    const compact = Object.fromEntries(Object.entries(args).map(([name, value]) => [name, /_id$/.test(name) ? value.replaceAll('-', '').toUpperCase() : value]));
    const written = await write(slug, compact, {}, options);
    assert.equal(written.result.success, true, JSON.stringify(written.result));
    assert.deepEqual(written.result.data, results[slug](written));
    assert.equal('verified' in written.result, false);
    assert.deepEqual(written.operations, ['syncRecordValues', 'saveTransactions', 'syncRecordValues']);
    assert.deepEqual(written.requests.map(({ headers }) => [headers['x-notion-active-user-header'], headers['x-notion-space-id']]),
      [[otherUser, undefined], [otherUser, otherSpace], [otherUser, otherSpace]]);
    assert.equal(written.saved.spaceId, otherSpace);
    assert.doesNotMatch(JSON.stringify(written.saved), /"[0-9A-F]{32}"/);
    for (const { pointer, args: value } of written.saved.operations) {
      assert.equal(pointer.spaceId, otherSpace);
      for (const [field, expected] of Object.entries({ space_id: otherSpace, created_by_id: otherUser, last_edited_by_id: otherUser })) {
        if (value?.[field]) assert.equal(value[field], expected);
      }
    }
  }
  const row = (await write('notion.create_database_item')).saved.operations;
  assert.deepEqual([row[0].args.parent_id, row[0].args.properties, row[1].pointer.id],
    [collection, { title: [['New row']], ';|^m': [['Not started', [['a', '1']]]] }, child]);
  for (const slug of ['notion.create_page', 'notion.create_database']) {
    const { saved } = await write(slug);
    assert.deepEqual(saved.operations.filter(item => item.command === 'listAfter' && item.pointer.id === page).length, 1, slug);
  }
});

test('create_page without a parent uses the workspace that the tab shows, or the only one', async () => {
  const home = { url: origin + '/home' };
  const sidebar = spaceId => ({ sessionStorage: { ['sessionSidebarSpaceId:' + user]: spaceId } });
  // The tab shows a public page of a workspace that this account is not in.
  const publicPage = { spaceId: id('a'), spaces: [otherSpace] };
  for (const [options, server, before] of [
    [sidebar(otherSpace), {}, ['syncRecordValues']],
    [{}, {}, ['syncRecordValues', 'getSpacesInitial']],
    [sidebar(space), {}, ['syncRecordValues', 'getSpacesInitial']],
    [{ ...home, ...sidebar(otherSpace) }, {}, []],
    [home, { spaces: [otherSpace] }, ['getSpacesInitial']],
    [{}, publicPage, ['syncRecordValues', 'getSpacesInitial']],
    [sidebar(otherSpace), publicPage, ['syncRecordValues', 'getSpacesInitial']]
  ]) {
    for (const args of [{ title: 'New page' }, { title: 'New page', parent_page_id: '' }]) {
      const written = await write('notion.create_page', args, server, options);
      assert.equal(written.result.success, true, JSON.stringify(written.result));
      assert.deepEqual(written.operations, [...before, 'saveTransactions', 'syncRecordValues']);
      assert.deepEqual([written.save.headers['x-notion-space-id'], written.saved.spaceId], [otherSpace, otherSpace]);
      const [created, , listed] = written.saved.operations;
      assert.deepEqual([created.args.parent_table, created.args.parent_id, created.args.space_id], ['space', otherSpace, otherSpace]);
      assert.deepEqual(listed.pointer, { table: 'space', id: otherSpace, spaceId: otherSpace });
    }
  }
});

test('a write whose target is not proven sends nothing', async () => {
  const refuse = async (slug, args, respond, reason, code = 'RECIPE_DOM_FALLBACK_PENDING', options = {}) => {
    const { result, requests } = await write(slug, args, {}, { ...(respond && { respond }), ...options });
    assert.deepEqual([result.success, result.code, result.reason, result.data], [false, code, reason, undefined], slug + ' ' + reason);
    assert.equal(requests.some(request => op(request) === 'saveTransactions'), false);
    return requests;
  };
  const untitled = { title: 'New page' };
  const home = { url: origin + '/home' };
  await refuse('notion.create_page', untitled, null, 'notion-workspace-unresolved', undefined, home);
  // The second workspace of this account is in another data region.
  await refuse('notion.create_page', untitled, request => ({ json: op(request) === 'getSpacesFanout' ? { users: usersOf(otherSpace) }
    : { users: usersOf(space), fanoutData: [{ request: {} }] } }), 'notion-workspace-unresolved', undefined, home);
  // A public page of another workspace does not say which of the account's own workspaces is meant.
  const publicPage = notionServer({ spaceId: id('a') });
  for (const options of [{}, { sessionStorage: { ['sessionSidebarSpaceId:' + user]: otherSpace } }]) {
    await refuse('notion.create_page', untitled, publicPage, 'notion-workspace-unresolved', undefined, options);
    await refuse('notion.create_page', untitled, request => op(request) === 'getSpacesInitial' ? { status: 503 } : publicPage(request),
      'http-503', 'RECIPE_HTTP_5XX', options);
  }

  for (const [slug, args] of [['notion.create_page', untitled], ...Object.entries(writes)]) {
    assert.deepEqual(await refuse(slug, args, null, 'notion-account-ambiguous', undefined, { cookies: cookies(user, otherUser) }), []);
    assert.deepEqual(await refuse(slug, args, null, 'notion-signed-out', 'RECIPE_LOGGED_OUT', { cookies: '' }), []);
    await refuse(slug, args, () => ({ status: 503 }), 'http-503', 'RECIPE_HTTP_5XX');
    await refuse(slug, args, () => errorEnvelope, 'notion-error-response');
    await refuse(slug, args, () => ({ text: '"' + 'x'.repeat(4 * 1024 * 1024) + '"' }), 'response-too-large', 'RECIPE_RESPONSE_TOO_LARGE');
  }
  for (const [slug, args] of Object.entries(writes)) {
    const [name, target] = Object.entries(args).find(([key]) => /_id$/.test(key));
    const table = target === collection ? 'collection' : 'block';
    assert.deepEqual(await refuse(slug, { ...args, [name]: target + '/../x' }, null, 'invalid-notion-record-id', 'RECIPE_SCHEMA_INVALID'), []);
    // Even with a single workspace, a record that the account cannot read has no proven place.
    for (const answer of [synced({}), synced({ [table]: [{ id: target, value: { role: 'none' } }] })]) await refuse(slug, args, () => answer, 'notion-record-not-found');
    await refuse(slug, args, () => ({ json: { recordMap: unversioned(table, entry({ id: target })) } }), 'notion-response-shape');
    await refuse(slug, args, () => synced({ [table]: [entry({ id: target, space_id: undefined })] }), 'notion-workspace-unresolved');
  }
});

test('a new row stores each value it was given, or is refused', async () => {
  const columns = { title: ['Name', 'title'], a: ['Status', 'status'], b: ['Done', 'checkbox'], c: ['Due', 'date'], d: ['Owner', 'person'],
    e: ['Parent', 'relation'], f: ['Sum', 'formula'], g: ['Points', 'number'], h: ['Notes', 'text'] };
  const schema = Object.fromEntries(Object.entries(columns).map(([key, [name, type]]) => [key, { name, type }]));
  const add = properties => write('notion.create_database_item', { database_id: collection, title: 'New row', properties }, { schema });
  const stored = await add({ Status: 'Ready', done: 'TRUE', Points: '5', Notes: 'Text', Name: 'New row' });
  assert.equal(stored.result.success, true, JSON.stringify(stored.result));
  assert.deepEqual(stored.saved.operations[0].args.properties,
    { title: [['New row']], a: [['Ready']], b: [['Yes']], g: [['5']], h: [['Text']] });
  for (const [properties, named] of [[{ Stage: 'Done', Notes: 'Text' }, 'Stage'], [{ Due: '2026-01-15' }, 'Due'], [{ Owner: user }, 'Owner'],
    [{ Parent: page }, 'Parent'], [{ Sum: '5' }, 'Sum'], [{ Done: 'checked' }, 'Done'], [{ Name: 'Another title' }, 'Name'],
    [{ Status: 'Ready', status: 'Done' }, 'status']]) {
    const { result, operations } = await add(properties);
    assert.deepEqual([result.success, result.code, result.reason], [false, 'RECIPE_SCHEMA_INVALID', 'notion-column-not-settable'], named);
    assert.ok(result.error.startsWith('FSB cannot set these columns as given: ' + named + '. Nothing was created.'), result.error);
    assert.equal(operations.includes('saveTransactions'), false);
  }
});

// The source, because mcp/build is not in git and validate:extension runs before anything builds it.
const loadErrors = () => tsImport('../../mcp/src/errors.ts', __filename);

test('a write that Notion may have saved never looks like a plain failure', async () => {
  const { mapFSBError } = await loadErrors();
  const crossCell = { status: 500, json: { ...errorEnvelope.json, name: 'MemcachedCrossCellError' } };
  const html = { text: '<html></html>' };
  const withoutJson = [html, { text: '' }, { status: 204 }, { json: null }, { json: [] }];
  for (const [slug, args] of Object.entries(writes)) {
    const idField = { 'notion.create_database': 'databaseId', 'notion.create_database_item': 'itemId' }[slug] || 'pageId';
    const recordId = written => slug === 'notion.update_page' ? page : newId(written);

    // Notion refused the change, so the caller may try again.
    for (const [answer, code] of [[{ status: 400, json: { name: 'ValidationError' } }, 'RECIPE_BAD_INPUT'], [{ status: 401 }, 'RECIPE_LOGGED_OUT'],
      [{ type: 'opaqueredirect' }, 'RECIPE_LOGGED_OUT'], [{ status: 429 }, 'RECIPE_RATE_LIMITED'], [errorEnvelope, 'RECIPE_DOM_FALLBACK_PENDING'],
      [{ json: { isNotionError: true } }, 'RECIPE_DOM_FALLBACK_PENDING']]) {
      const { result, operations } = await write(slug, args, { save: () => answer });
      assert.deepEqual([result.success, result.code, result.mayHaveExecuted, result.data], [false, code, undefined, undefined]);
      assert.equal(operations.at(-1), 'saveTransactions');
    }

    // Notion accepted the change, and only reading it back failed.
    for (const readBack of [crossCell, { status: 401 }, { type: 'opaqueredirect' }, html]) {
      const written = await write(slug, args, { readBack });
      assert.deepEqual([written.result.success, written.result.verified, written.result.data[idField], written.result.data.title],
        [true, false, recordId(written), args.title]);
      assert.match(mapFSBError(written.result).content[0].text, /Do not repeat the write/);
    }

    // Nothing shows whether Notion has the change. A page that was there before does not show it either.
    for (const server of [{ save: () => crossCell }, { save: () => ({ status: 408 }) }, { save: () => { throw new TypeError('Failed to fetch'); } },
      { readBack: synced({}) }, { save: () => html, readBack: html },
      ...withoutJson.map(answer => ({ save: () => answer, stores: false }))]) {
      const written = await write(slug, args, server);
      const { result } = written;
      assert.deepEqual([result.success, result.code, result.errorCode, result.mayHaveExecuted, result.outcome, result.data[idField]],
        [false, 'RECOVERY_AMBIGUOUS', 'RECOVERY_AMBIGUOUS', true, 'unknown', recordId(written)]);
      assert.equal(written.operations.filter(name => name === 'saveTransactions').length, 1);
      // An MCP client sees only this text. A database opens by the ID of its page, not of its collection.
      const opened = slug === 'notion.create_database' ? written.saved.operations[1].pointer.id : recordId(written);
      const { content: [{ text }], isError } = mapFSBError(result);
      assert.equal(isError, true);
      for (const part of ['Action outcome unknown', link(opened), 'Record ID: ' + recordId(written), 'before deciding whether to retry']) assert.ok(text.includes(part), text);
    }

    // A new record that can be read back proves the save.
    if (slug !== 'notion.update_page') {
      for (const answer of withoutJson) assert.equal((await write(slug, args, { save: () => answer })).result.success, true);
    }
  }
});

test('a save that Chrome holds back is reported as not sent', async () => {
  const { mapFSBError } = await loadErrors();
  // The page looks at the clock four seconds after the worker prepared the save.
  const globals = { Date: class extends Date { static now() { return Date.now() + 4000; } } };
  for (const slug of Object.keys(writes)) {
    const { result, operations } = await write(slug, writes[slug], {}, { globals });
    assert.deepEqual([result.success, result.code, result.reason, result.mayHaveExecuted], [false, 'RECIPE_NOT_SENT', 'notion-tab-held-back', undefined]);
    assert.equal(operations.includes('saveTransactions'), false);
    assert.match(mapFSBError(result).content[0].text, /nothing was sent to Notion\. You can repeat the write/);
  }
});

test('the read behind the writes is no capability, and a write ends in time with a known outcome', async t => {
  const catalog = require('../../extension/utils/capability-catalog.js');
  const { contractProblems } = require('../../extension/utils/capability-bound-read.js');
  const target = catalog.getHandler('notion.write_target');
  assert.deepEqual(contractProblems(target), []);
  const page = notion({ recipes: { ...writeRecipes, 'notion.write_target': writeRecipes['notion.create_page'] } });
  for (const args of [{}, { table: 'block', id: id(5) }]) {
    const { result, requests } = await page.run('notion.write_target', args, { tier: 'T1a' });
    assert.deepEqual([result.success, requests.length], [false, 0]);
  }
  assert.equal('notion.write_target' in page.handlers, false);

  let spec;
  const createPage = answer => page.handlers['notion.create_page'].handle({ title: 'T' }, { origin, tabId: 7,
    executeBoundPageRead: async () => ({ success: true, data: { userId: user, spaceId: space, record: { title: 'T' } } }),
    executeBoundSpec: async sent => { spec = sent; return answer(); } });
  assert.equal((await createPage(() => ({ success: true, status: 200, data: {} }))).success, true);
  // The page read runs before and after the save. An MCP call waits 30 seconds for all three.
  // Chrome can hold the page back, so the worker stops waiting by itself, and only when no save can still be sent or answered.
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 1000 });
  let ended;
  const held = createPage(() => new Promise(() => {})).then(result => { ended = result; });
  await new Promise(setImmediate);
  const wait = spec.sendBefore - 1000 + spec.timeoutMs;
  assert.ok(2 * target.boundRead.timeoutMs + wait < 28000);
  t.mock.timers.tick(wait - 1);
  await new Promise(setImmediate);
  assert.equal(ended, undefined);
  t.mock.timers.tick(1);
  await held;
  assert.equal(ended.code, 'RECOVERY_AMBIGUOUS');
  t.mock.timers.reset();
  // The fetch primitive returns these without an HTTP status. Only the first two prove that nothing was sent.
  for (const [answer, code] of [[() => ({ success: false, code: 'RECIPE_ORIGIN_MISMATCH' }), 'RECIPE_DOM_FALLBACK_PENDING'],
    [() => ({ success: false, error: 'request-held-back', failureKind: 'timeout' }), 'RECIPE_NOT_SENT'],
    [() => ({ success: false, error: 'request-timeout', failureKind: 'timeout' }), 'RECOVERY_AMBIGUOUS'],
    [() => ({ success: false, error: 'executeScript failed: frame removed', failureKind: 'network' }), 'RECOVERY_AMBIGUOUS'],
    [() => { throw new Error('worker'); }, 'RECOVERY_AMBIGUOUS']]) assert.equal((await createPage(answer)).code, code);
});
