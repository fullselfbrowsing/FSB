'use strict';

/**
 * FSB's Vault page: the #vault section of extension/ui/control_panel.html,
 * driven by extension/ui/vault-page.js through extension/vault/
 * vault-page-client.js, with the masked PIN field from extension/ui/
 * pin-input.js.
 *
 * The page scripts run unchanged in a vm context over a small DOM parsed
 * from the real control_panel.html section (tests/helpers/mini-dom.js),
 * with the real locale module, exact maps and catalogs. Their port calls
 * reach a real vault service (extension/vault/vault-service.js) in the
 * service-worker-shaped context, over the fake IndexedDB and chrome APIs,
 * through a port bridge that copies every message as JSON, as Chrome does
 * (tests/helpers/vault-page-harness.js). The page's timers and Date.now
 * follow one test clock.
 *
 *   1. Wiring: the page loads pin-input.js once, then the client and the
 *      page, before options.js; every id the page uses is in the section;
 *      background.js loads the vault in one importScripts call, after
 *      secure-config.js, and serves the 'fsb-vault' port; the old Vault
 *      page's actions are gone, and the keys it stored are removed on
 *      install and update. The name of the service that page connected
 *      to is checked repo-wide by tests/vault-no-onepassword.test.js.
 *   2. The states: checking, nothing to set up, the earlier vault waiting,
 *      locked, unlocked, paused (a countdown, then locked again) and
 *      unavailable (Try again, and a reset only when the file cannot be
 *      opened), plus the restore notice and its Got it.
 *   3. The PIN field: one masked numeric input per PIN, digits only, as
 *      long as the PIN, in every place a PIN is typed.
 *   4. First save: Add login and Add card ask for a new PIN (6 or 8
 *      digits, typed twice) and then open the form; the login is saved for
 *      this host only unless Allow on subdomains is ticked; the first login
 *      and the first card turn their switches on with a visible line.
 *   5. The forms: required fields, Luhn and expiry checks, an optional
 *      security code and billing address, a one-time-code key checked by
 *      the vault; edits start with secret fields empty and keep what is
 *      saved; only changed fields are sent.
 *   6. Show: the PIN again (wrong ones counted), the value for 10 s as
 *      text, then gone; never in an attribute, a field or the clipboard.
 *   7. Search, delete, lock, unlock, the wrong-PIN pause, Change PIN, the
 *      idle lock (off by default), Delete vault, Forgot PIN.
 *   8. FSB 0.9.95's vault: its PIN moves the entries in, the old PIN is
 *      kept and the page asks for a longer one, both switches turn on, and
 *      no storage key reaches the page.
 *   9. Secrets: no PIN, password, code, card number or security code is
 *      left in the DOM once a form closes; nothing goes through
 *      runtime.sendMessage; leaving the section clears what is shown.
 *  10. Copy: Spanish renders from the catalog.
 *  11. The two switches save as soon as they change, not through the
 *      control panel's Save (off until an AI provider is set up); a first
 *      save made elsewhere shows its line once the page reads the vault.
 *
 * Run: node tests/vault-options-page.test.js
 */

const { createDocument, makeEvent } = require('./helpers/mini-dom');
const { readWorkerSource } = require('./helpers/worker-source.js');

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

const { HTML, SECTION, THINK_MS, choosePin, makePage, pinBoxes, read, setUpVault } = require('./helpers/vault-page-harness');

const MIXED = JSON.parse(read('tests/fixtures/legacy-vault/mixed-vault.json'));

async function addLogin(page, values) {
  await page.type('credModalDomain', values.site || '');
  await page.type('credModalUsername', values.username || '');
  await page.type('credModalPassword', values.password || '');
  if (values.title) await page.type('credModalTitle', values.title);
  if (values.otp) await page.type('credModalOtp', values.otp);
  if (values.notes) await page.type('credModalNotes', values.notes);
  if (values.allowSubdomains) await page.click('credModalAllowSubdomains');
  await page.click('credentialModalSave');
}

async function fillCard(page, values) {
  for (const [field, id] of [['nickname', 'paymentMethodNickname'], ['holder', 'paymentMethodCardholderName'], ['number', 'paymentMethodCardNumber'],
    ['year', 'paymentMethodExpiryYear'], ['cvv', 'paymentMethodCvv'], ['line1', 'paymentMethodAddressLine1']]) {
    if (values[field] !== undefined) await page.type(id, values[field]);
  }
  if (values.month !== undefined) await page.select('paymentMethodExpiryMonth', values.month);
}

function rows(page, listId) {
  return page.el(listId).children;
}

// ---- 1. Wiring --------------------------------------------------------------

function checkWiring() {
  console.log('\n--- wiring ---');
  const scripts = [...HTML.matchAll(/<script src="([^"]+)"><\/script>/g)].map((m) => m[1]);
  check(scripts.filter((src) => src === 'pin-input.js').length === 1, 'control_panel.html loads pin-input.js once');
  const at = (src) => scripts.indexOf(src);
  check(at('pin-input.js') >= 0 && at('pin-input.js') < at('../vault/vault-page-client.js')
      && at('../vault/vault-page-client.js') < at('vault-page.js') && at('vault-page.js') < at('options.js'),
  'the PIN field, the client and the page load in that order, before options.js');

  const pageSource = read('extension/ui/vault-page.js');
  const ids = new Set([...pageSource.matchAll(/\bel\('([A-Za-z0-9]+)'\)/g)].map((m) => m[1]));
  for (const m of pageSource.matchAll(/\bon\('([A-Za-z0-9]+)'/g)) ids.add(m[1]);
  for (const m of pageSource.matchAll(/'(vaultTab[A-Z][a-z]+|vaultPinLength|vaultSetupLength)'/g)) ids.add(m[1]);
  // The PIN length buttons are named by a prefix and a length, in the setup
  // block (vaultSetupLength) and in the PIN dialog (vaultPinLength).
  for (const prefix of ['vaultPinLength', 'vaultSetupLength']) {
    ids.delete(prefix);
    for (const length of [6, 8]) ids.add(prefix + length);
  }
  const document = createDocument(SECTION);
  const missing = [...ids].filter((id) => !document.getElementById(id));
  check(ids.size > 60 && missing.length === 0, `every id the Vault page uses is in the section (${ids.size})${missing.length ? ': ' + missing.join(', ') : ''}`);
  const sectionIds = [...SECTION.matchAll(/\bid="([^"]+)"/g)].map((m) => m[1]);
  const twice = sectionIds.filter((id, i) => sectionIds.indexOf(id) !== i);
  check(twice.length === 0 && HTML.split('id="vault"').length === 2, 'ids in the section are unique');
  check(!/vx-/.test(SECTION), 'the section keeps none of the old Vault page\'s vx- classes');
  // Every PIN is typed into one box per digit (pin-input.js), each box a
  // masked password input, never type="tel".
  const pinSource = read('extension/ui/pin-input.js');
  check(!/type="tel"|'tel'/.test(SECTION + pinSource) && /box\.type = masked \? 'password' : 'text';/.test(pinSource)
      && /box\.maxLength = 1;/.test(pinSource) && /box\.className = 'pin-digit';/.test(pinSource)
      && /\.pin-digit \{/.test(read('extension/ui/options.css')) && !/\.pin-field\b/.test(read('extension/ui/options.css')),
  'PINs are typed into masked digit boxes');
  // pin-input.js keeps no list of rows: a language change relabels the rows
  // it finds in the document, so a row taken off the page, with any digits
  // left in it, is held nowhere.
  check(!/pinInputRows|new (Set|Map|WeakMap|WeakRef)\(/.test(pinSource)
      && /document\.querySelectorAll\('\.pin-input-container'\)/.test(pinSource),
  'pin-input.js keeps no list of rows and relabels the rows on the page');

  const options = read('extension/ui/options.js');
  check(!/VAULT_VIEWS|vx-path/.test(options), 'options.js holds none of the old Vault page');
  check(/vaultPage\.open\(\)/.test(options) && /vaultPage\.leave\(\)/.test(options) && /vaultPage\.init\(\)/.test(options),
    'options.js opens, leaves and starts the Vault page');
  const css = read('extension/ui/options.css');
  check(!/\.vx-/.test(css), 'options.css has no .vx-* rules left from the old Vault page');
  check(/#vault :is\(\.save-btn, \.test-btn, \.detail-btn, \.pin-length-btn, \.vault-link\) \{ min-height: 44px; \}/.test(css)
      && /\.pin-digit \{[^}]*width: 44px;[^}]*height: 52px;/.test(css), 'controls and the PIN digit boxes are at least 44px');
  check(/@media \(prefers-reduced-motion: reduce\) \{\s*\.pin-digit, \.pin-length-btn \{ transition: none; \}/.test(css),
    'the PIN digit boxes honour reduced motion');

  const background = readWorkerSource();
  const loads = background.match(/importScripts\(\s*'lib\/xmldom\.min\.js',[\s\S]*?\);/);
  const order = loads ? [...loads[0].matchAll(/'([^']+)'/g)].map((m) => m[1]) : [];
  check(JSON.stringify(order) === JSON.stringify([
    'lib/xmldom.min.js', 'lib/kdbxweb.min.js', 'lib/argon2.min.js', 'vault/site-match.js', 'vault/totp.js',
    'vault/vault-model.js', 'vault/kdbx-engine.js', 'vault/vault-store.js', 'vault/vault-keys.js', 'vault/vault-service.js',
    'vault/vault-fill.js',
  ]), 'background.js loads the vault libraries and modules in one call, in dependency order');
  check(background.indexOf("importScripts('config/secure-config.js')") >= 0
      && background.indexOf("importScripts('config/secure-config.js')") < background.indexOf("'lib/xmldom.min.js'"),
  'the vault loads after secure-config.js, which reads FSB 0.9.95\'s vault');
  const branch = background.match(/if \(port\.name === 'fsb-vault'\) \{[\s\S]*?\n  \}/);
  check(!!branch && /vault\.servePort\(port\)/.test(branch[0]) && /port\.disconnect\(\)/.test(branch[0]) && !/console\./.test(branch[0]),
    "background.js hands 'fsb-vault' ports to the vault and logs nothing about them");
  check(!/fsbImportLegacyVault|FSB_LEGACY_IMPORT_|case 'legacyVault(Import|Delete)'/.test(background),
    'the old Vault page actions are gone from background.js');
  // The three key names themselves are pinned by the allowlist in
  // tests/vault-no-onepassword.test.js.
  check(/const RETIRED_SIGN_IN_STORAGE_KEYS = \['fsb\w+', 'fsb\w+', 'fsb\w+'\];/.test(background)
      && /chrome\.storage\.local\.remove\(RETIRED_SIGN_IN_STORAGE_KEYS\)/.test(background)
      && /await clearRetiredSignInKeys\(\);/.test(background), 'the old Vault page\'s three storage keys are removed on install and update');
}

// ---- 2-4. States, the PIN boxes, Set Up Vault ---------------------------------

async function checkFirstSave() {
  console.log('\n--- checking, no vault, and Set Up Vault ---');
  const page = makePage();
  page.vaultPage.init();
  check(page.text('vaultStatusText') === 'Checking vault status...' && page.el('vaultPill').getAttribute('data-state') === 'connecting',
    'before the first answer the page says it is checking');
  await page.vaultPage.open();
  await page.idle();
  check(page.text('vaultPillText') === 'Not set up' && page.text('vaultStatusText') === 'No vault configured. Create one to protect saved credentials.',
    'with no vault: Not set up, and no vault configured');
  check(page.visible('vaultSetupState') && !page.visible('vaultLockedState') && !page.visible('vaultUnlockedState')
      && !page.visible('vaultItemsGroup') && !page.visible('legacyVaultPanel') && page.visible('vaultEmptyImportBtn')
      && page.text('vaultSetupBtn') === 'Set Up Vault', 'only Set Up Vault and Import .kdbx show');

  for (const id of ['vaultSetupPinInput', 'vaultSetupConfirmInput', 'vaultUnlockPinInput', 'legacyVaultPinInput',
    'vaultPinCurrentInput', 'vaultPinNewInput', 'vaultPinConfirmInput']) {
    const first = page.el(id);
    const boxes = pinBoxes(first);
    const row = first && first.parentNode;
    check(!!first && boxes.length === 6 && boxes[0] === first && row.className === 'pin-input-container' && row.getAttribute('role') === 'group'
        && boxes.every((box, i) => box.type === 'password' && box.inputMode === 'numeric' && box.autocomplete === 'off'
          && box.maxLength === 1 && box.className === 'pin-digit' && box.getAttribute('aria-label') === `Digit ${i + 1} of 6`),
    `${id}: six masked digit boxes, each labelled`);
  }
  // Each row is a group named by its visible label, so a screen reader tells
  // Enter PIN from Confirm PIN. label[for] named only the first box, and that
  // box's own "Digit 1 of 6" replaced it.
  for (const [id, name] of [['vaultSetupPinInput', 'Enter PIN'], ['vaultSetupConfirmInput', 'Confirm PIN'],
    ['vaultUnlockPinInput', 'Enter your PIN to unlock'], ['legacyVaultPinInput', 'Use the PIN from your old FSB vault'],
    ['vaultPinConfirmInput', 'Confirm PIN'], ['vaultExportPinInput', 'Enter your PIN to export']]) {
    const labelId = page.el(id).parentNode.getAttribute('aria-labelledby');
    const label = labelId ? page.el(labelId) : null;
    check(!!label && label.getAttribute('for') === id && page.text(labelId) === name,
      `${id}: the row is named by its label, "${name}"`);
  }

  check(page.pinLength('vaultSetupPinInput') === 6 && page.el('vaultSetupLength6').getAttribute('aria-pressed') === 'true',
    'six digits by default');
  await page.type('vaultSetupPinInput', '12ab3');
  check(page.pinValue('vaultSetupPinInput') === '123', 'the boxes keep digits only');
  check(page.document.activeElement === pinBoxes(page.el('vaultSetupPinInput'))[3], 'each digit moves on to the next box');
  const backspaceBox = pinBoxes(page.el('vaultSetupPinInput'))[3];
  backspaceBox.dispatchEvent(makeEvent('keydown', { key: 'Backspace' }));
  await page.idle();
  check(page.pinValue('vaultSetupPinInput') === '12' && page.document.activeElement === pinBoxes(page.el('vaultSetupPinInput'))[2],
    'Backspace in an empty box clears the digit before it');
  await page.click('vaultSetupBtn');
  check(page.text('vaultSetupError') === 'Enter all 6 digits' && page.visible('vaultSetupError'), 'a short PIN is refused');
  await page.type('vaultSetupPinInput', '135790');
  check(page.document.activeElement === page.el('vaultSetupConfirmInput'), 'a full PIN moves on to Confirm PIN');
  // Only the change that fills the row moves on: a digit corrected in the
  // full row moves to the next box and stays in the row.
  const setupBoxes = pinBoxes(page.el('vaultSetupPinInput'));
  setupBoxes[2].focus();
  setupBoxes[2].value = '9';
  setupBoxes[2].dispatchEvent(makeEvent('input'));
  await page.idle();
  check(page.pinValue('vaultSetupPinInput') === '139790' && page.document.activeElement === setupBoxes[3],
    'a digit corrected in a full row moves on to the next box, not to Confirm PIN');
  // A paste replaces the row from the box it lands in and empties the boxes
  // after it, so no old digit stays hidden behind the dots.
  const paste = (box, text) => {
    box.focus();
    box.dispatchEvent(makeEvent('paste', { clipboardData: { getData: () => text } }));
  };
  paste(setupBoxes[0], '99');
  await page.idle();
  check(page.pinValue('vaultSetupPinInput') === '99' && setupBoxes.slice(2).every((box) => box.value === '')
      && page.document.activeElement === setupBoxes[2], 'a short paste empties the boxes after it and does not move on');
  await page.type('vaultSetupPinInput', '135790');
  paste(setupBoxes[5], '246802');
  await page.idle();
  check(page.pinValue('vaultSetupPinInput') === '246802' && page.document.activeElement === setupBoxes[5],
    'a whole PIN pasted into the last box replaces the whole row');
  // A press on the box that has focus selects its digit, so the next digit
  // replaces it; a press on another box leaves that to its focus.
  let selections = 0;
  setupBoxes[5].select = () => { selections += 1; };
  setupBoxes[4].select = () => { selections += 100; };
  const pressFocused = makeEvent('mouseup');
  setupBoxes[5].dispatchEvent(pressFocused);
  const pressOther = makeEvent('mouseup');
  setupBoxes[4].dispatchEvent(pressOther);
  delete setupBoxes[5].select;
  delete setupBoxes[4].select;
  check(selections === 1 && pressFocused.defaultPrevented && !pressOther.defaultPrevented,
    'a press on the focused box keeps its digit selected');
  await page.type('vaultSetupPinInput', '135790');
  // A short Confirm PIN asks for the rest, from Enter or from the button,
  // and keeps the digits typed; only a full one that differs is a mismatch.
  await page.type('vaultSetupConfirmInput', '1357');
  const confirmBoxes = pinBoxes(page.el('vaultSetupConfirmInput'));
  await page.key(confirmBoxes[3], 'Enter');
  check(page.text('vaultSetupError') === 'Enter all 6 digits' && page.pinValue('vaultSetupConfirmInput') === '1357'
      && page.document.activeElement === confirmBoxes[4], 'Enter on a short Confirm PIN asks for every digit and keeps them');
  await page.type('vaultSetupConfirmInput', '');
  await page.click('vaultSetupBtn');
  check(page.text('vaultSetupError') === 'Enter all 6 digits' && page.pinValue('vaultSetupPinInput') === '135790',
    'Set Up Vault with Confirm PIN empty asks for every digit');
  await page.type('vaultSetupConfirmInput', '135791');
  check(page.portLog.every((entry) => entry.message.op !== 'setup'), 'nothing is sent before Set Up Vault');
  await page.click('vaultSetupBtn');
  check(page.text('vaultSetupError') === 'PINs do not match' && page.pinValue('vaultSetupConfirmInput') === ''
      && page.pinValue('vaultSetupPinInput') === '135790', 'PINs that differ are refused and the second is cleared');
  await page.click('vaultSetupLength8');
  check(page.pinLength('vaultSetupPinInput') === 8 && page.pinLength('vaultSetupConfirmInput') === 8
      && page.el('vaultSetupLength8').getAttribute('aria-pressed') === 'true', 'eight digits can be chosen');
  await page.click('vaultSetupLength6');
  const before = page.portLog.length;
  await setUpVault(page, '135790');
  check(page.portLog.slice(before).some((entry) => entry.from === 'page' && entry.message.op === 'setup' && entry.message.args.pin === '135790'),
    'the PIN goes to the vault over the port');
  check(page.lastToast() === 'Vault created' && page.text('vaultPillText') === 'Unlocked' && page.visible('vaultItemsGroup')
      && page.text('vaultSetupBtn') === 'Set Up Vault', 'Set Up Vault makes the vault, unlocked');
  check(['vaultSetupPinInput', 'vaultSetupConfirmInput'].every((id) => page.pinValue(id) === ''), 'the PIN boxes are cleared');
  check((await page.service.status()).pinLength === 6, 'a six-digit PIN');

  await page.click('vaultAddLoginBtn');
  check(page.visible('credentialModal') && page.text('credentialModalTitle') === 'Add login'
      && page.el('credModalAllowSubdomains').checked === false && !page.visible('credModalPasswordKeep'),
  'Add login opens the login form, Allow on subdomains unticked');

  await page.type('credModalDomain', 'example.com');
  await page.click('credentialModalSave');
  // A login needs something to sign in with: a password, or a PIN or
  // another field instead (docs/vault-login-types.md).
  check(page.text('credModalError') === 'Enter a password or another field' && page.visible('credentialModal'), 'a login needs a password or another field');
  await page.type('credModalOtp', 'not a key!');
  await page.type('credModalUsername', 'ann@example.com');
  await page.type('credModalPassword', 'pw-first-login');
  await page.click('credentialModalSave');
  check(page.text('credModalError') === 'That one-time code key is not valid', 'a bad one-time-code key is refused by the vault');
  check(page.el('credModalPassword').value === '', 'a refused save clears the password field');
  await page.type('credModalPassword', 'pw-first-login');
  await page.type('credModalOtp', 'JBSW Y3DP EHPK 3PXP');
  await page.type('credModalTitle', 'Example <b>"site"</b>');
  await page.click('credentialModalSave');
  check(!page.visible('credentialModal') && page.lastToast() === 'Credential saved', 'the login is saved');
  check(page.el('enableLogin').checked === true && page.visible('enableLoginAutoOn')
      && page.text('enableLoginAutoOn') === 'Auto-Login is on. FSB signs in with the logins you save.',
  'the first login turns Enable Auto-Login on and says so');
  check(page.chrome.storage.local.data.get('enableLogin') === true, 'the vault wrote the setting');
  check(page.text('vaultPillText') === 'Unlocked' && page.visible('vaultUnlockedState') && page.visible('vaultItemsGroup'),
    'the page is unlocked');
  const loginRows = rows(page, 'credentialsList');
  check(loginRows.length === 1 && loginRows[0].querySelector('.credential-card-domain').textContent === 'Example <b>"site"</b>'
      && loginRows[0].querySelector('.credential-card-username').textContent === 'ann@example.com'
      && loginRows[0].querySelector('.credential-card-domain').children.length === 0,
  'the row shows the title as text and the username');
  check(loginRows[0].textContent.includes('Exact domain') && loginRows[0].textContent.includes('One-time code'),
    'the row says it fills this host only and has a one-time code');
  const listed = JSON.parse(JSON.stringify(await page.service.listLogins({ forVaultPage: true }))).logins;
  check(listed.length === 1 && listed[0].exactOnly === true && listed[0].hasOneTimeCode === true, 'the vault saved it for this host only');
  check(page.text('vaultLoginCount') === '1', 'the Logins tab counts it');
  check(page.visible('vaultBackupNudge') && page.text('vaultBackupLine') === 'No backup yet', 'a new vault suggests a backup');
  check(page.el('vaultIdleLock').value === '0', 'the idle lock is off by default');
  check(!page.holds('pw-first-login') && !page.holds('135790') && !page.holds('JBSWY3DPEHPK3PXP') && !page.holds('JBSW Y3DP'),
    'no PIN, password or key is left in the DOM');
  check(page.sentMessages.length === 0, 'nothing went through runtime.sendMessage');
  return page;
}

async function checkCards(page) {
  console.log('\n--- cards ---');
  await page.click('vaultTabCards');
  check(page.visible('paymentMethodsEmpty') && page.text('paymentMethodsEmpty').includes('No saved cards yet'), 'no cards yet');
  await page.click('vaultAddCardBtn');
  check(page.visible('paymentMethodModal') && page.text('paymentMethodModalTitle') === 'Add card', 'Add card opens the card form');
  await fillCard(page, { number: '4242 4242 4242 4241', month: '12', year: '2030', holder: 'Ann Example' });
  check(page.text('paymentMethodCardBrand') === 'Visa', 'the brand shows as the number is typed');
  await page.click('paymentMethodModalSave');
  check(page.text('paymentMethodModalError') === 'Invalid card number', 'a number that fails the Luhn check is refused');
  await page.type('paymentMethodCardNumber', '4242 4242 4242 4242');
  await page.type('paymentMethodExpiryYear', '2025');
  await page.click('paymentMethodModalSave');
  check(page.text('paymentMethodModalError') === 'Card is expired or expiry is invalid', 'a past expiry is refused');
  await page.type('paymentMethodExpiryYear', '2030');
  await page.type('paymentMethodCardholderName', '');
  await page.click('paymentMethodModalSave');
  check(page.text('paymentMethodModalError') === 'Enter the card number, expiry and cardholder name', 'a card needs its holder');
  await page.type('paymentMethodCardholderName', 'Ann Example');
  await page.type('paymentMethodCvv', '12');
  await page.click('paymentMethodModalSave');
  check(page.text('paymentMethodModalError') === 'The security code must be 3 or 4 digits', 'a short security code is refused');
  await page.type('paymentMethodCvv', '');
  check(page.el('paymentMethodNumberKept').hidden === true, 'a new card has no saved number line');
  await page.click('paymentMethodModalSave');
  check(!page.visible('paymentMethodModal') && page.lastToast() === 'Payment method saved',
    'a card saves with no security code and no billing address');
  check(page.el('enableSavedPayments').checked === true && page.visible('enableSavedPaymentsAutoOn')
      && page.text('enableSavedPaymentsAutoOn') === 'Saved cards are on. FSB asks you before each fill.',
  'the first card turns Enable Saved Payment Methods on and says so');
  const cardRows = rows(page, 'paymentMethodsList');
  check(cardRows.length === 1 && cardRows[0].textContent.includes('•••• 4242') && cardRows[0].textContent.includes('12/30')
      && cardRows[0].textContent.includes('Visa') && cardRows[0].textContent.includes('Ann Example'),
  'the card row shows brand, last four, expiry and holder');
  check(!page.holds('4242424242424242') && !page.holds('4242 4242 4242 4242'), 'the card number is not in the DOM');

  console.log('\n--- editing a card ---');
  const id = cardRows[0].dataset.id;
  await page.click(cardRows[0].querySelectorAll('button')[1]);
  check(page.text('paymentMethodModalTitle') === 'Edit card' && page.el('paymentMethodCardNumber').value === ''
      && page.el('paymentMethodCvv').value === '' && page.el('paymentMethodCardholderName').value === 'Ann Example'
      && page.el('paymentMethodExpiryMonth').value === '12' && page.el('paymentMethodExpiryYear').value === '2030',
  'the edit form starts with the number and security code empty');
  check(page.visible('paymentMethodNumberKept') && page.text('paymentMethodNumberKept') === 'Saved number ends in 4242. Leave blank to keep it.',
    'it names the saved number by its last four');
  const sentBefore = page.portLog.length;
  await page.type('paymentMethodNickname', 'Work card');
  await page.type('paymentMethodCvv', '737');
  await page.click('paymentMethodModalSave');
  const update = page.portLog.slice(sentBefore).find((entry) => entry.from === 'page' && entry.message.op === 'updateCard');
  check(!!update && JSON.stringify(Object.keys(update.message.args.card).sort()) === JSON.stringify(['cvv', 'expectedModified', 'nickname']),
    'only the changed fields are sent');
  const details = JSON.parse(JSON.stringify(await page.service.resolveCard(id, (await page.service.describeCard(id)).revision))).details;
  check(details.cardNumber === '4242424242424242' && details.cvv === '737' && page.lastToast() === 'Payment method updated',
    'the saved number is kept and the security code is added');
  return page;
}

async function checkEditAndReveal(page) {
  console.log('\n--- editing a login ---');
  await page.click('vaultTabLogins');
  const row = rows(page, 'credentialsList')[0];
  const buttons = row.querySelectorAll('button');
  await page.click(buttons[1]);
  check(page.text('credentialModalTitle') === 'Edit login' && page.el('credModalDomain').value === 'https://example.com'
      && page.el('credModalUsername').value === 'ann@example.com' && page.el('credModalPassword').value === ''
      && page.el('credModalOtp').value === '', 'the edit form shows the saved values, with the password and key empty');
  check(page.visible('credModalPasswordKeep') && page.visible('credModalOtpKeep') && page.visible('credModalOtpRemoveRow'),
    'it says empty fields keep the saved password and key');
  const sentBefore = page.portLog.length;
  await page.type('credModalUsername', 'ann.b@example.com');
  await page.click('credentialModalSave');
  const update = page.portLog.slice(sentBefore).find((entry) => entry.from === 'page' && entry.message.op === 'updateLogin');
  check(!!update && JSON.stringify(Object.keys(update.message.args.login).sort()) === JSON.stringify(['expectedModified', 'username']),
    'only the username is sent');
  const login = JSON.parse(JSON.stringify(await page.service.resolveLogin('https://example.com/login'))).login;
  check(login.username === 'ann.b@example.com' && login.password === 'pw-first-login' && /^\d{6}$/.test(login.oneTimeCode || ''),
    'the password and one-time-code key are kept');

  // Notes often hold recovery codes: they leave the page with the form.
  await page.click(rows(page, 'credentialsList')[0].querySelectorAll('button')[1]);
  await page.type('credModalNotes', 'Recovery codes: 8842-1190');
  await page.click('credentialModalSave');
  check(!page.visible('credentialModal') && !page.holds('8842-1190'), 'saved notes are not left in the closed form');
  await page.click(rows(page, 'credentialsList')[0].querySelectorAll('button')[1]);
  check(page.el('credModalNotes').value === 'Recovery codes: 8842-1190', 'the edit form shows the saved notes');
  await page.click('credentialModalCancel');
  check(page.el('credModalNotes').value === '' && !page.holds('8842-1190'), 'and Cancel clears them from the page');

  console.log('\n--- showing a password needs the PIN again ---');
  const showButton = rows(page, 'credentialsList')[0].querySelectorAll('button')[0];
  await page.click(showButton);
  check(page.visible('vaultPinModal') && page.text('vaultPinModalTitle') === 'Enter your PIN to show it'
      && page.visible('vaultPinCurrentGroup') && !page.visible('vaultPinNewGroup') && !page.visible('vaultPinLengthGroup')
      && page.text('vaultPinSubmit') === 'Show', 'Show asks for the PIN');
  // The PIN dialog submits when the PIN is complete; Enter right after
  // must not send it again (that would count a second wrong try).
  const revealsBefore = page.portLog.filter((entry) => entry.from === 'page' && entry.message.op === 'reveal').length;
  await page.type('vaultPinCurrentInput', '000000');
  await page.key('vaultPinCurrentInput', 'Enter');
  const reveals = page.portLog.filter((entry) => entry.from === 'page' && entry.message.op === 'reveal').length - revealsBefore;
  check(page.text('vaultPinError') === 'Wrong PIN · tries left: 4' && !page.holds('pw-first-login') && reveals === 1
      && (await page.service.status()).attemptsLeft === 4,
  'a wrong PIN shows nothing and counts one try, however it is submitted');
  await page.type('vaultPinCurrentInput', '135790');
  const slot = rows(page, 'credentialsList')[0].querySelector('.vault-secret');
  check(!page.visible('vaultPinModal') && slot.textContent === 'pw-first-login' && slot.hidden === false,
    'the right PIN shows the password');
  check(![...slot.attributes.values()].some((value) => value.includes('pw-first-login'))
      && page.domStrings().filter((value) => value.includes('pw-first-login')).length === 1,
  'only as text, in one place');
  await page.advance(9000);
  check(slot.textContent === 'pw-first-login', 'it stays for a while');
  await page.advance(1500);
  check(slot.textContent === '' && slot.hidden === true && !page.holds('pw-first-login'), 'and is gone after 10 seconds');
  check((await page.service.status()).attemptsLeft === 5, 'the right PIN reset the count');

  await page.click('vaultTabCards');
  await page.click(rows(page, 'paymentMethodsList')[0].querySelectorAll('button')[0]);
  await page.type('vaultPinCurrentInput', '135790');
  await page.click('vaultPinSubmit');
  check(rows(page, 'paymentMethodsList')[0].querySelector('.vault-secret').textContent === '4242424242424242', 'the card number can be shown too');
  page.vaultPage.leave();
  check(!page.holds('4242424242424242'), 'leaving the section hides it at once');
  await page.click('vaultTabLogins');
  return page;
}

// A login's more fields (docs/vault-login-types.md): added with Add field,
// edited with secret values left empty, removed, and shown one at a time.
async function checkMoreFields(page) {
  console.log('\n--- more fields on a login ---');
  const extraRows = () => Array.from(page.el('credModalExtraList').children);
  const sent = (op, from) => page.portLog.slice(from).filter((entry) => entry.from === 'page' && entry.message.op === op).pop();
  await page.click('vaultAddLoginBtn');
  check(page.visible('credModalExtras') && extraRows().length === 0, 'the login form offers More fields, empty at first');
  await page.type('credModalDomain', 'bank.example');
  await page.select('credModalAddField', 'pin');
  await page.select('credModalAddField', 'answer');
  const [pinRow, answerRow] = extraRows();
  check(extraRows().length === 2 && page.el('credModalAddField').value === ''
      && pinRow.querySelector('input').type === 'password' && answerRow.querySelectorAll('input').length === 2,
  'Add field adds a PIN row and a security question row (question and answer), and reads "Add field" again');
  await page.type(pinRow.querySelector('input'), '4321');
  await page.click('credentialModalSave');
  check(page.text('credModalError') === 'Give this field a name' && page.visible('credentialModal'), 'a security question needs its question');
  const [question, answer] = answerRow.querySelectorAll('input');
  await page.type(question, 'First school?');
  await page.type(answer, 'Hill Road');
  await page.select('credModalAddField', 'pin');
  const duplicate = extraRows()[2];
  await page.type(duplicate.querySelector('input'), '6789');
  await page.click('credentialModalSave');
  check(page.visible('credentialModal') && page.text('credModalError') === 'Another field already has this name',
    'two PIN rows keep the editor open with a duplicate-name error');
  await page.click(duplicate.querySelector('.credential-action-btn'));
  const before = page.portLog.length;
  await page.click('credentialModalSave');
  const save = sent('saveLogin', before);
  check(!!save && !('password' in save.message.args.login)
      && JSON.stringify(save.message.args.login.fields) === '[{"role":"pin","value":"4321"},{"role":"answer","value":"Hill Road","name":"First school?"}]',
  'a login with no password saves, with its PIN and answer');
  check(!page.visible('credentialModal') && !page.holds('4321') && !page.holds('Hill Road'), 'and the form leaves no secret on the page');
  const row = Array.from(rows(page, 'credentialsList')).find((node) => node.textContent.includes('bank.example'));
  const links = Array.from(row.querySelectorAll('.vault-link')).map((node) => node.textContent);
  const chipWords = Array.from(row.querySelectorAll('.vault-chip')).map((node) => node.textContent);
  const answerLink = row.querySelector('.vault-extra-shows').querySelectorAll('.vault-link')[1];
  check(chipWords.includes('PIN') && chipWords.includes('Answer') && JSON.stringify(links) === '["Show PIN","Show answer"]'
      && answerLink.title === 'First school?' && answerLink.parentNode.parentNode === row && row.classList.contains('has-extras'),
  'its row has a short chip per kind of field, and Show for each secret one on a line of its own; an answer names its question in the tooltip');

  await page.click(row.querySelector('.credential-card-actions').querySelectorAll('button')[1]);
  const edited = extraRows();
  check(edited.length === 2 && edited.every((node) => node.querySelector('input[type="password"]').value === '')
      && edited.every((node) => node.textContent.includes('Leave blank to keep the saved value')),
  'Edit lists the fields with their secret values empty');
  const unchanged = page.portLog.length;
  await page.click('credentialModalSave');
  check(!('fields' in sent('updateLogin', unchanged).message.args.login), 'saving with nothing changed sends no field');

  await page.click(Array.from(rows(page, 'credentialsList')).find((node) => node.textContent.includes('bank.example')).querySelector('.credential-card-actions').querySelectorAll('button')[1]);
  await page.click(extraRows()[1].querySelector('.credential-action-btn'));
  const removal = page.portLog.length;
  await page.click('credentialModalSave');
  check(JSON.stringify(sent('updateLogin', removal).message.args.login.fields) === '[{"remove":true,"name":"First school?"}]',
    'Remove field removes it');

  const showPin = Array.from(rows(page, 'credentialsList')).find((node) => node.textContent.includes('bank.example')).querySelector('.vault-link');
  await page.click(showPin);
  await page.type('vaultPinCurrentInput', '135790');
  const slot = Array.from(rows(page, 'credentialsList')).find((node) => node.textContent.includes('bank.example')).querySelector('.vault-secret');
  check(slot.textContent === 'PIN: 4321', 'Show PIN asks for the vault PIN, then shows the site\'s PIN with its name');
  await page.advance(10500);
  check(!page.holds('4321'), 'and takes it away again');
  // The list as the tests after this one expect it.
  await page.click(Array.from(rows(page, 'credentialsList')).find((node) => node.textContent.includes('bank.example')).querySelector('.credential-card-actions').querySelectorAll('button')[2]);
  await page.click('vaultConfirmOk');
  check(!Array.from(rows(page, 'credentialsList')).some((node) => node.textContent.includes('bank.example')), 'the login with more fields is deleted again');
}

// A failed save used to empty every password box in the form, including a
// saved plain field whose Hide box was just ticked. The next Save read that
// empty box as cleared and deleted the field.
async function checkFailedSaveKeepsPlainField(page) {
  console.log('\n--- a failed save keeps a saved plain field ---');
  const extraRows = () => Array.from(page.el('credModalExtraList').children);
  const inputs = (node) => Array.from(node.querySelectorAll('input'));
  const named = (node, suffix) => inputs(node).find((input) => input.id && input.id.endsWith(suffix));
  const sent = (op, from) => page.portLog.slice(from).filter((entry) => entry.from === 'page' && entry.message.op === op).pop();
  const loginRow = () => Array.from(rows(page, 'credentialsList')).find((node) => node.textContent.includes('member.example'));
  await page.click('vaultAddLoginBtn');
  await page.type('credModalDomain', 'member.example');
  await page.select('credModalAddField', 'other');
  await page.type(named(extraRows()[0], 'Name'), 'Member number');
  await page.type(named(extraRows()[0], 'Value'), 'M-2231');
  await page.click('credentialModalSave');
  check(!page.visible('credentialModal') && !!loginRow(), 'a login with one plain field saves');

  await page.click(loginRow().querySelector('.credential-card-actions').querySelectorAll('button')[1]);
  const saved = extraRows()[0];
  check(named(saved, 'Value').value === 'M-2231' && named(saved, 'Value').type === 'text', 'Edit shows the plain value');
  await page.click(inputs(saved).find((input) => input.type === 'checkbox'));
  check(named(saved, 'Value').type === 'password', 'Hide turns it into a password box');
  // A second field named like one of KeePass's own, which the vault refuses.
  await page.select('credModalAddField', 'other');
  const refusedRow = extraRows()[1];
  await page.type(named(refusedRow, 'Name'), 'Notes');
  await page.type(named(refusedRow, 'Value'), 'kept elsewhere');
  await page.click('credentialModalSave');
  check(page.visible('credentialModal') && page.text('credModalError') === 'This name is kept for KeePass\'s own fields',
    'the vault refuses the save: ' + page.text('credModalError'));
  check(named(saved, 'Value').value === 'M-2231', 'the saved plain field keeps its value after the failed save');

  await page.click(refusedRow.querySelector('.credential-action-btn'));
  const retry = page.portLog.length;
  await page.click('credentialModalSave');
  const update = sent('updateLogin', retry);
  const fields = update ? update.message.args.login.fields || [] : null;
  check(!page.visible('credentialModal') && Array.isArray(fields) && !fields.some((field) => field.remove),
    'the retry saves and removes nothing: ' + JSON.stringify(fields));
  const login = JSON.parse(JSON.stringify(await page.service.resolveLogin('https://member.example/'))).login;
  const member = login && (login.fields || []).find((field) => field.name === 'Member number');
  check(!!member && member.value === 'M-2231' && member.secret === true, 'the field is kept, now hidden: ' + JSON.stringify(member));

  await page.click(loginRow().querySelector('.credential-card-actions').querySelectorAll('button')[2]);
  await page.click('vaultConfirmOk');
  check(!loginRow(), 'the login is deleted again');
}

async function checkSearchDeleteLock(page) {
  console.log('\n--- search and delete ---');
  await page.click('vaultAddLoginBtn');
  await addLogin(page, { site: 'shop.example.org', username: 'bo', password: 'pw-shop', allowSubdomains: true });
  check(rows(page, 'credentialsList').length === 2 && page.el('enableLoginAutoOn').hidden === false, 'a second login is saved');
  const shop = JSON.parse(JSON.stringify(await page.service.listLogins({ forVaultPage: true }))).logins.find((l) => l.username === 'bo');
  check(shop && shop.exactOnly === false, 'Allow on subdomains saves it for subdomains too');
  await page.type('credentialSearch', 'SHOP');
  const visibleRows = rows(page, 'credentialsList').filter((row) => !row.hidden);
  check(visibleRows.length === 1 && visibleRows[0].textContent.includes('bo'), 'search filters by site, title and username');
  await page.type('credentialSearch', 'nothing like it');
  check(page.visible('vaultSearchEmpty'), 'a search with no match says so');
  await page.type('credentialSearch', '');
  const shopRow = rows(page, 'credentialsList').find((row) => row.textContent.includes('bo'));
  const deleteButton = shopRow.querySelectorAll('button')[2];
  await page.click(deleteButton);
  check(page.visible('vaultConfirmModal') && page.text('vaultConfirmBody').includes('shop.example.org')
      && page.document.activeElement === page.el('vaultConfirmCancel'), 'Delete asks first, with Cancel focused');
  await page.click('vaultConfirmCancel');
  check(!page.visible('vaultConfirmModal') && page.document.activeElement === deleteButton && rows(page, 'credentialsList').length === 2,
    'Cancel closes the dialog, deletes nothing, and focus returns to the button that opened it');
  await page.click(deleteButton);
  await page.click('vaultConfirmOk');
  check(!page.visible('vaultConfirmModal') && page.lastToast() === 'Credential deleted' && rows(page, 'credentialsList').length === 1,
    'the login is deleted');

  console.log('\n--- idle lock ---');
  await page.select('vaultIdleLock', '15');
  check((await page.service.status()).idleLockMinutes === 15, 'the idle lock can be set');
  await page.select('vaultIdleLock', '0');

  console.log('\n--- lock, unlock and the wrong-PIN pause ---');
  await page.click('vaultLockBtn');
  check(page.text('vaultPillText') === 'Locked' && page.text('vaultStatusText') === 'Vault is locked.' && page.visible('vaultLockedState')
      && !page.visible('vaultItemsGroup') && rows(page, 'credentialsList').length === 0, 'Lock locks the vault and clears the list');
  check(page.lastToast() === 'Vault locked' && page.text('vaultLockBtn') === 'Lock Vault', 'Lock Vault says the vault is locked');
  check(page.pinLength('vaultUnlockPinInput') === 6 && page.visible('vaultForgotPinBtn') && page.text('vaultUnlockBtn') === 'Unlock Vault',
    'six digit boxes, Unlock Vault and Forgot PIN');
  await page.type('vaultUnlockPinInput', '135');
  page.vaultPage.leave();
  check(page.pinValue('vaultUnlockPinInput') === '', 'leaving the section clears a partly typed PIN');
  for (let i = 0; i < 5; i += 1) {
    await page.type('vaultUnlockPinInput', '111111');
    if (page.el('vaultUnlockPinInput').value) await page.click('vaultUnlockBtn');
  }
  check(page.text('vaultPillText') === 'Paused' && /^Too many tries · wait (29|30) s$/.test(page.text('vaultStatusText'))
      && page.el('vaultUnlockPinInput').disabled && page.el('vaultUnlockBtn').disabled, 'five wrong PINs pause unlocking with a countdown');
  await page.advance(10000);
  check(/^Too many tries · wait (19|20) s$/.test(page.text('vaultStatusText')), 'the countdown runs');
  await page.advance(21000);
  check(page.text('vaultPillText') === 'Locked' && !page.el('vaultUnlockPinInput').disabled, 'then unlocking is open again');
  // A wrong PIN typed elsewhere (the on-page sheet, the side panel) goes to
  // the vault directly. After five, the next one pauses for 60 s, and the
  // open page shows it without a try of its own or a reload.
  check(JSON.parse(JSON.stringify(await page.service.unlock('222222'))).retryAfterMs === 60000, 'a wrong PIN typed elsewhere starts a 60 s pause');
  await page.idle();
  await page.advance(200);
  check(page.text('vaultPillText') === 'Paused' && /^Too many tries · wait (59|60) s$/.test(page.text('vaultStatusText'))
      && page.el('vaultUnlockPinInput').disabled && page.el('vaultUnlockBtn').disabled,
    'the open page shows that pause at once, with its countdown');
  await page.advance(61000);
  check(page.text('vaultPillText') === 'Locked' && !page.el('vaultUnlockPinInput').disabled, 'and opens again when it ends');
  await page.type('vaultUnlockPinInput', '135790');
  check(page.text('vaultPillText') === 'Unlocked' && rows(page, 'credentialsList').length === 1, 'the last digit unlocks on its own');
  check(page.pinValue('vaultUnlockPinInput') === '' && page.lastToast() === 'Vault unlocked' && page.text('vaultUnlockBtn') === 'Unlock Vault',
    'the PIN boxes are cleared, and the page says the vault is unlocked');

  console.log('\n--- Change PIN ---');
  await page.click('vaultChangePinBtn');
  check(page.text('vaultPinModalTitle') === 'Change PIN' && page.visible('vaultPinCurrentGroup') && page.visible('vaultPinNewGroup')
      && page.text('vaultPinCurrentLabel') === 'Current PIN' && page.text('vaultPinNewLabel') === 'New PIN', 'Change PIN asks for both');
  check(page.el('vaultPinCurrentInput').parentNode.getAttribute('aria-labelledby') === 'vaultPinCurrentLabel'
      && page.el('vaultPinNewInput').parentNode.getAttribute('aria-labelledby') === 'vaultPinNewLabel',
  'the rows are named by their labels, so they read "Current PIN" and "New PIN" as the labels do');
  await page.type('vaultPinCurrentInput', '999999');
  check(page.document.activeElement === page.el('vaultPinNewInput'), 'a complete current PIN moves on to the new one');
  const changesBefore = page.portLog.filter((entry) => entry.from === 'page' && entry.message.op === 'changePin').length;
  await page.click('vaultPinLength8');
  await page.type('vaultPinNewInput', '24681357');
  await page.type('vaultPinConfirmInput', '2468');
  await page.click('vaultPinSubmit');
  check(page.text('vaultPinError') === 'Enter all 8 digits' && page.pinValue('vaultPinConfirmInput') === '2468'
      && page.portLog.filter((entry) => entry.from === 'page' && entry.message.op === 'changePin').length === changesBefore,
  'a short Confirm PIN in Change PIN asks for every digit, keeps them, and sends nothing');
  // The last digit submits; an Enter at once, before the answer, must not.
  const confirmField = page.el('vaultPinConfirmInput');
  confirmField.value = '24681357';
  confirmField.dispatchEvent(makeEvent('input'));
  confirmField.dispatchEvent(makeEvent('keydown', { key: 'Enter' }));
  await page.idle();
  await page.advance(THINK_MS);
  const changes = page.portLog.filter((entry) => entry.from === 'page' && entry.message.op === 'changePin').length - changesBefore;
  check(page.text('vaultPinError') === 'Wrong PIN · tries left: 4' && changes === 1 && (await page.service.status()).attemptsLeft === 4,
    'a wrong current PIN is refused, once, even with Enter pressed after the last digit');
  await page.type('vaultPinCurrentInput', '135790');
  await choosePin(page, '24681357', 8);
  check(!page.visible('vaultPinModal') && page.lastToast() === 'PIN changed' && (await page.service.status()).pinLength === 8,
    'the PIN changes to eight digits');
  await page.click('vaultLockBtn');
  check(page.pinLength('vaultUnlockPinInput') === 8, 'the unlock boxes follow the new length');
  await page.type('vaultUnlockPinInput', '24681357');
  check(page.text('vaultPillText') === 'Unlocked', 'the new PIN unlocks');

  console.log('\n--- Delete vault and Forgot PIN ---');
  await page.click('vaultDeleteBtn');
  check(page.text('vaultConfirmTitle') === 'Delete vault'
      && page.text('vaultConfirmBody') === 'Delete your vault? Entries that will be deleted from this browser: 2. Export a .kdbx file first if you want to keep them.',
  'Delete vault names how many entries go');
  await page.click('vaultConfirmCancel');
  check(!page.visible('vaultConfirmModal') && page.text('vaultPillText') === 'Unlocked', 'Cancel keeps it');
  await page.click('vaultLockBtn');
  await page.click('vaultForgotPinBtn');
  check(page.text('vaultConfirmTitle') === 'Reset your vault?' && page.text('vaultConfirmBody').startsWith("FSB can't recover a forgotten PIN.")
      && page.text('vaultConfirmOk') === 'Delete everything and reset', 'Forgot PIN offers a reset, and says what it deletes');
  await page.click('vaultConfirmOk');
  check(page.lastToast() === 'Vault reset' && page.text('vaultPillText') === 'Not set up' && page.visible('vaultSetupState'),
    'the reset leaves no vault, and Set Up Vault');
  check(page.sentMessages.length === 0 && !page.holds('24681357') && !page.holds('135790'), 'no PIN left anywhere on the page');
}

// ---- 8. FSB 0.9.95's vault ------------------------------------------------------

async function checkLegacy() {
  console.log("\n--- FSB 0.9.95's vault ---");
  const page = makePage({ fixture: MIXED });
  await page.open();
  const legacy = JSON.parse(JSON.stringify(await page.service.status())).legacy;
  check(page.text('vaultStatusText') === 'Your old FSB vault is waiting' && page.visible('legacyVaultPanel') && !page.visible('vaultSetupState'),
    'the earlier vault waits');
  check(page.text('legacyVaultSummaryText') === `Logins in your old FSB vault: ${legacy.logins}. Cards: ${legacy.cards}. Enter its PIN to move them into the new vault. The PIN stays the same.`
      && page.visible('legacyVaultPinGroup') && page.pinLength('legacyVaultPinInput') === 4, 'its PIN has four digit boxes');
  await page.type('legacyVaultPinInput', '0000');
  await page.click('legacyVaultMoveBtn');
  check(page.text('legacyVaultError') === 'Wrong PIN · tries left: 4', 'a wrong PIN is refused');
  await page.type('legacyVaultPinInput', MIXED.secret);
  await page.click('legacyVaultMoveBtn');
  const status = JSON.parse(JSON.stringify(await page.service.status()));
  check(status.state === 'unlocked' && status.pinLength === 4 && page.text('vaultPillText') === 'Unlocked', 'the old PIN unlocks the new vault');
  check(page.visible('legacyVaultDoneRow') && /^(Moved logins: \d+, cards: \d+\. The old vault is erased\.|Items moved: \d+\. Items that could not be read stay in the old vault: \d+\.)$/.test(page.text('legacyVaultSummaryText')),
    'the panel says what moved');
  check(page.visible('vaultPinNudge') && page.text('vaultPinNudgeText') === 'Your PIN has 4 digits, which is easy to guess. Choose a longer one.',
    'a four-digit PIN gets the nudge to choose a longer one');
  check(page.el('enableLogin').checked && page.el('enableSavedPayments').checked && page.visible('enableLoginAutoOn') && page.visible('enableSavedPaymentsAutoOn'),
    'converted logins and cards turn both switches on');
  check(page.visible('vaultBackupNudge'), 'and the page suggests a backup');
  check(!page.domStrings().some((value) => /\b(cred_|payment_method_)/.test(value)), 'no storage key reaches the page');
  const secrets = MIXED.expected.logins.map((login) => login.password).concat(MIXED.expected.cards.map((card) => card.cardNumber));
  // Short values (security codes, the PIN) also occur in placeholders such
  // as 1234 5678 9012 3456, so for them no text or field may equal them.
  const short = MIXED.expected.cards.map((card) => card.cvv).concat([MIXED.secret]);
  check(secrets.every((secret) => !page.holds(secret)) && !page.domStrings().some((value) => short.includes(value.trim())),
    'no converted secret or PIN is in the DOM');
  await page.click('vaultLockBtn');
  check(!page.visible('legacyVaultPanel') && !page.visible('legacyVaultDoneRow'), 'Lock takes the moved-items report away with it');
  await page.type('vaultUnlockPinInput', MIXED.secret);
  check(page.text('vaultPillText') === 'Unlocked' && !page.visible('legacyVaultDoneRow') && page.visible('legacyVaultPanel')
      && page.text('legacyVaultSummaryText').startsWith('Logins still in your old FSB vault: '),
  'and an unlock that moves nothing more brings no report back: the panel offers what is left in the old vault');
  await page.click('vaultPinNudgeBtn');
  check(page.text('vaultPinModalTitle') === 'Change PIN' && page.pinLength('vaultPinCurrentInput') === 4, 'the nudge opens Change PIN');
  await page.type('vaultPinCurrentInput', MIXED.secret);
  await choosePin(page, '975310');
  check(page.lastToast() === 'PIN changed' && !page.visible('vaultPinNudge'), 'a longer PIN ends the nudge');
}

async function checkLegacyPauseAndLeave() {
  console.log("\n--- the old vault's panel: a wrong-PIN pause, leaving, and a reset ---");
  const page = makePage({ fixture: MIXED });
  await page.open();
  await page.type('legacyVaultPinInput', '00');
  page.vaultPage.leave();
  check(page.pinValue('legacyVaultPinInput') === '', "leaving the section clears a partly typed PIN of the old vault");
  for (let i = 0; i < 5; i += 1) {
    await page.type('legacyVaultPinInput', '0000');
    if (!page.el('legacyVaultMoveBtn').disabled) await page.click('legacyVaultMoveBtn');
  }
  check(/^Too many tries · wait (29|30) s$/.test(page.text('legacyVaultError')) && page.el('legacyVaultMoveBtn').disabled
      && page.el('legacyVaultPinInput').disabled, 'five wrong PINs pause the panel: Move them and the field are off');
  await page.advance(10000);
  check(/^Too many tries · wait (19|20) s$/.test(page.text('legacyVaultError')), 'and the wait counts down');
  await page.advance(21000);
  check(!page.el('legacyVaultMoveBtn').disabled && !page.el('legacyVaultPinInput').disabled && !page.visible('legacyVaultError'),
    'then the panel takes a PIN again');
  await page.type('legacyVaultPinInput', MIXED.secret);
  await page.click('legacyVaultMoveBtn');
  check(page.visible('legacyVaultDoneRow'), 'the right PIN moves the old vault');
  await page.click('vaultDeleteBtn');
  await page.click('vaultConfirmOk');
  check(page.text('vaultPillText') === 'Not set up' && !page.visible('legacyVaultDoneRow')
      && page.text('legacyVaultSummaryText').startsWith('Logins in your old FSB vault: '),
  'Delete vault takes the report away too: the panel offers what is left in the old vault');
}

async function checkKeptSixDigitPin() {
  console.log('\n--- a six-digit PIN kept from the earlier vault ---');
  const storage = JSON.parse(read('tests/fixtures/legacy-vault/storage.json'));
  const page = makePage({ local: storage.pinVault, extensionId: 'test-extension-id' });
  await page.open();
  const status = JSON.parse(JSON.stringify(await page.service.status()));
  if (status.state !== 'legacy' || !status.legacy || status.legacy.pinLength !== 6) {
    check(false, 'storage.json holds a six-digit earlier vault');
    return;
  }
  await page.type('legacyVaultPinInput', storage.pin);
  await page.click('legacyVaultMoveBtn');
  check(page.text('vaultPillText') === 'Unlocked'
      && page.text('vaultPinNudgeText') === 'Your PIN came from your old FSB vault, which may have left copies on this device. Choose a new one.',
  'a kept six-digit PIN gets the nudge to choose a new one');
}

// ---- Other states, through a stand-in client ------------------------------------

function standInClient(replies) {
  const calls = [];
  const call = (op, args) => {
    calls.push({ op, args: args || {} });
    const reply = typeof replies[op] === 'function' ? replies[op](args || {}) : replies[op];
    return Promise.resolve(JSON.parse(JSON.stringify(reply || { ok: false, errorCode: 'vault_unavailable' })));
  };
  const client = { calls, call, onChange() {} };
  for (const op of ['status', 'lock', 'reset', 'acknowledgeRestore', 'listLogins', 'listCards', 'legacySummary']) client[op] = () => call(op);
  client.unlock = (pin) => call('unlock', { pin });
  client.setIdleLock = (minutes) => call('setIdleLock', { minutes });
  return client;
}

async function checkOtherStates() {
  console.log('\n--- unavailable, a file that will not open, and the restore notice ---');
  {
    const client = standInClient({ status: { ok: false, errorCode: 'vault_unavailable' } });
    const page = makePage({ client });
    await page.open();
    check(page.text('vaultPillText') === 'Unavailable' && page.text('vaultStatusText') === 'Unable to reach vault service'
        && page.visible('vaultUnavailableState') && !page.visible('vaultResetBrokenBtn'), 'a worker that does not answer: Try again');
    client.status = () => Promise.resolve({ ok: true, state: 'none' });
    await page.click('vaultRetryBtn');
    check(page.text('vaultPillText') === 'Not set up', 'Try again reads the state again');
  }
  {
    const client = standInClient({ status: { ok: true, state: 'unavailable', storageError: { code: 'vault_storage_error', reason: 'corrupt', recoverable: false } } });
    const page = makePage({ client });
    await page.open();
    check(page.text('vaultStatusText') === "FSB can't open the vault on this device." && page.visible('vaultResetBrokenBtn'),
      'a vault file that cannot be opened offers a reset');
  }
  {
    const savedAt = Date.UTC(2026, 10, 29, 18, 30, 0);
    const client = standInClient({
      status: { ok: true, state: 'unlocked', pinLength: 6, counts: { logins: 0, cards: 0 }, storageError: { code: 'vault_storage_error', recoverable: true, restoredAt: savedAt } },
      listLogins: { ok: true, logins: [] },
      listCards: { ok: true, cards: [] },
      acknowledgeRestore: { ok: true },
    });
    const page = makePage({ client });
    await page.open();
    check(page.visible('vaultRestoreNotice') && page.text('vaultRestoreText').startsWith('FSB restored the copy of your vault saved on ')
        && page.text('vaultRestoreText').endsWith('. Changes made after it were lost.'), 'a restored copy is announced, with its date');
    client.status = () => Promise.resolve({ ok: true, state: 'unlocked', pinLength: 6, counts: { logins: 0, cards: 0 } });
    await page.click('vaultRestoreAckBtn');
    check(client.calls.some((entry) => entry.op === 'acknowledgeRestore') && !page.visible('vaultRestoreNotice'), 'Got it acknowledges it');
  }
  {
    const client = standInClient({ status: { ok: true, state: 'blocked', pinLength: 6, retryAfterMs: 61000 } });
    const page = makePage({ client });
    await page.open();
    check(page.text('vaultPillText') === 'Paused' && page.text('vaultStatusText') === 'Too many tries · wait 61 s'
        && page.el('vaultUnlockPinInput').disabled, 'a paused vault counts down');
    check(page.el('vaultStatusText').getAttribute('aria-live') === 'off', 'and the seconds are not read out every second');
  }
  {
    // An imported vault also holds notes and entries in its Recycle Bin.
    const client = standInClient({
      status: { ok: true, state: 'unlocked', pinLength: 6, lastExportAt: 1, changesSinceExport: 0, counts: { logins: 1, cards: 1, other: 3, recycleBin: 2, total: 7 } },
      listLogins: { ok: true, logins: [] },
      listCards: { ok: true, cards: [] },
    });
    const page = makePage({ client });
    await page.open();
    await page.click('vaultDeleteBtn');
    check(page.text('vaultConfirmBody') === 'Delete your vault? Entries that will be deleted from this browser: 7. Export a .kdbx file first if you want to keep them.',
      'Delete vault counts every entry it deletes, notes and the Recycle Bin included');
  }
}

// ---- 9-10. Switches from elsewhere, Spanish ----------------------------------------

async function checkSwitchesAndSpanish() {
  console.log('\n--- a switch turned on elsewhere, and Spanish ---');
  const page = makePage({ locale: 'es' });
  await page.open();
  check(page.text('vaultPillText') === 'Sin configurar'
      && page.text('vaultStatusText') === 'No hay una bóveda configurada. Crea una para proteger las credenciales guardadas.',
  'the states render in Spanish');
  check(page.el('vaultSetupPinInput').getAttribute('aria-label') === 'Dígito 1 de 6', 'and so do the digit boxes');
  await page.click('vaultSetupBtn');
  check(page.text('vaultSetupError') === 'Introduce los 6 dígitos', 'Set Up Vault checks the PIN in Spanish');
  await setUpVault(page, '135790');
  await page.click('vaultChangePinBtn');
  check(page.text('vaultPinModalTitle') === 'Cambiar PIN' && page.text('vaultPinCurrentLabel') === 'PIN actual', 'the PIN dialog renders in Spanish');
  await page.key(page.document.body, 'Escape');
  check(!page.visible('vaultPinModal'), 'Escape closes a dialog');
  page.storageListeners.forEach((fn) => fn({ enableLogin: { oldValue: false, newValue: true } }, 'local'));
  check(page.el('enableLogin').checked === true, 'the Auto-Login switch follows a change made elsewhere');
}

async function checkSwitchesSaveAtOnce() {
  console.log('\n--- the two switches save at once, with no AI provider set up ---');
  const options = read('extension/ui/options.js');
  const formInputs = options.slice(options.indexOf('const formInputs = ['), options.indexOf('];', options.indexOf('const formInputs = [')));
  const saved = options.slice(options.indexOf('function saveSettings() {'), options.indexOf('chrome.storage.local.set(sealed,', options.indexOf('function saveSettings() {')));
  check(formInputs.length > 0 && !/enableLogin|enableSavedPayments/.test(formInputs.replace(/\/\/.*$/gm, ''))
      && saved.length > 0 && !/^\s*enable(Login|SavedPayments):/m.test(saved),
  "the control panel's Save, which waits for an AI provider, neither waits on nor writes the vault switches");

  const page = makePage();
  await page.open();
  // A login saved somewhere else (the frame on a site, the side panel):
  // the page says so the next time it reads the vault.
  await page.service.setup('135790');
  await page.service.saveLogin('https://example.com', { username: 'ann', password: 'pw-1' });
  await page.vaultPage.refresh();
  await page.idle();
  check(page.el('enableLogin').checked === true && page.visible('enableLoginAutoOn') && !page.visible('enableSavedPaymentsAutoOn'),
    'a first login saved elsewhere turns Auto-Login on, and the page says so');
  await page.click('enableLogin');
  check(page.chrome.storage.local.data.get('enableLogin') === false && !page.visible('enableLoginAutoOn'),
    'turning it off is saved at once, and the line goes');
  await page.service.saveLogin('https://second.example', { username: 'bo', password: 'pw-2' });
  await page.vaultPage.refresh();
  await page.idle();
  check(page.chrome.storage.local.data.get('enableLogin') === false && page.el('enableLogin').checked === false
      && !page.visible('enableLoginAutoOn'), 'and it stays off through the next save and read');
  await page.click('enableSavedPayments');
  check(page.chrome.storage.local.data.get('enableSavedPayments') === true, 'turning a switch on is saved at once too');
  page.storageListeners.forEach((fn) => fn({ enableSavedPayments: { oldValue: true, newValue: false } }, 'local'));
  check(page.el('enableSavedPayments').checked === false, 'and the switch follows one turned off elsewhere');
}

(async () => {
  checkWiring();
  const page = await checkFirstSave();
  await checkCards(page);
  await checkEditAndReveal(page);
  await checkMoreFields(page);
  await checkFailedSaveKeepsPlainField(page);
  await checkSearchDeleteLock(page);
  await checkLegacy();
  await checkLegacyPauseAndLeave();
  await checkKeptSixDigitPin();
  await checkOtherStates();
  await checkSwitchesAndSpanish();
  await checkSwitchesSaveAtOnce();
  console.log(`\nvault-options-page: ${passed} passed, ${failed} failed`);
  if (failed > 0) process.exit(1);
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
