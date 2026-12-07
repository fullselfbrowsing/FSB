/**
 * The Vault page of FSB's control panel (#vault in ui/control_panel.html):
 * window.fsbVaultPage.
 *
 * It shows the vault's state and runs every vault action through
 * fsbVaultClient (vault/vault-page-client.js), one port call each. The
 * states follow status().state:
 *   checking     before the first answer;
 *   none         nothing to set up: Add login or Add card asks for a PIN
 *                first (Choose a PIN, 6 or 8 digits), then opens the form;
 *                Import .kdbx asks for it once the file is open;
 *   legacy       FSB's earlier vault waits: its PIN (or its passphrase, or
 *                nothing for logins saved before it had a PIN) moves the
 *                entries into a new vault;
 *   locked       one masked PIN field, Unlock, and Forgot PIN (a reset);
 *   unlocked     Lock, Change PIN, Delete vault, the idle lock, Import
 *                .kdbx, Export .kdbx, the groups agents may use, and the
 *                logins and cards with search, Add, Edit, Delete and Show;
 *   blocked      too many wrong PINs: a countdown, then locked again;
 *   unavailable  the vault cannot be reached or read: Try again, and a
 *                reset when its file cannot be opened.
 *
 * Import (through fsbVaultIo, vault/vault-io-page.js): the person picks a
 * .kdbx file, types its password and picks a key file if it has one; the
 * file opens on this page, a preview lists what it holds, which settings
 * importing turns on, and which of its groups agents may use (all but the
 * Recycle Bin at first; turning a group off turns off the groups inside
 * it), and Import sends the service worker a transfer copy. Export: a
 * password FSB suggests (shown so the person can write it down, dashes
 * included, and never put in the clipboard) or their own of at least
 * MIN_EXPORT_PASSWORD characters, an optional key file, and the PIN
 * again; the service worker makes the file and the page saves it. The
 * export becomes the last backup only once every file it brought is
 * saved (exportSaved); closing with its key file unsaved warns first.
 *
 * Secrets: PINs, passwords, one-time-code keys, notes, card numbers and
 * security codes are read from their fields only to send them, and the
 * fields are cleared when a call ends or a form closes. So are a login's
 * more fields (a site's PIN, a memorable word, an answer): the edit form
 * lists them with secret values left empty, and Show reveals one at a
 * time, after the PIN (docs/vault-login-types.md). Edit forms start
 * with the secret fields empty, and an empty field keeps what is saved.
 * Show asks for the PIN again and puts the value on the page for SHOW_MS,
 * as text (never in an attribute), with no copy to the clipboard. An
 * import's database password is cleared once the file is opened, and the
 * suggested export password when the dialog closes.
 *
 * Copy: every English string is in COPY and resolves to a catalog key
 * through the control panel's exact maps. Text is written with fsbUiSet,
 * so a language change rewrites it; what people saved (titles, user
 * names, sites) is written as it is. Errors are shown from errorCode and
 * reason, never from the service's English error text.
 *
 * Uses options.js's fsbUiLine, fsbUiSet, fsbUiExactKey and showToast,
 * createPinInput (pin-input.js), fsbVaultClient and fsbVaultIo. options.js
 * calls init() once, open() when the Vault section is shown and leave()
 * when another one is.
 */
(function initFsbVaultPage(root) {
  'use strict';

  const COPY = Object.freeze({
    checking: 'Checking vault status...',
    noVault: 'No vault configured. Create one to protect saved credentials.',
    oldWaiting: 'Your old FSB vault is waiting',
    locked: 'Vault is locked.',
    unlocked: 'Vault unlocked for this session.',
    wait: 'Too many tries · wait $SECONDS$ s',
    unreachable: 'Unable to reach vault service',
    cantOpen: "FSB can't open the vault on this device.",
    pillNotSetUp: 'Not set up',
    pillLocked: 'Locked',
    pillUnlocked: 'Unlocked',
    pillPaused: 'Paused',
    pillUnavailable: 'Unavailable',
    restored: 'FSB restored the copy of your vault saved on $DATE$. Changes made after it were lost.',
    shortPin: 'Your PIN has 4 digits, which is easy to guess. Choose a longer one.',
    keptPin: 'Your PIN came from your old FSB vault, which may have left copies on this device. Choose a new one.',
    lastBackup: 'Last backup: $DATE$',
    noBackup: 'No backup yet',
    legacyPin: 'Logins in your old FSB vault: $LOGINS$. Cards: $CARDS$. Enter its PIN to move them into the new vault. The PIN stays the same.',
    legacyPassphrase: 'Logins in your old FSB vault: $LOGINS$. Cards: $CARDS$. Enter its passphrase to move them into the new vault, then choose a PIN.',
    legacyPlain: 'Logins in your old FSB vault: $LOGINS$. Move them into the new vault, then choose a PIN.',
    legacyMergePin: 'Logins still in your old FSB vault: $LOGINS$. Cards: $CARDS$. Enter its PIN to add them to this vault.',
    legacyMergePassphrase: 'Logins still in your old FSB vault: $LOGINS$. Cards: $CARDS$. Enter its passphrase to add them to this vault.',
    legacyMergePlain: 'Logins still in your old FSB vault: $LOGINS$. Add them to this vault.',
    legacyMoved: 'Moved logins: $LOGINS$, cards: $CARDS$. The old vault is erased.',
    legacyPartly: 'Items moved: $MOVED$. Items that could not be read stay in the old vault: $KEPT$.',
    legacyFailed: 'Your old FSB vault could not be moved yet. Nothing was lost; try again.',
    legacyDamaged: "Your old FSB vault is damaged, so FSB can't read it.",
    legacyDeleteTitle: 'Delete old vault',
    legacyDeleteBody: 'Delete the old FSB vault? Logins that will be lost: $LOGINS$. Cards: $CARDS$.',
    legacyDeleted: 'Old vault deleted',
    enterPassphrase: 'Enter the passphrase of your old FSB vault',
    moveThem: 'Move them',
    noUsername: 'No username',
    exactDomain: 'Exact domain',
    anywhereOnSite: 'Anywhere on site',
    sharedSite: '$COUNT$ for this site',
    oneTimeCode: 'One-time code',
    hiddenFromAgents: 'Hidden from agents',
    showPassword: 'Show password',
    hidePassword: 'Hide password',
    showCardNumber: 'Show card number',
    edit: 'Edit',
    remove: 'Delete',
    card: 'Card',
    expiry: 'Exp $MONTH$/$YEAR$',
    unknownBrand: 'Unknown',
    addLogin: 'Add login',
    editLogin: 'Edit login',
    addCard: 'Add card',
    editCard: 'Edit card',
    website: 'Enter a website, such as example.com',
    enterPassword: 'Enter a password',
    badOtp: 'That one-time code key is not valid',
    loginSaved: 'Credential saved',
    loginUpdated: 'Credential updated',
    loginDeleted: 'Credential deleted',
    loginDeleteBody: 'Delete saved credential for "$DOMAIN$"? This cannot be undone.',
    cardRequired: 'Enter the card number, expiry and cardholder name',
    badCardNumber: 'Invalid card number',
    badExpiry: 'Card is expired or expiry is invalid',
    badCvv: 'The security code must be 3 or 4 digits',
    numberKept: 'Saved number ends in $LAST4$. Leave blank to keep it.',
    cvvKept: 'Leave blank to keep the saved code',
    cardSaved: 'Payment method saved',
    cardUpdated: 'Payment method updated',
    cardDeleted: 'Payment method deleted',
    cardDeleteBody: 'Delete this payment method? This cannot be undone.',
    choosePin: 'Choose a PIN',
    changePin: 'Change PIN',
    showWithPin: 'Enter your PIN to show it',
    enterPin: 'Enter PIN',
    currentPin: 'Current PIN',
    newPin: 'New PIN',
    createVault: 'Create vault',
    setUpVault: 'Set Up Vault',
    creating: 'Creating...',
    unlockVault: 'Unlock Vault',
    unlocking: 'Unlocking...',
    vaultUnlocked: 'Vault unlocked',
    vaultLocked: 'Vault locked',
    show: 'Show',
    allDigits: 'Enter all $COUNT$ digits',
    pinsDiffer: 'PINs do not match',
    wrongPin: 'Wrong PIN · tries left: $COUNT$',
    wrongPassphrase: 'Wrong passphrase · tries left: $COUNT$',
    vaultCreated: 'Vault created',
    pinChanged: 'PIN changed',
    resetTitle: 'Reset your vault?',
    resetBody: "FSB can't recover a forgotten PIN. Resetting deletes every login, card and one-time code in this vault. If you exported a .kdbx file, you can import it afterwards.",
    resetConfirm: 'Delete everything and reset',
    vaultReset: 'Vault reset',
    deleteVault: 'Delete vault',
    deleteVaultBody: 'Delete your vault? Entries that will be deleted from this browser: $COUNT$. Export a .kdbx file first if you want to keep them.',
    vaultDeleted: 'Vault deleted',
    conflict: 'This item changed since you opened it. Open it again.',
    gone: 'That item is no longer in your vault.',
    notSaved: 'FSB could not save that. Nothing changed.',
    failed: 'Something went wrong. Nothing changed.',
    done: 'Done',
    cancel: 'Cancel',
    open: 'Open',
    importIt: 'Import',
    opening: 'Opening the database...',
    importing: 'Importing...',
    exporting: 'Exporting...',
    importCounts: 'Logins: $LOGINS$. Cards: $CARDS$. One-time codes: $CODES$.',
    importOther: 'Other entries, such as notes: $COUNT$. FSB keeps them and never fills them.',
    importExisting: 'Already in your vault: $COUNT$. FSB keeps the newer copy of each, and the older one in its history.',
    importNoWebsite: 'Without a website: $COUNT$. FSB fills them once you add one.',
    importHidden: 'Hidden from browser extensions in KeePassXC: $COUNT$. FSB never lists or fills them.',
    importBinKept: 'In the Recycle Bin: $COUNT$. FSB keeps them and never lists or fills them.',
    importBinSkipped: 'In the Recycle Bin: $COUNT$. FSB leaves them out.',
    importDone: 'Import done. Added: $ADDED$. Updated: $UPDATED$. Unchanged: $UNCHANGED$.',
    topLevel: 'Not in a group',
    topLevelMerge: 'Not in a group, here or in your vault',
    groupEntries: 'Entries: $COUNT$',
    turnsOnBoth: 'Importing turns on Auto-Login and Saved Payment Methods.',
    turnsOnLogin: 'Importing turns on Auto-Login.',
    turnsOnCards: 'Importing turns on Saved Payment Methods.',
    tooManyItems: 'This file holds more entries or groups than FSB can import.',
    tooManyGroupsOff: "FSB can't keep this many groups turned off. Turn fewer off, then try again.",
    unnamedGroup: 'Unnamed group',
    groupsSaved: 'Groups saved',
    badKey: "Wrong password or key file. Databases that need a YubiKey can't be opened in FSB.",
    badKeyFile: "That key file can't be read.",
    notKdbx: 'This file is not a KeePass database.',
    twofish: "This database uses Twofish encryption, which FSB can't open. In KeePassXC, switch it to AES-256 or ChaCha20, save, and try again.",
    unsupported: "This database uses settings FSB can't read. In KeePassXC, save it with the default encryption settings, then try again.",
    kdfLimits: "This database's key settings need more memory or time than FSB allows. In KeePassXC, lower them under Database Settings, then try again.",
    kdfLanes: 'This database asks for more threads (Parallelism) than FSB allows. In KeePassXC, set Parallelism to $MAX$ or fewer under Database Settings, then try again.',
    tooLarge: 'This file is too large. FSB imports files up to $SIZE$ MB.',
    damaged: "This database is damaged, so FSB can't read it.",
    cantOpenHere: 'FSB could not open the database on this page. Reload the page and try again.',
    exportSaveFirst: 'Save the password first, then tick the box.',
    passwordTooShort: 'Use at least $COUNT$ characters',
    passwordsDiffer: 'The passwords do not match',
    exportDone: 'Saved to your downloads: look for $FILE$. Entries in it: $COUNT$.',
    keyFileUnsaved: "The .kdbx file can't be opened without its key file. Save the key file first, or close again to leave without it.",
    exportTooLarge: 'This vault is too large for FSB to export in one file.',
    rolePin: 'PIN',
    roleIdentifier: 'Customer or account number',
    roleMemorable: 'Memorable word',
    roleAnswer: 'Security question',
    roleBirthdate: 'Date of birth',
    rolePostcode: 'Postcode',
    roleOther: 'Other',
    question: 'Question',
    answer: 'Answer',
    fieldName: 'Field name',
    fieldValue: 'Value',
    hideValue: 'Hide this value',
    removeField: 'Remove field',
    keepValue: 'Leave blank to keep the saved value',
    showField: 'Show $NAME$',
    enterSomething: 'Enter a password or another field',
    needFieldName: 'Give this field a name',
    needFieldValue: 'Enter a value for each new field',
    duplicateName: 'Another field already has this name',
    reservedName: "This name is kept for KeePass's own fields",
    tooManyFields: 'A login holds up to 20 more fields',
    badBirthdate: 'Enter the date of birth',
    chipIdentifier: 'ID',
    chipMemorable: 'Word',
    chipBirthdate: 'Birth date',
    chipOther: 'Field',
    showAnswer: 'Show answer',
  });

  // A login's more fields: the copy for each role, which roles are secret
  // whatever the person chooses, and the most a login holds
  // (FsbVaultModel.MAX_EXTRA_FIELDS).
  const ROLE_COPY = Object.freeze({
    pin: 'rolePin', identifier: 'roleIdentifier', memorable: 'roleMemorable', answer: 'roleAnswer',
    birthdate: 'roleBirthdate', postcode: 'rolePostcode', other: 'roleOther',
  });
  // A login row's chips: one short word for each kind of more field.
  const CHIP_COPY = Object.freeze({
    pin: 'rolePin', identifier: 'chipIdentifier', memorable: 'chipMemorable', answer: 'answer',
    birthdate: 'chipBirthdate', postcode: 'rolePostcode', other: 'chipOther',
  });
  // KeePass field names are independent of the translated role labels.
  const PRESET_NAMES = Object.freeze({
    identifier: 'Customer number', pin: 'PIN', memorable: 'Memorable word', birthdate: 'Date of birth', postcode: 'Postcode',
  });
  const SECRET_ROLES = Object.freeze(['pin', 'memorable', 'answer']);
  const DEFAULT_SECRET_ROLES = Object.freeze(['pin', 'memorable', 'answer', 'birthdate', 'postcode']);
  const MAX_EXTRA_FIELDS = 20;
  const MAX_SHOWN_NAME = 24;

  // How long Show keeps a value on the page.
  const SHOW_MS = 10000;
  // The backup nudge returns after this many changes, or this long after
  // the last export once anything changed.
  const BACKUP_AFTER_CHANGES = 10;
  const BACKUP_AFTER_MS = 30 * 24 * 60 * 60 * 1000;
  const NEW_PIN_LENGTHS = Object.freeze([6, 8]);
  const IDLE_LOCK_CHOICES = Object.freeze(['0', '5', '15', '60', '240']);
  const BRAND_NAMES = Object.freeze({
    visa: 'Visa', mastercard: 'Mastercard', amex: 'Amex', discover: 'Discover', diners: 'Diners Club', jcb: 'JCB',
  });
  const AUTO_ON_SETTINGS = Object.freeze(['enableLogin', 'enableSavedPayments']);
  // Cleared whenever a dialog closes (the old vault's passphrase is cleared
  // with that panel, by clearLegacyFields).
  const SECRET_FIELDS = Object.freeze([
    'credModalPassword', 'credModalOtp', 'credModalNotes', 'paymentMethodCardNumber', 'paymentMethodCvv',
    'vaultImportPassword', 'vaultExportPassword', 'vaultExportPasswordConfirm',
  ]);
  // The shortest export password a person may choose:
  // FsbKdbxEngine.MIN_EXPORT_PASSWORD_LENGTH.
  const MIN_EXPORT_PASSWORD = 14;
  // Deeper groups are drawn at this indent.
  const MAX_GROUP_INDENT = 6;
  const MODALS = Object.freeze(['credentialModal', 'paymentMethodModal', 'vaultPinModal', 'vaultConfirmModal',
    'vaultImportModal', 'vaultExportModal', 'vaultGroupsModal']);
  const LIVE_ATTRIBUTES = Object.freeze(['data-i18n-live', 'data-i18n-en', 'data-i18n-subs', 'data-i18n-shown']);

  const state = {
    initialized: false,
    status: null,
    reachable: true,
    logins: [],
    cards: [],
    listed: false,
    tab: 'logins',
    query: '',
    blockedUntil: 0,
    countdown: null,
    backupNudge: false,
    legacyStage: 'ask',
    legacyResult: null,
    shown: null,
    secretSlots: new Map(),
    modal: null,
    pinModal: null,
    newPinLength: 6,
    setupPinLength: 6,
    settingUp: false,
    loginEdit: null,
    // The more-field rows of the open login form.
    loginExtras: [],
    cardEdit: null,
    confirm: null,
    refreshing: null,
    refreshAgain: false,
    changeTimer: null,
    pins: {},
    importOpener: null,
    io: null,
    exportFlow: null,
    groupsEdit: null,
  };

  // ---- Small helpers --------------------------------------------------------

  function client() {
    return root.fsbVaultClient;
  }

  function el(id) {
    return document.getElementById(id);
  }

  function show(node, visible) {
    if (node) node.hidden = !visible;
  }

  // FSB's own copy, rewritten on a language change.
  function say(node, english, subs) {
    if (node) fsbUiSet(node, english, subs);
  }

  // Text that is not FSB's copy (a title, a user name, a brand), shown as
  // it is even when it reads like a catalog string.
  function writePlain(node, text) {
    if (!node) return;
    for (const name of LIVE_ATTRIBUTES) node.removeAttribute(name);
    node.textContent = text;
  }

  // An attribute holding FSB's copy, with the key apply() follows.
  function sayAttr(node, attr, english) {
    if (!node) return;
    node.setAttribute(attr, fsbUiLine(english));
    const key = typeof fsbUiExactKey === 'function' ? fsbUiExactKey(english) : null;
    if (key) node.setAttribute('data-i18n-attr', attr + ':' + key);
    else node.removeAttribute('data-i18n-attr');
  }

  function toast(english, type) {
    if (typeof showToast === 'function') showToast(english, type || 'success');
  }

  function make(tag, className) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    return node;
  }

  function seconds(ms) {
    return String(Math.max(1, Math.ceil((Number(ms) || 0) / 1000)));
  }

  function count(value) {
    const number = Number(value);
    return String(Number.isFinite(number) && number > 0 ? Math.floor(number) : 0);
  }

  function formatDate(ms) {
    const lang = (document.documentElement && document.documentElement.lang) || undefined;
    try {
      return new Date(ms).toLocaleString(lang, { dateStyle: 'medium', timeStyle: 'short' });
    } catch (_error) {
      return new Date(ms).toISOString();
    }
  }

  function setBusy(node, busy) {
    if (node) node.disabled = !!busy;
  }

  function syncSelect(select) {
    if (select && typeof select._fsbSyncLabel === 'function') select._fsbSyncLabel();
  }

  // ---- Errors -------------------------------------------------------------

  // The copy for a failed call: [english, subs].
  function errorCopy(result, context) {
    const code = result && result.errorCode;
    const reason = result && result.reason;
    const opts = context || {};
    switch (code) {
      case 'vault_bad_pin':
        if (result.attemptsLeft > 0) return [opts.passphrase ? COPY.wrongPassphrase : COPY.wrongPin, { count: count(result.attemptsLeft) }];
        return [COPY.wait, { seconds: seconds(result.retryAfterMs) }];
      case 'vault_unlock_throttled':
        return [COPY.wait, { seconds: seconds(result.retryAfterMs) }];
      case 'invalid_request':
        if (reason === 'empty') return [COPY.enterSomething];
        if (reason === 'fieldName') return [COPY.needFieldName];
        if (reason === 'fieldDuplicate') return [COPY.duplicateName];
        if (reason === 'fieldReserved') return [COPY.reservedName];
        if (reason === 'fieldCount') return [COPY.tooManyFields];
        if (reason === 'fieldValue') return [COPY.needFieldValue];
        if (reason === 'pin') return [COPY.allDigits, { count: String(opts.pinLength || 6) }];
        if (reason === 'passphrase') return [COPY.enterPassphrase];
        if (reason === 'url') return [COPY.website];
        if (reason === 'password' && opts.exportPassword) return [COPY.passwordTooShort, { count: String(MIN_EXPORT_PASSWORD) }];
        if (reason === 'password') return [COPY.enterPassword];
        if (reason === 'otp') return [COPY.badOtp];
        if (reason === 'cardNumber') return [COPY.badCardNumber];
        if (reason === 'expiry') return [COPY.badExpiry];
        if (reason === 'cvv') return [COPY.badCvv];
        if (reason === 'groups') return [COPY.tooManyGroupsOff];
        if (reason === 'entryIds' || reason === 'groupIds') return [COPY.tooManyItems];
        return [COPY.failed];
      case 'vault_import_unsupported':
        return [reason === 'too_large' ? COPY.tooLarge : COPY.notSaved, reason === 'too_large' ? { size: importSizeMb() } : undefined];
      case 'vault_export_too_large':
        return [COPY.exportTooLarge];
      case 'vault_locked':
        return [COPY.locked];
      case 'vault_conflict':
        return [COPY.conflict];
      case 'credential_not_found':
      case 'payment_method_not_found':
        return [COPY.gone];
      case 'vault_storage_error':
        return [reason === 'legacy_damaged' ? COPY.legacyDamaged : COPY.notSaved];
      case 'vault_unavailable':
      case 'untrusted_sender':
        return [COPY.unreachable];
      default:
        return [COPY.failed];
    }
  }

  function showError(node, result, context) {
    const [english, subs] = errorCopy(result, context);
    say(node, english, subs);
    show(node, true);
  }

  function showCopyError(node, english, subs) {
    say(node, english, subs);
    show(node, true);
  }

  function hideError(node) {
    if (!node) return;
    show(node, false);
    writePlain(node, '');
  }

  // A failed call that means the page shows an old state: the vault was
  // locked, made, deleted or paused somewhere else meanwhile.
  function staleView(result) {
    const code = result && result.errorCode;
    return code === 'vault_locked' || code === 'vault_exists' || code === 'vault_not_configured'
      || code === 'vault_new_pin_required' || (result && result.retryAfterMs > 0);
  }

  // A failed call stopped by a wrong-PIN pause: remember when it ends.
  function notePause(result) {
    if (result && result.retryAfterMs > 0 && (result.errorCode === 'vault_bad_pin' || result.errorCode === 'vault_unlock_throttled')) {
      state.blockedUntil = Date.now() + result.retryAfterMs;
    }
  }

  // ---- State --------------------------------------------------------------

  function viewState() {
    const status = state.status;
    if (!status) return state.reachable ? 'checking' : 'unavailable';
    if (status.state === 'blocked') return 'blocked';
    if (status.state === 'locked' && state.blockedUntil > Date.now()) return 'blocked';
    return status.state;
  }

  function legacyInfo() {
    const legacy = state.status && state.status.legacy;
    return legacy && legacy.present ? legacy : null;
  }

  // Every entry the vault holds: logins, cards, notes and anything an
  // imported file brought, its Recycle Bin included.
  function entryCount() {
    const counts = (state.status && state.status.counts) || {};
    const total = Number(counts.total);
    return Number.isFinite(total) && total > 0 ? Math.floor(total) : (Number(counts.logins) || 0) + (Number(counts.cards) || 0);
  }

  function needsBackup() {
    const status = state.status;
    if (!status || status.state !== 'unlocked') return false;
    if (state.backupNudge) return true;
    const items = entryCount();
    if (!status.lastExportAt) return items > 0;
    const changes = Number(status.changesSinceExport) || 0;
    return changes >= BACKUP_AFTER_CHANGES || (changes > 0 && Date.now() - status.lastExportAt > BACKUP_AFTER_MS);
  }

  // ---- Refresh ------------------------------------------------------------

  /** Reads the status (and the lists when unlocked), then renders. */
  function refresh() {
    if (state.refreshing) {
      state.refreshAgain = true;
      return state.refreshing;
    }
    state.refreshing = (async () => {
      do {
        state.refreshAgain = false;
        const vault = client();
        const status = vault ? await vault.status() : null;
        if (status && status.ok) {
          state.status = status;
          state.reachable = true;
          const wait = Number(status.retryAfterMs) || 0;
          if (status.state === 'blocked') state.blockedUntil = Date.now() + wait;
          // Tries of the old vault's PIN are paced too (status gives that
          // wait for an open vault while the old one waits behind a PIN),
          // so its panel (before the vault exists, or merging into an open
          // one) waits out a pause too.
          else if (status.state === 'legacy' || status.state === 'unlocked') state.blockedUntil = wait > 0 ? Date.now() + wait : 0;
          else if (status.state !== 'locked') state.blockedUntil = 0;
        } else {
          state.status = null;
          state.reachable = false;
        }
        if (vault && state.status && state.status.state === 'unlocked') {
          const [logins, cards] = await Promise.all([vault.listLogins(), vault.listCards()]);
          state.logins = logins && logins.ok && Array.isArray(logins.logins) ? logins.logins : [];
          state.cards = cards && cards.ok && Array.isArray(cards.cards) ? cards.cards : [];
          state.listed = !!(logins && logins.ok && cards && cards.ok);
        } else {
          state.logins = [];
          state.cards = [];
          state.listed = false;
        }
        render();
        if (state.status) showAutoOn(state.status.autoOn);
      } while (state.refreshAgain);
    })().finally(() => {
      state.refreshing = null;
    });
    return state.refreshing;
  }

  function refreshSoon() {
    if (state.changeTimer) clearTimeout(state.changeTimer);
    state.changeTimer = setTimeout(() => {
      state.changeTimer = null;
      refresh();
    }, 100);
  }

  // ---- Rendering ----------------------------------------------------------

  const PILLS = Object.freeze({
    checking: ['connecting', ''],
    none: ['disconnected', COPY.pillNotSetUp],
    legacy: ['disconnected', COPY.pillNotSetUp],
    locked: ['connecting', COPY.pillLocked],
    blocked: ['disconnected', COPY.pillPaused],
    unlocked: ['connected', COPY.pillUnlocked],
    unavailable: ['disconnected', COPY.pillUnavailable],
  });

  function render() {
    const view = viewState();
    const pill = PILLS[view] || PILLS.checking;
    const pillNode = el('vaultPill');
    if (pillNode) pillNode.setAttribute('data-state', pill[0]);
    say(el('vaultPillText'), pill[1]);
    renderStatusLine(view);
    show(el('vaultSetupState'), view === 'none');
    show(el('vaultLockedState'), view === 'locked' || view === 'blocked');
    show(el('vaultUnlockedState'), view === 'unlocked');
    show(el('vaultUnavailableState'), view === 'unavailable');
    renderRestoreNotice();
    renderLocked(view);
    renderUnlocked(view);
    renderLegacy(view);
    renderItems(view);
    runCountdown(view);
  }

  function storageBroken() {
    const error = state.status && state.status.storageError;
    return !!(state.status && state.status.state === 'unavailable' && error && error.recoverable !== true);
  }

  function renderStatusLine(view) {
    const node = el('vaultStatusText');
    // The countdown rewrites this line every second; screen readers hear
    // the pause once, from the error under the PIN field.
    if (node) node.setAttribute('aria-live', view === 'blocked' ? 'off' : 'polite');
    switch (view) {
      case 'none': say(node, COPY.noVault); break;
      case 'legacy': say(node, COPY.oldWaiting); break;
      case 'locked': say(node, COPY.locked); break;
      case 'blocked': say(node, COPY.wait, { seconds: seconds(state.blockedUntil - Date.now()) }); break;
      case 'unlocked': say(node, COPY.unlocked); break;
      case 'unavailable': say(node, storageBroken() ? COPY.cantOpen : COPY.unreachable); break;
      default: say(node, COPY.checking);
    }
    show(el('vaultResetBrokenBtn'), view === 'unavailable' && storageBroken());
  }

  function renderRestoreNotice() {
    const error = state.status && state.status.storageError;
    const visible = !!(error && error.recoverable === true);
    show(el('vaultRestoreNotice'), visible);
    if (visible) say(el('vaultRestoreText'), COPY.restored, { date: formatDate(error.restoredAt || 0) });
  }

  function renderLocked(view) {
    const pin = state.pins.unlock;
    if (!pin || (view !== 'locked' && view !== 'blocked')) return;
    const length = (state.status && state.status.pinLength) || 6;
    pin.setDigitCount(length);
    pin.setDisabled(view === 'blocked');
    setBusy(el('vaultUnlockBtn'), view === 'blocked');
  }

  function renderUnlocked(view) {
    if (view !== 'unlocked') return;
    const status = state.status;
    const nudge = el('vaultPinNudge');
    if (status.pinLength === 4) {
      say(el('vaultPinNudgeText'), COPY.shortPin);
      show(nudge, true);
    } else if (status.legacyPinKept === true) {
      say(el('vaultPinNudgeText'), COPY.keptPin);
      show(nudge, true);
    } else {
      show(nudge, false);
    }
    show(el('vaultBackupNudge'), needsBackup());
    const line = el('vaultBackupLine');
    if (status.lastExportAt) say(line, COPY.lastBackup, { date: formatDate(status.lastExportAt) });
    else say(line, COPY.noBackup);
    const idle = el('vaultIdleLock');
    if (idle) {
      const value = String(Number(status.idleLockMinutes) || 0);
      idle.value = IDLE_LOCK_CHOICES.indexOf(value) >= 0 ? value : '0';
      syncSelect(idle);
    }
  }

  // Counts a wrong-PIN pause down: in the status line while the vault is
  // paused, or in the old-vault panel's error line while that panel waits.
  function runCountdown(view) {
    const legacy = legacyPaused(view);
    if (view !== 'blocked' && !legacy) {
      if (state.countdown) clearInterval(state.countdown);
      state.countdown = null;
      return;
    }
    if (state.countdown) return;
    state.countdown = setInterval(() => {
      if (state.blockedUntil - Date.now() <= 0) {
        clearInterval(state.countdown);
        state.countdown = null;
        state.blockedUntil = 0;
        if (legacy) hideError(el('legacyVaultError'));
        refresh();
        return;
      }
      if (legacy) showCopyError(el('legacyVaultError'), COPY.wait, { seconds: seconds(state.blockedUntil - Date.now()) });
      else renderStatusLine('blocked');
    }, 1000);
  }

  // ---- The earlier vault --------------------------------------------------

  function renderLegacy(view) {
    const panel = el('legacyVaultPanel');
    const legacy = legacyInfo();
    const stage = state.legacyStage;
    const visible = stage === 'done' || (!!legacy && (view === 'legacy' || view === 'unlocked'));
    show(panel, visible);
    if (!visible) return;
    show(el('legacyVaultActions'), stage === 'ask');
    show(el('legacyVaultProgress'), stage === 'moving');
    show(el('legacyVaultDoneRow'), stage === 'done');
    const summary = el('legacyVaultSummaryText');
    if (stage === 'done') {
      show(el('legacyVaultPinGroup'), false);
      show(el('legacyVaultPassphraseGroup'), false);
      const result = state.legacyResult || {};
      const converted = result.converted || {};
      const kept = (Number(result.unreadable) || 0) + (Number(result.notConverted) || 0);
      if (kept > 0) {
        say(summary, COPY.legacyPartly, { moved: count((converted.logins || 0) + (converted.cards || 0)), kept: count(kept) });
      } else {
        say(summary, COPY.legacyMoved, { logins: count(converted.logins), cards: count(converted.cards) });
      }
      return;
    }
    if (!legacy) return;
    const merge = view === 'unlocked';
    const subs = { logins: count(legacy.logins), cards: count(legacy.cards) };
    if (!legacy.pinProtected) say(summary, merge ? COPY.legacyMergePlain : COPY.legacyPlain, subs);
    else if (legacy.passphrase) say(summary, merge ? COPY.legacyMergePassphrase : COPY.legacyPassphrase, subs);
    else say(summary, merge ? COPY.legacyMergePin : COPY.legacyPin, subs);
    const usesPin = legacy.pinProtected && !legacy.passphrase;
    show(el('legacyVaultPinGroup'), usesPin && stage === 'ask');
    show(el('legacyVaultPassphraseGroup'), legacy.pinProtected && legacy.passphrase && stage === 'ask');
    if (usesPin && state.pins.legacy) state.pins.legacy.setDigitCount(legacy.pinLength || 6);
    // A wrong-PIN pause holds the old vault's PIN too: nothing to press
    // until it ends.
    const paused = legacy.pinProtected && legacyPaused(view);
    setBusy(el('legacyVaultMoveBtn'), paused);
    setBusy(el('legacyVaultPassphrase'), paused);
    if (state.pins.legacy) state.pins.legacy.setDisabled(paused);
  }

  function legacyPaused(view) {
    return !!legacyInfo() && (view === 'legacy' || view === 'unlocked') && state.blockedUntil > Date.now();
  }

  function clearLegacyFields() {
    if (state.pins.legacy) state.pins.legacy.clear();
    const passphrase = el('legacyVaultPassphrase');
    if (passphrase) passphrase.value = '';
  }

  // The result of a conversion, shown in the old-vault panel. quiet: an
  // unlock that brought nothing over says nothing (entries that cannot be
  // read stay in the old vault, and its panel still offers them); a move
  // the person asked for always reports.
  function afterConversion(result, quiet) {
    if (!result || !result.ok) return;
    noteTurnedOn(result.turnedOn);
    if (result.created) state.backupNudge = true;
    if (result.conversionError) {
      state.legacyStage = 'ask';
      showCopyError(el('legacyVaultError'), COPY.legacyFailed);
      return;
    }
    const converted = result.converted;
    const moved = !!converted && (converted.logins > 0 || converted.cards > 0);
    const kept = result.unreadable > 0 || result.notConverted > 0;
    if (converted && (moved || (kept && quiet !== true))) {
      state.legacyStage = 'done';
      state.legacyResult = result;
      state.backupNudge = true;
      hideError(el('legacyVaultError'));
    }
  }

  async function runLegacyCall(call, context) {
    state.legacyStage = 'moving';
    hideError(el('legacyVaultError'));
    render();
    const result = await call();
    clearLegacyFields();
    state.legacyStage = 'ask';
    if (!result || !result.ok) {
      notePause(result);
      showError(el('legacyVaultError'), result, context);
      await refresh();
      return result;
    }
    afterConversion(result);
    await refresh();
    return result;
  }

  function moveLegacy() {
    const legacy = legacyInfo();
    if (!legacy || state.legacyStage !== 'ask') return;
    hideError(el('legacyVaultError'));
    const merge = viewState() === 'unlocked';
    const vault = client();
    if (!legacy.pinProtected) {
      if (merge) return runLegacyCall(() => vault.convertLegacy(''));
      return openPinModal({
        mode: 'create',
        submitLabel: COPY.moveThem,
        run: (pins) => vault.convertLegacy('', pins.next),
        done: (result) => afterConversion(result),
      });
    }
    if (legacy.passphrase) {
      const field = el('legacyVaultPassphrase');
      const passphrase = field ? field.value : '';
      if (!passphrase) {
        showCopyError(el('legacyVaultError'), COPY.enterPassphrase);
        return undefined;
      }
      if (merge) return runLegacyCall(() => vault.convertLegacy(passphrase), { passphrase: true });
      return openPinModal({
        mode: 'create',
        submitLabel: COPY.moveThem,
        context: { passphrase: true },
        run: (pins) => vault.unlock(passphrase, pins.next),
        done: (result) => {
          clearLegacyFields();
          afterConversion(result);
        },
        closed: () => clearLegacyFields(),
      });
    }
    const pin = state.pins.legacy ? state.pins.legacy.getValue() : '';
    const length = legacy.pinLength || 6;
    if (pin.length !== length) {
      showCopyError(el('legacyVaultError'), COPY.allDigits, { count: String(length) });
      return undefined;
    }
    return runLegacyCall(() => (merge ? vault.convertLegacy(pin) : vault.unlock(pin)), { pinLength: length });
  }

  function deleteLegacy() {
    const legacy = legacyInfo();
    if (!legacy) return;
    confirmThen({
      title: COPY.legacyDeleteTitle,
      body: COPY.legacyDeleteBody,
      subs: { logins: count(legacy.logins), cards: count(legacy.cards) },
      confirm: COPY.legacyDeleteTitle,
      run: () => client().deleteLegacy(),
      done: () => {
        clearLegacyFields();
        toast(COPY.legacyDeleted);
      },
    });
  }

  // ---- Unlock, lock, reset ------------------------------------------------

  async function unlock() {
    const status = state.status;
    const pin = state.pins.unlock;
    if (!status || !pin || viewState() !== 'locked') return;
    const length = status.pinLength || 6;
    const value = pin.getValue();
    const errorNode = el('vaultUnlockError');
    if (value.length !== length) {
      showCopyError(errorNode, COPY.allDigits, { count: String(length) });
      return;
    }
    const button = el('vaultUnlockBtn');
    setBusy(button, true);
    say(button, COPY.unlocking);
    pin.setDisabled(true);
    const result = await client().unlock(value);
    pin.clear();
    pin.setDisabled(false);
    say(button, COPY.unlockVault);
    setBusy(button, false);
    if (!result || !result.ok) {
      notePause(result);
      showError(errorNode, result, { pinLength: length });
      await refresh();
      if (viewState() === 'locked') pin.focus();
      return;
    }
    hideError(errorNode);
    if (!result.alreadyUnlocked) toast(COPY.vaultUnlocked);
    afterConversion(result, true);
    await refresh();
  }

  // ---- Setting up a vault -------------------------------------------------

  // The PIN length buttons, in the setup block (prefix 'vaultSetupLength')
  // and in the PIN dialog (prefix 'vaultPinLength').
  function markPinLength(prefix, length) {
    for (const option of NEW_PIN_LENGTHS) {
      const button = el(prefix + option);
      if (!button) continue;
      button.classList.toggle('active', option === length);
      button.setAttribute('aria-pressed', option === length ? 'true' : 'false');
    }
  }

  function chooseSetupLength(length) {
    state.setupPinLength = NEW_PIN_LENGTHS.indexOf(length) >= 0 ? length : 6;
    markPinLength('vaultSetupLength', state.setupPinLength);
    if (state.pins.setup) state.pins.setup.setDigitCount(state.setupPinLength);
    if (state.pins.setupConfirm) state.pins.setupConfirm.setDigitCount(state.setupPinLength);
  }

  function clearSetupFields() {
    if (state.pins.setup) state.pins.setup.clear();
    if (state.pins.setupConfirm) state.pins.setupConfirm.clear();
  }

  // Set Up Vault: the PIN typed twice makes an empty vault, unlocked.
  async function setupVault() {
    if (state.settingUp || viewState() !== 'none') return;
    const errorNode = el('vaultSetupError');
    const length = state.setupPinLength;
    const pin = state.pins.setup ? state.pins.setup.getValue() : '';
    const repeat = state.pins.setupConfirm ? state.pins.setupConfirm.getValue() : '';
    if (pin.length !== length) {
      showCopyError(errorNode, COPY.allDigits, { count: String(length) });
      if (state.pins.setup) state.pins.setup.focus();
      return;
    }
    // A short Confirm PIN is not a mismatch: its digits stay, and the
    // error asks for the rest.
    if (repeat.length !== length) {
      showCopyError(errorNode, COPY.allDigits, { count: String(length) });
      if (state.pins.setupConfirm) state.pins.setupConfirm.focus();
      return;
    }
    if (pin !== repeat) {
      if (state.pins.setupConfirm) {
        state.pins.setupConfirm.clear();
        state.pins.setupConfirm.focus();
      }
      showCopyError(errorNode, COPY.pinsDiffer);
      return;
    }
    const button = el('vaultSetupBtn');
    state.settingUp = true;
    setBusy(button, true);
    say(button, COPY.creating);
    for (const pins of [state.pins.setup, state.pins.setupConfirm]) if (pins) pins.setDisabled(true);
    const result = await client().setup(pin);
    state.settingUp = false;
    for (const pins of [state.pins.setup, state.pins.setupConfirm]) if (pins) pins.setDisabled(false);
    clearSetupFields();
    say(button, COPY.setUpVault);
    setBusy(button, false);
    if (!result || !result.ok) {
      notePause(result);
      showError(errorNode, result, { pinLength: length });
      await refresh();
      return;
    }
    hideError(errorNode);
    chooseSetupLength(6);
    state.backupNudge = true;
    toast(COPY.vaultCreated);
    afterConversion(result, true);
    await refresh();
  }

  async function lock() {
    hideSecret();
    closeModal();
    state.legacyStage = 'ask';
    state.legacyResult = null;
    const result = await client().lock();
    if (result && result.ok) toast(COPY.vaultLocked);
    await refresh();
  }

  function resetVault(options) {
    const unlocked = viewState() === 'unlocked';
    confirmThen({
      title: unlocked ? COPY.deleteVault : COPY.resetTitle,
      body: unlocked ? COPY.deleteVaultBody : COPY.resetBody,
      subs: unlocked ? { count: count(entryCount()) } : undefined,
      confirm: unlocked ? COPY.deleteVault : COPY.resetConfirm,
      opener: options && options.opener,
      run: () => client().reset(),
      done: () => {
        hideSecret();
        state.backupNudge = false;
        state.blockedUntil = 0;
        state.legacyStage = 'ask';
        state.legacyResult = null;
        hideError(el('vaultUnlockError'));
        toast(unlocked ? COPY.vaultDeleted : COPY.vaultReset);
      },
    });
  }

  async function acknowledgeRestore() {
    await client().acknowledgeRestore();
    await refresh();
  }

  async function setIdleLock() {
    const select = el('vaultIdleLock');
    if (!select) return;
    const result = await client().setIdleLock(Number(select.value) || 0);
    if (!result || !result.ok) {
      const [english, subs] = errorCopy(result);
      toast(fsbUiLine(english, subs), 'error');
    }
    await refresh();
  }

  // ---- The settings the first saves turn on ---------------------------------

  function noteTurnedOn(list) {
    for (const setting of Array.isArray(list) ? list : []) {
      if (AUTO_ON_SETTINGS.indexOf(setting) < 0) continue;
      const box = el(setting);
      if (box) box.checked = true;
      show(el(setting + 'AutoOn'), true);
    }
  }

  // The lines for the settings FSB's first saves turned on that are still
  // on (status().autoOn), whichever surface made the save: the page, the
  // frame on a site, the side panel, an import or a conversion.
  function showAutoOn(list) {
    const on = Array.isArray(list) ? list : [];
    for (const setting of AUTO_ON_SETTINGS) {
      if (on.indexOf(setting) < 0) continue;
      const box = el(setting);
      if (box) box.checked = true;
      show(el(setting + 'AutoOn'), true);
    }
  }

  /**
   * One of the two switches changed: saved at once, not through the
   * control panel's Save, which stays off until an AI provider is set up,
   * as it never is for MCP alone. FSB turns these on by itself at the
   * first save, so turning one off must never wait on that.
   */
  function saveSwitch(setting) {
    const box = el(setting);
    const chromeApi = root.chrome;
    if (!box || !chromeApi || !chromeApi.storage || !chromeApi.storage.local) return;
    const checked = box.checked === true;
    if (!checked) show(el(setting + 'AutoOn'), false);
    try {
      const saved = chromeApi.storage.local.set({ [setting]: checked });
      if (saved && typeof saved.catch === 'function') {
        saved.catch((error) => console.warn('[FSB vault page] could not save ' + setting + ':', (error && error.name) || typeof error));
      }
    } catch (error) {
      console.warn('[FSB vault page] could not save ' + setting + ':', (error && error.name) || typeof error);
    }
  }

  function onStorageChange(changes, area) {
    if (area !== 'local' || !changes) return;
    for (const setting of AUTO_ON_SETTINGS) {
      const change = changes[setting];
      if (!change || change.newValue === change.oldValue) continue;
      const box = el(setting);
      if (change.newValue === true) {
        if (box) box.checked = true;
      } else if (change.newValue === false) {
        if (box) box.checked = false;
        show(el(setting + 'AutoOn'), false);
      }
    }
  }

  // ---- Items --------------------------------------------------------------

  function hostOf(site) {
    const match = /^[a-z][a-z0-9+.-]*:\/\/([^/?#]+)/i.exec(String(site || ''));
    return (match ? match[1] : String(site || '')).toLowerCase();
  }

  function siteCounts(logins) {
    const counts = new Map();
    for (const login of logins) {
      const hosts = new Set((login.sites || []).map(hostOf).filter(Boolean));
      hosts.forEach((host) => counts.set(host, (counts.get(host) || 0) + 1));
    }
    return counts;
  }

  function chip(parent, english, subs, tone) {
    const node = make('span', 'vault-chip' + (tone ? ' ' + tone : ''));
    say(node, english, subs);
    parent.appendChild(node);
  }

  function plainChip(parent, text) {
    const node = make('span', 'vault-chip');
    node.setAttribute('translate', 'no');
    node.textContent = text;
    parent.appendChild(node);
  }

  function actionButton(parent, icon, english, onClick, extraClass) {
    const button = make('button', 'credential-action-btn' + (extraClass ? ' ' + extraClass : ''));
    button.type = 'button';
    sayAttr(button, 'aria-label', english);
    sayAttr(button, 'title', english);
    const glyph = make('i', 'fas ' + icon);
    glyph.setAttribute('aria-hidden', 'true');
    button.appendChild(glyph);
    button.addEventListener('click', () => onClick(button));
    parent.appendChild(button);
    return button;
  }

  function secretSlot(info, id) {
    const slot = make('div', 'credential-card-password vault-secret');
    slot.hidden = true;
    slot.setAttribute('translate', 'no');
    slot.setAttribute('aria-live', 'polite');
    info.appendChild(slot);
    state.secretSlots.set(id, slot);
  }

  function loginRow(login, counts) {
    const sites = Array.isArray(login.sites) ? login.sites : [];
    const label = login.title || login.domain || sites[0] || '?';
    const row = make('div', 'credential-card');
    row.dataset.id = login.id;
    row.dataset.search = [login.title, login.username, sites.join(' '), login.group].filter(Boolean).join(' ').toLowerCase();
    const icon = make('div', 'credential-card-icon');
    icon.setAttribute('aria-hidden', 'true');
    icon.textContent = label.charAt(0).toUpperCase();
    row.appendChild(icon);
    const info = make('div', 'credential-card-info');
    const title = make('div', 'credential-card-domain');
    title.textContent = label;
    info.appendChild(title);
    const user = make('div', 'credential-card-username');
    if (login.username) user.textContent = login.username;
    else say(user, COPY.noUsername);
    info.appendChild(user);
    if (sites.length) {
      const scope = make('div', 'credential-card-scope');
      scope.setAttribute('translate', 'no');
      scope.textContent = sites.join(', ');
      info.appendChild(scope);
    }
    secretSlot(info, login.id);
    row.appendChild(info);
    const chips = make('div', 'vault-chips');
    if (sites.length) chip(chips, login.exactOnly ? COPY.exactDomain : COPY.anywhereOnSite);
    const shared = Math.max(0, ...sites.map((site) => counts.get(hostOf(site)) || 0));
    if (shared > 1) chip(chips, COPY.sharedSite, { count: String(shared) }, 'warn');
    if (login.hasOneTimeCode) chip(chips, COPY.oneTimeCode, undefined, 'acc');
    const extras = Array.isArray(login.extraFields) ? login.extraFields : [];
    const roles = [];
    extras.forEach((field) => { if (ROLE_COPY[field.role] && roles.indexOf(field.role) < 0) roles.push(field.role); });
    roles.forEach((role) => chip(chips, COPY[CHIP_COPY[role]], undefined, 'acc'));
    if (sites.some((site) => /^http:\/\//i.test(site))) plainChip(chips, 'http');
    if (login.hiddenFromAgents) chip(chips, COPY.hiddenFromAgents, undefined, 'warn');
    if (login.group) plainChip(chips, login.group);
    row.appendChild(chips);
    const actions = make('div', 'credential-card-actions');
    actionButton(actions, 'fa-eye', COPY.showPassword, (button) => revealEntry('login', login.id, 'password', button));
    actionButton(actions, 'fa-pen', COPY.edit, (button) => openLoginModal(login.id, button));
    actionButton(actions, 'fa-trash', COPY.remove, (button) => deleteEntry('login', login, button), 'delete');
    row.appendChild(actions);
    showLinks(row, login);
    return row;
  }

  // Show for each secret more field, one at a time after the PIN, on a line
  // of its own under the row. An answer reads "Show answer", with its
  // question in the tooltip; a long name is cut short.
  function showLinks(row, login) {
    const secrets = (Array.isArray(login.extraFields) ? login.extraFields : []).filter((field) => field.secret && typeof field.name === 'string');
    if (!secrets.length) return;
    row.classList.add('has-extras');
    const shows = make('div', 'vault-extra-shows');
    secrets.slice(0, MAX_EXTRA_FIELDS).forEach((field) => {
      const button = make('button', 'vault-link');
      button.type = 'button';
      if (field.role === 'answer') {
        say(button, COPY.showAnswer);
        button.title = field.name;
        button.setAttribute('aria-label', fsbUiLine(COPY.showField, { name: field.name }));
      } else {
        const name = field.name.length > MAX_SHOWN_NAME ? field.name.slice(0, MAX_SHOWN_NAME - 1) + '\u2026' : field.name;
        say(button, COPY.showField, { name });
        if (name !== field.name) button.title = field.name;
      }
      button.addEventListener('click', () => revealEntry('login', login.id, 'field', button, field.name));
      shows.appendChild(button);
    });
    row.appendChild(shows);
  }

  function cardRow(card) {
    const row = make('div', 'credential-card payment-card');
    row.dataset.id = card.id;
    const brand = BRAND_NAMES[card.cardBrand] || '';
    row.dataset.search = [card.title, card.cardholderName, brand, card.last4].filter(Boolean).join(' ').toLowerCase();
    const icon = make('div', 'credential-card-icon vault-card-icon');
    const badge = make('span', 'payment-card-brand ' + (BRAND_NAMES[card.cardBrand] ? card.cardBrand : 'unknown'));
    if (brand) {
      badge.setAttribute('translate', 'no');
      badge.textContent = brand;
    } else {
      say(badge, COPY.card);
    }
    icon.appendChild(badge);
    row.appendChild(icon);
    const info = make('div', 'credential-card-info');
    const title = make('div', 'credential-card-domain');
    if (card.title) title.textContent = card.title;
    else say(title, COPY.card);
    info.appendChild(title);
    const number = make('div', 'credential-card-username');
    const masked = make('span');
    masked.setAttribute('translate', 'no');
    masked.textContent = '•••• ' + (card.last4 || '');
    number.appendChild(masked);
    if (card.expiryMonth && card.expiryYearLast2) {
      const dot = make('span');
      dot.textContent = ' · ';
      number.appendChild(dot);
      const expiry = make('span');
      say(expiry, COPY.expiry, { month: card.expiryMonth, year: card.expiryYearLast2 });
      number.appendChild(expiry);
    }
    info.appendChild(number);
    if (card.cardholderName) {
      const holder = make('div', 'credential-card-scope');
      holder.textContent = card.cardholderName;
      info.appendChild(holder);
    }
    secretSlot(info, card.id);
    row.appendChild(info);
    const chips = make('div', 'vault-chips');
    if (card.hiddenFromAgents) chip(chips, COPY.hiddenFromAgents, undefined, 'warn');
    row.appendChild(chips);
    const actions = make('div', 'credential-card-actions');
    actionButton(actions, 'fa-eye', COPY.showCardNumber, (button) => revealEntry('card', card.id, 'cardNumber', button));
    actionButton(actions, 'fa-pen', COPY.edit, (button) => openCardModal(card.id, button));
    actionButton(actions, 'fa-trash', COPY.remove, (button) => deleteEntry('card', card, button), 'delete');
    row.appendChild(actions);
    return row;
  }

  function renderItems(view) {
    const unlocked = view === 'unlocked';
    show(el('vaultItemsGroup'), unlocked);
    hideSecret();
    state.secretSlots = new Map();
    const loginsList = el('credentialsList');
    const cardsList = el('paymentMethodsList');
    if (loginsList) loginsList.textContent = '';
    if (cardsList) cardsList.textContent = '';
    if (!unlocked) return;
    const tab = state.tab;
    for (const [id, name] of [['vaultTabLogins', 'logins'], ['vaultTabCards', 'cards']]) {
      const button = el(id);
      if (!button) continue;
      button.classList.toggle('active', tab === name);
      button.setAttribute('aria-selected', tab === name ? 'true' : 'false');
    }
    const loginCount = el('vaultLoginCount');
    const cardCount = el('vaultCardCount');
    if (loginCount) loginCount.textContent = state.listed ? String(state.logins.length) : '';
    if (cardCount) cardCount.textContent = state.listed ? String(state.cards.length) : '';
    const counts = siteCounts(state.logins);
    if (loginsList) state.logins.forEach((login) => loginsList.appendChild(loginRow(login, counts)));
    if (cardsList) state.cards.forEach((card) => cardsList.appendChild(cardRow(card)));
    show(loginsList, tab === 'logins');
    show(cardsList, tab === 'cards');
    show(el('vaultAddLoginBtn'), tab === 'logins');
    show(el('vaultAddCardBtn'), tab === 'cards');
    show(el('credentialsEmpty'), state.listed && tab === 'logins' && state.logins.length === 0);
    show(el('paymentMethodsEmpty'), state.listed && tab === 'cards' && state.cards.length === 0);
    filterItems();
  }

  function filterItems() {
    const query = state.query.trim().toLowerCase();
    const list = el(state.tab === 'cards' ? 'paymentMethodsList' : 'credentialsList');
    let shown = 0;
    let total = 0;
    for (const row of list ? Array.from(list.children) : []) {
      total += 1;
      const match = !query || String(row.dataset.search || '').includes(query);
      row.hidden = !match;
      if (match) shown += 1;
    }
    show(el('vaultSearchEmpty'), !!query && total > 0 && shown === 0);
  }

  function deleteEntry(kind, item, opener) {
    const login = kind === 'login';
    confirmThen({
      title: COPY.remove,
      body: login ? COPY.loginDeleteBody : COPY.cardDeleteBody,
      // The title is what the person saved: shown as it is.
      subs: login ? { domain: item.title || item.domain || '' } : undefined,
      confirm: COPY.remove,
      opener,
      run: () => (login ? client().deleteLogin(item.id) : client().deleteCard(item.id)),
      done: () => toast(login ? COPY.loginDeleted : COPY.cardDeleted),
    });
  }

  // ---- Show a secret ------------------------------------------------------

  // name: a secret more field's name (field 'field'), shown before its
  // value.
  function revealEntry(kind, id, field, opener, name) {
    openPinModal({
      mode: 'reveal',
      opener,
      keep: true,
      run: (pins) => (field === 'field'
        ? client().reveal(id, kind, field, pins.current, name)
        : client().reveal(id, kind, field, pins.current)),
      done: (result) => showSecret(id, result.value, field === 'field' ? name : ''),
    });
  }

  function showSecret(id, value, name) {
    hideSecret();
    const slot = state.secretSlots.get(id);
    if (!slot || typeof value !== 'string') return;
    slot.textContent = name ? name + ': ' + value : value;
    slot.hidden = false;
    state.shown = { slot, timer: setTimeout(hideSecret, SHOW_MS) };
  }

  function hideSecret() {
    const shown = state.shown;
    if (!shown) return;
    state.shown = null;
    clearTimeout(shown.timer);
    shown.slot.textContent = '';
    shown.slot.hidden = true;
  }

  // ---- Modals -------------------------------------------------------------

  function openModal(node, opener) {
    closeModal();
    if (!node) return;
    state.modal = { node, opener: opener || document.activeElement || null };
    node.classList.remove('hidden');
  }

  function clearSecretFields() {
    for (const id of SECRET_FIELDS) {
      const field = el(id);
      if (field) field.value = '';
    }
    writePlain(el('vaultExportPassphrase'), '');
    for (const name of ['current', 'next', 'confirm', 'export']) {
      if (state.pins[name]) state.pins[name].clear();
    }
  }

  function closeModal() {
    const modal = state.modal;
    if (!modal) return;
    state.modal = null;
    modal.node.classList.add('hidden');
    clearSecretFields();
    const pinModal = state.pinModal;
    state.pinModal = null;
    state.confirm = null;
    state.loginEdit = null;
    clearExtraRows();
    state.cardEdit = null;
    state.exportFlow = null;
    state.groupsEdit = null;
    // An import handed to the Choose a PIN step keeps its opened file.
    if (state.io && !state.io.handoff) dropImport();
    if (pinModal && typeof pinModal.closed === 'function') pinModal.closed();
    if (modal.opener && typeof modal.opener.focus === 'function') modal.opener.focus();
  }

  // Tab stays inside an open dialog.
  function trapFocus(event) {
    const modal = state.modal;
    if (!modal || event.key !== 'Tab' || typeof modal.node.querySelectorAll !== 'function') return;
    const focusable = Array.from(modal.node.querySelectorAll('button, input, select, textarea'))
      .filter((node) => !node.disabled && node.offsetParent !== null);
    if (focusable.length === 0) return;
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  }

  // Escape, Cancel, the close button or the backdrop. An export on its
  // way keeps its dialog, which must be there to save the file it brings.
  // A finished export whose key file is not saved yet says first that the
  // .kdbx file never opens without it; closing again leaves without it.
  function requestClose() {
    const flow = state.exportFlow;
    if (flow && flow.busy) return;
    if (flow && flow.stage === 'done' && flow.keyFile && !flow.keyFileSaved && !flow.warned) {
      flow.warned = true;
      showCopyError(el('vaultExportError'), COPY.keyFileUnsaved);
      const save = el('vaultExportKeyFileSave');
      if (save) save.focus();
      return;
    }
    closeModal();
  }

  function onKeydown(event) {
    if (!state.modal) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      requestClose();
      return;
    }
    trapFocus(event);
  }

  // A confirm step in the page's own dialog, then run(); done() after it
  // worked. options: { title, body, subs, confirm, opener, run, done }.
  function confirmThen(options) {
    const node = el('vaultConfirmModal');
    say(el('vaultConfirmTitle'), options.title);
    say(el('vaultConfirmBody'), options.body, options.subs);
    say(el('vaultConfirmOk'), options.confirm);
    hideError(el('vaultConfirmError'));
    openModal(node, options.opener);
    state.confirm = options;
    const cancel = el('vaultConfirmCancel');
    if (cancel) cancel.focus();
  }

  async function runConfirm() {
    const options = state.confirm;
    if (!options || !state.modal) return;
    const button = el('vaultConfirmOk');
    setBusy(button, true);
    const result = await options.run();
    setBusy(button, false);
    if (!result || !result.ok) {
      showError(el('vaultConfirmError'), result);
      if (staleView(result)) refresh();
      return;
    }
    closeModal();
    if (typeof options.done === 'function') options.done(result);
    await refresh();
  }

  // ---- The PIN dialog -----------------------------------------------------

  /**
   * Opens the PIN dialog. config: { mode: 'create' (choose a new PIN),
   * 'change' (current and new) or 'reveal' (the PIN again), run(pins) ->
   * a call's promise, pins being { current, next }; done(result) after it
   * worked; closed() when the dialog closes either way; submitLabel;
   * context for its errors; opener to focus again after; keep: true to
   * leave the page as it is after done(), which a refresh would redraw }.
   */
  function openPinModal(config) {
    const mode = config.mode;
    const choosing = mode === 'create' || mode === 'change';
    const pinLength = (state.status && state.status.pinLength) || 6;
    say(el('vaultPinModalTitle'), mode === 'change' ? COPY.changePin : mode === 'reveal' ? COPY.showWithPin : COPY.choosePin);
    show(el('vaultPinModalIntro'), mode === 'create');
    show(el('vaultPinCurrentGroup'), !choosing || mode === 'change');
    say(el('vaultPinCurrentLabel'), mode === 'change' ? COPY.currentPin : COPY.enterPin);
    show(el('vaultPinLengthGroup'), choosing);
    show(el('vaultPinNewGroup'), choosing);
    say(el('vaultPinNewLabel'), mode === 'change' ? COPY.newPin : COPY.enterPin);
    show(el('vaultPinConfirmGroup'), choosing);
    show(el('vaultPinWarning'), choosing);
    say(el('vaultPinSubmit'), config.submitLabel || (mode === 'change' ? COPY.changePin : mode === 'reveal' ? COPY.show : COPY.createVault));
    hideError(el('vaultPinError'));
    setBusy(el('vaultPinSubmit'), false);
    if (state.pins.current) state.pins.current.setDigitCount(pinLength);
    choosePinLength(6);
    openModal(el('vaultPinModal'), config.opener);
    state.pinModal = config;
    const first = mode === 'create' ? state.pins.next : state.pins.current;
    if (first) first.focus();
  }

  function choosePinLength(length) {
    state.newPinLength = NEW_PIN_LENGTHS.indexOf(length) >= 0 ? length : 6;
    markPinLength('vaultPinLength', state.newPinLength);
    if (state.pins.next) state.pins.next.setDigitCount(state.newPinLength);
    if (state.pins.confirm) state.pins.confirm.setDigitCount(state.newPinLength);
  }

  function setPinsDisabled(disabled) {
    for (const name of ['current', 'next', 'confirm']) {
      if (state.pins[name]) state.pins[name].setDisabled(disabled);
    }
  }

  async function submitPinModal() {
    const config = state.pinModal;
    // One call at a time: Enter on a field that just completed the PIN
    // must not send it again.
    if (!config || !state.modal || config.busy) return;
    const errorNode = el('vaultPinError');
    const mode = config.mode;
    const pinLength = (state.status && state.status.pinLength) || 6;
    const current = state.pins.current ? state.pins.current.getValue() : '';
    const next = state.pins.next ? state.pins.next.getValue() : '';
    const repeat = state.pins.confirm ? state.pins.confirm.getValue() : '';
    if ((mode === 'change' || mode === 'reveal') && current.length !== pinLength) {
      showCopyError(errorNode, COPY.allDigits, { count: String(pinLength) });
      return;
    }
    if (mode === 'create' || mode === 'change') {
      if (next.length !== state.newPinLength) {
        showCopyError(errorNode, COPY.allDigits, { count: String(state.newPinLength) });
        return;
      }
      if (repeat.length !== state.newPinLength) {
        showCopyError(errorNode, COPY.allDigits, { count: String(state.newPinLength) });
        if (state.pins.confirm) state.pins.confirm.focus();
        return;
      }
      if (next !== repeat) {
        if (state.pins.confirm) state.pins.confirm.clear();
        showCopyError(errorNode, COPY.pinsDiffer);
        return;
      }
    }
    const button = el('vaultPinSubmit');
    config.busy = true;
    setBusy(button, true);
    setPinsDisabled(true);
    const result = await config.run({ current, next });
    config.busy = false;
    setPinsDisabled(false);
    for (const name of ['current', 'next', 'confirm']) {
      if (state.pins[name]) state.pins[name].clear();
    }
    setBusy(button, false);
    if (state.pinModal !== config) return;
    if (!result || !result.ok) {
      notePause(result);
      showError(errorNode, result, Object.assign({ pinLength: mode === 'create' ? state.newPinLength : pinLength }, config.context || {}));
      const first = mode === 'create' ? state.pins.next : state.pins.current;
      if (first) first.focus();
      if (staleView(result)) refresh();
      return;
    }
    config.succeeded = true;
    closeModal();
    if (typeof config.done === 'function') config.done(result);
    if (config.keep !== true) await refresh();
  }

  function changePin(opener) {
    openPinModal({
      mode: 'change',
      opener,
      run: (pins) => client().changePin(pins.current, pins.next),
      done: () => toast(COPY.pinChanged),
    });
  }

  // Add login and Add card: with no vault yet, Choose a PIN comes first.
  function withVault(then, opener) {
    const view = viewState();
    if (view === 'unlocked') return then();
    if (view !== 'none') return undefined;
    return openPinModal({
      mode: 'create',
      opener,
      run: (pins) => client().setup(pins.next),
      done: () => {
        state.backupNudge = true;
        toast(COPY.vaultCreated);
        refresh().then(() => then());
      },
    });
  }

  // ---- The login form -----------------------------------------------------

  function value(id) {
    const node = el(id);
    return node && typeof node.value === 'string' ? node.value : '';
  }

  function setValue(id, text) {
    const node = el(id);
    if (node) node.value = text == null ? '' : String(text);
  }

  function setPasswordShown(shown) {
    const field = el('credModalPassword');
    const toggle = el('toggleCredModalPassword');
    if (field) field.type = shown ? 'text' : 'password';
    if (toggle) {
      toggle.setAttribute('aria-pressed', shown ? 'true' : 'false');
      sayAttr(toggle, 'aria-label', shown ? COPY.hidePassword : COPY.showPassword);
      sayAttr(toggle, 'title', shown ? COPY.hidePassword : COPY.showPassword);
    }
  }

  // ---- More fields --------------------------------------------------------

  // Removes every more-field row, and the values typed in them.
  function clearExtraRows() {
    for (const row of state.loginExtras) {
      if (row.value) row.value.value = '';
      if (row.name) row.name.value = '';
    }
    state.loginExtras = [];
    const list = el('credModalExtraList');
    if (list) while (list.firstChild) list.removeChild(list.firstChild);
  }

  let extraRowCount = 0;

  // One more field in the form. field: { name, role, secret, hasValue,
  // value } from loginForm for a saved one; { role } for a new one.
  function extraRow(field, saved) {
    const list = el('credModalExtraList');
    if (!list || !ROLE_COPY[field.role]) return null;
    extraRowCount += 1;
    const base = 'credModalExtra' + extraRowCount;
    const row = {
      role: field.role,
      saved: !!saved,
      original: saved ? field.name : '',
      wasSecret: !!field.secret,
      hadValue: !!field.hasValue,
      // A plain saved value, to send it again only when it changed.
      originalValue: saved && !field.secret && typeof field.value === 'string' ? field.value : null,
      removed: false,
      node: make('div', 'vault-extra-field'),
      name: null,
      value: null,
      hide: null,
    };
    const head = make('div', 'vault-extra-head');
    const kind = make('span', 'vault-extra-kind');
    say(kind, COPY[ROLE_COPY[field.role]]);
    head.appendChild(kind);
    actionButton(head, 'fa-trash', COPY.removeField, () => removeExtraRow(row), 'delete');
    row.node.appendChild(head);
    // A security question and another field carry the name the person
    // gives them; presets keep theirs.
    if (field.role === 'answer' || field.role === 'other') {
      const label = make('label');
      label.setAttribute('for', base + 'Name');
      say(label, field.role === 'answer' ? COPY.question : COPY.fieldName);
      row.name = make('input', 'form-input');
      row.name.type = 'text';
      row.name.id = base + 'Name';
      row.name.autocomplete = 'off';
      row.name.spellcheck = false;
      row.name.maxLength = 200;
      row.name.value = saved ? field.name : '';
      row.node.appendChild(label);
      row.node.appendChild(row.name);
    }
    const valueLabel = make('label');
    valueLabel.setAttribute('for', base + 'Value');
    say(valueLabel, field.role === 'answer' ? COPY.answer : COPY.fieldValue);
    row.node.appendChild(valueLabel);
    const secret = SECRET_ROLES.indexOf(field.role) >= 0 || (saved ? !!field.secret : field.role === 'other' ? false : DEFAULT_SECRET_ROLES.indexOf(field.role) >= 0);
    row.value = make('input', 'form-input');
    row.value.id = base + 'Value';
    row.value.autocomplete = 'off';
    row.value.spellcheck = false;
    row.value.maxLength = 2048;
    if (field.role === 'birthdate') row.value.type = 'date';
    else row.value.type = secret ? 'password' : 'text';
    if (field.role === 'pin') row.value.inputMode = 'numeric';
    // A secret value starts empty, and empty keeps it; a plain one is
    // there to edit.
    if (saved && !field.secret && typeof field.value === 'string') row.value.value = field.value;
    if (row.value.type === 'password') {
      const wrap = make('div', 'input-with-button');
      wrap.appendChild(row.value);
      const toggle = make('button', 'input-btn');
      toggle.type = 'button';
      toggle.setAttribute('aria-pressed', 'false');
      sayAttr(toggle, 'aria-label', COPY.showPassword);
      sayAttr(toggle, 'title', COPY.showPassword);
      const glyph = make('i', 'fas fa-eye');
      glyph.setAttribute('aria-hidden', 'true');
      toggle.appendChild(glyph);
      toggle.addEventListener('click', () => {
        const shown = row.value.type === 'password';
        row.value.type = shown ? 'text' : 'password';
        toggle.setAttribute('aria-pressed', shown ? 'true' : 'false');
        sayAttr(toggle, 'aria-label', shown ? COPY.hidePassword : COPY.showPassword);
        sayAttr(toggle, 'title', shown ? COPY.hidePassword : COPY.showPassword);
      });
      wrap.appendChild(toggle);
      row.node.appendChild(wrap);
    } else {
      row.node.appendChild(row.value);
    }
    if (saved && field.secret && field.hasValue) {
      const keep = make('div', 'form-help');
      say(keep, COPY.keepValue);
      row.node.appendChild(keep);
    }
    if (field.role === 'other') {
      const hide = make('label', 'credential-checkbox');
      row.hide = make('input');
      row.hide.type = 'checkbox';
      row.hide.checked = saved ? !!field.secret : false;
      row.hide.addEventListener('change', () => {
        if (row.value.type !== 'date') row.value.type = row.hide.checked ? 'password' : 'text';
      });
      hide.appendChild(row.hide);
      const text = make('span');
      say(text, COPY.hideValue);
      hide.appendChild(text);
      row.node.appendChild(hide);
    }
    list.appendChild(row.node);
    state.loginExtras.push(row);
    return row;
  }

  function removeExtraRow(row) {
    row.removed = true;
    if (row.value) row.value.value = '';
    if (row.node && row.node.parentNode) row.node.parentNode.removeChild(row.node);
    if (!row.saved) state.loginExtras = state.loginExtras.filter((one) => one !== row);
    const add = el('credModalAddField');
    if (add) add.focus();
  }

  // Add field: a new row for the role chosen, then the menu reads "Add
  // field" again.
  function addExtraField() {
    const select = el('credModalAddField');
    const role = select ? select.value : '';
    if (!role) return;
    select.value = '';
    syncSelect(select);
    const row = extraRow({ role }, false);
    const first = row && (row.name || row.value);
    if (first) first.focus();
  }

  /**
   * The changes the form's more fields make, as FsbVaultModel.applyLogin
   * takes them: { fields, error (COPY to show) }. Only what changed: a
   * saved field left as it was is not sent.
   */
  function extraChanges() {
    const fields = [];
    const names = new Set();
    const removals = [];
    for (const row of state.loginExtras) {
      if (row.removed) {
        if (row.saved) removals.push({ remove: true, name: row.original });
        continue;
      }
      const named = row.name ? row.name.value.trim() : '';
      const typed = row.value ? row.value.value : '';
      if ((row.role === 'answer' || row.role === 'other') && !named) return { error: COPY.needFieldName };
      const finalName = (named || row.original || PRESET_NAMES[row.role]).toLowerCase();
      const cleared = row.saved && !row.wasSecret && row.originalValue && !typed.trim();
      if (cleared) {
        removals.push({ remove: true, name: row.original });
        continue;
      }
      if (names.has(finalName)) return { error: COPY.duplicateName };
      names.add(finalName);
      if (row.role === 'birthdate' && typed && !/^\d{4}-\d{2}-\d{2}$/.test(typed)) return { error: COPY.badBirthdate };
      if (!row.saved) {
        if (!typed.trim()) return { error: COPY.needFieldValue };
        const change = { role: row.role, value: typed };
        if (state.loginEdit) change.create = true;
        if (row.name) change.name = named;
        if (row.hide) change.secret = row.hide.checked;
        fields.push(change);
        continue;
      }
      const change = { from: row.original, role: row.role };
      let changed = false;
      if (row.name && named !== row.original) {
        change.name = named;
        changed = true;
      }
      if (row.hide && row.hide.checked !== row.wasSecret) {
        change.secret = row.hide.checked;
        changed = true;
      }
      // An empty secret keeps what is saved; an emptied plain value
      // removes the field.
      const plainChanged = !row.wasSecret && row.originalValue !== null && typed !== row.originalValue;
      if ((row.wasSecret && typed.trim()) || plainChanged || (!row.wasSecret && row.originalValue === null && typed.trim())) {
        change.value = typed;
        changed = true;
      }
      if (changed) fields.push(change);
    }
    return { fields: removals.concat(fields) };
  }

  async function openLoginModal(id, opener) {
    let form = null;
    let modified;
    if (id) {
      const result = await client().loginForEdit(id);
      if (!result || !result.ok) {
        const [english, subs] = errorCopy(result);
        toast(fsbUiLine(english, subs), 'error');
        refresh();
        return;
      }
      form = result.login;
      modified = result.modified;
    }
    for (const field of ['credModalTitle', 'credModalDomain', 'credModalUsername', 'credModalPassword', 'credModalOtp', 'credModalNotes']) setValue(field, '');
    const allow = el('credModalAllowSubdomains');
    const removeOtp = el('credModalOtpRemove');
    if (removeOtp) removeOtp.checked = false;
    setPasswordShown(false);
    hideError(el('credModalError'));
    say(el('credentialModalTitle'), form ? COPY.editLogin : COPY.addLogin);
    if (form) {
      setValue('credModalTitle', form.title);
      setValue('credModalDomain', form.url);
      setValue('credModalUsername', form.username);
      setValue('credModalNotes', form.notes);
      if (allow) allow.checked = form.allowSubdomains === true;
    } else if (allow) {
      allow.checked = false;
    }
    show(el('credModalPasswordKeep'), !!form && form.hasPassword);
    show(el('credModalOtpKeep'), !!form && form.hasOneTimeCode);
    show(el('credModalOtpRemoveRow'), !!form && form.hasOneTimeCode);
    openModal(el('credentialModal'), opener);
    clearExtraRows();
    if (form && Array.isArray(form.fields)) form.fields.forEach((field) => extraRow(field, true));
    state.loginEdit = form ? { id, modified, form } : null;
    const first = el(form ? 'credModalTitle' : 'credModalDomain');
    if (first) first.focus();
  }

  async function saveLoginModal() {
    if (!state.modal || state.modal.node !== el('credentialModal')) return;
    const edit = state.loginEdit;
    const errorNode = el('credModalError');
    const entered = {
      title: value('credModalTitle'),
      url: value('credModalDomain').trim(),
      username: value('credModalUsername').trim(),
      password: value('credModalPassword'),
      otp: value('credModalOtp'),
      notes: value('credModalNotes'),
      allowSubdomains: !!(el('credModalAllowSubdomains') && el('credModalAllowSubdomains').checked),
      removeOtp: !!(el('credModalOtpRemove') && el('credModalOtpRemove').checked),
    };
    // A website is needed to save a login, and an edit cannot clear one. An
    // imported login that never had one can still be edited without it.
    if (!entered.url && (!edit || edit.form.url)) {
      showCopyError(errorNode, COPY.website);
      return;
    }
    const extras = extraChanges();
    if (extras.error) {
      showCopyError(errorNode, extras.error);
      return;
    }
    // A new login needs something to sign in with: a password, or a PIN,
    // code key or another field instead.
    if (!edit && !entered.password && !entered.username && !entered.otp.trim() && !extras.fields.length) {
      showCopyError(errorNode, COPY.enterSomething);
      return;
    }
    const button = el('credentialModalSave');
    setBusy(button, true);
    let result;
    if (!edit) {
      const login = { username: entered.username, allowSubdomains: entered.allowSubdomains };
      if (entered.password) login.password = entered.password;
      if (entered.title.trim()) login.title = entered.title;
      if (entered.otp.trim()) login.otp = entered.otp;
      if (entered.notes) login.notes = entered.notes;
      if (extras.fields.length) login.fields = extras.fields;
      result = await client().saveLogin(entered.url, login);
    } else {
      // Only what changed is sent; empty secret fields keep what is saved.
      const form = edit.form;
      const change = { expectedModified: edit.modified };
      if (entered.title !== form.title) change.title = entered.title;
      if (entered.url !== form.url) change.url = entered.url;
      if (entered.username !== form.username) change.username = entered.username;
      if (entered.notes !== form.notes) change.notes = entered.notes;
      if (entered.allowSubdomains !== form.allowSubdomains) change.allowSubdomains = entered.allowSubdomains;
      if (entered.password) change.password = entered.password;
      if (entered.removeOtp) change.otp = '';
      else if (entered.otp.trim()) change.otp = entered.otp;
      if (extras.fields.length) change.fields = extras.fields;
      result = await client().updateLogin(edit.id, change);
    }
    setValue('credModalPassword', '');
    setValue('credModalOtp', '');
    // Typed secrets leave the page with every save, saved or not. A saved
    // plain field whose Hide box was ticked keeps its value: it was on the
    // page already, and an empty box would read as cleared on the next Save
    // after a failed one, which deletes the field.
    for (const row of state.loginExtras) {
      if (row.value && row.value.type === 'password' && !(row.saved && !row.wasSecret)) row.value.value = '';
    }
    setBusy(button, false);
    if (!result || !result.ok) {
      showError(errorNode, result);
      if (staleView(result)) refresh();
      return;
    }
    closeModal();
    toast(edit || result.updated ? COPY.loginUpdated : COPY.loginSaved);
    noteTurnedOn(result.turnedOn);
    state.tab = 'logins';
    await refresh();
  }

  // ---- The card form ------------------------------------------------------

  const CARD_TEXT_FIELDS = Object.freeze([
    ['nickname', 'paymentMethodNickname'],
    ['cardholderName', 'paymentMethodCardholderName'],
    ['billingName', 'paymentMethodBillingName'],
    ['addressLine1', 'paymentMethodAddressLine1'],
    ['addressLine2', 'paymentMethodAddressLine2'],
    ['city', 'paymentMethodCity'],
    ['stateRegion', 'paymentMethodStateRegion'],
    ['postalCode', 'paymentMethodPostalCode'],
    ['country', 'paymentMethodCountry'],
  ]);

  function cardDigits(text) {
    return String(text || '').replace(/[\s-]/g, '');
  }

  // Luhn's check over 12 to 19 digits.
  function isCardNumber(text) {
    const digits = cardDigits(text);
    if (!/^\d{12,19}$/.test(digits)) return false;
    let sum = 0;
    let double = false;
    for (let i = digits.length - 1; i >= 0; i -= 1) {
      let digit = Number(digits[i]);
      if (double) {
        digit *= 2;
        if (digit > 9) digit -= 9;
      }
      sum += digit;
      double = !double;
    }
    return sum % 10 === 0;
  }

  // A month 1 to 12 and a year (2 or 4 digits) that have not passed.
  function isFutureExpiry(month, year, now) {
    const m = Number(month);
    const text = String(year || '').trim();
    if (!/^\d{2}(\d{2})?$/.test(text) || !Number.isInteger(m) || m < 1 || m > 12) return false;
    const y = text.length === 2 ? 2000 + Number(text) : Number(text);
    const today = now || new Date();
    if (y < today.getFullYear()) return false;
    return !(y === today.getFullYear() && m < today.getMonth() + 1);
  }

  function brandOf(text) {
    const digits = cardDigits(text);
    if (/^4/.test(digits)) return 'visa';
    if (/^(5[1-5]|2[2-7])/.test(digits)) return 'mastercard';
    if (/^3[47]/.test(digits)) return 'amex';
    if (/^(6011|65|64[4-9])/.test(digits)) return 'discover';
    if (/^3(0[0-5]|[689])/.test(digits)) return 'diners';
    if (/^35/.test(digits)) return 'jcb';
    return 'unknown';
  }

  function showBrand(brand) {
    const badge = el('paymentMethodCardBrand');
    if (!badge) return;
    const known = BRAND_NAMES[brand] ? brand : 'unknown';
    badge.className = 'payment-card-brand ' + known;
    if (BRAND_NAMES[brand]) {
      badge.setAttribute('translate', 'no');
      writePlain(badge, BRAND_NAMES[brand]);
    } else {
      badge.removeAttribute('translate');
      say(badge, COPY.unknownBrand);
    }
  }

  async function openCardModal(id, opener) {
    let form = null;
    let modified;
    if (id) {
      const result = await client().cardForEdit(id);
      if (!result || !result.ok) {
        const [english, subs] = errorCopy(result);
        toast(fsbUiLine(english, subs), 'error');
        refresh();
        return;
      }
      form = result.card;
      modified = result.modified;
    }
    for (const [, field] of CARD_TEXT_FIELDS) setValue(field, '');
    for (const field of ['paymentMethodCardNumber', 'paymentMethodCvv', 'paymentMethodExpiryYear', 'paymentMethodExpiryMonth']) setValue(field, '');
    hideError(el('paymentMethodModalError'));
    say(el('paymentMethodModalTitle'), form ? COPY.editCard : COPY.addCard);
    const numberHelp = el('paymentMethodNumberKept');
    const cvv = el('paymentMethodCvv');
    if (form) {
      for (const [name, field] of CARD_TEXT_FIELDS) setValue(field, form[name]);
      setValue('paymentMethodExpiryMonth', form.expiryMonth);
      setValue('paymentMethodExpiryYear', form.expiryYear);
      showBrand(form.cardBrand);
      if (form.last4) say(numberHelp, COPY.numberKept, { last4: form.last4 });
      show(numberHelp, !!form.last4);
    } else {
      showBrand('unknown');
      show(numberHelp, false);
    }
    if (cvv) {
      if (form && form.hasCvv) sayAttr(cvv, 'placeholder', COPY.cvvKept);
      else {
        cvv.removeAttribute('data-i18n-attr');
        cvv.setAttribute('placeholder', '123');
      }
    }
    syncSelect(el('paymentMethodExpiryMonth'));
    openModal(el('paymentMethodModal'), opener);
    state.cardEdit = form ? { id, modified, form } : null;
    const first = el(form ? 'paymentMethodNickname' : 'paymentMethodCardNumber');
    if (first) first.focus();
  }

  async function saveCardModal() {
    if (!state.modal || state.modal.node !== el('paymentMethodModal')) return;
    const edit = state.cardEdit;
    const errorNode = el('paymentMethodModalError');
    const entered = {};
    for (const [name, field] of CARD_TEXT_FIELDS) entered[name] = value(field).trim();
    const number = value('paymentMethodCardNumber').trim();
    const cvv = value('paymentMethodCvv').trim();
    const month = value('paymentMethodExpiryMonth');
    const year = value('paymentMethodExpiryYear').trim();
    const expiryChanged = !edit || month !== edit.form.expiryMonth || year !== edit.form.expiryYear;
    // A new card needs its number, expiry and holder. An edit cannot clear
    // the expiry or holder a card has; an imported card that never had them
    // can still be edited without them.
    const needsHolder = !edit || !!edit.form.cardholderName;
    const needsExpiry = !edit || !!(edit.form.expiryMonth || edit.form.expiryYear) || !!(month || year);
    if ((!edit && !number) || (needsHolder && !entered.cardholderName) || (needsExpiry && (!month || !year))) {
      showCopyError(errorNode, COPY.cardRequired);
      return;
    }
    if (number && !isCardNumber(number)) {
      showCopyError(errorNode, COPY.badCardNumber);
      return;
    }
    // A saved card past its expiry can still have its billing edited.
    if (expiryChanged && needsExpiry && !isFutureExpiry(month, year)) {
      showCopyError(errorNode, COPY.badExpiry);
      return;
    }
    if (cvv && !/^\d{3,4}$/.test(cvv)) {
      showCopyError(errorNode, COPY.badCvv);
      return;
    }
    const button = el('paymentMethodModalSave');
    setBusy(button, true);
    let result;
    if (!edit) {
      const card = { cardNumber: number, expiryMonth: month, expiryYear: year };
      if (cvv) card.cvv = cvv;
      for (const [name] of CARD_TEXT_FIELDS) {
        if (entered[name]) card[name] = entered[name];
      }
      result = await client().saveCard(card);
    } else {
      const form = edit.form;
      const change = { expectedModified: edit.modified };
      for (const [name] of CARD_TEXT_FIELDS) {
        if (entered[name] !== form[name]) change[name] = entered[name];
      }
      if (expiryChanged && needsExpiry) {
        change.expiryMonth = month;
        change.expiryYear = year;
      }
      if (number) change.cardNumber = number;
      if (cvv) change.cvv = cvv;
      result = await client().updateCard(edit.id, change);
    }
    setValue('paymentMethodCardNumber', '');
    setValue('paymentMethodCvv', '');
    setBusy(button, false);
    if (!result || !result.ok) {
      showError(errorNode, result);
      if (staleView(result)) refresh();
      return;
    }
    closeModal();
    toast(edit ? COPY.cardUpdated : COPY.cardSaved);
    noteTurnedOn(result.turnedOn);
    state.tab = 'cards';
    await refresh();
  }

  // ---- The groups agents may use --------------------------------------------

  /**
   * Draws a checklist of groups into container. groups: [{ id, name,
   * depth, parentId, entries }], the root first; on: a Map of id -> false
   * for a group agents may not use. A group turned off greys out the
   * groups inside it, which follow it; the root's row stands for the
   * entries in no group, and covers only those. options: { rootLabel (the
   * root row's copy, COPY.topLevel by default), onChange() }. Returns {
   * choices() -> [{ id, agents }], allowed(id) -> whether agents may use
   * the entries directly in that group }. choices() names each group that
   * is off, and each that was off and is on again; the service keeps the
   * setting of a group it is not told about, so the list stays short in a
   * file with many groups.
   */
  function groupPicker(container, groups, on, options) {
    const opts = options || {};
    if (container) container.textContent = '';
    const rootId = groups.length ? groups[0].id : '';
    const parents = new Map(groups.map((group) => [group.id, group.parentId]));
    const boxes = new Map();
    const open = (id) => on.get(id) !== false;
    const wasOpen = new Map(groups.map((group) => [group.id, open(group.id)]));
    // Whether every group above id, the root aside, is open to agents.
    const reachable = (id) => {
      for (let parent = parents.get(id); parent && parent !== rootId; parent = parents.get(parent)) {
        if (!open(parent)) return false;
      }
      return true;
    };
    const sync = () => {
      for (const [id, box] of boxes) {
        const allowed = reachable(id);
        box.disabled = !allowed;
        box.checked = allowed && open(id);
      }
    };
    for (const group of groups) {
      const row = make('label', 'credential-checkbox vault-group-row');
      if (row.style && typeof row.style.setProperty === 'function') {
        row.style.setProperty('--vault-depth', String(Math.min(Math.max(0, Number(group.depth) || 0), MAX_GROUP_INDENT)));
      }
      const box = make('input');
      box.type = 'checkbox';
      box.dataset.groupId = group.id;
      box.addEventListener('change', () => {
        on.set(group.id, !!box.checked);
        sync();
        if (typeof opts.onChange === 'function') opts.onChange();
      });
      row.appendChild(box);
      const name = make('span', 'vault-group-name');
      if (group.id === rootId) say(name, opts.rootLabel || COPY.topLevel);
      else if (group.name) {
        writePlain(name, group.name);
        name.setAttribute('translate', 'no');
      } else say(name, COPY.unnamedGroup);
      row.appendChild(name);
      // The number is for the eye; a screen reader hears "Entries: N".
      const entries = make('span', 'n');
      entries.setAttribute('translate', 'no');
      entries.setAttribute('aria-hidden', 'true');
      entries.textContent = count(group.entries);
      row.appendChild(entries);
      const spoken = make('span', 'visually-hidden');
      say(spoken, COPY.groupEntries, { count: count(group.entries) });
      row.appendChild(spoken);
      if (container) container.appendChild(row);
      boxes.set(group.id, box);
    }
    sync();
    return {
      choices: () => groups
        .filter((group) => !open(group.id) || !wasOpen.get(group.id))
        .map((group) => ({ id: group.id, agents: open(group.id) })),
      allowed: (id) => (id === rootId ? open(id) : open(id) && reachable(id)),
    };
  }

  function firstBox(container) {
    const box = container && typeof container.querySelector === 'function' ? container.querySelector('input') : null;
    if (box) box.focus();
  }

  async function openGroups(opener) {
    if (viewState() !== 'unlocked') return;
    const result = await client().agentGroups();
    if (!result || !result.ok || !Array.isArray(result.groups)) {
      const [english, subs] = errorCopy(result);
      toast(fsbUiLine(english, subs), 'error');
      if (staleView(result)) refresh();
      return;
    }
    openModal(el('vaultGroupsModal'), opener);
    const on = new Map(result.groups.map((group) => [group.id, group.agents !== false]));
    state.groupsEdit = { picker: groupPicker(el('vaultGroupsList'), result.groups, on), busy: false };
    hideError(el('vaultGroupsError'));
    firstBox(el('vaultGroupsList'));
  }

  async function saveGroups() {
    const edit = state.groupsEdit;
    if (!edit || edit.busy || !state.modal || state.modal.node !== el('vaultGroupsModal')) return;
    const button = el('vaultGroupsSave');
    edit.busy = true;
    setBusy(button, true);
    const result = await client().setAgentGroups(edit.picker.choices());
    edit.busy = false;
    setBusy(button, false);
    if (state.groupsEdit !== edit) return;
    if (!result || !result.ok) {
      showError(el('vaultGroupsError'), result);
      if (staleView(result)) refresh();
      return;
    }
    closeModal();
    toast(COPY.groupsSaved);
    await refresh();
  }

  // ---- Import -------------------------------------------------------------

  function io() {
    return root.fsbVaultIo;
  }

  function importSizeMb() {
    const tools = io();
    return String(Math.floor(((tools && tools.MAX_FILE_BYTES) || 25 * 1024 * 1024) / (1024 * 1024)));
  }

  function importMaxLanes() {
    const tools = io();
    return String((tools && tools.MAX_ARGON2_PARALLELISM) || 16);
  }

  // The copy for a file that did not open: [english, subs].
  function openErrorCopy(result) {
    const code = result && result.errorCode;
    const reason = result && result.reason;
    if (code === 'vault_import_bad_key') return [reason === 'key_file' ? COPY.badKeyFile : COPY.badKey];
    if (code === 'vault_import_unsupported') {
      switch (reason) {
        case 'not_kdbx': return [COPY.notKdbx];
        case 'cipher': return [result.cipher === 'twofish' ? COPY.twofish : COPY.unsupported];
        case 'kdf_limits': return [COPY.kdfLimits];
        case 'kdf_lanes': return [COPY.kdfLanes, { max: importMaxLanes() }];
        case 'too_large': return [COPY.tooLarge, { size: importSizeMb() }];
        case 'corrupt': return [COPY.damaged];
        default: return [COPY.unsupported];
      }
    }
    if (code === 'vault_unavailable') return [COPY.cantOpenHere];
    return [COPY.failed];
  }

  function dropImport() {
    state.io = null;
    if (io()) io().discard();
    // A file input keeps the File it was given until it is cleared.
    for (const id of ['vaultImportFile', 'vaultImportKeyFileInput']) {
      const input = el(id);
      if (input) input.value = '';
    }
  }

  // Import .kdbx: the file picker first. With no vault yet, Choose a PIN
  // comes once the file is open and the person presses Import.
  function startImport(opener) {
    const view = viewState();
    const input = el('vaultImportFile');
    if ((view !== 'none' && view !== 'unlocked') || !input || !io()) return;
    state.importOpener = opener || null;
    input.value = '';
    input.click();
  }

  function onImportFile() {
    const input = el('vaultImportFile');
    const file = input && input.files && input.files[0];
    if (!file) return;
    openImportModal(file, state.importOpener);
  }

  function setKeyFile(file) {
    if (state.io) state.io.keyFile = file || null;
    writePlain(el('vaultImportKeyFileName'), file ? String(file.name || '') : '');
    show(el('vaultImportKeyFileClear'), !!file);
  }

  function chooseKeyFile() {
    const input = el('vaultImportKeyFileInput');
    if (!state.io || state.io.busy || !input) return;
    input.value = '';
    input.click();
  }

  function onKeyFile() {
    const input = el('vaultImportKeyFileInput');
    const file = input && input.files && input.files[0];
    if (file && state.io) setKeyFile(file);
  }

  function openImportModal(file, opener) {
    openModal(el('vaultImportModal'), opener);
    if (io()) io().discard();
    state.io = { stage: 'open', file, keyFile: null, preview: null, vault: null, picker: null, busy: false, handoff: false, created: false };
    writePlain(el('vaultImportFileName'), String(file.name || ''));
    setValue('vaultImportPassword', '');
    setKeyFile(null);
    hideError(el('vaultImportError'));
    renderImport();
    if (Number(file.size) > io().MAX_FILE_BYTES) showCopyError(el('vaultImportError'), COPY.tooLarge, { size: importSizeMb() });
    const field = el('vaultImportPassword');
    if (field) field.focus();
  }

  function renderImport() {
    const flow = state.io;
    if (!flow) return;
    const opening = flow.stage === 'open' || flow.stage === 'opening';
    show(el('vaultImportOpenGroup'), opening);
    show(el('vaultImportPreview'), !opening);
    const progress = el('vaultImportProgress');
    const working = flow.stage === 'opening' || flow.stage === 'importing';
    show(progress, working);
    if (working) say(progress, flow.stage === 'opening' ? COPY.opening : COPY.importing);
    say(el('vaultImportSubmit'), opening ? COPY.open : COPY.importIt);
    setBusy(el('vaultImportSubmit'), working);
    for (const id of ['vaultImportPassword', 'vaultImportKeyFileBtn', 'vaultImportKeyFileClear']) setBusy(el(id), working);
    const list = el('vaultImportGroups');
    if (list && typeof list.querySelectorAll === 'function') {
      for (const box of list.querySelectorAll('input')) {
        if (working) box.disabled = true;
      }
    }
  }

  function previewLine(parent, english, subs) {
    const line = make('p', 'credential-vault-helper');
    say(line, english, subs);
    parent.appendChild(line);
  }

  function renderImportPreview(flow) {
    const summary = el('vaultImportSummary');
    const preview = flow.preview;
    const counts = preview.counts || {};
    const adopt = flow.vault.vaultEmpty === true;
    if (summary) {
      summary.textContent = '';
      previewLine(summary, COPY.importCounts, { logins: count(counts.logins), cards: count(counts.cards), codes: count(counts.oneTimeCodes) });
      if (counts.other > 0) previewLine(summary, COPY.importOther, { count: count(counts.other) });
      if (!adopt && flow.vault.existing > 0) previewLine(summary, COPY.importExisting, { count: count(flow.vault.existing) });
      if (counts.noWebsite > 0) previewLine(summary, COPY.importNoWebsite, { count: count(counts.noWebsite) });
      if (counts.hidden > 0) previewLine(summary, COPY.importHidden, { count: count(counts.hidden) });
      if (counts.recycleBin > 0) previewLine(summary, adopt ? COPY.importBinKept : COPY.importBinSkipped, { count: count(counts.recycleBin) });
    }
    // In a merge the file's top level lands in the vault's, and groups the
    // vault already has keep their setting until the person changes it.
    // The top level's row then covers the vault's own top-level entries
    // too, so it counts them and says so.
    const denied = new Set(adopt ? [] : flow.vault.denied || []);
    const on = new Map(preview.groups.map((group) => {
      const id = !adopt && group.id === preview.rootId && flow.vault.rootId ? flow.vault.rootId : group.id;
      return [group.id, !denied.has(id)];
    }));
    const groups = adopt ? preview.groups : preview.groups.map((group) => (group.id === preview.rootId
      ? Object.assign({}, group, { entries: (Number(group.entries) || 0) + (Number(flow.vault.rootEntries) || 0) })
      : group));
    flow.picker = groupPicker(el('vaultImportGroups'), groups, on, {
      rootLabel: adopt ? COPY.topLevel : COPY.topLevelMerge,
      onChange: () => renderTurnsOn(flow),
    });
    renderTurnsOn(flow);
  }

  // Says which settings the import will turn on: those the service could
  // still turn on, when agents may use a login (or a card) once the import
  // is done, given the groups ticked now. That one may be in the file or
  // already in the vault; the vault's own top-level entries follow the
  // file's top-level row in a merge.
  function renderTurnsOn(flow) {
    const node = el('vaultImportTurnsOn');
    if (!node || !flow.preview || !flow.picker) return;
    const could = new Set((flow.vault && flow.vault.turnsOn) || []);
    const held = (flow.vault && flow.vault.usable) || {};
    const rootOn = flow.picker.allowed(flow.preview.rootId);
    const usable = (kind, rootKind) => Number(held[kind]) > 0 || (rootOn && Number(held[rootKind]) > 0)
      || flow.preview.groups.some((group) => Number(group[kind]) > 0 && flow.picker.allowed(group.id));
    const login = could.has('enableLogin') && usable('logins', 'rootLogins');
    const cards = could.has('enableSavedPayments') && usable('cards', 'rootCards');
    if (login || cards) say(node, login && cards ? COPY.turnsOnBoth : login ? COPY.turnsOnLogin : COPY.turnsOnCards);
    else writePlain(node, '');
    show(node, login || cards);
  }

  async function submitImport() {
    const flow = state.io;
    if (!flow || flow.busy || !state.modal || state.modal.node !== el('vaultImportModal')) return undefined;
    if (flow.stage === 'open') return openImportFile(flow);
    if (flow.stage === 'preview') return commitImport(flow);
    return undefined;
  }

  async function openImportFile(flow) {
    const errorNode = el('vaultImportError');
    hideError(errorNode);
    if (Number(flow.file.size) > io().MAX_FILE_BYTES) {
      showCopyError(errorNode, COPY.tooLarge, { size: importSizeMb() });
      return;
    }
    const password = value('vaultImportPassword');
    setValue('vaultImportPassword', '');
    flow.busy = true;
    flow.stage = 'opening';
    renderImport();
    let keyBytes = null;
    let result;
    try {
      const bytes = await flow.file.arrayBuffer();
      if (flow.keyFile) keyBytes = new Uint8Array(await flow.keyFile.arrayBuffer());
      result = await io().openDatabase(bytes, { password, keyFile: keyBytes });
    } catch (_error) {
      result = { ok: false, errorCode: 'vault_unavailable' };
    } finally {
      if (keyBytes) keyBytes.fill(0);
    }
    let vault = null;
    const view = viewState();
    if (result && result.ok && (view === 'unlocked' || view === 'none')) {
      const preview = result.preview;
      vault = await client().importPreview(preview.entryIds, preview.groups.map((group) => group.id));
    }
    // Closed meanwhile: the file it opened was dropped with the dialog.
    if (state.io !== flow) return;
    flow.busy = false;
    if (!result || !result.ok || (vault && !vault.ok)) {
      if (io().hasPending()) io().discard();
      flow.stage = 'open';
      renderImport();
      if (vault && !vault.ok) {
        showError(errorNode, vault);
        if (staleView(vault)) refresh();
      } else {
        const [english, subs] = openErrorCopy(result);
        showCopyError(errorNode, english, subs);
      }
      const field = el('vaultImportPassword');
      if (field) field.focus();
      return;
    }
    flow.preview = result.preview;
    flow.vault = vault || { vaultEmpty: true, existing: 0, rootId: '', rootEntries: 0, denied: [], turnsOn: [] };
    flow.stage = 'preview';
    renderImportPreview(flow);
    renderImport();
    firstBox(el('vaultImportGroups'));
  }

  function commitImport(flow) {
    const choices = flow.picker ? flow.picker.choices() : [];
    if (viewState() !== 'none') return runImport(flow, choices);
    // No vault yet: Choose a PIN, then import into the new vault.
    flow.handoff = true;
    const pinConfig = {
      mode: 'create',
      opener: state.modal && state.modal.opener,
      keep: true,
      run: (pins) => client().setup(pins.next),
      done: () => {
        state.backupNudge = true;
        toast(COPY.vaultCreated);
        if (state.io !== flow) return;
        flow.handoff = false;
        flow.created = true;
        openModal(el('vaultImportModal'), pinConfig.opener);
        runImport(flow, choices);
      },
      closed: () => {
        if (!pinConfig.succeeded && state.io === flow) dropImport();
      },
    };
    return openPinModal(pinConfig);
  }

  async function runImport(flow, choices) {
    const errorNode = el('vaultImportError');
    hideError(errorNode);
    flow.busy = true;
    flow.stage = 'importing';
    renderImport();
    const transfer = await io().takeTransfer();
    const result = transfer && transfer.ok ? await client().importVault(transfer.transfer, transfer.key, choices) : transfer;
    if (state.io !== flow) {
      refresh();
      return;
    }
    flow.busy = false;
    if (!result || !result.ok) {
      // The opened file went with the transfer copy: open it again to retry.
      flow.stage = 'open';
      flow.preview = null;
      renderImport();
      showError(errorNode, result);
      if (staleView(result)) refresh();
      const field = el('vaultImportPassword');
      if (field) field.focus();
      return;
    }
    closeModal();
    toast(fsbUiLine(COPY.importDone, { added: count(result.added), updated: count(result.updated), unchanged: count(result.unchanged) }));
    noteTurnedOn(result.turnedOn);
    if (flow.created) state.backupNudge = true;
    await refresh();
  }

  // ---- Export -------------------------------------------------------------

  function exportOwn() {
    const own = el('vaultExportModeOwn');
    return !!own && own.checked === true;
  }

  function startExport(opener) {
    if (viewState() !== 'unlocked' || !io()) return;
    openModal(el('vaultExportModal'), opener);
    state.exportFlow = {
      stage: 'form',
      busy: false,
      passphrase: io().generatePassphrase(),
      keyFile: null,
      keyFileName: '',
      keyFileSaved: false,
      warned: false,
      recorded: false,
      exportId: '',
    };
    const generated = el('vaultExportModeGenerated');
    const own = el('vaultExportModeOwn');
    if (generated) generated.checked = true;
    if (own) own.checked = false;
    for (const id of ['vaultExportSaved', 'vaultExportKeyFile']) {
      const box = el(id);
      if (box) box.checked = false;
    }
    setValue('vaultExportPassword', '');
    setValue('vaultExportPasswordConfirm', '');
    writePlain(el('vaultExportPassphrase'), state.exportFlow.passphrase);
    if (state.pins.export) {
      state.pins.export.clear();
      state.pins.export.setDigitCount((state.status && state.status.pinLength) || 6);
    }
    hideError(el('vaultExportError'));
    renderExport();
    if (generated) generated.focus();
  }

  function suggestPassphrase() {
    const flow = state.exportFlow;
    if (!flow || flow.busy || flow.stage !== 'form') return;
    flow.passphrase = io().generatePassphrase();
    writePlain(el('vaultExportPassphrase'), flow.passphrase);
    const saved = el('vaultExportSaved');
    if (saved) saved.checked = false;
  }

  function renderExport() {
    const flow = state.exportFlow;
    if (!flow) return;
    const done = flow.stage === 'done';
    const working = flow.stage === 'exporting';
    const own = exportOwn();
    show(el('vaultExportForm'), !done);
    show(el('vaultExportDone'), done);
    show(el('vaultExportGeneratedGroup'), !own);
    show(el('vaultExportOwnGroup'), own);
    const progress = el('vaultExportProgress');
    show(progress, working);
    if (working) say(progress, COPY.exporting);
    show(el('vaultExportSubmit'), !done);
    setBusy(el('vaultExportSubmit'), working);
    setBusy(el('vaultExportCancel'), working);
    setBusy(el('vaultExportClose'), working);
    say(el('vaultExportCancel'), done ? COPY.done : COPY.cancel);
    for (const id of ['vaultExportModeGenerated', 'vaultExportModeOwn', 'vaultExportSuggest', 'vaultExportSaved',
      'vaultExportPassword', 'vaultExportPasswordConfirm', 'vaultExportKeyFile']) setBusy(el(id), working);
    if (state.pins.export) state.pins.export.setDisabled(working);
  }

  async function submitExport() {
    const flow = state.exportFlow;
    if (!flow || flow.busy || flow.stage !== 'form' || !state.modal || state.modal.node !== el('vaultExportModal')) return;
    const errorNode = el('vaultExportError');
    let password;
    if (exportOwn()) {
      password = value('vaultExportPassword');
      if (password.length < MIN_EXPORT_PASSWORD) {
        showCopyError(errorNode, COPY.passwordTooShort, { count: String(MIN_EXPORT_PASSWORD) });
        return;
      }
      if (password !== value('vaultExportPasswordConfirm')) {
        setValue('vaultExportPasswordConfirm', '');
        showCopyError(errorNode, COPY.passwordsDiffer);
        return;
      }
    } else {
      const saved = el('vaultExportSaved');
      if (!saved || !saved.checked) {
        showCopyError(errorNode, COPY.exportSaveFirst);
        return;
      }
      password = flow.passphrase;
    }
    const pinLength = (state.status && state.status.pinLength) || 6;
    const pin = state.pins.export ? state.pins.export.getValue() : '';
    if (pin.length !== pinLength) {
      showCopyError(errorNode, COPY.allDigits, { count: String(pinLength) });
      return;
    }
    const keyBox = el('vaultExportKeyFile');
    hideError(errorNode);
    flow.busy = true;
    flow.stage = 'exporting';
    renderExport();
    const result = await client().exportVault(pin, password, !!keyBox && keyBox.checked === true);
    if (state.pins.export) state.pins.export.clear();
    if (state.exportFlow !== flow) return;
    flow.busy = false;
    if (!result || !result.ok || typeof result.file !== 'string') {
      flow.stage = 'form';
      renderExport();
      notePause(result);
      showError(errorNode, result, { pinLength, exportPassword: true });
      if (staleView(result)) refresh();
      else if (state.pins.export) state.pins.export.focus();
      return;
    }
    setValue('vaultExportPassword', '');
    setValue('vaultExportPasswordConfirm', '');
    writePlain(el('vaultExportPassphrase'), '');
    flow.passphrase = '';
    const when = new Date(Date.now());
    const fileName = io().exportFileName(when, 'kdbx');
    io().download(result.file, fileName);
    flow.keyFile = typeof result.keyFile === 'string' ? result.keyFile : null;
    flow.keyFileName = io().exportFileName(when, 'keyx');
    flow.exportId = typeof result.exportId === 'string' ? result.exportId : '';
    flow.stage = 'done';
    // A browser that already holds a file of that name adds " (1)" before
    // the extension, so the line names the file without it.
    say(el('vaultExportDoneText'), COPY.exportDone, { file: fileName.replace(/\.kdbx$/, ''), count: count(result.entries) });
    show(el('vaultExportKeyFileDone'), !!flow.keyFile);
    renderExport();
    const next = el(flow.keyFile ? 'vaultExportKeyFileSave' : 'vaultExportCancel');
    if (next) next.focus();
    // Without a key file the export is a backup now; with one, once the
    // key file is saved too.
    if (!flow.keyFile) recordExport(flow);
  }

  function saveExportKeyFile() {
    const flow = state.exportFlow;
    if (!flow || flow.stage !== 'done' || !flow.keyFile) return;
    io().download(flow.keyFile, flow.keyFileName);
    flow.keyFileSaved = true;
    hideError(el('vaultExportError'));
    const done = el('vaultExportCancel');
    if (done) done.focus();
    recordExport(flow);
  }

  // Tells the service this export's files are saved, so it counts as the
  // last backup and the backup nudge gives way. Its id keeps another
  // page's export, made meanwhile, from being recorded in its place.
  async function recordExport(flow) {
    if (flow.recorded) return;
    flow.recorded = true;
    const result = await client().exportSaved(flow.exportId);
    if (result && result.ok && result.recorded) state.backupNudge = false;
    await refresh();
  }

  // ---- Wiring -------------------------------------------------------------

  function on(id, type, handler) {
    const node = el(id);
    if (node) node.addEventListener(type, handler);
  }

  function makePins() {
    if (typeof createPinInput !== 'function') return;
    // Each row is a group named by its visible label. label[for] names only
    // the first box, and that box's own "Digit 1 of N" replaces it; pointing
    // the group at the label keeps the name in step when say() or a
    // language change rewrites the label.
    const make = (containerId, inputId, length, onComplete) => {
      const container = el(containerId);
      if (!container) return null;
      const label = document.querySelector('label[for="' + inputId + '"]');
      if (label && !label.id) label.id = inputId + 'Label';
      return createPinInput(container, length, { id: inputId, onComplete, labelledBy: label ? label.id : '' });
    };
    state.pins.unlock = make('vaultUnlockPin', 'vaultUnlockPinInput', 6, () => unlock());
    // Set Up Vault waits for its button: a full PIN moves on to Confirm, and
    // Enter on a full Confirm sets the vault up.
    state.pins.setup = make('vaultSetupPin', 'vaultSetupPinInput', 6, () => {
      if (state.pins.setupConfirm) state.pins.setupConfirm.focus();
    });
    state.pins.setupConfirm = make('vaultSetupConfirm', 'vaultSetupConfirmInput', 6, null);
    const confirmRow = el('vaultSetupConfirm');
    if (confirmRow) {
      confirmRow.addEventListener('keydown', (event) => {
        if (event.key === 'Enter') setupVault();
      });
    }
    state.pins.legacy = make('legacyVaultPin', 'legacyVaultPinInput', 6, null);
    // A complete PIN, or Enter on one, moves on to the next field, or
    // submits the dialog from its last field.
    state.pins.current = make('vaultPinCurrent', 'vaultPinCurrentInput', 6, () => {
      const config = state.pinModal;
      if (config && config.mode === 'change' && state.pins.next) state.pins.next.focus();
      else submitPinModal();
    });
    state.pins.next = make('vaultPinNew', 'vaultPinNewInput', 6, () => {
      if (state.pins.confirm) state.pins.confirm.focus();
    });
    state.pins.confirm = make('vaultPinConfirm', 'vaultPinConfirmInput', 6, () => submitPinModal());
    state.pins.export = make('vaultExportPin', 'vaultExportPinInput', 6, () => submitExport());
  }

  /** Wires the page once; options.js calls it after the DOM is ready. */
  function init() {
    if (state.initialized) return;
    state.initialized = true;
    makePins();
    on('vaultUnlockBtn', 'click', () => unlock());
    on('vaultForgotPinBtn', 'click', (event) => resetVault({ opener: event.currentTarget }));
    on('vaultResetBrokenBtn', 'click', (event) => resetVault({ opener: event.currentTarget }));
    on('vaultRetryBtn', 'click', () => refresh());
    on('vaultLockBtn', 'click', () => lock());
    on('vaultChangePinBtn', 'click', (event) => changePin(event.currentTarget));
    on('vaultPinNudgeBtn', 'click', (event) => changePin(event.currentTarget));
    on('vaultDeleteBtn', 'click', (event) => resetVault({ opener: event.currentTarget }));
    on('vaultRestoreAckBtn', 'click', () => acknowledgeRestore());
    on('vaultIdleLock', 'change', () => setIdleLock());
    for (const setting of AUTO_ON_SETTINGS) on(setting, 'change', () => saveSwitch(setting));
    on('vaultSetupBtn', 'click', () => setupVault());
    for (const length of NEW_PIN_LENGTHS) on('vaultSetupLength' + length, 'click', () => chooseSetupLength(length));
    on('vaultAddLoginBtn', 'click', (event) => withVault(() => openLoginModal(null, event.currentTarget), event.currentTarget));
    on('vaultAddCardBtn', 'click', (event) => withVault(() => openCardModal(null, event.currentTarget), event.currentTarget));
    on('legacyVaultMoveBtn', 'click', () => moveLegacy());
    on('legacyVaultDeleteBtn', 'click', () => deleteLegacy());
    on('legacyVaultDoneBtn', 'click', () => {
      state.legacyStage = 'ask';
      state.legacyResult = null;
      render();
    });
    for (const [id, tab] of [['vaultTabLogins', 'logins'], ['vaultTabCards', 'cards']]) {
      on(id, 'click', () => {
        state.tab = tab;
        render();
      });
    }
    on('credentialSearch', 'input', (event) => {
      state.query = String(event.target.value || '');
      filterItems();
    });
    on('credentialModalSave', 'click', () => saveLoginModal());
    on('credModalAddField', 'change', () => addExtraField());
    on('toggleCredModalPassword', 'click', () => {
      const field = el('credModalPassword');
      setPasswordShown(!!field && field.type === 'password');
    });
    on('paymentMethodModalSave', 'click', () => saveCardModal());
    on('paymentMethodCardNumber', 'input', (event) => showBrand(brandOf(event.target.value)));
    on('vaultPinSubmit', 'click', () => submitPinModal());
    for (const length of NEW_PIN_LENGTHS) on('vaultPinLength' + length, 'click', () => choosePinLength(length));
    on('vaultConfirmOk', 'click', () => runConfirm());
    on('vaultEmptyImportBtn', 'click', (event) => startImport(event.currentTarget));
    on('vaultImportBtn', 'click', (event) => startImport(event.currentTarget));
    on('vaultImportFile', 'change', () => onImportFile());
    on('vaultImportKeyFileBtn', 'click', () => chooseKeyFile());
    on('vaultImportKeyFileInput', 'change', () => onKeyFile());
    on('vaultImportKeyFileClear', 'click', () => setKeyFile(null));
    on('vaultImportSubmit', 'click', () => submitImport());
    on('vaultImportPassword', 'keydown', (event) => {
      if (event.key === 'Enter') {
        event.preventDefault();
        submitImport();
      }
    });
    on('vaultExportBtn', 'click', (event) => startExport(event.currentTarget));
    on('vaultBackupExportBtn', 'click', (event) => startExport(event.currentTarget));
    on('vaultExportModeGenerated', 'change', () => renderExport());
    on('vaultExportModeOwn', 'change', () => renderExport());
    on('vaultExportSuggest', 'click', () => suggestPassphrase());
    on('vaultExportSubmit', 'click', () => submitExport());
    on('vaultExportKeyFileSave', 'click', () => saveExportKeyFile());
    on('vaultGroupsBtn', 'click', (event) => openGroups(event.currentTarget));
    on('vaultGroupsSave', 'click', () => saveGroups());
    for (const id of MODALS) {
      const node = el(id);
      if (!node) continue;
      node.addEventListener('click', (event) => {
        const target = event.target;
        if (target && typeof target.closest === 'function' && target.closest('[data-vault-close]')) requestClose();
      });
    }
    document.addEventListener('keydown', onKeydown);
    if (root.addEventListener) root.addEventListener('pagehide', () => leave());
    const vault = client();
    if (vault && typeof vault.onChange === 'function') vault.onChange(() => refreshSoon());
    const chromeApi = root.chrome;
    if (chromeApi && chromeApi.storage && chromeApi.storage.onChanged && typeof chromeApi.storage.onChanged.addListener === 'function') {
      chromeApi.storage.onChanged.addListener(onStorageChange);
    }
  }

  /** The Vault section was shown: read the vault again. */
  function open() {
    if (!state.initialized) init();
    return refresh();
  }

  /** Another section was shown: nothing secret stays on the page. */
  function leave() {
    hideSecret();
    closeModal();
    clearLegacyFields();
    clearSetupFields();
    if (state.pins.unlock) state.pins.unlock.clear();
  }

  root.fsbVaultPage = Object.freeze({
    COPY,
    SHOW_MS,
    init,
    open,
    leave,
    refresh,
    isCardNumber,
    isFutureExpiry,
  });
})(typeof globalThis !== 'undefined' ? globalThis : this);
