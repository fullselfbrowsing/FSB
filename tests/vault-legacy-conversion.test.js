'use strict';

/**
 * Converting FSB's earlier vault (0.9.95 and before) into the FSB vault:
 * the reader in extension/config/secure-config.js and the conversion in
 * extension/vault/vault-service.js, run together in the service-worker-shaped
 * context from tests/helpers/vault-sw-context.js, over the fake IndexedDB
 * and chrome APIs in tests/helpers/vault-fakes.js, with vaults written by
 * the code that shipped the earlier vault (tests/fixtures/legacy-vault/).
 *
 *   1. The frozen copy is 0.9.95's secure-config.js byte for byte (its git
 *      blob id, kept from line-end conversion by .gitattributes), and the
 *      fixture generator still writes vaults the reader reads as 0.9.95
 *      did.
 *   2. The mixed 4-digit PIN vault converts with its old PIN: every login
 *      and card, with their fields, times, FSB_Match and FSB_LegacyKey, in
 *      the FSB group; only what the stored vault holds is erased; entries
 *      that do not open stay, and so does the PIN check while they do; the
 *      old session keys go; Auto-Login and Saved Payment Methods turn on;
 *      the old PIN unlocks the new vault; agents can use the entries.
 *   3. A wrong old PIN counts as a wrong PIN, changes nothing and is
 *      throttled; a PIN of the wrong length is not counted. Guesses at the
 *      old PIN also keep a count of their own, which a correct PIN of a
 *      new vault does not clear.
 *   4. Running again is safe: after a worker stopped between saving and
 *      erasing, or between making the vault and saving into it (unlock on
 *      the still unlocked vault checks the PIN and finishes, and fills are
 *      told entries wait), after an edit to a converted login, after the
 *      save itself failed (also when it fails after an unlock), beside
 *      entries from elsewhere with the same storage key, whether their
 *      secrets differ or only their notes or billing, and for text a save
 *      changes (CR LF, a lone CR, control characters). Only what the
 *      stored vault is read back to hold is erased: a save that reports
 *      success without storing the entries erases nothing. Once the
 *      earlier vault has settled for this vault (converted, left waiting
 *      by setup, opened by a passphrase, or found empty, as on a profile
 *      that never had one), misses stop offering the unlock step, unlock
 *      on an unlocked vault checks nothing, and neither reads the earlier
 *      vault again.
 *   5. A vault from before PINs (a passphrase) needs a new PIN, and its
 *      refusals speak of a passphrase. A damaged PIN check is
 *      vault_storage_error (legacy_damaged), not counted.
 *   6. Logins from before the earlier vault had a PIN convert on setup.
 *   7. With a vault already there: setup waits for the earlier vault unless
 *      told otherwise, convertLegacy brings it over with its own PIN, and
 *      unlocking with a PIN that opens both brings it over too. That try
 *      counts against the old PIN and is made only while its count is
 *      clean, so Change PIN, or reset and setup, buys no run of guesses.
 *   8. Entries FSB cannot store stay, listed; deleteLegacy erases all after
 *      a confirmation; reset keeps the wrong-PIN count while an earlier
 *      vault waits behind a PIN.
 *   9. status() says whether the vault keeps the earlier vault's PIN, until
 *      Change PIN; over the 'fsb-vault' page port a conversion report has
 *      counts in place of the storage keys, which name hosts and card ids.
 *  10. Across every run: vaultChanged messages are { action, rev } alone,
 *      no result holds a secret, and session storage ends with fsbVaultKey
 *      alone.
 *
 * Run: node tests/vault-legacy-conversion.test.js
 */

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const {
  createServiceWorkerContext,
  loadVaultLibs,
  loadVaultModules,
} = require('./helpers/vault-sw-context');
const { createFakeChrome, createFakeIndexedDb } = require('./helpers/vault-fakes');
const generator = require('./fixtures/legacy-vault/generate');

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

const ROOT = path.join(__dirname, '..');
const FIXTURES = path.join(__dirname, 'fixtures', 'legacy-vault');
const readFixture = (name) => JSON.parse(fs.readFileSync(path.join(FIXTURES, name), 'utf8'));
const MIXED = readFixture('mixed-vault.json');
const PASSPHRASE = readFixture('v1-vault.json');
const STORAGE = readFixture('storage.json');
const FROZEN_BLOB = 'cdcf4343e89bfc07096642dc8201626f621b4077';

const context = loadVaultModules(loadVaultLibs(createServiceWorkerContext()));
vm.runInContext(fs.readFileSync(path.join(ROOT, 'extension', 'config', 'secure-config.js'), 'utf8'), context, {
  filename: 'extension/config/secure-config.js',
});
const engine = context.FsbKdbxEngine;
const model = context.FsbVaultModel;
const storeApi = context.FsbVaultStore;
const serviceApi = context.FsbVaultService;
const reader = context.secureConfig;

const SMALL_KDF = Object.freeze({ memKiB: 64, iterations: 2 });
const DB = 'fsb-vault';
const STORE = 'records';
const clock = { now: Date.UTC(2026, 10, 28, 12, 0, 0) };
const harnesses = [];
const results = [];

// Every secret the fixtures hold; none may appear in a result or message.
const SECRETS = [MIXED, PASSPHRASE].flatMap((fixture) => [
  ...fixture.expected.logins.map((login) => login.password),
  ...fixture.expected.cards.flatMap((card) => [card.cardNumber, card.cvv]),
]).concat(['legacy-secret', 'correct horse battery', 'changed since', '4111111111111112', 'crlf-secret', '6011111111111117']);

function plain(value) {
  return value === undefined ? undefined : JSON.parse(JSON.stringify(value));
}

function sameJson(a, b) {
  return JSON.stringify(a) === JSON.stringify(b);
}

function sortedKeys(value) {
  return Object.keys(value || {}).sort();
}

// A service call's result, kept for the across-runs checks.
async function call(promise) {
  const result = plain(await promise);
  results.push(result);
  return result;
}

function errorCode(result) {
  return result && result.ok === false ? result.errorCode : null;
}

function legacyKeys(local) {
  return Object.keys(local).filter((key) => key.startsWith('cred_') || key.startsWith('payment_method_')).sort();
}

/**
 * A fresh vault worker over chrome storage seeded from fixture (its
 * local and session areas, and its extension id) plus options.local and
 * options.session. options.legacy replaces the reader.
 */
function makeHarness(fixture, options) {
  const opts = options || {};
  const chrome = createFakeChrome({
    local: Object.assign({}, fixture ? fixture.local : {}, opts.local || {}),
    session: Object.assign({}, fixture ? fixture.session : {}, opts.session || {}),
  });
  chrome.runtime.id = fixture ? fixture.extensionId : generator.EXTENSION_ID;
  const harness = { idb: createFakeIndexedDb(), chrome };
  harness.start = (overrides) => {
    // secureConfig reads the global chrome, as it does in the worker.
    context.chrome = chrome;
    harness.store = storeApi.createStore(storeApi.createIndexedDbBackend({ indexedDB: harness.idb }));
    harness.service = serviceApi.createVaultService(Object.assign({
      store: harness.store,
      chrome,
      kdf: SMALL_KDF,
      now: () => clock.now,
      listenForAlarms: false,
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

function storedThrottle(harness) {
  return harness.idb.read(DB, STORE, 'throttle') || { failures: 0, lockedUntil: 0 };
}

// The count of tries of the earlier vault's PIN alone.
function storedLegacyThrottle(harness) {
  return harness.idb.read(DB, STORE, 'legacyThrottle') || { failures: 0, lockedUntil: 0 };
}

function hasVault(harness) {
  return !!harness.idb.databases.has(DB) && harness.idb.keys(DB, STORE).includes('vault');
}

function sessionKey(harness) {
  const text = harness.chrome.storage.session.data.get('fsbVaultKey');
  return typeof text === 'string' ? Buffer.from(text, 'base64') : null;
}

async function openStored(harness) {
  return engine.loadInternal(storedVault(harness).kdbx, sessionKey(harness));
}

function local(harness) {
  return harness.chrome.storage.local.snapshot();
}

function customData(entry, key) {
  return context.FsbVaultSiteMatch.customDataValue(entry.customData, key);
}

function fieldOf(entry, name) {
  const value = entry.fields.get(name);
  return value && typeof value.getText === 'function' ? value.getText() : (typeof value === 'string' ? value : '');
}

// The stored vault's entries carrying FSB_LegacyKey, by that key.
async function convertedEntries(harness) {
  const db = await openStored(harness);
  const found = {};
  for (const view of model.listEntries(db)) {
    const key = customData(view.entry, 'FSB_LegacyKey');
    if (!key) continue;
    (found[key] = found[key] || []).push(view);
  }
  return { db, found };
}

function timeOf(date) {
  return date && typeof date.getTime === 'function' ? date.getTime() : null;
}

function canonical(value) {
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.keys(value).sort().map((key) => [key, canonical(value[key])]));
  }
  return value;
}

// Seals a record as the earlier vault did, with the reader's own
// encrypt() and the key the old PIN gives, for entries the fixtures lack.
async function sealWithPin(fixture, record) {
  const vaultKey = await reader._deriveLegacyVaultKey(fixture.secret, fixture.local.credentialVaultConfig.salt);
  return reader.encrypt(JSON.stringify(record), vaultKey);
}

const HOSTS = {
  'cred_192.168.1.20': { title: '192.168.1.20', url: 'http://192.168.1.20' },
  'cred_example.com': { title: 'example.com', url: 'https://example.com' },
  'cred_intranet.example': { title: 'intranet.example', url: 'https://intranet.example' },
  'cred_legacy.example': { title: 'legacy.example', url: 'https://legacy.example' },
  'cred_login.shop.test': { title: 'login.shop.test', url: 'https://login.shop.test' },
  'cred_nas.local': { title: 'nas.local', url: 'http://nas.local' },
};

// ---- 1. The frozen copy and its generator ---------------------------------

async function checkFrozenCopy() {
  console.log('\n--- the frozen 0.9.95 code ---');
  const bytes = fs.readFileSync(generator.FROZEN);
  const marker = Buffer.from(generator.HEADER_END);
  const at = bytes.indexOf(marker);
  check(at > 0 && bytes.subarray(0, at).toString('utf8').includes(FROZEN_BLOB), 'the frozen copy names its source blob in its header');
  const body = bytes.subarray(at + marker.length);
  const blob = crypto.createHash('sha1').update(Buffer.concat([Buffer.from('blob ' + body.length + '\0'), body])).digest('hex');
  check(blob === FROZEN_BLOB, 'after its header, the frozen copy is git blob ' + FROZEN_BLOB + ' (0.9.95) byte for byte');
  const text = body.toString('utf8');
  check(text.includes('async createCredentialVault(passphrase)') && text.includes('iterations: 120000') && text.includes('iterations: 10000'),
    'it is the code that made PIN vaults (PBKDF2 120,000 for the PIN, 10,000 per value)');
  // A checkout that turns LF into CRLF (core.autocrlf on Windows) would
  // change the blob and hide the header's end marker.
  const attributes = fs.readFileSync(path.join(ROOT, '.gitattributes'), 'utf8').split(/\r?\n/);
  check(attributes.some((line) => /^tests\/fixtures\/legacy-vault\/secure-config-0\.9\.95\.js\s+(-text|.*\beol=lf\b)/.test(line)),
    '.gitattributes keeps git from converting the frozen copy\'s line ends');

  for (const [name, build] of [['mixed', generator.buildMixedVault], ['passphrase', generator.buildPassphraseVault]]) {
    const fresh = await build();
    const harness = makeHarness(fresh);
    const read = await reader.readLegacyVault(fresh.secret);
    check(read.success && sameJson(canonical(read.logins), canonical(fresh.expected.logins))
        && sameJson(canonical(read.cards), canonical(fresh.expected.cards))
        && sameJson(read.unreadableKeys, fresh.expected.unreadableKeys),
      `a ${name} vault the generator writes now reads as 0.9.95 itself reads it`);
    check(sameJson(legacyKeys(fresh.local), legacyKeys(name === 'mixed' ? MIXED.local : PASSPHRASE.local))
        && sameJson(canonical(fresh.expected), canonical(name === 'mixed' ? MIXED.expected : PASSPHRASE.expected)),
      `the committed ${name} fixture holds the same entries and values`);
    check(hasVault(harness) === false, 'reading it changes nothing');
  }
}

// ---- 2. The mixed vault converts ------------------------------------------

async function checkMixedConversion() {
  console.log('\n--- the mixed 4-digit PIN vault converts with its old PIN ---');
  const harness = makeHarness(MIXED, { local: { enableLogin: false, enableSavedPayments: false, apiKey: 'kept' } });
  const vault = harness.service;

  const before = await call(vault.status());
  check(before.state === 'legacy' && before.pinLength === 4
      && sameJson(before.legacy, { present: true, pinProtected: true, pinLength: 4, passphrase: false, logins: 8, cards: 3 }),
    'status: legacy, 4-digit PIN, 8 logins and 3 cards waiting');
  check(errorCode(await call(vault.listLogins())) === 'vault_locked' && errorCode(await call(vault.resolveLogin('https://example.com/'))) === 'vault_locked',
    'until then, agents are told the vault is locked');
  check(errorCode(await call(vault.setup('135790'))) === 'vault_exists' && !hasVault(harness),
    'setup does not start a second vault beside one waiting for its PIN');

  const unlocked = await call(vault.unlock(MIXED.secret));
  check(unlocked.ok && unlocked.state === 'unlocked' && unlocked.created === true && unlocked.pinLength === 4,
    'unlock with the old PIN makes the vault, unlocked, with that 4-digit PIN');
  check(sameJson(unlocked.converted, { logins: 6, cards: 2 }), 'it converts 6 logins and 2 cards');
  check(sameJson(unlocked.unreadable, MIXED.expected.unreadableKeys) && sameJson(unlocked.notConverted, []),
    'and lists the 3 entries that do not open, by key');
  check(sameJson(unlocked.remaining, { logins: 2, cards: 1 }), 'which are all the earlier vault still holds');
  check(sameJson(unlocked.turnedOn, ['enableLogin', 'enableSavedPayments']), 'converting turns on Auto-Login and Saved Payment Methods');
  check(local(harness).enableLogin === true && local(harness).enableSavedPayments === true, 'both settings are on in chrome.storage.local');
  check(unlocked.rev === storedVault(harness).rev && storedVault(harness).rev === 2, 'rev is the stored one: made, then saved once');

  const after = local(harness);
  check(sameJson(legacyKeys(after), MIXED.expected.unreadableKeys), 'only the entries that do not open are left');
  check(MIXED.expected.unreadableKeys.every((key) => after[key] === MIXED.local[key]), 'and they are left exactly as they were');
  check(sameJson(after.credentialVaultConfig, MIXED.local.credentialVaultConfig), 'the PIN check stays while entries remain');
  check(after.apiKey === 'kept', 'other settings are not touched');
  check(sameJson(sortedKeys(harness.chrome.storage.session.snapshot()), ['fsbVaultKey']),
    "the earlier vault's session keys are gone; session storage holds fsbVaultKey alone");

  const { db, found } = await convertedEntries(harness);
  const expectedKeys = MIXED.expected.logins.map((login) => login.storageKey).concat(MIXED.expected.cards.map((card) => card.storageKey)).sort();
  check(sameJson(Object.keys(found).sort(), expectedKeys) && Object.values(found).every((views) => views.length === 1),
    'the stored vault holds each converted entry once, marked with its FSB_LegacyKey');
  check(model.listEntries(db).length === 8, 'and nothing else');

  for (const login of MIXED.expected.logins) {
    const view = found[login.storageKey][0];
    const entry = view.entry;
    const host = HOSTS[login.storageKey];
    const ok = view.kind === 'login' && view.group === 'FSB'
      && fieldOf(entry, 'Title') === host.title && fieldOf(entry, 'URL') === host.url
      && fieldOf(entry, 'UserName') === login.username && fieldOf(entry, 'Password') === login.password
      && entry.fields.get('Password').getText && fieldOf(entry, 'Notes') === login.notes
      && customData(entry, 'FSB_Match') === (login.allowSubdomains ? '' : 'exact')
      && timeOf(entry.times.creationTime) === login.createdAt && timeOf(entry.times.lastModTime) === login.updatedAt;
    check(ok, `${login.storageKey}: Title ${host.title}, URL ${host.url}, user, protected password, notes, `
      + `${login.allowSubdomains ? 'subdomains allowed' : 'FSB_Match=exact'}, created and modified times`);
  }

  for (const card of MIXED.expected.cards) {
    const view = found[card.storageKey][0];
    const entry = view.entry;
    const details = model.cardDetails(view);
    const label = { visa: 'Visa', amex: 'American Express' }[card.cardBrand];
    const ok = view.kind === 'card' && view.group === 'FSB'
      && customData(entry, 'KPEX_LayoutType') === 'CreditCard'
      && fieldOf(entry, 'CardNumber') === card.cardNumber && fieldOf(entry, 'CVV') === card.cvv
      && entry.fields.get('CardNumber').getText && entry.fields.get('CVV').getText
      && fieldOf(entry, 'CardHolderName') === card.cardholderName
      && fieldOf(entry, 'Expiry') === card.expiryMonth + '/' + card.expiryYear
      && fieldOf(entry, 'CardType') === label
      && fieldOf(entry, 'Title') === (card.nickname || label + ' ' + card.cardNumber.slice(-4))
      && fieldOf(entry, 'BillingName') === card.billingName
      && fieldOf(entry, 'BillingAddressLine1') === card.addressLine1
      && fieldOf(entry, 'BillingAddressLine2') === card.addressLine2
      && fieldOf(entry, 'BillingCity') === card.city && fieldOf(entry, 'BillingState') === card.stateRegion
      && fieldOf(entry, 'BillingPostalCode') === card.postalCode && fieldOf(entry, 'BillingCountry') === card.country
      && entry.times.expires === true
      && timeOf(entry.times.expiryTime) === Date.UTC(Number(card.expiryYear), Number(card.expiryMonth), 0, 23, 59, 59)
      && timeOf(entry.times.creationTime) === card.createdAt && timeOf(entry.times.lastModTime) === card.updatedAt
      && details.cardNumber === card.cardNumber && details.billingAddress.city === card.city;
    check(ok, `${card.storageKey.slice(0, 24)}...: number, CVV, holder, expiry, ${label}, title, billing and times`);
  }

  // Agents can use what converted, by the rules it was saved with.
  const sub = await call(vault.resolveLogin('https://accounts.example.com/'));
  check(sub.ok && sub.login.username === 'ann@example.com', 'a login that allowed subdomains fills them');
  check(errorCode(await call(vault.resolveLogin('https://sub.login.shop.test/'))) === 'credential_not_found',
    'a login that did not fills its own host only');
  const lan = await call(vault.resolveLogin('http://192.168.1.20/admin'));
  check(lan.ok && lan.login.username === 'admin', 'an IP host fills over http');
  const visa = MIXED.expected.cards.find((card) => card.cardBrand === 'visa');
  const cards = (await call(vault.listCards())).cards;
  const visaCard = cards.find((card) => card.cardBrand === 'visa');
  check(cards.length === 2 && visaCard && visaCard.title === 'Work Visa' && visaCard.last4 === '1111',
    'the cards list for agents, by title and last four');
  const filled = await call(vault.resolveCard(visaCard.id, (await call(vault.describeCard(visaCard.id))).revision));
  check(filled.ok && filled.details.cvv === visa.cvv && filled.details.billingAddress.line2 === visa.addressLine2,
    'a converted card fills with its edited CVV and address');

  // The old PIN is the new vault's PIN.
  await call(vault.lock());
  check(errorCode(await call(vault.unlock('482913'))) === 'invalid_request', 'a 6-digit PIN does not fit the converted 4-digit vault');
  const again = await call(vault.unlock(MIXED.secret));
  check(again.ok && again.state === 'unlocked' && !again.created && again.pinLength === 4, 'the old PIN unlocks the new vault');
  check(sameJson(again.converted, { logins: 0, cards: 0 }) && sameJson(again.unreadable, MIXED.expected.unreadableKeys),
    'an unlock with the earlier vault still holding entries tries them again and converts nothing new');
  check(model.listEntries(await openStored(harness)).length === 8 && storedVault(harness).rev === 2, 'and saves nothing');
  const status = await call(vault.status());
  check(status.state === 'unlocked' && status.pinLength === 4 && status.legacy.present && status.legacy.logins === 2,
    'status: unlocked with the 4-digit PIN, the unreadable entries still waiting');
  check(status.legacyPinKept === true, "status: the vault keeps the earlier vault's PIN, so the Vault page can suggest a new one");
  check((await call(vault.changePin(MIXED.secret, '13579024'))).pinLength === 8, 'the old PIN can be changed for a longer one');
  check((await call(vault.status())).legacyPinKept === false, 'after which the vault no longer keeps it');
}

// ---- The page port carries counts, never storage keys ---------------------

async function checkPortReports() {
  console.log('\n--- over the page port a conversion report carries counts, not storage keys ---');
  const harness = makeHarness(MIXED);
  const vault = harness.service;
  const extension = harness.chrome.runtime.id;
  const origin = 'chrome-extension://' + extension;
  const senders = {
    vaultPage: { id: extension, url: origin + '/ui/control_panel.html#vault', origin, tab: { id: 4 }, frameId: 0 },
    sidePanel: { id: extension, url: origin + '/ui/sidepanel.html', origin },
  };
  const portCall = async (sender, op, args) => {
    const posted = [];
    const listeners = [];
    vault.servePort({
      name: 'fsb-vault', sender,
      postMessage: (message) => posted.push(JSON.parse(JSON.stringify(message))),
      disconnect() {},
      onMessage: { addListener: (fn) => listeners.push(fn) },
      onDisconnect: { addListener() {} },
    });
    listeners.forEach((fn) => fn({ op, args }));
    for (let i = 0; i < 4000 && posted.length === 0; i += 1) await new Promise((resolve) => setTimeout(resolve, 1));
    return posted[0];
  };
  const unlocked = await portCall(senders.sidePanel, 'unlock', { pin: MIXED.secret });
  const keys = MIXED.expected.unreadableKeys;
  check(unlocked.ok && unlocked.created === true && sameJson(unlocked.converted, { logins: 6, cards: 2 }),
    'the side panel unlock converts the earlier vault');
  check(unlocked.unreadable === keys.length && unlocked.notConverted === 0,
    'and is told how many entries did not open, as a count');
  const text = JSON.stringify(unlocked);
  const storageKeys = keys.concat(Object.keys(MIXED.local).filter((key) => /^(cred_|payment_method_)/.test(key)));
  check(storageKeys.length > 0 && storageKeys.every((key) => !text.includes(key)), 'no storage key (a host or card id) is in the reply');
  const again = await portCall(senders.vaultPage, 'convertLegacy', { secret: MIXED.secret });
  check(again.ok && again.unreadable === keys.length && storageKeys.every((key) => !JSON.stringify(again).includes(key)),
    'convertLegacy for the Vault page: counts too');
  const status = await portCall(senders.vaultPage, 'status');
  check(status.legacyPinKept === true && status.pinLength === 4, 'status over the port says the PIN came from the earlier vault');
}

// ---- 3. A wrong old PIN ---------------------------------------------------

async function checkWrongPin() {
  console.log('\n--- a wrong old PIN ---');
  const harness = makeHarness(MIXED);
  const vault = harness.service;
  const shape = await call(vault.unlock('482613'));
  check(errorCode(shape) === 'invalid_request' && shape.reason === 'pin' && storedThrottle(harness).failures === 0,
    'a PIN of the wrong length is refused and not counted');
  const wrong = await call(vault.unlock('0000'));
  check(errorCode(wrong) === 'vault_bad_pin' && wrong.attemptsLeft === 4 && storedThrottle(harness).failures === 1,
    'a wrong old PIN is vault_bad_pin, counted by the same throttle');
  check(!hasVault(harness) && sameJson(local(harness), MIXED.local)
      && sameJson(harness.chrome.storage.session.snapshot(), MIXED.session),
    'and changes nothing: no vault, the earlier vault and its session state as they were');
  for (let i = 0; i < 4; i += 1) await call(vault.unlock('0000'));
  const waiting = await call(vault.status());
  check(waiting.state === 'legacy' && waiting.retryAfterMs === 30000 && waiting.attemptsLeft === 0, 'after five, status shows the wait');
  const throttled = await call(vault.unlock(MIXED.secret));
  check(errorCode(throttled) === 'vault_unlock_throttled' && throttled.retryAfterMs === 30000 && !hasVault(harness),
    'even the right PIN waits');
  clock.now += 30000;
  const right = await call(vault.unlock(MIXED.secret));
  check(right.ok && right.created && right.converted.logins === 6 && storedThrottle(harness).failures === 0,
    'after the wait the right PIN converts and clears the count');
}

// ---- 4. Running again -----------------------------------------------------

async function checkRerunAfterStop() {
  console.log('\n--- a worker stopped between saving and erasing ---');
  let purgeCalled;
  const reached = new Promise((resolve) => { purgeCalled = resolve; });
  // A reader whose erase never finishes, as when the worker stops there.
  const stalled = Object.create(reader);
  stalled.purgeLegacyVault = () => {
    purgeCalled();
    return new Promise(() => {});
  };
  const harness = makeHarness(MIXED, { service: { legacy: stalled } });
  harness.service.unlock(MIXED.secret);
  await reached;
  check(storedVault(harness).rev === 2 && model.listEntries(await openStored(harness)).length === 8,
    'the vault was saved with every entry');
  check(sameJson(local(harness), MIXED.local), 'and the earlier vault was not erased yet');

  // The worker starts again with the real reader; the vault is still
  // unlocked (session storage lasts until the browser closes).
  const vault = harness.start({ legacy: undefined });
  const status = await call(vault.status());
  check(status.state === 'unlocked' && status.legacy.logins === 8 && status.legacy.cards === 3,
    'after the restart: unlocked, the earlier vault still full');

  // Someone edits a converted login before the conversion runs again.
  const exampleId = (await call(vault.listLogins())).logins.find((login) => login.domain === 'example.com').id;
  check((await call(vault.updateLogin(exampleId, { password: 'changed since' }))).ok, 'a converted login is edited');

  await call(vault.lock());
  const rerun = await call(vault.unlock(MIXED.secret));
  check(rerun.ok && !rerun.created && sameJson(rerun.converted, { logins: 6, cards: 2 }) && sameJson(rerun.remaining, { logins: 2, cards: 1 }),
    'the next unlock with the old PIN finishes the job');
  const { db, found } = await convertedEntries(harness);
  check(model.listEntries(db).length === 8 && Object.values(found).every((views) => views.length === 1),
    'with no entry added twice, the edited one included (its history holds the old password)');
  check(fieldOf(found['cred_example.com'][0].entry, 'Password') === 'changed since', 'the edit stays');
  check(sameJson(legacyKeys(local(harness)), MIXED.expected.unreadableKeys), 'and only the unreadable entries are left');
}

async function checkRerunAfterFailedSave() {
  console.log('\n--- the save of the converted entries fails ---');
  const harness = makeHarness(MIXED);
  const realCommit = harness.store.commitKdbx;
  let failures = 1;
  harness.store.commitKdbx = (change) => {
    if (failures > 0) {
      failures -= 1;
      return Promise.reject(Object.assign(new Error('disk full'), { name: 'FsbVaultError', code: 'vault_storage_error', reason: 'quota' }));
    }
    return realCommit(change);
  };
  const vault = harness.service;
  const first = await call(vault.unlock(MIXED.secret));
  check(first.ok && first.created && first.state === 'unlocked' && !first.converted
      && sameJson(first.conversionError, { code: 'vault_storage_error', reason: 'quota' }),
    'the vault is made and unlocked, and the result says the conversion failed');
  check(model.listEntries(await openStored(harness)).length === 0 && sameJson(local(harness), MIXED.local),
    'nothing was saved, and the earlier vault is untouched');
  const second = await call(vault.convertLegacy(MIXED.secret));
  check(second.ok && sameJson(second.converted, { logins: 6, cards: 2 }), 'convertLegacy with the old PIN converts it all');
  check(model.listEntries(await openStored(harness)).length === 8 && sameJson(legacyKeys(local(harness)), MIXED.expected.unreadableKeys),
    'once');
  const third = await call(vault.convertLegacy(MIXED.secret));
  check(third.ok && sameJson(third.converted, { logins: 0, cards: 0 }) && model.listEntries(await openStored(harness)).length === 8,
    'a third run finds nothing new');
}

async function checkSameKeyFromElsewhere() {
  console.log('\n--- an entry from elsewhere with the same storage key ---');
  const harness = makeHarness(null, { local: STORAGE.pinVault });
  const vault = harness.service;
  check((await call(vault.setup('135790', { keepLegacy: true }))).ok, 'a vault beside the waiting earlier vault');
  // Another profile's converted login for the same host, imported here.
  const db = await openStored(harness);
  const entry = model.createLogin(db, null, {
    url: 'https://example.com', username: 'someone else', password: 'another password', legacyKey: 'cred_example.com',
  });
  check(customData(entry, 'FSB_LegacyKey') === 'cred_example.com', 'it carries the same FSB_LegacyKey');
  const bytes = await engine.saveInternal(db);
  await harness.store.commitKdbx({ expectedRev: storedVault(harness).rev, kdbx: bytes, now: clock.now });
  // As another writer changed the vault, the service reopens it on status().
  check((await call(vault.status())).counts.logins === 1, 'the vault holds that login');
  const result = await call(vault.convertLegacy(STORAGE.pin));
  check(result.ok && sameJson(result.converted, { logins: 2, cards: 1 }) && sameJson(result.remaining, { logins: 0, cards: 0 }),
    'the earlier vault still converts in full');
  const { found } = await convertedEntries(harness);
  const passwords = found['cred_example.com'].map((view) => fieldOf(view.entry, 'Password')).sort();
  check(sameJson(passwords, ['another password', 'correct horse battery']), 'both logins are kept; the earlier one is not mistaken for the other');
  check(!('credentialVaultConfig' in local(harness)), 'with nothing left, the PIN check is erased too');
}

async function checkSameKeyOtherData() {
  console.log('\n--- entries from elsewhere with the same key and secrets, but other notes or billing ---');
  const harness = makeHarness(MIXED);
  const vault = harness.service;
  check((await call(vault.setup('135790', { keepLegacy: true }))).ok, 'a vault beside the waiting earlier vault');
  const login = MIXED.expected.logins.find((item) => item.storageKey === 'cred_example.com');
  const card = MIXED.expected.cards[0];
  const db = await openStored(harness);
  model.createLogin(db, null, {
    url: 'https://example.com', username: login.username, password: login.password, notes: 'notes from elsewhere', legacyKey: login.storageKey,
  });
  const cardInput = { legacyKey: card.storageKey };
  for (const name of ['nickname', 'cardholderName', 'cardNumber', 'expiryMonth', 'expiryYear', 'cvv', 'billingName',
    'addressLine1', 'addressLine2', 'city', 'stateRegion', 'postalCode', 'country']) {
    if (typeof card[name] === 'string') cardInput[name] = card[name];
  }
  cardInput.city = 'Elsewhere';
  model.createCard(db, null, cardInput);
  await harness.store.commitKdbx({ expectedRev: storedVault(harness).rev, kdbx: await engine.saveInternal(db), now: clock.now });
  const result = await call(vault.convertLegacy(MIXED.secret));
  check(result.ok && sameJson(result.converted, { logins: 6, cards: 2 }), 'the earlier vault converts in full');
  const { found } = await convertedEntries(harness);
  check(sameJson(found[login.storageKey].map((view) => fieldOf(view.entry, 'Notes')).sort(), [login.notes, 'notes from elsewhere'].sort()),
    'the login is added beside the one with other notes, so its notes are kept');
  check(sameJson(found[card.storageKey].map((view) => fieldOf(view.entry, 'BillingCity')).sort(), [card.city, 'Elsewhere'].sort()),
    'the card is added beside the one with another billing city, so its address is kept');
  check(sameJson(legacyKeys(local(harness)), MIXED.expected.unreadableKeys), 'and then erased from the earlier vault');
  const again = await call(vault.convertLegacy(MIXED.secret));
  check(again.ok && sameJson(again.converted, { logins: 0, cards: 0 }) && model.listEntries(await openStored(harness)).length === 10,
    'a second run adds nothing');
}

// Values a save changes: KDBX's XML turns CR LF and a lone CR into LF and
// drops the control characters it does not allow, in fields it does not
// protect. A conversion that compared the values before the save never
// found such an entry held, so it kept the earlier entry and added it again
// on every unlock.
async function textASaveChanges() {
  return {
    'cred_crlf.example': await sealWithPin(MIXED, {
      domain: 'crlf.example', username: 'u\u000bser', password: 'crlf-secret\r\nx',
      notes: 'line1\r\nline2\rline3\u0001end\ttab', createdAt: clock.now, updatedAt: clock.now,
    }),
    'payment_method_crlf-card': await sealWithPin(MIXED, {
      id: 'crlf-card', nickname: 'Home\u0007card', cardholderName: 'Ann Example', cardNumber: '6011111111111117',
      cardBrand: 'discover', expiryMonth: '02', expiryYear: '2031', cvv: '987', billingName: 'Ann Example',
      addressLine1: 'Flat 2\r\n10 Road', city: 'Town', country: 'GB', createdAt: clock.now, updatedAt: clock.now,
    }),
  };
}

async function checkTextASaveChanges() {
  console.log('\n--- notes, user names and billing a save changes (CR LF, a lone CR, control characters) ---');
  const extra = await textASaveChanges();
  const harness = makeHarness(MIXED, { local: extra });
  const vault = harness.service;
  const first = await call(vault.unlock(MIXED.secret));
  check(first.ok && sameJson(first.converted, { logins: 7, cards: 3 }) && sameJson(first.notConverted, []),
    'the first unlock converts them, and reports nothing as not converted');
  check(sameJson(legacyKeys(local(harness)), MIXED.expected.unreadableKeys), 'and erases them from the earlier vault');
  const { found } = await convertedEntries(harness);
  const login = found['cred_crlf.example'] && found['cred_crlf.example'][0].entry;
  const card = found['payment_method_crlf-card'] && found['payment_method_crlf-card'][0].entry;
  check(!!login && fieldOf(login, 'Notes') === 'line1\nline2\nline3end\ttab' && fieldOf(login, 'UserName') === 'user'
      && fieldOf(login, 'Password') === 'crlf-secret\r\nx',
    'the login holds its text as a save leaves it; the protected password keeps its CR LF');
  check(!!card && fieldOf(card, 'BillingAddressLine1') === 'Flat 2\n10 Road' && fieldOf(card, 'Title') === 'Homecard'
      && fieldOf(card, 'CardNumber') === '6011111111111117', 'so does the card');
  await call(vault.lock());
  const second = await call(vault.unlock(MIXED.secret));
  check(second.ok && sameJson(second.converted, { logins: 0, cards: 0 }) && sameJson(second.notConverted, [])
      && model.listEntries(await openStored(harness)).length === 10 && storedVault(harness).rev === 2,
    'a second unlock adds nothing and reports nothing as not converted');

  // Stopped between saving and erasing: the rerun must see them as held.
  let purgeCalled;
  const reached = new Promise((resolve) => { purgeCalled = resolve; });
  const stalled = Object.create(reader);
  stalled.purgeLegacyVault = () => {
    purgeCalled();
    return new Promise(() => {});
  };
  const stopped = makeHarness(MIXED, { local: extra, service: { legacy: stalled } });
  stopped.service.unlock(MIXED.secret);
  await reached;
  const restarted = stopped.start({ legacy: undefined });
  await call(restarted.lock());
  const rerun = await call(restarted.unlock(MIXED.secret));
  check(rerun.ok && sameJson(rerun.converted, { logins: 7, cards: 3 }) && sameJson(rerun.notConverted, [])
      && model.listEntries(await openStored(stopped)).length === 10 && storedVault(stopped).rev === 2,
    'after a stop between saving and erasing, the rerun finds them held: nothing is added twice');
  check(sameJson(legacyKeys(local(stopped)), MIXED.expected.unreadableKeys), 'and erases them');
}

async function checkStopBeforeSave() {
  console.log('\n--- a worker stopped after making the vault, before saving the entries ---');
  const harness = makeHarness(MIXED);
  let reached;
  const stalled = new Promise((resolve) => { reached = resolve; });
  // The save of the converted entries never finishes, as when the worker stops there.
  harness.store.commitKdbx = () => {
    reached();
    return new Promise(() => {});
  };
  harness.service.unlock(MIXED.secret);
  await stalled;
  check(storedVault(harness).rev === 1 && !!sessionKey(harness) && model.listEntries(await openStored(harness)).length === 0
      && sameJson(local(harness), MIXED.local), 'the vault was made and unlocked, empty, and the earlier vault is untouched');

  // The worker starts again; session storage still holds the vault key.
  const vault = harness.start();
  const status = await call(vault.status());
  check(status.state === 'unlocked' && status.counts.total === 0 && status.legacy.logins === 8 && status.legacy.cards === 3,
    'after the restart: unlocked and empty, the earlier vault still full');
  const missing = await call(vault.resolveLogin('https://example.com/'));
  check(errorCode(missing) === 'credential_not_found' && missing.legacy === true,
    'a fill finds nothing, and is told that logins still wait in the earlier vault');
  const wrong = await call(vault.unlock('0000'));
  check(errorCode(wrong) === 'vault_bad_pin' && storedThrottle(harness).failures === 1,
    'unlock on the unlocked vault checks the PIN, counted');
  const rerun = await call(vault.unlock(MIXED.secret));
  check(rerun.ok && rerun.alreadyUnlocked === true && sameJson(rerun.converted, { logins: 6, cards: 2 })
      && storedThrottle(harness).failures === 0, 'with the right PIN it converts everything, without locking first');
  check((await call(vault.resolveLogin('https://example.com/'))).ok && sameJson(legacyKeys(local(harness)), MIXED.expected.unreadableKeys),
    'the login fills, and only the unreadable entries are left');

  const plainVault = makeHarness(null);
  await call(plainVault.service.setup('135790'));
  const plainMissing = await call(plainVault.service.resolveLogin('https://example.com/'));
  const plainAgain = await call(plainVault.service.unlock('000000'));
  check(errorCode(plainMissing) === 'credential_not_found' && !('legacy' in plainMissing)
      && plainAgain.ok && plainAgain.alreadyUnlocked === true && storedThrottle(plainVault).failures === 0,
    'with no earlier vault, a miss says nothing more and unlock on an unlocked vault checks nothing');
}

async function checkReadBackBeforeErase() {
  console.log('\n--- only what the stored vault is read back to hold is erased ---');
  const harness = makeHarness(MIXED);
  const realCommit = harness.store.commitKdbx;
  // A store that reports a save it did not make: it keeps the file it had.
  harness.store.commitKdbx = (change) => realCommit(Object.assign({}, change, { kdbx: storedVault(harness).kdbx }));
  const result = await call(harness.service.unlock(MIXED.secret));
  const readable = MIXED.expected.logins.map((login) => login.storageKey).concat(MIXED.expected.cards.map((card) => card.storageKey)).sort();
  check(result.ok && result.created && sameJson(result.converted, { logins: 0, cards: 0 })
      && sameJson(result.notConverted.slice().sort(), readable) && sameJson(result.remaining, { logins: 8, cards: 3 }),
    'the save reported success, but the stored vault holds none of the entries: none count as converted');
  check(sameJson(legacyKeys(local(harness)), legacyKeys(MIXED.local)) && legacyKeys(MIXED.local).every((key) => local(harness)[key] === MIXED.local[key]),
    'and the earlier vault keeps every entry, unchanged');
}

async function checkFailedConversionAfterUnlock() {
  console.log('\n--- the conversion after an unlock fails ---');
  const harness = makeHarness(null, { local: STORAGE.pinVault });
  check((await call(harness.service.setup(STORAGE.pin, { keepLegacy: true }))).ok, 'a vault with the earlier PIN, the earlier vault waiting');
  await call(harness.service.lock());
  const realCommit = harness.store.commitKdbx;
  let failures = 1;
  harness.store.commitKdbx = (change) => {
    if (failures > 0) {
      failures -= 1;
      return Promise.reject(Object.assign(new Error('disk full'), { name: 'FsbVaultError', code: 'vault_storage_error', reason: 'quota' }));
    }
    return realCommit(change);
  };
  const unlocked = await call(harness.service.unlock(STORAGE.pin));
  check(unlocked.ok && unlocked.state === 'unlocked' && !unlocked.converted
      && sameJson(unlocked.conversionError, { code: 'vault_storage_error', reason: 'quota' }),
    'the unlock succeeds and says the conversion failed, as a new vault\'s does');
  check(legacyKeys(local(harness)).length === 3, 'nothing is erased');
  const retried = await call(harness.service.convertLegacy(STORAGE.pin));
  check(retried.ok && sameJson(retried.converted, { logins: 2, cards: 1 }) && legacyKeys(local(harness)).length === 0,
    'convertLegacy brings it over afterwards');
}

async function checkSettled() {
  console.log('\n--- once the earlier vault has settled for this vault ---');
  // Converted, with entries left that never open (another extension's, say).
  let summaries = 0;
  const counting = Object.create(reader);
  counting.getLegacyVaultSummary = () => {
    summaries += 1;
    return reader.getLegacyVaultSummary();
  };
  const harness = makeHarness(MIXED, { service: { legacy: counting } });
  const vault = harness.service;
  check((await call(vault.unlock(MIXED.secret))).ok && (await call(vault.status())).legacy.present,
    'converted, the entries that never open still in the earlier vault');
  const before = summaries;
  const miss = await call(vault.resolveLogin('https://nowhere.example/'));
  check(errorCode(miss) === 'credential_not_found' && !('legacy' in miss) && summaries === before,
    'a miss no longer says logins wait in the earlier vault, and reads nothing of it');
  const again = await call(vault.unlock('0000'));
  check(again.ok && again.alreadyUnlocked === true && !again.converted && storedThrottle(harness).failures === 0,
    'unlock on the unlocked vault checks no PIN and converts nothing');
  const restarted = harness.start();
  const missAfterRestart = await call(restarted.resolveLogin('https://nowhere.example/'));
  check(errorCode(missAfterRestart) === 'credential_not_found' && !('legacy' in missAfterRestart), 'also after the worker restarts');

  // A vault whose PIN is not the earlier vault's, the earlier vault left waiting.
  const other = makeHarness(MIXED);
  check((await call(other.service.setup('135790', { keepLegacy: true }))).ok, 'a vault with its own PIN beside the waiting earlier vault');
  const otherMiss = await call(other.service.resolveLogin('https://example.com/'));
  check(errorCode(otherMiss) === 'credential_not_found' && !('legacy' in otherMiss),
    'misses do not offer an unlock this PIN cannot finish');
  const otherAgain = await call(other.service.unlock('000000'));
  check(otherAgain.ok && otherAgain.alreadyUnlocked === true && storedThrottle(other).failures === 0, 'and unlock checks nothing');
  check(sameJson((await call(other.service.convertLegacy(MIXED.secret))).converted, { logins: 6, cards: 2 }),
    'convertLegacy with the earlier PIN still brings it over');

  // A passphrase vault stopped after making the vault, before saving into it.
  const pass = makeHarness(PASSPHRASE);
  let saving;
  const stalled = new Promise((resolve) => { saving = resolve; });
  pass.store.commitKdbx = () => {
    saving();
    return new Promise(() => {});
  };
  pass.service.unlock(PASSPHRASE.secret, { newPin: '135790' });
  await stalled;
  const passVault = pass.start();
  const passMiss = await call(passVault.resolveLogin('https://accounts.example.org/'));
  check(errorCode(passMiss) === 'credential_not_found' && !('legacy' in passMiss),
    'a passphrase vault: no PIN brings it over, so a miss does not offer the unlock step');
  const passAgain = await call(passVault.unlock('000000'));
  check(passAgain.ok && passAgain.alreadyUnlocked === true && storedThrottle(pass).failures === 0, 'nor does unlock check a PIN');
  const passStatus = await call(passVault.status());
  check(passStatus.legacy.present && passStatus.legacy.passphrase, 'status shows the earlier vault waiting for its passphrase');
  check(sameJson((await call(passVault.convertLegacy(PASSPHRASE.secret))).converted, { logins: 1, cards: 1 }),
    'convertLegacy with the passphrase brings it over');

  // A profile that never had the earlier vault, the most common one. Its
  // summary reads all of chrome.storage.local, so once setup has found it
  // empty, misses and unlock on the unlocked vault must not read it again.
  const fresh = makeHarness(null, { local: { someSetting: 1, fsbSessions: 'x'.repeat(1000) } });
  let fullReads = 0;
  const readArea = fresh.chrome.storage.local.get.bind(fresh.chrome.storage.local);
  fresh.chrome.storage.local.get = (query) => {
    if (query === undefined || query === null) fullReads += 1;
    return readArea(query);
  };
  const freshMeta = () => fresh.idb.read(DB, STORE, 'meta') || {};
  check((await call(fresh.service.setup('135790'))).ok && freshMeta().legacySettledAt === clock.now,
    'no earlier vault at all: setup settles it');
  await call(fresh.service.saveLogin('https://a.example/', { username: 'a', password: 'legacy-secret' }));
  fullReads = 0;
  const freshMisses = [];
  for (let i = 0; i < 5; i += 1) freshMisses.push(await call(fresh.service.resolveLogin('https://missing.example/login')));
  check(freshMisses.every((miss) => errorCode(miss) === 'credential_not_found' && !('legacy' in miss)) && fullReads === 0,
    'no earlier vault at all: misses read none of chrome.storage.local');
  const freshAgain = await call(fresh.service.unlock('000000'));
  check(freshAgain.ok && freshAgain.alreadyUnlocked === true && fullReads === 0 && storedThrottle(fresh).failures === 0,
    'no earlier vault at all: unlock on the unlocked vault reads nothing and checks no PIN');
  // A vault that did not settle when it was made (the reader did not
  // answer then, say): the first miss that finds the earlier vault empty
  // settles it.
  await fresh.store.updateMeta((meta) => Object.assign(meta, { legacySettledAt: 0 }));
  fullReads = 0;
  await call(fresh.service.resolveLogin('https://missing.example/login'));
  const firstMissReads = fullReads;
  await call(fresh.service.resolveLogin('https://missing.example/login'));
  await call(fresh.service.unlock('000000'));
  check(firstMissReads === 1 && fullReads === 1 && freshMeta().legacySettledAt === clock.now,
    'not settled yet: the first miss finds the earlier vault empty and settles it; nothing reads it after that');
}

// ---- 5. A passphrase vault -------------------------------------------------

async function checkPassphraseVault() {
  console.log('\n--- a vault from before PINs (a passphrase) ---');
  const harness = makeHarness(PASSPHRASE);
  const vault = harness.service;
  const status = await call(vault.status());
  check(status.state === 'legacy' && status.pinLength === null && status.legacy.passphrase === true,
    'status: legacy, opened by a passphrase (no PIN length)');
  const noPin = await call(vault.unlock(PASSPHRASE.secret));
  check(errorCode(noPin) === 'vault_new_pin_required' && noPin.reason === 'passphrase' && noPin.legacy === true,
    'the passphrase alone is vault_new_pin_required: a new PIN is needed');
  check(storedThrottle(harness).failures === 0 && !hasVault(harness), 'which is not counted and makes nothing');
  check(errorCode(await call(vault.unlock(PASSPHRASE.secret, { newPin: '1234' }))) === 'invalid_request',
    'the new PIN must be 6 or 8 digits');
  const wrong = await call(vault.unlock('correct horse 2', { newPin: '135790' }));
  check(errorCode(wrong) === 'vault_bad_pin' && wrong.error === 'Wrong passphrase' && storedThrottle(harness).failures === 1 && !hasVault(harness),
    'a wrong passphrase is a wrong PIN, counted, and says passphrase');
  // A passphrase the reader finds of the wrong shape is refused as a
  // passphrase, not a PIN, and not counted.
  const shapeReader = Object.create(reader);
  shapeReader.readLegacyVault = async () => ({ success: false, errorCode: 'invalid_pin', reason: 'format', error: 'Enter the passphrase' });
  const shaped = await call(harness.start({ legacy: shapeReader }).unlock(PASSPHRASE.secret, { newPin: '135790' }));
  check(errorCode(shaped) === 'invalid_request' && shaped.reason === 'passphrase' && storedThrottle(harness).failures === 1,
    'a passphrase of the wrong shape is invalid_request (passphrase), not counted');
  harness.start({ legacy: undefined });
  const made = await call(harness.service.unlock(PASSPHRASE.secret, { newPin: '135790' }));
  check(made.ok && made.created && made.pinLength === 6 && sameJson(made.converted, { logins: 1, cards: 1 }),
    'with a new PIN, the passphrase converts the login and the card');
  check(legacyKeys(local(harness)).length === 0 && !('credentialVaultConfig' in local(harness)),
    'and the earlier vault is gone, its passphrase check included');
  const { found } = await convertedEntries(harness);
  const card = found[PASSPHRASE.expected.cards[0].storageKey][0].entry;
  check(fieldOf(card, 'CardType') === 'Mastercard' && fieldOf(card, 'Title') === 'Travel' && fieldOf(card, 'Expiry') === '09/2030',
    'the card keeps its brand, title and expiry');
  await call(harness.service.lock());
  check(errorCode(await call(harness.service.unlock(PASSPHRASE.secret))) === 'invalid_request', 'the passphrase no longer unlocks anything');
  check((await call(harness.service.unlock('135790'))).ok, 'the new PIN does');
  check((await call(harness.service.status())).legacyPinKept === false, 'a vault made with a new PIN keeps no earlier PIN');

  // A PIN check FSB did not write (its salt is damaged) cannot be read.
  const broken = makeHarness(MIXED, { local: { credentialVaultConfig: Object.assign({}, MIXED.local.credentialVaultConfig, { salt: 'not base64!' }) } });
  const damagedConfig = await call(broken.service.unlock(MIXED.secret));
  check(errorCode(damagedConfig) === 'vault_storage_error' && damagedConfig.reason === 'legacy_damaged'
      && storedThrottle(broken).failures === 0 && !hasVault(broken) && sameJson(legacyKeys(local(broken)), legacyKeys(MIXED.local)),
    'a damaged PIN check is vault_storage_error (legacy_damaged), not counted, and changes nothing');
}

// ---- 6. Logins from before the earlier vault had a PIN -----------------------

async function checkPreVault() {
  console.log('\n--- logins from before the earlier vault had a PIN ---');
  const harness = makeHarness(null, { local: STORAGE.preVault });
  const vault = harness.service;
  const status = await call(vault.status());
  check(status.state === 'legacy' && status.legacy.pinProtected === false && status.legacy.logins === 1, 'status: legacy, no PIN');
  const unlock = await call(vault.unlock('123456'));
  check(errorCode(unlock) === 'vault_not_configured' && unlock.legacy === true, 'there is no PIN to unlock with');
  const convert = await call(vault.convertLegacy(''));
  check(errorCode(convert) === 'vault_new_pin_required' && convert.reason === 'no_pin', 'convertLegacy asks for a new PIN');
  const made = await call(vault.setup('246810'));
  check(made.ok && made.created && made.pinLength === 6 && sameJson(made.converted, { logins: 1, cards: 0 }),
    'setup with a new PIN converts them');
  const { found } = await convertedEntries(harness);
  const entry = found['cred_old.example'] && found['cred_old.example'][0].entry;
  check(!!entry && fieldOf(entry, 'Password') === 'legacy-secret' && fieldOf(entry, 'URL') === 'https://old.example'
      && customData(entry, 'FSB_Match') === 'exact', 'the login, for its own host only');
  check(legacyKeys(local(harness)).length === 0 && sameJson(made.turnedOn, ['enableLogin']), 'erased, and Auto-Login turned on');

  const viaConvert = makeHarness(null, { local: STORAGE.preVault });
  const result = await call(viaConvert.service.convertLegacy('', { newPin: '24681357' }));
  check(result.ok && result.created && result.pinLength === 8 && result.converted.logins === 1,
    'convertLegacy with a new PIN does the same');
}

// ---- 7. A vault already there ----------------------------------------------

async function checkExistingVault() {
  console.log('\n--- a vault already there ---');
  const harness = makeHarness(MIXED);
  const vault = harness.service;
  const refused = await call(vault.setup('135790'));
  check(errorCode(refused) === 'vault_exists' && refused.legacy === true && !hasVault(harness),
    'setup is vault_exists (legacy: true) while the earlier vault waits for its PIN');
  const made = await call(vault.setup('135790', { keepLegacy: true }));
  check(made.ok && made.created && !made.converted && legacyKeys(local(harness)).length === 11,
    'with keepLegacy it makes a vault and leaves the earlier one waiting');
  const status = await call(vault.status());
  check(status.state === 'unlocked' && status.legacy.present && status.legacy.logins === 8, 'status shows both');

  const wrong = await call(vault.convertLegacy('0000'));
  check(errorCode(wrong) === 'vault_bad_pin' && storedThrottle(harness).failures === 1, "convertLegacy counts a wrong earlier PIN");
  check(errorCode(await call(vault.convertLegacy('135790'))) === 'invalid_request', "the new vault's PIN does not fit the earlier one");
  await call(vault.lock());
  check(errorCode(await call(vault.convertLegacy(MIXED.secret))) === 'vault_locked', 'a locked vault must be unlocked first');
  const unlocked = await call(vault.unlock('135790'));
  check(unlocked.ok && !unlocked.converted && storedThrottle(harness).failures === 0,
    'unlocking with a PIN the earlier vault does not take converts nothing and counts nothing against it');
  const converted = await call(vault.convertLegacy(MIXED.secret));
  check(converted.ok && sameJson(converted.converted, { logins: 6, cards: 2 }) && converted.remaining.logins === 2,
    'convertLegacy with the earlier PIN adds them to this vault');

  // A 6-digit earlier PIN can be the new vault's PIN as well.
  const same = makeHarness(null, { local: STORAGE.pinVault });
  await call(same.service.setup(STORAGE.pin, { keepLegacy: true }));
  await call(same.service.lock());
  const both = await call(same.service.unlock(STORAGE.pin));
  check(both.ok && sameJson(both.converted, { logins: 2, cards: 1 }) && legacyKeys(local(same)).length === 0,
    'unlocking with a PIN that opens both vaults brings the earlier one over');

  // Guesses at the earlier vault's PIN keep a count of their own: the
  // correct PIN of the new vault, which the guesser knows, clears only
  // the shared count, so it buys no more guesses at the old PIN.
  const cycle = makeHarness(MIXED);
  await call(cycle.service.setup('135790', { keepLegacy: true }));
  const guesses = ['0000', '0001', '0002', '0003', '0004', '0005'].filter((guess) => guess !== MIXED.secret);
  for (let i = 0; i < 4; i += 1) await call(cycle.service.convertLegacy(guesses[i]));
  await call(cycle.service.lock());
  const reopened = await call(cycle.service.unlock('135790'));
  check(reopened.ok && storedThrottle(cycle).failures === 0 && storedLegacyThrottle(cycle).failures === 4,
    "the new vault's correct PIN clears its own count, not the old PIN's");
  const fifth = await call(cycle.service.convertLegacy(guesses[4]));
  check(errorCode(fifth) === 'vault_bad_pin' && fifth.attemptsLeft === 0 && fifth.retryAfterMs === 30000,
    'so the fifth wrong guess at the old PIN still starts the pause');
  const paused = await call(cycle.service.convertLegacy(MIXED.secret));
  check(errorCode(paused) === 'vault_unlock_throttled' && paused.retryAfterMs === 30000 && legacyKeys(local(cycle)).length === 11,
    'and even the right old PIN waits, converting nothing');
  const openStatus = await call(cycle.service.status());
  check(openStatus.state === 'unlocked' && openStatus.retryAfterMs === 30000 && openStatus.attemptsLeft === 0,
    "the open vault's status gives that wait, for the old vault's panel");
  await call(cycle.service.lock());
  const lockedStatus = await call(cycle.service.status());
  check(lockedStatus.state === 'locked' && lockedStatus.retryAfterMs === 0, 'while the locked vault itself does not wait');
  check((await call(cycle.service.unlock('135790'))).ok, "and its own unlock does not wait for the old PIN's count");
  clock.now += 30000;
  const after = await call(cycle.service.convertLegacy(MIXED.secret));
  check(after.ok && sameJson(after.converted, { logins: 6, cards: 2 }) && storedLegacyThrottle(cycle).failures === 0,
    'after the wait the right old PIN converts and clears its count');

  // An unlock of a locked vault tries its PIN at the earlier vault's,
  // counted in that vault's own record and only while it holds no wrong
  // try: Change PIN, lock and unlock again buys no run of guesses.
  const guessing = makeHarness(null, { local: STORAGE.pinVault });
  const waiting = legacyKeys(local(guessing)).length;
  await call(guessing.service.setup('135790', { keepLegacy: true }));
  let current = '135790';
  const unlocks = [];
  for (const next of ['111111', '222222', STORAGE.pin]) {
    await call(guessing.service.changePin(current, next));
    current = next;
    await call(guessing.service.lock());
    unlocks.push(await call(guessing.service.unlock(next)));
  }
  check(unlocks.every((result) => result.ok && !result.converted) && legacyKeys(local(guessing)).length === waiting
      && storedLegacyThrottle(guessing).failures === 1 && storedThrottle(guessing).failures === 0,
    'only the first unlock tries the old PIN, and counts it; the right PIN, reached by Change PIN, converts nothing');
  const resetAndSetup = makeHarness(null, { local: STORAGE.pinVault });
  for (const pin of ['333333', '444444']) {
    await call(resetAndSetup.service.reset());
    await call(resetAndSetup.service.setup(pin, { keepLegacy: true }));
    await call(resetAndSetup.service.lock());
    await call(resetAndSetup.service.unlock(pin));
  }
  check(storedLegacyThrottle(resetAndSetup).failures === 1, 'nor does reset and setup: the old PIN\'s count outlives the vault');
  const own = await call(guessing.service.convertLegacy(STORAGE.pin));
  check(own.ok && own.converted.logins > 0 && storedLegacyThrottle(guessing).failures === 0,
    'convertLegacy with the old PIN still converts, and clears its count');
}

// ---- 8. Leftovers ----------------------------------------------------------

async function checkLeftovers() {
  console.log('\n--- entries FSB cannot store, deleting, reset ---');
  const badCard = await sealWithPin(MIXED, {
    id: 'bad-number', nickname: 'Typo', cardholderName: 'Ann Example', cardNumber: '4111111111111112',
    expiryMonth: '01', expiryYear: '2031', cvv: '111', createdAt: clock.now, updatedAt: clock.now,
  });
  const harness = makeHarness(MIXED, { local: { 'payment_method_bad-number': badCard } });
  const vault = harness.service;
  const result = await call(vault.unlock(MIXED.secret));
  check(result.ok && sameJson(result.notConverted, ['payment_method_bad-number']) && sameJson(result.converted, { logins: 6, cards: 2 }),
    'a card whose number fails its check is listed as not converted');
  check(local(harness)['payment_method_bad-number'] === badCard && sameJson(result.remaining, { logins: 2, cards: 2 }), 'and stays');

  // Reset keeps the wrong-PIN count while the earlier vault waits.
  await call(vault.convertLegacy('0000'));
  const reset = await call(vault.reset());
  check(reset.ok && reset.state === 'legacy' && storedThrottle(harness).failures === 1,
    'reset keeps the wrong-PIN count while a PIN still guards the earlier vault');

  check(errorCode(await call(vault.deleteLegacy())) === 'invalid_request'
      && errorCode(await call(vault.deleteLegacy({ confirm: 'yes' }))) === 'invalid_request'
      && legacyKeys(local(harness)).length === 4, 'deleteLegacy needs { confirm: true }');
  const deleted = await call(vault.deleteLegacy({ confirm: true }));
  check(deleted.ok && deleted.removed === 4, 'then it erases the 4 entries left, unreadable ones included');
  const gone = local(harness);
  check(legacyKeys(gone).length === 0 && !('credentialVaultConfig' in gone), 'with the PIN check');
  check(storedThrottle(harness).failures === 0 && storedLegacyThrottle(harness).failures === 0,
    "and, with no vault left, the wrong-PIN count, the old PIN's own included");
  const status = await call(vault.status());
  check(status.state === 'none' && status.legacy && !status.legacy.present, 'status: nothing left');
  check(errorCode(await call(vault.setup('135790'))) === null, 'and a new vault can be set up');
  check(sameJson((await call(vault.legacySummary())).legacy,
    { present: false, pinProtected: false, pinLength: null, passphrase: false, logins: 0, cards: 0 }), 'legacySummary reports nothing left');

  // An earlier vault left with no entries is erased when a vault is made.
  const empty = makeHarness(null, { local: { credentialVaultConfig: MIXED.local.credentialVaultConfig } });
  check((await call(empty.service.status())).state === 'none', 'a PIN check with no entries reads as no vault');
  check((await call(empty.service.setup('135790'))).ok && !('credentialVaultConfig' in local(empty)),
    'setup erases that leftover PIN check');
}

// ---- 9. Across every run -----------------------------------------------------

function checkAcrossRuns() {
  console.log('\n--- across every run ---');
  const all = harnesses.flatMap((harness) => harness.chrome.runtime.sent);
  check(all.length > 20 && all.every((message) => sameJson(sortedKeys(message), ['action', 'rev']) && message.action === 'vaultChanged'
      && Number.isInteger(message.rev) && message.rev >= 0), `all ${all.length} vaultChanged messages are { action, rev } alone`);
  // Entry ids and card revisions ("2/<uuid>") are random hex, which can hold
  // a short CVV such as "321" by chance (about 1 run in 75 did), so they
  // are blanked before the search.
  const text = JSON.stringify(results.filter((result) => !(result && result.login && result.login.password))
    .filter((result) => !(result && result.details))).replace(/"[0-9a-f]{32}"/g, '""')
    .replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g, '');
  check(results.length > 50 && SECRETS.every((secret) => !text.includes(secret)), 'no result but a fill holds a secret');
  check(harnesses.filter((harness) => hasVault(harness)).every((harness) => {
    const names = sortedKeys(harness.chrome.storage.session.snapshot());
    return names.length === 0 || sameJson(names, ['fsbVaultKey']);
  }), 'session storage ends with fsbVaultKey alone wherever a vault was made');
}

async function main() {
  await checkFrozenCopy();
  await checkMixedConversion();
  await checkWrongPin();
  await checkRerunAfterStop();
  await checkRerunAfterFailedSave();
  await checkSameKeyFromElsewhere();
  await checkSameKeyOtherData();
  await checkTextASaveChanges();
  await checkStopBeforeSave();
  await checkReadBackBeforeErase();
  await checkFailedConversionAfterUnlock();
  await checkSettled();
  await checkPassphraseVault();
  await checkPreVault();
  await checkExistingVault();
  await checkLeftovers();
  await checkPortReports();
  checkAcrossRuns();

  console.log(`\nvault-legacy-conversion: ${passed} passed, ${failed} failed`);
  process.exit(failed > 0 ? 1 : 0);
}

main().catch((error) => {
  console.error('vault-legacy-conversion: crashed:', error && error.stack ? error.stack : error);
  process.exit(1);
});
