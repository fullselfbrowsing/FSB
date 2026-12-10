// The page overlays and the control panel share one profile-wide preference.
(function (global) {
  'use strict';
  if (global.FsbPillPosition) return;

  const positions = Object.freeze([
    'top-left', 'top-center', 'top-right', 'bottom-left', 'bottom-center', 'bottom-right'
  ]);
  const listeners = new Set();
  let position = 'top-right';
  let loaded = false;

  function receive(value) {
    const next = positions.includes(value) ? value : 'top-right';
    if (loaded && next === position) return;
    loaded = true;
    position = next;
    listeners.forEach(listener => listener(position));
  }

  function subscribe(listener) {
    listeners.add(listener);
    if (loaded) listener(position);
    return () => listeners.delete(listener);
  }

  const transport = global.FsbPanelPillPosition || {
    async read() {
      const reply = await chrome.runtime.sendMessage({ action: 'fsb:pill-position-get' });
      return reply?.position;
    },
    async write(value) {
      const reply = await chrome.runtime.sendMessage({ action: 'fsb:pill-position-set', position: value });
      if (!reply?.ok) throw new Error('Could not save the pill position');
    },
    listen(notify) {
      chrome.runtime.onMessage.addListener(message => {
        if (message?.action === 'fsb:pill-position-changed') notify(message.position);
      });
    },
  };

  async function save(value) {
    if (!positions.includes(value)) throw new RangeError('fsbPillPosition');
    await transport.write(value);
  }

  global.FsbPillPosition = Object.freeze({ positions, subscribe, save, get current() { return position; } });
  transport.listen(receive);
  transport.read().then(
    value => { if (!loaded) receive(value); },
    () => { if (!loaded) receive(undefined); }
  );
})(globalThis);
