// Chrome policy takes precedence over the employee's choice. The preset is an
// overlay: each consumer can recover the underlying preferences on release.
(() => {
  'use strict';
  const localKey = 'fsbEnterpriseMode';
  const policyKey = 'EnterpriseMode';
  const forced = Object.freeze({
    fsbTelemetryOptOut: true,
    fsbMcpSessionRecordingEnabled: false,
    fsbPageRecordingEnabled: false
  });
  const keys = [localKey, ...Object.keys(forced)];
  const listeners = new Set();
  const local = {};
  const managed = {};
  let initialized = false;
  let current;

  function snapshot() {
    const managedValue = managed[policyKey];
    const isManaged = typeof managedValue === 'boolean';
    const enabled = isManaged ? managedValue : local[localKey] === true;
    const values = enabled ? forced : Object.freeze({
      fsbTelemetryOptOut: local.fsbTelemetryOptOut === true,
      fsbMcpSessionRecordingEnabled: local.fsbMcpSessionRecordingEnabled !== false,
      fsbPageRecordingEnabled: local.fsbPageRecordingEnabled !== false
    });
    return Object.freeze({ enabled, managed: isManaged, values });
  }

  function publish() {
    const previous = current;
    current = snapshot();
    for (const listener of listeners) listener(current, previous);
  }

  // A policy removal can wake the worker. Preserve both edges even when
  // changes arrive before the initial managed/local reads have completed.
  const pending = [];
  function apply(change, field) {
    const target = change.area === 'managed' ? managed : local;
    for (const key of change.keys) target[key] = change.values[key][field];
  }

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'managed' && area !== 'local') return;
    const watched = area === 'managed' ? [policyKey] : keys;
    const changed = watched.filter(key => Object.hasOwn(changes, key));
    if (!changed.length) return;
    const change = { area, values: changes, keys: changed };
    if (!initialized) {
      pending.push(change);
      return;
    }
    apply(change, 'newValue');
    publish();
  });

  const ready = Promise.all([
    chrome.storage.local.get(keys), chrome.storage.managed?.get(policyKey) ?? {}
  ]).then(([saved, policy]) => {
    initialized = true;
    Object.assign(local, saved);
    Object.assign(managed, policy);
    for (let index = pending.length - 1; index >= 0; index--) apply(pending[index], 'oldValue');
    publish();
    for (const change of pending) {
      apply(change, 'newValue');
      publish();
    }
  }, error => {
    // Fail closed if Chrome cannot resolve the policy at startup.
    initialized = true;
    managed[policyKey] = true;
    console.warn('[FSB] Could not read enterprise privacy settings', error);
    publish();
  }).then(() => {
    pending.length = 0;
  });

  globalThis.FsbEnterpriseMode = Object.freeze({
    ready, forced,
    get current() { return current; },
    subscribe(listener) {
      listeners.add(listener);
      if (current) listener(current);
    }
  });
})();
