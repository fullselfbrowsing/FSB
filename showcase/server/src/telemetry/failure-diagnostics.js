'use strict';

const DAY_MS = 86_400_000;
const RETENTION_DAYS = 90;
const utcDay = (time) => new Date(time).toISOString().slice(0, 10);

function initialize(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS failure_diagnostics_daily (
      day_utc TEXT NOT NULL,
      fsb_version TEXT NOT NULL,
      stage TEXT NOT NULL,
      tool TEXT NOT NULL,
      reason TEXT NOT NULL,
      target_method TEXT NOT NULL,
      active_close_override INTEGER NOT NULL CHECK (active_close_override IN (-1, 0, 1)),
      recovery TEXT NOT NULL,
      count INTEGER NOT NULL CHECK (count > 0),
      PRIMARY KEY (day_utc, fsb_version, stage, tool, reason, target_method, active_close_override, recovery)
    ) WITHOUT ROWID
  `);
}

function createFailureRecorder(db) {
  const add = db.prepare(`
    INSERT INTO failure_diagnostics_daily
      (day_utc, fsb_version, stage, tool, reason, target_method, active_close_override, recovery, count)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT DO UPDATE SET count = count + excluded.count
  `);
  return db.transaction((batch, now = Date.now()) => {
    const day = utcDay(now);
    for (const row of batch.failures) {
      // WITHOUT ROWID keys cannot be NULL. Keep absent distinct from false.
      const override = row.active_close_override === undefined ? -1 : Number(row.active_close_override);
      add.run(day, batch.fsb_version, row.stage, row.tool, row.reason,
        row.target_method ?? '', override, row.recovery, row.count);
    }
  });
}

function pruneFailureDiagnostics(db, now) {
  const firstDayToKeep = utcDay(now - (RETENTION_DAYS - 1) * DAY_MS);
  db.prepare('DELETE FROM failure_diagnostics_daily WHERE day_utc < ?').run(firstDayToKeep);
}

module.exports = { initialize, createFailureRecorder, pruneFailureDiagnostics };
