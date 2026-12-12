'use strict';

// Exercise the emitted Safari service with the real crypto and fill layer, using
// isolated fake browser storage. Never opens or changes a person's installed vault.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { makeHarness, swContext, SMALL_KDF } = require('./vault-fill-harness');

module.exports = async function checkSafariVault(output, transform, original) {
  const generated = fs.readFileSync(path.join(output, 'vault/vault-service.js'), 'utf8');
  assert.equal(generated, transform(original));
  assert.throws(() => transform(''), /exactly one vault origin guard/);
  assert.throws(() => transform(original + original), /exactly one vault origin guard/);
  assert.throws(() => transform(generated), /exactly one vault origin guard/);
  const chromeApi = swContext.FsbVaultService;
  vm.runInContext(generated, swContext, { filename: 'generated-safari/vault-service.js' });
  const api = swContext.FsbVaultService;
  const h = makeHarness();
  const base = 'safari-web-extension://A219EF42-3583-4E24-B68F-5CF6BDDF6479/';
  const id = 'com.fullselfbrowsing.fsb.Extension (36L722DZ7X)';
  h.chrome.runtime.id = id;
  h.chrome.runtime.getURL = suffix => base + suffix;
  const sender = {
    id, url: base + 'ui/control_panel.html#vault',
    origin: base.slice(0, -1).toLowerCase(), tab: { id: 704 }, frameId: 0,
  };
  const classify = value => api.pageOfSender(value, id, h.chrome.runtime);
  assert.equal(chromeApi.pageOfSender(sender, id, h.chrome.runtime), null,
    'the untransformed guard reproduces the installed Safari rejection');
  assert.equal(classify(sender), 'vault_page', 'actual Safari sender must reach Vault');
  assert.equal(classify({ ...sender, url: sender.url.replace(base, base.toLowerCase()) }), 'vault_page');
  assert.equal(classify({ ...sender, origin: base.slice(0, -1) }), 'vault_page');
  assert.equal(classify({ ...sender, origin: undefined }), 'vault_page');
  for (const patch of [
    { id: 'another-extension' }, { id: id.toLowerCase() },
    { origin: 'safari-web-extension://another-installation' },
    { url: 'safari-web-extension://another-installation/ui/control_panel.html' },
    { origin: sender.origin + '.evil' }, { origin: sender.origin + ':123' },
    { origin: sender.origin + '/ui/control_panel.html' }, { origin: 'null' },
    { origin: 'https://' + new URL(base).host },
    { url: base.replace('safari-web-extension:', 'https:') + 'ui/control_panel.html' },
    { url: base.replace('://', '://attacker@') + 'ui/control_panel.html' },
    { url: base.slice(0, -1) + ':123/ui/control_panel.html' },
    { frameId: 1 }, { frameId: undefined }, { tab: undefined },
    { url: base + 'ui/Control_Panel.html' }, { url: base + 'ui/control_panel.html.evil' },
    { url: base + 'ui/credential-sheet.html' }, { url: base + 'ui/sidepanel.html' },
    { url: base + 'ui/popup.html' }, { url: 'https://example.com/login' },
  ]) assert.equal(classify({ ...sender, ...patch }), null, 'refuse ' + JSON.stringify(patch));

  // The generated module also retains the exact Chrome checks; its source file
  // is never rewritten. Changing only an origin's case must not broaden Chrome.
  const chromeBase = 'chrome-extension://AbCd/';
  const chromeSender = { ...sender, url: chromeBase + 'ui/control_panel.html', origin: chromeBase.slice(0, -1) };
  assert.equal(api.pageOfSender(chromeSender, id, { getURL: () => chromeBase }), 'vault_page');
  assert.equal(api.pageOfSender({ ...chromeSender, origin: chromeSender.origin.toLowerCase() }, id,
    { getURL: () => chromeBase }), null);

  function call(service, op, args = {}, caller = sender) {
    return new Promise((resolve, reject) => {
      let listener;
      const timeout = setTimeout(() => reject(new Error('Vault port did not reply: ' + op)), 5000);
      const port = {
        sender: caller,
        onMessage: { addListener: fn => { listener = fn; } },
        onDisconnect: { addListener() {} },
        postMessage: reply => { clearTimeout(timeout); resolve(reply); },
        disconnect() {},
      };
      service.servePort(port);
      if (listener) listener({ op, args });
    });
  }
  assert.equal((await call(h.service, 'status')).state, 'none');
  assert.equal((await call(h.service, 'setup', { pin: '123456' })).ok, true);
  const saved = await call(h.service, 'saveLogin', {
    site: 'https://example.com', login: { username: 'safari-test', password: 'fixture-only-password' },
  });
  assert.equal(saved.ok, true);
  assert.equal((await call(h.service, 'lock')).ok, true);
  assert.equal((await call(h.service, 'status')).state, 'locked');
  assert.equal((await call(h.service, 'unlock', { pin: '654321' })).errorCode, 'vault_bad_pin');
  assert.equal((await call(h.service, 'unlock', { pin: '123456' })).ok, true);

  // Restart the worker with the same IndexedDB and session storage.
  const restart = () => api.createVaultService({
    chrome: h.chrome, kdf: SMALL_KDF, now: () => h.clock.now,
    store: swContext.FsbVaultStore.createStore(swContext.FsbVaultStore.createIndexedDbBackend({ indexedDB: h.idb })),
    listenForAlarms: false,
  });
  let restarted = restart();
  assert.equal((await call(restarted, 'status')).state, 'unlocked');
  assert.equal((await call(restarted, 'listLogins')).logins.length, 1);
  // A fresh browser session has no in-memory unlock key; saved entries survive.
  await h.chrome.storage.session.clear();
  restarted = restart();
  assert.equal((await call(restarted, 'status')).state, 'locked');
  assert.equal((await call(restarted, 'unlock', { pin: '123456' })).ok, true);
  assert.equal((await call(restarted, 'listLogins')).logins[0].username, 'safari-test');
  assert.equal((await call(restarted, 'reset', { confirm: true }, { ...sender, id: 'other' })).errorCode, 'untrusted_sender');
  assert.equal((await call(restarted, 'listLogins')).logins.length, 1, 'refused sender cannot reset the vault');
  const filled = await h.fillLogin();
  assert.equal(filled.success, true);
  assert.equal(h.fills.at(-1).message.params.password, 'fixture-only-password');
  assert.equal(h.fills.at(-1).message.params.expectedOrigin, 'https://example.com');
  assert.equal(JSON.stringify(filled).includes('fixture-only-password'), false, 'fill result must not expose secrets');
};
