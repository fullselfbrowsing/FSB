// The extension and the showcase server both validate with this file. A label
// must be listed here, and the server deployed, before any client sends it:
// one unknown label refuses the whole batch, and the sender has already
// dropped that batch from its queue.
(() => {
  'use strict';

  const stages = new Set(['setup', 'connection', 'browser_action', 'effect_verification', 'task']);
  const tools = new Set(['click', 'type', 'screenshot', 'navigate', 'open_tab', 'close_tab',
    'read_page', 'snapshot', 'execute_js', 'provider', 'task', 'other',
    // These split `other`, which 1.1.0 used for every tool not named above.
    'key', 'form_control', 'hover', 'scroll', 'wait', 'drag', 'upload', 'tab', 'sheet',
    'vault', 'capability', 'trigger', 'settings']);
  const reasons = new Set(['target_not_found', 'target_not_ready', 'target_not_editable',
    'restricted_page', 'tab_ownership', 'active_tab_guard', 'invalid_arguments', 'permission_denied',
    'route_unavailable', 'bridge_unavailable', 'page_unresponsive', 'timeout', 'effect_uncertain',
    'debugger_busy', 'foreground_required', 'script_policy', 'provider_auth', 'provider_request',
    'provider_error', 'task_failed', 'unknown',
    // The readiness check's five causes, which 1.1.0 reported as target_not_ready.
    'target_hidden', 'target_disabled', 'target_unstable', 'target_offscreen', 'target_obscured',
    // Causes that 1.1.0 reported as unknown, effect_uncertain or route_unavailable.
    'capture_failed', 'out_of_bounds', 'script_error', 'blocked_by_prompt', 'navigation_failed',
    'tab_unavailable', 'page_unavailable', 'limit_reached', 'no_effect', 'unexpected_error',
    // What a site's own API answered to a capability call (invoke_capability,
    // search_capabilities): the session was not signed in, the site refused or
    // failed, no usable answer came over the network, the site was limiting
    // requests, or the answer was not the data FSB expects from that site.
    'signed_out', 'site_error', 'network_error', 'rate_limited', 'response_invalid']);
  const recoveryStates = new Set(['confirmed', 'unverified', 'unknown']);
  const targetedTools = new Set(['click', 'type', 'read_page',
    'key', 'form_control', 'hover', 'scroll', 'wait', 'drag', 'upload']);
  const targetMethods = new Set(['selector', 'reference', 'coordinates', 'other']);
  const surfaces = new Set(['mcp', 'autopilot']);
  const platforms = new Set(['chrome', 'safari', 'android']);
  const channels = new Set(['store', 'development']);
  const requiredRowFields = ['stage', 'tool', 'reason', 'recovery', 'count'];
  const rowFields = new Set([...requiredRowFields, 'target_method', 'active_close_override', 'surface']);
  // 1.0.0, 1.1.0 and the phone send exactly these three.
  const requiredBatchFields = ['schema_version', 'fsb_version', 'failures'];
  const batchFields = new Set([...requiredBatchFields, 'platform', 'channel']);
  const maxRows = 50;
  const maxCount = 65535;

  function onlyFields(value, fields) {
    return value !== null && typeof value === 'object' && !Array.isArray(value) &&
      Object.keys(value).every(key => fields.has(key));
  }

  // A fault is one of the fixed words below and never part of the input, so a
  // receiver may count faults without keeping anything a sender wrote.
  function rowFault(row) {
    if (!onlyFields(row, rowFields) || !requiredRowFields.every(key => Object.hasOwn(row, key))) return 'row_fields';
    if (!stages.has(row.stage)) return 'row_stage';
    if (!tools.has(row.tool)) return 'row_tool';
    if (!reasons.has(row.reason)) return 'row_reason';
    if (!recoveryStates.has(row.recovery)) return 'row_recovery';
    if (!Number.isSafeInteger(row.count) || row.count < 1 || row.count > maxCount) return 'row_count';
    if (Object.hasOwn(row, 'surface') && !surfaces.has(row.surface)) return 'row_surface';

    // close_tab takes no target, so a row never carries both of these.
    if (Object.hasOwn(row, 'active_close_override') &&
        !(row.tool === 'close_tab' && ['active_tab_guard', 'tab_ownership'].includes(row.reason) &&
          typeof row.active_close_override === 'boolean' && !Object.hasOwn(row, 'target_method'))) return 'row_active_close_override';
    if (Object.hasOwn(row, 'target_method') &&
        !(targetedTools.has(row.tool) && targetMethods.has(row.target_method) &&
          (row.stage === 'browser_action' || row.stage === 'effect_verification'))) return 'row_target_method';
    return null;
  }

  function batchFault(batch) {
    if (!onlyFields(batch, batchFields) || !requiredBatchFields.every(key => Object.hasOwn(batch, key))) return 'batch_fields';
    if (batch.schema_version !== 1) return 'schema_version';
    if (typeof batch.fsb_version !== 'string' ||
        !/^(?:0|[1-9]\d{0,4})(?:\.(?:0|[1-9]\d{0,4})){0,3}$/.test(batch.fsb_version) ||
        !batch.fsb_version.split('.').every(part => Number(part) <= 65535)) return 'fsb_version';
    if (Object.hasOwn(batch, 'platform') && !platforms.has(batch.platform)) return 'platform';
    if (Object.hasOwn(batch, 'channel') && !channels.has(batch.channel)) return 'channel';
    if (!Array.isArray(batch.failures) || batch.failures.length < 1 || batch.failures.length > maxRows) return 'failures';
    for (const row of batch.failures) {
      const fault = rowFault(row);
      if (fault) return fault;
    }
    return null;
  }

  const validRow = row => rowFault(row) === null;
  const validateBatch = batch => batchFault(batch) === null;

  const schema = Object.freeze({ maxRows, maxCount, validRow, validateBatch, batchFault });
  if (typeof module === 'object' && module.exports) module.exports = schema;
  else globalThis.FsbFailureDiagnosticsSchema = schema;
})();
