'use strict';

const DAY_MS = 86_400_000;
const RETENTION_DAYS = 90;
const TABLE = 'failure_diagnostics_daily';
const utcDay = (time) => new Date(time).toISOString().slice(0, 10);

// platform, channel and surface are '' for a sender that does not report them:
// extension 1.1.0 and older, and the phone.
function createTable(db, name) {
  db.exec(`
    CREATE TABLE ${name} (
      day_utc TEXT NOT NULL,
      fsb_version TEXT NOT NULL,
      platform TEXT NOT NULL DEFAULT '',
      channel TEXT NOT NULL DEFAULT '',
      surface TEXT NOT NULL DEFAULT '',
      stage TEXT NOT NULL,
      tool TEXT NOT NULL,
      reason TEXT NOT NULL,
      target_method TEXT NOT NULL,
      active_close_override INTEGER NOT NULL CHECK (active_close_override IN (-1, 0, 1)),
      recovery TEXT NOT NULL,
      count INTEGER NOT NULL CHECK (count > 0),
      PRIMARY KEY (day_utc, fsb_version, platform, channel, surface, stage, tool, reason,
        target_method, active_close_override, recovery)
    ) WITHOUT ROWID
  `);
}

function initialize(db) {
  const columns = db.prepare(`PRAGMA table_info(${TABLE})`).all().map(column => column.name);
  if (columns.length === 0) return createTable(db, TABLE);
  if (columns.includes('platform')) return undefined;

  // The first table had no platform, channel or surface. They belong in the
  // key, and SQLite cannot change the key of a table, so the rows move to a new
  // one. The defaults also let the release before this one keep writing to the
  // new table if a deploy is rolled back.
  const next = TABLE + '_next';
  return db.transaction(() => {
    db.exec(`DROP TABLE IF EXISTS ${next}`);
    createTable(db, next);
    db.exec(`
      INSERT INTO ${next}
        (day_utc, fsb_version, stage, tool, reason, target_method, active_close_override, recovery, count)
      SELECT day_utc, fsb_version, stage, tool, reason, target_method, active_close_override, recovery, count
      FROM ${TABLE}
    `);
    db.exec(`DROP TABLE ${TABLE}`);
    db.exec(`ALTER TABLE ${next} RENAME TO ${TABLE}`);
  })();
}

function createFailureRecorder(db) {
  const add = db.prepare(`
    INSERT INTO ${TABLE}
      (day_utc, fsb_version, platform, channel, surface, stage, tool, reason, target_method,
       active_close_override, recovery, count)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT DO UPDATE SET count = count + excluded.count
  `);
  return db.transaction((batch, now = Date.now()) => {
    const day = utcDay(now);
    for (const row of batch.failures) {
      // WITHOUT ROWID keys cannot be NULL. Keep absent distinct from false.
      const override = row.active_close_override === undefined ? -1 : Number(row.active_close_override);
      add.run(day, batch.fsb_version, batch.platform ?? '', batch.channel ?? '', row.surface ?? '',
        row.stage, row.tool, row.reason, row.target_method ?? '', override, row.recovery, row.count);
    }
  });
}

function pruneFailureDiagnostics(db, now) {
  const firstDayToKeep = utcDay(now - (RETENTION_DAYS - 1) * DAY_MS);
  db.prepare(`DELETE FROM ${TABLE} WHERE day_utc < ?`).run(firstDayToKeep);
}

module.exports = { initialize, createFailureRecorder, pruneFailureDiagnostics };
