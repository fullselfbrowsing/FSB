'use strict';

// The KDBX fixtures in tests/fixtures/kdbx (see its README), their
// credentials, and what the FSB vault reads in the KeePassXC-made ones.
// Shared by tests/vault-kdbx-model.test.js and scripts/kdbx-interop-check.mjs,
// which also regenerates the KeePassXC-made files with keepassxc-cli and
// expects the same from them.

const path = require('path');

const FIXTURE_DIR = path.join(__dirname, '..', 'fixtures', 'kdbx');

// kdbxweb's own test files (MIT; kdbxweb/LICENSE).
const KDBXWEB_FIXTURES = Object.freeze([
  { name: 'Argon2d', file: 'kdbxweb/Argon2.kdbx', password: 'demo', keyFile: 'kdbxweb/demo.key', version: '4.0', cipher: 'aes', kdf: 'argon2d' },
  { name: 'Argon2id', file: 'kdbxweb/Argon2id.kdbx', password: 'demo', keyFile: 'kdbxweb/demo.key', version: '4.0', cipher: 'aes', kdf: 'argon2id' },
  { name: 'Argon2d with ChaCha20', file: 'kdbxweb/Argon2ChaCha.kdbx', password: 'demo', keyFile: 'kdbxweb/demo.key', version: '4.0', cipher: 'chacha20', kdf: 'argon2d' },
  { name: 'KDBX 4.1', file: 'kdbxweb/KDBX4.1.kdbx', password: 'test', keyFile: null, version: '4.1', cipher: 'aes', kdf: 'aes' },
  { name: 'key file v2 alone', file: 'kdbxweb/KeyV2.kdbx', password: null, keyFile: 'kdbxweb/KeyV2.keyx', version: '3.1', cipher: 'aes', kdf: 'aes' },
].map(Object.freeze));

const KEEPASSXC_PASSWORD = 'fsb-fixture-password';
const KEEPASSXC_KEYFILE_PASSWORD = 'fsb-fixture-keyfile';

// Made by keepassxc-cli 2.8.0 from keepassxc/source.xml.
const KEEPASSXC_FIXTURES = Object.freeze({
  password: Object.freeze({ file: 'keepassxc/keepassxc-password.kdbx', password: KEEPASSXC_PASSWORD, keyFile: null, version: '4.1', cipher: 'aes', kdf: 'aes' }),
  keyFile: Object.freeze({ file: 'keepassxc/keepassxc-keyfile.kdbx', password: KEEPASSXC_KEYFILE_PASSWORD, keyFile: 'keepassxc/keepassxc-keyfile.keyx', version: '3.1', cipher: 'aes', kdf: 'aes' }),
});

const ATTACHMENT_NAME = 'note.txt';
const ATTACHMENT_TEXT = 'attachment for the fixture\n';

// A login keepassxc-cli adds with tabs in its user name and notes, which
// kdbxweb's own XML reader used to delete. Plain ASCII, so the CLI reads
// the arguments alike in any locale.
const TABBED_LOGIN = Object.freeze({
  title: 'Tabbed login',
  username: 'tab\tuser',
  notes: 'col1\tcol2\ncol3',
  url: 'https://tabs.example.com',
  password: 'canary-password-tabs',
});

// The keepassxc-cli commands that make the KeePassXC fixtures, run in a
// directory holding source.xml, with each `input` line written to stdin.
// tests/fixtures/kdbx/README.md lists the same commands for a shell.
function keepassxcFixtureSteps() {
  const P = KEEPASSXC_PASSWORD;
  const K = KEEPASSXC_KEYFILE_PASSWORD;
  return [
    { args: ['import', '-q', '-p', 'source.xml', 'keepassxc-password.kdbx'], input: [P, P] },
    { args: ['attachment-import', '-q', 'keepassxc-password.kdbx', 'Web/Example', ATTACHMENT_NAME, ATTACHMENT_NAME], input: [P] },
    { args: ['add', '-q', '-u', 'carol', '--url', 'https://cli.example.com', '-p', 'keepassxc-password.kdbx', 'Web/Added by CLI'], input: [P, 'canary-password-cli'] },
    // Moving an entry to the Recycle Bin records its previous group, which
    // makes KeePassXC write KDBX 4.1.
    { args: ['rm', '-q', 'keepassxc-password.kdbx', 'Web/Old login'], input: [P] },
    { args: ['rm', '-q', 'keepassxc-password.kdbx', 'Notes/Temp'], input: [P] },
    // Removing it from the Recycle Bin deletes it and leaves a deletion record.
    { args: ['rm', '-q', 'keepassxc-password.kdbx', 'Recycle Bin/Temp'], input: [P] },
    { args: ['db-create', '-q', '-p', '--set-key-file', 'keepassxc-keyfile.keyx', 'keepassxc-keyfile.kdbx'], input: [K, K] },
    { args: ['add', '-q', '-k', 'keepassxc-keyfile.keyx', '-u', 'gina', '--url', 'https://keyfile.example.com', '-p', 'keepassxc-keyfile.kdbx', 'Key file login'], input: [K, 'canary-password-keyfile'] },
    { args: ['add', '-q', '-k', 'keepassxc-keyfile.keyx', '-u', TABBED_LOGIN.username, '--notes', TABBED_LOGIN.notes,
      '--url', TABBED_LOGIN.url, '-p', 'keepassxc-keyfile.kdbx', TABBED_LOGIN.title], input: [K, TABBED_LOGIN.password] },
  ];
}

// What FSB reads in keepassxc-password.kdbx. Entries from source.xml keep
// the UUIDs written there; "Added by CLI" gets a new one each time.
const KEEPASSXC_PASSWORD_EXPECTED = Object.freeze({
  summary: Object.freeze({ logins: 5, cards: 4, other: 2, oneTimeCodes: 2, hidden: 1, noWebsite: 0, recycleBin: 1, total: 12 }),
  deletedObjects: 1,
  rootId: '00331c882d4b51beb1e49fc83922ee76',
  groupIds: Object.freeze({ Web: '7ac654b7615c525ba4bb8c563c3f43eb', Cards: 'fcb45c3ee5cc5723a3f01dec6289706c', Notes: 'c0641b6d9aaa59a2b343072912fc6ce8' }),
  // loginMetadata for the logins agents may use, by title.
  logins: Object.freeze({
    'Example': { id: '3cb3e326295c5f89b4f3849fe668f3da', title: 'Example', domain: 'example.com', domains: ['example.com', 'accounts.example.com'], username: 'alice@example.com', hasOneTimeCode: true, group: 'Web' },
    'No auto submit': { id: 'b772d38a84505ad4a32f9dc5253e3dd3', title: 'No auto submit', domain: 'shop.example.net', domains: ['shop.example.net'], username: 'dana', hasOneTimeCode: false, group: 'Web' },
    'Legacy TOTP': { id: '3e932d36c9435dd3aece33d8c3e79559', title: 'Legacy TOTP', domain: 'legacy.example.com', domains: ['legacy.example.com'], username: 'erin', hasOneTimeCode: true, group: 'Web' },
    'Added by CLI': { id: null, title: 'Added by CLI', domain: 'cli.example.com', domains: ['cli.example.com'], username: 'carol', hasOneTimeCode: false, group: 'Web' },
  }),
  // cardMetadata for the cards, by title: one per alias set.
  cards: Object.freeze({
    'Everyday Visa': { id: '419a1ff63c1f5494b1d270c05a4d091e', title: 'Everyday Visa', cardBrand: 'visa', last4: '4242', cardholderName: 'Alice Example', expiryMonth: '12', expiryYearLast2: '30' },
    'Strongbox card': { id: 'a26aca62773258fb8e3668b1ea8a522d', title: 'Strongbox card', cardBrand: 'mastercard', last4: '4444', cardholderName: 'Bea Strong', expiryMonth: '09', expiryYearLast2: '27' },
    'KeePassDX card': { id: 'cb905244241b57659133603548d2047f', title: 'KeePassDX card', cardBrand: 'amex', last4: '0005', cardholderName: 'Cy Droid', expiryMonth: '03', expiryYearLast2: '29' },
    'Bitwarden card': { id: '03dd3c6230435d849a8f780a5379d14f', title: 'Bitwarden card', cardBrand: 'discover', last4: '1117', cardholderName: 'Dee Warden', expiryMonth: '07', expiryYearLast2: '31' },
  }),
  // cardDetails (the values filled at checkout) for the KeePassXC-layout card.
  visaDetails: Object.freeze({
    cardNumber: '4242424242424242', cvv: '123', expiryMonth: '12', expiryYear: '2030', cardholderName: 'Alice Example',
    billingAddress: { line1: '1 Main Street', line2: 'Flat 2', city: 'Springfield', region: 'IL', postalCode: '62701', country: 'US' },
  }),
  other: Object.freeze(['Membership number', 'Wi-Fi']),
  // source.xml writes these as character references: a tab, U+2028 and
  // U+0085, each kept as it is (XML 1.0 has no line end but CR and LF).
  wifiNotes: 'canary-notes-wifi\ttab line separator\u0085next line',
  hidden: Object.freeze({ title: 'Hidden from browsers', id: 'c39cb1204afb53df8683ff3c5d2cb680' }),
  binned: Object.freeze({ title: 'Old login', id: 'a96bbc57ad5258029066738de090688c' }),
  skipsAutoSubmit: 'No auto submit',
  example: Object.freeze({
    id: '3cb3e326295c5f89b4f3849fe668f3da',
    password: 'canary-password-example',
    // The copy in source.xml, then the state attachment-import replaced.
    historyPasswords: Object.freeze(['canary-password-example-old', 'canary-password-example']),
    customDataKey: 'KeePassXC-Browser Settings',
    customDataValue: '{"Allow":["https://example.com"],"Deny":[],"Realm":""}',
    tags: Object.freeze(['mail', 'web']),
    fgColor: '#FF0000',
    protectedField: 'Security question',
  }),
  databaseCustomDataKey: 'KPXC_BROWSER_fixture-browser',
});

const KEEPASSXC_KEYFILE_EXPECTED = Object.freeze({
  logins: Object.freeze({
    'Key file login': { id: null, title: 'Key file login', domain: 'keyfile.example.com', domains: ['keyfile.example.com'], username: 'gina', hasOneTimeCode: false, group: '' },
    [TABBED_LOGIN.title]: { id: null, title: TABBED_LOGIN.title, domain: 'tabs.example.com', domains: ['tabs.example.com'], username: TABBED_LOGIN.username, hasOneTimeCode: false, group: '' },
  }),
  passwords: Object.freeze({ 'Key file login': 'canary-password-keyfile', [TABBED_LOGIN.title]: TABBED_LOGIN.password }),
  notes: Object.freeze({ [TABBED_LOGIN.title]: TABBED_LOGIN.notes }),
});

// Secret values in the KeePassXC fixtures that no agent-facing projection
// may contain. Short values (CVVs, PINs) are checked by key instead.
const FIXTURE_SECRETS = Object.freeze([
  'canary-password-example', 'canary-password-example-old', 'canary-security-answer', 'canary-notes-recovery-codes',
  'canary-password-hidden', 'canary-password-skip', 'canary-password-legacy', 'canary-password-binned',
  'canary-password-cli', 'canary-notes-wifi', 'canary-password-keyfile', 'canary-password-tabs', 'col1\tcol2',
  'JBSWY3DPEHPK3PXP', 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ',
  '4242424242424242', '5555555555554444', '5555 5555 5555 4444', '378282246310005', '6011111111111117', '4111111111111111',
]);

const LOGIN_METADATA_KEYS = Object.freeze(['domain', 'domains', 'group', 'hasOneTimeCode', 'id', 'title', 'username']);
const CARD_METADATA_KEYS = Object.freeze(['cardBrand', 'cardholderName', 'expiryMonth', 'expiryYearLast2', 'id', 'last4', 'title']);

function fixturePath(rel) {
  return path.join(FIXTURE_DIR, rel);
}

function sameJson(a, b) {
  return JSON.stringify(a) === JSON.stringify(b);
}

function textOf(value) {
  return value && typeof value.getText === 'function' ? value.getText() : value;
}

function byTitle(list) {
  const out = {};
  for (const item of list) out[item.title] = item;
  return out;
}

function withoutGeneratedId(metadata, expected) {
  return expected.id === null ? Object.assign({}, metadata, { id: null }) : metadata;
}

/**
 * Checks what FSB reads in a database opened from keepassxc-password.kdbx
 * (or a fresh one made the same way). vault is { model, engine }, the
 * FsbVaultModel and FsbKdbxEngine of the context that opened db; check is
 * the caller's check(condition, message).
 */
function checkKeepassxcPasswordDb(vault, db, check, label) {
  const { model, engine } = vault;
  const want = KEEPASSXC_PASSWORD_EXPECTED;
  const tag = label ? label + ': ' : '';
  check(sameJson(model.summarize(db), want.summary), `${tag}counts ${JSON.stringify(model.summarize(db))}`);
  check(engine.idOf(db.getDefaultGroup()) === want.rootId, `${tag}the root group keeps its UUID`);
  for (const [name, id] of Object.entries(want.groupIds)) {
    const group = engine.findGroup(db, id);
    check(!!group && group.name === name, `${tag}group ${name} keeps its UUID`);
  }

  const logins = byTitle(model.listLoginMetadata(db));
  check(sameJson(Object.keys(logins).sort(), Object.keys(want.logins).sort()),
    `${tag}agents see the logins ${Object.keys(logins).join(', ')} (not the hidden or binned ones)`);
  for (const [title, expected] of Object.entries(want.logins)) {
    const got = logins[title] ? withoutGeneratedId(logins[title], expected) : null;
    check(!!got && sameJson(got, expected), `${tag}${title}: ${JSON.stringify(got)}`);
  }
  const cards = byTitle(model.listCardMetadata(db));
  check(sameJson(Object.keys(cards).sort(), Object.keys(want.cards).sort()), `${tag}agents see the four cards`);
  for (const [title, expected] of Object.entries(want.cards)) {
    check(sameJson(cards[title], expected), `${tag}${title}: ${JSON.stringify(cards[title])}`);
  }
  const views = model.listEntries(db);
  const other = views.filter((view) => view.kind === model.KIND.OTHER).map((view) => model.fieldText(view.fields, 'Title')).sort();
  check(sameJson(other, want.other.slice().sort()), `${tag}${other.join(' and ')} are neither logins nor cards`);
  const wifi = views.find((view) => model.fieldText(view.fields, 'Title') === 'Wi-Fi');
  check(!!wifi && textOf(wifi.fields.get('Notes')) === want.wifiNotes,
    `${tag}a tab, U+2028 and U+0085 in notes read back as they are (${JSON.stringify(wifi && textOf(wifi.fields.get('Notes')))})`);

  const visa = views.find((view) => view.id === want.cards['Everyday Visa'].id);
  check(!!visa && sameJson(model.cardDetails(visa), want.visaDetails), `${tag}the KeePassXC-layout card fills every field`);
  const hidden = views.find((view) => view.id === want.hidden.id);
  check(!!hidden && !hidden.inRecycleBin && model.fieldText(hidden.fields, 'Title') === want.hidden.title,
    `${tag}the BrowserHideEntry login is kept, only out of agents' view`);
  const binned = views.find((view) => view.id === want.binned.id);
  check(!!binned && binned.inRecycleBin, `${tag}the removed login sits in the Recycle Bin`);
  check(db.deletedObjects.length === want.deletedObjects, `${tag}the file holds one deletion record`);

  const example = engine.findEntry(db, want.example.id);
  check(!!example && textOf(example.fields.get('Password')) === want.example.password
      && example.fields.get('Password') && typeof example.fields.get('Password').getText === 'function',
    `${tag}Example keeps its protected password`);
  check(!!example && example.customData && example.customData.get(want.example.customDataKey)
      && example.customData.get(want.example.customDataKey).value === want.example.customDataValue,
    `${tag}Example keeps KeePassXC-Browser Settings`);
  check(!!example && sameJson(example.history.map((old) => textOf(old.fields.get('Password'))), want.example.historyPasswords),
    `${tag}Example keeps its history`);
  check(!!example && sameJson(example.tags.slice().sort(), want.example.tags) && example.fgColor === want.example.fgColor,
    `${tag}Example keeps its tags and colour`);
  check(!!example && typeof (example.fields.get(want.example.protectedField) || {}).getText === 'function',
    `${tag}Example keeps its protected custom attribute`);
  const attachment = example && example.binaries.get(ATTACHMENT_NAME);
  const attachmentValue = attachment && (attachment.value || attachment);
  const attachmentBytes = attachmentValue && typeof attachmentValue.getBinary === 'function'
    ? attachmentValue.getBinary() : attachmentValue;
  check(!!attachmentBytes && Buffer.from(new Uint8Array(attachmentBytes)).toString('utf8') === ATTACHMENT_TEXT,
    `${tag}Example keeps its attachment`);
  const skip = views.find((view) => model.fieldText(view.fields, 'Title') === want.skipsAutoSubmit);
  check(!!skip && model.skipsAutoSubmit(skip), `${tag}BrowserSkipAutoSubmit is read`);
  check(db.meta.customData.has(want.databaseCustomDataKey), `${tag}the database keeps KeePassXC's browser key`);
}

/** The same for keepassxc-keyfile.kdbx. */
function checkKeepassxcKeyFileDb(vault, db, check, label) {
  const { model } = vault;
  const tag = label ? label + ': ' : '';
  const want = KEEPASSXC_KEYFILE_EXPECTED;
  const logins = byTitle(model.listLoginMetadata(db));
  check(sameJson(Object.keys(logins).sort(), Object.keys(want.logins).sort()), `${tag}the logins are ${Object.keys(logins).join(', ')}`);
  for (const [title, expected] of Object.entries(want.logins)) {
    const got = logins[title] ? withoutGeneratedId(logins[title], expected) : null;
    check(!!got && sameJson(got, expected), `${tag}${JSON.stringify(got)}`);
  }
  const viewOf = (title) => model.logins(db).find((view) => model.fieldText(view.fields, 'Title') === title);
  for (const [title, password] of Object.entries(want.passwords)) {
    const view = viewOf(title);
    check(!!view && model.loginSecrets(view).password === password, `${tag}${title}: the password reads back`);
  }
  for (const [title, notes] of Object.entries(want.notes)) {
    const view = viewOf(title);
    const got = view ? textOf(view.fields.get('Notes')) : undefined;
    check(got === notes, `${tag}${title}: tabs in the user name and notes are kept (${JSON.stringify(got)})`);
  }
}

module.exports = {
  ATTACHMENT_NAME,
  ATTACHMENT_TEXT,
  CARD_METADATA_KEYS,
  FIXTURE_DIR,
  FIXTURE_SECRETS,
  KDBXWEB_FIXTURES,
  KEEPASSXC_FIXTURES,
  KEEPASSXC_KEYFILE_EXPECTED,
  KEEPASSXC_PASSWORD_EXPECTED,
  LOGIN_METADATA_KEYS,
  TABBED_LOGIN,
  checkKeepassxcKeyFileDb,
  checkKeepassxcPasswordDb,
  fixturePath,
  keepassxcFixtureSteps,
};
