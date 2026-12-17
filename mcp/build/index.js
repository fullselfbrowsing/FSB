#!/usr/bin/env node
import { fileURLToPath } from 'node:url';
import { BrowserStdioTransport } from './stdio-transport.js';
import { createRuntime } from './runtime.js';
import { collectBridgeDiagnostics, formatDiagnosticLayerLabel, getLocalHttpEndpoint, waitForExtensionConnection, watchBridgeDiagnostics, } from './diagnostics.js';
import { WebSocketBridge } from './bridge.js';
import { startServeDelegation } from './agent-providers/serve-delegation.js';
import { DEFAULT_HTTP_HOST, DEFAULT_HTTP_PORT, FSB_EXTENSION_BRIDGE_URL, FSB_MCP_VERSION, } from './version.js';
import { getSetupSections, runInstall, runUninstall, startNativeHostAutoRefresh, } from './install.js';
import { createProductionNativeHostCliOperations, inspectProductionNativeHost, } from './native-host-production.js';
import { pushMcpClientInventory } from './client-inventory.js';
import { shutdownWhenStdinEnds } from './stdin-shutdown.js';
import { FSB_EXT_PROTOCOL, formatPairingCode, readBridgeAuthState, resetBridgePairing, rotateBridgeSessionSecret, } from './bridge-auth.js';
const productionNativeHostCliOperations = createProductionNativeHostCliOperations();
const productionNativeHostDiagnostics = Object.freeze({
    inspectNativeHost: inspectProductionNativeHost,
});
function parseArgs(argv) {
    const flags = {};
    const seenLongFlags = new Set();
    let nativeSyntaxInvalid = false;
    let command = 'stdio';
    for (let index = 0; index < argv.length; index += 1) {
        const arg = argv[index];
        if (arg.startsWith('--')) {
            const trimmed = arg.slice(2);
            const separatorIndex = trimmed.indexOf('=');
            const key = separatorIndex === -1 ? trimmed : trimmed.slice(0, separatorIndex);
            const inlineValue = separatorIndex === -1
                ? undefined
                : trimmed.slice(separatorIndex + 1);
            if (seenLongFlags.has(key))
                nativeSyntaxInvalid = true;
            seenLongFlags.add(key);
            if (inlineValue !== undefined) {
                flags[key] = inlineValue;
            }
            else if (argv[index + 1] && !argv[index + 1].startsWith('-')) {
                flags[key] = argv[index + 1];
                index += 1;
            }
            else {
                flags[key] = true;
            }
            continue;
        }
        if (arg.startsWith('-')) {
            if (arg === '-h')
                flags.help = true;
            else if (arg === '-j')
                flags.json = true;
            else
                nativeSyntaxInvalid = true;
            continue;
        }
        if (command === 'stdio') {
            command = arg;
        }
        else {
            nativeSyntaxInvalid = true;
        }
    }
    const nativeSubcommand = (command === 'install' || command === 'uninstall')
        && Object.hasOwn(flags, 'native-host');
    if (nativeSubcommand && nativeSyntaxInvalid) {
        flags['native-cli-invalid'] = true;
    }
    if (flags.help === true && !nativeSubcommand) {
        command = 'help';
    }
    return { command, flags };
}
function readStringFlag(flags, name, fallback) {
    const value = flags[name];
    return typeof value === 'string' && value.length > 0 ? value : fallback;
}
function readNumberFlag(flags, name, fallback) {
    const value = flags[name];
    if (typeof value === 'string') {
        const parsed = Number.parseInt(value, 10);
        if (Number.isFinite(parsed))
            return parsed;
    }
    return fallback;
}
/** The browser `status` or `doctor` should ask, when one is named. */
function readBrowserFlag(flags) {
    const name = readStringFlag(flags, 'browser', '').trim().toLowerCase();
    return name ? name : null;
}
function isJson(flags) {
    return flags.json === true;
}
function printHelp() {
    console.log(`FSB MCP Server ${FSB_MCP_VERSION}

Usage:
  fsb-mcp-server                     Start the stdio MCP server
  fsb-mcp-server stdio              Start the stdio MCP server
  fsb-mcp-server serve              Start a local Streamable HTTP MCP server
  fsb-mcp-server pair [--reset]     Diagnostic/backward-compatible bridge credential command
  fsb-mcp-server status             Show bridge and extension status
  fsb-mcp-server doctor             Diagnose the primary MCP failure layer
  fsb-mcp-server setup              Print install snippets for common MCP clients
  fsb-mcp-server wait-for-extension Wait until the extension connects
  fsb-mcp-server install             Install FSB to an MCP client config (22 platforms)
  fsb-mcp-server install --list      Show all platforms with detection status
  fsb-mcp-server uninstall           Remove FSB from an MCP client config
  fsb-mcp-server install --native-host [--browser <chrome|edge|brave|chromium>] [--extension-id <id>] Install the selected browser native messaging host
  fsb-mcp-server uninstall --native-host [--browser <chrome|edge|brave|chromium>] Remove the selected browser native messaging host

Options:
  --host <host>       HTTP listen host for \`serve\` (default: ${DEFAULT_HTTP_HOST})
  --port <port>       HTTP listen port for \`serve\` (default: ${DEFAULT_HTTP_PORT})
  --timeout <ms>      Wait timeout for diagnostics / wait-for-extension
  --watch             Continuously refresh \`status\`
  --interval <ms>     Poll interval for \`status --watch\` (default: 1000)
  --json              Emit machine-readable JSON for status or doctor
  --browser <name>    With several browsers attached, the one \`status\` or
                      \`doctor\` asks: a name they list (chrome-4187c196),
                      or chrome / safari (default: where unnamed calls go)
`);
}
const DOCTOR_COMPATIBILITY_LABELS = {
    supported: 'Supported',
    degraded: 'Degraded',
    unsupported: 'Unsupported',
};
const DOCTOR_NATIVE_INSTALL_LABELS = {
    installed: 'Installed',
    not_installed: 'Not installed',
    invalid: 'Invalid',
    unavailable: 'Unavailable',
};
const DOCTOR_NATIVE_REGISTRATION_LABELS = {
    valid: 'Valid',
    missing: 'Missing',
    invalid: 'Invalid',
    unavailable: 'Unavailable',
};
const DOCTOR_NATIVE_ALLOWLIST_LABELS = {
    matches: 'Matches',
    mismatch: 'Mismatch',
    not_reported: 'Not reported',
};
const DOCTOR_NATIVE_LAUNCHER_LABELS = {
    reachable: 'Reachable',
    missing: 'Missing',
    invalid: 'Invalid',
    unavailable: 'Unavailable',
};
const DOCTOR_NATIVE_DAEMON_LABELS = {
    reachable: 'Reachable',
    offline: 'Offline',
    unavailable: 'Unavailable',
};
function formatDoctorTimestamp(timestamp) {
    if (timestamp === null)
        return 'Not reported';
    const date = new Date(timestamp);
    return Number.isNaN(date.getTime()) ? 'Not reported' : date.toISOString();
}
export function formatHeartbeat(lastHeartbeatAt, nowMs = Date.now()) {
    if (lastHeartbeatAt === null)
        return 'none';
    const ageMs = Math.max(0, nowMs - lastHeartbeatAt);
    if (ageMs > 10_000)
        return 'stale';
    return `${(ageMs / 1000).toFixed(ageMs >= 5_000 ? 0 : 1)}s`;
}
export function buildCompactStatusFields(diagnostics, nowMs = Date.now()) {
    return [
        ['Mode', diagnostics.bridgeMode],
        ['Ext', diagnostics.extensionConnected ? 'yes' : 'no'],
        ['Heartbeat', formatHeartbeat(diagnostics.lastExtensionHeartbeatAt, nowMs)],
        ['Hub', diagnostics.hubConnected ? 'yes' : 'no'],
        ['Relays', String(diagnostics.relayCount)],
        ['Disconnect', diagnostics.lastDisconnectReason ?? 'none'],
        ['Layer', diagnostics.diagnosticLayer],
        ...(diagnostics.diagnosticCode ? [['Code', diagnostics.diagnosticCode]] : []),
    ];
}
function formatExtensionAttachment(diagnostics) {
    const attachment = diagnostics.extensionAttachment;
    if (!attachment)
        return [];
    return [
        `Extension ID: ${attachment.extensionId}`,
        `Extension version: ${attachment.extensionVersion}`,
        `Install instance: ${attachment.installInstanceId}`,
        `Normal windows: ${attachment.normalWindowCount}`,
        `Connected at: ${attachment.connectedAt ?? 'not reported'}`,
    ];
}
const BROWSER_REFUSAL_TEXT = {
    extension_origin_pin_mismatch: 'bridge pairing is bound to another extension. Cure: npx -y fsb-mcp-server@latest pair --reset',
    browser_limit_reached: 'too many browsers are attached',
    another_extension_attached: 'another extension ID is attached, and one is served at a time. Close the browser running the other build, or disable FSB there',
};
/** Every attached browser, and any that tried to attach and was turned away. */
function formatBrowsers(diagnostics) {
    const topology = diagnostics.bridgeTopology;
    const lines = [];
    const browsers = Array.isArray(topology?.browsers) ? topology.browsers : [];
    // One line per browser: each Chrome profile is its own, and the name at the
    // start is what --browser, FSB_BROWSER and the `browser` argument take.
    for (const browser of browsers) {
        const facts = [
            browser.extensionVersion ? `extension ${browser.extensionVersion}` : 'extension version unknown',
            ...(typeof browser.windows === 'number'
                ? [`${browser.windows} ${browser.windows === 1 ? 'window' : 'windows'}`]
                : []),
            browser.authorized ? 'paired' : 'unpaired',
        ];
        lines.push(`Browser ${browser.key}: ${facts.join(', ')}`);
    }
    for (const refusal of Array.isArray(topology?.refusedBrowsers) ? topology.refusedBrowsers : []) {
        const who = refusal.extensionId ? `${refusal.kind} extension ${refusal.extensionId}` : refusal.kind;
        lines.push(`Browser not attached: ${who} (${BROWSER_REFUSAL_TEXT[refusal.reason] ?? refusal.reason})`);
    }
    return lines;
}
function formatFieldLines(fields) {
    return fields.map(([label, value]) => `${label}: ${value}`);
}
function formatFieldRow(fields) {
    return fields.map(([label, value]) => `${label}: ${value}`).join(' | ');
}
export function formatStatus(diagnostics) {
    const lines = [
        `FSB MCP status @ ${diagnostics.checkedAt}`,
        `Bridge endpoint: ${diagnostics.bridgeUrl}`,
        ...formatFieldLines(buildCompactStatusFields(diagnostics)),
        `Detected: ${formatDiagnosticLayerLabel(diagnostics.diagnosticLayer)}`,
        `Why: ${diagnostics.diagnosticWhy}`,
        `Next action: ${diagnostics.nextAction}`,
    ];
    if (diagnostics.builtInAI === false) {
        lines.push('Extension mode: MCP-only');
    }
    else if (diagnostics.extensionConfig) {
        const provider = diagnostics.extensionConfig.modelProvider ?? 'unknown';
        const model = diagnostics.extensionConfig.modelName ?? 'unknown';
        lines.push(`Extension model: ${provider} / ${model}`);
    }
    lines.push(...formatExtensionAttachment(diagnostics));
    lines.push(...formatBrowsers(diagnostics));
    if (diagnostics.tabsSummary) {
        lines.push(`Open tabs: ${diagnostics.tabsSummary.totalTabs}`);
        lines.push(`Active tab ID: ${diagnostics.tabsSummary.activeTabId ?? 'none'}`);
    }
    if (diagnostics.activeTab.url) {
        lines.push(`Active page: ${diagnostics.activeTab.pageType} (${diagnostics.activeTab.url})`);
    }
    lines.push(`Content script: ${diagnostics.contentScript.ready ? 'ready' : 'not ready'} (${diagnostics.contentScript.readinessSource ?? 'none'})`);
    for (const note of diagnostics.probeNotes ?? []) {
        lines.push(`Note: [${note.scope}] ${note.message}`);
    }
    return `${lines.join('\n')}\n`;
}
export function formatWatchSnapshot(diagnostics) {
    const lines = [
        `FSB MCP status watch @ ${diagnostics.checkedAt}`,
        formatFieldRow(buildCompactStatusFields(diagnostics)),
    ];
    if (diagnostics.activeTab.url) {
        lines.push(`Active page: ${diagnostics.activeTab.pageType} (${diagnostics.activeTab.url})`);
    }
    lines.push(...formatExtensionAttachment(diagnostics));
    lines.push(...formatBrowsers(diagnostics));
    if (diagnostics.probeNotes && diagnostics.probeNotes.length > 0) {
        lines.push(`Note: ${diagnostics.probeNotes[0].message}`);
    }
    return `${lines.join('\n')}\n`;
}
export function formatDoctor(diagnostics) {
    const lines = [
        `FSB MCP doctor @ ${diagnostics.checkedAt}`,
        `Detected: ${formatDiagnosticLayerLabel(diagnostics.diagnosticLayer)}`,
        `Why: ${diagnostics.diagnosticWhy}`,
        `Next action: ${diagnostics.nextAction}`,
        ...formatFieldLines(buildCompactStatusFields(diagnostics)),
        ...formatExtensionAttachment(diagnostics),
        ...formatBrowsers(diagnostics),
    ];
    if (diagnostics.activeTab.url) {
        lines.push(`Active page: ${diagnostics.activeTab.pageType} (${diagnostics.activeTab.url})`);
    }
    for (const note of diagnostics.probeNotes ?? []) {
        lines.push(`Note: [${note.scope}] ${note.message}`);
    }
    lines.push('');
    lines.push(`Adapter compatibility (matrix schema ${diagnostics.compatibilityMatrix.schemaVersion}):`);
    for (const adapter of diagnostics.adapterDiagnostics) {
        const contract = diagnostics.compatibilityMatrix.adapters.find((candidate) => candidate.adapterId === adapter.adapterId);
        lines.push(`- ${adapter.displayLabel} (${adapter.adapterId})`);
        lines.push(`  Binary: ${adapter.binaryPath ?? 'Not found'}`);
        lines.push(`  Version: ${adapter.detectedVersion ?? 'Not reported'}`);
        lines.push(`  Compatibility: ${DOCTOR_COMPATIBILITY_LABELS[adapter.compatibilityStatus]}`);
        lines.push(`  Reason: ${adapter.compatibilityReason}`);
        lines.push(`  Profile: ${adapter.profileVersion}`);
        lines.push(`  Minimum version: ${contract?.minimumVersion ?? 'Not reported'}`);
        lines.push(`  Tested through: ${contract?.testedThroughVersion ?? 'Not reported'}`);
        lines.push('  Auth: Not reported');
    }
    const auth = diagnostics.bridgeAuthMetadata;
    lines.push('');
    lines.push('Bridge auth:');
    lines.push(`  Shared secret: ${auth.sharedSecretPresent ? 'Present' : 'Not present'}`);
    lines.push(`  Secret rotated at: ${formatDoctorTimestamp(auth.secretRotatedAt)}`);
    lines.push(`  Secret rotation age: ${auth.secretRotationAgeMs === null ? 'Not reported' : `${auth.secretRotationAgeMs} ms`}`);
    const nativeHost = diagnostics.nativeHost;
    lines.push('');
    lines.push('Native messaging host:');
    lines.push(`  Install state: ${DOCTOR_NATIVE_INSTALL_LABELS[nativeHost.installState]}`);
    lines.push(`  Expected location: ${nativeHost.expectedLocation}`);
    lines.push(`  Manifest/registry: ${DOCTOR_NATIVE_REGISTRATION_LABELS[nativeHost.registration]}`);
    lines.push(`  Extension allowlist: ${DOCTOR_NATIVE_ALLOWLIST_LABELS[nativeHost.allowlist]}`);
    lines.push(`  Launcher: ${DOCTOR_NATIVE_LAUNCHER_LABELS[nativeHost.launcher]}`);
    lines.push(`  Daemon: ${DOCTOR_NATIVE_DAEMON_LABELS[nativeHost.daemon]}`);
    lines.push(`  Reason: ${nativeHost.reason}`);
    lines.push('');
    lines.push('Install paths:');
    lines.push('- Stdio: npx -y fsb-mcp-server@latest');
    lines.push(`- Streamable HTTP: ${getLocalHttpEndpoint()}`);
    return `${lines.join('\n')}\n`;
}
function buildCursorDeeplink() {
    // An install link carries one server's config, base64-encoded, with the
    // server name in its own parameter. Grok Build, formerly Cursor, kept the
    // cursor:// scheme and handler id when it was renamed.
    const config = {
        command: 'npx',
        args: ['-y', 'fsb-mcp-server@latest'],
    };
    const encoded = Buffer.from(JSON.stringify(config)).toString('base64');
    return `cursor://anysphere.cursor-deeplink/mcp/install?name=fsb&config=${encodeURIComponent(encoded)}`;
}
function printSetup() {
    const sections = getSetupSections(getLocalHttpEndpoint(), buildCursorDeeplink());
    const lines = ['FSB MCP install snippets'];
    for (const section of sections) {
        lines.push('');
        lines.push(section.title);
        for (const line of section.lines) {
            lines.push('  ' + line);
        }
    }
    console.log(lines.join('\n'));
}
async function runStdioServer() {
    // A stdio server lives only as long as its MCP client, so it gives way to
    // the long-lived local service on DEFAULT_HTTP_PORT: it joins that
    // service's hub as a relay, and hands the hub port over when asked.
    const runtime = createRuntime({
        bridge: new WebSocketBridge({ daemonHealthPort: DEFAULT_HTTP_PORT }),
    });
    // Remember when Safari was last attached, so a call can wait for it to wake.
    runtime.bridge.rememberBrowsers();
    const transport = new BrowserStdioTransport();
    await runtime.server.connect(transport);
    // Keep an installed local helper current. The check runs in a detached
    // process that writes nothing to this server's stdio, and it starts on the
    // next turn of the event loop so an initialize request already waiting on
    // stdin is answered first.
    setImmediate(() => {
        startNativeHostAutoRefresh({ entryPath: fileURLToPath(import.meta.url) });
    });
    // Runs once. The client's agents are released first, so the tabs it opened
    // become orphans another agent may close; releaseAll is capped and never
    // throws, so a stalled bridge cannot keep the process alive.
    let shuttingDown = null;
    const shutdown = () => {
        if (shuttingDown)
            return shuttingDown;
        console.error('[FSB MCP] Shutting down...');
        shuttingDown = (async () => {
            try {
                await runtime.agentScope.releaseAll(runtime.bridge, 'mcp-client-exited');
            }
            catch {
                // best-effort: the extension's own disconnect grace still applies
            }
            runtime.bridge.disconnect();
            process.exit(0);
        })();
        return shuttingDown;
    };
    process.on('SIGTERM', shutdown);
    process.on('SIGINT', shutdown);
    // Without this, a host that exits by closing the pipe leaves the bridge
    // running -- and holding the port -- forever.
    shutdownWhenStdinEnds(process.stdin, () => {
        console.error('[FSB MCP] stdin closed by the host; shutting down.');
        shutdown();
    });
    try {
        await runtime.bridge.connect();
        void pushMcpClientInventory(runtime.bridge);
    }
    catch (err) {
        console.error('[FSB MCP] WebSocket bridge failed to start (running in disconnected mode):', err);
    }
    finally {
        transport.finishBridgeStartup();
    }
    console.error(`[FSB MCP] Server started (stdio + WebSocket bridge in ${runtime.bridge.currentMode} mode)`);
}
async function runHttpMode(flags) {
    const host = readStringFlag(flags, 'host', DEFAULT_HTTP_HOST);
    const port = readNumberFlag(flags, 'port', DEFAULT_HTTP_PORT);
    const lifecycle = await startServeDelegation({
        host,
        port,
        dependencies: {
            prepareBridgeAuth: () => {
                if (!readBridgeAuthState())
                    rotateBridgeSessionSecret();
            },
        },
    });
    console.error(`[FSB MCP] Streamable HTTP server started at ${lifecycle.endpoint}`);
    console.error(`[FSB MCP] Health endpoint: ${lifecycle.healthEndpoint}`);
    console.error(`[FSB MCP] Extension bridge mode: ${lifecycle.bridge.currentMode}`);
}
export function runPair(flags) {
    let state = readBridgeAuthState();
    if (!state) {
        console.error('No current bridge session. Start `fsb-mcp-server serve` first.');
        process.exitCode = 1;
        return;
    }
    const didReset = flags.reset === true;
    if (didReset) {
        state = resetBridgePairing();
    }
    if (isJson(flags)) {
        if (didReset) {
            console.error('Previous extension binding and bridge session revoked; the next authenticated extension Origin will be bound.');
        }
        console.log(JSON.stringify({
            protocol: FSB_EXT_PROTOCOL,
            pairingCode: formatPairingCode(state),
            rotatedAt: state.rotatedAt,
        }));
        return;
    }
    const lines = [
        ...(didReset
            ? ['WARNING: Previous extension binding and bridge session revoked; the next authenticated extension Origin will be bound.']
            : []),
        'Pairing grants extension reverse-request authority for this local daemon session.',
        'Diagnostic pairing code (current extension builds connect automatically):',
        formatPairingCode(state),
    ];
    process.stdout.write(`${lines.join('\n')}\n`);
}
async function runStatus(flags) {
    const waitForExtensionMs = readNumberFlag(flags, 'timeout', 1500);
    const intervalMs = readNumberFlag(flags, 'interval', 1000);
    if (flags.watch === true) {
        await watchBridgeDiagnostics({
            intervalMs,
            waitForExtensionMs,
            includeConfig: true,
            includeTabs: true,
            browser: readBrowserFlag(flags),
            onUpdate: (diagnostics) => {
                if (isJson(flags)) {
                    process.stdout.write(`${JSON.stringify(diagnostics)}\n`);
                    return;
                }
                if (process.stdout.isTTY) {
                    process.stdout.write('\x1Bc');
                }
                process.stdout.write(formatWatchSnapshot(diagnostics));
            },
        }, productionNativeHostDiagnostics);
        return;
    }
    const diagnostics = await collectBridgeDiagnostics({
        waitForExtensionMs,
        includeConfig: true,
        includeTabs: true,
        browser: readBrowserFlag(flags),
    }, productionNativeHostDiagnostics);
    if (isJson(flags)) {
        console.log(JSON.stringify(diagnostics, null, 2));
        return;
    }
    process.stdout.write(formatStatus(diagnostics));
}
async function runDoctor(flags) {
    const diagnostics = await collectBridgeDiagnostics({
        waitForExtensionMs: readNumberFlag(flags, 'timeout', 2500),
        includeConfig: true,
        includeTabs: true,
        browser: readBrowserFlag(flags),
    }, productionNativeHostDiagnostics);
    if (isJson(flags)) {
        console.log(JSON.stringify(diagnostics, null, 2));
    }
    else {
        process.stdout.write(formatDoctor(diagnostics));
    }
    process.exitCode = diagnostics.diagnosticLayer === 'healthy' ? 0 : 1;
}
async function runWaitForExtension(flags) {
    const bridge = new WebSocketBridge();
    const timeoutMs = readNumberFlag(flags, 'timeout', 15_000);
    try {
        await bridge.connect();
    }
    catch (err) {
        console.error('[FSB MCP] Failed to start bridge while waiting for extension:', err);
        process.exitCode = 1;
        return;
    }
    const connected = await waitForExtensionConnection(bridge, timeoutMs);
    bridge.disconnect();
    if (connected) {
        console.log('FSB extension connected.');
        return;
    }
    console.error(`Timed out waiting for the FSB extension to connect to ${FSB_EXTENSION_BRIDGE_URL}.`);
    process.exitCode = 1;
}
async function main() {
    const { command, flags } = parseArgs(process.argv.slice(2));
    switch (command) {
        case 'stdio':
            await runStdioServer();
            return;
        case 'serve':
        case 'http':
            await runHttpMode(flags);
            return;
        case 'status':
            await runStatus(flags);
            return;
        case 'doctor':
            await runDoctor(flags);
            return;
        case 'pair':
            runPair(flags);
            return;
        case 'setup':
            printSetup();
            return;
        case 'wait-for-extension':
            await runWaitForExtension(flags);
            return;
        case 'help':
            printHelp();
            return;
        case 'install':
            await runInstall(flags, productionNativeHostCliOperations);
            return;
        case 'uninstall':
            await runUninstall(flags, productionNativeHostCliOperations);
            return;
        default:
            throw new Error(`Unknown command: ${command}`);
    }
}
main().catch((err) => {
    console.error('[FSB MCP] Fatal:', err);
    process.exit(1);
});
//# sourceMappingURL=index.js.map