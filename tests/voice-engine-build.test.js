'use strict';

/**
 * How the voice lock's engine (LiteRT.js) gets into the extension: only together
 * with the model it runs, which is not in git, so it must also go without
 * (scripts/voice-engine.cjs). And what goes with it: the exact version, the
 * licence texts, and that Safari, which has no voice lock, gets none of it.
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');

const Engine = require('../scripts/voice-engine.cjs');

const ROOT = path.join(__dirname, '..');
const LICENCES = path.join(ROOT, 'extension', 'lib', 'licenses', 'voice');
const read = (...at) => fs.readFileSync(path.join(ROOT, ...at), 'utf8');
const installed = (file) => path.join(path.dirname(require.resolve('@litertjs/core')), '..', 'wasm', file);

/** A folder that stands for extension/, with or without the model. */
function tree(t, { model = false, files = [] } = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'fsb-voice-engine-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  for (const file of [...(model ? [Engine.MODEL] : []), ...files.map((name) => `${Engine.ENGINE}/${name}`)]) {
    fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    fs.writeFileSync(path.join(root, file), 'x');
  }
  return root;
}

test('without the model the build leaves the engine out, and takes an old one away', async (t) => {
  const clean = tree(t);
  assert.match(await Engine.build({ root: clean }), /left out: no extension\/assets\/voice\/redimnet2-b0-1500ms\.tflite$/);
  assert.deepEqual(fs.readdirSync(clean), []);

  const stale = tree(t, { files: [...Engine.FILES, 'litert_wasm_internal.wasm'] });
  assert.match(await Engine.build({ root: stale }), /left out: .*, so the engine of an earlier build is removed$/);
  assert.equal(fs.existsSync(path.join(stale, Engine.ENGINE)), false);
  assert.equal(Engine.check({ root: stale }), false);
});

test('with the model the build puts the engine beside it, and nothing else', async (t) => {
  const root = tree(t, { model: true, files: ['litert_wasm_internal.wasm'] });
  assert.match(await Engine.build({ root }), /extension\/dist\/voice$/);
  const out = path.join(root, Engine.ENGINE);
  assert.deepEqual(fs.readdirSync(out).sort(), [...Engine.FILES].sort());
  assert.equal(Engine.check({ root }), true);
  for (const file of Engine.FILES.filter((name) => name !== 'litert.js')) {
    assert.ok(fs.readFileSync(path.join(out, file)).equals(fs.readFileSync(installed(file))), `${file} is not the package's own`);
  }

  // A classic script: importScripts takes no module.
  const context = vm.createContext({});
  vm.runInContext(fs.readFileSync(path.join(out, 'litert.js'), 'utf8'), context);
  assert.deepEqual(Object.keys(context), ['FsbLiteRt']);
  assert.deepEqual(Object.entries(context.FsbLiteRt).map(([name, value]) => [name, typeof value]).sort(),
    [['Environment', 'function'], ['Tensor', 'function'], ['loadAndCompile', 'function'], ['loadLiteRt', 'function']]);
});

test('half a voice lock is not packaged', (t) => {
  assert.equal(Engine.check({ root: tree(t) }), false);
  assert.throws(() => Engine.check({ root: tree(t, { model: true }) }), /without its engine .*litert\.js.*npm run build/);
  assert.throws(() => Engine.check({ root: tree(t, { model: true, files: Engine.FILES.slice(1) }) }), /without its engine \(extension\/dist\/voice: litert\.js\)/);
  assert.throws(() => Engine.check({ root: tree(t, { files: Engine.FILES }) }), /without the model it runs .*npm run build/);
  const packaging = read('scripts', 'package-extension.mjs');
  assert.ok(packaging.includes("('./voice-engine.cjs').check()"), 'the packaging script checks it');
  assert.ok(packaging.indexOf("('./voice-engine.cjs').check()") < packaging.indexOf("execFileSync('zip'"), 'before it packs');
  assert.ok(packaging.includes("if (whole) trial = '-voice-lock-trial';") && packaging.includes('fsb-extension-v${manifest.version}${trial}.zip'), 'and one with the model does not have the name of the store\'s');
  assert.ok(read('esbuild.config.js').includes("require('./scripts/voice-engine.cjs').build()"), 'npm run build builds it');
});

test('the worker and the build name the same files', () => {
  const worker = read('extension', 'offscreen', 'voice-speaker-worker.js');
  assert.ok(worker.includes(`'../${Engine.MODEL}'`));
  assert.ok(worker.includes(`'../${Engine.ENGINE}/'`));
  for (const file of ['litert.js', 'litert_wasm_compat_internal.js']) {
    assert.ok(Engine.FILES.includes(file) && worker.includes(`'${file}'`), file);
  }
});

test('the engine is pinned to the version whose signatures and notices were checked', () => {
  // With another version, run scripts/voice-lock-engine-check.mjs and go through
  // extension/lib/licenses/voice/litert-notices.txt again.
  const checked = '2.6.0';
  const { devDependencies, dependencies = {} } = JSON.parse(read('package.json'));
  const { packages } = JSON.parse(read('package-lock.json'));
  assert.equal(devDependencies['@litertjs/core'], checked);
  assert.equal(dependencies['@litertjs/core'], undefined);
  for (const name of ['@litertjs/core', '@litertjs/wasm-utils']) {
    const locked = packages[`node_modules/${name}`];
    assert.equal(locked.version, checked);
    assert.match(locked.integrity, /^sha512-/);
    assert.equal(locked.license, 'Apache-2.0');
  }
});

test('the licence texts of the engine and of the sound front end are in the package', () => {
  assert.deepEqual(fs.readdirSync(LICENCES).sort(), ['litert-notices.txt', 'litert.txt', 'redimnet.txt']);
  const phone = path.join(ROOT, 'android', 'app', 'src', 'main', 'assets', 'licenses');
  assert.equal(fs.readFileSync(path.join(LICENCES, 'litert.txt'), 'utf8'), fs.readFileSync(path.join(phone, 'litert-LICENSE.txt'), 'utf8'));
  assert.equal(fs.readFileSync(path.join(LICENCES, 'redimnet.txt'), 'utf8'), fs.readFileSync(path.join(phone, 'mit-redimnet.txt'), 'utf8'));
  assert.ok(read('extension', 'offscreen', 'voice-mel.js').includes('lib/licenses/voice/redimnet.txt'));
});

test('the notices name every library whose files the engine tells of', () => {
  const notices = fs.readFileSync(path.join(LICENCES, 'litert-notices.txt'), 'utf8');
  const names = {
    absl: 'Abseil', emscripten: 'Emscripten', ml_drift: 'ML Drift', odml: 'LiteRT', ruy: 'ruy', tcmalloc: 'TCMalloc', tensorflow: 'TensorFlow Lite',
  };
  const wasm = fs.readFileSync(installed('litert_wasm_compat_internal.wasm'), 'latin1');
  const found = [...new Set([...wasm.matchAll(/third_party\/([A-Za-z0-9_-]+)\//g)].map((match) => match[1]))].sort();
  assert.deepEqual(found, Object.keys(names).sort(), 'the engine holds other libraries than when its notices were written');
  // These leave other traces in it, or come with those above.
  const others = ['Eigen', 'XNNPACK', 'pthreadpool', 'cpuinfo', 'FP16', 'FXdiv', 'FlatBuffers', 'gemmlowp', 'FarmHash', 'Ooura', 'Dawn', 'musl', 'libc++'];
  for (const name of [...Object.values(names), ...others]) assert.ok(notices.includes(name), `the notices leave out ${name}`);
});

test('nothing of it goes to Safari', async () => {
  const { transformManifest } = await import('../scripts/build-safari.mjs');
  const files = [
    Engine.MODEL, ...Engine.FILES.map((name) => `${Engine.ENGINE}/${name}`), 'lib/licenses/voice/litert.txt',
    ...['voice-lock', 'voice-learner', 'voice-litert-entry', 'voice-mel', 'voice-speaker', 'voice-speaker-worker'].map((name) => `offscreen/${name}.js`),
  ];
  // The manifest of the Safari build drops each path that the build leaves out.
  const { web_accessible_resources: left } = transformManifest({
    permissions: [], web_accessible_resources: [{ resources: [...files, 'lib/licenses/fflate.txt', 'offscreen/voice-host.js'], matches: ['<all_urls>'] }],
  });
  assert.deepEqual(left[0].resources, ['lib/licenses/fflate.txt', 'offscreen/voice-host.js']);
});
