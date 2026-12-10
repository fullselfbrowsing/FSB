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
assert.ok(sites.every(site => site.example && (site.passed === undefined || site.passed > 0 && site.passed <= site.attempted)));
assert.ok(sites.some(site => site.host === 'mail.google.com' && site.passed === undefined));
const component = read('showcase/angular/src/app/pages/about/about-page.component.ts');
assert.match(component, /import TESTED_SITES from '.*tested-sites.json'/);
assert.match(component, /readonly categories = TESTED_SITES.map/);
assert.match(component, /win.FSB_TESTED_SITES = TESTED_SITES/);

console.log('Both graphs use the reviewed site evidence and prerendered category data.');
