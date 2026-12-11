'use strict';

(function () {
  const USAGE = 'fsbTelemetryOptOut';
  const DIAGNOSTICS = 'fsbFailureDiagnosticsOptOut';

  function initPrivacyToggles() {
    const policy = globalThis.FsbEnterpriseMode;
    const enterprise = document.getElementById('fsbEnterpriseMode');
    const usage = document.getElementById(USAGE);
    const diagnostics = document.getElementById(DIAGNOSTICS);
    if (!policy || !enterprise || !usage || !diagnostics) return;
    const saving = new Set();
    let renderedEnterpriseState;

    function showStatus(input, key, fallback) {
      const note = document.getElementById(input.id + 'Status');
      note.hidden = !key;
      if (key) fsbUiLocale.fill(note, key, fallback);
      else note.textContent = '';
    }

    function render(state) {
      const enterpriseChanged = renderedEnterpriseState !== state.enabled;
      renderedEnterpriseState = state.enabled;
      const touched = new Set(globalThis.FSBSettingsSync?.inspect().touched || []);
      enterprise.checked = state.enabled;
      enterprise.disabled = state.managed || saving.has(enterprise);
      showStatus(enterprise, state.managed && 'enterprise_managed', 'Managed by your organization');
      for (const [key, value] of Object.entries(state.values)) {
        const input = document.getElementById(key);
        if (!input) continue;
        const blockedByUsage = key === DIAGNOSTICS && state.values.fsbTelemetryOptOut;
        const blockedByGpc = key === DIAGNOSTICS && globalThis.navigator?.globalPrivacyControl === true;
        input.disabled = state.enabled || blockedByUsage || blockedByGpc || saving.has(input);
        if (key === USAGE || key === DIAGNOSTICS) input.checked = !value;
        // Recording controls use Save. Unrelated privacy updates must keep
        // their draft values; entering or leaving Enterprise mode applies
        // the effective policy preferences instead.
        else if (state.enabled || enterpriseChanged || !touched.has(key)) input.checked = value;
        if (state.enabled && state.managed) showStatus(input, 'enterprise_managed', 'Managed by your organization');
        else if (state.enabled) showStatus(input, 'enterprise_controlled', 'Controlled by Enterprise mode');
        else if (blockedByGpc) showStatus(input, 'failure_diagnostics_gpc', 'Disabled by Global Privacy Control');
        else if (blockedByUsage) showStatus(input, 'failure_diagnostics_master', 'Disabled while usage reporting is off');
        else showStatus(input);
      }
    }

    function bind(input, write) {
      input.addEventListener('change', async () => {
        if (!policy.current || input.disabled) return;
        const checked = input.checked;
        saving.add(input);
        input.disabled = true;
        let failed = false;
        try {
          await write(checked);
        } catch (_error) {
          failed = true;
        } finally {
          saving.delete(input);
          render(policy.current);
        }
        if (failed) {
          const note = document.getElementById(input.id + 'Status');
          note.hidden = false;
          fsbUiLocale.markExact(note, 'FSB could not save that. Nothing changed.');
        }
      });
    }

    policy.subscribe(render);
    bind(enterprise, checked => chrome.storage.local.set({
      fsbEnterpriseMode: checked,
      fsbUsageReportingSince: Date.now(),
      fsbTelemetryQueue: [],
      fsbFailureDiagnosticsConsentGeneration: crypto.randomUUID()
    }));
    bind(usage, checked => globalThis.fsbInstallIdentity.setTelemetryOptOut(!checked));
    bind(diagnostics, checked => chrome.storage.local.set({
      fsbFailureDiagnosticsOptOut: !checked,
      fsbFailureDiagnosticsConsentGeneration: crypto.randomUUID()
    }));
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', initPrivacyToggles);
  else initPrivacyToggles();
})();
