// Background service worker for FSB

// Import configuration and AI integration modules
// Phase 269 / v0.9.69: install-identity.js MUST load FIRST so that any
// downstream module (analytics.js, telemetry collectors, MCP recorder)
// can call globalThis.fsbInstallIdentity.* synchronously at boot.
importScripts('utils/install-identity.js');
// Browser capabilities (FsbPlatform). While caps.builtInAI is false, Chrome
// runs MCP-only: no bar on the page and no built-in autopilot.
importScripts('utils/platform-adapter.js');
importScripts('utils/enterprise-mode.js');
importScripts('shared/failure-diagnostics-schema.js', 'utils/failure-diagnostics.js', 'utils/failure-classifier.js');
importScripts('config/config.js');
importScripts('config/init-config.js');
importScripts('config/secure-config.js');
// The user's AI provider keys, encrypted where they are saved (FsbProviderKeys).
importScripts('utils/provider-keys.js');
// Chrome lets page scripts read chrome.storage.local unless told otherwise.
// FSB's own get the settings they need from here (FsbPageSettingsHost).
importScripts('utils/page-settings-host.js');
FsbPageSettingsHost.closeStorage();
// Phase 9 FINT-13 -- activate FSB SurvivabilityAdapter (closes audit gap G2).
// Code-only activation. Set before chrome.runtime.onInstalled so the flag is
// observable from the first replay.
//
// The adapter module MUST be loaded here too -- setting the flag alone is a
// no-op unless globalThis.FsbLatticeRuntimeAdapter has been populated, which
// happens as a side effect of importing lattice-runtime-adapter.js.
importScripts('ai/lattice-runtime-adapter.js');
globalThis.FSB_LATTICE_RUNTIME_ADAPTER_ENABLED = true;
importScripts('ai/universal-provider.js');
importScripts('ai/tool-definitions.js');
// All FSB-owned chrome.debugger consumers share a per-tab FIFO lease. The
// capture engine is loaded before both MCP dispatch and autopilot execution.
importScripts('utils/cdp-lease.js');
importScripts('utils/visibility-lease.js');
importScripts('utils/debugger-sessions.js');
importScripts('utils/dialog-watch.js');
importScripts('utils/net-quiet.js');
importScripts('utils/screenshot-capture.js');
importScripts('utils/mcp-visual-session.js');
importScripts('utils/mcp-visual-session-lifecycle.js');
try { importScripts('utils/agent-cap-recommendation.js'); } catch (e) { console.error('[FSB] Failed to load agent-cap-recommendation.js:', e.message); }
try { importScripts('utils/agent-registry.js'); } catch (e) { console.error('[FSB] Failed to load agent-registry.js:', e.message); }
try { importScripts('utils/agent-tab-spawn-provenance.js'); } catch (e) { console.error('[FSB] Failed to load agent-tab-spawn-provenance.js:', e.message); }
try { importScripts('utils/delegation-providers.js'); } catch (e) { console.error('[FSB] Failed to load delegation-providers.js:', e.message); }
try { importScripts('utils/mcp-client-aliases.js'); } catch (e) { console.error('[FSB] Failed to load mcp-client-aliases.js:', e.message); }
try { importScripts('utils/mcp-agent-providers.js'); } catch (e) { console.error('[FSB] Failed to load mcp-agent-providers.js:', e.message); }
try { importScripts('utils/delegation-preflight.js'); } catch (e) { console.error('[FSB] Failed to load delegation-preflight.js:', e.message); }
try { importScripts('utils/native-host-install-command.js'); } catch (e) { console.error('[FSB] Failed to load native-host-install-command.js:', e.message); }
try { importScripts('utils/native-host-wake.js'); } catch (e) { console.error('[FSB] Failed to load native-host-wake.js:', e.message); }
try { importScripts('utils/delegation-consent.js'); } catch (e) { console.error('[FSB] Failed to load delegation-consent.js:', e.message); }
try { importScripts('utils/delegation-event-store.js'); } catch (e) { console.error('[FSB] Failed to load delegation-event-store.js:', e.message); }
try { importScripts('utils/delegation-controller.js'); } catch (e) { console.error('[FSB] Failed to load delegation-controller.js:', e.message); }
try { importScripts('utils/delegation-tab-seed.js'); } catch (e) { console.error('[FSB] Failed to load delegation-tab-seed.js:', e.message); }
// Phase 246 plan 01: agent-scoped tab resolver. Pure helper; consumes
// globalThis.fsbAgentRegistryInstance via getAgentTabs(agentId). Loaded
// AFTER the registry and BEFORE the dispatcher / bridge-client so those
// callers see globalThis.resolveAgentTabOrError at module-eval time.
try { importScripts('utils/agent-tab-resolver.js'); } catch (e) { console.error('[FSB] Failed to load agent-tab-resolver.js:', e.message); }
// Phase 243 plan 02 (BG-04): user-initiated nav emission helper. Pure
// module; no chrome.* dependency. The webNavigation.onCommitted listener
// at this file's line ~2464 calls FsbAgentNavEmission._maybeEmitUserNavigation.
try { importScripts('utils/agent-nav-emission.js'); } catch (e) { console.error('[FSB] Failed to load agent-nav-emission.js:', e.message); }
try { importScripts('utils/mcp-task-store.js'); } catch (e) { console.error('[FSB] Failed to load mcp-task-store.js:', e.message); }
// Phase 14 Plan 03 (v0.11.0): trigger survivability modules. trigger-store.js
// is the chrome.storage.session envelope store; trigger-lifecycle.js is the
// chrome.alarms lifecycle that calls FsbTriggerStore at load/runtime, so the
// store MUST be imported BEFORE the lifecycle (D-07 glue point 0). Wrapped in
// try/catch (mirroring mcp-task-store.js) so a load failure logs and the
// typeof FsbTriggerLifecycle guards at every call site make the glue inert.
// Phase 15 Plan 03 (v0.11.0): the fire-condition engine joins the load chain.
// LOAD ORDER (load-bearing): the value-extractor module (pure, no deps) loads
// BEFORE the trigger store so FsbValueExtractor is on the global; the trigger
// manager loads AFTER the store (its cap resolves FsbTriggerStore) and BEFORE
// the lifecycle (whose Phase-15 SEAM calls FsbTriggerManager.evaluate). Concrete
// order below: value-extractor -> trigger-store -> trigger-manager -> lifecycle.
try { importScripts('utils/value-extractor.js'); } catch (e) { console.error('[FSB] Failed to load value-extractor.js:', e.message); }
try { importScripts('utils/trigger-store.js'); } catch (e) { console.error('[FSB] Failed to load trigger-store.js:', e.message); }
try { importScripts('utils/trigger-manager.js'); } catch (e) { console.error('[FSB] Failed to load trigger-manager.js:', e.message); }
try { importScripts('utils/trigger-lifecycle.js'); } catch (e) { console.error('[FSB] Failed to load trigger-lifecycle.js:', e.message); }
// Phase 245 (v0.9.60): action-verification.js exports buildChangeReport /
// applyChangeReportSizeCap which the dispatcher calls from SW context after
// harvesting mutations from the page. capturePageState / startMutationHarvest
// remain DOM-bound but are not invoked here -- SW reaches them via
// chrome.scripting.executeScript injection inside wrapWithChangeReport.
try { importScripts('utils/action-verification.js'); } catch (e) { console.error('[FSB] Failed to load action-verification.js:', e.message); }
try { importScripts('utils/spreadsheet-record-redaction.js'); } catch (e) { console.error('[FSB] Failed to load spreadsheet-record-redaction.js:', e.message); }
try { importScripts('ws/mcp-tool-dispatcher.js'); } catch (e) { console.error('[FSB] Failed to load mcp-tool-dispatcher.js:', e.message); }
// Phase 270 / v0.9.69 -- price resolver. Must load BEFORE mcp-metrics-recorder
// so the recorder's try/catch can call globalThis.fsbMcpPricing.estimateMcpCost.
// (Phase 270 produced the module but did not wire the importScripts; Phase 271
// reconciliation #3 repairs the gap with this single line.)
try { importScripts('utils/mcp-pricing.js'); } catch (e) { console.error('[FSB] Failed to load mcp-pricing.js:', e.message); }
// Phase 271 / v0.9.69 -- MCP analytics chokepoint. Loaded AFTER pricing
// (it calls fsbMcpPricing) and AFTER mcp-tool-dispatcher.js (dispatcher hooks
// call globalThis.fsbMcpMetricsRecorder).
try { importScripts('utils/mcp-metrics-recorder.js'); } catch (e) { console.error('[FSB] Failed to load mcp-metrics-recorder.js:', e.message); }
// Session history owns the shared local-storage mutation chain. Load it before
// the MCP recorder so startup redaction can serialize with every history/log
// writer instead of racing a stale read-modify-write snapshot.
importScripts('utils/automation-logger.js');
// Durable Lattice-shaped MCP event journal. Loaded before replay and the
// recorder facade so both can discover its API lazily without a module cycle.
try { importScripts('utils/mcp-lattice-journal.js'); } catch (e) { console.error('[FSB] Failed to load mcp-lattice-journal.js:', e.message); }
try { importScripts('utils/mcp-session-export-port.js'); } catch (e) { console.error('[FSB] Failed to load mcp-session-export-port.js:', e.message); }
try { importScripts('utils/lattice-replay.js'); } catch (e) { console.error('[FSB] Failed to load lattice-replay.js:', e.message); }
// Quick 260707-7id -- MCP session recorder. Loaded AFTER the dispatcher,
// metrics recorder, and automation logger: the dispatcher's finally-block
// sibling hooks resolve the recorder lazily, while recorder startup can use the
// logger's storage mutation chain before any WS dispatch fires.
try { importScripts('utils/mcp-session-recorder.js'); } catch (e) { console.error('[FSB] Failed to load mcp-session-recorder.js:', e.message); }
// Page recordings for video-style session playback: local storage plus the
// host that records the tabs an automation session acts on. Loaded after the
// MCP recorder, whose redaction patterns and history lookups it reuses.
try { importScripts('utils/page-recording-store.js', 'utils/page-recorder-host.js'); } catch (e) { console.error('[FSB] Failed to load the page recorder:', e.message); }
// Phase 272 / v0.9.69 -- TelemetryCollector. Loaded AFTER mcp-metrics-recorder
// (collector reads the rows the recorder writes to fsbUsageData). The alarm
// handler in chrome.alarms.onAlarm + the install_announce setTimeout in
// chrome.runtime.onInstalled are wired below.
try { importScripts('utils/session-token-model.js', 'utils/task-accounting-store.js', 'utils/session-accounting.js'); } catch (e) { console.error('[FSB] Task telemetry unavailable:', e.message); }
try { importScripts('utils/telemetry-collector.js'); } catch (e) { console.error('[FSB] Failed to load telemetry-collector.js:', e.message); }
importScripts('utils/analytics.js');
importScripts('utils/keyboard-emulator.js');

// Overlay state builder for sendSessionStatus -> content script overlay
importScripts('utils/overlay-state.js');

// Toolbar action icon frames driven by the same overlay state
try { importScripts('utils/action-icon.js'); } catch (e) { console.error('[FSB] Failed to load action-icon.js:', e.message); }

// What the autopilot shows on the page: the bar's state, one entry per tab,
// and the conversations it shows (self.FsbHeadsUp; wired up as fsbHeadsUp).
importScripts('utils/conversation-log.js', 'utils/tab-conversations.js', 'utils/heads-up-controller.js');

// Voice input in the bar: which engine hears it, and what becomes of the words
// (self.FsbVoice; wired up as fsbVoice). The microphone is in the offscreen
// document (offscreen/voice-host.js). The free trial (self.FsbTrial) is one of
// its engines, and the provider of an install without a key (ai/loop-provider.js).
importScripts('utils/fsb-trial.js', 'utils/voice-models.js', 'utils/voice-transcribe.js', 'utils/voice-session.js');
// Safari has no such document: FSB's Mac app hears the microphone, and what
// finds the sentences in the sound runs in this worker (decision 0063). A
// failure here costs the mic, never the worker.
if (globalThis.FsbPlatform?.caps?.micHost === 'native') {
  try { importScripts('offscreen/voice-host.js'); } catch (e) { console.error('[FSB] Failed to load voice-host.js:', e.message); }
}

// Which tab of an autopilot run the user is shown: the one it works in, until
// the user goes elsewhere (self.FsbRunAttention; wired up as fsbRunAttention).
importScripts('utils/run-attention.js');

// MCP bridge client for local MCP server connection
try { importScripts('ws/mcp-bridge-client.js'); } catch (e) { console.error('[FSB] Failed to load mcp-bridge-client.js:', e.message); }

// The secret values FSB filled into each tab, in memory only, so its tools'
// results and screenshots leave them out (self.fsbSecretRegistry). Loaded
// on its own, so it is there even if the vault below fails to load.
try { importScripts('vault/secret-registry.js'); } catch (e) { console.error('[FSB] Failed to load secret-registry.js:', e.message); }

// The FSB vault: its libraries, then its modules, in one load. xmldom must
// come before kdbxweb, which looks for it as it loads (the worker has no
// DOMParser). vault-service.js sets self.fsbVault and vault-fill.js
// self.fsbVaultFill; if anything here fails, they are missing and every
// vault call answers vault_unavailable.
try {
  importScripts(
    'lib/xmldom.min.js',
    'lib/kdbxweb.min.js',
    'lib/argon2.min.js',
    'vault/site-match.js',
    'vault/totp.js',
    'vault/vault-model.js',
    'vault/kdbx-engine.js',
    'vault/vault-store.js',
    'vault/vault-keys.js',
    'vault/vault-service.js',
    'vault/vault-fill.js'
  );
} catch (e) {
  console.error('[FSB] Failed to load the vault:', e.message);
}

// Native registration detection is advisory only. The helper installs its
// native-port listeners synchronously, sends no message, and closes on its own
// short timer. This promise is deliberately independent from SW bootstrap.
try {
  if (globalThis.FsbNativeHostWake
      && typeof globalThis.FsbNativeHostWake.probePresence === 'function') {
    Promise.resolve(globalThis.FsbNativeHostWake.probePresence()).catch(() => {});
  }
} catch (_error) { /* optional native host remains silent at boot */ }

let fsbMcpCompatibilityRefreshPromise = null;
let fsbMcpCompatibilityPairingStatus = null;

function fsbGetMcpCompatibilityProviders() {
  const providers = globalThis.FsbMcpAgentProviders;
  if (!providers
      || typeof providers.read !== 'function'
      || typeof providers.validateCompatibilitySnapshot !== 'function'
      || typeof providers.replaceCompatibility !== 'function'
      || typeof providers.getMergedClients !== 'function') {
    throw new Error('MCP client inventory helper unavailable');
  }
  return providers;
}

async function fsbReadMergedMcpClients(providers) {
  const registry = globalThis.fsbAgentRegistryInstance;
  const liveRecords = registry && typeof registry.listAgents === 'function'
    ? await Promise.resolve(registry.listAgents())
    : [];
  return await providers.getMergedClients(liveRecords);
}

async function fsbReadMcpCompatibilityFallbackOutcome(providers) {
  try {
    const envelope = await providers.read();
    const cached = envelope && Object.prototype.hasOwnProperty.call(envelope, 'compatibility')
      ? providers.validateCompatibilitySnapshot(envelope.compatibility)
      : null;
    return cached ? 'stale' : 'unavailable';
  } catch (_error) {
    return 'unavailable';
  }
}

async function fsbReadCachedMcpClients(providers = fsbGetMcpCompatibilityProviders()) {
  const refreshOutcome = await fsbReadMcpCompatibilityFallbackOutcome(providers);
  const clients = await fsbReadMergedMcpClients(providers);
  return {
    clients,
    refreshOutcome,
    compatibilityExpiresAt: refreshOutcome === 'stale'
      ? fsbReadMcpCompatibilityExpiryAt(providers, clients)
      : null
  };
}

function fsbCompatibilityOwnDataValue(value, key) {
  if (!value || typeof value !== 'object') return undefined;
  try {
    const descriptor = Object.getOwnPropertyDescriptor(value, key);
    return descriptor && Object.prototype.hasOwnProperty.call(descriptor, 'value')
      ? descriptor.value
      : undefined;
  } catch (_error) {
    return undefined;
  }
}

function fsbCopyCompatibilityDataRecord(value) {
  const copy = {};
  if (!value || typeof value !== 'object' || Array.isArray(value)) return copy;
  try {
    Object.keys(value).forEach((key) => {
      const descriptor = Object.getOwnPropertyDescriptor(value, key);
      if (!descriptor || !Object.prototype.hasOwnProperty.call(descriptor, 'value')) return;
      Object.defineProperty(copy, key, {
        value: descriptor.value,
        writable: true,
        enumerable: true,
        configurable: true
      });
    });
  } catch (_error) { /* return only the safely copied fields */ }
  return copy;
}

function fsbReadMcpCompatibilityExpiryAt(providers, clients) {
  const maxAge = fsbCompatibilityOwnDataValue(providers, 'COMPATIBILITY_MAX_AGE_MS');
  const canonical = globalThis.FsbDelegationProviders;
  if (!canonical
      || typeof canonical.ids !== 'function'
      || !Number.isSafeInteger(maxAge)
      || maxAge <= 0) return null;
  const expirations = [];
  for (const providerId of canonical.ids()) {
    const row = fsbCompatibilityOwnDataValue(clients, providerId);
    const compatibility = fsbCompatibilityOwnDataValue(row, 'compatibility');
    const status = fsbCompatibilityOwnDataValue(compatibility, 'status');
    const reason = fsbCompatibilityOwnDataValue(compatibility, 'reason');
    const checkedAt = fsbCompatibilityOwnDataValue(compatibility, 'checkedAt');
    const runnable = providerId === 'grok-build'
      ? status === 'supported' && reason === 'capability_verified'
      : (status === 'supported' && reason === 'within_tested_range')
        || (status === 'degraded' && reason === 'newer_than_tested_range');
    if (runnable
        && Number.isSafeInteger(checkedAt)
        && checkedAt >= 0
        && checkedAt <= Number.MAX_SAFE_INTEGER - maxAge) {
      expirations.push(checkedAt + maxAge);
    }
  }
  return expirations.length > 0 ? Math.min(...expirations) : null;
}

function fsbProjectStaleMcpClients(clients) {
  const projected = {};
  if (!clients || typeof clients !== 'object' || Array.isArray(clients)) return projected;
  const canonical = globalThis.FsbDelegationProviders;
  let canonicalIds = [];
  try {
    canonicalIds = canonical && typeof canonical.ids === 'function'
      ? canonical.ids()
      : [];
  } catch (_error) { /* no canonical rows can be projected */ }
  try {
    Object.keys(clients).forEach((providerId) => {
      const row = fsbCompatibilityOwnDataValue(clients, providerId);
      let nextRow = row;
      if (canonicalIds.indexOf(providerId) === -1) {
        Object.defineProperty(projected, providerId, {
          value: nextRow,
          writable: true,
          enumerable: true,
          configurable: true
        });
        return;
      }
      const compatibility = fsbCompatibilityOwnDataValue(row, 'compatibility');
      const status = fsbCompatibilityOwnDataValue(compatibility, 'status');
      const reason = fsbCompatibilityOwnDataValue(compatibility, 'reason');
      const checkedAt = fsbCompatibilityOwnDataValue(compatibility, 'checkedAt');
      nextRow = fsbCopyCompatibilityDataRecord(row);
      nextRow.authState = 'unknown';
      delete nextRow.acceptedIdentity;
      const runnable = providerId === 'grok-build'
        ? status === 'supported' && reason === 'capability_verified'
        : (status === 'supported' && reason === 'within_tested_range')
          || (status === 'degraded' && reason === 'newer_than_tested_range');
      if (runnable
          && Number.isSafeInteger(checkedAt)
          && checkedAt >= 0) {
        nextRow.compatibility = {
          status: 'degraded',
          reason: 'evidence_stale',
          checkedAt
        };
      }
      Object.defineProperty(projected, providerId, {
        value: nextRow,
        writable: true,
        enumerable: true,
        configurable: true
      });
    });
  } catch (_error) { /* return only the safely projected rows */ }
  return projected;
}

async function fsbReadStaleMcpClientFallback(providers) {
  const fallback = await fsbReadCachedMcpClients(providers);
  if (fallback.refreshOutcome !== 'stale') return fallback;
  return {
    clients: fsbProjectStaleMcpClients(fallback.clients),
    refreshOutcome: 'stale',
    compatibilityExpiresAt: null
  };
}

function fsbMcpBridgeIsPaired() {
  if (typeof mcpBridgeClient === 'undefined'
      || !mcpBridgeClient
      || typeof mcpBridgeClient.getState !== 'function'
      || typeof mcpBridgeClient.requestAdapterCompatibility !== 'function') return false;
  const state = mcpBridgeClient.getState();
  return !!state && state.pairingStatus === 'paired';
}

function fsbRefreshMcpCompatibility() {
  if (fsbMcpCompatibilityRefreshPromise) return fsbMcpCompatibilityRefreshPromise;

  const run = async () => {
    const providers = fsbGetMcpCompatibilityProviders();
    if (fsbMcpBridgeIsPaired()) {
      try {
        const response = await mcpBridgeClient.requestAdapterCompatibility();
        const validated = providers.validateCompatibilitySnapshot(response);
        if (!validated) throw new Error('Invalid MCP adapter compatibility response');
        await providers.replaceCompatibility(validated);
        const clients = await fsbReadMergedMcpClients(providers);
        return {
          clients,
          refreshOutcome: 'refreshed',
          compatibilityExpiresAt: fsbReadMcpCompatibilityExpiryAt(providers, clients)
        };
      } catch (_error) {
        // Preserve and project only the last durable cache below.
      }
    }

    return await fsbReadStaleMcpClientFallback(providers);
  };

  let tracked;
  tracked = run().finally(() => {
    if (fsbMcpCompatibilityRefreshPromise === tracked) {
      fsbMcpCompatibilityRefreshPromise = null;
    }
  });
  fsbMcpCompatibilityRefreshPromise = tracked;
  return tracked;
}

function fsbObserveMcpCompatibilityPairing(status) {
  if (status === fsbMcpCompatibilityPairingStatus) return;
  fsbMcpCompatibilityPairingStatus = status;
  if (status !== 'paired') return;
  fsbRefreshMcpCompatibility().catch(() => { /* silent best-effort cold refresh */ });
}

try {
  if (typeof mcpBridgeClient !== 'undefined'
      && mcpBridgeClient
      && typeof mcpBridgeClient.addPairingStatusObserver === 'function') {
    mcpBridgeClient.addPairingStatusObserver(fsbObserveMcpCompatibilityPairing);
  }
} catch (_error) { /* optional bridge dependency */ }

function armMcpBridge(reason) {
  try {
    if (typeof mcpBridgeClient === 'undefined' || !mcpBridgeClient) return;
    mcpBridgeClient.recordWake?.(reason);
    mcpBridgeClient.connect();
  } catch (error) {
    console.error('[FSB] MCP bridge arm failed', error.message || String(error));
  }
}

armMcpBridge('service-worker-evaluated');

// Phase 211-03 diagnostic logging: load the ring buffer BEFORE redactForLog so
// that rateLimitedWarn sees globalThis.fsbDiagnostics on first call. The drift
// pre-throttle then loads after both dependencies and before runtime consumers.
try { importScripts('utils/diagnostics-ring-buffer.js'); } catch (e) { console.error('[FSB] Failed to load diagnostics-ring-buffer.js:', e.message); }
try { importScripts('utils/redactForLog.js'); } catch (e) { console.error('[FSB] Failed to load redactForLog.js:', e.message); }
try { importScripts('utils/agent-protocol-drift-diagnostics.js'); } catch (e) { console.error('[FSB] Failed to load agent-protocol-drift-diagnostics.js:', e.message); }

// Phase 26 Plan 01 (v0.9.99 CAP-01/CAP-05): Native Capability Catalog Wall-1
// data spine. The three vendored libraries load FIRST so their classic-script
// globals (lowercase `jmespath`, `MiniSearch`, `CfworkerJsonSchema`) exist
// before the recipe-schema module's typeof-guarded accessors read them; the
// recipe-schema module loads AFTER (it calls CfworkerJsonSchema.Validator only
// at validateRecipe runtime). Concrete order: jmespath -> minisearch ->
// cfworker-json-schema -> capability-recipe-schema. minisearch is vendored now
// per CAP-05 but not wired until Phase 28 (search). cfworker-json-schema is the
// eval-free IIFE-bundled JSON Schema validator (a top-level import/export is a
// SyntaxError under importScripts in a classic service worker, so it MUST be
// IIFE-bundled, not vendored raw). Each wrapped in try/catch like the
// diagnostics loads above; these edits stay additive (manifest and
// permissions unchanged; background.js is byte-frozen as an esbuild input).
try { importScripts('lib/jmespath.min.js'); } catch (e) { console.error('[FSB] Failed to load jmespath.min.js:', e.message); }
try { importScripts('lib/minisearch.min.js'); } catch (e) { console.error('[FSB] Failed to load minisearch.min.js:', e.message); }
try { importScripts('lib/cfworker-json-schema.min.js'); } catch (e) { console.error('[FSB] Failed to load cfworker-json-schema.min.js:', e.message); }
try { importScripts('utils/capability-recipe-schema.js'); } catch (e) { console.error('[FSB] Failed to load capability-recipe-schema.js:', e.message); }

// Phase 26 Plan 02 (v0.9.99 CAP-02/CAP-03): the bundled interpreter family.
// Loaded AFTER the Plan 01 lib + schema block (the libs and the recipe-schema
// module are already on the global). Concrete order: capability-auth-strategies
// (the frozen enum->handler registry) BEFORE capability-interpreter (which reads
// FsbCapabilityAuthStrategies.bindAuthStrategy and FsbCapabilityRecipeSchema.
// validateRecipe at interpretRecipe runtime). The interpreter validates + binds
// and emits a bound request spec, stopping before the network (D-11; the
// authenticated request is Phase 27). Additive only (D-05; background.js is
// byte-frozen as an esbuild input).
try { importScripts('utils/capability-auth-strategies.js'); } catch (e) { console.error('[FSB] Failed to load capability-auth-strategies.js:', e.message); }
try { importScripts('utils/capability-interpreter.js'); } catch (e) { console.error('[FSB] Failed to load capability-interpreter.js:', e.message); }

// Phase 27 Plan 02 (v0.9.99 FETCH-01..05): the MAIN-world authenticated fetch
// spine. Loaded LAST of the capability family -- AFTER capability-interpreter.js
// (so FsbCapabilityInterpreter.getFSBJmespath exists for executeBoundSpec's
// service-worker-side extract) and AFTER jmespath.min.js. mcp-task-store.js loads
// far earlier (~line 34), so globalThis.FsbMcpTaskStore is already present for the
// resume-sidecar write. Additive only (D-05; background.js is byte-frozen as an
// esbuild input; no manifest/permission change).
try { importScripts('utils/capability-fetch.js'); } catch (e) { console.error('[FSB] Failed to load capability-fetch.js:', e.message); }
// The bound-read dispatcher checks each request with the same matcher that the
// page kit applies inside the selected page.
try { importScripts('utils/capability-page-kit.js'); } catch (e) { console.error('[FSB] Failed to load capability-page-kit.js:', e.message); }
try { importScripts('utils/capability-bound-read.js'); } catch (e) { console.error('[FSB] Failed to load capability-bound-read.js:', e.message); }

// Phase 28 Plan 01 (v0.9.99 SURF-04/SURF-01/D-16): the capability-search index +
// its build-time catalog. Loaded LAST of the capability family. Order is
// load-bearing: minisearch.min.js (the MiniSearch global, line ~120) AND
// catalog/recipe-index.generated.js (the FsbRecipeIndex catalog global, generated
// by scripts/package-extension.mjs) must BOTH precede capability-search.js, which
// reads them. recipe-index.generated.js is absent in a dev tree until a packaged
// build runs -> the try/catch tolerates its absence (the module degrades to an
// empty catalog). Additive only (D-05; background.js is byte-frozen as an esbuild
// input; no manifest/permission change).
try { importScripts('catalog/recipe-index.generated.js'); } catch (e) { console.error('[FSB] Failed to load recipe-index.generated.js:', e.message); }
try { importScripts('utils/capability-search.js'); } catch (e) { console.error('[FSB] Failed to load capability-search.js:', e.message); }
// Build-or-restore the capability-search index at service-worker startup (D-05).
// async + non-blocking; a typeof guard tolerates a missing module so a load
// failure above never throws at boot.
try {
  if (typeof FsbCapabilitySearch !== 'undefined' && FsbCapabilitySearch && typeof FsbCapabilitySearch.buildOrRestore === 'function') {
    FsbCapabilitySearch.buildOrRestore();
  }
} catch (e) { console.error('[FSB] capability-search buildOrRestore failed at startup:', e.message); }

// Phase 29 Plan 02 (v0.9.99 CAT-01): the tiered-router engine -- the catalog
// (slug->tier registry) then the router (tier dispatch + typed fall-through),
// loaded LAST of the capability family. Order is load-bearing: the catalog reads
// FsbCapabilitySearch.getRecipeBySlug (the T1b recipe source, D-04) so it MUST
// follow capability-search.js; the router reads FsbCapabilityCatalog so it MUST
// follow the catalog. This is the engine both front doors share (INV-02; the MCP
// dispatcher + autopilot reroutes are Plans 03/04). Additive only (D-05;
// background.js is byte-frozen as an esbuild input; no manifest/permission change).
// Phase 32 (HEAL-01/HEAL-02/HEAL-04, D-16): the eval-free recipe-rot classifier the
// router calls after executeBoundSpec (broken -> RECIPE_DOM_FALLBACK_PENDING). Pure
// (no chrome.*, no network); reaches the jmespath engine via the interpreter loaded
// above. MUST precede capability-router.js so FsbCapabilityRotDetector is published
// before the router's post-fetch classify hook runs.
try { importScripts('utils/capability-rot-detector.js'); } catch (e) { console.error('[FSB] Failed to load capability-rot-detector.js:', e.message); }
try { importScripts('utils/capability-observation.js'); } catch (e) { console.error('[FSB] Failed to load capability-observation.js:', e.message); }
try { importScripts('utils/capability-catalog.js'); } catch (e) { console.error('[FSB] Failed to load capability-catalog.js:', e.message); }
try { importScripts('utils/google-sheets-session.js'); } catch (e) { console.error('[FSB] Failed to load google-sheets-session.js:', e.message); }
try { importScripts('utils/capability-router.js'); } catch (e) { console.error('[FSB] Failed to load capability-router.js:', e.message); }

// Phase 29 Plan 03 (v0.9.99 CAT-02): the bundled-head T1a handler modules. These
// are reviewed CODE (catalog/handlers/*.js), copied under extension/catalog/handlers/
// by scripts/package-extension.mjs; in a dev tree the path resolves directly. They
// MUST load AFTER capability-catalog.js -- each handler self-registers its slugs into
// FsbCapabilityCatalog at load, and the explicit seedHeadHandlers() pass below
// re-asserts the head from the catalog's authoritative manifest (defense-in-depth).
// Each line is independently try/catch'd so an absent handler degrades to that slug
// routing to RECIPE_NOT_FOUND (never a load crash). github.notifications stays a T1b
// recipe; these add the github.issues.* / slack.* / notion.* T1a head.
try { importScripts('catalog/handlers/github.js'); } catch (e) { console.error('[FSB] Failed to load handlers/github.js:', e.message); }
try { importScripts('catalog/handlers/slack.js'); } catch (e) { console.error('[FSB] Failed to load handlers/slack.js:', e.message); }
try { importScripts('catalog/handlers/notion.js'); } catch (e) { console.error('[FSB] Failed to load handlers/notion.js:', e.message); }
// Phase 40 (DEPTH-01): the GitLab READ head (gitlab.com/api/v4). Independent
// try/catch so an absent handler degrades to RECIPE_NOT_FOUND, never a load crash.
try { importScripts('catalog/handlers/gitlab.js'); } catch (e) { console.error('[FSB] Failed to load handlers/gitlab.js:', e.message); }
try { importScripts('catalog/handlers/netlify.js'); } catch (e) { console.error('[FSB] Failed to load handlers/netlify.js:', e.message); }
try { importScripts('catalog/handlers/bitbucket.js'); } catch (e) { console.error('[FSB] Failed to load handlers/bitbucket.js:', e.message); }
try { importScripts('catalog/handlers/jira.js'); } catch (e) { console.error('[FSB] Failed to load handlers/jira.js:', e.message); }
try { importScripts('catalog/handlers/confluence.js'); } catch (e) { console.error('[FSB] Failed to load handlers/confluence.js:', e.message); }
try { importScripts('catalog/handlers/circleci.js'); } catch (e) { console.error('[FSB] Failed to load handlers/circleci.js:', e.message); }
try { importScripts('catalog/handlers/vercel.js'); } catch (e) { console.error('[FSB] Failed to load handlers/vercel.js:', e.message); }
try { importScripts('catalog/handlers/retool.js'); } catch (e) { console.error('[FSB] Failed to load handlers/retool.js:', e.message); }
try { importScripts('catalog/handlers/asana.js'); } catch (e) { console.error('[FSB] Failed to load handlers/asana.js:', e.message); }
try { importScripts('catalog/handlers/shortcut.js'); } catch (e) { console.error('[FSB] Failed to load handlers/shortcut.js:', e.message); }
try { importScripts('catalog/handlers/leetcode.js'); } catch (e) { console.error('[FSB] Failed to load handlers/leetcode.js:', e.message); }
try { importScripts('catalog/handlers/wikipedia.js'); } catch (e) { console.error('[FSB] Failed to load handlers/wikipedia.js:', e.message); }
try { importScripts('catalog/handlers/hackernews.js'); } catch (e) { console.error('[FSB] Failed to load handlers/hackernews.js:', e.message); }
try { importScripts('catalog/handlers/reddit.js'); } catch (e) { console.error('[FSB] Failed to load handlers/reddit.js:', e.message); }
try { importScripts('catalog/handlers/npm.js'); } catch (e) { console.error('[FSB] Failed to load handlers/npm.js:', e.message); }
try { importScripts('catalog/handlers/yelp.js'); } catch (e) { console.error('[FSB] Failed to load handlers/yelp.js:', e.message); }
try { importScripts('catalog/handlers/tripadvisor.js'); } catch (e) { console.error('[FSB] Failed to load handlers/tripadvisor.js:', e.message); }
try { importScripts('catalog/handlers/zillow.js'); } catch (e) { console.error('[FSB] Failed to load handlers/zillow.js:', e.message); }
try { importScripts('catalog/handlers/redfin.js'); } catch (e) { console.error('[FSB] Failed to load handlers/redfin.js:', e.message); }
try { importScripts('catalog/handlers/bsky.js'); } catch (e) { console.error('[FSB] Failed to load handlers/bsky.js:', e.message); }
try { importScripts('catalog/handlers/mastodon.js'); } catch (e) { console.error('[FSB] Failed to load handlers/mastodon.js:', e.message); }
try { importScripts('catalog/handlers/meticulous.js'); } catch (e) { console.error('[FSB] Failed to load handlers/meticulous.js:', e.message); }
try { importScripts('catalog/handlers/stripe.js'); } catch (e) { console.error('[FSB] Failed to load handlers/stripe.js:', e.message); }
try { importScripts('catalog/handlers/coinbase.js'); } catch (e) { console.error('[FSB] Failed to load handlers/coinbase.js:', e.message); }
try { importScripts('catalog/handlers/carta.js'); } catch (e) { console.error('[FSB] Failed to load handlers/carta.js:', e.message); }
try { importScripts('catalog/handlers/x.js'); } catch (e) { console.error('[FSB] Failed to load handlers/x.js:', e.message); }
try { importScripts('catalog/handlers/instagram.js'); } catch (e) { console.error('[FSB] Failed to load handlers/instagram.js:', e.message); }
try { importScripts('catalog/handlers/tiktok.js'); } catch (e) { console.error('[FSB] Failed to load handlers/tiktok.js:', e.message); }
try { importScripts('catalog/handlers/facebook.js'); } catch (e) { console.error('[FSB] Failed to load handlers/facebook.js:', e.message); }
try { importScripts('catalog/handlers/threads.js'); } catch (e) { console.error('[FSB] Failed to load handlers/threads.js:', e.message); }
try { importScripts('catalog/handlers/stackoverflow.js'); } catch (e) { console.error('[FSB] Failed to load handlers/stackoverflow.js:', e.message); }
try { importScripts('catalog/handlers/cloudflare.js'); } catch (e) { console.error('[FSB] Failed to load handlers/cloudflare.js:', e.message); }
try { importScripts('catalog/handlers/terraform.js'); } catch (e) { console.error('[FSB] Failed to load handlers/terraform.js:', e.message); }
try { importScripts('catalog/handlers/twilio.js'); } catch (e) { console.error('[FSB] Failed to load handlers/twilio.js:', e.message); }
try { importScripts('catalog/handlers/tumblr.js'); } catch (e) { console.error('[FSB] Failed to load handlers/tumblr.js:', e.message); }
try { importScripts('catalog/handlers/priceline.js'); } catch (e) { console.error('[FSB] Failed to load handlers/priceline.js:', e.message); }
try { importScripts('catalog/handlers/airbnb.js'); } catch (e) { console.error('[FSB] Failed to load handlers/airbnb.js:', e.message); }
try { importScripts('catalog/handlers/airtable.js'); } catch (e) { console.error('[FSB] Failed to load handlers/airtable.js:', e.message); }
try { importScripts('catalog/handlers/aws.js'); } catch (e) { console.error('[FSB] Failed to load handlers/aws.js:', e.message); }
try { importScripts('catalog/handlers/gcloud.js'); } catch (e) { console.error('[FSB] Failed to load handlers/gcloud.js:', e.message); }
try { importScripts('catalog/handlers/expedia.js'); } catch (e) { console.error('[FSB] Failed to load handlers/expedia.js:', e.message); }
try { importScripts('catalog/handlers/booking.js'); } catch (e) { console.error('[FSB] Failed to load handlers/booking.js:', e.message); }
try { importScripts('catalog/handlers/stubhub.js'); } catch (e) { console.error('[FSB] Failed to load handlers/stubhub.js:', e.message); }
try { importScripts('catalog/handlers/kayak.js'); } catch (e) { console.error('[FSB] Failed to load handlers/kayak.js:', e.message); }
try { importScripts('catalog/handlers/opentable.js'); } catch (e) { console.error('[FSB] Failed to load handlers/opentable.js:', e.message); }
try { importScripts('catalog/handlers/mongodb.js'); } catch (e) { console.error('[FSB] Failed to load handlers/mongodb.js:', e.message); }
try { importScripts('catalog/handlers/snowflake.js'); } catch (e) { console.error('[FSB] Failed to load handlers/snowflake.js:', e.message); }
try { importScripts('catalog/handlers/cockroachdb.js'); } catch (e) { console.error('[FSB] Failed to load handlers/cockroachdb.js:', e.message); }
try { importScripts('catalog/handlers/clickhouse.js'); } catch (e) { console.error('[FSB] Failed to load handlers/clickhouse.js:', e.message); }
try { importScripts('catalog/handlers/temporal.js'); } catch (e) { console.error('[FSB] Failed to load handlers/temporal.js:', e.message); }
try { importScripts('catalog/handlers/msword.js'); } catch (e) { console.error('[FSB] Failed to load handlers/msword.js:', e.message); }
try { importScripts('catalog/handlers/excel.js'); } catch (e) { console.error('[FSB] Failed to load handlers/excel.js:', e.message); }
try { importScripts('catalog/handlers/pinterest.js'); } catch (e) { console.error('[FSB] Failed to load handlers/pinterest.js:', e.message); }
try { importScripts('catalog/handlers/starbucks.js'); } catch (e) { console.error('[FSB] Failed to load handlers/starbucks.js:', e.message); }
try { importScripts('catalog/handlers/medium.js'); } catch (e) { console.error('[FSB] Failed to load handlers/medium.js:', e.message); }
try { importScripts('catalog/handlers/dominos.js'); } catch (e) { console.error('[FSB] Failed to load handlers/dominos.js:', e.message); }
try { importScripts('catalog/handlers/whatsapp.js'); } catch (e) { console.error('[FSB] Failed to load handlers/whatsapp.js:', e.message); }
try { importScripts('catalog/handlers/telegram.js'); } catch (e) { console.error('[FSB] Failed to load handlers/telegram.js:', e.message); }
try { importScripts('catalog/handlers/amplitude.js'); } catch (e) { console.error('[FSB] Failed to load handlers/amplitude.js:', e.message); }
try { importScripts('catalog/handlers/newrelic.js'); } catch (e) { console.error('[FSB] Failed to load handlers/newrelic.js:', e.message); }
try { importScripts('catalog/handlers/grafana.js'); } catch (e) { console.error('[FSB] Failed to load handlers/grafana.js:', e.message); }
try { importScripts('catalog/handlers/datadog.js'); } catch (e) { console.error('[FSB] Failed to load handlers/datadog.js:', e.message); }
try { importScripts('catalog/handlers/posthog.js'); } catch (e) { console.error('[FSB] Failed to load handlers/posthog.js:', e.message); }
try { importScripts('catalog/handlers/chipotle.js'); } catch (e) { console.error('[FSB] Failed to load handlers/chipotle.js:', e.message); }
try { importScripts('catalog/handlers/pandaexpress.js'); } catch (e) { console.error('[FSB] Failed to load handlers/pandaexpress.js:', e.message); }
try { importScripts('catalog/handlers/grubhub.js'); } catch (e) { console.error('[FSB] Failed to load handlers/grubhub.js:', e.message); }
try { importScripts('catalog/handlers/costco.js'); } catch (e) { console.error('[FSB] Failed to load handlers/costco.js:', e.message); }
try { importScripts('catalog/handlers/instacart.js'); } catch (e) { console.error('[FSB] Failed to load handlers/instacart.js:', e.message); }
try { importScripts('catalog/handlers/ubereats.js'); } catch (e) { console.error('[FSB] Failed to load handlers/ubereats.js:', e.message); }
try { importScripts('catalog/handlers/uber.js'); } catch (e) { console.error('[FSB] Failed to load handlers/uber.js:', e.message); }
try { importScripts('catalog/handlers/doordash.js'); } catch (e) { console.error('[FSB] Failed to load handlers/doordash.js:', e.message); }
try { importScripts('catalog/handlers/lyft.js'); } catch (e) { console.error('[FSB] Failed to load handlers/lyft.js:', e.message); }
try { importScripts('catalog/handlers/lucid.js'); } catch (e) { console.error('[FSB] Failed to load handlers/lucid.js:', e.message); }
try { importScripts('catalog/handlers/linear.js'); } catch (e) { console.error('[FSB] Failed to load handlers/linear.js:', e.message); }
try { importScripts('catalog/handlers/linkedin.js'); } catch (e) { console.error('[FSB] Failed to load handlers/linkedin.js:', e.message); }
try { importScripts('catalog/handlers/clickup.js'); } catch (e) { console.error('[FSB] Failed to load handlers/clickup.js:', e.message); }
try { importScripts('catalog/handlers/discord.js'); } catch (e) { console.error('[FSB] Failed to load handlers/discord.js:', e.message); }
try { importScripts('catalog/handlers/target.js'); } catch (e) { console.error('[FSB] Failed to load handlers/target.js:', e.message); }
try { importScripts('catalog/handlers/walmart.js'); } catch (e) { console.error('[FSB] Failed to load handlers/walmart.js:', e.message); }
try { importScripts('catalog/handlers/amazon.js'); } catch (e) { console.error('[FSB] Failed to load handlers/amazon.js:', e.message); }
try { importScripts('catalog/handlers/ebay.js'); } catch (e) { console.error('[FSB] Failed to load handlers/ebay.js:', e.message); }
try { importScripts('catalog/handlers/homedepot.js'); } catch (e) { console.error('[FSB] Failed to load handlers/homedepot.js:', e.message); }
try { importScripts('catalog/handlers/etsy.js'); } catch (e) { console.error('[FSB] Failed to load handlers/etsy.js:', e.message); }
try { importScripts('catalog/handlers/hack2hire.js'); } catch (e) { console.error('[FSB] Failed to load handlers/hack2hire.js:', e.message); }
try { importScripts('catalog/handlers/chatgpt.js'); } catch (e) { console.error('[FSB] Failed to load handlers/chatgpt.js:', e.message); }
try { importScripts('catalog/handlers/claude.js'); } catch (e) { console.error('[FSB] Failed to load handlers/claude.js:', e.message); }
try { importScripts('catalog/handlers/minimax.js'); } catch (e) { console.error('[FSB] Failed to load handlers/minimax.js:', e.message); }
try { importScripts('catalog/handlers/gemini.js'); } catch (e) { console.error('[FSB] Failed to load handlers/gemini.js:', e.message); }
try { importScripts('catalog/handlers/ganalytics.js'); } catch (e) { console.error('[FSB] Failed to load handlers/ganalytics.js:', e.message); }
try { importScripts('catalog/handlers/figma.js'); } catch (e) { console.error('[FSB] Failed to load handlers/figma.js:', e.message); }
try { importScripts('catalog/handlers/gdrive.js'); } catch (e) { console.error('[FSB] Failed to load handlers/gdrive.js:', e.message); }
try { importScripts('catalog/handlers/gdocs.js'); } catch (e) { console.error('[FSB] Failed to load handlers/gdocs.js:', e.message); }
try { importScripts('catalog/handlers/gsheets.js'); } catch (e) { console.error('[FSB] Failed to load handlers/gsheets.js:', e.message); }
try { importScripts('catalog/handlers/powerpoint.js'); } catch (e) { console.error('[FSB] Failed to load handlers/powerpoint.js:', e.message); }
try { importScripts('catalog/handlers/outlook.js'); } catch (e) { console.error('[FSB] Failed to load handlers/outlook.js:', e.message); }
try { importScripts('catalog/handlers/teams.js'); } catch (e) { console.error('[FSB] Failed to load handlers/teams.js:', e.message); }
try { importScripts('catalog/handlers/onenote.js'); } catch (e) { console.error('[FSB] Failed to load handlers/onenote.js:', e.message); }
try { importScripts('catalog/handlers/ynab.js'); } catch (e) { console.error('[FSB] Failed to load handlers/ynab.js:', e.message); }
try { importScripts('catalog/handlers/todoist.js'); } catch (e) { console.error('[FSB] Failed to load handlers/todoist.js:', e.message); }
try { importScripts('catalog/handlers/webflow.js'); } catch (e) { console.error('[FSB] Failed to load handlers/webflow.js:', e.message); }
try { importScripts('catalog/handlers/calendly.js'); } catch (e) { console.error('[FSB] Failed to load handlers/calendly.js:', e.message); }
try { importScripts('catalog/handlers/dockerhub.js'); } catch (e) { console.error('[FSB] Failed to load handlers/dockerhub.js:', e.message); }
try { importScripts('catalog/handlers/tinder.js'); } catch (e) { console.error('[FSB] Failed to load handlers/tinder.js:', e.message); }
try { importScripts('catalog/handlers/sentry.js'); } catch (e) { console.error('[FSB] Failed to load handlers/sentry.js:', e.message); }
try { importScripts('catalog/handlers/supabase.js'); } catch (e) { console.error('[FSB] Failed to load handlers/supabase.js:', e.message); }
try { importScripts('catalog/handlers/azure.js'); } catch (e) { console.error('[FSB] Failed to load handlers/azure.js:', e.message); }
try { importScripts('catalog/handlers/robinhood.js'); } catch (e) { console.error('[FSB] Failed to load handlers/robinhood.js:', e.message); }
try { importScripts('catalog/handlers/fidelity.js'); } catch (e) { console.error('[FSB] Failed to load handlers/fidelity.js:', e.message); }
try { importScripts('catalog/handlers/shopify.js'); } catch (e) { console.error('[FSB] Failed to load handlers/shopify.js:', e.message); }
try { importScripts('catalog/handlers/gcal.js'); } catch (e) { console.error('[FSB] Failed to load handlers/gcal.js:', e.message); }
try { importScripts('catalog/handlers/gmaps.js'); } catch (e) { console.error('[FSB] Failed to load handlers/gmaps.js:', e.message); }
try { importScripts('catalog/handlers/notebooklm.js'); } catch (e) { console.error('[FSB] Failed to load handlers/notebooklm.js:', e.message); }
try { importScripts('catalog/handlers/craigslist.js'); } catch (e) { console.error('[FSB] Failed to load handlers/craigslist.js:', e.message); }
try { importScripts('catalog/handlers/ticketmaster.js'); } catch (e) { console.error('[FSB] Failed to load handlers/ticketmaster.js:', e.message); }
try { importScripts('catalog/handlers/eventbrite.js'); } catch (e) { console.error('[FSB] Failed to load handlers/eventbrite.js:', e.message); }
try { importScripts('catalog/handlers/zendesk.js'); } catch (e) { console.error('[FSB] Failed to load handlers/zendesk.js:', e.message); }
try { importScripts('catalog/handlers/spotify.js'); } catch (e) { console.error('[FSB] Failed to load handlers/spotify.js:', e.message); }
try { importScripts('catalog/handlers/twitch.js'); } catch (e) { console.error('[FSB] Failed to load handlers/twitch.js:', e.message); }
try { importScripts('catalog/handlers/steam.js'); } catch (e) { console.error('[FSB] Failed to load handlers/steam.js:', e.message); }
try { importScripts('catalog/handlers/fiverr.js'); } catch (e) { console.error('[FSB] Failed to load handlers/fiverr.js:', e.message); }
try { importScripts('catalog/handlers/glama.js'); } catch (e) { console.error('[FSB] Failed to load handlers/glama.js:', e.message); }
try {
  if (typeof FsbCapabilityCatalog !== 'undefined' && FsbCapabilityCatalog
      && typeof FsbCapabilityCatalog.seedHeadHandlers === 'function') {
    FsbCapabilityCatalog.seedHeadHandlers();
  }
} catch (e) { console.error('[FSB] capability-catalog seedHeadHandlers failed at startup:', e.message); }

// Phase 30 Plan 01 (v0.9.99 GOV-02/GOV-05/SIGN-01/GOV-08): the consent +
// signature + audit + denylist modules, PRE-ARMED ahead of their creation (Plans
// 02/03 write them) -- the Phase-27/28/29 "register ahead of creation" precedent.
// Load order is dependency-first: consent-policy-store + audit-log (read at the
// invoke gate) BEFORE capability-signature (read inside interpretRecipe) BEFORE
// service-denylist (read by the gate just above the interpret path). Each line is
// independently try/catch'd: a not-yet-existent module logs and is skipped, so the
// service worker still boots until Plans 02/03 land. Additive only (D-05;
// background.js is byte-frozen as an esbuild input; no manifest/permission change).
try { importScripts('utils/consent-policy-store.js'); } catch (e) { console.error('[FSB] Failed to load consent-policy-store.js:', e.message); }
try { importScripts('utils/audit-log.js'); } catch (e) { console.error('[FSB] Failed to load audit-log.js:', e.message); }
try { importScripts('utils/capability-signature.js'); } catch (e) { console.error('[FSB] Failed to load capability-signature.js:', e.message); }
try { importScripts('utils/service-denylist.js'); } catch (e) { console.error('[FSB] Failed to load service-denylist.js:', e.message); }
try { importScripts('utils/upload-path-denylist.js'); } catch (e) { console.error('[FSB] Failed to load upload-path-denylist.js:', e.message); }
// Warm the denylist + sensitive seed at service-worker startup (D-15). The
// consent/capture gates still await the module's shared load() promise before
// evaluating, so this async warmup is not the load-bearing security check.
try {
  if (typeof FsbServiceDenylist !== 'undefined' && FsbServiceDenylist && typeof FsbServiceDenylist.load === 'function') {
    FsbServiceDenylist.load();
  }
} catch (e) { console.error('[FSB] service-denylist load failed at startup:', e.message); }

// Phase 31 (v0.10.0 -- DISC-01/DISC-02/LEARN-01; D-01/D-02/D-10): the network-
// capture discovery stack, loaded LAST of the capability family. Order is
// dependency-first: the redactor (the capture event handler's shape-only reducer)
// BEFORE network-capture.js (which reads FsbNetworkCaptureRedactor), then the
// synthesizer + the learned-recipe store (read by the discovery orchestrator and
// the catalog T2 path), then discovery-session.js LAST (it orchestrates capture ->
// synthesize -> replay -> promote and reads ALL of the above PLUS the already-loaded
// FsbCapabilityInterpreter / FsbCapabilityFetch / FsbCapabilitySearch). Each line is
// independently try/catch'd so an absent module degrades to that path being a no-op
// (the discovery trigger surfaces RECIPE_CAPTURE_UNAVAILABLE) rather than a boot
// crash. Additive only: NO manifest change -- the 'debugger' permission is already
// granted (DISC-02, D-02); no tool-definitions / TOOL_REGISTRY edit (INV-01).
try { importScripts('utils/network-capture-redactor.js'); } catch (e) { console.error('[FSB] Failed to load network-capture-redactor.js:', e.message); }
try { importScripts('utils/network-capture.js'); } catch (e) { console.error('[FSB] Failed to load network-capture.js:', e.message); }
try { importScripts('utils/recipe-synthesizer.js'); } catch (e) { console.error('[FSB] Failed to load recipe-synthesizer.js:', e.message); }
try { importScripts('utils/learned-recipe-store.js'); } catch (e) { console.error('[FSB] Failed to load learned-recipe-store.js:', e.message); }
try { importScripts('utils/discovery-session.js'); } catch (e) { console.error('[FSB] Failed to load discovery-session.js:', e.message); }
// SCALE-02 (Phase 43): the per-origin re-learn coalescing/back-off scheduler. Loaded
// AFTER the discovery stack it debounces; additive (no manifest/permission change). It
// is NOT a capability-*.js module (it only schedules a consent-gated fn call, never binds
// or executes a recipe) so it stays off the recipe-path allowlist by construction (Wall-1).
try { importScripts('utils/relearn-scheduler.js'); } catch (e) { console.error('[FSB] Failed to load relearn-scheduler.js:', e.message); }

// Hydrate the learned-recipe sync mirror at service-worker startup (Plan 06) so a
// recipe promoted in a PRIOR SW lifetime surfaces synchronously via the catalog's
// resolve() -> getLearnedSync path (LEARN-04 outranking fires at runtime). async +
// non-blocking; a typeof guard tolerates a missing module so a load failure above
// never throws at boot (the buildOrRestore / denylist-load precedent).
try {
  if (typeof FsbLearnedRecipeStore !== 'undefined' && FsbLearnedRecipeStore
      && typeof FsbLearnedRecipeStore.hydrateSyncCache === 'function') {
    FsbLearnedRecipeStore.hydrateSyncCache();
  }
} catch (e) { console.error('[FSB] learned-recipe-store hydrateSyncCache failed at startup:', e.message); }

// Register the Network-domain CDP event listener ONCE on the existing
// chrome.debugger surface (D-02). FsbNetworkCapture._onCdpEvent is method-dispatched
// and a no-op whenever there is no active capture session (it guards `if (!_session)
// return`), so registering it here -- ahead of any session -- is safe and never
// disrupts the Input-domain emulation: a non-Network method (Input.*, Page.*) is
// ignored. This is the FIRST onEvent consumer in the extension (the existing
// debugger usage is all sendCommand/attach/detach), so it adds cleanly. NO manifest
// change (the 'debugger' permission is already present, DISC-02).
try {
  if (typeof chrome !== 'undefined' && chrome.debugger && chrome.debugger.onEvent
      && typeof chrome.debugger.onEvent.addListener === 'function'
      && typeof FsbNetworkCapture !== 'undefined' && FsbNetworkCapture
      && typeof FsbNetworkCapture._onCdpEvent === 'function') {
    chrome.debugger.onEvent.addListener(FsbNetworkCapture._onCdpEvent);
  }
} catch (e) { console.error('[FSB] network-capture onEvent registration failed at startup:', e.message); }

// The autopilot: its tool execution and its loop (ai/agent-loop-pi.js, with pi
// bundled in dist/pi/agent.js; it loads loop-context.js, loop-provider.js,
// loop-tools.js and loop-session-store.js). engine-config.js holds the named
// execution modes the delegation contract refers to.
importScripts('ai/engine-config.js');
importScripts('ai/cost-tracker.js');
importScripts('ai/session-schema.js');
importScripts('ai/screenshot-attachments.js');
importScripts('ai/tool-executor.js');
try { importScripts('ai/agent-loop-pi.js'); } catch (e) { console.error('[FSB] Failed to load agent-loop-pi.js:', e.message); }
importScripts('ai/model-discovery.js');

// Memory layer modules
importScripts('lib/memory/memory-schemas.js');
importScripts('lib/memory/memory-storage.js');
importScripts('lib/memory/memory-retriever.js');
importScripts('lib/memory/memory-manager.js');
importScripts('lib/memory/memory-consolidator.js');

// Content script module files in dependency order.
// Used by all file-based chrome.scripting.executeScript injection points.
// Order matters: init.js sets up the window.FSB namespace, utils.js provides
// shared helpers, then domain modules, then messaging/lifecycle which depend on all above.
const CONTENT_SCRIPT_FILES = [
  // Phase 211-03 diagnostic logging helpers MUST load FIRST so that any
  // downstream content-script .catch handlers can call rateLimitedWarn /
  // redactForLog / logDebugToRing without ReferenceError.
  'utils/diagnostics-ring-buffer.js',
  'utils/redactForLog.js',
  'utils/automation-logger.js',
  'content/init.js',
  'content/utils.js',
  // The next modules ask it for their settings instead of the storage.
  'content/page-settings.js',
  'content/dom-state.js',
  'content/selectors.js',
  'utils/pill-position.js',
  'content/pill-placement.js',
  'utils/ui-locale.js',
  'content/visual-feedback.js',
  'content/vault-pill.js',
  'content/tab-glow.js',
  'content/heads-up.js',
  'content/trigger-observe.js',
  'content/accessibility.js',
  'utils/google-sheets-ui.js',
  'content/login-fields.js',
  'content/actions.js',
  'content/dom-analysis.js',
  'content/messaging.js',
  'content/lifecycle.js'
];

const FSB_TRIGGER_OBSERVE_WATCHDOG_PREFIX = 'fsbTriggerObserveWatchdog:';
const FSB_TRIGGER_OBSERVE_WATCHDOG_PERIOD_MINUTES = 1;
const FSB_TRIGGER_OBSERVE_STALE_MS = FSB_TRIGGER_OBSERVE_WATCHDOG_PERIOD_MINUTES * 60 * 1000 * 2;
const FSB_TRIGGER_REPORTED_TEXT_MAX = 10000;

// Debug mode flag (controlled by options page toggle)
let fsbDebugMode = false;

/**
 * Debug logging helper - only logs when debug mode is enabled
 * @param {string} message - Debug message
 * @param {*} data - Optional data to log
 */
function debugLog(message, data) {
  if (fsbDebugMode) {
    if (data !== undefined) {
      console.log('[FSB DEBUG]', message, data);
    } else {
      console.log('[FSB DEBUG]', message);
    }
  }
}

/**
 * Generate a human-readable status string from an action's tool and params.
 * Replaces AI-generated currentStep/description fields to save tokens.
 * @param {string} tool - The action tool name
 * @param {Object} params - The action parameters
 * @returns {string} Short status string for UI display
 */
function getActionStatus(tool, params) {
  const label = (p) => shorten(p?.text || p?.ariaLabel || p?.placeholder || p?.selector, 25);
  switch (tool) {
    case 'click': {
      const t = label(params);
      return t ? `Clicking "${t}"` : 'Clicking element';
    }
    case 'type': {
      const val = shorten(params?.text, 25);
      const field = params?.placeholder ? ` into ${shorten(params.placeholder, 20)}` : '';
      return val ? `Typing "${val}"${field}` : 'Entering text';
    }
    case 'pressEnter':     return 'Submitting';
    case 'navigate': {
      const url = params?.url;
      if (url) {
        try { return `Opening ${shorten(new URL(url).hostname + new URL(url).pathname, 25)}`; }
        catch { return `Opening ${shorten(url, 25)}`; }
      }
      return 'Opening page';
    }
    case 'searchGoogle':   return `Looking up "${shorten(params?.query)}"`;
    case 'scroll':         return 'Scrolling';
    case 'getText':        return 'Reading content';
    case 'getAttribute':   return 'Inspecting page';
    case 'selectOption': {
      const opt = shorten(params?.optionText || params?.value, 25);
      return opt ? `Selecting "${opt}"` : 'Selecting option';
    }
    case 'toggleCheckbox': {
      const cb = shorten(params?.label || params?.ariaLabel || params?.text, 25);
      return cb ? `Toggling "${cb}"` : 'Toggling checkbox';
    }
    case 'hover': {
      const h = label(params);
      return h ? `Hovering over "${h}"` : 'Hovering';
    }
    case 'focus': {
      const f = shorten(params?.placeholder || params?.ariaLabel || params?.selector, 25);
      return f ? `Focusing "${f}"` : 'Focusing field';
    }
    case 'clearInput': {
      const c = shorten(params?.placeholder || params?.ariaLabel || params?.selector, 25);
      return c ? `Clearing "${c}"` : 'Clearing field';
    }
    case 'waitForElement': {
      const w = shorten(params?.selector, 25);
      return w ? `Waiting for ${w}` : 'Waiting for element';
    }
    case 'doubleClick': {
      const d = label(params);
      return d ? `Double-clicking "${d}"` : 'Double-clicking';
    }
    case 'rightClick': {
      const r = label(params);
      return r ? `Right-clicking "${r}"` : 'Right-clicking';
    }
    case 'goBack':         return 'Going back';
    case 'goForward':      return 'Going forward';
    case 'refresh':        return 'Refreshing';
    case 'moveMouse':      return 'Moving cursor';
    case 'keyPress':       return `Pressing ${params?.key || 'key'}`;
    case 'selectText':     return 'Selecting text';
    case 'setAttribute':   return 'Updating page';
    case 'openNewTab':     return 'Opening new tab';
    case 'switchToTab':    return 'Switching tab';
    case 'closeTab':       return 'Closing tab';
    case 'listTabs':       return 'Checking tabs';
    default:               return 'Working';
  }
}

/**
 * Shorten a text string for display (used for search queries)
 * @param {string} text - Text to shorten
 * @param {number} max - Maximum length
 * @returns {string} Shortened text
 */
function shorten(text, max = 30) {
  if (!text || typeof text !== 'string') return '';
  return text.length > max ? text.substring(0, max) + '...' : text;
}

/**
 * Send phase:'ended' to ALL tabs that may have an active session overlay.
 * This covers the current tab AND the previous tab (if a tab switch occurred
 * and previousTabId is still set). Clears previousTabId after cleanup.
 *
 * Use this instead of calling sendSessionStatus(session.tabId, { phase: 'ended', ... })
 * directly, to avoid leaving stale overlays on tabs the session previously occupied.
 *
 * @param {Object} session - The session object from activeSessions
 * @param {string} reason - The reason string (e.g. 'complete', 'stopped', 'error', 'timeout', ...)
 * @param {function(number): boolean} [takenOver] - Whether another run shows in that tab by now: its overlay stays
 */
async function endSessionOverlays(session, reason, takenOver = () => false) {
  const tabId = session.tabId || session.originalTabId;
  const previousTabId = session.previousTabId;
  // Asked again before a retry, which can land seconds later.
  const end = (id, why) => sendSessionStatus(id, { phase: 'ended', reason: why }, () => !takenOver(id));
  await end(tabId, reason);

  if (session.previousTabId && session.previousTabId !== tabId) {
    await end(session.previousTabId, 'tab_switch');
    session.previousTabId = null;
  }

  // The loop records a non-final visual tick on every tool dispatch, and the
  // sends above only reach the page. Left in storage, that tick is replayed as
  // a running overlay when the tab next finishes loading, for up to its 60s
  // deadline. The 'ended' status just went out, so the clear sends nothing.
  await clearSessionVisualTicks(session, [tabId, previousTabId], reason);
}

async function clearSessionVisualTicks(session, tabIds, reason) {
  const agentId = session && typeof session.agentId === 'string' ? session.agentId : null;
  if (!agentId
      || typeof MCPVisualSessionLifecycleUtils === 'undefined'
      || typeof MCPVisualSessionLifecycleUtils.clearVisualSession !== 'function') {
    return;
  }
  const seen = new Set();
  for (const id of tabIds) {
    if (!Number.isFinite(id) || id <= 0 || seen.has(id)) continue;
    seen.add(id);
    try {
      await MCPVisualSessionLifecycleUtils.clearVisualSession(id, {
        reason: 'session_' + (reason || 'ended'),
        skipBroadcast: true,
        agentId
      });
    } catch (error) {
      automationLogger.debug('Clearing the visual tick on session end failed', {
        tabId: id,
        error: error?.message || String(error),
      });
    }
  }
}

/**
 * Send session status to content script for visual feedback (viewport glow + progress overlay).
 * Targets the main frame only (frameId: 0) to avoid iframe interference.
 * Retries once with content-script re-injection on failure.
 * @param {number} tabId - Target tab ID
 * @param {Object} statusData - Status fields: phase, taskName, iteration, maxIterations, reason, animatedHighlights
 * @param {function(): boolean} [isCurrent] - Whether a running update still belongs to the active tick
 */
async function sendSessionStatus(tabId, statusData, isCurrent = () => true) {
  if (!isCurrent()) return;
  // The bar follows a run that went to another tab (utils/heads-up-controller.js).
  if (statusData?.sessionId && globalThis.fsbHeadsUp) globalThis.fsbHeadsUp.follow(tabId, statusData.sessionId);
  // Build proper overlayState object that content script expects (messaging.js:1110)
  // Content script reads request.overlayState, not flat fields
  const session = null; // session context is optional for buildOverlayState
  const overlayState = (typeof FSBOverlayStateUtils !== 'undefined' && FSBOverlayStateUtils.buildOverlayState)
    ? FSBOverlayStateUtils.buildOverlayState(statusData, session)
    : statusData; // fallback: send raw data if overlay-state.js failed to load
  // The toolbar icon no longer rides this pipe: every implicit visual session
  // reports the same phase, so phase cannot tell a read from a click. It is
  // driven by tool class instead -- see fsbActionIcon.noteActivity.
  // The status pill plays the icon's motion, so a freshly raised pill gets the
  // tab's current form and its start time with its first status.
  if (overlayState && typeof overlayState === 'object' && globalThis.fsbActionIcon
      && typeof globalThis.fsbActionIcon.getMotion === 'function') {
    try { overlayState.iconMotion = globalThis.fsbActionIcon.getMotion(tabId); } catch (_e) { /* presentation-only */ }
  }
  const payload = {
    action: 'sessionStatus',
    overlayState,
    ...(statusData?.sessionId ? { sessionId: statusData.sessionId } : {})
  };
  // Only an answer from the overlay handler counts as delivered. Chrome rejects
  // a send to a tab with no content script, but Safari does not fail fast, so
  // an empty answer has to take the re-injection path as well.
  const deliver = async (timeoutMessage) => {
    const response = await Promise.race([fsbSendToMainFrame(tabId, payload),
      new Promise((_, reject) => setTimeout(() => reject(new Error(timeoutMessage)), 750))]);
    if (!response || typeof response !== 'object') throw new Error('Status not acknowledged');
  };
  try {
    // A freshly committed document holds no content script yet: skip the probe.
    if (contentScriptAbsentTabs.has(tabId)) throw new Error('No content script in this document yet');
    await deliver('Status probe timed out');
  } catch (firstErr) {
    // First attempt failed -- try re-injecting the content script and retry once
    if (!isCurrent()) return;
    try {
      await Promise.race([ensureContentScriptInjected(tabId, 1),
        new Promise((_, reject) => setTimeout(() => reject(new Error('Status reinjection timed out')), 1000))]);
      if (!isCurrent()) return;
      await deliver('Status retry timed out');
    } catch (retryErr) {
      automationLogger.debug('sendSessionStatus delivery failed', {
        tabId, phase: statusData.phase, error: retryErr.message
      });
    }
  }
}

importScripts('background/visual-session-store.js'); // in place: its statements keep their turn

// Phase 237 -- Agent Registry boot.
// Hydrates registry from chrome.storage.session and reconciles against live tabs.
// Idempotent: subsequent calls within the same SW lifetime are no-ops.
// Failure mode: log via rateLimitedWarn and propagate so dependent lifecycle
// authorities cannot start against an empty or quarantined registry.
async function bootstrapAgentRegistry() {
  if (!globalThis.FsbAgentRegistry
      || typeof globalThis.FsbAgentRegistry.AgentRegistry !== 'function') {
    throw new Error('agent registry dependency is unavailable');
  }
  if (!globalThis.fsbAgentRegistryInstance) {
    globalThis.fsbAgentRegistryInstance = new globalThis.FsbAgentRegistry.AgentRegistry();
  }
  if (typeof globalThis.fsbAgentRegistryInstance.hydrate !== 'function') {
    throw new Error('agent registry hydration authority is unavailable');
  }
  try {
    await globalThis.fsbAgentRegistryInstance.hydrate();
  } catch (err) {
    if (typeof globalThis.rateLimitedWarn === 'function') {
      globalThis.rateLimitedWarn(
        'AGT',
        'hydrate-failed',
        'agent registry hydrate failed',
        typeof globalThis.redactForLog === 'function' ? globalThis.redactForLog(err) : { kind: 'error' }
      );
    }
    throw err;
  }
}

importScripts('background/delegation.js'); // in place: its statements keep their turn

function findActiveAutomationSessionForTab(tabId) {
  if (!Number.isFinite(tabId)) return null;
  for (const session of activeSessions.values()) {
    if (!session || session.isBackgroundAgent) continue;
    if (session.tabId === tabId || session.originalTabId === tabId || session.previousTabId === tabId) {
      return session;
    }
  }
  return null;
}

importScripts('background/visual-session-lifecycle.js'); // in place: its statements keep their turn

/**
 * Load debug mode setting from storage
 */
async function loadDebugMode() {
  try {
    const stored = await chrome.storage.local.get(['debugMode']);
    fsbDebugMode = stored.debugMode === true;
    debugLog('Debug mode ' + (fsbDebugMode ? 'enabled' : 'disabled'));
  } catch (e) {
    fsbDebugMode = false;
  }
}

/**
 * Wrapper for chrome.storage.local.get() with timeout to prevent indefinite hanging
 * @param {Array|Object|string} keys - Storage keys to retrieve
 * @param {number} timeout - Timeout in milliseconds (default 3000)
 * @param {Object} defaults - Default values if storage read fails or times out
 * @returns {Promise<Object>} Storage data or defaults
 */
async function getStorageWithTimeout(keys, timeout = 3000, defaults = {}) {
  try {
    const storagePromise = chrome.storage.local.get(keys);
    const timeoutPromise = new Promise((_, reject) =>
      setTimeout(() => reject(new Error('Storage read timeout')), timeout)
    );

    const result = await Promise.race([storagePromise, timeoutPromise]);
    return result;
  } catch (error) {
    automationLogger.warn('Storage read failed or timed out, using defaults', {
      error: error.message,
      keys
    });
    return defaults;
  }
}

/**
 * PageLoadWatcher - Event-driven page load detection
 * Replaces hardcoded delays with smart waiting that proceeds immediately when ready
 */
class PageLoadWatcher {
  constructor() {
    this.pendingLoads = new Map(); // tabId -> {resolve, timeout, startTime}
  }

  /**
   * Wait for a tab to be fully loaded and ready for interaction
   * @param {number} tabId - Tab to watch
   * @param {Object} options - Configuration options
   * @returns {Promise<{success: boolean, waitTime: number, method: string}>}
   */
  async waitForPageReady(tabId, options = {}) {
    const {
      maxWait = 10000,         // Maximum wait time in ms
      requireDOMStable = true, // Also wait for DOM to stabilize
      stableTime = 300,        // How long DOM must be stable (ms)
    } = options;

    const startTime = Date.now();

    try {
      // Step 1: Wait for tab status='complete'
      await this.waitForTabComplete(tabId, maxWait);

      const afterTabComplete = Date.now() - startTime;
      automationLogger.logTiming(null, 'WAIT', 'tab_complete', afterTabComplete, { tabId });

      // Step 2: Verify content script is responsive
      const remainingForPing = Math.max(2000, maxWait - (Date.now() - startTime));
      const healthOk = await this.pingContentScript(tabId, remainingForPing);
      if (!healthOk) {
        automationLogger.logComm(null, 'health', 'healthCheck', false, { tabId, reason: 'not_responsive' });
        return { success: false, waitTime: Date.now() - startTime, method: 'health-failed' };
      }

      // Step 3: Optionally wait for DOM stability
      if (requireDOMStable) {
        const remainingTime = maxWait - (Date.now() - startTime);
        if (remainingTime > stableTime) {
          const stableResult = await this.waitForDOMStable(tabId, remainingTime, stableTime);
          automationLogger.logTiming(null, 'WAIT', 'dom_stable', stableResult?.waitTime || remainingTime, { tabId, ...stableResult });
        }
      }

      const waitTime = Date.now() - startTime;
      automationLogger.logTiming(null, 'WAIT', 'page_ready', waitTime, { tabId, method: 'event-driven' });

      return { success: true, waitTime, method: 'event-driven' };
    } catch (error) {
      const waitTime = Date.now() - startTime;
      automationLogger.logComm(null, 'health', 'page_ready', false, { tabId, error: error.message, waitTime });
      return {
        success: false,
        waitTime,
        method: 'error',
        error: error.message
      };
    }
  }

  /**
   * Wait for chrome.tabs.onUpdated status='complete'
   * @param {number} tabId - Tab to watch
   * @param {number} timeout - Max wait time in ms
   * @returns {Promise<void>}
   */
  waitForTabComplete(tabId, timeout) {
    return new Promise((resolve, reject) => {
      let settled = false;
      let timeoutId = null;

      const finish = (error) => {
        if (settled) return;
        settled = true;
        if (timeoutId !== null) clearTimeout(timeoutId);
        chrome.tabs.onUpdated.removeListener(listener);
        if (error) reject(error);
        else resolve();
      };

      const listener = (updatedTabId, changeInfo) => {
        if (updatedTabId === tabId && changeInfo.status === 'complete') {
          finish();
        }
      };

      // Arm the listener before reading status so a completion transition cannot
      // occur between the initial read and listener registration.
      chrome.tabs.onUpdated.addListener(listener);
      timeoutId = setTimeout(() => finish(new Error('Tab load timeout')), timeout);

      chrome.tabs.get(tabId).then(tab => {
        if (tab.status === 'complete') finish();
      }).catch(finish);
    });
  }

  /**
   * Ping content script to verify it's responsive
   * @param {number} tabId - Tab to ping
   * @param {number} timeout - Max wait time in ms
   * @returns {Promise<boolean>}
   */
  async pingContentScript(tabId, timeout = 2000) {
    try {
      const response = await Promise.race([
        chrome.tabs.sendMessage(tabId, { action: 'healthCheck' }, { frameId: 0 }),
        new Promise((_, reject) =>
          setTimeout(() => reject(new Error('Ping timeout')), timeout)
        )
      ]);
      return response?.success === true;
    } catch {
      return false;
    }
  }

  /**
   * Wait for DOM to stabilize via content script
   * @param {number} tabId - Tab to check
   * @param {number} timeout - Max wait time in ms
   * @param {number} stableTime - How long DOM must be stable
   * @returns {Promise<Object>}
   */
  async waitForDOMStable(tabId, timeout, stableTime) {
    try {
      const response = await chrome.tabs.sendMessage(tabId, {
        action: 'executeAction',
        tool: 'waitForDOMStable',
        params: { timeout, stableTime }
      }, { frameId: 0 });
      return response || { success: false };
    } catch (error) {
      return { success: false, error: error.message };
    }
  }
}

// Global PageLoadWatcher instance
const pageLoadWatcher = new PageLoadWatcher();

// EASY WIN #10: Service worker keep-alive mechanism
// Prevents service worker from shutting down during active automation sessions
let keepAliveInterval = null;

function startKeepAlive() {
  // Safari keeps a worker for the pages that hold a port to it, not for a call
  // like the one below (utils/worker-awake.js, which only its build loads).
  globalThis.fsbWorkerAwake?.hold('task');
  if (keepAliveInterval) return; // Already running

  automationLogger.logServiceWorker('keepalive_start', { interval: 20000 });
  keepAliveInterval = setInterval(() => {
    // No-op operation to keep service worker alive
    chrome.runtime.getPlatformInfo(() => {
      // Just accessing the API keeps the worker active
    });
  }, 20000); // Ping every 20 seconds (MV3 workers shut down after 30s of inactivity)
}

function stopKeepAlive() {
  globalThis.fsbWorkerAwake?.release('task');
  if (keepAliveInterval) {
    automationLogger.logServiceWorker('keepalive_stop', {});
    clearInterval(keepAliveInterval);
    keepAliveInterval = null;
  }
}

/** The session at work in a tab, other than `except`, or null. */
function liveSessionIn(tabId, except) {
  for (const [sessionId, session] of activeSessions) {
    if (sessionId !== except && session?.tabId === tabId && !session.isTerminating
        && ['running', 'replaying', 'replay_paused'].includes(session.status)) return { sessionId, task: session.task };
  }
  return null;
}

/** For endSessionOverlays: whether a run other than `sessionId` shows in a tab by now. */
function overlayTakenFrom(sessionId) {
  return (tabId) => !!liveSessionIn(tabId, sessionId) || !!globalThis.fsbHeadsUp?.holds(tabId, sessionId);
}

// EASY WIN #10: Helper to clean up session and stop keep-alive if no active sessions
// Enhanced with race condition protection
async function cleanupSession(sessionId, options = {}) {
  const session = activeSessions.get(sessionId);

  // If session exists, mark it as terminating and wait for loop to yield
  if (session) {
    session.isTerminating = true;

    // PERF: Signal the stop via AbortController (replaces 500ms polling)
    if (session._stopAbortController) {
      session._stopAbortController.abort();
      session._stopAbortController = null;
    }

    // If there's an active loop iteration, wait for it to yield
    if (session.loopPromise) {
      automationLogger.debug('Waiting for active loop to yield', { sessionId });
      try {
        // Wait up to 5 seconds for the loop to yield
        await Promise.race([
          session.loopPromise,
          new Promise(resolve => setTimeout(resolve, 5000))
        ]);
      } catch (e) {
        automationLogger.debug('Loop yield wait completed', { sessionId, message: e?.message || 'timeout' });
      }
    }

    // Clear any pending timeouts
    if (session.pendingTimeout) {
      clearTimeout(session.pendingTimeout);
      session.pendingTimeout = null;
    }

    // Terminal replay overlays own their short final display and teardown in the
    // content script. Every other cleanup path keeps the defense-in-depth clear.
    if (!options.preserveFinalOverlay) {
      try {
        // The final answer shows a while before this, and a follow-up can be
        // running in the tab by now.
        await endSessionOverlays(session, 'cleanup', overlayTakenFrom(sessionId));
      } catch (e) {
        automationLogger.debug('endSessionOverlays during cleanup failed (non-blocking)', { sessionId, error: e?.message });
      }
    }
  }

  // Screenshot pixels are session-scoped memory only. Explicit stops and
  // cleanup paths must erase them even when the agent loop never reaches its
  // normal terminal finalizer.
  if (globalThis.FsbScreenshotAttachments
      && typeof globalThis.FsbScreenshotAttachments.discard === 'function') {
    globalThis.FsbScreenshotAttachments.discard(sessionId);
  }

  // PERF: Flush any pending debounced log writes before session cleanup
  if (automationLogger && typeof automationLogger.flush === 'function') {
    automationLogger.flush();
  }

  // An Autopilot page recording finishes with its session (no-op otherwise).
  if (globalThis.FsbPageRecorderHost) {
    globalThis.FsbPageRecorderHost.finalizeAutopilotSession(sessionId);
  }

  activeSessions.delete(sessionId);
  // Also remove from persistent storage
  removePersistedSession(sessionId);

  // Stop keep-alive if no actively-running sessions remain
  const hasActiveSession = [...activeSessions.values()].some(s =>
    s.status === 'running' || s.status === 'replaying'
  );
  if (!hasActiveSession) {
    automationLogger.logServiceWorker('session_count', { count: activeSessions.size, action: 'stopping_keepalive', reason: 'no_running_sessions' });
    stopKeepAlive();
  } else {
    automationLogger.logServiceWorker('session_count', { count: activeSessions.size, action: 'keeping_alive' });
  }
}

// Helper to check if session is terminating (used in automation loop)
function isSessionTerminating(sessionId) {
  const session = activeSessions.get(sessionId);
  return !session || session.isTerminating || session.status !== 'running';
}

// Store for active automation sessions
let activeSessions = new Map();

// Phase 225-01: In-process lifecycle bus.
//
// chrome.runtime.sendMessage() does NOT loop back to chrome.runtime.onMessage
// listeners registered in the SAME service-worker context. The MCP bridge
// client (ws/mcp-bridge-client.js) lives in this same SW, so it never hears
// the automationComplete / automationError broadcasts that drive every other
// UI surface. Result: mcp__fsb__run_task hangs until its 300s timeout even
// though the underlying autopilot finishes in 40-186s.
//
// fsbAutomationLifecycleBus is a same-context EventTarget that mirrors the
// terminal automationComplete / automationError broadcasts so in-SW listeners
// (the MCP bridge client, and the bar on the page) can observe completion.
// Extension pages keep using chrome.runtime.sendMessage.
if (typeof globalThis !== 'undefined' && !globalThis.fsbAutomationLifecycleBus) {
  globalThis.fsbAutomationLifecycleBus = new EventTarget();
}

/**
 * Broadcast an automation lifecycle message to BOTH chrome.runtime.sendMessage
 * (for extension pages) AND the in-process bus (for the MCP bridge and the bar).
 * Only used for terminal events: automationComplete, automationError.
 *
 * @param {Object} message - Must include { action, sessionId, ... }.
 *   action should be 'automationComplete' or 'automationError'.
 * @returns {Promise<void>}
 */
function fsbBroadcastAutomationLifecycle(message) {
  // 1. Cross-context broadcast (existing behavior, unchanged shape).
  const sendPromise = chrome.runtime.sendMessage(message);
  const promise = (sendPromise && typeof sendPromise.catch === 'function')
    ? sendPromise.catch((err) => {
        // Swallow "no receivers" errors -- consistent with existing call sites.
        if (typeof rateLimitedWarn === 'function') {
          rateLimitedWarn('BG', 'lifecycle-broadcast', 'lifecycle sendMessage delivery failed', { action: message?.action, error: err && err.message });
        }
      })
    : Promise.resolve();

  // 2. In-process dispatch for SW-context listeners (MCP bridge client).
  try {
    const bus = globalThis.fsbAutomationLifecycleBus;
    if (bus && typeof bus.dispatchEvent === 'function' && message && message.action) {
      bus.dispatchEvent(new CustomEvent(message.action, { detail: message }));
    }
  } catch (busErr) {
    // Bus dispatch failure must never break the cross-context broadcast.
    console.warn('[FSB] fsbAutomationLifecycleBus dispatch failed', busErr && busErr.message);
  }

  return promise;
}

if (typeof globalThis !== 'undefined') {
  globalThis.fsbBroadcastAutomationLifecycle = fsbBroadcastAutomationLifecycle;
}

/**
 * QT-wnz Codex-3 -- background-side authoritative terminal persist.
 *
 * Writes a run's last message to its conversation's log
 * (utils/conversation-log.js), so the durable record exists BEFORE the
 * broadcast goes out. The bar writes the same message when it hears the
 * broadcast; whichever comes second finds the first and writes nothing.
 *
 * Best-effort: a storage failure never blocks the broadcast.
 *
 * @param {string} convId
 * @param {string} sessionId
 * @param {string} content
 * @returns {Promise<void>}
 */
async function fsbPersistTerminalMessageToConversation(convId, sessionId, content) {
  if (typeof convId !== 'string' || convId.length === 0) return;
  if (typeof sessionId !== 'string' || sessionId.length === 0) return;
  if (typeof content !== 'string' || content.length === 0) return;
  try {
    await FsbConversationLog.update(chrome.storage.local, (envelope) => {
      if (FsbConversationLog.hasTerminalForSession(envelope, convId, sessionId)) return false;
      return FsbConversationLog.appendMessage(envelope, convId, {
        role: 'assistant', content, timestamp: Date.now(), kind: 'text', sessionId, terminal: true
      });
    });
  } catch (_e) {
    // Best-effort: do not block broadcast on storage failure.
  }
}

if (typeof globalThis !== 'undefined') {
  globalThis.fsbPersistTerminalMessageToConversation = fsbPersistTerminalMessageToConversation;
}

const mcpVisualSessionManager = (typeof MCPVisualSessionUtils !== 'undefined' && typeof MCPVisualSessionUtils.McpVisualSessionManager === 'function')
  ? new MCPVisualSessionUtils.McpVisualSessionManager()
  : null;
// Destructure visual-session helpers so existing call sites work without namespace prefix
const {
  normalizeMcpVisualClientLabel = () => null,
  getAllowedMcpVisualClientLabels = () => [],
  serializeMcpVisualSessionRecord = (s) => s,
  restoreMcpVisualSessionRecord = (r) => r,
  planMcpVisualSessionReplay = () => ({ action: 'clear' }),
  buildMcpVisualSessionStatus = () => ({}),
  buildMcpVisualSessionClearStatus = () => ({}),
} = (typeof MCPVisualSessionUtils !== 'undefined') ? MCPVisualSessionUtils : {};
const mcpVisualSessionFinalizationTimers = new Map();
const MCP_VISUAL_SESSION_STORAGE_KEY = 'fsbMcpVisualSessions';

// PERF: Max Map sizes to prevent unbounded growth
const MAX_CONTENT_SCRIPT_ENTRIES = 200;

/**
 * Enforce size limit on a Map by evicting oldest entries.
 * @param {Map} map - The map to trim
 * @param {number} maxSize - Maximum allowed entries
 */
function enforceMapLimit(map, maxSize) {
  if (map.size <= maxSize) return;
  const excess = map.size - maxSize;
  const iter = map.keys();
  for (let i = 0; i < excess; i++) {
    const key = iter.next().value;
    map.delete(key);
  }
}

// Session persistence helpers - survive service worker restarts
// Persists essential session data to chrome.storage.session
async function persistSession(sessionId, session) {
  try {
    // Only persist essential fields needed for stop button and session continuity to work
    const persistableSession = {
      sessionId: sessionId,
      task: session.task,
      tabId: session.tabId,
      status: session.status,
      startTime: session.startTime,
      conversationId: session.conversationId || null,
      commandCount: session.commandCount || 1,
      // Don't persist: loopPromise, pendingTimeout, DOM hashes, etc. (non-serializable or transient)
    };

    const key = `session_${sessionId}`;
    await chrome.storage.session.set({ [key]: persistableSession });
    automationLogger.debug('Session persisted to storage', { sessionId });
  } catch (error) {
    automationLogger.warn('Failed to persist session', { sessionId, error: error.message });
  }
}

// Remove persisted session from storage
async function removePersistedSession(sessionId) {
  try {
    const key = `session_${sessionId}`;
    await chrome.storage.session.remove(key);
    automationLogger.debug('Session removed from storage', { sessionId });
  } catch (error) {
    automationLogger.warn('Failed to remove persisted session', { sessionId, error: error.message });
  }
}

// An autopilot run (ai/agent-loop-pi.js) that a worker restart cut short. Writes
// what was in flight to the conversation log and to the MCP task snapshot, then
// drops the run's marker. Best-effort: a failure here never blocks session
// restore.
async function fsbRecordInterruptedRun(persistedSession, runMarker, text) {
  const sessionId = persistedSession.sessionId;
  const inFlightAction = (runMarker && runMarker.action) || null;
  try {
    await fsbPersistTerminalMessageToConversation(persistedSession.conversationId, sessionId, text);
  } catch (_e) { /* best-effort */ }
  try {
    const store = globalThis.FsbMcpTaskStore;
    const snapshot = (store && typeof store.readSnapshot === 'function') ? await store.readSnapshot(sessionId) : null;
    if (snapshot) {
      await store.writeSnapshot(sessionId, {
        ...snapshot,
        status: 'partial',
        in_flight_action: inFlightAction,
        final_result: { sw_evicted: true, last_heartbeat_at: snapshot.last_heartbeat_at, in_flight_action: inFlightAction, message: text }
      });
    }
  } catch (_e) { /* best-effort */ }
  try {
    await chrome.storage.session.remove('fsb_run_' + sessionId);
  } catch (_e) { /* best-effort */ }
}

// Restore sessions from storage on service worker startup
// Note: Restored sessions can only be stopped, not resumed (loop state is lost)
async function restoreSessionsFromStorage() {
  // Autopilot sessions exist only where the built-in autopilot runs, so only
  // there are stored sessions read. The MCP state restored after them (visual
  // sessions, triggers and the trigger cap) comes back on every platform: on
  // Chrome's MCP-only build it is all a worker restart has to restore.
  // Enterprise mode does not count here: a run the restart cut off is still told.
  const autopilot = globalThis.FsbPlatform?.built?.builtInAI !== false;
  try {
    const allStorage = autopilot ? await chrome.storage.session.get(null) : {};
    const sessionKeys = Object.keys(allStorage).filter(k => k.startsWith('session_'));

    for (const key of sessionKeys) {
      const persistedSession = allStorage[key];
      if (persistedSession && persistedSession.sessionId) {
        if (persistedSession.status === 'running') {
          activeSessions.set(persistedSession.sessionId, { ...persistedSession });
          automationLogger.info('Restored session from storage', {
            sessionId: persistedSession.sessionId,
            status: persistedSession.status,
            task: persistedSession.task?.substring(0, 50)
          });

          // LIFE-03 (D-04): a run that was going cannot resume -- say so
          const restoredSession = activeSessions.get(persistedSession.sessionId);
          // The run leaves a marker saying what it was doing. With one, the
          // message names the action that was in flight.
          const runMarker = allStorage['fsb_run_' + persistedSession.sessionId] || null;
          const interruptedText = (runMarker && typeof FsbLoopContext !== 'undefined' && FsbLoopContext
              && typeof FsbLoopContext.restartText === 'function')
            ? FsbLoopContext.restartText(runMarker)
            : 'Session interrupted by service worker restart. Automation cannot resume.';
          if (runMarker) {
            fsbRecordInterruptedRun(persistedSession, runMarker, interruptedText);
          }
          try {
            fsbBroadcastAutomationLifecycle({
              action: 'automationComplete',
              sessionId: persistedSession.sessionId,
              // QT-uof-2 (BROADCAST-tabId-THREAD) -- thread tabId per .planning/debug/cluster1-routing.md
              tabId: (persistedSession && typeof persistedSession.tabId === 'number') ? persistedSession.tabId : null,
              conversationId: persistedSession.conversationId || null,
              historySessionId: persistedSession.historySessionId || persistedSession.sessionId,
              result: interruptedText,
              partial: false,
              stopped: true,
              error: null,
              reason: 'service_worker_restart',
              outcome: 'stopped',
              blocker: null,
              nextStep: null,
              outcomeDetails: {
                outcome: 'stopped',
                reason: 'service_worker_restart',
                summary: interruptedText,
                blocker: null,
                nextStep: null,
                result: interruptedText,
                error: null
              },
              task: persistedSession.task || null
            }).catch((err) => {
              console.warn('[FSB] SW-wake automationComplete delivery failed', {
                sessionId: persistedSession.sessionId,
                error: err && err.message
              });
            });
          } catch (_e) { /* non-fatal: no page is listening yet */ }

          // LIFE-03 (D-05): Mark session as stopped since it cannot resume
          if (restoredSession) {
            restoredSession.status = 'stopped';
            // Persist the stopped status so next SW wake does not re-notify
            persistSession(persistedSession.sessionId, restoredSession);
          }
        } else {
          // Clean up sessions that had ended from storage
          await removePersistedSession(persistedSession.sessionId);
        }
      }
    }

    // Agent-registry bootstrap is intentionally NOT chained here: this whole
    // restore can fail before reaching this point (session.get, for example),
    // while registry reconciliation is required on every service-worker wake
    // for telemetry and dispatch correctness.
    await restorePersistedMcpVisualSessions();

    // Phase 256 Plan 03 -- restore implicit visual-session lifecycles after
    // MV3 SW eviction. Reads per-tab entries from chrome.storage.session
    // under mcpVisualSession:<tabId> and either fires immediate-clear for
    // elapsed deadlines or re-arms chrome.alarms with the original when.
    // Requirements satisfied: TIMEOUT-04 (SW-eviction replay).
    if (typeof MCPVisualSessionLifecycleUtils !== 'undefined'
        && typeof MCPVisualSessionLifecycleUtils.restoreVisualSessionLifecyclesFromStorage === 'function') {
      MCPVisualSessionLifecycleUtils.restoreVisualSessionLifecyclesFromStorage()
        .catch((err) => {
          console.warn('[FSB MCP] restoreVisualSessionLifecyclesFromStorage failed (non-blocking):', err && err.message);
        });
    }

    // Phase 14 Plan 03 (v0.11.0) -- restore survivable trigger registry after
    // MV3 SW eviction / cold boot. Reads the single fsbTriggerRegistry envelope
    // from chrome.storage.session, re-arms non-elapsed armed snapshots with
    // their original deadline_at, drops terminal/expired entries, and sweeps
    // orphan fsbTrigger:* alarms (D-07.2 / D-08). Non-blocking .catch so a
    // reconcile failure never aborts SW bootstrap.
    // Requirements satisfied: SURV-03 (cold-boot reconcile + orphan sweep).
    if (typeof FsbTriggerLifecycle !== 'undefined'
        && typeof FsbTriggerLifecycle.restoreTriggersFromStorage === 'function') {
      FsbTriggerLifecycle.restoreTriggersFromStorage()
        .catch((err) => {
          console.warn('[FSB TRG] restoreTriggersFromStorage failed (non-blocking):', err && err.message);
        });
    }

    // Hydrate the operator-configured trigger cap (fsbTriggerCap in
    // chrome.storage.local) so armTrigger enforces the configured value, not
    // the static default. Best-effort + non-blocking, mirroring the restore
    // above; live changes are picked up by the storage.onChanged listener.
    if (typeof FsbTriggerManager !== 'undefined'
        && typeof FsbTriggerManager.loadCapFromStorage === 'function') {
      FsbTriggerManager.loadCapFromStorage()
        .catch((err) => {
          console.warn('[FSB TRG] loadCapFromStorage failed (non-blocking):', err && err.message);
        });
    }

    automationLogger.logServiceWorker('sessions_restored', { count: activeSessions.size });
  } catch (error) {
    automationLogger.warn('Failed to restore sessions from storage', { error: error.message });
  }
}

// Start unrelated session recovery and delegation authority recovery as
// independent wake chains. Registry readiness is published for consumers such
// as telemetry, while delegation remains fail-closed behind successful registry
// hydration.
function restoreServiceWorkerStateOnWake() {
  // Bring the previous worker's log tail back so get_logs can still explain a run
  // that finished right before this restart. Merge-only; failures are non-fatal.
  try {
    if (typeof automationLogger !== 'undefined' && automationLogger
        && typeof automationLogger.loadLogs === 'function') {
      Promise.resolve(automationLogger.loadLogs()).catch(() => {});
    }
  } catch (_logRestoreErr) { /* best-effort */ }

  const registry = Promise.resolve()
    .then(() => bootstrapAgentRegistry());
  globalThis.fsbAgentRegistryReady = registry.catch((error) => {
    console.warn('FSB: Failed to bootstrap agent registry on wake:', error);
  });

  const sessions = Promise.resolve()
    .then(() => restoreSessionsFromStorage())
    .catch((error) => {
      console.warn('FSB: Failed to restore sessions on wake:', error);
    });
  globalThis.fsbSessionsReady = sessions;

  const delegation = registry
    .then(() => bootstrapDelegationController())
    .catch((error) => {
      console.warn('[FSB] Delegation controller bootstrap failed:', error && error.message);
    });
  const replayRecovery = typeof fsbRestoreLatticeReplayCheckpoints === 'function'
    ? Promise.all([registry, sessions])
      .then(() => fsbRestoreLatticeReplayCheckpoints())
      .catch((error) => {
        console.warn('[FSB] Lattice replay recovery failed:', error && error.message);
      })
    : Promise.resolve();
  return Promise.all([sessions, globalThis.fsbAgentRegistryReady, delegation, replayRecovery]);
}

// Immediately restore service-worker state on both worker restarts and browser
// startups. Each chain catches its own failure before the aggregate settles.
restoreServiceWorkerStateOnWake();

// Periodic cleanup of stale sessions (every 5 minutes)
setInterval(async () => {
  const now = Date.now();
  for (const [sessionId, session] of activeSessions) {
    // LIFE-01: Never delete a session that is actively running
    if (session.status === 'running') {
      continue;
    }
    // Remove sessions whose tab no longer exists
    if (session.tabId) {
      try {
        await chrome.tabs.get(session.tabId);
      } catch {
        if (session.status === 'running') {
          automationLogger.warn('Stale cleanup: tab gone but session still running, skipping', { sessionId, tabId: session.tabId });
          continue;
        }
        const closedTabId = session.tabId;
        if (fsbReplayHandleRemovedTab(session, closedTabId)) {
          automationLogger.warn('Stale cleanup: replay tab gone, updated replay session', {
            sessionId,
            tabId: closedTabId,
            replacementTabId: session.tabId,
            finalizing: session._replayFinalizing === true
          });
          continue;
        }
        automationLogger.info('Removing session for closed tab', { sessionId, tabId: session.tabId });
        activeSessions.delete(sessionId);
        removePersistedSession(sessionId);
      }
    }
  }
  // Stop keep-alive if no running sessions remain
  const hasActiveSession = [...activeSessions.values()].some(s =>
    s.status === 'running' || s.status === 'replaying'
  );
  if (!hasActiveSession) stopKeepAlive();
}, 5 * 60 * 1000);

// Track content script ready status per tab
let contentScriptReadyStatus = new Map();

// Global analytics instance
let globalAnalytics = null;

// Content script communication health tracking
let contentScriptHealth = new Map();

// Track active content script ports per tab for persistent connections
const contentScriptPorts = new Map();

// Tabs whose main frame committed a new document that no content script has
// reported in from yet. Content scripts only arrive through executeScript, so
// such a document cannot answer a message: probing it only burns timeouts, and
// Safari does not fail a send to a tab with no receiver quickly. A worker
// restart empties the set, which simply falls back to probing.
const contentScriptAbsentTabs = new Set();
// How many documents have committed in each tab. An injection reads it before
// and after, which tells it that its document left meanwhile.
const contentScriptDocumentCommits = new Map();
// How long checkContentScriptHealth waits on such a document's one probe. A
// page the back/forward cache restored keeps its content script and answers
// well within it.
const CONTENT_SCRIPT_ABSENT_PROBE_MS = 300;

// Safari: what keeps the worker loaded while a task runs. The pages' ports
// above do, and utils/worker-awake.js, which only Safari's build loads, sees to
// it that a running task has one.
if (globalThis.FsbWorkerAwake) {
  globalThis.fsbWorkerAwake = globalThis.FsbWorkerAwake.create({
    pages: () => contentScriptPorts.size,
    // The tabs of the tasks at work, and the one whose microphone is on.
    tabs: () => Array.from(new Set([...activeSessions.values()]
      .filter((session) => session && ['running', 'replaying'].includes(session.status) && Number.isInteger(session.tabId))
      .map((session) => session.tabId)
      .concat(Number.isInteger(globalThis.fsbVoice?.tab()) ? [globalThis.fsbVoice.tab()] : []))),
    inject: (tabId) => ensureContentScriptInjected(tabId, 1),
    log: (message, data) => automationLogger.warn(message, data)
  });
}

// Listen for persistent port connections from content scripts
chrome.runtime.onConnect.addListener((port) => {
  armMcpBridge('runtime.onConnect');
  debugLog('[FSB Background] onConnect received, port name:', port.name);
  // An older MCP server's card fill (vaultProtocol 1) is approved in the
  // Control Panel. vault/vault-fill.js accepts only the
  // Control Panel page in the tab it opened for the prompt.
  if (port.name === 'fsb-card-approval') {
    if (globalThis.fsbVaultFill && typeof globalThis.fsbVaultFill.servePaymentApprovalPort === 'function') {
      globalThis.fsbVaultFill.servePaymentApprovalPort(port);
    } else {
      port.disconnect();
    }
    return;
  }
  // The on-page vault sheet (ui/credential-sheet.html). Its messages carry
  // what the user types (a PIN, a login), so they travel on this port, which
  // only the worker receives, and are never logged. vault/vault-fill.js
  // checks the sender and the request's nonce.
  if (port.name === 'fsb-credential-sheet') {
    const vaultFill = globalThis.fsbVaultFill;
    if (vaultFill && typeof vaultFill.serveSheetPort === 'function') vaultFill.serveSheetPort(port);
    else port.disconnect();
    return;
  }
  // The text box and the cards of the Heads up bar (ui/heads-up.html). What
  // the user types travels here, and the controller lets a frame in only with
  // the token this worker gave its tab. Never logged.
  if (port.name === FsbHeadsUp.PORT) {
    globalThis.fsbHeadsUp.servePort(port);
    return;
  }
  // The microphone of voice input has something to say (offscreen/voice-host.js).
  // What the user says travels here, so nothing about it is logged.
  if (port.name === FsbVoice.PORT) {
    globalThis.fsbVoice.servePort(port);
    return;
  }
  // Safari: the Control Panel asks about the Mac's microphone and tests it
  // (utils/native-mic.js, which only Safari's build loads). Levels travel
  // here, never sound. Only the Control Panel's own page may ask.
  if (port.name === 'fsb-mic-test') {
    const page = globalThis.FsbVaultService?.pageOfSender?.(port.sender, chrome.runtime.id);
    if (globalThis.fsbNativeMic && page === 'vault_page') globalThis.fsbNativeMic.servePort(port);
    else port.disconnect();
    return;
  }
  // FSB's own pages calling the vault (vault/vault-page-client.js), one call
  // per port. fsbVault.servePort serves only the Vault page; every other
  // sender is refused there. PINs and typed values travel here, so nothing
  // about these ports is logged.
  if (port.name === 'fsb-vault') {
    const vault = globalThis.fsbVault;
    if (vault && typeof vault.servePort === 'function') vault.servePort(port);
    else port.disconnect();
    return;
  }
  if (port.name === 'fsb-session-export-v2') {
    const transport = globalThis.FsbMcpSessionExportPort;
    if (!transport || typeof transport.serveExportPort !== 'function') {
      try { port.postMessage({ type: 'error', code: 'session_export_unavailable', error: 'Session export transport is unavailable' }); } catch (_error) {}
      return;
    }
    transport.serveExportPort(port, async ({ sessionId, format, emit }) => {
      const journal = globalThis.FsbMcpLatticeJournal;
      if (!journal || typeof journal.streamSessionExport !== 'function' ||
          !(await journal.hasSession(sessionId))) {
        const error = new Error('Journal-backed session not found');
        error.code = 'session_export_not_found';
        throw error;
      }
      return journal.streamSessionExport(sessionId, format, emit);
    });
    return;
  }
  if (port.name === 'content-script') {
    const tabId = port.sender?.tab?.id;
    const frameId = port.sender?.frameId;
    debugLog('[FSB Background] Content script port connection', { tabId, frameId });
    if (!tabId || frameId !== 0) {
      debugLog('[FSB Background] Ignoring non-main-frame port');
      return; // Main frame only
    }

    contentScriptPorts.set(tabId, {
      port,
      connectedAt: Date.now(),
      lastHeartbeat: Date.now()
    });
    contentScriptAbsentTabs.delete(tabId);
    enforceMapLimit(contentScriptPorts, MAX_CONTENT_SCRIPT_ENTRIES);
    debugLog('[FSB Background] Port stored for tab:', tabId);

    automationLogger.logComm(null, 'receive', 'port_connected', true, { tabId });

    port.onMessage.addListener((msg) => {
      if (msg.type === 'ready') {
        // Update heartbeat timestamp when ready message is received
        const portInfo = contentScriptPorts.get(tabId);
        if (portInfo) portInfo.lastHeartbeat = Date.now();

        contentScriptReadyStatus.set(tabId, {
          ready: true,
          timestamp: msg.timestamp,
          url: msg.url,
          method: 'port'
        });
        automationLogger.logComm(null, 'receive', 'port_ready', true, { tabId, url: msg.url });
        replayMcpVisualSessionForTab(tabId, { now: Date.now(), source: 'port_ready' })
          .then((replayed) => replayed || replayMcpVisualLifecycleForTab(tabId))
          .catch((error) => {
            automationLogger.debug('MCP visual-session replay on port ready failed', {
              tabId,
              error: error?.message || String(error),
            });
          });
      } else if (msg.type === 'heartbeat-ack') {
        const portInfo = contentScriptPorts.get(tabId);
        if (portInfo) portInfo.lastHeartbeat = Date.now();
      } else if (msg.type === 'spaNavigation') {
        // Handle SPA navigation notification via port
        const status = contentScriptReadyStatus.get(tabId);
        if (status) {
          status.url = msg.url;
          status.lastSpaNav = Date.now();
        }
        automationLogger.logComm(null, 'receive', 'spa_nav_port', true, { tabId, url: msg.url, method: msg.method });
      }
    });

    port.onDisconnect.addListener(() => {
      if (contentScriptPorts.get(tabId)?.port !== port) return;
      contentScriptPorts.delete(tabId);
      contentScriptReadyStatus.delete(tabId);
      contentScriptHealth.delete(tabId);
      automationLogger.logComm(null, 'receive', 'port_disconnected', true, { tabId });
    });
  }
});

// Clear content script state on navigation to prevent stale state issues
chrome.webNavigation.onCommitted.addListener((details) => {
  if (details.frameId !== 0) return; // Main frame only

  armMcpBridge('webNavigation.onCommitted');

  const tabId = details.tabId;

  // Clear all state for this tab
  contentScriptReadyStatus.delete(tabId);
  contentScriptHealth.delete(tabId);

  // Disconnect existing port if any
  const portInfo = contentScriptPorts.get(tabId);
  if (portInfo) {
    try { portInfo.port.disconnect(); } catch (e) {}
    contentScriptPorts.delete(tabId);
  }

  // The new document starts without a content script.
  contentScriptAbsentTabs.add(tabId);
  contentScriptDocumentCommits.set(tabId, (contentScriptDocumentCommits.get(tabId) || 0) + 1);

  // Safari: the new document of an agent's tab gets the dialog guard, ideally
  // before its own scripts can open a dialog.
  FSB_DIALOG_GUARD_TABS.delete(tabId);
  fsbEnsureDialogGuard(tabId, details.url).catch(() => {});

  // Phase 243 plan 02 (BG-04 / D-03): emit a LOG-04
  // 'agent-tab-user-navigation' diagnostic when the user (typed,
  // auto_bookmark, reload, link) navigates an agent-owned tab. The
  // helper applies frameId / transitionType / legacy:* / 500ms-stamp
  // suppression filters internally and is a no-op when any precondition
  // fails. EMISSION-only: no session.status mutation, no pause/resume
  // primitive (CONTEXT specifics line 67-68).
  try {
    if (typeof FsbAgentNavEmission !== 'undefined'
        && FsbAgentNavEmission
        && typeof FsbAgentNavEmission._maybeEmitUserNavigation === 'function') {
      FsbAgentNavEmission._maybeEmitUserNavigation(
        details,
        globalThis.fsbAgentRegistryInstance,
        Date.now()
      );
    }
  } catch (_e) { /* swallow -- diagnostic is best-effort */ }

  // The bar, a run's pill or an open answer goes on in the new document.
  globalThis.fsbHeadsUp?.restore(tabId, { inject: true }).catch(() => {});

  automationLogger.logComm(null, 'nav', 'state_cleared', true, {
    tabId,
    transitionType: details.transitionType,
    url: details.url
  });

  fsbTriggerRearmLiveObserversForTab(tabId, 'webNavigation.onCommitted')
    .catch((err) => {
      console.warn('[FSB TRG] live-observe webNavigation re-arm failed (non-blocking):', err && err.message);
    });
});

chrome.tabs.onUpdated.addListener((tabId, changeInfo) => {
  if (!changeInfo || changeInfo.status !== 'complete') return;
  fsbTriggerRearmLiveObserversForTab(tabId, 'tabs.onUpdated.complete')
    .catch((err) => {
      console.warn('[FSB TRG] live-observe tabs.onUpdated re-arm failed (non-blocking):', err && err.message);
    });
  // A page an agent opened or navigated: its tick was broadcast before this
  // document existed. sendSessionStatus injects the content script if needed.
  replayMcpVisualLifecycleForTab(tabId)
    .catch((err) => {
      automationLogger.debug('MCP visual lifecycle replay on tab complete failed', {
        tabId,
        error: err?.message || String(err),
      });
    });
});

// PERF: Clean up all state when a tab is closed to prevent memory leaks
chrome.tabs.onRemoved.addListener((tabId) => {
  contentScriptPorts.delete(tabId);
  contentScriptReadyStatus.delete(tabId);
  contentScriptHealth.delete(tabId);
  contentScriptAbsentTabs.delete(tabId);
  contentScriptDocumentCommits.delete(tabId);
  fsbDropDialogGuardTabs([tabId]).catch(() => {});
  // A closed tab cannot still be acting or watching; drop its icon claims so
  // they cannot outrank a live one.
  try { if (globalThis.fsbActionIcon) globalThis.fsbActionIcon.dropTab(tabId); } catch (_e) { /* icon is presentation-only */ }

  // Clean up any active sessions for this tab
  for (const [sessionId, session] of activeSessions) {
    if (fsbReplayHandleRemovedTab(session, tabId)) continue;
    if (session.tabId === tabId) {
      // LIFE-02 (D-02): Say so BEFORE removing the session
      try {
        fsbBroadcastAutomationLifecycle({
          action: 'automationComplete',
          sessionId: sessionId,
          // QT-uof-2 (BROADCAST-tabId-THREAD) -- thread tabId; the for-loop key is sessionId
          // but the value is `session` with .tabId. Falls back to the loop variable tabId
          // (the tab being torn down) for parity with the onTabRemoved closure scope.
          tabId: (session && typeof session.tabId === 'number') ? session.tabId : (typeof tabId === 'number' ? tabId : null),
          conversationId: session.conversationId || null,
          historySessionId: session.historySessionId || sessionId,
          result: 'Tab was closed during automation.',
          partial: false,
          stopped: true,
          error: null,
          reason: 'tab_closed',
          outcome: 'stopped',
          blocker: null,
          nextStep: null,
          outcomeDetails: {
            outcome: 'stopped',
            reason: 'tab_closed',
            summary: 'Tab was closed during automation.',
            blocker: null,
            nextStep: null,
            result: 'Tab was closed during automation.',
            error: null
          },
          task: session.task || null
        }).catch((err) => {
          console.warn('[FSB] Tab-close automationComplete delivery failed', { sessionId, error: err && err.message });
        });
      } catch (_e) { /* non-fatal */ }

      // LIFE-02 (D-03): Clean up visual overlays on other tabs
      try {
        endSessionOverlays(session, 'tab_closed');
      } catch (_e) { /* tab already gone, overlay cleanup is best-effort */ }

      session.status = 'stopped';
      activeSessions.delete(sessionId);
      removePersistedSession(sessionId);
    }
  }
});

// Phase 237 -- registry tab-release hook.
// Standalone listener (NOT a modification of the two existing onRemoved listeners
// for session/port cleanup above and the keyboard-emulator detach further below).
// releaseTab is idempotent per registry contract (plan-01 task 1 test 7), so
// duplicate fires from listener reordering or future consolidation are no-ops.
chrome.tabs.onRemoved.addListener((tabId) => {
  try {
    if (globalThis.fsbAgentRegistryInstance &&
        typeof globalThis.fsbAgentRegistryInstance.releaseTab === 'function') {
      // Fire-and-forget: releaseTab is internally promise-chain-locked.
      // Matches the non-blocking pattern of the existing v0.9.36 cleanup listeners.
      globalThis.fsbAgentRegistryInstance.releaseTab(tabId);
    }
  } catch (err) {
    // Defensive: never let registry errors stop the existing onRemoved cleanup chain.
  }
});

// Agent-action child-tab routing. openerTabId alone cannot distinguish an
// agent-triggered popup from a human Cmd-click on the same owned page. Require
// a live, in-memory action intent for that opener before pooling the child.
// Explicit open_tab routes bind their created tab directly and do not rely on
// this listener. Intents are never persisted, so a service-worker restart
// fails safe by leaving an uncertain child unowned.
chrome.tabs.onCreated.addListener((tab) => {
  try {
    if (!tab || typeof tab.id !== 'number') return;
    if (typeof tab.openerTabId !== 'number') return;
    var provenance = globalThis.FsbAgentTabSpawnProvenance;
    if (!provenance || typeof provenance.match !== 'function') return;
    var intent = provenance.match(tab.openerTabId);
    if (!intent || typeof intent.agentId !== 'string') return;
    var reg = globalThis.fsbAgentRegistryInstance;
    if (!reg || typeof reg.findAgentByTabId !== 'function') return;
    if (reg.findAgentByTabId(tab.openerTabId) !== intent.agentId) return;
    if (typeof reg.bindTab === 'function') {
      // 'spawned': the agent's action opened this tab, so it turns into an
      // orphan other agents may close if the agent leaves it behind.
      reg.bindTab(intent.agentId, tab.id, { forced: true, origin: 'spawned' });
      // The autopilot run whose call opened it may work in it (ai/loop-tools.js scope).
      if (typeof intent.opened === 'function') intent.opened(tab.id);
    }
  } catch (_err) {
    // Defensive: never let registry errors stop other onCreated listeners.
  }
});

// An orphan (a tab an agent opened and then left) becomes the user's once the
// user brings it forward or navigates it, and agents may no longer close it.
// A redirect the page makes by itself does not count. Tabs an agent holds are
// left alone: their commits are the agent's own navigations.
function fsbForgetOrphanTabOnUserTouch(tabId) {
  var reg = globalThis.fsbAgentRegistryInstance;
  if (!reg || typeof reg.forgetOrphanTab !== 'function' || typeof tabId !== 'number') return;
  if (typeof reg.isOrphanTab === 'function' && !reg.isOrphanTab(tabId)) return;
  var forgotten = reg.forgetOrphanTab(tabId);
  if (forgotten && typeof forgotten.catch === 'function') forgotten.catch(function () {});
}

// When the active tab closes, Chrome brings another tab in its window forward
// by itself. That is not the user choosing the tab, so an orphan it lands on
// stays an orphan; otherwise an agent closing a row of orphans would see the
// next one turn into the user's tab before it got to it. Any tab closing in a
// window counts, as tabs.onRemoved does not say whether it was the active one.
// close_tab notes its window before it closes an active tab (globalThis
// fsbNoteTabClosingInWindow), so its own closes hold whichever of the two
// events arrives first. Memory only: one time per window.
var FSB_TAB_CLOSE_ACTIVATION_MS = 1000;
var fsbTabClosedAtByWindow = new Map();

function fsbNoteTabClosingInWindow(windowId) {
  if (typeof windowId !== 'number') return;
  fsbTabClosedAtByWindow.set(windowId, Date.now());
}

function fsbActivationFollowsTabClose(windowId) {
  var closedAt = fsbTabClosedAtByWindow.get(windowId);
  if (typeof closedAt !== 'number') return false;
  if (Date.now() - closedAt < FSB_TAB_CLOSE_ACTIVATION_MS) return true;
  fsbTabClosedAtByWindow.delete(windowId);
  return false;
}

globalThis.fsbNoteTabClosingInWindow = fsbNoteTabClosingInWindow;

chrome.tabs.onRemoved.addListener(function (_tabId, removeInfo) {
  try {
    if (!removeInfo || typeof removeInfo.windowId !== 'number') return;
    // A closing window brings nothing forward in it.
    if (removeInfo.isWindowClosing === true) fsbTabClosedAtByWindow.delete(removeInfo.windowId);
    else fsbNoteTabClosingInWindow(removeInfo.windowId);
  } catch (_err) { /* never block other onRemoved listeners */ }
});

chrome.tabs.onActivated.addListener(function (activeInfo) {
  try {
    if (activeInfo && fsbActivationFollowsTabClose(activeInfo.windowId)) return;
    fsbForgetOrphanTabOnUserTouch(activeInfo && activeInfo.tabId);
  } catch (_err) { /* never block other onActivated listeners */ }
});

chrome.webNavigation.onCommitted.addListener(function (details) {
  try {
    if (!details || details.frameId !== 0) return;
    var qualifiers = Array.isArray(details.transitionQualifiers) ? details.transitionQualifiers : [];
    if (qualifiers.indexOf('client_redirect') !== -1 || qualifiers.indexOf('server_redirect') !== -1) return;
    fsbForgetOrphanTabOnUserTouch(details.tabId);
  } catch (_err) { /* never block other onCommitted listeners */ }
});

// Send periodic heartbeats to keep port connections validated
// PERF: Store interval ID so it can be cleared on suspension
const _heartbeatIntervalId = setInterval(() => {
  for (const [tabId, portInfo] of contentScriptPorts.entries()) {
    try {
      portInfo.port.postMessage({ type: 'heartbeat', timestamp: Date.now() });
    } catch (e) {
      // Port disconnected, cleanup will handle via onDisconnect
    }
  }
}, 3000);

// PERF: Clean up on service worker suspension
chrome.runtime.onSuspend.addListener(() => {
  clearInterval(_heartbeatIntervalId);
  contentScriptPorts.clear();
  contentScriptReadyStatus.clear();
  contentScriptHealth.clear();
});

// Failure classification system
const FAILURE_TYPES = {
  COMMUNICATION: 'communication',
  DOM: 'dom',
  SELECTOR: 'selector',
  NETWORK: 'network',
  TIMEOUT: 'timeout',
  PERMISSION: 'permission',
  BF_CACHE: 'bfcache'  // Back/forward cache issue
};

// Helper function to check if URL is restricted for content script access
function isRestrictedURL(url) {
  if (!url) return true;
  
  const restrictedProtocols = [
    'chrome://',
    'chrome-extension://',
    'moz-extension://',
    'safari-web-extension://',
    'edge://',
    'about:',
    'file://'
  ];
  
  const restrictedPages = [
    'chrome://extensions/',
    'chrome://settings/',
    'chrome://newtab/',
    'chrome://history/',
    'chrome://bookmarks/',
    'chrome://downloads/',
    'chrome://flags/',
    'chrome://version/',
    'chrome://webstore/',
    'edge://extensions/',
    'edge://settings/',
    'about:blank',
    'about:newtab'
  ];
  
  // Check exact matches first
  if (restrictedPages.some(page => url.startsWith(page))) {
    return true;
  }
  
  // Check protocol restrictions
  return restrictedProtocols.some(protocol => url.startsWith(protocol));
}

// Get user-friendly page type description
function getPageTypeDescription(url) {
  if (url.startsWith('chrome://')) return 'Chrome internal page';
  if (url.startsWith('chrome-extension://')) return 'Chrome extension page';
  if (url.startsWith('safari-web-extension://')) return 'Safari extension page';
  if (url.startsWith('edge://')) return 'Edge internal page';
  if (url.startsWith('about:')) return 'Browser internal page';
  if (url.startsWith('file://')) return 'Local file';
  return 'Restricted page';
}

// Content script health monitoring with enhanced timeout and retry
async function checkContentScriptHealth(tabId, timeout = 4000) {
  try {
    // Quick check: use port if available and recently active (10s window)
    let portInfo = contentScriptPorts.get(tabId);
    if (portInfo && Date.now() - portInfo.lastHeartbeat < 10000) {
      contentScriptHealth.set(tabId, {
        lastCheck: Date.now(),
        healthy: true,
        failures: 0,
        method: 'port'
      });
      return true;
    }

    // A document that committed since the last ready signal holds no content
    // script unless the back/forward cache restored the page with its old one,
    // which answers at once. One short probe stands in for the port wait and
    // the retried probes below, which would only spend their timeouts before
    // the injection.
    if (!portInfo && contentScriptAbsentTabs.has(tabId)) {
      let probeTimer = null;
      const response = await Promise.race([
        fsbSendToMainFrame(tabId, { action: 'healthCheck' }).catch(() => null),
        new Promise((resolve) => {
          probeTimer = setTimeout(() => resolve(null), Math.min(timeout, CONTENT_SCRIPT_ABSENT_PROBE_MS));
        })
      ]);
      clearTimeout(probeTimer);
      if (!response || !response.success) throw new Error('No content script in this document yet');
      // It answered, so this document does hold one.
      contentScriptAbsentTabs.delete(tabId);
      contentScriptHealth.set(tabId, {
        lastCheck: Date.now(),
        healthy: true,
        failures: 0,
        method: 'message'
      });
      return true;
    }

    // If port not found but we know content script should be there,
    // wait briefly for port reconnection (service worker may have just woken)
    if (!portInfo) {
      automationLogger.debug('Port not found, waiting for potential reconnection', { tabId });
      await new Promise(r => setTimeout(r, 1000)); // Wait 1 second
      portInfo = contentScriptPorts.get(tabId);
      if (portInfo && Date.now() - portInfo.lastHeartbeat < 10000) {
        automationLogger.logComm(null, 'health', 'port_reconnected', true, { tabId });
        contentScriptHealth.set(tabId, {
          lastCheck: Date.now(),
          healthy: true,
          failures: 0,
          method: 'port_reconnect'
        });
        return true;
      }
    }

    // Adaptive timeout for known heavy sites (Google, YouTube)
    let adjustedTimeout = timeout;
    try {
      const tab = await chrome.tabs.get(tabId);
      if (tab.url?.includes('google.com') || tab.url?.includes('youtube.com')) {
        adjustedTimeout = Math.min(timeout * 2.5, 10000);
        automationLogger.debug('Using extended timeout for heavy site', { tabId, url: tab.url, timeout: adjustedTimeout });
      }
    } catch (e) {
      // Tab might not exist, continue with default timeout
    }

    // Message-based check with internal retry
    for (let msgAttempt = 1; msgAttempt <= 2; msgAttempt++) {
      try {
        debugLog('[FSB Background] Sending healthCheck to tab:', { tabId, attempt: msgAttempt });
        // CRITICAL: Use frameId: 0 to target ONLY the main frame
        // (fsbSendToMainFrame; in Safari an empty answer is asked again
        // through the page, so a tab whose messages come back empty is not
        // re-injected on every call).
        const healthCheckPromise = fsbSendToMainFrame(tabId, {
          action: 'healthCheck'
        });

        const timeoutPromise = new Promise((_, reject) =>
          setTimeout(() => reject(new Error('Health check timeout')), adjustedTimeout)
        );

        const response = await Promise.race([healthCheckPromise, timeoutPromise]);
        debugLog('[FSB Background] healthCheck response', response);

        if (response && response.success) {
          debugLog('[FSB Background] healthCheck successful for tab:', tabId);
          contentScriptHealth.set(tabId, {
            lastCheck: Date.now(),
            healthy: true,
            failures: 0,
            method: 'message'
          });
          return true;
        }
      } catch (e) {
        debugLog('[FSB Background] healthCheck failed', { tabId, error: e.message });
        if (msgAttempt < 2) {
          automationLogger.debug('Message health check failed, retrying', { tabId, attempt: msgAttempt, error: e.message });
          await new Promise(r => setTimeout(r, 500));
        }
      }
    }

    // All attempts failed
    const health = contentScriptHealth.get(tabId) || { failures: 0 };
    health.lastCheck = Date.now();
    health.healthy = false;
    health.failures++;
    health.lastError = 'All health check attempts failed';
    contentScriptHealth.set(tabId, health);
    return false;
  } catch (error) {
    const health = contentScriptHealth.get(tabId) || { failures: 0 };
    health.lastCheck = Date.now();
    health.healthy = false;
    health.failures++;
    health.lastError = error.message;
    contentScriptHealth.set(tabId, health);
    return false;
  }
}

// Wait for content script to be ready before starting automation
// This prevents the race condition where automation starts before port is established
async function waitForContentScriptReady(tabId, timeout = 5000) {
  const startTime = Date.now();
  const pollInterval = 200;

  while (Date.now() - startTime < timeout) {
    // Check if port is established and has recent heartbeat
    const portInfo = contentScriptPorts.get(tabId);
    if (portInfo && Date.now() - portInfo.lastHeartbeat < 10000) {
      automationLogger.debug('Content script ready via port', { tabId });
      return true;
    }

    // Check if ready status is set
    const readyStatus = contentScriptReadyStatus.get(tabId);
    if (readyStatus && readyStatus.ready) {
      automationLogger.debug('Content script ready via status', { tabId });
      return true;
    }

    await new Promise(r => setTimeout(r, pollInterval));
  }

  // Timeout reached - try to ensure content script is injected
  automationLogger.debug('Content script ready timeout, ensuring injection', { tabId });
  await ensureContentScriptInjected(tabId);

  // Give it one more check after injection
  const portInfo = contentScriptPorts.get(tabId);
  if (portInfo && Date.now() - portInfo.lastHeartbeat < 10000) {
    automationLogger.debug('Content script ready after injection', { tabId });
    return true;
  }

  const readyStatus = contentScriptReadyStatus.get(tabId);
  if (readyStatus && readyStatus.ready) {
    automationLogger.debug('Content script ready via status after injection', { tabId });
    return true;
  }

  automationLogger.debug('Content script readiness uncertain, proceeding anyway', { tabId });
  return false;
}

function getContentScriptDiagnosticsForTab(tabId, activeTabUrl = '') {
  const portInfo = tabId ? contentScriptPorts.get(tabId) : null;
  const readyStatus = tabId ? contentScriptReadyStatus.get(tabId) : null;
  const lastHeartbeatAt = portInfo?.lastHeartbeat || readyStatus?.timestamp || null;
  const lastHeartbeatAgeMs = lastHeartbeatAt ? Math.max(0, Date.now() - lastHeartbeatAt) : null;
  const readinessSource = portInfo
    ? 'port'
    : (readyStatus?.method || (readyStatus?.ready ? 'ready-status' : null));

  return {
    ready: Boolean(readyStatus?.ready || (portInfo && lastHeartbeatAgeMs !== null && lastHeartbeatAgeMs <= 10000)),
    portConnected: Boolean(portInfo),
    lastHeartbeatAgeMs,
    lastReadyAt: readyStatus?.timestamp || null,
    lastReadyUrl: readyStatus?.url || activeTabUrl || null,
    readinessSource
  };
}

let mcpInstallInstanceIdPromise = null;
async function getMcpAttachmentMetadata() {
  if (!mcpInstallInstanceIdPromise) {
    mcpInstallInstanceIdPromise = (async () => {
      const key = 'mcpInstallInstanceId';
      const stored = await chrome.storage.local.get(key);
      if (typeof stored[key] === 'string' && stored[key]) return stored[key];
      const id = crypto.randomUUID();
      await chrome.storage.local.set({ [key]: id });
      return id;
    })().catch((error) => { mcpInstallInstanceIdPromise = null; throw error; });
  }
  const [installInstanceId, windows] = await Promise.all([
    mcpInstallInstanceIdPromise,
    chrome.windows.getAll({ windowTypes: ['normal'] })
  ]);
  return {
    extensionId: chrome.runtime.id,
    extensionVersion: chrome.runtime.getManifest().version,
    installInstanceId,
    normalWindowCount: windows.filter(window => window.incognito === false).length
  };
}

async function collectMcpDiagnosticsSnapshot() {
  let activeTab = null;

  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (tab && tab.incognito === false) {
      const currentUrl = tab.url || '';
      activeTab = {
        id: Number.isFinite(tab.id) ? tab.id : null,
        url: currentUrl,
        title: tab.title || '',
        windowId: Number.isFinite(tab.windowId) ? tab.windowId : null,
        restricted: isRestrictedURL(currentUrl),
        pageType: currentUrl ? (isRestrictedURL(currentUrl) ? getPageTypeDescription(currentUrl) : 'Web page') : 'No active tab'
      };
    }
  } catch (_error) {}

  let attachment = null;
  let tabsSummary = null;
  try {
    attachment = await getMcpAttachmentMetadata();
    const [windows, tabs] = await Promise.all([
      chrome.windows.getAll({ windowTypes: ['normal'] }),
      chrome.tabs.query({})
    ]);
    const normalWindowIds = new Set(windows.filter(window => window.incognito === false).map(window => window.id));
    tabsSummary = {
      totalWindows: normalWindowIds.size,
      totalTabs: tabs.filter(tab => tab.incognito === false && normalWindowIds.has(tab.windowId)).length,
      activeTabId: activeTab?.id ?? null
    };
  } catch (_error) {}

  let bridgeClient = null;
  try {
    if (chrome.storage?.session?.get) {
      const stored = await chrome.storage.session.get(['mcpBridgeState']);
      bridgeClient = stored?.mcpBridgeState || null;
    }
  } catch (_error) {}

  if (attachment && bridgeClient) {
    attachment.connectedAt = bridgeClient.lastConnectedAt || null;
  }

  return {
    success: true,
    activeTab,
    incognitoExcluded: true,
    builtInAI: globalThis.FsbPlatform?.caps?.builtInAI,
    contentScript: getContentScriptDiagnosticsForTab(activeTab?.id, activeTab?.url),
    bridgeClient,
    attachment,
    tabsSummary
  };
}

// Enhanced content script injection with retry logic and page load checks
const contentScriptInjectionFlights = new Map();
async function injectContentScripts(tabId) {
  const commits = contentScriptDocumentCommits.get(tabId) || 0;
  // Clear re-injection guards so content scripts re-initialize with fresh extension context.
  // After extension reload, old content scripts have invalidated chrome.runtime contexts.
  // This lets the new injection create scripts with valid chrome.runtime.id.
  await chrome.scripting.executeScript({
    target: { tabId, frameIds: [0] },
    world: 'ISOLATED',
    injectImmediately: true,
    func: () => {
      globalThis.__FSB_AUTOMATION_LOGGER_LOADED__ = false;
      if (window.FSB) window.FSB = undefined;
      window.__FSB_SKIP_INIT__ = false;
      // A page that has only just begun to load has no body yet. One that has
      // loaded without a body, such as an SVG file, never gets one.
      if (!document.body && document.readyState === 'loading') {
        return new Promise((resolve) => document.addEventListener('DOMContentLoaded', () => resolve(), { once: true }));
      }
    }
  });

  await chrome.scripting.executeScript({
    target: { tabId, frameIds: [0] },  // frameIds: [0] = main frame only
    files: CONTENT_SCRIPT_FILES,
    world: 'ISOLATED',  // Explicitly specify isolated world
    injectImmediately: true  // Don't wait for document_idle
  });
  // The document now holds a content script, unless it left meanwhile.
  if ((contentScriptDocumentCommits.get(tabId) || 0) === commits) contentScriptAbsentTabs.delete(tabId);
}

// `absent`: the caller just heard from Chrome that nothing listens on the page.
async function ensureContentScriptInjected(tabId, maxRetries = 3, { absent = false } = {}) {
  let flight = contentScriptInjectionFlights.get(tabId);
  if (!flight) {
    flight = ensureContentScriptInjectedUnlocked(tabId, maxRetries, absent);
    contentScriptInjectionFlights.set(tabId, flight);
    flight.finally(() => {
      if (contentScriptInjectionFlights.get(tabId) === flight) contentScriptInjectionFlights.delete(tabId);
    }).catch(() => {});
  }
  return Promise.race([flight,
    new Promise((_, reject) => setTimeout(() => {
      // A flight whose Chrome callback never arrives must not pin the tab;
      // the next caller starts a fresh injection.
      if (contentScriptInjectionFlights.get(tabId) === flight) contentScriptInjectionFlights.delete(tabId);
      const error = new Error('Content script injection timed out');
      error.code = 'PAGE_UNRESPONSIVE';
      reject(error);
    }, 12000))]);
}

async function ensureContentScriptInjectedUnlocked(tabId, maxRetries = 3, absent = false) {
  // A document that leaves while its content script goes in takes the ready
  // signal with it. The callers want the tab's current document, and one that
  // arrives for the new document shares this flight, so the attempt starts
  // over for the new document, at once and without using up a retry. Waiting
  // the old one out cost a call that follows a navigation two to three
  // seconds.
  let documentChanges = 0;
  for (let attempt = 1; attempt <= maxRetries; attempt++) {
    // The tab's commit count when the injection was sent; a different count
    // later means the injection's document left.
    let commitsAtInjection = null;
    const documentLeft = () => commitsAtInjection !== null
      && (contentScriptDocumentCommits.get(tabId) || 0) !== commitsAtInjection;
    try {
      // Nothing to probe or wait for: the user clicked and waits for the bar.
      if (absent && attempt === 1) {
        automationLogger.logComm(null, 'send', 'inject', true, { tabId, attempt, source: 'absent' });
        await injectContentScripts(tabId);
        return true;
      }

      // Wait for page to be fully loaded before health check
      const tab = await chrome.tabs.get(tabId);
      if (tab.status === 'loading') {
        automationLogger.logComm(null, 'health', 'tab_loading', true, { tabId, status: 'waiting' });
        await waitForTabDocument(tabId);
      }

      // Check port connection first - most reliable indicator
      const portInfo = contentScriptPorts.get(tabId);
      if (portInfo && Date.now() - portInfo.lastHeartbeat >= 10000) {
        try { portInfo.port.disconnect(); } catch (_error) {}
        contentScriptPorts.delete(tabId);
        contentScriptReadyStatus.delete(tabId);
      }
      if (portInfo && Date.now() - portInfo.lastHeartbeat < 10000) {
        automationLogger.logComm(null, 'health', 'port_healthy', true, { tabId, source: 'port' });
        return true;
      }

      // A document that committed since the last ready signal cannot hold a
      // content script yet, so there is nothing to probe: the checks below
      // would only spend their timeouts before the injection. First attempt
      // only, so a failed injection still gets the full path on a retry.
      // Nor after a document left mid-injection: an injection sent just as
      // the new one committed may have landed in it already.
      const knownAbsent = attempt === 1 && documentChanges === 0 && contentScriptAbsentTabs.has(tabId);

      // Then check if we already received a ready signal
      const readyStatus = contentScriptReadyStatus.get(tabId);
      if (!knownAbsent && readyStatus && readyStatus.ready) {
        automationLogger.logComm(null, 'health', 'ready_signal', true, { tabId, source: 'cached' });
        // Still do a health check to be sure
        const isHealthy = await checkContentScriptHealth(tabId);
        if (isHealthy) {
          return true;
        }
        // Ready signal received but health check failed
        // Don't delete ready status if port method was used - port disconnect handles cleanup
        if (readyStatus.method !== 'port') {
          contentScriptReadyStatus.delete(tabId);
        }
      }

      // Check if content script is already healthy (might be from previous injection)
      const isHealthy = !knownAbsent && await checkContentScriptHealth(tabId);
      if (isHealthy) {
        automationLogger.logComm(null, 'health', 'healthCheck', true, { tabId, source: 'existing' });
        contentScriptReadyStatus.set(tabId, { ready: true, timestamp: Date.now() });
        return true;
      }

      // Check if script might already be injected but not responsive
      // Prevent double injection by checking port existence
      const existingPorts = knownAbsent ? null : chrome.runtime.getContexts?.({
        contextTypes: ['TAB'],
        tabIds: [tabId]
      });
      if (existingPorts && (await existingPorts).length > 0) {
        automationLogger.logComm(null, 'health', 'context_check', true, { tabId, contextExists: true });
        // Use smart ping instead of hardcoded 500ms delay
        const recheckHealthy = await pageLoadWatcher.pingContentScript(tabId, 1000);
        if (recheckHealthy) {
          automationLogger.logComm(null, 'health', 'ping', true, { tabId });
          return true;
        }
      }

      // Check if content script was recently healthy - likely just needs time to reconnect
      const recentHealth = knownAbsent ? null : contentScriptHealth.get(tabId);
      if (recentHealth && Date.now() - recentHealth.lastCheck < 30000 && recentHealth.healthy) {
        automationLogger.debug('Content script was recently healthy, skipping re-injection', { tabId });
        // Just wait a bit more for reconnection instead of re-injecting
        await new Promise(r => setTimeout(r, 1500));
        const recheckHealthy = await checkContentScriptHealth(tabId);
        if (recheckHealthy) {
          automationLogger.logComm(null, 'health', 'reconnected_after_wait', true, { tabId });
          return true;
        }
      }

      // Inject content script modules - target only main frame to avoid iframe issues
      // Files are loaded in dependency order from CONTENT_SCRIPT_FILES constant:
      // automation-logger first, then init.js (namespace), then domain modules,
      // then messaging/lifecycle last (they depend on all above).
      automationLogger.logComm(null, 'send', 'inject', true, { tabId, attempt });

      commitsAtInjection = contentScriptDocumentCommits.get(tabId) || 0;
      await injectContentScripts(tabId);

      // Wait for ready signal or timeout
      automationLogger.logComm(null, 'receive', 'ready_signal', true, { tabId, status: 'waiting' });
      const readySignalReceived = await new Promise((resolve) => {
        const startTime = Date.now();
        const maxWaitTime = 1000 * attempt; // Progressive: 1s, 2s, 3s
        const isReady = () => {
          const readyStatus = contentScriptReadyStatus.get(tabId);
          return !!(readyStatus && readyStatus.ready);
        };
        if (documentLeft()) {
          resolve('left');
          return;
        }
        // The script reports ready while it runs, so the signal is usually
        // here already. A 100 ms poll made every injection take that long.
        if (isReady()) {
          automationLogger.logComm(null, 'receive', 'ready_signal', true, { tabId, waitTime: 0 });
          resolve(true);
          return;
        }

        const checkInterval = setInterval(() => {
          if (documentLeft()) {
            clearInterval(checkInterval);
            resolve('left');
          } else if (isReady()) {
            clearInterval(checkInterval);
            automationLogger.logComm(null, 'receive', 'ready_signal', true, { tabId, waitTime: Date.now() - startTime });
            resolve(true);
          } else if (Date.now() - startTime > maxWaitTime) {
            clearInterval(checkInterval);
            automationLogger.logComm(null, 'receive', 'ready_signal', false, { tabId, timeout: maxWaitTime });
            resolve(false);
          }
        }, 10);
      });

      if (readySignalReceived === 'left' && documentChanges < 3) {
        documentChanges++;
        automationLogger.logComm(null, 'receive', 'ready_signal', false, { tabId, reason: 'document_left' });
        attempt--;
        continue;
      }

      // If ready signal received, do one health check to confirm
      if (readySignalReceived === true) {
        const healthAfterReady = await checkContentScriptHealth(tabId);
        if (healthAfterReady) {
          automationLogger.logComm(null, 'health', 'healthCheck', true, { tabId, attempt, source: 'after_ready' });
          return true;
        }
      }

      // Fallback: Check health multiple times even without ready signal
      automationLogger.logComm(null, 'health', 'fallback_check', true, { tabId, reason: 'no_ready_signal' });
      for (let healthAttempt = 1; healthAttempt <= 3; healthAttempt++) {
        const healthAfterInjection = await checkContentScriptHealth(tabId);
        if (healthAfterInjection) {
          automationLogger.logComm(null, 'health', 'healthCheck', true, { tabId, attempt, healthAttempt });
          contentScriptReadyStatus.set(tabId, { ready: true, timestamp: Date.now() });
          return true;
        }
        // Use progressive ping timeout instead of hardcoded 500ms delay
        if (healthAttempt < 3) {
          const pingOk = await pageLoadWatcher.pingContentScript(tabId, 500 * healthAttempt);
          if (pingOk) {
            automationLogger.logComm(null, 'health', 'ping', true, { tabId, healthAttempt });
            contentScriptReadyStatus.set(tabId, { ready: true, timestamp: Date.now() });
            return true;
          }
        }
      }

    } catch (error) {
      automationLogger.logComm(null, 'send', 'inject', false, { tabId, attempt, error: error.message });
      if (documentLeft() && documentChanges < 3) {
        // The injection failed because its document left.
        documentChanges++;
        attempt--;
        continue;
      }
      if (attempt === maxRetries) {
        throw new Error(`Failed to inject content script after ${maxRetries} attempts: ${error.message}`);
      }
      // Exponential backoff between retries: 1000ms, 2000ms, 4000ms
      await new Promise(resolve => setTimeout(resolve, 1000 * Math.pow(2, attempt - 1)));
    }
  }
  return false;
}

// How long an injection waits for a page to load, counted from the page's
// arrival too, and how long once its DOM is parsed: what is still loading then
// may never end. open_tab and navigate answer by the same limits (_PAGE_LOAD
// in ws/mcp-tool-dispatcher.js), so an injection that follows one adds nothing.
const CONTENT_SCRIPT_LOAD_WAIT_MS = 5000;
const CONTENT_SCRIPT_PARSED_WAIT_MS = 2000;
const CONTENT_SCRIPT_LOAD_POLL_MS = 200;

/**
 * Resolves once the document in a loading tab has loaded, or at one of the
 * limits above. The tab's status alone does not tell: Chrome has a tab count
 * as loading again while its loaded page loads a frame it added (an embed, an
 * ad), and while a click starts a download, and sends no "complete" after
 * either. An injection that began in such a moment waited out its limit, and
 * the action that shared it did too. So the status is looked at again beside
 * the event, and a tab that is loading with no navigation pending has its
 * document asked. Safari reports no pendingUrl, so there the status decides.
 * @param {number} tabId
 * @returns {Promise<void>}
 */
async function waitForTabDocument(tabId) {
  const deadline = Date.now() + CONTENT_SCRIPT_LOAD_WAIT_MS;
  const canAsk = globalThis.FsbPlatform?.id !== 'safari';
  let completed = false;
  let wake = null;
  const listener = (updatedTabId, changeInfo) => {
    if (updatedTabId !== tabId || changeInfo.status !== 'complete') return;
    completed = true;
    if (wake) wake();
  };
  chrome.tabs.onUpdated.addListener(listener);
  try {
    while (!completed) {
      const tab = await chrome.tabs.get(tabId);
      if (completed || tab.status !== 'loading') return;
      if (canAsk && !tab.pendingUrl) {
        const page = await readTabDocumentState(tabId);
        if (completed || page?.loaded || page?.parsedMs >= CONTENT_SCRIPT_PARSED_WAIT_MS
            || page?.arrivedMs >= CONTENT_SCRIPT_LOAD_WAIT_MS) return;
      }
      const left = deadline - Date.now();
      if (left <= 0) return;
      let timer = null;
      await new Promise((resolve) => {
        wake = resolve;
        timer = setTimeout(resolve, Math.min(CONTENT_SCRIPT_LOAD_POLL_MS, left));
      });
      clearTimeout(timer);
    }
  } finally {
    chrome.tabs.onUpdated.removeListener(listener);
  }
}

/**
 * Whether the document in a tab's main frame has loaded, how long ago it
 * arrived, and how long ago its DOM was parsed (0 while it is not). Null when
 * the page does not answer.
 * @param {number} tabId
 * @returns {Promise<{loaded: boolean, arrivedMs: number, parsedMs: number}|null>}
 */
async function readTabDocumentState(tabId) {
  let timer = null;
  try {
    const results = await Promise.race([
      chrome.scripting.executeScript({
        target: { tabId, frameIds: [0] },
        world: 'ISOLATED',
        injectImmediately: true,
        func: () => {
          const times = performance.getEntriesByType('navigation')[0];
          const parsedAt = times?.domContentLoadedEventEnd || 0;
          return {
            loaded: document.readyState === 'complete',
            arrivedMs: performance.now() - (times?.responseStart || 0),
            parsedMs: parsedAt > 0 ? performance.now() - parsedAt : 0
          };
        }
      }),
      new Promise((resolve) => { timer = setTimeout(() => resolve(null), 500); })
    ]);
    return results?.[0]?.result || null;
  } catch (_error) {
    return null; // a page scripts cannot reach: the status decides
  } finally {
    clearTimeout(timer);
  }
}

importScripts('background/triggers.js'); // in place: its statements keep their turn

// Classify failure type based on error message and context
function classifyFailure(error, action, context = {}) {
  const errorMessage = (error.message || error || '').toLowerCase();
  
  // Communication failures
  // Check for back/forward cache issue first
  if (errorMessage.includes('back/forward cache') || 
      errorMessage.includes('page keeping the extension port is moved')) {
    return FAILURE_TYPES.BF_CACHE;
  }
  
  if (errorMessage.includes('could not establish connection') ||
      errorMessage.includes('receiving end does not exist') ||
      errorMessage.includes('message port closed') ||
      errorMessage.includes('no tab with id') ||
      errorMessage.includes('cannot access') ||
      errorMessage.includes('communication failure')) {
    return FAILURE_TYPES.COMMUNICATION;
  }
  
  // DOM/Selector failures
  if (errorMessage.includes('element not found') ||
      errorMessage.includes('selector') ||
      errorMessage.includes('not visible') ||
      errorMessage.includes('not interactable')) {
    return FAILURE_TYPES.SELECTOR;
  }
  
  // Timeout failures
  if (errorMessage.includes('timeout') ||
      errorMessage.includes('timed out')) {
    return FAILURE_TYPES.TIMEOUT;
  }
  
  // Network failures
  if (errorMessage.includes('network') ||
      errorMessage.includes('connection') ||
      errorMessage.includes('fetch')) {
    return FAILURE_TYPES.NETWORK;
  }
  
  // Permission failures
  if (errorMessage.includes('permission') ||
      errorMessage.includes('restricted') ||
      errorMessage.includes('chrome://') ||
      errorMessage.includes('cannot execute')) {
    return FAILURE_TYPES.PERMISSION;
  }
  
  // Default to communication for unknown errors
  return FAILURE_TYPES.COMMUNICATION;
}

// Slim down action results before storing in session history.
// Keeps only the fields that the history, the replay and the diagnostics read.
function slimActionResult(result) {
  if (!result) return result;
  const slim = { success: result.success };
  if (result.error) slim.error = result.error;
  if (result.hadEffect !== undefined) slim.hadEffect = result.hadEffect;
  if (result.navigationTriggered) slim.navigationTriggered = true;
  if (result.validationPassed !== undefined) slim.validationPassed = result.validationPassed;
  if (result.validationPassed === false && result.actualValue !== undefined) slim.actualValue = result.actualValue;
  if (result.warning) slim.warning = result.warning;
  if (!result.success && result.suggestion) slim.suggestion = result.suggestion;
  if (result.typed) slim.typed = result.typed;
  if (result.clicked) slim.clicked = result.clicked;
  if (result.navigatingTo) slim.navigatingTo = result.navigatingTo;
  if (result.selected) slim.selected = result.selected;
  if (result.checked !== undefined) slim.checked = result.checked;
  if (result.failureType) slim.failureType = result.failureType;
  if (result.retryable !== undefined) slim.retryable = result.retryable;
  // MEM-02: Preserve fields for rich action descriptions downstream
  if (result.tool) slim.tool = result.tool;
  if (result.elementInfo?.text) slim.elementText = result.elementInfo.text.substring(0, 50);
  if (result.selectorUsed) slim.selectorUsed = result.selectorUsed;
  // CMP-04: Preserve value field for getText/getAttribute -- needed by progress tracking
  // and hard-stop extracted-text display (lines that reference result.value)
  if (result.value !== undefined) slim.value = typeof result.value === 'string' ? result.value.substring(0, 200) : result.value;
  return slim;
}

// ==========================================
// SESSION REPLAY ENGINE
// ==========================================

importScripts('background/session-replay.js'); // in place: its statements keep their turn

async function fsbRestoreLatticeReplayCheckpoints() {
  if (!chrome.storage?.session || !globalThis.FsbLatticeReplay) return;
  let catalog;
  try {
    const stored = await chrome.storage.session.get(FSB_REPLAY_CHECKPOINT_CATALOG_KEY);
    catalog = Array.isArray(stored?.[FSB_REPLAY_CHECKPOINT_CATALOG_KEY])
      ? [...new Set(stored[FSB_REPLAY_CHECKPOINT_CATALOG_KEY].filter((id) => typeof id === 'string' && id))]
      : [];
  } catch (_error) {
    return;
  }
  const checkpoints = [];
  for (const replaySessionId of catalog) {
    const adapter = globalThis.FsbLatticeRuntimeAdapter?.createFsbLatticeRuntimeAdapter?.({
      sessionId: replaySessionId,
      fixedSlots: true,
      catalogKey: FSB_REPLAY_CHECKPOINT_CATALOG_KEY
    });
    if (!adapter || typeof adapter.loadLatestSnapshot !== 'function') continue;
    const snapshot = await adapter.loadLatestSnapshot().catch(() => null);
    if (!snapshot || snapshot.kind !== 'survivability-snapshot' || typeof snapshot.payload !== 'string') continue;
    let state;
    try { state = JSON.parse(snapshot.payload); } catch (_error) { continue; }
    if (!state || state.kind !== FSB_REPLAY_CHECKPOINT_KIND || state.replaySessionId !== replaySessionId) continue;
    checkpoints.push({ snapshot, state });
  }

  for (const { snapshot, state } of checkpoints) {
    if (activeSessions.has(state.replaySessionId)) continue;
    let reclaimedOwned = null;
    let recoveredSession = null;
    try {
      const prepared = await prepareSessionReplay(state.originalSessionId);
      const persistedRun = prepared.replay?.lastRun;
      if (persistedRun?.id === state.replaySessionId && FSB_REPLAY_TERMINAL_STATUSES.has(persistedRun.status)) {
        const ownershipReleased = await fsbReplayReleaseRecoveredTerminalAgent(state.replayAgentId);
        if (ownershipReleased) {
          try {
            await fsbReplayClearRecoverySnapshots(state.replaySessionId);
          } catch (_clearError) { /* terminal state still prevents replay recovery below */ }
        }
        continue;
      }
      fsbReplayAssertExecutablePreparation(prepared);
      if (prepared.replay.manifestHash !== state.manifestHash) {
        throw new Error('Replay recovery manifest hash mismatch');
      }
      const checkpointNextStep = Number.isFinite(state.nextStep) ? state.nextStep : 0;
      const persistedNextStep = persistedRun?.id === state.replaySessionId && Number.isFinite(persistedRun.nextStep)
        ? persistedRun.nextStep
        : checkpointNextStep;
      const journalAdvanced = persistedNextStep > checkpointNextStep;
      const recoveredNextStep = Math.max(checkpointNextStep, persistedNextStep);
      const recoveryStep = prepared.steps[checkpointNextStep] || null;
      const recoveryTool = FSB_REPLAY_LEGACY_TOOL_MAP[recoveryStep?.tool] || recoveryStep?.tool;
      const recoveryState = journalAdvanced && Array.isArray(persistedRun?.logicalTabs)
        ? Object.assign({}, state, {
            targetTabId: Number.isFinite(persistedRun.targetTabId) ? persistedRun.targetTabId : null,
            expectedOrigin: persistedRun.expectedOrigin || null,
            logicalTabs: persistedRun.logicalTabs
          })
        : state;
      const allowMissingCloseLogicalTab = !journalAdvanced && state._currentStepName === 'BEFORE_TOOL_EXECUTION' &&
        state.writeInFlight === true && recoveryTool === 'close_tab'
        ? fsbReplayLogicalTab(recoveryStep)
        : null;
      const reclaimed = await fsbReplayReclaimOwnedTabs(recoveryState, { allowMissingCloseLogicalTab });
      const owned = reclaimed.owned;
      reclaimedOwned = owned;
      const tab = owned.tab || null;
      const bootstrapTab = tab ? ((prepared.tabs || []).find((item) =>
        item?.id === reclaimed.bootstrapLogicalTab
      ) || {
        id: reclaimed.bootstrapLogicalTab || 'primary',
        startUrl: tab.url || tab.pendingUrl,
        startOrigin: fsbReplayOrigin(tab.url || tab.pendingUrl),
        startUrlState: 'ready'
      }) : null;
      const priorRun = prepared.replay.lastRun && prepared.replay.lastRun.id === state.replaySessionId
        ? prepared.replay.lastRun
        : {
            id: state.replaySessionId,
            manifestHash: state.manifestHash,
            sourceReceiptCid: prepared.receiptCid,
            targetTabId: tab?.id ?? null,
            startedAt: state.startedAt || Date.now(),
            status: 'running',
            nextStep: state.nextStep || 0,
            previousReceiptCid: state.previousReceiptCid || prepared.receiptCid,
            steps: []
          };
      if (!Array.isArray(priorRun.steps)) priorRun.steps = [];
      if (!priorRun.playback && state.playback) {
        priorRun.playback = fsbReplayClone(state.playback, null);
      }
      const session = fsbReplayBuildSession(
        prepared,
        state.replaySessionId,
        owned,
        Array.isArray(state.approvedScopes) ? state.approvedScopes : [],
        priorRun,
        bootstrapTab
      );
      recoveredSession = session;
      session.replayTabs = reclaimed.replayTabs;
      session.currentStep = recoveredNextStep;
      session.replayRun.nextStep = recoveredNextStep;
      session.previousReceiptCid = priorRun.previousReceiptCid || state.previousReceiptCid || prepared.receiptCid;
      session.expectedOrigin = recoveryState.expectedOrigin || fsbReplayOrigin(tab?.url);
      activeSessions.set(state.replaySessionId, session);
      startKeepAlive();

      const currentStep = session.replaySteps[session.currentStep] || null;
      const resumePolicy = journalAdvanced
        ? 'SAFE'
        : session._latticeAdapter && typeof session._latticeAdapter.resume === 'function'
        ? await session._latticeAdapter.resume(snapshot)
        : 'RECOVERY_AMBIGUOUS';
      const ambiguousWrite = !journalAdvanced && (state.decisionRequired === true ||
        (resumePolicy === 'ON_ERROR_SW_EVICTION_MID_TOOL_DISPATCH' && state.writeInFlight === true));
      if (ambiguousWrite && currentStep) {
        await fsbReplayPauseForDecision(
          session,
          currentStep,
          new Error('The service worker restarted during a write, so completion cannot be proven.')
        );
        continue;
      }
      if (resumePolicy === 'RECOVERY_AMBIGUOUS') {
        await fsbReplayFinalize(session, 'replay_failed', new Error('Replay recovery checkpoint is ambiguous'));
        continue;
      }
      fsbReplayStartExecution(session);
    } catch (error) {
      automationLogger.warn('Lattice replay recovery failed closed', {
        replaySessionId: state.replaySessionId,
        error: error && error.message
      });
      let terminalPersisted = false;
      try {
        const failureRun = fsbReplayClone(recoveredSession?.replayRun, null) || {
          id: state.replaySessionId,
          manifestHash: state.manifestHash,
          sourceReceiptCid: null,
          targetTabId: state.targetTabId ?? null,
          startedAt: state.startedAt || Date.now(),
          nextStep: Number.isFinite(state.nextStep) ? state.nextStep : 0,
          previousReceiptCid: state.previousReceiptCid || null,
          steps: []
        };
        failureRun.status = 'replay_failed';
        failureRun.error = error && error.message ? error.message : String(error);
        failureRun.finishedAt = Date.now();
        terminalPersisted = !!(await globalThis.FsbLatticeReplay.persistReplayRun(
          state.originalSessionId,
          failureRun
        ));
      } catch (_persistError) { /* retain the checkpoint until terminal state can be persisted */ }
      const ownershipReleased = await fsbReplayCleanupFailedRecovery(
        state.replaySessionId,
        recoveredSession,
        reclaimedOwned,
        state.replayAgentId
      );
      if (terminalPersisted && ownershipReleased) {
        try {
          await fsbReplayClearRecoverySnapshots(state.replaySessionId);
        } catch (_clearError) { /* terminal or orphaned recovery state remains fail-closed */ }
      }
    }
  }
}

// Enhanced message sending with automatic retry and fallback
async function sendMessageWithRetry(tabId, message, maxRetries = 3, options = {}) {
  // Where the time goes, for fsbMcpStageTimings (ws/mcp-tool-dispatcher.js):
  // names and milliseconds only.
  const timingNow = () => (typeof performance !== 'undefined' && typeof performance.now === 'function'
    ? performance.now() : Date.now());
  const timing = { startedAt: timingNow(), prep: 0, health: 0, inject: 0, send: 0 };
  const recordTiming = (attempt) => {
    try {
      globalThis.fsbMcpStageTimings?.record?.('send', String(message.tool || message.action || ''), {
        prep: timing.prep, health: timing.health, inject: timing.inject, send: timing.send,
        total: timingNow() - timing.startedAt
      }, { attempt });
    } catch (_) { /* timing never affects a send */ }
  };
  // A fill's secrets are noted before they leave for the page, so what FSB
  // reads back from the tab leaves them out (vault/secret-registry.js).
  globalThis.fsbSecretRegistry?.noteFillMessage?.(tabId, message);
  if (message.action === 'executeAction' && globalThis.FsbDebuggerSessions &&
      globalThis.fsbAgentRegistryInstance?.getOwner?.(tabId) && !globalThis.FsbDebuggerSessions.isReady(tabId)) {
    try { await globalThis.FsbDebuggerSessions.retain(tabId); }
    catch (error) {
      globalThis.automationLogger?.debug('Controlled tab debugger initialization failed', { tabId, error: error.message });
    }
  }
  // Safari has no debugger to hold a dialog open for an answer, so an agent's
  // tab gets the page guard instead (fsbEnsureDialogGuard).
  if (message.action === 'executeAction') await fsbEnsureDialogGuard(tabId);
  // Agent activity keeps a controlled tab rendering in the background, and
  // takes the visibility lease again after it lapsed.
  if (globalThis.FsbVisibilityLease) await globalThis.FsbVisibilityLease.touch(tabId);
  // Capture URL before sending - used to detect if action triggered navigation
  let previousUrl = null;
  try {
    const tabInfo = await chrome.tabs.get(tabId);
    previousUrl = tabInfo?.url;
    message._previousUrl = previousUrl; // Store for BFCache recovery check
  } catch (e) {
    // Tab might not exist, continue anyway
  }
  timing.prep = timingNow() - timing.startedAt;

  for (let attempt = 1; attempt <= maxRetries; attempt++) {
    // Per attempt: an earlier dispatch only reaches a retry after the
    // no-receiving-end error, which proves it was not delivered.
    let messageDispatched = false;
    try {
      // Check content script health before every attempt (not just the first)
      let stageStart = timingNow();
      const isHealthy = await checkContentScriptHealth(tabId);
      timing.health += timingNow() - stageStart;
      if (!isHealthy) {
        automationLogger.logComm(null, 'health', 'pre_message', false, { tabId, attempt, action: 're-inject' });
        stageStart = timingNow();
        await ensureContentScriptInjected(tabId);
        timing.inject += timingNow() - stageStart;
      }

      if (message.action === 'executeAction' && Number.isFinite(message._fsbDeadlineAt)
          && Date.now() >= message._fsbDeadlineAt) {
        return { success: false, errorCode: 'PAGE_UNRESPONSIVE', outcome: 'failed',
          mayHaveExecuted: false, error: 'The page did not respond before action delivery.' };
      }

      // Safari leaves an action's message pending when its page navigates
      // away, where Chrome rejects it: a new document committing in the tab
      // ends the wait as a closed connection (fsbWatchNewDocument).
      const newDocument = message.action === 'executeAction' && globalThis.FsbPlatform?.id === 'safari'
        ? fsbWatchNewDocument(tabId, previousUrl, message._fsbDeadlineAt) : null;
      // CRITICAL: Use frameId: 0 to target ONLY the main frame
      // This prevents responding from iframes (like Google's RotateCookiesPage iframe)
      messageDispatched = true;
      options.onDeliveryState?.('dispatching');
      const sendStart = timingNow();
      let response;
      try {
        const sent = fsbSendToMainFrame(tabId, message, { stale: () => !!(newDocument && newDocument.seen) });
        response = newDocument ? await Promise.race([sent, newDocument.committed]) : await sent;
      } finally {
        if (newDocument) newDocument.dispose();
      }
      timing.send += timingNow() - sendStart;
      recordTiming(attempt);

      // Success - reset health tracking
      contentScriptHealth.set(tabId, {
        lastCheck: Date.now(),
        healthy: true,
        failures: 0
      });

      // A text selection comes back with the text around it, for this
      // check alone: the selection reads as hidden where that text shows a
      // value FSB filled (vault/secret-registry.js scrubSelection).
      return globalThis.fsbSecretRegistry?.scrubSelection?.(tabId, response) ?? response;

    } catch (error) {
      if (messageDispatched && /receiving end does not exist|no tab with id/i.test(error.message || '')) {
        options.onDeliveryState?.('undelivered');
      }
      const failureType = classifyFailure(error, message);
      automationLogger.logComm(null, 'send', message.action || 'unknown', false, { tabId, attempt, failureType, error: error.message });

      // A closed port can mean the page acted and navigated before replying.
      // Only "no receiving end" or a tab Chrome cannot find proves non-delivery.
      if (message.action === 'executeAction' && messageDispatched
        && !/receiving end does not exist|no tab with id/i.test(error.message || '')) {
        // The caller can then check whether the tab navigated.
        options.onDeliveryState?.('closed');
        recordTiming(attempt);
        return {
          success: false,
          outcome: 'unknown',
          mayHaveExecuted: true,
          error: 'The action may have run before the content-script connection closed. Inspect the page before retrying.'
        };
      }
      
      // Update health tracking
      const health = contentScriptHealth.get(tabId) || { failures: 0 };
      health.failures++;
      health.healthy = false;
      health.lastCheck = Date.now();
      contentScriptHealth.set(tabId, health);
      
      if (attempt === maxRetries) {
        throw {
          originalError: error,
          failureType,
          attempts: maxRetries,
          message: `Failed after ${maxRetries} attempts: ${error.message}`
        };
      }
      
      // Apply failure-specific retry strategy
      if (failureType === FAILURE_TYPES.BF_CACHE) {
        automationLogger.logRecovery(null, 'bfcache', 'detect', 'attempt', { tabId });

        // CRITICAL: BFCache often means navigation happened (click triggered page change)
        // Check if URL changed - if so, the action likely succeeded!
        try {
          const tabInfo = await chrome.tabs.get(tabId);
          const currentUrl = tabInfo?.url;
          const previousUrl = message._previousUrl; // Stored before sending

          if (previousUrl && currentUrl && currentUrl !== previousUrl) {
            automationLogger.logNavigation(null, 'bfcache_nav', previousUrl, currentUrl, { success: true, note: 'navigation_triggered' });
            return {
              success: true,
              navigationTriggered: true,
              previousUrl: previousUrl,
              newUrl: currentUrl,
              note: 'Action triggered page navigation (BFCache indicates page change)'
            };
          }
        } catch (urlCheckError) {
          automationLogger.debug('Could not check URL change', { tabId, error: urlCheckError.message });
        }

        // Try to wake up the page by focusing the tab
        try {
          await chrome.tabs.update(tabId, { active: true });
          // Use smart page ready detection instead of hardcoded delays
          const wakeResult = await pageLoadWatcher.waitForPageReady(tabId, {
            maxWait: 2000,
            requireDOMStable: false
          });
          automationLogger.logRecovery(null, 'bfcache', 'wake_tab', wakeResult.success ? 'success' : 'failed', { tabId, waitTime: wakeResult.waitTime, method: wakeResult.method });
        } catch (e) {
          automationLogger.logRecovery(null, 'bfcache', 'wake_tab', 'failed', { tabId, error: e.message });
        }
        // Re-inject content script after waking the page
        await ensureContentScriptInjected(tabId);
        // Verify content script is responsive
        const pingOk = await pageLoadWatcher.pingContentScript(tabId, 1000);
        if (!pingOk) {
          automationLogger.logRecovery(null, 'bfcache', 'verify_ping', 'failed', { tabId });
        }
      } else if (failureType === FAILURE_TYPES.COMMUNICATION) {
        automationLogger.logRecovery(null, 'comm_failure', 're-inject', 'attempt', { tabId });
        const injected = await ensureContentScriptInjected(tabId);
        // The document held no content script (a call that follows a
        // navigation closely), so the page never got the message, and now it
        // holds one: the retry has nothing to wait for. Once only, so a page
        // that keeps failing still gets the backoff below.
        if (injected === true && attempt === 1 && messageDispatched
            && /receiving end does not exist/i.test(error.message || '')) {
          continue;
        }
      }

      // EASY WIN #4: Exponential backoff with jitter (improves retry success by 20-30%)
      // Wait progressively longer with random jitter to prevent thundering herd
      const baseDelay = 1000; // 1 second base
      const exponentialDelay = baseDelay * Math.pow(2, attempt - 1); // 1s, 2s, 4s
      const jitter = Math.random() * 1000; // 0-1000ms random jitter
      const totalDelay = exponentialDelay + jitter;

      automationLogger.logTiming(null, 'WAIT', 'retry_backoff', Math.round(totalDelay), { tabId, attempt: attempt + 1 });
      await new Promise(resolve => setTimeout(resolve, totalDelay));
    }
  }
}

// Chrome rejects a message to a page that navigates away before it answers,
// once the port closes. Safari leaves it pending, so a click that opened a
// page waited out the bridge's 12 s deadline and reported that the page did
// not answer. For an action sent to Safari, the first new document that
// commits in the tab's main frame after the send rejects `committed`: the
// connection counts as closed, and runActionAcrossNavigation
// (ws/mcp-tool-dispatcher.js) answers with the navigation. A change of the
// fragment alone is not a new document. The listener goes at dispose(), or
// a second after the action's delivery deadline when the send never settles.
function fsbWatchNewDocument(tabId, fromUrl, deadlineAt) {
  const event = globalThis.chrome?.webNavigation?.onCommitted;
  if (!event || typeof event.addListener !== 'function') return null;
  const withoutFragment = (url) => String(url || '').split('#')[0];
  let listener = null;
  let timer = null;
  const watch = { committed: null, seen: false, dispose: null };
  const dispose = () => {
    if (timer !== null) { clearTimeout(timer); timer = null; }
    if (!listener) return;
    try { event.removeListener(listener); } catch (_) { /* best-effort */ }
    listener = null;
  };
  watch.dispose = dispose;
  watch.committed = new Promise((_resolve, reject) => {
    listener = (details) => {
      if (!details || details.tabId !== tabId || details.frameId !== 0) return;
      const url = typeof details.url === 'string' ? details.url : '';
      if (fromUrl && url && url !== fromUrl && withoutFragment(url) === withoutFragment(fromUrl)) return;
      watch.seen = true;
      dispose();
      reject(new Error('The page navigated before the content script answered'));
    };
  });
  try { event.addListener(listener); } catch (_) { return null; }
  const lifetime = Number.isFinite(deadlineAt) ? Math.max(0, deadlineAt - Date.now()) + 1000 : 15000;
  timer = setTimeout(dispose, lifetime);
  return watch;
}

// Safari can answer a message to a page with nothing: tabs.sendMessage
// resolves undefined at once, though the content script runs and its port is
// connected. On 2026-12-16 every 127.0.0.1 tab did this after a navigating
// click, for at least 20 minutes, and FSB's callers read the empty answer as
// a success. So in Safari an empty answer is asked again through the page
// itself (fsbCallContentScriptDirectly), unless options.stale() says the page
// has moved on since the send. Each Safari message carries a delivery id, so
// a message that did arrive is never carried out twice (content/messaging.js
// __fsbDirectMessage). Chrome's answer is returned as it came.
async function fsbSendToMainFrame(tabId, message, options = {}) {
  const safari = globalThis.FsbPlatform?.id === 'safari';
  const outgoing = safari && message && typeof message === 'object'
    ? { ...message, _fsbDeliveryId: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}` }
    : message;
  const response = await chrome.tabs.sendMessage(tabId, outgoing, { frameId: 0 });
  if (!safari || (response !== undefined && response !== null)) return response;
  if (typeof options.stale === 'function' && options.stale()) return response;
  return fsbCallContentScriptDirectly(tabId, outgoing);
}

// Runs a message through the content script's own handler with
// scripting.executeScript, which Safari still carries out when its runtime
// messages come back empty, and returns the handler's answer (Safari awaits
// a promise the injected function returns). A document with no handler
// throws the "Receiving end does not exist" error, so a caller injects the
// content script and sends again; any other failure of the injection throws
// with its own reason.
async function fsbCallContentScriptDirectly(tabId, message) {
  let results;
  try {
    results = await chrome.scripting.executeScript({
      target: { tabId, frameIds: [0] },
      world: 'ISOLATED',
      injectImmediately: true,
      func: (request) => (typeof globalThis.__fsbDirectMessage === 'function'
        ? globalThis.__fsbDirectMessage(request)
        : { __fsbNoDirectHandler: true }),
      args: [message]
    });
  } catch (error) {
    throw new Error(`The page did not take the message directly: ${error && error.message ? error.message : String(error)}`);
  }
  const result = Array.isArray(results) && results[0] ? results[0].result : undefined;
  if (result && typeof result === 'object' && result.__fsbNoDirectHandler === true) {
    throw new Error('Could not establish connection. Receiving end does not exist.');
  }
  return result;
}

// Tabs whose current document holds the dialog guard. Each has the guard's
// mode, 'on' or 'ask' (see fsbDialogGuardInPage). A main-frame commit, the
// tab's removal and turning the guard off clear a tab. Memory only: it saves
// an injection per action.
const FSB_DIALOG_GUARD_TABS = new Map();
// Tabs that may hold a guard, kept in chrome.storage.session. Safari ends an
// idle worker within a minute, and an agent is often released long after its
// last action, so the release looks here for the guards to turn off.
const FSB_DIALOG_GUARD_NOTED_KEY = 'fsbDialogGuardTabs';
const FSB_DIALOG_GUARD_NOTED_LIMIT = 200;
let fsbDialogGuardNoted = null;
// An action waits this long at most for the guard; a page that does not
// answer by then is left to the action's own deadline.
const FSB_DIALOG_GUARD_INSTALL_MS = 2000;

// Chrome holds a JavaScript dialog open while an agent decides, through the
// debugger (utils/dialog-watch.js). Safari has no debugger: a native alert,
// confirm or prompt blocks the page, and every later call on the tab waited
// 12 to 30 s for it. So in a Safari tab an agent owns, this guard, run in the
// page's own world once per document, answers each at once: alert closes,
// confirm answers Cancel (false) and prompt answers Cancel (null), unless an
// fsb-dialog-arm event asked to accept the next dialog within 60 s, when
// confirm answers OK and prompt the armed text or its default. Each dialog is
// reported on document as an fsb-dialog-answered event whose detail is a JSON
// string (type, message clipped to 200 characters, default text, answer);
// content/messaging.js puts it on the action's answer. Not covered: dialogs
// in subframes, "Leave site?", one opened before FSB first reaches the
// document, and a page that kept its own reference to window.confirm.
//
// That is mode 'on', for an agent over MCP. In a tab of the user's own runs
// the answer is the user's (design-system/decisions/0062), so there the mode
// is 'ask': each dialog goes to the page's own function, Safari shows it, and
// what the user pressed is reported the same way, with by: 'user'. What they
// typed is not reported. Until they answer the run only meets a silent page,
// as Safari does not say that a dialog is open. The report comes from the
// page's own world, so it is no proof of what the user wants.
//
// The guard is on only while an agent owns the tab. When no agent does any
// more, fsbReleaseUnownedDialogGuards sends an fsb-dialog-guard event 'off':
// each dialog then goes to the page's own function, as the user expects, and
// an armed accept is dropped. An agent that takes the tab later installs the
// guard again, which sends its mode to the one already in the document.
function fsbDialogGuardInPage(wanted = 'on') {
  const marker = '__fsbDialogGuard';
  if (window[marker]) {
    try {
      document.dispatchEvent(new CustomEvent('fsb-dialog-guard', { detail: wanted }));
    } catch (_) { /* the next install tries again */ }
    return { installed: false, url: location.href };
  }
  Object.defineProperty(window, marker, { value: true });
  const own = { alert: window.alert, confirm: window.confirm, prompt: window.prompt };
  let mode = wanted;
  const clip = (value) => {
    const text = String(value === undefined || value === null ? '' : value).replace(/\s+/g, ' ').trim();
    return text.length > 200 ? text.slice(0, 199) + '\u2026' : text;
  };
  let armed = null;
  const takeArmed = () => {
    const policy = armed;
    armed = null;
    return policy && policy.until > Date.now() ? policy : null;
  };
  const report = (type, message, defaultPrompt, answer) => {
    const dialog = { type, message: clip(message), answer };
    if (mode === 'ask') dialog.by = 'user';
    if (type === 'prompt') dialog.defaultPrompt = clip(defaultPrompt);
    try {
      document.dispatchEvent(new CustomEvent('fsb-dialog-answered', { detail: JSON.stringify(dialog) }));
    } catch (_) { /* the page answer stands */ }
  };
  document.addEventListener('fsb-dialog-arm', (event) => {
    try {
      const policy = JSON.parse(event.detail);
      armed = {
        promptText: typeof policy.promptText === 'string' ? policy.promptText : null,
        until: Date.now() + Math.min(60000, Math.max(0, Number(policy.ttlMs) || 60000))
      };
    } catch (_) { armed = null; }
  });
  document.addEventListener('fsb-dialog-guard', (event) => {
    if (!['on', 'ask', 'off'].includes(event.detail)) return;
    mode = event.detail;
    if (mode !== 'on') armed = null;
  });
  window.alert = function alert(message) {
    if (mode !== 'on') own.alert.apply(window, arguments);
    if (mode !== 'off') report('alert', message, undefined, 'closed');
  };
  window.confirm = function confirm(message) {
    if (mode === 'off') return own.confirm.apply(window, arguments);
    const accepted = mode === 'ask' ? own.confirm.apply(window, arguments) : !!takeArmed();
    report('confirm', message, undefined, accepted ? 'accepted' : 'dismissed');
    return accepted;
  };
  window.prompt = function prompt(message, defaultValue) {
    if (mode === 'off') return own.prompt.apply(window, arguments);
    if (mode === 'ask') {
      const typed = own.prompt.apply(window, arguments);
      report('prompt', message, defaultValue, typed === null ? 'dismissed' : 'accepted');
      return typed;
    }
    const policy = takeArmed();
    report('prompt', message, defaultValue, policy ? 'accepted' : 'dismissed');
    if (!policy) return null;
    if (typeof policy.promptText === 'string') return policy.promptText;
    return defaultValue === undefined || defaultValue === null ? '' : String(defaultValue);
  };
  return { installed: true, url: location.href };
}

// Turns the guard of the current document off (see fsbDialogGuardInPage). A
// document without one ignores the event.
function fsbDialogGuardOffInPage() {
  document.dispatchEvent(new CustomEvent('fsb-dialog-guard', { detail: 'off' }));
  return true;
}

// The tabs that may hold a guard, read from chrome.storage.session once per
// worker life. Safari only.
function fsbDialogGuardNotedTabs() {
  if (!fsbDialogGuardNoted) {
    fsbDialogGuardNoted = (async () => {
      const noted = new Set();
      try {
        const stored = await chrome.storage.session.get(FSB_DIALOG_GUARD_NOTED_KEY);
        const ids = stored ? stored[FSB_DIALOG_GUARD_NOTED_KEY] : null;
        if (Array.isArray(ids)) {
          for (const id of ids.slice(-FSB_DIALOG_GUARD_NOTED_LIMIT)) if (Number.isFinite(id)) noted.add(id);
        }
      } catch (_) { /* start empty */ }
      return noted;
    })();
  }
  return fsbDialogGuardNoted;
}

async function fsbSaveDialogGuardTabs(noted) {
  try {
    await chrome.storage.session.set({ [FSB_DIALOG_GUARD_NOTED_KEY]: [...noted] });
  } catch (_) { /* memory still has it until the worker ends */ }
}

async function fsbNoteDialogGuardTab(tabId) {
  const noted = await fsbDialogGuardNotedTabs();
  if (noted.has(tabId)) return;
  noted.add(tabId);
  // The oldest go first.
  while (noted.size > FSB_DIALOG_GUARD_NOTED_LIMIT) noted.delete(noted.values().next().value);
  await fsbSaveDialogGuardTabs(noted);
}

// Drops tabs from both sets; the guard itself is left to the caller.
async function fsbDropDialogGuardTabs(tabIds) {
  for (const tabId of tabIds) FSB_DIALOG_GUARD_TABS.delete(tabId);
  if (globalThis.FsbPlatform?.caps?.cdp !== false) return;
  const noted = await fsbDialogGuardNotedTabs();
  let changed = false;
  for (const tabId of tabIds) changed = noted.delete(tabId) || changed;
  if (changed) await fsbSaveDialogGuardTabs(noted);
}

// Best effort: a closed tab or a page that refuses scripts has nothing to
// turn off.
async function fsbTurnDialogGuardOff(tabId) {
  try {
    await chrome.scripting.executeScript({
      target: { tabId, frameIds: [0] },
      world: 'MAIN',
      injectImmediately: true,
      func: fsbDialogGuardOffInPage
    });
  } catch (error) {
    globalThis.automationLogger?.debug('Dialog guard not turned off', { tabId, error: error && error.message });
  }
}

// Installs fsbDialogGuardInPage in the main frame of a Safari tab an agent
// owns, once per document: in mode 'ask' where the owner is one of the user's
// own runs (legacy:*), 'on' for any other agent. A tab that changed hands gets
// the new owner's mode with its next action. At a commit (committedUrl) only a
// fresh install at that URL counts, since the injection may reach the old
// document; the next action checks again otherwise. Best effort: false when
// nothing was installed, or the page took longer than
// FSB_DIALOG_GUARD_INSTALL_MS. An install that lands after the agent let the
// tab go, even a late one, turns itself off.
async function fsbEnsureDialogGuard(tabId, committedUrl) {
  if (globalThis.FsbPlatform?.caps?.cdp !== false || !Number.isFinite(tabId)) return false;
  const owner = () => globalThis.fsbAgentRegistryInstance?.getOwner?.(tabId) || '';
  if (!owner()) return false;
  const mode = String(owner()).startsWith('legacy:') ? 'ask' : 'on';
  if (FSB_DIALOG_GUARD_TABS.get(tabId) === mode) return true;
  // Not awaited: the install at a commit should reach the page first.
  fsbNoteDialogGuardTab(tabId).catch(() => {});
  let timer = null;
  try {
    const installing = chrome.scripting.executeScript({
      target: { tabId, frameIds: [0] },
      world: 'MAIN',
      injectImmediately: true,
      func: fsbDialogGuardInPage,
      args: [mode]
    }).then((results) => {
      if (owner()) return results;
      fsbDropDialogGuardTabs([tabId]).catch(() => {});
      fsbTurnDialogGuardOff(tabId).catch(() => {});
      return null;
    });
    // A late install still turns itself off; its failure is not reported.
    installing.catch(() => {});
    const results = await Promise.race([
      installing,
      new Promise((resolve) => { timer = setTimeout(() => resolve(null), FSB_DIALOG_GUARD_INSTALL_MS); })
    ]);
    const answer = Array.isArray(results) && results[0] ? results[0].result : null;
    if (!answer || typeof answer.url !== 'string') return false;
    if (committedUrl && (answer.installed !== true || answer.url !== committedUrl)) return false;
    FSB_DIALOG_GUARD_TABS.set(tabId, mode);
    return true;
  } catch (error) {
    globalThis.automationLogger?.debug('Dialog guard not installed', { tabId, error: error && error.message });
    return false;
  } finally {
    clearTimeout(timer);
  }
}

// Turns the guard off in each tab that may hold one and no agent owns, so
// the user's own dialogs there reach the page again. The agent registry
// calls it after every change of ownership. Safari only.
async function fsbReleaseUnownedDialogGuards() {
  if (globalThis.FsbPlatform?.caps?.cdp !== false) return;
  const registry = globalThis.fsbAgentRegistryInstance;
  if (!registry || typeof registry.getOwner !== 'function') return;
  const noted = await fsbDialogGuardNotedTabs();
  // The memory set too, for a tab the cap pushed out of the noted ones.
  const candidates = new Set([...noted, ...FSB_DIALOG_GUARD_TABS.keys()]);
  const unowned = [...candidates].filter((tabId) => !registry.getOwner(tabId));
  if (unowned.length === 0) return;
  await fsbDropDialogGuardTabs(unowned);
  await Promise.all(unowned.map((tabId) => fsbTurnDialogGuardOff(tabId)));
}

globalThis.fsbReleaseUnownedDialogGuards = fsbReleaseUnownedDialogGuards;

// Domain keyword map: ordered array of [url, keywords] pairs.
// More specific keywords come first to avoid false matches (e.g., "google docs" before "google").
const DOMAIN_KEYWORD_MAP = [
  // Productivity - specific Google products first
  ['https://docs.google.com', ['google docs', 'gdocs']],
  ['https://sheets.google.com', ['google sheets', 'gsheets', 'spreadsheet']],
  ['https://drive.google.com', ['google drive', 'gdrive']],
  ['https://maps.google.com', ['google maps']],
  ['https://news.google.com', ['google news']],
  // Email
  ['https://gmail.com', ['gmail', 'email', 'mail', 'inbox']],
  ['https://outlook.live.com', ['outlook', 'hotmail']],
  // Social media
  ['https://youtube.com', ['youtube']],
  ['https://twitter.com', ['twitter', 'tweet', 'x.com']],
  ['https://facebook.com', ['facebook']],
  ['https://instagram.com', ['instagram']],
  ['https://linkedin.com', ['linkedin']],
  ['https://reddit.com', ['reddit', 'subreddit']],
  ['https://tiktok.com', ['tiktok']],
  // Shopping
  ['https://amazon.com', ['amazon']],
  ['https://ebay.com', ['ebay']],
  ['https://etsy.com', ['etsy']],
  // Entertainment
  ['https://netflix.com', ['netflix']],
  ['https://spotify.com', ['spotify']],
  ['https://twitch.tv', ['twitch']],
  // Development
  ['https://github.com', ['github', 'repository', 'repo']],
  ['https://stackoverflow.com', ['stackoverflow', 'stack overflow']],
  // Communication
  ['https://discord.com', ['discord']],
  ['https://slack.com', ['slack']],
  ['https://web.whatsapp.com', ['whatsapp']],
  // Productivity - other
  ['https://notion.so', ['notion']],
  ['https://dropbox.com', ['dropbox']],
  // Information
  ['https://wikipedia.org', ['wikipedia', 'wiki']],
  ['https://weather.com', ['weather', 'forecast']],
  // Generic Google last (catches "google something" not matched above)
  ['https://google.com', ['google']],
];

// Extract the first logical segment of a multi-step task.
// "Do X on Amazon, then email it" -> "Do X on Amazon"
function getFirstTaskSegment(task) {
  const separators = [' and then ', ', then ', ' then ', ' after that ', ' afterwards ', '. Then ', '. After that '];
  const lowerTask = task.toLowerCase();
  let earliestSplit = task.length;

  for (const sep of separators) {
    const pos = lowerTask.indexOf(sep.toLowerCase());
    if (pos !== -1 && pos < earliestSplit) {
      earliestSplit = pos;
    }
  }

  return earliestSplit < task.length ? task.substring(0, earliestSplit).trim() : task;
}

// Smart navigation: match task keywords to known domains.
// Picks the keyword whose first occurrence is earliest in the task text.
function analyzeTaskAndGetTargetUrl(task) {
  const taskLower = task.toLowerCase();
  let bestUrl = null;
  let bestPosition = Infinity;

  for (const [url, keywords] of DOMAIN_KEYWORD_MAP) {
    for (const kw of keywords) {
      const pos = taskLower.indexOf(kw);
      if (pos !== -1 && pos < bestPosition) {
        bestPosition = pos;
        bestUrl = url;
      }
    }
  }

  return bestUrl || 'https://google.com';
}

// ==========================================
// TAB DISCOVERY & SMART TAB MANAGEMENT
// ==========================================

/**
 * Score how well a tab URL matches the target URL.
 * exact URL = 100, same path = 75, homepage = 50, domain only = 25
 */
function calculateTabScore(tabUrl, targetUrl) {
  try {
    const tab = new URL(tabUrl);
    const target = new URL(targetUrl);
    const tabHost = tab.hostname.replace(/^www\./, '');
    const targetHost = target.hostname.replace(/^www\./, '');
    if (tabHost !== targetHost) return 0;
    if (tab.href === target.href) return 100;
    if (tab.pathname === target.pathname) return 75;
    if (tab.pathname === '/' && !tab.search) return 50;
    return 25;
  } catch {
    return 0;
  }
}

/**
 * Find open tabs matching the target URL's domain, scored and sorted.
 */
async function findMatchingTabs(targetUrl) {
  try {
    const allTabs = await chrome.tabs.query({ currentWindow: true });
    const scored = allTabs
      .map(tab => ({ tab, score: calculateTabScore(tab.url || '', targetUrl) }))
      .filter(entry => entry.score > 0)
      .sort((a, b) => {
        if (b.score !== a.score) return b.score - a.score;
        return (b.tab.lastAccessed || 0) - (a.tab.lastAccessed || 0);
      });
    return scored.map(entry => entry.tab);
  } catch (error) {
    automationLogger.debug('findMatchingTabs error', { error: error.message });
    return [];
  }
}

/**
 * Determine if a tab has real user content worth preserving.
 */
function isUserContentTab(tab) {
  if (!tab || !tab.url) return false;
  if (isRestrictedURL(tab.url)) return false;
  try {
    const url = new URL(tab.url);
    // Blank / new-tab-like pages
    if (url.pathname === '/' && !url.search && !url.hash) {
      const genericTitles = ['new tab', 'untitled', 'start page', 'home', 'homepage'];
      if (!tab.title || genericTitles.includes(tab.title.toLowerCase().trim())) {
        return false;
      }
      // A domain homepage with a real title (e.g. "Reddit - Dive into anything") is still user content
    }
  } catch {
    return false;
  }
  return true;
}

/**
 * Decide what tab action to take: navigate, switch, or create.
 * Returns { action: 'navigate'|'switch'|'create', tabId?, url?, reason }
 */
async function decideTabAction(currentTabId, currentTabUrl, targetUrl, task) {
  try {
    const targetHost = new URL(targetUrl).hostname.replace(/^www\./, '');
    const currentHost = currentTabUrl ? new URL(currentTabUrl).hostname.replace(/^www\./, '') : '';

    // Already on the target domain - just navigate in place
    if (currentHost === targetHost) {
      return { action: 'navigate', tabId: currentTabId, url: targetUrl, reason: 'Already on target domain' };
    }

    const matchingTabs = await findMatchingTabs(targetUrl);
    const currentTab = await chrome.tabs.get(currentTabId).catch(() => null);
    const currentIsRestricted = !currentTabUrl || isRestrictedURL(currentTabUrl);
    const currentHasContent = currentTab ? isUserContentTab(currentTab) : false;

    if (currentIsRestricted) {
      // Safe to overwrite restricted pages, but prefer existing matching tab
      if (matchingTabs.length > 0) {
        return { action: 'switch', tabId: matchingTabs[0].id, url: targetUrl, reason: 'Found matching tab, current is restricted' };
      }
      return { action: 'navigate', tabId: currentTabId, url: targetUrl, reason: 'Navigating restricted page to target' };
    }

    if (currentHasContent) {
      // Preserve user content - switch to existing tab or open new one
      if (matchingTabs.length > 0) {
        return { action: 'switch', tabId: matchingTabs[0].id, url: targetUrl, reason: 'Switching to matching tab, preserving user content' };
      }
      return { action: 'create', url: targetUrl, reason: 'Creating new tab to preserve user content' };
    }

    // Generic page without meaningful content - navigate in place
    if (matchingTabs.length > 0) {
      return { action: 'switch', tabId: matchingTabs[0].id, url: targetUrl, reason: 'Found matching tab' };
    }
    return { action: 'navigate', tabId: currentTabId, url: targetUrl, reason: 'Navigating generic page to target' };
  } catch (error) {
    automationLogger.debug('decideTabAction error, falling back to navigate', { error: error.message });
    return { action: 'navigate', tabId: currentTabId, url: targetUrl, reason: 'Fallback after error' };
  }
}

/**
 * Add a tab ID to the session's allowed tabs whitelist.
 */
function addAllowedTab(sessionId, tabId, reason) {
  const session = activeSessions.get(sessionId);
  if (!session) return;
  if (!session.allowedTabs.includes(tabId)) {
    session.allowedTabs.push(tabId);
    automationLogger.debug('Added allowed tab', { sessionId, tabId, reason, allowedTabs: session.allowedTabs });
  }
}

// Check if we should attempt smart navigation
function shouldUseSmartNavigation(url, task) {
  if (!isRestrictedURL(url)) {
    return false; // Not on a restricted page
  }
  
  // Only use smart navigation for chrome://newtab and about:blank
  // Don't navigate away from settings, extensions, etc.
  const navigablePages = [
    'chrome://newtab/',
    'about:blank',
    'chrome://newtab',
    'about:newtab'
  ];
  
  return navigablePages.some(page => url.startsWith(page));
}

// Counts the autopilot's own model calls: one row for each in the list behind
// the control panel's figures (chrome.storage.local.fsbUsageData), beside the
// rows of the tool calls. That list has one writer, the recorder in
// utils/mcp-metrics-recorder.js, and this class keeps no copy of it. It used to
// write its copy back with every model call, which erased the rows added since:
// the run's own actions, and other agents' calls.
class BackgroundAnalytics {
  /**
   * One model call. It never rejects: counting must not break a run.
   * @param {string} model
   * @param {number} inputTokens - What the provider read, its cache included
   * @param {number} outputTokens
   * @param {boolean} [success]
   * @param {string} [source] - See normalizeUsageSource in utils/analytics.js
   * @param {string} [provider]
   * @param {number} [cost] - USD (FsbLoopProvider.costOf in ai/loop-provider.js)
   */
  async trackUsage(model, inputTokens, outputTokens, success = true, source = 'automation', provider = '', cost = 0) {
    try {
      const entry = {
        timestamp: Date.now(),
        model,
        provider,
        inputTokens: inputTokens || 0,
        outputTokens: outputTokens || 0,
        success,
        source: normalizeUsageSource(source),
        cost: cost || 0
      };
      automationLogger.logAPI(null, 'analytics', 'track', { model, inputTokens, outputTokens, success, source, cost: entry.cost });
      await globalThis.fsbMcpMetricsRecorder.appendUsageRow(entry);
      await chrome.storage.local.set({ fsbCurrentModel: model });
    } catch (error) {
      automationLogger.error('Failed to track usage', { error: error.message });
    }
  }
}

// Initialize analytics
function initializeAnalytics() {
  if (!globalAnalytics) {
    globalAnalytics = new BackgroundAnalytics();
    automationLogger.logInit('background_analytics', 'ready', {});
  }
  return globalAnalytics;
}

function fsbTabHasLiveAutomationSession(tabId) {
  let live = false;
  activeSessions.forEach((session) => {
    if (live || !session || session.isTerminating) return;
    if (session.tabId === tabId
      || session.originalTabId === tabId
      || session.previousTabId === tabId) live = true;
  });
  return live;
}

async function fsbStopLocalAutomationForTakeControl(tabId, ownerAgentId) {
  const matchingSessionIds = [];
  activeSessions.forEach((session, sessionId) => {
    if (!session || session.isTerminating) return;
    if (session.agentId && session.agentId !== ownerAgentId) return;
    const ownsTarget = session.tabId === tabId
      || session.originalTabId === tabId
      || session.previousTabId === tabId;
    if (ownsTarget) matchingSessionIds.push(sessionId);
  });
  for (const sessionId of matchingSessionIds) {
    const response = await new Promise((resolve) => {
      handleStopAutomation(
        { action: 'stopAutomation', sessionId: sessionId },
        { id: chrome.runtime.id, url: chrome.runtime.getURL(FsbHeadsUp.PAGE) },
        resolve
      );
    });
    if (!response || (response.success !== true && response.alreadyEnded !== true)) return false;
  }
  return true;
}

// Ends an outside agent's use of a tab: Stop on the page, and Take control in
// the ask box. Its runs in the tab stop, the tab is released, and its pill
// goes. A run handed to a coding agent is stopped as a whole. True once the
// agent no longer holds the tab.
async function fsbStopOutsideAgent(tabId) {
  const registry = globalThis.fsbAgentRegistryInstance;
  const owner = registry && typeof registry.getOwner === 'function' ? registry.getOwner(tabId) : null;
  const pill = await fsbOutsidePill(tabId);
  if (!owner && !pill) return false;
  if (owner && !owner.startsWith('legacy:')) {
    const delegationId = fsbDelegationOwning(tabId, owner);
    if (delegationId) {
      const reply = await fsbHandleDelegationCommand({ type: 'FSB_DELEGATION_STOP', delegationId });
      if (!reply || reply.ok !== true) return false;
    } else {
      if (!await fsbStopLocalAutomationForTakeControl(tabId, owner)) return false;
      if (registry.getOwner(tabId) === owner) await registry.releaseTab(tabId);
      if (registry.getOwner(tabId) === owner) return false;
      globalThis.fsbActionIcon?.endActivity(owner);   // a call it makes in another tab moves the icon again
    }
  }
  if (pill) await pill.clear();
  return true;
}

// What another program's pill in a tab stands for, or null: a session its
// client opened (start_visual_session), or the one FSB keeps between its calls
// (utils/mcp-visual-session-lifecycle.js). FSB's own runs keep one of those too.
async function fsbOutsidePill(tabId) {
  const token = mcpVisualSessionManager ? mcpVisualSessionManager.getTokenForTab(tabId) : null;
  const session = token ? mcpVisualSessionManager.getSession(token) : null;
  if (session) {
    return {
      label: session.clientLabel, working: session.lifecycle !== 'final',
      clear: () => clearMcpVisualSession(token, { reason: 'user_stopped' })
    };
  }
  const key = 'mcpVisualSession:' + tabId;
  let entry = null;
  try { entry = (await chrome.storage.session.get(key))[key]; } catch (_error) { /* no pill */ }
  if (!entry || entry.driver === 'autopilot') return null;
  return {
    label: entry.client, working: entry.isFinal !== true && Date.now() < entry.deadlineAt,
    clear: () => MCPVisualSessionLifecycleUtils.clearVisualSession(tabId, { reason: 'user_stopped' })
  };
}

// The delegated run whose agent holds a tab, or null.
function fsbDelegationOwning(tabId, owner) {
  const registry = globalThis.fsbAgentRegistryInstance;
  try {
    const row = registry.listDelegationMappings().find((entry) => entry && entry.agentId === owner);
    const controller = globalThis.fsbDelegationControllerInstance;
    const snapshot = row && controller ? controller.getSnapshot(row.delegationId) : null;
    return row && !(snapshot && snapshot.terminal) ? row.delegationId : null;
  } catch (_error) {
    return null;
  }
}

// Listen for messages from extension pages and content scripts. Named (rather than
// inline) so fsbDispatchInternalMessage, defined right after the listener
// body, can invoke it directly for same-service-worker callers.
const fsbHandleRuntimeMessage = (request, sender, sendResponse) => {
  // Security: Only accept messages from our own extension contexts
  if (sender.id !== chrome.runtime.id) {
    console.warn('[FSB] Rejected message from unknown sender:', sender.id);
    sendResponse({ success: false, error: 'Unauthorized sender' });
    return;
  }

  if (request?.target === 'recording-poster-offscreen') return false;
  if (request?.action === 'getCapabilityObservationSettings' || request?.action === 'setCapabilityObservation') {
    const panel = chrome.runtime.getURL('ui/control_panel.html');
    const observer = globalThis.FsbCapabilityObservation;
    if (!observer || typeof sender.url !== 'string' || sender.url.split('#', 1)[0] !== panel) {
      sendResponse({ success: false });
      return false;
    }
    const task = request.action === 'getCapabilityObservationSettings'
      ? observer.getSettings().then(origins => ({ success: true, origins }))
      : observer.setEnabled(request.origin, request.enabled).then(success => ({ success }));
    task.then(sendResponse, () => sendResponse({ success: false }));
    return true;
  }
  if (request?.action === 'prepareRecordingPoster') {
    if (typeof request.recordingId !== 'string' || !sender.url?.startsWith(chrome.runtime.getURL('ui/'))) {
      sendResponse(false);
      return false;
    }
    prepareRecordingPoster(request.recordingId).then(sendResponse, () => sendResponse(false));
    return true;
  }

  armMcpBridge('runtime.onMessage');

  if (globalThis.FsbPlatform?.caps?.builtInAI === false && [
    'test-connection', 'getGrokBuildAuthStatus', 'beginGrokBuildAuth',
    'logoutGrokBuildAuth', 'testAgentProviderConnection'
  ].includes(request.action)) {
    sendResponse(globalThis.FsbPlatform.aiUnavailable());
    return;
  }
  // With the autopilot on, a browser may still have no coding agents (Safari).
  if (globalThis.FsbPlatform?.caps?.delegation === false && [
    'getGrokBuildAuthStatus', 'beginGrokBuildAuth', 'logoutGrokBuildAuth', 'testAgentProviderConnection'
  ].includes(request.action)) {
    sendResponse(globalThis.FsbPlatform.delegationUnavailable());
    return;
  }
  const delegationCommand = fsbHandleDelegationCommand(request);
  if (delegationCommand) {
    Promise.resolve(delegationCommand).then(
      (result) => sendResponse(result),
      () => sendResponse(fsbDelegationFailure('invalid_request', null))
    );
    return true;
  }

  automationLogger.logComm(null, 'receive', request.action || request.type || 'unknown', true, { tabId: sender.tab?.id });

  switch (request.action) {
    // An FSB page copied its theme to chrome.storage.local. The toolbar icon
    // reads it from there: a storage event alone did not move it on Safari,
    // and this message also wakes a sleeping worker.
    case 'fsbToolbarThemeChanged': {
      try {
        if (globalThis.fsbActionIcon && typeof globalThis.fsbActionIcon.syncPreferences === 'function') {
          globalThis.fsbActionIcon.syncPreferences();
        }
      } catch (_e) { /* the icon is presentation-only */ }
      sendResponse({ ok: true });
      return;
    }

    // FSB's scripts on web pages: the settings they use, or a dragged pill.
    case 'fsbPageSettings': {
      FsbPageSettingsHost.answer(request).then(sendResponse, () => sendResponse({ ok: false }));
      return true;
    }

    case 'fsbAuditLogClearAndExport': {
      // Race-safe clear-and-export delegated from a page realm (control
      // panel). Running the read/set here serializes it against
      // in-flight append() calls on the SW's own _withStorageLock chain; a
      // page-realm chain is a separate mutex instance that could not
      // synchronize against the SW's writer. Falls back to signalling
      // failure via the sendResponse envelope so the caller's local best-
      // effort branch can take over.
      try {
        var auditStore = globalThis && globalThis.FsbAuditLog;
        if (auditStore && typeof auditStore._localClear === 'function') {
          Promise.resolve(auditStore._localClear()).then(function(result) {
            sendResponse({
              entries: (result && Array.isArray(result.entries)) ? result.entries : [],
              clearedAt: (result && result.clearedAt) || Date.now()
            });
          }, function() {
            sendResponse({ entries: [], clearedAt: Date.now(), error: 'clear-failed' });
          });
          return true; // keep the channel open until _localClear settles
        }
      } catch (_e) { /* swallow -- fall through to failure envelope */ }
      sendResponse({ entries: [], clearedAt: Date.now(), error: 'audit-log-unavailable' });
      return false;
    }

    case 'ensureLegacyAgent': {
      // Phase 240 D-02: FSB's own surfaces (headsup, autopilot) use a constant
      // agentId via the registry's getOrRegisterLegacyAgent, which mints the
      // agent if missing or returns the existing record. The registry accepts
      // only those two names (T-240-04 mitigation).
      const surface = (request && typeof request.surface === 'string') ? request.surface : null;
      if (!globalThis.fsbAgentRegistryInstance) {
        sendResponse({ success: false, error: 'agent_registry_not_initialized' });
        return true;
      }
      globalThis.fsbAgentRegistryInstance.getOrRegisterLegacyAgent(surface)
        .then((result) => {
          if (result && result.error) {
            sendResponse({ success: false, error: result.error, surface: result.surface || surface });
            return;
          }
          sendResponse({
            success: true,
            agentId: result.agentId,
            ownershipToken: (result && result.ownershipToken) || null
          });
        })
        .catch((err) => {
          sendResponse({ success: false, error: (err && err.message) || String(err) });
        });
      return true; // async response
    }

    case 'getGrokBuildAuthStatus': {
      if (!fsbDelegationHasExactKeys(request, ['action'])) {
        sendResponse({ success: false, errorCode: 'invalid_request' });
        return false;
      }
      (async () => {
        const readiness = await fsbEnsureAgentBridgeReady();
        if (!readiness || readiness.ok !== true) {
          sendResponse({
            success: false,
            errorCode: readiness && typeof readiness.code === 'string'
              ? readiness.code
              : 'bridge_not_ready'
          });
          return;
        }
        try {
          const value = await mcpBridgeClient.sendExtRequest(
            'provider.auth.status',
            { providerId: FSB_GROK_BUILD_PROVIDER_ID },
            { timeout: FSB_GROK_AUTH_STATUS_REQUEST_TIMEOUT_MS }
          );
          const result = fsbSafeGrokAuthResponse(value);
          if (!result) throw new Error('provider_auth_malformed');
          if (result.state === 'oauth') {
            try { await fsbRefreshMcpCompatibility(); }
            catch (_error) { /* delegation preflight retries stale Grok auth evidence */ }
          }
          sendResponse({ success: true, state: result.state });
        } catch (error) {
          sendResponse({
            success: false,
            errorCode: error && error.code === 'ext_request_timeout'
              ? 'provider_auth_timeout'
              : 'provider_auth_failed'
          });
        }
      })();
      return true;
    }

    case 'beginGrokBuildAuth': {
      if (!fsbDelegationHasExactKeys(request, ['action'])) {
        sendResponse({ success: false, errorCode: 'invalid_request' });
        return false;
      }
      (async () => {
        const readiness = await fsbEnsureAgentBridgeReady();
        if (!readiness || readiness.ok !== true) {
          sendResponse({
            success: false,
            errorCode: readiness && typeof readiness.code === 'string'
              ? readiness.code
              : 'bridge_not_ready'
          });
          return;
        }
        try {
          const value = await mcpBridgeClient.sendExtRequest(
            'provider.auth.begin',
            { providerId: FSB_GROK_BUILD_PROVIDER_ID },
            {
              onEvent: async (eventName, payload) => {
                const progress = fsbSafeGrokAuthProgress(eventName, payload);
                if (!progress) throw new Error('provider_auth_malformed');
                fsbBroadcastGrokAuthProgress(progress);
              }
            }
          );
          const result = fsbSafeGrokAuthBeginResponse(value);
          if (!result) throw new Error('provider_auth_malformed');
          if (result.state === 'oauth') {
            try { await fsbRefreshMcpCompatibility(); }
            catch (_error) { /* delegation preflight retries stale Grok auth evidence */ }
          }
          // reason travels even on success so the panel can tell a completed
          // sign-in apart from a refusal it must explain.
          sendResponse({ success: true, state: result.state, reason: result.reason });
        } catch (error) {
          sendResponse({
            success: false,
            errorCode: error && error.code === 'ext_request_timeout'
              ? 'provider_auth_timeout'
              : 'provider_auth_failed'
          });
        }
      })();
      return true;
    }

    case 'logoutGrokBuildAuth': {
      if (!fsbDelegationHasExactKeys(request, ['action'])) {
        sendResponse({ success: false, errorCode: 'invalid_request' });
        return false;
      }
      (async () => {
        const readiness = await fsbEnsureAgentBridgeReady();
        if (!readiness || readiness.ok !== true) {
          sendResponse({
            success: false,
            errorCode: readiness && typeof readiness.code === 'string'
              ? readiness.code
              : 'bridge_not_ready'
          });
          return;
        }
        try {
          const value = await mcpBridgeClient.sendExtRequest(
            'provider.auth.logout',
            { providerId: FSB_GROK_BUILD_PROVIDER_ID },
            { timeout: FSB_GROK_AUTH_LOGOUT_REQUEST_TIMEOUT_MS }
          );
          const result = fsbSafeGrokLogoutResponse(value);
          if (!result) throw new Error('provider_auth_malformed');
          if (result.locked === true) {
            sendResponse({ success: false, errorCode: 'provider_auth_locked' });
            return;
          }
          try { await fsbRefreshMcpCompatibility(); }
          catch (_error) { /* status refresh remains available from the provider panel */ }
          sendResponse({ success: true, state: result.state });
        } catch (error) {
          sendResponse({
            success: false,
            errorCode: error && error.code === 'ext_request_timeout'
              ? 'provider_auth_timeout'
              : 'provider_auth_failed'
          });
        }
      })();
      return true;
    }

    case 'testAgentProviderConnection': {
      const exactRequest = fsbDelegationHasExactKeys(request, ['action', 'providerId']);
      const providerId = exactRequest && typeof request.providerId === 'string'
        ? request.providerId
        : '';
      const providers = globalThis.FsbDelegationProviders;
      if (
        !exactRequest
        || !providers
        || typeof providers.isShippedId !== 'function'
        || !providers.isShippedId(providerId)
      ) {
        sendResponse({
          success: false,
          ok: false,
          errorCode: 'invalid_request',
          message: 'Select a supported agent provider.'
        });
        return false;
      }
      (async () => {
        const readiness = await fsbEnsureAgentBridgeReady();
        if (!readiness || readiness.ok !== true) {
          const code = readiness && typeof readiness.code === 'string'
            ? readiness.code
            : 'bridge_not_ready';
          sendResponse({
            success: true,
            ok: false,
            providerId: providerId,
            errorCode: code,
            message: fsbAgentConnectionFailureMessage(code, providerId)
          });
          return;
        }
        try {
          const result = await mcpBridgeClient.sendExtRequest(
            'provider.test-connection',
            { providerId: providerId },
            { timeout: FSB_AGENT_CONNECTION_TEST_REQUEST_TIMEOUT_MS }
          );
          const success = result
            && typeof result === 'object'
            && !Array.isArray(result)
            && Object.keys(result).length === 2
            && result.ok === true
            && result.providerId === providerId;
          const failed = result
            && typeof result === 'object'
            && !Array.isArray(result)
            && Object.keys(result).length === 3
            && result.ok === false
            && result.providerId === providerId
            && typeof result.code === 'string'
            && fsbSafeAgentConnectionFailureCode(result.code) === result.code;
          if (success) {
            sendResponse({
              success: true,
              ok: true,
              providerId: providerId
            });
          } else if (failed) {
            sendResponse({
              success: true,
              ok: false,
              providerId: providerId,
              errorCode: result.code,
              message: fsbAgentConnectionFailureMessage(result.code, providerId)
            });
          } else {
            throw Object.assign(new Error('invalid connection response'), {
              code: 'connection_test_malformed'
            });
          }
        } catch (error) {
          const code = fsbSafeAgentConnectionFailureCode(
            error && typeof error.code === 'string' ? error.code : ''
          );
          sendResponse({
            success: true,
            ok: false,
            providerId: providerId,
            errorCode: code,
            message: fsbAgentConnectionFailureMessage(code, providerId)
          });
        }
      })().catch(() => {
        sendResponse({
          success: true,
          ok: false,
          providerId: providerId,
          errorCode: 'connection_test_failed',
          message: fsbAgentConnectionFailureMessage('connection_test_failed', providerId)
        });
      });
      return true;
    }

    case 'getMcpClients': {
      (async () => {
        try {
          const result = await fsbReadCachedMcpClients();
          sendResponse({
            success: true,
            clients: result.clients,
            refreshOutcome: result.refreshOutcome,
            compatibilityExpiresAt: result.compatibilityExpiresAt
          });
        } catch (_error) {
          sendResponse({ success: false, error: 'mcp_client_inventory_unavailable' });
        }
      })();
      return true;
    }

    case 'refreshMcpCompatibility': {
      let exactRequest = false;
      try {
        const keys = Reflect.ownKeys(request);
        const action = Object.getOwnPropertyDescriptor(request, 'action');
        exactRequest = keys.length === 1
          && keys[0] === 'action'
          && action
          && action.enumerable
          && Object.prototype.hasOwnProperty.call(action, 'value')
          && action.value === 'refreshMcpCompatibility';
      } catch (_error) { /* reject malformed runtime input below */ }
      if (!exactRequest) {
        sendResponse({ success: false, error: 'mcp_client_inventory_unavailable' });
        return false;
      }
      (async () => {
        try {
          const result = await fsbRefreshMcpCompatibility();
          sendResponse({
            success: true,
            clients: result.clients,
            refreshOutcome: result.refreshOutcome,
            compatibilityExpiresAt: result.compatibilityExpiresAt
          });
        } catch (_error) {
          sendResponse({ success: false, error: 'mcp_client_inventory_unavailable' });
        }
      })();
      return true;
    }

    case 'reloadMcpBridgePairing': {
      // Pairing credentials cross only from the trusted options page directly
      // into chrome.storage.session. Runtime messages carry no secret data.
      const forbiddenPairingFields = ['pairingCode', 'secret', 'token'];
      if (forbiddenPairingFields.some((field) => Object.prototype.hasOwnProperty.call(request, field))) {
        sendResponse({ success: false, errorCode: 'pairing_secret_in_runtime_message' });
        return false;
      }
      if (!mcpBridgeClient || typeof mcpBridgeClient.reloadPairingAndReconnect !== 'function') {
        sendResponse({ success: false, errorCode: 'mcp_bridge_pairing_reload_unavailable' });
        return false;
      }
      (async () => {
        try {
          const result = await mcpBridgeClient.reloadPairingAndReconnect();
          sendResponse({
            success: true,
            pairingStatus: result && result.pairingStatus
              ? result.pairingStatus
              : mcpBridgeClient.getState().pairingStatus
          });
        } catch (error) {
          sendResponse({
            success: false,
            errorCode: error && typeof error.code === 'string'
              ? error.code
              : 'mcp_bridge_pairing_reload_failed'
          });
        }
      })();
      return true;
    }

    case 'startAutomation':
      handleStartAutomation(request, sender, sendResponse);
      return true; // Will respond asynchronously

    // The buttons of the Heads up bar (content/heads-up.js).
    case 'headsUp':
      globalThis.fsbHeadsUp.onPage(request, sender).then(sendResponse, () => sendResponse({ ok: false }));
      return true;

    // The Voice Input card of the control panel, as it opens.
    case 'checkVoiceModels':
      globalThis.fsbVoice.checkModels({ force: true }).then(() => sendResponse({ ok: true }), () => sendResponse({ ok: false }));
      return true;

    case 'stopAutomation':
      handleStopAutomation(request, sender, sendResponse);
      return true; // Will respond asynchronously

    case 'steerAutomation': {
      // A message typed in the bar for the task running in its tab.
      // The loop hands it to the model after the calls in progress. Only an
      // extension page may send one: never a content script.
      const fromExtensionPage = !!sender && sender.id === chrome.runtime.id && !sender.tab;
      const target = activeSessions.get(request.sessionId);
      const starting = !!target && target.status === 'running' && !target.isTerminating;   // its loop may still be on the way
      const taken = fromExtensionPage && typeof FsbPiLoop !== 'undefined' && typeof FsbPiLoop.steer === 'function'
        && FsbPiLoop.steer(request.sessionId, request.text, starting);
      sendResponse({ success: taken === true });
      break;
    }

    case 'heardAutomation': {
      // The next words of a task that began before the user had finished saying
      // it, or the whole sentence (utils/voice-session.js).
      const ours = !!sender && sender.id === chrome.runtime.id && !sender.tab;
      const target = activeSessions.get(request.sessionId);
      const taken = ours && !!target && target.status === 'running' && !target.isTerminating
        && FsbPiLoop.heard(request.sessionId, { more: request.more, final: request.final }, target);
      sendResponse({ success: taken === true });
      break;
    }

    // Multi-tab management actions
    case 'openNewTab':
      handleOpenNewTab(request, sender, sendResponse);
      return true; // Will respond asynchronously
      
    case 'switchToTab':
      handleSwitchToTab(request, sender, sendResponse);
      return true; // Will respond asynchronously
      
    case 'closeTab':
      handleCloseTab(request, sender, sendResponse);
      return true; // Will respond asynchronously
      
    case 'listTabs':
      handleListTabs(request, sender, sendResponse);
      return true; // Will respond asynchronously
      
    case 'getCurrentTab':
      handleGetCurrentTab(request, sender, sendResponse);
      return true; // Will respond asynchronously
      
    case 'waitForTabLoad':
      handleWaitForTabLoad(request, sender, sendResponse);
      return true; // Will respond asynchronously
      
    case 'keyboardDebuggerAction':
      handleKeyboardDebuggerAction(request, sender, sendResponse);
      return true; // Will respond asynchronously

    case 'cdpInsertText':
      handleCDPInsertText(request, sender, sendResponse);
      return true; // Will respond asynchronously

    case 'monacoEditorInsert':
      handleMonacoEditorInsert(request, sender, sendResponse);
      return true; // Will respond asynchronously

    case 'contentScriptReady':
      // Content script signals it's ready and message listener is registered
      debugLog('[FSB Background] contentScriptReady received', { tab: sender.tab?.id, frame: sender.frameId });
      const tabId = sender.tab?.id;
      const frameId = sender.frameId;
      if (tabId) {
        // Only track main frame (frameId: 0) readiness for health checks
        // Iframe signals are logged but don't mark the tab as ready
        if (frameId === 0) {
          contentScriptReadyStatus.set(tabId, {
            ready: true,
            timestamp: Date.now(),
            url: request.url || sender.url,
            frameId: frameId
          });
          contentScriptAbsentTabs.delete(tabId);
          debugLog('[FSB Background] Tab marked as ready:', tabId);
          automationLogger.logInit('content_script', 'ready', { tabId, frameId, readyState: request.readyState, retry: request.retry || false });
          replayMcpVisualSessionForTab(tabId, { now: Date.now(), source: 'contentScriptReady' })
            .then((replayed) => replayed || replayMcpVisualLifecycleForTab(tabId))
            .catch((error) => {
              automationLogger.debug('MCP visual-session replay on contentScriptReady failed', {
                tabId,
                error: error?.message || String(error),
              });
            });
            globalThis.fsbHeadsUp.restore(tabId).catch(() => {});
        } else {
          debugLog('[FSB Background] Iframe ready ignored, frame:', frameId);
          automationLogger.debug('Iframe content script ready (ignored)', { tabId, frameId });
        }
      }
      sendResponse({ success: true });
      break;

    case 'contentScriptConfirmation':
      // Content script sends confirmation ping to verify bidirectional communication
      const confirmTabId = sender.tab?.id;
      const confirmFrameId = sender.frameId;
      if (confirmTabId) {
        // Only track main frame confirmations
        if (confirmFrameId === 0) {
          const existingStatus = contentScriptReadyStatus.get(confirmTabId);
          if (existingStatus) {
            existingStatus.confirmed = true;
            existingStatus.confirmTimestamp = Date.now();
            contentScriptReadyStatus.set(confirmTabId, existingStatus);
          }
          automationLogger.logComm(null, 'receive', 'confirmation', true, { tabId: confirmTabId, frameId: confirmFrameId });
        }
        // Silently ignore iframe confirmations
      }
      sendResponse({ success: true });
      break;

    case 'spaNavigation':
      // Content script detected SPA navigation (Google, etc.)
      const spaTabId = sender.tab?.id;
      if (spaTabId) {
        const status = contentScriptReadyStatus.get(spaTabId);
        if (status) {
          status.url = request.url;
          status.lastSpaNav = Date.now();
        }
        automationLogger.logComm(null, 'receive', 'spa_navigation', true, {
          tabId: spaTabId,
          url: request.url,
          method: request.method
        });
      }
      sendResponse({ success: true });
      break;

    case 'contentScriptError':
      // Content script encountered an error during initialization
      automationLogger.logInit('content_script', 'failed', {
        tabId: sender.tab?.id,
        url: request.url,
        error: request.error,
        stack: request.stack,
        filename: request.filename,
        lineno: request.lineno,
        colno: request.colno
      });
      sendResponse({ success: true });
      break;

    case 'deleteSessionHistory': {
      const sessionId = typeof request.sessionId === 'string' ? request.sessionId.trim() : '';
      if (!sessionId) {
        sendResponse({ success: false, error: 'Session ID is required' });
        break;
      }
      (async () => {
        try {
          const isJournalSession = globalThis.FsbMcpLatticeJournal &&
            typeof globalThis.FsbMcpLatticeJournal.hasSession === 'function' &&
            await globalThis.FsbMcpLatticeJournal.hasSession(sessionId);
          const deleted = isJournalSession
            ? await globalThis.FsbMcpLatticeJournal.deleteSession(sessionId)
            : await automationLogger.deleteSession(sessionId);
          // Its page recording goes with it.
          if (deleted && globalThis.FsbPageRecorderHost) {
            globalThis.FsbPageRecorderHost.onHistoryDeleted([sessionId]);
          }
          sendResponse(deleted
            ? { success: true }
            : { success: false, error: 'Failed to delete session history' });
        } catch (error) {
          sendResponse({ success: false, error: error?.message || 'Failed to delete session history' });
        }
      })();
      return true;
    }

    case 'clearSessionHistory':
      (async () => {
        try {
          if (globalThis.FsbMcpLatticeJournal &&
              typeof globalThis.FsbMcpLatticeJournal.clearSessions === 'function') {
            await globalThis.FsbMcpLatticeJournal.clearSessions();
          }
          const cleared = await automationLogger.clearAllSessions();
          if (cleared && globalThis.FsbPageRecorderHost) globalThis.FsbPageRecorderHost.onHistoryCleared();
          sendResponse(cleared
            ? { success: true }
            : { success: false, error: 'Failed to clear session history' });
        } catch (error) {
          sendResponse({ success: false, error: error?.message || 'Failed to clear session history' });
        }
      })();
      return true;

    case 'getSessionReplayData':
      // Get structured replay data for session visualization
      (async () => {
        try {
          const isJournalSession = globalThis.FsbMcpLatticeJournal &&
            typeof globalThis.FsbMcpLatticeJournal.hasSession === 'function' &&
            await globalThis.FsbMcpLatticeJournal.hasSession(request.sessionId);
          const replay = isJournalSession && typeof globalThis.FsbMcpLatticeJournal.getReplayData === 'function'
            ? await globalThis.FsbMcpLatticeJournal.getReplayData(request.sessionId)
            : await automationLogger.getReplayData(request.sessionId);
          sendResponse({ replay });
        } catch (error) {
          sendResponse({ replay: null, error: error.message });
        }
      })();
      return true; // Will respond asynchronously

    case 'exportSessionHumanReadable':
      // Export session as human-readable text report
      (async () => {
        try {
          const isJournalSession = globalThis.FsbMcpLatticeJournal &&
            typeof globalThis.FsbMcpLatticeJournal.hasSession === 'function' &&
            await globalThis.FsbMcpLatticeJournal.hasSession(request.sessionId);
          const text = isJournalSession && typeof globalThis.FsbMcpLatticeJournal.exportHumanReadable === 'function'
            ? await globalThis.FsbMcpLatticeJournal.exportHumanReadable(request.sessionId)
            : await automationLogger.exportHumanReadable(request.sessionId);
          sendResponse({ text });
        } catch (error) {
          sendResponse({ text: null, error: error.message });
        }
      })();
      return true; // Will respond asynchronously

    case 'getSessionDetail':
      (async () => {
        try {
          const journal = globalThis.FsbMcpLatticeJournal;
          const detail = journal && typeof journal.getSessionDetail === 'function'
            ? await journal.getSessionDetail({
              sessionId: request.sessionId,
              afterSequence: request.afterSequence,
              limit: request.limit
            })
            : null;
          if (detail) {
            sendResponse({ success: true, ...detail });
            return;
          }
          const session = await automationLogger.loadSession(request.sessionId);
          sendResponse(session
            ? { success: true, session, events: [], nextSequence: null, hasMore: false, legacy: true }
            : { success: false, error: 'Session not found' });
        } catch (error) {
          sendResponse({ success: false, error: error?.message || 'Failed to load session detail' });
        }
      })();
      return true;

    case 'readSessionArtifact':
      (async () => {
        try {
          const artifact = globalThis.FsbMcpLatticeJournal &&
            typeof globalThis.FsbMcpLatticeJournal.readSessionArtifact === 'function'
            ? await globalThis.FsbMcpLatticeJournal.readSessionArtifact({
              sessionId: request.sessionId,
              artifactId: request.artifactId,
              offset: request.offset,
              limit: request.limit
            })
            : null;
          sendResponse(artifact
            ? { success: true, artifact }
            : { success: false, error: 'Session artifact not found' });
        } catch (error) {
          sendResponse({ success: false, error: error?.message || 'Failed to read session artifact' });
        }
      })();
      return true;

    case 'prepareSessionReplay':
      handlePrepareSessionReplay(request, sender, sendResponse);
      return true;

    case 'getPendingMcpReplayApprovals':
      if (!fsbReplayIsTrustedUiSender(sender)) {
        sendResponse({ success: false, error: 'Replay approvals require the extension UI' });
        break;
      }
      (async () => {
        try {
          sendResponse({ success: true, approvals: await fsbReadPendingMcpReplayApprovals() });
        } catch (error) {
          sendResponse({ success: false, error: error?.message || String(error) });
        }
      })();
      return true;

    case 'approveMcpReplay':
      if (!fsbReplayIsTrustedUiSender(sender)) {
        sendResponse({ success: false, error: 'Replay approval requires the extension UI' });
        break;
      }
      (async () => {
        try {
          sendResponse(await fsbApprovePendingMcpReplay(request, sender));
        } catch (error) {
          sendResponse({ success: false, error: error?.message || String(error) });
        }
      })();
      return true;

    case 'cancelMcpReplay':
      if (!fsbReplayIsTrustedUiSender(sender)) {
        sendResponse({ success: false, error: 'Replay cancellation requires the extension UI' });
        break;
      }
      (async () => {
        try {
          await fsbRemovePendingMcpReplayApproval(request.requestId);
          sendResponse({ success: true });
        } catch (error) {
          sendResponse({ success: false, error: error?.message || String(error) });
        }
      })();
      return true;

    case 'replaySession':
      handleReplaySession(request, sender, sendResponse);
      return true; // Will respond asynchronously

    case 'replayStepDecision':
      handleReplayStepDecision(request, sender, sendResponse);
      return true;

    case 'controlReplay':
      handleReplayControl(request, sender, sendResponse);
      return true;

    case 'cdpMouseClick':
      handleCDPMouseClick(request, sender, sendResponse);
      return true; // Will respond asynchronously

    case 'cdpMouseMove':
      handleCDPMouseMove(request, sender, sendResponse);
      return true; // Will respond asynchronously

    case 'cdpMouseClickAndHold':
      handleCDPMouseClickAndHold(request, sender, sendResponse);
      return true; // Will respond asynchronously

    case 'cdpMouseDrag':
      handleCDPMouseDrag(request, sender, sendResponse);
      return true; // Will respond asynchronously

    case 'cdpMouseDragVariableSpeed':
      handleCDPMouseDragVariableSpeed(request, sender, sendResponse);
      return true; // Will respond asynchronously

    case 'cdpMouseWheel':
      handleCDPMouseWheel(request, sender, sendResponse);
      return true; // Will respond asynchronously

    case 'automationComplete':
      // fsbBroadcastAutomationLifecycle already delivers completion to the UI
      // pages and the MCP bridge, so there is nothing to do here. The label
      // stays so this message never falls through to the unknown-action reply.
      break;

    case 'triggerValueChanged':
    case 'triggerValueReport':
      (async () => {
        try {
          const result = await fsbTriggerHandleValueReport(request, sender);
          sendResponse(result);
        } catch (error) {
          sendResponse({ ok: false, error: error && error.message ? error.message : String(error) });
        }
      })();
      return true;

    case 'test-connection':
      handleTestConnection(request).then(sendResponse, (error) => {
        sendResponse({ ok: false, error: error && error.message ? error.message : String(error) });
      });
      return true;

    default:
      sendResponse({ error: 'Unknown action' });
  }
};
chrome.runtime.onMessage.addListener(fsbHandleRuntimeMessage);

// In-SW direct dispatch for the MCP bridge client.
//
// chrome.runtime.sendMessage() never loops back to onMessage listeners
// registered in the SAME service-worker context -- the constraint the
// Phase 225-01 lifecycle bus (fsbAutomationLifecycleBus, near the top of
// this file) already works around for terminal broadcasts. The MCP bridge
// client (ws/mcp-bridge-client.js) is evaluated inside this service
// worker, so its vault/payment lookups previously always failed with
// "The message port closed before a response was received."
//
// fsbDispatchInternalMessage invokes fsbHandleRuntimeMessage directly with
// a synthetic sender that passes the own-extension guard above. Envelopes
// are NOT normalized: the switch's default branch still answers
// { error: 'Unknown action' } with no success field, exactly as a
// cross-context caller would see. The synthetic sender carries no tab, so
// only dispatch actions that do not depend on sender.tab. This reaches
// ONLY the listener above, not the exportDiagnostics listener.
const FSB_INTERNAL_DISPATCH_TIMEOUT_MS = 20000; // < the MCP server's 30s sendAndWait default (mcp/src/bridge.ts)

function fsbDispatchInternalMessage(request) {
  return new Promise((resolve) => {
    let settled = false;
    let timer = null;
    const settle = (response) => {
      if (settled) return; // late sendResponse after settle is dropped (mirrors Chrome's closed port)
      settled = true;
      if (timer) { clearTimeout(timer); timer = null; }
      resolve(response);
    };
    let keepOpen;
    try {
      keepOpen = fsbHandleRuntimeMessage(
        request,
        { id: chrome.runtime.id, fsbInternal: 'mcp-bridge' },
        settle
      );
    } catch (error) {
      settle({ success: false, error: (error && error.message) ? error.message : String(error) });
      return;
    }
    if (settled) return;
    if (keepOpen !== true) {
      // Handler neither responded synchronously nor kept the channel open --
      // mirror Chrome's closed-port semantics with a structured envelope.
      settle({ success: false, error: 'Background handler returned no response for action: ' + ((request && request.action) || 'unknown') });
      return;
    }
    timer = setTimeout(() => {
      settle({ success: false, error: 'Background handler timed out after ' + FSB_INTERNAL_DISPATCH_TIMEOUT_MS + 'ms for action: ' + ((request && request.action) || 'unknown') });
    }, FSB_INTERNAL_DISPATCH_TIMEOUT_MS);
  });
}

if (typeof globalThis !== 'undefined') {
  globalThis.fsbDispatchInternalMessage = fsbDispatchInternalMessage;
}

/**
 * Handles the start of a new automation session
 * @param {Object} request - The automation start request
 * @param {string} request.task - The task description in natural language
 * @param {number} request.tabId - The ID of the tab to automate
 * @param {Object} sender - The message sender information
 * @param {Function} sendResponse - Function to send response back to sender
 * @returns {Promise<void>}
 */


async function handleStartAutomation(request, sender, sendResponse) {
  // A worker that has just started may not have read the policy yet.
  await globalThis.FsbEnterpriseMode?.ready;
  if (globalThis.FsbPlatform?.caps?.builtInAI === false) return sendResponse(globalThis.FsbPlatform.aiUnavailable());
  const { task, tabId, conversationId, source } = request;
  const requestAgentId = (request && typeof request.agentId === 'string')
    ? request.agentId
    : null;
  // Voice mode: its runs have an engine of their own (the user's OpenRouter key,
  // or the free trial where that cannot do it), so the provider the bar uses is
  // not asked about. `open`: the user is still saying the task.
  const spoken = request.voice && source !== 'mcp' ? { open: request.voice.open === true, at: Date.now() } : null;
  // The first words of a sentence may not be meant for FSB, and the log is kept.
  const taskForLog = spoken && spoken.open ? null : task;
  const taskStartForLog = taskForLog && taskForLog.substring(0, 100);
  const isScopedMcpRequest = source === 'mcp'
    && requestAgentId
    && !requestAgentId.startsWith('legacy:');

  try {
    // Delegated providers must leave this chokepoint before tab,
    // conversation, chat, session, or agent-loop mutation. The typed
    // FSB_DELEGATION_START command is the sole spawn authority; this legacy
    // action returns only the background-owned consent disposition so older
    // callers cannot accidentally enter the API loop with an agent provider.
    let authoritativeProvider = { providerKind: 'api' };   // voice mode's own
    if (!spoken) authoritativeProvider = await fsbReadAuthoritativeProviderConfig();
    if (authoritativeProvider.providerKind === 'agent') {
      const consent = await fsbDelegationConsentCommand({
        type: 'FSB_DELEGATION_CONSENT',
        task
      });
      sendResponse(consent);
      return;
    }

    // Get the target tab ID (may be updated by smart tab management below)
    let targetTabId = tabId || sender.tab?.id;

    // Resolve legacy LM Studio configurations before conversation/session
    // mutation. Exactly one
    // compatible local model is safe to migrate automatically; all ambiguous
    // or unavailable states fail before the caller sees "Automation started".
    if (!spoken) authoritativeProvider = await fsbResolveLmStudioModelForStart(authoritativeProvider);

    // Get tab information to check URL
    let tabInfo;
    try {
      tabInfo = await chrome.tabs.get(targetTabId);
    } catch (error) {
      throw new Error(`Cannot access tab ${targetTabId}. Tab may have been closed or is not accessible.`);
    }

    // Track smart navigation for user feedback
    let navigationMessage = '';
    let navigationPerformed = false;
    const originalUrl = tabInfo.url;

    // ==========================================
    // SMART TAB MANAGEMENT
    // ==========================================
    // For restricted URLs (newtab, about:blank): must navigate somewhere
    // For non-restricted URLs: check if current tab is relevant, preserve user content
    if (isRestrictedURL(tabInfo.url)) {
      if (shouldUseSmartNavigation(tabInfo.url, task)) {
        const targetUrl = analyzeTaskAndGetTargetUrl(getFirstTaskSegment(task));
        // A scoped MCP agent may only navigate the tab selected by its
        // registry. Reusing a matching tab from the surrounding browser
        // would silently cross the agent boundary.
        const decision = isScopedMcpRequest
          ? { action: 'navigate', reason: 'agent_scoped_target' }
          : await decideTabAction(targetTabId, tabInfo.url, targetUrl, task);
        automationLogger.logNavigation(null, 'smart', tabInfo.url, targetUrl, { task: taskStartForLog, decision: decision.action, reason: decision.reason });

        if (decision.action === 'switch') {
          // Switch to an already-open matching tab
          try {
            await chrome.tabs.update(decision.tabId, { active: true });
            targetTabId = decision.tabId;
            navigationMessage = `Switched to existing ${new URL(targetUrl).hostname} tab.`;
          } catch (switchErr) {
            // Tab may have been closed between discovery and switch - fall back to navigate
            automationLogger.debug('Tab switch failed, falling back to navigate', { error: switchErr.message });
            // Phase 243 plan 02 (BG-04): stamp lastAgentNavigationAt BEFORE
            // the chrome.tabs.update so the webNavigation.onCommitted
            // listener suppresses its agent-tab-user-navigation emission for
            // the resulting auto_bookmark / link transition (Pitfall 2 / 500ms).
            try { globalThis.fsbAgentRegistryInstance && globalThis.fsbAgentRegistryInstance.stampAgentNavigation(targetTabId); } catch (_e) {}
            await chrome.tabs.update(targetTabId, { url: targetUrl });
            navigationMessage = `Navigated from ${getPageTypeDescription(originalUrl)} to ${new URL(targetUrl).hostname}.`;
          }
        } else {
          // Navigate current (restricted) tab to target
          // Phase 243 plan 02 (BG-04): stamp before programmatic navigation
          // so the webNavigation listener suppresses the agent-driven commit.
          try { globalThis.fsbAgentRegistryInstance && globalThis.fsbAgentRegistryInstance.stampAgentNavigation(targetTabId); } catch (_e) {}
          await chrome.tabs.update(targetTabId, { url: targetUrl });
          navigationMessage = `Navigated from ${getPageTypeDescription(originalUrl)} to ${new URL(targetUrl).hostname}.`;
        }

        // Wait for tab to finish loading
        await new Promise((resolve) => {
          const navListener = (updatedTabId, changeInfo) => {
            if (updatedTabId === targetTabId && changeInfo.status === 'complete') {
              chrome.tabs.onUpdated.removeListener(navListener);
              resolve();
            }
          };
          chrome.tabs.onUpdated.addListener(navListener);
          setTimeout(() => { chrome.tabs.onUpdated.removeListener(navListener); resolve(); }, 10000);
        });

        // Refresh tabInfo after action
        try {
          tabInfo = await chrome.tabs.get(targetTabId);
        } catch (error) {
          throw new Error(`Tab became inaccessible after smart navigation to ${targetUrl}`);
        }
        navigationPerformed = true;
      } else {
        // Non-navigable restricted pages (settings, extensions, etc.)
        const chromeError = new Error(`Chrome security restrictions prevent extensions from accessing this type of page (${tabInfo.url}). Please navigate to a regular website to use automation.`);
        chromeError.isChromePage = true;
        throw chromeError;
      }
    } else {
      // Non-restricted URL: let the AI agent decide tab management.
      // The AI receives MULTI-TAB CONTEXT with all open tabs and has
      // listTabs/switchToTab/navigate tools to handle tab switching itself.
      // This avoids the hardcoded DOMAIN_KEYWORD_MAP which can't cover all sites.
      automationLogger.debug('Non-restricted URL, deferring tab decision to AI agent', {
        currentUrl: tabInfo.url,
        task: taskStartForLog
      });
    }

    // Read settings from storage before creating session
    const storedSettings = await getStorageWithTimeout(
      ['maxIterations', 'animatedActionHighlights'],
      3000,
      { maxIterations: 100, animatedActionHighlights: true }
    );
    const userMaxIterations = parseInt(storedSettings.maxIterations) || 100;
    // The autopilot runs one task per tab. A busy tab is refused here, before a
    // session exists and before the overlay or the page state of the running
    // task is touched.
    if (typeof FsbPiLoop === 'undefined' || !FsbPiLoop || typeof FsbPiLoop.run !== 'function') {
      throw new Error('The autopilot did not load. Reload FSB and try again.');
    }
    if (FsbPiLoop.tabBusy(activeSessions, targetTabId)) {
      throw new Error(FsbPiLoop.BUSY_TEXT);
    }

    // Browser-native sessions retain their current-window tab pool. A real
    // MCP agent receives only its registry-owned tabs so the autopilot loop
    // cannot switch into a user's or another agent's tab.
    let initialAllowedTabs = [];
    if (isScopedMcpRequest) {
      const reg = globalThis.fsbAgentRegistryInstance;
      const ownedTabIds = reg && typeof reg.getAgentTabs === 'function'
        ? (reg.getAgentTabs(requestAgentId) || [])
        : [];
      const ownedTabs = await Promise.all(ownedTabIds.filter(Number.isFinite).map(async (ownedTabId) => {
        try { return await chrome.tabs.get(ownedTabId); }
        catch (_error) { return null; }
      }));
      initialAllowedTabs = ownedTabs
        .filter(t => t && t.id && !isRestrictedURL(t.url))
        .map(t => t.id);
    } else {
      const allWindowTabs = await chrome.tabs.query({ currentWindow: true });
      initialAllowedTabs = allWindowTabs
        .filter(t => t.id && !isRestrictedURL(t.url))
        .map(t => t.id);
    }
    if (!initialAllowedTabs.includes(targetTabId)) {
      initialAllowedTabs.push(targetTabId);
    }

    // Create new session with enhanced tracking
    const sessionId = `session_${Date.now()}`;
    const sessionData = {
      task,
      tabId: targetTabId,
      originalTabId: targetTabId,  // Store original tab - automation is restricted to this tab
      status: 'running',
      startTime: Date.now(),
      maxIterations: userMaxIterations, // User-configured iteration limit
      actionHistory: [],        // Track all actions executed
      iterationCount: 0,        // Total iterations
      startUrl: tabInfo.url || null,   // Where a replay of it begins
      lastUrl: null,            // Last known URL
      allowedTabs: initialAllowedTabs,
      ...(requestAgentId ? { agentId: requestAgentId } : {}),
      animatedActionHighlights: storedSettings.animatedActionHighlights ?? true,
      // Session continuity fields
      conversationId: conversationId || null,
      commandCount: 1,
      commands: [task],
      ...(spoken ? { voice: spoken, engine: await fsbVoice.runsOn() } : {}),
      // Cost tracking fields
      totalCost: 0,
      totalInputTokens: 0,
      totalOutputTokens: 0
    };

    activeSessions.set(sessionId, sessionData);

    // Persist session to storage so stop button works after service worker restart
    persistSession(sessionId, sessionData);

    automationLogger.logSessionStart(sessionId, taskForLog, sessionData.tabId);
    automationLogger.info('Created new session', { sessionId, tabId: sessionData.tabId, activeSessions: activeSessions.size, conversationId: conversationId || null });

    // Content script injection is now handled by the automation loop
    // to prevent double injection and race conditions

    // Phase 240 D-08 (4th site): bindTab before success return.
    // Source-agnostic per Open Q3: fires on EVERY handleStartAutomation
    // success, whether from the bar on the page (legacy:headsup),
    // MCP dispatch (real agent_<uuid>), or autopilot fallback
    // (legacy:autopilot). agentId is sourced from request.agentId; fallback
    // to legacy:autopilot when caller did not thread one (covers run_task
    // pre-Phase-238 callers and the agent-loop fallback).
    let resolvedAgentId = (request && typeof request.agentId === 'string') ? request.agentId : null;
    if (!resolvedAgentId && globalThis.fsbAgentRegistryInstance &&
        typeof globalThis.fsbAgentRegistryInstance.getOrRegisterLegacyAgent === 'function') {
      try {
        const fallback = await globalThis.fsbAgentRegistryInstance.getOrRegisterLegacyAgent('autopilot');
        if (fallback && !fallback.error) {
          resolvedAgentId = fallback.agentId || null;
        }
      } catch (_fallbackErr) {
        // Fallback failure is non-fatal: dispatch gate (Plan 02) will reject
        // tool calls, but the session itself starts so the user is not
        // blocked.
      }
    }
    let bindResult = null;
    if (resolvedAgentId && globalThis.fsbAgentRegistryInstance &&
        typeof globalThis.fsbAgentRegistryInstance.bindTab === 'function' &&
        Number.isFinite(targetTabId)) {
      try {
        bindResult = await globalThis.fsbAgentRegistryInstance.bindTab(resolvedAgentId, targetTabId);
      } catch (_bindErr) {
        // Best-effort: bind failure does not block the success response so
        // legacy single-agent flows remain functional during the v0.9.60
        // multi-agent transition.
      }
    }

    // Keep the owning identity with the local session so subsequent page
    // actions can prove child-tab provenance and open_tab can bind its result
    // directly. Persist again because the first session snapshot is written
    // before the registry bind above.
    if (resolvedAgentId) {
      sessionData.agentId = resolvedAgentId;
      sessionData.ownershipToken = (bindResult && bindResult.ownershipToken) || null;
      persistSession(sessionId, sessionData);
    }

    sendResponse({
      success: true,
      sessionId,
      message: navigationMessage || 'Automation started',
      navigationPerformed: navigationPerformed,
      agentId: resolvedAgentId || undefined,
      ownershipToken: (bindResult && bindResult.ownershipToken) || undefined
    });

    // EASY WIN #10: Start keep-alive when automation begins
    startKeepAlive();

    // Wait for content script to be ready before starting automation
    // This prevents race conditions where automation starts before port connection is established
    automationLogger.debug('Waiting for content script readiness', { sessionId, tabId: targetTabId });

    const isReady = await waitForContentScriptReady(targetTabId, 5000);
    automationLogger.debug('Content script readiness check complete', { sessionId, tabId: targetTabId, isReady });

    // CRITICAL FIX: Check isReady and fail fast if content script is not available
    // Previously, isReady was captured but never checked, causing a 90-second death spiral
    // where the automation loop would start and waste time on health checks that inevitably fail
    if (!isReady) {
      // Force-inject content scripts before giving up
      automationLogger.debug('Content script not ready, force-injecting', { sessionId, tabId: targetTabId });
      try {
        await ensureContentScriptInjected(targetTabId, 3);
      } catch (injectErr) {
        automationLogger.warn('Force-injection failed', { sessionId, error: injectErr.message });
      }

      // Do one final health check after forced injection
      const finalHealthCheck = await checkContentScriptHealth(targetTabId);
      // A task that ended during the wait gets its last message from what ended it.
      if (!finalHealthCheck && !isSessionTerminating(sessionId)) {
        automationLogger.warn('Content script not ready after waiting and force-injection, aborting session', {
          sessionId,
          tabId: targetTabId
        });

        // Clean up the session
        const session = activeSessions.get(sessionId);
        if (session) {
          globalThis.FsbFailureClassifier?.missingContent();
          session.status = 'failed';
          const duration = Date.now() - session.startTime;
          automationLogger.logSessionEnd(sessionId, 'failed', 0, duration);
          automationLogger.saveSession(sessionId, session);
          cleanupSession(sessionId);
        }

        // Send actionable error to UI. The loop never runs: a message the user
        // sent for it goes back to the text box of the bar.
        const unread = FsbPiLoop.takeUnread(sessionId);
        fsbBroadcastAutomationLifecycle({
          action: 'automationError',
          sessionId: sessionId,
          error: 'Could not connect to the page. Please refresh the page and try again. If the problem persists, reload the extension from chrome://extensions.',
          task,
          ...(unread.length ? { unread } : {})
        }).catch((err) => {
          console.warn('[FSB] automationError sendMessage delivery failed', { sessionId, error: err && err.message });
        });

        return; // Exit early - do not start the automation loop
      }
    }

    // Send session status to content script for visual feedback, unless a stop
    // during the wait above has taken the pill away
    sendSessionStatus(targetTabId, {
      phase: 'analyzing',
      taskName: sessionData.task, // Use potentially rewritten task (multi-site: single-company)
      iteration: 0,
      maxIterations: sessionData.maxIterations || userMaxIterations,
      animatedHighlights: sessionData.animatedActionHighlights,
      progressPercent: 0,
      estimatedTimeRemaining: null,
      taskSummary: sessionData.taskSummary || null
    }, () => !isSessionTerminating(sessionId));

    // Reset DOM state in content script to prevent stale state comparison between sessions
    try {
      await chrome.tabs.sendMessage(targetTabId, { action: 'resetDOMState', sessionId });
      automationLogger.logDOMOperation(sessionId, 'reset', {}, { tabId: targetTabId });
    } catch (e) {
      automationLogger.debug('Could not reset DOM state', { sessionId, error: e.message });
    }

    // Start the autopilot loop. source tells it when an MCP run_task call is
    // waiting on the result.
    const loopOptions = {
      activeSessions,
      persistSession,
      sendSessionStatus,
      endSessionOverlays: (ended, reason) => endSessionOverlays(ended, reason, overlayTakenFrom(sessionId)),
      cleanupSession,
      startKeepAlive,
      executeCDPToolDirect: executeCDPToolDirect,
      handleDataTool: null,
      signInOnLoginPage: fsbAutopilotSignIn,
      signIns: fsbAutopilotSignIns,
      source: source || null
    };
    Promise.resolve(FsbPiLoop.run(sessionId, loopOptions)).catch((loopError) => {
      automationLogger.error('Autopilot loop rejected', { sessionId, error: loopError && loopError.message });
    });

  } catch (error) {
    automationLogger.error('Error starting automation', { error: error.message, isChromePage: error.isChromePage || false });
    sendResponse({
      success: false,
      error: error.message,
      isChromePage: error.isChromePage || false
    });
  }
}


// Handle automation stop
async function handleStopAutomation(request, sender, sendResponse) {
  const { sessionId } = request;

  automationLogger.info('Stop automation request received', { sessionId, activeSessions: Array.from(activeSessions.keys()) });

  // Check in-memory first
  let session = activeSessions.get(sessionId);

  // Fallback: Check storage if not in memory (service worker may have restarted)
  if (!session) {
    automationLogger.info('Session not in memory, checking storage...', { sessionId });
    try {
      const key = `session_${sessionId}`;
      const stored = await chrome.storage.session.get(key);
      if (stored[key] && stored[key].sessionId === sessionId) {
        session = activeSessions.get(sessionId) || {
          ...stored[key],
          isRestored: true,
          actionHistory: stored[key].actionHistory || []
        };
      }
    } catch (error) {
      automationLogger.warn('Failed to check storage for session', { sessionId, error: error.message });
    }
  }

  if (session) {
    automationLogger.debug('Found session to stop', { sessionId, status: session.status });

    if (session.isTerminating || (!session.isReplay && session.status !== 'running')) {
      sendResponse({ success: false, alreadyEnded: true, error: 'Already completed' });
      return;
    }
    if (!activeSessions.has(sessionId)) activeSessions.set(sessionId, session);

    if (session.isReplay === true) {
      session.isTerminating = true;
      session.status = 'replay_stopping';
      fsbReplayWakePlayback(session);
      if (session._replayExecutionPromise) {
        await Promise.race([
          session._replayExecutionPromise.catch(() => {}),
          new Promise((resolve) => setTimeout(resolve, 5000))
        ]);
      }
      if (!activeSessions.has(sessionId)) {
        sendResponse({ success: true, message: 'Replay already ended' });
        return;
      }
      await fsbReplayFinalize(session, 'replay_stopped', new Error('Replay stopped by the user'));
      sendResponse({ success: true, message: 'Replay stopped' });
      return;
    }

    session.status = 'stopped';
    // A run that began on words which were not meant for FSB leaves no trace.
    session.quiet = request.quiet === true;
    // The messages a pi run took but never read. After a stop the run sends no
    // terminal message of its own, so they go back with the one below. Taken
    // now: the status above already refuses any new message.
    const unread = (typeof FsbPiLoop !== 'undefined' && FsbPiLoop && typeof FsbPiLoop.takeUnread === 'function')
      ? FsbPiLoop.takeUnread(sessionId) : [];

    // Log and save session before cleanup
    const duration = Date.now() - session.startTime;
    automationLogger.logSessionEnd(sessionId, 'stopped', session.actionHistory.length, duration);
    if (!session.quiet) automationLogger.saveSession(sessionId, session);

    // Tell content script to clean up visual overlays (covers previousTabId if set)
    await endSessionOverlays(session, 'stopped');

    await cleanupSession(sessionId); // Await to ensure full cleanup before responding

    automationLogger.info('Session stopped and removed', { sessionId });

    // Phase 239 plan 01 -- emit lifecycle event so any in-flight run_task MCP
    // call resolves immediately on user stop (CONTEXT.md D-08 cleanup path 5;
    // RESEARCH.md Open Question 4: dispatch BEFORE sendResponse so the bridge
    // client subscription receives the bus event before stop_task's response
    // travels back to the MCP server).
    try {
      fsbBroadcastAutomationLifecycle({
        action: 'automationComplete',
        sessionId: sessionId,
        // QT-uof-2 (BROADCAST-tabId-THREAD)
        tabId: (session && typeof session.tabId === 'number') ? session.tabId : null,
        // QT-7bi-02 parity: thread the originating conversation, so the
        // answer never lands in the one now on screen.
        conversationId: (session && session.conversationId) || null,
        historySessionId: (session && session.historySessionId) || sessionId,
        outcome: 'stopped',
        reason: 'user_stopped',
        stopped: true,
        timestamp: Date.now(),
        ...(session.quiet ? { quiet: true } : {}),
        ...(unread.length ? { unread } : {})
      });
    } catch (busErr) {
      console.warn('[FSB] handleStopAutomation lifecycle dispatch failed', busErr && busErr.message);
      // never block sendResponse on bus failure
    }

    sendResponse({
      success: true,
      message: 'Automation stopped'
    });
  } else {
    automationLogger.warn('Session not found in memory or storage', { sessionId });

    // QT-uof-4 (C-FIX) -- tier-3 lookup: if the sessionId appears in
    // fsbSessionLogs, this session completed cleanly and was cleaned up
    // (likely between UI state and stop-click). Distinguish so the
    // page renders a friendly "Already completed" toast instead of
    // the misleading "Session not found" error. See
    // .planning/debug/cluster1-routing.md (Symptom C is a consequence of
    // D, but C-FIX is a cosmetic polish for the narrow race window).
    try {
      const stored = await chrome.storage.local.get(['fsbSessionLogs']);
      const sessionLogs = stored.fsbSessionLogs || {};
      if (sessionLogs[sessionId]) {
        automationLogger.info('Stop on already-completed session (race with natural completion)', { sessionId });
        sendResponse({
          success: false,
          alreadyEnded: true,
          error: 'Already completed'
        });
        return;
      }
    } catch (logsErr) {
      automationLogger.warn('fsbSessionLogs tier-3 lookup failed', { sessionId, error: logsErr.message });
      // fall through to default 'Session not found' response
    }

    sendResponse({
      success: false,
      error: 'Session not found'
    });
  }
}

/**
 * Test connection, from the control panel and the welcome screens: asks the
 * provider, model, key and address in the form for one short reply, over the
 * path every model call of a task takes (ai/agent-loop-pi.js ask). The provider
 * answered: the test passed. The log keeps no text the provider sent.
 */
async function handleTestConnection(request) {
  const form = request.config || {};
  const provider = String(request.provider || '');
  const model = String(form.model || '').trim();
  const facts = { phase: 'test-connection', provider, model };
  if (typeof FsbPiLoop === 'undefined') return { ok: false, error: 'The autopilot did not load. Reload FSB and try again.' };
  if (provider === 'lmstudio' && !model) return { ok: false, error: 'LM Studio model is required before testing the connection.' };
  const startedAt = Date.now();
  automationLogger.debug('Provider connection test starting', facts);
  const reply = await FsbPiLoop.ask({
    providerKey: provider, model, endpoint: form.baseUrl, apiKey: String(form.apiKey || '').trim(),
    text: 'Reply with the word OK.', firstWords: true,
    maxTokens: FsbLoopProvider.LIMITS.outputCap, ms: provider === 'lmstudio' ? 180000 : 60000
  });
  facts.elapsedMs = Date.now() - startedAt;
  if (reply.ok) {
    automationLogger.debug('Provider connection test completed', facts);
    return { ok: true };
  }
  automationLogger.error('Provider connection test failed', Object.assign(facts, {
    status: reply.status || null, errorKind: reply.timedOut ? 'timeout' : 'connection_test_failed'
  }));
  return { ok: false, error: reply.error };
}

// ==========================================
// Autopilot sign-in (the login hook)
// ==========================================

// Reads of the sign-in page before the model is asked: a page that changed
// before the fill is read again.
const FSB_SIGN_IN_PASSES = 3;
// Sign-ins on one page in one run. A form that empties its password box may be
// the second step, so FSB may fill there once more, but not before every turn:
// a wrong saved password would otherwise be typed again and again, until the
// site locked the account.
const FSB_SIGN_INS_PER_PAGE = 2;
// The fields that count: a wrong PIN or security answer locks an account as a
// wrong password does. A one-time code does not.
const FSB_SIGN_IN_SECRETS = ['password', 'pin', 'memorable', 'answer'];

// The tab's top-frame URL and whether it shows an empty password box, or null
// when the page cannot be read (a browser page, a tab that went away). Cheap
// enough to run before every model turn; the full read waits for the box.
// `password` says whether it shows any, a filled one too.
async function fsbLoginPageProbe(tabId) {
  try {
    const results = await chrome.scripting.executeScript({
      target: { tabId, frameIds: [0] },
      func: () => {
        const boxes = Array.from(document.querySelectorAll('input[type="password" i], input[id*="password" i]'))
          .filter((box) => box.getClientRects().length > 0);
        return { url: location.href, passwordBox: boxes.some((box) => !box.value), password: boxes.length > 0 };
      }
    });
    const page = results && results[0] && results[0].result;
    return page && typeof page.url === 'string' ? page : null;
  } catch (_error) {
    return null;
  }
}

/**
 * What a run's sign-ins on each page came to. fsbAutopilotSignIn, before a
 * model turn, and the model's own fill_credential (ai/tool-executor.js) share
 * it, so together they type a password, or another of FSB_SIGN_IN_SECRETS, on a
 * page FSB_SIGN_INS_PER_PAGE times at most, and neither asks the user again on
 * a page where they declined.
 * loginFor(url, passwordPage) is the login this run already used on that
 * origin: the next step of a sign-in takes the account the first one did. A
 * page that asks for the password a second time gets none, so with several
 * logins the user can pick another.
 */
function fsbAutopilotSignIns(session) {
  if (!session._loginHandledForUrl) session._loginHandledForUrl = [];
  if (!session._loginSignInsForUrl) session._loginSignInsForUrl = {};
  if (!session._loginDeclinedForUrl) session._loginDeclinedForUrl = [];
  if (!session._loginForOrigin) session._loginForOrigin = {};
  const originOf = (url) => { try { return new URL(url).origin; } catch (_error) { return ''; } };
  const typed = (url) => session._loginSignInsForUrl[url] || 0;
  const spent = (url) => typed(url) >= FSB_SIGN_INS_PER_PAGE;
  const loginFor = (url, passwordPage) => (passwordPage && typed(url) ? undefined : session._loginForOrigin[originOf(url)]);
  // Whether the page asks for any of those. A PIN or an answer often has a plain
  // box, so the page's fields say it, not their type. One that cannot say counts.
  async function asksForSecret() {
    const roles = await globalThis.fsbVaultFill.loginRolesInTab(session.tabId, sendVaultFillMessage);
    return !roles || roles.some((role) => FSB_SIGN_IN_SECRETS.includes(role));
  }
  function note(url, fill, secretTyped) {
    if (!url) return;
    if (fill && fill.success === true) {
      if (secretTyped) session._loginSignInsForUrl[url] = typed(url) + 1;
      if (fill.credentialId) session._loginForOrigin[originOf(url)] = fill.credentialId;
    } else if (fill && fill.errorCode === 'credential_not_provided') {
      session._loginDeclinedForUrl.push(url);
    }
  }
  // fill_credential's look at the page before it fills: why it may not, or the
  // login to go on with, and note() for what came of it.
  async function visit() {
    const page = await fsbLoginPageProbe(session.tabId);
    const url = page ? page.url : '';
    const passwordPage = !page || page.password !== false;
    let refusal = null;
    if (session._loginDeclinedForUrl.includes(url)) {
      refusal = { errorCode: 'credential_not_provided', error: 'FSB already asked the user on this page, and they did not sign in' };
    } else if (spent(url) && (passwordPage || await asksForSecret())) {
      refusal = { errorCode: 'sign_in_limit', error: 'FSB already filled a password, PIN or security answer on this page ' + FSB_SIGN_INS_PER_PAGE + ' times, and stops there so that the site does not lock the account' };
    }
    return {
      refusal,
      credentialId: loginFor(url, passwordPage),
      note: (fill) => {
        note(url, fill, !!fill && Array.isArray(fill.filled) && fill.filled.some((field) => FSB_SIGN_IN_SECRETS.includes(field)));
        // Declined here: the step before the next turn does not ask either.
        if (fill && fill.errorCode === 'credential_not_provided') session._loginHandledForUrl.push(url);
      }
    };
  }
  return { spent, loginFor, note, visit };
}

/**
 * Autopilot sign-in, before each model turn: the autopilot loop
 * (ai/loop-tools.js signIn) calls it as options.signInOnLoginPage. With Enable
 * Auto-Login on and an empty password box on the tab's page, FSB fills a login
 * from its vault, or its sheet on the page asks the user: for the vault PIN,
 * for one of several logins, or to type one (vault/vault-fill.js). A page is
 * asked about once; it is the model that presses the sign-in button.
 * options: signal, which ends an open question, and asking(open).
 * Resolves a note for the model when FSB filled the form, else ''. A note
 * never holds a secret.
 */
async function fsbAutopilotSignIn(sessionId, session, options) {
  if (!session || typeof session.tabId !== 'number') return '';
  let settings;
  try {
    settings = await config.getAll();
  } catch (_error) {
    return '';
  }
  const vaultFill = globalThis.fsbVaultFill;
  if (!settings || settings.enableLogin !== true || !vaultFill) return '';
  const live = () => activeSessions.get(sessionId) === session && !isSessionTerminating(sessionId);
  const signIns = fsbAutopilotSignIns(session);
  for (let pass = 0; pass < FSB_SIGN_IN_PASSES && live(); pass += 1) {
    const page = await fsbLoginPageProbe(session.tabId);
    if (!page || !page.passwordBox || session._loginHandledForUrl.includes(page.url) || signIns.spent(page.url)) {
      return '';
    }
    const fill = await vaultFill.fillLoginInTab(
      session.tabId,
      { itemId: signIns.loginFor(page.url, true), askUser: true, requireUnique: true, chooseSaved: true, vaultProtocol: AUTOPILOT_VAULT_PROTOCOL },
      sendVaultFillMessage,
      autopilotVaultHooks(session.tabId, Object.assign({}, options, { stillRunning: live }))
    );
    signIns.note(page.url, fill, true);   // the page showed a password box
    if (fill && fill.success === true) {
      if (!live()) return '';
      return 'FSB filled the sign-in form on ' + (fill.site || 'this site') + ' with a login from the user\'s vault, or one the user typed for FSB; '
        + 'the password is never shown to you. FSB did not press the sign-in button: click it once, then read the page again. '
        + 'If the sign-in form is still there after that, tell the user. '
        + 'Never ask for a password, PIN or one-time code in chat, and never type one.';
    }
    const code = fill && fill.errorCode;
    automationLogger.info('The sign-in form was not filled', { sessionId, errorCode: code, reason: fill && fill.reason });
    if (code !== 'page_changed') {
      session._loginHandledForUrl.push(page.url);
      return '';
    }
  }
  return '';
}

// Multi-tab management handler functions

/**
 * Handle opening a new tab
 * @param {Object} request - The request object containing url and active flag
 * @param {Object} sender - The message sender
 * @param {Function} sendResponse - Function to send response
 */
async function handleOpenNewTab(request, sender, sendResponse) {
  try {
    const { url, active } = request;
    automationLogger.debug('Opening new tab', { url, active });
    
    const { tab, bindResult } = await createMcpControlledTab({
      tool: 'open_tab', url: url || 'about:blank', active: active !== false,
      agentId: globalThis.fsbAgentRegistryInstance?.getOwner?.(sender.tab?.id)
    });
    if (bindResult?.success === false) { sendResponse(bindResult); return; }
    
    // If we need to inject content script into the new tab
    if (url && url !== 'about:blank') {
      // Wait a moment for the tab to load
      setTimeout(async () => {
        try {
          await chrome.scripting.executeScript({
            target: { tabId: tab.id },
            files: CONTENT_SCRIPT_FILES
          });
        } catch (error) {
          automationLogger.debug('Content script injection skipped for new tab', { tabId: tab.id, error: error.message });
        }
      }, 1000);
    }

    // Add newly opened tab to the session's allowed tabs
    const senderTabId = sender.tab?.id;
    if (senderTabId) {
      for (const [sid, sess] of activeSessions.entries()) {
        if (sess.tabId === senderTabId || (sess.allowedTabs || []).includes(senderTabId)) {
          addAllowedTab(sid, tab.id, 'openNewTab');
          break;
        }
      }
    }

    sendResponse({
      success: true,
      tabId: tab.id,
      url: tab.url,
      active: tab.active
    });

  } catch (error) {
    automationLogger.error('Error opening new tab', { error: error.message });
    sendResponse({
      success: false,
      error: error.message
    });
  }
}

/**
 * Handle switching to an existing tab
 * @param {Object} request - The request object containing tabId
 * @param {Object} sender - The message sender
 * @param {Function} sendResponse - Function to send response
 */
async function handleSwitchToTab(request, sender, sendResponse) {
  try {
    const { tabId } = request;
    automationLogger.debug('Switching to tab', { tabId });
    
    // Get current active tab first
    const [currentTab] = await chrome.tabs.query({ active: true, currentWindow: true });
    
    // Switch to the target tab
    await chrome.tabs.update(tabId, { active: true });
    
    // Also bring the window to front
    const tab = await chrome.tabs.get(tabId);
    await chrome.windows.update(tab.windowId, { focused: true });
    
    sendResponse({
      success: true,
      tabId: tabId,
      previousTab: currentTab ? currentTab.id : null
    });
    
  } catch (error) {
    automationLogger.error('Error switching to tab', { error: error.message });
    sendResponse({
      success: false,
      error: error.message
    });
  }
}

/**
 * Handle closing a tab
 * @param {Object} request - The request object containing tabId
 * @param {Object} sender - The message sender
 * @param {Function} sendResponse - Function to send response
 */
async function handleCloseTab(request, sender, sendResponse) {
  try {
    const { tabId } = request;
    automationLogger.debug('Closing tab', { tabId });

    // Remove any active sessions for this tab
    for (const [sessionId, session] of activeSessions) {
      if (session.tabId === tabId) {
        automationLogger.info('Stopping session for closing tab', { sessionId, tabId });
        session.status = 'stopped';
        cleanupSession(sessionId); // EASY WIN #10: Use cleanup helper
      }
    }

    await chrome.tabs.remove(tabId);

    sendResponse({
      success: true,
      tabId: tabId,
      closed: true
    });

  } catch (error) {
    automationLogger.error('Error closing tab', { error: error.message });
    sendResponse({
      success: false,
      error: error.message
    });
  }
}

importScripts('background/cdp-tools.js'); // in place: its statements keep their turn

/**
 * Handle listing all tabs
 * @param {Object} request - The request object containing currentWindowOnly flag
 * @param {Object} sender - The message sender
 * @param {Function} sendResponse - Function to send response
 */
async function handleListTabs(request, sender, sendResponse) {
  try {
    const { currentWindowOnly } = request;
    automationLogger.debug('Listing tabs', { currentWindowOnly });
    
    let queryOptions = {};
    if (currentWindowOnly !== false) {
      queryOptions.currentWindow = true;
    }
    
    const tabs = await chrome.tabs.query(queryOptions);
    const [currentTab] = await chrome.tabs.query({ active: true, currentWindow: true });
    
    // PRIVACY: Only return tab titles for context, not URLs or sensitive data
    // Find the requesting session to identify the session tab
    const requestingSession = Array.from(activeSessions.values()).find(session => 
      session.tabId === (sender.tab?.id || currentTab?.id)
    );
    
    const allowedTabs = requestingSession ? (requestingSession.allowedTabs || []) : [];

    const formattedTabs = tabs.map(tab => {
      const isAllowed = allowedTabs.includes(tab.id);
      let domain;
      if (tab.url) {
        try { domain = new URL(tab.url).hostname; } catch { /* skip */ }
      }
      return {
        id: tab.id,
        title: tab.title || 'Untitled Tab',
        isSessionTab: requestingSession && tab.id === requestingSession.originalTabId,
        isAllowedTab: isAllowed,
        isActive: tab.active,
        ...(domain ? { domain } : {}),
      };
    });

    sendResponse({
      success: true,
      tabs: formattedTabs,
      sessionTabId: requestingSession ? requestingSession.originalTabId : null,
      allowedTabs: allowedTabs,
      currentTab: currentTab ? currentTab.id : null,
      totalTabs: formattedTabs.length,
      message: 'Tabs listed. Session and allowed tabs can be controlled via switchToTab.'
    });
    
  } catch (error) {
    automationLogger.error('Error listing tabs', { error: error.message });
    sendResponse({
      success: false,
      error: error.message
    });
  }
}

/**
 * Handle getting current tab information
 * @param {Object} request - The request object
 * @param {Object} sender - The message sender
 * @param {Function} sendResponse - Function to send response
 */
async function handleGetCurrentTab(request, sender, sendResponse) {
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    
    if (tab) {
      sendResponse({
        success: true,
        tab: {
          id: tab.id,
          url: tab.url,
          title: tab.title,
          active: tab.active,
          windowId: tab.windowId,
          index: tab.index,
          status: tab.status,
          hasSession: Array.from(activeSessions.values()).some(session => session.tabId === tab.id)
        }
      });
    } else {
      sendResponse({
        success: false,
        error: 'No active tab found'
      });
    }
    
  } catch (error) {
    automationLogger.error('Error getting current tab', { error: error.message });
    sendResponse({
      success: false,
      error: error.message
    });
  }
}

/**
 * Handle waiting for a tab to load
 * @param {Object} request - The request object containing tabId and timeout
 * @param {Object} sender - The message sender
 * @param {Function} sendResponse - Function to send response
 */
async function handleWaitForTabLoad(request, sender, sendResponse) {
  try {
    const { tabId, timeout = 30000 } = request;
    automationLogger.logTiming(null, 'WAIT', 'tab_load_start', 0, { tabId, timeout });
    
    const startTime = Date.now();
    
    // Check if tab is already loaded
    let tab = await chrome.tabs.get(tabId);
    if (tab.status === 'complete') {
      sendResponse({
        success: true,
        tabId: tabId,
        loaded: true,
        url: tab.url,
        loadTime: 0
      });
      return;
    }
    
    // Set up listener for tab updates
    const loadPromise = new Promise((resolve, reject) => {
      const timeoutId = setTimeout(() => {
        chrome.tabs.onUpdated.removeListener(updateListener);
        reject(new Error('Tab load timeout'));
      }, timeout);
      
      const updateListener = (updatedTabId, changeInfo, updatedTab) => {
        if (updatedTabId === tabId && changeInfo.status === 'complete') {
          clearTimeout(timeoutId);
          chrome.tabs.onUpdated.removeListener(updateListener);
          resolve({
            url: updatedTab.url,
            loadTime: Date.now() - startTime
          });
        }
      };
      
      chrome.tabs.onUpdated.addListener(updateListener);
    });
    
    const result = await loadPromise;
    
    sendResponse({
      success: true,
      tabId: tabId,
      loaded: true,
      url: result.url,
      loadTime: result.loadTime
    });
    
  } catch (error) {
    automationLogger.error('Error waiting for tab load', { error: error.message });
    sendResponse({
      success: false,
      error: error.message
    });
  }
}

importScripts('background/keyboard-input.js'); // in place: its statements keep their turn

/**
 * Clean up keyboard emulator resources when tab is closed
 */
chrome.tabs.onRemoved.addListener(async (tabId, removeInfo) => {
  if (keyboardEmulator && keyboardEmulator.isAttachedTo(tabId)) {
    try {
      await keyboardEmulator.detachDebugger(tabId);
      automationLogger.debug('Cleaned up keyboard emulator for closed tab', { tabId });
    } catch (error) {
      automationLogger.debug('Failed to clean up keyboard emulator', { tabId, error: error.message });
    }
  }
});

// Phase 256 Plan 03 -- visual-session lifecycle cleanup on tab close.
// Deletes any mcpVisualSession:<tabId> storage entry and clears the
// matching mcpVisualDeath:<tabId> alarm to prevent stale state from
// accumulating in chrome.storage.session. Mirrors the existing tab-close
// cleanup pattern (lines 2526, 2584, 12826 -- multiple independent
// listeners per concern, all firing on the same tab-removed event).
chrome.tabs.onRemoved.addListener((tabId) => {
  if (typeof MCPVisualSessionLifecycleUtils === 'undefined') return;
  if (typeof MCPVisualSessionLifecycleUtils.handleVisualSessionLifecycleTabRemoved !== 'function') return;
  Promise.resolve(MCPVisualSessionLifecycleUtils.handleVisualSessionLifecycleTabRemoved(tabId))
    .catch((err) => {
      console.warn('[FSB MCP] handleVisualSessionLifecycleTabRemoved failed (non-blocking):', err && err.message);
    });
});

// Phase 14 Plan 03 (v0.11.0) -- trigger tab-close reap. Independent per-concern
// onRemoved listener (FSB already registers multiple) that scans the trigger
// registry for snapshots bound to the closed tab (target_tab_id) and reaps
// their entry + alarm. Guarded + non-blocking (Promise.resolve(...).catch) so a
// reap failure never disrupts sibling onRemoved concerns (D-07.3 / D-10c).
// Requirements satisfied: LIFE-05 (tab-close reap).
chrome.tabs.onRemoved.addListener((tabId) => {
  if (typeof FsbTriggerLifecycle === 'undefined') return;
  if (typeof FsbTriggerLifecycle.handleTriggerTabRemoved !== 'function') return;
  Promise.resolve(FsbTriggerLifecycle.handleTriggerTabRemoved(tabId))
    .catch((err) => {
      console.warn('[FSB TRG] handleTriggerTabRemoved failed (non-blocking):', err && err.message);
    });
});

/**
 * Clean up keyboard emulator when extension is suspended/unloaded
 */
chrome.runtime.onSuspend.addListener(async () => {
  if (keyboardEmulator) {
    automationLogger.logServiceWorker('suspend', { component: 'keyboard_emulator' });
    try {
      // Get all tabs and detach debugger from each
      const tabs = await chrome.tabs.query({});
      for (const tab of tabs) {
        try {
          await keyboardEmulator.detachDebugger(tab.id);
        } catch (error) {
          // Ignore individual cleanup errors during shutdown
        }
      }
    } catch (error) {
      automationLogger.debug('Error during keyboard emulator cleanup', { error: error.message });
    }
  }
});

// ---- Heads up: the autopilot's bar on the page ------------------------------
// utils/heads-up-controller.js keeps its state; this is its side of the worker.

// Runs one of the message handlers above, as an extension page would call it.
// Unlike fsbDispatchInternalMessage it sets no time limit: a start waits for
// the page, and the first task for a coding agent waits for its service.
function fsbHeadsUpDispatch(request) {
  return new Promise((resolve, reject) => {
    const keepOpen = fsbHandleRuntimeMessage(
      request,
      { id: chrome.runtime.id, url: chrome.runtime.getURL(FsbHeadsUp.PAGE), fsbInternal: 'heads-up' },
      resolve
    );
    // A handler that answered already has resolved this; one that never will must not hang the bar.
    if (keepOpen !== true) setTimeout(() => reject(new Error('No answer to ' + (request.action || request.type))), 0);
  });
}

// To the tab's top frame. False when the page has no content script and none
// could be put in, as on the Chrome Web Store.
async function fsbHeadsUpDeliver(tabId, message, { inject = false } = {}) {
  const safari = globalThis.FsbPlatform?.id === 'safari';
  let absent = false;
  const send = () => Promise.race([
    chrome.tabs.sendMessage(tabId, message, { frameId: 0 }),
    new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), 1000))
  ]).then((reply) => {
    absent = safari && reply === undefined;   // Safari answers with nothing where nobody listens
    return reply?.ok === true;
  }, (error) => {
    absent = /Receiving end does not exist/i.test(error?.message || '');
    return false;
  });
  if (await send()) return true;
  if (!inject) return false;
  if (!safari) {
    try { await ensureContentScriptInjected(tabId, 1, { absent }); } catch (_error) { return false; }
    return send();
  }
  // Where Chrome refuses a page that takes no scripts, Safari may leave the call
  // open. The user has clicked and waits, so every step here has its time, and
  // then the icon leads elsewhere.
  const within = (ms, work) => Promise.race([work, new Promise((resolve) => setTimeout(resolve, ms, null))]);
  const loading = (await chrome.tabs.get(tabId).catch(() => null))?.status === 'loading';
  if (!loading) {
    // A page that did not load keeps its website's address, and holds no website.
    const page = await within(1000, chrome.scripting.executeScript({ target: { tabId, frameIds: [0] }, func: () => location.protocol }).catch(() => null));
    if (!/^https?:$/.test(page?.[0]?.result || '')) return false;
  }
  const until = Date.now() + (loading ? 5000 : 2000);
  if (!await within(until - Date.now(), ensureContentScriptInjected(tabId, 1, { absent }).then(() => true, () => false))) return false;
  // Safari hears of a page's new listener a moment after the scripts are in.
  while (!await send()) {
    if (!absent || Date.now() > until) return false;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  return true;
}

async function fsbHeadsUpForeignOwner(tabId) {
  if (globalThis.fsbAgentRegistryReady) await globalThis.fsbAgentRegistryReady;
  const registry = globalThis.fsbAgentRegistryInstance;
  const owner = registry && typeof registry.getOwner === 'function' ? registry.getOwner(tabId) : null;
  const pill = await fsbOutsidePill(tabId);
  if (!pill && (!owner || owner.startsWith('legacy:'))) return null;
  let labels = null;
  try { labels = (await chrome.storage.session.get('fsbAgentClientLabels')).fsbAgentClientLabels; } catch (_error) { /* no name */ }
  return {
    agentId: owner || '',
    label: (labels && typeof labels[owner] === 'string' && labels[owner]) || pill?.label || '',
    working: pill?.working === true,
    delegationId: owner ? fsbDelegationOwning(tabId, owner) : null
  };
}

// The Control Panel, at one of its sections when one is named.
async function fsbHeadsUpOpenPanel(tab, section) {
  const panel = await globalThis.FsbPlatform.openControlPanel(tab);
  if (section && panel?.id) {
    await chrome.tabs.update(panel.id, { url: chrome.runtime.getURL('ui/control_panel.html') + '#' + section });
  }
  return panel;
}

// The homepage of the browser's default search engine, or ''. No API names the
// engine, but chrome.search always uses it, so a search started in the tab tells
// its address: from the navigation's own event, because the tab does not report
// it while its first page still loads. The text is one space (the API refuses
// none), so a request that gets out says nothing about the user.
function fsbSearchHome(tabId) {
  if (!chrome.search?.query) return Promise.resolve('');
  return new Promise((resolve) => {
    const done = (home) => {
      clearTimeout(timer);
      chrome.webNavigation.onBeforeNavigate.removeListener(onNavigate);
      resolve(home);
    };
    const onNavigate = (details) => {
      if (details.tabId === tabId && details.frameId === 0 && /^https?:/.test(details.url)) done(new URL(details.url).origin + '/');
    };
    const timer = setTimeout(done, 2000, '');
    chrome.webNavigation.onBeforeNavigate.addListener(onNavigate);
    chrome.search.query({ text: ' ', tabId }).catch(() => done(''));   // no engine is set
  });
}

const fsbHeadsUp = FsbHeadsUp.createHeadsUp({
  chrome,
  log: FsbConversationLog,
  tabStore: FsbTabConversations,
  canAsk: () => globalThis.FsbPlatform?.caps?.builtInAI !== false,
  held: () => globalThis.FsbPlatform?.held === true,
  policyReady: () => globalThis.FsbEnterpriseMode?.ready,
  dispatch: fsbHeadsUpDispatch,
  deliver: fsbHeadsUpDeliver,
  status: (tabId, data) => { sendSessionStatus(tabId, data).catch(() => {}); },
  missingKey: () => FsbLoopProvider.missingKey(),
  trialOver: () => FsbLoopProvider.trialOver(),
  // Only a website can hold the bar. Safari has addresses of its own for its Start
  // Page and its error pages, which no list here names.
  restricted: (url) => isRestrictedURL(url) || !/^https?:/i.test(url),
  sheetOpen: (tabId) => globalThis.fsbVaultFill?.sheetOpenOn(tabId) === true,
  openPanel: fsbHeadsUpOpenPanel,
  openTab: (url) => chrome.tabs.create({ url }),
  searchHome: chrome.search?.query ? fsbSearchHome : null,
  // Safari has no search API, so the user names the engine (Toolbar Icon card).
  chosenHome: globalThis.FsbPlatform?.id === 'safari' ? async () => globalThis.FsbPlatform.searchHome((await chrome.storage.local.get('fsbSearchEngine')).fsbSearchEngine) : null,
  restored: () => globalThis.fsbSessionsReady,
  liveSession: (tabId) => liveSessionIn(tabId),
  sessionInfo(sessionId) {
    const session = activeSessions.get(sessionId);
    return session ? { steps: (session.actionHistory || []).length } : null;
  },
  delegation(delegationId) {
    try { return globalThis.fsbDelegationControllerInstance.getSnapshot(delegationId); } catch (_error) { return null; }
  },
  foreignOwner: fsbHeadsUpForeignOwner,
  stopOutside: fsbStopOutsideAgent,
  describe: (tool, params) => FsbLoopContext.toolLabel(tool, params),
  replayLabel: fsbReplayActionLabel,
  voice: () => globalThis.fsbVoice,
  // Safari: the Mac's microphone is granted in System Settings (utils/native-mic.js).
  micSettings: globalThis.fsbNativeMic ? () => globalThis.fsbNativeMic.settings() : null,
  warn: (message, error) => automationLogger.warn(message, { error: error && error.message })
});
globalThis.fsbHeadsUp = fsbHeadsUp;
for (const name of ['automationComplete', 'automationError']) {
  globalThis.fsbAutomationLifecycleBus.addEventListener(name, (event) => {
    fsbHeadsUp.onLifecycle(event.detail).catch((error) => {
      automationLogger.warn('The page did not get the end of a run', { error: error && error.message });
    });
  });
}
globalThis.fsbAutomationLifecycleBus.addEventListener('replayDecisionRequired', (event) => {
  fsbHeadsUp.onReplayDecision(event.detail).catch(() => {});
});
chrome.tabs.onRemoved.addListener((tabId) => { fsbHeadsUp.onTabRemoved(tabId).catch(() => {}); });

// The tab an autopilot run works in comes forward, until the user goes to
// another tab (utils/run-attention.js). ai/loop-tools.js tells it of the run's
// moves; these two tell it what the user and the browser do.
const fsbRunAttention = FsbRunAttention.create({ chrome });
globalThis.fsbRunAttention = fsbRunAttention;
chrome.tabs.onActivated.addListener((activeInfo) => {
  try { fsbRunAttention.onActivated(activeInfo); } catch (_error) { /* never block other onActivated listeners */ }
  fsbHeadsUp.onActivated().catch(() => {});   // the tabs that glow, which cannot tell by themselves
});
chrome.tabs.onRemoved.addListener((tabId) => {
  try { fsbRunAttention.onRemoved(tabId); } catch (_error) { /* never block other onRemoved listeners */ }
});

// The toolbar icon opens the bar on the page. Where nothing can be drawn, it
// opens the search engine's homepage with the bar on it, or the Control Panel
// when the user chose that (fsbIconOpensSearch). Builds without the built-in
// autopilot always open the Control Panel.
chrome.action.onClicked.addListener((tab) => {
  armMcpBridge('action.onClicked');
  return fsbHeadsUp.onIcon(tab);
});

// Safari: the microphone's host in this worker (offscreen/voice-host.js,
// inWorker), which hears through FSB's Mac app (utils/native-mic.js). The
// worker has to stay loaded while it listens, so the watch over that is told
// (utils/worker-awake.js). The log gets which of FSB's two processes listened
// and how, never anything about the sound.
const fsbVoiceHere = globalThis.FsbVoiceHost?.inWorker && globalThis.fsbNativeMic && globalThis.FsbPortPair
  ? FsbVoiceHost.inWorker({
    status: () => globalThis.fsbNativeMic.status(),
    open: async (onFrame, onLost) => {
      let on = true;
      const off = () => {
        if (!on) return false;
        on = false;
        globalThis.fsbWorkerAwake?.release('mic');
        return true;
      };
      let mic = null;
      try {
        mic = await globalThis.fsbNativeMic.open(onFrame, (why) => {
          if (off()) automationLogger.warn('The microphone closed by itself', { reason: why });
          onLost(why);
        });
      } catch (error) {
        automationLogger.warn('The microphone did not open', { reason: error.reason || 'failed', permission: error.permission || 'unknown', host: error.host || '' });
        throw error;
      }
      if (on) globalThis.fsbWorkerAwake?.hold('mic');
      automationLogger.info('The microphone is open', { host: mic.host, processing: mic.processing });
      return {
        close: () => {
          if (off()) automationLogger.info('The microphone is closed', { skipped: mic.skipped() });
          mic.close();
        }
      };
    }
  })
  : null;

// Voice input: the mic in the bar's text box (utils/voice-session.js). A browser
// without an offscreen document hears through a host in this worker, if its
// build has one (Safari, above); else it has nowhere to listen and gets no mic.
const fsbVoice = FsbVoice.createVoice({
  chrome,
  bar: fsbHeadsUp,
  models: FsbVoiceModels,
  speech: FsbVoiceTranscribe,
  trial: FsbTrial,
  openKey: FsbProviderKeys.open,
  openHost: ensureLatticeOffscreen,
  ...(fsbVoiceHere ? {
    connectHost: () => {
      const [mine, theirs] = FsbPortPair.create(FsbVoice.PORT);
      fsbVoiceHere.link(theirs);
      return mine;
    },
    without: FsbVoiceModels.NATIVE_WITHOUT,
    micCards: { denied: 'mac_mic_off', unsupported: 'mac_app_silent', failed: 'mac_mic_failed' }
  } : {}),
  ask: (want) => FsbPiLoop.ask(want),
  count: (provider, model, used) => initializeAnalytics().trackUsage(
    model, used.input, used.output, true, 'automation', provider, FsbLoopProvider.costOf({ providerKey: provider, model }, used)
  ),
  canAsk: () => globalThis.FsbPlatform?.caps?.builtInAI !== false && globalThis.FsbPlatform?.caps?.voiceInput !== false
    && (!!chrome.offscreen || !!fsbVoiceHere),
  languages: () => [globalThis.fsbUiLocale?.current?.()].concat(self.navigator?.languages || []).filter(Boolean),
  log: (message, data) => automationLogger.info(message, data),
  warn: (message, error) => automationLogger.warn(message, { error: error && error.message })
});
globalThis.fsbVoice = fsbVoice;
chrome.tabs.onRemoved.addListener((tabId) => { fsbVoice.onTabRemoved(tabId).catch(() => {}); });
chrome.storage.onChanged.addListener((changes, area) => {
  fsbVoice.onSettings(changes, area).then((changed) => (changed ? fsbHeadsUp.refreshFields() : null)).catch(() => {});
});
chrome.runtime.onMessage.addListener((message, sender) => {
  if (message?.type === FsbVoice.GRANTED) fsbVoice.onGranted(sender).catch(() => {});
});

// Enterprise mode has turned the autopilot off: the microphone closes, the ask
// boxes go, and its tasks end as the user's Stop would end them. Outside agents
// and replays go on. Also asked when the worker starts, for what was going when
// the policy came.
async function fsbEndAutopilotWork() {
  const steps = [
    () => fsbVoice.autopilotOff(),
    () => fsbHeadsUp.autopilotOff(),
    async () => {
      await globalThis.fsbSessionsReady;
      await Promise.allSettled(Array.from(activeSessions.values())
        .filter((session) => session.isReplay !== true)
        .map((session) => handleStopAutomation({ sessionId: session.sessionId }, {}, () => {})));
    },
    () => fsbStopHeldDelegations()
  ];
  for (const step of steps) {
    try { await step(); } catch (error) {
      automationLogger.warn('Enterprise mode could not end all of the autopilot\'s work', { error: error && error.message });
    }
  }
}
globalThis.FsbEnterpriseMode?.subscribe((state, previous) => {
  if (state.enabled && !previous?.enabled && globalThis.FsbPlatform?.held) fsbEndAutopilotWork();
});

// Quick 260728-k2v: bring up the toolbar icon on every worker wake. The module
// re-derives its own frame from persisted intent; the probe tells it whether a
// session is still live so a stale animating record cannot resurrect a loop.
try {
  if (globalThis.fsbActionIcon) {
    Promise.resolve(globalThis.fsbActionIcon.init({
      hasLiveSession: () => activeSessions.size > 0
    })).catch(() => {});
  }
} catch (_e) { /* icon is presentation-only */ }

// The on-page status pill plays the toolbar icon's motion from the same clock.
// Each change of a tab's form or start time is pushed to that tab's top frame;
// a tab with no content script simply refuses the message.
const fsbPillMotionSent = new Map();
try {
  if (globalThis.fsbActionIcon && typeof globalThis.fsbActionIcon.onMotionChange === 'function') {
    globalThis.fsbActionIcon.onMotionChange((tabId, motion) => {
      if (!Number.isFinite(tabId)) return;
      const signature = motion ? motion.form + '@' + motion.startedAt : '';
      if (fsbPillMotionSent.get(tabId) === signature) return;
      if (signature) fsbPillMotionSent.set(tabId, signature); else fsbPillMotionSent.delete(tabId);
      Promise.resolve(chrome.tabs.sendMessage(tabId, { action: 'actionIconMotion', motion: motion || null }, { frameId: 0 }))
        .catch(() => { /* no content script on this tab */ });
    });
  }
} catch (_e) { /* the pill is presentation-only */ }

// --- chrome.alarms.onAlarm Listener (MCP recorder, visual sessions, triggers, telemetry, icon, MCP reconnect) ---
chrome.alarms.onAlarm.addListener(async (alarm) => {
  // MCP replay recorder idle + retention alarms. The recorder owns the
  // fsbMcpSession: namespace so open sessions survive service-worker
  // eviction and daily MCP-only pruning has one durable wake-up path.
  if (globalThis.fsbMcpSessionRecorder
      && alarm
      && typeof alarm.name === 'string'
      && (alarm.name.startsWith(globalThis.fsbMcpSessionRecorder.FSB_MCP_SESSION_ALARM_PREFIX)
        || (globalThis.FsbMcpLatticeJournal
          && (alarm.name.startsWith(globalThis.FsbMcpLatticeJournal.IDLE_ALARM_PREFIX)
            || alarm.name === globalThis.FsbMcpLatticeJournal.RETENTION_ALARM)))) {
    try {
      await globalThis.fsbMcpSessionRecorder.handleAlarm(alarm);
    } catch (err) {
      console.warn('[FSB MCP] session recorder alarm failed (non-blocking):', err && err.message);
    }
    return;
  }

  // Phase 256 Plan 03 -- visual-session sliding-window death-timer alarm.
  // Alarm names of the form 'mcpVisualDeath:<tabId>' route to the lifecycle
  // helper which deletes the storage entry and sends the v0.9.36 clear
  // payload to the tab's content script. Survives MV3 SW eviction because
  // chrome.alarms persists across SW lifetime.
  // Requirements satisfied: TIMEOUT-03 (auto-clear) + TIMEOUT-04 (SW-eviction restore).
  if (typeof MCPVisualSessionLifecycleUtils !== 'undefined'
      && alarm
      && typeof alarm.name === 'string'
      && alarm.name.startsWith(MCPVisualSessionLifecycleUtils.MCP_VISUAL_LIFECYCLE_ALARM_PREFIX)) {
    try {
      await MCPVisualSessionLifecycleUtils.handleVisualSessionLifecycleAlarm(alarm);
    } catch (err) {
      console.warn('[FSB MCP] handleVisualSessionLifecycleAlarm failed (non-blocking):', err && err.message);
    }
    return;
  }

  // Phase 14 Plan 03 (v0.11.0) -- trigger alarm tick. Alarm names of the form
  // 'fsbTrigger:<triggerId>' route to the lifecycle helper which re-reads the
  // snapshot from chrome.storage.session (storage-is-truth) and decides against
  // persisted state. Additive branch with an early return so the fan-out stops
  // at the matched concern (mirrors the visual branch above); never throws out
  // of the listener (try/catch + non-blocking warn).
  // Requirements satisfied: SURV-01 (alarm-wake routing to handleTriggerAlarm).
  if (typeof FsbTriggerLifecycle !== 'undefined'
      && alarm
      && typeof alarm.name === 'string'
      && alarm.name.startsWith(FsbTriggerLifecycle.TRIGGER_ALARM_PREFIX)) {
    try {
      const refreshPoll = await fsbTriggerHandleRefreshPollAlarm(alarm);
      if (refreshPoll && refreshPoll.handled) return;
      const handleResult = await FsbTriggerLifecycle.handleTriggerAlarm(alarm);
      // A live-observe trigger reaped at its TTL deadline must stop the in-page
      // observer + overlay. handleTriggerAlarm deletes the snapshot but cannot
      // message the tab, so mirror the fire-path cleanup here (the MCP timeout
      // path already does this via fsbTriggerMarkTimedOutForMcp).
      if (handleResult && handleResult.action === 'reaped_ttl'
          && fsbTriggerIsLiveObserveSnapshot(handleResult.snapshot)) {
        await fsbTriggerClearObserveWatchdog(handleResult.trigger_id);
        await fsbTriggerStopObserveForSnapshot(handleResult.snapshot);
      }
    } catch (err) {
      console.warn('[FSB TRG] handleTriggerAlarm failed (non-blocking):', err && err.message);
    }
    return;
  }

  if (alarm
      && typeof alarm.name === 'string'
      && alarm.name.startsWith(FSB_TRIGGER_OBSERVE_WATCHDOG_PREFIX)) {
    try {
      await fsbTriggerHandleObserveWatchdog(alarm);
    } catch (err) {
      console.warn('[FSB TRG] live-observe watchdog failed (non-blocking):', err && err.message);
    }
    return;
  }

  // Phase 272 / BEAT-01..02: telemetry beat alarm. The 5-minute alarm
  // survives MV3 SW eviction because it lives in chrome.alarms (not SW
  // memory). When it fires, schedule the collector flush with 0-30s
  // jitter to desynchronize installs (avoids synchronized spikes against
  // https://full-selfbrowsing.com/api/telemetry/events). Defensive
  // try/catch wraps the flush -- a telemetry crash must NEVER kill the
  // alarm dispatcher (threat T-272-04).
  if (alarm && alarm.name === 'fsb-telemetry-beat') {
    const diagnostics = globalThis.fsbFailureDiagnostics?.flush();
    setTimeout(function () {
      try {
        if (globalThis.fsbTelemetryCollector && typeof globalThis.fsbTelemetryCollector.flush === 'function') {
          globalThis.fsbTelemetryCollector.flush();
        }
      } catch (_e) { /* swallow per defence in depth */ }
    }, Math.floor(Math.random() * 30000));
    return diagnostics;
  }

  // Quick 260728-k2v: toolbar icon watchdog. A worker killed mid-cycle leaves
  // the icon frozen on its last frame, so this beat re-derives the intended
  // frame and revives the loop when one is owed. The icon module owns the
  // alarm's lifecycle -- it arms on animation start and clears on stop, so this
  // only fires while a loop is actually outstanding. Nothing registers it here.
  if (alarm && alarm.name === 'fsb-action-icon-watchdog') {
    try {
      if (globalThis.fsbActionIcon) {
        await globalThis.fsbActionIcon.repair();
      }
    } catch (_e) { /* icon is presentation-only */ }
    return;
  }

  const isMcpReconnectAlarm =
    typeof MCP_RECONNECT_ALARM !== 'undefined' &&
    alarm.name === MCP_RECONNECT_ALARM;

  if (isMcpReconnectAlarm) {
    armMcpBridge('alarm:' + MCP_RECONNECT_ALARM);
    return;
  }
});

// Chrome allows one offscreen document per profile. Startup and a poster
// request can arrive together, including while the document is still loading.
let openingOffscreen;
async function ensureLatticeOffscreen() {
  if (openingOffscreen) return openingOffscreen;
  openingOffscreen = (async () => {
    if (!chrome.offscreen) return;
    const has = chrome.offscreen.hasDocument ? await chrome.offscreen.hasDocument()
      : (await chrome.runtime.getContexts({ contextTypes: ['OFFSCREEN_DOCUMENT'] })).length > 0;
    if (has) return;
    await chrome.offscreen.createDocument({
      url: 'offscreen/lattice-host.html',
      reasons: ['WORKERS', 'BLOBS', 'USER_MEDIA'],
      justification: 'Makes the autopilot\'s model calls, signs session replays, creates local poster image blobs from saved recording frames, and listens to the microphone while the user has voice input on.'
    });
  })().catch(err => {
    console.error('[FSB Lattice] offscreen createDocument failed:', err.message);
  }).finally(() => { openingOffscreen = null; });
  return openingOffscreen;
}
globalThis.ensureLatticeOffscreen = ensureLatticeOffscreen;

async function prepareRecordingPoster(recordingId) {
  // Safari has no offscreen document, so its pages draw their own posters
  // (ui/recording-preview.js) and this answers false.
  if (!chrome.offscreen) return false;
  await ensureLatticeOffscreen();
  return chrome.runtime.sendMessage({ target: 'recording-poster-offscreen', recordingId });
}

// Background agents were removed in v0.9.45rc1. Every extension update
// deletes what they left behind: saved definitions, the server sync queue,
// the retired control-panel notice flag, and any scheduled fsb_agent_* alarms.
const RETIRED_AGENT_STORAGE_KEYS = ['bgAgents', 'fsb_sync_queue', 'fsb_sunset_notice_dismissed'];
const RETIRED_AGENT_ALARM_PREFIX = 'fsb_agent_';

async function clearRetiredBackgroundAgentData() {
  try {
    await chrome.storage.local.remove(RETIRED_AGENT_STORAGE_KEYS);
    const alarms = await chrome.alarms.getAll();
    await Promise.all(alarms
      .filter((alarm) => alarm.name.startsWith(RETIRED_AGENT_ALARM_PREFIX))
      .map((alarm) => chrome.alarms.clear(alarm.name)));
  } catch (error) {
    console.warn('[FSB BG] Retired background agent cleanup failed:', error && error.message);
  }
}

// v0.9.95 was the last version with the Live Dashboard, its relay and remote
// control. Every extension update deletes what they left behind: the relay
// server address, the paired hash key, the sync toggle, the toolbar icon's
// relay-seen flag, and the periodic live-preview watchdog alarm.
const RETIRED_DASHBOARD_STORAGE_KEYS = ['serverHashKey', 'serverUrl', 'serverSyncEnabled', 'fsbActionIconRelaySeen'];

async function clearRetiredDashboardData() {
  // Separate steps, so a failed storage write still clears the alarm.
  try {
    await chrome.storage.local.remove(RETIRED_DASHBOARD_STORAGE_KEYS);
  } catch (error) {
    console.warn('[FSB BG] Retired dashboard storage cleanup failed:', error && error.message);
  }
  try {
    await chrome.alarms.clear('fsb-domstream-watchdog');
  } catch (error) {
    console.warn('[FSB BG] Retired dashboard alarm cleanup failed:', error && error.message);
  }
}

// FSB's earlier password-manager sign-in was never released; the builds that had it
// left three chrome.storage.local keys behind: the Vault page's signed-in
// flag, the account name it filled in, and a pending disconnect. That
// Vault page is gone, so they are removed on every install or update.
const RETIRED_SIGN_IN_STORAGE_KEYS = ['fsbOnePasswordLoggedIn', 'fsbOnePasswordAccountName', 'fsbOnePasswordDisconnectPending'];

async function clearRetiredSignInKeys() {
  try {
    await chrome.storage.local.remove(RETIRED_SIGN_IN_STORAGE_KEYS);
  } catch (error) {
    console.warn('[FSB BG] Retired sign-in storage cleanup failed:', error && error.message);
  }
}

// The site crawler (Reconnaissance), its research results, saved site maps and
// their AI refinement were removed in v0.9.99. Their storage keys and the
// memories they wrote (site maps and the cross-site pattern summary built from
// them) are cleared on install and update.
const RETIRED_SITE_MAP_STORAGE_KEYS = ['fsbResearchData', 'fsbResearchIndex', 'autoRefineSiteMaps'];
const RETIRED_SITE_MAP_MEMORY_CATEGORIES = ['site_map', 'cross_site_pattern'];

async function clearRetiredSiteMapData() {
  try {
    await chrome.storage.local.remove(RETIRED_SITE_MAP_STORAGE_KEYS);
    if (typeof memoryStorage === 'undefined') return;
    const retiredIds = (await memoryStorage.getAll())
      .filter((memory) => RETIRED_SITE_MAP_MEMORY_CATEGORIES.includes(memory && memory.typeData && memory.typeData.category))
      .map((memory) => memory.id);
    for (const id of retiredIds) await memoryStorage.delete(id);
  } catch (error) {
    console.warn('[FSB BG] Retired site map cleanup failed:', error && error.message);
  }
}

// The older agent loop was removed when the pi engine became the only one. The
// two hidden settings that chose the loop and its driver, the four settings only
// that loop read and the page snapshots it
// kept with each session are deleted on install and update.
const RETIRED_LOOP_STORAGE_KEYS = [
  'fsbLoopEngine', 'fsbLoopDriver',
  'domOptimization', 'maxDOMElements', 'prioritizeViewport', 'autoAnalyzeMemories',
  'fsbDOMSnapshots'
];

async function clearRetiredLoopSettings() {
  try {
    await chrome.storage.local.remove(RETIRED_LOOP_STORAGE_KEYS);
  } catch (error) {
    console.warn('[FSB BG] Retired loop setting cleanup failed:', error && error.message);
  }
}

// The optional 2Captcha solver was removed in v0.9.99: autopilot no longer
// sends CAPTCHAs to 2captcha.com, and FSB hands them to the user instead. A
// saved 2Captcha API key and the solver switch are deleted on install and
// update.
const RETIRED_CAPTCHA_STORAGE_KEYS = ['captchaSolverEnabled', 'captchaApiKey'];

async function clearRetiredCaptchaSettings() {
  try {
    await chrome.storage.local.remove(RETIRED_CAPTCHA_STORAGE_KEYS);
  } catch (error) {
    console.warn('[FSB BG] Retired CAPTCHA solver cleanup failed:', error && error.message);
  }
}

// Voice input was on by default until 2026-12-04, and every Control Panel save
// wrote that default, so a saved true does not show that anyone chose it. Each
// install resets it to off once; a later true is the user's own choice.
const VOICE_INPUT_DEFAULT_OFF_MARKER = 'voiceInputDefaultOffApplied';

async function applyVoiceInputDefaultOff() {
  try {
    const stored = await chrome.storage.local.get(VOICE_INPUT_DEFAULT_OFF_MARKER);
    if (stored && stored[VOICE_INPUT_DEFAULT_OFF_MARKER] === true) return;
    await chrome.storage.local.set({ voiceInputEnabled: false, [VOICE_INPUT_DEFAULT_OFF_MARKER]: true });
  } catch (error) {
    console.warn('[FSB BG] Voice input default reset failed:', error && error.message);
  }
}

// The status pill started at the top right until 1.0.0. The owner moved it to
// the bottom center for everyone, so each install drops a saved position once;
// a position chosen after that is kept. New installs get the marker too, so a
// later update leaves their choice alone.
const PILL_POSITION_RESET_MARKER = 'pillPositionBottomCenterApplied';

async function applyPillPositionReset() {
  try {
    const stored = await chrome.storage.local.get(PILL_POSITION_RESET_MARKER);
    if (stored && stored[PILL_POSITION_RESET_MARKER] === true) return;
    await chrome.storage.local.set({ fsbPillPosition: 'bottom-center', [PILL_POSITION_RESET_MARKER]: true });
  } catch (error) {
    console.warn('[FSB BG] Pill position reset failed:', error && error.message);
  }
}

// The mic used the browser's speech recognition by default until FSB could turn
// speech into words itself (the free trial, utils/fsb-trial.js), and every
// Control Panel save wrote that default, so a saved 'browser' does not show
// that anyone chose it. Each install switches it to 'fsb' once; FSB shows where
// recordings go before the first one, and a later 'browser' is the user's own
// choice. Whisper, which runs on the user's own key, is kept.
const FSB_TRANSCRIPTION_DEFAULT_MARKER = 'fsbTranscriptionDefaultApplied';

async function applyFsbTranscriptionDefault() {
  try {
    const stored = await chrome.storage.local.get([FSB_TRANSCRIPTION_DEFAULT_MARKER, 'sttProvider']);
    if (stored && stored[FSB_TRANSCRIPTION_DEFAULT_MARKER] === true) return;
    const update = { [FSB_TRANSCRIPTION_DEFAULT_MARKER]: true };
    if (!stored || stored.sttProvider !== 'whisper') update.sttProvider = 'fsb';
    await chrome.storage.local.set(update);
  } catch (error) {
    console.warn('[FSB BG] Voice transcription default failed:', error && error.message);
  }
}

// The free trial became the default provider in 1.1.0 (utils/fsb-trial.js): a
// new install runs its first task without a key. An install from before that
// never saved a key, a local server or a coding agent could not run a task at
// all, so it is switched to the trial once. One that has any of those keeps
// what it had: where it ran on the old built-in default without ever saving a
// provider, that default (xAI) is written down, so the new one cannot move it.
// The trial can be picked from the provider list at any time.
const FSB_TRIAL_DEFAULT_MARKER = 'fsbTrialDefaultApplied';
const FSB_TRIAL_OWN_KEYS = ['apiKey', 'geminiApiKey', 'openaiApiKey', 'anthropicApiKey', 'openrouterApiKey', 'customApiKey'];

async function applyFsbTrialDefault() {
  try {
    const stored = (await chrome.storage.local.get([
      FSB_TRIAL_DEFAULT_MARKER, 'providerKind', 'modelProvider', 'modelName', 'customEndpoint', ...FSB_TRIAL_OWN_KEYS
    ])) || {};
    if (stored[FSB_TRIAL_DEFAULT_MARKER] === true) return;
    const text = (key) => (typeof stored[key] === 'string' ? stored[key].trim() : '');
    const provider = text('modelProvider');
    const own = FSB_TRIAL_OWN_KEYS.some((key) => text(key) !== '')
      || text('customEndpoint') !== ''
      || provider === 'lmstudio' || provider === 'custom'
      || stored.providerKind === 'agent';
    const update = { [FSB_TRIAL_DEFAULT_MARKER]: true };
    if (!own) {
      update.modelProvider = FsbTrial.PROVIDER;
      update.modelName = FsbTrial.CONTRACT.CHAT_MODEL;
    } else {
      if (provider === '') update.modelProvider = 'xai';
      // A provider saved without a model ran on the built-in one, which is the trial's now.
      const fallback = Config.DEFAULT_MODELS[provider || 'xai'];
      if (text('modelName') === '' && typeof fallback === 'string' && fallback !== '') update.modelName = fallback;
    }
    await chrome.storage.local.set(update);
    if (!own) await FsbTrial.ensureId(chrome.storage.local);
  } catch (error) {
    console.warn('[FSB BG] Free trial default failed:', error && error.message);
  }
}

// Automatic became the default when Heads up got its mic: a saved OpenRouter or
// OpenAI key does the work, and the free trial does it without one. Every
// Control Panel save wrote the old default, so a saved 'fsb' does not show that
// anyone chose it. Each install switches it once; a 'browser' or 'whisper' was
// chosen, and a later 'fsb' is too. A card says where the audio goes before an
// engine's first use, whichever it is.
const VOICE_AUTO_DEFAULT_MARKER = 'voiceAutoDefaultApplied';

async function applyVoiceAutoDefault() {
  try {
    const stored = await chrome.storage.local.get([VOICE_AUTO_DEFAULT_MARKER, 'sttProvider']);
    if (stored && stored[VOICE_AUTO_DEFAULT_MARKER] === true) return;
    const update = { [VOICE_AUTO_DEFAULT_MARKER]: true };
    if (!['browser', 'whisper'].includes(stored && stored.sttProvider)) update.sttProvider = 'auto';
    await chrome.storage.local.set(update);
  } catch (error) {
    console.warn('[FSB BG] Automatic transcription default failed:', error && error.message);
  }
}

// Provider keys are encrypted where they are saved since 1.1.0
// (utils/provider-keys.js). An update encrypts the ones an earlier version
// saved as readable text. Each browser start looks again, in case that did not
// finish; nothing is left to do once it did.
async function encryptSavedProviderKeys() {
  try {
    const count = await FsbProviderKeys.convert();
    if (count) automationLogger.info('Saved provider keys were encrypted', { count });
  } catch (error) {
    console.warn('[FSB BG] Saved provider keys could not be encrypted:', error && error.message);
  }
}

async function seedUsageTelemetryIdentity() {
  await globalThis.FsbEnterpriseMode.ready;
  if (globalThis.FsbEnterpriseMode.current?.values.fsbTelemetryOptOut !== false) return;
  try {
    await globalThis.fsbInstallIdentity.getOrCreateInstallUuid();
  } catch (error) {
    console.error('[FSB Telemetry] Install UUID seed failed:', error.message);
  }
}

chrome.runtime.onInstalled.addListener(async (details) => {
  automationLogger.logInit('extension', 'installed', { version: chrome.runtime.getManifest().version });

  // Initialize analytics
  initializeAnalytics();

  // Phase 6 Plan 06-02 (FINT-07): open offscreen Lattice host idempotently.
  // Fire-and-forget; the helper's try/catch handles all errors.
  ensureLatticeOffscreen();

  void seedUsageTelemetryIdentity();
  void globalThis.fsbTelemetryCollector?.scheduleInstallAnnouncement();

  // Phase 272 / BEAT-02: register the 5-minute telemetry beat alarm.
  // Idempotent -- chrome.alarms.create with the same name replaces, so this
  // is safe to call from BOTH onInstalled and onStartup. The alarm lives in
  // the Chrome alarms registry, not SW memory, so it survives MV3 eviction.
  try {
    chrome.alarms.create('fsb-telemetry-beat', { periodInMinutes: 5 });
  } catch (e) {
    console.error('[FSB Telemetry] alarm create failed:', e && e.message);
  }

  // Load debug mode setting
  await loadDebugMode();

  if (details && details.reason === 'update') {
    await clearRetiredBackgroundAgentData();
    await clearRetiredDashboardData();
  }
  await clearRetiredSignInKeys();
  await clearRetiredSiteMapData();
  await applyVoiceInputDefaultOff();
  await applyFsbTranscriptionDefault();
  await applyVoiceAutoDefault();
  await applyFsbTrialDefault();
  await encryptSavedProviderKeys();
  await clearRetiredCaptchaSettings();
  await clearRetiredLoopSettings();
  await applyPillPositionReset();

  // Connect to local MCP bridge (auto-reconnects if server not running yet)
  armMcpBridge('runtime.onInstalled');
});

// Initialize analytics and restore sessions on startup
chrome.runtime.onStartup.addListener(async () => {
  automationLogger.logServiceWorker('startup', {});
  initializeAnalytics();
  // Phase 6 Plan 06-02 (FINT-07): re-open offscreen Lattice host idempotently on SW wake.
  ensureLatticeOffscreen();
  void seedUsageTelemetryIdentity();
  // Phase 272 / BEAT-02: idempotent alarm registration on every SW wake.
  // chrome.alarms.create with the same name replaces -- safe to call again.
  // This is the SW-eviction recovery path: if Chrome evicted the SW and the
  // alarm registry somehow lost the entry, onStartup re-arms it.
  try {
    chrome.alarms.create('fsb-telemetry-beat', { periodInMinutes: 5 });
  } catch (e) {
    console.error('[FSB Telemetry] alarm create failed:', e && e.message);
  }
  // Load debug mode setting
  await loadDebugMode();
  await encryptSavedProviderKeys();
  // Restore sessions from storage so stop button works after service worker restart
  await restoreSessionsFromStorage();

  // Connect to local MCP bridge (auto-reconnects if server not running yet)
  armMcpBridge('runtime.onStartup');
});

// FSB's scripts on web pages cannot watch the storage themselves.
chrome.storage.onChanged.addListener((changes, area) => {
  FsbPageSettingsHost.onStorageChanged(changes, area).catch(() => {});
});

// Listen for debug mode changes so toggling takes effect immediately
chrome.storage.onChanged.addListener((changes, namespace) => {
  if (namespace === 'local' && changes.debugMode) {
    fsbDebugMode = changes.debugMode.newValue === true;
    console.log('[FSB] Debug mode ' + (fsbDebugMode ? 'enabled' : 'disabled'));
  }

  // React to the options-page trigger cap immediately (the cached cap in
  // trigger-manager.js otherwise only refreshes on SW wake). setCap clamps and
  // re-writes the same value, which Chrome does not re-fire onChanged for.
  if (namespace === 'local' && changes.fsbTriggerCap
      && typeof FsbTriggerManager !== 'undefined'
      && typeof FsbTriggerManager.setCap === 'function') {
    FsbTriggerManager.setCap(changes.fsbTriggerCap.newValue);
  }
});

// =====================================================================
// Phase 211-03 LOG-04: exportDiagnostics handler (back-end only).
// No extension UI calls it yet.
//
// Request:  { action: 'exportDiagnostics', clear?: boolean }
// Response: { ok: true, entries: [...], clearedAt: <ts>|null }
//        |  { ok: false, error: '<reason>' }
// =====================================================================
chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
  if (request && request.action === 'exportDiagnostics') {
    const wantsClear = !!(request && request.clear === true);
    if (typeof globalThis !== 'undefined'
        && globalThis.fsbDiagnostics
        && typeof globalThis.fsbDiagnostics.get === 'function') {
      globalThis.fsbDiagnostics.get({ clear: wantsClear }).then((result) => {
        sendResponse({
          ok: true,
          entries: (result && result.entries) ? result.entries : [],
          clearedAt: (result && result.clearedAt) ? result.clearedAt : null
        });
      }).catch((err) => {
        sendResponse({
          ok: false,
          error: (err && err.message) ? err.message : 'unknown'
        });
      });
      return true; // keep sendResponse open for async resolution
    }
    sendResponse({ ok: false, error: 'fsbDiagnostics not loaded' });
    return false;
  }
  return false; // other listeners handle other actions
});
