'use strict';

const assert = require('node:assert/strict');
const { test } = require('node:test');
const { createBoundReadPage } = require('../helpers/bound-read-harness.js');

const origin = 'https://fixturestack.grafana.net';

test('Grafana dashboard and metric reads share the bound-read refusals', async () => {
  const page = createBoundReadPage({ app: 'grafana', url: origin + '/explore', respond: ({ url }) => {
    const path = new URL(url).pathname;
    if (path === '/api/search') return { json: [{ uid: 'fixture', title: 'Fixture', type: 'dash-db' }] };
    if (path === '/api/dashboards/uid/fixture') return { json: { dashboard: { uid: 'fixture' }, meta: {} } };
    if (path === '/api/datasources') return { json: [{ uid: 'metrics', name: 'Metrics', type: 'prometheus' }] };
    return { json: { results: { A: { frames: [] } } } };
  } });
  const listed = await page.checkGuards('grafana.list_dashboards');
  assert.deepEqual(listed.result.data, { dashboards: [{ uid: 'fixture', title: 'Fixture', type: 'dash-db' }] });
  await page.checkGuards('grafana.get_dashboard', { uid: 'fixture' });
  const metrics = await page.checkGuards('grafana.query_metrics', { datasource: 'metrics', query: 'up' });
  assert.deepEqual(metrics.requests.map(request => request.method), ['GET', 'POST']);
});
