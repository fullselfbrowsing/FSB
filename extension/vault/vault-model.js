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
 * cardForm. They add notes and billing details, for that page only, and
 * still never hold a password, one-time-code key, card number, CVV or PIN.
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
  });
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

  // ---- Secrets, for filling only ------------------------------------------

  /** { username, password } for a login view. Secrets: never reply with them. */
  function loginSecrets(view) {
    return {
      username: textOf(rawField(view.fields, FIELDS.USERNAME)),
      password: textOf(rawField(view.fields, FIELDS.PASSWORD)),
    };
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
   * url, notes, allowSubdomains, hasPassword, hasOneTimeCode }, text as it
   * is stored (notes keep their line breaks). Never the password or the
   * one-time-code key: hasPassword and hasOneTimeCode only say whether one
   * is saved, so the form can leave them blank to keep them.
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
    };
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
    touch(entry);
    return entry;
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
    loginSecrets,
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
