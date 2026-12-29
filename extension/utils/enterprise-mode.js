// Chrome policy takes precedence over the employee's choice. The preset is an
// overlay: each consumer can recover the underlying preferences on release.
// It also turns the autopilot off (utils/platform-adapter.js holdAutopilot):
// nothing that was saved for it is changed.
(() => {
  'use strict';
  const localKey = 'fsbEnterpriseMode';
  const policyKey = 'EnterpriseMode';
  const generationKey = 'fsbFailureDiagnosticsConsentGeneration';
  const forced = Object.freeze({
    fsbTelemetryOptOut: true,
    fsbFailureDiagnosticsOptOut: true,
    fsbMcpSessionRecordingEnabled: false,
    fsbPageRecordingEnabled: false
  });
  const keys = [localKey, generationKey, 'fsbUsageReportingSince', ...Object.keys(forced)];
  const listeners = new Set();
  const local = {};
  const managed = {};
  let initialized = false;
  let privacyReadFailed = false;
  let current;

  function snapshot(saved = local, policy = managed) {
    const managedValue = privacyReadFailed ? true : policy[policyKey];
    const isManaged = managedValue !== undefined;
    const enabled = isManaged ? managedValue !== false : saved[localKey] !== undefined && saved[localKey] !== false;
    const usageOff = saved.fsbTelemetryOptOut !== undefined && saved.fsbTelemetryOptOut !== false;
    const diagnosticsOff = saved.fsbFailureDiagnosticsOptOut !== undefined && saved.fsbFailureDiagnosticsOptOut !== false;
    const values = enabled ? forced : Object.freeze({
      fsbTelemetryOptOut: usageOff,
      fsbFailureDiagnosticsOptOut: usageOff || diagnosticsOff || globalThis.navigator?.globalPrivacyControl === true,
      fsbMcpSessionRecordingEnabled: saved.fsbMcpSessionRecordingEnabled !== false,
      fsbPageRecordingEnabled: saved.fsbPageRecordingEnabled !== false
    });
    return Object.freeze({
      enabled, managed: isManaged, values,
      failureDiagnosticsGeneration: saved[generationKey] ?? null,
      usageReportingSince: Number.isFinite(saved.fsbUsageReportingSince) ? saved.fsbUsageReportingSince : 0
    });
  }

  function publish() {
    const previous = current;
    current = snapshot();
    globalThis.FsbPlatform?.holdAutopilot?.(current.enabled);   // first: listeners read the caps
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
    privacyReadFailed = true;
    console.warn('[FSB] Could not read enterprise privacy settings', error);
    publish();
  }).then(() => {
    pending.length = 0;
  });

  // A storage write may be durable before Chrome delivers its change event.
  async function authorized(preferences, permits) {
    try {
      await ready;
      if (!permits(current)) return false;
      const [saved, policy] = await Promise.all([
        chrome.storage.local.get([localKey, 'fsbTelemetryOptOut', ...preferences]),
        chrome.storage.managed?.get(policyKey) ?? {}
      ]);
      return Boolean(saved && policy && permits(snapshot(saved, policy)) && permits(current));
    } catch {
      return false;
    }
  }

  function canReportFailures(expectedGeneration) {
    if (expectedGeneration !== null && (typeof expectedGeneration !== 'string' || !expectedGeneration)) return Promise.resolve(false);
    return authorized([generationKey, 'fsbFailureDiagnosticsOptOut'], state =>
      state?.values.fsbFailureDiagnosticsOptOut === false && state.failureDiagnosticsGeneration === expectedGeneration &&
      globalThis.navigator?.globalPrivacyControl !== true);
  }

  function canReportUsage(since) {
    return authorized(['fsbUsageReportingSince'], state =>
      state?.values.fsbTelemetryOptOut === false && state.usageReportingSince === since);
  }

  globalThis.FsbEnterpriseMode = Object.freeze({
    ready, forced, canReportFailures, canReportUsage,
    get current() { return current; },
    subscribe(listener) {
      listeners.add(listener);
      if (current) listener(current);
    }
  });
})();
