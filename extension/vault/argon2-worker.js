/**
 * Argon2 for the Vault page's import, in a dedicated worker.
 *
 * The Vault page opens a .kdbx file with its own copy of kdbxweb (see
 * extension/vault/vault-io-page.js), which hands each Argon2 key derivation
 * here, so a database tuned to take seconds never freezes the page. It runs
 * hash-wasm's Argon2 from lib/argon2.min.js, which needs WebAssembly: the
 * extension's CSP allows it with 'wasm-unsafe-eval'.
 *
 * In:  { id, type: 'argon2d' | 'argon2id', password, salt (Uint8Arrays),
 *        memorySize (KiB), iterations, parallelism, hashLength }
 * Out: { id, ok: true, hash (a Uint8Array) } or { id, ok: false }.
 *
 * Only the page that made the worker can reach it. Nothing is logged, and
 * a failure says nothing about why: the inputs come from the person's
 * password.
 */
'use strict';

importScripts('../lib/argon2.min.js');

const ARGON2_TYPES = Object.freeze(['argon2d', 'argon2id']);

function wholeNumber(value) {
  return typeof value === 'number' && Number.isInteger(value) && value > 0;
}

function bytes(value) {
  return value instanceof Uint8Array ? value : null;
}

self.onmessage = async (event) => {
  const message = event && event.data;
  const id = message && typeof message.id === 'number' ? message.id : 0;
  const password = bytes(message && message.password);
  const salt = bytes(message && message.salt);
  const type = message && ARGON2_TYPES.indexOf(message.type) >= 0 ? message.type : '';
  const hashwasm = self.hashwasm;
  if (!id || !type || !password || !salt || !hashwasm || typeof hashwasm[type] !== 'function'
      || !wholeNumber(message.memorySize) || !wholeNumber(message.iterations)
      || !wholeNumber(message.parallelism) || !wholeNumber(message.hashLength)) {
    self.postMessage({ id, ok: false });
    return;
  }
  try {
    const hash = await hashwasm[type]({
      password,
      salt,
      memorySize: message.memorySize,
      iterations: message.iterations,
      parallelism: message.parallelism,
      hashLength: message.hashLength,
      outputType: 'binary',
    });
    password.fill(0);
    // A copy of its own, so handing its buffer over can never detach
    // memory hash-wasm still uses.
    const out = new Uint8Array(hash);
    self.postMessage({ id, ok: true, hash: out }, [out.buffer]);
  } catch (_error) {
    password.fill(0);
    self.postMessage({ id, ok: false });
  }
};
