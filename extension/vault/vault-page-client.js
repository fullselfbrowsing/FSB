/**
 * How FSB's own pages call the vault: window.fsbVaultClient.
 *
 * Each call opens one port named 'fsb-vault' to the service worker, posts
 * { op, args } once, and resolves with the one reply, after which the port
 * closes (see servePort in extension/vault/vault-service.js). PINs, the
 * values a person types, an import's transfer copy and an export's file
 * travel only this way, never on chrome.runtime.sendMessage, which every
 * extension page receives, and nothing here logs them. Bytes travel as
 * base64, since port messages are JSON.
 *
 * Results are the service's: { ok: true, ... } or { ok: false, errorCode,
 * error, ... }. A worker that cannot be reached, that closes the port
 * without answering or that takes longer than CALL_TIMEOUT_MS gives
 * { ok: false, errorCode: 'vault_unavailable' }. The promise never rejects.
 * error is English for logs; pages show their own copy for errorCode.
 *
 * onChange(listener) calls listener(rev) for each { action: 'vaultChanged'
 * } the service sends after a change; that message carries no data.
 *
 * Loads as a classic script on extension pages (ui/control_panel.html).
 */
(function initFsbVaultClient(root) {
  'use strict';

  const PORT_NAME = 'fsb-vault';
  const VAULT_CHANGED = 'vaultChanged';
  // Long enough for an unlock that also brings over FSB's earlier vault.
  const CALL_TIMEOUT_MS = 120000;

  function unavailable() {
    return { ok: false, errorCode: 'vault_unavailable', error: 'The vault did not answer' };
  }

  function runtimeApi() {
    const chromeApi = root.chrome;
    return chromeApi && chromeApi.runtime ? chromeApi.runtime : null;
  }

  /** Makes one vault call; see the file comment. */
  function call(op, args) {
    return new Promise((resolve) => {
      const runtime = runtimeApi();
      if (!runtime || typeof runtime.connect !== 'function') {
        resolve(unavailable());
        return;
      }
      let port = null;
      let done = false;
      let timer = null;
      const finish = (result) => {
        if (done) return;
        done = true;
        if (timer) clearTimeout(timer);
        try {
          if (port) port.disconnect();
        } catch (_error) {
          // Already closed.
        }
        resolve(result);
      };
      try {
        port = runtime.connect({ name: PORT_NAME });
      } catch (_error) {
        finish(unavailable());
        return;
      }
      timer = setTimeout(() => finish(unavailable()), CALL_TIMEOUT_MS);
      port.onMessage.addListener((message) => {
        finish(message && typeof message === 'object' && typeof message.ok === 'boolean' ? message : unavailable());
      });
      port.onDisconnect.addListener(() => {
        // Reading lastError keeps Chrome from reporting it as unchecked.
        void runtime.lastError;
        finish(unavailable());
      });
      try {
        port.postMessage({ op, args: args && typeof args === 'object' ? args : {} });
      } catch (_error) {
        finish(unavailable());
      }
    });
  }

  /** Calls listener(rev) after each change to the vault. */
  function onChange(listener) {
    const runtime = runtimeApi();
    if (typeof listener !== 'function' || !runtime || !runtime.onMessage || typeof runtime.onMessage.addListener !== 'function') return;
    runtime.onMessage.addListener((message) => {
      if (message && message.action === VAULT_CHANGED) listener(typeof message.rev === 'number' ? message.rev : 0);
    });
  }

  root.fsbVaultClient = Object.freeze({
    PORT_NAME,
    CALL_TIMEOUT_MS,
    call,
    onChange,
    status: () => call('status'),
    setup: (pin) => call('setup', { pin }),
    unlock: (pin, newPin) => call('unlock', { pin, newPin }),
    lock: () => call('lock'),
    changePin: (currentPin, newPin) => call('changePin', { currentPin, newPin }),
    reset: () => call('reset', { confirm: true }),
    acknowledgeRestore: () => call('acknowledgeRestore'),
    listLogins: () => call('listLogins'),
    listCards: () => call('listCards'),
    loginForEdit: (id) => call('loginForEdit', { id }),
    cardForEdit: (id) => call('cardForEdit', { id }),
    saveLogin: (site, login) => call('saveLogin', { site, login }),
    updateLogin: (id, login) => call('updateLogin', { id, login }),
    deleteLogin: (id) => call('deleteLogin', { id }),
    saveCard: (card) => call('saveCard', { card }),
    updateCard: (id, card) => call('updateCard', { id, card }),
    deleteCard: (id) => call('deleteCard', { id }),
    reveal: (id, kind, field, pin, name) => call('reveal', name === undefined ? { id, kind, field, pin } : { id, kind, field, pin, name }),
    setIdleLock: (minutes) => call('setIdleLock', { minutes }),
    legacySummary: () => call('legacySummary'),
    convertLegacy: (secret, newPin) => call('convertLegacy', { secret, newPin }),
    deleteLegacy: () => call('deleteLegacy', { confirm: true }),
    agentGroups: () => call('agentGroups'),
    setAgentGroups: (groups) => call('setAgentGroups', { groups }),
    importPreview: (entryIds, groupIds) => call('importPreview', { entryIds, groupIds }),
    importVault: (transfer, key, groups) => call('importVault', { transfer, key, groups }),
    exportVault: (pin, password, keyFile) => call('exportVault', { pin, password, keyFile: keyFile === true }),
    exportSaved: (exportId) => call('exportSaved', { exportId }),
  });
})(typeof globalThis !== 'undefined' ? globalThis : self);
