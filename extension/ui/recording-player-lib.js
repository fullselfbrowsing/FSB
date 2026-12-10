/* Recording and history metadata shared by the player and its session list. */
(function (root) {
  'use strict';

  const HOUR = 60 * 60 * 1000;
  const DAY = 24 * HOUR;

  function clock(ms) {
    const total = Number.isFinite(ms) ? Math.max(0, Math.floor(ms / 1000)) : 0;
    const minutes = Math.floor(total / 60);
    const seconds = String(total % 60).padStart(2, '0');
    if (minutes < 60) return minutes + ':' + seconds;
    return Math.floor(minutes / 60) + ':' + String(minutes % 60).padStart(2, '0') + ':' + seconds;
  }

  function newestPerSession(rows) {
    const newest = new Map();
    for (const row of rows) {
      if (!row || !row.historySessionId || !(row.chunkCount > 0)) continue;
      const previous = newest.get(row.historySessionId);
      if (!previous || (row.startedAt || 0) >= (previous.startedAt || 0)) newest.set(row.historySessionId, row);
    }
    return newest;
  }

  function pickRecordingFor(rows, sessionId) {
    return newestPerSession(rows).get(sessionId) || null;
  }

  function pickSessions(rows, history, currentId) {
    // A live run can acquire its history entry after its first chunk arrives.
    const eligible = rows.filter(row => row && row.historySessionId !== currentId &&
      (row.status === 'recording' || history.has(row.historySessionId)));
    return Array.from(newestPerSession(eligible).values()).sort((a, b) => (b.startedAt || 0) - (a.startedAt || 0));
  }

  function clampRetentionDays(value) {
    const days = typeof value === 'number' ? value : parseInt(value, 10);
    return Number.isFinite(days) ? Math.min(365, Math.max(1, Math.floor(days))) : 30;
  }

  function expiresAt(row, history, retentionDays) {
    if (row.driver !== 'mcp' || row.status !== 'finished') return null;
    const stamp = history && (history.endTime ?? history.startTime);
    const historyEnd = typeof stamp === 'string' ? Date.parse(stamp) : stamp;
    // Either retention sweep can remove the recording.
    const times = [row.endedAt, historyEnd].filter(Number.isFinite);
    return times.length ? Math.min(...times) + clampRetentionDays(retentionDays) * DAY : null;
  }

  function expiryParts(expiry, now) {
    if (!Number.isFinite(expiry)) return null;
    const remaining = expiry - now;
    if (remaining < HOUR) return { soon: true };
    if (remaining < DAY) return { value: Math.round(remaining / HOUR), unit: 'hour' };
    return { value: Math.round(remaining / DAY), unit: 'day' };
  }

  function formatSize(bytes, language) {
    let value = Number.isFinite(bytes) ? Math.max(0, bytes) : 0;
    const units = ['byte', 'kilobyte', 'megabyte', 'gigabyte'];
    let unit = 0;
    while (value >= 1000 && unit < units.length - 1) {
      value /= 1000;
      unit++;
    }
    return new Intl.NumberFormat(language, {
      style: 'unit', unit: units[unit], unitDisplay: 'short', maximumFractionDigits: unit > 0 && value < 10 ? 1 : 0
    }).format(value);
  }

  function recordingDuration(row) {
    // A finished MCP recording can stay open for a minute after its last tab stops.
    const ends = Object.values(row.tracks || {}).map(track => track.endedAt).filter(Number.isFinite);
    const end = ends.length ? Math.max(...ends) : row.endedAt;
    return Math.max(0, end - row.startedAt);
  }

  function originOf(url) {
    try { return new URL(url).host; } catch (_error) { return ''; }
  }

  function siteOf(markers) {
    // The store returns markers in timeline order, across all tracks.
    const last = markers.findLast(marker => marker.kind === 'navigation');
    return last && last.data ? originOf(last.data.url) : '';
  }

  function snapshotSize(snapshot) {
    function dimension(value, fallback) {
      return Number.isFinite(value) && value > 0 ? value : fallback;
    }
    return {
      width: dimension(snapshot.viewportWidth, dimension(snapshot.pageWidth, 1920)),
      height: dimension(snapshot.viewportHeight, 1080)
    };
  }

  const api = { clock, newestPerSession, pickRecordingFor, pickSessions, clampRetentionDays, expiresAt, expiryParts, formatSize, recordingDuration, originOf, siteOf, snapshotSize };
  root.FsbRecordingPlayerLib = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(globalThis);
