import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import {
  collisionCount,
  createSession,
  fidelityFor,
  fixtureRow,
  flattenNodes,
  measureFixture,
  renderMeasurements,
} from './harness.mjs';

const spikeDir = dirname(fileURLToPath(import.meta.url));
const GAP = 'GAP \u2014';
const ADB_TIMEOUT_MS = 3000;
const SEND_KEY = '21|com.example.list:id/send|android.widget.Button|send';
const SINGLE_FIXTURES = [
  'views',
  'compose-with-tags',
  'compose-without-tags',
  'flutter-empty',
  'webview',
  'game-empty',
];
const PROP_NAMES = [
  'ro.product.manufacturer',
  'ro.product.model',
  'ro.build.version.sdk',
];

export function outputRoot(env = process.env) {
  return env.SPIKE_ROOT || spikeDir;
}

function readFlag(argv, name) {
  const index = argv.indexOf(name);
  if (index === -1 || index + 1 >= argv.length) return undefined;
  return argv[index + 1];
}

function loadFixture(name) {
  return JSON.parse(readFileSync(join(spikeDir, 'fixtures', `${name}.json`), 'utf8'));
}

function writeDocument(root, name, document) {
  const dir = join(root, 'serialized');
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, `${name}.a11y.json`), `${JSON.stringify(document, null, 2)}\n`);
}

function findNode(nodes, resourceId) {
  return flattenNodes(nodes).find((node) => node.resourceId === resourceId) || null;
}

function sanitizeCell(value) {
  const cleaned = String(value ?? '').replace(/[\r\n|]/g, ' ').replace(/\s+/g, ' ').trim();
  return cleaned || 'unknown';
}

function absentDeviceRow(label) {
  return {
    framework: label,
    tokens: 'n/a-no-live-tree',
    token_method: 'chars-div-4',
    token_label: 'estimate',
    fidelity: `${GAP} no live tree`,
    latency: `${GAP} no live tree`,
    ref_stability: 'n/a-no-live-tree',
    device_gap: `${GAP} no ${label} attached`,
  };
}

function attachedDeviceRow(label, identity) {
  const reason = 'live tree not read because a dump can include password values';
  const model = sanitizeCell(identity.model);
  const sdk = sanitizeCell(identity.sdk);
  return {
    framework: label,
    tokens: 'n/a-no-live-tree',
    token_method: 'chars-div-4',
    token_label: 'estimate',
    fidelity: `${GAP} ${reason}`,
    latency: `${GAP} ${reason}`,
    ref_stability: 'n/a-no-live-tree',
    device_gap: `${GAP} ${model} sdk ${sdk}; ${reason}`,
  };
}

function runCommand(command, args, timeoutMs = ADB_TIMEOUT_MS) {
  return new Promise((resolvePromise) => {
    let settled = false;
    const child = spawn(command, args, { stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';
    const finish = (result) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolvePromise(result);
    };
    const timer = setTimeout(() => {
      try {
        child.kill('SIGKILL');
      } catch {
        // The process may already have exited.
      }
      finish({ error: 'timeout', stdout, stderr, code: null });
    }, timeoutMs);
    child.stdout.on('data', (chunk) => {
      stdout += chunk;
    });
    child.stderr.on('data', (chunk) => {
      stderr += chunk;
    });
    child.on('error', (error) => {
      finish({ error: error.code || 'error', stdout, stderr, code: null });
    });
    child.on('close', (code) => {
      finish({ error: null, stdout, stderr, code });
    });
  });
}

function parseSerials(stdout) {
  const serials = [];
  for (const line of String(stdout || '').split('\n')) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('List of devices')) continue;
    const [serial, state] = trimmed.split(/\s+/);
    if (state === 'device' && /^[A-Za-z0-9._:-]+$/.test(serial)) serials.push(serial);
  }
  return serials;
}

async function readIdentity(serial) {
  const identity = { manufacturer: '', model: '', sdk: '' };
  const fields = ['manufacturer', 'model', 'sdk'];
  for (let index = 0; index < PROP_NAMES.length; index += 1) {
    const result = await runCommand('adb', ['-s', serial, 'shell', 'getprop', PROP_NAMES[index]]);
    if (!result.error && result.code === 0) identity[fields[index]] = result.stdout.trim();
  }
  return identity;
}

function matches(identity, needle) {
  return `${identity.manufacturer} ${identity.model}`.toLowerCase().includes(needle);
}

export async function probeDevices(env = process.env) {
  if (env.SPIKE_SKIP_ADB === '1') {
    return [absentDeviceRow('Pixel'), absentDeviceRow('Samsung')];
  }
  const listed = await runCommand('adb', ['devices', '-l']);
  if (listed.error || listed.code !== 0) {
    return [absentDeviceRow('Pixel'), absentDeviceRow('Samsung')];
  }
  const serials = parseSerials(listed.stdout);
  if (serials.length === 0) {
    return [absentDeviceRow('Pixel'), absentDeviceRow('Samsung')];
  }
  const identities = [];
  for (const serial of serials) {
    identities.push(await readIdentity(serial));
  }
  const pixel = identities.find((identity) => matches(identity, 'pixel'));
  const samsung = identities.find((identity) => matches(identity, 'samsung'));
  return [
    pixel ? attachedDeviceRow('Pixel', pixel) : absentDeviceRow('Pixel'),
    samsung ? attachedDeviceRow('Samsung', samsung) : absentDeviceRow('Samsung'),
  ];
}

function singleRow(name) {
  const fixture = loadFixture(name);
  const { document, elapsedMs } = measureFixture(fixture);
  return {
    name,
    document,
    row: fixtureRow({
      framework: document.framework,
      document,
      elapsedMs,
      fidelity: fidelityFor(document.nodes),
      refStability: 'n/a-single-snapshot',
    }),
  };
}

function recyclerRow() {
  const beforeFixture = loadFixture('recyclerview-before');
  const afterFixture = loadFixture('recyclerview-after');
  const session = createSession();
  const started = process.hrtime.bigint();
  const before = measureFixture(beforeFixture, session);
  const after = measureFixture(afterFixture, session);
  const elapsedMs = Number((process.hrtime.bigint() - started) / 1_000_000n);
  const sendBefore = findNode(before.document.nodes, 'com.example.list:id/send');
  const sendAfter = findNode(after.document.nodes, 'com.example.list:id/send');
  const collisions = Math.max(
    collisionCount(before.document.nodes),
    collisionCount(after.document.nodes),
  );
  const stable = Boolean(
    sendBefore
    && sendAfter
    && sendBefore.primaryKey === SEND_KEY
    && sendAfter.primaryKey === SEND_KEY
    && sendBefore.eN === sendAfter.eN
    && sendBefore.primaryHash === sendAfter.primaryHash,
  );
  const beforeEn = sendBefore ? sendBefore.eN : 'missing';
  const afterEn = sendAfter ? sendAfter.eN : 'missing';
  return {
    before,
    after,
    row: fixtureRow({
      framework: 'RecyclerView-scroll-and-return',
      document: after.document,
      elapsedMs,
      fidelity: stable ? 'scroll-and-return-stable' : 'scroll-and-return-unstable',
      refStability: `${stable ? 'stable' : 'unstable'} ${beforeEn} to ${afterEn}, collisions ${collisions}`,
    }),
  };
}

function assertFilled(rows) {
  for (const row of rows) {
    for (const value of Object.values(row)) {
      if (value == null || String(value).trim() === '') {
        throw new Error(`empty measurement cell for ${row.framework || 'unknown'}`);
      }
    }
  }
}

export async function run(argv = process.argv, env = process.env) {
  const requested = readFlag(argv, '--fixture');
  const includeSingles = !requested || requested === 'views';
  const includeRecycler = !requested || requested === 'recyclerview';
  if (requested && requested !== 'views' && requested !== 'recyclerview') {
    process.stderr.write(`unknown fixture: ${requested}\n`);
    return 1;
  }
  const root = outputRoot(env);
  const destination = join(root, 'MEASUREMENTS.md');
  const shrinkingCommittedTable = root === spikeDir
    && requested
    && existsSync(destination)
    && /Compose-with-testTags/.test(readFileSync(destination, 'utf8'));
  if (shrinkingCommittedTable) {
    process.stderr.write('refusing to replace the nine-row table; set SPIKE_ROOT or run with no --fixture\n');
    return 1;
  }
  const rows = [];
  const names = requested === 'views' ? ['views'] : (!requested ? SINGLE_FIXTURES : []);
  if (includeSingles) {
    for (const name of names) {
      const measured = singleRow(name);
      writeDocument(root, measured.name, measured.document);
      rows.push(measured.row);
    }
  }
  if (includeRecycler) {
    const measured = recyclerRow();
    writeDocument(root, 'recyclerview-before', measured.before.document);
    writeDocument(root, 'recyclerview-after', measured.after.document);
    rows.push(measured.row);
  }
  rows.push(...await probeDevices(env));
  assertFilled(rows);
  writeFileSync(join(root, 'MEASUREMENTS.md'), renderMeasurements(rows));
  return 0;
}

function isDirectRun() {
  const entry = process.argv[1];
  if (!entry) return false;
  return import.meta.url === pathToFileURL(resolve(entry)).href;
}

if (isDirectRun()) {
  run(process.argv, process.env).then((code) => {
    process.exit(code);
  }).catch((error) => {
    process.stderr.write(`${error.message}\n`);
    process.exit(1);
  });
}
