import { readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, 'app', 'src', 'main');

const needles = [
  'is' + 'Accessibility' + 'Tool',
  'QUERY_' + 'ALL_' + 'PACKAGES',
  'READ_' + 'SMS',
  'RECEIVE_' + 'SMS',
  'BIND_' + 'NOTIFICATION_' + 'LISTENER_' + 'SERVICE',
  'BIND_' + 'DEVICE_' + 'ADMIN',
  'data' + 'Sync',
  'android' + ':' + 'process',
  'FLAG_' + 'REQUEST_' + 'FILTER_' + 'KEY_' + 'EVENTS',
  // Screen recording asks the person for consent every time. Session stills must never need that.
  'Media' + 'Projection',
  // There is no remote phone. The app never dials the relay hosts it once allowed.
  'fsb-server' + '.fly' + '.dev',
  'full-selfbrowsing' + '.com/' + 'device',
];

function walk(dir, files = []) {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) {
      walk(path, files);
    } else if (/\.(kt|kts|xml|java)$/.test(name)) {
      files.push(path);
    }
  }
  return files;
}

const hits = [];
for (const file of walk(root)) {
  const text = readFileSync(file, 'utf8');
  for (const needle of needles) {
    if (text.includes(needle)) hits.push(`${file} contains a forbidden declaration`);
  }
}

if (hits.length > 0) {
  console.error(hits.join('\n'));
  process.exit(1);
}

console.log(`forbidden scan clean (${needles.length} needles)`);
