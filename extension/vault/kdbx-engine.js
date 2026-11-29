/**
 * Reading and writing KeePass databases (KDBX) for the FSB vault.
 *
 * A thin layer over the vendored kdbxweb (self.kdbxweb) with hash-wasm's
 * Argon2 (self.hashwasm). It knows three kinds of file:
 *
 *   The vault's own file. Keyed by the 32-byte vault key alone, used as a
 *   raw key file, with AES-KDF at one round and AES-256. The key is random,
 *   so a slow KDF would add nothing, and loading or saving costs a few
 *   milliseconds without WebAssembly. FSB writes KDBX 4.0; a database the
 *   person imported whole keeps its own 4.x version.
 *
 *   A file from outside (an import). Opened with the person's password and
 *   optional key file. Its header is read and checked before any key
 *   derivation runs: Twofish, Argon2 version 0x10 (hash-wasm has only
 *   0x13), unknown KDFs and costs above IMPORT_LIMITS are refused, so a
 *   file cannot make FSB spend minutes or gigabytes deriving a key.
 *
 *   An export, and a transfer copy. An export is a fresh copy of the
 *   vault's file re-keyed with the person's password (and optional key
 *   file): Argon2d at 64 MiB with two lanes and a calibrated iteration
 *   count, KDBX 4.0 for the widest app support, no deletion records (so a
 *   KeePassXC "Merge From Database" never removes anything) and no FSB_*
 *   database custom data. It is opened again before it is returned. A
 *   transfer copy carries an opened import from an extension page to the
 *   service worker, keyed with a random one-time key and AES-KDF.
 *
 * kdbxweb workarounds kept here, so callers never meet them:
 *   - ProtectedValue.fromBinary scrambles the buffer it is given, so every
 *     key passed to kdbxweb is a fresh copy and the caller's bytes stay as
 *     they were.
 *   - KeePassXC refuses some empty elements kdbxweb writes for values a
 *     loaded file left out (EnableSearching, EnableAutoType, a group's
 *     IconID, UsageCount, and the meta numbers such as HistoryMaxItems).
 *     normalizeForSave fills them in before every save.
 *   - kdbxweb's importEntry gives entries new UUIDs, and its copyFrom (used
 *     by pushHistory and merge) drops entry custom data. FSB never calls
 *     them: copyEntry, pushHistory and mergeInto keep UUIDs, custom data,
 *     history, attachments, icons and colours.
 *
 * Errors are FsbVaultError objects with a code and, for refusals, a reason:
 *   vault_import_bad_key      wrong password or key file (also what a
 *                             YubiKey-protected database looks like);
 *                             reason 'key_file' when the key file itself
 *                             cannot be read;
 *   vault_import_unsupported  reason 'not_kdbx', 'version', 'cipher',
 *                             'kdf', 'argon2_version', 'kdf_limits',
 *                             'too_large', 'corrupt' or 'transfer';
 *   vault_storage_error       the vault's own file did not load or save;
 *   invalid_request           a caller passed something unusable.
 *
 * Loads as a classic script after lib/kdbxweb.min.js and lib/argon2.min.js
 * (and, in the service worker, lib/xmldom.min.js before kdbxweb), where it
 * sets self.FsbKdbxEngine, and under Node's require when those globals are
 * set.
 */
(function initFsbKdbxEngine(root) {
  'use strict';

  const VAULT_KEY_BYTES = 32;
  const VAULT_DATABASE_NAME = 'FSB vault';

  const CIPHERS = Object.freeze({
    'McHy5r9xQ1C+WAUhavxa/w==': 'aes',
    '1gOKK4tvTLWlJDOaMdu1mg==': 'chacha20',
    'rWjyn1dvS7mjatR6+WU0bA==': 'twofish',
  });
  const AES_CIPHER_ID = 'McHy5r9xQ1C+WAUhavxa/w==';

  const KDFS = Object.freeze({
    '72Nt34wpREuR96mkA+MKDA==': 'argon2d',
    'nimLGVbbR3OyPfw+xvCh5g==': 'argon2id',
    'ydnzmmKKRGC/dA0IwYpP6g==': 'aes',
  });

  const ARGON2_VERSION = 0x13;

  // The most a file from outside may ask of the key derivation. KeePassXC's
  // defaults (64 MiB, about a second of rounds, up to 4 lanes) sit far below.
  const IMPORT_LIMITS = Object.freeze({
    maxFileBytes: 25 * 1024 * 1024,
    maxKeyFileBytes: 25 * 1024 * 1024,
    maxArgon2MemoryBytes: 1024 * 1024 * 1024,
    maxArgon2Iterations: 100,
    maxArgon2Parallelism: 16,
    // About 17 s of AES-KDF in WebCrypto on a 2024 laptop; KeePassXC's
    // one-second benchmark lands near 90 million.
    maxAesRounds: 1000000000,
  });

  // The vault's own file and transfer copies use one round; anything more
  // means the bytes were not written by FSB.
  const INTERNAL_MAX_AES_ROUNDS = 1000;
  // Runtime messages are capped at 64 MiB.
  const MAX_TRANSFER_BYTES = 64 * 1024 * 1024;

  const EXPORT_KDF = Object.freeze({
    name: 'argon2d',
    memoryKiB: 64 * 1024,
    parallelism: 2,
    targetMs: 1000,
    minIterations: 2,
    maxIterations: IMPORT_LIMITS.maxArgon2Iterations,
  });
  const MIN_EXPORT_PASSWORD_LENGTH = 14;

  // KeePass's defaults, for files that left these out.
  const META_DEFAULTS = Object.freeze({
    mntncHistoryDays: 365,
    keyChangeRec: -1,
    keyChangeForce: -1,
    historyMaxItems: 10,
    historyMaxSize: 6 * 1024 * 1024,
  });
  const FOLDER_ICON = 48;

  const FSB_CUSTOM_DATA_PREFIX = 'FSB_';

  // ---- Errors -------------------------------------------------------------

  class FsbVaultError extends Error {
    constructor(code, message, reason) {
      super(message);
      this.name = 'FsbVaultError';
      this.code = code;
      if (reason) this.reason = reason;
    }
  }

  function vaultError(code, message, reason) {
    return new FsbVaultError(code, message, reason);
  }

  function unsupported(reason, message) {
    return vaultError('vault_import_unsupported', message, reason);
  }

  function isVaultError(error) {
    return !!error && error.name === 'FsbVaultError' && typeof error.code === 'string';
  }

  function messageOf(error) {
    return String((error && error.message) || error || '');
  }

  /**
   * An FsbVaultError for anything kdbxweb (or a broken file) threw.
   * scope 'import' reads a file the person picked; 'internal' the vault's
   * own file; 'transfer' a transfer copy.
   */
  function toVaultError(error, scope) {
    if (isVaultError(error)) return error;
    const kdbxCode = error && error.name === 'KdbxError' ? error.code : null;
    const text = messageOf(error);
    if (scope === 'internal') {
      const reason = kdbxCode === 'InvalidKey' ? 'bad_key' : 'corrupt';
      return vaultError('vault_storage_error', 'The vault file could not be read or written: ' + (text || 'unknown error'), reason);
    }
    if (scope === 'transfer') {
      return unsupported('transfer', 'The import could not be handed over: ' + (text || 'unknown error'));
    }
    if (/key ?file/i.test(text) && (kdbxCode === 'InvalidArg' || kdbxCode === 'FileCorrupt')) {
      return vaultError('vault_import_bad_key', 'The key file could not be read', 'key_file');
    }
    switch (kdbxCode) {
      case 'InvalidKey':
        return vaultError('vault_import_bad_key', 'Wrong password or key file');
      case 'BadSignature':
        return unsupported('not_kdbx', 'This file is not a KeePass database');
      case 'InvalidVersion':
        return unsupported('version', 'This KeePass database version cannot be read');
      case 'Unsupported':
        if (/cipher/i.test(text)) return unsupported('cipher', 'This database uses a cipher FSB cannot read');
        return unsupported('kdf', 'This database uses settings FSB cannot read');
      case 'NotImplemented':
        return unsupported('kdf', 'This database uses settings FSB cannot read');
      default:
        return unsupported('corrupt', 'This database is damaged or cannot be read');
    }
  }

  // ---- Dependencies -------------------------------------------------------

  function kdbx() {
    const lib = root.kdbxweb;
    if (!lib || !lib.Kdbx) throw vaultError('vault_storage_error', 'kdbxweb is not loaded', 'unavailable');
    return lib;
  }

  let argon2Installed = false;

  // kdbxweb hands over the password hash, the salt, memory in KiB, the
  // iteration count, the output length, the lane count, the type (0 is
  // Argon2d, 2 is Argon2id) and the version.
  function argon2Adapter(password, salt, memoryKiB, iterations, length, parallelism, type, version) {
    const hashwasm = root.hashwasm;
    const engine = kdbx().CryptoEngine;
    if (!hashwasm || typeof hashwasm.argon2d !== 'function') {
      return Promise.reject(unsupported('kdf', 'Argon2 is not available'));
    }
    if (version !== ARGON2_VERSION) {
      return Promise.reject(unsupported('argon2_version', 'Argon2 version 0x10 is not supported'));
    }
    const run = type === engine.Argon2TypeArgon2id ? hashwasm.argon2id
      : type === engine.Argon2TypeArgon2d ? hashwasm.argon2d : null;
    if (!run) return Promise.reject(unsupported('kdf', 'This Argon2 type is not supported'));
    return run({
      password: new Uint8Array(password),
      salt: new Uint8Array(salt),
      memorySize: memoryKiB,
      iterations,
      parallelism,
      hashLength: length,
      outputType: 'binary',
    });
  }

  function ensureArgon2() {
    if (argon2Installed) return;
    kdbx().CryptoEngine.setArgon2Impl(argon2Adapter);
    argon2Installed = true;
  }

  // ---- Bytes --------------------------------------------------------------

  function isBytes(value) {
    return !!value && typeof value === 'object'
      && (Object.prototype.toString.call(value) === '[object ArrayBuffer]' || ArrayBuffer.isView(value));
  }

  /** A fresh Uint8Array (of this realm) holding a copy of bytes. */
  function copyBytes(value) {
    if (!isBytes(value)) throw vaultError('invalid_request', 'Expected bytes');
    const view = ArrayBuffer.isView(value)
      ? new Uint8Array(value.buffer, value.byteOffset, value.byteLength)
      : new Uint8Array(value);
    const copy = new Uint8Array(view.byteLength);
    copy.set(view);
    return copy;
  }

  /** A fresh ArrayBuffer holding a copy of bytes, as kdbxweb requires. */
  function toArrayBuffer(value) {
    return copyBytes(value).buffer;
  }

  function vaultKeyCopy(vaultKey) {
    const key = copyBytes(vaultKey);
    if (key.byteLength !== VAULT_KEY_BYTES) {
      key.fill(0);
      throw vaultError('invalid_request', 'The vault key must be 32 bytes');
    }
    return key;
  }

  function randomBytes(length) {
    const bytes = new Uint8Array(length);
    root.crypto.getRandomValues(bytes);
    return bytes;
  }

  function bytesToHex(bytes) {
    return kdbx().ByteUtils.bytesToHex(new Uint8Array(bytes));
  }

  // ---- Ids ----------------------------------------------------------------

  /** An entry's or group's UUID as 32 lowercase hex characters. */
  function idOf(item) {
    return item && item.uuid ? bytesToHex(item.uuid.bytes) : '';
  }

  function uuidFromId(id) {
    const text = String(id || '').toLowerCase();
    if (!/^[0-9a-f]{32}$/.test(text)) return null;
    const lib = kdbx();
    return new lib.KdbxUuid(lib.ByteUtils.arrayToBuffer(lib.ByteUtils.hexToBytes(text)));
  }

  function rootGroup(db) {
    return db.getDefaultGroup();
  }

  function* allEntries(db) {
    yield* rootGroup(db).allEntries();
  }

  function findEntry(db, id) {
    const uuid = uuidFromId(id);
    if (!uuid) return null;
    for (const entry of allEntries(db)) {
      if (entry.uuid.equals(uuid)) return entry;
    }
    return null;
  }

  function findGroup(db, id) {
    const uuid = uuidFromId(id);
    return uuid ? db.getGroup(uuid) || null : null;
  }

  /** The Recycle Bin group, or null when the database has none. */
  function recycleBin(db) {
    const uuid = db.meta && db.meta.recycleBinUuid;
    if (!uuid || uuid.empty) return null;
    return db.getGroup(uuid) || null;
  }

  /** Whether an entry or group sits inside the Recycle Bin. */
  function isInRecycleBin(db, item) {
    const bin = recycleBin(db);
    if (!bin) return false;
    for (let group = item && item.parentGroup; group; group = group.parentGroup) {
      if (group === bin) return true;
    }
    return item === bin;
  }

  /** Every entry's id, sorted, Recycle Bin included. */
  function entryIds(db) {
    return Array.from(allEntries(db), idOf).sort();
  }

  function groupIds(db) {
    return Array.from(rootGroup(db).allGroups(), idOf).sort();
  }

  function sameIds(a, b) {
    return a.length === b.length && a.every((id, index) => id === b[index]);
  }

  // ---- Header -------------------------------------------------------------

  function numberOf(value) {
    if (typeof value === 'number') return value;
    if (value && typeof value === 'object' && typeof value.value === 'number') return value.value;
    return undefined;
  }

  /**
   * What a KDBX file's outer header says, read without any key:
   *   { version: '4.0', versionMajor, versionMinor, cipher: 'aes' |
   *     'chacha20' | 'twofish' | 'unknown', kdf: { name: 'argon2d' |
   *     'argon2id' | 'aes' | 'unknown', memoryBytes, iterations,
   *     parallelism, argon2Version, rounds, hasSecretKey } }
   * KDBX 3 files keep their AES-KDF rounds in a fixed header field.
   * Throws vault_import_unsupported (not_kdbx, version or corrupt).
   */
  function inspectHeader(bytes) {
    const lib = kdbx();
    let header;
    try {
      const context = new lib.KdbxContext({ kdbx: new lib.Kdbx() });
      header = lib.KdbxHeader.read(new lib.BinaryStream(toArrayBuffer(bytes)), context);
    } catch (error) {
      throw toVaultError(error, 'import');
    }
    const cipherId = header.dataCipherUuid ? header.dataCipherUuid.toString() : '';
    const info = {
      version: header.versionMajor + '.' + header.versionMinor,
      versionMajor: header.versionMajor,
      versionMinor: header.versionMinor,
      cipher: CIPHERS[cipherId] || 'unknown',
      kdf: { name: 'unknown' },
    };
    const params = header.kdfParameters;
    if (!params) {
      info.kdf = { name: 'aes', rounds: header.keyEncryptionRounds };
      return info;
    }
    const uuid = params.get('$UUID');
    const kdfId = isBytes(uuid) ? lib.ByteUtils.bytesToBase64(new Uint8Array(uuid)) : '';
    const name = KDFS[kdfId] || 'unknown';
    if (name === 'aes') {
      info.kdf = { name, rounds: numberOf(params.get('R')) };
    } else if (name === 'argon2d' || name === 'argon2id') {
      info.kdf = {
        name,
        memoryBytes: numberOf(params.get('M')),
        iterations: numberOf(params.get('I')),
        parallelism: numberOf(params.get('P')),
        argon2Version: numberOf(params.get('V')),
        hasSecretKey: !!params.get('K') || !!params.get('A'),
      };
    }
    return info;
  }

  function positiveInteger(value) {
    return typeof value === 'number' && Number.isFinite(value) && value >= 1 && Math.floor(value) === value;
  }

  /**
   * Refuses, before any key derivation, a header FSB cannot or will not
   * open. limits defaults to IMPORT_LIMITS.
   */
  function checkHeader(info, limits) {
    const caps = limits || IMPORT_LIMITS;
    if (info.cipher === 'twofish') {
      throw unsupported('cipher', 'This database uses Twofish, which FSB cannot read. Switch it to AES-256 or ChaCha20 in KeePassXC first');
    }
    if (info.cipher !== 'aes' && info.cipher !== 'chacha20') {
      throw unsupported('cipher', 'This database uses a cipher FSB cannot read');
    }
    const kdf = info.kdf || {};
    if (kdf.name === 'aes') {
      if (!positiveInteger(kdf.rounds)) throw unsupported('corrupt', 'This database has no usable key settings');
      if (kdf.rounds > caps.maxAesRounds) throw unsupported('kdf_limits', 'This database asks for more key rounds than FSB allows');
      return info;
    }
    if (kdf.name !== 'argon2d' && kdf.name !== 'argon2id') {
      throw unsupported('kdf', 'This database uses a key derivation FSB cannot read');
    }
    if (kdf.argon2Version !== ARGON2_VERSION) {
      throw unsupported('argon2_version', 'This database uses Argon2 version 0x10, which FSB cannot read. Change its encryption settings in KeePassXC first');
    }
    if (kdf.hasSecretKey) throw unsupported('kdf', 'This database uses Argon2 settings FSB cannot read');
    if (!positiveInteger(kdf.memoryBytes) || !positiveInteger(kdf.iterations) || !positiveInteger(kdf.parallelism)) {
      throw unsupported('corrupt', 'This database has no usable key settings');
    }
    if (kdf.memoryBytes > caps.maxArgon2MemoryBytes
        || kdf.iterations > caps.maxArgon2Iterations
        || kdf.parallelism > caps.maxArgon2Parallelism) {
      throw unsupported('kdf_limits', 'This database asks for more memory or time than FSB allows');
    }
    return info;
  }

  // ---- Saving -------------------------------------------------------------

  function fillTimes(times) {
    if (times && times.usageCount === undefined) times.usageCount = 0;
  }

  /**
   * Fills in values KeePassXC requires but a loaded file may have left out,
   * so the saved file opens there. Leaves every value that is present.
   */
  function normalizeForSave(db) {
    const meta = db.meta;
    for (const name of Object.keys(META_DEFAULTS)) {
      if (meta[name] === undefined || meta[name] === null) meta['_' + name] = META_DEFAULTS[name];
    }
    for (const group of rootGroup(db).allGroups()) {
      if (group.enableSearching === undefined) group.enableSearching = null;
      if (group.enableAutoType === undefined) group.enableAutoType = null;
      if (group.icon === undefined || group.icon === null) group.icon = FOLDER_ICON;
      fillTimes(group.times);
      for (const entry of group.entries) {
        fillTimes(entry.times);
        for (const old of entry.history) fillTimes(old.times);
      }
    }
    return db;
  }

  /** Saves after normalizeForSave and returns a fresh ArrayBuffer. */
  async function save(db) {
    normalizeForSave(db);
    return copyBytes(await db.save()).buffer;
  }

  function setAesKdf(db, rounds) {
    const lib = kdbx();
    db.setKdf(lib.Consts.KdfId.Aes);
    db.header.kdfParameters.set('R', lib.VarDictionary.ValueType.UInt64, new lib.Int64(rounds));
  }

  function setAesCipher(db) {
    const lib = kdbx();
    db.header.dataCipherUuid = new lib.KdbxUuid(AES_CIPHER_ID);
    db.header.compression = lib.Consts.CompressionAlgorithm.GZip;
  }

  // KDBX 3 files move to 4.0; 4.x files keep their minor version.
  function atLeastKdbx4(db) {
    if (db.versionMajor < 4) db.setVersion(4);
  }

  function keyFileCredentials(key) {
    const lib = kdbx();
    return new lib.Credentials(null, key);
  }

  /** Keys a database as the vault's own file. Mutates db. */
  function useVaultKey(db, vaultKey) {
    const key = vaultKeyCopy(vaultKey);
    atLeastKdbx4(db);
    setAesCipher(db);
    setAesKdf(db, 1);
    db.credentials = keyFileCredentials(key);
    db.meta.keyChanged = new Date();
    return db;
  }

  // ---- The vault's own file -----------------------------------------------

  /** A new, empty vault database keyed by the vault key. */
  function createInternal(vaultKey, options) {
    const lib = kdbx();
    const key = vaultKeyCopy(vaultKey);
    const name = (options && options.name) || VAULT_DATABASE_NAME;
    const db = lib.Kdbx.create(keyFileCredentials(key), name);
    setAesCipher(db);
    setAesKdf(db, 1);
    return db;
  }

  function checkInternalHeader(info) {
    const kdf = info.kdf || {};
    if (info.versionMajor !== 4 || kdf.name !== 'aes' || !positiveInteger(kdf.rounds)
        || kdf.rounds > INTERNAL_MAX_AES_ROUNDS || (info.cipher !== 'aes' && info.cipher !== 'chacha20')) {
      throw new Error('unexpected header ' + info.version + ' ' + info.cipher + ' ' + kdf.name);
    }
  }

  /** Opens the vault's own file. Throws vault_storage_error. */
  async function loadInternal(bytes, vaultKey) {
    const lib = kdbx();
    const key = vaultKeyCopy(vaultKey);
    try {
      checkInternalHeader(inspectHeader(bytes));
      return await lib.Kdbx.load(toArrayBuffer(bytes), keyFileCredentials(key));
    } catch (error) {
      key.fill(0);
      throw toVaultError(error, 'internal');
    }
  }

  /** Saves the vault's own file. Throws vault_storage_error. */
  async function saveInternal(db) {
    try {
      return await save(db);
    } catch (error) {
      throw toVaultError(error, 'internal');
    }
  }

  /**
   * Opens freshly saved vault bytes and checks they hold the same entries
   * and groups as db. Returns the opened copy.
   */
  async function verifyInternal(bytes, vaultKey, db) {
    const reloaded = await loadInternal(bytes, vaultKey);
    if (!sameIds(entryIds(reloaded), entryIds(db)) || !sameIds(groupIds(reloaded), groupIds(db))) {
      throw vaultError('vault_storage_error', 'The saved vault does not match what was written', 'verify');
    }
    return reloaded;
  }

  // ---- Files from outside -------------------------------------------------

  function passwordValue(password) {
    if (password === undefined || password === null || password === '') return null;
    if (typeof password !== 'string') throw vaultError('invalid_request', 'The password must be text');
    return kdbx().ProtectedValue.fromString(password);
  }

  function keyFileValue(keyFile, maxBytes) {
    if (keyFile === undefined || keyFile === null) return null;
    const bytes = copyBytes(keyFile);
    if (bytes.byteLength === 0) return null;
    if (bytes.byteLength > maxBytes) {
      throw vaultError('vault_import_bad_key', 'The key file is too large', 'key_file');
    }
    return bytes;
  }

  async function loadWith(bytes, password, keyFile) {
    const lib = kdbx();
    const credentials = new lib.Credentials(password, keyFile ? copyBytes(keyFile) : null);
    await credentials.ready;
    return lib.Kdbx.load(toArrayBuffer(bytes), credentials);
  }

  /**
   * Opens a KDBX file the person picked, with { password, keyFile }.
   * Without a password it tries no password first and then an empty one,
   * as KeePassXC does, since KeePass tells the two apart. Returns
   * { db, info } where info is inspectHeader's answer.
   */
  async function openFile(bytes, options) {
    const opts = options || {};
    if (!isBytes(bytes)) throw vaultError('invalid_request', 'Expected the file bytes');
    if (bytes.byteLength > IMPORT_LIMITS.maxFileBytes) throw unsupported('too_large', 'This file is larger than FSB imports');
    const info = checkHeader(inspectHeader(bytes));
    const password = passwordValue(opts.password);
    const keyFile = keyFileValue(opts.keyFile, IMPORT_LIMITS.maxKeyFileBytes);
    if (info.kdf.name !== 'aes') ensureArgon2();
    try {
      try {
        return { db: await loadWith(bytes, password, keyFile), info };
      } catch (error) {
        if (password || !error || error.code !== 'InvalidKey') throw error;
        return { db: await loadWith(bytes, kdbx().ProtectedValue.fromString(''), keyFile), info };
      }
    } catch (error) {
      throw toVaultError(error, 'import');
    } finally {
      if (keyFile) keyFile.fill(0);
    }
  }

  // ---- Re-keying ----------------------------------------------------------

  function setArgon2Kdf(db, kdf) {
    const lib = kdbx();
    const ValueType = lib.VarDictionary.ValueType;
    db.setKdf(kdf.name === 'argon2id' ? lib.Consts.KdfId.Argon2id : lib.Consts.KdfId.Argon2d);
    const params = db.header.kdfParameters;
    params.set('M', ValueType.UInt64, new lib.Int64(kdf.memoryKiB * 1024));
    params.set('I', ValueType.UInt64, new lib.Int64(kdf.iterations));
    params.set('P', ValueType.UInt32, kdf.parallelism);
    params.set('V', ValueType.UInt32, ARGON2_VERSION);
  }

  function nowMs() {
    return root.performance && typeof root.performance.now === 'function' ? root.performance.now() : Date.now();
  }

  /**
   * Iterations for the export KDF that take about targetMs here: one
   * single-iteration run is timed, and the count is scaled from it.
   * options.now replaces the clock (milliseconds), for tests.
   */
  async function calibrateExportIterations(options) {
    const opts = options || {};
    const now = typeof opts.now === 'function' ? opts.now : nowMs;
    const targetMs = opts.targetMs > 0 ? opts.targetMs : EXPORT_KDF.targetMs;
    const hashwasm = root.hashwasm;
    if (!hashwasm || typeof hashwasm.argon2d !== 'function') throw unsupported('kdf', 'Argon2 is not available');
    const started = now();
    await hashwasm.argon2d({
      password: randomBytes(32),
      salt: randomBytes(32),
      memorySize: EXPORT_KDF.memoryKiB,
      iterations: 1,
      parallelism: EXPORT_KDF.parallelism,
      hashLength: 32,
      outputType: 'binary',
    });
    const perIteration = Math.max(1, now() - started);
    const iterations = Math.round(targetMs / perIteration);
    return Math.min(EXPORT_KDF.maxIterations, Math.max(EXPORT_KDF.minIterations, iterations));
  }

  function stripFsbDatabaseData(db) {
    for (const key of Array.from(db.meta.customData.keys())) {
      if (key.startsWith(FSB_CUSTOM_DATA_PREFIX)) db.meta.customData.delete(key);
    }
  }

  function exportIterations(options) {
    if (options.iterations === undefined) return null;
    const iterations = Number(options.iterations);
    if (!positiveInteger(iterations) || iterations > EXPORT_KDF.maxIterations) {
      throw vaultError('invalid_request', 'Export iterations must be between 1 and ' + EXPORT_KDF.maxIterations);
    }
    return iterations;
  }

  /**
   * A KeePassXC-ready copy of the vault's own file, keyed with
   * options.password (at least MIN_EXPORT_PASSWORD_LENGTH characters) and
   * optionally options.keyFile. Argon2d, 64 MiB, two lanes; the iteration
   * count is options.iterations, or calibrated to options.targetMs
   * (default 1000 ms) with options.now as the clock. KDBX 4.0, AES-256, no
   * deletion records, no FSB_* database custom data. The file is opened
   * again with the same password and key file before it is returned.
   * Returns { bytes, version, kdf, entries, groups }.
   */
  async function exportCopy(internalBytes, vaultKey, options) {
    const opts = options || {};
    if (typeof opts.password !== 'string' || opts.password.length < MIN_EXPORT_PASSWORD_LENGTH) {
      throw vaultError('invalid_request', 'The export password must be at least ' + MIN_EXPORT_PASSWORD_LENGTH + ' characters');
    }
    const keyFile = keyFileValue(opts.keyFile, IMPORT_LIMITS.maxKeyFileBytes);
    try {
      return await writeExport(internalBytes, vaultKey, opts, keyFile);
    } finally {
      if (keyFile) keyFile.fill(0);
    }
  }

  function exportCredentials(password, keyFile) {
    const lib = kdbx();
    return new lib.Credentials(lib.ProtectedValue.fromString(password), keyFile ? copyBytes(keyFile) : null);
  }

  async function writeExport(internalBytes, vaultKey, opts, keyFile) {
    const lib = kdbx();
    ensureArgon2();
    const iterations = exportIterations(opts) || await calibrateExportIterations(opts);
    const db = await loadInternal(internalBytes, vaultKey);
    const expected = { entries: entryIds(db), groups: groupIds(db) };

    db.deletedObjects = [];
    stripFsbDatabaseData(db);
    db.setVersion(4);
    setAesCipher(db);
    const kdf = {
      name: EXPORT_KDF.name,
      memoryKiB: EXPORT_KDF.memoryKiB,
      iterations,
      parallelism: EXPORT_KDF.parallelism,
    };
    setArgon2Kdf(db, kdf);
    db.credentials = exportCredentials(opts.password, keyFile);
    db.meta.keyChanged = new Date();

    let bytes;
    try {
      bytes = await save(db);
    } catch (error) {
      throw toVaultError(error, 'internal');
    }

    let reopened;
    try {
      reopened = await lib.Kdbx.load(copyBytes(bytes).buffer, exportCredentials(opts.password, keyFile));
    } catch (error) {
      throw vaultError('vault_storage_error', 'The export did not open again: ' + messageOf(error), 'verify');
    }
    const info = inspectHeader(bytes);
    if (!sameIds(entryIds(reopened), expected.entries) || !sameIds(groupIds(reopened), expected.groups)
        || reopened.deletedObjects.length !== 0 || info.version !== '4.0' || info.kdf.name !== EXPORT_KDF.name) {
      throw vaultError('vault_storage_error', 'The export does not match the vault', 'verify');
    }
    return {
      bytes,
      version: info.version,
      kdf,
      entries: expected.entries.length,
      groups: expected.groups.length,
    };
  }

  /**
   * Re-keys an opened import with a random one-time key so an extension
   * page can hand it to the service worker. Keeps everything in it,
   * deletion records included; KDBX 3 moves to 4.0. Mutates db.
   * Returns { bytes, key } with key as 32 bytes.
   */
  async function transferCopy(db) {
    const key = randomBytes(VAULT_KEY_BYTES);
    atLeastKdbx4(db);
    setAesCipher(db);
    setAesKdf(db, 1);
    db.credentials = keyFileCredentials(copyBytes(key));
    try {
      return { bytes: await save(db), key };
    } catch (error) {
      throw toVaultError(error, 'transfer');
    }
  }

  /** Opens a transfer copy made by transferCopy. */
  async function openTransfer(bytes, key) {
    const lib = kdbx();
    if (!isBytes(bytes) || bytes.byteLength > MAX_TRANSFER_BYTES) {
      throw unsupported('too_large', 'The import is larger than FSB can hand over');
    }
    const transferKey = vaultKeyCopy(key);
    try {
      checkInternalHeader(inspectHeader(bytes));
      return await lib.Kdbx.load(toArrayBuffer(bytes), keyFileCredentials(transferKey));
    } catch (error) {
      transferKey.fill(0);
      throw toVaultError(error, 'transfer');
    }
  }

  /** A new .keyx key file (KeePassXC's XML version 2). */
  async function createKeyFile() {
    const lib = kdbx();
    const keyBytes = randomBytes(32);
    const file = await lib.Credentials.createKeyFileWithHash(keyBytes.buffer, 2);
    keyBytes.fill(0);
    return copyBytes(file);
  }

  // ---- Copying ------------------------------------------------------------

  // Dates from another realm (an extension page's) count too.
  function isDate(value) {
    return Object.prototype.toString.call(value) === '[object Date]';
  }

  function copyDate(value) {
    return isDate(value) ? new Date(value.getTime()) : value;
  }

  function copyTimes(times) {
    const copy = new (kdbx().KdbxTimes)();
    if (!times) return copy;
    copy.creationTime = copyDate(times.creationTime);
    copy.lastModTime = copyDate(times.lastModTime);
    copy.lastAccessTime = copyDate(times.lastAccessTime);
    copy.expiryTime = copyDate(times.expiryTime);
    copy.expires = times.expires;
    copy.usageCount = times.usageCount;
    copy.locationChanged = copyDate(times.locationChanged);
    return copy;
  }

  function copyUuid(uuid) {
    return uuid ? new (kdbx().KdbxUuid)(uuid.id) : uuid;
  }

  function copyCustomData(customData) {
    if (!customData) return customData;
    const copy = new Map();
    for (const [key, item] of customData) {
      if (!item) continue;
      const value = { value: item.value };
      if (item.lastModified) value.lastModified = copyDate(item.lastModified);
      copy.set(key, value);
    }
    return copy;
  }

  function copyFieldValue(value) {
    return value && typeof value.clone === 'function' ? value.clone() : value;
  }

  // Attachments refer to the database's pool by hash; a copy into another
  // database brings the attachment into that pool too.
  function copyBinary(value, targetDb) {
    const lib = kdbx();
    if (value && typeof value.clone === 'function') return value.clone();
    if (lib.KdbxBinaries.isKdbxBinaryWithHash(value)) {
      if (targetDb && !targetDb.binaries.getValueByHash(value.hash)) {
        targetDb.binaries.addWithHash({ hash: value.hash, value: value.value });
      }
      return { hash: value.hash, value: value.value };
    }
    if (isBytes(value)) return toArrayBuffer(value);
    return value;
  }

  function copyEntryData(target, source, targetDb) {
    target.icon = source.icon;
    target.customIcon = copyUuid(source.customIcon);
    target.fgColor = source.fgColor;
    target.bgColor = source.bgColor;
    target.overrideUrl = source.overrideUrl;
    target.tags = source.tags ? source.tags.slice() : [];
    target.times = copyTimes(source.times);
    target.fields = new Map();
    for (const [name, value] of source.fields) target.fields.set(name, copyFieldValue(value));
    target.binaries = new Map();
    for (const [name, value] of source.binaries) target.binaries.set(name, copyBinary(value, targetDb));
    target.autoType = JSON.parse(JSON.stringify(source.autoType || { enabled: true, obfuscation: 0, items: [] }));
    target.customData = copyCustomData(source.customData);
    target.qualityCheck = source.qualityCheck;
    target.previousParentGroup = copyUuid(source.previousParentGroup);
  }

  /**
   * A deep copy of an entry with the same UUID: fields with their
   * protection, tags, times, attachments, auto-type, custom data, icon,
   * colours and (unless withHistory is false) history. Attachments join
   * targetDb's pool when given.
   */
  function copyEntry(source, targetDb, withHistory) {
    const entry = new (kdbx().KdbxEntry)();
    entry.uuid = copyUuid(source.uuid);
    copyEntryData(entry, source, targetDb);
    entry.history = withHistory === false ? [] : source.history.map((old) => copyEntry(old, targetDb, false));
    return entry;
  }

  /**
   * Saves the entry's current state into its history before an edit, as
   * KeePass does, keeping custom data, and drops the oldest copies beyond
   * the database's HistoryMaxItems.
   */
  function pushHistory(db, entry) {
    entry.history.push(copyEntry(entry, db, false));
    const max = db.meta.historyMaxItems;
    if (typeof max === 'number' && max >= 0 && entry.history.length > max) {
      entry.history.splice(0, entry.history.length - max);
    }
  }

  function copyGroupData(target, source) {
    target.name = source.name;
    target.notes = source.notes;
    target.icon = source.icon;
    target.customIcon = copyUuid(source.customIcon);
    target.tags = source.tags ? source.tags.slice() : [];
    target.times = copyTimes(source.times);
    target.expanded = source.expanded;
    target.defaultAutoTypeSeq = source.defaultAutoTypeSeq;
    target.enableAutoType = source.enableAutoType;
    target.enableSearching = source.enableSearching;
    target.lastTopVisibleEntry = copyUuid(source.lastTopVisibleEntry);
    target.customData = copyCustomData(source.customData);
    target.previousParentGroup = copyUuid(source.previousParentGroup);
  }

  // ---- Merging ------------------------------------------------------------

  function modTime(item) {
    const time = item && item.times && item.times.lastModTime;
    return isDate(time) ? time.getTime() : 0;
  }

  // Both histories, oldest first, one copy per modification time.
  function mergeHistories(local, remote, targetDb) {
    const byTime = new Map();
    for (const old of local) {
      const time = modTime(old);
      if (!byTime.has(time)) byTime.set(time, old);
    }
    for (const old of remote) {
      const time = modTime(old);
      if (!byTime.has(time)) byTime.set(time, copyEntry(old, targetDb, false));
    }
    return Array.from(byTime.keys()).sort((a, b) => a - b).map((time) => byTime.get(time));
  }

  // Merges source (from another database) into target, an entry with the
  // same UUID. The newer copy becomes the entry; the older one goes into
  // history unless an identical modification time is already there.
  function mergeEntry(target, source, targetDb) {
    const localTime = modTime(target);
    const remoteTime = modTime(source);
    if (remoteTime > localTime) {
      const previous = copyEntry(target, targetDb, false);
      const kept = target.history;
      copyEntryData(target, source, targetDb);
      target.history = mergeHistories(kept.concat([previous]), source.history, targetDb);
      return 'updated';
    }
    const remoteHistory = remoteTime < localTime ? source.history.concat([source]) : source.history;
    target.history = mergeHistories(target.history, remoteHistory, targetDb);
    return 'unchanged';
  }

  function newGroupLike(source, parent) {
    const group = new (kdbx().KdbxGroup)();
    group.uuid = copyUuid(source.uuid);
    copyGroupData(group, source);
    group.parentGroup = parent;
    parent.groups.push(group);
    return group;
  }

  /**
   * Merges every entry and group of source into target, keeping UUIDs, as
   * KeePassXC's merge does: the source root's contents go under the target
   * root, a group or entry that already exists (by UUID) is merged where it
   * is, and anything else is copied in with its custom data, history and
   * attachments. Of two copies of one entry the newer (by modification
   * time) wins and the older goes into its history, so nothing is lost.
   * Deletion records in source are ignored. Entries in the source's Recycle
   * Bin are skipped unless options.includeRecycleBin is set. Custom icons
   * and database custom data the target lacks are added (FSB_* data
   * excepted). Returns { added, updated, unchanged, skippedRecycleBin,
   * groupsAdded, total }.
   */
  function mergeInto(target, source, options) {
    const opts = options || {};
    const stats = { added: 0, updated: 0, unchanged: 0, skippedRecycleBin: 0, groupsAdded: 0, total: 0 };
    const targetEntries = new Map();
    for (const entry of allEntries(target)) targetEntries.set(entry.uuid.id, entry);
    const targetGroups = new Map();
    for (const group of rootGroup(target).allGroups()) targetGroups.set(group.uuid.id, group);
    const sourceBin = recycleBin(source);

    function visit(sourceGroup, targetGroup) {
      for (const entry of sourceGroup.entries) {
        stats.total += 1;
        const existing = targetEntries.get(entry.uuid.id);
        if (existing) {
          stats[mergeEntry(existing, entry, target)] += 1;
          continue;
        }
        const copy = copyEntry(entry, target, true);
        copy.parentGroup = targetGroup;
        targetGroup.entries.push(copy);
        targetEntries.set(copy.uuid.id, copy);
        stats.added += 1;
      }
      for (const child of sourceGroup.groups) {
        if (child === sourceBin && !opts.includeRecycleBin) {
          stats.skippedRecycleBin += Array.from(child.allEntries()).length;
          continue;
        }
        let into = targetGroups.get(child.uuid.id);
        if (!into) {
          into = newGroupLike(child, targetGroup);
          targetGroups.set(into.uuid.id, into);
          stats.groupsAdded += 1;
        } else if (into !== rootGroup(target) && modTime(child) > modTime(into)) {
          copyGroupData(into, child);
        }
        visit(child, into);
      }
    }
    visit(rootGroup(source), rootGroup(target));

    for (const [id, icon] of source.meta.customIcons) {
      if (!target.meta.customIcons.has(id)) target.meta.customIcons.set(id, icon);
    }
    for (const [key, item] of source.meta.customData) {
      if (key.startsWith(FSB_CUSTOM_DATA_PREFIX) || target.meta.customData.has(key)) continue;
      target.meta.customData.set(key, copyCustomData(new Map([[key, item]])).get(key));
    }
    return stats;
  }

  const api = Object.freeze({
    VAULT_KEY_BYTES,
    VAULT_DATABASE_NAME,
    IMPORT_LIMITS,
    EXPORT_KDF,
    MIN_EXPORT_PASSWORD_LENGTH,
    INTERNAL_MAX_AES_ROUNDS,
    MAX_TRANSFER_BYTES,
    FsbVaultError,
    isVaultError,
    toVaultError,
    ensureArgon2,
    idOf,
    uuidFromId,
    findEntry,
    findGroup,
    recycleBin,
    isInRecycleBin,
    entryIds,
    groupIds,
    inspectHeader,
    checkHeader,
    normalizeForSave,
    save,
    useVaultKey,
    createInternal,
    loadInternal,
    saveInternal,
    verifyInternal,
    openFile,
    calibrateExportIterations,
    exportCopy,
    transferCopy,
    openTransfer,
    createKeyFile,
    copyEntry,
    pushHistory,
    mergeInto,
  });

  root.FsbKdbxEngine = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : self);
