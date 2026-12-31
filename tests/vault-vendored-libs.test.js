'use strict';

/**
 * The FSB vault's vendored libraries and the CSP that lets them run.
 *
 *   1. Provenance: extension/lib/vault-libs.json names each file's package,
 *      exact version, npm integrity, sha256 and licence, and the files on
 *      disk match it, the root package.json pins and package-lock.json.
 *   2. A fresh build from node_modules (scripts/vendor-vault-libs.mjs)
 *      reproduces every committed file byte for byte, also when the script
 *      is run through a symlink.
 *   3. The manifest CSP allows WebAssembly and nothing else beyond the MV3
 *      default.
 *   4. In a node:vm context shaped like the service worker (no DOMParser,
 *      Buffer, require or process; eval blocked; WebAssembly allowed) the
 *      libraries load in service-worker order, hash-wasm's Argon2 matches
 *      known answers, and kdbxweb writes a KDBX 4 file with Argon2id that it
 *      reads back, refusing a wrong password with InvalidKey.
 *   5. kdbxweb's own XML reader deletes tabs and, through xmldom, turns
 *      U+0085 and U+2028 into line feeds; once extension/vault/kdbx-engine.js
 *      has loaded, the round trip keeps all three in a user name and notes.
 *   6. Loaded before xmldom, kdbxweb has no XML parser, so the service
 *      worker must import xmldom.min.js first.
 *   7. With WebAssembly blocked, as under Chromium's default MV3 policy,
 *      Argon2 fails, which is why the manifest needs 'wasm-unsafe-eval'.
 *
 * tests/vault-keepassxc-cli.test.js checks the same files against a real
 * keepassxc-cli where one is installed.
 *
 * Run: node tests/vault-vendored-libs.test.js
 */

const { spawnSync } = require('child_process');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { pathToFileURL } = require('url');

const {
  ABSENT_GLOBALS,
  LIB_DIR,
  VAULT_LIB_LOAD_ORDER,
  createServiceWorkerContext,
  loadVaultLibs,
  loadVaultModules,
  runInServiceWorker,
} = require('./helpers/vault-sw-context');

const ROOT = path.join(__dirname, '..');

// The one CSP the extension declares. 'wasm-unsafe-eval' lets hash-wasm
// compile its Argon2 module; it does not allow eval or new Function.
const EXPECTED_EXTENSION_PAGES_CSP = "script-src 'self' 'wasm-unsafe-eval'; object-src 'self';";

const EXPECTED_PINS = Object.freeze({
  kdbxweb: '2.1.1',
  'hash-wasm': '4.13.0',
  '@xmldom/xmldom': '0.8.15',
});

let passed = 0;
let failed = 0;

function check(cond, msg) {
  if (cond) {
    passed++;
    console.log('  PASS:', msg);
  } else {
    failed++;
    console.error('  FAIL:', msg);
  }
}

function readJson(rel) {
  return JSON.parse(fs.readFileSync(path.join(ROOT, rel), 'utf8'));
}

function sha256(bytes) {
  return crypto.createHash('sha256').update(bytes).digest('hex');
}

function checkProvenance() {
  console.log('\n--- provenance: vault-libs.json, pins, lock and licences ---');
  const record = readJson('extension/lib/vault-libs.json');
  const rootPackage = readJson('package.json');
  const lock = readJson('package-lock.json');

  const files = Array.isArray(record.files) ? record.files : [];
  check(JSON.stringify(files.map((entry) => entry.file).sort()) === JSON.stringify([...VAULT_LIB_LOAD_ORDER].sort()),
    'vault-libs.json lists exactly ' + VAULT_LIB_LOAD_ORDER.join(', '));

  const licenseShas = new Map((record.licenses || []).map((entry) => [entry.file, entry.sha256]));
  for (const entry of files) {
    const abs = path.join(LIB_DIR, entry.file);
    const bytes = fs.existsSync(abs) ? fs.readFileSync(abs) : null;
    check(bytes !== null && sha256(bytes) === entry.sha256, `${entry.file} matches its recorded sha256`);
    check(EXPECTED_PINS[entry.name] === entry.version, `${entry.file} is ${entry.name} ${EXPECTED_PINS[entry.name]}`);
    check((rootPackage.dependencies || {})[entry.name] === entry.version,
      `package.json pins ${entry.name} to exactly ${entry.version}`);
    const locked = (lock.packages || {})[`node_modules/${entry.name}`] || {};
    check(locked.version === entry.version && locked.integrity === entry.integrity && /^sha512-/.test(entry.integrity || ''),
      `${entry.file} records the sha512 integrity package-lock.json holds for ${entry.name}`);
    check(entry.license === 'MIT', `${entry.name} is MIT licensed`);
    const licenses = Array.isArray(entry.licenses) ? entry.licenses : [];
    check(licenses.length > 0 && licenses.every((file) => licenseShas.has(file)),
      `${entry.file} names licence texts that vault-libs.json records`);
  }

  for (const [file, expectedSha] of licenseShas) {
    const abs = path.join(LIB_DIR, file);
    const text = fs.existsSync(abs) ? fs.readFileSync(abs) : null;
    check(text !== null && sha256(text) === expectedSha, `${file} matches its recorded sha256`);
  }
  // Its folder voice/ holds the voice lock's texts: tests/voice-engine-build.test.js.
  const licenseDir = path.join(LIB_DIR, 'licenses');
  const onDisk = fs.existsSync(licenseDir)
    ? fs.readdirSync(licenseDir).filter((name) => name !== 'voice').map((name) => `licenses/${name}`).sort() : [];
  check(JSON.stringify(onDisk) === JSON.stringify([...licenseShas.keys()].sort()),
    'extension/lib/licenses holds exactly the recorded licence texts, and those of the voice lock');
  for (const file of ['licenses/kdbxweb.txt', 'licenses/fflate.txt', 'licenses/hash-wasm.txt', 'licenses/xmldom.txt']) {
    const abs = path.join(LIB_DIR, file);
    const text = fs.existsSync(abs) ? fs.readFileSync(abs, 'utf8') : '';
    check(text.includes('Permission is hereby granted, free of charge'), `${file} is an MIT licence text`);
  }
  const notices = fs.readFileSync(path.join(LIB_DIR, 'licenses/hash-wasm-notices.txt'), 'utf8');
  check(notices.includes('Copyright 2009 The Go Authors.') && notices.includes('CC0 1.0'),
    "hash-wasm's notices carry Go's Argon2 licence and name BLAKE2b's CC0 grant");

  const kdbxwebEntry = files.find((entry) => entry.file === 'kdbxweb.min.js') || {};
  check(Array.isArray(kdbxwebEntry.bundles)
      && kdbxwebEntry.bundles.some((bundle) => bundle.name === 'fflate' && bundle.range === '^0.7.1' && bundle.license === 'MIT')
      && (kdbxwebEntry.licenses || []).includes('licenses/fflate.txt'),
    'kdbxweb.min.js records the fflate it bundles, with its licence');

  const banners = {
    'kdbxweb.min.js': '/*! kdbxweb v2.1.1, (c) 2021 Antelle, opensource.org/licenses/MIT */',
    'xmldom.min.js': '/*! @xmldom/xmldom v0.8.15 (MIT, https://github.com/xmldom/xmldom)',
  };
  for (const [file, banner] of Object.entries(banners)) {
    check(fs.readFileSync(path.join(LIB_DIR, file), 'utf8').startsWith(banner), `${file} keeps its licence banner`);
  }
  const argon2Head = fs.readFileSync(path.join(LIB_DIR, 'argon2.min.js'), 'utf8').slice(0, 200);
  check(argon2Head.includes('hash-wasm') && argon2Head.includes('@license MIT'), 'argon2.min.js keeps its licence banner');

  console.log('\n--- exact pins and the xmldom override ---');
  check((rootPackage.devDependencies || {}).esbuild === '0.24.2',
    'esbuild, which builds xmldom.min.js, is pinned exactly so the build is reproducible');
  check(JSON.stringify(rootPackage.overrides || {}) === JSON.stringify({ kdbxweb: { '@xmldom/xmldom': '0.8.15' } }),
    "package.json overrides kdbxweb's xmldom range (^0.7.4, which has known advisories) with 0.8.15");
  check(rootPackage.scripts && rootPackage.scripts['build:vault-libs'] === 'node scripts/vendor-vault-libs.mjs',
    'npm run build:vault-libs regenerates the vendored files');
  const xmldomRows = Object.entries(lock.packages || {}).filter(([key]) => key.endsWith('node_modules/@xmldom/xmldom'));
  check(xmldomRows.length === 1 && xmldomRows[0][0] === 'node_modules/@xmldom/xmldom' && xmldomRows[0][1].version === '0.8.15',
    'package-lock.json resolves a single @xmldom/xmldom 0.8.15, with no nested copy under kdbxweb');
}

async function checkFreshBuild() {
  console.log('\n--- a fresh build reproduces the committed files ---');
  const vendor = await import(pathToFileURL(path.join(ROOT, 'scripts', 'vendor-vault-libs.mjs')).href);
  let problems;
  try {
    problems = await vendor.checkVaultLibs(ROOT);
  } catch (error) {
    problems = [error.message];
  }
  check(problems.length === 0,
    'scripts/vendor-vault-libs.mjs --check finds no difference' + (problems.length ? ': ' + problems.join('; ') : ''));
  check(vendor.XMLDOM_GLOBAL === '@xmldom/xmldom', 'the xmldom bundle defines the global kdbxweb reads');

  // Run through a symlink, as from a symlinked checkout, the script must
  // still see that it was run and do the check, not exit quietly.
  const linkDir = fs.mkdtempSync(path.join(os.tmpdir(), 'fsb-vendor-link-'));
  try {
    const link = path.join(linkDir, 'vendor-vault-libs.mjs');
    let linked = true;
    try {
      fs.symlinkSync(path.join(ROOT, 'scripts', 'vendor-vault-libs.mjs'), link);
    } catch (_error) {
      linked = false;
      console.log('  SKIP: this system cannot make a symlink, so the symlinked run is not checked');
    }
    if (linked) {
      const run = spawnSync(process.execPath, [link, '--check'], { encoding: 'utf8', timeout: 120000 });
      check(run.status === 0 && /vendor-vault-libs: OK/.test(run.stdout),
        `run through a symlink, --check still checks (${(run.stdout || run.stderr || '').trim().split('\n').pop() || 'it printed nothing'})`);
    }
  } finally {
    fs.rmSync(linkDir, { recursive: true, force: true });
  }
}

function checkCsp() {
  console.log('\n--- manifest CSP ---');
  const manifest = readJson('extension/manifest.json');
  const csp = manifest.content_security_policy;
  check(csp && typeof csp === 'object' && JSON.stringify(Object.keys(csp)) === JSON.stringify(['extension_pages']),
    'content_security_policy declares extension_pages only (no sandbox policy)');
  check(csp && csp.extension_pages === EXPECTED_EXTENSION_PAGES_CSP,
    `extension_pages is exactly ${EXPECTED_EXTENSION_PAGES_CSP}`);
  const tokens = String((csp && csp.extension_pages) || '').split(/[\s;]+/).filter(Boolean);
  check(!tokens.includes("'unsafe-eval'"), "the CSP has no 'unsafe-eval'");
  check(!tokens.includes("'unsafe-inline'"), "the CSP has no 'unsafe-inline'");
  check(tokens.every((token) => !/^(https?:|wss?:|\*|data:|blob:)/.test(token)), 'the CSP allows no remote or data sources');
  check(!Object.prototype.hasOwnProperty.call(manifest, 'sandbox'), 'the manifest declares no sandbox pages');
}

// Runs inside the service-worker context: wires kdbxweb to hash-wasm, writes
// a KDBX 4 vault with Argon2id at 1 MiB, reads it back and tries a wrong
// password.
async function kdbxRoundTrip(input) {
  const kdbxweb = self.kdbxweb;
  const hashwasm = self.hashwasm;
  const engine = kdbxweb.CryptoEngine;
  const argon2Calls = [];
  engine.setArgon2Impl((password, salt, memory, iterations, length, parallelism, type, version) => {
    argon2Calls.push({ memory, iterations, length, parallelism, type, version });
    const argon2 = type === engine.Argon2TypeArgon2id ? hashwasm.argon2id
      : type === engine.Argon2TypeArgon2d ? hashwasm.argon2d : null;
    if (!argon2 || version !== 0x13) return Promise.reject(new Error('unsupported Argon2 variant'));
    return argon2({
      password: new Uint8Array(password),
      salt: new Uint8Array(salt),
      memorySize: memory,
      iterations,
      parallelism,
      hashLength: length,
      outputType: 'binary',
    });
  });

  const credentials = (text) => new kdbxweb.Credentials(kdbxweb.ProtectedValue.fromString(text));
  const db = kdbxweb.Kdbx.create(credentials(input.password), 'FSB vault test');
  db.setKdf(kdbxweb.Consts.KdfId.Argon2id);
  const ValueType = kdbxweb.VarDictionary.ValueType;
  db.header.kdfParameters.set('M', ValueType.UInt64, new kdbxweb.Int64(1024 * 1024));
  db.header.kdfParameters.set('I', ValueType.UInt64, new kdbxweb.Int64(2));
  db.header.kdfParameters.set('P', ValueType.UInt32, 1);

  const group = db.createGroup(db.getDefaultGroup(), 'FSB');
  const entry = db.createEntry(group);
  entry.fields.set('Title', input.title);
  entry.fields.set('UserName', input.username);
  entry.fields.set('Password', kdbxweb.ProtectedValue.fromString(input.secret));
  entry.fields.set('URL', input.url);
  entry.fields.set('Notes', input.notes);
  entry.fields.set('otp', kdbxweb.ProtectedValue.fromString(input.otp));
  entry.customData = new Map([['FSB_Match', { value: 'exact' }]]);
  entry.times.update();
  const uuid = entry.uuid.id;

  const saved = await db.save();
  const view = new DataView(saved);

  const loaded = await kdbxweb.Kdbx.load(saved, credentials(input.password));
  const loadedGroup = loaded.getDefaultGroup().groups.find((candidate) => candidate.name === 'FSB');
  const loadedEntry = loadedGroup && loadedGroup.entries.find((candidate) => candidate.uuid.id === uuid);
  const text = (value) => (value instanceof kdbxweb.ProtectedValue ? value.getText() : value);
  const fsbMatch = loadedEntry && loadedEntry.customData && loadedEntry.customData.get('FSB_Match');

  let wrongPassword = null;
  try {
    await kdbxweb.Kdbx.load(saved, credentials(input.password + '!'));
    wrongPassword = { loaded: true };
  } catch (error) {
    wrongPassword = { loaded: false, code: error.code, isKdbxError: error instanceof kdbxweb.KdbxError };
  }

  return {
    savedIsArrayBuffer: saved instanceof ArrayBuffer,
    byteLength: saved.byteLength,
    signature: [view.getUint32(0, true), view.getUint32(4, true)],
    version: { minor: view.getUint16(8, true), major: view.getUint16(10, true) },
    loadedVersion: { major: loaded.header.versionMajor, minor: loaded.header.versionMinor },
    kdfUuid: kdbxweb.ByteUtils.bytesToBase64(loaded.header.kdfParameters.get('$UUID')),
    expectedKdfUuid: kdbxweb.Consts.KdfId.Argon2id,
    cipherUuid: loaded.header.dataCipherUuid ? loaded.header.dataCipherUuid.toString() : null,
    expectedCipherUuid: kdbxweb.Consts.CipherId.Aes,
    entry: loadedEntry ? {
      title: text(loadedEntry.fields.get('Title')),
      username: text(loadedEntry.fields.get('UserName')),
      secret: text(loadedEntry.fields.get('Password')),
      secretProtected: loadedEntry.fields.get('Password') instanceof kdbxweb.ProtectedValue,
      url: text(loadedEntry.fields.get('URL')),
      notes: text(loadedEntry.fields.get('Notes')),
      otp: text(loadedEntry.fields.get('otp')),
      otpProtected: loadedEntry.fields.get('otp') instanceof kdbxweb.ProtectedValue,
      fsbMatch: fsbMatch ? fsbMatch.value : null,
    } : null,
    wrongPassword,
    argon2Calls,
  };
}

// Inputs for the round trip. The secrets are made up for this test. The
// user name and notes hold characters kdbxweb's own XML reader changes.
const ROUND_TRIP_INPUT = Object.freeze({
  password: 'vault-test-passphrase',
  title: 'Example',
  username: 'alice\tsmith@example.com',
  notes: 'col1\tcol2\u2028line separator\u0085next line',
  secret: 'correct horse battery staple',
  url: 'https://example.com/login',
  otp: 'otpauth://totp/Example:alice@example.com?secret=JBSWY3DPEHPK3PXP&period=30&digits=6&issuer=Example',
});

// Argon2 known answers for password "password", salt "somesalt", 32 bytes.
// The 64 MiB argon2id value is the reference implementation's published test
// vector (phc-winner-argon2 src/test.c). The others were computed with
// OpenSSL's Argon2 through Node's crypto.argon2Sync; p=4 matches what
// KeePassXC writes on most machines.
const ARGON2_VECTORS = Object.freeze([
  { type: 'argon2id', m: 65536, t: 2, p: 1, hex: '09316115d5cf24ed5a15a31a3ba326e5cf32edc24702987c02b6566f61913cf7' },
  { type: 'argon2id', m: 1024, t: 3, p: 4, hex: 'e3c3ff0547f31c037b332f7539fe30f6be8aabc4cf765d10eb34847a8f3fa43c' },
  { type: 'argon2d', m: 1024, t: 3, p: 4, hex: '33e9e3fead82a4e347f58ec1956e1384af7c7012fccebf9fd2c4e26dc6711e12' },
  { type: 'argon2d', m: 256, t: 2, p: 1, hex: '25c4ee8ba448054b49efc804e478b9d823be1f9bd2e99f51d6ec4007a3a1501f' },
]);

async function checkServiceWorkerRuntime() {
  console.log('\n--- the libraries in a service-worker-shaped context ---');
  const context = createServiceWorkerContext();
  const absentBefore = runInServiceWorker(context, (names) => names.filter((name) => typeof globalThis[name] !== 'undefined'), ABSENT_GLOBALS);
  check(absentBefore.length === 0, 'the context has no ' + ABSENT_GLOBALS.join(', ') + (absentBefore.length ? ' (found ' + absentBefore.join(', ') + ')' : ''));
  const evalBlocked = runInServiceWorker(context, () => {
    try { new Function('return 1'); return 'allowed'; } catch (error) { return error.name; }
  });
  check(evalBlocked === 'EvalError', 'the context blocks new Function, as the extension CSP does');
  const platform = runInServiceWorker(context, () => typeof WebAssembly === 'object'
    && typeof crypto.subtle.digest === 'function' && typeof crypto.getRandomValues === 'function'
    && typeof TextEncoder === 'function' && self === globalThis);
  check(platform, 'the context has self, WebAssembly, WebCrypto and TextEncoder, as the service worker does');

  loadVaultLibs(context, ['xmldom.min.js']);
  const xmldom = runInServiceWorker(context, () => {
    const lib = self['@xmldom/xmldom'];
    if (!lib) return null;
    const doc = new lib.DOMParser().parseFromString('<KeePassFile><Meta><Generator>FSB</Generator></Meta></KeePassFile>', 'text/xml');
    return {
      generator: doc.getElementsByTagName('Generator')[0].textContent,
      roundTrip: new lib.XMLSerializer().serializeToString(doc),
    };
  });
  check(xmldom && xmldom.generator === 'FSB' && xmldom.roundTrip.includes('<Generator>FSB</Generator>'),
    "xmldom.min.js defines self['@xmldom/xmldom'] with a working DOMParser and XMLSerializer");

  loadVaultLibs(context, ['kdbxweb.min.js', 'argon2.min.js']);
  const shape = runInServiceWorker(context, () => ({
    kdbxweb: typeof self.kdbxweb === 'object' && typeof self.kdbxweb.Kdbx === 'function',
    argon2: typeof self.hashwasm === 'object' && typeof self.hashwasm.argon2id === 'function' && typeof self.hashwasm.argon2d === 'function',
    setArgon2Impl: typeof (self.kdbxweb && self.kdbxweb.CryptoEngine && self.kdbxweb.CryptoEngine.setArgon2Impl) === 'function',
    leakedDom: typeof DOMParser !== 'undefined',
  }));
  check(shape.kdbxweb, 'kdbxweb.min.js defines self.kdbxweb');
  check(shape.argon2, 'argon2.min.js defines self.hashwasm.argon2d and argon2id');
  check(shape.setArgon2Impl, 'kdbxweb exposes CryptoEngine.setArgon2Impl');
  check(!shape.leakedDom, 'loading the libraries defines no global DOMParser');

  // kdbxweb 2.1.1 deletes U+0000 to U+0009 before parsing, TAB included,
  // and xmldom reads U+0085 and U+2028 as line ends (XML 1.1's rule). If a
  // new kdbxweb stops doing this, the engine's replacement can go.
  const sample = '<a>x\ty\u2028z\u0085w</a>';
  const bare = runInServiceWorker(context, (input) => self.kdbxweb.XmlUtils.parse(input).documentElement.textContent, sample);
  check(bare === 'xy\nz\nw', `bare kdbxweb loses the tab and turns U+2028 and U+0085 into line feeds (${JSON.stringify(bare)})`);
  loadVaultModules(context, ['kdbx-engine.js']);
  const fixed = runInServiceWorker(context, (input) => self.kdbxweb.XmlUtils.parse(input).documentElement.textContent, sample);
  check(fixed === 'x\ty\u2028z\u0085w', `with kdbx-engine.js loaded, all three are kept (${JSON.stringify(fixed)})`);

  for (const vector of ARGON2_VECTORS) {
    const hex = await runInServiceWorker(context, (input) => self.hashwasm[input.type]({
      password: 'password', salt: 'somesalt', parallelism: input.p, iterations: input.t,
      memorySize: input.m, hashLength: 32, outputType: 'hex',
    }), vector);
    check(hex === vector.hex, `${vector.type} m=${vector.m} KiB t=${vector.t} p=${vector.p} matches its known answer`);
  }

  const result = await runInServiceWorker(context, kdbxRoundTrip, ROUND_TRIP_INPUT);
  check(result.savedIsArrayBuffer && result.byteLength > 0, 'Kdbx.save() returns an ArrayBuffer');
  check(result.signature[0] === 0x9aa2d903 && result.signature[1] === 0xb54bfb67, 'the file starts with the KeePass signatures');
  check(result.version.major === 4 && result.version.minor === 0, 'the file is KDBX 4.0');
  check(result.loadedVersion.major === 4 && result.loadedVersion.minor === 0, 'the reloaded header says KDBX 4.0');
  check(result.kdfUuid === result.expectedKdfUuid, 'the file uses the Argon2id KDF');
  check(result.cipherUuid === result.expectedCipherUuid, 'the file uses AES-256');
  check(result.argon2Calls.length === 3
      && result.argon2Calls.every((call) => call.type === 2 && call.version === 0x13 && call.memory === 1024
        && call.iterations === 2 && call.parallelism === 1 && call.length === 32),
    'save, load and the wrong-password load each ran Argon2id v1.3 at 1 MiB, t=2, p=1 through hash-wasm');
  const entry = result.entry || {};
  check(entry.title === ROUND_TRIP_INPUT.title && entry.username === ROUND_TRIP_INPUT.username
      && entry.url === ROUND_TRIP_INPUT.url, 'Title, UserName (with a tab) and URL read back unchanged');
  check(entry.notes === ROUND_TRIP_INPUT.notes, `Notes keep a tab, U+2028 and U+0085 (${JSON.stringify(entry.notes)})`);
  check(entry.secret === ROUND_TRIP_INPUT.secret && entry.secretProtected, 'Password reads back unchanged and protected');
  check(entry.otp === ROUND_TRIP_INPUT.otp && entry.otpProtected, 'the otp field reads back unchanged and protected');
  check(entry.fsbMatch === 'exact', 'entry custom data reads back unchanged');
  check(result.wrongPassword && result.wrongPassword.loaded === false
      && result.wrongPassword.code === 'InvalidKey' && result.wrongPassword.isKdbxError,
    'a wrong password fails with KdbxError InvalidKey');
}

// Runs inside the service-worker context: saves a small vault with AES-KDF,
// which needs no Argon2, and reports whether it worked.
async function saveWithoutArgon2() {
  const kdbxweb = self.kdbxweb;
  try {
    const db = kdbxweb.Kdbx.create(new kdbxweb.Credentials(kdbxweb.ProtectedValue.fromString('order')), 'order');
    db.setKdf(kdbxweb.Consts.KdfId.Aes);
    db.header.kdfParameters.set('R', kdbxweb.VarDictionary.ValueType.UInt64, new kdbxweb.Int64(1));
    const saved = await db.save();
    const loaded = await kdbxweb.Kdbx.load(saved, new kdbxweb.Credentials(kdbxweb.ProtectedValue.fromString('order')));
    return loaded.meta.name === 'order' ? 'saved' : 'wrong name';
  } catch (error) {
    return 'failed: ' + String(error && error.message);
  }
}

async function checkLoadOrder() {
  console.log('\n--- xmldom must load before kdbxweb ---');
  const inOrder = loadVaultLibs(createServiceWorkerContext(), ['xmldom.min.js', 'kdbxweb.min.js']);
  check(await runInServiceWorker(inOrder, saveWithoutArgon2) === 'saved',
    'with xmldom loaded first, kdbxweb saves and reloads a vault');
  const reversed = createServiceWorkerContext();
  loadVaultLibs(reversed, ['kdbxweb.min.js']);
  loadVaultLibs(reversed, ['xmldom.min.js']);
  const outcome = await runInServiceWorker(reversed, saveWithoutArgon2);
  check(outcome.startsWith('failed'),
    'with kdbxweb loaded first it has no XML parser, so the service worker must import xmldom.min.js before it (' + outcome + ')');
}

async function checkWasmBlocked() {
  console.log("\n--- without 'wasm-unsafe-eval' ---");
  const context = loadVaultLibs(createServiceWorkerContext({ allowWasm: false }), ['argon2.min.js']);
  const outcome = await runInServiceWorker(context, () => self.hashwasm.argon2id({
    password: 'password', salt: 'somesalt', parallelism: 1, iterations: 1, memorySize: 64, hashLength: 32, outputType: 'hex',
  }).then(() => 'ran', (error) => String(error && error.message)));
  check(outcome !== 'ran' && /disallowed|wasm|WebAssembly/i.test(outcome),
    "Argon2 cannot run when WebAssembly is blocked, so the manifest needs 'wasm-unsafe-eval' (" + outcome + ')');
}

async function main() {
  checkProvenance();
  await checkFreshBuild();
  checkCsp();
  await checkServiceWorkerRuntime();
  await checkLoadOrder();
  await checkWasmBlocked();
  console.log(`\nvault-vendored-libs: ${passed} passed, ${failed} failed`);
  process.exit(failed > 0 ? 1 : 0);
}

main().catch((error) => {
  console.error('vault-vendored-libs: crashed:', error && error.stack ? error.stack : error);
  process.exit(1);
});
