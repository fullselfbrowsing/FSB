// A numeric PIN typed into one box per digit, on FSB's own pages and in the
// credential sheet's frame.
//
// Usage: const pin = createPinInput(container, 6, { onComplete: (value) => ..., label: 'PIN' })
//
// It renders digitCount boxes (.pin-digit) in a .pin-input-container group.
// A digit moves focus to the next box, Backspace in an empty box clears the
// one before it, Left and Right move between boxes, and a paste, or several
// digits arriving in one box at once, fills the row from that box. A click
// anywhere on the row lands in the first empty box. onComplete(value) runs
// when every box holds a digit, or on Enter once they all do; onInput() runs
// after every change, and onFocus() and onBlur() as a box gains or loses
// focus. options.label names the row for screen readers; options.labelKey,
// its catalog key, lets a language change rename it. Each box is
// type="password" with a numeric keyboard, so screenshots and screen sharing
// show dots. Nothing here stores or logs the PIN; callers read it with
// getValue() and clear() it after use.

const PIN_DIGIT_LABEL_KEY = 'panel_b2906fe5a2';
const PIN_DIGIT_LABEL = 'Digit $INDEX$ of $COUNT$';
// Rows on screen, relabelled when the interface language changes.
const pinInputRows = new Set();
let pinInputLocaleHooked = false;

function pinDigitLabel(index, count) {
  const subs = { index: String(index), count: String(count) };
  const locale = globalThis.fsbUiLocale;
  if (locale && typeof locale.text === 'function') return locale.text(PIN_DIGIT_LABEL_KEY, PIN_DIGIT_LABEL, subs);
  return PIN_DIGIT_LABEL.replace('$INDEX$', subs.index).replace('$COUNT$', subs.count);
}

function hookPinInputLocale() {
  if (pinInputLocaleHooked) return;
  const locale = globalThis.fsbUiLocale;
  if (!locale || typeof locale.onChange !== 'function') return;
  pinInputLocaleHooked = true;
  locale.onChange(() => {
    for (const row of Array.from(pinInputRows)) {
      if (row.isGone()) pinInputRows.delete(row);
      else row.relabel();
    }
  });
}

function createPinInput(container, digitCount, options = {}) {
  const { onComplete, onInput, onFocus, onBlur, masked = true, label = '', labelKey = '', id = '', describedBy = '' } = options;
  let boxes = [];
  let length = 0;
  let disabled = false;

  const wrapper = document.createElement('div');
  wrapper.className = 'pin-input-container';
  wrapper.setAttribute('role', 'group');
  if (label) wrapper.setAttribute('aria-label', label);
  if (label && labelKey) wrapper.setAttribute('data-i18n-attr', 'aria-label:' + labelKey);

  function value() {
    return boxes.map((box) => box.value).join('');
  }

  function changed() {
    if (typeof onInput === 'function') onInput();
  }

  function complete() {
    const pin = value();
    if (pin.length === length && /^\d+$/.test(pin) && typeof onComplete === 'function') onComplete(pin);
  }

  function mark(box) {
    box.classList.toggle('filled', box.value !== '');
  }

  function firstEmpty() {
    return boxes.find((box) => !box.value) || boxes[boxes.length - 1] || null;
  }

  // Writes digits into the boxes from index on, then focuses the box after
  // the last one written (or the last box).
  function spread(index, digits) {
    const count = Math.min(digits.length, boxes.length - index);
    for (let j = 0; j < count; j++) {
      boxes[index + j].value = digits[j];
      mark(boxes[index + j]);
    }
    const next = boxes[Math.min(index + count, boxes.length - 1)];
    if (next) next.focus();
  }

  function relabel() {
    boxes.forEach((box, i) => box.setAttribute('aria-label', pinDigitLabel(i + 1, boxes.length)));
  }

  function render(count) {
    length = count;
    boxes = [];
    wrapper.textContent = '';
    for (let i = 0; i < count; i++) {
      const box = document.createElement('input');
      box.type = masked ? 'password' : 'text';
      box.inputMode = 'numeric';
      box.maxLength = 1;
      box.autocomplete = 'off';
      box.spellcheck = false;
      box.className = 'pin-digit';
      box.setAttribute('pattern', '[0-9]*');
      box.setAttribute('autocapitalize', 'off');
      if (i === 0 && id) box.id = id;
      if (describedBy) box.setAttribute('aria-describedby', describedBy);
      box.disabled = disabled;

      box.addEventListener('input', () => {
        const digits = box.value.replace(/\D/g, '');
        if (digits.length > 1) {
          box.value = '';
          spread(i, digits);
        } else {
          box.value = digits;
          mark(box);
          if (digits && i < boxes.length - 1) boxes[i + 1].focus();
        }
        changed();
        if (digits) complete();
      });

      box.addEventListener('keydown', (event) => {
        if (event.key === 'Enter') {
          event.preventDefault();
          complete();
          return;
        }
        if (event.key === 'Backspace' && !box.value && i > 0) {
          event.preventDefault();
          boxes[i - 1].value = '';
          mark(boxes[i - 1]);
          boxes[i - 1].focus();
          changed();
          return;
        }
        if (event.key === 'ArrowLeft' && i > 0) {
          event.preventDefault();
          boxes[i - 1].focus();
          return;
        }
        if (event.key === 'ArrowRight' && i < boxes.length - 1) {
          event.preventDefault();
          boxes[i + 1].focus();
          return;
        }
        // Digits, and keys that edit or move (Tab, Backspace, Delete).
        if (event.key && event.key.length === 1 && !/\d/.test(event.key) && !event.ctrlKey && !event.metaKey) event.preventDefault();
      });

      box.addEventListener('paste', (event) => {
        event.preventDefault();
        const text = event.clipboardData && typeof event.clipboardData.getData === 'function'
          ? event.clipboardData.getData('text')
          : '';
        const digits = String(text || '').replace(/\D/g, '');
        if (!digits) return;
        spread(i, digits);
        changed();
        complete();
      });

      box.addEventListener('focus', () => {
        if (typeof box.select === 'function') box.select();
        if (typeof onFocus === 'function') onFocus();
      });
      box.addEventListener('blur', () => {
        if (typeof onBlur === 'function') onBlur();
      });

      boxes.push(box);
      wrapper.appendChild(box);
    }
    relabel();
  }

  // The row is one target: a press on the gaps or on a box past the first
  // empty one lands in the first empty box.
  wrapper.addEventListener('mousedown', (event) => {
    if (disabled) return;
    const target = event.target;
    const empty = firstEmpty();
    if (!empty) return;
    if (target === wrapper || (boxes.indexOf(target) > boxes.indexOf(empty))) {
      event.preventDefault();
      empty.focus();
    }
  });

  render(digitCount);
  container.textContent = '';
  container.appendChild(wrapper);

  pinInputRows.add({ relabel, isGone: () => wrapper.isConnected === false });
  hookPinInputLocale();

  return {
    get input() {
      return boxes[0] || null;
    },
    get boxes() {
      return boxes.slice();
    },
    getValue: value,
    clear() {
      boxes.forEach((box) => {
        box.value = '';
        mark(box);
      });
    },
    focus() {
      const box = firstEmpty();
      if (box) box.focus();
    },
    // Redraws only for a new length, so a refresh while someone is typing
    // keeps their digits.
    setDigitCount(n) {
      if (n === length) return;
      render(n);
    },
    setDisabled(state) {
      disabled = !!state;
      boxes.forEach((box) => { box.disabled = disabled; });
    },
  };
}
