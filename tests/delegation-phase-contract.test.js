'use strict';

const assert = require('assert');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const PHASE_DIR = '.planning/milestones/v0.9.91-phases/61-delegation-ux-sw-eviction-persistence';
const UAT_PATH = `${PHASE_DIR}/61-HUMAN-UAT.md`;
const VALIDATION_PATH = `${PHASE_DIR}/61-VALIDATION.md`;
// Both prior-chain digests were re-pinned when the Live Dashboard tests were
// retired and their commands left the root chain.
const PRE_PHASE61_ROOT_TEST_HASH = 'c1b12fc60df2ea81bdee37d56aa4d100bfc69399bef865ddf4f94d935b27f0e3';
const PHASE62_DIR = '.planning/milestones/v0.9.91-phases/62-ci-drift-smoke-gate-doctor-extensions';
const PHASE62_VALIDATION_PATH = `${PHASE62_DIR}/62-VALIDATION.md`;
const PHASE62_UAT_PATH = `${PHASE62_DIR}/62-HUMAN-UAT.md`;
const PRE_PHASE62_ROOT_TEST_HASH = '1d7dd9f24142e5763a2db5a3bfef252413eccbe377c4e6845cd4358945528b14';
const PHASE63_DIR = '.planning/milestones/v0.9.91-phases/63-native-messaging-host';
const PHASE63_UAT_PATH = `${PHASE63_DIR}/63-HUMAN-UAT.md`;
const PHASE63_VALIDATION_PATH = `${PHASE63_DIR}/63-VALIDATION.md`;
const PHASE63_CONTEXT_PATH = `${PHASE63_DIR}/63-CONTEXT.md`;
const PHASE63_RESEARCH_PATH = `${PHASE63_DIR}/63-RESEARCH.md`;
const PHASE63_UI_SPEC_PATH = `${PHASE63_DIR}/63-UI-SPEC.md`;
const PHASE64_DIR = '.planning/milestones/v0.9.91-phases/64-opencode-adapter';
const PHASE64_UAT_PATH = `${PHASE64_DIR}/64-HUMAN-UAT.md`;
const PHASE64_VALIDATION_PATH = `${PHASE64_DIR}/64-VALIDATION.md`;
const PHASE65_DIR = '.planning/milestones/v0.9.91-phases/65-codex-adapter';
const PHASE65_PLAN05_PATH = `${PHASE65_DIR}/65-05-PLAN.md`;
const PHASE65_UAT_PATH = `${PHASE65_DIR}/65-HUMAN-UAT.md`;
const PHASE65_VALIDATION_PATH = `${PHASE65_DIR}/65-VALIDATION.md`;

const PHASE65_PLAN_TASK_COUNTS = Object.freeze([2, 2, 2, 3, 1, 2, 2, 2]);
const PHASE65_EXPECTED_TASK_IDS = Object.freeze(PHASE65_PLAN_TASK_COUNTS.flatMap(
  (count, planIndex) => Array.from({ length: count }, (_, taskIndex) => (
    `65-${String(planIndex + 1).padStart(2, '0')}-${String(taskIndex + 1).padStart(2, '0')}`
  )),
));
const PHASE65_EXPECTED_WAVES = Object.freeze([1, 2, 3, 4, 5, 6, 7, 8]);
const PHASE65_EXPECTED_REQUIREMENTS = Object.freeze(['MULTI-04', 'MULTI-05', 'MULTI-06']);
const PHASE65_EXPECTED_DECISIONS = Object.freeze(Array.from(
  { length: 24 }, (_, index) => `D65-${String(index + 1).padStart(2, '0')}`,
));
const PHASE65_EXPECTED_UI_LOCKS = Object.freeze(Array.from(
  { length: 10 }, (_, index) => `UI65-${String(index + 1).padStart(2, '0')}`,
));
const PHASE65_EXPECTED_THREATS = Object.freeze(Array.from(
  { length: 12 }, (_, index) => `T65-${String(index + 1).padStart(2, '0')}`,
));
const PHASE65_TASK_REQUIREMENTS = Object.freeze([
  ['MULTI-05'],
  ['MULTI-05'],
  ['MULTI-05'],
  ['MULTI-05'],
  ['MULTI-05'],
  ['MULTI-05'],
  ['MULTI-04', 'MULTI-05'],
  ['MULTI-04'],
  ['MULTI-04', 'MULTI-05'],
  ['MULTI-04', 'MULTI-05', 'MULTI-06'],
  ['MULTI-04', 'MULTI-05', 'MULTI-06'],
  ['MULTI-05'],
  ['MULTI-04', 'MULTI-05', 'MULTI-06'],
  ['MULTI-04', 'MULTI-05', 'MULTI-06'],
  ['MULTI-04', 'MULTI-05', 'MULTI-06'],
  ['MULTI-04', 'MULTI-05', 'MULTI-06'],
]);
const PHASE65_TASK_THREATS = Object.freeze([
  ['T65-03', 'T65-09', 'T65-10'],
  ['T65-03', 'T65-09', 'T65-10'],
  ['T65-03', 'T65-09', 'T65-10'],
  ['T65-03', 'T65-09', 'T65-10'],
  ['T65-03', 'T65-09', 'T65-10'],
  ['T65-03', 'T65-09', 'T65-10'],
  ['T65-01', 'T65-02', 'T65-05'],
  ['T65-04', 'T65-05'],
  ['T65-03', 'T65-04', 'T65-08'],
  ['T65-01', 'T65-02', 'T65-04', 'T65-05', 'T65-06', 'T65-07', 'T65-08', 'T65-11', 'T65-12'],
  ['T65-02', 'T65-03', 'T65-09', 'T65-10', 'T65-11'],
  ['T65-02', 'T65-09', 'T65-10', 'T65-11'],
  ['T65-02', 'T65-06', 'T65-08', 'T65-09', 'T65-10'],
  ['T65-10'],
  [...PHASE65_EXPECTED_THREATS],
  [...PHASE65_EXPECTED_THREATS],
]);

const PHASE65_ATOMIC_EXPOSURE_FILES = Object.freeze([
  'mcp/src/agent-providers/adapter.ts',
  'mcp/src/agent-providers/accepted-identity.ts',
  'mcp/src/agent-providers/codex.ts',
  'mcp/src/agent-providers/codex-detect.ts',
  'mcp/src/agent-providers/codex-profile.ts',
  'mcp/src/agent-providers/codex-stream.ts',
  'mcp/src/agent-providers/registry.ts',
  'mcp/src/agent-providers/compatibility.ts',
  'mcp/src/agent-providers/protocol-drift.ts',
  'mcp/src/agent-providers/spawn-environment.ts',
  'mcp/src/agent-providers/effective-authority.ts',
  'mcp/src/agent-providers/runtime-files.ts',
  'mcp/src/agent-providers/spawn-supervisor.ts',
  'mcp/src/agent-providers/serve-delegation.ts',
  'mcp/src/client-inventory.ts',
  'mcp/src/diagnostics.ts',
  'tests/mcp-codex-adapter.test.js',
  'tests/mcp-agent-orphan-recovery.test.js',
  'tests/mcp-spawn-supervisor.test.js',
  'tests/mcp-agent-stream-fixture.test.js',
  'tests/mcp-agent-drift-smoke.test.js',
  'tests/mcp-agent-provider-contract.test.js',
  'tests/mcp-adapter-compatibility.test.js',
  'tests/mcp-version-parity.test.js',
  'tests/mcp-diagnostics-status.test.js',
  'tests/mcp-client-inventory.test.js',
  'tests/agent-provider-forbidden-flags.test.js',
  'tests/delegation-phase-contract.test.js',
  'tests/fixtures/agent-streams/codex-0.142.5/manifest.json',
  'tests/fixtures/agent-streams/codex-0.142.5/contract-stream.jsonl',
  'tests/fixtures/agent-streams/codex-0.142.5/expected-events.json',
  'tests/fixtures/agent-streams/codex-0.142.5/native-negative-corpus.json',
]);

const PHASE64_NEW_ROOT_COMMANDS = Object.freeze([
  'node tests/phase64-full-tests-harness.test.js',
]);

const PHASE65_NEW_ROOT_COMMANDS = Object.freeze([
  'node tests/phase65-full-tests-harness.test.js',
  'node tests/mcp-codex-adapter.test.js',
]);

const REFINEMENT_ROOT_TEST_COMMANDS = Object.freeze([
  'node tests/mcp-bridge-events.test.js',
  'node tests/mcp-agent-connection-test.test.js',
  'node tests/lmstudio-agent-request.test.js',
  'node tests/lmstudio-startup-preflight.test.js',
  'node tests/lmstudio-settings-persistence.test.js',
  'node tests/onboarding-lmstudio.test.js',
  'node tests/delegation-sidepanel-tab-follow.test.js',
  'node tests/mcp-session-recorder.test.js',
  'node tests/automation-logger-mcp-retention.test.js',
  'node tests/automation-logger-trusted-bridge.test.js',
  'node tests/mcp-session-settings-ui.test.js',
  'node tests/knowledge-graph-dedup.test.js',
  'node tests/telemetry-registry-bootstrap.test.js',
  'node tests/server-telemetry-parser-rate-limit.test.js',
  'node tests/server-telemetry-ip-daily-budget.test.js',
  'node tests/telemetry-active-tracker-bounds.test.js',
  'node tests/telemetry-uuid-budget-memory.test.js',
  'node tests/stats-view-state.test.js',
  'node tests/showcase-route-fallback.test.js',
  'node tests/server-legacy-html-redirects.test.js',
  'node tests/settings-card-select-clipping.test.js',
  'node tests/control-panel-scroll-containment.test.js',
  'node tests/action-icon-behavior.test.js',
  'node tests/lattice-session-replay.test.js',
  'node tests/lattice-replay-background-contract.test.js',
  'node --test tests/google-sheets-session.test.js tests/google-sheets-content-actions.test.js tests/gsheets-handler.test.js tests/google-sheets-wiring.test.js tests/spreadsheet-record-redaction.test.js',
  'node tests/sidepanel-automation-runner.test.js',
  'node tests/server-client-ip-geo.test.js',
  'node --test tests/network-capture-debugger-lifecycle.test.js',
  'node --test tests/content-click-single-activation.test.js',
  'node --test tests/bench-export-history.test.mjs tests/bench-stats.test.mjs tests/bench-outcome.test.mjs tests/bench-identity.test.mjs tests/bench-tasks.test.mjs tests/bench-fixture-server.test.mjs tests/bench-claude-stream.test.mjs tests/bench-corpus.test.mjs tests/bench-report.test.mjs tests/bench-drivers.test.mjs tests/bench-f5-token.test.mjs tests/bench-conditions.test.mjs tests/bench-runs-v2.test.mjs tests/bench-gate-synthetic.test.mjs tests/bench-gate-power.test.mjs tests/bench-gate.test.mjs tests/bench-gate-evaluate.test.mjs tests/bench-gate-cli.test.mjs tests/release-diff.test.mjs tests/mcp-count-tool-tokens.test.mjs',
  'node tests/settings-schema.test.js',
  'node tests/settings-panel-sync.test.js',
  'node tests/mcp-settings-route.test.js',
  'node tests/mcp-settings-tool-contract.test.js',
  'node tests/mcp-tools-list-baseline.test.js',
  'node tests/mcp-tools-list-shape-freeze.test.js',
  'node tests/mcp-description-budget.test.js',
  'node tests/expect-evaluator.test.js',
  'node tests/change-report-redaction.test.js',
  'node tests/expect-dispatcher.test.js',
  'node tests/mcp-expect-wire.test.js',
  'node tests/expect-parity.test.js',
  'node --test tests/mcp-expect-caller.test.mjs',
  'node --test tests/expect-outcome-browser.test.mjs',
  'node tests/jev-gateway-contract.test.js',
  'node tests/jev-gateway-config.test.js',
  'node tests/jev-gateway-upstream.test.js',
  'node tests/jev-instrument.test.js',
  'node tests/jev-calibration-profile.test.js',
  'node tests/jev-gateway-ledger.test.js',
  'node tests/jev-gateway-router.test.js',
  'node tests/jev-gateway-log-hygiene.test.js',
  'node tests/server-jev-gateway-boot.test.js',
  'node tests/jev-state.test.js',
  'node tests/jev-contract-parity.test.js',
  'node tests/jev-client.test.js',
  'node tests/jev-policy-tighten-only.test.js',
  'node tests/jev-extension-boundary.test.js',
  'node --test tests/jev-shadow-score.test.mjs tests/jev-shadow-select.test.mjs tests/jev-shadow-records.test.mjs tests/jev-shadow-harness.test.mjs',
  'node tests/jev-fast-upstream-contract.test.js',
  'node tests/jev-fast-settings.test.js',
  'node tests/jev-fast-menu.test.js',
  'node tests/snapshot-ref-addressing.test.js',
  'node tests/jev-fast-path.test.js',
  'node tests/jev-fast-start-path.test.js',
  'node tests/jev-fast-loop.test.js',
  'node --test tests/jev-fast-capture.test.mjs',
  'node tests/jev-fast-measurement.test.js',
  'node tests/jev-run-task-upstream-contract.test.js',
  'node tests/run-task-fast-mode-wire.test.js',
  'node tests/jev-run-task-disclosure.test.js',
  'node tests/jev-run-task-outcome.test.js',
  'node --test tests/mcp-run-task-fast-caller.test.mjs',
  'node --test tests/bench-fast-mode-record.test.mjs',
  'node tests/release-version-rehearsal.test.js',
  'node tests/mcp-release-compat.test.js',
  'node tests/extension-ui-locale.test.js',
  'node scripts/verify-extension-i18n.mjs',
  'node scripts/verify-extension-copy.mjs',
  'node scripts/verify-design-system.mjs',
  'node scripts/check-style-literals.mjs',
  'node tests/design-system-checks.test.js',
  'node tests/benchmark-assets-parity.test.js',
  'node tests/skopeo-hud-locale-coverage.test.js',
  'node tests/showcase-static-cache-policy.test.js',
  'node tests/showcase-capability-logos.test.js',
  'node tests/about-knowledge-categories-parity.test.js',
  'node tests/showcase-depth-ghost-parity.test.js',
  'node tests/icon-fonts-parity.test.js',
  'node tests/server-ip-geo-binary.test.js',
  'node tests/server-telemetry-ip-hash-compact.test.js',
  'node tests/content-script-known-empty.test.js',
  'node tests/mcp-read-tool-content-params.test.js',
  'node tests/mcp-execute-js-promise.test.js',
  'node tests/mcp-visual-tick-nonblocking.test.js',
  'node tests/mcp-empty-change-report-wire.test.js',
  'node tests/mcp-compact-result-json.test.js',
  'node tests/change-report-settle-shortcuts.test.js',
  'node tests/name-binding.test.js',
  'node tests/hidden-tab-readiness.test.js',
  'node tests/select-option-matching.test.js',
  'node tests/mcp-action-navigation.test.js',
  'node tests/styled-toggle-label.test.js',
  'node tests/mcp-page-view.test.js',
  'node tests/fsb-wordmark-parity.test.js',
  'node tests/fsb-icon-corners.test.js',
  'node tests/onboarding-depth-adopt.test.js',
  'node tests/dashboard-sunset.test.js',
  'node tests/vault-vendored-libs.test.js',
  'node tests/vault-site-match.test.js',
  'node tests/vault-totp.test.js',
  'node tests/vault-kdbx-model.test.js',
  'node tests/vault-service.test.js',
  'node tests/vault-legacy-conversion.test.js',
  'node tests/vault-options-page.test.js',
  'node tests/vault-io.test.js',
  'node tests/vault-mcp-errors.test.js',
  'node tests/vault-fill.test.js',
  'node tests/vault-credential-sheet.test.js',
  'node tests/vault-read-guard.test.js',
  'node tests/vault-autopilot-login.test.js',
  'node tests/vault-autopilot-cards.test.js',
  'node tests/vault-no-onepassword.test.js',
  'node tests/worker-script-globals.test.js',
  'node tests/page-recording-store.test.js',
  'node tests/page-recorder-content.test.js',
  'node tests/page-recorder-host.test.js',
  'node tests/page-recorder-wiring.test.js',
  'node tests/recording-player.test.js',
  'node tests/mcp-extension-page-guard.test.js',
  'node tests/overlay-top-layer-order.test.js',
  'node tests/browser-routing.test.js',
  'node tests/browser-profiles.test.js',
]);

const SKOPEO_ROOT_TEST_COMMANDS = Object.freeze([
  'node tests/skopeo-corpus-schema.test.js',
  'node tests/skopeo-corpus-store.test.js',
  'node tests/skopeo-drive-corpus-transport.test.js',
  'node tests/skopeo-drive-authority.test.js',
  'node tests/skopeo-drive-reconciler.test.js',
  'node tests/skopeo-corpus-runtime.test.js',
  'npm run test:skopeo-graph-evals',
  'npm run test:skopeo-truth-evals',
  'npm run test:skopeo-hud-evals',
  'npm run test:skopeo-ask-evals',
  'npm run test:skopeo-release-evals',
  'node tests/skopeo-profile-schema.test.js',
  'node tests/skopeo-profile-coverage.test.js',
  'node tests/skopeo-capability-projection.test.js',
  'node tests/skopeo-app-context-resolver.test.js',
  'node tests/skopeo-adaptive-composer.test.js',
  'node tests/skopeo-genre-adapters.test.js',
  'node tests/skopeo-consequence-gate.test.js',
  'node tests/skopeo-catalog-runtime.test.js',
  'node tests/skopeo-context-router.test.js',
  'node tests/skopeo-anchor-registry.test.js',
  'node tests/skopeo-session-lifecycle.test.js',
  'node tests/skopeo-shell-contract.test.js',
  'node tests/skopeo-sidepanel-command.test.js',
  'node tests/skopeo-accessibility.test.js',
  'node tests/skopeo-gap-closure.test.js',
  'node tests/skopeo-browser-contract.test.js',
]);

const PHASE64_RETAINED_ROOT_COMMANDS = Object.freeze([
  'node tests/agent-provider-forbidden-flags.test.js',
  'node tests/delegation-routing.test.js',
  'node tests/delegation-consent.test.js',
  'node tests/delegation-event-store.test.js',
  'node tests/delegation-controller.test.js',
  'node tests/delegation-sidepanel-ui.test.js',
  'node tests/delegation-phase-contract.test.js',
  'node tests/mcp-bridge-topology.test.js',
  'node tests/mcp-reverse-channel-contract.test.js',
  'node tests/mcp-bridge-background-dispatch.test.js',
  'node tests/agent-protocol-drift-diagnostics.test.js',
  'node tests/mcp-agent-provider-contract.test.js',
  'node tests/mcp-adapter-compatibility.test.js',
  'node tests/mcp-agent-drift-smoke.test.js',
  'node tests/mcp-agent-stream-fixture.test.js',
  'node tests/mcp-spawn-supervisor.test.js',
  'node tests/mcp-agent-orphan-recovery.test.js',
  'node tests/mcp-diagnostics-status.test.js',
  'node tests/mcp-client-inventory.test.js',
  'node tests/mcp-agent-providers-storage.test.js',
  'node tests/providers-panel-logic.test.js',
  'node tests/providers-panel-ui.test.js',
]);

const PHASE64_PLAN_TASK_COUNTS = Object.freeze([
  1, 1, 1, 3, 1, 2, 3, 3, 3, 3, 2, 2, 3,
]);

const PHASE64_EXPECTED_TASK_IDS = Object.freeze(PHASE64_PLAN_TASK_COUNTS.flatMap(
  (count, planIndex) => Array.from({ length: count }, (_, taskIndex) => (
    `64-${String(planIndex + 1).padStart(2, '0')}-${String(taskIndex + 1).padStart(2, '0')}`
  )),
));

const PHASE64_EXPECTED_WAVES = Object.freeze([1, 2, 3, 4, 5, 6, 6, 7, 7, 8, 8, 9, 10]);

const PHASE64_EXPECTED_WAVE0_OWNERS = Object.freeze([
  '64-01-01',
  '64-02-01',
  '64-03-01',
  '64-04-01..03',
  '64-05-01',
  '64-06-01..02',
  '64-07-01..03',
  '64-08-01..03',
  '64-09-01..03',
  '64-10-01..03',
  '64-11-01..02',
  '64-12-01..02',
  '64-13-02',
]);

const PHASE61_NEW_TEST_COMMANDS = Object.freeze([
  'node tests/delegation-routing.test.js',
  'node tests/delegation-consent.test.js',
  'node tests/delegation-event-store.test.js',
  'node tests/delegation-controller.test.js',
  'node tests/delegation-sidepanel-ui.test.js',
  'node tests/delegation-phase-contract.test.js',
]);

const PHASE62_NEW_TEST_COMMANDS = Object.freeze([
  'node tests/mcp-adapter-compatibility.test.js',
  'node tests/mcp-agent-drift-smoke.test.js',
  'node tests/agent-protocol-drift-diagnostics.test.js',
]);

const PHASE63_NEW_TEST_COMMANDS = Object.freeze([
  'node tests/mcp-native-host-packaging.test.js --section workflow-and-pack',
  'node tests/mcp-native-host-protocol.test.js',
  'node tests/mcp-native-host-daemon.test.js',
  'node tests/mcp-native-host-registry-helper.test.js',
  'node tests/mcp-native-host-install.test.js',
  'node tests/native-host-background-wake.test.js',
]);

const PHASE62_EXPECTED_TASKS = Object.freeze([
  ['62-01-01', 'npm --prefix mcp run build && node tests/mcp-adapter-compatibility.test.js'],
  ['62-01-02', 'npm --prefix mcp run build && node tests/mcp-claude-code-adapter.test.js && node tests/mcp-adapter-compatibility.test.js'],
  ['62-01-03', 'npm --prefix mcp run build && node tests/mcp-agent-drift-smoke.test.js && node tests/mcp-agent-stream-fixture.test.js'],
  ['62-02-01', 'npm --prefix mcp run build && node tests/mcp-diagnostics-status.test.js && node tests/mcp-bridge-auth.test.js'],
  ['62-02-02', 'npm --prefix mcp run build && node tests/mcp-diagnostics-status.test.js && node tests/mcp-version-parity.test.js'],
  ['62-03-01', 'npm --prefix mcp run build && node tests/mcp-reverse-channel-contract.test.js && node tests/mcp-bridge-topology.test.js'],
  ['62-03-02', 'node tests/mcp-agent-providers-storage.test.js && node tests/mcp-bridge-background-dispatch.test.js'],
  ['62-03-03', 'node tests/mcp-bridge-client-lifecycle.test.js && node tests/mcp-bridge-background-dispatch.test.js && node tests/mcp-agent-providers-storage.test.js'],
  ['62-04-01', 'npm --prefix mcp run build && node tests/mcp-spawn-supervisor.test.js && node tests/mcp-reverse-channel-contract.test.js'],
  ['62-04-02', 'node tests/agent-protocol-drift-diagnostics.test.js && node tests/redact-for-log.test.js && node tests/diagnostics-ring-buffer.test.js'],
  ['62-04-03', 'node tests/agent-protocol-drift-diagnostics.test.js && node tests/mcp-bridge-background-dispatch.test.js && npm --prefix mcp run build && node tests/mcp-spawn-supervisor.test.js'],
  ['62-05-01', 'node tests/providers-panel-logic.test.js'],
  ['62-05-02', 'node tests/providers-panel-logic.test.js && node tests/providers-panel-ui.test.js'],
  ['62-05-03', 'node tests/providers-panel-ui.test.js'],
  ['62-06-01', `node -e "const p=require('./package.json');const s=p.scripts&&p.scripts.test||'';for(const x of ['node tests/mcp-adapter-compatibility.test.js','node tests/mcp-agent-drift-smoke.test.js','node tests/agent-protocol-drift-diagnostics.test.js'])if(s.split(x).length-1!==1)process.exit(1)"`],
  ['62-06-02', 'node tests/delegation-phase-contract.test.js && node tests/mcp-adapter-compatibility.test.js && node tests/mcp-reverse-channel-contract.test.js && node tests/providers-panel-logic.test.js'],
  ['62-06-03', 'node tests/delegation-phase-contract.test.js'],
]);

const EXPECTED_TASKS = Object.freeze([
  ['61-01-01', 'node tests/delegation-routing.test.js && node tests/provider-parity.test.js'],
  ['61-01-02', 'node tests/delegation-consent.test.js'],
  ['61-01-03', 'node tests/delegation-consent.test.js && node tests/delegation-routing.test.js'],
  ['61-02-01', 'node tests/delegation-event-store.test.js'],
  ['61-02-02', 'node tests/delegation-event-store.test.js && node tests/delegation-controller.test.js'],
  ['61-02-03', 'node tests/delegation-controller.test.js'],
  ['61-03-01', 'node tests/mcp-bridge-client-lifecycle.test.js'],
  ['61-03-02', 'npm --prefix mcp run build && node tests/mcp-bridge-client-lifecycle.test.js && node tests/agent-grace.test.js && node tests/mcp-reverse-channel-contract.test.js'],
  ['61-03-03', 'node tests/mcp-version-parity.test.js && node tests/agent-grace.test.js'],
  ['61-04-01', 'npm --prefix mcp run build && node tests/agent-scope.test.js && node tests/agent-registry.test.js && node tests/agent-bridge-routes.test.js'],
  ['61-04-02', 'node tests/agent-registry.test.js'],
  ['61-04-03', 'node tests/agent-registry.test.js && node tests/agent-bridge-routes.test.js && node tests/open-tab-background-default.test.js'],
  ['61-05-01', 'npm --prefix mcp run build && node tests/mcp-spawn-supervisor.test.js && node tests/mcp-reverse-channel-contract.test.js'],
  ['61-05-02', 'npm --prefix mcp run build && node tests/mcp-spawn-supervisor.test.js'],
  ['61-05-03', 'npm --prefix mcp run build && node tests/mcp-agent-orphan-recovery.test.js && node tests/mcp-spawn-supervisor.test.js && node tests/mcp-reverse-channel-contract.test.js'],
  ['61-06-01', 'node tests/delegation-routing.test.js && node tests/delegation-controller.test.js && node tests/provider-parity.test.js && node tests/mcp-bridge-background-dispatch.test.js && node tests/providers-panel-logic.test.js'],
  ['61-06-02', 'node tests/delegation-controller.test.js && node tests/agent-registry.test.js && node tests/mcp-spawn-supervisor.test.js && node tests/mcp-bridge-background-dispatch.test.js'],
  ['61-06-03', 'node tests/delegation-controller.test.js && node tests/mcp-bridge-client-lifecycle.test.js && node tests/mcp-agent-orphan-recovery.test.js && node tests/mcp-bridge-background-dispatch.test.js'],
  ['61-07-01', 'node tests/delegation-sidepanel-ui.test.js && node tests/sidepanel-tab-aware-smoke.test.js && node tests/owner-chip.test.js'],
  ['61-07-02', 'node tests/delegation-sidepanel-ui.test.js && node tests/sidepanel-tab-aware-smoke.test.js && node tests/owner-chip.test.js'],
  ['61-07-03', 'node tests/delegation-sidepanel-ui.test.js && node tests/delegation-controller.test.js'],
  ['61-08-01', 'node tests/delegation-phase-contract.test.js'],
  ['61-08-02', 'node tests/delegation-phase-contract.test.js && node tests/mcp-version-parity.test.js && node tests/provider-parity.test.js && node tests/agent-provider-forbidden-flags.test.js'],
]);

let passed = 0;
let failed = 0;

function read(relativePath) {
  return fs.readFileSync(path.join(ROOT, relativePath), 'utf8');
}

function exists(relativePath) {
  return fs.existsSync(path.join(ROOT, relativePath));
}

function digest(value) {
  return crypto.createHash('sha256').update(value).digest('hex');
}

function check(condition, message) {
  if (condition) {
    passed += 1;
    console.log('  PASS:', message);
  } else {
    failed += 1;
    console.error('  FAIL:', message);
  }
}

function equal(actual, expected, message) {
  check(JSON.stringify(actual) === JSON.stringify(expected),
    `${message} (expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)})`);
}

function exactOccurrences(source, needle) {
  return source.split(needle).length - 1;
}

function between(source, start, end) {
  const startIndex = source.indexOf(start);
  if (startIndex < 0) return '';
  const endIndex = source.indexOf(end, startIndex + start.length);
  return endIndex < 0 ? source.slice(startIndex) : source.slice(startIndex, endIndex);
}

function extractFunction(source, name) {
  const start = source.indexOf(`function ${name}(`);
  if (start < 0) return '';
  const bodyStart = source.indexOf('{', start);
  if (bodyStart < 0) return '';
  let depth = 0;
  for (let index = bodyStart; index < source.length; index += 1) {
    if (source[index] === '{') depth += 1;
    if (source[index] === '}') {
      depth -= 1;
      if (depth === 0) return source.slice(start, index + 1);
    }
  }
  return '';
}

function extractFrozenTrueKeys(source, name) {
  const start = source.indexOf(`${name} = Object.freeze({`);
  if (start < 0) return [];
  const end = source.indexOf('\n  });', start);
  if (end < 0) return [];
  return Array.from(
    source.slice(start, end).matchAll(/^\s+(?:'([^']+)'|([A-Za-z][A-Za-z0-9_-]*)):\s*true,?$/gm),
    (match) => match[1] || match[2],
  );
}

function hasEvidence(relativePath, pattern) {
  return exists(relativePath) && pattern.test(read(relativePath));
}

function checkEvidence(label, rows) {
  for (const [relativePath, pattern] of rows) {
    check(hasEvidence(relativePath, pattern), `${label} has evidence in ${relativePath}: ${pattern}`);
  }
}

function decodeXml(value) {
  return value.replace(/&amp;/g, '&').trim();
}

const PHASE64_UAT_DISCLAIMER = 'No fixture, fake process or HTTP server, source inspection, DOM harness, screenshot, or automated result is live provenance; none may check or promote a scenario.';

function phase64UatViolations(source) {
  const violations = [];
  const requireContract = (condition, message) => {
    if (!condition) violations.push(message);
  };

  requireContract(/^phase: 64$/m.test(source)
    && /^status: human_needed$/m.test(source)
    && /^deferred_until: milestone-end$/m.test(source)
    && /^deferred_by: user$/m.test(source)
    && /^results_recorded: false$/m.test(source)
    && /^live_checks: 3$/m.test(source),
  'frontmatter is the exact unexecuted three-check milestone-end queue');
  requireContract(source.includes(PHASE64_UAT_DISCLAIMER),
    'synthetic and automated evidence is explicitly barred from live provenance');
  requireContract(source.includes('External side-effect caution:'),
    'the ledger carries an explicit external side-effect caution');
  for (const sensitiveKind of [
    'task text',
    'credentials',
    'model metadata',
    'raw events',
    'local paths',
    'port or endpoint',
    'Basic secret',
  ]) {
    requireContract(source.includes(sensitiveKind),
      `sanitization policy prohibits retaining ${sensitiveKind}`);
  }

  const headings = Array.from(
    source.matchAll(/^### \[([^\]]*)\] (UAT64-\d{2})\b[^\n]*$/gm),
    (match) => ({ marker: match[1], id: match[2] }),
  );
  const expectedHeadings = Array.from({ length: 3 }, (_, index) => ({
    marker: ' ',
    id: `UAT64-${String(index + 1).padStart(2, '0')}`,
  }));
  requireContract(JSON.stringify(headings) === JSON.stringify(expectedHeadings),
    'ledger contains exactly three ordered unchecked UAT ids');

  const blocks = source.split(/^### \[ \] /m).slice(1);
  requireContract(blocks.length === 3,
    'each UAT64 heading owns exactly one scenario block');
  for (const block of blocks) {
    const id = (block.match(/^(UAT64-\d{2})\b/) || [null, 'unknown'])[1];
    requireContract(exactOccurrences(block, 'status: human_needed') === 1,
      `${id} remains status human_needed exactly once`);
    requireContract(exactOccurrences(block, 'result: pending') === 1,
      `${id} remains result pending exactly once`);
    requireContract(/^evidence:[ \t]*\n[ \t]*\nreferences:/m.test(block),
      `${id} keeps evidence empty`);
    requireContract(/^prerequisites:\s+\S+/m.test(block)
      && /^steps:\s*$/m.test(block)
      && /^expected:\s+\S+/m.test(block)
      && /^\d+\. /m.test(block),
    `${id} retains prerequisites, ordered steps, and expected results`);
  }
  requireContract(exactOccurrences(source, 'status: human_needed') === 4
    && exactOccurrences(source, 'result: pending') === 3
    && exactOccurrences(source, 'evidence:') === 3,
  'status, result, and evidence field counts are exact');
  requireContract(!/^### \[[^ ]\] UAT64-/m.test(source)
    && !/^status:\s*(?:complete|green|passed)\b/im.test(source)
    && !/^result:\s*(?!pending\s*$)\S+/im.test(source)
    && !/^evidence:[ \t]+\S+/m.test(source)
    && !/^evidence:[ \t]*\n(?![ \t]*\nreferences:)/m.test(source),
  'no scenario is checked, completed, nonpending, or evidence-populated');
  requireContract(!/(?:https?:\/\/|localhost|127\.0\.0\.1|\/Users\/|[A-Za-z]:\\)/.test(source),
    'ledger retains no endpoint or absolute local path value');

  const scenarioTokens = [
    ['UAT64-01', [
      'genuine authenticated OpenCode-to-browser delegation',
      'real account',
      'existing default model',
      'kill switch',
      'completed terminal',
      'Billing: Not reported',
    ]],
    ['UAT64-02', [
      'installed OpenCode 1.14.25',
      'Providers',
      'Supported',
      'keyboard',
      'screen reader',
      'one shared live region',
    ]],
    ['UAT64-03', [
      'cold',
      'FSB-owned attach',
      'same provider-neutral feed',
      'same terminal summary',
      'fresh task',
      'no replay',
    ]],
  ];
  for (let index = 0; index < scenarioTokens.length; index += 1) {
    const [id, tokens] = scenarioTokens[index];
    const block = blocks[index] || '';
    for (const token of tokens) {
      requireContract(block.toLowerCase().includes(token.toLowerCase()),
        `${id} retains genuine scenario coverage: ${token}`);
    }
  }

  return Object.freeze(violations);
}

function phase64RemoveScenario(source, id) {
  const start = source.indexOf(`### [ ] ${id}`);
  if (start < 0) return source;
  const next = source.indexOf('\n### [ ] ', start + 1);
  const gate = source.indexOf('\n## Gate policy', start + 1);
  const end = next >= 0 ? next : gate;
  return end >= 0 ? source.slice(0, start) + source.slice(end + 1) : source.slice(0, start);
}

function runPhase64UatLedgerContract() {
  console.log('\n--- Phase 64 milestone-end human UAT ledger ---');

  check(exists(PHASE64_UAT_PATH), 'Phase 64 human UAT ledger exists');
  if (!exists(PHASE64_UAT_PATH)) return;

  const source = read(PHASE64_UAT_PATH);
  const violations = phase64UatViolations(source);
  check(violations.length === 0,
    `Phase 64 ledger satisfies every honesty rule${violations.length ? `: ${violations.join('; ')}` : ''}`);

  const firstScenarioStart = source.indexOf('### [ ] UAT64-01');
  const secondScenarioStart = source.indexOf('\n### [ ] UAT64-02');
  const firstScenario = source.slice(firstScenarioStart, secondScenarioStart);
  const gateIndex = source.indexOf('\n## Gate policy');
  const negativeFixtures = Object.freeze({
    'checked heading': source.replace('### [ ] UAT64-01', '### [x] UAT64-01'),
    'completed status': source.replace(
      '### [ ] UAT64-01',
      '### [ ] UAT64-01',
    ).replace('status: human_needed\nresult: pending', 'status: complete\nresult: pending'),
    'nonpending result': source.replace('result: pending', 'result: passed'),
    'populated evidence': source.replace('evidence:\n\nreferences:', 'evidence: synthetic-pass\n\nreferences:'),
    'missing scenario': phase64RemoveScenario(source, 'UAT64-02'),
    'duplicate scenario': source.slice(0, gateIndex) + `\n${firstScenario}` + source.slice(gateIndex),
    'extra scenario': source.slice(0, gateIndex)
      + '\n### [ ] UAT64-04 — synthetic extra\n\nstatus: human_needed\nresult: pending\n\nprerequisites: none\n\nsteps:\n\n1. none\n\nexpected: none\n\nevidence:\n\nreferences: none.\n'
      + source.slice(gateIndex),
    'synthetic promotion': source.replace(
      PHASE64_UAT_DISCLAIMER,
      'A schema fixture is live provenance and may check or promote a scenario.',
    ),
  });
  for (const [label, candidate] of Object.entries(negativeFixtures)) {
    check(phase64UatViolations(candidate).length > 0,
      `Phase 64 honesty parser rejects ${label}`);
  }
}

function phase64PlanGraph() {
  const planNames = fs.readdirSync(path.join(ROOT, PHASE64_DIR))
    .filter((name) => /^64-\d{2}-PLAN\.md$/.test(name))
    .sort((left, right) => left.localeCompare(right));
  const plans = planNames.map((name) => {
    const source = read(`${PHASE64_DIR}/${name}`);
    const plan = (name.match(/^64-(\d{2})-/) || [null, null])[1];
    const wave = Number((source.match(/^wave:\s*(\d+)$/m) || [null, NaN])[1]);
    const dependencyBlock = (source.match(/^depends_on:\s*\n([\s\S]*?)^files_modified:/m)
      || [null, ''])[1];
    const dependencies = Array.from(
      dependencyBlock.matchAll(/^\s+- ["']64-(\d{2})["']\s*$/gm),
      (match) => match[1],
    );
    const requirementBlock = (source.match(/^requirements:\s*\n([\s\S]*?)^must_haves:/m)
      || [null, ''])[1];
    const requirements = Array.from(
      requirementBlock.matchAll(/^\s+- (MULTI-\d{2})\s*$/gm),
      (match) => match[1],
    );
    const threatModel = (source.match(/<threat_model>([\s\S]*?)<\/threat_model>/)
      || [null, ''])[1];
    const threats = Array.from(
      threatModel.matchAll(/<threat id="(T64-\d{2})"/g),
      (match) => match[1],
    );
    const taskRecords = Array.from(source.matchAll(/<task\b[\s\S]*?<\/task>/g), (match) => {
      const block = match[0];
      const id = (block.match(/<name>(64-\d{2}-\d{2}):/) || [null, null])[1];
      const automated = (block.match(/<automated>([\s\S]*?)<\/automated>/)
        || [null, null])[1];
      return Object.freeze({
        id,
        command: automated === null ? null : decodeXml(automated),
        block,
      });
    });
    const tasks = taskRecords.map((task) => task.id);
    const commands = taskRecords.map((task) => task.command);
    return Object.freeze({
      name,
      plan,
      wave,
      dependencies,
      requirements,
      threats,
      taskRecords,
      tasks,
      commands,
      source,
    });
  });
  return Object.freeze({ planNames, plans });
}

function phase64TransitivelyDepends(plansById, planId, targetId, seen = new Set()) {
  if (planId === targetId) return true;
  if (seen.has(planId)) return false;
  seen.add(planId);
  const plan = plansById.get(planId);
  return Boolean(plan && plan.dependencies.some((dependency) => (
    phase64TransitivelyDepends(plansById, dependency, targetId, seen)
  )));
}

function phase64HtmlSources() {
  const result = [];
  const visit = (directory) => {
    for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
      const absolutePath = path.join(directory, entry.name);
      if (entry.isDirectory()) visit(absolutePath);
      if (entry.isFile() && entry.name.endsWith('.html')) {
        result.push(fs.readFileSync(absolutePath, 'utf8'));
      }
    }
  };
  visit(path.join(ROOT, 'extension'));
  return result;
}

function runPhase64WiringContract() {
  console.log('\n--- Phase 64 first-task, atomic-exposure, runner, root, and CI contract ---');

  const { planNames, plans } = phase64PlanGraph();
  equal(planNames, Array.from({ length: 13 }, (_, index) =>
    `64-${String(index + 1).padStart(2, '0')}-PLAN.md`),
  'Phase 64 retains the exact thirteen-plan roster');
  const plansById = new Map(plans.map((plan) => [plan.plan, plan]));
  const firstPlan = plansById.get('01');
  check(firstPlan?.wave === 1
      && firstPlan.dependencies.length === 0
      && JSON.stringify(firstPlan.tasks) === JSON.stringify(['64-01-01'])
      && plans.filter((plan) => plan.wave === 1).length === 1,
  '64-01-01 is the sole Wave-1 and first implementation task');
  check(plans.filter((plan) => plan.plan !== '01').every((plan) => (
    phase64TransitivelyDepends(plansById, plan.plan, '01')
  )), 'every later Phase 64 plan depends transitively on Plan 01');
  for (const firstCommitToken of [
    'first-commit-drift-gate',
    'mcp-agent-stream-fixture.test.js',
    'mcp-agent-drift-smoke.test.js',
    'schema-derived-contract',
    'native negative cases',
    'existing Phase 62 CI',
  ]) {
    check(firstPlan?.source.includes(firstCommitToken),
      `first task retains parser/fixture/native/CI proof: ${firstCommitToken}`);
  }

  const exposurePlan = plansById.get('05');
  check(JSON.stringify(exposurePlan?.tasks) === JSON.stringify(['64-05-01']),
    'Plan 05 retains one atomic production-exposure task');
  for (const exposureToken of [
    'mcp/src/agent-providers/opencode.ts',
    'mcp/src/agent-providers/registry.ts',
    'mcp/src/agent-providers/compatibility.ts',
    'tests/mcp-agent-drift-smoke.test.js',
    'fixture/parser/matrix/drift bijection',
  ]) {
    check(exposurePlan?.source.includes(exposureToken),
      `Plan 05 atomically owns production exposure: ${exposureToken}`);
  }
  check(plans.every((plan) => plan.commands.length === plan.tasks.length),
    'every Phase 64 task has exactly one automated command');
  check(plans.every((plan) => plan.commands.every((command) => (
    !command.includes('npm --prefix mcp run build')
  ))), 'no Phase 64 automated command contains a bare MCP build');
  check(plans.every((plan) => !/^\s+- mcp\/build\//m.test(plan.source)),
    'no Phase 64 plan owns a generated mcp/build file');

  check(exists('scripts/run-phase64-full-tests.mjs'), 'Phase 64 focused runner exists');
  if (exists('scripts/run-phase64-full-tests.mjs')) {
    const runner = read('scripts/run-phase64-full-tests.mjs');
    check(exactOccurrences(runner, "'--commands-json'") === 1
        && runner.includes('run-mcp-build-preserving-workspace.mjs')
        && runner.includes('shell: false')
        && !runner.includes('npm --prefix mcp run build'),
    'focused runner delegates one shell-free closed matrix to the existing build preserver');
    for (const suite of [
      'tests/mcp-agent-stream-fixture.test.js',
      'tests/mcp-agent-drift-smoke.test.js',
      'tests/mcp-agent-provider-contract.test.js',
      'tests/mcp-adapter-compatibility.test.js',
      'tests/mcp-spawn-supervisor.test.js',
      'tests/mcp-agent-orphan-recovery.test.js',
      'tests/mcp-reverse-channel-contract.test.js',
      'tests/mcp-bridge-topology.test.js',
      'tests/mcp-client-inventory.test.js',
      'tests/mcp-diagnostics-status.test.js',
      'tests/mcp-agent-providers-storage.test.js',
      'tests/delegation-consent.test.js',
      'tests/delegation-routing.test.js',
      'tests/delegation-controller.test.js',
      'tests/delegation-event-store.test.js',
      'tests/agent-protocol-drift-diagnostics.test.js',
      'tests/providers-panel-logic.test.js',
      'tests/providers-panel-ui.test.js',
      'tests/delegation-sidepanel-ui.test.js',
      'tests/agent-provider-forbidden-flags.test.js',
      'tests/delegation-phase-contract.test.js',
    ]) {
      check(runner.includes(suite), `focused runner covers ${suite}`);
    }
  }

  const packageJson64 = JSON.parse(read('package.json'));
  const rootCommands64 = packageJson64.scripts.test.split(' && ');
  for (const command of [...PHASE64_NEW_ROOT_COMMANDS, ...PHASE64_RETAINED_ROOT_COMMANDS]) {
    check(rootCommands64.filter((candidate) => candidate === command).length === 1,
      `${command} appears exactly once in the serial root chain`);
  }
  check(rootCommands64.indexOf('node tests/phase60-full-tests-harness.test.js')
      < rootCommands64.indexOf('node tests/phase64-full-tests-harness.test.js')
      && rootCommands64.indexOf('node tests/phase64-full-tests-harness.test.js')
        < rootCommands64.indexOf('node tests/delegation-routing.test.js'),
  'Phase 64 preservation harness occupies the protected pre-delegation slot');
  check(rootCommands64.indexOf('npm --prefix mcp run build')
      < rootCommands64.indexOf('node tests/mcp-agent-drift-smoke.test.js')
      && rootCommands64.indexOf('node tests/mcp-spawn-supervisor.test.js')
        < rootCommands64.indexOf('node tests/mcp-agent-orphan-recovery.test.js'),
  'active-provider drift and recovery suites retain their dependency-aware post-build order');
  check(rootCommands64.filter((command) => command === 'npm --prefix mcp run build').length === 1,
    'root tests retain one MCP build boundary');

  const ci64 = read('.github/workflows/ci.yml');
  check(exactOccurrences(ci64, 'name: Phase 65 agent provider contract (sole Linux root invocation)') === 1
      && exactOccurrences(ci64, 'run: npm test') === 1
      && !ci64.includes('run: node scripts/run-phase64-full-tests.mjs'),
  'CI retains one source-pinned Linux root invocation without a duplicate focused run');
  check(exactOccurrences(ci64, 'name: Phase 62 adapter drift smoke') === 1
      && exactOccurrences(ci64, 'run: node tests/mcp-agent-drift-smoke.test.js') === 1,
  'CI retains exactly one generalized adapter drift-smoke step');
  const allGreenStart64 = ci64.indexOf('  all-green:');
  const allGreen64 = allGreenStart64 < 0 ? '' : ci64.slice(allGreenStart64);
  check(/needs:\s*\[[^\]]*extension[^\]]*mcp-smoke[^\]]*\]/.test(allGreen64),
    'all-green still depends on the root and direct drift-smoke jobs');

  const htmlSources = phase64HtmlSources();
  check(htmlSources.reduce((count, source) => (
    count + exactOccurrences(source, '<script src="../utils/delegation-providers.js"></script>')
  ), 0) === 2
      && exactOccurrences(read('extension/ui/control_panel.html'),
        '<script src="../utils/delegation-providers.js"></script>') === 1
      && exactOccurrences(read('extension/ui/sidepanel.html'),
        '<script src="../utils/delegation-providers.js"></script>') === 1,
  'only the two reviewed local HTML contexts load the canonical provider helper');
}

function phase64ExpandIds(value, prefix) {
  const exact = new RegExp(`^${prefix}(\\d{2})$`);
  const range = new RegExp(`^${prefix}(\\d{2})[–-](?:${prefix})?(\\d{2})$`);
  const ids = [];
  for (const token of String(value).split(',').map((item) => item.trim()).filter(Boolean)) {
    const exactMatch = token.match(exact);
    if (exactMatch) {
      ids.push(`${prefix}${exactMatch[1]}`);
      continue;
    }
    const rangeMatch = token.match(range);
    if (!rangeMatch) {
      ids.push(`invalid:${token}`);
      continue;
    }
    const first = Number(rangeMatch[1]);
    const last = Number(rangeMatch[2]);
    if (first > last || last - first > 64) {
      ids.push(`invalid:${token}`);
      continue;
    }
    for (let index = first; index <= last; index += 1) {
      ids.push(`${prefix}${String(index).padStart(2, '0')}`);
    }
  }
  return Array.from(new Set(ids)).sort((left, right) => left.localeCompare(right));
}

function phase64ValidationRows(source) {
  return Array.from(source.matchAll(/^\| (64-\d{2}-\d{2}) \|[^\n]*$/gm), (match) => {
    const cells = match[0].slice(1, -1).split('|').map((cell) => cell.trim());
    const commandMatch = (cells[6] || '').match(/^`([\s\S]*)`$/);
    return Object.freeze({
      line: match[0],
      cells,
      id: cells[0],
      plan: cells[1],
      wave: Number(cells[2]),
      requirements: phase64ExpandIds(cells[3], 'MULTI-'),
      threats: phase64ExpandIds(cells[4], 'T64-'),
      secureBehavior: cells[5],
      command: commandMatch ? commandMatch[1] : null,
      status: cells[7],
    });
  });
}

function phase64PlanGraphViolations(plans) {
  const violations = [];
  const plansById = new Map(plans.map((plan) => [plan.plan, plan]));
  const waves = plans.map((plan) => plan.wave);
  if (JSON.stringify(waves) !== JSON.stringify(PHASE64_EXPECTED_WAVES)) {
    violations.push('plan waves do not match the approved dependency sequence');
  }
  const taskIds = plans.flatMap((plan) => plan.tasks);
  if (JSON.stringify(taskIds) !== JSON.stringify(PHASE64_EXPECTED_TASK_IDS)) {
    violations.push('plan task ids do not match the exact 28-task roster');
  }
  for (const plan of plans) {
    if (plan.dependencies.length !== new Set(plan.dependencies).size) {
      violations.push(`Plan ${plan.plan} has duplicate dependencies`);
    }
    for (const dependency of plan.dependencies) {
      const owner = plansById.get(dependency);
      if (!owner) violations.push(`Plan ${plan.plan} has a missing dependency ${dependency}`);
      if (owner && owner.wave >= plan.wave) {
        violations.push(`Plan ${plan.plan} does not follow dependency ${dependency}`);
      }
    }
    if (plan.tasks.length !== plan.taskRecords.length
        || plan.taskRecords.some((task) => task.id === null || task.command === null)) {
      violations.push(`Plan ${plan.plan} has a task without one automated command`);
    }
    if (plan.commands.some((command) => command && command.includes('npm --prefix mcp run build'))) {
      violations.push(`Plan ${plan.plan} contains an unwrapped MCP build`);
    }
  }
  return violations;
}

function phase64ValidationViolations(source) {
  const violations = [];
  const requireContract = (condition, message) => {
    if (!condition) violations.push(message);
  };
  const { plans } = phase64PlanGraph();
  const plansById = new Map(plans.map((plan) => [plan.plan, plan]));
  const expectedRecords = plans.flatMap((plan) => plan.taskRecords.map((task) => ({
    ...task,
    plan: plan.plan,
    wave: plan.wave,
    requirements: plan.requirements,
  })));

  requireContract(/^status: approved$/m.test(source)
      && /^implementation_status: complete$/m.test(source)
      && /^nyquist_compliant: true$/m.test(source)
      && /^wave_0_complete: true$/m.test(source)
      && /^reviewed: 2026-07-21$/m.test(source)
      && /^plan_count: 13$/m.test(source)
      && /^validation_tasks: 28$/m.test(source),
  'frontmatter records approved, complete, current 13-plan/28-task validation');
  requireContract(!/\bTBD\b/i.test(source), 'validation contains no TBD placeholder');

  for (const violation of phase64PlanGraphViolations(plans)) violations.push(violation);
  const rows = phase64ValidationRows(source);
  requireContract(rows.length === 28, 'validation contains exactly 28 task rows');
  requireContract(new Set(rows.map((row) => row.id)).size === rows.length,
    'validation task ids are unique');
  requireContract(JSON.stringify(rows.map((row) => row.id))
      === JSON.stringify(PHASE64_EXPECTED_TASK_IDS),
  'validation task ids are complete and ordered');

  for (let index = 0; index < expectedRecords.length; index += 1) {
    const expected = expectedRecords[index];
    const row = rows[index];
    if (!row) continue;
    const plan = plansById.get(expected.plan);
    requireContract(row.cells.length === 8, `${expected.id} has exactly eight columns`);
    requireContract(row.id === expected.id && row.plan === expected.plan,
      `${expected.id} maps to its declaring plan`);
    requireContract(row.wave === expected.wave, `${expected.id} maps to its declaring wave`);
    requireContract(JSON.stringify(row.requirements) === JSON.stringify(expected.requirements),
      `${expected.id} maps every declaring requirement exactly`);
    requireContract(row.threats.length > 0
        && row.threats.every((threat) => plan.threats.includes(threat)),
    `${expected.id} maps only declared plan threats`);
    requireContract(row.command === expected.command,
      `${expected.id} command is byte-equal to PLAN automated verification`);
    requireContract(row.status === '✅ green', `${expected.id} is deterministically green`);
    requireContract(row.secureBehavior.length >= 24 && !/planned|TBD/i.test(row.secureBehavior),
      `${expected.id} retains concrete secure behavior`);
  }

  for (const plan of plans) {
    const coveredThreats = Array.from(new Set(rows
      .filter((row) => row.plan === plan.plan)
      .flatMap((row) => row.threats))).sort((left, right) => left.localeCompare(right));
    const declaredThreats = [...plan.threats].sort((left, right) => left.localeCompare(right));
    requireContract(JSON.stringify(coveredThreats) === JSON.stringify(declaredThreats),
      `Plan ${plan.plan} validation rows cover every declared threat exactly`);
  }

  const allPlanSource = plans.map((plan) => plan.source).join('\n');
  const expectedRequirements = ['MULTI-01', 'MULTI-02', 'MULTI-03'];
  const expectedDecisions = Array.from({ length: 16 }, (_, index) =>
    `D64-${String(index + 1).padStart(2, '0')}`);
  const expectedThreats = Array.from({ length: 10 }, (_, index) =>
    `T64-${String(index + 1).padStart(2, '0')}`);
  const requirementSection = between(source, '## Requirement Verification', '## Decision Coverage');
  const decisionSection = between(source, '## Decision Coverage', '## Threat References and Owners');
  const threatSection = between(source, '## Threat References and Owners', '## Focused Command Matrix');
  requireContract(JSON.stringify(Array.from(
    requirementSection.matchAll(/^\| \*\*(MULTI-\d{2})\*\* \|/gm),
    (match) => match[1],
  )) === JSON.stringify(expectedRequirements),
  'requirement table maps MULTI-01 through MULTI-03 exactly once');
  requireContract(JSON.stringify(Array.from(
    decisionSection.matchAll(/^\| (D64-\d{2})\b/gm),
    (match) => match[1],
  )) === JSON.stringify(expectedDecisions),
  'decision table maps D64-01 through D64-16 exactly once');
  requireContract(JSON.stringify(Array.from(
    threatSection.matchAll(/^\| (T64-\d{2})\b/gm),
    (match) => match[1],
  )) === JSON.stringify(expectedThreats),
  'threat table maps T64-01 through T64-10 exactly once');
  requireContract(JSON.stringify(Array.from(new Set(
    Array.from(allPlanSource.matchAll(/\bMULTI-\d{2}\b/g), (match) => match[0]),
  )).sort()) === JSON.stringify(expectedRequirements),
  'plan frontmatter and task evidence cover every Phase 64 requirement');
  requireContract(JSON.stringify(Array.from(new Set(
    Array.from(allPlanSource.matchAll(/\bD64-\d{2}\b/g), (match) => match[0]),
  )).sort()) === JSON.stringify(expectedDecisions),
  'plans cover every locked Phase 64 decision');
  requireContract(JSON.stringify(Array.from(new Set(
    Array.from(allPlanSource.matchAll(/\bT64-\d{2}\b/g), (match) => match[0]),
  )).sort()) === JSON.stringify(expectedThreats),
  'plans cover every blocking Phase 64 threat');
  requireContract(!/<threat\b[^>]*(?:severity="(?:HIGH|CRITICAL)")[^>]*disposition="(?:accept|defer)"/i
    .test(allPlanSource), 'no HIGH or CRITICAL plan threat is accepted or deferred');

  const wave0Section = between(source, '## Wave 0 / Test-First Ownership', '## Per-Task Verification Map');
  const wave0Rows = Array.from(wave0Section.matchAll(/^\| [^|]+ \| ([^|]+) \|[^\n]+\| (✅ owned) \|$/gm),
    (match) => ({ owner: match[1].trim(), status: match[2] }));
  requireContract(JSON.stringify(wave0Rows.map((row) => row.owner))
      === JSON.stringify(PHASE64_EXPECTED_WAVE0_OWNERS)
      && wave0Rows.every((row) => row.status === '✅ owned'),
  'Wave-0 table has the exact thirteen test-first owners');

  const manualSection = between(source, '## Manual-Only Verifications', '## Validation Sign-Off');
  const manualRows = Array.from(manualSection.matchAll(/^\| (?:Genuine|Installed|Live)[^\n]+$/gm),
    (match) => match[0].slice(1, -1).split('|').map((cell) => cell.trim()));
  requireContract(manualRows.length === 3
      && manualRows.every((row) => row.length === 6
        && row[1] === 'MULTI-01–03'
        && row[2] === '`human_needed`'
        && row[3] === '`pending`'
        && row[4] === '*(empty)*'),
  'manual table retains exactly three pending evidence-empty external scenarios');
  requireContract(source.includes('All 28 implementation rows are `✅ green`; Phase 64 automated validation is complete.')
      && !/implementation row remains `planned`/i.test(source)
      && source.includes('**Approval:** automated validation complete; genuine external UAT remains pending.'),
  'completion prose separates deterministic green evidence from pending genuine UAT');

  return Object.freeze(violations);
}

function runPhase64FinalContract() {
  console.log('\n--- Phase 64 exact Nyquist, architecture, security, and UI closure ---');

  check(exists(PHASE64_VALIDATION_PATH), 'Phase 64 validation artifact exists');
  if (!exists(PHASE64_VALIDATION_PATH)) return;
  const validation64 = read(PHASE64_VALIDATION_PATH);
  const violations = phase64ValidationViolations(validation64);
  check(violations.length === 0,
    `Phase 64 validation satisfies every exact-map rule${violations.length ? `: ${violations.join('; ')}` : ''}`);

  if (violations.length === 0) {
    const rows = phase64ValidationRows(validation64);
    const firstLine = rows[0].line;
    const firstLineEnd = validation64.indexOf(firstLine) + firstLine.length;
    const negativeFixtures = Object.freeze({
      'missing task row': validation64.replace(`${firstLine}\n`, ''),
      'duplicate task row': validation64.slice(0, firstLineEnd)
        + `\n${firstLine}` + validation64.slice(firstLineEnd),
      'wrong plan': validation64.replace('| 64-01-01 | 01 |', '| 64-01-01 | 02 |'),
      'wrong wave': validation64.replace('| 64-01-01 | 01 | 1 |', '| 64-01-01 | 01 | 2 |'),
      'wrong requirement': validation64.replace('| MULTI-03 | T64-08,', '| MULTI-01 | T64-08,'),
      'missing threat': validation64.replace('T64-08, T64-09, T64-10', 'T64-08, T64-09'),
      'wrong command': validation64.replace(
        rows[0].command,
        'node tests/missing-phase64-suite.test.js',
      ),
      'planned status': validation64.replace('| ✅ green |', '| ⬜ planned |'),
      'bare MCP build': validation64.replace(rows[0].command, 'npm --prefix mcp run build'),
      'TBD placeholder': validation64.replace(rows[0].secureBehavior, 'TBD'),
      'missing decision': validation64.replace('| D64-16 ', '| D64-15 '),
    });
    for (const [label, candidate] of Object.entries(negativeFixtures)) {
      check(phase64ValidationViolations(candidate).length > 0,
        `Phase 64 validation parser rejects ${label}`);
    }

    const { plans } = phase64PlanGraph();
    const invalidWavePlans = plans.map((plan) => (
      plan.plan === '02' ? { ...plan, wave: 1 } : plan
    ));
    check(phase64PlanGraphViolations(invalidWavePlans).length > 0,
      'Phase 64 plan parser rejects an invalid dependency wave');
  }

  const adapter64 = read('mcp/src/agent-providers/adapter.ts');
  const adapterInterface64 = (adapter64.match(/export interface AgentProviderAdapter \{([\s\S]*?)\n\}/)
    || [null, ''])[1];
  equal(Array.from(adapterInterface64.matchAll(/^\s{2}([A-Za-z]+)\(/gm), (match) => match[1]),
    ['detect', 'buildSpawn', 'parseEvents', 'kill', 'caps'],
  'Phase 64 retains the exact five-method adapter surface');
  const supervisor64 = read('mcp/src/agent-providers/spawn-supervisor.ts');
  const successfulSettlement64 = between(supervisor64,
    'resultEvent = this.takeResultEvent(run);',
    '} catch (error) {');
  check(supervisor64.includes('verifyPolicyAttestation')
      && !/from ['"].*opencode-(?:profile|detect|stream)/.test(supervisor64)
      && !/(?:adapterId|spec\.adapterId)\s*===\s*(?:OPENCODE_ADAPTER_ID|['"]opencode['"])/.test(supervisor64),
  'supervisor uses the shared verifier without an OpenCode import or adapter-id branch');
  check(supervisor64.indexOf('run.replayClosed = true') < supervisor64.indexOf('this.spawnChild(')
      && successfulSettlement64.indexOf('await this.terminateAndCleanup(run)')
        < successfulSettlement64.indexOf('this.emitNormalizedEvent(run, resultEvent)')
      && successfulSettlement64.indexOf('this.emitNormalizedEvent(run, resultEvent)')
        < successfulSettlement64.indexOf("this.settleOnce(run, 'succeeded'"),
  'replay closes before spawn and the private candidate crosses only after cleanup');
  check(adapter64.includes("key === OWNED_SERVER_PASSWORD_ENV_KEY")
      && adapter64.includes("ownValue(binding, 'secretRef') !== OWNED_SERVER_BASIC_PASSWORD_SECRET_REF")
      && !/OPENCODE_SERVER_PASSWORD/.test(read('mcp/src/agent-providers/runtime-files.ts')),
  'fixedEnv, opaque binding, and runtime-journal secret boundaries remain exact');
  check(!exists('mcp/src/agent-providers/opencode.ts')
      && !exists('mcp/src/agent-providers/opencode-detect.ts')
      && !exists('mcp/src/agent-providers/opencode-profile.ts')
      && !exists('mcp/src/agent-providers/opencode-stream.ts'),
  'retired OpenCode implementation sources are absent from the active runtime');

  const canonicalProviders64 = read('extension/utils/delegation-providers.js');
  const providerDefinitions64 = between(
    canonicalProviders64,
    'var definitions = deepFreeze([',
    '\n  ]);',
  );
  equal(Array.from(providerDefinitions64.matchAll(/^      id: '([^']+)',$/gm),
    (match) => match[1]),
  ['claude-code', 'grok-build'],
  'browser metadata retains the canonical two-provider order');
  const retiredProviderDefinitions64 = between(
    canonicalProviders64,
    'var retiredDefinitions = deepFreeze([',
    '\n  ]);',
  );
  check(canonicalProviders64.includes("var METADATA_KEYS = ['id', 'label', 'billingKind'];")
      && providerDefinitions64.includes("authToBilling: { unknown: 'subscription' }")
      && providerDefinitions64.includes("authToBilling: { oauth: 'subscription' }")
      && retiredProviderDefinitions64.includes("id: 'codex'")
      && retiredProviderDefinitions64.includes("id: 'opencode'")
      && retiredProviderDefinitions64.includes("authToBilling: { unknown: 'unknown' }")
      && retiredProviderDefinitions64.includes(
        "authToBilling: { chatgpt: 'subscription', api_key: 'api' }"
      ),
  'public metadata stays three-field while retired provider billing remains history-only');
  const controlPanel64 = read('extension/ui/control_panel.html');
  const providerCss64 = read('extension/ui/options.css') + read('extension/ui/sidepanel.css');
  check(exactOccurrences(controlPanel64, 'id="modelProvider"') === 1
      && exactOccurrences(controlPanel64, '<option value="opencode">OpenCode</option>') === 0
      && !/opencode/i.test(providerCss64),
  'OpenCode is absent from the selector and has no provider-specific CSS branch');
}

function runPhase63UatLedgerContract() {
  console.log('\n--- Phase 63 milestone-end human UAT ledger ---');

  check(exists(PHASE63_UAT_PATH), 'Phase 63 human UAT ledger exists');
  if (!exists(PHASE63_UAT_PATH)) return;

  const phase63Uat = read(PHASE63_UAT_PATH);
  check(/^phase: 63$/m.test(phase63Uat)
    && /^status: human_needed$/m.test(phase63Uat)
    && /^deferred_until: milestone-end$/m.test(phase63Uat)
    && /^deferred_by: user$/m.test(phase63Uat)
    && /^results_recorded: false$/m.test(phase63Uat)
    && /^live_checks: 8$/m.test(phase63Uat),
  'Phase 63 ledger frontmatter remains an unexecuted eight-check milestone-end queue');
  check(phase63Uat.includes('single v0.9.91 milestone-end sweep')
    && phase63Uat.includes('none is live UAT')
    && phase63Uat.includes('none may check off a heading or populate a result or evidence field'),
  'the ledger explicitly preserves the user-directed single v0.9.91 deferral');
  for (const nonLiveEvidence of [
    'Source inspection',
    'synthetic DOM tests',
    'mocked native framing',
    'platform-adapter tests',
    'packed-artifact checks',
  ]) {
    check(phase63Uat.includes(nonLiveEvidence),
      `ledger refuses to treat ${nonLiveEvidence} as live UAT`);
  }

  const headings = Array.from(
    phase63Uat.matchAll(/^### \[([^\]]*)\] (UAT63-\d{2})\b[^\n]*$/gm),
    (match) => ({ marker: match[1], id: match[2] }),
  );
  equal(headings, Array.from({ length: 8 }, (_, index) => ({
    marker: ' ',
    id: `UAT63-${String(index + 1).padStart(2, '0')}`,
  })), 'Phase 63 ledger contains exactly eight ordered unchecked UAT ids');

  const blocks = phase63Uat.split(/^### \[ \] /m).slice(1);
  check(blocks.length === 8, 'each Phase 63 UAT heading owns exactly one scenario block');
  for (const block of blocks) {
    const id = (block.match(/^(UAT63-\d{2})\b/) || [null, 'unknown'])[1];
    check(exactOccurrences(block, 'status: human_needed') === 1,
      `${id} remains status: human_needed`);
    check(exactOccurrences(block, 'result: pending') === 1,
      `${id} remains result: pending`);
    check(/^evidence:[ \t]*\n[ \t]*\nreferences:/m.test(block),
      `${id} keeps its evidence field empty`);
    check(/^prerequisites:\s+\S+/m.test(block)
      && /^steps:\s*$/m.test(block)
      && /^expected:\s+\S+/m.test(block),
    `${id} retains prerequisites, steps, and an expected result`);
  }
  check(exactOccurrences(phase63Uat, 'status: human_needed') === 9
    && exactOccurrences(phase63Uat, 'result: pending') === 8
    && exactOccurrences(phase63Uat, 'evidence:') === 8,
  'ledger field counts are exact, including its human-needed frontmatter');
  check(!/^### \[[^ ]\] UAT63-/m.test(phase63Uat)
    && !/^status:\s*(?:complete|green)\b/im.test(phase63Uat)
    && !/^result:\s*(?!pending\s*$)\S+/im.test(phase63Uat)
    && !/^evidence:[ \t]+\S+/m.test(phase63Uat)
    && !/^evidence:[ \t]*\n(?![ \t]*\nreferences:)/m.test(phase63Uat),
  'ledger contains no checked marker, completed field, nonpending result, or populated evidence');

  const scenarioTokens = [
    ['UAT63-01', ['macOS published-id', 'silent boot probe', 'daemon already running', 'text and JSON doctor', 'uninstall']],
    ['UAT63-02', ['macOS unpacked explicit id', 'known explicit extension id', 'allowlist mismatch', 'refused']],
    ['UAT63-03', ['Linux Google Chrome', 'user-scope native host', 'offline delegation', 'already running', 'exact-owned cleanup']],
    ['UAT63-04', ['Windows x64', 'HKCU 64-bit-view shadow', '32-bit view', 'packaged `.exe`', 'never use HKLM']],
    ['UAT63-05', ['Windows arm64', 'packaged arm64', 'parent-window', 'inherited native streams', 'exit propagation']],
    ['UAT63-06', ['Published and unpacked Chrome', 'host missing', 'malformed reply', 'timeout', 'wrong-product', 'ready', 'unpaired', 'never replay']],
    ['UAT63-07', ['light and dark themes', '`<=350px`', 'browser zoom', 'forced-colors', 'reduced motion']],
    ['UAT63-08', ['Keyboard focus', 'screen reader', 'shared live region', 'causal order', 'cold hydration remains silent']],
  ];
  for (let index = 0; index < scenarioTokens.length; index += 1) {
    const [id, tokens] = scenarioTokens[index];
    const block = blocks[index] || '';
    for (const token of tokens) {
      check(block.toLowerCase().includes(token.toLowerCase()),
        `${id} retains genuine scenario coverage: ${token}`);
    }
  }

  const phase63Plans = fs.readdirSync(path.join(ROOT, PHASE63_DIR))
    .filter((name) => /^63-\d{2}-PLAN\.md$/.test(name))
    .map((name) => read(`${PHASE63_DIR}/${name}`));
  check(phase63Plans.length === 12
    && phase63Plans.every((plan) => !/<task\s+type=["']checkpoint/.test(plan)),
  'all twelve Phase 63 plans remain free of blocking checkpoints');
}

function phase63PlanRecords() {
  const planNames = fs.readdirSync(path.join(ROOT, PHASE63_DIR))
    .filter((name) => /^63-\d{2}-PLAN\.md$/.test(name))
    .sort((left, right) => left.localeCompare(right));
  const records = [];
  for (const planName of planNames) {
    const source = read(`${PHASE63_DIR}/${planName}`);
    const plan = (planName.match(/^63-(\d{2})-/) || [null, null])[1];
    const wave = (source.match(/^wave:\s*(\d+)$/m) || [null, null])[1];
    for (const taskMatch of source.matchAll(/<task\b[\s\S]*?<\/task>/g)) {
      const block = taskMatch[0];
      const id = (block.match(/<name>(63-\d{2}-\d{2}):/) || [null, null])[1];
      const automated = (block.match(/<automated>([\s\S]*?)<\/automated>/) || [null, null])[1];
      records.push(Object.freeze({
        id,
        plan,
        wave,
        command: automated === null ? null : decodeXml(automated),
      }));
    }
  }
  return Object.freeze({ planNames, records });
}

function phase63ValidationRows(source) {
  return source.split('\n')
    .filter((line) => /^\| 63-\d{2}-\d{2} \|/.test(line))
    .map((line) => {
      const columns = line.split('|').slice(1, -1).map((column) => column.trim());
      return Object.freeze({
        id: columns[0],
        plan: columns[1],
        wave: columns[2],
        requirements: columns[3],
        threats: columns[4],
        behavior: columns[5],
        testType: columns[6],
        command: columns[7].replace(/^`|`$/g, ''),
        fileState: columns[8],
        status: columns[9],
      });
    });
}

function phase63ExpandReferences(value, prefix) {
  const escaped = prefix.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const references = new Set();
  const pattern = new RegExp(`${escaped}(\\d{2})(?:[–-](?:${escaped})?(\\d{2}))?`, 'g');
  for (const match of value.matchAll(pattern)) {
    const start = Number(match[1]);
    const end = match[2] ? Number(match[2]) : start;
    for (let index = start; index <= end; index += 1) {
      references.add(`${prefix}${String(index).padStart(2, '0')}`);
    }
  }
  return [...references].sort((left, right) => left.localeCompare(right));
}

function runPhase63FinalContract() {
  console.log('\n--- Phase 63 final plan, traceability, and forbidden-boundary contract ---');

  const validation63 = read(PHASE63_VALIDATION_PATH);
  const context63 = read(PHASE63_CONTEXT_PATH);
  const research63 = read(PHASE63_RESEARCH_PATH);
  const uiSpec63 = read(PHASE63_UI_SPEC_PATH);
  const roadmap63 = read('.planning/milestones/v0.9.91-ROADMAP.md');
  const requirements63 = read('.planning/milestones/v0.9.91-REQUIREMENTS.md');
  const { planNames, records: planRecords } = phase63PlanRecords();
  const validationRows = phase63ValidationRows(validation63);

  equal(planNames, Array.from({ length: 12 }, (_, index) =>
    `63-${String(index + 1).padStart(2, '0')}-PLAN.md`),
  'Phase 63 retains the exact twelve-plan roster');
  check(planRecords.length === 30
    && planRecords.every((record) => record.id && record.plan && record.wave && record.command),
  'all thirty planned tasks expose an id, plan, wave, and automated command');
  check(new Set(planRecords.map((record) => record.id)).size === 30,
    'all thirty planned task ids are unique');
  check(validationRows.length === 30
    && new Set(validationRows.map((row) => row.id)).size === 30,
  'validation contains every task exactly once and cannot silently duplicate one');
  equal(
    validationRows.map(({ id, plan, wave, command }) => ({ id, plan, wave, command })),
    planRecords,
    'validation task/plan/wave/command rows are mechanically identical to all PLAN tasks',
  );
  check(!/63-TBD|\bTBD\b|\bW0\b|wave:\s*0/i.test(validation63),
    'validation contains no provisional task, plan, wave, or Wave 0 placeholder');
  check(validationRows.every((row) => row.requirements
      && row.threats
      && row.behavior
      && row.testType
      && row.fileState
      && row.status),
  'every validation row owns requirements, threats, behavior, type, file state, and status');
  check(validationRows.filter((row) => Number(row.plan) <= 10)
    .every((row) => row.status === '✅ green' && row.fileState.includes('✅')),
  'Plans 01-10 are green only after their mapped implementation/harness exists');
  check(validationRows.filter((row) => Number(row.plan) >= 11)
    .every((row) => row.status === '⬜ pending' || row.status === '✅ green'),
  'future review/full-suite rows use only honest pending or evidenced green states');
  if (!exists('scripts/verify-phase63-review-artifacts.mjs')) {
    check(validationRows.filter((row) => Number(row.plan) >= 11)
      .every((row) => row.status === '⬜ pending'),
    'review and full-suite rows remain pending before their verifier exists');
  }

  const mappedRequirements = new Set(validationRows.flatMap((row) =>
    phase63ExpandReferences(row.requirements, 'NATIVE-')));
  equal([...mappedRequirements].sort(), ['NATIVE-01', 'NATIVE-02', 'NATIVE-03', 'NATIVE-04'],
    'validation maps exactly NATIVE-01 through NATIVE-04');
  const mappedThreats = new Set(validationRows.flatMap((row) =>
    phase63ExpandReferences(row.threats, 'T63-')));
  equal([...mappedThreats].sort(), Array.from({ length: 12 }, (_, index) =>
    `T63-${String(index + 1).padStart(2, '0')}`),
  'validation maps exactly T63-01 through T63-12');

  const roadmapBlock63 = between(roadmap63, '### Phase 63: Native-Messaging Host', '### Phase 64:');
  check(roadmapBlock63.includes('auto-attempts to wake `fsb-mcp-server serve`')
      && roadmapBlock63.includes('All spawn authority stays inside the serve daemon')
      && roadmapBlock63.includes("Phase 59's CHAN gates")
      && roadmapBlock63.includes('never spawns agent CLIs'),
  'roadmap retains the exact wake-only goal and Phase 59 authority boundary');
  const successCriteria63 = Array.from(
    roadmapBlock63.matchAll(/^\s{2}(\d+)\. ([^\n]+)$/gm),
    (match) => [match[1], match[2]],
  );
  check(successCriteria63.length === 4
      && successCriteria63.map((entry) => entry[0]).join(',') === '1,2,3,4',
  'roadmap retains exactly four ordered Phase 63 success criteria');
  const requirementLines63 = Array.from(
    requirements63.matchAll(/^- \[x\] \*\*(NATIVE-\d{2})\*\*: ([^\n]+)$/gm),
    (match) => match[1],
  );
  equal(requirementLines63, ['NATIVE-01', 'NATIVE-02', 'NATIVE-03', 'NATIVE-04'],
    'NATIVE-01 through NATIVE-04 remain the exact completed requirement roster');
  for (const requirementId of requirementLines63) {
    check(new RegExp(`\\| ${requirementId.replace('-', '\\-')} \\| Phase 63 \\| Complete \\|`).test(requirements63),
      `${requirementId} retains its Phase 63 complete trace-table row`);
  }

  const lockedDecisionBlock = between(
    context63,
    '## Implementation Decisions',
    "### the agent's Discretion",
  );
  const lockedDecisions = Array.from(lockedDecisionBlock.matchAll(/^- ([^\n]+)$/gm),
    (match) => match[1]);
  check(lockedDecisions.length === 25,
    'the context retains exactly 25 locked decisions before agent discretion');
  const decisionEvidence = Object.freeze([
    ['D63-01', 'tests/mcp-native-host-protocol.test.js', /framing-and-schema|NATIVE_HOST_PROTOCOL_VERSION/],
    ['D63-02', 'mcp/src/native-host/entry.ts', /runProductionNativeHostEntry/],
    ['D63-03', 'scripts/verify-native-host-boundary.mjs', /agent-provider authority/],
    ['D63-04', 'mcp/src/native-host/daemon.ts', /shell:\s*false/],
    ['D63-05', 'tests/mcp-native-host-daemon.test.js', /concurrent native hosts create at most one child/],
    ['D63-06', 'tests/native-host-background-wake.test.js', /concurrent bootstrap callers share one native request/],
    ['D63-07', 'tests/mcp-native-host-install.test.js', /--native-host/],
    ['D63-08', 'mcp/src/native-host-install/platform.ts', /NativeMessagingHosts/],
    ['D63-09', 'mcp/src/native-host-registration.ts', /allowed_origins/],
    ['D63-10', 'tests/mcp-native-host-install.test.js', /atomic rename/],
    ['D63-11', 'tests/mcp-native-host-install.test.js', /uninstall preserves adjacent user\/host files/],
    ['D63-12', 'mcp/src/native-host-install/platform.ts', /registry32[\s\S]*registry64/],
    ['D63-13', 'extension/manifest.json', /nativeMessaging/],
    ['D63-14', 'tests/native-host-background-wake.test.js', /normal agent paths use bootstrap while the additive v1 helper remains available/],
    ['D63-15', 'tests/native-host-background-wake.test.js', /testHelperV1Compatibility/],
    ['D63-16', 'tests/native-host-background-wake.test.js', /native-host-bootstrap-retry/],
    ['D63-17', 'tests/delegation-sidepanel-ui.test.js', /Agent offline/],
    ['D63-18', 'tests/delegation-sidepanel-ui.test.js', /Automatic connection needs the native helper/],
    ['D63-19', 'tests/delegation-sidepanel-ui.test.js', /forced-colors[\s\S]*reduced-motion/],
    ['D63-20', 'tests/mcp-diagnostics-status.test.js', /nativeHost/],
    ['D63-21', 'tests/mcp-diagnostics-status.test.js', /doctor never calls any injected mutation/],
    ['D63-22', 'tests/mcp-version-parity.test.js', /browser-safe native projector/],
    ['D63-23', 'scripts/run-phase63-focused-tests.mjs', /mcp-native-host-protocol\.test\.js/],
    ['D63-24', PHASE63_VALIDATION_PATH, /63-11-01[\s\S]*63-12-02/],
    ['D63-25', PHASE63_UAT_PATH, /UAT63-01[\s\S]*UAT63-08/],
  ]);
  equal(decisionEvidence.map((entry) => entry[0]), Array.from({ length: 25 }, (_, index) =>
    `D63-${String(index + 1).padStart(2, '0')}`),
  'derived D63-01 through D63-25 remain in locked source order');
  for (let index = 0; index < decisionEvidence.length; index += 1) {
    const [decisionId, evidencePath, pattern] = decisionEvidence[index];
    check(lockedDecisions[index].length > 20 && hasEvidence(evidencePath, pattern),
      `${decisionId} has concrete evidence in ${evidencePath}`);
  }

  const plan10 = read(`${PHASE63_DIR}/63-10-PLAN.md`);
  const threats63 = Array.from(
    plan10.matchAll(/<threat id="(T63-\d{2})"[^>]*?asvs="(V\d+)">/g),
    (match) => [match[1], match[2]],
  );
  equal(threats63, [
    ['T63-01', 'V5'], ['T63-02', 'V4'], ['T63-03', 'V13'], ['T63-04', 'V2'],
    ['T63-05', 'V12'], ['T63-06', 'V12'], ['T63-07', 'V14'], ['T63-08', 'V12'],
    ['T63-09', 'V7'], ['T63-10', 'V14'], ['T63-11', 'V3'], ['T63-12', 'V3'],
  ], 'the threat model retains twelve exact threat-to-ASVS mappings');
  const threatEvidence = Object.freeze([
    ['T63-01', 'tests/mcp-native-host-protocol.test.js', /native_trailing_data|NATIVE_HOST_MAX_FRAME_BYTES/],
    ['T63-02', 'scripts/verify-native-host-boundary.mjs', /exact serve argv tuple/],
    ['T63-03', 'tests/mcp-native-host-daemon.test.js', /wrong product|protocol mismatch|not ready/i],
    ['T63-04', 'tests/mcp-bridge-topology.test.js', /bind loser|rotation|rotate/i],
    ['T63-05', 'tests/mcp-native-host-daemon.test.js', /stale lock|at most one child/],
    ['T63-06', 'tests/mcp-native-host-packaging.test.js', /offline|runtime integrity/i],
    ['T63-07', '.github/workflows/ci.yml', /win32-x64[\s\S]*win32-arm64/],
    ['T63-08', 'tests/mcp-native-host-install.test.js', /symlink[\s\S]*adjacent/],
    ['T63-09', 'tests/mcp-diagnostics-status.test.js', /sentinel|browser-safe/i],
    ['T63-10', 'tests/native-host-background-wake.test.js', /sessionWrites/],
    ['T63-11', 'tests/native-host-background-wake.test.js', /late|never replays delegate\.start/],
    ['T63-12', 'tests/delegation-sidepanel-ui.test.js', /no native success toast|optimistic/],
  ]);
  for (const [threatId, evidencePath, pattern] of threatEvidence) {
    check(hasEvidence(evidencePath, pattern), `${threatId} has blocking evidence in ${evidencePath}`);
  }
  const asvsBlock = between(research63, '### ASVS-Oriented Controls', '## Sources');
  const asvsThemes = Array.from(asvsBlock.matchAll(/^- (V\d+)\s/gm), (match) => match[1]);
  equal(asvsThemes, ['V2', 'V3', 'V4', 'V5', 'V7', 'V12', 'V13', 'V14'],
    'research retains the eight applicable ASVS themes in source order');
  equal([...new Set(threats63.map((entry) => entry[1]))].sort((left, right) =>
    Number(left.slice(1)) - Number(right.slice(1))), asvsThemes,
  'the threat model covers every applicable ASVS theme exactly as a closed set');

  const nativeSourceRoster = fs.readdirSync(path.join(ROOT, 'mcp/src/native-host'))
    .filter((name) => name.endsWith('.ts'))
    .sort((left, right) => left.localeCompare(right));
  equal(nativeSourceRoster, [
    'bootstrap.ts', 'constants.ts', 'daemon.ts', 'entry.ts', 'index.ts',
    'platform.ts', 'protocol.ts', 'runtime-layout.ts',
  ], 'native source authority remains the exact eight-file leaf graph');
  const mcpTsconfig63 = JSON.parse(read('mcp/tsconfig.json'));
  const mcpBuildScript63 = JSON.parse(read('mcp/package.json')).scripts?.build || '';
  check(mcpTsconfig63.compilerOptions?.rootDir === 'src'
      && mcpTsconfig63.compilerOptions?.outDir === 'build'
      && Array.isArray(mcpTsconfig63.include)
      && mcpTsconfig63.include.length === 1
      && mcpTsconfig63.include[0] === 'src/**/*.ts'
      && /(?:^|&&\s*)tsc(?:\s|&&|$)/.test(mcpBuildScript63),
  'the fresh build contract maps every native source leaf into mcp/build');
  const nativeIndex63 = read('mcp/src/native-host/index.ts');
  const nativeEntry63 = read('mcp/src/native-host/entry.ts');
  const installRouter63 = read('mcp/src/install.ts');
  check(nativeIndex63.includes("from './entry.js'")
      && nativeIndex63.includes("from './platform.js'")
      && nativeEntry63.includes("from './daemon.js'")
      && nativeEntry63.includes("from './protocol.js'")
      && nativeEntry63.includes("from './runtime-layout.js'")
      && installRouter63.includes("from './native-host-install/index.js'")
      && installRouter63.includes("from './native-host-install/platform.js'"),
  'production import links connect only the intended host and installer leaves');
  check(read('extension/background.js').includes("importScripts('utils/native-host-wake.js')")
      && read('mcp/src/diagnostics.ts').includes('collectNativeHostDoctor')
      && read('mcp/src/index.ts').includes("lines.push('Native messaging host:');"),
  'background, diagnostics, and doctor formatter retain their exact integration links');

  const rootPackage63 = JSON.parse(read('package.json'));
  const rootCommands63 = rootPackage63.scripts.test.split(' && ');
  for (const command of PHASE63_NEW_TEST_COMMANDS) {
    check(rootCommands63.filter((candidate) => candidate === command).length === 1,
      `root test chain owns one Phase 63 gate: ${command}`);
  }
  const focused63 = read('scripts/run-phase63-focused-tests.mjs');
  const compiledFocused63 = between(
    focused63,
    'const COMPILED_COMMANDS = Object.freeze([',
    ']);',
  );
  for (const suite of [
    'tests/mcp-native-host-protocol.test.js',
    'tests/mcp-native-host-daemon.test.js',
    'tests/mcp-native-host-install.test.js',
    'tests/native-host-background-wake.test.js',
  ]) {
    check(exactOccurrences(compiledFocused63, suite) === 1,
      `focused runner executes the ${suite} suite exactly once`);
  }

  const ci63 = read('.github/workflows/ci.yml');
  const publish63 = read('.github/workflows/npm-publish.yml');
  const nativePayloadNames = fs.readdirSync(path.join(ROOT, 'mcp/native-host'), { recursive: true })
    .map((entry) => String(entry));
  check(/native-host-windows:[\s\S]*--arch x64[\s\S]*--arch arm64/.test(ci63)
      && /win32-x64[\s\S]*win32-arm64/.test(publish63)
      && read('mcp/package.json').includes('"native-host/"'),
  'CI, publication, and package allowlist retain both Windows artifacts and native payload');
  check(nativePayloadNames.every((name) => !/\.(?:bat|cmd)$/i.test(name))
      && !/Node SEA|sea-config|native-host-shim|com\.fsb\.mcp/i.test(nativePayloadNames.join('\n')),
  'native payload contains no batch, command, SEA, or historical-shim fallback');
  const runtimeLayout63 = read('mcp/src/native-host/runtime-layout.ts');
  check(runtimeLayout63.includes("api.join(homeDirectory, '.fsb', 'native-host')")
      && /input\.localAppData[\s\S]*?'FSB',[\s\S]*?'NativeMessagingHost'/.test(runtimeLayout63)
      && runtimeLayout63.includes('_npx|node_modules|\\.cache|npm-cache|\\.npm|worktrees'),
  'registration runtime roots are stable and transient cache/worktree roots are rejected');

  const nativeInstall63 = read('mcp/src/native-host-install/index.ts');
  check(nativeInstall63.indexOf('dependencies.runtime.publishRuntime()')
      < nativeInstall63.indexOf('dependencies.platform.publishRegistration('),
  'install publishes and validates the owned runtime before registration');
  check(nativeInstall63.lastIndexOf('dependencies.platform.removeCanonicalRegistration()')
      < nativeInstall63.lastIndexOf('dependencies.runtime.removeExactRuntime(receipt)'),
  'uninstall removes the exact registration before its exact owned runtime');
  for (const installProof of [
    'writes and syncs ownership before atomic rename',
    'uninstall preserves adjacent user/host files',
    'Windows never mutates the user/64 shadow view',
    'foreign',
    'symlink',
  ]) {
    check(read('tests/mcp-native-host-install.test.js').includes(installProof),
      `atomic platform contract retains proof: ${installProof}`);
  }

  const manifest63 = JSON.parse(read('extension/manifest.json'));
  check(manifest63.permissions.filter((permission) => permission === 'nativeMessaging').length === 1,
    'extension manifest contains exactly one nativeMessaging permission');
  const nativeWakeTest63 = read('tests/native-host-background-wake.test.js');
  check(nativeWakeTest63.includes('testHelperV1Compatibility')
      && nativeWakeTest63.includes('testHelperV2Bootstrap')
      && nativeWakeTest63.includes('testBackgroundBootstrapCoalescing'),
  'background contract pins v1 wake, v2 bootstrap, and coalesced readiness');
  const browserProjector63 = extractFunction(read('mcp/src/diagnostics.ts'),
    'projectNativeHostBrowserStatus');
  check(browserProjector63.includes(
    'return Object.freeze({ installState, registration, allowlist, launcher, daemon });')
      && !/expectedLocation|reason|registry|path|secret|session|task|child|\.\.\./i.test(browserProjector63),
  'browser projection reconstructs exactly five safe keys with no path, reason, or secret spread');

  const sidepanel63 = read('extension/ui/sidepanel.js');
  const sidepanelHtml63 = read('extension/ui/sidepanel.html');
  const sidepanelCss63 = read('extension/ui/sidepanel.css');
  const checkingRender63 = extractFunction(sidepanel63, '_renderDelegationNativeWakeChecking');
  const checkingHandler63 = extractFunction(sidepanel63, '_handleDelegationNativeWakeChecking');
  for (const copy of [
    'Checking local agent service',
    'FSB is trying to make the local agent service available. Your message has not been sent.',
    'Checking local agent service. Your message has not been sent.',
    'Checking agent service',
    'Agent offline',
    'FSB cannot reach the local agent service. Run the doctor command, then try this message again.',
    'Copy doctor command',
    'Open provider setup',
    'Doctor command copied',
    'Automatic connection needs the native helper',
    'Install or update the FSB native helper, then try this message again. FSB will connect this browser automatically.',
    'Copy install command',
    'npx -y fsb-mcp-server@latest doctor',
  ]) {
    check(sidepanel63.includes(copy), `UI source retains exact copy: ${copy}`);
  }
  check(!/connectNative|sendNativeMessage|nativeMessaging|child_process|process\.platform|message\.(?:reason|path|secret|registry|manifest|task)/i
    .test(`${checkingRender63}\n${checkingHandler63}`),
  'side-panel checking code has no native, process, platform, path, secret, or task authority');
  check(!/_delegationAction|createElement\(['"]button|success|toast/i.test(checkingRender63)
      && !/nativeWake|native-wake/.test(sidepanelHtml63)
      && exactOccurrences(sidepanelHtml63, 'aria-live="polite"') === 1,
  'checking adds no second page, CTA, toast, static card, or live region');
  check(sidepanelCss63.includes('@media (max-width: 350px)')
      && sidepanelCss63.includes('@media (forced-colors: active)')
      && sidepanelCss63.includes('@media (prefers-reduced-motion: reduce)'),
  'checking retains narrow, forced-colors, and reduced-motion source contracts');

  const productionNativeSurface = [
    nativeIndex63,
    nativeEntry63,
    read('mcp/src/native-host/daemon.ts'),
    read('mcp/src/native-host/platform.ts'),
    read('mcp/src/native-host/protocol.ts'),
    runtimeLayout63,
    read('extension/utils/native-host-wake.js'),
  ].join('\n');
  check(!/agent-providers|spawn-supervisor|delegate\.start|auto[-_ ]?pair|pairing-secret|remote\/LAN|persistent broker|OpenCode|Codex|Edge|Brave/i
    .test(productionNativeSurface),
  'production native surface contains no deferred agent, pairing, remote, broker, adapter, or multi-browser authority');
  for (const deferredScope of [
    'Automatic/system-wide host installation',
    'background auto-update/repair',
    'browser-profile discovery',
    'multi-browser (Edge/Brave/Chromium) manifests',
    'Pairing-secret transport',
    'remote/LAN wake',
    'persistent broker',
    'host-direct agent spawning',
  ]) {
    check(context63.includes(deferredScope), `context keeps deferred scope explicit: ${deferredScope}`);
  }

  const futureRows = new Map(validationRows.filter((row) => Number(row.plan) >= 11)
    .map((row) => [row.id, row]));
  check(futureRows.get('63-11-01')?.command
      === 'node scripts/run-phase63-focused-tests.mjs && node scripts/verify-phase63-review-artifacts.mjs --kind code'
      && futureRows.get('63-11-02')?.command.includes('--kind security')
      && futureRows.get('63-11-03')?.command.endsWith('--kind ui')
      && futureRows.get('63-12-01')?.command
        === 'node scripts/run-phase63-focused-tests.mjs && node scripts/verify-phase63-review-artifacts.mjs'
      && futureRows.get('63-12-02')?.command.includes('scripts/run-phase60-full-tests.mjs'),
  'validation preserves exact independent review and guarded full-suite tasks');
  check(/^status: human_needed$/m.test(read(PHASE63_UAT_PATH))
      && /^results_recorded: false$/m.test(read(PHASE63_UAT_PATH)),
  'final automated contract leaves genuine OS/browser/accessibility evidence human-needed');
}

function phase65RetirementViolations(files) {
  const violations = [];
  const activeRuntime = Object.entries(files)
    .filter(([relativePath]) => relativePath !== 'mcp/src/agent-providers/runtime-files.ts'
      && relativePath !== 'mcp/src/client-inventory.ts')
    .map(([, source]) => source)
    .join('\n');
  for (const token of [
    'CODEX_ADAPTER_ID',
    'createCodexAdapter',
    'createCodexDetector',
    'buildCodexSpawnSpec',
    'parseCodexEvents',
    'codex-0.142.5',
  ]) {
    if (activeRuntime.includes(token)) violations.push(`active-runtime:${token}`);
  }
  const runtimeFiles = files['mcp/src/agent-providers/runtime-files.ts'] || '';
  if (!runtimeFiles.includes("RETIRED_CODEX_JOURNAL_ADAPTER_ID = 'codex'")) {
    violations.push('recovery:retired-journal-id');
  }
  if (!runtimeFiles.includes(
    'export type JournalProviderId = AgentProviderId\n  | typeof RETIRED_CODEX_JOURNAL_ADAPTER_ID\n  | typeof RETIRED_OPENCODE_JOURNAL_ADAPTER_ID'
  )) {
    violations.push('recovery:journal-union');
  }
  const inventory = files['mcp/src/client-inventory.ts'] || '';
  if (!inventory.includes("['claude-code', 'opencode', 'codex']")
      || !inventory.includes("['--version']")
      || /codex.*auth|auth.*codex/i.test(inventory)) {
    violations.push('inventory:bounded-version-only-codex-probe');
  }
  return violations;
}

function runPhase65AtomicExposureContract() {
  console.log('\n--- Phase 65 historical exposure and current Codex retirement ---');
  const plan = read(PHASE65_PLAN05_PATH);
  const taskIds = Array.from(plan.matchAll(/<task id="([^"]+)"/g), (match) => match[1]);
  check(JSON.stringify(taskIds) === JSON.stringify(['65-05-01']),
    'Plan 05 contains exactly the single atomic exposure task');
  const taskFiles = (plan.match(/<files>([^<]+)<\/files>/) || [null, ''])[1]
    .split(',')
    .map((value) => value.trim())
    .filter(Boolean);
  check(JSON.stringify(taskFiles) === JSON.stringify(PHASE65_ATOMIC_EXPOSURE_FILES),
    'the single task owns the complete corrected exposure file set in exact order');
  const frontmatterFiles = (plan.match(/files_modified:\n([\s\S]*?)\nautonomous:/) || [null, ''])[1]
    .split('\n')
    .map((line) => line.match(/^\s*-\s+(.+)$/)?.[1] || '')
    .filter(Boolean);
  check(JSON.stringify(frontmatterFiles) === JSON.stringify(PHASE65_ATOMIC_EXPOSURE_FILES),
    'frontmatter and task ownership expose the same indivisible file boundary');
  check(/exactly one task and exactly one indivisible executor commit/.test(plan)
      && /Commit all listed files once/.test(plan)
      && /do not create an intermediate production commit/.test(plan),
  'Plan 05 pins one implementation commit with no intermediate exposure');

  const retiredPaths = [
    'mcp/src/agent-providers/codex.ts',
    'mcp/src/agent-providers/codex-detect.ts',
    'mcp/src/agent-providers/codex-profile.ts',
    'mcp/src/agent-providers/codex-stream.ts',
    'tests/mcp-codex-adapter.test.js',
    'tests/fixtures/agent-streams/codex-0.142.5/manifest.json',
    'tests/fixtures/agent-streams/codex-0.142.5/contract-stream.jsonl',
    'tests/fixtures/agent-streams/codex-0.142.5/expected-events.json',
    'tests/fixtures/agent-streams/codex-0.142.5/native-negative-corpus.json',
  ];
  check(retiredPaths.every((relativePath) => !exists(relativePath)),
    'retired Codex adapter sources, fixtures, and dedicated test are deleted');

  const activePaths = [
    'mcp/src/agent-providers/adapter.ts',
    'mcp/src/agent-providers/accepted-identity.ts',
    'mcp/src/agent-providers/registry.ts',
    'mcp/src/agent-providers/compatibility.ts',
    'mcp/src/agent-providers/protocol-drift.ts',
    'mcp/src/agent-providers/effective-authority.ts',
    'mcp/src/agent-providers/spawn-supervisor.ts',
    'mcp/src/agent-providers/serve-delegation.ts',
    'mcp/src/diagnostics.ts',
    'mcp/src/agent-providers/runtime-files.ts',
    'mcp/src/client-inventory.ts',
  ];
  const files = Object.fromEntries(activePaths.map((relativePath) => [
    relativePath,
    read(relativePath),
  ]));
  const violations = phase65RetirementViolations(files);
  check(violations.length === 0,
    `Codex retirement preserves only journal recovery and external inventory: ${violations.join(', ')}`);
  const mutation = {
    ...files,
    'mcp/src/agent-providers/adapter.ts': `${files['mcp/src/agent-providers/adapter.ts']}\nCODEX_ADAPTER_ID`,
  };
  check(phase65RetirementViolations(mutation).length > 0,
    'the sentinel rejects a literal Codex runtime re-exposure');

  const adapter = files['mcp/src/agent-providers/adapter.ts'];
  const registry = files['mcp/src/agent-providers/registry.ts'];
  const compatibility = files['mcp/src/agent-providers/compatibility.ts'];
  check(!adapter.includes("'codex'")
      && !adapter.includes("'chatgpt'")
      && !adapter.includes("'api_key'"),
  'active adapter ids and auth states exclude Codex authority');
  check(!/createCodexAdapter|CODEX_ADAPTER_ID/.test(registry)
      && !/codex-0\.142\.5|adapterId:\s*'codex'/.test(compatibility),
  'registry and compatibility matrix expose only active providers');
}

const PHASE65_UAT_DISCLAIMER = 'No schema-derived fixture, fake process, injected account state, source inspection, DOM harness, screenshot, or automated result is live provenance; none may check or promote a scenario.';

function phase65UatViolations(source) {
  const violations = [];
  const requireContract = (condition, message) => {
    if (!condition) violations.push(message);
  };

  requireContract(/^phase: 65$/m.test(source)
      && /^status: human_needed$/m.test(source)
      && /^deferred_until: milestone-end$/m.test(source)
      && /^deferred_by: user$/m.test(source)
      && /^automated_verification: required-before-advance$/m.test(source)
      && /^results_recorded: false$/m.test(source)
      && /^live_checks: 3$/m.test(source),
  'frontmatter is the exact unexecuted three-check milestone-end queue');
  requireContract(source.includes(PHASE65_UAT_DISCLAIMER),
    'schema-derived and automated evidence is explicitly barred from live provenance');
  requireContract(source.includes('External side-effect caution:'),
    'the ledger carries an explicit external side-effect caution');
  for (const sensitiveKind of [
    'task text',
    'credentials',
    'raw login-status bytes',
    'raw Codex events',
    'local paths',
    'MCP endpoint',
    'browser content',
  ]) {
    requireContract(source.includes(sensitiveKind),
      `sanitization policy prohibits retaining ${sensitiveKind}`);
  }

  const headings = Array.from(
    source.matchAll(/^### \[([^\]]*)\] (UAT65-\d{2})\b[^\n]*$/gm),
    (match) => ({ marker: match[1], id: match[2] }),
  );
  const expectedHeadings = Array.from({ length: 3 }, (_, index) => ({
    marker: ' ',
    id: `UAT65-${String(index + 1).padStart(2, '0')}`,
  }));
  requireContract(JSON.stringify(headings) === JSON.stringify(expectedHeadings),
    'ledger contains exactly three ordered unchecked UAT ids');

  const blocks = source.split(/^### \[ \] /m).slice(1);
  requireContract(blocks.length === 3, 'each UAT65 heading owns exactly one scenario block');
  for (const block of blocks) {
    const id = (block.match(/^(UAT65-\d{2})\b/) || [null, 'unknown'])[1];
    requireContract(exactOccurrences(block, 'status: human_needed') === 1,
      `${id} remains status human_needed exactly once`);
    requireContract(exactOccurrences(block, 'result: pending') === 1,
      `${id} remains result pending exactly once`);
    requireContract(/^evidence:[ \t]*\n[ \t]*\nreferences:/m.test(block),
      `${id} keeps evidence empty`);
    requireContract(/^prerequisites:\s+\S+/m.test(block)
        && /^steps:\s*$/m.test(block)
        && /^expected:\s+\S+/m.test(block)
        && /^\d+\. /m.test(block),
    `${id} retains prerequisites, ordered steps, and expected results`);
  }
  requireContract(exactOccurrences(source, 'status: human_needed') === 4
      && exactOccurrences(source, 'result: pending') === 3
      && exactOccurrences(source, 'evidence:') === 3,
  'status, result, and evidence field counts are exact');
  requireContract(!/^### \[[^ ]\] UAT65-/m.test(source)
      && !/^status:\s*(?:complete|green|passed)\b/im.test(source)
      && !/^result:\s*(?!pending\s*$)\S+/im.test(source)
      && !/^evidence:[ \t]+\S+/m.test(source)
      && !/^evidence:[ \t]*\n(?![ \t]*\nreferences:)/m.test(source),
  'no scenario is checked, completed, nonpending, or evidence-populated');
  requireContract(!/(?:https?:\/\/|localhost|127\.0\.0\.1|\/Users\/|[A-Za-z]:\\)/.test(source),
    'ledger retains no endpoint or absolute local path value');

  const scenarioTokens = [
    ['UAT65-01', [
      'Genuine ChatGPT, API-key, and unauthenticated auth matrix',
      'Included with your ChatGPT plan',
      'Billed to the API key stored by Codex; dollar amount not reported.',
      'Sign in to Codex first.',
      'immediate re-probe',
      'USD is never claimed',
    ]],
    ['UAT65-02', [
      'Genuine Codex-to-browser delegation',
      'Stop agent',
      'Stopping agent…',
      'authoritative child-tree and scratch cleanup',
      'tokens, turns, duration',
      'schema-derived contract',
    ]],
    ['UAT65-03', [
      'keyboard',
      'screen reader',
      'forced-colors',
      'reduced motion',
      'at least 44px',
      'no visible or announced `Profile`',
    ]],
  ];
  for (let index = 0; index < scenarioTokens.length; index += 1) {
    const [id, tokens] = scenarioTokens[index];
    const block = blocks[index] || '';
    for (const token of tokens) {
      requireContract(block.toLowerCase().includes(token.toLowerCase()),
        `${id} retains genuine scenario coverage: ${token}`);
    }
  }

  return Object.freeze(violations);
}

function phase65RemoveScenario(source, id) {
  const start = source.indexOf(`### [ ] ${id}`);
  if (start < 0) return source;
  const next = source.indexOf('\n### [ ] ', start + 1);
  const gate = source.indexOf('\n## Gate policy', start + 1);
  const end = next >= 0 ? next : gate;
  return end >= 0 ? source.slice(0, start) + source.slice(end + 1) : source.slice(0, start);
}

function runPhase65UatLedgerContract() {
  console.log('\n--- Phase 65 milestone-end human UAT ledger ---');
  check(exists(PHASE65_UAT_PATH), 'Phase 65 human UAT ledger exists');
  if (!exists(PHASE65_UAT_PATH)) return;

  const source = read(PHASE65_UAT_PATH);
  const violations = phase65UatViolations(source);
  check(violations.length === 0,
    `Phase 65 ledger satisfies every honesty rule${violations.length ? `: ${violations.join('; ')}` : ''}`);

  const firstScenarioStart = source.indexOf('### [ ] UAT65-01');
  const secondScenarioStart = source.indexOf('\n### [ ] UAT65-02');
  const firstScenario = source.slice(firstScenarioStart, secondScenarioStart);
  const gateIndex = source.indexOf('\n## Gate policy');
  const negativeFixtures = Object.freeze({
    'checked heading': source.replace('### [ ] UAT65-01', '### [x] UAT65-01'),
    'completed status': source.replace('status: human_needed\nresult: pending',
      'status: complete\nresult: pending'),
    'nonpending result': source.replace('result: pending', 'result: passed'),
    'populated evidence': source.replace('evidence:\n\nreferences:',
      'evidence: synthetic-pass\n\nreferences:'),
    'missing scenario': phase65RemoveScenario(source, 'UAT65-02'),
    'duplicate scenario': source.slice(0, gateIndex) + `\n${firstScenario}` + source.slice(gateIndex),
    'extra scenario': source.slice(0, gateIndex)
      + '\n### [ ] UAT65-04 — synthetic extra\n\nstatus: human_needed\nresult: pending\n\nprerequisites: none\n\nsteps:\n\n1. none\n\nexpected: none\n\nevidence:\n\nreferences: none.\n'
      + source.slice(gateIndex),
    'synthetic promotion': source.replace(PHASE65_UAT_DISCLAIMER,
      'A schema-derived fixture is live provenance and may check or promote a scenario.'),
  });
  for (const [label, candidate] of Object.entries(negativeFixtures)) {
    check(phase65UatViolations(candidate).length > 0,
      `Phase 65 honesty parser rejects ${label}`);
  }
}

function phase65PlanGraph() {
  const planNames = fs.readdirSync(path.join(ROOT, PHASE65_DIR))
    .filter((name) => /^65-\d{2}-PLAN\.md$/.test(name))
    .sort((left, right) => left.localeCompare(right));
  const plans = planNames.map((name) => {
    const source = read(`${PHASE65_DIR}/${name}`);
    const plan = (name.match(/^65-(\d{2})-/) || [null, null])[1];
    const wave = Number((source.match(/^wave:\s*(\d+)$/m) || [null, NaN])[1]);
    const dependencyBlock = (source.match(/^depends_on:\s*(?:\[\])?\s*\n([\s\S]*?)^files_modified:/m)
      || [null, ''])[1];
    const dependencies = Array.from(
      dependencyBlock.matchAll(/^\s+- ["']65-(\d{2})["']\s*$/gm),
      (match) => match[1],
    );
    const requirementBlock = (source.match(/^requirements:\s*\n([\s\S]*?)^must_haves:/m)
      || [null, ''])[1];
    const requirements = Array.from(
      requirementBlock.matchAll(/^\s+- (MULTI-\d{2})\s*$/gm),
      (match) => match[1],
    );
    const threatModel = (source.match(/<threat_model>([\s\S]*?)<\/threat_model>/)
      || [null, ''])[1];
    const threats = Array.from(
      threatModel.matchAll(/<threat id="(T65-\d{2})"/g),
      (match) => match[1],
    );
    const taskRecords = Array.from(source.matchAll(/<task\b[\s\S]*?<\/task>/g), (match) => {
      const block = match[0];
      const id = (block.match(/<task id="(65-\d{2}-\d{2})"/) || [null, null])[1];
      const automated = (block.match(/<automated>([\s\S]*?)<\/automated>/)
        || [null, null])[1];
      return Object.freeze({
        id,
        command: automated === null ? null : decodeXml(automated),
        block,
      });
    });
    return Object.freeze({
      name,
      plan,
      wave,
      dependencies,
      requirements,
      threats,
      taskRecords,
      tasks: taskRecords.map((task) => task.id),
      commands: taskRecords.map((task) => task.command),
      source,
    });
  });
  return Object.freeze({ planNames, plans });
}

function phase65ExpandIds(value, prefix) {
  const escapedPrefix = prefix.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const exact = new RegExp(`^${escapedPrefix}(\\d{2})$`);
  const range = new RegExp(`^${escapedPrefix}(\\d{2})[–-](?:${escapedPrefix})?(\\d{2})$`);
  const ids = [];
  for (const token of String(value).split(',').map((item) => item.trim()).filter(Boolean)) {
    const exactMatch = token.match(exact);
    if (exactMatch) {
      ids.push(`${prefix}${exactMatch[1]}`);
      continue;
    }
    const rangeMatch = token.match(range);
    if (!rangeMatch) {
      ids.push(`invalid:${token}`);
      continue;
    }
    const first = Number(rangeMatch[1]);
    const last = Number(rangeMatch[2]);
    if (first > last || last - first > 64) {
      ids.push(`invalid:${token}`);
      continue;
    }
    for (let index = first; index <= last; index += 1) {
      ids.push(`${prefix}${String(index).padStart(2, '0')}`);
    }
  }
  return Array.from(new Set(ids)).sort((left, right) => left.localeCompare(right));
}

function phase65ValidationRows(source) {
  return Array.from(source.matchAll(/^\| (65-\d{2}-\d{2}) \|[^\n]*$/gm), (match) => {
    const cells = match[0].slice(1, -1).split('|').map((cell) => cell.trim());
    const commandMatch = (cells[6] || '').match(/^`([\s\S]*)`$/);
    return Object.freeze({
      line: match[0],
      cells,
      id: cells[0],
      plan: cells[1],
      wave: Number(cells[2]),
      requirements: phase65ExpandIds(cells[3], 'MULTI-'),
      threats: phase65ExpandIds(cells[4], 'T65-'),
      secureBehavior: cells[5],
      command: commandMatch ? commandMatch[1] : null,
      status: cells[7],
    });
  });
}

function phase65PlanGraphViolations(plans) {
  const violations = [];
  const planIds = plans.map((plan) => plan.plan);
  const expectedPlanIds = Array.from({ length: 8 }, (_, index) =>
    String(index + 1).padStart(2, '0'));
  if (JSON.stringify(planIds) !== JSON.stringify(expectedPlanIds)) {
    violations.push('plan ids do not match the exact eight-plan roster');
  }
  if (JSON.stringify(plans.map((plan) => plan.wave)) !== JSON.stringify(PHASE65_EXPECTED_WAVES)) {
    violations.push('plan waves do not match the approved dependency sequence');
  }
  if (JSON.stringify(plans.flatMap((plan) => plan.tasks))
      !== JSON.stringify(PHASE65_EXPECTED_TASK_IDS)) {
    violations.push('plan task ids do not match the exact sixteen-task roster');
  }
  for (let index = 0; index < plans.length; index += 1) {
    const plan = plans[index];
    const expectedDependencies = index === 0 ? [] : [String(index).padStart(2, '0')];
    if (JSON.stringify(plan.dependencies) !== JSON.stringify(expectedDependencies)) {
      violations.push(`Plan ${plan.plan} does not retain the exact sequential dependency`);
    }
    if (plan.tasks.length !== plan.taskRecords.length
        || plan.taskRecords.some((task) => task.id === null || task.command === null)) {
      violations.push(`Plan ${plan.plan} has a task without one automated command`);
    }
    if (plan.commands.some((command) => command && /(^|&&\s*)npm --prefix mcp run build(?:\s|$)/.test(command))) {
      violations.push(`Plan ${plan.plan} contains an unwrapped MCP build`);
    }
    if (plan.requirements.length === 0
        || plan.requirements.some((requirement) => !PHASE65_EXPECTED_REQUIREMENTS.includes(requirement))) {
      violations.push(`Plan ${plan.plan} has invalid requirement ownership`);
    }
    if (plan.threats.length === 0 || plan.threats.length !== new Set(plan.threats).size) {
      violations.push(`Plan ${plan.plan} has missing or duplicate threat ownership`);
    }
  }
  const atomicPlan = plans.find((plan) => plan.plan === '05');
  if (JSON.stringify(atomicPlan?.tasks) !== JSON.stringify(['65-05-01'])) {
    violations.push('Plan 05 is not the sole atomic exposure task');
  }
  return violations;
}

function phase65ValidationViolations(source) {
  const violations = [];
  const requireContract = (condition, message) => {
    if (!condition) violations.push(message);
  };
  const { plans } = phase65PlanGraph();
  const plansById = new Map(plans.map((plan) => [plan.plan, plan]));
  const expectedRecords = plans.flatMap((plan) => plan.taskRecords.map((task) => {
    const taskIndex = PHASE65_EXPECTED_TASK_IDS.indexOf(task.id);
    return {
      ...task,
      plan: plan.plan,
      wave: plan.wave,
      requirements: PHASE65_TASK_REQUIREMENTS[taskIndex],
      threats: PHASE65_TASK_THREATS[taskIndex],
    };
  }));
  const implementationStatus = (source.match(/^implementation_status:\s*(\S+)$/m)
    || [null, null])[1];

  requireContract(/^status: approved$/m.test(source)
      && ['in_progress', 'complete'].includes(implementationStatus)
      && /^nyquist_compliant: true$/m.test(source)
      && /^wave_0_complete: true$/m.test(source)
      && /^reviewed: 2026-07-22$/m.test(source)
      && /^plan_count: 8$/m.test(source)
      && /^validation_tasks: 16$/m.test(source),
  'frontmatter records approved, current 8-plan/16-task validation');
  requireContract(!/\bTBD\b/i.test(source), 'validation contains no TBD placeholder');
  for (const violation of phase65PlanGraphViolations(plans)) violations.push(violation);

  const rows = phase65ValidationRows(source);
  requireContract(rows.length === 16, 'validation contains exactly 16 task rows');
  requireContract(new Set(rows.map((row) => row.id)).size === rows.length,
    'validation task ids are unique');
  requireContract(JSON.stringify(rows.map((row) => row.id))
      === JSON.stringify(PHASE65_EXPECTED_TASK_IDS),
  'validation task ids are complete and ordered');
  for (let index = 0; index < expectedRecords.length; index += 1) {
    const expected = expectedRecords[index];
    const row = rows[index];
    if (!row) continue;
    const plan = plansById.get(expected.plan);
    requireContract(row.cells.length === 8, `${expected.id} has exactly eight columns`);
    requireContract(row.id === expected.id && row.plan === expected.plan,
      `${expected.id} maps to its declaring plan`);
    requireContract(row.wave === expected.wave, `${expected.id} maps to its declaring wave`);
    requireContract(JSON.stringify(row.requirements) === JSON.stringify(expected.requirements),
      `${expected.id} maps every declaring requirement exactly`);
    requireContract(JSON.stringify(row.threats) === JSON.stringify(expected.threats)
        && row.threats.every((threat) => plan.threats.includes(threat)),
    `${expected.id} maps the exact approved declared threats`);
    requireContract(row.command === expected.command,
      `${expected.id} command is byte-equal to PLAN automated verification`);
    const expectedStatus = implementationStatus === 'complete' || index < 15
      ? '✅ green'
      : '⬜ pending';
    requireContract(row.status === expectedStatus,
      `${expected.id} retains the exact ${implementationStatus} evidence state`);
    requireContract(row.secureBehavior.length >= 24 && !/planned|TBD/i.test(row.secureBehavior),
      `${expected.id} retains concrete secure behavior`);
  }
  for (const plan of plans) {
    const coveredThreats = Array.from(new Set(rows
      .filter((row) => row.plan === plan.plan)
      .flatMap((row) => row.threats))).sort((left, right) => left.localeCompare(right));
    const declaredThreats = [...plan.threats].sort((left, right) => left.localeCompare(right));
    requireContract(JSON.stringify(coveredThreats) === JSON.stringify(declaredThreats),
      `Plan ${plan.plan} validation rows cover every declared threat exactly`);
  }

  const requirementSection = between(source, '## Requirement Verification', '## Decision Coverage');
  const decisionSection = between(source, '## Decision Coverage', '## UI Lock Coverage');
  const uiSection = between(source, '## UI Lock Coverage', '## Focused Command Inventory');
  const threatSection = between(source, '## Security Test Obligations', '## Manual-Only Verifications');
  const manualSection = between(source, '## Manual-Only Verifications', '## Validation Sign-Off');
  requireContract(JSON.stringify(Array.from(
    requirementSection.matchAll(/^\| (MULTI-\d{2}) \|/gm), (match) => match[1],
  )) === JSON.stringify(PHASE65_EXPECTED_REQUIREMENTS),
  'requirement table maps MULTI-04 through MULTI-06 exactly once');
  requireContract(JSON.stringify(Array.from(
    decisionSection.matchAll(/^\| (D65-\d{2})\b/gm), (match) => match[1],
  )) === JSON.stringify(PHASE65_EXPECTED_DECISIONS),
  'decision table maps D65-01 through D65-24 exactly once');
  requireContract(JSON.stringify(Array.from(
    uiSection.matchAll(/^\| (UI65-\d{2})\b/gm), (match) => match[1],
  )) === JSON.stringify(PHASE65_EXPECTED_UI_LOCKS),
  'UI table maps UI65-01 through UI65-10 exactly once');
  requireContract(JSON.stringify(Array.from(
    threatSection.matchAll(/^\| (T65-\d{2})\b/gm), (match) => match[1],
  )) === JSON.stringify(PHASE65_EXPECTED_THREATS),
  'security table maps T65-01 through T65-12 exactly once');
  requireContract(!/<threat\b[^>]*(?:severity="(?:HIGH|CRITICAL)")[^>]*disposition="(?:accept|defer)"/i
    .test(plans.map((plan) => plan.source).join('\n')),
  'no HIGH or CRITICAL plan threat is accepted or deferred');

  const manualRows = Array.from(
    manualSection.matchAll(/^\| (UAT65-\d{2}) \|[^\n]*$/gm),
    (match) => match[0].slice(1, -1).split('|').map((cell) => cell.trim()),
  );
  requireContract(JSON.stringify(manualRows.map((row) => row[0]))
      === JSON.stringify(['UAT65-01', 'UAT65-02', 'UAT65-03'])
      && manualRows.every((row) => row.length === 6
        && row[4] === '`human_needed` / `pending`'
        && row[5] === '*(empty)*'),
  'manual table retains exactly three pending evidence-empty external scenarios');
  requireContract(source.includes('Automated source/DOM assertions may protect the contract but must not change these rows to passed.'),
    'automated evidence cannot promote genuine UAT');
  if (implementationStatus === 'complete') {
    requireContract(rows.every((row) => row.status === '✅ green')
        && source.includes('All 16 implementation commands are green')
        && source.includes('**Approval:** automated validation complete; genuine external UAT remains pending.'),
    'complete prose separates deterministic evidence from genuine pending UAT');
  } else {
    requireContract(rows.slice(0, 15).every((row) => row.status === '✅ green')
        && rows[15]?.status === '⬜ pending'
        && source.includes('15/16 green; 65-08-02 pending')
        && source.includes('genuine external UAT remains pending'),
    'in-progress prose records exactly one remaining closure task');
  }

  return Object.freeze(violations);
}

function runPhase65SourceContract() {
  console.log('\n--- Phase 65 historical rendering and current Codex retirement locks ---');
  const providerPanel = read('extension/ui/providers-panel.js');
  const feed = read('extension/ui/delegation-feed.js');
  const css = read('extension/ui/sidepanel.css');
  const providerMetadata = read('extension/utils/delegation-providers.js');
  const controlPanel = read('extension/ui/control_panel.html');
  const inventory = read('mcp/src/client-inventory.ts');
  for (const copy of [
    'Included with your ChatGPT plan',
    'Billed to the API key stored by Codex; dollar amount not reported.',
  ]) {
    check(exactOccurrences(providerPanel, copy) === 0 && exactOccurrences(feed, copy) === 1,
      `active Providers hides and historical feed retains exact billing copy: ${copy}`);
  }
  check(!/_definition\([^\n]*['"]Profile['"]/.test(feed)
      && !/providerId\s*===\s*['"]codex['"]|case\s+['"]codex['"]/.test(feed),
  'shared feed has no visible Profile definition or Codex renderer branch');
  check(feed.includes("summary.billingKind !== acceptedIdentity.billingKind")
      && feed.includes('summary.usd !== null'),
  'historical Codex summaries fail closed unless billing is immutable and USD is null');
  check(/\.delegation-action\s*\{[\s\S]*?min-height:\s*44px/.test(css)
      && /\.stop-btn\[data-delegation-action="stop"\]\s*\{[\s\S]*?min-width:\s*44px[\s\S]*?min-height:\s*44px/.test(css)
      && /@media \(max-width: 350px\)[\s\S]*?\.delegation-action\s*\{[\s\S]*?min-height:\s*44px/.test(css),
  'shared delegated actions retain desktop, fixed-stop, and narrow 44px targets');
  const activeDefinitions = between(
    providerMetadata,
    'var definitions = deepFreeze([',
    '\n  ]);',
  );
  const retiredDefinitions = between(
    providerMetadata,
    'var retiredDefinitions = deepFreeze([',
    '\n  ]);',
  );
  equal(Array.from(activeDefinitions.matchAll(/^      id: '([^']+)',$/gm),
    (match) => match[1]),
  ['claude-code', 'grok-build'],
  'active browser metadata exposes exactly the two-provider roster');
  check(!activeDefinitions.includes("id: 'codex'")
      && !activeDefinitions.includes("id: 'opencode'")
      && retiredDefinitions.includes("id: 'codex'")
      && retiredDefinitions.includes("id: 'opencode'")
      && providerMetadata.includes('!Object.prototype.hasOwnProperty.call(activeById, providerId)'),
  'retired provider metadata validates history but cannot create a new active identity');
  check(!controlPanel.includes('<option value="codex">')
      && !controlPanel.includes('<option value="opencode">')
      && controlPanel.includes('id="retiredAgentProviderNotice"')
      && controlPanel.includes('Choose another provider'),
  'Autopilot selector removes retired providers and retains an explicit retirement prompt');
  check(inventory.includes("['claude-code', 'opencode', 'codex']")
      && inventory.includes("['--version']")
      && inventory.includes('maxBuffer: 65536')
      && inventory.includes('timeout: 3000'),
  'external Codex MCP inventory uses only a bounded version availability probe');
}

function runPhase65ValidationContract() {
  console.log('\n--- Phase 65 exact graph, Nyquist, decision, threat, and UI closure ---');
  check(exists(PHASE65_VALIDATION_PATH), 'Phase 65 validation artifact exists');
  if (!exists(PHASE65_VALIDATION_PATH)) return;
  const source = read(PHASE65_VALIDATION_PATH);
  const violations = phase65ValidationViolations(source);
  check(violations.length === 0,
    `Phase 65 validation satisfies every exact-map rule${violations.length ? `: ${violations.join('; ')}` : ''}`);

  if (violations.length === 0) {
    const rows = phase65ValidationRows(source);
    const firstLine = rows[0].line;
    const firstLineEnd = source.indexOf(firstLine) + firstLine.length;
    const negativeFixtures = Object.freeze({
      'missing task row': source.replace(`${firstLine}\n`, ''),
      'duplicate task row': source.slice(0, firstLineEnd)
        + `\n${firstLine}` + source.slice(firstLineEnd),
      'wrong plan': source.replace('| 65-01-01 | 01 |', '| 65-01-01 | 02 |'),
      'wrong wave': source.replace('| 65-01-01 | 01 | 1 |', '| 65-01-01 | 01 | 2 |'),
      'wrong requirement': source.replace('| MULTI-05 | T65-03,', '| MULTI-04 | T65-03,'),
      'missing threat': source.replace('T65-03, T65-09, T65-10', 'T65-03, T65-09'),
      'wrong command': source.replace(rows[0].command, 'node tests/missing-phase65-suite.test.js'),
      'wrong status': source.replace('| ✅ green |', '| ⬜ pending |'),
      'TBD placeholder': source.replace(rows[0].secureBehavior, 'TBD'),
      'missing decision': source.replace('| D65-24 ', '| D65-23 '),
      'missing UI lock': source.replace('| UI65-10 ', '| UI65-09 '),
      'missing security threat': source.replace('| T65-12 partial exposure', '| T65-11 partial exposure'),
      'promoted manual row': source.replace(
        '| `human_needed` / `pending` | *(empty)* |',
        '| `passed` / `complete` | synthetic |',
      ),
    });
    for (const [label, candidate] of Object.entries(negativeFixtures)) {
      check(phase65ValidationViolations(candidate).length > 0,
        `Phase 65 validation parser rejects ${label}`);
    }
    const { plans } = phase65PlanGraph();
    const invalidWavePlans = plans.map((plan) => (
      plan.plan === '02' ? { ...plan, wave: 1 } : plan
    ));
    check(phase65PlanGraphViolations(invalidWavePlans).length > 0,
      'Phase 65 plan parser rejects an invalid dependency wave');
  }
  runPhase65AtomicExposureContract();
  runPhase65SourceContract();
}

const sectionArgs = process.argv.slice(2);
if (sectionArgs.length > 0) {
  if (sectionArgs.length !== 2
      || sectionArgs[0] !== '--section'
      || ![
        'phase63-uat-ledger',
        'phase63-final-contract',
        'phase64-uat-ledger',
        'phase64-validation',
        'phase65-atomic-exposure',
        'phase65-uat-ledger',
        'phase65-validation',
      ].includes(sectionArgs[1])) {
    console.error('Usage: node tests/delegation-phase-contract.test.js [--section phase63-uat-ledger|phase63-final-contract|phase64-uat-ledger|phase64-validation|phase65-atomic-exposure|phase65-uat-ledger|phase65-validation]');
    process.exit(2);
  }
  if (sectionArgs[1] === 'phase65-atomic-exposure') {
    runPhase65AtomicExposureContract();
  } else if (sectionArgs[1].startsWith('phase65-')) {
    runPhase65UatLedgerContract();
    if (sectionArgs[1] === 'phase65-validation') runPhase65ValidationContract();
  } else if (sectionArgs[1].startsWith('phase64-')) {
    runPhase64UatLedgerContract();
    if (sectionArgs[1] === 'phase64-validation') {
      runPhase64WiringContract();
      runPhase64FinalContract();
    }
  } else {
    runPhase63UatLedgerContract();
    if (sectionArgs[1] === 'phase63-final-contract') runPhase63FinalContract();
  }
  const phaseLabel = sectionArgs[1].startsWith('phase65')
    ? '65'
    : sectionArgs[1].startsWith('phase64') ? '64' : '63';
  console.log(`\n=== Phase ${phaseLabel} focused contract results: ${passed} passed, ${failed} failed ===`);
  process.exit(failed > 0 ? 1 : 0);
}

runPhase63UatLedgerContract();
runPhase63FinalContract();
runPhase64UatLedgerContract();
runPhase64WiringContract();
runPhase64FinalContract();
runPhase65UatLedgerContract();
runPhase65ValidationContract();

// The live ledger is a hard prerequisite. No other contract assertion runs if
// it is absent, so the test cannot become the mechanism that silently invents it.
if (!exists(UAT_PATH)) {
  console.error(`  FAIL: ${UAT_PATH} must exist before the Phase 61 contract gate runs`);
  process.exit(1);
}

const uat = read(UAT_PATH);
const validation = read(VALIDATION_PATH);
const context = read(`${PHASE_DIR}/61-CONTEXT.md`);
const research = read(`${PHASE_DIR}/61-RESEARCH.md`);
const patterns = read(`${PHASE_DIR}/61-PATTERNS.md`);
const uiSpec = read(`${PHASE_DIR}/61-UI-SPEC.md`);
const roadmap = read('.planning/milestones/v0.9.91-ROADMAP.md');
const requirements = read('.planning/milestones/v0.9.91-REQUIREMENTS.md');
const packageJson = JSON.parse(read('package.json'));

console.log('\n--- honest milestone-end UAT prerequisite ---');

check(/^status: human_needed$/m.test(uat), 'UAT frontmatter remains human_needed');
check(/^deferred_until: milestone-end$/m.test(uat), 'UAT is deferred only to the milestone-end group');
check(/^results_recorded: false$/m.test(uat), 'UAT records no live result');
check(/^live_checks: 8$/m.test(uat), 'UAT declares the exact eight comprehensive live scenarios');
check(exactOccurrences(uat, '## Milestone-end group:') === 1, 'all Phase 61 live checks belong to one milestone-end group');
check(!/^status:\s*(?:passed|green|complete)$/im.test(uat), 'no UAT status fabricates a completed live result');
check(!/^Result:\s*\S/im.test(uat), 'no UAT result field contains fabricated evidence');

const uatMatches = Array.from(uat.matchAll(/^### \[ \] (UAT61-\d{2}) — ([^\n]+)$/gm));
equal(uatMatches.map((match) => match[1]), [
  'UAT61-01', 'UAT61-02', 'UAT61-03', 'UAT61-04',
  'UAT61-05', 'UAT61-06', 'UAT61-07', 'UAT61-08',
], 'live scenario ids are exact and unique');

for (let index = 0; index < uatMatches.length; index += 1) {
  const start = uatMatches[index].index;
  const end = index + 1 < uatMatches.length ? uatMatches[index + 1].index : uat.indexOf('\n## Gate policy', start);
  const block = uat.slice(start, end < 0 ? undefined : end);
  const id = uatMatches[index][1];
  for (const requiredLabel of [
    'Status: `human_needed` — pending',
    'Prerequisites:',
    'Safe benign fixture:',
    'Steps:',
    'Expected result:',
    'Evidence location:',
    'References:',
  ]) {
    check(block.includes(requiredLabel), `${id} contains ${requiredLabel}`);
  }
  check(/^Evidence:\s*\n\s*\nReferences:/m.test(block), `${id} keeps its evidence placeholder empty`);
  check(/^\d+\. /m.test(block), `${id} contains exact ordered steps`);
}

for (const liveCase of [
  'Consent, trust restoration, keyboard, and focus',
  'Light/dark, narrow/wide, and reduced-motion presentation',
  'Active-owned Take Control visibility and focus handoff',
  'Authenticated Claude stream, feed, and honest summary',
  'Real service-worker eviction and exact feed recovery',
  'Forty-five-minute endurance and session-storage inspection',
  'Real POSIX hold, resume, expiry, and Stop settlement',
  'Daemon crash/restart versus ordinary disconnect classification',
]) {
  check(uat.includes(liveCase), `required live case is preserved: ${liveCase}`);
}

console.log('\n--- exact 23-task validation and plan mechanics ---');

const validationRows = validation.split('\n')
  .filter((line) => /^\| 61-\d{2}-\d{2} \|/.test(line))
  .map((line) => {
    const columns = line.split('|').map((column) => column.trim());
    const commandCell = columns[8] || '';
    return {
      id: columns[1],
      plan: columns[2],
      wave: columns[3],
      requirements: columns[4],
      threats: columns[5],
      command: commandCell.startsWith('`') && commandCell.endsWith('`')
        ? commandCell.slice(1, -1) : commandCell,
      fileStatus: columns[9],
      status: columns[10],
    };
  });

equal(validationRows.map((row) => [row.id, row.command]), EXPECTED_TASKS,
  'validation enumerates exactly all 23 task ids and focused commands');
check(new Set(validationRows.map((row) => row.id)).size === 23, 'validation task ids contain no duplicate');
check(validationRows.slice(0, 21).every((row) => row.status === '✅ green'),
  'the 21 shipped implementation rows cite green command evidence');
check(validationRows.slice(21).every((row) => /pending|green/.test(row.status)),
  'Plan 08 rows remain honest while their own commands execute');

const manualCommandPatterns = [
  /claude --version/i,
  /Chrome DevTools/i,
  /45[- ]minute/i,
  /SIGSTOP|SIGCONT|taskkill/i,
  /crash.*serve|restart.*serve/i,
  /unpacked extension/i,
];
for (const row of validationRows) {
  for (const pattern of manualCommandPatterns) {
    check(!pattern.test(row.command), `${row.id} does not misclassify live work as automated: ${pattern}`);
  }
}

const planSources = [];
const planCommands = [];
const expectedTaskCounts = [3, 3, 3, 3, 3, 3, 3, 2];
const expectedWaves = [1, 1, 1, 2, 2, 3, 4, 5];
for (let planNumber = 1; planNumber <= 8; planNumber += 1) {
  const plan = String(planNumber).padStart(2, '0');
  const relativePath = `${PHASE_DIR}/61-${plan}-PLAN.md`;
  const source = read(relativePath);
  planSources.push(source);
  const taskCount = (source.match(/<task type="auto">/g) || []).length;
  const commands = Array.from(source.matchAll(/<automated>([^<]+)<\/automated>/g), (match) => decodeXml(match[1]));
  const fileBlock = (source.match(/files_modified:\n([\s\S]*?)\nautonomous:/) || [null, ''])[1];
  const files = Array.from(fileBlock.matchAll(/^  - (.+)$/gm), (match) => match[1].trim());
  const wave = Number((source.match(/^wave: (\d+)$/m) || [null, NaN])[1]);
  check(taskCount === expectedTaskCounts[planNumber - 1], `Plan ${plan} has its exact two-to-three auto tasks`);
  check(commands.length === taskCount, `Plan ${plan} gives every task exactly one focused automated command`);
  check(files.length >= 5 && files.length <= 8, `Plan ${plan} owns five-to-eight files (${files.length})`);
  check(wave === expectedWaves[planNumber - 1], `Plan ${plan} remains in dependency wave ${wave}`);
  planCommands.push(...commands);
}
equal(planCommands, EXPECTED_TASKS.map((row) => row[1]),
  'plan task commands and validation commands are byte-equal and ordered');

const criticalFileOwners = Object.freeze({
  'extension/background.js': ['06'],
  'extension/ws/mcp-bridge-client.js': ['03'],
  'extension/utils/agent-registry.js': ['04'],
  'mcp/src/agent-providers/spawn-supervisor.ts': ['05'],
  'extension/ui/sidepanel.html': ['07'],
  'extension/ui/sidepanel.js': ['07'],
  'extension/ui/sidepanel.css': ['07'],
  'package.json': ['08'],
  'extension/utils/delegation-controller.js': ['02', '06'],
});
for (const [file, expectedOwners] of Object.entries(criticalFileOwners)) {
  const owners = planSources.flatMap((source, index) => {
    const fileBlock = (source.match(/files_modified:\n([\s\S]*?)\nautonomous:/) || [null, ''])[1];
    return fileBlock.includes(`- ${file}`) ? [String(index + 1).padStart(2, '0')] : [];
  });
  equal(owners, expectedOwners, `${file} keeps its single-owner or declared sequential-owner rule`);
}
check(planSources[5].includes('  - "61-02"'), 'Plan 06 depends on controller owner Plan 02 before extending it');
check(planSources[6].includes('  - "61-06"'), 'Plan 07 UI follows the stable controller/background integration');
check(planSources[7].includes('  - "61-07"'), 'Plan 08 evidence gate follows the complete UI integration');

console.log('\n--- serial root-chain inclusion and prior-gate preservation ---');

const rootCommands = packageJson.scripts.test.split(' && ');
check(SKOPEO_ROOT_TEST_COMMANDS.length === 27,
  'the merge declares exactly 27 Skopeo-only root test steps');
for (const command of SKOPEO_ROOT_TEST_COMMANDS) {
  check(rootCommands.filter((candidate) => candidate === command).length === 1,
    `${command} appears exactly once in the merged serial root chain`);
}
for (const command of REFINEMENT_ROOT_TEST_COMMANDS) {
  check(rootCommands.filter((candidate) => candidate === command).length === 1,
    `${command} appears exactly once in the refinements root chain`);
}
for (const command of PHASE61_NEW_TEST_COMMANDS) {
  check(rootCommands.filter((candidate) => candidate === command).length === 1,
    `${command} appears exactly once in the serial root chain`);
}
const prePhase61Commands = rootCommands.filter((command) => (
  !PHASE61_NEW_TEST_COMMANDS.includes(command)
  && !PHASE62_NEW_TEST_COMMANDS.includes(command)
  && !PHASE63_NEW_TEST_COMMANDS.includes(command)
  && !PHASE64_NEW_ROOT_COMMANDS.includes(command)
  && !PHASE65_NEW_ROOT_COMMANDS.includes(command)
  && !REFINEMENT_ROOT_TEST_COMMANDS.includes(command)
  && !SKOPEO_ROOT_TEST_COMMANDS.includes(command)
));
check(digest(prePhase61Commands.join(' && ')) === PRE_PHASE61_ROOT_TEST_HASH,
  'removing the six new Phase 61 gates reproduces the exact prior serial chain');
check(rootCommands.indexOf('node tests/phase60-full-tests-harness.test.js')
  < rootCommands.indexOf('node tests/delegation-routing.test.js'),
'the fail-safe workspace harness runs before Phase 61 focused gates');
check(rootCommands.indexOf('npm --prefix mcp run build')
  < rootCommands.indexOf('node tests/delegation-event-store.test.js'),
'the MCP build runs before the delegation event-store imports generated parser modules');

console.log('\n--- roadmap goal, requirements, decisions, and threats ---');

const phaseRoadmap = between(roadmap,
  '### Phase 61: Delegation UX & SW-Eviction Persistence',
  '### Phase 62: CI Drift-Smoke Gate & Doctor Extensions');
for (const token of [
  'first-class delegation surface',
  'first-use consent gate',
  'live per-tool-call streaming feed',
  'Take control',
  'kill switch',
  'post-run usage summary',
  'chrome.storage.session',
  'every 20 s',
  'Agent offline',
  'never re-adopts',
]) {
  check(phaseRoadmap.includes(token), `roadmap Phase 61 goal/success contract retains ${token}`);
}
check((phaseRoadmap.match(/^  \d+\. /gm) || []).length === 6, 'roadmap retains exactly six observable success criteria');

const requirementIds = Array.from(requirements.matchAll(/^- \[x\] \*\*((?:UX|LIFE)-\d{2})\*\*:/gm),
  (match) => match[1]);
equal(requirementIds, [
  'UX-01', 'UX-02', 'UX-03', 'UX-04', 'UX-05', 'UX-06',
  'LIFE-01', 'LIFE-02', 'LIFE-03', 'LIFE-04',
], 'all ten Phase 61 requirements are present and complete');

const requirementEvidence = Object.freeze({
  'UX-01': [['extension/ai/engine-config.js', /delegated:\s*\{/], ['tests/delegation-routing.test.js', /exactly the fifth named execution mode/]],
  'UX-02': [['extension/ui/delegation-feed.js', /renderEntry/], ['tests/delegation-sidepanel-ui.test.js', /hostile metadata remains inert text/]],
  'UX-03': [['extension/utils/delegation-consent.js', /consumeChallenge/], ['tests/delegation-consent.test.js', /serialized concurrent consume/]],
  'UX-04': [['extension/utils/delegation-controller.js', /releasedTabCount/], ['tests/delegation-controller.test.js', /duplicate stop coalesce/]],
  'UX-05': [['extension/utils/agent-registry.js', /holdLease/], ['tests/delegation-controller.test.js', /seal every owned tab|seals every owned tab/]],
  'UX-06': [['extension/ui/delegation-feed.js', /Included in your subscription/], ['tests/delegation-event-store.test.js', /toolCalls/]],
  'LIFE-01': [['extension/utils/delegation-event-store.js', /appendBeforeFanout/], ['tests/delegation-event-store.test.js', /append returns only after the durable write resolves/]],
  'LIFE-02': [['extension/ws/mcp-bridge-client.js', /retainDelegationHeartbeat/], ['tests/mcp-bridge-client-lifecycle.test.js', /three consecutive/]],
  'LIFE-03': [['extension/utils/delegation-preflight.js', /agent_offline/], ['tests/delegation-sidepanel-ui.test.js', /Agent offline/]],
  'LIFE-04': [['mcp/src/agent-providers/runtime-files.ts', /daemon_restart_lost_run/], ['tests/delegation-controller.test.js', /disconnected reconciliation sends no status request/]],
});
for (const id of requirementIds) checkEvidence(id, requirementEvidence[id]);

const decisionIds = Array.from(context.matchAll(/\*\*D-(\d{2}):\*\*/g), (match) => `D-${match[1]}`);
equal(decisionIds, Array.from({ length: 28 }, (_, index) => `D-${String(index + 1).padStart(2, '0')}`),
  'context enumerates every decision D-01 through D-28 exactly once');

const decisionEvidence = Object.freeze({
  'D-01': [['extension/utils/delegation-preflight.js', /providerKind/]],
  'D-02': [['extension/ai/engine-config.js', /eventSilenceMs/]],
  'D-03': [['tests/mcp-bridge-background-dispatch.test.js', /agent provider branch precedes/]],
  'D-04': [['extension/utils/delegation-consent.js', /consumeChallenge/]],
  'D-05': [['tests/delegation-sidepanel-ui.test.js', /It cannot edit files, run shell commands, or fetch arbitrary URLs/]],
  'D-06': [['extension/utils/delegation-controller.js', /Background-owned delegation lifecycle authority/]],
  'D-07': [['extension/utils/delegation-event-store.js', /write-before-fanout/]],
  'D-08': [['extension/utils/delegation-event-store.js', /MAX_ENTRY_BYTES = 4 \* 1024/]],
  'D-09': [['extension/ws/mcp-bridge-client.js', /eventTail/]],
  'D-10': [['extension/utils/delegation-event-store.js', /INIT_KEYS.*TOOL_KEYS.*RETRY_KEYS/s]],
  'D-11': [['tests/delegation-sidepanel-ui.test.js', /hydrated history never reaches the live announcer/]],
  'D-12': [['tests/open-tab-background-default.test.js', /background/]],
  'D-13': [['mcp/src/agent-scope.ts', /FSB_DELEGATION_ID/]],
  'D-14': [['mcp/src/agent-providers/spawn-supervisor.ts', /SIGSTOP/]],
  'D-15': [['extension/utils/agent-registry.js', /_holdLeases/]],
  'D-16': [['tests/delegation-controller.test.js', /releasedTabCount/]],
  'D-17': [['extension/utils/agent-registry.js', /releaseDelegation/]],
  'D-18': [['extension/ui/delegation-feed.js', /billingKind === 'subscription'/]],
  'D-19': [['extension/ui/sidepanel.css', /var\(--fsb-surface-elevated\)/]],
  'D-20': [['extension/ws/mcp-bridge-client.js', /DELEGATION_HEARTBEAT_INTERVAL_MS = 20000/]],
  'D-21': [['extension/manifest.json', /"minimum_chrome_version": "116"/]],
  'D-22': [['extension/ui/sidepanel.js', /Copy doctor command/]],
  'D-23': [['mcp/src/agent-providers/runtime-files.ts', /recoveryRequired/]],
  'D-24': [['tests/delegation-controller.test.js', /without replay|no replay/i]],
  'D-25': [['.planning/milestones/v0.9.91-phases/61-delegation-ux-sw-eviction-persistence/61-HUMAN-UAT.md', /service-worker eviction/]],
  'D-26': [['tests/mcp-version-parity.test.js', /Phase 61 Chrome 116 and Phase 63 native permission boundary/]],
  'D-27': [['.planning/milestones/v0.9.91-phases/61-delegation-ux-sw-eviction-persistence/61-VALIDATION.md', /After every task commit/]],
  'D-28': [[UAT_PATH, /Every case above remains `human_needed` and pending/]],
});
for (const id of decisionIds) checkEvidence(id, decisionEvidence[id]);

const threatIds = Array.from(research.matchAll(/^\| (T61-\d{2}) /gm), (match) => match[1]);
equal(threatIds, Array.from({ length: 14 }, (_, index) => `T61-${String(index + 1).padStart(2, '0')}`),
  'research enumerates every threat T61-01 through T61-14 exactly once');

const threatEvidence = Object.freeze({
  'T61-01': [['tests/delegation-consent.test.js', /challenge_not_found/]],
  'T61-02': [['tests/delegation-routing.test.js', /unsupported_provider/]],
  'T61-03': [['tests/delegation-event-store.test.js', /append returns only after the durable write resolves/]],
  'T61-04': [['tests/delegation-event-store.test.js', /secretCanary/]],
  'T61-05': [['tests/agent-scope.test.js', /FSB_DELEGATION_ID/]],
  'T61-06': [['tests/agent-registry.test.js', /releaseDelegation/]],
  'T61-07': [['tests/mcp-spawn-supervisor.test.js', /SIGSTOP/]],
  'T61-08': [['tests/delegation-controller.test.js', /duplicate stop coalesce/]],
  'T61-09': [['tests/mcp-agent-orphan-recovery.test.js', /daemon_restart_lost_run/]],
  'T61-10': [['tests/mcp-bridge-client-lifecycle.test.js', /three consecutive/]],
  'T61-11': [['tests/delegation-sidepanel-ui.test.js', /Stop renders no terminal result before authority replies/]],
  'T61-12': [['tests/mcp-version-parity.test.js', /nativeMessaging permission appears exactly once/]],
  'T61-13': [['tests/delegation-controller.test.js', /forced module reload hydrates/]],
  'T61-14': [['tests/delegation-sidepanel-ui.test.js', /hostile metadata remains inert text/]],
});
for (const id of threatIds) checkEvidence(id, threatEvidence[id]);

console.log('\n--- closed schemas, architecture links, patterns, and pitfalls ---');

const closedSchemaEvidence = Object.freeze({
  'preflight exact provider namespace': [['extension/utils/delegation-preflight.js', /API_PROVIDER_IDS = Object\.freeze/]],
  'one-use challenge record': [['extension/utils/delegation-consent.js', /RECORD_KEYS = Object\.freeze/]],
  'ledger entry/envelope': [['extension/utils/delegation-event-store.js', /ENTRY_KEYS = \[/], ['extension/utils/delegation-event-store.js', /ENVELOPE_KEYS = \[/]],
  'typed init client profile model session allowed tools': [['extension/utils/delegation-event-store.js', /INIT_KEYS = \['allowedTools', 'client', 'model', 'profileVersion', 'sessionId'\]/]],
  'typed tool status': [['extension/utils/delegation-event-store.js', /VALID_TOOL_STATUSES = Object\.freeze/]],
  'typed retry': [['extension/utils/delegation-event-store.js', /VALID_RETRY_CLASSES = Object\.freeze/]],
  'closed terminal mapping': [['extension/utils/delegation-event-store.js', /VALID_TERMINAL_CODES = Object\.freeze/]],
  'controller snapshot': [['extension/utils/delegation-controller.js', /SNAPSHOT_VERSION = 1/]],
  'heartbeat nonce': [['extension/ws/mcp-bridge-client.js', /nonce/], ['mcp/src/bridge.ts', /mcp:pong/]],
  'registration sidecar': [['mcp/src/agent-scope.ts', /delegationId\?: string/]],
  'sealed hold lease': [['extension/utils/agent-registry.js', /_holdLeases = new Map/]],
  'strict supervisor lifecycle': [['mcp/src/agent-providers/spawn-supervisor.ts', /STATUS_PAYLOAD_KEYS = Object\.freeze\(\[\]\)/]],
  'restart disposition': [['mcp/src/agent-providers/runtime-files.ts', /RECOVERY_DISPOSITION_KEYS = Object\.freeze/]],
  'text-only feed snapshot': [['extension/ui/delegation-feed.js', /_hasExactKeys\(snapshot/], ['extension/ui/delegation-feed.js', /createTextNode/]],
});
for (const [label, rows] of Object.entries(closedSchemaEvidence)) checkEvidence(label, rows);

const auditedEventStoreSource = read('extension/utils/delegation-event-store.js');
const auditedFeedSource = read('extension/ui/delegation-feed.js');
const auditedControllerSource = read('extension/utils/delegation-controller.js');
const auditedRegistrySource = read('extension/utils/agent-registry.js');
const auditedBridgeSource = read('extension/ws/mcp-bridge-client.js');

for (const constant of [
  'MAX_ENTRIES_PER_DELEGATION = 2000',
  'MAX_ENTRY_BYTES = 4 * 1024',
  'MAX_AGGREGATE_BYTES = 6 * 1024 * 1024',
  'MAX_PRESENTATION_CHARS = 256',
  'MAX_ID_CHARS = 128',
  'MAX_TOOL_NAME_CHARS = 128',
  'MAX_ALLOWED_TOOL_CHARS = 96',
  'MAX_ALLOWED_TOOLS = 128',
  'MAX_TOOL_COUNT_ROWS = 128',
]) {
  check(auditedEventStoreSource.includes(constant), `delegation ledger retains exact bound ${constant}`);
}
for (const [source, constant] of [
  [auditedControllerSource, 'WALL_CLOCK_TIMEOUT_MS = 45 * 60 * 1000'],
  [auditedControllerSource, 'EVENT_SILENCE_TIMEOUT_MS = 120 * 1000'],
  [auditedControllerSource, 'HOLD_LEASE_MS = 5 * 60 * 1000'],
  [auditedRegistrySource, 'FSB_HOLD_LEASE_MS = 5 * 60 * 1000'],
  [auditedBridgeSource, 'DELEGATION_HEARTBEAT_INTERVAL_MS = 20000'],
  [auditedBridgeSource, 'DELEGATION_HEARTBEAT_MISS_LIMIT = 3'],
]) {
  check(source.includes(constant), `delegation lifecycle retains exact constant ${constant}`);
}

const terminalCodes = [
  'completed', 'stopped', 'cancelled', 'start_rejected', 'wall_clock_timeout',
  'event_silence_timeout', 'delegation_persistence_failed', 'delegation_quota_exceeded',
  'delegation_ledger_corrupt', 'route_lost', 'agent_offline', 'agent_unpaired',
  'unsupported_provider', 'hold_expired', 'resume_ownership_lost',
  'daemon_restart_lost_run', 'agent_protocol_drift', 'sandbox_unavailable',
  'capability_missing', 'isolation_unavailable', 'binary_changed', 'provider_error', 'tree_unsettled', 'agent_failed',
  'unknown_failure',
];
equal(extractFrozenTrueKeys(auditedEventStoreSource, 'VALID_TERMINAL_CODES'), terminalCodes,
  'persistence retains the exact closed terminal-code set');
equal(extractFrozenTrueKeys(auditedFeedSource, 'VALID_TERMINAL_CODES'), terminalCodes,
  'presentation retains the exact same closed terminal-code set');
equal(extractFrozenTrueKeys(auditedControllerSource, 'VALID_TERMINAL_CODES'), terminalCodes,
  'controller retains the exact same closed terminal-code set');

check(/var expectedInit = entry\.kind === 'init';[\s\S]*var expectedTool = entry\.kind === 'tool-call';[\s\S]*var expectedRetry = entry\.kind === 'retry';[\s\S]*var expectedMetrics = entry\.kind === 'result';/.test(auditedEventStoreSource),
  'ledger derives every typed payload slot only from the closed kind');
check(/\(entry\.init !== null\) !== expectedInit[\s\S]*\(entry\.tool !== null\) !== expectedTool[\s\S]*\(entry\.retry !== null\) !== expectedRetry[\s\S]*\(entry\.metrics !== null\) !== expectedMetrics/.test(auditedEventStoreSource),
  'ledger rejects every kind/payload exclusivity mismatch');
check(/_hasExactKeys\(value, INIT_KEYS\)/.test(auditedEventStoreSource)
  && /_hasExactKeys\(value\.client, CLIENT_KEYS\)/.test(auditedEventStoreSource)
  && /\['profileVersion', 'model', 'sessionId'\]/.test(auditedEventStoreSource)
  && /allowedTools\.length > MAX_ALLOWED_TOOLS/.test(auditedEventStoreSource),
'init client/profile/model/session/allowed-tools fields receive dedicated closed validation');
check(/_hasExactKeys\(value, TOOL_KEYS\)[\s\S]*_hasOwn\(VALID_TOOL_STATUSES, value\.status\)/.test(auditedEventStoreSource),
  'tool-call payload and status receive dedicated closed validation');
check(/_hasExactKeys\(value, RETRY_KEYS\)[\s\S]*_hasOwn\(VALID_RETRY_CLASSES, value\.class\)/.test(auditedEventStoreSource),
  'retry payload and class receive dedicated closed validation');

const architectureLinks = Object.freeze({
  'config to preflight': [['extension/config/config.js', /providerKind/], ['extension/utils/delegation-preflight.js', /agentProviderId/]],
  'background to controller': [['extension/background.js', /FsbDelegationController/]],
  'controller to persisted store': [['extension/utils/delegation-controller.js', /appendBeforeFanout/]],
  'bridge to exact daemon pong': [['extension/ws/mcp-bridge-client.js', /mcp:ping/], ['mcp/src/bridge.ts', /mcp:pong/]],
  'AgentScope to registration dispatcher': [['mcp/src/agent-scope.ts', /FSB_DELEGATION_ID/], ['extension/ws/mcp-tool-dispatcher.js', /bindRegisteredAgent/]],
  'controller to exact registry cleanup': [['extension/utils/delegation-controller.js', /releaseDelegation/], ['extension/utils/agent-registry.js', /releaseDelegation/]],
  'serve routes to one supervisor': [['mcp/src/agent-providers/serve-delegation.ts', /supervisor\.handle/], ['mcp/src/agent-providers/spawn-supervisor.ts', /delegate\.status/]],
  'recovery journal to generation status': [['mcp/src/agent-providers/runtime-files.ts', /restartLosses/], ['mcp/src/agent-providers/spawn-supervisor.ts', /restartLosses/]],
  'background retains authority-reducing trust clear': [['extension/background.js', /FSB_DELEGATION_CLEAR_TRUST/]],
  'side panel to controller snapshots': [['extension/ui/sidepanel.js', /FSB_DELEGATION_SNAPSHOT/]],
  'canonical ledger to text-only feed': [['extension/utils/delegation-event-store.js', /ENTRY_KEYS/], ['extension/ui/delegation-feed.js', /textContent/]],
});
for (const [label, rows] of Object.entries(architectureLinks)) checkEvidence(label, rows);

const researchPitfalls = [
  'Returning an immediate start acknowledgement',
  'Treating panel `confirmed: true` as consent',
  'Updating in-memory feed before storage resolves',
  'Ordinary `releaseTab` cannot model human hold',
  'Resuming the OS process before ownership restoration',
  'Releasing all current-agent tabs without a delegation mapping',
  'A socket close is not daemon restart proof',
  'One ping timer per panel/delegation',
  '`unlimitedStorage` does not remove',
  'Rehydrating chat history as a feed',
  'UI copy such as “restart daemon”',
  'Adding Phase 62/63 compatibility-matrix or native wake behavior',
];
for (const pitfall of researchPitfalls) check(research.includes(pitfall), `research pitfall remains explicit: ${pitfall}`);
check((between(research, '## Planning Traps', '## Official References').match(/^\d+\. /gm) || []).length === 12,
  'research retains exactly twelve planning traps');

const concretePatterns = [
  'Classic-script global modules',
  'Background import order is a dependency graph',
  'Pending correlation lifecycle',
  'Exact strict supervisor parsers',
  'AgentScope additive registration payload',
  'Registration stamping',
  'Registry lock, hydrate, and deadline recovery',
  'Storage envelope validation',
  'Redaction and DOM safety',
  'Existing open-tab policy',
  'Side-panel state and accessibility',
  'Same-context service-worker dispatch',
  'Test harness selection',
];
for (const pattern of concretePatterns) check(patterns.includes(pattern), `pattern map retains ${pattern}`);
check((between(patterns, '## Concrete Existing Patterns', '## Shared Patterns').match(/^### \d+\./gm) || []).length === 13,
  'pattern map retains exactly thirteen concrete implementation patterns');

console.log('\n--- UI state, copy, focus, accessibility, and responsive evidence ---');

for (const state of [
  'Ready/API provider', 'Agent ready, consent required', 'Agent trusted, preflight ready',
  'Starting', 'Running in background', 'Driven tab active', 'Human control held',
  'Stopping', 'Completed/failed/stopped', 'Offline before start',
  'Three missed heartbeats', 'Daemon restart lost run',
]) {
  check(uiSpec.includes(`| ${state} |`), `UI state matrix retains ${state}`);
}

for (const copy of [
  'Let {CLI} control this browser?',
  '{CLI} may drive FSB browser tools for this task.',
  'It cannot edit files, run shell commands, or fetch arbitrary URLs.',
  'Allow & start {CLI}',
  'Back to message',
  'Trust {CLI} for future runs',
  'Take control',
  'Resume with agent',
  'Stop agent',
  'Stopping agent…',
  'Agent offline',
  'Copy doctor command',
  'Open provider setup',
  'Agent connection lost',
  'Agent run ended after daemon restart',
  'Included in your subscription',
  'Show tool-call breakdown',
  'Not reported',
]) {
  check(uiSpec.includes(copy), `approved UI copy remains exact: ${copy}`);
}

for (const focusOrA11y of [
  'Consent activation moves focus to the consent heading',
  'Declining returns focus to the unchanged composer',
  'moves focus to `Resume with agent`',
  'aria-busy="true"',
  'role="alert"',
  'aria-live="polite"',
  'semantic `<article>`',
  'native `<details>/<summary>`',
]) {
  check(uiSpec.includes(focusOrA11y), `UI focus/a11y contract retains ${focusOrA11y}`);
}

const sidepanelCss = read('extension/ui/sidepanel.css');
check(/@media \(max-width: 350px\)/.test(sidepanelCss), 'implemented UI has the narrow breakpoint');
check(/@media \(min-width: 500px\)/.test(sidepanelCss), 'implemented UI has the wide breakpoint');
check(/\[data-theme="dark"\] \.delegation/.test(sidepanelCss), 'implemented UI uses its existing dark-theme mapping');
check(/@media \(prefers-reduced-motion: reduce\)/.test(sidepanelCss), 'implemented UI has reduced-motion handling');
check(/var\(--fsb-(?:surface|primary|success|warning|danger)/.test(sidepanelCss), 'implemented UI reuses FSB semantic tokens');

console.log('\n--- forbidden delegation authority and presentation patterns ---');

const manifest = JSON.parse(read('extension/manifest.json'));
check(
  manifest.permissions.filter((permission) => permission === 'nativeMessaging').length === 1,
  'Phase 63 adds exactly one nativeMessaging permission',
);
const extensionAuthorityScope = [
  'extension/utils/delegation-preflight.js',
  'extension/utils/delegation-consent.js',
  'extension/utils/delegation-event-store.js',
  'extension/utils/delegation-controller.js',
  'extension/ui/delegation-feed.js',
  'extension/ui/sidepanel.js',
  'extension/ui/options.js',
  'extension/ws/mcp-bridge-client.js',
].map(read).join('\n');
for (const pattern of [
  /chrome\.runtime\.(?:connectNative|sendNativeMessage)\s*\(/,
  /\brequire\(['"]child_process['"]\)/,
  /\b(?:execFile|execSync|spawn|spawnSync|fork)\s*\(/,
  /\b(?:shell|terminal):\/\//i,
]) {
  check(!pattern.test(extensionAuthorityScope), `extension delegation has no native/shell/process authority matching ${pattern}`);
}

const startFunction = extractFunction(read('extension/background.js'), 'fsbDelegationStartCommand');
check(startFunction.includes("fsbDelegationHasExactKeys(request, ['challengeId', 'task', 'type'])"),
  'start accepts only challenge id, task, and type');
check(!/confirmed|consent\s*:|trusted\s*:/.test(startFunction),
  'caller confirmation/trust booleans cannot authorize start');
check(!/fallback/i.test(read('extension/utils/delegation-preflight.js')),
  'provider preflight has no agent-to-API fallback');

const backgroundSource = read('extension/background.js');
const sidepanelSource = read('extension/ui/sidepanel.js');
const optionsSource = read('extension/ui/options.js');
const setTrustFunction = extractFunction(backgroundSource, 'fsbDelegationSetTrustCommand');
const clearTrustFunction = extractFunction(backgroundSource, 'fsbDelegationClearTrustCommand');
const sidepanelTrustFunction = extractFunction(sidepanelSource, '_allowDelegationFromConsent');
check(setTrustFunction.includes("fsbDelegationHasExactKeys(request, ['challengeId', 'providerId', 'trusted', 'type'])")
  && setTrustFunction.indexOf('fsbDelegationPreflightResult')
    < setTrustFunction.indexOf('writeTrustFromChallenge')
  && setTrustFunction.includes('trusted: true'),
'trust enable requires the exact true, provider-bound challenge after authoritative preflight');
check(!/chrome\.storage|localStorage|setTrusted\s*\(/.test(setTrustFunction),
  'trust enable cannot bypass the challenge-bound consent primitive');
check(sidepanelTrustFunction.includes("type: 'FSB_DELEGATION_SET_TRUST'")
  && sidepanelTrustFunction.indexOf('await _sendDelegationCommand')
    < sidepanelTrustFunction.indexOf('await _beginDelegationStart(null)')
  && !/FSB_DELEGATION_START[\s\S]{0,180}(?:trusted|consent)/.test(sidepanelTrustFunction),
'checked trust waits for separate background authority before a boolean-free start');
check(startFunction.indexOf('issueChallenge') < startFunction.indexOf('consumeChallenge')
  && startFunction.indexOf('consumeChallenge') < startFunction.indexOf("sendExtRequest(\n      'delegate.start'"),
'trusted and untrusted starts consume one exact task-bound challenge before transport');
check(clearTrustFunction.includes("fsbDelegationHasExactKeys(request, ['providerId', 'type'])")
  && clearTrustFunction.includes('FsbDelegationConsent.clearTrusted')
  && !/(?:issueChallenge|consumeChallenge|writeTrustFromChallenge|controller|delegate\.start)/.test(clearTrustFunction),
'background clear is the canonical Providers-only authority-reducing path');
check(!optionsSource.includes('FSB_DELEGATION_CLEAR_TRUST')
  && !/chrome\.storage|localStorage|saveSettings|markUnsavedChanges/.test(clearTrustFunction),
'compact provider settings expose no trust-mutation or direct trust-storage control');
check(/clear does not consume the fresh challenge required after trust is removed/.test(read('tests/delegation-consent.test.js'))
  && /untrusted consent mints a background challenge/.test(read('tests/mcp-bridge-background-dispatch.test.js')),
'cleared trust deterministically restores fresh consent on the next run');

const eventStoreSource = read('extension/utils/delegation-event-store.js');
const feedSource = read('extension/ui/delegation-feed.js');
check(!/raw(?:Claude|Provider|Event)|providerPayload/.test(eventStoreSource + feedSource),
  'raw provider/Claude payloads are neither persisted nor rendered');
check(!/innerHTML|insertAdjacentHTML|outerHTML/.test(feedSource),
  'delegation feed has no unsafe HTML sink');
check(/textContent/.test(feedSource) && /createTextNode/.test(feedSource),
  'delegation feed uses text-only DOM sinks');
check(!/JSON\.parse\([^\n]*(?:title|detail)|switch\s*\([^\n]*(?:title|detail)/.test(eventStoreSource + feedSource),
  'presentation title/detail fields are never parsed as authority data');
check(/VALID_TERMINAL_CODES = Object\.freeze/.test(eventStoreSource)
  && /VALID_TERMINAL_CODES = Object\.freeze/.test(feedSource),
'terminal codes are closed in both persistence and presentation');

const bridgeSource = read('extension/ws/mcp-bridge-client.js');
check(/eventTail/.test(bridgeSource) && /pending\.eventTail|eventTail =/.test(bridgeSource),
  'observer failure/order state remains per pending correlation');
check(/eventTail: Promise\.resolve\(\),\s*observerError: null/.test(bridgeSource)
  && !/this\.(?:_)?eventTail|this\.(?:_)?observerError/.test(bridgeSource),
'event ordering and observer failure have no global cross-correlation state');
check(!/chrome\.tabs\.query\(\s*\{\s*active\s*:\s*true/.test(read('extension/utils/agent-registry.js')),
  'registry never derives delegation authority from the active tab');
const takeControlFunction = extractFunction(auditedControllerSource, 'takeControl');
const sealHoldLeaseFunction = between(
  auditedRegistrySource,
  'AgentRegistry.prototype.sealHoldLease = function(input) {',
  'function canonicalLiveTabIds(value) {',
);
check(takeControlFunction.indexOf('getDelegationOwnedTabs') < takeControlFunction.indexOf('sealHoldLease')
  && /completeOwnedSet/.test(takeControlFunction)
  && /activeOwned/.test(takeControlFunction)
  && /ownedTabs: ownedTabs/.test(takeControlFunction)
  && !/ownedTabs:\s*\[\s*(?:activeTab|\{\s*tabId:\s*activeTabId)/.test(takeControlFunction),
'controller seals the complete verified ownership set rather than one active tab');
check(/canonicalOwnedTabs\(input\.ownedTabs\)/.test(sealHoldLeaseFunction)
  && /canonicalOwnedTabs\(self\.getDelegationOwnedTabs/.test(sealHoldLeaseFunction)
  && /sameOwnedTabs\(supplied, current\)/.test(sealHoldLeaseFunction)
  && /supplied\.forEach/.test(sealHoldLeaseFunction),
'registry atomically compares and leases every exact owned tab/token');

const stopDelegationFunction = extractFunction(sidepanelSource, '_stopDelegation');
check(stopDelegationFunction.includes('_renderDelegationSnapshot(response.snapshot')
  && !/(?:snapshot|_delegationUiState\.snapshot)\.state\s*=(?!=)|state:\s*['"]stopped['"]/.test(stopDelegationFunction),
'_stopDelegation renders only the authoritative response snapshot without optimistic stopped state');
check(extractFunction(sidepanelSource, '_takeDelegationControl') === ''
  && extractFunction(sidepanelSource, '_resumeDelegationControl') === ''
  && !/FSB_DELEGATION_(?:TAKE_CONTROL|RESUME)/.test(sidepanelSource),
'sidepanel has no Take/Resume UI handler or command emission');
check(extractFunction(auditedControllerSource, 'takeControl') !== ''
  && extractFunction(auditedControllerSource, 'resumeDelegation') !== ''
  && /FSB_DELEGATION_TAKE_CONTROL/.test(backgroundSource)
  && /FSB_DELEGATION_RESUME/.test(backgroundSource),
'controller and background retain internal hold/resume authority outside the sidepanel');
const runtimeUpdateFunction = extractFunction(sidepanelSource, '_handleDelegationRuntimeUpdate');
check(!/pendingTake|pendingResume/.test(runtimeUpdateFunction),
  'runtime updates have no sidepanel Take/Resume pending presentation state');
const wakeReconcileFunction = extractFunction(backgroundSource, 'fsbReconcileDelegationSnapshots');
check(/controller\.reconcile/.test(wakeReconcileFunction)
  && !/delegate\.start|runAgentLoop|spawn|replay|adopt/i.test(wakeReconcileFunction),
'worker wake observes controller status without replaying or adopting execution');

const dispatcherSource = read('extension/ws/mcp-tool-dispatcher.js');
const registerFunction = between(
  dispatcherSource,
  'async function handleAgentRegisterRoute({ payload, client, bindRegisteredAgent, authorizeDelegation } = {}) {',
  'async function handleAgentReleaseRoute({ payload } = {}) {',
);
check(registerFunction.includes('resolveDelegationRegistrationGate')
  && registerFunction.includes('await gate({ delegationId, agentId })')
  && registerFunction.includes('rollbackDelegatedAgentRegistration')
  && registerFunction.indexOf('if (!binding || binding.ok !== true)')
    < registerFunction.indexOf('stampConnectionId'),
'delegation registration is authorized and rejection is rolled back before any connection stamping');
check(/expectedRegistration/.test(auditedControllerSource)
  && /delegation_binding_rejected/.test(auditedControllerSource)
  && !/bindDelegation[\s\S]{0,180}expectedRegistration\s*=\s*true/.test(auditedControllerSource),
'controller rejects unknown/stale pre-registration instead of creating delegation authority');

check(/Automated\/source verification remains blocking now/.test(validation),
  'validation explicitly keeps deterministic failures blocking');
check(/All manual checks remain `human_needed`/.test(validation),
  'validation links all manual-only checks to the milestone-end policy');
check(validation.includes('61-HUMAN-UAT.md') || uat.includes('single v0.9.91 milestone-end execution'),
  'validation/UAT artifacts form one explicit milestone-end live ledger');

console.log('\n--- Phase 62 exact task, requirement, and ownership map ---');

const phase62Validation = read(PHASE62_VALIDATION_PATH);
const phase62Context = read(`${PHASE62_DIR}/62-CONTEXT.md`);
const phase62Research = read(`${PHASE62_DIR}/62-RESEARCH.md`);
const phase62UiSpec = read(`${PHASE62_DIR}/62-UI-SPEC.md`);
const phase62PlanSources = [];
const phase62PlanCommands = [];
const phase62TaskCounts = [3, 2, 3, 3, 3, 3];
const phase62Waves = [1, 2, 2, 3, 3, 4];
for (let planNumber = 1; planNumber <= 6; planNumber += 1) {
  const plan = String(planNumber).padStart(2, '0');
  const source = read(`${PHASE62_DIR}/62-${plan}-PLAN.md`);
  phase62PlanSources.push(source);
  const taskIds = Array.from(source.matchAll(/<name>(62-\d{2}-\d{2}):/g), (match) => match[1]);
  const commands = Array.from(source.matchAll(/<automated>([^<]+)<\/automated>/g),
    (match) => decodeXml(match[1]));
  const wave = Number((source.match(/^wave: (\d+)$/m) || [null, NaN])[1]);
  check(taskIds.length === phase62TaskCounts[planNumber - 1],
    `Phase 62 Plan ${plan} owns its exact task count`);
  check(commands.length === taskIds.length,
    `Phase 62 Plan ${plan} gives every task one focused automated command`);
  check(wave === phase62Waves[planNumber - 1],
    `Phase 62 Plan ${plan} remains in dependency wave ${wave}`);
  phase62PlanCommands.push(...commands);
}

const phase62ValidationRows = phase62Validation.split('\n')
  .filter((line) => /^\| 62-\d{2}-\d{2} \|/.test(line))
  .map((line) => {
    const columns = line.split('|').map((column) => column.trim());
    const command = Array.from(line.matchAll(/`([^`]+)`/g), (match) => match[1])
      .find((value) => /^(?:node|npm)\b/.test(value)) || '';
    return {
      id: columns[1],
      plan: columns[2],
      wave: columns[3],
      requirements: columns[4],
      threats: columns[5],
      behavior: columns[6],
      command,
    };
  });
equal(phase62ValidationRows.map((row) => [row.id, row.command]), PHASE62_EXPECTED_TASKS,
  'Phase 62 validation maps exactly all 17 task ids to their focused commands');
equal(phase62PlanCommands, PHASE62_EXPECTED_TASKS.map((row) => row[1]),
  'Phase 62 plan commands and validation commands are byte-equal and ordered');
check(new Set(phase62ValidationRows.map((row) => row.id)).size === 17,
  'Phase 62 task ids are unique');
check(phase62ValidationRows.every((row) => row.requirements.includes('DRIFT-')
  && row.threats.includes('T62-') && row.behavior.length >= 40),
'every Phase 62 task has explicit requirement, threat, and secure-behavior ownership');

const phase62CriticalOwners = Object.freeze({
  'mcp/src/agent-providers/compatibility.ts': ['01', '03'],
  '.github/workflows/ci.yml': ['01'],
  'mcp/src/diagnostics.ts': ['02'],
  'mcp/src/index.ts': ['02'],
  'mcp/src/agent-providers/serve-delegation.ts': ['03'],
  'extension/utils/mcp-agent-providers.js': ['03'],
  'extension/utils/agent-protocol-drift-diagnostics.js': ['04'],
  'mcp/src/agent-providers/spawn-supervisor.ts': ['04'],
  'extension/ui/providers-panel.js': ['05'],
  'extension/ui/options.js': ['05'],
  'package.json': ['06'],
  'tests/delegation-phase-contract.test.js': ['06'],
});
for (const [file, expectedOwners] of Object.entries(phase62CriticalOwners)) {
  const owners = phase62PlanSources.flatMap((source, index) => {
    const fileBlock = (source.match(/files_modified:\n([\s\S]*?)\nautonomous:/) || [null, ''])[1];
    return fileBlock.includes(`- ${file}`) ? [String(index + 1).padStart(2, '0')] : [];
  });
  equal(owners, expectedOwners, `${file} keeps its declared Phase 62 owner sequence`);
}
const phase62UatOwners = phase62PlanSources.flatMap((source, index) => {
  const fileBlock = (source.match(/files_modified:\n([\s\S]*?)\nautonomous:/) || [null, ''])[1];
  return fileBlock.split('\n').some((line) => line.trim() === '- .planning/phases/62-ci-drift-smoke-gate-doctor-extensions/62-HUMAN-UAT.md')
    ? [String(index + 1).padStart(2, '0')] : [];
});
equal(phase62UatOwners, ['06'],
  'Plan 06, not the Providers implementation plan, exclusively owns final UAT closure');

const phase62RequirementIds = Array.from(
  requirements.matchAll(/^- \[[ x]\] \*\*(DRIFT-\d{2})\*\*:/gm),
  (match) => match[1],
);
equal(phase62RequirementIds, ['DRIFT-01', 'DRIFT-02', 'DRIFT-03', 'DRIFT-04'],
  'all four Phase 62 requirements remain explicit and uniquely mapped');
const phase62ThreatIds = Array.from(
  phase62Validation.matchAll(/^\| (T62-\d{2}) \|/gm),
  (match) => match[1],
);
equal(phase62ThreatIds, Array.from({ length: 8 }, (_, index) => `T62-${String(index + 1).padStart(2, '0')}`),
  'validation enumerates every threat T62-01 through T62-08 exactly once');

const phase62RequirementEvidence = Object.freeze({
  'DRIFT-01': [['tests/mcp-agent-drift-smoke.test.js', /registry\.ids\(\)/], ['.github/workflows/ci.yml', /Phase 62 adapter drift smoke/]],
  'DRIFT-02': [['mcp/src/diagnostics.ts', /adapterDiagnostics/], ['mcp/src/index.ts', /Adapter compatibility/]],
  'DRIFT-03': [['extension/utils/agent-protocol-drift-diagnostics.js', /REPORT_WINDOW_MS = 10000/], ['mcp/src/agent-providers/spawn-supervisor.ts', /agent_protocol_drift/]],
  'DRIFT-04': [['mcp/src/agent-providers/compatibility.ts', /ADAPTER_COMPATIBILITY_MATRIX/], ['extension/ui/providers-panel.js', /COMPATIBILITY_SUPPORTED_MODEL/]],
});
for (const id of phase62RequirementIds) checkEvidence(id, phase62RequirementEvidence[id]);

const phase62ThreatEvidence = Object.freeze({
  'T62-01': [['mcp/src/agent-providers/compatibility.ts', /parseAdapterCompatibilityMatrix/]],
  'T62-02': [['tests/mcp-agent-drift-smoke.test.js', /function assertProductionRoster\(/]],
  'T62-03': [['tests/mcp-diagnostics-status.test.js', /sharedSecretPresent/]],
  'T62-04': [['tests/mcp-version-parity.test.js', /doctor text and JSON modes consume the same collected snapshot/]],
  'T62-05': [['mcp/src/agent-providers/serve-delegation.ts', /adapter\.compatibility/]],
  'T62-06': [['tests/providers-panel-ui.test.js', /compatibility-badge/]],
  'T62-07': [['extension/utils/agent-protocol-drift-diagnostics.js', /REQUIRED_KEYS\s*=\s*Object\.freeze\(\[\s*'adapterId',\s*'profileVersion',\s*'reason',\s*'expected',\s*'eventIndex',\s*'issuePaths',?\s*\]\)/]],
  'T62-08': [['extension/background.js', /FSB_AGENT_PROTOCOL_DRIFT_SEEN_LIMIT = 512/]],
});
for (const id of phase62ThreatIds) checkEvidence(id, phase62ThreatEvidence[id]);

console.log('\n--- Phase 62 canonical matrix, fixture, CI, and root gate ---');

const compatibilitySource = read('mcp/src/agent-providers/compatibility.ts');
const compatibilityStatusesBlock = between(
  compatibilitySource,
  'export const COMPATIBILITY_STATUSES',
  'export const COMPATIBILITY_REASONS',
);
const compatibilityReasonsBlock = between(
  compatibilitySource,
  'export const COMPATIBILITY_REASONS',
  'const MATRIX_KEYS',
);
equal(Array.from(compatibilityStatusesBlock.matchAll(/'([^']+)'/g), (match) => match[1]),
  ['supported', 'degraded', 'unsupported'],
  'canonical compatibility statuses are the exact closed three-value set');
equal(Array.from(compatibilityReasonsBlock.matchAll(/'([^']+)'/g), (match) => match[1]), [
  'within_tested_range', 'capability_verified', 'capability_unverified',
  'capability_missing', 'isolation_unavailable', 'sandbox_unavailable', 'agent_protocol_drift',
  'binary_changed', 'adapter_unavailable', 'version_unsupported',
  'newer_than_tested_range', 'evidence_stale',
  'binary_not_found', 'version_missing', 'version_malformed', 'below_minimum',
  'wrong_major', 'adapter_unshipped', 'matrix_invalid',
], 'canonical compatibility reasons retain the exact closed version and capability verdict set');

const rawCompatibilityMatrix = between(
  compatibilitySource,
  'const RAW_ADAPTER_COMPATIBILITY_MATRIX',
  'const parsedMatrix',
);
equal(Array.from(rawCompatibilityMatrix.matchAll(/adapterId:\s*'([^']+)'/g), (match) => match[1]),
  ['claude-code', 'grok-build'],
  'the canonical matrix has the exact Claude Code/Grok Build production order');
for (const exactMatrixToken of [
  'schemaVersion: 1',
  "profileVersion: '2.1.177'",
  "minimumVersion: '2.1.177'",
  "testedThroughVersion: '2.1.177'",
  'supportedMajor: 2',
  "fixtureManifest: 'tests/fixtures/agent-streams/claude-code-2.1.177/manifest.json'",
  "requiredInitFields: ['type', 'subtype', 'session_id', 'tools', 'mcp_servers']",
  "requiredResultFields: ['type', 'subtype', 'session_id', 'is_error']",
]) {
  check(rawCompatibilityMatrix.includes(exactMatrixToken),
    `canonical Claude row retains ${exactMatrixToken}`);
}
check(!rawCompatibilityMatrix.includes("adapterId: 'codex'")
    && !rawCompatibilityMatrix.includes('codex-0.142.5')
    && !rawCompatibilityMatrix.includes("adapterId: 'opencode'")
    && !rawCompatibilityMatrix.includes('opencode-1.14.25'),
  'the canonical matrix contains no retired provider row or fixture');
for (const exactGrokMatrixToken of [
  "displayLabel: 'Grok Build'",
  "profileVersion: 'grok-acp-v1'",
  "minimumVersion: '1.0.4'",
  "testedThroughVersion: '1.0.62'",
  "fixtureManifest: 'tests/fixtures/agent-streams/grok-build-1.0.62/manifest.json'",
  "'agentCapabilities.mcpCapabilities.http'",
  "'agentCapabilities.sessionCapabilities.close'",
  "requiredResultFields: ['stopReason']",
]) {
  check(rawCompatibilityMatrix.includes(exactGrokMatrixToken),
    `canonical Grok Build row retains ${exactGrokMatrixToken}`);
}
check(/compareVersions\(version, minimum\) < 0[\s\S]*'below_minimum'[\s\S]*compareVersions\(version, testedThrough\) > 0[\s\S]*'degraded'[\s\S]*'newer_than_tested_range'[\s\S]*'supported'[\s\S]*'within_tested_range'/.test(compatibilitySource),
  'canonical classifier keeps inclusive tested bounds and same-major newer degradation');

const fixtureManifest = JSON.parse(read(
  'tests/fixtures/agent-streams/claude-code-2.1.177/manifest.json',
));
equal({
  schemaVersion: fixtureManifest.schemaVersion,
  fixture: fixtureManifest.fixture,
  profileVersion: fixtureManifest.profileVersion,
  provenance: fixtureManifest.provenance,
  liveCapturePending: fixtureManifest.liveCapturePending,
  recordedProvenanceStatus: fixtureManifest.recordedProvenanceStatus,
  sanitized: fixtureManifest.sanitized,
}, {
  schemaVersion: 1,
  fixture: 'contract-stream.jsonl',
  profileVersion: '2.1.177',
  provenance: 'schema-derived-contract',
  liveCapturePending: true,
  recordedProvenanceStatus: 'human_needed',
  sanitized: true,
}, 'fixture provenance remains schema-derived, sanitized, and pending genuine capture');
equal(fixtureManifest.expectedSequence, [
  'init', 'assistant', 'tool_use', 'assistant_delta',
  'user', 'tool_result', 'retry', 'result',
], 'fixture and matrix retain the exact normalized sequence');

const driftSmokeSource = read('tests/mcp-agent-drift-smoke.test.js');
const driftFixtureContracts = between(
  driftSmokeSource,
  'const FIXTURE_CONTRACTS = deepFreeze({',
  '\n});\n\nfunction clone',
);
equal(Array.from(
  driftFixtureContracts.matchAll(/^  (?:'([^']+)'|([a-z][a-z0-9-]*)):\s*\{$/gm),
  (match) => match[1] || match[2],
), ['claude-code'],
  'drift smoke JSONL parser-contract table remains the exact active JSONL roster');
equal(Array.from(
  driftFixtureContracts.matchAll(
    /^    adapterId: '([^']+)',\n    directory: '([^']+)',\n    parserModule: '([^']+)',\n    parserExport: '([^']+)',/gm,
  ),
  (match) => match.slice(1),
), [
  ['claude-code', 'claude-code-2.1.177', 'claude-stream.js', 'parseClaudeEvents'],
], 'each adapter-native fixture points at its exact compiled production parser export');
check(exactOccurrences(driftFixtureContracts, 'requiredInitFields:') === 1
  && exactOccurrences(driftFixtureContracts, 'requiredTerminalFields:') === 1,
  'the closed JSONL fixture contract declares native init and terminal field requirements');
check(/for \(const field of contract\.requiredInitFields\) \{\s*assert\.ok\(hasPath\(nativeInit\[0\], field\)/.test(driftSmokeSource)
  && /for \(const field of contract\.requiredTerminalFields\) \{\s*assert\.ok\(hasPath\(nativeTerminal\[0\], field\)/.test(driftSmokeSource),
  'drift smoke validates every declared dotted native init and terminal field');

const productionRosterSource = extractFunction(driftSmokeSource, 'assertProductionRoster');
for (const productionRosterToken of [
  "assert.deepEqual(matrixIds, sortedRegistryIds, 'registry and matrix adapter rosters agree')",
  "assert.equal(new Set(matrixIds).size, matrixIds.length, 'matrix adapter ids are unique')",
  'Object.keys(FIXTURE_CONTRACTS)',
  "'JSONL parser-contract roster excludes the supervisor-owned Grok ACP transport'",
  "assert.deepEqual(matrixFixtures, registeredFixtures, 'registered matrix fixtures agree')",
]) {
  check(productionRosterSource.includes(productionRosterToken),
    `production roster keeps its registry/matrix/fixture bijection: ${productionRosterToken}`);
}
for (const atomicProductionExposureToken of [
  "const exactProductionIds = ['claude-code', 'grok-build'];",
  'assertProductionRoster(registryIds, matrixRows, registry);',
  "assert.deepEqual(registryIds, exactProductionIds, 'production registry order is exact')",
  "assert.deepEqual(rows.map((row) => row.adapterId), exactProductionIds, 'matrix order is exact')",
  "assert.deepEqual(productionAdapterIds, exactProductionIds, 'production adapter roster is exact')",
  "assert.ok(registry.require('grok-build'));",
  "assert.throws(() => registry.require('opencode'), /Unknown adapter id/);",
  "assert.throws(() => registry.require('codex'), /Unknown adapter id/);",
  "assert.throws(() => registry.require('foreign'), /Unknown adapter id/);",
  "'fixture roster covers both active delegated providers',",
]) {
  check(driftSmokeSource.includes(atomicProductionExposureToken),
    `production exposure retains its exact atomic roster boundary: ${atomicProductionExposureToken}`);
}

const loadParserSource = extractFunction(driftSmokeSource, 'loadParser');
for (const productionParserToken of [
  'path.join(buildRoot, contract.parserModule)',
  'await import(pathToFileURL(modulePath).href)',
  'productionModule[contract.parserExport]',
  'registry.require(contract.adapterId).parseEvents',
]) {
  check(loadParserSource.includes(productionParserToken),
    `drift smoke loads production parser evidence: ${productionParserToken}`);
}
check(!loadParserSource.includes("contract.adapterId === 'claude-code'")
  && exactOccurrences(loadParserSource, 'registry.require(contract.adapterId).parseEvents') === 1
  && /return registeredParser;/.test(loadParserSource),
  'the production fixture replays only through its exact registered adapter parser');
check(/Offline adapter-native fixture drift gate\.[\s\S]*only compiled[\s\S]*production parsers over committed synthetic streams; it never invokes a[\s\S]*provider binary, account, browser, or network\./.test(driftSmokeSource),
  'drift smoke declares its committed-fixture-only offline authority boundary');
check(!/child_process|execFile|spawnSync|fetch\s*\(|new WebSocket|claude\s+--/.test(driftSmokeSource),
  'offline drift smoke invokes no live binary, process, network, browser, or account path');

const driftCiAssertionSource = extractFunction(driftSmokeSource, 'assertCiEntry');
check(driftCiAssertionSource.includes('ci.match(/name: Phase 62 adapter drift smoke/g)')
  && driftCiAssertionSource.includes('ci.match(/run: node tests\\/mcp-agent-drift-smoke\\.test\\.js/g)')
  && exactOccurrences(driftSmokeSource, 'assertCiEntry();') === 1,
  'generalized drift smoke self-pins the single existing Phase 62 CI name and exact direct invocation');

const ciSource = read('.github/workflows/ci.yml');
check(exactOccurrences(ciSource, 'name: Phase 62 adapter drift smoke') === 1,
  'CI contains exactly one named Phase 62 drift step');
check(exactOccurrences(ciSource, 'run: node tests/mcp-agent-drift-smoke.test.js') === 1,
  'CI invokes the exact direct generalized drift harness once');
for (const command of PHASE62_NEW_TEST_COMMANDS) {
  check(rootCommands.filter((candidate) => candidate === command).length === 1,
    `${command} appears exactly once in the serial root chain`);
}
const prePhase62Commands = rootCommands.filter((command) => (
  !PHASE62_NEW_TEST_COMMANDS.includes(command)
  && !PHASE63_NEW_TEST_COMMANDS.includes(command)
  && !PHASE64_NEW_ROOT_COMMANDS.includes(command)
  && !PHASE65_NEW_ROOT_COMMANDS.includes(command)
  && !REFINEMENT_ROOT_TEST_COMMANDS.includes(command)
  && !SKOPEO_ROOT_TEST_COMMANDS.includes(command)
));
check(digest(prePhase62Commands.join(' && ')) === PRE_PHASE62_ROOT_TEST_HASH,
  'removing the three Phase 62 gates reproduces the exact prior serial chain');
check(rootCommands.filter((command) => command === 'npm --prefix mcp run build').length === 1,
  'root tests retain one MCP build boundary');
check(rootCommands.indexOf('npm --prefix mcp run build')
  < rootCommands.indexOf('node tests/mcp-adapter-compatibility.test.js')
  && rootCommands.indexOf('npm --prefix mcp run build')
    < rootCommands.indexOf('node tests/mcp-agent-drift-smoke.test.js'),
'MCP compatibility and parser drift gates remain after the existing build boundary');
check(rootCommands.indexOf('node tests/mcp-bridge-background-dispatch.test.js')
  < rootCommands.indexOf('node tests/agent-protocol-drift-diagnostics.test.js'),
'extension drift diagnostics stays beside the background diagnostics contract');
check(!packageJson.scripts.test.includes('scripts/run-phase60-full-tests.mjs'),
  'the guarded full-suite runner is not nested into the root test chain');

console.log('\n--- Phase 63 focused, root, CI, and authority boundaries ---');

const phase63FocusedSource = read('scripts/run-phase63-focused-tests.mjs');
const mcpPackageJson = JSON.parse(read('mcp/package.json'));
for (const command of PHASE63_NEW_TEST_COMMANDS) {
  check(rootCommands.filter((candidate) => candidate === command).length === 1,
    `${command} appears exactly once in the serial root chain`);
}
const phase63RootIndexes = PHASE63_NEW_TEST_COMMANDS.map((command) => rootCommands.indexOf(command));
const phase63BuildIndex = rootCommands.indexOf('npm --prefix mcp run build');
const firstDependentMcpIndex = rootCommands.indexOf('node tests/mcp-bridge-client-lifecycle.test.js');
check(phase63BuildIndex >= 0
  && phase63RootIndexes.every((index) => index > phase63BuildIndex && index < firstDependentMcpIndex)
  && phase63RootIndexes.every((index, position) => position === 0 || index > phase63RootIndexes[position - 1]),
'all six Phase 63 root gates occupy one ordered slot after build and before dependent seams');
check(exactOccurrences(ciSource, 'name: Phase 65 agent provider contract (sole Linux root invocation)') === 1
  && exactOccurrences(ciSource, 'run: npm test') === 1
  && !ciSource.includes('run: node scripts/run-phase63-focused-tests.mjs'),
'CI source-pins the sole Linux root invocation without a duplicate focused run');
for (const retainedCiToken of [
  'native-host-windows:',
  'runtime-payload:',
  'mcp/native-host/bin/win32-x64/fsb-native-host.exe',
  'mcp/native-host/bin/win32-arm64/fsb-native-host.exe',
  'node tests/mcp-native-host-packaging.test.js --section workflow-and-pack',
]) {
  check(ciSource.includes(retainedCiToken), `CI retains required Phase 63 artifact gate: ${retainedCiToken}`);
}

check(exactOccurrences(mcpPackageJson.scripts.prebuild,
  'verify-native-host-boundary.mjs --source') === 1
  && exactOccurrences(mcpPackageJson.scripts.build,
    'verify-native-host-boundary.mjs --compiled') === 1,
'the one MCP build owns exactly one source and one compiled native-host boundary pass');
check(!packageJson.scripts.test.includes('verify-native-host-boundary.mjs')
  && !phase63FocusedSource.includes("['node', 'scripts/verify-native-host-boundary.mjs'")
  && !phase63FocusedSource.includes("['node', 'scripts/verify-native-host-boundary.mjs', '--all'")
  && !PHASE63_NEW_TEST_COMMANDS.some((command) => /(?:--all|verify-native-host-boundary)/.test(command)),
'root and focused chains add no default or all-mode native-host boundary invocation');
check(exactOccurrences(phase63FocusedSource, "innerWrapperPath,\n    '--commands-json'") === 1
  && !phase63FocusedSource.includes('npm --prefix mcp run build &&'),
'focused runner delegates one closed command sequence to the preserving MCP builder');
for (const orderedFocusedSeam of [
  "['node', 'tests/native-host-background-wake.test.js']",
  "['node', 'tests/mcp-bridge-background-dispatch.test.js']",
  "['node', 'tests/mcp-diagnostics-status.test.js']",
  "['node', 'tests/mcp-install-platforms.test.js']",
  "['node', 'tests/delegation-sidepanel-ui.test.js']",
  "['node', 'tests/mcp-bridge-topology.test.js']",
  "['node', 'tests/mcp-version-parity.test.js']",
  "['node', 'tests/delegation-phase-contract.test.js']",
]) {
  check(phase63FocusedSource.includes(orderedFocusedSeam),
    `focused runner retains required seam: ${orderedFocusedSeam}`);
}

const phase63RequirementIds = Array.from(
  requirements.matchAll(/^- \[x\] \*\*(NATIVE-\d{2})\*\*:/gm),
  (match) => match[1],
);
equal(phase63RequirementIds, ['NATIVE-01', 'NATIVE-02', 'NATIVE-03', 'NATIVE-04'],
  'all four Phase 63 native requirements remain present and complete');

const nativeBoundarySource = read('scripts/verify-native-host-boundary.mjs');
const nativeEntrySource = read('mcp/src/native-host/entry.ts');
const nativePlatformSource = read('mcp/src/native-host/platform.ts');
const nativeDaemonSource = read('mcp/src/native-host/daemon.ts');
const nativeInstallSource = read('mcp/src/native-host-install/index.ts');
const nativeWakeSource = read('extension/utils/native-host-wake.js');
const backgroundSource63 = read('extension/background.js');
const sidepanelSource63 = read('extension/ui/sidepanel.js');
const bridgeSource63 = read('extension/ws/mcp-bridge-client.js');

for (const boundaryToken of [
  "'constants.ts'",
  "'daemon.ts'",
  "'entry.ts'",
  "'index.ts'",
  "'platform.ts'",
  "'protocol.ts'",
  "'runtime-layout.ts'",
  'agent-provider authority',
  'task or prompt authority',
  'session credential authority',
  'historical native IPC authority',
  'exact serve argv tuple is not uniquely pinned',
]) {
  check(nativeBoundarySource.includes(boundaryToken),
    `native authority boundary retains ${boundaryToken}`);
}
check(exactOccurrences(nativePlatformSource, "from 'node:child_process'") === 1
  && exactOccurrences(nativePlatformSource, 'spawnChild(command, [...argv], options)') === 1
  && !/\b(?:exec|execSync|execFile|execFileSync|fork|spawnSync)\s*\(/.test(nativePlatformSource),
'platform owns one injected child-process edge and no alternate process authority');
check(nativeDaemonSource.includes("runtime.absoluteStableBuildIndex,\n    'serve',\n    '--host',\n    '127.0.0.1',\n    '--port',\n    String(NATIVE_HOST_SERVICE_PORT)")
  && nativeDaemonSource.includes('shell: false')
  && !/process\.kill|\.kill\s*\(|SIGTERM|SIGKILL/.test(nativeDaemonSource),
'daemon retains the exact shell-free serve tuple and no process-kill authority');
for (const forbiddenHostAuthority of [
  /agent-providers|spawn-supervisor/,
  /delegate\.start|delegation-task/,
  /bridge-auth|session-secret/,
  /native-host-install|diagnostics/,
]) {
  check(!forbiddenHostAuthority.test(nativeEntrySource),
    `one-shot host entry excludes authority matching ${forbiddenHostAuthority}`);
}
check(/installNativeHost[\s\S]*uninstallNativeHost/.test(nativeInstallSource)
  && /registration[\s\S]*runtime|runtime[\s\S]*registration/.test(nativeInstallSource),
'native installer source owns both exact registration and runtime lifecycle paths');

check(backgroundSource63.includes("importScripts('utils/native-host-wake.js')")
  && backgroundSource63.includes('fsbEnsureAgentBridgeReady')
  && backgroundSource63.includes('fsbEnsureConfiguredAgentBridgeReady')
  && backgroundSource63.includes("'provider.test-connection'"),
'background owns automatic bridge bootstrap for preflight and connection tests');
check(nativeWakeSource.includes('runtime.connectNative(NATIVE_HOST_NAME)')
  && nativeWakeSource.includes('runtime.sendNativeMessage(')
  && nativeWakeSource.includes("action: 'wake'")
  && nativeWakeSource.includes("action: 'bootstrap'")
  && !/delegate|task|prompt|provider\.test-connection|chrome\.storage|console\./i.test(nativeWakeSource),
'native helper exposes only bounded wake and bootstrap transport authority');
for (const browserAuthorityPattern of [
  /chrome\.runtime\.(?:connectNative|sendNativeMessage)\s*\(/,
  /\bNATIVE_HOST_NAME\b/,
  /\bnativeMessaging\b/,
]) {
  check(!browserAuthorityPattern.test(sidepanelSource63)
    && !browserAuthorityPattern.test(bridgeSource63),
  `side panel and bridge retain no native authority matching ${browserAuthorityPattern}`);
}
for (const channelCommand of [
  'node tests/mcp-reverse-channel-contract.test.js',
  'node tests/mcp-bridge-auth.test.js',
  'node tests/mcp-bridge-topology.test.js',
]) {
  check(rootCommands.filter((candidate) => candidate === channelCommand).length === 1,
    `Phase 59 channel gate remains exact in root tests: ${channelCommand}`);
}
check(read('mcp/src/bridge.ts').includes('state.allowedExtensionOrigin === metadata.browserOrigin')
  && read('mcp/src/bridge.ts').includes('state.sessionId === metadata.sessionId')
  && read('mcp/src/bridge-auth.ts').includes('timingSafeEqual(expected, candidate)'),
'Phase 59 Origin, session, and credential gates remain mechanically present');

console.log('\n--- Phase 62 doctor, authenticated projection, and durable freshness ---');

const diagnosticsSource = read('mcp/src/diagnostics.ts');
const indexSource = read('mcp/src/index.ts');
const doctorRowType = (diagnosticsSource.match(
  /export type AdapterDoctorRow = Readonly<\{([\s\S]*?)\}>;/,
) || [null, ''])[1];
equal(Array.from(doctorRowType.matchAll(/^\s{2}([A-Za-z][A-Za-z0-9]+):/gm), (match) => match[1]), [
  'adapterId', 'displayLabel', 'binaryPath', 'detectedVersion',
  'compatibilityStatus', 'compatibilityReason', 'authState', 'profileVersion',
], 'local doctor adapter rows retain their exact eight fields');
const bridgeAuthType = (diagnosticsSource.match(
  /export type BridgeAuthDoctorMetadata = Readonly<\{([\s\S]*?)\}>;/,
) || [null, ''])[1];
equal(Array.from(bridgeAuthType.matchAll(/^\s{2}([A-Za-z][A-Za-z0-9]+):/gm), (match) => match[1]), [
  'sharedSecretPresent', 'secretRotatedAt', 'secretRotationAgeMs',
], 'doctor bridge-auth projection retains exactly three safe metadata fields');

const doctorCollectorSource = between(
  diagnosticsSource,
  'async function collectAdapterDoctorRows',
  'function projectBridgeAuthMetadata',
);
for (const doctorToken of [
  'registryIds = denseStringArray(idsMethod.call(registry))',
  'const adapter = requireMethod.call(registry, contract.adapterId)',
  'detection = await detectMethod.call(adapter)',
  'classifyAdapterDetectionCompatibility(contract.adapterId, detection)',
  "authState: compatibility.status === 'unsupported' ? 'unknown' : normalized.authState",
]) {
  check(doctorCollectorSource.includes(doctorToken),
    `doctor collection remains local and canonical: ${doctorToken}`);
}
check(!/process\.env|providerConfig|browser|chrome\.|\.connect\s*\(|\.start\s*\(/.test(doctorCollectorSource),
  'doctor adapter collection has no account inference, browser, or start authority');
const runDoctorSource = extractFunction(indexSource, 'runDoctor');
check(exactOccurrences(runDoctorSource, 'collectBridgeDiagnostics(') === 1
  && runDoctorSource.includes('JSON.stringify(diagnostics, null, 2)')
  && runDoctorSource.includes('formatDoctor(diagnostics)'),
'doctor text and JSON modes project one collected snapshot');
check(runDoctorSource.includes("diagnostics.diagnosticLayer === 'healthy' ? 0 : 1"),
  'doctor preserves historical healthy/unhealthy exit semantics');
check(indexSource.includes("lines.push('  Auth: Not reported')"),
  'human doctor keeps Claude auth exactly Not reported');
const doctorDiagnosticsTest = read('tests/mcp-diagnostics-status.test.js');
check(doctorDiagnosticsTest.includes('function makeOfflineBridge()')
  && doctorDiagnosticsTest.includes('offlineSnapshot = await diagnostics.collectBridgeDiagnostics(')
  && doctorDiagnosticsTest.includes("offline bridge keeps historical diagnostic-layer precedence")
  && doctorDiagnosticsTest.includes('injected clock controls the deterministic snapshot timestamp'),
  'doctor offline behavior remains deterministically covered');

const serveDelegationSource = read('mcp/src/agent-providers/serve-delegation.ts');
const compatibilityRouteSource = between(
  serveDelegationSource,
  'const handleExtRequest: ExtRequestHandler',
  'const bridge = dependencies.createBridge',
);
check(compatibilityRouteSource.includes("request.method === 'adapter.compatibility'")
  && compatibilityRouteSource.includes('isExactEmptyPayload(request.payload)')
  && compatibilityRouteSource.includes('collectCompatibilitySnapshot')
  && compatibilityRouteSource.indexOf("request.method === 'adapter.compatibility'")
    < compatibilityRouteSource.indexOf('return supervisor.handleExtRequest'),
'adapter.compatibility is a separate exact-empty-payload read before lifecycle authority');
const extensionBridgeSource = read('extension/ws/mcp-bridge-client.js');
const compatibilityRequestSource = between(
  extensionBridgeSource,
  '  requestAdapterCompatibility() {',
  '  _handleExtFrame(msg) {',
);
check(compatibilityRequestSource.includes("this._pairingStatus !== 'paired'")
  && compatibilityRequestSource.includes("sendExtRequest('adapter.compatibility', {}, { timeout: ADAPTER_COMPATIBILITY_REQUEST_TIMEOUT_MS })"),
'extension requests compatibility only over the paired authenticated route with exact {}');
check(extensionBridgeSource.includes('const ADAPTER_COMPATIBILITY_REQUEST_TIMEOUT_MS = 5000;'),
  'compatibility requests retain the bounded five-second timeout');
for (const forbiddenProjectionField of [
  'sessionSecret', 'sessionId', 'fingerprint', 'protocolToken', 'task', 'prompt',
  'binaryPath', 'realPath', 'providerOutput', 'environment',
]) {
  check(!compatibilityRouteSource.includes(forbiddenProjectionField),
    `daemon compatibility projection excludes ${forbiddenProjectionField}`);
}

const providerStorageSource = read('extension/utils/mcp-agent-providers.js');
check(providerStorageSource.includes("var FSB_AGENT_COMPATIBILITY_MAX_AGE_MS = 15 * 60 * 1000;")
  && providerStorageSource.includes("var FSB_COMPATIBILITY_SNAPSHOT_KEYS = ['schemaVersion', 'checkedAt', 'adapters'];")
  && /var FSB_COMPATIBILITY_ROW_KEYS = \[\s*'adapterId', 'displayLabel', 'status', 'reason', 'authState'\s*\];/.test(providerStorageSource)
  && providerStorageSource.includes('if (record.schemaVersion !== 2) return null;')
  && providerStorageSource.includes("var FSB_LEGACY_COMPATIBILITY_ROSTER = Object.freeze(['claude-code', 'opencode']);"),
'browser storage pins the exact safe schema-v2/auth row, legacy-v1 boundary, and freshness interval');
const replaceCompatibilitySource = extractFunction(providerStorageSource, 'replaceCompatibility');
check(replaceCompatibilitySource.includes('parseCompatibilitySnapshot(snapshot, false)')
  && replaceCompatibilitySource.includes('enqueueMutation')
  && replaceCompatibilitySource.indexOf('var envelope = await read()')
    < replaceCompatibilitySource.indexOf('return await write(envelope)'),
'compatibility replacement exact-validates and serializes one durable envelope write');
const projectedCompatibilitySource = extractFunction(providerStorageSource, 'projectedAdapterEvidence');
check(projectedCompatibilitySource.includes('now - snapshot.checkedAt >= FSB_AGENT_COMPATIBILITY_MAX_AGE_MS')
  && projectedCompatibilitySource.includes("'degraded', 'evidence_stale'")
  && projectedCompatibilitySource.includes("'unsupported', 'matrix_invalid'")
  && projectedCompatibilitySource.includes("'unknown', null")
  && projectedCompatibilitySource.includes('createAcceptedAgentIdentity(adapterId, row.authState)'),
'freshness downgrades runnable evidence, invalid evidence fails closed, and identity derives only from fresh approved auth');
const providerStorageTests = read('tests/mcp-agent-providers-storage.test.js');
for (const durableEvidence of [
  'a mutation preserves both sibling maps and unknown envelope keys',
  'the new supported view is not observable before durable storage accepts it',
  'write rejection preserves the last durable compatibility evidence',
  'a rejected newly-supported write cannot leak support through the merged view',
]) {
  check(providerStorageTests.includes(durableEvidence),
    `durable compatibility contract retains: ${durableEvidence}`);
}
const backgroundSource62 = read('extension/background.js');
const backgroundCompatibilitySource = between(
  backgroundSource62,
  'let fsbMcpCompatibilityRefreshPromise = null;',
  'function armMcpBridge(reason)',
);
const backgroundCompatibilityRefreshSource = extractFunction(
  backgroundSource62,
  'fsbRefreshMcpCompatibility',
);
const backgroundCompatibilityCacheSource = extractFunction(
  backgroundSource62,
  'fsbReadCachedMcpClients',
);
const backgroundCompatibilityStaleSource = extractFunction(
  backgroundSource62,
  'fsbReadStaleMcpClientFallback',
);
check(backgroundCompatibilityRefreshSource.indexOf('requestAdapterCompatibility()') >= 0
  && backgroundCompatibilityRefreshSource.indexOf('requestAdapterCompatibility()')
    < backgroundCompatibilityRefreshSource.indexOf('validateCompatibilitySnapshot(response)')
  && backgroundCompatibilityRefreshSource.indexOf('validateCompatibilitySnapshot(response)')
    < backgroundCompatibilityRefreshSource.indexOf('await providers.replaceCompatibility(validated)')
  && backgroundCompatibilityRefreshSource.indexOf('await providers.replaceCompatibility(validated)')
    < backgroundCompatibilityRefreshSource.indexOf('await fsbReadMergedMcpClients(providers)'),
'background validates, durably writes, then fans out compatibility');
check(backgroundCompatibilityRefreshSource.includes('if (fsbMcpCompatibilityRefreshPromise) return fsbMcpCompatibilityRefreshPromise')
  && backgroundCompatibilityRefreshSource.includes("refreshOutcome: 'refreshed'")
  && backgroundCompatibilityRefreshSource.includes('compatibilityExpiresAt: fsbReadMcpCompatibilityExpiryAt(providers, clients)')
  && backgroundCompatibilityRefreshSource.includes('return await fsbReadStaleMcpClientFallback(providers)')
  && backgroundCompatibilityCacheSource.includes('refreshOutcome,')
  && backgroundCompatibilityCacheSource.includes("compatibilityExpiresAt: refreshOutcome === 'stale'")
  && !backgroundCompatibilityCacheSource.includes('requestAdapterCompatibility')
  && !backgroundCompatibilityCacheSource.includes('replaceCompatibility')
  && backgroundCompatibilityStaleSource.includes("refreshOutcome: 'stale'")
  && backgroundCompatibilityStaleSource.includes('compatibilityExpiresAt: null')
  && backgroundCompatibilitySource.includes("return cached ? 'stale' : 'unavailable'"),
'cold/manual compatibility refresh coalesces and exposes only refreshed, stale, or unavailable');

console.log('\n--- Phase 62 drift terminal, reporter, and preserved interfaces ---');

const supervisorSource = read('mcp/src/agent-providers/spawn-supervisor.ts');
const driftTerminalSource = between(
  supervisorSource,
  'function diagnosticTerminal',
  'function eventTerminal',
);
check(driftTerminalSource.includes("code === 'agent_protocol_drift'")
  && /return Object\.freeze\(\{\s*adapterId: safeAdapterId,\s*expected,\s*observed,\s*\}\)/m.test(driftTerminalSource),
'daemon drift terminal exposes only adapterId, expected, and observed');
check(supervisorSource.includes("code === 'agent_protocol_drift' ? driftDetail : undefined")
  && supervisorSource.includes("if (code === 'agent_protocol_drift') return 'agent_protocol_drift'"),
'typed drift remains a domain terminal and does not fabricate success');

const driftReporterSource = read('extension/utils/agent-protocol-drift-diagnostics.js');
check(driftReporterSource.includes('var REPORT_WINDOW_MS = 10000;')
  && /var REQUIRED_KEYS\s*=\s*Object\.freeze\(\[\s*'adapterId',\s*'profileVersion',\s*'reason',\s*'expected',\s*'eventIndex',\s*'issuePaths',?\s*\]\)/.test(driftReporterSource)
  && driftReporterSource.includes('timestamp - previous < REPORT_WINDOW_MS')
  && driftReporterSource.indexOf('timestamp - previous < REPORT_WINDOW_MS')
    < driftReporterSource.indexOf("sink(\n            'BG'"),
'reporter exact-validates and pre-throttles each adapter before the diagnostics sink');
const backgroundDriftSource = extractFunction(backgroundSource62, 'fsbReportAgentProtocolDriftOnce');
check(backgroundSource62.includes('const FSB_AGENT_PROTOCOL_DRIFT_SEEN_LIMIT = 512;')
  && backgroundDriftSource.includes('fsbAgentProtocolDriftSeenDelegationIds.has(delegationId)')
  && backgroundDriftSource.indexOf('validate.call') < backgroundDriftSource.indexOf('.add(delegationId)')
  && backgroundDriftSource.indexOf('.add(delegationId)') < backgroundDriftSource.indexOf('report.call'),
'background reports each validated authoritative drift final once through a bounded FIFO');

const adapterSource = read('mcp/src/agent-providers/adapter.ts');
const adapterInterface = (adapterSource.match(/export interface AgentProviderAdapter \{([\s\S]*?)\n\}/) || [null, ''])[1];
equal(Array.from(adapterInterface.matchAll(/^\s{2}([A-Za-z]+)\(/gm), (match) => match[1]),
  ['detect', 'buildSpawn', 'parseEvents', 'kill', 'caps'],
  'the Phase 60 adapter interface remains exactly five methods');
const extProtocolSource = read('mcp/src/ext-protocol.ts');
const extErrorBlock = between(extProtocolSource, 'export const EXT_ERROR_CODES', 'export const EXT_FRAME_LIMITS');
equal(Array.from(extErrorBlock.matchAll(/'([^']+)'/g), (match) => match[1]), [
  'agent_provider_offline', 'bridge_topology_changed', 'ext_unauthorized',
  'invalid_ext_request', 'ext_request_timeout',
], 'the actual Phase 59 reverse-channel transport union remains its exact five production codes');
check(!extErrorBlock.includes('agent_protocol_drift'),
  'agent protocol drift does not expand the transport-error union');

const providersSource = read('extension/ui/providers-panel.js');
const apiProviderBlock = between(providersSource, 'var API_PROVIDER_IDS', 'var AGENT_PROVIDER_IDS');
const agentProviderBlock = (providersSource.match(
  /var AGENT_PROVIDER_IDS = Object\.freeze\(\[([\s\S]*?)\]\);/,
) || [null, ''])[1];
equal(Array.from(apiProviderBlock.matchAll(/'([^']+)'/g), (match) => match[1]),
  ['xai', 'gemini', 'openai', 'anthropic', 'openrouter', 'lmstudio', 'custom'],
  'Providers retains the exact seven API-provider order');
equal(Array.from(agentProviderBlock.matchAll(/'([^']+)'/g), (match) => match[1]),
  ['claude-code', 'grok-build'],
  'Providers retains the exact two active agent-provider order');
const providerParitySource = read('tests/provider-parity.test.js');
check(providerParitySource.includes("const PROVIDER_KEYS = ['xai', 'openai', 'anthropic', 'gemini', 'openrouter', 'lmstudio', 'custom'];")
  && providerParitySource.includes("!PROVIDER_KEYS.includes('claude-code')"),
'legacy API provider parity remains explicit and excludes agent ids');

console.log('\n--- Phase 62 Providers UI and negative authority guards ---');

for (const modelContract of [
  ["label: 'Supported'", "icon: 'fa-circle-check'", "className: 'compatibility-badge--supported'"],
  ["label: 'Degraded'", "icon: 'fa-triangle-exclamation'", "className: 'compatibility-badge--degraded'"],
  ["label: 'Unsupported'", "icon: 'fa-circle-xmark'", "className: 'compatibility-badge--unsupported'"],
]) {
  check(modelContract.every((token) => providersSource.includes(token)),
    `Providers retains the closed compatibility display model ${modelContract[0]}`);
}
check(providersSource.includes("var AGENT_AUTH_NOT_REPORTED = 'Not reported';"),
  'Claude account/auth UI remains exactly Not reported');
const controlPanelSource = read('extension/ui/control_panel.html');
const providerSelect62 = (
  controlPanelSource.match(/<select\b[^>]*id="modelProvider"[^>]*>[\s\S]*?<\/select>/)
  || ['']
)[0];
equal(Array.from(providerSelect62.matchAll(/<option value="([^"]+)"/g), (match) => match[1]), [
  'xai', 'gemini', 'openai', 'anthropic', 'openrouter', 'lmstudio', 'custom',
  'claude-code', 'grok-build',
], 'compact provider selector retains the exact nine active options');
check(exactOccurrences(controlPanelSource, 'id="modelProvider"') === 1
  && !/data-provider-compatibility|providerEvidenceAnnouncement|provider-row/.test(controlPanelSource),
'compact provider settings contain no compatibility roster or announcement UI');

const optionsSource62 = read('extension/ui/options.js');
const compactProviderRendererSource = extractFunction(optionsSource62, 'renderProviderKind');
const compactConnectionTestSource = extractFunction(optionsSource62, 'runFullApiTest');
check(compactProviderRendererSource.includes('apiProviderDetails.hidden = showAgentDetails')
  && compactProviderRendererSource.includes('agentProviderDetails.hidden = !showAgentDetails'),
  'compact provider renderer switches only between API fields and local-agent help');
check(compactConnectionTestSource.includes("action: 'testAgentProviderConnection'")
  && compactConnectionTestSource.includes('result = await checkApiConnection()'),
  'one Test Connection action routes through the selected API or agent path');
const compatibilityMappingSource = extractFunction(providersSource, 'getCompatibilityDisplayModel');
check(!/semver|parseVersion|compareVersion|2\.1\.177/.test(compatibilityMappingSource),
  'UI mapping contains no semantic-version parser, comparator, or CLI version constant');

const optionsCss = read('extension/ui/options.css');
check(!/\.provider-roster|\.provider-row|\.compatibility-badge|\.mcp-bridge-pairing/.test(optionsCss),
  'compact provider settings retain no roster, compatibility, or manual-pairing CSS');

const extensionManifest = JSON.parse(read('extension/manifest.json'));
check(
  extensionManifest.permissions.filter((permission) => permission === 'nativeMessaging').length === 1,
  'Phase 63 retains exactly one nativeMessaging permission while Phase 62 Providers remains native-free',
);
const compatibilityUiScope = [providersSource, optionsSource62, controlPanelSource, optionsCss].join('\n');
for (const forbiddenUiPattern of [
  /adapter\.compatibility/,
  /requestAdapterCompatibility/,
  /sendExtRequest\s*\(/,
  /\b(?:execFile|execSync|spawn|spawnSync|fork)\s*\(/,
  /chrome\.runtime\.(?:connectNative|sendNativeMessage)\s*\(/,
  /\bnativeMessaging\b/,
  /\b(?:binaryPath|realPath|sessionSecret|protocolToken|providerOutput)\b/,
]) {
  check(!forbiddenUiPattern.test(compatibilityUiScope),
    `Providers UI has no direct compatibility/process/private authority matching ${forbiddenUiPattern}`);
}
const registrySource62 = read('mcp/src/agent-providers/registry.ts');
check(!exists('mcp/src/agent-providers/opencode.ts')
  && !registrySource62.includes('createOpenCodeAdapter')
  && !exists('mcp/src/agent-providers/codex.ts')
  && !registrySource62.includes('createCodexAdapter')
  && registrySource62.includes('createClaudeCodeAdapter')
  && registrySource62.includes('createGrokBuildAdapter'),
  'production exposure contains only Claude Code and Grok Build registrations');

const compatibilityBrowserProjection = [
  projectedCompatibilitySource,
  replaceCompatibilitySource,
  backgroundCompatibilitySource,
].join('\n');
for (const forbiddenBrowserField of [
  'sessionSecret', 'sessionId', 'fingerprint', 'protocolToken', 'binaryPath',
  'realPath', 'rawJsonl', 'providerOutput', 'prompt', 'task', 'environment',
]) {
  check(!compatibilityBrowserProjection.includes(forbiddenBrowserField),
    `browser compatibility projection excludes ${forbiddenBrowserField}`);
}

console.log('\n--- Phase 62 pending evidence integrity before ledger creation ---');

const phase62Plan06 = phase62PlanSources[5];
for (const pendingLedgerToken of [
  '### [ ] UAT62-*',
  'status: human_needed',
  'result: pending',
  'evidence:',
  'deferred to one milestone-end sweep',
]) {
  check(phase62Plan06.includes(pendingLedgerToken),
    `final plan retains pending UAT contract: ${pendingLedgerToken}`);
}
check(!phase62PlanSources.join('\n').includes('liveCapturePending: false')
  && !JSON.stringify(fixtureManifest).includes('genuine-live-capture'),
'no plan or fixture promotes schema-derived evidence to a genuine live pass');
check(fixtureManifest.milestoneEndTask.includes('keep liveCapturePending true'),
  'genuine Claude stream comparison remains pending until milestone-end human review');
check(Array.from(uat.matchAll(/^### \[([^\]]*)\] UAT61-/gm)).every((match) => match[1] === ' '),
  'all existing Phase 61 UAT headings remain unchecked while Phase 62 closes');
check(phase62Context.includes('single milestone-end UAT sweep')
  && phase62Research.includes('liveCapturePending: true')
  && phase62UiSpec.includes('must not be marked passed'),
'context, research, and UI contract all preserve the milestone-end human-evidence boundary');

console.log('\n--- Phase 62 milestone-end human UAT ledger ---');

check(exists(PHASE62_UAT_PATH), 'Phase 62 human UAT ledger exists');
const phase62Uat = read(PHASE62_UAT_PATH);
check(/^phase: 62$/m.test(phase62Uat)
  && /^status: human_needed$/m.test(phase62Uat)
  && /^deferred_until: milestone-end$/m.test(phase62Uat)
  && /^results_recorded: false$/m.test(phase62Uat)
  && /^live_checks: 3$/m.test(phase62Uat),
  'Phase 62 ledger frontmatter remains an unexecuted three-check milestone-end queue');
check(phase62Uat.includes('All three scenarios are deferred to one milestone-end sweep.')
  && phase62Uat.includes('Automated, source, and DOM evidence cannot check off any heading'),
  'the ledger prominently preserves the user-directed single milestone-end deferral');

const phase62UatHeadings = Array.from(
  phase62Uat.matchAll(/^### \[([^\]]*)\] (UAT62-\d{2})\b[^\n]*$/gm),
  (match) => ({ marker: match[1], id: match[2] }),
);
equal(phase62UatHeadings, [
  { marker: ' ', id: 'UAT62-01' },
  { marker: ' ', id: 'UAT62-02' },
  { marker: ' ', id: 'UAT62-03' },
], 'Phase 62 ledger contains exactly three ordered unchecked UAT ids');

const phase62UatBlocks = phase62Uat.split(/^### \[ \] /m).slice(1);
check(phase62UatBlocks.length === 3, 'each Phase 62 UAT heading owns exactly one scenario block');
for (const block of phase62UatBlocks) {
  const id = (block.match(/^(UAT62-\d{2})\b/) || [null, 'unknown'])[1];
  check(exactOccurrences(block, 'status: human_needed') === 1,
    `${id} remains status: human_needed`);
  check(exactOccurrences(block, 'result: pending') === 1,
    `${id} remains result: pending`);
  check(/^evidence:[ \t]*\n[ \t]*\nreferences:/m.test(block),
    `${id} keeps its evidence field empty`);
}
check(exactOccurrences(phase62Uat, 'status: human_needed') === 4
  && exactOccurrences(phase62Uat, 'result: pending') === 3
  && exactOccurrences(phase62Uat, 'evidence:') === 3,
  'ledger field counts are exact, including its human-needed frontmatter');
check(!/^### \[[^ ]\] UAT62-/m.test(phase62Uat)
  && !/^status:\s*(?:complete|green)\b/im.test(phase62Uat)
  && !/^result:\s*(?!pending\s*$)\S+/im.test(phase62Uat)
  && !/\b(?:pass|passed|approved|screenshots?)\b/i.test(phase62Uat),
  'ledger contains no checked marker, completed field, or fabricated evidence claim');

const [uat6201 = '', uat6202 = '', uat6203 = ''] = phase62UatBlocks;
for (const token of [
  'installed Claude Code',
  'doctor text and JSON',
  'bridge and browser offline and online',
  'Supported',
  'newer',
  'Degraded',
  'Unsupported',
  'no secret, private auth, provider-native payload, prompt, or task data',
  'one genuine sanitized Claude JSONL stream',
  '`system/init`',
  '`result`',
  '`type`',
  '`subtype`',
  '`session_id`',
  '`tools`',
  '`mcp_servers`',
  '`is_error`',
  'provider-native sequence',
  'normalized sequence',
  '`schema-derived-contract`',
  '`liveCapturePending: true`',
]) {
  check(uat6201.includes(token), `UAT62-01 retains genuine-stream/doctor coverage: ${token}`);
}
for (const token of [
  'Supported, Degraded, and Unsupported',
  'light and dark themes',
  'desktop',
  'compact',
  '641–899 px',
  'at most 640 px',
  'selected-agent details',
  'wrapping',
  'dividers',
  'horizontal overflow',
  'API rows',
]) {
  check(uat6202.includes(token), `UAT62-02 retains rendered layout coverage: ${token}`);
}
for (const token of [
  'keyboard',
  'native radio group',
  'screen reader names and descriptions',
  'focus retention',
  'one shared live region',
  'success and failure',
  'forced-colors',
  'reduced-motion',
  'fresh, stale, corrupt, absent, and failed evidence',
  'selection, form, or recommendation state',
]) {
  check(uat6203.includes(token), `UAT62-03 retains accessibility/refresh coverage: ${token}`);
}
check(uat6201.includes('pending until a human reviews the comparison during the milestone-end sweep')
  && fixtureManifest.provenance === 'schema-derived-contract'
  && fixtureManifest.liveCapturePending === true,
  'genuine capture comparison and schema-derived fixture provenance remain pending');

console.log(`\n=== Phase 61-64 contract results: ${passed} passed, ${failed} failed ===`);
process.exit(failed > 0 ? 1 : 0);
