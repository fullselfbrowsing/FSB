'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');

test('extension diagnostics expose only regular windows and tabs', async () => {
  const source = fs.readFileSync(path.join(__dirname, '../extension/background.js'), 'utf8');
  const functions = source.slice(source.indexOf('function getContentScriptDiagnosticsForTab'), source.indexOf('// Enhanced content script injection'));
  const regular = { id: 1, windowId: 10, incognito: false, title: 'Public page', url: 'https://example.test/' };
  const privateTab = { id: 2, windowId: 20, incognito: true, title: 'Private title', url: 'https://private.test/secret' };
  const { listBrowsers } = await import('../mcp/build/tools/browsers.js');
  for (const tabs of [[regular], [privateTab, regular], [regular, privateTab], [privateTab]]) {
    const active = tabs[tabs.length - 1];
    const chrome = {
      tabs: { query: async query => query.active ? [active] : tabs },
      windows: { getAll: async () => tabs.map(tab => ({ id: tab.windowId, incognito: tab.incognito })) },
      runtime: { getManifest: () => ({ version: 'test' }) },
      storage: { local: { get: async () => ({ mcpInstallInstanceId: 'test-install' }) } },
    };
    const diagnostics = await vm.runInNewContext(functions + '\ncollectMcpDiagnosticsSnapshot()', {
      chrome, contentScriptPorts: new Map(), contentScriptReadyStatus: new Map(), isRestrictedURL: () => false,
      FsbPlatform: { caps: { builtInAI: false } },
    });
    assert.equal(diagnostics.incognitoExcluded, true);
    assert.equal(diagnostics.builtInAI, false);
    assert.equal(diagnostics.tabsSummary.totalTabs, Number(tabs.includes(regular)));
    assert.equal(diagnostics.tabsSummary.totalWindows, Number(tabs.includes(regular)));
    assert.equal(diagnostics.attachment.normalWindowCount, Number(tabs.includes(regular)));
    if (active.incognito) assert.equal(diagnostics.activeTab, null);
    else assert.equal(diagnostics.activeTab.title, regular.title);
    const bridge = {
      browserRoster: null, refusedBrowsers: [], topology: { extensionConnected: true },
      sendAndWait: async () => diagnostics,
    };
    const roster = await listBrowsers(bridge, {}, { otherProfiles: async () => [] });
    assert.equal(roster.browsers[0].activeTab?.url ?? null, active.incognito ? null : regular.url);
    assert.equal(roster.browsers[0].tabs, Number(tabs.includes(regular)));
    assert.equal(roster.browsers[0].windows, Number(tabs.includes(regular)));
    assert.doesNotMatch(JSON.stringify([diagnostics, roster]), /Private title|private\.test/);
  }
});

const attachment = {
  extensionId: 'a'.repeat(32),
  extensionVersion: '0.9.91',
  installInstanceId: 'install-fixture',
  normalWindowCount: 2,
  connectedAt: '2026-09-29T00:00:00.000Z'
};

async function modules() {
  return import('../mcp/build/diagnostics.js');
}

test('doctor classifies a connected extension with zero normal windows', async () => {
  const diagnostics = await modules();
  const snapshot = diagnostics.applyDiagnosticClassification({
    versionParityOk: true,
    extensionConnected: true,
    bridgeMode: 'relay',
    hubConnected: true,
    extensionAttachment: { ...attachment, normalWindowCount: 0 },
    probeNotes: [],
    activeTab: { url: '', restricted: true, pageType: 'No active tab' },
    contentScript: { ready: false }
  });
  assert.equal(snapshot.diagnosticLayer, 'no_browser_window');
  assert.equal(snapshot.diagnosticCode, 'NO_BROWSER_WINDOW');
  assert.equal(snapshot.extensionAttachment.normalWindowCount, 0);
});

test('origin pin mismatch gives pair reset guidance', async () => {
  const diagnostics = await modules();
  const snapshot = diagnostics.applyDiagnosticClassification({
    versionParityOk: true,
    extensionConnected: false,
    bridgeMode: 'hub',
    hubConnected: true,
    lastDisconnectReason: 'extension_origin_pin_mismatch',
    probeNotes: []
  });
  assert.equal(snapshot.diagnosticLayer, 'auth');
  assert.equal(snapshot.diagnosticCode, 'ORIGIN_PIN_MISMATCH');
  assert.match(snapshot.nextAction, /pair --reset/);
});

for (const mode of ['hub', 'relay']) {
  test(`${mode} diagnostics use the diagnostic route for accurate tab counts`, async () => {
    const diagnostics = await modules();
    const calls = [];
    const topology = {
      instanceId: `fixture-${mode}`, mode, hubConnected: true, extensionConnected: true,
      relayCount: mode === 'hub' ? 1 : 0, pendingRequestCount: 0,
      activeHubInstanceId: 'fixture-hub', lastExtensionHeartbeatAt: Date.now(),
      lastDisconnectReason: null, extensionAttachment: attachment
    };
    const bridge = {
      topology, isConnected: true, async connect() {}, disconnect() {},
      async sendAndWait(message) {
        calls.push(message.type);
        return { success: true,
          activeTab: { id: 5, url: 'https://example.com', windowId: 1, restricted: false, pageType: 'Web page' },
          contentScript: { ready: true, portConnected: true },
          builtInAI: false, tabsSummary: { totalTabs: 7, activeTabId: 5 }, attachment };
      }
    };
    const snapshot = await diagnostics.collectBridgeDiagnostics(
      { waitForExtensionMs: 0, includeConfig: false, includeTabs: true },
      { bridgeFactory: () => bridge, readBridgeAuthState: () => null }
    );
    assert.deepEqual(calls, ['mcp:get-diagnostics']);
    assert.equal(snapshot.tabsSummary.totalTabs, 7);
    assert.equal(snapshot.builtInAI, false);
    assert.equal(snapshot.extensionAttachment.installInstanceId, attachment.installInstanceId);
    assert.equal(snapshot.extensionAttachment.extensionId, 'a'.repeat(32));
  });
}
