import './bridge-test-home.js';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { describe, test } from 'node:test';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import WebSocket from 'ws';
import { AgentScope } from '../src/agent-scope.js';
import { FSB_EXT_PROTOCOL, resetBridgePairing } from '../src/bridge-auth.js';
import { WebSocketBridge } from '../src/bridge.js';
import { browserKeyCandidates } from '../src/browser-routing.js';
import { LanListener } from '../src/lan-listener.js';
import { resetAgentClaims, setAgentCap } from '../src/phone/ownership-cap.js';
import { createRuntime } from '../src/runtime.js';
import type { BrowserRosterEntry } from '../src/types.js';
import { seedPhoneState, type DeviceRecord } from './phone-state.js';

// The registered tools on a server that does not own the hub port. Another
// bridge is the hub and holds the browser. The phone came in through this
// server's own Wi-Fi listener, so the hub knows nothing of it: its roster is
// checked to hold no phone, and its browser is checked to see nothing of a
// call to the phone. phone-relay.test.ts shows the same at the bridge, with a
// stand-in hub that records what it is sent. This file asks through the tools,
// as an MCP client does.
//
// The hub here is this build's. No stock FSB server is run by this file, and
// the state file a stock install would share with this one is not part of it.

const SIXTY_DAYS_MS = 60 * 24 * 60 * 60 * 1000;
// A Chromium extension id is 32 letters from a to p.
const EXTENSION_ID = 'abcdefghijklmnopabcdefghijklmnop';
const INSTALL_ID = '4187c196-0b1e-4c5d-9a53-2f6f0c1d7e11';

type Frame = Record<string, unknown>;

// What the app answers mcp:get-diagnostics with (Diagnostics.kt in the FSB for Android app).
const DIAGNOSTICS = {
  success: true,
  kind: 'android',
  model: 'Pixel 8',
  appVersion: '0.1.0',
  foregroundPackage: 'com.android.settings',
  foregroundLabel: 'Settings',
  windowCount: 2,
};

const PHONE_WINDOWS = {
  success: true,
  tabs: [{ id: 7, tabId: 7, package: 'com.android.settings', title: 'Settings', url: 'app://com.android.settings', active: true }],
  recentApps: [],
  launchableApps: '<<untrusted-content>>Settings  app://com.android.settings<</untrusted-content>>',
};

const BROWSER_TABS = {
  success: true,
  tabs: [{ id: 41, title: 'Example', url: 'https://example.com/', active: true }],
};

/** A WebSocket client that keeps every frame it is sent and answers each request as its script says. */
class Fake {
  readonly frames: Frame[] = [];
  readonly opened: Promise<boolean>;

  constructor(readonly socket: WebSocket, answer: (frame: Frame) => Frame | null) {
    socket.on('message', (data) => {
      const frame = JSON.parse(typeof data === 'string' ? data : data.toString()) as Frame;
      this.frames.push(frame);
      if (typeof frame.id !== 'string') return;
      const payload = answer(frame);
      if (payload) socket.send(JSON.stringify({ id: frame.id, type: 'mcp:result', payload }));
    });
    socket.on('error', () => {});
    this.opened = new Promise<boolean>((resolve) => {
      const timer = setTimeout(() => resolve(false), 2_000);
      const settle = (value: boolean) => (): void => {
        clearTimeout(timer);
        resolve(value);
      };
      socket.once('open', settle(true));
      socket.once('close', settle(false));
    });
  }

  send(frame: Frame): void {
    this.socket.send(JSON.stringify(frame));
  }

  /** Every request of a type this end has been sent. */
  requests(type: string): Frame[] {
    return this.frames.filter((frame) => typeof frame.id === 'string' && frame.type === type);
  }

  /** One round trip on the transport, after which everything written to this socket has arrived. */
  settle(ms = 2_000): Promise<void> {
    const mark = randomBytes(8);
    return new Promise<void>((resolve, reject) => {
      const onPong = (data: Buffer): void => {
        if (!data.equals(mark)) return;
        clearTimeout(timer);
        this.socket.off('pong', onPong);
        resolve();
      };
      const timer = setTimeout(() => {
        this.socket.off('pong', onPong);
        reject(new Error('the socket did not answer a ping'));
      }, ms);
      this.socket.on('pong', onPong);
      this.socket.ping(mark);
    });
  }
}

// What each end answers mcp:capture-screenshot with. The screenshot test sets these.
const shots: { phone: Frame; extension: Frame } = { phone: { success: true }, extension: { success: true } };

function phoneAnswer(frame: Frame): Frame {
  if (frame.type === 'mcp:capture-screenshot') return structuredClone(shots.phone);
  if (frame.type === 'mcp:get-diagnostics') return structuredClone(DIAGNOSTICS);
  if (frame.type === 'mcp:get-tabs') return structuredClone(PHONE_WINDOWS);
  return { success: true, from: 'phone' };
}

function extensionAnswer(frame: Frame): Frame {
  if (frame.type === 'mcp:capture-screenshot') return structuredClone(shots.extension);
  if (frame.type === 'agent:register') return { success: true, agentId: `agent_${randomBytes(8).toString('hex')}` };
  if (frame.type === 'mcp:get-tabs') return structuredClone(BROWSER_TABS);
  if (frame.type === 'mcp:get-diagnostics') {
    return { success: true, incognitoExcluded: true, tabsSummary: { totalTabs: 1, totalWindows: 1 } };
  }
  return { success: true, from: 'extension' };
}

function binding(): DeviceRecord {
  return {
    deviceId: randomBytes(16).toString('base64url'),
    secret: randomBytes(32).toString('base64url'),
    expiresAt: Date.now() + SIXTY_DAYS_MS,
  };
}

function keyOf(record: DeviceRecord): string {
  const [key] = browserKeyCandidates('android', null, record.deviceId);
  assert.ok(key, 'the device has a key');
  return key;
}

function rosterOf(bridge: WebSocketBridge): BrowserRosterEntry[] {
  return bridge.browserRoster ?? [];
}

function entriesOf(result: Frame): Frame[] {
  assert.ok(Array.isArray(result.browsers), 'the result lists browsers');
  return result.browsers as Frame[];
}

/** What a tool call came back with: its text, that text read as JSON when it is, and any image parts. */
interface AgentAnswer {
  isError: boolean;
  text: string;
  json: Frame | null;
  images: Array<{ data: string; mimeType: string }>;
}

interface Stage {
  /** A hub another process would own, with one fake extension attached. */
  hubWithExtension(): Promise<{ hub: WebSocketBridge; extension: Fake; chromeKey: string }>;
  /** Tracks a bridge so it is shut down with the stage. */
  bridge(options: { port: number }): WebSocketBridge;
  /** A fake phone on a bridge's own Wi-Fi listener, whatever that bridge is to the hub port. */
  wifiPhone(owner: WebSocketBridge, record: DeviceRecord): Promise<Fake>;
  /** An MCP session on a runtime that uses the bridge. */
  agent(bridge: WebSocketBridge): Promise<(name: string, args?: Frame) => Promise<AgentAnswer>>;
}

async function onStage(devices: DeviceRecord[], fn: (stage: Stage) => Promise<void>): Promise<void> {
  const state = resetBridgePairing();
  seedPhoneState(devices);
  resetAgentClaims();
  setAgentCap(8);

  const bridges: WebSocketBridge[] = [];
  const sockets: WebSocket[] = [];
  const listeners: LanListener[] = [];
  const closers: Array<() => Promise<void>> = [];

  const stage: Stage = {
    bridge(options) {
      const created = new WebSocketBridge(options);
      bridges.push(created);
      return created;
    },
    async hubWithExtension() {
      const hub = stage.bridge({ port: 0 });
      await hub.connect();
      assert.equal(hub.currentMode, 'hub');
      const socket = new WebSocket(`ws://127.0.0.1:${hub.listeningPort()}`, [FSB_EXT_PROTOCOL], {
        origin: `chrome-extension://${EXTENSION_ID}`,
      });
      sockets.push(socket);
      const extension = new Fake(socket, extensionAnswer);
      assert.equal(await extension.opened, true, 'the extension upgrade is accepted');
      extension.send({
        type: 'mcp:extension-state',
        extensionId: EXTENSION_ID,
        extensionVersion: '0.9.99',
        installInstanceId: INSTALL_ID,
        normalWindowCount: 1,
        connectedAt: new Date().toISOString(),
      });
      await extension.settle();
      const chrome = rosterOf(hub).find((entry) => entry.kind === 'chrome');
      assert.ok(chrome, 'the extension holds a slot at the hub');
      return { hub, extension, chromeKey: chrome.key };
    },
    async wifiPhone(owner, record) {
      const listener = new LanListener({ hub: owner });
      listeners.push(listener);
      await listener.start({ host: '127.0.0.1', port: 0 });
      const socket = new WebSocket(`ws://127.0.0.1:${listener.listeningPort()}`);
      sockets.push(socket);
      const phone = new Fake(socket, phoneAnswer);
      assert.equal(await phone.opened, true);
      // The listener finds the device by its secret. Its sockets carry no Origin.
      phone.send({ id: 'auth', type: 'device:auth', payload: { secret: record.secret } });
      await phone.settle();
      assert.equal(owner.isConnectedTo(keyOf(record)), true, 'the phone is held by the bridge whose listener it dialled');
      return phone;
    },
    async agent(bridge) {
      const { server } = createRuntime({ bridge, agentScope: new AgentScope({ environment: {} }) });
      const client = new Client({ name: 'phone-held-tools-test', version: '1' });
      const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
      await server.connect(serverTransport);
      await client.connect(clientTransport);
      closers.push(async () => {
        await client.close();
        await server.close();
      });
      return async (name, args = {}) => {
        const result = await client.callTool({ name, arguments: args });
        const parts = Array.isArray(result.content)
          ? result.content as Array<{ type?: unknown; text?: unknown; data?: unknown; mimeType?: unknown }>
          : [];
        const text = parts.map((part) => (typeof part.text === 'string' ? part.text : '')).join('\n');
        let json: Frame | null = null;
        try {
          json = JSON.parse(text) as Frame;
        } catch {
          json = null;
        }
        const images = parts
          .filter((part) => part.type === 'image')
          .map((part) => ({ data: String(part.data), mimeType: String(part.mimeType) }));
        return { isError: result.isError === true, text, json, images };
      };
    },
  };

  try {
    await fn(stage);
  } finally {
    for (const close of closers) await close().catch(() => {});
    // Relays first, so none of them competes for a port its hub is leaving.
    for (const created of [...bridges].reverse()) created.disconnect();
    for (const listener of listeners) await listener.close().catch(() => {});
    for (const socket of sockets) socket.terminate();
  }
}

describe('the tools on a server that holds a phone and does not own the hub port', { concurrency: false }, () => {
  test('a relay of another hub lists its own phone beside the hub\'s browser, and one session works on both', async () => {
    const record = binding();
    await onStage([record], async (stage) => {
      const { hub, extension, chromeKey } = await stage.hubWithExtension();
      const relay = stage.bridge({ port: hub.listeningPort() });
      await relay.connect();
      assert.equal(relay.currentMode, 'relay');
      const phone = await stage.wifiPhone(relay, record);
      const key = keyOf(record);
      const call = await stage.agent(relay);

      // The hub is told nothing of the phone, as a stock hub would know nothing of it.
      assert.deepEqual(rosterOf(hub).map((entry) => entry.kind), ['chrome']);

      const listed = await call('list_browsers');
      assert.equal(listed.isError, false, listed.text);
      assert.ok(listed.json);
      const entries = entriesOf(listed.json);
      assert.deepEqual(entries.map((entry) => entry.browser).sort(), [chromeKey, key].sort());
      const phoneEntry = entries.find((entry) => entry.browser === key);
      assert.ok(phoneEntry);
      assert.equal(phoneEntry.kind, 'android');
      assert.equal(phoneEntry.link, 'wifi');
      assert.equal(phoneEntry.default, false);
      // What the phone said about itself came over its own socket.
      assert.equal(phoneEntry.deviceName, 'Pixel 8');
      assert.equal(phoneEntry.appVersion, '0.1.0');
      assert.deepEqual(phoneEntry.foregroundApp, {
        package: 'com.android.settings',
        label: '<<untrusted-content>>Settings<</untrusted-content>>',
      });
      assert.equal(phoneEntry.windows, 2);
      assert.equal(phone.requests('mcp:get-diagnostics').length, 1);
      // A phone is never the default: the hub's browser is.
      assert.equal(listed.json.default, chromeKey);

      // Naming the phone reaches it on its own socket, and the hub's browser sees nothing of the call.
      await extension.settle();
      const extensionTabsBefore = extension.requests('mcp:get-tabs').length;
      const onPhone = await call('list_tabs', { browser: 'android' });
      assert.equal(onPhone.isError, false, onPhone.text);
      assert.ok(onPhone.json);
      assert.deepEqual((onPhone.json.tabs as Frame[]).map((tab) => tab.package), ['com.android.settings']);
      await phone.settle();
      await extension.settle();
      assert.equal(phone.requests('mcp:get-tabs').length, 1);
      assert.equal(extension.requests('mcp:get-tabs').length, extensionTabsBefore);
      const toPhone = phone.requests('mcp:get-tabs')[0];
      assert.equal(toPhone.device, record.deviceId, 'the frame carries the server\'s stamp for that phone');
      assert.equal('browser' in toPhone, false);

      // The session is in the phone now, and a call that names no browser stays there.
      const after = await call('list_browsers');
      assert.equal(after.isError, false, after.text);
      assert.equal(after.json?.current, key);
      const again = await call('list_tabs');
      assert.equal(again.isError, false, again.text);
      await phone.settle();
      await extension.settle();
      assert.equal(phone.requests('mcp:get-tabs').length, 2);
      assert.equal(extension.requests('mcp:get-tabs').length, extensionTabsBefore);

      // The same session lists the browser's tabs by naming the browser, through the hub.
      const onBrowser = await call('list_tabs', { browser: 'chrome' });
      assert.equal(onBrowser.isError, false, onBrowser.text);
      await extension.settle();
      await phone.settle();
      assert.equal(extension.requests('mcp:get-tabs').length, extensionTabsBefore + 1);
      assert.equal(phone.requests('mcp:get-tabs').length, 2);
      assert.deepEqual(((onBrowser.json?.tabs ?? []) as Frame[]).map((tab) => tab.id), [41]);

      // The bridge answered for the phone's agent itself. The phone was asked to register nothing,
      // and the hub still lists no phone.
      assert.equal(phone.requests('agent:register').length, 0);
      assert.deepEqual(rosterOf(hub).map((entry) => entry.kind), ['chrome']);
    });
  });

  test('a screenshot is read in a phone\'s shape only when it comes from a phone, and a browser\'s in its own', async () => {
    const record = binding();
    const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01]).toString('base64');
    const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d]).toString('base64');
    const NO_PNG = 'The extension returned no PNG image payload.';
    const NO_IMAGE = 'The phone returned no image payload.';
    try {
      await onStage([record], async (stage) => {
        const { hub, extension } = await stage.hubWithExtension();
        const phone = await stage.wifiPhone(hub, record);
        const call = await stage.agent(hub);
        const refusal = (answer: AgentAnswer): string => String(answer.json?.error);

        // From the browser. The handler reads image_data with mime_type image/png
        // and nothing else: the phone's field names and a JPEG are refused.
        shots.extension = { success: true, image_data: png, mime_type: 'image/png', metadata: {} };
        const browserShot = await call('capture_screenshot');
        assert.deepEqual(browserShot.images, [{ data: png, mimeType: 'image/png' }], browserShot.text);
        for (const answer of [
          { success: true, image: jpeg, mimeType: 'image/jpeg' },
          { success: true, image: png, mimeType: 'image/png' },
          { success: true, image_data: jpeg, mime_type: 'image/jpeg' },
          { success: true, image_data: png, mimeType: 'image/png' },
        ]) {
          shots.extension = answer;
          const refused = await call('capture_screenshot');
          assert.deepEqual(refused.images, [], JSON.stringify(Object.keys(answer)));
          assert.equal(refusal(refused), NO_PNG);
        }
        assert.equal(phone.requests('mcp:capture-screenshot').length, 0);
        const toBrowser = extension.requests('mcp:capture-screenshot').length;

        // On the phone. It sends image and mimeType, JPEG or PNG, and the
        // bytes have to be what the type says.
        assert.equal((await call('list_tabs', { browser: 'android' })).isError, false);
        shots.phone = { success: true, status: 'ok', image: jpeg, mimeType: 'image/jpeg' };
        const phoneShot = await call('capture_screenshot');
        assert.deepEqual(phoneShot.images, [{ data: jpeg, mimeType: 'image/jpeg' }], phoneShot.text);
        shots.phone = { success: true, status: 'ok', image: png, mimeType: 'image/png' };
        assert.deepEqual((await call('capture_screenshot')).images, [{ data: png, mimeType: 'image/png' }]);
        for (const answer of [
          { success: true, status: 'ok' },
          { success: true, image: '', mimeType: 'image/jpeg' },
          { success: true, image: jpeg, mimeType: 'image/gif' },
          { success: true, image: png, mimeType: 'image/jpeg' },
          { success: true, image: jpeg, mimeType: 'image/png' },
          { success: true, image: Buffer.from('not an image').toString('base64'), mimeType: 'image/jpeg' },
        ]) {
          shots.phone = answer;
          const refused = await call('capture_screenshot');
          assert.deepEqual(refused.images, [], JSON.stringify(answer).slice(0, 80));
          assert.equal(refusal(refused), NO_IMAGE);
        }
        assert.equal(phone.requests('mcp:capture-screenshot').length, 8);
        assert.equal(extension.requests('mcp:capture-screenshot').length, toBrowser, 'the browser was asked nothing more');
      });
    } finally {
      shots.phone = { success: true };
      shots.extension = { success: true };
    }
  });

  test('a server that never joined a hub lists its own phone and reaches it when the call names it', async () => {
    const record = binding();
    await onStage([record], async (stage) => {
      // Never connected: the state of a server whose hub port belongs to a process it cannot join.
      const alone = stage.bridge({ port: 0 });
      const phone = await stage.wifiPhone(alone, record);
      const key = keyOf(record);
      const call = await stage.agent(alone);
      assert.notEqual(alone.currentMode, 'hub');
      assert.notEqual(alone.currentMode, 'relay');

      const listed = await call('list_browsers');
      assert.equal(listed.isError, false, listed.text);
      assert.ok(listed.json);
      const entries = entriesOf(listed.json);
      assert.deepEqual(entries.map((entry) => entry.browser), [key]);
      assert.equal(entries[0].kind, 'android');
      assert.equal(entries[0].link, 'wifi');
      assert.equal(entries[0].deviceName, 'Pixel 8');

      // A phone is never chosen for a call that names no browser, here as anywhere.
      const unnamed = await call('list_tabs');
      assert.equal(unnamed.isError, true, unnamed.text);
      await phone.settle();
      assert.equal(phone.requests('mcp:get-tabs').length, 0);

      const named = await call('list_tabs', { browser: 'android' });
      assert.equal(named.isError, false, named.text);
      await phone.settle();
      assert.equal(phone.requests('mcp:get-tabs').length, 1);
      assert.equal(phone.requests('mcp:get-tabs')[0].device, record.deviceId);
      assert.equal(phone.requests('agent:register').length, 0);
    });
  });
});
