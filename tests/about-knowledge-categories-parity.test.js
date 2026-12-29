'use strict';

const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.join(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');

execFileSync(process.execPath, ['scripts/build-tested-sites.mjs', '--check'], { cwd: root });
const categories = JSON.parse(read('showcase/js/tested-sites.json'));
const context = { window: {} };
vm.runInNewContext(read('extension/lib/visualization/fsb-knowledge-data.js'), context);
assert.deepEqual(JSON.parse(JSON.stringify(context.window.FSB_TESTED_SITES)), categories);

const sites = categories.flatMap(category => category.sites);
assert.equal(new Set(sites.map(site => site.host)).size, sites.length);
assert.equal(new Set(sites.map(site => (site.displayName || site.host).toLowerCase())).size, sites.length,
  'Autocomplete needs distinct names for services that share a brand');
assert.ok(sites.every(site => site.example && (site.passed === undefined || site.passed > 0 && site.passed <= site.attempted)));
// A session can demonstrate one workflow even when no benchmark task earned credit.
const recorded = Object.values(JSON.parse(read('scripts/data/recorded-site-workflows.json'))).flat();
assert.equal(new Set(recorded.map(site => site.host)).size, recorded.length);
const verdicts = JSON.parse(read('mind2web/results/final-review-20261022/per-task-final.json'));
const credited = verdicts.filter(task => task.reviewed_composite_credit === 1);
assert.equal(sites.reduce((total, site) => total + (site.passed || 0), 0), credited.length);
const creditedHosts = new Set(credited.map(task => new URL(task.website).hostname.replace(/^www\./, '')));
const byHost = new Map(sites.map(site => [site.host, site]));
const options = read('extension/ui/options.js');
const component = read('showcase/angular/src/app/pages/about/about-page.component.ts');
for (const { host, exampleKey, subject } of recorded) {
  assert.equal(new URL('https://' + host).hostname, host);
  const site = byHost.get(host);
  assert.ok(site, host);
  if (creditedHosts.has(host)) continue;
  assert.equal(site.passed, undefined, host);
  assert.equal(site.attempted, undefined, host);
  assert.equal(site.exampleKey, exampleKey);
  assert.equal(site.subject, subject);
  assert.ok(options.includes(exampleKey + ": fsbUiLine('" + site.example + "')"), exampleKey);
  assert.ok(component.includes('@@about.coverage.' + exampleKey + ':' + site.example), exampleKey);
}
assert.equal(byHost.get('rcsb.org').subject, '4HHB');
assert.equal(byHost.get('reservationdesk.com').exampleKey, 'readRate');
assert.equal(byHost.get('mail.google.com').exampleKey, 'readThread');
assert.match(component, /import TESTED_SITES from '.*tested-sites.json'/);
assert.match(component, /readonly categories = TESTED_SITES.map/);
assert.match(component, /win.FSB_TESTED_SITES = TESTED_SITES/);

console.log('Both graphs use the reviewed site evidence and prerendered category data.');
