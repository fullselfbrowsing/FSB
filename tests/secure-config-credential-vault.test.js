'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { webcrypto } = require('crypto');

let passed = 0;
let failed = 0;

function assert(cond, msg) {
  if (cond) {
    passed++;
    console.log('  PASS:', msg);
  } else {
    failed++;
    console.error('  FAIL:', msg);
  }
}

function assertEqual(actual, expected, msg) {
  assert(actual === expected, `${msg} (expected: ${expected}, got: ${actual})`);
}

function createStorageArea(initial = {}) {
  const store = { ...initial };
  return {
    async get(keys) {
      if (keys == null) return { ...store };
      if (Array.isArray(keys)) {
        const out = {};
        keys.forEach((key) => {
          if (Object.prototype.hasOwnProperty.call(store, key)) out[key] = store[key];
        });
        return out;
      }
      if (typeof keys === 'string') {
        return Object.prototype.hasOwnProperty.call(store, keys) ? { [keys]: store[keys] } : {};
      }
      if (typeof keys === 'object') {
        const out = {};
        Object.keys(keys).forEach((key) => {
          out[key] = Object.prototype.hasOwnProperty.call(store, key) ? store[key] : keys[key];
        });
        return out;
      }
      return { ...store };
    },
    async set(values) {
      Object.assign(store, values);
    },
    async remove(keys) {
      const list = Array.isArray(keys) ? keys : [keys];
      list.forEach((key) => {
        delete store[key];
      });
    },
    _dump() {
      return { ...store };
    }
  };
}

function loadSecureConfig(localSeed = {}, sessionSeed = {}, extensionId = 'test-extension-id') {
  const local = createStorageArea(localSeed);
  const session = createStorageArea(sessionSeed);
  const context = {
    chrome: {
      runtime: { id: extensionId },
      storage: { local, session }
    },
    crypto: webcrypto,
    atob: (value) => Buffer.from(value, 'base64').toString('binary'),
    btoa: (value) => Buffer.from(value, 'binary').toString('base64'),
    TextEncoder,
    TextDecoder,
    URL,
    console,
    self: {},
    window: undefined,
    module: undefined,
    exports: undefined,
    require: undefined,
    setTimeout,
    clearTimeout
  };

  const source = fs.readFileSync(path.join(__dirname, '..', 'extension', 'config', 'secure-config.js'), 'utf8');
  vm.runInNewContext(`${source}\nthis.__secureConfig = secureConfig;`, context, { filename: 'secure-config.js' });

  return {
    secureConfig: context.__secureConfig,
    storageLocal: local,
    storageSession: session
  };
}

// FSB's earlier PIN vault (0.9.95 and before) was replaced by the FSB vault in
// extension/vault/. What remains in secure-config.js only reads the old vault,
// so the vault service can convert it, and erases the entries it converted.
// The fixtures were written by the code that shipped the old vault
// (storage.json by it directly; mixed-vault.json and v1-vault.json by
// tests/fixtures/legacy-vault/generate.js running a frozen copy of it), so
// these checks prove old data still decrypts.
const FIXTURES = path.join(__dirname, 'fixtures', 'legacy-vault');
const fixture = JSON.parse(fs.readFileSync(path.join(FIXTURES, 'storage.json'), 'utf8'));
const mixed = JSON.parse(fs.readFileSync(path.join(FIXTURES, 'mixed-vault.json'), 'utf8'));
const passphraseVault = JSON.parse(fs.readFileSync(path.join(FIXTURES, 'v1-vault.json'), 'utf8'));

// The same values, whatever order their keys are in.
function canonical(value) {
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.keys(value).sort().map((key) => [key, canonical(value[key])]));
  }
  return value;
}

function sameValues(actual, expected) {
  return JSON.stringify(canonical(actual)) === JSON.stringify(canonical(expected));
}

const LOGIN_KEYS = ['allowSubdomains', 'createdAt', 'domain', 'notes', 'password', 'storageKey', 'updatedAt', 'username'];
const CARD_KEYS = [
  'addressLine1', 'addressLine2', 'billingName', 'cardBrand', 'cardNumber', 'cardholderName', 'city', 'country',
  'createdAt', 'cvv', 'expiryMonth', 'expiryYear', 'id', 'nickname', 'postalCode', 'stateRegion', 'storageKey', 'updatedAt'
];

async function run() {
  console.log('\n--- the vault API is gone ---');
  {
    const { secureConfig } = loadSecureConfig();
    for (const name of [
      'createCredentialVault', 'unlockCredentialVault', 'saveCredential', 'getCredential', 'getFullCredential',
      'getAllCredentials', 'savePaymentMethod', 'getFullPaymentMethod', 'unlockPaymentMethods'
    ]) {
      assert(typeof secureConfig[name] !== 'function', `secureConfig.${name} no longer exists`);
    }
    assertEqual(secureConfig.normalizeDomain('https://www.example.com/login'), 'example.com', 'normalizeDomain still strips www');
    assertEqual(secureConfig.getParentDomain('mail.google.co.uk'), 'google.co.uk', 'getParentDomain still handles multi-level TLDs');
  }

  console.log('\n--- empty install ---');
  {
    const { secureConfig } = loadSecureConfig();
    const summary = await secureConfig.getLegacyVaultSummary();
    assert(!summary.present, 'no legacy data reports present: false');
    assertEqual(summary.passphrase, false, 'no legacy data needs no passphrase');
    const read = await secureConfig.readLegacyVault('');
    assert(read.success && read.logins.length === 0 && read.cards.length === 0, 'reading an empty install yields nothing');
    assert(Array.isArray(read.unreadableKeys) && read.unreadableKeys.length === 0 && read.unreadable === 0, 'and nothing unreadable');
  }

  console.log('\n--- PIN-protected vault written by the old code ---');
  {
    const { secureConfig, storageLocal, storageSession } = loadSecureConfig(
      fixture.pinVault,
      { fsbCredentialVaultSessionKey: 'stale', fsbPaymentAccessUnlocked: true }
    );
    const summary = await secureConfig.getLegacyVaultSummary();
    assert(summary.present && summary.pinProtected, 'summary reports a PIN-protected legacy vault');
    assertEqual(summary.pinLength, 6, 'summary reports the PIN length');
    assertEqual(summary.logins, 2, 'summary counts both logins');
    assertEqual(summary.cards, 1, 'summary counts the card');

    const wrong = await secureConfig.readLegacyVault('000000');
    assertEqual(wrong.success, false, 'a wrong PIN is rejected');
    assertEqual(wrong.errorCode, 'invalid_pin', 'a wrong PIN reports invalid_pin');
    assertEqual(wrong.reason, 'wrong', 'a wrong PIN says so');
    const missing = await secureConfig.readLegacyVault('');
    assertEqual(missing.errorCode, 'invalid_pin', 'a missing PIN reports invalid_pin');
    assertEqual(missing.reason, 'format', 'a missing PIN is a PIN of the wrong shape');
    for (const shape of ['48291', '4829134', '48291a', ' 482913']) {
      assertEqual((await secureConfig.readLegacyVault(shape)).reason, 'format', `${JSON.stringify(shape)} is not a 6-digit PIN`);
    }

    const read = await secureConfig.readLegacyVault(fixture.pin);
    assert(read.success, 'the right PIN reads the old vault');
    assertEqual(read.unreadable, 0, 'every entry decrypts');
    assertEqual(read.unlock, 'pin', 'the vault opened with its PIN');
    const byDomain = Object.fromEntries(read.logins.map((login) => [login.domain, login]));
    assertEqual(byDomain['example.com']?.password, 'correct horse battery', 'login password decrypts');
    assertEqual(byDomain['example.com']?.allowSubdomains, true, 'subdomain setting is kept');
    assertEqual(byDomain['example.com']?.notes, 'primary', 'notes are kept');
    assertEqual(byDomain['login.shop.test']?.username, 'bob', 'second login decrypts');
    assertEqual(read.cards.length, 1, 'card decrypts');
    assertEqual(read.cards[0].cardNumber, '4111111111111111', 'card number decrypts as digits');
    assertEqual(read.cards[0].cvv, '737', 'CVV decrypts');
    assertEqual(read.cards[0].city, 'Chicago', 'billing address decrypts');
    assert(read.cards[0].storageKey.startsWith('payment_method_'), 'card keeps its storage key for the purge');
    assertEqual(read.cards[0].id, read.cards[0].storageKey.slice('payment_method_'.length), 'card keeps its id');
    assertEqual(read.cards[0].cardBrand, 'visa', 'card keeps its brand');
    assert(read.logins.every((login) => Number.isFinite(login.createdAt) && Number.isFinite(login.updatedAt)),
      'logins keep their created and updated times');
    assert(Number.isFinite(read.cards[0].createdAt) && Number.isFinite(read.cards[0].updatedAt), 'the card keeps its times');
    assert(read.logins.every((login) => JSON.stringify(Object.keys(login).sort()) === JSON.stringify(LOGIN_KEYS)),
      'each login has exactly the documented fields');
    assert(JSON.stringify(Object.keys(read.cards[0]).sort()) === JSON.stringify(CARD_KEYS), 'the card has exactly the documented fields');

    // Erase only what the new vault holds: one login.
    const partial = await secureConfig.purgeLegacyVault([byDomain['example.com'].storageKey]);
    assertEqual(partial.removed, 1, 'partial purge removes one entry');
    assertEqual(partial.remaining, 2, 'partial purge keeps the rest');
    const afterPartial = storageLocal._dump();
    assert(!('cred_example.com' in afterPartial), 'the converted login is erased');
    assert('cred_login.shop.test' in afterPartial, 'a login that was not converted stays');
    assert('credentialVaultConfig' in afterPartial, 'PIN verifier stays while entries remain');
    const stillReadable = await secureConfig.readLegacyVault(fixture.pin);
    assertEqual(stillReadable.logins.length, 1, 'the remaining login can still be read with the PIN');

    const ignored = await secureConfig.purgeLegacyVault(['apiKey', 'credentialVaultConfig']);
    assertEqual(ignored.removed, 0, 'purge ignores keys that are not legacy entries');

    const full = await secureConfig.purgeLegacyVault(null);
    assertEqual(full.remaining, 0, 'full purge leaves nothing');
    const afterFull = storageLocal._dump();
    assert(!Object.keys(afterFull).some((key) => key.startsWith('cred_') || key.startsWith('payment_method_')), 'no legacy entries remain');
    assert(!('credentialVaultConfig' in afterFull), 'PIN verifier is erased once the vault is empty');
    const session = storageSession._dump();
    assert(!('fsbCredentialVaultSessionKey' in session) && !('fsbPaymentAccessUnlocked' in session), 'leftover session unlock state is erased');
    assert(!(await secureConfig.getLegacyVaultSummary()).present, 'summary reports nothing left');
  }

  console.log('\n--- pre-vault credentials (no PIN) ---');
  {
    const { secureConfig } = loadSecureConfig(fixture.preVault);
    const summary = await secureConfig.getLegacyVaultSummary();
    assert(summary.present && !summary.pinProtected, 'pre-vault credentials need no PIN');
    const read = await secureConfig.readLegacyVault('');
    assert(read.success, 'pre-vault credentials read without a PIN');
    assertEqual(read.logins[0]?.domain, 'old.example', 'pre-vault login domain comes from its key');
    assertEqual(read.logins[0]?.password, 'legacy-secret', 'pre-vault login decrypts with the extension key');
    assertEqual(read.unlock, 'none', 'pre-vault credentials open with no secret');
    const anySecret = await secureConfig.readLegacyVault('whatever');
    assert(anySecret.success && anySecret.logins.length === 1, 'a secret given for pre-vault credentials is ignored');
    const { secureConfig: elsewhere } = loadSecureConfig(fixture.preVault, {}, 'another-extension-id');
    const moved = await elsewhere.readLegacyVault('');
    assert(moved.success && moved.logins.length === 0, 'under another extension id the pre-vault login does not open');
    assert(JSON.stringify(moved.unreadableKeys) === JSON.stringify(['cred_old.example']) && moved.unreadable === 1,
      'and is listed as unreadable, by key');
  }

  console.log('\n--- a mixed 4-digit PIN vault written by the frozen 0.9.95 code ---');
  {
    const { secureConfig, storageLocal, storageSession } = loadSecureConfig(mixed.local, mixed.session, mixed.extensionId);
    const summary = await secureConfig.getLegacyVaultSummary();
    assert(sameValues(summary, { present: true, pinProtected: true, pinLength: 4, passphrase: false, logins: 8, cards: 3 }),
      'summary: a 4-digit PIN vault with 8 logins and 3 cards, unreadable ones counted');
    assertEqual((await secureConfig.readLegacyVault('482613')).reason, 'format', 'a 6-digit PIN does not fit a 4-digit vault');
    assertEqual((await secureConfig.readLegacyVault('0000')).reason, 'wrong', 'a wrong 4-digit PIN is wrong');

    const read = await secureConfig.readLegacyVault(mixed.secret);
    assert(read.success && read.unlock === 'pin', 'the old PIN opens it');
    assert(sameValues(read.logins, mixed.expected.logins), 'every login reads as 0.9.95 itself read it, times included');
    assert(sameValues(read.cards, mixed.expected.cards), 'every card reads as 0.9.95 itself read it: id, brand, billing and times');
    assert(JSON.stringify(read.unreadableKeys) === JSON.stringify(mixed.expected.unreadableKeys),
      'the three entries that do not open are listed by key');
    assertEqual(read.unreadable, 3, 'and counted');
    const byKey = Object.fromEntries(read.logins.map((login) => [login.storageKey, login]));
    assertEqual(byKey['cred_legacy.example']?.password, 'pre-vault pass', 'a pre-vault login the vault moved onto its key opens');
    assertEqual(byKey['cred_intranet.example']?.password, 'still on the extension key', 'a login still on the extension key opens');
    assert(byKey['cred_example.com'].createdAt < byKey['cred_example.com'].updatedAt, 'an edited login keeps both of its times');
    assertEqual(byKey['cred_nas.local'].password, 'p\u00e4ssw\u00f6rd \u2713 \u79d8\u5bc6', 'non-ASCII passwords survive');
    assert(JSON.stringify(read.logins.map((login) => login.storageKey)) === JSON.stringify([...read.logins.map((login) => login.storageKey)].sort()),
      'logins come in storage-key order');

    const partial = await secureConfig.purgeLegacyVault(read.logins.map((login) => login.storageKey).concat(read.cards.map((card) => card.storageKey)));
    assertEqual(partial.removed, 8, 'purging what was read removes 8 entries');
    assertEqual(partial.remaining, 3, 'the 3 unreadable entries stay');
    const left = storageLocal._dump();
    assert(mixed.expected.unreadableKeys.every((key) => key in left), 'unreadable entries are never purged with the readable ones');
    assert('credentialVaultConfig' in left, 'the PIN check stays while entries remain');
    assert('fsbCredentialVaultSessionKey' in storageSession._dump(), 'a partial purge leaves session state for clearLegacySession');
    await secureConfig.clearLegacySession();
    const session = storageSession._dump();
    assert(!('fsbCredentialVaultSessionKey' in session) && !('fsbPaymentAccessUnlocked' in session), 'clearLegacySession removes the old session keys');
    const again = await secureConfig.readLegacyVault(mixed.secret);
    assert(again.success && again.logins.length === 0 && again.cards.length === 0 && again.unreadable === 3,
      'the old PIN still opens what is left, which is only what does not open');
    const twice = await secureConfig.purgeLegacyVault(['cred_broken.example', 'cred_broken.example']);
    assertEqual(twice.removed, 1, 'a key listed twice is removed once');
  }

  console.log('\n--- a version 1 vault opened by a passphrase ---');
  {
    const { secureConfig } = loadSecureConfig(passphraseVault.local, passphraseVault.session, passphraseVault.extensionId);
    const summary = await secureConfig.getLegacyVaultSummary();
    assert(sameValues(summary, { present: true, pinProtected: true, pinLength: null, passphrase: true, logins: 1, cards: 1 }),
      'summary: a passphrase vault (no PIN length) with a login and a card');
    assertEqual((await secureConfig.readLegacyVault('')).reason, 'format', 'an empty passphrase is refused before any key is derived');
    assertEqual((await secureConfig.readLegacyVault('x'.repeat(1025))).reason, 'format', 'so is one over 1024 characters');
    assertEqual((await secureConfig.readLegacyVault('correct horse 2')).reason, 'wrong', 'a wrong passphrase is wrong');
    const read = await secureConfig.readLegacyVault(passphraseVault.secret);
    assert(read.success && read.unlock === 'passphrase', 'the passphrase opens it');
    assert(sameValues(read.logins, passphraseVault.expected.logins) && sameValues(read.cards, passphraseVault.expected.cards),
      'its login and card read as the old code read them');
    const pinShaped = { ...passphraseVault.local, credentialVaultConfig: { ...passphraseVault.local.credentialVaultConfig, version: 2 } };
    const { secureConfig: noLength } = loadSecureConfig(pinShaped, {}, passphraseVault.extensionId);
    assertEqual((await noLength.getLegacyVaultSummary()).passphrase, true, 'a config with no PIN length opens with text too');
    assert((await noLength.readLegacyVault(passphraseVault.secret)).success, 'and takes the passphrase');
  }

  console.log('\n--- a damaged PIN check ---');
  {
    for (const [name, change] of [
      ['a salt that is not base64', { salt: 'not base64!' }],
      ['a verifier that is not an envelope', { verifier: 'garbage' }],
    ]) {
      const local = { ...mixed.local, credentialVaultConfig: { ...mixed.local.credentialVaultConfig, ...change } };
      const { secureConfig } = loadSecureConfig(local, {}, mixed.extensionId);
      const read = await secureConfig.readLegacyVault(mixed.secret);
      assert(!read.success && read.errorCode === 'legacy_config_damaged', `${name} is reported as damaged, not as a wrong PIN`);
    }
  }

  console.log('\n=== Results: ' + passed + ' passed, ' + failed + ' failed ===');
  process.exit(failed > 0 ? 1 : 0);
}

run().catch((error) => {
  console.error(error);
  process.exit(1);
});
