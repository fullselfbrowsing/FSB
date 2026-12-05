'use strict';

/**
 * Import and export of KeePass (.kdbx) files on FSB's Vault page:
 * extension/vault/vault-io-page.js and extension/vault/argon2-worker.js on
 * the page, the importVault, importPreview, exportVault, agentGroups and
 * setAgentGroups calls of extension/vault/vault-service.js, and the dialogs
 * in extension/ui/vault-page.js.
 *
 *   1. Wiring: the page loads vault-io-page.js with the vault's page
 *      scripts; the KeePass code loads only when an import starts; the
 *      page never loads hash-wasm (the worker does); the limits the page
 *      checks are the engine's; no downloads permission.
 *   2. Import into an empty vault adopts the file whole: KeePassXC's own
 *      file (password) keeps its root UUID, groups, history, attachments,
 *      Recycle Bin and custom data, and agents see what they should.
 *   3. Import into a vault with entries merges: a KeePassXC file opened
 *      with a password and a key file keeps its UUIDs and its tabs; a newer
 *      copy of an entry wins and the older goes into its history; an older
 *      copy goes into history and changes nothing.
 *   4. The groups agents may use: chosen at import (the root stands for the
 *      top level, merged onto the vault's), edited later, honoured by every
 *      agent-facing list and fill; a group turned off takes the groups in
 *      it along; turned-off groups are recorded before the vault is saved.
 *   5. What importVault and importPreview refuse.
 *   6. Export: the PIN again (a wrong one counted, a short password not), a
 *      KDBX 4.0 Argon2d file with no deletion records and no FSB_* database
 *      data, with and without a .keyx, that opens again and imports into a
 *      fresh vault; only the encrypted bytes leave the service; the export
 *      becomes the last backup only when the page says its files are saved
 *      (exportSaved), counting only the changes made after it; a reply
 *      over the port's cap is refused with its own code; the real
 *      iteration count is timed.
 *   7. Senders: the Vault page may import and export; the side panel (no
 *      tab), a page a website embeds, a framed Vault page, the popup and a
 *      content script may not.
 *   8. The page: import with a password (no vault yet: Choose a PIN after
 *      the preview), with a key file and Argon2 in the worker, the
 *      refusals shown as their own copy, the group picker (only groups
 *      turned off, or back on, are sent; in a merge the top level's row
 *      counts the vault's own top level too), the line saying which
 *      settings importing turns on, following the ticked groups; export
 *      with the suggested password or the person's own, the .keyx download,
 *      a dialog that will not close quietly before the .keyx is saved, an
 *      export recorded only once its files are saved (not when the person
 *      leaves the section mid-export or closes without the key file), the
 *      groups dialog; no password left in the DOM, none on the port but
 *      where it belongs, nothing on runtime.sendMessage, no file left in a
 *      file input.
 *
 * KeePassXC itself reads FSB's exports in scripts/kdbx-interop-check.mjs
 * (keepassxc-cli ls and show -s), which also exports through this service.
 *
 * Run: node tests/vault-io.test.js
 */

const fs = require('fs');
const path = require('path');
const vm = require('vm');

const { createServiceWorkerContext, loadVaultLibs } = require('./helpers/vault-sw-context');
const { createFakeChrome, createFakeIndexedDb } = require('./helpers/vault-fakes');
const { makeEvent } = require('./helpers/mini-dom');
const fixtures = require('./helpers/kdbx-fixtures');
const {
  EXT, SMALL_KDF, THINK_MS, choosePin, makePage, read, serviceApi, storeApi, swContext,
} = require('./helpers/vault-page-harness');

const ROOT = path.join(__dirname, '..');
const engine = swContext.FsbKdbxEngine;
const model = swContext.FsbVaultModel;
const RealmMap = vm.runInContext('Map', swContext);

let passed = 0;
let failed = 0;

function check(cond, msg) {
  if (cond) {
    passed += 1;
    console.log('  PASS:', msg);
  } else {
    failed += 1;
    console.error('  FAIL:', msg);
  }
}

const plain = (value) => JSON.parse(JSON.stringify(value));
const sameJson = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const fixture = (rel) => fs.readFileSync(fixtures.fixturePath(rel));

function bytesOf(value) {
  return Buffer.from(ArrayBuffer.isView(value)
    ? new Uint8Array(value.buffer, value.byteOffset, value.byteLength)
    : new Uint8Array(value));
}

const base64 = (value) => bytesOf(value).toString('base64');

const PIN = '135790';
const EXPORT_PASSWORD = 'correct horse battery staple';
const PASSWORD = fixtures.KEEPASSXC_FIXTURES.password;
const KEYFILE = fixtures.KEEPASSXC_FIXTURES.keyFile;
const WANT = fixtures.KEEPASSXC_PASSWORD_EXPECTED;

const clock = { now: Date.UTC(2026, 10, 30, 9, 0, 0) };

// ---- The service ------------------------------------------------------------

function makeService(options) {
  const opts = options || {};
  const idb = opts.idb || createFakeIndexedDb();
  const chrome = opts.chrome || createFakeChrome({ local: opts.local || {} });
  chrome.runtime.id = EXT;
  const store = storeApi.createStore(storeApi.createIndexedDbBackend({ indexedDB: idb }));
  const service = serviceApi.createVaultService(Object.assign({
    store,
    chrome,
    kdf: SMALL_KDF,
    now: () => clock.now,
    listenForAlarms: false,
    legacySummary: async () => null,
    exportIterations: 2,
  }, opts.service || {}));
  return { idb, chrome, store, service };
}

function sessionKey(h) {
  const text = h.chrome.storage.session.data.get('fsbVaultKey');
  return typeof text === 'string' ? Buffer.from(text, 'base64') : null;
}

async function storedDb(h) {
  const record = await h.store.readVault();
  return engine.loadInternal(record.kdbx, sessionKey(h));
}

// What a page hands over: an opened database as a transfer copy.
async function transferOf(db) {
  const copy = await engine.transferCopy(db);
  return { transfer: base64(copy.bytes), key: base64(copy.key) };
}

async function openFixture(spec) {
  const opened = await engine.openFile(fixture(spec.file), {
    password: spec.password,
    keyFile: spec.keyFile ? fixture(spec.keyFile) : null,
  });
  return opened.db;
}

// The groups of db, each turned on for agents unless named in off.
function choicesFor(db, off) {
  return model.groupTree(db).map((group) => ({ id: group.id, agents: !(off || []).includes(group.name) }));
}

async function importDb(h, db, off) {
  const choices = choicesFor(db, off);
  return plain(await h.service.importVault(Object.assign(await transferOf(db), { groups: choices })));
}

function byTitle(list) {
  return Object.fromEntries(list.map((item) => [item.title, item]));
}

function errorCode(result) {
  return result && result.ok === false ? result.errorCode : null;
}

async function errorOf(promise) {
  try {
    await promise;
    return null;
  } catch (error) {
    return error;
  }
}

// ---- 1. Wiring --------------------------------------------------------------

function checkWiring() {
  console.log('\n--- wiring ---');
  const html = read('extension/ui/control_panel.html');
  const scripts = [...html.matchAll(/<script src="([^"]+)"><\/script>/g)].map((m) => m[1]);
  const at = (src) => scripts.indexOf(src);
  check(scripts.filter((src) => src === '../vault/vault-io-page.js').length === 1
      && at('../vault/vault-page-client.js') < at('../vault/vault-io-page.js') && at('../vault/vault-io-page.js') < at('vault-page.js'),
  'control_panel.html loads vault-io-page.js once, after the client and before the page');
  check(!scripts.some((src) => /kdbxweb|argon2|xmldom|kdbx-engine|vault-model/.test(src)),
    'the control panel loads no KeePass code up front');
  const io = read('extension/vault/vault-io-page.js');
  const srcs = [...io.matchAll(/src: '([^']+)'/g)].map((m) => m[1]);
  check(sameJson(srcs, ['../lib/kdbxweb.min.js', '../vault/site-match.js', '../vault/totp.js', '../vault/vault-model.js', '../vault/kdbx-engine.js']),
    'an import loads kdbxweb, then the matcher, codes, model and engine: ' + srcs.join(', '));
  check(!/argon2\.min\.js|xmldom/.test(io) && /const WORKER_SRC = '\.\.\/vault\/argon2-worker\.js';/.test(io),
    'the page never loads hash-wasm or xmldom; Argon2 runs in vault/argon2-worker.js');
  const worker = read('extension/vault/argon2-worker.js');
  check(/importScripts\('\.\.\/lib\/argon2\.min\.js'\);/.test(worker), 'the worker loads lib/argon2.min.js');
  check(/const MAX_FILE_BYTES = 25 \* 1024 \* 1024;/.test(io) && engine.IMPORT_LIMITS.maxFileBytes === 25 * 1024 * 1024,
    'the page checks the engine\'s 25 MiB file limit before reading a file');
  check(/const MAX_ARGON2_PARALLELISM = 16;/.test(io) && engine.IMPORT_LIMITS.maxArgon2Parallelism === 16,
    'the lane limit the page names in its refusal is the engine\'s');
  check(/const MAX_TRANSFER_CHARS = 64 \* 1024 \* 1024 - 64 \* 1024;/.test(io) && engine.MAX_TRANSFER_BYTES === 64 * 1024 * 1024,
    'a transfer copy stays under Chrome\'s 64 MiB message cap');
  check(/const MIN_EXPORT_PASSWORD = 14;/.test(read('extension/ui/vault-page.js')) && engine.MIN_EXPORT_PASSWORD_LENGTH === 14,
    'the page asks for the engine\'s 14 characters for an export password');
  const manifest = JSON.parse(read('extension/manifest.json'));
  check(!(manifest.permissions || []).includes('downloads') && !(manifest.optional_permissions || []).includes('downloads'),
    'exports download through a Blob and <a download>, with no downloads permission');
  const section = html.slice(html.indexOf('<section class="content-section" id="vault">'), html.indexOf('<!-- Help Section -->'));
  const page = read('extension/ui/vault-page.js');
  const ids = [...new Set([...page.matchAll(/el\('([A-Za-z0-9]+)'\)/g)].map((m) => m[1]))];
  const missing = ids.filter((id) => !section.includes('id="' + id + '"'));
  check(missing.length === 0, 'every id the page uses is in the section' + (missing.length ? ': ' + missing.join(', ') : ''));
  check(/<input type="file" id="vaultImportFile" accept="\.kdbx" hidden>/.test(section), 'the file picker takes .kdbx files');
}

// ---- 2. Adoption ------------------------------------------------------------

async function checkAdoption() {
  console.log('\n--- an empty vault adopts the file whole ---');
  const h = makeService();
  check(errorCode(await h.service.importVault(Object.assign(await transferOf(await openFixture(PASSWORD)), { groups: [] }))) === 'vault_not_configured',
    'with no vault, importVault is vault_not_configured (the page asks for a PIN first)');
  await h.service.setup(PIN);
  const source = await openFixture(PASSWORD);
  const sourceEntries = engine.entryIds(source);
  const sourceGroups = engine.groupIds(source);
  const result = await importDb(h, source);
  check(result.ok && result.adopted === true && result.added === WANT.summary.total && result.total === WANT.summary.total
      && result.inRecycleBin === 1 && result.skippedRecycleBin === 0, 'the import adopts it: ' + JSON.stringify(result));
  check(sameJson(result.turnedOn, ['enableLogin', 'enableSavedPayments']), 'the first logins and cards turn their switches on');
  const db = await storedDb(h);
  check(sameJson(engine.entryIds(db), sourceEntries) && sameJson(engine.groupIds(db), sourceGroups),
    'every entry and group keeps its UUID, the Recycle Bin\'s included');
  check(db.deletedObjects.length === WANT.deletedObjects, 'deletion records come along whole');
  check(db.meta.customData.has(WANT.databaseCustomDataKey), 'KeePassXC\'s database custom data is kept');
  const record = await h.store.readVault();
  const header = engine.inspectHeader(record.kdbx);
  check(header.versionMajor === 4 && header.kdf.name === 'aes' && header.kdf.rounds === 1, 'it is stored as the vault\'s own file, keyed by the vault key');
  fixtures.checkKeepassxcPasswordDb({ model, engine }, db, check, 'adopted');
  const example = engine.findEntry(db, WANT.example.id);
  check(!!example && example.history.length >= 1 && example.customData.get(WANT.example.customDataKey).value === WANT.example.customDataValue,
    'history and entry custom data are kept');
  const logins = plain(await h.service.listLogins()).logins;
  check(sameJson(logins.map((login) => login.title).sort(), Object.keys(WANT.logins).sort()), 'agents list the logins they may use');
  check(!logins.some((login) => login.id === WANT.hidden.id || login.id === WANT.binned.id), 'not the BrowserHideEntry login, nor the binned one');
  const pageList = plain(await h.service.listLogins({ forVaultPage: true })).logins;
  check(pageList.some((login) => login.id === WANT.hidden.id && login.hiddenFromAgents === true), 'the Vault page lists the hidden one, marked');
  const resolved = plain(await h.service.resolveLogin('https://example.com/login'));
  check(resolved.ok && resolved.login.password === WANT.example.password && /^\d{6}$/.test(resolved.login.oneTimeCode || ''),
    'an imported login fills, with its one-time code');
  const status = plain(await h.service.status());
  check(sameJson(status.counts, WANT.summary) && status.changesSinceExport === 1, 'status counts what came in; one change since the last export');

  console.log('\n--- importing the same file again merges and changes nothing ---');
  const again = await importDb(h, await openFixture(PASSWORD));
  check(again.ok && again.adopted === false && again.added === 0 && again.updated === 0 && again.unchanged === WANT.summary.total - 1
      && again.skippedRecycleBin === 1, 'every entry is unchanged; the file\'s Recycle Bin is left out: ' + JSON.stringify(again));
  check(sameJson(engine.entryIds(await storedDb(h)), sourceEntries), 'and the vault holds the same entries');
}

// ---- 3. Merge ---------------------------------------------------------------

async function checkMerge() {
  console.log('\n--- a vault with entries merges, keeping UUIDs ---');
  const h = makeService();
  await h.service.setup(PIN);
  const own = plain(await h.service.saveLogin('https://own.example.org', { username: 'me', password: 'pw-own' }));
  const source = await openFixture(KEYFILE);
  const ids = engine.entryIds(source);
  const result = await importDb(h, source);
  check(result.ok && result.adopted === false && result.added === 2 && result.updated === 0, 'the key-file database merges in: ' + JSON.stringify(result));
  const db = await storedDb(h);
  check(ids.every((id) => !!engine.findEntry(db, id)) && !!engine.findEntry(db, own.id), 'its entries keep their UUIDs, beside the vault\'s own login');
  const pageList = byTitle(plain(await h.service.listLogins({ forVaultPage: true })).logins);
  const tabbed = pageList[fixtures.TABBED_LOGIN.title];
  check(!!tabbed && tabbed.username === fixtures.TABBED_LOGIN.username, 'a tab in a user name survives the import');
  const filled = plain(await h.service.resolveLogin(fixtures.TABBED_LOGIN.url + '/login'));
  check(filled.ok && filled.login.password === fixtures.TABBED_LOGIN.password, 'and the login fills');
  check(engine.inspectHeader((await h.store.readVault()).kdbx).versionMajor === 4, 'a KDBX 3.1 file merged in leaves the vault at KDBX 4');

  console.log('\n--- the newer copy wins, the older goes into history ---');
  const exported = plain(await h.service.exportVault({ pin: PIN, password: EXPORT_PASSWORD }));
  const edited = (await engine.openFile(Buffer.from(exported.file, 'base64'), { password: EXPORT_PASSWORD })).db;
  const entry = engine.findEntry(edited, own.id);
  entry.fields.set('Password', swContext.kdbxweb.ProtectedValue.fromString('pw-own-newer'));
  // A day after the entry's own stamp, which the KDBX engine writes from the
  // real clock, not the test's, so "newer" holds on any date the suite runs.
  const stamped = entry.times.lastModTime ? entry.times.lastModTime.getTime() : clock.now;
  entry.times.lastModTime = new (vm.runInContext('Date', swContext))(Math.max(stamped, clock.now) + 86400000);
  const newer = await importDb(h, edited);
  const afterNewer = engine.findEntry(await storedDb(h), own.id);
  const historyPasswords = (item) => item.history.map((old) => old.fields.get('Password').getText());
  check(newer.updated === 1 && afterNewer.fields.get('Password').getText() === 'pw-own-newer'
      && historyPasswords(afterNewer).includes('pw-own'), 'a newer copy replaces the entry; the old password is in its history');
  check(plain(await h.service.resolveLogin('https://own.example.org/')).login.password === 'pw-own-newer', 'and fills');

  const older = (await engine.openFile(Buffer.from(exported.file, 'base64'), { password: EXPORT_PASSWORD })).db;
  const olderEntry = engine.findEntry(older, own.id);
  olderEntry.fields.set('Password', swContext.kdbxweb.ProtectedValue.fromString('pw-own-oldest'));
  olderEntry.times.lastModTime = new (vm.runInContext('Date', swContext))(Date.UTC(2001, 0, 1));
  const olderResult = await importDb(h, older);
  const afterOlder = engine.findEntry(await storedDb(h), own.id);
  check(olderResult.unchanged >= 1 && olderResult.updated === 0 && afterOlder.fields.get('Password').getText() === 'pw-own-newer'
      && historyPasswords(afterOlder).includes('pw-own-oldest'), 'an older copy changes nothing and is kept in history');
}

// ---- 4. Groups agents may use -----------------------------------------------

// A database with entries at the top level and in nested groups, keyed
// with a throwaway key, as a page hands over after opening a file.
function nestedDatabase() {
  const db = engine.createInternal(new Uint8Array(32).fill(5), { name: 'Nested' });
  const top = db.getDefaultGroup();
  const work = db.createGroup(top, 'Work');
  const mail = db.createGroup(work, 'Mail');
  const home = db.createGroup(top, 'Home');
  model.createLogin(db, top, { url: 'https://top.example.com', username: 'top', password: 'pw-top', allowSubdomains: true });
  model.createLogin(db, work, { url: 'https://work.example.com', username: 'worker', password: 'pw-work', allowSubdomains: true });
  model.createLogin(db, mail, { url: 'https://mail.example.com', username: 'mailer', password: 'pw-mail', allowSubdomains: true });
  model.createLogin(db, home, { url: 'https://home.example.com', username: 'homer', password: 'pw-home', allowSubdomains: true });
  model.createCard(db, work, { cardNumber: '4242 4242 4242 4242', expiryMonth: '12', expiryYear: '2031', cardholderName: 'Work Card' });
  return db;
}

async function agentTitles(h) {
  return plain(await h.service.listLogins()).logins.map((login) => login.username).sort();
}

async function checkAgentGroups() {
  console.log('\n--- the groups agents may use ---');
  const h = makeService();
  await h.service.setup(PIN);
  const source = nestedDatabase();
  const groups = model.groupTree(source);
  check(sameJson(groups.map((group) => [group.name, group.depth, group.entries]), [['Nested', 0, 1], ['Work', 1, 2], ['Mail', 2, 1], ['Home', 1, 1]]),
    'groupTree lists the root first and each group before the ones inside it');
  const result = await importDb(h, source, ['Work']);
  check(result.ok && result.adopted, 'imported with Work turned off');
  check(sameJson(await agentTitles(h), ['homer', 'top']), 'agents see neither Work nor Mail inside it');
  check(errorCode(await h.service.resolveLogin('https://work.example.com/')) === 'credential_not_found'
      && errorCode(await h.service.resolveLogin('https://mail.example.com/')) === 'credential_not_found',
  'nor can a fill reach them');
  const cards = plain(await h.service.listCards({ forVaultPage: true })).cards;
  check(plain(await h.service.listCards()).cards.length === 0 && cards.length === 1 && cards[0].hiddenFromAgents === true
      && errorCode(await h.service.describeCard(cards[0].id)) === 'payment_method_not_found'
      && errorCode(await h.service.resolveCard(cards[0].id)) === 'payment_method_not_found',
  'a card in a group turned off is not listed, described or filled; the Vault page marks it');
  const page = byTitle(plain(await h.service.listLogins({ forVaultPage: true })).logins.map((login) => Object.assign(login, { title: login.username })));
  check(page.worker.hiddenFromAgents && page.mailer.hiddenFromAgents && !page.homer.hiddenFromAgents && !page.top.hiddenFromAgents,
    'the Vault page lists all of them, marking the hidden ones');

  const listed = plain(await h.service.agentGroups());
  check(listed.ok && sameJson(listed.groups.map((group) => [group.name, group.agents]), [['Nested', true], ['Work', false], ['Mail', true], ['Home', true]]),
    'agentGroups shows each group\'s own setting');
  const byName = Object.fromEntries(listed.groups.map((group) => [group.name, group.id]));
  await h.service.setAgentGroups([{ id: byName.Work, agents: true }, { id: byName.Mail, agents: false }]);
  check(sameJson(await agentTitles(h), ['homer', 'top', 'worker']), 'turning Work on and Mail off: Work is back, Mail stays out');
  await h.service.setAgentGroups([{ id: byName.Nested, agents: false }]);
  check(sameJson(await agentTitles(h), ['homer', 'worker']), 'the root\'s setting covers only the entries at the top level');
  check(errorCode(await h.service.setAgentGroups([{ id: 'nope', agents: false }])) === 'invalid_request'
      && errorCode(await h.service.setAgentGroups([{ id: byName.Home, agents: 'no' }])) === 'invalid_request'
      && errorCode(await h.service.setAgentGroups('all')) === 'invalid_request', 'bad choices are refused');

  console.log('\n--- a typed save never updates a login agents may not use ---');
  const saved = plain(await h.service.saveLogin('https://mail.example.com', { username: 'mailer', password: 'pw-typed' }));
  check(saved.ok && saved.created === true, 'saving the same site and user again makes a new login beside the hidden one');
  check(plain(await h.service.resolveLogin('https://mail.example.com/')).login.password === 'pw-typed', 'and that one fills');

  console.log('\n--- a merge maps the file\'s top level onto the vault\'s ---');
  const extra = engine.createInternal(new Uint8Array(32).fill(6), { name: 'Extra' });
  model.createLogin(extra, extra.getDefaultGroup(), { url: 'https://extra.example.com', username: 'extra', password: 'pw-extra' });
  const vaultRoot = engine.idOf((await storedDb(h)).getDefaultGroup());
  const extraRoot = engine.idOf(extra.getDefaultGroup());
  const preview = plain(await h.service.importPreview({ entryIds: engine.entryIds(extra), groupIds: [extraRoot] }));
  check(preview.ok && preview.vaultEmpty === false && preview.existing === 0 && preview.rootId === vaultRoot && sameJson(preview.denied, [vaultRoot]),
    'the preview gives the vault root, already turned off: ' + JSON.stringify(preview));
  check(preview.rootEntries === 1, 'and counts the vault\'s own top-level entry, which the file\'s top-level setting covers too');
  check(sameJson(preview.turnsOn, ['enableSavedPayments']), 'Auto-Login was turned on by the first import; Saved Payment Methods could still be');
  const usableLogins = plain(await h.service.listLogins()).logins.length;
  const usableCards = plain(await h.service.listCards()).cards.length;
  check(preview.usable && preview.usable.rootLogins === 1 && preview.usable.logins === usableLogins && preview.usable.cards === usableCards,
    'and counts the logins agents may use already, the top-level one apart, whatever its own setting: ' + JSON.stringify(preview.usable));
  const merged = plain(await h.service.importVault(Object.assign(await transferOf(extra), { groups: [{ id: extraRoot, agents: true }] })));
  check(merged.ok && merged.adopted === false && merged.added === 1, 'the merge adds the top-level login');
  check(sameJson(await agentTitles(h), ['extra', 'homer', 'mailer', 'top', 'worker']),
    'ticking the file\'s top level turned the vault\'s top level back on');

  console.log('\n--- turned-off groups are recorded before the vault is saved ---');
  const failing = makeService();
  await failing.service.setup(PIN);
  await failing.service.saveLogin('https://keep.example.com', { username: 'keep', password: 'pw-keep' });
  let failSave = true;
  const brokenEngine = Object.assign({}, engine, {
    async saveInternal(db) {
      if (failSave) {
        failSave = false;
        throw new engine.FsbVaultError('vault_storage_error', 'test failure', 'unavailable');
      }
      return engine.saveInternal(db);
    },
  });
  const broken = serviceApi.createVaultService({
    store: failing.store, chrome: failing.chrome, kdf: SMALL_KDF, now: () => clock.now, listenForAlarms: false, legacySummary: async () => null, engine: brokenEngine,
  });
  const second = nestedDatabase();
  const revBefore = (await failing.store.readVault()).rev;
  const workId = model.groupTree(second).find((group) => group.name === 'Work').id;
  const failedImport = plain(await broken.importVault(Object.assign(await transferOf(second), { groups: choicesFor(second, ['Work']) })));
  check(failedImport.ok === false && failedImport.errorCode === 'vault_storage_error' && (await failing.store.readVault()).rev === revBefore,
    'a save that fails changes no entry');
  check(plain(await failing.store.readMeta()).agentDeniedGroups.includes(workId), 'but the group turned off is already recorded as off');
}

// ---- 5. What import refuses -------------------------------------------------

async function checkImportRefusals() {
  console.log('\n--- what importVault and importPreview refuse ---');
  const h = makeService();
  await h.service.setup(PIN);
  const handed = await transferOf(await openFixture(PASSWORD));
  const cases = [
    ['no transfer', { key: handed.key }, 'invalid_request', 'transfer'],
    ['a transfer that is not base64', { transfer: '***', key: handed.key }, 'invalid_request', 'transfer'],
    ['a key of 31 bytes', { transfer: handed.transfer, key: base64(Buffer.alloc(31, 1)) }, 'invalid_request', 'key'],
    ['the wrong one-time key', { transfer: handed.transfer, key: base64(Buffer.alloc(32, 9)) }, 'vault_import_unsupported', 'transfer'],
    ['bytes that are not a transfer copy', { transfer: base64(fixture(PASSWORD.file)), key: handed.key }, 'vault_import_unsupported', 'transfer'],
    ['groups that are not a list', Object.assign({ groups: 'all' }, handed), 'invalid_request', 'groups'],
    ['a group without a real id', Object.assign({ groups: [{ id: 'x', agents: true }] }, handed), 'invalid_request', 'groups'],
  ];
  for (const [label, input, code, reason] of cases) {
    const result = plain(await h.service.importVault(input));
    check(result.ok === false && result.errorCode === code && result.reason === reason, label + ' -> ' + code + '/' + reason);
  }
  check((await storedDb(h)).getDefaultGroup().allEntries().next().done === true, 'and nothing was imported');
  await h.service.lock();
  const locked = plain(await h.service.importVault(Object.assign({ groups: [] }, handed)));
  check(locked.errorCode === 'vault_locked', 'a locked vault takes no import');
  check(errorCode(await h.service.importPreview({ entryIds: [] })) === 'vault_locked', 'nor gives a preview');
  const none = makeService();
  check(sameJson(plain(await none.service.importPreview({ entryIds: ['ab'.repeat(16)] })),
    { ok: true, vaultEmpty: true, existing: 0, rootId: '', rootEntries: 0, denied: [], turnsOn: ['enableLogin', 'enableSavedPayments'],
      usable: { logins: 0, cards: 0, rootLogins: 0, rootCards: 0 } }),
  'with no vault, the preview is an empty vault\'s, and both settings could still turn on');
  const switchedOn = makeService({ local: { enableLogin: true } });
  check(sameJson(plain(await switchedOn.service.importPreview({})).turnsOn, ['enableSavedPayments']), 'a setting already on is not one the import turns on');
  const tooMany = Array.from({ length: 200001 }, (_, i) => i.toString(16).padStart(32, '0'));
  const refusedIds = plain(await none.service.importPreview({ entryIds: tooMany }));
  check(refusedIds.errorCode === 'invalid_request' && refusedIds.reason === 'entryIds', 'more than 200,000 entry ids: invalid_request (entryIds), for its own copy');
  const manyGroups = Array.from({ length: 10001 }, (_, i) => ({ id: i.toString(16).padStart(32, '0'), agents: false }));
  const refusedGroups = plain(await h.service.setAgentGroups(manyGroups));
  check(refusedGroups.errorCode === 'invalid_request' && refusedGroups.reason === 'groups', 'more groups turned off than meta keeps: invalid_request (groups)');
  check(errorCode(await none.service.importPreview({ entryIds: ['not-an-id'] })) === 'invalid_request', 'ids must be UUIDs');
}

// ---- 6. Export --------------------------------------------------------------

async function checkExport() {
  console.log('\n--- export needs the PIN again ---');
  const h = makeService();
  await h.service.setup(PIN);
  const login = plain(await h.service.saveLogin('https://bank.example.com', { username: 'ann', password: 'pw-bank-ann', otp: 'JBSWY3DPEHPK3PXP' }));
  const card = plain(await h.service.saveCard({ cardNumber: '4242424242424242', expiryMonth: '12', expiryYear: '2031', cardholderName: 'Ann', cvv: '321' }));
  const gone = plain(await h.service.saveLogin('https://gone.example.com', { username: 'gone', password: 'pw-gone' }));
  await h.service.deleteLogin(gone.id);
  const internal = await storedDb(h);
  check(internal.deletedObjects.length >= 1, 'the vault\'s own file records the deletion');

  const wrong = plain(await h.service.exportVault({ pin: '000000', password: EXPORT_PASSWORD }));
  check(wrong.errorCode === 'vault_bad_pin' && wrong.attemptsLeft === 4 && !('file' in wrong), 'a wrong PIN gives no file and counts the try');
  const short = plain(await h.service.exportVault({ pin: PIN, password: 'thirteen char' }));
  check(short.errorCode === 'invalid_request' && short.reason === 'password' && plain(await h.service.status()).attemptsLeft === 4,
    'a password under 14 characters is refused before the PIN is checked');
  check(errorCode(await h.service.exportVault({ pin: '12', password: EXPORT_PASSWORD })) === 'invalid_request', 'a PIN of the wrong length too');
  check(plain(await h.service.status()).lastExportAt === 0, 'nothing is recorded as exported');

  const sent = h.chrome.runtime.sent.length;
  clock.now += 60000;
  const exported = plain(await h.service.exportVault({ pin: PIN, password: EXPORT_PASSWORD }));
  check(exported.ok && sameJson(Object.keys(exported).sort(), ['entries', 'exportId', 'file', 'keyFile', 'ok', 'version']) && exported.keyFile === null
      && /^[0-9a-f]{32}$/.test(exported.exportId),
  'the reply holds the encrypted file, and the export\'s own id, and nothing else: ' + Object.keys(exported).join(', '));
  check(plain(await h.service.status()).attemptsLeft === 5, 'the right PIN clears the count');
  const bytes = Buffer.from(exported.file, 'base64');
  check(!bytes.includes(Buffer.from('pw-bank-ann')) && !bytes.includes(Buffer.from(EXPORT_PASSWORD)), 'the file holds no password in the clear');
  const header = engine.inspectHeader(bytes);
  check(header.version === '4.0' && header.cipher === 'aes' && header.kdf.name === 'argon2d' && header.kdf.memoryBytes === 64 * 1024 * 1024
      && header.kdf.parallelism === 2 && header.kdf.iterations === 2, 'KDBX 4.0, AES-256, Argon2d at 64 MiB with two lanes: ' + JSON.stringify(header));
  const reopened = (await engine.openFile(bytes, { password: EXPORT_PASSWORD })).db;
  check(sameJson(engine.entryIds(reopened), engine.entryIds(internal)) && exported.entries === engine.entryIds(internal).length,
    'it opens with the password and holds every entry');
  check(reopened.deletedObjects.length === 0, 'with no deletion records, so a KeePassXC merge never deletes anything');
  check(!Array.from(reopened.meta.customData.keys()).some((key) => key.startsWith('FSB_')), 'and no FSB_* database custom data');
  check(!!(await errorOf(engine.loadInternal(bytes, sessionKey(h)))), 'it is not the vault\'s own file: the vault key does not open it');
  const exportedAt = clock.now;
  const status = plain(await h.service.status());
  check(status.lastExportAt === 0 && status.changesSinceExport === 4,
    'the export is not a backup yet: the page has not saved its files');
  check(sameJson(plain(await h.store.readMeta()).pendingExport, { at: exportedAt, changes: 4, id: exported.exportId }),
    'meta holds it as an export waiting to be saved, with the changes the file holds and its id');
  clock.now += 60000;
  await h.service.saveLogin('https://later.example.com', { username: 'lee', password: 'pw-later' });
  for (const exportId of [undefined, '', 'f'.repeat(32), exported.exportId.slice(1), 7]) {
    const other = plain(await h.service.exportSaved({ exportId }));
    check(other.ok && other.recorded === false, 'exportSaved with ' + JSON.stringify(exportId) + ' for its id records nothing');
  }
  check(plain(await h.service.status()).lastExportAt === 0, 'and the export still waits');
  const saved = plain(await h.service.exportSaved({ exportId: exported.exportId.toUpperCase() }));
  check(saved.ok && saved.recorded === true && saved.lastExportAt === exportedAt, 'exportSaved records it as the last backup, at the time it was made');
  const afterSaved = plain(await h.service.status());
  check(afterSaved.lastExportAt === exportedAt && afterSaved.changesSinceExport === 1,
    'and counts only the change made after the export: ' + afterSaved.changesSinceExport);
  check(plain(await h.store.readMeta()).pendingExport === null, 'nothing waits any more');
  const twice = plain(await h.service.exportSaved({ exportId: exported.exportId }));
  check(twice.ok && twice.recorded === false && plain(await h.service.status()).changesSinceExport === 1,
    'a second exportSaved records nothing');
  check(h.chrome.runtime.sent.slice(sent).every((message) => sameJson(Object.keys(message).sort(), ['action', 'rev'])),
    'the change notices carry no data');

  console.log('\n--- with a key file ---');
  const current = await storedDb(h);
  const withKey = plain(await h.service.exportVault({ pin: PIN, password: EXPORT_PASSWORD, keyFile: true }));
  const keyFile = Buffer.from(withKey.keyFile, 'base64');
  check(withKey.ok && /<KeyFile>/.test(keyFile.toString('utf8')) && /<Version>2\.0<\/Version>/.test(keyFile.toString('utf8')),
    'a .keyx (KeePassXC\'s XML version 2) comes with it');
  const alone = await errorOf(engine.openFile(Buffer.from(withKey.file, 'base64'), { password: EXPORT_PASSWORD }));
  check(!!alone && alone.code === 'vault_import_bad_key', 'the password alone does not open it');
  const both = (await engine.openFile(Buffer.from(withKey.file, 'base64'), { password: EXPORT_PASSWORD, keyFile })).db;
  check(sameJson(engine.entryIds(both), engine.entryIds(current)), 'the password and the key file do');

  console.log('\n--- an export imports into a fresh vault ---');
  const fresh = makeService();
  await fresh.service.setup('246810');
  const back = await importDb(fresh, both);
  check(back.ok && back.adopted === true, 'a fresh vault adopts the export');
  const filled = plain(await fresh.service.resolveLogin('https://bank.example.com/'));
  check(filled.ok && filled.login.id === login.id && filled.login.password === 'pw-bank-ann' && /^\d{6}$/.test(filled.login.oneTimeCode || ''),
    'its login fills with the same id, password and one-time code');
  const details = plain(await fresh.service.resolveCard(card.id, (await fresh.service.describeCard(card.id)).revision));
  check(details.ok && details.details.cardNumber === '4242424242424242' && details.details.cvv === '321', 'and its card with the same id');

  console.log('\n--- two pages exporting at once: only the newer export is recorded ---');
  {
    const both = makeService();
    await both.service.setup(PIN);
    await both.service.saveLogin('https://two.example.com', { username: 'two', password: 'pw-two' });
    clock.now += 1000;
    const first = plain(await both.service.exportVault({ pin: PIN, password: EXPORT_PASSWORD, keyFile: true }));
    clock.now += 1000;
    await both.service.saveLogin('https://three.example.com', { username: 'three', password: 'pw-three' });
    clock.now += 1000;
    const second = plain(await both.service.exportVault({ pin: PIN, password: EXPORT_PASSWORD, keyFile: true }));
    check(first.exportId !== second.exportId, 'each export has its own id');
    const stale = plain(await both.service.exportSaved({ exportId: first.exportId }));
    check(stale.ok && stale.recorded === false && plain(await both.service.status()).lastExportAt === 0,
      'the first page saving its files records nothing: the second export replaced it, and holds changes the first lacks');
    const fresh = plain(await both.service.exportSaved({ exportId: second.exportId }));
    check(fresh.recorded === true && fresh.lastExportAt === clock.now && plain(await both.service.status()).changesSinceExport === 0,
      'the second page saving its files records the second export');
  }

  console.log('\n--- exportSaved with no export, and a reply too large for the port ---');
  const unsaved = makeService();
  check(errorCode(await unsaved.service.exportSaved()) === 'vault_not_configured', 'with no vault, exportSaved is vault_not_configured');
  await unsaved.service.setup(PIN);
  await unsaved.service.saveLogin('https://unsaved.example.com', { username: 'una', password: 'pw-una' });
  const nothing = plain(await unsaved.service.exportSaved({ exportId: 'a'.repeat(32) }));
  check(nothing.ok && nothing.recorded === false && plain(await unsaved.service.status()).lastExportAt === 0,
    'with no export waiting, exportSaved records nothing');
  // A cap below the size of any file stands in for a vault of about 48 MB.
  const small = makeService({ service: { maxExportReplyChars: 1024 } });
  await small.service.setup(PIN);
  await small.service.saveLogin('https://big.example.com', { username: 'bea', password: 'pw-big' });
  const big = plain(await small.service.exportVault({ pin: PIN, password: EXPORT_PASSWORD }));
  check(big.ok === false && big.errorCode === 'vault_export_too_large' && !('file' in big),
    'an export over the port\'s cap is refused with its own code, and no file');
  check(plain(await small.store.readMeta()).pendingExport === null && plain(await small.service.status()).attemptsLeft === 5,
    'nothing waits to be recorded, and the right PIN still counted as right');
  check(/const MAX_EXPORT_REPLY_CHARS = 64 \* 1024 \* 1024 - 64 \* 1024;/.test(read('extension/vault/vault-service.js')),
    'the cap is Chrome\'s 64 MiB message limit less room for the rest of the reply');

  console.log('\n--- locked, and the real iteration count ---');
  await h.service.lock();
  check(errorCode(await h.service.exportVault({ pin: PIN, password: EXPORT_PASSWORD })) === 'vault_locked', 'a locked vault exports nothing');
  const timed = makeService({ service: { exportIterations: undefined } });
  await timed.service.setup(PIN);
  await timed.service.saveLogin('https://timed.example.com', { username: 'tim', password: 'pw-timed' });
  const started = Date.now();
  const real = plain(await timed.service.exportVault({ pin: PIN, password: EXPORT_PASSWORD }));
  const kdf = engine.inspectHeader(Buffer.from(real.file, 'base64')).kdf;
  check(real.ok && kdf.iterations >= engine.EXPORT_KDF.minIterations && kdf.iterations <= engine.EXPORT_KDF.maxIterations,
    `without a fixed count the iterations are timed to about a second (${kdf.iterations} iterations, ${Date.now() - started} ms in all)`);
}

// ---- 7. Senders ---------------------------------------------------------------

const ORIGIN = 'chrome-extension://' + EXT;
const SENDERS = Object.freeze({
  vaultPage: { id: EXT, url: ORIGIN + '/ui/control_panel.html#vault', origin: ORIGIN, tab: { id: 7 }, frameId: 0 },
  sidePanel: { id: EXT, url: ORIGIN + '/ui/sidepanel.html', origin: ORIGIN },
  embedded: { id: EXT, url: ORIGIN + '/ui/credential-sheet.html', origin: ORIGIN, tab: { id: 7, url: 'https://evil.example/' }, frameId: 3 },
  framedVaultPage: { id: EXT, url: ORIGIN + '/ui/control_panel.html', origin: ORIGIN, tab: { id: 7, url: 'https://evil.example/' }, frameId: 2 },
  popup: { id: EXT, url: ORIGIN + '/ui/popup.html', origin: ORIGIN },
  contentScript: { id: EXT, url: 'https://example.com/login', origin: 'https://example.com', tab: { id: 7 }, frameId: 0 },
});

function portCall(service, sender, op, args) {
  return new Promise((resolve) => {
    const listeners = [];
    const port = {
      name: 'fsb-vault',
      sender,
      postMessage: (message) => resolve(JSON.parse(JSON.stringify(message))),
      disconnect: () => {},
      onMessage: { addListener: (fn) => listeners.push(fn) },
      onDisconnect: { addListener: () => {} },
    };
    service.servePort(port);
    listeners.forEach((fn) => fn(JSON.parse(JSON.stringify({ op, args }))));
  });
}

async function checkSenders() {
  console.log('\n--- who may import and export ---');
  const h = makeService();
  await h.service.setup(PIN);
  await h.service.saveLogin('https://senders.example.com', { username: 'sam', password: 'pw-sam' });
  const db = await openFixture(PASSWORD);
  const handed = Object.assign(await transferOf(db), { groups: [] });
  const calls = {
    exportVault: { pin: PIN, password: EXPORT_PASSWORD, keyFile: true },
    importVault: handed,
    importPreview: { entryIds: engine.entryIds(db), groupIds: [] },
    agentGroups: {},
    setAgentGroups: { groups: [] },
    exportSaved: {},
  };
  const before = (await h.store.readVault()).rev;
  for (const [op, args] of Object.entries(calls)) {
    const side = await portCall(h.service, SENDERS.sidePanel, op, args);
    check(side.ok === false && side.errorCode === 'invalid_request' && side.reason === 'op', 'the side panel (no tab) may not call ' + op);
    for (const name of ['embedded', 'framedVaultPage', 'popup', 'contentScript']) {
      const refused = await portCall(h.service, SENDERS[name], op, args);
      check(refused.ok === false && refused.errorCode === 'untrusted_sender', name + ' may not call ' + op);
    }
  }
  check((await h.store.readVault()).rev === before && plain(await h.service.status()).lastExportAt === 0, 'and none of those calls ran');
  const exported = await portCall(h.service, SENDERS.vaultPage, 'exportVault', calls.exportVault);
  check(exported.ok && typeof exported.file === 'string' && typeof exported.keyFile === 'string', 'the Vault page exports over the port');
  const recorded = await portCall(h.service, SENDERS.vaultPage, 'exportSaved', { exportId: exported.exportId });
  check(recorded.ok && recorded.recorded === true && plain(await h.service.status()).lastExportAt > 0, 'and records it once its files are saved');
  const imported = await portCall(h.service, SENDERS.vaultPage, 'importVault', handed);
  check(imported.ok && imported.added === WANT.summary.total - 1, 'and imports');
  const groups = await portCall(h.service, SENDERS.vaultPage, 'agentGroups', {});
  check(groups.ok && groups.groups.length >= 4, 'and reads the groups');
}

// ---- 8. The page ------------------------------------------------------------

// A dedicated worker as Chrome runs argon2-worker.js: its own context with
// importScripts and postMessage, messages copied between the two realms.
function workerClass(log, pageContext) {
  return class FakeWorker {
    constructor(src) {
      log.started.push(src);
      const context = loadVaultLibs(createServiceWorkerContext(), []);
      const realm = vm.runInContext('({ Uint8Array })', context);
      context.importScripts = (rel) => {
        const file = path.join(ROOT, 'extension', 'vault', rel);
        vm.runInContext(fs.readFileSync(file, 'utf8'), context, { filename: file });
      };
      context.postMessage = (message) => {
        const PageUint8Array = vm.runInContext('Uint8Array', pageContext());
        const copy = { id: message.id, ok: message.ok };
        if (message.hash) copy.hash = new PageUint8Array(Array.from(message.hash));
        log.pending -= 1;
        setImmediate(() => this.onmessage && this.onmessage({ data: copy }));
      };
      vm.runInContext(read('extension/vault/argon2-worker.js'), context, { filename: 'extension/vault/argon2-worker.js' });
      this.context = context;
      this.realm = realm;
      this.terminated = false;
    }

    postMessage(message) {
      log.runs.push(message.type);
      log.pending += 1;
      const data = Object.assign({}, message, {
        password: new this.realm.Uint8Array(Array.from(message.password)),
        salt: new this.realm.Uint8Array(Array.from(message.salt)),
      });
      setImmediate(() => this.context.onmessage({ data }));
    }

    terminate() {
      this.terminated = true;
      log.terminated += 1;
    }
  };
}

function fakeFile(name, bytes, size) {
  const data = Buffer.from(bytes);
  const file = { name, size: size === undefined ? data.length : size, reads: 0 };
  file.arrayBuffer = async () => {
    file.reads += 1;
    return data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength);
  };
  return file;
}

function makeIoPage(options) {
  const opts = options || {};
  const scripts = [];
  const downloads = [];
  const blobs = new Map();
  const workers = { started: [], runs: [], terminated: 0, pending: 0 };
  let page = null;
  class FakeBlob {
    constructor(parts) {
      this.bytes = Buffer.concat(parts.map((part) => Buffer.from(new Uint8Array(part.buffer ? part.buffer.slice(part.byteOffset, part.byteOffset + part.byteLength) : part))));
    }
  }
  class PageURL extends URL {
    static createObjectURL(blob) {
      const url = 'blob:' + ORIGIN + '/' + (blobs.size + 1);
      blobs.set(url, blob.bytes);
      return url;
    }

    static revokeObjectURL(url) {
      blobs.delete(url);
    }
  }
  page = makePage(Object.assign({
    browser: true,
    preload: ['extension/lib/xmldom.min.js'],
    service: { legacySummary: async () => null, exportIterations: 2 },
    globals: { Worker: workerClass(workers, () => page.sandbox), Blob: FakeBlob, URL: PageURL },
    loadScript(src) {
      scripts.push(src);
      const rel = path.posix.join('extension/ui', src);
      vm.runInContext(read(rel), page.sandbox, { filename: rel });
    },
  }, opts));
  page.document.addEventListener('click', (event) => {
    const target = event.target;
    if (target && target.tagName === 'A' && target.download) downloads.push({ name: target.download, bytes: blobs.get(target.href) });
  });
  return Object.assign(page, { scripts, downloads, workers });
}

// Waits, in real time, for the page's own work (opening a file, Argon2).
async function waitFor(page, condition, label) {
  for (let i = 0; i < 4000; i += 1) {
    if (condition()) {
      await page.idle();
      await page.advance(THINK_MS);
      return true;
    }
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
  console.error('  (timed out waiting for ' + label + ')');
  return false;
}

async function pickImportFile(page, buttonId, file) {
  await page.click(buttonId);
  const input = page.el('vaultImportFile');
  input.files = [file];
  input.dispatchEvent(makeEvent('change'));
  await page.idle();
}

async function openImport(page) {
  await page.click('vaultImportSubmit');
  return waitFor(page, () => page.visible('vaultImportPreview') || page.visible('vaultImportError'), 'the file to open');
}

function importLines(page) {
  return page.el('vaultImportSummary').children.map((node) => node.textContent);
}

function groupRows(page, listId) {
  return page.el(listId).querySelectorAll('label').map((row) => ({
    name: row.querySelector('.vault-group-name').textContent,
    box: row.querySelector('input'),
    count: row.querySelector('.n'),
    spoken: row.querySelector('.visually-hidden'),
  }));
}

function portMessages(page, op) {
  return page.portLog.filter((entry) => entry.from === 'page' && entry.message.op === op).map((entry) => entry.message);
}

async function checkPageImport() {
  console.log('\n--- the page: import with no vault yet ---');
  const page = makeIoPage();
  await page.open();
  check(page.visible('vaultSetupState') && page.visible('vaultEmptyImportBtn'), 'with no vault, the setup block offers Import .kdbx');
  check(page.scripts.length === 0 && typeof page.sandbox.kdbxweb === 'undefined', 'no KeePass code is loaded yet');
  let picked = 0;
  page.el('vaultImportFile').addEventListener('click', () => { picked += 1; });
  const file = fakeFile('passwords.kdbx', fixture(PASSWORD.file));
  await pickImportFile(page, 'vaultEmptyImportBtn', file);
  check(picked === 1 && page.visible('vaultImportModal') && page.text('vaultImportFileName') === 'passwords.kdbx'
      && page.document.activeElement === page.el('vaultImportPassword'), 'the file picker, then the dialog, with the password field focused');

  await page.type('vaultImportPassword', 'not the password');
  await openImport(page);
  check(page.text('vaultImportError') === "Wrong password or key file. Databases that need a YubiKey can't be opened in FSB."
      && page.el('vaultImportPassword').value === '', 'a wrong password is refused, and the field is cleared');
  check(sameJson(page.scripts, ['../lib/kdbxweb.min.js', '../vault/site-match.js', '../vault/totp.js', '../vault/vault-model.js', '../vault/kdbx-engine.js']),
    'the KeePass code loaded, in order, once the import began');
  check(typeof page.sandbox.hashwasm === 'object' && page.workers.started.length === 0, 'an AES-KDF file needs no Argon2 worker');

  await page.type('vaultImportPassword', PASSWORD.password);
  await openImport(page);
  check(page.visible('vaultImportPreview') && !page.visible('vaultImportOpenGroup') && page.text('vaultImportSubmit') === 'Import',
    'the right password opens the preview');
  const lines = importLines(page);
  check(sameJson(lines, [
    'Logins: 5. Cards: 4. One-time codes: 2.',
    'Other entries, such as notes: 2. FSB keeps them and never fills them.',
    'Hidden from browser extensions in KeePassXC: 1. FSB never lists or fills them.',
    'In the Recycle Bin: 1. FSB keeps them and never lists or fills them.',
  ]), 'the preview counts what the file holds: ' + JSON.stringify(lines));
  const rows = groupRows(page, 'vaultImportGroups');
  check(sameJson(rows.map((row) => [row.name, row.box.checked]), [['Not in a group', true], ['Web', true], ['Cards', true], ['Notes', true]]),
    'every group but the Recycle Bin is offered to agents, the root as the top level');
  check(rows.every((row) => row.count.getAttribute('aria-hidden') === 'true' && row.spoken.textContent === 'Entries: ' + row.count.textContent),
    'each count is read out as "Entries: N"');
  check(page.visible('vaultImportModal') && page.document.body.textContent.includes('Agents can see the title, site and username of every login you import.'),
    'with the warning about what agents see');
  check(page.visible('vaultImportTurnsOn') && page.text('vaultImportTurnsOn') === 'Importing turns on Auto-Login and Saved Payment Methods.',
    'and says, before Import, which settings importing turns on');
  await page.click(rows[2].box);
  check(rows[2].box.checked === false, 'Cards turned off');
  check(page.text('vaultImportTurnsOn') === 'Importing turns on Auto-Login.', 'with Cards off, only Auto-Login would turn on');
  const cardsGroupId = rows[2].box.dataset.groupId;

  await page.click('vaultImportSubmit');
  check(page.visible('vaultPinModal') && page.text('vaultPinModalTitle') === 'Choose a PIN' && !page.visible('vaultImportModal'),
    'with no vault, Import asks for a new PIN first');
  await choosePin(page, PIN);
  await waitFor(page, () => !page.visible('vaultImportModal') && page.toasts.length >= 2, 'the import');
  check(page.toasts.some((toast) => toast.message === 'Vault created') && page.lastToast() === 'Import done. Added: 12. Updated: 0. Unchanged: 0.',
    'the vault is made and the file imported: ' + page.lastToast());
  check(page.text('vaultPillText') === 'Unlocked' && page.el('vaultLoginCount').textContent === '5', 'the page shows the imported logins');
  const service = page.service;
  check(plain(await service.listCards()).cards.length === 0 && plain(await service.listCards({ forVaultPage: true })).cards.length === 4,
    'agents get no card from the group turned off; the Vault page has all four');
  check(page.el('enableLogin').checked && page.visible('enableLoginAutoOn') && !page.visible('enableSavedPaymentsAutoOn'),
    'Auto-Login turns on; Saved Payment Methods stays off, as no card is open to agents');
  const imports = portMessages(page, 'importVault');
  check(imports.length === 1 && typeof imports[0].args.transfer === 'string' && !JSON.stringify(page.portLog).includes(PASSWORD.password),
    'one importVault call carries the transfer copy; the database password never goes on the port');
  check(sameJson(imports[0].args.groups, [{ id: cardsGroupId, agents: false }]), 'it names only the group turned off: ' + JSON.stringify(imports[0].args.groups));
  check(page.el('vaultImportFile').files.length === 0, 'the file input no longer holds the file');
  check(!page.holds(PASSWORD.password) && !page.holds('canary-password-example') && page.sentMessages.length === 0,
    'no password is left in the DOM, and nothing went on runtime.sendMessage');
  check(file.reads === 2, 'the file was read once for each try');

  console.log('\n--- the page: a key file, Argon2 in the worker, and a merge ---');
  const argonFile = fakeFile('Argon2.kdbx', fixture('kdbxweb/Argon2.kdbx'));
  await pickImportFile(page, 'vaultImportBtn', argonFile);
  await page.click('vaultImportKeyFileBtn');
  const keyInput = page.el('vaultImportKeyFileInput');
  keyInput.files = [fakeFile('demo.key', fixture('kdbxweb/demo.key'))];
  keyInput.dispatchEvent(makeEvent('change'));
  await page.idle();
  check(page.text('vaultImportKeyFileName') === 'demo.key' && page.visible('vaultImportKeyFileClear'), 'the key file is chosen, and can be removed');
  await page.type('vaultImportPassword', 'demo');
  await openImport(page);
  check(page.visible('vaultImportPreview'), 'the password and key file open an Argon2d file');
  check(page.workers.started.length === 1 && page.workers.started[0] === '../vault/argon2-worker.js' && page.workers.runs.includes('argon2d')
      && page.workers.terminated === 1, 'Argon2 ran in the worker, which stopped once the file was open');
  const merged = groupRows(page, 'vaultImportGroups');
  const argonDb = (await engine.openFile(fixture('kdbxweb/Argon2.kdbx'), { password: 'demo', keyFile: fixture('kdbxweb/demo.key') })).db;
  const argonIds = new Set(engine.entryIds(argonDb));
  const vaultTop = (await storedDb(page)).getDefaultGroup().entries.filter((entry) => !argonIds.has(engine.idOf(entry))).length;
  check(merged.length >= 1 && merged.every((row) => row.box.checked), 'a merge offers the file\'s groups, all ticked');
  check(merged[0].name === 'Not in a group, here or in your vault'
      && Number(merged[0].count.textContent) === argonDb.getDefaultGroup().entries.length + vaultTop,
  'the top level\'s row says it covers the vault\'s top level too, and counts both: ' + merged[0].count.textContent);
  await page.click('vaultImportSubmit');
  await waitFor(page, () => !page.visible('vaultImportModal'), 'the merge');
  check(/^Import done\. Added: \d+\. Updated: 0\. Unchanged: 0\.$/.test(page.lastToast()) && !page.visible('vaultPinModal'),
    'an unlocked vault imports at once: ' + page.lastToast());
  check(sameJson(portMessages(page, 'importVault')[1].args.groups, []), 'with every group left as it was, no group is sent');
  check(page.el('vaultImportKeyFileInput').files.length === 0, 'and the key-file input no longer holds the key file');

  console.log('\n--- the page: the same file again, into the vault it filled ---');
  await pickImportFile(page, 'vaultImportBtn', fakeFile('passwords.kdbx', fixture(PASSWORD.file)));
  await page.type('vaultImportPassword', PASSWORD.password);
  await openImport(page);
  check(importLines(page).includes('Already in your vault: 11. FSB keeps the newer copy of each, and the older one in its history.'),
    'every entry outside the file\'s Recycle Bin is already there; the binned one, which a merge leaves out, is not counted: '
      + JSON.stringify(importLines(page)));
  const again = groupRows(page, 'vaultImportGroups');
  check(again[0].name === 'Not in a group, here or in your vault' && again[0].count.textContent === String(argonDb.getDefaultGroup().entries.length),
    'this file has nothing at the top level, yet its row counts the entries the last import put at the vault\'s: ' + again[0].count.textContent);
  const againCards = again.find((row) => row.name === 'Cards');
  check(againCards && againCards.box.checked === false, 'Cards keeps the setting the vault has for it');
  check(!page.visible('vaultImportTurnsOn'), 'Auto-Login was already turned on once, and no card is open to agents: nothing to say');
  await page.click(againCards.box);
  check(page.visible('vaultImportTurnsOn') && page.text('vaultImportTurnsOn') === 'Importing turns on Saved Payment Methods.',
    'ticking Cards: importing would turn Saved Payment Methods on');
  await page.click('vaultImportCancel');

  console.log('\n--- the page: an open that finishes after its file was dropped ---');
  const io = page.sandbox.fsbVaultIo;
  const first = io.openDatabase(fixture(PASSWORD.file), { password: PASSWORD.password });
  io.discard();
  const second = await io.openDatabase(fixture(PASSWORD.file), { password: PASSWORD.password });
  const firstResult = await first;
  check(firstResult.ok === false && second.ok === true && io.hasPending(), 'the dropped open keeps nothing; the newer one stays');
  io.discard();
  check(!io.hasPending(), 'and discard drops it');

  console.log('\n--- the page: files it cannot open ---');
  const crafted = await craftedFiles();
  for (const [label, name, bytes, size, expected] of [
    ['Twofish', 'twofish.kdbx', crafted.twofish, undefined,
      "This database uses Twofish encryption, which FSB can't open. In KeePassXC, switch it to AES-256 or ChaCha20, save, and try again."],
    ['Argon2 version 0x10', 'old.kdbx', crafted.argon2v10, undefined,
      "This database uses settings FSB can't read. In KeePassXC, save it with the default encryption settings, then try again."],
    // Lowering memory or time would not help: the copy names Parallelism.
    ['more Argon2 lanes than FSB allows', 'lanes.kdbx', crafted.lanes, undefined,
      'This database asks for more threads (Parallelism) than FSB allows. In KeePassXC, set Parallelism to 16 or fewer under Database Settings, then try again.'],
    ['not a KeePass file', 'photo.kdbx', Buffer.alloc(4096, 7), undefined, 'This file is not a KeePass database.'],
  ]) {
    const runs = page.workers.runs.length;
    await pickImportFile(page, 'vaultImportBtn', fakeFile(name, bytes, size));
    await page.type('vaultImportPassword', 'demo');
    await openImport(page);
    check(page.text('vaultImportError') === expected && page.workers.runs.length === runs, label + ': refused before any key derivation, with its own copy');
    await page.click('vaultImportCancel');
  }
  const huge = fakeFile('huge.kdbx', Buffer.alloc(16), 26 * 1024 * 1024);
  await pickImportFile(page, 'vaultImportBtn', huge);
  check(page.text('vaultImportError') === 'This file is too large. FSB imports files up to 25 MB.', 'a file over 25 MB is refused at once');
  await page.click('vaultImportSubmit');
  check(huge.reads === 0, 'and never read');
  await page.click('vaultImportCancel');
  check(!page.visible('vaultImportModal') && page.vaultPage && !page.sandbox.fsbVaultIo.hasPending(), 'Cancel closes the dialog and drops the file');
  return page;
}

// Runs in the service-worker context: rewrites a KDBX file's outer header.
async function craftHeader(input) {
  const lib = self.kdbxweb;
  const buffer = lib.ByteUtils.arrayToBuffer(lib.ByteUtils.base64ToBytes(input.fileBase64));
  const header = lib.KdbxHeader.read(new lib.BinaryStream(buffer), new lib.KdbxContext({ kdbx: new lib.Kdbx() }));
  const rest = new Uint8Array(buffer, header.endPos);
  const ValueType = lib.VarDictionary.ValueType;
  if (input.change === 'twofish') header.dataCipherUuid = new lib.KdbxUuid('rWjyn1dvS7mjatR6+WU0bA==');
  if (input.change === 'argon2-0x10') header.kdfParameters.set('V', ValueType.UInt32, 0x10);
  if (input.change === 'lanes') header.kdfParameters.set('P', ValueType.UInt32, 17);
  const out = new lib.BinaryStream();
  header.write(out);
  const head = new Uint8Array(out.getWrittenBytes());
  const all = new Uint8Array(head.length + rest.length);
  all.set(head);
  all.set(rest, head.length);
  return lib.ByteUtils.bytesToBase64(all);
}

async function craftedFiles() {
  const { runInServiceWorker } = require('./helpers/vault-sw-context');
  const source = fixture('kdbxweb/Argon2.kdbx').toString('base64');
  const out = {};
  for (const [name, change] of [['twofish', 'twofish'], ['argon2v10', 'argon2-0x10'], ['lanes', 'lanes']]) {
    out[name] = Buffer.from(await runInServiceWorker(swContext, craftHeader, { fileBase64: source, change }), 'base64');
  }
  return out;
}

const PASSPHRASE = /^[0-9A-HJKMNP-TV-Z]{4}(-[0-9A-HJKMNP-TV-Z]{4}){5}$/;

function localName(ms, extension) {
  const date = new Date(ms);
  const pad = (n) => String(n).padStart(2, '0');
  return `FSB-vault-${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}.${extension}`;
}

async function checkPageExport(page) {
  console.log('\n--- the page: export with the suggested password ---');
  check(page.visible('vaultBackupNudge') && page.visible('vaultBackupExportBtn'), 'a vault never exported suggests a backup, with Export .kdbx');
  await page.click('vaultBackupExportBtn');
  const first = page.text('vaultExportPassphrase');
  check(page.visible('vaultExportModal') && PASSPHRASE.test(first) && page.visible('vaultExportGeneratedGroup') && !page.visible('vaultExportOwnGroup'),
    'the dialog suggests 24 symbols of Crockford base32 (120 bits): ' + first);
  check(page.el('vaultExportGeneratedGroup').textContent.includes('Type it exactly as shown, dashes included.'),
    'and says the dashes are part of it');
  check(page.sandbox.fsbVaultIo.PASSPHRASE_BITS >= 100, 'at least 100 bits');
  await page.click('vaultExportSuggest');
  const passphrase = page.text('vaultExportPassphrase');
  check(PASSPHRASE.test(passphrase) && passphrase !== first, 'Suggest another gives a new one');
  await page.type('vaultExportPinInput', PIN);
  check(page.text('vaultExportError') === 'Save the password first, then tick the box.' && page.downloads.length === 0,
    'nothing is exported until the person says they saved the password');
  await page.click('vaultExportSaved');
  await page.type('vaultExportPinInput', '000000');
  check(page.text('vaultExportError') === 'Wrong PIN · tries left: 4' && page.downloads.length === 0, 'a wrong PIN is refused and counted');
  const exportsBefore = portMessages(page, 'exportVault').length;
  const pin = page.el('vaultExportPinInput');
  pin.value = PIN;
  pin.dispatchEvent(makeEvent('input'));
  pin.dispatchEvent(makeEvent('keydown', { key: 'Enter' }));
  page.document.dispatchEvent(makeEvent('keydown', { key: 'Escape' }));
  page.el('vaultExportCancel').click();
  check(page.visible('vaultExportModal') && page.visible('vaultExportProgress') && page.text('vaultExportProgress') === 'Exporting...',
    'while the export runs, Escape and Cancel leave the dialog open for the file it brings');
  await waitFor(page, () => page.downloads.length === 1, 'the export');
  check(portMessages(page, 'exportVault').length === exportsBefore + 1, 'the PIN and Enter send one export');
  const download = page.downloads[0];
  check(download.name === localName(page.clock.now, 'kdbx'), 'it downloads as ' + download.name);
  const opened = (await engine.openFile(download.bytes, { password: passphrase })).db;
  check(engine.entryIds(opened).length > 0 && engine.inspectHeader(download.bytes).kdf.name === 'argon2d', 'the file opens with the suggested password, dashes included');
  check(page.visible('vaultExportDone')
      && page.text('vaultExportDoneText') === `Saved to your downloads: look for ${download.name.replace(/\.kdbx$/, '')}. Entries in it: ${engine.entryIds(opened).length}.`
      && !page.visible('vaultExportKeyFileDone') && page.text('vaultExportCancel') === 'Done',
  'the dialog says where it went, by a name a second copy of the day still starts with: ' + page.text('vaultExportDoneText'));
  check(!page.holds(passphrase), 'the suggested password is gone from the page');
  check(portMessages(page, 'exportSaved').length === 1 && plain(await page.service.status()).lastExportAt > 0,
    'with no key file, the saved .kdbx is the backup: the page records it');
  await page.click('vaultExportCancel');
  check(!page.visible('vaultBackupNudge') && /^Last backup: /.test(page.text('vaultBackupLine')), 'the backup nudge gives way to the date of the last backup');

  console.log('\n--- the page: export with the person\'s own password and a key file ---');
  await page.click('vaultExportBtn');
  check(page.el('vaultExportSaved').checked === false && page.el('vaultExportPinInput').value === '', 'the dialog starts fresh');
  await page.click('vaultExportModeOwn');
  check(page.visible('vaultExportOwnGroup') && !page.visible('vaultExportGeneratedGroup'), 'my own password shows its fields');
  await page.type('vaultExportPassword', 'too short');
  await page.type('vaultExportPasswordConfirm', 'too short');
  await page.type('vaultExportPinInput', PIN);
  check(page.text('vaultExportError') === 'Use at least 14 characters', 'a password under 14 characters is refused on the page');
  await page.type('vaultExportPassword', EXPORT_PASSWORD);
  await page.type('vaultExportPasswordConfirm', EXPORT_PASSWORD + '!');
  await page.type('vaultExportPinInput', PIN);
  check(page.text('vaultExportError') === 'The passwords do not match' && page.el('vaultExportPasswordConfirm').value === '', 'the two must match');
  await page.type('vaultExportPasswordConfirm', EXPORT_PASSWORD);
  await page.click('vaultExportKeyFile');
  await page.type('vaultExportPinInput', PIN);
  await waitFor(page, () => page.downloads.length === 2, 'the second export');
  check(page.visible('vaultExportKeyFileDone') && page.downloads[1].name === localName(page.clock.now, 'kdbx'), 'the .kdbx downloads, and the key file waits for a click');
  const recordedBefore = portMessages(page, 'exportSaved').length;
  const lastBefore = plain(await page.service.status()).lastExportAt;
  check(page.document.activeElement === page.el('vaultExportKeyFileSave') && recordedBefore === 1 && plain(await page.store.readMeta()).pendingExport !== null,
    'Save the key file has the focus; the export is not recorded yet');
  await page.click('vaultExportCancel');
  check(page.visible('vaultExportModal') && page.visible('vaultExportError')
      && page.text('vaultExportError') === "The .kdbx file can't be opened without its key file. Save the key file first, or close again to leave without it."
      && page.document.activeElement === page.el('vaultExportKeyFileSave'), 'Done before the key file is saved warns, and keeps the dialog open');
  await page.click('vaultExportKeyFileSave');
  const keyx = page.downloads[2];
  check(!!keyx && keyx.name === localName(page.clock.now, 'keyx'), 'Save the key file downloads ' + (keyx && keyx.name));
  check(!page.visible('vaultExportError') && page.document.activeElement === page.el('vaultExportCancel'), 'the warning goes, and Done has the focus');
  check(portMessages(page, 'exportSaved').length === recordedBefore + 1 && plain(await page.service.status()).lastExportAt > lastBefore,
    'with both files saved, the export is recorded');
  const alone = await errorOf(engine.openFile(page.downloads[1].bytes, { password: EXPORT_PASSWORD }));
  check(!!alone && alone.code === 'vault_import_bad_key', 'the file does not open with the password alone');
  const both = (await engine.openFile(page.downloads[1].bytes, { password: EXPORT_PASSWORD, keyFile: keyx.bytes })).db;
  check(engine.entryIds(both).length === engine.entryIds(opened).length, 'it opens with the password and the key file');
  await page.click('vaultExportCancel');
  check(!page.holds(EXPORT_PASSWORD) && page.el('vaultExportPassword').value === '' && page.sentMessages.length === 0,
    'no export password stays on the page');

  console.log('\n--- the page: the groups dialog ---');
  await page.click('vaultGroupsBtn');
  const rows = groupRows(page, 'vaultGroupsList');
  const cards = rows.find((row) => row.name === 'Cards');
  const web = rows.find((row) => row.name === 'Web');
  check(page.visible('vaultGroupsModal') && rows[0].name === 'Not in a group' && cards && cards.box.checked === false && web.box.checked,
    'it shows each group, Cards still off');
  await page.click(cards.box);
  await page.click(web.box);
  await page.click('vaultGroupsSave');
  check(page.lastToast() === 'Groups saved' && !page.visible('vaultGroupsModal'), 'Save keeps the choice');
  const groups = Object.fromEntries(plain(await page.service.agentGroups()).groups.map((group) => [group.name, group.agents]));
  check(groups.Cards === true && groups.Web === false, 'Cards is on and Web off');
  check(plain(await page.service.listCards()).cards.length === 4
      && !plain(await page.service.listLogins()).logins.some((login) => login.group === 'Web'), 'and agents follow it');
}

// The export dialog as far as its done stage, with a key file.
async function exportWithKeyFile(page) {
  const downloads = page.downloads.length;
  await page.click('vaultExportBtn');
  await page.click('vaultExportSaved');
  await page.click('vaultExportKeyFile');
  await page.type('vaultExportPinInput', PIN);
  await waitFor(page, () => page.downloads.length === downloads + 1, 'the export');
  return page.visible('vaultExportDone') && page.visible('vaultExportKeyFileDone');
}

async function checkPageExportGuards() {
  console.log('\n--- the page: an export with a key file that is never saved ---');
  const page = makeIoPage();
  await page.open();
  await page.service.setup(PIN);
  await page.service.saveLogin('https://guard.example.com', { username: 'gus', password: 'pw-guard' });
  await page.vaultPage.refresh();
  await page.idle();
  check(page.visible('vaultBackupNudge'), 'a vault never exported suggests a backup');
  check(await exportWithKeyFile(page), 'the export is done; its key file waits');
  page.document.dispatchEvent(makeEvent('keydown', { key: 'Escape' }));
  await page.idle();
  check(page.visible('vaultExportModal') && page.text('vaultExportError').startsWith("The .kdbx file can't be opened without its key file."),
    'Escape warns first');
  page.document.dispatchEvent(makeEvent('keydown', { key: 'Escape' }));
  await page.idle();
  await page.advance(THINK_MS);
  check(!page.visible('vaultExportModal'), 'Escape again closes it');
  check(page.downloads.length === 1 && portMessages(page, 'exportSaved').length === 0 && plain(await page.service.status()).lastExportAt === 0,
    'without the key file, nothing is recorded as a backup');
  check(page.visible('vaultBackupNudge'), 'and "Save a backup now" stays');

  check(await exportWithKeyFile(page), 'a second export with a key file');
  await page.click(page.el('vaultExportModal').querySelector('.credential-modal-backdrop'));
  check(page.visible('vaultExportModal') && page.visible('vaultExportError'), 'a click on the backdrop warns too');
  await page.click('vaultExportClose');
  check(!page.visible('vaultExportModal') && portMessages(page, 'exportSaved').length === 0 && page.visible('vaultBackupNudge'),
    'and the close button then closes it, with nothing recorded');

  console.log('\n--- the page: leaving the section while an export runs ---');
  const downloads = page.downloads.length;
  await page.click('vaultExportBtn');
  await page.click('vaultExportSaved');
  const pin = page.el('vaultExportPinInput');
  pin.value = PIN;
  pin.dispatchEvent(makeEvent('input'));
  check(page.visible('vaultExportProgress'), 'the export is on its way');
  page.vaultPage.leave();
  await waitFor(page, () => page.portLog.some((entry) => entry.from === 'sw' && typeof entry.message.file === 'string' && !entry.message.keyFile)
    && portMessages(page, 'exportVault').length === 3, 'the export reply');
  await page.advance(1000);
  check(!page.visible('vaultExportModal') && page.downloads.length === downloads, 'the dialog went with the section, and nothing downloads');
  check(portMessages(page, 'exportSaved').length === 0 && plain(await page.service.status()).lastExportAt === 0,
    'an export whose file was never saved is not recorded');

  console.log('\n--- the page: a vault too large for one port message ---');
  const big = makeIoPage({ service: { legacySummary: async () => null, exportIterations: 2, maxExportReplyChars: 1024 } });
  await big.open();
  await big.service.setup(PIN);
  await big.service.saveLogin('https://big.example.com', { username: 'bea', password: 'pw-big' });
  await big.vaultPage.refresh();
  await big.idle();
  await big.click('vaultExportBtn');
  await big.click('vaultExportSaved');
  await big.type('vaultExportPinInput', PIN);
  await waitFor(big, () => big.visible('vaultExportError'), 'the refusal');
  check(big.text('vaultExportError') === 'This vault is too large for FSB to export in one file.' && big.downloads.length === 0
      && big.visible('vaultExportForm'), 'the page says so in its own words, and saves nothing');
}

async function checkPickerCascade() {
  console.log('\n--- the page: a group turned off takes the groups inside it ---');
  const page = makeIoPage();
  await page.open();
  await page.service.setup(PIN);
  const db = nestedDatabase();
  await page.service.importVault(Object.assign(await transferOf(db), { groups: choicesFor(db, []) }));
  await page.vaultPage.refresh();
  await page.idle();
  await page.click('vaultGroupsBtn');
  const rows = groupRows(page, 'vaultGroupsList');
  const named = Object.fromEntries(rows.map((row) => [row.name, row.box]));
  check(sameJson(rows.map((row) => row.name), ['Not in a group', 'Work', 'Mail', 'Home']), 'the groups, in tree order');
  await page.click(named.Work);
  check(named.Mail.disabled && !named.Mail.checked && !named.Home.disabled, 'turning Work off greys out Mail inside it');
  await page.click(named.Work);
  check(!named.Mail.disabled && named.Mail.checked, 'turning it on again gives Mail back its own setting');
  await page.click(named['Not in a group']);
  check(!named.Work.disabled && !named.Home.disabled, 'the top level covers only its own entries');
  await page.click(named['Not in a group']);
  await page.click(named.Home);
  await page.click('vaultGroupsSave');
  const sent = portMessages(page, 'setAgentGroups');
  const homeId = named.Home.dataset.groupId;
  check(sent.length === 1 && sameJson(sent[0].args.groups, [{ id: homeId, agents: false }]),
    'Save sends only the group turned off: ' + JSON.stringify(sent[0] && sent[0].args.groups));
  await page.click('vaultGroupsBtn');
  const reopened = Object.fromEntries(groupRows(page, 'vaultGroupsList').map((row) => [row.name, row.box]));
  await page.click(reopened.Home);
  await page.click('vaultGroupsSave');
  const second = portMessages(page, 'setAgentGroups')[1];
  check(second && sameJson(second.args.groups, [{ id: homeId, agents: true }]), 'and a group turned back on, which the service would otherwise keep off');
  check(plain(await page.service.agentGroups()).groups.every((group) => group.agents), 'every group is open to agents again');
}

async function checkTurnsOnCountsTheVault() {
  console.log('\n--- the page: "Importing turns on" counts what the vault already holds ---');
  const page = makeIoPage();
  await page.open();
  await page.service.setup(PIN);
  await page.service.saveLogin('https://held.example.com', { username: 'held', password: 'pw-held' });
  // A vault whose login agents may use, with Auto-Login never turned on by
  // FSB: as after an import with its login groups off, later turned on in
  // the Groups dialog.
  await page.store.updateMeta((meta) => Object.assign(meta, { autoEnabled: {} }));
  await page.chrome.storage.local.set({ enableLogin: false, enableSavedPayments: false });
  await page.vaultPage.refresh();
  await page.idle();
  await pickImportFile(page, 'vaultImportBtn', fakeFile('passwords.kdbx', fixture(PASSWORD.file)));
  await page.type('vaultImportPassword', PASSWORD.password);
  await openImport(page);
  const rows = groupRows(page, 'vaultImportGroups');
  for (const row of rows) {
    if (row.name !== 'Cards' && row.box.checked) await page.click(row.box);
  }
  check(rows.every((row) => row.box.checked === (row.name === 'Cards')), 'every group of the file but Cards is turned off');
  check(page.visible('vaultImportTurnsOn') && page.text('vaultImportTurnsOn') === 'Importing turns on Auto-Login and Saved Payment Methods.',
    'the line still names Auto-Login, for the login the vault holds: ' + page.text('vaultImportTurnsOn'));
  await page.click('vaultImportSubmit');
  await waitFor(page, () => !page.visible('vaultImportModal'), 'the import');
  check(page.el('enableLogin').checked && page.chrome.storage.local.data.get('enableLogin') === true,
    'and the import does turn Auto-Login on, as the line said');
}

// ---- Run ----------------------------------------------------------------------

(async () => {
  checkWiring();
  await checkAdoption();
  await checkMerge();
  await checkAgentGroups();
  await checkImportRefusals();
  await checkExport();
  await checkSenders();
  const page = await checkPageImport();
  await checkPageExport(page);
  await checkPageExportGuards();
  await checkPickerCascade();
  await checkTurnsOnCountsTheVault();
  console.log(`\nvault-io: ${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
