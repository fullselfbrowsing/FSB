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
 * Reads use the open copy, which stays current because every write goes
 * through this queue; status() still compares it with the stored revision,
 * and a save over a revision that changed meanwhile is refused with
 * vault_conflict and opens the vault again on the next call. After the
 * service worker restarts, the vault opens again from IndexedDB with the
 * vault key from session storage. When the newest file does not open, the
 * newest earlier generation that does is used, and status() reports
 * vault_storage_error with recoverable: true, restoredRev and restoredAt
 * until the next save.
 *
 * Deleting a login or card removes it for good; FSB keeps no Recycle Bin
 * copy of it. Entries in a Recycle Bin an imported database brought along
 * are never listed, filled or edited.
 *
 * The first login saved turns on Enable Auto-Login (enableLogin in
 * chrome.storage.local) and the first card saved Enable Saved Payment
 * Methods (enableSavedPayments), once per vault; saves say so in
 * turnedOn, so a page can show it. Turning a setting off afterwards
 * sticks.
 *
 * An optional idle lock (off unless the person sets minutes) locks the
 * vault through chrome.alarms that long after it was last used.
 *
 * Results are { ok: true, ... } or { ok: false, errorCode, error, ... }.
 * Agent-facing codes: vault_not_configured, vault_locked,
 * vault_unavailable, vault_storage_error, credential_not_found,
 * credential_needs_https, credential_domain_mismatch,
 * multiple_credentials (with candidates { id, title, username, group }),
 * payment_method_not_found and invalid_request. For the vault's own pages
 * also: vault_bad_pin (attemptsLeft, retryAfterMs),
 * vault_unlock_throttled (retryAfterMs), vault_exists and vault_conflict.
 *
 * Secrets: resolveLogin and resolveCard return passwords, one-time codes
 * and card details so the service worker can fill them. Callers send them
 * only to the page being filled, never in a reply to an agent or a page.
 * PINs reach this module only from FSB's own pages.
 *
 * createVaultService(options) makes an instance; options replace what it
 * uses, for tests: store (FsbVaultStore.createStore), chrome (storage,
 * runtime, alarms), kdf (FsbVaultKeys.kdfPolicy overrides, for a cheap
 * Argon2), now (a clock in ms), legacySummary, listenForAlarms (false to
 * leave chrome.alarms.onAlarm alone), and engine, model, keys and
 * siteMatch.
 *
 * Loads in the service worker only, after the vault's libraries and
 * extension/vault/{site-match,totp,vault-model,kdbx-engine,vault-store,
 * vault-keys}.js. Sets self.FsbVaultService and self.fsbVault.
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
  const LOGIN_INPUT = Object.freeze(['title', 'username', 'password', 'url', 'notes', 'otp', 'allowSubdomains']);
  const CARD_INPUT = Object.freeze([
    'nickname', 'cardholderName', 'cardNumber', 'expiryMonth', 'expiryYear', 'cvv', 'pin',
    'billingName', 'addressLine1', 'addressLine2', 'city', 'stateRegion', 'postalCode', 'country',
  ]);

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

  function failureFrom(error) {
    if (isVaultError(error)) return fail(error.code, error.message, error);
    console.warn('[FSB vault] unexpected error:', error && error.message ? error.message : String(error));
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

  // ---- The service --------------------------------------------------------

  function createVaultService(options) {
    const opts = options || {};
    const now = typeof opts.now === 'function' ? opts.now : () => Date.now();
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
        console.warn('[FSB vault] alarm ' + method + ' failed:', error && error.message);
      }
    }

    // Moves the idle lock back to its full length after the vault is used.
    async function noteActivity() {
      try {
        const minutes = await idleLockMinutes();
        if (minutes > 0) await callAlarms('create', IDLE_LOCK_ALARM, { delayInMinutes: minutes });
      } catch (error) {
        console.warn('[FSB vault] idle lock not scheduled:', error && error.message);
      }
    }

    function clearIdleAlarm() {
      return callAlarms('clear', IDLE_LOCK_ALARM);
    }

    // ---- Earlier vault ----------------------------------------------------

    function defaultLegacySummary() {
      const reader = root.secureConfig;
      return reader && typeof reader.getLegacyVaultSummary === 'function' ? reader.getLegacyVaultSummary() : null;
    }

    function count(value) {
      const number = Number(value);
      return Number.isFinite(number) && number > 0 ? Math.floor(number) : 0;
    }

    /** What FSB's earlier vault left: { present, pinProtected, pinLength, logins, cards } or null. */
    async function legacySummary() {
      try {
        const summary = await (opts.legacySummary || defaultLegacySummary)();
        if (!summary || typeof summary !== 'object') return null;
        return {
          present: summary.present === true,
          pinProtected: summary.pinProtected === true,
          pinLength: count(summary.pinLength) || null,
          logins: count(summary.logins),
          cards: count(summary.cards),
        };
      } catch (_error) {
        return null;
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

    /**
     * Opens a stored record with the vault key: the newest file, or the
     * newest earlier generation that opens. Throws vault_storage_error
     * (recoverable: false) when none does, with reason 'bad_key' when every
     * one refused the key.
     */
    async function openRecord(record, vaultKey) {
      const generations = [{ rev: record.rev, kdbx: record.kdbx, savedAt: record.updatedAt, newest: true }]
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
      if (cache.restored) broadcast(cache.rev);
      return cache;
    }

    /** The open vault, or throws vault_not_configured or vault_locked. */
    async function requireOpen() {
      const vaultKey = await keys().loadSessionKey(session());
      if (vaultKey && cache && keys().sameBytes(cache.vaultKey, vaultKey)) {
        vaultKey.fill(0);
        return cache;
      }
      if (vaultKey) vaultKey.fill(0);
      const record = await store().readVault();
      if (!record) {
        dropCache();
        if (vaultKey) await keys().clearSessionKey(session());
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
        console.warn('[FSB vault] could not turn on ' + setting + ':', error && error.message);
        return false;
      }
    }

    // ---- PIN --------------------------------------------------------------

    /**
     * The vault key for a PIN, counted by the wrong-PIN throttle. The try
     * is counted before the key is derived, so stopping the worker halfway
     * still counts it; a correct PIN clears the count, and a failure that
     * is not a wrong PIN puts it back.
     */
    async function vaultKeyForPin(pin, record) {
      const before = await store().readThrottle();
      const wait = keys().throttleStatus(before, now());
      if (wait.retryAfterMs > 0) {
        throw vaultError('vault_unlock_throttled', 'Too many wrong PINs. Try again later', {
          retryAfterMs: wait.retryAfterMs,
          attemptsLeft: 0,
        });
      }
      const counted = keys().afterFailure(before, now());
      await store().writeThrottle(counted);
      let vaultKey;
      try {
        vaultKey = await keys().openWrap(pin, record);
      } catch (error) {
        if (error && error.code === 'vault_bad_pin') {
          const after = keys().throttleStatus(counted, now());
          throw vaultError('vault_bad_pin', 'Wrong PIN', {
            attemptsLeft: after.attemptsLeft,
            retryAfterMs: after.retryAfterMs,
          });
        }
        await store().writeThrottle(before);
        throw error;
      }
      await store().writeThrottle(keys().CLEAR_THROTTLE);
      return vaultKey;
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
      if (cache && cache.rev === record.rev) cache.rev = rev;
      return { rev, pinLength: sealed.pinLength };
    }

    // ---- Operations -------------------------------------------------------

    async function status() {
      let record;
      let throttle;
      let meta;
      try {
        record = await store().readVault();
        throttle = await store().readThrottle();
        meta = await store().readMeta();
      } catch (error) {
        dropCache();
        const info = failureFrom(error);
        return ok({
          state: STATE.UNAVAILABLE,
          storageError: { code: info.errorCode, reason: info.reason, recoverable: false },
        });
      }
      const wait = keys().throttleStatus(throttle, now());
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
      if (!open) return ok(Object.assign(base, { state: wait.retryAfterMs > 0 ? STATE.BLOCKED : STATE.LOCKED }));
      const extra = { state: STATE.UNLOCKED, counts: model().summarize(open.db) };
      const restored = restoredInfo(open);
      if (restored) extra.storageError = restored;
      return ok(Object.assign(base, extra));
    }

    /** Makes a new vault locked with pin (6 or 8 digits) and unlocks it. */
    async function setup(pin) {
      const pinText = keys().checkNewPin(pin);
      if (await store().readVault()) throw vaultError('vault_exists', 'There is already a vault');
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
      return ok({ state: STATE.UNLOCKED, created: true, pinLength: sealed.pinLength, rev });
    }

    async function unlock(pin) {
      const record = await store().readVault();
      if (!record) {
        const legacy = await legacySummary();
        throw vaultError('vault_not_configured', 'The FSB vault is not set up yet',
          legacy && legacy.present ? { legacy: true } : null);
      }
      const already = await openFromSession(record);
      if (already) return ok({ state: STATE.UNLOCKED, alreadyUnlocked: true, pinLength: record.pinLength });

      const pinText = keys().checkUnlockPin(pin, record.pinLength);
      const vaultKey = await vaultKeyForPin(pinText, record);
      try {
        await keys().saveSessionKey(session(), vaultKey);
        dropCache();
        cache = await openRecord(record, vaultKey);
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
          console.warn('[FSB vault] the PIN key cost was not raised:', error && error.message);
        }
      }
      broadcast(rev);
      await noteActivity();
      const result = { state: STATE.UNLOCKED, pinLength: record.pinLength };
      const restored = restoredInfo(cache);
      if (restored) result.storageError = restored;
      return ok(result);
    }

    async function lock() {
      dropCache();
      await keys().clearSessionKey(session());
      await clearIdleAlarm();
      const record = await store().readVault().catch(() => null);
      broadcast(record ? record.rev : 0);
      return ok({ state: record ? STATE.LOCKED : STATE.NONE });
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
        broadcast(changed.rev);
        await noteActivity();
        return ok({ state: STATE.UNLOCKED, pinLength: changed.pinLength, rev: changed.rev });
      } finally {
        vaultKey.fill(0);
      }
    }

    /**
     * Deletes the vault, the wrong-PIN count and the session key. Entries
     * FSB's earlier vault left in chrome.storage.local are not touched.
     */
    async function reset() {
      dropCache();
      // The session key goes first: stopped halfway, the vault is locked.
      await keys().clearSessionKey(session());
      await clearIdleAlarm();
      await store().deleteVault();
      broadcast(0);
      const legacy = await legacySummary();
      return ok({ state: legacy && legacy.present ? STATE.LEGACY : STATE.NONE });
    }

    // ---- Entries ----------------------------------------------------------

    function viewsOfKind(db, kind, includeHidden) {
      return model().listEntries(db).filter((view) => view.kind === kind && !view.inRecycleBin
        && (includeHidden || siteMatch().isAgentVisible(view)));
    }

    function findView(db, id, kind, includeHidden) {
      const wanted = typeof id === 'string' ? id.toLowerCase() : '';
      if (!/^[0-9a-f]{32}$/.test(wanted)) return null;
      return viewsOfKind(db, kind, includeHidden).find((view) => view.id === wanted) || null;
    }

    function pageExtras(view) {
      return {
        hiddenFromAgents: siteMatch().isHiddenFromAgents(view.customData),
        modified: view.modified,
      };
    }

    function pageLogin(view) {
      return Object.assign(model().loginMetadata(view), pageExtras(view), {
        exactOnly: siteMatch().isExactOnly(view.customData),
      });
    }

    function pageCard(view) {
      return Object.assign(model().cardMetadata(view), pageExtras(view));
    }

    function checkExpected(view, input) {
      if (hasOwn(input, 'expectedModified') && input.expectedModified !== view.modified) {
        throw vaultError('vault_conflict', 'This entry changed since it was opened; reload it and try again');
      }
    }

    /**
     * Logins agents may use, as { id, title, domain, domains, username,
     * hasOneTimeCode, group }. With forVaultPage, entries hidden from
     * agents too, each with hiddenFromAgents, exactOnly and modified; for
     * the Vault page only. No vault: an empty list.
     */
    async function listLogins(options) {
      const open = await openOrNone();
      if (!open) return ok({ logins: [], state: STATE.NONE });
      const forPage = !!(options && options.forVaultPage);
      const logins = viewsOfKind(open.db, model().KIND.LOGIN, forPage)
        .map((view) => (forPage ? pageLogin(view) : model().loginMetadata(view)));
      await noteActivity();
      return ok({ logins });
    }

    /** Cards, as listLogins does logins: FsbVaultModel.cardMetadata. */
    async function listCards(options) {
      const open = await openOrNone();
      if (!open) return ok({ cards: [], state: STATE.NONE });
      const forPage = !!(options && options.forVaultPage);
      const cards = viewsOfKind(open.db, model().KIND.CARD, forPage)
        .map((view) => (forPage ? pageCard(view) : model().cardMetadata(view)));
      await noteActivity();
      return ok({ cards });
    }

    // A login outside the Recycle Bin saved for exactly this site with
    // this user name, or null.
    function sameLogin(db, site, username) {
      const name = String(username || '').trim();
      return viewsOfKind(db, model().KIND.LOGIN, true).find((view) => {
        if (model().fieldText(view.fields, 'UserName') !== name) return false;
        return siteMatch().siteUrls(view.fields).some((url) => siteMatch().siteUrlFor(url) === site);
      }) || null;
    }

    /**
     * Saves a login for the site of origin (a page URL or origin), from
     * input { username, password, title, otp, notes, allowSubdomains }. A
     * new login fills its own host only unless allowSubdomains is true. A
     * login already saved for this site and user name is updated instead
     * (its old values go to history), and keeps how it matches unless
     * allowSubdomains is true.
     * Returns { id, created, updated, login (metadata), turnedOn }.
     */
    async function saveLogin(origin, input) {
      const data = pick(input, LOGIN_INPUT);
      const site = siteMatch().siteUrlFor(typeof origin === 'string' ? origin : '');
      if (!site) throw invalid('An http or https website is required', 'url');
      if (typeof data.password !== 'string' || data.password === '') throw invalid('A password is required', 'password');
      data.url = site;
      const open = await requireOpen();
      const existing = sameLogin(open.db, site, data.username);
      let id = existing ? existing.id : '';
      await mutate(open, (db) => {
        if (existing) {
          const change = pick(data, ['password', 'title', 'otp', 'notes']);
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
     * remove), allowSubdomains, expectedModified }. Its old values go to
     * history. expectedModified, when given, must still be the login's
     * modified time (vault_conflict otherwise).
     */
    async function updateLogin(id, input) {
      const open = await requireOpen();
      const view = findView(open.db, id, model().KIND.LOGIN, true);
      if (!view) throw vaultError('credential_not_found', 'No saved login has that id');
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
     * oneTimeCode, skipAutoSubmit }, tier }. Secrets: see the file comment.
     */
    async function resolveLogin(url, options) {
      const opts = options || {};
      const open = await requireOpen();
      const result = siteMatch().resolveLogin(viewsOfKind(open.db, model().KIND.LOGIN, false), url, {
        id: typeof opts.itemId === 'string' ? opts.itemId.toLowerCase() : opts.itemId,
        requireUnique: opts.requireUnique === true,
      });
      if (!result.ok) return fail(result.code, result.message, result);
      const view = result.entry;
      const secrets = model().loginSecrets(view);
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
        },
        tier: result.tier,
      });
    }

    async function agentCard(id) {
      const open = await requireOpen();
      const view = findView(open.db, id, model().KIND.CARD, false);
      if (!view) throw vaultError('payment_method_not_found', 'No saved card has that id');
      return view;
    }

    /** What a person approving a fill sees of a card: its metadata. */
    async function describeCard(id) {
      const view = await agentCard(id);
      return ok({ card: model().cardMetadata(view) });
    }

    /**
     * A card to fill: { card (metadata), details (what
     * extension/content/actions.js fillPaymentFields takes) }. Secrets: see
     * the file comment. Only after the person approved the fill.
     */
    async function resolveCard(id) {
      const view = await agentCard(id);
      await noteActivity();
      return ok({ card: model().cardMetadata(view), details: model().cardDetails(view) });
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
      if (value === 0) await clearIdleAlarm();
      else if (await keys().loadSessionKey(session())) await noteActivity();
      return ok({ idleLockMinutes: value });
    }

    async function idleLock() {
      if ((await idleLockMinutes()) === 0) return ok({ locked: false });
      const wasUnlocked = !!(await keys().loadSessionKey(session()));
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

    return Object.freeze({
      status: () => operation(status),
      setup: (pin) => operation(() => setup(pin)),
      unlock: (pin) => operation(() => unlock(pin)),
      lock: () => operation(lock),
      changePin: (currentPin, newPin) => operation(() => changePin(currentPin, newPin)),
      reset: () => operation(reset),
      listLogins: (options) => operation(() => listLogins(options)),
      listCards: (options) => operation(() => listCards(options)),
      saveLogin: (origin, input) => operation(() => saveLogin(origin, input)),
      updateLogin: (id, input) => operation(() => updateLogin(id, input)),
      deleteLogin: (id) => operation(() => deleteLogin(id)),
      saveCard: (input) => operation(() => saveCard(input)),
      updateCard: (id, input) => operation(() => updateCard(id, input)),
      deleteCard: (id) => operation(() => deleteCard(id)),
      resolveLogin: (url, options) => operation(() => resolveLogin(url, options)),
      describeCard: (id) => operation(() => describeCard(id)),
      resolveCard: (id) => operation(() => resolveCard(id)),
      setIdleLock: (minutes) => operation(() => setIdleLock(minutes)),
      handleAlarm,
    });
  }

  const api = Object.freeze({
    STATE,
    VAULT_CHANGED,
    IDLE_LOCK_ALARM,
    MAX_IDLE_LOCK_MINUTES,
    AUTO_ON,
    createVaultService,
  });

  root.FsbVaultService = api;
  root.fsbVault = createVaultService();
})(typeof globalThis !== 'undefined' ? globalThis : self);
