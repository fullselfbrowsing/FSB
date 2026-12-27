// utils/page-settings-host.js -- the worker's half of content/page-settings.js.
//
// Closes chrome.storage.local to FSB's scripts on web pages, and hands them the
// three settings they use. A browser that cannot close it (setAccessLevel was
// first there for the session area alone) leaves it open, and the scripts ask
// the worker all the same. The provider keys do not rest on this: they are
// encrypted where they are saved (utils/provider-keys.js).
(function (root) {
  'use strict';
  if (root.FsbPageSettingsHost) return;

  const KEYS = Object.freeze(['elementCacheSize', 'fsbPillPosition', 'fsbUiLocale']);

  // True when the browser took it.
  async function closeStorage() {
    try {
      await chrome.storage.local.setAccessLevel({ accessLevel: 'TRUSTED_CONTEXTS' });
      return true;
    } catch (_error) {
      return false;
    }
  }

  // A page may save one thing: where its pill was dragged to.
  async function answer(request) {
    if (request.save === undefined) return { settings: await chrome.storage.local.get([...KEYS]) };
    const position = request.save && request.save.fsbPillPosition;
    if (!root.FsbSettingsSchema.get('fsbPillPosition').values.includes(position)) return { ok: false };
    await chrome.storage.local.set({ fsbPillPosition: position });
    return { ok: true };
  }

  // A tab that holds none of FSB's scripts refuses the message.
  async function onStorageChanged(changes, area) {
    if (area !== 'local') return;
    const news = {};
    for (const key of KEYS) if (changes[key]) news[key] = changes[key];
    if (Object.keys(news).length === 0) return;
    const tabs = await chrome.tabs.query({});
    await Promise.allSettled(tabs.map(async (tab) => chrome.tabs.sendMessage(tab.id, { action: 'fsbPageSettingsChanged', changes: news })));
  }

  root.FsbPageSettingsHost = Object.freeze({ KEYS, closeStorage, answer, onStorageChanged });
  if (typeof module !== 'undefined' && module.exports) module.exports = root.FsbPageSettingsHost;
})(globalThis);
