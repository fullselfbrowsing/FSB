/**
 * The speaker model of the voice lock, in a dedicated worker of the offscreen
 * document, so that neither the microphone nor the page waits for it. It is
 * ReDimNet2-B0 without its sound front end, which is voice-mel.js, and it runs
 * in LiteRT.js as WebAssembly on the processor: the extension's CSP allows that
 * with 'wasm-unsafe-eval'. Nothing it is given leaves this computer.
 *
 * In:  { id, piece }   24000 samples of a sound, a Float32Array, -1..1 at 16 kHz
 * Out: { id, print }   the signature of the voice in it, 192 numbers of length 1,
 *                      or null when there is none to be had
 *
 * It loads the model as it starts, and answers in the order it is asked. When
 * the engine or the model cannot be loaded, every answer is null. Only the page
 * that made the worker can reach it, and nothing is logged.
 */
'use strict';

importScripts('voice-mel.js');

const ENGINE = '../dist/voice/';
const MODEL = '../assets/voice/redimnet2-b0-1500ms.tflite';
const SAMPLES = 24000;   // 1.5 s, the length the model is made for
const SIZE = 192;
const FLAT = 1e-6;       // shorter than this is no direction

const address = (path) => new URL(path, self.location.href).href;
const silent = () => {};

async function load() {
  importScripts(ENGINE + 'litert.js');
  const { Environment, loadAndCompile, loadLiteRt } = self.FsbLiteRt;
  // Left to itself the engine asks for the fast graphics card, which would wake
  // up in a laptop, and it writes a warning where there is none.
  const create = Environment.create;
  Environment.create = (options) => create.call(Environment, { ...options, webGpuDevice: null });
  // The build without threads and without relaxed SIMD, whose results may differ
  // between processors. Its script asks here for the .wasm file, and for where to
  // write to.
  self.Module = { locateFile: (file) => address(ENGINE + file), print: silent, printErr: silent };
  await loadLiteRt(address(ENGINE + 'litert_wasm_compat_internal.js'));
  const file = await fetch(address(MODEL));
  if (!file.ok) throw new Error('no model');
  return loadAndCompile(new Uint8Array(await file.arrayBuffer()), { accelerator: 'wasm' });
}

/** The numbers at length 1, or null when they are no direction at all. */
function unit(values) {
  let squares = 0;
  for (const value of values) squares += value * value;
  const length = Math.sqrt(squares);
  if (values.length !== SIZE || !Number.isFinite(length) || length < FLAT) return null;
  return Float32Array.from(values, (value) => value / length);
}

async function printOf(model, piece) {
  const picture = self.FsbVoiceMel.of(piece);
  // The engine's memory is not the browser's: what is not deleted stays.
  const taken = [];
  try {
    const input = new self.FsbLiteRt.Tensor(picture, [1, self.FsbVoiceMel.BANDS, picture.length / self.FsbVoiceMel.BANDS]);
    taken.push(input);
    const told = await model.run(input);
    taken.push(...told);
    return unit(told[0].toTypedArray());
  } finally {
    for (const tensor of taken) tensor.delete();
  }
}

const loading = load().catch(() => null);
let before = loading;

async function answer(id, piece) {
  let print = null;
  try {
    const model = await loading;
    if (model && piece instanceof Float32Array && piece.length === SAMPLES) print = await printOf(model, piece);
  } catch (_error) {
    print = null;
  }
  self.postMessage({ id, print }, print ? [print.buffer] : []);
}

self.onmessage = (event) => {
  const { id, piece } = event.data || {};
  before = before.then(() => answer(id, piece));
};
