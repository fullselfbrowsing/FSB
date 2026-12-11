// The Control Panel can access local settings directly. Page overlays use the worker.
globalThis.FsbPanelPillPosition = Object.freeze({
  async read() {
    const stored = await chrome.storage.local.get('fsbPillPosition');
    return stored.fsbPillPosition;
  },
  write(value) {
    return chrome.storage.local.set({ fsbPillPosition: value });
  },
  listen(notify) {
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area === 'local' && changes.fsbPillPosition) notify(changes.fsbPillPosition.newValue);
    });
  },
});
