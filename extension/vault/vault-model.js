/**
 * How FSB reads and writes logins and cards inside a KeePass database.
 *
 * Logins use KeePass's standard fields, as KeePassXC does:
 *   Title, UserName, Password (protected), URL, Notes;
 *   otp (protected): the one-time-code key as an otpauth:// URI;
 *   KP2A_URL, KP2A_URL_1, ...: more websites for the same login;
 *   entry custom data FSB_Match=exact: fill this host only, never its
 *   subdomains (logins FSB saves get it unless the person allows
 *   subdomains); FSB_LegacyKey: the storage key a converted login had in
 *   FSB's earlier vault.
 *
 * More fields (docs/vault-login-types.md): what a sign-in asks for beyond a
 * user name and password, each a KeePass string field with a role:
 *   identifier (a customer, account or company number), pin, memorable (a
 *   memorable word), answer (a security question's answer, named by the
 *   question), birthdate (YYYY-MM-DD), postcode, other.
 *   Presets take fixed English names ("PIN", "Customer number", "Memorable
 *   word", "Date of birth", "Postcode"); entry custom data FSB_Fields =
 *   {"v":1,"fields":[{"name","role"}]} records each field's role. A field
 *   it does not name (one another app wrote, "KPH: PIN" from
 *   KeePassXC-Browser) gets the role its name suggests (roleFromName).
 *   PINs, memorable words and answers are always protected. Names KeePass,
 *   one-time codes, cards and KeePassXC use are never taken
 *   (isReservedName), so a field can never add a website or turn a login
 *   into a card.
 *
 * Cards use the names proposed for KeePassXC's card layout (issue #8228):
 *   entry custom data KPEX_LayoutType=CreditCard;
 *   CardNumber (protected), CardHolderName, Expiry as MM/YYYY, CVV
 *   (protected), PIN (protected, only when given), CardType (the brand);
 *   BillingName, BillingAddressLine1, BillingAddressLine2, BillingCity,
 *   BillingState, BillingPostalCode, BillingCountry;
 *   and the entry's own expiry at the end of the card's expiry month.
 * Other apps' card fields are read too, never written:
 *   Strongbox:  CardholderName, ExpiryDate ("MM / yy");
 *   KeePassDX:  Number with Holder, and the entry's expiry date;
 *   Bitwarden (as KeePassXC imports it): card_number,
 *               card_cardholderName, card_expMonth, card_expYear,
 *               card_code, card_brand;
 *   older FSB:  BillingZIP for BillingPostalCode.
 *
 * Kinds: an entry is a card when it carries KPEX_LayoutType=CreditCard, or
 * a card number of 12 to 19 digits that passes the Luhn check in CardNumber
 * or card_number (or in Number beside a Holder, KeePassDX's own test).
 * Otherwise it is a login when it has a website, a user name or a
 * password, and 'other' when it has none (a note, say).
 *
 * What agents see: loginMetadata and cardMetadata. They never include a
 * password, one-time code or its key, card number, CVV, PIN, notes, custom
 * fields or custom data. A card title or holder name that could hold a
 * card number (nine or more digits however they are split, or eight digits
 * in a row of the card's own number) is replaced by the brand and last four
 * digits, or left empty, so a number kept there does not leak.
 *
 * What FSB's own Vault page reads to edit an entry: loginForm and
 * cardForm. They add notes, billing details and the names and roles of a
 * login's more fields (with values only for fields that are not secret),
 * for that page only, and still never hold a password, one-time-code key,
 * card number, CVV, PIN, memorable word or answer.
 *
 * Which entries agents may use: everything outside the Recycle Bin that is
 * not marked BrowserHideEntry, and (inDeniedGroup) not in a group the
 * person turned off for agents. An entry whose expiry time has passed is
 * not left out. A card's entry expires with the card, and a login's expiry
 * is usually a reminder to change the password, which still works.
 * (KeePassXC's browser integration hides expired entries unless "Allow
 * returning expired credentials" is on.)
 *
 * Ids are entry UUIDs as 32 lowercase hex characters.
 *
 * Entry views (viewOf, listEntries) are what extension/vault/site-match.js
 * matches. Their fields, customData and entry properties are not
 * enumerable, so JSON.stringify and object spread drop them; read secrets
 * only through loginSecrets, oneTimeCode and cardDetails, and never put
 * their results in a reply.
 *
 * Loads as a classic script after extension/vault/site-match.js and
 * extension/vault/totp.js (and lib/kdbxweb.min.js for the writers), where
 * it sets self.FsbVaultModel, and under Node's require.
 */
(function initFsbVaultModel(root) {
  'use strict';

  const FIELDS = Object.freeze({
    TITLE: 'Title',
    USERNAME: 'UserName',
    PASSWORD: 'Password',
    URL: 'URL',
    NOTES: 'Notes',
    OTP: 'otp',
  });

  const CARD_FIELDS = Object.freeze({
    NUMBER: 'CardNumber',
    HOLDER: 'CardHolderName',
    EXPIRY: 'Expiry',
    CVV: 'CVV',
    PIN: 'PIN',
    TYPE: 'CardType',
    BILLING_NAME: 'BillingName',
    BILLING_LINE1: 'BillingAddressLine1',
    BILLING_LINE2: 'BillingAddressLine2',
    BILLING_CITY: 'BillingCity',
    BILLING_STATE: 'BillingState',
    BILLING_POSTAL_CODE: 'BillingPostalCode',
    BILLING_COUNTRY: 'BillingCountry',
  });

  // Names read for each card value, the canonical one first.
  const CARD_ALIASES = Object.freeze({
    number: Object.freeze(['CardNumber', 'card_number']),
    keePassDxNumber: 'Number',
    keePassDxHolder: 'Holder',
    holder: Object.freeze(['CardHolderName', 'CardholderName', 'Holder', 'card_cardholderName']),
    expiry: Object.freeze(['Expiry', 'ExpiryDate']),
    expiryMonth: 'card_expMonth',
    expiryYear: 'card_expYear',
    cvv: Object.freeze(['CVV', 'card_code']),
    pin: Object.freeze(['PIN']),
    brand: Object.freeze(['CardType', 'card_brand']),
    billingName: Object.freeze(['BillingName']),
    billingLine1: Object.freeze(['BillingAddressLine1']),
    billingLine2: Object.freeze(['BillingAddressLine2']),
    billingCity: Object.freeze(['BillingCity']),
    billingState: Object.freeze(['BillingState']),
    billingPostalCode: Object.freeze(['BillingPostalCode', 'BillingZIP']),
    billingCountry: Object.freeze(['BillingCountry']),
  });

  const CUSTOM_DATA = Object.freeze({
    LAYOUT: 'KPEX_LayoutType',
    MATCH: 'FSB_Match',
    LEGACY_KEY: 'FSB_LegacyKey',
    SAVE_GROUP: 'FSB_SaveGroup',
    FIELDS: 'FSB_Fields',
  });

  // ---- More fields on a login ---------------------------------------------
  // What a sign-in may ask for beyond a user name and password
  // (docs/vault-login-types.md). Each is a KeePass string field: presets
  // under a fixed English name, a security question under the question,
  // and anything else under the name the person gave it.
  const EXTRA_ROLES = Object.freeze(['identifier', 'pin', 'memorable', 'answer', 'birthdate', 'postcode', 'other']);
  // Always written protected, whatever the input says.
  const ALWAYS_SECRET_ROLES = Object.freeze(['pin', 'memorable', 'answer']);
  // Protected unless the input says otherwise.
  const DEFAULT_SECRET_ROLES = Object.freeze(['pin', 'memorable', 'answer', 'birthdate', 'postcode']);
  const PRESET_NAMES = Object.freeze({
    identifier: 'Customer number',
    pin: 'PIN',
    memorable: 'Memorable word',
    birthdate: 'Date of birth',
    postcode: 'Postcode',
  });
  const MAX_EXTRA_FIELDS = 20;
  const MAX_EXTRA_NAME_LENGTH = 200;
  const MAX_EXTRA_VALUE_LENGTH = 2048;
  // The most more fields one entry lists (an imported entry may hold many).
  const MAX_LISTED_EXTRA_FIELDS = 50;
  // Names a field may never take: KeePass's own, and those other parts of
  // FSB read (websites, one-time codes, cards, passkeys, KeePassXC's data).
  const RESERVED_EXACT = Object.freeze(['title', 'username', 'password', 'url', 'notes', 'otp']);
  const RESERVED_PREFIXES = Object.freeze(['kp2a_url', 'totp ', 'timeotp-', 'hmacotp-', 'kpex_', 'kpxc_']);
  // A field name's role when FSB_Fields does not give one, read from the
  // name with accents, case and punctuation set aside.
  const ROLE_NAME_PATTERNS = Object.freeze([
    ['answer', /(security|secret|memorable|challenge) (question|answer)|geheimfrage|sicherheitsfrage|pregunta (de seguridad|secreta)|respuesta (de seguridad|secreta)|pergunta (de seguranca|secreta)|resposta (de seguranca|secreta)|pertanyaan (keamanan|rahasia)|jawaban (keamanan|rahasia)|秘密の質問|보안 ?질문|секретн\S* вопрос|контрольн\S* вопрос|密保|安全问题|安全問題/u],
    ['memorable', /memorable (word|information|info|data|name|place|date)|secret (word|phrase)|passphrase|palabra (secreta|clave memorable)|palavra (secreta|memoravel)|frase secreta|kata rahasia|frasa rahasia|merkwort|secret word|合言葉|秘密の言葉|кодов\S* слово|секретн\S* слово|密语|暗语/u],
    ['birthdate', /date of birth|birth ?date|birthday|^dob$|(^| )dob( |$)|geburtsdatum|fecha de nacimiento|data de nascimento|tanggal lahir|生年月日|생년월일|дата рождения|出生日期|生日/u],
    ['postcode', /post ?code|postal code|^zip( code)?$|(^| )zip( |$)|^plz$|postleitzahl|codigo postal|(^| )cep( |$)|kode pos|郵便番号|우편 ?번호|почтов\S* индекс|^индекс$|邮编|邮政编码|郵遞區號|郵政編碼/u],
    ['pin', /(^| )(pin|pins|pin code|pincode|mpin|passcode|pass code|passnumber|security number|geheimzahl|pin nummer)( |$)|暗証|пин|핀 ?번호|pin码|pin碼/u],
    ['identifier', /(^| )(customer|client|member|membership|account|contract|access|company|employer|organi[sz]ation|org|tenant|workspace|school|district|branch|library card|crn|policy|subscriber|registration|personal|user|login|logon) ?(number|no|nr|num|id|code|identifier)( |$)|kundennummer|zugangsnummer|anmeldename|legitimations ?id|vertragsnummer|kontonummer|filiale|numero de (cliente|cuenta|contrato|socio)|(numero|codigo|id) (do|da|de) (cliente|conta|contrato|empresa|assinante|associado)|(nomor|id) (pelanggan|rekening|kontrak|anggota|perusahaan)|お客さま番号|お客様番号|契約者番号|契約番号|店番号|口座番号|고객 ?번호|계좌 ?번호|이용자 ?번호|номер (клиента|договора|счета|счёта)|客户号|客户编号|客戶編號|客戶號碼|帐号|帳號|账号/u],
  ]);
  const CARD_LAYOUT = 'CreditCard';
  const EXACT_MATCH = 'exact';
  const SAVE_GROUP_NAME = 'FSB';

  const KIND = Object.freeze({ LOGIN: 'login', CARD: 'card', OTHER: 'other' });

  const BRAND_LABELS = Object.freeze({
    visa: 'Visa',
    mastercard: 'Mastercard',
    amex: 'American Express',
    discover: 'Discover',
    diners: 'Diners Club',
    jcb: 'JCB',
    unknown: 'Card',
  });

  const MAX_TITLE_LENGTH = 200;
  const MAX_USERNAME_LENGTH = 320;
  const MAX_NAME_LENGTH = 200;

  // ---- Dependencies -------------------------------------------------------

  function load(name, file) {
    if (root[name]) return root[name];
    if (typeof module !== 'undefined' && module.exports && typeof require === 'function') {
      // eslint-disable-next-line global-require
      return require(file);
    }
    throw new Error(name + ' is not loaded');
  }

  function siteMatch() {
    return load('FsbVaultSiteMatch', './site-match.js');
  }

  function totp() {
    return load('FsbVaultTotp', './totp.js');
  }

  function kdbx() {
    if (!root.kdbxweb || !root.kdbxweb.ProtectedValue) throw new Error('kdbxweb is not loaded');
    return root.kdbxweb;
  }

  function invalid(message, field) {
    const error = new Error(message);
    error.name = 'FsbVaultError';
    error.code = 'invalid_request';
    if (field) error.reason = field;
    return error;
  }

  // ---- Fields -------------------------------------------------------------

  function isMapLike(value) {
    return !!value && typeof value.get === 'function' && typeof value.keys === 'function';
  }

  function rawField(fields, name) {
    if (!fields || typeof fields !== 'object') return undefined;
    if (isMapLike(fields)) return fields.get(name);
    return Object.prototype.hasOwnProperty.call(fields, name) ? fields[name] : undefined;
  }

  function textOf(value) {
    if (value && typeof value === 'object' && typeof value.getText === 'function') value = value.getText();
    return typeof value === 'string' ? value : '';
  }

  /** A field's text, trimmed; '' when absent. */
  function fieldText(fields, name) {
    return textOf(rawField(fields, name)).trim();
  }

  // Whether a field holds anything, without decrypting a protected one.
  function hasFieldValue(fields, name) {
    const value = rawField(fields, name);
    if (value && typeof value === 'object' && typeof value.getText === 'function') {
      return !!value.value && value.value.length > 0;
    }
    return typeof value === 'string' && value.length > 0;
  }

  function firstText(fields, names) {
    for (const name of names) {
      const text = fieldText(fields, name);
      if (text) return text;
    }
    return '';
  }

  function customDataValue(customData, key) {
    return siteMatch().customDataValue(customData, key);
  }

  // Dates from another realm (an extension page's) count too.
  function isDate(value) {
    return Object.prototype.toString.call(value) === '[object Date]';
  }

  function clip(text, max) {
    const value = typeof text === 'string' ? text : '';
    return value.length > max ? value.slice(0, max) : value;
  }

  // ---- Card numbers -------------------------------------------------------

  /** Digits of a card number typed with spaces or hyphens; '' otherwise. */
  function cardDigits(text) {
    const value = String(text || '').trim();
    if (!/^[\d\s-]+$/.test(value)) return '';
    return value.replace(/[\s-]/g, '');
  }

  function luhnValid(digits) {
    const text = String(digits || '');
    if (!/^\d+$/.test(text)) return false;
    let sum = 0;
    let double = false;
    for (let i = text.length - 1; i >= 0; i -= 1) {
      let digit = text.charCodeAt(i) - 48;
      if (double) {
        digit *= 2;
        if (digit > 9) digit -= 9;
      }
      sum += digit;
      double = !double;
    }
    return sum % 10 === 0;
  }

  /** 12 to 19 digits that pass the Luhn check. */
  function isCardNumber(text) {
    const digits = cardDigits(text);
    return /^\d{12,19}$/.test(digits) && luhnValid(digits);
  }

  /**
   * The brand of a card number, with the names FSB's earlier vault used.
   * Mastercard's 2221-2720 range is matched in full here; the earlier
   * vault's pattern missed it.
   */
  function detectBrand(text) {
    const digits = cardDigits(text);
    if (!digits) return 'unknown';
    if (/^4\d{12}(\d{3}){0,2}$/.test(digits)) return 'visa';
    if (/^(5[1-5]\d{14}|(222[1-9]|22[3-9]\d|2[3-6]\d\d|27[01]\d|2720)\d{12})$/.test(digits)) return 'mastercard';
    if (/^3[47]\d{13}$/.test(digits)) return 'amex';
    if (/^(6011\d{12}|65\d{14}|64[4-9]\d{13})$/.test(digits)) return 'discover';
    if (/^(30[0-5]\d{11}|36\d{12}|38\d{12}|39\d{12})$/.test(digits)) return 'diners';
    if (/^(2131|1800|35\d{3})\d{11}$/.test(digits)) return 'jcb';
    return 'unknown';
  }

  /** A brand from a stored CardType or card_brand value. */
  function brandFromLabel(text) {
    const value = String(text || '').toLowerCase().replace(/[^a-z]/g, '');
    if (!value) return 'unknown';
    if (value === 'visa' || value.startsWith('visa')) return 'visa';
    if (value === 'mc' || value.startsWith('mastercard')) return 'mastercard';
    if (value === 'amex' || value.startsWith('americanexpress')) return 'amex';
    if (value.startsWith('discover')) return 'discover';
    if (value.startsWith('diners')) return 'diners';
    if (value === 'jcb') return 'jcb';
    return 'unknown';
  }

  // The card number an entry holds, as digits, or ''.
  // marked: the entry is a card by its layout, so any digits count.
  function cardNumberOf(fields, marked) {
    for (const name of CARD_ALIASES.number) {
      const digits = cardDigits(fieldText(fields, name));
      if (digits && (marked || isCardNumber(digits))) return digits;
    }
    const dx = cardDigits(fieldText(fields, CARD_ALIASES.keePassDxNumber));
    if (dx && (marked || (fieldText(fields, CARD_ALIASES.keePassDxHolder) && isCardNumber(dx)))) return dx;
    return '';
  }

  function isCardLayout(customData) {
    return customDataValue(customData, CUSTOM_DATA.LAYOUT).toLowerCase() === CARD_LAYOUT.toLowerCase();
  }

  // ---- Expiry -------------------------------------------------------------

  function fullYear(text) {
    const value = String(text || '').trim();
    if (/^\d{4}$/.test(value)) return Number(value);
    if (/^\d{2}$/.test(value)) return 2000 + Number(value);
    return null;
  }

  function monthOf(text) {
    const value = String(text || '').trim();
    if (!/^\d{1,2}$/.test(value)) return null;
    const month = Number(value);
    return month >= 1 && month <= 12 ? month : null;
  }

  /**
   * { month, year } from "MM/YYYY", "MM/YY", "MM / yy" (Strongbox),
   * "MM-YYYY" or "YYYY-MM"; null for anything else.
   */
  function parseExpiry(text) {
    const value = String(text || '').trim();
    let match = /^(\d{1,2})\s*[/.-]\s*(\d{2}|\d{4})$/.exec(value);
    if (match) {
      const month = monthOf(match[1]);
      const year = fullYear(match[2]);
      return month && year ? { month, year } : null;
    }
    match = /^(\d{4})-(\d{1,2})$/.exec(value);
    if (match) {
      const month = monthOf(match[2]);
      return month ? { month, year: Number(match[1]) } : null;
    }
    return null;
  }

  function pad2(number) {
    return String(number).padStart(2, '0');
  }

  /** The last second of a card's expiry month, in UTC. */
  function endOfMonth(month, year) {
    return new Date(Date.UTC(year, month, 0, 23, 59, 59));
  }

  function expiryOf(fields, times) {
    const stored = parseExpiry(firstText(fields, CARD_ALIASES.expiry));
    if (stored) return stored;
    const month = monthOf(fieldText(fields, CARD_ALIASES.expiryMonth));
    const year = fullYear(fieldText(fields, CARD_ALIASES.expiryYear));
    if (month && year) return { month, year };
    // KeePassDX keeps a card's expiry as the entry's own.
    if (times && times.expires === true && isDate(times.expiryTime)) {
      return { month: times.expiryTime.getUTCMonth() + 1, year: times.expiryTime.getUTCFullYear() };
    }
    return null;
  }

  // ---- Kinds --------------------------------------------------------------

  function entryParts(entry) {
    return {
      fields: entry ? entry.fields : undefined,
      customData: entry ? entry.customData : undefined,
    };
  }

  /** 'card', 'login' or 'other' for a kdbxweb entry or an entry view. */
  function classify(entry) {
    const { fields, customData } = entryParts(entry);
    if (isCardLayout(customData) || cardNumberOf(fields, false)) return KIND.CARD;
    if (siteMatch().siteUrls(fields).length > 0
        || fieldText(fields, FIELDS.USERNAME)
        || hasFieldValue(fields, FIELDS.PASSWORD)) return KIND.LOGIN;
    return KIND.OTHER;
  }

  // ---- Views --------------------------------------------------------------

  function hexId(item) {
    const uuid = item && item.uuid;
    if (!uuid) return '';
    const bytes = new Uint8Array(uuid.bytes);
    let hex = '';
    for (let i = 0; i < bytes.length; i += 1) hex += bytes[i].toString(16).padStart(2, '0');
    return hex;
  }

  function recycleBinOf(db) {
    const uuid = db && db.meta && db.meta.recycleBinUuid;
    if (!uuid || uuid.empty || typeof db.getGroup !== 'function') return null;
    return db.getGroup(uuid) || null;
  }

  function groupChain(entry) {
    const chain = [];
    for (let group = entry && entry.parentGroup; group; group = group.parentGroup) chain.unshift(group);
    return chain;
  }

  function hidden(target, name, value) {
    Object.defineProperty(target, name, { value, enumerable: false });
  }

  /**
   * The view site-match and the projections read:
   *   { id, kind, group (path below the root, "Work/Mail"), groupId,
   *     groupIds (root first), modified, inRecycleBin }
   * with fields, customData and the kdbxweb entry itself as non-enumerable
   * properties.
   */
  function viewOf(db, entry) {
    const chain = groupChain(entry);
    const bin = recycleBinOf(db);
    const view = {
      id: hexId(entry),
      kind: classify(entry),
      group: chain.slice(1).map((group) => group.name || '').join('/'),
      groupId: chain.length ? hexId(chain[chain.length - 1]) : '',
      groupIds: chain.map(hexId),
      modified: entry.times && isDate(entry.times.lastModTime) ? entry.times.lastModTime.getTime() : 0,
      inRecycleBin: !!bin && chain.indexOf(bin) >= 0,
    };
    hidden(view, 'fields', entry.fields);
    hidden(view, 'customData', entry.customData);
    hidden(view, 'times', entry.times);
    hidden(view, 'entry', entry);
    return view;
  }

  /** A view of every entry in the database, Recycle Bin included. */
  function listEntries(db) {
    return Array.from(db.getDefaultGroup().allEntries(), (entry) => viewOf(db, entry));
  }

  function visibleOfKind(db, kind, options) {
    const includeHidden = !!(options && options.includeHidden);
    return listEntries(db).filter((view) => view.kind === kind
      && (includeHidden || siteMatch().isAgentVisible(view)));
  }

  /** Login views agents may use (not binned, not BrowserHideEntry). */
  function logins(db, options) {
    return visibleOfKind(db, KIND.LOGIN, options);
  }

  /** Card views agents may use (not binned, not BrowserHideEntry). */
  function cards(db, options) {
    return visibleOfKind(db, KIND.CARD, options);
  }

  // ---- Groups -------------------------------------------------------------

  /**
   * The database's groups outside the Recycle Bin, the root first and each
   * group before its subgroups: { id, name, depth (0 for the root),
   * parentId ('' for the root), entries (how many sit directly in it) }.
   * Names are what the person called them, clipped.
   */
  function groupTree(db) {
    const bin = recycleBinOf(db);
    const rows = [];
    // Depth first without recursion, so a deeply nested file cannot
    // exhaust the stack.
    const stack = [{ group: db.getDefaultGroup(), depth: 0, parentId: '' }];
    while (stack.length) {
      const { group, depth, parentId } = stack.pop();
      if (!group || (bin && group === bin)) continue;
      const id = hexId(group);
      rows.push({ id, name: clip(group.name, MAX_NAME_LENGTH), depth, parentId, entries: (group.entries || []).length });
      const children = group.groups || [];
      for (let i = children.length - 1; i >= 0; i -= 1) stack.push({ group: children[i], depth: depth + 1, parentId: id });
    }
    return rows;
  }

  /**
   * Whether a view sits in a group agents may not use (denied, a Set of
   * group ids): a group that is turned off, or any group inside one. The
   * root's own setting covers only the entries directly in it, so turning
   * it off leaves every group as it was.
   */
  function inDeniedGroup(view, denied) {
    if (!denied || denied.size === 0) return false;
    const ids = Array.isArray(view && view.groupIds) ? view.groupIds : [];
    if (ids.length === 1) return denied.has(ids[0]);
    for (let i = 1; i < ids.length; i += 1) {
      if (denied.has(ids[i])) return true;
    }
    return false;
  }

  // ---- What agents see ----------------------------------------------------

  /** { id, title, domain, domains, username, hasOneTimeCode, group } */
  function loginMetadata(view) {
    const domains = siteMatch().siteHosts(view.fields);
    return {
      id: String(view.id),
      title: clip(fieldText(view.fields, FIELDS.TITLE), MAX_TITLE_LENGTH),
      domain: domains[0] || '',
      domains,
      username: clip(fieldText(view.fields, FIELDS.USERNAME), MAX_USERNAME_LENGTH),
      hasOneTimeCode: totp().hasOneTimeCode(view.fields),
      group: clip(typeof view.group === 'string' ? view.group : '', MAX_TITLE_LENGTH),
    };
  }

  function brandOf(fields, number) {
    const fromNumber = detectBrand(number);
    return fromNumber !== 'unknown' ? fromNumber : brandFromLabel(firstText(fields, CARD_ALIASES.brand));
  }

  function defaultCardTitle(brand, last4) {
    return (BRAND_LABELS[brand] || BRAND_LABELS.unknown) + (last4 ? ' ' + last4 : '');
  }

  // Nine or more digits with at most three non-letters between each, so
  // "4242 4242 ...", "4242.4242..." and "4242 / 4242 ..." all count.
  const SPLIT_LONG_NUMBER = /\d(?:[^\p{L}\d]{0,3}\d){8,}/u;
  // Digits of the card's own number that a title may not hold in a row.
  const OWN_NUMBER_RUN = 8;

  // Whether text could hold a card number: a long run of digits however it
  // is split, or, with every other character removed, eight digits in a
  // row of this card's own number.
  function holdsCardNumber(text, number) {
    const value = String(text || '');
    if (SPLIT_LONG_NUMBER.test(value)) return true;
    const digits = value.replace(/\D/g, '');
    if (number.length < 12 || digits.length < OWN_NUMBER_RUN) return false;
    for (let start = 0; start + OWN_NUMBER_RUN <= number.length; start += 1) {
      if (digits.includes(number.slice(start, start + OWN_NUMBER_RUN))) return true;
    }
    return false;
  }

  /** { id, title, cardBrand, last4, cardholderName, expiryMonth, expiryYearLast2 } */
  function cardMetadata(view) {
    const fields = view.fields;
    const number = cardNumberOf(fields, true);
    const brand = brandOf(fields, number);
    const last4 = number.length >= 12 ? number.slice(-4) : '';
    const stored = fieldText(fields, FIELDS.TITLE);
    const expiry = expiryOf(fields, view.times);
    const holder = firstText(fields, CARD_ALIASES.holder);
    return {
      id: String(view.id),
      title: clip(stored && !holdsCardNumber(stored, number) ? stored : defaultCardTitle(brand, last4), MAX_TITLE_LENGTH),
      cardBrand: brand,
      last4,
      cardholderName: clip(holdsCardNumber(holder, number) ? '' : holder, MAX_NAME_LENGTH),
      expiryMonth: expiry ? pad2(expiry.month) : '',
      expiryYearLast2: expiry ? pad2(expiry.year % 100) : '',
    };
  }

  function listLoginMetadata(db) {
    return logins(db).map(loginMetadata);
  }

  function listCardMetadata(db) {
    return cards(db).map(cardMetadata);
  }

  /**
   * Counts for an import preview: { logins, cards, other, oneTimeCodes,
   * hidden, noWebsite, recycleBin, total }. Entries in the Recycle Bin
   * count only there.
   */
  function summarize(db) {
    const counts = { logins: 0, cards: 0, other: 0, oneTimeCodes: 0, hidden: 0, noWebsite: 0, recycleBin: 0, total: 0 };
    for (const view of listEntries(db)) {
      counts.total += 1;
      if (view.inRecycleBin) {
        counts.recycleBin += 1;
        continue;
      }
      if (siteMatch().isHiddenFromAgents(view.customData)) counts.hidden += 1;
      if (view.kind === KIND.CARD) counts.cards += 1;
      else if (view.kind === KIND.OTHER) counts.other += 1;
      else {
        counts.logins += 1;
        if (totp().hasOneTimeCode(view.fields)) counts.oneTimeCodes += 1;
        if (siteMatch().siteUrls(view.fields).length === 0) counts.noWebsite += 1;
      }
    }
    return counts;
  }

  /** KeePassXC's BrowserSkipAutoSubmit: fill this login but do not submit. */
  function skipsAutoSubmit(view) {
    return siteMatch().skipsAutoSubmit(view && view.customData);
  }

  // ---- More fields --------------------------------------------------------

  /**
   * Text set up for comparing names and labels: compatibility forms
   * folded, lower case, accents removed, KeePassXC-Browser's "KPH:" prefix
   * dropped, punctuation turned into single spaces.
   */
  function normalizeName(text) {
    return String(text || '')
      .normalize('NFKD')
      .replace(/[\u0300-\u036f]/g, '')
      .normalize('NFKC')
      .toLowerCase()
      .replace(/^\s*kph:\s*/, '')
      .replace(/[^\p{L}\p{N}]+/gu, ' ')
      .trim();
  }

  /** Whether a name is kept for KeePass's own fields or FSB's other readers. */
  function isReservedName(name) {
    const lower = String(name || '').trim().toLowerCase();
    if (!lower) return true;
    if (RESERVED_EXACT.indexOf(lower) >= 0) return true;
    if (RESERVED_PREFIXES.some((prefix) => lower.startsWith(prefix))) return true;
    // Every card field name but PIN, which a login uses for its own PIN.
    for (const name of Object.values(CARD_FIELDS)) {
      if (name !== CARD_FIELDS.PIN && name.toLowerCase() === lower) return true;
    }
    for (const value of Object.values(CARD_ALIASES)) {
      const names = Array.isArray(value) ? value : [value];
      if (names.some((one) => one !== CARD_FIELDS.PIN && one.toLowerCase() === lower)) return true;
    }
    return false;
  }

  /** The role a field name suggests: one of EXTRA_ROLES, 'other' by default. */
  function roleFromName(name) {
    const raw = String(name || '').trim();
    const text = normalizeName(raw);
    if (!text) return 'other';
    // A name written as a question is one.
    if (/[?？؟]\s*$/.test(raw)) return 'answer';
    for (const [role, pattern] of ROLE_NAME_PATTERNS) {
      if (pattern.test(text)) return role;
    }
    return 'other';
  }

  function isExtraRole(role) {
    return EXTRA_ROLES.indexOf(role) >= 0;
  }

  // FSB_Fields: { v: 1, fields: [{ name, role }] }. Anything else reads as
  // no roles, and the names say what each field is.
  function storedRoles(customData) {
    const roles = new Map();
    let parsed = null;
    try {
      parsed = JSON.parse(customDataValue(customData, CUSTOM_DATA.FIELDS) || 'null');
    } catch (error) {
      return roles;
    }
    if (!parsed || parsed.v !== 1 || !Array.isArray(parsed.fields)) return roles;
    for (const item of parsed.fields) {
      if (item && typeof item.name === 'string' && isExtraRole(item.role)) roles.set(item.name, item.role);
    }
    return roles;
  }

  function isProtectedValue(value) {
    return !!value && typeof value === 'object' && typeof value.getText === 'function';
  }

  function fieldNames(fields) {
    if (!fields || typeof fields !== 'object') return [];
    return isMapLike(fields) ? Array.from(fields.keys()) : Object.keys(fields);
  }

  /**
   * The more fields a login holds, in the order the entry keeps them:
   * [{ name, role, secret, hasValue }]. Never a value. A field is secret
   * when it is protected, or its role is always secret (a PIN, a
   * memorable word, an answer).
   */
  function extraFieldsOf(view) {
    const fields = view && view.fields;
    const roles = storedRoles(view && view.customData);
    const out = [];
    for (const name of fieldNames(fields)) {
      if (typeof name !== 'string' || isReservedName(name)) continue;
      const role = roles.get(name) || roleFromName(name);
      const raw = rawField(fields, name);
      // A name too long to edit is left as it is, unlisted.
      if (name.length > MAX_EXTRA_NAME_LENGTH) continue;
      out.push({
        name,
        role,
        secret: ALWAYS_SECRET_ROLES.indexOf(role) >= 0 || isProtectedValue(raw),
        hasValue: hasFieldValue(fields, name),
      });
      if (out.length >= MAX_LISTED_EXTRA_FIELDS) break;
    }
    return out;
  }

  // ---- Secrets, for filling only ------------------------------------------

  /** { username, password } for a login view. Secrets: never reply with them. */
  function loginSecrets(view) {
    return {
      username: textOf(rawField(view.fields, FIELDS.USERNAME)),
      password: textOf(rawField(view.fields, FIELDS.PASSWORD)),
    };
  }

  /**
   * Everything a login can fill: { username, password, fields: [{ name,
   * role, secret, value }] }, only fields that hold a value. Secrets:
   * never reply with them.
   */
  function loginFill(view) {
    const secrets = loginSecrets(view);
    const fields = [];
    for (const field of extraFieldsOf(view)) {
      if (!field.hasValue) continue;
      const value = textOf(rawField(view.fields, field.name));
      if (!value) continue;
      fields.push({ name: field.name, role: field.role, secret: field.secret, value });
    }
    return { username: secrets.username, password: secrets.password, fields };
  }

  /** The login's current one-time code, or null. options.time in ms. */
  function oneTimeCode(view, options) {
    return totp().codeForFields(view.fields, options);
  }

  /**
   * What extension/content/actions.js fillPaymentFields takes: { cardNumber,
   * cvv, expiryMonth (MM), expiryYear (YYYY), cardholderName, billingAddress:
   * { line1, line2, city, region, postalCode, country } }. Secrets: never
   * reply with them.
   */
  function cardDetails(view) {
    const fields = view.fields;
    const expiry = expiryOf(fields, view.times);
    return {
      cardNumber: cardNumberOf(fields, true),
      cvv: firstText(fields, CARD_ALIASES.cvv),
      expiryMonth: expiry ? pad2(expiry.month) : '',
      expiryYear: expiry ? String(expiry.year) : '',
      cardholderName: firstText(fields, CARD_ALIASES.holder),
      billingAddress: {
        line1: firstText(fields, CARD_ALIASES.billingLine1),
        line2: firstText(fields, CARD_ALIASES.billingLine2),
        city: firstText(fields, CARD_ALIASES.billingCity),
        region: firstText(fields, CARD_ALIASES.billingState),
        postalCode: firstText(fields, CARD_ALIASES.billingPostalCode),
        country: firstText(fields, CARD_ALIASES.billingCountry),
      },
    };
  }

  // ---- What FSB's Vault page edits ----------------------------------------

  /**
   * A login's values for the Vault page's edit form: { title, username,
   * url, notes, allowSubdomains, hasPassword, hasOneTimeCode, fields },
   * text as it is stored (notes keep their line breaks). Never the
   * password or the one-time-code key: hasPassword and hasOneTimeCode only
   * say whether one is saved, so the form can leave them blank to keep
   * them. fields: [{ name, role, secret, hasValue, value }], value only
   * for a field that is not secret.
   */
  function loginForm(view) {
    const fields = view.fields;
    return {
      title: textOf(rawField(fields, FIELDS.TITLE)),
      username: textOf(rawField(fields, FIELDS.USERNAME)),
      url: textOf(rawField(fields, FIELDS.URL)),
      notes: textOf(rawField(fields, FIELDS.NOTES)),
      allowSubdomains: !siteMatch().isExactOnly(view.customData),
      hasPassword: hasFieldValue(fields, FIELDS.PASSWORD),
      hasOneTimeCode: totp().hasOneTimeCode(fields),
      fields: extraFieldsOf(view).map((field) => (field.secret ? field
        : Object.assign({}, field, { value: textOf(rawField(fields, field.name)) }))),
    };
  }

  /** A secret more field's value, for the Vault page's Show only; null when there is none. */
  function extraFieldValue(view, name) {
    const field = extraFieldsOf(view).find((one) => one.name === name);
    if (!field || !field.secret || !field.hasValue) return null;
    return textOf(rawField(view.fields, name));
  }

  /**
   * A card's values for the Vault page's edit form: { nickname,
   * cardholderName, expiryMonth (MM), expiryYear (YYYY), billingName,
   * addressLine1, addressLine2, city, stateRegion, postalCode, country,
   * cardBrand, last4, hasCvv, hasPin }, with the names applyCard takes.
   * Never the number, security code or PIN. A title or holder name that
   * could hold a card number reads as empty, as it does for agents.
   */
  function cardForm(view) {
    const fields = view.fields;
    const number = cardNumberOf(fields, true);
    const title = fieldText(fields, FIELDS.TITLE);
    const holder = firstText(fields, CARD_ALIASES.holder);
    const expiry = expiryOf(fields, view.times);
    return {
      nickname: title && !holdsCardNumber(title, number) ? title : '',
      cardholderName: holdsCardNumber(holder, number) ? '' : holder,
      expiryMonth: expiry ? pad2(expiry.month) : '',
      expiryYear: expiry ? String(expiry.year) : '',
      billingName: firstText(fields, CARD_ALIASES.billingName),
      addressLine1: firstText(fields, CARD_ALIASES.billingLine1),
      addressLine2: firstText(fields, CARD_ALIASES.billingLine2),
      city: firstText(fields, CARD_ALIASES.billingCity),
      stateRegion: firstText(fields, CARD_ALIASES.billingState),
      postalCode: firstText(fields, CARD_ALIASES.billingPostalCode),
      country: firstText(fields, CARD_ALIASES.billingCountry),
      cardBrand: brandOf(fields, number),
      last4: number.length >= 12 ? number.slice(-4) : '',
      hasCvv: CARD_ALIASES.cvv.some((name) => hasFieldValue(fields, name)),
      hasPin: CARD_ALIASES.pin.some((name) => hasFieldValue(fields, name)),
    };
  }

  // ---- Writing ------------------------------------------------------------

  function protect(text) {
    return kdbx().ProtectedValue.fromString(text);
  }

  function setOrDelete(fields, name, value, secret) {
    const text = typeof value === 'string' ? value.trim() : '';
    if (!text) {
      fields.delete(name);
      return;
    }
    fields.set(name, secret ? protect(text) : text);
  }

  function setCustomData(entry, key, value) {
    if (!entry.customData) entry.customData = new Map();
    if (value === null || value === undefined || value === '') entry.customData.delete(key);
    else entry.customData.set(key, { value: String(value) });
  }

  function touch(entry) {
    const now = new Date();
    entry.times.lastModTime = now;
    entry.times.lastAccessTime = now;
  }

  function restoreMap(target, saved) {
    target.clear();
    for (const [key, value] of saved) target.set(key, value);
  }

  // Runs write(); if it throws, the entry's fields, custom data and times
  // are put back as they were, so a refused edit changes nothing.
  function atomically(entry, write) {
    const fields = new Map(entry.fields);
    const customData = entry.customData ? new Map(entry.customData) : null;
    const hadCustomData = !!entry.customData;
    const times = Object.assign({}, entry.times);
    try {
      return write();
    } catch (error) {
      restoreMap(entry.fields, fields);
      if (!hadCustomData) entry.customData = undefined;
      else restoreMap(entry.customData, customData);
      Object.assign(entry.times, times);
      throw error;
    }
  }

  // Whether the input gives a value for name. undefined and null both mean
  // "not given": forms and runtime messages send null for an empty field,
  // and treating it as "leave this as it is" means a missing value never
  // erases what is stored. '' is a value, and clears an optional field.
  function hasValue(input, name) {
    return !!input && Object.prototype.hasOwnProperty.call(input, name)
      && input[name] !== undefined && input[name] !== null;
  }

  // A given value as text: a string as it is, a finite number in decimal.
  // Anything else is refused, never stored as "[object Object]" or "true".
  function inputText(input, name) {
    const value = input[name];
    if (typeof value === 'string') return value;
    if (typeof value === 'number' && Number.isFinite(value)) return String(value);
    throw invalid('The ' + name + ' must be text', name);
  }

  /**
   * Writes a login's fields. input: { title, username, password, url (a
   * page URL or a host), notes, otp (a typed key, an otpauth URI or a
   * KeeOtp value; '' removes it), allowSubdomains, legacyKey }. A value
   * that is undefined or null stays as it was; text values must be strings
   * (or numbers). Only allowSubdomains === true lets the login fill
   * subdomains; any other value given (false, 'false', 1) writes
   * FSB_Match=exact. Callers editing an existing entry save its history
   * first (FsbKdbxEngine.pushHistory).
   */
  function applyLogin(entry, input) {
    return atomically(entry, () => writeLogin(entry, input || {}));
  }

  function writeLogin(entry, data) {
    const fields = entry.fields;
    if (hasValue(data, 'url')) {
      const given = inputText(data, 'url');
      const url = given.trim() ? siteMatch().siteUrlFor(given) : '';
      if (given.trim() && !url) throw invalid('The website is not an http or https address', 'url');
      fields.set(FIELDS.URL, url);
    }
    if (hasValue(data, 'username')) fields.set(FIELDS.USERNAME, inputText(data, 'username'));
    if (hasValue(data, 'password')) fields.set(FIELDS.PASSWORD, protect(inputText(data, 'password')));
    if (hasValue(data, 'notes')) fields.set(FIELDS.NOTES, inputText(data, 'notes'));
    const title = hasValue(data, 'title') ? inputText(data, 'title').trim() : '';
    if (hasValue(data, 'title') || !fieldText(fields, FIELDS.TITLE)) {
      fields.set(FIELDS.TITLE, title || siteMatch().siteHosts(fields)[0] || '');
    }
    if (hasValue(data, 'otp')) {
      const otp = inputText(data, 'otp');
      if (!otp.trim()) {
        fields.delete(FIELDS.OTP);
      } else {
        const uri = totp().otpFieldFromInput(otp, {
          title: fieldText(fields, FIELDS.TITLE),
          username: fieldText(fields, FIELDS.USERNAME),
        });
        if (!uri) throw invalid('The one-time-code key is not valid', 'otp');
        fields.set(FIELDS.OTP, protect(uri));
      }
    }
    if (hasValue(data, 'allowSubdomains')) {
      setCustomData(entry, CUSTOM_DATA.MATCH, data.allowSubdomains === true ? null : EXACT_MATCH);
    }
    if (hasValue(data, 'legacyKey')) setCustomData(entry, CUSTOM_DATA.LEGACY_KEY, inputText(data, 'legacyKey'));
    if (hasValue(data, 'fields')) writeExtraFields(entry, data.fields);
    touch(entry);
    return entry;
  }

  // A date of birth as YYYY-MM-DD: a real date, from 1900 to today.
  function birthdateText(text) {
    const value = text.trim();
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
    const year = match ? Number(match[1]) : 0;
    const month = match ? Number(match[2]) : 0;
    const day = match ? Number(match[3]) : 0;
    const date = new Date(Date.UTC(year, month - 1, day));
    if (!match || year < 1900 || date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1
        || date.getUTCDate() !== day || date.getTime() > Date.now()) {
      throw invalid('Enter the date of birth', 'fieldValue');
    }
    return value;
  }

  /**
   * Applies changes to a login's more fields. changes: [{ name, role,
   * value, secret, from, remove }]:
   *   - remove: true deletes the field called name (or from);
   *   - from edits that existing field, renaming it if a name is given;
   *   - create: true requires a new field name;
   *   - name may be left out for a preset role (PRESET_NAMES), never for
   *     an answer (the question is its name) or another field;
   *   - value undefined or null keeps the stored value; '' deletes the
   *     field; a date of birth must be YYYY-MM-DD;
   *   - secret: whether the value is protected. PINs, memorable words and
   *     answers always are; without it a field keeps its protection, and a
   *     new one takes its role's default.
   * Fields not named stay as they are. FSB_Fields is rewritten with every
   * more field's role.
   */
  function writeExtraFields(entry, changes) {
    if (!Array.isArray(changes) || changes.length > MAX_EXTRA_FIELDS * 2) throw invalid('The fields are not valid', 'fields');
    const fields = entry.fields;
    const roles = storedRoles(entry.customData);
    const known = new Map(extraFieldsOf(entry).map((field) => [field.name, field]));
    const drop = (name) => {
      fields.delete(name);
      roles.delete(name);
      known.delete(name);
    };
    let added = 0;
    const written = new Set();
    for (const change of changes) {
      if (!change || typeof change !== 'object') throw invalid('The fields are not valid', 'fields');
      const from = typeof change.from === 'string' ? change.from : '';
      if (change.remove === true) {
        const target = typeof change.name === 'string' && change.name ? change.name : from;
        if (known.has(target)) drop(target);
        continue;
      }
      if (from && !known.has(from)) throw invalid('No field has that name', 'fieldName');
      const role = isExtraRole(change.role) ? change.role : (from ? known.get(from).role : null);
      if (!isExtraRole(role)) throw invalid('The field type is not valid', 'fieldRole');
      const name = (typeof change.name === 'string' ? change.name.trim() : '') || from || PRESET_NAMES[role] || '';
      if (!name) throw invalid('Give this field a name', 'fieldName');
      if (name.length > MAX_EXTRA_NAME_LENGTH) throw invalid('The field name is too long', 'fieldName');
      if (isReservedName(name)) throw invalid('This name is kept for KeePass\'s own fields', 'fieldReserved');
      if (written.has(name.toLowerCase()) || (change.create === true && known.has(name))) {
        throw invalid('Another field already has this name', 'fieldDuplicate');
      }
      const source = from || name;
      for (const other of known.keys()) {
        if (other !== source && other.toLowerCase() === name.toLowerCase()) {
          throw invalid('Another field already has this name', 'fieldDuplicate');
        }
      }
      const existing = known.has(source);
      let value;
      if (hasValue(change, 'value')) {
        value = inputText(change, 'value').trim();
        if (value.length > MAX_EXTRA_VALUE_LENGTH) throw invalid('The value is too long', 'fieldValue');
        if (!value) {
          if (existing) drop(source);
          continue;
        }
        if (role === 'birthdate') value = birthdateText(value);
      } else {
        if (!existing) throw invalid('Enter a value for this field', 'fieldValue');
        value = textOf(rawField(fields, source));
      }
      written.add(name.toLowerCase());
      let secret;
      if (ALWAYS_SECRET_ROLES.indexOf(role) >= 0) secret = true;
      else if (typeof change.secret === 'boolean') secret = change.secret;
      else if (existing) secret = isProtectedValue(rawField(fields, source));
      else secret = DEFAULT_SECRET_ROLES.indexOf(role) >= 0;
      if (!existing) added += 1;
      if (source !== name) drop(source);
      fields.set(name, secret ? protect(value) : value);
      roles.set(name, role);
      known.set(name, { name, role, secret, hasValue: true });
    }
    const listed = extraFieldsOf({ fields, customData: null });
    if (added > 0 && listed.length > MAX_EXTRA_FIELDS) throw invalid('A login holds up to 20 more fields', 'fieldCount');
    const stored = listed.map((field) => ({ name: field.name, role: roles.get(field.name) || field.role }));
    setCustomData(entry, CUSTOM_DATA.FIELDS, stored.length ? JSON.stringify({ v: 1, fields: stored }) : null);
  }

  function cardExpiryFrom(data) {
    const month = monthOf(hasValue(data, 'expiryMonth') ? inputText(data, 'expiryMonth') : '');
    const year = fullYear(hasValue(data, 'expiryYear') ? inputText(data, 'expiryYear') : '');
    if (!month || !year) throw invalid('The expiry month and year are not valid', 'expiry');
    return { month, year };
  }

  /**
   * Writes a card. input, with the names FSB's earlier vault used:
   * { nickname, cardholderName, cardNumber, expiryMonth, expiryYear, cvv,
   *   pin, billingName, addressLine1, addressLine2, city, stateRegion,
   *   postalCode, country, legacyKey }. A value that is undefined or null
   * stays as it was; '' removes an optional one. Text values must be
   * strings (or numbers). The number must pass the Luhn check.
   */
  function applyCard(entry, input) {
    return atomically(entry, () => writeCard(entry, input || {}));
  }

  function writeCard(entry, data) {
    const fields = entry.fields;
    if (!entry.customData) entry.customData = new Map();
    entry.customData.set(CUSTOM_DATA.LAYOUT, { value: CARD_LAYOUT });

    if (hasValue(data, 'cardNumber')) {
      const digits = cardDigits(inputText(data, 'cardNumber'));
      if (!isCardNumber(digits)) throw invalid('The card number is not valid', 'cardNumber');
      fields.set(CARD_FIELDS.NUMBER, protect(digits));
      // A brand FSB cannot tell from the number keeps any CardType stored.
      const brand = detectBrand(digits);
      if (brand !== 'unknown') fields.set(CARD_FIELDS.TYPE, BRAND_LABELS[brand]);
    }
    if (hasValue(data, 'expiryMonth') || hasValue(data, 'expiryYear')) {
      const expiry = cardExpiryFrom(data);
      fields.set(CARD_FIELDS.EXPIRY, pad2(expiry.month) + '/' + expiry.year);
      entry.times.expires = true;
      entry.times.expiryTime = endOfMonth(expiry.month, expiry.year);
    }
    if (hasValue(data, 'cvv')) {
      const cvv = inputText(data, 'cvv').trim();
      if (cvv && !/^\d{3,4}$/.test(cvv)) throw invalid('The security code must be 3 or 4 digits', 'cvv');
      setOrDelete(fields, CARD_FIELDS.CVV, cvv, true);
    }
    if (hasValue(data, 'pin')) {
      const pin = inputText(data, 'pin').trim();
      if (pin && !/^\d{4,12}$/.test(pin)) throw invalid('The card PIN must be 4 to 12 digits', 'pin');
      setOrDelete(fields, CARD_FIELDS.PIN, pin, true);
    }
    const plain = [
      ['cardholderName', CARD_FIELDS.HOLDER],
      ['billingName', CARD_FIELDS.BILLING_NAME],
      ['addressLine1', CARD_FIELDS.BILLING_LINE1],
      ['addressLine2', CARD_FIELDS.BILLING_LINE2],
      ['city', CARD_FIELDS.BILLING_CITY],
      ['stateRegion', CARD_FIELDS.BILLING_STATE],
      ['postalCode', CARD_FIELDS.BILLING_POSTAL_CODE],
      ['country', CARD_FIELDS.BILLING_COUNTRY],
    ];
    for (const [name, field] of plain) {
      if (hasValue(data, name)) setOrDelete(fields, field, inputText(data, name), false);
    }
    if (hasValue(data, 'nickname') || !fieldText(fields, FIELDS.TITLE)) {
      const number = cardNumberOf(fields, true);
      const title = hasValue(data, 'nickname') ? inputText(data, 'nickname').trim() : '';
      fields.set(FIELDS.TITLE, title || defaultCardTitle(brandOf(fields, number), number.slice(-4)));
    }
    if (hasValue(data, 'legacyKey')) setCustomData(entry, CUSTOM_DATA.LEGACY_KEY, inputText(data, 'legacyKey'));
    touch(entry);
    return entry;
  }

  // The group marked FSB_SaveGroup outside the Recycle Bin, or null.
  function findSaveGroup(db) {
    const bin = recycleBinOf(db);
    for (const group of db.getDefaultGroup().allGroups()) {
      if (customDataValue(group.customData, CUSTOM_DATA.SAVE_GROUP) !== '1') continue;
      if (bin && groupChain({ parentGroup: group }).indexOf(bin) >= 0) continue;
      return group;
    }
    return null;
  }

  /**
   * The group FSB saves new logins and cards in: the one marked
   * FSB_SaveGroup outside the Recycle Bin, or a new "FSB" group under the
   * root.
   */
  function saveGroup(db) {
    const found = findSaveGroup(db);
    if (found) return found;
    const group = db.createGroup(db.getDefaultGroup(), SAVE_GROUP_NAME);
    group.customData = new Map([[CUSTOM_DATA.SAVE_GROUP, { value: '1' }]]);
    return group;
  }

  function removeItem(list, item) {
    const index = list ? list.indexOf(item) : -1;
    if (index >= 0) list.splice(index, 1);
  }

  // Adds an entry to group (FSB's save group when omitted) and writes it
  // with write(entry). If the write is refused, the entry goes again, and
  // so does a save group made for it, so a refused save leaves nothing.
  function createWith(db, group, write) {
    const madeGroup = !group && !findSaveGroup(db);
    const parent = group || saveGroup(db);
    const entry = db.createEntry(parent);
    try {
      return write(entry);
    } catch (error) {
      removeItem(parent.entries, entry);
      if (madeGroup && parent.parentGroup) removeItem(parent.parentGroup.groups, parent);
      throw error;
    }
  }

  /**
   * A new login entry in group (FSB's save group when omitted), written by
   * applyLogin. It fills its own host only unless input.allowSubdomains is
   * exactly true.
   */
  function createLogin(db, group, input) {
    const data = Object.assign({}, input || {}, { allowSubdomains: !!input && input.allowSubdomains === true });
    return createWith(db, group, (entry) => applyLogin(entry, data));
  }

  /**
   * A new card entry in group (FSB's save group when omitted), written by
   * applyCard; it needs a number and an expiry.
   */
  function createCard(db, group, input) {
    const data = input || {};
    if (!hasValue(data, 'cardNumber')) throw invalid('A card number is required', 'cardNumber');
    if (!hasValue(data, 'expiryMonth') || !hasValue(data, 'expiryYear')) throw invalid('An expiry date is required', 'expiry');
    return createWith(db, group, (entry) => applyCard(entry, data));
  }

  const api = Object.freeze({
    FIELDS,
    CARD_FIELDS,
    CARD_ALIASES,
    CUSTOM_DATA,
    CARD_LAYOUT,
    KIND,
    BRAND_LABELS,
    fieldText,
    cardDigits,
    luhnValid,
    isCardNumber,
    detectBrand,
    brandFromLabel,
    parseExpiry,
    endOfMonth,
    classify,
    viewOf,
    listEntries,
    logins,
    cards,
    loginMetadata,
    cardMetadata,
    listLoginMetadata,
    listCardMetadata,
    summarize,
    groupTree,
    inDeniedGroup,
    skipsAutoSubmit,
    EXTRA_ROLES,
    PRESET_NAMES,
    MAX_EXTRA_FIELDS,
    normalizeName,
    isReservedName,
    roleFromName,
    extraFieldsOf,
    extraFieldValue,
    loginSecrets,
    loginFill,
    oneTimeCode,
    cardDetails,
    loginForm,
    cardForm,
    applyLogin,
    applyCard,
    saveGroup,
    createLogin,
    createCard,
  });

  root.FsbVaultModel = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : self);
