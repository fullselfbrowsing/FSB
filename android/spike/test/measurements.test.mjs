import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const GAP = 'GAP \u2014';
const SEND_KEY = '21|com.example.list:id/send|android.widget.Button|send';
const FRAMEWORKS = [
  'Views',
  'Compose-with-testTags',
  'Compose-without-testTags',
  'Flutter-empty',
  'WebView',
  'game-empty',
  'RecyclerView-scroll-and-return',
  'Pixel',
  'Samsung',
];

function fingerprint(file) {
  if (!existsSync(file)) return null;
  return createHash('sha256').update(readFileSync(file)).digest('hex');
}

function repoSerializedNames() {
  const dir = join(repoRoot, 'spike', 'serialized');
  if (!existsSync(dir)) return [];
  return readdirSync(dir).sort();
}

function parseTable(markdown) {
  const lines = markdown.split('\n').filter((line) => line.startsWith('|'));
  const headers = lines[0].split('|').slice(1, -1).map((cell) => cell.trim());
  return lines.slice(2).map((line) => {
    const cells = line.split('|').slice(1, -1).map((cell) => cell.trim());
    const row = {};
    headers.forEach((header, index) => {
      row[header] = cells[index] || '';
    });
    return row;
  });
}

function walk(nodes, out = []) {
  for (const node of nodes || []) {
    out.push(node);
    walk(node.children, out);
  }
  return out;
}

function runHarness(spikeRoot, args) {
  process.env.SPIKE_ROOT = spikeRoot;
  return spawnSync(process.execPath, ['spike/run.mjs', ...args], {
    cwd: repoRoot,
    env: { ...process.env, SPIKE_ROOT: spikeRoot, SPIKE_SKIP_ADB: '1' },
    encoding: 'utf8',
  });
}

test('full table records tokens, fidelity, latency, and ref stability', () => {
  const spikeRoot = mkdtempSync(join(tmpdir(), 'spike-measure-'));
  const beforeMeasurements = fingerprint(join(repoRoot, 'spike', 'MEASUREMENTS.md'));
  const beforeNames = repoSerializedNames();
  try {
    const result = runHarness(spikeRoot, []);
    assert.equal(result.status, 0, `${result.stderr || ''}\n${result.stdout || ''}`);
    assert.equal(fingerprint(join(repoRoot, 'spike', 'MEASUREMENTS.md')), beforeMeasurements);
    assert.deepEqual(repoSerializedNames(), beforeNames);

    const measurements = readFileSync(join(spikeRoot, 'MEASUREMENTS.md'), 'utf8');
    assert.equal(measurements.includes('chars-div-4'), true);
    assert.equal(measurements.includes('estimate'), true);
    assert.equal(measurements.includes('grammar_change: none'), true);
    assert.equal(measurements.includes('unmodified FSB pass not run'), true);
    assert.equal(measurements.includes('s3cret-views'), false);

    const rows = parseTable(measurements);
    const byName = Object.fromEntries(rows.map((row) => [row.framework, row]));
    for (const name of FRAMEWORKS) {
      assert.ok(byName[name], name);
      for (const column of ['tokens', 'token_method', 'token_label', 'fidelity', 'latency', 'ref_stability', 'device_gap']) {
        assert.equal(Boolean(byName[name][column]), true, `${name} ${column}`);
      }
    }
    assert.equal(byName['Compose-with-testTags'].fidelity, 'resource-ids-present');
    assert.equal(byName['Compose-without-testTags'].fidelity, 'resource-ids-absent');
    assert.equal(byName['Flutter-empty'].fidelity, 'empty-tree');
    assert.equal(byName['game-empty'].fidelity, 'empty-tree');
    assert.equal(byName.WebView.fidelity, 'unique-ids-present');

    for (const name of FRAMEWORKS.slice(0, 7)) {
      assert.match(byName[name].latency, /^fixture-local:[0-9]+$/);
    }
    for (const name of ['Pixel', 'Samsung']) {
      assert.equal(byName[name].device_gap.startsWith(GAP), true);
      assert.doesNotMatch(byName[name].device_gap, /fixture-local:[0-9]+/);
      assert.doesNotMatch(byName[name].latency, /fixture-local:[0-9]+/);
      assert.doesNotMatch(byName[name].latency, /\b\d+\s*ms\b/);
    }

    const beforeDoc = JSON.parse(readFileSync(join(spikeRoot, 'serialized', 'recyclerview-before.a11y.json'), 'utf8'));
    const afterDoc = JSON.parse(readFileSync(join(spikeRoot, 'serialized', 'recyclerview-after.a11y.json'), 'utf8'));
    const sendBefore = walk(beforeDoc.nodes).find((node) => node.resourceId === 'com.example.list:id/send');
    const sendAfter = walk(afterDoc.nodes).find((node) => node.resourceId === 'com.example.list:id/send');
    assert.equal(sendBefore.primaryKey, SEND_KEY);
    assert.equal(sendAfter.primaryKey, SEND_KEY);
    assert.equal(sendBefore.primaryKey.includes('2000'), false);
    assert.equal(sendBefore.primaryKey.includes('1400'), false);
    assert.equal(sendAfter.primaryKey.includes('2000'), false);
    assert.equal(sendAfter.primaryKey.includes('1400'), false);
    assert.equal(sendBefore.eN, sendAfter.eN);
    assert.equal(sendBefore.primaryHash, sendAfter.primaryHash);
    const expectedHash = createHash('sha256').update(SEND_KEY, 'utf8').digest('hex');
    assert.equal(sendBefore.primaryHash, expectedHash);

    const recycler = byName['RecyclerView-scroll-and-return'];
    assert.equal(recycler.ref_stability.includes(sendBefore.eN), true);
    const collisionMatch = recycler.ref_stability.match(/collisions?\s+(\d+)/i);
    assert.ok(collisionMatch);
    assert.equal(Number(collisionMatch[1]) > 0, true);
    const okNodes = walk(beforeDoc.nodes).filter((node) => node.resourceId === 'com.example.list:id/row_ok');
    assert.equal(okNodes.length, 2);
    assert.equal(okNodes[0].primaryHash, okNodes[1].primaryHash);
    assert.notEqual(okNodes[0].eN, okNodes[1].eN);
    const equalities = sendBefore.primaryKey === sendAfter.primaryKey
      && sendBefore.eN === sendAfter.eN
      && sendBefore.primaryHash === expectedHash
      && Number(collisionMatch[1]) > 0;
    if (recycler.fidelity === 'scroll-and-return-stable') assert.equal(equalities, true);
    assert.equal(recycler.fidelity, 'scroll-and-return-stable');

    const web = JSON.parse(readFileSync(join(spikeRoot, 'serialized', 'webview.a11y.json'), 'utf8'));
    const email = walk(web.nodes).find((node) => node.uniqueId === 'chromium-7');
    assert.ok(email);
    assert.equal(email.primaryKey, '15|com.example.web:id/email|android.widget.EditText|email');
    assert.notEqual(email.primaryKey, email.uniqueId);

    const views = JSON.parse(readFileSync(join(spikeRoot, 'serialized', 'views.a11y.json'), 'utf8'));
    assert.equal(views.tokens, Math.ceil(views.projection.length / 4));
    for (const file of readdirSync(join(spikeRoot, 'serialized'))) {
      const text = readFileSync(join(spikeRoot, 'serialized', file), 'utf8');
      assert.equal(text.includes('s3cret-views'), false, file);
    }

    const stable = (markdown) => markdown.replace(/fixture-local:\d+/g, 'fixture-local:N');
    const committed = readFileSync(join(repoRoot, 'spike', 'MEASUREMENTS.md'), 'utf8');
    assert.equal(stable(committed), stable(measurements));
    assert.equal(committed.includes('s3cret-views'), false);
    for (const name of readdirSync(join(repoRoot, 'spike', 'serialized'))) {
      const committedDoc = JSON.parse(readFileSync(join(repoRoot, 'spike', 'serialized', name), 'utf8'));
      const freshDoc = JSON.parse(readFileSync(join(spikeRoot, 'serialized', name), 'utf8'));
      assert.deepEqual(committedDoc, freshDoc);
      assert.equal(committedDoc.tokens, Math.ceil(committedDoc.projection.length / 4));
      assert.equal(JSON.stringify(committedDoc).includes('s3cret-views'), false);
    }
  } finally {
    delete process.env.SPIKE_ROOT;
    rmSync(spikeRoot, { recursive: true, force: true });
  }
});

test('a partial run does not replace the committed nine-row table', () => {
  const before = fingerprint(join(repoRoot, 'spike', 'MEASUREMENTS.md'));
  const result = spawnSync(process.execPath, ['spike/run.mjs', '--fixture', 'views'], {
    cwd: repoRoot,
    env: { ...process.env, SPIKE_SKIP_ADB: '1' },
    encoding: 'utf8',
  });
  delete process.env.SPIKE_ROOT;
  assert.equal(result.status, 1, result.stderr);
  assert.match(result.stderr, /refusing to replace the nine-row table/);
  assert.equal(fingerprint(join(repoRoot, 'spike', 'MEASUREMENTS.md')), before);
});

test('fixture flags still write views and the recycler pair', () => {
  const viewsRoot = mkdtempSync(join(tmpdir(), 'spike-views-'));
  const recyclerRoot = mkdtempSync(join(tmpdir(), 'spike-recycler-'));
  try {
    const views = runHarness(viewsRoot, ['--fixture', 'views']);
    assert.equal(views.status, 0, views.stderr);
    assert.equal(existsSync(join(viewsRoot, 'serialized', 'views.a11y.json')), true);
    const recycler = runHarness(recyclerRoot, ['--fixture', 'recyclerview']);
    assert.equal(recycler.status, 0, recycler.stderr);
    assert.equal(existsSync(join(recyclerRoot, 'serialized', 'recyclerview-before.a11y.json')), true);
    assert.equal(existsSync(join(recyclerRoot, 'serialized', 'recyclerview-after.a11y.json')), true);
  } finally {
    delete process.env.SPIKE_ROOT;
    rmSync(viewsRoot, { recursive: true, force: true });
    rmSync(recyclerRoot, { recursive: true, force: true });
  }
});
