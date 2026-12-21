// The page overlays and the control panel share one profile-wide preference.
(function (global) {
  'use strict';
  if (global.FsbPillPosition) return;

  const positions = Object.freeze([
    'top-left', 'top-center', 'top-right', 'bottom-left', 'bottom-center', 'bottom-right'
  ]);
  const listeners = new Set();
  let position = 'bottom-center';
  let loaded = false;

  function receive(value) {
    const next = positions.includes(value) ? value : 'bottom-center';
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

  async function save(value) {
    if (!positions.includes(value)) throw new RangeError('fsbPillPosition');
    await chrome.storage.local.set({ fsbPillPosition: value });
  }

  global.FsbPillPosition = Object.freeze({ positions, subscribe, save, get current() { return position; } });
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && changes.fsbPillPosition) receive(changes.fsbPillPosition.newValue);
  });
  // A change received during startup is newer than the initial read.
  chrome.storage.local.get('fsbPillPosition').then(
    stored => { if (!loaded) receive(stored.fsbPillPosition); },
    () => { if (!loaded) receive(undefined); }
  );
})(globalThis);
