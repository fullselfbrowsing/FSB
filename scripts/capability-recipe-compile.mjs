#!/usr/bin/env node

import { readFileSync, readdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { isDeepStrictEqual } from 'node:util';
import { runInThisContext } from 'node:vm';

const root = new URL('../', import.meta.url);
const require = createRequire(import.meta.url);
const supportedHeaderNames = new Map([
  ['accept', 'Accept'], ['x-requested-with', 'X-Requested-With'], ['x-spiferack', 'x-spiferack']
]);
const credentialKey = /(?:token|authorization|cookie|session|secret|password|(?:api|access|private)[_-]?key|signature)/i;
const cursorKeys = new Set(['nextpagetoken', 'pagetoken', 'cursor', 'next_cursor']);
const bootstrapFixtures = new Map([
  ['https://chatgpt.com/api/auth/session', { accessToken: 'fixture-token' }],
  ['https://claude.ai/api/organizations', [{ uuid: 'fixture-organization' }]],
  ['https://hub.docker.com/auth/profile', { username: 'fixture-user', token: 'fixture-token' }],
  ['https://www.figma.com/api/session/state', { meta: { users: [{ id: 'fixture-user' }], teams: [] } }]
]);
class UnsupportedRead extends Error {}

runInThisContext(readFileSync(new URL('extension/lib/cfworker-json-schema.min.js', root), 'utf8'));
require('../extension/utils/capability-recipe-schema.js');
require('../extension/utils/capability-auth-strategies.js');
const { interpretRecipe } = require('../extension/utils/capability-interpreter.js');

function reject(reason) {
  throw new UnsupportedRead(reason);
}

function sampleParam(name, property, variant, slot) {
  if (typeof property !== 'object' || property === null) reject('unsupported-parameter');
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

export function sampleReadArguments(params, { npmPackageName, emptyAsMissing, sampleStringArrays } = {}) {
  const names = Object.keys(params.properties);
  const sample = variant => Object.fromEntries(names.map((name, slot) => {
    const property = params.properties[name];
    if (sampleStringArrays && property.type === 'array' && property.items?.type === 'string'
      && !property.enum && !property.uniqueItems && (property.minItems || 0) <= 1 && property.maxItems !== 0) {
      return [name, [sampleParam(name, property.items, variant, slot)]];
    }
    const index = variant === 2 && (property.type !== 'string' || property.enum) ? 0 : variant;
    return [name, sampleParam(name, property, index, slot)];
  }));
  const variants = [sample(0), sample(1)];
  const required = new Set(params.required || []);
  const requiredOnly = Object.fromEntries(Object.entries(variants[0]).filter(([name]) => required.has(name)));
  const escaped = sample(2);
  if (npmPackageName) escaped[npmPackageName] = '@fixture/escaped &é% package';
  const empty = (emptyAsMissing || []).map(name => ({
    ...variants[0], [name]: params.properties[name]?.type === 'array' ? [] : ''
  }));
  return [...variants, requiredOnly, escaped, ...empty];
}

async function probeRequest(handler, args, origin) {
  const requests = [];
  await handler.handle(args, {
    origin,
    tabId: 1,
    url: origin + '/',
    executeBoundSpec: async spec => {
      requests.push(spec);
      // A successful bootstrap can reveal another request that an empty object hides.
      const data = structuredClone(bootstrapFixtures.get(spec?.url) ?? {});
      return { success: true, status: 200, data, text: JSON.stringify(data) };
    },
    executeBoundPageRead: async () => {
      requests.push(null);
      return { success: true, data: {} };
    }
  });
  if (requests.length !== 1) reject('requires-one-request');
  return requests[0];
}

async function capture(handler, args, origin) {
  const spec = await probeRequest(handler, args, origin);
  if (!spec || spec.method !== 'GET' || spec.body != null || spec.followRedirects || spec.csrfSource
      || spec.authSource || spec._authNeed || !['none', 'same-origin-cookie'].includes(spec.authStrategy)
      || spec.credentials && spec.credentials !== (spec.authStrategy === 'none' ? 'omit' : 'include')
      || spec.origin !== origin || spec.extract && spec.extract !== '@') reject('unsupported-request');
  const url = new URL(spec.url, origin);
  if (url.origin !== origin || url.protocol !== 'https:' || url.username || url.password || url.hash
      || spec.query && Object.keys(spec.query).length) reject('unsupported-target');
  const headers = {};
  for (const [name, value] of Object.entries(spec.headers || {})) {
    const allowedName = supportedHeaderNames.get(name.toLowerCase());
    if (!allowedName || typeof value !== 'string') reject('unsupported-header');
    headers[allowedName] = value;
  }
  const preferredType = headers.Accept?.split(/[;,]/, 1)[0].trim().toLowerCase();
  if (['text/html', 'application/xhtml+xml', 'text/plain'].includes(preferredType)) {
    reject('requires-non-json-response-adapter');
  }
  const query = Object.fromEntries(url.searchParams);
  if (Object.keys(query).length !== Array.from(url.searchParams).length) reject('repeated-query-key');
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

export async function compileReadCandidate(slug, handler, options = {}) {
  try {
    if (handler.sideEffectClass !== 'read') reject('operation-is-not-a-read');
    if (handler.executionAvailable === false) reject('handler-unavailable');
    const { origin = handler.origin, tenantFamily, expectedShape, responseShape, extract = '@', pagination,
      emptyAsMissing, npmPackageName, omitEmptyQuery } = options;
    const params = structuredClone(handler.params || { type: 'object', properties: {} });
    if (params.type !== 'object' || !params.properties) reject('unsupported-parameter-schema');
    params.additionalProperties = false;
    const names = Object.keys(params.properties);
    if (names.length > 32 || names.some(name => !/^[A-Za-z_][A-Za-z0-9_]{0,63}$/.test(name))) {
      reject('unsupported-parameter-schema');
    }
    const required = new Set(params.required || []);
    const samples = sampleReadArguments(params, options);
    const args = samples.slice(0, 2);
    const requests = await Promise.all(samples.map(input => capture(handler, input, origin)));
    const [first, second, omitted] = requests;

    const used = new Set();
    const paths = [first, second, omitted].map(item => item.url.pathname.split('/'));
    if (paths.some(path => path.length !== paths[0].length)) reject('varying-path');
    const endpoint = paths[0].map((part, i) => {
      const values = [part, paths[1][i]];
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
        if (!required.has(name)) reject('optional-path-parameter');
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
      const name = matchInput([value, second.query[key]], names, ...args);
      if (name) {
        used.add(name);
        const optional = !required.has(name) && !Object.hasOwn(omitted.query, key);
        if (!required.has(name) && !optional) addDefault(params, name, omitted.query[key]);
        query[key] = '{{' + name + (optional ? '?' : '') + '}}';
      } else {
        if (cursorKeys.has(key.toLowerCase())) reject('constant-cursor');
        if (value !== second.query[key] || value !== omitted.query[key]) reject('transformed-query');
        query[key] = value;
      }
    }
    if (names.some(name => !used.has(name))) reject('unused-sampled-parameter');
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
      request: { query, header: first.headers },
      extract
    };
    if (tenantFamily) recipe.tenantFamily = tenantFamily;
    if (npmPackageName) recipe.request.npmPackageName = npmPackageName;
    if (omitEmptyQuery) {
      recipe.request.omitEmptyQuery = omitEmptyQuery;
      for (const key of omitEmptyQuery) {
        const name = /^\{\{([A-Za-z_][A-Za-z0-9_]*)\??\}\}$/.exec(query[key])?.[1];
        if (!name || params.properties[name]?.type !== 'string') reject('invalid-empty-query-parameter');
        const sample = { ...args[0], [name]: '' };
        samples.push(sample);
        requests.push(await capture(handler, sample, origin));
      }
    }
    if (emptyAsMissing) recipe.emptyAsMissing = emptyAsMissing;
    if (responseShape) recipe.responseShape = responseShape;
    if (expectedShape) recipe.expectedShape = expectedShape;
    if (pagination) recipe.pagination = pagination;

    if (requests.some(item => item.auth !== first.auth || !isDeepStrictEqual(item.headers, first.headers))) {
      reject('varying-transport');
    }
    for (const [i, sample] of samples.entries()) {
      const bound = interpretRecipe(recipe, sample, { trustedProvenance: 'bundled', tabOrigin: origin });
      if (!bound.success) reject('invalid-recipe');
      if (bound.spec.url !== requests[i].url.href) reject('request-parity');
    }
    return { slug, status: 'candidate', recipe };
  } catch (error) {
    return { slug, status: 'unsupported', reason: error instanceof UnsupportedRead ? error.message : 'handler-probe-failed' };
  }
}

function bindGraphqlVariables(first, second, omitted, [arg1, arg2], params, used) {
  return Object.fromEntries(Object.entries(first).map(([key, value]) => {
    const matched = Object.keys(params.properties).filter(name => isDeepStrictEqual(arg1[name], value)
      && isDeepStrictEqual(arg2[name], second?.[key]));
    if (matched.length === 0 && value && typeof value === 'object' && !Array.isArray(value)) {
      return [key, bindGraphqlVariables(value, second?.[key], omitted?.[key], [arg1, arg2], params, used)];
    }
    if (matched.length !== 1) reject('unsupported-graphql-variable');
    const [name] = matched;
    const required = (params.required || []).includes(name);
    const optional = !required && !Object.hasOwn(omitted || {}, key);
    if (!required && !optional) addDefault(params, name, String(omitted[key]));
    used.add(name);
    return [key, '{{' + name + (optional ? '?' : '') + '}}'];
  }));
}

export async function compileLeetCodeRead(slug, handler, options = {}) {
  try {
    const origin = 'https://leetcode.com';
    const endpoint = '/graphql/';
    const contract = handler.queryContract;
    const csrfSource = { from: 'cookie', selector: 'csrftoken', header: 'x-csrftoken' };
    const header = { Accept: 'application/json', 'Content-Type': 'application/json' };
    const operationName = /^query\s+([A-Za-z_][A-Za-z0-9_]*)\b/.exec(contract?.query)?.[1];
    if (!slug.startsWith('leetcode.') || handler.sideEffectClass !== 'read' || handler.origin !== origin
        || !operationName || !/^[A-Za-z_][A-Za-z0-9_]*$/.test(contract.responseKey)) {
      reject('unsupported-graphql-contract');
    }
    const params = structuredClone(handler.params);
    params.additionalProperties = false;
    const samples = sampleReadArguments(params, options);
    const payloads = await Promise.all(samples.map(async args => {
      const spec = await probeRequest(handler, args, origin);
      const payload = JSON.parse(spec.body);
      if (spec.url !== origin + endpoint || spec.origin !== origin || spec.method !== 'POST'
          || spec.authStrategy !== 'same-origin-cookie' || spec.extract !== 'data'
          || spec.followRedirects || spec.authSource || spec._authNeed || Object.keys(spec.query || {}).length
          || spec.credentials && spec.credentials !== 'include'
          || !isDeepStrictEqual(spec.csrfSource, csrfSource) || !isDeepStrictEqual(spec.headers, header)
          || !isDeepStrictEqual(payload, { query: contract.query, variables: payload.variables })) {
        reject('unsupported-graphql-transport');
      }
      return payload.variables;
    }));
    const [first, second, omitted] = payloads;
    const used = new Set();
    const variables = bindGraphqlVariables(first, second, omitted, samples, params, used);
    if (Object.keys(params.properties).some(name => !used.has(name))) reject('unused-sampled-parameter');
    const dataShape = "type(@) == 'object' && type(error) != 'string' && type(message) != 'string'"
      + " && type(errors) != 'array' && contains(keys(@), '" + contract.responseKey + "')";
    const recipe = {
      schemaVersion: 3, id: slug, origin, endpoint, method: 'POST', authStrategy: 'same-origin-cookie', params,
      request: { header, csrf: 'leetcode-cookie', graphql: { operationName, query: contract.query, variables } },
      extract: 'data',
      responseShape: 'data | (' + dataShape + (contract.requiresSignedIn ? ' && userStatus.isSignedIn == `true`' : '') + ')'
    };
    if (options.emptyAsMissing) recipe.emptyAsMissing = options.emptyAsMissing;
    for (const [index, args] of samples.entries()) {
      const bound = interpretRecipe(recipe, args, { trustedProvenance: 'bundled', tabOrigin: origin });
      if (!bound.success || bound.spec.url !== origin + endpoint || !isDeepStrictEqual(bound.spec.csrfSource, csrfSource)
          || !isDeepStrictEqual(JSON.parse(bound.spec.body), { operationName, query: contract.query, variables: payloads[index] })) {
        reject('graphql-request-parity');
      }
    }
    return { slug, status: 'candidate', recipe };
  } catch (error) {
    return { slug, status: 'unsupported', reason: error instanceof UnsupportedRead ? error.message : 'handler-probe-failed' };
  }
}

export async function compilePageReadCandidate(slug, handler) {
  try {
    if (handler.sideEffectClass !== 'read' || handler.executionAvailable === false) reject('operation-is-not-a-read');
    const [namespace, action, extra] = slug.split('.');
    if (!namespace || !action || extra) reject('unsupported-page-action');
    const origin = handler.origin;
    const params = structuredClone(handler.params || { type: 'object', properties: {} });
    if (params.type !== 'object' || !params.properties || params.additionalProperties !== false) {
      reject('unsupported-parameter-schema');
    }
    const recipe = {
      schemaVersion: 3, id: slug, origin, endpoint: '/', method: 'GET', authStrategy: 'none',
      params, pageRead: { namespace, action }
    };
    for (const args of sampleReadArguments(params)) {
      const bound = interpretRecipe(recipe, args, { trustedProvenance: 'bundled', tabOrigin: origin });
      if (!bound.success || !bound.pageRead) reject('invalid-page-recipe');
      for (const fixture of [{ success: true, data: { fixture: true } }, { success: false, code: 'RECIPE_LOGGED_OUT' }]) {
        let calls = 0;
        const result = await handler.handle(args, {
          origin, tabId: 1, url: origin + '/',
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
    results.push(handler ? await compileReadCandidate(slug, handler)
      : { slug, status: 'unsupported', reason: 'unknown-read-operation' });
  }
  return results;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  console.log(JSON.stringify(await compileCatalogReads(process.argv.slice(2)), null, 2));
}
