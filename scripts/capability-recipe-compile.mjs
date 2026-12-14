#!/usr/bin/env node

import { readFileSync, readdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { isDeepStrictEqual } from 'node:util';
import { runInThisContext } from 'node:vm';

const root = new URL('../', import.meta.url);
const require = createRequire(import.meta.url);
const supportedHeaderNames = new Map([['accept', 'Accept'], ['x-requested-with', 'X-Requested-With']]);
const credentialKey = /(?:token|authorization|cookie|session|secret|password|(?:api|access|private)[_-]?key|signature)/i;
const cursorKeys = new Set(['nextpagetoken', 'pagetoken', 'cursor', 'next_cursor']);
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

export function sampleReadArguments(params) {
  const names = Object.keys(params.properties);
  const sample = variant => Object.fromEntries(names.map((name, slot) => {
    const property = params.properties[name];
    const index = variant === 2 && (property.type !== 'string' || property.enum) ? 0 : variant;
    return [name, sampleParam(name, property, index, slot)];
  }));
  const variants = [sample(0), sample(1)];
  const required = new Set(params.required || []);
  const requiredOnly = Object.fromEntries(Object.entries(variants[0]).filter(([name]) => required.has(name)));
  return [...variants, requiredOnly, sample(2)];
}

async function capture(handler, args, origin) {
  const requests = [];
  await handler.handle(args, {
    origin,
    tabId: 1,
    url: origin + '/',
    executeBoundSpec: async spec => {
      requests.push(spec);
      return { success: true, status: 200, data: {}, text: '{}' };
    },
    executeBoundPageRead: async () => {
      requests.push(null);
      return { success: true, data: {} };
    }
  });
  if (requests.length !== 1) reject('requires-one-request');
  const spec = requests[0];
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
    const { origin = handler.origin, tenantFamily, expectedShape, responseShape, extract = '@', pagination, emptyAsMissing } = options;
    const params = structuredClone(handler.params || { type: 'object', properties: {} });
    if (params.type !== 'object' || !params.properties) reject('unsupported-parameter-schema');
    params.additionalProperties = false;
    const names = Object.keys(params.properties);
    if (names.length > 32 || names.some(name => !/^[A-Za-z_][A-Za-z0-9_]{0,63}$/.test(name))) {
      reject('unsupported-parameter-schema');
    }
    const required = new Set(params.required || []);
    const samples = sampleReadArguments(params);
    const args = samples.slice(0, 2);
    for (const name of emptyAsMissing || []) samples.push({ ...args[0], [name]: '' });
    const requests = await Promise.all(samples.map(input => capture(handler, input, origin)));
    const [first, second, omitted] = requests;
    if (requests.slice(1).some(item => item.auth !== first.auth
      || JSON.stringify(item.headers) !== JSON.stringify(first.headers))) reject('varying-transport');

    const used = new Set();
    const paths = [first, second, omitted].map(item => item.url.pathname.split('/'));
    if (paths.some(path => path.length !== paths[0].length)) reject('varying-path');
    const endpoint = paths[0].map((part, i) => {
      const values = [part, paths[1][i]];
      let name = matchInput(values.map(decodeURIComponent), names, ...args);
      let suffix = '';
      if (!name && values.every(value => value.endsWith('.json'))) {
        suffix = '.json';
        name = matchInput(values.map(value => decodeURIComponent(value.slice(0, -suffix.length))), names, ...args);
      }
      if (name) {
        if (!required.has(name)) reject('optional-path-parameter');
        used.add(name);
        return '{{' + name + '}}' + suffix;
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
    if (emptyAsMissing) recipe.emptyAsMissing = emptyAsMissing;
    if (responseShape) recipe.responseShape = responseShape;
    if (expectedShape) recipe.expectedShape = expectedShape;
    if (pagination) recipe.pagination = pagination;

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
