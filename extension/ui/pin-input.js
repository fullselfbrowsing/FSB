// One masked field for a numeric PIN, on FSB's own pages.
//
// Usage: const pin = createPinInput(container, 6, { onComplete: (value) => ..., label: 'PIN' })
//
// It renders a single input (44 px tall, styled by .pin-field) that takes
// digits only, up to digitCount, and calls onComplete(value) when that many
// are typed or Enter is pressed on a full field. The PIN is masked unless
// options.masked is false: type="password" with a numeric keyboard, so
// screenshots and screen sharing show dots. Nothing here stores or logs it;
// callers read it with getValue() and clear() it after use.

function createPinInput(container, digitCount, options = {}) {
  const { onComplete, masked = true, label = '', id = '' } = options;
  let length = digitCount;

  const wrapper = document.createElement('div');
  wrapper.className = 'pin-input-container';
  const input = document.createElement('input');
  input.type = masked ? 'password' : 'text';
  input.inputMode = 'numeric';
  input.autocomplete = 'off';
  input.spellcheck = false;
  input.className = 'pin-field';
  input.setAttribute('pattern', '[0-9]*');
  input.setAttribute('autocapitalize', 'off');
  if (id) input.id = id;
  if (label) input.setAttribute('aria-label', label);

  function applyLength() {
    input.maxLength = length;
    input.style.setProperty('--pin-digits', String(length));
  }

  function complete() {
    const value = input.value;
    if (value.length === length && /^\d+$/.test(value) && typeof onComplete === 'function') onComplete(value);
  }

  input.addEventListener('input', () => {
    const digits = input.value.replace(/\D/g, '').slice(0, length);
    if (digits !== input.value) input.value = digits;
    if (digits.length === length) complete();
  });

  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      complete();
      return;
    }
    // Digits, and keys that edit or move (Tab, Backspace, the arrows).
    if (e.key && e.key.length === 1 && !/\d/.test(e.key) && !e.ctrlKey && !e.metaKey) e.preventDefault();
  });

  applyLength();
  container.textContent = '';
  wrapper.appendChild(input);
  container.appendChild(wrapper);

  return {
    input,
    getValue: () => input.value,
    clear() {
      input.value = '';
    },
    focus() {
      input.focus();
    },
    setDigitCount(n) {
      length = n;
      input.value = input.value.slice(0, length);
      applyLength();
    },
    setDisabled(disabled) {
      input.disabled = !!disabled;
    },
  };
}
