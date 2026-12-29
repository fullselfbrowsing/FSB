#!/usr/bin/env node
/**
 * Checks that KeePassXC reads the KDBX files the FSB vault writes, and that
 * the vault reads the files KeePassXC writes. It drives keepassxc-cli; CI's
 * kdbx-interop job runs it against the Ubuntu package's keepassxc-cli and
 * against KeePassXC 2.8.0 from its pinned AppImage.
 *
 * The vault's code runs in the service-worker-shaped context from
 * tests/helpers/vault-sw-context.js, with the vendored libraries. For each
 * keepassxc-cli:
 *   1. FSB to KeePassXC. FsbKdbxEngine and FsbVaultModel write a vault with
 *      a login (one-time code, an extra website, a tab in its notes), a card
 *      in the KeePassXC
 *      layout with billing fields, a note, a deleted login and FSB_*
 *      database custom data. keepassxc-cli opens the vault's own file with
 *      the vault key as its key file, an export with a password, and an
 *      export with a password and a .keyx file. It lists them, shows every
 *      field (-s), computes the one-time code (-t), and its XML export of
 *      each export shows the secrets protected, FSB_Match kept, and no
 *      deletion records or FSB_* database custom data.
 *   2. Merge. The vault adopts a KeePassXC-made database, edits a login,
 *      deletes an entry and adds a login; keepassxc-cli merges the export
 *      into the original twice. The edit and the new login arrive once
 *      each, nothing is deleted, and the second merge reports no
 *      conflicting changes for the cards, whose Password is empty (only
 *      for the binned entry, whose previous parent group the KDBX 4.0
 *      export leaves out). The second merge starts and ends within one
 *      wall-clock second, because KeePassXC stamps custom data with the
 *      second it reads it and compares the stamps.
 *   3. A database whose groups lack EnableSearching, EnableAutoType, IconID
 *      and UsageCount, and whose metadata lacks the history settings (as
 *      some apps write it), opens in KeePassXC once the vault has adopted
 *      and exported it.
 *   4. KeePassXC to FSB. The KeePassXC fixtures are made again from
 *      tests/fixtures/kdbx/keepassxc/source.xml with this keepassxc-cli (the
 *      commands in tests/helpers/kdbx-fixtures.js, listed in the fixtures'
 *      README) and must read as the committed copies do; and an FSB export
 *      that keepassxc-cli has edited, and so saved with its own writer,
 *      opens with FSB's entries and custom data intact.
 *   5. KeePassXC's own key settings. A database keepassxc-cli makes with
 *      its one-second benchmark (db-create -t 1000) opens within FSB's
 *      limits, and a wrong password is vault_import_bad_key. The 2.8.0 CLI
 *      benchmarks AES-KDF and cannot make an Argon2 database, so Argon2d
 *      and Argon2id files with the defaults KeePassXC's app starts from
 *      (KEEPASSXC_ARGON2_DEFAULTS) are written here, saved again by
 *      keepassxc-cli with its own writer, and checked the same way.
 *   6. The Vault page's export. The vault service itself (vault-service.js
 *      over the test fakes) saves a login and a card, then exports with the
 *      PIN and a password the Vault page suggests (vault-io-page.js), with
 *      and without a .keyx, as the page asks it to. keepassxc-cli opens the
 *      files it hands back:
 *        keepassxc-cli ls -q -R -f FSB-vault.kdbx            (password on stdin)
 *        keepassxc-cli show -q -s -a UserName -a Password -a URL \
 *          FSB-vault.kdbx "FSB/Service login"
 *        keepassxc-cli show -q -s -a otp FSB-vault.kdbx "FSB/Service login"
 *        keepassxc-cli show -q -s -a CardNumber -a CVV -a Expiry \
 *          FSB-vault.kdbx "FSB/Service Visa"
 *        keepassxc-cli ls -q -k FSB-vault.keyx FSB-vault-keyed.kdbx
 *      and the keyed file does not open with the password alone.
 * The committed KeePassXC fixtures are opened too.
 *
 * Usage:
 *   node scripts/kdbx-interop-check.mjs [--cli <keepassxc-cli> [--expect-version <x.y.z>]]...
 *   node scripts/kdbx-interop-check.mjs --write-fixtures [--cli <keepassxc-cli>]
 * Without --cli it uses $KEEPASSXC_CLI, else keepassxc-cli on PATH. Each
 * --cli names one executable; wrap an extracted AppImage's "AppRun cli" in
 * a script. --expect-version fails the run unless the CLI before it
 * reports that version, so a wrapper that falls through to another
 * keepassxc-cli is caught. --write-fixtures remakes the committed KeePassXC
 * fixtures with the first CLI and checks them. Exits 1 when a check fails
 * or a CLI does not run.
 */

import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const require = createRequire(import.meta.url);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const {
  createServiceWorkerContext,
  loadVaultLibs,
  loadVaultModules,
} = require('../tests/helpers/vault-sw-context.js');
const { createFakeChrome, createFakeIndexedDb } = require('../tests/helpers/vault-fakes.js');
const fixtures = require('../tests/helpers/kdbx-fixtures.js');
const totp = require('../extension/vault/totp.js');

const EXPORT_PASSWORD = 'interop export passphrase';
const EXPORT_ITERATIONS = 2;
const OTP_SECRET = 'JBSWY3DPEHPK3PXP';

// The Argon2 settings KeePassXC 2.8.0's app starts a new database from
// (src/crypto/kdf/Argon2Kdf.h: 64 MiB, 4 lanes, 10 rounds, version 0x13);
// it then benchmarks the rounds to one second.
const KEEPASSXC_ARGON2_DEFAULTS = Object.freeze({ memoryKiB: 64 * 1024, parallelism: 4, iterations: 10 });
const KEY_SETTINGS_PASSWORD = 'keepassxc key settings';

const LOGIN = Object.freeze({
  title: 'Example login',
  url: 'https://login.example.com/signin',
  username: 'fsb-user@example.com',
  password: 'fsb-interop-password',
  otp: OTP_SECRET,
  // A tab, which kdbxweb's own XML reader used to delete.
  notes: 'interop\tnotes',
  extraUrl: 'https://alt.example.com',
});
const CARD = Object.freeze({
  nickname: 'Interop Visa',
  cardNumber: '4242 4242 4242 4242',
  cardholderName: 'Ivy Interop',
  expiryMonth: '4',
  expiryYear: '2031',
  cvv: '987',
  pin: '2468',
  billingName: 'Ivy Interop',
  addressLine1: '2 Side Street',
  addressLine2: 'Unit 3',
  city: 'Shelbyville',
  stateRegion: 'OR',
  postalCode: '97001',
  country: 'US',
});
const CARD_FIELDS_SHOWN = Object.freeze([
  ['CardNumber', '4242424242424242'],
  ['CardHolderName', CARD.cardholderName],
  ['Expiry', '04/2031'],
  ['CVV', CARD.cvv],
  ['PIN', CARD.pin],
  ['CardType', 'Visa'],
  ['BillingName', CARD.billingName],
  ['BillingAddressLine1', CARD.addressLine1],
  ['BillingAddressLine2', CARD.addressLine2],
  ['BillingCity', CARD.city],
  ['BillingState', CARD.stateRegion],
  ['BillingPostalCode', CARD.postalCode],
  ['BillingCountry', CARD.country],
]);

// A database as some apps write it: no EnableSearching, EnableAutoType,
// IconID or Times in its groups, and no history settings in its metadata.
const SPARSE_XML = `<?xml version="1.0" encoding="UTF-8"?>
<KeePassFile>
\t<Meta><Generator>sparse</Generator></Meta>
\t<Root>
\t\t<Group>
\t\t\t<UUID>ISswf5uxTCe8F0+YSRojcA==</UUID>
\t\t\t<Name>Sparse</Name>
\t\t\t<Group>
\t\t\t\t<UUID>ASswf5uxTCe8F0+YSRojcA==</UUID>
\t\t\t\t<Name>Inner</Name>
\t\t\t\t<Entry>
\t\t\t\t\t<UUID>TOdREQ1cTUKRt9dEwB97yQ==</UUID>
\t\t\t\t\t<String><Key>Title</Key><Value>Sparse login</Value></String>
\t\t\t\t\t<String><Key>UserName</Key><Value>sparse</Value></String>
\t\t\t\t\t<String><Key>URL</Key><Value>https://sparse.example.com</Value></String>
\t\t\t\t</Entry>
\t\t\t</Group>
\t\t</Group>
\t</Root>
</KeePassFile>
`;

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

function parseArgs(argv) {
  const clis = [];
  let writeFixtures = false;
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === '--cli' && argv[i + 1]) {
      clis.push({ path: argv[i + 1], expectVersion: null });
      i += 1;
    } else if (argv[i] === '--expect-version' && argv[i + 1] && clis.length > 0) {
      clis[clis.length - 1].expectVersion = argv[i + 1];
      i += 1;
    } else if (argv[i] === '--write-fixtures') {
      writeFixtures = true;
    } else {
      throw new Error(`unknown or incomplete argument ${argv[i]}`);
    }
  }
  if (clis.length === 0) clis.push({ path: process.env.KEEPASSXC_CLI || 'keepassxc-cli', expectVersion: null });
  return { clis, writeFixtures };
}

// keepassxc-cli --version prints "keepassxc-cli 2.8.0" (or the bare
// number); the version must appear as a whole word.
function reportsVersion(output, version) {
  const escaped = version.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`(^|\\s)${escaped}(\\s|$)`).test(output.trim());
}

function quote(arg) {
  return /^[\w@%+=:,./-]+$/.test(arg) ? arg : `'${arg.replace(/'/g, `'\\''`)}'`;
}

function runCli(cli, args, { input = [], cwd } = {}) {
  const result = spawnSync(cli, args, {
    cwd,
    input: input.length ? `${input.join('\n')}\n` : '',
    encoding: 'utf8',
    timeout: 120000,
  });
  return {
    status: result.status,
    stdout: result.stdout || '',
    stderr: result.stderr || '',
    error: result.error,
    shown: `keepassxc-cli ${args.map(quote).join(' ')}`,
  };
}

// Runs `run` (a keepassxc-cli call) so that it starts and ends in the same
// wall-clock second: it waits until just after a second begins, and runs
// again if the call still crossed into the next one. A call that fails is
// returned at once.
async function runWithinOneSecond(run, attempts = 3) {
  let result;
  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    await new Promise((resolve) => setTimeout(resolve, 1000 - (Date.now() % 1000) + 20));
    const second = Math.floor(Date.now() / 1000);
    result = run();
    const withinOneSecond = Math.floor(Date.now() / 1000) === second;
    if (withinOneSecond || result.status !== 0) {
      return { result, withinOneSecond, attempts: attempt };
    }
  }
  return { result, withinOneSecond: false, attempts };
}

function bytesOf(arrayBuffer) {
  return Buffer.from(new Uint8Array(arrayBuffer));
}

function kdbxVersion(file) {
  const head = fs.readFileSync(file).subarray(0, 12);
  return `${head.readUInt16LE(10)}.${head.readUInt16LE(8)}`;
}

function listed(result) {
  return result.stdout.split('\n').map((line) => line.trim()).filter(Boolean);
}

function makeVaultContext() {
  const context = loadVaultModules(loadVaultLibs(createServiceWorkerContext()));
  return { context, engine: context.FsbKdbxEngine, model: context.FsbVaultModel, kdbxweb: context.kdbxweb };
}

// Runs the fixture commands with this CLI in dir; returns the files' paths.
function makeKeepassxcFixtures(cli, dir) {
  fs.mkdirSync(dir, { recursive: true });
  fs.copyFileSync(fixtures.fixturePath('keepassxc/source.xml'), path.join(dir, 'source.xml'));
  fs.writeFileSync(path.join(dir, fixtures.ATTACHMENT_NAME), fixtures.ATTACHMENT_TEXT);
  let ok = true;
  for (const step of fixtures.keepassxcFixtureSteps()) {
    const result = runCli(cli, step.args, { input: step.input, cwd: dir });
    if (result.status !== 0) {
      ok = false;
      console.error(`    ${result.shown} failed: ${result.stderr.trim() || result.error}`);
    }
  }
  return {
    ok,
    password: path.join(dir, 'keepassxc-password.kdbx'),
    keyFileDb: path.join(dir, 'keepassxc-keyfile.kdbx'),
    keyFile: path.join(dir, 'keepassxc-keyfile.keyx'),
  };
}

async function openWithEngine(vault, file, password, keyFile) {
  return vault.engine.openFile(fs.readFileSync(file), {
    password,
    keyFile: keyFile ? fs.readFileSync(keyFile) : null,
  });
}

async function checkFixtureFiles(vault, files, label) {
  const passwordDb = await openWithEngine(vault, files.password, fixtures.KEEPASSXC_FIXTURES.password.password);
  // Each KeePassXC build picks its own KDF for a new database (2.8.0's CLI
  // picks AES-KDF). Moving an entry to the Recycle Bin records its previous
  // group, a KDBX 4.1 field, so every build writes 4.1 here.
  check(passwordDb.info.version === '4.1',
    `${label}: the password database is KDBX ${passwordDb.info.version} with ${passwordDb.info.kdf.name} and opens in FSB`);
  fixtures.checkKeepassxcPasswordDb(vault, passwordDb.db, check, label);
  const keyFileDb = await openWithEngine(vault, files.keyFileDb, fixtures.KEEPASSXC_FIXTURES.keyFile.password, files.keyFile);
  check(keyFileDb.info.version.startsWith('3.') || keyFileDb.info.version.startsWith('4.'),
    `${label}: the password and key file database (KDBX ${keyFileDb.info.version}) opens in FSB`);
  fixtures.checkKeepassxcKeyFileDb(vault, keyFileDb.db, check, label);
  return passwordDb.db;
}

// A vault with one of everything FSB writes, saved as its own file.
async function buildVault(vault) {
  const { engine, model } = vault;
  const vaultKey = crypto.randomBytes(32);
  const db = engine.createInternal(vaultKey);
  const group = model.saveGroup(db);
  const login = model.createLogin(db, group, LOGIN);
  login.fields.set('KP2A_URL', LOGIN.extraUrl);
  model.createCard(db, group, CARD);
  const note = db.createEntry(group);
  note.fields.set('Title', 'Interop note');
  note.fields.set('Notes', 'just a note');
  const doomed = model.createLogin(db, group, { title: 'Deleted login', url: 'https://deleted.example.com', username: 'gone', password: 'gone' });
  db.move(doomed, null);
  db.meta.customData.set('FSB_InteropMarker', { value: '1' });
  const internal = await engine.saveInternal(db);
  await engine.verifyInternal(internal, vaultKey, db);
  return { db, vaultKey, internal, loginId: engine.idOf(login), deletedId: engine.idOf(doomed) };
}

async function codeWindow() {
  const now = Date.now();
  const settings = totp.readSettings({ otp: `otpauth://totp/x?secret=${OTP_SECRET}` });
  return Promise.all([now - 30000, now, now + 30000].map((time) => totp.generate(settings, { time })));
}

async function checkFilesShow(cli, file, auth, label) {
  const ls = runCli(cli, ['ls', '-q', '-R', '-f', ...auth.args, file], auth);
  const entries = listed(ls);
  check(ls.status === 0 && entries.includes('FSB/Example login') && entries.includes('FSB/Interop Visa')
      && entries.includes('FSB/Interop note') && !entries.some((line) => line.includes('Deleted login') && !line.startsWith('Recycle Bin')),
    `${label}: keepassxc-cli lists the login, card and note in the FSB group${ls.status ? ` (${ls.stderr.trim()})` : ''}`);

  const login = runCli(cli, ['show', '-q', '-s', ...auth.args, '-a', 'UserName', '-a', 'Password', '-a', 'URL',
    '-a', 'KP2A_URL', '-a', 'Notes', file, 'FSB/Example login'], auth);
  check(login.status === 0
      && login.stdout === [LOGIN.username, LOGIN.password, 'https://login.example.com', LOGIN.extraUrl, LOGIN.notes].join('\n') + '\n',
    `${label}: UserName, Password, URL, KP2A_URL and Notes read back`);

  const otp = runCli(cli, ['show', '-q', '-s', ...auth.args, '-a', 'otp', file, 'FSB/Example login'], auth);
  check(otp.status === 0 && otp.stdout.trim().startsWith('otpauth://totp/') && otp.stdout.includes(`secret=${OTP_SECRET}`),
    `${label}: the otp attribute holds the otpauth URI (${otp.stdout.trim().replace(/secret=[^&]+/, 'secret=...')})`);
  const window = await codeWindow();
  const code = runCli(cli, ['show', '-q', '-t', ...auth.args, file, 'FSB/Example login'], auth);
  check(code.status === 0 && window.includes(code.stdout.trim()),
    `${label}: keepassxc-cli computes the code FSB computes (${code.stdout.trim()})`);

  const card = runCli(cli, ['show', '-q', '-s', ...auth.args,
    ...CARD_FIELDS_SHOWN.flatMap(([name]) => ['-a', name]), file, 'FSB/Interop Visa'], auth);
  check(card.status === 0 && card.stdout === CARD_FIELDS_SHOWN.map(([, value]) => value).join('\n') + '\n',
    `${label}: every card field reads back${card.status ? ` (${card.stderr.trim()})` : ''}`);
}

function checkExportXml(cli, file, auth, label) {
  const xml = runCli(cli, ['export', '-q', '-f', 'xml', ...auth.args, file], auth);
  const text = xml.stdout;
  check(xml.status === 0 && /<DeletedObjects\s*\/>|<DeletedObjects>\s*<\/DeletedObjects>/.test(text) && !text.includes('<DeletedObject>'),
    `${label}: the export holds no deletion records`);
  const meta = (text.match(/<Meta>[\s\S]*?<\/Meta>/) || [''])[0];
  check(xml.status === 0 && !meta.includes('FSB_'), `${label}: the export holds no FSB_* database custom data`);
  check(/<Key>FSB_Match<\/Key>\s*<Value>exact<\/Value>/.test(text), `${label}: the login keeps FSB_Match=exact`);
  check(/<Key>KPEX_LayoutType<\/Key>\s*<Value>CreditCard<\/Value>/.test(text), `${label}: the card keeps KPEX_LayoutType=CreditCard`);
  for (const name of ['Password', 'otp', 'CardNumber', 'CVV', 'PIN']) {
    const pattern = new RegExp(`<Key>${name}</Key>\\s*<Value ProtectInMemory="True">`);
    check(pattern.test(text), `${label}: ${name} is stored protected`);
  }
}

async function checkFsbToKeepassxc(cli, vault, dir) {
  console.log('\n--- FSB writes, KeePassXC reads ---');
  const built = await buildVault(vault);
  const internalFile = path.join(dir, 'internal.kdbx');
  const vaultKeyFile = path.join(dir, 'internal.key');
  fs.writeFileSync(internalFile, bytesOf(built.internal));
  fs.writeFileSync(vaultKeyFile, built.vaultKey);
  const internalAuth = { args: ['--no-password', '-k', vaultKeyFile] };
  const info = runCli(cli, ['db-info', '-q', ...internalAuth.args, internalFile], internalAuth);
  check(info.status === 0 && /^KDF: AES/m.test(info.stdout) && kdbxVersion(internalFile) === '4.0',
    `the vault's own file is KDBX ${kdbxVersion(internalFile)}, ${(info.stdout.match(/^KDF: .*$/m) || [info.stderr.trim()])[0]}`);
  await checkFilesShow(cli, internalFile, internalAuth, 'own file');

  const exported = await vault.engine.exportCopy(built.internal, built.vaultKey, { password: EXPORT_PASSWORD, iterations: EXPORT_ITERATIONS });
  const exportFile = path.join(dir, 'export.kdbx');
  fs.writeFileSync(exportFile, bytesOf(exported.bytes));
  const passwordAuth = { args: [], input: [EXPORT_PASSWORD] };
  const exportInfo = runCli(cli, ['db-info', '-q', exportFile], passwordAuth);
  check(exportInfo.status === 0 && /^KDF: Argon2d/m.test(exportInfo.stdout) && kdbxVersion(exportFile) === '4.0',
    `the export is KDBX ${kdbxVersion(exportFile)}, ${(exportInfo.stdout.match(/^KDF: .*$/m) || [exportInfo.stderr.trim()])[0]}`);
  await checkFilesShow(cli, exportFile, passwordAuth, 'export');
  checkExportXml(cli, exportFile, passwordAuth, 'export');

  const keyFileBytes = await vault.engine.createKeyFile();
  const keyFile = path.join(dir, 'export.keyx');
  fs.writeFileSync(keyFile, bytesOf(keyFileBytes));
  const withKey = await vault.engine.exportCopy(built.internal, built.vaultKey, {
    password: EXPORT_PASSWORD, keyFile: keyFileBytes, iterations: EXPORT_ITERATIONS,
  });
  const keyedFile = path.join(dir, 'export-keyed.kdbx');
  fs.writeFileSync(keyedFile, bytesOf(withKey.bytes));
  const keyedAuth = { args: ['-k', keyFile], input: [EXPORT_PASSWORD] };
  await checkFilesShow(cli, keyedFile, keyedAuth, 'export with .keyx');
  const noKey = runCli(cli, ['ls', '-q', keyedFile], passwordAuth);
  check(noKey.status !== 0, 'the .keyx export does not open with the password alone');
  return { exportFile };
}

async function checkMerge(cli, vault, made, dir) {
  console.log('\n--- KeePassXC merges an FSB export into the database it came from ---');
  const { engine, model } = vault;
  const password = fixtures.KEEPASSXC_FIXTURES.password.password;
  const target = path.join(dir, 'merge-target.kdbx');
  fs.copyFileSync(made.password, target);
  const auth = { args: [], input: [password] };
  const before = listed(runCli(cli, ['ls', '-q', '-R', '-f', target], auth));

  const { db } = await openWithEngine(vault, made.password, password);
  const vaultKey = crypto.randomBytes(32);
  engine.useVaultKey(db, vaultKey);
  const example = engine.findEntry(db, fixtures.KEEPASSXC_PASSWORD_EXPECTED.example.id);
  const keepassxcTime = example.times.lastModTime.getTime();
  engine.pushHistory(db, example);
  model.applyLogin(example, { password: 'changed in FSB' });
  // KDBX keeps whole seconds, and the fixture was made moments ago; make
  // the edit plainly the newer one.
  example.times.lastModTime = new Date(Math.max(Date.now(), keepassxcTime + 2000));
  const wifi = model.listEntries(db).find((view) => model.fieldText(view.fields, 'Title') === 'Wi-Fi');
  db.move(wifi.entry, null);
  model.createLogin(db, null, { title: 'Saved by FSB', url: 'https://fsb.example.com', username: 'new', password: 'new' });
  const internal = await engine.saveInternal(db);
  const exported = await engine.exportCopy(internal, vaultKey, { password, iterations: EXPORT_ITERATIONS });
  const source = path.join(dir, 'merge-source.kdbx');
  fs.writeFileSync(source, bytesOf(exported.bytes));

  const merge = () => runCli(cli, ['merge', '-s', target, source], auth);
  const first = merge();
  check(first.status === 0, `merge 1 runs${first.status ? ` (${first.stderr.trim()})` : ''}`);
  // KeePassXC stamps an entry's custom data with the second it reads the
  // entry (CustomData::set adds a _LAST_MODIFIED item), and Entry::equals
  // compares that stamp. When the clock turns a second between reading the
  // target and reading the source, every entry with custom data, and each
  // history copy of one, is reported as conflicting though nothing
  // changed. So the second merge runs within one wall-clock second.
  const { result: merged, withinOneSecond, attempts } = await runWithinOneSecond(merge);
  check(merged.status === 0, `merge 2 runs${merged.status ? ` (${merged.stderr.trim()})` : ''}`);
  if (merged.status === 0) {
    check(withinOneSecond, `merge 2 runs within one wall-clock second${withinOneSecond ? '' : ` (it crossed a second all ${attempts} times)`}`);
  }
  // KeePassXC always protects Password. An export with a plain one (a
  // card's empty Password, as kdbxweb reads it back) drew this warning
  // for every card on each later merge, though nothing changed. The
  // entry this database keeps in its Recycle Bin is still reported: its
  // previous parent group is KDBX 4.1 data, which the 4.0 export leaves
  // out.
  const conflicts = (merged.stdout + merged.stderr).split('\n').filter((line) => /conflicting changes/i.test(line));
  const unexpected = conflicts.filter((line) => !line.includes('Entry of Old login['));
  check(unexpected.length === 0, `merging the same export again reports no conflicting changes but for the binned entry${unexpected.length ? ` (${unexpected.join('; ')})` : ''}`);
  const after = listed(runCli(cli, ['ls', '-q', '-R', '-f', target], auth));
  const entries = (lines) => lines.filter((line) => !line.endsWith('/'));
  const missing = entries(before).filter((line) => !after.includes(line));
  check(missing.length === 0, `nothing is deleted, the entry FSB deleted included${missing.length ? ` (missing ${missing.join(', ')})` : ''}`);
  check(after.filter((line) => line === 'FSB/Saved by FSB').length === 1, 'the login FSB added arrives once');
  check(entries(after).length === entries(before).length + 1, `no entry is duplicated (${entries(before).length} then ${entries(after).length})`);
  const shown = runCli(cli, ['show', '-q', '-s', '-a', 'Password', target, 'Web/Example'], auth);
  check(shown.status === 0 && shown.stdout.trim() === 'changed in FSB', 'the newer password from FSB wins');
}

async function checkSparseDatabase(cli, vault, dir) {
  console.log('\n--- a sparse database, adopted and exported, opens in KeePassXC ---');
  const { engine, kdbxweb } = vault;
  const db = await kdbxweb.Kdbx.loadXml(SPARSE_XML, new kdbxweb.Credentials(kdbxweb.ProtectedValue.fromString('sparse')));
  const inner = db.getDefaultGroup().groups[0];
  check(inner.enableSearching === undefined && inner.icon === undefined && db.meta.historyMaxItems === undefined,
    'kdbxweb leaves EnableSearching, IconID and HistoryMaxItems unset for this database');
  const vaultKey = crypto.randomBytes(32);
  engine.useVaultKey(db, vaultKey);
  const internal = await engine.saveInternal(db);
  const exported = await engine.exportCopy(internal, vaultKey, { password: EXPORT_PASSWORD, iterations: EXPORT_ITERATIONS });
  const file = path.join(dir, 'sparse-export.kdbx');
  fs.writeFileSync(file, bytesOf(exported.bytes));
  const ls = runCli(cli, ['ls', '-q', '-R', '-f', file], { input: [EXPORT_PASSWORD] });
  check(ls.status === 0 && listed(ls).includes('Inner/Sparse login'),
    `keepassxc-cli opens the export${ls.status ? ` (${ls.stderr.trim()})` : ''}`);

  // The same database saved without FSB's fixes, for the record.
  const raw = await kdbxweb.Kdbx.loadXml(SPARSE_XML, new kdbxweb.Credentials(kdbxweb.ProtectedValue.fromString(EXPORT_PASSWORD)));
  raw.setKdf(kdbxweb.Consts.KdfId.Aes);
  const rawFile = path.join(dir, 'sparse-unfixed.kdbx');
  fs.writeFileSync(rawFile, bytesOf(await raw.save()));
  const rawLs = runCli(cli, ['ls', '-R', rawFile], { input: [EXPORT_PASSWORD] });
  console.log(`  note: saved without those fixes, keepassxc-cli says: ${(rawLs.stderr || rawLs.stdout).trim().split('\n').pop()}`);
}

async function checkKeepassxcToFsb(cli, vault, dir, exportFile) {
  console.log('\n--- KeePassXC writes, FSB reads ---');
  const made = makeKeepassxcFixtures(cli, path.join(dir, 'fixtures'));
  check(made.ok, 'keepassxc-cli makes the fixtures from source.xml');
  if (made.ok) await checkFixtureFiles(vault, made, 'made now');

  const edited = path.join(dir, 'export-edited.kdbx');
  fs.copyFileSync(exportFile, edited);
  const add = runCli(cli, ['add', '-q', '-u', 'kx', '--url', 'https://kx.example.com', '-p', edited, 'FSB/Added in KeePassXC'],
    { input: [EXPORT_PASSWORD, 'added-in-keepassxc'] });
  check(add.status === 0, 'keepassxc-cli adds an entry to an FSB export and saves it');
  const { db, info } = await openWithEngine(vault, edited, EXPORT_PASSWORD);
  const logins = vault.model.listLoginMetadata(db);
  const added = logins.find((login) => login.title === 'Added in KeePassXC');
  const original = vault.model.logins(db).find((view) => vault.model.fieldText(view.fields, 'Title') === LOGIN.title);
  check(info.kdf.name === 'argon2d' && !!added && added.domain === 'kx.example.com',
    `FSB opens the KeePassXC-saved export (KDBX ${info.version}, ${info.kdf.name}) with the new entry`);
  check(!!original && vault.model.loginSecrets(original).password === LOGIN.password
      && vault.model.fieldText(original.fields, 'KP2A_URL') === LOGIN.extraUrl
      && original.customData && original.customData.get('FSB_Match') && original.customData.get('FSB_Match').value === 'exact',
    'FSB\'s login keeps its password, extra website and FSB_Match through KeePassXC');
  const card = vault.model.listCardMetadata(db)[0];
  check(!!card && card.last4 === '4242' && card.expiryMonth === '04' && card.expiryYearLast2 === '31',
    'the card is still a card after KeePassXC saved the file');
  return made;
}

async function errorOf(promise) {
  try {
    await promise;
    return null;
  } catch (error) {
    return error;
  }
}

// An Argon2 database with KeePassXC's starting settings, written here.
async function keepassxcArgon2Database(vault, name) {
  const { engine, kdbxweb } = vault;
  engine.ensureArgon2();
  const db = kdbxweb.Kdbx.create(new kdbxweb.Credentials(kdbxweb.ProtectedValue.fromString(KEY_SETTINGS_PASSWORD)), `${name} defaults`);
  db.setVersion(4);
  db.setKdf(name === 'argon2id' ? kdbxweb.Consts.KdfId.Argon2id : kdbxweb.Consts.KdfId.Argon2d);
  const ValueType = kdbxweb.VarDictionary.ValueType;
  const params = db.header.kdfParameters;
  params.set('M', ValueType.UInt64, kdbxweb.Int64.from(KEEPASSXC_ARGON2_DEFAULTS.memoryKiB * 1024));
  params.set('I', ValueType.UInt64, kdbxweb.Int64.from(KEEPASSXC_ARGON2_DEFAULTS.iterations));
  params.set('P', ValueType.UInt32, KEEPASSXC_ARGON2_DEFAULTS.parallelism);
  params.set('V', ValueType.UInt32, 0x13);
  return bytesOf(await engine.save(db));
}

// FSB opens file with KEY_SETTINGS_PASSWORD and finds the login titled
// title in it; a wrong password is vault_import_bad_key.
async function checkOpensInFsb(vault, file, title, label) {
  const started = Date.now();
  let opened = null;
  const error = await errorOf((async () => { opened = await openWithEngine(vault, file, KEY_SETTINGS_PASSWORD); })());
  const ms = Date.now() - started;
  check(!error && vault.model.listLoginMetadata(opened.db).some((login) => login.title === title),
    `${label} opens in FSB${opened ? ` (KDBX ${opened.info.version}, ${opened.info.kdf.name}, ${ms} ms)` : ` (${error && (error.code || error.message)})`}`);
  const wrong = await errorOf(openWithEngine(vault, file, 'not the password'));
  check(!!wrong && wrong.code === 'vault_import_bad_key', `${label}: a wrong password is ${wrong ? wrong.code : 'accepted'}`);
}

async function checkKeepassxcKeySettings(cli, vault, dir) {
  console.log('\n--- KeePassXC\'s own key settings open in FSB ---');
  const benchmarked = path.join(dir, 'benchmarked.kdbx');
  const auth = { input: [KEY_SETTINGS_PASSWORD] };
  const created = runCli(cli, ['db-create', '-q', '-p', '-t', '1000', benchmarked], { input: [KEY_SETTINGS_PASSWORD, KEY_SETTINGS_PASSWORD] });
  const added = runCli(cli, ['add', '-q', '-u', 'bench', '--url', 'https://bench.example.com', '-p', benchmarked, 'Benchmarked'],
    { input: [KEY_SETTINGS_PASSWORD, 'bench-password'] });
  const info = runCli(cli, ['db-info', '-q', benchmarked], auth);
  const kdf = (info.stdout.match(/^KDF: .*$/m) || [info.stderr.trim()])[0];
  check(created.status === 0 && added.status === 0 && info.status === 0,
    `keepassxc-cli makes a database with its one-second benchmark (${kdf})${created.status ? ` (${created.stderr.trim()})` : ''}`);
  await checkOpensInFsb(vault, benchmarked, 'Benchmarked', 'the benchmarked database');

  for (const name of ['argon2d', 'argon2id']) {
    const file = path.join(dir, `${name}-keepassxc-defaults.kdbx`);
    fs.writeFileSync(file, await keepassxcArgon2Database(vault, name));
    const title = `Added to ${name}`;
    const resaved = runCli(cli, ['add', '-q', '-u', name, '--url', `https://${name}.example.com`, '-p', file, title],
      { input: [KEY_SETTINGS_PASSWORD, `${name}-password`] });
    const shown = runCli(cli, ['db-info', '-q', file], auth);
    const want = `KDF: Argon2${name === 'argon2d' ? 'd' : 'id'} (${KEEPASSXC_ARGON2_DEFAULTS.iterations} rounds, ${KEEPASSXC_ARGON2_DEFAULTS.memoryKiB} KB)`;
    check(resaved.status === 0 && shown.status === 0 && shown.stdout.split('\n').includes(want),
      `keepassxc-cli saves a database with KeePassXC's ${name} defaults again (${(shown.stdout.match(/^KDF: .*$/m) || [shown.stderr.trim()])[0]})`);
    await checkOpensInFsb(vault, file, title, `a database with KeePassXC's ${name} defaults`);
  }
}

// The export the Vault page asks the vault service for, read by KeePassXC.
async function checkServiceExport(cli, vault, dir) {
  console.log("\n--- the Vault page's export, read by KeePassXC ---");
  const { context, engine } = vault;
  const pin = '135790';
  const chrome = createFakeChrome({});
  chrome.runtime.id = 'fsb-interop';
  const storeApi = context.FsbVaultStore;
  const service = context.FsbVaultService.createVaultService({
    store: storeApi.createStore(storeApi.createIndexedDbBackend({ indexedDB: createFakeIndexedDb() })),
    chrome,
    kdf: { memKiB: 64, iterations: 2 },
    listenForAlarms: false,
    legacySummary: async () => null,
    exportIterations: EXPORT_ITERATIONS,
  });
  await service.setup(pin);
  const login = { title: 'Service login', username: 'svc@example.com', password: 'fsb-service-password', otp: OTP_SECRET };
  await service.saveLogin('https://service.example.com/signin', login);
  await service.saveCard({ nickname: 'Service Visa', cardNumber: '4242424242424242', expiryMonth: '05', expiryYear: '2032', cvv: '135', cardholderName: 'Sam Service' });

  // The password the Vault page suggests: 24 symbols of Crockford base32.
  const pageContext = createServiceWorkerContext({ allowWasm: false });
  const ioFile = path.join(ROOT, 'extension', 'vault', 'vault-io-page.js');
  vm.runInContext(fs.readFileSync(ioFile, 'utf8'), pageContext, { filename: ioFile });
  const passphrase = pageContext.fsbVaultIo.generatePassphrase();
  check(/^[0-9A-HJKMNP-TV-Z]{4}(-[0-9A-HJKMNP-TV-Z]{4}){5}$/.test(passphrase), 'the Vault page suggests a 120-bit password');

  const plainResult = JSON.parse(JSON.stringify(await service.exportVault({ pin, password: passphrase })));
  const file = path.join(dir, 'FSB-vault.kdbx');
  fs.writeFileSync(file, Buffer.from(plainResult.file, 'base64'));
  const auth = { args: [], input: [passphrase] };
  const ls = runCli(cli, ['ls', '-q', '-R', '-f', file], auth);
  check(ls.status === 0 && listed(ls).includes('FSB/Service login') && listed(ls).includes('FSB/Service Visa'),
    `${ls.shown}: the export lists the login and the card${ls.status ? ` (${ls.stderr.trim()})` : ''}`);
  const shown = runCli(cli, ['show', '-q', '-s', '-a', 'UserName', '-a', 'Password', '-a', 'URL', file, 'FSB/Service login'], auth);
  check(shown.status === 0 && shown.stdout === [login.username, login.password, 'https://service.example.com'].join('\n') + '\n',
    `${shown.shown}: the login's fields read back`);
  const otp = runCli(cli, ['show', '-q', '-s', '-a', 'otp', file, 'FSB/Service login'], auth);
  check(otp.status === 0 && otp.stdout.includes(`secret=${OTP_SECRET}`), 'its one-time-code key reads back');
  const card = runCli(cli, ['show', '-q', '-s', '-a', 'CardNumber', '-a', 'CVV', '-a', 'Expiry', file, 'FSB/Service Visa'], auth);
  check(card.status === 0 && card.stdout === ['4242424242424242', '135', '05/2032'].join('\n') + '\n', `${card.shown}: the card reads back`);
  check(kdbxVersion(file) === '4.0' && engine.inspectHeader(fs.readFileSync(file)).kdf.name === 'argon2d', 'the export is KDBX 4.0 with Argon2d');

  const keyed = JSON.parse(JSON.stringify(await service.exportVault({ pin, password: passphrase, keyFile: true })));
  const keyedFile = path.join(dir, 'FSB-vault-keyed.kdbx');
  const keyFile = path.join(dir, 'FSB-vault.keyx');
  fs.writeFileSync(keyedFile, Buffer.from(keyed.file, 'base64'));
  fs.writeFileSync(keyFile, Buffer.from(keyed.keyFile, 'base64'));
  const withKey = runCli(cli, ['ls', '-q', '-k', keyFile, keyedFile], auth);
  check(withKey.status === 0 && listed(withKey).includes('FSB/'), `${withKey.shown}: the password and the .keyx open it`);
  const alone = runCli(cli, ['ls', '-q', keyedFile], auth);
  check(alone.status !== 0, 'the password alone does not');
}

async function checkCli({ path: cli, expectVersion }) {
  const version = runCli(cli, ['--version']);
  if (version.error || version.status !== 0) {
    check(false, `${cli} runs (${version.error ? version.error.code : `exit ${version.status}: ${version.stderr.trim()}`})`);
    return;
  }
  console.log(`\n=== ${cli}: ${version.stdout.trim()} ===`);
  if (expectVersion) {
    check(reportsVersion(version.stdout, expectVersion), `${cli} is KeePassXC ${expectVersion} (it says "${version.stdout.trim()}")`);
  }
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fsb-kdbx-interop-'));
  try {
    const vault = makeVaultContext();
    const { exportFile } = await checkFsbToKeepassxc(cli, vault, dir);
    const made = await checkKeepassxcToFsb(cli, vault, dir, exportFile);
    if (made.ok) await checkMerge(cli, vault, made, dir);
    await checkSparseDatabase(cli, vault, dir);
    await checkKeepassxcKeySettings(cli, vault, dir);
    await checkServiceExport(cli, vault, dir);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

async function writeFixtures(cli) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fsb-kdbx-fixtures-'));
  try {
    console.log(`\n=== remaking the KeePassXC fixtures with ${cli} ===`);
    for (const step of fixtures.keepassxcFixtureSteps()) console.log(`  keepassxc-cli ${step.args.map(quote).join(' ')}`);
    const made = makeKeepassxcFixtures(cli, dir);
    check(made.ok, 'keepassxc-cli makes the fixtures');
    if (!made.ok) return;
    for (const [from, to] of [
      [made.password, fixtures.KEEPASSXC_FIXTURES.password.file],
      [made.keyFileDb, fixtures.KEEPASSXC_FIXTURES.keyFile.file],
      [made.keyFile, fixtures.KEEPASSXC_FIXTURES.keyFile.keyFile],
    ]) {
      fs.copyFileSync(from, fixtures.fixturePath(to));
      fs.chmodSync(fixtures.fixturePath(to), 0o644);
      console.log(`  wrote ${path.relative(ROOT, fixtures.fixturePath(to))}`);
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

async function main() {
  const { clis, writeFixtures: write } = parseArgs(process.argv.slice(2));
  if (write) await writeFixtures(clis[0].path);

  console.log('\n=== the committed KeePassXC fixtures open in FSB ===');
  await checkFixtureFiles(makeVaultContext(), {
    password: fixtures.fixturePath(fixtures.KEEPASSXC_FIXTURES.password.file),
    keyFileDb: fixtures.fixturePath(fixtures.KEEPASSXC_FIXTURES.keyFile.file),
    keyFile: fixtures.fixturePath(fixtures.KEEPASSXC_FIXTURES.keyFile.keyFile),
  }, 'committed');

  for (const cli of clis) await checkCli(cli);

  console.log(`\nkdbx-interop-check: ${passed} passed, ${failed} failed`);
  process.exit(failed > 0 ? 1 : 0);
}

main().catch((error) => {
  console.error('kdbx-interop-check: crashed:', error && error.stack ? error.stack : error);
  process.exit(1);
});
