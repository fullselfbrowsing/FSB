#!/usr/bin/env node
// Vendors the libraries behind the FSB vault into extension/lib and records
// where each file came from.
//
//   kdbxweb.min.js   kdbxweb's dist/kdbxweb.min.js, copied unchanged. A UMD
//                    build that sets self.kdbxweb when loaded as a classic
//                    script. fflate is bundled inside it.
//   argon2.min.js    hash-wasm's dist/argon2.umd.min.js, copied unchanged. A
//                    UMD build that sets self.hashwasm; its wasm is inlined
//                    as base64, so it makes no network request.
//   xmldom.min.js    @xmldom/xmldom bundled by esbuild into one IIFE that sets
//                    self['@xmldom/xmldom']. Only the service worker loads it,
//                    because it is the one context without DOMParser. kdbxweb
//                    reads that global when it loads, so the worker must
//                    import this file before kdbxweb.min.js.
//   vault-libs.json  name, version, npm integrity, sha256 and licence of each
//                    file above, plus the sha256 of each licence text.
//   licenses/        the licence texts of everything those files contain. Its
//                    folder voice/ is the voice lock's and not written here.
//
// Versions come from the exact pins in the root package.json; integrity comes
// from package-lock.json. tests/vault-vendored-libs.test.js checks the
// committed files against both and rebuilds them in memory.
//
// Usage:
//   npm run build:vault-libs                    rewrite the files
//   node scripts/vendor-vault-libs.mjs --check  exit 1 if a committed file
//                                               differs from a fresh build

import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
export const LIB_DIR = 'extension/lib';
export const MANIFEST_FILE = 'vault-libs.json';

// The global the xmldom bundle defines. kdbxweb's UMD wrapper reads exactly
// this name from the global object when no CommonJS or AMD loader exists.
export const XMLDOM_GLOBAL = '@xmldom/xmldom';

// hash-wasm's LICENSE says its C sources may carry their own licences. The
// Argon2 code compiled into argon2.min.js is a port of Go's, so Go's BSD
// notice travels with it. The BLAKE2b code is the reference implementation,
// offered under CC0, the OpenSSL licence or Apache 2.0; CC0 needs no notice,
// but it is named here so the record is complete.
const HASH_WASM_NOTICES = `Notices for the code compiled into argon2.min.js (hash-wasm)

hash-wasm's Argon2 (src/argon2.c) is a C port of the Argon2 implementation in
Go's golang.org/x/crypto/argon2 package, which carries this licence:

Copyright 2009 The Go Authors.

Redistribution and use in source and binary forms, with or without
modification, are permitted provided that the following conditions are
met:

   * Redistributions of source code must retain the above copyright
notice, this list of conditions and the following disclaimer.
   * Redistributions in binary form must reproduce the above
copyright notice, this list of conditions and the following disclaimer
in the documentation and/or other materials provided with the
distribution.
   * Neither the name of Google LLC nor the names of its
contributors may be used to endorse or promote products derived from
this software without specific prior written permission.

THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS
"AS IS" AND ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT
LIMITED TO, THE IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS FOR
A PARTICULAR PURPOSE ARE DISCLAIMED. IN NO EVENT SHALL THE COPYRIGHT
OWNER OR CONTRIBUTORS BE LIABLE FOR ANY DIRECT, INDIRECT, INCIDENTAL,
SPECIAL, EXEMPLARY, OR CONSEQUENTIAL DAMAGES (INCLUDING, BUT NOT
LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR SERVICES; LOSS OF USE,
DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER CAUSED AND ON ANY
THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY, OR TORT
(INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE
OF THIS SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.

hash-wasm's BLAKE2b (src/blake2b.c) is the BLAKE2 reference implementation,
Copyright 2012, Samuel Neves <sneves@dei.uc.pt>, modified by Dani Biro. It is
offered under CC0 1.0, the OpenSSL Licence or the Apache License 2.0, at the
user's option; FSB uses it under CC0 1.0 Universal
(https://creativecommons.org/publicdomain/zero/1.0/).
`;

// Each vendored file. `licenses` lists the licence texts written for it;
// `bundles` names packages compiled into the file without a banner of their own.
export const VAULT_LIBS = Object.freeze([
  Object.freeze({
    file: 'kdbxweb.min.js',
    name: 'kdbxweb',
    source: 'dist/kdbxweb.min.js',
    build: 'copied unchanged',
    licenses: ['licenses/kdbxweb.txt', 'licenses/fflate.txt'],
    bundles: ['fflate'],
  }),
  Object.freeze({
    file: 'argon2.min.js',
    name: 'hash-wasm',
    source: 'dist/argon2.umd.min.js',
    build: 'copied unchanged',
    licenses: ['licenses/hash-wasm.txt', 'licenses/hash-wasm-notices.txt'],
    bundles: [],
  }),
  Object.freeze({
    file: 'xmldom.min.js',
    name: '@xmldom/xmldom',
    source: 'lib/index.js',
    build: 'esbuild IIFE',
    licenses: ['licenses/xmldom.txt'],
    bundles: [],
  }),
]);

// Licence texts. `from` copies a package's LICENSE unchanged; `text` is written
// as given. `resolveFrom` names the package whose dependency `name` is, so the
// copy comes from the version that package actually resolves.
const LICENSE_TEXTS = Object.freeze([
  { file: 'licenses/kdbxweb.txt', name: 'kdbxweb', from: 'LICENSE' },
  { file: 'licenses/fflate.txt', name: 'fflate', resolveFrom: 'kdbxweb', from: 'LICENSE' },
  { file: 'licenses/hash-wasm.txt', name: 'hash-wasm', from: 'LICENSE' },
  { file: 'licenses/hash-wasm-notices.txt', text: HASH_WASM_NOTICES },
  { file: 'licenses/xmldom.txt', name: '@xmldom/xmldom', from: 'LICENSE' },
]);

export function sha256(bytes) {
  return createHash('sha256').update(bytes).digest('hex');
}

function readJson(path) {
  return JSON.parse(readFileSync(path, 'utf8'));
}

// Finds the directory Node would load `name` from when required in fromDir.
// It walks the node_modules lookup paths itself, because a package with an
// "exports" map (fflate) refuses require.resolve('<name>/package.json').
function packageDir(name, fromDir) {
  const requireFrom = createRequire(join(fromDir, 'package.json'));
  for (const base of requireFrom.resolve.paths(name) || []) {
    const dir = join(base, name);
    if (existsSync(join(dir, 'package.json'))) return dir;
  }
  throw new Error(`cannot find ${name} from ${fromDir}; run npm install`);
}

// Reads the exact pin for `name` from the root package.json and checks the
// installed package and the lock agree with it.
function pinnedPackage(root, name) {
  const rootPackage = readJson(join(root, 'package.json'));
  const pin = (rootPackage.dependencies || {})[name];
  if (!/^\d+\.\d+\.\d+$/.test(pin || '')) {
    throw new Error(`package.json must pin ${name} to an exact version (found ${JSON.stringify(pin)})`);
  }
  const dir = packageDir(name, root);
  const installed = readJson(join(dir, 'package.json'));
  if (installed.version !== pin) {
    throw new Error(`node_modules has ${name} ${installed.version} but package.json pins ${pin}; run npm install`);
  }
  const lock = readJson(join(root, 'package-lock.json'));
  const locked = lock.packages && lock.packages[`node_modules/${name}`];
  if (!locked || locked.version !== pin || !/^sha512-/.test(locked.integrity || '')) {
    throw new Error(`package-lock.json has no sha512 entry for ${name} ${pin}; run npm install`);
  }
  return { dir, version: pin, integrity: locked.integrity, license: installed.license, packageJson: installed };
}

function pinnedEsbuild(root) {
  const rootPackage = readJson(join(root, 'package.json'));
  const pin = (rootPackage.devDependencies || {}).esbuild;
  if (!/^\d+\.\d+\.\d+$/.test(pin || '')) {
    throw new Error(`package.json must pin esbuild to an exact version (found ${JSON.stringify(pin)})`);
  }
  const requireFromRoot = createRequire(join(root, 'package.json'));
  const esbuild = requireFromRoot('esbuild');
  if (esbuild.version !== pin) {
    throw new Error(`node_modules has esbuild ${esbuild.version} but package.json pins ${pin}; run npm install`);
  }
  return esbuild;
}

async function buildXmldom(root, pkg) {
  const esbuild = pinnedEsbuild(root);
  const result = await esbuild.build({
    stdin: {
      contents: `self[${JSON.stringify(XMLDOM_GLOBAL)}] = require(${JSON.stringify(pkg.packageJson.name)});\n`,
      resolveDir: root,
      sourcefile: 'xmldom-global.js',
      loader: 'js',
    },
    bundle: true,
    format: 'iife',
    platform: 'browser',
    target: 'chrome116',
    minify: true,
    charset: 'ascii',
    legalComments: 'inline',
    banner: {
      js: `/*! @xmldom/xmldom v${pkg.version} (MIT, https://github.com/xmldom/xmldom), ` +
        `bundled for the FSB service worker by scripts/vendor-vault-libs.mjs with esbuild ${esbuild.version} */`,
    },
    write: false,
    logLevel: 'silent',
  });
  if (result.errors.length || result.outputFiles.length !== 1) {
    throw new Error(`esbuild failed to bundle @xmldom/xmldom: ${JSON.stringify(result.errors)}`);
  }
  return { bytes: Buffer.from(result.outputFiles[0].contents), builtWith: `esbuild ${esbuild.version}` };
}

// Builds every output in memory. Returns a Map of paths relative to
// extension/lib to their bytes.
export async function buildVaultLibs(root = ROOT) {
  const outputs = new Map();
  const packages = new Map();
  for (const lib of VAULT_LIBS) packages.set(lib.name, pinnedPackage(root, lib.name));

  const licenseRecords = [];
  for (const entry of LICENSE_TEXTS) {
    let bytes;
    if (entry.text) {
      bytes = Buffer.from(entry.text, 'utf8');
    } else {
      const fromDir = entry.resolveFrom ? packages.get(entry.resolveFrom).dir : root;
      bytes = readFileSync(join(packageDir(entry.name, fromDir), entry.from));
    }
    outputs.set(entry.file, bytes);
    licenseRecords.push({ file: entry.file, sha256: sha256(bytes) });
  }

  const files = [];
  for (const lib of VAULT_LIBS) {
    const pkg = packages.get(lib.name);
    let bytes;
    let build = lib.build;
    if (lib.build === 'esbuild IIFE') {
      const built = await buildXmldom(root, pkg);
      bytes = built.bytes;
      build = `${built.builtWith} IIFE`;
    } else {
      bytes = readFileSync(join(pkg.dir, lib.source));
    }
    outputs.set(lib.file, bytes);
    const record = {
      file: lib.file,
      name: lib.name,
      version: pkg.version,
      integrity: pkg.integrity,
      source: lib.source,
      build,
      sha256: sha256(bytes),
      license: pkg.license,
      licenses: [...lib.licenses],
    };
    if (lib.bundles.length) {
      // The dist file does not say which version it bundled, so record the
      // range the package declares rather than whatever npm installed.
      record.bundles = lib.bundles.map((name) => {
        const range = (pkg.packageJson.dependencies || {})[name];
        const bundledPkg = readJson(join(packageDir(name, pkg.dir), 'package.json'));
        return { name, range, license: bundledPkg.license };
      });
    }
    files.push(record);
  }

  const manifest = {
    note: 'Written by scripts/vendor-vault-libs.mjs (npm run build:vault-libs). Do not edit by hand.',
    files,
    licenses: licenseRecords,
  };
  outputs.set(MANIFEST_FILE, Buffer.from(`${JSON.stringify(manifest, null, 2)}\n`, 'utf8'));
  return outputs;
}

// Compares a fresh build with the files on disk. Returns a list of problems.
export async function checkVaultLibs(root = ROOT) {
  const outputs = await buildVaultLibs(root);
  const libDir = join(root, LIB_DIR);
  const problems = [];
  for (const [rel, bytes] of outputs) {
    const abs = join(libDir, rel);
    if (!existsSync(abs)) problems.push(`${LIB_DIR}/${rel} is missing`);
    else if (!readFileSync(abs).equals(bytes)) problems.push(`${LIB_DIR}/${rel} differs from a fresh build`);
  }
  const licenseDir = join(libDir, 'licenses');
  if (existsSync(licenseDir)) {
    for (const name of readdirSync(licenseDir)) {
      if (name === 'voice') continue;
      if (!outputs.has(`licenses/${name}`)) problems.push(`${LIB_DIR}/licenses/${name} is not written by this script`);
    }
  }
  return problems;
}

async function main(argv) {
  if (argv.includes('--check')) {
    const problems = await checkVaultLibs(ROOT);
    if (problems.length) {
      console.error('vendor-vault-libs: the vendored vault libraries are out of date; run npm run build:vault-libs');
      for (const problem of problems) console.error(`  - ${problem}`);
      process.exit(1);
    }
    console.log('vendor-vault-libs: OK (vendored vault libraries match a fresh build)');
    return;
  }
  const outputs = await buildVaultLibs(ROOT);
  const libDir = join(ROOT, LIB_DIR);
  for (const [rel, bytes] of outputs) {
    const abs = join(libDir, rel);
    mkdirSync(dirname(abs), { recursive: true });
    writeFileSync(abs, bytes);
    console.log(`vendor-vault-libs: wrote ${LIB_DIR}/${rel} (${bytes.length} bytes)`);
  }
}

// Node gives this module its real path, but process.argv[1] as typed, so
// a run through a symlinked checkout compares real paths.
function runDirectly() {
  if (!process.argv[1]) return false;
  try {
    return import.meta.url === pathToFileURL(realpathSync(resolve(process.argv[1]))).href;
  } catch (_error) {
    return false;
  }
}

if (runDirectly()) {
  main(process.argv.slice(2)).catch((error) => {
    console.error(`vendor-vault-libs: ${error.message}`);
    process.exit(1);
  });
}
