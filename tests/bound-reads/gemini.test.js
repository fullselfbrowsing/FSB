'use strict';

const assert = require('node:assert/strict');
const { test } = require('node:test');
const { createBoundReadPage } = require('../helpers/bound-read-harness.js');
const { matchRequest } = require('../../extension/utils/capability-page-kit.js');

const ORIGIN = 'https://gemini.google.com';
const SLUG = 'gemini.list_models';
const token = 'fixture-page-token:1790000000000';
const state = {
  SNlM0e: token, cfb2h: 'boq_fixture_20261201.00_p0', FdrFJe: '-4200000000000000042', eptZe: '/_/BardChatUi/',
  S06Grb: '100000000000000000042', oPEP7c: 'ada@fixture.example'
};
const MODELS = [['a1a1a1a1a1a1a1a1', 'Auto', 'Adapts to your needs', 6], ['b2b2b2b2b2b2b2b2', 'Everyday', 'Fixture 1', 1],
  ['c3c3c3c3c3c3c3c3', 'Deep', null, 3]];

// The positions follow the answer that gemini.google.com gives a visitor.
function modelRow([id, name, description, mode]) {
  return [id, name, description, [2, 140], 1, null, ['d4d4d4d4d4d4d4d4'], false, '', 1, name, name, description, null, null, false, '', mode,
    ['https://fonts.gstatic.com/fixture.svg', true], name];
}

function policyEntry([key, name, description, mode], { lock = null, surfaces = [1] } = {}) {
  return [['', mode, false, key, name, description, null, false, null, null, false, null, name, [2, 140, 201], lock, 1], null, 1, surfaces];
}

const PLAIN = MODELS.map(([, ...model]) => policyEntry([null, ...model]));

function answer({ mode = 1, status = null, models = MODELS.map(modelRow), capabilities = [2, 140, 201], policy = PLAIN } = {}) {
  return [mode, [false, null, false], false, null, null, null, false, null, null, null, null, null, false, false, status, models, [9, 38],
    capabilities, '', null, null, null, null, null, ['fixture_policy', policy]];
}

function frames(...rows) {
  const line = JSON.stringify([...rows, ['di', 55], ['af.httprm', 54, '42', 22]]);
  return { text: ")]}'\n\n" + (line.length + 2) + '\n' + line + '\n25\n[["e",4,null,null,11520]]\n' };
}

const answered = payload => frames(['wrb.fr', 'otAQ7b', JSON.stringify(payload), null, null, null, 'generic']);

function open({ path = '/app', page = state, scripts, reply = answered(answer()) } = {}) {
  return createBoundReadPage({
    app: 'gemini', url: ORIGIN + path, secrets: [token, encodeURIComponent(token), state.oPEP7c, state.S06Grb],
    scripts: scripts || ['var used = window.WIZ_global_data;', 'window.WIZ_global_data = ' + JSON.stringify(page) + ';'],
    respond: () => reply
  });
}

test('Gemini lists the models of the account that the page shows', async () => {
  const second = open({ path: '/u/1/app/fixture-chat', page: { ...state, eptZe: '/u/1/_/BardChatUi/' } });
  const { result, requests } = await second.checkGuards(SLUG);
  assert.deepEqual(result.data, { models: [
    { id: 'a1a1a1a1a1a1a1a1', display_name: 'Auto', description: 'Adapts to your needs', is_default: false },
    { id: 'b2b2b2b2b2b2b2b2', display_name: 'Everyday', description: 'Fixture 1', is_default: true },
    { id: 'c3c3c3c3c3c3c3c3', display_name: 'Deep', description: '', is_default: false }
  ] });
  assert.equal(requests.length, 1);
  const [request] = requests;
  const url = new URL(request.url);
  assert.equal(request.method, 'POST');
  assert.equal(request.credentials, 'include');
  assert.equal(url.origin + url.pathname, ORIGIN + '/u/1/_/BardChatUi/data/batchexecute');
  assert.deepEqual(Object.fromEntries(url.searchParams), { rpcids: 'otAQ7b', 'source-path': '/u/1/app/fixture-chat',
    bl: state.cfb2h, 'f.sid': state.FdrFJe, hl: 'en', rt: 'c' });
  assert.deepEqual(Object.fromEntries(new URLSearchParams(request.body)), { 'f.req': '[[["otAQ7b","[]",null,"generic"]]]', at: token });
  assert.equal(request.headers['Content-Type'], 'application/x-www-form-urlencoded;charset=UTF-8');
  assert.equal(request.headers['X-Same-Domain'], '1');
  assert.equal(request.headers['x-goog-ext-525001261-jspb'], '[1,null,null,null,null,null,null,null,[4,5,6,8]]');
  assert.equal(request.headers['x-goog-ext-73010989-jspb'], '[0]');
});

test('Gemini sends the account that the address names', async () => {
  for (const [path, base, authuser] of [['/app', '/_/BardChatUi/', null], ['/u/0/app', '/_/BardChatUi/', null],
    ['/u/0/app', '/u/0/_/BardChatUi/', null], ['/app?authuser=2', '/_/BardChatUi/', '2']]) {
    const { result, requests } = await open({ path, page: { ...state, eptZe: base } }).invoke(SLUG);
    assert.equal(result.success, true, path);
    const url = new URL(requests[0].url);
    assert.equal(url.pathname, base + 'data/batchexecute');
    assert.equal(url.searchParams.get('authuser'), authuser);
  }
});

test('Gemini may send only the user status request', () => {
  const allows = (path, method = 'POST') => !!matchRequest(open().handlers[SLUG].boundRead.requests, { method, url: ORIGIN + path }, ORIGIN);
  const route = '/_/BardChatUi/data/batchexecute';
  const query = '?rpcids=otAQ7b';
  for (const path of [route + query, '/u/1' + route + query]) assert.equal(allows(path), true, path);
  assert.equal(allows(route + query, 'GET'), false);
  // The endpoint is shared by all calls, and rpcids selects one or more of them.
  for (const path of [route, route + '?rpcids=xXxXxX', route + query + ',xXxXxX', route + query + '&rpcids=xXxXxX',
    '/_/BardChatUi/data/other' + query, '/_/BardChatUi/data/fixture.Service/Other' + query, '/_/OtherUi/data/batchexecute' + query,
    '/u/1/2' + route + query]) assert.equal(allows(path), false, path);
});

test('Gemini marks one default model', async () => {
  const twins = [...MODELS, ['e5e5e5e5e5e5e5e5', 'Twin', 'Same mode', 1]].map(modelRow);
  for (const [payload, name] of [[answer({ mode: 3 }), 'Deep'], [answer({ mode: 99 }), 'Auto'], [answer({ models: twins }), 'Everyday'],
    [answer({ status: 1000 }), 'Everyday']]) {
    const { result } = await open({ reply: answered(payload) }).invoke(SLUG);
    assert.deepEqual(result.data.models.filter(model => model.is_default).map(model => model.display_name), [name]);
  }
});

test('Gemini adds the models that only its picker policy names', async () => {
  const policy = [...PLAIN,
    policyEntry(['argon', 'Argon', 'Fixture 2', 1]),
    policyEntry(['xenon', 'Xenon', null, 3], { surfaces: null }),
    policyEntry(['locked', 'Locked', '', 3], { lock: [1, 'gemini-fixture'] }),
    policyEntry(['task', 'Task', '', 1], { surfaces: [2] }),
    policyEntry(['remy_p13n_fixture', 'Hidden', '', 1])];
  const list = async options => (await open({ reply: answered(answer(options)) }).invoke(SLUG)).result;
  const { data } = await list({ policy });
  assert.deepEqual(data.models.slice(MODELS.length), [
    { id: 'argon', display_name: 'Argon', description: 'Fixture 2', is_default: false },
    { id: 'xenon', display_name: 'Xenon', description: '', is_default: false }
  ]);
  assert.deepEqual(data.models.filter(model => model.is_default).map(model => model.id), [MODELS[1][0]]);
  // Without capability 201 the picker shows the model rows alone.
  assert.equal((await list({ policy, capabilities: [2, 140] })).data.models.length, MODELS.length);
  assert.equal((await list({ policy: [policyEntry(['nameless', null, '', 1])] })).reason, 'gemini-models-missing');
});

test('Gemini passes an HTTP failure on with its status', async () => {
  for (const [status, code] of [[401, 'RECIPE_LOGGED_OUT'], [429, 'RECIPE_RATE_LIMITED'], [503, 'RECIPE_HTTP_5XX']]) {
    const { result } = await open({ reply: { status } }).invoke(SLUG);
    assert.deepEqual([result.success, result.code, result.status], [false, code, status]);
  }
});

test('Gemini sends nothing without a signed-in page of one account', async () => {
  const { SNlM0e, ...visitor } = state;
  for (const [options, code, reason] of [
    [{ page: visitor }, 'RECIPE_LOGGED_OUT', 'gemini-signed-out'],
    [{ scripts: ['var used = window.WIZ_global_data;'] }, 'RECIPE_DOM_FALLBACK_PENDING', 'gemini-page-state-missing'],
    [{ scripts: ['window.WIZ_global_data = {'] }, 'RECIPE_DOM_FALLBACK_PENDING', 'gemini-page-state-missing'],
    [{ path: '/u/1/app' }, 'RECIPE_DOM_FALLBACK_PENDING', 'gemini-account-mismatch'],
    [{ page: { ...state, eptZe: '/u/1/_/BardChatUi/' } }, 'RECIPE_DOM_FALLBACK_PENDING', 'gemini-account-mismatch'],
    [{ path: '/u/2/app', page: { ...state, eptZe: '/u/1/_/BardChatUi/' } }, 'RECIPE_DOM_FALLBACK_PENDING', 'gemini-account-mismatch'],
    [{ page: { ...state, eptZe: '/_/OtherUi/' } }, 'RECIPE_DOM_FALLBACK_PENDING', 'gemini-account-mismatch']
  ]) {
    const { result, requests } = await open(options).invoke(SLUG);
    assert.deepEqual([result.code, result.reason, requests.length], [code, reason, 0]);
  }
  for (const tier of ['T1a', 'T1b']) {
    const { result, requests } = await open().run(SLUG, { account: '1' }, { tier });
    assert.deepEqual([result.code, requests.length], ['RECIPE_SCHEMA_INVALID', 0]);
  }
});

test('Gemini reads an account with unaccepted terms only when the page serves it', async () => {
  for (const [lYMXHb, status, reason] of [[true, 1040, undefined], [false, 1040, 'gemini-account-restricted'],
    [undefined, 1040, 'gemini-account-restricted'], [true, 1060, 'gemini-account-restricted']]) {
    const { result } = await open({ page: { ...state, lYMXHb }, reply: answered(answer({ status })) }).invoke(SLUG);
    assert.deepEqual([result.success, result.reason, result.data?.models.length], [!reason, reason, reason ? undefined : MODELS.length]);
  }
});

test('Gemini refuses an answer that is not a model list of this account', async () => {
  const refused = 'gemini-models-refused';
  const missing = 'gemini-models-missing';
  for (const [reply, reason] of [
    // A session that ended still gets a visitor's list.
    [answered(answer({ status: 1016 })), 'gemini-signed-out'],
    [answered(answer({ status: 1060 })), 'gemini-account-restricted'],
    [{ status: 400, text: ")]}'\n\n" }, 'gemini-reload-page'],
    [{ status: 403, text: ")]}'\n\n" }, 'gemini-signed-out'],
    [frames(['wrb.fr', 'otAQ7b', null, null, null, [7], 'generic']), 'gemini-signed-out'],
    [frames(['wrb.fr', 'otAQ7b', null, null, null, [13], 'generic']), refused],
    [frames(['wrb.fr', 'xXxXxX', JSON.stringify(answer()), null, null, null, 'generic']), refused],
    [frames(['er', 'otAQ7b', JSON.stringify(answer()), null, null, 500]), refused],
    [frames(['wrb.fr', 'otAQ7b', '[[', null, null, null, 'generic']), refused],
    [answered({ 15: MODELS.map(modelRow) }), refused],
    [answered(answer({ models: null })), missing],
    [answered(answer({ models: [] })), missing],
    [answered(answer({ models: [modelRow(MODELS[0]), modelRow(['', 'Nameless', '', 1])] })), missing],
    [answered(answer({ models: [modelRow(['f6f6f6f6f6f6f6f6', null, '', 1])] })), missing],
    [answered(answer({ models: [null] })), missing]
  ]) {
    const { result } = await open({ reply }).invoke(SLUG);
    assert.equal(result.success, false);
    assert.equal(result.reason, reason);
    assert.equal(result.code, reason === 'gemini-signed-out' ? 'RECIPE_LOGGED_OUT' : 'RECIPE_DOM_FALLBACK_PENDING');
    assert.equal(result.data, undefined);
  }
});
