import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import { selectReadVerification } from '../scripts/capability-readiness-metadata.mjs';
import {
  applyDescriptorOverride, readDescriptorOverrides, validateDescriptorOverrides, verifyDescriptorOverrides
} from '../scripts/lib/capability-catalog-overrides.mjs';
import { buildMigrationAudit } from '../scripts/report-capability-migration-audit.mjs';
import { compileCatalogReads } from '../scripts/capability-recipe-compile.mjs';
import { summarizeSmoke } from '../scripts/summarize-capability-smoke.mjs';
import { checkCatalogConformance, verifyRecipeContracts } from '../scripts/verify-capability-conformance.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const readJson = path => JSON.parse(readFileSync(join(root, path), 'utf8'));
const chromeHash = 'a'.repeat(64);
const runtimeHash = 'b'.repeat(64);
const staleHash = 'c'.repeat(64);
const later = '2026-12-13T00:00:00.000Z';

function chrome(operation, outcome, observedAt, overrides = {}) {
  return {
    operation, outcome, observedAt, build: chromeHash, runtimeBuild: runtimeHash,
    route: 'mcp:capabilities-invoke', source: 'chrome', tier: 'T1b', ...overrides
  };
}

test('each bundled migration contract and the pinned baseline match the tracked catalog', () => {
  const { failures, contracts, overrides } = checkCatalogConformance(root);
  assert.deepEqual(failures, []);
  assert.ok(contracts > 0);
  assert.ok(overrides > 0);
  const baseline = readJson('catalog/recipe-migration-baseline.json');
  assert.equal(baseline.operations.length, 1166);
  // The full-coverage milestone keeps the original operation inventory.
  assert.equal(baseline.minimumPercent, 100);
});

test('the compiler reports dispositions for retired and unconfirmed reads without executing requests', async t => {
  // A retired read can get a new route, so the retired example is a fixture and not a shipped read.
  const handlers = createRequire(import.meta.url)('../catalog/handlers/cloudflare.js');
  handlers['cloudflare.retired_fixture'] = { sideEffectClass: 'read', executionAvailable: false,
    handle: async () => ({ success: false, code: 'RECIPE_ENDPOINT_RETIRED' }) };
  t.after(() => { delete handlers['cloudflare.retired_fixture']; });
  const results = await compileCatalogReads(['cloudflare.retired_fixture', 'clickup.get_current_user', 'etsy.list_orders']);
  assert.deepEqual(results.map(result => [result.status, result.reason, result.unavailableReason]), [
    ['unsupported', 'handler-unavailable', 'RECIPE_ENDPOINT_RETIRED'],
    ['candidate', undefined, undefined],
    ['unsupported', 'handler-unavailable', 'etsy-read-transport-unconfirmed']
  ]);
});

test('offline conformance detects vendor endpoint, query-name, and GraphQL changes', () => {
  const spec = readJson('catalog/recipe-vendor-contracts.json');
  const recipe = readJson('catalog/recipes/pilot/jira.search_issues.json');
  const descriptors = [{ slug: recipe.id, sideEffectClass: 'read' }];
  const manifest = { cohorts: [{ id: 'pilot', enabled: true, operations: [recipe.id] }] };
  const subset = { ...spec, contracts: { [recipe.id]: spec.contracts[recipe.id] } };
  assert.deepEqual(verifyRecipeContracts([recipe], descriptors, manifest, subset), []);
  const broken = {
    ...recipe, endpoint: '/rest/api/3/search',
    request: { ...recipe.request, query: { ...recipe.request.query, startAt: 5 } }
  };
  const failures = verifyRecipeContracts([broken], descriptors, manifest, subset);
  assert.match(failures.join('\n'), /endpoint differs/);
  assert.match(failures.join('\n'), /query names differ/);
  assert.match(verifyRecipeContracts([{ ...recipe, tenantFamily: undefined }], descriptors, manifest, subset).join('\n'),
    /tenant.*differs/);

  const org = readJson('catalog/recipes/cohorts/newrelic.get_organization.json');
  const orgManifest = { cohorts: [{ id: 'approved-post', enabled: true, operations: [org.id] }] };
  const orgSpec = { ...spec, contracts: { [org.id]: spec.contracts[org.id] } };
  const orgDescriptors = [{ slug: org.id, sideEffectClass: 'read' }];
  assert.deepEqual(verifyRecipeContracts([org], orgDescriptors, orgManifest, orgSpec), []);
  org.request.graphql.variables = { cursor: 'changed' };
  assert.match(verifyRecipeContracts([org], orgDescriptors, orgManifest, orgSpec).join('\n'), /outside the reviewed read contract/);
});

test('reviewed overrides cannot rewrite slug, origin service, or side-effect class', () => {
  for (const name of ['slug', 'service', 'sideEffectClass']) {
    const input = {
      schemaVersion: 1, overrides: { 'example.read': { reason: 'Fixture', changes: { [name]: 'changed' } } }
    };
    assert.throws(() => validateDescriptorOverrides(input), /Invalid reviewed descriptor override/);
  }
  const original = {
    slug: 'example.read', service: 'example.com', sideEffectClass: 'read',
    provenance: { source: 'opentabs', sha: 'old', license: 'MIT', signals: { httpMethod: 'GET' } }
  };
  const changes = { provenance: { source: 'fsb', sourcePath: 'catalog/handlers/example.js' } };
  assert.deepEqual(applyDescriptorOverride(original, { changes }).provenance, {
    ...changes.provenance, signals: { httpMethod: 'GET' }
  });
  assert.equal(original.provenance.sha, 'old');
});

test('fresh OpenTabs import applies the reviewed overrides before emitting', () => {
  const sandbox = mkdtempSync(join(tmpdir(), 'fsb-reviewed-descriptors-'));
  try {
    const run = spawnSync(process.execPath, ['--import', 'tsx', 'scripts/import-opentabs-catalog.mjs'], {
      cwd: root, env: { ...process.env, FSB_OUTPUT_DIR: sandbox }, encoding: 'utf8', timeout: 30_000
    });
    assert.equal(run.status, 0, run.error?.message || run.stderr);
    const descriptors = readdirSync(sandbox).filter(name => name.endsWith('.json'))
      .map(name => JSON.parse(readFileSync(join(sandbox, name), 'utf8')));
    const overrides = readDescriptorOverrides(root);
    assert.deepEqual(verifyDescriptorOverrides(descriptors, overrides), []);
    const jira = descriptors.find(row => row.slug === 'jira.search_issues');
    assert.equal(jira.backing, 'recipe');
    assert.ok(Object.hasOwn(jira.params.properties, 'next_page_token'));
    assert.ok(!Object.hasOwn(jira.params.properties, 'start_at'));
  } finally {
    rmSync(sandbox, { recursive: true, force: true });
  }
});

test('public smoke summary distinguishes transient, unavailable, and never observed', () => {
  const cases = ['rate', 'network', 'retired', 'missing'].map(id => ({ id, slug: 'example.' + id }));
  const topics = new Map([['rate', 'rate-limited'], ['network', 'network-error'], ['retired', 'retired']]);
  const entries = cases.filter(entry => topics.has(entry.id)).map(entry =>
    chrome(entry.slug, topics.get(entry.id), later, { case: entry.id }));
  assert.deepEqual(summarizeSmoke(entries, cases).map(row => row.category),
    ['retryable', 'retryable', 'unavailable', 'no-evidence']);
  assert.throws(() => summarizeSmoke([...entries, entries[0]], cases), /Unexpected public Chrome evidence/);
  assert.throws(() => summarizeSmoke([{ ...entries[0], source: 'fixture' }], cases), /Unexpected public Chrome evidence/);
});

test('migration audit requires current build and recipe tier for retirement', () => {
  const operations = ['demo.old', 'demo.pending', 'demo.active', 'demo.blocked', 'demo.disabled', 'demo.failed'];
  const baseline = {
    schemaVersion: 1, operations, minimumPercent: 80, sourceCommit: 'bfffd0a08',
    slugDigest: createHash('sha256').update([...operations].sort().join('\n') + '\n').digest('hex')
  };
  const manifest = { cohorts: [
    { id: 'approved', enabled: true, operations: operations.filter(slug => slug !== 'demo.disabled') },
    { id: 'rollback', enabled: false, operations: ['demo.disabled'] }
  ] };
  const evidence = [
    chrome('demo.old', 'pass', '2026-12-09T00:00:00.000Z', { runtimeBuild: staleHash }),
    chrome('demo.active', 'pass', '2026-12-11T00:00:00.000Z'),
    chrome('demo.active', 'pass', '2026-12-12T00:00:00.000Z'),
    chrome('demo.failed', 'pass', '2026-12-11T00:00:00.000Z'),
    chrome('demo.failed', 'rate-limited', '2026-12-12T00:00:00.000Z'),
    chrome('demo.blocked', 'pass', '2026-12-12T00:00:00.000Z'),
    chrome('demo.disabled', 'pass', '2026-12-12T00:00:00.000Z', { tier: 'T1a' })
  ];
  const readiness = { rows: operations.map(slug => ({
    slug, app: 'demo', service: 'example.com', runtimeOrigin: 'https://example.com',
    sideEffectClass: 'read', originClass: 'standard', hasRecipeProof: true, resolvedTier: 'T1b',
    executionStatus: slug === 'demo.active' ? 'verified' : slug === 'demo.blocked' ? 'not-invocable' : 'unverified'
  })) };
  const verification = selectReadVerification(evidence, runtimeHash, readiness.rows, Date.parse(later));
  const audit = buildMigrationAudit({
    baseline, manifest, readiness, verification, evidence, legacyHandlers: new Set(operations),
    inventory: { apps: [{ app: 'demo', services: ['example.com'] }], publicCases: [], accountCases: [] },
    compilerResults: [{ slug: 'demo.disabled', status: 'candidate' }], now: Date.parse(later)
  });
  assert.deepEqual(audit.operations.map(row => row.browserStatus), [
    'stale-evidence', 'pending-authorized-origin', 'verified', 'not-invocable',
    'pending-authorized-origin', 'recorded-failure'
  ]);
  assert.deepEqual(audit.operations.filter(row => row.retirementEligible).map(row => row.slug), ['demo.active']);
  assert.equal(audit.totals.activeRecipesWithParity, 4);
  assert.equal(audit.totals.targetMet, false);
  assert.equal(audit.totals.remainingToTarget, 1);
  assert.equal(audit.operations.find(row => row.slug === 'demo.disabled').migrationStatus, 'rolled-back');
  assert.equal(audit.totals.repeatedVerifiedReadOperations, 1);
  assert.equal(audit.baseline.targetCount, 5);
  assert.equal(audit.totals.pendingAuthorizedReads, 2);
  assert.deepEqual(audit.operations.find(row => row.slug === 'demo.active').passingDates, ['2026-12-11', '2026-12-12']);
});
