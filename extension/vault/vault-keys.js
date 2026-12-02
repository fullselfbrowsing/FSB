/**
 * The PIN that locks the FSB vault, and the key it protects.
 *
 * The vault's file is keyed by a random 32-byte vault key. The PIN never
 * keys the file itself: it derives a key-encryption key that wraps the
 * vault key, so changing the PIN rewraps 32 bytes and leaves the file as
 * it is.
 *
 *   key-encryption key = Argon2id(UTF-8 PIN, 16-byte random salt,
 *                                 64 MiB, one lane, version 0x13, 32 bytes)
 *   wrap               = AES-256-GCM(key-encryption key, 12-byte random IV,
 *                                    vault key, AAD 'fsb-vault-key/1')
 *
 * The iteration count is measured once, when the wrap is made, to take
 * about 250 ms here (at least 2, at most 10), and stored beside the salt,
 * so a later version can raise the cost. A GCM failure means a wrong PIN.
 *
 * While the vault is unlocked, the vault key sits in chrome.storage.session
 * under 'fsbVaultKey' (base64), and nowhere else outside memory. Session
 * storage is open to the extension's own pages and service worker only,
 * and Chrome clears it when the browser closes and when FSB is updated,
 * reloaded or turned off, which is what locks the vault.
 *
 * Wrong PINs: five tries are free; after the fifth, each further try waits
 * 30 seconds, doubling after every wrong PIN up to 15 minutes. The vault
 * is never wiped. A correct PIN clears the count.
 *
 * PINs: a new vault, and a changed PIN, take 6 or 8 digits. Unlocking also
 * takes the 4- and 6-digit PINs vaults converted from FSB's earlier vault
 * keep.
 *
 * A PIN six digits long only slows someone who has copied the browser
 * profile, by a day or two of computing; it guards against people at the
 * keyboard, and exports carry their own strong password.
 *
 * Loads as a classic script after lib/argon2.min.js (self.hashwasm), where
 * it sets self.FsbVaultKeys, and under Node's require.
 */
(function initFsbVaultKeys(root) {
  'use strict';

  const VAULT_KEY_BYTES = 32;
  const SESSION_KEY = 'fsbVaultKey';

  const KDF = Object.freeze({
    name: 'argon2id',
    memKiB: 64 * 1024,
    parallelism: 1,
    version: 0x13,
    saltBytes: 16,
    targetMs: 250,
    minIterations: 2,
    maxIterations: 10,
  });

  // What a stored wrap may ask for; anything else is not FSB's.
  const STORED_KDF_LIMITS = Object.freeze({
    maxMemKiB: 1024 * 1024,
    maxIterations: 100,
    maxParallelism: 16,
    minSaltBytes: 16,
    maxSaltBytes: 64,
  });

  const WRAP = Object.freeze({
    name: 'AES-GCM',
    ivBytes: 12,
    tagBits: 128,
    aad: 'fsb-vault-key/1',
  });

  const THROTTLE = Object.freeze({
    freeAttempts: 5,
    baseDelayMs: 30 * 1000,
    maxDelayMs: 15 * 60 * 1000,
  });

  const PIN = Object.freeze({
    newLengths: Object.freeze([6, 8]),
    unlockLengths: Object.freeze([4, 6, 8]),
  });

  // ---- Errors -------------------------------------------------------------

  // Recognised by FsbKdbxEngine.isVaultError: name FsbVaultError and a code.
  function vaultError(code, message, extra) {
    const error = new Error(message);
    error.name = 'FsbVaultError';
    error.code = code;
    if (extra) Object.assign(error, extra);
    return error;
  }

  function badPin() {
    return vaultError('vault_bad_pin', 'Wrong PIN');
  }

  // ---- Bytes --------------------------------------------------------------

  function isBytes(value) {
    return !!value && typeof value === 'object'
      && (Object.prototype.toString.call(value) === '[object ArrayBuffer]' || ArrayBuffer.isView(value));
  }

  function asBytes(value) {
    if (!isBytes(value)) throw vaultError('invalid_request', 'Expected bytes');
    return ArrayBuffer.isView(value)
      ? new Uint8Array(value.buffer, value.byteOffset, value.byteLength)
      : new Uint8Array(value);
  }

  function copyBytes(value) {
    const view = asBytes(value);
    const copy = new Uint8Array(view.byteLength);
    copy.set(view);
    return copy;
  }

  function randomBytes(length) {
    const bytes = new Uint8Array(length);
    root.crypto.getRandomValues(bytes);
    return bytes;
  }

  function sameBytes(a, b) {
    if (!isBytes(a) || !isBytes(b)) return false;
    const x = asBytes(a);
    const y = asBytes(b);
    if (x.byteLength !== y.byteLength) return false;
    let difference = 0;
    for (let i = 0; i < x.byteLength; i += 1) difference |= x[i] ^ y[i];
    return difference === 0;
  }

  const BASE64_CHUNK = 0x8000;

  function toBase64(value) {
    const bytes = asBytes(value);
    let binary = '';
    for (let i = 0; i < bytes.byteLength; i += BASE64_CHUNK) {
      binary += String.fromCharCode.apply(null, bytes.subarray(i, i + BASE64_CHUNK));
    }
    return root.btoa(binary);
  }

  /** Bytes from base64 text, or null when the text is not base64. */
  function fromBase64(text) {
    if (typeof text !== 'string' || text.length % 4 !== 0 || !/^[A-Za-z0-9+/]*={0,2}$/.test(text)) return null;
    let binary;
    try {
      binary = root.atob(text);
    } catch (_error) {
      return null;
    }
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
    return bytes;
  }

  function utf8(text) {
    return new root.TextEncoder().encode(text);
  }

  /** A new random vault key. */
  function newVaultKey() {
    return randomBytes(VAULT_KEY_BYTES);
  }

  // ---- PINs ---------------------------------------------------------------

  function pinOf(pin, lengths, message) {
    if (typeof pin !== 'string' || !/^\d+$/.test(pin) || lengths.indexOf(pin.length) < 0) {
      throw vaultError('invalid_request', message, { reason: 'pin' });
    }
    return pin;
  }

  /** A PIN for a new vault or a PIN change: 6 or 8 digits, as text. */
  function checkNewPin(pin) {
    return pinOf(pin, PIN.newLengths, 'Choose a PIN of 6 or 8 digits');
  }

  /**
   * A PIN to unlock with: 4, 6 or 8 digits, as text, and as long as the
   * vault's own PIN when its length is known. A PIN of another length
   * cannot be right, so it is refused before any key derivation and does
   * not count as a wrong try.
   */
  function checkUnlockPin(pin, pinLength) {
    const lengths = PIN.unlockLengths.indexOf(pinLength) >= 0 ? [pinLength] : PIN.unlockLengths;
    return pinOf(pin, lengths, lengths.length === 1
      ? 'Enter the ' + lengths[0] + '-digit PIN'
      : 'Enter the vault PIN');
  }

  // ---- Key derivation -----------------------------------------------------

  function positiveInteger(value) {
    return typeof value === 'number' && Number.isInteger(value) && value >= 1;
  }

  /**
   * The derivation settings new wraps use: KDF, with overrides (memKiB,
   * iterations, targetMs, minIterations, maxIterations) for tests that need
   * a cheap key. With no iterations given, the count is measured.
   */
  function kdfPolicy(overrides) {
    const given = overrides || {};
    const policy = {
      name: KDF.name,
      memKiB: given.memKiB === undefined ? KDF.memKiB : given.memKiB,
      parallelism: KDF.parallelism,
      version: KDF.version,
      saltBytes: KDF.saltBytes,
      targetMs: given.targetMs === undefined ? KDF.targetMs : given.targetMs,
      minIterations: given.minIterations === undefined ? KDF.minIterations : given.minIterations,
      maxIterations: given.maxIterations === undefined ? KDF.maxIterations : given.maxIterations,
      iterations: given.iterations === undefined ? null : given.iterations,
    };
    const valid = positiveInteger(policy.memKiB) && policy.memKiB >= 8 * policy.parallelism
      && policy.memKiB <= STORED_KDF_LIMITS.maxMemKiB
      && positiveInteger(policy.minIterations) && positiveInteger(policy.maxIterations)
      && policy.minIterations <= policy.maxIterations && policy.maxIterations <= STORED_KDF_LIMITS.maxIterations
      && typeof policy.targetMs === 'number' && policy.targetMs > 0
      && (policy.iterations === null
        || (positiveInteger(policy.iterations) && policy.iterations <= STORED_KDF_LIMITS.maxIterations));
    if (!valid) throw vaultError('invalid_request', 'The key derivation settings are not valid');
    return Object.freeze(policy);
  }

  /**
   * Whether stored derivation settings are FSB's: Argon2id version 0x13,
   * memory, iterations and lanes inside STORED_KDF_LIMITS, and a salt of
   * 16 to 64 bytes in base64.
   */
  function isStoredKdf(kdf) {
    if (!kdf || typeof kdf !== 'object' || kdf.name !== KDF.name || kdf.version !== KDF.version) return false;
    if (!positiveInteger(kdf.parallelism) || kdf.parallelism > STORED_KDF_LIMITS.maxParallelism) return false;
    if (!positiveInteger(kdf.memKiB) || kdf.memKiB < 8 * kdf.parallelism || kdf.memKiB > STORED_KDF_LIMITS.maxMemKiB) return false;
    if (!positiveInteger(kdf.iterations) || kdf.iterations > STORED_KDF_LIMITS.maxIterations) return false;
    const salt = fromBase64(kdf.salt);
    return !!salt && salt.byteLength >= STORED_KDF_LIMITS.minSaltBytes && salt.byteLength <= STORED_KDF_LIMITS.maxSaltBytes;
  }

  /** Whether a stored wrap costs less than the policy asks of new ones. */
  function needsUpgrade(kdf, policy) {
    return !!kdf && !!policy && (kdf.memKiB < policy.memKiB || kdf.iterations < policy.minIterations);
  }

  function argon2() {
    const hashwasm = root.hashwasm;
    if (!hashwasm || typeof hashwasm.argon2id !== 'function') {
      throw vaultError('vault_unavailable', 'Argon2 is not available', { reason: 'argon2' });
    }
    return hashwasm;
  }

  /** The iteration count, from the time one iteration took. */
  function iterationsFor(perIterationMs, policy) {
    const settings = policy || kdfPolicy();
    const per = Math.max(1, Number(perIterationMs) || 0);
    const iterations = Math.round(settings.targetMs / per);
    return Math.min(settings.maxIterations, Math.max(settings.minIterations, iterations));
  }

  function clock() {
    return root.performance && typeof root.performance.now === 'function' ? root.performance.now() : Date.now();
  }

  /**
   * Iterations that take about policy.targetMs here: one iteration at the
   * policy's memory is timed, after a tiny run that compiles hash-wasm's
   * module, and the count is scaled from it. options.now replaces the clock
   * (milliseconds), for tests.
   */
  async function calibrateIterations(policy, options) {
    const settings = policy || kdfPolicy();
    const now = options && typeof options.now === 'function' ? options.now : clock;
    const hashwasm = argon2();
    const run = (memorySize) => hashwasm.argon2id({
      password: randomBytes(8),
      salt: randomBytes(settings.saltBytes),
      memorySize,
      iterations: 1,
      parallelism: settings.parallelism,
      hashLength: VAULT_KEY_BYTES,
      outputType: 'binary',
    });
    await run(8 * settings.parallelism);
    const started = now();
    await run(settings.memKiB);
    return iterationsFor(now() - started, settings);
  }

  /** The AES-GCM key-encryption key for a PIN and stored settings. */
  async function deriveKey(pin, kdf) {
    const hashwasm = argon2();
    const salt = fromBase64(kdf.salt);
    const password = utf8(pin);
    let raw;
    try {
      raw = await hashwasm.argon2id({
        password,
        salt,
        memorySize: kdf.memKiB,
        iterations: kdf.iterations,
        parallelism: kdf.parallelism,
        hashLength: VAULT_KEY_BYTES,
        outputType: 'binary',
      });
    } finally {
      password.fill(0);
    }
    try {
      return await root.crypto.subtle.importKey('raw', raw, { name: WRAP.name }, false, ['encrypt', 'decrypt']);
    } finally {
      raw.fill(0);
    }
  }

  // ---- Wrapping -----------------------------------------------------------

  function gcmParams(iv) {
    return { name: WRAP.name, iv, additionalData: utf8(WRAP.aad), tagLength: WRAP.tagBits };
  }

  async function seal(kek, vaultKey) {
    const iv = randomBytes(WRAP.ivBytes);
    const ct = await root.crypto.subtle.encrypt(gcmParams(iv), kek, asBytes(vaultKey));
    return { iv: toBase64(iv), ct: toBase64(ct) };
  }

  /** The vault key inside a wrap. Throws vault_bad_pin when GCM refuses. */
  async function unseal(kek, wrap) {
    const iv = fromBase64(wrap && wrap.iv);
    const ct = fromBase64(wrap && wrap.ct);
    if (!iv || iv.byteLength !== WRAP.ivBytes || !ct || ct.byteLength !== VAULT_KEY_BYTES + WRAP.tagBits / 8) {
      throw vaultError('vault_storage_error', 'The stored vault key is damaged', { reason: 'corrupt' });
    }
    let plain;
    try {
      plain = new Uint8Array(await root.crypto.subtle.decrypt(gcmParams(iv), kek, ct));
    } catch (_error) {
      throw badPin();
    }
    if (plain.byteLength !== VAULT_KEY_BYTES) {
      plain.fill(0);
      throw vaultError('vault_storage_error', 'The stored vault key is damaged', { reason: 'corrupt' });
    }
    return plain;
  }

  /**
   * Wraps vaultKey with pin. kdf keeps stored settings (a new salt is
   * drawn); without it the policy's are used, with the iteration count
   * measured unless the policy fixes one. The wrap is opened again with
   * the same key before it is returned.
   * Returns { kdf: { name, memKiB, iterations, parallelism, version, salt },
   *           wrap: { iv, ct }, pinLength }.
   */
  async function createWrap(pin, vaultKey, options) {
    const opts = options || {};
    const policy = opts.policy || kdfPolicy();
    const keep = opts.kdf || null;
    const iterations = keep ? keep.iterations : policy.iterations || await calibrateIterations(policy, opts);
    const kdf = {
      name: KDF.name,
      memKiB: keep ? keep.memKiB : policy.memKiB,
      iterations,
      parallelism: keep ? keep.parallelism : policy.parallelism,
      version: KDF.version,
      salt: toBase64(randomBytes(KDF.saltBytes)),
    };
    const kek = await deriveKey(pin, kdf);
    const wrap = await seal(kek, vaultKey);
    let check = null;
    try {
      check = await unseal(kek, wrap);
    } catch (_error) {
      check = null;
    }
    const sealed = !!check && sameBytes(check, vaultKey);
    if (check) check.fill(0);
    if (!sealed) throw vaultError('vault_storage_error', 'The vault key could not be locked with the PIN', { reason: 'verify' });
    return { kdf, wrap, pinLength: pin.length };
  }

  /**
   * The vault key from a stored record ({ kdf, wrap }) and a PIN. Throws
   * vault_bad_pin for a wrong PIN, vault_storage_error when the record is
   * not one FSB could have written.
   */
  async function openWrap(pin, record) {
    if (!record || !isStoredKdf(record.kdf)) {
      throw vaultError('vault_storage_error', 'The stored vault key is damaged', { reason: 'corrupt' });
    }
    const kek = await deriveKey(pin, record.kdf);
    return unseal(kek, record.wrap);
  }

  // ---- Wrong-PIN throttle -------------------------------------------------

  /** How long to wait after this many wrong PINs in a row. */
  function delayAfter(failures) {
    if (!(failures >= THROTTLE.freeAttempts)) return 0;
    const doublings = Math.min(failures - THROTTLE.freeAttempts, 16);
    return Math.min(THROTTLE.baseDelayMs * Math.pow(2, doublings), THROTTLE.maxDelayMs);
  }

  function nonNegative(value) {
    return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : 0;
  }

  /** { failures, lockedUntil } with anything unreadable as zero. */
  function normalizeThrottle(throttle) {
    const value = throttle || {};
    return { failures: Math.floor(nonNegative(value.failures)), lockedUntil: nonNegative(value.lockedUntil) };
  }

  /**
   * { failures, retryAfterMs, attemptsLeft } at time now. The wait is never
   * longer than the step it belongs to, so a clock set back cannot stretch
   * it.
   */
  function throttleStatus(throttle, now) {
    const value = normalizeThrottle(throttle);
    const retryAfterMs = Math.min(Math.max(0, value.lockedUntil - now), delayAfter(value.failures));
    return {
      failures: value.failures,
      retryAfterMs,
      attemptsLeft: Math.max(0, THROTTLE.freeAttempts - value.failures),
    };
  }

  /** The throttle after one more wrong PIN at time now. */
  function afterFailure(throttle, now) {
    const failures = normalizeThrottle(throttle).failures + 1;
    const delay = delayAfter(failures);
    return { failures, lockedUntil: delay ? now + delay : 0 };
  }

  const CLEAR_THROTTLE = Object.freeze({ failures: 0, lockedUntil: 0 });

  // ---- Session key --------------------------------------------------------

  /** Keeps the vault key in session storage while the vault is unlocked. */
  async function saveSessionKey(session, vaultKey) {
    await session.set({ [SESSION_KEY]: toBase64(vaultKey) });
  }

  /** The vault key from session storage, or null. */
  async function loadSessionKey(session) {
    const stored = await session.get(SESSION_KEY);
    const bytes = fromBase64(stored && stored[SESSION_KEY]);
    return bytes && bytes.byteLength === VAULT_KEY_BYTES ? bytes : null;
  }

  async function clearSessionKey(session) {
    await session.remove(SESSION_KEY);
  }

  const api = Object.freeze({
    VAULT_KEY_BYTES,
    SESSION_KEY,
    KDF,
    STORED_KDF_LIMITS,
    WRAP,
    THROTTLE,
    PIN,
    CLEAR_THROTTLE,
    toBase64,
    fromBase64,
    copyBytes,
    sameBytes,
    newVaultKey,
    checkNewPin,
    checkUnlockPin,
    kdfPolicy,
    isStoredKdf,
    needsUpgrade,
    iterationsFor,
    calibrateIterations,
    createWrap,
    openWrap,
    delayAfter,
    throttleStatus,
    afterFailure,
    saveSessionKey,
    loadSessionKey,
    clearSessionKey,
  });

  root.FsbVaultKeys = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : self);
