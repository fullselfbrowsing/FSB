// The FSB vault sheet, inside the FSB status pill on a web page.
//
// This page runs as an extension frame, so keys typed here never reach the
// page's scripts. It learns its request from the pill's content script (a
// postMessage "hello" carrying the request id and nonce), then talks only to
// the service worker over the fsb-credential-sheet port
// (extension/vault/vault-fill.js). It has three modes, which the worker
// picks:
//   unlock  one masked PIN field; the PIN is sent once it is complete (or on
//           Unlock), and the field is cleared right away;
//   type    a login typed here, sent once on Sign in, with "Save to FSB
//           vault";
//   create  after a typed login was filled, when there is no vault yet: a
//           new 6-digit PIN, typed twice, then Save or Not now.
// What the user types is sent once and the fields are cleared at once.
//
// Every button that acts stays disabled while the sheet is covered by
// something on the page (IntersectionObserver v2 visibility), and typing
// pauses when the page takes focus.
(function () {
  'use strict';

  var PORT_NAME = 'fsb-credential-sheet';
  var $ = function (id) { return document.getElementById(id); };
  var els = {
    sheet: $('sheet'),
    modes: { unlock: $('modeUnlock'), type: $('modeType'), create: $('modeCreate') },
    sites: [$('siteUnlock'), $('siteType'), $('siteCreate')],
    siteRows: [$('siteUnlockRow'), $('siteTypeRow'), $('siteCreateRow')],
    boxes: [$('unlockPinBox'), $('userBox'), $('pwBox'), $('newPinBox'), $('repeatPinBox')],
    unlockPin: $('unlockPin'),
    unlockOldPin: $('unlockOldPin'),
    unlockError: $('unlockError'),
    unlockErrorText: $('unlockErrorText'),
    cancelUnlock: $('cancelUnlock'),
    unlockBtn: $('unlockBtn'),
    typeInstead: $('typeInstead'),
    forgotPin: $('forgotPin'),
    user: $('user'),
    pw: $('pw'),
    eye: $('eye'),
    saveRow: $('saveRow'),
    saveToggle: $('saveToggle'),
    lockedNoSave: $('lockedNoSave'),
    cancelType: $('cancelType'),
    signIn: $('signIn'),
    unlockInstead: $('unlockInstead'),
    newPin: $('newPin'),
    repeatPin: $('repeatPin'),
    createError: $('createError'),
    notNow: $('notNow'),
    savePin: $('savePin'),
    covered: $('covered'),
    pause: $('pause')
  };
  var PIN_FIELDS = [els.unlockPin, els.newPin, els.repeatPin];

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
    typing: false
  };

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

  function refresh() {
    var idle = state.ready && !state.busy && !state.covered && !state.paused;
    var typed = els.user.value.length > 0 && els.pw.value.length > 0;
    var pinDone = els.unlockPin.value.length === state.pinLength;
    var newDone = els.newPin.value.length === state.newPinLength && els.repeatPin.value.length === state.newPinLength;
    els.unlockBtn.disabled = !idle || !pinDone || blocked();
    els.unlockPin.disabled = !state.ready || state.busy || blocked();
    els.signIn.disabled = !idle || !typed;
    els.savePin.disabled = !idle || !newDone;
    [els.cancelUnlock, els.cancelType, els.notNow, els.typeInstead, els.unlockInstead].forEach(function (button) {
      button.disabled = !state.ready || state.busy;
    });
    els.newPin.disabled = !state.ready || state.busy;
    els.repeatPin.disabled = !state.ready || state.busy;
    els.covered.hidden = !state.covered;
    els.pause.hidden = !state.paused;
    els.boxes.forEach(function (box) {
      var input = box.querySelector('input');
      box.classList.toggle('focus', !state.paused && !!input && document.activeElement === input);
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
    els.unlockPin.value = '';
    els.user.value = '';
    els.pw.value = '';
    els.newPin.value = '';
    els.repeatPin.value = '';
  }

  function showSite(site) {
    var text = typeof site === 'string' ? site : '';
    var insecure = text.indexOf('http:') === 0;
    els.sites.forEach(function (node) { node.textContent = text; });
    els.siteRows.forEach(function (row) { row.classList.toggle('bad', insecure); });
  }

  function focusFirst() {
    var target = state.mode === 'unlock' ? els.unlockPin : (state.mode === 'create' ? els.newPin : els.user);
    try { target.focus(); } catch (_e) { /* focus needs a click on some pages */ }
  }

  function stopCountdown() {
    if (state.countdown) clearInterval(state.countdown);
    state.countdown = null;
  }

  // The error line is an alert, read out as it changes; aria-live="off"
  // keeps a change quiet (the seconds of a pause, after the first). An
  // explicit aria-live wins over the one role="alert" implies.
  function setAnnounced(announced) {
    if (announced) els.unlockError.removeAttribute('aria-live');
    else els.unlockError.setAttribute('aria-live', 'off');
  }

  function hideUnlockError() {
    els.unlockError.hidden = true;
    els.unlockErrorText.textContent = '';
    setAnnounced(true);
  }

  function showUnlockError(key, english, subs, quiet) {
    setAnnounced(quiet !== true);
    show(els.unlockErrorText, key, english, subs);
    els.unlockError.hidden = false;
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
      els.unlockPin.maxLength = state.pinLength;
      els.unlockOldPin.hidden = message.legacy !== true;
      state.canType = message.canType === true;
      els.typeInstead.hidden = !state.canType;
      if (Number(message.retryAfterMs) > 0) startCountdown(message.retryAfterMs);
    } else if (mode === 'type') {
      state.canSave = message.canSave === true;
      state.save = state.canSave;
      state.locked = message.locked === true;
      els.saveRow.hidden = !state.canSave;
      els.lockedNoSave.hidden = !state.locked;
      els.unlockInstead.hidden = !state.locked;
    } else if (mode === 'create') {
      var newLength = Number(message.pinLength);
      state.newPinLength = newLength >= 6 && newLength <= 8 ? newLength : 6;
      els.newPin.maxLength = state.newPinLength;
      els.repeatPin.maxLength = state.newPinLength;
    }
    els.sheet.hidden = false;
    refresh();
    focusFirst();
  }

  function stop() {
    state.ready = false;
    state.port = null;
    stopCountdown();
    clearSecrets();
    refresh();
  }

  // The worker's answer to a step that left the mode as it was.
  function answer(message) {
    state.busy = false;
    label(els.unlockBtn, 'entry_unlock', 'Unlock');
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

  // ---- unlock ----
  function unlock() {
    if (els.unlockBtn.disabled) return;
    var pin = els.unlockPin.value;
    els.unlockPin.value = '';
    hideUnlockError();
    label(els.unlockBtn, 'entry_unlocking', 'Unlocking...');
    step({ type: 'unlock', pin: pin });
  }
  els.unlockBtn.addEventListener('click', unlock);
  els.typeInstead.addEventListener('click', function () {
    if (state.busy || !state.canType) return;
    step({ type: 'type_instead' });
  });
  els.forgotPin.addEventListener('click', function () { send({ type: 'open_vault_page' }); });

  // ---- type ----
  function signIn() {
    if (els.signIn.disabled) return;
    var username = els.user.value;
    var password = els.pw.value;
    els.user.value = '';
    els.pw.value = '';
    step({ type: 'submit', username: username, password: password, save: state.canSave && state.save });
  }
  els.signIn.addEventListener('click', signIn);
  els.pw.addEventListener('keydown', function (event) {
    if (event.key === 'Enter') {
      event.preventDefault();
      signIn();
    }
  });
  els.user.addEventListener('keydown', function (event) {
    if (event.key === 'Enter') {
      event.preventDefault();
      els.pw.focus();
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
    var pin = els.newPin.value;
    var repeat = els.repeatPin.value;
    els.newPin.value = '';
    els.repeatPin.value = '';
    if (pin !== repeat) {
      els.createError.hidden = false;
      refresh();
      try { els.newPin.focus(); } catch (_e) { /* no focus */ }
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

  // ---- PIN fields: digits only; a complete field moves on ----
  PIN_FIELDS.forEach(function (input) {
    input.addEventListener('input', function () {
      var max = input === els.unlockPin ? state.pinLength : state.newPinLength;
      var digits = input.value.replace(/\D/g, '').slice(0, max);
      if (digits !== input.value) input.value = digits;
      if (input === els.newPin && digits.length === max) {
        els.createError.hidden = true;
        try { els.repeatPin.focus(); } catch (_e) { /* no focus */ }
      }
      refresh();
      if (digits.length === max && input === els.unlockPin) unlock();
      else if (digits.length === max && input === els.repeatPin) savePin();
    });
    input.addEventListener('keydown', function (event) {
      if (event.key === 'Enter') {
        event.preventDefault();
        if (input === els.unlockPin) unlock();
        else savePin();
        return;
      }
      // Digits, and keys that edit or move (Tab, Backspace, the arrows).
      if (event.key && event.key.length === 1 && !/\d/.test(event.key) && !event.ctrlKey && !event.metaKey) event.preventDefault();
    });
  });

  function cancel() {
    if (!state.ready || state.busy) return;
    clearSecrets();
    step({ type: 'cancel' });
  }
  els.cancelUnlock.addEventListener('click', cancel);
  els.cancelType.addEventListener('click', cancel);

  [els.unlockPin, els.user, els.pw, els.newPin, els.repeatPin].forEach(function (input) {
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
