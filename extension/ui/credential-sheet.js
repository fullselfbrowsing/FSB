// The FSB vault sheet, inside the FSB status pill on a web page.
//
// This page runs as an extension frame, so keys typed here never reach the
// page's scripts. It learns its request from the pill's content script (a
// postMessage "hello" carrying the request id and nonce), then talks only to
// the service worker over the fsb-credential-sheet port
// (extension/vault/vault-fill.js). It has five modes, which the worker
// picks:
//   unlock  one masked PIN field; the PIN is sent once it is complete (or on
//           Unlock), and the field is cleared right away;
//   choose  which of several saved logins to sign in with, by title, user
//           name and group. None is chosen for the user, and Sign in takes
//           clicks only after CARD_ARM_MS, as Fill card does;
//   type    a login typed here, sent once on Sign in, with "Save to FSB
//           vault". When the worker read the sign-in page first, it sends
//           the fields the page asks for (a PIN, a customer number, a
//           memorable word, an answer, a date of birth, a postcode), and
//           for a saved login only the ones it lacks ("Add to this login").
//           The only page text shown is an answer's question, quoted under
//           "Asked by this site";
//   create  after a typed login was filled, when there is no vault yet: a
//           new 6-digit PIN, typed twice, then Save or Not now;
//   card    a card fill waiting for approval: the merchant, then the card
//           (brand, title, last 4 and expiry), or a list to choose one
//           from when the agent named none, or a line saying no cards are
//           saved. A locked vault's PIN field comes first, in the same
//           step. Fill card takes clicks only CARD_ARM_MS after the card is
//           on screen, and again after the sheet was covered or paused.
// What the user types is sent once and the fields are cleared at once.
//
// Every button that acts stays disabled while the sheet is covered by
// something on the page (IntersectionObserver v2 visibility), and typing
// pauses when the page takes focus.
(function () {
  'use strict';

  var PORT_NAME = 'fsb-credential-sheet';
  var CARD_ARM_MS = 700;
  // Brand names and the short marks drawn for them.
  var BRAND_NAMES = { visa: 'Visa', mastercard: 'Mastercard', amex: 'AmEx', discover: 'Discover', diners: 'Diners', jcb: 'JCB' };
  var BRAND_MARKS = { visa: 'VISA', mastercard: 'MC', amex: 'AMEX', discover: 'DISC', diners: 'DC', jcb: 'JCB' };
  var $ = function (id) { return document.getElementById(id); };
  var els = {
    sheet: $('sheet'),
    modes: { unlock: $('modeUnlock'), choose: $('modeChoose'), type: $('modeType'), create: $('modeCreate'), card: $('modeCard') },
    sites: [$('siteUnlock'), $('siteChoose'), $('siteType'), $('siteCreate'), $('siteCard')],
    siteRows: [$('siteUnlockRow'), $('siteChooseRow'), $('siteTypeRow'), $('siteCreateRow'), $('siteCardRow')],
    boxes: [$('userBox'), $('pwBox')],
    unlockPin: $('unlockPin'),
    unlockOldPin: $('unlockOldPin'),
    unlockError: $('unlockError'),
    unlockErrorText: $('unlockErrorText'),
    cancelUnlock: $('cancelUnlock'),
    unlockBtn: $('unlockBtn'),
    typeInstead: $('typeInstead'),
    forgotPin: $('forgotPin'),
    loginList: $('loginList'),
    cancelChoose: $('cancelChoose'),
    chooseGo: $('chooseGo'),
    typeInsteadChoose: $('typeInsteadChoose'),
    user: $('user'),
    pw: $('pw'),
    eye: $('eye'),
    saveRow: $('saveRow'),
    saveLabel: $('saveLabel'),
    saveToggle: $('saveToggle'),
    typeFields: $('typeFields'),
    typeSaved: $('typeSaved'),
    lockedNoSave: $('lockedNoSave'),
    cancelType: $('cancelType'),
    signIn: $('signIn'),
    unlockInstead: $('unlockInstead'),
    newPin: $('newPin'),
    repeatPin: $('repeatPin'),
    createError: $('createError'),
    notNow: $('notNow'),
    savePin: $('savePin'),
    cardPinStep: $('cardPinStep'),
    cardPinNote: $('cardPinNote'),
    cardOldPin: $('cardOldPin'),
    cardPin: $('cardPin'),
    cardOne: $('cardOne'),
    cardOneBrand: $('cardOneBrand'),
    cardOneTitle: $('cardOneTitle'),
    cardOneLine: $('cardOneLine'),
    cardPick: $('cardPick'),
    cardList: $('cardList'),
    cardNone: $('cardNone'),
    cardError: $('cardError'),
    cardErrorText: $('cardErrorText'),
    declineCard: $('declineCard'),
    cardGo: $('cardGo'),
    cardLinks: $('cardLinks'),
    forgotPinCard: $('forgotPinCard'),
    covered: $('covered'),
    pause: $('pause')
  };
  // The PIN digit boxes (pin-input.js), built once in their holders; a
  // new length redraws a row. A full unlock or card PIN is sent at once;
  // a full new PIN moves on to Confirm PIN, and a full Confirm PIN saves.
  var pins = {};

  var state = {
    port: null,
    connecting: false,
    ready: false,
    busy: false,
    mode: '',
    canSave: false,
    save: true,
    locked: false,
    canType: false,
    pinLength: 6,
    newPinLength: 6,
    blockedUntil: 0,
    countdown: null,
    covered: false,
    paused: false,
    typing: false,
    cardLocked: false,
    cards: [],
    chosen: '',
    armed: false,
    armTimer: null,
    // The page's own fields for the type step, or null for a user name
    // and password; extra holds the inputs built for them.
    fields: null,
    extra: []
  };

  // What each field the page asks for is called here. A site's PIN is never
  // just "PIN", so it cannot be taken for the FSB vault's.
  var FIELD_LABELS = {
    pin: ['entry_vault_sheet_field_pin', 'PIN for this site'],
    identifier: ['entry_vault_sheet_field_identifier', 'Customer or account number'],
    memorable: ['entry_vault_sheet_field_memorable', 'Memorable word'],
    answer: ['entry_vault_sheet_field_answer', 'Answer'],
    birthdate: ['entry_vault_sheet_field_birthdate', 'Date of birth'],
    postcode: ['entry_vault_sheet_field_postcode', 'Postcode']
  };
  var EYE_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2.5 12s3.5-6.5 9.5-6.5S21.5 12 21.5 12s-3.5 6.5-9.5 6.5S2.5 12 2.5 12z"></path><circle cx="12" cy="12" r="2.8"></circle></svg>';

  function locale() {
    return globalThis.fsbUiLocale || null;
  }

  function t(key, english, subs) {
    var api = locale();
    if (api && typeof api.text === 'function') return api.text(key, english, subs);
    if (!subs) return english;
    return english.replace(/\$([A-Za-z0-9_]+)\$/g, function (all, name) {
      var value = subs[name] != null ? subs[name] : subs[name.toLowerCase()];
      return value == null ? all : String(value);
    });
  }

  // Text that follows a language change: the locale module re-renders a
  // node filled this way.
  function show(node, key, english, subs) {
    var api = locale();
    if (api && typeof api.fill === 'function') api.fill(node, key, english, subs);
    else node.textContent = t(key, english, subs);
  }

  // A static label whose key changes (Unlock, then Unlocking...).
  function label(node, key, english) {
    node.setAttribute('data-i18n', key);
    node.textContent = t(key, english);
  }

  function reportSize() {
    var height = Math.ceil(els.sheet.getBoundingClientRect().height);
    if (window.parent && window.parent !== window) {
      window.parent.postMessage({ fsbCredentialSheet: 'size', height: height }, '*');
    }
  }

  function blocked() {
    return state.blockedUntil > Date.now();
  }

  // Sign in waits for every field shown.
  function typedEnough() {
    if (!state.fields) return els.user.value.length > 0 && els.pw.value.length > 0;
    var ok = true;
    if (!els.boxes[0].hidden) ok = ok && els.user.value.trim().length > 0;
    if (!els.boxes[1].hidden) ok = ok && els.pw.value.length > 0;
    state.extra.forEach(function (item) {
      var value = item.input.value.trim();
      ok = ok && value.length > 0 && (!item.exactLength || value.length === item.exactLength);
    });
    return ok;
  }

  function refresh() {
    var idle = state.ready && !state.busy && !state.covered && !state.paused;
    var typed = typedEnough();
    var pinDone = pins.unlock.getValue().length === state.pinLength;
    var newDone = pins.next.getValue().length === state.newPinLength && pins.repeat.getValue().length === state.newPinLength;
    var cardReady = state.cardLocked
      ? pins.card.getValue().length === state.pinLength && !blocked()
      : state.armed && !!state.chosen;
    els.unlockBtn.disabled = !idle || !pinDone || blocked();
    pins.unlock.setDisabled(!state.ready || state.busy || blocked());
    pins.card.setDisabled(!state.ready || state.busy || blocked());
    els.cardGo.disabled = !idle || !cardReady;
    els.chooseGo.disabled = !idle || !state.armed || !state.chosen;
    els.signIn.disabled = !idle || !typed;
    els.savePin.disabled = !idle || !newDone;
    [els.cancelUnlock, els.cancelChoose, els.cancelType, els.notNow, els.typeInstead, els.typeInsteadChoose, els.unlockInstead, els.declineCard].forEach(function (button) {
      button.disabled = !state.ready || state.busy;
    });
    pins.next.setDisabled(!state.ready || state.busy);
    pins.repeat.setDisabled(!state.ready || state.busy);
    els.covered.hidden = !state.covered;
    els.pause.hidden = !state.paused;
    els.boxes.concat(state.extra.map(function (item) { return item.box; })).forEach(function (box) {
      var input = box.querySelector('input');
      box.classList.toggle('focus', !state.paused && !!input && document.activeElement === input);
    });
    // A chosen card row takes the field tint; keyboard focus on its radio
    // draws a ring of its own (credential-sheet.css), so the two stay
    // apart once focus moves on to Decline or Fill card.
    pickOptions().forEach(function (input) {
      input.disabled = !state.ready || state.busy;
      var row = input.closest('label');
      if (row) row.classList.toggle('chosen', !state.paused && input.checked);
    });
    els.saveToggle.classList.toggle('on', state.save);
    els.saveToggle.setAttribute('aria-pressed', state.save ? 'true' : 'false');
    reportSize();
  }

  function send(message) {
    if (!state.port) return false;
    try {
      state.port.postMessage(message);
      return true;
    } catch (_e) {
      return false;
    }
  }

  function clearSecrets() {
    pins.unlock.clear();
    pins.card.clear();
    els.user.value = '';
    els.pw.value = '';
    state.extra.forEach(function (item) { item.input.value = ''; });
    pins.next.clear();
    pins.repeat.clear();
  }

  function showSite(site) {
    var text = typeof site === 'string' ? site : '';
    var insecure = text.indexOf('http:') === 0;
    els.sites.forEach(function (node) { node.textContent = text; });
    els.siteRows.forEach(function (row) { row.classList.toggle('bad', insecure); });
  }

  // Where the keyboard starts. In the card step that is Decline (or the
  // PIN boxes while the vault is locked), so Enter never fills a card.
  function typeInputs() {
    var list = [];
    if (!els.boxes[0].hidden) list.push(els.user);
    if (!els.boxes[1].hidden) list.push(els.pw);
    return list.concat(state.extra.map(function (item) { return item.input; }));
  }

  function focusFirst() {
    var target = els.user;
    if (state.mode === 'type') {
      var inputs = typeInputs();
      target = inputs.filter(function (input) { return !input.value; })[0] || inputs[0] || els.user;
    }
    if (state.mode === 'unlock') target = pins.unlock;
    else if (state.mode === 'create') target = pins.next;
    else if (state.mode === 'card') target = state.cardLocked ? pins.card : els.declineCard;
    else if (state.mode === 'choose') target = pickOptions()[0] || els.cancelChoose;
    try { target.focus(); } catch (_e) { /* focus needs a click on some pages */ }
  }

  // ---- choosing: a login, or a card ----
  function pickOptions() {
    var list = state.mode === 'choose' ? els.loginList : els.cardList;
    return Array.prototype.slice.call(list.querySelectorAll('input'));
  }

  function stopArm() {
    if (state.armTimer) clearTimeout(state.armTimer);
    state.armTimer = null;
    state.armed = false;
  }

  // Fill card, and Sign in under a list of logins, wait CARD_ARM_MS before
  // they take a click, so a click meant for the page underneath cannot land
  // on them as they appear.
  function arm() {
    stopArm();
    if (state.mode !== 'choose' && (state.mode !== 'card' || state.cardLocked || !state.cards.length)) return;
    state.armTimer = setTimeout(function () {
      state.armTimer = null;
      state.armed = true;
      refresh();
    }, CARD_ARM_MS);
  }

  function cardTitle(card) {
    return card.title || BRAND_NAMES[card.cardBrand] || '';
  }

  // The brand mark is drawn for the eye only (aria-hidden). A card shown
  // under a title of its own would then be read with no brand, so its
  // line starts with the brand's name for screen readers alone.
  function addBrandForReaders(line, card) {
    var name = card.title ? BRAND_NAMES[card.cardBrand] : '';
    if (!name) return;
    var hidden = document.createElement('span');
    hidden.className = 'cx-sr';
    hidden.textContent = name + ' ';
    line.insertBefore(hidden, line.firstChild);
  }

  // "•••• 4242 · 08/28": the last 4 and the expiry, never more.
  function cardLine(card) {
    var line = '\u2022\u2022\u2022\u2022 ' + (card.last4 || '****');
    if (card.expiryMonth && card.expiryYearLast2) line += ' \u00b7 ' + card.expiryMonth + '/' + card.expiryYearLast2;
    return line;
  }

  // The title the user gave the card, else its brand, else "Card". A
  // title is the user's own text, so a language change must not replace it
  // with the catalog line this node may have shown for the card before.
  function showCardTitle(node, card) {
    var title = cardTitle(card);
    if (title) {
      ['data-i18n-live', 'data-i18n-en', 'data-i18n-subs', 'data-i18n-shown'].forEach(function (name) { node.removeAttribute(name); });
      node.textContent = title;
    } else {
      show(node, 'panel_be3702e3f1', 'Card');
    }
  }

  // One row of a list to pick from: { row, input }.
  function pickRow(name, id) {
    var row = document.createElement('label');
    row.className = 'cx-in cx-card cx-pick';
    var input = document.createElement('input');
    input.type = 'radio';
    input.name = name;
    input.value = id;
    input.checked = id === state.chosen;
    input.addEventListener('change', function () {
      if (!input.checked) return;
      state.chosen = id;
      refresh();
    });
    input.addEventListener('focus', refresh);
    input.addEventListener('blur', refresh);
    row.appendChild(input);
    return row;
  }

  // A login by the title the user gave it, then its user name and group. With
  // no title the user name is the title.
  function loginRow(login) {
    var row = pickRow('login', login.id);
    var text = document.createElement('span');
    text.className = 'cx-card-t';
    text.setAttribute('translate', 'no');
    var title = document.createElement('b');
    title.textContent = login.title || login.username || login.group;
    text.appendChild(title);
    var under = [login.title ? login.username : '', login.title || login.username ? login.group : ''].filter(Boolean).join(' \u00b7 ');
    if (under) {
      var line = document.createElement('span');
      line.textContent = under;
      text.appendChild(line);
    }
    row.appendChild(text);
    return row;
  }

  // The saved logins to pick from, as metadata the sheet can show.
  function showChooseStep(message) {
    stopArm();
    state.chosen = '';
    state.typing = false;
    els.loginList.textContent = '';
    (Array.isArray(message.logins) ? message.logins : []).forEach(function (login) {
      if (!login || typeof login.id !== 'string' || !login.id) return;
      var text = function (value) { return typeof value === 'string' ? value : ''; };
      els.loginList.appendChild(loginRow({ id: login.id, title: text(login.title), username: text(login.username), group: text(login.group) }));
    });
    arm();
  }

  function cardRow(card) {
    var row = pickRow('card', card.id);
    var mark = document.createElement('span');
    mark.className = 'cx-brand';
    mark.setAttribute('translate', 'no');
    mark.setAttribute('aria-hidden', 'true');
    mark.textContent = BRAND_MARKS[card.cardBrand] || '';
    mark.hidden = !mark.textContent;
    var text = document.createElement('span');
    text.className = 'cx-card-t';
    var title = document.createElement('b');
    title.setAttribute('translate', 'no');
    showCardTitle(title, card);
    var line = document.createElement('span');
    line.setAttribute('translate', 'no');
    line.textContent = cardLine(card);
    addBrandForReaders(line, card);
    text.appendChild(title);
    text.appendChild(line);
    row.appendChild(mark);
    row.appendChild(text);
    return row;
  }

  // The cards the worker sent, as metadata the sheet can show.
  function readCards(list) {
    return (Array.isArray(list) ? list : []).filter(function (card) {
      return card && typeof card.id === 'string' && card.id;
    }).map(function (card) {
      var text = function (value) { return typeof value === 'string' ? value : ''; };
      return {
        id: card.id,
        title: text(card.title),
        cardBrand: text(card.cardBrand),
        last4: text(card.last4),
        expiryMonth: text(card.expiryMonth),
        expiryYearLast2: text(card.expiryYearLast2)
      };
    });
  }

  // The card step: the PIN while the vault is locked; then the card, the
  // cards to choose from, or the line saying none are saved.
  function showCardStep(message) {
    stopArm();
    state.cardLocked = message.locked === true;
    state.cards = state.cardLocked ? [] : readCards(message.cards);
    var pick = message.pick === true && state.cards.length > 0;
    // With several cards nothing is chosen for the user; one is.
    state.chosen = !state.cardLocked && state.cards.length === 1 ? state.cards[0].id : '';
    els.cardPinStep.hidden = !state.cardLocked;
    els.cardLinks.hidden = !state.cardLocked;
    els.cardOne.hidden = state.cardLocked || pick || state.cards.length === 0;
    els.cardPick.hidden = state.cardLocked || !pick;
    els.cardNone.hidden = state.cardLocked || state.cards.length > 0;
    els.cardGo.hidden = !state.cardLocked && state.cards.length === 0;
    els.cardList.textContent = '';
    if (state.cardLocked) {
      var length = Number(message.pinLength);
      state.pinLength = length >= 4 && length <= 8 ? length : 6;
      pins.card.setDigitCount(state.pinLength);
      els.cardOldPin.hidden = message.legacy !== true;
      els.cardPinNote.hidden = message.legacy === true;
      label(els.cardGo, 'entry_unlock', 'Unlock');
      label(els.declineCard, 'copy_a2d285b352', 'Decline');
      if (Number(message.retryAfterMs) > 0) startCountdown(message.retryAfterMs);
      return;
    }
    // Nothing is typed in this part of the step, so the page taking focus
    // does not pause it; the cover check still guards Fill card.
    state.typing = false;
    label(els.cardGo, 'copy_99fd8ff2d5', 'Fill card');
    // With no card to fill, the step only closes.
    if (state.cards.length === 0) label(els.declineCard, 'panel_7d9eb7acb1', 'Close');
    else label(els.declineCard, 'copy_a2d285b352', 'Decline');
    if (pick) {
      state.cards.forEach(function (card) { els.cardList.appendChild(cardRow(card)); });
    } else if (state.cards.length === 1) {
      var card = state.cards[0];
      els.cardOneBrand.textContent = BRAND_MARKS[card.cardBrand] || '';
      // A brand FSB has no mark for shows none, not an empty box.
      els.cardOneBrand.hidden = !els.cardOneBrand.textContent;
      showCardTitle(els.cardOneTitle, card);
      els.cardOneLine.textContent = cardLine(card);
      addBrandForReaders(els.cardOneLine, card);
    }
    arm();
  }

  function stopCountdown() {
    if (state.countdown) clearInterval(state.countdown);
    state.countdown = null;
  }

  // The PIN's error line in the step on screen: the card step has its own.
  function errorLine() {
    return state.mode === 'card'
      ? { box: els.cardError, text: els.cardErrorText }
      : { box: els.unlockError, text: els.unlockErrorText };
  }

  // The error line is an alert, read out as it changes; aria-live="off"
  // keeps a change quiet (the seconds of a pause, after the first). An
  // explicit aria-live wins over the one role="alert" implies.
  function setAnnounced(announced) {
    var line = errorLine();
    if (announced) line.box.removeAttribute('aria-live');
    else line.box.setAttribute('aria-live', 'off');
  }

  function hideUnlockError() {
    [{ box: els.unlockError, text: els.unlockErrorText }, { box: els.cardError, text: els.cardErrorText }].forEach(function (line) {
      line.box.hidden = true;
      line.text.textContent = '';
      line.box.removeAttribute('aria-live');
    });
  }

  function showUnlockError(key, english, subs, quiet) {
    var line = errorLine();
    setAnnounced(quiet !== true);
    show(line.text, key, english, subs);
    line.box.hidden = false;
  }

  // Too many wrong PINs: the field waits, with the seconds left. The pause
  // is read out once; the seconds then change on screen only.
  function startCountdown(retryAfterMs) {
    stopCountdown();
    state.blockedUntil = Date.now() + Math.max(0, Number(retryAfterMs) || 0);
    var first = true;
    var tick = function () {
      var left = Math.ceil((state.blockedUntil - Date.now()) / 1000);
      if (left <= 0) {
        stopCountdown();
        state.blockedUntil = 0;
        hideUnlockError();
        refresh();
        focusFirst();
        return;
      }
      showUnlockError('panel_498e96639e', 'Too many tries · wait $SECONDS$ s', { seconds: String(left) }, !first);
      first = false;
      refresh();
    };
    tick();
    if (state.blockedUntil > Date.now()) state.countdown = setInterval(tick, 1000);
  }

  // Shows a mode the worker chose (init or mode messages).
  function enter(message) {
    var mode = message.mode;
    if (!els.modes[mode]) return;
    state.mode = mode;
    state.busy = false;
    stopCountdown();
    state.blockedUntil = 0;
    hideUnlockError();
    els.createError.hidden = true;
    clearSecrets();
    label(els.unlockBtn, 'entry_unlock', 'Unlock');
    Object.keys(els.modes).forEach(function (name) { els.modes[name].hidden = name !== mode; });
    if (typeof message.site === 'string') showSite(message.site);
    if (mode === 'unlock') {
      var length = Number(message.pinLength);
      state.pinLength = length >= 4 && length <= 8 ? length : 6;
      pins.unlock.setDigitCount(state.pinLength);
      els.unlockOldPin.hidden = message.legacy !== true;
      state.canType = message.canType === true;
      els.typeInstead.hidden = !state.canType;
      if (Number(message.retryAfterMs) > 0) startCountdown(message.retryAfterMs);
    } else if (mode === 'type') {
      state.canSave = message.canSave === true;
      state.save = state.canSave;
      state.locked = message.locked === true;
      buildTypeFields(message.fields);
      // Completing a saved login: the vault fills the rest, and the switch
      // adds what is typed here to that login.
      var completing = !!state.fields && !!message.login && typeof message.login === 'object';
      els.typeSaved.hidden = !completing;
      show(els.saveLabel, completing ? 'entry_vault_sheet_add_to_login' : 'copy_9fee619d39',
        completing ? 'Add to this login' : 'Save to FSB vault');
      els.saveToggle.setAttribute('aria-label', completing
        ? t('entry_vault_sheet_add_to_login', 'Add to this login')
        : t('copy_9fee619d39', 'Save to FSB vault'));
      els.saveRow.hidden = !state.canSave;
      els.lockedNoSave.hidden = !state.locked;
      els.unlockInstead.hidden = !state.locked;
    } else if (mode === 'create') {
      var newLength = Number(message.pinLength);
      state.newPinLength = newLength >= 6 && newLength <= 8 ? newLength : 6;
      pins.next.setDigitCount(state.newPinLength);
      pins.repeat.setDigitCount(state.newPinLength);
    } else if (mode === 'card') {
      showCardStep(message);
    } else if (mode === 'choose') {
      showChooseStep(message);
    }
    if (mode !== 'card' && mode !== 'choose') stopArm();
    els.sheet.hidden = false;
    refresh();
    focusFirst();
  }

  // The fields the worker sends: { key, role, secret, numeric, maxLength,
  // question, label }, roles it knows only.
  function readFields(list) {
    if (!Array.isArray(list)) return null;
    return list.filter(function (field) {
      return field && typeof field.key === 'string' && /^f\d{1,2}$/.test(field.key)
        && (field.role === 'username' || field.role === 'password' || Object.prototype.hasOwnProperty.call(FIELD_LABELS, field.role));
    }).slice(0, 12);
  }

  function eyeButton(input) {
    var button = document.createElement('button');
    button.className = 'cx-eye';
    button.type = 'button';
    button.setAttribute('aria-label', t('entry_vault_sheet_show_typed', 'Show what you typed'));
    button.innerHTML = EYE_SVG;
    button.addEventListener('click', function () {
      var reveal = input.type === 'password';
      input.type = reveal ? 'text' : 'password';
      button.classList.toggle('on', reveal);
      button.setAttribute('aria-label', reveal
        ? t('entry_vault_sheet_hide_typed', 'Hide what you typed')
        : t('entry_vault_sheet_show_typed', 'Show what you typed'));
      input.focus();
    });
    return button;
  }

  // Builds the type step's inputs for the page's fields; without them,
  // the user name and password boxes as before.
  function buildTypeFields(list) {
    state.fields = readFields(list);
    state.extra = [];
    while (els.typeFields.firstChild) els.typeFields.removeChild(els.typeFields.firstChild);
    var has = function (role) { return !!state.fields && state.fields.some(function (field) { return field.role === role; }); };
    els.boxes[0].hidden = !!state.fields && !has('username');
    els.boxes[1].hidden = !!state.fields && !has('password');
    els.typeFields.hidden = true;
    if (!state.fields) return;
    state.fields.forEach(function (field) {
      if (field.role === 'username' || field.role === 'password') return;
      var names = FIELD_LABELS[field.role];
      var id = 'typeField-' + field.key;
      var wrap = document.createElement('div');
      wrap.className = 'cx-field';
      var name = document.createElement('label');
      name.className = 'cx-label';
      name.setAttribute('for', id);
      show(name, names[0], names[1]);
      wrap.appendChild(name);
      var siteText = field.role === 'answer' ? field.question : field.role === 'identifier' ? field.label : '';
      if (typeof siteText === 'string' && siteText) {
        // The page's own words, quoted and set apart: never a label.
        var asked = document.createElement('p');
        asked.className = 'cx-dim';
        asked.id = id + '-prompt';
        var lead = document.createElement('span');
        show(lead, 'entry_vault_sheet_asked', 'Asked by this site:');
        var quote = document.createElement('q');
        quote.setAttribute('dir', 'auto');
        quote.setAttribute('translate', 'no');
        quote.textContent = siteText.slice(0, 120);
        asked.appendChild(lead);
        asked.appendChild(document.createTextNode(' '));
        asked.appendChild(quote);
        wrap.appendChild(asked);
      }
      var box = document.createElement('div');
      box.className = 'cx-in';
      var input = document.createElement('input');
      input.id = id;
      if (siteText) input.setAttribute('aria-describedby', id + '-prompt');
      input.type = field.secret === true ? 'password' : field.role === 'birthdate' ? 'date' : 'text';
      input.setAttribute('autocomplete', 'off');
      input.setAttribute('autocapitalize', 'off');
      input.setAttribute('spellcheck', 'false');
      var max = Number(field.maxLength);
      var limit = max >= 1 && max <= 2048 ? max : 2048;
      input.setAttribute('maxlength', String(limit));
      if (field.numeric === true) input.setAttribute('inputmode', 'numeric');
      box.appendChild(input);
      if (field.secret === true) box.appendChild(eyeButton(input));
      wrap.appendChild(box);
      els.typeFields.appendChild(wrap);
      // The worker takes a PIN only as the page holds it (vault-fill.js
      // typedItem): digits only in a numeric box, and every box of a split
      // one. The sheet holds the same rules, so Sign in waits until the value
      // fits rather than the worker refusing what was typed.
      var digitsOnly = field.role === 'pin' && field.numeric === true;
      state.extra.push({ key: field.key, role: field.role, input: input, box: box, exactLength: field.exact === true ? limit : 0 });
      input.addEventListener('input', function () {
        if (digitsOnly && /\D/.test(input.value)) input.value = input.value.replace(/\D/g, '');
        refresh();
      });
      input.addEventListener('focus', function () {
        state.typing = true;
        refresh();
      });
      input.addEventListener('blur', refresh);
      input.addEventListener('keydown', function (event) {
        if (event.key !== 'Enter') return;
        event.preventDefault();
        nextOrSignIn(input);
      });
    });
    els.typeFields.hidden = state.extra.length === 0;
  }

  // Enter moves to the next field, and signs in from the last.
  function nextOrSignIn(input) {
    var inputs = typeInputs();
    var at = inputs.indexOf(input);
    if (at >= 0 && at < inputs.length - 1) inputs[at + 1].focus();
    else signIn();
  }

  function stop() {
    state.ready = false;
    state.port = null;
    stopCountdown();
    stopArm();
    clearSecrets();
    refresh();
  }

  // The worker's answer to a step that left the mode as it was.
  function answer(message) {
    state.busy = false;
    label(els.unlockBtn, 'entry_unlock', 'Unlock');
    if (state.mode === 'card') {
      if (state.cardLocked) label(els.cardGo, 'entry_unlock', 'Unlock');
    }
    // The worker counts the wait too; a click it found early arms again.
    if (message.type === 'refused' && message.errorCode === 'not_armed') arm();
    if (message.type === 'unlock_failed') {
      if (message.errorCode === 'vault_unlock_throttled' || Number(message.retryAfterMs) > 0) {
        startCountdown(message.retryAfterMs);
      } else if (message.errorCode === 'vault_bad_pin' && typeof message.attemptsLeft === 'number') {
        showUnlockError('panel_0279a1369c', 'Wrong PIN · tries left: $COUNT$', { count: String(message.attemptsLeft) });
      } else if (message.errorCode === 'vault_bad_pin' || message.errorCode === 'invalid_request') {
        showUnlockError('copy_f76f82ec1f', 'Incorrect PIN');
      } else {
        showUnlockError('entry_vault_unavailable', 'Can\'t open your FSB vault');
      }
    }
    refresh();
    focusFirst();
  }

  // The page can post a hello too (it is this frame's parent window as
  // much as the pill is), so a hello that arrives while another is being
  // tried waits its turn, and a refused one makes way for the next. When
  // none is left, the pill is asked to say hello again.
  var MAX_WAITING_HELLOS = 8;
  var waitingHellos = [];

  function queueHello(requestId, nonce) {
    var known = waitingHellos.some(function (hello) { return hello.requestId === requestId && hello.nonce === nonce; });
    if (!known && waitingHellos.length < MAX_WAITING_HELLOS) waitingHellos.push({ requestId: requestId, nonce: nonce });
  }

  function tryNextHello() {
    var next = waitingHellos.shift();
    if (next) {
      connect(next.requestId, next.nonce);
    } else if (window.parent && window.parent !== window) {
      window.parent.postMessage({ fsbCredentialSheet: 'again' }, '*');
    }
  }

  function connect(requestId, nonce) {
    if (state.ready) return;
    if (state.connecting) {
      queueHello(requestId, nonce);
      return;
    }
    var port;
    try {
      port = chrome.runtime.connect({ name: PORT_NAME });
    } catch (_e) {
      return;
    }
    state.connecting = true;
    var tried = false;
    // A hello that was not this frame's request: try the next one.
    var dropped = function () {
      if (tried) return;
      tried = true;
      state.connecting = false;
      tryNextHello();
    };
    port.onMessage.addListener(function (message) {
      if (!message) return;
      if (!state.ready) {
        if (message.type === 'init') {
          tried = true;
          state.connecting = false;
          state.port = port;
          state.ready = true;
          waitingHellos = [];
          enter(message);
        } else if (message.type === 'refused') {
          try { port.disconnect(); } catch (_e) { /* gone */ }
          dropped();
        }
        return;
      }
      if (message.type === 'mode') enter(message);
      else answer(message);
    });
    port.onDisconnect.addListener(function () {
      if (state.port === port) stop();
      else dropped();
    });
    port.postMessage({ type: 'ready', requestId: requestId, nonce: nonce });
  }

  window.addEventListener('message', function (event) {
    if (event.source !== window.parent) return;
    var data = event.data;
    if (!data || data.fsbCredentialSheet !== 'hello') return;
    if (typeof data.requestId !== 'string' || typeof data.nonce !== 'string') return;
    if (data.requestId.length > 64 || data.nonce.length > 96) return;
    connect(data.requestId, data.nonce);
  });

  // Sends one step; nothing else is sent until the worker answers.
  function step(message) {
    state.busy = true;
    refresh();
    if (!send(message)) {
      state.busy = false;
      refresh();
    }
  }

  // ---- PIN digit boxes ----
  function makePin(holder, length, key, english, describedBy, done) {
    return createPinInput(holder, length, {
      label: t(key, english),
      labelKey: key,
      describedBy: describedBy,
      onInput: refresh,
      onComplete: done,
      onFocus: function () {
        state.typing = true;
        refresh();
      },
      onBlur: refresh
    });
  }
  pins.unlock = makePin(els.unlockPin, state.pinLength, 'panel_f246c76813', 'Enter PIN', 'unlockError', function () { unlock(); });
  pins.next = makePin(els.newPin, state.newPinLength, 'panel_d8282aa98e', 'Choose a PIN', '', function () {
    els.createError.hidden = true;
    try { pins.repeat.focus(); } catch (_e) { /* no focus */ }
    refresh();
  });
  pins.repeat = makePin(els.repeatPin, state.newPinLength, 'panel_4fa10c7baa', 'Confirm PIN', 'createError', function () { savePin(); });
  pins.card = makePin(els.cardPin, state.pinLength, 'panel_f246c76813', 'Enter PIN', 'cardError', function () { cardGo(); });

  // ---- unlock ----
  function unlock() {
    if (els.unlockBtn.disabled) return;
    var pin = pins.unlock.getValue();
    pins.unlock.clear();
    hideUnlockError();
    label(els.unlockBtn, 'entry_unlocking', 'Unlocking...');
    step({ type: 'unlock', pin: pin });
  }
  els.unlockBtn.addEventListener('click', unlock);
  // ---- choose ----
  els.chooseGo.addEventListener('click', function () {
    if (els.chooseGo.disabled) return;
    step({ type: 'choose', itemId: state.chosen });
  });
  els.typeInsteadChoose.addEventListener('click', function () {
    if (!state.busy) step({ type: 'type_instead' });
  });

  els.typeInstead.addEventListener('click', function () {
    if (state.busy || !state.canType) return;
    step({ type: 'type_instead' });
  });
  els.forgotPin.addEventListener('click', function () { send({ type: 'open_vault_page' }); });

  // ---- type ----
  function signIn() {
    if (els.signIn.disabled) return;
    var username = els.boxes[0].hidden ? '' : els.user.value;
    var password = els.boxes[1].hidden ? '' : els.pw.value;
    var message = { type: 'submit', username: username, password: password, save: state.canSave && state.save };
    if (state.fields) {
      message.fields = state.extra.map(function (item) { return { key: item.key, value: item.input.value }; });
    }
    els.user.value = '';
    els.pw.value = '';
    state.extra.forEach(function (item) { item.input.value = ''; });
    step(message);
  }
  els.signIn.addEventListener('click', signIn);
  els.pw.addEventListener('keydown', function (event) {
    if (event.key === 'Enter') {
      event.preventDefault();
      if (state.fields) nextOrSignIn(els.pw);
      else signIn();
    }
  });
  els.user.addEventListener('keydown', function (event) {
    if (event.key === 'Enter') {
      event.preventDefault();
      if (state.fields) nextOrSignIn(els.user);
      else els.pw.focus();
    }
  });
  els.unlockInstead.addEventListener('click', function () {
    if (state.busy || !state.locked) return;
    step({ type: 'unlock_instead' });
  });
  els.eye.addEventListener('click', function () {
    var reveal = els.pw.type === 'password';
    els.pw.type = reveal ? 'text' : 'password';
    els.eye.classList.toggle('on', reveal);
    els.eye.setAttribute('aria-label', reveal
      ? t('entry_vault_sheet_hide', 'Hide password')
      : t('panel_6aeaa6a53d', 'Show password'));
    els.pw.focus();
  });
  els.saveToggle.addEventListener('click', function () {
    state.save = !state.save;
    refresh();
  });

  // ---- create ----
  function savePin() {
    if (els.savePin.disabled) return;
    var pin = pins.next.getValue();
    var repeat = pins.repeat.getValue();
    pins.next.clear();
    pins.repeat.clear();
    if (pin !== repeat) {
      els.createError.hidden = false;
      refresh();
      try { pins.next.focus(); } catch (_e) { /* no focus */ }
      return;
    }
    els.createError.hidden = true;
    step({ type: 'create', pin: pin });
  }
  els.savePin.addEventListener('click', savePin);
  els.notNow.addEventListener('click', function () {
    if (state.busy) return;
    clearSecrets();
    step({ type: 'not_now' });
  });

  // ---- card ----
  // The PIN, while the vault is locked; then Fill card for the card shown
  // or chosen.
  function cardGo() {
    if (els.cardGo.disabled) return;
    if (state.cardLocked) {
      var pin = pins.card.getValue();
      pins.card.clear();
      hideUnlockError();
      label(els.cardGo, 'entry_unlocking', 'Unlocking...');
      step({ type: 'unlock', pin: pin });
      return;
    }
    step({ type: 'fill', cardId: state.chosen });
  }
  els.cardGo.addEventListener('click', cardGo);
  els.forgotPinCard.addEventListener('click', function () { send({ type: 'open_vault_page' }); });


  function cancel() {
    if (!state.ready || state.busy) return;
    clearSecrets();
    step({ type: 'cancel' });
  }
  els.cancelUnlock.addEventListener('click', cancel);
  els.cancelChoose.addEventListener('click', cancel);
  els.cancelType.addEventListener('click', cancel);
  els.declineCard.addEventListener('click', cancel);
  // Escape declines a card fill.
  document.addEventListener('keydown', function (event) {
    if (event.key !== 'Escape' || state.mode !== 'card') return;
    event.preventDefault();
    cancel();
  });

  [els.user, els.pw].forEach(function (input) {
    input.addEventListener('input', refresh);
    input.addEventListener('focus', function () {
      state.typing = true;
      refresh();
    });
    input.addEventListener('blur', refresh);
  });

  // The page took focus while the user was typing: pause, and say so.
  window.addEventListener('blur', function () {
    if (!state.ready || state.busy || !state.typing) return;
    state.paused = true;
    refresh();
  });
  els.pause.addEventListener('click', function () {
    state.paused = false;
    // What was shown under the pause arms again once the sheet is back.
    arm();
    refresh();
    focusFirst();
  });

  // Something on the page drawn over the sheet disables its buttons.
  function watchVisibility() {
    if (typeof IntersectionObserver !== 'function') return;
    try {
      var observer = new IntersectionObserver(function (entries) {
        var entry = entries[entries.length - 1];
        if (!entry) return;
        var visible = typeof entry.isVisible === 'boolean' ? entry.isVisible : entry.isIntersecting;
        if (state.covered === !visible) return;
        state.covered = !visible;
        // Fill card waits again after anything covered the sheet, so the page
        // cannot uncover it just as the user clicks.
        if (state.covered) stopArm();
        else arm();
        refresh();
      }, { trackVisibility: true, delay: 100, threshold: [0, 1] });
      observer.observe(els.sheet);
    } catch (_e) { /* visibility tracking unavailable */ }
  }

  if (typeof ResizeObserver === 'function') {
    new ResizeObserver(reportSize).observe(els.sheet);
  }
  watchVisibility();

  var boot = locale();
  if (boot && typeof boot.boot === 'function') {
    boot.boot().then(function () {
      if (typeof boot.apply === 'function') boot.apply(document);
      reportSize();
    }).catch(function () { /* English stays */ });
    if (typeof boot.onChange === 'function') {
      boot.onChange(function () {
        if (typeof boot.apply === 'function') boot.apply(document);
        reportSize();
      });
    }
  }
})();
