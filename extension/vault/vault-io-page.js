/**
 * Import and export of .kdbx files on FSB's Vault page: window.fsbVaultIo.
 * The page's dialogs (ui/vault-page.js) use it; it draws nothing itself.
 *
 * Import. The person's .kdbx file is opened here, on the page, with the
 * password and key file they type, so neither ever reaches the service
 * worker. The KeePass code loads only when an import starts, as classic
 * scripts from the extension: lib/kdbxweb.min.js (it reads XML with the
 * page's own DOMParser), then vault/site-match.js, vault/totp.js,
 * vault/vault-model.js and vault/kdbx-engine.js. Argon2 runs in a
 * dedicated worker (vault/argon2-worker.js), reached through a
 * hashwasm-shaped object the engine calls, so a slow database never
 * freezes the page; the worker stops once the file is open. The engine
 * checks the file's header before any key derivation runs: its size (at
 * most MAX_FILE_BYTES), its cipher and its key settings.
 *
 * openDatabase gives a preview: the counts (FsbVaultModel.summarize), the
 * ids of the entries outside the Recycle Bin (a merge leaves the bin out),
 * and the group tree with how many logins and cards agents could use sit
 * directly in each group, never an entry's values.
 * The opened database stays here until takeTransfer re-keys it with a
 * one-time key (FsbKdbxEngine.transferCopy) and hands back that copy and
 * its key as base64 for the 'fsb-vault' port, or discard drops it.
 *
 * Export. The service worker makes the file after the PIN is typed again;
 * the page only receives the encrypted bytes and saves them with download,
 * through a Blob and an <a download>, which needs no downloads permission.
 * generatePassphrase makes the export password FSB suggests: 24 symbols of
 * Crockford's base32 (no I, L, O or U), 120 bits, in six groups of four
 * joined by dashes. The dashes are part of the password, and the page
 * says so: someone who types it as shown opens the file.
 *
 * Results are { ok: true, ... } or { ok: false, errorCode, reason }, with
 * the engine's codes: vault_import_bad_key (reason 'key_file' when the key
 * file cannot be read), vault_import_unsupported (reasons not_kdbx,
 * version, cipher, kdf, argon2_version, kdf_limits, kdf_lanes, too_large,
 * corrupt, transfer; a cipher refusal also gives cipher, 'twofish' or
 * 'unknown')
 * and vault_unavailable when the code or the worker did not load.
 * Nothing here logs a password, a key file or what a file holds.
 *
 * Loads as a classic script on ui/control_panel.html.
 */
(function initFsbVaultIo(root) {
  'use strict';

  // In load order; a script whose global is already there is not loaded
  // again.
  const SCRIPTS = Object.freeze([
    Object.freeze({ global: 'kdbxweb', src: '../lib/kdbxweb.min.js' }),
    Object.freeze({ global: 'FsbVaultSiteMatch', src: '../vault/site-match.js' }),
    Object.freeze({ global: 'FsbVaultTotp', src: '../vault/totp.js' }),
    Object.freeze({ global: 'FsbVaultModel', src: '../vault/vault-model.js' }),
    Object.freeze({ global: 'FsbKdbxEngine', src: '../vault/kdbx-engine.js' }),
  ]);
  const WORKER_SRC = '../vault/argon2-worker.js';

  // The largest file FSB imports: FsbKdbxEngine.IMPORT_LIMITS.maxFileBytes,
  // checked here before the file is read.
  const MAX_FILE_BYTES = 25 * 1024 * 1024;
  // The most Argon2 lanes (KeePassXC's Parallelism) an imported file may
  // ask for: FsbKdbxEngine.IMPORT_LIMITS.maxArgon2Parallelism, named in the
  // page's refusal.
  const MAX_ARGON2_PARALLELISM = 16;
  // Chrome caps an extension message at 64 MiB; the rest of the message
  // needs a little room.
  const MAX_TRANSFER_CHARS = 64 * 1024 * 1024 - 64 * 1024;

  const PASSPHRASE_ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
  const PASSPHRASE_GROUPS = 6;
  const PASSPHRASE_GROUP_LENGTH = 4;
  const PASSPHRASE_BITS = PASSPHRASE_GROUPS * PASSPHRASE_GROUP_LENGTH * 5;

  let loading = null;
  let pending = null;
  // Goes up with each discard, so an open that finishes after its file was
  // dropped (the dialog closed, another file picked) keeps nothing.
  let generation = 0;
  let worker = null;
  let nextCall = 0;
  const calls = new Map();

  // ---- Results --------------------------------------------------------------

  function failure(code, reason) {
    const result = { ok: false, errorCode: code };
    if (reason) result.reason = reason;
    return result;
  }

  // Recognised by FsbKdbxEngine.isVaultError, which passes it on unchanged.
  // Pages show copy for the code, never a message.
  function vaultError(code) {
    const error = new Error(code);
    error.name = 'FsbVaultError';
    error.code = code;
    return error;
  }

  function failureFrom(error) {
    if (error && error.name === 'FsbVaultError' && typeof error.code === 'string') {
      return failure(error.code, typeof error.reason === 'string' ? error.reason : undefined);
    }
    return failure('vault_unavailable');
  }

  // ---- Bytes ----------------------------------------------------------------

  function bytesToBase64(bytes) {
    const view = ArrayBuffer.isView(bytes)
      ? new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength)
      : new Uint8Array(bytes);
    let binary = '';
    for (let i = 0; i < view.length; i += 0x8000) {
      binary += String.fromCharCode.apply(null, view.subarray(i, i + 0x8000));
    }
    return root.btoa(binary);
  }

  function base64ToBytes(text) {
    const binary = root.atob(String(text || ''));
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
    return bytes;
  }

  // ---- Loading the KeePass code ---------------------------------------------

  function loadScript(src) {
    return new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = src;
      script.async = false;
      script.onload = () => resolve();
      script.onerror = () => reject(vaultError('vault_unavailable'));
      (document.head || document.documentElement).appendChild(script);
    });
  }

  /** Loads the KeePass code once; resolves with { engine, model }. */
  function ensureLoaded() {
    if (!loading) {
      loading = (async () => {
        for (const item of SCRIPTS) {
          if (!root[item.global]) await loadScript(item.src);
        }
        if (!root.FsbKdbxEngine || !root.FsbVaultModel) throw vaultError('vault_unavailable');
        installArgon2();
        return { engine: root.FsbKdbxEngine, model: root.FsbVaultModel };
      })();
      loading.catch(() => {
        loading = null;
      });
    }
    return loading;
  }

  // ---- Argon2 in a worker ---------------------------------------------------

  function failCalls() {
    for (const call of calls.values()) call.reject(vaultError('vault_unavailable'));
    calls.clear();
  }

  function argon2Worker() {
    if (worker) return worker;
    if (typeof root.Worker !== 'function') throw vaultError('vault_unavailable');
    worker = new root.Worker(WORKER_SRC);
    worker.onmessage = (event) => {
      const message = event && event.data;
      const call = message && calls.get(message.id);
      if (!call) return;
      calls.delete(message.id);
      if (message.ok === true && ArrayBuffer.isView(message.hash)) call.resolve(message.hash);
      else call.reject(vaultError('vault_unavailable'));
    };
    worker.onerror = (event) => {
      if (event && typeof event.preventDefault === 'function') event.preventDefault();
      stopWorker();
    };
    return worker;
  }

  function stopWorker() {
    failCalls();
    if (!worker) return;
    try {
      worker.terminate();
    } catch (_error) {
      // Already gone.
    }
    worker = null;
  }

  function runArgon2(type, options) {
    return new Promise((resolve, reject) => {
      let target;
      try {
        target = argon2Worker();
      } catch (error) {
        reject(error);
        return;
      }
      nextCall += 1;
      const id = nextCall;
      calls.set(id, { resolve, reject });
      const password = new Uint8Array(options.password);
      const salt = new Uint8Array(options.salt);
      target.postMessage({
        id,
        type,
        password,
        salt,
        memorySize: options.memorySize,
        iterations: options.iterations,
        parallelism: options.parallelism,
        hashLength: options.hashLength,
      }, [password.buffer, salt.buffer]);
    });
  }

  // The engine looks Argon2 up on self.hashwasm each time it runs. The
  // page does not load hash-wasm itself, so the worker answers instead.
  function installArgon2() {
    if (root.hashwasm && typeof root.hashwasm.argon2d === 'function') return;
    root.hashwasm = Object.freeze({
      argon2d: (options) => runArgon2('argon2d', options),
      argon2id: (options) => runArgon2('argon2id', options),
    });
  }

  // ---- Import ---------------------------------------------------------------

  // The ids of the file's entries outside its Recycle Bin.
  function idsOutsideBin(engine, db) {
    const bin = engine.recycleBin(db);
    if (!bin) return engine.entryIds(db);
    const binned = new Set(Array.from(bin.allEntries(), (entry) => engine.idOf(entry)));
    return engine.entryIds(db).filter((id) => !binned.has(id));
  }

  // Group id -> { logins, cards }: how many of each agents could use (not
  // in the Recycle Bin, not BrowserHideEntry) sit directly in the group.
  function usableByGroup(model, db) {
    const counts = new Map();
    for (const [kind, views] of [['logins', model.logins(db)], ['cards', model.cards(db)]]) {
      for (const view of views) {
        const row = counts.get(view.groupId) || { logins: 0, cards: 0 };
        row[kind] += 1;
        counts.set(view.groupId, row);
      }
    }
    return counts;
  }

  function previewOf(engine, model, db, info) {
    const usable = usableByGroup(model, db);
    return {
      version: info && info.version,
      counts: model.summarize(db),
      entryIds: idsOutsideBin(engine, db),
      groups: model.groupTree(db).map((group) => Object.assign(group, usable.get(group.id) || { logins: 0, cards: 0 })),
      rootId: engine.idOf(db.getDefaultGroup()),
    };
  }

  /**
   * Opens a .kdbx file's bytes with options { password, keyFile (bytes) }.
   * Returns { ok: true, preview: { version, counts, entryIds, groups
   * ([{ id, name, depth, parentId, entries, logins, cards }]), rootId } }
   * and keeps the database for takeTransfer, or a failure. The caller's
   * key file bytes are not changed; the engine works on a copy.
   */
  async function openDatabase(fileBytes, options) {
    discard();
    const ticket = generation;
    const opts = options || {};
    try {
      if (!fileBytes || typeof fileBytes.byteLength !== 'number') return failure('invalid_request', 'file');
      if (fileBytes.byteLength > MAX_FILE_BYTES) return failure('vault_import_unsupported', 'too_large');
      const { engine, model } = await ensureLoaded();
      const opened = await engine.openFile(fileBytes, {
        password: typeof opts.password === 'string' ? opts.password : null,
        keyFile: opts.keyFile || null,
      });
      if (ticket !== generation) return failure('invalid_request', 'file');
      pending = { db: opened.db };
      return { ok: true, preview: previewOf(engine, model, opened.db, opened.info) };
    } catch (error) {
      return withCipher(failureFrom(error), fileBytes);
    } finally {
      if (ticket === generation) stopWorker();
    }
  }

  // A cipher refusal also says which cipher (read from the header, never
  // from a message), so the page can explain how to switch from Twofish.
  function withCipher(result, fileBytes) {
    if (result.reason !== 'cipher' || !root.FsbKdbxEngine) return result;
    try {
      result.cipher = root.FsbKdbxEngine.inspectHeader(fileBytes).cipher;
    } catch (_error) {
      // The reason alone still says enough.
    }
    return result;
  }

  /** Whether an opened database waits for takeTransfer. */
  function hasPending() {
    return !!pending;
  }

  /**
   * The opened database as a transfer copy: { ok: true, transfer, key },
   * both base64, for the service worker's importVault. The database is
   * dropped here either way; open the file again to retry.
   */
  async function takeTransfer() {
    const held = pending;
    pending = null;
    if (!held) return failure('invalid_request', 'transfer');
    let key = null;
    try {
      const { engine } = await ensureLoaded();
      const copy = await engine.transferCopy(held.db);
      key = copy.key;
      const transfer = bytesToBase64(copy.bytes);
      if (transfer.length > MAX_TRANSFER_CHARS) return failure('vault_import_unsupported', 'too_large');
      return { ok: true, transfer, key: bytesToBase64(key) };
    } catch (error) {
      return failureFrom(error);
    } finally {
      if (key) key.fill(0);
    }
  }

  /** Drops an opened database and stops the worker. */
  function discard() {
    generation += 1;
    pending = null;
    stopWorker();
  }

  // ---- Export ---------------------------------------------------------------

  /** A new export password: see the file comment. */
  function generatePassphrase() {
    const random = new Uint8Array(PASSPHRASE_GROUPS * PASSPHRASE_GROUP_LENGTH);
    root.crypto.getRandomValues(random);
    const groups = [];
    for (let group = 0; group < PASSPHRASE_GROUPS; group += 1) {
      let text = '';
      for (let i = 0; i < PASSPHRASE_GROUP_LENGTH; i += 1) {
        // 256 is a multiple of 32, so every symbol is equally likely.
        text += PASSPHRASE_ALPHABET[random[group * PASSPHRASE_GROUP_LENGTH + i] & 31];
      }
      groups.push(text);
    }
    random.fill(0);
    return groups.join('-');
  }

  function pad2(number) {
    return String(number).padStart(2, '0');
  }

  /** 'FSB-vault-YYYY-MM-DD.<extension>' for date (local time). */
  function exportFileName(date, extension) {
    const when = date instanceof Date && Number.isFinite(date.getTime()) ? date : new Date();
    return 'FSB-vault-' + when.getFullYear() + '-' + pad2(when.getMonth() + 1) + '-' + pad2(when.getDate())
      + '.' + (extension === 'keyx' ? 'keyx' : 'kdbx');
  }

  /** Saves base64 bytes as a file the browser downloads. */
  function download(base64, fileName) {
    const bytes = base64ToBytes(base64);
    const blob = new root.Blob([bytes], { type: 'application/octet-stream' });
    bytes.fill(0);
    const url = root.URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = fileName;
    link.rel = 'noopener';
    link.hidden = true;
    (document.body || document.documentElement).appendChild(link);
    link.click();
    link.remove();
    // Long enough for the browser to start saving it.
    setTimeout(() => root.URL.revokeObjectURL(url), 60000);
  }

  root.fsbVaultIo = Object.freeze({
    MAX_FILE_BYTES,
    MAX_ARGON2_PARALLELISM,
    MAX_TRANSFER_CHARS,
    PASSPHRASE_BITS,
    ensureLoaded,
    openDatabase,
    hasPending,
    takeTransfer,
    discard,
    generatePassphrase,
    exportFileName,
    download,
  });
})(typeof globalThis !== 'undefined' ? globalThis : this);
