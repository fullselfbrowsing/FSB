'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const { dispatchMcpMessageRoute, hasMcpToolRoute } = require('../extension/ws/mcp-tool-dispatcher.js');
const { readWorkerSource } = require('./helpers/worker-source.js');

test('the reserved guide lookup returns an empty result for every domain and the MCP resource', async () => {
  assert.ok(hasMcpToolRoute('get_site_guide'));
  assert.equal(fs.existsSync(path.join(__dirname, '../extension/site-guides')), false);
  assert.doesNotMatch(readWorkerSource(), /importScripts\(['"]site-guides\//);
  for (const payload of [{ domain: 'x.com', task: 'tweet' }, { url: 'https://x.com.evil.test' }, { domain: 'unlisted.test' }, {}]) {
    const response = await dispatchMcpMessageRoute({ type: 'mcp:get-site-guides', payload });
    assert.deepEqual(response, { success: true, guide: null });
  }
});

test('the autopilot is not offered a lookup that answers nothing', () => {
  const names = require('../extension/ai/loop-tools.js').project().map((tool) => tool.name);
  assert.ok(names.includes('get_page_snapshot'));
  assert.ok(!names.includes('get_site_guide'));
});
