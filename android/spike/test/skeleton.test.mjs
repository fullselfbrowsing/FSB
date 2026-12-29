import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..', '..');

function fingerprint(file) {
  if (!existsSync(file)) return null;
  return createHash('sha256').update(readFileSync(file)).digest('hex');
}

test('views fixture writes a masked measurement row', () => {
  const spikeRoot = mkdtempSync(join(tmpdir(), 'spike-skeleton-'));
  const repoMeasurements = join(repoRoot, 'spike', 'MEASUREMENTS.md');
  const repoSerialized = join(repoRoot, 'spike', 'serialized', 'views.a11y.json');
  const beforeMeasurements = fingerprint(repoMeasurements);
  const beforeSerialized = fingerprint(repoSerialized);
  process.env.SPIKE_ROOT = spikeRoot;
  try {
    const result = spawnSync(process.execPath, ['spike/run.mjs', '--fixture', 'views'], {
      cwd: repoRoot,
      env: { ...process.env, SPIKE_ROOT: spikeRoot, SPIKE_SKIP_ADB: '1' },
      encoding: 'utf8',
    });
    assert.equal(result.status, 0, `${result.stderr || ''}\n${result.stdout || ''}`);
    assert.equal(fingerprint(repoMeasurements), beforeMeasurements);
    assert.equal(fingerprint(repoSerialized), beforeSerialized);

    const viewsPath = join(spikeRoot, 'serialized', 'views.a11y.json');
    const raw = readFileSync(viewsPath, 'utf8');
    const doc = JSON.parse(raw);
    assert.ok(Array.isArray(doc.nodes));
    const send = doc.nodes.find((node) => node.resourceId === 'com.example.views:id/send');
    assert.ok(send);
    assert.equal(send.className, 'android.widget.Button');
    assert.equal(typeof send.boundsInScreen, 'object');
    assert.ok(send.boundsInScreen);
    assert.match(send.eN, /^e[0-9]+$/);
    assert.equal(send.primaryKey, '11|com.example.views:id/send|android.widget.Button|send');
    assert.doesNotMatch(send.primaryKey, /\d+\s*,\s*\d+/);
    assert.equal(raw.includes('s3cret-views'), false);
    assert.ok(doc.nodes.some((node) => node.isPassword === true && node.text === ''));

    const measurements = readFileSync(join(spikeRoot, 'MEASUREMENTS.md'), 'utf8');
    for (const column of [
      'framework',
      'tokens',
      'token_method',
      'token_label',
      'fidelity',
      'latency',
      'ref_stability',
      'device_gap',
    ]) {
      assert.equal(measurements.includes(column), true, column);
    }
    assert.equal(measurements.includes('Views'), true);
    assert.equal(measurements.includes('chars-div-4'), true);
    assert.equal(measurements.includes('estimate'), true);
    assert.equal(measurements.includes('s3cret-views'), false);

    const html = readFileSync(join(repoRoot, 'spike', 'page', 'index.html'), 'utf8');
    assert.equal(html.includes('role='), true);
    assert.equal(
      html.includes('position:absolute') || html.includes('position: absolute'),
      true,
    );
    assert.equal(
      html.includes("fetch('/snapshot.json')") || html.includes('fetch("/snapshot.json")'),
      true,
    );
    assert.equal(html.includes('/tap'), true);
    assert.equal(html.includes('ref'), true);
    assert.equal(html.includes('hash'), true);
    assert.equal(html.includes('fixtureId'), true);
    assert.equal(html.includes('recorded-fixture-tap'), true);
    for (const banned of ['#ff6b35', '#ff8c00', '#fffdfb', 'Poppins', 'fonts.googleapis.com']) {
      assert.equal(html.includes(banned), false, banned);
    }
  } finally {
    delete process.env.SPIKE_ROOT;
    rmSync(spikeRoot, { recursive: true, force: true });
  }
});
