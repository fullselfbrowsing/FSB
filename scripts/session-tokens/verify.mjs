// Read-only rollout check. Exit 2 means no real receipt has arrived yet.
import assert from 'node:assert/strict';

const requireReceipt = !process.argv.includes('--server-ready');
const origin = process.argv.slice(2).find(arg => arg !== '--server-ready') ?? 'https://full-selfbrowsing.com';
async function snapshot(path) {
  const response = await fetch(new URL('/api/public-stats/global' + path, origin), {
    signal: AbortSignal.timeout(15000),
  });
  assert.ok(response.ok, 'Public stats returned HTTP ' + response.status);
  return response.json();
}
const [headline, series] = await Promise.all([snapshot(''), snapshot('/series')]);
const sessions = headline.session_tokens;
assert.equal(sessions?.version, 1, 'Server session accounting is unavailable');
assert.ok(Array.isArray(series.session_series), 'Session series is unavailable');
assert.ok(Number.isFinite(headline.tokens_24h) && Number.isFinite(headline.tokens_total_lifetime));
for (const bucket of [sessions.cumulative, sessions.last_24h]) {
  for (const counts of [bucket.by_client, bucket.by_task_type, bucket.by_source]) {
    assert.equal(
      Object.values(counts).reduce((n, value) => n + value, 0),
      bucket.tokens,
      'Breakdown mismatch'
    );
  }
  assert.ok(bucket.cached_tokens <= bucket.cache_known_tokens && bucket.cache_known_tokens <= bucket.tokens);
}
if (!sessions.cumulative.tasks) {
  assert.equal(sessions.since, null);
  assert.equal(series.session_series.length, 0);
  console.log('Server is ready. Awaiting session data.');
  process.exitCode = requireReceipt ? 2 : 0;
} else {
  assert.ok(sessions.since);
  assert.ok(series.session_series.length);
  assert.ok(sessions.last_24h.tokens <= sessions.cumulative.tokens);
  if (series.session_series[0].day_utc === sessions.since) {
    assert.equal(
      series.session_series.reduce((n, row) => n + row.session_tokens, 0),
      sessions.cumulative.tokens,
      'Snapshots disagree. Check again after the public caches refresh.'
    );
  }
  console.log(
    JSON.stringify({
      since: sessions.since,
      tasks: sessions.cumulative.tasks,
      tokens: sessions.cumulative.tokens,
    })
  );
}
