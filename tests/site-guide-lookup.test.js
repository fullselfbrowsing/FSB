'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');
const { dispatchMcpMessageRoute, hasMcpToolRoute } = require('../extension/ws/mcp-tool-dispatcher.js');

test('the reserved guide lookup returns an empty result for every domain and the MCP resource', async () => {
  assert.ok(hasMcpToolRoute('get_site_guide'));
  assert.equal(fs.existsSync(path.join(__dirname, '../extension/site-guides')), false);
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

test('multi-company career searches can split employers without a guide registry', () => {
  const source = fs.readFileSync(path.join(__dirname, '../extension/background.js'), 'utf8');
  const start = source.indexOf('const CAREER_SITE_NAMES');
  const end = source.indexOf('function extractSearchQuery', start);
  const split = vm.runInNewContext(source.slice(start, end) + '\nextractCompaniesFromTask');
  assert.deepEqual(Array.from(split('Find jobs at Microsoft, Amex and Google')), ['Microsoft', 'Amex', 'Google']);
  assert.equal(split('Find jobs at Microsoft'), null);
  assert.equal(split('Find jobs at remote and senior'), null);
  assert.doesNotMatch(source, /importScripts\(['"]site-guides\//);
});
