// content/page-settings.js -- what FSB's scripts on a web page have in place of
// the extension's storage.
//
// A browser lets page scripts read chrome.storage.local unless told otherwise,
// so a web page that took over its own process could read all of it: the task
// history, the memories, the settings. The worker closes it to pages and hands
// over the three settings these scripts need (utils/page-settings-host.js).
//
// The shape is chrome.storage's, because utils/pill-position.js and
// utils/ui-locale.js also run on extension pages, which read the storage
// themselves. Where this global exists, the script is on a web page.
(function (root) {
  'use strict';
  if (root.FsbPageStorage) return;

  // In step with KEYS in utils/page-settings-host.js (tests/page-settings.test.js).
  const KEYS = ['elementCacheSize', 'fsbPillPosition', 'fsbUiLocale'];
  const listeners = new Set();
  // What changed since this script came in. It outranks the worker's answer,
  // which may be the older of the two.
  const changed = {};
  let asked = null;
  // Inside a frame FSB answers what it is asked and sends nothing of its own.
  // The pill and its language are the top document's, and a frame's cache has
  // the usual size.
  let inFrame = false;
  try { inFrame = root.top !== root.self; } catch (_) { inFrame = true; }

  // An extension that was reloaded leaves its scripts on the page: there
  // sendMessage throws instead of refusing.
  function send(message) {
    return new Promise((resolve) => { resolve(chrome.runtime.sendMessage(message)); });
  }

  // One question for the page, however many scripts ask.
  function settings() {
    if (inFrame) return Promise.resolve({ ...changed });
    if (!asked) {
      asked = send({ action: 'fsbPageSettings' })
        .then((answer) => (answer && answer.settings) || {})
        .catch(() => { asked = null; return {}; });
    }
    return asked.then((stored) => ({ ...stored, ...changed }));
  }

  function get(keys, done) {
    const read = settings().then((stored) => {
      const found = {};
      for (const key of [].concat(keys)) if (stored[key] !== undefined) found[key] = stored[key];
      return found;
    });
    if (typeof done !== 'function') return read;
    read.then(done);
  }

  async function set(values) {
    const answer = await send({ action: 'fsbPageSettings', save: values });
    if (!answer || answer.ok !== true) throw new Error('FSB did not save the setting');
  }

  function heard(changes, area) {
    if (area !== 'local' || !changes) return;
    const news = {};
    for (const key of KEYS) {
      if (!changes[key] || (key in changed && changed[key] === changes[key].newValue)) continue;
      changed[key] = changes[key].newValue;
      news[key] = changes[key];
    }
    if (Object.keys(news).length) listeners.forEach((listener) => listener(news, area));
  }

  chrome.runtime.onMessage.addListener((message, sender) => {
    if (message && message.action === 'fsbPageSettingsChanged' && sender && sender.id === chrome.runtime.id) {
      heard(message.changes, 'local');
    }
  });
  // A browser that leaves the storage open tells page scripts of a change
  // itself, also while the worker sleeps.
  if (chrome.storage && chrome.storage.onChanged) chrome.storage.onChanged.addListener(heard);

  root.FsbPageStorage = Object.freeze({
    local: Object.freeze({ get, set }),
    onChanged: Object.freeze({ addListener: (listener) => { listeners.add(listener); } })
  });
})(globalThis);
