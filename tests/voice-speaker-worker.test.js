'use strict';

/**
 * The worker of the voice lock's speaker model (offscreen/voice-speaker-worker.js)
 * with the real sound front end and a made-up LiteRT.js, in a context that has no
 * more than a worker has. scripts/voice-lock-engine-check.mjs runs it with the real
 * engine and model, in Chrome.
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const Mel = require('../extension/offscreen/voice-mel.js');

const OFFSCREEN = path.join(__dirname, '..', 'extension', 'offscreen');
const BASE = 'chrome-extension://fsb';
const SAMPLES = 24000;
const SIZE = 192;
const MODEL = Uint8Array.from([1, 2, 3, 4]);

const settle = () => new Promise((resolve) => setImmediate(resolve));
const piece = (level = 0.1) => Float32Array.from({ length: SAMPLES }, (_, i) => level * Math.sin(i / 7) + level * Math.sin(i / 3.1));
const values = (first, second = 0) => { const all = new Float32Array(SIZE); all[0] = first; all[1] = second; return all; };

/**
 * Starts the worker. `fail` names a step of the loading that goes wrong, and
 * `run(input)` is what the model says: the numbers of its answer.
 */
function start({ fail = '', run = () => values(3, 4) } = {}) {
  const told = [];
  const log = { scripts: [], loaded: [], fetched: [], compiled: [], devices: [], tensors: [] };
  const step = (name) => { if (fail === name) throw new Error(name); };

  class Tensor {
    constructor(data, shape) {
      Object.assign(this, { data, shape, deleted: 0 });
      log.tensors.push(this);
    }
    toTypedArray() { step('read'); return this.data; }
    delete() { this.deleted++; }
  }
  // As in LiteRT.js: without a word about the GPU it asks for one.
  class Environment {
    static async create(options = {}) {
      log.devices.push('webGpuDevice' in options ? options.webGpuDevice : 'asked for');
      return new Environment();
    }
  }
  const scripts = {
    'voice-mel.js': () => vm.runInContext(fs.readFileSync(path.join(OFFSCREEN, 'voice-mel.js'), 'utf8'), context),
    '../dist/voice/litert.js': () => {
      step('bundle');
      context.FsbLiteRt = Object.freeze({
        Environment,
        Tensor,
        async loadLiteRt(address) {
          step('engine');
          log.loaded.push(address);
          log.wasm = context.Module.locateFile('litert_wasm_compat_internal.wasm');
          await Environment.create();
        },
        async loadAndCompile(bytes, options) {
          step('model');
          log.compiled.push({ bytes: [...bytes], options: { ...options } });
          return { run: async (input) => { step('run'); return [new Tensor(await run(input), [1, SIZE])]; } };
        },
      });
    },
  };
  const context = vm.createContext({
    // The numbers come from outside the context, and `instanceof` must know them.
    Float32Array, Uint8Array, URL,
    location: { href: `${BASE}/offscreen/voice-speaker-worker.js` },
    importScripts(...names) {
      for (const name of names) {
        assert.ok(scripts[name], `an unknown script: ${name}`);
        log.scripts.push(name);
        scripts[name]();
      }
    },
    async fetch(address) {
      step('fetch');
      log.fetched.push(address);
      return { ok: fail !== 'missing', arrayBuffer: async () => MODEL.slice().buffer };
    },
    postMessage(message, transfer) { told.push({ ...message, transfer }); },
  });
  context.self = context;
  vm.runInContext(fs.readFileSync(path.join(OFFSCREEN, 'voice-speaker-worker.js'), 'utf8'), context);
  return { told, log, ask: (id, ...sent) => context.onmessage({ data: { id, piece: sent.length ? sent[0] : piece() } }) };
}

test('it loads the engine and the model by itself, from the extension and nowhere else', async () => {
  const { log, told } = start();
  await settle();
  assert.deepEqual(log.scripts, ['voice-mel.js', '../dist/voice/litert.js']);
  assert.deepEqual(log.loaded, [`${BASE}/dist/voice/litert_wasm_compat_internal.js`]);
  assert.equal(log.wasm, `${BASE}/dist/voice/litert_wasm_compat_internal.wasm`);
  assert.deepEqual(log.fetched, [`${BASE}/assets/voice/redimnet2-b0-1500ms.tflite`]);
  assert.deepEqual(log.compiled, [{ bytes: [...MODEL], options: { accelerator: 'wasm' } }]);
  assert.deepEqual(told, []);
});

test('it asks for no graphics card', async () => {
  const { log } = start();
  await settle();
  assert.deepEqual(log.devices, [null]);
});

test('the model sees the picture of the piece, and its answer comes back at length 1', async () => {
  const { told, log, ask } = start();
  ask(7);
  await settle();
  assert.equal(told.length, 1);
  assert.equal(told[0].id, 7);
  assert.deepEqual(told[0].print, values(0.6, 0.8));
  assert.equal(told[0].transfer.length, 1);
  assert.equal(told[0].transfer[0], told[0].print.buffer);
  assert.deepEqual([...log.tensors[0].shape], [1, 72, 149]);
  assert.deepEqual(log.tensors[0].data, Mel.of(piece()));
});

test('every tensor is deleted, the ones of a run that fails too', async () => {
  for (const fail of ['', 'run', 'read']) {
    const { told, log, ask } = start({ fail });
    ask(1);
    ask(2);
    await settle();
    assert.deepEqual(told.map(({ id, print }) => [id, print !== null]), [[1, !fail], [2, !fail]], fail);
    assert.equal(log.tensors.length, fail === 'run' ? 2 : 4, fail);
    assert.ok(log.tensors.every((tensor) => tensor.deleted === 1), `after "${fail}" a tensor is left or deleted twice`);
  }
});

test('numbers that are no direction are no signature', async () => {
  const answers = [values(0), values(1e-7), values(NaN), values(Infinity), new Float32Array(SIZE - 1).fill(1), values(1)];
  let at = 0;
  const { told, ask } = start({ run: () => answers[at++] });
  answers.forEach((_, i) => ask(i));
  await settle();
  assert.deepEqual(told.map(({ print }) => print !== null), [false, false, false, false, false, true]);
});

test('one at a time, and answered in the order of the asks', async () => {
  const running = [];
  let most = 0;
  let open = 0;
  const { told, ask } = start({
    run: () => new Promise((resolve) => {
      most = Math.max(most, ++open);
      running.push(() => { open--; resolve(values(1)); });
    }),
  });
  ask(1);
  ask(2, new Float32Array(5));
  ask(3);
  await settle();
  assert.deepEqual(told, []);
  assert.equal(running.length, 1);
  running[0]();
  await settle();
  running[1]();
  await settle();
  assert.deepEqual(told.map(({ id, print }) => [id, print !== null]), [[1, true], [2, false], [3, true]]);
  assert.equal(most, 1);
});

test('what is no piece never reaches the model', async () => {
  const { told, log, ask } = start();
  for (const [id, sent] of [null, undefined, 'sound', new Float32Array(SAMPLES + 1), new Float64Array(SAMPLES)].entries()) ask(id, sent);
  await settle();
  assert.deepEqual(told.map(({ id, print }) => [id, print]), [[0, null], [1, null], [2, null], [3, null], [4, null]]);
  assert.equal(log.tensors.length, 0);
});

test('when anything of it cannot be loaded, every answer is null', async () => {
  for (const fail of ['bundle', 'engine', 'fetch', 'missing', 'model']) {
    const { told, ask } = start({ fail });
    ask(1);
    await settle();
    ask(2);
    await settle();
    assert.deepEqual(told.map(({ id, print }) => [id, print]), [[1, null], [2, null]], fail);
  }
});
