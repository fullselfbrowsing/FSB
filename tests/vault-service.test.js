'use strict';

/**
 * The FSB vault's encrypted store (extension/vault/vault-store.js), PIN key
 * wrap (extension/vault/vault-keys.js) and service (extension/vault/
 * vault-service.js), run with the vendored libraries in the
 * service-worker-shaped context from tests/helpers/vault-sw-context.js,
 * over the fake IndexedDB and chrome APIs in tests/helpers/vault-fakes.js.
 * Argon2 runs for real, with small settings passed through the service's
 * kdf option; the production settings are pinned in the source.
 *
 *   1. Production constants: Argon2id at 64 MiB, one lane, version 0x13,
 *      16-byte salt, about 250 ms (2 to 10 iterations); AES-256-GCM with a
 *      12-byte IV and AAD 'fsb-vault-key/1'; 5 free tries, then 30 s
 *      doubling to 15 min; the session key name; PIN lengths; the database
 *      name and store; the production instance has no test settings.
 *   2. Keys: the wait schedule, calibration, PIN rules, the wrap (opened
 *      again independently with WebCrypto and the documented AAD, and
 *      refused when it does not open again), stored settings checks and
 *      the session key helpers.
 *   3. Store: one transaction per write, compare and swap on rev, two
 *      earlier generations with the time each file was saved, rewraps that
 *      keep the file and that time, the head record that tells the rev
 *      without the files, failed requests and commits that change
 *      nothing, the restore notice in meta (a seen one cleared by the next
 *      new file, an unseen one marked replaced by it), reset keeping only
 *      settings, a versionchange closing the connection, the memory
 *      backend.
 *   4. Service: no vault (empty lists, vault_not_configured; an earlier
 *      vault reads as legacy and locked), setup, unlock and lock, a worker
 *      restart, the wrong-PIN throttle and its persistence (never a wipe),
 *      Change PIN rewrapping only, reset, saving, listing and resolving
 *      logins (https, ports, subdomains, this host only, requireUnique,
 *      one-time codes), cards, BrowserHideEntry (never updated by a typed
 *      save), BrowserSkipAutoSubmit and the Recycle Bin, reads and writes
 *      that follow the stored revision (reading no file while the open
 *      copy is current), writes in order one at a time, a write racing in
 *      refused, failed saves that leave the stored vault as it was, log
 *      lines without error text, falling back to an earlier generation
 *      (the notice kept until acknowledged, and quiet after that through
 *      restarts; a new notice when a file saved after the fallback does
 *      not open either, even if the first was seen only after that save;
 *      a rewrap that keeps the damaged file), the settings the
 *      first saves turn on and how they meet the MCP settings tool, which
 *      may only turn them off, the idle lock (and session keys wiped after a
 *      look), raising the PIN key's cost, saves right after a PIN change
 *      or cost raise, and the default instance.
 *   5. FSB's Vault page: the edit forms (stored text, no secret, a card
 *      title holding the number read as empty), showing a password, card
 *      number or security code only with the PIN again (counted and
 *      paused as unlocking is), and the 'fsb-vault' port: the side panel
 *      and the Vault page are the only senders served (not a framed copy,
 *      a page a website embeds, a content script or another extension),
 *      the side panel's calls are limited, one call per port, reset and
 *      deleteLegacy need confirm.
 *   6. Across every run: each vaultChanged message is { action, rev } and
 *      nothing else, and session storage holds fsbVaultKey alone.
 *
 * Run: node tests/vault-service.test.js
 */

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const {
  VAULT_DIR,
  createServiceWorkerContext,
  loadVaultLibs,
  loadVaultModules,
} = require('./helpers/vault-sw-context');
const { createFakeChrome, createFakeIndexedDb, createStorageArea } = require('./helpers/vault-fakes');
const { CARD_METADATA_KEYS, LOGIN_METADATA_KEYS } = require('./helpers/kdbx-fixtures');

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
const keys = context.FsbVaultKeys;
const storeApi = context.FsbVaultStore;
const serviceApi = context.FsbVaultService;
const RealmMap = vm.runInContext('Map', context);

// Every Argon2id run, counted (and failed on request), so a refusal can
// prove none happened.
const realArgon2id = context.hashwasm.argon2id;
const argon2 = { runs: 0, memory: [], fault: null, onRun: null };
context.hashwasm = Object.assign({}, context.hashwasm, {
  argon2id(options) {
    argon2.runs += 1;
    argon2.memory.push(options.memorySize);
    if (argon2.onRun) argon2.onRun(options);
    if (argon2.fault) {
      const fault = argon2.fault;
      argon2.fault = null;
      return Promise.reject(fault);
    }
    return realArgon2id(options);
  },
});

const SMALL_KDF = Object.freeze({ memKiB: 64, iterations: 2 });
const DB = 'fsb-vault';
const STORE = 'records';
const clock = { now: Date.UTC(2026, 10, 28, 12, 0, 0) };
const harnesses = [];
const SECRETS = ['pw-ann', 'pw-ann-2', 'pw-bo', 'pw-port', 'pw-one', 'pw-two', 'JBSWY3DPEHPK3PXP', 'secret note', '4242424242424242'];

function plain(value) {
  return value === undefined ? undefined : JSON.parse(JSON.stringify(value));
}

function sameJson(a, b) {
  return JSON.stringify(a) === JSON.stringify(b);
}

function sortedKeys(value) {
  return Object.keys(value || {}).sort();
}

async function errorOf(fn) {
  try {
    await fn();
    return null;
  } catch (error) {
    return error;
  }
}

function errorCode(result) {
  return result && result.ok === false ? result.errorCode : null;
}

function hasNoSecret(value) {
  const text = JSON.stringify(value);
  return SECRETS.every((secret) => !text.includes(secret));
}

function bytesOf(value) {
  return Buffer.from(ArrayBuffer.isView(value)
    ? new Uint8Array(value.buffer, value.byteOffset, value.byteLength)
    : new Uint8Array(value));
}

function sameBytes(a, b) {
  return Buffer.compare(bytesOf(a), bytesOf(b)) === 0;
}

function bufferOf(bytes) {
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
}

function damaged(value) {
  const bytes = Buffer.from(bytesOf(value));
  for (let i = Math.floor(bytes.length / 2); i < Math.floor(bytes.length / 2) + 16 && i < bytes.length; i += 1) bytes[i] ^= 0xa5;
  return bufferOf(bytes);
}

function makeHarness(options) {
  const opts = options || {};
  const harness = {
    idb: opts.idb || createFakeIndexedDb(),
    chrome: opts.chrome || createFakeChrome({ local: opts.local }),
  };
  harness.start = (overrides) => {
    harness.store = storeApi.createStore(storeApi.createIndexedDbBackend({ indexedDB: harness.idb }));
    harness.service = serviceApi.createVaultService(Object.assign({
      store: harness.store,
      chrome: harness.chrome,
      kdf: SMALL_KDF,
      now: () => clock.now,
      legacySummary: opts.legacySummary || (async () => null),
    }, opts.service || {}, overrides || {}));
    return harness.service;
  };
  harness.start();
  harnesses.push(harness);
  return harness;
}

function storedVault(harness) {
  return harness.idb.read(DB, STORE, 'vault');
}

function storedRecord(harness, id) {
  return harness.idb.read(DB, STORE, id);
}

function sessionKey(harness) {
  const text = harness.chrome.storage.session.data.get('fsbVaultKey');
  return typeof text === 'string' ? Buffer.from(text, 'base64') : null;
}

async function openStored(harness) {
  return engine.loadInternal(storedVault(harness).kdbx, sessionKey(harness));
}

// Writes a changed copy of the stored database back through the store, as
// another writer would.
async function commitStored(harness, db) {
  const record = storedVault(harness);
  const bytes = await engine.saveInternal(db);
  return harness.store.commitKdbx({ expectedRev: record.rev, kdbx: bytes, now: clock.now });
}

function setCustomData(entry, key, value) {
  if (!entry.customData) entry.customData = new RealmMap();
  entry.customData.set(key, { value });
}

function messages(harness) {
  return harness.chrome.runtime.sent;
}

function lastRev(harness) {
  const sent = messages(harness);
  return sent.length ? sent[sent.length - 1].rev : null;
}

// RFC 6238 with HMAC-SHA1 and six digits, written out here so the
// vault's code is compared with an independent one.
function totpCode(base32, time) {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  let bits = '';
  for (const char of base32.replace(/=+$/, '')) bits += alphabet.indexOf(char).toString(2).padStart(5, '0');
  const key = Buffer.alloc(Math.floor(bits.length / 8));
  for (let i = 0; i < key.length; i += 1) key[i] = parseInt(bits.slice(i * 8, i * 8 + 8), 2);
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(time / 1000 / 30)));
  const mac = crypto.createHmac('sha1', key).update(counter).digest();
  const offset = mac[mac.length - 1] & 0x0f;
  const value = (mac.readUInt32BE(offset) & 0x7fffffff) % 1000000;
  return String(value).padStart(6, '0');
}

// ---- The Vault page's reads, reveal and the page port ---------------------

const EXT = 'fsb-vault-test-extension';
const ORIGIN = 'chrome-extension://' + EXT;
const SENDERS = Object.freeze({
  sidePanel: { id: EXT, url: ORIGIN + '/ui/sidepanel.html', origin: ORIGIN },
  vaultPage: { id: EXT, url: ORIGIN + '/ui/control_panel.html#vault', origin: ORIGIN, tab: { id: 7 }, frameId: 0 },
});

function fakePort(sender) {
  const port = { name: 'fsb-vault', sender, posted: [], disconnected: false, listeners: [], onGone: [] };
  port.postMessage = (message) => {
    if (port.disconnected) throw new Error('Attempting to use a disconnected port object');
    port.posted.push(JSON.parse(JSON.stringify(message)));
  };
  port.disconnect = () => {
    port.disconnected = true;
  };
  port.onMessage = { addListener: (fn) => port.listeners.push(fn) };
  port.onDisconnect = { addListener: (fn) => port.onGone.push(fn) };
  port.send = (message) => port.listeners.slice().forEach((fn) => fn(message));
  return port;
}

async function settled(port) {
  for (let i = 0; i < 2000 && port.posted.length === 0; i += 1) await new Promise((resolve) => setTimeout(resolve, 1));
  return port.posted[0];
}

// One call over the page port, as vault-page-client.js makes it.
async function portCall(vault, sender, op, args) {
  const port = fakePort(sender);
  vault.servePort(port);
  port.send({ op, args });
  const reply = await settled(port);
  return { reply, port };
}

async function checkPageReads() {
  console.log("\n--- the Vault page's edit forms ---");
  const harness = makeHarness();
  const vault = harness.service;
  await vault.setup('123456');
  const login = plain(await vault.saveLogin('https://example.com:8443/login', {
    username: 'ann', password: 'pw-ann', title: 'Example', notes: 'line one\nline two  ', otp: 'JBSWY3DPEHPK3PXP',
  }));
  const form = plain(await vault.loginForEdit(login.id));
  check(form.ok && form.id === login.id && typeof form.modified === 'number' && sameJson(sortedKeys(form.login),
    ['allowSubdomains', 'fields', 'hasOneTimeCode', 'hasPassword', 'notes', 'title', 'url', 'username']),
  'loginForEdit: the edit form fields (fields: the more fields, names and roles)');
  check(sameJson(form.login.fields, []), 'loginForEdit lists no extra fields for a basic login');
  check(form.login.title === 'Example' && form.login.username === 'ann' && form.login.url === 'https://example.com:8443'
      && form.login.notes === 'line one\nline two  ' && form.login.allowSubdomains === false
      && form.login.hasPassword === true && form.login.hasOneTimeCode === true,
  'the stored text as it is (notes keep their line breaks), this host only, a password and a key saved');
  check(hasNoSecret(form), 'loginForEdit holds no password and no one-time-code key');
  check(errorCode(await vault.loginForEdit('0'.repeat(32))) === 'credential_not_found'
      && errorCode(await vault.loginForEdit('nope')) === 'credential_not_found', 'an unknown login is credential_not_found');

  const listed = plain(await vault.listLogins({ forVaultPage: true }));
  check(sameJson(listed.logins[0].sites, ['https://example.com:8443']) && listed.logins[0].exactOnly === true,
    'the Vault page list carries each saved website with its scheme and port');
  check(plain(await vault.listLogins()).logins.every((item) => !('sites' in item) && !('exactOnly' in item)),
    'the agent list does not');

  const card = plain(await vault.saveCard({
    nickname: 'Travel', cardholderName: 'Ann Example', cardNumber: '4242424242424242', expiryMonth: '7', expiryYear: '2031',
    cvv: '123', billingName: 'Ann E', addressLine1: '1 Main St', city: 'Springfield', stateRegion: 'IL', postalCode: '12345', country: 'US',
  }));
  const cardForm = plain(await vault.cardForEdit(card.id));
  check(cardForm.ok && sameJson(cardForm.card, {
    nickname: 'Travel', cardholderName: 'Ann Example', expiryMonth: '07', expiryYear: '2031', billingName: 'Ann E',
    addressLine1: '1 Main St', addressLine2: '', city: 'Springfield', stateRegion: 'IL', postalCode: '12345', country: 'US',
    cardBrand: 'visa', last4: '4242', hasCvv: true, hasPin: false,
  }), 'cardForEdit: every value the card modal edits, the brand and last four, and whether a security code is saved');
  check(hasNoSecret(cardForm) && !JSON.stringify(cardForm).includes('"123"'), 'cardForEdit holds no number and no security code');
  const hidden = plain(await vault.saveCard({ nickname: '4242 4242 4242 4242', cardholderName: '4242-4242-4242-4242', cardNumber: '4242424242424242', expiryMonth: '1', expiryYear: '2030' }));
  const scrubbed = plain(await vault.cardForEdit(hidden.id)).card;
  check(scrubbed.nickname === '' && scrubbed.cardholderName === '' && scrubbed.hasCvv === false,
    'a title or holder that holds the card number reads as empty, so it never shows without the PIN');
  check(errorCode(await vault.cardForEdit(login.id)) === 'payment_method_not_found'
      && errorCode(await vault.loginForEdit(card.id)) === 'credential_not_found', 'logins and cards are never mixed up');
  await vault.lock();
  check(errorCode(await vault.loginForEdit(login.id)) === 'vault_locked' && errorCode(await vault.cardForEdit(card.id)) === 'vault_locked',
    'locked: vault_locked');
}

async function checkReveal() {
  console.log('\n--- showing a saved secret needs the PIN again ---');
  const harness = makeHarness();
  const vault = harness.service;
  await vault.setup('123456');
  const login = plain(await vault.saveLogin('https://example.com', { username: 'ann', password: 'pw-ann' }));
  const card = plain(await vault.saveCard({ cardNumber: '4242424242424242', expiryMonth: '7', expiryYear: '2031', cvv: '737' }));

  const shown = plain(await vault.reveal(login.id, 'login', 'password', '123456'));
  check(shown.ok && sameJson(shown, { ok: true, id: login.id, field: 'password', value: 'pw-ann' }), 'the right PIN shows the password');
  check(plain(await vault.reveal(card.id, 'card', 'cardNumber', '123456')).value === '4242424242424242'
      && plain(await vault.reveal(card.id, 'card', 'cvv', '123456')).value === '737', 'and the card number and security code');

  const runs = argon2.runs;
  for (const [kind, field] of [['login', 'notes'], ['login', 'otp'], ['card', 'pin'], ['card', 'password'], ['note', 'password'], [undefined, undefined]]) {
    check(plain(await vault.reveal(login.id, kind, field, '123456')).reason === 'field', 'nothing else is shown: ' + kind + '/' + field);
  }
  check(errorCode(await vault.reveal('0'.repeat(32), 'login', 'password', '123456')) === 'credential_not_found'
      && errorCode(await vault.reveal(login.id, 'card', 'cvv', '123456')) === 'payment_method_not_found',
  'an unknown entry is not found');
  check(plain(await vault.reveal(login.id, 'login', 'password', '12345')).reason === 'pin', 'a PIN of the wrong length is refused');
  check(argon2.runs === runs && (await vault.status()).attemptsLeft === 5, 'and none of these ran Argon2 or counted a try');

  const wrong = plain(await vault.reveal(login.id, 'login', 'password', '654321'));
  check(wrong.errorCode === 'vault_bad_pin' && wrong.attemptsLeft === 4 && !('value' in wrong) && hasNoSecret(wrong),
    'a wrong PIN shows nothing and counts as an unlock try');
  for (let i = 0; i < 4; i += 1) await vault.reveal(login.id, 'login', 'password', '654321');
  const paused = plain(await vault.reveal(login.id, 'login', 'password', '123456'));
  check(paused.errorCode === 'vault_unlock_throttled' && paused.retryAfterMs > 0 && !('value' in paused),
    'after five wrong PINs even the right one waits, as unlocking does');
  check((await vault.status()).state === 'unlocked', 'and the vault stays unlocked meanwhile');
  clock.now += paused.retryAfterMs;
  check(plain(await vault.reveal(login.id, 'login', 'password', '123456')).value === 'pw-ann'
      && (await vault.status()).attemptsLeft === 5, 'the right PIN after the wait shows it and clears the count');

  await vault.lock();
  const runsLocked = argon2.runs;
  check(errorCode(await vault.reveal(login.id, 'login', 'password', '123456')) === 'vault_locked' && argon2.runs === runsLocked,
    'locked: vault_locked, before any PIN check');
}

async function checkPagePort() {
  console.log('\n--- the page port: who may call, and what ---');
  const sample = {
    sidePanel: SENDERS.sidePanel,
    vaultPage: SENDERS.vaultPage,
    vaultPageAtRoot: { id: EXT, url: ORIGIN + '/ui/control_panel.html', tab: { id: 7 }, frameId: 0 },
  };
  for (const [label, sender, expected] of [
    ['the side panel', sample.sidePanel, 'side_panel'],
    ['the Vault page', sample.vaultPage, 'vault_page'],
    ['the Vault page with no hash or origin', sample.vaultPageAtRoot, 'vault_page'],
    ['the side panel opened in a tab', { id: EXT, url: ORIGIN + '/ui/sidepanel.html', tab: { id: 7 }, frameId: 0 }, null],
    ['the Vault page in a frame', Object.assign({}, sample.vaultPage, { frameId: 2 }), null],
    ['the Vault page without a tab', { id: EXT, url: ORIGIN + '/ui/control_panel.html', origin: ORIGIN }, null],
    ['the Vault page with no frame id', { id: EXT, url: ORIGIN + '/ui/control_panel.html', tab: { id: 7 } }, null],
    ['the credential sheet a website embeds', { id: EXT, url: ORIGIN + '/ui/credential-sheet.html', origin: ORIGIN, tab: { id: 7, url: 'https://evil.example/' }, frameId: 3 }, null],
    ['the credential sheet opened as a tab', { id: EXT, url: ORIGIN + '/ui/credential-sheet.html', tab: { id: 7 }, frameId: 0 }, null],
    ['the offscreen host', { id: EXT, url: ORIGIN + '/offscreen/lattice-host.html', origin: ORIGIN }, null],
    ['the popup', { id: EXT, url: ORIGIN + '/ui/popup.html', origin: ORIGIN }, null],
    ['a content script', { id: EXT, url: 'https://example.com/login', origin: 'https://example.com', tab: { id: 7 }, frameId: 0 }, null],
    ['another extension', { id: 'other-extension', url: 'chrome-extension://other-extension/ui/control_panel.html', tab: { id: 7 }, frameId: 0 }, null],
    ['an extension page of another id with ours as sender id', { id: EXT, url: 'chrome-extension://other-extension/ui/sidepanel.html' }, null],
    ['a mismatched origin', Object.assign({}, sample.sidePanel, { origin: 'https://evil.example' }), null],
    ['a look-alike path', { id: EXT, url: ORIGIN + '/ui/sidepanel.html.evil' }, null],
    ['a path one level down', { id: EXT, url: ORIGIN + '/x/ui/sidepanel.html' }, null],
    ['no url', { id: EXT }, null],
    ['no sender', undefined, null],
  ]) {
    check(serviceApi.pageOfSender(sender, EXT) === expected, label + ' -> ' + expected);
  }
  check(serviceApi.pageOfSender(sample.sidePanel, '') === null && serviceApi.pageOfSender(sample.sidePanel, undefined) === null,
    'with no extension id nothing is trusted');

  const safariOrigin = 'safari-web-extension://installation-uuid';
  const safariRuntime = { getURL: (path) => safariOrigin + '/' + path };
  const safariPage = { ...sample.vaultPage, origin: safariOrigin, url: safariRuntime.getURL('ui/control_panel.html') };
  check(serviceApi.pageOfSender(safariPage, EXT, safariRuntime) === 'vault_page', 'Safari uses the installed extension URL');
  check(serviceApi.pageOfSender({ ...safariPage, frameId: 2 }, EXT, safariRuntime) === null, 'a framed Safari vault page is refused');

  const safariPanel = { ...safariPage, url: safariRuntime.getURL('ui/sidepanel.html'), tab: { id: 7 }, frameId: 0 };
  check(serviceApi.pageOfSender(safariPanel, EXT, safariRuntime) === null, 'the retired Safari panel cannot answer vault prompts');
  check(serviceApi.pageOfSender({ ...safariPanel, tab: { id: 8 } }, EXT, safariRuntime) === null, 'an ordinary Safari tab cannot answer as the panel');
  check(serviceApi.pageOfSender({ ...safariPanel, frameId: 1 }, EXT, safariRuntime) === null, 'an embedded Safari panel cannot answer vault prompts');

  const harness = makeHarness();
  const vault = harness.service;
  check(serviceApi.PORT_NAME === 'fsb-vault', "the port is named 'fsb-vault'");

  const refused = fakePort({ id: EXT, url: 'https://example.com/', tab: { id: 7 }, frameId: 0 });
  vault.servePort(refused);
  check(refused.disconnected && refused.posted.length === 1 && refused.posted[0].errorCode === 'untrusted_sender'
      && refused.listeners.length === 0, 'an untrusted sender gets untrusted_sender, the port is closed and no call is read');

  const fresh = await portCall(vault, SENDERS.vaultPage, 'status');
  check(fresh.reply.ok && fresh.reply.state === 'none' && fresh.port.disconnected, 'one call per port: the reply, then the port closes');
  const made = await portCall(vault, SENDERS.vaultPage, 'setup', { pin: '123456' });
  check(made.reply.ok && made.reply.created === true, 'the Vault page sets up the vault over the port');
  const saved = await portCall(vault, SENDERS.vaultPage, 'saveLogin', { site: 'https://example.com', login: { username: 'ann', password: 'pw-ann', ignored: 'x' } });
  check(saved.reply.ok && saved.reply.created && hasNoSecret(saved.reply), 'saveLogin over the port answers with metadata only');
  const list = await portCall(vault, SENDERS.vaultPage, 'listLogins');
  check(list.reply.ok && list.reply.logins.length === 1 && typeof list.reply.logins[0].modified === 'number' && hasNoSecret(list.reply),
    'listLogins over the port is the Vault page list');
  const shown = await portCall(vault, SENDERS.vaultPage, 'reveal', { id: saved.reply.id, kind: 'login', field: 'password', pin: '123456' });
  check(shown.reply.value === 'pw-ann', 'reveal answers the Vault page');

  const sideStatus = await portCall(vault, SENDERS.sidePanel, 'status');
  check(sideStatus.reply.ok && sideStatus.reply.state === 'unlocked', 'the side panel reads the status');
  for (const op of ['reveal', 'listLogins', 'listCards', 'loginForEdit', 'saveLogin', 'updateLogin', 'deleteLogin', 'saveCard',
    'reset', 'changePin', 'deleteLegacy', 'convertLegacy', 'acknowledgeRestore', 'setIdleLock',
    'exportVault', 'importVault', 'importPreview', 'agentGroups', 'setAgentGroups']) {
    const side = await portCall(vault, SENDERS.sidePanel, op, { id: saved.reply.id, kind: 'login', field: 'password', pin: '123456', confirm: true });
    check(side.reply.ok === false && side.reply.errorCode === 'invalid_request' && side.reply.reason === 'op' && hasNoSecret(side.reply),
      'the side panel may not call ' + op);
  }
  check((await vault.listLogins()).logins.length === 1 && (await vault.status()).state === 'unlocked', 'and none of those calls ran');
  for (const message of [{ op: 'nope' }, { op: 'constructor' }, { op: '__proto__' }, { op: 'servePort' }, { op: 'resolveLogin', args: { url: 'https://example.com' } },
    { op: 'resolveCard' }, { op: 'describeCard' }, { op: 'handleAlarm' }, null, 'status', { args: {} }]) {
    const port = fakePort(SENDERS.vaultPage);
    vault.servePort(port);
    port.send(message);
    const reply = await settled(port);
    check(reply.errorCode === 'invalid_request' && hasNoSecret(reply), 'not a page call: ' + JSON.stringify(message));
  }

  const notConfirmed = await portCall(vault, SENDERS.vaultPage, 'reset', {});
  check(notConfirmed.reply.reason === 'confirm' && (await vault.status()).state === 'unlocked', 'reset needs confirm: true');
  const deleteLegacy = await portCall(vault, SENDERS.vaultPage, 'deleteLegacy', { confirm: 'yes' });
  check(deleteLegacy.reply.reason === 'confirm', 'so does deleteLegacy');

  // A second message on the same port runs nothing.
  const twice = fakePort(SENDERS.vaultPage);
  vault.servePort(twice);
  twice.send({ op: 'status' });
  twice.send({ op: 'reset', args: { confirm: true } });
  await settled(twice);
  await new Promise((resolve) => setTimeout(resolve, 20));
  check(twice.posted.length === 1 && (await vault.status()).state === 'unlocked', 'a port serves its first call only');

  // A page that closes before the answer: the call finishes, nothing is posted.
  const gone = fakePort(SENDERS.vaultPage);
  vault.servePort(gone);
  gone.send({ op: 'lock' });
  gone.disconnected = true;
  gone.onGone.forEach((fn) => fn());
  await new Promise((resolve) => setTimeout(resolve, 50));
  check(gone.posted.length === 0 && (await vault.status()).state === 'locked', 'a page that left gets nothing posted, and the call still ran');

  const lockedReveal = await portCall(vault, SENDERS.vaultPage, 'reveal', { id: saved.reply.id, kind: 'login', field: 'password', pin: '123456' });
  check(lockedReveal.reply.errorCode === 'vault_locked', 'reveal of a locked vault: vault_locked');
  const sideUnlock = await portCall(vault, SENDERS.sidePanel, 'unlock', { pin: '123456' });
  check(sideUnlock.reply.ok && sideUnlock.reply.state === 'unlocked', 'the side panel unlocks');
  const sideLock = await portCall(vault, SENDERS.sidePanel, 'lock');
  check(sideLock.reply.ok && sideLock.reply.state === 'locked', 'and locks');

  const pageCalls = plain(serviceApi.PAGE_CALLS).slice().sort();
  check(sameJson(pageCalls, ['acknowledgeRestore', 'agentGroups', 'cardForEdit', 'changePin', 'convertLegacy', 'deleteCard', 'deleteLegacy',
    'deleteLogin', 'exportSaved', 'exportVault', 'importPreview', 'importVault', 'listCards', 'listLogins', 'legacySummary', 'lock', 'loginForEdit', 'reset',
    'reveal', 'saveCard', 'saveLogin', 'setAgentGroups', 'setIdleLock', 'setup', 'status', 'unlock', 'updateCard', 'updateLogin'].sort()),
  'the page calls are exactly these; fills are not among them');
}

// ---- 1. Production constants ---------------------------------------------

function checkConstants() {
  console.log('\n--- production constants ---');
  const keysSource = fs.readFileSync(path.join(VAULT_DIR, 'vault-keys.js'), 'utf8');
  const storeSource = fs.readFileSync(path.join(VAULT_DIR, 'vault-store.js'), 'utf8');
  const serviceSource = fs.readFileSync(path.join(VAULT_DIR, 'vault-service.js'), 'utf8');

  const keyPins = [
    [/name: 'argon2id',\n\s+memKiB: 64 \* 1024,\n\s+parallelism: 1,\n\s+version: 0x13,\n\s+saltBytes: 16,\n\s+targetMs: 250,\n\s+minIterations: 2,\n\s+maxIterations: 10,/, 'Argon2id, 64 MiB, one lane, v0x13, 16-byte salt, ~250 ms, 2 to 10 iterations'],
    [/name: 'AES-GCM',\n\s+ivBytes: 12,\n\s+tagBits: 128,\n\s+aad: 'fsb-vault-key\/1',/, 'AES-GCM, 12-byte IV, 128-bit tag, AAD fsb-vault-key/1'],
    [/freeAttempts: 5,\n\s+baseDelayMs: 30 \* 1000,\n\s+maxDelayMs: 15 \* 60 \* 1000,/, '5 free tries, then 30 s doubling to 15 min'],
    [/const SESSION_KEY = 'fsbVaultKey';/, "session key 'fsbVaultKey'"],
    [/const VAULT_KEY_BYTES = 32;/, '32-byte vault key'],
    [/newLengths: Object\.freeze\(\[6, 8\]\),\n\s+unlockLengths: Object\.freeze\(\[4, 6, 8\]\),/, 'new PINs 6 or 8 digits; unlock also takes 4'],
  ];
  for (const [pattern, label] of keyPins) check(pattern.test(keysSource), 'vault-keys.js pins ' + label);

  check(sameJson(plain(keys.KDF), {
    name: 'argon2id', memKiB: 65536, parallelism: 1, version: 19, saltBytes: 16, targetMs: 250, minIterations: 2, maxIterations: 10,
  }), 'FsbVaultKeys.KDF is the production setting');
  check(sameJson(plain(keys.WRAP), { name: 'AES-GCM', ivBytes: 12, tagBits: 128, aad: 'fsb-vault-key/1' }), 'FsbVaultKeys.WRAP');
  check(sameJson(plain(keys.THROTTLE), { freeAttempts: 5, baseDelayMs: 30000, maxDelayMs: 900000 }), 'FsbVaultKeys.THROTTLE');
  check(keys.SESSION_KEY === 'fsbVaultKey' && keys.VAULT_KEY_BYTES === 32, 'FsbVaultKeys.SESSION_KEY and VAULT_KEY_BYTES');
  const defaults = plain(keys.kdfPolicy());
  check(defaults.memKiB === 65536 && defaults.iterations === null && defaults.parallelism === 1,
    'the default policy measures its iterations at 64 MiB');

  check(/const DB_NAME = 'fsb-vault';/.test(storeSource) && /const DB_VERSION = 1;/.test(storeSource)
      && /const STORE_NAME = 'records';/.test(storeSource) && /keyPath: 'id'/.test(storeSource)
      && /const MAX_PREVIOUS = 2;/.test(storeSource), "vault-store.js pins IndexedDB 'fsb-vault' v1, store 'records' by id, two earlier generations");
  check(storeApi.DB_NAME === 'fsb-vault' && storeApi.DB_VERSION === 1 && storeApi.STORE_NAME === 'records' && storeApi.MAX_PREVIOUS === 2,
    'FsbVaultStore constants');

  check(/\n  root\.fsbVault = createVaultService\(\);\n/.test(serviceSource), 'the production self.fsbVault takes no test settings');
  check(/const IDLE_LOCK_ALARM = 'fsb-vault-idle-lock';/.test(serviceSource) && serviceApi.IDLE_LOCK_ALARM === 'fsb-vault-idle-lock',
    'the idle-lock alarm name');
  check(sameJson(plain(serviceApi.AUTO_ON), { LOGIN: 'enableLogin', PAYMENTS: 'enableSavedPayments' }), 'the settings first saves turn on');
  check(serviceApi.VAULT_CHANGED === 'vaultChanged', 'the vaultChanged action name');

  const vaultSources = fs.readdirSync(VAULT_DIR).filter((name) => name.endsWith('.js'))
    .map((name) => [name, fs.readFileSync(path.join(VAULT_DIR, name), 'utf8')]);
  check(vaultSources.every(([, text]) => !/setAccessLevel/.test(text)), 'nothing in extension/vault widens session storage access');
  const sessionWrites = vaultSources.flatMap(([name, text]) => (text.match(/session\.set\(/g) || []).map(() => name));
  check(sameJson(sessionWrites, ['vault-keys.js']) && /session\.set\(\{ \[SESSION_KEY\]: toBase64\(vaultKey\) \}\)/.test(keysSource),
    'session storage is written in one place, with fsbVaultKey only');
  const newer = /Object\.groupBy|Promise\.withResolvers|Array\.fromAsync|\.union\(|\.intersection\(|\.difference\(/;
  check([keysSource, storeSource, serviceSource].every((text) => !newer.test(text)), 'no API newer than Chrome 116');
}

// ---- 2. Keys -------------------------------------------------------------

async function checkKeys() {
  console.log('\n--- PIN key wrap ---');
  const schedule = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 40].map((n) => keys.delayAfter(n));
  check(sameJson(schedule, [0, 0, 0, 0, 0, 30000, 60000, 120000, 240000, 480000, 900000, 900000, 900000]),
    'waits: none for 4 wrong PINs, 30 s after the 5th, doubling to 15 min');

  let throttle = { failures: 0, lockedUntil: 0 };
  const steps = [];
  for (let i = 0; i < 6; i += 1) {
    throttle = keys.afterFailure(throttle, 1000);
    steps.push(plain(keys.throttleStatus(throttle, 1000)));
  }
  check(sameJson(steps.map((s) => [s.failures, s.attemptsLeft, s.retryAfterMs]),
    [[1, 4, 0], [2, 3, 0], [3, 2, 0], [4, 1, 0], [5, 0, 30000], [6, 0, 60000]]), 'tries left and waits after each wrong PIN');
  check(keys.throttleStatus({ failures: 5, lockedUntil: 1000 + 10 * 24 * 3600 * 1000 }, 1000).retryAfterMs === 30000,
    'a clock set back never stretches the wait');
  check(keys.throttleStatus({ failures: 'x', lockedUntil: -5 }, 1000).retryAfterMs === 0
      && keys.throttleStatus(null, 1000).attemptsLeft === 5, 'an unreadable throttle reads as none');

  check(keys.iterationsFor(50) === 5 && keys.iterationsFor(200) === 2 && keys.iterationsFor(10) === 10 && keys.iterationsFor(0) === 10,
    'iterations scale to ~250 ms, at least 2 and at most 10');
  const ticks = [0, 50];
  const runsBefore = argon2.runs;
  argon2.memory.length = 0;
  const calibrated = await keys.calibrateIterations(keys.kdfPolicy({ memKiB: 128 }), { now: () => ticks.shift() });
  check(calibrated === 5 && argon2.runs - runsBefore === 2 && sameJson(argon2.memory, [8, 128]),
    'calibration compiles first, then times one iteration at the policy memory');

  for (const bad of [{ memKiB: 4 }, { iterations: 0 }, { maxIterations: 200 }, { minIterations: 5, maxIterations: 3 }, { targetMs: 0 }]) {
    const refused = await errorOf(() => keys.kdfPolicy(bad));
    check(refused && refused.code === 'invalid_request', 'kdfPolicy refuses ' + JSON.stringify(bad));
  }

  for (const pin of ['123456', '12345678']) check(keys.checkNewPin(pin) === pin, 'a new PIN of ' + pin.length + ' digits');
  for (const pin of ['1234', '1234567', '123456789', '12a456', '', ' 123456', 123456, null]) {
    const refused = await errorOf(() => keys.checkNewPin(pin));
    check(refused && refused.code === 'invalid_request' && refused.reason === 'pin', 'a new PIN refuses ' + JSON.stringify(pin));
  }
  check(keys.checkUnlockPin('1234', 4) === '1234' && keys.checkUnlockPin('1234', null) === '1234'
      && keys.checkUnlockPin('87654321', 8) === '87654321', 'unlock takes converted 4-digit PINs and the stored length');
  for (const [pin, length] of [['1234', 6], ['123456', 8], ['12345', null], ['123456789', null]]) {
    const refused = await errorOf(() => keys.checkUnlockPin(pin, length));
    check(refused && refused.reason === 'pin', `unlock refuses ${pin} for a ${length || 'unknown'}-digit PIN`);
  }

  const policy = keys.kdfPolicy(SMALL_KDF);
  const vaultKey = keys.newVaultKey();
  const keyCopy = Buffer.from(vaultKey);
  const sealed = await keys.createWrap('123456', vaultKey, { policy });
  const salt = keys.fromBase64(sealed.kdf.salt);
  check(sealed.kdf.name === 'argon2id' && sealed.kdf.memKiB === 64 && sealed.kdf.iterations === 2 && sealed.kdf.parallelism === 1
      && sealed.kdf.version === 0x13 && salt.byteLength === 16 && sealed.pinLength === 6, 'a wrap records Argon2id settings and a 16-byte salt');
  check(keys.fromBase64(sealed.wrap.iv).byteLength === 12 && keys.fromBase64(sealed.wrap.ct).byteLength === 48,
    'a wrap holds a 12-byte IV and 32 bytes plus a 16-byte tag');
  // Every wrap is opened again before it is used: a ciphertext that came
  // out wrong is refused rather than stored.
  const realEncrypt = context.crypto.subtle.encrypt;
  context.crypto.subtle.encrypt = async (...args) => {
    context.crypto.subtle.encrypt = realEncrypt;
    const out = new Uint8Array(await realEncrypt(...args));
    out[0] ^= 0xff;
    return out.buffer;
  };
  const garbled = await errorOf(() => keys.createWrap('123456', vaultKey, { policy }));
  context.crypto.subtle.encrypt = realEncrypt;
  check(garbled && garbled.code === 'vault_storage_error' && garbled.reason === 'verify',
    `a wrap that does not open again is refused (${garbled && garbled.code}/${garbled && garbled.reason})`);
  check(sameBytes(vaultKey, keyCopy), "wrapping leaves the caller's key bytes as they were");
  check(sameBytes(await keys.openWrap('123456', sealed), keyCopy), 'the right PIN opens the wrap');
  const wrong = await errorOf(() => keys.openWrap('654321', sealed));
  check(wrong && wrong.code === 'vault_bad_pin', 'a wrong PIN is vault_bad_pin');
  const ct = Buffer.from(keys.fromBase64(sealed.wrap.ct));
  ct[3] ^= 1;
  const tampered = await errorOf(() => keys.openWrap('123456', { kdf: sealed.kdf, wrap: { iv: sealed.wrap.iv, ct: ct.toString('base64') } }));
  check(tampered && tampered.code === 'vault_bad_pin', 'a changed wrap fails the GCM check');
  for (const kdf of [
    Object.assign({}, sealed.kdf, { name: 'argon2d' }),
    Object.assign({}, sealed.kdf, { version: 0x10 }),
    Object.assign({}, sealed.kdf, { memKiB: 2 * 1024 * 1024 }),
    Object.assign({}, sealed.kdf, { iterations: 0 }),
    Object.assign({}, sealed.kdf, { salt: 'AAAA' }),
  ]) {
    const refused = await errorOf(() => keys.openWrap('123456', { kdf, wrap: sealed.wrap }));
    check(refused && refused.code === 'vault_storage_error' && refused.reason === 'corrupt' && !keys.isStoredKdf(kdf),
      'stored settings FSB never writes are refused: ' + JSON.stringify(Object.assign({}, kdf, { salt: undefined })));
  }

  // The documented derivation, done outside the module: Argon2id over the
  // UTF-8 PIN, then AES-256-GCM with AAD 'fsb-vault-key/1'.
  const kek = await realArgon2id({
    password: Buffer.from('123456', 'utf8'), salt: Buffer.from(salt), memorySize: 64, iterations: 2, parallelism: 1, hashLength: 32, outputType: 'binary',
  });
  const hostKey = await crypto.webcrypto.subtle.importKey('raw', Buffer.from(kek), 'AES-GCM', false, ['decrypt']);
  const decrypt = (aad) => crypto.webcrypto.subtle.decrypt({
    name: 'AES-GCM', iv: Buffer.from(keys.fromBase64(sealed.wrap.iv)), additionalData: Buffer.from(aad), tagLength: 128,
  }, hostKey, Buffer.from(keys.fromBase64(sealed.wrap.ct)));
  check(sameBytes(await decrypt('fsb-vault-key/1'), keyCopy), 'an independent Argon2id + AES-GCM with the documented AAD opens the wrap');
  check(!!(await errorOf(() => decrypt('fsb-vault-key/2'))), 'the wrap is bound to its AAD');

  const measuredTicks = [0, 25];
  const measured = await keys.createWrap('87654321', vaultKey, { policy: keys.kdfPolicy({ memKiB: 64 }), now: () => measuredTicks.shift() });
  check(measured.kdf.iterations === 10 && measured.pinLength === 8, 'a policy without iterations measures them');
  const kept = await keys.createWrap('11223344', vaultKey, { policy: keys.kdfPolicy({ memKiB: 128 }), kdf: sealed.kdf });
  check(kept.kdf.memKiB === 64 && kept.kdf.iterations === 2 && kept.kdf.salt !== sealed.kdf.salt,
    'a rewrap keeping stored settings draws a new salt');
  check(keys.needsUpgrade({ memKiB: 32, iterations: 2 }, keys.kdfPolicy({ memKiB: 64 }))
      && keys.needsUpgrade({ memKiB: 64, iterations: 1 }, keys.kdfPolicy({ memKiB: 64 }))
      && !keys.needsUpgrade({ memKiB: 64, iterations: 2 }, keys.kdfPolicy({ memKiB: 64 }))
      && !keys.needsUpgrade({ memKiB: 128, iterations: 9 }, keys.kdfPolicy({ memKiB: 64 })), 'needsUpgrade only for cheaper stored settings');

  const area = createStorageArea();
  await keys.saveSessionKey(area, vaultKey);
  check(sameJson(sortedKeys(area.snapshot()), ['fsbVaultKey']) && area.data.get('fsbVaultKey').length === 44,
    'the session key is fsbVaultKey, base64 of 32 bytes');
  check(sameBytes(await keys.loadSessionKey(area), keyCopy), 'the session key reads back');
  for (const bad of ['AAAA', 'not base64!', 12, Buffer.alloc(31).toString('base64')]) {
    area.data.set('fsbVaultKey', bad);
    check((await keys.loadSessionKey(area)) === null, 'a session value that is not a 32-byte key reads as none: ' + JSON.stringify(bad));
  }
  await keys.clearSessionKey(area);
  check(area.data.size === 0 && (await keys.loadSessionKey(area)) === null, 'clearing removes the session key');

  const big = crypto.randomBytes(100000);
  check(sameBytes(keys.fromBase64(keys.toBase64(big)), big) && keys.toBase64(big) === big.toString('base64'),
    'base64 matches Node for long values');
}

// ---- 3. Store ------------------------------------------------------------

function vaultFields(bytes) {
  return {
    createdAt: clock.now,
    pinLength: 6,
    kdf: { name: 'argon2id', memKiB: 64, iterations: 2, parallelism: 1, version: 0x13, salt: 'c2FsdHNhbHRzYWx0c2FsdA==' },
    wrap: { iv: 'aXZpdml2aXZpdml2', ct: 'Y3Q=' },
    kdbx: bufferOf(Buffer.from(bytes)),
  };
}

async function checkStore() {
  console.log('\n--- store ---');
  const idb = createFakeIndexedDb();

  // The fake keeps IndexedDB's rule that a transaction ends with its task.
  const opening = idb.open('fidelity', 1);
  await new Promise((resolve) => {
    opening.onupgradeneeded = () => opening.result.createObjectStore('s', { keyPath: 'id' });
    opening.onsuccess = resolve;
  });
  const tx = opening.result.transaction('s', 'readwrite');
  await new Promise((resolve) => setTimeout(resolve, 5));
  const late = await errorOf(() => tx.objectStore('s').put({ id: 'x' }));
  check(late && late.name === 'TransactionInactiveError', 'the fake IndexedDB refuses a request after its transaction ended');

  const storeLogStart = idb.log.length;
  const store = storeApi.createStore(storeApi.createIndexedDbBackend({ indexedDB: idb }));
  check((await store.readVault()) === null, 'no vault at first');
  check(sameJson(idb.storeInfo(DB, STORE), { keyPath: 'id', version: 1 }), "the database 'fsb-vault' v1 has store 'records' keyed by id");
  check(sameJson(await store.readThrottle(), { failures: 0, lockedUntil: 0 }), 'no wrong PINs at first');
  check((await store.readMeta()).idleLockMinutes === 0 && (await store.readMeta()).changesSinceExport === 0, 'meta defaults');

  check((await store.readRev()) === null, 'no head record at first');
  check((await store.createVault(vaultFields([1]))) === 1, 'a new vault is rev 1');
  check((await store.readRev()) === 1 && sameJson(storedRecord({ idb }, 'head'), { id: 'head', rev: 1 }),
    'the head record holds its rev, for reads that need no file');
  const exists = await errorOf(() => store.createVault(vaultFields([9])));
  check(exists && exists.code === 'vault_exists' && sameBytes(storedRecordOf(idb).kdbx, [1]), 'a second vault is refused');

  const logBefore = idb.log.length;
  check((await store.commitKdbx({ expectedRev: 1, kdbx: bufferOf(Buffer.from([2])), now: clock.now + 1 })) === 2, 'a new file is rev 2');
  const commits = idb.log.slice(logBefore);
  // The head record is written, never read, in the same transaction.
  check(commits.length === 1 && commits[0].mode === 'readwrite' && commits[0].outcome === 'complete'
      && sameJson(commits[0].ops, ['get', 'get', 'put', 'put', 'put']), 'a commit is one readwrite transaction (vault, head and meta)');
  check((await store.readRev()) === 2, 'and moves the head to rev 2');
  const storeLog = idb.log.slice(storeLogStart);
  check(storeLog.filter((t) => t.mode === 'readwrite').every((t) => t.durability === 'strict')
      && storeLog.filter((t) => t.mode === 'readwrite').length >= 2, 'every write asks for strict durability');
  await store.commitKdbx({ expectedRev: 2, kdbx: bufferOf(Buffer.from([3])), now: clock.now + 2 });
  await store.commitKdbx({ expectedRev: 3, kdbx: bufferOf(Buffer.from([4])), now: clock.now + 3 });
  let record = storedRecordOf(idb);
  check(record.rev === 4 && sameBytes(record.kdbx, [4]) && sameJson(record.previous.map((g) => g.rev), [3, 2])
      && sameBytes(record.previous[0].kdbx, [3]) && sameBytes(record.previous[1].kdbx, [2]) && record.previous[0].savedAt === clock.now + 2,
    'two earlier generations are kept, newest first, with when they were saved');
  check((await store.readMeta()).changesSinceExport === 3, 'each commit counts a change since the last export');

  const stale = await errorOf(() => store.commitKdbx({ expectedRev: 2, kdbx: bufferOf(Buffer.from([7])), now: clock.now }));
  check(stale && stale.code === 'vault_conflict' && storedRecordOf(idb).rev === 4, 'a commit over a stale rev is vault_conflict and changes nothing');
  await store.commitKdbx({ expectedRev: 4, kdbx: bufferOf(Buffer.from([5])), now: clock.now, skipRevs: [4] });
  record = storedRecordOf(idb);
  check(record.rev === 5 && sameJson(record.previous.map((g) => g.rev), [3, 2]), 'generations in skipRevs are not kept');

  await store.commitWrap({ expectedRev: 5, kdf: Object.assign({}, record.kdf, { salt: 'bmV3c2FsdG5ld3NhbHQ=' }), wrap: { iv: 'bmV3aXZuZXdpdm5l', ct: 'bmV3' }, pinLength: 8, now: clock.now + 9 });
  const rewrapped = storedRecordOf(idb);
  check(rewrapped.rev === 6 && rewrapped.pinLength === 8 && rewrapped.wrap.ct === 'bmV3' && sameBytes(rewrapped.kdbx, [5])
      && sameJson(rewrapped.previous.map((g) => g.rev), [3, 2]) && rewrapped.updatedAt === clock.now + 9, 'a rewrap keeps the file and its generations');
  check(rewrapped.kdbxSavedAt === clock.now, 'a rewrap keeps when the file was saved');
  check((await store.readRev()) === 6, 'a rewrap moves the head too');

  const metaBefore = await store.readMeta();
  idb.failNext('put', 'UnknownError');
  const putFailed = await errorOf(() => store.commitKdbx({ expectedRev: 6, kdbx: bufferOf(Buffer.from([8])), now: clock.now }));
  check(putFailed && putFailed.code === 'vault_storage_error' && putFailed.reason === 'unavailable'
      && storedRecordOf(idb).rev === 6 && sameJson(await store.readMeta(), metaBefore), 'a failed put changes neither the vault nor meta');
  idb.failNext('commit', 'QuotaExceededError');
  const quota = await errorOf(() => store.commitKdbx({ expectedRev: 6, kdbx: bufferOf(Buffer.from([8])), now: clock.now }));
  check(quota && quota.code === 'vault_storage_error' && quota.reason === 'quota' && storedRecordOf(idb).rev === 6,
    'a full disk at commit is vault_storage_error (quota) and changes nothing');
  await store.commitKdbx({ expectedRev: 6, kdbx: bufferOf(Buffer.from([6])), now: clock.now + 20 });
  const afterRewrap = storedRecordOf(idb);
  check(afterRewrap.previous[0].rev === 6 && afterRewrap.previous[0].savedAt === clock.now && afterRewrap.kdbxSavedAt === clock.now + 20,
    'the rewrapped file moves to previous with the time it was saved, not the time of the rewrap');
  idb.failNext('get', 'UnknownError');
  const readFailed = await errorOf(() => store.readVault());
  check(readFailed && readFailed.code === 'vault_storage_error', 'a failed read is vault_storage_error');

  await store.writeThrottle({ failures: 3, lockedUntil: 77, extra: 'x' });
  check(sameJson(storedRecord({ idb }, 'throttle'), { id: 'throttle', failures: 3, lockedUntil: 77 }), 'the throttle record');
  check(sameJson(await store.readLegacyThrottle(), { failures: 0, lockedUntil: 0 }), 'no tries of the earlier vault\'s PIN at first');
  const throttleWrites = idb.log.length;
  await store.writeThrottle({ failures: 4, lockedUntil: 0 }, { failures: 2, lockedUntil: 5 });
  check(sameJson(storedRecord({ idb }, 'throttle'), { id: 'throttle', failures: 4, lockedUntil: 0 })
      && sameJson(storedRecord({ idb }, 'legacyThrottle'), { id: 'legacyThrottle', failures: 2, lockedUntil: 5 })
      && idb.log.slice(throttleWrites).filter((entry) => entry.mode === 'readwrite').length === 1,
  'with a second count, both records are written in one transaction');
  await store.writeThrottle(null, { failures: 1, lockedUntil: 0 });
  check(storedRecord({ idb }, 'throttle').failures === 4 && sameJson(await store.readLegacyThrottle(), { failures: 1, lockedUntil: 0 }),
    'null leaves the first as stored');
  await store.updateMeta((meta) => Object.assign(meta, { restored: { rev: 4, savedAt: 11, detectedAt: 12, extra: 'x' } }));
  check(sameJson(plain(await store.readMeta()).restored, { rev: 4, savedAt: 11, detectedAt: 12, acknowledgedAt: 0, replacedAt: 0 }),
    'meta keeps the restore notice');
  const unseen = storedRecordOf(idb).rev;
  await store.commitKdbx({ expectedRev: unseen, kdbx: bufferOf(Buffer.from([9])), now: clock.now + 30 });
  check(plain(await store.readMeta()).restored.rev === 4, 'a new file keeps a notice the person has not seen');
  check(plain(await store.readMeta()).restored.replacedAt === clock.now + 30,
    'and marks it replaced: the file it is about is gone, so a later fallback is a new loss');
  await store.commitKdbx({ expectedRev: unseen + 1, kdbx: bufferOf(Buffer.from([9, 1])), now: clock.now + 31 });
  check(plain(await store.readMeta()).restored.replacedAt === clock.now + 30, 'the next new file keeps when it was first replaced');
  await store.updateMeta((meta) => Object.assign(meta, { restored: Object.assign(meta.restored, { acknowledgedAt: 13, replacedAt: 0 }) }));
  check(plain(await store.readMeta()).restored.acknowledgedAt === 13, 'and keeps when it was seen');
  await store.commitWrap({ expectedRev: unseen + 2, kdf: storedRecordOf(idb).kdf, wrap: storedRecordOf(idb).wrap, pinLength: 8, now: clock.now + 32 });
  check(plain(await store.readMeta()).restored.acknowledgedAt === 13 && plain(await store.readMeta()).restored.replacedAt === 0,
    'a rewrap keeps a seen notice and replaces nothing (the file is the same)');
  await store.commitKdbx({ expectedRev: unseen + 3, kdbx: bufferOf(Buffer.from([10])), now: clock.now + 33 });
  check(plain(await store.readMeta()).restored === null, 'the next new file clears a seen notice');
  await store.updateMeta((meta) => Object.assign(meta, { restored: { rev: 'x' } }));
  check(plain(await store.readMeta()).restored === null, 'a damaged restore notice reads as none');
  const groupA = 'aa'.repeat(16);
  const groupB = 'bb'.repeat(16);
  await store.updateMeta((meta) => Object.assign(meta, {
    idleLockMinutes: 15, lastExportAt: 5, autoEnabled: { enableLogin: 9 }, restored: { rev: 4 }, legacySettledAt: 7, legacyPinKeptAt: 8,
    agentDeniedGroups: [groupA, groupA.toUpperCase(), 'not-a-group', 7, groupB],
  }));
  check(plain(await store.readMeta()).legacySettledAt === 7, 'meta keeps when the earlier vault settled');
  check(plain(await store.readMeta()).legacyPinKeptAt === 8, "meta keeps when the vault took the earlier vault's PIN");
  check(sameJson(plain(await store.readMeta()).agentDeniedGroups, [groupA, groupB]),
    'meta keeps the groups agents may not use, as distinct lowercase ids, and nothing else in that list');
  await store.updateMeta((meta) => Object.assign(meta, { pendingExport: { at: 21, changes: 3.7, file: 'x', id: 'A'.repeat(32) } }));
  check(sameJson(plain(await store.readMeta()).pendingExport, { at: 21, changes: 3, id: '' }),
    'meta keeps an export the page has not saved yet, and only its time, count and a well-formed id');
  await store.updateMeta((meta) => Object.assign(meta, { pendingExport: { at: 21, changes: 3, id: 'a'.repeat(32) } }));
  check(plain(await store.readMeta()).pendingExport.id === 'a'.repeat(32), 'an id of 32 lowercase hex characters is kept');
  await store.updateMeta((meta) => Object.assign(meta, { pendingExport: { changes: 2 } }));
  check(plain(await store.readMeta()).pendingExport === null, 'one with no time reads as none');
  await store.updateMeta((meta) => Object.assign(meta, { pendingExport: { at: 22, changes: 0 } }));
  await store.deleteVault();
  check(sameJson(idb.keys(DB, STORE).sort(), ['legacyThrottle', 'meta']) && sameJson(plain(await store.readMeta()), {
    id: 'meta', lastExportAt: 0, changesSinceExport: 0, autoEnabled: {}, idleLockMinutes: 15, restored: null, legacySettledAt: 0, legacyPinKeptAt: 0,
    agentDeniedGroups: [], pendingExport: null,
  }), "deleting the vault removes it, its head and the throttle, keeps the earlier vault's own count, and meta keeps only the idle lock");
  check((await store.readRev()) === null, 'with no head left');

  // Another context asking to upgrade or delete the database: the store
  // closes its connection so that can go ahead, and opens a new one on
  // the next call.
  const opens = idb.openCount();
  check(idb.versionChange(DB) >= 1 && !idb.hasOpenConnection(DB), 'a versionchange closes the connection');
  check((await store.readMeta()).idleLockMinutes === 15 && idb.openCount() === opens + 1 && idb.hasOpenConnection(DB),
    'the next call opens the database again');

  idb.write(DB, STORE, { id: 'vault', format: 1, rev: 3, kdf: {}, kdbx: bufferOf(Buffer.from([1])) });
  const corrupt = await errorOf(() => store.readVault());
  check(corrupt && corrupt.code === 'vault_storage_error' && corrupt.reason === 'corrupt', 'a damaged vault record is vault_storage_error (corrupt)');
  const checked = storeApi.checkVaultRecord(Object.assign(storedRecordOf(idb) || {}, {
    wrap: { iv: 'a', ct: 'b' }, previous: [{ rev: 2, kdbx: bufferOf(Buffer.from([1])) }, { rev: 'x' }, null, { rev: 1 }],
  }));
  check(sameJson(checked.previous.map((g) => g.rev), [2]), 'damaged generations are left out of previous');

  const brokenOpen = createFakeIndexedDb();
  brokenOpen.failNext('open', 'UnknownError');
  const brokenStore = storeApi.createStore(storeApi.createIndexedDbBackend({ indexedDB: brokenOpen }));
  const openFailed = await errorOf(() => brokenStore.readVault());
  check(openFailed && openFailed.code === 'vault_storage_error' && (await brokenStore.readVault()) === null,
    'a database that would not open is tried again on the next call');
  const missing = storeApi.createStore(storeApi.createIndexedDbBackend({ indexedDB: {} }));
  const noIdb = await errorOf(() => missing.readVault());
  check(noIdb && noIdb.code === 'vault_storage_error' && noIdb.reason === 'unavailable', 'no IndexedDB is vault_storage_error (unavailable)');

  const memory = storeApi.createMemoryBackend();
  const memoryStore = storeApi.createStore(memory);
  await memoryStore.createVault(vaultFields([1]));
  await memoryStore.commitKdbx({ expectedRev: 1, kdbx: bufferOf(Buffer.from([2])), now: clock.now });
  const memConflict = await errorOf(() => memoryStore.commitKdbx({ expectedRev: 1, kdbx: bufferOf(Buffer.from([3])), now: clock.now }));
  const fromMemory = await memoryStore.readVault();
  fromMemory.rev = 99;
  check(memConflict && memConflict.code === 'vault_conflict' && memory.records.get('vault').rev === 2
      && sameJson((await memoryStore.readVault()).previous.map((g) => g.rev), [1]), 'the memory backend keeps copies and compares and swaps too');
}

function storedRecordOf(idb) {
  return idb.read(DB, STORE, 'vault');
}

// ---- 4. Service ----------------------------------------------------------

async function checkNoVault() {
  console.log('\n--- no vault yet ---');
  const harness = makeHarness();
  const vault = harness.service;
  const status = plain(await vault.status());
  check(status.ok && status.state === 'none' && status.pinLength === null && status.attemptsLeft === 5 && !('counts' in status),
    'status: none, no counts');
  check(sameJson(plain(await vault.listLogins()), { ok: true, logins: [], state: 'none' })
      && sameJson(plain(await vault.listCards()), { ok: true, cards: [], state: 'none' }), 'lists are empty successes');
  for (const [name, call] of [
    ['resolveLogin', () => vault.resolveLogin('https://example.com/')],
    ['describeCard', () => vault.describeCard('0'.repeat(32))],
    ['resolveCard', () => vault.resolveCard('0'.repeat(32))],
    ['saveLogin', () => vault.saveLogin('https://example.com', { username: 'a', password: 'b' })],
    ['saveCard', () => vault.saveCard({ cardNumber: '4242424242424242', expiryMonth: '1', expiryYear: '2030' })],
    ['unlock', () => vault.unlock('123456')],
    ['changePin', () => vault.changePin('123456', '654321')],
  ]) {
    check(errorCode(await call()) === 'vault_not_configured', name + ' is vault_not_configured');
  }
  check((await vault.lock()).state === 'none', 'lock with no vault reads none');
  check(!harness.idb.databases.has(DB) || !harness.idb.keys(DB, STORE).includes('vault'), 'nothing makes a vault but setup');

  const legacy = { present: true, pinProtected: true, pinLength: 4, passphrase: false, logins: 2, cards: 1 };
  const old = makeHarness({ legacySummary: async () => legacy });
  const oldStatus = plain(await old.service.status());
  check(oldStatus.state === 'legacy' && oldStatus.pinLength === 4 && sameJson(oldStatus.legacy, legacy), 'an earlier vault reads as legacy');
  const oldResolve = plain(await old.service.resolveLogin('https://example.com/'));
  check(oldResolve.errorCode === 'vault_locked' && oldResolve.legacy === true
      && errorCode(await old.service.listLogins()) === 'vault_locked', 'with an earlier vault, agents are told the vault is locked');
  // Converting it needs its reader (tests/vault-legacy-conversion.test.js
  // runs the real one); without it, unlock cannot convert anything.
  const oldUnlock = plain(await old.service.unlock('1234'));
  check(oldUnlock.errorCode === 'vault_unavailable' && !old.idb.keys(DB, STORE).includes('vault'),
    'unlock without the earlier vault\'s reader is vault_unavailable and makes no vault');
}

async function checkSetupUnlockLock() {
  console.log('\n--- setup, unlock, lock ---');
  const harness = makeHarness();
  const vault = harness.service;
  for (const pin of ['1234', '1234567', 123456, '12a456', '']) {
    check(plain(await vault.setup(pin)).reason === 'pin', 'setup refuses the PIN ' + JSON.stringify(pin));
  }
  check(!harness.idb.databases.has(DB) || !harness.idb.keys(DB, STORE).includes('vault'), 'a refused setup stores nothing');

  const made = plain(await vault.setup('123456'));
  check(made.ok && made.state === 'unlocked' && made.created && made.pinLength === 6 && made.rev === 1, 'setup makes an unlocked vault');
  check(sameJson(sortedKeys(harness.chrome.storage.session.snapshot()), ['fsbVaultKey']) && sessionKey(harness).length === 32,
    'session storage holds fsbVaultKey alone, a 32-byte key');
  const record = storedVault(harness);
  check(record.id === 'vault' && record.format === 1 && record.rev === 1 && record.pinLength === 6
      && record.createdAt === clock.now && record.updatedAt === clock.now && sameJson(record.previous, []),
    'the vault record: format 1, rev 1, the PIN length, no earlier generations');
  check(sameJson(Object.assign({}, record.kdf, { salt: undefined }), { name: 'argon2id', memKiB: 64, iterations: 2, parallelism: 1, version: 19 })
      && Buffer.from(record.kdf.salt, 'base64').length === 16, 'the record keeps its Argon2id settings and salt');
  check(Buffer.from(record.wrap.iv, 'base64').length === 12 && Buffer.from(record.wrap.ct, 'base64').length === 48, 'the record keeps the wrap');
  const header = engine.inspectHeader(record.kdbx);
  const db = await openStored(harness);
  check(header.version === '4.0' && header.kdf.name === 'aes' && header.kdf.rounds === 1 && db.meta.name === 'FSB vault',
    "the stored file is KDBX 4.0, AES-KDF at one round, opened by the session's vault key");
  check(sameBytes(await keys.openWrap('123456', record), sessionKey(harness)), 'the PIN unwraps the same vault key');
  check(errorCode(await vault.setup('654321')) === 'vault_exists', 'a second setup is vault_exists');
  const status = plain(await vault.status());
  check(status.state === 'unlocked' && status.rev === 1 && status.pinLength === 6 && status.counts.logins === 0 && status.counts.total === 0,
    'status: unlocked, with counts');

  await vault.saveLogin('https://example.com', { username: 'ann', password: 'pw-ann' });
  const restarted = harness.start();
  check((await restarted.listLogins()).logins.length === 1 && (await restarted.status()).state === 'unlocked',
    'after a worker restart the vault opens again from the session key, without the PIN');

  const runs = argon2.runs;
  const locked = plain(await restarted.lock());
  check(locked.ok && locked.state === 'locked' && harness.chrome.storage.session.data.size === 0, 'lock removes the session key');
  check((await restarted.status()).state === 'locked', 'status: locked');
  for (const [name, call] of [
    ['listLogins', () => restarted.listLogins()],
    ['listCards', () => restarted.listCards()],
    ['resolveLogin', () => restarted.resolveLogin('https://example.com/')],
    ['describeCard', () => restarted.describeCard('0'.repeat(32))],
    ['saveLogin', () => restarted.saveLogin('https://example.com', { username: 'b', password: 'c' })],
    ['saveCard', () => restarted.saveCard({ cardNumber: '4242424242424242', expiryMonth: '1', expiryYear: '2030' })],
  ]) {
    check(errorCode(await call()) === 'vault_locked', name + ' is vault_locked');
  }
  check((await harness.start().status()).state === 'locked', 'still locked after a restart');
  const vault2 = harness.service;

  const wrong = plain(await vault2.unlock('654321'));
  check(wrong.errorCode === 'vault_bad_pin' && wrong.attemptsLeft === 4 && wrong.retryAfterMs === 0, 'a wrong PIN: 4 tries left');
  const shortPin = plain(await vault2.unlock('1234'));
  check(shortPin.errorCode === 'invalid_request' && (await vault2.status()).attemptsLeft === 4,
    'a PIN of the wrong length is refused without counting');
  const opened = plain(await vault2.unlock('123456'));
  check(opened.ok && opened.state === 'unlocked' && opened.pinLength === 6 && (await vault2.status()).attemptsLeft === 5,
    'the right PIN unlocks and clears the count');
  check(sameBytes(sessionKey(harness), await keys.openWrap('123456', storedVault(harness))), 'the same vault key is back in session');
  check((await vault2.resolveLogin('https://example.com/')).login.password === 'pw-ann', 'the vault works after unlocking');
  const runsBeforeAgain = argon2.runs;
  check((await vault2.unlock('123456')).alreadyUnlocked === true && argon2.runs === runsBeforeAgain,
    'unlocking an unlocked vault derives nothing');
  check(argon2.runs > runs, 'unlocking ran Argon2');
}

async function checkThrottle() {
  console.log('\n--- wrong-PIN throttle ---');
  const harness = makeHarness();
  const vault = harness.service;
  await vault.setup('123456');
  await vault.saveLogin('https://example.com', { username: 'ann', password: 'pw-ann' });
  await vault.lock();

  // The try is stored before the key is derived, so a worker stopped
  // halfway through still counts it.
  let duringDerivation = null;
  argon2.onRun = () => {
    argon2.onRun = null;
    duringDerivation = storedRecord(harness, 'throttle');
  };
  const sentBefore = messages(harness).length;
  for (let i = 1; i <= 4; i += 1) {
    const result = plain(await vault.unlock('000000'));
    check(result.errorCode === 'vault_bad_pin' && result.attemptsLeft === 5 - i && result.retryAfterMs === 0, `wrong PIN ${i}: no wait`);
  }
  // Open Vault pages hear of every wrong PIN, wherever it was typed, so
  // they show the tries left and a pause without a try of their own.
  check(messages(harness).length === sentBefore + 4
      && messages(harness).slice(sentBefore).every((message) => message.action === 'vaultChanged' && message.rev === storedVault(harness).rev),
    'each wrong PIN sends vaultChanged, with the unchanged rev');
  check(duringDerivation && duringDerivation.failures === 1, 'the first wrong PIN was counted in storage while its key was being derived');
  const fifth = plain(await vault.unlock('000000'));
  check(fifth.errorCode === 'vault_bad_pin' && fifth.attemptsLeft === 0 && fifth.retryAfterMs === 30000, 'the 5th wrong PIN: wait 30 s');
  const runs = argon2.runs;
  const blocked = plain(await vault.unlock('123456'));
  check(blocked.errorCode === 'vault_unlock_throttled' && blocked.retryAfterMs === 30000 && argon2.runs === runs,
    'during the wait even the right PIN is refused, with no key derived');
  check((await vault.status()).state === 'blocked', 'status: blocked');
  clock.now += 10000;
  check((await vault.status()).retryAfterMs === 20000, 'the wait counts down');
  check((await harness.start().status()).state === 'blocked', 'the wait survives a worker restart');
  const after = harness.service;
  check(sameJson(storedRecord(harness, 'throttle'), { id: 'throttle', failures: 5, lockedUntil: clock.now - 10000 + 30000 }),
    'the throttle lives in IndexedDB');
  const changeBlocked = plain(await after.changePin('123456', '87654321'));
  check(changeBlocked.errorCode === 'vault_unlock_throttled', 'Change PIN waits too');

  clock.now += 20000;
  check((await after.status()).state === 'locked', 'after the wait: locked, not blocked');
  let wait = 30000;
  for (const expected of [60000, 120000, 240000, 480000, 900000, 900000]) {
    clock.now += wait;
    const result = plain(await after.unlock('000000'));
    check(result.errorCode === 'vault_bad_pin' && result.retryAfterMs === expected, 'the next wrong PIN waits ' + expected / 1000 + ' s');
    wait = expected;
  }
  clock.now += wait;
  argon2.fault = new Error('out of memory');
  const broken = plain(await after.unlock('000000'));
  const throttleAfterFault = storedRecord(harness, 'throttle');
  check(broken.errorCode === 'vault_unavailable' && throttleAfterFault.failures === 11,
    'a key derivation that fails for another reason does not count');
  const opened = plain(await after.unlock('123456'));
  check(opened.ok && (await after.resolveLogin('https://example.com/')).login.password === 'pw-ann',
    'after eleven wrong PINs the right one still opens everything: nothing is wiped');
  check(sameJson(storedRecord(harness, 'throttle'), { id: 'throttle', failures: 0, lockedUntil: 0 }), 'the right PIN clears the count');

  await after.lock();
  const wrongChange = plain(await after.changePin('000000', '87654321'));
  check(wrongChange.errorCode === 'vault_bad_pin' && wrongChange.attemptsLeft === 4, 'a wrong current PIN in Change PIN counts');
  await after.unlock('123456');
}

async function checkChangePin() {
  console.log('\n--- Change PIN ---');
  const harness = makeHarness();
  const vault = harness.service;
  await vault.setup('123456');
  await vault.saveLogin('https://example.com', { username: 'ann', password: 'pw-ann' });
  await vault.saveLogin('https://example.org', { username: 'ann', password: 'pw-ann' });
  const before = storedVault(harness);
  const keyBefore = sessionKey(harness);

  for (const pin of ['1234', '1234567', 87654321]) {
    check(plain(await vault.changePin('123456', pin)).reason === 'pin', 'a new PIN of ' + JSON.stringify(pin) + ' is refused');
  }
  check(errorCode(await vault.changePin('000000', '87654321')) === 'vault_bad_pin', 'a wrong current PIN is vault_bad_pin');
  const changed = plain(await vault.changePin('123456', '87654321'));
  const after = storedVault(harness);
  check(changed.ok && changed.pinLength === 8 && changed.rev === before.rev + 1 && after.rev === before.rev + 1, 'the PIN changes, as a new rev');
  check(sameBytes(after.kdbx, before.kdbx) && after.previous.length === before.previous.length
      && after.previous.every((g, i) => g.rev === before.previous[i].rev && sameBytes(g.kdbx, before.previous[i].kdbx)),
    'the KDBX file and its earlier generations are byte for byte the same');
  check(after.kdf.salt !== before.kdf.salt && after.wrap.iv !== before.wrap.iv && after.wrap.ct !== before.wrap.ct
      && after.kdf.iterations === before.kdf.iterations && after.kdf.memKiB === before.kdf.memKiB && after.pinLength === 8,
    'only the wrap changes: a new salt, IV and ciphertext, the same cost');
  check(sameBytes(sessionKey(harness), keyBefore) && sameBytes(await keys.openWrap('87654321', after), keyBefore),
    'the vault key stays the same');
  check(!!(await errorOf(() => keys.openWrap('123456', after))), 'the old PIN no longer opens the wrap');
  check(lastRev(harness) === after.rev, 'vaultChanged carries the new rev');
  check((await vault.resolveLogin('https://example.com/')).ok, 'the open vault keeps working');
  const savedAfterChange = plain(await vault.saveLogin('https://example.net', { username: 'ann', password: 'pw-ann' }));
  check(savedAfterChange.ok && storedVault(harness).rev === after.rev + 1, 'and a save on the same worker right after it works');

  await vault.lock();
  check(errorCode(await vault.unlock('123456')) === 'invalid_request', 'a 6-digit PIN is refused for an 8-digit vault');
  check((await vault.unlock('87654321')).ok && (await vault.listLogins()).logins.length === 3, 'the new PIN opens the same logins');
  await vault.lock();
  const whileLocked = plain(await vault.changePin('87654321', '11223344'));
  check(whileLocked.ok && sessionKey(harness) && (await vault.status()).state === 'unlocked', 'Change PIN on a locked vault unlocks it');
}

async function checkReset() {
  console.log('\n--- reset ---');
  const legacyKeys = { 'cred_example.com': { iv: 'x' }, credentialVaultConfig: { salt: 'y' }, enableLogin: false };
  const harness = makeHarness({ local: legacyKeys });
  const vault = harness.service;
  await vault.setup('123456');
  await vault.saveLogin('https://example.com', { username: 'ann', password: 'pw-ann' });
  await vault.setIdleLock(30);
  const keyBefore = sessionKey(harness);
  const reset = plain(await vault.reset());
  check(reset.ok && reset.state === 'none', 'reset: none');
  check(harness.chrome.storage.session.data.size === 0 && sameJson(harness.idb.keys(DB, STORE), ['meta']),
    'the session key, vault and throttle are gone');
  check(storedRecord(harness, 'meta').idleLockMinutes === 30 && storedRecord(harness, 'meta').changesSinceExport === 0,
    'meta keeps the idle lock only');
  const local = harness.chrome.storage.local.snapshot();
  check(sameJson(local['cred_example.com'], legacyKeys['cred_example.com']) && sameJson(local.credentialVaultConfig, legacyKeys.credentialVaultConfig),
    "the earlier vault's entries are left alone");
  check(harness.chrome.alarms.log.some((entry) => entry.op === 'clear' && entry.name === 'fsb-vault-idle-lock'), 'reset clears the idle lock alarm');
  check((await vault.status()).state === 'none' && errorCode(await vault.resolveLogin('https://example.com/')) === 'vault_not_configured',
    'after reset there is no vault');
  const again = plain(await vault.setup('222222'));
  check(again.ok && again.rev === 1 && (await vault.listLogins()).logins.length === 0 && !sameBytes(sessionKey(harness), keyBefore),
    'a new vault after reset is empty, with a new vault key');
  await vault.lock();
  check((await vault.reset()).ok && (await vault.status()).state === 'none', 'a locked vault can be reset (forgotten PIN)');

  const old = makeHarness({ legacySummary: async () => ({ present: true, pinProtected: true, pinLength: 6, logins: 1, cards: 0 }) });
  check((await old.service.setup('123456', { keepLegacy: true })).ok, 'a vault beside a waiting earlier vault');
  check((await old.service.reset()).state === 'legacy', 'reset with an earlier vault left reads legacy');
}

async function checkLogins() {
  console.log('\n--- logins ---');
  const harness = makeHarness();
  const vault = harness.service;
  await vault.setup('123456');
  const T = Date.UTC(2026, 10, 28, 12, 0, 7);

  const revBefore = storedVault(harness).rev;
  const saved = plain(await vault.saveLogin('https://www.example.com/login?next=1', {
    username: 'ann', password: 'pw-ann', otp: 'JBSWY3DPEHPK3PXP', notes: 'secret note', vault: 'ignored',
  }));
  check(saved.ok && saved.created && !saved.updated && /^[0-9a-f]{32}$/.test(saved.id), 'a login is saved');
  check(sameJson(sortedKeys(saved.login), LOGIN_METADATA_KEYS) && saved.login.domain === 'example.com'
      && saved.login.title === 'example.com' && saved.login.group === 'FSB' && saved.login.hasOneTimeCode === true,
    'it answers with the metadata agents see');
  check(hasNoSecret(saved), 'the save answer holds no secret');
  check(storedVault(harness).rev === revBefore + 1 && lastRev(harness) === revBefore + 1, 'one save, one rev, one vaultChanged');
  let db = await openStored(harness);
  let entry = engine.findEntry(db, saved.id);
  check(entry.fields.get('URL') === 'https://example.com' && entry.customData.get('FSB_Match').value === 'exact'
      && entry.fields.get('Password').getText() === 'pw-ann' && /^otpauth:\/\/totp\//.test(entry.fields.get('otp').getText()),
    'stored: the site, this host only (FSB_Match=exact), the password and the otpauth key, protected');

  const resolved = plain(await vault.resolveLogin('https://example.com/account', { time: T }));
  // fields: the login's more fields (PIN, customer number, answers), for
  // the fill worker only (docs/vault-login-types.md).
  check(resolved.ok && resolved.tier === 'exact' && sameJson(sortedKeys(resolved.login), ['fields', 'id', 'oneTimeCode', 'password', 'skipAutoSubmit', 'title', 'username'])
      && sameJson(resolved.login.fields, [])
      && resolved.login.id === saved.id && resolved.login.username === 'ann' && resolved.login.password === 'pw-ann'
      && resolved.login.title === 'example.com' && resolved.login.skipAutoSubmit === false, 'resolveLogin gives the login to fill');
  check(resolved.login.oneTimeCode === totpCode('JBSWY3DPEHPK3PXP', T), 'with the one-time code for that moment (RFC 6238, computed here too)');
  check((await vault.resolveLogin('https://www.example.com/')).ok, 'www. is the same host');
  check(errorCode(await vault.resolveLogin('https://mail.example.com/')) === 'credential_not_found', 'a saved login fills its own host only');
  check(errorCode(await vault.resolveLogin('http://example.com/')) === 'credential_needs_https', 'an https login is never filled on http');
  check(errorCode(await vault.resolveLogin('javascript:alert(1)')) === 'invalid_request', 'only http and https pages');

  const shop = plain(await vault.saveLogin('https://shop.test', { username: 'bo', password: 'pw-bo', allowSubdomains: true }));
  const shopSub = plain(await vault.resolveLogin('https://eu.shop.test/cart'));
  check(shopSub.ok && shopSub.tier === 'subdomain' && shopSub.login.id === shop.id, 'allowSubdomains fills subdomains');
  db = await openStored(harness);
  check(!engine.findEntry(db, shop.id).customData || !engine.findEntry(db, shop.id).customData.has('FSB_Match'), 'and stores no FSB_Match');

  const port = plain(await vault.saveLogin('https://ports.test:8443/x', { username: 'p', password: 'pw-port' }));
  check(port.login.domain === 'ports.test:8443' && (await vault.resolveLogin('https://ports.test:8443/y')).ok
      && errorCode(await vault.resolveLogin('https://ports.test/y')) === 'credential_not_found', 'a port must match');
  const lan = plain(await vault.saveLogin('http://router.local/admin', { username: 'admin', password: 'pw-port' }));
  check(lan.ok && (await vault.resolveLogin('http://router.local/')).login.id === lan.id, 'a local-network login over http');

  const one = plain(await vault.saveLogin('https://two.test', { username: 'one', password: 'pw-one' }));
  const two = plain(await vault.saveLogin('https://two.test', { username: 'two', password: 'pw-two' }));
  const several = plain(await vault.resolveLogin('https://two.test/', { requireUnique: true }));
  check(several.errorCode === 'multiple_credentials' && several.candidates.length === 2
      && several.candidates.every((c) => sameJson(sortedKeys(c), ['group', 'id', 'title', 'username']) && c.group === 'FSB')
      && hasNoSecret(several), 'requireUnique: several matches are candidates { id, title, username, group }, no secret');
  check((await vault.resolveLogin('https://two.test/')).ok, 'without requireUnique the best match fills');
  check((await vault.resolveLogin('https://two.test/', { itemId: two.id, requireUnique: true })).login.username === 'two'
      && (await vault.resolveLogin('https://two.test/', { itemId: one.id.toUpperCase() })).login.username === 'one', 'itemId picks one');
  check(errorCode(await vault.resolveLogin('https://two.test/', { itemId: saved.id })) === 'credential_domain_mismatch',
    "another site's login is credential_domain_mismatch");
  check(errorCode(await vault.resolveLogin('https://two.test/', { itemId: 'f'.repeat(32) })) === 'credential_not_found', 'an unknown id');

  const resaved = plain(await vault.saveLogin('https://example.com/other', { username: 'ann', password: 'pw-ann-2' }));
  check(resaved.ok && resaved.updated && !resaved.created && resaved.id === saved.id, 'saving the same site and user name updates that login');
  const afterResave = plain(await vault.resolveLogin('https://example.com/', { time: T }));
  db = await openStored(harness);
  entry = engine.findEntry(db, saved.id);
  check(afterResave.login.password === 'pw-ann-2' && afterResave.login.oneTimeCode === totpCode('JBSWY3DPEHPK3PXP', T)
      && entry.customData.get('FSB_Match').value === 'exact' && entry.history.length === 1
      && entry.history[0].fields.get('Password').getText() === 'pw-ann', 'the old password goes to history; the code and match stay');
  check(plain(await vault.saveLogin('https://example.com', { username: 'other', password: 'pw-ann' })).created, 'another user name is a new login');

  const revBeforeRefusals = storedVault(harness).rev;
  const sentBeforeRefusals = messages(harness).length;
  check(plain(await vault.saveLogin('ftp://x.test', { password: 'x' })).reason === 'url', 'a site that is not http(s) is refused');
  // A login needs something to sign in with, not a password as such: a
  // PIN-only login is one (docs/vault-login-types.md).
  check(plain(await vault.saveLogin('https://x.test', {})).reason === 'empty'
      && plain(await vault.saveLogin('https://x.test', { username: '  ', password: '', fields: [{ role: 'pin', value: ' ' }] })).reason === 'empty',
  'an empty login is refused');
  check(plain(await vault.saveLogin('https://x.test', { username: 'x', password: 'x', otp: 'not a key!' })).reason === 'otp', 'a bad one-time-code key is refused');
  check(plain(await vault.saveLogin('https://x.test', { username: { a: 1 }, password: 'x' })).errorCode === 'invalid_request', 'a user name must be text');
  check(storedVault(harness).rev === revBeforeRefusals && messages(harness).length === sentBeforeRefusals, 'refused saves store and announce nothing');

  const pageList = plain(await vault.listLogins({ forVaultPage: true }));
  const pageEntry = pageList.logins.find((l) => l.id === saved.id);
  check(pageEntry && pageEntry.hiddenFromAgents === false && pageEntry.exactOnly === true && typeof pageEntry.modified === 'number'
      && pageList.logins.find((l) => l.id === shop.id).exactOnly === false, 'the Vault page list adds hiddenFromAgents, exactOnly and modified');
  const agentList = plain(await vault.listLogins());
  check(agentList.logins.every((l) => sameJson(sortedKeys(l), LOGIN_METADATA_KEYS)) && hasNoSecret(agentList), 'the agent list is metadata only');

  check(errorCode(await vault.updateLogin(saved.id, { username: 'ann2', expectedModified: 1 })) === 'vault_conflict',
    'an edit against an older copy is vault_conflict');
  const updated = plain(await vault.updateLogin(saved.id, { username: 'ann2', expectedModified: pageEntry.modified, title: 'Example' }));
  check(updated.ok && updated.login.username === 'ann2' && updated.login.title === 'Example', 'updateLogin edits');
  db = await openStored(harness);
  check(engine.findEntry(db, saved.id).history.length === 2, 'and keeps the old values in history');
  check(errorCode(await vault.updateLogin('f'.repeat(32), { username: 'x' })) === 'credential_not_found'
      && errorCode(await vault.updateLogin('not-an-id', { username: 'x' })) === 'credential_not_found', 'updateLogin of an unknown id');

  const deleted = plain(await vault.deleteLogin(saved.id));
  check(deleted.ok && deleted.deleted && !(await vault.listLogins()).logins.some((l) => l.id === saved.id), 'deleteLogin removes it');
  db = await openStored(harness);
  check(engine.findEntry(db, saved.id) === null, 'for good: not in the Recycle Bin either');
  check(errorCode(await vault.deleteLogin(saved.id)) === 'credential_not_found', 'deleting again is credential_not_found');
  return harness;
}

async function checkCards() {
  console.log('\n--- cards ---');
  const harness = makeHarness();
  const vault = harness.service;
  await vault.setup('123456');
  const login = plain(await vault.saveLogin('https://example.com', { username: 'ann', password: 'pw-ann' }));
  const saved = plain(await vault.saveCard({
    cardNumber: '4242 4242 4242 4242', expiryMonth: '7', expiryYear: '2031', cvv: '123', cardholderName: 'Ann Example',
    addressLine1: '1 Main St', city: 'Springfield', postalCode: '12345', country: 'US',
  }));
  check(saved.ok && sameJson(sortedKeys(saved.card), CARD_METADATA_KEYS) && saved.card.last4 === '4242' && saved.card.cardBrand === 'visa'
      && saved.card.expiryMonth === '07' && saved.card.expiryYearLast2 === '31' && saved.card.cardholderName === 'Ann Example',
    'a card is saved and answers with its metadata');
  check(hasNoSecret(saved) && !JSON.stringify(saved).includes('"123"'), 'no card number or CVV in the answer');
  const listed = plain(await vault.listCards());
  check(listed.cards.length === 1 && hasNoSecret(listed), 'listCards');
  const described = plain(await vault.describeCard(saved.id));
  check(described.ok && sameJson(sortedKeys(described.card), CARD_METADATA_KEYS) && hasNoSecret(described), 'describeCard: metadata only');
  check(errorCode(await vault.resolveCard(saved.id)) === 'payment_not_approved', 'reading card details requires an approval revision');
  const resolved = plain(await vault.resolveCard(saved.id, described.revision));
  check(resolved.ok && resolved.details.cardNumber === '4242424242424242' && resolved.details.cvv === '123'
      && resolved.details.expiryMonth === '07' && resolved.details.expiryYear === '2031' && resolved.details.cardholderName === 'Ann Example'
      && sameJson(resolved.details.billingAddress, { line1: '1 Main St', line2: '', city: 'Springfield', region: '', postalCode: '12345', country: 'US' }),
    'resolveCard gives what fillPaymentFields takes');

  const edited = plain(await vault.updateCard(saved.id, { expiryMonth: '8', expiryYear: '2032' }));
  check(edited.ok && edited.card.expiryMonth === '08' && edited.card.expiryYearLast2 === '32'
      && (await vault.resolveCard(saved.id, (await vault.describeCard(saved.id)).revision)).details.cvv === '123', 'updateCard changes the expiry and keeps the rest');
  const rev = storedVault(harness).rev;
  check(plain(await vault.updateCard(saved.id, { cardNumber: '4242 4242 4242 4241' })).reason === 'cardNumber'
      && storedVault(harness).rev === rev && (await vault.describeCard(saved.id)).card.last4 === '4242', 'a bad number changes nothing');
  check(plain(await vault.saveCard({ cardNumber: '4111111111111111' })).reason === 'expiry', 'a card needs an expiry');
  check(errorCode(await vault.updateLogin(saved.id, { username: 'x' })) === 'credential_not_found'
      && errorCode(await vault.updateCard(login.id, { cvv: '999' })) === 'payment_method_not_found'
      && errorCode(await vault.resolveCard(login.id)) === 'payment_method_not_found', 'logins and cards are never mixed up');
  const page = plain(await vault.listCards({ forVaultPage: true }));
  check(page.cards[0].hiddenFromAgents === false && typeof page.cards[0].modified === 'number', 'the Vault page card list');

  check((await vault.deleteCard(saved.id)).ok, 'deleteCard');
  check(errorCode(await vault.describeCard(saved.id)) === 'payment_method_not_found'
      && errorCode(await vault.resolveCard(saved.id)) === 'payment_method_not_found'
      && errorCode(await vault.deleteCard(saved.id)) === 'payment_method_not_found', 'a deleted card is payment_method_not_found');
}

async function checkHiddenAndBinned() {
  console.log('\n--- BrowserHideEntry, BrowserSkipAutoSubmit, Recycle Bin ---');
  const harness = makeHarness();
  const vault = harness.service;
  await vault.setup('123456');
  const hidden = plain(await vault.saveLogin('https://hidden.test', { username: 'h', password: 'pw-one' }));
  const skip = plain(await vault.saveLogin('https://skip.test', { username: 's', password: 'pw-two' }));
  const binned = plain(await vault.saveLogin('https://bin.test', { username: 'b', password: 'pw-bo' }));
  const card = plain(await vault.saveCard({ cardNumber: '4242424242424242', expiryMonth: '1', expiryYear: '2030' }));

  const db = await openStored(harness);
  setCustomData(engine.findEntry(db, hidden.id), 'BrowserHideEntry', 'true');
  setCustomData(engine.findEntry(db, skip.id), 'BrowserSkipAutoSubmit', 'true');
  setCustomData(engine.findEntry(db, card.id), 'BrowserHideEntry', 'true');
  db.move(engine.findEntry(db, binned.id), engine.recycleBin(db));
  await commitStored(harness, db);

  const late = plain(await vault.saveLogin('https://late.test', { username: 'l', password: 'pw-one' }));
  check(late.ok && storedVault(harness).rev === 7,
    'a save after another writer changed the vault opens the stored revision first, so both changes are kept');
  for (const [label, service] of [['the same worker', vault], ['a restarted worker', harness.start()]]) {
    const agents = plain(await service.listLogins());
    const page = plain(await service.listLogins({ forVaultPage: true }));
    check(sameJson(agents.logins.map((l) => l.id).sort(), [skip.id, late.id].sort()), label + ': agents never see hidden or binned logins');
    check(page.logins.some((l) => l.id === hidden.id && l.hiddenFromAgents === true) && !page.logins.some((l) => l.id === binned.id),
      label + ': the Vault page shows hidden logins, tagged, but nothing in the Recycle Bin');
  }
  const service = harness.service;
  check(errorCode(await service.resolveLogin('https://hidden.test/')) === 'credential_not_found'
      && errorCode(await service.resolveLogin('https://hidden.test/', { itemId: hidden.id })) === 'credential_not_found',
    'a BrowserHideEntry login never fills');
  check(errorCode(await service.resolveLogin('https://bin.test/')) === 'credential_not_found', 'a login in the Recycle Bin never fills');
  const skipped = plain(await service.resolveLogin('https://skip.test/'));
  check(skipped.ok && skipped.login.skipAutoSubmit === true, 'BrowserSkipAutoSubmit is passed on');
  check((await service.listCards()).cards.length === 0 && (await service.listCards({ forVaultPage: true })).cards[0].hiddenFromAgents === true
      && errorCode(await service.describeCard(card.id)) === 'payment_method_not_found'
      && errorCode(await service.resolveCard(card.id)) === 'payment_method_not_found', 'a hidden card is never offered or filled');
  const counts = (await service.status()).counts;
  check(counts.hidden === 2 && counts.recycleBin === 1 && counts.logins === 3 && counts.cards === 1, 'status counts hidden and binned entries');
  // Saving the same site and user name again never updates a hidden login,
  // which would still never fill: a new one is saved beside it.
  const again = plain(await service.saveLogin('https://hidden.test', { username: 'h', password: 'pw-two' }));
  check(again.ok && again.created && again.id !== hidden.id && (await service.resolveLogin('https://hidden.test/')).login.password === 'pw-two',
    'a typed save for a hidden login saves a new login that fills');
  const hiddenNow = engine.findEntry(await openStored(harness), hidden.id);
  check(hiddenNow && hiddenNow.history.length === 0 && hiddenNow.fields.get('Password').getText() === 'pw-one',
    'and leaves the hidden one, and its history, as they were');
  check(errorCode(await service.updateLogin(binned.id, { username: 'x' })) === 'credential_not_found', 'a binned login cannot be edited');
  check((await service.deleteLogin(hidden.id)).ok, 'a hidden login can be deleted from the Vault page');
}

async function checkReadsSkipFiles() {
  console.log('\n--- reads while the open copy is current read no file ---');
  const harness = makeHarness();
  const vault = harness.service;
  await vault.setup('123456');
  const ann = plain(await vault.saveLogin('https://ann.test', { username: 'ann', password: 'pw-ann' }));
  let fullReads = 0;
  const realRead = harness.store.readVault;
  harness.store.readVault = () => {
    fullReads += 1;
    return realRead();
  };
  for (let i = 0; i < 3; i += 1) {
    await vault.resolveLogin('https://ann.test/');
    await vault.listLogins();
  }
  check(fullReads === 0, 'fills and lists on an open copy at the stored revision read the small head record, not the files');
  const db = await openStored(harness);
  engine.findEntry(db, ann.id).fields.set('UserName', 'ann-edited');
  await commitStored(harness, db);
  const seen = plain(await vault.resolveLogin('https://ann.test/'));
  check(fullReads === 1 && seen.ok && seen.login.username === 'ann-edited',
    'after another writer stores a new revision, the next read opens it');
  harness.chrome.storage.session.data.delete('fsbVaultKey');
  check(errorCode(await vault.resolveLogin('https://ann.test/')) === 'vault_locked', 'with the session key gone, the vault reads locked');
  harness.store.readVault = realRead;
  await vault.unlock('123456');
  harness.idb.write(DB, STORE, { id: 'head' });
  check((await vault.resolveLogin('https://ann.test/')).ok, 'a head record that holds no rev means reading the vault record');
}

async function checkSerializedWrites() {
  console.log('\n--- one write at a time ---');
  let inFlight = 0;
  let most = 0;
  const slowEngine = Object.assign({}, engine, {
    async saveInternal(db) {
      inFlight += 1;
      most = Math.max(most, inFlight);
      await new Promise((resolve) => setTimeout(resolve, 3));
      try {
        return await engine.saveInternal(db);
      } finally {
        inFlight -= 1;
      }
    },
  });
  const harness = makeHarness({ service: { engine: slowEngine } });
  const vault = harness.service;
  await vault.setup('123456');
  const sentBefore = messages(harness).length;
  const calls = [];
  for (let i = 0; i < 6; i += 1) {
    calls.push(vault.saveLogin('https://site' + i + '.test', { username: 'u' + i, password: 'pw-one' }));
    if (i === 2) calls.push(vault.listLogins());
  }
  const results = await Promise.all(calls.map((call) => call.then(plain)));
  const saves = results.filter((r) => 'id' in r);
  check(results.every((r) => r.ok) && new Set(saves.map((r) => r.id)).size === 6, 'six saves at once all succeed');
  check(most === 1, 'saves never overlap');
  check(results[3].logins.length === 3, 'a read queued between them sees exactly the saves before it');
  check(storedVault(harness).rev === 7 && sameJson(messages(harness).slice(sentBefore).map((m) => m.rev), [2, 3, 4, 5, 6, 7]),
    'revisions go up by one per save, announced in order');
  check((await vault.listLogins()).logins.length === 6, 'nothing is lost');

  // A write that lands after the save read the vault and before it is
  // stored is still refused: the store compares and swaps on rev.
  let race = null;
  const racingEngine = Object.assign({}, engine, {
    async verifyInternal(bytes, vaultKey, db) {
      const reloaded = await engine.verifyInternal(bytes, vaultKey, db);
      if (race) {
        const run = race;
        race = null;
        await run();
      }
      return reloaded;
    },
  });
  const racing = makeHarness({ service: { engine: racingEngine } });
  await racing.service.setup('123456');
  await racing.service.saveLogin('https://one.test', { username: 'a', password: 'pw-one' });
  race = async () => commitStored(racing, await openStored(racing));
  check(errorCode(await racing.service.saveLogin('https://two.test', { username: 'b', password: 'pw-two' })) === 'vault_conflict'
      && storedVault(racing).rev === 3, 'a write racing in between is vault_conflict, and the other write stands');
  check((await racing.service.saveLogin('https://two.test', { username: 'b', password: 'pw-two' })).ok
      && (await racing.service.listLogins()).logins.length === 2, 'the next try saves over it');
}

async function checkFailedWrites() {
  console.log('\n--- a failed save keeps the stored vault ---');
  const faults = { verify: false, save: false };
  const flakyEngine = Object.assign({}, engine, {
    async saveInternal(db) {
      if (faults.save) {
        faults.save = false;
        throw engine.toVaultError(new Error('disk said no'), 'internal');
      }
      return engine.saveInternal(db);
    },
    async verifyInternal(bytes, vaultKey, db) {
      if (faults.verify) {
        faults.verify = false;
        throw new engine.FsbVaultError('vault_storage_error', 'The saved vault does not match what was written', 'verify');
      }
      return engine.verifyInternal(bytes, vaultKey, db);
    },
  });
  const harness = makeHarness({ service: { engine: flakyEngine } });
  const vault = harness.service;
  await vault.setup('123456');
  const first = plain(await vault.saveLogin('https://example.com', { username: 'ann', password: 'pw-ann' }));

  const cases = [
    ['verify', () => { faults.verify = true; }, (r) => r.errorCode === 'vault_storage_error' && r.reason === 'verify'],
    ['save', () => { faults.save = true; }, (r) => r.errorCode === 'vault_storage_error'],
    ['IndexedDB put', () => harness.idb.failNext('put', 'UnknownError'), (r) => r.errorCode === 'vault_storage_error' && r.reason === 'unavailable'],
    ['IndexedDB commit', () => harness.idb.failNext('commit', 'QuotaExceededError'), (r) => r.errorCode === 'vault_storage_error' && r.reason === 'quota'],
  ];
  for (const [label, arm, expected] of cases) {
    const before = storedVault(harness);
    const metaBefore = storedRecord(harness, 'meta');
    const sent = messages(harness).length;
    arm();
    const result = plain(await vault.saveLogin('https://lost.test', { username: 'x', password: 'pw-one' }));
    const after = storedVault(harness);
    check(expected(result), `a failed ${label} is reported`);
    check(after.rev === before.rev && sameBytes(after.kdbx, before.kdbx) && sameJson(storedRecord(harness, 'meta'), metaBefore)
        && messages(harness).length === sent, `a failed ${label} leaves the stored vault, meta and pages as they were`);
    const list = plain(await vault.listLogins());
    check(sameJson(list.logins.map((l) => l.id), [first.id]), `after a failed ${label}, reads come from the stored vault`);
  }
  check((await vault.saveLogin('https://later.test', { username: 'y', password: 'pw-one' })).ok
      && storedVault(harness).previous.length === 2, 'the next save works');

  // Logs name an error by its code or name, never its message, which can
  // carry text from a decrypted file.
  const warnings = [];
  const realWarn = console.warn;
  console.warn = (...args) => warnings.push(args.map(String).join(' '));
  try {
    let leak = false;
    const leaky = makeHarness({ service: { engine: Object.assign({}, engine, {
      async saveInternal(db) {
        if (leak) throw new TypeError('canary-log-text from the file');
        return engine.saveInternal(db);
      },
    }) } });
    await leaky.service.setup('123456');
    leak = true;
    const unexpected = plain(await leaky.service.saveLogin('https://example.com', { username: 'x', password: 'pw-one' }));
    check(unexpected.errorCode === 'vault_unavailable' && !JSON.stringify(unexpected).includes('canary-log-text'),
      'an unexpected error is vault_unavailable, with none of its text');
  } finally {
    console.warn = realWarn;
  }
  check(warnings.length > 0 && warnings.every((line) => !line.includes('canary-log-text')),
    `the warning names the error without its message (${warnings[0]})`);

  // lock() with a store that does not answer: a vault may be there.
  harness.idb.failNext('get', 'UnknownError');
  check(plain(await vault.lock()).state === 'locked', 'lock with an unreadable store reads locked, not none');
  await vault.unlock('123456');

  const refused = plain(await vault.updateLogin(first.id, { otp: 'not a key!' }));
  check(refused.reason === 'otp' && (await vault.resolveLogin('https://example.com/')).login.password === 'pw-ann', 'a refused edit changes nothing');
  await vault.updateLogin(first.id, { password: 'pw-ann-2' });
  const db = await openStored(harness);
  check(engine.findEntry(db, first.id).history.length === 1, 'and leaves no history behind it');
}

async function checkGenerationFallback() {
  console.log('\n--- earlier generations ---');
  const harness = makeHarness();
  const vault = harness.service;
  await vault.setup('123456');
  const one = plain(await vault.saveLogin('https://one.test', { username: 'a', password: 'pw-one' }));
  const two = plain(await vault.saveLogin('https://two.test', { username: 'b', password: 'pw-two' }));
  const three = plain(await vault.saveLogin('https://three.test', { username: 'c', password: 'pw-bo' }));
  let record = storedVault(harness);
  check(record.rev === 4 && sameJson(record.previous.map((g) => g.rev), [3, 2]), 'rev 4, with revs 3 and 2 kept');
  const rev3SavedAt = record.previous[0].savedAt;

  record.kdbx = damaged(record.kdbx);
  harness.idb.write(DB, STORE, record);
  const restarted = harness.start();
  const sent = messages(harness).length;
  const list = plain(await restarted.listLogins());
  check(list.ok && sameJson(list.logins.map((l) => l.id).sort(), [one.id, two.id].sort()), 'a file that does not open falls back to rev 3');
  check(messages(harness).length === sent + 1 && lastRev(harness) === 4, 'pages are told, with no data');
  const status = plain(await restarted.status());
  check(status.state === 'unlocked' && sameJson(status.storageError, { code: 'vault_storage_error', recoverable: true, restoredRev: 3, restoredAt: rev3SavedAt }),
    'status reports vault_storage_error, recoverable, with restoredRev and restoredAt');
  check(errorCode(await restarted.resolveLogin('https://three.test/')) === 'credential_not_found'
      && (await restarted.resolveLogin('https://one.test/')).ok, 'fills use the restored copy');
  const four = plain(await restarted.saveLogin('https://four.test', { username: 'd', password: 'pw-one' }));
  record = storedVault(harness);
  check(four.ok && record.rev === 5 && sameJson(record.previous.map((g) => g.rev), [3, 2]),
    'the next save is rev 5 and does not keep the damaged file');
  const expectedNotice = { code: 'vault_storage_error', recoverable: true, restoredRev: 3, restoredAt: rev3SavedAt };
  check(sameJson(plain(await restarted.status()).storageError, expectedNotice),
    'the warning stays after that save, so the person still learns of the lost changes');
  const afterRestart = harness.start();
  check(sameJson((await afterRestart.listLogins()).logins.map((l) => l.id).sort(), [one.id, two.id, four.id].sort()),
    'a restart opens rev 5');
  check(sameJson(plain(await afterRestart.status()).storageError, expectedNotice), 'and still shows the warning');
  await afterRestart.lock();
  check(sameJson(plain(await afterRestart.status()).storageError, expectedNotice), 'even while locked');
  await afterRestart.unlock('123456');
  const sentBeforeAck = messages(harness).length;
  check((await afterRestart.acknowledgeRestore()).ok && !('storageError' in plain(await afterRestart.status()))
      && (storedRecord(harness, 'meta').restored || {}).acknowledgedAt === clock.now && messages(harness).length === sentBeforeAck + 1,
    'acknowledgeRestore clears it, and pages are told');
  await afterRestart.saveLogin('https://five.test', { username: 'e', password: 'pw-two' });
  check(storedRecord(harness, 'meta').restored === null && !('storageError' in plain(await afterRestart.status())),
    'the next save forgets the seen notice');
  void three;

  // Acknowledged before any save, and then the worker stops (MV3 stops an
  // idle one after about 30 seconds): the same fallback raises no notice.
  const seen = makeHarness();
  await seen.service.setup('123456');
  for (const site of ['a', 'b', 'c']) await seen.service.saveLogin(`https://${site}.test`, { username: site, password: 'pw-one' });
  const seenRecord = storedVault(seen);
  seenRecord.kdbx = damaged(seenRecord.kdbx);
  seen.idb.write(DB, STORE, seenRecord);
  const fellBack = seen.start();
  check(plain(await fellBack.status()).storageError.restoredRev === 3, 'a fallback to rev 3 raises the notice');
  check((await fellBack.acknowledgeRestore()).ok && !('storageError' in plain(await fellBack.status())), 'the person acknowledges it');
  clock.now += 60000;
  const idleRestart = seen.start();
  check(!('storageError' in plain(await idleRestart.status())), 'after a restart, the same fallback raises no notice again');
  await idleRestart.lock();
  const seenUnlock = plain(await idleRestart.unlock('123456'));
  check(seenUnlock.ok && !('storageError' in seenUnlock) && !('storageError' in plain(await idleRestart.status())),
    'nor does an unlock that opens the same fallback');
  await idleRestart.saveLogin('https://d.test', { username: 'd', password: 'pw-two' });
  const resaved = storedVault(seen);
  resaved.kdbx = damaged(resaved.kdbx);
  seen.idb.write(DB, STORE, resaved);
  const again = plain(await seen.start().status());
  check(again.storageError && again.storageError.restoredRev === resaved.previous[0].rev,
    'a later file that does not open raises a new notice, even when it falls back to the same earlier file');

  // Saved over while the notice was still unseen, then acknowledged: the
  // notice is about a file that is gone. When the new file does not open
  // either and the vault falls back to the same earlier file, that is a
  // new loss, and the person must hear of it.
  const late = makeHarness();
  await late.service.setup('123456');
  for (const site of ['a', 'b', 'c']) await late.service.saveLogin(`https://${site}.test`, { username: site, password: 'pw-one' });
  const lateRecord = storedVault(late);
  const lateRev3SavedAt = lateRecord.previous[0].savedAt;
  lateRecord.kdbx = damaged(lateRecord.kdbx);
  late.idb.write(DB, STORE, lateRecord);
  const lateNotice = { code: 'vault_storage_error', recoverable: true, restoredRev: 3, restoredAt: lateRev3SavedAt };
  const lateFell = late.start();
  check(sameJson(plain(await lateFell.status()).storageError, lateNotice), 'saved over before it was seen: a fallback to rev 3 raises the notice');
  clock.now += 1000;
  const lateD = plain(await lateFell.saveLogin('https://d.test', { username: 'd', password: 'pw-two' }));
  check(lateD.ok && storedVault(late).rev === 5 && sameJson(storedVault(late).previous.map((g) => g.rev), [3, 2])
      && sameJson(plain(await lateFell.status()).storageError, lateNotice),
    'saved over before it was seen: a save drops the damaged file and keeps the notice');
  check((await lateFell.acknowledgeRestore()).ok && !('storageError' in plain(await lateFell.status())),
    'saved over before it was seen: the person acknowledges it after that save');
  const lateNewest = storedVault(late);
  lateNewest.kdbx = damaged(lateNewest.kdbx);
  late.idb.write(DB, STORE, lateNewest);
  clock.now += 60000;
  const lostAgain = late.start();
  const lostStatus = plain(await lostAgain.status());
  check(sameJson(lostStatus.storageError, lateNotice) && !(await lostAgain.listLogins()).logins.some((l) => l.id === lateD.id),
    'saved over before it was seen: the new file not opening either, falling back to rev 3 again raises a new notice (the save of d is lost)');
  const lostMeta = storedRecord(late, 'meta').restored;
  check(lostMeta && lostMeta.rev === 3 && lostMeta.acknowledgedAt === 0 && lostMeta.replacedAt === 0 && lostMeta.detectedAt === clock.now,
    'saved over before it was seen: meta holds the new notice, not seen and not replaced');
  await lostAgain.lock();
  check(sameJson(plain(await lostAgain.unlock('123456')).storageError, lateNotice), 'saved over before it was seen: an unlock reports it too');
  check((await lostAgain.acknowledgeRestore()).ok && !('storageError' in plain(await late.start().status())),
    'saved over before it was seen: acknowledged, that fallback stays quiet after a restart');

  record = storedVault(harness);
  record.kdbx = damaged(record.kdbx);
  record.previous = record.previous.map((g) => Object.assign(g, { kdbx: damaged(g.kdbx) }));
  harness.idb.write(DB, STORE, record);
  const broken = harness.start();
  const brokenStatus = plain(await broken.status());
  check(brokenStatus.state === 'unavailable' && brokenStatus.storageError.code === 'vault_storage_error'
      && brokenStatus.storageError.recoverable === false, 'no generation opens: unavailable');
  const brokenList = plain(await broken.listLogins());
  check(brokenList.errorCode === 'vault_storage_error' && brokenList.recoverable === false, 'reads say so too');
  await broken.lock();
  const brokenUnlock = plain(await broken.unlock('123456'));
  check(brokenUnlock.errorCode === 'vault_storage_error' && harness.chrome.storage.session.data.size === 0,
    'the right PIN on a damaged vault reports the damage and stays locked');

  const other = makeHarness();
  await other.service.setup('123456');
  await other.service.saveLogin('https://one.test', { username: 'a', password: 'pw-one' });
  other.chrome.storage.session.data.set('fsbVaultKey', crypto.randomBytes(32).toString('base64'));
  const strange = other.start();
  check((await strange.status()).state === 'locked' && other.chrome.storage.session.data.size === 0,
    'a session key that opens nothing is not this vault: it is removed and the vault reads locked');
  check((await strange.unlock('123456')).ok && (await strange.listLogins()).logins.length === 1, 'the PIN opens it again');

  const shaped = storedVault(other);
  delete shaped.wrap;
  other.idb.write(DB, STORE, shaped);
  const shapedStatus = plain(await other.start().status());
  check(shapedStatus.state === 'unavailable' && shapedStatus.storageError.reason === 'corrupt', 'a damaged record: unavailable (corrupt)');

  // A new PIN wrap keeps the file under a new revision. After a fallback
  // that file is the damaged one, and the next save must still drop it.
  for (const [label, rewrap] of [
    ['Change PIN', async (h) => h.service.changePin('123456', '87654321')],
    ['an unlock that raises the PIN key cost', async (h) => {
      await h.service.lock();
      return h.start({ kdf: { memKiB: 128, iterations: 2 } }).unlock('123456');
    }],
  ]) {
    const h = makeHarness();
    await h.service.setup('123456');
    for (const site of ['a', 'b', 'c']) await h.service.saveLogin(`https://${site}.test`, { username: site, password: 'pw-one' });
    const damagedRecord = storedVault(h);
    const damagedRev = damagedRecord.rev;
    damagedRecord.kdbx = damaged(damagedRecord.kdbx);
    h.idb.write(DB, STORE, damagedRecord);
    const fell = h.start();
    check((await fell.listLogins()).logins.length === 2, `${label}: the vault falls back to the generation before`);
    check((await rewrap(h)).ok && storedVault(h).rev === damagedRev + 1, `${label}: the rewrap stores the damaged file as rev ${damagedRev + 1}`);
    const service = h.service;
    check((await service.saveLogin('https://d.test', { username: 'd', password: 'pw-two' })).ok, `${label}: then a save on the same worker works`);
    const after = storedVault(h);
    const opens = [];
    for (const generation of after.previous) opens.push(!(await errorOf(() => engine.loadInternal(generation.kdbx, sessionKey(h)))));
    check(after.previous.length === 2 && opens.every(Boolean) && !after.previous.some((g) => g.rev === damagedRev + 1),
      `${label}: every earlier generation kept opens; the damaged file is not one of them (${after.previous.map((g) => g.rev).join(', ')})`);
  }
}

async function checkAutoOn() {
  console.log('\n--- settings the first saves turn on ---');
  const initConfig = fs.readFileSync(path.join(__dirname, '..', 'extension', 'config', 'init-config.js'), 'utf8');
  const configJs = fs.readFileSync(path.join(__dirname, '..', 'extension', 'config', 'config.js'), 'utf8');
  check(/enableLogin: false,/.test(initConfig) && /enableSavedPayments: false,/.test(initConfig)
      && /enableLogin: false,/.test(configJs) && /enableSavedPayments: false,/.test(configJs),
    'both settings are off on a fresh install, as top-level chrome.storage.local keys');
  const harness = makeHarness({ local: { enableLogin: false, enableSavedPayments: false, modelProvider: 'xai' } });
  const vault = harness.service;
  const local = harness.chrome.storage.local;
  await vault.setup('123456');
  check(local.data.get('enableLogin') === false, 'setup alone turns nothing on');
  const first = plain(await vault.saveLogin('https://example.com', { username: 'ann', password: 'pw-ann' }));
  check(sameJson(first.turnedOn, ['enableLogin']) && local.data.get('enableLogin') === true && local.data.get('enableSavedPayments') === false
      && local.data.get('modelProvider') === 'xai', 'the first login turns on Enable Auto-Login, and says so');
  check(sameJson(plain(await vault.saveLogin('https://example.org', { username: 'ann', password: 'pw-ann' })).turnedOn, []), 'the second says nothing');
  await local.set({ enableLogin: false });
  check(sameJson(plain(await vault.saveLogin('https://example.net', { username: 'ann', password: 'pw-ann' })).turnedOn, [])
      && local.data.get('enableLogin') === false, 'turning it off afterwards sticks');
  const card = plain(await vault.saveCard({ cardNumber: '4242424242424242', expiryMonth: '1', expiryYear: '2030' }));
  check(sameJson(card.turnedOn, ['enableSavedPayments']) && local.data.get('enableSavedPayments') === true,
    'the first card turns on Enable Saved Payment Methods');
  check(sameJson(plain(await vault.saveCard({ cardNumber: '5555555555554444', expiryMonth: '2', expiryYear: '2031' })).turnedOn, []),
    'the second card says nothing');

  const already = makeHarness({ local: { enableLogin: true } });
  await already.service.setup('123456');
  check(sameJson(plain(await already.service.saveLogin('https://example.com', { username: 'a', password: 'pw-one' })).turnedOn, []),
    'a setting already on is not announced');
  await already.chrome.storage.local.set({ enableLogin: false });
  check(sameJson(plain(await already.service.saveLogin('https://example.org', { username: 'a', password: 'pw-one' })).turnedOn, [])
      && already.chrome.storage.local.data.get('enableLogin') === false, '...and later stays as the person sets it');

  const empty = makeHarness();
  await empty.service.setup('123456');
  check(sameJson(plain(await empty.service.saveLogin('https://example.com', { username: 'a', password: 'pw-one' })).turnedOn, ['enableLogin'])
      && empty.chrome.storage.local.data.get('enableLogin') === true, 'settings never saved count as off');

  const failing = makeHarness();
  failing.chrome.storage.local.set = async () => { throw new Error('quota'); };
  await failing.service.setup('123456');
  const saved = plain(await failing.service.saveLogin('https://example.com', { username: 'a', password: 'pw-one' }));
  check(saved.ok && sameJson(saved.turnedOn, []), 'a setting that cannot be written does not fail the save');
}

// The MCP settings tool and the vault's first saves move the same two keys.
// enableLogin and enableSavedPayments are oneway in FsbSettingsSchema: MCP
// may turn them off, never on. Turning one on at the first save is the
// person's own action, not MCP's, so it still happens; an MCP write that
// turns it off afterwards sticks like any other. Each MCP write here is the
// one the mcp:set-setting route makes: planWrite over the stored values,
// then the plan's patch written to chrome.storage.local.
async function checkAutoOnMeetsMcpSettings() {
  console.log('\n--- the first saves and the MCP settings tool ---');
  const schema = require(path.join(__dirname, '..', 'extension', 'config', 'config.js')).FsbSettingsSchema;
  check(schema.get('enableLogin').cls === 'oneway' && schema.get('enableLogin').safe === false
      && schema.get('enableSavedPayments').cls === 'oneway' && schema.get('enableSavedPayments').safe === false,
    'both settings are oneway for MCP, safe only when off');
  const harness = makeHarness({ local: { enableLogin: false, enableSavedPayments: false } });
  const vault = harness.service;
  const local = harness.chrome.storage.local;
  const mcpWrite = async (key, raw) => {
    const plan = schema.planWrite(key, raw, Object.fromEntries(local.data), {});
    if (plan.ok === true && Object.keys(plan.patch).length > 0) await local.set(plan.patch);
    return plan;
  };

  const early = await mcpWrite('enableLogin', 'true');
  check(early.ok === false && early.code === 'SETTING_PROTECTED_KEY' && local.data.get('enableLogin') === false,
    'before any save, MCP cannot turn Auto-Login on');
  await vault.setup('123456');
  const first = plain(await vault.saveLogin('https://example.com', { username: 'ann', password: 'pw-ann' }));
  check(sameJson(first.turnedOn, ['enableLogin']) && local.data.get('enableLogin') === true,
    'the first login still turns Auto-Login on: a save is the person\'s action, not MCP\'s');
  check(sameJson(plain(await vault.status()).autoOn, ['enableLogin']), 'and the Vault page is told so');
  const restated = await mcpWrite('enableLogin', 'true');
  check(restated.ok === true && sameJson(restated.changed, []), 'MCP re-stating it on changes nothing');
  const off = await mcpWrite('enableLogin', 'false');
  check(off.ok === true && local.data.get('enableLogin') === false, 'MCP may turn it off');
  check(sameJson(plain(await vault.status()).autoOn, []), 'the Vault page no longer says FSB turned it on');
  check(sameJson(plain(await vault.saveLogin('https://example.org', { username: 'ann', password: 'pw-ann' })).turnedOn, [])
      && local.data.get('enableLogin') === false, 'a later save leaves it off');
  const again = await mcpWrite('enableLogin', 'true');
  check(again.ok === false && again.code === 'SETTING_PROTECTED_KEY' && local.data.get('enableLogin') === false,
    'and MCP cannot turn it back on');

  const card = plain(await vault.saveCard({ cardNumber: '4242424242424242', expiryMonth: '1', expiryYear: '2030' }));
  check(sameJson(card.turnedOn, ['enableSavedPayments']) && local.data.get('enableSavedPayments') === true,
    'the first card turns saved cards on after MCP turned Auto-Login off');
  const cardsOff = await mcpWrite('enableSavedPayments', 'false');
  check(cardsOff.ok === true && local.data.get('enableSavedPayments') === false
      && sameJson(plain(await vault.saveCard({ cardNumber: '5555555555554444', expiryMonth: '2', expiryYear: '2031' })).turnedOn, [])
      && local.data.get('enableSavedPayments') === false, 'MCP turning saved cards off sticks through the next card');
}

async function checkIdleLock() {
  console.log('\n--- idle lock ---');
  const harness = makeHarness();
  const vault = harness.service;
  const alarms = harness.chrome.alarms;
  await vault.setup('123456');
  await vault.saveLogin('https://example.com', { username: 'ann', password: 'pw-ann' });
  check((await vault.status()).idleLockMinutes === 0 && !alarms.log.some((e) => e.op === 'create'), 'off by default: no alarm');
  check(alarms.listeners.length >= 1, 'the service listens for its alarm');
  for (const bad of [-1, 1.5, 1441, 'x', null]) {
    check(plain(await vault.setIdleLock(bad)).reason === 'idleLockMinutes', 'the idle lock refuses ' + JSON.stringify(bad));
  }
  check((await vault.setIdleLock(15)).idleLockMinutes === 15 && sameJson(alarms.log[alarms.log.length - 1],
    { op: 'create', name: 'fsb-vault-idle-lock', info: { delayInMinutes: 15 } }), 'setting it schedules the alarm');
  const creates = () => alarms.log.filter((e) => e.op === 'create').length;
  let count = creates();
  await vault.resolveLogin('https://example.com/');
  check(creates() === count + 1, 'using the vault moves the alarm back');
  count = creates();
  await vault.status();
  check(creates() === count, 'status is not use');
  const clearsBefore = alarms.log.filter((e) => e.op === 'clear').length;
  await vault.lock();
  check(alarms.log.filter((e) => e.op === 'clear' && e.name === 'fsb-vault-idle-lock').length > 0
      && alarms.log.filter((e) => e.op === 'clear').length === clearsBefore + 1 && !alarms.has('fsb-vault-idle-lock'),
    'locking clears the idle lock alarm');
  await vault.unlock('123456');
  const sent = messages(harness).length;
  await alarms.fire('fsb-vault-idle-lock');
  check((await vault.status()).state === 'locked' && harness.chrome.storage.session.data.size === 0 && messages(harness).length === sent + 1,
    'the alarm locks the vault and tells pages');
  await vault.unlock('123456');
  check(alarms.has('fsb-vault-idle-lock'), 'unlocking schedules it again');
  check((await harness.start({ listenForAlarms: false }).status()).idleLockMinutes === 15, 'the setting is stored');
  const restarted = harness.service;
  await restarted.setIdleLock(0);
  check(!alarms.has('fsb-vault-idle-lock'), 'turning it off clears the alarm');
  const stale = plain(await restarted.handleAlarm({ name: 'fsb-vault-idle-lock' }));
  check(stale.ok && stale.locked === false && (await restarted.status()).state === 'unlocked', 'an alarm left from before does not lock');
  check((await restarted.handleAlarm({ name: 'something-else' })) === null, 'other alarms are not the vault’s');

  // Keys read from session storage only to see whether the vault is
  // unlocked are wiped after the look.
  const loaded = [];
  const watchedKeys = Object.assign({}, keys, {
    async loadSessionKey(area) {
      const key = await keys.loadSessionKey(area);
      if (key) loaded.push(key);
      return key;
    },
  });
  const watched = harness.start({ keys: watchedKeys, listenForAlarms: false });
  await watched.setIdleLock(20);
  await watched.handleAlarm({ name: 'fsb-vault-idle-lock' });
  check(loaded.length >= 2 && loaded.every((key) => key.every((byte) => byte === 0)),
    `setIdleLock and the idle lock wipe the session keys they read (${loaded.length} read)`);
}

async function checkKdfUpgrade() {
  console.log('\n--- raising the PIN key cost ---');
  const harness = makeHarness({ service: { kdf: { memKiB: 32, iterations: 2 } } });
  await harness.service.setup('123456');
  await harness.service.saveLogin('https://example.com', { username: 'ann', password: 'pw-ann' });
  await harness.service.lock();
  const before = storedVault(harness);
  const stronger = harness.start({ kdf: { memKiB: 64, iterations: 3 } });
  check((await stronger.unlock('123456')).ok, 'unlock with a cheaper stored wrap');
  const after = storedVault(harness);
  check(after.kdf.memKiB === 64 && after.kdf.iterations === 3 && after.rev === before.rev + 1 && sameBytes(after.kdbx, before.kdbx)
      && after.kdf.salt !== before.kdf.salt, 'the wrap is raised to the current cost; the file stays');
  check((await stronger.saveLogin('https://example.org', { username: 'ann', password: 'pw-ann' })).ok && storedVault(harness).rev === after.rev + 1,
    'a save on the same worker right after the raise works');
  const savedRev = storedVault(harness).rev;
  await stronger.lock();
  const weaker = harness.start({ kdf: { memKiB: 32, iterations: 2 } });
  check((await weaker.unlock('123456')).ok && storedVault(harness).kdf.memKiB === 64 && storedVault(harness).rev === savedRev,
    'a cheaper policy never lowers a stored wrap');
}

async function checkDefaultInstance() {
  console.log('\n--- the default instance ---');
  const fakeChrome = createFakeChrome();
  const fresh = loadVaultLibs(createServiceWorkerContext());
  fresh.chrome = fakeChrome;
  fresh.indexedDB = createFakeIndexedDb();
  loadVaultModules(fresh);
  const names = ['status', 'setup', 'unlock', 'lock', 'acknowledgeRestore', 'changePin', 'reset', 'listLogins', 'listCards', 'saveLogin', 'updateLogin',
    'deleteLogin', 'saveCard', 'updateCard', 'deleteCard', 'resolveLogin', 'describeCard', 'resolveCard', 'setIdleLock',
    'legacySummary', 'convertLegacy', 'deleteLegacy', 'handleAlarm'];
  check(fresh.fsbVault && names.every((name) => typeof fresh.fsbVault[name] === 'function') && Object.isFrozen(fresh.fsbVault),
    'self.fsbVault has the service API');
  check(fakeChrome.alarms.listeners.length === 1, 'it listens for the idle-lock alarm from the start');
  const status = plain(await fresh.fsbVault.status());
  check(status.ok && status.state === 'none', "it uses self.indexedDB and self.chrome when nothing else is given");
}

function checkAcrossRuns() {
  console.log('\n--- across every run ---');
  const all = harnesses.flatMap((harness) => messages(harness));
  check(all.length > 20 && all.every((message) => sameJson(sortedKeys(message), ['action', 'rev']) && message.action === 'vaultChanged'
      && Number.isInteger(message.rev) && message.rev >= 0), `all ${all.length} vaultChanged messages are { action, rev } alone`);
  check(hasNoSecret(all), 'no message holds a secret');
  check(harnesses.every((harness) => {
    const names = sortedKeys(harness.chrome.storage.session.snapshot());
    return names.length === 0 || sameJson(names, ['fsbVaultKey']);
  }), 'session storage never holds anything but fsbVaultKey');
}

async function main() {
  checkConstants();
  await checkKeys();
  await checkStore();
  await checkNoVault();
  await checkSetupUnlockLock();
  await checkThrottle();
  await checkChangePin();
  await checkReset();
  await checkLogins();
  await checkCards();
  await checkHiddenAndBinned();
  await checkReadsSkipFiles();
  await checkSerializedWrites();
  await checkFailedWrites();
  await checkGenerationFallback();
  await checkAutoOn();
  await checkAutoOnMeetsMcpSettings();
  await checkIdleLock();
  await checkKdfUpgrade();
  await checkDefaultInstance();
  await checkPageReads();
  await checkReveal();
  await checkPagePort();
  checkAcrossRuns();

  console.log(`\nvault-service: ${passed} passed, ${failed} failed`);
  process.exit(failed > 0 ? 1 : 0);
}

main().catch((error) => {
  console.error('vault-service: crashed:', error && error.stack ? error.stack : error);
  process.exit(1);
});
