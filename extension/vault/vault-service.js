/**
 * The FSB vault, as the service worker runs it: self.fsbVault.
 *
 * The service worker is the vault's only writer. Every call goes through
 * one queue, so calls run one at a time in the order they arrive, and a
 * slow unlock or save is never interleaved with another change.
 *
 * States (status().state):
 *   none         no vault yet; the first save makes one (setup);
 *   legacy       no vault yet, but FSB's earlier vault left entries;
 *   locked       a vault, and no vault key in this browser session;
 *   blocked      locked, and too many wrong PINs: unlocking waits;
 *   unlocked     the vault key is in session storage and the file opens;
 *   unavailable  the vault cannot be read (status().storageError says why).
 *
 * Saving: the change is applied to the open database, which is saved,
 * opened again from the saved bytes and compared (the same entries and
 * groups), then stored in one IndexedDB transaction that keeps the two
 * generations before it. Only then does the open copy become the reopened
 * one, the revision go up, and { action: 'vaultChanged', rev } go out on
 * chrome.runtime.sendMessage, with no other data. A save that fails at any
 * step leaves the stored vault as it was, and the open copy is dropped, to
 * be opened again from storage on the next call.
 *
 * Reads use the open copy while its revision is still the stored one;
 * every call reads the stored revision first (from a small record, so the
 * files are read only when the open copy is behind), and a copy that is
 * behind is opened again. A save over a revision that changed meanwhile is
 * refused with vault_conflict. After the service worker restarts, the
 * vault opens again from IndexedDB with the vault key from session
 * storage. When the newest file does not open, the newest earlier
 * generation that does is used, and status() (and unlock()) report
 * vault_storage_error with recoverable: true, restoredRev and restoredAt
 * (when that file was saved), kept in the meta record through later saves
 * and restarts until acknowledgeRestore() is called, so the person learns
 * that their latest changes were lost however soon the next save comes.
 * Once acknowledged, the same fallback stays quiet through restarts, and
 * the next save drops the file that did not open. A fallback found after
 * a new file was stored is a new loss and a new notice, even when it lands
 * on the same earlier file, whether or not the person saw the first one.
 *
 * Deleting a login or card removes it for good; FSB keeps no Recycle Bin
 * copy of it. Entries in a Recycle Bin an imported database brought along
 * are never listed, filled or edited.
 *
 * Groups agents may use: every group, unless the person turned it off (on
 * import, or later on the Vault page); meta.agentDeniedGroups lists the
 * ones turned off. An entry in such a group, or in any group inside one,
 * is never listed to agents, filled or matched for an update by a typed
 * save, as if it were marked BrowserHideEntry; the Vault page still lists
 * it, marked hiddenFromAgents. The root's own setting covers only the
 * entries directly in it. A group a later import or save adds is open to
 * agents until it is turned off, unless it sits inside a group that is.
 *
 * Import (importVault): an extension page opens the person's .kdbx file
 * itself, with their password, and sends a transfer copy keyed with a
 * one-time key (FsbKdbxEngine.transferCopy), so the password never reaches
 * the service worker. A vault with no entry at all adopts the file whole
 * (its root and every group, entry, history copy, attachment and custom
 * data, the Recycle Bin included), keyed with the vault key; any other
 * vault merges it in with UUIDs kept (FsbKdbxEngine.mergeInto: the newer
 * copy of an entry wins and the older goes into its history; the file's
 * Recycle Bin is left out). The groups the person turned off are recorded
 * before the vault is saved, so a failure on the way leaves them turned
 * off. The import turns on Enable Auto-Login and Enable Saved Payment
 * Methods once, as the first saves do, when agents can use a login or a
 * card after it; importPreview says which of the two it could still turn
 * on, so the page can say so before the person presses Import.
 *
 * Export (exportVault): the PIN again (counted as an unlock try), then a
 * KeePassXC-ready copy (FsbKdbxEngine.exportCopy: Argon2d, KDBX 4.0, no
 * deletion records, no FSB_* database custom data, opened again before it
 * is returned) keyed with the person's export password and, if asked, a
 * new .keyx key file. Only those encrypted bytes, and the key file, leave
 * the service worker, and only when they fit in one port message. The
 * export counts as a backup only once the page has saved every file it
 * brought (the .keyx included, without which the file never opens): meta
 * keeps it as pendingExport, under an id only the page that made it
 * holds, until that page calls exportSaved, which records lastExportAt
 * and counts changesSinceExport from the export on.
 *
 * The first login saved turns on Enable Auto-Login (enableLogin in
 * chrome.storage.local) and the first card saved Enable Saved Payment
 * Methods (enableSavedPayments), once per vault, and so do imports and
 * conversions that bring the first of either; saves say so in turnedOn,
 * so a page can show it, and status().autoOn lists those of the two
 * still on, wherever the first save came from. Turning a setting off
 * afterwards sticks.
 *
 * An optional idle lock (off unless the person sets minutes) locks the
 * vault through chrome.alarms that long after it was last used.
 *
 * FSB's earlier vault (0.9.95 and before, read by secureConfig in
 * extension/config/secure-config.js) converts into this one, nothing lost:
 *   - unlock(pin) with no vault yet reads the earlier vault with its PIN
 *     (a wrong one counts as a wrong PIN here) and makes the vault, locked
 *     with that same PIN, or with options.newPin when one is given. An
 *     earlier vault opened by a passphrase instead needs the new PIN:
 *     unlock(passphrase, { newPin }), and vault_new_pin_required without
 *     it. setup(pin) does the same for logins saved before the earlier
 *     vault had a PIN. While the vault keeps the earlier vault's own PIN,
 *     status().legacyPinKept is true, until Change PIN sets another.
 *   - unlock(pin) of an existing vault also brings over what the earlier
 *     vault still holds when the same PIN opens it. When the vault was
 *     locked, that try counts as a try of the earlier vault's PIN in its
 *     own record (below) and is made only while that record holds no
 *     wrong try. convertLegacy(secret) does it on request, into an
 *     unlocked vault, with the earlier vault's own PIN or passphrase.
 *   - Wrong tries of the earlier vault's PIN or passphrase also count in a
 *     record of their own, which only that vault's correct secret (or
 *     erasing it) clears, so a correct PIN of this vault in between buys
 *     no more guesses at the old one.
 *   - The earlier vault settles for this vault (meta.legacySettledAt) once
 *     a conversion has run to the end, a PIN of this vault was found not
 *     to open it, it could not be read at all, setup was told to leave it
 *     waiting, or it was found to hold no entry (as on most profiles,
 *     which never had one; nothing in FSB writes its entries any more).
 *     Until then, while it holds entries that open with a PIN (or with
 *     nothing), resolveLogin's credential_not_found carries legacy: true,
 *     so a fill can offer the unlock step first, and unlock() of a vault
 *     that is already unlocked checks the PIN (counted) and converts as
 *     any unlock does: a worker stopped after making the vault and before
 *     saving the entries into it leaves it unlocked and empty for the rest
 *     of the browser session. Once it has settled, neither happens, and
 *     neither reads the earlier vault, since nothing is left, or what is
 *     left does not open with this vault's PIN, did not open at all, or
 *     could not be stored; an unlock of a locked vault still tries again,
 *     counted as above, so Change PIN, or reset and setup, buys no guess.
 *     An earlier vault that opens with a passphrase, or with a PIN other
 *     than this vault's, converts after the first try only through
 *     convertLegacy with its own secret, which the Vault page offers while
 *     status().legacy.present. That includes a passphrase vault whose
 *     conversion stopped between making the vault and saving into it.
 *   - Converted logins keep the earlier vault's host with no port, so
 *     they fill on the default port of their scheme only (site-match.js
 *     compares ports); 0.9.95 filled a host on any port. A login used on
 *     another port (a dev server, a NAS page) needs its port added.
 *   - Logins become Title = host, URL = https:// (http:// for local
 *     network names and IP addresses) + host, UserName, Password, Notes,
 *     FSB_Match=exact unless subdomains were allowed; cards keep every
 *     field, billing included, and their brand; both keep their created
 *     and modified times, and carry FSB_LegacyKey, the storage key they
 *     had. They go into the FSB group.
 *   - An entry is added unless the vault already holds an entry with the
 *     same FSB_LegacyKey and every value the conversion writes for it (in
 *     its current fields or its history): user name, password, notes,
 *     title and website for a login; number, security code, PIN, expiry,
 *     holder, billing, brand and title for a card. Values are compared as
 *     a save leaves them, since KDBX's XML turns CR LF and a lone CR into
 *     LF and keeps no control character but tab and line feed in text. So
 *     running the conversion again adds nothing twice, and an entry erased
 *     from the earlier vault is never one whose notes or billing the vault
 *     lacks.
 *   - After the vault is saved, it is read back from storage, and only the
 *     earlier entries it is seen to hold are erased; entries that did not
 *     open, or that FSB could not store, stay where they were, as does the
 *     earlier vault's PIN check while anything is left. The earlier vault's
 *     session keys are removed. Stopped at any point, a later run finishes
 *     the job.
 *   - Results report { converted: { logins, cards }, unreadable: [keys],
 *     notConverted: [keys], remaining: { logins, cards }, turnedOn }: what
 *     the vault now holds from this run, what did not open, what FSB could
 *     not store, and what the earlier vault still has. The keys name hosts
 *     and card ids, so these reports are for FSB's own pages only.
 *   - Converted logins and cards turn the settings on as the first saves do.
 *   - setup(pin) is refused with vault_exists (legacy: true) while an
 *     earlier vault with a PIN still holds entries, unless options
 *     keepLegacy is true; deleteLegacy({ confirm: true }) erases it all,
 *     unreadable entries included.
 *
 * Results are { ok: true, ... } or { ok: false, errorCode, error, ... }.
 * error is FSB's own English text, for logs; pages show their own copy for
 * errorCode. Log lines name an error's code or name, never its message.
 * Agent-facing codes (results relayed to agents carry the code and the
 * candidates, never a conversion report): vault_not_configured, vault_locked,
 * vault_unavailable, vault_storage_error, credential_not_found,
 * credential_needs_https, credential_domain_mismatch,
 * multiple_credentials (with candidates { id, title, username, group }),
 * payment_method_not_found and invalid_request. For the vault's own pages
 * also: vault_bad_pin (attemptsLeft, retryAfterMs),
 * vault_unlock_throttled (retryAfterMs), vault_exists, vault_conflict,
 * vault_new_pin_required (reason 'passphrase' or 'no_pin') and
 * vault_export_too_large.
 *
 * Secrets: resolveLogin and resolveCard return passwords, one-time codes
 * and card details so the service worker can fill them. Callers send them
 * only to the page being filled, never in a reply to an agent or a page.
 * reveal returns one password, card number or security code to FSB's
 * Vault page alone, after the PIN is typed again (counted as an unlock
 * try), so the page can show it for a few seconds. PINs reach this module
 * only from FSB's own pages.
 *
 * FSB's pages call the vault over a port named 'fsb-vault' (servePort),
 * one call per port: the page posts { op, args } once and gets the result
 * back. Only two senders are served: the side panel (no tab, at
 * ui/sidepanel.html) and the Vault page (a top frame of a tab, at
 * ui/control_panel.html). Every other sender (a content script, a page a
 * website embeds, another extension page) gets untrusted_sender. The side
 * panel may read the status, unlock, set up and lock; everything else is
 * for the Vault page. Over the port, a conversion report's unreadable and
 * notConverted lists become counts, so no storage key leaves the service
 * worker.
 *
 * createVaultService(options) makes an instance; options replace what it
 * uses, for tests: store (FsbVaultStore.createStore), chrome (storage,
 * runtime, alarms), kdf (FsbVaultKeys.kdfPolicy overrides, for a cheap
 * Argon2), now (a clock in ms), legacy (the earlier vault's reader, in
 * place of self.secureConfig), legacySummary, listenForAlarms (false to
 * leave chrome.alarms.onAlarm alone), exportIterations (a fixed Argon2
 * iteration count for exports, in place of timing one), maxExportReplyChars
 * (a smaller cap on an export reply), and engine, model, keys and
 * siteMatch.
 *
 * Loads in the service worker only, after the vault's libraries and
 * extension/vault/{site-match,totp,vault-model,kdbx-engine,vault-store,
 * vault-keys}.js; reads the earlier vault through self.secureConfig
 * (config/secure-config.js). Sets self.FsbVaultService and self.fsbVault.
 */
(function initFsbVaultService(root) {
  'use strict';

  const STATE = Object.freeze({
    NONE: 'none',
    LEGACY: 'legacy',
    LOCKED: 'locked',
    BLOCKED: 'blocked',
    UNLOCKED: 'unlocked',
    UNAVAILABLE: 'unavailable',
  });

  const VAULT_CHANGED = 'vaultChanged';
  const IDLE_LOCK_ALARM = 'fsb-vault-idle-lock';
  const MAX_IDLE_LOCK_MINUTES = 24 * 60;

  // Settings in chrome.storage.local the first saves turn on.
  const AUTO_ON = Object.freeze({ LOGIN: 'enableLogin', PAYMENTS: 'enableSavedPayments' });

  // What callers may set on a login or card; anything else is ignored.
  const LOGIN_INPUT = Object.freeze(['title', 'username', 'password', 'url', 'notes', 'otp', 'allowSubdomains', 'fields']);
  const CARD_INPUT = Object.freeze([
    'nickname', 'cardholderName', 'cardNumber', 'expiryMonth', 'expiryYear', 'cvv', 'pin',
    'billingName', 'addressLine1', 'addressLine2', 'city', 'stateRegion', 'postalCode', 'country',
  ]);

  // The earlier vault's passphrases, as its reader takes them.
  const MAX_LEGACY_PASSPHRASE_LENGTH = 1024;

  // A saved website as the Vault page lists it, at most this long.
  const MAX_PAGE_SITE_LENGTH = 512;

  // The longest export password taken, in characters.
  const MAX_EXPORT_PASSWORD_LENGTH = 1024;

  // The most entry or group ids an import preview asks about.
  const MAX_PREVIEW_IDS = 200000;

  // The longest export reply, in characters of base64: Chrome caps a port
  // message at 64 MiB of JSON, and the rest of the reply needs a little
  // room. A larger vault is refused with vault_export_too_large rather than
  // lost on the way to the page.
  const MAX_EXPORT_REPLY_CHARS = 64 * 1024 * 1024 - 64 * 1024;

  // What reveal may show, by kind of entry. A login's 'field' is one of
  // its secret more fields, named by reveal's name.
  const REVEALABLE = Object.freeze({
    login: Object.freeze(['password', 'field']),
    card: Object.freeze(['cardNumber', 'cvv']),
  });

  // Error properties a failure result carries over.
  const ERROR_DETAILS = Object.freeze([
    'reason', 'recoverable', 'restoredRev', 'restoredAt', 'retryAfterMs', 'attemptsLeft',
    'legacy', 'host', 'candidates',
  ]);

  // ---- Errors and results -------------------------------------------------

  // Recognised by FsbKdbxEngine.isVaultError: name FsbVaultError and a code.
  function vaultError(code, message, extra) {
    const error = new Error(message);
    error.name = 'FsbVaultError';
    error.code = code;
    if (extra) Object.assign(error, extra);
    return error;
  }

  function isVaultError(error) {
    return !!error && error.name === 'FsbVaultError' && typeof error.code === 'string';
  }

  function invalid(message, field) {
    return vaultError('invalid_request', message, { reason: field });
  }

  function ok(fields) {
    return Object.assign({ ok: true }, fields || {});
  }

  function fail(code, message, extra) {
    const result = { ok: false, errorCode: code, error: message };
    for (const key of ERROR_DETAILS) {
      if (extra && extra[key] !== undefined) result[key] = extra[key];
    }
    return result;
  }

  // What a log line may say about an error: its code (and reason) or its
  // name, never its message, which could carry text from a decrypted file.
  function errorLabel(error) {
    if (error && typeof error.code === 'string') return error.code + (error.reason ? '/' + error.reason : '');
    return (error && typeof error.name === 'string' && error.name) || typeof error;
  }

  function failureFrom(error) {
    if (isVaultError(error)) return fail(error.code, error.message, error);
    console.warn('[FSB vault] unexpected error:', errorLabel(error));
    return fail('vault_unavailable', 'The vault could not do that');
  }

  function hasOwn(object, key) {
    return !!object && Object.prototype.hasOwnProperty.call(object, key);
  }

  // The allowed keys of input that are set (null counts as not set).
  function pick(input, keys) {
    const picked = {};
    if (!input || typeof input !== 'object') return picked;
    for (const key of keys) {
      if (hasOwn(input, key) && input[key] !== undefined && input[key] !== null) picked[key] = input[key];
    }
    return picked;
  }

  function noop() {}

  // A random id for one export: 16 bytes as 32 lowercase hex characters.
  function newExportId() {
    const bytes = new Uint8Array(16);
    root.crypto.getRandomValues(bytes);
    return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
  }

  // ---- Base64, for the bytes pages send and receive ---------------------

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

  // Bytes from base64 text a page sent: at most maxBytes of them, else
  // invalid_request with reason field.
  function bytesFromBase64(text, maxBytes, field) {
    if (typeof text !== 'string' || text.length === 0 || text.length > Math.ceil(maxBytes / 3) * 4) {
      throw invalid('Expected the bytes as base64', field);
    }
    let binary;
    try {
      binary = root.atob(text);
    } catch (_error) {
      throw invalid('Expected the bytes as base64', field);
    }
    if (binary.length > maxBytes) throw invalid('Expected the bytes as base64', field);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
    return bytes;
  }

  // ---- Groups agents may use ----------------------------------------------

  const GROUP_ID = /^[0-9a-f]{32}$/;

  function maxDeniedGroups() {
    const storeApi = root.FsbVaultStore;
    return (storeApi && storeApi.MAX_AGENT_DENIED_GROUPS) || 10000;
  }

  /**
   * The person's choices for groups, [{ id, agents }], checked: ids of 32
   * hex characters and agents true or false. Anything else is
   * invalid_request with reason 'groups'.
   */
  function groupChoicesOf(value) {
    if (value === undefined || value === null) return [];
    if (!Array.isArray(value) || value.length > maxDeniedGroups()) throw invalid('Expected a list of groups', 'groups');
    return value.map((choice) => {
      const id = choice && typeof choice.id === 'string' ? choice.id.toLowerCase() : '';
      if (!GROUP_ID.test(id) || typeof choice.agents !== 'boolean') throw invalid('Expected a list of groups', 'groups');
      return { id, agents: choice.agents };
    });
  }

  /**
   * A list of entry or group ids a page sent, checked: at most max of
   * them, each 32 hex characters (lowercased).
   */
  function idListOf(value, field, max) {
    if (value === undefined || value === null) return [];
    if (!Array.isArray(value) || value.length > max) throw invalid('Expected a list of ids', field);
    return value.map((item) => {
      const id = typeof item === 'string' ? item.toLowerCase() : '';
      if (!GROUP_ID.test(id)) throw invalid('Expected a list of ids', field);
      return id;
    });
  }

  /**
   * denied (a list of group ids) with choices applied, each id passed
   * through rename first. Refused with invalid_request (reason 'groups')
   * when the list would grow past what meta keeps, since dropping an id
   * would open a group the person turned off.
   */
  function withChoices(denied, choices, rename) {
    const next = new Set(denied);
    for (const choice of choices) {
      const id = rename ? rename(choice.id) : choice.id;
      if (choice.agents) next.delete(id);
      else next.add(id);
    }
    if (next.size > maxDeniedGroups()) throw invalid('Too many groups are turned off', 'groups');
    return Array.from(next);
  }

  // ---- The service --------------------------------------------------------

  function createVaultService(options) {
    const opts = options || {};
    const now = typeof opts.now === 'function' ? opts.now : () => Date.now();
    const optsIterations = opts.exportIterations;
    const maxExportReplyChars = Number.isInteger(opts.maxExportReplyChars) && opts.maxExportReplyChars > 0
      ? opts.maxExportReplyChars
      : MAX_EXPORT_REPLY_CHARS;
    let storeInstance = opts.store || null;
    let policy = null;
    let cache = null; // { db, rev, vaultKey, restored, damagedRevs }
    let idleMinutes = null;
    let tail = Promise.resolve();

    function need(value, name) {
      if (!value) throw vaultError('vault_unavailable', 'The vault did not load (' + name + ')');
      return value;
    }

    const engine = () => need(opts.engine || root.FsbKdbxEngine, 'FsbKdbxEngine');
    const model = () => need(opts.model || root.FsbVaultModel, 'FsbVaultModel');
    const keys = () => need(opts.keys || root.FsbVaultKeys, 'FsbVaultKeys');
    const siteMatch = () => need(opts.siteMatch || root.FsbVaultSiteMatch, 'FsbVaultSiteMatch');

    function store() {
      if (!storeInstance) {
        const storeApi = need(root.FsbVaultStore, 'FsbVaultStore');
        storeInstance = storeApi.createStore(storeApi.createIndexedDbBackend());
      }
      return storeInstance;
    }

    function kdfPolicy() {
      if (!policy) policy = keys().kdfPolicy(opts.kdf);
      return policy;
    }

    function chromeApi() {
      return opts.chrome || root.chrome || null;
    }

    function session() {
      const api = chromeApi();
      const area = api && api.storage && api.storage.session;
      return need(area, 'chrome.storage.session');
    }

    function localSettings() {
      const api = chromeApi();
      return (api && api.storage && api.storage.local) || null;
    }

    function alarmsApi() {
      const api = chromeApi();
      return (api && api.alarms) || null;
    }

    // One call at a time, in order; a failed call never stops the next.
    function operation(task) {
      const run = tail.then(() => task());
      tail = run.then(noop, noop);
      return run.then((result) => result, failureFrom);
    }

    // ---- Broadcast, idle lock -------------------------------------------

    function broadcast(rev) {
      const api = chromeApi();
      const runtime = api && api.runtime;
      if (!runtime || typeof runtime.sendMessage !== 'function') return;
      try {
        const sent = runtime.sendMessage({ action: VAULT_CHANGED, rev: typeof rev === 'number' ? rev : 0 });
        if (sent && typeof sent.catch === 'function') sent.catch(noop);
      } catch (_error) {
        // No page is listening.
      }
    }

    async function idleLockMinutes() {
      if (idleMinutes === null) idleMinutes = (await store().readMeta()).idleLockMinutes;
      return idleMinutes;
    }

    async function callAlarms(method, ...args) {
      const alarms = alarmsApi();
      if (!alarms || typeof alarms[method] !== 'function') return;
      try {
        await alarms[method](...args);
      } catch (error) {
        console.warn('[FSB vault] alarm ' + method + ' failed:', errorLabel(error));
      }
    }

    // Moves the idle lock back to its full length after the vault is used.
    async function noteActivity() {
      try {
        const minutes = await idleLockMinutes();
        if (minutes > 0) await callAlarms('create', IDLE_LOCK_ALARM, { delayInMinutes: minutes });
      } catch (error) {
        console.warn('[FSB vault] idle lock not scheduled:', errorLabel(error));
      }
    }

    function clearIdleAlarm() {
      return callAlarms('clear', IDLE_LOCK_ALARM);
    }

    // ---- Earlier vault ----------------------------------------------------

    // The earlier vault's reader, or null when it did not load.
    function legacyReaderOrNull() {
      const reader = opts.legacy || root.secureConfig;
      return reader && typeof reader === 'object' ? reader : null;
    }

    function legacyReader() {
      const reader = legacyReaderOrNull();
      if (!reader || typeof reader.readLegacyVault !== 'function' || typeof reader.purgeLegacyVault !== 'function') {
        throw vaultError('vault_unavailable', 'The vault did not load (secureConfig)');
      }
      return reader;
    }

    function defaultLegacySummary() {
      const reader = legacyReaderOrNull();
      return reader && typeof reader.getLegacyVaultSummary === 'function' ? reader.getLegacyVaultSummary() : null;
    }

    function count(value) {
      const number = Number(value);
      return Number.isFinite(number) && number > 0 ? Math.floor(number) : 0;
    }

    /**
     * What FSB's earlier vault left: { present, pinProtected, pinLength,
     * passphrase, logins, cards } or null. passphrase: it opens with text,
     * not a PIN.
     */
    async function legacySummary() {
      try {
        const summary = await (opts.legacySummary || defaultLegacySummary)();
        if (!summary || typeof summary !== 'object') return null;
        const pinProtected = summary.pinProtected === true;
        const pinLength = count(summary.pinLength) || null;
        return {
          present: summary.present === true,
          pinProtected,
          pinLength,
          passphrase: pinProtected && (summary.passphrase === true || !pinLength),
          logins: count(summary.logins),
          cards: count(summary.cards),
        };
      } catch (_error) {
        return null;
      }
    }

    /**
     * The earlier vault's summary while it may still bring entries over
     * with this vault's PIN: it holds entries that open with a PIN (or
     * with nothing), and it has not settled for this vault (see the file
     * comment). Otherwise null, also when the store cannot say. Reads the
     * small meta record first, so a settled vault costs no read of the
     * earlier one; an earlier vault found to hold nothing settles here.
     */
    async function legacyWaitingForPin() {
      try {
        if ((await store().readMeta()).legacySettledAt) return null;
      } catch (error) {
        console.warn('[FSB vault] the conversion state was not read:', errorLabel(error));
        return null;
      }
      const legacy = await legacySummary();
      if (legacy && !legacy.present) await noteLegacySettled();
      return legacy && legacy.present && !legacy.passphrase ? legacy : null;
    }

    // Records that the earlier vault settled for this vault. Failing to
    // record it only means fills keep offering the unlock step.
    async function noteLegacySettled() {
      try {
        await store().updateMeta((meta) => {
          meta.legacySettledAt = now() || 1;
          return meta;
        });
      } catch (error) {
        console.warn('[FSB vault] the conversion was not noted:', errorLabel(error));
      }
    }

    async function missingVault() {
      const legacy = await legacySummary();
      if (legacy && legacy.present) {
        return vaultError('vault_locked', 'The FSB vault is locked', { legacy: true });
      }
      return vaultError('vault_not_configured', 'The FSB vault is not set up yet');
    }

    function lockedError() {
      return vaultError('vault_locked', 'The FSB vault is locked');
    }

    // ---- Opening ----------------------------------------------------------

    function dropCache() {
      if (cache && cache.vaultKey) cache.vaultKey.fill(0);
      cache = null;
    }

    function restoredInfo(open) {
      if (!open || !open.restored) return null;
      return {
        code: 'vault_storage_error',
        recoverable: true,
        restoredRev: open.restored.restoredRev,
        restoredAt: open.restored.restoredAt,
      };
    }

    // Whether kept, the notice in meta, is about the fallback restored
    // describes: the same earlier file, with the file that did not open
    // still the newest. Once a new file has replaced that one (replacedAt),
    // any fallback is a new loss, even onto the same earlier file.
    function sameFallback(kept, restored) {
      return !!kept && !!restored && !kept.replacedAt && kept.rev === restored.restoredRev;
    }

    // The notice that FSB fell back to an earlier file, or null: the one
    // kept in meta until the person has seen it, else the open copy's own
    // (when keeping it failed), unless meta records that fallback as seen.
    function restoredNotice(meta, open) {
      const kept = meta && meta.restored;
      if (kept && !kept.acknowledgedAt) {
        return { code: 'vault_storage_error', recoverable: true, restoredRev: kept.rev, restoredAt: kept.savedAt };
      }
      const fresh = restoredInfo(open);
      if (sameFallback(kept, fresh)) return null;
      return fresh;
    }

    // restoredNotice with the stored meta, or the open copy's own notice
    // when meta cannot be read.
    async function currentNotice(open) {
      try {
        return restoredNotice(await store().readMeta(), open);
      } catch (_error) {
        return restoredInfo(open);
      }
    }

    // Keeps the fallback notice in meta until acknowledgeRestore(), so the
    // next save, which drops the file that did not open, does not hide it.
    // A notice for the same fallback is left as it is, seen or not; any
    // other fallback gets a new notice, not yet seen.
    async function keepRestoreNotice(restored) {
      if (!restored) return;
      try {
        await store().updateMeta((meta) => {
          if (!sameFallback(meta.restored, restored)) {
            meta.restored = { rev: restored.restoredRev, savedAt: restored.restoredAt, detectedAt: now() };
          }
          return meta;
        });
      } catch (error) {
        console.warn('[FSB vault] the restore notice was not kept:', errorLabel(error));
      }
    }

    /**
     * Opens a stored record with the vault key: the newest file, or the
     * newest earlier generation that opens. Throws vault_storage_error
     * (recoverable: false) when none does, with reason 'bad_key' when every
     * one refused the key.
     */
    async function openRecord(record, vaultKey) {
      const generations = [{ rev: record.rev, kdbx: record.kdbx, savedAt: record.kdbxSavedAt || record.updatedAt, newest: true }]
        .concat(record.previous);
      const damagedRevs = [];
      let refusedKey = true;
      for (const generation of generations) {
        try {
          const db = await engine().loadInternal(generation.kdbx, vaultKey);
          const restored = generation.newest ? null : { restoredRev: generation.rev, restoredAt: generation.savedAt || 0 };
          if (restored) console.warn('[FSB vault] the newest vault file did not open; using the copy from revision', generation.rev);
          return { db, rev: record.rev, vaultKey, restored, damagedRevs };
        } catch (error) {
          damagedRevs.push(generation.rev);
          if (!error || error.reason !== 'bad_key') refusedKey = false;
        }
      }
      throw vaultError('vault_storage_error', 'The vault file could not be opened', {
        reason: refusedKey ? 'bad_key' : 'corrupt',
        recoverable: false,
      });
    }

    /**
     * The open vault for a stored record, using the vault key in session
     * storage; null when there is none (locked). A session key that opens
     * no generation is not this vault's: it is removed, and the vault
     * reads as locked.
     */
    async function openFromSession(record) {
      const vaultKey = await keys().loadSessionKey(session());
      if (!vaultKey) {
        dropCache();
        return null;
      }
      if (cache && cache.rev === record.rev && keys().sameBytes(cache.vaultKey, vaultKey)) {
        vaultKey.fill(0);
        return cache;
      }
      dropCache();
      try {
        cache = await openRecord(record, vaultKey);
      } catch (error) {
        vaultKey.fill(0);
        if (error && error.reason === 'bad_key') {
          await keys().clearSessionKey(session());
          return null;
        }
        throw error;
      }
      if (cache.restored) {
        await keepRestoreNotice(cache.restored);
        broadcast(cache.rev);
      }
      return cache;
    }

    // The open copy, when the stored revision is still its own and the
    // session still holds its key; null when the full record must be read.
    async function currentCache() {
      if (!cache) return null;
      const rev = await store().readRev();
      if (rev === null || rev !== cache.rev) return null;
      const vaultKey = await keys().loadSessionKey(session());
      if (!vaultKey) return null;
      const same = keys().sameBytes(cache.vaultKey, vaultKey);
      vaultKey.fill(0);
      return same ? cache : null;
    }

    /**
     * The open vault, or throws vault_not_configured or vault_locked. The
     * open copy is used only while its revision is the stored one.
     */
    async function requireOpen() {
      const current = await currentCache();
      if (current) return current;
      const record = await store().readVault();
      if (!record) {
        dropCache();
        const vaultKey = await keys().loadSessionKey(session());
        if (vaultKey) {
          vaultKey.fill(0);
          await keys().clearSessionKey(session());
        }
        throw await missingVault();
      }
      const open = await openFromSession(record);
      if (!open) throw lockedError();
      return open;
    }

    /** The open vault, or null when there is no vault (and no earlier one). */
    async function openOrNone() {
      try {
        return await requireOpen();
      } catch (error) {
        if (error && error.code === 'vault_not_configured') return null;
        throw error;
      }
    }

    // ---- Saving -----------------------------------------------------------

    // Saves the open database as the next revision; see the file comment.
    async function commit(open) {
      let rev;
      try {
        const bytes = await engine().saveInternal(open.db);
        const reloaded = await engine().verifyInternal(bytes, open.vaultKey, open.db);
        rev = await store().commitKdbx({
          expectedRev: open.rev,
          kdbx: bytes,
          now: now(),
          skipRevs: open.damagedRevs,
        });
        cache = { db: reloaded, rev, vaultKey: open.vaultKey, restored: null, damagedRevs: [] };
      } catch (error) {
        dropCache();
        throw error;
      }
      broadcast(rev);
      await noteActivity();
      return rev;
    }

    // Applies change(db) to the open vault and saves it. A change that
    // throws drops the open copy, so nothing half-applied is ever saved.
    async function mutate(open, change) {
      try {
        await change(open.db);
      } catch (error) {
        dropCache();
        throw error;
      }
      return commit(open);
    }

    // Turns a setting on the first time a save of this kind happens.
    async function turnOnOnce(setting) {
      const settings = localSettings();
      if (!settings) return false;
      try {
        const meta = await store().readMeta();
        if (meta.autoEnabled[setting]) return false;
        const stored = await settings.get(setting);
        const turnOn = !stored || stored[setting] !== true;
        if (turnOn) await settings.set({ [setting]: true });
        await store().updateMeta((next) => {
          next.autoEnabled[setting] = now();
          return next;
        });
        return turnOn;
      } catch (error) {
        console.warn('[FSB vault] could not turn on ' + setting + ':', errorLabel(error));
        return false;
      }
    }

    // ---- PIN --------------------------------------------------------------

    // The wait of two wrong-PIN counts together: the longer pause, and the
    // fewer tries left. legacyThrottle null counts for nothing.
    function waitOf(throttle, legacyThrottle) {
      const wait = keys().throttleStatus(throttle, now());
      if (!legacyThrottle) return wait;
      const legacyWait = keys().throttleStatus(legacyThrottle, now());
      return {
        retryAfterMs: Math.max(wait.retryAfterMs, legacyWait.retryAfterMs),
        attemptsLeft: Math.min(wait.attemptsLeft, legacyWait.attemptsLeft),
      };
    }

    /**
     * Runs attempt(), a PIN check that throws vault_bad_pin for a wrong
     * PIN, counted by the wrong-PIN throttle. The try is counted before the
     * check runs, so stopping the worker halfway still counts it; a correct
     * PIN clears the count, and a failure that is not a wrong PIN puts it
     * back.
     *
     * options.legacy marks a try of the PIN of FSB 0.9.95's vault. It is
     * also counted in a record of its own, which waits as the shared count
     * does and is cleared only by that vault's own correct PIN (or by
     * erasing that vault): a correct PIN of this vault clears the shared
     * count alone, so it cannot buy more guesses at the old PIN.
     */
    async function countedTry(attempt, options) {
      const legacyTry = !!(options && options.legacy === true);
      const before = await store().readThrottle();
      const legacyBefore = legacyTry ? await store().readLegacyThrottle() : null;
      const wait = waitOf(before, legacyBefore);
      if (wait.retryAfterMs > 0) {
        throw vaultError('vault_unlock_throttled', 'Too many wrong PINs. Try again later', {
          retryAfterMs: wait.retryAfterMs,
          attemptsLeft: 0,
        });
      }
      const counted = keys().afterFailure(before, now());
      const legacyCounted = legacyTry ? keys().afterFailure(legacyBefore, now()) : null;
      await store().writeThrottle(counted, legacyCounted);
      let result;
      try {
        result = await attempt();
      } catch (error) {
        if (error && error.code === 'vault_bad_pin') {
          const after = waitOf(counted, legacyCounted);
          // A wrong PIN typed anywhere (the on-page sheet, the side panel)
          // changes the count every Vault page shows: an open one reads
          // status again and shows a pause it started, at once.
          await announceCountChange();
          throw vaultError('vault_bad_pin', error.message || 'Wrong PIN', {
            attemptsLeft: after.attemptsLeft,
            retryAfterMs: after.retryAfterMs,
          });
        }
        await store().writeThrottle(before, legacyBefore);
        throw error;
      }
      await store().writeThrottle(keys().CLEAR_THROTTLE, legacyTry ? keys().CLEAR_THROTTLE : null);
      return result;
    }

    async function announceCountChange() {
      let rev = 0;
      try {
        rev = (await store().readRev()) || 0;
      } catch (_error) {
        rev = 0; // the store did not answer; the page reads status anyway
      }
      broadcast(rev);
    }

    /** The vault key for a PIN, counted by the wrong-PIN throttle. */
    function vaultKeyForPin(pin, record) {
      return countedTry(() => keys().openWrap(pin, record));
    }

    // Wrap settings for a new wrap of a stored record: kept, unless they
    // cost less than new wraps do now.
    function wrapOptions(record) {
      const current = kdfPolicy();
      return keys().needsUpgrade(record.kdf, current) ? { policy: current } : { policy: current, kdf: record.kdf };
    }

    async function rewrap(pin, vaultKey, record, wrapWith) {
      const sealed = await keys().createWrap(pin, vaultKey, wrapWith);
      const rev = await store().commitWrap({
        expectedRev: record.rev,
        kdf: sealed.kdf,
        wrap: sealed.wrap,
        pinLength: sealed.pinLength,
        now: now(),
      });
      if (cache && cache.rev === record.rev) {
        // A rewrap keeps the file under a new revision. When that file is
        // the one that did not open, the next save must still drop it.
        if (cache.damagedRevs.indexOf(record.rev) >= 0) cache.damagedRevs.push(rev);
        cache.rev = rev;
      }
      return { rev, pinLength: sealed.pinLength };
    }

    // ---- Converting the earlier vault -------------------------------------

    // A field's exact text: a string, or a protected value's text.
    function exactText(fields, name) {
      const value = fields && typeof fields.get === 'function' ? fields.get(name) : undefined;
      if (value && typeof value === 'object' && typeof value.getText === 'function') return value.getText();
      return typeof value === 'string' ? value : '';
    }

    // Entries carrying FSB_LegacyKey: key -> those entries and their
    // history copies, everywhere in the database.
    function legacyCopies(db) {
      const found = new Map();
      for (const entry of db.getDefaultGroup().allEntries()) {
        const key = siteMatch().customDataValue(entry.customData, model().CUSTOM_DATA.LEGACY_KEY);
        if (!key) continue;
        if (!found.has(key)) found.set(key, []);
        found.get(key).push(entry, ...(entry.history || []));
      }
      return found;
    }

    // The earlier entry's writers, as the conversion runs them on an entry.
    function writeLegacyLogin(entry, login) {
      model().applyLogin(entry, legacyLoginInput(login));
    }

    function writeLegacyCard(entry, card) {
      model().applyCard(entry, legacyCardInput(card));
      keepBrand(entry, card);
    }

    /**
     * What a saved vault holds for each of read's entries: storage key ->
     * (field name -> text) for the fields the conversion writes, or null
     * for an entry the model refuses. The writers fill entries of a scratch
     * database whose fields start empty, which is saved and opened again,
     * since a save changes some text (XML's line ends and the control
     * characters it does not allow); comparing with the values before the
     * save would never find an entry with a CR in its notes held, and would
     * add it again on every run. Fields a database fills in for a new entry
     * (an empty Notes, a default user name) are not the conversion's, so
     * they are not compared.
     */
    async function legacyWrites(read) {
      const scratchKey = keys().newVaultKey();
      try {
        const db = engine().createInternal(scratchKey);
        const group = db.getDefaultGroup();
        const written = [];
        const write = (storageKey, writer) => {
          const entry = db.createEntry(group);
          entry.fields.clear();
          try {
            writer(entry);
          } catch (error) {
            if (!isVaultError(error)) throw error;
            written.push({ storageKey, id: '', names: [] });
            return;
          }
          written.push({ storageKey, id: engine().idOf(entry), names: Array.from(entry.fields.keys()) });
        };
        for (const login of read.logins) write(login.storageKey, (entry) => writeLegacyLogin(entry, login));
        for (const card of read.cards) write(card.storageKey, (entry) => writeLegacyCard(entry, card));
        const saved = await engine().loadInternal(await engine().saveInternal(db), scratchKey);
        const writes = new Map();
        for (const item of written) {
          if (!item.id) {
            writes.set(item.storageKey, null);
            continue;
          }
          const entry = engine().findEntry(saved, item.id);
          // Never seen: every saved entry opens again. Better no conversion
          // than one that adds the entry again on every run.
          if (!entry) throw vaultError('vault_storage_error', 'A converted entry did not survive a save', { reason: 'verify' });
          writes.set(item.storageKey, new Map(item.names.map((name) => [name, exactText(entry.fields, name)])));
        }
        return writes;
      } finally {
        scratchKey.fill(0);
      }
    }

    // Whether copies hold the earlier entry stored under storageKey: a copy
    // carrying that key whose fields (current or in history) hold every
    // value the conversion writes for it (writes, from legacyWrites), so
    // erasing the earlier entry loses nothing.
    function holds(copies, writes, storageKey) {
      const written = writes.get(storageKey);
      if (!written) return false;
      return (copies.get(storageKey) || []).some((entry) => {
        for (const [name, text] of written) {
          if (exactText(entry.fields, name) !== text) return false;
        }
        return true;
      });
    }

    // The earlier vault kept a host with no scheme or port; it is filled
    // over https, or http for local network names and IP addresses.
    function legacyLoginInput(login) {
      const input = {
        username: login.username,
        password: login.password,
        allowSubdomains: login.allowSubdomains === true,
        legacyKey: login.storageKey,
      };
      const site = siteMatch().siteUrlFor(login.domain);
      // A host FSB cannot fill is kept by name, so nothing is lost.
      if (site) input.url = site;
      else input.title = login.domain || login.storageKey;
      if (login.notes) input.notes = login.notes;
      return input;
    }

    function legacyCardInput(card) {
      const input = { legacyKey: card.storageKey };
      for (const name of CARD_INPUT) {
        if (typeof card[name] === 'string') input[name] = card[name];
      }
      return input;
    }

    function realDate(ms) {
      return typeof ms === 'number' && Number.isFinite(ms) && ms > 0 ? new Date(ms) : null;
    }

    // The times an entry had in the earlier vault.
    function keepTimes(entry, item) {
      const created = realDate(item.createdAt);
      const modified = realDate(item.updatedAt) || created;
      if (created) entry.times.creationTime = created;
      if (modified) entry.times.lastModTime = modified;
    }

    // The brand the earlier vault recorded, when the number does not tell.
    function keepBrand(entry, card) {
      const type = model().CARD_FIELDS.TYPE;
      const label = card.cardBrand !== 'unknown' && hasOwn(model().BRAND_LABELS, card.cardBrand)
        ? model().BRAND_LABELS[card.cardBrand]
        : '';
      if (label && !exactText(entry.fields, type)) entry.fields.set(type, label);
    }

    /**
     * Adds the entries of read the database does not hold yet (writes, from
     * legacyWrites). An entry the model refuses (a card number that fails
     * its check, say) is left out and listed in notConverted; nothing else
     * is changed for it.
     */
    function addLegacyEntries(db, read, writes) {
      const copies = legacyCopies(db);
      const added = { logins: 0, cards: 0 };
      const notConverted = [];
      const add = (create) => {
        try {
          create();
          return true;
        } catch (error) {
          if (!isVaultError(error)) throw error;
          return false;
        }
      };
      for (const login of read.logins) {
        if (holds(copies, writes, login.storageKey)) continue;
        const made = add(() => keepTimes(model().createLogin(db, null, legacyLoginInput(login)), login));
        if (made) added.logins += 1;
        else notConverted.push(login.storageKey);
      }
      for (const card of read.cards) {
        if (holds(copies, writes, card.storageKey)) continue;
        const made = add(() => {
          const entry = model().createCard(db, null, legacyCardInput(card));
          keepBrand(entry, card);
          keepTimes(entry, card);
        });
        if (made) added.cards += 1;
        else notConverted.push(card.storageKey);
      }
      return { added, notConverted };
    }

    // The earlier vault's reply as entries, or throws: vault_bad_pin for
    // a wrong PIN or passphrase, invalid_request (reason 'pin' or
    // 'passphrase', as legacy says it opens) for one of the wrong shape,
    // and vault_storage_error (reason 'legacy_damaged') when it cannot be
    // read.
    function legacyEntriesOf(read, legacy) {
      if (read && read.success === true && Array.isArray(read.logins) && Array.isArray(read.cards)) return read;
      const code = read && read.errorCode;
      const passphrase = !!(legacy && legacy.passphrase);
      if (code === 'invalid_pin' && read.reason === 'format') {
        throw passphrase
          ? invalid('Enter the passphrase of the earlier FSB vault', 'passphrase')
          : invalid('Enter the PIN of the earlier FSB vault', 'pin');
      }
      if (code === 'invalid_pin') throw vaultError('vault_bad_pin', passphrase ? 'Wrong passphrase' : 'Wrong PIN');
      throw vaultError('vault_storage_error', "FSB's earlier vault could not be read", { reason: 'legacy_damaged' });
    }

    /** The earlier vault's entries, read with secret ('' for none). */
    async function readLegacy(secret, legacy) {
      return legacyEntriesOf(await legacyReader().readLegacyVault(secret), legacy);
    }

    /** The same, as a try of the earlier vault's PIN, counted (countedTry). */
    async function readLegacyCounted(secret, legacy) {
      const reader = legacyReader();
      return countedTry(async () => legacyEntriesOf(await reader.readLegacyVault(secret), legacy), { legacy: true });
    }

    // The secret the earlier vault opens with, checked before anything is
    // derived: its PIN's length, or a passphrase of 1 to 1024 characters.
    function legacySecret(secret, legacy) {
      if (!legacy.passphrase) return keys().checkUnlockPin(secret, legacy.pinLength);
      if (typeof secret !== 'string' || secret.length === 0 || secret.length > MAX_LEGACY_PASSPHRASE_LENGTH) {
        throw invalid('Enter the passphrase of the earlier FSB vault', 'passphrase');
      }
      return secret;
    }

    function newPinRequired(reason) {
      return vaultError('vault_new_pin_required', 'Choose a PIN of 6 or 8 digits for the FSB vault', { reason, legacy: true });
    }

    // options.newPin, checked, or null when none is given.
    function newPinOf(options) {
      const pin = options && options.newPin;
      return pin === undefined || pin === null || pin === '' ? null : keys().checkNewPin(pin);
    }

    // The earlier vault's entries the stored vault holds, opened again
    // from storage, so only what is on disk counts.
    async function storedLegacyCopies(vaultKey) {
      const record = await store().readVault();
      if (!record) return new Map();
      const copy = keys().copyBytes(vaultKey);
      try {
        return legacyCopies((await openRecord(record, copy)).db);
      } finally {
        copy.fill(0);
      }
    }

    function storageKeysOf(read) {
      return read.logins.map((login) => login.storageKey).concat(read.cards.map((card) => card.storageKey));
    }

    /**
     * Brings read's entries into the open vault (see the file comment),
     * saves it, erases from the earlier vault what the stored vault holds,
     * and turns on the settings the first saves do.
     */
    async function convertInto(open, read) {
      const writes = await legacyWrites(read);
      let outcome;
      try {
        outcome = addLegacyEntries(open.db, read, writes);
      } catch (error) {
        dropCache();
        throw error;
      }
      const saved = outcome.added.logins + outcome.added.cards > 0;
      if (saved) await commit(open);

      const held = await storedLegacyCopies(open.vaultKey);
      const verified = [];
      const converted = { logins: 0, cards: 0 };
      for (const login of read.logins) {
        if (!holds(held, writes, login.storageKey)) continue;
        verified.push(login.storageKey);
        converted.logins += 1;
      }
      for (const card of read.cards) {
        if (!holds(held, writes, card.storageKey)) continue;
        verified.push(card.storageKey);
        converted.cards += 1;
      }
      const reader = legacyReader();
      try {
        if (verified.length > 0) {
          await reader.purgeLegacyVault(verified);
          // Pages showing the earlier vault look again (a save told them already).
          if (!saved) broadcast(cache ? cache.rev : open.rev);
        }
        if (typeof reader.clearLegacySession === 'function') await reader.clearLegacySession();
      } catch (error) {
        // The vault holds them; a later run erases them.
        console.warn('[FSB vault] the earlier vault was not cleaned up:', errorLabel(error));
      }
      await noteLegacySettled();
      const after = await legacySummary();
      const turnedOn = [];
      if (converted.logins > 0 && await turnOnOnce(AUTO_ON.LOGIN)) turnedOn.push(AUTO_ON.LOGIN);
      if (converted.cards > 0 && await turnOnOnce(AUTO_ON.PAYMENTS)) turnedOn.push(AUTO_ON.PAYMENTS);
      const readKeys = storageKeysOf(read);
      return {
        converted,
        unreadable: Array.isArray(read.unreadableKeys) ? read.unreadableKeys.slice() : [],
        notConverted: outcome.notConverted.concat(readKeys.filter((key) =>
          verified.indexOf(key) < 0 && outcome.notConverted.indexOf(key) < 0)),
        remaining: { logins: after ? after.logins : 0, cards: after ? after.cards : 0 },
        turnedOn,
      };
    }

    // A conversion right after a vault was made for it: the vault stays
    // made and unlocked when it fails, and the result says why, so the
    // person is not asked again for a PIN that worked.
    async function convertIntoNew(open, read) {
      try {
        return await convertInto(open, read);
      } catch (error) {
        const info = failureFrom(error);
        console.warn('[FSB vault] the earlier vault was not converted:', errorLabel(error));
        return { conversionError: { code: info.errorCode, reason: info.reason } };
      }
    }

    /**
     * Makes a new, empty vault locked with pinText and unlocks it. Returns
     * the open vault.
     */
    async function createVault(pinText) {
      const vaultKey = keys().newVaultKey();
      const db = engine().createInternal(vaultKey);
      const bytes = await engine().saveInternal(db);
      const reloaded = await engine().verifyInternal(bytes, vaultKey, db);
      const sealed = await keys().createWrap(pinText, vaultKey, { policy: kdfPolicy() });
      const rev = await store().createVault({
        createdAt: now(),
        pinLength: sealed.pinLength,
        kdf: sealed.kdf,
        wrap: sealed.wrap,
        kdbx: bytes,
      });
      await keys().saveSessionKey(session(), vaultKey);
      dropCache();
      cache = { db: reloaded, rev, vaultKey, restored: null, damagedRevs: [] };
      broadcast(rev);
      await noteActivity();
      return cache;
    }

    // The result of making a vault; rev is the newest one this worker
    // saved (a conversion saves again after the vault is made).
    function createdResult(pinLength, rev, extra) {
      return ok(Object.assign({
        state: STATE.UNLOCKED,
        created: true,
        pinLength,
        rev: cache ? cache.rev : rev,
      }, extra || {}));
    }

    /**
     * With no vault yet: reads the earlier vault (PIN-protected) with
     * secret, counted as a PIN try, and makes the vault locked with the
     * same PIN, or with options.newPin (needed when it opens with a
     * passphrase), then converts.
     */
    async function convertIntoNewVault(secret, legacy, options) {
      const chosen = newPinOf(options);
      if (legacy.passphrase && !chosen) throw newPinRequired('passphrase');
      const oldSecret = legacySecret(secret, legacy);
      const vaultPin = chosen || oldSecret;
      const read = await readLegacyCounted(oldSecret, legacy);
      const open = await createVault(vaultPin);
      const rev = open.rev;
      if (!chosen) await notePinKept(true);
      return createdResult(vaultPin.length, rev, await convertIntoNew(open, read));
    }

    // Records whether the vault is locked with the earlier vault's own PIN,
    // which copies of that vault left on disk could give away. Failing to
    // record it only changes what the Vault page suggests.
    async function notePinKept(kept) {
      try {
        await store().updateMeta((meta) => {
          meta.legacyPinKeptAt = kept ? (now() || 1) : 0;
          return meta;
        });
      } catch (error) {
        console.warn('[FSB vault] the PIN note was not kept:', errorLabel(error));
      }
    }

    /**
     * Converts what the earlier vault still holds into the open vault
     * after it was unlocked with secret, if secret opens the earlier vault
     * too. Never fails the unlock: returns the report, null when secret
     * does not open the earlier vault (or was not tried), or
     * { conversionError: { code, reason } } when the conversion failed, as
     * convertIntoNew reports it. A secret that does not open it, or an
     * earlier vault that cannot be read, settles it for this vault; a
     * failure that may pass does not.
     *
     * Not counted as a try of this vault's PIN (secret has just opened
     * it). options.counted (an unlock of a locked vault, which tries again
     * whether or not the earlier vault has settled) counts it as a try of
     * the earlier vault's PIN, in that vault's own record alone, and tries
     * only while that record holds no wrong try. Otherwise Change PIN,
     * lock and unlock, or reset and setup, would each buy one more guess
     * at the old PIN, past the count convertLegacy keeps. A PIN of the
     * wrong shape for it is no guess, and leaves the record as it was.
     */
    async function convertAfterUnlock(secret, legacy, options) {
      const counted = !!(options && options.counted === true) && !!legacy.pinProtected;
      let legacyBefore = null;
      let pending = false;
      try {
        if (counted) {
          legacyBefore = await store().readLegacyThrottle();
          if (keys().throttleStatus(legacyBefore, now()).failures > 0) return null;
          // Counted before the read, so stopping the worker halfway still
          // counts it (as countedTry does).
          await store().writeThrottle(null, keys().afterFailure(legacyBefore, now()));
          pending = true;
        }
        const reader = legacyReader();
        const read = await reader.readLegacyVault(legacy.pinProtected ? secret : '');
        // Another PIN (or one of another shape) brings nothing over.
        if (read && read.success !== true && read.errorCode === 'invalid_pin') {
          if (pending && read.reason === 'format') await store().writeThrottle(null, legacyBefore);
          else if (pending) await announceCountChange();
          pending = false;
          await noteLegacySettled();
          return null;
        }
        if (pending && read && read.success === true) {
          await store().writeThrottle(null, keys().CLEAR_THROTTLE);
          pending = false;
        }
        return await convertInto(await requireOpen(), legacyEntriesOf(read, legacy));
      } catch (error) {
        if (pending) await store().writeThrottle(null, legacyBefore).catch(noop);
        const info = failureFrom(error);
        console.warn('[FSB vault] the earlier vault was not converted:', errorLabel(error));
        if (info.reason === 'legacy_damaged') await noteLegacySettled();
        return { conversionError: { code: info.errorCode, reason: info.reason } };
      }
    }

    /**
     * unlock() of a vault that is already unlocked. Nothing to check,
     * unless FSB's earlier vault may still bring entries over with this
     * vault's PIN: then the PIN is checked against this vault (counted as
     * any try) and the conversion runs as after any unlock (see the file
     * comment).
     */
    async function unlockedAlready(pin, record) {
      const result = { state: STATE.UNLOCKED, alreadyUnlocked: true, pinLength: record.pinLength };
      const legacy = await legacyWaitingForPin();
      if (!legacy) return ok(result);
      const pinText = keys().checkUnlockPin(pin, record.pinLength);
      (await vaultKeyForPin(pinText, record)).fill(0);
      return ok(Object.assign(result, await convertAfterUnlock(pinText, legacy)));
    }

    // ---- Operations -------------------------------------------------------

    async function status() {
      let record;
      let throttle;
      let legacyThrottle;
      let meta;
      try {
        record = await store().readVault();
        throttle = await store().readThrottle();
        legacyThrottle = await store().readLegacyThrottle();
        meta = await store().readMeta();
      } catch (error) {
        dropCache();
        const info = failureFrom(error);
        return ok({
          state: STATE.UNAVAILABLE,
          storageError: { code: info.errorCode, reason: info.reason, recoverable: false },
        });
      }
      // With no vault, every PIN try is one of the earlier vault's PIN,
      // which its own count also paces (countedTry).
      const wait = waitOf(throttle, record ? null : legacyThrottle);
      const legacy = await legacySummary();
      const base = {
        retryAfterMs: wait.retryAfterMs,
        attemptsLeft: wait.attemptsLeft,
        idleLockMinutes: meta.idleLockMinutes,
        legacy,
      };
      if (!record) {
        dropCache();
        return ok(Object.assign(base, {
          state: legacy && legacy.present ? STATE.LEGACY : STATE.NONE,
          pinLength: (legacy && legacy.pinLength) || null,
        }));
      }
      Object.assign(base, {
        pinLength: record.pinLength,
        rev: record.rev,
        createdAt: record.createdAt,
        updatedAt: record.updatedAt,
        lastExportAt: meta.lastExportAt,
        changesSinceExport: meta.changesSinceExport,
        legacyPinKept: meta.legacyPinKeptAt > 0,
        autoOn: await settingsStillTurnedOn(meta),
      });
      let open;
      try {
        open = await openFromSession(record);
      } catch (error) {
        const info = failureFrom(error);
        return ok(Object.assign(base, {
          state: STATE.UNAVAILABLE,
          storageError: { code: info.errorCode, reason: info.reason, recoverable: false },
        }));
      }
      const extra = open
        ? { state: STATE.UNLOCKED, counts: model().summarize(open.db) }
        : { state: wait.retryAfterMs > 0 ? STATE.BLOCKED : STATE.LOCKED };
      // An open vault takes PIN tries only for the earlier vault, when it
      // still waits behind one (convertLegacy), which its own count paces too.
      if (open && legacy && legacy.present && legacy.pinProtected) {
        const legacyWait = waitOf(throttle, legacyThrottle);
        extra.retryAfterMs = legacyWait.retryAfterMs;
        extra.attemptsLeft = legacyWait.attemptsLeft;
      }
      const restored = restoredNotice(meta, open);
      if (restored) extra.storageError = restored;
      return ok(Object.assign(base, extra));
    }

    /**
     * Makes a new vault locked with pin (6 or 8 digits) and unlocks it.
     * Logins the earlier vault saved before it had a PIN convert into it.
     * While an earlier vault with a PIN still holds entries, refused with
     * vault_exists (legacy: true), as they convert with that PIN (unlock),
     * unless options.keepLegacy is true: then they wait in the earlier
     * vault (convertLegacy). An earlier vault left with no entries is
     * erased.
     */
    async function setup(pin, options) {
      const pinText = keys().checkNewPin(pin);
      if (await store().readVault()) throw vaultError('vault_exists', 'There is already a vault');
      const legacy = await legacySummary();
      const waiting = !!legacy && legacy.present && legacy.pinProtected;
      if (waiting && !(options && options.keepLegacy === true)) {
        throw vaultError('vault_exists', "FSB's earlier vault still holds entries; unlock it to bring them over", { legacy: true });
      }
      const read = legacy && legacy.present && !legacy.pinProtected ? await readLegacy('', legacy) : null;
      const open = await createVault(pinText);
      const rev = open.rev;
      if (read) return createdResult(pinText.length, rev, await convertIntoNew(open, read));
      if (legacy && !legacy.present && legacy.pinProtected) await eraseEmptyLegacy();
      // Left waiting on purpose: it converts through convertLegacy, or an
      // unlock with a PIN that opens it too. An earlier vault that holds
      // nothing (most profiles never had one) has nothing to bring over.
      if (waiting || (legacy && !legacy.present)) await noteLegacySettled();
      return createdResult(pinText.length, rev);
    }

    // Erases an earlier vault that holds no entries: its PIN check and
    // session keys.
    async function eraseEmptyLegacy() {
      try {
        const reader = legacyReader();
        await reader.purgeLegacyVault([]);
      } catch (error) {
        console.warn('[FSB vault] the empty earlier vault was not erased:', errorLabel(error));
      }
    }

    /**
     * Unlocks the vault with pin for this browser session. With no vault
     * yet and an earlier vault with a PIN (or passphrase, with
     * options.newPin) waiting, makes the vault from it; with a vault, also
     * brings over what the earlier vault still holds when pin opens it too.
     * See the file comment.
     */
    async function unlock(pin, options) {
      const record = await store().readVault();
      if (!record) {
        const legacy = await legacySummary();
        if (legacy && legacy.present && legacy.pinProtected) return convertIntoNewVault(pin, legacy, options);
        throw vaultError('vault_not_configured', 'The FSB vault is not set up yet',
          legacy && legacy.present ? { legacy: true } : null);
      }
      const already = await openFromSession(record);
      if (already) return unlockedAlready(pin, record);

      const pinText = keys().checkUnlockPin(pin, record.pinLength);
      const vaultKey = await vaultKeyForPin(pinText, record);
      try {
        await keys().saveSessionKey(session(), vaultKey);
        dropCache();
        cache = await openRecord(record, vaultKey);
        await keepRestoreNotice(cache.restored);
      } catch (error) {
        dropCache();
        vaultKey.fill(0);
        await keys().clearSessionKey(session()).catch(noop);
        throw error;
      }
      let rev = record.rev;
      if (keys().needsUpgrade(record.kdf, kdfPolicy())) {
        try {
          rev = (await rewrap(pinText, cache.vaultKey, record, { policy: kdfPolicy() })).rev;
        } catch (error) {
          console.warn('[FSB vault] the PIN key cost was not raised:', errorLabel(error));
        }
      }
      broadcast(rev);
      await noteActivity();
      const result = { state: STATE.UNLOCKED, pinLength: record.pinLength };
      const restored = await currentNotice(cache);
      if (restored) result.storageError = restored;
      const legacy = await legacySummary();
      if (legacy && legacy.present) Object.assign(result, await convertAfterUnlock(pinText, legacy, { counted: true }));
      return ok(result);
    }

    async function lock() {
      dropCache();
      await keys().clearSessionKey(session());
      await clearIdleAlarm();
      let record;
      try {
        record = await store().readVault();
      } catch (_error) {
        record = undefined; // unknown: the store did not answer
      }
      broadcast(record ? record.rev : 0);
      // A store that cannot be read may still hold a vault.
      return ok({ state: record === null ? STATE.NONE : STATE.LOCKED });
    }

    /**
     * Clears the notice that FSB fell back to an earlier file, once the
     * person has seen it. Meta keeps that fallback as seen, so the same
     * fallback after a restart raises no notice, until the next save drops
     * the file that did not open. A fallback found after a new file was
     * stored is not the same one (see sameFallback).
     */
    async function acknowledgeRestore() {
      const fresh = restoredInfo(cache);
      await store().updateMeta((meta) => {
        if (fresh && !sameFallback(meta.restored, fresh)) {
          meta.restored = { rev: fresh.restoredRev, savedAt: fresh.restoredAt, detectedAt: now(), acknowledgedAt: 0 };
        }
        if (meta.restored && !meta.restored.acknowledgedAt) meta.restored.acknowledgedAt = now() || 1;
        return meta;
      });
      broadcast((await store().readRev()) || 0);
      return ok({ acknowledged: true });
    }

    /** Changes the PIN (the current one, counted as unlock tries do). */
    async function changePin(currentPin, newPin) {
      const record = await store().readVault();
      if (!record) throw await missingVault();
      const nextPin = keys().checkNewPin(newPin);
      const pinText = keys().checkUnlockPin(currentPin, record.pinLength);
      const vaultKey = await vaultKeyForPin(pinText, record);
      try {
        const changed = await rewrap(nextPin, vaultKey, record, wrapOptions(record));
        await keys().saveSessionKey(session(), vaultKey);
        if (nextPin !== pinText) await notePinKept(false);
        broadcast(changed.rev);
        await noteActivity();
        return ok({ state: STATE.UNLOCKED, pinLength: changed.pinLength, rev: changed.rev });
      } finally {
        vaultKey.fill(0);
      }
    }

    /**
     * Deletes the vault, the wrong-PIN count and the session key. Entries
     * FSB's earlier vault left in chrome.storage.local are not touched,
     * and while they wait behind a PIN, neither is the wrong-PIN count,
     * which also counts tries of that PIN.
     */
    async function reset() {
      dropCache();
      // What FSB filled from the vault no longer needs leaving out of its
      // tools' results (vault/secret-registry.js).
      const registry = opts.secretRegistry || root.fsbSecretRegistry;
      if (registry && typeof registry.clear === 'function') registry.clear();
      // The session key goes first: stopped halfway, the vault is locked.
      await keys().clearSessionKey(session());
      await clearIdleAlarm();
      const legacy = await legacySummary();
      const waiting = !!legacy && legacy.present && legacy.pinProtected;
      await store().deleteVault({ keepThrottle: waiting });
      broadcast(0);
      return ok({ state: legacy && legacy.present ? STATE.LEGACY : STATE.NONE });
    }

    /**
     * Converts what FSB's earlier vault holds, on request: with no vault
     * yet as unlock (or, for logins from before the earlier vault had a
     * PIN, as setup with options.newPin) does; into an unlocked vault with
     * the earlier vault's own PIN (or passphrase), counted as a PIN try.
     * vault_locked when the vault is locked.
     */
    async function convertLegacy(secret, options) {
      const legacy = await legacySummary();
      if (!legacy || !legacy.present) {
        return ok({ converted: { logins: 0, cards: 0 }, unreadable: [], notConverted: [], remaining: { logins: 0, cards: 0 }, turnedOn: [] });
      }
      if (!(await store().readVault())) {
        if (legacy.pinProtected) return convertIntoNewVault(secret, legacy, options);
        const chosen = newPinOf(options);
        if (!chosen) throw newPinRequired('no_pin');
        return setup(chosen);
      }
      const open = await requireOpen();
      const read = legacy.pinProtected
        ? await readLegacyCounted(legacySecret(secret, legacy), legacy)
        : await readLegacy('', legacy);
      return ok(await convertInto(open, read));
    }

    /**
     * Erases everything FSB's earlier vault left, entries that did not
     * open included; options.confirm must be true. Returns { removed }.
     */
    async function deleteLegacy(options) {
      if (!options || options.confirm !== true) throw invalid("Confirm erasing FSB's earlier vault", 'confirm');
      const purged = await legacyReader().purgeLegacyVault(null);
      const record = await store().readVault();
      // With no vault, the wrong-PIN count counted only the earlier one's;
      // the earlier vault's own count goes with it either way.
      await store().writeThrottle(record ? null : keys().CLEAR_THROTTLE, keys().CLEAR_THROTTLE);
      broadcast(record ? record.rev : 0);
      return ok({ removed: count(purged && purged.removed) });
    }

    // ---- Entries ----------------------------------------------------------

    /** The groups agents may not use: a Set of group ids, from meta. */
    async function deniedGroups() {
      return new Set((await store().readMeta()).agentDeniedGroups);
    }

    // Whether agents may use a view: outside the Recycle Bin (checked by
    // the callers), not BrowserHideEntry, and not in a group turned off.
    function agentMayUse(view, denied) {
      return siteMatch().isAgentVisible(view) && !model().inDeniedGroup(view, denied);
    }

    // Views of one kind outside the Recycle Bin: with includeHidden, all of
    // them (the Vault page's own reads); otherwise only those agents may
    // use, denied being the groups turned off.
    function viewsOfKind(db, kind, includeHidden, denied) {
      return model().listEntries(db).filter((view) => view.kind === kind && !view.inRecycleBin
        && (includeHidden || agentMayUse(view, denied)));
    }

    function findView(db, id, kind, includeHidden, denied) {
      const wanted = typeof id === 'string' ? id.toLowerCase() : '';
      if (!/^[0-9a-f]{32}$/.test(wanted)) return null;
      return viewsOfKind(db, kind, includeHidden, denied).find((view) => view.id === wanted) || null;
    }

    function pageExtras(view, denied) {
      return {
        hiddenFromAgents: !agentMayUse(view, denied),
        modified: view.modified,
      };
    }

    function pageLogin(view, denied) {
      return Object.assign(model().loginMetadata(view), pageExtras(view, denied), {
        exactOnly: siteMatch().isExactOnly(view.customData),
        // The saved websites as written, scheme and port included.
        sites: siteMatch().siteUrls(view.fields).map((url) => url.slice(0, MAX_PAGE_SITE_LENGTH)),
        // The more fields' names and roles, never their values.
        extraFields: model().extraFieldsOf(view).filter((field) => field.hasValue)
          .map((field) => ({ name: field.name, role: field.role, secret: field.secret })),
      });
    }

    // Whether a login input holds anything to sign in with.
    function loginHasValue(data) {
      const text = (value) => typeof value === 'string' && value.trim() !== '';
      if (text(data.username) || (typeof data.password === 'string' && data.password !== '') || text(data.otp)) return true;
      return Array.isArray(data.fields) && data.fields.some((field) => field && field.remove !== true
        && (text(field.value) || typeof field.value === 'number'));
    }

    function pageCard(view, denied) {
      return Object.assign(model().cardMetadata(view), pageExtras(view, denied));
    }

    function checkExpected(view, input) {
      if (hasOwn(input, 'expectedModified') && input.expectedModified !== view.modified) {
        throw vaultError('vault_conflict', 'This entry changed since it was opened; reload it and try again');
      }
    }

    /**
     * Logins agents may use, as { id, title, domain, domains, username,
     * hasOneTimeCode, group }. With forVaultPage, entries hidden from
     * agents too, each with hiddenFromAgents (BrowserHideEntry, or a group
     * turned off), exactOnly and modified; for the Vault page only. No
     * vault: an empty list.
     */
    async function listLogins(options) {
      const open = await openOrNone();
      if (!open) return ok({ logins: [], state: STATE.NONE });
      const forPage = !!(options && options.forVaultPage);
      const denied = await deniedGroups();
      const logins = viewsOfKind(open.db, model().KIND.LOGIN, forPage, denied)
        .map((view) => (forPage ? pageLogin(view, denied) : model().loginMetadata(view)));
      await noteActivity();
      return ok({ logins });
    }

    /** Cards, as listLogins does logins: FsbVaultModel.cardMetadata. */
    async function listCards(options) {
      const open = await openOrNone();
      if (!open) return ok({ cards: [], state: STATE.NONE });
      const forPage = !!(options && options.forVaultPage);
      const denied = await deniedGroups();
      const cards = viewsOfKind(open.db, model().KIND.CARD, forPage, denied)
        .map((view) => (forPage ? pageCard(view, denied) : model().cardMetadata(view)));
      await noteActivity();
      return ok(options?.forApproval ? { cards, revision: cardApprovalRevision(open) } : { cards });
    }

    // A login agents may use (outside the Recycle Bin, not
    // BrowserHideEntry, not in a group turned off) saved for exactly this
    // site with this user name, or null. A hidden one is never updated: it
    // would still never fill.
    function sameLogin(db, site, username, denied) {
      const name = String(username || '').trim();
      if (!name) return null;
      return viewsOfKind(db, model().KIND.LOGIN, false, denied).find((view) => {
        if (model().fieldText(view.fields, 'UserName') !== name) return false;
        return siteMatch().siteUrls(view.fields).some((url) => siteMatch().siteUrlFor(url) === site);
      }) || null;
    }

    /**
     * Saves a login for the site of origin (a page URL or origin), from
     * input { username, password, title, otp, notes, allowSubdomains,
     * fields (FsbVaultModel's more fields) }. It needs something to sign
     * in with: a user name, password, one-time-code key or more field
     * (reason 'empty' otherwise); a PIN-only login is one. A
     * new login fills its own host only unless allowSubdomains is true. A
     * login agents may use, already saved for this site and user name, is
     * updated instead (its old values go to history), and keeps how it
     * matches unless allowSubdomains is true. One agents may not use
     * (BrowserHideEntry, or in a group turned off) is left as it is, and a
     * new login is saved beside it.
     * Returns { id, created, updated, login (metadata), turnedOn }.
     */
    async function saveLogin(origin, input) {
      const data = pick(input, LOGIN_INPUT);
      const site = siteMatch().siteUrlFor(typeof origin === 'string' ? origin : '');
      if (!site) throw invalid('An http or https website is required', 'url');
      if (!loginHasValue(data)) throw invalid('Enter a password or another field', 'empty');
      data.url = site;
      const open = await requireOpen();
      const existing = sameLogin(open.db, site, data.username, await deniedGroups());
      let id = existing ? existing.id : '';
      await mutate(open, (db) => {
        if (existing) {
          const change = pick(data, ['password', 'title', 'otp', 'notes', 'fields']);
          if (data.allowSubdomains === true) change.allowSubdomains = true;
          engine().pushHistory(db, existing.entry);
          model().applyLogin(existing.entry, change);
        } else {
          id = engine().idOf(model().createLogin(db, null, data));
        }
      });
      const view = findView(cache.db, id, model().KIND.LOGIN, true);
      const turnedOn = (await turnOnOnce(AUTO_ON.LOGIN)) ? [AUTO_ON.LOGIN] : [];
      return ok({
        id,
        created: !existing,
        updated: !!existing,
        login: view ? model().loginMetadata(view) : null,
        turnedOn,
      });
    }

    /**
     * Edits a login: { title, username, password, url, notes, otp ('' to
     * remove), allowSubdomains, fields (changes to its more fields, see
     * FsbVaultModel.applyLogin), expectedModified }. Its old values go to
     * history. expectedModified, when given, must still be the login's
     * modified time (vault_conflict otherwise).
     */
    async function updateLogin(id, input, fillSite) {
      const open = await requireOpen();
      const view = findView(open.db, id, model().KIND.LOGIN, true);
      if (!view) throw vaultError('credential_not_found', 'No saved login has that id');
      // A sheet can outlive an edit to the entry or its eligibility for this
      // site. Check again inside the same serialized operation as the save.
      if (fillSite !== undefined) {
        const match = siteMatch().resolveLogin(viewsOfKind(open.db, model().KIND.LOGIN, false, await deniedGroups()),
          fillSite, { id: view.id, requireUnique: true });
        if (!match.ok) return fail(match.code, match.message);
      }
      checkExpected(view, input);
      const data = pick(input, LOGIN_INPUT);
      await mutate(open, (db) => {
        engine().pushHistory(db, view.entry);
        model().applyLogin(view.entry, data);
      });
      const saved = findView(cache.db, view.id, model().KIND.LOGIN, true);
      return ok({ id: view.id, login: saved ? model().loginMetadata(saved) : null });
    }

    // Removes an entry for good: FSB's vault keeps no Recycle Bin copy of
    // a login or card the person deleted.
    async function deleteEntry(id, kind, notFoundCode, notFoundMessage) {
      const open = await requireOpen();
      const view = findView(open.db, id, kind, true);
      if (!view) throw vaultError(notFoundCode, notFoundMessage);
      await mutate(open, (db) => {
        db.move(view.entry, null);
      });
      return ok({ id: view.id, deleted: true });
    }

    function deleteLogin(id) {
      return deleteEntry(id, model().KIND.LOGIN, 'credential_not_found', 'No saved login has that id');
    }

    /**
     * Saves a new card from input, with the names FSB's earlier vault used
     * (FsbVaultModel.applyCard). Returns { id, card (metadata), turnedOn }.
     */
    async function saveCard(input) {
      const data = pick(input, CARD_INPUT);
      const open = await requireOpen();
      let id = '';
      await mutate(open, (db) => {
        id = engine().idOf(model().createCard(db, null, data));
      });
      const view = findView(cache.db, id, model().KIND.CARD, true);
      const turnedOn = (await turnOnOnce(AUTO_ON.PAYMENTS)) ? [AUTO_ON.PAYMENTS] : [];
      return ok({ id, card: view ? model().cardMetadata(view) : null, turnedOn });
    }

    /** Edits a card, as updateLogin does a login. */
    async function updateCard(id, input) {
      const open = await requireOpen();
      const view = findView(open.db, id, model().KIND.CARD, true);
      if (!view) throw vaultError('payment_method_not_found', 'No saved card has that id');
      checkExpected(view, input);
      const data = pick(input, CARD_INPUT);
      await mutate(open, (db) => {
        engine().pushHistory(db, view.entry);
        model().applyCard(view.entry, data);
      });
      const saved = findView(cache.db, view.id, model().KIND.CARD, true);
      return ok({ id: view.id, card: saved ? model().cardMetadata(saved) : null });
    }

    function deleteCard(id) {
      return deleteEntry(id, model().KIND.CARD, 'payment_method_not_found', 'No saved card has that id');
    }

    /**
     * The login to fill on the page at url: options.itemId picks one (it
     * must still match the page), options.requireUnique refuses a choice
     * between several equally good matches. options.time (ms) is for
     * tests. Returns { login: { id, title, username, password,
     * oneTimeCode, skipAutoSubmit, fields: [{ name, role, secret, value }]
     * }, tier }. Secrets: see the file comment.
     */
    async function resolveLogin(url, options) {
      const opts = options || {};
      const open = await requireOpen();
      const denied = await deniedGroups();
      const result = siteMatch().resolveLogin(viewsOfKind(open.db, model().KIND.LOGIN, false, denied), url, {
        id: typeof opts.itemId === 'string' ? opts.itemId.toLowerCase() : opts.itemId,
        requireUnique: opts.requireUnique === true,
      });
      if (!result.ok) {
        const details = Object.assign({}, result);
        // Logins still in FSB's earlier vault may not be in this one yet;
        // a fill can offer the unlock step that brings them over.
        if (result.code === 'credential_not_found' && await legacyWaitingForPin()) details.legacy = true;
        return fail(result.code, result.message, details);
      }
      const view = result.entry;
      const secrets = model().loginFill(view);
      const code = await model().oneTimeCode(view, opts.time === undefined ? undefined : { time: opts.time });
      await noteActivity();
      return ok({
        login: {
          id: view.id,
          title: model().fieldText(view.fields, 'Title'),
          username: secrets.username,
          password: secrets.password,
          oneTimeCode: code || null,
          skipAutoSubmit: model().skipsAutoSubmit(view),
          fields: secrets.fields,
        },
        tier: result.tier,
      });
    }

    // A reset or restore can reuse a revision number. Bind approvals to this
    // opened copy as well. Only the fill worker receives this value.
    function cardApprovalRevision(open) {
      if (!open.approvalInstanceId) open.approvalInstanceId = root.crypto.randomUUID();
      return open.rev + '/' + open.approvalInstanceId;
    }

    async function agentCard(id) {
      const open = await requireOpen();
      const view = findView(open.db, id, model().KIND.CARD, false, await deniedGroups());
      if (!view) throw vaultError('payment_method_not_found', 'No saved card has that id');
      return { open, view };
    }

    /** What a person approving a fill sees of a card: its metadata. */
    async function describeCard(id) {
      const { open, view } = await agentCard(id);
      return ok({ card: model().cardMetadata(view), revision: cardApprovalRevision(open) });
    }

    /**
     * A card to fill: { card (metadata), details (what
     * extension/content/actions.js fillPaymentFields takes) }. Secrets: see
     * the file comment. Only after the person approved the fill.
     */
    async function resolveCard(id, revision) {
      const { open, view } = await agentCard(id);
      if (revision !== cardApprovalRevision(open)) {
        throw vaultError('payment_not_approved', 'The vault changed after this card was shown. Start a fresh card fill to approve the current details', { reason: 'vault_changed' });
      }
      await noteActivity();
      return ok({ card: model().cardMetadata(view), details: model().cardDetails(view) });
    }

    // ---- The Vault page's own reads ---------------------------------------

    function pageView(db, id, kind) {
      const view = findView(db, id, kind, true);
      if (view) return view;
      throw kind === model().KIND.CARD
        ? vaultError('payment_method_not_found', 'No saved card has that id')
        : vaultError('credential_not_found', 'No saved login has that id');
    }

    /**
     * A login's values for the Vault page's edit form: { id, modified,
     * login: FsbVaultModel.loginForm }. No password or one-time-code key.
     */
    async function loginForEdit(id) {
      const open = await requireOpen();
      const view = pageView(open.db, id, model().KIND.LOGIN);
      return ok({ id: view.id, modified: view.modified, login: model().loginForm(view) });
    }

    /**
     * A card's values for the Vault page's edit form: { id, modified, card:
     * FsbVaultModel.cardForm }. No number, security code or PIN.
     */
    async function cardForEdit(id) {
      const open = await requireOpen();
      const view = pageView(open.db, id, model().KIND.CARD);
      return ok({ id: view.id, modified: view.modified, card: model().cardForm(view) });
    }

    /**
     * One saved secret for the Vault page to show: a login's 'password' or
     * secret more field ('field', with its name), or a card's 'cardNumber'
     * or 'cvv'. The vault must be unlocked, and pin must be its PIN,
     * checked and counted as an unlock try is, so showing secrets is no way
     * around the wrong-PIN pauses. Returns { id, field, value } (and name
     * for a more field). Secrets: for FSB's Vault page only.
     */
    async function reveal(id, kind, field, pin, name) {
      const shown = hasOwn(REVEALABLE, kind) ? REVEALABLE[kind] : null;
      if (!shown || shown.indexOf(field) < 0) {
        throw invalid('FSB shows only a password, a secret field, a card number or a security code', 'field');
      }
      const open = await requireOpen();
      const view = pageView(open.db, id, kind === 'card' ? model().KIND.CARD : model().KIND.LOGIN);
      // Which more field, before the PIN is checked: an unknown one is no
      // unlock try.
      const extra = field === 'field' ? model().extraFieldValue(view, typeof name === 'string' ? name : '') : null;
      if (field === 'field' && extra === null) throw invalid('That login has no secret field by that name', 'field');
      const record = await store().readVault();
      if (!record) throw await missingVault();
      const pinText = keys().checkUnlockPin(pin, record.pinLength);
      (await vaultKeyForPin(pinText, record)).fill(0);
      await noteActivity();
      let value;
      if (field === 'field') {
        return ok({ id: view.id, field, name, value: extra });
      }
      if (kind === 'login') {
        value = model().loginSecrets(view).password;
      } else {
        const details = model().cardDetails(view);
        value = field === 'cvv' ? details.cvv : details.cardNumber;
      }
      return ok({ id: view.id, field, value });
    }

    // ---- Import, export and the groups agents may use --------------------

    /**
     * The groups of the vault for the Vault page, outside the Recycle Bin,
     * root first: [{ id, name, depth, parentId, entries, agents }], agents
     * false for a group turned off. For the Vault page only.
     */
    async function agentGroups() {
      const open = await requireOpen();
      const denied = await deniedGroups();
      const groups = model().groupTree(open.db).map((group) => Object.assign(group, { agents: !denied.has(group.id) }));
      return ok({ groups });
    }

    /**
     * Turns groups on or off for agents: choices [{ id, agents }]. Groups
     * not named keep their setting. Needs the vault unlocked.
     */
    async function setAgentGroups(choices) {
      const checked = groupChoicesOf(choices);
      await requireOpen();
      const meta = await store().updateMeta((next) => {
        next.agentDeniedGroups = withChoices(next.agentDeniedGroups, checked);
        return next;
      });
      broadcast((await store().readRev()) || 0);
      await noteActivity();
      return ok({ turnedOff: meta.agentDeniedGroups.length });
    }

    // Which of the two settings FSB's first saves turned on for this vault
    // (see turnOnOnce) and that are still on, so the Vault page can say so
    // whichever surface the first save came from.
    async function settingsStillTurnedOn(meta) {
      const settings = localSettings();
      if (!settings) return [];
      const out = [];
      try {
        for (const setting of [AUTO_ON.LOGIN, AUTO_ON.PAYMENTS]) {
          if (!meta.autoEnabled[setting]) continue;
          const stored = await settings.get(setting);
          if (stored && stored[setting] === true) out.push(setting);
        }
      } catch (error) {
        console.warn('[FSB vault] could not read the settings:', errorLabel(error));
      }
      return out;
    }

    // Which of the two settings an import could still turn on (see
    // turnOnOnce): those not turned on by FSB before for this vault, and
    // not on already. meta is null when there is no vault yet.
    async function settingsToTurnOn(meta) {
      const settings = localSettings();
      if (!settings) return [];
      const out = [];
      try {
        for (const setting of [AUTO_ON.LOGIN, AUTO_ON.PAYMENTS]) {
          if (meta && meta.autoEnabled[setting]) continue;
          const stored = await settings.get(setting);
          if (!stored || stored[setting] !== true) out.push(setting);
        }
      } catch (error) {
        console.warn('[FSB vault] could not read the settings:', errorLabel(error));
      }
      return out;
    }

    /**
     * What an import would meet, for its preview: given the file's entry
     * ids (outside its Recycle Bin, which a merge leaves out) and group
     * ids, { vaultEmpty (the import would adopt the file whole), existing
     * (how many of the entries the vault already holds), rootId (the vault
     * root, where the file's top level lands in a merge), rootEntries (the
     * entries directly in the vault root that are not in the file: in a
     * merge the file's top-level setting covers them too), denied (those
     * groups, and the vault root, that are turned off), turnsOn (the
     * settings the import turns on if agents can use a login, or a card,
     * after it), usable (the logins and cards already in the vault that
     * agents may use: { logins, cards } outside the vault root, and
     * { rootLogins, rootCards } directly in it, whose setting the file's
     * top level decides in a merge) }. With no vault yet, an empty vault's
     * answer.
     */
    async function importPreview(input) {
      const entryIds = idListOf(input && input.entryIds, 'entryIds', MAX_PREVIEW_IDS);
      const groupIds = idListOf(input && input.groupIds, 'groupIds', MAX_PREVIEW_IDS);
      const open = await openOrNone();
      const none = { logins: 0, cards: 0, rootLogins: 0, rootCards: 0 };
      if (!open) {
        return ok({ vaultEmpty: true, existing: 0, rootId: '', rootEntries: 0, denied: [], turnsOn: await settingsToTurnOn(null), usable: none });
      }
      const held = new Set(engine().entryIds(open.db));
      const denied = await deniedGroups();
      const root = open.db.getDefaultGroup();
      const rootId = engine().idOf(root);
      const inFile = new Set(entryIds);
      const asked = new Set(groupIds.concat([rootId]));
      return ok({
        vaultEmpty: held.size === 0,
        existing: entryIds.filter((id) => held.has(id)).length,
        rootId,
        rootEntries: root.entries.filter((entry) => !inFile.has(engine().idOf(entry))).length,
        denied: Array.from(asked).filter((id) => denied.has(id)),
        turnsOn: await settingsToTurnOn(await store().readMeta()),
        usable: usableHeld(open.db, rootId, denied, none),
      });
    }

    // The logins and cards a vault holds that agents may use, for
    // importPreview: those in the vault root are counted apart, whatever
    // the root's own setting, since a merge applies the file's top-level
    // choice to them.
    function usableHeld(db, rootId, denied, none) {
      const out = Object.assign({}, none);
      for (const view of model().listEntries(db)) {
        if (view.inRecycleBin || !siteMatch().isAgentVisible(view)) continue;
        const kind = view.kind === model().KIND.LOGIN ? 'logins' : (view.kind === model().KIND.CARD ? 'cards' : '');
        if (!kind) continue;
        if (view.groupId === rootId) out[kind === 'logins' ? 'rootLogins' : 'rootCards'] += 1;
        else if (!model().inDeniedGroup(view, denied)) out[kind] += 1;
      }
      return out;
    }

    // An adoption's numbers, in the shape mergeInto reports.
    function adoptionStats(db) {
      const total = engine().entryIds(db).length;
      const bin = engine().recycleBin(db);
      return {
        added: total,
        updated: 0,
        unchanged: 0,
        moved: 0,
        inRecycleBin: bin ? Array.from(bin.allEntries()).length : 0,
        skippedRecycleBin: 0,
        groupsAdded: Math.max(0, engine().groupIds(db).length - 1),
        total,
      };
    }

    /**
     * Brings in a .kdbx file an extension page opened: input { transfer
     * (the transfer copy, base64), key (its one-time key, base64), groups
     * ([{ id, agents }] for the file's groups; the file's root stands for
     * its top level) }. Adopts the file into a vault with no entry, else
     * merges it (see the file comment). Returns { adopted, added, updated,
     * unchanged, moved, inRecycleBin, skippedRecycleBin, groupsAdded,
     * total, turnedOn }. Needs the vault unlocked.
     */
    async function importVault(input) {
      const opts = input || {};
      const choices = groupChoicesOf(opts.groups);
      const bytes = bytesFromBase64(opts.transfer, engine().MAX_TRANSFER_BYTES, 'transfer');
      const key = bytesFromBase64(opts.key, engine().VAULT_KEY_BYTES, 'key');
      if (key.length !== engine().VAULT_KEY_BYTES) throw invalid('Expected the one-time key', 'key');
      let open;
      let imported;
      try {
        open = await requireOpen();
        imported = await engine().openTransfer(bytes, key);
      } finally {
        key.fill(0);
      }
      const adopt = engine().entryIds(open.db).length === 0;
      const rootId = engine().idOf(open.db.getDefaultGroup());
      const importRootId = engine().idOf(imported.getDefaultGroup());
      // In a merge, the file's top level lands in the vault's.
      const rename = (id) => (!adopt && id === importRootId ? rootId : id);
      const turnedOff = choices.filter((choice) => !choice.agents);
      // Turned off first, so a failure past this point leaves them off.
      if (turnedOff.length) {
        await store().updateMeta((meta) => {
          meta.agentDeniedGroups = withChoices(meta.agentDeniedGroups, turnedOff, rename);
          return meta;
        });
      }
      let stats;
      if (adopt) {
        stats = adoptionStats(imported);
        engine().useVaultKey(imported, open.vaultKey);
        await commit({ db: imported, rev: open.rev, vaultKey: open.vaultKey, restored: null, damagedRevs: open.damagedRevs });
      } else {
        await mutate(open, (db) => {
          stats = engine().mergeInto(db, imported, { includeRecycleBin: false });
        });
      }
      // Then exactly what the person chose. An adopted file replaces every
      // group the vault had, so only its own choices are kept.
      try {
        await store().updateMeta((meta) => {
          meta.agentDeniedGroups = withChoices(adopt ? [] : meta.agentDeniedGroups, choices, rename);
          return meta;
        });
      } catch (error) {
        console.warn('[FSB vault] the import\'s group choices were not all kept:', errorLabel(error));
      }
      const denied = await deniedGroups();
      const turnedOn = [];
      if (viewsOfKind(cache.db, model().KIND.LOGIN, false, denied).length > 0 && await turnOnOnce(AUTO_ON.LOGIN)) turnedOn.push(AUTO_ON.LOGIN);
      if (viewsOfKind(cache.db, model().KIND.CARD, false, denied).length > 0 && await turnOnOnce(AUTO_ON.PAYMENTS)) turnedOn.push(AUTO_ON.PAYMENTS);
      return ok(Object.assign({ adopted: adopt }, stats, { turnedOn }));
    }

    /**
     * A KeePassXC-ready copy of the vault for the Vault page to download:
     * input { pin (the vault's PIN, checked and counted as an unlock try),
     * password (the export's, at least
     * FsbKdbxEngine.MIN_EXPORT_PASSWORD_LENGTH characters), keyFile (true
     * for a new .keyx as well) }. Returns { file (the .kdbx, base64),
     * keyFile (the .keyx, base64, or null), entries, version, exportId },
     * or vault_export_too_large when the two would not fit in one port
     * message. Notes the export in meta as pendingExport, under exportId;
     * exportSaved records it once the page that made it has saved the
     * files. Secrets: the file is encrypted; the key file opens it with the
     * password, so both go to FSB's Vault page only.
     */
    async function exportVault(input) {
      const opts = input || {};
      const password = opts.password;
      if (typeof password !== 'string' || password.length < engine().MIN_EXPORT_PASSWORD_LENGTH
          || password.length > MAX_EXPORT_PASSWORD_LENGTH) {
        throw invalid('The export password must be at least ' + engine().MIN_EXPORT_PASSWORD_LENGTH + ' characters', 'password');
      }
      const open = await requireOpen();
      const record = await store().readVault();
      if (!record) throw await missingVault();
      const pinText = keys().checkUnlockPin(opts.pin, record.pinLength);
      (await vaultKeyForPin(pinText, record)).fill(0);
      // The open copy, which is the newest file that opens.
      const internal = await engine().saveInternal(open.db);
      const keyFile = opts.keyFile === true ? await engine().createKeyFile() : null;
      let exported;
      try {
        exported = await engine().exportCopy(internal, open.vaultKey, {
          password,
          keyFile,
          iterations: Number.isInteger(optsIterations) ? optsIterations : undefined,
        });
      } catch (error) {
        if (keyFile) keyFile.fill(0);
        throw error;
      }
      const result = {
        file: bytesToBase64(exported.bytes),
        keyFile: keyFile ? bytesToBase64(keyFile) : null,
        entries: exported.entries,
        version: exported.version,
        exportId: newExportId(),
      };
      if (keyFile) keyFile.fill(0);
      await noteActivity();
      // A reply over Chrome's cap would never reach the page.
      if (result.file.length + (result.keyFile ? result.keyFile.length : 0) > maxExportReplyChars) {
        throw vaultError('vault_export_too_large', 'The vault is too large to export in one message');
      }
      try {
        // Kept until the page has saved the files (see exportSaved). The
        // changes counted so far are in this file; later ones are not. A
        // later export replaces it, so only the newest one can be recorded.
        await store().updateMeta((meta) => {
          meta.pendingExport = { at: now() || 1, changes: meta.changesSinceExport, id: result.exportId };
          return meta;
        });
      } catch (error) {
        // The file is good; only the date of this backup will not be kept.
        console.warn('[FSB vault] the export was not noted:', errorLabel(error));
      }
      return ok(result);
    }

    /**
     * The Vault page saved every file of an export (the .kdbx, and the
     * .keyx when it made one): input { exportId, from exportVault }.
     * Records that export as the last backup when it is the one waiting;
     * an older export, replaced by one another page made since, records
     * nothing. changesSinceExport keeps only the changes made after the
     * export. Returns { recorded (false when that export is not the one
     * waiting), lastExportAt }.
     */
    async function exportSaved(input) {
      const given = input && typeof input.exportId === 'string' ? input.exportId.toLowerCase() : '';
      const exportId = /^[0-9a-f]{32}$/.test(given) ? given : '';
      const record = await store().readVault();
      if (!record) throw await missingVault();
      let recorded = false;
      const meta = await store().updateMeta((next) => {
        const pending = next.pendingExport;
        if (!pending || !exportId || pending.id !== exportId) return next;
        next.lastExportAt = pending.at;
        next.changesSinceExport = Math.max(0, next.changesSinceExport - pending.changes);
        next.pendingExport = null;
        recorded = true;
        return next;
      });
      if (recorded) broadcast(record.rev);
      return ok({ recorded, lastExportAt: meta.lastExportAt });
    }

    /** Sets the idle lock: minutes after the last use (1 to 1440), or 0 for off. */
    async function setIdleLock(minutes) {
      // A number, or the digits a <select> gives; nothing else reads as 0.
      const value = typeof minutes === 'string' && /^\d+$/.test(minutes) ? Number(minutes) : minutes;
      if (!Number.isInteger(value) || value < 0 || value > MAX_IDLE_LOCK_MINUTES) {
        throw invalid('The idle lock must be 0 (off) to ' + MAX_IDLE_LOCK_MINUTES + ' minutes', 'idleLockMinutes');
      }
      await store().updateMeta((meta) => {
        meta.idleLockMinutes = value;
        return meta;
      });
      idleMinutes = value;
      if (value === 0) {
        await clearIdleAlarm();
      } else {
        const vaultKey = await keys().loadSessionKey(session());
        if (vaultKey) {
          vaultKey.fill(0);
          await noteActivity();
        }
      }
      return ok({ idleLockMinutes: value });
    }

    async function idleLock() {
      if ((await idleLockMinutes()) === 0) return ok({ locked: false });
      const vaultKey = await keys().loadSessionKey(session());
      const wasUnlocked = !!vaultKey;
      if (vaultKey) vaultKey.fill(0);
      const result = await lock();
      return ok({ locked: wasUnlocked, state: result.state, reason: 'idle' });
    }

    /** chrome.alarms.onAlarm: locks the vault when the idle lock fires. */
    function handleAlarm(alarm) {
      if (!alarm || alarm.name !== IDLE_LOCK_ALARM) return Promise.resolve(null);
      return operation(idleLock);
    }

    const alarms = alarmsApi();
    if (opts.listenForAlarms !== false && alarms && alarms.onAlarm && typeof alarms.onAlarm.addListener === 'function') {
      alarms.onAlarm.addListener((alarm) => {
        if (alarm && alarm.name === IDLE_LOCK_ALARM) handleAlarm(alarm);
      });
    }

    const instance = {
      status: () => operation(status),
      setup: (pin, options) => operation(() => setup(pin, options)),
      unlock: (pin, options) => operation(() => unlock(pin, options)),
      lock: () => operation(lock),
      acknowledgeRestore: () => operation(acknowledgeRestore),
      changePin: (currentPin, newPin) => operation(() => changePin(currentPin, newPin)),
      reset: () => operation(reset),
      listLogins: (options) => operation(() => listLogins(options)),
      listCards: (options) => operation(() => listCards(options)),
      saveLogin: (origin, input) => operation(() => saveLogin(origin, input)),
      updateLogin: (id, input, fillSite) => operation(() => updateLogin(id, input, fillSite)),
      deleteLogin: (id) => operation(() => deleteLogin(id)),
      saveCard: (input) => operation(() => saveCard(input)),
      updateCard: (id, input) => operation(() => updateCard(id, input)),
      deleteCard: (id) => operation(() => deleteCard(id)),
      resolveLogin: (url, options) => operation(() => resolveLogin(url, options)),
      describeCard: (id) => operation(() => describeCard(id)),
      resolveCard: (id, revision) => operation(() => resolveCard(id, revision)),
      loginForEdit: (id) => operation(() => loginForEdit(id)),
      cardForEdit: (id) => operation(() => cardForEdit(id)),
      reveal: (id, kind, field, pin, name) => operation(() => reveal(id, kind, field, pin, name)),
      setIdleLock: (minutes) => operation(() => setIdleLock(minutes)),
      agentGroups: () => operation(agentGroups),
      setAgentGroups: (choices) => operation(() => setAgentGroups(choices)),
      importPreview: (input) => operation(() => importPreview(input)),
      importVault: (input) => operation(() => importVault(input)),
      exportVault: (input) => operation(() => exportVault(input)),
      exportSaved: (input) => operation(() => exportSaved(input)),
      legacySummary: () => operation(async () => ok({ legacy: await legacySummary() })),
      convertLegacy: (secret, options) => operation(() => convertLegacy(secret, options)),
      deleteLegacy: (options) => operation(() => deleteLegacy(options)),
      handleAlarm,
    };
    instance.servePort = (port) => servePagePort(port, instance, chromeApi());
    return Object.freeze(instance);
  }

  // ---- FSB's pages: the 'fsb-vault' port ----------------------------------

  const PORT_NAME = 'fsb-vault';
  const PAGES = Object.freeze({ VAULT_PAGE: 'vault_page', SIDE_PANEL: 'side_panel' });
  const PAGE_PATHS = Object.freeze({
    vault_page: '/ui/control_panel.html',
    side_panel: '/ui/sidepanel.html',
  });

  /**
   * Which of FSB's own pages a port came from, or null for any other
   * sender: 'side_panel' for ui/sidepanel.html with no tab (Chrome gives a
   * side panel none), 'vault_page' for ui/control_panel.html in the top
   * frame of a tab. Both must be this extension's own pages. A page a
   * website embeds (ui/credential-sheet.html, the offscreen host) or a
   * content script matches neither.
   */
  function pageOfSender(sender, extensionId, runtime = root.chrome?.runtime) {
    if (!sender || typeof sender !== 'object' || typeof extensionId !== 'string' || !extensionId) return null;
    if (sender.id !== extensionId) return null;
    let url;
    try {
      url = new URL(String(sender.url || ''));
    } catch (_error) {
      return null;
    }
    // Safari's page host is an installation UUID, distinct from runtime.id.
    const ownBase = runtime?.getURL ? runtime.getURL('') : 'chrome-extension://' + extensionId + '/';
    const ownOrigin = ownBase.replace(/\/$/, '');
    if (url.protocol + '//' + url.host !== ownOrigin) return null;
    if (typeof sender.origin === 'string' && sender.origin !== ownOrigin) return null;
    if (url.protocol === 'chrome-extension:' && !sender.tab && url.pathname === PAGE_PATHS.side_panel) return PAGES.SIDE_PANEL;
    if (sender.tab && sender.frameId === 0 && url.pathname === PAGE_PATHS.vault_page) return PAGES.VAULT_PAGE;
    return null;
  }

  const BOTH_PAGES = Object.freeze([PAGES.VAULT_PAGE, PAGES.SIDE_PANEL]);
  const VAULT_PAGE_ONLY = Object.freeze([PAGES.VAULT_PAGE]);

  function refusedUnconfirmed() {
    return fail('invalid_request', 'Confirm this first', { reason: 'confirm' });
  }

  // The calls a page may make, who may make them, and how each one's
  // arguments reach the service. Arguments are checked by the service.
  const PAGE_CALLS = Object.freeze({
    status: { pages: BOTH_PAGES, run: (vault) => vault.status() },
    unlock: { pages: BOTH_PAGES, run: (vault, args) => vault.unlock(args.pin, { newPin: args.newPin }) },
    setup: { pages: BOTH_PAGES, run: (vault, args) => vault.setup(args.pin, { keepLegacy: args.keepLegacy === true }) },
    lock: { pages: BOTH_PAGES, run: (vault) => vault.lock() },
    changePin: { pages: VAULT_PAGE_ONLY, run: (vault, args) => vault.changePin(args.currentPin, args.newPin) },
    reset: { pages: VAULT_PAGE_ONLY, run: (vault, args) => (args.confirm === true ? vault.reset() : refusedUnconfirmed()) },
    acknowledgeRestore: { pages: VAULT_PAGE_ONLY, run: (vault) => vault.acknowledgeRestore() },
    listLogins: { pages: VAULT_PAGE_ONLY, run: (vault) => vault.listLogins({ forVaultPage: true }) },
    listCards: { pages: VAULT_PAGE_ONLY, run: (vault) => vault.listCards({ forVaultPage: true }) },
    loginForEdit: { pages: VAULT_PAGE_ONLY, run: (vault, args) => vault.loginForEdit(args.id) },
    cardForEdit: { pages: VAULT_PAGE_ONLY, run: (vault, args) => vault.cardForEdit(args.id) },
    saveLogin: { pages: VAULT_PAGE_ONLY, run: (vault, args) => vault.saveLogin(args.site, args.login) },
    updateLogin: { pages: VAULT_PAGE_ONLY, run: (vault, args) => vault.updateLogin(args.id, args.login) },
    deleteLogin: { pages: VAULT_PAGE_ONLY, run: (vault, args) => vault.deleteLogin(args.id) },
    saveCard: { pages: VAULT_PAGE_ONLY, run: (vault, args) => vault.saveCard(args.card) },
    updateCard: { pages: VAULT_PAGE_ONLY, run: (vault, args) => vault.updateCard(args.id, args.card) },
    deleteCard: { pages: VAULT_PAGE_ONLY, run: (vault, args) => vault.deleteCard(args.id) },
    reveal: { pages: VAULT_PAGE_ONLY, run: (vault, args) => vault.reveal(args.id, args.kind, args.field, args.pin, args.name) },
    setIdleLock: { pages: VAULT_PAGE_ONLY, run: (vault, args) => vault.setIdleLock(args.minutes) },
    agentGroups: { pages: VAULT_PAGE_ONLY, run: (vault) => vault.agentGroups() },
    setAgentGroups: { pages: VAULT_PAGE_ONLY, run: (vault, args) => vault.setAgentGroups(args.groups) },
    importPreview: { pages: VAULT_PAGE_ONLY, run: (vault, args) => vault.importPreview({ entryIds: args.entryIds, groupIds: args.groupIds }) },
    importVault: { pages: VAULT_PAGE_ONLY, run: (vault, args) => vault.importVault({ transfer: args.transfer, key: args.key, groups: args.groups }) },
    exportVault: { pages: VAULT_PAGE_ONLY, run: (vault, args) => vault.exportVault({ pin: args.pin, password: args.password, keyFile: args.keyFile === true }) },
    exportSaved: { pages: VAULT_PAGE_ONLY, run: (vault, args) => vault.exportSaved({ exportId: args.exportId }) },
    legacySummary: { pages: VAULT_PAGE_ONLY, run: (vault) => vault.legacySummary() },
    convertLegacy: { pages: VAULT_PAGE_ONLY, run: (vault, args) => vault.convertLegacy(args.secret, { newPin: args.newPin }) },
    deleteLegacy: { pages: VAULT_PAGE_ONLY, run: (vault, args) => vault.deleteLegacy({ confirm: args.confirm === true }) },
  });

  // What a page receives: the result, with a conversion report's lists of
  // storage keys (they name hosts and card ids) replaced by their counts.
  function forPage(result) {
    if (!result || typeof result !== 'object') return result;
    const out = Object.assign({}, result);
    for (const name of ['unreadable', 'notConverted']) {
      if (Array.isArray(out[name])) out[name] = out[name].length;
    }
    return out;
  }

  /**
   * Serves one call on a port named 'fsb-vault' (see the file comment):
   * checks the sender, waits for { op, args }, runs it, posts the result
   * and closes the port. Nothing about the call is logged.
   */
  function servePagePort(port, vault, chromeApi) {
    if (!port || typeof port.postMessage !== 'function' || !port.onMessage) return;
    const runtime = chromeApi && chromeApi.runtime;
    const page = pageOfSender(port.sender, runtime && runtime.id, runtime);
    let settled = false;
    const finish = (reply) => {
      if (settled) return;
      settled = true;
      try {
        port.postMessage(reply);
      } catch (_error) {
        // The page went away.
      }
      try {
        port.disconnect();
      } catch (_error) {
        // Already closed.
      }
    };
    if (!page) {
      finish(fail('untrusted_sender', "Vault calls come only from FSB's own pages"));
      return;
    }
    if (port.onDisconnect && typeof port.onDisconnect.addListener === 'function') {
      port.onDisconnect.addListener(() => {
        settled = true;
      });
    }
    let started = false;
    port.onMessage.addListener((message) => {
      if (started) return;
      started = true;
      const op = message && typeof message === 'object' && typeof message.op === 'string' ? message.op : '';
      const call = hasOwn(PAGE_CALLS, op) ? PAGE_CALLS[op] : null;
      if (!call || call.pages.indexOf(page) < 0) {
        finish(fail('invalid_request', 'That is not a vault call this page can make', { reason: 'op' }));
        return;
      }
      const given = message.args;
      const args = given && typeof given === 'object' && !Array.isArray(given) ? given : {};
      Promise.resolve()
        .then(() => call.run(vault, args))
        .then((result) => finish(forPage(result)), (error) => finish(failureFrom(error)));
    });
  }

  const api = Object.freeze({
    STATE,
    VAULT_CHANGED,
    IDLE_LOCK_ALARM,
    MAX_IDLE_LOCK_MINUTES,
    AUTO_ON,
    PORT_NAME,
    PAGES,
    PAGE_CALLS: Object.freeze(Object.keys(PAGE_CALLS)),
    pageOfSender,
    createVaultService,
  });

  root.FsbVaultService = api;
  root.fsbVault = createVaultService();
})(typeof globalThis !== 'undefined' ? globalThis : self);
