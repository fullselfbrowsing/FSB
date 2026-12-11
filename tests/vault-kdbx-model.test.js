'use strict';

/**
 * The FSB vault's KDBX engine (extension/vault/kdbx-engine.js) and entry
 * model (extension/vault/vault-model.js), run with the vendored libraries in
 * the service-worker-shaped context from tests/helpers/vault-sw-context.js.
 *
 *   1. The vault's own file: KDBX 4.0, AES-KDF at one round, keyed by the
 *      vault key as a raw key file. It saves, verifies and loads again, the
 *      caller's key bytes are unchanged after every use, and a wrong key,
 *      damaged bytes or a file FSB did not write are refused, always as
 *      vault_storage_error, a broken header included.
 *   2. Files from outside: kdbxweb's MIT fixtures (Argon2d, Argon2id,
 *      ChaCha20, KDBX 4.1, a version 2 key file alone) and the
 *      KeePassXC-made fixtures open with their password and key file; a
 *      wrong password or key file is vault_import_bad_key.
 *   3. Refusals before any key derivation: Twofish, Argon2 version 0x10,
 *      unknown KDFs, Argon2 secret keys, memory, iteration, lane and AES
 *      round counts over the caps (64-bit values too large for a number
 *      included), missing Argon2 settings, files that are not KDBX, other
 *      KDBX versions, damaged headers and oversized files. Argon2 never
 *      runs, and every refusal is an FsbVaultError.
 *   4. Exports: KDBX 4.0, Argon2d at 64 MiB with two lanes, AES-256, no
 *      deletion records, no FSB_* database custom data, no empty elements
 *      KeePassXC refuses; an optional key file; a password floor; the
 *      iteration calibration.
 *   5. Transfer copies and adopting a whole database keep everything,
 *      UUIDs, custom data, history, attachments and deletion records
 *      included.
 *   6. The UUID-keeping merge: new entries and groups arrive with their
 *      custom data, history and attachments; the newer copy of an entry
 *      wins and the older one goes to history, kept to HistoryMaxItems;
 *      history copies with no time are neither lost nor doubled; merging
 *      twice duplicates nothing; the source's Recycle Bin is skipped; an
 *      entry follows the more recent move, into or out of the target's
 *      Recycle Bin, and the stats count the ones left there.
 *   7. The fixes before every save, and history copies that keep custom
 *      data (kdbxweb's own pushHistory drops it).
 *   8. Text kdbxweb's own XML reader changed: tabs, U+2028 and U+0085 in
 *      user names, notes, custom fields and history survive the vault's own
 *      file, an export and an import (the KeePassXC-made fixtures hold them
 *      too), and a parse error, whichever parser reports it, quotes nothing
 *      from the decrypted file.
 *   9. The model: card and login classification across KeePassXC's,
 *      Strongbox's, KeePassDX's and Bitwarden's field names, Luhn and
 *      brands, expiry formats, the metadata agents see (it never holds a
 *      secret, nor a card number kept in a title or name however it is
 *      split), and the writers for logins and cards: a new login fills its
 *      own host only unless allowSubdomains is exactly true, null means
 *      "not given" and is never stored as text, values that are not text
 *      are refused, and a refused first save leaves no empty FSB group.
 *
 * scripts/kdbx-interop-check.mjs checks the same files against a real
 * keepassxc-cli, in CI's kdbx-interop job.
 *
 * Run: node tests/vault-kdbx-model.test.js
 */

const crypto = require('crypto');
const fs = require('fs');
const vm = require('vm');

const {
  createServiceWorkerContext,
  loadVaultLibs,
  loadVaultModules,
  runInServiceWorker,
} = require('./helpers/vault-sw-context');
const fixtures = require('./helpers/kdbx-fixtures');
const totp = require('../extension/vault/totp.js');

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

const context = loadVaultModules(loadVaultLibs(createServiceWorkerContext()));
const engine = context.FsbKdbxEngine;
const model = context.FsbVaultModel;
const kdbxweb = context.kdbxweb;
const vault = { engine, model };
const realm = vm.runInContext('({ ArrayBuffer, Uint8Array })', context);

// Every Argon2 run, counted, so a refusal can prove none happened.
const realHashwasm = context.hashwasm;
let argon2Runs = 0;
context.hashwasm = Object.assign({}, realHashwasm, {
  argon2d: (options) => { argon2Runs++; return realHashwasm.argon2d(options); },
  argon2id: (options) => { argon2Runs++; return realHashwasm.argon2id(options); },
});

function read(rel) {
  return fs.readFileSync(fixtures.fixturePath(rel));
}

function bytesOf(arrayBuffer) {
  return Buffer.from(new Uint8Array(arrayBuffer));
}

// An ArrayBuffer of the context's realm, as kdbxweb's own checks require.
function realmBuffer(bytes) {
  const buffer = new realm.ArrayBuffer(bytes.length);
  new realm.Uint8Array(buffer).set(bytes);
  return buffer;
}

function sameJson(a, b) {
  return JSON.stringify(a) === JSON.stringify(b);
}

// Where a KDBX file's outer header ends.
function headerLength(bytes) {
  const header = kdbxweb.KdbxHeader.read(new kdbxweb.BinaryStream(realmBuffer(bytes)),
    new kdbxweb.KdbxContext({ kdbx: new kdbxweb.Kdbx() }));
  return header.endPos;
}

async function errorOf(promiseOrFn) {
  try {
    await (typeof promiseOrFn === 'function' ? promiseOrFn() : promiseOrFn);
    return null;
  } catch (error) {
    return error;
  }
}

function describeError(error) {
  return error ? `${error.code}${error.reason ? `/${error.reason}` : ''}` : 'no error';
}

function text(value) {
  return value && typeof value.getText === 'function' ? value.getText() : value;
}

function isProtected(value) {
  return !!value && typeof value.getText === 'function';
}

function hasCustomData(entry, key) {
  return !!entry.customData && entry.customData.has(key);
}

async function openFixture(spec) {
  return engine.openFile(read(spec.file), {
    password: spec.password,
    keyFile: spec.keyFile ? read(spec.keyFile) : null,
  });
}

const SPARSE_XML = `<?xml version="1.0" encoding="UTF-8"?>
<KeePassFile>
  <Meta><Generator>sparse</Generator><HistoryMaxItems>4</HistoryMaxItems></Meta>
  <Root>
    <Group>
      <UUID>ISswf5uxTCe8F0+YSRojcA==</UUID>
      <Name>Sparse</Name>
      <Group>
        <UUID>ASswf5uxTCe8F0+YSRojcA==</UUID>
        <Name>Inner</Name>
        <Entry>
          <UUID>TOdREQ1cTUKRt9dEwB97yQ==</UUID>
          <String><Key>Title</Key><Value>Sparse login</Value></String>
          <String><Key>URL</Key><Value>https://sparse.example.com</Value></String>
        </Entry>
      </Group>
      <Group>
        <UUID>BSswf5uxTCe8F0+YSRojcA==</UUID>
        <Name>Set</Name>
        <IconID>7</IconID>
        <EnableSearching>False</EnableSearching>
        <EnableAutoType>True</EnableAutoType>
      </Group>
    </Group>
  </Root>
</KeePassFile>
`;

function loadSparse(password) {
  return kdbxweb.Kdbx.loadXml(SPARSE_XML, new kdbxweb.Credentials(kdbxweb.ProtectedValue.fromString(password || 'sparse')));
}

// A small vault with a login, a card, a note, a deleted login and FSB_*
// database custom data.
function buildVault(vaultKey) {
  const db = engine.createInternal(vaultKey);
  const group = model.saveGroup(db);
  const login = model.createLogin(db, group, {
    title: 'Example login', url: 'https://login.example.com/path', username: 'me@example.com',
    password: 'canary-own-password', otp: 'JBSWY3DPEHPK3PXP', notes: 'canary-own-notes',
  });
  const card = model.createCard(db, group, {
    nickname: 'Daily card', cardNumber: '4242 4242 4242 4242', cardholderName: 'Ann Owner',
    expiryMonth: '4', expiryYear: '2031', cvv: '987', pin: '2468',
    billingName: 'Ann Owner', addressLine1: '1 Road', addressLine2: '', city: 'Town', stateRegion: 'ST', postalCode: '12345', country: 'GB',
  });
  const note = db.createEntry(group);
  note.fields.set('Title', 'A note');
  note.fields.set('Notes', 'canary-own-note-body');
  const doomed = model.createLogin(db, group, { title: 'Doomed', url: 'https://doomed.example.com', username: 'x', password: 'canary-own-doomed' });
  db.move(doomed, null);
  db.meta.customData.set('FSB_Marker', { value: '1' });
  db.meta.customData.set('KPXC_RANDOM_SLUG', { value: 'kept' });
  return { db, login, card, note };
}

// ---- 1. The vault's own file ---------------------------------------------

async function checkInternalFile() {
  console.log('\n--- the vault\'s own file ---');
  const vaultKey = crypto.randomBytes(32);
  const original = Buffer.from(vaultKey);
  const { db, login, card } = buildVault(vaultKey);
  check(vaultKey.equals(original), 'creating the vault leaves the caller\'s key bytes unchanged');

  const bytes = await engine.saveInternal(db);
  check(vaultKey.equals(original), 'saving leaves the key bytes unchanged');
  const header = engine.inspectHeader(bytes);
  check(header.version === '4.0' && header.cipher === 'aes' && header.kdf.name === 'aes' && header.kdf.rounds === 1,
    `the file is KDBX ${header.version}, ${header.cipher}, ${header.kdf.name} with ${header.kdf.rounds} round`);

  const runsBefore = argon2Runs;
  const first = await engine.loadInternal(bytes, vaultKey);
  const second = await engine.loadInternal(bytes, vaultKey);
  check(vaultKey.equals(original), 'loading twice leaves the key bytes unchanged');
  check(sameJson(engine.entryIds(first), engine.entryIds(db)) && sameJson(engine.entryIds(second), engine.entryIds(db)),
    'both loads read every entry, with the same UUIDs');
  check(argon2Runs === runsBefore, 'loading the vault\'s own file runs no Argon2');

  const verified = await engine.verifyInternal(bytes, vaultKey, db);
  const reloadedLogin = engine.findEntry(verified, engine.idOf(login));
  check(!!reloadedLogin && text(reloadedLogin.fields.get('Password')) === 'canary-own-password'
      && isProtected(reloadedLogin.fields.get('Password')) && isProtected(reloadedLogin.fields.get('otp')),
    'verifyInternal returns the reloaded copy, with protected fields kept');
  check(/^[0-9a-f]{32}$/.test(engine.idOf(login)) && engine.idOf(login) === model.viewOf(db, login).id,
    'ids are the UUID as 32 lowercase hex characters');

  // UUIDs survive an edit and another save.
  model.applyLogin(engine.findEntry(verified, engine.idOf(login)), { username: 'changed@example.com' });
  const again = await engine.loadInternal(await engine.saveInternal(verified), vaultKey);
  const edited = engine.findEntry(again, engine.idOf(login));
  check(!!edited && model.fieldText(edited.fields, 'UserName') === 'changed@example.com'
      && !!engine.findEntry(again, engine.idOf(card)), 'entries keep their UUIDs across saves');

  const wrongKey = await errorOf(engine.loadInternal(bytes, crypto.randomBytes(32)));
  check(wrongKey && wrongKey.code === 'vault_storage_error' && wrongKey.reason === 'bad_key',
    `a wrong vault key is ${describeError(wrongKey)}`);
  const damaged = Buffer.from(bytesOf(bytes));
  damaged[damaged.length - 40] ^= 0xff;
  const damagedError = await errorOf(engine.loadInternal(damaged, vaultKey));
  check(damagedError && damagedError.code === 'vault_storage_error', `damaged bytes are ${describeError(damagedError)}`);
  const outsideRuns = argon2Runs;
  const outside = await errorOf(engine.loadInternal(read('kdbxweb/Argon2.kdbx'), vaultKey));
  check(outside && outside.code === 'vault_storage_error' && argon2Runs === outsideRuns,
    `a file FSB did not write is ${describeError(outside)}, before any Argon2`);
  // Whatever is wrong with the vault's own file, its header included, the
  // code is vault_storage_error, which the store's fallback relies on.
  const good = bytesOf(bytes);
  const signature = Buffer.from(good);
  signature.writeUInt32LE(0xb54bfb65, 4);
  const newerVersion = Buffer.from(good);
  newerVersion.writeUInt16LE(5, 10);
  const brokenFiles = [
    ['random bytes', crypto.randomBytes(4096)],
    ['no bytes', Buffer.alloc(0)],
    ['a header cut off at 40 bytes', good.subarray(0, 40)],
    ['a header cut off before its end', good.subarray(0, headerLength(good) - 8)],
    ['a KeePass 1 signature', signature],
    ['KDBX 5', newerVersion],
  ];
  for (const [name, input] of brokenFiles) {
    const loaded = await errorOf(engine.loadInternal(input, vaultKey));
    const verified = await errorOf(engine.verifyInternal(input, vaultKey, db));
    check(loaded && loaded.code === 'vault_storage_error' && loaded.reason === 'corrupt'
        && verified && verified.code === 'vault_storage_error' && verified.reason === 'corrupt',
      `${name} as the vault's own file: load ${describeError(loaded)}, verify ${describeError(verified)}`);
  }
  const shortKey = await errorOf(() => engine.createInternal(crypto.randomBytes(16)));
  check(shortKey && shortKey.code === 'invalid_request', 'a vault key that is not 32 bytes is refused');

  const extra = await engine.loadInternal(bytes, vaultKey);
  extra.createEntry(extra.getDefaultGroup());
  const mismatch = await errorOf(engine.verifyInternal(bytes, vaultKey, extra));
  check(mismatch && mismatch.code === 'vault_storage_error' && mismatch.reason === 'verify',
    'verifyInternal refuses bytes that do not hold what was written');
  return { bytes, vaultKey };
}

// ---- 2. Files from outside -----------------------------------------------

async function checkOutsideFiles() {
  console.log('\n--- files from outside ---');
  for (const spec of fixtures.KDBXWEB_FIXTURES) {
    const opened = await errorOf(async () => {
      const { db, info } = await openFixture(spec);
      check(info.version === spec.version && info.cipher === spec.cipher && info.kdf.name === spec.kdf,
        `${spec.name}: KDBX ${info.version}, ${info.cipher}, ${info.kdf.name}`);
      check(model.listLoginMetadata(db).length >= 2, `${spec.name}: FSB reads its logins`);
      return db;
    });
    check(opened === null, `${spec.name} opens (${describeError(opened)})`);
  }
  const kdbx41 = await openFixture(fixtures.KDBXWEB_FIXTURES.find((spec) => spec.version === '4.1'));
  const tagged = kdbx41.db.groups[0].groups[0].groups[0];
  check(tagged && tagged.name === 'With tags' && sameJson(tagged.tags, ['Another tag', 'Tag1']),
    'KDBX 4.1 group tags are read');

  const passwordDb = await openFixture(fixtures.KEEPASSXC_FIXTURES.password);
  check(passwordDb.info.version === '4.1', `the KeePassXC password fixture is KDBX ${passwordDb.info.version}`);
  fixtures.checkKeepassxcPasswordDb(vault, passwordDb.db, check, 'KeePassXC fixture');
  const keyFileDb = await openFixture(fixtures.KEEPASSXC_FIXTURES.keyFile);
  check(keyFileDb.info.version === '3.1', `the KeePassXC key-file fixture is KDBX ${keyFileDb.info.version}`);
  fixtures.checkKeepassxcKeyFileDb(vault, keyFileDb.db, check, 'KeePassXC key-file fixture');

  const argon2 = fixtures.KDBXWEB_FIXTURES[0];
  const wrong = await errorOf(engine.openFile(read(argon2.file), { password: 'not demo', keyFile: read(argon2.keyFile) }));
  check(wrong && wrong.code === 'vault_import_bad_key', `a wrong password is ${describeError(wrong)}`);
  const noKeyFile = await errorOf(engine.openFile(read(argon2.file), { password: 'demo' }));
  check(noKeyFile && noKeyFile.code === 'vault_import_bad_key', `a missing key file is ${describeError(noKeyFile)}`);
  const otherKeyFile = await errorOf(engine.openFile(read(fixtures.KEEPASSXC_FIXTURES.keyFile.file), {
    password: fixtures.KEEPASSXC_FIXTURES.keyFile.password, keyFile: read('kdbxweb/KeyV2.keyx'),
  }));
  check(otherKeyFile && otherKeyFile.code === 'vault_import_bad_key', `another key file is ${describeError(otherKeyFile)}`);
  // KeePass tells an empty password from none; KeePassXC tries both.
  const emptyPassword = kdbxweb.Kdbx.create(new kdbxweb.Credentials(kdbxweb.ProtectedValue.fromString('')), 'empty');
  emptyPassword.setKdf(kdbxweb.Consts.KdfId.Aes);
  emptyPassword.createEntry(emptyPassword.getDefaultGroup()).fields.set('UserName', 'empty-password');
  const emptyBytes = await emptyPassword.save();
  for (const [name, options] of [['an empty password', { password: '' }], ['no password at all', {}]]) {
    const opened = await errorOf(engine.openFile(bytesOf(emptyBytes), options));
    check(opened === null, `a database with an empty password opens when given ${name} (${describeError(opened)})`);
  }
  const brokenKeyFile = Buffer.from(read('kdbxweb/KeyV2.keyx').toString('utf8').replace(/Hash="[0-9A-F]+"/, 'Hash="00000000"'));
  const broken = await errorOf(engine.openFile(read('kdbxweb/KeyV2.kdbx'), { keyFile: brokenKeyFile }));
  check(broken && broken.code === 'vault_import_bad_key' && broken.reason === 'key_file',
    `a damaged .keyx file is ${describeError(broken)}`);
}

// ---- 3. Refusals before any key derivation -------------------------------

// Runs in the service-worker context: rewrites a KDBX file's outer header.
async function craftHeader(input) {
  const lib = self.kdbxweb;
  const buffer = lib.ByteUtils.arrayToBuffer(lib.ByteUtils.base64ToBytes(input.fileBase64));
  const header = lib.KdbxHeader.read(new lib.BinaryStream(buffer), new lib.KdbxContext({ kdbx: new lib.Kdbx() }));
  const rest = new Uint8Array(buffer, header.endPos);
  const ValueType = lib.VarDictionary.ValueType;
  const params = header.kdfParameters;
  switch (input.change) {
    case 'twofish': header.dataCipherUuid = new lib.KdbxUuid('rWjyn1dvS7mjatR6+WU0bA=='); break;
    case 'unknown-cipher': header.dataCipherUuid = new lib.KdbxUuid(lib.ByteUtils.arrayToBuffer(new Uint8Array(16).fill(7))); break;
    case 'argon2-0x10': params.set('V', ValueType.UInt32, 0x10); break;
    case 'argon2-memory': params.set('M', ValueType.UInt64, new lib.Int64(1024 * 1024 * 1024 + 1024)); break;
    case 'argon2-memory-at-cap': params.set('M', ValueType.UInt64, new lib.Int64(1024 * 1024 * 1024)); params.set('I', ValueType.UInt64, new lib.Int64(100)); params.set('P', ValueType.UInt32, 16); break;
    case 'argon2-iterations': params.set('I', ValueType.UInt64, new lib.Int64(101)); break;
    case 'argon2-parallelism': params.set('P', ValueType.UInt32, 17); break;
    case 'argon2-secret-key': params.set('K', ValueType.Bytes, lib.ByteUtils.arrayToBuffer(new Uint8Array(32).fill(1))); break;
    case 'unknown-kdf': params.set('$UUID', ValueType.Bytes, lib.ByteUtils.arrayToBuffer(new Uint8Array(16).fill(9))); break;
    case 'aes-rounds': params.set('R', ValueType.UInt64, new lib.Int64(1000000001)); break;
    case 'aes-rounds-v3': header.keyEncryptionRounds = 1000000001; break;
    // 2^53: too large for a JavaScript number, where kdbxweb's Int64 throws.
    case 'argon2-memory-2^53': params.set('M', ValueType.UInt64, new lib.Int64(0, 0x200000)); break;
    case 'argon2-iterations-2^64': params.set('I', ValueType.UInt64, new lib.Int64(0xffffffff, 0xffffffff)); break;
    case 'aes-rounds-2^53': params.set('R', ValueType.UInt64, new lib.Int64(0, 0x200000)); break;
    case 'argon2-no-version': params.remove('V'); break;
    case 'argon2-0x14': params.set('V', ValueType.UInt32, 0x14); break;
    case 'argon2-no-memory': params.remove('M'); break;
    default: throw new Error('unknown change ' + input.change);
  }
  const out = new lib.BinaryStream();
  header.write(out);
  const head = new Uint8Array(out.getWrittenBytes());
  const all = new Uint8Array(head.length + rest.length);
  all.set(head);
  all.set(rest, head.length);
  return lib.ByteUtils.bytesToBase64(all);
}

async function crafted(file, change) {
  const base64 = await runInServiceWorker(context, craftHeader, { fileBase64: read(file).toString('base64'), change });
  return Buffer.from(base64, 'base64');
}

async function checkRefusals() {
  console.log('\n--- refused before any key derivation ---');
  const argon2File = 'kdbxweb/Argon2.kdbx';
  const aesFile = 'kdbxweb/KDBX4.1.kdbx';
  const v3File = 'kdbxweb/KeyV2.kdbx';
  const cases = [
    ['Twofish (KDBX 4)', argon2File, 'twofish', 'cipher'],
    ['Twofish (KDBX 3)', v3File, 'twofish', 'cipher'],
    ['an unknown cipher', argon2File, 'unknown-cipher', 'cipher'],
    ['Argon2 version 0x10', argon2File, 'argon2-0x10', 'argon2_version'],
    ['Argon2 memory over 1 GiB', argon2File, 'argon2-memory', 'kdf_limits'],
    ['Argon2 over 100 iterations', argon2File, 'argon2-iterations', 'kdf_limits'],
    ['Argon2 over 16 lanes', argon2File, 'argon2-parallelism', 'kdf_lanes'],
    ['an Argon2 secret key', argon2File, 'argon2-secret-key', 'kdf'],
    ['an unknown KDF', argon2File, 'unknown-kdf', 'kdf'],
    ['AES-KDF over a billion rounds (KDBX 4)', aesFile, 'aes-rounds', 'kdf_limits'],
    ['AES-KDF over a billion rounds (KDBX 3)', v3File, 'aes-rounds-v3', 'kdf_limits'],
    ['Argon2 memory of 2^53 bytes', argon2File, 'argon2-memory-2^53', 'kdf_limits'],
    ['Argon2 iterations of 2^64 - 1', argon2File, 'argon2-iterations-2^64', 'kdf_limits'],
    ['AES-KDF rounds of 2^53', aesFile, 'aes-rounds-2^53', 'kdf_limits'],
    ['Argon2 with no version', argon2File, 'argon2-no-version', 'corrupt'],
    ['Argon2 version 0x14', argon2File, 'argon2-0x14', 'argon2_version'],
    ['Argon2 with no memory size', argon2File, 'argon2-no-memory', 'corrupt'],
  ];
  for (const [name, file, change, reason] of cases) {
    const bytes = await crafted(file, change);
    const before = argon2Runs;
    const error = await errorOf(engine.openFile(bytes, { password: 'demo', keyFile: read('kdbxweb/demo.key') }));
    check(engine.isVaultError(error) && error.code === 'vault_import_unsupported' && error.reason === reason && argon2Runs === before,
      `${name}: ${describeError(error)}, with no Argon2 run`);
  }
  const oversized = engine.inspectHeader(await crafted(argon2File, 'argon2-memory-2^53'));
  check(oversized.kdf.memoryBytes === Infinity && oversized.kdf.iterations > 0,
    'a 64-bit cost too large for a JavaScript number reads as Infinity, not an exception');
  const noVersion = await errorOf(engine.openFile(await crafted(argon2File, 'argon2-no-version'), { password: 'demo', keyFile: read('kdbxweb/demo.key') }));
  check(noVersion && !/0x10/.test(noVersion.message), `a missing Argon2 version is not reported as 0x10 ("${noVersion && noVersion.message}")`);

  const atCap = engine.inspectHeader(await crafted(argon2File, 'argon2-memory-at-cap'));
  check(engine.checkHeader(atCap) === atCap, 'exactly 1 GiB, 100 iterations and 16 lanes are allowed');

  const plain = read(argon2File);
  const notKdbx = await errorOf(engine.openFile(crypto.randomBytes(4096), { password: 'x' }));
  check(notKdbx && notKdbx.reason === 'not_kdbx', `random bytes: ${describeError(notKdbx)}`);
  const kdb = Buffer.from(plain);
  kdb.writeUInt32LE(0xb54bfb65, 4);
  const kdbError = await errorOf(engine.openFile(kdb, { password: 'x' }));
  check(kdbError && kdbError.reason === 'not_kdbx', `a KeePass 1 signature: ${describeError(kdbError)}`);
  const v5 = Buffer.from(plain);
  v5.writeUInt16LE(5, 10);
  const v5Error = await errorOf(engine.openFile(v5, { password: 'x' }));
  check(v5Error && v5Error.reason === 'version', `KDBX 5: ${describeError(v5Error)}`);
  const minor = Buffer.from(plain);
  minor.writeUInt16LE(2, 8);
  const minorError = await errorOf(engine.openFile(minor, { password: 'x' }));
  check(minorError && minorError.reason === 'version', `KDBX 4.2: ${describeError(minorError)}`);
  const truncated = await errorOf(engine.openFile(plain.subarray(0, 40), { password: 'x' }));
  check(truncated && truncated.code === 'vault_import_unsupported' && truncated.reason === 'corrupt',
    `a cut-off header: ${describeError(truncated)}`);
  const before = argon2Runs;
  const huge = await errorOf(engine.openFile(Buffer.alloc(engine.IMPORT_LIMITS.maxFileBytes + 1), { password: 'x' }));
  check(huge && huge.reason === 'too_large' && argon2Runs === before, `a file over 25 MiB: ${describeError(huge)}`);
  const bigKey = await errorOf(engine.openFile(plain, { password: 'demo', keyFile: Buffer.alloc(engine.IMPORT_LIMITS.maxKeyFileBytes + 1) }));
  check(bigKey && bigKey.code === 'vault_import_bad_key' && bigKey.reason === 'key_file', `a key file over 25 MiB: ${describeError(bigKey)}`);

  // Past the header check, the Argon2 adapter itself refuses version 0x10.
  engine.ensureArgon2();
  const adapter = await errorOf(kdbxweb.CryptoEngine.argon2(realmBuffer(Buffer.alloc(32)), realmBuffer(Buffer.alloc(32)),
    1024, 1, 32, 1, kdbxweb.CryptoEngine.Argon2TypeArgon2d, 0x10));
  check(adapter && adapter.reason === 'argon2_version', `the Argon2 adapter refuses version 0x10 (${describeError(adapter)})`);
}

// ---- 4. Exports ------------------------------------------------------------

function serializedXml(db) {
  return kdbxweb.XmlUtils.serialize(db.xml);
}

async function checkExports(internal) {
  console.log('\n--- exports ---');
  const { bytes, vaultKey } = internal;
  const original = Buffer.from(vaultKey);
  const password = 'correct horse battery staple';
  const exported = await engine.exportCopy(bytes, vaultKey, { password, iterations: 2 });
  check(vaultKey.equals(original), 'exporting leaves the vault key bytes unchanged');
  const info = engine.inspectHeader(exported.bytes);
  check(info.version === '4.0' && info.cipher === 'aes' && info.kdf.name === 'argon2d'
      && info.kdf.memoryBytes === 64 * 1024 * 1024 && info.kdf.parallelism === 2 && info.kdf.iterations === 2
      && info.kdf.argon2Version === 0x13,
    `the export is KDBX ${info.version}, ${info.cipher}, ${info.kdf.name} ${info.kdf.memoryBytes / 1048576} MiB, ${info.kdf.parallelism} lanes`);
  check(exported.version === '4.0' && exported.kdf.iterations === 2 && exported.entries === engine.entryIds(await engine.loadInternal(bytes, vaultKey)).length,
    'exportCopy reports the format and entry count');

  const own = await engine.loadInternal(bytes, vaultKey);
  check(own.deletedObjects.length > 0 && own.meta.customData.has('FSB_Marker'),
    'the vault itself holds a deletion record and FSB_* database custom data');
  const { db } = await engine.openFile(exported.bytes, { password });
  check(sameJson(engine.entryIds(db), engine.entryIds(own)) && sameJson(engine.groupIds(db), engine.groupIds(own)),
    'the export opens with every entry and group, UUIDs kept');
  check(db.deletedObjects.length === 0, 'the export holds no deletion records');
  check(!Array.from(db.meta.customData.keys()).some((key) => key.startsWith('FSB_')) && db.meta.customData.has('KPXC_RANDOM_SLUG'),
    'the export drops FSB_* database custom data and keeps the rest');
  const exportedLogin = model.logins(db).find((view) => model.fieldText(view.fields, 'Title') === 'Example login');
  check(!!exportedLogin && exportedLogin.customData.get('FSB_Match').value === 'exact'
      && model.saveGroup(db).customData.get('FSB_SaveGroup').value === '1',
    'entry and group custom data stay in the export');

  // KeePassXC always keeps an entry's Password protected. A card has an
  // empty one, which kdbxweb reads back as plain text; written that way,
  // every later Merge of the same export into KeePassXC warned of
  // "conflicting changes" for each card. History copies are written too.
  const withHistory = await engine.loadInternal(bytes, vaultKey);
  const cardEntry = model.cards(withHistory)[0].entry;
  engine.pushHistory(withHistory, cardEntry);
  cardEntry.fields.set('Title', 'Daily card, renamed');
  const historyKey = crypto.randomBytes(32);
  engine.useVaultKey(withHistory, historyKey);
  const historyBytes = await engine.saveInternal(withHistory);
  const reloadedCard = model.cards(await engine.loadInternal(historyBytes, historyKey))[0].entry;
  check(reloadedCard.fields.get('Password') === '' && reloadedCard.history.length === 1,
    'inside the vault, a card\'s empty Password reads back as plain text (kdbxweb drops the flag on empty values)');
  const historyExport = await engine.exportCopy(historyBytes, historyKey, { password, iterations: 2 });
  const exportXml = serializedXml(await kdbxweb.Kdbx.load(realmBuffer(bytesOf(historyExport.bytes)),
    new kdbxweb.Credentials(kdbxweb.ProtectedValue.fromString(password)), { preserveXml: true }));
  const passwordValues = exportXml.match(/<Key>Password<\/Key>\s*<Value[^>]*\/?>/g) || [];
  const historyPasswords = (exportXml.match(/<History>[\s\S]*?<\/History>/g) || []).join('').match(/<Key>Password<\/Key>/g) || [];
  check(passwordValues.length >= 4 && historyPasswords.length >= 1
      && passwordValues.every((value) => /Protected="True"/.test(value)),
    `every Password in the export is protected, empty ones and history copies included (${passwordValues.length} values)`);

  const keyFile = await engine.createKeyFile();
  check(/<KeyFile>[\s\S]*<Version>2\.0<\/Version>[\s\S]*<Data Hash="[0-9A-F]{8}">/.test(bytesOf(keyFile.buffer).toString('utf8')),
    'createKeyFile writes a version 2 .keyx file');
  const keyed = await engine.exportCopy(bytes, vaultKey, { password, keyFile, iterations: 2 });
  const keyedOpen = await errorOf(engine.openFile(keyed.bytes, { password, keyFile }));
  const keyedNoKey = await errorOf(engine.openFile(keyed.bytes, { password }));
  check(keyedOpen === null && keyedNoKey && keyedNoKey.code === 'vault_import_bad_key',
    'an export with a key file needs both the password and the key file');

  for (const short of ['', 'short', 'a'.repeat(engine.MIN_EXPORT_PASSWORD_LENGTH - 1)]) {
    const error = await errorOf(engine.exportCopy(bytes, vaultKey, { password: short, iterations: 2 }));
    check(error && error.code === 'invalid_request', `an export password of ${short.length} characters is refused`);
  }
  for (const iterations of [0, 1, 2.5, 101, 'many']) {
    const error = await errorOf(engine.exportCopy(bytes, vaultKey, { password, iterations }));
    check(error && error.code === 'invalid_request',
      `${JSON.stringify(iterations)} export iterations are refused (${engine.EXPORT_KDF.minIterations} to ${engine.EXPORT_KDF.maxIterations} are allowed)`);
  }

  // A database whose groups and metadata leave out values KeePassXC needs.
  const sparse = await loadSparse();
  const sparseKey = crypto.randomBytes(32);
  engine.useVaultKey(sparse, sparseKey);
  const sparseBytes = await engine.saveInternal(sparse);
  const sparseExport = await engine.exportCopy(sparseBytes, sparseKey, { password, iterations: 2 });
  const withXml = await kdbxweb.Kdbx.load(realmBuffer(bytesOf(sparseExport.bytes)),
    new kdbxweb.Credentials(kdbxweb.ProtectedValue.fromString(password)), { preserveXml: true });
  const xml = serializedXml(withXml);
  const empty = ['EnableSearching', 'EnableAutoType', 'IconID', 'UsageCount', 'HistoryMaxItems', 'HistoryMaxSize',
    'MaintenanceHistoryDays', 'MasterKeyChangeRec', 'MasterKeyChangeForce']
    .filter((name) => new RegExp(`<${name}\\s*/>|<${name}></${name}>`).test(xml));
  check(empty.length === 0, `the export has no empty element KeePassXC refuses${empty.length ? ` (${empty.join(', ')})` : ''}`);
  check(/<EnableSearching>null<\/EnableSearching>/.test(xml) && /<EnableSearching>False<\/EnableSearching>/.test(xml)
      && /<HistoryMaxItems>4<\/HistoryMaxItems>/.test(xml),
    'missing values become KeePass defaults; values that were there stay');

  // A KDBX 4.1 vault exports as 4.0.
  const adopted = (await openFixture(fixtures.KEEPASSXC_FIXTURES.password)).db;
  const adoptedKey = crypto.randomBytes(32);
  engine.useVaultKey(adopted, adoptedKey);
  const adoptedBytes = await engine.saveInternal(adopted);
  check(engine.inspectHeader(adoptedBytes).version === '4.1', 'an adopted KDBX 4.1 database stays 4.1 inside the vault');
  const adoptedExport = await engine.exportCopy(adoptedBytes, adoptedKey, { password, iterations: 2 });
  const reread = await engine.openFile(adoptedExport.bytes, { password });
  check(reread.info.version === '4.0' && reread.db.deletedObjects.length === 0
      && model.listCardMetadata(reread.db).length === 4 && model.listLoginMetadata(reread.db).length === 4,
    'its export is KDBX 4.0 with no deletion records and every login and card');

  console.log('\n--- export iterations ---');
  const clock = (elapsed) => {
    let calls = 0;
    return () => (calls++ === 0 ? 1000 : 1000 + elapsed);
  };
  check(await engine.calibrateExportIterations({ now: clock(50) }) === 20, '50 ms per iteration gives 20 iterations for 1 s');
  check(await engine.calibrateExportIterations({ now: clock(50), targetMs: 500 }) === 10, 'the target time can be lowered');
  check(await engine.calibrateExportIterations({ now: clock(2000) }) === engine.EXPORT_KDF.minIterations,
    `a slow machine still gets ${engine.EXPORT_KDF.minIterations} iterations`);
  check(await engine.calibrateExportIterations({ now: clock(0) }) === engine.EXPORT_KDF.maxIterations,
    `a fast one gets at most ${engine.EXPORT_KDF.maxIterations}, which FSB's own import accepts`);
  const calibrated = await engine.exportCopy(bytes, vaultKey, { password, now: clock(100) });
  check(calibrated.kdf.iterations === 10 && engine.inspectHeader(calibrated.bytes).kdf.iterations === 10,
    'without an iteration count, the export calibrates one');
  const nullCount = await errorOf(async () => {
    const result = await engine.exportCopy(bytes, vaultKey, { password, iterations: null, now: clock(100) });
    check(result.kdf.iterations === 10, 'an iteration count of null calibrates too, as a form sends for an empty field');
  });
  check(nullCount === null, `an iteration count of null is not refused (${describeError(nullCount)})`);
  check(engine.EXPORT_KDF.name === 'argon2d' && engine.EXPORT_KDF.memoryKiB === 65536 && engine.EXPORT_KDF.parallelism === 2
      && engine.EXPORT_KDF.targetMs === 1000, 'the export KDF is Argon2d, 64 MiB, 2 lanes, about 1 s');
}

// ---- 8. Text kdbxweb's own XML reader changed --------------------------------

const TAB_USER = 'tab\tuser@example.com';
const ODD_NOTES = 'col1\tcol2\u2028line separator\u0085next line\nlast';

function oddTextOf(entry) {
  return {
    username: text(entry.fields.get('UserName')),
    notes: text(entry.fields.get('Notes')),
    custom: text(entry.fields.get('Column\tlist')),
    history: entry.history.map((old) => text(old.fields.get('Notes'))),
  };
}

const ODD_EXPECTED = { username: TAB_USER, notes: ODD_NOTES, custom: 'a\tb', history: [ODD_NOTES] };

async function checkXmlText() {
  console.log('\n--- text kdbxweb\'s own XML reader changed ---');
  const vaultKey = crypto.randomBytes(32);
  const db = engine.createInternal(vaultKey);
  const login = model.createLogin(db, null, {
    url: 'https://tabs.example.com', username: TAB_USER, password: 'canary-tab-password', notes: ODD_NOTES,
  });
  login.fields.set('Column\tlist', 'a\tb');
  engine.pushHistory(db, login);
  model.applyLogin(login, { password: 'canary-tab-password-2' });
  const id = engine.idOf(login);
  const bytes = await engine.saveInternal(db);
  const reloaded = engine.findEntry(await engine.loadInternal(bytes, vaultKey), id);
  check(!!reloaded && sameJson(oddTextOf(reloaded), ODD_EXPECTED),
    `the vault's own file keeps tabs, U+2028 and U+0085 in the user name, notes, a custom field and history (${JSON.stringify(reloaded && oddTextOf(reloaded))})`);
  const twice = engine.findEntry(await engine.loadInternal(await engine.saveInternal(await engine.loadInternal(bytes, vaultKey)), vaultKey), id);
  check(!!twice && sameJson(oddTextOf(twice), ODD_EXPECTED), 'and keeps them through another save and load');
  const password = 'xml text export passphrase';
  const exported = await engine.exportCopy(bytes, vaultKey, { password, iterations: 2 });
  const imported = engine.findEntry((await engine.openFile(exported.bytes, { password })).db, id);
  check(!!imported && sameJson(oddTextOf(imported), ODD_EXPECTED), 'so does an export, opened again as an import');

  // Control characters XML 1.0 forbids are still removed, as kdbxweb
  // removes them; KeePassXC never writes them.
  login.fields.set('Notes', 'bell\u0007 and form feed\u000c');
  const stripped = engine.findEntry(await engine.loadInternal(await engine.saveInternal(db), vaultKey), id);
  check(!!stripped && text(stripped.fields.get('Notes')) === 'bell and form feed',
    'control characters XML 1.0 does not allow are removed, as before');

  console.log('\n--- a parse error quotes nothing from the file ---');
  const canary = 'canary-xml-content';
  // xmldom quotes an unquoted attribute value in its error.
  const badXml = `<KeePassFile><Meta><Generator c=${canary}>x</Generator></Meta><Root/></KeePassFile>`;
  const serialize = kdbxweb.XmlUtils.serialize;
  const leaks = (error) => !error || [error.message, error.stack, String(error), JSON.stringify(error)].some((part) => String(part).includes(canary));
  async function withBadXml(save) {
    kdbxweb.XmlUtils.serialize = () => badXml;
    try {
      return await save();
    } finally {
      kdbxweb.XmlUtils.serialize = serialize;
    }
  }
  const brokenInternal = await withBadXml(() => engine.saveInternal(engine.createInternal(vaultKey)));
  const internalError = await errorOf(engine.loadInternal(brokenInternal, vaultKey));
  check(internalError && internalError.code === 'vault_storage_error' && internalError.reason === 'corrupt' && !leaks(internalError),
    `the vault's own file: ${describeError(internalError)}, "${internalError && internalError.message}"`);
  const outside = kdbxweb.Kdbx.create(new kdbxweb.Credentials(kdbxweb.ProtectedValue.fromString('outside')), 'outside');
  outside.setKdf(kdbxweb.Consts.KdfId.Aes);
  outside.header.kdfParameters.set('R', kdbxweb.VarDictionary.ValueType.UInt64, new kdbxweb.Int64(1));
  const brokenImport = await withBadXml(() => outside.save());
  const importError = await errorOf(engine.openFile(bytesOf(brokenImport), { password: 'outside' }));
  check(importError && importError.code === 'vault_import_unsupported' && importError.reason === 'corrupt' && !leaks(importError),
    `an import: ${describeError(importError)}, "${importError && importError.message}"`);
  const brokenTransfer = await withBadXml(() => engine.transferCopy(engine.createInternal(vaultKey)));
  const transferError = await errorOf(engine.openTransfer(brokenTransfer.bytes, brokenTransfer.key));
  check(transferError && transferError.code === 'vault_import_unsupported' && transferError.reason === 'transfer' && !leaks(transferError),
    `a transfer copy: ${describeError(transferError)}, "${transferError && transferError.message}"`);

  // On a page the browser's DOMParser reports errors in a <parsererror>
  // element, whose text quotes the document.
  const page = loadVaultModules(loadVaultLibs(createServiceWorkerContext()), ['kdbx-engine.js']);
  vm.runInContext(`self.DOMParser = class {
    parseFromString() {
      return { documentElement: {}, getElementsByTagName: (name) => (name === 'parsererror' ? [{ textContent: ${JSON.stringify(canary)} }] : []) };
    }
  };`, page);
  const pageError = await errorOf(page.FsbKdbxEngine.loadInternal(bytes, vaultKey));
  check(pageError && pageError.code === 'vault_storage_error' && pageError.reason === 'corrupt' && !leaks(pageError),
    `the browser's parser error: ${describeError(pageError)}, "${pageError && pageError.message}"`);
}

// ---- 5. Transfer copies and adoption ---------------------------------------

async function checkTransferAndAdopt() {
  console.log('\n--- transfer copies ---');
  const { db } = await openFixture(fixtures.KEEPASSXC_FIXTURES.password);
  const ids = engine.entryIds(db);
  const transfer = await engine.transferCopy(db);
  const info = engine.inspectHeader(transfer.bytes);
  check(transfer.key.byteLength === 32 && info.version === '4.1' && info.kdf.name === 'aes' && info.kdf.rounds === 1,
    `a transfer copy is keyed with 32 random bytes and AES-KDF, KDBX ${info.version} kept`);
  const before = argon2Runs;
  const received = await engine.openTransfer(transfer.bytes, transfer.key);
  check(argon2Runs === before && sameJson(engine.entryIds(received), ids), 'it opens without Argon2, every UUID kept');
  fixtures.checkKeepassxcPasswordDb(vault, received, check, 'after transfer');
  const wrongKey = await errorOf(engine.openTransfer(transfer.bytes, crypto.randomBytes(32)));
  check(wrongKey && wrongKey.code === 'vault_import_unsupported' && wrongKey.reason === 'transfer',
    `a wrong transfer key is ${describeError(wrongKey)}`);
  const sent = bytesOf(transfer.bytes);
  for (const [name, input] of [
    ['random bytes', crypto.randomBytes(4096)],
    ['no bytes', Buffer.alloc(0)],
    ['a header cut off at 40 bytes', sent.subarray(0, 40)],
    ['a header cut off before its end', sent.subarray(0, headerLength(sent) - 8)],
  ]) {
    const error = await errorOf(engine.openTransfer(input, transfer.key));
    check(error && error.code === 'vault_import_unsupported' && error.reason === 'transfer',
      `${name} as a transfer copy: ${describeError(error)}`);
  }
  const argonRuns = argon2Runs;
  const notTransfer = await errorOf(engine.openTransfer(read('kdbxweb/Argon2.kdbx'), crypto.randomBytes(32)));
  check(notTransfer && notTransfer.reason === 'transfer' && argon2Runs === argonRuns,
    'a file with a slow KDF is refused as a transfer copy, before any Argon2');
  const v3 = await openFixture(fixtures.KEEPASSXC_FIXTURES.keyFile);
  const v3Transfer = await engine.transferCopy(v3.db);
  const v3Received = await engine.openTransfer(v3Transfer.bytes, v3Transfer.key);
  check(engine.inspectHeader(v3Transfer.bytes).version === '4.0', 'a KDBX 3.1 import moves to 4.0 in transfer');
  fixtures.checkKeepassxcKeyFileDb(vault, v3Received, check, 'KDBX 3.1 after transfer');

  console.log('\n--- adopting a whole database ---');
  const vaultKey = crypto.randomBytes(32);
  const original = Buffer.from(vaultKey);
  engine.useVaultKey(received, vaultKey);
  const bytes = await engine.saveInternal(received);
  const adopted = await engine.loadInternal(bytes, vaultKey);
  check(vaultKey.equals(original) && engine.inspectHeader(bytes).kdf.rounds === 1, 'the adopted database is keyed by the vault key');
  fixtures.checkKeepassxcPasswordDb(vault, adopted, check, 'adopted');
}

// ---- 6. Merging ------------------------------------------------------------

async function checkMerge() {
  console.log('\n--- merging an import into a vault ---');
  const want = fixtures.KEEPASSXC_PASSWORD_EXPECTED;
  const vaultKey = crypto.randomBytes(32);
  const target = engine.createInternal(vaultKey);
  const mine = model.createLogin(target, null, { title: 'Mine', url: 'https://mine.example.com', username: 'me', password: 'canary-mine' });
  const source = (await openFixture(fixtures.KEEPASSXC_FIXTURES.password)).db;
  const sourceIds = model.listEntries(source).filter((view) => !view.inRecycleBin).map((view) => view.id).sort();

  const stats = engine.mergeInto(target, source);
  check(sameJson(stats, { added: 11, updated: 0, unchanged: 0, moved: 0, inRecycleBin: 0, skippedRecycleBin: 1, groupsAdded: 3, total: 11 }),
    `the first merge adds everything outside the Recycle Bin: ${JSON.stringify(stats)}`);
  const targetIds = engine.entryIds(target);
  check(sourceIds.every((id) => targetIds.includes(id)) && targetIds.includes(engine.idOf(mine)) && !targetIds.includes(want.binned.id),
    'every imported entry keeps its UUID beside the vault\'s own');
  for (const [name, id] of Object.entries(want.groupIds)) {
    const group = engine.findGroup(target, id);
    check(!!group && group.name === name && group.parentGroup === target.getDefaultGroup(), `group ${name} arrives under the root with its UUID`);
  }
  check(target.meta.customData.has(want.databaseCustomDataKey), 'database custom data the vault lacked is added');

  const example = engine.findEntry(target, want.example.id);
  check(!!example && example.customData.get(want.example.customDataKey).value === want.example.customDataValue,
    'custom data comes along');
  check(!!example && sameJson(example.history.map((old) => text(old.fields.get('Password'))), want.example.historyPasswords),
    'history comes along');
  check(!!example && isProtected(example.fields.get('Password')) && isProtected(example.fields.get(want.example.protectedField))
      && !isProtected(example.fields.get('UserName')), 'fields keep their protection');
  check(!!example && sameJson(example.tags.slice().sort(), want.example.tags) && example.fgColor === want.example.fgColor,
    'tags and colours come along');

  const saved = await engine.loadInternal(await engine.saveInternal(target), vaultKey);
  const savedExample = engine.findEntry(saved, want.example.id);
  const attachment = savedExample && savedExample.binaries.get(fixtures.ATTACHMENT_NAME);
  const attachmentValue = attachment && (attachment.value || attachment);
  const attachmentBytes = attachmentValue && typeof attachmentValue.getBinary === 'function' ? attachmentValue.getBinary() : attachmentValue;
  check(!!attachmentBytes && bytesOf(attachmentBytes).toString('utf8') === fixtures.ATTACHMENT_TEXT,
    'attachments come along and survive a save');
  check(sameJson(model.listCardMetadata(saved).map((card) => card.id).sort(), Object.values(want.cards).map((card) => card.id).sort()),
    'the merged vault lists the imported cards');

  const again = engine.mergeInto(target, source);
  check(again.added === 0 && again.updated === 0 && again.unchanged === 11 && engine.entryIds(target).length === targetIds.length,
    `merging the same file again duplicates nothing: ${JSON.stringify(again)}`);
  check(engine.findEntry(target, want.example.id).history.length === want.example.historyPasswords.length,
    'and adds no history copies');

  const targetModified = example.times.lastModTime.getTime();
  const sourceExample = engine.findEntry(source, want.example.id);
  sourceExample.fields.set('Password', kdbxweb.ProtectedValue.fromString('newer-from-keepassxc'));
  sourceExample.times.lastModTime = new Date(targetModified + 86400000);
  const newer = engine.mergeInto(target, source);
  const updated = engine.findEntry(target, want.example.id);
  const history = updated.history.map((old) => text(old.fields.get('Password')));
  check(newer.updated === 1 && text(updated.fields.get('Password')) === 'newer-from-keepassxc',
    'a newer copy from the import replaces the entry');
  check(sameJson(history, want.example.historyPasswords.concat(['canary-password-example'])),
    `the replaced state goes to history, oldest first (${history.join(', ')})`);
  check(updated.customData.get(want.example.customDataKey) && isProtected(updated.fields.get('Password')),
    'the replacement keeps custom data and protection');

  const older = (await openFixture(fixtures.KEEPASSXC_FIXTURES.password)).db;
  const olderExample = engine.findEntry(older, want.example.id);
  olderExample.fields.set('Password', kdbxweb.ProtectedValue.fromString('older-from-keepassxc'));
  olderExample.times.lastModTime = new Date(targetModified - 86400000);
  const keptStats = engine.mergeInto(target, older);
  const kept = engine.findEntry(target, want.example.id);
  check(keptStats.updated === 0 && text(kept.fields.get('Password')) === 'newer-from-keepassxc'
      && kept.history.some((old) => text(old.fields.get('Password')) === 'older-from-keepassxc'),
    'an older copy from the import leaves the entry and joins its history');

  const withBin = engine.createInternal(crypto.randomBytes(32));
  const binStats = engine.mergeInto(withBin, (await openFixture(fixtures.KEEPASSXC_FIXTURES.password)).db, { includeRecycleBin: true });
  check(binStats.added === 12 && binStats.skippedRecycleBin === 0, 'includeRecycleBin brings the Recycle Bin\'s entries too');

  checkMergedHistory();
  checkMergeAndRecycleBin();
}

function passwordsOf(entry) {
  return entry.history.map((old) => text(old.fields.get('Password')));
}

// A copy of entry with another password and modification time, for history.
function historyCopy(entry, db, password, time) {
  const old = engine.copyEntry(entry, db, false);
  old.fields.set('Password', kdbxweb.ProtectedValue.fromString(password));
  old.times.lastModTime = time === null ? undefined : new Date(time);
  return old;
}

// The same entry (same UUID) in a second database, at the source's root.
function sourceCopyOf(entry, source) {
  const copy = engine.copyEntry(entry, source, false);
  copy.parentGroup = source.getDefaultGroup();
  source.getDefaultGroup().entries.push(copy);
  return copy;
}

function checkMergedHistory() {
  console.log('\n--- merged history ---');
  const base = Date.UTC(2026, 0, 1);
  const target = engine.createInternal(crypto.randomBytes(32));
  target.meta.historyMaxItems = 3;
  const mine = model.createLogin(target, null, { title: 'Kept short', url: 'https://short.example.com', username: 'u', password: 'p0' });
  mine.times.lastModTime = new Date(base);
  const source = engine.createInternal(crypto.randomBytes(32));
  const theirs = sourceCopyOf(mine, source);
  for (let i = 1; i <= 5; i++) theirs.history.push(historyCopy(theirs, source, 'h' + i, base + i * 1000));
  theirs.fields.set('Password', kdbxweb.ProtectedValue.fromString('p6'));
  theirs.times.lastModTime = new Date(base + 6000);
  const first = engine.mergeInto(target, source);
  check(first.updated === 1 && text(mine.fields.get('Password')) === 'p6' && sameJson(passwordsOf(mine), ['h3', 'h4', 'h5']),
    `merged history is kept to HistoryMaxItems, newest kept (${passwordsOf(mine).join(', ')})`);
  engine.mergeInto(target, source);
  engine.mergeInto(target, source);
  check(sameJson(passwordsOf(mine), ['h3', 'h4', 'h5']), 'merging again does not grow it');

  const timeless = engine.createInternal(crypto.randomBytes(32));
  const entry = model.createLogin(timeless, null, { title: 'No times', url: 'https://times.example.com', username: 'u', password: 'now' });
  entry.times.lastModTime = new Date(base);
  const from = engine.createInternal(crypto.randomBytes(32));
  const copy = sourceCopyOf(entry, from);
  copy.history.push(historyCopy(copy, from, 'untimed-1', null), historyCopy(copy, from, 'untimed-2', null));
  copy.times.lastModTime = new Date(base + 1000);
  engine.mergeInto(timeless, from);
  const once = passwordsOf(entry).slice().sort();
  check(sameJson(once, ['now', 'untimed-1', 'untimed-2']), `history copies with no time are all kept (${once.join(', ')})`);
  engine.mergeInto(timeless, from);
  check(sameJson(passwordsOf(entry).slice().sort(), once), 'and are not doubled by a second merge');
}

function checkMergeAndRecycleBin() {
  console.log('\n--- merging and the Recycle Bin ---');
  const now = Date.now();
  const target = engine.createInternal(crypto.randomBytes(32));
  const binned = model.createLogin(target, null, { title: 'Binned here', url: 'https://binned.example.com', username: 'u', password: 'p' });
  const source = engine.createInternal(crypto.randomBytes(32));
  const theirs = sourceCopyOf(binned, source);
  theirs.times.locationChanged = new Date(now - 86400000);
  target.move(binned, engine.recycleBin(target));
  const stats = engine.mergeInto(target, source);
  check(engine.isInRecycleBin(target, binned) && stats.moved === 0 && stats.inRecycleBin === 1 && stats.unchanged === 1,
    `an entry binned after the import's copy last moved stays binned, and is counted: ${JSON.stringify(stats)}`);
  check(!model.listLoginMetadata(target).some((login) => login.title === 'Binned here'), 'so agents still do not see it');

  theirs.times.locationChanged = new Date(now + 86400000);
  const restored = engine.mergeInto(target, source);
  check(!engine.isInRecycleBin(target, binned) && binned.parentGroup === target.getDefaultGroup()
      && restored.moved === 1 && restored.inRecycleBin === 0
      && binned.times.locationChanged.getTime() === theirs.times.locationChanged.getTime(),
    `an entry the import moved more recently follows it out of the Recycle Bin: ${JSON.stringify(restored)}`);
  const again = engine.mergeInto(target, source);
  check(again.moved === 0 && target.getDefaultGroup().entries.filter((entry) => entry === binned).length === 1,
    'merging again moves nothing and duplicates nothing');
}

// ---- 7. Fixes before saving and history -----------------------------------

async function checkSaveFixesAndHistory() {
  console.log('\n--- fixes before every save ---');
  const db = await loadSparse();
  const inner = engine.findGroup(db, '012b307f9bb14c27bc174f98491a2370');
  const set = engine.findGroup(db, '052b307f9bb14c27bc174f98491a2370');
  const entry = inner.entries[0];
  check(inner.enableSearching === undefined && inner.enableAutoType === undefined && inner.icon === undefined
      && inner.times.usageCount === undefined && entry.times.usageCount === undefined && db.meta.historyMaxSize === undefined,
    'the sparse database leaves those values unset');
  engine.normalizeForSave(db);
  check(inner.enableSearching === null && inner.enableAutoType === null && inner.icon === 48
      && inner.times.usageCount === 0 && entry.times.usageCount === 0,
    'groups get EnableSearching and EnableAutoType null (inherit), the folder icon and a use count');
  check(db.meta.historyMaxSize === 6291456 && db.meta.mntncHistoryDays === 365 && db.meta.keyChangeRec === -1
      && db.meta.keyChangeForce === -1 && db.meta.historyMaxItems === 4,
    'metadata gets KeePass\'s defaults, and keeps a value it had');
  check(set.enableSearching === false && set.enableAutoType === true && set.icon === 7, 'values a group had are left alone');

  console.log('\n--- history copies ---');
  const vaultDb = engine.createInternal(crypto.randomBytes(32));
  const login = model.createLogin(vaultDb, null, { title: 'H', url: 'https://h.example.com', username: 'u', password: 'first' });
  login.customData.set('KeePassXC-Browser Settings', { value: '{"Allow":[]}' });
  engine.pushHistory(vaultDb, login);
  const copy = login.history[login.history.length - 1];
  check(copy.uuid.equals(login.uuid) && copy.customData && copy.customData.get('FSB_Match').value === 'exact'
      && copy.customData.get('KeePassXC-Browser Settings').value === '{"Allow":[]}' && text(copy.fields.get('Password')) === 'first',
    'pushHistory keeps the UUID, fields and custom data');
  login.pushHistory();
  const kdbxwebCopy = login.history[login.history.length - 1];
  check(!kdbxwebCopy.customData, 'kdbxweb\'s own pushHistory drops custom data, which is why FSB does not use it');
  vaultDb.meta.historyMaxItems = 2;
  for (let i = 0; i < 3; i++) engine.pushHistory(vaultDb, login);
  check(login.history.length === 2, 'history is trimmed to HistoryMaxItems, oldest first');

  const deep = engine.copyEntry(login, vaultDb);
  deep.fields.set('UserName', 'changed');
  deep.customData.set('FSB_Match', { value: 'x' });
  check(model.fieldText(login.fields, 'UserName') === 'u' && login.customData.get('FSB_Match').value === 'exact'
      && deep.uuid.equals(login.uuid) && deep.history.length === login.history.length,
    'copyEntry makes an independent copy with the same UUID and history');

  console.log('\n--- error mapping ---');
  const kdbxError = (code, message) => new kdbxweb.KdbxError(code, message);
  const cases = [
    [kdbxError('InvalidKey'), 'import', 'vault_import_bad_key', undefined],
    [kdbxError('BadSignature'), 'import', 'vault_import_unsupported', 'not_kdbx'],
    [kdbxError('InvalidVersion'), 'import', 'vault_import_unsupported', 'version'],
    [kdbxError('Unsupported', 'unsupported cipher'), 'import', 'vault_import_unsupported', 'cipher'],
    [kdbxError('Unsupported', 'argon2 secret key'), 'import', 'vault_import_unsupported', 'kdf'],
    [kdbxError('FileCorrupt', 'header hash mismatch'), 'import', 'vault_import_unsupported', 'corrupt'],
    [kdbxError('FileCorrupt', 'key file data hash mismatch'), 'import', 'vault_import_bad_key', 'key_file'],
    [kdbxError('FileCorrupt', 'bad keyfile version'), 'import', 'vault_import_bad_key', 'key_file'],
    [kdbxError('InvalidArg', 'key file without meta'), 'import', 'vault_import_bad_key', 'key_file'],
    [new TypeError('boom'), 'import', 'vault_import_unsupported', 'corrupt'],
    [kdbxError('InvalidKey'), 'internal', 'vault_storage_error', 'bad_key'],
    [kdbxError('FileCorrupt'), 'internal', 'vault_storage_error', 'corrupt'],
    [kdbxError('InvalidKey'), 'transfer', 'vault_import_unsupported', 'transfer'],
    // An import's error met in the vault's own file or a transfer copy.
    [new engine.FsbVaultError('vault_import_unsupported', 'not KDBX', 'not_kdbx'), 'internal', 'vault_storage_error', 'corrupt'],
    [new engine.FsbVaultError('vault_import_bad_key', 'wrong key'), 'internal', 'vault_storage_error', 'bad_key'],
    [new engine.FsbVaultError('vault_import_unsupported', 'kdf', 'kdf_limits'), 'transfer', 'vault_import_unsupported', 'transfer'],
    [new engine.FsbVaultError('vault_import_unsupported', 'kdf', 'kdf_limits'), 'import', 'vault_import_unsupported', 'kdf_limits'],
    [new engine.FsbVaultError('invalid_request', 'bad call'), 'internal', 'invalid_request', undefined],
    [new engine.FsbVaultError('vault_storage_error', 'no kdbxweb', 'unavailable'), 'transfer', 'vault_storage_error', 'unavailable'],
  ];
  for (const [error, scope, code, reason] of cases) {
    const mapped = engine.toVaultError(error, scope);
    check(mapped.code === code && mapped.reason === reason && engine.isVaultError(mapped),
      `${error.code || error.name} (${error.message}) in ${scope}: ${describeError(mapped)}`);
  }
}

// ---- 8. The model ------------------------------------------------------------

function fields(object) {
  const map = new Map();
  for (const [name, value] of Object.entries(object)) {
    map.set(name, typeof value === 'object' && value && value.secret ? kdbxweb.ProtectedValue.fromString(value.secret) : value);
  }
  return map;
}

function entryOf(fieldValues, customData) {
  return { fields: fields(fieldValues), customData: customData ? new Map(Object.entries(customData).map(([k, v]) => [k, { value: v }])) : undefined };
}

function checkClassification() {
  console.log('\n--- classification ---');
  const cases = [
    ['KPEX_LayoutType=CreditCard, no number', entryOf({ Title: 'x' }, { KPEX_LayoutType: 'CreditCard' }), 'card'],
    ['CardNumber passing Luhn', entryOf({ CardNumber: { secret: '4242 4242 4242 4242' } }), 'card'],
    ['CardNumber failing Luhn', entryOf({ CardNumber: '4242424242424241' }), 'other'],
    ['card_number (Bitwarden)', entryOf({ card_number: '6011111111111117' }), 'card'],
    ['Number with Holder (KeePassDX)', entryOf({ Number: '378282246310005', Holder: 'Cy' }), 'card'],
    ['Number alone', entryOf({ Number: '4111111111111111' }), 'other'],
    ['11 digits', entryOf({ CardNumber: '42424242424' }), 'other'],
    ['20 digits', entryOf({ CardNumber: '42424242424242424242' }), 'other'],
    ['a URL', entryOf({ URL: 'https://example.com' }), 'login'],
    ['a bare host', entryOf({ URL: 'example.com' }), 'login'],
    ['a KP2A_URL only', entryOf({ KP2A_URL_1: 'https://example.com' }), 'login'],
    ['a user name', entryOf({ UserName: 'me' }), 'login'],
    ['a protected password', entryOf({ Password: { secret: 'pw' } }), 'login'],
    ['an empty password', entryOf({ Password: { secret: '' }, UserName: '  ' }), 'other'],
    ['notes only', entryOf({ Title: 'n', Notes: 'text' }), 'other'],
    ['a login carrying a card layout', entryOf({ URL: 'https://shop.example.com', CardNumber: '4242424242424242' }), 'card'],
  ];
  for (const [name, entry, kind] of cases) {
    check(model.classify(entry) === kind, `${name}: ${model.classify(entry)}`);
  }

  console.log('\n--- card numbers, brands and expiry ---');
  check(model.luhnValid('79927398713') && !model.luhnValid('79927398710') && !model.luhnValid('12a4'), 'Luhn');
  check(model.isCardNumber('4242-4242-4242-4242') && model.isCardNumber(' 4242 4242 4242 4242 ')
      && !model.isCardNumber('4242 4242 4242 4242 x') && !model.isCardNumber(''), 'card numbers with spaces or hyphens');
  const brands = [['4242424242424242', 'visa'], ['4222222222222', 'visa'], ['5555555555554444', 'mastercard'],
    ['2223003122003222', 'mastercard'], ['2221000000000009', 'mastercard'], ['2720999999999996', 'mastercard'],
    ['2721000000000004', 'unknown'], ['378282246310005', 'amex'], ['6011111111111117', 'discover'],
    ['30569309025904', 'diners'], ['3530111333300000', 'jcb'], ['6200000000000005', 'unknown']];
  for (const [number, brand] of brands) check(model.detectBrand(number) === brand, `${number} is ${brand}`);
  const labels = [['Visa', 'visa'], ['MasterCard', 'mastercard'], ['mc', 'mastercard'], ['American Express', 'amex'],
    ['AMEX', 'amex'], ['Discover', 'discover'], ['Diners Club', 'diners'], ['jcb', 'jcb'], ['Maestro', 'unknown'], ['', 'unknown']];
  for (const [label, brand] of labels) check(model.brandFromLabel(label) === brand, `CardType "${label}" is ${brand}`);
  const expiries = [['12/2030', { month: 12, year: 2030 }], ['12/30', { month: 12, year: 2030 }], ['09 / 27', { month: 9, year: 2027 }],
    ['9/2027', { month: 9, year: 2027 }], ['12-30', { month: 12, year: 2030 }], ['2030-12', { month: 12, year: 2030 }],
    ['13/2030', null], ['00/30', null], ['12/3', null], ['soon', null], ['', null]];
  for (const [value, want] of expiries) check(sameJson(model.parseExpiry(value), want), `expiry "${value}": ${JSON.stringify(model.parseExpiry(value))}`);
  check(model.endOfMonth(2, 2028).toISOString() === '2028-02-29T23:59:59.000Z'
      && model.endOfMonth(12, 2030).toISOString() === '2030-12-31T23:59:59.000Z', 'the end of a card month, leap years included');
}

function checkProjections(db, label, extraSecrets) {
  const logins = model.listLoginMetadata(db);
  const cards = model.listCardMetadata(db);
  const views = model.listEntries(db);
  check(logins.every((item) => sameJson(Object.keys(item).sort(), fixtures.LOGIN_METADATA_KEYS))
      && cards.every((item) => sameJson(Object.keys(item).sort(), fixtures.CARD_METADATA_KEYS)),
    `${label}: login and card metadata hold only their listed keys`);
  const serialized = JSON.stringify({ logins, cards, views, summary: model.summarize(db) });
  const leaked = fixtures.FIXTURE_SECRETS.concat(extraSecrets || []).filter((secret) => serialized.includes(secret));
  check(leaked.length === 0, `${label}: no password, code key, card number or note in what agents see${leaked.length ? ` (found ${leaked.join(', ')})` : ''}`);
  check(views.every((view) => !('fields' in JSON.parse(JSON.stringify(view)))),
    `${label}: entry views carry fields only as a hidden property`);
}

async function checkModel() {
  checkClassification();

  console.log('\n--- what agents see ---');
  const fixture = (await openFixture(fixtures.KEEPASSXC_FIXTURES.password)).db;
  checkProjections(fixture, 'KeePassXC fixture');
  const vaultKey = crypto.randomBytes(32);
  const { db, card } = buildVault(vaultKey);
  checkProjections(db, 'an FSB vault', ['canary-own-password', 'canary-own-notes', 'canary-own-note-body', 'canary-own-doomed']);
  const cardView = model.viewOf(db, card);
  const cardMeta = model.cardMetadata(cardView);
  check(sameJson(cardMeta, { id: cardView.id, title: 'Daily card', cardBrand: 'visa', last4: '4242', cardholderName: 'Ann Owner', expiryMonth: '04', expiryYearLast2: '31' }),
    `an FSB card: ${JSON.stringify(cardMeta)}`);
  const leaks = [
    'Visa 4242 4242 4242 4242', 'Visa 4242.4242.4242.4242', '4242/4242/4242/4242', '4242  4242  4242  4242',
    '4242 - 4242 - 4242 - 4242', 'card 4242x4242x4242x4242', 'ends 4242 4242 x', '378282246310005',
  ];
  for (const leak of leaks) {
    const number = leak === '378282246310005' ? '378282246310005' : '4242424242424242';
    const meta = model.cardMetadata(Object.assign({ id: 'x' }, entryOf({ Title: leak, CardNumber: number, CardHolderName: leak })));
    const middle = number.slice(4, 12);
    check(meta.title === model.BRAND_LABELS[model.detectBrand(number)] + ' ' + number.slice(-4) && meta.cardholderName === ''
        && !JSON.stringify(meta).replace(/\D/g, '').includes(middle),
      `a card number kept in a title or name as "${leak}" is not shown (${meta.title})`);
  }
  for (const fine of ['Visa 4242', 'Travel card 04/2031', 'Ann Owner']) {
    const meta = model.cardMetadata(Object.assign({ id: 'x' }, entryOf({ Title: fine, CardNumber: '4242424242424242', CardHolderName: fine })));
    check(meta.title === fine && meta.cardholderName === fine, `a title or name without the number, "${fine}", is shown as it is`);
  }
  const bare = model.cardMetadata(Object.assign({ id: 'x' }, entryOf({ CardNumber: '6200000000000005' }, { KPEX_LayoutType: 'CreditCard' })));
  check(bare.title === 'Card 0005' && bare.cardBrand === 'unknown' && bare.expiryMonth === '' && bare.expiryYearLast2 === '',
    'a card of unknown brand and no expiry gets a plain title');
  const long = model.loginMetadata(Object.assign({ id: 'x', group: 'G' }, entryOf({ Title: 't'.repeat(300), UserName: 'u'.repeat(400), URL: 'https://a.example.com' })));
  check(long.title.length === 200 && long.username.length === 320, 'long titles and user names are clipped');

  console.log('\n--- writing logins ---');
  const loginDb = engine.createInternal(crypto.randomBytes(32));
  const login = model.createLogin(loginDb, null, { url: 'https://www.example.com:8443/login?x=1', username: 'me', password: 'pw-1', otp: 'jbsw y3dp ehpk 3pxp' });
  const loginView = model.viewOf(loginDb, login);
  check(model.fieldText(login.fields, 'URL') === 'https://example.com:8443' && model.fieldText(login.fields, 'Title') === 'example.com:8443',
    'the website is stored as scheme, host and port, and names the login when no title is given');
  check(isProtected(login.fields.get('Password')) && isProtected(login.fields.get('otp'))
      && /^otpauth:\/\/totp\/.*secret=JBSWY3DPEHPK3PXP/.test(text(login.fields.get('otp'))),
    'the password and one-time-code key are protected, the key as an otpauth URI');
  check(login.customData.get('FSB_Match').value === 'exact' && login.parentGroup.name === 'FSB'
      && login.parentGroup.customData.get('FSB_SaveGroup').value === '1',
    'a saved login fills its own host only and goes in the FSB group');
  const time = Date.UTC(2026, 0, 1, 0, 0, 15);
  const code = await model.oneTimeCode(loginView, { time });
  check(code === await totp.codeForFields({ otp: 'otpauth://totp/x?secret=JBSWY3DPEHPK3PXP' }, { time }), `oneTimeCode gives ${code}`);
  check(sameJson(model.loginSecrets(loginView), { username: 'me', password: 'pw-1' }), 'loginSecrets reads the user name and password');
  model.applyLogin(login, { password: 'pw-2' });
  check(model.loginSecrets(loginView).password === 'pw-2' && model.fieldText(login.fields, 'UserName') === 'me'
      && login.customData.get('FSB_Match').value === 'exact', 'an edit changes only what it names');
  model.applyLogin(login, { allowSubdomains: true, otp: '' });
  check(!login.customData.has('FSB_Match') && !login.fields.has('otp'), 'allowing subdomains drops FSB_Match; an empty key removes the code');
  const open = model.createLogin(loginDb, null, { url: 'nas.local', allowSubdomains: true });
  check(model.fieldText(open.fields, 'URL') === 'http://nas.local' && !open.customData.has('FSB_Match'),
    'a local name is stored with http, and allowSubdomains leaves FSB_Match off');
  console.log('\n--- what a login fills ---');
  for (const [given, exact] of [[undefined, true], [null, true], ['false', true], ['true', true], [1, true], [false, true], [true, false]]) {
    const made = model.createLogin(loginDb, null, { url: 'https://sub.example.com', username: 'x', allowSubdomains: given });
    check(hasCustomData(made, 'FSB_Match') === exact,
      `allowSubdomains ${JSON.stringify(given) || 'undefined'} on a new login: ${exact ? 'this host only (FSB_Match=exact)' : 'subdomains too'}`);
  }
  const edited = model.createLogin(loginDb, null, { url: 'https://edit.example.com', username: 'x', allowSubdomains: true });
  model.applyLogin(edited, { allowSubdomains: null, username: 'y' });
  check(!hasCustomData(edited, 'FSB_Match'), 'an edit with allowSubdomains null leaves the setting as it was');
  model.applyLogin(edited, { allowSubdomains: 'yes' });
  check(hasCustomData(edited, 'FSB_Match') && edited.customData.get('FSB_Match').value === 'exact',
    'an edit with any value but true makes it this host only');

  console.log('\n--- null and other values in what is written ---');
  const nulls = model.createLogin(loginDb, null, { url: 'https://null.example.com', title: null, username: null, password: null, notes: null, otp: null, legacyKey: null });
  const nullView = model.viewOf(loginDb, nulls);
  const stored = Array.from(nulls.fields.values()).map(text);
  check(!stored.includes('null') && sameJson(model.loginSecrets(nullView), { username: '', password: '' })
      && model.fieldText(nulls.fields, 'Title') === 'null.example.com' && !nulls.fields.has('otp') && !hasCustomData(nulls, 'FSB_LegacyKey'),
    `null values in a new login store nothing, not the text "null" (${JSON.stringify(stored)})`);
  const keep = model.createLogin(loginDb, null, { url: 'https://keep.example.com', username: 'kept', password: 'kept-pw', notes: 'kept notes', otp: 'JBSWY3DPEHPK3PXP' });
  model.applyLogin(keep, { username: null, password: null, notes: null, otp: null, url: null, title: null });
  check(sameJson(model.loginSecrets(model.viewOf(loginDb, keep)), { username: 'kept', password: 'kept-pw' })
      && model.fieldText(keep.fields, 'Notes') === 'kept notes' && keep.fields.has('otp')
      && model.fieldText(keep.fields, 'URL') === 'https://keep.example.com',
    'null values in an edit leave every field as it was');
  for (const [name, value] of [['username', { a: 1 }], ['password', ['x']], ['notes', true], ['url', { href: 'https://x.example.com' }], ['title', NaN]]) {
    const error = await errorOf(() => model.createLogin(loginDb, null, { url: 'https://types.example.com', [name]: value }));
    check(error && error.code === 'invalid_request' && error.reason === name, `a login ${name} of ${String(value)} is refused (${describeError(error)})`);
  }
  const numeric = model.createLogin(loginDb, null, { url: 'https://numbers.example.com', username: 12345, password: 678 });
  check(sameJson(model.loginSecrets(model.viewOf(loginDb, numeric)), { username: '12345', password: '678' }), 'numbers are written as their digits');

  const group = model.saveGroup(loginDb);
  const count = group.entries.length;
  const badUrl = await errorOf(() => model.createLogin(loginDb, null, { url: 'javascript:alert(1)', username: 'x' }));
  const badOtp = await errorOf(() => model.createLogin(loginDb, null, { url: 'https://a.example.com', otp: 'not base32 !' }));
  check(badUrl && badUrl.code === 'invalid_request' && badUrl.reason === 'url'
      && badOtp && badOtp.code === 'invalid_request' && badOtp.reason === 'otp' && group.entries.length === count,
    'an unusable website or code key is refused and leaves no entry behind');
  const before = { password: model.loginSecrets(model.viewOf(loginDb, open)).password, modified: open.times.lastModTime };
  const refusedEdit = await errorOf(() => model.applyLogin(open, { password: 'should not stay', url: 'https://ok.example.com', otp: '!!' }));
  check(refusedEdit && refusedEdit.reason === 'otp' && model.loginSecrets(model.viewOf(loginDb, open)).password === before.password
      && model.fieldText(open.fields, 'URL') === 'http://nas.local' && open.times.lastModTime === before.modified,
    'a refused edit changes nothing, not even the fields it named before the bad one');
  check(model.saveGroup(loginDb) === group, 'the FSB group is found again, not made twice');
  loginDb.move(group, engine.recycleBin(loginDb));
  check(model.saveGroup(loginDb) !== group, 'a binned FSB group is not reused');

  console.log('\n--- writing cards ---');
  const cardDb = engine.createInternal(crypto.randomBytes(32));
  const newCard = model.createCard(cardDb, null, { cardNumber: '5555-5555-5555-4444', expiryMonth: '2', expiryYear: '28', cvv: '123', cardholderName: 'Mo', postalCode: '99999' });
  check(model.fieldText(newCard.fields, 'Title') === 'Mastercard 4444' && model.fieldText(newCard.fields, 'CardType') === 'Mastercard'
      && model.fieldText(newCard.fields, 'Expiry') === '02/2028' && newCard.customData.get('KPEX_LayoutType').value === 'CreditCard',
    'a card gets its brand, title, MM/YYYY expiry and the KeePassXC card layout');
  check(isProtected(newCard.fields.get('CardNumber')) && text(newCard.fields.get('CardNumber')) === '5555555555554444'
      && isProtected(newCard.fields.get('CVV')) && !newCard.fields.has('PIN') && !isProtected(newCard.fields.get('CardHolderName')),
    'the number and CVV are protected; no PIN is stored when none is given');
  check(newCard.times.expires === true && newCard.times.expiryTime.toISOString() === '2028-02-29T23:59:59.000Z',
    'the entry expires at the end of the card month');
  check(sameJson(model.cardDetails(model.viewOf(cardDb, newCard)), {
    cardNumber: '5555555555554444', cvv: '123', expiryMonth: '02', expiryYear: '2028', cardholderName: 'Mo',
    billingAddress: { line1: '', line2: '', city: '', region: '', postalCode: '99999', country: '' },
  }), 'cardDetails gives what the checkout fill takes');
  newCard.fields.set('CardType', 'Maestro');
  model.applyCard(newCard, { cardNumber: '6200000000000005', pin: '1234', cvv: '' });
  check(model.fieldText(newCard.fields, 'CardType') === 'Maestro' && isProtected(newCard.fields.get('PIN')) && !newCard.fields.has('CVV'),
    'a number of unknown brand keeps the stored CardType; a PIN is stored protected; an empty CVV is removed');
  const invalidCards = [
    [{ cardNumber: '4242424242424241', expiryMonth: '1', expiryYear: '2030' }, 'cardNumber'],
    [{ cardNumber: '4242424242424242', expiryMonth: '13', expiryYear: '2030' }, 'expiry'],
    [{ cardNumber: '4242424242424242', expiryMonth: '1', expiryYear: '2030', cvv: '12' }, 'cvv'],
    [{ cardNumber: '4242424242424242', expiryMonth: '1', expiryYear: '2030', pin: '12' }, 'pin'],
    [{ cardNumber: '4242424242424242' }, 'expiry'],
    [{ expiryMonth: '1', expiryYear: '2030' }, 'cardNumber'],
  ];
  for (const [input, reason] of invalidCards) {
    const error = await errorOf(() => model.createCard(cardDb, null, input));
    check(error && error.code === 'invalid_request' && error.reason === reason, `${JSON.stringify(input)} is refused (${describeError(error)})`);
  }
  check(model.saveGroup(cardDb).entries.length === 1, 'refused cards leave no entry behind');
  const nullCard = model.createCard(cardDb, null, {
    cardNumber: '4242424242424242', expiryMonth: '1', expiryYear: '2030', nickname: null,
    cardholderName: null, addressLine2: null, country: null, cvv: null, pin: null, legacyKey: null,
  });
  const nullDetails = model.cardDetails(model.viewOf(cardDb, nullCard));
  check(!Array.from(nullCard.fields.values()).map(text).includes('null') && !nullCard.fields.has('CVV') && !nullCard.fields.has('PIN')
      && nullDetails.cardholderName === '' && nullDetails.billingAddress.line2 === '' && nullDetails.billingAddress.country === ''
      && model.fieldText(nullCard.fields, 'Title') === 'Visa 4242',
    'null values in a new card store nothing, and a null CVV or PIN is not refused');
  model.applyCard(nullCard, { cvv: '321', cardholderName: 'Nell' });
  model.applyCard(nullCard, { cvv: null, cardholderName: null, cardNumber: null, expiryMonth: null, expiryYear: null });
  check(text(nullCard.fields.get('CVV')) === '321' && model.fieldText(nullCard.fields, 'CardHolderName') === 'Nell'
      && text(nullCard.fields.get('CardNumber')) === '4242424242424242' && model.fieldText(nullCard.fields, 'Expiry') === '01/2030',
    'null values in a card edit leave every field as it was');
  const objectCvv = await errorOf(() => model.applyCard(nullCard, { cvv: { value: '123' } }));
  check(objectCvv && objectCvv.code === 'invalid_request' && objectCvv.reason === 'cvv', 'a CVV that is not text is refused');
  const nullNumber = await errorOf(() => model.createCard(cardDb, null, { cardNumber: null, expiryMonth: '1', expiryYear: '2030' }));
  check(nullNumber && nullNumber.reason === 'cardNumber', 'a new card with a null number is refused as having none');

  console.log('\n--- a refused first save ---');
  for (const [name, create] of [
    ['login', (db) => model.createLogin(db, null, { url: 'javascript:alert(1)' })],
    ['card', (db) => model.createCard(db, null, { cardNumber: '4242424242424241', expiryMonth: '1', expiryYear: '2030' })],
  ]) {
    const fresh = engine.createInternal(crypto.randomBytes(32));
    const groupsBefore = engine.groupIds(fresh);
    const refused = await errorOf(() => create(fresh));
    check(refused && refused.code === 'invalid_request' && sameJson(engine.groupIds(fresh), groupsBefore) && engine.entryIds(fresh).length === 0,
      `a refused first ${name} in a new vault leaves no entry and no empty FSB group`);
  }
  const existing = engine.createInternal(crypto.randomBytes(32));
  const kept = model.saveGroup(existing);
  await errorOf(() => model.createLogin(existing, null, { url: 'javascript:alert(1)' }));
  check(model.saveGroup(existing) === kept, 'a save group that was already there stays');
  const plainEntry = cardDb.createEntry(model.saveGroup(cardDb));
  plainEntry.fields.set('Title', 'Not yet a card');
  const refusedCard = await errorOf(() => model.applyCard(plainEntry, { cardNumber: '4242424242424242', expiryMonth: '1', expiryYear: '2030', cvv: 'x' }));
  check(refusedCard && refusedCard.reason === 'cvv' && !plainEntry.customData && !plainEntry.fields.has('CardNumber')
      && plainEntry.times.expires === false, 'a refused card edit leaves the entry as it was');
  cardDb.getDefaultGroup().groups.forEach((g) => { g.entries = g.entries.filter((e) => e !== plainEntry); });

  const skip = entryOf({ URL: 'https://a.example.com' }, { BrowserSkipAutoSubmit: 'true' });
  check(model.skipsAutoSubmit(skip) && !model.skipsAutoSubmit(entryOf({ URL: 'https://a.example.com' })), 'BrowserSkipAutoSubmit');
}

async function main() {
  const internal = await checkInternalFile();
  await checkOutsideFiles();
  await checkRefusals();
  await checkExports(internal);
  await checkTransferAndAdopt();
  await checkMerge();
  await checkSaveFixesAndHistory();
  await checkXmlText();
  await checkModel();

  console.log(`\nvault-kdbx-model: ${passed} passed, ${failed} failed`);
  process.exit(failed > 0 ? 1 : 0);
}

main().catch((error) => {
  console.error('vault-kdbx-model: crashed:', error && error.stack ? error.stack : error);
  process.exit(1);
});
