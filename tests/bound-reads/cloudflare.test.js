'use strict';

const assert = require('node:assert/strict');
const { test } = require('node:test');
const { createBoundReadPage } = require('../helpers/bound-read-harness.js');

const origin = 'https://dash.cloudflare.com';
const zone = '9f1839b6152d298aca64c4e906b6d074';
const custom = '2f2feab2026849078ba485f918791bdc';
const rulesets = origin + '/api/v4/zones/' + zone + '/rulesets';
const GRAPHQL = 'cloudflare.graphql_query';
const RULES = 'cloudflare.list_firewall_rules';
const zoneArgs = { zone_id: zone };

const atok = '1766880000-fixture/atok+value==';
// The markup that open-source clients of the dashboard read: an inline script with a JSON object.
const bootstrap = 'window.bootstrap = {"atok":"' + atok.replace('/', '\\/') + '","locale":"en-US","data":{}};';
const pageFor = (respond, options) => createBoundReadPage({ app: 'cloudflare',
  url: origin + '/023e105f4ecef8ad9ca31a8372d0c353/example.test/security/waf', scripts: ['var other = 1;', bootstrap],
  secrets: [atok, atok.replace('/', '\\/')], respond, ...options });

const envelope = (result, more) => ({ json: { result, success: true, errors: [], messages: [], ...more } });
const listed = (id, kind, phase) => ({ id, name: 'default', description: '', kind, phase, version: '3', last_updated: '2026-03-18T18:30:08Z' });
const managed = listed('4814384a9e5d4991b9815dcfc25d2f1f', 'managed', 'http_request_firewall_managed');
const otherCustom = listed('70339d97bdb34195bbf054b1ebe81f76', 'custom', 'http_request_firewall_custom');
const rateLimits = listed('1fc3b9ab7cbf4df4bd8a62d7dbf4e4a5', 'zone', 'http_ratelimit');
const entry = listed(custom, 'zone', 'http_request_firewall_custom');
const rule = (id, action, enabled, more) => ({ id, ref: id, version: '1', action, enabled, expression: 'ip.src.country eq "GB"',
  last_updated: '2026-03-17T15:42:37Z', ...more });
const rules = [
  rule('a1', 'skip', true, { description: 'Office', action_parameters: { ruleset: 'current' }, logging: { enabled: true } }),
  rule('b2', 'block', false, { expression: 'cf.waf.score lt 20' })
];
const zoneFixture = (list, one = { ...entry, rules }) => ({ url }) => url === rulesets ? envelope(list)
  : url === rulesets + '/' + custom ? envelope(one) : undefined;

async function refuses(respond, slug, args, expected, sent, options) {
  const { result, requests } = await pageFor(respond, options).invoke(slug, args);
  assert.equal(result.success, false);
  assert.deepEqual([result.code, result.reason], expected);
  assert.equal(result.data, undefined);
  assert.equal(requests.length, sent, expected[1]);
}

test('graphql_query sends the caller\'s query with the value of the open page', async () => {
  const query = 'query Traffic($zoneTag: string) { viewer { zones(filter: { zoneTag: $zoneTag }) { httpRequests1dGroups(limit: 1) { sum { requests } } } } }';
  const variables = { zoneTag: zone };
  const data = { viewer: { zones: [{ httpRequests1dGroups: [{ sum: { requests: 12 } }] }] } };
  const page = pageFor(() => ({ json: { data, errors: null, internal: 'unreturned' } }));
  const { result, requests } = await page.checkGuards(GRAPHQL, { query, variables });
  assert.deepEqual(result, { success: true, status: 200, data: { data, errors: null }, tier: 'T1b' });
  assert.deepEqual(requests, [{ source: 'page', url: origin + '/api/v4/graphql', method: 'POST',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json', 'x-atok': atok },
    body: JSON.stringify({ query, variables }), credentials: 'include', mode: 'same-origin', redirect: 'manual' }]);

  const plain = await page.invoke(GRAPHQL, { query });
  assert.equal(plain.requests[0].body, JSON.stringify({ query }));
});

test('graphql_query returns the errors that Cloudflare sends with status 200', async () => {
  const errors = [{ message: 'cannot request data older than 2678400s', path: ['viewer', 'zones', '0', 'firewallEventsAdaptiveGroups'],
    extensions: { timestamp: '2026-12-09T21:27:19Z' } }];
  const { result } = await pageFor(() => ({ json: { data: null, errors } })).invoke(GRAPHQL, { query: '{ viewer { zones { zoneTag } } }' });
  assert.deepEqual(result.data, { data: null, errors });
  const partial = await pageFor(() => ({ json: { data: { viewer: {} }, errors: [] } })).invoke(GRAPHQL, { query: '{ viewer { cost } }' });
  assert.deepEqual(partial.result.data, { data: { viewer: {} }, errors: null });

  for (const json of [{}, [], null, { data: null, errors: null }, { data: null, errors: [] }, { data: 'text', errors: null },
    { success: false, errors: [{ code: 10000, message: 'Authentication error' }], result: null }]) {
    await refuses(() => ({ json }), GRAPHQL, { query: '{ viewer { cost } }' },
      ['RECIPE_DOM_FALLBACK_PENDING', 'cloudflare-graphql-shape-mismatch'], 1);
  }
});

test('graphql_query sends nothing but queries', async () => {
  const read = '{ viewer { cost } }';
  const refused = ['', ' \n', '# only a comment', 'mutation { change }', 'mutation Change { change }', 'subscription { change }',
    read + '\nmutation Change { change }', read + ' mutation{ change }', read + 'mutation Change { change }',
    '# """\nmutation { change }\n# """', '# "\nmutation { change } #"', '{ a(b: "\\\\") }mutation { change } #"',
    '{ a(b: """ \\""" """) }mutation { change } query { a(b: """ """) }', '{ a(b: "") }mutation { change } query { a(b: "") }',
    read + '"\nmutation { change } "', read + '#\rmutation { change }', '\uFEFFmutation { change }',
    // Neither character ends a GraphQL comment, so the quotes after it open no string.
    ...['\u2028', '\u2029'].map(mark => read + '# ' + mark + '"""\nmutation { change }\n# """')];
  for (const query of refused) {
    await refuses(() => undefined, GRAPHQL, { query }, ['RECIPE_SCHEMA_INVALID', 'cloudflare-graphql-query-only'], 0);
  }
  const page = pageFor(() => ({ json: { data: { viewer: {} }, errors: null } }));
  for (const query of [read, '# no mutation here\n' + read, '{ a(b: "/mutation") }', '{ a(b: "\\"mutation") }',
    '{ a(b: """ "mutation" \\""" mutation """) }', '{ __schema { mutationType { name } } }']) {
    const { result, requests } = await page.invoke(GRAPHQL, { query });
    assert.equal(result.success, true, query);
    assert.equal(JSON.parse(requests[0].body).query, query);
  }
});

test('list_firewall_rules reads the zone\'s own ruleset for custom rules', async () => {
  const page = pageFor(zoneFixture([managed, otherCustom, rateLimits, entry]));
  const { result, requests } = await page.checkGuards(RULES, zoneArgs);
  assert.deepEqual(result, { success: true, status: 200, tier: 'T1b', data: { rules: [
    { id: 'a1', description: 'Office', action: 'skip', priority: null, paused: false, expression: 'ip.src.country eq "GB"' },
    { id: 'b2', description: '', action: 'block', priority: null, paused: true, expression: 'cf.waf.score lt 20' }
  ] } });
  assert.deepEqual(requests, [rulesets, rulesets + '/' + custom].map(url => ({ source: 'page', url, method: 'GET',
    headers: { Accept: 'application/json', 'x-atok': atok }, body: null, credentials: 'include', mode: 'same-origin', redirect: 'manual' })));
});

test('list_firewall_rules shows a rule without the enabled key as active', async () => {
  // The answer for this phase at https://developers.cloudflare.com/ruleset-engine/rulesets-api/create/ has only these keys.
  const documented = { id: 'c3', version: '1', action: 'log', expression: 'cf.zone.name eq "example.com"', last_updated: '2025-03-17T15:42:37.917815Z' };
  const { result } = await pageFor(zoneFixture([entry], { ...entry, rules: [documented, rules[1]] })).invoke(RULES, zoneArgs);
  assert.deepEqual(result.data.rules.map(({ id, paused }) => [id, paused]), [['c3', false], ['b2', true]]);
});

test('list_firewall_rules reports an empty list only after every page of rulesets', async () => {
  const none = await pageFor(zoneFixture([managed, otherCustom, rateLimits])).invoke(RULES, zoneArgs);
  assert.deepEqual([none.result.data, none.requests.length], [{ rules: [] }, 1]);
  // Cloudflare's Terraform provider had to handle a ruleset without the key: commit 2b469f8871afd72647e99a2a07cdf100ff1a91a7.
  for (const one of [entry, { ...entry, rules: [] }]) {
    const empty = await pageFor(zoneFixture([entry], one)).invoke(RULES, zoneArgs);
    assert.deepEqual([empty.result.data, empty.requests.length], [{ rules: [] }, 2]);
  }

  const paged = last => ({ url }) => url === rulesets ? envelope([managed], { result_info: { cursors: { after: 'next/1' } } })
    : url === rulesets + '?cursor=next%2F1' ? envelope(last) : envelope({ ...entry, rules });
  const second = await pageFor(paged([entry])).invoke(RULES, zoneArgs);
  assert.deepEqual([second.result.data.rules.length, second.requests.length], [2, 3]);
  const missing = await pageFor(paged([])).invoke(RULES, zoneArgs);
  assert.deepEqual([missing.result.data, missing.requests.length], [{ rules: [] }, 2]);
  await refuses(() => envelope([managed], { result_info: { cursors: { after: 'again' } } }), RULES, zoneArgs,
    ['RECIPE_DOM_FALLBACK_PENDING', 'cloudflare-rulesets-incomplete'], 10);
});

test('list_firewall_rules refuses another ruleset, an error envelope and a malformed rule', async () => {
  const shape = ['RECIPE_DOM_FALLBACK_PENDING', 'cloudflare-result-shape-mismatch'];
  for (const one of [null, { ...entry, id: managed.id, rules }, { ...entry, phase: managed.phase, rules }, { ...entry, rules: null },
    ...['id', 'action', 'expression'].map(name => ({ ...entry, rules: [rules[0], { ...rules[1], [name]: undefined }] })),
    ...[null, 'false', 0].map(enabled => ({ ...entry, rules: [rules[0], { ...rules[1], enabled }] }))]) {
    await refuses(zoneFixture([entry], one), RULES, zoneArgs, shape, 2);
  }
  await refuses(() => envelope({}), RULES, zoneArgs, shape, 1);
  for (const json of [[], { result: [entry] }, { success: false, errors: [{ code: 10000, message: 'Authentication error' }], result: [entry] }]) {
    await refuses(() => ({ json }), RULES, zoneArgs, ['RECIPE_DOM_FALLBACK_PENDING', 'cloudflare-envelope-shape-mismatch'], 1);
  }
  for (const zone_id of ['', 'example.test', zone + '0', zone.slice(1), '../' + zone.slice(3)]) {
    await refuses(() => undefined, RULES, { zone_id }, ['RECIPE_SCHEMA_INVALID', 'cloudflare-zone-id-invalid'], 0);
  }
});

test('a missing zone does not retire list_firewall_rules', async () => {
  for (const status of [404, 410]) {
    const missing = ['RECIPE_HTTP_NOT_FOUND', 'cloudflare-zone-rules-not-found'];
    await refuses(() => ({ status }), RULES, zoneArgs, missing, 1);
    await refuses(({ url }) => url === rulesets ? envelope([entry]) : { status }, RULES, zoneArgs, missing, 2);
  }
});

test('a signed-out page sends nothing', async () => {
  const signedOut = ['RECIPE_LOGGED_OUT', 'cloudflare-signed-out'];
  const cases = [{ scripts: [] }, { scripts: ['window.bootstrap = {"atok":"","locale":"en-US"};'] },
    { scripts: ['window.bootstrap = {"atok":"line\\nbreak"};'] }, { url: origin + '/login?redirect_uri=%2F' }, { url: origin + '/sign-up' }];
  for (const [slug, args] of [[GRAPHQL, { query: '{ viewer { cost } }' }], [RULES, zoneArgs]]) {
    for (const options of cases) await refuses(() => undefined, slug, args, signedOut, 0, options);
  }
});
