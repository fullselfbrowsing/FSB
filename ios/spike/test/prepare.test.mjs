import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createPrivateKey, X509Certificate } from 'node:crypto';
import { chmodSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { pinOf, selfSigned } from '../harness/cert.mjs';

const runFile = fileURLToPath(new URL('../harness/run.mjs', import.meta.url));
const run = (...args) => spawnSync(process.execPath, [runFile, ...args], { encoding: 'utf8' });
const field = (source, name) => new RegExp(`"${name}": "?([^",\\n]+)"?`).exec(source)?.[1];

function withFolders(body) {
  const root = mkdtempSync(join(tmpdir(), 'spike-prepare-'));
  const out = join(root, 'out');
  const state = join(root, 'state', 'identity');
  const prepare = (...more) => run('prepare', '--host', '127.0.0.1', '--port', '18443', '--out', out, '--state', state, ...more);
  const source = () => readFileSync(join(out, 'SpikeBuildConfig.generated.swift'), 'utf8');
  try {
    return body({ out, state, prepare, source });
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

test('prepare writes the Swift source with host, port, pin and token', () => {
  withFolders(({ out, state, prepare, source }) => {
    const result = prepare();
    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual(readdirSync(out), ['SpikeBuildConfig.generated.swift']);
    const text = source();
    assert.match(text, /@objc\(SpikeBuildConfig\)\s+final class SpikeBuildConfig: NSObject/);
    assert.match(text, /@objc static func values\(\) -> NSDictionary/);
    assert.equal(field(text, 'host'), '127.0.0.1');
    assert.equal(field(text, 'port'), '18443');
    assert.match(field(text, 'pin'), /^[A-Za-z0-9_-]{43}$/);
    assert.match(field(text, 'token'), /^[0-9a-f]{64}$/);
    assert.equal(field(text, 'pin'), pinOf(readFileSync(join(state, 'cert.pem'), 'utf8')));
    assert.ok(result.stdout.includes(field(text, 'pin')), 'the pin is not printed');
    assert.ok(!`${result.stdout}${result.stderr}`.includes(field(text, 'token')), 'the token is printed');
  });
});

test('the key, certificate, token and prepare.json are readable by the owner only', () => {
  withFolders(({ out, state, prepare, source }) => {
    prepare();
    assert.deepEqual(readdirSync(state).sort(), ['cert.pem', 'key.pem', 'prepare.json', 'token']);
    for (const name of readdirSync(state)) assert.equal(statSync(join(state, name)).mode & 0o777, 0o600, name);
    assert.equal(statSync(join(out, 'SpikeBuildConfig.generated.swift')).mode & 0o777, 0o600);
    assert.deepEqual(JSON.parse(readFileSync(join(state, 'prepare.json'), 'utf8')), { host: '127.0.0.1', port: 18443, pages_port: 18080 });
    assert.equal(readFileSync(join(state, 'token'), 'utf8').trim(), field(source(), 'token'));
  });
});

test('a second run keeps the pin and the token and takes the new port', () => {
  withFolders(({ state, prepare, source }) => {
    prepare();
    const first = source();
    chmodSync(join(state, 'token'), 0o644);
    assert.equal(prepare('--port', '18555').status, 0);
    assert.equal(statSync(join(state, 'token')).mode & 0o777, 0o600, 'the token stayed readable for others');
    assert.equal(field(source(), 'pin'), field(first, 'pin'));
    assert.equal(field(source(), 'token'), field(first, 'token'));
    assert.equal(field(source(), 'port'), '18555');
    assert.equal(JSON.parse(readFileSync(join(state, 'prepare.json'), 'utf8')).port, 18555);
    writeFileSync(join(state, 'cert.pem'), 'broken');
    assert.equal(prepare().status, 0);
    assert.notEqual(field(source(), 'pin'), field(first, 'pin'), 'a broken certificate was kept');
  });
});

test('an identity or a token that is broken is made anew, and prepare says that the runner no longer fits', () => {
  withFolders(({ state, prepare, source }) => {
    const first = prepare();
    assert.equal(first.stderr, '', 'the first run replaces nothing');
    assert.equal(prepare().stderr, '', 'a run that keeps everything replaces nothing');
    const paths = { key: join(state, 'key.pem'), cert: join(state, 'cert.pem'), token: join(state, 'token') };
    const faults = [
      ['a key of another certificate', 'pin', () => writeFileSync(paths.key, selfSigned().key)],
      ['a key that was cut short', 'pin', () => writeFileSync(paths.key, readFileSync(paths.key, 'utf8').slice(0, 120))],
      ['a certificate that was cut short', 'pin', () => writeFileSync(paths.cert, readFileSync(paths.cert, 'utf8').slice(0, 120))],
      ['a token that was cut short', 'token', () => writeFileSync(paths.token, readFileSync(paths.token, 'utf8').slice(0, 20))],
      ['an empty token', 'token', () => writeFileSync(paths.token, '')],
    ];
    for (const [name, changes, plant] of faults) {
      const before = source();
      plant();
      const result = prepare();
      assert.equal(result.status, 0, name);
      assert.notEqual(field(source(), changes), field(before, changes), `${name} was kept`);
      assert.match(result.stderr, /build and install the runner again/, name);
      const cert = new X509Certificate(readFileSync(paths.cert, 'utf8'));
      assert.ok(cert.checkPrivateKey(createPrivateKey(readFileSync(paths.key, 'utf8'))), `${name}: the pair does not fit`);
      assert.equal(prepare().stderr, '', `${name}: the next run still has something to replace`);
    }
    assert.deepEqual(readdirSync(state).sort(), ['cert.pem', 'key.pem', 'prepare.json', 'token'], 'a file was left behind');
  });
});

test('the port of the pages stands beside the port in the class and in prepare.json', () => {
  withFolders(({ state, prepare, source }) => {
    const kept = () => JSON.parse(readFileSync(join(state, 'prepare.json'), 'utf8')).pages_port;
    assert.equal(prepare().status, 0);
    assert.equal(field(source(), 'pages_port'), '18080', 'the default');
    assert.equal(kept(), 18080);
    assert.equal(prepare('--pages-port', '18081').status, 0);
    assert.equal(field(source(), 'pages_port'), '18081');
    assert.equal(field(source(), 'port'), '18443');
    assert.equal(kept(), 18081);
  });
  withFolders(({ out, prepare }) => {
    // The runner needs the port before the harness starts, and one server cannot have the port of the other.
    for (const port of ['0', '7225', '7227', '18443', '65536', 'x']) assert.equal(prepare('--pages-port', port).status, 2, port);
    assert.throws(() => readdirSync(out), /ENOENT/);
  });
});

test('prepare refuses an open address, a port of FSB and a call without --host', () => {
  withFolders(({ out, state, prepare }) => {
    assert.equal(prepare('--host', '0.0.0.0').status, 2);
    assert.equal(prepare('--port', '7226').status, 2);
    assert.equal(run('prepare', '--out', out, '--state', state).status, 2);
    assert.throws(() => readdirSync(out), /ENOENT/);
  });
});

test('an unknown verb or flag exits 2, and an import runs nothing', () => {
  assert.equal(run('launch').status, 2);
  assert.equal(run().status, 2);
  withFolders(({ prepare }) => assert.equal(prepare('--device', 'x').status, 2));
  const imported = spawnSync(process.execPath, ['--input-type=module', '-e', `await import(${JSON.stringify(pathToFileURL(runFile).href)})`], { encoding: 'utf8' });
  assert.equal(imported.status, 0, imported.stderr);
  assert.equal(imported.stdout + imported.stderr, '');
});
