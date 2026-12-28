#!/usr/bin/env node

import { readFileSync, readdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { isDeepStrictEqual } from 'node:util';
import { runInThisContext } from 'node:vm';

const root = new URL('../', import.meta.url);
const require = createRequire(import.meta.url);
const supportedHeaderNames = new Map([
  ['accept', 'Accept'], ['content-type', 'Content-Type'], ['x-requested-with', 'X-Requested-With'], ['x-spiferack', 'x-spiferack']
]);
const csrfSources = {
  'leetcode-cookie': { from: 'cookie', selector: 'csrftoken', header: 'x-csrftoken' },
  'redfin-cookie': { from: 'cookie', selector: 'RF_AUTH', header: 'x-rf-secure' },
  'retool-cookie': { from: 'cookie', selector: 'xsrfToken', header: 'X-Xsrf-Token' }
};
const amplitudeOrganization = 'fixture-org_42';
const storageReadTransports = {
  hack2hire: {
    origin: 'https://www.hack2hire.com',
    targetOrigin: 'https://api.hack2hire.com',
    authStrategy: 'none',
    credentials: 'omit',
    authNeed: {
      kind: 'bearer', source: 'storage', storage: 'localStorage', tokenKey: 'ALGRO_TOKEN',
      parseJson: true, header: 'Authorization', prefix: 'Bearer ',
      extraHeaders: [{ header: 'x-user-id', storageKey: 'USER_ID', parseJson: true }]
    }
  },
  todoist: {
    origin: 'https://app.todoist.com',
    targetOrigin: 'https://app.todoist.com',
    authStrategy: 'same-origin-cookie',
    authNeed: {
      kind: 'bearer', source: 'storage', storage: 'localStorage', tokenKey: 'User', tokenField: 'token',
      parseJson: true, header: 'Authorization', prefix: 'Bearer '
    }
  }
};
const graphqlTransports = new Map([
  ['coinbase', {
    origin: 'https://www.coinbase.com', endpoint: '/graphql/query', namedPayload: true,
    legacyExtract: '@', responseDecoder: 'coinbase-graphql',
    header: {
      Accept: 'application/json', 'Content-Type': 'application/json', 'CB-CLIENT': 'CoinbaseWeb',
      'cb-version': '2021-01-11', 'X-CB-Platform': 'web', 'X-CB-Project-Name': 'consumer'
    }
  }],
  ['amplitude', { origin: 'https://app.amplitude.com', endpoint: '/t/graphql/org/{{context_id}}', scopedOrg: true }],
  ['leetcode', { origin: 'https://leetcode.com', endpoint: '/graphql/', csrf: 'leetcode-cookie' }],
  ['meticulous', { origin: 'https://app.meticulous.ai', endpoint: '/api/graphql' }],
  ['medium', { origin: 'https://medium.com', endpoint: '/_/graphql', singleElementBatch: true }],
  ['dominos', { origin: 'https://www.dominos.com', endpoint: '/api/web-bff/graphql', dominosRead: true }],
  ['newrelic', {
    origin: 'https://one.newrelic.com', endpoint: '/graphql', namedPayload: true,
    header: {
      Accept: 'application/json', 'Content-Type': 'application/json; charset=utf-8',
      'newrelic-requesting-services': 'platform|nr1-ui', 'X-Requested-With': 'XMLHttpRequest'
    }
  }]
]);
const credentialKey = /(?:token|authorization|cookie|session|secret|password|(?:api|access|private)[_-]?key|signature)/i;
const cursorKeys = new Set(['nextpagetoken', 'pagetoken', 'page-token', 'cursor', 'next_cursor']);
const bootstrapFixtures = new Map([
  ['https://chatgpt.com/api/auth/session', { accessToken: 'fixture-token' }],
  ['https://claude.ai/api/organizations', [{ uuid: 'fixture-organization' }]]
]);
const posthogContextFixtures = new Map([
  ['posthog-project', '7416293'],
  ['posthog-organization', '876cfe32-8a80-4f42-9580-2073cb4443f7'],
  ['posthog-account-organization', '876cfe32-8a80-4f42-9580-2073cb4443f7']
]);
const atlasContextOrigin = 'https://cloud.mongodb.com';
const atlasContextAccept = 'text/html,application/xhtml+xml';
const atlasContextFixtures = new Map([
  ['mongodb-project', '5a0a1e7e0f2912c554080adc'],
  ['mongodb-organization', '6a0a1e7e0f2912c554080adc']
]);
const atlasContextFixture = '<script>var PARAMS = ' + JSON.stringify({
  currentGroup: { id: atlasContextFixtures.get('mongodb-project') },
  currentOrganization: { id: atlasContextFixtures.get('mongodb-organization') },
  appUser: { id: 'fixture-user', firstName: 'Fixture', lastName: 'Atlas' }
}) + ';</script>';
const dashboardFixtures = new Map([
  ['calendly', {
    origin: 'https://calendly.com',
    bootstrapUrl: 'https://calendly.com/',
    accept: 'text/html',
    bootstrapHtml: '<meta name="csrf-token" content="fixture-calendly-csrf">',
    headers: { Accept: 'application/json', 'X-CSRF-Token': 'fixture-calendly-csrf', 'X-Requested-With': 'XMLHttpRequest' }
  }],
  ['stripe', {
    origin: 'https://dashboard.stripe.com',
    page: '/acct_FixtureMerchant/test/payments',
    accept: 'text/html,application/json',
    document: {
      session_api_key: 'fixture-stripe-session', csrf_token: 'fixture-stripe-csrf',
      merchant: { id: 'acct_FixtureMerchant' }, STRIPE_VERSION: '2025-06-30.basil'
    },
    headers: {
      Accept: 'application/json', Authorization: 'Bearer fixture-stripe-session',
      'Content-Type': 'application/x-www-form-urlencoded', 'X-Requested-With': 'XMLHttpRequest',
      'Stripe-Account': 'acct_FixtureMerchant', 'Stripe-Livemode': 'false', 'Stripe-Version': '2025-06-30.basil',
      'x-stripe-csrf-token': 'fixture-stripe-csrf'
    }
  }],
  ['cloudflare', {
    origin: 'https://dash.cloudflare.com',
    page: '/0123456789abcdef0123456789abcdef/example.test',
    accept: 'text/html',
    document: { bootstrap: { atok: 'fixture-cloudflare-atok' } },
    headers: { Accept: 'application/json', 'x-atok': 'fixture-cloudflare-atok' }
  }],
  ['ynab', {
    origin: 'https://app.ynab.com',
    page: '/01234567-89ab-cdef-0123-456789abcdef/budget',
    endpoint: '/api/v2/user',
    accept: 'text/html,application/xhtml+xml,application/json',
    html: '<meta name="session-token" content="fixture-ynab-session"><script>YNAB_APP_VERSION = "1.2.3"</script>',
    headers: {
      Accept: 'application/json, text/javascript, */*; q=0.01',
      'X-Session-Token': 'fixture-ynab-session',
      'X-YNAB-Device-Id': '00000000-0000-4000-8000-000000000001',
      'X-YNAB-Device-OS': 'web',
      'X-Requested-With': 'XMLHttpRequest',
      'X-YNAB-Device-App-Version': '1.2.3'
    }
  }],
  ['tumblr', {
    origin: 'https://www.tumblr.com',
    page: '/dashboard',
    accept: 'text/html,application/json',
    scriptId: '___INITIAL_STATE___',
    document: { apiFetchStore: { API_TOKEN: 'fixture-tumblr-token' }, csrfToken: 'fixture-tumblr-csrf' },
    headers: {
      Accept: 'application/json;format=camelcase',
      Authorization: 'Bearer fixture-tumblr-token',
      'X-Version': 'redpop/3/0//redpop/'
    }
  }]
]);
const lucidContextAccept = 'text/html,application/json,text/plain,*/*';
const lucidContextFixtures = new Map([
  ['lucid-user', 'fixture-lucid-user'],
  ['lucid-account', 'fixture-lucid-account']
]);
const lucidContextFixture = '<script>' + JSON.stringify({
  userId: lucidContextFixtures.get('lucid-user'),
  accountId: lucidContextFixtures.get('lucid-account')
}) + '</script>';
class UnsupportedRead extends Error {}

runInThisContext(readFileSync(new URL('extension/lib/cfworker-json-schema.min.js', root), 'utf8'));
require('../extension/utils/capability-recipe-schema.js');
require('../extension/utils/capability-auth-strategies.js');
const { interpretRecipe } = require('../extension/utils/capability-interpreter.js');
const catalog = require('../extension/utils/capability-catalog.js');
require('../extension/utils/capability-bound-read.js');

function reject(reason) {
  throw new UnsupportedRead(reason);
}

function sampleParam(name, property, variant, slot) {
  if (typeof property !== 'object' || property === null) reject('unsupported-parameter');
  // An ID accepted as an integer or a string is sent as its string form either way.
  if (Array.isArray(property.type) && !property.enum
      && isDeepStrictEqual([...property.type].sort(), ['integer', 'string'])) {
    return sampleParam(name, { ...property, type: 'integer' }, variant, slot);
  }
  if (property.enum) {
    if (property.enum.length < 2) reject('unsupported-parameter');
    const sample = property.enum[variant];
    if (typeof sample !== 'string' && typeof sample !== 'number' && typeof sample !== 'boolean') {
      reject('unsupported-parameter');
    }
    return sample;
  }
  if (property.type === 'string' && !property.format && !property.pattern) {
    const sample = variant === 2 ? 'p/a &é% ' + name : 'probe-' + variant + '-' + name;
    if (property.maxLength && sample.length > property.maxLength) reject('unsupported-parameter');
    return sample.padEnd(property.minLength || sample.length, 'x');
  }
  if (property.type === 'integer' || property.type === 'number') {
    const low = property.minimum ?? 10;
    const high = property.maximum ?? low + 2000;
    if (low === high) reject('unsupported-parameter');
    return Math.min(high, low + variant + slot * 3);
  }
  if (property.type === 'boolean') return variant === 0;
  return reject('unsupported-parameter');
}

export function sampleReadArguments(params, { npmPackageName, circleciProjectSlug, redditPath, emptyAsMissing, dashboardRead,
  sampleStringArrays, sampleBooleanCombinations, alternateBooleans, repeatQuery, requiredEither, storageRead, responseDecoder, wikipediaRest } = {}) {
  const names = Object.keys(params.properties);
  const sample = variant => Object.fromEntries(names.map((name, slot) => {
    const property = params.properties[name];
    if (sampleStringArrays && property.type === 'array' && property.items?.type === 'string'
      && !property.enum && !property.uniqueItems && (property.minItems || 0) <= 1 && property.maxItems !== 0) {
      return [name, [sampleParam(name, property.items, variant, slot)]];
    }
    const index = variant === 2 && (property.type !== 'string' || property.enum) ? 0 : variant;
    if (wikipediaRest && name === 'date') return [name, ['2024/02/29', '2026/12/15', '2026/01/01'][index]];
    let value = sampleParam(name, property, index, slot);
    // Booleans in odd slots take the opposite probe, so two adjacent flags bind to distinct query keys.
    if (alternateBooleans && property.type === 'boolean' && slot % 2) value = !value;
    if (responseDecoder === 'retool-page' && name === 'page_uuid' && variant === 2) {
      value = 'p &é% page';
    } else if (responseDecoder === 'mastodon-status' && name === 'status_id') {
      value = '900719925474099' + String(7 + variant);
    } else if (dashboardRead === 'cloudflare' && ['zone_id', 'ruleset_id'].includes(name)) {
      value = (variant * 2 + slot + 1).toString(16).repeat(32);
    } else if (dashboardRead === 'stripe' && name.endsWith('_id')) {
      value = 'resource_' + variant + '_' + name;
    }
    return [name, value];
  }));
  const variants = [sample(0), sample(1)];
  const required = new Set(params.required || []);
  const requiredOnly = Object.fromEntries(Object.entries(variants[0]).filter(([name]) => required.has(name)));
  const minimal = requiredEither ? { ...requiredOnly, [requiredEither[0]]: variants[0][requiredEither[0]] } : requiredOnly;
  const alternate = (requiredEither || []).slice(1).map(name => ({ ...requiredOnly, [name]: variants[0][name] }));
  const escaped = sample(2);
  if (storageRead) {
    for (const name of names) {
      if (typeof escaped[name] === 'string') escaped[name] = escaped[name].replaceAll('/', '-');
    }
  }
  if (responseDecoder === 'mastodon-status') escaped.status_id = '  ' + escaped.status_id + '  ';
  if (npmPackageName) escaped[npmPackageName] = '@fixture/escaped &é% package';
  if (circleciProjectSlug) escaped.project_slug = 'gh/fixture/escaped &é% project';
  const empty = (emptyAsMissing || []).map(name => ({
    ...variants[0], [name]: params.properties[name]?.type === 'array' ? [] : ''
  }));
  const mixedBooleans = sampleBooleanCombinations ? names.filter(name => params.properties[name].type === 'boolean')
    .map(name => ({ ...variants[0], [name]: false })) : [];
  const repeated = (repeatQuery || []).map(name => ({ ...variants[0], [name]: [...variants[0][name], '', 'fixture &é/'] }));
  const prefixed = redditPath ? [{ ...variants[0],
    [redditPath]: '/' + (redditPath === 'subreddit' ? 'R' : 'U') + '/' + variants[0][redditPath] + '  ' }] : [];
  return [...variants, minimal, escaped, ...alternate, ...empty, ...mixedBooleans, ...repeated, ...prefixed];
}

async function probeRequest(handler, args, origin, sessionContext, { contextUrl, dashboard, allowNoRequest } = {}) {
  const requests = [];
  const pageUrl = contextUrl || origin + (dashboard?.page || '/');
  await handler.handle(args, {
    origin,
    tabId: 1,
    url: pageUrl,
    executeBoundSpec: async spec => {
      requests.push(spec);
      if (dashboard && requests.length === 1) {
        const attributes = dashboard.scriptId ? ' id="' + dashboard.scriptId + '"' : '';
        return { success: true, status: 200, text: dashboard.bootstrapHtml ?? dashboard.html ?? '<script' + attributes + '>' + JSON.stringify(dashboard.document) + '</script>' };
      }
      if (atlasContextFixtures.has(sessionContext) && requests.length === 1) {
        return { success: true, status: 200, text: atlasContextFixture };
      }
      if (lucidContextFixtures.has(sessionContext) && requests.length === 1) {
        return { success: true, status: 200, text: lucidContextFixture };
      }
      if (sessionContext === 'amplitude-organization' && requests.length === 1) {
        return { success: true, status: 200, text: '<script>intercomSettings = {"org_id":"' + amplitudeOrganization + '"};</script>' };
      }
      if (sessionContext && sessionContext !== 'posthog-account-organization' && requests.length === 1) {
        const auth = { current_team: { id: Number(posthogContextFixtures.get('posthog-project')) },
          current_project: { organization_id: posthogContextFixtures.get('posthog-organization') } };
        return { success: true, status: 200, text: '<script>' + JSON.stringify(auth) + '</script>' };
      }
      // A successful bootstrap can reveal another request that an empty object hides.
      const data = structuredClone(bootstrapFixtures.get(spec?.url) ?? {});
      return { success: true, status: 200, data, text: JSON.stringify(data) };
    },
    executeBoundPageRead: async () => {
      requests.push(null);
      return { success: true, data: {} };
    }
  });
  if (dashboard) {
    const [bootstrap, api] = requests;
    if (requests.length !== 2 || bootstrap?.url !== (dashboard.bootstrapUrl || pageUrl) || bootstrap.origin !== origin
        || bootstrap.method !== 'GET' || bootstrap.authStrategy !== 'same-origin-cookie' || bootstrap.body != null
        || bootstrap.followRedirects || bootstrap.csrfSource || bootstrap.authSource || bootstrap._authNeed
        || !isDeepStrictEqual(bootstrap.headers, { Accept: dashboard.accept })
        || (dashboard.endpoint && api?.url !== origin + dashboard.endpoint)
        || !isDeepStrictEqual(api.headers, dashboard.headers)) {
      reject('dashboard-request-parity');
    }
    return { ...api, headers: { Accept: dashboard.headers.Accept } };
  }
  if (sessionContext && sessionContext !== 'posthog-account-organization') {
    const [bootstrap, api] = requests;
    const lucid = lucidContextFixtures.has(sessionContext);
    const accept = atlasContextFixtures.has(sessionContext) ? atlasContextAccept
      : lucid ? lucidContextAccept : 'text/html,application/json';
    if (requests.length !== 2 || bootstrap?.url !== origin + (lucid ? '/documents' : '/') || bootstrap.origin !== origin
        || bootstrap.method !== 'GET' || bootstrap.authStrategy !== 'same-origin-cookie' || bootstrap.body != null
        || bootstrap.followRedirects || bootstrap.csrfSource || bootstrap.authSource || bootstrap._authNeed
        || !isDeepStrictEqual(bootstrap.headers, { Accept: accept })) {
      reject('session-context-request-parity');
    }
    return api;
  }
  if (allowNoRequest && !requests.length) return null;
  if (requests.length !== 1) reject('requires-one-request');
  return requests[0];
}

async function capture(handler, args, origin, { csrfSource, publicAppView, repeatQuery, sessionContext, documentUrl, dashboard, lucidHost, responseDecoder, storage }) {
  const spec = await probeRequest(handler, args, origin, sessionContext, { contextUrl: documentUrl, dashboard });
  if (!spec || spec.method !== 'GET' || spec.body != null || spec.followRedirects || !isDeepStrictEqual(spec.csrfSource, csrfSource)
      || spec.authSource || !isDeepStrictEqual(spec._authNeed, storage?.authNeed) || !['none', 'same-origin-cookie'].includes(spec.authStrategy)
      || spec.credentials && spec.credentials !== (spec.authStrategy === 'none' ? 'omit' : 'include')
      || spec.origin !== origin || spec.extract && spec.extract !== '@') reject('unsupported-request');
  if (storage && (spec.authStrategy !== storage.authStrategy || spec.credentials !== storage.credentials
      || !isDeepStrictEqual(spec.headers, { Accept: 'application/json' }))) reject('unsupported-storage-read');
  const url = new URL(spec.url, origin);
  const targetOrigin = storage?.targetOrigin ?? (publicAppView && origin === 'https://bsky.app' ? 'https://api.bsky.app'
    : lucidHost ? 'https://' + lucidHost : origin);
  if (url.origin !== targetOrigin || url.protocol !== 'https:' || url.username || url.password || url.hash
      || spec.query && Object.keys(spec.query).length) reject('unsupported-target');
  // PostHog's middleware rewrites the legacy environment prefix to this API path.
  if (sessionContext === 'posthog-project') {
    url.pathname = url.pathname.replace(/^\/api\/environments\//, '/api/projects/');
  } else if (sessionContext === 'posthog-account-organization') {
    if (url.pathname !== '/api/organizations/@current/' || url.search) reject('posthog-current-route-parity');
    url.pathname = '/api/organizations/' + posthogContextFixtures.get(sessionContext) + '/';
  }
  const headers = {};
  for (const [name, value] of Object.entries(spec.headers || {})) {
    const allowedName = supportedHeaderNames.get(name.toLowerCase());
    if (!allowedName || typeof value !== 'string') reject('unsupported-header');
    headers[allowedName] = value;
  }
  const preferredType = headers.Accept?.split(/[;,]/, 1)[0].trim().toLowerCase();
  if (['text/html', 'application/xhtml+xml', 'text/plain'].includes(preferredType)
      && responseDecoder !== 'lucid-role' && responseDecoder !== 'retool-page' && (url.href !== documentUrl || headers.Accept !== 'text/html,application/json')) {
    reject('requires-non-json-response-adapter');
  }
  const query = Object.fromEntries(url.searchParams);
  if (Object.keys(query).some(key => url.searchParams.getAll(key).length > 1 && !repeatQuery?.includes(key))) {
    reject('repeated-query-key');
  }
  if (Object.keys(query).some(name => credentialKey.test(name) && !cursorKeys.has(name.toLowerCase()))) {
    reject('credential-query-key');
  }
  return { url, query, headers, auth: spec.authStrategy };
}

function matchInput(values, names, a, b) {
  const matches = names.filter(name => values[0] === String(a[name]) && values[1] === String(b[name]));
  if (matches.length > 1) reject('ambiguous-parameter');
  return matches[0];
}

function addDefault(params, name, value) {
  const property = params.properties[name];
  const sample = property.type === 'string' ? value
    : property.type === 'boolean' ? value === 'true'
      : Number(value);
  if (String(sample) !== value || Object.hasOwn(property, 'default') && property.default !== sample) {
    reject('inconsistent-default');
  }
  property.default = sample;
}

async function compileAirtableRead(slug, handler) {
  const origin = 'https://airtable.com';
  const contract = handler.responseContract;
  if (handler.origin !== origin || !slug.startsWith('airtable.') || contract?.kind !== 'airtable-json') {
    reject('unsupported-airtable-contract');
  }
  const recipe = {
    schemaVersion: 3, id: slug, origin, endpoint: contract.endpoint, method: 'GET', authStrategy: 'same-origin-cookie',
    params: structuredClone(handler.params),
    request: { header: { Accept: 'application/json' } }, responseDecoder: contract.kind
  };
  const prefixes = { base_id: 'app', table_id: 'tbl', record_id: 'rec', field_id: 'fld' };
  for (const variant of [1, 2]) {
    const args = Object.fromEntries(Object.keys(recipe.params.properties).map(key => [key, prefixes[key] + 'Fixture' + variant]));
    const legacy = await probeRequest(handler, args, origin);
    const bound = interpretRecipe(recipe, args, { trustedProvenance: 'bundled', tabOrigin: origin });
    if (!bound.success || !legacy || legacy.origin !== origin || legacy.method !== 'GET'
        || legacy.authStrategy !== recipe.authStrategy || legacy.body != null || legacy.followRedirects
        || legacy.csrfSource || legacy.authSource || legacy._authNeed || Object.keys(legacy.query || {}).length
        || !isDeepStrictEqual(legacy.headers, bound.spec.headers)) {
      reject('airtable-request-parity');
    }
    const before = new URL(legacy.url);
    const after = new URL(bound.spec.url);
    for (const url of [before, after]) {
      if (!/^req[a-z0-9]{0,8}$/.test(url.searchParams.get('requestId') || '')) reject('airtable-request-id');
      url.searchParams.delete('requestId');
    }
    if (before.href !== after.href) reject('airtable-request-parity');
  }
  return { slug, status: 'candidate', recipe };
}

async function compileConfluenceRoute(slug, handler, options) {
  const { endpoint, query, defaults = {} } = options.confluenceRoute;
  const origin = 'https://example.atlassian.net';
  const params = structuredClone(handler.params);
  for (const [name, value] of Object.entries(defaults)) {
    addDefault(params, name, String(value));
  }
  const recipe = {
    schemaVersion: 3,
    id: slug,
    origin,
    endpoint,
    method: 'GET',
    authStrategy: 'same-origin-cookie',
    params,
    request: {
      confluenceRoute: true,
      query,
      header: { Accept: 'application/json', 'X-Requested-With': 'XMLHttpRequest' }
    },
    extract: '@',
    tenantFamily: 'atlassian.net',
    responseShape: options.responseShape
  };
  if (options.emptyAsMissing) recipe.emptyAsMissing = options.emptyAsMissing;
  for (const sample of sampleReadArguments(handler.params, options)) {
    const request = await capture(handler, sample, origin, {});
    const bound = interpretRecipe(recipe, sample, { trustedProvenance: 'bundled', tabOrigin: origin });
    if (!bound.success) reject('invalid-confluence-recipe');
    if (bound.spec.url !== request.url.href || bound.spec.authStrategy !== request.auth
        || !isDeepStrictEqual(bound.spec.headers, request.headers)) reject('request-parity');
  }
  return { slug, status: 'candidate', recipe };
}

async function compileGitlabUserProfile(slug, handler, options) {
  const origin = 'https://gitlab.com';
  const emptyAsMissing = ['username'];
  const recipe = {
    schemaVersion: 3, id: slug, origin, endpoint: '/api/v4/user', method: 'GET',
    authStrategy: 'same-origin-cookie', params: structuredClone(handler.params),
    emptyAsMissing, request: {
      gitlabUserProfile: true, query: { username: '{{username?}}' }, header: { Accept: 'application/json' }
    },
    extract: '@', responseShape: options.responseShape
  };
  return verifyReadVariant(recipe, handler, sampleReadArguments(recipe.params, { emptyAsMissing }));
}

async function compileDatadogDowntimes(slug, handler, options) {
  const params = structuredClone(handler.params);
  params.properties.page_limit.default = 25;
  params.properties.page_offset.default = 0;
  const recipe = {
    schemaVersion: 3, id: slug, origin: 'https://app.datadoghq.com', endpoint: '/api/v2/downtime', method: 'GET',
    authStrategy: 'same-origin-cookie', params,
    request: {
      datadogCurrentDowntimes: true,
      query: { 'page[limit]': '{{page_limit}}', 'page[offset]': '{{page_offset}}', current_only: '{{current_only?}}' },
      header: { Accept: 'application/json' }
    },
    extract: '@', responseShape: options.responseShape
  };
  return verifyReadVariant(recipe, handler, sampleReadArguments(params));
}

async function compileDatadogMetricList(slug, handler) {
  const recipe = {
    schemaVersion: 3, id: slug, origin: 'https://app.datadoghq.com', endpoint: '/api/v1/metrics',
    method: 'GET', authStrategy: 'same-origin-cookie', params: structuredClone(handler.params),
    request: { query: { from: '{{from?}}' }, header: { Accept: 'application/json' } },
    responseDecoder: 'datadog-web'
  };
  // Fixtures exercise the moving default. Fixed timestamps make compilation deterministic.
  return verifyReadVariant(recipe, handler, [
    { query: 'fixture.*', from: 1700000000 },
    { query: 'fixture &é', from: 1700000010 }
  ]);
}

async function verifyReadVariant(recipe, handler, samples) {
  const { origin, id: slug } = recipe;
  for (const args of samples) {
    const legacy = await capture(handler, args, origin, {});
    const bound = interpretRecipe(recipe, args, { trustedProvenance: 'bundled', tabOrigin: origin });
    if (!bound.success || bound.spec.url !== legacy.url.href || bound.spec.authStrategy !== legacy.auth
        || !isDeepStrictEqual(bound.spec.headers, legacy.headers)) reject('request-parity');
  }
  return { slug, status: 'candidate', recipe };
}

export async function compileReadCandidate(slug, handler, options = {}) {
  try {
    if (handler.sideEffectClass !== 'read') reject('operation-is-not-a-read');
    if (handler.executionAvailable === false) reject('handler-unavailable');
    if (options.airtableRead) return await compileAirtableRead(slug, handler);
    if (options.confluenceRoute) return await compileConfluenceRoute(slug, handler, options);
    if (options.gitlabUserProfile) return await compileGitlabUserProfile(slug, handler, options);
    if (options.datadogCurrentDowntimes) return await compileDatadogDowntimes(slug, handler, options);
    if (slug === 'datadog.list_metrics' && options.responseDecoder === 'datadog-web') {
      return await compileDatadogMetricList(slug, handler);
    }
    const { origin = handler.origin, tenantFamily, expectedShape, responseShape, extract = '@', pagination,
      emptyAsMissing, npmPackageName, circleciProjectSlug, circleciPipelineMine, redditPath, wikipediaRest, omitEmptyQuery, csrf,
      publicAppView, repeatQuery, sessionContext, lucidHost, responseDecoder, dashboardRead, storageRead, requiredEither } = options;
    const atlasContext = atlasContextFixtures.has(sessionContext);
    const lucidContext = lucidContextFixtures.has(sessionContext);
    const sessionContextId = atlasContextFixtures.get(sessionContext) ?? lucidContextFixtures.get(sessionContext)
      ?? posthogContextFixtures.get(sessionContext);
    if ((lucidHost || responseDecoder === 'lucid-role' || lucidContext) && (!slug.startsWith('lucid.') || origin !== 'https://lucid.app'
        || handler.readContract?.host !== lucidHost || handler.readContract?.responseDecoder !== responseDecoder)) {
      reject('unsupported-lucid-contract');
    }
    const dashboard = dashboardFixtures.get(dashboardRead);
    if (dashboardRead && (sessionContext || !dashboard || dashboard.origin !== origin || !slug.startsWith(dashboardRead + '.')
        || (dashboardRead === 'ynab' && slug !== 'ynab.get_current_user'))) {
      reject('unsupported-dashboard-read');
    }
    const storage = storageRead && Object.hasOwn(storageReadTransports, storageRead) && storageReadTransports[storageRead];
    if (storageRead && (!storage || origin !== storage.origin || !slug.startsWith(storageRead + '.')
        || !handler.decodeReadResponse || tenantFamily || sessionContext || csrf || publicAppView || pagination
        || responseShape || expectedShape)) reject('unsupported-storage-read');
    if (sessionContext && (handler.sessionContext !== sessionContext || !sessionContextId
        || (atlasContext ? origin !== atlasContextOrigin || !slug.startsWith('mongodb.')
          : !lucidContext && (origin !== 'https://us.posthog.com' || !slug.startsWith('posthog.'))))) {
      reject('unsupported-session-context');
    }
    const params = structuredClone(handler.params || { type: 'object', properties: {} });
    if (params.type !== 'object' || !params.properties) reject('unsupported-parameter-schema');
    params.additionalProperties = false;
    const names = Object.keys(params.properties);
    if (names.length > 32 || names.some(name => !/^[A-Za-z_][A-Za-z0-9_]{0,63}$/.test(name))) {
      reject('unsupported-parameter-schema');
    }
    if (requiredEither) {
      if (slug !== 'hack2hire.list_question_comments'
          || !isDeepStrictEqual(requiredEither, ['postId', 'codingQuestionId'])) reject('unsupported-required-either');
      params.anyOf = requiredEither.map(name => ({ required: [name] }));
    }
    const required = new Set(params.required || []);
    if (circleciPipelineMine && (slug !== 'circleci.list_pipelines' || !circleciProjectSlug
        || params.properties.mine?.type !== 'boolean')) reject('unsupported-circleci-pipeline-read');
    const variants = sampleReadArguments(params, options);
    const mineSamples = circleciPipelineMine ? variants.filter(input => input.mine === true) : [];
    const samples = circleciPipelineMine
      ? variants.map(input => input.mine === true ? { ...input, mine: false } : input)
      : variants;
    const args = samples.slice(0, 2);
    const csrfSource = csrfSources[csrf];
    const documentUrl = responseDecoder === 'starbucks-html' && handler.responseContract?.kind === responseDecoder
      ? origin + handler.responseContract.endpoint : undefined;
    const transport = { csrfSource, publicAppView, repeatQuery, sessionContext, documentUrl, dashboard, lucidHost, responseDecoder, storage };
    const requests = await Promise.all(samples.map(input => capture(handler, input, origin, transport)));
    const [first, second, omitted] = requests;

    const wikiContract = wikipediaRest ? handler.wikipediaRest : undefined;
    if (wikipediaRest && (!wikiContract || !Object.hasOwn(params.properties, wikiContract.param)
        || requests.some(item => Object.keys(item.query).length))) reject('unsupported-wikipedia-rest');
    const used = new Set(wikiContract ? [wikiContract.param] : []);
    const paths = [first, second, omitted].map(item => item.url.pathname.split('/'));
    if (!wikiContract && paths.some(path => path.length !== paths[0].length)) reject('varying-path');
    const endpoint = wikiContract ? wikiContract.endpoint : paths[0].map((part, i) => {
      const values = [part, paths[1][i]];
      if (sessionContext && (atlasContext || lucidContext || i === 3) && [...values, paths[2][i]].every(value => value === sessionContextId)) {
        return '{{context_id}}';
      }
      let name = matchInput(values.map(decodeURIComponent), names, ...args);
      let prefix = '';
      let suffix = '';
      if (!name && values.every(value => value.startsWith('~'))) {
        prefix = '~';
        name = matchInput(values.map(value => decodeURIComponent(value.slice(prefix.length))), names, ...args);
        if (!name) prefix = '';
      }
      if (!name && values.every(value => value.endsWith('.json'))) {
        suffix = '.json';
        name = matchInput(values.map(value => decodeURIComponent(value.slice(0, -suffix.length))), names, ...args);
      }
      if (name) {
        if (!required.has(name)) {
          const defaultPath = paths[2][i];
          if (!Array.isArray(params.properties[name].enum) || defaultPath.length < prefix.length + suffix.length
              || !defaultPath.startsWith(prefix) || !defaultPath.endsWith(suffix)) reject('optional-path-parameter');
          const defaultValue = decodeURIComponent(defaultPath.slice(prefix.length, defaultPath.length - suffix.length));
          if (!params.properties[name].enum.includes(defaultValue)) reject('optional-path-parameter');
          addDefault(params, name, defaultValue);
        }
        used.add(name);
        return prefix + '{{' + name + '}}' + suffix;
      }
      if (part !== values[1] || part !== paths[2][i]) reject('transformed-path');
      return part;
    }).join('/');

    const query = {};
    if (Object.keys(second.query).length !== Object.keys(first.query).length) reject('varying-query');
    for (const [key, value] of Object.entries(first.query)) {
      if (!Object.hasOwn(second.query, key)) reject('varying-query');
      if (lucidContext && key === 'userId' && [value, second.query[key], omitted.query[key]].every(id => id === sessionContextId)) {
        query[key] = '{{context_id}}';
        continue;
      }
      const name = matchInput([value, second.query[key]], names, ...args);
      if (name) {
        used.add(name);
        const optional = !required.has(name) && (!Object.hasOwn(omitted.query, key) || requiredEither?.includes(name));
        if (!required.has(name) && !optional) addDefault(params, name, omitted.query[key]);
        query[key] = '{{' + name + (optional ? '?' : '') + '}}';
      } else {
        if (cursorKeys.has(key.toLowerCase())) reject('constant-cursor');
        if (value !== second.query[key] || value !== omitted.query[key]) reject('transformed-query');
        query[key] = value;
      }
    }
    const responseContract = responseDecoder ? handler.responseContract : null;
    if (responseDecoder && !lucidHost && (!responseContract || responseContract.kind !== responseDecoder
        || responseContract.endpoint !== endpoint)) reject('unsupported-response-decoder');
    if (circleciPipelineMine) used.add('mine');
    if (names.some(name => !used.has(name) && !responseContract?.responseParams?.includes(name))) {
      reject('unused-sampled-parameter');
    }
    if (pagination) {
      const cursor = params.properties[pagination.param];
      if (!cursor || cursor.type !== 'string') reject('invalid-cursor-schema');
      cursor.minLength = Math.max(1, cursor.minLength || 0);
      cursor.maxLength = Math.min(2048, cursor.maxLength || 2048);
    }
    const recipe = {
      schemaVersion: 3,
      id: slug,
      origin,
      endpoint,
      method: 'GET',
      authStrategy: first.auth,
      params,
      request: { query, header: first.headers }
    };
    if (!responseDecoder && dashboardRead !== 'calendly') recipe.extract = extract;
    if (tenantFamily) recipe.tenantFamily = tenantFamily;
    if (dashboardRead) recipe.dashboardRead = dashboardRead;
    if (storageRead) {
      recipe.request.storageRead = storageRead;
      delete recipe.extract;
    }
    if (sessionContext) recipe.sessionContext = sessionContext;
    if (csrf) recipe.request.csrf = csrf;
    if (npmPackageName) recipe.request.npmPackageName = npmPackageName;
    if (redditPath) recipe.request.redditPath = redditPath;
    if (wikiContract) {
      delete recipe.request.query;
      recipe.request.wikipediaRest = true;
    }
    if (circleciProjectSlug) recipe.request.circleciProjectSlug = circleciProjectSlug;
    if (circleciPipelineMine) recipe.request.circleciPipelineMine = circleciPipelineMine;
    if (publicAppView) recipe.request.publicAppView = publicAppView;
    if (lucidHost) recipe.request.lucidHost = lucidHost;
    if (repeatQuery) recipe.request.repeatQuery = repeatQuery;
    if (omitEmptyQuery) {
      recipe.request.omitEmptyQuery = omitEmptyQuery;
      for (const key of omitEmptyQuery) {
        const name = /^\{\{([A-Za-z_][A-Za-z0-9_]*)\??\}\}$/.exec(query[key])?.[1];
        if (!name || params.properties[name]?.type !== 'string') reject('invalid-empty-query-parameter');
        const sample = { ...args[0], [name]: '' };
        samples.push(sample);
        requests.push(await capture(handler, sample, origin, transport));
      }
    }
    if (emptyAsMissing) recipe.emptyAsMissing = emptyAsMissing;
    if (responseDecoder) recipe.responseDecoder = responseDecoder;
    if (responseShape) recipe.responseShape = responseShape;
    if (expectedShape) recipe.expectedShape = expectedShape;
    if (pagination) recipe.pagination = pagination;

    samples.push(...mineSamples);
    requests.push(...await Promise.all(mineSamples.map(input => capture(handler, input, origin, transport))));
    if (requests.some(item => item.auth !== first.auth || !isDeepStrictEqual(item.headers, first.headers))) {
      reject('varying-transport');
    }
    for (const [i, sample] of samples.entries()) {
      const bound = interpretRecipe(recipe, sample, { trustedProvenance: 'bundled', tabOrigin: origin, sessionContextId });
      if (!bound.success) reject('invalid-recipe');
      const captured = requests[i].url;
      const expectedUrl = publicAppView ? 'https://public.api.bsky.app' + captured.pathname + captured.search : captured.href;
      if (bound.spec.url !== expectedUrl || !isDeepStrictEqual(bound.spec.csrfSource, csrfSource)
          || bound.spec.storageRead !== (storageRead ? slug : undefined)) reject('request-parity');
    }
    return { slug, status: 'candidate', recipe };
  } catch (error) {
    return { slug, status: 'unsupported', reason: error instanceof UnsupportedRead ? error.message : 'handler-probe-failed' };
  }
}

export async function compilePandaExpressRestaurantCandidate(handler) {
  const slug = 'pandaexpress.get_restaurant';
  try {
    const origin = 'https://www.pandaexpress.com';
    const contract = handler.responseContract;
    if (handler.origin !== origin || handler.sideEffectClass !== 'read' || contract?.kind !== 'pandaexpress-olo'
        || contract.endpoint !== '/restaurants/byslug/{{slug}}'
        || contract.alternateEndpoint !== '/restaurants/byref/{{ext_ref}}') reject('unsupported-pandaexpress-restaurant-read');
    const recipe = {
      schemaVersion: 3, id: slug, origin, endpoint: contract.endpoint, method: 'GET', authStrategy: 'none',
      params: structuredClone(handler.params), emptyAsMissing: [...contract.emptyAsMissing],
      request: { query: {}, header: { Accept: 'application/json' } },
      responseDecoder: contract.kind
    };
    const escaped = 'fixture /&é%';
    const samples = [{ slug: escaped }, { ext_ref: escaped }, { slug: '', ext_ref: escaped },
      { slug: 'preferred-slug', ext_ref: 'unused-ref' }];
    for (const args of samples) {
      const captured = await capture(handler, args, origin, {});
      const bound = interpretRecipe(recipe, args, { trustedProvenance: 'bundled', tabOrigin: origin });
      if (!bound.success || bound.spec.url !== captured.url.href || bound.spec.authStrategy !== captured.auth
          || !isDeepStrictEqual(bound.spec.headers, captured.headers)) reject('request-parity');
    }
    return { slug, status: 'candidate', recipe };
  } catch (error) {
    return { slug, status: 'unsupported', reason: error instanceof UnsupportedRead ? error.message : 'handler-probe-failed' };
  }
}

function bindGraphqlVariables(first, second, omitted, [arg1, arg2], params, used, explicitBindings) {
  return Object.fromEntries(Object.entries(first).map(([key, value]) => {
    const explicit = explicitBindings?.[key];
    const negate = explicit?.startsWith('!');
    const matched = explicit ? [negate ? explicit.slice(1) : explicit] : Object.keys(params.properties)
      .filter(name => isDeepStrictEqual(arg1[name], value) && isDeepStrictEqual(arg2[name], second?.[key]));
    if (matched.length === 0 && value && typeof value === 'object' && !Array.isArray(value)) {
      return [key, bindGraphqlVariables(value, second?.[key], omitted?.[key], [arg1, arg2], params, used, explicitBindings)];
    }
    if (matched.length !== 1) reject('unsupported-graphql-variable');
    const [name] = matched;
    if (!Object.hasOwn(params.properties, name) || negate && params.properties[name].type !== 'boolean') {
      reject('invalid-graphql-variable-binding');
    }
    const required = (params.required || []).includes(name);
    const optional = !required && !Object.hasOwn(omitted || {}, key);
    if (!required && !optional) addDefault(params, name, String(negate ? !omitted[key] : omitted[key]));
    used.add(name);
    return [key, '{{' + (negate ? '!' : '') + name + (optional ? '?' : '') + '}}'];
  }));
}

async function compileMediumViewerCandidate(slug, handler) {
  const contract = handler.viewerRead;
  const context = globalThis.FsbMediumViewerContext;
  const recipe = {
    schemaVersion: 3, id: slug, origin: 'https://medium.com', endpoint: '/_/graphql',
    method: 'POST', authStrategy: 'same-origin-cookie', params: structuredClone(handler.params),
    sessionContext: 'medium-viewer', request: structuredClone(contract.request), responseDecoder: 'medium-viewer'
  };
  if (!context || handler.sideEffectClass !== 'read' || handler.origin !== recipe.origin || !contract.matches(recipe)) {
    reject('unsupported-medium-viewer-contract');
  }
  const viewerId = 'fixture-viewer';
  const scoped = { [contract.responseKey]: contract.responseKey === 'user' ? { id: viewerId } : null };
  for (const args of sampleReadArguments(recipe.params)) {
    const calls = [];
    const legacy = await handler.handle(args, {
      origin: recipe.origin, tabId: 1,
      executeBoundSpec: async spec => {
        calls.push(spec);
        return { success: true, status: 200, finalUrl: spec.url, data: [{ data: {
          viewer: { id: viewerId }, ...(calls.length === 1 ? {} : scoped)
        } }] };
      }
    });
    const options = { trustedProvenance: 'bundled', tabOrigin: recipe.origin };
    const lookup = interpretRecipe(recipe, args, options);
    const bound = interpretRecipe(recipe, args, { ...options, sessionContextId: viewerId });
    if (calls.length !== 2 || !isDeepStrictEqual(calls[0], context.spec()) || !legacy?.success
        || !isDeepStrictEqual(legacy.data, scoped) || !lookup.success || lookup.sessionLookup !== recipe.sessionContext
        || !bound.success || !contract.matchesBound(bound.spec)) {
      reject('medium-viewer-request-parity');
    }
    const { schemaVersion, credentials, reviewedDecoder, ...request } = bound.spec;
    if (!isDeepStrictEqual(request, calls[1])) reject('medium-viewer-request-parity');
  }
  return { slug, status: 'candidate', recipe };
}

export async function compileGraphqlReadCandidate(slug, handler, options = {}) {
  try {
    if (handler.viewerRead) return await compileMediumViewerCandidate(slug, handler);
    const transport = graphqlTransports.get(slug.split('.')[0]);
    if (!transport) reject('unsupported-graphql-transport');
    const { origin, endpoint, csrf, singleElementBatch, scopedOrg, dominosRead, namedPayload, responseDecoder, legacyExtract } = transport;
    const contract = handler.queryContract || handler.responseContract;
    const csrfSource = csrfSources[csrf];
    const header = transport.header || { Accept: 'application/json', 'Content-Type': 'application/json' };
    const operationName = /^query\s+([A-Za-z_][A-Za-z0-9_]*)\b/.exec(contract?.query)?.[1];
    if (handler.sideEffectClass !== 'read' || handler.origin !== origin
        || !operationName || (dominosRead && contract.operationName !== operationName) || (!responseDecoder && !contract.responseShape
          && !/^[A-Za-z_][A-Za-z0-9_]*$/.test(contract.responseKey))
        || singleElementBatch && !['object', 'id'].includes(contract.responseKind)) {
      reject('unsupported-graphql-contract');
    }
    const sessionContext = scopedOrg ? 'amplitude-organization' : undefined;
    const requestUrl = scopedOrg ? origin + endpoint.replace('{{context_id}}', amplitudeOrganization) + '?q=' + operationName
      : origin + endpoint;
    const requestHeaders = scopedOrg ? { ...header, 'X-Org': amplitudeOrganization }
      : singleElementBatch ? { ...header, 'graphql-operation': operationName }
        : dominosRead ? { ...header, 'x-dpz-api': operationName } : header;
    const normalizeHeaders = headers => Object.fromEntries(Object.entries(headers).map(([key, value]) => [key.toLowerCase(), value]));
    const params = structuredClone(handler.params);
    params.additionalProperties = false;
    for (const [key, value] of Object.entries(scopedOrg ? options.defaults || {} : {})) {
      params.properties[key].default = value;
    }
    const samples = sampleReadArguments(params, options);
    const payloads = await Promise.all(samples.map(async args => {
      const spec = await probeRequest(handler, args, origin, sessionContext);
      const body = JSON.parse(spec.body);
      const payload = singleElementBatch ? body[0] : body;
      const expected = { query: contract.query, variables: payload.variables };
      const expectedBody = singleElementBatch ? [{ ...expected, operationName }]
        : scopedOrg || dominosRead || namedPayload ? { ...expected, operationName } : expected;
      if (spec.url !== requestUrl || spec.origin !== origin || spec.method !== 'POST'
          || spec.authStrategy !== 'same-origin-cookie' || spec.extract !== (legacyExtract || ((singleElementBatch || dominosRead) ? '@' : 'data'))
          || spec.followRedirects || spec.authSource || spec._authNeed || Object.keys(spec.query || {}).length
          || spec.credentials && spec.credentials !== 'include'
          || !isDeepStrictEqual(spec.csrfSource, csrfSource)
          || !isDeepStrictEqual(normalizeHeaders(spec.headers), normalizeHeaders(requestHeaders))
          || !isDeepStrictEqual(body, expectedBody)) {
        reject('unsupported-graphql-transport');
      }
      return payload.variables;
    }));
    const [first, second, omitted] = payloads;
    const used = new Set();
    const coinbaseComparison = slug === 'coinbase.compare_asset_prices' && typeof handler.responseContract?.bindVariables === 'function';
    const variables = scopedOrg ? options.variables : coinbaseComparison ? {}
      : bindGraphqlVariables(first, second, omitted, samples, params, used, options.variableBindings);
    if (!scopedOrg && !coinbaseComparison) {
      const unused = Object.keys(params.properties).filter(name => !used.has(name));
      if (!isDeepStrictEqual(new Set(unused), new Set(options.ignoredArguments || []))) reject('unused-sampled-parameter');
    }
    const dataShape = "type(@) == 'object' && type(error) != 'string' && type(message) != 'string'"
      + " && type(errors) != 'array' && contains(keys(@), '" + contract.responseKey + "')";
    const responseGuard = contract.requiresSignedIn ? ' && userStatus.isSignedIn == `true`'
      : contract.responseKind === 'signed-in-user' ? " && authInfo.isSignedIn == `true` && type(authInfo.user) == 'object'"
      : ['object', 'array'].includes(contract.responseKind) ? " && type(" + contract.responseKey + ") == '" + contract.responseKind + "'"
      : '';
    const recipe = {
      schemaVersion: 3, id: slug, origin, endpoint, method: 'POST', authStrategy: 'same-origin-cookie', params,
      ...(scopedOrg ? { sessionContext } : {}),
      request: { header, ...(csrf ? { csrf } : {}), ...(scopedOrg ? { query: { q: operationName } } : {}), graphql: {
        operationName, query: contract.query, variables, ...(singleElementBatch ? { singleElementBatch: true } : {}),
        ...(contract.omitEmptyVariables ? { omitEmptyVariables: contract.omitEmptyVariables } : {})
      } },
      ...(dominosRead || responseDecoder ? { responseDecoder: dominosRead ? 'dominos-graphql' : responseDecoder } : {
        extract: 'data', responseShape: contract.responseShape || 'data | (' + dataShape + responseGuard + ')'
      })
    };
    if (singleElementBatch) {
      const envelope = "((type(@) == 'array' && [[0]] || [@]) | [0])";
      const key = 'data.' + contract.responseKey;
      const idGuard = contract.responseKind === 'id' ? " && type(" + key + ".id) == 'string' && length(" + key + '.id) > `0`' : '';
      recipe.extract = envelope + ' | data';
      recipe.responseShape = envelope + " | (type(@) == 'object' && (type(errors) != 'array' || length(errors) == `0`)"
        + " && type(data) == 'object' && type(" + key + ") == 'object'" + idGuard + ')';
    }
    if (options.emptyAsMissing) recipe.emptyAsMissing = options.emptyAsMissing;
    for (const [index, args] of samples.entries()) {
      const bound = interpretRecipe(recipe, args, {
        trustedProvenance: 'bundled', tabOrigin: origin, sessionContextId: scopedOrg ? amplitudeOrganization : undefined
      });
      const expected = { operationName, query: contract.query, variables: payloads[index] };
      if (!bound.success || bound.spec.url !== requestUrl || !isDeepStrictEqual(bound.spec.csrfSource, csrfSource)
          || !isDeepStrictEqual(bound.spec.headers, requestHeaders)
          || !isDeepStrictEqual(JSON.parse(bound.spec.body), singleElementBatch ? [expected] : expected)) {
        reject('graphql-request-parity');
      }
    }
    return { slug, status: 'candidate', recipe };
  } catch (error) {
    return { slug, status: 'unsupported', reason: error instanceof UnsupportedRead ? error.message : 'handler-probe-failed' };
  }
}

export async function compileStarbucksOrchestraCandidate(slug, handler) {
  try {
    const contract = handler.responseContract;
    if (handler.sideEffectClass !== 'read' || contract?.kind !== 'starbucks-orchestra') reject('unsupported-orchestra-read');
    const { origin } = handler;
    const params = structuredClone(handler.params);
    if (params.properties.limit) params.properties.limit.default = 10;
    const emptyAsMissing = slug === 'starbucks.get_previous_orders' ? ['store_number'] : undefined;
    const header = { Accept: 'application/json', 'Content-Type': 'application/json' };
    const recipe = {
      schemaVersion: 3, id: slug, origin, endpoint: contract.endpoint, method: 'POST', authStrategy: 'same-origin-cookie', params,
      request: { header, orchestra: structuredClone(contract.orchestra) }, responseDecoder: contract.kind,
      ...(emptyAsMissing ? { emptyAsMissing } : {})
    };
    for (const args of sampleReadArguments(handler.params, { emptyAsMissing })) {
      const captured = await probeRequest(handler, args, origin);
      const bound = interpretRecipe(recipe, args, { trustedProvenance: 'bundled', tabOrigin: origin });
      if (!bound.success || captured.url !== bound.spec.url || captured.origin !== origin || captured.method !== 'POST'
          || captured.authStrategy !== recipe.authStrategy || captured.followRedirects || captured.csrfSource
          || captured.authSource || captured._authNeed || Object.keys(captured.query || {}).length
          || !isDeepStrictEqual(captured.headers, header)
          || !isDeepStrictEqual(JSON.parse(captured.body), JSON.parse(bound.spec.body))) reject('orchestra-request-parity');
    }
    return { slug, status: 'candidate', recipe };
  } catch (error) {
    return { slug, status: 'unsupported', reason: error instanceof UnsupportedRead ? error.message : 'handler-probe-failed' };
  }
}

export async function compileBitbucketCodeSearchCandidate(slug, handler) {
  try {
    const contract = handler.responseContract;
    if (slug !== 'bitbucket.search_code' || handler.sideEffectClass !== 'read' || contract?.kind !== 'bitbucket-code-search') {
      reject('unsupported-bitbucket-code-search');
    }
    const { origin } = handler;
    const recipe = {
      schemaVersion: 3, id: slug, origin, endpoint: contract.endpoint, method: 'POST', authStrategy: 'same-origin-cookie',
      params: structuredClone(handler.params), emptyAsMissing: ['request_id', 'next_cursor'],
      request: { header: { ...contract.headers } }, responseDecoder: contract.kind
    };
    const minimal = { workspace: 'fixture-team', search_query: '  inventory & café  ' };
    for (const args of [
      minimal, { ...minimal, pagelen: 1 }, { ...minimal, request_id: 'fixture-first', next_cursor: '' },
      { ...minimal, workspace: '{00000000-0000-0000-0000-000000000001}', pagelen: 100,
        request_id: 'fixture-first', next_cursor: 'page+2/=' }
    ]) {
      const legacy = await probeRequest(handler, args, origin);
      const bound = interpretRecipe(recipe, args, { trustedProvenance: 'bundled', tabOrigin: origin });
      if (!bound.success || legacy.url !== bound.spec.url || legacy.origin !== origin || legacy.method !== recipe.method
          || legacy.authStrategy !== recipe.authStrategy || legacy.followRedirects || legacy.authSource || legacy._authNeed
          || Object.keys(legacy.query || {}).length || legacy.extract !== '@'
          || !isDeepStrictEqual(legacy.headers, bound.spec.headers)
          || !isDeepStrictEqual(legacy.csrfSource, bound.spec.csrfSource)
          || !isDeepStrictEqual(JSON.parse(legacy.body), JSON.parse(bound.spec.body))) {
        reject('bitbucket-code-search-request-parity');
      }
    }
    return { slug, status: 'candidate', recipe };
  } catch (error) {
    return { slug, status: 'unsupported', reason: error instanceof UnsupportedRead ? error.message : 'handler-probe-failed' };
  }
}

export async function compileAirbnbReadCandidate(slug, handler) {
  try {
    const origin = 'https://www.airbnb.com';
    const contract = handler.persistedRead;
    if (!slug.startsWith('airbnb.') || handler.origin !== origin || handler.sideEffectClass !== 'read' || !contract) {
      reject('unsupported-airbnb-persisted-read');
    }
    const recipe = {
      schemaVersion: 3, id: slug, origin, endpoint: contract.endpoint, method: 'GET',
      authStrategy: 'same-origin-cookie', params: structuredClone(handler.params), request: {}, responseDecoder: 'airbnb-persisted'
    };
    for (const args of sampleReadArguments(handler.params, { sampleStringArrays: true })) {
      const legacy = await probeRequest(handler, args, origin);
      const bound = interpretRecipe(recipe, args, { trustedProvenance: 'bundled', tabOrigin: origin });
      if (!bound.success || legacy.url !== bound.spec.url || legacy.method !== 'GET' || legacy.origin !== origin
          || legacy.authStrategy !== recipe.authStrategy || legacy.body != null || legacy.followRedirects
          || legacy.authSource || legacy.csrfSource || legacy._authNeed || Object.keys(legacy.query || {}).length
          || !isDeepStrictEqual(legacy.headers, bound.spec.headers)) {
        reject('airbnb-persisted-request-parity');
      }
    }
    return { slug, status: 'candidate', recipe };
  } catch (error) {
    return { slug, status: 'unsupported', reason: error instanceof UnsupportedRead ? error.message : 'handler-probe-failed' };
  }
}

export async function compilePinterestReadCandidate(slug, handler, resource) {
  try {
    const origin = 'https://www.pinterest.com';
    const contract = handler.responseContract;
    if (handler.sideEffectClass !== 'read' || handler.origin !== origin || !contract || !slug.startsWith('pinterest.')) {
      reject('unsupported-pinterest-resource');
    }
    const params = structuredClone(handler.params);
    if (params.properties.page_size) params.properties.page_size.default = 25;
    const emptyAsMissing = ['bookmark', 'board_url'].filter(name =>
      params.properties[name] && !(params.required || []).includes(name));
    const recipe = {
      schemaVersion: 3, id: slug, origin, endpoint: contract.endpoint, method: 'GET', authStrategy: 'same-origin-cookie',
      params, request: { pinterestResource: resource }, responseDecoder: 'pinterest-resource',
      ...(emptyAsMissing.length ? { emptyAsMissing } : {})
    };
    for (const args of sampleReadArguments(handler.params, { emptyAsMissing })) {
      const old = await probeRequest(handler, args, origin);
      const bound = interpretRecipe(recipe, args, { trustedProvenance: 'bundled', tabOrigin: origin });
      if (!bound.success || old.url !== bound.spec.url || old.method !== 'GET' || old.origin !== origin
          || old.authStrategy !== recipe.authStrategy || old.body != null || old.followRedirects || old.authSource || old._authNeed
          || Object.keys(old.query || {}).length || !isDeepStrictEqual(old.headers, bound.spec.headers)
          || !isDeepStrictEqual(old.csrfSource, bound.spec.csrfSource)) {
        reject('pinterest-resource-request-parity');
      }
    }
    return { slug, status: 'candidate', recipe };
  } catch (error) {
    return { slug, status: 'unsupported', reason: error instanceof UnsupportedRead ? error.message : 'handler-probe-failed' };
  }
}

export function sampleLinearReadArguments(params) {
  const optional = Object.entries(params.properties).filter(([name, property]) =>
    property.type === 'string' && !property.enum && !(params.required || []).includes(name)).map(([name]) => name);
  const samples = sampleReadArguments(params, { emptyAsMissing: optional });
  if (params.properties.issue_id) samples.push({ ...samples[0], issue_id: 'DEMO-42' });
  if (params.properties.limit) samples.push({ ...samples[0], limit: 100 });
  return samples;
}

export async function compileLinearReadCandidate(slug, handler) {
  try {
    const origin = 'https://linear.app';
    const contract = handler.linearQueryContract;
    if (!slug.startsWith('linear.') || handler.origin !== origin || handler.sideEffectClass !== 'read'
        || handler.executionAvailable === false || !contract) {
      reject('unsupported-linear-read-contract');
    }
    const recipe = {
      schemaVersion: 3, id: slug, origin, endpoint: '/graphql', method: 'POST', authStrategy: 'same-origin-cookie',
      params: structuredClone(handler.params),
      request: {
        header: { Accept: 'application/json', 'Content-Type': 'application/json' },
        linearGraphql: structuredClone(contract.documents)
      }
    };
    const visited = new Set();
    for (const args of sampleLinearReadArguments(recipe.params)) {
      const legacy = await probeRequest(handler, args, origin);
      const result = interpretRecipe(recipe, args, { trustedProvenance: 'bundled', tabOrigin: origin });
      if (!result.success) reject('invalid-linear-recipe');
      const spec = result.spec;
      const { operationName, ...payload } = JSON.parse(spec.body);
      if (spec.url !== legacy?.url || spec.origin !== legacy.origin || spec.method !== legacy.method
          || spec.credentials !== legacy.credentials || spec.authStrategy !== legacy.authStrategy || !spec.linearWebRead
          || legacy.followRedirects || legacy.csrfSource || legacy.authSource || Object.keys(legacy.query || {}).length
          || !isDeepStrictEqual(spec.headers, legacy.headers) || !isDeepStrictEqual(payload, JSON.parse(JSON.stringify(legacy.body)))) {
        reject('linear-request-parity');
      }
      visited.add(operationName);
    }
    if (visited.size !== contract.documents.length) reject('linear-query-coverage');
    return { slug, status: 'candidate', recipe };
  } catch (error) {
    return { slug, status: 'unsupported', reason: error instanceof UnsupportedRead ? error.message : 'handler-probe-failed' };
  }
}

export async function compileRedditReadCandidate(slug, handler) {
  try {
    const contract = handler.responseContract;
    const { contracts } = require('../catalog/recipe-vendor-contracts.json');
    const vendorContract = Object.hasOwn(contracts, slug) ? contracts[slug] : null;
    const origin = 'https://www.reddit.com';
    if (!slug.startsWith('reddit.') || handler.origin !== origin || handler.sideEffectClass !== 'read'
        || handler.executionAvailable === false || contract?.kind !== 'reddit-json') {
      reject('unsupported-reddit-read-contract');
    }
    const params = structuredClone(handler.params);
    const emptyAsMissing = ['subreddit', 'after'].filter(name =>
      params.properties[name] && !(params.required || []).includes(name));
    const recipe = {
      schemaVersion: 3, id: slug, origin, endpoint: contract.endpoint, method: 'GET',
      authStrategy: 'same-origin-cookie', params,
      request: { header: { Accept: 'application/json' } }, responseDecoder: 'reddit-json',
      ...(emptyAsMissing.length ? { emptyAsMissing } : {})
    };
    const samples = sampleReadArguments(params, { emptyAsMissing }).map(args => {
      for (const name of ['subreddit', 'username', 'post_id', 'comment_id']) {
        if (args[name]) args[name] = args[name].replaceAll('/', '-');
      }
      return args;
    });
    const seenQueryKeys = new Set();
    const [full] = samples;
    for (const name of ['sort', 'where']) {
      for (const value of params.properties[name]?.enum || []) {
        samples.push({ ...full, [name]: value });
      }
    }
    if (params.properties.query) samples.push({ ...full, query: "fixture's & /phrase" });
    for (const args of samples) {
      const legacy = await probeRequest(handler, args, origin);
      const bound = interpretRecipe(recipe, args, { trustedProvenance: 'bundled', tabOrigin: origin });
      if (!bound.success || bound.spec.url !== legacy?.url || legacy.origin !== origin
          || legacy.method !== 'GET' || legacy.authStrategy !== recipe.authStrategy || legacy.body != null
          || legacy.followRedirects || legacy.csrfSource || legacy.authSource
          || Object.keys(legacy.query || {}).length || !isDeepStrictEqual(legacy.headers, bound.spec.headers)) {
        reject('reddit-request-parity');
      }
      for (const key of new URL(bound.spec.url).searchParams.keys()) seenQueryKeys.add(key);
    }
    if (!vendorContract || !isDeepStrictEqual(seenQueryKeys, new Set(vendorContract.queryKeys))) {
      reject('reddit-query-contract');
    }
    return { slug, status: 'candidate', recipe };
  } catch (error) {
    return { slug, status: 'unsupported', reason: error instanceof UnsupportedRead ? error.message : 'handler-probe-failed' };
  }
}

export function sampleHtmlReadArguments(params) {
  const samples = sampleReadArguments(params);
  if (params.properties.username) samples.push({ username: '  fixture &é  ' });
  if (params.properties.query) samples.push({ query: '  fixture &é  ' });
  return samples;
}

export function sampleStorefrontReadArguments(params, emptyAsMissing) {
  const samples = sampleReadArguments(params, { emptyAsMissing });
  for (const name of ['query', 'seller_id']) {
    if (params.properties[name]) {
      samples.push({ ...samples[2], [name]: '  fixture_1  ' }, { ...samples[2], [name]: '   ' });
    }
  }
  if (params.properties.product_id) {
    for (const product_id of ['B0FIXTURE1', '  b0fix123  ', 'B0FIXTURE1234567', 'B0FIX%2F01', '../cart']) {
      samples.push({ ...samples[2], product_id });
    }
  }
  return samples;
}

export async function compileStorefrontReadCandidate(slug, handler) {
  try {
    const contract = handler.storefrontRead;
    if (!contract || handler.sideEffectClass !== 'read' || handler.executionAvailable === false) {
      reject('unsupported-storefront-read');
    }
    const { endpoint, headers, query, maxBytes, emptyAsMissing } = contract;
    const recipe = {
      schemaVersion: 3, id: slug, origin: handler.origin, endpoint, method: 'GET',
      authStrategy: 'same-origin-cookie', params: structuredClone(handler.params),
      request: { query: { ...query }, header: { ...headers } },
      responseDecoder: 'storefront-get', ...(maxBytes === undefined ? {} : { maxBytes }),
      ...(emptyAsMissing ? { emptyAsMissing } : {})
    };
    let validRequests = 0;
    for (const args of sampleStorefrontReadArguments(recipe.params, emptyAsMissing)) {
      const captured = await probeRequest(handler, args, recipe.origin, null, { allowNoRequest: true });
      const bound = interpretRecipe(recipe, args, { trustedProvenance: 'bundled', tabOrigin: recipe.origin });
      if (!captured && !bound.success) continue;
      if (!captured || !bound.success || captured.url !== bound.spec.url || captured.origin !== recipe.origin
          || captured.method !== 'GET' || captured.authStrategy !== recipe.authStrategy
          || captured.body != null || captured.followRedirects || captured.csrfSource || captured._authNeed
          || captured.authSource || Object.keys(captured.query || {}).length
          || !isDeepStrictEqual(captured.headers, bound.spec.headers)) {
        reject('storefront-request-parity');
      }
      validRequests++;
    }
    if (!validRequests) reject('no-valid-storefront-requests');
    return { slug, status: 'candidate', recipe };
  } catch (error) {
    return { slug, status: 'unsupported', reason: error instanceof UnsupportedRead ? error.message : 'handler-probe-failed' };
  }
}

export async function compileHtmlReadCandidate(slug, handler) {
  try {
    const atlasProfile = slug === 'mongodb.get_current_user' && handler.origin === atlasContextOrigin;
    const tiktokProfile = slug === 'tiktok.get_user_profile' && handler.origin === 'https://www.tiktok.com'
      && handler.responseContract?.kind === 'tiktok-profile-html';
    const facebookMarketplace = slug === 'facebook.search_marketplace' && handler.origin === 'https://www.facebook.com';
    const contract = atlasProfile ? { endpoint: '/', query: {} } : tiktokProfile ? handler.responseContract : handler.htmlContract;
    const reviewedDocument = typeof contract?.buildPath === 'function';
    if (handler.sideEffectClass !== 'read' || handler.executionAvailable === false || !contract
        || (!atlasProfile && !tiktokProfile && !facebookMarketplace && !reviewedDocument && !slug.startsWith('hackernews.'))) {
      reject('unsupported-document-contract');
    }
    const origin = handler.origin;
    const emptyAsMissing = reviewedDocument ? contract.emptyAsMissing : undefined;
    const anonymousDocument = reviewedDocument && contract.authStrategy === 'none';
    const recipe = {
      schemaVersion: 3, id: slug, origin, endpoint: contract.endpoint, method: 'GET',
      authStrategy: anonymousDocument ? 'none' : 'same-origin-cookie',
      params: structuredClone(handler.params),
      ...(emptyAsMissing ? { emptyAsMissing: [...emptyAsMissing] } : {}),
      request: {
        query: { ...contract.query },
        header: { Accept: atlasProfile ? atlasContextAccept : reviewedDocument ? contract.accept : 'text/html' }
      },
      responseDecoder: atlasProfile ? 'mongodb-current-user' : tiktokProfile ? contract.kind : facebookMarketplace ? 'facebook-marketplace-html' : reviewedDocument ? 'reviewed-document' : 'hackernews-html'
    };
    const samples = reviewedDocument ? sampleReadArguments(recipe.params, { emptyAsMissing })
      : sampleHtmlReadArguments(recipe.params);
    if (tiktokProfile) samples.push({ username: '@@/fixture.name/' });
    for (const args of samples) {
      const captured = await probeRequest(handler, args, origin);
      const bound = interpretRecipe(recipe, args, { trustedProvenance: 'bundled', tabOrigin: origin });
      if (!bound.success || !captured || captured.url !== bound.spec.url || captured.origin !== origin
          || captured.method !== 'GET' || captured.authStrategy !== recipe.authStrategy
          || (anonymousDocument && (captured.credentials !== 'omit' || bound.spec.credentials !== 'omit'))
          || captured.body != null
          || (!anonymousDocument && (atlasProfile || tiktokProfile || facebookMarketplace || reviewedDocument)
            ? captured.extract !== '@' : captured.extract != null)
          || (captured.followRedirects === true) !== (bound.spec.followRedirects === true)
          || captured.csrfSource || captured._authNeed || captured.authSource
          || captured.query && Object.keys(captured.query).length
          || !isDeepStrictEqual(captured.headers, bound.spec.headers)) {
        reject('document-request-parity');
      }
    }
    return { slug, status: 'candidate', recipe };
  } catch (error) {
    return { slug, status: 'unsupported', reason: error instanceof UnsupportedRead ? error.message : 'handler-probe-failed' };
  }
}

export async function compileYelpReadCandidate(slug, handler) {
  try {
    const contract = handler.responseContract;
    const origin = handler.origin;
    if (handler.sideEffectClass !== 'read' || handler.executionAvailable === false
        || contract?.kind !== 'yelp-read' || origin !== 'https://www.yelp.com' || !slug.startsWith('yelp.')) {
      reject('unsupported-yelp-read');
    }
    const recipe = {
      schemaVersion: 3, id: slug, origin, endpoint: contract.endpoint, method: 'GET', authStrategy: 'same-origin-cookie',
      params: structuredClone(handler.params),
      request: { query: { ...contract.query }, header: { Accept: contract.accept } },
      responseDecoder: contract.kind
    };
    const samples = slug === 'yelp.get_business' ? [{ alias: 'fixture-diner' }, { alias: "café-d'alex" }]
      : sampleReadArguments(recipe.params, { sampleBooleanCombinations: true });
    if (slug === 'yelp.search_businesses') {
      samples.push({ query: '', location: '', start: 0, price: '', open_now: false });
      samples.push({ query: 'fixture & brunch', location: 'Test City', start: 10, price: '1,2', open_now: true });
    } else if (slug === 'yelp.autocomplete') {
      samples.push({ prefix: 'fixture', location: '' });
    }
    for (const args of samples) {
      const captured = await probeRequest(handler, args, origin);
      const bound = interpretRecipe(recipe, args, { trustedProvenance: 'bundled', tabOrigin: origin });
      if (!bound.success || !captured || new URL(captured.url).href !== bound.spec.url || captured.origin !== origin
          || captured.method !== 'GET' || captured.authStrategy !== recipe.authStrategy || captured.extract !== '@'
          || captured.body != null || captured.followRedirects || captured.csrfSource || captured._authNeed || captured.authSource
          || captured.query && Object.keys(captured.query).length
          || !isDeepStrictEqual(captured.headers, bound.spec.headers)) {
        reject('yelp-read-request-parity');
      }
    }
    return { slug, status: 'candidate', recipe };
  } catch (error) {
    return { slug, status: 'unsupported', reason: error instanceof UnsupportedRead ? error.message : 'handler-probe-failed' };
  }
}

export async function compileDocumentReadCandidate(slug, handler, { samples } = {}) {
  try {
    const { documentRead: contract, origin } = handler;
    if (!contract || handler.sideEffectClass !== 'read' || handler.executionAvailable === false) {
      reject('unsupported-reviewed-document-contract');
    }
    const recipe = {
      schemaVersion: 3, id: slug, origin, endpoint: contract.endpoint, method: 'GET', authStrategy: 'same-origin-cookie',
      params: structuredClone(handler.params), request: { header: { Accept: contract.accept } },
      responseDecoder: 'reviewed-document'
    };
    for (const args of samples ?? sampleReadArguments(recipe.params)) {
      const captured = await probeRequest(handler, args, origin);
      const bound = interpretRecipe(recipe, args, { trustedProvenance: 'bundled', tabOrigin: origin });
      if (!bound.success || !captured || captured.url !== bound.spec.url || captured.origin !== origin
          || captured.method !== 'GET' || captured.authStrategy !== recipe.authStrategy
          || captured.body != null || captured.extract != null || captured.followRedirects
          || captured.csrfSource || captured._authNeed || captured.authSource
          || captured.credentials && captured.credentials !== 'include'
          || Object.keys(captured.query || {}).length
          || !isDeepStrictEqual(captured.headers, bound.spec.headers)) {
        reject('reviewed-document-request-parity');
      }
    }
    return { slug, status: 'candidate', recipe };
  } catch (error) {
    return { slug, status: 'unsupported', reason: error instanceof UnsupportedRead ? error.message : 'handler-probe-failed' };
  }
}

// Bound reads validate their own arguments, so the probe needs only one call with the
// required arguments and one with every argument.
function sampleBoundReadArguments(params) {
  const sample = property => {
    if (property.enum) return property.enum[0];
    const type = Array.isArray(property.type) ? property.type[0] : property.type;
    if (type === 'array') return Array.from({ length: Math.max(1, property.minItems || 1) }, () => sample(property.items || {}));
    if (type === 'object') return {};
    if (type === 'integer' || type === 'number') return Math.max(property.minimum ?? 1, Math.min(1, property.maximum ?? 1));
    if (type === 'boolean') return true;
    return 'fixture'.padEnd(property.minLength || 0, 'x').slice(0, property.maxLength);
  };
  const every = Object.fromEntries(Object.entries(params.properties).map(([name, property]) => [name, sample(property)]));
  return [Object.fromEntries((params.required || []).map(name => [name, every[name]])), every];
}

export async function compilePageReadCandidate(slug, handler, sampleArgs, tabOrigin = handler.boundRead?.exampleOrigin ?? handler.origin) {
  try {
    if (handler.boundRead) catalog.seedHeadHandlers();
    if (handler.sideEffectClass !== 'read' || handler.executionAvailable === false) reject('operation-is-not-a-read');
    const [namespace, ...actionParts] = slug.split('.');
    const action = actionParts.join('.');
    if (!namespace || !action || (actionParts.length > 1 && !handler.boundRead)) reject('unsupported-page-action');
    const origin = handler.origin;
    const params = structuredClone(handler.params || { type: 'object', properties: {} });
    if (params.type !== 'object' || !params.properties || params.additionalProperties !== false) {
      reject('unsupported-parameter-schema');
    }
    const recipe = {
      schemaVersion: 3, id: slug, origin, endpoint: '/', method: 'GET', authStrategy: 'none',
      params, pageRead: { namespace, action }
    };
    const samples = sampleArgs ?? handler.boundRead?.exampleArgs
      ?? (handler.boundRead ? sampleBoundReadArguments(params) : sampleReadArguments(params));
    if (!Array.isArray(samples) || samples.length === 0) reject('missing-page-read-samples');
    for (const args of samples) {
      const bound = interpretRecipe(recipe, args, { trustedProvenance: 'bundled', tabOrigin });
      if (!bound.success || !bound.pageRead) reject('invalid-page-recipe');
      for (const fixture of [{ success: true, data: { fixture: true } }, { success: false, code: 'RECIPE_LOGGED_OUT' }]) {
        let calls = 0;
        const result = await handler.handle(args, {
          origin: tabOrigin, tabId: 1, url: tabOrigin + '/',
          executeBoundSpec: async () => reject('mixed-page-read-transport'),
          executeBoundPageRead: async (request, tabId) => {
            calls++;
            if (tabId !== 1 || !isDeepStrictEqual(structuredClone(request), structuredClone(bound.pageRead))) {
              reject('page-read-request-parity');
            }
            return fixture;
          }
        });
        if (calls !== 1 || !isDeepStrictEqual(fixture, result)) reject('page-read-result-parity');
      }
    }
    return { slug, status: 'candidate', recipe };
  } catch (error) {
    return { slug, status: 'unsupported', reason: error instanceof UnsupportedRead ? error.message : 'handler-probe-failed' };
  }
}

async function readUnavailableReason(handler) {
  let attemptedTransport = false;
  const forbidTransport = async () => {
    attemptedTransport = true;
    reject('unavailable-handler-requested-transport');
  };
  try {
    const result = await handler.handle({}, {
      origin: handler.origin,
      executeBoundSpec: forbidTransport,
      executeBoundPageRead: forbidTransport
    });
    const reason = result?.reason || result?.code;
    if (!attemptedTransport && result?.success === false && typeof reason === 'string'
        && /^[A-Za-z][A-Za-z0-9_-]{0,95}$/.test(reason)) {
      return reason;
    }
  } catch (_error) {
    return null;
  }
  return null;
}

export async function compileCatalogReads(slugs = []) {
  const entries = new Map();
  for (const file of readdirSync(new URL('catalog/handlers/', root)).sort()) {
    if (!/^[a-z0-9-]+\.js$/.test(file)) continue;
    const handlers = require('../catalog/handlers/' + file);
    for (const [slug, handler] of Object.entries(handlers)) {
      if (handler?.sideEffectClass === 'read') entries.set(slug, handler);
    }
  }

  const results = [];
  for (const slug of slugs.length ? slugs : Array.from(entries.keys()).sort()) {
    const handler = entries.get(slug);
    let compile = compileReadCandidate;
    if (handler?.responseContract?.kind === 'yelp-read') compile = compileYelpReadCandidate;
    if (handler?.documentRead) compile = compileDocumentReadCandidate;
    if (handler?.boundRead) compile = compilePageReadCandidate;
    if (slug.startsWith('airbnb.') && handler?.persistedRead) compile = compileAirbnbReadCandidate;
    const result = handler ? await compile(slug, handler)
      : { slug, status: 'unsupported', reason: 'unknown-read-operation' };
    if (result.reason === 'handler-unavailable') result.unavailableReason = await readUnavailableReason(handler);
    results.push(result);
  }
  return results;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  console.log(JSON.stringify(await compileCatalogReads(process.argv.slice(2)), null, 2));
}
