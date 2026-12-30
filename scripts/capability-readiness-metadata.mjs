import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

// These read handlers intentionally fail closed and are outside the write ledger.
const guardedReads = [
  'tiktok.get_current_user',
  'tiktok.get_followers',
  'tiktok.get_following',
  'tiktok.get_for_you_feed',
  'tiktok.get_notifications',
  'tiktok.search_users',
  'tiktok.search_videos'
];

export function readExecutionPolicy(root) {
  const ledger = JSON.parse(readFileSync(join(root, 'catalog/write-activation-evidence.json'), 'utf8'));
  return {
    guardedSlugs: ledger.guardedWrites.map(row => row.slug).concat(guardedReads).sort(),
    activeWriteSlugs: ledger.activeWrites
      .filter(row => row.status === 'active' || row.status === 'legacy-active')
      .map(row => row.slug)
      .sort()
  };
}

export function readRecipeMigration(root) {
  const manifest = JSON.parse(readFileSync(join(root, 'catalog/recipe-migration.json'), 'utf8'));
  const ids = new Set();
  const operations = new Set();
  if (manifest.schemaVersion !== 1 || !Array.isArray(manifest.cohorts)) {
    throw new Error('Invalid recipe migration manifest');
  }
  for (const cohort of manifest.cohorts) {
    if (!/^[a-z0-9-]+$/.test(cohort.id) || ids.has(cohort.id) || typeof cohort.enabled !== 'boolean'
        || !Array.isArray(cohort.operations) || cohort.operations.length === 0) {
      throw new Error('Invalid recipe migration cohort');
    }
    ids.add(cohort.id);
    for (const slug of cohort.operations) {
      if (typeof slug !== 'string' || !/^[a-z0-9_]+(?:\.[A-Za-z0-9_]+)+$/.test(slug) || operations.has(slug)) {
        throw new Error('Invalid or duplicated recipe migration operation');
      }
      operations.add(slug);
    }
  }
  return manifest;
}

function runtimeBuild(root, catalogData) {
  const files = [
    'catalog/capability-smoke-inventory.json',
    'extension/background.js',
    'extension/config/service-denylist.json',
    'extension/lib/cfworker-json-schema.min.js',
    'extension/lib/jmespath.min.js',
    'extension/manifest.json',
    'extension/utils/consent-policy-store.js',
    'extension/utils/service-denylist.js',
    'extension/ws/mcp-bridge-client.js',
    'extension/ws/mcp-tool-dispatcher.js'
  ];
  for (const name of readdirSync(join(root, 'extension/utils'))) {
    if (name.startsWith('capability-') && name.endsWith('.js')) {
      files.push('extension/utils/' + name);
    }
  }
  // The parts that background.js loads: the worker's code, whichever file it is in.
  for (const name of readdirSync(join(root, 'extension/background'))) {
    if (name.endsWith('.js')) files.push('extension/background/' + name);
  }
  for (const name of readdirSync(join(root, 'extension/catalog/handlers'))) {
    if (name.endsWith('.js')) files.push('extension/catalog/handlers/' + name);
  }
  const hash = createHash('sha256');
  hash.update(JSON.stringify([catalogData.recipes, catalogData.descriptors, catalogData.executionPolicy, catalogData.migration]));
  for (const file of files.sort()) {
    hash.update(file + '\0');
    hash.update(createHash('sha256').update(readFileSync(join(root, file))).digest());
  }
  return hash.digest('hex');
}

export function selectReadVerification(entries, build, descriptors, now = Date.now()) {
  const reads = new Set(descriptors.filter(d => d.sideEffectClass === 'read').map(d => d.slug));
  const latest = new Map();
  for (const entry of entries) {
    if (!entry || typeof entry !== 'object') continue;
    const observedAt = Date.parse(entry.observedAt);
    if (entry.runtimeBuild !== build || !/^[a-f\d]{64}$/.test(entry.build)
      || entry.source !== 'chrome' || entry.route !== 'mcp:capabilities-invoke'
      || !reads.has(entry.operation) || !Number.isFinite(observedAt) || observedAt > now) continue;
    const previous = latest.get(entry.operation);
    // A failure wins when two observations have the same timestamp.
    if (!previous || observedAt > previous.observedAt
      || (observedAt === previous.observedAt && entry.outcome !== 'pass')) {
      latest.set(entry.operation, { observedAt, outcome: entry.outcome, tier: entry.tier });
    }
  }
  return {
    build,
    reads: Array.from(latest.entries())
      .filter(([, entry]) => entry.outcome === 'pass' && ['T0', 'T1a', 'T1b'].includes(entry.tier))
      .map(([slug, entry]) => ({ slug, tier: entry.tier, observedAt: new Date(entry.observedAt).toISOString() }))
      .sort((a, b) => a.slug.localeCompare(b.slug))
  };
}

export function buildReadVerification(root, catalogData) {
  const build = runtimeBuild(root, catalogData);
  const evidencePath = join(root, 'catalog/capability-read-evidence.ndjson');
  const entries = existsSync(evidencePath)
    ? readFileSync(evidencePath, 'utf8').split('\n').filter(line => line.trim()).map(line => JSON.parse(line))
    : [];
  return selectReadVerification(entries, build, catalogData.descriptors);
}
