'use strict';

const assert = require('node:assert/strict');
const { test } = require('node:test');
const { createBoundReadPage } = require('../helpers/bound-read-harness.js');

const slug = 'datadog.get_trace';
const origin = 'https://app.datadoghq.com';
const route = origin + '/api/v1/trace/';
// The documented example trace and its lower 64 bits in decimal.
const documentedHex = '0000000000000000abc1230000000000';
const documentedId = '12376211733897805824';

// Field names follow a captured v1 response: github.com/upamune/jigsaw testdata/complex/trace.json.
const span = (id, parent, children, traceId = documentedId) => ({
  org_id: 0, trace_id: traceId, span_id: id, parent_id: parent, start: 1716800000.25, end: 1716800000.75, duration: 0.5,
  type: 'web', service: 'fixture-store', name: 'web.request', resource: 'GET /fixture', host_id: 0, env: 'fixture',
  meta: { 'http.method': 'GET' }, metrics: { 'http.status_code': 200 }, children_ids: children
});
const answer = (traceId = documentedId) => ({
  trace: { root_id: '101', spans: { 101: span('101', '0', ['102'], traceId), 102: span('102', '101', [], traceId) } },
  orphaned: [span('201', '999', [], traceId)], is_truncated: false
});

const page = createBoundReadPage({ app: 'datadog', url: origin + '/apm/trace/' + documentedHex,
  respond: ({ url }) => ({ json: answer(url.slice(route.length)) }) });
const read = fixture => page.invoke(slug, { trace_id: documentedHex }, { respond: () => fixture });

test('a trace read sends one request and returns the spans, the orphaned spans and the truncation flag', async () => {
  const { result, requests } = await page.checkGuards(slug, { trace_id: documentedHex });
  assert.deepEqual(result, { success: true, status: 200, finalUrl: route + documentedId, data: answer(), tier: 'T1b' });
  assert.deepEqual(requests, [{ source: 'page', url: route + documentedId, method: 'GET', headers: { Accept: 'application/json' },
    body: null, credentials: 'include', mode: 'same-origin', redirect: 'manual' }]);

  const extra = await read({ json: { ...answer(), is_truncated: true, internal: 'unreturned' } });
  assert.deepEqual(extra.result.data, { ...answer(), is_truncated: true });
  const { trace } = answer();
  assert.deepEqual((await read({ json: { trace, orphaned: null } })).result.data, { trace, orphaned: [], is_truncated: false });
  const orphansOnly = { ...answer(), trace: { root_id: '', spans: {} } };
  assert.deepEqual((await read({ json: orphansOnly })).result.data, orphansOnly);
});

test('every documented ID form reaches the route as a 64-bit decimal', async () => {
  const upperHalf = '66f0c1de00000000';
  for (const [id, sent] of [
    [documentedId, documentedId],
    ['abc1230000000000', documentedId],
    [upperHalf + 'abc1230000000000', documentedId],
    [(upperHalf + 'abc1230000000000').toUpperCase(), documentedId],
    [BigInt('0x' + upperHalf + 'abc1230000000000').toString(), documentedId],
    ['18446744073709551615', '18446744073709551615'],
    ['1234567890123456', '1234567890123456'],
    ['000000000000000f', '15']
  ]) {
    const { result, requests } = await page.invoke(slug, { trace_id: id });
    assert.equal(result.success, true, id + ': ' + JSON.stringify(result));
    assert.deepEqual(requests.map(request => request.url), [route + sent], id);
  }
  for (const id of ['fixture', '12376211-7338-9780-5824-000000000000', '1/../../v1/monitor', ' 15', '0x0f', '0', '0'.repeat(32),
    'a'.repeat(33), '1'.repeat(40), 'a'.repeat(16) + '0'.repeat(16)]) {
    const { result, requests } = await page.invoke(slug, { trace_id: id });
    assert.equal(result.code, 'RECIPE_SCHEMA_INVALID', id);
    assert.equal(result.reason, 'invalid-datadog-trace-id', id);
    assert.deepEqual(requests, [], id);
  }
});

test('HTTP failures keep their meaning and a missing trace does not retire the read', async () => {
  const unauthorized = { errors: ['Unauthorized'] };
  for (const [fixture, code] of [
    [{ status: 401, json: unauthorized }, 'RECIPE_LOGGED_OUT'],
    [{ type: 'opaqueredirect' }, 'RECIPE_LOGGED_OUT'],
    [{ status: 403, json: { errors: ['Forbidden'] } }, 'RECIPE_FORBIDDEN'],
    [{ status: 429, json: { errors: ['Rate limited'] }, headers: { 'Retry-After': '7' } }, 'RECIPE_RATE_LIMITED'],
    [{ status: 404, json: { errors: ['Not found'] } }, 'RECIPE_HTTP_NOT_FOUND'],
    [{ status: 410, json: { errors: ['Gone'] } }, 'RECIPE_HTTP_NOT_FOUND'],
    [{ json: { ...answer(), padding: 'x'.repeat(4 * 1024 * 1024) } }, 'RECIPE_RESPONSE_TOO_LARGE']
  ]) {
    const { result } = await read(fixture);
    assert.equal(result.success, false);
    assert.equal(result.code, code, JSON.stringify(result));
    assert.equal(result.data, undefined);
    if (code === 'RECIPE_HTTP_NOT_FOUND') assert.equal(result.reason, 'datadog-trace-not-found');
    if (code === 'RECIPE_RATE_LIMITED') assert.equal(result.retryAfterMs, 7000);
  }
  // A request that never gets an answer is a network failure, not a malformed answer.
  const offline = await page.invoke(slug, { trace_id: documentedHex }, { respond: () => undefined, allowUnexpected: true });
  assert.equal(offline.result.success, false);
  assert.equal(offline.result.code, 'RECIPE_NETWORK_ERROR', JSON.stringify(offline.result));
});

test('an answer for another trace, an error envelope or a malformed body is refused', async () => {
  const mixed = answer();
  mixed.trace.spans[102].trace_id = '15';
  for (const [json, reason] of [
    [answer('15'), 'datadog-trace-id-mismatch'],
    [mixed, 'datadog-trace-id-mismatch'],
    [{ ...answer(), trace: { root_id: '101', spans: { 101: null } } }, 'datadog-trace-id-mismatch'],
    [{ ...answer(), orphaned: [span('201', '999', [], '15')] }, 'datadog-trace-id-mismatch'],
    [{ ...answer(), trace: { root_id: '', spans: {} }, orphaned: [span('201', '999', [], '15')] }, 'datadog-trace-id-mismatch'],
    [{ ...answer(), orphaned: [null] }, 'datadog-trace-id-mismatch'],
    [{ errors: ['Fixture failure'] }, 'datadog-response-shape-mismatch'],
    [{ ...answer(), errors: ['Fixture failure'] }, 'datadog-response-shape-mismatch'],
    [{ ...answer(), error: 'Fixture failure' }, 'datadog-response-shape-mismatch'],
    [[], 'datadog-response-shape-mismatch'],
    [{ ...answer(), trace: null }, 'datadog-response-shape-mismatch'],
    [{ ...answer(), trace: { root_id: '101', spans: [span('101', '0', [])] } }, 'datadog-response-shape-mismatch'],
    [{ ...answer(), orphaned: { 201: span('201', '999', []) } }, 'datadog-response-shape-mismatch'],
    [{ ...answer(), orphaned: 'fixture' }, 'datadog-response-shape-mismatch'],
    [{ trace: { root_id: '', spans: {} }, orphaned: [], is_truncated: false }, 'datadog-response-shape-mismatch']
  ]) {
    const { result } = await read({ json });
    assert.equal(result.code, 'RECIPE_DOM_FALLBACK_PENDING', JSON.stringify(json).slice(0, 80));
    assert.equal(result.reason, reason, JSON.stringify(json).slice(0, 80));
    assert.equal(result.data, undefined);
  }
  const moved = await read({ json: answer(), finalUrl: route + '15' });
  assert.equal(moved.result.reason, 'datadog-response-shape-mismatch');
});
