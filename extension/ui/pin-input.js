// A numeric PIN typed into one box per digit, on FSB's own pages and in the
// credential sheet's frame.
//
// Usage: const pin = createPinInput(container, 6, { onComplete: (value) => ..., label: 'PIN' })
//
// It renders digitCount boxes (.pin-digit) in a .pin-input-container group.
// A digit moves focus to the next box, Backspace in an empty box clears the
// one before it, and Left and Right move between boxes. A paste, or several
// digits arriving in one box at once, replaces the row from that box on and
// empties the boxes after it; a whole PIN (as many digits as there are
// boxes) replaces the row from the first box. The boxes are masked, so no
// digit from before may stay hidden in the PIN. A press on the gaps, or on a
// box past the first empty one, lands in the first empty box, and a press on
// a box selects its digit, so the next digit replaces it. onComplete(value)
// runs when a change fills the row, and on Enter while it is full; a digit
// corrected in a full row only moves on to the next box. onInput() runs
// after every change, and onFocus() and onBlur() as a box gains or loses
// focus. The row is named for screen readers by options.label (with
// options.labelKey, its catalog key, so a language change renames it), or
// by options.labelledBy, the id of its visible label. Each box is
// type="password" with a numeric keyboard, so screenshots and screen sharing
// show dots. Nothing here stores or logs the PIN, or keeps a row once it
// leaves the page; callers read it with getValue() and clear() it after use.

const PIN_DIGIT_LABEL_KEY = 'panel_b2906fe5a2';
const PIN_DIGIT_LABEL = 'Digit $INDEX$ of $COUNT$';
let pinInputLocaleHooked = false;

function pinDigitLabel(index, count) {
  const subs = { index: String(index), count: String(count) };
  const locale = globalThis.fsbUiLocale;
  if (locale && typeof locale.text === 'function') return locale.text(PIN_DIGIT_LABEL_KEY, PIN_DIGIT_LABEL, subs);
  return PIN_DIGIT_LABEL.replace('$INDEX$', subs.index).replace('$COUNT$', subs.count);
}

function labelPinDigits(boxes) {
  const count = boxes.length;
  boxes.forEach((box, i) => box.setAttribute('aria-label', pinDigitLabel(i + 1, count)));
}

// A language change relabels the boxes of every row on the page. The rows
// are found in the document, so a row taken off the page is held nowhere.
function hookPinInputLocale() {
  if (pinInputLocaleHooked) return;
  const locale = globalThis.fsbUiLocale;
  if (!locale || typeof locale.onChange !== 'function') return;
  pinInputLocaleHooked = true;
  locale.onChange(() => {
    if (typeof document === 'undefined' || typeof document.querySelectorAll !== 'function') return;
    document.querySelectorAll('.pin-input-container').forEach((row) => {
      labelPinDigits(Array.from(row.querySelectorAll('input.pin-digit')));
    });
  });
}

function createPinInput(container, digitCount, options = {}) {
  const { onComplete, onInput, onFocus, onBlur, masked = true, label = '', labelKey = '', labelledBy = '', id = '', describedBy = '' } = options;
  let boxes = [];
  let length = 0;
  let disabled = false;
  // Whether every box held a digit after the last change, so that only a
  // change that fills the row runs onComplete.
  let full = false;

  const wrapper = document.createElement('div');
  wrapper.className = 'pin-input-container';
  wrapper.setAttribute('role', 'group');
  if (label) wrapper.setAttribute('aria-label', label);
  if (label && labelKey) wrapper.setAttribute('data-i18n-attr', 'aria-label:' + labelKey);
  if (labelledBy) wrapper.setAttribute('aria-labelledby', labelledBy);

  function value() {
    return boxes.map((box) => box.value).join('');
  }

  function isFull() {
    const pin = value();
    return length > 0 && pin.length === length && /^\d+$/.test(pin);
  }

  function complete() {
    if (isFull() && typeof onComplete === 'function') onComplete(value());
  }

  // After every change: onInput, then onComplete if this change filled the
  // row. Correcting a digit in a row that was already full does not run it.
  function settle() {
    const filled = isFull() && !full;
    full = isFull();
    if (typeof onInput === 'function') onInput();
    if (filled) complete();
  }

  function mark(box) {
    box.classList.toggle('filled', box.value !== '');
  }

  function firstEmpty() {
    return boxes.find((box) => !box.value) || boxes[boxes.length - 1] || null;
  }

  // Focuses a box with its digit selected, so the next digit replaces it,
  // even when the box had focus already and no focus event comes.
  function land(box) {
    if (!box) return;
    box.focus();
    if (typeof box.select === 'function') box.select();
  }

  // Writes digits into the boxes from index on and empties the boxes after
  // them. A whole PIN, as many digits as there are boxes or more, starts
  // from the first box. Then focuses the box after the last one written (or
  // the last box).
  function spread(index, digits) {
    const from = digits.length >= boxes.length ? 0 : index;
    const count = Math.min(digits.length, boxes.length - from);
    for (let j = from; j < boxes.length; j++) {
      boxes[j].value = j < from + count ? digits[j - from] : '';
      mark(boxes[j]);
    }
    const next = boxes[Math.min(from + count, boxes.length - 1)];
    if (next) next.focus();
  }

  function render(count) {
    length = count;
    boxes = [];
    full = false;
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
          spread(i, digits);
        } else {
          box.value = digits;
          mark(box);
          if (digits && i < boxes.length - 1) boxes[i + 1].focus();
        }
        settle();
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
          settle();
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
        settle();
      });

      box.addEventListener('focus', () => {
        if (typeof box.select === 'function') box.select();
        if (typeof onFocus === 'function') onFocus();
      });
      box.addEventListener('blur', () => {
        if (typeof onBlur === 'function') onBlur();
      });
      // A press on the box that has focus keeps its digit selected. Chrome
      // would leave the caret after the digit on mouseup, and maxLength
      // would then drop the next digit typed.
      box.addEventListener('mouseup', (event) => {
        if (box.ownerDocument.activeElement !== box) return;
        event.preventDefault();
        if (typeof box.select === 'function') box.select();
      });

      boxes.push(box);
      wrapper.appendChild(box);
    }
    labelPinDigits(boxes);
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
      land(empty);
    }
  });

  render(digitCount);
  container.textContent = '';
  container.appendChild(wrapper);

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
      full = false;
    },
    focus() {
      land(firstEmpty());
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
