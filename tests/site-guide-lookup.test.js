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

test('the agent loop recognizes the reserved lookup without taking an action', () => {
  const source = fs.readFileSync(path.join(__dirname, '../extension/ai/agent-loop.js'), 'utf8');
  const start = source.indexOf("} else if (call.name === 'get_site_guide') {");
  const end = source.indexOf("} else if (call.name === 'complete_task') {", start);
  const lookup = vm.runInNewContext('(call) => { let result; if (false) { ' + source.slice(start, end) + ' } return result; }');
  const value = lookup({ name: 'get_site_guide', args: { domain: 'x.com' } });
  assert.equal(value.success, true);
  assert.equal(value.hadEffect, false);
  assert.equal(value.navigationTriggered, false);
  assert.equal(value.result.guide, null);
  assert.equal(value.result.guidance, '');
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
