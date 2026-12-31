/**
 * What the voice lock needs of LiteRT.js (@litertjs/core), Google's engine for
 * small models. esbuild.config.js bundles this file into
 * extension/dist/voice/litert.js, a classic script for the worker
 * voice-speaker-worker.js, and puts the engine's WebAssembly beside it.
 *
 * One global: FsbLiteRt.
 */
import { Environment, Tensor, loadAndCompile, loadLiteRt } from '@litertjs/core';

globalThis.FsbLiteRt = Object.freeze({ Environment, Tensor, loadAndCompile, loadLiteRt });
