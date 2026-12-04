'use strict';

/**
 * Writes the earlier vault's test fixtures with the code FSB 0.9.95 shipped:
 * secure-config-0.9.95.js beside this file, run in a vm with a fake
 * chrome.storage and a fixed clock. The values it stores are what a 0.9.95
 * profile holds in chrome.storage.local.
 *
 *   mixed-vault.json  A 4-digit PIN vault (version 2) holding:
 *                       - a login saved before the vault existed, which the
 *                         vault's own migration moved onto the PIN key;
 *                       - logins for a public host (subdomains allowed, saved
 *                         twice so its times differ), a LAN IP, a .local host
 *                         and another public host (this host only);
 *                       - a login still on the extension-id key;
 *                       - two cards, one edited after it was saved;
 *                       - three entries that do not open: a login sealed with
 *                         another extension's key, a card whose envelope
 *                         holds no record, and a value that is not an
 *                         envelope.
 *   v1-vault.json     A vault from before PINs (version 1, no pinLength)
 *                     opened by a text passphrase, with a login and a card.
 *                     0.9.95's createCredentialVault refuses text, so the
 *                     config is written with its own deriveCredentialSessionKey
 *                     and encrypt, as the version-1 code (59f731f12) did; the
 *                     two versions share every other line used here.
 *
 * Each fixture: { about, extensionId, secret, passphrase, local, session,
 * expected }. local and session are the storage areas as 0.9.95 left them.
 * expected is what a reader must find: the logins and cards as 0.9.95's
 * own getFullCredential and getFullPaymentMethod return them (with their
 * storage keys), the login only the extension key opens as it was saved,
 * and the keys of the entries that do not open.
 *
 * Run: node tests/fixtures/legacy-vault/generate.js
 * Salts and IVs are random, so every run writes new bytes for the same
 * values. Tests also call buildMixedVault and buildPassphraseVault to prove
 * the frozen code still produces what the reader reads.
 */

const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { webcrypto } = require('crypto');

const HERE = __dirname;
const FROZEN = path.join(HERE, 'secure-config-0.9.95.js');
const EXTENSION_ID = 'test-extension-id';
const HEADER_END = '// ---- end of header ----\n';

function storageArea(initial) {
  const data = new Map(Object.entries(initial || {}));
  const clone = (value) => (value === undefined ? undefined : JSON.parse(JSON.stringify(value)));
  return {
    async get(query) {
      const out = {};
      const names = query === undefined || query === null
        ? Array.from(data.keys())
        : typeof query === 'string' ? [query] : Array.isArray(query) ? query : Object.keys(query);
      for (const name of names) if (data.has(name)) out[name] = clone(data.get(name));
      return out;
    },
    async set(values) {
      for (const [name, value] of Object.entries(values)) data.set(name, clone(value));
    },
    async remove(query) {
      for (const name of Array.isArray(query) ? query : [query]) data.delete(name);
    },
    dump() {
      return Object.fromEntries(Array.from(data.entries()).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));
    },
  };
}

/** The frozen 0.9.95 SecureConfig in a fresh vm, with storage and a clock. */
function loadFrozen(extensionId) {
  const source = fs.readFileSync(FROZEN, 'utf8');
  const local = storageArea();
  const session = storageArea();
  const clock = { now: 0 };
  const context = vm.createContext({
    chrome: { runtime: { id: extensionId }, storage: { local, session } },
    crypto: webcrypto,
    atob: (value) => Buffer.from(value, 'base64').toString('binary'),
    btoa: (value) => Buffer.from(value, 'binary').toString('base64'),
    TextEncoder,
    TextDecoder,
    URL,
    console,
    self: {},
  });
  context.__clock = clock;
  vm.runInContext('Date.now = () => globalThis.__clock.now;', context);
  vm.runInContext(source.slice(source.indexOf(HEADER_END) + HEADER_END.length), context, { filename: 'secure-config-0.9.95.js' });
  return { secureConfig: context.self.secureConfig, local, session, clock };
}

async function sealedLogin(secureConfig, record, password) {
  return secureConfig.encrypt(JSON.stringify(record), password);
}

// Entries in storage-key order, the order a reader returns them in.
function byStorageKey(entries) {
  return entries.slice().sort((a, b) => (a.storageKey < b.storageKey ? -1 : a.storageKey > b.storageKey ? 1 : 0));
}

function withKey(storageKey, record) {
  return Object.assign({ storageKey }, record);
}

async function fullCredential(secureConfig, domain) {
  const record = await secureConfig.getFullCredential(domain);
  if (!record) throw new Error('0.9.95 cannot read back the login for ' + domain);
  return withKey('cred_' + domain, record);
}

async function fullCard(secureConfig, id) {
  const record = await secureConfig.getFullPaymentMethod(id);
  if (!record) throw new Error('0.9.95 cannot read back the card ' + id);
  return withKey('payment_method_' + id, record);
}

async function check(result, what) {
  const value = await result;
  if (!value || value.success !== true) throw new Error('0.9.95 refused to ' + what + ': ' + JSON.stringify(value));
  return value;
}

const T = (month, day, hour) => Date.UTC(2025, month - 1, day, hour, 0, 0);

async function buildMixedVault() {
  const pin = '4826';
  const { secureConfig, local, session, clock } = loadFrozen(EXTENSION_ID);
  const extensionKey = secureConfig.getLegacyCredentialPassword();

  // Before the vault: a login sealed with the extension-id key.
  clock.now = T(1, 12, 9);
  const preVault = {
    username: 'carol', password: 'pre-vault pass', notes: 'from before the PIN',
    domain: 'legacy.example', createdAt: clock.now, updatedAt: clock.now,
  };
  await local.set({ 'cred_legacy.example': await sealedLogin(secureConfig, preVault, extensionKey) });

  // The vault, which moves that login onto its own key.
  clock.now = T(2, 3, 10);
  const created = await check(secureConfig.createCredentialVault(pin), 'create the vault');
  if (created.migratedCount !== 1) throw new Error('0.9.95 did not migrate the pre-vault login');

  clock.now = T(2, 4, 11);
  await check(secureConfig.saveCredential('https://www.example.com/login', {
    username: 'ann@example.com', password: 'correct horse battery', notes: 'work account', allowSubdomains: true,
  }), 'save example.com');
  clock.now = T(3, 9, 12);
  await check(secureConfig.saveCredential('example.com', {
    username: 'ann@example.com', password: 'correct horse battery staple', notes: 'work account', allowSubdomains: true,
  }), 'update example.com');
  clock.now = T(3, 10, 13);
  await check(secureConfig.saveCredential('http://192.168.1.20:8080/admin', {
    username: 'admin', password: 'router-Pw!', notes: '', allowSubdomains: false,
  }), 'save 192.168.1.20');
  clock.now = T(3, 11, 14);
  await check(secureConfig.saveCredential('https://nas.local/', {
    username: 'nas', password: 'pässwörd ✓ 秘密', notes: 'line one\nline two',
  }), 'save nas.local');
  clock.now = T(3, 12, 15);
  await check(secureConfig.saveCredential('https://login.shop.test/', {
    username: 'bob', password: 'hunter2',
  }), 'save login.shop.test');

  await check(secureConfig.unlockPaymentMethods(pin), 'unlock cards');
  const visaId = '7f1c2a9e-4b3d-4c8e-9a51-2d6f0b8e4c11';
  const amexId = 'c3e8a0f4-1d2b-4f6a-8e9c-5b7d3a1f0e22';
  clock.now = T(4, 1, 9);
  await check(secureConfig.savePaymentMethod({
    id: visaId, nickname: 'Work Visa', cardholderName: 'Ann Example', cardNumber: '4111 1111 1111 1111',
    expiryMonth: '4', expiryYear: '31', cvv: '737', billingName: 'Ann Example', addressLine1: '1 Main St',
    addressLine2: 'Suite 5', city: 'Chicago', stateRegion: 'IL', postalCode: '60601', country: 'US',
  }), 'save the Visa card');
  clock.now = T(4, 2, 10);
  await check(secureConfig.savePaymentMethod({
    id: amexId, cardholderName: 'Bo Example', cardNumber: '378282246310005', expiryMonth: '12',
    expiryYear: '2032', cvv: '1234', addressLine1: '9 Elm Rd', city: 'Austin', stateRegion: 'TX',
    postalCode: '73301', country: 'US',
  }), 'save the Amex card');
  clock.now = T(5, 20, 16);
  await check(secureConfig.updatePaymentMethod(visaId, { cvv: '738', addressLine2: 'Suite 6' }), 'edit the Visa card');

  // A login still on the extension-id key beside the PIN-key entries.
  clock.now = T(6, 1, 8);
  const stillOnExtensionKey = {
    username: 'dave', password: 'still on the extension key', notes: '',
    domain: 'intranet.example', createdAt: clock.now, updatedAt: clock.now,
  };
  await local.set({ 'cred_intranet.example': await sealedLogin(secureConfig, stillOnExtensionKey, extensionKey) });

  // Entries that do not open.
  const otherExtension = await sealedLogin(secureConfig, {
    username: 'eve', password: 'sealed elsewhere', domain: 'broken.example', createdAt: clock.now, updatedAt: clock.now,
  }, 'fsb-cred-another-extension-id');
  const sessionKey = (await session.get('fsbCredentialVaultSessionKey')).fsbCredentialVaultSessionKey;
  await local.set({
    'cred_broken.example': otherExtension,
    'payment_method_not-a-record': await secureConfig.encrypt('this is not a card record', sessionKey),
    'cred_truncated.example': '{"encrypted":"AAAA","salt":',
  });

  const expected = {
    logins: byStorageKey([
      await fullCredential(secureConfig, '192.168.1.20'),
      await fullCredential(secureConfig, 'example.com'),
      // As 0.9.95 would have normalized it on its next unlock.
      withKey('cred_intranet.example', {
        username: stillOnExtensionKey.username,
        password: stillOnExtensionKey.password,
        notes: stillOnExtensionKey.notes,
        allowSubdomains: false,
        domain: stillOnExtensionKey.domain,
        createdAt: stillOnExtensionKey.createdAt,
        updatedAt: stillOnExtensionKey.updatedAt,
      }),
      await fullCredential(secureConfig, 'legacy.example'),
      await fullCredential(secureConfig, 'login.shop.test'),
      await fullCredential(secureConfig, 'nas.local'),
    ]),
    cards: byStorageKey([
      await fullCard(secureConfig, visaId),
      await fullCard(secureConfig, amexId),
    ]),
    unreadableKeys: ['cred_broken.example', 'cred_truncated.example', 'payment_method_not-a-record'],
  };

  return {
    about: 'An FSB 0.9.95 PIN vault written by tests/fixtures/legacy-vault/generate.js with the frozen 0.9.95 secure-config.js.',
    extensionId: EXTENSION_ID,
    secret: pin,
    passphrase: false,
    local: local.dump(),
    session: session.dump(),
    expected,
  };
}

async function buildPassphraseVault() {
  const passphrase = 'correct horse 1';
  const { secureConfig, local, session, clock } = loadFrozen(EXTENSION_ID);

  // createCredentialVault as version 1 wrote it: no PIN rule, no pinLength.
  clock.now = Date.UTC(2026, 3, 18, 9, 0, 0);
  const salt = webcrypto.getRandomValues(new Uint8Array(32));
  const saltBase64 = Buffer.from(salt).toString('base64');
  const sessionKey = await secureConfig.deriveCredentialSessionKey(passphrase, saltBase64);
  const verifier = await secureConfig.encrypt('FSB_CREDENTIAL_VAULT_V1', sessionKey);
  await local.set({ credentialVaultConfig: { version: 1, salt: saltBase64, verifier, createdAt: clock.now } });
  await secureConfig._setCredentialSessionKey(sessionKey);
  await secureConfig._setPaymentAccessState(true);

  clock.now = Date.UTC(2026, 3, 18, 10, 0, 0);
  await check(secureConfig.saveCredential('https://accounts.example.org/signin', {
    username: 'frank', password: 'passphrase era', notes: '', allowSubdomains: false,
  }), 'save accounts.example.org');
  const cardId = '0b9d4e2a-6c1f-4a3b-9d8e-7f6a5b4c3d21';
  clock.now = Date.UTC(2026, 3, 19, 11, 0, 0);
  await check(secureConfig.savePaymentMethod({
    id: cardId, nickname: 'Travel', cardholderName: 'Frank Example', cardNumber: '5555555555554444',
    expiryMonth: '09', expiryYear: '2030', cvv: '321', addressLine1: '5 Pine Ave', city: 'Denver',
    stateRegion: 'CO', postalCode: '80202', country: 'US',
  }), 'save the Mastercard');

  return {
    about: 'An FSB vault from before PINs (version 1, text passphrase), written by tests/fixtures/legacy-vault/generate.js with the frozen 0.9.95 secure-config.js.',
    extensionId: EXTENSION_ID,
    secret: passphrase,
    passphrase: true,
    local: local.dump(),
    session: session.dump(),
    expected: {
      logins: [await fullCredential(secureConfig, 'accounts.example.org')],
      cards: [await fullCard(secureConfig, cardId)],
      unreadableKeys: [],
    },
  };
}

async function main() {
  for (const [file, build] of [['mixed-vault.json', buildMixedVault], ['v1-vault.json', buildPassphraseVault]]) {
    const fixture = await build();
    fs.writeFileSync(path.join(HERE, file), JSON.stringify(fixture, null, 2) + '\n');
    console.log('wrote', path.join('tests/fixtures/legacy-vault', file));
  }
}

module.exports = { EXTENSION_ID, FROZEN, HEADER_END, buildMixedVault, buildPassphraseVault, loadFrozen };

if (require.main === module) {
  main().catch((error) => {
    console.error(error);
    process.exit(1);
  });
}
