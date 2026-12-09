'use strict';

/**
 * A login's more fields, end to end (docs/vault-login-types.md):
 *
 *   1. The model (extension/vault/vault-model.js): presets under fixed
 *      English names, roles in FSB_Fields, PINs, memorable words and
 *      answers always protected, renames and removals, the 20-field cap, a
 *      real date of birth, names KeePass and FSB's other readers use
 *      refused, roles read from the names other apps wrote ("KPH:
 *      Customer number", "Security question"), and the vault's own file
 *      keeping all of it.
 *   2. The service (vault-service.js): a PIN-only login saves, an empty
 *      one does not; resolveLogin gives the fill worker the fields; the
 *      agent list stays as it was; the Vault page list names the fields
 *      without values; Show reveals one secret field after the PIN.
 *   3. The fill worker (vault-fill.js) with a page that was read first:
 *      a saved login fills the boxes the scan named, a PIN box takes the
 *      password of a login saved before more fields, and the sheet asks
 *      only for what is missing and adds it to the login; nothing is
 *      asked on a page with no sign-in fields or with a step only the user
 *      can take; a failed scan falls back to the fill as it was; secrets
 *      are noted before the fill; answers match their question.
 *
 * Run: node tests/vault-login-extras.test.js
 */

const crypto = require('crypto');
const { createServiceWorkerContext, loadVaultLibs, loadVaultModules } = require('./helpers/vault-sw-context');
const { makeHarness, plain, PIN, idle } = require('./helpers/vault-fill-harness');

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

const context = loadVaultModules(loadVaultLibs(createServiceWorkerContext()));
const model = context.FsbVaultModel;
const engine = context.FsbKdbxEngine;
const kdbxweb = context.kdbxweb;

function refusal(run) {
  try {
    run();
    return null;
  } catch (error) {
    return error && error.reason;
  }
}

// ---- 1. The model ------------------------------------------------------------

async function checkModel() {
  console.log('\n--- the model ---');
  const vaultKey = crypto.randomBytes(32);
  const db = engine.createInternal(vaultKey);
  const entry = model.createLogin(db, null, { url: 'https://bank.example', username: 'ann', fields: [
    { role: 'pin', value: '4321' },
    { role: 'identifier', value: '98765432' },
    { role: 'answer', name: 'What was your first pet?', value: 'Rex' },
    { role: 'birthdate', value: '1980-05-07' },
    { role: 'postcode', value: 'SW1A 1AA' },
  ] });
  const view = () => model.viewOf(db, entry);
  const listed = model.extraFieldsOf(view());
  check(JSON.stringify(listed.map((field) => field.name)) === '["PIN","Customer number","What was your first pet?","Date of birth","Postcode"]',
    'presets take their fixed English names; an answer is named by its question');
  check(JSON.parse(entry.customData.get('FSB_Fields').value).v === 1
      && JSON.parse(entry.customData.get('FSB_Fields').value).fields.map((field) => field.role).join() === 'pin,identifier,answer,birthdate,postcode',
  'FSB_Fields records each field\'s role');
  const isProtected = (name) => typeof entry.fields.get(name).getText === 'function';
  check(isProtected('PIN') && isProtected('What was your first pet?') && isProtected('Date of birth') && isProtected('Postcode') && !isProtected('Customer number'),
    'PINs and answers are protected, a date of birth and postcode by default, a customer number not');
  check(model.classify(entry) === 'login', 'a login with no password is still a login');

  const form = model.loginForm(view());
  check(form.fields.find((field) => field.name === 'Customer number').value === '98765432'
      && form.fields.filter((field) => field.secret).every((field) => !('value' in field))
      && !/4321|Rex|1980-05-07/.test(JSON.stringify(form)),
  'the edit form shows a plain value only, never a secret one');
  check(model.extraFieldValue(view(), 'PIN') === '4321' && model.extraFieldValue(view(), 'Customer number') === null,
    'Show reads a secret field, and nothing else');
  check(!/4321|Rex|98765432/.test(JSON.stringify(model.loginMetadata(view())))
      && !('fields' in model.loginMetadata(view())), 'agents see no field, no name and no value');

  model.applyLogin(entry, { fields: [{ from: 'What was your first pet?', value: 'Kip' }] });
  check(model.extraFieldValue(view(), 'What was your first pet?') === 'Kip', 'a value-only edit keeps the original question');
  model.applyLogin(entry, { fields: [{ role: 'identifier', name: 'Company ID', value: 'old' }] });
  model.applyLogin(entry, { fields: [{ from: 'Company ID', value: 'new' }] });
  check(entry.fields.get('Company ID') === 'new' && entry.fields.get('Customer number') === '98765432',
    'editing a named identifier preserves its name and the other identifier');
  check(refusal(() => model.applyLogin(entry, { fields: [{ role: 'pin', value: 'changed', create: true }] })) === 'fieldDuplicate'
    && model.extraFieldValue(view(), 'PIN') === '4321', 'creating a duplicate of an unchanged field preserves the original');
  model.applyLogin(entry, { fields: [{ remove: true, name: 'Company ID' }] });

  for (const name of ['Password', 'username', 'URL', 'otp', 'KP2A_URL_3', 'TOTP Seed', 'TimeOtp-Secret-Base32', 'KPEX_PASSKEY_X', 'CardNumber', 'card_code', 'CVV']) {
    check(refusal(() => model.applyLogin(entry, { fields: [{ role: 'other', name, value: 'x' }] })) === 'fieldReserved',
      'the name ' + name + ' is refused');
  }
  check(!model.isReservedName('PIN') && model.isReservedName('cardnumber'), 'a login may keep a PIN; card names are refused in any case');
  check(refusal(() => model.applyLogin(entry, { fields: [{ role: 'other', name: 'customer NUMBER', value: 'x' }] })) === 'fieldDuplicate',
    'a second field of the same name is refused');
  check(refusal(() => model.applyLogin(entry, { fields: [{ role: 'answer', value: 'x' }] })) === 'fieldName', 'an answer needs its question');
  check(refusal(() => model.applyLogin(entry, { fields: [{ role: 'birthdate', name: 'DOB2', value: '2999-01-01' }] })) === 'fieldValue'
      && refusal(() => model.applyLogin(entry, { fields: [{ role: 'birthdate', name: 'DOB2', value: '1980-02-30' }] })) === 'fieldValue',
  'a date of birth must be a real day, not in the future');
  check(refusal(() => model.applyLogin(entry, { fields: [{ role: 'unknown', name: 'X', value: 'x' }] })) === 'fieldRole', 'an unknown role is refused');

  model.applyLogin(entry, { fields: [{ from: 'PIN', name: 'Telephone PIN', role: 'pin' }, { name: 'Postcode', remove: true }, { from: 'Customer number', value: '' }] });
  const after = model.extraFieldsOf(view()).map((field) => field.name);
  check(JSON.stringify(after) === '["What was your first pet?","Date of birth","Telephone PIN"]' && model.extraFieldValue(view(), 'Telephone PIN') === '4321',
    'a rename keeps the value; remove and an empty value take a field away');

  const many = model.createLogin(db, null, { url: 'https://many.example', username: 'u', password: 'p',
    fields: Array.from({ length: 20 }, (_, i) => ({ role: 'other', name: 'Field ' + i, value: 'v' + i })) });
  check(model.extraFieldsOf(model.viewOf(db, many)).length === 20
      && refusal(() => model.applyLogin(many, { fields: [{ role: 'other', name: 'Field 20', value: 'v' }] })) === 'fieldCount',
  'a login holds up to 20 more fields');

  // What other apps wrote: no FSB_Fields, names only.
  const imported = db.createEntry(db.getDefaultGroup());
  imported.fields.set('Title', 'Imported bank');
  imported.fields.set('URL', 'https://imported.example');
  imported.fields.set('UserName', 'ann');
  imported.fields.set('Security question', kdbxweb.ProtectedValue.fromString('Paris'));
  imported.fields.set('KPH: Customer number', '1234');
  imported.fields.set('PIN', '9999');
  imported.fields.set('TOTP Seed', kdbxweb.ProtectedValue.fromString('JBSWY3DPEHPK3PXP'));
  const importedFields = model.extraFieldsOf(model.viewOf(db, imported));
  check(JSON.stringify(importedFields.map((field) => [field.name, field.role, field.secret])) === JSON.stringify([
    ['Security question', 'answer', true], ['KPH: Customer number', 'identifier', false], ['PIN', 'pin', true],
  ]), 'fields from other apps take the role their name suggests; a PIN is secret even unprotected; one-time-code fields are not listed');

  const ROLES = [
    ['Passcode', 'pin'], ['Geheimzahl', 'pin'], ['暗証番号', 'pin'], ['Memorable word', 'memorable'], ['合言葉', 'memorable'],
    ['DOB', 'birthdate'], ['Fecha de nacimiento', 'birthdate'], ['ZIP', 'postcode'], ['Postleitzahl', 'postcode'],
    ['Kundennummer', 'identifier'], ['お客さま番号', 'identifier'], ['고객번호', 'identifier'], ['Номер клиента', 'identifier'], ['客户号', 'identifier'],
    ['Company ID', 'identifier'], ['Mother\'s maiden name?', 'answer'], ['Sicherheitsfrage', 'answer'], ['API key', 'other'],
    ['Data de nascimento', 'birthdate'], ['CEP', 'postcode'], ['Número da conta', 'identifier'], ['Pergunta de segurança', 'answer'],
    ['Palavra secreta', 'memorable'], ['Tanggal lahir', 'birthdate'], ['Kode pos', 'postcode'], ['Nomor rekening', 'identifier'],
    ['Pertanyaan keamanan', 'answer'], ['Kata rahasia', 'memorable'],
  ];
  for (const [name, role] of ROLES) check(model.roleFromName(name) === role, name + ' reads as ' + role);

  const bytes = await engine.saveInternal(db);
  const reloaded = await engine.loadInternal(bytes, vaultKey);
  const again = engine.findEntry(reloaded, engine.idOf(entry));
  check(JSON.stringify(model.extraFieldsOf(model.viewOf(reloaded, again))) === JSON.stringify(model.extraFieldsOf(view()))
      && typeof again.fields.get('Telephone PIN').getText === 'function',
  'the vault\'s own file keeps the fields, their roles and their protection');
}

// ---- 2. The service ----------------------------------------------------------

async function checkService() {
  console.log('\n--- the service ---');
  const h = makeHarness();
  await h.setupVault();
  const empty = await h.saveLogin('https://bank.example', { username: ' ', fields: [{ role: 'pin', value: '' }] });
  check(empty.ok === false && empty.reason === 'empty', 'a login with nothing to sign in with is refused');
  const saved = await h.saveLogin('https://bank.example', { fields: [{ role: 'pin', value: '4321' }, { role: 'identifier', value: '98765432' }] });
  check(saved.ok === true && saved.created === true, 'a PIN-only login saves');
  const resolved = plain(await h.service.resolveLogin('https://bank.example/login'));
  check(resolved.login.password === '' && JSON.stringify(resolved.login.fields.map((field) => [field.role, field.value])) === '[["pin","4321"],["identifier","98765432"]]',
    'resolveLogin gives the fill worker the fields');
  const agents = plain(await h.service.listLogins());
  check(!('extraFields' in agents.logins[0]) && !/4321|98765432/.test(JSON.stringify(agents)), 'the agent list is as it was');
  const pageList = plain(await h.service.listLogins({ forVaultPage: true }));
  check(JSON.stringify(pageList.logins[0].extraFields) === '[{"name":"PIN","role":"pin","secret":true},{"name":"Customer number","role":"identifier","secret":false}]'
      && !/4321|98765432/.test(JSON.stringify(pageList)), 'the Vault page list names the fields, never their values');

  const before = plain(await h.service.status());
  const unknown = plain(await h.service.reveal(saved.id, 'login', 'field', '000000', 'Nope'));
  const plainField = plain(await h.service.reveal(saved.id, 'login', 'field', PIN, 'Customer number'));
  check(unknown.ok === false && unknown.errorCode === 'invalid_request' && plainField.ok === false,
    'Show refuses an unknown field and a field that is not secret');
  const wrong = plain(await h.service.reveal(saved.id, 'login', 'field', '000000', 'PIN'));
  const shown = plain(await h.service.reveal(saved.id, 'login', 'field', PIN, 'PIN'));
  check(wrong.ok === false && wrong.errorCode === 'vault_bad_pin' && shown.ok === true && shown.value === '4321' && shown.name === 'PIN',
    'Show asks for the PIN again (a wrong one counts as an unlock try), then gives one secret field');
  check(before.ok === true, 'the vault answered throughout');
  const second = await h.saveLogin('https://bank.example', { fields: [{ role: 'pin', value: '0000' }, { role: 'identifier', value: '999' }] });
  check(second.created && saved.id !== second.id && (await h.service.resolveLogin('https://bank.example', { itemId: saved.id })).login.fields[0].value === '4321',
    'saving another account without a username keeps both credentials');
  await h.service.updateLogin(second.id, { url: 'https://other.example' });
  const stale = await h.service.updateLogin(second.id, { password: 'wrong site' }, 'https://bank.example');
  check(!stale.ok && !(await h.service.resolveLogin('https://other.example', { itemId: second.id })).login.password,
    'a site-bound update refuses an entry reassigned between the fill and save');
}

// ---- 3. The fill worker --------------------------------------------------------

function scanned(fields, extra) {
  return () => Object.assign({ success: true, step: 'combined', fields, layout: fields.map((field) => field.slot).join(','), needsPerson: [] }, extra || {});
}

const fillFields = (h) => (h.fills[0] ? h.fills[0].message.params.fields : null);

async function checkWorker() {
  console.log('\n--- the fill worker, after reading the page ---');
  {
    const questions = ['What was your first pet?', 'What was your first school?'];
    const h = makeHarness({
      scanReply: scanned(questions.map((question, index) => ({ role: 'answer', slot: 'answer#' + index, question }))),
      fillReply: (params) => ({ success: true, filled: params.fields.map((item) => item.report) }),
    });
    await h.setupVault();
    const saved = await h.saveLogin('https://example.com', { fields: [{ role: 'answer', name: questions[0], value: 'Rex' }] });
    const result = await h.fillLogin({ askUser: false });
    check(result.filled.includes('answer') && result.unfilled.includes('answer') && fillFields(h).length === 1,
      'a filled answer and a missing answer both appear in the outcome');
    const pending = h.fillLogin();
    await idle();
    const sheet = h.openSheet();
    await sheet.ready();
    await h.service.updateLogin(saved.id, { url: 'https://other.example' });
    await sheet.post({ type: 'submit', fields: [{ key: 'f0', value: 'Elm' }], save: true });
    const stale = await pending;
    check(!stale.success && h.fills.length === 1 && (await h.service.resolveLogin('https://other.example')).login.fields.length === 1,
      'moving the login while the sheet is open cancels the pending fill and save');
  }
  {
    const h = makeHarness({ scanReply: scanned([{ role: 'birthdate', slot: 'birthdate#0', format: 'DD/MM/YY' }]) });
    await h.setupVault();
    await h.saveLogin('https://example.com', { fields: [{ role: 'birthdate', value: '1980-05-07' }] });
    await h.fillLogin();
    check(fillFields(h)[0].value === '07/05/80', 'the worker formats the saved year to the requested width');
  }
  {
    const h = makeHarness({ scanReply: scanned([
      { slot: 'identifier#0', role: 'identifier', secret: false, numeric: true },
      { slot: 'pin#0', role: 'pin', secret: true, numeric: true, maxLength: 4 },
    ]) });
    await h.setupVault();
    await h.saveLogin('https://example.com', { username: '98765432', password: '4321' });
    const result = plain(await h.fillLogin());
    const sent = fillFields(h);
    check(h.scans.length === 1 && h.scans[0].message.params.expectedOrigin === 'https://example.com' && h.scans[0].message.params.waitMs > 0,
      'the page is read first, for the tab\'s own origin');
    check(result.success === true && result.step === 'combined' && sent && h.fills[0].message.params.layout === 'identifier#0,pin#0'
        && JSON.stringify(sent.map((item) => [item.slot, item.report])) === '[["identifier#0","username"],["pin#0","password"]]',
    'a login saved before more fields fills a customer number box with its user name and a PIN box with its password');
    check(!h.phases().includes('ask'), 'and nothing is asked');
  }
  {
    const notes = [];
    const registry = { note: (tabId, values) => notes.push({ values: values.slice(), fillsBefore: h.fills.length }) };
    const h = makeHarness({ secretRegistry: registry, scanReply: scanned([
      { slot: 'identifier#0', role: 'identifier', secret: false, label: 'Customer number' },
      { slot: 'pin#0', role: 'pin', secret: true, numeric: true },
      { slot: 'birthdate#0', role: 'birthdate', secret: false, format: 'DD/MM/YYYY' },
    ]) });
    await h.setupVault();
    await h.saveLogin('https://example.com', { username: 'ann', fields: [
      { role: 'identifier', value: '98765432' }, { role: 'pin', value: '2468' }, { role: 'birthdate', value: '1980-05-07' },
    ] });
    const result = plain(await h.fillLogin());
    const sent = fillFields(h);
    const note = notes.find((entry) => entry.values.includes('2468'));
    check(result.success === true && JSON.stringify(sent.map((item) => [item.slot, item.value])) === '[["identifier#0","98765432"],["pin#0","2468"],["birthdate#0","07/05/1980"]]',
      'saved fields fill their boxes, the date of birth as the page writes it');
    check(note && note.fillsBefore === 0 && !note.values.includes('98765432') && note.values.includes('07/05/1980'),
      'the PIN and the date of birth are noted before the fill; the customer number is not a secret');
    check(!/2468|98765432|1980/.test(JSON.stringify(result)), 'the result carries no value');
  }
  {
    const h = makeHarness({ scanReply: scanned([{ slot: 'birthdate#0', role: 'birthdate', format: 'parts' }, { slot: 'identifier#0', role: 'identifier' }]) });
    await h.setupVault();
    await h.saveLogin('https://example.com', { fields: [{ role: 'identifier', value: '1' + '2345678' }, { role: 'birthdate', value: '1980-05-07' }] });
    await h.fillLogin();
    const dob = fillFields(h).find((item) => item.slot === 'birthdate#0');
    check(dob && JSON.stringify(dob.parts) === '{"day":"07","month":"05","year":"1980"}', 'a date in parts goes as day, month and year');
  }
  {
    const h = makeHarness({ scanReply: scanned([
      { slot: 'username#0', role: 'username' }, { slot: 'password#0', role: 'password', secret: true }, { slot: 'memorable#0', role: 'memorable', secret: true },
    ]) });
    await h.setupVault();
    const saved = await h.saveLogin('https://example.com', { username: 'ann', password: 'pw-ann-1' });
    const pending = h.fillLogin();
    await new Promise((resolve) => setImmediate(resolve));
    for (let i = 0; i < 50 && !h.lastAsk(); i += 1) await new Promise((resolve) => setImmediate(resolve));
    const sheet = h.openSheet();
    await sheet.ready();
    const init = sheet.messages.find((message) => message.type === 'init');
    check(init && init.mode === 'type' && JSON.stringify(init.fields) === '[{"key":"f0","role":"memorable","secret":true}]'
        && init.login && init.login.username === 'ann' && !/pw-ann-1/.test(JSON.stringify(sheet.messages)),
    'a login missing a memorable word: the sheet asks for that alone, names the login, and holds no saved secret');
    await sheet.post({ type: 'submit', username: '', password: '', fields: [{ key: 'f0', value: 'bluebird' }], save: true });
    const result = plain(await pending);
    const sent = fillFields(h);
    check(result.success === true && result.by === 'you' && JSON.stringify(result.typed) === '["memorable"]' && result.saved === true && result.credentialId === saved.id
        && JSON.stringify(sent.map((item) => [item.slot, item.value])) === '[["username#0","ann"],["password#0","pw-ann-1"],["memorable#0","bluebird"]]',
    'one fill takes the saved user name and password and the typed word, and the word is added to the login');
    const resolved = plain(await h.service.resolveLogin('https://example.com/'));
    check(resolved.login.fields.some((field) => field.role === 'memorable' && field.value === 'bluebird' && field.name === 'Memorable word'),
      'the login now holds the memorable word');
  }
  {
    const h = makeHarness({ scanReply: scanned([{ slot: 'answer#0', role: 'answer', secret: true, question: 'What was your first pet\'s name?' }]) });
    await h.setupVault();
    await h.saveLogin('https://example.com', { username: 'ann', fields: [{ role: 'answer', name: 'What was your first pet?', value: 'Rex' }] });
    const result = plain(await h.fillLogin());
    check(result.success === true && fillFields(h)[0].value === 'Rex' && !h.phases().includes('ask'), 'an answer fills a question worded a little differently');
  }
  for (const [saved, asked] of [
    ['What is the name of your first pet?', 'What is the name of your first school?'],
    ['What was your first job?', 'What was your first car?'],
  ]) {
    // Another question on the same pattern shares most of its words: its
    // words do not nest with the saved one, so the saved answer never fills it.
    const h = makeHarness({ scanReply: scanned([{ slot: 'answer#0', role: 'answer', secret: true, question: asked }]) });
    await h.setupVault();
    await h.saveLogin('https://example.com', { username: 'ann', fields: [{ role: 'answer', name: saved, value: 'Rex' }] });
    h.fillLogin();
    for (let i = 0; i < 50 && !h.lastAsk(); i += 1) await new Promise((resolve) => setImmediate(resolve));
    check(h.phases().includes('ask') && h.fills.length === 0, `"${asked}" is asked, never answered with the answer to "${saved}"`);
  }
  {
    // Two saved identifiers, neither named like the box: a guess, so asked.
    const h = makeHarness({ scanReply: scanned([
      { slot: 'identifier#0', role: 'identifier', secret: false, label: 'Contract number' },
      { slot: 'pin#0', role: 'pin', secret: true, numeric: true },
    ]) });
    await h.setupVault();
    await h.saveLogin('https://example.com', { username: 'ann', fields: [
      { role: 'identifier', name: 'Customer number', value: '98765432' }, { role: 'identifier', name: 'Company ID', value: 'ACME-7' }, { role: 'pin', value: '2468' },
    ] });
    h.fillLogin();
    for (let i = 0; i < 50 && !h.lastAsk(); i += 1) await new Promise((resolve) => setImmediate(resolve));
    const sheet = h.openSheet();
    await sheet.ready();
    const init = sheet.messages.find((message) => message.type === 'init');
    check(init && init.fields.length === 1 && init.fields[0].role === 'identifier' && init.fields[0].label === 'Contract number' && h.fills.length === 0,
      'of several saved identifiers, none named like the box fills it: the sheet asks for it');
  }
  {
    // A postcode typed in the sheet is noted as the saved one would be.
    const notes = [];
    const registry = { note: (tabId, values) => notes.push(values.slice()) };
    const h = makeHarness({ secretRegistry: registry, scanReply: scanned([
      { slot: 'identifier#0', role: 'identifier', secret: false, label: 'Customer number' },
      { slot: 'postcode#0', role: 'postcode', secret: false },
    ]) });
    await h.setupVault();
    await h.saveLogin('https://example.com', { username: 'ann', fields: [{ role: 'identifier', value: '98765432' }, { role: 'pin', value: '2468' }] });
    const pending = h.fillLogin();
    for (let i = 0; i < 50 && !h.lastAsk(); i += 1) await new Promise((resolve) => setImmediate(resolve));
    const sheet = h.openSheet();
    await sheet.ready();
    const init = sheet.messages.find((message) => message.type === 'init');
    const key = init && init.fields.find((field) => field.role === 'postcode');
    await sheet.post({ type: 'submit', username: '', password: '', fields: [{ key: key ? key.key : 'f0', value: 'SW1A 1AA' }], save: false });
    await pending;
    const sent = (fillFields(h) || []).find((item) => item.slot === 'postcode#0');
    check(sent && sent.value === 'SW1A 1AA' && sent.secret === true && notes.some((values) => values.includes('SW1A 1AA')),
      'a postcode typed in the sheet is filled as a secret and noted, as a saved postcode is');
  }
  {
    const h = makeHarness({ scanReply: scanned([{ slot: 'answer#0', role: 'answer', secret: true, question: 'In what city were you born?\u202e' }]) });
    await h.setupVault();
    await h.saveLogin('https://example.com', { username: 'ann', fields: [{ role: 'answer', name: 'What was your first pet?', value: 'Rex' }] });
    const pending = h.fillLogin();
    for (let i = 0; i < 50 && !h.lastAsk(); i += 1) await new Promise((resolve) => setImmediate(resolve));
    const sheet = h.openSheet();
    await sheet.ready();
    const init = sheet.messages.find((message) => message.type === 'init');
    check(init && init.fields.length === 1 && init.fields[0].question === 'In what city were you born?' && !/Rex/.test(JSON.stringify(sheet.messages)),
      'another question is asked in the sheet, quoted without format marks, and never answered with the saved one');
    await sheet.post({ type: 'submit', username: '', password: '', fields: [{ key: 'f9', value: 'x' }], save: false });
    check(sheet.last().type === 'refused' && h.fills.length === 0, 'a key the sheet was not given is refused, and nothing is filled');
    await sheet.post({ type: 'submit', username: '', password: '', fields: [{ key: 'f0', value: 'Lyon' }], save: true });
    await pending;
    const resolved = plain(await h.service.resolveLogin('https://example.com/'));
    check(resolved.login.fields.some((field) => field.role === 'answer' && field.name === 'In what city were you born?' && field.value === 'Lyon'),
      'the new answer is saved under the page\'s question');
  }
  {
    const h = makeHarness({ scanReply: scanned([{ slot: 'pin#0', role: 'pin', secret: true, numeric: true }], { step: 'secret' }) });
    await h.setupVault();
    const pending = h.fillLogin();
    for (let i = 0; i < 50 && !h.lastAsk(); i += 1) await new Promise((resolve) => setImmediate(resolve));
    const sheet = h.openSheet();
    await sheet.ready();
    const init = sheet.messages.find((message) => message.type === 'init');
    check(init && JSON.stringify(init.fields) === '[{"key":"f0","role":"pin","secret":true,"numeric":true}]' && init.login === null,
      'nothing saved: the sheet asks for what the page shows, here a PIN alone');
    await sheet.post({ type: 'submit', username: '', password: '', fields: [{ key: 'f0', value: '1357' }], save: true });
    const result = plain(await pending);
    const resolved = plain(await h.service.resolveLogin('https://example.com/'));
    check(result.saved === true && resolved.login.password === '' && resolved.login.fields[0].role === 'pin' && resolved.login.fields[0].value === '1357',
      'and saves a PIN-only login');
  }
  {
    // The worker takes a split PIN only at its full length. The sheet is told
    // so, and holds Sign in until every box has its digit; it used to clear
    // a shorter PIN and have it refused without a word.
    const h = makeHarness({ scanReply: scanned([{ slot: 'pin#0', role: 'pin', secret: true, numeric: true, masked: true, split: 4 }], { step: 'secret' }) });
    await h.setupVault();
    const pending = h.fillLogin();
    for (let i = 0; i < 50 && !h.lastAsk(); i += 1) await new Promise((resolve) => setImmediate(resolve));
    const sheet = h.openSheet();
    await sheet.ready();
    const init = sheet.messages.find((message) => message.type === 'init');
    check(init && JSON.stringify(init.fields) === '[{"key":"f0","role":"pin","secret":true,"numeric":true,"maxLength":4,"exact":true}]',
      'a split PIN reaches the sheet with its length, to be typed in full: ' + JSON.stringify(init && init.fields));
    await sheet.post({ type: 'submit', username: '', password: '', fields: [{ key: 'f0', value: '2468' }], save: false });
    const result = plain(await pending);
    check(result.success === true && JSON.stringify(fillFields(h).map((field) => field.value)) === '["2468"]', 'and the full PIN fills');
  }
  {
    const h = makeHarness({ scanReply: scanned([], { step: 'none' }) });
    await h.setupVault();
    await h.service.lock();
    const result = plain(await h.fillLogin());
    check(result.success === false && result.errorCode === 'fill_failed' && result.reason === 'no_login_fields'
        && !h.phases().includes('ask') && h.phases().slice(-1)[0] === 'no_fields' && h.fills.length === 0,
    'a page with no sign-in fields is answered at once: no PIN asked, nothing read');
  }
  {
    const h = makeHarness({ scanReply: scanned([], { step: 'none', needsPerson: ['captcha', 'made_up'] }) });
    await h.setupVault();
    const result = plain(await h.fillLogin());
    check(result.reason === 'needs_person' && JSON.stringify(result.needsPerson) === '["captcha"]' && h.phases().slice(-1)[0] === 'needs_you',
      'a step only the user can take is named, and only steps FSB knows');
  }
  {
    const h = makeHarness({ scanReply: scanned([{ slot: 'code#0', role: 'code', secret: true, numeric: true }], { step: 'code' }) });
    await h.setupVault();
    await h.saveLogin('https://example.com', { username: 'ann', password: 'pw' });
    const result = plain(await h.fillLogin());
    check(result.success === false && result.reason === 'nothing_to_fill' && JSON.stringify(result.unfilled) === '["one-time-code"]'
        && !h.phases().includes('ask') && h.fills.length === 0, 'a code page without a saved key: nothing to fill, and no sheet for a code');
  }
  {
    const h = makeHarness({ scanReply: scanned([{ slot: 'username#0', role: 'username' }, { slot: 'memorable#0', role: 'memorable', secret: true }]) });
    await h.setupVault();
    await h.saveLogin('https://example.com', { username: 'ann', password: 'pw' });
    const result = plain(await h.fillLogin({ vaultProtocol: undefined }));
    check(result.success === true && JSON.stringify(result.unfilled) === '["memorable"]' && !h.phases().includes('ask'),
      'a caller that cannot wait for the sheet gets what could be filled, and what could not');
  }
  {
    const h = makeHarness();
    await h.setupVault();
    await h.saveLogin('https://example.com', { username: 'ann', password: 'pw' });
    const result = plain(await h.fillLogin());
    const params = h.fills[0].message.params;
    check(result.success === true && h.scans.length === 1 && !('layout' in params) && params.username === 'ann' && params.password === 'pw',
      'a page that cannot say what it shows is filled as before');
  }
}

(async () => {
  await checkModel();
  await checkService();
  await checkWorker();
  console.log(`\nvault-login-extras: ${passed} passed, ${failed} failed`);
  if (failed) process.exit(1);
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
