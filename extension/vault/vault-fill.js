/**
 * Fills from the FSB vault, as the service worker runs them: self.fsbVaultFill.
 *
 * MCP's fill_credential and use_payment_method (extension/ws/
 * mcp-bridge-client.js) come here, and so do autopilot's card tools
 * (extension/ai/tool-executor.js).
 * Secrets go one way only: from self.fsbVault (vault-service.js) to the
 * content script that types them into the page (`send`). No result, pill
 * state, sheet message or log line carries a password, a one-time code, a
 * PIN, a card number or a security code.
 *
 * The page. Every value is resolved for one origin (scheme, host and
 * port), read from the tab itself (chrome.tabs.get), never from a tool
 * argument. The tab is read again before and after each step that may
 * wait (sameOrigin), and the content script refuses a fill whose
 * expectedOrigin is not its own document's. Logins saved for https never
 * fill an http page (credential_needs_https, from site-match.js); cards
 * are read and filled only on https (card_requires_https).
 *
 * Asking the user on the page (the credential sheet). A fill can ask the
 * user in ui/credential-sheet.html, an extension frame inside the FSB
 * status pill (content/vault-pill.js), so page scripts never see a key
 * press. Its modes:
 *   unlock  the vault is locked, or FSB 0.9.95's vault waits for its PIN:
 *           the PIN unlocks the vault (and brings the old one over), then
 *           the fill goes on in the same sheet;
 *   type    nothing is saved for the site: the user types a login, FSB
 *           fills it, and saves it to the vault when they leave "Save to
 *           FSB vault" on;
 *   create  that save, when there is no vault yet: the user chooses a PIN
 *           (typed twice in the sheet), FSB makes the vault and saves the
 *           login. The typed values wait in this worker only until this
 *           step ends;
 *   card    a card fill waits for the user's approval: the sheet names the
 *           merchant and the card (title, brand, last 4, expiry), or lists
 *           the saved cards to choose from when no card id was given. A
 *           locked vault asks for its PIN in the same step first. Fill card
 *           counts only CARD_ARM_MS after the card is shown, here and in
 *           the sheet, so a click meant for the page cannot approve it.
 * Each step waits STEP_TIMEOUT_MS at most, and a whole ask ASK_LIFETIME_MS,
 * inside the 260 s the MCP server waits; a step already working when the
 * time runs out gets BUSY_GRACE_MS to finish and report what it did, and
 * the ask ends then whatever it is doing. The frame talks to
 * this worker only over its own port (SHEET_PORT), which background.js
 * hands to serveSheetPort, and must present the request's nonce; the pill
 * gives the frame the nonce by postMessage, never in the frame URL, which
 * the page can read. One ask per tab: a new one replaces the old.
 *
 * The sheet opens only for a caller that can wait for it: MCP servers
 * that send vaultProtocol: 2 (or higher) wait up to 260 s. An older
 * server gives up on fill_credential after 15 s, so without it every fill
 * answers at once (vault_locked, credential_not_found) and opens no sheet.
 *
 * While a sheet asks on a tab, sheetGuard refuses tools that could click,
 * type or take a screenshot there (vault_sheet_open), so an agent can
 * neither answer the sheet for the user nor see it. MCP's routes and
 * autopilot's executor (ai/tool-executor.js) both ask it.
 *
 * Cards. Saved cards are used only while Enable Saved Payment Methods is
 * on (payments_disabled otherwise), and are read and filled only on https.
 * FSB asks the user to approve each card fill before the card is read.
 * For an MCP server that waits for the sheet (vaultProtocol 2), it asks
 * on the page, in the sheet's card mode; the card id is optional there,
 * since the user can choose the card. Otherwise (an older server, which
 * must name the card, or autopilot) it asks in its side panel
 * (requestPaymentConfirmation): one prompt at a time, with its own request
 * id, two minutes at most, answered only by the side panel itself. For
 * autopilot (options.unlockInSidePanel), a locked vault is unlocked in the
 * side panel too, in the same kind of prompt: the PIN goes from the side
 * panel to the vault over the vault's own port, and the prompt only
 * learns that the vault opened, which this worker then checks.
 * hooks.stillWanted(), when given, is asked before each side-panel prompt
 * and after each wait: once it answers false (the autopilot run stopped),
 * nothing more is asked, read or filled. With no vault at all, listing
 * cards is an empty success even while that setting is off: there is
 * nothing for it to keep back.
 *
 * Results: fills give { success, ... } with metadata only, as MCP and
 * autopilot report them; failures carry errorCode, error (English, for
 * agents) and at most reason, candidates ({ id, title, username, group })
 * and retryAfterMs. Never a conversion report: those name hosts and card
 * ids, and are for FSB's own pages.
 *
 * createVaultFill(options) makes an instance; options replace what it
 * uses, for tests: vault (the fsbVault API), chrome (tabs, runtime,
 * storage), setTimeout, clearTimeout and now (a clock in ms),
 * stepTimeoutMs, askLifetimeMs, busyGraceMs and paymentTimeoutMs.
 *
 * Loads in the service worker only, after extension/vault/
 * vault-service.js (self.fsbVault, self.FsbVaultService). Sets
 * self.FsbVaultFill and self.fsbVaultFill.
 */
(function initFsbVaultFill(root) {
  'use strict';

  const SHEET_PAGE = 'ui/credential-sheet.html';
  const SHEET_PORT = 'fsb-credential-sheet';
  const VAULT_PAGE = 'ui/control_panel.html#vault';
  const STEP_TIMEOUT_MS = 120000;
  // However often the user goes back and forth between steps, an ask ends
  // within this, before the MCP server (260 s) stops waiting for it.
  const ASK_LIFETIME_MS = 240000;
  // A step still working when its time runs out gets this long to finish
  // before the ask ends anyway, so a vault call that never answers cannot
  // keep the sheet (and sheetGuard) up. Even then an ask ends within
  // ASK_LIFETIME_MS plus this, before the MCP server stops waiting.
  const BUSY_GRACE_MS = 15000;
  const PAYMENT_CONFIRM_TIMEOUT_MS = 120000;
  // Fill card takes no click for this long after the card is shown.
  const CARD_ARM_MS = 700;
  const MAX_TYPED_LENGTH = 2048;
  // New vaults made from the sheet take a 6-digit PIN; the Vault page also
  // offers 8.
  const NEW_PIN_LENGTH = 6;
  // The MCP server that waits long enough for the sheet sends this, or a
  // later server a higher number.
  const VAULT_PROTOCOL = 2;
  // Tools a sheet on the tab never blocks, besides read-only ones:
  // capture_screenshot is read-only but would show the sheet.
  const BLOCKED_READ_TOOLS = Object.freeze(['capture_screenshot']);
  const SETTING_PAYMENTS = 'enableSavedPayments';

  // ---- Reading the sign-in page first ---------------------------------------
  // fill_credential asks the page what it shows (content/actions.js
  // scanLoginFields, sorted by content/login-fields.js) before the vault is
  // read: a page with nothing to fill answers at once, a saved login fills
  // what it holds, and the sheet asks only for what is missing.
  // docs/vault-login-types.md lists the sign-ins behind these roles.
  // How long a page may take to draw its sign-in form.
  const SCAN_WAIT_MS = 2500;
  const SCAN_ROLES = Object.freeze(['username', 'password', 'pin', 'identifier', 'memorable', 'answer',
    'birthdate', 'postcode', 'code', 'other']);
  const SCAN_STEPS = Object.freeze(['identifier', 'secret', 'combined', 'code', 'none']);
  const NEEDS_PERSON = Object.freeze(['partial_characters', 'keypad', 'backup_code', 'grid_card', 'captcha',
    'qr_code', 'push_approval', 'card_reader', 'passkey', 'iframe_login', 'shadow_login']);
  const DATE_FORMATS = Object.freeze(['YYYY-MM-DD', 'DD/MM/YYYY', 'MM/DD/YYYY', 'DD.MM.YYYY', 'YYYY/MM/DD',
    'DD-MM-YYYY', 'YYYY.MM.DD', 'YYYYMMDD', 'DDMMYYYY', 'MMDDYYYY',
    'DD/MM/YY', 'MM/DD/YY', 'DD.MM.YY', 'DD-MM-YY', 'DDMMYY', 'MMDDYY', 'parts']);
  // What the sheet may ask a person to type. Never a one-time code (FSB
  // cannot save one) and never a field it cannot name.
  const ASKABLE = Object.freeze(['username', 'password', 'pin', 'identifier', 'memorable', 'answer', 'birthdate', 'postcode']);
  const SHEET_SECRET_ROLES = Object.freeze(['password', 'pin', 'memorable', 'answer']);
  // A value typed in the sheet is filled as a secret (noted, so FSB's tools
  // never read it back) for the password and for every role the vault
  // saves protected by default (DEFAULT_SECRET_ROLES in vault-model.js), so
  // it is hidden the same way before and after it is saved.
  const TYPED_SECRET_ROLES = Object.freeze(['password', 'pin', 'memorable', 'answer', 'birthdate', 'postcode']);
  // A value saved for a login only with one of these; a vault is never
  // made, and a login never saved, for a user name alone.
  const SAVE_NEEDS_ONE_OF = Object.freeze(['password', 'pin', 'memorable', 'answer']);
  const MAX_QUESTION = 120;
  const MAX_FIELD_LABEL = 80;
  const MAX_SCAN_FIELDS = 40;

  // Page text kept for matching or showing: no control or format
  // characters (bidi overrides, zero-width marks), clipped.
  function cleanText(text, max) {
    let value = typeof text === 'string' ? text : '';
    value = value.replace(/[\p{Cc}\p{Cf}]/gu, ' ').replace(/\s+/g, ' ').trim();
    return value.length > max ? value.slice(0, max).trim() : value;
  }

  // Text set up for comparing a page's question or label with a saved
  // field's name.
  function matchText(text) {
    return String(text || '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').normalize('NFKC')
      .toLowerCase().replace(/^\s*kph:\s*/, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  }

  function matchWords(text) {
    const words = new Set();
    for (const word of matchText(text).split(' ')) {
      if (!word) continue;
      // Han, kana and hangul run together without spaces: pairs of
      // characters stand in for words.
      if (/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u.test(word) && word.length > 1) {
        for (let i = 0; i + 1 < word.length; i += 1) words.add(word.slice(i, i + 2));
      } else if (word.length > 1) {
        words.add(word);
      }
    }
    return words;
  }

  function similarity(a, b) {
    const left = matchWords(a);
    const right = matchWords(b);
    if (!left.size || !right.size) return 0;
    let shared = 0;
    left.forEach((word) => { if (right.has(word)) shared += 1; });
    return shared / (left.size + right.size - shared);
  }

  // What the page reported, kept to known roles and plain values. Null
  // when the page could not say (no answer, an older content script): the
  // fill then goes on as it did before scans.
  function scanOf(reply) {
    if (!reply || reply.success !== true || typeof reply.layout !== 'string' || !Array.isArray(reply.fields)) return null;
    const count = (value, max) => (Number.isInteger(value) && value > 0 && value <= max ? value : 0);
    const fields = reply.fields.slice(0, MAX_SCAN_FIELDS)
      .filter((field) => field && typeof field.slot === 'string' && SCAN_ROLES.indexOf(field.role) >= 0)
      .map((field) => {
        const out = {
          slot: field.slot.slice(0, 40),
          role: field.role,
          secret: field.secret === true,
          maxLength: count(field.maxLength, 4096),
          numeric: field.numeric === true,
          masked: field.masked === true,
          split: count(field.split, 16),
          ambiguous: field.ambiguous === true,
        };
        if (field.role === 'answer') out.question = cleanText(field.question, MAX_QUESTION);
        if (field.role === 'identifier' || field.role === 'other') out.label = cleanText(field.label, MAX_FIELD_LABEL);
        if (field.role === 'birthdate') out.format = DATE_FORMATS.indexOf(field.format) >= 0 ? field.format : 'YYYY-MM-DD';
        return out;
      });
    return {
      fields,
      layout: reply.layout.slice(0, 2000),
      step: SCAN_STEPS.indexOf(reply.step) >= 0 ? reply.step : 'none',
      needsPerson: (Array.isArray(reply.needsPerson) ? reply.needsPerson : []).filter((name) => NEEDS_PERSON.indexOf(name) >= 0),
    };
  }

  // Whether the scan found anything to sign in with (another field alone
  // is not a sign-in).
  function scanHasFields(scan) {
    return scan.fields.some((field) => field.role !== 'other');
  }

  function formatDate(iso, format) {
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso || '').trim());
    if (!match) return null;
    if (format === 'parts') return { value: match[0], parts: { day: match[3], month: match[2], year: match[1] } };
    const pattern = format || 'YYYY-MM-DD';
    const value = pattern.replace(/YYYY|YY/, (token) => token === 'YYYY' ? match[1] : match[1].slice(2));
    return { value: value.replace('MM', match[2]).replace('DD', match[3]) };
  }

  // A PIN or code must fit its box: digits for a numeric one, no longer
  // than it takes, one character a box for split boxes.
  function fitsSlot(slot, value) {
    if (!value) return false;
    if (slot.split) return value.length === slot.split && (!slot.numeric || /^\d+$/.test(value));
    if (slot.maxLength && value.length > slot.maxLength) return false;
    if (slot.numeric && !/^\d+$/.test(value)) return false;
    return true;
  }

  // Whether every word of one text is also a word of the other: the same
  // question worded around it ("your first pet" and "your first pet's
  // name"), not another question on the same pattern ("your first pet" and
  // "your first school", which share most of their words).
  function wordsNest(a, b) {
    const left = matchWords(a);
    const right = matchWords(b);
    if (!left.size || !right.size) return false;
    const [fewer, more] = left.size <= right.size ? [left, right] : [right, left];
    for (const word of fewer) if (!more.has(word)) return false;
    return true;
  }

  // Prefer an exact field name. A variation must contain all the words of
  // the shorter name and be a closer match than every other candidate.
  function namedFieldFor(label, candidates) {
    const asked = matchText(label);
    if (!asked) return null;
    const exact = candidates.filter((field) => matchText(field.name) === asked);
    if (exact.length) return exact.length === 1 ? exact[0] : null;
    const scored = candidates.filter((field) => wordsNest(field.name, label))
      .map((field) => ({ field, score: similarity(field.name, label) }))
      .sort((a, b) => b.score - a.score);
    if (scored.length && scored[0].score >= 0.6 && (scored.length === 1 || scored[0].score > scored[1].score)) return scored[0].field;
    return null;
  }

  /**
   * What a saved login fills on the scanned page: { items (the fill
   * message's fields), missing (slots a person can type), unfilled (what
   * stays empty: reported, never asked) }. A PIN box gets the password
   * when the login keeps no PIN and the page asks for no password; an
   * identifier box gets the user name when the login keeps no identifier
   * and the page asks for no user name, as logins saved before more fields
   * keep them.
   */
  function planFill(login, scan) {
    const saved = Array.isArray(login && login.fields) ? login.fields.filter((field) => field && field.value) : [];
    const used = new Set();
    const free = (role) => saved.filter((field) => field.role === role && !used.has(field));
    const roles = new Set(scan.fields.map((field) => field.role));
    const idSlots = scan.fields.filter((field) => field.role === 'identifier');
    const idLabels = new Set(idSlots.map((field) => matchText(field.label)));
    const singleIdentifier = idSlots.length === 1 && free('identifier').length === 1;
    const items = [];
    const missing = [];
    const unfilled = [];
    const put = (slot, value, report, secret, extra) => {
      items.push(Object.assign({ slot: slot.slot, value, report, secret: secret === true }, extra || {}));
    };
    const username = textOf(login && login.username);
    const password = textOf(login && login.password);
    const code = textOf(login && login.oneTimeCode);
    for (const slot of scan.fields) {
      const first = /#0$/.test(slot.slot);
      if (slot.role === 'username') {
        if (!first) continue;
        const asId = !username && !roles.has('identifier') ? free('identifier')[0] : null;
        if (username) put(slot, username, 'username', false);
        else if (asId) {
          // A login that keeps its customer number as an identifier, on a
          // page that calls it the user name.
          used.add(asId);
          put(slot, asId.value, 'identifier', asId.secret);
        } else missing.push(slot);
      } else if (slot.role === 'password') {
        if (!first) continue;
        if (password) put(slot, password, 'password', true);
        else missing.push(slot);
      } else if (slot.role === 'code') {
        if (!first) continue;
        if (code && fitsSlot(slot, code)) put(slot, code, 'one-time-code', true);
        else unfilled.push('one-time-code');
      } else if (slot.role === 'pin' || slot.role === 'memorable') {
        if (slot.ambiguous) { unfilled.push(slot.role); continue; }
        const own = free(slot.role)[0];
        if (own) {
          used.add(own);
          if (slot.role === 'memorable' || fitsSlot(slot, own.value)) put(slot, own.value, slot.role, true);
          else unfilled.push(slot.role);
        } else if (slot.role === 'pin' && password && !roles.has('password') && fitsSlot(slot, password)) {
          put(slot, password, 'password', true);
        } else if (slot.split && !slot.masked) {
          // One character a box, shown as typed: never filled with a secret.
          unfilled.push(slot.role);
        } else {
          missing.push(slot);
        }
      } else if (slot.role === 'identifier') {
        const identifiers = free('identifier');
        // Keep exact matches available to later slots on the same form.
        const label = matchText(slot.label);
        const candidates = identifiers.filter((field) => matchText(field.name) === label || !idLabels.has(matchText(field.name)));
        const own = singleIdentifier ? identifiers[0] : namedFieldFor(label, candidates);
        if (own) {
          used.add(own);
          put(slot, own.value, 'identifier', own.secret);
        } else if (!identifiers.length && username && !roles.has('username') && first) {
          put(slot, username, 'username', false);
        } else {
          missing.push(slot);
        }
      } else if (slot.role === 'answer') {
        const own = namedFieldFor(slot.question, free('answer'));
        if (own) {
          used.add(own);
          put(slot, own.value, 'answer', true);
        } else {
          missing.push(slot);
        }
      } else if (slot.role === 'birthdate') {
        const own = free('birthdate')[0];
        const date = own ? formatDate(own.value, slot.format) : null;
        if (own) used.add(own);
        if (date) put(slot, date.value, 'birthdate', own.secret, date.parts ? { parts: date.parts } : null);
        else if (own) unfilled.push('birthdate');
        else missing.push(slot);
      } else if (slot.role === 'postcode') {
        const own = free('postcode')[0];
        if (own) {
          used.add(own);
          put(slot, own.value, 'postcode', own.secret);
        } else {
          missing.push(slot);
        }
      } else if (slot.role === 'other' && slot.label) {
        // Another field fills only a box labelled with its exact name.
        const own = saved.find((field) => !used.has(field) && matchText(field.name) === matchText(slot.label));
        if (own) {
          used.add(own);
          put(slot, own.value, 'field', own.secret);
        }
      }
    }
    return { items, missing: missing.filter((slot) => ASKABLE.indexOf(slot.role) >= 0), unfilled };
  }

  // The sheet's fields for slots a person is to type: keys the worker
  // made, the role and the page text that distinguishes the field.
  function sheetFieldsOf(slots) {
    return slots.filter((slot) => ASKABLE.indexOf(slot.role) >= 0).map((slot, index) => {
      const field = { key: 'f' + index, slot: slot.slot, role: slot.role, secret: SHEET_SECRET_ROLES.indexOf(slot.role) >= 0 };
      if (slot.numeric && (slot.role === 'pin' || slot.role === 'identifier')) field.numeric = true;
      // A PIN split over boxes is taken only at its full length (typedItem,
      // fitsSlot), so the sheet holds Sign in until it is.
      if (slot.split) {
        field.maxLength = slot.split;
        if (slot.role === 'pin') field.exact = true;
      } else if (slot.maxLength && slot.maxLength <= 64) field.maxLength = slot.maxLength;
      if (slot.role === 'answer' && slot.question) field.question = slot.question;
      if (slot.label) field.label = slot.label;
      if (slot.format) field.format = slot.format;
      return field;
    });
  }

  // Page text is shown as a quotation alongside the sheet's own label.
  function sheetFieldOut(field) {
    const out = { key: field.key, role: field.role };
    if (field.secret) out.secret = true;
    if (field.numeric) out.numeric = true;
    if (field.maxLength) out.maxLength = field.maxLength;
    if (field.exact) out.exact = true;
    if (field.question) out.question = field.question;
    if (field.role === 'identifier' && field.label) out.label = field.label;
    return out;
  }

  // A typed value as the fill message carries it, or null when it does
  // not fit the slot (a date that is not one, a PIN of the wrong length).
  function typedItem(field, slot, value) {
    const secret = TYPED_SECRET_ROLES.indexOf(field.role) >= 0;
    const report = field.role;
    if (field.role === 'birthdate') {
      const date = formatDate(value, slot.format);
      if (!date) return null;
      return Object.assign({ slot: slot.slot, value: date.value, report, secret }, date.parts ? { parts: date.parts } : {});
    }
    if (field.role === 'pin' && !fitsSlot(slot, value)) return null;
    return { slot: slot.slot, value, report, secret };
  }

  // The more fields a typed value is saved as (FsbVaultModel's changes).
  function savedFieldOf(field, value) {
    if (field.role === 'answer') return { role: 'answer', name: field.question, value };
    // The page's own label names an identifier ("Company ID"), unless it
    // reads like one of KeePass's own fields.
    if (field.role === 'identifier' && field.label
        && !/^\s*(title|user ?name|password|url|notes|otp|kp2a|totp|timeotp|hmacotp|kpex|kpxc)/i.test(field.label)) {
      return { role: 'identifier', name: field.label, value };
    }
    return { role: field.role, value };
  }

  function reportOf(role) {
    if (role === 'code') return 'one-time-code';
    if (role === 'other') return 'field';
    return role;
  }

  // What a fill from a read page adds to its result: the step, what stayed
  // empty (roles only), and what needs the user.
  function scanReport(planned, reply) {
    const unfilled = [];
    const addAll = (list) => (Array.isArray(list) ? list : []).forEach((name) => {
      if (typeof name === 'string' && unfilled.indexOf(name) < 0) unfilled.push(name);
    });
    addAll(planned.unfilled);
    addAll((planned.missing || []).map((slot) => reportOf(slot.role)));
    addAll(reply && reply.unfilled);
    const needs = [];
    planned.scan.needsPerson.concat(Array.isArray(reply && reply.needsPerson) ? reply.needsPerson : []).forEach((name) => {
      if (NEEDS_PERSON.indexOf(name) >= 0 && needs.indexOf(name) < 0) needs.push(name);
    });
    const out = { step: planned.scan.step };
    if (unfilled.length) out.unfilled = unfilled;
    if (needs.length) out.needsPerson = needs;
    return out;
  }

  // The fill answered for a page with nothing FSB can fill.
  function noFieldsFailure(scan) {
    if (scan.needsPerson.length) {
      return failure('fill_failed', 'This sign-in step needs the user (' + scan.needsPerson.join(', ') + '); nothing was filled',
        { reason: 'needs_person', needsPerson: scan.needsPerson.slice(), step: scan.step });
    }
    return failure('fill_failed', 'No sign-in fields were found on this page; nothing was filled',
      { reason: 'no_login_fields', step: 'none' });
  }

  function failure(errorCode, error, extra) {
    return Object.assign({ success: false, errorCode, error }, extra || {});
  }

  function textOf(value) {
    return typeof value === 'string' ? value : '';
  }

  // Whether the caller waits for the sheet (see VAULT_PROTOCOL).
  function waitsForSheet(given) {
    const protocol = given ? given.vaultProtocol : undefined;
    return !!given && given.askUser === true && typeof protocol === 'number'
      && Number.isFinite(protocol) && protocol >= VAULT_PROTOCOL;
  }

  // What an agent may learn from a failure: the code, the English text and
  // a few plain details, never anything else the vault returned.
  function toFillFailure(result, fallback) {
    const out = {
      success: false,
      errorCode: (result && typeof result.errorCode === 'string' && result.errorCode) || 'vault_unavailable',
      error: (result && typeof result.error === 'string' && result.error) || fallback,
    };
    if (result && typeof result.reason === 'string') out.reason = result.reason;
    if (result && typeof result.retryAfterMs === 'number' && result.retryAfterMs > 0) out.retryAfterMs = result.retryAfterMs;
    if (result && Array.isArray(result.needsPerson)) out.needsPerson = result.needsPerson.filter((name) => NEEDS_PERSON.indexOf(name) >= 0);
    if (result && SCAN_STEPS.indexOf(result.step) >= 0) out.step = result.step;
    if (result && Array.isArray(result.candidates)) {
      out.candidates = result.candidates.map((candidate) => {
        const described = {
          id: textOf(candidate && candidate.id),
          title: textOf(candidate && candidate.title),
          username: textOf(candidate && candidate.username),
        };
        // The group tells apart copies of one login kept in two groups.
        const group = textOf(candidate && candidate.group);
        if (group) described.group = group;
        return described;
      }).filter((candidate) => candidate.id);
    }
    return out;
  }

  // Whether the caller still wants the fill (see the file comment). A
  // check that throws counts as no: a card is never filled on a guess.
  function stillWanted(hooks) {
    if (!hooks || typeof hooks.stillWanted !== 'function') return true;
    try {
      return hooks.stillWanted() !== false;
    } catch (_error) {
      return false;
    }
  }

  // A card fill the user did not approve in the side panel, or in the Control
  // Panel while the side panel is off, by reason.
  function notApproved(reason) {
    const why = reason || 'user_declined';
    const texts = {
      closed: 'FSB\'s card prompt in the Control Panel closed before the user answered; nothing was filled',
      control_panel_unavailable: 'The Control Panel could not show the card approval; nothing was filled',
      sidepanel_unavailable: 'Card fills are approved in the FSB side panel, which is not open; nothing was filled',
      timeout: 'Nobody answered FSB\'s card prompt within 2 minutes; nothing was filled',
      replaced: 'Another card fill replaced this one; nothing was filled',
      cancelled: 'FSB stopped this card fill before it was filled; nothing was filled',
    };
    return {
      success: false,
      declined: true,
      reason: why,
      errorCode: 'payment_not_approved',
      error: texts[why] || 'The user declined the card fill',
    };
  }

  // The side panel's PIN step that did not open the vault, by reason.
  function notUnlocked(reason) {
    const why = reason || 'user_declined';
    const texts = {
      timeout: 'Nobody unlocked the FSB vault in time; nothing was read from it',
      replaced: 'Another card request replaced this one; nothing was read from the FSB vault',
      cancelled: 'FSB stopped this request; nothing was read from the FSB vault',
    };
    return {
      success: false,
      declined: true,
      reason: why,
      errorCode: 'payment_not_approved',
      error: texts[why] || 'The user did not unlock the FSB vault; nothing was read from it',
    };
  }

  // What a sheet or a side-panel prompt may show of a card, and what a
  // card ask keeps of it: metadata only.
  function cardMeta(card) {
    return {
      id: textOf(card && card.id),
      title: textOf(card && card.title),
      cardBrand: textOf(card && card.cardBrand) || 'unknown',
      last4: textOf(card && card.last4),
      expiryMonth: textOf(card && card.expiryMonth),
      expiryYearLast2: textOf(card && card.expiryYearLast2),
    };
  }

  function noCardsSaved() {
    return failure('payment_method_not_found', 'No cards are saved in the FSB vault', { reason: 'no_cards' });
  }

  // No card in the FSB vault to fill, as status tells it: reason
  // legacy_waiting while FSB 0.9.95's vault still holds cards that have not
  // moved in (it opens with a passphrase, or the vault was set up beside
  // it), which the Vault page moves over; otherwise no_cards.
  function noVaultCards(status) {
    const legacy = status && status.legacy;
    if (legacy && legacy.present === true && Number(legacy.cards) > 0) {
      return failure('payment_method_not_found',
        "No cards are in the FSB vault yet; the vault of an earlier FSB version still holds some, which move in on FSB's Vault page",
        { reason: 'legacy_waiting' });
    }
    return noCardsSaved();
  }

  function filledFields(reply) {
    return Array.isArray(reply && reply.filled)
      ? reply.filled.filter((field) => typeof field === 'string')
      : [];
  }

  function randomToken(bytes) {
    const buffer = new Uint8Array(bytes);
    (root.crypto || globalThis.crypto).getRandomValues(buffer);
    let out = '';
    for (let i = 0; i < buffer.length; i += 1) out += (buffer[i] < 16 ? '0' : '') + buffer[i].toString(16);
    return out;
  }

  // `hooks.status(state)` reports progress to the on-page status pill. It is
  // optional, receives no secret values, and its failures never affect a fill.
  function pill(hooks, state) {
    if (!hooks || typeof hooks.status !== 'function') return Promise.resolve(null);
    try {
      return Promise.resolve(hooks.status(state)).catch(() => null);
    } catch (_error) {
      return Promise.resolve(null);
    }
  }

  // The pill state for a failed fill: amber for a refusal on purpose, red
  // for a vault that cannot be opened, nothing for the rest.
  function failurePhase(result) {
    const code = result && result.errorCode;
    if (code === 'multiple_credentials') {
      return { phase: 'several', count: Array.isArray(result.candidates) ? result.candidates.length : 0 };
    }
    if (code === 'credential_needs_https') return { phase: 'not_https' };
    if (code === 'card_requires_https') return { phase: 'card_needs_https' };
    if (code === 'payments_disabled') return { phase: 'payments_off' };
    if (code === 'page_changed' || code === 'merchant_changed') return { phase: 'page_changed' };
    if (code === 'payment_method_not_found' && result.reason === 'no_cards') return { phase: 'no_cards' };
    if (code === 'vault_locked' || code === 'vault_unlock_throttled') return { phase: 'vault_locked' };
    if (code === 'vault_unavailable' || code === 'vault_storage_error') return { phase: 'vault_error' };
    if (code === 'fill_failed' && result.reason === 'no_login_fields') return { phase: 'no_fields' };
    if (code === 'fill_failed' && (result.reason === 'needs_person' || result.reason === 'nothing_to_fill')) return { phase: 'needs_you' };
    return { phase: 'exit' };
  }

  function createVaultFill(options) {
    const opts = options || {};
    const stepTimeoutMs = Number.isFinite(opts.stepTimeoutMs) ? opts.stepTimeoutMs : STEP_TIMEOUT_MS;
    const paymentTimeoutMs = Number.isFinite(opts.paymentTimeoutMs) ? opts.paymentTimeoutMs : PAYMENT_CONFIRM_TIMEOUT_MS;
    const askLifetimeMs = Number.isFinite(opts.askLifetimeMs) ? opts.askLifetimeMs : ASK_LIFETIME_MS;
    const busyGraceMs = Number.isFinite(opts.busyGraceMs) ? opts.busyGraceMs : BUSY_GRACE_MS;
    const now = () => (typeof opts.now === 'function' ? opts.now() : Date.now());
    const setTimer = (fn, ms) => (opts.setTimeout || setTimeout)(fn, ms);
    const clearTimer = (id) => (opts.clearTimeout || clearTimeout)(id);

    function vault() {
      const api = opts.vault || root.fsbVault;
      return api && typeof api === 'object' ? api : null;
    }

    // The secrets of a fill are noted, with the origin of the page they
    // fill, before they are sent to the page, so what FSB's tools read back
    // from the tab, and its screenshots, leave them out
    // (vault/secret-registry.js).
    function noteSecrets(tabId, values, origin) {
      const registry = opts.secretRegistry || root.fsbSecretRegistry;
      if (registry && typeof registry.note === 'function') registry.note(tabId, values, origin);
    }

    function chromeApi() {
      return opts.chrome || root.chrome || null;
    }

    function extensionId() {
      const api = chromeApi();
      return api && api.runtime ? api.runtime.id : '';
    }

    function extensionUrl(path) {
      const api = chromeApi();
      return api && api.runtime && typeof api.runtime.getURL === 'function'
        ? api.runtime.getURL(path)
        : 'chrome-extension://' + extensionId() + '/' + path;
    }

    // One vault call; a vault that did not load, or a call that throws,
    // answers vault_unavailable.
    async function vaultCall(method, ...args) {
      const api = vault();
      if (!api || typeof api[method] !== 'function') {
        return { ok: false, errorCode: 'vault_unavailable', error: 'The FSB vault did not load' };
      }
      try {
        const result = await api[method](...args);
        return result && typeof result === 'object'
          ? result
          : { ok: false, errorCode: 'vault_unavailable', error: 'The FSB vault did not answer' };
      } catch (error) {
        console.warn('[FSB vault fill] ' + method + ' failed:', (error && (error.code || error.name)) || typeof error);
        return { ok: false, errorCode: 'vault_unavailable', error: 'The FSB vault did not answer' };
      }
    }

    async function tabSite(tabId) {
      const api = chromeApi();
      let tab;
      try {
        tab = await api.tabs.get(tabId);
      } catch (_error) {
        return { error: failure('tab_unavailable', 'Tab ' + tabId + ' could not be loaded') };
      }
      if (!tab || !tab.url) return { error: failure('tab_unavailable', 'No URL on the target tab') };
      try {
        const parsed = new URL(tab.url);
        if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
          return { error: failure('unsupported_page', 'Credentials can only be filled on http(s) pages') };
        }
        return {
          url: tab.url,
          origin: parsed.origin,
          hostname: parsed.hostname,
          // What the user is shown: host plus any non-default port, and the
          // scheme too when the page is not https.
          label: parsed.protocol === 'https:' ? parsed.host : parsed.origin,
        };
      } catch (_error) {
        return { error: failure('unsupported_page', 'Cannot determine the site from the tab URL') };
      }
    }

    // The tab is still on the origin the values were resolved for.
    async function sameOrigin(tabId, origin) {
      const now = await tabSite(tabId);
      return !now.error && now.origin === origin;
    }

    async function paymentsEnabled() {
      const api = chromeApi();
      const local = api && api.storage && api.storage.local;
      if (!local || typeof local.get !== 'function') return false;
      try {
        const stored = await local.get(SETTING_PAYMENTS);
        return !!(stored && stored[SETTING_PAYMENTS] === true);
      } catch (_error) {
        return false;
      }
    }

    function paymentsOff() {
      return failure('payments_disabled',
        'Saved cards are turned off in FSB (Enable Saved Payment Methods); nothing was read from the FSB vault');
    }

    function paymentsRevoked(hooks) {
      if (hooks) pill(hooks, { phase: 'payments_off' });
      return failure('payments_disabled', 'Saved payments were switched off during this request. Start a fresh fill after enabling saved payments');
    }

    // Whether FSB 0.9.95's vault waits for its PIN, with no vault yet.
    function legacyPinWaiting(status) {
      const legacy = status && status.legacy;
      return !!(status && status.state === 'legacy' && legacy && legacy.present && legacy.pinProtected && !legacy.passphrase);
    }

    function lockedFailure(site) {
      return failure('vault_locked', 'The FSB vault is locked; nothing was filled on ' + site.hostname);
    }

    // ---- Lists -------------------------------------------------------------

    /** list_credentials: { success, credentials } with metadata only. */
    async function listLogins() {
      const result = await vaultCall('listLogins');
      if (!result.ok) return toFillFailure(result, 'The FSB vault could not list its logins');
      const credentials = (Array.isArray(result.logins) ? result.logins : []).map((login) => ({
        id: textOf(login && login.id),
        title: textOf(login && login.title),
        domain: textOf(login && login.domain),
        domains: Array.isArray(login && login.domains) ? login.domains.filter((d) => typeof d === 'string') : [],
        username: textOf(login && login.username),
        hasOneTimeCode: !!(login && login.hasOneTimeCode === true),
        group: textOf(login && login.group),
      }));
      return { success: true, credentials };
    }

    /**
     * list_payment_methods: { success, paymentMethods } with metadata only.
     * options, for autopilot: unlockInSidePanel (a locked vault asks the
     * side panel for its PIN first, naming the site of tabId), sessionId
     * (the run the side-panel prompt belongs to). hooks: see the file
     * comment.
     */
    async function listCards(options, hooks) {
      const given = options || {};
      if (!(await paymentsEnabled())) {
        // With no vault there is no card for the switch to keep back: the
        // list is empty, as it is for logins, and nothing asks the user
        // to turn on a setting that would change nothing.
        const status = await vaultCall('status');
        if (status.ok && status.state === 'none') return { success: true, paymentMethods: [] };
        return paymentsOff();
      }
      let result = await vaultCall('listCards');
      if (!result.ok && result.errorCode === 'vault_locked' && given.unlockInSidePanel === true) {
        const status = await vaultCall('status');
        if (status.ok && (status.state === 'locked' || status.state === 'blocked' || legacyPinWaiting(status))) {
          const site = await tabSite(given.tabId);
          // A run that already stopped asks the user for nothing.
          if (!stillWanted(hooks)) return notUnlocked('cancelled');
          const unlocked = await unlockInSidePanel(status, {
            purpose: 'list',
            merchantDomain: site.error ? '' : site.label,
            sessionId: given.sessionId,
          }, failure('vault_locked', 'The FSB vault is locked; no cards were listed'));
          if (!unlocked.ok) return unlocked;
          if (!stillWanted(hooks)) return notUnlocked('cancelled');
          result = await vaultCall('listCards');
        }
      }
      if (!result.ok) return toFillFailure(result, 'The FSB vault could not list its cards');
      const paymentMethods = (Array.isArray(result.cards) ? result.cards : []).map((card) => ({
        id: textOf(card && card.id),
        title: textOf(card && card.title),
        cardBrand: textOf(card && card.cardBrand) || 'unknown',
        last4: textOf(card && card.last4),
        cardholderName: textOf(card && card.cardholderName),
        expiryMonth: textOf(card && card.expiryMonth),
        expiryYearLast2: textOf(card && card.expiryYearLast2),
      }));
      return { success: true, paymentMethods };
    }

    // ---- Logins --------------------------------------------------------------

    /**
     * What to do for a login on site: { login } to fill, { ask: { mode,
     * ... } } to ask the user on the page, or { failure }. options: itemId,
     * requireUnique, askUser (typing a login may be offered), canAsk (the
     * caller waits for the sheet).
     */
    async function planLogin(site, options) {
      const status = await vaultCall('status');
      if (!status.ok || status.state === 'unavailable') {
        return { failure: failure('vault_unavailable', 'FSB could not open its vault') };
      }
      const canAsk = options.canAsk === true;
      const canType = canAsk && options.askUser === true && !options.itemId;
      if (status.state === 'locked' || status.state === 'blocked') {
        if (!canAsk) return { failure: lockedFailure(site) };
        return { ask: { mode: 'unlock', pinLength: status.pinLength, retryAfterMs: status.retryAfterMs, typeCanSave: false } };
      }
      if (legacyPinWaiting(status)) {
        if (!canAsk) return { failure: lockedFailure(site) };
        return { ask: { mode: 'unlock', legacy: true, pinLength: status.pinLength, retryAfterMs: status.retryAfterMs, typeCanSave: false } };
      }
      if (status.state !== 'unlocked') {
        // No vault yet (FSB 0.9.95's vault, if any, opens with a passphrase
        // or held logins without a PIN): a typed login can make one.
        if (canType) return { ask: { mode: 'type', canSave: true } };
        return { failure: failure('credential_not_found', 'No login is saved for ' + site.hostname + ' in the FSB vault') };
      }
      const resolved = await vaultCall('resolveLogin', site.url, { itemId: options.itemId, requireUnique: options.requireUnique === true });
      if (resolved.ok && resolved.login) return { login: resolved.login };
      if (resolved.errorCode === 'vault_locked') {
        if (!canAsk) return { failure: lockedFailure(site) };
        return { ask: { mode: 'unlock', pinLength: status.pinLength, typeCanSave: false } };
      }
      if (resolved.errorCode === 'credential_not_found') {
        // FSB 0.9.95's vault may still hold this login, after a conversion
        // that stopped part-way: this vault's PIN, entered again, brings
        // over what it opens. The PIN asked for is this vault's own, so the
        // sheet does not mention the old vault's.
        if (resolved.legacy === true && canAsk) {
          return { ask: { mode: 'unlock', pinLength: status.pinLength, typeCanSave: true } };
        }
        if (canType) return { ask: { mode: 'type', canSave: true } };
      }
      return { failure: toFillFailure(resolved, 'No login is saved for ' + site.hostname + ' in the FSB vault') };
    }

    /**
     * fill_credential: fills a login from the vault into the tab, or asks
     * the user on the page (see the file comment). options: itemId,
     * requireUnique, askUser, client (the MCP client's name, for the pill),
     * vaultProtocol.
     */
    async function fillLoginInTab(tabId, options, send, hooks) {
      const given = options || {};
      const site = await tabSite(tabId);
      if (site.error) return toFillFailure(site.error, 'Tab unavailable');
      pill(hooks, { phase: 'checking', site: site.label });
      // The page first: with nothing to fill, nothing is asked or read.
      const scan = await scanPage(tabId, site, send);
      if (scan && !scanHasFields(scan)) {
        const none = noFieldsFailure(scan);
        pill(hooks, failurePhase(none));
        return none;
      }
      const canAsk = waitsForSheet(given);
      const itemId = typeof given.itemId === 'string' && given.itemId ? given.itemId : undefined;
      const client = typeof given.client === 'string' ? given.client : '';
      const plan = await planLogin(site, {
        itemId,
        requireUnique: given.requireUnique === true,
        askUser: given.askUser === true,
        canAsk,
      });
      if (plan.login) {
        if (!scan) return fillResolvedLogin(tabId, site, plan.login, send, hooks);
        const planned = planFill(plan.login, scan);
        if (planned.missing.length && canAsk) {
          // The login holds part of what the page asks: the sheet asks
          // for the rest, and the fill waits for it.
          return askInTab(tabId, site, send, hooks, {
            purpose: 'login', mode: 'type', canSave: true, itemId, client, scan,
            loginId: textOf(plan.login.id),
            loginLabel: { title: textOf(plan.login.title), username: textOf(plan.login.username) },
            typeFields: sheetFieldsOf(planned.missing),
          });
        }
        return fillResolvedLogin(tabId, site, plan.login, send, hooks, undefined, Object.assign({ scan }, planned));
      }
      if (plan.ask) {
        const settings = { purpose: 'login', itemId, client, scan };
        if (scan && plan.ask.mode === 'type') {
          // Nothing saved: the sheet asks for what the page shows. A page
          // that shows nothing a person can type here (a code alone) is
          // answered as nothing saved.
          settings.typeFields = sheetFieldsOf(scan.fields);
          if (!settings.typeFields.length) {
            const none = failure('credential_not_found', 'No login is saved for ' + site.hostname + ' in the FSB vault');
            pill(hooks, failurePhase(none));
            return none;
          }
        }
        return askInTab(tabId, site, send, hooks, Object.assign(settings, plan.ask));
      }
      pill(hooks, failurePhase(plan.failure));
      return plan.failure;
    }

    // What the sign-in page asks for (scanOf), or null when it cannot say.
    async function scanPage(tabId, site, send) {
      let reply;
      try {
        reply = await send(tabId, {
          action: 'executeAction',
          tool: 'scanLoginFields',
          params: { expectedOrigin: site.origin, waitMs: SCAN_WAIT_MS },
        });
      } catch (_error) {
        return null;
      }
      return scanOf(reply);
    }

    // Types one login from the vault into the tab. cancelled(), when given,
    // says the ask this fill belongs to has ended meanwhile (replaced, or
    // out of time): its caller was told nothing was filled, so nothing is,
    // and the pill is left to whatever replaced it. Resolves null then. An
    // ask can also end while the page is being filled; the fill cannot be
    // taken back, but the pill is still left alone (a pill state would take
    // down the sheet of the ask that replaced this one) and null resolves.
    // planned, when the page was read first: { scan, items, unfilled } from
    // planFill, and each value goes into the box the scan named.
    async function fillResolvedLogin(tabId, site, login, send, hooks, cancelled, planned) {
      const ended = () => typeof cancelled === 'function' && cancelled() === true;
      if (planned && !planned.items.length) {
        const nothing = failure('fill_failed', 'The saved login holds nothing this page asks for; nothing was filled',
          { reason: 'nothing_to_fill', step: planned.scan.step, unfilled: planned.unfilled.slice() });
        Object.assign(nothing, scanReport(planned, null));
        if (!ended()) pill(hooks, failurePhase(nothing));
        return ended() ? null : nothing;
      }
      const who = [login.title, login.username].filter(Boolean).join(' · ');
      pill(hooks, { phase: 'signing_vault', who });
      const stillOnSite = await sameOrigin(tabId, site.origin);
      if (ended()) return null;
      if (!stillOnSite) {
        pill(hooks, { phase: 'page_changed' });
        return failure('page_changed', 'The page changed before the login was filled; nothing was filled');
      }
      noteSecrets(tabId, planned
        ? planned.items.filter((item) => item.secret).map((item) => item.value)
        : [login.password, login.oneTimeCode], site.origin);
      let reply;
      try {
        reply = await send(tabId, {
          action: 'executeAction',
          tool: 'fillCredentialFields',
          params: planned
            ? { username: '', password: '', oneTimeCode: '', expectedOrigin: site.origin, layout: planned.scan.layout, fields: planned.items }
            : {
              username: login.username || '',
              password: login.password || '',
              oneTimeCode: login.oneTimeCode || '',
              expectedOrigin: site.origin,
            },
        });
      } catch (error) {
        if (ended()) return null;
        pill(hooks, { phase: 'exit' });
        return failure('fill_failed', 'The page could not be filled: ' + ((error && error.message) || 'no answer'));
      }
      if (ended()) return null;
      const ok = !!reply && reply.success !== false;
      const out = {
        success: ok,
        credentialId: textOf(login.id),
        title: textOf(login.title),
        site: site.hostname,
        filled: filledFields(reply),
        fieldsFound: (reply && reply.fieldsFound && typeof reply.fieldsFound === 'object') ? reply.fieldsFound : {},
      };
      if (planned) Object.assign(out, scanReport(planned, reply));
      if (!ok) {
        out.errorCode = (reply && typeof reply.errorCode === 'string' && reply.errorCode) || 'fill_failed';
        out.error = (reply && typeof reply.error === 'string' && reply.error) || 'Fill failed';
        if (reply && typeof reply.reason === 'string') out.reason = reply.reason;
      }
      const codeOnly = out.filled.length === 1 && out.filled[0] === 'one-time-code';
      pill(hooks, ok
        ? { phase: codeOnly ? 'filled_code' : 'filled_vault', who: codeOnly ? textOf(login.title) : who, chips: out.filled }
        : failurePhase(out));
      return out;
    }

    // ---- The sheet ---------------------------------------------------------

    const pendingAsks = Object.create(null);
    const asksByTab = Object.create(null);

    const REPLACED_TEXT = 'Another FSB request on this tab replaced this one; nothing was filled';

    function notProvided(site, reason) {
      let error = 'The user did not sign in to ' + site.hostname + '; nothing was filled';
      if (reason === 'timeout') error = 'Nobody answered FSB on ' + site.hostname + ' in time; nothing was filled';
      else if (reason === 'replaced') error = REPLACED_TEXT;
      else if (reason === 'closed') error = 'FSB\'s sheet on ' + site.hostname + ' closed before the user answered; nothing was filled';
      return { success: false, errorCode: 'credential_not_provided', reason, error };
    }

    // A card ask on the page that ended with nothing filled. Decline is
    // the user's answer, user_declined, as in the side panel.
    function cardNotApproved(site, reason) {
      const why = reason === 'cancelled' ? 'user_declined' : reason;
      let error = 'The user declined the card fill on ' + site.hostname + '; nothing was filled';
      if (why === 'timeout') error = 'Nobody answered FSB\'s card prompt on ' + site.hostname + ' in time; nothing was filled';
      else if (why === 'replaced') error = REPLACED_TEXT;
      else if (why === 'closed') error = 'FSB\'s card prompt on ' + site.hostname + ' closed before the user answered; nothing was filled';
      return { success: false, declined: true, reason: why, errorCode: 'payment_not_approved', error };
    }

    // How an ask ends when the user leaves it: cancelled, closed, timeout
    // or replaced. After a typed fill the fill stands and only the save is
    // lost. A card ask that found no card to show says so, however the
    // user closed it.
    function endedResult(entry, reason) {
      if (entry.typedResult) {
        return Object.assign({}, entry.typedResult, { saved: false, saveErrorCode: reason === 'cancelled' ? 'not_now' : reason });
      }
      if (entry.purpose === 'card') return entry.noCards ? noCardsSaved() : cardNotApproved(entry.site, reason);
      return notProvided(entry.site, reason);
    }

    function endedPhase(entry, reason) {
      if (reason === 'replaced') return null;
      if (entry.typedResult) return { phase: 'filled_not_saved', chips: entry.typedResult.filled };
      if (entry.purpose === 'card' && entry.noCards) return { phase: 'exit' };
      if (entry.purpose === 'card' && reason === 'cancelled') return { phase: 'declined' };
      return { phase: reason === 'closed' ? 'exit' : 'cancelled' };
    }

    function settleAsk(entry, result, finalState) {
      if (entry.settled) return;
      entry.settled = true;
      entry.held = null;
      clearTimer(entry.timer);
      delete pendingAsks[entry.requestId];
      if (asksByTab[entry.tabId] === entry.requestId) delete asksByTab[entry.tabId];
      if (finalState) pill(entry.hooks, finalState);
      if (entry.port) {
        try { entry.port.disconnect(); } catch (_error) { /* already gone */ }
        entry.port = null;
      }
      entry.resolve(result);
    }

    function endAsk(entry, reason) {
      settleAsk(entry, endedResult(entry, reason), endedPhase(entry, reason));
    }

    // Each step gets its own time limit, cut short by the ask's own. A step
    // under way when it runs out gets BUSY_GRACE_MS more to finish, and
    // resumeWaiting then ends the ask if nothing moved on; a step that has
    // not finished by then ends the ask anyway. Every step checks
    // entry.settled after each wait, so what it does later fills, saves and
    // shows nothing, and keeps no typed value (only a fill or a save already
    // under way when the ask ended cannot be taken back).
    function startStepTimer(entry) {
      clearTimer(entry.timer);
      entry.expired = false;
      const left = Math.max(0, Math.min(stepTimeoutMs, entry.deadline - now()));
      entry.timer = setTimer(() => {
        if (!entry.busy) {
          endAsk(entry, 'timeout');
          return;
        }
        entry.expired = true;
        entry.timer = setTimer(() => endAsk(entry, 'timeout'), busyGraceMs);
      }, left);
    }

    // Back to waiting for the user after a step that changed nothing. If the
    // time ran out or the frame closed meanwhile, the ask ends now. Returns
    // true when it ended.
    function resumeWaiting(entry) {
      entry.busy = false;
      if (entry.frameClosed) {
        endAsk(entry, 'closed');
        return true;
      }
      if (!entry.expired) return false;
      endAsk(entry, 'timeout');
      return true;
    }

    // What the sheet needs to show a mode. No secret, and nothing the page
    // could not see anyway.
    function modeMessage(entry, type) {
      const message = { type, mode: entry.mode, site: entry.site.label, client: entry.client };
      if (entry.mode === 'unlock') {
        message.pinLength = entry.pinLength;
        message.legacy = entry.legacy === true;
        message.canType = entry.purpose === 'login' && !entry.itemId;
        if (entry.retryAfterMs > 0) message.retryAfterMs = entry.retryAfterMs;
      } else if (entry.mode === 'type') {
        message.canSave = entry.canSave === true;
        message.locked = entry.lockedTyping === true;
        // The fields the page asks for (from its scan), and the saved
        // login they complete. Only an answer's question is page text.
        if (entry.typeFields) {
          message.fields = entry.typeFields.map(sheetFieldOut);
          message.login = entry.loginLabel
            ? { title: textOf(entry.loginLabel.title), username: textOf(entry.loginLabel.username) }
            : null;
        }
      } else if (entry.mode === 'create') {
        message.pinLength = NEW_PIN_LENGTH;
      } else if (entry.mode === 'card') {
        // A locked vault's PIN first; then the card, or the cards to choose
        // from (an empty list: the sheet says none are saved).
        message.locked = entry.cardLocked === true;
        if (message.locked) {
          message.pinLength = entry.pinLength;
          message.legacy = entry.legacy === true;
          if (entry.retryAfterMs > 0) message.retryAfterMs = entry.retryAfterMs;
        } else {
          message.pick = !entry.itemId;
          message.cards = entry.cards.map(cardMeta);
          // The sheet gets the card now, so Fill card counts from now.
          entry.armedAt = now() + CARD_ARM_MS;
        }
      }
      return message;
    }

    // The next step for the user. A frame that closed during the step
    // before leaves nobody to answer: the ask ends instead. An ask that has
    // already ended gets no next step (and no new timer).
    function switchMode(entry, mode, settings) {
      if (entry.settled) return null;
      entry.mode = mode;
      Object.assign(entry, settings || {});
      entry.retryAfterMs = 0;
      entry.busy = false;
      if (entry.frameClosed) {
        endAsk(entry, 'closed');
        return null;
      }
      startStepTimer(entry);
      return modeMessage(entry, 'mode');
    }

    /**
     * Opens the sheet on the tab and resolves with how the ask ended: a
     * fill result (a login's, or a card's once the user approved it) or a
     * failure. settings: purpose ('login' or 'card'), mode, pinLength,
     * legacy, retryAfterMs, canSave, typeCanSave, itemId, client; for a
     * card, cardLocked (the PIN comes first) and cards (metadata, when the
     * vault is open).
     */
    function askInTab(tabId, site, send, hooks, settings) {
      const previous = asksByTab[tabId] && pendingAsks[asksByTab[tabId]];
      if (previous) endAsk(previous, 'replaced');
      return new Promise((resolve) => {
        const entry = {
          requestId: randomToken(16),
          nonce: randomToken(24),
          tabId,
          site,
          send,
          hooks,
          approval: settings.approval,
          purpose: settings.purpose === 'card' ? 'card' : 'login',
          mode: settings.mode,
          pinLength: Number(settings.pinLength) || NEW_PIN_LENGTH,
          legacy: settings.legacy === true,
          retryAfterMs: Number(settings.retryAfterMs) || 0,
          canSave: settings.canSave === true,
          typeCanSave: settings.typeCanSave === true,
          lockedTyping: false,
          itemId: settings.itemId,
          // The page as it was read (null: not read), the fields the type
          // step asks for, and the saved login they complete. The ask never
          // holds a saved secret: the login is read again on submit.
          scan: settings.scan || null,
          typeFields: Array.isArray(settings.typeFields) ? settings.typeFields : null,
          loginId: typeof settings.loginId === 'string' && settings.loginId ? settings.loginId : null,
          loginLabel: settings.loginLabel || null,
          client: settings.client || '',
          cardLocked: settings.cardLocked === true,
          cards: Array.isArray(settings.cards) ? settings.cards.map(cardMeta) : [],
          noCards: false,
          armedAt: Infinity,
          typedResult: null,
          held: null,
          port: null,
          frameClosed: false,
          busy: false,
          expired: false,
          settled: false,
          resolve,
          timer: null,
          deadline: now() + askLifetimeMs,
        };
        pendingAsks[entry.requestId] = entry;
        asksByTab[tabId] = entry.requestId;
        startStepTimer(entry);
        pill(hooks, {
          phase: 'ask',
          site: site.label,
          frameUrl: extensionUrl(SHEET_PAGE),
          requestId: entry.requestId,
          nonce: entry.nonce,
        }).then((reply) => {
          // No sheet on this page (no content script, or a page FSB cannot
          // draw on): report what the sheet was for at once instead of
          // waiting out the timer.
          if (reply && reply.shown === true) return;
          if (entry.purpose === 'card') {
            settleAsk(entry, failure('payment_not_approved',
              'FSB could not show its card prompt on ' + site.hostname + '; nothing was filled',
              { reason: 'sheet_unavailable' }), { phase: 'exit' });
          } else if (entry.mode === 'unlock') {
            settleAsk(entry, Object.assign(lockedFailure(site), { reason: 'sheet_unavailable' }), { phase: 'vault_locked' });
          } else {
            settleAsk(entry, failure('credential_not_found',
              'No login is saved for ' + site.hostname + ' in the FSB vault, and FSB could not ask on this page',
              { reason: 'sheet_unavailable' }), { phase: 'exit' });
          }
        });
      });
    }

    function sheetSenderOk(entry, message, sender) {
      if (!sender || sender.id !== extensionId()) return false;
      if (!message || typeof message.nonce !== 'string' || message.nonce !== entry.nonce) return false;
      if (!sender.tab || sender.tab.id !== entry.tabId) return false;
      if (typeof sender.frameId !== 'number' || sender.frameId <= 0) return false;
      if (typeof sender.url !== 'string') return false;
      return sender.url.split(/[?#]/)[0] === extensionUrl(SHEET_PAGE);
    }

    // After the vault opened: fill, or go on to typing, or report; for a
    // card, show it.
    async function afterUnlock(entry) {
      if (entry.purpose === 'card') return cardsAfterUnlock(entry);
      // The page may have moved on while the user unlocked: read it again.
      let scan = null;
      if (entry.scan) {
        entry.busy = true;
        scan = await scanPage(entry.tabId, entry.site, entry.send);
        if (entry.settled) return null;
        if (scan && !scanHasFields(scan)) {
          const none = noFieldsFailure(scan);
          settleAsk(entry, none, failurePhase(none));
          return null;
        }
        entry.busy = false;
        entry.scan = scan;
      }
      const resolved = await vaultCall('resolveLogin', entry.site.url, { itemId: entry.itemId, requireUnique: true });
      if (entry.settled) return null;
      if (resolved.ok && resolved.login) {
        const planned = scan ? planFill(resolved.login, scan) : null;
        if (planned && planned.missing.length) {
          return switchMode(entry, 'type', {
            canSave: true, lockedTyping: false,
            loginId: textOf(resolved.login.id),
            loginLabel: { title: textOf(resolved.login.title), username: textOf(resolved.login.username) },
            typeFields: sheetFieldsOf(planned.missing),
          });
        }
        entry.busy = true;
        const out = await fillResolvedLogin(entry.tabId, entry.site, resolved.login, entry.send, entry.hooks,
          () => entry.settled, planned ? Object.assign({ scan }, planned) : undefined);
        if (out) settleAsk(entry, out);
        return null;
      }
      if (resolved.errorCode === 'credential_not_found' && !entry.itemId) {
        const typeFields = scan ? sheetFieldsOf(scan.fields) : null;
        if (typeFields && !typeFields.length) {
          const none = failure('credential_not_found', 'No login is saved for ' + entry.site.hostname + ' in the FSB vault');
          settleAsk(entry, none, failurePhase(none));
          return null;
        }
        return switchMode(entry, 'type', { canSave: true, lockedTyping: false, loginId: null, loginLabel: null, typeFields });
      }
      const failed = toFillFailure(resolved, 'No login is saved for ' + entry.site.hostname + ' in the FSB vault');
      settleAsk(entry, failed, failurePhase(failed));
      return null;
    }

    // The vault opened during a card ask: if the tab is still on the
    // merchant's site, the same step goes on to the card, or to the cards
    // to choose from.
    async function cardsAfterUnlock(entry) {
      const stillOnSite = await sameOrigin(entry.tabId, entry.site.origin);
      if (entry.settled) return null;
      if (!stillOnSite) {
        settleAsk(entry, failure('merchant_changed',
          'The tab moved to another site while FSB asked for the vault PIN; nothing was read from the FSB vault'),
        { phase: 'page_changed' });
        return null;
      }
      const result = await cardsForApproval(entry.itemId, entry.approval);
      if (entry.settled) return null;
      if (!result.ok) {
        settleAsk(entry, result, failurePhase(result));
        return null;
      }
      const cards = result.cards;
      return switchMode(entry, 'card', { cardLocked: false, cards, noCards: cards.length === 0 });
    }

    // Fill card, for the card the sheet named or the one the user chose
    // from its list. A click before CARD_ARM_MS have passed since the
    // sheet got the card is refused, and the sheet arms again.
    async function fillFromSheet(entry, message) {
      if (now() < entry.armedAt) return { type: 'refused', errorCode: 'not_armed' };
      const chosen = entry.itemId || textOf(message.cardId);
      const card = chosen ? entry.cards.find((candidate) => candidate.id === chosen) : null;
      if (!card) return { type: 'refused', errorCode: 'invalid_request' };
      entry.busy = true;
      const out = await fillApprovedCard(entry.tabId, entry.site, card, entry.approval, entry.send, entry.hooks, () => entry.settled);
      if (out) settleAsk(entry, out);
      return null;
    }

    async function unlockFromSheet(entry, message) {
      const pin = typeof message.pin === 'string' ? message.pin : '';
      if (!/^\d{4,8}$/.test(pin)) return { type: 'unlock_failed', errorCode: 'invalid_request' };
      entry.busy = true;
      const result = await vaultCall('unlock', pin);
      if (entry.settled) return null;
      if (result.ok) return afterUnlock(entry);
      const code = result.errorCode;
      if (code === 'vault_bad_pin' || code === 'vault_unlock_throttled' || code === 'invalid_request') {
        if (resumeWaiting(entry)) return null;
        const reply = { type: 'unlock_failed', errorCode: code };
        if (typeof result.attemptsLeft === 'number') reply.attemptsLeft = result.attemptsLeft;
        if (typeof result.retryAfterMs === 'number' && result.retryAfterMs > 0) reply.retryAfterMs = result.retryAfterMs;
        return reply;
      }
      const failed = toFillFailure(result, 'FSB could not open its vault');
      settleAsk(entry, failed, failurePhase(failed));
      return null;
    }

    // The vault's state when a typed login is to be saved: 'save' (open),
    // 'create' (no vault yet) or 'locked'.
    async function saveRoute() {
      const status = await vaultCall('status');
      if (!status.ok) return 'failed';
      if (status.state === 'unlocked') return 'save';
      if (status.state === 'none' || (status.state === 'legacy' && !legacyPinWaiting(status))) return 'create';
      if (status.state === 'unavailable') return 'failed';
      return 'locked';
    }

    // Saves what the user typed: into the saved login the ask completes
    // (entry.loginId), or as a login for the site. data: { username,
    // password, fields (FsbVaultModel's more fields) }.
    async function saveTyped(entry, out, data) {
      const saved = entry.loginId
        ? await vaultCall('updateLogin', entry.loginId, data, entry.site.url)
        : await vaultCall('saveLogin', entry.site.url, data);
      out.saved = !!saved.ok;
      if (saved.ok && typeof saved.id === 'string' && saved.id) out.credentialId = saved.id;
      if (!saved.ok) out.saveErrorCode = saved.errorCode === 'vault_locked' ? 'vault_locked' : 'save_failed';
      return out;
    }

    function finishTyped(entry, out) {
      settleAsk(entry, out, { phase: out.saved ? 'filled_saved' : 'filled_not_saved', chips: out.filled });
    }

    // The values of a sheet that asked for the page's own fields: {
    // username, password, typed: [{ field, slot, value }] }, or null when
    // the message holds a key this ask did not give out, a value too long,
    // or one that does not fit its box.
    function typedValuesOf(entry, message) {
      const byKey = new Map(entry.typeFields.map((field) => [field.key, field]));
      const slots = new Map(entry.scan.fields.map((slot) => [slot.slot, slot]));
      const given = Array.isArray(message.fields) ? message.fields : [];
      if (given.length > byKey.size) return null;
      const asks = (role) => entry.typeFields.some((field) => field.role === role);
      const values = {
        username: asks('username') && typeof message.username === 'string' ? message.username.trim() : '',
        password: asks('password') && typeof message.password === 'string' ? message.password : '',
        typed: [],
      };
      if (values.username.length > MAX_TYPED_LENGTH || values.password.length > MAX_TYPED_LENGTH) return null;
      const seen = new Set();
      for (const item of given) {
        if (!item || typeof item.key !== 'string' || !byKey.has(item.key) || seen.has(item.key)) return null;
        if (typeof item.value !== 'string' || item.value.length > MAX_TYPED_LENGTH) return null;
        seen.add(item.key);
        const field = byKey.get(item.key);
        if (field.role === 'username' || field.role === 'password') continue;
        const value = item.value.trim();
        if (!value) continue;
        const slot = slots.get(field.slot);
        if (!slot || !typedItem(field, slot, value)) return null;
        values.typed.push({ field, slot, value });
      }
      return values;
    }

    async function submitTypedLogin(entry, message) {
      const asked = !!(entry.typeFields && entry.scan);
      const values = asked ? typedValuesOf(entry, message) : {
        username: typeof message.username === 'string' ? message.username : '',
        password: typeof message.password === 'string' ? message.password : '',
        typed: [],
      };
      if (!values || (!values.username && !values.password && !values.typed.length)
          || values.username.length > MAX_TYPED_LENGTH || values.password.length > MAX_TYPED_LENGTH) {
        return { type: 'refused', errorCode: 'invalid_request' };
      }
      const { username, password } = values;
      const site = entry.site;
      const wantsSave = message.save === true;
      // A new login is saved only with a secret (a password, PIN, memorable
      // word or answer); a vault is never made for a user name alone. What
      // completes a saved login is added to it.
      const secretTyped = password !== '' || values.typed.some((item) => SAVE_NEEDS_ONE_OF.indexOf(item.field.role) >= 0);
      const save = wantsSave && entry.canSave && (entry.loginId ? true : secretTyped);
      entry.busy = true;
      // A login saved into a vault that does not exist yet needs the sheet
      // again for the PIN, so the pill keeps the sheet up meanwhile; any
      // other pill state would take the frame away.
      const route = save ? await saveRoute() : null;
      if (entry.settled) return null;
      if (route !== 'create') pill(entry.hooks, { phase: 'signing_typed', client: entry.client });
      const stillOnSite = await sameOrigin(entry.tabId, site.origin);
      // A newer ask on this tab replaced this one meanwhile: it was told
      // nothing was filled, so nothing is.
      if (entry.settled) return null;
      if (!stillOnSite) {
        settleAsk(entry, failure('page_changed', 'The page changed before the typed login was filled; nothing was filled'),
          { phase: 'page_changed' });
        return null;
      }
      // With the page's own fields: the saved login (read again now, never
      // kept by the ask) fills what it holds, and the typed values the rest.
      let planned = null;
      if (asked) {
        let base = {};
        if (entry.loginId) {
          const resolved = await vaultCall('resolveLogin', site.url, { itemId: entry.loginId, requireUnique: true });
          if (entry.settled) return null;
          if (!resolved.ok || !resolved.login) {
            const failed = toFillFailure(resolved, 'The selected login is no longer available for this site');
            settleAsk(entry, failed, failurePhase(failed));
            return null;
          }
          base = resolved.login;
        }
        planned = planFill({
          username: username || textOf(base.username),
          password: password || textOf(base.password),
          oneTimeCode: textOf(base.oneTimeCode),
          fields: Array.isArray(base.fields) ? base.fields : [],
        }, entry.scan);
        for (const item of values.typed) {
          const typedFill = typedItem(item.field, item.slot, item.value);
          planned.items = planned.items.filter((one) => one.slot !== typedFill.slot).concat(typedFill);
        }
        planned.missing = planned.missing.filter((slot) => !planned.items.some((one) => one.slot === slot.slot));
        planned.scan = entry.scan;
      }
      noteSecrets(entry.tabId, planned
        ? planned.items.filter((item) => item.secret).map((item) => item.value)
        : [password], site.origin);
      let reply;
      try {
        reply = await entry.send(entry.tabId, {
          action: 'executeAction',
          tool: 'fillCredentialFields',
          params: planned
            ? { username: '', password: '', oneTimeCode: '', expectedOrigin: site.origin, layout: entry.scan.layout, fields: planned.items }
            : { username, password, oneTimeCode: '', expectedOrigin: site.origin },
        });
      } catch (error) {
        if (entry.settled) return null;
        settleAsk(entry, failure('fill_failed', 'The page could not be filled: ' + ((error && error.message) || 'no answer')), { phase: 'exit' });
        return null;
      }
      // The ask ended while the page was being filled (out of time, or
      // replaced): its caller already has its answer. Nothing more is done
      // for it: no pill state, no save, and the typed values are not kept.
      if (entry.settled) return null;
      const ok = !!reply && reply.success !== false;
      const out = {
        success: ok,
        site: site.hostname,
        by: 'you',
        filled: filledFields(reply),
        fieldsFound: (reply && reply.fieldsFound && typeof reply.fieldsFound === 'object') ? reply.fieldsFound : {},
        saved: false,
      };
      if (planned) {
        Object.assign(out, scanReport(planned, reply));
        out.typed = [username ? 'username' : '', password ? 'password' : ''].filter(Boolean)
          .concat(values.typed.map((item) => item.field.role));
        if (entry.loginId) out.credentialId = entry.loginId;
      }
      if (!ok) {
        out.errorCode = (reply && typeof reply.errorCode === 'string' && reply.errorCode) || 'fill_failed';
        out.error = (reply && typeof reply.error === 'string' && reply.error) || 'Fill failed';
        if (reply && typeof reply.reason === 'string') out.reason = reply.reason;
        settleAsk(entry, out, { phase: out.errorCode === 'page_changed' ? 'page_changed' : 'exit' });
        return null;
      }
      // From here on the fill stands, however the ask ends.
      entry.typedResult = out;
      if (!save) {
        if (entry.lockedTyping) out.saveErrorCode = 'vault_locked';
        else if (wantsSave) out.saveErrorCode = 'no_password';
        finishTyped(entry, out);
        return null;
      }
      const data = {};
      if (username) data.username = username;
      if (password) data.password = password;
      if (values.typed.length) data.fields = values.typed.map((item) => savedFieldOf(item.field, item.value));
      if (route === 'save') {
        finishTyped(entry, await saveTyped(entry, out, data));
        return null;
      }
      if (route === 'create') {
        // The vault is made at this first save: the typed values wait here
        // for the PIN, and nowhere else.
        entry.held = data;
        return switchMode(entry, 'create');
      }
      out.saveErrorCode = route === 'locked' ? 'vault_locked' : 'save_failed';
      finishTyped(entry, out);
      return null;
    }

    async function createFromSheet(entry, message) {
      const pin = typeof message.pin === 'string' ? message.pin : '';
      if (!new RegExp('^\\d{' + NEW_PIN_LENGTH + '}$').test(pin)) return { type: 'refused', errorCode: 'invalid_request' };
      const held = entry.held;
      const out = entry.typedResult;
      if (!held || !out) return { type: 'refused', errorCode: 'invalid_request' };
      entry.busy = true;
      // Logins FSB 0.9.95 kept under a passphrase stay there, for the Vault
      // page to bring over with that passphrase.
      const made = await vaultCall('setup', pin, { keepLegacy: true });
      if (entry.settled) return null;
      if (!made.ok && made.errorCode === 'invalid_request') {
        if (resumeWaiting(entry)) return null;
        return { type: 'refused', errorCode: 'invalid_request' };
      }
      if (!made.ok) {
        // A vault made meanwhile (on the Vault page, say) takes the login
        // if it is open.
        const route = made.errorCode === 'vault_exists' ? await saveRoute() : 'failed';
        if (entry.settled) return null;
        if (route !== 'save') {
          out.saveErrorCode = route === 'locked' ? 'vault_locked' : 'save_failed';
          finishTyped(entry, out);
          return null;
        }
      }
      finishTyped(entry, await saveTyped(entry, out, held));
      return null;
    }

    function openVaultPage() {
      const api = chromeApi();
      try {
        const opened = api.tabs.create({ url: extensionUrl(VAULT_PAGE) });
        if (opened && typeof opened.catch === 'function') opened.catch(() => {});
      } catch (_error) {
        // No tab could be opened.
      }
    }

    async function handleSheetMessage(entry, message) {
      if (entry.settled || !message || typeof message.type !== 'string') return null;
      if (message.type === 'open_vault_page') {
        openVaultPage();
        return null;
      }
      if (entry.busy) return null;
      const mode = entry.mode;
      if (message.type === 'cancel') {
        endAsk(entry, 'cancelled');
        return null;
      }
      if (mode === 'unlock' && message.type === 'unlock') return unlockFromSheet(entry, message);
      if (mode === 'unlock' && message.type === 'type_instead' && entry.purpose === 'login' && !entry.itemId) {
        // Typing while the vault stays locked: nothing can be saved, unless
        // the vault is open and only FSB 0.9.95's vault waited.
        const typeFields = entry.scan && !entry.typeFields ? sheetFieldsOf(entry.scan.fields) : entry.typeFields;
        return switchMode(entry, 'type', {
          canSave: entry.typeCanSave,
          lockedTyping: !entry.typeCanSave,
          typeFields: typeFields && typeFields.length ? typeFields : null,
        });
      }
      if (mode === 'type' && message.type === 'submit') return submitTypedLogin(entry, message);
      if (mode === 'type' && message.type === 'unlock_instead' && entry.lockedTyping) {
        return switchMode(entry, 'unlock');
      }
      if (mode === 'card' && entry.cardLocked && message.type === 'unlock') return unlockFromSheet(entry, message);
      if (mode === 'card' && !entry.cardLocked && !entry.noCards && message.type === 'fill') return fillFromSheet(entry, message);
      if (mode === 'create' && message.type === 'create') return createFromSheet(entry, message);
      if (mode === 'create' && message.type === 'not_now') {
        endAsk(entry, 'cancelled');
        return null;
      }
      return { type: 'refused', errorCode: 'invalid_request' };
    }

    function postSafely(port, message) {
      try { port.postMessage(message); } catch (_error) { /* the frame went away */ }
    }

    /** background.js hands every port named SHEET_PORT here. */
    function serveSheetPort(port) {
      let entry = null;
      port.onMessage.addListener((message) => {
        if (!entry) {
          const candidate = message && typeof message.requestId === 'string' ? pendingAsks[message.requestId] : null;
          if (!candidate || candidate.port || candidate.settled || message.type !== 'ready'
              || !sheetSenderOk(candidate, message, port.sender)) {
            postSafely(port, { type: 'refused', errorCode: 'untrusted_sender' });
            return;
          }
          entry = candidate;
          entry.port = port;
          postSafely(port, modeMessage(entry, 'init'));
          return;
        }
        Promise.resolve(handleSheetMessage(entry, message)).then((reply) => {
          if (reply && entry.port === port) postSafely(port, reply);
        }, (error) => {
          console.warn('[FSB vault fill] a sheet step failed:', (error && (error.code || error.name)) || typeof error);
          if (!entry.settled) settleAsk(entry, failure('vault_unavailable', 'FSB could not finish this step'), { phase: 'vault_error' });
        });
      });
      port.onDisconnect.addListener(() => {
        // A closed or navigated frame ends the ask at once. A step already
        // under way finishes on its own, and the ask ends after it unless
        // that step settled it.
        if (!entry || entry.port !== port || entry.settled) return;
        if (entry.busy) entry.frameClosed = true;
        else endAsk(entry, 'closed');
      });
    }

    /**
     * While a sheet asks on tabId: a refusal for a tool that could click,
     * type or capture there (every tool that is not read-only, and
     * capture_screenshot), else null.
     */
    function sheetGuard(tabId, tool, readOnly) {
      const requestId = asksByTab[tabId];
      const entry = requestId && pendingAsks[requestId];
      if (!entry || entry.settled) return null;
      if (readOnly === true && BLOCKED_READ_TOOLS.indexOf(tool) < 0) return null;
      return failure('vault_sheet_open',
        'FSB is asking the user something on this tab (its vault sheet); ' + (tool || 'this tool') + ' waits until they answer');
    }

    function sheetOpenOn(tabId) {
      const requestId = asksByTab[tabId];
      return !!(requestId && pendingAsks[requestId] && !pendingAsks[requestId].settled);
    }

    // ---- Cards ---------------------------------------------------------------

    let pendingPayment = null;
    let paymentGeneration = 0;
    chromeApi()?.storage?.onChanged?.addListener((changes, area) => {
      if (area !== 'local' || !changes[SETTING_PAYMENTS] || changes[SETTING_PAYMENTS].newValue === true) return;
      paymentGeneration++;
      if (pendingPayment) pendingPayment({ approved: false, reason: 'payments_disabled' });
      for (const entry of Object.values(pendingAsks)) {
        if (entry.purpose === 'card' && !entry.approval.dispatched) {
          settleAsk(entry, paymentsRevoked(), { phase: 'payments_off' });
        }
      }
    });

    // Answers come only from FSB's side panel (no tab, at ui/sidepanel.html).
    function fromSidePanel(sender) {
      const service = root.FsbVaultService;
      return !!(service && typeof service.pageOfSender === 'function'
        && service.pageOfSender(sender, extensionId()) === 'side_panel');
    }

    // The answers each kind of side-panel prompt takes, and what each means.
    const PANEL_ANSWERS = Object.freeze({
      approve: Object.freeze({
        paymentFillApproved: Object.freeze({ approved: true }),
        paymentFillDenied: Object.freeze({ approved: false, reason: 'user_declined' }),
      }),
      unlock: Object.freeze({
        paymentVaultUnlocked: Object.freeze({ unlocked: true }),
        paymentFillDenied: Object.freeze({ approved: false, reason: 'user_declined' }),
      }),
    });

    /**
     * Shows one prompt in the side panel (runtime message
     * 'paymentFillConfirmation', metadata only) and resolves its answer:
     * { approved: true }, { unlocked: true } or { approved: false, reason }.
     * mode 'approve' names the card and the site and takes
     * paymentFillApproved or paymentFillDenied; mode 'unlock' asks for the
     * vault PIN, which the side panel sends to the vault on its own port,
     * and takes paymentVaultUnlocked or paymentFillDenied; details.purpose
     * 'list' marks one asked only to list the cards. Each prompt
     * carries its own request id, which the answer must echo, and only one
     * prompt is open at a time: a new one settles the old as replaced, so
     * one click can never answer two. The side panel answers the request
     * with { shown: true } once the prompt is on screen; any other answer
     * (another page, or none) settles at once as sidepanel_unavailable
     * instead of waiting out the 2 minutes. details.sessionId names the
     * autopilot run the prompt belongs to, so the side panel can take it
     * away when that run ends.
     */
    function askSidePanel(mode, details) {
      if (pendingPayment) pendingPayment({ approved: false, reason: 'replaced' });
      const api = chromeApi();
      const answers = PANEL_ANSWERS[mode];
      const paymentMethodId = textOf(details.paymentMethodId);
      return new Promise((resolve) => {
        let settled = false;
        const requestId = randomToken(12);
        const timeoutId = setTimer(() => settle({ approved: false, reason: 'timeout' }), paymentTimeoutMs);
        function settle(value) {
          if (settled) return;
          settled = true;
          clearTimer(timeoutId);
          api.runtime.onMessage.removeListener(handler);
          if (pendingPayment === settle) pendingPayment = null;
          resolve(value);
        }
        function handler(request, sender, sendResponse) {
          if (!request || request.requestId !== requestId || textOf(request.paymentMethodId) !== paymentMethodId) return;
          if (typeof request.action !== 'string' || !Object.prototype.hasOwnProperty.call(answers, request.action)) return;
          if (!fromSidePanel(sender)) return;
          sendResponse({ received: true });
          settle(Object.assign({}, answers[request.action]));
        }
        pendingPayment = settle;
        api.runtime.onMessage.addListener(handler);
        const message = {
          action: 'paymentFillConfirmation',
          mode,
          requestId,
          paymentMethodId,
          merchantDomain: textOf(details.merchantDomain),
        };
        if (mode === 'unlock') {
          // 'list' when the PIN is asked only to list the cards, so the
          // side panel does not speak of filling one.
          message.purpose = details.purpose === 'list' ? 'list' : 'fill';
          message.pinLength = Number.isFinite(details.pinLength) ? details.pinLength : null;
          message.legacy = details.legacy === true;
          message.retryAfterMs = Number(details.retryAfterMs) > 0 ? Number(details.retryAfterMs) : 0;
        } else {
          message.cardBrand = details.cardBrand || 'unknown';
          message.last4 = details.last4 || '****';
          message.title = details.title || '';
          message.expiryMonth = details.expiryMonth || '';
          message.expiryYearLast2 = details.expiryYearLast2 || '';
        }
        if (typeof details.sessionId === 'string' && details.sessionId) message.sessionId = details.sessionId;
        let sent;
        try {
          sent = api.runtime.sendMessage(message);
        } catch (_error) {
          sent = Promise.reject(new Error('no listener'));
        }
        Promise.resolve(sent).then((reply) => {
          if (!reply || reply.shown !== true) settle({ approved: false, reason: 'sidepanel_unavailable' });
        }, () => settle({ approved: false, reason: 'sidepanel_unavailable' }));
      });
    }

    // With the side panel off (FsbPlatform.caps.builtInAI === false), a card
    // fill for an older MCP server (no vaultProtocol 2) is approved in the
    // Control Panel instead. Only its top-level page, in the tab FSB opened or
    // focused for this prompt, receives the prompt and may answer it, and Fill
    // card counts only CARD_ARM_MS after the prompt is shown.
    let panelPayment = null;
    function servePaymentApprovalPort(port) {
      const pending = panelPayment;
      const sender = port && port.sender;
      const service = root.FsbVaultService;
      const page = service && typeof service.pageOfSender === 'function'
        ? service.pageOfSender(sender, extensionId())
        : null;
      if (!pending || pending.port || pending.tabId == null || sender?.tab?.id !== pending.tabId
          || page !== 'vault_page') {
        port.disconnect();
        return;
      }
      pending.port = port;
      const armedAt = now() + CARD_ARM_MS;
      port.onDisconnect.addListener(() => pending.finish(false, 'closed'));
      port.onMessage.addListener((answer) => {
        if (answer?.requestId !== pending.requestId) return;
        if (answer.approved === false) pending.finish(false, 'user_declined');
        if (answer.approved === true && now() >= armedAt) pending.finish(true);
      });
      try {
        port.postMessage({ requestId: pending.requestId, armMs: CARD_ARM_MS, ...pending.display });
      } catch (_) { pending.finish(false, 'closed'); }
    }

    function askControlPanel(details) {
      if (panelPayment) panelPayment.finish(false, 'replaced');
      return new Promise((resolve) => {
        const pending = {
          requestId: randomToken(12), tabId: null, port: null,
          display: { title: details.title, brand: details.cardBrand, last4: details.last4, merchant: details.merchantDomain },
          finish(approved, reason) {
            if (panelPayment !== pending) return;
            panelPayment = null;
            clearTimer(timeout);
            if (pending.port) { try { pending.port.disconnect(); } catch (_) {} }
            resolve({ approved, reason });
          }
        };
        panelPayment = pending;
        const timeout = setTimer(() => pending.finish(false, 'timeout'), paymentTimeoutMs);
        root.FsbPlatform.openControlPanel().then((tab) => {
          if (panelPayment !== pending) return;
          pending.tabId = tab.id;
          // A newly created page connects on load. Wake an already open page.
          try {
            Promise.resolve(chromeApi().runtime.sendMessage({ action: 'fsbCardApprovalReady' })).catch(() => {});
          } catch (_) { /* the page connects when it loads */ }
        }).catch(() => pending.finish(false, 'control_panel_unavailable'));
      });
    }

    /**
     * Asks the side panel to approve a card fill (see askSidePanel), or the
     * Control Panel while the side panel is off (see askControlPanel).
     * Resolves { approved, reason }.
     */
    function requestPaymentConfirmation(details) {
      if (root.FsbPlatform?.caps?.builtInAI === false) return askControlPanel(details || {});
      return askSidePanel('approve', details || {});
    }

    /**
     * Asks the side panel for the vault PIN (see askSidePanel): { ok: true }
     * once the vault is open, else a failure. Nothing here sees the PIN;
     * the answer only says the vault opened, and the vault's own status
     * must agree. With no side panel to ask, whenLocked is the answer.
     */
    async function unlockInSidePanel(status, details, whenLocked) {
      const answer = await askSidePanel('unlock', {
        purpose: details.purpose,
        paymentMethodId: details.paymentMethodId,
        merchantDomain: details.merchantDomain,
        sessionId: details.sessionId,
        pinLength: status.pinLength,
        legacy: legacyPinWaiting(status),
        retryAfterMs: status.retryAfterMs,
      });
      if (answer.unlocked) {
        const after = await vaultCall('status');
        return after.ok && after.state === 'unlocked' ? { ok: true } : whenLocked;
      }
      if (answer.reason === 'payments_disabled') return paymentsRevoked();
      if (answer.reason === 'sidepanel_unavailable') return whenLocked;
      return notUnlocked(answer.reason);
    }

    /**
     * use_payment_method and autopilot's fill_payment_method: fills a card
     * from the vault into the tab's checkout once the user approved it.
     * itemId names the card; it may be left out only when the caller waits
     * for the sheet, whose card mode then lets the user choose one.
     * options: askUser and vaultProtocol (with both, FSB asks on the page,
     * see the file comment), client (the MCP client's name, for the pill);
     * otherwise FSB asks in its side panel, and for autopilot
     * unlockInSidePanel (a locked vault is unlocked there too) and
     * sessionId (the run the side-panel prompts belong to). hooks: status
     * (the on-page pill) and stillWanted, see the file comment.
     */
    async function fillCardInTab(tabId, itemId, send, options, hooks) {
      const approval = { generation: paymentGeneration, revision: null, dispatched: false };
      const given = options || {};
      const sessionId = typeof given.sessionId === 'string' ? given.sessionId : '';
      const cardId = typeof itemId === 'string' ? itemId : (itemId == null ? '' : String(itemId));
      if (!(await paymentsEnabled())) {
        // With no vault there is no card for the switch to keep back (see
        // listCards): turning it on would change nothing, so the answer is
        // that no cards are saved.
        const status = await vaultCall('status');
        if (status.ok && status.state === 'none') {
          const none = noCardsSaved();
          pill(hooks, failurePhase(none));
          return none;
        }
        pill(hooks, { phase: 'payments_off' });
        return paymentsOff();
      }
      const onPage = waitsForSheet(given);
      if (!cardId && !onPage) {
        return failure('invalid_request', 'Name the card to fill (paymentMethodId, from list_payment_methods); nothing was read from the FSB vault');
      }
      const site = await tabSite(tabId);
      if (site.error) return toFillFailure(site.error, 'Tab unavailable');
      if (site.origin.indexOf('https:') !== 0) {
        pill(hooks, { phase: 'card_needs_https' });
        return failure('card_requires_https',
          'Cards are filled only on https pages, and ' + site.label + ' is not https; nothing was read from the FSB vault',
          { merchantDomain: site.label });
      }
      pill(hooks, { phase: 'checking', site: site.label });
      const status = await vaultCall('status');
      if (!status.ok || status.state === 'unavailable') {
        const broken = failure('vault_unavailable', 'FSB could not open its vault');
        pill(hooks, failurePhase(broken));
        return broken;
      }
      if (approval.generation !== paymentGeneration) return paymentsRevoked(hooks);
      if (onPage) return askForCardOnPage(tabId, site, cardId, status, send, given, hooks, approval);

      if (status.state === 'locked' || status.state === 'blocked' || legacyPinWaiting(status)) {
        if (given.unlockInSidePanel !== true) {
          const locked = lockedFailure(site);
          pill(hooks, failurePhase(locked));
          return locked;
        }
        // A run that already stopped asks the user for nothing.
        if (!stillWanted(hooks)) {
          pill(hooks, { phase: 'exit' });
          return notUnlocked('cancelled');
        }
        const unlocked = await unlockInSidePanel(status, {
          paymentMethodId: cardId,
          merchantDomain: site.label,
          sessionId,
        }, lockedFailure(site));
        if (!unlocked.ok) {
          pill(hooks, failurePhase(unlocked));
          return unlocked;
        }
        if (!stillWanted(hooks)) return notUnlocked('cancelled');
        // The user may have taken a while over the PIN.
        if (!(await sameOrigin(tabId, site.origin))) {
          const moved = failure('merchant_changed',
            'The tab moved to another site while FSB asked for the vault PIN; nothing was read from the FSB vault');
          pill(hooks, failurePhase(moved));
          return moved;
        }
        pill(hooks, { phase: 'checking', site: site.label });
      } else if (status.state !== 'unlocked') {
        const none = noVaultCards(status);
        pill(hooks, failurePhase(none));
        return none;
      }

      const described = await cardsForApproval(cardId, approval);
      if (!described.ok) {
        pill(hooks, failurePhase(described));
        return described;
      }
      const card = described.cards[0];
      if (!stillWanted(hooks)) {
        pill(hooks, { phase: 'exit' });
        return notApproved('cancelled');
      }
      const confirm = await requestPaymentConfirmation({
        paymentMethodId: cardId,
        cardBrand: card.cardBrand,
        last4: card.last4,
        title: card.title,
        expiryMonth: card.expiryMonth,
        expiryYearLast2: card.expiryYearLast2,
        merchantDomain: site.label,
        sessionId,
      });
      if (approval.generation !== paymentGeneration) return paymentsRevoked(hooks);
      if (!confirm.approved || !stillWanted(hooks)) {
        pill(hooks, { phase: 'exit' });
        return notApproved(confirm.approved ? 'cancelled' : confirm.reason);
      }
      return fillApprovedCard(tabId, site, card, approval, send, hooks);
    }

    async function cardsForApproval(cardId, approval) {
      const result = cardId
        ? await vaultCall('describeCard', cardId)
        : await vaultCall('listCards', { forApproval: true });
      if (approval.generation !== paymentGeneration) return paymentsRevoked();
      if (!result.ok || (cardId && !result.card)) return toFillFailure(result, 'FSB could not find the requested card');
      approval.revision = result.revision;
      const cards = cardId ? [result.card] : result.cards || [];
      return { ok: true, cards: cards.map(cardMeta).filter(card => card.id) };
    }

    /**
     * The card ask on the page (the sheet's card mode), for a caller that
     * waits for it. A locked vault asks for its PIN in the same step; an
     * open one shows the card at once, or the cards to choose from when no
     * card was named. Nothing that can be answered at once opens a sheet:
     * an unknown card, or a vault with no cards in it.
     */
    async function askForCardOnPage(tabId, site, cardId, status, send, given, hooks, approval) {
      const settings = {
        purpose: 'card',
        approval,
        mode: 'card',
        itemId: cardId || undefined,
        client: typeof given.client === 'string' ? given.client : '',
      };
      if (status.state === 'locked' || status.state === 'blocked' || legacyPinWaiting(status)) {
        return askInTab(tabId, site, send, hooks, Object.assign(settings, {
          cardLocked: true,
          legacy: legacyPinWaiting(status),
          pinLength: status.pinLength,
          retryAfterMs: status.retryAfterMs,
        }));
      }
      if (status.state !== 'unlocked') {
        const none = noVaultCards(status);
        pill(hooks, failurePhase(none));
        return none;
      }
      const result = await cardsForApproval(cardId, approval);
      if (!result.ok || !result.cards.length) {
        const failed = result.ok ? noVaultCards(status) : result;
        pill(hooks, failurePhase(failed));
        return failed;
      }
      return askInTab(tabId, site, send, hooks, Object.assign(settings, { cardLocked: false, cards: result.cards }));
    }

    // Fills an approved card into the tab. The fill was approved for this
    // origin: it is checked before the card is read and again after.
    // cancelled(), when given, says the ask the approval came from has
    // ended meanwhile (replaced, or out of time): nothing more is read or
    // filled, the pill is left alone, and null resolves.
    async function fillApprovedCard(tabId, site, card, approval, send, hooks, cancelled) {
      const ended = () => typeof cancelled === 'function' && cancelled() === true;
      const who = [card.title, card.last4].filter(Boolean).join(' · ');
      pill(hooks, { phase: 'filling_card', who });
      const merchantChanged = failure('merchant_changed', 'The page changed after approval; the card was not filled');
      const onSiteBefore = await sameOrigin(tabId, site.origin);
      if (ended()) return null;
      if (!onSiteBefore) {
        pill(hooks, failurePhase(merchantChanged));
        return merchantChanged;
      }
      const enabledBeforeRead = await paymentsEnabled();
      if (ended()) return null;
      if (!enabledBeforeRead || approval.generation !== paymentGeneration) return paymentsRevoked(hooks);
      let parts = [];
      const registry = opts.secretRegistry || root.fsbSecretRegistry;
      if (typeof registry?.note === 'function') {
        try {
          const scan = await send(tabId, {
            action: 'executeAction', tool: 'scanPaymentNumber', params: { expectedOrigin: site.origin },
          });
          if (scan?.success === true && Array.isArray(scan.parts) && scan.parts.length >= 2 && scan.parts.length <= 6
              && scan.parts.every((length) => Number.isInteger(length) && length >= 3 && length <= 8)) parts = scan.parts;
        } catch (_error) { /* an unreadable layout can still have a single card-number field */ }
        if (ended()) return null;
        if (approval.generation !== paymentGeneration) return paymentsRevoked(hooks);
      }
      const resolved = await vaultCall('resolveCard', card.id, approval.revision);
      if (ended()) return null;
      if (!resolved.ok || !resolved.details || !resolved.card) {
        const unread = toFillFailure(resolved, 'FSB could not read the card from its vault');
        pill(hooks, failurePhase(unread));
        return unread;
      }
      const onSiteAfter = await sameOrigin(tabId, site.origin);
      if (ended()) return null;
      if (!onSiteAfter) {
        pill(hooks, failurePhase(merchantChanged));
        return merchantChanged;
      }
      const details = resolved.details;
      const billing = details.billingAddress || {};
      const enabledBeforeFill = await paymentsEnabled();
      if (ended()) return null;
      if (!enabledBeforeFill || approval.generation !== paymentGeneration) return paymentsRevoked(hooks);
      if (!stillWanted(hooks)) return notApproved('cancelled');
      approval.dispatched = true;
      const secrets = [details.cardNumber, details.cvv, details.pin];
      if (parts.length && parts.reduce((sum, length) => sum + length, 0) === details.cardNumber?.length) {
        let offset = 0;
        for (const length of parts) {
          secrets.push(details.cardNumber.slice(offset, offset + length));
          offset += length;
        }
      } else {
        parts = [];
      }
      noteSecrets(tabId, secrets, site.origin);
      let reply;
      try {
        reply = await send(tabId, {
          action: 'executeAction',
          tool: 'fillPaymentFields',
          params: {
            expectedOrigin: site.origin,
            cardNumber: details.cardNumber || '',
            ...(parts.length ? { cardNumberParts: parts } : {}),
            expiryMonth: details.expiryMonth || '',
            expiryYear: details.expiryYear || '',
            cvv: details.cvv || '',
            cardholderName: details.cardholderName || '',
            // fillPaymentFields reads billing from this nested shape.
            billingAddress: (billing.line1 || billing.city || billing.postalCode || billing.country) ? {
              line1: billing.line1 || '',
              line2: billing.line2 || '',
              city: billing.city || '',
              region: billing.region || '',
              postalCode: billing.postalCode || '',
              country: billing.country || '',
            } : null,
          },
        });
      } catch (error) {
        if (ended()) return null;
        pill(hooks, { phase: 'exit' });
        return failure('fill_failed', 'The checkout could not be filled: ' + ((error && error.message) || 'no answer'));
      }
      // The ask ended while the page was being filled: the fill cannot be
      // taken back, but its caller already has its answer.
      if (ended()) return null;
      const ok = !!reply && reply.success !== false;
      const out = {
        success: ok,
        paymentMethodId: resolved.card.id,
        title: resolved.card.title,
        cardBrand: resolved.card.cardBrand,
        last4: resolved.card.last4,
        merchantDomain: site.label,
        filled: filledFields(reply),
        totalFieldsDetected: (reply && Number(reply.totalFieldsDetected)) || 0,
      };
      if (Array.isArray(reply?.unfilled)) out.unfilled = filledFields({ filled: reply.unfilled });
      if (!ok) {
        out.errorCode = (reply && typeof reply.errorCode === 'string' && reply.errorCode) || 'fill_failed';
        out.error = (reply && typeof reply.error === 'string' && reply.error) || 'Payment fill failed';
      }
      pill(hooks, ok ? { phase: 'card_filled', who, chips: out.filled } : failurePhase(out));
      return out;
    }

    return Object.freeze({
      listLogins,
      listCards,
      fillLoginInTab,
      fillCardInTab,
      requestPaymentConfirmation,
      serveSheetPort,
      servePaymentApprovalPort,
      sheetGuard,
      sheetOpenOn,
      paymentsEnabled,
    });
  }

  const api = Object.freeze({
    SHEET_PAGE,
    SHEET_PORT,
    STEP_TIMEOUT_MS,
    ASK_LIFETIME_MS,
    BUSY_GRACE_MS,
    NEW_PIN_LENGTH,
    VAULT_PROTOCOL,
    createVaultFill,
  });

  root.FsbVaultFill = api;
  root.fsbVaultFill = createVaultFill();
})(typeof globalThis !== 'undefined' ? globalThis : self);
