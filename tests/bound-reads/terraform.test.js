'use strict';

const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');
const { createBoundReadPage } = require('../helpers/bound-read-harness.js');

const SLUG = 'terraform.get_plan_json_output';
const origin = 'https://app.terraform.io';
const args = { plan_id: 'plan-8F5JFydVYAmtTjET' };
const planUrl = origin + '/api/v2/plans/plan-8F5JFydVYAmtTjET/json-output-redacted';
const download = 'https://archivist.terraform.io/v1/object/dmF1bHQ6djE6fixture';
const secret = 'fixture-unredacted-value';
const hidden = '(sensitive value)';

// The layout follows internal/cloud/testdata/plan-json-*/plan-redacted.json and the jsonformat.Plan,
// jsonplan.ResourceChange and jsonplan.ActionInvocation types in hashicorp/terraform.
const resource = change => ({ address: 'aws_db_instance.main', mode: 'managed', type: 'aws_db_instance', name: 'main',
  provider_name: 'registry.terraform.io/hashicorp/aws', change: { after_unknown: {}, ...change } });
const update = value => resource({ actions: ['update'],
  before: { id: 'db-1', port: 5432, password: value, token: null, users: [{ name: 'app', key: value }], tags: { env: 'dev' } },
  after: { id: 'db-1', port: 5433, password: value, token: null, users: [{ name: 'app', key: value }], tags: value },
  before_sensitive: { password: true, token: true, users: [{ key: true }], tags: {} },
  after_sensitive: { password: true, token: true, users: [{ key: true }], tags: true } });
const create = { ...resource({ actions: ['create'], before: null, after: { triggers: null }, after_unknown: { id: true },
  before_sensitive: false, after_sensitive: {} }), address: 'module.jobs.null_resource.foo["a"]', module_address: 'module.jobs', index: 'a' };
const drift = value => resource({ actions: ['delete'], before: { password: value }, after: null, before_sensitive: { password: true }, after_sensitive: false });
const invocation = value => ({ address: 'action.aws_lambda_invoke.notify', type: 'aws_lambda_invoke', name: 'notify',
  config_values: { function_name: 'notify', payload: value }, config_sensitive: { payload: true } });
const output = (value, mask) => ({ actions: ['update'], before: value, after: value, after_unknown: false, before_sensitive: mask, after_sensitive: mask });
const parts = value => ({
  plan_format_version: '1.2',
  resource_changes: [create, update(value)],
  resource_drift: [drift(value)],
  relevant_attributes: [{ resource: 'aws_db_instance.main', attribute: ['users', 0, 'name'] }],
  deferred_changes: [{ reason: 'provider_config_unknown', resource_change: update(value) }],
  action_invocations: [invocation(value)],
  output_changes: { password: output(value, true), url: output('https://fixture.example', false) }
});
const plan = { ...parts(secret), provider_format_version: '1.0',
  provider_schemas: { 'registry.terraform.io/hashicorp/aws': { resource_schemas: { aws_db_instance: { version: 2 } } } } };

const pageFor = (fixture, isolatedGlobals) => createBoundReadPage({ app: 'terraform', url: origin + '/app/fixture-org/workspaces/api/runs/run-1',
  secrets: [secret, download], respond: () => fixture, isolatedGlobals });

test('Terraform plan output is the redacted plan that the run page reads', async () => {
  // Terraform may answer with the file itself or redirect to a temporary download address. That host answers with
  // Access-Control-Allow-Origin: *, which Chrome refuses after a request with credentials 'include'. 'include' would
  // also send it the cookies of .terraform.io. The scripted page does not apply CORS, so the mode is asserted here.
  for (const fixture of [{ json: plan }, { json: plan, finalUrl: download, redirected: true }]) {
    const { result, requests } = await pageFor(fixture).checkGuards(SLUG, args);
    assert.equal(result.status, 200);
    assert.deepEqual(result.data, parts(hidden));
    assert.equal(requests.length, 1);
    const [{ source, method, url, headers, body, credentials, redirect }] = requests;
    assert.deepEqual({ source, method, url, headers, body, credentials, redirect }, { source: 'page', method: 'GET', url: planUrl,
      headers: { Accept: 'application/json' }, body: null, credentials: 'same-origin', redirect: 'follow' });
  }
});

test('Terraform plan output without changes is complete and empty', async () => {
  const { result } = await pageFor({ json: { plan_format_version: '1.2', provider_format_version: '1.0' } }).invoke(SLUG, args);
  assert.deepEqual(result.data, { plan_format_version: '1.2', resource_changes: [], resource_drift: [],
    relevant_attributes: [], deferred_changes: [], action_invocations: [], output_changes: {} });
});

test('Terraform plan output names the reason when there is no plan to return', async () => {
  const pending = 'RECIPE_DOM_FALLBACK_PENDING';
  const error = title => ({ errors: [{ status: '404', title }] });
  const cases = [
    [{ status: 401, json: error('unauthorized') }, 'RECIPE_LOGGED_OUT'],
    [{ status: 403, json: error('forbidden') }, 'RECIPE_FORBIDDEN'],
    [{ status: 204 }, pending, 'terraform-plan-not-finished'],
    [{ status: 404, json: error('not found') }, pending, 'terraform-plan-not-found'],
    [{ status: 410 }, pending, 'terraform-plan-not-found'],
    [{ status: 404, finalUrl: download, redirected: true }, pending, 'terraform-plan-not-found'],
    [{ status: 422, json: error('unsupported version') }, pending, 'terraform-plan-version-unsupported'],
    ...['https://storage.example/v1/object/x', 'https://other.terraform.io/v1/object/x', 'https://archivist.terraform.io/v1/other/x', origin + '/session']
      .map(finalUrl => [{ json: plan, finalUrl, redirected: true }, pending, 'terraform-plan-download-moved']),
    ...[error('not found'), [], null, { ...plan, plan_format_version: '2.0' }, { ...plan, plan_format_version: undefined },
      { ...plan, resource_changes: {} }, { ...plan, resource_changes: [{ address: 'a.b' }] },
      { ...plan, resource_drift: [{ change: create.change }] }, { ...plan, output_changes: { url: {} } }, { ...plan, relevant_attributes: {} }]
      .map(json => [{ json }, pending, 'terraform-plan-json-shape'])
  ];
  for (const [fixture, code, reason] of cases) {
    const { result } = await pageFor(fixture).invoke(SLUG, args);
    assert.equal(result.success, false, JSON.stringify(fixture));
    assert.equal(result.code, code, JSON.stringify(fixture));
    if (reason) assert.equal(result.reason, reason, JSON.stringify(fixture));
    assert.equal(result.data, undefined);
  }
});

test('Terraform plan output refuses anything that is not a plan ID before it sends a request', async () => {
  for (const planId of ['', 'run-8F5JFydVYAmtTjET', 'plan-', 'plan-a/../../account', 'plan-a?x=1', ' plan-a', 'plan-' + 'a'.repeat(65)]) {
    const { result, requests } = await pageFor().invoke(SLUG, { plan_id: planId });
    assert.equal(result.code, 'RECIPE_SCHEMA_INVALID', planId);
    assert.deepEqual(requests, []);
  }
});

test('Terraform plan output drops large provider schemas and refuses a plan that is itself too large', async () => {
  const limits = new Set();
  const schemas = await pageFor({ json: { ...plan, provider_schemas: { aws: 'x'.repeat(5 * 1024 * 1024) } } },
    { setTimeout: (callback, delay) => { limits.add(delay); return setTimeout(callback, delay); } }).invoke(SLUG, args);
  assert.deepEqual(schemas.result.data, parts(hidden));
  // One provider can take 17 MB, which needs more than the default 15 seconds on a slow connection. The caller gets
  // RECIPE_TIMEOUT only if the page gives up well before the MCP server stops waiting for the answer.
  assert.deepEqual([...limits], [25000]);
  const mcp = readFileSync(path.join(__dirname, '../../mcp/src/tools/capabilities.ts'), 'utf8');
  const patience = Number(/CAPABILITY_INVOKE_TIMEOUT_MS = ([\d_]+);/.exec(mcp)[1].replaceAll('_', ''));
  assert.ok(patience - 25000 >= 5000, 'the MCP server waits ' + patience + ' ms');
  // The limit counts bytes. This output has 1.5 million characters and takes 4.5 MB.
  const large = await pageFor({ json: { ...plan, output_changes: { name: output('\u8a08'.repeat(750000), false) } } }).invoke(SLUG, args);
  assert.equal(large.result.code, 'RECIPE_RESPONSE_TOO_LARGE');
});
