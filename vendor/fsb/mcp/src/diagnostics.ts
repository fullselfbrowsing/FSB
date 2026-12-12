import { readFile } from 'node:fs/promises';
import { isAbsolute } from 'node:path';
import type { WebSocketBridge } from './bridge.js';
import { WebSocketBridge as Bridge } from './bridge.js';
import { readBridgeAuthState as readPrivateBridgeAuthState } from './bridge-auth.js';
import { matchBrowser } from './browser-routing.js';
import type {
  AdapterAuthState,
  AdapterDetection,
} from './agent-providers/adapter.js';
import {
  ADAPTER_COMPATIBILITY_MATRIX,
  classifyAdapterCompatibility,
  classifyAdapterDetectionCompatibility,
  type AdapterCompatibilityMatrix,
  type CompatibilityReason,
  type CompatibilityStatus,
} from './agent-providers/compatibility.js';
import {
  createProductionAdapterRegistry,
  type AgentProviderRegistry,
} from './agent-providers/registry.js';
import type { BridgeTopologyState, ExtensionAttachmentState } from './types.js';
import {
  DEFAULT_HTTP_HOST,
  DEFAULT_HTTP_PORT,
  FSB_EXTENSION_BRIDGE_URL,
  FSB_MCP_VERSION,
} from './version.js';

const CONTENT_SCRIPT_STALE_MS = 10_000;
const MAX_DOCTOR_ADAPTERS = 16;
const MAX_DOCTOR_FIELD_LENGTH = 64;
const MAX_DOCTOR_PATH_LENGTH = 4096;
const NATIVE_HOST_LOCATION_NOT_REPORTED = 'Not reported';
const MAX_DATE_EPOCH_MS = 8_640_000_000_000_000;
const VERSION_FILES = {
  packageJson: new URL('../package.json', import.meta.url),
  serverJson: new URL('../server.json', import.meta.url),
};

export type BridgeDiagnosticLayer =
  | 'package'
  | 'config'
  | 'bridge'
  | 'auth'
  | 'extension'
  | 'no_browser_window'
  | 'content_script'
  | 'tool_routing'
  | 'healthy';

export type BridgeDiagnosticNote = {
  scope: 'package' | 'connect' | 'config' | 'tabs' | 'diagnostics';
  status: 'error';
  message: string;
  errorCode?: string | null;
};

export type BridgeActiveTabDiagnostics = {
  id: number | null;
  url: string;
  title: string;
  windowId: number | null;
  restricted: boolean;
  pageType: string;
};

export type ContentScriptDiagnostics = {
  ready: boolean;
  portConnected: boolean;
  lastHeartbeatAgeMs: number | null;
  lastReadyAt: number | null;
  lastReadyUrl: string | null;
  readinessSource: string | null;
};

export type AdapterDoctorRow = Readonly<{
  adapterId: string;
  displayLabel: string;
  binaryPath: string | null;
  detectedVersion: string | null;
  compatibilityStatus: CompatibilityStatus;
  compatibilityReason: CompatibilityReason;
  authState: AdapterAuthState;
  profileVersion: string;
}>;

export type BridgeAuthDoctorMetadata = Readonly<{
  sharedSecretPresent: boolean;
  secretRotatedAt: number | null;
  secretRotationAgeMs: number | null;
}>;

export type NativeHostDoctorReason =
  | 'ok'
  | 'platform_unsupported'
  | 'inspection_unavailable'
  | 'not_installed'
  | 'registration_missing'
  | 'registration_invalid'
  | 'registration_shadowed'
  | 'allowlist_mismatch'
  | 'runtime_missing'
  | 'runtime_invalid'
  | 'launcher_missing'
  | 'launcher_invalid'
  | 'daemon_identity_mismatch'
  | 'daemon_protocol_mismatch'
  | 'daemon_offline';

export type NativeHostDoctor = Readonly<{
  installState: 'installed' | 'not_installed' | 'invalid' | 'unavailable';
  expectedLocation: string;
  registration: 'valid' | 'missing' | 'invalid' | 'unavailable';
  allowlist: 'matches' | 'mismatch' | 'not_reported';
  launcher: 'reachable' | 'missing' | 'invalid' | 'unavailable';
  daemon: 'reachable' | 'offline' | 'unavailable';
  reason: NativeHostDoctorReason;
}>;

export type NativeHostBrowserStatus = Readonly<{
  installState: NativeHostDoctor['installState'];
  registration: NativeHostDoctor['registration'];
  allowlist: NativeHostDoctor['allowlist'];
  launcher: NativeHostDoctor['launcher'];
  daemon: NativeHostDoctor['daemon'];
}>;

export type BridgeDiagnostics = {
  checkedAt: string;
  bridgeUrl: string;
  bridgeMode: 'hub' | 'relay' | 'disconnected';
  extensionConnected: boolean;
  bridgeTopology: BridgeTopologyState;
  hubConnected: boolean;
  relayCount: number;
  activeHubInstanceId: string | null;
  lastExtensionHeartbeatAt: number | null;
  lastDisconnectReason: string | null;
  packageVersion: string | null;
  serverJsonVersion: string | null;
  versionParityOk: boolean;
  activeTab: BridgeActiveTabDiagnostics;
  contentScript: ContentScriptDiagnostics;
  compatibilityMatrix: AdapterCompatibilityMatrix;
  adapterDiagnostics: readonly AdapterDoctorRow[];
  bridgeAuthMetadata: BridgeAuthDoctorMetadata;
  nativeHost: NativeHostDoctor;
  bridgeClient?: Record<string, unknown> | null;
  extensionAttachment: ExtensionAttachmentState | null;
  builtInAI?: boolean;
  extensionConfig?: Record<string, unknown> | null;
  tabsSummary?: { totalTabs: number; activeTabId: number | null };
  probeNotes?: BridgeDiagnosticNote[];
  diagnosticLayer: BridgeDiagnosticLayer;
  diagnosticCode?: string | null;
  diagnosticWhy: string;
  nextAction: string;
  error?: string;
};

type DiagnosticsBridge = Pick<
  WebSocketBridge,
  'topology' | 'isConnected' | 'connect' | 'disconnect' | 'sendAndWait'
>;

export interface BridgeDiagnosticsDependencies {
  readonly bridgeFactory?: () => DiagnosticsBridge;
  readonly adapterRegistry?: AgentProviderRegistry;
  readonly readBridgeAuthState?: () => unknown;
  readonly inspectNativeHost?: () => unknown | Promise<unknown>;
  readonly now?: () => number;
}

// Disconnect reasons the bridge reports when it refused or revoked authority,
// as opposed to the extension simply not being there.
const AUTH_DISCONNECT_REASONS: ReadonlySet<string> = new Set([
  'extension_auth_revoked',
  'extension_policy_closed',
  'extension_origin_pin_mismatch',
]);

export const DIAGNOSTIC_LAYER_LABELS: Record<BridgeDiagnosticLayer, string> = {
  package: 'Package / version parity',
  config: 'Configuration',
  bridge: 'Bridge ownership',
  auth: 'Bridge authorization',
  extension: 'Extension attachment',
  no_browser_window: 'Browser window',
  content_script: 'Content script availability',
  tool_routing: 'Tool routing',
  healthy: 'Healthy',
};

type ProbeScope = Exclude<BridgeDiagnosticNote['scope'], 'package' | 'connect'>;

function ownDataRecord(value: unknown): Readonly<Record<string, unknown>> | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  if (Object.getPrototypeOf(value) !== Object.prototype) return null;

  const record: Record<string, unknown> = Object.create(null) as Record<string, unknown>;
  for (const key of Reflect.ownKeys(value)) {
    if (typeof key !== 'string') return null;
    const descriptor = Object.getOwnPropertyDescriptor(value, key);
    if (!descriptor || !descriptor.enumerable || !('value' in descriptor)) return null;
    record[key] = descriptor.value;
  }
  return record;
}

function denseStringArray(value: unknown): readonly string[] | null {
  if (!Array.isArray(value) || Object.getPrototypeOf(value) !== Array.prototype) return null;
  if (!Number.isSafeInteger(value.length) || value.length > MAX_DOCTOR_ADAPTERS) return null;

  const values: string[] = [];
  for (let index = 0; index < value.length; index += 1) {
    const descriptor = Object.getOwnPropertyDescriptor(value, String(index));
    if (!descriptor || !descriptor.enumerable || !('value' in descriptor)) return null;
    if (!boundedDoctorString(descriptor.value, MAX_DOCTOR_FIELD_LENGTH)) return null;
    values.push(descriptor.value);
  }
  if (Reflect.ownKeys(value).length !== value.length + 1) return null;
  return new Set(values).size === values.length ? Object.freeze(values) : null;
}

function boundedDoctorString(value: unknown, maximumLength: number): value is string {
  return typeof value === 'string'
    && value.length > 0
    && value.length <= maximumLength
    && !/[\u0000-\u001f\u007f]/.test(value);
}

type NativeHostInspectionPlatform = 'supported' | 'unsupported';
type NativeHostInspectionRegistration = NativeHostDoctor['registration'];
type NativeHostInspectionShadow = 'clear' | 'shadowed' | 'not_reported' | 'unavailable';
type NativeHostInspectionRuntime = 'valid' | 'missing' | 'invalid' | 'unavailable';
type NativeHostInspectionDaemon =
  | 'reachable'
  | 'offline'
  | 'identity_mismatch'
  | 'protocol_mismatch'
  | 'unavailable';

const NATIVE_HOST_INSPECTION_PLATFORMS = new Set<NativeHostInspectionPlatform>([
  'supported',
  'unsupported',
]);
const NATIVE_HOST_INSPECTION_REGISTRATIONS = new Set<NativeHostInspectionRegistration>([
  'valid',
  'missing',
  'invalid',
  'unavailable',
]);
const NATIVE_HOST_INSPECTION_SHADOWS = new Set<NativeHostInspectionShadow>([
  'clear',
  'shadowed',
  'not_reported',
  'unavailable',
]);
const NATIVE_HOST_INSPECTION_ALLOWLISTS = new Set<NativeHostDoctor['allowlist']>([
  'matches',
  'mismatch',
  'not_reported',
]);
const NATIVE_HOST_INSPECTION_RUNTIMES = new Set<NativeHostInspectionRuntime>([
  'valid',
  'missing',
  'invalid',
  'unavailable',
]);
const NATIVE_HOST_INSPECTION_LAUNCHERS = new Set<NativeHostDoctor['launcher']>([
  'reachable',
  'missing',
  'invalid',
  'unavailable',
]);
const NATIVE_HOST_INSPECTION_DAEMONS = new Set<NativeHostInspectionDaemon>([
  'reachable',
  'offline',
  'identity_mismatch',
  'protocol_mismatch',
  'unavailable',
]);
const NATIVE_HOST_INSTALL_STATES = new Set<NativeHostDoctor['installState']>([
  'installed',
  'not_installed',
  'invalid',
  'unavailable',
]);
const NATIVE_HOST_BROWSER_DAEMONS = new Set<NativeHostDoctor['daemon']>([
  'reachable',
  'offline',
  'unavailable',
]);

function closedEnum<T extends string>(value: unknown, values: ReadonlySet<T>): T | null {
  return typeof value === 'string' && values.has(value as T) ? value as T : null;
}

function boundedNativeHostLocation(value: unknown): value is string {
  return typeof value === 'string'
    && value.length > 0
    && Buffer.byteLength(value, 'utf8') <= MAX_DOCTOR_PATH_LENGTH
    && !/[\u0000-\u001f\u007f]/u.test(value);
}

function unavailableNativeHostDoctor(
  reason: 'platform_unsupported' | 'inspection_unavailable' = 'inspection_unavailable',
): NativeHostDoctor {
  return Object.freeze({
    installState: 'unavailable',
    expectedLocation: NATIVE_HOST_LOCATION_NOT_REPORTED,
    registration: 'unavailable',
    allowlist: 'not_reported',
    launcher: 'unavailable',
    daemon: 'unavailable',
    reason,
  });
}

function nativeHostRegistrationProjection(
  registration: NativeHostInspectionRegistration,
  shadow: NativeHostInspectionShadow,
): NativeHostDoctor['registration'] {
  if (registration === 'unavailable' || shadow === 'unavailable') return 'unavailable';
  if (shadow === 'shadowed') return 'invalid';
  return registration;
}

function nativeHostDaemonProjection(
  daemon: NativeHostInspectionDaemon,
): NativeHostDoctor['daemon'] {
  if (daemon === 'reachable' || daemon === 'offline') return daemon;
  return 'unavailable';
}

function normalizeNativeHostInspection(value: unknown): NativeHostDoctor {
  const inspection = ownDataRecord(value);
  if (!inspection) return unavailableNativeHostDoctor();

  const platform = closedEnum(
    inspection.platform,
    NATIVE_HOST_INSPECTION_PLATFORMS,
  );
  if (!platform) return unavailableNativeHostDoctor();
  if (platform === 'unsupported') return unavailableNativeHostDoctor('platform_unsupported');

  const expectedLocation = boundedNativeHostLocation(inspection.expectedLocation)
    ? inspection.expectedLocation
    : null;
  const registration = closedEnum(
    inspection.registration,
    NATIVE_HOST_INSPECTION_REGISTRATIONS,
  );
  const registrationShadow = closedEnum(
    inspection.registrationShadow,
    NATIVE_HOST_INSPECTION_SHADOWS,
  );
  const allowlist = closedEnum(
    inspection.allowlist,
    NATIVE_HOST_INSPECTION_ALLOWLISTS,
  );
  const runtime = closedEnum(
    inspection.runtime,
    NATIVE_HOST_INSPECTION_RUNTIMES,
  );
  const launcher = closedEnum(
    inspection.launcher,
    NATIVE_HOST_INSPECTION_LAUNCHERS,
  );
  const daemon = closedEnum(
    inspection.daemon,
    NATIVE_HOST_INSPECTION_DAEMONS,
  );
  if (
    !expectedLocation
    || !registration
    || !registrationShadow
    || !allowlist
    || !runtime
    || !launcher
    || !daemon
  ) {
    return unavailableNativeHostDoctor();
  }

  if (registration === 'valid' && allowlist === 'not_reported') {
    return unavailableNativeHostDoctor();
  }

  const registrationProjection = nativeHostRegistrationProjection(
    registration,
    registrationShadow,
  );
  const daemonProjection = nativeHostDaemonProjection(daemon);
  if (
    registration === 'unavailable'
    || registrationShadow === 'unavailable'
    || runtime === 'unavailable'
    || launcher === 'unavailable'
    || daemon === 'unavailable'
  ) {
    return Object.freeze({
      installState: 'unavailable',
      expectedLocation,
      registration: registrationProjection,
      allowlist,
      launcher,
      daemon: daemonProjection,
      reason: 'inspection_unavailable',
    });
  }

  const completeAbsence = registration === 'missing'
    && (registrationShadow === 'clear' || registrationShadow === 'not_reported')
    && allowlist === 'not_reported'
    && runtime === 'missing'
    && launcher === 'missing';
  let reason: NativeHostDoctorReason;
  if (completeAbsence) reason = 'not_installed';
  else if (registration === 'missing') reason = 'registration_missing';
  else if (registration === 'invalid') reason = 'registration_invalid';
  else if (registrationShadow === 'shadowed') reason = 'registration_shadowed';
  else if (allowlist === 'mismatch') reason = 'allowlist_mismatch';
  else if (runtime === 'missing') reason = 'runtime_missing';
  else if (runtime === 'invalid') reason = 'runtime_invalid';
  else if (launcher === 'missing') reason = 'launcher_missing';
  else if (launcher === 'invalid') reason = 'launcher_invalid';
  else if (daemon === 'identity_mismatch') reason = 'daemon_identity_mismatch';
  else if (daemon === 'protocol_mismatch') reason = 'daemon_protocol_mismatch';
  else if (daemon === 'offline') reason = 'daemon_offline';
  else reason = 'ok';

  const installState: NativeHostDoctor['installState'] = completeAbsence
    ? 'not_installed'
    : registration !== 'valid'
      || registrationShadow === 'shadowed'
      || allowlist !== 'matches'
      || runtime !== 'valid'
      || launcher !== 'reachable'
      ? 'invalid'
      : 'installed';
  return Object.freeze({
    installState,
    expectedLocation,
    registration: registrationProjection,
    allowlist,
    launcher,
    daemon: daemonProjection,
    reason,
  });
}

async function collectNativeHostDoctor(
  inspectNativeHost: () => unknown | Promise<unknown>,
): Promise<NativeHostDoctor> {
  try {
    return normalizeNativeHostInspection(await inspectNativeHost());
  } catch {
    return unavailableNativeHostDoctor();
  }
}

export function projectNativeHostBrowserStatus(value: unknown): NativeHostBrowserStatus {
  const nativeHost = ownDataRecord(value);
  const installState = closedEnum(nativeHost?.installState, NATIVE_HOST_INSTALL_STATES);
  const registration = closedEnum(
    nativeHost?.registration,
    NATIVE_HOST_INSPECTION_REGISTRATIONS,
  );
  const allowlist = closedEnum(nativeHost?.allowlist, NATIVE_HOST_INSPECTION_ALLOWLISTS);
  const launcher = closedEnum(nativeHost?.launcher, NATIVE_HOST_INSPECTION_LAUNCHERS);
  const daemon = closedEnum(nativeHost?.daemon, NATIVE_HOST_BROWSER_DAEMONS);
  if (!installState || !registration || !allowlist || !launcher || !daemon) {
    return Object.freeze({
      installState: 'unavailable',
      registration: 'unavailable',
      allowlist: 'not_reported',
      launcher: 'unavailable',
      daemon: 'unavailable',
    });
  }
  return Object.freeze({ installState, registration, allowlist, launcher, daemon });
}

function readOwnCallable(
  value: unknown,
  name: string,
): ((...args: unknown[]) => unknown) | null {
  const record = ownDataRecord(value);
  const candidate = record?.[name];
  return typeof candidate === 'function'
    ? candidate as (...args: unknown[]) => unknown
    : null;
}

function readNowMs(now: () => number): number {
  try {
    const value = now();
    return Number.isSafeInteger(value) && value >= 0 && value <= MAX_DATE_EPOCH_MS
      ? value
      : 0;
  } catch {
    return 0;
  }
}

function defaultDoctorAdapterRegistry(): AgentProviderRegistry {
  return createProductionAdapterRegistry({
    kill: async () => {
      throw new Error('Doctor registry has no process-termination authority');
    },
  });
}

function unavailableAdapterRow(
  adapterId: string,
  displayLabel: string,
  profileVersion: string,
): AdapterDoctorRow {
  const compatibility = classifyAdapterCompatibility(adapterId, {
    binaryFound: false,
    version: null,
  });
  return Object.freeze({
    adapterId,
    displayLabel,
    binaryPath: null,
    detectedVersion: null,
    compatibilityStatus: compatibility.status,
    compatibilityReason: compatibility.reason,
    authState: 'unknown',
    profileVersion,
  });
}

function matrixInvalidAdapterRows(): readonly AdapterDoctorRow[] {
  return Object.freeze(ADAPTER_COMPATIBILITY_MATRIX.adapters.map((contract) => Object.freeze({
    adapterId: contract.adapterId,
    displayLabel: contract.displayLabel,
    binaryPath: null,
    detectedVersion: null,
    compatibilityStatus: 'unsupported' as const,
    compatibilityReason: 'matrix_invalid' as const,
    authState: 'unknown' as const,
    profileVersion: contract.profileVersion,
  })));
}

function normalizeAdapterDetection(
  value: unknown,
): {
  binaryPath: string | null;
  version: string | null;
  evidenceVersion: string | null;
  authState: AdapterAuthState;
} | null {
  const detection = ownDataRecord(value);
  if (!detection) return null;

  let diagnosticCode: string | null = null;
  if (Object.hasOwn(detection, 'diagnostic') && detection.diagnostic !== undefined) {
    const diagnostic = ownDataRecord(detection.diagnostic);
    if (!diagnostic) return null;
    diagnosticCode = typeof diagnostic.code === 'string' ? diagnostic.code : null;
  }

  const binary = detection.binary === null ? null : ownDataRecord(detection.binary);
  const realPath = binary?.realPath;
  const binaryPath = boundedDoctorString(realPath, MAX_DOCTOR_PATH_LENGTH)
    && isAbsolute(realPath)
    ? realPath
    : null;
  const rawVersion = typeof detection.version === 'string' ? detection.version : null;
  const evidenceVersion = rawVersion === null && diagnosticCode === 'version_unparseable'
    ? 'malformed'
    : rawVersion;
  const version = boundedDoctorString(rawVersion, MAX_DOCTOR_FIELD_LENGTH)
    ? rawVersion
    : null;
  const authState = detection.authState === 'oauth'
    || detection.authState === 'unauthenticated'
    || detection.authState === 'unknown'
    ? detection.authState
    : 'unknown';

  return Object.freeze({ binaryPath, version, evidenceVersion, authState });
}

async function collectAdapterDoctorRows(
  registry: AgentProviderRegistry,
): Promise<readonly AdapterDoctorRow[]> {
  const idsMethod = readOwnCallable(registry, 'ids');
  const requireMethod = readOwnCallable(registry, 'require');
  let registryIds: readonly string[] | null = null;
  if (idsMethod) {
    try {
      registryIds = denseStringArray(idsMethod.call(registry));
    } catch {
      registryIds = null;
    }
  }

  const contracts = ADAPTER_COMPATIBILITY_MATRIX.adapters;
  const exactRoster = registryIds !== null
    && registryIds.length === contracts.length
    && registryIds.every((adapterId, index) => adapterId === contracts[index]?.adapterId);
  if (!exactRoster || !requireMethod) return matrixInvalidAdapterRows();

  const rows: AdapterDoctorRow[] = [];
  for (const contract of contracts) {
    let detection: AdapterDetection | null = null;
    try {
      const adapter = requireMethod.call(registry, contract.adapterId);
      const detectMethod = readOwnCallable(adapter, 'detect');
      if (detectMethod) {
        detection = await detectMethod.call(adapter) as AdapterDetection;
      }
    } catch {
      detection = null;
    }

    const normalized = normalizeAdapterDetection(detection);
    if (!normalized) {
      rows.push(unavailableAdapterRow(
        contract.adapterId,
        contract.displayLabel,
        contract.profileVersion,
      ));
      continue;
    }

    const compatibility = classifyAdapterDetectionCompatibility(contract.adapterId, detection);
    rows.push(Object.freeze({
      adapterId: contract.adapterId,
      displayLabel: contract.displayLabel,
      binaryPath: normalized.binaryPath,
      detectedVersion: compatibility.reason === 'version_malformed'
        || compatibility.reason === 'version_missing'
        ? null
        : normalized.version,
      compatibilityStatus: compatibility.status,
      compatibilityReason: compatibility.reason,
      authState: compatibility.status === 'unsupported' ? 'unknown' : normalized.authState,
      profileVersion: contract.profileVersion,
    }));
  }
  return Object.freeze(rows);
}

function projectBridgeAuthMetadata(
  reader: () => unknown,
  nowMs: number,
): BridgeAuthDoctorMetadata {
  let auth: Readonly<Record<string, unknown>> | null = null;
  try {
    auth = ownDataRecord(reader());
  } catch {
    auth = null;
  }

  const sharedSecretPresent = boundedDoctorString(
    auth?.sessionSecret,
    MAX_DOCTOR_PATH_LENGTH,
  );
  const rotatedAt = auth?.rotatedAt;
  const validRotatedAt = typeof rotatedAt === 'number'
    && Number.isSafeInteger(rotatedAt)
    && rotatedAt >= 0
    && rotatedAt <= nowMs;
  return Object.freeze({
    sharedSecretPresent,
    secretRotatedAt: validRotatedAt ? rotatedAt : null,
    secretRotationAgeMs: validRotatedAt ? nowMs - rotatedAt : null,
  });
}

function emptyActiveTab(): BridgeActiveTabDiagnostics {
  return {
    id: null,
    url: '',
    title: '',
    windowId: null,
    restricted: true,
    pageType: 'No active tab',
  };
}

function emptyContentScript(): ContentScriptDiagnostics {
  return {
    ready: false,
    portConnected: false,
    lastHeartbeatAgeMs: null,
    lastReadyAt: null,
    lastReadyUrl: null,
    readinessSource: null,
  };
}

function toRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null;
}

function readString(value: unknown): string | null {
  return typeof value === 'string' && value.trim().length > 0 ? value : null;
}

function readFiniteNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function normalizeActiveTab(value: unknown): BridgeActiveTabDiagnostics {
  const tab = toRecord(value);
  if (!tab) return emptyActiveTab();

  return {
    id: readFiniteNumber(tab.id),
    url: readString(tab.url) ?? '',
    title: readString(tab.title) ?? '',
    windowId: readFiniteNumber(tab.windowId),
    restricted: tab.restricted === true,
    pageType: readString(tab.pageType) ?? (tab.restricted === true ? 'Restricted page' : 'Web page'),
  };
}

function normalizeContentScript(value: unknown): ContentScriptDiagnostics {
  const diagnostics = toRecord(value);
  if (!diagnostics) return emptyContentScript();

  return {
    ready: diagnostics.ready === true,
    portConnected: diagnostics.portConnected === true,
    lastHeartbeatAgeMs: readFiniteNumber(diagnostics.lastHeartbeatAgeMs),
    lastReadyAt: readFiniteNumber(diagnostics.lastReadyAt),
    lastReadyUrl: readString(diagnostics.lastReadyUrl),
    readinessSource: readString(diagnostics.readinessSource),
  };
}

function normalizeConfig(value: unknown): Record<string, unknown> | null {
  const config = toRecord(value);
  if (!config) return null;

  const modelProvider = readString(config.modelProvider) ?? readString(config.selectedProvider);
  const modelName = readString(config.modelName)
    ?? readString(config.selectedModel)
    ?? readString(config.defaultModel);

  return {
    ...config,
    ...(modelProvider ? { modelProvider } : {}),
    ...(modelName ? { modelName } : {}),
  };
}

function hasConfiguredModel(config: Record<string, unknown> | null | undefined): boolean {
  if (!config) return false;
  return Boolean(readString(config.modelProvider) && readString(config.modelName));
}

function createProbeNote(
  scope: BridgeDiagnosticNote['scope'],
  message: string,
  errorCode: string | null = null,
): BridgeDiagnosticNote {
  return {
    scope,
    status: 'error',
    message,
    ...(errorCode ? { errorCode } : {}),
  };
}

function extractProbeFailure(
  scope: ProbeScope,
  response: Record<string, unknown>,
): BridgeDiagnosticNote | null {
  if (response.success === false || typeof response.error === 'string') {
    return createProbeNote(
      scope,
      readString(response.error) ?? `${scope} probe failed`,
      readString(response.errorCode),
    );
  }
  return null;
}

/**
 * The attached browser a `--browser` name means: a key from the roster, or a
 * kind such as "chrome". A name that matches nothing is sent as written, so
 * the hub's own refusal says it is not connected.
 */
function probeBrowser(bridge: DiagnosticsBridge, named: string | null | undefined): string | null {
  if (!named) return null;
  const roster = bridge.topology?.browsers;
  return Array.isArray(roster) ? matchBrowser(roster, named) ?? named : named;
}

async function runBridgeProbe(
  bridge: DiagnosticsBridge,
  scope: ProbeScope,
  type: string,
  timeout: number,
  browser: string | null = null,
): Promise<{ payload: Record<string, unknown> | null; note: BridgeDiagnosticNote | null }> {
  try {
    // With several browsers attached the probe describes one of them: the
    // named one, or the default.
    const payload = await bridge.sendAndWait(
      browser
        ? { type: type as never, payload: {}, browser }
        : { type: type as never, payload: {} },
      { timeout },
    );
    return {
      payload,
      note: extractProbeFailure(scope, payload),
    };
  } catch (err) {
    return {
      payload: null,
      note: createProbeNote(
        scope,
        err instanceof Error ? err.message : String(err),
      ),
    };
  }
}

async function readVersionMetadata(): Promise<{
  packageVersion: string | null;
  serverJsonVersion: string | null;
  versionParityOk: boolean;
  notes: BridgeDiagnosticNote[];
}> {
  const notes: BridgeDiagnosticNote[] = [];
  let packageVersion: string | null = null;
  let serverJsonVersion: string | null = null;
  let serverJsonPackageVersion: string | null = null;

  try {
    const packageJson = JSON.parse(await readFile(VERSION_FILES.packageJson, 'utf8')) as Record<string, unknown>;
    packageVersion = readString(packageJson.version);
  } catch (err) {
    notes.push(createProbeNote('package', `Unable to read package.json version: ${err instanceof Error ? err.message : String(err)}`));
  }

  try {
    const serverJson = JSON.parse(await readFile(VERSION_FILES.serverJson, 'utf8')) as Record<string, unknown>;
    serverJsonVersion = readString(serverJson.version);
    const packages = Array.isArray(serverJson.packages) ? serverJson.packages : [];
    const firstPackage = toRecord(packages[0]);
    serverJsonPackageVersion = readString(firstPackage?.version);
  } catch (err) {
    notes.push(createProbeNote('package', `Unable to read server.json version: ${err instanceof Error ? err.message : String(err)}`));
  }

  const versions = [packageVersion, serverJsonVersion, serverJsonPackageVersion];
  const versionParityOk = versions.every((value) => value === FSB_MCP_VERSION);
  if (!versionParityOk) {
    notes.push(createProbeNote(
      'package',
      `Version mismatch: runtime=${FSB_MCP_VERSION}, package.json=${packageVersion ?? 'missing'}, server.json=${serverJsonVersion ?? 'missing'}, server package=${serverJsonPackageVersion ?? 'missing'}`,
    ));
  }

  return {
    packageVersion,
    serverJsonVersion,
    versionParityOk,
    notes,
  };
}

function withTopology(diagnostics: BridgeDiagnostics, topology: BridgeTopologyState): BridgeDiagnostics {
  return {
    ...diagnostics,
    bridgeMode: topology.mode,
    extensionConnected: topology.extensionConnected,
    bridgeTopology: topology,
    hubConnected: topology.hubConnected,
    relayCount: topology.relayCount,
    activeHubInstanceId: topology.activeHubInstanceId,
    lastExtensionHeartbeatAt: topology.lastExtensionHeartbeatAt,
    lastDisconnectReason: topology.lastDisconnectReason,
    extensionAttachment: topology.extensionAttachment,
  };
}

function uniqueNotes(notes: BridgeDiagnosticNote[]): BridgeDiagnosticNote[] {
  const seen = new Set<string>();
  const output: BridgeDiagnosticNote[] = [];
  for (const note of notes) {
    const key = `${note.scope}|${note.errorCode ?? ''}|${note.message}`;
    if (seen.has(key)) continue;
    seen.add(key);
    output.push(note);
  }
  return output;
}

function isContentScriptStale(contentScript: ContentScriptDiagnostics): boolean {
  return contentScript.lastHeartbeatAgeMs !== null && contentScript.lastHeartbeatAgeMs > CONTENT_SCRIPT_STALE_MS;
}

function getGuidanceForLayer(
  layer: BridgeDiagnosticLayer,
  snapshot: BridgeDiagnostics,
): { why: string; nextAction: string } {
  const firstConfigNote = snapshot.probeNotes?.find((note) => note.scope === 'config');
  const firstDiagnosticsNote = snapshot.probeNotes?.find((note) => note.scope === 'diagnostics');

  // --browser named one that is not attached. Every probe was refused for
  // that reason, so whatever layer the missing answers point at is not the
  // problem.
  if (
    layer !== 'package'
    && [firstConfigNote, firstDiagnosticsNote].some((note) => note?.message === 'browser_not_connected')
  ) {
    return {
      why: 'The browser named with --browser is not attached.',
      nextAction: 'Use a name from the "Browser <name>:" lines, or leave --browser out to ask the default one.',
    };
  }

  switch (layer) {
    case 'package':
      return {
        why: `Local MCP version metadata does not agree on ${FSB_MCP_VERSION}.`,
        nextAction: 'Reinstall or rebuild fsb-mcp-server so package.json, server.json, and the runtime version all match.',
      };
    case 'config':
      return {
        why: firstConfigNote?.message ?? 'The extension is attached, but no model provider and model name are configured.',
        nextAction: 'Open the FSB extension settings, choose a provider and model, then rerun doctor.',
      };
    case 'bridge':
      return {
        why: snapshot.bridgeMode === 'relay'
          ? 'This process is in relay mode without an active hub connection.'
          : 'The local MCP bridge is disconnected.',
        nextAction: 'Keep one fsb-mcp-server instance running as the bridge owner, then rerun status --watch.',
      };
    case 'auth':
      return {
        why: snapshot.lastDisconnectReason === 'extension_origin_pin_mismatch'
          ? 'A browser extension reached the bridge from an origin different from the paired extension ID.'
          : 'The extension reached the bridge, but its reverse-channel authorization was refused or revoked.',
        nextAction: 'Run `npx -y fsb-mcp-server@latest pair --reset`, then fully quit and reopen the browser.',
      };
    case 'extension':
      return {
        why: 'The local bridge is healthy, but no browser extension is attached to it.',
        nextAction: 'Open Chrome, Edge, or Brave with the FSB extension enabled and wait for it to attach.',
      };
    case 'no_browser_window':
      return {
        why: 'The FSB extension is attached, but its browser profile has no normal window open.',
        nextAction: 'Open a normal browser window in the attached profile, then rerun doctor.',
      };
    case 'content_script':
      return {
        why: isContentScriptStale(snapshot.contentScript)
          ? `The active tab (${snapshot.activeTab.pageType}) has a stale content-script heartbeat.`
          : `The active tab (${snapshot.activeTab.pageType}) does not have a ready content script.`,
        nextAction: 'Refresh the page or navigate to a normal website tab, then rerun status --watch.',
      };
    case 'tool_routing':
      return {
        why: firstDiagnosticsNote?.message ?? 'A required MCP route is unavailable in the extension bridge.',
        nextAction: 'Update the extension and MCP server to matching builds so the expected MCP routes exist.',
      };
    case 'healthy':
    default:
      return {
        why: 'Bridge topology, extension attach, config, and content-script probes all look healthy.',
        nextAction: 'Retry the MCP command. If one tool still fails, use that tool error for the next recovery step.',
      };
  }
}

export function classifyDoctorLayer(snapshot: BridgeDiagnostics): BridgeDiagnosticLayer {
  if (!snapshot.versionParityOk) {
    return 'package';
  }

  if (snapshot.bridgeMode === 'disconnected' || (snapshot.bridgeMode === 'relay' && !snapshot.hubConnected)) {
    return 'bridge';
  }

  // An authorization refusal and a plain absence look identical from here
  // otherwise, and the cures are opposite: one wants `pair --reset`, the other
  // wants the browser opened.
  if (
    !snapshot.extensionConnected
    && snapshot.lastDisconnectReason !== null
    && AUTH_DISCONNECT_REASONS.has(snapshot.lastDisconnectReason)
  ) {
    return 'auth';
  }

  if (!snapshot.extensionConnected) {
    return 'extension';
  }

  if (snapshot.extensionAttachment?.normalWindowCount === 0) {
    return 'no_browser_window';
  }

  const configProbeFailed = snapshot.probeNotes?.some((note) => note.scope === 'config') ?? false;
  const modelRequired = snapshot.builtInAI !== false && snapshot.extensionConfig !== undefined;
  if (configProbeFailed || (modelRequired && !hasConfiguredModel(snapshot.extensionConfig))) {
    return 'config';
  }

  const normalWebPage = Boolean(snapshot.activeTab.url) && snapshot.activeTab.restricted === false;
  if (
    normalWebPage
    && (snapshot.contentScript.ready === false || isContentScriptStale(snapshot.contentScript))
  ) {
    return 'content_script';
  }

  if (snapshot.probeNotes?.some((note) => note.errorCode === 'mcp_route_unavailable')) {
    return 'tool_routing';
  }

  return 'healthy';
}

export function applyDiagnosticClassification(snapshot: BridgeDiagnostics): BridgeDiagnostics {
  const diagnosticLayer = classifyDoctorLayer(snapshot);
  const guidance = getGuidanceForLayer(diagnosticLayer, snapshot);
  return {
    ...snapshot,
    diagnosticLayer,
    diagnosticCode: diagnosticLayer === 'no_browser_window' ? 'NO_BROWSER_WINDOW'
      : diagnosticLayer === 'auth' && snapshot.lastDisconnectReason === 'extension_origin_pin_mismatch'
        ? 'ORIGIN_PIN_MISMATCH' : null,
    diagnosticWhy: guidance.why,
    nextAction: guidance.nextAction,
  };
}

export function formatDiagnosticLayerLabel(layer: BridgeDiagnosticLayer): string {
  return DIAGNOSTIC_LAYER_LABELS[layer];
}

export function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function waitForExtensionConnection(
  bridge: DiagnosticsBridge,
  timeoutMs: number,
  pollMs = 100,
): Promise<boolean> {
  const deadline = Date.now() + timeoutMs;
  // The extension, as the name says. isConnected is also true for a phone,
  // which is no extension. With no phone attached the two are the same.
  while (Date.now() < deadline) {
    if (bridge.topology.extensionConnected) return true;
    await sleep(pollMs);
  }
  return bridge.topology.extensionConnected;
}

export async function collectBridgeDiagnostics(options: {
  waitForExtensionMs?: number;
  includeConfig?: boolean;
  includeTabs?: boolean;
  // Which attached browser the extension probes ask. Default: the default one.
  browser?: string | null;
} = {}, dependencies: BridgeDiagnosticsDependencies = {}): Promise<BridgeDiagnostics> {
  const dependencyRecord = ownDataRecord(dependencies);
  const bridgeFactory = typeof dependencyRecord?.bridgeFactory === 'function'
    ? dependencyRecord.bridgeFactory as () => DiagnosticsBridge
    : () => new Bridge();
  const adapterRegistry = dependencyRecord?.adapterRegistry as AgentProviderRegistry | undefined
    ?? defaultDoctorAdapterRegistry();
  const authReader = typeof dependencyRecord?.readBridgeAuthState === 'function'
    ? dependencyRecord.readBridgeAuthState as () => unknown
    : readPrivateBridgeAuthState;
  const inspectNativeHost = typeof dependencyRecord?.inspectNativeHost === 'function'
    ? dependencyRecord.inspectNativeHost as () => unknown | Promise<unknown>
    : () => null;
  const now = typeof dependencyRecord?.now === 'function'
    ? dependencyRecord.now as () => number
    : Date.now;
  const nowMs = readNowMs(now);
  const checkedAt = new Date(nowMs).toISOString();
  const adapterDiagnostics = await collectAdapterDoctorRows(adapterRegistry);
  const bridgeAuthMetadata = projectBridgeAuthMetadata(authReader, nowMs);
  const nativeHost = await collectNativeHostDoctor(inspectNativeHost);
  const bridge = bridgeFactory();
  const waitForExtensionMs = options.waitForExtensionMs ?? 1500;
  const versionMetadata = await readVersionMetadata();
  const notes = [...versionMetadata.notes];
  let diagnostics: BridgeDiagnostics = applyDiagnosticClassification({
    checkedAt,
    bridgeUrl: FSB_EXTENSION_BRIDGE_URL,
    bridgeMode: bridge.topology.mode,
    extensionConnected: bridge.topology.extensionConnected,
    bridgeTopology: bridge.topology,
    hubConnected: bridge.topology.hubConnected,
    relayCount: bridge.topology.relayCount,
    activeHubInstanceId: bridge.topology.activeHubInstanceId,
    lastExtensionHeartbeatAt: bridge.topology.lastExtensionHeartbeatAt,
    lastDisconnectReason: bridge.topology.lastDisconnectReason,
    packageVersion: versionMetadata.packageVersion,
    serverJsonVersion: versionMetadata.serverJsonVersion,
    versionParityOk: versionMetadata.versionParityOk,
    activeTab: emptyActiveTab(),
    contentScript: emptyContentScript(),
    compatibilityMatrix: ADAPTER_COMPATIBILITY_MATRIX,
    adapterDiagnostics,
    bridgeAuthMetadata,
    nativeHost,
    extensionConfig: undefined,
    bridgeClient: null,
    extensionAttachment: bridge.topology.extensionAttachment,
    tabsSummary: undefined,
    probeNotes: versionMetadata.notes.length > 0 ? versionMetadata.notes : undefined,
    diagnosticLayer: 'healthy',
    diagnosticWhy: '',
    nextAction: '',
    error: versionMetadata.notes[0]?.message,
  });

  try {
    await bridge.connect();
    if (!bridge.isConnected && waitForExtensionMs > 0) {
      await waitForExtensionConnection(bridge, waitForExtensionMs);
    }

    diagnostics = withTopology(diagnostics, bridge.topology);

    if (bridge.isConnected && options.includeConfig) {
      const { payload, note } = await runBridgeProbe(bridge, 'config', 'mcp:get-config', 5_000, probeBrowser(bridge, options.browser));
      if (note) notes.push(note);
      diagnostics.extensionConfig = normalizeConfig(payload?.config ?? payload);
    }

    if (bridge.isConnected) {
      const { payload, note } = await runBridgeProbe(bridge, 'diagnostics', 'mcp:get-diagnostics', 5_000, probeBrowser(bridge, options.browser));
      if (note) notes.push(note);
      if (typeof payload?.builtInAI === 'boolean') diagnostics.builtInAI = payload.builtInAI;
      diagnostics.activeTab = normalizeActiveTab(payload?.activeTab);
      diagnostics.contentScript = normalizeContentScript(payload?.contentScript);
      diagnostics.bridgeClient = toRecord(payload?.bridgeClient);
      const attachment = toRecord(payload?.attachment);
      if (attachment && typeof attachment.extensionId === 'string'
        && typeof attachment.extensionVersion === 'string'
        && typeof attachment.installInstanceId === 'string'
        && typeof attachment.normalWindowCount === 'number') {
        diagnostics.extensionAttachment = {
          extensionId: attachment.extensionId,
          extensionVersion: attachment.extensionVersion,
          installInstanceId: attachment.installInstanceId,
          normalWindowCount: attachment.normalWindowCount,
          connectedAt: typeof attachment.connectedAt === 'string' ? attachment.connectedAt : null,
        };
      }
      if (options.includeTabs) {
        const summary = toRecord(payload?.tabsSummary);
        diagnostics.tabsSummary = summary && typeof summary.totalTabs === 'number'
          ? { totalTabs: summary.totalTabs,
              activeTabId: typeof summary.activeTabId === 'number' ? summary.activeTabId : null }
          : undefined;
      }
    }
  } catch (err) {
    notes.push(createProbeNote('connect', err instanceof Error ? err.message : String(err)));
    diagnostics = withTopology(diagnostics, bridge.topology);
  } finally {
    bridge.disconnect();
  }

  const probeNotes = uniqueNotes(notes);
  diagnostics = applyDiagnosticClassification({
    ...diagnostics,
    checkedAt,
    probeNotes: probeNotes.length > 0 ? probeNotes : undefined,
    error: probeNotes[0]?.message,
  });

  return diagnostics;
}

export function getLocalHttpEndpoint(host = DEFAULT_HTTP_HOST, port = DEFAULT_HTTP_PORT): string {
  return `http://${host}:${port}/mcp`;
}

export async function watchBridgeDiagnostics(options: {
  intervalMs?: number;
  waitForExtensionMs?: number;
  includeConfig?: boolean;
  includeTabs?: boolean;
  browser?: string | null;
  onUpdate: (diagnostics: BridgeDiagnostics) => void | Promise<void>;
}, dependencies: BridgeDiagnosticsDependencies = {}): Promise<void> {
  const intervalMs = Math.max(250, options.intervalMs ?? 1000);
  let stopped = false;

  const stop = (): void => {
    stopped = true;
  };

  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);

  try {
    while (!stopped) {
      const diagnostics = await collectBridgeDiagnostics({
        waitForExtensionMs: options.waitForExtensionMs,
        includeConfig: options.includeConfig,
        includeTabs: options.includeTabs,
        browser: options.browser,
      }, dependencies);
      await options.onUpdate(diagnostics);
      if (stopped) break;
      await sleep(intervalMs);
    }
  } finally {
    process.off('SIGINT', stop);
    process.off('SIGTERM', stop);
  }
}
