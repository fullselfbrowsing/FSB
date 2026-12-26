/**
 * When the control panel's figures (tokens, cost, requests, success rate) follow
 * the usage list: during a run, after another section was open, for the time
 * range the user picked, and after the list was cleared elsewhere.
 *
 * It runs the shipped functions, cut out of ui/options.js, with the shipped
 * FSBAnalytics (utils/analytics.js) on a page that is only a list of texts.
 *
 * Run: node --test tests/dashboard-analytics-refresh.test.js
 */

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const read = (file) => fs.readFileSync(path.join(__dirname, '../extension', file), 'utf8');
const options = read('ui/options.js');
const analytics = read('utils/analytics.js');
const flush = async () => { for (let i = 0; i < 8; i += 1) await new Promise((resolve) => setImmediate(resolve)); };

// From `signature` to the line that closes it in the first column.
function cut(signature, end = '\n}') {
  const start = options.indexOf(signature);
  assert.ok(start >= 0, 'missing: ' + signature);
  return options.slice(start, options.indexOf(end, start) + end.length);
}

const DAY = 24 * 60 * 60 * 1000;
const row = (tokens, age = 0) => ({ source: 'automation', model: 'm', inputTokens: tokens, outputTokens: 0, cost: tokens / 1000, success: true, timestamp: Date.now() - age });

async function panel(rows) {
  const w = { store: { fsbUsageData: rows }, texts: {}, timers: new Map(), breakdowns: 0, charts: [] };
  let timer = 0;
  const element = (id) => ({ get textContent() { return w.texts[id]; }, set textContent(text) { w.texts[id] = text; }, get value() { return w.range || '24h'; } });
  const context = vm.createContext({
    console: { log() {}, warn() {}, error() {} },
    chrome: { storage: { local: { get: async () => structuredClone(w.store), set: async (items) => Object.assign(w.store, structuredClone(items)) } } },
    document: { getElementById: element, querySelector: () => null, querySelectorAll: () => [] },
    history: { replaceState() {} },
    setInterval: () => 0,
    setTimeout: (fn, ms) => { timer += 1; w.timers.set(timer, { fn, ms }); return timer; },
    clearTimeout: (id) => w.timers.delete(id),
    elements: { navItems: [], contentSections: [] },
    loadSessionList() {}, renderConsentAudit() {}, loadDashboardCostBreakdown: () => { w.breakdowns += 1; }
  });
  vm.runInContext(analytics, context, { filename: 'analytics.js' });
  vm.runInContext([
    cut('const dashboardState = {', '\n};'),
    'let analytics = new FSBAnalytics();',
    cut('const hiddenSections = new Set();', '\nlet analyticsRefreshTimer = null;'),
    cut('function analyticsChanged() {'),
    cut('async function refreshAnalyticsDashboard() {'),
    cut('function normalizeSectionId(sectionId) {'),
    cut('function switchSection(sectionId) {')
  ].join('\n'), context, { filename: 'options.js' });
  const run = (code) => vm.runInContext(code, context);
  await flush();
  run('analytics.chart = {}');
  context.drawn = w.charts;
  run('analytics.updateChart = (range) => drawn.push(range)');
  run('analytics.updateDashboard()');
  // One more row in the list, and the event Chrome sends for it (the listener in setupEventListeners).
  w.add = async (...more) => { w.store.fsbUsageData = (w.store.fsbUsageData || []).concat(more); run('analyticsChanged()'); await flush(); };
  w.go = async (section) => { run(`switchSection('${section}')`); await flush(); };
  w.ring = async () => { const due = Array.from(w.timers.values()); w.timers.clear(); for (const one of due) one.fn(); await flush(); };
  // The picker above the chart (setupEventListeners).
  w.pick = async (range) => { w.range = range; run(`dashboardState.analyticsRange = '${range}'; analytics.updateDashboardWithTimeRange('${range}')`); await flush(); };
  w.shown = () => [w.texts.totalTokensToday, w.texts.totalCostToday, w.texts.totalRequests];
  return w;
}

test('a busy run moves the figures while it works, at most every two seconds', async () => {
  const w = await panel([row(100)]);
  assert.deepEqual(w.shown(), ['100', '$0.1000', '1']);
  await w.add(row(20));
  await w.add(row(3));
  assert.deepEqual(Array.from(w.timers.values(), (one) => one.ms), [2000], 'one timer, and a later row does not start it anew');
  await w.ring();
  assert.deepEqual(w.shown(), ['123', '$0.1230', '3']);
  assert.deepEqual([w.breakdowns, w.charts], [1, ['24h']], 'the cost by source and the chart with them');
  await w.add(row(1000));
  assert.equal(w.timers.size, 1, 'the next row starts the next one');
  await w.ring();
  assert.deepEqual(w.shown(), ['1,123', '$1.1230', '4']);
});

test('what was counted while another section was open shows on the way back', async () => {
  const w = await panel([row(100)]);
  await w.go('memory');
  await w.add(row(20));
  await w.add(row(3));
  assert.deepEqual([w.timers.size, w.shown()[0]], [0, '100'], 'nothing is drawn where nobody sees it');
  await w.go('dashboard');
  assert.deepEqual(w.shown(), ['123', '$0.1230', '3']);
  await w.go('memory');
  await w.go('dashboard');
  assert.equal(w.breakdowns, 1, 'and it is read again only when something changed');
});

test('a refresh keeps the time range the user picked', async () => {
  const w = await panel([row(100, 20 * DAY), row(10, 3 * DAY), row(1)]);
  assert.equal(w.shown()[0], '111');
  await w.pick('7d');
  assert.equal(w.shown()[0], '11');
  await w.add(row(5));
  await w.ring();
  assert.deepEqual([w.shown()[0], w.charts], ['16', ['7d']], 'not all-time figures under the label of seven days');
});

test('a list cleared in another tab empties the figures', async () => {
  const w = await panel([row(100)]);
  delete w.store.fsbUsageData;
  await w.add();
  await w.ring();
  assert.deepEqual(w.shown(), ['0', '$0.0000', '0']);
});

test('the listener passes every change of the list on', () => {
  assert.match(options, /if \(changes\.fsbUsageData \|\| changes\.fsbCurrentModel\) analyticsChanged\(\);/);
  assert.match(options, /dashboardState\.analyticsRange = timeRange;\s*analytics\.updateChart\(timeRange\);/);
});

test('labels without their element do not break the figures', () => {
  assert.ok(analytics.includes("document.querySelector('#totalTokensToday')?.nextElementSibling"));
  assert.ok(analytics.includes("document.querySelector('#totalCostToday')?.nextElementSibling"));
});
