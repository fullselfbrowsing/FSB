// Background service worker for FSB

// Import configuration and AI integration modules
// Phase 269 / v0.9.69: install-identity.js MUST load FIRST so that any
// downstream module (analytics.js, telemetry collectors, MCP recorder)
// can call globalThis.fsbInstallIdentity.* synchronously at boot.
importScripts('utils/install-identity.js');
// Browser capabilities (FsbPlatform). While caps.builtInAI is false, Chrome
// runs MCP-only: no side panel, popup chat or built-in autopilot.
importScripts('utils/platform-adapter.js');
importScripts('utils/enterprise-mode.js');
importScripts('shared/failure-diagnostics-schema.js', 'utils/failure-diagnostics.js', 'utils/failure-classifier.js');
importScripts('config/config.js');
importScripts('config/init-config.js');
importScripts('config/secure-config.js');
importScripts('ai/cli-parser.js');
importScripts('ai/lattice-provider-bridge.js');
importScripts('ai/lattice-step-emitter.js');
// Phase 9 FINT-13 -- activate FSB SurvivabilityAdapter (closes audit gap G2).
// Mirrors Phase 6 flag-flip-in-background.js precedent (FSB_LATTICE_PROVIDER_BRIDGE_ENABLED
// pre-Phase-7). Code-only activation; options-page exposure deferred per 09-CONTEXT.md
// deferred ideas. Set BEFORE chrome.runtime.onInstalled at line 13142+ so the flag is
// observable from the first runAgentLoop invocation.
//
// The adapter module MUST be loaded here too -- setting the flag alone is a
// no-op unless globalThis.FsbLatticeRuntimeAdapter has been populated, which
// happens as a side effect of importing lattice-runtime-adapter.js. Kept
// alongside its sibling lattice-* imports so both live in one dependency
// group at SW top.
importScripts('ai/lattice-runtime-adapter.js');
globalThis.FSB_LATTICE_RUNTIME_ADAPTER_ENABLED = true;
importScripts('ai/ai-integration.js');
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

// Agent loop engine modules (Phase 181: re-enable modular agent loop per D-01, D-02)
importScripts('ai/engine-config.js');
importScripts('ai/cost-tracker.js');
importScripts('ai/transcript-store.js');
importScripts('ai/hook-pipeline.js');
importScripts('ai/turn-result.js');
importScripts('ai/action-history.js');
importScripts('ai/session-schema.js');
importScripts('ai/permission-context.js');
importScripts('ai/hooks/safety-hooks.js');
importScripts('ai/hooks/permission-hook.js');
importScripts('ai/hooks/progress-hook.js');
importScripts('ai/tool-use-adapter.js');
importScripts('ai/screenshot-attachments.js');
importScripts('ai/tool-executor.js');
importScripts('ai/agent-loop.js');
importScripts('ai/model-discovery.js');

// Memory layer modules
importScripts('lib/memory/memory-schemas.js');
importScripts('lib/memory/memory-storage.js');
importScripts('lib/memory/memory-retriever.js');
importScripts('lib/memory/memory-extractor.js');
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
  'content/dom-state.js',
  'content/selectors.js',
  'utils/pill-position.js',
  'content/pill-placement.js',
  'utils/ui-locale.js',
  'content/visual-feedback.js',
  'content/vault-pill.js',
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
 * Extract and store long-term memories from a completed session.
 * Non-blocking, fire-and-forget. Safe to call for both successful and failed sessions.
 * @param {string} sessionId
 * @param {Object} session
 */
async function extractAndStoreMemories(sessionId, session) {
  try {
    // Synchronously snapshot AI instance data before any await.
    // cleanupSession may delete the AI instance after the first await,
    // so we must capture hardFacts, sessionMemory, and compactedSummary now.
    const ai = sessionAIInstances.get(sessionId);
    if (ai) {
      session._enrichedData = {
        hardFacts: ai.hardFacts ? {
          taskGoal: ai.hardFacts.taskGoal || '',
          criticalActions: [...(ai.hardFacts.criticalActions || [])],
          workingSelectors: { ...(ai.hardFacts.workingSelectors || {}) }
        } : null,
        sessionMemory: ai.sessionMemory ? {
          taskGoal: ai.sessionMemory.taskGoal || '',
          stepsCompleted: [...(ai.sessionMemory.stepsCompleted || [])],
          failedApproaches: [...(ai.sessionMemory.failedApproaches || [])]
        } : null,
        compactedSummary: ai.compactedSummary || null
      };
    }

    // Extract domain from session URL or action history
    let domain = null;
    if (session.actionHistory) {
      for (const action of session.actionHistory) {
        if (action.params?.url) {
          try { domain = new URL(action.params.url).hostname; } catch {}
          if (domain) break;
        }
      }
    }

    // Fallback: use session.lastUrl when no navigate URL found in actionHistory
    if (!domain && session.lastUrl) {
      try { domain = new URL(session.lastUrl).hostname; } catch {}
    }

    const memories = await memoryManager.add(session, { domain });
    if (memories.length > 0) {
      debugLog('Extracted memories from session', {
        sessionId,
        count: memories.length,
        types: memories.map(m => m.type)
      });
    }
  } catch (error) {
    // Non-critical: log and move on
    console.warn('[FSB] Memory extraction failed for session', sessionId, error.message);
  }
}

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
 * Simplify a status message for user display.
 * Truncates to a short, clean one-liner.
 * @param {string} msg - Raw status message
 * @param {number} maxLen - Maximum character length (default 60)
 * @returns {string} Simplified message
 */
function simplifyStatus(msg, maxLen = 60) {
  if (!msg || typeof msg !== 'string') return 'Working...';
  // Strip leading/trailing whitespace
  let clean = msg.trim();
  // If already short, return as-is
  if (clean.length <= maxLen) return clean;
  // Truncate at last word boundary within limit
  const truncated = clean.substring(0, maxLen);
  const lastSpace = truncated.lastIndexOf(' ');
  return (lastSpace > 20 ? truncated.substring(0, lastSpace) : truncated) + '...';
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
 */
async function endSessionOverlays(session, reason) {
  const tabId = session.tabId || session.originalTabId;
  const previousTabId = session.previousTabId;
  await sendSessionStatus(tabId, { phase: 'ended', reason });

  if (session.previousTabId && session.previousTabId !== tabId) {
    await sendSessionStatus(session.previousTabId, { phase: 'ended', reason: 'tab_switch' });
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

function getMcpVisualSessionManager() {
  if (!mcpVisualSessionManager) {
    throw new Error('MCP visual session manager unavailable');
  }
  return mcpVisualSessionManager;
}

function resolveMcpVisualSessionTabId(sessionToken) {
  const token = String(sessionToken || '').trim();
  if (!token) return null;
  const session = getMcpVisualSessionManager().getSession(token);
  return session && Number.isFinite(session.tabId) && session.tabId > 0
    ? Number(session.tabId)
    : null;
}

function getMcpVisualSessionFinalClearDelayMs() {
  const delay = Number(MCP_VISUAL_SESSION_FINAL_CLEAR_DELAY_MS);
  return Number.isFinite(delay) && delay > 0 ? delay : 3200;
}

function clearPendingMcpVisualSessionFinalization(sessionToken) {
  const token = String(sessionToken || '').trim();
  if (!token) return false;
  const pending = mcpVisualSessionFinalizationTimers.get(token);
  if (!pending) return false;
  clearTimeout(pending.timerId);
  mcpVisualSessionFinalizationTimers.delete(token);
  return true;
}

function isMcpVisualSessionFinalizing(sessionToken) {
  const token = String(sessionToken || '').trim();
  return !!token && mcpVisualSessionFinalizationTimers.has(token);
}

function buildMcpVisualSessionNotFoundError(sessionToken) {
  return {
    success: false,
    errorCode: 'visual_session_not_found',
    error: 'The visual-session token does not match an active client-owned visual session',
    sessionToken: sessionToken || null,
  };
}

function isContentSurfaceReadyForTab(tabId) {
  if (!Number.isFinite(tabId) || tabId <= 0) return false;
  const portInfo = contentScriptPorts.get(tabId);
  if (portInfo && Date.now() - portInfo.lastHeartbeat < 10000) {
    return true;
  }
  const readyStatus = contentScriptReadyStatus.get(tabId);
  return !!(readyStatus && readyStatus.ready);
}

async function readPersistedMcpVisualSessions() {
  try {
    const stored = await chrome.storage.session.get([MCP_VISUAL_SESSION_STORAGE_KEY]);
    const records = stored?.[MCP_VISUAL_SESSION_STORAGE_KEY];
    return records && typeof records === 'object' ? records : {};
  } catch (error) {
    automationLogger.warn('Failed to read persisted MCP visual sessions', {
      error: error?.message || String(error),
    });
    return {};
  }
}

async function writePersistedMcpVisualSessions(records) {
  try {
    const nextRecords = records && typeof records === 'object' ? records : {};
    if (Object.keys(nextRecords).length === 0) {
      await chrome.storage.session.remove(MCP_VISUAL_SESSION_STORAGE_KEY);
      return;
    }
    await chrome.storage.session.set({
      [MCP_VISUAL_SESSION_STORAGE_KEY]: nextRecords,
    });
  } catch (error) {
    automationLogger.warn('Failed to write persisted MCP visual sessions', {
      error: error?.message || String(error),
    });
  }
}

async function persistMcpVisualSessionRecord(session) {
  const record = serializeMcpVisualSessionRecord(session);
  if (!record?.sessionToken) return null;
  const records = await readPersistedMcpVisualSessions();
  records[record.sessionToken] = record;
  await writePersistedMcpVisualSessions(records);
  return record;
}

async function removePersistedMcpVisualSessionRecord(sessionToken) {
  const token = String(sessionToken || '').trim();
  if (!token) return false;
  const records = await readPersistedMcpVisualSessions();
  if (!Object.prototype.hasOwnProperty.call(records, token)) {
    return false;
  }
  delete records[token];
  await writePersistedMcpVisualSessions(records);
  return true;
}

async function clearMcpVisualSession(sessionToken, options = {}) {
  const manager = getMcpVisualSessionManager();
  if (!options.skipTimerCancel) {
    clearPendingMcpVisualSessionFinalization(sessionToken);
  }

  const clearedSession = manager.endSession(sessionToken, {
    reason: options.reason,
    lastUpdateAt: options.lastUpdateAt,
  });
  if (!clearedSession) {
    await removePersistedMcpVisualSessionRecord(sessionToken);
    return null;
  }

  await removePersistedMcpVisualSessionRecord(clearedSession.sessionToken);

  if (!options.skipStatusBroadcast) {
    await sendSessionStatus(
      clearedSession.tabId,
      buildMcpVisualSessionClearStatus(clearedSession, {
        reason: options.reason,
      }),
    );
  }

  return clearedSession;
}

function scheduleMcpVisualSessionClear(sessionToken, options = {}) {
  const token = String(sessionToken || '').trim();
  if (!token) return 0;

  clearPendingMcpVisualSessionFinalization(token);

  const requestedDelayMs = Number(options.delayMs);
  const delayMs = Number.isFinite(requestedDelayMs) && requestedDelayMs >= 0
    ? requestedDelayMs
    : getMcpVisualSessionFinalClearDelayMs();
  const timerId = setTimeout(async () => {
    mcpVisualSessionFinalizationTimers.delete(token);
    try {
      await clearMcpVisualSession(token, {
        reason: options.reason,
        skipTimerCancel: true,
      });
    } catch (error) {
      automationLogger.debug('MCP visual-session clear failed', {
        sessionToken: token,
        error: error?.message || String(error),
      });
    }
  }, delayMs);

  mcpVisualSessionFinalizationTimers.set(token, {
    timerId,
    reason: options.reason || 'ended',
    scheduledAt: Date.now(),
    clearAt: Date.now() + delayMs,
  });

  return delayMs;
}

async function replayMcpVisualSessionForTab(tabId, options = {}) {
  if (!Number.isFinite(tabId) || tabId <= 0) return null;

  const manager = getMcpVisualSessionManager();
  const sessionToken = manager.getTokenForTab(tabId);
  if (!sessionToken) return null;

  const session = manager.getSession(sessionToken);
  if (!session) {
    await removePersistedMcpVisualSessionRecord(sessionToken);
    return null;
  }

  const replayPlan = planMcpVisualSessionReplay(session, {
    now: Number.isFinite(options.now) ? options.now : Date.now(),
  });
  if (replayPlan.action === 'clear') {
    await clearMcpVisualSession(sessionToken, {
      reason: replayPlan.reason,
      lastUpdateAt: Number.isFinite(options.now) ? options.now : Date.now(),
    });
    return {
      cleared: true,
      reason: replayPlan.reason,
      sessionToken,
    };
  }

  if (replayPlan.mode === 'final' && !isMcpVisualSessionFinalizing(sessionToken)) {
    scheduleMcpVisualSessionClear(sessionToken, {
      reason: session.finalClearReason || session.reason || 'complete',
      delayMs: replayPlan.clearAfterMs,
    });
  }

  await sendSessionStatus(tabId, replayPlan.status);
  return {
    replayed: true,
    mode: replayPlan.mode,
    sessionToken,
    version: replayPlan.session?.version || session.version,
  };
}

function hasExplicitMcpVisualSession(tabId) {
  try {
    return !!getMcpVisualSessionManager().getTokenForTab(tabId);
  } catch (_error) {
    return false;
  }
}

// Implicit (visual_reason/client) sessions broadcast once, at tick time. A tick
// recorded by open_tab or navigate lands before the destination page has a
// content script, so without a replay the overlay stays dark until the next
// action. An explicit start_visual_session session on the same tab wins.
function replayMcpVisualLifecycleForTab(tabId) {
  if (hasExplicitMcpVisualSession(tabId)) return Promise.resolve(null);
  if (typeof MCPVisualSessionLifecycleUtils === 'undefined'
      || typeof MCPVisualSessionLifecycleUtils.replayVisualSessionLifecycleForTab !== 'function') {
    return Promise.resolve(null);
  }
  return MCPVisualSessionLifecycleUtils.replayVisualSessionLifecycleForTab(tabId);
}

async function restorePersistedMcpVisualSessions() {
  if (!mcpVisualSessionManager) return;

  const manager = getMcpVisualSessionManager();
  const now = Date.now();
  const storedRecords = await readPersistedMcpVisualSessions();
  const nextRecords = {};
  const entries = Object.values(storedRecords).sort((left, right) => {
    const leftTime = Number(left?.lastUpdateAt) || 0;
    const rightTime = Number(right?.lastUpdateAt) || 0;
    return leftTime - rightTime;
  });

  for (const rawRecord of entries) {
    const replayPlan = planMcpVisualSessionReplay(rawRecord, { now });
    const rawToken = String(rawRecord?.sessionToken || '').trim();

    if (replayPlan.action !== 'replay' || !replayPlan.session?.sessionToken) {
      await clearMcpVisualSession(rawToken || replayPlan.session?.sessionToken, {
        reason: replayPlan.reason || 'timeout',
        lastUpdateAt: now,
        skipStatusBroadcast: true,
      });
      continue;
    }

    const restored = manager.restoreSession(replayPlan.session);
    if (!restored?.session) continue;

    if (restored.replacedSession?.sessionToken) {
      clearPendingMcpVisualSessionFinalization(restored.replacedSession.sessionToken);
      delete nextRecords[restored.replacedSession.sessionToken];
    }

    nextRecords[restored.session.sessionToken] = serializeMcpVisualSessionRecord(restored.session);

    if (replayPlan.mode === 'final') {
      scheduleMcpVisualSessionClear(restored.session.sessionToken, {
        reason: restored.session.finalClearReason || restored.session.reason || 'complete',
        delayMs: replayPlan.clearAfterMs,
      });
    }

    if (isContentSurfaceReadyForTab(restored.session.tabId)) {
      await replayMcpVisualSessionForTab(restored.session.tabId, { now });
    }
  }

  await writePersistedMcpVisualSessions(nextRecords);
  automationLogger.debug('MCP visual sessions restored', {
    count: Object.keys(nextRecords).length,
  });
}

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

// Phase 61 -- one service-worker-owned delegation lifecycle authority.
// Hydration intentionally completes before either the runtime subscriber or
// bridge observer is installed, so persisted history is never replayed as a
// polite live announcement after an MV3 worker wake.
let fsbDelegationBootPromise = null;
let fsbDelegationBridgeObserverInstalled = false;
let fsbDelegationConnectionObserverInstalled = false;
let fsbDelegationConnectionTail = Promise.resolve();
let fsbDelegationConnectionEpoch = 0;
const fsbDelegationActiveIds = new Set();
const fsbDelegationRunContexts = new Map();
const FSB_DELEGATION_GENERATION_PREFIX = 'fsbDelegationGeneration:v1:';
// Mirrors failureCode() in mcp/src/agent-providers/spawn-supervisor.ts. Codes
// outside this roster are dropped rather than shown.
const FSB_DELEGATION_START_REJECTION_DETAILS = new Set([
  'adapter_unavailable',
  'sandbox_unavailable',
  'capability_missing',
  'isolation_unavailable',
  'binary_changed',
  'spawn_failed',
  'activation_failed',
  'agent_protocol_drift',
  'route_lost',
  'daemon_shutdown',
  'tree_unsettled',
  'runtime_cleanup_failed',
  'cancelled'
]);

const FSB_DELEGATION_GENERATION_PATTERN = /^[A-Za-z0-9_-]{8,128}$/;
const FSB_DELEGATION_PROFILE_VERSION_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._+-]{0,127}$/;
const FSB_DELEGATION_STATUS_TIMEOUT_MS = 5000;
const FSB_DELEGATION_STATUS_ACTIVE_LIMIT = 64;
const FSB_DELEGATION_STATUS_LOSS_LIMIT = 128;
const FSB_DELEGATION_ACCEPTED_IDENTITY_KEYS = Object.freeze([
  'providerId', 'label', 'profileVersion', 'authState', 'billingKind'
]);

function fsbDelegationHasExactKeys(value, expected) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const actual = Object.keys(value).sort();
  const sortedExpected = expected.slice().sort();
  return actual.length === sortedExpected.length
    && actual.every((key, index) => key === sortedExpected[index]);
}

function fsbDelegationReadExactOwnDataRecord(value, expected, allowNullPrototype) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  try {
    const prototype = Object.getPrototypeOf(value);
    if (prototype !== Object.prototype && !(allowNullPrototype && prototype === null)) return null;
    const ownKeys = Reflect.ownKeys(value);
    if (ownKeys.length !== expected.length) return null;
    const record = {};
    for (const key of expected) {
      const descriptor = Object.getOwnPropertyDescriptor(value, key);
      if (!descriptor
          || descriptor.enumerable !== true
          || !Object.prototype.hasOwnProperty.call(descriptor, 'value')) return null;
      record[key] = descriptor.value;
    }
    return ownKeys.every((key) => typeof key === 'string' && expected.includes(key))
      ? record
      : null;
  } catch (_error) {
    return null;
  }
}

function fsbDelegationAcceptedIdentity(value) {
  const canonical = globalThis.FsbDelegationProviders;
  return canonical && typeof canonical.validateAcceptedAgentIdentity === 'function'
    ? canonical.validateAcceptedAgentIdentity(value)
    : null;
}

function fsbDelegationSameAcceptedIdentity(left, right) {
  const acceptedLeft = fsbDelegationAcceptedIdentity(left);
  const acceptedRight = fsbDelegationAcceptedIdentity(right);
  return !!acceptedLeft
    && !!acceptedRight
    && FSB_DELEGATION_ACCEPTED_IDENTITY_KEYS.every(
      (key) => acceptedLeft[key] === acceptedRight[key]
    );
}

function fsbDelegationCreateRunContext(value) {
  const acceptedIdentity = fsbDelegationAcceptedIdentity(value);
  if (!acceptedIdentity
      || !FSB_DELEGATION_PROFILE_VERSION_PATTERN.test(acceptedIdentity.profileVersion)) return null;
  return Object.freeze({
    acceptedIdentity,
    providerId: acceptedIdentity.providerId,
    label: acceptedIdentity.label,
    profileVersion: acceptedIdentity.profileVersion,
    authState: acceptedIdentity.authState,
    billingKind: acceptedIdentity.billingKind
  });
}

function fsbDelegationRunContextFromSnapshot(snapshot) {
  if (!snapshot
      || typeof snapshot !== 'object'
      || !snapshot.provider
      || typeof snapshot.provider !== 'object'
      || !Array.isArray(snapshot.entries)) return null;
  const initEntry = snapshot.entries.find((entry) => (
    entry && entry.init && entry.init.client && typeof entry.init.profileVersion === 'string'
  ));
  if (!initEntry
      || snapshot.provider.id !== initEntry.init.client.id
      || snapshot.provider.label !== initEntry.init.client.label) return null;
  const context = fsbDelegationCreateRunContext(snapshot.acceptedIdentity);
  return context
    && context.providerId === snapshot.provider.id
    && context.label === snapshot.provider.label
    && context.profileVersion === initEntry.init.profileVersion
    ? context
    : null;
}

function fsbDelegationStatusIsCanonical(value) {
  if (!fsbDelegationHasExactKeys(value, ['active', 'generation', 'restartLosses', 'routeLosses'])
      || typeof value.generation !== 'string'
      || !FSB_DELEGATION_GENERATION_PATTERN.test(value.generation)
      || !Array.isArray(value.active)
      || value.active.length > FSB_DELEGATION_STATUS_ACTIVE_LIMIT
      || !Array.isArray(value.restartLosses)
      || value.restartLosses.length > FSB_DELEGATION_STATUS_LOSS_LIMIT
      || !Array.isArray(value.routeLosses)
      || value.routeLosses.length > FSB_DELEGATION_STATUS_LOSS_LIMIT) {
    return false;
  }
  const activeIds = new Set();
  for (const row of value.active) {
    if (!fsbDelegationHasExactKeys(row, ['delegationId', 'state'])
        || typeof row.delegationId !== 'string'
        || !FSB_DELEGATION_GENERATION_PATTERN.test(row.delegationId)
        || (row.state !== 'running' && row.state !== 'held' && row.state !== 'stopping')
        || activeIds.has(row.delegationId)) {
      return false;
    }
    activeIds.add(row.delegationId);
  }
  const dispositionIds = new Set();
  for (const row of value.restartLosses) {
    if (!fsbDelegationHasExactKeys(row, ['code', 'delegationId', 'recoveredAt'])
        || row.code !== 'daemon_restart_lost_run'
        || typeof row.delegationId !== 'string'
        || !FSB_DELEGATION_GENERATION_PATTERN.test(row.delegationId)
        || !Number.isSafeInteger(row.recoveredAt)
        || row.recoveredAt < 0
        || activeIds.has(row.delegationId)
        || dispositionIds.has(row.delegationId)) {
      return false;
    }
    dispositionIds.add(row.delegationId);
  }
  for (const row of value.routeLosses) {
    if (!fsbDelegationHasExactKeys(row, ['code', 'delegationId', 'lostAt'])
        || row.code !== 'route_lost'
        || typeof row.delegationId !== 'string'
        || !FSB_DELEGATION_GENERATION_PATTERN.test(row.delegationId)
        || !Number.isSafeInteger(row.lostAt)
        || row.lostAt < 0
        || activeIds.has(row.delegationId)
        || dispositionIds.has(row.delegationId)) {
      return false;
    }
    dispositionIds.add(row.delegationId);
  }
  return true;
}

function fsbDelegationGenerationKey(delegationId) {
  return FSB_DELEGATION_GENERATION_PREFIX + delegationId;
}

async function fsbLoadDelegationGeneration({ delegationId }) {
  const key = fsbDelegationGenerationKey(delegationId);
  const stored = await chrome.storage.session.get([key]);
  const record = stored && stored[key];
  if (!fsbDelegationHasExactKeys(record, ['delegationId', 'generation', 'v'])
      || record.v !== 1
      || record.delegationId !== delegationId
      || typeof record.generation !== 'string'
      || !FSB_DELEGATION_GENERATION_PATTERN.test(record.generation)) {
    return null;
  }
  return record.generation;
}

async function fsbSaveDelegationGeneration({ delegationId, generation }) {
  if (typeof generation !== 'string'
      || !FSB_DELEGATION_GENERATION_PATTERN.test(generation)) {
    throw new Error('delegation generation is invalid');
  }
  const key = fsbDelegationGenerationKey(delegationId);
  await chrome.storage.session.set({
    [key]: { v: 1, delegationId, generation }
  });
}

async function fsbClearDelegationGeneration({ delegationId }) {
  await chrome.storage.session.remove(fsbDelegationGenerationKey(delegationId));
}

async function fsbWaitForDelegationBridge() {
  armMcpBridge('delegation-reconcile');
  for (let attempt = 0; attempt < 20; attempt += 1) {
    if (mcpBridgeClient.isConnected === true) return true;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  return mcpBridgeClient.isConnected === true;
}

async function fsbReadDelegationStatus() {
  const status = await mcpBridgeClient.sendExtRequest(
    'delegate.status',
    {},
    { timeout: FSB_DELEGATION_STATUS_TIMEOUT_MS }
  );
  if (!fsbDelegationStatusIsCanonical(status)) {
    throw new Error('delegation status response is invalid');
  }
  return status;
}

async function fsbReconcileDelegationSnapshots(controller, snapshots) {
  if (!Array.isArray(snapshots) || snapshots.length === 0) return true;
  let connection = mcpBridgeClient.getDelegationConnectionSnapshot();
  let status;
  let statusVerified = false;
  if ((connection && connection.state === 'connected')
      || await fsbWaitForDelegationBridge()) {
    try {
      status = await fsbReadDelegationStatus();
      statusVerified = true;
      connection = { state: 'connected' };
    } catch (_error) {
      status = undefined;
      connection = mcpBridgeClient.getDelegationConnectionSnapshot();
    }
  }
  const connectionState = connection && connection.state === 'connected'
    ? 'connected'
    : 'disconnected';
  let allReconciled = true;
  for (const snapshot of snapshots) {
    if (!snapshot || typeof snapshot.delegationId !== 'string') continue;
    try {
      await controller.reconcile({
        delegationId: snapshot.delegationId,
        connection: connectionState,
        status
      });
    } catch (_error) {
      // A corrupt or concurrently-terminal record cannot poison other ids.
      allReconciled = false;
    }
  }
  return statusVerified && allReconciled;
}

async function fsbReadAuthoritativeProviderConfig() {
  const stored = await chrome.storage.local.get([
    'providerKind', 'agentProviderId', 'modelProvider', 'modelName', 'lmstudioBaseUrl'
  ]);
  return {
    providerKind: typeof stored.providerKind === 'string' ? stored.providerKind : 'api',
    agentProviderId: typeof stored.agentProviderId === 'string' ? stored.agentProviderId : '',
    modelProvider: typeof stored.modelProvider === 'string' ? stored.modelProvider : 'xai',
    modelName: typeof stored.modelName === 'string' ? stored.modelName.trim() : '',
    lmstudioBaseUrl: typeof stored.lmstudioBaseUrl === 'string'
      ? stored.lmstudioBaseUrl
      : 'http://localhost:1234'
  };
}

async function fsbResolveLmStudioModelForStart(providerConfig) {
  if (!providerConfig
      || providerConfig.providerKind !== 'api'
      || providerConfig.modelProvider !== 'lmstudio'
      || providerConfig.modelName) {
    return providerConfig;
  }

  const discovery = globalThis.FSBModelDiscovery;
  if (!discovery || typeof discovery.discoverModels !== 'function') {
    throw new Error('LM Studio model discovery is unavailable. Open Settings and select a loaded chat model.');
  }

  const result = await discovery.discoverModels('lmstudio', '', {
    baseUrl: providerConfig.lmstudioBaseUrl,
    timeoutMs: 5000
  });
  const models = result && result.ok === true && Array.isArray(result.models)
    ? result.models.filter(model => model && model.id)
    : [];

  if (models.length === 1) {
    const modelName = String(models[0].id);
    await chrome.storage.local.set({ modelName: modelName });
    if (typeof automationLogger !== 'undefined') {
      automationLogger.info('LM Studio model auto-migrated', {
        phase: 'startup-preflight',
        provider: 'lmstudio',
        model: modelName,
        modelCount: 1
      });
    }
    return Object.assign({}, providerConfig, { modelName: modelName });
  }

  if (models.length > 1) {
    throw new Error('Multiple LM Studio chat models are loaded. Open Settings and choose the model FSB should use.');
  }

  const detail = result && result.reason === 'empty-response'
    ? 'No compatible chat model is loaded.'
    : ((result && result.message) || 'Could not connect to the LM Studio server.');
  throw new Error('LM Studio is not ready: ' + detail + ' Open Settings after loading a chat model.');
}

async function fsbReadAuthoritativeProviderEvidence(providerId) {
  const canonical = globalThis.FsbDelegationProviders;
  const providers = globalThis.FsbMcpAgentProviders;
  if (!canonical
      || typeof canonical.isShippedId !== 'function'
      || !canonical.isShippedId(providerId)
      || !providers
      || typeof providers.getMergedClients !== 'function') return null;
  const registry = globalThis.fsbAgentRegistryInstance;
  const liveRecords = registry && typeof registry.listAgents === 'function'
    ? await Promise.resolve(registry.listAgents())
    : [];
  const clients = await providers.getMergedClients(liveRecords);
  let rowDescriptor;
  let compatibilityDescriptor;
  let acceptedIdentityDescriptor;
  let authStateDescriptor;
  try {
    rowDescriptor = Object.getOwnPropertyDescriptor(clients, providerId);
    if (!rowDescriptor
        || rowDescriptor.enumerable !== true
        || !Object.prototype.hasOwnProperty.call(rowDescriptor, 'value')) return null;
    compatibilityDescriptor = Object.getOwnPropertyDescriptor(rowDescriptor.value, 'compatibility');
    acceptedIdentityDescriptor = Object.getOwnPropertyDescriptor(
      rowDescriptor.value,
      'acceptedIdentity'
    );
    authStateDescriptor = Object.getOwnPropertyDescriptor(rowDescriptor.value, 'authState');
  } catch (_error) {
    return null;
  }
  const compatibility = compatibilityDescriptor
    && compatibilityDescriptor.enumerable === true
    && Object.prototype.hasOwnProperty.call(compatibilityDescriptor, 'value')
    ? compatibilityDescriptor.value
    : null;
  let acceptedIdentity = acceptedIdentityDescriptor
    && acceptedIdentityDescriptor.enumerable === true
    && Object.prototype.hasOwnProperty.call(acceptedIdentityDescriptor, 'value')
    ? fsbDelegationAcceptedIdentity(acceptedIdentityDescriptor.value)
    : null;
  const projectedAuthState = authStateDescriptor
    && authStateDescriptor.enumerable === true
    && Object.prototype.hasOwnProperty.call(authStateDescriptor, 'value')
    ? authStateDescriptor.value
    : undefined;
  let authState = projectedAuthState === 'oauth'
    || projectedAuthState === 'unauthenticated'
    || projectedAuthState === 'unknown'
    ? projectedAuthState
    : (acceptedIdentity ? acceptedIdentity.authState : 'unknown');
  if (acceptedIdentity && acceptedIdentity.authState !== authState) {
    acceptedIdentity = null;
    authState = 'unknown';
  }
  return Object.freeze({ compatibility, acceptedIdentity, authState });
}

function fsbDelegationBridgeState() {
  if (typeof mcpBridgeClient === 'undefined'
      || !mcpBridgeClient
      || typeof mcpBridgeClient.getState !== 'function') {
    return {
      connected: false,
      status: 'disconnected',
      pairingStatus: 'unknown',
      delegationConnection: { state: 'disconnected' }
    };
  }
  return mcpBridgeClient.getState();
}

async function fsbDelegationPreflightResult() {
  const config = await fsbReadAuthoritativeProviderConfig();
  const evidence = config.providerKind === 'agent'
    ? await fsbReadAuthoritativeProviderEvidence(config.agentProviderId)
    : null;
  const result = globalThis.FsbDelegationPreflight.check({
    providerKind: config.providerKind,
    agentProviderId: config.agentProviderId,
    modelProvider: config.modelProvider,
    bridgeState: fsbDelegationBridgeState(),
    compatibility: evidence && evidence.compatibility,
    acceptedIdentity: evidence && evidence.acceptedIdentity,
    authState: evidence && evidence.authState
  });
  return { config, result };
}

async function fsbRefreshDelegationAuthorityIfNeeded(authority) {
  const refreshableGrokAuthEvidence = authority
    && authority.config
    && authority.config.agentProviderId === FSB_GROK_BUILD_PROVIDER_ID
    && authority.result
    && (authority.result.code === 'auth_unauthenticated'
      || authority.result.code === 'auth_unknown');
  if (!authority
      || !authority.config
      || authority.config.providerKind !== 'agent'
      || !authority.result
      || authority.result.ok !== false
      || (authority.result.code !== 'provider_status_refresh'
        && !refreshableGrokAuthEvidence)) return authority;
  try {
    await fsbRefreshMcpCompatibility();
    return await fsbDelegationPreflightResult();
  } catch (_error) {
    return authority;
  }
}

const FSB_NATIVE_WAKE_ID_PATTERN = /^[A-Za-z0-9_-]{16,64}$/;
const FSB_NATIVE_WAKE_BRIDGE_TIMEOUT_MS = 5000;
const FSB_NATIVE_WAKE_BRIDGE_POLL_MS = 50;
const FSB_MCP_BRIDGE_PAIRING_KEY = 'fsbMcpBridgePairing';
let fsbAgentBridgeReadyAttempt = null;

function fsbNativeWakeBridgeReady() {
  const state = fsbDelegationBridgeState();
  return !!state
    && state.connected === true
    && state.status === 'connected'
    && state.pairingStatus === 'paired'
    && !!state.delegationConnection
    && state.delegationConnection.state === 'connected';
}

function fsbBroadcastNativeWakeChecking(attemptId, intentId) {
  if (!FSB_NATIVE_WAKE_ID_PATTERN.test(attemptId)
      || !FSB_NATIVE_WAKE_ID_PATTERN.test(intentId)) return false;
  try {
    const pending = chrome.runtime.sendMessage({
      type: 'FSB_NATIVE_WAKE_CHECKING',
      attemptId: attemptId,
      intentId: intentId
    });
    if (pending && typeof pending.catch === 'function') pending.catch(() => {});
    return true;
  } catch (_error) {
    return false;
  }
}

function fsbAgentBridgeFailure(code) {
  return Object.freeze({ ok: false, code: code });
}

function fsbCurrentNativeHostInstallCommand() {
  const helper = globalThis.FsbNativeHostInstallCommand;
  const runtimeId = typeof chrome !== 'undefined'
    && chrome.runtime
    && typeof chrome.runtime.id === 'string'
    ? chrome.runtime.id
    : '';
  if (!helper || typeof helper.buildInstallCommand !== 'function') return null;
  try {
    return helper.buildInstallCommand(runtimeId, globalThis.navigator);
  } catch (_error) {
    return null;
  }
}

function fsbAgentBridgeFailureMessage(code) {
  if (code === 'native_host_missing') {
    const command = fsbCurrentNativeHostInstallCommand();
    return command
      ? `Install the FSB native helper, then try again: ${command}`
      : 'Install the FSB native helper for this browser and extension, then try again.';
  }
  if (code === 'extension_origin_mismatch') {
    return 'The FSB native helper is paired with a different extension. Reset pairing with: npx -y fsb-mcp-server@latest pair --reset. Then try again so FSB can pair this extension automatically.';
  }
  if (code === 'bridge_session_unavailable') {
    return 'The local FSB service did not publish a usable session. Restart it and try again.';
  }
  return 'The local FSB agent service could not be reached. Try again.';
}

const FSB_AGENT_CONNECTION_FAILURE_CODES = Object.freeze({
  binary_not_found: true,
  unsupported_version: true,
  adapter_unavailable: true,
  sandbox_unavailable: true,
  capability_missing: true,
  capability_unverified: true,
  isolation_unavailable: true,
  agent_protocol_drift: true,
  binary_changed: true,
  auth_unauthenticated: true,
  connection_test_timeout: true,
  connection_test_cancelled: true,
  connection_test_malformed: true,
  connection_test_tools_used: true,
  connection_test_failed: true,
  connection_test_cleanup_failed: true
});
const FSB_AGENT_CONNECTION_TEST_REQUEST_TIMEOUT_MS = 120000;
// Both Grok auth reads outrun the bridge's 30s default. provider.auth.status is one
// detection -- six bounded 5s probes -- and provider.auth.logout runs two of them around
// the logout probe, so a slow install can spend a minute answering. Both stay under
// MAX_EXT_REQUEST_TIMEOUT_MS so the transport keeps them verbatim.
const FSB_GROK_AUTH_STATUS_REQUEST_TIMEOUT_MS = 60000;
const FSB_GROK_AUTH_LOGOUT_REQUEST_TIMEOUT_MS = 90000;
const FSB_GROK_BUILD_PROVIDER_ID = 'grok-build';
const FSB_GROK_AUTH_STATES = Object.freeze({
  oauth: true,
  unauthenticated: true,
  unknown: true
});
const FSB_GROK_AUTH_PROGRESS_STATES = Object.freeze({
  opening_browser: true,
  waiting: true,
  authenticated: true,
  failed: true,
  cancelled: true
});
// Mirrors GrokBuildAuthBeginReason in mcp/src/agent-providers/grok-auth.ts. The
// daemon answers begin() with the settled state plus why, because the bridge
// collapses every ext-handler throw into one opaque code and the panel has to
// name the refusal.
const FSB_GROK_AUTH_BEGIN_REASONS = Object.freeze({
  none: true,
  cancelled: true,
  login_failed: true,
  version_unsupported: true,
  sandbox_unavailable: true,
  capability_missing: true,
  isolation_unavailable: true,
  agent_protocol_drift: true,
  binary_changed: true,
  adapter_unavailable: true,
  provider_auth_locked: true,
  session_cleanup_blocked: true
});
const FSB_GROK_LOGIN_HOSTS = Object.freeze({
  'auth.x.ai': true,
  'accounts.x.ai': true,
  'grok.com': true,
  'auth.grok.com': true
});
const FSB_GROK_LOGIN_SENSITIVE_QUERY_KEY =
  /(?:token|secret|password|credential|api[_-]?key|authorization)/i;

function fsbSafeGrokAuthState(value) {
  return typeof value === 'string'
    && Object.prototype.hasOwnProperty.call(FSB_GROK_AUTH_STATES, value)
    ? value
    : null;
}

function fsbSafeGrokLoginUrl(value) {
  if (typeof value !== 'string' || value.length === 0 || value.length > 2048) return null;
  try {
    const parsed = new URL(value);
    if (parsed.hash !== ''
        || Array.from(parsed.searchParams.keys()).some((key) => (
          FSB_GROK_LOGIN_SENSITIVE_QUERY_KEY.test(key)
        ))) return null;
    return parsed.protocol === 'https:'
      && parsed.username === ''
      && parsed.password === ''
      && Object.prototype.hasOwnProperty.call(
        FSB_GROK_LOGIN_HOSTS,
        parsed.hostname.toLowerCase()
      )
      ? parsed.toString()
      : null;
  } catch (_error) {
    return null;
  }
}

function fsbSafeGrokAuthBeginResponse(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const keys = Object.keys(value).sort();
  if (keys.length !== 2 || keys[0] !== 'reason' || keys[1] !== 'state') return null;
  const state = fsbSafeGrokAuthState(value.state);
  if (!state
      || typeof value.reason !== 'string'
      || !Object.prototype.hasOwnProperty.call(FSB_GROK_AUTH_BEGIN_REASONS, value.reason)) {
    return null;
  }
  return Object.freeze({ state: state, reason: value.reason });
}

function fsbSafeGrokAuthResponse(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const keys = Object.keys(value);
  const state = keys.length === 1 && keys[0] === 'state'
    ? fsbSafeGrokAuthState(value.state)
    : null;
  return state ? Object.freeze({ state: state }) : null;
}

// Mirrors grokLogoutResult() in mcp/src/agent-providers/serve-delegation.ts.
// Logout answers with the settled state, or with the locked marker when a Grok
// run or a blocked session cleanup owns the profile. A daemon-side throw cannot
// carry that distinction -- the bridge rewrites every handler error to one
// opaque code -- so the refusal arrives in the payload.
function fsbSafeGrokLogoutResponse(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const keys = Object.keys(value).sort();
  if (keys.length === 1
      && keys[0] === 'state'
      && value.state === 'unauthenticated') {
    return Object.freeze({ state: 'unauthenticated', locked: false });
  }
  if (keys.length === 2
      && keys[0] === 'locked'
      && keys[1] === 'state'
      && value.locked === true
      && value.state === 'unknown') {
    return Object.freeze({ state: 'unknown', locked: true });
  }
  return null;
}

function fsbSafeGrokAuthProgress(eventName, value) {
  if (eventName !== 'provider.auth.progress'
      || !value
      || typeof value !== 'object'
      || Array.isArray(value)) return null;
  const keys = Object.keys(value).sort();
  const hasUrl = keys.length === 3
    && keys[0] === 'providerId'
    && keys[1] === 'state'
    && keys[2] === 'url';
  const noUrl = keys.length === 2
    && keys[0] === 'providerId'
    && keys[1] === 'state';
  if ((!hasUrl && !noUrl)
      || value.providerId !== FSB_GROK_BUILD_PROVIDER_ID
      || typeof value.state !== 'string'
      || !Object.prototype.hasOwnProperty.call(FSB_GROK_AUTH_PROGRESS_STATES, value.state)) {
    return null;
  }
  const url = hasUrl ? fsbSafeGrokLoginUrl(value.url) : null;
  if (hasUrl && (value.state !== 'waiting' || !url)) return null;
  return Object.freeze({
    providerId: FSB_GROK_BUILD_PROVIDER_ID,
    state: value.state,
    ...(url ? { url: url } : {})
  });
}

function fsbBroadcastGrokAuthProgress(progress) {
  try {
    const pending = chrome.runtime.sendMessage({
      type: 'FSB_GROK_BUILD_AUTH_PROGRESS',
      providerId: progress.providerId,
      state: progress.state,
      ...(progress.url ? { url: progress.url } : {})
    });
    if (pending && typeof pending.catch === 'function') pending.catch(() => {});
  } catch (_error) { /* no open extension page is listening */ }
}

function fsbSafeAgentConnectionFailureCode(code) {
  return typeof code === 'string'
    && Object.prototype.hasOwnProperty.call(FSB_AGENT_CONNECTION_FAILURE_CODES, code)
    ? code
    : 'connection_test_failed';
}

function fsbAgentConnectionFailureMessage(code, providerId) {
  const provider = globalThis.FsbDelegationProviders
    && typeof globalThis.FsbDelegationProviders.get === 'function'
    ? globalThis.FsbDelegationProviders.get(providerId)
    : null;
  const label = provider && provider.label ? provider.label : 'The selected agent';
  if (code === 'binary_not_found') return `${label} is not installed or is not on PATH.`;
  if (code === 'unsupported_version') return `${label} must be updated to a supported version.`;
  if (code === 'sandbox_unavailable') return `${label} could not start the required strict sandbox. Resolve the local sandbox environment problem and try again.`;
  if (code === 'capability_missing') return `${label} is missing a capability required by FSB.`;
  if (code === 'capability_unverified') return `${label} capabilities have not been verified. Refresh provider status and check that the native helper is up to date.`;
  if (code === 'isolation_unavailable') return `${label} private configuration could not be verified.`;
  if (code === 'agent_protocol_drift') return `${label} returned an incompatible protocol response.`;
  if (code === 'binary_changed') return `${label} changed while it was being checked. Try again.`;
  if (code === 'adapter_unavailable') {
    return `${label} was found at a supported version, but its isolation or protocol profile could not be verified.`;
  }
  if (code === 'auth_unauthenticated') {
    return providerId === FSB_GROK_BUILD_PROVIDER_ID
      ? 'Connect SuperGrok to the private FSB Grok Build profile, then try again.'
      : `Sign in to ${label} locally, then try again.`;
  }
  if (code === 'connection_test_timeout') return `${label} did not respond within 60 seconds.`;
  if (code === 'connection_test_cancelled') return `${label} connection test was cancelled.`;
  if (code === 'connection_test_malformed') return `${label} returned an invalid response.`;
  if (code === 'connection_test_tools_used') return `${label} attempted to use tools during validation.`;
  if (code === 'connection_test_cleanup_failed') return `${label} validation cleanup did not settle safely.`;
  if (code === 'connection_test_failed') return `${label} could not complete the validation request.`;
  return fsbAgentBridgeFailureMessage(code);
}

async function fsbWaitForAgentBridgeReady() {
  for (let elapsed = 0;
    elapsed < FSB_NATIVE_WAKE_BRIDGE_TIMEOUT_MS;
    elapsed += FSB_NATIVE_WAKE_BRIDGE_POLL_MS) {
    if (fsbNativeWakeBridgeReady()) return true;
    await new Promise((resolve) => setTimeout(resolve, FSB_NATIVE_WAKE_BRIDGE_POLL_MS));
  }
  return fsbNativeWakeBridgeReady();
}

function fsbEnsureAgentBridgeReady(intentId = null) {
  if (fsbNativeWakeBridgeReady()) {
    return Promise.resolve(Object.freeze({ ok: true }));
  }
  if (fsbAgentBridgeReadyAttempt) {
    if (intentId && fsbAgentBridgeReadyAttempt.attemptId) {
      fsbBroadcastNativeWakeChecking(fsbAgentBridgeReadyAttempt.attemptId, intentId);
    }
    return fsbAgentBridgeReadyAttempt.promise;
  }

  const wakeController = globalThis.FsbNativeHostWake;
  if (!wakeController || typeof wakeController.ensureBootstrap !== 'function') {
    return Promise.resolve(fsbAgentBridgeFailure('native_host_missing'));
  }

  let bootstrapPromise;
  try {
    bootstrapPromise = wakeController.ensureBootstrap();
  } catch (_error) {
    return Promise.resolve(fsbAgentBridgeFailure('native_host_unavailable'));
  }
  const attemptId = bootstrapPromise
    && typeof bootstrapPromise.attemptId === 'string'
    && FSB_NATIVE_WAKE_ID_PATTERN.test(bootstrapPromise.attemptId)
    ? bootstrapPromise.attemptId
    : null;
  if (intentId && attemptId) fsbBroadcastNativeWakeChecking(attemptId, intentId);

  const work = (async () => {
    let bootstrapResult;
    let pairingCode = '';
    try {
      bootstrapResult = await bootstrapPromise;
      if (
        !bootstrapResult
        || bootstrapResult.ok !== true
        || typeof bootstrapResult.pairingCode !== 'string'
      ) {
        const nativeMissing = typeof wakeController.getPresence === 'function'
          && wakeController.getPresence() === 'absent';
        const reason = bootstrapResult && typeof bootstrapResult.reason === 'string'
          ? bootstrapResult.reason
          : (nativeMissing ? 'native_host_missing' : 'native_host_unavailable');
        return fsbAgentBridgeFailure(reason);
      }
      pairingCode = bootstrapResult.pairingCode;
      bootstrapResult = null;
      await chrome.storage.session.set({
        [FSB_MCP_BRIDGE_PAIRING_KEY]: {
          pairingCode: pairingCode,
          storedAt: Date.now()
        }
      });
      pairingCode = '';
    } catch (_error) {
      pairingCode = '';
      return fsbAgentBridgeFailure('bridge_bootstrap_failed');
    }

    if (
      typeof mcpBridgeClient === 'undefined'
      || !mcpBridgeClient
      || typeof mcpBridgeClient.reloadPairingAndReconnect !== 'function'
    ) {
      return fsbAgentBridgeFailure('bridge_unavailable');
    }

    for (let readinessAttempt = 0; readinessAttempt < 2; readinessAttempt += 1) {
      try {
        await mcpBridgeClient.reloadPairingAndReconnect();
      } catch (_error) {
        // The bounded readiness check below decides whether one retry is needed.
      }
      armMcpBridge(readinessAttempt === 0 ? 'native-host-bootstrap' : 'native-host-bootstrap-retry');
      if (await fsbWaitForAgentBridgeReady()) {
        try {
          await fsbRefreshMcpCompatibility();
        } catch (_error) {
          // Preflight or the connection-test request returns the bounded provider failure.
        }
        return Object.freeze({ ok: true });
      }
    }
    return fsbAgentBridgeFailure('bridge_not_ready');
  })();

  let tracked;
  tracked = work.finally(() => {
    if (fsbAgentBridgeReadyAttempt && fsbAgentBridgeReadyAttempt.promise === tracked) {
      fsbAgentBridgeReadyAttempt = null;
    }
  });
  fsbAgentBridgeReadyAttempt = Object.freeze({
    attemptId: attemptId,
    promise: tracked
  });
  return tracked;
}

async function fsbEnsureConfiguredAgentBridgeReady() {
  const config = await fsbReadAuthoritativeProviderConfig();
  if (config.providerKind !== 'agent') return Object.freeze({ ok: true });
  return fsbEnsureAgentBridgeReady();
}

async function fsbDelegationTaskDigest(task) {
  if (typeof task !== 'string' || task.trim().length === 0 || task.length > 200000) {
    throw new Error('invalid delegation task');
  }
  if (!globalThis.crypto || !globalThis.crypto.subtle || typeof TextEncoder !== 'function') {
    throw new Error('delegation digest is unavailable');
  }
  const bytes = await globalThis.crypto.subtle.digest('SHA-256', new TextEncoder().encode(task));
  return Array.from(new Uint8Array(bytes), (value) => value.toString(16).padStart(2, '0')).join('');
}

function fsbDelegationFailure(code, snapshot) {
  return { ok: false, code, snapshot: snapshot || null };
}

function fsbDelegationTrustFailure(code) {
  if (code === 'unsupported_provider') return { ok: false, code: 'unsupported_provider' };
  if (typeof code === 'string' && code.indexOf('storage') !== -1) {
    return { ok: false, code: 'trust_storage_failed' };
  }
  return { ok: false, code: 'trust_challenge_invalid' };
}

function fsbDelegationBridgePreflightFailure(originalResult, bridgeReady) {
  if (!originalResult
      || originalResult.ok !== false
      || (originalResult.code !== 'agent_offline'
        && originalResult.code !== 'agent_unpaired')) {
    return originalResult;
  }
  const readinessCode = bridgeReady && typeof bridgeReady.code === 'string'
    ? bridgeReady.code
    : '';
  const code = readinessCode === 'native_host_missing'
    || readinessCode === 'extension_origin_mismatch'
    || readinessCode === 'bridge_session_unavailable'
    ? readinessCode
    : 'agent_offline';
  return {
    ok: false,
    code,
    providerId: originalResult.providerId,
    providerLabel: originalResult.providerLabel
  };
}

async function fsbDelegationPreflightCommand(request) {
  const hasIntentId = !!request
    && typeof request === 'object'
    && Object.prototype.hasOwnProperty.call(request, 'intentId');
  const expectedKeys = hasIntentId ? ['intentId', 'task', 'type'] : ['task', 'type'];
  if (!fsbDelegationHasExactKeys(request, expectedKeys)
      || typeof request.task !== 'string'
      || request.task.trim().length === 0
      || (hasIntentId && (typeof request.intentId !== 'string'
        || !FSB_NATIVE_WAKE_ID_PATTERN.test(request.intentId)))) {
    return { ok: false, code: 'invalid_request' };
  }
  let authority;
  try {
    authority = await fsbDelegationPreflightResult();
  } catch (_error) {
    return { ok: false, code: 'agent_offline', providerId: '', providerLabel: 'Selected provider' };
  }
  const originalResult = authority.result;
  if (originalResult && originalResult.ok === true) return originalResult;
  if (!authority.config || authority.config.providerKind !== 'agent') return originalResult;
  let bridgeReady;
  try {
    bridgeReady = await fsbEnsureAgentBridgeReady(hasIntentId ? request.intentId : null);
  } catch (_error) {
    return fsbDelegationBridgePreflightFailure(originalResult, null);
  }
  if (!bridgeReady || bridgeReady.ok !== true) {
    return fsbDelegationBridgePreflightFailure(originalResult, bridgeReady);
  }
  try {
    authority = await fsbDelegationPreflightResult();
    authority = await fsbRefreshDelegationAuthorityIfNeeded(authority);
    return authority.result;
  } catch (_error) {
    return originalResult;
  }
}

async function fsbDelegationConsentCommand(request) {
  if (!fsbDelegationHasExactKeys(request, ['task', 'type'])
      || typeof request.task !== 'string'
      || request.task.trim().length === 0) {
    return { ok: false, code: 'invalid_request' };
  }
  try {
    const readiness = await fsbEnsureConfiguredAgentBridgeReady();
    if (!readiness || readiness.ok !== true) {
      return { ok: false, code: 'agent_offline', providerId: '', providerLabel: 'Selected provider' };
    }
  } catch (_error) {
    return { ok: false, code: 'agent_offline', providerId: '', providerLabel: 'Selected provider' };
  }
  let authority;
  try {
    authority = await fsbDelegationPreflightResult();
    authority = await fsbRefreshDelegationAuthorityIfNeeded(authority);
  } catch (_error) {
    return { ok: false, code: 'agent_offline', providerId: '', providerLabel: 'Selected provider' };
  }
  if (!authority.result.ok || authority.result.kind !== 'agent') return authority.result;
  const trusted = await globalThis.FsbDelegationConsent.getTrusted(authority.result.providerId);
  if (trusted) {
    return {
      ok: true,
      providerId: authority.result.providerId,
      providerLabel: authority.result.providerLabel,
      trusted: true,
      challengeId: null,
      expiresAt: null
    };
  }
  let taskDigest;
  try {
    taskDigest = await fsbDelegationTaskDigest(request.task);
  } catch (_error) {
    return { ok: false, code: 'invalid_request' };
  }
  const issued = await globalThis.FsbDelegationConsent.issueChallenge({
    acceptedIdentity: authority.result.acceptedIdentity,
    taskDigest
  });
  if (!issued || issued.ok !== true) {
    return { ok: false, code: 'consent_required' };
  }
  return {
    ok: true,
    providerId: authority.result.providerId,
    providerLabel: authority.result.providerLabel,
    trusted: false,
    challengeId: issued.challengeId,
    expiresAt: issued.expiresAt
  };
}

async function fsbDelegationSetTrustCommand(request) {
  if (!fsbDelegationHasExactKeys(request, ['challengeId', 'providerId', 'trusted', 'type'])
      || typeof request.challengeId !== 'string'
      || request.trusted !== true) {
    return { ok: false, code: 'trust_challenge_invalid' };
  }
  const canonical = globalThis.FsbDelegationProviders;
  if (!canonical
      || typeof canonical.isShippedId !== 'function'
      || !canonical.isShippedId(request.providerId)) {
    return { ok: false, code: 'unsupported_provider' };
  }
  let authority;
  try {
    authority = await fsbDelegationPreflightResult();
    authority = await fsbRefreshDelegationAuthorityIfNeeded(authority);
  } catch (_error) {
    return { ok: false, code: 'trust_provider_changed' };
  }
  if (!authority.result.ok
      || authority.result.kind !== 'agent'
      || authority.result.providerId !== request.providerId) {
    return {
      ok: false,
      code: authority.result && authority.result.code === 'unsupported_provider'
        ? 'unsupported_provider'
        : 'trust_provider_changed'
    };
  }
  const result = await globalThis.FsbDelegationConsent.writeTrustFromChallenge({
    challengeId: request.challengeId,
    acceptedIdentity: authority.result.acceptedIdentity,
    trusted: true
  });
  return result && result.ok === true
    ? { ok: true, providerId: request.providerId, trusted: true }
    : fsbDelegationTrustFailure(result && result.code);
}

async function fsbDelegationClearTrustCommand(request) {
  const canonical = globalThis.FsbDelegationProviders;
  if (!fsbDelegationHasExactKeys(request, ['providerId', 'type'])
      || !canonical
      || typeof canonical.isShippedId !== 'function'
      || !canonical.isShippedId(request.providerId)) {
    return { ok: false, code: 'unsupported_provider' };
  }
  const result = await globalThis.FsbDelegationConsent.clearTrusted({
    providerId: request.providerId
  });
  return result && result.ok === true
    ? { ok: true, providerId: request.providerId, trusted: false }
    : fsbDelegationTrustFailure(result && result.code);
}

const FSB_AGENT_PROTOCOL_DRIFT_SEEN_LIMIT = 512;
const fsbAgentProtocolDriftSeenDelegationIds = new Set();
const FSB_AGENT_PROTOCOL_DRIFT_DETAIL_KEYS = Object.freeze([
  'adapterId', 'eventIndex', 'expected', 'issuePaths', 'profileVersion', 'reason'
]);
const FSB_AGENT_PROTOCOL_DRIFT_LEGACY_KEYS = Object.freeze([
  'adapterId', 'expected', 'observed'
]);

function fsbReadExactAgentProtocolDriftRecord(value, expectedKeys) {
  try {
    if (!value || typeof value !== 'object' || Array.isArray(value)
        || Object.getPrototypeOf(value) !== Object.prototype) return null;
    const keys = Reflect.ownKeys(value);
    if (keys.length !== expectedKeys.length) return null;
    const record = Object.create(Object.prototype);
    for (const key of expectedKeys) {
      if (!keys.includes(key)) return null;
      const descriptor = Object.getOwnPropertyDescriptor(value, key);
      if (!descriptor
          || descriptor.enumerable !== true
          || !Object.prototype.hasOwnProperty.call(descriptor, 'value')) return null;
      record[key] = descriptor.value;
    }
    return keys.every((key) => typeof key === 'string' && expectedKeys.includes(key))
      ? record
      : null;
  } catch (_error) {
    return null;
  }
}

function fsbReadAgentProtocolDriftDataProperty(value, key) {
  try {
    if (!value || typeof value !== 'object' || Array.isArray(value)
        || Object.getPrototypeOf(value) !== Object.prototype) return null;
    const descriptor = Object.getOwnPropertyDescriptor(value, key);
    if (!descriptor
        || descriptor.enumerable !== true
        || !Object.prototype.hasOwnProperty.call(descriptor, 'value')) return null;
    return { value: descriptor.value };
  } catch (_error) {
    return null;
  }
}

function fsbProjectAgentProtocolDriftDetail(finalResult) {
  try {
    const terminalProperty = fsbReadAgentProtocolDriftDataProperty(finalResult, 'terminal');
    const terminal = terminalProperty && terminalProperty.value;
    const codeProperty = fsbReadAgentProtocolDriftDataProperty(terminal, 'code');
    const detailProperty = fsbReadAgentProtocolDriftDataProperty(terminal, 'detail');
    if (!codeProperty
        || codeProperty.value !== 'agent_protocol_drift'
        || !detailProperty) return null;

    const detail = detailProperty.value;
    const current = fsbReadExactAgentProtocolDriftRecord(
      detail,
      FSB_AGENT_PROTOCOL_DRIFT_DETAIL_KEYS
    );
    if (current) return current;

    const legacy = fsbReadExactAgentProtocolDriftRecord(
      detail,
      FSB_AGENT_PROTOCOL_DRIFT_LEGACY_KEYS
    );
    const profileProperty = fsbReadAgentProtocolDriftDataProperty(terminal, 'profileVersion');
    if (!legacy
        || !profileProperty) return null;
    const projected = Object.create(Object.prototype);
    projected.adapterId = legacy.adapterId;
    projected.profileVersion = profileProperty.value;
    projected.reason = legacy.observed;
    projected.expected = legacy.expected;
    projected.eventIndex = 1;
    projected.issuePaths = Array.from([]);
    return projected;
  } catch (_error) {
    return null;
  }
}

function fsbReportAgentProtocolDriftOnce(delegationId, finalResult, runContext) {
  try {
    if (typeof delegationId !== 'string'
        || delegationId.length === 0
        || fsbAgentProtocolDriftSeenDelegationIds.has(delegationId)
        || !runContext
        || typeof runContext !== 'object') {
      return false;
    }

    const diagnostics = globalThis.FsbAgentProtocolDriftDiagnostics;
    const validate = diagnostics && diagnostics.validateAgentProtocolDriftDetail;
    const report = diagnostics && diagnostics.reportAgentProtocolDrift;
    if (typeof validate !== 'function' || typeof report !== 'function') return false;

    const projected = fsbProjectAgentProtocolDriftDetail(finalResult);
    const safeDetail = projected && validate.call(diagnostics, projected);
    if (!safeDetail
        || safeDetail.adapterId !== runContext.providerId
        || safeDetail.profileVersion !== runContext.profileVersion) return false;

    if (fsbAgentProtocolDriftSeenDelegationIds.size >= FSB_AGENT_PROTOCOL_DRIFT_SEEN_LIMIT) {
      const oldest = fsbAgentProtocolDriftSeenDelegationIds.values().next();
      if (!oldest.done) fsbAgentProtocolDriftSeenDelegationIds.delete(oldest.value);
    }
    fsbAgentProtocolDriftSeenDelegationIds.add(delegationId);

    try {
      report.call(diagnostics, safeDetail);
    } catch (_error) {
      // Diagnostics are observational and cannot affect terminal settlement.
    }
    return true;
  } catch (_error) {
    return false;
  }
}

function fsbDelegationTerminalCode(value) {
  if (value === 'ext_request_timeout' || value === 'bridge_topology_changed') {
    return 'route_lost';
  }
  if (value === 'runtime_cleanup_failed') return 'tree_unsettled';
  const allowed = new Set([
    'cancelled', 'route_lost', 'agent_protocol_drift', 'tree_unsettled',
    'sandbox_unavailable', 'capability_missing', 'isolation_unavailable', 'binary_changed',
    'hold_expired', 'daemon_restart_lost_run', 'provider_error', 'agent_failed'
  ]);
  return typeof value === 'string' && allowed.has(value) ? value : 'agent_failed';
}

// The delegated CLI's final answer rides on the normalized result payload. Read
// only that one string, and only for a completed run, so a provider error's prose
// is never forwarded. The descriptor read keeps a getter on the payload inert.
function fsbDelegationAnswerFromFinal(code, finalResult) {
  if (code !== 'completed') return null;
  try {
    const terminal = finalResult && finalResult.terminal;
    if (!terminal || terminal.type !== 'result') return null;
    const payload = terminal.payload;
    if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return null;
    const descriptor = Object.getOwnPropertyDescriptor(payload, 'result');
    if (!descriptor || !Object.prototype.hasOwnProperty.call(descriptor, 'value')) return null;
    return typeof descriptor.value === 'string' ? descriptor.value : null;
  } catch (_error) {
    return null;
  }
}

// The supervisor already knows exactly which start gate refused a run and puts
// that code on the diagnostic terminal it settles delegate.start with. Read it
// back through a closed roster so a rejected start can name its own cause
// instead of collapsing every gate into one opaque card. Unknown codes stay out.
function fsbDelegationStartRejectionDetail(finalResult) {
  try {
    if (!finalResult || typeof finalResult !== 'object' || Array.isArray(finalResult)) return null;
    const terminal = fsbDelegationReadExactOwnDataRecord(
      finalResult,
      ['delegationId', 'status', 'terminal'],
      false
    );
    if (!terminal || terminal.status !== 'failed') return null;
    const diagnostic = terminal.terminal;
    if (!diagnostic || typeof diagnostic !== 'object' || Array.isArray(diagnostic)) return null;
    const descriptor = Object.getOwnPropertyDescriptor(diagnostic, 'code');
    if (!descriptor
        || descriptor.enumerable !== true
        || !Object.prototype.hasOwnProperty.call(descriptor, 'value')) return null;
    return FSB_DELEGATION_START_REJECTION_DETAILS.has(descriptor.value)
      ? descriptor.value
      : null;
  } catch (_error) {
    return null;
  }
}

function fsbDelegationStartRejected(detail) {
  return typeof detail === 'string' && FSB_DELEGATION_START_REJECTION_DETAILS.has(detail)
    ? { ok: false, code: 'start_rejected', snapshot: null, detail }
    : fsbDelegationFailure('start_rejected', null);
}

function fsbLogDelegationStartRejected(providerId, stage, detail) {
  try {
    if (typeof automationLogger === 'undefined'
        || !automationLogger
        || typeof automationLogger.info !== 'function') return false;
    automationLogger.info('Delegation start rejected', {
      phase: 'delegation-start-rejected',
      providerId: typeof providerId === 'string' ? providerId : null,
      stage,
      terminalCode: typeof detail === 'string' ? detail : null
    });
    return true;
  } catch (_error) {
    return false;
  }
}

function fsbLogDelegationStartPreflight(code) {
  try {
    if (typeof automationLogger === 'undefined'
        || !automationLogger
        || typeof automationLogger.info !== 'function') return false;
    automationLogger.info('Delegation start preflight refused', {
      phase: 'delegation-start-preflight',
      preflightCode: typeof code === 'string' ? code : null
    });
    return true;
  } catch (_error) {
    return false;
  }
}

function fsbLogDelegationTerminalSettlement(delegationId, code, finalResult, runContext) {
  try {
    if (typeof automationLogger === 'undefined'
        || !automationLogger
        || typeof automationLogger.info !== 'function') return false;
    const supervisorStatus = finalResult
      && (finalResult.status === 'succeeded'
        || finalResult.status === 'failed'
        || finalResult.status === 'cancelled')
      ? finalResult.status
      : 'transport_error';
    automationLogger.info('Delegation run settled', {
      phase: 'delegation-terminal',
      delegationId,
      providerId: runContext.providerId,
      profileVersion: runContext.profileVersion,
      supervisorStatus,
      terminalCode: code
    });
    return true;
  } catch (_error) {
    return false;
  }
}

async function fsbSettleDelegationFromFinal(delegationId, finalResult, transportError) {
  const controller = globalThis.fsbDelegationControllerInstance;
  if (!controller) {
    fsbDelegationRunContexts.delete(delegationId);
    if (globalThis.FsbDelegationTabSeed) globalThis.FsbDelegationTabSeed.forget(delegationId);
    return;
  }
  let snapshot;
  try { snapshot = controller.getSnapshot(delegationId); } catch (_error) {
    fsbDelegationRunContexts.delete(delegationId);
    if (globalThis.FsbDelegationTabSeed) globalThis.FsbDelegationTabSeed.forget(delegationId);
    return;
  }
  if (!snapshot || snapshot.terminal) {
    fsbDelegationRunContexts.delete(delegationId);
    if (globalThis.FsbDelegationTabSeed) globalThis.FsbDelegationTabSeed.forget(delegationId);
    return;
  }
  const runContext = fsbDelegationRunContexts.get(delegationId) || null;
  if (!runContext) return;

  let code = transportError && transportError.code
    ? fsbDelegationTerminalCode(transportError.code)
    : null;
  if (!code && finalResult && finalResult.status === 'succeeded') code = 'completed';
  if (!code && finalResult && finalResult.status === 'cancelled') code = 'cancelled';
  // A normalized provider result with is_error=true is distinct from a
  // transport/protocol failure. Persist only this closed classification;
  // never copy the provider's raw result payload into browser state.
  if (!code
      && finalResult
      && finalResult.status === 'failed'
      && finalResult.terminal
      && finalResult.terminal.type === 'result'
      && finalResult.terminal.payload
      && finalResult.terminal.payload.is_error === true) {
    code = 'provider_error';
  }
  if (!code && finalResult && finalResult.terminal && finalResult.terminal.type === 'diagnostic') {
    code = fsbDelegationTerminalCode(finalResult.terminal.code);
  }
  if (!code) code = 'agent_failed';
  const answer = fsbDelegationAnswerFromFinal(code, finalResult);

  try {
    await controller.acceptEvent({
      delegationId,
      event: { type: 'terminal', sessionId: null, payload: {} },
      context: {
        timestamp: Date.now(),
        terminalCode: code,
        treeSettled: !transportError && code !== 'tree_unsettled',
        acceptedIdentity: runContext.acceptedIdentity,
        ...(answer === null ? {} : { answer })
      }
    });
    if (code === 'completed' && globalThis.fsbTaskTokens) {
      const provider = runContext.acceptedIdentity.providerId === 'claude-code' ? 'anthropic' : 'grok';
      const usage = globalThis.fsbTaskTokens.normalize(provider, finalResult?.terminal?.payload?.usage);
      await globalThis.fsbTaskTokens.complete('delegate:'+delegationId, snapshot.entries.some(entry => entry.tool?.status === 'running' && typeof entry.tool.name === 'string' &&
        !/^(?:mcp__)?(?:plugin_fsb_fsb|fsb|user-fsb)__/.test(entry.tool.name)) ? 'mixed' : 'fsb_only', usage);
    }
    fsbLogDelegationTerminalSettlement(delegationId, code, finalResult, runContext);
    if (code === 'agent_protocol_drift') {
      fsbReportAgentProtocolDriftOnce(delegationId, finalResult, runContext);
    }
  } catch (_error) {
    // A streamed result or concurrent Stop may already have settled the exact
    // record. The controller remains the only terminal authority either way.
  } finally {
    fsbDelegationRunContexts.delete(delegationId);
    if (globalThis.FsbDelegationTabSeed) globalThis.FsbDelegationTabSeed.forget(delegationId);
  }
}

async function fsbDelegationStartCommand(request) {
  if (!fsbDelegationHasExactKeys(request, ['challengeId', 'task', 'type'])
      || (request.challengeId !== null && typeof request.challengeId !== 'string')
      || typeof request.task !== 'string'
      || request.task.trim().length === 0) {
    return fsbDelegationFailure('invalid_request', null);
  }

  // Taken before any await so a slow preflight or spawn cannot move it. Resolved
  // here rather than sent by the caller: this command never receives `sender`, so a
  // caller-supplied tab id could not be trust-checked.
  let originTabId = null;
  try {
    const originTabs = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
    const originTab = originTabs && originTabs[0];
    if (originTab && Number.isSafeInteger(originTab.id)) originTabId = originTab.id;
  } catch (_error) {
    originTabId = null;
  }

  try {
    const readiness = await fsbEnsureConfiguredAgentBridgeReady();
    if (!readiness || readiness.ok !== true) {
      return fsbDelegationFailure('preflight_failed', null);
    }
  } catch (_error) {
    return fsbDelegationFailure('preflight_failed', null);
  }

  let authority;
  try {
    authority = await fsbDelegationPreflightResult();
    authority = await fsbRefreshDelegationAuthorityIfNeeded(authority);
  } catch (_error) {
    return fsbDelegationFailure('preflight_failed', null);
  }
  if (!authority.result.ok
      || authority.result.kind !== 'agent') {
    fsbLogDelegationStartPreflight(authority.result.code);
    return fsbDelegationFailure('preflight_failed', null);
  }
  const selectedProvider = globalThis.FsbDelegationProviders.get(
    authority.result.providerId
  );
  if (!selectedProvider) return fsbDelegationFailure('preflight_failed', null);

  let taskDigest;
  try {
    taskDigest = await fsbDelegationTaskDigest(request.task);
  } catch (_error) {
    return fsbDelegationFailure('invalid_request', null);
  }
  const trusted = await globalThis.FsbDelegationConsent.getTrusted(selectedProvider.id);
  let challengeId = request.challengeId;
  if (trusted) {
    if (challengeId !== null) return fsbDelegationFailure('consent_invalid', null);
    const issued = await globalThis.FsbDelegationConsent.issueChallenge({
      acceptedIdentity: authority.result.acceptedIdentity,
      taskDigest
    });
    if (!issued || issued.ok !== true) return fsbDelegationFailure('consent_required', null);
    challengeId = issued.challengeId;
  } else if (typeof challengeId !== 'string' || challengeId.length === 0) {
    return fsbDelegationFailure('consent_required', null);
  }

  let currentAuthority;
  try {
    currentAuthority = await fsbDelegationPreflightResult();
    currentAuthority = await fsbRefreshDelegationAuthorityIfNeeded(currentAuthority);
  } catch (_error) {
    return fsbDelegationFailure('provider_changed', null);
  }
  if (!currentAuthority.result.ok
      || currentAuthority.result.kind !== 'agent'
      || currentAuthority.result.providerId !== authority.result.providerId) {
    return fsbDelegationFailure('provider_changed', null);
  }

  const consumed = await globalThis.FsbDelegationConsent.consumeChallenge({
    challengeId,
    acceptedIdentity: currentAuthority.result.acceptedIdentity,
    taskDigest
  });
  if (!consumed || consumed.ok !== true) {
    return fsbDelegationFailure(
      consumed && consumed.code === 'challenge_not_found' ? 'consent_required' : 'consent_invalid',
      null
    );
  }
  const consumedIdentity = fsbDelegationAcceptedIdentity(consumed.acceptedIdentity);
  if (!consumedIdentity
      || !fsbDelegationSameAcceptedIdentity(
        consumedIdentity,
        currentAuthority.result.acceptedIdentity
      )) {
    return fsbDelegationFailure('provider_changed', null);
  }

  let controller = null;
  let resolveAccepted;
  let rejectAccepted;
  const acceptedPromise = new Promise((resolve, reject) => {
    resolveAccepted = resolve;
    rejectAccepted = reject;
  });
  let finalPromise;
  try {
    finalPromise = mcpBridgeClient.sendExtRequest(
      'delegate.start',
      { acceptedIdentity: consumedIdentity, task: request.task },
      {
        async onEvent(eventName, payload) {
          if (eventName !== 'delegation.started') return;
          const started = fsbDelegationReadExactOwnDataRecord(
            payload,
            ['acceptedIdentity', 'delegationId'],
            false
          );
          const echoedIdentity = started
            ? fsbDelegationAcceptedIdentity(started.acceptedIdentity)
            : null;
          if (!started
              || !echoedIdentity
              || !fsbDelegationSameAcceptedIdentity(echoedIdentity, consumedIdentity)
              || typeof started.delegationId !== 'string'
              || !FSB_DELEGATION_GENERATION_PATTERN.test(started.delegationId)) {
            const error = new Error('missing server delegation id');
            rejectAccepted(error);
            throw error;
          }
          const runContext = fsbDelegationCreateRunContext(echoedIdentity);
          if (!runContext || fsbDelegationRunContexts.has(started.delegationId)) {
            const error = new Error('delegation run context is invalid');
            rejectAccepted(error);
            throw error;
          }
          try {
            controller = (await bootstrapDelegationController()).controller;
            const startedRun = await controller.start({
              delegationId: started.delegationId,
              acceptedIdentity: echoedIdentity,
              connection: 'connected'
            });
            if (!startedRun || startedRun.ok !== true) {
              throw new Error('delegation controller rejected start');
            }
            await globalThis.fsbTaskTokens?.openDelegation(started.delegationId,
              echoedIdentity.providerId === 'claude-code' ? 'Claude' : 'Grok');
            fsbDelegationRunContexts.set(started.delegationId, runContext);
            if (originTabId !== null && globalThis.FsbDelegationTabSeed) {
              globalThis.FsbDelegationTabSeed.reserve({
                delegationId: started.delegationId,
                tabId: originTabId
              });
            }
          } catch (error) {
            fsbDelegationRunContexts.delete(started.delegationId);
            if (globalThis.FsbDelegationTabSeed) globalThis.FsbDelegationTabSeed.forget(started.delegationId);
            rejectAccepted(error);
            throw error;
          }
          resolveAccepted(started.delegationId);
        }
      }
    );
  } catch (error) {
    fsbLogDelegationStartRejected(authority.result.providerId, 'transport', null);
    return fsbDelegationFailure('start_rejected', null);
  }

  let settledBeforeAcceptance = null;
  const rejectedBeforeAcceptance = finalPromise.then(
    (result) => {
      settledBeforeAcceptance = result;
      throw new Error('delegate.start completed without acceptance');
    },
    (error) => { throw error; }
  );
  let delegationId;
  try {
    delegationId = await Promise.race([acceptedPromise, rejectedBeforeAcceptance]);
  } catch (_error) {
    const detail = fsbDelegationStartRejectionDetail(settledBeforeAcceptance);
    fsbLogDelegationStartRejected(authority.result.providerId, 'supervisor', detail);
    return fsbDelegationStartRejected(detail);
  }

  finalPromise.then(
    (result) => fsbSettleDelegationFromFinal(delegationId, result, null),
    (error) => fsbSettleDelegationFromFinal(delegationId, null, error)
  ).catch(() => {});
  if (!controller) {
    fsbLogDelegationStartRejected(authority.result.providerId, 'controller', null);
    return fsbDelegationFailure('start_rejected', null);
  }
  const acceptedSnapshot = controller.getSnapshot(delegationId);
  if (acceptedSnapshot) {
    await fsbReconcileDelegationSnapshots(controller, [acceptedSnapshot]);
  }
  const snapshot = controller.getSnapshot(delegationId);
  if (!snapshot) {
    fsbDelegationRunContexts.delete(delegationId);
    if (globalThis.FsbDelegationTabSeed) globalThis.FsbDelegationTabSeed.forget(delegationId);
    fsbLogDelegationStartRejected(authority.result.providerId, 'snapshot', null);
    return fsbDelegationFailure('start_rejected', null);
  }
  return { ok: true, snapshot };
}

function fsbDelegationMapLifecycleFailure(operation, result) {
  const code = result && result.code;
  if (code === 'invalid_transition' || code === 'already_terminal') return 'invalid_state';
  if (code === 'unknown_delegation' || code === 'invalid_delegation_id') return 'delegation_mismatch';
  if (code === 'delegation_binding_rejected' || code === 'active_tab_not_owned') return 'mapping_unavailable';
  if (operation === 'take') {
    return code && code.indexOf('lease') !== -1 ? 'hold_lease_failed' : 'hold_failed';
  }
  if (operation === 'resume') {
    return code === 'resume_ownership_lost' || code === 'hold_expired'
      ? 'resume_ownership_lost'
      : 'resume_failed';
  }
  return code && code.indexOf('persistence') !== -1 ? 'persistence_failed' : 'stop_failed';
}

async function fsbDelegationLifecycleCommand(request, operation) {
  if (!fsbDelegationHasExactKeys(request, ['delegationId', 'type'])
      || typeof request.delegationId !== 'string'
      || request.delegationId.length === 0) {
    return fsbDelegationFailure('invalid_request', null);
  }
  let controller;
  try { controller = (await bootstrapDelegationController()).controller; } catch (_error) {
    return fsbDelegationFailure(operation === 'stop' ? 'stop_failed' : operation === 'resume' ? 'resume_failed' : 'hold_failed', null);
  }
  const before = controller.getSnapshot(request.delegationId);
  if (!before) return fsbDelegationFailure('delegation_mismatch', null);
  let result;
  try {
    if (operation === 'take') result = await controller.takeControl({ delegationId: request.delegationId });
    else if (operation === 'resume') result = await controller.resume({ delegationId: request.delegationId });
    else result = await controller.stop({ delegationId: request.delegationId });
  } catch (error) {
    return fsbDelegationFailure(
      fsbDelegationMapLifecycleFailure(operation, { code: error && error.code }),
      controller.getSnapshot(request.delegationId) || before
    );
  }
  try {
    await controller.refreshActiveTab({ delegationId: request.delegationId });
  } catch (_error) {
    // Active-tab eligibility is presentation authority, not lifecycle
    // settlement. A failed refresh hides contextual controls by leaving the
    // canonical snapshot fail-closed; it never changes the operation result.
  }
  const refreshed = controller.getSnapshot(request.delegationId);
  if (!result || result.ok !== true) {
    return fsbDelegationFailure(
      fsbDelegationMapLifecycleFailure(operation, result),
      refreshed || (result && result.snapshot) || before
    );
  }
  return { ok: true, snapshot: refreshed || result.snapshot };
}

async function fsbDelegationSnapshotCommand(request) {
  if (!fsbDelegationHasExactKeys(request, ['delegationId', 'type'])
      || (request.delegationId !== null && typeof request.delegationId !== 'string')) {
    return fsbDelegationFailure('invalid_request', null);
  }
  let boot;
  try { boot = await bootstrapDelegationController(); } catch (_error) {
    return fsbDelegationFailure('persistence_failed', null);
  }
  if (request.delegationId === null) return { ok: true, snapshot: null };
  const before = boot.controller.getSnapshot(request.delegationId);
  if (before) await fsbReconcileDelegationSnapshots(boot.controller, [before]);
  if (before) {
    try {
      await boot.controller.refreshActiveTab({ delegationId: request.delegationId });
    } catch (_error) {
      // The controller owns the fail-closed activeTab field. Snapshot reads
      // remain available even if the browser cannot resolve an active tab.
    }
  }
  const snapshot = boot.controller.getSnapshot(request.delegationId);
  return snapshot
    ? { ok: true, snapshot }
    : fsbDelegationFailure('delegation_mismatch', null);
}

function fsbHandleDelegationCommand(request) {
  if (globalThis.FsbPlatform?.caps?.builtInAI === false &&
      typeof request?.type === 'string' && request.type.startsWith('FSB_DELEGATION_')) {
    return Promise.resolve(globalThis.FsbPlatform.aiUnavailable());
  }
  switch (request && request.type) {
    case 'FSB_DELEGATION_PREFLIGHT': return fsbDelegationPreflightCommand(request);
    case 'FSB_DELEGATION_CONSENT': return fsbDelegationConsentCommand(request);
    case 'FSB_DELEGATION_SET_TRUST': return fsbDelegationSetTrustCommand(request);
    case 'FSB_DELEGATION_CLEAR_TRUST': return fsbDelegationClearTrustCommand(request);
    case 'FSB_DELEGATION_START': return fsbDelegationStartCommand(request);
    case 'FSB_DELEGATION_TAKE_CONTROL': return fsbDelegationLifecycleCommand(request, 'take');
    case 'FSB_DELEGATION_RESUME': return fsbDelegationLifecycleCommand(request, 'resume');
    case 'FSB_DELEGATION_STOP': return fsbDelegationLifecycleCommand(request, 'stop');
    case 'FSB_DELEGATION_SNAPSHOT': return fsbDelegationSnapshotCommand(request);
    default: return null;
  }
}

function fsbDelegationEventContext(delegationId, event) {
  const runContext = fsbDelegationRunContexts.get(delegationId) || null;
  if (!runContext) return null;
  return {
    timestamp: Date.now(),
    acceptedIdentity: runContext.acceptedIdentity
  };
}

async function fsbObserveDelegationBridgeEvent(bridgeEvent) {
  const bridgeRecord = fsbDelegationReadExactOwnDataRecord(
    bridgeEvent,
    ['event', 'id', 'method', 'payload'],
    false
  );
  if (!bridgeRecord || bridgeRecord.method !== 'delegate.start') {
    return;
  }

  if (bridgeRecord.event === 'delegation.started') {
    const payload = fsbDelegationReadExactOwnDataRecord(
      bridgeRecord.payload,
      ['acceptedIdentity', 'delegationId'],
      false
    );
    const acceptedIdentity = payload
      ? fsbDelegationAcceptedIdentity(payload.acceptedIdentity)
      : null;
    if (!payload
        || !acceptedIdentity
        || typeof payload.delegationId !== 'string'
        || !FSB_DELEGATION_GENERATION_PATTERN.test(payload.delegationId)) {
      throw new Error('delegation.started payload is invalid');
    }
    // Request-bound onEvent acceptance compares this identity with consumed
    // consent before it boots or persists controller state.
    return;
  }

  if (bridgeRecord.event !== 'delegation.event') return;
  const controller = globalThis.fsbDelegationControllerInstance;
  if (!controller) throw new Error('delegation controller is unavailable');
  const payload = bridgeRecord.payload;
  if (!fsbDelegationHasExactKeys(payload, ['delegationId', 'event'])
      || typeof payload.delegationId !== 'string'
      || !fsbDelegationHasExactKeys(payload.event, ['payload', 'sessionId', 'type'])) {
    throw new Error('delegation.event payload is invalid');
  }
  const context = fsbDelegationEventContext(payload.delegationId, payload.event);
  if (!context) throw new Error('delegation run context is unavailable');
  try {
    await controller.acceptEvent({
      delegationId: payload.delegationId,
      event: payload.event,
      context
    });
  } finally {
    if (payload.event.type === 'terminal') {
      fsbDelegationRunContexts.delete(payload.delegationId);
      if (globalThis.FsbDelegationTabSeed) globalThis.FsbDelegationTabSeed.forget(payload.delegationId);
    }
  }
}

function fsbObserveDelegationConnection(connection) {
  if (!connection || (connection.state !== 'connected' && connection.state !== 'disconnected')) {
    return Promise.resolve();
  }
  const connectionEpoch = ++fsbDelegationConnectionEpoch;
  if (fsbDelegationActiveIds.size > 0) {
    mcpBridgeClient.setDelegationAuthorityReady(false);
  } else if (connection.state === 'connected') {
    mcpBridgeClient.setDelegationAuthorityReady(true);
  }
  fsbDelegationConnectionTail = fsbDelegationConnectionTail.catch(() => {}).then(async () => {
    const controller = globalThis.fsbDelegationControllerInstance;
    if (!controller) return;
    const snapshots = [];
    for (const delegationId of Array.from(fsbDelegationActiveIds)) {
      let snapshot = null;
      try { snapshot = controller.getSnapshot(delegationId); } catch (_error) { /* stale id */ }
      if (!snapshot || snapshot.terminal) {
        fsbDelegationActiveIds.delete(delegationId);
      } else {
        snapshots.push(snapshot);
      }
    }
    if (snapshots.length === 0) {
      if (connectionEpoch === fsbDelegationConnectionEpoch) {
        mcpBridgeClient.setDelegationAuthorityReady(true);
      }
      return;
    }
    if (connection.state === 'connected') {
      const reconciled = await fsbReconcileDelegationSnapshots(controller, snapshots);
      const latestConnection = mcpBridgeClient.getDelegationConnectionSnapshot();
      if (connectionEpoch === fsbDelegationConnectionEpoch) {
        const ready = reconciled === true
          && latestConnection
          && latestConnection.state === 'connected';
        mcpBridgeClient.setDelegationAuthorityReady(ready);
      }
      return;
    }
    for (const snapshot of snapshots) {
      try {
        await controller.reconcile({
          delegationId: snapshot.delegationId,
          connection: 'disconnected'
        });
      } catch (_error) { /* one stale record cannot block the remaining fanout */ }
    }
    if (connectionEpoch === fsbDelegationConnectionEpoch
        && fsbDelegationActiveIds.size === 0) {
      mcpBridgeClient.setDelegationAuthorityReady(true);
    }
  });
  return fsbDelegationConnectionTail;
}

async function bootstrapDelegationController() {
  if (fsbDelegationBootPromise) return fsbDelegationBootPromise;
  fsbDelegationBootPromise = (async () => {
    await bootstrapAgentRegistry();
    const registry = globalThis.fsbAgentRegistryInstance;
    if (!globalThis.FsbDelegationController
        || !globalThis.FsbDelegationEventStore
        || typeof mcpBridgeClient === 'undefined'
        || !mcpBridgeClient
        || typeof mcpBridgeClient.setInboundAuthorityReady !== 'function'
        || typeof mcpBridgeClient.isInboundAuthorityReady !== 'function'
        || typeof mcpBridgeClient.setDelegationAuthorityReady !== 'function'
        || typeof mcpBridgeClient.isDelegationAuthorityReady !== 'function') {
      throw new Error('delegation dependencies are unavailable');
    }
    if (!registry
        || typeof registry.getAgentForDelegation !== 'function'
        || typeof registry.listDelegationMappings !== 'function'
        || typeof registry.getDelegationReleaseReceipt !== 'function'
        || typeof registry.quarantineAuthority !== 'function') {
      const error = new Error('delegation registry authority is unavailable');
      error.code = 'delegation_binding_rejected';
      throw error;
    }
    if (globalThis.FsbPlatform?.caps?.builtInAI === false) {
      // Direct clients use the hydrated registry. Delegated identities from
      // older installs stay blocked, including after a worker restart.
      mcpBridgeClient.setDelegationAuthorityReady(false);
      mcpBridgeClient.setInboundAuthorityReady(true);
      return { controller: null };
    }
    mcpBridgeClient.setInboundAuthorityReady(false);
    mcpBridgeClient.setDelegationAuthorityReady(false);
    if (!globalThis.fsbDelegationControllerInstance) {
      globalThis.fsbDelegationControllerInstance = globalThis.FsbDelegationController.create({
        eventStore: globalThis.FsbDelegationEventStore,
        registry,
        cancel: ({ delegationId }) => mcpBridgeClient.sendExtRequest('delegate.cancel', { delegationId }),
        hold: ({ delegationId }) => mcpBridgeClient.sendExtRequest('delegate.hold', { delegationId }),
        resume: ({ delegationId }) => mcpBridgeClient.sendExtRequest('delegate.resume', { delegationId }),
        status: fsbReadDelegationStatus,
        loadGeneration: fsbLoadDelegationGeneration,
        saveGeneration: fsbSaveDelegationGeneration,
        clearGeneration: fsbClearDelegationGeneration,
        retainHeartbeat: (delegationId) => mcpBridgeClient.retainDelegationHeartbeat(delegationId),
        releaseHeartbeat: (delegationId) => mcpBridgeClient.releaseDelegationHeartbeat(delegationId),
        releaseVisualSessions: ({ delegationId, agentId }) => {
          if (typeof MCPVisualSessionLifecycleUtils === 'undefined'
              || typeof MCPVisualSessionLifecycleUtils.clearVisualSessionsForAgent !== 'function') {
            return false;
          }
          Promise.resolve(
            MCPVisualSessionLifecycleUtils.clearVisualSessionsForAgent(agentId, { reason: 'delegation_terminal' })
          ).then((result) => {
            if (typeof automationLogger === 'undefined' || !automationLogger) return;
            automationLogger.info('Delegation visual overlay cleared', {
              phase: 'delegation-visual-clear',
              delegationId,
              agentId,
              cleared: result && Number.isFinite(result.cleared) ? result.cleared : 0
            });
          }).catch(() => {});
          return true;
        },
        getConnectionSnapshot: () => mcpBridgeClient.getDelegationConnectionSnapshot(),
        getActiveTab: async () => {
          const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
          const active = Array.isArray(tabs) && tabs.length === 1 ? tabs[0] : null;
          return active && Number.isSafeInteger(active.id) ? { tabId: active.id } : null;
        },
        getLiveTabIds: async ({ tabIds }) => {
          if (!Array.isArray(tabIds)) return [];
          const identities = await Promise.all(tabIds.map(async (tabId) => {
            if (!Number.isSafeInteger(tabId)) return null;
            try {
              const tab = await chrome.tabs.get(tabId);
              return tab && tab.id === tabId ? tabId : null;
            } catch (_error) {
              return null;
            }
          }));
          return identities.filter(Number.isSafeInteger);
        }
      });
    }
    const controller = globalThis.fsbDelegationControllerInstance;
    const hydratedSnapshots = await controller.hydrate();
    hydratedSnapshots.forEach((snapshot) => {
      fsbDelegationActiveIds.add(snapshot.delegationId);
      const runContext = fsbDelegationRunContextFromSnapshot(snapshot);
      if (runContext) fsbDelegationRunContexts.set(snapshot.delegationId, runContext);
    });
    controller.subscribe((runtimeEvent) => {
      if (runtimeEvent.view.terminal) {
        fsbDelegationActiveIds.delete(runtimeEvent.view.delegationId);
        fsbDelegationRunContexts.delete(runtimeEvent.view.delegationId);
        if (globalThis.FsbDelegationTabSeed) globalThis.FsbDelegationTabSeed.forget(runtimeEvent.view.delegationId);
      } else {
        fsbDelegationActiveIds.add(runtimeEvent.view.delegationId);
      }
      Promise.resolve(chrome.runtime.sendMessage(runtimeEvent)).catch(() => {});
    });
    if (!fsbDelegationBridgeObserverInstalled) {
      mcpBridgeClient.addEventObserver(fsbObserveDelegationBridgeEvent);
      fsbDelegationBridgeObserverInstalled = true;
    }
    if (!fsbDelegationConnectionObserverInstalled) {
      mcpBridgeClient.addDelegationConnectionObserver(fsbObserveDelegationConnection);
      fsbDelegationConnectionObserverInstalled = true;
    }
    mcpBridgeClient.setInboundAuthorityReady(true);
    const reconciliationEpoch = fsbDelegationConnectionEpoch;
    const statusReconciled = await fsbReconcileDelegationSnapshots(controller, hydratedSnapshots);
    const latestConnection = mcpBridgeClient.getDelegationConnectionSnapshot();
    const authorityReady = fsbDelegationActiveIds.size === 0
      || (statusReconciled === true
        && reconciliationEpoch === fsbDelegationConnectionEpoch
        && latestConnection
        && latestConnection.state === 'connected');
    if (authorityReady) {
      mcpBridgeClient.setDelegationAuthorityReady(true);
      armMcpBridge('delegation-authority-ready');
    }
    return {
      controller,
      hydratedSnapshots: hydratedSnapshots.map((snapshot) => (
        controller.getSnapshot(snapshot.delegationId)
      )).filter(Boolean)
    };
  })().catch((error) => {
    if (typeof mcpBridgeClient !== 'undefined'
        && mcpBridgeClient
        && typeof mcpBridgeClient.setInboundAuthorityReady === 'function') {
      mcpBridgeClient.setInboundAuthorityReady(false);
      if (typeof mcpBridgeClient.setDelegationAuthorityReady === 'function') {
        mcpBridgeClient.setDelegationAuthorityReady(false);
      }
    }
    if (globalThis.fsbAgentRegistryInstance
        && typeof globalThis.fsbAgentRegistryInstance.quarantineAuthority === 'function') {
      globalThis.fsbAgentRegistryInstance.quarantineAuthority();
    }
    fsbDelegationRunContexts.clear();
    fsbDelegationBootPromise = null;
    throw error;
  });
  return fsbDelegationBootPromise;
}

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

// A tab owned by a delegated (side-panel-started) agent whose run is still live counts as
// working, like an autopilot session tab. Delegated runs never populate activeSessions, so
// without this the panel would close the moment FSB foregrounds the agent's tab.
function fsbTabBelongsToLiveDelegation(tabId) {
  if (!Number.isSafeInteger(tabId)) return false;
  const registry = globalThis.fsbAgentRegistryInstance;
  if (!registry
      || typeof registry.getOwner !== 'function'
      || typeof registry.listDelegationMappings !== 'function') return false;
  try {
    const owner = registry.getOwner(tabId);
    if (typeof owner !== 'string' || owner.length === 0 || owner.indexOf('legacy:') === 0) return false;
    const mapping = registry.listDelegationMappings().find((row) => row && row.agentId === owner);
    if (!mapping) return false;
    const controller = globalThis.fsbDelegationControllerInstance;
    if (controller && typeof controller.getSnapshot === 'function') {
      const snapshot = controller.getSnapshot(mapping.delegationId);
      if (snapshot && snapshot.terminal) return false;
    }
    return true;
  } catch (_error) {
    return false;
  }
}

// QT-uof-6 (A-FIX) -- Chrome 141+ sidePanel.close auto-collapse with
// per-window has-any-working-tab gate. See .planning/debug/cluster1-routing.md
// Cluster 2 leftover items + memory file project_chrome_sidepanel_no_close.md
// (amended in this same commit with an EXCEPTION block for the Chrome 141+
// close() API).
//
// Pre-Chrome-141: silently skip (feature-detect via typeof). The original
// memory prohibition on setOptions({tabId, enabled:false}) STILL stands --
// this listener uses chrome.sidePanel.close({windowId}), which is a
// SEPARATE API added in Chrome 141+ that operates per-window and DOES
// close the panel reliably even when the manifest declares
// side_panel.default_path.
//
// Per-window gate: if ANY tab in the activated tab's window has an active
// automation session (e.g., user switches from working Tab A to non-working
// Tab B in the SAME window), DO NOT close -- Tab A's panel must stay
// visible. Only close when NO tab in the window has an active session.
// An agent-opened tab is activated by Chrome at creation, before the dispatcher has bound
// it to its agent, so a first look at ownership can miss a tab that is about to be owned.
// Re-check after this grace before deciding a window is idle.
const FSB_SIDE_PANEL_COLLAPSE_GRACE_MS = 400;

// Per-window "has any working tab" read. A tab counts as working when it has an
// autopilot session OR belongs to a live delegated run. Ownership lives in the
// agent registry, so the wake hydration is awaited before reading it.
async function fsbFindWorkingTabInWindow(windowId) {
  var tabsInWindow = await chrome.tabs.query({ windowId: windowId });
  try {
    if (globalThis.fsbAgentRegistryReady) await globalThis.fsbAgentRegistryReady;
  } catch (_registryErr) { /* fail-safe: fall through to the session-only check */ }
  for (var i = 0; i < tabsInWindow.length; i++) {
    var t = tabsInWindow[i];
    if (t && typeof t.id === 'number'
        && (findActiveAutomationSessionForTab(t.id) || fsbTabBelongsToLiveDelegation(t.id))) {
      return t.id;
    }
  }
  return null;
}

function fsbLogSidePanelCollapse(activatedTabId, windowId, outcome, workingTabId) {
  if (typeof automationLogger === 'undefined' || !automationLogger
      || typeof automationLogger.info !== 'function') return;
  automationLogger.info('Side panel auto-collapse', {
    phase: 'side-panel-collapse',
    activatedTabId: activatedTabId,
    windowId: windowId,
    outcome: outcome,
    workingTabId: Number.isFinite(workingTabId) ? workingTabId : null
  });
}

chrome.tabs.onActivated.addListener(async function (activeInfo) {
  try {
    if (typeof chrome.sidePanel === 'undefined') return;
    if (typeof chrome.sidePanel.close !== 'function') return; // pre-Chrome-141

    var activatedTabId = activeInfo && activeInfo.tabId;
    var activatedWindowId = activeInfo && activeInfo.windowId;
    if (typeof activatedTabId !== 'number' || typeof activatedWindowId !== 'number') return;

    // Per-window has-any-working-tab gate.
    var workingTabId = await fsbFindWorkingTabInWindow(activatedWindowId);
    if (workingTabId !== null) {
      // keep panel visible -- some tab in this window still working
      fsbLogSidePanelCollapse(activatedTabId, activatedWindowId, 'kept_working_tab', workingTabId);
      return;
    }

    // Looks idle. Give an in-flight agent tab bind a moment, then look again.
    await new Promise(function (resolve) { setTimeout(resolve, FSB_SIDE_PANEL_COLLAPSE_GRACE_MS); });
    workingTabId = await fsbFindWorkingTabInWindow(activatedWindowId);
    if (workingTabId !== null) {
      fsbLogSidePanelCollapse(activatedTabId, activatedWindowId, 'kept_after_grace', workingTabId);
      return;
    }

    // No working tab in this window -- close the panel.
    try {
      await chrome.sidePanel.close({ windowId: activatedWindowId });
      fsbLogSidePanelCollapse(activatedTabId, activatedWindowId, 'closed', null);
    } catch (closeErr) {
      fsbLogSidePanelCollapse(activatedTabId, activatedWindowId, 'close_failed', null);
      console.warn('[FSB] chrome.sidePanel.close failed (non-fatal)', closeErr && closeErr.message);
    }
  } catch (outerErr) {
    console.warn('[FSB] chrome.tabs.onActivated A-FIX handler error', outerErr && outerErr.message);
  }
});

async function updateMcpVisualSessionProgress(sessionToken, message) {
  const manager = getMcpVisualSessionManager();
  if (isMcpVisualSessionFinalizing(sessionToken)) {
    return null;
  }

  const now = Date.now();
  const updatedSession = manager.updateSession(sessionToken, {
    detail: message,
    lastUpdateAt: now,
    phase: 'acting',
    lifecycle: 'running',
    statusText: message,
    taskSummary: '',
    result: '',
    reason: '',
    display: null,
    progress: null,
    animatedHighlights: true,
    finalClearAt: null,
    finalClearReason: '',
  });
  if (!updatedSession) {
    return null;
  }

  await persistMcpVisualSessionRecord(updatedSession);
  await sendSessionStatus(updatedSession.tabId, buildMcpVisualSessionStatus(updatedSession));

  return updatedSession;
}

async function finalizeMcpVisualSession(sessionToken, options = {}) {
  const manager = getMcpVisualSessionManager();
  if (isMcpVisualSessionFinalizing(sessionToken)) {
    return null;
  }

  const currentSession = manager.getSession(sessionToken);
  if (!currentSession) {
    return null;
  }

  const result = options.result === 'partial'
    ? 'partial'
    : (options.result === 'error' ? 'error' : 'success');
  const summary = String(options.summary || '').trim();
  const blocker = String(options.blocker || '').trim();
  const nextStep = String(options.nextStep || '').trim();
  const reason = String(options.reason || '').trim();
  const now = Date.now();

  let statusText = summary || currentSession.detail || currentSession.task;
  let taskSummary = summary || currentSession.task;
  let phase = result === 'error' ? 'error' : 'complete';
  let display = null;
  let progress = null;

  if (result === 'success') {
    statusText = summary || 'Task completed';
    display = {
      title: taskSummary,
      subtitle: currentSession.task && currentSession.task !== taskSummary ? currentSession.task : 'Completed',
      detail: 'Task completed',
    };
  } else if (result === 'partial') {
    statusText = blocker || summary || 'Task partially completed';
    display = {
      title: taskSummary,
      subtitle: blocker || 'External blocker',
      detail: nextStep || reason || 'Manual follow-up required',
    };
    progress = { mode: 'indeterminate', label: 'Partial' };
  } else {
    statusText = reason || 'Task ended with an error';
    taskSummary = currentSession.task;
    display = {
      title: currentSession.task,
      subtitle: 'Task failed',
      detail: reason || 'Task ended with an error',
    };
    progress = { mode: 'indeterminate', label: 'Error' };
  }

  const clearReason = result === 'success'
    ? 'complete'
    : (result === 'partial' ? (reason || 'partial') : (reason || 'error'));
  const finalClearAt = now + getMcpVisualSessionFinalClearDelayMs();

  const finalizedSession = manager.updateSession(sessionToken, {
    detail: statusText,
    lastUpdateAt: now,
    phase,
    lifecycle: 'final',
    result,
    statusText,
    taskSummary,
    reason: reason || '',
    display: display || null,
    progress: progress || null,
    animatedHighlights: false,
    finalClearAt,
    finalClearReason: clearReason,
  });
  if (!finalizedSession) {
    return null;
  }

  await persistMcpVisualSessionRecord(finalizedSession);
  await sendSessionStatus(finalizedSession.tabId, buildMcpVisualSessionStatus(finalizedSession));
  const clearsAfterMs = scheduleMcpVisualSessionClear(finalizedSession.sessionToken, {
    reason: clearReason,
    delayMs: Math.max(0, finalClearAt - now),
  });

  return {
    session: finalizedSession,
    clearsAfterMs,
  };
}

async function handleMcpVisualSessionTaskStatus(request, sender, sendResponse) {
  try {
    const tool = String(request?.tool || '').trim();
    const sessionToken = String(request?.sessionToken || request?.session_token || '').trim();
    if (!sessionToken) {
      sendResponse({
        success: false,
        errorCode: 'mcp_route_invalid_params',
        error: `${tool || 'visual-session task status'} requires sessionToken`,
      });
      return true;
    }

    if (tool === 'report_progress') {
      const message = String(request?.message || '').trim();
      if (!message) {
        sendResponse({
          success: false,
          errorCode: 'mcp_route_invalid_params',
          error: 'report_progress requires message',
        });
        return true;
      }

      const updatedSession = await updateMcpVisualSessionProgress(sessionToken, message);
      if (!updatedSession) {
        sendResponse(buildMcpVisualSessionNotFoundError(sessionToken));
        return true;
      }

      sendResponse({
        success: true,
        tool: 'report_progress',
        hadEffect: true,
        message,
        sessionToken: updatedSession.sessionToken,
        version: updatedSession.version,
        clientLabel: updatedSession.clientLabel,
        tabId: updatedSession.tabId,
      });
      return true;
    }

    if (tool === 'complete_task') {
      const summary = String(request?.summary || '').trim();
      if (!summary) {
        sendResponse({
          success: false,
          errorCode: 'mcp_route_invalid_params',
          error: 'complete_task requires summary',
        });
        return true;
      }

      const finalized = await finalizeMcpVisualSession(sessionToken, {
        result: 'success',
        summary,
      });
      if (!finalized?.session) {
        sendResponse(buildMcpVisualSessionNotFoundError(sessionToken));
        return true;
      }

      sendResponse({
        success: true,
        tool: 'complete_task',
        status: 'completed',
        hadEffect: true,
        summary,
        sessionToken: finalized.session.sessionToken,
        version: finalized.session.version,
        clientLabel: finalized.session.clientLabel,
        tabId: finalized.session.tabId,
        clearsAfterMs: finalized.clearsAfterMs,
      });
      return true;
    }

    if (tool === 'partial_task') {
      const summary = String(request?.summary || '').trim();
      const blocker = String(request?.blocker || '').trim();
      const nextStep = String(request?.nextStep || request?.next_step || '').trim();
      const reason = String(request?.reason || '').trim();
      if (!summary || !blocker) {
        sendResponse({
          success: false,
          errorCode: 'mcp_route_invalid_params',
          error: 'partial_task requires summary and blocker',
        });
        return true;
      }

      const finalized = await finalizeMcpVisualSession(sessionToken, {
        result: 'partial',
        summary,
        blocker,
        nextStep,
        reason,
      });
      if (!finalized?.session) {
        sendResponse(buildMcpVisualSessionNotFoundError(sessionToken));
        return true;
      }

      sendResponse({
        success: true,
        tool: 'partial_task',
        status: 'partial',
        hadEffect: true,
        summary,
        blocker,
        ...(nextStep ? { nextStep } : {}),
        ...(reason ? { reason } : {}),
        sessionToken: finalized.session.sessionToken,
        version: finalized.session.version,
        clientLabel: finalized.session.clientLabel,
        tabId: finalized.session.tabId,
        clearsAfterMs: finalized.clearsAfterMs,
      });
      return true;
    }

    if (tool === 'fail_task') {
      const reason = String(request?.reason || '').trim();
      if (!reason) {
        sendResponse({
          success: false,
          errorCode: 'mcp_route_invalid_params',
          error: 'fail_task requires reason',
        });
        return true;
      }

      const finalized = await finalizeMcpVisualSession(sessionToken, {
        result: 'error',
        reason,
      });
      if (!finalized?.session) {
        sendResponse(buildMcpVisualSessionNotFoundError(sessionToken));
        return true;
      }

      sendResponse({
        success: false,
        tool: 'fail_task',
        status: 'failed',
        hadEffect: true,
        error: reason,
        reason,
        sessionToken: finalized.session.sessionToken,
        version: finalized.session.version,
        clientLabel: finalized.session.clientLabel,
        tabId: finalized.session.tabId,
        clearsAfterMs: finalized.clearsAfterMs,
      });
      return true;
    }

    sendResponse({
      success: false,
      errorCode: 'mcp_route_invalid_params',
      error: `Unsupported visual-session task status tool: ${tool || 'unknown'}`,
    });
  } catch (error) {
    sendResponse({
      success: false,
      error: error.message || String(error),
    });
  }
  return true;
}

async function handleStartMcpVisualSession(request, sender, sendResponse) {
  try {
    const manager = getMcpVisualSessionManager();
    const tabId = Number.isFinite(request?.tabId)
      ? Number(request.tabId)
      : (Number.isFinite(sender?.tab?.id) ? Number(sender.tab.id) : null);

    if (!Number.isFinite(tabId) || tabId <= 0) {
      sendResponse({
        success: false,
        errorCode: 'no_active_tab',
        error: 'No active tab available for visual session',
      });
      return true;
    }

    const clientLabel = normalizeMcpVisualClientLabel(request?.clientLabel);
    if (!clientLabel) {
      sendResponse({
        success: false,
        errorCode: 'invalid_client_label',
        error: 'Unapproved MCP client label',
        clientLabel: request?.clientLabel || null,
        allowedClients: getAllowedMcpVisualClientLabels(),
      });
      return true;
    }

    const task = String(request?.task || '').trim();
    if (!task) {
      sendResponse({
        success: false,
        errorCode: 'mcp_route_invalid_params',
        error: 'start_visual_session requires task',
      });
      return true;
    }

    let tab = null;
    try {
      tab = await chrome.tabs.get(tabId);
    } catch (_) {
      tab = null;
    }

    const tabUrl = tab?.url || '';
    if (isRestrictedURL(tabUrl)) {
      sendResponse({
        success: false,
        errorCode: 'restricted_active_tab',
        error: 'Active tab is restricted',
        currentUrl: tabUrl,
        pageType: typeof getPageTypeDescriptionForMcp === 'function'
          ? getPageTypeDescriptionForMcp(tabUrl)
          : 'Restricted page',
        tool: 'start_visual_session',
        validRecoveryTools: ['navigate', 'open_tab', 'switch_tab', 'list_tabs'],
      });
      return true;
    }

    if (findActiveAutomationSessionForTab(tabId)) {
      sendResponse({
        success: false,
        errorCode: 'visual_surface_busy',
        error: 'FSB automation already owns the active visual surface on this tab',
        tabId,
      });
      return true;
    }

    const started = manager.startSession({
      clientLabel,
      tabId,
      task,
      detail: request?.detail,
      // Phase 240 D-09: thread agentId so the cross-agent reject /
      // same-agent resume branch in McpVisualSessionManager.startSession
      // fires on production dispatch (not just direct unit-test calls).
      agentId: typeof request?.agentId === 'string' && request.agentId ? request.agentId : null,
    });
    if (!started?.session) {
      sendResponse({
        success: false,
        errorCode: started?.errorCode || 'action_rejected',
        error: 'Failed to start MCP visual session',
        clientLabel,
      });
      return true;
    }

    if (started.replacedSession?.sessionToken) {
      clearPendingMcpVisualSessionFinalization(started.replacedSession.sessionToken);
      await removePersistedMcpVisualSessionRecord(started.replacedSession.sessionToken);
    }

    const startedSession = manager.updateSession(started.session.sessionToken, {
      lastUpdateAt: Date.now(),
      phase: 'planning',
      lifecycle: 'running',
      statusText: request?.detail || 'Ready to begin',
      taskSummary: '',
      result: '',
      reason: '',
      display: null,
      progress: null,
      animatedHighlights: true,
      finalClearAt: null,
      finalClearReason: '',
    }) || started.session;

    await persistMcpVisualSessionRecord(startedSession);
    await sendSessionStatus(tabId, buildMcpVisualSessionStatus(startedSession));

    sendResponse({
      success: true,
      sessionToken: startedSession.sessionToken,
      clientLabel: startedSession.clientLabel,
      tabId: startedSession.tabId,
    });
  } catch (error) {
    sendResponse({
      success: false,
      error: error.message || String(error),
    });
  }
  return true;
}

async function handleEndMcpVisualSession(request, sender, sendResponse) {
  try {
    const sessionToken = String(request?.sessionToken || request?.session_token || '').trim();
    if (!sessionToken) {
      sendResponse({
        success: false,
        errorCode: 'mcp_route_invalid_params',
        error: 'end_visual_session requires sessionToken',
      });
      return true;
    }

    clearPendingMcpVisualSessionFinalization(sessionToken);

    const clearedSession = await clearMcpVisualSession(sessionToken, {
      reason: request?.reason,
    });

    if (!clearedSession) {
      sendResponse({
        success: true,
        sessionToken,
        cleared: false,
        ignored: true,
      });
      return true;
    }

    sendResponse({
      success: true,
      sessionToken: clearedSession.sessionToken,
      cleared: true,
      tabId: clearedSession.tabId,
    });
  } catch (error) {
    sendResponse({
      success: false,
      error: error.message || String(error),
    });
  }
  return true;
}

if (typeof globalThis !== 'undefined') {
  globalThis.handleStartMcpVisualSession = handleStartMcpVisualSession;
  globalThis.handleEndMcpVisualSession = handleEndMcpVisualSession;
  globalThis.handleMcpVisualSessionTaskStatus = handleMcpVisualSessionTaskStatus;
  globalThis.resolveMcpVisualSessionTabId = resolveMcpVisualSessionTabId;
}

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

// PART 3: Helper function to format duration for session elapsed timer
function formatDuration(ms) {
  const seconds = Math.floor(ms / 1000);
  const minutes = Math.floor(seconds / 60);
  const remainingSecs = seconds % 60;
  if (minutes > 0) {
    return `${minutes}m ${remainingSecs}s`;
  }
  return `${seconds}s`;
}

/**
 * Calculate progress percentage and estimated time remaining for a session.
 * @param {Object} session - Active automation session
 * @returns {{ progressPercent: number, estimatedTimeRemaining: string|null }}
 */
function calculateProgress(session) {
  const maxIter = session.maxIterations || 100;
  const current = session.iterationCount || 0;
  const progressPercent = Math.min(99, Math.round((current / maxIter) * 100));

  let estimatedTimeRemaining = null;
  if (current > 0 && session.startTime) {
    const elapsed = Date.now() - session.startTime;
    const avgPerIteration = elapsed / current;
    const remaining = (maxIter - current) * avgPerIteration;
    if (remaining > 0) {
      estimatedTimeRemaining = formatETA(remaining);
    }
  }
  return { progressPercent, estimatedTimeRemaining };
}

/**
 * Format milliseconds into a human-readable ETA string.
 * @param {number} ms - Remaining time in milliseconds
 * @returns {string}
 */
function formatETA(ms) {
  const seconds = Math.round(ms / 1000);
  if (seconds < 60) return `~${seconds}s remaining`;
  const minutes = Math.round(seconds / 60);
  return `~${minutes}m remaining`;
}

/**
 * Summarize a task description into a short label using the AI provider.
 * Non-blocking -- returns null on failure. Skips tasks already short enough.
 * @param {string} taskText - Original task description
 * @param {Object} settings - Extension settings (for provider config)
 * @returns {Promise<string|null>}
 */
async function summarizeTask(taskText, settings) {
  try {
    if (!taskText || taskText.length <= 40) return taskText;

    // A local reasoning model can spend its entire tiny 50-token budget on
    // reasoning_content and return an empty title. Avoid an extra inference
    // entirely for LM Studio; this label is presentation-only.
    if (settings && settings.modelProvider === 'lmstudio') {
      const normalizedTask = String(taskText).replace(/\s+/g, ' ').trim();
      return normalizedTask.length <= 60
        ? normalizedTask
        : normalizedTask.slice(0, 57).trimEnd() + '...';
    }

    const provider = new UniversalProvider(settings);
    const requestBody = await provider.buildRequest({
      systemPrompt: 'Summarize this browser automation task in under 10 words. Return only the summary, nothing else.',
      userPrompt: taskText
    }, {});

    // Limit tokens for this tiny call
    if (requestBody.max_tokens) requestBody.max_tokens = 50;
    if (requestBody.generationConfig?.maxOutputTokens) requestBody.generationConfig.maxOutputTokens = 50;

    const response = await provider.sendRequest(requestBody, { timeout: 8000 });

    // Extract raw text content directly (parseResponse expects JSON, but we want plain text)
    let summary = null;
    const providerName = settings.modelProvider || 'xai';
    if (providerName === 'gemini') {
      summary = response?.candidates?.[0]?.content?.parts?.[0]?.text;
    } else if (providerName === 'anthropic') {
      summary = response?.content?.[0]?.text;
    } else {
      // xAI / OpenAI compatible
      summary = response?.choices?.[0]?.message?.content;
    }

    summary = summary?.trim();
    if (summary && summary.length > 0 && summary.length <= 60) return summary;
    return summary ? summary.substring(0, 40) : null;
  } catch (e) {
    automationLogger.debug('Task summarization failed (non-blocking)', { error: e.message });
    return null;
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

  /**
   * Quick check if page appears ready (non-blocking)
   * @param {number} tabId - Tab to check
   * @returns {Promise<Object>}
   */
  async checkPageReady(tabId) {
    try {
      const response = await Promise.race([
        chrome.tabs.sendMessage(tabId, { action: 'checkPageReady' }, { frameId: 0 }),
        new Promise((_, reject) =>
          setTimeout(() => reject(new Error('Check timeout')), 1000)
        )
      ]);
      return response || { success: false, isReady: false };
    } catch {
      return { success: false, isReady: false };
    }
  }
}

// Global PageLoadWatcher instance
const pageLoadWatcher = new PageLoadWatcher();

/**
 * Calculate smart delay after an action based on what happened
 * @param {Object} actionResult - Result from the action
 * @param {Object} context - Current automation context
 * @returns {Promise} Resolves when ready to continue
 */
async function smartWaitAfterAction(actionResult, context) {
  const { tool, params } = context.lastAction || {};
  const tabId = context.tabId;

  // Navigation actions - wait for page load
  if (['navigate', 'goBack', 'goForward'].includes(tool)) {
    automationLogger.logNavigation(null, tool, null, null, { waiting: true, tabId });
    return pageLoadWatcher.waitForPageReady(tabId, {
      maxWait: 5000,
      requireDOMStable: true,
      stableTime: 300
    });
  }

  // Click that triggered navigation
  if (tool === 'click' && (actionResult?.navigationTriggered || context.urlChanged)) {
    automationLogger.logNavigation(null, 'click', context.lastUrl, null, { navigationTriggered: true, tabId });
    return pageLoadWatcher.waitForPageReady(tabId, {
      maxWait: 5000,
      requireDOMStable: true,
      stableTime: 300
    });
  }

  // Type/input actions - minimal wait, just ensure input registered
  if (['type', 'clearInput', 'keyPress'].includes(tool)) {
    // No delay needed - immediate continuation is fine
    return Promise.resolve({ success: true, waitTime: 0, method: 'no-wait' });
  }

  // pressEnter might trigger form submission/navigation
  if (tool === 'pressEnter') {
    // Brief check for URL change
    await new Promise(resolve => setTimeout(resolve, 100));
    if (context.urlChanged) {
      return pageLoadWatcher.waitForPageReady(tabId, {
        maxWait: 5000,
        requireDOMStable: true
      });
    }
    // Otherwise just wait for DOM stability
    return pageLoadWatcher.waitForDOMStable(tabId, 2000, 200);
  }

  // Click that didn't navigate - might trigger AJAX
  if (tool === 'click' && !context.urlChanged) {
    automationLogger.logActionExecution(null, 'click', 'wait_dom', { tabId, reason: 'ajax_possible' });
    return pageLoadWatcher.waitForDOMStable(tabId, 2000, 200);
  }

  // Scroll actions - short wait for lazy loading
  if (tool === 'scroll') {
    return pageLoadWatcher.waitForDOMStable(tabId, 1500, 200);
  }

  // Default: no delay needed
  return Promise.resolve({ success: true, waitTime: 0, method: 'default' });
}

// EASY WIN #10: Service worker keep-alive mechanism
// Prevents service worker from shutting down during active automation sessions
let keepAliveInterval = null;

function startKeepAlive() {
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
  if (keepAliveInterval) {
    automationLogger.logServiceWorker('keepalive_stop', {});
    clearInterval(keepAliveInterval);
    keepAliveInterval = null;
  }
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

    // Clean up orphaned login handler if session had one
    if (session._loginHandler) {
      chrome.runtime.onMessage.removeListener(session._loginHandler.handler);
      clearTimeout(session._loginHandler.timeout);
      // A typed login sent after this finds no prompt waiting for it, and
      // the sign-in step waiting on the prompt goes on as skipped.
      const settleLogin = fsbLoginPromptWaiters.get(sessionId);
      fsbLoginPromptWaiters.delete(sessionId);
      if (typeof settleLogin === 'function') settleLogin({ action: 'loginSkipped', sessionId, reason: 'stopped' });
      session._loginHandler = null;
    }

    // Terminal replay overlays own their short final display and teardown in the
    // content script. Every other cleanup path keeps the defense-in-depth clear.
    if (!options.preserveFinalOverlay) {
      try {
        await endSessionOverlays(session, 'cleanup');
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

  // Clean up conversation session entries that reference this session
  for (const [convId, entry] of conversationSessions) {
    if (entry.sessionId === sessionId) {
      conversationSessions.delete(convId);
    }
  }
  persistConversationSessions();

  // Clean up AI instance and its conversation history
  if (sessionAIInstances.has(sessionId)) {
    const ai = sessionAIInstances.get(sessionId);
    if (ai && typeof ai.clearConversationHistory === 'function') {
      ai.clearConversationHistory();
    }
    sessionAIInstances.delete(sessionId);
    automationLogger.debug('Cleaned up AI instance for session', { sessionId });
  }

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

/**
 * Create a HookPipeline for a new automation session.
 * Wires safety breaker hooks, permission hooks, and progress hooks
 * into the agent loop lifecycle events.
 *
 * @param {string} sessionId - Session identifier
 * @returns {HookPipeline} Configured hook pipeline
 */
function createSessionHooks(sessionId) {
  const pipeline = new HookPipeline();

  // Safety breaker hook: checks cost, time, and iteration limits before each iteration
  // checkSafetyBreakers is defined in agent-loop.js, loaded via importScripts
  if (typeof createSafetyBreakerHook === 'function') {
    const safetyHook = createSafetyBreakerHook(checkSafetyBreakers);
    pipeline.register(LIFECYCLE_EVENTS.BEFORE_ITERATION, safetyHook);
  }

  // Progress hook: sends iteration progress to content script overlay
  if (typeof createToolProgressHook === 'function') {
    const progressHook = createToolProgressHook(function(tabId, statusData) {
      sendSessionStatus(tabId, statusData);
    });
    pipeline.register(LIFECYCLE_EVENTS.AFTER_TOOL_EXECUTION, progressHook);
  }

  // Permission hook: pre-checks tool permissions before execution
  if (typeof createPermissionHook === 'function' && typeof PermissionContext === 'function') {
    try {
      const permCtx = new PermissionContext();
      const permHook = createPermissionHook(permCtx);
      pipeline.register(LIFECYCLE_EVENTS.BEFORE_TOOL_EXECUTION, permHook);
    } catch (_e) {
      // PermissionContext may not be fully configured -- skip gracefully
      automationLogger.debug('Permission hook skipped', { sessionId, reason: _e.message });
    }
  }

  return pipeline;
}

/**
 * Reactivate an idle session for a follow-up command.
 * Resets per-command counters while preserving cumulative state (actionHistory, AI history).
 * @param {Object} session - The session object from activeSessions
 * @param {string} newTask - The new follow-up task/command
 */
function reactivateSession(session, newTask) {
  // Reset per-command fields
  session.status = 'running';
  session.task = newTask;
  session.iterationCount = 0;
  session.stuckCounter = 0;
  session.consecutiveNoProgressCount = 0;
  session.lastDOMHash = null;
  session.lastDOMSignals = null;
  session.actionSequences = [];
  session.sequenceRepeatCount = {};
  session.startTime = Date.now();
  session.isTerminating = false;

  // Track command count and command history
  session.commandCount = (session.commandCount || 1) + 1;
  session.commands = session.commands || [];
  session.commands.push(newTask);

  // Clear idle timeout if one was scheduled
  if (session.idleTimeout) {
    clearTimeout(session.idleTimeout);
    session.idleTimeout = null;
  }

  // Preserved (not touched): actionHistory, stateHistory, tabId, allowedTabs,
  // domSettings, conversationId, animatedActionHighlights, and the AI instance
  // in sessionAIInstances retains its full conversation history.
}

/**
 * Transition a session to idle status instead of fully cleaning it up.
 * The session remains in activeSessions with status 'idle' so it can be reactivated
 * by a follow-up command. A deferred cleanup timer will fully clean up after IDLE_SESSION_TIMEOUT.
 * @param {string} sessionId - The session ID to idle
 */
function idleSession(sessionId) {
  const session = activeSessions.get(sessionId);
  if (!session) return;

  session.status = 'idle';

  // Schedule deferred cleanup -- if no follow-up comes within the timeout, clean up fully
  session.idleTimeout = setTimeout(() => {
    if (session.status === 'idle') {
      automationLogger.debug('Idle session timeout, cleaning up', { sessionId });
      cleanupSession(sessionId);
      if (session.conversationId) {
        conversationSessions.delete(session.conversationId);
        persistConversationSessions();
      }
    }
  }, IDLE_SESSION_TIMEOUT);

  // Persist the idle status so it survives service worker restarts
  persistSession(sessionId, session);
  persistConversationSessions();

  automationLogger.info('Session transitioned to idle', {
    sessionId,
    conversationId: session.conversationId || null,
    commandCount: session.commandCount || 1,
    actionHistoryLength: session.actionHistory?.length || 0
  });

  // Keep-alive stays running while idle sessions exist (activeSessions.size > 0)
  // The existing stopKeepAlive() check in cleanupSession handles stopping when size === 0
}

/**
 * Persist conversationSessions Map to chrome.storage.session for service worker restart survival.
 */
async function persistConversationSessions() {
  try {
    await chrome.storage.session.set({
      fsbConversationSessions: Object.fromEntries(conversationSessions)
    });
    automationLogger.debug('Conversation sessions persisted', { count: conversationSessions.size });
  } catch (error) {
    automationLogger.warn('Failed to persist conversation sessions', { error: error.message });
  }
}

/**
 * Restore conversationSessions Map from chrome.storage.session after service worker restart.
 * Validates that referenced sessions still exist in activeSessions.
 */
async function restoreConversationSessions() {
  try {
    const stored = await chrome.storage.session.get('fsbConversationSessions');
    const data = stored?.fsbConversationSessions;
    if (data && typeof data === 'object') {
      for (const [convId, entry] of Object.entries(data)) {
        // Only restore if the referenced session still exists
        if (entry?.sessionId && activeSessions.has(entry.sessionId)) {
          conversationSessions.set(convId, entry);
        }
      }
      automationLogger.debug('Conversation sessions restored', { count: conversationSessions.size });
    }
  } catch (error) {
    automationLogger.warn('Failed to restore conversation sessions', { error: error.message });
  }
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
// (only the MCP bridge client today) can observe completion. Cross-context
// surfaces (popup, sidepanel, dashboard) keep using chrome.runtime.sendMessage
// unchanged -- this is purely additive for in-SW observation.
if (typeof globalThis !== 'undefined' && !globalThis.fsbAutomationLifecycleBus) {
  globalThis.fsbAutomationLifecycleBus = new EventTarget();
}

/**
 * Broadcast an automation lifecycle message to BOTH chrome.runtime.sendMessage
 * (for popup/sidepanel/dashboard) AND the in-process bus (for MCP bridge).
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
 * Writes an assistant terminal message into chrome.storage.local key
 * 'fsbConversationMessages' (the same envelope sidepanel reads via
 * FSBSidepanelMessageLog) so the durable record exists BEFORE the
 * broadcast goes out. Sidepanel's automationComplete handler still
 * persists as an idempotent backup (C4 adds dedupe to make this safe).
 *
 * Idempotency: scans the per-conv log for any existing message with
 * sessionId === sessionId AND terminal === true. If found, no-op.
 *
 * Best-effort: chrome.storage failures swallowed silently. The broadcast
 * still goes out via the caller (finalizeSession -> notifySidepanel).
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
    var STORAGE_KEY = 'fsbConversationMessages';
    var bag = await chrome.storage.local.get(STORAGE_KEY);
    var envelope = bag[STORAGE_KEY];
    if (!envelope || envelope.v !== 1 || !envelope.byConv || !Array.isArray(envelope.lru)) {
      envelope = { v: 1, byConv: {}, lru: [] };
    }
    var log = envelope.byConv[convId];
    var now = Date.now();
    if (!log || !Array.isArray(log.messages)) {
      log = { v: 1, messages: [], lastWriteAt: now, createdAt: now };
      envelope.byConv[convId] = log;
    }
    // Idempotency: skip if terminal for this sessionId already present.
    for (var i = 0; i < log.messages.length; i++) {
      var m = log.messages[i];
      if (m && m.sessionId === sessionId && m.terminal === true) {
        return;
      }
    }
    log.messages.push({
      role: 'assistant',
      content: content,
      timestamp: now,
      kind: 'text',
      sessionId: sessionId,
      terminal: true
    });
    log.lastWriteAt = now;
    // LRU touch (head).
    var idx = envelope.lru.indexOf(convId);
    if (idx !== -1) envelope.lru.splice(idx, 1);
    envelope.lru.unshift(convId);
    // Cap = 50 (matches sidepanel-message-log.js DEFAULT_CAP).
    while (envelope.lru.length > 50) {
      var tailKey = envelope.lru.pop();
      if (tailKey) delete envelope.byConv[tailKey];
    }
    var payload = {};
    payload[STORAGE_KEY] = envelope;
    await chrome.storage.local.set(payload);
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

// Store for AI integration instances per session (for multi-turn conversations)
// This allows conversation history to persist across iterations within a session
let sessionAIInstances = new Map();

// Session continuity: maps conversationId to { sessionId, lastActiveTime }
// Enables follow-up commands in the same conversation to reuse the existing session and AI instance
let conversationSessions = new Map();
const IDLE_SESSION_TIMEOUT = 10 * 60 * 1000; // 10 minutes before idle sessions are cleaned up
const MAX_CONVERSATION_SESSIONS = 5; // FIFO cap using enforceMapLimit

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

// SPEED-02: Track pending DOM prefetch for parallel analysis
// When AI is processing, we speculatively start the next DOM fetch
let pendingDOMPrefetch = null;

/**
 * SPEED-02: Prefetch DOM for parallel analysis
 * Initiates DOM analysis while AI is processing, to reduce sequential waiting.
 * Returns a Promise that can be awaited later (or discarded if not needed).
 *
 * @param {number} tabId - Tab ID to fetch DOM from
 * @param {Object} options - DOM fetch options
 * @returns {Promise<Object|null>} Promise resolving to DOM response, or null on failure
 */
async function prefetchDOM(tabId, options = {}) {
  try {
    const domOptions = {
      useIncrementalDiff: true,
      prefetch: true, // Hint to content script this is speculative
      ...options
    };

    automationLogger.debug('Starting DOM prefetch', { tabId, options: domOptions });

    const response = await chrome.tabs.sendMessage(tabId, {
      action: 'getDOM',
      options: domOptions
    }, { frameId: 0 });

    if (response && response.success) {
      automationLogger.debug('DOM prefetch complete', {
        tabId,
        elementCount: response.structuredDOM?.elements?.length || 0
      });
      return response;
    }

    // Invalid response
    automationLogger.debug('DOM prefetch returned invalid response', { tabId });
    return null;
  } catch (error) {
    // Prefetch failure should not block - return null silently
    automationLogger.debug('DOM prefetch failed (non-blocking)', {
      tabId,
      error: error.message
    });
    return null;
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

    // Persist multi-site orchestration state for service worker restart recovery
    if (session.multiSite) {
      persistableSession.multiSite = {
        originalTask: session.multiSite.originalTask,
        companyList: session.multiSite.companyList,
        currentIndex: session.multiSite.currentIndex,
        deferredCompanies: session.multiSite.deferredCompanies,
        failures: session.multiSite.failures,
        searchQuery: session.multiSite.searchQuery,
        startedAt: session.multiSite.startedAt
      };
    }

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

// Restore sessions from storage on service worker startup
// Note: Restored sessions can only be stopped, not resumed (loop state is lost)
async function restoreSessionsFromStorage() {
  // Autopilot sessions exist only where the built-in autopilot runs, so only
  // there are stored sessions read. The MCP state restored after them (visual
  // sessions, triggers and the trigger cap) comes back on every platform: on
  // Chrome's MCP-only build it is all a worker restart has to restore.
  const autopilot = globalThis.FsbPlatform?.caps?.builtInAI !== false;
  try {
    const allStorage = autopilot ? await chrome.storage.session.get(null) : {};
    const sessionKeys = Object.keys(allStorage).filter(k => k.startsWith('session_'));

    for (const key of sessionKeys) {
      const persistedSession = allStorage[key];
      if (persistedSession && persistedSession.sessionId) {
        // Check if session is still supposed to be running or idle (idle sessions can be reactivated)
        if (persistedSession.status === 'running' || persistedSession.status === 'idle') {
          // Restore to activeSessions map so stop button works (and idle sessions can be reactivated)
          // Mark as 'recoverable' so we know it was restored (can't resume automation loop)
          activeSessions.set(persistedSession.sessionId, {
            ...persistedSession,
            isRestored: true,  // Flag to indicate this was restored, automation loop is not running
            // Keep original status -- 'running' for stop button, 'idle' for reactivation
          });
          automationLogger.info('Restored session from storage', {
            sessionId: persistedSession.sessionId,
            status: persistedSession.status,
            task: persistedSession.task?.substring(0, 50)
          });

          // LIFE-03 (D-04): If session was running, it cannot resume -- notify sidepanel
          if (persistedSession.status === 'running') {
            const restoredSession = activeSessions.get(persistedSession.sessionId);
            try {
              fsbBroadcastAutomationLifecycle({
                action: 'automationComplete',
                sessionId: persistedSession.sessionId,
                // QT-uof-2 (BROADCAST-tabId-THREAD) -- thread tabId per .planning/debug/cluster1-routing.md
                tabId: (persistedSession && typeof persistedSession.tabId === 'number') ? persistedSession.tabId : null,
                conversationId: persistedSession.conversationId || null,
                historySessionId: persistedSession.historySessionId || persistedSession.sessionId,
                result: 'Session interrupted by service worker restart. Automation cannot resume.',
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
                  summary: 'Session interrupted by service worker restart. Automation cannot resume.',
                  blocker: null,
                  nextStep: null,
                  result: 'Session interrupted by service worker restart. Automation cannot resume.',
                  error: null
                },
                task: persistedSession.task || null
              }).catch((err) => {
                console.warn('[FSB] SW-wake automationComplete delivery failed', {
                  sessionId: persistedSession.sessionId,
                  error: err && err.message
                });
              });
            } catch (_e) { /* non-fatal -- sidepanel may not be open yet */ }

            // LIFE-03 (D-05): Mark session as stopped since it cannot resume
            if (restoredSession) {
              restoredSession.status = 'stopped';
              // Persist the stopped status so next SW wake does not re-notify
              persistSession(persistedSession.sessionId, restoredSession);
            }
          }
        } else {
          // Clean up non-running/non-idle sessions from storage
          await removePersistedSession(persistedSession.sessionId);
        }
      }
    }

    // Restore conversation session mappings after sessions are restored.
    // Agent-registry bootstrap is intentionally NOT chained here: this whole
    // restore can fail before reaching this point (for example, session.get
    // or conversation restore), while registry reconciliation is required on
    // every service-worker wake for telemetry and dispatch correctness.
    if (autopilot) await restoreConversationSessions();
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

    automationLogger.logServiceWorker('sessions_restored', { count: activeSessions.size, conversationSessions: conversationSessions.size });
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
  const STALE_THRESHOLD = 30 * 60 * 1000; // 30 minutes
  for (const [sessionId, session] of activeSessions) {
    // LIFE-01: Never delete a session that is actively running
    if (session.status === 'running') {
      continue;
    }
    // Remove idle sessions older than 30 minutes
    if (session.status === 'idle' && now - (session.startTime || 0) > STALE_THRESHOLD) {
      automationLogger.info('Removing stale idle session', { sessionId, ageMs: now - (session.startTime || 0) });
      activeSessions.delete(sessionId);
      sessionAIInstances.delete(sessionId);
      removePersistedSession(sessionId);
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
        sessionAIInstances.delete(sessionId);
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

// Listen for persistent port connections from content scripts
chrome.runtime.onConnect.addListener((port) => {
  armMcpBridge('runtime.onConnect');
  debugLog('[FSB Background] onConnect received, port name:', port.name);
  // With the side panel off, an older MCP server's card fill (vaultProtocol 1)
  // is approved in the Control Panel. vault/vault-fill.js accepts only the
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
  // FSB's own pages calling the vault (vault/vault-page-client.js), one call
  // per port. fsbVault.servePort serves only the side panel and the Vault
  // page; every other sender is refused there. PINs and typed values travel
  // here, so nothing about these ports is logged.
  if (port.name === 'fsb-vault') {
    const vault = globalThis.fsbVault;
    if (vault && typeof vault.servePort === 'function') vault.servePort(port);
    else port.disconnect();
    return;
  }
  // A login the user typed in the side panel's sign-in prompt, one answer
  // per port, from the side panel only (fsbServeLoginAnswerPort). Never
  // logged.
  if (port.name === FSB_LOGIN_ANSWER_PORT) {
    fsbServeLoginAnswerPort(port);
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
      // LIFE-02 (D-02): Notify sidepanel BEFORE removing the session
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
      if (sessionAIInstances.has(sessionId)) {
        sessionAIInstances.delete(sessionId);
      }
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

// Performance monitoring
const performanceMetrics = {
  sessionStats: new Map(),
  globalStats: {
    totalSessions: 0,
    successfulSessions: 0,
    totalActions: 0,
    successfulActions: 0,
    averageIterationsPerSession: 0,
    averageTimePerSession: 0,
    communicationFailures: 0,
    alternativeActionsUsed: 0
  }
};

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

const RETRY_STRATEGIES = {
  [FAILURE_TYPES.COMMUNICATION]: 'reconnect_retry',
  [FAILURE_TYPES.DOM]: 'wait_retry',
  [FAILURE_TYPES.SELECTOR]: 'alternative_selector',
  [FAILURE_TYPES.NETWORK]: 'exponential_backoff',
  [FAILURE_TYPES.TIMEOUT]: 'increase_timeout',
  [FAILURE_TYPES.PERMISSION]: 'skip_action',
  [FAILURE_TYPES.BF_CACHE]: 'wake_and_retry'
};

// EASY WIN #9: Specialized recovery handlers for each error type
const RECOVERY_HANDLERS = {
  async [FAILURE_TYPES.COMMUNICATION](tabId, error) {
    automationLogger.logRecovery(null, 'comm_failure', 're-inject', 'attempt', { tabId });
    await ensureContentScriptInjected(tabId);
    // Use smart page ready check instead of hardcoded 500ms
    const ready = await pageLoadWatcher.pingContentScript(tabId, 2000);
    if (!ready) {
      automationLogger.logRecovery(null, 'comm_failure', 're-inject', 'failed', { tabId, reason: 'not_responsive' });
    }
    return { recovered: true, method: 'script_reinjection' };
  },

  async [FAILURE_TYPES.DOM](tabId, error) {
    automationLogger.logRecovery(null, 'dom_failure', 'dom_wait', 'attempt', { tabId });
    try {
      await sendMessageWithRetry(tabId, {
        action: 'executeAction',
        tool: 'waitForDOMStable',
        params: { timeout: 3000, stableTime: 500 }
      });
      return { recovered: true, method: 'dom_wait' };
    } catch (e) {
      return { recovered: false, method: 'dom_wait_failed' };
    }
  },

  async [FAILURE_TYPES.SELECTOR](tabId, error, action) {
    automationLogger.logRecovery(null, 'selector_fail', 'alternative', 'pending', { tabId });
    // This is handled by tryAlternativeAction, but we track it
    return { recovered: false, method: 'needs_alternative_selector' };
  },

  async [FAILURE_TYPES.NETWORK](tabId, error) {
    automationLogger.logRecovery(null, 'network_failure', 'dom_wait', 'attempt', { tabId });
    // Use DOM stability check which also monitors network activity
    const stabilityResult = await pageLoadWatcher.waitForDOMStable(tabId, 3000, 500);
    automationLogger.logRecovery(null, 'network_failure', 'dom_wait', stabilityResult?.success ? 'success' : 'failed', { tabId, ...stabilityResult });
    return { recovered: true, method: 'network_wait', details: stabilityResult };
  },

  async [FAILURE_TYPES.TIMEOUT](tabId, error) {
    automationLogger.logRecovery(null, 'timeout', 'page_ready', 'attempt', { tabId });
    // Use smart page ready detection instead of hardcoded 1000ms
    const readyResult = await pageLoadWatcher.waitForPageReady(tabId, {
      maxWait: 3000,
      requireDOMStable: true,
      stableTime: 300
    });
    automationLogger.logRecovery(null, 'timeout', 'page_ready', readyResult?.success ? 'success' : 'failed', { tabId, ...readyResult });
    return { recovered: true, method: 'timeout_extended', details: readyResult };
  },

  async [FAILURE_TYPES.BF_CACHE](tabId, error) {
    automationLogger.logRecovery(null, 'bfcache', 'wake_page', 'attempt', { tabId });
    try {
      await chrome.tabs.update(tabId, { active: true });
      // Use smart page ready detection instead of hardcoded 500ms
      const loadResult = await pageLoadWatcher.waitForPageReady(tabId, {
        maxWait: 2000,
        requireDOMStable: false // Just need tab complete + health check
      });
      automationLogger.logRecovery(null, 'bfcache', 'wake_page', loadResult.success ? 'success' : 'retry', { tabId, waitTime: loadResult.waitTime });
      if (!loadResult.success) {
        // Fallback: re-inject content script
        await ensureContentScriptInjected(tabId);
      }
      return { recovered: true, method: 'page_wakeup', details: loadResult };
    } catch (e) {
      automationLogger.logRecovery(null, 'bfcache', 'wake_page', 'failed', { tabId, error: e.message });
      return { recovered: false, method: 'wakeup_failed', error: e.message };
    }
  }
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
async function ensureContentScriptInjected(tabId, maxRetries = 3) {
  let flight = contentScriptInjectionFlights.get(tabId);
  if (!flight) {
    flight = ensureContentScriptInjectedUnlocked(tabId, maxRetries);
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

async function ensureContentScriptInjectedUnlocked(tabId, maxRetries = 3) {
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

      // Clear re-injection guards so content scripts re-initialize with fresh extension context.
      // After extension reload, old content scripts have invalidated chrome.runtime contexts.
      // This lets the new injection create scripts with valid chrome.runtime.id.
      commitsAtInjection = contentScriptDocumentCommits.get(tabId) || 0;
      await chrome.scripting.executeScript({
        target: { tabId, frameIds: [0] },
        world: 'ISOLATED',
        injectImmediately: true,
        func: () => {
          globalThis.__FSB_AUTOMATION_LOGGER_LOADED__ = false;
          if (window.FSB) window.FSB = undefined;
          window.__FSB_SKIP_INIT__ = false;
        }
      });

      await chrome.scripting.executeScript({
        target: { tabId, frameIds: [0] },  // frameIds: [0] = main frame only
        files: CONTENT_SCRIPT_FILES,
        world: 'ISOLATED',  // Explicitly specify isolated world
        injectImmediately: true  // Don't wait for document_idle
      });
      // The document now holds a content script, unless it left meanwhile.
      if (!documentLeft()) contentScriptAbsentTabs.delete(tabId);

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

function fsbTriggerObserveWatchdogName(triggerId) {
  return FSB_TRIGGER_OBSERVE_WATCHDOG_PREFIX + triggerId;
}

function fsbTriggerSnapshotId(snap) {
  return snap && typeof snap.trigger_id === 'string' && snap.trigger_id ? snap.trigger_id : null;
}

function fsbTriggerIsLiveObserveSnapshot(snap) {
  if (!snap || snap.status !== 'armed') return false;
  return snap.watch === 'live-observe' || snap.watch === 'live_observe' || snap.mode === 'live-observe';
}

function fsbTriggerIsRefreshPollSnapshot(snap) {
  if (!snap || snap.status !== 'armed') return false;
  return snap.watch === 'refresh-poll' || snap.watch === 'refresh_poll' || snap.mode === 'refresh-poll';
}

const fsbTriggerRefreshPollTabLocks = new Map();
const fsbTriggerRefreshPollPendingTabRescans = new Map();

function fsbTriggerValidateRefreshPollOwnership(snap) {
  const tabId = Number(snap && snap.target_tab_id);
  const rawAgentId = snap && snap.agent_id;
  const agentId = (typeof rawAgentId === 'string') ? rawAgentId.trim() : '';
  const base = {
    requestedTabId: Number.isFinite(tabId) ? tabId : snap && snap.target_tab_id,
    requestingAgentId: agentId || rawAgentId || null
  };

  if (!Number.isFinite(tabId)) {
    return Object.assign({ ok: false, code: 'INVALID_TAB_ID' }, base);
  }
  if (!agentId) {
    return Object.assign({ ok: false, code: 'AGENT_NOT_REGISTERED' }, base, {
      requestedTabId: tabId,
      requestingAgentId: agentId || null
    });
  }

  const registry = globalThis && globalThis.fsbAgentRegistryInstance;
  if (!registry) {
    return Object.assign({ ok: false, code: 'AGENT_REGISTRY_UNAVAILABLE' }, base, {
      requestedTabId: tabId,
      requestingAgentId: agentId
    });
  }

  if (typeof registry.hasAgent === 'function' && registry.hasAgent(agentId) === false) {
    return {
      ok: false,
      code: 'AGENT_NOT_REGISTERED',
      requestedTabId: tabId,
      requestingAgentId: agentId
    };
  }

  const owner = (typeof registry.getOwner === 'function') ? registry.getOwner(tabId) : null;
  if (owner && owner !== agentId) {
    return {
      ok: false,
      code: 'TAB_NOT_OWNED',
      ownerAgentId: owner,
      requestedTabId: tabId,
      requestingAgentId: agentId
    };
  }

  const snapshotOwnershipToken = snap && typeof snap.ownership_token === 'string'
    ? snap.ownership_token
    : (snap && typeof snap.ownershipToken === 'string' ? snap.ownershipToken : undefined);
  const tabMetadata = (typeof registry.getTabMetadata === 'function') ? registry.getTabMetadata(tabId) : null;
  const registryOwnershipToken = tabMetadata && typeof tabMetadata.ownershipToken === 'string'
    ? tabMetadata.ownershipToken
    : null;
  if (registryOwnershipToken && !snapshotOwnershipToken) {
    return {
      ok: false,
      code: 'TAB_NOT_OWNED',
      ownerAgentId: owner || null,
      requestedTabId: tabId,
      requestingAgentId: agentId
    };
  }

  if (typeof registry.isOwnedBy === 'function' && registry.isOwnedBy(tabId, agentId, snapshotOwnershipToken) === false) {
    return {
      ok: false,
      code: 'TAB_NOT_OWNED',
      ownerAgentId: owner || null,
      requestedTabId: tabId,
      requestingAgentId: agentId
    };
  }

  return { ok: true, tabId, agentId, registry };
}

function fsbTriggerExtractKind(snap) {
  const condition = snap && snap.condition && typeof snap.condition === 'object' ? snap.condition : {};
  return snap.extract || condition.extract || 'text';
}

function fsbTriggerAttrName(snap) {
  const condition = snap && snap.condition && typeof snap.condition === 'object' ? snap.condition : {};
  return snap.attrName || snap.attribute || condition.attrName || condition.attribute || null;
}

function fsbTriggerObserveMessage(snap) {
  return {
    action: 'triggerObserveStart',
    trigger_id: fsbTriggerSnapshotId(snap),
    selector: snap.selector,
    extract: fsbTriggerExtractKind(snap),
    attrName: fsbTriggerAttrName(snap)
  };
}

async function fsbTriggerArmObserveWatchdog(triggerId) {
  if (!triggerId || !chrome.alarms || typeof chrome.alarms.create !== 'function') return;
  try {
    const created = chrome.alarms.create(fsbTriggerObserveWatchdogName(triggerId), {
      periodInMinutes: FSB_TRIGGER_OBSERVE_WATCHDOG_PERIOD_MINUTES
    });
    if (created && typeof created.catch === 'function') {
      created.catch(function() { /* best-effort */ });
    }
  } catch (_e) { /* best-effort */ }
}

async function fsbTriggerClearObserveWatchdog(triggerId) {
  if (!triggerId || !chrome.alarms || typeof chrome.alarms.clear !== 'function') return;
  try {
    const cleared = chrome.alarms.clear(fsbTriggerObserveWatchdogName(triggerId));
    if (cleared && typeof cleared.catch === 'function') {
      cleared.catch(function() { /* best-effort */ });
    }
  } catch (_e) { /* best-effort */ }
}

async function fsbTriggerSendTabMessage(tabId, payload) {
  if (!Number.isFinite(Number(tabId)) || !chrome.tabs || typeof chrome.tabs.sendMessage !== 'function') {
    return { ok: false, reason: 'tabs_unavailable' };
  }
  try {
    await chrome.tabs.sendMessage(Number(tabId), payload);
    return { ok: true };
  } catch (err) {
    return { ok: false, reason: 'send_failed', error: err && err.message ? err.message : String(err) };
  }
}

// Build a short human-readable caption from a trigger snapshot for the
// on-page progress overlay. Auto-derived (no caller input) so the trigger tool
// schema stays free of visual_reason. Output is single-line, ~80 chars max.
function fsbTriggerBuildCaption(snap) {
  if (!snap || typeof snap !== 'object') return 'Watching DOM for change';
  const selector = typeof snap.selector === 'string' && snap.selector ? snap.selector : 'element';
  const condition = (snap.condition && typeof snap.condition === 'object') ? snap.condition : {};
  const watch = snap.watch || snap.mode || 'live-observe';
  const watchSuffix = watch === 'refresh-poll'
    ? (Number.isFinite(Number(snap.poll_interval_ms))
        ? ' (poll ' + Math.round(Number(snap.poll_interval_ms) / 1000) + 's)'
        : ' (poll)')
    : ' (live)';

  let detail = 'changed';
  if (condition.combinator) {
    const kids = Array.isArray(condition.conditions) ? condition.conditions.length : 0;
    detail = String(condition.combinator).toUpperCase() + ' of ' + kids + ' conditions';
  } else {
    const kind = String(condition.kind || '').toLowerCase();
    if (kind === 'threshold') {
      const op = condition.operator || '>=';
      const target = condition.target != null ? String(condition.target) : '?';
      const hyst = Number.isFinite(Number(condition.hysteresis)) && Number(condition.hysteresis) > 0
        ? ' ±' + condition.hysteresis
        : '';
      detail = op + ' ' + target + hyst;
    } else if (kind === 'equals') {
      detail = '= ' + (condition.value != null ? String(condition.value) : '?');
    } else if (kind === 'contains') {
      const v = condition.value != null ? String(condition.value) : '';
      detail = 'contains "' + (v.length > 24 ? v.slice(0, 21) + '...' : v) + '"';
    } else if (kind === 'regex') {
      const p = condition.pattern != null ? String(condition.pattern) : '';
      detail = '/' + (p.length > 24 ? p.slice(0, 21) + '...' : p) + '/';
    } else if (kind === 'percent_change' || kind === 'delta_percent') {
      detail = '±' + (condition.percent != null ? String(condition.percent) : '?') + '%';
    } else if (kind === 'changed' || !kind) {
      detail = 'changed';
    } else {
      detail = kind;
    }
  }
  const caption = 'Watching ' + selector + ' ' + detail + watchSuffix;
  return caption.length > 120 ? caption.slice(0, 117) + '...' : caption;
}

// Count active vs terminal triggers on a given tab. Used to drive both the
// toolbar watch claim and the in-page TriggerBadge tally. Reads from
// FsbTriggerStore.hydrate() which is the same source of truth list_triggers
// exposes, so both presentations stay consistent with MCP-visible state.
async function fsbTriggerCountsForTab(tabId) {
  const numericTabId = Number(tabId);
  if (!Number.isFinite(numericTabId)
      || typeof FsbTriggerStore === 'undefined'
      || !FsbTriggerStore
      || typeof FsbTriggerStore.hydrate !== 'function') {
    return { watching: 0, fired: 0 };
  }
  let envelope = null;
  try {
    envelope = await FsbTriggerStore.hydrate();
  } catch (_e) {
    return { watching: 0, fired: 0 };
  }
  const records = envelope && envelope.records && typeof envelope.records === 'object'
    ? envelope.records
    : {};
  let watching = 0;
  let fired = 0;
  const keys = Object.keys(records);
  for (let i = 0; i < keys.length; i++) {
    const snap = records[keys[i]];
    if (!snap || typeof snap !== 'object') continue;
    if (Number(snap.target_tab_id) !== numericTabId) continue;
    if (snap.status === 'armed' || snap.status === 'needs_attention' || snap.status === 'blocked') {
      watching++;
    } else if (snap.status === 'fired') {
      fired++;
    }
  }
  return { watching, fired };
}

async function fsbTriggerSyncActionIconWatchingForTab(tabId) {
  const counts = await fsbTriggerCountsForTab(tabId);
  try {
    if (globalThis.fsbActionIcon) {
      globalThis.fsbActionIcon.setWatching(counts.watching > 0, Number(tabId));
    }
  } catch (_e) { /* icon is presentation-only */ }
  return counts;
}

async function fsbTriggerStartObserveForSnapshot(snap, reason) {
  const triggerId = fsbTriggerSnapshotId(snap);
  const tabId = Number(snap && snap.target_tab_id);
  if (!triggerId || !Number.isFinite(tabId) || !snap.selector) {
    return { ok: false, reason: 'invalid_snapshot' };
  }
  await ensureContentScriptInjected(tabId);
  const observeResult = await fsbTriggerSendTabMessage(tabId, fsbTriggerObserveMessage(snap));
  const caption = fsbTriggerBuildCaption(snap);
  const counts = await fsbTriggerSyncActionIconWatchingForTab(tabId);
  const pulseResult = await fsbTriggerSendTabMessage(tabId, {
    action: 'triggerPulseStart',
    selector: snap.selector,
    reason: reason || 'trigger-watch',
    trigger_id: triggerId,
    caption: caption,
    watch_mode: snap.watch || snap.mode || 'live-observe',
    counts: counts
  });
  await fsbTriggerArmObserveWatchdog(triggerId);
  return { ok: observeResult.ok !== false, observe: observeResult, pulse: pulseResult };
}

async function fsbTriggerStopObserveForSnapshot(snap) {
  const triggerId = fsbTriggerSnapshotId(snap);
  const tabId = Number(snap && snap.target_tab_id);
  if (!triggerId || !Number.isFinite(tabId)) return;
  await fsbTriggerSendTabMessage(tabId, { action: 'triggerObserveStop', trigger_id: triggerId });
  const counts = await fsbTriggerSyncActionIconWatchingForTab(tabId);
  await fsbTriggerSendTabMessage(tabId, {
    action: 'triggerPulseStop',
    trigger_id: triggerId,
    counts: counts
  });
}

function fsbTriggerCopyReportedAttributes(attributes) {
  if (!attributes || typeof attributes !== 'object' || Array.isArray(attributes)) return null;
  const out = {};
  Object.keys(attributes).slice(0, 50).forEach((name) => {
    const value = attributes[name];
    if (typeof name === 'string' && typeof value === 'string') {
      out[name] = value.slice(0, FSB_TRIGGER_REPORTED_TEXT_MAX);
    }
  });
  return Object.keys(out).length ? out : null;
}

async function fsbTriggerWaitForRefreshPollReady(tabId) {
  if (typeof pageLoadWatcher !== 'undefined'
      && pageLoadWatcher
      && typeof pageLoadWatcher.waitForPageReady === 'function') {
    try {
      const ready = await pageLoadWatcher.waitForPageReady(tabId, {
        maxWait: 30000,
        requireDOMStable: false
      });
      if (ready && ready.success !== false) return ready;
    } catch (_err) { /* fall through to explicit tab completion polling */ }
  }

  if (!chrome.tabs || typeof chrome.tabs.get !== 'function') {
    return { success: false, method: 'tabs-unavailable' };
  }

  const deadline = Date.now() + 30000;
  while (Date.now() < deadline) {
    try {
      const tab = await chrome.tabs.get(tabId);
      if (!tab || tab.status === 'complete') {
        return { success: true, method: 'tabs.get' };
      }
    } catch (err) {
      return { success: false, method: 'tabs.get-error', error: err && err.message ? err.message : String(err) };
    }
    await new Promise(resolve => setTimeout(resolve, 250));
  }
  return { success: false, method: 'tabs.get-timeout' };
}

async function fsbTriggerSendRefreshPollRead(tabId, snap) {
  if (!Number.isFinite(Number(tabId)) || !chrome.tabs || typeof chrome.tabs.sendMessage !== 'function') {
    return { ok: false, success: false, reason: 'tabs_unavailable' };
  }
  const numericTabId = Number(tabId);
  await ensureContentScriptInjected(tabId);
  return chrome.tabs.sendMessage(numericTabId, {
    action: 'triggerRead',
    selector: snap.selector,
    extract: fsbTriggerExtractKind(snap),
    attrName: fsbTriggerAttrName(snap)
  }, { frameId: 0 });
}


async function fsbTriggerGetRefreshPollTabState(tabId) {
  if (!chrome.tabs || typeof chrome.tabs.get !== 'function') {
    return { blocked: false, url: '' };
  }
  try {
    const tab = await chrome.tabs.get(tabId);
    const url = tab && (typeof tab.url === 'string' ? tab.url : (typeof tab.pendingUrl === 'string' ? tab.pendingUrl : ''));
    if (!url || isRestrictedURL(url)) {
      return { blocked: true, blocked_reason: 'restricted_url', url: url || '' };
    }
    return { blocked: false, url };
  } catch (err) {
    return {
      blocked: true,
      blocked_reason: 'restricted_url',
      url: '',
      error: err && err.message ? err.message : String(err)
    };
  }
}

function fsbTriggerBuildBlockedAttention(snap, blockedReason, url, extra) {
  return Object.assign({
    selector: snap && snap.selector,
    code: 'TRIGGER_PAGE_BLOCKED',
    blocked_reason: blockedReason || 'challenge',
    url: typeof url === 'string' ? url : ''
  }, extra || {});
}

async function fsbTriggerMarkRefreshPollAttention(triggerId, snap, reason, extra) {
  if (!triggerId || typeof triggerId !== 'string') {
    return { ok: false, reason: 'invalid_trigger_id' };
  }
  if (typeof FsbTriggerStore === 'undefined' || !FsbTriggerStore || typeof FsbTriggerStore.writeSnapshot !== 'function') {
    return { ok: false, reason: 'store_unavailable' };
  }
  const now = Date.now();
  if (reason === 'blocked') {
    snap.status = 'blocked';
  } else {
    snap.status = 'needs_attention';
  }
  snap.attention_reason = reason;
  snap.attention_at = now;
  snap.last_attention = Object.assign({ reason, at: now }, extra || {});
  await FsbTriggerStore.writeSnapshot(triggerId, snap);
  return { ok: true, action: snap.status, reason };
}

function fsbTriggerCollectDueRefreshPollSnapshots(records, tabId, nowMs, requiredTriggerId) {
  if (!records || typeof records !== 'object') return [];
  const out = [];
  const numericTabId = Number(tabId);
  const keys = Object.keys(records);
  for (let i = 0; i < keys.length; i++) {
    const key = keys[i];
    let snapshot = records[key];
    if (!fsbTriggerIsRefreshPollSnapshot(snapshot)) continue;
    if (Number(snapshot.target_tab_id) !== numericTabId) continue;
    const triggerId = fsbTriggerSnapshotId(snapshot) || key;
    if (triggerId === requiredTriggerId || Number(snapshot.next_poll_at || 0) <= nowMs) {
      if (!fsbTriggerSnapshotId(snapshot) && typeof key === 'string' && key) {
        snapshot = Object.assign({ trigger_id: key }, snapshot);
      }
      out.push(snapshot);
    }
  }
  return out;
}

function fsbTriggerAddRefreshPollCandidate(candidates, seen, snap, fallbackTriggerId, tabId) {
  if (!fsbTriggerIsRefreshPollSnapshot(snap)) return;
  if (Number(snap.target_tab_id) !== Number(tabId)) return;
  const triggerId = fsbTriggerSnapshotId(snap) || fallbackTriggerId;
  if (!triggerId || seen[triggerId]) return;
  seen[triggerId] = true;
  candidates.push({ triggerId, snap });
}

async function fsbTriggerReadRefreshPollRecords() {
  if (typeof FsbTriggerStore === 'undefined' || !FsbTriggerStore) return {};
  if (typeof FsbTriggerStore.hydrate === 'function') {
    const envelope = await FsbTriggerStore.hydrate();
    return envelope && envelope.records && typeof envelope.records === 'object'
      ? envelope.records
      : {};
  }
  return {};
}

async function fsbTriggerWithRefreshPollTabLock(tabId, task) {
  const key = String(Number(tabId));
  const existing = fsbTriggerRefreshPollTabLocks.get(key);
  if (existing) {
    fsbTriggerRefreshPollPendingTabRescans.set(key, true);
    return existing;
  }
  const promise = Promise.resolve()
    .then(async () => {
      const result = await task();
      while (fsbTriggerRefreshPollPendingTabRescans.get(key)) {
        fsbTriggerRefreshPollPendingTabRescans.delete(key);
        await fsbTriggerRunRefreshPollTabBatchUnlocked(Number(tabId), null, null);
      }
      return result;
    })
    .finally(() => {
      if (fsbTriggerRefreshPollTabLocks.get(key) === promise) {
        fsbTriggerRefreshPollTabLocks.delete(key);
      }
      fsbTriggerRefreshPollPendingTabRescans.delete(key);
    });
  fsbTriggerRefreshPollTabLocks.set(key, promise);
  return promise;
}

async function fsbTriggerEvaluateRefreshPollAfterReload(triggerId, snap, tabId, preReloadTab, postReloadTab) {
  if (!fsbTriggerIsRefreshPollSnapshot(snap)) {
    return { ok: true, ignored: true };
  }
  if (!snap.selector) {
    return fsbTriggerMarkRefreshPollAttention(triggerId, snap, 'invalid_selector');
  }
  if (postReloadTab && postReloadTab.blocked) {
    return fsbTriggerMarkRefreshPollAttention(triggerId, snap, 'blocked',
      fsbTriggerBuildBlockedAttention(snap, 'restricted_url', postReloadTab.url, { error: postReloadTab.error }));
  }

  let readResult;
  try {
    readResult = await fsbTriggerSendRefreshPollRead(tabId, snap);
  } catch (err) {
    return fsbTriggerMarkRefreshPollAttention(triggerId, snap, 'read_failed', {
      selector: snap.selector,
      error: err && err.message ? err.message : String(err)
    });
  }

  if (readResult && readResult.code === 'TRIGGER_PAGE_BLOCKED') {
    return fsbTriggerMarkRefreshPollAttention(triggerId, snap, 'blocked',
      fsbTriggerBuildBlockedAttention(snap, readResult.blocked_reason, readResult.url));
  }
  if (readResult && (readResult.code === 'ELEMENT_NOT_FOUND' || readResult.reason === 'element_not_found')) {
    return fsbTriggerMarkRefreshPollAttention(triggerId, snap, 'element_not_found', { selector: snap.selector, code: 'ELEMENT_NOT_FOUND' });
  }
  if (!readResult || readResult.success === false || readResult.ok === false || !readResult.value || typeof readResult.value !== 'object') {
    return fsbTriggerMarkRefreshPollAttention(triggerId, snap, 'read_failed', {
      selector: snap.selector,
      code: readResult && readResult.code,
      error: readResult && (readResult.error || readResult.reason)
    });
  }

  const value = readResult.value;
  const now = Date.now();
  snap.reported_value = (typeof value.text === 'string')
    ? value.text.slice(0, FSB_TRIGGER_REPORTED_TEXT_MAX)
    : snap.last_value;
  const attrs = fsbTriggerCopyReportedAttributes(value.attributes);
  if (attrs) snap.reported_attributes = attrs;
  const reportedUrl = fsbTriggerFirstString(
    readResult && readResult.url,
    readResult && readResult.current_url,
    postReloadTab && postReloadTab.url,
    preReloadTab && preReloadTab.url,
    snap.reported_url,
    snap.url
  );
  if (reportedUrl) snap.reported_url = reportedUrl;
  snap.last_reported_at = now;
  await FsbTriggerStore.writeSnapshot(triggerId, snap);

  let seamResult = { ok: false, reason: 'lifecycle_unavailable' };
  if (typeof FsbTriggerLifecycle !== 'undefined'
      && FsbTriggerLifecycle
      && typeof FsbTriggerLifecycle.handleTriggerAlarm === 'function'
      && FsbTriggerLifecycle.TRIGGER_ALARM_PREFIX) {
    seamResult = await FsbTriggerLifecycle.handleTriggerAlarm({
      name: FsbTriggerLifecycle.TRIGGER_ALARM_PREFIX + triggerId
    });
  }
  await fsbTriggerSyncActionIconWatchingForTab(tabId);

  if (seamResult && seamResult.action !== 'fired'
      && typeof FsbTriggerLifecycle !== 'undefined'
      && FsbTriggerLifecycle
      && typeof FsbTriggerLifecycle.scheduleNextRefreshPollAlarm === 'function') {
    const latestSnap = await FsbTriggerStore.readSnapshot(triggerId);
    if (fsbTriggerIsRefreshPollSnapshot(latestSnap) && latestSnap.status === 'armed') {
      await fsbTriggerSendTabMessage(tabId, {
        action: 'triggerPulseStart',
        selector: latestSnap.selector,
        reason: 'refresh-poll'
      });
      await FsbTriggerLifecycle.scheduleNextRefreshPollAlarm(latestSnap, Date.now());
      await FsbTriggerStore.writeSnapshot(triggerId, latestSnap);
    }
  }

  return { ok: true, action: 'evaluated', result: seamResult };
}

async function fsbTriggerRunRefreshPollTabBatch(requiredTriggerId, requiredSnap) {
  const tabId = Number(requiredSnap && requiredSnap.target_tab_id);
  if (!Number.isFinite(tabId)) {
    return fsbTriggerRunRefreshPollTick(requiredTriggerId, requiredSnap);
  }
  return fsbTriggerWithRefreshPollTabLock(tabId, () => (
    fsbTriggerRunRefreshPollTabBatchUnlocked(tabId, requiredTriggerId, requiredSnap)
  ));
}

async function fsbTriggerRunRefreshPollTabBatchUnlocked(tabId, requiredTriggerId, requiredSnap) {
  if (typeof FsbTriggerStore === 'undefined'
      || !FsbTriggerStore
      || typeof FsbTriggerStore.writeSnapshot !== 'function'
      || typeof FsbTriggerStore.readSnapshot !== 'function') {
    return { ok: false, reason: 'store_unavailable' };
  }

  const records = await fsbTriggerReadRefreshPollRecords();
  const dueSnapshots = fsbTriggerCollectDueRefreshPollSnapshots(records, tabId, Date.now(), requiredTriggerId);
  const seen = {};
  const candidates = [];
  for (let i = 0; i < dueSnapshots.length; i++) {
    fsbTriggerAddRefreshPollCandidate(candidates, seen, dueSnapshots[i], null, tabId);
  }
  fsbTriggerAddRefreshPollCandidate(candidates, seen, requiredSnap, requiredTriggerId, tabId);

  const results = {};
  const eligible = [];
  for (let i = 0; i < candidates.length; i++) {
    const item = candidates[i];
    if (!item.snap.selector) {
      results[item.triggerId] = await fsbTriggerMarkRefreshPollAttention(item.triggerId, item.snap, 'invalid_selector');
      continue;
    }
    const ownership = fsbTriggerValidateRefreshPollOwnership(item.snap);
    if (!ownership || ownership.ok !== true) {
      results[item.triggerId] = await fsbTriggerMarkRefreshPollAttention(
        item.triggerId,
        item.snap,
        'ownership_failed',
        ownership || { code: 'OWNERSHIP_VALIDATION_FAILED' }
      );
      continue;
    }
    eligible.push({ triggerId: item.triggerId, snap: item.snap, ownership });
  }

  if (!eligible.length) {
    return { ok: true, action: 'refresh_poll_batch_empty', tab_id: tabId, results };
  }

  if (!chrome.tabs || typeof chrome.tabs.reload !== 'function') {
    for (let i = 0; i < eligible.length; i++) {
      const item = eligible[i];
      results[item.triggerId] = await fsbTriggerMarkRefreshPollAttention(item.triggerId, item.snap, 'read_failed', {
        selector: item.snap.selector,
        code: 'TABS_UNAVAILABLE',
        requestedTabId: tabId,
        requestingAgentId: item.ownership.agentId
      });
    }
    return { ok: true, action: 'refresh_poll_batch_attention', tab_id: tabId, results };
  }

  const preReloadTab = await fsbTriggerGetRefreshPollTabState(tabId);
  if (preReloadTab && preReloadTab.blocked) {
    for (let i = 0; i < eligible.length; i++) {
      const item = eligible[i];
      results[item.triggerId] = await fsbTriggerMarkRefreshPollAttention(item.triggerId, item.snap, 'blocked',
        fsbTriggerBuildBlockedAttention(item.snap, 'restricted_url', preReloadTab.url, { error: preReloadTab.error }));
    }
    return { ok: true, action: 'refresh_poll_batch_blocked', tab_id: tabId, results };
  }

  const registry = eligible[0] && eligible[0].ownership && eligible[0].ownership.registry;
  if (registry && typeof registry.stampAgentNavigation === 'function') {
    try {
      registry.stampAgentNavigation(tabId);
    } catch (_err) { /* best-effort navigation stamp */ }
  }

  let postReloadTab = null;
  try {
    await chrome.tabs.reload(tabId);
    await fsbTriggerWaitForRefreshPollReady(tabId);
    postReloadTab = await fsbTriggerGetRefreshPollTabState(tabId);
  } catch (err) {
    for (let i = 0; i < eligible.length; i++) {
      const item = eligible[i];
      results[item.triggerId] = await fsbTriggerMarkRefreshPollAttention(item.triggerId, item.snap, 'read_failed', {
        selector: item.snap.selector,
        error: err && err.message ? err.message : String(err)
      });
    }
    return { ok: true, action: 'refresh_poll_batch_attention', tab_id: tabId, results };
  }

  if (postReloadTab && postReloadTab.blocked) {
    for (let i = 0; i < eligible.length; i++) {
      const item = eligible[i];
      results[item.triggerId] = await fsbTriggerMarkRefreshPollAttention(item.triggerId, item.snap, 'blocked',
        fsbTriggerBuildBlockedAttention(item.snap, 'restricted_url', postReloadTab.url, { error: postReloadTab.error }));
    }
    return { ok: true, action: 'refresh_poll_batch_blocked', tab_id: tabId, results };
  }

  for (let i = 0; i < eligible.length; i++) {
    const item = eligible[i];
    try {
      const latestSnap = await FsbTriggerStore.readSnapshot(item.triggerId);
      if (!fsbTriggerIsRefreshPollSnapshot(latestSnap) || Number(latestSnap.target_tab_id) !== Number(tabId)) {
        results[item.triggerId] = { ok: true, ignored: true };
        continue;
      }
      results[item.triggerId] = await fsbTriggerEvaluateRefreshPollAfterReload(
        item.triggerId,
        latestSnap,
        tabId,
        preReloadTab,
        postReloadTab
      );
    } catch (err) {
      results[item.triggerId] = await fsbTriggerMarkRefreshPollAttention(item.triggerId, item.snap, 'read_failed', {
        selector: item.snap.selector,
        error: err && err.message ? err.message : String(err)
      });
    }
  }

  return {
    ok: true,
    action: 'refresh_poll_batch',
    tab_id: tabId,
    batch_size: eligible.length,
    results
  };
}

async function fsbTriggerRunRefreshPollTick(triggerId, snap) {
  if (!triggerId || typeof triggerId !== 'string') {
    return { ok: false, reason: 'invalid_trigger_id' };
  }
  if (!fsbTriggerIsRefreshPollSnapshot(snap)) {
    return { ok: true, ignored: true };
  }
  if (!snap.selector) {
    return fsbTriggerMarkRefreshPollAttention(triggerId, snap, 'invalid_selector');
  }
  if (typeof FsbTriggerStore === 'undefined'
      || !FsbTriggerStore
      || typeof FsbTriggerStore.writeSnapshot !== 'function'
      || typeof FsbTriggerStore.readSnapshot !== 'function') {
    return { ok: false, reason: 'store_unavailable' };
  }

  const ownership = fsbTriggerValidateRefreshPollOwnership(snap);
  if (!ownership || ownership.ok !== true) {
    return fsbTriggerMarkRefreshPollAttention(
      triggerId,
      snap,
      'ownership_failed',
      ownership || { code: 'OWNERSHIP_VALIDATION_FAILED' }
    );
  }
  const tabId = ownership.tabId;
  const registry = ownership.registry;

  if (!chrome.tabs || typeof chrome.tabs.reload !== 'function') {
    return fsbTriggerMarkRefreshPollAttention(triggerId, snap, 'read_failed', {
      selector: snap.selector,
      code: 'TABS_UNAVAILABLE',
      requestedTabId: tabId,
      requestingAgentId: ownership.agentId
    });
  }

  const preReloadTab = await fsbTriggerGetRefreshPollTabState(tabId);
  if (preReloadTab && preReloadTab.blocked) {
    return fsbTriggerMarkRefreshPollAttention(triggerId, snap, 'blocked',
      fsbTriggerBuildBlockedAttention(snap, 'restricted_url', preReloadTab.url, { error: preReloadTab.error }));
  }

  if (registry && typeof registry.stampAgentNavigation === 'function') {
    try {
      registry.stampAgentNavigation(tabId);
    } catch (_err) { /* best-effort navigation stamp */ }
  }

  let readResult;
  let postReloadTab = null;
  try {
    await chrome.tabs.reload(tabId);
    await fsbTriggerWaitForRefreshPollReady(tabId);

    postReloadTab = await fsbTriggerGetRefreshPollTabState(tabId);
    if (postReloadTab && postReloadTab.blocked) {
      return fsbTriggerMarkRefreshPollAttention(triggerId, snap, 'blocked',
        fsbTriggerBuildBlockedAttention(snap, 'restricted_url', postReloadTab.url, { error: postReloadTab.error }));
    }

    readResult = await fsbTriggerSendRefreshPollRead(tabId, snap);
  } catch (err) {
    return fsbTriggerMarkRefreshPollAttention(triggerId, snap, 'read_failed', {
      selector: snap.selector,
      error: err && err.message ? err.message : String(err)
    });
  }

  if (readResult && readResult.code === 'TRIGGER_PAGE_BLOCKED') {
    return fsbTriggerMarkRefreshPollAttention(triggerId, snap, 'blocked',
      fsbTriggerBuildBlockedAttention(snap, readResult.blocked_reason, readResult.url));
  }
  if (readResult && (readResult.code === 'ELEMENT_NOT_FOUND' || readResult.reason === 'element_not_found')) {
    return fsbTriggerMarkRefreshPollAttention(triggerId, snap, 'element_not_found', { selector: snap.selector, code: 'ELEMENT_NOT_FOUND' });
  }
  if (!readResult || readResult.success === false || readResult.ok === false || !readResult.value || typeof readResult.value !== 'object') {
    return fsbTriggerMarkRefreshPollAttention(triggerId, snap, 'read_failed', {
      selector: snap.selector,
      code: readResult && readResult.code,
      error: readResult && (readResult.error || readResult.reason)
    });
  }

  const value = readResult.value;
  const now = Date.now();
  snap.reported_value = (typeof value.text === 'string')
    ? value.text.slice(0, FSB_TRIGGER_REPORTED_TEXT_MAX)
    : snap.last_value;
  const attrs = fsbTriggerCopyReportedAttributes(value.attributes);
  if (attrs) snap.reported_attributes = attrs;
  const reportedUrl = fsbTriggerFirstString(
    readResult && readResult.url,
    readResult && readResult.current_url,
    postReloadTab && postReloadTab.url,
    preReloadTab && preReloadTab.url,
    snap.reported_url,
    snap.url
  );
  if (reportedUrl) snap.reported_url = reportedUrl;
  snap.last_reported_at = now;
  await FsbTriggerStore.writeSnapshot(triggerId, snap);

  let seamResult = { ok: false, reason: 'lifecycle_unavailable' };
  if (typeof FsbTriggerLifecycle !== 'undefined'
      && FsbTriggerLifecycle
      && typeof FsbTriggerLifecycle.handleTriggerAlarm === 'function'
      && FsbTriggerLifecycle.TRIGGER_ALARM_PREFIX) {
    seamResult = await FsbTriggerLifecycle.handleTriggerAlarm({
      name: FsbTriggerLifecycle.TRIGGER_ALARM_PREFIX + triggerId
    });
  }
  await fsbTriggerSyncActionIconWatchingForTab(tabId);

  if (seamResult && seamResult.action !== 'fired'
      && typeof FsbTriggerLifecycle !== 'undefined'
      && FsbTriggerLifecycle
      && typeof FsbTriggerLifecycle.scheduleNextRefreshPollAlarm === 'function') {
    const latestSnap = await FsbTriggerStore.readSnapshot(triggerId);
    if (fsbTriggerIsRefreshPollSnapshot(latestSnap) && latestSnap.status === 'armed') {
      await fsbTriggerSendTabMessage(tabId, {
        action: 'triggerPulseStart',
        selector: latestSnap.selector,
        reason: 'refresh-poll'
      });
      await FsbTriggerLifecycle.scheduleNextRefreshPollAlarm(latestSnap, Date.now());
      await FsbTriggerStore.writeSnapshot(triggerId, latestSnap);
    }
  }

  return { ok: true, action: 'evaluated', result: seamResult };
}

async function fsbTriggerHandleRefreshPollAlarm(alarm) {
  if (typeof FsbTriggerLifecycle === 'undefined'
      || !FsbTriggerLifecycle
      || !FsbTriggerLifecycle.TRIGGER_ALARM_PREFIX
      || !alarm
      || typeof alarm.name !== 'string'
      || !alarm.name.startsWith(FsbTriggerLifecycle.TRIGGER_ALARM_PREFIX)) {
    return { handled: false };
  }

  const triggerId = alarm.name.slice(FsbTriggerLifecycle.TRIGGER_ALARM_PREFIX.length);
  if (!triggerId) {
    return { handled: false, reason: 'malformed_alarm_name' };
  }

  if (typeof FsbTriggerStore === 'undefined' || !FsbTriggerStore || typeof FsbTriggerStore.readSnapshot !== 'function') {
    return { handled: false, reason: 'store_unavailable' };
  }

  try {
    const snap = await FsbTriggerStore.readSnapshot(triggerId);
    if (!fsbTriggerIsRefreshPollSnapshot(snap)) {
      return { handled: false };
    }
    const result = await fsbTriggerRunRefreshPollTabBatch(triggerId, snap);
    return Object.assign({ handled: true }, result || {});
  } catch (err) {
    try {
      if (typeof FsbTriggerStore !== 'undefined'
          && FsbTriggerStore
          && typeof FsbTriggerStore.readSnapshot === 'function'
          && typeof FsbTriggerStore.writeSnapshot === 'function') {
        const latestSnap = await FsbTriggerStore.readSnapshot(triggerId);
        if (fsbTriggerIsRefreshPollSnapshot(latestSnap)) {
          await fsbTriggerMarkRefreshPollAttention(triggerId, latestSnap, 'refresh_poll_failed', {
            error: err && err.message ? err.message : String(err)
          });
        }
      }
    } catch (_markErr) { /* preserve the original failure result */ }
    return {
      handled: true,
      ok: false,
      reason: 'refresh_poll_failed',
      error: err && err.message ? err.message : String(err)
    };
  }
}

async function fsbTriggerHandleValueReport(request, sender) {
  const triggerId = request && typeof request.trigger_id === 'string' ? request.trigger_id : null;
  if (!triggerId) return { ok: false, reason: 'invalid_trigger_id' };
  if (typeof FsbTriggerStore === 'undefined' || !FsbTriggerStore || typeof FsbTriggerStore.readSnapshot !== 'function') {
    return { ok: false, reason: 'store_unavailable' };
  }

  const snap = await FsbTriggerStore.readSnapshot(triggerId);
  if (!snap || snap.status !== 'armed') {
    return { ok: true, ignored: true };
  }

  const senderTabId = sender && sender.tab ? Number(sender.tab.id) : null;
  if (Number.isFinite(Number(snap.target_tab_id))
      && (!Number.isFinite(senderTabId) || Number(snap.target_tab_id) !== senderTabId)) {
    return { ok: true, ignored: true, reason: 'foreign_tab' };
  }

  const value = request.value && typeof request.value === 'object' ? request.value : {};
  const now = Date.now();
  snap.reported_value = (typeof value.text === 'string')
    ? value.text.slice(0, FSB_TRIGGER_REPORTED_TEXT_MAX)
    : snap.last_value;
  const attrs = fsbTriggerCopyReportedAttributes(value.attributes);
  if (attrs) snap.reported_attributes = attrs;
  const reportedUrl = fsbTriggerFirstString(
    request && request.url,
    request && request.current_url,
    request && request.href,
    sender && sender.tab && sender.tab.url,
    snap.reported_url,
    snap.url
  );
  if (reportedUrl) snap.reported_url = reportedUrl;
  snap.last_reported_at = now;
  await FsbTriggerStore.writeSnapshot(triggerId, snap);

  let seamResult = { ok: false, reason: 'lifecycle_unavailable' };
  if (typeof FsbTriggerLifecycle !== 'undefined'
      && FsbTriggerLifecycle
      && typeof FsbTriggerLifecycle.handleTriggerAlarm === 'function'
      && FsbTriggerLifecycle.TRIGGER_ALARM_PREFIX) {
    seamResult = await FsbTriggerLifecycle.handleTriggerAlarm({
      name: FsbTriggerLifecycle.TRIGGER_ALARM_PREFIX + triggerId
    });
  }

  await fsbTriggerArmObserveWatchdog(triggerId);

  if (seamResult && seamResult.action === 'fired') {
    await fsbTriggerClearObserveWatchdog(triggerId);
    await fsbTriggerStopObserveForSnapshot(Object.assign({}, snap, {
      target_tab_id: Number.isFinite(senderTabId) ? senderTabId : snap.target_tab_id
    }));
  }

  return { ok: true, result: seamResult };
}

async function fsbTriggerRearmLiveObserversForTab(tabId, reason) {
  if (typeof FsbTriggerStore === 'undefined'
      || !FsbTriggerStore
      || typeof FsbTriggerStore.listArmedSnapshots !== 'function') {
    return { ok: false, reason: 'store_unavailable' };
  }
  const armed = await FsbTriggerStore.listArmedSnapshots();
  const owned = (Array.isArray(armed) ? armed : []).filter((snap) => {
    return fsbTriggerIsLiveObserveSnapshot(snap) && Number(snap.target_tab_id) === Number(tabId);
  });
  for (const snap of owned) {
    try {
      await fsbTriggerStartObserveForSnapshot(snap, reason || 'rearm');
    } catch (err) {
      console.warn('[FSB TRG] live-observe re-arm failed (non-blocking):', err && err.message);
    }
  }
  return { ok: true, rearmed: owned.length };
}

async function fsbTriggerHandleObserveWatchdog(alarm) {
  const triggerId = alarm && typeof alarm.name === 'string'
    ? alarm.name.slice(FSB_TRIGGER_OBSERVE_WATCHDOG_PREFIX.length)
    : '';
  if (!triggerId
      || typeof FsbTriggerStore === 'undefined'
      || !FsbTriggerStore
      || typeof FsbTriggerStore.readSnapshot !== 'function') {
    return { ok: false, reason: 'invalid_watchdog' };
  }
  const snap = await FsbTriggerStore.readSnapshot(triggerId);
  if (!fsbTriggerIsLiveObserveSnapshot(snap)) {
    await fsbTriggerClearObserveWatchdog(triggerId);
    return { ok: true, ignored: true };
  }
  const now = Date.now();
  const lastSeen = Number(snap.last_reported_at || snap.last_evaluated_at || snap.armed_at || 0);
  if (Number.isFinite(lastSeen) && lastSeen > 0 && now - lastSeen <= FSB_TRIGGER_OBSERVE_STALE_MS) {
    return { ok: true, stale: false };
  }
  return fsbTriggerStartObserveForSnapshot(snap, 'watchdog');
}

function fsbTriggerFirstString() {
  for (let i = 0; i < arguments.length; i++) {
    const value = arguments[i];
    if (typeof value === 'string' && value.trim()) return value.trim();
  }
  return null;
}

function fsbTriggerFirstFiniteTabId() {
  for (let i = 0; i < arguments.length; i++) {
    // Number(null) === 0 and Number('') === 0: an absent candidate must never
    // coerce into tab id 0. Skip nullish/empty candidates before coercion.
    if (arguments[i] == null || arguments[i] === '') continue;
    const value = Number(arguments[i]);
    if (Number.isFinite(value)) return value;
  }
  return null;
}

function fsbTriggerReadSnapshotAgentId(snap) {
  return fsbTriggerFirstString(
    snap && snap.agent_id,
    snap && snap.agentId
  );
}

function fsbTriggerReadSnapshotOwnershipToken(snap) {
  return fsbTriggerFirstString(
    snap && snap.ownership_token,
    snap && snap.ownershipToken
  );
}

function fsbTriggerReadRegistryOwner(registry, tabId) {
  if (!registry || tabId == null || !Number.isFinite(Number(tabId))) return null;
  try {
    if (typeof registry.findAgentByTabId === 'function') {
      const found = registry.findAgentByTabId(Number(tabId));
      if (typeof found === 'string' && found) return found;
      if (found && typeof found === 'object') {
        const fromFound = fsbTriggerFirstString(found.agentId, found.agent_id);
        if (fromFound) return fromFound;
      }
    }
  } catch (_err) { /* fall through to getOwner */ }
  try {
    if (typeof registry.getOwner === 'function') {
      return fsbTriggerFirstString(registry.getOwner(Number(tabId)));
    }
  } catch (_err) { /* best-effort owner read */ }
  return null;
}

function fsbTriggerReadRegistryOwnershipToken(registry, tabId) {
  if (!registry || tabId == null || !Number.isFinite(Number(tabId)) || typeof registry.getTabMetadata !== 'function') return null;
  try {
    const meta = registry.getTabMetadata(Number(tabId));
    return fsbTriggerFirstString(meta && meta.ownershipToken, meta && meta.ownership_token);
  } catch (_err) {
    return null;
  }
}

function fsbTriggerAccessDeniedContext(base, extra) {
  return Object.assign({
    source: base && base.source,
    tabId: base && base.tabId,
    agentId: base && base.agentId,
    ownershipToken: base && base.ownershipToken,
    accessDenied: true,
    errorCode: 'TRIGGER_ACCESS_DENIED'
  }, extra || {});
}

async function fsbTriggerOwnerContext(payload, sender) {
  const input = (payload && typeof payload === 'object') ? payload : {};
  const source = fsbTriggerFirstString(input.source) || 'unknown';
  const tabId = fsbTriggerFirstFiniteTabId(
    input.tabId,
    input.tab_id,
    input.target_tab_id,
    sender && sender.tab && sender.tab.id
  );

  if (source === 'autopilot') {
    const base = { source, tabId, agentId: null, ownershipToken: null };
    if (tabId === null) return base;

    const registry = globalThis && globalThis.fsbAgentRegistryInstance;
    if (!registry) return Object.assign(base, { registry: null });

    let ownerAgentId = fsbTriggerReadRegistryOwner(registry, tabId);
    if (ownerAgentId && ownerAgentId !== 'legacy:autopilot') {
      return fsbTriggerAccessDeniedContext(Object.assign(base, { agentId: 'legacy:autopilot' }), {
        ownerAgentId,
        requestedTabId: tabId,
        requestingAgentId: 'legacy:autopilot'
      });
    }

    let ownershipToken = fsbTriggerReadRegistryOwnershipToken(registry, tabId);
    if (!ownerAgentId
        && typeof registry.getOrRegisterLegacyAgent === 'function'
        && typeof registry.bindTab === 'function') {
      try {
        const legacy = await registry.getOrRegisterLegacyAgent('autopilot');
        const legacyAgentId = fsbTriggerFirstString(legacy && legacy.agentId, legacy && legacy.agent_id);
        if (legacyAgentId) {
          const bindResult = await registry.bindTab(legacyAgentId, Number(tabId));
          if (bindResult === false) {
            ownerAgentId = fsbTriggerReadRegistryOwner(registry, tabId);
            if (ownerAgentId && ownerAgentId !== legacyAgentId) {
              return fsbTriggerAccessDeniedContext(Object.assign(base, { agentId: legacyAgentId }), {
                ownerAgentId,
                requestedTabId: tabId,
                requestingAgentId: legacyAgentId
              });
            }
          } else {
            ownerAgentId = fsbTriggerFirstString(bindResult && bindResult.agentId, legacyAgentId);
            ownershipToken = fsbTriggerFirstString(bindResult && bindResult.ownershipToken, ownershipToken);
          }
        }
      } catch (_err) { /* best-effort legacy bind */ }
    }

    if (!ownerAgentId) ownerAgentId = fsbTriggerReadRegistryOwner(registry, tabId) || 'legacy:autopilot';
    ownershipToken = fsbTriggerFirstString(ownershipToken, fsbTriggerReadRegistryOwnershipToken(registry, tabId));
    return { source, tabId: Number(tabId), agentId: ownerAgentId, ownershipToken, registry };
  }

  return {
    source,
    tabId,
    agentId: fsbTriggerFirstString(input.agentId, input.agent_id),
    ownershipToken: fsbTriggerFirstString(input.ownershipToken, input.ownership_token)
  };
}

function fsbTriggerSnapshotVisibleToContext(snap, context) {
  if (!snap || typeof snap !== 'object') return false;
  if (context && context.accessDenied) return false;

  const snapshotAgentId = fsbTriggerReadSnapshotAgentId(snap);
  const contextAgentId = fsbTriggerFirstString(context && context.agentId, context && context.agent_id);
  if (!snapshotAgentId || !contextAgentId) return true;
  if (snapshotAgentId !== contextAgentId) return false;

  const snapshotToken = fsbTriggerReadSnapshotOwnershipToken(snap);
  const contextToken = fsbTriggerFirstString(context && context.ownershipToken, context && context.ownership_token);
  if (snapshotToken && !contextToken) return false;
  if (snapshotToken && contextToken && snapshotToken !== contextToken) return false;
  return true;
}

function fsbTriggerProjectFiniteDuration(from, to) {
  const start = Number(from);
  const end = Number(to);
  if (!Number.isFinite(start) || !Number.isFinite(end)) return null;
  return Math.max(0, Math.floor(end - start));
}

function fsbTriggerProjectRemaining(deadlineAt, now) {
  const deadline = Number(deadlineAt);
  const baseNow = Number(now);
  if (!Number.isFinite(deadline) || !Number.isFinite(baseNow)) return null;
  return Math.max(0, Math.floor(deadline - baseNow));
}

function fsbTriggerProjectCurrentValue(snap) {
  if (!snap || typeof snap !== 'object') return null;
  if (snap.reported_value !== undefined && snap.reported_value !== null) return snap.reported_value;
  if (snap.last_value !== undefined && snap.last_value !== null) return snap.last_value;
  return snap.baseline !== undefined ? snap.baseline : null;
}

function fsbTriggerProjectLastEvent(snap) {
  if (!snap || typeof snap !== 'object') return null;
  return snap.last_event || snap.last_fire_event || null;
}

function fsbTriggerProjectFireCount(snap) {
  const count = Number(snap && snap.fire_count);
  return Number.isFinite(count) && count > 0 ? count : 0;
}

function fsbTriggerIsTerminalStatus(status) {
  return status === 'fired' || status === 'timed_out' || status === 'stopped';
}

function fsbTriggerProjectTriggerStatus(snap, now) {
  const baseNow = Number.isFinite(Number(now)) ? Number(now) : Date.now();
  return {
    trigger_id: snap && snap.trigger_id,
    status: snap && snap.status,
    outcome: snap && (snap.outcome || snap.status || null),
    watch: snap && (snap.watch || snap.mode || null),
    condition: snap && snap.condition,
    target_tab_id: snap && snap.target_tab_id,
    agent_id: fsbTriggerReadSnapshotAgentId(snap),
    initial_value: snap && snap.baseline !== undefined ? snap.baseline : null,
    current_value: fsbTriggerProjectCurrentValue(snap),
    last_event: fsbTriggerProjectLastEvent(snap),
    fire_count: fsbTriggerProjectFireCount(snap),
    last_fired_at: snap && snap.last_fired_at,
    timed_out_at: snap && snap.timed_out_at,
    terminal_reason: snap && snap.terminal_reason,
    detached: snap && snap.detached === true,
    detached_at: snap && snap.detached_at,
    armed_at: snap && snap.armed_at,
    deadline_at: snap && snap.deadline_at,
    elapsed_ms: fsbTriggerProjectFiniteDuration(snap && snap.armed_at, baseNow),
    remaining_ms: fsbTriggerProjectRemaining(snap && snap.deadline_at, baseNow),
    last_evaluated_at: snap && snap.last_evaluated_at,
    last_reported_at: snap && snap.last_reported_at,
    attention_reason: snap && snap.attention_reason,
    last_attention: snap && snap.last_attention
  };
}

function fsbTriggerProjectTriggerSummary(snap, now, options) {
  const baseNow = Number.isFinite(Number(now)) ? Number(now) : Date.now();
  const includeEvent = (options && options.include_events === true)
    || fsbTriggerIsTerminalStatus(snap && snap.status);
  return {
    trigger_id: snap && snap.trigger_id,
    status: snap && snap.status,
    outcome: snap && (snap.outcome || snap.status || null),
    watch: snap && (snap.watch || snap.mode || null),
    agent_id: fsbTriggerReadSnapshotAgentId(snap),
    target_tab_id: snap && snap.target_tab_id,
    age_ms: fsbTriggerProjectFiniteDuration(snap && snap.armed_at, baseNow),
    remaining_ms: fsbTriggerProjectRemaining(snap && snap.deadline_at, baseNow),
    last_event: includeEvent ? fsbTriggerProjectLastEvent(snap) : null,
    fire_count: fsbTriggerProjectFireCount(snap),
    last_fired_at: snap && snap.last_fired_at,
    timed_out_at: snap && snap.timed_out_at,
    terminal_reason: snap && snap.terminal_reason,
    detached: snap && snap.detached === true,
    last_evaluated_at: snap && snap.last_evaluated_at,
    last_reported_at: snap && snap.last_reported_at,
    attention_reason: snap && snap.attention_reason
  };
}

function fsbTriggerNormalizeListStatuses(params) {
  const input = params && (params.statuses || params.status);
  if (Array.isArray(input)) {
    const filtered = input.map((value) => fsbTriggerFirstString(value)).filter(Boolean);
    if (filtered.length) return new Set(filtered);
  }
  const one = fsbTriggerFirstString(input);
  if (one) return new Set([one]);
  const defaults = new Set(['armed', 'needs_attention', 'blocked']);
  if (params && params.include_terminal === true) {
    defaults.add('fired');
    defaults.add('timed_out');
    defaults.add('stopped');
  }
  return defaults;
}

function fsbTriggerMergeParamsAndContext(params, context) {
  return Object.assign({}, params || {}, context || {});
}

async function fsbTriggerHandleToolStatus(params, context) {
  const triggerId = fsbTriggerFirstString(params && params.trigger_id);
  if (!triggerId) {
    return { success: false, errorCode: 'INVALID_TRIGGER_ID' };
  }

  let ownerContext = await fsbTriggerOwnerContext(
    fsbTriggerMergeParamsAndContext(params, context),
    context && context.sender
  );
  if (ownerContext && ownerContext.accessDenied) {
    return { success: false, errorCode: 'TRIGGER_ACCESS_DENIED', trigger_id: triggerId };
  }

  if (typeof FsbTriggerStore === 'undefined'
      || !FsbTriggerStore
      || typeof FsbTriggerStore.readSnapshot !== 'function') {
    return { success: false, errorCode: 'TRIGGER_STORE_UNAVAILABLE', trigger_id: triggerId };
  }

  const snap = await FsbTriggerStore.readSnapshot(triggerId);
  if (!snap) {
    return { success: false, errorCode: 'TRIGGER_NOT_FOUND', trigger_id: triggerId };
  }

  if (ownerContext
      && ownerContext.source === 'autopilot'
      && !Number.isFinite(Number(ownerContext.tabId))
      && Number.isFinite(Number(snap.target_tab_id))) {
    ownerContext = await fsbTriggerOwnerContext(
      fsbTriggerMergeParamsAndContext(Object.assign({}, params || {}, { target_tab_id: snap.target_tab_id }), context),
      context && context.sender
    );
  }

  if (!fsbTriggerSnapshotVisibleToContext(snap, ownerContext)) {
    return { success: false, errorCode: 'TRIGGER_ACCESS_DENIED', trigger_id: triggerId };
  }

  return { success: true, status: fsbTriggerProjectTriggerStatus(snap, Date.now()) };
}

async function fsbTriggerHandleToolList(params, context) {
  let ownerContext = await fsbTriggerOwnerContext(
    fsbTriggerMergeParamsAndContext(params, context),
    context && context.sender
  );
  if (ownerContext && ownerContext.accessDenied) {
    return { success: false, errorCode: 'TRIGGER_ACCESS_DENIED', triggers: [] };
  }

  if (typeof FsbTriggerStore === 'undefined'
      || !FsbTriggerStore
      || typeof FsbTriggerStore.hydrate !== 'function') {
    return { success: false, errorCode: 'TRIGGER_STORE_UNAVAILABLE', triggers: [] };
  }

  const wanted = fsbTriggerNormalizeListStatuses(params);
  const summaryOptions = { include_events: params && params.include_events === true };
  const envelope = await FsbTriggerStore.hydrate();
  const records = (envelope && envelope.records && typeof envelope.records === 'object') ? envelope.records : {};
  const now = Date.now();
  const triggers = [];
  const keys = Object.keys(records);
  for (let i = 0; i < keys.length; i++) {
    const snap = records[keys[i]];
    if (!snap || !wanted.has(snap.status)) continue;

    let perSnapshotContext = ownerContext;
    if (ownerContext
        && ownerContext.source === 'autopilot'
        && !Number.isFinite(Number(ownerContext.tabId))
        && Number.isFinite(Number(snap.target_tab_id))) {
      perSnapshotContext = await fsbTriggerOwnerContext(
        fsbTriggerMergeParamsAndContext(Object.assign({}, params || {}, { target_tab_id: snap.target_tab_id }), context),
        context && context.sender
      );
      if (perSnapshotContext && perSnapshotContext.accessDenied) continue;
    }

    if (fsbTriggerSnapshotVisibleToContext(snap, perSnapshotContext)) {
      triggers.push(fsbTriggerProjectTriggerSummary(snap, now, summaryOptions));
    }
  }
  return { success: true, triggers };
}

function fsbTriggerCleanupOk(result) {
  return result && result.ok === false ? false : true;
}

function fsbTriggerCleanupError(err) {
  return err && err.message ? err.message : String(err);
}

async function fsbTriggerHandleToolStop(params, context) {
  const triggerId = fsbTriggerFirstString(params && params.trigger_id);
  if (!triggerId) {
    return { success: false, errorCode: 'INVALID_TRIGGER_ID' };
  }

  if (typeof FsbTriggerStore === 'undefined'
      || !FsbTriggerStore
      || typeof FsbTriggerStore.readSnapshot !== 'function') {
    return { success: false, errorCode: 'TRIGGER_STORE_UNAVAILABLE', trigger_id: triggerId };
  }

  const snap = await FsbTriggerStore.readSnapshot(triggerId);
  if (!snap) {
    return { success: true, stopped: false, idempotent: true, trigger_id: triggerId, status: 'not_found' };
  }

  let ownerContext = await fsbTriggerOwnerContext(
    fsbTriggerMergeParamsAndContext(Object.assign({}, params || {}, { target_tab_id: snap.target_tab_id }), context),
    context && context.sender
  );
  if ((ownerContext && ownerContext.accessDenied) || !fsbTriggerSnapshotVisibleToContext(snap, ownerContext)) {
    return { success: false, errorCode: 'TRIGGER_ACCESS_DENIED', trigger_id: triggerId };
  }

  const cleanup = {
    observe: { ok: true, skipped: true },
    watchdog: { ok: false, skipped: true },
    lifecycle: { ok: false, skipped: true }
  };

  const terminal = fsbTriggerIsTerminalStatus(snap.status);
  if (!terminal || snap.status === 'timed_out') {
    try {
      const observeResult = await fsbTriggerStopObserveForSnapshot(snap);
      cleanup.observe = { ok: fsbTriggerCleanupOk(observeResult), result: observeResult };
    } catch (err) {
      cleanup.observe = { ok: false, error: fsbTriggerCleanupError(err) };
    }
  }

  try {
    const watchdogResult = await fsbTriggerClearObserveWatchdog(triggerId);
    cleanup.watchdog = { ok: fsbTriggerCleanupOk(watchdogResult), result: watchdogResult };
  } catch (err) {
    cleanup.watchdog = { ok: false, error: fsbTriggerCleanupError(err) };
  }

  try {
    if (typeof FsbTriggerLifecycle !== 'undefined'
        && FsbTriggerLifecycle
        && typeof FsbTriggerLifecycle.clearTrigger === 'function') {
      const lifecycleResult = await FsbTriggerLifecycle.clearTrigger(triggerId);
      cleanup.lifecycle = { ok: fsbTriggerCleanupOk(lifecycleResult), result: lifecycleResult };
    } else {
      cleanup.lifecycle = { ok: false, reason: 'lifecycle_unavailable' };
    }
  } catch (err) {
    cleanup.lifecycle = { ok: false, error: fsbTriggerCleanupError(err) };
  }
  await fsbTriggerSyncActionIconWatchingForTab(snap.target_tab_id);

  if (terminal) {
    return {
      success: true,
      stopped: false,
      idempotent: true,
      trigger_id: triggerId,
      status: snap.status,
      cleanup
    };
  }

  return { success: true, stopped: true, trigger_id: triggerId, cleanup };
}

async function fsbTriggerMarkTimedOutForMcp(triggerId, context) {
  const safeTriggerId = fsbTriggerFirstString(triggerId);
  if (!safeTriggerId) {
    return { success: false, errorCode: 'INVALID_TRIGGER_ID' };
  }

  if (typeof FsbTriggerStore === 'undefined'
      || !FsbTriggerStore
      || typeof FsbTriggerStore.readSnapshot !== 'function') {
    return { success: false, errorCode: 'TRIGGER_STORE_UNAVAILABLE', trigger_id: safeTriggerId };
  }

  const snap = await FsbTriggerStore.readSnapshot(safeTriggerId);
  if (!snap) {
    return {
      success: true,
      outcome: 'timed_out',
      trigger_id: safeTriggerId,
      status: { trigger_id: safeTriggerId, status: 'timed_out', outcome: 'timed_out' },
      cleanup: { missing: true }
    };
  }

  const ownerContext = await fsbTriggerOwnerContext(
    fsbTriggerMergeParamsAndContext(Object.assign({}, context || {}, { trigger_id: safeTriggerId, target_tab_id: snap.target_tab_id }), context),
    context && context.sender
  );
  if ((ownerContext && ownerContext.accessDenied) || !fsbTriggerSnapshotVisibleToContext(snap, ownerContext)) {
    return { success: false, errorCode: 'TRIGGER_ACCESS_DENIED', trigger_id: safeTriggerId };
  }

  const cleanup = {
    observe: { ok: true, skipped: true },
    watchdog: { ok: false, skipped: true },
    lifecycle: { ok: false, skipped: true }
  };
  const terminal = snap.status === 'fired' || snap.status === 'stopped' || snap.status === 'timed_out';

  if (!terminal) {
    try {
      const observeResult = await fsbTriggerStopObserveForSnapshot(snap);
      cleanup.observe = { ok: fsbTriggerCleanupOk(observeResult), result: observeResult };
    } catch (err) {
      cleanup.observe = { ok: false, error: fsbTriggerCleanupError(err) };
    }
  }

  try {
    const watchdogResult = await fsbTriggerClearObserveWatchdog(safeTriggerId);
    cleanup.watchdog = { ok: fsbTriggerCleanupOk(watchdogResult), result: watchdogResult };
  } catch (err) {
    cleanup.watchdog = { ok: false, error: fsbTriggerCleanupError(err) };
  }

  let lifecycleResult = null;
  try {
    if (typeof FsbTriggerLifecycle !== 'undefined'
        && FsbTriggerLifecycle
        && typeof FsbTriggerLifecycle.markTriggerTimedOut === 'function') {
      lifecycleResult = await FsbTriggerLifecycle.markTriggerTimedOut(safeTriggerId, {
        timed_out_at: Date.now(),
        last_event: null
      });
      cleanup.lifecycle = { ok: fsbTriggerCleanupOk(lifecycleResult), result: lifecycleResult };
    } else {
      cleanup.lifecycle = { ok: false, reason: 'lifecycle_unavailable' };
    }
  } catch (err) {
    cleanup.lifecycle = { ok: false, error: fsbTriggerCleanupError(err) };
  }
  await fsbTriggerSyncActionIconWatchingForTab(snap.target_tab_id);

  const latestSnap = (lifecycleResult && lifecycleResult.snapshot)
    || (await FsbTriggerStore.readSnapshot(safeTriggerId))
    || snap;
  return {
    success: true,
    outcome: latestSnap && latestSnap.status === 'fired' ? 'fired' : 'timed_out',
    trigger_id: safeTriggerId,
    status: fsbTriggerProjectTriggerStatus(latestSnap, Date.now()),
    cleanup
  };
}

function fsbTriggerValidateToolCondition(condition, nested) {
  if (!condition || typeof condition !== 'object' || Array.isArray(condition)) {
    return { ok: false, errorCode: 'TRIGGER_CONDITION_INVALID', reason: 'condition_required' };
  }

  const combinator = fsbTriggerFirstString(condition.combinator);
  if (combinator) {
    const upper = combinator.toUpperCase();
    if (nested || (upper !== 'AND' && upper !== 'OR') || !Array.isArray(condition.conditions) || condition.conditions.length === 0) {
      return { ok: false, errorCode: 'TRIGGER_CONDITION_INVALID', reason: 'compound_invalid' };
    }
    for (let i = 0; i < condition.conditions.length; i++) {
      const child = fsbTriggerValidateToolCondition(condition.conditions[i], true);
      if (!child.ok) return child;
    }
    return { ok: true };
  }

  const rawKind = fsbTriggerFirstString(condition.kind);
  const kind = rawKind === 'delta_percent' ? 'percent_change' : rawKind;
  if (['changed', 'threshold', 'equals', 'regex', 'contains', 'percent_change'].indexOf(kind) === -1) {
    return { ok: false, errorCode: 'TRIGGER_CONDITION_INVALID', reason: 'kind_invalid' };
  }

  if (kind === 'threshold') {
    const operator = fsbTriggerFirstString(condition.operator);
    if (['>=', '<=', '>', '<'].indexOf(operator) === -1 || condition.target === undefined || condition.target === null) {
      return { ok: false, errorCode: 'TRIGGER_CONDITION_INVALID', reason: 'threshold_invalid' };
    }
  }
  if (kind === 'regex' && typeof condition.pattern !== 'string') {
    return { ok: false, errorCode: 'TRIGGER_CONDITION_INVALID', reason: 'regex_invalid' };
  }
  if ((kind === 'contains' || kind === 'equals') && condition.value === undefined) {
    return { ok: false, errorCode: 'TRIGGER_CONDITION_INVALID', reason: kind + '_invalid' };
  }
  if (kind === 'percent_change' && !Number.isFinite(Number(condition.percent))) {
    return { ok: false, errorCode: 'TRIGGER_CONDITION_INVALID', reason: 'percent_change_invalid' };
  }

  return { ok: true };
}

function fsbTriggerNormalizeToolCondition(condition) {
  if (!condition || typeof condition !== 'object' || Array.isArray(condition)) {
    return condition;
  }
  const normalized = Object.assign({}, condition);
  const rawKind = fsbTriggerFirstString(normalized.kind);
  if (rawKind === 'delta_percent') {
    normalized.kind = 'percent_change';
  }
  if (Array.isArray(normalized.conditions)) {
    normalized.conditions = normalized.conditions.map(fsbTriggerNormalizeToolCondition);
  }
  return normalized;
}

function fsbTriggerNormalizeToolWatch(value) {
  const raw = fsbTriggerFirstString(value) || 'live-observe';
  if (raw === 'refresh_poll') return 'refresh-poll';
  if (raw === 'live_observe') return 'live-observe';
  if (raw === 'refresh-poll' || raw === 'live-observe') return raw;
  return null;
}

function fsbTriggerToolAttrName(params) {
  return fsbTriggerFirstString(
    params && params.attrName,
    params && params.attr_name,
    params && params.attribute
  );
}

function fsbTriggerToolExtract(params, condition) {
  return fsbTriggerFirstString(
    params && params.extract,
    condition && condition.extract
  ) || 'text';
}

function fsbTriggerCopyIntervalAliases(params, spec) {
  ['poll_interval_ms', 'pollIntervalMs', 'interval_ms', 'intervalMs'].forEach((key) => {
    if (params && Object.prototype.hasOwnProperty.call(params, key)) {
      spec[key] = params[key];
    }
  });
}

function fsbTriggerReadResultValue(readResult) {
  if (!readResult || readResult.success === false || readResult.ok === false) return null;
  if (readResult.value && typeof readResult.value === 'object') return readResult.value;
  return null;
}

const FSB_TRIGGER_TAB_WATCH_CONFLICT_ACTIVE_STATUSES = {
  armed: true,
  needs_attention: true,
  blocked: true
};

async function fsbTriggerFindTabWatchConflict(targetTabId, requestedWatch, ownerContext) {
  const normalizedRequestedWatch = fsbTriggerNormalizeToolWatch(requestedWatch);
  const normalizedTabId = Number(targetTabId);
  if (!Number.isFinite(normalizedTabId) || !normalizedRequestedWatch) return null;
  if (typeof FsbTriggerStore === 'undefined'
      || !FsbTriggerStore
      || typeof FsbTriggerStore.hydrate !== 'function') {
    return null;
  }

  let envelope = null;
  try {
    envelope = await FsbTriggerStore.hydrate();
  } catch (_err) {
    return null;
  }
  const records = envelope && envelope.records && typeof envelope.records === 'object'
    ? envelope.records
    : {};
  const keys = Object.keys(records);
  for (let i = 0; i < keys.length; i++) {
    const snap = records[keys[i]];
    if (!snap || typeof snap !== 'object') continue;
    if (!FSB_TRIGGER_TAB_WATCH_CONFLICT_ACTIVE_STATUSES[snap.status]) continue;
    if (Number(snap.target_tab_id) !== normalizedTabId) continue;
    if (!fsbTriggerSnapshotVisibleToContext(snap, ownerContext)) continue;

    const existingWatch = fsbTriggerNormalizeToolWatch(snap.watch || snap.mode);
    if (!existingWatch || existingWatch === normalizedRequestedWatch) continue;
    return snap;
  }
  return null;
}

async function fsbTriggerHandleToolArm(params, context) {
  const safeParams = (params && typeof params === 'object') ? params : {};
  const sender = context && context.sender;
  const tabId = fsbTriggerFirstFiniteTabId(
    safeParams.tab_id,
    safeParams.target_tab_id,
    safeParams.tabId,
    context && context.tab_id,
    context && context.target_tab_id,
    context && context.tabId,
    sender && sender.tab && sender.tab.id
  );

  const ownerContext = await fsbTriggerOwnerContext(
    fsbTriggerMergeParamsAndContext(Object.assign({}, safeParams, { target_tab_id: tabId }), context),
    sender
  );
  if (ownerContext && ownerContext.accessDenied) {
    return { success: false, errorCode: 'TRIGGER_ACCESS_DENIED' };
  }

  const selector = fsbTriggerFirstString(safeParams.selector);
  if (!selector) {
    return { success: false, errorCode: 'TRIGGER_SELECTOR_INVALID' };
  }
  // fsbTriggerFirstFiniteTabId returns a finite number or null; the old
  // Number.isFinite(Number(tabId)) guard was unreachable for null because
  // Number(null) === 0 is finite.
  if (tabId === null) {
    return { success: false, errorCode: 'INVALID_TAB_ID' };
  }

  let condition = fsbTriggerNormalizeToolCondition(safeParams.condition);
  const conditionValidation = fsbTriggerValidateToolCondition(condition);
  if (!conditionValidation.ok) {
    return Object.assign({ success: false }, conditionValidation);
  }

  const watch = fsbTriggerNormalizeToolWatch(safeParams.watch || safeParams.mode);
  if (!watch) {
    return { success: false, errorCode: 'TRIGGER_WATCH_INVALID' };
  }

  const watchConflict = await fsbTriggerFindTabWatchConflict(Number(tabId), watch, ownerContext);
  if (watchConflict) {
    return {
      success: false,
      error: 'TRIGGER_TAB_WATCH_CONFLICT',
      code: 'TRIGGER_TAB_WATCH_CONFLICT',
      errorCode: 'TRIGGER_TAB_WATCH_CONFLICT',
      target_tab_id: Number(tabId),
      existing_trigger_id: watchConflict.trigger_id || watchConflict.id || null,
      existing_watch: watchConflict.watch || watchConflict.mode || null,
      requested_watch: watch
    };
  }

  const extract = fsbTriggerToolExtract(safeParams, condition);
  const attrName = fsbTriggerToolAttrName(safeParams) || fsbTriggerAttrName({ condition });
  if (extract === 'attribute' && attrName && condition && typeof condition === 'object'
      && !fsbTriggerFirstString(condition.attribute, condition.attrName, condition.attr_name)) {
    condition = Object.assign({}, condition, { attribute: attrName });
  }
  const locale = fsbTriggerFirstString(safeParams.locale);
  const decimalSeparator = fsbTriggerFirstString(safeParams.decimal_separator);
  if (condition && typeof condition === 'object' && (locale || decimalSeparator)) {
    const parseCondition = Object.assign({}, condition);
    let copiedParseOption = false;
    if (locale && !Object.prototype.hasOwnProperty.call(parseCondition, 'locale')) {
      parseCondition.locale = locale;
      copiedParseOption = true;
    }
    if (decimalSeparator && !Object.prototype.hasOwnProperty.call(parseCondition, 'decimal_separator')) {
      parseCondition.decimal_separator = decimalSeparator;
      copiedParseOption = true;
    }
    if (copiedParseOption) condition = parseCondition;
  }
  const readShape = { selector, condition, extract, attrName };
  const readResult = await fsbTriggerSendRefreshPollRead(Number(tabId), readShape);
  if (readResult && readResult.code === 'TRIGGER_PAGE_BLOCKED') {
    return Object.assign({ success: false, errorCode: 'TRIGGER_PAGE_BLOCKED' }, readResult);
  }
  if (readResult && (readResult.code === 'ELEMENT_NOT_FOUND' || readResult.reason === 'element_not_found')) {
    return Object.assign({ success: false, errorCode: 'ELEMENT_NOT_FOUND' }, readResult);
  }
  const value = fsbTriggerReadResultValue(readResult);
  if (!value || typeof value.text !== 'string') {
    return {
      success: false,
      errorCode: 'TRIGGER_READ_FAILED',
      reason: readResult && (readResult.reason || readResult.error || readResult.code)
    };
  }

  const triggerId = fsbTriggerFirstString(safeParams.trigger_id)
    || (typeof crypto !== 'undefined' && crypto && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : ('trigger_' + Date.now().toString(36)));
  const spec = {
    trigger_id: triggerId,
    condition,
    selector,
    baseline: value.text,
    reported_value: value.text,
    target_tab_id: Number(tabId),
    agent_id: ownerContext && ownerContext.agentId,
    ownership_token: ownerContext && ownerContext.ownershipToken,
    watch,
    extract,
    attrName
  };
  const attrs = fsbTriggerCopyReportedAttributes(value.attributes);
  if (attrs) spec.reported_attributes = attrs;
  fsbTriggerCopyIntervalAliases(safeParams, spec);
  // Thread the tool's rearm_on_fire opt-in into the spec; copyArmMetadata
  // (trigger-manager.js) persists it onto the snapshot and the fire path keeps
  // watching instead of terminally disarming. Without this copy every trigger
  // disarmed on first fire regardless of the caller's parameter.
  if (safeParams.rearm_on_fire === true) spec.rearm_on_fire = true;

  const triggerManager = (typeof FsbTriggerManager !== 'undefined') ? FsbTriggerManager : null;
  if (!triggerManager || typeof triggerManager.armTrigger !== 'function') {
    return { success: false, errorCode: 'TRIGGER_MANAGER_UNAVAILABLE', trigger_id: triggerId };
  }

  const armResult = await FsbTriggerManager.armTrigger(spec);
  if (!armResult || armResult.ok === false || armResult.error || armResult.code) {
    return Object.assign({
      success: false,
      errorCode: (armResult && (armResult.code || armResult.error)) || 'TRIGGER_ARM_FAILED',
      trigger_id: triggerId
    }, armResult || {});
  }

  let snapshot = null;
  if (typeof FsbTriggerStore !== 'undefined'
      && FsbTriggerStore
      && typeof FsbTriggerStore.readSnapshot === 'function') {
    snapshot = await FsbTriggerStore.readSnapshot(triggerId);
  }
  if (!snapshot) snapshot = Object.assign({ status: 'armed', armed_at: Date.now() }, spec);

  if (fsbTriggerIsLiveObserveSnapshot(snapshot)) {
    await fsbTriggerStartObserveForSnapshot(snapshot, 'trigger-arm');
  } else if (fsbTriggerIsRefreshPollSnapshot(snapshot)) {
    await fsbTriggerSyncActionIconWatchingForTab(tabId);
    await fsbTriggerSendTabMessage(Number(tabId), {
      action: 'triggerPulseStart',
      selector: snapshot.selector,
      reason: 'trigger-arm'
    });
  }

  return {
    success: true,
    trigger_id: triggerId,
    status: fsbTriggerProjectTriggerStatus(snapshot, Date.now())
  };
}

async function fsbTriggerDispatchToolRequest(toolName, params, context) {
  switch (toolName) {
    case 'trigger':
      return fsbTriggerHandleToolArm(params, context);
    case 'stop_trigger':
      return fsbTriggerHandleToolStop(params, context);
    case 'get_trigger_status':
      return fsbTriggerHandleToolStatus(params, context);
    case 'list_triggers':
      return fsbTriggerHandleToolList(params, context);
    default:
      return { success: false, errorCode: 'TRIGGER_TOOL_UNKNOWN', tool: toolName };
  }
}

globalThis.fsbTriggerMarkTimedOutForMcp = fsbTriggerMarkTimedOutForMcp;
globalThis.fsbTriggerToolHandlersForTest = { fsbTriggerOwnerContext: fsbTriggerOwnerContext, fsbTriggerSnapshotVisibleToContext: fsbTriggerSnapshotVisibleToContext, fsbTriggerProjectTriggerStatus: fsbTriggerProjectTriggerStatus, fsbTriggerProjectTriggerSummary: fsbTriggerProjectTriggerSummary, fsbTriggerValidateToolCondition: fsbTriggerValidateToolCondition, fsbTriggerHandleToolStatus: fsbTriggerHandleToolStatus, fsbTriggerHandleToolList: fsbTriggerHandleToolList, fsbTriggerHandleToolStop: fsbTriggerHandleToolStop, fsbTriggerMarkTimedOutForMcp: fsbTriggerMarkTimedOutForMcp, fsbTriggerHandleToolArm: fsbTriggerHandleToolArm, fsbTriggerDispatchToolRequest: fsbTriggerDispatchToolRequest };

async function fsbTriggerArmLiveObserveForTest(spec) {
  const safeSpec = spec && typeof spec === 'object' ? spec : {};
  if (typeof FsbTriggerLifecycle === 'undefined'
      || !FsbTriggerLifecycle
      || typeof FsbTriggerLifecycle.armTrigger !== 'function') {
    return { ok: false, reason: 'lifecycle_unavailable' };
  }
  const now = typeof safeSpec.now === 'number' ? safeSpec.now : Date.now();
  const triggerId = safeSpec.trigger_id || ('test-live-observe-' + now);
  const ttl = typeof FsbTriggerLifecycle.FSB_TRIGGER_DEFAULT_TTL_MS === 'number'
    ? FsbTriggerLifecycle.FSB_TRIGGER_DEFAULT_TTL_MS
    : 21600000;
  const snapshot = {
    trigger_id: triggerId,
    status: 'armed',
    watch: 'live-observe',
    condition: safeSpec.condition || { kind: 'changed' },
    baseline: safeSpec.baseline == null ? null : safeSpec.baseline,
    last_value: safeSpec.baseline == null ? null : safeSpec.baseline,
    was_satisfied: false,
    selector: safeSpec.selector,
    extract: safeSpec.extract || (safeSpec.condition && safeSpec.condition.extract) || 'text',
    attrName: safeSpec.attrName || (safeSpec.condition && safeSpec.condition.attribute) || null,
    target_tab_id: safeSpec.target_tab_id,
    agent_id: safeSpec.agent_id || 'test-trigger-agent',
    armed_at: now,
    deadline_at: now + ttl,
    alarm_name: FsbTriggerLifecycle.TRIGGER_ALARM_PREFIX + triggerId
  };
  const armed = await FsbTriggerLifecycle.armTrigger(snapshot);
  if (armed && armed.ok !== false) {
    await fsbTriggerStartObserveForSnapshot(snapshot, 'test-arm');
  }
  return Object.assign({ snapshot }, armed || {});
}

globalThis.fsbTriggerArmLiveObserveForTest = fsbTriggerArmLiveObserveForTest;
globalThis.fsbTriggerHandleRefreshPollForTest = fsbTriggerHandleRefreshPollAlarm;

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
// Keeps only the fields that ai-integration and stuck detection actually read.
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

const FSB_REPLAY_CHECKPOINT_KIND = 'fsb-lattice-replay-checkpoint/v1';
const FSB_REPLAY_TAB_LOAD_TIMEOUT_MS = 30000;
const FSB_PENDING_MCP_REPLAY_KEY = 'fsbPendingMcpReplayApprovals';
const FSB_MCP_REPLAY_APPROVAL_TTL_MS = 10 * 60 * 1000;
const FSB_REPLAY_TERMINAL_STATUSES = new Set(['replay_completed', 'replay_failed', 'replay_stopped']);
const FSB_REPLAY_LEAD_IN_MS = 750;
const FSB_REPLAY_TAIL_MS = 750;
const FSB_REPLAY_MAX_RECORDED_GAP_MS = 30000;
const FSB_REPLAY_CHECKPOINT_CATALOG_KEY = 'fsbLatticeReplayCheckpointRunsV2';
const FSB_REPLAY_SEEK_EPSILON_MS = 250;
const FSB_REPLAY_SPEEDS = Object.freeze([0.5, 1, 2, 4, 8]);
let fsbReplayStartPending = false;
let fsbPendingMcpReplayApprovalTail = Promise.resolve();
const FSB_REPLAY_LEGACY_TOOL_MAP = Object.freeze({
  rightClick: 'right_click',
  doubleClick: 'double_click',
  type: 'type_text',
  clearInput: 'clear_input',
  pressEnter: 'press_enter',
  keyPress: 'press_key',
  selectOption: 'select_option',
  toggleCheckbox: 'check_box',
  searchGoogle: 'search',
  siteSearch: 'search',
  goBack: 'go_back',
  goForward: 'go_forward',
  waitForElement: 'wait_for_element',
  dragdrop: 'drag_drop',
  dropfile: 'drop_file'
});

function getReplayDelay(tool) {
  const normalized = FSB_REPLAY_LEGACY_TOOL_MAP[tool] || tool;
  if (['navigate', 'search', 'go_back', 'go_forward', 'mcp:go-back'].includes(normalized)) return 1500;
  if (['click', 'double_click', 'right_click', 'click_at', 'double_click_at'].includes(normalized)) return 500;
  if (['type_text', 'press_key', 'press_enter', 'insert_text'].includes(normalized)) return 300;
  return 200;
}

function fsbReplayActionLabel(step) {
  const normalized = FSB_REPLAY_LEGACY_TOOL_MAP[step?.tool] || step?.tool;
  const statusTool = {
    type_text: 'type',
    press_enter: 'pressEnter',
    press_key: 'keyPress',
    select_option: 'selectOption',
    check_box: 'toggleCheckbox',
    clear_input: 'clearInput',
    wait_for_element: 'waitForElement',
    double_click: 'doubleClick',
    right_click: 'rightClick',
    go_back: 'goBack',
    go_forward: 'goForward',
    move_mouse: 'moveMouse',
    open_tab: 'openNewTab',
    switch_tab: 'switchToTab',
    close_tab: 'closeTab',
    get_text: 'getText',
    get_attribute: 'getAttribute'
  }[normalized] || normalized;
  const status = getActionStatus(statusTool, step?.arguments || {});
  if (status !== 'Working') return status;
  const slug = step?.capability?.slug || step?.arguments?.slug;
  return slug ? `Calling ${shorten(slug, 40)}` : 'Replaying recorded action';
}

function fsbReplayNormalizeSpeed(value) {
  const speed = Number(value);
  return FSB_REPLAY_SPEEDS.includes(speed) ? speed : 2;
}

function fsbReplayBuildTimeline(steps) {
  const replaySteps = Array.isArray(steps) ? steps : [];
  const offsets = [];
  let elapsed = FSB_REPLAY_LEAD_IN_MS;
  for (let index = 0; index < replaySteps.length; index++) {
    if (index === 0) {
      offsets.push(elapsed);
      continue;
    }
    const previous = replaySteps[index - 1];
    const current = replaySteps[index];
    const recordedGap = Number.isFinite(previous?.timestamp) && Number.isFinite(current?.timestamp)
      ? current.timestamp - previous.timestamp
      : NaN;
    const fallbackGap = getReplayDelay(previous?.tool);
    const gap = Number.isFinite(recordedGap) && recordedGap > 0
      ? Math.min(recordedGap, FSB_REPLAY_MAX_RECORDED_GAP_MS)
      : fallbackGap;
    elapsed += Math.max(1, gap);
    offsets.push(elapsed);
  }
  return {
    offsets,
    durationMs: offsets.length > 0 ? offsets[offsets.length - 1] + FSB_REPLAY_TAIL_MS : 0
  };
}

function fsbReplayPlaybackSnapshot(session) {
  const playback = session?.playback;
  if (!playback) return null;
  const durationMs = Math.max(0, Number(playback.durationMs) || 0);
  const positionMs = Math.max(0, Math.min(durationMs, Math.round(playback.positionMs || 0)));
  return {
    speed: fsbReplayNormalizeSpeed(playback.speed),
    paused: playback.paused === true,
    positionMs,
    interpolationTargetMs: Math.max(
      positionMs,
      Math.min(durationMs, Math.round(playback.interpolationTargetMs || positionMs))
    )
  };
}

function fsbReplayOrigin(url) {
  try {
    const parsed = new URL(String(url || ''));
    return parsed.protocol === 'http:' || parsed.protocol === 'https:' ? parsed.origin : null;
  } catch (_error) {
    return null;
  }
}

function fsbReplayClone(value, fallback) {
  try {
    return JSON.parse(JSON.stringify(value === undefined ? fallback : value));
  } catch (_error) {
    return fallback;
  }
}

function fsbReplayIsExecutable(step) {
  const availability = step?.replay?.availability;
  return availability === 'ready' || availability === 'approval-once' || availability === 'approval-per-step';
}

function fsbReplayIsTruncated(prepared) {
  const retainedSteps = Array.isArray(prepared?.steps) ? prepared.steps.length : 0;
  return prepared?.truncated === true ||
    (Number.isFinite(prepared?.totalSourceSteps) && prepared.totalSourceSteps > retainedSteps);
}

function fsbReplayTruncatedMessage(prepared) {
  const retainedSteps = Array.isArray(prepared?.steps) ? prepared.steps.length : 0;
  const totalSourceSteps = Number.isFinite(prepared?.totalSourceSteps)
    ? Math.max(retainedSteps, prepared.totalSourceSteps)
    : retainedSteps;
  return `Only the latest ${retainedSteps} of ${totalSourceSteps} recorded calls are available. ` +
    'Earlier browser state is missing, so this recording is inspect-only and cannot be replayed safely.';
}

function fsbReplayAssertExecutablePreparation(prepared) {
  if (fsbReplayIsTruncated(prepared)) throw new Error(fsbReplayTruncatedMessage(prepared));
  if (!(prepared?.steps || []).some(fsbReplayIsExecutable)) {
    throw new Error('This verified recording has no executable steps');
  }
  return prepared;
}

function fsbReplayIsWriteRisk(step) {
  return !['read', 'navigation'].includes(step?.replay?.risk);
}

function fsbReplayPublicPreparation(prepared) {
  const lastRun = prepared?.replay?.lastRun;
  const pausedSession = lastRun?.id ? activeSessions.get(lastRun.id) : null;
  const pausedStep = pausedSession?.status === 'replay_paused'
    ? pausedSession.replaySteps[pausedSession.currentStep]
    : null;
  const bootstrapTab = fsbReplayBootstrapTab(prepared);
  const replaySteps = prepared.steps || [];
  const totalSourceSteps = Number.isFinite(prepared.totalSourceSteps)
    ? Math.max(replaySteps.length, prepared.totalSourceSteps)
    : replaySteps.length;
  const truncated = fsbReplayIsTruncated(prepared);
  const publicSteps = replaySteps.map((step) => {
    const publicStep = {
      id: step.id,
      index: step.index,
      tool: step.tool,
      route: step.route,
      arguments: fsbReplayClone(step.arguments, {}),
      success: step.success !== false,
      target: fsbReplayClone(step.target, {}),
      capability: fsbReplayClone(step.capability, null),
      replay: fsbReplayClone(step.replay, null)
    };
    if (truncated) {
      publicStep.replay = {
        risk: 'inspect-only',
        availability: 'unsupported',
        reason: fsbReplayTruncatedMessage(prepared)
      };
    }
    return publicStep;
  });
  return {
    success: true,
    verified: prepared.verified === true,
    sessionId: prepared.sessionId,
    manifestHash: prepared.replay.manifestHash,
    integrity: prepared.replay.integrity,
    provenance: prepared.replay.provenance,
    startUrl: bootstrapTab?.startUrl || prepared.startUrl,
    bootstrapTab: bootstrapTab?.id || null,
    tabs: fsbReplayClone(prepared.tabs, []),
    counts: truncated ? {
      total: replaySteps.length,
      executable: 0,
      approvalRequired: 0,
      blocked: replaySteps.length
    } : prepared.counts,
    totalSourceSteps,
    truncated,
    pendingDecision: pausedStep ? {
      sessionId: pausedSession.replaySessionId,
      tabId: pausedSession.tabId,
      stepId: pausedStep.id,
      stepNumber: pausedStep.index + 1,
      tool: pausedStep.tool,
      error: pausedSession.replayRun?.error || 'The previous write could not be proven complete.'
    } : null,
    steps: publicSteps
  };
}

// The worker's own start of an MCP replay while the side panel is off (see
// fsbStartMcpReplayWithoutApproval). Only this worker holds the object, so no
// runtime message can present it as its sender.
const FSB_MCP_REPLAY_SENDER = Object.freeze({ id: 'fsb-mcp-replay' });

function fsbReplayIsTrustedUiSender(sender) {
  if (typeof FSB_MCP_REPLAY_SENDER !== 'undefined' && sender === FSB_MCP_REPLAY_SENDER) return true;
  // The origin of this extension, as the browser spells it: chrome-extension://<id>/
  // on Chromium. On Safari it is safari-web-extension://<uuid>/ and runtime.id is
  // not part of it, so a prefix built from the id never matched a page there.
  const extensionPrefix = chrome.runtime.getURL('');
  return !!(sender && sender.id === chrome.runtime.id && extensionPrefix &&
    typeof sender.url === 'string' && sender.url.startsWith(extensionPrefix));
}

async function fsbReadPendingMcpReplayApprovals() {
  if (!chrome.storage?.session) return [];
  return fsbMutatePendingMcpReplayApprovals((approvals) => ({ approvals, value: approvals }));
}

async function fsbWritePendingMcpReplayApprovals(approvals) {
  if (!chrome.storage?.session) throw new Error('Replay approval storage is unavailable');
  if (approvals.length > 0) {
    await chrome.storage.session.set({ [FSB_PENDING_MCP_REPLAY_KEY]: approvals.slice(-10) });
  } else {
    await chrome.storage.session.remove(FSB_PENDING_MCP_REPLAY_KEY);
  }
}

function fsbMutatePendingMcpReplayApprovals(mutator) {
  const run = async () => {
    if (!chrome.storage?.session) throw new Error('Replay approval storage is unavailable');
    const stored = await chrome.storage.session.get(FSB_PENDING_MCP_REPLAY_KEY);
    const now = Date.now();
    const current = Array.isArray(stored?.[FSB_PENDING_MCP_REPLAY_KEY])
      ? stored[FSB_PENDING_MCP_REPLAY_KEY]
          .filter((item) => item && item.expiresAt > now)
          .slice(-10)
      : [];
    const mutation = await mutator(current.slice());
    const approvals = Array.isArray(mutation?.approvals) ? mutation.approvals : current;
    await fsbWritePendingMcpReplayApprovals(approvals);
    return mutation?.value;
  };
  const next = fsbPendingMcpReplayApprovalTail.then(run, run);
  fsbPendingMcpReplayApprovalTail = next.catch(() => {});
  return next;
}

async function fsbRemovePendingMcpReplayApproval(requestId) {
  return fsbMutatePendingMcpReplayApprovals((approvals) => {
    const removed = approvals.find((item) => item.requestId === requestId) || null;
    return {
      approvals: approvals.filter((item) => item.requestId !== requestId),
      value: removed
    };
  });
}

// While the side panel is off (FsbPlatform.caps.builtInAI === false), nothing
// can show the approval card, so an MCP replay starts at once with the scopes
// that card grants. The agent asking could already run every recorded step
// itself with the direct MCP tools, so the card added no protection there.
async function fsbStartMcpReplayWithoutApproval(sessionId, prepared, preview) {
  const approvedScopes = ['write'];
  (preview.steps || [])
    .filter((step) => step.replay?.availability === 'approval-per-step')
    .forEach((step) => approvedScopes.push('step:' + step.id));
  let started = null;
  await handleReplaySession({
    sessionId,
    manifestHash: prepared.replay.manifestHash,
    approvedScopes
  }, FSB_MCP_REPLAY_SENDER, (response) => { started = response; });
  if (!started) throw new Error('Replay startup did not return a result');
  if (started.success !== true) return started;
  return {
    success: true,
    status: 'started',
    sessionId,
    replaySessionId: started.sessionId,
    tabId: started.tabId,
    totalSteps: started.totalSteps,
    manifestHash: started.manifestHash,
    counts: preview.counts,
    tabCount: Math.max(1, preview.tabs?.length || 0),
    message: 'Verified replay started. FSB runs MCP-only in this version, so no approval is asked. FSB opens the recorded tabs itself. Follow the run with get_session_detail and the replaySessionId; a step whose outcome is unclear stops the replay.'
  };
}

async function requestMcpSessionReplay(sessionId) {
  const prepared = await prepareSessionReplay(sessionId);
  fsbReplayAssertExecutablePreparation(prepared);
  const preview = fsbReplayPublicPreparation(prepared);
  if (globalThis.FsbPlatform?.caps?.builtInAI === false) {
    return fsbStartMcpReplayWithoutApproval(sessionId, prepared, preview);
  }
  const requestId = globalThis.crypto && typeof globalThis.crypto.randomUUID === 'function'
    ? globalThis.crypto.randomUUID()
    : `mcp-replay-${Date.now()}-${Math.random().toString(36).slice(2, 12)}`;
  const candidate = {
    requestId,
    sessionId,
    manifestHash: prepared.replay.manifestHash,
    createdAt: Date.now(),
    expiresAt: Date.now() + FSB_MCP_REPLAY_APPROVAL_TTL_MS,
    preview
  };
  const approval = await fsbMutatePendingMcpReplayApprovals((approvals) => {
    const existing = approvals.find((item) =>
      item.sessionId === sessionId && item.manifestHash === prepared.replay.manifestHash
    );
    return existing
      ? { approvals, value: existing }
      : { approvals: approvals.concat(candidate), value: candidate };
  });
  try {
    await chrome.runtime.sendMessage({ action: 'mcpReplayApprovalRequested', approval });
  } catch (_error) { /* side panel can hydrate the pending request when opened */ }
  return {
    success: true,
    status: 'approval_required',
    requestId: approval.requestId,
    sessionId,
    manifestHash: approval.manifestHash,
    counts: approval.preview.counts,
    tabCount: Math.max(1, approval.preview.tabs?.length || 0),
    message: 'Verified replay is waiting for one approval in the FSB side panel. Target pages will open automatically after approval.'
  };
}

async function fsbGetMcpReplayApproval(requestId, manifestHash) {
  const pending = await fsbReadPendingMcpReplayApprovals();
  const approval = pending.find((item) => item.requestId === requestId) || null;
  if (!approval) throw new Error('Replay approval request is missing or expired');
  if (!manifestHash || manifestHash !== approval.manifestHash) {
    throw new Error('Replay approval hash mismatch');
  }
  return approval;
}

async function fsbApprovePendingMcpReplay(request, sender) {
  const approval = await fsbGetMcpReplayApproval(request.requestId, request.manifestHash);
  const approvedScopes = ['write'];
  (approval.preview.steps || [])
    .filter((step) => step.replay?.availability === 'approval-per-step')
    .forEach((step) => approvedScopes.push('step:' + step.id));
  let replayResponse = null;
  await handleReplaySession({
    sessionId: approval.sessionId,
    manifestHash: approval.manifestHash,
    approvedScopes
  }, sender, (response) => { replayResponse = response; });
  if (!replayResponse) throw new Error('Replay startup did not return a result');
  if (replayResponse.success === true) {
    await fsbRemovePendingMcpReplayApproval(approval.requestId);
  }
  return replayResponse;
}

async function prepareSessionReplay(sessionId) {
  if (!globalThis.FsbLatticeReplay || typeof globalThis.FsbLatticeReplay.prepareReplay !== 'function') {
    throw new Error('Lattice replay support is unavailable');
  }
  const prepared = await globalThis.FsbLatticeReplay.prepareReplay(sessionId);
  if (!prepared || prepared.verified !== true) throw new Error('Replay integrity verification failed');
  return prepared;
}

async function handlePrepareSessionReplay(request, sender, sendResponse) {
  try {
    if (!fsbReplayIsTrustedUiSender(sender)) {
      throw new Error('Replay preview requires the extension UI');
    }
    const prepared = await prepareSessionReplay(request && request.sessionId);
    sendResponse(fsbReplayPublicPreparation(prepared));
  } catch (error) {
    automationLogger.warn('Replay preparation failed', {
      sessionId: request && request.sessionId,
      error: error && error.message
    });
    sendResponse({ success: false, error: error && error.message ? error.message : String(error) });
  }
}

async function fsbReplayWaitForTab(tabId) {
  if (typeof pageLoadWatcher !== 'undefined' && pageLoadWatcher &&
      typeof pageLoadWatcher.waitForTabComplete === 'function') {
    await pageLoadWatcher.waitForTabComplete(tabId, FSB_REPLAY_TAB_LOAD_TIMEOUT_MS);
  } else {
    const deadline = Date.now() + FSB_REPLAY_TAB_LOAD_TIMEOUT_MS;
    let ready = false;
    while (Date.now() < deadline) {
      const tab = await chrome.tabs.get(tabId);
      if (tab && tab.status === 'complete') {
        ready = true;
        break;
      }
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
    if (!ready) throw new Error('Replay tab did not finish loading');
  }
  const injected = await ensureContentScriptInjected(tabId);
  if (injected !== true) {
    throw new Error('Replay tab content script did not become ready');
  }
}

async function fsbReplayCreateOwnedTab(startUrl) {
  await Promise.resolve(globalThis.fsbAgentRegistryReady).catch(() => {});
  const registry = globalThis.fsbAgentRegistryInstance;
  if (!registry || typeof registry.registerAgent !== 'function' || typeof registry.bindTab !== 'function') {
    throw new Error('Replay tab ownership registry is unavailable');
  }
  const registration = await registry.registerAgent();
  if (!registration || registration.error || !registration.agentId) {
    throw new Error(registration?.error || 'Could not reserve a replay agent');
  }
  let tab = null;
  try {
    tab = await chrome.tabs.create({ url: startUrl, active: true });
    if (!tab || !Number.isFinite(tab.id)) throw new Error('Could not create a replay tab');
    const binding = await registry.bindTab(registration.agentId, tab.id);
    if (!binding || binding.success === false) throw new Error(binding?.error || 'Could not own the replay tab');
    await fsbReplayWaitForTab(tab.id);
    tab = await chrome.tabs.get(tab.id);
    return {
      tab,
      agentId: registration.agentId,
      ownershipToken: binding.ownershipToken || null
    };
  } catch (error) {
    if (tab && Number.isFinite(tab.id)) {
      try { await chrome.tabs.remove(tab.id); } catch (_tabError) { /* newly-created tab may already be gone */ }
    }
    try { await registry.releaseAgent(registration.agentId, 'replay_start_failed'); } catch (_agentError) { /* best-effort */ }
    throw error;
  }
}

async function fsbReplayCreateAdditionalOwnedTab(session, logicalTab, startUrl, active) {
  const registry = globalThis.fsbAgentRegistryInstance;
  if (!registry || typeof registry.bindTab !== 'function' || !session?.replayAgentId) {
    throw new Error('Replay tab ownership registry is unavailable');
  }
  let tab = null;
  try {
    tab = await chrome.tabs.create({ url: startUrl, active: active === true });
    if (!tab || !Number.isFinite(tab.id)) throw new Error(`Could not create replay tab ${logicalTab}`);
    const binding = await registry.bindTab(session.replayAgentId, tab.id);
    if (!binding || binding.success === false) {
      throw new Error(binding?.error || `Could not own replay tab ${logicalTab}`);
    }
    await fsbReplayWaitForTab(tab.id);
    tab = await chrome.tabs.get(tab.id);
    return {
      logicalTab,
      tabId: tab.id,
      ownershipToken: binding.ownershipToken || null,
      expectedOrigin: fsbReplayOrigin(tab.url || tab.pendingUrl) || fsbReplayOrigin(startUrl)
    };
  } catch (error) {
    if (Number.isFinite(tab?.id)) {
      try { await chrome.tabs.remove(tab.id); } catch (_tabError) { /* failed replay tab may already be gone */ }
    }
    throw error;
  }
}

async function fsbReplayReleaseAgentId(agentId, reason = 'replay_terminal') {
  if (!agentId) return true;
  const registry = globalThis.fsbAgentRegistryInstance;
  if (!registry || typeof registry.releaseAgent !== 'function') return false;
  try {
    const released = await registry.releaseAgent(agentId, reason);
    if (released === true || released?.released === true) return true;
    return typeof registry.hasAgent === 'function' && registry.hasAgent(agentId) !== true;
  } catch (_error) {
    return false;
  }
}

async function fsbReplayReleaseAgent(session, reason = 'replay_terminal') {
  return fsbReplayReleaseAgentId(session?.replayAgentId, reason);
}

function fsbReplayLogicalTab(step) {
  const logicalTab = typeof step?.target?.logicalTab === 'string' ? step.target.logicalTab : 'primary';
  return /^[A-Za-z0-9_-]{1,64}$/.test(logicalTab) ? logicalTab : 'primary';
}

function fsbReplayTabPlan(session, logicalTab) {
  return session?.replayTabPlan?.[logicalTab] || null;
}

function fsbReplayBootstrapTab(prepared) {
  const plans = Array.isArray(prepared?.tabs)
    ? prepared.tabs.filter((tab) => tab && typeof tab.id === 'string')
    : [];
  if (plans.length === 0 && globalThis.FsbLatticeReplay?.isReplayableUrl(prepared?.startUrl)) {
    plans.push({
      id: 'primary',
      order: 0,
      startUrl: prepared.startUrl,
      startOrigin: fsbReplayOrigin(prepared.startUrl),
      startUrlState: 'ready'
    });
  }
  const plansById = new Map(plans.map((plan) => [plan.id, plan]));
  for (const step of prepared?.steps || []) {
    if (!fsbReplayIsExecutable(step)) continue;
    const plan = plansById.get(fsbReplayLogicalTab(step));
    if (plan && globalThis.FsbLatticeReplay?.isReplayableUrl(plan.startUrl)) return plan;
  }
  return null;
}

async function fsbReplayEnsureTargetTab(session, step) {
  const logicalTab = fsbReplayLogicalTab(step);
  if (session.replayTabs?.[logicalTab]) return session.replayTabs[logicalTab];
  const plan = fsbReplayTabPlan(session, logicalTab);
  if (!plan || !globalThis.FsbLatticeReplay?.isReplayableUrl(plan.startUrl)) {
    throw new Error(`Replay tab ${logicalTab} does not contain a safe HTTP(S) starting URL`);
  }
  const shouldActivate = step?.tool === 'switch_tab' || step?.arguments?.active === true;
  const state = await fsbReplayCreateAdditionalOwnedTab(session, logicalTab, plan.startUrl, shouldActivate);
  session.replayTabs[logicalTab] = state;
  return state;
}

function fsbReplayExecutionParams(step, tabId) {
  const args = fsbReplayClone(step?.arguments, {});
  const params = args && typeof args === 'object' && !Array.isArray(args) ? args : {};
  ['agentId', 'agent_id', 'ownershipToken', 'ownership_token', 'tabId', 'tab_id',
    'targetTabId', 'target_tab_id'].forEach((key) => delete params[key]);
  const normalizedTool = FSB_REPLAY_LEGACY_TOOL_MAP[step?.tool] || step?.tool;
  if (normalizedTool === 'switch_tab' || normalizedTool === 'close_tab') params.tabId = tabId;
  return params;
}

function fsbReplayTabResult(tool, tab, extra) {
  let domain = '';
  try { domain = new URL(tab?.url || '').hostname; } catch (_error) { /* keep empty */ }
  return Object.assign({
    success: true,
    tool,
    tabId: tab?.id ?? null,
    url: tab?.url || '',
    domain,
    title: tab?.title || ''
  }, extra || {});
}

async function fsbReplayAssertTarget(session, step) {
  const tabState = await fsbReplayEnsureTargetTab(session, step);
  const normalizedTool = FSB_REPLAY_LEGACY_TOOL_MAP[step?.tool] || step?.tool;
  if (normalizedTool === 'close_tab' && tabState.closed === true) {
    return {
      tab: null,
      tabState,
      currentUrl: '',
      currentOrigin: tabState.expectedOrigin || step?.target?.origin || null,
      alreadyClosed: true
    };
  }
  const tab = await chrome.tabs.get(tabState.tabId);
  const currentUrl = (tab && (tab.url || tab.pendingUrl)) || '';
  const currentOrigin = fsbReplayOrigin(currentUrl);
  if (!currentOrigin) throw new Error('Replay target became restricted or unavailable');
  const expectedOrigin = step?.target?.origin || tabState.expectedOrigin || null;
  if (expectedOrigin && currentOrigin !== expectedOrigin) {
    const error = new Error(`Replay paused because the target origin changed from ${expectedOrigin} to ${currentOrigin}`);
    error.code = 'replay_origin_mismatch';
    throw error;
  }
  return { tab, tabState, currentUrl, currentOrigin };
}

async function fsbReplayDispatchMessage(session, step, args, targetState, currentOrigin) {
  if (typeof dispatchMcpMessageRoute !== 'function' || typeof mcpBridgeClient === 'undefined') {
    throw new Error(`No shared MCP message route is available for ${step.tool}`);
  }
  const replayClient = Object.create(mcpBridgeClient);
  replayClient._getActiveTab = () => chrome.tabs.get(targetState.tabId);
  const payload = Object.assign({}, args, {
    agentId: session.replayAgentId,
    ownershipToken: targetState.ownershipToken,
    tab_id: targetState.tabId
  });
  if (step.tool === 'mcp:capabilities-invoke') {
    payload.slug = args.slug;
    payload.params = args.params || {};
    payload.origin = currentOrigin;
  }
  return dispatchMcpMessageRoute({ type: step.tool, payload, client: replayClient });
}

async function fsbReplayDispatchStep(session, step, targetState, currentOrigin) {
  const args = fsbReplayExecutionParams(step, targetState.tabId);
  const normalizedTool = FSB_REPLAY_LEGACY_TOOL_MAP[step.tool] || step.tool;
  if (normalizedTool === 'close_tab' && targetState.closed === true) {
    return fsbReplayTabResult('close_tab', null, { alreadyClosed: true, recovered: true });
  }
  // Tab creation already happened in fsbReplayEnsureTargetTab. Re-dispatching
  // the recorded open_tab would create a duplicate and lose logical mapping.
  if (normalizedTool === 'open_tab') {
    const tab = await chrome.tabs.get(targetState.tabId);
    return fsbReplayTabResult('open_tab', tab);
  }
  if (normalizedTool === 'switch_tab') {
    const tab = await chrome.tabs.update(targetState.tabId, { active: true });
    return fsbReplayTabResult('switch_tab', tab);
  }
  if (typeof step.tool === 'string' && step.tool.startsWith('mcp:') &&
      typeof hasMcpMessageRoute === 'function' && hasMcpMessageRoute(step.tool)) {
    return fsbReplayDispatchMessage(session, step, args, targetState, currentOrigin);
  }
  let tool = normalizedTool;
  if (tool === 'invoke_capability') {
    return fsbReplayDispatchMessage(
      session,
      Object.assign({}, step, { tool: 'mcp:capabilities-invoke' }),
      args,
      targetState,
      currentOrigin
    );
  }
  if (tool === 'moveMouse') {
    return sendMessageWithRetry(targetState.tabId, { action: 'executeAction', tool: 'moveMouse', params: args });
  }
  const definition = typeof getToolByName === 'function' ? getToolByName(tool) : null;
  if (!definition || typeof mcpBridgeClient === 'undefined' ||
      typeof mcpBridgeClient._handleExecuteAction !== 'function') {
    throw new Error(`No shared browser replay handler is available for ${step.tool}`);
  }
  return mcpBridgeClient._handleExecuteAction({
    tool,
    params: Object.assign({}, args, { tab_id: targetState.tabId }),
    agentId: session.replayAgentId,
    ownershipToken: targetState.ownershipToken
  });
}

function fsbReplayCheckpointState(session, marker, step) {
  return {
    kind: FSB_REPLAY_CHECKPOINT_KIND,
    replaySessionId: session.replaySessionId,
    originalSessionId: session.originalSessionId,
    manifestHash: session.manifestHash,
    targetTabId: session.tabId,
    logicalTabs: Object.values(session.replayTabs || {})
      .filter((tab) => tab && tab.closed !== true)
      .map((tab) => ({
        logicalTab: tab.logicalTab,
        tabId: tab.tabId,
        expectedOrigin: tab.expectedOrigin || null
      })),
    replayAgentId: session.replayAgentId,
    nextStep: session.currentStep,
    approvedScopes: session.approvedScopes.slice(),
    previousReceiptCid: session.previousReceiptCid || null,
    startedAt: session.startTime,
    expectedOrigin: session.expectedOrigin || null,
    playback: fsbReplayPlaybackSnapshot(session),
    decisionRequired: session.status === 'replay_paused',
    currentStepId: step?.id || null,
    currentStepRisk: step?.replay?.risk || null,
    writeInFlight: step ? fsbReplayIsWriteRisk(step) : false,
    _currentStepName: marker
  };
}

async function fsbReplayPersistCheckpoint(session, marker, step) {
  if (!session._latticeAdapter) return null;
  const state = fsbReplayCheckpointState(session, marker, step);
  if (typeof session._latticeAdapter.serializeAndPersist === 'function') {
    return session._latticeAdapter.serializeAndPersist(state);
  }
  return session._latticeAdapter.serialize(state);
}

function fsbReplayTopologySnapshot(session) {
  return Object.values(session.replayTabs || {})
    .filter((tab) => tab && tab.closed !== true && Number.isFinite(tab.tabId))
    .map((tab) => ({
      logicalTab: tab.logicalTab,
      tabId: tab.tabId,
      expectedOrigin: tab.expectedOrigin || null
    }));
}

async function fsbReplayPersistRun(session, replayRun, playbackSnapshot) {
  if (!globalThis.FsbLatticeReplay || typeof globalThis.FsbLatticeReplay.persistReplayRun !== 'function') return false;
  const persistedRun = fsbReplayClone(replayRun || session.replayRun, {});
  persistedRun.playback = fsbReplayClone(playbackSnapshot || fsbReplayPlaybackSnapshot(session), null);
  persistedRun.targetTabId = Number.isFinite(session.tabId) ? session.tabId : null;
  persistedRun.expectedOrigin = session.expectedOrigin || null;
  persistedRun.logicalTabs = fsbReplayTopologySnapshot(session);
  const persistenceResult = await globalThis.FsbLatticeReplay.persistReplayRun(
    session.originalSessionId,
    persistedRun
  );
  if (!persistenceResult) return false;
  return persistedRun;
}

async function fsbReplayRecordCheckpointNow(session, step, result, success, status, options) {
  options = options && typeof options === 'object' ? options : {};
  const attemptNumber = session.replayRun.steps.filter((row) => row.stepId === step.id).length + 1;
  const resultProjection = session.resultProjectionByStepId?.[step.id];
  const checkpointResult = status === 'executed' && resultProjection &&
      globalThis.fsbMcpSessionRecorder?.projectJournalResult
    ? globalThis.fsbMcpSessionRecorder.projectJournalResult(
      result || {},
      step.arguments || {},
      resultProjection
    )
    : (result || {});
  const checkpoint = await globalThis.FsbLatticeReplay.checkpointReplayStep({
    replaySessionId: session.replaySessionId,
    manifestHash: session.manifestHash,
    sourceReceiptCid: session.sourceReceiptCid,
    previousReceiptCid: session.previousReceiptCid,
    attemptNumber,
    step,
    result: checkpointResult,
    success: success !== false
  });
  const recordedResultHash = step.resultHash || null;
  const row = {
    stepId: step.id,
    index: step.index,
    tool: step.tool,
    attemptNumber,
    status,
    success: success !== false,
    recordedResultHash,
    resultHash: checkpoint.resultHash,
    match: recordedResultHash ? recordedResultHash === checkpoint.resultHash : null,
    receipt: checkpoint.receipt,
    receiptCid: checkpoint.receiptCid,
    completedAt: Date.now()
  };
  const nextStep = Number.isFinite(options.nextStep) ? options.nextStep : session.currentStep;
  const stagedRun = fsbReplayClone(session.replayRun, {});
  stagedRun.steps = Array.isArray(stagedRun.steps) ? stagedRun.steps : [];
  stagedRun.steps.push(row);
  stagedRun.nextStep = nextStep;
  stagedRun.previousReceiptCid = checkpoint.receiptCid;
  if (typeof options.replayStatus === 'string') stagedRun.status = options.replayStatus;
  if (Object.prototype.hasOwnProperty.call(options, 'replayError')) stagedRun.error = options.replayError;
  const stagedPlayback = fsbReplayPlaybackSnapshot(session);
  if (stagedPlayback && Number.isFinite(options.playbackPositionMs)) {
    stagedPlayback.positionMs = Math.max(
      0,
      Math.min(session.playback?.durationMs || 0, Math.round(options.playbackPositionMs))
    );
    stagedPlayback.interpolationTargetMs = stagedPlayback.positionMs;
  }
  if (stagedPlayback && typeof options.playbackPaused === 'boolean') {
    stagedPlayback.paused = options.playbackPaused;
  }
  const persistedRun = await fsbReplayPersistRun(session, stagedRun, stagedPlayback);
  if (persistedRun === false) throw new Error('Replay run persistence is unavailable');
  session.previousReceiptCid = checkpoint.receiptCid;
  session.replayRun = persistedRun;
  session.currentStep = nextStep;
  if (session.playback && stagedPlayback) {
    session.playback.positionMs = stagedPlayback.positionMs;
    session.playback.interpolationTargetMs = stagedPlayback.interpolationTargetMs;
    session.playback.paused = stagedPlayback.paused === true;
  }
  return row;
}

async function fsbReplayRecordCheckpoint(session, step, result, success, status, options) {
  return fsbReplayQueueMutation(
    session,
    () => fsbReplayRecordCheckpointNow(session, step, result, success, status, options)
  );
}

function fsbReplayOverlayTabIds(session) {
  const ids = new Set();
  if (Number.isFinite(session?.tabId)) ids.add(session.tabId);
  Object.values(session?.replayTabs || {}).forEach((tab) => {
    if (tab && tab.closed !== true && Number.isFinite(tab.tabId)) ids.add(tab.tabId);
  });
  return Array.from(ids);
}

function fsbReplayHandleClosedTab(session, tabId) {
  if (session?.isReplay !== true || !Number.isFinite(tabId)) return false;
  const replayTabs = Object.values(session.replayTabs || {});
  let matched = session.tabId === tabId;
  replayTabs.forEach((tab) => {
    if (!tab || tab.tabId !== tabId) return;
    tab.closed = true;
    tab.ownershipToken = null;
    matched = true;
  });
  if (!matched) return false;

  const currentPrimary = session.tabId !== tabId
    ? replayTabs.find((tab) => tab && tab.closed !== true && tab.tabId === session.tabId)
    : null;
  const replacement = currentPrimary || replayTabs.find((tab) => (
    tab && tab.closed !== true && Number.isFinite(tab.tabId) && tab.tabId !== tabId
  )) || null;
  session.tabId = replacement?.tabId ?? null;
  session.expectedOrigin = replacement?.expectedOrigin ?? null;
  session.ownershipToken = replacement?.ownershipToken ?? null;
  return true;
}

function fsbReplayHandleRemovedTab(session, tabId) {
  if (!fsbReplayHandleClosedTab(session, tabId)) return false;
  const shouldStopPausedPlayback = session.status === 'replaying' &&
    session.playback?.paused === true &&
    fsbReplayOverlayTabIds(session).length === 0 &&
    session._replayFinalizing !== true;
  if (shouldStopPausedPlayback) {
    fsbReplayFinalize(
      session,
      'replay_stopped',
      new Error('Replay stopped because its last browser tab was closed')
    ).catch((error) => {
      automationLogger.warn('Failed to finalize replay after its last tab closed', {
        sessionId: session.replaySessionId,
        error: error?.message || String(error)
      });
    });
  }
  return true;
}

function fsbReplayPlaybackStatus(session) {
  if (session?.status === 'replay_paused') return 'decision';
  return session?.playback?.paused === true ? 'paused' : 'playing';
}

async function fsbReplayBroadcastOverlay(session, step, index, label, finalState) {
  if (!session) return [];
  const playback = session.playback || {};
  const durationMs = Math.max(0, Number(playback.durationMs) || 0);
  const positionMs = Math.max(0, Math.min(durationMs, Number(playback.positionMs) || 0));
  const progressPercent = durationMs > 0
    ? Math.round((positionMs / durationMs) * 100)
    : Math.round((((index || 0) + 1) / Math.max(1, session.totalSteps || 1)) * 100);
  const version = (session._replayOverlayVersion || 0) + 1;
  session._replayOverlayVersion = version;
  const terminal = finalState && typeof finalState === 'object' ? finalState : null;
  const playbackStatus = terminal?.status || fsbReplayPlaybackStatus(session);
  const currentStep = Math.max(0, Math.min(session.totalSteps || 0, Number(index) + 1 || 0));
  const statusData = {
    sessionId: session.replaySessionId,
    sessionToken: session.replaySessionId,
    version,
    phase: terminal?.phase || 'acting',
    lifecycle: terminal ? 'final' : 'running',
    result: terminal?.result || null,
    taskName: session.task,
    statusText: label || (playbackStatus === 'paused' ? 'Replay paused' : fsbReplayActionLabel(step)),
    progress: {
      mode: 'determinate',
      percent: terminal?.result === 'success' ? 100 : progressPercent,
      label: terminal
        ? (terminal.result === 'success' ? 'Done' : (terminal.status === 'stopped' ? 'Stopped' : 'Error'))
        : ''
    },
    animatedHighlights: !terminal && playbackStatus === 'playing',
    stoppable: false,
    clientLabel: 'Replay',
    replay: {
      sessionId: session.replaySessionId,
      status: playbackStatus,
      speed: fsbReplayNormalizeSpeed(playback.speed),
      positionMs: terminal?.result === 'success' ? durationMs : positionMs,
      interpolationTargetMs: terminal?.result === 'success'
        ? durationMs
        : Math.max(positionMs, Math.min(durationMs, Number(playback.interpolationTargetMs) || positionMs)),
      durationMs,
      currentStep,
      totalSteps: session.totalSteps,
      forwardSeekOnly: true
    }
  };
  const tabIds = fsbReplayOverlayTabIds(session);
  await Promise.allSettled(tabIds.map((tabId) => sendSessionStatus(tabId, statusData)));
  return tabIds;
}

function fsbReplayBroadcastProgress(session, step, index, label) {
  const playback = session?.playback || {};
  const durationMs = Math.max(0, Number(playback.durationMs) || 0);
  const positionMs = Math.max(0, Math.min(durationMs, Number(playback.positionMs) || 0));
  const progressPercent = durationMs > 0
    ? Math.round((positionMs / durationMs) * 100)
    : Math.round(((index + 1) / session.totalSteps) * 100);
  fsbReplayBroadcastOverlay(session, step, index, label).catch(() => {});
  try {
    chrome.runtime.sendMessage({
      action: 'statusUpdate',
      sessionId: session.replaySessionId,
      tabId: session.tabId,
      message: label || `Replaying ${step.tool}`,
      iteration: index + 1,
      maxIterations: session.totalSteps,
      progressPercent,
      replayStep: index + 1,
      isReplay: true
    }).catch(() => {});
  } catch (_error) { /* UI may not be listening */ }
}

function fsbReplayWakePlayback(session) {
  const wake = session?.playback?._wake;
  if (typeof wake === 'function') wake();
}

function fsbReplaySettlePlaybackWait(session, anchor = session?.playback?._waitAnchor, now = Date.now()) {
  const playback = session?.playback;
  if (!playback || !anchor || playback._waitAnchor !== anchor) return false;
  const elapsedWallMs = Math.max(0, now - anchor.startedAt);
  playback.positionMs = Math.max(
    playback.positionMs,
    Math.min(anchor.targetMs, anchor.positionBeforeWait + (elapsedWallMs * anchor.speed))
  );
  playback._waitAnchor = null;
  return true;
}

function fsbReplayHasPendingControls(session) {
  return Number(session?._replayControlPendingCount) > 0;
}

function fsbReplayQueueMutation(session, operation) {
  const prior = session._replayMutationTail || Promise.resolve();
  const operationPromise = prior.then(operation);
  const settledTail = operationPromise.then(() => undefined, () => undefined);
  session._replayMutationTail = settledTail;
  settledTail.then(() => {
    if (session._replayMutationTail === settledTail) session._replayMutationTail = null;
  });
  return operationPromise;
}

function fsbReplayQueueControl(session, operation) {
  session._replayControlPendingCount = Math.max(0, Number(session._replayControlPendingCount) || 0) + 1;

  const operationPromise = fsbReplayQueueMutation(session, operation);
  let settledTail;
  const release = () => {
    session._replayControlPendingCount = Math.max(
      0,
      (Number(session._replayControlPendingCount) || 0) - 1
    );
    if (session._replayControlTail === settledTail && !fsbReplayHasPendingControls(session)) {
      session._replayControlTail = null;
    }
    fsbReplayWakePlayback(session);
  };
  settledTail = operationPromise.then(release, release);
  session._replayControlTail = settledTail;

  // Freeze the authoritative clock at the instant the command is accepted.
  // The queued operation snapshots this settled position, and waking the timer
  // prevents the executor from crossing a timeline boundary behind the barrier.
  fsbReplaySettlePlaybackWait(session);
  fsbReplayWakePlayback(session);
  return operationPromise;
}

async function fsbReplayAwaitControls(session) {
  while (fsbReplayHasPendingControls(session)) {
    const tail = session._replayControlTail;
    if (!tail) break;
    await tail;
  }
}

function fsbReplayWaitForWake(session, timeoutMs) {
  return new Promise((resolve) => {
    const playback = session?.playback;
    if (!playback) {
      resolve(0);
      return;
    }
    const startedAt = Date.now();
    let timer = null;
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      if (timer !== null) clearTimeout(timer);
      if (playback._wake === finish) playback._wake = null;
      resolve(Math.max(0, Date.now() - startedAt));
    };
    playback._wake = finish;
    if (Number.isFinite(timeoutMs)) timer = setTimeout(finish, Math.max(0, timeoutMs));
  });
}

async function fsbReplayWaitForPlayback(session, step, index) {
  const playback = session?.playback;
  if (!playback) return true;
  const targetMs = Math.max(0, Number(playback.timeline?.[index]) || 0);
  while (activeSessions.get(session.replaySessionId) === session &&
      !session.isTerminating && session.status === 'replaying') {
    if (playback.paused === true) {
      playback.interpolationTargetMs = playback.positionMs;
      fsbReplayBroadcastProgress(session, step, index, 'Replay paused');
      await fsbReplayWaitForWake(session, null);
      continue;
    }
    const remaining = targetMs - playback.positionMs;
    if (remaining <= 0) {
      playback.interpolationTargetMs = playback.positionMs;
      return true;
    }
    const speed = fsbReplayNormalizeSpeed(playback.speed);
    playback.interpolationTargetMs = targetMs;
    fsbReplayBroadcastProgress(session, step, index, `Next: ${fsbReplayActionLabel(step)}`);
    // Broadcast one timing anchor, then sleep directly to the target. The UI
    // interpolates position locally and control actions wake this timer.
    const wallDelay = Math.max(1, Math.ceil(remaining / speed));
    const waitAnchor = {
      startedAt: Date.now(),
      positionBeforeWait: playback.positionMs,
      speed,
      targetMs
    };
    playback._waitAnchor = waitAnchor;
    const elapsedWallMs = await fsbReplayWaitForWake(session, wallDelay);
    fsbReplaySettlePlaybackWait(session, waitAnchor, waitAnchor.startedAt + elapsedWallMs);
  }
  return false;
}

async function fsbReplayWaitUntilRunnable(session, step, index) {
  while (activeSessions.get(session?.replaySessionId) === session &&
      !session.isTerminating && session.status === 'replaying') {
    const canContinue = await fsbReplayWaitForPlayback(session, step, index);
    if (!canContinue) return false;
    await fsbReplayAwaitControls(session);
    if (activeSessions.get(session.replaySessionId) !== session ||
        session.isTerminating || session.status !== 'replaying') {
      return false;
    }
    if (fsbReplayHasPendingControls(session) || session.playback?.paused === true) continue;
    return true;
  }
  return false;
}

async function fsbReplayPauseForDecision(session, step, error, options = {}) {
  if (globalThis.FsbPlatform?.caps?.builtInAI === false) {
    // Retry, Skip and Stop are offered only in the side panel, which is off,
    // so the replay stops here as the Stop choice would.
    const reason = error?.message || String(error || 'Replay step outcome is ambiguous');
    const stepNumber = Number.isInteger(step?.index) ? step.index + 1 : (session.currentStep || 0) + 1;
    await fsbReplayFinalize(session, 'replay_stopped',
      new Error(`Replay stopped at step ${stepNumber}: ${reason}`));
    return;
  }
  session.status = 'replay_paused';
  fsbReplayWakePlayback(session);
  const replayError = error?.message || String(error || 'Replay step outcome is ambiguous');
  if (options.checkpoint !== false) {
    await fsbReplayPersistCheckpoint(session, 'BEFORE_TOOL_EXECUTION', step);
  }
  if (options.persist !== false) {
    await fsbReplayQueueMutation(session, async () => {
      const stagedRun = fsbReplayClone(session.replayRun, {});
      stagedRun.status = 'paused';
      stagedRun.error = replayError;
      const stagedPlayback = fsbReplayPlaybackSnapshot(session);
      if (stagedPlayback) {
        stagedPlayback.paused = true;
        stagedPlayback.interpolationTargetMs = stagedPlayback.positionMs;
      }
      const persistedRun = await fsbReplayPersistRun(session, stagedRun, stagedPlayback);
      if (persistedRun === false) throw new Error('Replay run persistence is unavailable');
      session.replayRun = persistedRun;
      if (session.playback && stagedPlayback) {
        session.playback.paused = true;
        session.playback.interpolationTargetMs = stagedPlayback.interpolationTargetMs;
      }
    });
  } else if (session.playback) {
    session.playback.paused = true;
    session.playback.interpolationTargetMs = session.playback.positionMs;
  }
  fsbReplayBroadcastProgress(session, step, session.currentStep, 'Replay needs a decision');
  try {
    await fsbBroadcastAutomationLifecycle({
      action: 'replayDecisionRequired',
      sessionId: session.replaySessionId,
      tabId: session.tabId,
      stepId: step.id,
      stepNumber: step.index + 1,
      tool: step.tool,
      error: session.replayRun.error,
      choices: ['retry', 'skip', 'stop']
    });
  } catch (_broadcastError) { /* recovery UI may attach later */ }
}

async function fsbReplayFinalize(session, status, error) {
  if (session._replayFinalizing === true) return;
  session._replayFinalizing = true;
  session.status = status;
  fsbReplayWakePlayback(session);
  let terminalPersisted = false;
  try {
    const persistedRun = await fsbReplayQueueMutation(session, async () => {
      const stagedRun = fsbReplayClone(session.replayRun, {});
      stagedRun.status = status;
      stagedRun.finishedAt = Date.now();
      stagedRun.error = error ? (error.message || String(error)) : null;
      stagedRun.nextStep = session.currentStep;
      const stagedPlayback = fsbReplayPlaybackSnapshot(session);
      if (stagedPlayback) {
        stagedPlayback.paused = false;
        if (status === 'replay_completed') stagedPlayback.positionMs = session.playback.durationMs;
        stagedPlayback.interpolationTargetMs = stagedPlayback.positionMs;
      }
      const committedRun = await fsbReplayPersistRun(session, stagedRun, stagedPlayback);
      if (committedRun === false) return false;
      session.replayRun = committedRun;
      if (session.playback && stagedPlayback) {
        session.playback.paused = false;
        session.playback.positionMs = stagedPlayback.positionMs;
        session.playback.interpolationTargetMs = stagedPlayback.interpolationTargetMs;
      }
      return committedRun;
    });
    terminalPersisted = persistedRun !== false;
  } catch (_persistError) { /* retain recovery data until terminal state is durable */ }
  await fsbReplayBroadcastOverlay(
    session,
    session.replaySteps[Math.min(session.currentStep, Math.max(0, session.replaySteps.length - 1))] || null,
    Math.max(0, Math.min(session.currentStep, Math.max(0, session.totalSteps - 1))),
    status === 'replay_completed'
      ? 'Replay complete'
      : (error?.message || (status === 'replay_stopped' ? 'Replay stopped' : 'Replay failed')),
    {
      status: status === 'replay_completed' ? 'completed' : (status === 'replay_stopped' ? 'stopped' : 'failed'),
      phase: status === 'replay_completed' ? 'complete' : 'error',
      result: status === 'replay_completed' ? 'success' : 'error'
    }
  );
  const ownershipReleased = await fsbReplayReleaseAgent(session);
  if (terminalPersisted && ownershipReleased &&
      session._latticeAdapter && typeof session._latticeAdapter.clearSnapshots === 'function') {
    try {
      await session._latticeAdapter.clearSnapshots();
    } catch (_clearError) { /* retained snapshot will be retried after the next worker wake */ }
  }
  const successful = session.replayRun.steps.filter((row) => row.status === 'executed' && row.success).length;
  const blocked = session.replayRun.steps.filter((row) => row.status === 'blocked' || row.status === 'skipped').length;
  if (status === 'replay_completed') {
    try {
      await fsbBroadcastAutomationLifecycle({
        action: 'automationComplete',
        sessionId: session.replaySessionId,
        tabId: session.tabId,
        conversationId: null,
        historySessionId: session.originalSessionId,
        result: `Verified replay complete: ${successful} step${successful === 1 ? '' : 's'} executed.${blocked ? ` ${blocked} inspect-only or skipped.` : ''}`
      });
    } catch (_error) { /* UI may not be listening */ }
  } else {
    try {
      await fsbBroadcastAutomationLifecycle({
        action: 'automationError',
        sessionId: session.replaySessionId,
        tabId: session.tabId,
        error: error?.message || (status === 'replay_stopped' ? 'Replay stopped.' : 'Replay failed.')
      });
    } catch (_error) { /* UI may not be listening */ }
  }
  automationLogger.logSessionEnd(
    session.replaySessionId,
    status,
    session.actionHistory.length,
    Date.now() - session.startTime
  );
  await cleanupSession(session.replaySessionId, { preserveFinalOverlay: true });
}

async function executeReplaySequence(replaySessionId) {
  const session = activeSessions.get(replaySessionId);
  if (!session || session.status !== 'replaying') return;
  for (let i = session.currentStep; i < session.replaySteps.length; i++) {
    if (!activeSessions.has(replaySessionId) || session.isTerminating || session.status !== 'replaying') return;
    session.currentStep = i;
    session.replayRun.nextStep = i;
    const step = session.replaySteps[i];
    const canContinue = await fsbReplayWaitUntilRunnable(session, step, i);
    if (!canContinue || !activeSessions.has(replaySessionId) ||
        session.isTerminating || session.status !== 'replaying') return;
    if (session.playback) session.playback.interpolationTargetMs = session.playback.positionMs;
    fsbReplayBroadcastProgress(session, step, i);

    let verdict;
    try {
      verdict = await globalThis.FsbLatticeReplay.authorizeReplayStep(step, session.approvedScopes);
    } catch (error) {
      await fsbReplayFinalize(session, 'replay_failed', error);
      return;
    }
    const authorizedCanContinue = await fsbReplayWaitUntilRunnable(session, step, i);
    if (!authorizedCanContinue) return;
    if (!fsbReplayIsExecutable(step)) {
      try {
        const blockedPositionMs = session.playback
          ? Math.max(session.playback.positionMs, Number(session.playback.timeline?.[i]) || 0)
          : 0;
        await fsbReplayRecordCheckpoint(session, step, {
          blocked: true,
          reason: step.replay?.reason || verdict?.reason || 'Inspect-only replay step'
        }, false, 'blocked', {
          nextStep: i + 1,
          playbackPositionMs: blockedPositionMs
        });
      } catch (error) {
        await fsbReplayFinalize(session, 'replay_failed', error);
        return;
      }
      continue;
    }
    if (!verdict || verdict.allow !== true) {
      await fsbReplayFinalize(session, 'replay_failed', new Error(verdict?.reason || 'Replay step was not approved'));
      return;
    }

    let target;
    session._replayRiskCheckpointStepId = null;
    try {
      while (true) {
        const targetCanContinue = await fsbReplayWaitUntilRunnable(session, step, i);
        if (!targetCanContinue) return;
        target = await fsbReplayAssertTarget(session, step);
        if (fsbReplayHasPendingControls(session) || session.playback?.paused === true) continue;
        fsbReplayBroadcastProgress(session, step, i);
        if (fsbReplayIsWriteRisk(step) && session._replayRiskCheckpointStepId !== step.id) {
          await fsbReplayPersistCheckpoint(session, 'BEFORE_TOOL_EXECUTION', step);
          session._replayRiskCheckpointStepId = step.id;
        }
        if (fsbReplayHasPendingControls(session) || session.playback?.paused === true) continue;
        break;
      }
    } catch (error) {
      await fsbReplayFinalize(session, 'replay_failed', error);
      return;
    }
    if (session.isTerminating || !activeSessions.has(replaySessionId)) return;

    let result;
    try {
      result = await fsbReplayDispatchStep(session, step, target.tabState, target.currentOrigin);
    } catch (error) {
      result = { success: false, error: error?.message || String(error), ambiguous: true };
    }
    const success = !(result && result.success === false);
    session.actionHistory.push({
      timestamp: Date.now(),
      tool: step.tool,
      params: fsbReplayClone(step.arguments, {}),
      result: slimActionResult(result),
      replayStep: i + 1
    });
    const riskyFailure = !success && fsbReplayIsWriteRisk(step);
    if (!success && riskyFailure) {
      session.status = 'replay_paused';
    }
    const normalizedTool = FSB_REPLAY_LEGACY_TOOL_MAP[step.tool] || step.tool;
    const logicalTab = fsbReplayLogicalTab(step);
    if (success && normalizedTool === 'close_tab') {
      fsbReplayHandleClosedTab(session, target.tabState.tabId);
    } else if (success) {
      try {
        const currentTab = await chrome.tabs.get(target.tabState.tabId);
        target.tabState.expectedOrigin = fsbReplayOrigin(currentTab?.url || currentTab?.pendingUrl) ||
          target.tabState.expectedOrigin;
      } catch (_error) { /* a later per-tab origin check reports the missing tab */ }
    }
    const nextStep = success ? i + 1 : i;
    const nextPositionMs = success && session.playback
      ? Math.max(session.playback.positionMs, Number(session.playback.timeline?.[i]) || 0)
      : session.playback?.positionMs;
    try {
      const checkpointOptions = {
        nextStep,
        playbackPositionMs: nextPositionMs
      };
      if (riskyFailure) {
        checkpointOptions.replayStatus = 'paused';
        checkpointOptions.replayError = result?.error || `Replay step ${i + 1} failed`;
        checkpointOptions.playbackPaused = true;
      }
      await fsbReplayRecordCheckpoint(session, step, result || {}, success, 'executed', checkpointOptions);
    } catch (error) {
      await fsbReplayPauseForDecision(session, step, error, {
        checkpoint: session._replayRiskCheckpointStepId !== step.id
      });
      return;
    }
    if (success && normalizedTool === 'close_tab') delete session.replayTabs[logicalTab];
    if (session.isTerminating || !activeSessions.has(replaySessionId)) return;

    if (!success) {
      const failure = new Error(result?.error || `Replay step ${i + 1} failed`);
      if (riskyFailure) {
        await fsbReplayPauseForDecision(session, step, failure, {
          checkpoint: false,
          persist: false
        });
      } else {
        await fsbReplayFinalize(session, 'replay_failed', failure);
      }
      return;
    }

  }
  await fsbReplayFinalize(session, 'replay_completed');
}

function fsbReplayBuildSession(prepared, replaySessionId, owned, approvedScopes, priorRun, bootstrapTab) {
  const adapter = globalThis.FsbLatticeRuntimeAdapter?.createFsbLatticeRuntimeAdapter({
    sessionId: replaySessionId,
    fixedSlots: true,
    catalogKey: FSB_REPLAY_CHECKPOINT_CATALOG_KEY
  });
  const startTime = priorRun?.startedAt || Date.now();
  const tabPlan = {};
  (prepared.tabs || []).forEach((tab) => {
    if (tab?.id) tabPlan[tab.id] = fsbReplayClone(tab, null);
  });
  if (Object.keys(tabPlan).length === 0) {
    tabPlan.primary = {
      id: 'primary',
      startUrl: prepared.startUrl,
      startOrigin: fsbReplayOrigin(prepared.startUrl),
      startUrlState: 'ready'
    };
  }
  const bootstrapLogicalTab = bootstrapTab?.id || 'primary';
  const bootstrapStartUrl = bootstrapTab?.startUrl || prepared.startUrl;
  const ownedTab = owned?.tab || null;
  const bootstrapState = ownedTab ? {
    logicalTab: bootstrapLogicalTab,
    tabId: ownedTab.id,
    ownershipToken: owned.ownershipToken || null,
    expectedOrigin: fsbReplayOrigin(ownedTab.url) || fsbReplayOrigin(bootstrapStartUrl)
  } : null;
  const timeline = fsbReplayBuildTimeline(prepared.steps);
  const resumeStep = Number.isFinite(priorRun?.nextStep) ? priorRun.nextStep : 0;
  const fallbackPosition = resumeStep > 0
    ? Number(timeline.offsets[Math.min(resumeStep - 1, Math.max(0, timeline.offsets.length - 1))]) || 0
    : 0;
  const priorPlayback = priorRun?.playback && typeof priorRun.playback === 'object'
    ? priorRun.playback
    : {};
  const playback = {
    speed: fsbReplayNormalizeSpeed(priorPlayback.speed),
    paused: priorPlayback.paused === true,
    positionMs: Math.max(
      0,
      Math.min(
        timeline.durationMs,
        Number.isFinite(priorPlayback.positionMs) ? priorPlayback.positionMs : fallbackPosition
      )
    ),
    durationMs: timeline.durationMs,
    timeline: timeline.offsets,
    interpolationTargetMs: Math.max(
      0,
      Math.min(timeline.durationMs, Number(priorPlayback.interpolationTargetMs) || fallbackPosition)
    ),
    _wake: null,
    _waitAnchor: null
  };
  playback.interpolationTargetMs = Math.max(playback.positionMs, playback.interpolationTargetMs);
  return {
    replaySessionId,
    task: `Replay: ${prepared.replay.manifest.task || 'MCP agent session'}`,
    tabId: ownedTab?.id ?? null,
    replayAgentId: owned.agentId,
    ownershipToken: owned.ownershipToken || null,
    replayTabs: bootstrapState ? { [bootstrapLogicalTab]: bootstrapState } : {},
    replayTabPlan: tabPlan,
    status: 'replaying',
    startTime,
    actionHistory: [],
    isReplay: true,
    originalSessionId: prepared.sessionId,
    manifestHash: prepared.replay.manifestHash,
    sourceReceiptCid: prepared.receiptCid,
    previousReceiptCid: priorRun?.previousReceiptCid || prepared.receiptCid,
    replaySteps: prepared.steps,
    resultProjectionByStepId: fsbReplayClone(prepared.resultProjectionByStepId, {}),
    currentStep: priorRun?.nextStep || 0,
    totalSteps: prepared.steps.length,
    approvedScopes: Array.isArray(approvedScopes) ? approvedScopes.slice() : [],
    expectedOrigin: fsbReplayOrigin(ownedTab?.url) || fsbReplayOrigin(bootstrapStartUrl),
    playback,
    _replayMutationTail: null,
    _replayControlPendingCount: 0,
    _replayControlTail: null,
    replayRun: priorRun || {
      id: replaySessionId,
      manifestHash: prepared.replay.manifestHash,
      sourceReceiptCid: prepared.receiptCid,
      targetTabId: ownedTab?.id ?? null,
      startedAt: startTime,
      status: 'running',
      nextStep: 0,
      previousReceiptCid: prepared.receiptCid,
      steps: []
    },
    _latticeAdapter: adapter || null
  };
}

async function fsbReplayAbortFailedStart(owned, session, error) {
  if (session) {
    session.status = 'replay_failed';
    let terminalPersisted = false;
    try {
      const persistedRun = await fsbReplayQueueMutation(session, async () => {
        const stagedRun = fsbReplayClone(session.replayRun, {});
        stagedRun.status = 'replay_failed';
        stagedRun.error = error?.message || String(error || 'Replay start failed');
        stagedRun.finishedAt = Date.now();
        const committedRun = await fsbReplayPersistRun(session, stagedRun);
        if (committedRun === false) return false;
        session.replayRun = committedRun;
        return committedRun;
      });
      terminalPersisted = persistedRun !== false;
    } catch (_persistError) { /* retain recovery data until terminal state is durable */ }
    const ownershipReleased = await fsbReplayReleaseAgent(session, 'replay_start_failed');
    if (terminalPersisted && ownershipReleased &&
        session._latticeAdapter && typeof session._latticeAdapter.clearSnapshots === 'function') {
      await session._latticeAdapter.clearSnapshots().catch(() => {});
    }
    await cleanupSession(session.replaySessionId).catch(() => {});
  } else if (owned?.agentId) {
    await fsbReplayReleaseAgentId(owned.agentId, 'replay_start_failed');
  }
  if (Number.isFinite(owned?.tab?.id)) {
    try { await chrome.tabs.remove(owned.tab.id); } catch (_tabError) { /* the fresh tab may already be gone */ }
  }
}

function fsbReplayStartExecution(session) {
  const execution = executeReplaySequence(session.replaySessionId);
  session._replayExecutionPromise = execution;
  execution.catch((error) => {
    const current = activeSessions.get(session.replaySessionId);
    if (current) fsbReplayFinalize(current, 'replay_failed', error).catch(() => {});
  }).finally(() => {
    if (session._replayExecutionPromise === execution) session._replayExecutionPromise = null;
  });
}

async function handleReplaySession(request, sender, sendResponse) {
  let owned = null;
  let session = null;
  let startClaimed = false;
  try {
    if (!fsbReplayIsTrustedUiSender(sender)) {
      throw new Error('Replay execution requires an extension UI confirmation');
    }
    if (fsbReplayStartPending) {
      sendResponse({ success: false, error: 'Another automation is already running' });
      return;
    }
    for (const sess of activeSessions.values()) {
      if (['running', 'replaying', 'replay_paused'].includes(sess.status)) {
        sendResponse({ success: false, error: 'Another automation is already running' });
        return;
      }
    }
    fsbReplayStartPending = true;
    startClaimed = true;
    const prepared = await prepareSessionReplay(request && request.sessionId);
    if (request?.manifestHash && request.manifestHash !== prepared.replay.manifestHash) {
      throw new Error('The replay changed after preview; review it again before starting');
    }
    fsbReplayAssertExecutablePreparation(prepared);
    const bootstrapTab = fsbReplayBootstrapTab(prepared);
    if (!bootstrapTab) {
      throw new Error('The recording does not contain a safe HTTP(S) starting URL');
    }
    owned = await fsbReplayCreateOwnedTab(bootstrapTab.startUrl);
    const replaySessionId = `replay_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    session = fsbReplayBuildSession(
      prepared,
      replaySessionId,
      owned,
      Array.isArray(request?.approvedScopes) ? request.approvedScopes : [],
      undefined,
      bootstrapTab
    );
    activeSessions.set(replaySessionId, session);
    startKeepAlive();
    automationLogger.logSessionStart(replaySessionId, session.task, owned.tab.id);
    await fsbReplayPersistCheckpoint(session, 'BEFORE_NEXT_ITERATION_SCHEDULE', null);
    const persistedRun = await fsbReplayPersistRun(session);
    if (persistedRun === false) throw new Error('Replay run persistence is unavailable');
    session.replayRun = persistedRun;
    sendResponse({
      success: true,
      sessionId: replaySessionId,
      tabId: owned.tab.id,
      totalSteps: prepared.steps.length,
      manifestHash: prepared.replay.manifestHash
    });
    setTimeout(() => {
      if (activeSessions.get(replaySessionId) === session && session.status === 'replaying') {
        fsbReplayStartExecution(session);
      }
    }, 0);
  } catch (error) {
    await fsbReplayAbortFailedStart(owned, session, error);
    automationLogger.error('Failed to start replay session', { error: error && error.message });
    sendResponse({ success: false, error: error && error.message ? error.message : String(error) });
  } finally {
    if (startClaimed) fsbReplayStartPending = false;
  }
}

async function handleReplayStepDecision(request, sender, sendResponse) {
  if (!fsbReplayIsTrustedUiSender(sender)) {
    sendResponse({ success: false, error: 'Replay decisions require the extension UI' });
    return;
  }
  const session = activeSessions.get(request && request.sessionId);
  if (!session || session.status !== 'replay_paused') {
    sendResponse({ success: false, error: 'No paused replay is awaiting a decision' });
    return;
  }
  const decision = request && request.decision;
  if (!['retry', 'skip', 'stop'].includes(decision)) {
    sendResponse({ success: false, error: 'Replay decision must be Retry, Skip, or Stop' });
    return;
  }
  try {
    const step = session.replaySteps[session.currentStep];
    if (decision === 'stop') {
      sendResponse({ success: true, decision });
      await fsbReplayFinalize(session, 'replay_stopped', new Error('Replay stopped after an ambiguous write'));
      return;
    }
    if (decision === 'skip') {
      const normalizedTool = FSB_REPLAY_LEGACY_TOOL_MAP[step?.tool] || step?.tool;
      const logicalTab = fsbReplayLogicalTab(step);
      await fsbReplayRecordCheckpoint(session, step, { decision: 'skip', skipped: true }, false, 'skipped', {
        nextStep: session.currentStep + 1,
        replayStatus: 'running',
        replayError: null,
        playbackPaused: false
      });
      if (normalizedTool === 'close_tab' && session.replayTabs?.[logicalTab]?.closed === true) {
        delete session.replayTabs[logicalTab];
      }
      session.status = 'replaying';
      await fsbReplayPersistCheckpoint(session, 'BEFORE_NEXT_ITERATION_SCHEDULE', null);
    } else {
      await fsbReplayQueueMutation(session, async () => {
        const stagedRun = fsbReplayClone(session.replayRun, {});
        stagedRun.status = 'running';
        stagedRun.error = null;
        stagedRun.nextStep = session.currentStep;
        const stagedPlayback = fsbReplayPlaybackSnapshot(session);
        if (stagedPlayback) {
          stagedPlayback.paused = false;
          stagedPlayback.interpolationTargetMs = stagedPlayback.positionMs;
        }
        const persistedRun = await fsbReplayPersistRun(session, stagedRun, stagedPlayback);
        if (persistedRun === false) throw new Error('Replay run persistence is unavailable');
        session.replayRun = persistedRun;
        if (session.playback && stagedPlayback) {
          session.playback.paused = false;
          session.playback.interpolationTargetMs = stagedPlayback.interpolationTargetMs;
        }
      });
      session.status = 'replaying';
      await fsbReplayPersistCheckpoint(session, 'BEFORE_NEXT_ITERATION_SCHEDULE', null);
    }
    sendResponse({ success: true, decision, nextStep: session.currentStep });
    fsbReplayWakePlayback(session);
    fsbReplayStartExecution(session);
  } catch (error) {
    sendResponse({ success: false, error: error && error.message ? error.message : String(error) });
  }
}

function fsbReplayCanControl(session, sender) {
  if (fsbReplayIsTrustedUiSender(sender)) return true;
  const senderTabId = sender?.tab?.id;
  return Number.isFinite(senderTabId) && fsbReplayOverlayTabIds(session).includes(senderTabId);
}

async function handleReplayControl(request, sender, sendResponse) {
  const session = activeSessions.get(request?.sessionId);
  if (!session || session.isReplay !== true || !['replaying', 'replay_paused'].includes(session.status)) {
    sendResponse({ success: false, error: 'Replay is no longer active' });
    return;
  }
  if (!fsbReplayCanControl(session, sender)) {
    sendResponse({ success: false, error: 'Replay controls are only available on an owned replay tab' });
    return;
  }
  if (session.status === 'replay_paused') {
    sendResponse({ success: false, error: 'Choose Retry, Skip, or Stop in the FSB side panel' });
    return;
  }
  if (!session.playback) {
    sendResponse({ success: false, error: 'Replay playback state is unavailable' });
    return;
  }
  const command = request?.command;
  try {
    if (!['pause', 'play', 'setSpeed', 'seek'].includes(command)) {
      throw new Error('Unknown replay control');
    }
    if (command === 'setSpeed' && !FSB_REPLAY_SPEEDS.includes(Number(request?.speed))) {
      throw new Error('Replay speed must be 0.5x, 1x, 2x, 4x, or 8x');
    }
    if (command === 'seek' && !Number.isFinite(Number(request?.positionMs))) {
      throw new Error('Replay seek position is invalid');
    }

    const committedPlayback = await fsbReplayQueueControl(session, async () => {
      if (activeSessions.get(session.replaySessionId) !== session ||
          session.isTerminating || session.status !== 'replaying') {
        throw new Error('Replay is no longer active');
      }
      const currentPlayback = session.playback;
      const stagedPlayback = fsbReplayPlaybackSnapshot(session);
      if (!currentPlayback || !stagedPlayback) {
        throw new Error('Replay playback state is unavailable');
      }
      if (command === 'pause') {
        stagedPlayback.paused = true;
        stagedPlayback.interpolationTargetMs = stagedPlayback.positionMs;
      } else if (command === 'play') {
        stagedPlayback.paused = false;
        stagedPlayback.interpolationTargetMs = stagedPlayback.positionMs;
      } else if (command === 'setSpeed') {
        stagedPlayback.speed = Number(request.speed);
      } else {
        const requestedPosition = Number(request.positionMs);
        if (requestedPosition < currentPlayback.positionMs - FSB_REPLAY_SEEK_EPSILON_MS) {
          throw new Error('Replay can only seek forward because completed browser actions cannot be undone');
        }
        stagedPlayback.positionMs = Math.max(
          stagedPlayback.positionMs,
          Math.min(currentPlayback.durationMs, requestedPosition)
        );
        stagedPlayback.interpolationTargetMs = stagedPlayback.positionMs;
      }

      const persistedRun = await fsbReplayPersistRun(session, session.replayRun, stagedPlayback);
      if (persistedRun === false) throw new Error('Replay run persistence is unavailable');
      if (activeSessions.get(session.replaySessionId) !== session ||
          session.isTerminating || session.status !== 'replaying') {
        throw new Error('Replay is no longer active');
      }
      session.replayRun = persistedRun;
      currentPlayback.speed = stagedPlayback.speed;
      currentPlayback.paused = stagedPlayback.paused;
      currentPlayback.positionMs = Math.max(currentPlayback.positionMs, stagedPlayback.positionMs);
      currentPlayback.interpolationTargetMs = Math.max(
        currentPlayback.positionMs,
        stagedPlayback.interpolationTargetMs
      );
      const step = session.replaySteps[session.currentStep] || null;
      fsbReplayBroadcastProgress(
        session,
        step,
        Math.min(session.currentStep, Math.max(0, session.totalSteps - 1)),
        currentPlayback.paused
          ? 'Replay paused'
          : `Replaying at ${fsbReplayNormalizeSpeed(currentPlayback.speed)}x`
      );
      return fsbReplayPlaybackSnapshot(session);
    });
    sendResponse({ success: true, playback: committedPlayback });
  } catch (error) {
    sendResponse({ success: false, error: error?.message || String(error) });
  }
}

async function fsbReplayReclaimOwnedTab(state, tab) {
  const registry = globalThis.fsbAgentRegistryInstance;
  if (!registry || typeof registry.bindTab !== 'function') {
    throw new Error('Replay recovery cannot access tab ownership');
  }
  let agentId = state.replayAgentId;
  const currentOwner = typeof registry.getOwner === 'function' ? registry.getOwner(tab.id) : null;
  if (currentOwner && currentOwner !== agentId) {
    throw new Error('Replay recovery refused a tab now owned by another agent');
  }
  if (!agentId) {
    throw new Error('Replay recovery could not reserve an agent');
  }
  const binding = await registry.bindTab(agentId, tab.id);
  if (!binding || binding.success === false) {
    throw new Error(binding?.error || 'Replay recovery could not reclaim its tab');
  }
  return { tab, agentId, ownershipToken: binding.ownershipToken || null };
}

async function fsbReplayReclaimOwnedTabs(state, options) {
  options = options && typeof options === 'object' ? options : {};
  const recorded = Array.isArray(state.logicalTabs)
    ? state.logicalTabs
    : [{ logicalTab: 'primary', tabId: state.targetTabId, expectedOrigin: state.expectedOrigin || null }];
  const allowMissingCloseLogicalTab = typeof options.allowMissingCloseLogicalTab === 'string'
    ? options.allowMissingCloseLogicalTab
    : null;
  const replayTabs = {};
  let agentId = state.replayAgentId;
  let bootstrapOwned = null;
  let bootstrapLogicalTab = null;
  let firstOwned = null;
  let firstLogicalTab = null;
  const eligibleTabs = [];
  const registry = globalThis.fsbAgentRegistryInstance;
  try {
    for (const item of recorded) {
      const logicalTab = item.logicalTab || 'primary';
      let tab;
      try {
        tab = await chrome.tabs.get(item.tabId);
      } catch (error) {
        if (logicalTab === allowMissingCloseLogicalTab) {
          replayTabs[logicalTab] = {
            logicalTab,
            tabId: item.tabId,
            ownershipToken: null,
            expectedOrigin: item.expectedOrigin || null,
            closed: true
          };
          continue;
        }
        throw new Error(`Replay recovery target ${logicalTab} is missing or restricted`);
      }
      if (!tab || !fsbReplayOrigin(tab.url || tab.pendingUrl)) {
        throw new Error(`Replay recovery target ${logicalTab} is missing or restricted`);
      }
      eligibleTabs.push({ item, tab });
    }

    if (allowMissingCloseLogicalTab &&
        !eligibleTabs.some(({ item }) => (item.logicalTab || 'primary') === allowMissingCloseLogicalTab) &&
        !replayTabs[allowMissingCloseLogicalTab]) {
      replayTabs[allowMissingCloseLogicalTab] = {
        logicalTab: allowMissingCloseLogicalTab,
        tabId: null,
        ownershipToken: null,
        expectedOrigin: null,
        closed: true
      };
    }

    if (!registry || typeof registry.bindTab !== 'function') {
      throw new Error('Replay recovery cannot access tab ownership');
    }
    if (!agentId || typeof registry.hasAgent !== 'function' || !registry.hasAgent(agentId)) {
      if (typeof registry.registerAgent !== 'function') {
        throw new Error('Replay recovery cannot reserve an agent');
      }
      const registration = await registry.registerAgent();
      if (!registration || registration.error || !registration.agentId) {
        throw new Error(registration?.error || 'Replay recovery could not reserve an agent');
      }
      agentId = registration.agentId;
    }

    for (const { item, tab } of eligibleTabs) {
      const reclaimed = await fsbReplayReclaimOwnedTab(
        Object.assign({}, state, { replayAgentId: agentId }),
        tab
      );
      agentId = reclaimed.agentId;
      const logicalTab = item.logicalTab || 'primary';
      replayTabs[logicalTab] = {
        logicalTab,
        tabId: tab.id,
        ownershipToken: reclaimed.ownershipToken || null,
        expectedOrigin: item.expectedOrigin || fsbReplayOrigin(tab.url || tab.pendingUrl)
      };
      if (!firstOwned) {
        firstOwned = reclaimed;
        firstLogicalTab = logicalTab;
      }
      if (tab.id === state.targetTabId) {
        bootstrapOwned = reclaimed;
        bootstrapLogicalTab = logicalTab;
      }
    }
  } catch (error) {
    const failedAgentId = agentId;
    if (failedAgentId && registry && typeof registry.releaseAgent === 'function') {
      try { await registry.releaseAgent(failedAgentId, 'replay_recovery_failed'); } catch (_releaseError) { /* preserve original recovery failure */ }
    }
    throw error;
  }
  return {
    owned: bootstrapOwned || firstOwned || { tab: null, agentId, ownershipToken: null },
    replayTabs,
    bootstrapLogicalTab: bootstrapLogicalTab || firstLogicalTab || null
  };
}

async function fsbReplayClearRecoverySnapshots(replaySessionId) {
  if (!replaySessionId || typeof globalThis.FsbLatticeRuntimeAdapter?.createFsbLatticeRuntimeAdapter !== 'function') {
    return;
  }
  const adapter = globalThis.FsbLatticeRuntimeAdapter.createFsbLatticeRuntimeAdapter({
    sessionId: replaySessionId,
    fixedSlots: true,
    catalogKey: FSB_REPLAY_CHECKPOINT_CATALOG_KEY
  });
  if (adapter && typeof adapter.clearSnapshots === 'function') {
    await adapter.clearSnapshots();
  }
}

async function fsbReplayReleaseRecoveredTerminalAgent(agentId) {
  return fsbReplayReleaseAgentId(agentId, 'replay_terminal');
}

async function fsbReplayCleanupFailedRecovery(replaySessionId, session, owned, checkpointAgentId) {
  if (session) {
    session.status = 'replay_failed';
    if (session.replayRun) session.replayRun.status = 'replay_failed';
  }
  const recoveryAgentId = session?.replayAgentId || owned?.agentId || checkpointAgentId || null;
  const ownershipReleased = await fsbReplayReleaseAgentId(
    recoveryAgentId,
    session ? 'replay_terminal' : 'replay_recovery_failed'
  );
  if (session && activeSessions.get(replaySessionId) === session) {
    try {
      await cleanupSession(replaySessionId);
    } catch (_cleanupError) {
      activeSessions.delete(replaySessionId);
    } finally {
      if (activeSessions.get(replaySessionId) === session) activeSessions.delete(replaySessionId);
      const hasActiveSession = [...activeSessions.values()].some((candidate) =>
        candidate.status === 'running' || candidate.status === 'replaying'
      );
      if (!hasActiveSession) stopKeepAlive();
    }
  }
  return ownershipReleased;
}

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

// Tabs whose current document holds the dialog guard. A main-frame commit,
// the tab's removal and turning the guard off clear a tab. Memory only: it
// saves an injection per action.
const FSB_DIALOG_GUARD_TABS = new Set();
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
// The guard is on only while an agent owns the tab. When no agent does any
// more, fsbReleaseUnownedDialogGuards sends an fsb-dialog-guard event 'off':
// each dialog then goes to the page's own function, as the user expects, and
// an armed accept is dropped. An agent that takes the tab later installs the
// guard again, which sends 'on' to the one already in the document.
function fsbDialogGuardInPage() {
  const marker = '__fsbDialogGuard';
  if (window[marker]) {
    try {
      document.dispatchEvent(new CustomEvent('fsb-dialog-guard', { detail: 'on' }));
    } catch (_) { /* the next install tries again */ }
    return { installed: false, url: location.href };
  }
  Object.defineProperty(window, marker, { value: true });
  const own = { alert: window.alert, confirm: window.confirm, prompt: window.prompt };
  let on = true;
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
    if (event.detail === 'on') on = true;
    if (event.detail === 'off') {
      on = false;
      armed = null;
    }
  });
  window.alert = function alert(message) {
    if (!on) return own.alert.apply(window, arguments);
    report('alert', message, undefined, 'closed');
  };
  window.confirm = function confirm(message) {
    if (!on) return own.confirm.apply(window, arguments);
    const accepted = !!takeArmed();
    report('confirm', message, undefined, accepted ? 'accepted' : 'dismissed');
    return accepted;
  };
  window.prompt = function prompt(message, defaultValue) {
    if (!on) return own.prompt.apply(window, arguments);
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
// owns, once per document. At a commit (committedUrl) only a fresh install
// at that URL counts, since the injection may reach the old document; the
// next action checks again otherwise. Best effort: false when nothing was
// installed, or the page took longer than FSB_DIALOG_GUARD_INSTALL_MS. An
// install that lands after the agent let the tab go, even a late one, turns
// itself off.
async function fsbEnsureDialogGuard(tabId, committedUrl) {
  if (globalThis.FsbPlatform?.caps?.cdp !== false || !Number.isFinite(tabId)) return false;
  if (FSB_DIALOG_GUARD_TABS.has(tabId)) return true;
  const owned = () => !!globalThis.fsbAgentRegistryInstance?.getOwner?.(tabId);
  if (!owned()) return false;
  // Not awaited: the install at a commit should reach the page first.
  fsbNoteDialogGuardTab(tabId).catch(() => {});
  let timer = null;
  try {
    const installing = chrome.scripting.executeScript({
      target: { tabId, frameIds: [0] },
      world: 'MAIN',
      injectImmediately: true,
      func: fsbDialogGuardInPage
    }).then((results) => {
      if (owned()) return results;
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
    FSB_DIALOG_GUARD_TABS.add(tabId);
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
  const candidates = new Set([...noted, ...FSB_DIALOG_GUARD_TABS]);
  const unowned = [...candidates].filter((tabId) => !registry.getOwner(tabId));
  if (unowned.length === 0) return;
  await fsbDropDialogGuardTabs(unowned);
  await Promise.all(unowned.map((tabId) => fsbTurnDialogGuardOff(tabId)));
}

globalThis.fsbReleaseUnownedDialogGuards = fsbReleaseUnownedDialogGuards;

// Alternative action strategies for failed operations
async function tryAlternativeAction(sessionId, originalAction, originalError) {
  if (originalError?.mayHaveExecuted || originalError?.outcome === 'unknown') return null;
  const session = activeSessions.get(sessionId);
  if (!session) return null;
  
  const { tool, params } = originalAction;
  if (['type', 'type_text', 'insert_text', 'press_key', 'press_enter'].includes(tool)) {
    return null;
  }
  const alternatives = [];
  
  // Type action alternatives
  if (tool === 'type') {
    alternatives.push(
      // Try clicking first, then typing
      { tool: 'click', params: { selector: params.selector }, description: `Click element before typing` },
      // Try focus + clear + type
      { tool: 'focus', params: { selector: params.selector }, description: `Focus element before typing` },
      { tool: 'clearInput', params: { selector: params.selector }, description: `Clear input before typing` },
      { tool: 'type', params: { ...params, slow: true }, description: `Type slowly with delays` },
      // Try keyboard events instead
      { tool: 'keyPress', params: { selector: params.selector, key: params.text }, description: `Use keyboard events instead of typing` }
    );
  }
  
  // Click action alternatives
  if (tool === 'click') {
    // A dispatched click may have mutated the page even without a visible
    // response. The caller must inspect state before choosing another action.
    return null;
  }
  
  // Selector alternatives for any action with selector
  if (params.selector && originalError.failureType === FAILURE_TYPES.SELECTOR) {
    const baseSelector = params.selector;
    const selectorAlternatives = generateAlternativeSelectors(baseSelector);
    
    for (const altSelector of selectorAlternatives) {
      alternatives.push({
        tool,
        params: { ...params, selector: altSelector },
        description: `Try alternative selector: ${altSelector.substring(0, 30)}...`
      });
    }
  }
  
  // Execute alternatives one by one
  for (const alternative of alternatives.slice(0, 3)) { // Limit to 3 alternatives
    try {
      automationLogger.logActionExecution(sessionId, alternative.tool, 'fallback', { description: alternative.description });
      
      const result = await sendMessageWithRetry(session.tabId, {
        action: 'executeAction',
        tool: alternative.tool,
        params: alternative.params
      });
      
      if (result && result.success) {
        automationLogger.logActionExecution(sessionId, alternative.tool, 'complete', { success: true, alternative: alternative.description });
        return {
          success: true,
          result: result.result,
          alternativeUsed: alternative.description,
          originalError: originalError.error
        };
      }
    } catch (error) {
      automationLogger.logActionExecution(sessionId, alternative.tool, 'complete', { success: false, alternative: alternative.description, error: error.message });
      continue;
    }
  }
  
  return null; // No alternatives worked
}

// Generate alternative selectors for failed selector queries
function generateAlternativeSelectors(originalSelector) {
  const alternatives = [];
  
  // If it's an ID selector, try class-based alternatives
  if (originalSelector.startsWith('#')) {
    const id = originalSelector.substring(1);
    alternatives.push(
      `[id="${id}"]`,
      `*[id*="${id}"]`,
      `[id^="${id}"]`,
      `[id$="${id}"]`
    );
  }
  
  // If it's a class selector, try attribute alternatives
  if (originalSelector.startsWith('.')) {
    const className = originalSelector.substring(1);
    alternatives.push(
      `[class*="${className}"]`,
      `[class^="${className}"]`, 
      `[class$="${className}"]`
    );
  }
  
  // Try data attribute alternatives
  alternatives.push(
    `[data-testid*="${originalSelector.replace(/[#.]/g, '')}"]`,
    `[aria-label*="${originalSelector.replace(/[#.]/g, '')}"]`,
    `[name*="${originalSelector.replace(/[#.]/g, '')}"]`,
    `[title*="${originalSelector.replace(/[#.]/g, '')}"]`
  );
  
  // Try partial matches
  if (originalSelector.includes('[') && originalSelector.includes('=')) {
    const attrMatch = originalSelector.match(/\[([^=]+)="([^"]+)"\]/);
    if (attrMatch) {
      const [, attr, value] = attrMatch;
      alternatives.push(
        `[${attr}*="${value}"]`,
        `[${attr}^="${value}"]`,
        `[${attr}$="${value}"]`,
        `[${attr}~="${value}"]`
      );
    }
  }
  
  return alternatives.slice(0, 5); // Limit alternatives
}

// Enhanced stuck detection with pattern recognition
function analyzeStuckPatterns(session) {
  const recentActions = session.actionHistory.slice(-10); // Look at last 10 actions
  const patterns = {
    repetitiveActions: false,
    cyclingBetweenStates: false,
    failingOnSameElement: false,
    noProgressMade: false,
    severity: 'low'
  };
  
  if (recentActions.length < 3) return patterns;
  
  // Check for repetitive actions (same action/params repeated)
  const actionGroups = {};
  recentActions.forEach(action => {
    const key = `${action.tool}_${JSON.stringify(action.params)}`;
    actionGroups[key] = (actionGroups[key] || 0) + 1;
  });
  
  const maxRepeats = Math.max(...Object.values(actionGroups));
  if (maxRepeats >= 3) {
    patterns.repetitiveActions = true;
    patterns.severity = 'high';
  }
  
  // Check for cycling between different states
  const domHashes = session.stateHistory.slice(-5).map(state => state.domHash);
  const uniqueHashes = new Set(domHashes);
  if (uniqueHashes.size <= 2 && domHashes.length >= 4) {
    patterns.cyclingBetweenStates = true;
    patterns.severity = Math.max(patterns.severity, 'medium');
  }
  
  // Check for failing on same elements
  const failedSelectors = recentActions
    .filter(action => !action.result?.success && action.params?.selector)
    .map(action => action.params.selector);
  
  if (failedSelectors.length >= 3) {
    const selectorCounts = {};
    failedSelectors.forEach(selector => {
      selectorCounts[selector] = (selectorCounts[selector] || 0) + 1;
    });
    
    if (Math.max(...Object.values(selectorCounts)) >= 2) {
      patterns.failingOnSameElement = true;
      patterns.severity = 'high';
    }
  }
  
  // Check for overall lack of progress
  const recentSuccesses = recentActions.filter(action => action.result?.success).length;
  if (recentSuccesses / recentActions.length < 0.3) { // Less than 30% success rate
    patterns.noProgressMade = true;
    patterns.severity = 'high';
  }
  
  return patterns;
}

/**
 * Check if click actions are targeting nearby elements (same area of the page)
 * Used to detect when automation is repeatedly clicking in the same area without progress
 * @param {Array} clickActions - Array of recent click actions with results
 * @returns {boolean} True if clicks are targeting nearby positions
 */
function areClicksNearby(clickActions) {
  if (clickActions.length < 2) return false;

  // Extract position data from click results
  const positions = clickActions
    .filter(a => a.result?.verification?.preState || a.result?.elementInfo)
    .map(a => {
      // Try to get position from element rect if available
      const elementRect = a.result?.elementRect;
      if (elementRect) {
        return { x: elementRect.x + elementRect.width / 2, y: elementRect.y + elementRect.height / 2 };
      }

      // Fallback: compare by selector similarity
      return { selector: a.params?.selector };
    });

  // If we have position data, check for proximity
  const positionsWithCoords = positions.filter(p => p.x !== undefined);
  if (positionsWithCoords.length >= 2) {
    // Check if all positions are within 100px of each other
    const avgX = positionsWithCoords.reduce((sum, p) => sum + p.x, 0) / positionsWithCoords.length;
    const avgY = positionsWithCoords.reduce((sum, p) => sum + p.y, 0) / positionsWithCoords.length;

    const allNearby = positionsWithCoords.every(p => {
      const distance = Math.sqrt(Math.pow(p.x - avgX, 2) + Math.pow(p.y - avgY, 2));
      return distance < 100;
    });

    if (allNearby) return true;
  }

  // Fallback: check selector similarity
  const selectors = positions.filter(p => p.selector).map(p => p.selector);
  if (selectors.length >= 2) {
    // Check if selectors target similar elements (same class or ID patterns)
    const uniqueSelectors = [...new Set(selectors)];
    if (uniqueSelectors.length === 1) {
      return true; // All clicks on same selector
    }

    // Check for similar selector patterns (e.g., all targeting .btn classes)
    const selectorPatterns = selectors.map(s => s.split(/[#.\[\]]/)[0]);
    const uniquePatterns = [...new Set(selectorPatterns)];
    if (uniquePatterns.length <= 2) {
      return true; // Similar selector patterns
    }
  }

  return false;
}

// Generate recovery strategies based on stuck patterns
function generateRecoveryStrategies(patterns, session) {
  const strategies = [];
  
  if (patterns.repetitiveActions) {
    strategies.push({
      type: 'break_repetition',
      description: 'Switch to alternative approach to break repetitive loop',
      priority: 'high'
    });
  }
  
  if (patterns.cyclingBetweenStates) {
    strategies.push({
      type: 'reset_state',
      description: 'Navigate to different page or refresh to reset state',
      priority: 'medium'
    });
  }
  
  if (patterns.failingOnSameElement) {
    strategies.push({
      type: 'alternative_selectors',
      description: 'Use completely different element selection strategy',
      priority: 'high'
    });
  }
  
  if (patterns.noProgressMade) {
    strategies.push({
      type: 'change_approach',
      description: 'Fundamentally change approach (e.g., use Google search instead of direct interaction)',
      priority: 'high'
    });

    // If we navigated or clicked before getting stuck, suggest goBack to return to previous page
    if (session.actionHistory?.some(a => a.tool === 'navigate' || a.tool === 'click' || a.tool === 'clickSearchResult')) {
      strategies.push({
        type: 'go_back',
        description: 'Use goBack to return to previous page (e.g., search results) and try a different link or approach',
        priority: 'high'
      });
    }
  }

  return strategies.sort((a, b) => {
    const priorityOrder = { high: 3, medium: 2, low: 1 };
    return priorityOrder[b.priority] - priorityOrder[a.priority];
  });
}

// Performance monitoring functions
function initializeSessionMetrics(sessionId) {
  performanceMetrics.sessionStats.set(sessionId, {
    startTime: Date.now(),
    endTime: null,
    totalActions: 0,
    successfulActions: 0,
    failedActions: 0,
    communicationFailures: 0,
    alternativeActionsUsed: 0,
    iterations: 0,
    stuckEvents: 0,
    domStabilityWaits: 0,
    averageActionTime: 0,
    actionTimes: []
  });
  
  performanceMetrics.globalStats.totalSessions++;
}

function trackActionPerformance(sessionId, action, result, startTime, alternativeUsed = false) {
  const sessionStats = performanceMetrics.sessionStats.get(sessionId);
  if (!sessionStats) return;
  
  const actionTime = Date.now() - startTime;
  sessionStats.actionTimes.push(actionTime);
  sessionStats.totalActions++;
  performanceMetrics.globalStats.totalActions++;
  
  if (result.success) {
    sessionStats.successfulActions++;
    performanceMetrics.globalStats.successfulActions++;
  } else {
    sessionStats.failedActions++;
    if (result.failureType === FAILURE_TYPES.COMMUNICATION) {
      sessionStats.communicationFailures++;
      performanceMetrics.globalStats.communicationFailures++;
    }
  }
  
  if (alternativeUsed) {
    sessionStats.alternativeActionsUsed++;
    performanceMetrics.globalStats.alternativeActionsUsed++;
  }
  
  // Update average action time
  sessionStats.averageActionTime = sessionStats.actionTimes.reduce((a, b) => a + b, 0) / sessionStats.actionTimes.length;
}

function finalizeSessionMetrics(sessionId, successful = false) {
  const sessionStats = performanceMetrics.sessionStats.get(sessionId);
  if (!sessionStats) return;
  
  sessionStats.endTime = Date.now();
  const sessionDuration = sessionStats.endTime - sessionStats.startTime;
  
  if (successful) {
    performanceMetrics.globalStats.successfulSessions++;
  }
  
  // Update global averages
  const allSessions = Array.from(performanceMetrics.sessionStats.values());
  const completedSessions = allSessions.filter(s => s.endTime !== null);
  
  if (completedSessions.length > 0) {
    const totalIterations = completedSessions.reduce((sum, s) => sum + s.iterations, 0);
    const totalDuration = completedSessions.reduce((sum, s) => sum + (s.endTime - s.startTime), 0);
    
    performanceMetrics.globalStats.averageIterationsPerSession = totalIterations / completedSessions.length;
    performanceMetrics.globalStats.averageTimePerSession = totalDuration / completedSessions.length;
  }
  
  automationLogger.logTiming(sessionId, 'SESSION', 'complete', sessionDuration, {
    iterations: sessionStats.iterations,
    actions: sessionStats.totalActions,
    successRate: sessionStats.totalActions > 0 ? (sessionStats.successfulActions / sessionStats.totalActions * 100).toFixed(1) + '%' : '0%',
    avgActionTime: sessionStats.averageActionTime.toFixed(0) + 'ms',
    communicationFailures: sessionStats.communicationFailures,
    alternativeActionsUsed: sessionStats.alternativeActionsUsed
  });
}

function accumulateSessionCost(sessionId, model, inputTokens, outputTokens) {
  const session = activeSessions.get(sessionId);
  if (!session) return;
  const analytics = initializeAnalytics();
  const cost = analytics.calculateCost(model, inputTokens, outputTokens);
  session.totalCost = (session.totalCost || 0) + cost;
  session.totalInputTokens = (session.totalInputTokens || 0) + (inputTokens || 0);
  session.totalOutputTokens = (session.totalOutputTokens || 0) + (outputTokens || 0);
}

function getPerformanceReport() {
  const global = performanceMetrics.globalStats;
  const actionSuccessRate = global.totalActions > 0 ? (global.successfulActions / global.totalActions * 100) : 0;
  const sessionSuccessRate = global.totalSessions > 0 ? (global.successfulSessions / global.totalSessions * 100) : 0;
  
  return {
    summary: {
      totalSessions: global.totalSessions,
      sessionSuccessRate: sessionSuccessRate.toFixed(1) + '%',
      totalActions: global.totalActions,
      actionSuccessRate: actionSuccessRate.toFixed(1) + '%',
      averageIterationsPerSession: global.averageIterationsPerSession.toFixed(1),
      averageTimePerSession: (global.averageTimePerSession / 1000).toFixed(1) + 's'
    },
    issues: {
      communicationFailures: global.communicationFailures,
      alternativeActionsNeeded: global.alternativeActionsUsed,
      communicationFailureRate: global.totalActions > 0 ? (global.communicationFailures / global.totalActions * 100).toFixed(1) + '%' : '0%'
    },
    recommendations: generatePerformanceRecommendations()
  };
}

function generatePerformanceRecommendations() {
  const global = performanceMetrics.globalStats;
  const recommendations = [];
  
  if (global.totalActions > 0) {
    const commFailureRate = global.communicationFailures / global.totalActions;
    if (commFailureRate > 0.3) {
      recommendations.push('High communication failure rate detected. Consider improving content script stability.');
    }
    
    const altActionRate = global.alternativeActionsUsed / global.totalActions;
    if (altActionRate > 0.2) {
      recommendations.push('High alternative action usage. Consider improving initial selector accuracy.');
    }
    
    if (global.averageIterationsPerSession > 20) {
      recommendations.push('High iteration count per session. Consider improving stuck detection and recovery.');
    }
  }
  
  if (recommendations.length === 0) {
    recommendations.push('Performance looks good! No issues detected.');
  }
  
  return recommendations;
}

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
    session.tabHistory.push({ tabId, reason, timestamp: Date.now() });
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

// Service Worker compatible analytics class
class BackgroundAnalytics {
  constructor() {
    this.usageData = [];
    this.currentModel = 'grok-3-fast';
    this.initialized = false;
    this.initPromise = this.initialize();
  }
  
  async initialize() {
    try {
      automationLogger.logInit('analytics', 'loading', {});
      await this.loadStoredData();
      this.initialized = true;
      automationLogger.logInit('analytics', 'ready', {});
    } catch (error) {
      automationLogger.logInit('analytics', 'failed', { error: error.message });
    }
  }
  
  async loadStoredData() {
    try {
      const result = await chrome.storage.local.get(['fsbUsageData', 'fsbCurrentModel']);
      if (result.fsbUsageData) {
        // Phase 271 (v0.9.69) reconciliation #1 + decision 7: mirror the
        // back-fill walk from extension/utils/analytics.js so the inline
        // BackgroundAnalytics class does not clobber MCP rows or strip
        // back-fillable AI-provider rows. The walk:
        //   1. AI-provider-shaped rows lacking source -> source='ai-provider'
        //   2. Already-sourced rows pass through normalizeUsageSource (which
        //      whitelists 'mcp' and 'ai-provider' as of Phase 271).
        //   3. After the walk, if ANY row was back-filled, persist once via
        //      saveData() so reload paths don't re-run the heuristic.
        let backfilledAny = false;
        this.usageData = result.fsbUsageData.map((entry) => {
          const next = { ...entry };
          const hasSourceString = typeof next.source === 'string' && next.source.length > 0;
          if (
            !hasSourceString &&
            typeof next.model === 'string' &&
            typeof next.inputTokens === 'number'
          ) {
            next.source = 'ai-provider';
            backfilledAny = true;
          } else {
            next.source = typeof normalizeUsageSource === 'function'
              ? normalizeUsageSource(next.source)
              : (next.source || 'automation');
          }
          return next;
        });
        automationLogger.debug('Loaded analytics data', { entries: this.usageData.length });
        if (backfilledAny) {
          // Single persist pass after the migration.
          await this.saveData();
        }
      }
      if (result.fsbCurrentModel) {
        this.currentModel = result.fsbCurrentModel;
      }
    } catch (error) {
      automationLogger.error('Failed to load analytics data', { error: error.message });
    }
  }
  
  async saveData() {
    try {
      automationLogger.debug('Saving analytics data', { entries: this.usageData.length, model: this.currentModel });

      await chrome.storage.local.set({
        fsbUsageData: this.usageData,
        fsbCurrentModel: this.currentModel
      });

      automationLogger.debug('Analytics data saved', { entries: this.usageData.length });

      // Verify save by reading back
      const verify = await chrome.storage.local.get(['fsbUsageData']);
      automationLogger.debug('Analytics save verified', { savedEntries: verify.fsbUsageData?.length });
    } catch (error) {
      automationLogger.error('Failed to save analytics data', { error: error.message });
      throw error; // Re-throw to be caught by caller
    }
  }
  
  calculateCost(model, inputTokens, outputTokens) {
    const pricing = {
      // New Grok 4.1 series (2026)
      'grok-4-1': { input: 3.00, output: 15.00 },
      'grok-4-1-fast': { input: 0.20, output: 0.50 },
      'grok-4-1-fast-non-reasoning': { input: 0.20, output: 0.50 },
      'grok-4': { input: 3.00, output: 15.00 },
      'grok-code-fast-1': { input: 0.20, output: 1.50 },
      'grok-3': { input: 3.00, output: 15.00 },
      'grok-3-mini': { input: 0.30, output: 0.50 },
      'grok-2-vision': { input: 2.00, output: 10.00 },
      // Legacy model IDs for backward compatibility
      'grok-3-fast': { input: 0.20, output: 0.50 },
      'grok-3-mini-beta': { input: 0.30, output: 0.50 },
      'grok-3-mini-fast-beta': { input: 0.20, output: 0.50 },
      'grok-4-fast': { input: 3.00, output: 15.00 },
      // Other providers
      'gpt-4o': { input: 2.50, output: 10.00 },
      'gpt-4o-mini': { input: 0.15, output: 0.60 }
    };

    const modelPricing = pricing[model] || pricing['grok-4-1-fast'];
    const inputCost = (inputTokens / 1000000) * modelPricing.input;
    const outputCost = (outputTokens / 1000000) * modelPricing.output;
    return inputCost + outputCost;
  }
  
  async trackUsage(model, inputTokens, outputTokens, success = true, source = 'automation', provider = '') {
    try {
      // Ensure initialization is complete
      if (!this.initialized) {
        await this.initPromise;
      }

      const entry = {
        timestamp: Date.now(),
        model: model,
        inputTokens: inputTokens || 0,
        outputTokens: outputTokens || 0,
        success: success,
        source: typeof normalizeUsageSource === 'function'
          ? normalizeUsageSource(source)
          : (source || 'automation'),
        cost: this.calculateCost(model, inputTokens, outputTokens, provider)
      };

      this.usageData.push(entry);
      this.currentModel = model;

      automationLogger.logAPI(null, 'analytics', 'track', { model, inputTokens, outputTokens, success, source, cost: entry.cost });

      // Clean old data (keep only last 30 days)
      const thirtyDaysAgo = Date.now() - (30 * 24 * 60 * 60 * 1000);
      this.usageData = this.usageData.filter(entry => entry.timestamp > thirtyDaysAgo);

      await this.saveData();

    } catch (error) {
      automationLogger.error('Failed to track usage', { error: error.message });
      throw error; // Re-throw to be caught by caller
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

/**
 * Validates if a result is meaningful based on task context
 * @param {string} result - The result to validate
 * @param {string} task - The original task
 * @returns {boolean} True if result is valid and meaningful
 */
function isValidResult(result, task) {
  // Handle null/undefined
  if (!result || result === null || result === undefined) {
    return false;
  }
  
  // Convert to string for analysis
  const resultStr = String(result).trim();
  
  // Empty results or placeholder text are invalid
  if (resultStr === '' || resultStr === 'null' || resultStr === 'undefined') {
    return false;
  }
  
  // Reject generic placeholder messages
  const genericMessages = [
    'task completed',
    'task completed successfully', 
    'completed successfully',
    'done',
    'finished',
    'success',
    'completed',
    'found it',
    'found the information',
    'extracted the data'
  ];
  
  const resultLower = resultStr.toLowerCase();
  if (genericMessages.some(msg => resultLower === msg || resultLower === msg + '.')) {
    return false;
  }
  
  // Accept any result that is reasonably detailed (shows AI provided context)
  // This is much more permissive than the old validation
  if (resultStr.length >= 15) {
    // Check if it contains meaningful content words (not just filler)
    const meaningfulWords = resultStr.match(/\b\w{3,}\b/g) || [];
    return meaningfulWords.length >= 3; // At least 3 meaningful words
  }
  
  // For shorter results, be more flexible - accept if it has specific data patterns
  // Numbers, currency, percentages, URLs, etc.
  const hasSpecificData = /(\d+\.?\d*|\$|%|https?:\/\/|@|#|\w+\.\w+)/.test(resultStr);
  if (hasSpecificData && resultStr.length >= 5) {
    return true;
  }
  
  // Accept if it looks like extracted data (has quotes, colons, specific formats)
  const hasDataFormat = /(["'].*["']|:\s*\w+|\w+:\s*\w+|\d+\s*(USD|EUR|BTC|°F|°C|%))/.test(resultStr);
  if (hasDataFormat) {
    return true;
  }
  
  // Default: accept anything with reasonable length and multiple words
  const wordCount = (resultStr.match(/\b\w+\b/g) || []).length;
  return wordCount >= 2 && resultStr.length >= 8;
}

/**
 * Creates a unique signature for an action based on tool and key parameters
 * @param {Object} action - The action object
 * @returns {string} A unique signature for the action
 */
function createActionSignature(action) {
  // Create a signature that uniquely identifies this action
  const tool = action.tool || '';
  const params = action.params || {};
  
  // For most actions, the selector is the key differentiator
  if (params.selector) {
    return `${tool}:${params.selector}`;
  }
  
  // For navigation actions, use the URL
  if (params.url) {
    return `${tool}:${params.url}`;
  }
  
  // For type actions, include the text (truncated)
  if (tool === 'type' && params.text) {
    const textPreview = params.text.substring(0, 20);
    return `${tool}:${params.selector || 'unknown'}:${textPreview}`;
  }
  
  // For other actions, create a simple hash of params
  const paramsStr = JSON.stringify(params);
  return `${tool}:${simpleHash(paramsStr)}`;
}

/**
 * Simple hash function for creating signatures
 * @param {string} str - String to hash
 * @returns {number} Hash value
 */
function simpleHash(str) {
  let hash = 0;
  for (let i = 0; i < str.length; i++) {
    const char = str.charCodeAt(i);
    hash = ((hash << 5) - hash) + char;
    hash = hash & hash; // Convert to 32bit integer
  }
  return Math.abs(hash);
}

/**
 * CMP-03: Classify a task string into one of the supported task types.
 * Simplified port of ai-integration.js detectTaskType() for background.js use
 * (no site guide dependency). Used by completion validators and progress tracking.
 * @param {string} taskString - The user's task description
 * @returns {string} One of: 'multitab', 'gaming', 'email', 'messaging', 'form', 'shopping', 'career', 'search', 'extraction', 'navigation', 'general'
 */
function classifyTask(taskString) {
  if (!taskString) return 'general';
  const t = taskString.toLowerCase();

  // Multitab / cross-site workflows -- MUST check before messaging/search/extraction
  // to avoid partial keyword matches (e.g. "post" matching messaging, "check" matching extraction)
  const outputDestinations = ['google doc', 'google sheet', 'google drive', 'google slide', 'notion', 'spreadsheet', 'my doc', 'my sheet'];
  const gatherActions = ['find', 'search', 'research', 'get', 'look up', 'check', 'go to', 'visit', 'summarize', 'compile'];
  const hasOutputDest = outputDestinations.some(kw => t.includes(kw));
  const hasGatherAction = gatherActions.some(kw => t.includes(kw));
  if (hasOutputDest && hasGatherAction) return 'multitab';
  // Sequential cross-site tasks (e.g. "go to X then Y")
  const sequentialSeparators = [' and then ', ', then ', ' then ', ' after that ', ' afterwards '];
  const hasSequentialSep = sequentialSeparators.some(sep => t.includes(sep));
  if (hasSequentialSep) {
    const domainKeywords = [
      'gmail', 'email', 'mail', 'outlook', 'amazon', 'ebay', 'etsy',
      'youtube', 'twitter', 'facebook', 'instagram', 'linkedin', 'reddit',
      'github', 'stackoverflow', 'google docs', 'google sheets', 'google drive',
      'netflix', 'spotify', 'twitch', 'discord', 'slack', 'whatsapp',
      'notion', 'dropbox', 'wikipedia'
    ];
    const matched = domainKeywords.filter(kw => t.includes(kw));
    if (matched.length >= 2) return 'multitab';
  }
  // Explicit tab keywords
  if (/new tab|open tab|switch tab|multiple tab|other tab|different tab|compare|both sites|cross-reference/.test(t)) return 'multitab';
  // Gaming
  if (/play|game|start game|asteroids|snake|pong|tetris/.test(t) && !/play.*video|play.*music|play.*song|playlist/.test(t)) return 'gaming';
  // Email -- check before messaging to avoid 'send' matching messaging
  if (/email|mail|gmail|outlook|compose|inbox|draft/.test(t)) return 'email';
  // Messaging -- 'send', 'reply', 'post', 'comment' etc. (after email ruled out)
  if (/message|send|text|chat|reply|comment|dm\b|post/.test(t)) return 'messaging';
  // Form
  if (/fill|form|submit|register|sign.?up|apply/.test(t)) return 'form';
  // Shopping
  if (/buy|purchase|order|add.?to.?cart|checkout|shop/.test(t)) return 'shopping';
  // Career -- check before search since "find jobs" would otherwise match search
  if (/career|job|jobs|position|opening|hiring|employment/.test(t)) return 'career';
  // Search
  if (/search|find|look.?for|what.?is|how.?to/.test(t)) return 'search';
  // Extraction
  if (/get|extract|price|read|check|scrape/.test(t)) return 'extraction';
  // Navigation
  if (/go.?to|navigate|open|visit/.test(t)) return 'navigation';
  // Fallback
  return 'general';
}

// CMP-03: Irrevocable verb pattern -- matches verbs whose side effects cannot be undone
const IRREVOCABLE_VERB_PATTERN = /send|submit|purchase|order|delete|publish|post/i;

/**
 * CMP-03: Record a critical (irrevocable) action in the session registry.
 * Called after action execution when the action is a click on an element whose
 * text or selector matches the irrevocable verb pattern.
 * @param {Object} session - The automation session
 * @param {Object} action - The action object { tool, params }
 * @param {Object} result - The slim action result
 */
function recordCriticalAction(session, action, result) {
  // Initialize registry if absent
  if (!session.criticalActionRegistry) {
    session.criticalActionRegistry = {
      actions: [],    // { tool, selector, elementText, iteration, verified, timestamp }
      cooldowns: {}   // { signature: { blockedUntilIteration, reason } }
    };
  }
  const registry = session.criticalActionRegistry;

  const elementText = result?.elementText || result?.clicked || '';
  const selector = action.params?.selector || '';

  // Push to actions array (cap at 20, drop oldest per Pitfall 6)
  registry.actions.push({
    tool: action.tool,
    selector: selector.substring(0, 80),
    elementText: elementText.substring(0, 50),
    iteration: session.iterationCount,
    verified: false,
    timestamp: Date.now()
  });
  if (registry.actions.length > 20) {
    registry.actions.shift();
  }

  // Set 3-iteration cooldown on the action signature
  const signature = createActionSignature(action);
  registry.cooldowns[signature] = {
    blockedUntilIteration: session.iterationCount + 3,
    reason: `Irrevocable action "${elementText.substring(0, 30)}" needs cooldown`
  };

  automationLogger.info('Critical action recorded', {
    sessionId: session.id,
    tool: action.tool,
    elementText: elementText.substring(0, 30),
    cooldownUntil: session.iterationCount + 3
  });
}

/**
 * CMP-03: Check if an action is currently on cooldown (blocked from re-execution).
 * @param {Object} session - The automation session
 * @param {Object} action - The action to check
 * @returns {boolean} True if the action is blocked (still cooling down)
 */
function isCooledDown(session, action) {
  if (!session.criticalActionRegistry?.cooldowns) return false;
  const signature = createActionSignature(action);
  const cooldown = session.criticalActionRegistry.cooldowns[signature];
  if (!cooldown) return false;
  return session.iterationCount < cooldown.blockedUntilIteration;
}

/**
 * CMP-03: Get a compact summary of critical actions for prompt injection.
 * @param {Object} session - The automation session
 * @returns {Array} Array of { description, verified, cooldownRemaining }
 */
function getCriticalActionSummary(session) {
  if (!session.criticalActionRegistry?.actions?.length) return [];
  const summary = [];
  let charCount = 0;
  // Iterate most recent first, stop at 300 chars
  const actions = session.criticalActionRegistry.actions.slice().reverse();
  for (const entry of actions) {
    const cooldownEntry = session.criticalActionRegistry.cooldowns[
      `${entry.tool}:${entry.selector}`
    ];
    const cooldownRemaining = cooldownEntry
      ? Math.max(0, cooldownEntry.blockedUntilIteration - session.iterationCount)
      : 0;
    const desc = `${entry.tool} "${entry.elementText}" @iter${entry.iteration}`;
    if (charCount + desc.length > 300) break;
    summary.push({
      description: desc,
      verified: entry.verified,
      cooldownRemaining
    });
    charCount += desc.length;
  }
  return summary;
}

// ============================================================================
// CMP-01 + CMP-02: Multi-signal completion validation
// Replaces ad-hoc completion checks with structured task-type validators
// and weighted multi-signal scoring.
// ============================================================================

/**
 * CMP-02: Detect URL patterns that indicate task completion.
 * @param {string} url - The current page URL
 * @param {Object} session - The automation session
 * @returns {string|null} Matched pattern description, or null
 */
function detectUrlCompletionPattern(url, session) {
  if (!url) return null;
  // Check for success URL patterns
  const successPattern = /\/(?:confirm|success|thank|receipt|done|complete|order-placed|submitted)/i;
  const match = url.match(successPattern);
  if (match) return 'success-url: ' + match[0];
  // For navigation tasks: URL differs from start
  if (session.startUrl && url !== session.startUrl) {
    const startHost = new URL(session.startUrl).hostname;
    const currentHost = new URL(url).hostname;
    if (startHost !== currentHost) return 'navigated-away: ' + currentHost;
  }
  return null;
}

/**
 * CMP-01: Check if action history shows task-appropriate completion.
 * @param {Object} session - The automation session
 * @param {string} taskType - Classified task type
 * @returns {boolean}
 */
function checkActionChainComplete(session, taskType) {
  const history = session.actionHistory || [];
  if (history.length === 0) return false;
  const recent = history.slice(-15);
  switch (taskType) {
    case 'messaging':
    case 'email': {
      // Has a successful click on a send/submit-like element
      return recent.some(a =>
        a.tool === 'click' && a.result?.success &&
        /send|submit|post|reply/i.test(a.result?.elementText || a.result?.clicked || a.params?.selector || '')
      );
    }
    case 'form':
    case 'shopping': {
      // Type actions followed by a submit click
      const hasType = recent.some(a => a.tool === 'type' && a.result?.success);
      const hasSubmit = recent.some(a =>
        a.tool === 'click' && a.result?.success &&
        /submit|confirm|place.?order|checkout|register|sign.?up|apply|continue/i.test(
          a.result?.elementText || a.result?.clicked || a.params?.selector || ''
        )
      );
      return hasType && hasSubmit;
    }
    case 'navigation': {
      return session.startUrl && session.lastUrl !== session.startUrl;
    }
    case 'search': {
      const hasSearch = recent.some(a =>
        (a.tool === 'type' || a.tool === 'searchGoogle') && a.result?.success
      );
      const hasNavOrResult = recent.some(a =>
        (a.tool === 'clickSearchResult' || a.tool === 'click' || a.tool === 'getText') && a.result?.success
      );
      return hasSearch && hasNavOrResult;
    }
    case 'extraction': {
      return recent.some(a =>
        a.tool === 'getText' && a.result?.success && a.result?.value && a.result.value.trim().length > 0
      );
    }
    case 'multitab': {
      // Cross-site workflows: navigated to 2+ distinct domains AND performed data actions (getText/type)
      const urlEntries = (session.urlHistory || []).map(e => e.url || e);
      if (session.lastUrl) urlEntries.push(session.lastUrl);
      const uniqueHosts = new Set();
      for (const u of urlEntries) {
        try { uniqueHosts.add(new URL(u).hostname); } catch (_) { /* skip invalid */ }
      }
      const hasDataAction = recent.some(a =>
        (a.tool === 'getText' || a.tool === 'type') && a.result?.success
      );
      return uniqueHosts.size >= 2 && hasDataAction;
    }
    default:
      return false;
  }
}

/**
 * CMP-02: Summarize the last 5 actions as compact evidence string.
 * @param {Object} session - The automation session
 * @returns {string}
 */
function summarizeRecentActions(session) {
  const recent = (session.actionHistory || []).slice(-5);
  return recent.map(a => {
    const status = a.result?.success ? 'ok' : 'fail';
    const target = (a.result?.elementText || a.params?.selector || '').substring(0, 25);
    return `${a.tool}(${target}):${status}`;
  }).join(', ');
}

/**
 * CMP-02: Collect completion signals from all sources.
 * @param {Object} session - The automation session
 * @param {Object} aiResponse - The AI response with taskComplete and result
 * @param {Object} context - The iteration context (includes completionSignals from DOM)
 * @returns {Object} Signal bundle for scoring
 */
function gatherCompletionSignals(session, aiResponse, context) {
  const taskType = classifyTask(session.task);
  return {
    // URL signal (0.3 weight)
    urlMatch: detectUrlCompletionPattern(context.currentUrl, session),
    // DOM signal (0.25 weight) -- from content script completionSignals (Plan 02)
    domSuccess: context.completionSignals?.successMessages?.length > 0
      ? context.completionSignals.successMessages[0].text : null,
    confirmationPage: context.completionSignals?.confirmationPage || false,
    formReset: context.completionSignals?.formReset || false,
    toast: context.completionSignals?.toastNotification?.text || null,
    // AI self-report (0.2 weight, boosted when actions empty)
    aiComplete: aiResponse.taskComplete === true,
    aiResult: aiResponse.result || '',
    aiActionsEmpty: aiResponse.taskComplete === true && (!aiResponse.actions || aiResponse.actions.length === 0),
    // Action chain (0.15 weight)
    actionChainComplete: checkActionChainComplete(session, taskType),
    actionChainEvidence: summarizeRecentActions(session),
    criticalActionsVerified: (session.criticalActionRegistry?.actions || [])
      .filter(a => a.verified).length,
    // Page stability (0.1 weight) -- use changeSignals if available
    pageStable: !context.changeSignals?.changed || false
  };
}

/**
 * CMP-02: Compute weighted completion score from gathered signals.
 * @param {Object} signals - Signal bundle from gatherCompletionSignals
 * @param {string} taskType - Classified task type
 * @returns {{ score: number, evidence: string[], threshold: number }}
 */
function computeCompletionScore(signals, taskType) {
  const weights = {
    urlSignal: 0.3,
    domSignal: 0.25,
    aiReport: 0.2,
    actionChain: 0.15,
    pageStability: 0.1
  };
  let score = 0;
  const evidence = [];

  // URL signal
  if (signals.urlMatch) {
    score += weights.urlSignal;
    evidence.push('URL: ' + signals.urlMatch);
  }
  // DOM signal (any of: success message, confirmation page, toast, form reset with action chain)
  if (signals.domSuccess || signals.confirmationPage || signals.toast) {
    score += weights.domSignal;
    evidence.push('DOM: ' + (signals.domSuccess || signals.toast || 'confirmation page'));
  } else if (signals.formReset && signals.actionChainComplete) {
    // Form reset alone is weak (Pitfall: empty forms on load); combine with action chain
    score += weights.domSignal * 0.5;
    evidence.push('DOM: form reset + action chain');
  }
  // AI self-report
  if (signals.aiComplete && signals.aiResult.length >= 10) {
    score += weights.aiReport;
    evidence.push('AI: task complete');
    // Boost: AI says complete AND submitted zero actions -- strongest completion indicator.
    // The AI has nothing left to do. This warrants extra weight (+0.15).
    if (signals.aiActionsEmpty) {
      score += 0.15;
      evidence.push('AI: no remaining actions');
    }
  }
  // Action chain
  if (signals.actionChainComplete) {
    score += weights.actionChain;
    evidence.push('Actions: chain complete');
  }
  // Page stability
  if (signals.pageStable) {
    score += weights.pageStability;
    evidence.push('Page: stable');
  }

  return { score, evidence, threshold: 0.5 };
}

// --- Task-type-specific validators (CMP-01) ---
// Each returns { approved: boolean, score: number, evidence: string[], taskType: string }

function messagingValidator(session, aiResponse, context, signals, scoreResult) {
  let { score, evidence } = scoreResult;
  // Bonus: compose window closed or send button was clicked and verified
  const sendClicked = (session.criticalActionRegistry?.actions || []).some(a =>
    /send|submit|post|reply/i.test(a.elementText) && a.verified
  );
  if (sendClicked) {
    score = Math.min(1, score + 0.1);
    evidence.push('Messaging: send action verified');
  }
  return { approved: score >= 0.5, score, evidence, taskType: 'messaging' };
}

function formValidator(session, aiResponse, context, signals, scoreResult) {
  let { score, evidence } = scoreResult;
  // Bonus: URL changed after form submission
  if (signals.urlMatch && signals.actionChainComplete) {
    score = Math.min(1, score + 0.1);
    evidence.push('Form: URL changed + submit chain');
  }
  return { approved: score >= 0.5, score, evidence, taskType: 'form' };
}

function navigationValidator(session, aiResponse, context, signals, scoreResult) {
  let { score, evidence } = scoreResult;
  // URL change to expected target is a strong signal for navigation
  if (signals.urlMatch) {
    score = Math.min(1, score + 0.1);
    evidence.push('Navigation: URL matches target');
  }
  return { approved: score >= 0.5, score, evidence, taskType: 'navigation' };
}

function searchValidator(session, aiResponse, context, signals, scoreResult) {
  let { score, evidence } = scoreResult;
  // Search tasks have a low bar -- search + results page loaded
  if (signals.actionChainComplete) {
    score = Math.min(1, score + 0.05);
    evidence.push('Search: results obtained');
  }
  return { approved: score >= 0.5, score, evidence, taskType: 'search' };
}

function careerValidator(session, aiResponse, context, signals, scoreResult) {
  let { score, evidence } = scoreResult;
  const currentUrl = context.currentUrl || '';
  const resultText = (aiResponse.result || '');
  const resultLower = resultText.toLowerCase();

  // Bonus: AI is on a career site URL (not Google, not Sheets)
  const careerUrlPatterns = [
    /careers?\./i,
    /jobs?\./i,
    /\/careers/i,
    /\/jobs/i,
    /workday\.com/i,
    /greenhouse\.io/i,
    /lever\.co/i,
    /icims\.com/i,
    /taleo/i,
    /indeed\.com/i,
    /glassdoor\.com/i,
    /builtin\.com/i
  ];
  const isOnCareerSite = careerUrlPatterns.some(p => p.test(currentUrl));
  if (isOnCareerSite) {
    score = Math.min(1, score + 0.1);
    evidence.push('Career: on career site URL');
  }

  // Bonus: getText actions indicate job data extraction
  const actionHistory = session.actionHistory || [];
  const getTextCount = actionHistory.filter(a => a.tool === 'getText').length;
  const getAttrCount = actionHistory.filter(a => a.tool === 'getAttribute').length;
  if (getTextCount >= 2) {
    score = Math.min(1, score + 0.1);
    evidence.push('Career: getText extraction actions (' + getTextCount + ')');
  }
  if (getAttrCount >= 1) {
    score = Math.min(1, score + 0.05);
    evidence.push('Career: getAttribute actions for links (' + getAttrCount + ')');
  }

  // Bonus: AI result contains structured job data
  const hasJobsFound = /jobs?\s*found|found\s*\d+\s*jobs?/i.test(resultText);
  const hasApplyLink = /https?:\/\//i.test(resultText);
  const hasJobTitle = resultText.split('\n').filter(line =>
    /engineer|manager|analyst|developer|designer|intern|director|specialist|associate|coordinator/i.test(line)
  ).length >= 1;
  const hasErrorReport = /NO RESULTS|AUTH REQUIRED|PAGE ERROR|NO GUIDE|no.*results|requires.*login|auth.*wall/i.test(resultText);

  if (hasJobsFound || (hasJobTitle && hasApplyLink)) {
    score = Math.min(1, score + 0.15);
    evidence.push('Career: structured job data in result');
  }
  if (hasErrorReport) {
    // Error reports are valid completions (SEARCH-05)
    score = Math.min(1, score + 0.15);
    evidence.push('Career: explicit error report (valid completion)');
  }

  // Bonus: navigation + search + extraction pattern (click + type + getText)
  const clickCount = actionHistory.filter(a => a.tool === 'click').length;
  const typeCount = actionHistory.filter(a => a.tool === 'type').length;
  if (clickCount >= 2 && typeCount >= 1 && getTextCount >= 2) {
    score = Math.min(1, score + 0.1);
    evidence.push('Career: navigate+search+extract action pattern');
  }

  return { approved: score >= 0.5, score, evidence, taskType: 'career' };
}

function extractionValidator(session, aiResponse, context, signals, scoreResult) {
  let { score, evidence } = scoreResult;
  // Very permissive -- getText returned content
  if (signals.actionChainComplete && signals.aiResult.length >= 10) {
    score = Math.min(1, score + 0.1);
    evidence.push('Extraction: data extracted');
  }
  return { approved: score >= 0.5, score, evidence, taskType: 'extraction' };
}

function multitabValidator(session, aiResponse, context, signals, scoreResult) {
  let { score, evidence } = scoreResult;
  // Cross-site workflows often lack URL/DOM success signals (e.g. typing in Google Docs).
  // Bonus: visited 2+ distinct hosts AND performed data actions (getText + type)
  const urlEntries = (session.urlHistory || []).map(e => e.url || e);
  if (session.lastUrl) urlEntries.push(session.lastUrl);
  const uniqueHosts = new Set();
  for (const u of urlEntries) {
    try { uniqueHosts.add(new URL(u).hostname); } catch (_) { /* skip */ }
  }
  const history = session.actionHistory || [];
  const hasGetText = history.some(a => a.tool === 'getText' && a.result?.success);
  const hasType = history.some(a => a.tool === 'type' && a.result?.success);
  if (uniqueHosts.size >= 2 && (hasGetText || hasType)) {
    score = Math.min(1, score + 0.15);
    evidence.push('Multitab: cross-site data workflow (' + uniqueHosts.size + ' hosts)');
  }
  if (hasGetText && hasType) {
    score = Math.min(1, score + 0.1);
    evidence.push('Multitab: extract+write pattern');
  }
  return { approved: score >= 0.5, score, evidence, taskType: 'multitab' };
}

function generalValidator(session, aiResponse, context, signals, scoreResult) {
  // Score-only decision, no bonuses
  return { approved: scoreResult.score >= 0.5, score: scoreResult.score, evidence: scoreResult.evidence, taskType: 'general' };
}

/**
 * CMP-01: Main completion validation dispatcher.
 * Replaces the ad-hoc isMessagingTask / critical-failures block.
 * @param {Object} session - The automation session
 * @param {Object} aiResponse - The AI response
 * @param {Object} context - The iteration context
 * @returns {{ approved: boolean, score: number, evidence: string[], taskType: string }}
 */
function validateCompletion(session, aiResponse, context) {
  // Require non-empty result from AI (keep existing check: length >= 10)
  if (!aiResponse.result || aiResponse.result.trim().length < 10) {
    return { approved: false, score: 0, evidence: ['AI result too short or missing'], taskType: 'unknown' };
  }

  const taskType = classifyTask(session.task);
  const signals = gatherCompletionSignals(session, aiResponse, context);
  const scoreResult = computeCompletionScore(signals, taskType);

  // Dispatch to task-type-specific validator
  const validators = {
    messaging: messagingValidator,
    email: messagingValidator,
    form: formValidator,
    shopping: formValidator,
    navigation: navigationValidator,
    search: searchValidator,
    career: careerValidator,
    extraction: extractionValidator,
    multitab: multitabValidator,
    gaming: generalValidator,
    general: generalValidator
  };
  const validator = validators[taskType] || generalValidator;
  const result = validator(session, aiResponse, context, signals, scoreResult);

  automationLogger.debug('Completion signals gathered', {
    sessionId: session.id,
    taskType,
    signals: {
      urlMatch: signals.urlMatch,
      domSuccess: !!signals.domSuccess,
      confirmationPage: signals.confirmationPage,
      toast: !!signals.toast,
      formReset: signals.formReset,
      aiComplete: signals.aiComplete,
      actionChainComplete: signals.actionChainComplete,
      pageStable: signals.pageStable
    },
    score: result.score,
    approved: result.approved
  });

  return result;
}

/**
 * Detects if specific actions have failed repeatedly
 * @param {Object} session - The automation session
 * @returns {Array} Array of actions that need alternative strategies
 */
function detectRepeatedActionFailures(session) {
  const repeatedFailures = [];
  
  // Check each failed action
  for (const [signature, details] of Object.entries(session.failedActionDetails)) {
    // If an action has failed 2 or more times, it needs an alternative strategy
    if (details.count >= 2) {
      repeatedFailures.push({
        signature,
        tool: details.tool,
        params: details.params,
        failureCount: details.count,
        lastError: details.errors[details.errors.length - 1]?.error || 'Unknown error',
        allErrors: details.errors.map(e => e.error),
        timeSinceFirstFailure: Date.now() - details.firstFailure
      });
    }
  }
  
  return repeatedFailures;
}

/**
 * Detects if the same valid result has been extracted multiple times
 * @param {Object} session - The automation session
 * @returns {string|null} The repeated result if found, null otherwise
 */
function detectRepeatedSuccess(session) {
  // Look at recent getText actions
  const recentTextActions = session.actionHistory
    .filter(action => action.tool === 'getText' && action.result?.success && action.result?.value)
    .slice(-10); // Last 10 successful getText actions
  
  if (recentTextActions.length < 3) {
    return null; // Not enough data
  }
  
  // Count occurrences of each result
  const resultCounts = {};
  recentTextActions.forEach(action => {
    const value = String(action.result.value).trim();
    if (value && value !== 'null' && value !== 'undefined') {
      resultCounts[value] = (resultCounts[value] || 0) + 1;
    }
  });
  
  // Find results that appear at least 3 times
  for (const [result, count] of Object.entries(resultCounts)) {
    if (count >= 3 && isValidResult(result, session.task)) {
      automationLogger.debug('Found repeated valid result', { result: result.substring(0, 100), count });
      return result;
    }
  }
  
  // Also check for similar results (e.g., same number with different formatting)
  const numericResults = recentTextActions
    .map(action => {
      const value = String(action.result.value).trim();
      const numMatch = value.match(/(\d+\.?\d*)/);
      return numMatch ? parseFloat(numMatch[1]) : null;
    })
    .filter(num => num !== null);

  if (numericResults.length >= 3) {
    // Check if the same number appears multiple times
    const numCounts = {};
    numericResults.forEach(num => {
      numCounts[num] = (numCounts[num] || 0) + 1;
    });

    for (const [num, count] of Object.entries(numCounts)) {
      if (count >= 3) {
        automationLogger.debug('Found repeated numeric result', { num, count });
        return String(num);
      }
    }
  }

  return null;
}

function fsbTakeTabControlHasExactRequest(request) {
  if (!request || typeof request !== 'object' || Array.isArray(request)) return false;
  const actual = Object.keys(request).sort();
  const expected = ['action', 'expectedOwnerAgentId', 'tabId', 'windowId'].sort();
  return actual.length === expected.length
    && actual.every((key, index) => key === expected[index]);
}

function fsbTakeTabControlSenderTrusted(sender) {
  if (!sender || sender.id !== chrome.runtime.id) return false;
  const expectedUrl = chrome.runtime.getURL('ui/sidepanel.html');
  return sender.url === expectedUrl;
}

async function fsbTakeTabControlContextMatches(request) {
  try {
    const tab = await chrome.tabs.get(request.tabId);
    return !!(tab
      && tab.id === request.tabId
      && tab.windowId === request.windowId
      && tab.active === true);
  } catch (_error) {
    return false;
  }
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
        { id: chrome.runtime.id, url: chrome.runtime.getURL('ui/sidepanel.html') },
        resolve
      );
    });
    if (!response || (response.success !== true && response.alreadyEnded !== true)) return false;
  }
  return true;
}

async function handleTakeTabControl(request, sender) {
  if (!fsbTakeTabControlHasExactRequest(request)
      || !fsbTakeTabControlSenderTrusted(sender)
      || !Number.isSafeInteger(request.tabId)
      || !Number.isSafeInteger(request.windowId)
      || typeof request.expectedOwnerAgentId !== 'string'
      || request.expectedOwnerAgentId.length === 0) {
    return { success: false, code: 'stale_context', released: false };
  }
  const registry = globalThis.fsbAgentRegistryInstance;
  if (!registry
      || typeof registry.getOwner !== 'function'
      || typeof registry.releaseTab !== 'function') {
    return { success: false, code: 'registry_unavailable', released: false };
  }
  if (!await fsbTakeTabControlContextMatches(request)
      || registry.getOwner(request.tabId) !== request.expectedOwnerAgentId) {
    return { success: false, code: 'stale_context', released: false };
  }

  try {
    const mappings = typeof registry.listDelegationMappings === 'function'
      ? registry.listDelegationMappings()
      : [];
    if (mappings.some((row) => row && row.agentId === request.expectedOwnerAgentId)) {
      return { success: false, code: 'protected_delegation', released: false };
    }
  } catch (_error) {
    return { success: false, code: 'registry_unavailable', released: false };
  }

  const stopped = await fsbStopLocalAutomationForTakeControl(
    request.tabId,
    request.expectedOwnerAgentId
  );
  if (!stopped || !await fsbTakeTabControlContextMatches(request)) {
    return { success: false, code: 'stale_context', released: false };
  }

  const currentOwner = registry.getOwner(request.tabId);
  if (!currentOwner) return { success: true, code: 'released', released: true };
  if (currentOwner !== request.expectedOwnerAgentId) {
    return { success: false, code: 'stale_context', released: false };
  }
  const released = await registry.releaseTab(request.tabId);
  if (released === true || registry.getOwner(request.tabId) === null) {
    return { success: true, code: 'released', released: true };
  }
  return { success: false, code: 'protected_delegation', released: false };
}

// Listen for messages from popup and content scripts. Named (rather than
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
    'callAI', 'testAPI', 'lattice-test-connection', 'getGrokBuildAuthStatus', 'beginGrokBuildAuth',
    'logoutGrokBuildAuth', 'testAgentProviderConnection'
  ].includes(request.action)) {
    sendResponse(globalThis.FsbPlatform.aiUnavailable());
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

    case 'fsbAuditLogClearAndExport': {
      // Race-safe clear-and-export delegated from a page realm (control
      // panel / sidepanel). Running the read/set here serializes it against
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
      // Phase 240 D-02: legacy surfaces (popup, sidepanel, autopilot)
      // synthesize a constant agentId via Plan 01's getOrRegisterLegacyAgent
      // carve-out. Each surface calls this once at boot; the registry mints
      // the agent if missing or returns the existing record. The runtime
      // action accepts only 3 hardcoded surfaces -- the registry's ALLOWED
      // map enforces the carve-out boundary (T-240-04 mitigation).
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

    case 'takeTabControl':
      handleTakeTabControl(request, sender).then(sendResponse, () => {
        sendResponse({ success: false, code: 'registry_unavailable', released: false });
      });
      return true;

    case 'stopAutomation':
      handleStopAutomation(request, sender, sendResponse);
      return true; // Will respond asynchronously
      
    case 'getPerformanceReport':
      const report = getPerformanceReport();
      sendResponse({ success: true, report });
      break;
      
    case 'callAI':
      handleAICall(request, sender, sendResponse);
      return true; // Will respond asynchronously
      
    case 'getStatus': {
      // QT-wnz Codex-2 -- tab-scoped status lookup.
      // Pre-wnz: returned sessionIds[0] globally; a fresh sidepanel document
      // on Tab B would adopt sess_A if sess_A was activeSessions.keys()[0],
      // poisoning Tab B's currentSessionId. See CODEX-RESPONSE.md L10042.
      var _allSessionIds = Array.from(activeSessions.keys());
      var _scopedSessionIds = _allSessionIds;
      var _scopedFirst = null;
      if (typeof request.activeTabId === 'number') {
        _scopedSessionIds = _allSessionIds.filter(function (sid) {
          var s = activeSessions.get(sid);
          return s && s.tabId === request.activeTabId;
        });
        _scopedFirst = _scopedSessionIds.length > 0 ? activeSessions.get(_scopedSessionIds[0]) : null;
      } else {
        // Backward-compat: legacy callers (popup.js) may omit activeTabId.
        // Preserve global sessionIds[0] behavior + warn so we can find them.
        console.warn('[FSB] getStatus called without activeTabId -- legacy global-scope fallback. See .planning/quick/260608-wnz-codex-strategy-b-5-item-architectural-fi/');
        _scopedFirst = _allSessionIds.length > 0 ? activeSessions.get(_allSessionIds[0]) : null;
      }
      sendResponse({
        status: 'ready',
        activeSessions: _scopedSessionIds.length,
        sessionIds: _scopedSessionIds,
        currentSessionId: _scopedSessionIds[0] || null,
        currentTask: _scopedFirst?.task || null,
        currentStartTime: _scopedFirst?.startTime || null,
        currentIterationCount: _scopedFirst?.iterationCount || 0,
        currentMaxIterations: _scopedFirst?.maxIterations || 100,
        currentActionCount: _scopedFirst?.actionHistory?.length || 0
      });
      break;
    }

    case 'checkSessionAlive': {
      const sessionId = request.sessionId;
      const session = activeSessions.get(sessionId);
      const alive = !!(session && ['running', 'replaying', 'replay_paused'].includes(session.status));
      sendResponse({ alive: alive, status: session?.status || null });
      break;
    }

    case 'testAPI':
      handleTestAPI(request, sender, sendResponse);
      return true; // Will respond asynchronously
      
    case 'TRACK_USAGE':
      return handleTrackUsage(request, sender, sendResponse);
      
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

    case 'getDOMSnapshots':
      // Get full DOM snapshots for a session
      (async () => {
        try {
          const snapshots = await automationLogger.getDOMSnapshots(request.sessionId);
          sendResponse({ snapshots });
        } catch (error) {
          sendResponse({ snapshots: [], error: error.message });
        }
      })();
      return true; // Will respond asynchronously

    case 'exportDOMSnapshots':
      // Export DOM snapshots in scrape-compatible format
      (async () => {
        try {
          const snapshots = await automationLogger.getDOMSnapshots(request.sessionId);
          const exported = automationLogger.exportDOMSnapshots(request.sessionId, snapshots);
          sendResponse({ exported });
        } catch (error) {
          sendResponse({ exported: null, error: error.message });
        }
      })();
      return true; // Will respond asynchronously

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

    case 'lattice-test-connection': {
      // UAT-08 prep: SW-bounce for options.js Test Connection.
      // executeViaBridge is SW-only (lattice-provider-bridge.js global);
      // control_panel.html does not script-load that file.
      if (typeof executeViaBridge !== 'function') {
        sendResponse({ ok: false, error: 'executeViaBridge unavailable in SW global' });
        return true;
      }
      (async function () {
        const provider = String(request.provider || '');
        const model = String(request.config && request.config.model || '').trim();
        const timeoutMs = provider === 'lmstudio' ? 180000 : 60000;
        const startedAt = Date.now();
        try {
          if (provider === 'lmstudio' && !model) {
            throw new Error('LM Studio model is required before testing the connection.');
          }
          if (typeof automationLogger !== 'undefined') {
            automationLogger.debug('Provider connection test starting', {
              phase: 'test-connection',
              provider: provider,
              model: model,
              toolCount: 0,
              timeoutMs: timeoutMs,
              elapsedMs: 0
            });
          }
          await executeViaBridge(
            provider,
            request.config,
            { __testConnection: true },
            { mode: 'test-connection', timeoutMs: timeoutMs }
          );
          if (typeof automationLogger !== 'undefined') {
            automationLogger.debug('Provider connection test completed', {
              phase: 'test-connection',
              provider: provider,
              model: model,
              toolCount: 0,
              timeoutMs: timeoutMs,
              elapsedMs: Date.now() - startedAt
            });
          }
          sendResponse({ ok: true });
        } catch (err) {
          if (typeof automationLogger !== 'undefined') {
            automationLogger.error('Provider connection test failed', {
              phase: 'test-connection',
              provider: provider,
              model: model,
              toolCount: 0,
              timeoutMs: timeoutMs,
              elapsedMs: Date.now() - startedAt,
              status: err && typeof err.status === 'number' ? err.status : null,
              errorKind: err && typeof err.code === 'string'
                ? err.code
                : 'connection_test_failed'
            });
          }
          sendResponse({ ok: false, error: (err && err.message) ? err.message : 'Unknown bridge error' });
        }
      })();
      return true;
    }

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
  if (globalThis.FsbPlatform?.caps?.builtInAI === false) return sendResponse(globalThis.FsbPlatform.aiUnavailable());
  const { task, tabId, conversationId, source } = request;
  const requestAgentId = (request && typeof request.agentId === 'string')
    ? request.agentId
    : null;
  const isScopedMcpRequest = source === 'mcp'
    && requestAgentId
    && !requestAgentId.startsWith('legacy:');

  try {
    // Delegated providers must leave this chokepoint before side-panel, tab,
    // conversation, chat, session, or agent-loop mutation. The typed
    // FSB_DELEGATION_START command is the sole spawn authority; this legacy
    // action returns only the background-owned consent disposition so older
    // callers cannot accidentally enter the API loop with an agent provider.
    let authoritativeProvider = await fsbReadAuthoritativeProviderConfig();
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

    // QT-wnz Codex-1 -- the sidepanel reopen rekeys the document, which
    // loses the post-send callback that records currentSessionId in this
    // tab's _tabRunningMap. When the start request originated from inside
    // an already-open sidepanel context (sender.url ends in
    // 'ui/sidepanel.html'), skip the reopen. sender.tab may be undefined
    // for sidepanel senders; sender.url is the durable discriminator per
    // Chrome MV3 docs. Non-sidepanel callers (popup.js etc.) still hit
    // the setOptions + open path below to bind the panel for first-open.
    var _senderIsSidepanel = sender && typeof sender.url === 'string' && sender.url.endsWith('ui/sidepanel.html');

    // Phase 12 FINT-24 (Plan 12-04) -- per-tab sidepanel auto-open binding.
    // The setOptions + open awaits MUST be the FIRST awaits in this handler
    // so the user-gesture context (originating from the sendBtn click in
    // sidepanel.js -> chrome.runtime.sendMessage round-trip) is preserved
    // through to the panel-open call per Chrome MV3 user-gesture contract
    // (12-RESEARCH Section 7.1 + Pitfall 2 -- gesture decays through long
    // await chains; calling these two awaits BEFORE any other await
    // prevents the decay). Best-effort try/catch per CONTEXT D-13:
    // sidePanel API failure does NOT abort automation. Graceful
    // degradation on Chrome <114 (the API is undefined; rare).
    if (targetTabId && typeof chrome.sidePanel !== 'undefined' && !_senderIsSidepanel) {
      try {
        await chrome.sidePanel.setOptions({
          tabId: targetTabId,
          enabled: true,
          path: 'ui/sidepanel.html'
        });
        await chrome.sidePanel.open({ tabId: targetTabId });
      } catch (sidePanelErr) {
        console.warn('[FSB] Phase 12 FINT-24 sidePanel auto-open failed', {
          tabId: targetTabId,
          error: sidePanelErr && sidePanelErr.message
        });
      }
    }

    // Resolve legacy LM Studio configurations after the gesture-sensitive
    // side-panel open but before conversation/session mutation. Exactly one
    // compatible local model is safe to migrate automatically; all ambiguous
    // or unavailable states fail before the caller sees "Automation started".
    authoritativeProvider = await fsbResolveLmStudioModelForStart(authoritativeProvider);

    // Check for existing conversation session for follow-up reuse
    if (conversationId && conversationSessions.has(conversationId)) {
      const convEntry = conversationSessions.get(conversationId);
      const existingSession = activeSessions.get(convEntry.sessionId);
      if (existingSession && existingSession.status === 'idle') {
        // Reactivate the existing session
        reactivateSession(existingSession, task);
        const sessionId = convEntry.sessionId;
        convEntry.lastActiveTime = Date.now();

        // Inject follow-up context into AI
        const ai = sessionAIInstances.get(sessionId);
        if (ai && typeof ai.injectFollowUpContext === 'function') {
          ai.injectFollowUpContext(task);
        }

        // Log the follow-up command for session tracking
        automationLogger.logFollowUpCommand(sessionId, task, existingSession.commandCount);

        automationLogger.info('Reactivating conversation session', {
          sessionId, conversationId, commandCount: existingSession.commandCount
        });

        // Persist updated session
        persistSession(sessionId, existingSession);

        sendResponse({
          success: true,
          sessionId,
          message: 'Continuing conversation session',
          continued: true
        });

        startKeepAlive();

        // Reset DOM state for fresh analysis
        try {
          await chrome.tabs.sendMessage(existingSession.tabId, { action: 'resetDOMState', sessionId });
        } catch (e) {
          automationLogger.debug('Could not reset DOM state for follow-up', { sessionId, error: e.message });
        }

        const reactivationHooks = createSessionHooks(sessionId);
        runAgentLoop(sessionId, {
          activeSessions,
          persistSession,
          sendSessionStatus,
          endSessionOverlays,
          cleanupSession,
          startKeepAlive,
          executeCDPToolDirect: executeCDPToolDirect,
          handleDataTool: null,
          resolveAuthWall: typeof resolveAuthWall === 'function' ? resolveAuthWall : null,
          signInOnLoginPage: fsbAutopilotSignIn,
          hooks: reactivationHooks,
          emitter: null
        });
        return;
      }
    }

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
        automationLogger.logNavigation(null, 'smart', tabInfo.url, targetUrl, { task: task.substring(0, 100), decision: decision.action, reason: decision.reason });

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
        task: task.substring(0, 100)
      });
    }

    // Read settings from storage before creating session
    const storedSettings = await getStorageWithTimeout(
      ['maxIterations', 'animatedActionHighlights', 'domOptimization', 'maxDOMElements', 'prioritizeViewport'],
      3000,
      { maxIterations: 100, animatedActionHighlights: true, domOptimization: true, maxDOMElements: 2000, prioritizeViewport: true }
    );
    const userMaxIterations = parseInt(storedSettings.maxIterations) || 100;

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
      stateHistory: [],         // Track DOM state changes
      failedAttempts: {},       // Track failed actions by type
      failedActionDetails: {},  // Track detailed failures by action signature
      lastDOMHash: null,        // Hash of last DOM state to detect changes (backward compat)
      lastDOMSignals: null,     // Multi-channel DOM signals for fine-grained change detection
      stuckCounter: 0,          // Counter for detecting stuck state
      consecutiveNoProgressCount: 0, // Counter for iterations with no meaningful progress (doesn't reset on URL change)
      iterationCount: 0,        // Total iterations
      urlHistory: [],           // Track URL changes
      lastUrl: null,            // Last known URL
      actionSequences: [],      // Track sequences of actions to detect patterns
      sequenceRepeatCount: {},  // Count how many times each sequence repeats
      allowedTabs: initialAllowedTabs,
      ...(requestAgentId ? { agentId: requestAgentId } : {}),
      tabHistory: [],             // Track tab switches for debugging
      navigationMessage,        // Store navigation message for UI
      animatedActionHighlights: storedSettings.animatedActionHighlights ?? true,
      // Session continuity fields
      conversationId: conversationId || null,
      commandCount: 1,
      commands: [task],
      // PERF: Cache DOM settings at session start to avoid repeated storage reads
      domSettings: {
        domOptimization: storedSettings.domOptimization !== false,
        maxDOMElements: storedSettings.maxDOMElements || 2000,
        prioritizeViewport: storedSettings.prioritizeViewport !== false
      },
      // Cost tracking fields
      totalCost: 0,
      totalInputTokens: 0,
      totalOutputTokens: 0
    };

    activeSessions.set(sessionId, sessionData);

    // Multi-site orchestration: detect multi-company career task
    if (typeof extractCompaniesFromTask === 'function') {
      const companies = extractCompaniesFromTask(sessionData.task);
      if (companies && companies.length >= 2) {
        // Initialize multi-site orchestration state
        sessionData.multiSite = {
          originalTask: sessionData.task,
          companyList: companies,
          currentIndex: 0,
          deferredCompanies: [],  // Auth-walled companies to retry last
          failures: [],           // {company, reason, error} for final summary
          searchQuery: extractSearchQuery(sessionData.task),
          startedAt: Date.now()
        };

        // Check accumulator relevance and clear if different search
        await initMultiSiteAccumulator(sessionData);

        // Rewrite task to single-company for first iteration
        sessionData.task = buildSingleCompanyTask(sessionData.multiSite.originalTask, companies[0]);
        sessionData.taskSummary = `Job search: 1/${companies.length} companies`;
        // Cap iterations per company for multi-site sessions
        sessionData.maxIterations = Math.min(sessionData.maxIterations || 100, 15);

        automationLogger.info('Multi-site orchestration initialized', {
          sessionId,
          companies: companies,
          searchQuery: sessionData.multiSite.searchQuery,
          firstCompany: companies[0],
          rewrittenTask: sessionData.task
        });
      }
    }

    // Persist session to storage so stop button works after service worker restart
    persistSession(sessionId, sessionData);

    // Register in conversation sessions for follow-up reuse
    if (conversationId) {
      conversationSessions.set(conversationId, { sessionId, lastActiveTime: Date.now() });
      enforceMapLimit(conversationSessions, MAX_CONVERSATION_SESSIONS);
      persistConversationSessions();
    }

    automationLogger.logSessionStart(sessionId, task, sessionData.tabId);
    initializeSessionMetrics(sessionId);
    automationLogger.info('Created new session', { sessionId, tabId: sessionData.tabId, activeSessions: activeSessions.size, conversationId: conversationId || null });

    // Content script injection is now handled by the automation loop
    // to prevent double injection and race conditions

    // Phase 240 D-08 (4th site): bindTab before success return.
    // Source-agnostic per Open Q3: fires on EVERY handleStartAutomation
    // success, whether from popup (legacy:popup), sidepanel (legacy:sidepanel),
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
        // tool calls, but the session itself starts so the popup/sidepanel
        // user is not blocked.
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

    // Send status update to UI so user knows we're connecting
    chrome.runtime.sendMessage({
      action: 'statusUpdate',
      sessionId: sessionId,
      message: 'Connecting to page...'
    }).catch((err) => {
      console.warn('[FSB] statusUpdate sendMessage delivery failed', { sessionId, error: err && err.message });
    });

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
      if (!finalHealthCheck) {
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
      extractAndStoreMemories(sessionId, session).catch(() => {});
          cleanupSession(sessionId);
        }

        // Send actionable error to UI
        fsbBroadcastAutomationLifecycle({
          action: 'automationError',
          sessionId: sessionId,
          error: 'Could not connect to the page. Please refresh the page and try again. If the problem persists, reload the extension from chrome://extensions.',
          task
        }).catch((err) => {
          console.warn('[FSB] automationError sendMessage delivery failed', { sessionId, error: err && err.message });
        });

        return; // Exit early - do not start the automation loop
      }
    }

    // Send status update to UI
    chrome.runtime.sendMessage({
      action: 'statusUpdate',
      sessionId: sessionId,
      message: 'Connected. Analyzing page...'
    }).catch((err) => {
      console.warn('[FSB] statusUpdate sendMessage delivery failed', { sessionId, error: err && err.message });
    });

    // Send session status to content script for visual feedback
    sendSessionStatus(targetTabId, {
      phase: 'analyzing',
      taskName: sessionData.task, // Use potentially rewritten task (multi-site: single-company)
      iteration: 0,
      maxIterations: sessionData.maxIterations || userMaxIterations,
      animatedHighlights: sessionData.animatedActionHighlights,
      progressPercent: 0,
      estimatedTimeRemaining: null,
      taskSummary: sessionData.taskSummary || null
    });

    // Non-blocking task summarization (runs in parallel, does not delay start)
    config.getAll().then(settings => {
      summarizeTask(task, settings).then(summary => {
        const s = activeSessions.get(sessionId);
        if (s && summary) {
          s.taskSummary = summary;
        }
      });
    }).catch((err) => {
      if (typeof rateLimitedWarn === 'function') {
        rateLimitedWarn('BG', 'task-summarization', 'task summarization config fetch failed', (typeof redactForLog === 'function') ? redactForLog(err) : {});
      }
    });

    // Reset DOM state in content script to prevent stale state comparison between sessions
    try {
      await chrome.tabs.sendMessage(targetTabId, { action: 'resetDOMState', sessionId });
      automationLogger.logDOMOperation(sessionId, 'reset', {}, { tabId: targetTabId });
    } catch (e) {
      automationLogger.debug('Could not reset DOM state', { sessionId, error: e.message });
    }

    // Start the modular agent loop (Phase 181, D-01/D-02)
    const sessionHooks = createSessionHooks(sessionId);
    runAgentLoop(sessionId, {
      activeSessions,
      persistSession,
      sendSessionStatus,
      endSessionOverlays,
      cleanupSession,
      startKeepAlive,
      executeCDPToolDirect: executeCDPToolDirect,
      handleDataTool: null,
      resolveAuthWall: typeof resolveAuthWall === 'function' ? resolveAuthWall : null,
      signInOnLoginPage: fsbAutopilotSignIn,
      hooks: sessionHooks,
      emitter: null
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
    clearTimeout(session._nextIterationTimer);

    // Log and save session before cleanup
    const duration = Date.now() - session.startTime;
    automationLogger.logSessionEnd(sessionId, 'stopped', session.actionHistory.length, duration);
    automationLogger.saveSession(sessionId, session);
      extractAndStoreMemories(sessionId, session).catch(() => {});

    // Tell content script to clean up visual overlays (covers previousTabId if set)
    await endSessionOverlays(session, 'stopped');

    finalizeSessionMetrics(sessionId, false); // Stopped, not completed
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
        // QT-7bi-02 parity: thread the originating conversation so the sidepanel
        // fallback never targets the currently-visible one.
        conversationId: (session && session.conversationId) || null,
        historySessionId: (session && session.historySessionId) || sessionId,
        outcome: 'stopped',
        reason: 'user_stopped',
        stopped: true,
        timestamp: Date.now()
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
    // sidepanel renders a friendly "Already completed" toast instead of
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

// Handle API test
async function handleTestAPI(request, sender, sendResponse) {
  try {
    // Get settings for API test
    const settings = await config.getAll();
    
    // Check appropriate API key based on provider
    const provider = settings.modelProvider || 'xai';
    const providerApiKeyMap = {
      xai: { key: 'apiKey', name: 'xAI' },
      gemini: { key: 'geminiApiKey', name: 'Gemini' },
      openai: { key: 'openaiApiKey', name: 'OpenAI' },
      anthropic: { key: 'anthropicApiKey', name: 'Anthropic' }
    };
    const testProviderConfig = providerApiKeyMap[provider];
    if (testProviderConfig && !settings[testProviderConfig.key]) {
      sendResponse({
        success: false,
        error: `${testProviderConfig.name} API key not configured. Please set it in extension settings.`
      });
      return;
    }
    
    // Create AI integration instance and test connection
    const ai = new AIIntegration(settings);
    const testResult = await ai.testConnection();
    
    sendResponse({ 
      success: !testResult.connectionFailed && testResult.ok, 
      result: testResult 
    });
    
  } catch (error) {
    automationLogger.error('API test error', { error: error.message });
    sendResponse({
      success: false,
      error: error.message
    });
  }
}

// Handle AI API calls
async function handleAICall(request, sender, sendResponse) {
  const { prompt, structuredDOM, apiKey } = request;
  
  try {
    // This is where we'll integrate with xAI Grok or OpenAI
    // For now, we'll simulate an AI response
    const aiResponse = await callAIAPI(prompt, structuredDOM, apiKey);
    
    sendResponse({ 
      success: true, 
      response: aiResponse 
    });
  } catch (error) {
    automationLogger.error('AI API error', { error: error.message });
    sendResponse({
      success: false,
      error: error.message
    });
  }
}

/**
 * EASY WIN #5: Smart delay calculation with context awareness
 * Calculates delays based on action types, recent failures, DOM changes, and network activity
 * @param {Object} currentAction - The current action being executed
 * @param {string} currentAction.tool - The tool/action type
 * @param {Object} currentAction.params - Action parameters
 * @param {Object} nextAction - The next action to be executed
 * @param {string} nextAction.tool - The next tool/action type
 * @param {Object} context - Execution context (failures, DOM changes, etc.)
 * @returns {number} Delay in milliseconds
 */
function calculateActionDelay(currentAction, nextAction, context = {}) {
  // Define action categories
  const fastActions = ['type', 'clearInput', 'selectText', 'focus', 'blur', 'pressEnter', 'keyPress'];
  const mediumActions = ['hover', 'moveMouse', 'getAttribute', 'getText'];
  const slowActions = ['click', 'rightClick', 'doubleClick', 'selectOption', 'toggleCheckbox'];
  const verySlowActions = ['navigate', 'refresh', 'goBack', 'goForward', 'waitForElement'];
  
  // Base delays in milliseconds
  const delays = {
    fastToFast: 300,      // Fast typing sequences
    fastToMedium: 500,    // Type then hover
    fastToSlow: 800,      // Type then click
    fastToVerySlow: 1500, // Type then navigate
    
    mediumToFast: 400,    // Hover then type
    mediumToMedium: 600,  // Hover then move
    mediumToSlow: 800,    // Hover then click
    mediumToVerySlow: 1500,
    
    slowToFast: 1000,     // Click then type (need DOM to settle)
    slowToMedium: 800,    // Click then hover
    slowToSlow: 1200,     // Click then click
    slowToVerySlow: 2000, // Click then navigate
    
    verySlowToAny: 3000   // Navigation actions need time
  };
  
  // Categorize actions
  function getActionCategory(action) {
    if (!action) return 'unknown';
    
    if (fastActions.includes(action.tool)) return 'fast';
    if (mediumActions.includes(action.tool)) return 'medium';
    if (slowActions.includes(action.tool)) return 'slow';
    if (verySlowActions.includes(action.tool)) return 'verySlow';
    return 'medium'; // Default
  }
  
  const currentCategory = getActionCategory(currentAction);
  const nextCategory = getActionCategory(nextAction);
  
  // Special cases for related actions
  if (currentAction.tool === 'type' && nextAction && nextAction.tool === 'type') {
    // Fast consecutive typing - check if they're in the same form
    const currentSelector = currentAction.params?.selector || '';
    const nextSelector = nextAction.params?.selector || '';
    
    // If typing in different fields of same form, use shorter delay
    if (currentSelector.includes('input') && nextSelector.includes('input')) {
      return 200; // Very fast for form filling
    }
    if (currentSelector.includes('textarea') && nextSelector.includes('textarea')) {
      return 300; // Fast for text areas
    }
  }
  
  // Click followed by type (common pattern like clicking input then typing)
  if (currentAction.tool === 'click' && nextAction && nextAction.tool === 'type') {
    return 600; // Moderate delay for click-to-type
  }
  
  // Type with pressEnter followed by anything needs more time
  if (currentAction.tool === 'type' && currentAction.params?.pressEnter) {
    return 1000; // Enter key usually triggers actions
  }
  
  // Use category-based delays
  const delayKey = `${currentCategory}To${nextCategory.charAt(0).toUpperCase() + nextCategory.slice(1)}`;

  let baseDelay;
  if (currentCategory === 'verySlow') {
    baseDelay = delays.verySlowToAny;
  } else {
    baseDelay = delays[delayKey] || delays.mediumToMedium;
  }

  // EASY WIN #5: Adjust delay based on execution context
  let adjustedDelay = baseDelay;

  // Increase delay if recent failures detected
  if (context.recentFailures && context.recentFailures > 2) {
    adjustedDelay *= 2; // Double delay when struggling
    automationLogger.logTiming(null, 'ACTION', 'delay_increase', adjustedDelay, { reason: 'recent_failures', failures: context.recentFailures });
  }

  // Increase delay if DOM is changing rapidly
  if (context.domChangeVelocity && context.domChangeVelocity > 10) {
    adjustedDelay *= 1.5; // 50% more time for unstable DOM
    automationLogger.logTiming(null, 'ACTION', 'delay_increase', adjustedDelay, { reason: 'rapid_dom_changes', velocity: context.domChangeVelocity });
  }

  // Increase delay if network activity detected
  if (context.networkActive) {
    adjustedDelay *= 1.5;
    automationLogger.logTiming(null, 'ACTION', 'delay_increase', adjustedDelay, { reason: 'network_active' });
  }

  // Decrease delay if consecutive successes (things going smoothly)
  if (context.consecutiveSuccesses && context.consecutiveSuccesses > 5) {
    adjustedDelay *= 0.7; // 30% faster when on a roll
  }

  // Clamp delay between 100ms minimum and 3000ms maximum
  adjustedDelay = Math.min(Math.max(adjustedDelay, 100), 3000);

  return Math.round(adjustedDelay);
}

/**
 * SPEED-01: Outcome-based delay strategies
 * Maps detected outcome types to appropriate wait strategies
 */
const OUTCOME_DELAYS = {
  navigation: { waitFor: 'pageLoad', maxWait: 5000 },
  network: { waitFor: 'networkQuiet', maxWait: 2000, quietTime: 200 },
  majorDOMChange: { waitFor: 'domStable', maxWait: 1000, stableTime: 300 },
  minorDOMChange: { waitFor: 'domStable', maxWait: 500, stableTime: 100 },
  elementStateChange: { waitFor: 'minimal', delayMs: 50 },
  noChange: { waitFor: 'none', delayMs: 0 }
};

/**
 * SPEED-01: Applies outcome-based delay instead of category-based delay
 * Waits appropriately based on what actually happened after an action
 * @param {number} tabId - Tab ID for communication with content script
 * @param {string} outcomeType - Type from detectActionOutcome (navigation, network, etc.)
 * @param {Object} options - Override options
 * @returns {Promise<Object>} Wait result { waited: true, strategy, waitTime }
 */
async function outcomeBasedDelay(tabId, outcomeType, options = {}) {
  const startTime = Date.now();
  const strategy = OUTCOME_DELAYS[outcomeType] || OUTCOME_DELAYS.noChange;

  try {
    switch (strategy.waitFor) {
      case 'pageLoad':
        // Use pageLoadWatcher for navigation outcomes
        const loadResult = await pageLoadWatcher.waitForPageReady(tabId, {
          maxWait: options.maxWait || strategy.maxWait,
          requireDOMStable: true,
          stableTime: 300
        });
        automationLogger.logTiming(null, 'WAIT', 'outcome_pageLoad', Date.now() - startTime, {
          outcomeType,
          success: loadResult.success
        });
        return {
          waited: true,
          strategy: outcomeType,
          waitTime: Date.now() - startTime,
          method: 'pageLoad',
          result: loadResult
        };

      case 'networkQuiet':
        // Wait for network to quiet down
        try {
          const networkResult = await sendMessageWithRetry(tabId, {
            action: 'executeAction',
            tool: 'waitForPageStability',
            params: {
              maxWait: options.maxWait || strategy.maxWait,
              stableTime: 100,
              networkQuietTime: options.quietTime || strategy.quietTime
            }
          });
          automationLogger.logTiming(null, 'WAIT', 'outcome_networkQuiet', Date.now() - startTime, {
            outcomeType,
            stable: networkResult?.result?.stable
          });
          return {
            waited: true,
            strategy: outcomeType,
            waitTime: Date.now() - startTime,
            method: 'networkQuiet',
            result: networkResult
          };
        } catch (err) {
          // Fallback to minimal delay if network wait fails
          await new Promise(r => setTimeout(r, 200));
          return {
            waited: true,
            strategy: outcomeType,
            waitTime: Date.now() - startTime,
            method: 'networkQuiet-fallback',
            error: err.message
          };
        }

      case 'domStable':
        // Wait for DOM to stabilize
        try {
          const domResult = await sendMessageWithRetry(tabId, {
            action: 'executeAction',
            tool: 'waitForDOMStable',
            params: {
              timeout: options.maxWait || strategy.maxWait,
              stableTime: options.stableTime || strategy.stableTime
            }
          });
          automationLogger.logTiming(null, 'WAIT', 'outcome_domStable', Date.now() - startTime, {
            outcomeType,
            stable: domResult?.result?.stable
          });
          return {
            waited: true,
            strategy: outcomeType,
            waitTime: Date.now() - startTime,
            method: 'domStable',
            result: domResult
          };
        } catch (err) {
          // Fallback to minimal delay if DOM wait fails
          await new Promise(r => setTimeout(r, 100));
          return {
            waited: true,
            strategy: outcomeType,
            waitTime: Date.now() - startTime,
            method: 'domStable-fallback',
            error: err.message
          };
        }

      case 'minimal':
        // Very short fixed delay for state changes
        await new Promise(r => setTimeout(r, strategy.delayMs));
        automationLogger.logTiming(null, 'WAIT', 'outcome_minimal', strategy.delayMs, { outcomeType });
        return {
          waited: true,
          strategy: outcomeType,
          waitTime: strategy.delayMs,
          method: 'minimal'
        };

      case 'none':
      default:
        // No delay needed
        automationLogger.logTiming(null, 'WAIT', 'outcome_none', 0, { outcomeType });
        return {
          waited: false,
          strategy: outcomeType,
          waitTime: 0,
          method: 'none'
        };
    }
  } catch (error) {
    automationLogger.warn('Outcome-based delay error, using fallback', {
      outcomeType,
      error: error.message
    });
    // Fallback: use a safe minimal delay
    await new Promise(r => setTimeout(r, 100));
    return {
      waited: true,
      strategy: outcomeType,
      waitTime: Date.now() - startTime,
      method: 'error-fallback',
      error: error.message
    };
  }
}

/**
 * SPEED-03: Deterministic action patterns that can be batched without AI roundtrips
 * These patterns represent predictable sequences where we know the outcome
 */
const DETERMINISTIC_PATTERNS = [
  {
    name: 'formFill',
    description: 'Multiple type actions to different form fields',
    detect: (actions) => {
      // All actions must be type operations
      if (!actions.every(a => a.tool === 'type')) return false;
      // Must target different selectors (filling different fields)
      const selectors = actions.map(a => a.params?.selector).filter(Boolean);
      return selectors.length === actions.length &&
             new Set(selectors).size === selectors.length;
    },
    optimize: true,
    minDelay: 50  // Minimal delay between batched typing actions
  },
  {
    name: 'clickType',
    description: 'Click input then type (focus + input pattern)',
    detect: (actions) => {
      // Click followed by type (clicking input then typing)
      return actions.length === 2 &&
             actions[0].tool === 'click' &&
             actions[1].tool === 'type';
    },
    optimize: true,
    minDelay: 100  // Small delay between click and type
  },
  {
    name: 'multiClick',
    description: 'Multiple clicks to different elements (checkbox selections)',
    detect: (actions) => {
      // All actions must be clicks
      if (!actions.every(a => a.tool === 'click')) return false;
      // Must target different selectors
      const selectors = actions.map(a => a.params?.selector).filter(Boolean);
      // Limit to 3 to avoid unexpected side effects
      return selectors.length === actions.length &&
             new Set(selectors).size === selectors.length &&
             actions.length <= 3;
    },
    optimize: true,
    minDelay: 100  // Between click actions
  }
];

/**
 * SPEED-03: Detect if an action sequence matches a deterministic pattern
 * @param {Array} actions - Array of actions to analyze
 * @returns {Object|null} Matching pattern or null
 */
function detectDeterministicPattern(actions) {
  if (!actions || actions.length < 1) return null;

  for (const pattern of DETERMINISTIC_PATTERNS) {
    if (pattern.detect(actions)) {
      automationLogger.debug('Deterministic pattern detected', {
        pattern: pattern.name,
        actionCount: actions.length,
        tools: actions.map(a => a.tool)
      });
      return pattern;
    }
  }

  return null;
}

/**
 * SPEED-03: Execute a batch of actions matching a deterministic pattern
 * Skips AI roundtrips between actions, using minimal inter-action delays
 *
 * @param {Array} actions - Actions to execute
 * @param {Object} session - Current automation session
 * @param {number} tabId - Tab ID for action execution
 * @returns {Promise<Object|null>} Batch result or null if pattern not matched
 */
async function executeDeterministicBatch(actions, session, tabId) {
  const pattern = detectDeterministicPattern(actions);

  // If no pattern matched, return null (caller should execute normally)
  if (!pattern || !pattern.optimize) {
    return null;
  }

  const batchStartTime = Date.now();
  const results = [];

  automationLogger.info('Executing deterministic batch', {
    sessionId: session?.sessionId,
    pattern: pattern.name,
    actionCount: actions.length
  });

  try {
    for (let i = 0; i < actions.length; i++) {
      const action = actions[i];
      const actionStartTime = Date.now();

      // Execute the action
      const actionResult = await sendMessageWithRetry(tabId, {
        action: 'executeAction',
        tool: action.tool,
        params: action.params,
        visualContext: {
          taskName: session?.task?.substring(0, 50) || 'Automation',
          stepNumber: i + 1,
          totalSteps: actions.length,
          iterationCount: session?.iterationCount || 1,
          isBatchedAction: true,
          batchPattern: pattern.name,
          animatedHighlights: session?.animatedActionHighlights ?? true
        }
      });

      results.push({
        action,
        result: actionResult,
        duration: Date.now() - actionStartTime
      });

      // Track in session action history (slim result to reduce memory and prompt token usage)
      if (session) {
        session.actionHistory.push({
          timestamp: Date.now(),
          tool: action.tool,
          params: action.params,
          result: slimActionResult(actionResult),
          iteration: session.iterationCount,
          batched: true,
          batchPattern: pattern.name
        });
      }

      // Log action execution
      automationLogger.logTiming(
        session?.sessionId,
        'ACTION',
        `${action.tool}_batched`,
        Date.now() - actionStartTime,
        { success: actionResult?.success, batch: pattern.name }
      );

      // If action failed, break the batch (don't continue with remaining actions)
      if (!actionResult?.success) {
        automationLogger.warn('Batch action failed, breaking batch', {
          sessionId: session?.sessionId,
          pattern: pattern.name,
          actionIndex: i,
          tool: action.tool,
          error: actionResult?.error
        });
        break;
      }

      // Apply minimal delay between actions (except for last action)
      if (i < actions.length - 1) {
        await new Promise(resolve => setTimeout(resolve, pattern.minDelay));
      }
    }

    const batchDuration = Date.now() - batchStartTime;
    const successCount = results.filter(r => r.result?.success).length;

    automationLogger.info('Deterministic batch complete', {
      sessionId: session?.sessionId,
      pattern: pattern.name,
      successCount,
      totalCount: actions.length,
      batchDuration,
      savedTime: `~${(actions.length - 1) * 1000}ms AI roundtrips avoided`
    });

    return {
      batched: true,
      pattern: pattern.name,
      results,
      count: actions.length,
      successCount,
      duration: batchDuration
    };
  } catch (error) {
    automationLogger.error('Deterministic batch execution error', {
      sessionId: session?.sessionId,
      pattern: pattern.name,
      error: error.message
    });

    // Return partial results if any completed
    return {
      batched: true,
      pattern: pattern.name,
      results,
      count: actions.length,
      successCount: results.filter(r => r.result?.success).length,
      duration: Date.now() - batchStartTime,
      error: error.message
    };
  }
}

// Helper function to create smart sequence signatures that group similar actions
function createSmartSequenceSignature(actions) {
  return actions.map(action => {
    // Normalize action signatures to group similar actions
    if (action.tool === 'type') {
      // Group typing actions by selector type, not exact text
      const selector = action.params?.selector || '';
      let selectorType = 'unknown';
      
      if (selector.includes('input')) selectorType = 'input';
      else if (selector.includes('textarea')) selectorType = 'textarea';
      else if (selector.includes('search')) selectorType = 'search';
      else if (selector.includes('email')) selectorType = 'email';
      else if (selector.includes('password')) selectorType = 'password';
      
      return `type:${selectorType}`;
    }
    
    if (action.tool === 'click') {
      // Group clicks by element type
      const selector = action.params?.selector || '';
      let elementType = 'unknown';
      
      if (selector.includes('button') || selector.includes('btn')) elementType = 'button';
      else if (selector.includes('link') || selector.includes('a[')) elementType = 'link';
      else if (selector.includes('submit')) elementType = 'submit';
      else if (selector.includes('form')) elementType = 'form';
      
      return `click:${elementType}`;
    }
    
    // For other actions, use a simplified signature
    return action.tool;
  }).join('->');
}

// Helper function to check if repetition is harmful
function checkHarmfulRepetition(actions, repeatCount, session) {
  // Don't flag as harmful if repeat count is low
  if (repeatCount <= 2) return false;
  
  // Check if the actions are making progress
  const hasProgressIndicators = actions.some(action => {
    // Actions that typically indicate progress
    return ['navigate', 'searchGoogle', 'refresh'].includes(action.tool) ||
           (action.tool === 'type' && action.params?.pressEnter) || // Form submissions
           (action.tool === 'click' && action.params?.selector?.includes('submit'));
  });
  
  // If actions include progress indicators, be less aggressive about flagging
  if (hasProgressIndicators && repeatCount <= 4) return false;
  
  // Check recent success rate
  const recentActions = session.actionHistory.slice(-10);
  const recentFailures = recentActions.filter(a => !a.result?.success).length;
  const failureRate = recentActions.length > 0 ? recentFailures / recentActions.length : 0;
  
  // If most actions are succeeding, don't flag as harmful even with repetition
  if (failureRate < 0.3 && repeatCount <= 5) return false;
  
  // Check if we're stuck on the same URL without making progress
  const urlHistory = session.urlHistory.slice(-3);
  const sameUrlCount = urlHistory.filter(entry => entry.url === session.lastUrl).length;
  
  // If we're repeating the same actions on the same URL multiple times, it's likely harmful
  if (sameUrlCount >= 2 && repeatCount >= 3) return true;
  
  // Default threshold - flag as harmful if repeated more than 4 times
  return repeatCount > 4;
}

// ==========================================
// Login Detection Helpers (Passwords Beta)
// ==========================================

// The side panel answers a login prompt (loginDetected) in one of two ways.
// Answers that carry no secret come as runtime messages: loginSkipped,
// loginAccountChosen (a login's id) and loginVaultUnlocked (the vault was
// unlocked in the panel, which sent the PIN to the vault itself over the
// 'fsb-vault' port). A login the user typed comes over its own port,
// FSB_LOGIN_ANSWER_PORT (fsbServeLoginAnswerPort), never on
// chrome.runtime.sendMessage, which every extension page receives. Both
// are taken from FSB's side panel only.
const FSB_LOGIN_ANSWER_PORT = 'fsb-login-answer';
const FSB_LOGIN_RUNTIME_ANSWERS = Object.freeze(['loginSkipped', 'loginAccountChosen', 'loginVaultUnlocked']);
const FSB_LOGIN_MAX_TYPED_LENGTH = 2048;
// Prompts waiting for an answer: sessionId -> settle(answer).
const fsbLoginPromptWaiters = new Map();

// Whether a message or port comes from FSB's side panel: this extension,
// at ui/sidepanel.html in the Chrome side panel. The
// same rule is written out here for a vault that did not load, so a typed
// sign-in can still be answered then.
function fsbIsSidePanelSender(sender) {
  const service = globalThis.FsbVaultService;
  if (service && typeof service.pageOfSender === 'function') {
    return service.pageOfSender(sender, chrome.runtime.id) === 'side_panel';
  }
  if (!sender || sender.id !== chrome.runtime.id) return false;
  try {
    const base = chrome.runtime.getURL ? chrome.runtime.getURL('') : 'chrome-extension://' + chrome.runtime.id + '/';
    const url = new URL(String(sender.url || ''));
    if (url.protocol + '//' + url.host + '/' !== base || url.pathname !== '/ui/sidepanel.html') return false;
    if (typeof sender.origin === 'string' && sender.origin + '/' !== base) return false;
    return url.protocol === 'chrome-extension:' && !sender.tab;
  } catch (_error) {
    return false;
  }
}

// Wait for the user to answer a login prompt. Resolves the answer:
// { action: 'loginFormSubmitted', credentials, save, newPin },
// { action: 'loginAccountChosen', itemId }, { action: 'loginVaultUnlocked' }
// or { action: 'loginSkipped' } (reason 'timeout' after 2 minutes).
function waitForLoginResponse(sessionId) {
  return new Promise((resolve) => {
    let settled = false;
    const settle = (answer) => {
      if (settled) return;
      settled = true;
      clearTimeout(timeout);
      chrome.runtime.onMessage.removeListener(handler);
      if (fsbLoginPromptWaiters.get(sessionId) === settle) fsbLoginPromptWaiters.delete(sessionId);
      resolve(answer);
    };
    // Set a timeout to auto-skip after 2 minutes
    const timeout = setTimeout(() => settle({ action: 'loginSkipped', sessionId, reason: 'timeout' }), 120000);

    const handler = (request, sender, sendResponse) => {
      if (!request || request.sessionId !== sessionId) return;
      if (!FSB_LOGIN_RUNTIME_ANSWERS.includes(request.action)) return;
      if (!fsbIsSidePanelSender(sender)) return;
      sendResponse({ received: true });
      // Only the fields each answer has; anything else a message carries
      // is left behind.
      settle(request.action === 'loginAccountChosen'
        ? { action: request.action, sessionId, itemId: typeof request.itemId === 'string' ? request.itemId : '' }
        : { action: request.action, sessionId });
    };
    chrome.runtime.onMessage.addListener(handler);
    fsbLoginPromptWaiters.set(sessionId, settle);

    // Store reference for cleanup on session termination
    const session = activeSessions.get(sessionId);
    if (session) {
      session._loginHandler = { handler, timeout };
    }
  });
}

// A typed login from the side panel, as the prompt takes it, or null when
// the message is not one. newPin is the PIN the user chose for a vault
// that does not exist yet (the panel's create step), and only that.
function fsbTypedLoginAnswer(message) {
  if (!message || typeof message !== 'object') return null;
  const sessionId = typeof message.sessionId === 'string' ? message.sessionId : '';
  const username = typeof message.username === 'string' ? message.username : '';
  const password = typeof message.password === 'string' ? message.password : '';
  if (!sessionId || (!username && !password)) return null;
  if (username.length > FSB_LOGIN_MAX_TYPED_LENGTH || password.length > FSB_LOGIN_MAX_TYPED_LENGTH) return null;
  const newPin = typeof message.newPin === 'string' && /^\d{6}$/.test(message.newPin) ? message.newPin : '';
  return {
    action: 'loginFormSubmitted',
    sessionId,
    credentials: { username, password },
    save: message.save === true,
    newPin
  };
}

/**
 * Serves one port named FSB_LOGIN_ANSWER_PORT: the side panel posts one
 * typed login { sessionId, username, password, save, newPin }, which goes
 * to that session's waiting prompt; the reply is { ok: true }, or
 * { ok: false, errorCode } (untrusted_sender, invalid_request, or
 * no_prompt when nothing waits for it any more), and the port closes.
 * Nothing about the answer is logged.
 */
function fsbServeLoginAnswerPort(port) {
  if (!port || typeof port.postMessage !== 'function' || !port.onMessage) return;
  let done = false;
  const finish = (reply) => {
    if (done) return;
    done = true;
    try { port.postMessage(reply); } catch (_error) { /* the panel went away */ }
    try { port.disconnect(); } catch (_error) { /* already closed */ }
  };
  if (!fsbIsSidePanelSender(port.sender)) {
    finish({ ok: false, errorCode: 'untrusted_sender' });
    return;
  }
  port.onMessage.addListener((message) => {
    if (done) return;
    const answer = fsbTypedLoginAnswer(message);
    if (!answer) {
      finish({ ok: false, errorCode: 'invalid_request' });
      return;
    }
    const settle = fsbLoginPromptWaiters.get(answer.sessionId);
    if (!settle) {
      finish({ ok: false, errorCode: 'no_prompt' });
      return;
    }
    settle(answer);
    finish({ ok: true });
  });
}

// Extract login field selectors from DOM analysis
function extractLoginFields(domData) {
  const elements = domData?.elements || [];
  let usernameSelector = null;
  let passwordSelector = null;
  let submitSelector = null;
  let usernameType = 'text';
  let passwordFormId = null;

  // Find password field and record its form context
  for (const el of elements) {
    if (el.type === 'input' && el.attributes?.type === 'password') {
      passwordSelector = el.selectors?.[0] || (el.id ? `#${el.id}` : null) || 'input[type="password"]';
      passwordFormId = el.formId || null;
      break;
    }
  }

  // Helper: check if an element looks like a search input (not a login field)
  function isSearchInput(el) {
    const role = el.attributes?.role || '';
    const placeholder = (el.attributes?.placeholder || '').toLowerCase();
    const ariaLabel = (el.attributes?.['aria-label'] || '').toLowerCase();
    return role === 'combobox' || role === 'search' ||
           placeholder.includes('search') || ariaLabel.includes('search');
  }

  // Find username/email field: input[type=text|email] near password, or with matching name/id
  const usernamePatterns = /user|email|login|account|name|ident/i;
  for (const el of elements) {
    if (el.type !== 'input') continue;
    const inputType = el.attributes?.type || 'text';
    if (!['text', 'email', 'tel'].includes(inputType)) continue;

    const nameOrId = (el.id || '') + (el.attributes?.name || '') + (el.attributes?.placeholder || '');
    if (usernamePatterns.test(nameOrId) || inputType === 'email') {
      usernameSelector = el.selectors?.[0] || (el.id ? `#${el.id}` : null);
      usernameType = inputType === 'email' ? 'email' : 'text';
      break;
    }
  }

  // If no username found by pattern but we know the password's form, search within that form
  if (!usernameSelector && passwordFormId) {
    for (const el of elements) {
      if (el.type !== 'input') continue;
      if (el.formId !== passwordFormId) continue;
      const inputType = el.attributes?.type || 'text';
      if (!['text', 'email', 'tel'].includes(inputType)) continue;
      if (isSearchInput(el)) continue;

      usernameSelector = el.selectors?.[0] || (el.id ? `#${el.id}` : null);
      usernameType = inputType === 'email' ? 'email' : 'text';
      automationLogger.debug('Username found via form-scoped search', { formId: passwordFormId, selector: usernameSelector });
      break;
    }
  }

  // Last fallback: first text/email input that isn't password and isn't a search input
  if (!usernameSelector) {
    for (const el of elements) {
      if (el.type !== 'input') continue;
      const inputType = el.attributes?.type || 'text';
      if (!['text', 'email', 'tel'].includes(inputType)) continue;
      if (isSearchInput(el)) continue;

      usernameSelector = el.selectors?.[0] || (el.id ? `#${el.id}` : null);
      break;
    }
  }

  // Find submit button
  const submitPatterns = /log.?in|sign.?in|submit|continue|next/i;
  for (const el of elements) {
    if (el.type !== 'button' && !(el.type === 'input' && el.attributes?.type === 'submit')) continue;
    const text = (el.text || '') + (el.attributes?.value || '') + (el.attributes?.['aria-label'] || '');
    if (submitPatterns.test(text)) {
      submitSelector = el.selectors?.[0] || (el.id ? `#${el.id}` : null);
      break;
    }
  }

  // Fallback: any button[type=submit] or input[type=submit]
  if (!submitSelector) {
    for (const el of elements) {
      if (el.attributes?.type === 'submit') {
        submitSelector = el.selectors?.[0] || (el.id ? `#${el.id}` : null);
        break;
      }
    }
  }

  return { usernameSelector, passwordSelector, submitSelector, usernameType };
}

// ==========================================
// FSB vault (autopilot sign-in)
// ==========================================
// The login hook below looks sites up in the FSB vault (self.fsbVault,
// vault/vault-service.js). A resolved password goes only to the page-fill
// step: no runtime message, chat row or log line carries it, nor the PIN
// or a login the user typed (see waitForLoginResponse).

function fsbVaultApi() {
  const vault = globalThis.fsbVault;
  return vault && typeof vault === 'object' ? vault : null;
}

// One vault call for the sign-in steps. A vault that did not load, or a
// call that throws, answers vault_unavailable, so the user is asked
// instead.
async function fsbLoginVaultCall(method, ...args) {
  const vault = fsbVaultApi();
  if (!vault || typeof vault[method] !== 'function') return { ok: false, errorCode: 'vault_unavailable' };
  try {
    const result = await vault[method](...args);
    return result && typeof result === 'object' ? result : { ok: false, errorCode: 'vault_unavailable' };
  } catch (error) {
    console.warn('[FSB] vault ' + method + ' failed:', (error && (error.code || error.name)) || typeof error);
    return { ok: false, errorCode: 'vault_unavailable' };
  }
}

// No vault yet, but FSB 0.9.95's vault holds entries that its PIN opens:
// that PIN unlocks, and makes the vault from them.
function fsbLegacyPinWaiting(status) {
  const legacy = status && status.legacy;
  return !!(status && status.ok && status.state === 'legacy' && legacy
    && legacy.present && legacy.pinProtected && !legacy.passphrase);
}

// No vault yet, so a typed login saved from the side panel makes one, with
// a PIN the user chooses there. FSB 0.9.95's logins kept without a PIN come
// over with it; ones kept under a passphrase wait for the Vault page.
function fsbLoginVaultCanCreate(status) {
  return !!(status && status.ok
    && (status.state === 'none' || (status.state === 'legacy' && !fsbLegacyPinWaiting(status))));
}

// Whether the side panel should ask for the vault's PIN before anything
// else, and how: { pinLength, legacy (the PIN is FSB 0.9.95's), typeCanSave
// (a login typed instead may still be saved), retryAfterMs } or null.
// askedBefore: the user already had an unlock prompt for this page.
function fsbLoginUnlockAsk(status, lookup, askedBefore) {
  if (!status || !status.ok) return null;
  const pinLength = Number(status.pinLength) > 0 ? Number(status.pinLength) : null;
  const retryAfterMs = Number(status.retryAfterMs) > 0 ? Number(status.retryAfterMs) : 0;
  if (status.state === 'locked' || status.state === 'blocked'
      || (status.state === 'unlocked' && lookup && lookup.errorCode === 'vault_locked')) {
    return { pinLength, legacy: false, typeCanSave: false, retryAfterMs };
  }
  if (fsbLegacyPinWaiting(status)) return { pinLength, legacy: true, typeCanSave: false, retryAfterMs };
  // The vault is open and has nothing for this site, but FSB 0.9.95's vault
  // may still hold it, after a conversion that stopped part-way: this
  // vault's PIN, entered once more, brings over what it opens. Asked once
  // per page, so a PIN that opens nothing more is not asked for again.
  if (status.state === 'unlocked' && !askedBefore && lookup
      && lookup.errorCode === 'credential_not_found' && lookup.legacy === true) {
    return { pinLength, legacy: false, typeCanSave: true, retryAfterMs };
  }
  return null;
}

// Several saved logins matched an autopilot login page: the side panel
// offers them by id, title, username, and the group that holds each.
function fsbLoginCandidates(lookup) {
  if (!lookup || lookup.errorCode !== 'multiple_credentials' || !Array.isArray(lookup.candidates)) return [];
  return lookup.candidates.slice(0, 10).map((candidate) => ({
    id: String(candidate && candidate.id || ''),
    title: String(candidate && candidate.title || ''),
    username: String(candidate && candidate.username || ''),
    group: String(candidate && candidate.group || '')
  })).filter((candidate) => candidate.id);
}

// The login the user picked in the side panel. The vault checks that it is
// still saved for the page's site.
async function fsbResolveChosenLogin(url, itemId) {
  if (typeof itemId !== 'string' || !itemId) return null;
  const resolved = await fsbLoginVaultCall('resolveLogin', url, { itemId });
  return resolved && resolved.ok && resolved.login ? resolved : null;
}

// Saves a login the user typed in the side panel and asked to keep. An
// open vault takes it. With no vault yet, newPin (chosen in the panel's
// create step) makes one first. A locked vault saves nothing, and neither
// does a login without a password. Resolves { saved, errorCode }.
async function fsbSaveTypedLogin(url, credentials, newPin) {
  const username = credentials && typeof credentials.username === 'string' ? credentials.username : '';
  const password = credentials && typeof credentials.password === 'string' ? credentials.password : '';
  if (!password) return { saved: false, errorCode: 'no_password' };
  let status = await fsbLoginVaultCall('status');
  if (status.ok && status.state !== 'unlocked' && fsbLoginVaultCanCreate(status) && newPin) {
    const made = await fsbLoginVaultCall('setup', newPin, { keepLegacy: true });
    // A vault made meanwhile (on the Vault page, say) takes the login if it
    // is open.
    if (!made.ok && made.errorCode !== 'vault_exists') return { saved: false, errorCode: made.errorCode || 'save_failed' };
    status = made.ok ? made : await fsbLoginVaultCall('status');
  }
  if (!status.ok || status.state !== 'unlocked') {
    return { saved: false, errorCode: status.ok && status.state !== 'unavailable' ? 'vault_locked' : 'vault_unavailable' };
  }
  const saved = await fsbLoginVaultCall('saveLogin', url, { username, password });
  return saved.ok ? { saved: true } : { saved: false, errorCode: saved.errorCode || 'save_failed' };
}

// A metadata-only row in the side panel chat for a vault outcome.
function fsbSendVaultRow(sessionId, row) {
  chrome.runtime.sendMessage({ action: 'vaultResultRow', sessionId, row }).catch(() => {});
}

function fsbSignedInRow(login, fillResult) {
  const chips = [];
  if (fillResult && fillResult.filledUsername) chips.push('username');
  if (fillResult && fillResult.filledPassword) chips.push('password');
  return {
    outcome: 'signed_in_vault',
    title: String(login && login.title || ''),
    username: String(login && login.username || ''),
    chips
  };
}

// Fill a login resolved from the vault into the page's detected login form.
// expectedOrigin is the origin the login was looked up for. A login marked
// BrowserSkipAutoSubmit in KeePassXC is filled but not submitted.
async function fillCredentialsOnPage(tabId, login, domData, expectedOrigin) {
  if (!login || (!login.username && !login.password)) return { success: false, error: 'No credentials found' };

  const fields = extractLoginFields(domData);

  return await fillCredentialsOnPageDirect(tabId, {
    expectedOrigin,
    usernameSelector: fields.usernameSelector,
    passwordSelector: fields.passwordSelector,
    submitSelector: login.skipAutoSubmit === true ? null : fields.submitSelector,
    username: login.username,
    password: login.password
  });
}

// Fill credentials on page directly via chrome.scripting.executeScript
// This avoids sending credentials over message passing where they could be intercepted
// Uses React-compatible native setter to work with frameworks that intercept value changes
//
// Credentials belong to the origin they were looked up or typed for
// (expectedOrigin). The vault lookup or the user's answer can take long
// enough for the tab to navigate, so the tab is re-read here and the origin is
// checked again inside the page before either value is used.
async function fillCredentialsOnPageDirect(tabId, { expectedOrigin, usernameSelector, passwordSelector, submitSelector, username, password }) {
  const originChanged = { success: false, originChanged: true, error: 'The page changed before the credential fill' };
  if (!expectedOrigin) return { success: false, error: 'Credentials can only be filled on http(s) pages' };
  // Noted, with the origin it fills, before it can reach the page
  // (vault/secret-registry.js).
  globalThis.fsbSecretRegistry?.note?.(tabId, [password], expectedOrigin);
  try {
    const tab = await chrome.tabs.get(tabId);
    if (fsbReplayOrigin(tab && tab.url) !== expectedOrigin) return originChanged;
  } catch (_error) {
    return { success: false, error: 'Credential fill failed' };
  }
  try {
    const results = await chrome.scripting.executeScript({
      target: { tabId, frameIds: [0] },
      func: (origin, uSel, pSel, sSel, u, p) => {
        // First, before u or p reach any page API: is this still the page the
        // credentials were meant for?
        if (location.origin !== origin) return { success: false, originChanged: true };

        // React-compatible value setter: uses the native HTMLInputElement prototype setter
        // which triggers React's synthetic event system, unlike direct .value assignment
        const nativeInputValueSetter = Object.getOwnPropertyDescriptor(
          HTMLInputElement.prototype, 'value'
        ).set;

        function setInputValue(el, value) {
          if (!el) return false;
          el.focus();
          // Use native setter to bypass React's interception
          nativeInputValueSetter.call(el, value);
          el.dispatchEvent(new Event('input', { bubbles: true }));
          el.dispatchEvent(new Event('change', { bubbles: true }));

          // Verify the value stuck
          if (el.value === value) return true;

          // Fallback: select all + insertText (works with most frameworks)
          el.focus();
          el.select();
          document.execCommand('selectAll', false, null);
          document.execCommand('insertText', false, value);

          return el.value === value;
        }

        const uEl = uSel ? document.querySelector(uSel) : null;
        const pEl = pSel ? document.querySelector(pSel) : null;

        const uFilled = setInputValue(uEl, u);
        const pFilled = setInputValue(pEl, p);

        // Verify both fields after filling
        const uVerified = uEl ? uEl.value === u : false;
        const pVerified = pEl ? pEl.value === p : false;

        // Delay submit click to let framework state updates settle
        if (sSel) {
          setTimeout(() => {
            const sEl = document.querySelector(sSel);
            if (sEl) sEl.click();
          }, 300);
        }

        return {
          success: uVerified && pVerified,
          filledUsername: uFilled,
          filledPassword: pFilled,
          usernameVerified: uVerified,
          passwordVerified: pVerified
        };
      },
      args: [expectedOrigin, usernameSelector, passwordSelector, submitSelector, username, password],
      world: 'MAIN'
    });
    const result = results[0]?.result || { success: false, error: 'No result from script injection' };
    if (result.originChanged) return originChanged;
    automationLogger.debug('fillCredentialsOnPageDirect result', result);
    return result;
  } catch (error) {
    console.error('[FSB] fillCredentialsOnPageDirect error:', error.message || 'Unknown error');
    return { success: false, error: 'Credential fill failed' };
  }
}

// Fast DJB2-style string hash for signal channel generation
function quickHash(str) {
  let hash = 0;
  for (let i = 0; i < str.length; i++) {
    hash = ((hash << 5) - hash) + str.charCodeAt(i);
    hash = hash & hash;
  }
  return hash;
}

// Multi-signal DOM change detection
// Returns 4 independent signal channels + raw data for downstream descriptor generation
// Each channel detects a different class of change the old single-hash missed
function createDOMSignals(domState) {
  const elements = domState.elements || [];

  // --- Structural signal: element type distribution ---
  const typeCounts = {};
  for (const el of elements) {
    const t = el.type;
    if (t) typeCounts[t] = (typeCounts[t] || 0) + 1;
  }
  const topTypes = Object.entries(typeCounts)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5)
    .map(([type, count]) => `${type}:${count}`)
    .join(',');
  const structural = quickHash(topTypes);

  // --- Content signal: text/value from interactive elements ---
  const interactiveRoles = new Set(['alert', 'status', 'dialog', 'alertdialog']);
  const contentElements = elements
    .filter(el => el.isInput || el.isButton || (el.attributes?.role && interactiveRoles.has(el.attributes.role)))
    .sort((a, b) => (a.elementId || '').localeCompare(b.elementId || ''))
    .slice(0, 15);
  const contentParts = [];
  for (const el of contentElements) {
    if (el.isInput) {
      const label = el.attributes?.name || el.id || '';
      const val = (el.value || el.text || '').substring(0, 20);
      // Skip purely numeric values (timestamps, counters)
      if (val && !/^\d+$/.test(val)) {
        contentParts.push(`${label}:${val}`);
      }
    } else {
      const txt = (el.text || '').substring(0, 30);
      if (txt && !/^\d+$/.test(txt)) {
        contentParts.push(txt);
      }
    }
  }
  const content = quickHash(contentParts.join('|'));

  // --- Interaction signal: disabled/checked/readonly state ---
  // Explicitly EXCLUDES focused state (focus changes every iteration from AI actions)
  const interactionElements = elements
    .filter(el => el.isInput || el.isButton)
    .slice(0, 20);
  const interactionParts = [];
  for (const el of interactionElements) {
    const label = el.id || el.type || '';
    const flags = [];
    if (el.interactionState?.disabled) flags.push('D');
    if (el.interactionState?.checked) flags.push('C');
    if (el.interactionState?.readonly) flags.push('R');
    if (flags.length > 0) {
      interactionParts.push(`${label}:${flags.join('')}`);
    }
  }
  const interaction = quickHash(interactionParts.join('|'));

  // --- Page state signal: URL, title, element count, modals, alerts ---
  let urlPath = '';
  try {
    urlPath = new URL(domState.url || '').pathname;
  } catch { urlPath = domState.url || ''; }
  const hasModal = elements.some(el => {
    const r = el.attributes?.role;
    return r === 'dialog' || r === 'alertdialog';
  });
  const hasAlert = elements.some(el => {
    const r = el.attributes?.role;
    return r === 'alert' || r === 'status';
  });
  const pageStateFlags = {
    urlPath,
    title: domState.title || '',
    elementCount: elements.length,
    hasModal,
    hasAlert,
    captchaPresent: domState.captchaPresent || false
  };
  const pageState = quickHash(JSON.stringify(pageStateFlags));

  return {
    structural,
    content,
    interaction,
    pageState,
    _raw: { topTypes, elementCount: elements.length, pageStateFlags }
  };
}

// Compare two signal objects channel by channel
// Returns { changed: boolean, channels: string[], summary: string }
function compareSignals(current, previous) {
  if (!previous) {
    return { changed: true, channels: ['initial'], summary: 'First DOM snapshot' };
  }
  const changedChannels = [];
  if (current.structural !== previous.structural) changedChannels.push('structural');
  if (current.content !== previous.content) changedChannels.push('content');
  if (current.interaction !== previous.interaction) changedChannels.push('interaction');
  if (current.pageState !== previous.pageState) changedChannels.push('pageState');
  return {
    changed: changedChannels.length > 0,
    channels: changedChannels,
    summary: changedChannels.length > 0
      ? `Changed: ${changedChannels.join(', ')}`
      : 'No changes detected'
  };
}

// Parse topTypes string into a Map for diffing (e.g., "button:12,input:8" -> Map{button=>12, input=>8})
function parseTopTypes(topTypesStr) {
  const map = new Map();
  if (!topTypesStr) return map;
  for (const entry of topTypesStr.split(',')) {
    const [type, count] = entry.split(':');
    if (type && count) map.set(type.trim(), parseInt(count, 10));
  }
  return map;
}

// COMPAT: Backward-compatible wrapper -- returns a single hash string
// Used by automationLogger.logIteration() and stateHistory.domHash
function createDOMHash(domState) {
  const signals = createDOMSignals(domState);
  return '' + signals.structural + signals.content + signals.interaction + signals.pageState;
}

/**
 * Handle multi-tab actions directly in background script
 * @param {Object} action - The action to execute
 * @param {number} currentTabId - The current tab ID for context
 * @returns {Promise<Object>} Action result
 */
async function handleMultiTabAction(action, currentTabId) {
  const { tool, params } = action;

  const SENSITIVE_TOOLS_MT = new Set(['fillCredentialFields', 'fillPaymentFields']);
  automationLogger.logActionExecution(null, tool, 'start', { params: SENSITIVE_TOOLS_MT.has(tool) ? '***' : params, currentTabId });

  return new Promise((resolve) => {
    const mockSender = { tab: { id: currentTabId } };
    const mockRequest = { ...params, action: tool };

    switch (tool) {
      case 'openNewTab':
        handleOpenNewTab(mockRequest, mockSender, resolve);
        break;

      case 'switchToTab':
        (async () => {
          // Allow switching to tabs in the session's allowedTabs whitelist
          const switchRequest = { ...mockRequest };
          if (switchRequest.tabId && typeof switchRequest.tabId === 'string') {
            switchRequest.tabId = parseInt(switchRequest.tabId, 10);
          }

          // Find the session for this tab
          const session = Array.from(activeSessions.values()).find(s => s.tabId === currentTabId);
          const isAllowed = session && (
            switchRequest.tabId === session.originalTabId ||
            (session.allowedTabs || []).includes(switchRequest.tabId)
          );

          if (session && !isAllowed) {
            automationLogger.warn('Tab switch blocked', { allowedTabs: session.allowedTabs, requestedTabId: switchRequest.tabId });
            resolve({
              success: false,
              error: `Security restriction: Tab ${switchRequest.tabId} is not in the session's allowed tabs. Allowed: [${(session.allowedTabs || []).join(', ')}].`,
              blocked: true
            });
            return;
          }

          // Clean up overlays on the old tab BEFORE switching (while it is still the active foreground tab)
          if (session && session.tabId && session.tabId !== switchRequest.tabId) {
            await sendSessionStatus(session.tabId, { phase: 'ended', reason: 'tab_switch' });
          }

          // Perform the actual tab switch
          try {
            await chrome.tabs.update(switchRequest.tabId, { active: true });
          } catch (switchErr) {
            automationLogger.warn('Tab switch failed', { tabId: switchRequest.tabId, error: switchErr.message });
            resolve({
              success: false,
              error: `Failed to switch to tab ${switchRequest.tabId}: ${switchErr.message}`
            });
            return;
          }

          if (session) {
            session.previousTabId = session.tabId;
            session.tabId = switchRequest.tabId;
          }

          // Wait for the target tab to finish loading before checking content script
          try {
            const targetTab = await chrome.tabs.get(switchRequest.tabId);
            if (targetTab.status === 'loading') {
              await new Promise((resolveLoad) => {
                const onUpdated = (tabId, changeInfo) => {
                  if (tabId === switchRequest.tabId && changeInfo.status === 'complete') {
                    chrome.tabs.onUpdated.removeListener(onUpdated);
                    resolveLoad();
                  }
                };
                chrome.tabs.onUpdated.addListener(onUpdated);
                // Safety timeout to avoid hanging indefinitely
                setTimeout(() => {
                  chrome.tabs.onUpdated.removeListener(onUpdated);
                  resolveLoad();
                }, 5000);
              });
            }
          } catch (tabErr) {
            automationLogger.debug('Could not check target tab status', { tabId: switchRequest.tabId, error: tabErr.message });
          }

          const contentScriptReady = await waitForContentScriptReady(switchRequest.tabId, 5000).catch(() => false);
          automationLogger.debug('Tab switch allowed and executed', { tabId: switchRequest.tabId, contentScriptReady });

          // Immediately show overlay on the new tab so it appears right after the switch,
          // rather than waiting for the next automation iteration (800ms+ later).
          if (contentScriptReady && session) {
            await sendSessionStatus(switchRequest.tabId, {
              phase: 'acting',
              taskName: session.task,
              iteration: session.iterationCount,
              maxIterations: session.maxIterations || 100,
              statusText: 'Switched tab -- preparing next step...',
              animatedHighlights: session.animatedActionHighlights,
              taskSummary: session.taskSummary || null
            });
          }

          resolve({
            success: true,
            message: contentScriptReady
              ? `Switched to tab ${switchRequest.tabId}`
              : `Switched to tab ${switchRequest.tabId} (content script not yet ready -- DOM will be fetched on next iteration)`,
            tabId: switchRequest.tabId,
            contentScriptReady
          });
        })();
        break;

      case 'closeTab':
        // Fix: Convert string tabId to integer
        const closeRequest = { ...mockRequest };
        if (closeRequest.tabId && typeof closeRequest.tabId === 'string') {
          closeRequest.tabId = parseInt(closeRequest.tabId, 10);
        }
        handleCloseTab(closeRequest, mockSender, resolve);
        break;

      case 'listTabs':
        handleListTabs(mockRequest, mockSender, resolve);
        break;

      case 'waitForTabLoad':
        // Fix: Convert string tabId to integer, default to current tab if not specified
        const waitRequest = { ...mockRequest };
        if (waitRequest.tabId) {
          if (typeof waitRequest.tabId === 'string') {
            waitRequest.tabId = parseInt(waitRequest.tabId, 10);
          }
        } else {
          waitRequest.tabId = currentTabId;
        }
        handleWaitForTabLoad(waitRequest, mockSender, resolve);
        break;

      case 'getCurrentTab':
        handleGetCurrentTab(mockRequest, mockSender, resolve);
        break;

      default:
        automationLogger.error('Unknown multi-tab action', { tool });
        resolve({
          success: false,
          error: `Unknown multi-tab action: ${tool}`
        });
    }
  });
}

/**
 * Normalize a job apply URL for deduplication comparison.
 * Removes common tracking parameters and trailing slashes.
 * @param {string} url - The raw apply URL
 * @returns {string} Normalized URL string
 */
function normalizeApplyUrl(url) {
  if (!url) return url;
  try {
    const parsed = new URL(url);
    const trackingParams = [
      'utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term',
      'source', 'ref', 'src', 'returnUrl', 'from'
    ];
    for (const param of trackingParams) {
      parsed.searchParams.delete(param);
    }
    // Remove trailing slashes from pathname
    parsed.pathname = parsed.pathname.replace(/\/+$/, '');
    return parsed.toString();
  } catch (e) {
    // URL parsing failed -- return raw string
    return url;
  }
}

/**
 * Deduplicate jobs by normalized apply link.
 * Per locked decision: duplicate = same apply link (URL match), silently drop duplicates.
 * Jobs without apply links or with "not available" apply links are NEVER duplicates.
 * First occurrence wins for jobs with valid apply links.
 * @param {Array} jobs - Array of job objects
 * @returns {Array} Deduplicated array of job objects
 */
function deduplicateJobs(jobs) {
  if (!Array.isArray(jobs) || jobs.length === 0) return jobs || [];

  const seen = new Map();
  const result = [];

  for (const job of jobs) {
    const link = job.applyLink;

    // Jobs without apply links or with "not available" are never duplicates
    if (!link || link.toLowerCase().includes('not available')) {
      result.push(job);
      continue;
    }

    const normalized = normalizeApplyUrl(link);
    if (!seen.has(normalized)) {
      seen.set(normalized, true);
      result.push(job);
    }
    // Else: silently drop duplicate
  }

  return result;
}

/**
 * Check whether an existing job accumulator is relevant to a new task.
 * Per locked decision: if old data has same role keywords, keep it; if different role, clear.
 * Compares role keywords between the new task and the existing accumulator's searchQuery.
 * @param {Object|null} existingAccumulator - The existing fsbJobAccumulator from storage
 * @param {string} newTaskString - The new task description
 * @returns {string} 'keep' if old data is relevant, 'clear' if it should be discarded
 */
function checkAccumulatorRelevance(existingAccumulator, newTaskString) {
  if (!existingAccumulator || !existingAccumulator.searchQuery) return 'clear';
  if (!newTaskString) return 'clear';

  // Common verbs to exclude from keyword extraction
  const excludeWords = [
    'find', 'search', 'look', 'get', 'show', 'list', 'browse', 'check', 'view',
    'at', 'for', 'in', 'on', 'and', 'or', 'the', 'a', 'an', 'to', 'with'
  ];

  // Extract role keywords: words before "at" in the task string, excluding common verbs
  function extractRoleKeywords(taskStr) {
    // Get the portion before "at [companies]"
    const beforeAt = taskStr.replace(/\bat\s+.+$/i, '').trim().toLowerCase();
    return beforeAt
      .split(/\s+/)
      .filter(w => w.length > 1 && !excludeWords.includes(w));
  }

  const newKeywords = extractRoleKeywords(newTaskString);
  const oldKeywords = extractRoleKeywords(existingAccumulator.searchQuery);

  if (newKeywords.length === 0 || oldKeywords.length === 0) return 'clear';

  // Calculate overlap percentage based on new keywords
  const oldSet = new Set(oldKeywords);
  const overlapCount = newKeywords.filter(kw => oldSet.has(kw)).length;
  const overlapRatio = overlapCount / newKeywords.length;

  return overlapRatio >= 0.5 ? 'keep' : 'clear';
}

// ============================================================================
// Multi-Site Orchestrator
// Sequences company searches, handles failures/auth walls, dedup, final report
// ============================================================================

// Recognize employer lists in multi-company job searches.
const CAREER_SITE_NAMES = [
  "amazon", "american express", "apple", "at&t", "bank of america", "boeing", "builtin",
  "capital one", "citi", "costco", "cvs health", "deloitte", "generic career / ats", "glassdoor",
  "goldman sachs", "google careers", "greenhouse ats", "home depot", "ibm", "icims ats",
  "indeed", "johnson & johnson", "jpmorgan chase", "lever ats", "lockheed martin", "lowe's",
  "mastercard", "mckesson", "meta", "microsoft", "morgan stanley", "mr. cooper", "nvidia",
  "openai", "oracle", "pfizer", "taleo ats", "target", "tesla", "texas instruments",
  "unitedhealth group", "verizon", "visa", "walmart", "workday ats",
];
const CAREER_COMPANY_ALIASES = new Set([
  "amex", "att", "boa", "bofa", "cap one", "cvs", "facebook", "goldman", "goog", "google", "gs",
  "homedepot", "j&j", "jnj", "johnson and johnson", "jp morgan", "jp morgan chase", "jpm",
  "jpmorgan", "lm", "lockheed", "lowes", "mr cooper", "mrcooper", "ms", "ti", "uhg",
  "unitedhealth",
]);

function extractCompaniesFromTask(taskString) {
  if (!taskString) return null;
  const task = taskString.trim();
  if (!task) return null;

  // Extract the "at [company list]" portion from the end of the task string
  const atMatch = task.match(/\bat\s+(.+?)$/i);
  if (!atMatch) return null;

  const companyPortion = atMatch[1];

  // Split on comma-and, comma, or standalone "and"
  const candidates = companyPortion
    .split(/,\s*(?:and\s+)?|\s+and\s+/i)
    .map(s => s.trim())
    .filter(s => s.length > 0);

  // Words that are NOT company names
  const nonCompanyWords = [
    'find', 'search', 'look', 'get', 'show', 'list', 'browse', 'check', 'view',
    'software', 'engineering', 'tech', 'remote', 'senior', 'junior', 'lead',
    'jobs', 'job', 'careers', 'career', 'openings', 'opening', 'positions',
    'position', 'roles', 'role', 'internships', 'internship', 'hiring',
    'the', 'this', 'that', 'their', 'a', 'an', 'all', 'any', 'some',
    'new', 'best', 'top', 'open', 'available'
  ];

  // Filter out role keywords before matching employers
  const validCompanies = candidates.filter(candidate => {
    // Check if it's a non-company word
    if (nonCompanyWords.includes(candidate.toLowerCase())) return false;

    // Check if ALL words in the candidate are non-company words (multi-word phrases)
    const words = candidate.toLowerCase().split(/\s+/);
    if (words.every(w => nonCompanyWords.includes(w))) return false;

    const name = candidate.toLowerCase();
    return CAREER_COMPANY_ALIASES.has(name) ||
      CAREER_SITE_NAMES.some(company => company.includes(name) || name.includes(company));
  });

  // Return array only if 2+ valid companies found
  return validCompanies.length >= 2 ? validCompanies : null;
}

/**
 * Extract role/search keywords from a task string.
 * Takes words before "at" in the string, filters out common verbs.
 * Example: "find DevOps engineer jobs at Microsoft, Amazon" -> "devops engineer jobs"
 * @param {string} taskStr - The user's task description
 * @returns {string} Lowercase space-joined role keywords
 */
function extractSearchQuery(taskStr) {
  if (!taskStr) return '';
  const beforeAt = taskStr.replace(/\bat\s+.+$/i, '').trim().toLowerCase();
  const excludeVerbs = [
    'find', 'search', 'look', 'get', 'show', 'list', 'browse', 'check', 'view',
    'at', 'for', 'in', 'on', 'and', 'or', 'the', 'a', 'an', 'to', 'with'
  ];
  return beforeAt
    .split(/\s+/)
    .filter(w => w.length > 1 && !excludeVerbs.includes(w))
    .join(' ');
}

/**
 * Rewrite a multi-company task to target a single company.
 * Replaces the "at [company list]" portion with "at [companyName]".
 * Example: "find DevOps jobs at Microsoft, Amazon, and Google" + "Amazon"
 *       -> "find DevOps jobs at Amazon"
 * @param {string} originalTask - The original multi-company task
 * @param {string} companyName - The single company to target
 * @returns {string} Rewritten single-company task
 */
function buildSingleCompanyTask(originalTask, companyName) {
  // Replace "at [company list]" at end of string with "at [companyName]"
  const rewritten = originalTask.replace(/\bat\s+.+$/i, `at ${companyName}`);
  // If regex didn't match (unusual), just append
  if (rewritten === originalTask) {
    return `${originalTask} at ${companyName}`;
  }
  return rewritten;
}

/**
 * Initialize or validate the multi-site job accumulator in chrome.storage.local.
 * Checks relevance of existing data -- clears if different search, keeps if same.
 * @param {Object} session - The session object with multiSite state
 */
async function initMultiSiteAccumulator(session) {
  try {
    const stored = await chrome.storage.local.get('fsbJobAccumulator');
    const existing = stored.fsbJobAccumulator || null;
    const relevance = checkAccumulatorRelevance(existing, session.multiSite.originalTask);

    if (relevance === 'clear' || !existing) {
      // Fresh accumulator for new search
      const freshAccumulator = {
        sessionId: session.sessionId || null,
        searchQuery: session.multiSite.searchQuery,
        startedAt: Date.now(),
        companies: {},
        totalJobs: 0,
        completedAt: null
      };
      await chrome.storage.local.set({ fsbJobAccumulator: freshAccumulator });
      automationLogger.info('Multi-site accumulator initialized (fresh)', {
        searchQuery: session.multiSite.searchQuery,
        reason: existing ? 'different_search' : 'no_existing'
      });
    } else {
      // Keep existing data, update session reference
      existing.sessionId = session.sessionId || existing.sessionId;
      existing.startedAt = Date.now();
      await chrome.storage.local.set({ fsbJobAccumulator: existing });
      automationLogger.info('Multi-site accumulator retained (relevant data)', {
        searchQuery: session.multiSite.searchQuery,
        existingCompanies: Object.keys(existing.companies).length,
        existingJobs: existing.totalJobs
      });
    }
  } catch (error) {
    automationLogger.warn('Failed to initialize multi-site accumulator', { error: error.message });
  }
}

/**
 * Handle multi-site completion interception when a single-company search finishes.
 * Advances to next company, defers auth-walled companies, or finalizes search.
 * @param {string} sessionId - The session ID
 * @param {Object} session - The session object with multiSite state
 * @param {Object} aiResponse - The AI response that triggered taskComplete
 * @returns {Promise<boolean>} true if handled (more companies to go), false if all done
 */
async function handleMultiSiteCompletion(sessionId, session, aiResponse) {
  const ms = session.multiSite;
  const currentCompany = ms.companyList[ms.currentIndex];
  const resultText = (aiResponse.result || '').toString();

  automationLogger.info('Multi-site completion for company', {
    sessionId,
    company: currentCompany,
    index: ms.currentIndex,
    total: ms.companyList.length,
    resultPreview: resultText.substring(0, 150)
  });

  // Check for auth wall
  if (/AUTH\s*REQUIRED/i.test(resultText)) {
    ms.deferredCompanies.push({ name: currentCompany, reason: resultText.substring(0, 200) });
    // Update accumulator with auth status
    try {
      const stored = await chrome.storage.local.get('fsbJobAccumulator');
      const acc = stored.fsbJobAccumulator;
      if (acc) {
        acc.companies[currentCompany] = {
          status: 'auth_required',
          jobs: [],
          error: 'Authentication required'
        };
        await chrome.storage.local.set({ fsbJobAccumulator: acc });
      }
    } catch (e) {
      automationLogger.warn('Failed to update accumulator for auth deferral', { error: e.message });
    }
    automationLogger.info('Company deferred due to auth wall', { sessionId, company: currentCompany });
  }
  // Check for page error / failure
  else if (/PAGE\s*ERROR|SITE\s*UNAVAILABLE|Could not access/i.test(resultText)) {
    ms.failures.push({ company: currentCompany, reason: 'site_error', error: resultText.substring(0, 200) });
    automationLogger.warn('Company search failed', { sessionId, company: currentCompany, reason: 'site_error' });
  }

  // Validate storeJobData was called (fallback parsing)
  const storeJobCalled = session.actionHistory.some(a => a.tool === 'storeJobData' && a.result?.success);
  if (!storeJobCalled && !/AUTH\s*REQUIRED/i.test(resultText) && !/PAGE\s*ERROR/i.test(resultText)) {
    // Check if result text contains job data that wasn't stored
    const jobsFoundMatch = resultText.match(/JOBS?\s*FOUND:?\s*(\d+)/i);
    if (jobsFoundMatch || /\|\s*Title\s*\|/i.test(resultText) || /^\d+\.\s+\*\*/m.test(resultText)) {
      automationLogger.warn('AI did not call storeJobData -- attempting fallback parse', {
        sessionId,
        company: currentCompany
      });
      // Attempt to parse structured job data from result text
      try {
        const fallbackJobs = parseJobsFromResultText(resultText, currentCompany);
        if (fallbackJobs.length > 0) {
          await handleBackgroundAction({
            tool: 'storeJobData',
            params: { company: currentCompany, jobs: fallbackJobs }
          }, session);
          automationLogger.info('Fallback storeJobData succeeded', {
            sessionId,
            company: currentCompany,
            jobCount: fallbackJobs.length
          });
        }
      } catch (parseErr) {
        automationLogger.warn('Fallback job parsing failed', { error: parseErr.message });
      }
    }
  }

  // Advance to next company
  ms.currentIndex++;

  // Check if more primary companies remain
  if (ms.currentIndex < ms.companyList.length) {
    const nextCompany = ms.companyList[ms.currentIndex];
    return await launchNextCompanySearch(sessionId, session, nextCompany);
  }

  // No more primary companies -- check deferred (auth-walled) companies
  if (ms.deferredCompanies.length > 0) {
    automationLogger.info('Processing deferred auth-walled companies', {
      sessionId,
      count: ms.deferredCompanies.length,
      companies: ms.deferredCompanies.map(d => d.name)
    });

    // For each deferred company, check if user might have logged in
    // (heuristic: any tab on the company's domain that is NOT a login page)
    for (const deferred of ms.deferredCompanies) {
      const loginDetected = await checkUserLoginStatus(deferred.name);
      if (loginDetected) {
        // User may have logged in -- retry this company
        automationLogger.info('Login detected for deferred company, retrying', {
          sessionId,
          company: deferred.name
        });
        // Add to end of company list and reset index to process it
        ms.companyList.push(deferred.name);
        return await launchNextCompanySearch(sessionId, session, deferred.name);
      } else {
        // User did not authenticate -- mark as failure
        ms.failures.push({
          company: deferred.name,
          reason: 'auth_required',
          error: 'Authentication required but user did not log in'
        });
        // Update accumulator
        try {
          const stored = await chrome.storage.local.get('fsbJobAccumulator');
          const acc = stored.fsbJobAccumulator;
          if (acc && acc.companies[deferred.name]) {
            acc.companies[deferred.name].error = 'User did not authenticate';
            await chrome.storage.local.set({ fsbJobAccumulator: acc });
          }
        } catch (e) {
          automationLogger.warn('Failed to update accumulator for deferred failure', { error: e.message });
        }
      }
    }
  }

  // All companies processed -- finalize
  await finalizeMultiSiteSearch(sessionId, session);

  // Check if the original task implies Sheets output (Phase 12)
  if (detectSheetsIntent(session.multiSite.originalTask)
      && session.multiSiteResult
      && !session.multiSiteResult.startsWith('Could not')
      && !session.multiSiteResult.startsWith('No jobs')) {
    // Launch Sheets data entry session instead of completing
    await startSheetsDataEntry(sessionId, session);
    return true; // Handled -- automation loop will restart for Sheets entry
  } else {
    return false; // Let normal completion flow run with finalized data
  }
}

/**
 * Launch the next company search by resetting session state and restarting the loop.
 * @param {string} sessionId - The session ID
 * @param {Object} session - The session object
 * @param {string} companyName - The next company to search
 * @returns {Promise<boolean>} Always returns true (handled)
 */
async function launchNextCompanySearch(sessionId, session, companyName) {
  const ms = session.multiSite;
  const totalCompanies = ms.companyList.length;

  // Reset session state for next company
  session.task = buildSingleCompanyTask(ms.originalTask, companyName);
  session.iterationCount = 0;
  session.stuckCounter = 0;
  session.consecutiveNoProgressCount = 0;
  session.actionHistory = [];
  session.stateHistory = [];
  session.lastDOMHash = null;
  session.lastDOMSignals = null;
  session.domHashes = [];
  session.actionSequences = [];
  session.sequenceRepeatCount = {};
  session.failedAttempts = {};
  session.failedActionDetails = {};
  session.urlHistory = [];
  session.lastUrl = null;
  session.status = 'running';

  // Cap iterations per company to prevent one company consuming all iterations
  session.maxIterations = Math.min(session.maxIterations || 100, 15);

  session.taskSummary = `Job search: ${ms.currentIndex + 1}/${totalCompanies} companies`;

  automationLogger.info('Launching next company search', {
    sessionId,
    company: companyName,
    index: ms.currentIndex,
    total: totalCompanies,
    taskSummary: session.taskSummary
  });

  // Clear AI conversation history so the new company starts fresh (Gap 1 fix)
  const ai = sessionAIInstances.get(sessionId);
  if (ai && typeof ai.clearConversationHistory === 'function') {
    ai.clearConversationHistory();
    automationLogger.info('Cleared AI conversation for company transition', {
      sessionId,
      newCompany: companyName
    });
  }

  // Reset session timer so the 5-minute timeout restarts for this company (Gap 3 fix)
  session.startTime = Date.now();

  // Send ProgressOverlay update
  sendSessionStatus(session.tabId, {
    phase: 'analyzing',
    taskName: `Searching ${companyName}`,
    iteration: 0,
    maxIterations: session.maxIterations || 15,
    animatedHighlights: session.animatedActionHighlights,
    taskSummary: session.taskSummary
  });

  // Persist updated session state
  persistSession(sessionId, session);

  // Small delay for page transition before restarting loop
  setTimeout(() => startAutomationLoop(sessionId), 500);
  return true;
}

/**
 * Check if user has logged into a company's domain by examining open tabs.
 * Heuristic: look for tabs on the company's domain that are NOT login/auth pages.
 * @param {string} companyName - The company name to check
 * @returns {Promise<boolean>} true if login appears detected
 */
async function checkUserLoginStatus(companyName) {
  try {
    const tabs = await chrome.tabs.query({});
    const companyLower = companyName.toLowerCase().replace(/\s+/g, '');
    const loginPatterns = ['/login', '/signin', '/auth', '/sso', '/sign-in', '/sign_in', '/account/begin'];

    for (const tab of tabs) {
      if (!tab.url) continue;
      const urlLower = tab.url.toLowerCase();
      // Check if tab is on this company's domain
      const isCompanyDomain = urlLower.includes(companyLower) ||
        urlLower.includes(companyLower.replace(/\s+/g, '-'));
      if (isCompanyDomain) {
        // Check if it's NOT a login page
        const isLoginPage = loginPatterns.some(p => urlLower.includes(p));
        if (!isLoginPage) {
          return true; // Found a non-login page on company domain
        }
      }
    }
    return false;
  } catch (e) {
    return false;
  }
}

/**
 * Parse job data from AI result text as a fallback when storeJobData was not called.
 * Handles common formats: numbered lists with bold titles, markdown tables.
 * @param {string} resultText - The AI's result text
 * @param {string} company - The company name for annotation
 * @returns {Array} Array of job objects
 */
function parseJobsFromResultText(resultText, company) {
  const jobs = [];

  // Try to parse numbered list format: "1. **Title** - Location"
  const numberedPattern = /^\d+\.\s+\*\*(.+?)\*\*\s*[-:]\s*(.+)/gm;
  let match;
  while ((match = numberedPattern.exec(resultText)) !== null) {
    const title = match[1].trim();
    const rest = match[2].trim();
    // Try to extract location from the rest
    const locationMatch = rest.match(/^([^|]+?)(?:\s*\|\s*|\s*[-:]\s*Apply|\s*$)/);
    jobs.push({
      title,
      location: locationMatch ? locationMatch[1].trim() : '',
      applyLink: 'not available',
      datePosted: '',
      description: rest.substring(0, 200)
    });
  }

  // Try markdown table format if no numbered results
  if (jobs.length === 0) {
    const rows = resultText.split('\n').filter(line => line.includes('|') && !line.includes('---'));
    // Skip header row
    const dataRows = rows.slice(1);
    for (const row of dataRows) {
      const cells = row.split('|').map(c => c.trim()).filter(c => c.length > 0);
      if (cells.length >= 2) {
        jobs.push({
          title: cells[0] || '',
          location: cells[1] || '',
          applyLink: cells.find(c => c.startsWith('http')) || 'not available',
          datePosted: '',
          description: cells.slice(2).join(' ').substring(0, 200)
        });
      }
    }
  }

  return jobs;
}

/**
 * Finalize the multi-site search: run dedup, build final summary, update accumulator.
 * Called after all companies (including deferred) have been processed.
 * @param {string} sessionId - The session ID
 * @param {Object} session - The session object with multiSite state
 */
async function finalizeMultiSiteSearch(sessionId, session) {
  const ms = session.multiSite;

  automationLogger.info('Finalizing multi-site search', {
    sessionId,
    totalCompanies: ms.companyList.length,
    failures: ms.failures.length,
    deferred: ms.deferredCompanies.length
  });

  try {
    // Read accumulator
    const stored = await chrome.storage.local.get('fsbJobAccumulator');
    const accumulator = stored.fsbJobAccumulator || { companies: {}, totalJobs: 0 };

    // Flatten all jobs across all companies
    const allJobs = Object.values(accumulator.companies)
      .filter(entry => entry.status === 'completed' && Array.isArray(entry.jobs))
      .flatMap(entry => entry.jobs);

    // Run dedup
    const dedupedJobs = deduplicateJobs(allJobs);
    const removedDuplicates = allJobs.length - dedupedJobs.length;

    // Update accumulator
    accumulator.dedupedJobCount = dedupedJobs.length;
    accumulator.duplicatesRemoved = removedDuplicates;
    accumulator.completedAt = Date.now();
    accumulator.totalJobs = dedupedJobs.length;
    await chrome.storage.local.set({ fsbJobAccumulator: accumulator });

    automationLogger.info('Multi-site dedup complete', {
      sessionId,
      totalBeforeDedup: allJobs.length,
      totalAfterDedup: dedupedJobs.length,
      duplicatesRemoved: removedDuplicates
    });

    // Build final result summary
    let finalResult = '';

    if (dedupedJobs.length === 0) {
      // No jobs found -- distinguish between all-failures vs no-results
      const allFailed = ms.failures.length === ms.companyList.length;
      if (allFailed) {
        finalResult = `Could not search any of the requested companies. `;
      } else {
        finalResult = `No jobs matching your search were found across the companies searched. `;
      }
    } else {
      // Build concise summary per locked decision (not full data table unless user asked for listing)
      const companiesWithJobs = Object.entries(accumulator.companies)
        .filter(([, entry]) => entry.status === 'completed' && entry.jobs?.length > 0)
        .map(([name, entry]) => `${name} (${entry.jobs.length})`);

      finalResult = `Found ${dedupedJobs.length} job${dedupedJobs.length !== 1 ? 's' : ''} across ${companiesWithJobs.length} compan${companiesWithJobs.length !== 1 ? 'ies' : 'y'}: ${companiesWithJobs.join(', ')}. `;

      if (removedDuplicates > 0) {
        finalResult += `${removedDuplicates} duplicate${removedDuplicates !== 1 ? 's' : ''} removed. `;
      }
    }

    // Append failure summary per locked decision
    if (ms.failures.length > 0) {
      const failureLines = ms.failures.map(f => {
        if (f.reason === 'auth_required') {
          return `${f.company}: authentication required`;
        }
        return `${f.company}: ${f.reason === 'site_error' ? 'site unavailable' : f.reason}`;
      });
      finalResult += `Failures: ${failureLines.join('; ')}.`;
    }

    // Store final result on session for the completion handler
    session.multiSiteResult = finalResult.trim();
    session.task = ms.originalTask; // Restore original task for final reporting
    session.taskSummary = `Job search: ${ms.companyList.length}/${ms.companyList.length} companies (complete)`;

    // Persist final state
    persistSession(sessionId, session);
  } catch (error) {
    automationLogger.error('Failed to finalize multi-site search', {
      sessionId,
      error: error.message
    });
    session.multiSiteResult = 'Multi-site search completed but summary generation failed. Check stored job data.';
  }
}

// ============================================================================
// Phase 12: Google Sheets Data Entry Orchestrator
// ============================================================================

/**
 * Read accumulated job data from chrome.storage.local fsbJobAccumulator.
 * Flattens all jobs from completed companies into a single array.
 * @returns {Promise<{jobs: Array, totalJobs: number, searchQuery: string, companies: string[]}>}
 */
async function getAccumulatedJobData() {
  const stored = await chrome.storage.local.get('fsbJobAccumulator');
  const accumulator = stored.fsbJobAccumulator;

  if (!accumulator || !accumulator.companies) {
    return { jobs: [], totalJobs: 0, searchQuery: '', companies: [] };
  }

  const allJobs = Object.values(accumulator.companies)
    .filter(entry => entry.status === 'completed' && Array.isArray(entry.jobs))
    .flatMap(entry => entry.jobs);

  return {
    jobs: allJobs,
    totalJobs: allJobs.length,
    searchQuery: accumulator.searchQuery || '',
    companies: Object.keys(accumulator.companies)
  };
}

/**
 * Convert job data array into a compact table string for AI prompt injection.
 * Each row is formatted with pipe-delimited fields for readability.
 * @param {Array} jobs - Array of job objects
 * @param {string[]} columns - The columns to include in the output
 * @returns {{formattedData: string, rowCount: number}}
 */
function formatJobDataForPrompt(jobs, columns) {
  const columnToField = {
    'Title': 'title',
    'Company': 'company',
    'Location': 'location',
    'Date': 'datePosted',
    'Description': 'description',
    'Apply Link': 'applyLink'
  };

  const formattedRows = jobs.map((job, i) => {
    const parts = columns.map(col => {
      const field = columnToField[col];
      let value = job[field] || 'N/A';
      // Cap description at 200 chars
      if (col === 'Description' && value.length > 200) {
        value = value.substring(0, 200).trim() + '...';
      }
      return `${col}: "${value}"`;
    });
    return `Row ${i + 2}: ${parts.join(' | ')}`;
  });

  return {
    formattedData: formattedRows.join('\n'),
    rowCount: jobs.length
  };
}

/**
 * Check if the user's original task implies writing to a Google Sheet.
 * Uses simple keyword matching -- not complex NLP.
 * @param {string} task - The user's original task string
 * @returns {boolean}
 */
function detectSheetsIntent(task) {
  if (!task) return false;
  const taskLower = task.toLowerCase();
  const sheetsKeywords = [
    'spreadsheet', 'sheet', 'sheets', 'google sheet', 'google sheets',
    'write to sheet', 'put in sheet', 'add to sheet', 'create a sheet',
    'fill sheet', 'populate sheet', 'make a spreadsheet'
  ];
  return sheetsKeywords.some(kw => taskLower.includes(kw));
}

/**
 * Find an existing Google Sheets tab that is open in the browser.
 * Matches tabs with docs.google.com/spreadsheets/d/ URL pattern (actual sheets, not home page).
 * @returns {Promise<{tabId: number, url: string}|null>}
 */
async function findExistingSheetsTab() {
  try {
    const tabs = await chrome.tabs.query({});
    const sheetsTab = tabs.find(tab =>
      tab.url && /docs\.google\.com\/spreadsheets\/d\//.test(tab.url)
    );
    if (sheetsTab) {
      return { tabId: sheetsTab.id, url: sheetsTab.url };
    }
    return null;
  } catch (error) {
    automationLogger.warn('Failed to query tabs for Sheets detection', { error: error.message });
    return null;
  }
}

/**
 * Parse user's task for custom column selection.
 * If the task mentions specific columns (e.g., "only title and company"),
 * returns a filtered subset. Otherwise returns all 6 defaults.
 * @param {string} task - The user's original task string
 * @returns {string[]} Array of column names to include
 */
function parseCustomColumns(task) {
  const defaults = ['Title', 'Company', 'Location', 'Date', 'Description', 'Apply Link'];
  if (!task) return defaults;
  const taskLower = task.toLowerCase();

  // Look for explicit column restriction patterns
  const restrictionPatterns = [
    /(?:only|just)\s+(?:the\s+)?(?:columns?\s+)?(.+?)(?:\s+(?:in|into|to|on)\s+|$)/i,
    /columns?:\s*(.+?)(?:\s+(?:in|into|to|on)\s+|$)/i,
    /(?:with|include)\s+only\s+(.+?)(?:\s+(?:in|into|to|on)\s+|$)/i
  ];

  const columnAliases = {
    'Title': ['title', 'role', 'position', 'job title', 'job name'],
    'Company': ['company', 'firm', 'employer', 'organization', 'org'],
    'Location': ['location', 'city', 'place', 'where'],
    'Date': ['date', 'posted', 'when', 'date posted'],
    'Description': ['description', 'desc', 'details', 'summary', 'info'],
    'Apply Link': ['link', 'url', 'apply', 'apply link', 'application link']
  };

  for (const pattern of restrictionPatterns) {
    const match = taskLower.match(pattern);
    if (match) {
      const mentionedText = match[1];
      const selected = [];
      for (const [colName, aliases] of Object.entries(columnAliases)) {
        if (aliases.some(alias => mentionedText.includes(alias))) {
          selected.push(colName);
        }
      }
      if (selected.length > 0) return selected;
    }
  }

  return defaults;
}

/**
 * Build a descriptive sheet title from session context.
 * Generates names like "Job Search - SWE Internships - Feb 2026".
 * @param {Object} session - The session object
 * @returns {string} Formatted sheet title
 */
function buildSheetTitle(session) {
  const query = session.sheetsData?.searchQuery || '';
  const date = new Date().toLocaleDateString('en-US', { month: 'short', year: 'numeric' });
  if (query) {
    return `Job Search - ${query} - ${date}`;
  }
  return `Job Search Results - ${date}`;
}

/**
 * Core Sheets data entry orchestrator.
 * Reads accumulated job data, determines sheet target, builds session state,
 * rewrites the task for Sheets entry, and restarts the automation loop.
 * @param {string} sessionId - The session ID
 * @param {Object} session - The session object
 */
async function startSheetsDataEntry(sessionId, session) {
  automationLogger.info('Starting Sheets data entry orchestration', { sessionId });

  // 1. Get accumulated job data
  const jobData = await getAccumulatedJobData();
  if (jobData.jobs.length === 0) {
    automationLogger.warn('No accumulated job data found for Sheets entry', { sessionId });
    return;
  }
  automationLogger.info('Retrieved accumulated job data for Sheets entry', {
    sessionId,
    totalJobs: jobData.totalJobs,
    companies: jobData.companies.length
  });

  // 2. Parse custom columns from the original task
  const originalTask = session.multiSite?.originalTask || session.task;
  const customColumns = parseCustomColumns(originalTask);
  automationLogger.info('Column selection for Sheets entry', {
    sessionId,
    columns: customColumns,
    isCustom: customColumns.length < 6
  });

  // 3. Format job data for prompt injection
  const { formattedData, rowCount } = formatJobDataForPrompt(jobData.jobs, customColumns);

  // 4. Determine sheet target
  let sheetTarget;

  // Check if user's original task mentions a specific Sheets URL
  const sheetsUrlMatch = originalTask.match(/docs\.google\.com\/spreadsheets\/d\/[a-zA-Z0-9_-]+/);
  if (sheetsUrlMatch) {
    sheetTarget = { type: 'url', url: 'https://' + sheetsUrlMatch[0], tabId: null };
    automationLogger.info('Sheets target: user-provided URL', { sessionId, url: sheetTarget.url });
  } else {
    // Check for existing Sheets tab
    const existingTab = await findExistingSheetsTab();
    if (existingTab) {
      sheetTarget = { type: 'existing', url: existingTab.url, tabId: existingTab.tabId };
      automationLogger.info('Sheets target: existing tab', { sessionId, tabId: existingTab.tabId });
    } else {
      sheetTarget = { type: 'new', url: 'https://docs.google.com/spreadsheets/create', tabId: null };
      automationLogger.info('Sheets target: new sheet', { sessionId });
    }
  }

  // 5. Build session.sheetsData
  session.sheetsData = {
    jobDataPrompt: formattedData,
    totalRows: rowCount,
    columns: customColumns,
    sheetTarget: sheetTarget,
    searchQuery: jobData.searchQuery,
    rowsWritten: 0,
    startedAt: Date.now()
  };

  // 5b. Generate sheet title from context
  session.sheetsData.sheetTitle = buildSheetTitle(session);

  // 6. Rewrite session task for Sheets-specific entry
  session.task = `Write ${rowCount} job listings to Google Sheets. Navigate to the sheet, write headers (${customColumns.join(', ')}) in row 1, then write all data rows. Use Name Box + Tab/Enter pattern. Verify each row after writing.`;

  // 7. Reset session iteration state (same pattern as launchNextCompanySearch)
  session.iterationCount = 0;
  session.stuckCounter = 0;
  session.consecutiveNoProgressCount = 0;
  session.actionHistory = [];
  session.stateHistory = [];
  session.lastDOMHash = null;
  session.lastDOMSignals = null;
  session.domHashes = [];
  session.actionSequences = [];
  session.sequenceRepeatCount = {};
  session.failedAttempts = {};
  session.failedActionDetails = {};
  session.urlHistory = [];
  session.lastUrl = null;
  session.status = 'running';

  // 8. Clear AI conversation history so Sheets entry starts fresh (Gap 2 fix)
  const ai = sessionAIInstances.get(sessionId);
  if (ai && typeof ai.clearConversationHistory === 'function') {
    ai.clearConversationHistory();
    automationLogger.info('Cleared AI conversation for Sheets entry transition', { sessionId });
  }

  // 9. Reset session timer for Sheets entry phase (Gap 3 fix)
  session.startTime = Date.now();

  // 10. Set iteration cap proportional to job count (enough for writing + verification)
  session.maxIterations = Math.max(jobData.jobs.length * 3, 30);

  // 11. Update task summary for progress overlay
  session.taskSummary = `Sheets data entry: 0/${rowCount} rows`;

  // 12. Send initial progress overlay update
  sendSessionStatus(session.tabId, {
    phase: 'sheets-entry',
    step: 'Starting Google Sheets data entry',
    status: `Writing 0/${rowCount} rows...`,
    taskName: session.task,
    iteration: 0,
    maxIterations: session.maxIterations,
    taskSummary: session.taskSummary
  });

  // 13. Persist session state
  persistSession(sessionId, session);

  // 12. Start automation loop with transition delay
  setTimeout(() => startAutomationLoop(sessionId), 500);

  automationLogger.info('Sheets data entry session launched', {
    sessionId,
    totalRows: rowCount,
    columns: customColumns,
    sheetTarget: sheetTarget.type,
    maxIterations: session.maxIterations
  });
}

/**
 * Sheets formatting orchestrator (Phase 13).
 * Launches a formatting pass after data entry completes.
 * Follows the same session-chaining pattern as startSheetsDataEntry.
 * @param {string} sessionId
 * @param {Object} session
 */
async function startSheetsFormatting(sessionId, session) {
  automationLogger.info('Starting Sheets formatting pass', { sessionId });

  const sd = session.sheetsData;

  // Edge case: no data was written -- skip formatting entirely
  if (!sd || sd.totalRows === 0) {
    automationLogger.info('No data rows to format -- skipping formatting', { sessionId });
    sd.formattingComplete = true;
    sd.formattingPhase = true;
    return; // Will fall through to normal completion on next check
  }

  const lastCol = String.fromCharCode(64 + sd.columns.length); // A=65, columns.length gives letter
  const dataRange = `A1:${lastCol}${sd.totalRows + 1}`;

  // Mark formatting phase active
  sd.formattingPhase = true;
  sd.formattingStep = 'starting';
  sd.dataRange = dataRange;
  sd.lastCol = lastCol;

  // Rewrite session task for formatting
  session.task = `Format the Google Sheet with professional styling. The sheet has ${sd.totalRows} data rows plus 1 header row (row 1), columns A through ${lastCol}. Data range: ${dataRange}. Apply: bold header row, center-aligned headers, dark background with white text, bottom border, freeze row 1, alternating row colors (white/light gray), blue text for Apply Link column, and auto-size all columns.`;

  // Reset iteration state (same pattern as startSheetsDataEntry)
  session.iterationCount = 0;
  session.stuckCounter = 0;
  session.consecutiveNoProgressCount = 0;
  session.actionHistory = [];
  session.stateHistory = [];
  session.lastDOMHash = null;
  session.lastDOMSignals = null;
  session.domHashes = [];
  session.actionSequences = [];
  session.sequenceRepeatCount = {};
  session.failedAttempts = {};
  session.failedActionDetails = {};
  session.urlHistory = [];
  session.lastUrl = null;
  session.status = 'running';

  // Clear AI conversation history so formatting starts fresh
  const ai = sessionAIInstances.get(sessionId);
  if (ai && typeof ai.clearConversationHistory === 'function') {
    ai.clearConversationHistory();
    automationLogger.info('Cleared AI conversation for formatting transition', { sessionId });
  }

  // Reset session timer for formatting phase (Gap 3 fix)
  session.startTime = Date.now();

  // Formatting needs fewer iterations than data entry (keyboard shortcuts are fast)
  session.maxIterations = 25;

  // Update task summary for progress overlay
  session.taskSummary = 'Formatting sheet...';

  // Send progress overlay update
  sendSessionStatus(session.tabId, {
    phase: 'sheets-formatting',
    step: 'Applying professional formatting',
    status: 'Formatting sheet...',
    taskName: session.task,
    iteration: 0,
    maxIterations: session.maxIterations,
    taskSummary: session.taskSummary
  });

  // Persist and launch
  persistSession(sessionId, session);
  setTimeout(() => startAutomationLoop(sessionId), 500);

  automationLogger.info('Sheets formatting session launched', {
    sessionId,
    dataRange,
    columns: sd.columns,
    maxIterations: session.maxIterations
  });
}

/**
 * Handle background-only data actions (storeJobData, getStoredJobs).
 * These are NOT multi-tab actions but are handled in the background script
 * because they interact with chrome.storage.local directly.
 * @param {Object} action - The action to execute with .tool and .params
 * @param {Object} session - The active session object
 * @returns {Promise<Object>} Action result
 */
async function handleBackgroundAction(action, session) {
  const { tool, params } = action;

  switch (tool) {
    case 'storeJobData': {
      const company = params?.company;
      const jobs = params?.jobs;
      if (!company || !Array.isArray(jobs)) {
        return { success: false, error: 'storeJobData requires company (string) and jobs (array) params' };
      }

      // Read existing accumulator
      const stored = await chrome.storage.local.get('fsbJobAccumulator');
      let accumulator = stored.fsbJobAccumulator || null;

      // Create new accumulator if none exists
      if (!accumulator) {
        accumulator = {
          sessionId: session?.sessionId || null,
          searchQuery: session?.task || '',
          companies: {},
          totalJobs: 0,
          startedAt: Date.now()
        };
      }

      // Annotate each job with metadata
      const annotatedJobs = jobs.map(job => ({
        ...job,
        company: company,
        extractedAt: Date.now()
      }));

      // Add/update company entry
      accumulator.companies[company] = {
        status: 'completed',
        jobs: annotatedJobs,
        error: null
      };

      // Recalculate total jobs across all companies
      accumulator.totalJobs = Object.values(accumulator.companies)
        .reduce((sum, entry) => sum + (entry.jobs ? entry.jobs.length : 0), 0);

      // Write back to storage
      await chrome.storage.local.set({ fsbJobAccumulator: accumulator });

      return {
        success: true,
        message: `Stored ${annotatedJobs.length} jobs for ${company}`,
        totalAccumulated: accumulator.totalJobs
      };
    }

    case 'getStoredJobs': {
      const stored = await chrome.storage.local.get('fsbJobAccumulator');
      const accumulator = stored.fsbJobAccumulator;

      if (!accumulator || !accumulator.companies) {
        return { success: true, jobs: [], totalJobs: 0, companies: [], searchQuery: '' };
      }

      // Flatten all jobs across all companies
      const allJobs = Object.values(accumulator.companies)
        .flatMap(entry => entry.jobs || []);

      return {
        success: true,
        jobs: allJobs,
        totalJobs: allJobs.length,
        companies: Object.keys(accumulator.companies),
        searchQuery: accumulator.searchQuery || ''
      };
    }

    default:
      return { success: false, error: `Unknown background action: ${tool}` };
  }
}

/**
 * LEGACY: Pre-v0.9.24 monolithic automation loop.
 * Replaced by runAgentLoop from ai/agent-loop.js (Phase 181, D-01/D-02).
 * Kept as unreachable fallback per D-03. No code paths call this function.
 * @deprecated Use runAgentLoop via handleStartAutomation instead.
 * @param {string} sessionId - The unique session identifier
 * @returns {Promise<void>}
 */
// ==========================================
// Autopilot sign-in (the login hook)
// ==========================================

/**
 * One pass of the login hook on the page autopilot is on: with Enable
 * Auto-Login on and a password box in domResponse (a getDOM read of the
 * tab), the login saved in the FSB vault for the site is filled and
 * submitted, or the side panel asks the user (unlock the vault, choose
 * one of several logins, or type one, which may be saved). A page is
 * handled once, unless a fill left the tab on the same URL.
 *
 * Resolves what happened:
 *   'signed_in'  a login was filled (from the vault, chosen, or typed);
 *                the page should be read again to check the sign-in;
 *   'reread'     the vault was unlocked, or the page changed before the
 *                fill: read the page and run the hook again;
 *   'continued'  nothing to do here, or the user skipped, or the fill
 *                failed: the AI handles the page.
 */
async function fsbLoginHookPass(session, sessionId, domResponse, settings) {
  const currentUrl = domResponse.structuredDOM.url;
  const enableLogin = settings.enableLogin === true;
  const domElements = domResponse.structuredDOM?.elements || [];
  const domForms = domResponse.structuredDOM?.htmlContext?.pageStructure?.forms || [];
  const hasPasswordField = domElements.some(el =>
    el.type === 'input' && (
      el.inputType === 'password' ||
      el.attributes?.type === 'password' ||
      (el.id && el.id.includes('password')) ||
      el.selectors?.some(s => typeof s === 'string' && s.includes('type="password"'))
    )
  ) || domForms.some(f => f.fields?.some(field => field.type === 'password'));

  if (enableLogin && hasPasswordField && !session._loginHandledForUrl?.includes(currentUrl)) {
    const loginDomain = secureConfig.normalizeDomain(currentUrl);
    // Credentials are only filled into this origin, even if the tab moves
    // while the vault or the user is answering.
    const loginOrigin = fsbReplayOrigin(currentUrl);
    // A refused fill means this DOM snapshot is stale: the page is read
    // again instead of the old one going to the AI.
    const pageChanged = () => {
      automationLogger.info('Page changed before the login fill, nothing was filled', { sessionId, domain: loginDomain });
      return 'reread';
    };
    automationLogger.debug('Login page detected', { sessionId, domain: loginDomain, url: currentUrl });

    // Track that we've handled login for this URL to avoid repeated prompts
    if (!session._loginHandledForUrl) session._loginHandledForUrl = [];

    // Look the site up in the FSB vault (self.fsbVault, only what agents
    // may use). Like fill_credential, this never guesses between several
    // matching logins (personal and work, say): it gets
    // multiple_credentials, and the user is asked below instead of the
    // newest login being submitted. A vault that is not open is not read
    // here: the side panel asks for its PIN first, or, with no vault yet,
    // for the login itself.
    const loginVault = fsbVaultApi();
    const loginStatus = await fsbLoginVaultCall('status');
    let lookup = null;
    if (loginVault && loginStatus.ok && loginStatus.state === 'unlocked') {
      try {
        lookup = await loginVault.resolveLogin(currentUrl, { requireUnique: true });
      } catch (_error) {
        lookup = { ok: false, errorCode: 'vault_unavailable' };
      }
    }
    const savedCred = lookup && lookup.ok ? lookup.login : null;
    if (lookup && !lookup.ok && lookup.errorCode === 'multiple_credentials') {
      automationLogger.info('Several saved logins match this site; asking the user instead of choosing one', {
        sessionId,
        domain: loginDomain,
        candidates: Array.isArray(lookup.candidates) ? lookup.candidates.length : 0
      });
    } else if (lookup && !lookup.ok && lookup.errorCode !== 'credential_not_found') {
      automationLogger.info('Vault lookup unavailable on login page', { sessionId, domain: loginDomain, errorCode: lookup.errorCode });
    } else if (!lookup) {
      automationLogger.info('The FSB vault is not open on login page', { sessionId, domain: loginDomain, state: loginStatus.state || 'unavailable' });
    }

    if (savedCred && (savedCred.username || savedCred.password)) {
      // SILENT AUTO-FILL: use the login saved in the vault
      automationLogger.info('Auto-filling a login from the FSB vault', { sessionId, domain: loginDomain });

      sendSessionStatus(session.tabId, {
        phase: 'acting',
        taskName: session.task,
        iteration: session.iterationCount,
        maxIterations: session.maxIterations || 100,
        statusText: 'Signing in...',
        animatedHighlights: session.animatedActionHighlights
      });

      const signinProgress = calculateProgress(session);
      chrome.runtime.sendMessage({
        action: 'statusUpdate',
        sessionId,
        message: 'Signing in...',
        iteration: session.iterationCount,
        maxIterations: session.maxIterations || 100,
        progressPercent: signinProgress.progressPercent,
        estimatedTimeRemaining: signinProgress.estimatedTimeRemaining
      }).catch((err) => {
        console.warn('[FSB] statusUpdate sendMessage delivery failed', { sessionId, error: err && err.message });
      });

      const fillResult = await fillCredentialsOnPage(session.tabId, savedCred, domResponse.structuredDOM, loginOrigin);

      automationLogger.debug('Auto-fill result', { sessionId, success: fillResult?.success, filledUsername: fillResult?.filledUsername, filledPassword: fillResult?.filledPassword ? '***' : false, usernameVerified: fillResult?.usernameVerified, passwordVerified: fillResult?.passwordVerified });

      if (fillResult?.originChanged) {
        return pageChanged();
      }

      if (fillResult?.success) {
        fsbSendVaultRow(sessionId, fsbSignedInRow(savedCred, fillResult));
        session._loginHandledForUrl.push(currentUrl);

        // Wait for page to settle after login submission
        await new Promise(r => setTimeout(r, 2000));

        // Check if login actually succeeded (URL changed = redirect after login)
        try {
          const tab = await chrome.tabs.get(session.tabId);
          const newUrl = tab?.url || '';
          if (newUrl === currentUrl) {
            // Still on login page - login may have failed, allow re-detection
            const idx = session._loginHandledForUrl.indexOf(currentUrl);
            if (idx !== -1) session._loginHandledForUrl.splice(idx, 1);
            automationLogger.debug('Still on login page after fill - re-enabling detection', { sessionId });
          }
        } catch (e) { /* tab may be gone */ }

        // Auto-fill succeeded: the page is read again to check the sign-in.
        return 'signed_in';
      }
      // Auto-fill failed -- fall through to AI call so it can handle the login form
      automationLogger.info('Auto-fill failed, deferring to AI for login handling', { sessionId, domain: loginDomain });
      session._loginHandledForUrl.push(currentUrl); // Prevent re-triggering hook next iteration
    } else {
      // NO SAVED LOGIN TO FILL: interrupt sidepanel for credentials
      const loginFields = extractLoginFields(domResponse.structuredDOM);
      // An https login exists but this page is plain http: a refusal on
      // purpose, so FSB does not ask the user to type one here either.
      if (lookup && lookup.errorCode === 'credential_needs_https') {
        fsbSendVaultRow(sessionId, { outcome: 'not_https', domain: loginDomain });
        session._loginHandledForUrl.push(currentUrl);
      } else {
        // The vault needs its PIN first (locked, or FSB 0.9.95's vault
        // waits for its own): the side panel asks for it, then this hook
        // looks the site up again.
        const unlockAsk = fsbLoginUnlockAsk(loginStatus, lookup,
          !!session._loginUnlockAskedForUrl?.includes(currentUrl));
        // "Save to FSB vault" is offered when an open vault has nothing
        // for this site, or when there is no vault yet (saving makes one,
        // with a PIN chosen in the side panel). Never next to several
        // matching logins, and never while the vault stays locked.
        const canSave = !!(loginStatus.ok && loginStatus.state === 'unlocked'
          && lookup && lookup.errorCode === 'credential_not_found');
        const createVault = !unlockAsk && fsbLoginVaultCanCreate(loginStatus);
        if (unlockAsk) {
          automationLogger.info('The FSB vault is locked on login page; asking the user to unlock it', { sessionId, domain: loginDomain, legacy: unlockAsk.legacy });
          if (!session._loginUnlockAskedForUrl) session._loginUnlockAskedForUrl = [];
          session._loginUnlockAskedForUrl.push(currentUrl);
        } else {
          automationLogger.info('No saved login for site, requesting from user', { sessionId, domain: loginDomain });
        }

        chrome.runtime.sendMessage({
          action: 'loginDetected',
          sessionId,
          domain: loginDomain,
          fields: loginFields,
          canSave,
          createVault,
          vaultLocked: !!unlockAsk,
          legacy: !!(unlockAsk && unlockAsk.legacy),
          pinLength: unlockAsk ? unlockAsk.pinLength : null,
          typeCanSave: !!(unlockAsk && unlockAsk.typeCanSave),
          retryAfterMs: unlockAsk ? unlockAsk.retryAfterMs : 0,
          // Several logins match: the side panel lets the user pick one.
          candidates: fsbLoginCandidates(lookup)
        }).catch((err) => {
          console.warn('[FSB] loginDetected sendMessage delivery failed', { sessionId, error: err && err.message });
        });

        // PAUSE: wait for user response
        const userResponse = await waitForLoginResponse(sessionId);

        if (userResponse.action === 'loginVaultUnlocked') {
          // The PIN went from the side panel to the vault; the answer only
          // says it opened. Look the site up again on a fresh read of the
          // page.
          const opened = await fsbLoginVaultCall('status');
          if (opened.ok && opened.state === 'unlocked') {
            automationLogger.info('The FSB vault was unlocked in the side panel; looking the site up again', { sessionId, domain: loginDomain });
            return 'reread';
          }
          automationLogger.info('The FSB vault is still not open, deferring to AI', { sessionId, domain: loginDomain });
          session._loginHandledForUrl.push(currentUrl);
        } else if (userResponse.action === 'loginAccountChosen') {
          // The user picked one of several matching logins.
          const chosen = await fsbResolveChosenLogin(currentUrl, userResponse.itemId);
          if (chosen && chosen.login) {
            const chosenFill = await fillCredentialsOnPage(session.tabId, chosen.login, domResponse.structuredDOM, loginOrigin);
            if (chosenFill?.originChanged) {
              return pageChanged();
            }
            if (chosenFill?.success) {
              fsbSendVaultRow(sessionId, fsbSignedInRow(chosen.login, chosenFill));
              session._loginHandledForUrl.push(currentUrl);
              // Wait for page to settle after login submission
              await new Promise(r => setTimeout(r, 2000));
              return 'signed_in';
            }
          }
          automationLogger.info('Chosen login could not be filled, deferring to AI', { sessionId, domain: loginDomain });
          session._loginHandledForUrl.push(currentUrl);
        } else if (userResponse.action === 'loginFormSubmitted') {
          // Fill the form on page
          const directFillResult = await fillCredentialsOnPageDirect(session.tabId, {
            expectedOrigin: loginOrigin,
            usernameSelector: loginFields.usernameSelector,
            passwordSelector: loginFields.passwordSelector,
            submitSelector: loginFields.submitSelector,
            username: userResponse.credentials.username,
            password: userResponse.credentials.password
          });

          if (directFillResult?.originChanged) {
            return pageChanged();
          }

          if (directFillResult?.success) {
            // Then save it, if the user asked and the prompt offered it.
            let savedToVault = false;
            if (userResponse.save === true && (canSave || createVault)) {
              const saved = await fsbSaveTypedLogin(loginOrigin, userResponse.credentials,
                createVault ? userResponse.newPin : '');
              savedToVault = saved.saved === true;
              automationLogger.info('Save typed login to the FSB vault', {
                sessionId,
                domain: loginDomain,
                saved: savedToVault,
                errorCode: saved.saved ? undefined : saved.errorCode
              });
            }
            fsbSendVaultRow(sessionId, { outcome: 'signed_in_typed', domain: loginDomain, saved: savedToVault });
            session._loginHandledForUrl.push(currentUrl);

            // Wait for page to settle
            await new Promise(r => setTimeout(r, 2000));

            // Check if login actually succeeded (URL changed = redirect after login)
            try {
              const tab = await chrome.tabs.get(session.tabId);
              const newUrl = tab?.url || '';
              if (newUrl === currentUrl) {
                const idx = session._loginHandledForUrl.indexOf(currentUrl);
                if (idx !== -1) session._loginHandledForUrl.splice(idx, 1);
                automationLogger.debug('Still on login page after direct fill - re-enabling detection', { sessionId });
              }
            } catch (e) { /* tab may be gone */ }

            // Direct fill succeeded: the page is read again.
            return 'signed_in';
          }
          // Direct fill failed -- fall through to AI
          automationLogger.info('Direct credential fill failed, deferring to AI', { sessionId, domain: loginDomain });
          session._loginHandledForUrl.push(currentUrl);
        } else {
          // User skipped - mark as handled so we don't prompt again
          session._loginHandledForUrl.push(currentUrl);
          // An unlock nobody answered: the chat says the vault is locked.
          if (unlockAsk && userResponse.reason === 'timeout') {
            fsbSendVaultRow(sessionId, { outcome: 'vault_locked' });
          }
          // Continue automation, AI will handle as it can
        }
      }
    }
  }

  return 'continued';
}

// Passes of the login hook before the model is asked: a fill after the
// vault was unlocked, or after the page changed, takes a second pass.
const FSB_SIGN_IN_PASSES = 3;
// Sign-ins on one page in one run. A sign-in that leaves the tab on the
// same URL may be a two-step form, so the hook may fill there once more,
// but not before every turn: a wrong saved password would otherwise be
// submitted again and again, until the site locked the account.
const FSB_SIGN_INS_PER_PAGE = 2;

// The tab's top-frame URL and whether it shows a password box, or null
// when the page cannot be read (a browser page, a tab that went away).
// Cheap enough to run before every model turn; the full page read waits
// for a password box.
async function fsbLoginPageProbe(tabId) {
  try {
    const results = await chrome.scripting.executeScript({
      target: { tabId, frameIds: [0] },
      func: () => ({
        url: location.href,
        passwordBox: !!document.querySelector('input[type="password" i], input[id*="password" i]')
      })
    });
    const page = results && results[0] && results[0].result;
    return page && typeof page.url === 'string' ? page : null;
  } catch (_error) {
    return null;
  }
}

/**
 * Autopilot sign-in, before each model turn: ai/agent-loop.js
 * runAgentIteration calls it as options.signInOnLoginPage. With Enable
 * Auto-Login on and a password box on the tab's page, it reads the page
 * and runs the login hook (fsbLoginHookPass) until the hook has nothing
 * more to do there: a login saved in the FSB vault fills, or the side
 * panel asks the user. Resolves a note for the model when FSB signed in,
 * or '' otherwise, and '' once the run has stopped. A note never holds a
 * secret.
 */
async function fsbAutopilotSignIn(sessionId, session) {
  if (!session || typeof session.tabId !== 'number') return '';
  let settings;
  try {
    settings = await config.getAll();
  } catch (_error) {
    return '';
  }
  if (!settings || settings.enableLogin !== true) return '';
  const live = () => activeSessions.get(sessionId) === session && !isSessionTerminating(sessionId);
  if (!session._loginSignInsForUrl) session._loginSignInsForUrl = {};
  let signedInOn = '';
  for (let pass = 0; pass < FSB_SIGN_IN_PASSES && live(); pass += 1) {
    const page = await fsbLoginPageProbe(session.tabId);
    if (!page || !page.passwordBox || session._loginHandledForUrl?.includes(page.url)
        || (session._loginSignInsForUrl[page.url] || 0) >= FSB_SIGN_INS_PER_PAGE) {
      break;
    }
    let domResponse = null;
    try {
      domResponse = await sendMessageWithRetry(session.tabId, {
        action: 'getDOM',
        options: {
          useIncrementalDiff: false,
          maxElements: settings.maxDOMElements || 2000,
          prioritizeViewport: settings.prioritizeViewport !== false
        }
      });
    } catch (_error) {
      domResponse = null;
    }
    const url = domResponse && domResponse.structuredDOM && domResponse.structuredDOM.url;
    if (typeof url !== 'string' || !url) break;
    const step = await fsbLoginHookPass(session, sessionId, domResponse, settings);
    if (step === 'signed_in') {
      session._loginSignInsForUrl[url] = (session._loginSignInsForUrl[url] || 0) + 1;
      signedInOn = secureConfig.normalizeDomain(url) || 'this site';
      break;
    }
    if (step !== 'reread') break;
  }
  if (!signedInOn || !live()) return '';
  return 'FSB filled the sign-in form on ' + signedInOn + ' with a saved login, or one the user typed in FSB\'s side panel; '
    + 'the password is never shown to you. Read the page again before you go on: if the sign-in form is still there, '
    + 'click its sign-in button once, and if that does not sign in, tell the user. '
    + 'Never ask for a password, PIN or one-time code in chat, and never type one.';
}

async function startAutomationLoop(sessionId) {
  if (globalThis.FsbPlatform?.caps?.builtInAI === false) return;
  const session = activeSessions.get(sessionId);

  // RACE CONDITION FIX: Check if session is terminating before starting iteration
  if (isSessionTerminating(sessionId)) {
    automationLogger.debug('Session is terminating, exiting loop', { sessionId });
    return;
  }

  // Track the current loop iteration as a promise for cleanup coordination
  let loopResolve;
  session.loopPromise = new Promise(resolve => { loopResolve = resolve; });

  session.iterationCount++;

  // Update content script with iteration progress
  sendSessionStatus(session.tabId, {
    phase: 'analyzing',
    taskName: session.task,
    iteration: session.iterationCount,
    maxIterations: session.maxIterations || 100,
    animatedHighlights: session.animatedActionHighlights,
    statusText: null,  // Don't carry over previous action text; let content script show "Analyzing page..."
    ...calculateProgress(session),
    taskSummary: session.taskSummary || null
  });

  // Fallback: clean up overlays on previous tab if a tab switch occurred
  if (session.previousTabId && session.previousTabId !== session.tabId) {
    sendSessionStatus(session.previousTabId, { phase: 'ended', reason: 'tab_switch' });
    session.previousTabId = null;
  }

  // === SAFETY NET: Absolute iteration cap and session time limit ===
  const ABSOLUTE_MAX_ITERATIONS = session.maxIterations || 100;
  const MAX_SESSION_DURATION = 5 * 60 * 1000; // 5 minutes
  const sessionAge = Date.now() - (session.startTime || Date.now());

  if (session.iterationCount > ABSOLUTE_MAX_ITERATIONS) {
    automationLogger.warn('Absolute iteration cap reached', {
      sessionId,
      iterationCount: session.iterationCount,
      maxIterations: ABSOLUTE_MAX_ITERATIONS
    });
    session.status = 'max_iterations';

    const duration = Date.now() - session.startTime;
    const finalResult = 'Reached the maximum number of iterations (' + ABSOLUTE_MAX_ITERATIONS + '). ' +
      'The task may be too complex for a single session. Try breaking it into smaller steps.';

    automationLogger.logSessionEnd(sessionId, 'max_iterations', session.actionHistory.length, duration);
    automationLogger.saveSession(sessionId, session);
      extractAndStoreMemories(sessionId, session).catch(() => {});

    endSessionOverlays(session, 'max_iterations');
    finalizeSessionMetrics(sessionId, false);
    idleSession(sessionId); // Idle instead of cleanup -- allow follow-up continuation

    fsbBroadcastAutomationLifecycle({
      action: 'automationComplete',
      sessionId,
      // QT-uof-2 (BROADCAST-tabId-THREAD)
      tabId: (session && typeof session.tabId === 'number') ? session.tabId : null,
      // QT-7bi-02 parity: thread the originating conversation so the sidepanel
      // fallback never targets the currently-visible one.
      conversationId: (session && session.conversationId) || null,
      historySessionId: (session && session.historySessionId) || sessionId,
      result: finalResult,
      partial: true,
      reason: 'max_iterations',
      task: session.task
    }).catch((err) => {
      console.warn('[FSB] automationComplete sendMessage delivery failed', { sessionId, reason: 'max_iterations', error: err && err.message });
    });

    loopResolve?.();
    return;
  }

  if (sessionAge > MAX_SESSION_DURATION) {
    automationLogger.warn('Session time limit exceeded', {
      sessionId,
      sessionAge,
      maxDuration: MAX_SESSION_DURATION,
      iterationCount: session.iterationCount
    });
    session.status = 'timeout';

    const finalResult = 'Session timed out after ' + Math.round(sessionAge / 1000) + ' seconds. ' +
      'Try breaking the task into smaller steps.';

    automationLogger.logSessionEnd(sessionId, 'timeout', session.actionHistory.length, sessionAge);
    automationLogger.saveSession(sessionId, session);
      extractAndStoreMemories(sessionId, session).catch(() => {});

    endSessionOverlays(session, 'timeout');
    finalizeSessionMetrics(sessionId, false);
    idleSession(sessionId); // Idle instead of cleanup -- allow follow-up continuation

    fsbBroadcastAutomationLifecycle({
      action: 'automationComplete',
      sessionId,
      // QT-uof-2 (BROADCAST-tabId-THREAD)
      tabId: (session && typeof session.tabId === 'number') ? session.tabId : null,
      // QT-7bi-02 parity: thread the originating conversation so the sidepanel
      // fallback never targets the currently-visible one.
      conversationId: (session && session.conversationId) || null,
      historySessionId: (session && session.historySessionId) || sessionId,
      result: finalResult,
      partial: true,
      reason: 'timeout',
      task: session.task
    }).catch((err) => {
      console.warn('[FSB] automationComplete sendMessage delivery failed', { sessionId, reason: 'timeout', error: err && err.message });
    });

    loopResolve?.();
    return;
  }

  // FSB TIMING: Track iteration start time
  const iterationStart = Date.now();

  // PART 3: Add cumulative session elapsed time
  const sessionElapsed = Date.now() - (session.startTime || Date.now());
  automationLogger.logTiming(sessionId, 'LOOP', 'iteration_start', 0, {
    iteration: session.iterationCount,
    sessionElapsedMs: sessionElapsed,
    sessionElapsedFormatted: formatDuration(sessionElapsed)
  });

  // Track iteration in performance metrics
  const sessionStats = performanceMetrics.sessionStats.get(sessionId);
  if (sessionStats) {
    sessionStats.iterations = session.iterationCount;
  }

  // Log iteration with session elapsed context
  automationLogger.debug('Iteration start', {
    sessionId,
    iteration: session.iterationCount,
    sessionElapsedMs: sessionElapsed,
    sessionElapsedFormatted: formatDuration(sessionElapsed),
    stuckCounter: session.stuckCounter
  });
  automationLogger.logIteration(sessionId, session.iterationCount, session.lastDOMHash, session.stuckCounter);

  // Debug mode: Log iteration start
  debugLog('Iteration start', {
    sessionId,
    iterationCount: session.iterationCount,
    stuckCounter: session.stuckCounter
  });

  try {
    // SECURITY: Only inject content script into authorized tabs (original tab or allowedTabs whitelist)
    if (session.tabId !== session.originalTabId && !(session.allowedTabs || []).includes(session.tabId)) {
      throw new Error(`Security violation: Attempted to inject content script into unauthorized tab ${session.tabId}. Session allowed tabs: [${session.originalTabId}, ${(session.allowedTabs || []).join(', ')}].`);
    }

    // Content script is now injected via manifest.json content_scripts
    // Verify it's responding with enhanced retry logic
    try {
      let healthOk = false;
      const maxHealthRetries = 5;
      const healthRetryDelay = 500;

      // PART 4: Track health check recovery timing
      const recoveryStart = Date.now();
      let wasReinjected = false;
      let healthCheckAttempts = 0;

      for (let attempt = 1; attempt <= maxHealthRetries; attempt++) {
        healthCheckAttempts = attempt;

        // Early exit: check if tab still exists before retrying
        try {
          await chrome.tabs.get(session.tabId);
        } catch {
          automationLogger.warn('Tab no longer exists, aborting health check', { sessionId, tabId: session.tabId });
          healthOk = false;
          break;
        }

        // FIX: Log the health check attempt WITHOUT claiming success yet
        // Previously logged success:true before the check ran, making comm logs misleading
        automationLogger.logComm(sessionId, 'health', 'healthCheck_attempt', true, { tabId: session.tabId, attempt, maxRetries: maxHealthRetries });
        healthOk = await checkContentScriptHealth(session.tabId);

        // Log the ACTUAL result of the health check
        automationLogger.logComm(sessionId, 'health', 'healthCheck', healthOk, { tabId: session.tabId, attempt, status: healthOk ? 'healthy' : 'failed' });

        if (healthOk) {
          break;
        }

        if (attempt < maxHealthRetries) {
          // Try re-injecting content script on later attempts
          if (attempt >= 3) {
            automationLogger.logRecovery(sessionId, 'health_fail', 're-inject', 'attempt', { tabId: session.tabId, attempt });
            try {
              await ensureContentScriptInjected(session.tabId);
              wasReinjected = true;
            } catch (e) {
              automationLogger.logRecovery(sessionId, 'health_fail', 're-inject', 'failed', { tabId: session.tabId, error: e.message });
            }
          }
          await new Promise(resolve => setTimeout(resolve, healthRetryDelay * attempt));
        }
      }

      if (!healthOk) {
        throw new Error('Content script not responding to health check after multiple attempts');
      }

      // PART 4: Log recovery duration if it took significant time
      const recoveryDuration = Date.now() - recoveryStart;
      if (recoveryDuration > 2000) {
        automationLogger.info('Health check recovery completed', {
          sessionId,
          recoveryDurationMs: recoveryDuration,
          recoveryDurationFormatted: formatDuration(recoveryDuration),
          attempts: healthCheckAttempts,
          method: wasReinjected ? 'content_script_reinjection' : 'retry'
        });
      }

      automationLogger.logComm(sessionId, 'health', 'verified', true, { tabId: session.tabId, recoveryDurationMs: recoveryDuration });
    } catch (healthError) {
      automationLogger.logComm(sessionId, 'health', 'healthCheck', false, { tabId: session.tabId, error: healthError.message });

      // Get tab URL for error message
      let tabUrl = 'unknown';
      try {
        const tab = await chrome.tabs.get(session.tabId);
        tabUrl = tab.url;
      } catch (e) {}

      // Send error to UI
      fsbBroadcastAutomationLifecycle({
        action: 'automationError',
        sessionId: sessionId,
        error: `Failed to communicate with the page (${tabUrl}). The content script may not have loaded yet. Try refreshing the page. Error: ${healthError.message}`,
        task: session.task
      }).catch((err) => {
        console.warn('[FSB] automationError sendMessage delivery failed', { sessionId, error: err && err.message });
      });

      // Stop the session
      session.status = 'failed';
      const duration = Date.now() - session.startTime;
      automationLogger.logSessionEnd(sessionId, 'failed', session.actionHistory.length, duration);
      automationLogger.saveSession(sessionId, session);
      extractAndStoreMemories(sessionId, session).catch(() => {});
      endSessionOverlays(session, 'error');
      cleanupSession(sessionId);
      return;
    }

    // Get current DOM state with enhanced error handling
    // SPEED-02: Check for pending prefetch first
    let domResponse;
    let usedPrefetch = false;
    try {
      // PERF: Use session-cached DOM settings instead of reading from storage each iteration
      const settings = session.domSettings || { domOptimization: true, maxDOMElements: 2000, prioritizeViewport: true };
      const domOptimizationEnabled = settings.domOptimization !== false;

      // FSB TIMING: Track DOM fetch time
      const domFetchStart = Date.now();

      // SPEED-02: Try to use pending prefetch if available
      if (pendingDOMPrefetch) {
        automationLogger.debug('Using pending DOM prefetch', { sessionId, iteration: session.iterationCount });
        try {
          domResponse = await pendingDOMPrefetch;
          usedPrefetch = true;
          if (domResponse && domResponse.success) {
            // Safety net: verify prefetch URL matches current tab URL
            // Catches stale prefetches from before navigation (e.g., click that redirects)
            try {
              const currentTab = await chrome.tabs.get(session.tabId);
              const prefetchUrl = domResponse.structuredDOM?.url || domResponse.structuredDOM?.htmlContext?.pageStructure?.url || '';
              const tabUrl = currentTab?.url || '';
              if (prefetchUrl && tabUrl) {
                const prefetchOrigin = new URL(prefetchUrl).origin;
                const tabOrigin = new URL(tabUrl).origin;
                if (prefetchOrigin !== tabOrigin) {
                  automationLogger.debug('Prefetch URL mismatch, fetching fresh DOM', {
                    sessionId, prefetchUrl, tabUrl
                  });
                  domResponse = null; // Discard stale prefetch
                  usedPrefetch = false;
                }
              }
            } catch (urlCheckErr) {
              // URL check failed - still use the prefetch rather than failing
              automationLogger.debug('Prefetch URL verification failed, using prefetch anyway', {
                sessionId, error: urlCheckErr.message
              });
            }

            if (domResponse) {
              automationLogger.logTiming(sessionId, 'DOM', 'prefetch_consumed', Date.now() - domFetchStart, {
                tabId: session.tabId,
                source: 'prefetch'
              });
            }
          } else {
            // Prefetch returned invalid response, fetch normally
            automationLogger.debug('Prefetch response invalid, fetching normally', { sessionId });
            domResponse = null;
          }
        } catch (prefetchErr) {
          // Prefetch failed, will fetch normally
          automationLogger.debug('Prefetch await failed, fetching normally', {
            sessionId,
            error: prefetchErr.message
          });
          domResponse = null;
        }
        pendingDOMPrefetch = null; // Clear regardless of success
      }

      // If no prefetch or prefetch failed, fetch normally
      if (!domResponse) {
        automationLogger.logDOMOperation(sessionId, 'request', {
          iteration: session.iterationCount,
          useIncrementalDiff: domOptimizationEnabled,
          maxElements: settings.maxDOMElements || 2000,
          prioritizeViewport: settings.prioritizeViewport !== false
        });

        const getDOMPayload = {
          action: 'getDOM',
          options: {
            useIncrementalDiff: domOptimizationEnabled,
            maxElements: settings.maxDOMElements || 2000,
            prioritizeViewport: settings.prioritizeViewport !== false,
            includeCompactSnapshot: true
          }
        };

        // Log outgoing message for comprehensive session logging
        automationLogger.logContentMessage(sessionId, 'send', 'getDOM', getDOMPayload, null);

        domResponse = await sendMessageWithRetry(session.tabId, getDOMPayload);
        automationLogger.logTiming(sessionId, 'DOM', 'fetch', Date.now() - domFetchStart, {
          tabId: session.tabId,
          source: 'direct'
        });
      }

      // Log received DOM response
      automationLogger.logContentMessage(sessionId, 'receive', 'getDOM', null, {
        success: domResponse?.success,
        elementCount: domResponse?.structuredDOM?.elements?.length || 0
      });
    } catch (messageError) {
      // Check if this is a restricted URL error
      let tabInfo;
      try {
        tabInfo = await chrome.tabs.get(session.tabId);
      } catch (tabError) {
        throw new Error('Tab has been closed or is no longer accessible.');
      }
      
      if (isRestrictedURL(tabInfo.url)) {
        const pageType = getPageTypeDescription(tabInfo.url);
        throw new Error(`Cannot access ${pageType} (${tabInfo.url}). The page navigated to a restricted URL that extensions cannot automate. Please navigate to a regular website to continue automation.`);
      }
      
      // Other message sending errors
      throw new Error(`Failed to communicate with the page (${tabInfo.url}). This may happen if the page is still loading, has security restrictions, or the content script failed to load. Error: ${messageError.message}`);
    }
    
    // Check if DOM response is valid
    if (!domResponse || !domResponse.success || !domResponse.structuredDOM) {
      throw new Error('Failed to get DOM state from content script. Response: ' + JSON.stringify(domResponse));
    }

    // PERF: Event-driven SPA element detection (replaces 6-iteration polling loop)
    // Uses MutationObserver in content script to detect elements as soon as they render
    const initialElementCount = domResponse.structuredDOM.elements?.length || 0;
    const initialTotalElements = domResponse.structuredDOM._totalElements || initialElementCount;
    const urlRecentlyChanged = session.lastUrl && session.lastUrl !== domResponse.structuredDOM.url;

    if (initialTotalElements === 0 && (urlRecentlyChanged || session.iterationCount <= 2)) {
      automationLogger.debug('Zero elements detected after navigation, waiting for SPA render', {
        sessionId,
        url: domResponse.structuredDOM.url,
        iteration: session.iterationCount
      });

      if (isSessionTerminating(sessionId)) {
        loopResolve?.();
        return;
      }

      try {
        const waitResult = await sendMessageWithRetry(session.tabId, {
          action: 'waitForInteractiveElements',
          timeout: 3000
        });

        if (waitResult?.found) {
          automationLogger.debug('SPA elements appeared via MutationObserver', {
            sessionId,
            elementCount: waitResult.elementCount,
            waitTime: waitResult.waitTime
          });

          // Fetch fresh DOM now that elements exist
          domResponse = await sendMessageWithRetry(session.tabId, {
            action: 'getDOM',
            options: {
              useIncrementalDiff: false,
              maxElements: settings.maxDOMElements || 2000,
              prioritizeViewport: settings.prioritizeViewport !== false,
              includeCompactSnapshot: true
            }
          });
        } else {
          automationLogger.debug('SPA wait timed out, proceeding with empty DOM', {
            sessionId,
            waitTime: waitResult?.waitTime
          });
        }
      } catch (e) {
        automationLogger.debug('SPA MutationObserver wait failed, proceeding', { sessionId, error: e.message });
      }
    }

    // Log DOM response details
    const domData = domResponse.structuredDOM;
    automationLogger.logDOMOperation(sessionId, 'received', {
      isDelta: domData._isDelta || false,
      type: domData.type || 'full',
      payloadSize: JSON.stringify(domData).length,
      optimization: domData.optimization || {}
    });

    // Log DOM state for comprehensive session logging
    automationLogger.logDOMState(sessionId, domData, session.iterationCount);

    // Debug mode: Log DOM received
    debugLog('DOM received', {
      elementCount: domData?.elements?.length,
      url: domData?.url
    });

    // Create hash of current DOM state
    const currentDOMHash = createDOMHash(domResponse.structuredDOM);
    const currentDOMSignals = createDOMSignals(domResponse.structuredDOM);
    const currentUrl = domResponse.structuredDOM.url;
    
    // Track URL changes
    let urlChanged = false;
    const previousUrl = session.lastUrl || null; // Capture before overwriting
    if (session.lastUrl) {
      urlChanged = currentUrl !== session.lastUrl;
      if (urlChanged) {
        session.urlHistory.push({
          url: currentUrl,
          timestamp: Date.now(),
          iteration: session.iterationCount
        });
        automationLogger.logNavigation(sessionId, 'change', session.lastUrl, currentUrl, { iteration: session.iterationCount });
      }
    }
    session.lastUrl = currentUrl;
    
    // Multi-signal change detection: compare current signals against previous
    const changeResult = compareSignals(currentDOMSignals, session.lastDOMSignals);

    // Build structured change descriptor with human-readable summary
    const changeSignals = {
      changed: changeResult.changed,
      channels: changeResult.channels,
      summary: []
    };

    if (changeResult.channels.length === 1 && changeResult.channels[0] === 'initial') {
      changeSignals.summary = ['First DOM snapshot -- no comparison available'];
    } else {
      // Structural channel: diff topTypes to report WHICH element types appeared/disappeared
      if (changeResult.channels.includes('structural')) {
        const prevTopTypes = parseTopTypes(session.lastDOMSignals?._raw?.topTypes);
        const currTopTypes = parseTopTypes(currentDOMSignals._raw.topTypes);
        let structuralItems = [];

        // Types in current but not previous
        for (const [type, count] of currTopTypes) {
          if (!prevTopTypes.has(type)) {
            structuralItems.push(`${type} elements appeared`);
          }
        }
        // Types in previous but not current
        for (const [type, count] of prevTopTypes) {
          if (!currTopTypes.has(type)) {
            structuralItems.push(`${type} elements removed`);
          }
        }
        // Types with count changes
        for (const [type, count] of currTopTypes) {
          if (prevTopTypes.has(type) && prevTopTypes.get(type) !== count) {
            const countDelta = count - prevTopTypes.get(type);
            structuralItems.push(`${Math.abs(countDelta)} ${type} elements ${countDelta > 0 ? 'added' : 'removed'}`);
          }
        }
        // Edge case: hashes differ but topTypes maps are identical
        if (structuralItems.length === 0) {
          structuralItems.push('element structure changed');
        }

        // Append overall element count delta to last structural item
        const prevCount = session.lastDOMSignals?._raw?.elementCount || 0;
        const currCount = currentDOMSignals._raw.elementCount;
        if (prevCount !== currCount) {
          const countDelta = currCount - prevCount;
          structuralItems[structuralItems.length - 1] += ` (${Math.abs(countDelta)} elements net ${countDelta > 0 ? 'added' : 'removed'})`;
        }

        changeSignals.summary.push(...structuralItems);
      }

      // Content channel
      if (changeResult.channels.includes('content')) {
        changeSignals.summary.push('page content changed (text or input values)');
      }

      // Interaction channel
      if (changeResult.channels.includes('interaction')) {
        changeSignals.summary.push('element states changed (disabled, checked, or readonly)');
      }

      // Page state channel: report specific changes
      if (changeResult.channels.includes('pageState')) {
        const prevFlags = session.lastDOMSignals?._raw?.pageStateFlags;
        const currFlags = currentDOMSignals._raw.pageStateFlags;
        if (prevFlags) {
          if (!prevFlags.hasModal && currFlags.hasModal) changeSignals.summary.push('modal/dialog opened');
          if (prevFlags.hasModal && !currFlags.hasModal) changeSignals.summary.push('modal/dialog closed');
          if (!prevFlags.hasAlert && currFlags.hasAlert) changeSignals.summary.push('alert/status message appeared');
          if (prevFlags.hasAlert && !currFlags.hasAlert) changeSignals.summary.push('alert/status message removed');
          if (prevFlags.title !== currFlags.title) changeSignals.summary.push(`title changed to "${currFlags.title.substring(0, 60)}"`);
        }
      }
    }

    // Derive domChanged from changeResult for backward compatibility and reuse
    let domChanged = changeResult.changed;

    // Multi-signal stuck detection
    if (!changeResult.changed && !urlChanged) {
      // No signal changes detected -- apply stuck detection logic

      // Safety net: typing-sequence special-case (catches edge cases where content
      // sampling misses the change, e.g., typing into fields not in the sampled set)
      const recentActions = session.actionHistory.slice(-3);
      const isTypingSequence = recentActions.length > 0 &&
        recentActions.every(action => ['type', 'clearInput', 'selectText', 'focus', 'blur', 'pressEnter', 'keyPress'].includes(action.tool));

      if (isTypingSequence) {
        const lastAction = recentActions[recentActions.length - 1];
        const sameTypeRepeats = recentActions.filter(action =>
          action.tool === lastAction?.tool &&
          JSON.stringify(action.params) === JSON.stringify(lastAction?.params)
        ).length;

        const recentTypeActions = session.actionHistory.slice(-5).filter(a => a.tool === 'type');
        const allTypingFailed = recentTypeActions.length >= 3 &&
                                recentTypeActions.every(a => !a.result?.success);

        const recentClicks = session.actionHistory.slice(-5).filter(a => a.tool === 'click');
        const clicksNearSameArea = recentClicks.length >= 3 && areClicksNearby(recentClicks);

        if (sameTypeRepeats >= 2) {
          session.stuckCounter++;
          automationLogger.debug('Stuck: Repetitive typing detected', { sessionId, stuckCounter: session.stuckCounter });
        } else if (allTypingFailed) {
          session.stuckCounter++;
          automationLogger.debug('Stuck: All recent type actions failed', { sessionId, stuckCounter: session.stuckCounter });
        } else if (clicksNearSameArea) {
          session.stuckCounter++;
          automationLogger.debug('Stuck: Clicking same area repeatedly', { sessionId, stuckCounter: session.stuckCounter });
        } else {
          automationLogger.debug('Typing sequence in progress - not counting as stuck', { sessionId });
        }
      } else {
        session.stuckCounter++;
        automationLogger.debug('Stuck: DOM and URL unchanged', { sessionId, stuckCounter: session.stuckCounter });
      }

      if (session.stuckCounter > 0) {
        automationLogger.logStuckDetection(sessionId, session.stuckCounter, session.actionHistory);
      }
    } else if (changeResult.changed) {
      // Channel-aware stuck counter management
      const substantiveChannels = changeResult.channels.filter(ch => ch !== 'interaction');
      if (substantiveChannels.length > 0) {
        // Structural, content, or pageState changed -- definite progress
        session.stuckCounter = 0;
        automationLogger.debug('Stuck counter reset: substantive DOM change', { sessionId, channels: changeResult.channels });
      } else {
        // Only interaction changed (focus moved, element state toggled) -- reduce penalty
        session.stuckCounter = Math.max(0, session.stuckCounter - 1);
        automationLogger.debug('Stuck counter reduced: interaction-only change', { sessionId, stuckCounter: session.stuckCounter });
      }
    } else {
      // URL changed -- reset stuck counter
      session.stuckCounter = 0;
    }

    session.lastDOMHash = currentDOMHash;
    session.lastDOMSignals = currentDOMSignals;

    // Log iteration details
    automationLogger.logIteration(sessionId, session.iterationCount, currentDOMHash, session.stuckCounter);
    
    // Store state history
    session.stateHistory.push({
      timestamp: Date.now(),
      url: domResponse.structuredDOM.url,
      domHash: currentDOMHash,
      elementCount: domResponse.structuredDOM.elements?.length || 0
    });
    
    // Enhanced stuck detection with pattern recognition
    const stuckPatterns = analyzeStuckPatterns(session);
    const isStuck = session.stuckCounter >= 3 || stuckPatterns.severity === 'high';
    
    // Generate recovery strategies if stuck
    let recoveryStrategies = [];
    if (isStuck) {
      recoveryStrategies = generateRecoveryStrategies(stuckPatterns, session);
      automationLogger.logRecovery(sessionId, 'stuck_detected', 'analyze', 'attempt', { patterns: stuckPatterns, strategies: recoveryStrategies.length });
    }
    
    // Get settings for AI call using config
    const settings = await config.getAll();

    // Autopilot sign-in (fsbLoginHookPass): a login page is signed in to,
    // or the user asked, before the AI is; then the page is read again.
    const loginStep = await fsbLoginHookPass(session, sessionId, domResponse, settings);
    if (loginStep !== 'continued') {
      loopResolve?.();
      if (!isSessionTerminating(sessionId) && activeSessions.has(sessionId)) {
        setTimeout(() => startAutomationLoop(sessionId), 500);
      }
      return;
    }

    // Detect repeated action failures
    const repeatedFailures = detectRepeatedActionFailures(session);
    const forceAlternativeStrategy = repeatedFailures.length > 0;
    
    // Gather multi-tab context with allowed-tab awareness
    let tabInfo = null;
    try {
      const allTabs = await chrome.tabs.query({ currentWindow: true });
      const sessionTabs = Array.from(activeSessions.values()).map(s => s.tabId);
      const allowedTabs = session.allowedTabs || [];

      tabInfo = {
        currentTabId: session.tabId,
        allTabs: allTabs.map(tab => {
          const isAllowed = allowedTabs.includes(tab.id);
          let domain;
          if (tab.url) {
            try { domain = new URL(tab.url).hostname; } catch { /* skip */ }
          }
          return {
            id: tab.id,
            url: tab.url,
            title: tab.title,
            active: tab.active,
            status: tab.status,
            isAllowedTab: isAllowed,
            ...(domain ? { domain } : {}),
          };
        }),
        sessionTabs: sessionTabs,
        allowedTabs: allowedTabs
      };
    } catch (error) {
      automationLogger.debug('Failed to gather tab context', { sessionId, error: error.message });
    }
    
    // Calculate progress metrics for AI context
    const maxIterations = session.maxIterations || 100;
    const actionsSucceeded = session.actionHistory?.filter(a => a.result?.success).length || 0;
    const actionsFailed = session.actionHistory?.filter(a => !a.result?.success).length || 0;
    const uniquePagesVisited = new Set(session.urlHistory?.map(u => u.url) || []).size;

    // Estimate task completion based on various signals
    const estimateTaskCompletion = () => {
      // If we're on a success page, likely near completion
      if (domResponse.structuredDOM.pageContext?.pageState?.hasSuccess) return 0.9;

      // If stuck, progress is questionable
      if (isStuck) return Math.min(0.5, session.iterationCount / maxIterations);

      // If we've done significant actions without failure, good progress
      const successRate = actionsSucceeded / Math.max(1, actionsSucceeded + actionsFailed);
      const iterationProgress = session.iterationCount / maxIterations;

      // Weighted estimate
      return Math.min(0.95, (successRate * 0.4) + (iterationProgress * 0.6));
    };

    // Progress tracking context for AI
    const progressContext = {
      iterationsUsed: session.iterationCount,
      maxIterations: maxIterations,
      progressPercent: Math.round((session.iterationCount / maxIterations) * 100),
      actionsSucceeded: actionsSucceeded,
      actionsFailed: actionsFailed,
      successRate: actionsSucceeded / Math.max(1, actionsSucceeded + actionsFailed),
      uniquePagesVisited: uniquePagesVisited,
      stuckDuration: session.stuckCounter,
      estimatedCompletion: estimateTaskCompletion(),
      // Time tracking
      elapsedTime: Date.now() - (session.startTime || Date.now()),
      // Momentum indicator
      momentum: actionsFailed === 0 ? 'good' : (actionsFailed <= 2 ? 'moderate' : 'struggling')
    };

    // Prepare context with action history and task plan
    const context = {
      sessionId: sessionId, // Include sessionId for comprehensive logging
      actionHistory: session.actionHistory.slice(-10), // Last 10 actions
      lastActionResult: session.actionHistory.length > 0
        ? session.actionHistory[session.actionHistory.length - 1]
        : null,
      isStuck,
      stuckCounter: session.stuckCounter,
      domChanged,             // Boolean backward compat (derived from changeResult.changed)
      changeSignals,          // Structured: { changed, channels, summary }
      urlChanged,
      failedAttempts: session.failedAttempts,
      failedActionDetails: repeatedFailures, // Specific actions that keep failing
      forceAlternativeStrategy, // Flag to force AI to try different approach
      iterationCount: session.iterationCount,
      urlHistory: session.urlHistory.slice(-5), // Last 5 URL changes
      currentUrl: currentUrl,
      previousUrl: previousUrl, // FIX: Track previous URL for domain transition detection in prompt tier selection
      // NEW: Progress tracking for AI awareness
      progress: progressContext,
      // Add sequence repetition info
      repeatedSequences: Object.entries(session.sequenceRepeatCount)
        .filter(([_, count]) => count > 2)
        .map(([signature, count]) => ({ signature, count })),
      lastSequences: session.actionSequences.slice(-3), // Last 3 action sequences
      // Add multi-tab context
      tabInfo: tabInfo,
      // Recovery strategies when stuck (generated by generateRecoveryStrategies)
      recoveryStrategies: recoveryStrategies.length > 0 ? recoveryStrategies : undefined
    };

    // DIF-02: Wire completion signals from DOM response into context
    context.completionSignals = domResponse.structuredDOM.completionSignals || null;
    const pageIntent = domResponse.structuredDOM.pageContext?.pageIntent;
    if (pageIntent === 'success-confirmation') {
      const completionSignals = domResponse.structuredDOM.completionSignals;
      if (completionSignals && (completionSignals.successMessages?.length > 0 || completionSignals.confirmationPage)) {
        context.completionCandidate = {
          pageIntent,
          signals: completionSignals,
          suggestion: 'Page shows success state -- verify task completion and set taskComplete: true if your task objective was met'
        };
      }
    }

    // CMP-03: Critical action warnings for AI prompt
    const criticalSummary = getCriticalActionSummary(session);
    if (criticalSummary.length > 0) {
      context.criticalActionWarnings = criticalSummary;
    }

    // Inject multi-site context for career prompt augmentation
    if (session.multiSite) {
      context.multiSite = {
        currentCompany: session.multiSite.companyList[session.multiSite.currentIndex],
        currentIndex: session.multiSite.currentIndex,
        totalCompanies: session.multiSite.companyList.length,
        completedCompanies: session.multiSite.companyList.slice(0, session.multiSite.currentIndex)
      };
    }

    // Inject Sheets data entry context for prompt augmentation (Phase 12)
    if (session.sheetsData) {
      context.sheetsData = session.sheetsData;
    }

    // Check for intermediate/redirect pages that should be allowed to resolve
    // Note: With frameId: 0 targeting, we now get DOM from main frame only,
    // so this only triggers when the main page itself is an intermediate page
    const intermediatePagePatterns = [
      /accounts\.google\.com\/RotateCookiesPage/i,
      /accounts\.google\.com\/ServiceLogin/i,
      /consent\.google\.com/i,
      /accounts\.google\.com\/signin\/oauth/i,
      /login\.microsoftonline\.com\/common\/oauth2/i,
      /www\.google\.com\/url\?/i  // Google redirect URLs
    ];

    const isIntermediatePage = intermediatePagePatterns.some(pattern => pattern.test(currentUrl));

    if (isIntermediatePage) {
      automationLogger.logNavigation(sessionId, 'intermediate', currentUrl, null, { waiting: true });

      // Wait for page to be ready using event-driven detection instead of hardcoded 1500ms
      const loadResult = await pageLoadWatcher.waitForPageReady(session.tabId, {
        maxWait: 3000,
        requireDOMStable: true,
        stableTime: 300
      });
      automationLogger.logTiming(sessionId, 'WAIT', 'intermediate_page', loadResult.waitTime, { method: loadResult.method });

      // Check if URL changed after waiting
      let newTabInfo;
      try {
        newTabInfo = await chrome.tabs.get(session.tabId);
      } catch (e) {
        // Tab closed, let normal error handling deal with it
      }

      if (newTabInfo && newTabInfo.url !== currentUrl) {
        automationLogger.logNavigation(sessionId, 'redirect', currentUrl, newTabInfo.url, {});

        // Reset state for the new page
        session.lastUrl = newTabInfo.url;
        session.lastDOMHash = null;
        session.lastDOMSignals = null;
        session.stuckCounter = 0;

        // Continue to next iteration with the new page
        session.pendingTimeout = setTimeout(() => {
          session.pendingTimeout = null;
          startAutomationLoop(sessionId);
        }, 300);
        return;
      }

      // If still on intermediate page after waiting, add context for AI
      context.isIntermediatePage = true;
      context.intermediatePageNote = 'This appears to be an intermediate/authentication page. Wait for it to redirect or look for a continue/proceed button.';
      automationLogger.debug('Still on intermediate page, continuing with AI', { sessionId, url: currentUrl });
    }

    // Call AI to get next actions with context
    // SPEED-02: Start AI call and DOM prefetch in parallel
    // The prefetch will be ready for the NEXT iteration while we process this one

    // Debug mode: Log AI call start
    debugLog('Sending to AI', {
      model: settings.modelName,
      provider: settings.modelProvider,
      isStuck: context.isStuck
    });

    // Signal thinking phase to content script
    sendSessionStatus(session.tabId, {
      phase: 'thinking',
      taskName: session.task,
      iteration: session.iterationCount,
      maxIterations: session.maxIterations || 100,
      animatedHighlights: session.animatedActionHighlights,
      statusText: null,  // Don't carry over previous action text; let content script show "Planning next step..."
      ...calculateProgress(session),
      taskSummary: session.taskSummary || null
    });

    const aiPromise = callAIAPI(
      session.task,
      domResponse.structuredDOM,
      settings,
      context
    );

    // Start prefetching DOM for next iteration while AI processes
    // Key: prefetch starts AFTER AI call begins, so DOM reflects current state changes
    pendingDOMPrefetch = prefetchDOM(session.tabId, {
      maxElements: settings.maxDOMElements || 2000,
      prioritizeViewport: settings.prioritizeViewport !== false,
      includeCompactSnapshot: true
    });

    // FIX 1A: Race AI response against a stop signal so stop button works during API calls
    // PERF: Use event-based AbortController pattern instead of 500ms polling
    const stopController = new AbortController();
    session._stopAbortController = stopController;

    const stopSignal = new Promise((resolve) => {
      stopController.signal.addEventListener('abort', () => {
        resolve({ stopped: true });
      }, { once: true });
      // Fallback: check once in case already terminating
      if (isSessionTerminating(sessionId)) {
        resolve({ stopped: true });
      }
    });

    const raceResult = await Promise.race([aiPromise, stopSignal]);

    // Clean up the abort controller
    session._stopAbortController = null;

    // If stopped, bail out immediately
    if (raceResult?.stopped) {
      automationLogger.debug('Session stopped during AI call', { sessionId });
      loopResolve?.();
      return;
    }

    const aiResponse = raceResult;

    // Log AI response
    // automationLogger.logAIResponse(sessionId, aiResponse.reasoning, aiResponse.actions, aiResponse.taskComplete);
    automationLogger.logAIResponse(sessionId, '', aiResponse.actions, aiResponse.taskComplete); // Reasoning disabled for performance

    // Debug mode: Log AI response received
    debugLog('AI response received', {
      hasActions: !!aiResponse?.actions?.length,
      actionCount: aiResponse?.actions?.length || 0,
      taskComplete: aiResponse?.taskComplete
    });

    // CRITICAL FIX: Handle failedDueToError flag - stop automation and report failure properly
    if (aiResponse.failedDueToError) {
      session.status = 'failed';
      const duration = Date.now() - session.startTime;

      automationLogger.logSessionEnd(sessionId, 'failed', session.actionHistory.length, duration);
      automationLogger.error('Task failed due to API error', { sessionId, result: aiResponse.result });

      // Save session logs for history
      automationLogger.saveSession(sessionId, session);
      extractAndStoreMemories(sessionId, session).catch(() => {});

      endSessionOverlays(session, 'error');
      finalizeSessionMetrics(sessionId, false); // Failed
      cleanupSession(sessionId);

      // Notify UI of failure (simple message for user)
      fsbBroadcastAutomationLifecycle({
        action: 'automationError',
        sessionId,
        error: 'AI service error - please try again',
        message: 'Stopped due to an error',
        task: session.task
      }).catch((err) => {
        console.warn('[FSB] automationError sendMessage delivery failed', { sessionId, error: err && err.message });
      });

      return; // Stop automation loop
    }

    // Execute actions and track results
    if (aiResponse.actions && aiResponse.actions.length > 0) {
      // Sheets data entry progress overlay update (Phase 12)
      // When a Sheets entry session is active, show row-writing progress instead of generic acting phase
      if (session.sheetsData) {
        // Approximate rows written based on iteration count (rough estimate: ~2 iterations per row)
        session.sheetsData.rowsWritten = Math.min(
          Math.floor(session.iterationCount / 2),
          session.sheetsData.totalRows
        );
        session.taskSummary = `Sheets data entry: ${session.sheetsData.rowsWritten}/${session.sheetsData.totalRows} rows`;
        sendSessionStatus(session.tabId, {
          phase: 'sheets-entry',
          step: `Writing row ${session.sheetsData.rowsWritten} of ${session.sheetsData.totalRows}`,
          status: `Written ${session.sheetsData.rowsWritten}/${session.sheetsData.totalRows} rows...`,
          taskName: session.task,
          iteration: session.iterationCount,
          maxIterations: session.maxIterations,
          taskSummary: session.taskSummary
        });

        // Persist session every 5 iterations during Sheets entry to survive service worker restarts
        if (session.iterationCount % 5 === 0) {
          persistSession(sessionId, session);
        }
      }

      // Signal acting phase to content script
      sendSessionStatus(session.tabId, {
        phase: 'acting',
        taskName: session.task,
        iteration: session.iterationCount,
        maxIterations: session.maxIterations || 100,
        actionCount: aiResponse.actions.length,
        animatedHighlights: session.animatedActionHighlights,
        statusText: getActionStatus(aiResponse.actions[0].tool, aiResponse.actions[0].params),
        ...calculateProgress(session),
        taskSummary: session.taskSummary || null
      });
      // Create a smart signature for this action sequence
      const sequenceSignature = createSmartSequenceSignature(aiResponse.actions);
      
      // Track sequence repetition with context awareness
      const sequenceKey = `${sequenceSignature}:${domResponse.structuredDOM.url}`;
      if (!session.sequenceRepeatCount[sequenceKey]) {
        session.sequenceRepeatCount[sequenceKey] = 0;
      }
      session.sequenceRepeatCount[sequenceKey]++;
      
      // Check if this sequence has been repeated too many times
      const sequenceRepeats = session.sequenceRepeatCount[sequenceKey];
      const isHarmfulRepetition = checkHarmfulRepetition(aiResponse.actions, sequenceRepeats, session);
      
      if (isHarmfulRepetition) {
        automationLogger.warn('Harmful action sequence repetition', { sessionId, repeats: sequenceRepeats, signature: sequenceSignature });
        session.stuckCounter = Math.max(session.stuckCounter, 2); // Increase stuck counter but not too aggressively
      }
      
      // Add to sequence history
      session.actionSequences.push({
        signature: sequenceSignature,
        actions: aiResponse.actions,
        iteration: session.iterationCount,
        repeatCount: sequenceRepeats
      });

      // SPEED-03: Try deterministic batch execution for recognized patterns
      // This skips AI roundtrips between actions for predictable sequences
      let batchExecuted = false;
      if (aiResponse.actions.length > 1) {
        const batchResult = await executeDeterministicBatch(aiResponse.actions, session, session.tabId);
        if (batchResult) {
          batchExecuted = true;
          automationLogger.info('Deterministic batch completed', {
            sessionId,
            pattern: batchResult.pattern,
            successCount: batchResult.successCount,
            totalCount: batchResult.count,
            duration: batchResult.duration
          });

          // Clear stale prefetch since batch may have changed DOM significantly
          // Start fresh prefetch for next iteration
          if (batchResult.successCount > 0) {
            pendingDOMPrefetch = null;
            pendingDOMPrefetch = prefetchDOM(session.tabId, {
              maxElements: settings.maxDOMElements || 2000,
              prioritizeViewport: settings.prioritizeViewport !== false,
              includeCompactSnapshot: true
            });
          }
        }
      }

      // Skip individual action loop if batch was executed
      if (!batchExecuted) {
      for (let i = 0; i < aiResponse.actions.length; i++) {
        const action = aiResponse.actions[i];
        const nextAction = aiResponse.actions[i + 1];

        // Check if session was stopped between actions
        if (isSessionTerminating(sessionId)) {
          automationLogger.debug('Session terminated during action execution', { sessionId, actionIndex: i, totalActions: aiResponse.actions.length });
          loopResolve?.();
          return;
        }

        // CMP-03: Skip actions that are on cooldown (irrevocable action re-execution guard)
        if (isCooledDown(session, action)) {
          const cooldown = session.criticalActionRegistry.cooldowns[createActionSignature(action)];
          automationLogger.warn('Skipping cooled-down irrevocable action', {
            sessionId,
            tool: action.tool,
            selector: action.params?.selector,
            blockedUntilIteration: cooldown?.blockedUntilIteration,
            currentIteration: session.iterationCount
          });
          continue;
        }

        // Redact sensitive tool params to prevent credential/payment data in logs
        const SENSITIVE_TOOLS = new Set(['fillCredentialFields', 'fillPaymentFields']);
        const safeParams = SENSITIVE_TOOLS.has(action.tool) ? '***' : action.params;
        automationLogger.logActionExecution(sessionId, action.tool, 'start', { index: i + 1, total: aiResponse.actions.length, params: safeParams });
        const actionStartTime = Date.now();

        // Debug mode: Log action execution
        debugLog('Executing action', {
          tool: action.tool,
          index: i + 1,
          total: aiResponse.actions.length
        });

        // Send action-specific status update to UI with progress data
        const actionProgress = calculateProgress(session);
        chrome.runtime.sendMessage({
          action: 'statusUpdate',
          sessionId,
          message: getActionStatus(action.tool, action.params),
          iteration: session.iterationCount,
          maxIterations: session.maxIterations || 100,
          progressPercent: actionProgress.progressPercent,
          estimatedTimeRemaining: actionProgress.estimatedTimeRemaining
        }).catch(() => {
          // Ignore errors if no listeners
        });

        // Store last action status on session so it persists across navigations
        session.lastActionStatusText = getActionStatus(action.tool, action.params);

        // Multi-tab actions are handled directly by background script
        const multiTabActions = ['openNewTab', 'switchToTab', 'closeTab', 'listTabs', 'waitForTabLoad', 'getCurrentTab'];
        // Background-handled data tools (storage operations, not DOM actions)
        const backgroundDataTools = ['storeJobData', 'getStoredJobs'];
        // Combined list for background dispatch check
        const backgroundHandledTools = [...multiTabActions, ...backgroundDataTools];

        // Send per-action status to content script viewport overlay
        // Skip for multi-tab actions -- they change session.tabId mid-flight,
        // and sending 'acting' to the old tab right before switchToTab would
        // re-create overlays that we are about to clean up.
        // Data tools DO get overlay status updates (they don't change tabs).
        if (!multiTabActions.includes(action.tool)) {
          sendSessionStatus(session.tabId, {
            phase: 'acting',
            taskName: session.task,
            iteration: session.iterationCount,
            maxIterations: session.maxIterations || 100,
            statusText: getActionStatus(action.tool, action.params),
            animatedHighlights: session.animatedActionHighlights,
            ...calculateProgress(session),
            taskSummary: session.taskSummary || null
          });
        }

        let actionResult;

        if (multiTabActions.includes(action.tool)) {
          // Handle multi-tab actions directly in background script
          automationLogger.logActionExecution(sessionId, action.tool, 'routing', { handler: 'background' });
          try {
            actionResult = await handleMultiTabAction(action, session.tabId);
            automationLogger.logActionExecution(sessionId, action.tool, 'complete', { success: actionResult?.success });
          } catch (error) {
            automationLogger.logActionExecution(sessionId, action.tool, 'complete', { success: false, error: error.message });
            actionResult = {
              success: false,
              error: `Multi-tab action failed: ${error.message}`,
              tool: action.tool
            };
          }
        } else if (backgroundDataTools.includes(action.tool)) {
          // Handle data storage actions in background script (chrome.storage.local)
          automationLogger.logActionExecution(sessionId, action.tool, 'routing', { handler: 'background-data' });
          try {
            actionResult = await handleBackgroundAction(action, session);
            automationLogger.logActionExecution(sessionId, action.tool, 'complete', { success: actionResult?.success });
          } catch (error) {
            automationLogger.logActionExecution(sessionId, action.tool, 'complete', { success: false, error: error.message });
            actionResult = {
              success: false,
              error: `Background data action failed: ${error.message}`,
              tool: action.tool
            };
          }
        } else {
          // Send regular DOM actions to content script
          try {
            const actionPayload = {
              action: 'executeAction',
              tool: action.tool,
              params: action.params,
              visualContext: {
                taskName: session.task?.substring(0, 50) || 'Automation',
                stepNumber: i + 1,
                totalSteps: aiResponse.actions.length,
                iterationCount: session.iterationCount,
                animatedHighlights: session.animatedActionHighlights ?? true
              }
            };

            // Log outgoing action message for comprehensive session logging (includes visualContext)
            automationLogger.logContentMessage(sessionId, 'send', 'executeAction', actionPayload, null);

            actionResult = await sendMessageWithRetry(session.tabId, actionPayload);

            // Log action result received
            automationLogger.logContentMessage(sessionId, 'receive', 'executeAction', { tool: action.tool }, actionResult);
          } catch (messageError) {
            // Check if this is a restricted URL error during action execution
            let tabInfo;
            try {
              tabInfo = await chrome.tabs.get(session.tabId);
              if (isRestrictedURL(tabInfo.url)) {
                const pageType = getPageTypeDescription(tabInfo.url);
                throw new Error(`Cannot execute action on ${pageType} (${tabInfo.url}). The page navigated to a restricted URL during automation.`);
              }
            } catch (tabError) {
              throw new Error('Tab was closed or became inaccessible during action execution.');
            }
            
            // For other errors, provide a failure result with classification
            const failureType = classifyFailure(messageError, action);
            actionResult = {
              success: false,
              error: `Failed to execute ${action.tool}: ${messageError.message || messageError}`,
              tool: action.tool,
              failureType,
              retryable: failureType !== FAILURE_TYPES.PERMISSION
            };
          }
        }
        
        // FSB TIMING: Log action execution time
        automationLogger.logTiming(sessionId, 'ACTION', action.tool, Date.now() - actionStartTime, { success: actionResult?.success });

        // Track action in history (slim result to reduce memory and prompt token usage)
        const actionRecord = {
          timestamp: Date.now(),
          tool: action.tool,
          params: action.params,
          result: slimActionResult(actionResult),
          iteration: session.iterationCount
        };
        session.actionHistory.push(actionRecord);

        // CMP-03: Record critical (irrevocable) actions for cooldown enforcement
        if (action.tool === 'click' && actionResult?.success) {
          const clickedText = actionResult?.elementInfo?.text || actionResult?.clicked || '';
          const selectorStr = action.params?.selector || '';
          if (IRREVOCABLE_VERB_PATTERN.test(clickedText) || IRREVOCABLE_VERB_PATTERN.test(selectorStr)) {
            recordCriticalAction(session, action, slimActionResult(actionResult));
          }
        }

        // Log action result
        automationLogger.logAction(sessionId, action, actionResult);

        // Fix: Invalidate stale DOM prefetch after navigation-triggering actions
        // Navigate returns instantly (window.location.href = url) but the page hasn't loaded yet.
        // Without this, the next iteration consumes a prefetch captured from the OLD page.
        const navigationTools = ['navigate', 'searchGoogle', 'goBack', 'goForward', 'switchToTab'];
        if (navigationTools.includes(action.tool) || actionResult?.navigationTriggered) {
          pendingDOMPrefetch = null;
          automationLogger.debug('Invalidated stale DOM prefetch after navigation action', {
            sessionId, tool: action.tool
          });

          // Wait for the new page to actually load before continuing
          if (actionResult?.success) {
            try {
              await pageLoadWatcher.waitForPageReady(session.tabId, { maxWait: 5000 });
              automationLogger.debug('Page load confirmed after navigation', {
                sessionId, tool: action.tool
              });
            } catch (e) {
              automationLogger.debug('Page load wait failed after navigation', {
                sessionId, tool: action.tool, error: e.message
              });
            }
          }
        }

        // Ensure actionResult has proper structure
        if (!actionResult) {
          actionResult = {
            success: false,
            error: 'Action returned no result - possible content script communication failure',
            tool: action.tool,
            failureType: FAILURE_TYPES.COMMUNICATION,
            retryable: true
          };
        }
        
        // Track failures and verification issues
        if (!actionResult.success) {
          // Track by tool type (existing)
          if (!session.failedAttempts[action.tool]) {
            session.failedAttempts[action.tool] = 0;
          }
          session.failedAttempts[action.tool]++;
          
          // Track detailed failures by action signature
          const actionSignature = createActionSignature(action);
          if (!session.failedActionDetails[actionSignature]) {
            session.failedActionDetails[actionSignature] = {
              tool: action.tool,
              params: action.params,
              count: 0,
              errors: [],
              firstFailure: Date.now(),
              lastFailure: null
            };
          }
          
          session.failedActionDetails[actionSignature].count++;
          session.failedActionDetails[actionSignature].lastFailure = Date.now();
          const errorMessage = actionResult.error || 'Unknown error - no error details provided';
          session.failedActionDetails[actionSignature].errors.push({
            error: errorMessage,
            timestamp: Date.now(),
            iteration: session.iterationCount
          });
          
          // Keep only last 3 errors to avoid memory bloat
          if (session.failedActionDetails[actionSignature].errors.length > 3) {
            session.failedActionDetails[actionSignature].errors.shift();
          }
          
          automationLogger.logActionExecution(sessionId, action.tool, 'complete', { success: false, error: errorMessage, failureCount: session.failedActionDetails[actionSignature].count });
          
          // Try alternative actions for critical failures
          if (actionResult.retryable && actionResult.failureType !== FAILURE_TYPES.PERMISSION) {
            automationLogger.logRecovery(sessionId, 'action_fail', 'alternative', 'attempt', { tool: action.tool });
            const alternativeResult = await tryAlternativeAction(sessionId, action, actionResult);

            if (alternativeResult && alternativeResult.success) {
              automationLogger.logRecovery(sessionId, 'action_fail', 'alternative', 'success', { tool: action.tool, alternative: alternativeResult.alternativeUsed });
              actionResult = alternativeResult;
              
              // Log the successful alternative
              automationLogger.logAction(sessionId, {
                ...action,
                description: `${getActionStatus(action.tool, action.params)} (Alternative: ${alternativeResult.alternativeUsed})`
              }, alternativeResult);
              
              // Track alternative action usage
              trackActionPerformance(sessionId, action, actionResult, actionStartTime, true);
            } else {
              // Track failed action
              trackActionPerformance(sessionId, action, actionResult, actionStartTime, false);
            }
          } else {
            // Track failed action
            trackActionPerformance(sessionId, action, actionResult, actionStartTime, false);
          }
        } else {
          // Track successful action
          trackActionPerformance(sessionId, action, actionResult, actionStartTime, false);
          
          // Check for verification warnings
          if (actionResult.success && (actionResult.warning || actionResult.hadEffect === false || actionResult.validationPassed === false)) {
            automationLogger.logValidation(sessionId, 'action_effect', false, {
              tool: action.tool,
              selector: action.params?.selector,
              warning: actionResult.warning,
              hadEffect: actionResult.hadEffect,
              validationPassed: actionResult.validationPassed
            });
            
            // Track actions that succeeded but had no effect
            if (!session.noEffectActions) {
              session.noEffectActions = [];
            }
            
            session.noEffectActions.push({
              tool: action.tool,
              params: action.params,
              warning: actionResult.warning || 'Action completed but verification failed',
              iteration: session.iterationCount,
              timestamp: Date.now()
            });
            
            // If too many no-effect actions, increase stuck counter
            const recentNoEffectCount = session.noEffectActions.filter(a => 
              Date.now() - a.timestamp < 30000 // Last 30 seconds
            ).length;
            
            if (recentNoEffectCount >= 3) {
              session.stuckCounter++;
              automationLogger.debug('Multiple no-effect actions detected', { sessionId, stuckCounter: session.stuckCounter, noEffectCount: recentNoEffectCount });
            }
          }
        }
        
        // SPEED-01: Outcome-based delay calculation
        // Only add delay if not the last action in this batch
        if (i < aiResponse.actions.length - 1) {
          const nextAction = aiResponse.actions[i + 1];

          // Try to detect action outcome for smart waiting
          let outcomeType = 'noChange'; // Default to no change

          try {
            // Check if actionResult already has verification with pre/post state
            if (actionResult?.verification?.preState && actionResult?.verification?.postState) {
              // Use verification data already captured by the action handler
              const outcome = await sendMessageWithRetry(session.tabId, {
                action: 'detectActionOutcome',
                preState: actionResult.verification.preState,
                postState: actionResult.verification.postState,
                actionResult: actionResult
              });

              if (outcome?.type) {
                outcomeType = outcome.type;
                automationLogger.debug('Outcome detected from verification', {
                  sessionId,
                  tool: action.tool,
                  outcomeType,
                  confidence: outcome.confidence
                });
              }
            } else {
              // For actions without built-in verification, capture current state and compare
              // Get current page state as a proxy for post-action state
              const postState = await sendMessageWithRetry(session.tabId, {
                action: 'capturePageState'
              });

              // Infer outcome based on action type and result
              if (actionResult?.success) {
                if (['navigate', 'searchGoogle', 'goBack', 'goForward'].includes(action.tool)) {
                  outcomeType = 'navigation';
                } else if (['click', 'type', 'pressEnter', 'submit'].includes(action.tool)) {
                  // Check if there was a URL change or DOM change indication
                  if (postState?.urlChanged || actionResult?.urlChanged) {
                    outcomeType = 'navigation';
                  } else if (actionResult?.hadEffect) {
                    outcomeType = 'minorDOMChange';
                  } else {
                    // Check for loading indicators
                    const loadingCheck = await sendMessageWithRetry(session.tabId, {
                      action: 'executeAction',
                      tool: 'detectLoadingState',
                      params: {}
                    });
                    if (loadingCheck?.success && loadingCheck?.result?.loading) {
                      outcomeType = 'network';
                    }
                  }
                } else if (['getText', 'getAttribute', 'hover', 'moveMouse', 'focus'].includes(action.tool)) {
                  // Read-only actions - no change expected
                  outcomeType = 'noChange';
                }
              }

              automationLogger.debug('Outcome inferred from action type', {
                sessionId,
                tool: action.tool,
                outcomeType,
                hadEffect: actionResult?.hadEffect
              });
            }
          } catch (outcomeError) {
            // If outcome detection fails, fall back to category-based delay
            automationLogger.debug('Outcome detection failed, using fallback', {
              sessionId,
              error: outcomeError.message
            });

            // Fallback: use calculateActionDelay for unknown situations
            const fallbackDelay = Math.min(calculateActionDelay(action, nextAction), 500);
            automationLogger.logTiming(sessionId, 'WAIT', 'outcome_fallback', fallbackDelay, { tool: action.tool });
            await new Promise(resolve => setTimeout(resolve, fallbackDelay));
            continue; // Skip outcome-based delay
          }

          // Apply outcome-based delay
          const delayResult = await outcomeBasedDelay(session.tabId, outcomeType);
          automationLogger.debug('Applied outcome-based delay', {
            sessionId,
            outcomeType,
            waitTime: delayResult.waitTime,
            method: delayResult.method
          });
        }
      }
      } // End of if (!batchExecuted)

      // Invalidate stale DOM prefetch if actions had visible effects
      // The prefetch was started BEFORE actions executed (line ~4127), so it's stale
      if (!batchExecuted) {
        const currentIterationActions = session.actionHistory.filter(a => a.iteration === session.iterationCount);
        const anyHadEffect = currentIterationActions.some(a =>
          a.result?.hadEffect || a.result?.navigationTriggered ||
          a.result?.verification?.urlChanged || a.result?.verification?.contentChanged
        );
        if (anyHadEffect) {
          pendingDOMPrefetch = null;
          automationLogger.debug('Invalidated stale DOM prefetch - actions had visible effects', {
            sessionId,
            effectfulActions: currentIterationActions.filter(a => a.result?.hadEffect).map(a => a.tool)
          });
        }
      }
    }

    // === PROGRESS TRACKING: Determine if this iteration made meaningful progress ===
    // This counter does NOT reset on URL changes like stuckCounter does
    const iterationActions = session.actionHistory.filter(a => a.iteration === session.iterationCount);
    const iterationStats = {
      actionsSucceeded: iterationActions.filter(a => a.result?.success).length,
      actionsFailed: iterationActions.filter(a => !a.result?.success).length,
      domChanged: domChanged,
      urlChanged: currentUrl !== session.lastUrl,
      // getText/getAttribute are read-only operations - tracked for logging but NOT counted as progress
      newDataExtracted: iterationActions.some(a =>
        a.tool === 'getText' && a.result?.success && a.result?.value && a.result.value.trim().length > 0
      ),
      hadEffect: iterationActions.some(a => a.result?.hadEffect === true),
      hadNavigation: iterationActions.some(a =>
        ['navigate', 'goBack', 'goForward'].includes(a.tool) && a.result?.success
      )
    };

    // CMP-04: Enhanced progress tracking using changeSignals channels (Phase 3)
    // Only count changes that are structural, content, or pageState -- not interaction-only
    const madeProgress = (
      iterationStats.urlChanged ||
      iterationStats.hadNavigation ||
      iterationStats.hadEffect ||
      // Use changeSignals channels to distinguish meaningful changes from noise
      (changeSignals.changed && changeSignals.channels.some(
        ch => ['structural', 'content', 'pageState'].includes(ch)
      ) && iterationStats.actionsSucceeded > 0) ||
      // For extraction tasks, successful getText with content counts as progress
      (classifyTask(session.task) === 'extraction' &&
       iterationStats.newDataExtracted)
    );

    if (madeProgress) {
      session.consecutiveNoProgressCount = 0;
      automationLogger.debug('Progress made this iteration', {
        sessionId,
        consecutiveNoProgressCount: session.consecutiveNoProgressCount,
        stats: iterationStats,
        progressSignal: iterationStats.urlChanged ? 'url_changed' :
                        iterationStats.hadNavigation ? 'navigation' :
                        iterationStats.hadEffect ? 'had_effect' :
                        iterationStats.newDataExtracted ? 'extraction_progress' :
                        'dom_change_substantive'
      });
    } else if (iterationStats.actionsFailed > 0 || !iterationStats.domChanged) {
      session.consecutiveNoProgressCount++;
      automationLogger.debug('No meaningful progress this iteration', {
        sessionId,
        consecutiveNoProgressCount: session.consecutiveNoProgressCount,
        stats: iterationStats
      });
    }

    // === HARD STOP: No progress for 6 consecutive iterations ===
    if (session.consecutiveNoProgressCount >= 6) {
      automationLogger.warn('No progress detected for 6 consecutive iterations', {
        sessionId,
        consecutiveNoProgressCount: session.consecutiveNoProgressCount,
        iterationCount: session.iterationCount,
        lastIterationStats: iterationStats
      });

      // Multi-site orchestration: treat no_progress as a company failure and advance
      if (session.multiSite) {
        const currentCompany = session.multiSite.companyList[session.multiSite.currentIndex];
        automationLogger.info('Multi-site: no_progress for company, advancing', {
          sessionId,
          company: currentCompany
        });
        session.multiSite.failures.push({
          company: currentCompany,
          reason: 'no_progress',
          error: 'Page not responding after 6 consecutive iterations'
        });
        const fakeAiResponse = { result: `PAGE ERROR: ${currentCompany} - no progress`, taskComplete: true };
        const handled = await handleMultiSiteCompletion(sessionId, session, fakeAiResponse);
        if (handled) {
          loopResolve?.();
          return;
        }
        // All companies done -- fall through to finalized completion
        if (session.multiSiteResult) {
          session.status = 'completed';
          const duration = Date.now() - session.startTime;
          automationLogger.logSessionEnd(sessionId, 'completed', session.actionHistory.length, duration);
          automationLogger.saveSession(sessionId, session);
          extractAndStoreMemories(sessionId, session).catch(() => {});
          endSessionOverlays(session, 'complete');
          finalizeSessionMetrics(sessionId, true);
          idleSession(sessionId);
          fsbBroadcastAutomationLifecycle({
            action: 'automationComplete',
            sessionId,
            // QT-uof-2 (BROADCAST-tabId-THREAD)
            tabId: (session && typeof session.tabId === 'number') ? session.tabId : null,
            result: session.multiSiteResult
          });
          return;
        }
      }

      session.status = 'no_progress';

      // Provide a concise summary for the user
      let finalResult = 'Could not complete the task - the page was not responding as expected. ';

      // Include any extracted text if available
      const recentTextActions = session.actionHistory
        .filter(action => action.tool === 'getText' && action.result?.success && action.result?.value)
        .slice(-3);

      if (recentTextActions.length > 0) {
        const extractedTexts = recentTextActions.map(action => action.result.value).filter(text => text && text.trim());
        if (extractedTexts.length > 0) {
          finalResult += `Found: ${extractedTexts[0].substring(0, 150)}`;
          if (extractedTexts[0].length > 150) finalResult += '...';
          finalResult += ' ';
        }
      }

      finalResult += 'Try refreshing the page or rephrasing your request.';

      automationLogger.logSessionEnd(sessionId, 'no_progress', session.actionHistory.length, Date.now() - session.startTime);
      automationLogger.saveSession(sessionId, session);
      extractAndStoreMemories(sessionId, session).catch(() => {});

      endSessionOverlays(session, 'no_progress');
      finalizeSessionMetrics(sessionId, false);
      idleSession(sessionId); // Idle instead of cleanup -- allow follow-up continuation

      fsbBroadcastAutomationLifecycle({
        action: 'automationComplete',
        sessionId,
        // QT-uof-2 (BROADCAST-tabId-THREAD)
        tabId: (session && typeof session.tabId === 'number') ? session.tabId : null,
        result: finalResult,
        partial: true,
        reason: 'no_progress',
        task: session.task
      });

      return;
    }

    // Smart stuck detection with early exit for repeated success
    // Check for repeated success earlier (at 4 iterations) to avoid unnecessary loops
    if (session.stuckCounter >= 4) {
      const repeatedResult = detectRepeatedSuccess(session);
      if (repeatedResult) {
        automationLogger.info('Found repeated valid result', { sessionId, stuckCounter: session.stuckCounter, result: repeatedResult.substring(0, 100) });

        // Multi-site orchestration: intercept repeated-success completion too
        if (session.multiSite) {
          const fakeAiResponse = { result: repeatedResult, taskComplete: true };
          const handled = await handleMultiSiteCompletion(sessionId, session, fakeAiResponse);
          if (handled) {
            loopResolve?.();
            return;
          }
          if (session.multiSiteResult) {
            // Override with multi-site finalized result
            // Fall through to normal completion with the multi-site result
          }
        }

        // Complete the task with the repeated result
        session.status = 'completed';
        const duration = Date.now() - session.startTime;
        automationLogger.logSessionEnd(sessionId, 'completed', session.actionHistory.length, duration);

        // Save session logs for history
        automationLogger.saveSession(sessionId, session);
        extractAndStoreMemories(sessionId, session).catch(() => {});

        // Send success message via runtime message
        fsbBroadcastAutomationLifecycle({
          action: 'automationComplete',
          sessionId,
          // QT-uof-2 (BROADCAST-tabId-THREAD)
          tabId: (session && typeof session.tabId === 'number') ? session.tabId : null,
          result: session.multiSiteResult || repeatedResult,
          navigatedTo: currentUrl
        });

        // Transition to idle for follow-up continuation
        endSessionOverlays(session, 'complete');
        finalizeSessionMetrics(sessionId, true); // Successfully completed
        idleSession(sessionId); // Idle instead of cleanup -- allow follow-up continuation
        return;
      }
    }

    // Check if we're stuck in a loop after more iterations
    if (session.stuckCounter >= 8) {

      automationLogger.error('Automation appears stuck', { sessionId, stuckCounter: session.stuckCounter });

      // Multi-site orchestration: treat stuck as a company failure and advance
      if (session.multiSite) {
        const currentCompany = session.multiSite.companyList[session.multiSite.currentIndex];
        automationLogger.info('Multi-site: stuck for company, advancing', {
          sessionId,
          company: currentCompany
        });
        session.multiSite.failures.push({
          company: currentCompany,
          reason: 'stuck',
          error: 'Automation got stuck after 8 stuck iterations'
        });
        const fakeAiResponse = { result: `PAGE ERROR: ${currentCompany} - stuck`, taskComplete: true };
        const handled = await handleMultiSiteCompletion(sessionId, session, fakeAiResponse);
        if (handled) {
          loopResolve?.();
          return;
        }
        // All companies done -- fall through to finalized completion
        if (session.multiSiteResult) {
          session.status = 'completed';
          const duration = Date.now() - session.startTime;
          automationLogger.logSessionEnd(sessionId, 'completed', session.actionHistory.length, duration);
          automationLogger.saveSession(sessionId, session);
          extractAndStoreMemories(sessionId, session).catch(() => {});
          endSessionOverlays(session, 'complete');
          finalizeSessionMetrics(sessionId, true);
          idleSession(sessionId);
          fsbBroadcastAutomationLifecycle({
            action: 'automationComplete',
            sessionId,
            // QT-uof-2 (BROADCAST-tabId-THREAD)
            tabId: (session && typeof session.tabId === 'number') ? session.tabId : null,
            result: session.multiSiteResult
          });
          return;
        }
      }

      session.status = 'stuck';

      // Provide a concise summary for the user
      let finalResult = 'Got stuck trying to complete your task. ';

      // Include any extracted text if available
      const recentTextActions = session.actionHistory
        .filter(action => action.tool === 'getText' && action.result?.success && action.result?.value)
        .slice(-3);

      if (recentTextActions.length > 0) {
        const extractedTexts = recentTextActions.map(action => action.result.value).filter(text => text && text.trim());
        if (extractedTexts.length > 0) {
          finalResult += `Found: ${extractedTexts[0].substring(0, 150)}`;
          if (extractedTexts[0].length > 150) finalResult += '...';
          finalResult += ' ';
        }
      }

      finalResult += 'Try rephrasing your request or breaking it into smaller steps.';

      automationLogger.logSessionEnd(sessionId, 'stuck', session.actionHistory.length, Date.now() - session.startTime);

      // Save session logs for history
      automationLogger.saveSession(sessionId, session);
      extractAndStoreMemories(sessionId, session).catch(() => {});

      endSessionOverlays(session, 'stuck');
      finalizeSessionMetrics(sessionId, false); // Failed due to stuck loop
      idleSession(sessionId); // Idle instead of cleanup -- allow follow-up continuation

      // Send completion with partial results instead of error
      fsbBroadcastAutomationLifecycle({
        action: 'automationComplete',
        sessionId,
        // QT-uof-2 (BROADCAST-tabId-THREAD)
        tabId: (session && typeof session.tabId === 'number') ? session.tabId : null,
        result: finalResult,
        partial: true,
        task: session.task
      });

      return;
    }
    
    // COMPLETION VALIDATION: Multi-signal verification (CMP-01 + CMP-02)
    if (aiResponse.taskComplete) {
      const validation = validateCompletion(session, aiResponse, context);
      automationLogger.info('Completion validation result', {
        sessionId,
        approved: validation.approved,
        score: validation.score,
        taskType: validation.taskType,
        evidence: validation.evidence
      });
      if (!validation.approved) {
        aiResponse.taskComplete = false;
        automationLogger.warn('Completion blocked by multi-signal validation', {
          sessionId,
          score: validation.score,
          evidence: validation.evidence
        });
      }
    }
    
    // Check if task is complete (after verification enforcement)
    if (aiResponse.taskComplete) {
      // VERIFY-04: Global stability gate - enforce page stability before confirming completion
      // AI operates on DOM snapshots and cannot see pending network requests or in-flight mutations
      automationLogger.info('Task completion claimed by AI, verifying page stability', { sessionId });

      try {
        const stabilityCheck = await sendMessageWithRetry(session.tabId, {
          action: 'waitForPageStability',
          options: {
            maxWait: 3000,     // Allow more time for final action effects
            stableTime: 500,   // DOM stable for 500ms
            networkQuietTime: 300  // No network for 300ms
          }
        });

        const stabilityDuration = stabilityCheck?.waitTime || 0;
        automationLogger.logTiming(sessionId, 'WAIT', 'completion_stability', stabilityDuration, {
          stable: stabilityCheck?.stable,
          timedOut: stabilityCheck?.timedOut,
          pendingRequests: stabilityCheck?.pendingRequests,
          domChanges: stabilityCheck?.domChangeCount
        });

        if (!stabilityCheck?.stable) {
          automationLogger.warn('Task completion: page not fully stable, proceeding anyway', {
            sessionId,
            timedOut: stabilityCheck?.timedOut,
            pendingRequests: stabilityCheck?.pendingRequests,
            domStableFor: stabilityCheck?.domStableFor,
            networkQuietFor: stabilityCheck?.networkQuietFor
          });
        } else {
          automationLogger.info('Task completion: page stability verified', { sessionId });
        }
      } catch (stabilityError) {
        // Stability check failure should NOT block completion
        // Content script may be disconnected if final action navigated away
        automationLogger.warn('Stability check failed before completion, proceeding anyway', {
          sessionId,
          error: stabilityError.message
        });
      }

      // Multi-site orchestration: intercept completion to advance to next company
      if (session.multiSite) {
        const handled = await handleMultiSiteCompletion(sessionId, session, aiResponse);
        if (handled) {
          // Multi-site handler took over -- do NOT proceed with normal completion
          loopResolve?.();
          return;
        }
        // If handled === false, all companies done -- fall through to normal completion
        // Use the finalized multi-site result if available
        if (session.multiSiteResult) {
          aiResponse.result = session.multiSiteResult;
        }
      }

      // Sheets data entry completion handler (Phase 12) + formatting trigger (Phase 13)
      if (session.sheetsData) {
        if (!session.sheetsData.formattingComplete) {
          // Data entry just finished OR formatting just finished -- check which
          if (!session.sheetsData.formattingPhase) {
            // Data entry completed -- launch formatting pass
            automationLogger.info('Sheets data entry completed, launching formatting pass', {
              sessionId,
              totalRows: session.sheetsData.totalRows,
              rowsWritten: session.sheetsData.rowsWritten,
              duration: Date.now() - session.sheetsData.startedAt
            });
            await startSheetsFormatting(sessionId, session);
            loopResolve?.();
            return; // Don't mark complete yet -- formatting will run
          }
          // formattingPhase is true and formattingComplete is false -- formatting just finished
          // Set formattingComplete so the state machine is clean
          session.sheetsData.formattingComplete = true;
          automationLogger.info('Sheets formatting pass completed', { sessionId });
        }
        // formattingComplete is true -- both data entry and formatting done
        automationLogger.info('Sheets data entry and formatting completed', {
          sessionId,
          totalRows: session.sheetsData.totalRows,
          duration: Date.now() - session.sheetsData.startedAt
        });
        if (aiResponse.result) {
          aiResponse.result = `Wrote ${session.sheetsData.totalRows} job listings to Google Sheets with professional formatting. ${aiResponse.result}`;
        }
      }

      // NOW mark complete (existing logic below this point stays unchanged)
      session.status = 'completed';
      const duration = Date.now() - session.startTime;

      automationLogger.logSessionEnd(sessionId, 'completed', session.actionHistory.length, duration);
      automationLogger.info('Task completed successfully', { sessionId, totalActions: session.actionHistory.length, duration });

      // Debug mode: Log task completion
      debugLog('Task complete', {
        sessionId,
        totalActions: session.actionHistory.length,
        durationMs: duration
      });

      // Save session logs for history
      automationLogger.saveSession(sessionId, session);
      extractAndStoreMemories(sessionId, session).catch(() => {});

      endSessionOverlays(session, 'complete');
      finalizeSessionMetrics(sessionId, true); // Successfully completed
      idleSession(sessionId); // Idle instead of cleanup -- allow follow-up continuation

      // Notify popup
      fsbBroadcastAutomationLifecycle({
        action: 'automationComplete',
        sessionId,
        // QT-uof-2 (BROADCAST-tabId-THREAD)
        tabId: (session && typeof session.tabId === 'number') ? session.tabId : null,
        result: aiResponse.result
      });
    } else {
      // Dynamic delay based on stuck counter - optimized for speed
      // FSB TIMING: Log iteration end
      automationLogger.logTiming(sessionId, 'LOOP', 'iteration_end', Date.now() - iterationStart, { iteration: session.iterationCount });

      const delay = session.stuckCounter > 0 ?
        Math.min(1000 * Math.pow(1.5, session.stuckCounter), 10000) : // Exponential backoff up to 10s
        800; // Reduced from 2000ms for faster automation

      automationLogger.debug('Continuing loop', { sessionId, delay, stuckCounter: session.stuckCounter });

      // RACE CONDITION FIX: Check termination before scheduling next iteration
      if (isSessionTerminating(sessionId)) {
        automationLogger.debug('Session terminated during iteration', { sessionId });
        loopResolve?.(); // Signal that loop has yielded
        return;
      }

      // Store timeout reference for cleanup
      session.pendingTimeout = setTimeout(() => {
        session.pendingTimeout = null;
        startAutomationLoop(sessionId);
      }, delay);
    }

  } catch (error) {
    automationLogger.error('Automation loop error', { sessionId, error: error.message });

    // Check if session still exists before updating
    const currentSession = activeSessions.get(sessionId);
    if (currentSession && !currentSession.isTerminating) {
      currentSession.status = 'error';
      currentSession.error = error.message;

      // Save session logs so failures are recorded
      const duration = Date.now() - currentSession.startTime;
      automationLogger.logSessionEnd(sessionId, 'error', currentSession.actionHistory?.length || 0, duration);
      automationLogger.saveSession(sessionId, currentSession);
      extractAndStoreMemories(sessionId, currentSession).catch(() => {});

      // Clean up visual overlays on error (was previously missing, leaving orphaned overlays)
      endSessionOverlays(currentSession, 'error');
      cleanupSession(sessionId);
    }

    // Notify UI about error (keep message simple for user)
    const userError = error.message && error.message.length > 100
      ? 'Something went wrong. Please try again.'
      : (error.message || 'Something went wrong. Please try again.');
    fsbBroadcastAutomationLifecycle({
      action: 'automationError',
      sessionId,
      error: userError,
      task: currentSession?.task
    });
  } finally {
    // Signal that this loop iteration has completed
    loopResolve?.();

    // Defensive: If session was terminated (stopped/failed) and the loop is exiting,
    // notify the UI in case the stop handler's sendResponse didn't reach it
    const finalSession = activeSessions.get(sessionId);
    if (!finalSession || finalSession.status === 'stopped' || finalSession.status === 'failed') {
      fsbBroadcastAutomationLifecycle({
        action: 'automationError',
        sessionId,
        error: 'Automation ended.',
        task: finalSession?.task
      }).catch((err) => {
        console.warn('[FSB] automationError sendMessage delivery failed', { sessionId, error: err && err.message });
      });
    }
  }
}

/**
 * Calls the xAI Grok-3-mini API to generate automation actions
 * @param {string} task - The task description in natural language
 * @param {Object} structuredDOM - The structured DOM representation
 * @param {Object} settings - Extension settings including API key
 * @param {Object|null} context - Optional context for stuck detection and history
 * @returns {Promise<Object>} AI response with actions and completion status
 */
async function callAIAPI(task, structuredDOM, settings, context = null) {
  try {
    // Get settings if not provided
    if (!settings) {
      settings = await config.getAll();
    }

    // Check if appropriate API key is configured for the selected provider
    const provider = settings.modelProvider || 'xai';
    const providerApiKeyMap = {
      xai: { key: 'apiKey', name: 'xAI' },
      gemini: { key: 'geminiApiKey', name: 'Gemini' },
      openai: { key: 'openaiApiKey', name: 'OpenAI' },
      anthropic: { key: 'anthropicApiKey', name: 'Anthropic' }
    };
    const providerConfig = providerApiKeyMap[provider];
    if (providerConfig && !settings[providerConfig.key]) {
      throw new Error(`${providerConfig.name} API key not configured. Please set it in extension settings.`);
    }

    // Get or create AI integration instance for this session
    // Reusing instances enables multi-turn conversation history
    const sessionId = context?.sessionId;
    let ai;

    if (sessionId && sessionAIInstances.has(sessionId)) {
      // Reuse existing instance for multi-turn conversation
      ai = sessionAIInstances.get(sessionId);
      automationLogger.debug('Reusing AI instance for multi-turn', { sessionId });
    } else {
      // Create new AI integration instance
      ai = new AIIntegration(settings);

      // Store for future iterations if we have a session ID
      if (sessionId) {
        sessionAIInstances.set(sessionId, ai);
        automationLogger.debug('Created new AI instance for session', { sessionId });
      }
    }

    automationLogger.logAPI(context?.sessionId, settings.modelProvider || 'xai', 'call', {
      task: task.substring(0, 100),
      domType: structuredDOM._isDelta ? 'delta' : 'full',
      iteration: context?.iterationCount || 0,
      multiTurn: sessionId && sessionAIInstances.has(sessionId)
    });

    // FSB TIMING: Track AI API call time
    const aiCallStart = Date.now();
    // Get automation actions with context (multi-turn if available)
    // FIX 1B: Pass shouldAbort callback so retry loop can check if session was stopped
    const result = await ai.getAutomationActions(task, structuredDOM, context, {
      shouldAbort: () => isSessionTerminating(context?.sessionId)
    });
    automationLogger.logTiming(context?.sessionId, 'LLM', 'api_call', Date.now() - aiCallStart, { model: settings.modelName || 'default' });

    return result;
    
  } catch (error) {
    automationLogger.error('AI API error', { sessionId: context?.sessionId, error: error.message });

    // CRITICAL FIX: Do NOT mark taskComplete: true on errors - this falsely reports success
    // Return error response that stops automation but indicates failure
    return {
      actions: [],
      taskComplete: false,  // FIX: Do not mark as complete when there's an error
      failedDueToError: true,  // NEW: Explicit error flag for UI to display
      reasoning: '',
      result: `Task failed due to API error: ${error.message}. The automation will stop. Please check your API settings and try again.`,
      error: true
    };
  }
}

// Handle usage tracking from all contexts
function handleTrackUsage(request, sender, sendResponse) {
  automationLogger.debug('Usage tracking request received', {});

  // Initialize analytics if not already done
  const analytics = initializeAnalytics();

  const { model, inputTokens, outputTokens, success, source, tokenSource, timestamp, provider } = request.data;

  automationLogger.logAPI(null, 'analytics', 'track_request', {
    model,
    inputTokens,
    outputTokens,
    success,
    tokenSource,
    context: sender.tab ? 'content' : 'extension'
  });

  // Track the usage and handle response
  analytics.trackUsage(model, inputTokens, outputTokens, success, source || 'automation', provider || '')
    .then(() => {
      // Broadcast update to all extension contexts
      broadcastAnalyticsUpdate();

      automationLogger.debug('Usage tracking completed', {});
      sendResponse({ success: true, message: 'Usage tracked successfully' });
    })
    .catch((error) => {
      automationLogger.error('Failed to handle usage tracking', { error: error.message });
      sendResponse({ success: false, error: error.message });
    });
  
  // Return true to indicate async response
  return true;
}

// Broadcast analytics updates to all extension contexts
function broadcastAnalyticsUpdate() {
  // Send to all extension contexts (popup, sidepanel, options)
  chrome.runtime.sendMessage({
    type: 'ANALYTICS_UPDATE'
  }).catch(() => {
    // Ignore errors if no listeners
  });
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
        finalizeSessionMetrics(sessionId, false); // Tab closed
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

/**
 * Handle CDP-based text insertion for stubborn editors (Slack, Notion, Google Docs, etc.)
 * Uses Chrome DevTools Protocol for guaranteed keystroke delivery
 * @param {Object} request - The request object containing text to insert
 * @param {Object} sender - The message sender
 * @param {Function} sendResponse - Function to send response
 */
function isCdpDebuggerContention(error) {
  const message = error && error.message ? error.message : String(error || '');
  return /another debugger|already attached|debugger is busy|target is being debugged/i.test(message);
}

function cdpDebuggerBusyError(tabId, cause) {
  const leaseApi = globalThis.FsbCdpLease;
  const error = leaseApi && typeof leaseApi.busyError === 'function'
    ? leaseApi.busyError(tabId)
    : new Error(`The debugger for tab ${tabId} is busy. Retry the operation.`);
  error.code = 'SCREENSHOT_DEBUGGER_BUSY';
  error.retryable = true;
  if (cause) error.cause = cause;
  return error;
}

function cdpFailureResult(error, extra) {
  return Object.assign({
    success: false,
    error: error && error.message ? error.message : String(error),
    code: error && error.code ? error.code : undefined,
    retryable: Boolean(error && error.retryable)
  }, extra || {});
}

async function attachFsbDebugger(tabId, operation) {
  if (globalThis.FsbDebuggerSessions) {
    try {
      await globalThis.FsbDebuggerSessions.attach({ tabId }, '1.3');
    } catch (error) {
      if (isCdpDebuggerContention(error)) throw cdpDebuggerBusyError(tabId, error);
      throw error;
    }
    return;
  }
  // The per-tab lease makes it safe to release FSB's own warm Input-domain
  // attachment. A foreign owner is never detached.
  if (keyboardEmulator && keyboardEmulator.isAttachedTo(tabId)) {
    automationLogger.debug(`${operation}: detaching FSB KeyboardEmulator before attaching`, { tabId });
    await keyboardEmulator.detachDebugger(tabId);
  }
  try {
    await chrome.debugger.attach({ tabId }, '1.3');
  } catch (error) {
    if (isCdpDebuggerContention(error)) throw cdpDebuggerBusyError(tabId, error);
    throw error;
  }
}

const EXECUTE_JS_DEBUGGER_TIMEOUT_MS = 10000;

/**
 * Run execute_js code through FSB's debugger session, for a page whose policy
 * (a Content Security Policy without 'unsafe-eval', or Trusted Types) refused
 * to compile it. That policy does not govern DevTools evaluation. The caller
 * passes only a non-incognito tab its agent owns, where FSB already holds a
 * debugger session. Returns execute_js's result shape. Throws only when the
 * code cannot have run (no lease, no debugger); once evaluation starts, every
 * outcome is a result.
 * @param {number} tabId
 * @param {string} code
 */
async function evaluateExecuteJsWithDebugger(tabId, code) {
  // The page function's wrapper: the same return values and the same
  // serialization, with a runtime error reported by its message.
  const expression = '(() => {\n'
    + '  let result;\n'
    + '  try {\n'
    + '    result = (function () {\n' + code + '\n    })();\n'
    + '  } catch (error) {\n'
    + '    return { error: (error && error.message) || String(error) };\n'
    + '  }\n'
    + "  if (result === undefined) return { value: 'undefined' };\n"
    + "  if (result === null) return { value: 'null' };\n"
    + "  if (typeof result === 'object') {\n"
    + '    try { return { value: JSON.stringify(result) }; } catch (_error) { return { value: String(result) }; }\n'
    + '  }\n'
    + '  return { value: String(result) };\n'
    + '})()';
  return globalThis.FsbCdpLease.run(tabId, async () => {
    await attachFsbDebugger(tabId, 'execute_js');
    let timer;
    try {
      const response = await Promise.race([
        chrome.debugger.sendCommand({ tabId }, 'Runtime.evaluate', {
          expression,
          returnByValue: true,
          awaitPromise: false,
          timeout: EXECUTE_JS_DEBUGGER_TIMEOUT_MS
        }),
        new Promise(resolve => { timer = setTimeout(() => resolve(null), EXECUTE_JS_DEBUGGER_TIMEOUT_MS + 2000); })
      ]);
      if (!response) {
        return { success: false, outcome: 'unknown', mayHaveExecuted: true, tool: 'execute_js',
          error: 'execute_js did not finish within 10 seconds. The code may still be running in the page.' };
      }
      if (response.exceptionDetails) {
        // A compile error (the code never ran) or a terminated run.
        const details = response.exceptionDetails;
        const description = details.exception && typeof details.exception.description === 'string'
          ? details.exception.description.split('\n')[0]
          : '';
        return { success: false, tool: 'execute_js', error: description || details.text || 'execute_js threw an exception' };
      }
      const value = response.result ? response.result.value : undefined;
      if (value && typeof value.error === 'string') {
        return { success: false, tool: 'execute_js', error: value.error };
      }
      return { success: true, result: value && typeof value.value === 'string' ? value.value : 'undefined', tool: 'execute_js' };
    } catch (error) {
      return { success: false, outcome: 'unknown', mayHaveExecuted: true, tool: 'execute_js',
        error: `execute_js could not finish through the debugger: ${(error && error.message) || String(error)}` };
    } finally {
      clearTimeout(timer);
      // Keeps the session of a tab an agent owns; detaches only one this call made.
      if (globalThis.FsbDebuggerSessions) await globalThis.FsbDebuggerSessions.detach({ tabId }).catch(() => {});
      else await chrome.debugger.detach({ tabId }).catch(() => {});
    }
  }, { timeoutMs: 10000, holdMs: EXECUTE_JS_DEBUGGER_TIMEOUT_MS + 5000 });
}

// Chrome's native input and a user's mouse share pointer capture. Let an
// already-grabbed pill settle before sending the agent's gesture to the page.
async function withPagePointerInput(tabId, verb, dispatch) {
  const gestures = ['cdpMouseClick', 'cdpMouseMove', 'cdpMouseClickAndHold', 'cdpMouseDrag', 'cdpMouseDragVariableSpeed',
    'cdpMouseWheel', 'cdpClickAt', 'cdpDoubleClickAt', 'cdpClickAndHold', 'cdpDrag', 'cdpDragVariableSpeed', 'cdpScrollAt'];
  if (!tabId || !gestures.includes(verb)) return dispatch();

  // Runs in the content script's isolated world. The count also covers a pill
  // that first appears during input. Only the main frame hosts the status pill.
  function routePointer(active) {
    window.__fsbPagePointerInputs = Math.max(0, (window.__fsbPagePointerInputs || 0) + (active ? 1 : -1));
    const placement = window.FSB?.progressOverlay?.placement;
    if (!placement) return;
    placement.updateHitTesting();
    if (active && placement.drag) {
      return new Promise(resolve => placement.drag.events.signal.addEventListener('abort', () => resolve(), { once: true }));
    }
  }

  let documentId;
  try {
    const [injection] = await chrome.scripting.executeScript({
      target: { tabId }, injectImmediately: true, func: routePointer, args: [true]
    });
    documentId = injection.documentId;
  } catch (_error) {
    // A page that disallows content scripts cannot host the pill.
    return dispatch();
  }
  try {
    return await dispatch();
  } finally {
    // A navigation discards the old document's routing state with it.
    const target = documentId ? { tabId, documentIds: [documentId] } : { tabId };
    await chrome.scripting.executeScript({ target, injectImmediately: true, func: routePointer, args: [false] }).catch(() => {});
  }
}

async function runLegacyCdpMessageWithLease(handler, request, sender, sendResponse) {
  const tabId = sender && sender.tab ? sender.tab.id : null;
  const dispatch = () => handler(request, sender, sendResponse);
  if (!tabId || !globalThis.FsbCdpLease || typeof globalThis.FsbCdpLease.acquire !== 'function') {
    return withPagePointerInput(tabId, request.action, dispatch);
  }
  try {
    return await withPagePointerInput(tabId, request.action, async () => {
      // Start the bounded debugger lease after any human drag has finished.
      if (handler !== handleCDPInsertTextUnlocked) await requireForegroundNativeInput(tabId);
      const lease = await globalThis.FsbCdpLease.acquire(tabId, {
        timeoutMs: 10000,
        holdMs: cdpToolLeaseHoldMs(request)
      });
      try {
        return await dispatch();
      } finally {
        lease.release();
      }
    });
  } catch (error) {
    sendResponse(cdpFailureResult(error));
  }
}

async function handleCDPInsertText(request, sender, sendResponse) {
  return runLegacyCdpMessageWithLease(handleCDPInsertTextUnlocked, request, sender, sendResponse);
}

async function prepareCdpTextTarget(tabId, selector, position) {
  if (!selector && position === 'caret') return { success: true };
  // A hung page (an open dialog, a busy main thread) holds the injection until
  // it recovers. Give up well before the MCP call does, and make a script that
  // runs after that do nothing, so no text is sent once the caller has moved on.
  const deadline = Date.now() + 6000;
  const injection = chrome.scripting.executeScript({
    target: { tabId },
    func: (css, placement, notAfter) => {
      if (Date.now() > notAfter) return { success: false, expired: true };
      // chrome.dom reaches closed shadow roots; without it only open ones are visible.
      const shadowOf = (node) => {
        try {
          const root = globalThis.chrome?.dom?.openOrClosedShadowRoot?.(node);
          if (root) return root;
        } catch (_error) { /* chrome.dom accepts HTML elements only */ }
        return node?.shadowRoot || null;
      };
      const editable = 'input:not([type="hidden"]), textarea, [contenteditable="true"], [contenteditable=""]';
      const notOneField = { success: false, error: 'Selector must identify exactly one editable field' };
      let element;
      try {
        if (css) {
          // "host >>> field" steps into each named host's shadow root.
          const parts = css.split('>>>').map(part => part.trim());
          let scope = document;
          for (const part of parts.slice(0, -1)) {
            const host = scope.querySelector(part);
            scope = host && shadowOf(host);
            if (!scope) return notOneField;
          }
          const matches = Array.from(scope.querySelectorAll(parts[parts.length - 1]));
          if (matches.length !== 1) return notOneField;
          element = matches[0];
        } else {
          element = document.activeElement;
          // Focus inside a web component is reported as its host.
          while (element && shadowOf(element)?.activeElement) element = shadowOf(element).activeElement;
        }
      } catch (error) {
        return { success: false, error: `Invalid editable selector: ${error.message}` };
      }
      // Canvas editors (Google Docs) keep focus in a nested text-event frame
      // this script cannot reach. The key and insert events go to that focused
      // frame, so its own editor handles the selection.
      if (!css && element?.tagName === 'IFRAME') return {
        success: true, nestedFrame: true,
        docsCanvas: globalThis.location?.hostname === 'docs.google.com' && location.pathname.startsWith('/document/') &&
          element.classList?.contains('docs-texteventtarget-iframe') === true
      };
      if (element?.isContentEditable) {
        element = element.closest('[contenteditable="true"], [contenteditable=""]') || element;
      } else if (element && !['INPUT', 'TEXTAREA'].includes(element.tagName)) {
        let candidates = element.querySelectorAll(editable);
        // A web component keeps its field in its shadow root.
        if (candidates.length === 0 && shadowOf(element)) candidates = shadowOf(element).querySelectorAll(editable);
        if (candidates.length !== 1) return { success: false, error: 'Target is not one editable field' };
        element = candidates[0];
      }
      if (!element || (!['INPUT', 'TEXTAREA'].includes(element.tagName) && !element.isContentEditable)) {
        return { success: false, error: 'Target is not editable' };
      }
      try {
        element.focus();
        const previous = ['INPUT', 'TEXTAREA'].includes(element.tagName) ? element.value : element.innerText;
        let keyboardEnd = false;
        if (placement === 'end' || placement === 'replace_all') {
          if (typeof element.setSelectionRange === 'function') {
            const at = placement === 'end' ? element.value.length : 0;
            try {
              element.setSelectionRange(at, placement === 'end' ? at : element.value.length);
            } catch (error) {
              if (error.name !== 'InvalidStateError') throw error;
              // Email/number inputs expose the method but reject selection.
              // CDP can position their caret with a native key instead.
              keyboardEnd = true;
            }
          } else {
            const selection = window.getSelection();
            const range = document.createRange();
            range.selectNodeContents(element);
            if (placement === 'end') range.collapse(false);
            selection.removeAllRanges();
            selection.addRange(range);
          }
        }
        return { success: true, previous, keyboardEnd };
      } catch (error) {
        return { success: false, mayHaveExecuted: false,
          error: `Unable to prepare editable field: ${error.message}` };
      }
    },
    args: [selector || null, position, deadline]
  });
  injection.catch(() => {});
  const timedOut = {};
  let timer;
  const expired = new Promise(resolve => { timer = setTimeout(() => resolve(timedOut), 6000); });
  const results = await Promise.race([injection, expired]).finally(() => clearTimeout(timer));
  if (results === timedOut) {
    return { success: false, errorCode: 'PAGE_UNRESPONSIVE', retryable: true,
      error: 'The page did not respond while locating the editable field. No text was sent.' };
  }
  const [result] = results || [];
  return result?.result || { success: false, error: 'Unable to inspect editable field' };
}

async function recoverStalledTabNavigation(tabId, stillPending, { allowCrash = true } = {}) {
  // A slow network can delay a commit too; terminate only a renderer that cannot answer.
  // The probe skips the document_idle wait so a page that is still parsing can answer.
  let probeTimer;
  const probe = chrome.scripting.executeScript({ target: { tabId }, func: () => true, injectImmediately: true });
  const responsive = await Promise.race([
    probe.then(() => true, () => true),
    new Promise(resolve => { probeTimer = setTimeout(() => resolve(false), 500); })
  ]).finally(() => clearTimeout(probeTimer));
  globalThis.automationLogger?.debug('Navigation renderer responsiveness probe', { tabId, responsive });
  if (responsive || !stillPending()) return false;
  let lease;
  let attached = false;
  try {
    lease = await globalThis.FsbCdpLease.acquire(tabId, { timeoutMs: 1000, holdMs: 5000 });
    if (!stillPending()) return false;
    // Preserve an established FSB session: attaching a fresh inspector to an
    // already-busy renderer may queue Runtime commands behind the busy task.
    const reuseOwnedSession = globalThis.FsbDebuggerSessions?.isAttachedTo(tabId) ||
      (typeof keyboardEmulator !== 'undefined' && keyboardEmulator?.isAttachedTo(tabId));
    if (!reuseOwnedSession) {
      await attachFsbDebugger(tabId, 'navigation recovery');
      attached = true;
    }
    globalThis.automationLogger?.debug('Navigation renderer recovery attached', { tabId, reused: !!reuseOwnedSession });
    if (!stillPending()) return false;
    let commandTimer;
    try {
      await Promise.race([
        chrome.debugger.sendCommand({ tabId }, 'Runtime.terminateExecution'),
        new Promise((_, reject) => { commandTimer = setTimeout(() => reject(new Error('Navigation recovery timed out')), 2000); })
      ]).finally(() => clearTimeout(commandTimer));
    } catch (error) {
      // Chrome 156 refuses Runtime.terminateExecution from extension debugger
      // clients. Crashing the hung renderer before the navigation is requested
      // lets it commit in a fresh one, and the tab keeps its id. Once the
      // navigation is pending the crash no longer frees the tab, so callers
      // allow it only before then.
      if (!allowCrash || !/not allowed for untrusted clients/i.test((error && error.message) || String(error))) throw error;
      if (!stillPending()) return false;
      // A crash also takes down any tab sharing the renderer process, so a
      // long task gets one more second to finish first.
      let graceTimer;
      const answered = await Promise.race([
        probe.then(() => true, () => true),
        new Promise(resolve => { graceTimer = setTimeout(() => resolve(false), 1000); })
      ]).finally(() => clearTimeout(graceTimer));
      if (answered || !stillPending()) return false;
      globalThis.automationLogger?.debug('Navigation renderer crash requested', { tabId });
      return await crashStalledRenderer(tabId);
    }
    return true;
  } finally {
    if (attached) {
      try { await (globalThis.FsbDebuggerSessions || chrome.debugger).detach({ tabId }); } catch (_error) { /* target may have navigated */ }
    }
    lease?.release();
  }
}

// Page.crash never answers. The debugger stays attached and reports
// Inspector.targetCrashed instead. Resolves true on that event, or false if
// Chrome refuses the crash or the short bound passes first. The navigation
// goes ahead either way.
function crashStalledRenderer(tabId) {
  return new Promise(resolve => {
    const onEvent = chrome.debugger.onEvent;
    let timer;
    const listener = (source, method) => {
      if (source && source.tabId === tabId && method === 'Inspector.targetCrashed') done(true);
    };
    let settled = false;
    const done = (crashed, error) => {
      clearTimeout(timer);
      if (onEvent && typeof onEvent.removeListener === 'function') onEvent.removeListener(listener);
      if (!settled) globalThis.automationLogger?.debug('Navigation renderer crash result', { tabId, crashed, error });
      settled = true;
      resolve(crashed);
    };
    if (onEvent && typeof onEvent.addListener === 'function') onEvent.addListener(listener);
    timer = setTimeout(() => done(false, 'No crash reported'), 1000);
    Promise.resolve(chrome.debugger.sendCommand({ tabId }, 'Page.crash'))
      .catch(error => done(false, (error && error.message) || String(error)));
  });
}

async function requireForegroundNativeInput(tabId) {
  // A platform without native input (Safari: no chrome.debugger) never sends
  // any. The caller's CDP attach fails and it falls back to DOM events, which
  // need no focus, so refusing here would only block that fallback.
  if (globalThis.FsbPlatform?.caps?.trustedInput === false) return;
  // Under the visibility lease Chrome delivers native input to the tab where
  // it is, and the user's own tab keeps the real focus.
  if (globalThis.FsbVisibilityLease && await globalThis.FsbVisibilityLease.touch(tabId)) return;
  const tab = await chrome.tabs.get(tabId);
  const window = await chrome.windows.get(tab.windowId);
  if (!tab.active || !window.focused || window.state === 'minimized') {
    throw Object.assign(new Error('Native keyboard and mouse input requires the tab in the foreground. Use switch_tab with active:true, then retry.'), {
      code: 'TAB_NOT_FOREGROUND', retryable: true, outcome: 'failed', mayHaveExecuted: false
    });
  }
}

async function dispatchCdpTextInsertion(tabId, text, position = 'caret', selector = null, options = {}) {
  if (!['caret', 'end', 'replace_all'].includes(position)) {
    return { success: false, error: 'Invalid insertion position' };
  }
  // Code editors keep their own cursor, so a DOM selection cannot move it, and
  // EditContext editors (Monaco 0.57+) have no text field for the lookup to find.
  const prepared = options.editorOwnsCaret && !selector && position !== 'caret'
    ? { success: true, editorOwnsCaret: true }
    : await prepareCdpTextTarget(tabId, selector, position);
  if (!prepared.success) return prepared;
  const needsKeys = position !== 'caret' &&
    (prepared.keyboardEnd || prepared.nestedFrame || prepared.editorOwnsCaret);
  if (needsKeys) await requireForegroundNativeInput(tabId);
  const isMac = typeof navigator !== 'undefined' &&
    (/Macintosh/.test(navigator.userAgent || '') || /Mac/.test(navigator.platform || ''));
  const modifiers = isMac ? 4 : 2;
  // Once the caller has been told the outcome, no further step may reach the page.
  let abandoned = false;
  let inputSent = false;
  const send = async (method, params) => {
    if (needsKeys) await requireForegroundNativeInput(tabId);
    if (abandoned) throw new Error('Text input was abandoned after the page stopped responding.');
    inputSent = true;
    return chrome.debugger.sendCommand({ tabId }, method, params);
  };
  const input = (async () => {
    if (position === 'end' && prepared.keyboardEnd) {
      const endKey = { key: 'End', code: 'End', windowsVirtualKeyCode: 35, nativeVirtualKeyCode: 35 };
      await send('Input.dispatchKeyEvent', {
        type: 'keyDown', ...endKey, commands: ['moveToEndOfDocument']
      });
      await send('Input.dispatchKeyEvent', { type: 'keyUp', ...endKey });
    }
    if (position === 'end' && (prepared.nestedFrame || prepared.editorOwnsCaret)) {
      // The caret is in a frame the lookup could not reach, or in an editor
      // that ignores DOM selection, so move it with the editor's own
      // end-of-document shortcut.
      const endKey = isMac
        ? { key: 'ArrowDown', code: 'ArrowDown', windowsVirtualKeyCode: 40, nativeVirtualKeyCode: 40 }
        : { key: 'End', code: 'End', windowsVirtualKeyCode: 35, nativeVirtualKeyCode: 35 };
      await send('Input.dispatchKeyEvent', {
        type: 'keyDown', modifiers, ...endKey,
        ...(prepared.docsCanvas ? {} : { commands: ['moveToEndOfDocument'] })
      });
      await send('Input.dispatchKeyEvent', { type: 'keyUp', modifiers, ...endKey });
    }
    if (position === 'replace_all' && needsKeys) {
      await send('Input.dispatchKeyEvent', {
        type: 'keyDown', modifiers, key: 'a', code: 'KeyA',
        windowsVirtualKeyCode: 65, nativeVirtualKeyCode: 65,
        // Docs handles the shortcut itself; Blink's selectAll command selects its hidden input.
        ...(prepared.docsCanvas ? {} : { commands: ['selectAll'] })
      });
      await send('Input.dispatchKeyEvent', {
        type: 'keyUp', modifiers, key: 'a', code: 'KeyA',
        windowsVirtualKeyCode: 65, nativeVirtualKeyCode: 65
      });
      if (prepared.docsCanvas) {
        await new Promise(resolve => setTimeout(resolve, 150));
        const backspace = { key: 'Backspace', code: 'Backspace', windowsVirtualKeyCode: 8, nativeVirtualKeyCode: 8 };
        await send('Input.dispatchKeyEvent', { type: 'keyDown', ...backspace });
        await send('Input.dispatchKeyEvent', { type: 'keyUp', ...backspace });
      }
    }
    await send('Input.insertText', { text });
  })();
  input.catch(() => {});
  // Sent input cannot be recalled. A page that stops answering here leaves the
  // outcome unknown, which must be reported before the MCP call times out.
  let timer;
  const stalled = new Promise((_, reject) => {
    timer = setTimeout(() => {
      abandoned = true;
      reject(new Error('The page did not acknowledge the text input in time.'));
    }, 8000);
  });
  try {
    await Promise.race([input, stalled]);
  } catch (error) {
    // Input may already have reached the page, so a partial edit is possible.
    if (error && typeof error === 'object') error.mayHaveExecuted = inputSent;
    throw error;
  } finally {
    clearTimeout(timer);
  }
  return { success: true, text, length: text.length, position, mayHaveExecuted: true };
}

async function handleCDPInsertTextUnlocked(request, sender, sendResponse) {
  const tabId = sender.tab?.id;
  const { text, clearFirst, selector, editorOwnsCaret } = request;
  const position = request.position || (clearFirst ? 'replace_all' : 'caret');

  if (!tabId) {
    sendResponse({ success: false, error: 'No tab ID available' });
    return;
  }

  if (!text) {
    sendResponse({ success: false, error: 'No text provided' });
    return;
  }

  let debuggerAttached = false;
  let textInserted = false;

  try {
    automationLogger.logActionExecution(null, 'cdpInsertText', 'start', { tabId, textLength: text.length });

    await attachFsbDebugger(tabId, 'cdpInsertText');
    debuggerAttached = true;

    const inserted = await dispatchCdpTextInsertion(tabId, text, position, selector,
      { editorOwnsCaret: editorOwnsCaret === true });
    if (!inserted.success) {
      await (globalThis.FsbDebuggerSessions || chrome.debugger).detach({ tabId });
      debuggerAttached = false;
      sendResponse(inserted);
      return;
    }
    textInserted = true;

    // Detach debugger
    await (globalThis.FsbDebuggerSessions || chrome.debugger).detach({ tabId });
    debuggerAttached = false;

    automationLogger.logActionExecution(null, 'cdpInsertText', 'complete', { success: true, tabId, textLength: text.length });
    sendResponse({
      success: true,
      text: text,
      method: 'cdp',
      length: text.length
    });

  } catch (error) {
    automationLogger.logActionExecution(null, 'cdpInsertText', 'complete', { success: false, tabId, error: error.message });

    // Try to detach debugger if it was attached
    if (debuggerAttached) {
      try {
        await (globalThis.FsbDebuggerSessions || chrome.debugger).detach({ tabId });
      } catch (detachError) {
        automationLogger.debug('Debugger already detached', { tabId });
      }
    }

    // Attach and target failures happen before any input and keep their
    // retryable classification.
    const failure = cdpFailureResult(error, { method: 'cdp' });
    sendResponse(textInserted || error?.mayHaveExecuted
      ? { ...failure, outcome: 'unknown', mayHaveExecuted: true, retryable: false }
      : failure);
  }
}

/**
 * Handle CDP-based mouse click at viewport coordinates.
 * Uses Chrome DevTools Protocol Input.dispatchMouseEvent for precise click delivery.
 * @param {Object} request - { x, y, shiftKey, ctrlKey, altKey }
 * @param {Object} sender - The message sender
 * @param {Function} sendResponse - Function to send response
 */
async function handleCDPMouseClick(request, sender, sendResponse) {
  return runLegacyCdpMessageWithLease(handleCDPMouseClickUnlocked, request, sender, sendResponse);
}

async function handleCDPMouseClickUnlocked(request, sender, sendResponse) {
  const tabId = sender.tab?.id;
  const { x, y, shiftKey, ctrlKey, altKey } = request;

  if (!tabId) {
    sendResponse({ success: false, error: 'No tab ID available' });
    return;
  }

  // T-181-01: Validate coordinates are finite numbers
  if (!Number.isFinite(x) || !Number.isFinite(y)) {
    sendResponse({ success: false, error: 'x and y must be finite numbers' });
    return;
  }

  let debuggerAttached = false;

  try {
    automationLogger.logActionExecution(null, 'cdpMouseClick', 'start', { tabId, x, y });

    await attachFsbDebugger(tabId, 'cdpMouseClick');
    debuggerAttached = true;

    const modifiers = (altKey ? 1 : 0) | (ctrlKey ? 2 : 0) | (shiftKey ? 8 : 0);

    // Mouse pressed
    await chrome.debugger.sendCommand({ tabId }, 'Input.dispatchMouseEvent', {
      type: 'mousePressed', x, y, button: 'left', clickCount: 1, modifiers
    });

    // Mouse released
    await chrome.debugger.sendCommand({ tabId }, 'Input.dispatchMouseEvent', {
      type: 'mouseReleased', x, y, button: 'left', clickCount: 1, modifiers
    });

    await (globalThis.FsbDebuggerSessions || chrome.debugger).detach({ tabId });
    debuggerAttached = false;

    automationLogger.logActionExecution(null, 'cdpMouseClick', 'complete', { success: true, tabId, x, y });
    sendResponse({ success: true, x, y });

  } catch (error) {
    automationLogger.logActionExecution(null, 'cdpMouseClick', 'complete', { success: false, tabId, error: error.message });
    if (debuggerAttached) {
      try { await (globalThis.FsbDebuggerSessions || chrome.debugger).detach({ tabId }); } catch (_e) { /* ignore */ }
    }
    sendResponse(cdpFailureResult(error));
  }
}

/**
 * Move the mouse pointer to viewport coordinates with native input. The page's
 * :hover state follows only real pointer input, so hover uses this.
 * @param {Object} request - { x, y }
 * @param {Object} sender - The message sender
 * @param {Function} sendResponse - Function to send response
 */
async function handleCDPMouseMove(request, sender, sendResponse) {
  return runLegacyCdpMessageWithLease(handleCDPMouseMoveUnlocked, request, sender, sendResponse);
}

async function handleCDPMouseMoveUnlocked(request, sender, sendResponse) {
  const tabId = sender.tab?.id;
  const { x, y } = request;

  if (!tabId) {
    sendResponse({ success: false, error: 'No tab ID available' });
    return;
  }
  if (!Number.isFinite(x) || !Number.isFinite(y)) {
    sendResponse({ success: false, error: 'x and y must be finite numbers' });
    return;
  }

  let debuggerAttached = false;
  try {
    await attachFsbDebugger(tabId, 'cdpMouseMove');
    debuggerAttached = true;
    await chrome.debugger.sendCommand({ tabId }, 'Input.dispatchMouseEvent', {
      type: 'mouseMoved', x, y, button: 'none'
    });
    await (globalThis.FsbDebuggerSessions || chrome.debugger).detach({ tabId });
    debuggerAttached = false;
    sendResponse({ success: true, x, y });
  } catch (error) {
    if (debuggerAttached) {
      try { await (globalThis.FsbDebuggerSessions || chrome.debugger).detach({ tabId }); } catch (_e) { /* ignore */ }
    }
    sendResponse(cdpFailureResult(error));
  }
}

/**
 * Handle CDP-based mouse click and hold at viewport coordinates.
 * Presses mouse button, waits for holdMs, then releases.
 * @param {Object} request - { x, y, holdMs }
 * @param {Object} sender - The message sender
 * @param {Function} sendResponse - Function to send response
 */
async function handleCDPMouseClickAndHold(request, sender, sendResponse) {
  return runLegacyCdpMessageWithLease(handleCDPMouseClickAndHoldUnlocked, request, sender, sendResponse);
}

async function handleCDPMouseClickAndHoldUnlocked(request, sender, sendResponse) {
  const tabId = sender.tab?.id;
  const { x, y } = request;
  const holdMs = request.holdMs || 5000;

  if (!tabId) {
    sendResponse({ success: false, error: 'No tab ID available' });
    return;
  }

  // T-181-01: Validate coordinates are finite numbers
  if (!Number.isFinite(x) || !Number.isFinite(y)) {
    sendResponse({ success: false, error: 'x and y must be finite numbers' });
    return;
  }

  let debuggerAttached = false;

  try {
    automationLogger.logActionExecution(null, 'cdpMouseClickAndHold', 'start', { tabId, x, y, holdMs });

    await attachFsbDebugger(tabId, 'cdpMouseClickAndHold');
    debuggerAttached = true;

    // Mouse pressed
    await chrome.debugger.sendCommand({ tabId }, 'Input.dispatchMouseEvent', {
      type: 'mousePressed', x, y, button: 'left', clickCount: 1
    });

    // Hold for specified duration
    await new Promise(r => setTimeout(r, holdMs));

    // Mouse released
    await chrome.debugger.sendCommand({ tabId }, 'Input.dispatchMouseEvent', {
      type: 'mouseReleased', x, y, button: 'left', clickCount: 1
    });

    await (globalThis.FsbDebuggerSessions || chrome.debugger).detach({ tabId });
    debuggerAttached = false;

    automationLogger.logActionExecution(null, 'cdpMouseClickAndHold', 'complete', { success: true, tabId, x, y, holdMs });
    sendResponse({ success: true, x, y, holdMs });

  } catch (error) {
    automationLogger.logActionExecution(null, 'cdpMouseClickAndHold', 'complete', { success: false, tabId, error: error.message });
    if (debuggerAttached) {
      try { await (globalThis.FsbDebuggerSessions || chrome.debugger).detach({ tabId }); } catch (_e) { /* ignore */ }
    }
    sendResponse(cdpFailureResult(error));
  }
}

/**
 * Handle CDP-based mouse drag from start to end coordinates.
 * Presses at start, moves in steps with linear interpolation, releases at end.
 * @param {Object} request - { startX, startY, endX, endY, steps, stepDelayMs, shiftKey, ctrlKey, altKey }
 * @param {Object} sender - The message sender
 * @param {Function} sendResponse - Function to send response
 */
async function handleCDPMouseDrag(request, sender, sendResponse) {
  return runLegacyCdpMessageWithLease(handleCDPMouseDragUnlocked, request, sender, sendResponse);
}

async function handleCDPMouseDragUnlocked(request, sender, sendResponse) {
  const tabId = sender.tab?.id;
  const { startX, startY, endX, endY, shiftKey, ctrlKey, altKey } = request;
  const steps = request.steps || 10;
  const stepDelayMs = request.stepDelayMs || 20;

  if (!tabId) {
    sendResponse({ success: false, error: 'No tab ID available' });
    return;
  }

  // T-181-01: Validate coordinates are finite numbers
  if (!Number.isFinite(startX) || !Number.isFinite(startY) ||
      !Number.isFinite(endX) || !Number.isFinite(endY)) {
    sendResponse({ success: false, error: 'All coordinates must be finite numbers' });
    return;
  }

  let debuggerAttached = false;

  try {
    automationLogger.logActionExecution(null, 'cdpMouseDrag', 'start', { tabId, startX, startY, endX, endY, steps });

    await attachFsbDebugger(tabId, 'cdpMouseDrag');
    debuggerAttached = true;

    const modifiers = (altKey ? 1 : 0) | (ctrlKey ? 2 : 0) | (shiftKey ? 8 : 0);

    // Mouse pressed at start position
    await chrome.debugger.sendCommand({ tabId }, 'Input.dispatchMouseEvent', {
      type: 'mousePressed', x: startX, y: startY, button: 'left', clickCount: 1, modifiers
    });

    // Move in steps with linear interpolation
    for (let i = 1; i <= steps; i++) {
      const progress = i / steps;
      const currentX = startX + (endX - startX) * progress;
      const currentY = startY + (endY - startY) * progress;
      await chrome.debugger.sendCommand({ tabId }, 'Input.dispatchMouseEvent', {
        type: 'mouseMoved', x: currentX, y: currentY, button: 'left', modifiers
      });
      if (i < steps) {
        await new Promise(r => setTimeout(r, stepDelayMs));
      }
    }

    // Mouse released at end position
    await chrome.debugger.sendCommand({ tabId }, 'Input.dispatchMouseEvent', {
      type: 'mouseReleased', x: endX, y: endY, button: 'left', clickCount: 1, modifiers
    });

    await (globalThis.FsbDebuggerSessions || chrome.debugger).detach({ tabId });
    debuggerAttached = false;

    automationLogger.logActionExecution(null, 'cdpMouseDrag', 'complete', { success: true, tabId, startX, startY, endX, endY, steps });
    sendResponse({ success: true, startX, startY, endX, endY, steps });

  } catch (error) {
    automationLogger.logActionExecution(null, 'cdpMouseDrag', 'complete', { success: false, tabId, error: error.message });
    if (debuggerAttached) {
      try { await (globalThis.FsbDebuggerSessions || chrome.debugger).detach({ tabId }); } catch (_e) { /* ignore */ }
    }
    sendResponse(cdpFailureResult(error));
  }
}

/**
 * Handle CDP-based mouse drag with variable speed between steps.
 * Same as drag but delay per step is randomized between minDelayMs and maxDelayMs.
 * @param {Object} request - { startX, startY, endX, endY, steps, minDelayMs, maxDelayMs }
 * @param {Object} sender - The message sender
 * @param {Function} sendResponse - Function to send response
 */
async function handleCDPMouseDragVariableSpeed(request, sender, sendResponse) {
  return runLegacyCdpMessageWithLease(handleCDPMouseDragVariableSpeedUnlocked, request, sender, sendResponse);
}

async function handleCDPMouseDragVariableSpeedUnlocked(request, sender, sendResponse) {
  const tabId = sender.tab?.id;
  const { startX, startY, endX, endY } = request;
  const steps = request.steps || 20;
  const minDelayMs = request.minDelayMs || 5;
  const maxDelayMs = request.maxDelayMs || 40;

  if (!tabId) {
    sendResponse({ success: false, error: 'No tab ID available' });
    return;
  }

  // T-181-01: Validate coordinates are finite numbers
  if (!Number.isFinite(startX) || !Number.isFinite(startY) ||
      !Number.isFinite(endX) || !Number.isFinite(endY)) {
    sendResponse({ success: false, error: 'All coordinates must be finite numbers' });
    return;
  }

  let debuggerAttached = false;

  try {
    automationLogger.logActionExecution(null, 'cdpMouseDragVariableSpeed', 'start', { tabId, startX, startY, endX, endY, steps });

    await attachFsbDebugger(tabId, 'cdpMouseDragVariableSpeed');
    debuggerAttached = true;

    // Mouse pressed at start position
    await chrome.debugger.sendCommand({ tabId }, 'Input.dispatchMouseEvent', {
      type: 'mousePressed', x: startX, y: startY, button: 'left', clickCount: 1
    });

    // Move in steps with variable-speed delays
    for (let i = 1; i <= steps; i++) {
      const progress = i / steps;
      const currentX = startX + (endX - startX) * progress;
      const currentY = startY + (endY - startY) * progress;
      await chrome.debugger.sendCommand({ tabId }, 'Input.dispatchMouseEvent', {
        type: 'mouseMoved', x: currentX, y: currentY, button: 'left'
      });
      if (i < steps) {
        const delay = Math.floor(Math.random() * (maxDelayMs - minDelayMs + 1)) + minDelayMs;
        await new Promise(r => setTimeout(r, delay));
      }
    }

    // Mouse released at end position
    await chrome.debugger.sendCommand({ tabId }, 'Input.dispatchMouseEvent', {
      type: 'mouseReleased', x: endX, y: endY, button: 'left', clickCount: 1
    });

    await (globalThis.FsbDebuggerSessions || chrome.debugger).detach({ tabId });
    debuggerAttached = false;

    automationLogger.logActionExecution(null, 'cdpMouseDragVariableSpeed', 'complete', { success: true, tabId, startX, startY, endX, endY, steps });
    sendResponse({ success: true, startX, startY, endX, endY, steps });

  } catch (error) {
    automationLogger.logActionExecution(null, 'cdpMouseDragVariableSpeed', 'complete', { success: false, tabId, error: error.message });
    if (debuggerAttached) {
      try { await (globalThis.FsbDebuggerSessions || chrome.debugger).detach({ tabId }); } catch (_e) { /* ignore */ }
    }
    sendResponse(cdpFailureResult(error));
  }
}

/**
 * Handle CDP-based mouse wheel event at viewport coordinates.
 * Dispatches a mouseWheel event with specified delta values.
 * @param {Object} request - { x, y, deltaX, deltaY }
 * @param {Object} sender - The message sender
 * @param {Function} sendResponse - Function to send response
 */
async function handleCDPMouseWheel(request, sender, sendResponse) {
  return runLegacyCdpMessageWithLease(handleCDPMouseWheelUnlocked, request, sender, sendResponse);
}

async function handleCDPMouseWheelUnlocked(request, sender, sendResponse) {
  const tabId = sender.tab?.id;
  const { x, y } = request;
  const deltaX = request.deltaX || 0;
  const deltaY = (typeof request.deltaY === 'number') ? request.deltaY : -120;

  if (!tabId) {
    sendResponse({ success: false, error: 'No tab ID available' });
    return;
  }

  // T-181-01: Validate coordinates are finite numbers
  if (!Number.isFinite(x) || !Number.isFinite(y)) {
    sendResponse({ success: false, error: 'x and y must be finite numbers' });
    return;
  }

  let debuggerAttached = false;

  try {
    automationLogger.logActionExecution(null, 'cdpMouseWheel', 'start', { tabId, x, y, deltaX, deltaY });

    await attachFsbDebugger(tabId, 'cdpMouseWheel');
    debuggerAttached = true;

    // Dispatch mouseWheel event
    await chrome.debugger.sendCommand({ tabId }, 'Input.dispatchMouseEvent', {
      type: 'mouseWheel', x, y, deltaX, deltaY
    });

    await (globalThis.FsbDebuggerSessions || chrome.debugger).detach({ tabId });
    debuggerAttached = false;

    automationLogger.logActionExecution(null, 'cdpMouseWheel', 'complete', { success: true, tabId, x, y, deltaX, deltaY });
    sendResponse({ success: true, x, y, deltaX, deltaY });

  } catch (error) {
    automationLogger.logActionExecution(null, 'cdpMouseWheel', 'complete', { success: false, tabId, error: error.message });
    if (debuggerAttached) {
      try { await (globalThis.FsbDebuggerSessions || chrome.debugger).detach({ tabId }); } catch (_e) { /* ignore */ }
    }
    sendResponse(cdpFailureResult(error));
  }
}

/**
 * Phase 34 (UPLOAD-01/02/04): set a real file from a disk PATH on an
 * <input type="file"> via CDP DOM.setFileInputFiles -- the only mechanism that
 * can populate a file input from disk (page JS is forbidden from setting
 * input.value or reading the filesystem). Shared by BOTH front doors (the MCP
 * dispatcher route and the autopilot executeBackgroundTool case) so the
 * sensitive-path denylist + audit chokepoint (security posture A) covers both.
 * Mirrors the executeCDPToolDirect attach / stale-retry / detach seam.
 *
 * @param {number} tabId    target tab (gate-resolved / owned)
 * @param {string} selector CSS selector for the file input (or a container holding one)
 * @param {string} filePath ABSOLUTE disk path; relative / ~ paths are rejected
 * @param {{allowManagedScreenshot?:boolean}} options private MCP screenshot authorization
 * @returns {Promise<{success:boolean, method?:string, selector?:string, file?:string, hadEffect?:boolean, error?:string, reason?:string}>}
 */
async function executeUploadFile(tabId, selector, filePath, options = {}) {
  if (!tabId) return { success: false, error: 'No tab ID available' };
  const leaseApi = globalThis.FsbCdpLease;
  if (!leaseApi || typeof leaseApi.run !== 'function') {
    return executeUploadFileUnlocked(tabId, selector, filePath, options);
  }
  try {
    return await leaseApi.run(
      tabId,
      () => executeUploadFileUnlocked(tabId, selector, filePath, options),
      { timeoutMs: 10000 }
    );
  } catch (error) {
    return {
      success: false,
      error: error && error.message ? error.message : String(error),
      code: error && error.code ? error.code : undefined,
      retryable: Boolean(error && error.retryable)
    };
  }
}

async function executeUploadFileUnlocked(tabId, selector, filePath, options = {}) {
  const denylist = (typeof globalThis !== 'undefined') ? globalThis.FsbUploadPathDenylist : null;
  const auditLog = (typeof globalThis !== 'undefined') ? globalThis.FsbAuditLog : null;

  // Best-effort target origin for the audit (never throws).
  let origin = '';
  try {
    const tab = await chrome.tabs.get(tabId);
    if (tab && tab.url) { try { origin = new URL(tab.url).origin; } catch (_e) { origin = ''; } }
  } catch (_e) { /* tab gone */ }

  async function audit(outcome, decision, errName) {
    if (!auditLog || typeof auditLog.append !== 'function') return;
    try {
      // The audit-log whitelist has no path field by design; persist origin +
      // outcome + decision only. The full path could leak filesystem structure
      // and must not be written to any durable logs.
      const rec = { ts: Date.now(), origin, slug: 'upload_file', method: 'upload', sideEffectClass: 'mutating', consentDecision: decision, outcome };
      if (errName) rec.error = errName;
      const p = auditLog.append(rec);
      if (p && typeof p.catch === 'function') p.catch(() => {});
    } catch (_e) { /* audit is best-effort, never blocks the action */ }
  }

  if (!tabId) return { success: false, error: 'No tab ID available' };
  if (typeof selector !== 'string' || !selector.trim()) {
    return { success: false, error: 'upload_file requires a selector (CSS selector for the file input)' };
  }
  if (typeof filePath !== 'string' || !filePath.trim()) {
    return { success: false, error: 'upload_file requires file_path (an absolute path to the file)' };
  }

  // Security posture A: sensitive-path denylist (shared chokepoint, both front doors).
  // Fail closed if the module failed to load or its contract is incomplete.
  if (!denylist
      || typeof denylist.isAbsolutePath !== 'function'
      || typeof denylist.classify !== 'function'
      || typeof denylist.basenameOf !== 'function') {
    automationLogger.logActionExecution(null, 'cdpUploadFile', 'complete', { success: false, tabId, blocked: true, reason: 'denylist-unavailable' });
    await audit('blocked', 'denylist-unavailable', null);
    return { success: false, error: 'upload_file blocked: sensitive-path denylist unavailable', reason: 'denylist-unavailable' };
  }

  let absolutePath = false;
  try {
    absolutePath = denylist.isAbsolutePath(filePath);
  } catch (error) {
    automationLogger.logActionExecution(null, 'cdpUploadFile', 'complete', { success: false, tabId, blocked: true, reason: 'denylist-error' });
    await audit('blocked', 'denylist-error', (error && error.name) ? error.name : 'Error');
    return { success: false, error: 'upload_file blocked: sensitive-path denylist failed while checking the path', reason: 'denylist-error' };
  }
  if (!absolutePath) {
    await audit('blocked', 'non-absolute-path', null);
    return { success: false, error: 'upload_file requires an ABSOLUTE file path (relative or ~ paths cannot be resolved by the browser)' };
  }

  try {
    const verdict = denylist.classify(filePath, {
      allowManagedScreenshot: options.allowManagedScreenshot === true
    });
    if (verdict && verdict.denied) {
      automationLogger.logActionExecution(null, 'cdpUploadFile', 'complete', { success: false, tabId, blocked: true, reason: verdict.reason });
      await audit('blocked', verdict.reason || 'sensitive-path', null);
      return { success: false, error: 'upload_file blocked: the path matches a sensitive-path denylist rule (' + (verdict.reason || 'sensitive-path') + '); uploading secrets is not permitted', reason: verdict.reason };
    }
  } catch (error) {
    automationLogger.logActionExecution(null, 'cdpUploadFile', 'complete', { success: false, tabId, blocked: true, reason: 'denylist-error' });
    await audit('blocked', 'denylist-error', (error && error.name) ? error.name : 'Error');
    return { success: false, error: 'upload_file blocked: sensitive-path denylist failed while classifying the path', reason: 'denylist-error' };
  }

  let fileName = '';
  const redactPathForUploadLog = (value) => String(value).split(filePath).join(fileName || '[redacted-file-path]');
  let debuggerAttached = false;
  try {
    fileName = denylist.basenameOf(filePath);
    automationLogger.logActionExecution(null, 'cdpUploadFile', 'start', { tabId, selector, file: fileName });

    // Safari has no CDP, so DOM.setFileInputFiles does not exist. The container
    // app reads the bytes -- but ONLY inside a folder the user granted, because
    // App Sandbox forbids reading arbitrary absolute paths -- and a content
    // script sets them on the input via DataTransfer.
    //
    // This sits AFTER the denylist + audit gate above on purpose: a denied path
    // must never reach the native host. The bookmark containment check in the
    // app is a SECOND, independent constraint, not a replacement for the gate.
    //
    // globalThis.FsbPlatform is undefined on Chrome and in the chokepoint test
    // harness, so Chrome always continues to the CDP path below.
    if (globalThis.FsbPlatform && globalThis.FsbPlatform.caps && globalThis.FsbPlatform.caps.cdp === false) {
      const reader = globalThis.FsbNativeFileReader;
      if (!reader || typeof reader.readFile !== 'function') {
        automationLogger.logActionExecution(null, 'cdpUploadFile', 'complete', { success: false, tabId, blocked: true, reason: 'native-reader-unavailable' });
        await audit('blocked', 'native-reader-unavailable', null);
        return { success: false, error: 'upload_file blocked: the native file reader is unavailable', reason: 'native-reader-unavailable' };
      }

      // The gate above only saw filePath. A symlink in a granted folder can
      // name a secret under an innocent path, so the reader re-runs the same
      // rules on the path the host actually opened.
      const read = await reader.readFile(filePath, {
        screenResolvedPath: (resolvedPath) => denylist.classify(resolvedPath, {
          allowManagedScreenshot: options.allowManagedScreenshot === true
        })
      });
      if (!read || read.ok !== true) {
        const readReason = (read && read.reason) ? read.reason : 'native-read-failed';
        automationLogger.logActionExecution(null, 'cdpUploadFile', 'complete', { success: false, tabId, blocked: true, reason: readReason });
        await audit('blocked', readReason, null);
        return {
          success: false,
          error: 'upload_file blocked: ' + ((read && read.message) ? read.message : 'the file could not be read'),
          reason: readReason
        };
      }

      // Inject + send once, deliberately NOT sendMessageWithRetry: a retry after
      // a lost reply would set the file again and fire a second change event,
      // which on auto-upload inputs is a double upload. frameId 0 because that
      // is the only frame the content scripts are injected into.
      if (typeof ensureContentScriptInjected === 'function') {
        await ensureContentScriptInjected(tabId);
      }
      const applied = await chrome.tabs.sendMessage(tabId, {
        action: 'executeAction',
        tool: 'domSetFileInput',
        params: { selector, name: read.name, mime: read.mime, dataB64: read.dataB64 }
      }, { frameId: 0 });
      if (!applied || applied.success === false) {
        const appliedMsg = (applied && applied.error) ? applied.error : 'the page did not accept the file';
        automationLogger.logActionExecution(null, 'cdpUploadFile', 'complete', { success: false, tabId, error: redactPathForUploadLog(appliedMsg) });
        await audit('error', 'allow', null);
        return { success: false, error: 'upload_file failed: ' + redactPathForUploadLog(appliedMsg) };
      }

      automationLogger.logActionExecution(null, 'cdpUploadFile', 'complete', { success: true, tabId, selector, file: fileName });
      await audit('success', 'allow', null);
      // trusted:false is not cosmetic -- a site gating on event.isTrusted will
      // reject this even though input.files is genuinely populated.
      return {
        success: true,
        method: 'dom_set_file_input',
        selector,
        file: fileName,
        size: read.size,
        trusted: false,
        degraded: true,
        hadEffect: true
      };
    }

    await attachFsbDebugger(tabId, 'upload_file');
    debuggerAttached = true;

    const doc = await chrome.debugger.sendCommand({ tabId }, 'DOM.getDocument', { depth: 0 });
    const rootNodeId = doc && doc.root && doc.root.nodeId;
    if (!rootNodeId) throw new Error('could not resolve the document root');

    const q = await chrome.debugger.sendCommand({ tabId }, 'DOM.querySelector', { nodeId: rootNodeId, selector });
    let nodeId = q && q.nodeId;
    if (!nodeId) throw new Error('no element matched selector: ' + selector);

    // Ensure the node is a file input; if not, look for a descendant
    // input[type=file] (handles styled dropzones / labels that wrap a hidden one).
    let isFileInput = false;
    try {
      const desc = await chrome.debugger.sendCommand({ tabId }, 'DOM.describeNode', { nodeId });
      const node = desc && desc.node;
      if (node && node.nodeName === 'INPUT') {
        const attrs = node.attributes || [];
        for (let i = 0; i + 1 < attrs.length; i += 2) {
          if (attrs[i] === 'type' && String(attrs[i + 1]).toLowerCase() === 'file') { isFileInput = true; break; }
        }
      }
    } catch (_e) { /* describeNode best-effort */ }

    if (!isFileInput) {
      const q2 = await chrome.debugger.sendCommand({ tabId }, 'DOM.querySelector', { nodeId, selector: 'input[type="file"]' });
      if (q2 && q2.nodeId) { nodeId = q2.nodeId; isFileInput = true; }
    }
    if (!isFileInput) {
      throw new Error('selector did not resolve to an <input type="file"> (or a container holding one): ' + selector);
    }

    // Set the file by absolute path -- the browser process performs the disk
    // read and fires input/change natively.
    await chrome.debugger.sendCommand({ tabId }, 'DOM.setFileInputFiles', { nodeId, files: [filePath] });

    // The upload has succeeded. Leave the detach to the finally block (which
    // swallows detach errors) so a detach hiccup can never flip a real success
    // into a reported failure -- a false negative could trigger a retry / double
    // upload.
    automationLogger.logActionExecution(null, 'cdpUploadFile', 'complete', { success: true, tabId, selector, file: fileName });
    await audit('success', 'allow', null);
    return { success: true, method: 'cdp_set_file_input', selector, file: fileName, hadEffect: true };
  } catch (error) {
    const msg = error && error.message ? error.message : String(error);
    const redactedMsg = redactPathForUploadLog(msg);
    automationLogger.logActionExecution(null, 'cdpUploadFile', 'complete', { success: false, tabId, error: redactedMsg });
    await audit('error', 'allow', (error && error.name) ? error.name : 'Error');
    if (error && error.code === 'SCREENSHOT_DEBUGGER_BUSY') {
      return {
        success: false,
        error: error.message,
        code: error.code,
        retryable: true
      };
    }
    return { success: false, error: 'upload_file failed: ' + redactedMsg };
  } finally {
    if (debuggerAttached) {
      try { await (globalThis.FsbDebuggerSessions || chrome.debugger).detach({ tabId }); } catch (_e) { /* ignore */ }
    }
  }
}

/**
 * Direct CDP tool dispatcher for tool-executor.js CDP routing.
 *
 * Called from agent-loop.js via the cdpHandler wrapper:
 *   executeCDPToolDirect({ tool: cdpVerb, params: params }, tabId)
 *
 * Routes each _cdpVerb from tool-definitions.js to the corresponding
 * chrome.debugger CDP commands. Returns a Promise with structured result.
 *
 * Unlike the handleCDP* message-handler functions (which use sendResponse
 * callbacks), this function uses async/await with direct return values.
 *
 * @param {Object} request - { tool: string (cdpVerb), params: Object }
 * @param {number} tabId - Chrome tab ID to execute against
 * @returns {Promise<Object>} { success, method, error?, ... }
 */
async function executeCDPToolDirect(request, tabId) {
  if (!tabId) return { success: false, error: 'No tab ID available' };
  const dispatch = () => executeCDPToolDirectUnlocked(request, tabId);
  const leaseApi = globalThis.FsbCdpLease;
  if (!leaseApi || typeof leaseApi.run !== 'function') {
    return withPagePointerInput(tabId, request.tool, dispatch);
  }
  try {
    return await withPagePointerInput(tabId, request.tool, () => leaseApi.run(
      tabId, dispatch, { timeoutMs: 10000, holdMs: cdpToolLeaseHoldMs(request.params) }
    ));
  } catch (error) {
    return cdpFailureResult(error);
  }
}

// Hold and drag verbs run for as long as the caller asks; the lease watchdog
// has to outlast them.
function cdpToolLeaseHoldMs(params) {
  const p = params || {};
  const perStepMs = (Number(p.stepDelayMs) || Number(p.maxDelayMs) || 0) + 50;
  return 20000 + (Number(p.holdMs) || 0) + (Number(p.steps) || 0) * perStepMs;
}

async function executeCDPToolDirectUnlocked(request, tabId) {
  const { tool: verb, params } = request;

  if (!tabId) {
    return { success: false, error: 'No tab ID available' };
  }

  // Native input, typing and capture act on web pages only. A click in an
  // extension page, such as FSB's own Control Panel, would change settings
  // around the MCP settings tool's rules; read routes refuse these pages too.
  if (typeof chrome !== 'undefined' && chrome.tabs && typeof chrome.tabs.get === 'function') {
    const targetTab = await chrome.tabs.get(tabId).catch(() => null);
    const shown = targetTab ? [targetTab.url, targetTab.pendingUrl] : [];
    const extensionPage = shown.find((url) => typeof url === 'string' && /^(?:chrome-extension|moz-extension|safari-web-extension):\/\//i.test(url));
    if (extensionPage) {
      return {
        success: false,
        errorCode: 'restricted_active_tab',
        error: 'Extension pages cannot be automated. Change FSB settings with the settings tool.',
        currentUrl: extensionPage,
        pageType: extensionPage.startsWith('safari-web-extension:') ? 'Safari extension page' : 'Chrome extension page'
      };
    }
  }

  // MCP calls this handler directly, bypassing ai/tool-executor.js. Keep the
  // Safari route here too, inside the lease and after the extension-page guard.
  const platform = globalThis.FsbPlatform;
  const domVerb = platform?.caps?.trustedInput === false
    ? platform.CDP_DOM_FALLBACKS?.[verb]
    : null;
  if (domVerb) {
    return sendMessageWithRetry(tabId, {
      action: 'executeAction', tool: domVerb, params: params || {}
    });
  }

  // Attach only after the caller owns the per-tab lease. Internal warm
  // attachments may be released, but external debugger owners are preserved.
  async function attachDebugger() {
    if (verb !== 'cdpInsertText') await requireForegroundNativeInput(tabId);
    await attachFsbDebugger(tabId, `executeCDPToolDirect:${verb}`);
  }

  switch (verb) {

    // -----------------------------------------------------------------
    // cdpCaptureScreenshot: actual Chromium-composited page image
    // -----------------------------------------------------------------
    case 'cdpCaptureScreenshot': {
      const engine = globalThis.FsbScreenshotCapture;
      if (!engine || typeof engine.capture !== 'function') {
        return {
          success: false,
          error: 'Screenshot capture engine unavailable',
          code: 'SCREENSHOT_CAPTURE_FAILED',
          retryable: false
        };
      }
      return await engine.capture(params || {}, tabId, { skipLease: true });
    }

    // -----------------------------------------------------------------
    // cdpClickAt: mousePressed + mouseReleased at (x, y) with modifiers
    // -----------------------------------------------------------------
    case 'cdpClickAt': {
      const { x, y, shiftKey, ctrlKey, altKey } = params || {};
      // T-182-01: Validate coordinates are finite numbers
      if (!Number.isFinite(x) || !Number.isFinite(y)) {
        return { success: false, error: 'cdpClickAt: x and y must be finite numbers' };
      }
      let debuggerAttached = false;
      try {
        automationLogger.logActionExecution(null, 'cdpClickAt', 'start', { tabId, x, y });
        await attachDebugger();
        debuggerAttached = true;

        const modifiers = (altKey ? 1 : 0) | (ctrlKey ? 2 : 0) | (shiftKey ? 8 : 0);

        await chrome.debugger.sendCommand({ tabId }, 'Input.dispatchMouseEvent', {
          type: 'mousePressed', x, y, button: 'left', clickCount: 1, modifiers
        });
        await chrome.debugger.sendCommand({ tabId }, 'Input.dispatchMouseEvent', {
          type: 'mouseReleased', x, y, button: 'left', clickCount: 1, modifiers
        });

        await (globalThis.FsbDebuggerSessions || chrome.debugger).detach({ tabId });
        debuggerAttached = false;

        automationLogger.logActionExecution(null, 'cdpClickAt', 'complete', { success: true, tabId, x, y });
        return { success: true, method: 'cdp_direct', x, y };
      } catch (error) {
        automationLogger.logActionExecution(null, 'cdpClickAt', 'complete', { success: false, tabId, error: error.message });
        return cdpFailureResult(error);
      } finally {
        if (debuggerAttached) {
          try { await (globalThis.FsbDebuggerSessions || chrome.debugger).detach({ tabId }); } catch (_e) { /* ignore */ }
        }
      }
    }

    // -----------------------------------------------------------------
    // cdpClickAndHold: mousePressed, wait holdMs, mouseReleased
    // -----------------------------------------------------------------
    case 'cdpClickAndHold': {
      const { x, y } = params || {};
      const holdMs = (params && params.holdMs) || 5000;
      // T-182-01: Validate coordinates
      if (!Number.isFinite(x) || !Number.isFinite(y)) {
        return { success: false, error: 'cdpClickAndHold: x and y must be finite numbers' };
      }
      let debuggerAttached = false;
      try {
        automationLogger.logActionExecution(null, 'cdpClickAndHold', 'start', { tabId, x, y, holdMs });
        await attachDebugger();
        debuggerAttached = true;

        await chrome.debugger.sendCommand({ tabId }, 'Input.dispatchMouseEvent', {
          type: 'mousePressed', x, y, button: 'left', clickCount: 1
        });
        await new Promise(r => setTimeout(r, holdMs));
        await chrome.debugger.sendCommand({ tabId }, 'Input.dispatchMouseEvent', {
          type: 'mouseReleased', x, y, button: 'left', clickCount: 1
        });

        await (globalThis.FsbDebuggerSessions || chrome.debugger).detach({ tabId });
        debuggerAttached = false;

        automationLogger.logActionExecution(null, 'cdpClickAndHold', 'complete', { success: true, tabId, x, y, holdMs });
        return { success: true, method: 'cdp_direct', x, y, holdMs };
      } catch (error) {
        automationLogger.logActionExecution(null, 'cdpClickAndHold', 'complete', { success: false, tabId, error: error.message });
        return cdpFailureResult(error);
      } finally {
        if (debuggerAttached) {
          try { await (globalThis.FsbDebuggerSessions || chrome.debugger).detach({ tabId }); } catch (_e) { /* ignore */ }
        }
      }
    }

    // -----------------------------------------------------------------
    // cdpDrag: mousePressed at start, mouseMoved steps, mouseReleased at end
    // -----------------------------------------------------------------
    case 'cdpDrag': {
      const { startX, startY, endX, endY, shiftKey, ctrlKey, altKey } = params || {};
      const steps = (params && params.steps) || 10;
      const stepDelayMs = (params && params.stepDelayMs) || 20;
      // T-182-01: Validate coordinates
      if (!Number.isFinite(startX) || !Number.isFinite(startY) ||
          !Number.isFinite(endX) || !Number.isFinite(endY)) {
        return { success: false, error: 'cdpDrag: all coordinates must be finite numbers' };
      }
      let debuggerAttached = false;
      try {
        automationLogger.logActionExecution(null, 'cdpDrag', 'start', { tabId, startX, startY, endX, endY, steps });
        await attachDebugger();
        debuggerAttached = true;

        const modifiers = (altKey ? 1 : 0) | (ctrlKey ? 2 : 0) | (shiftKey ? 8 : 0);

        await chrome.debugger.sendCommand({ tabId }, 'Input.dispatchMouseEvent', {
          type: 'mousePressed', x: startX, y: startY, button: 'left', clickCount: 1, modifiers
        });
        for (let i = 1; i <= steps; i++) {
          const progress = i / steps;
          const currentX = startX + (endX - startX) * progress;
          const currentY = startY + (endY - startY) * progress;
          await chrome.debugger.sendCommand({ tabId }, 'Input.dispatchMouseEvent', {
            type: 'mouseMoved', x: currentX, y: currentY, button: 'left', modifiers
          });
          if (i < steps) {
            await new Promise(r => setTimeout(r, stepDelayMs));
          }
        }
        await chrome.debugger.sendCommand({ tabId }, 'Input.dispatchMouseEvent', {
          type: 'mouseReleased', x: endX, y: endY, button: 'left', clickCount: 1, modifiers
        });

        await (globalThis.FsbDebuggerSessions || chrome.debugger).detach({ tabId });
        debuggerAttached = false;

        automationLogger.logActionExecution(null, 'cdpDrag', 'complete', { success: true, tabId, startX, startY, endX, endY, steps });
        return { success: true, method: 'cdp_direct', startX, startY, endX, endY, steps };
      } catch (error) {
        automationLogger.logActionExecution(null, 'cdpDrag', 'complete', { success: false, tabId, error: error.message });
        return cdpFailureResult(error);
      } finally {
        if (debuggerAttached) {
          try { await (globalThis.FsbDebuggerSessions || chrome.debugger).detach({ tabId }); } catch (_e) { /* ignore */ }
        }
      }
    }

    // -----------------------------------------------------------------
    // cdpDragVariableSpeed: same as cdpDrag but randomized step delays
    // -----------------------------------------------------------------
    case 'cdpDragVariableSpeed': {
      const { startX, startY, endX, endY } = params || {};
      const steps = (params && params.steps) || 20;
      const minDelayMs = (params && params.minDelayMs) || 5;
      const maxDelayMs = (params && params.maxDelayMs) || 40;
      // T-182-01: Validate coordinates
      if (!Number.isFinite(startX) || !Number.isFinite(startY) ||
          !Number.isFinite(endX) || !Number.isFinite(endY)) {
        return { success: false, error: 'cdpDragVariableSpeed: all coordinates must be finite numbers' };
      }
      let debuggerAttached = false;
      try {
        automationLogger.logActionExecution(null, 'cdpDragVariableSpeed', 'start', { tabId, startX, startY, endX, endY, steps });
        await attachDebugger();
        debuggerAttached = true;

        await chrome.debugger.sendCommand({ tabId }, 'Input.dispatchMouseEvent', {
          type: 'mousePressed', x: startX, y: startY, button: 'left', clickCount: 1
        });
        for (let i = 1; i <= steps; i++) {
          const progress = i / steps;
          const currentX = startX + (endX - startX) * progress;
          const currentY = startY + (endY - startY) * progress;
          await chrome.debugger.sendCommand({ tabId }, 'Input.dispatchMouseEvent', {
            type: 'mouseMoved', x: currentX, y: currentY, button: 'left'
          });
          if (i < steps) {
            const delay = Math.floor(Math.random() * (maxDelayMs - minDelayMs + 1)) + minDelayMs;
            await new Promise(r => setTimeout(r, delay));
          }
        }
        await chrome.debugger.sendCommand({ tabId }, 'Input.dispatchMouseEvent', {
          type: 'mouseReleased', x: endX, y: endY, button: 'left', clickCount: 1
        });

        await (globalThis.FsbDebuggerSessions || chrome.debugger).detach({ tabId });
        debuggerAttached = false;

        automationLogger.logActionExecution(null, 'cdpDragVariableSpeed', 'complete', { success: true, tabId, startX, startY, endX, endY, steps });
        return { success: true, method: 'cdp_direct', startX, startY, endX, endY, steps };
      } catch (error) {
        automationLogger.logActionExecution(null, 'cdpDragVariableSpeed', 'complete', { success: false, tabId, error: error.message });
        return cdpFailureResult(error);
      } finally {
        if (debuggerAttached) {
          try { await (globalThis.FsbDebuggerSessions || chrome.debugger).detach({ tabId }); } catch (_e) { /* ignore */ }
        }
      }
    }

    // -----------------------------------------------------------------
    // cdpScrollAt: mouseWheel event at (x, y) with deltaX/deltaY
    // -----------------------------------------------------------------
    case 'cdpScrollAt': {
      const { x, y } = params || {};
      const deltaX = (params && params.deltaX) || 0;
      const deltaY = (params && typeof params.deltaY === 'number') ? params.deltaY : -120;
      // T-182-01: Validate coordinates
      if (!Number.isFinite(x) || !Number.isFinite(y)) {
        return { success: false, error: 'cdpScrollAt: x and y must be finite numbers' };
      }
      let debuggerAttached = false;
      try {
        automationLogger.logActionExecution(null, 'cdpScrollAt', 'start', { tabId, x, y, deltaX, deltaY });
        await attachDebugger();
        debuggerAttached = true;

        await chrome.debugger.sendCommand({ tabId }, 'Input.dispatchMouseEvent', {
          type: 'mouseWheel', x, y, deltaX, deltaY
        });

        await (globalThis.FsbDebuggerSessions || chrome.debugger).detach({ tabId });
        debuggerAttached = false;

        automationLogger.logActionExecution(null, 'cdpScrollAt', 'complete', { success: true, tabId, x, y, deltaX, deltaY });
        return { success: true, method: 'cdp_direct', x, y, deltaX, deltaY };
      } catch (error) {
        automationLogger.logActionExecution(null, 'cdpScrollAt', 'complete', { success: false, tabId, error: error.message });
        return cdpFailureResult(error);
      } finally {
        if (debuggerAttached) {
          try { await (globalThis.FsbDebuggerSessions || chrome.debugger).detach({ tabId }); } catch (_e) { /* ignore */ }
        }
      }
    }

    // -----------------------------------------------------------------
    // cdpInsertText: Input.insertText with optional clearFirst
    // -----------------------------------------------------------------
    case 'cdpInsertText': {
      const { text, clearFirst, selector } = params || {};
      const position = params?.position || (clearFirst ? 'replace_all' : 'caret');
      if (!text) {
        return { success: false, error: 'cdpInsertText: no text provided' };
      }
      let debuggerAttached = false;
      let textInserted = false;
      try {
        automationLogger.logActionExecution(null, 'cdpInsertText', 'start', { tabId, textLength: text.length });
        await attachDebugger();
        debuggerAttached = true;

        const inserted = await dispatchCdpTextInsertion(tabId, text, position, selector);
        if (!inserted.success) return inserted;
        textInserted = true;

        await (globalThis.FsbDebuggerSessions || chrome.debugger).detach({ tabId });
        debuggerAttached = false;

        automationLogger.logActionExecution(null, 'cdpInsertText', 'complete', { success: true, tabId, textLength: text.length });
        return { success: true, method: 'cdp_direct', text, length: text.length };
      } catch (error) {
        automationLogger.logActionExecution(null, 'cdpInsertText', 'complete', { success: false, tabId, error: error.message });
        const failure = cdpFailureResult(error);
        return textInserted || error?.mayHaveExecuted
          ? { ...failure, outcome: 'unknown', mayHaveExecuted: true, retryable: false }
          : failure;
      } finally {
        if (debuggerAttached) {
          try { await (globalThis.FsbDebuggerSessions || chrome.debugger).detach({ tabId }); } catch (_e) { /* ignore */ }
        }
      }
    }

    // -----------------------------------------------------------------
    // cdpDoubleClickAt: two rapid clicks with clickCount=2 on second
    // -----------------------------------------------------------------
    case 'cdpDoubleClickAt': {
      const { x, y } = params || {};
      // T-182-01: Validate coordinates
      if (!Number.isFinite(x) || !Number.isFinite(y)) {
        return { success: false, error: 'cdpDoubleClickAt: x and y must be finite numbers' };
      }
      let debuggerAttached = false;
      try {
        automationLogger.logActionExecution(null, 'cdpDoubleClickAt', 'start', { tabId, x, y });
        await attachDebugger();
        debuggerAttached = true;

        // First click
        await chrome.debugger.sendCommand({ tabId }, 'Input.dispatchMouseEvent', {
          type: 'mousePressed', x, y, button: 'left', clickCount: 1
        });
        await chrome.debugger.sendCommand({ tabId }, 'Input.dispatchMouseEvent', {
          type: 'mouseReleased', x, y, button: 'left', clickCount: 1
        });

        // Second click with clickCount=2
        await chrome.debugger.sendCommand({ tabId }, 'Input.dispatchMouseEvent', {
          type: 'mousePressed', x, y, button: 'left', clickCount: 2
        });
        await chrome.debugger.sendCommand({ tabId }, 'Input.dispatchMouseEvent', {
          type: 'mouseReleased', x, y, button: 'left', clickCount: 2
        });

        await (globalThis.FsbDebuggerSessions || chrome.debugger).detach({ tabId });
        debuggerAttached = false;

        automationLogger.logActionExecution(null, 'cdpDoubleClickAt', 'complete', { success: true, tabId, x, y });
        return { success: true, method: 'cdp_direct', x, y };
      } catch (error) {
        automationLogger.logActionExecution(null, 'cdpDoubleClickAt', 'complete', { success: false, tabId, error: error.message });
        return cdpFailureResult(error);
      } finally {
        if (debuggerAttached) {
          try { await (globalThis.FsbDebuggerSessions || chrome.debugger).detach({ tabId }); } catch (_e) { /* ignore */ }
        }
      }
    }

    // -----------------------------------------------------------------
    // Unknown verb
    // -----------------------------------------------------------------
    default:
      return { success: false, error: `Unknown CDP verb: ${verb}` };
  }
}

/**
 * Insert through the selected code editor's API in the page's JavaScript world.
 * @param {Object} request - The request object containing text to insert
 * @param {Object} sender - The message sender
 * @param {Function} sendResponse - Function to send response
 */
async function handleMonacoEditorInsert(request, sender, sendResponse) {
  const tabId = sender.tab?.id;
  const { text, clearFirst = true, selector } = request;

  if (!tabId || !text) {
    sendResponse({ success: false, error: !tabId ? 'No tab ID' : 'No text provided' });
    return;
  }

  try {
    const results = await chrome.scripting.executeScript({
      target: { tabId },
      world: 'MAIN',
      args: [text, clearFirst, selector || null, Date.now() + 6000],
      func: (codeText, replaceAll, css, notAfter) => {
        if (Date.now() > notAfter) return { success: false, retryable: true, mayHaveExecuted: false,
          error: 'Editor API lookup expired before any edit was sent' };
        const target = css ? document.querySelector(css) : document.activeElement;
        // Attempt 1: Monaco editor API
        if (typeof monaco !== 'undefined' && monaco.editor) {
          const editors = typeof monaco.editor.getEditors === 'function'
            ? monaco.editor.getEditors() : [];
          // A selector must identify its editor; never edit another model on the page.
          const candidates = css ? editors.filter(e => {
            const node = e.getDomNode?.();
            return node && (node === target || node.contains(target) || target?.contains(node));
          }) : editors;
          const editor = candidates.find(e => e.hasTextFocus?.()) || (candidates.length === 1 ? candidates[0] : null);
          if (editor) {
            const model = editor.getModel();
            if (model) {
              const fullRange = model.getFullModelRange();
              const editRange = replaceAll ? fullRange : {
                startLineNumber: fullRange.endLineNumber,
                startColumn: fullRange.endColumn,
                endLineNumber: fullRange.endLineNumber,
                endColumn: fullRange.endColumn
              };
              editor.executeEdits('fsb-automation', [{
                range: editRange,
                text: codeText
              }]);
              // Move cursor to end
              const lastLine = model.getLineCount();
              const lastCol = model.getLineMaxColumn(lastLine);
              editor.setPosition({ lineNumber: lastLine, column: lastCol });
              return { success: true, method: 'monaco_executeEdits' };
            }
          }
          // Fallback: try models directly
          const models = typeof monaco.editor.getModels === 'function'
            ? monaco.editor.getModels() : [];
          if (!css && editors.length === 0 && models.length === 1) {
            const model = models[0];
            const fullRange = model.getFullModelRange();
            const editRange = replaceAll ? fullRange : {
              startLineNumber: fullRange.endLineNumber,
              startColumn: fullRange.endColumn,
              endLineNumber: fullRange.endLineNumber,
              endColumn: fullRange.endColumn
            };
            model.pushEditOperations([], [{
              range: editRange,
              text: codeText
            }], () => null);
            return { success: true, method: 'monaco_pushEditOperations' };
          }
        }

        // Attempt 2: CodeMirror 6 API
        const cmElement = target?.closest('.cm-editor') || target?.querySelector('.cm-editor');
        const cmContent = cmElement?.querySelector('.cm-content');
        const view = cmContent?.cmTile?.root?.view || cmContent?.cmView?.rootView?.view ||
          cmContent?.cmView?.view || cmElement?.cmView?.view;
        if (view) {
          view.dispatch({
            changes: { from: replaceAll ? 0 : view.state.doc.length, to: view.state.doc.length, insert: codeText },
            selection: { anchor: (replaceAll ? 0 : view.state.doc.length) + codeText.length }
          });
          return { success: true, method: 'codemirror6_dispatch' };
        }

        const cm5 = target?.closest('.CodeMirror') || target?.querySelector('.CodeMirror');
        if (cm5?.CodeMirror) {
          const editor = cm5.CodeMirror;
          const doc = editor.getDoc();
          const end = { line: doc.lastLine(), ch: doc.getLine(doc.lastLine()).length };
          doc.replaceRange(codeText, replaceAll ? { line: doc.firstLine(), ch: 0 } : end, end, '+input');
          editor.setCursor(editor.posFromIndex(editor.getValue().length));
          return { success: true, method: 'codemirror5_replaceRange' };
        }

        const aceElement = target?.closest('.ace_editor') || target?.querySelector('.ace_editor');
        const aceEditor = aceElement?.env?.editor;
        if (aceEditor) {
          if (replaceAll) aceEditor.setValue(codeText, -1);
          else {
            const session = aceEditor.session;
            const row = session.getLength() - 1;
            session.insert({ row, column: session.getLine(row).length }, codeText);
          }
          aceEditor.navigateFileEnd();
          return { success: true, method: 'ace_session_insert' };
        }

        return { success: false, error: 'No editor API found on page' };
      }
    });

    const result = results?.[0]?.result;
    if (result?.success) {
      sendResponse(result);
    } else {
      sendResponse({ success: false, error: result?.error || 'Editor API injection returned no result' });
    }
  } catch (error) {
    sendResponse({ success: false, error: error.message });
  }
}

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

// Global keyboard emulator instance
let keyboardEmulator = null;

// Screenshot capture calls this only while holding the per-tab CDP lease. It
// may release FSB's own warm keyboard attachment, but never detaches DevTools
// or another extension's debugger owner.
globalThis.FsbReleaseOwnedDebuggerForTab = async function(tabId) {
  if (keyboardEmulator && keyboardEmulator.isAttachedTo(tabId)) {
    await keyboardEmulator.detachDebugger(tabId);
  }
};

/**
 * Initialize keyboard emulator if not already initialized
 */
function initializeKeyboardEmulator() {
  if (!keyboardEmulator) {
    keyboardEmulator = new KeyboardEmulator();
  }
  return keyboardEmulator;
}

// Reconcile the KeyboardEmulator when Chrome initiates a debugger detach on its
// attached tab (navigation, canceled_by_user banner dismissal, target crash/close).
// Without this, a Chrome-side detach would leave the emulator's
// debuggerAttached/attachedTabId/attachPromise stale and poison the next attach.
// Mirrors the network-capture.js onDetach style; registered once at boot beside the
// onRemoved/onSuspend cleanup. Guarded + non-throwing so a reconcile failure never
// disrupts other onDetach concerns.
if (chrome.debugger && chrome.debugger.onDetach && typeof chrome.debugger.onDetach.addListener === 'function') {
  chrome.debugger.onDetach.addListener((source) => {
    try {
      if (keyboardEmulator && source && typeof keyboardEmulator.handleExternalDetach === 'function') {
        keyboardEmulator.handleExternalDetach(source.tabId);
      }
    } catch (err) {
      console.warn('[FSB KeyboardEmulator] onDetach reconcile failed (non-blocking):', err && err.message);
    }
  });
}

/**
 * Handle keyboard emulator actions from content scripts
 * @param {Object} request - The keyboard action request
 * @param {Object} sender - The message sender
 * @param {Function} sendResponse - Response callback
 */
async function handleKeyboardDebuggerAction(request, sender, sendResponse) {
  const emulator = initializeKeyboardEmulator();
  let tabId;
  let cdpLease = null;
  let keyboardStarted = false;

  try {
    const { method, key, keys, text, specialKey, modifiers = {}, delay = 50 } = request;
    tabId = sender.tab.id;

    await requireForegroundNativeInput(tabId);
    if (method === 'checkForeground') {
      sendResponse({ success: true });
      return;
    }

    if (globalThis.FsbCdpLease && typeof globalThis.FsbCdpLease.acquire === 'function') {
      cdpLease = await globalThis.FsbCdpLease.acquire(tabId, {
        timeoutMs: 10000,
        holdMs: keyboardActionLeaseHoldMs(method, text, keys, delay)
      });
    }

    automationLogger.logActionExecution(null, `keyboard_${method}`, 'start', { tabId, key, specialKey });

    let result;
    keyboardStarted = true;

    switch (method) {
      case 'pressKey':
        if (!key) {
          throw new Error('Key parameter is required for pressKey');
        }
        result = await emulator.pressKey(tabId, key, modifiers, request.commands);
        break;

      case 'pressKeySequence':
        if (!keys || !Array.isArray(keys)) {
          throw new Error('Keys array is required for pressKeySequence');
        }
        result = await emulator.pressKeySequence(tabId, keys, modifiers, delay);
        break;

      case 'typeText':
        if (!text || typeof text !== 'string') {
          throw new Error('Text parameter is required for typeText');
        }
        result = await emulator.typeText(tabId, text, delay);
        break;

      case 'sendSpecialKey':
        if (!specialKey || typeof specialKey !== 'string') {
          throw new Error('SpecialKey parameter is required for sendSpecialKey');
        }
        result = await emulator.sendSpecialKey(tabId, specialKey);
        break;

      default:
        throw new Error(`Unknown keyboard emulator method: ${method}`);
    }

    // Release the keyboard operation; controlled tabs keep their debugger session.
    await emulator.detachDebugger(tabId);

    automationLogger.logActionExecution(null, `keyboard_${method}`, 'complete', { tabId, success: result.success });

    sendResponse({
      success: result.success,
      result: result,
      method: method,
      tabId: tabId,
      code: result && result.code ? result.code : undefined,
      retryable: Boolean(result && result.retryable),
      error: result?.error,
      mayHaveExecuted: result?.mayHaveExecuted
    });

  } catch (error) {
    // Release the keyboard operation even on error.
    if (tabId && keyboardStarted) {
      try {
        await emulator.detachDebugger(tabId);
      } catch (detachErr) {
        // Ignore detach errors during cleanup
      }
    }
    automationLogger.logActionExecution(null, `keyboard_${request.method}`, 'complete', { success: false, error: error.message });
    sendResponse({
      success: false,
      error: error.message || 'Keyboard emulator action failed',
      method: request.method,
      code: error && error.code ? error.code : undefined,
      retryable: Boolean(error && error.retryable)
    });
  } finally {
    if (cdpLease) cdpLease.release();
  }
}

// Typing holds the debugger for every key. Budget each one generously (the
// inter-key delay, the key down/up gap, and two CDP round trips) so a long
// string is never handed to the next CDP caller part-way through.
function keyboardActionLeaseHoldMs(method, text, keys, delay) {
  let presses = 1;
  if (method === 'typeText' && typeof text === 'string') presses = text.length;
  if (method === 'pressKeySequence' && Array.isArray(keys)) presses = keys.length;
  const perPressMs = (Number.isFinite(delay) ? Math.max(0, delay) : 50) + 100;
  return 20000 + presses * perPressMs;
}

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

// Handle action (icon) clicks - open global side panel
chrome.action.onClicked.addListener(async (tab) => {
  armMcpBridge('action.onClicked');
  // MCP-only: the toolbar opens (or focuses) the Control Panel instead. Chrome
  // fires this event only once fsbApplySidePanelAvailability() has turned off
  // the panel's own open-on-click.
  if (globalThis.FsbPlatform?.caps?.builtInAI === false) {
    return globalThis.FsbPlatform.openControlPanel(tab);
  }
  automationLogger.logInit('sidepanel', 'opening', { windowId: tab.windowId });

  // QT-93i-01 (redo: force-open with welcome state WITHOUT consuming the
  // user-gesture token). The prior attempt (779bbae2 reverted in b7cb5283)
  // awaited chrome.sidePanel.setOptions BEFORE chrome.sidePanel.open, which
  // consumed the gesture and forced open() to reject -> popup-fallback.
  //
  // Fix: create BOTH Promises synchronously (inside the gesture window),
  // then await later. open() is gesture-critical; setOptions() is not, so
  // we await open() first and surface its failure into the popup fallback,
  // then await setOptions() and log only. Per CONTEXT D-02: never block
  // manual open. Defensive typeof guards for Chrome <114 graceful path.
  var setOptionsPromise = null;
  var openPromise = null;

  try {
    if (tab && typeof tab.id === 'number'
        && typeof chrome.sidePanel !== 'undefined'
        && typeof chrome.sidePanel.setOptions === 'function') {
      setOptionsPromise = chrome.sidePanel.setOptions({
        tabId: tab.id,
        enabled: true,
        path: 'ui/sidepanel.html'
      });
    }
  } catch (setErrSync) {
    console.warn('[FSB] QT-93i-01 force-open setOptions threw sync', {
      tabId: tab && tab.id,
      error: setErrSync && setErrSync.message
    });
  }

  try {
    if (typeof chrome.sidePanel !== 'undefined'
        && typeof chrome.sidePanel.open === 'function') {
      openPromise = chrome.sidePanel.open({ windowId: tab.windowId });
    }
  } catch (openErrSync) {
    console.warn('[FSB] QT-93i-01 sidePanel.open threw sync', {
      windowId: tab && tab.windowId,
      error: openErrSync && openErrSync.message
    });
  }

  // Await OPEN first -- gesture-critical. Fail mode is the existing popup
  // fallback. Note: open() was already CREATED synchronously above, so
  // the gesture window is closed by Chrome's open() call site BEFORE any
  // await touches it.
  try {
    if (openPromise) {
      await openPromise;
      automationLogger.logInit('sidepanel', 'ready', { windowId: tab.windowId });
    } else {
      throw new Error('chrome.sidePanel.open unavailable');
    }
  } catch (error) {
    automationLogger.logInit('sidepanel', 'failed', {
      error: error && error.message,
      fallback: 'popup'
    });
    // Fallback to popup window if side panel fails
    chrome.windows.create({
      url: chrome.runtime.getURL('ui/popup.html'),
      type: 'popup',
      width: 400,
      height: 600
    });
  }

  // Await setOptions LAST -- non-gesture-critical, log only.
  try {
    if (setOptionsPromise) await setOptionsPromise;
  } catch (setErr) {
    console.warn('[FSB] QT-93i-01 force-open setOptions failed', {
      tabId: tab && tab.id,
      error: setErr && setErr.message
    });
  }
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
      reasons: ['WORKERS', 'BLOBS'],
      justification: 'Hosts the Lattice provider bus and creates local poster image blobs from saved recording frames.'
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

// The side panel exists only while the built-in autopilot does
// (FsbPlatform.caps.builtInAI). Chrome keeps each install's "open the panel
// on icon click" setting across updates, and while it is on the toolbar click
// never reaches chrome.action.onClicked. So it is set on every worker start:
// with the panel off, the click opens the Control Panel instead.
async function fsbApplySidePanelAvailability() {
  const panelOn = globalThis.FsbPlatform?.caps?.builtInAI !== false;
  try {
    await chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: panelOn });
    automationLogger.debug('Side panel behavior configured', { autoOpen: panelOn });
  } catch (error) {
    automationLogger.debug('Side panel API not available', { chromeVersion: 'below 114' });
  }
  try {
    await chrome.sidePanel.setOptions({ enabled: panelOn });
  } catch (_error) { /* no side panel API, or no panel page to enable */ }
}
fsbApplySidePanelAvailability();

async function seedUsageTelemetryIdentity() {
  await globalThis.FsbEnterpriseMode.ready;
  if (globalThis.FsbEnterpriseMode.current?.values.fsbTelemetryOptOut !== false) return;
  try {
    await globalThis.fsbInstallIdentity.getOrCreateInstallUuid();
  } catch (error) {
    console.error('[FSB Telemetry] Install UUID seed failed:', error.message);
  }
}

// Set up side panel behavior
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

  // Set default UI mode if not set
  const { uiMode } = await chrome.storage.local.get(['uiMode']);
  if (!uiMode && globalThis.FsbPlatform?.caps?.builtInAI !== false) {
    await chrome.storage.local.set({ uiMode: 'sidepanel' });
    automationLogger.debug('Default UI mode set to sidepanel', {});
  }

  // Configure whether the side panel opens on action click
  await fsbApplySidePanelAvailability();

  if (details && details.reason === 'update') {
    await clearRetiredBackgroundAgentData();
    await clearRetiredDashboardData();
  }
  await clearRetiredSignInKeys();
  await clearRetiredSiteMapData();
  await applyVoiceInputDefaultOff();
  await clearRetiredCaptchaSettings();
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
  // Restore sessions from storage so stop button works after service worker restart
  await restoreSessionsFromStorage();

  // Connect to local MCP bridge (auto-reconnects if server not running yet)
  armMcpBridge('runtime.onStartup');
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

  // PERF: Update cached DOM settings in active sessions when changed
  if (namespace === 'local') {
    const domKeys = ['domOptimization', 'maxDOMElements', 'prioritizeViewport'];
    const hasDomChange = domKeys.some(key => key in changes);
    if (hasDomChange) {
      for (const [, session] of activeSessions) {
        if (session.domSettings) {
          if ('domOptimization' in changes) session.domSettings.domOptimization = changes.domOptimization.newValue;
          if ('maxDOMElements' in changes) session.domSettings.maxDOMElements = changes.maxDOMElements.newValue;
          if ('prioritizeViewport' in changes) session.domSettings.prioritizeViewport = changes.prioritizeViewport.newValue;
        }
      }
    }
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
