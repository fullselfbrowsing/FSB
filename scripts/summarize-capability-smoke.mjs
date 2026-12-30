import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const retryable = new Set(['rate-limited', 'network-error', 'server-error', 'invoke-timeout', 'navigation-timeout']);
const unavailable = new Set(['not-found', 'retired', 'fallback-required', 'forbidden',
  'login-required', 'consent-required', 'read-policy-blocked', 'origin-mismatch']);
const unexpected = new Set(['runner-error', 'invoke-failed', 'bad-input', 'response-too-large', 'shape-mismatch']);

export function summarizeSmoke(entries, cases) {
  const observed = new Map();
  const expected = new Map(cases.map(entry => [entry.id, entry.slug]));
  for (const entry of entries) {
    if (!expected.has(entry.case) || expected.get(entry.case) !== entry.operation
      || entry.source !== 'chrome' || entry.route !== 'mcp:capabilities-invoke'
      || !/^[a-f0-9]{64}$/.test(entry.build) || !/^[a-f0-9]{64}$/.test(entry.runtimeBuild)
      || !Number.isFinite(Date.parse(entry.observedAt)) || observed.has(entry.case)) {
      throw new Error('Unexpected public Chrome evidence.');
    }
    if (entry.outcome !== 'pass' && !retryable.has(entry.outcome)
      && !unavailable.has(entry.outcome) && !unexpected.has(entry.outcome)) {
      throw new Error('Unrecognized public Chrome result.');
    }
    observed.set(entry.case, entry.outcome);
  }
  return cases.map(entry => {
    if (!/^[a-z0-9_-]+$/.test(entry.id) || !/^[a-z0-9_]+(?:\.[a-z0-9_]+)+$/.test(entry.slug)) {
      throw new Error('Invalid public smoke inventory entry.');
    }
    const outcome = observed.get(entry.id) ?? 'no-evidence';
    const category = retryable.has(outcome) ? 'retryable' : unavailable.has(outcome) ? 'unavailable' : outcome;
    return { operation: entry.slug, case: entry.id, outcome, category };
  });
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const inventory = JSON.parse(readFileSync(new URL('../catalog/capability-smoke-inventory.json', import.meta.url), 'utf8'));
  const entries = readFileSync(process.argv[2], 'utf8').split(/\r?\n/).filter(Boolean).map(line => JSON.parse(line));
  console.log('| Operation | Case | Outcome | Category |\n|---|---|---|---|');
  for (const row of summarizeSmoke(entries, inventory.publicCases)) {
    console.log(`| \`${row.operation}\` | ${row.case} | ${row.outcome} | ${row.category} |`);
  }
}
