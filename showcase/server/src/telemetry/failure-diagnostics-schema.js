// The wire format of failure reports. The extension release that sends them brings its own copy
// in extension/shared; the server then loads that one and this file goes away.
(() => {
  'use strict';

  const stages = new Set(['setup', 'connection', 'browser_action', 'effect_verification', 'task']);
  const tools = new Set(['click', 'type', 'screenshot', 'navigate', 'open_tab', 'close_tab',
    'read_page', 'snapshot', 'execute_js', 'provider', 'task', 'other']);
  const reasons = new Set(['target_not_found', 'target_not_ready', 'target_not_editable',
    'restricted_page', 'tab_ownership', 'active_tab_guard', 'invalid_arguments', 'permission_denied',
    'route_unavailable', 'bridge_unavailable', 'page_unresponsive', 'timeout', 'effect_uncertain',
    'debugger_busy', 'foreground_required', 'script_policy', 'provider_auth', 'provider_request',
    'provider_error', 'task_failed', 'unknown']);
  const recoveryStates = new Set(['confirmed', 'unverified', 'unknown']);
  const targetedTools = new Set(['click', 'type', 'read_page']);
  const targetMethods = new Set(['selector', 'reference', 'coordinates', 'other']);
  const rowFields = new Set(['stage', 'tool', 'reason', 'recovery', 'count', 'target_method', 'active_close_override']);
  const batchFields = new Set(['schema_version', 'fsb_version', 'failures']);
  const maxRows = 50;
  const maxCount = 65535;

  function onlyFields(value, fields) {
    return value !== null && typeof value === 'object' && !Array.isArray(value) &&
      Object.keys(value).every(key => fields.has(key));
  }

  function validRow(row) {
    if (!onlyFields(row, rowFields) ||
        !['stage', 'tool', 'reason', 'recovery', 'count'].every(key => Object.hasOwn(row, key)) ||
        !stages.has(row.stage) || !tools.has(row.tool) || !reasons.has(row.reason) ||
        !recoveryStates.has(row.recovery) || !Number.isSafeInteger(row.count) ||
        row.count < 1 || row.count > maxCount) return false;

    if (Object.hasOwn(row, 'target_method')) {
      return !Object.hasOwn(row, 'active_close_override') && targetedTools.has(row.tool) && targetMethods.has(row.target_method) &&
        (row.stage === 'browser_action' || row.stage === 'effect_verification');
    }
    return !Object.hasOwn(row, 'active_close_override') ||
      (row.tool === 'close_tab' && ['active_tab_guard', 'tab_ownership'].includes(row.reason) && typeof row.active_close_override === 'boolean');
  }

  function validateBatch(batch) {
    return onlyFields(batch, batchFields) && Object.keys(batch).length === batchFields.size &&
      batch.schema_version === 1 && typeof batch.fsb_version === 'string' &&
      /^(?:0|[1-9]\d{0,4})(?:\.(?:0|[1-9]\d{0,4})){0,3}$/.test(batch.fsb_version) &&
      batch.fsb_version.split('.').every(part => Number(part) <= 65535) &&
      Array.isArray(batch.failures) && batch.failures.length > 0 && batch.failures.length <= maxRows &&
      batch.failures.every(validRow);
  }

  const schema = Object.freeze({ maxRows, maxCount, validRow, validateBatch });
  if (typeof module === 'object' && module.exports) module.exports = schema;
  else globalThis.FsbFailureDiagnosticsSchema = schema;
})();
