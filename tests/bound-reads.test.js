'use strict';

// Runs each app's bound-read suite in its own process. Handlers register globals,
// so a shared process would let one app's fixtures leak into the next.

const { spawnSync } = require('node:child_process');
const { readdirSync } = require('node:fs');
const path = require('node:path');

const directory = path.join(__dirname, 'bound-reads');
const files = readdirSync(directory).filter(name => name.endsWith('.test.js')).sort();
const failed = files.filter(name => {
  const run = spawnSync(process.execPath, [path.join(directory, name)], { encoding: 'utf8' });
  if (run.status !== 0) console.error(run.stdout + run.stderr);
  return run.status !== 0;
});

console.log('Bound-read suites: ' + (files.length - failed.length) + ' of ' + files.length + ' passed.');
if (!files.length || failed.length) {
  console.error('Failed: ' + (failed.join(', ') || 'no suites found'));
  process.exitCode = 1;
}
