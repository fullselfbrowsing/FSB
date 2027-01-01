'use strict';

/**
 * The voice lock's engine among the extension's files. LiteRT.js weighs eleven
 * megabytes, so it is there only together with the model it runs. The model is
 * not in git: its licence is still open. Without it the extension has no voice
 * lock and leaves out the setting.
 *
 *   build()   for esbuild.config.js: bundles LiteRT.js into one classic script for
 *             the worker offscreen/voice-speaker-worker.js (one global, FsbLiteRt)
 *             and copies the two files it loads as WebAssembly, unchanged. Without
 *             the model it removes what an earlier build left.
 *   check()   for scripts/package-extension.mjs: engine and model go together.
 */

const fs = require('fs');
const path = require('path');

const EXTENSION = path.join(__dirname, '..', 'extension');
const MODEL = 'assets/voice/redimnet2-b0-1500ms.tflite';
const ENGINE = 'dist/voice';
const BUNDLE = 'litert.js';
const WASM = ['litert_wasm_compat_internal.js', 'litert_wasm_compat_internal.wasm'];

/** Says what it did, for the build's output. `root` is for tests. */
async function build({ root = EXTENSION } = {}) {
  const out = path.join(root, ENGINE);
  const had = fs.existsSync(out);
  fs.rmSync(out, { recursive: true, force: true });
  if (!fs.existsSync(path.join(root, MODEL))) {
    return `voice lock left out: no extension/${MODEL}` + (had ? ', so the engine of an earlier build is removed' : '');
  }
  fs.mkdirSync(out, { recursive: true });
  await require('esbuild').build({
    entryPoints: [path.join(EXTENSION, 'offscreen', 'voice-litert-entry.js')],
    outfile: path.join(out, BUNDLE),
    format: 'iife',
    sourcemap: false,
    platform: 'browser',
    target: ['chrome116'],
    bundle: true,
    legalComments: 'none',
  });
  const from = path.join(path.dirname(require.resolve('@litertjs/core')), '..', 'wasm');
  // Written anew: in the package they are marked as programs.
  for (const name of WASM) fs.writeFileSync(path.join(out, name), fs.readFileSync(path.join(from, name)));
  return `voice-engine -> extension/${ENGINE}`;
}

/** Whether the voice lock is whole in these files, or left out of them. Throws when it is neither. */
function check({ root = EXTENSION } = {}) {
  const model = fs.existsSync(path.join(root, MODEL));
  if (!model && !fs.existsSync(path.join(root, ENGINE))) return false;
  const missing = [BUNDLE, ...WASM].filter((name) => !fs.existsSync(path.join(root, ENGINE, name)));
  if (!model) throw new Error(`extension/${ENGINE} is there without the model it runs (extension/${MODEL}); run npm run build`);
  if (missing.length) throw new Error(`the voice lock's model is there without its engine (extension/${ENGINE}: ${missing.join(', ')}); run npm run build`);
  return true;
}

module.exports = { MODEL, ENGINE, FILES: [BUNDLE, ...WASM], build, check };
