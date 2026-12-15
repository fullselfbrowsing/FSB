import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { isDeepStrictEqual } from 'node:util';
import { buildReadVerification, readRecipeMigration } from './capability-readiness-metadata.mjs';
import { compileCatalogReads } from './capability-recipe-compile.mjs';
import { loadCatalog, reportReadiness } from './report-t1-readiness.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(import.meta.url);
const readJson = path => JSON.parse(readFileSync(path, 'utf8'));
const slugPattern = /^[a-zA-Z0-9_]+(?:\.[a-zA-Z0-9_]+)+$/;
const digestPattern = /^[a-f0-9]{64}$/;

function validateBaseline(baseline) {
  const operations = baseline?.operations;
  if (baseline?.schemaVersion !== 1 || !Array.isArray(operations) || !operations.length
    || !Number.isInteger(baseline.minimumPercent) || baseline.minimumPercent < 1 || baseline.minimumPercent > 100
    || !/^[a-f0-9]{7,40}$/.test(baseline.sourceCommit)
    || operations.some(slug => !slugPattern.test(slug)) || new Set(operations).size !== operations.length) {
    throw new Error('Invalid eligible read migration baseline.');
  }
  const digest = createHash('sha256').update([...operations].sort().join('\n') + '\n').digest('hex');
  if (digest !== baseline.slugDigest) throw new Error('The eligible read migration baseline digest does not match.');
}

function groupEvidence(entries, now) {
  const groups = new Map();
  for (const entry of entries) {
    if (!entry || typeof entry !== 'object') continue;
    const stamp = Date.parse(entry.observedAt);
    if (entry.source !== 'chrome' || entry.route !== 'mcp:capabilities-invoke'
      || !slugPattern.test(entry.operation) || !digestPattern.test(entry.runtimeBuild) || !digestPattern.test(entry.build)
      || !Number.isFinite(stamp) || stamp > now || !/^[a-z][a-z-]*$/.test(entry.outcome)) continue;
    if (!groups.has(entry.operation)) groups.set(entry.operation, []);
    groups.get(entry.operation).push({
      runtimeBuild: entry.runtimeBuild, outcome: entry.outcome, tier: entry.tier,
      observedAt: new Date(stamp).toISOString()
    });
  }
  return groups;
}

function latestObservation(entries) {
  return entries.reduce((latest, entry) => {
    if (!latest || entry.observedAt > latest.observedAt
      || (entry.observedAt === latest.observedAt && entry.outcome !== 'pass')) return entry;
    return latest;
  }, null);
}

export function buildMigrationAudit({
  baseline, manifest, inventory, readiness, verification, evidence, compilerResults = [],
  legacyHandlers = new Set(), now = Date.now()
}) {
  validateBaseline(baseline);
  const eligible = new Set(baseline.operations);
  const cohorts = new Map(manifest.cohorts.flatMap(cohort => cohort.operations.map(slug => [slug, cohort])));
  const compilerBySlug = new Map(compilerResults.map(result => [result.slug, result]));
  const verified = new Map(verification.reads.map(entry => [entry.slug, entry]));
  const publicOperations = new Set(inventory.publicCases.map(entry => entry.slug));
  const authorizedOperations = new Set(inventory.accountCases.map(entry => entry.slug));
  const observations = groupEvidence(evidence, now);

  const rows = readiness.rows.map(row => {
    const cohort = cohorts.get(row.slug);
    const inBaseline = eligible.has(row.slug);
    const fixtureParity = !!cohort;
    const recipeActive = !!cohort?.enabled && row.sideEffectClass === 'read' && row.hasRecipeProof
      && ['verified', 'unverified'].includes(row.executionStatus) && ['T0', 'T1b'].includes(row.resolvedTier);
    const history = observations.get(row.slug) || [];
    const current = history.filter(entry => entry.runtimeBuild === verification.build);
    const currentObservation = latestObservation(current);
    const observation = latestObservation(history);
    const proof = verified.get(row.slug);
    const browserVerified = row.sideEffectClass === 'read' && row.executionStatus === 'verified'
      && currentObservation?.outcome === 'pass' && currentObservation.tier === row.resolvedTier
      && proof?.tier === row.resolvedTier && proof.observedAt === currentObservation.observedAt;
    const dates = browserVerified
      ? [...new Set(current.filter(entry => entry.outcome === 'pass' && entry.tier === row.resolvedTier)
        .map(entry => entry.observedAt.slice(0, 10)))].sort()
      : [];
    let browserStatus;
    if (row.sideEffectClass !== 'read') browserStatus = 'out-of-scope';
    else if (row.executionStatus === 'not-invocable') browserStatus = 'not-invocable';
    else if (browserVerified) browserStatus = 'verified';
    else if (currentObservation && currentObservation.outcome !== 'pass') browserStatus = 'recorded-failure';
    else if (observation && observation.runtimeBuild !== verification.build) browserStatus = 'stale-evidence';
    else if (publicOperations.has(row.slug)) browserStatus = 'pending-public-smoke';
    else if (authorizedOperations.has(row.slug) || (row.runtimeOrigin && row.originClass !== 'denied')) {
      browserStatus = 'pending-authorized-origin';
    } else browserStatus = 'pending-review';

    const compilerResult = compilerBySlug.get(row.slug);
    let migrationStatus;
    if (!inBaseline) migrationStatus = 'outside-baseline';
    else if (recipeActive && fixtureParity) migrationStatus = 'recipe-active';
    else if (row.executionStatus === 'not-invocable') migrationStatus = 'unavailable';
    else if (cohort?.enabled === false) migrationStatus = 'rolled-back';
    else if (compilerResult?.status === 'candidate') migrationStatus = 'needs-contract-review';
    else if (compilerResult?.status === 'unsupported') migrationStatus = 'needs-recipe-binding';
    else migrationStatus = 'needs-compiler-review';

    return {
      slug: row.slug,
      app: row.app,
      service: row.service,
      sideEffectClass: row.sideEffectClass,
      originClass: row.originClass,
      executionStatus: row.executionStatus,
      nextAction: row.nextAction ?? null,
      route: row.resolvedTier,
      inBaseline, cohort: cohort?.id ?? null, fixtureParity, recipeActive, browserStatus, migrationStatus,
      compilerReason: compilerResult?.reason ?? null,
      ...(migrationStatus === 'unavailable' ? { unavailableReason: compilerResult?.unavailableReason ?? null } : {}),
      latestBrowserObservation: observation,
      currentBrowserObservation: currentObservation,
      passingDates: dates,
      hasLegacyHandler: legacyHandlers.has(row.slug),
      retirementEligible: inBaseline && !!(fixtureParity && recipeActive && browserVerified && legacyHandlers.has(row.slug))
    };
  });

  const byApp = new Map();
  for (const row of rows) {
    if (!byApp.has(row.app)) byApp.set(row.app, []);
    byApp.get(row.app).push(row);
  }
  const apps = inventory.apps.map(entry => {
    const appRows = byApp.get(entry.app) || [];
    const statuses = Object.create(null);
    for (const row of appRows) {
      if (row.sideEffectClass === 'read') statuses[row.browserStatus] = (statuses[row.browserStatus] || 0) + 1;
    }
    return {
      app: entry.app,
      services: entry.services,
      statuses,
      pendingReason: entry.pendingReason ?? null,
      candidateSlug: entry.candidateSlug ?? null
    };
  });
  const activeCount = rows.filter(row => row.inBaseline && row.recipeActive && row.fixtureParity).length;
  const targetCount = Math.ceil(baseline.operations.length * baseline.minimumPercent / 100);
  const migrationStatuses = {};
  for (const row of rows) {
    if (row.inBaseline) migrationStatuses[row.migrationStatus] = (migrationStatuses[row.migrationStatus] || 0) + 1;
  }
  return {
    schemaVersion: 1,
    runtimeBuild: verification.build,
    baseline: {
      commit: baseline.sourceCommit,
      digest: baseline.slugDigest,
      eligibleReads: baseline.operations.length,
      minimumPercent: baseline.minimumPercent,
      targetCount
    },
    totals: {
      activeRecipesWithParity: activeCount,
      targetMet: activeCount >= targetCount,
      remainingToTarget: Math.max(0, targetCount - activeCount),
      migrationStatuses,
      verifiedReadOperations: rows.filter(row => row.browserStatus === 'verified').length,
      repeatedVerifiedReadOperations: rows.filter(row => row.passingDates.length >= 2).length,
      pendingAuthorizedReads: rows.filter(row => row.browserStatus === 'pending-authorized-origin').length,
      nonInvocableReads: rows.filter(row => row.browserStatus === 'not-invocable').length,
      retirementEligible: rows.filter(row => row.retirementEligible).length
    },
    apps,
    operations: rows
  };
}

async function runAudit() {
  const manifest = readRecipeMigration(root);
  const catalog = loadCatalog();
  if (!isDeepStrictEqual(catalog.migration, manifest)) {
    throw new Error('The packaged migration inventory is stale. Regenerate the extension package first.');
  }
  const readiness = reportReadiness(catalog);
  const { resolve: resolveCapability } = require('../extension/utils/capability-catalog.js');
  const legacyHandlers = new Set(readiness.rows.filter(row => {
    const route = resolveCapability(row.slug, row.runtimeOrigin);
    return !!route?.legacyHandler;
  }).map(row => row.slug));
  const evidence = readFileSync(join(root, 'catalog/capability-read-evidence.ndjson'), 'utf8')
    .split(/\r?\n/).filter(Boolean).map(line => JSON.parse(line));
  const baseline = readJson(join(root, 'catalog/recipe-migration-baseline.json'));
  const selected = new Set(manifest.cohorts.flatMap(cohort => cohort.operations));
  const backlog = baseline.operations.filter(slug => !selected.has(slug));
  const compilerResults = backlog.length ? await compileCatalogReads(backlog) : [];
  return buildMigrationAudit({
    baseline,
    manifest,
    inventory: readJson(join(root, 'catalog/capability-smoke-inventory.json')),
    readiness,
    verification: buildReadVerification(root, catalog),
    evidence, compilerResults, legacyHandlers
  });
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  console.log(JSON.stringify(await runAudit(), null, 2));
}
