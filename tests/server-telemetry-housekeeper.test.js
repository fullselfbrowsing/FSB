/**
 * Phase 273 / INGEST-11 -- hourly housekeeper invariants.
 *
 * Seeds a synthetic event timeline, runs ONE housekeeper tick, and asserts:
 *   - events older than 7 days are DELETED
 *   - telemetry_rollups_daily contains one row per (install_uuid, day) with
 *     correct sums + max + count
 *   - telemetry_global_aggregates contains a row for today + yesterday with
 *     unique_installs reflecting both UUIDs
 *   - telemetry_daily_salt contains today's row (nudge fired)
 *   - the handler does NOT rethrow on injected SQL error
 *
 * Run: node tests/server-telemetry-housekeeper.test.js
 */

'use strict';

const path = require('path');

const SERVER_NM = path.join(__dirname, '..', 'showcase', 'server', 'node_modules');
const Database = require(require.resolve('better-sqlite3', { paths: [SERVER_NM] }));

const { initializeDatabase } = require(path.join(__dirname, '..', 'showcase', 'server', 'src', 'db', 'schema'));
const Queries = require(path.join(__dirname, '..', 'showcase', 'server', 'src', 'db', 'queries'));
const {
  runHousekeeperTick,
  floorToUtcDayMs,
  applyMcpKFloor,
  K_ANONYMITY_FLOOR,
} = require(path.join(__dirname, '..', 'showcase', 'server', 'src', 'telemetry', 'housekeeper'));

let passed = 0;
let failed = 0;
function check(label, cond, detail) {
  if (cond) { passed += 1; console.log(`  PASS: ${label}`); }
  else { failed += 1; console.log(`  FAIL: ${label} -- ${detail}`); }
}

const db = new Database(':memory:');
initializeDatabase(db);
const queries = new Queries(db);

// Anchor "now" to a fixed point so day boundaries are deterministic.
const NOW = Date.UTC(2026, 4, 14, 12, 0, 0); // 2026-05-14 12:00 UTC
const ONE_DAY_MS = 86400000;
const TODAY = new Date(floorToUtcDayMs(NOW)).toISOString().slice(0, 10);              // 2026-05-14
const YESTERDAY = new Date(floorToUtcDayMs(NOW - ONE_DAY_MS)).toISOString().slice(0, 10); // 2026-05-13
const FIRST_REPORTING_DAY = new Date(floorToUtcDayMs(NOW) - 364 * ONE_DAY_MS).toISOString().slice(0, 10);
const HISTORICAL_DAY = '2020-05-14';

const UUID_A = '11111111-1111-4111-8111-111111111111';
const UUID_B = '22222222-2222-4222-8222-222222222222';

// Seed 1: 1 event for UUID_A older than 7 days (8d ago) -- should be DELETED.
const oldReceivedAt = NOW - 8 * ONE_DAY_MS;
queries.insertTelemetryEventWithRegionV2.run(
  '00000000-0000-4000-8000-000000000001', UUID_A,
  NOW - 8 * ONE_DAY_MS, 'Claude', 'm', 10, 5, 1, 2, 'periodic', 'h1', oldReceivedAt, 'unknown'
);

// Seed 2: 3 events for UUID_A inside today.
const tsToday = floorToUtcDayMs(NOW) + 3 * 60 * 60 * 1000; // 03:00 UTC today
for (let i = 0; i < 3; i++) {
  queries.insertTelemetryEventWithRegionV2.run(
    '00000000-0000-4000-8000-000000000' + (10 + i),
    UUID_A,
    tsToday + i * 60000,
    'Claude', 'm', 100, 50, 2, 2, 'periodic', 'h1', NOW, 'IN-Maharashtra'
  );
}

// Seed 3: 2 events for UUID_B inside today.
for (let i = 0; i < 2; i++) {
  queries.insertTelemetryEventWithRegionV2.run(
    '00000000-0000-4000-8000-000000000' + (20 + i),
    UUID_B,
    tsToday + i * 60000,
    'Codex', 'm', 200, 100, 1, 2, 'periodic', 'h2', NOW, 'US-NY'
  );
}

// Seed 4: 1 event for UUID_A inside yesterday.
const tsYesterday = floorToUtcDayMs(NOW - ONE_DAY_MS) + 12 * 60 * 60 * 1000; // 12:00 UTC yesterday
queries.insertTelemetryEventWithRegionV2.run(
  '00000000-0000-4000-8000-000000000030',
  UUID_A,
  tsYesterday,
  'Claude', 'm', 50, 25, 1, 2, 'periodic', 'h1', NOW - 12 * 60 * 60 * 1000, 'IN-Maharashtra'
);

// Seed rollups inside and outside the reporting window, plus deliberately corrupt
// legacy global agent sums. The tick must quarantine them rather than
// laundering known-corrupt pre-v2 peaks into public history.
queries.upsertRollupDailyRow('44444444-4444-4444-8444-444444444444', FIRST_REPORTING_DAY, 0, 0, 4, 1);
queries.upsertRollupDailyV3.run('55555555-5555-4555-8555-555555555555', HISTORICAL_DAY, 80, 23, 5, 1, 2, 'US-NY', 'ipv4');
queries.upsertGlobalAggregateRow(FIRST_REPORTING_DAY, 1, 0, 0, 999, '[]', '[]');
queries.upsertGlobalAggregateRow(HISTORICAL_DAY, 1, 0, 0, 999, '[]', '[]');

const before = db.prepare('SELECT COUNT(*) AS c FROM telemetry_events').get().c;
check('seed: 7 events present (1 old + 3 today A + 2 today B + 1 yesterday A)', before === 7, `got ${before}`);

console.log('--- server-telemetry-housekeeper (INGEST-11) ---');

let threw = false;
try {
  runHousekeeperTick(db, queries, NOW);
} catch (e) {
  threw = true;
}
check('runHousekeeperTick does NOT throw', !threw, 'unexpected throw');

// Step 1: 7-day retention -- old event deleted.
const afterEvents = db.prepare('SELECT COUNT(*) AS c FROM telemetry_events').get().c;
check('after tick: old event (>7d) deleted, 6 events remain', afterEvents === 6, `got ${afterEvents}`);
const oldStill = db.prepare("SELECT COUNT(*) AS c FROM telemetry_events WHERE event_id = '00000000-0000-4000-8000-000000000001'").get().c;
check('the >7d event is gone', oldStill === 0, `got ${oldStill}`);

const historicalRollup = db.prepare(
  'SELECT tokens_in, tokens_out, max_active_agents, event_count, region FROM telemetry_rollups_daily WHERE day_utc = ?'
).get(HISTORICAL_DAY);
check('historical per-install rows expire under their original retention policy', !historicalRollup);
for (const day of [FIRST_REPORTING_DAY, HISTORICAL_DAY]) {
  const legacyGlobal = db.prepare(
    'SELECT agents_active_sum FROM telemetry_global_aggregates WHERE day_utc = ?'
  ).get(day);
  check(`legacy agent total on ${day} remains quarantined`,
    legacyGlobal && legacyGlobal.agents_active_sum === 999, `got ${JSON.stringify(legacyGlobal)}`);
}

// Step 2: rollups per (uuid, day).
const rollupAToday = db.prepare('SELECT * FROM telemetry_rollups_daily WHERE install_uuid = ? AND day_utc = ?').get(UUID_A, TODAY);
check('rollup row exists for (A, today)', !!rollupAToday, `got ${JSON.stringify(rollupAToday)}`);
check('rollup (A, today).event_count === 3', rollupAToday && rollupAToday.event_count === 3, `got ${JSON.stringify(rollupAToday)}`);
check('rollup (A, today).tokens_in === 300', rollupAToday && rollupAToday.tokens_in === 300, `got ${JSON.stringify(rollupAToday)}`);
check('rollup (A, today).tokens_out === 150', rollupAToday && rollupAToday.tokens_out === 150, `got ${JSON.stringify(rollupAToday)}`);
check('rollup (A, today).max_active_agents === 2', rollupAToday && rollupAToday.max_active_agents === 2, `got ${JSON.stringify(rollupAToday)}`);
check('rollup (A, today).region persists IN-Maharashtra on the 365d row',
  rollupAToday && rollupAToday.region === 'IN-Maharashtra', `got ${JSON.stringify(rollupAToday)}`);

const rollupAYesterday = db.prepare('SELECT * FROM telemetry_rollups_daily WHERE install_uuid = ? AND day_utc = ?').get(UUID_A, YESTERDAY);
check('rollup row exists for (A, yesterday)', !!rollupAYesterday, `got ${JSON.stringify(rollupAYesterday)}`);
check('rollup (A, yesterday).event_count === 1', rollupAYesterday && rollupAYesterday.event_count === 1, `got ${JSON.stringify(rollupAYesterday)}`);
check('rollup (A, yesterday).region persists IN-Maharashtra',
  rollupAYesterday && rollupAYesterday.region === 'IN-Maharashtra', `got ${JSON.stringify(rollupAYesterday)}`);

const rollupBToday = db.prepare('SELECT * FROM telemetry_rollups_daily WHERE install_uuid = ? AND day_utc = ?').get(UUID_B, TODAY);
check('rollup row exists for (B, today)', !!rollupBToday, `got ${JSON.stringify(rollupBToday)}`);
check('rollup (B, today).event_count === 2', rollupBToday && rollupBToday.event_count === 2, `got ${JSON.stringify(rollupBToday)}`);
check('rollup (B, today).region persists US-NY on the 365d row',
  rollupBToday && rollupBToday.region === 'US-NY', `got ${JSON.stringify(rollupBToday)}`);

// Step 3: global aggregates for today + yesterday.
const globalToday = db.prepare('SELECT * FROM telemetry_global_aggregates WHERE day_utc = ?').get(TODAY);
check('global aggregate exists for today', !!globalToday, `got ${JSON.stringify(globalToday)}`);
check('global today.unique_installs === 2 (A + B)', globalToday && globalToday.unique_installs === 2, `got ${JSON.stringify(globalToday)}`);
check('global today.tokens_in_sum === 700 (3*100 + 2*200)', globalToday && globalToday.tokens_in_sum === 700, `got ${JSON.stringify(globalToday)}`);
check('global today.tokens_out_sum === 350 (3*50 + 2*100)', globalToday && globalToday.tokens_out_sum === 350, `got ${JSON.stringify(globalToday)}`);
check('global today.agents_active_sum === 3 (daily peak A=2 + B=1, heartbeat rows not summed)',
  globalToday && globalToday.agents_active_sum === 3,
  `got ${JSON.stringify(globalToday)}`);
check('global source freshness records the successful housekeeper tick time',
  globalToday && globalToday.updated_at === NOW,
  `got ${JSON.stringify(globalToday)}`);

const globalYesterday = db.prepare('SELECT * FROM telemetry_global_aggregates WHERE day_utc = ?').get(YESTERDAY);
check('global aggregate exists for yesterday', !!globalYesterday, `got ${JSON.stringify(globalYesterday)}`);
check('global yesterday.unique_installs === 1 (A)', globalYesterday && globalYesterday.unique_installs === 1, `got ${JSON.stringify(globalYesterday)}`);

const headlineRows = queries.getPublicHeadlineRows(NOW);
check('users_365d excludes older retained rows and counts each install in the reporting window once',
  headlineRows.users_365d === 3 && headlineRows.total_users === 3,
  `got ${JSON.stringify(headlineRows)}`);
check('lifetime active fields are null and only v2 daily peaks are accumulated',
  headlineRows.agent_days_lifetime === null
    && headlineRows.total_agents_lifetime === null
    && headlineRows.agent_days_since_active_v2 === 4,
  `got ${JSON.stringify(headlineRows)}`);

// popular_mcp_json: today has Claude (1 distinct install, A) and Codex (1 distinct install, B).
// Floor history: k=5 (v0.9.69, bucket SUPPRESSED -> []) -> k=2 (v0.9.70, both labels below floor,
// aggregate 1+1=2 >= floor -> single "Other" bucket uniq=2) -> k=1 (this fix, both labels >= floor
// -> both labels surface UNCHANGED as separate rows, no "Other" bucket emitted).
//
// Rationale for k=1: MCP_CLIENT_ALLOWLIST in routes/telemetry.js is a FIXED PUBLIC 13-label set
// whose contents leak no identifying information beyond install counts (already exposed via
// total_users). See housekeeper.js comment block for the full justification.
const popularToday = JSON.parse(globalToday.popular_mcp_json);
check('K_ANONYMITY_FLOOR is exported and equals 1 (regression guard: any bump to >=2 will fail this test)',
  K_ANONYMITY_FLOOR === 1,
  `got K_ANONYMITY_FLOOR=${K_ANONYMITY_FLOOR}`
);
check('popular_mcp_json at k=1: both real labels (Claude + Codex) surface as separate rows with uniq=1, no "Other" bucket',
  Array.isArray(popularToday)
    && popularToday.length === 2
    && popularToday.every((r) => r.uniq === 1)
    && popularToday.some((r) => r.mcp_client === 'Claude')
    && popularToday.some((r) => r.mcp_client === 'Codex')
    && popularToday.every((r) => r.mcp_client !== 'Other'),
  `got ${JSON.stringify(popularToday)}`
);

// Step 4: salt nudge.
const todaySalt = db.prepare('SELECT * FROM telemetry_daily_salt WHERE day_utc = ?').get(new Date().toISOString().slice(0, 10));
check('salt nudge minted today\'s row (runHousekeeperTick called hashIp with REAL now)', !!todaySalt, `got ${JSON.stringify(todaySalt)}`);

// Re-run idempotency: second tick produces the same outputs.
console.log('\n--- Idempotency: second tick ---');
runHousekeeperTick(db, queries, NOW);
const rollupAToday2 = db.prepare('SELECT * FROM telemetry_rollups_daily WHERE install_uuid = ? AND day_utc = ?').get(UUID_A, TODAY);
check('rollup (A, today).event_count still 3 after 2nd tick', rollupAToday2.event_count === 3, `got ${JSON.stringify(rollupAToday2)}`);

// Inject a broken Queries to confirm the handler swallows errors and keeps going.
console.log('\n--- Error-resilience: handler does not crash on injected SQL error ---');
const brokenQueries = {
  deleteOldEvents: { run: () => { throw new Error('synthetic SQL error'); } },
};
// Redirect console.error briefly to keep test output clean.
const originalErr = console.error;
let errCaptured = '';
console.error = (...args) => { errCaptured += args.join(' ') + '\n'; };
let threwOnBroken = false;
try {
  runHousekeeperTick(db, brokenQueries, NOW);
} catch (e) {
  threwOnBroken = true;
}
console.error = originalErr;
check('broken queries: runHousekeeperTick does NOT throw', !threwOnBroken, `threw: ${threwOnBroken}`);
check('broken queries: console.error logged the failure',
  errCaptured.includes('[housekeeper] tick failed') && errCaptured.includes('synthetic SQL error'),
  `captured: ${errCaptured}`
);

const cappedDb = new Database(':memory:');
initializeDatabase(cappedDb);
const cappedQueries = new Queries(cappedDb);
const capDayTs = floorToUtcDayMs(NOW) + 60_000;
const cappedSeeds = [
  ['aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1', 'source-a', 64],
  ['aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2', 'source-a', 64],
  ['aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa3', 'source-a', 64],
  ['aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa4', 'source-b', 8],
];
cappedSeeds.forEach(([installUuid, sourceHash, count], index) => {
  cappedQueries.insertTelemetryEventWithRegionV2.run(
    `bbbbbbbb-bbbb-4bbb-8bbb-${String(index).padStart(12, '0')}`,
    installUuid, capDayTs + index, 'Codex', 'm', 0, 0, count, 2,
    'periodic', sourceHash, NOW + index, 'unknown'
  );
});
runHousekeeperTick(cappedDb, cappedQueries, NOW);
const cappedGlobal = cappedDb.prepare(
  'SELECT agents_active_sum, trusted_active_installs FROM telemetry_global_aggregates WHERE day_utc = ?'
).get(TODAY);
check('daily trusted peaks cap one latest source at 64 before global summation',
  cappedGlobal && cappedGlobal.agents_active_sum === 72 && cappedGlobal.trusted_active_installs === 4,
  `got ${JSON.stringify(cappedGlobal)}`);
cappedDb.close();

const roamingDb = new Database(':memory:');
initializeDatabase(roamingDb);
const roamingQueries = new Queries(roamingDb);
const roamingInstall = 'cccccccc-cccc-4ccc-8ccc-ccccccccccc1';
const stableInstall = 'cccccccc-cccc-4ccc-8ccc-ccccccccccc2';
[
  ['dddddddd-dddd-4ddd-8ddd-000000000001', roamingInstall, 'source-a', 64, 1],
  ['dddddddd-dddd-4ddd-8ddd-000000000002', roamingInstall, 'source-b', 64, 2],
  ['dddddddd-dddd-4ddd-8ddd-000000000003', stableInstall, 'source-b', 8, 3],
].forEach(([eventId, installUuid, sourceHash, count, offset]) => {
  roamingQueries.insertTelemetryEventWithRegionV2.run(
    eventId, installUuid, capDayTs + offset, 'Codex', 'm', 0, 0, count, 2,
    'periodic', sourceHash, NOW + offset, 'unknown'
  );
});
runHousekeeperTick(roamingDb, roamingQueries, NOW);
const roamingGlobal = roamingDb.prepare(
  'SELECT agents_active_sum, trusted_active_installs FROM telemetry_global_aggregates WHERE day_utc = ?'
).get(TODAY);
check('daily source cap attributes each install only to its latest observed source',
  roamingGlobal && roamingGlobal.agents_active_sum === 64 && roamingGlobal.trusted_active_installs === 2,
  `got ${JSON.stringify(roamingGlobal)}`);
roamingDb.close();

// 'unknown' is never a client in the daily list, even when it carries tokens:
// the extension records MCP calls as 'unknown' until it learns the client,
// and those installs report their real client as well.
const unknownDb = new Database(':memory:');
initializeDatabase(unknownDb);
const unknownQueries = new Queries(unknownDb);
const labelledInstall = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee1';
const unlabelledInstall = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee2';
const heartbeatInstall = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee3';
[
  ['ffffffff-ffff-4fff-8fff-000000000001', labelledInstall, 'Grok', 100, 200],
  ['ffffffff-ffff-4fff-8fff-000000000002', labelledInstall, 'unknown', 100, 200],
  ['ffffffff-ffff-4fff-8fff-000000000003', unlabelledInstall, 'unknown', 300, 600],
  ['ffffffff-ffff-4fff-8fff-000000000004', heartbeatInstall, 'unknown', 0, 0],
].forEach(([eventId, installUuid, client, tokensIn, tokensOut], index) => {
  unknownQueries.insertTelemetryEventWithRegionV2.run(
    eventId, installUuid, tsToday + index * 60000, client, 'm', tokensIn, tokensOut, 0, 2,
    'periodic', 'unknown-source', NOW, 'unknown'
  );
});
runHousekeeperTick(unknownDb, unknownQueries, NOW);
const unknownGlobal = unknownDb.prepare(
  'SELECT unique_installs, popular_mcp_json FROM telemetry_global_aggregates WHERE day_utc = ?'
).get(TODAY);
const unknownPopular = unknownGlobal ? JSON.parse(unknownGlobal.popular_mcp_json) : null;
check('daily client list drops unknown with and without tokens but still counts every install',
  unknownGlobal && unknownGlobal.unique_installs === 3
    && Array.isArray(unknownPopular)
    && unknownPopular.length === 1
    && unknownPopular[0].mcp_client === 'Grok'
    && unknownPopular[0].uniq === 1,
  `got ${JSON.stringify(unknownGlobal)}`);
unknownDb.close();

// The floor is 1 today, so the 'Other' bucketing never fires in the ticks
// above. Exercise it directly so raising the floor keeps working.
const bucketed = applyMcpKFloor([
  { mcp_client: 'Claude', uniq: 3 },
  { mcp_client: 'Grok', uniq: 1 },
  { mcp_client: 'Hermes', uniq: 1 },
], 2);
check('applyMcpKFloor pools installs of below-floor labels into Other',
  JSON.stringify(bucketed) === JSON.stringify([
    { mcp_client: 'Claude', uniq: 3 },
    { mcp_client: 'Other', uniq: 2 },
  ]),
  `got ${JSON.stringify(bucketed)}`);
const suppressed = applyMcpKFloor([
  { mcp_client: 'Claude', uniq: 3 },
  { mcp_client: 'Grok', uniq: 1 },
], 2);
check('applyMcpKFloor drops Other when its own total is under the floor',
  JSON.stringify(suppressed) === JSON.stringify([{ mcp_client: 'Claude', uniq: 3 }]),
  `got ${JSON.stringify(suppressed)}`);
check('applyMcpKFloor treats a missing list as empty',
  Array.isArray(applyMcpKFloor(undefined, 1)) && applyMcpKFloor(undefined, 1).length === 0,
  'expected []');

// Upgrade an actual pre-v2 telemetry schema. Existing active values default to
// version zero, so the migration cannot accidentally bless leaked history.
const migrationDb = new Database(':memory:');
migrationDb.exec(`
  CREATE TABLE telemetry_events (
    event_id TEXT PRIMARY KEY, install_uuid TEXT NOT NULL, ts_minute INTEGER NOT NULL,
    mcp_client TEXT NOT NULL, model TEXT, tokens_in INTEGER NOT NULL DEFAULT 0,
    tokens_out INTEGER NOT NULL DEFAULT 0, active_agent_count INTEGER NOT NULL DEFAULT 0,
    event_type TEXT NOT NULL, ip_hash TEXT NOT NULL, received_at INTEGER NOT NULL
  );
  CREATE TABLE telemetry_rollups_daily (
    install_uuid TEXT NOT NULL, day_utc TEXT NOT NULL, tokens_in INTEGER NOT NULL DEFAULT 0,
    tokens_out INTEGER NOT NULL DEFAULT 0, max_active_agents INTEGER NOT NULL DEFAULT 0,
    event_count INTEGER NOT NULL DEFAULT 0, UNIQUE(install_uuid, day_utc)
  );
  CREATE TABLE telemetry_global_aggregates (
    day_utc TEXT PRIMARY KEY, unique_installs INTEGER NOT NULL DEFAULT 0,
    tokens_in_sum INTEGER NOT NULL DEFAULT 0, tokens_out_sum INTEGER NOT NULL DEFAULT 0,
    agents_active_sum INTEGER NOT NULL DEFAULT 0,
    popular_mcp_json TEXT NOT NULL DEFAULT '[]', popular_agent_json TEXT NOT NULL DEFAULT '[]'
  );
  INSERT INTO telemetry_events VALUES (
    'eeeeeeee-eeee-4eee-8eee-000000000001',
    'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee1', ${capDayTs}, 'Claude', 'm', 1, 1,
    4472, 'periodic', 'legacy-source', ${NOW}
  );
  INSERT INTO telemetry_rollups_daily VALUES (
    'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee1', '${TODAY}', 1, 1, 4472, 1
  );
  INSERT INTO telemetry_global_aggregates VALUES ('${TODAY}', 1, 1, 1, 4472, '[]', '[]');
`);
initializeDatabase(migrationDb);
const migratedQueries = new Queries(migrationDb);
const migratedEvent = migrationDb.prepare(
  'SELECT active_count_version, region FROM telemetry_events LIMIT 1'
).get();
const migratedRollup = migrationDb.prepare(
  'SELECT trusted_active_sample_count FROM telemetry_rollups_daily LIMIT 1'
).get();
const migratedGlobal = migrationDb.prepare(
  'SELECT active_count_version, trusted_active_installs FROM telemetry_global_aggregates LIMIT 1'
).get();
const migratedHeadline = migratedQueries.getPublicHeadlineRows(NOW);
check('pre-v2 schema migration marks all historical active values untrusted',
  migratedEvent.active_count_version === 0
    && migratedEvent.region === 'unknown'
    && migratedRollup.trusted_active_sample_count === 0
    && migratedGlobal.active_count_version === 0
    && migratedGlobal.trusted_active_installs === 0
    && migratedHeadline.agent_days_since_active_v2 === 0
    && migratedHeadline.active_history_since === null,
  `got ${JSON.stringify({ migratedEvent, migratedRollup, migratedGlobal, migratedHeadline })}`);
// Reopen the database with the same persisted rows and advance the migration
// clock. Initialization on a later UTC day must reuse the original cutoff.
const cutoff = migrationDb.prepare('SELECT indefinite_from FROM telemetry_rollup_policy').pluck().get();
const firstNewDay = Date.parse(cutoff);
const lastOldDay = new Date(firstNewDay - ONE_DAY_MS).toISOString().slice(0, 10);
for (const day of [lastOldDay, cutoff]) migratedQueries.upsertRollupDailyRow(UUID_A, day, 1, 0, 1, 1);
const image = migrationDb.serialize();
migrationDb.close();
for (const restart of [false, true]) {
  const reopened = new Database(image);
  if (restart) {
    const tomorrow = new Date(firstNewDay + ONE_DAY_MS).toISOString().slice(0, 10);
    reopened.function('date', (base, offset) => {
      if (base === 'now' && offset === '+1 day') return tomorrow;
      throw new Error('Unexpected simulated date');
    });
    initializeDatabase(reopened);
  }
  const queries = new Queries(reopened);
  const retained = day => !!reopened.prepare(
    'SELECT 1 FROM telemetry_rollups_daily WHERE install_uuid=? AND day_utc=?'
  ).get(UUID_A, day);
  check('original migration cutoff persists', reopened.prepare(
    'SELECT indefinite_from FROM telemetry_rollup_policy'
  ).pluck().get() === cutoff);
  runHousekeeperTick(reopened, queries, firstNewDay + 363 * ONE_DAY_MS);
  check('last old-policy day survives through its 365th UTC day', retained(lastOldDay));
  runHousekeeperTick(reopened, queries, firstNewDay + 364 * ONE_DAY_MS);
  check('last old-policy day expires on schedule', !retained(lastOldDay));
  runHousekeeperTick(reopened, queries, firstNewDay + 730 * ONE_DAY_MS);
  check('first new-policy day survives beyond one year', retained(cutoff));
  reopened.close();
}

db.close();

console.log(`\n=== server-telemetry-housekeeper results: ${passed} passed, ${failed} failed ===`);
if (failed > 0) process.exit(1);
process.exit(0);
