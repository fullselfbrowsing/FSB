'use strict';

// Loads the vault's vendored libraries into a node:vm context shaped like the
// extension's MV3 service worker.
//
// What the context has, as a classic service worker does: self/globalThis,
// WebCrypto (crypto.getRandomValues and crypto.subtle), WebAssembly,
// TextEncoder/TextDecoder, URL/URLSearchParams, atob/btoa, timers,
// queueMicrotask, structuredClone, performance and console. It has no
// chrome or indexedDB; tests pass fakes (tests/helpers/vault-fakes.js).
// What it lacks: DOMParser, XMLSerializer, document, window, Buffer, process,
// require, module, exports and define. kdbxweb and hash-wasm are UMD builds
// that would take a CommonJS or AMD branch if any of the last four existed.
//
// Code generation follows the manifest CSP "script-src 'self'
// 'wasm-unsafe-eval'": eval and new Function throw, and WebAssembly compiles
// only while allowWasm is true (the default). Passing allowWasm: false gives
// Chromium's default MV3 policy, which blocks WebAssembly.
//
// Values cross realms carefully. The host's WebCrypto and TextEncoder hand
// back host ArrayBuffers and Uint8Arrays, which fail instanceof checks inside
// the context (kdbxweb checks `instanceof ArrayBuffer`), so results are copied
// into the context's own types. Node 20's WebCrypto rejects an ArrayBuffer
// from another realm, so ArrayBuffer arguments are passed as host views.

const fs = require('fs');
const path = require('path');
const util = require('util');
const vm = require('vm');
const { webcrypto } = require('crypto');

const LIB_DIR = path.join(__dirname, '..', '..', 'extension', 'lib');
const VAULT_DIR = path.join(__dirname, '..', '..', 'extension', 'vault');

// The order the service worker imports them in: kdbxweb captures the
// '@xmldom/xmldom' global when it loads.
const VAULT_LIB_LOAD_ORDER = Object.freeze(['xmldom.min.js', 'kdbxweb.min.js', 'argon2.min.js']);

// The vault's own scripts, in the order the service worker imports them.
const VAULT_MODULE_LOAD_ORDER = Object.freeze([
  'site-match.js', 'totp.js', 'vault-model.js', 'kdbx-engine.js',
  'vault-store.js', 'vault-keys.js', 'vault-service.js', 'vault-fill.js',
]);

const ABSENT_GLOBALS = Object.freeze([
  'DOMParser', 'XMLSerializer', 'document', 'window',
  'Buffer', 'process', 'require', 'module', 'exports', 'define',
]);

const SUBTLE_METHODS = Object.freeze([
  'decrypt', 'deriveBits', 'deriveKey', 'digest', 'encrypt', 'exportKey',
  'generateKey', 'importKey', 'sign', 'unwrapKey', 'verify', 'wrapKey',
]);

function createServiceWorkerContext({ allowWasm = true } = {}) {
  const context = vm.createContext({}, {
    name: 'fsb-vault-service-worker',
    codeGeneration: { strings: false, wasm: allowWasm },
  });
  const realm = vm.runInContext('({ ArrayBuffer, Uint8Array, Promise })', context);

  function intoRealm(value) {
    if (util.types.isArrayBuffer(value)) {
      const copy = new realm.ArrayBuffer(value.byteLength);
      new realm.Uint8Array(copy).set(new Uint8Array(value));
      return copy;
    }
    if (util.types.isUint8Array(value)) {
      const copy = new realm.Uint8Array(value.byteLength);
      copy.set(value);
      return copy;
    }
    return value;
  }

  // Algorithm dictionaries carry buffers too (an AES-CBC iv), so plain
  // objects and arrays are walked; views and CryptoKeys pass unchanged.
  function toHost(value) {
    if (util.types.isArrayBuffer(value)) return new Uint8Array(value);
    if (Array.isArray(value)) return value.map(toHost);
    if (value && typeof value === 'object' && !ArrayBuffer.isView(value) && !util.types.isCryptoKey(value)) {
      const copy = {};
      for (const key of Object.keys(value)) copy[key] = toHost(value[key]);
      return copy;
    }
    return value;
  }

  function settleInRealm(run) {
    return new realm.Promise((resolve, reject) => {
      Promise.resolve()
        .then(run)
        .then((result) => resolve(intoRealm(result)), reject);
    });
  }

  const subtle = {};
  for (const method of SUBTLE_METHODS) {
    subtle[method] = (...args) => settleInRealm(() => webcrypto.subtle[method](...args.map(toHost)));
  }
  const crypto = {
    subtle,
    getRandomValues: (array) => webcrypto.getRandomValues(array),
    randomUUID: () => webcrypto.randomUUID(),
  };

  const hostEncoder = new util.TextEncoder();
  class TextEncoder {
    get encoding() { return 'utf-8'; }
    encode(input = '') { return intoRealm(hostEncoder.encode(input)); }
  }
  const { TextDecoder } = util;

  const globals = {
    crypto,
    TextEncoder,
    TextDecoder,
    URL,
    URLSearchParams,
    atob: globalThis.atob,
    btoa: globalThis.btoa,
    setTimeout,
    clearTimeout,
    setInterval,
    clearInterval,
    queueMicrotask,
    structuredClone,
    performance,
    console,
  };
  for (const [name, value] of Object.entries(globals)) context[name] = value;
  vm.runInContext('globalThis.self = globalThis;', context);
  return context;
}

// Loads the vendored files in service-worker order. `only` limits the list,
// keeping that order.
function loadVaultLibs(context, only = VAULT_LIB_LOAD_ORDER) {
  for (const file of VAULT_LIB_LOAD_ORDER) {
    if (!only.includes(file)) continue;
    const source = fs.readFileSync(path.join(LIB_DIR, file), 'utf8');
    vm.runInContext(source, context, { filename: `extension/lib/${file}` });
  }
  return context;
}

// Loads extension/vault scripts into a context that already has the
// libraries, in service-worker order. `only` limits the list, keeping that
// order.
function loadVaultModules(context, only = VAULT_MODULE_LOAD_ORDER) {
  for (const file of VAULT_MODULE_LOAD_ORDER) {
    if (!only.includes(file)) continue;
    const source = fs.readFileSync(path.join(VAULT_DIR, file), 'utf8');
    vm.runInContext(source, context, { filename: `extension/vault/${file}` });
  }
  return context;
}

// Runs fn inside the context and returns its result. fn is serialised with
// toString(), so it must not close over host variables; pass JSON-safe input
// through `input` instead. Inside fn, every literal and constructor belongs
// to the context, as it would in the service worker.
function runInServiceWorker(context, fn, input) {
  const call = `(${fn.toString()})(${JSON.stringify(input === undefined ? null : input)})`;
  return vm.runInContext(call, context);
}

module.exports = {
  ABSENT_GLOBALS,
  LIB_DIR,
  VAULT_DIR,
  VAULT_LIB_LOAD_ORDER,
  VAULT_MODULE_LOAD_ORDER,
  createServiceWorkerContext,
  loadVaultLibs,
  loadVaultModules,
  runInServiceWorker,
};
