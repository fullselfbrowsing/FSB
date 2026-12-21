import './bridge-test-home.js';
import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { describe, test } from 'node:test';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import WebSocket from 'ws';
import { sendAgentScopedBridgeMessage, sendBrowserMessage } from '../src/agent-bridge.js';
import { AgentScope } from '../src/agent-scope.js';
import { FSB_EXT_PROTOCOL, readBridgeAuthState, resetBridgePairing } from '../src/bridge-auth.js';
import { WebSocketBridge } from '../src/bridge.js';
import { PHONE_ONLY_HINT } from '../src/browser-routing.js';
import { claimedAgentIds, resetAgentClaims, setAgentCap } from '../src/phone/ownership-cap.js';
import { PHONE_PROMPT_TEXT } from '../src/phone/phone-prompts.js';
import { createRuntime } from '../src/runtime.js';
import type { BrowserRosterEntry, MCPMessageType } from '../src/types.js';
import { seedPhoneState, type DeviceRecord } from './phone-state.js';

// A paired phone as one of the browsers, seen from where an agent sits: the
// tools the server registers, called through an MCP client, against one hub
// with a fake extension socket and a fake phone socket. Nothing here calls the
// adapter directly. What a socket was sent is what counts.

const SIXTY_DAYS_MS = 60 * 24 * 60 * 60 * 1000;
// A Chromium extension id is 32 letters from a to p.
const EXTENSION_ID = 'abcdefghijklmnopabcdefghijklmnop';
const EXTENSION_ORIGIN = `chrome-extension://${EXTENSION_ID}`;
const INSTALL_ID = '4187c196-0b1e-4c5d-9a53-2f6f0c1d7e11';
const ENTRY_ID = '4881612a-a2f0-4c82-8cdf-3b0c2ff7e232';
// What every action tool must carry: upstream refuses the call without them.
const VISUAL = { visual_reason: 'Working through the checkout', client: 'Claude' };

type Frame = Record<string, unknown>;

// What the app answers mcp:get-tabs with: its app windows as tabs, and the
// apps it could open.
const PHONE_WINDOWS = {
  success: true,
  tabs: [
    { id: 1, tabId: 1, package: 'com.android.settings', title: 'Settings', url: 'app://com.android.settings', active: true },
    { id: 2, tabId: 2, package: 'com.android.chrome', title: 'Chrome', url: 'app://com.android.chrome', active: false },
  ],
  // As the phone sends them since quick task 261216-11l: apps the agent brought to the front, newest first,
  // and every launchable app as one wrapped block of `Label  app://package` lines.
  recentApps: [{ package: 'com.android.chrome', title: '<<untrusted-content>>Chrome<</untrusted-content>>', url: 'app://com.android.chrome' }],
  launchableApps:
    '<<untrusted-content>>Chrome  app://com.android.chrome\nPhone  app://com.android.dialer\nSettings  app://com.android.settings<</untrusted-content>>',
};

const EXTENSION_TABS = {
  success: true,
  tabs: [{ id: 41, title: 'Example', url: 'https://example.com/', active: true }],
  activeTabId: 41,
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

  /** The requests received so far: every frame that asks for an answer. */
  requests(type?: string): Frame[] {
    return this.frames.filter((frame) => typeof frame.id === 'string' && (type === undefined || frame.type === type));
  }

  last(type: string): Frame {
    const found = this.requests(type).at(-1);
    assert.ok(found, `a ${type} frame was received`);
    return found;
  }

  /**
   * One round trip on the transport: a WebSocket ping the hub's socket answers
   * by itself. The hub writes to a socket in order, so once this resolves
   * everything the hub had written to this socket has arrived.
   */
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

function payloadOf(frame: Frame): Frame {
  const payload = frame.payload;
  assert.ok(payload !== null && typeof payload === 'object' && !Array.isArray(payload), 'the frame has a payload');
  return payload as Frame;
}

/** A browser: it mints an agent id when asked, as an extension does. */
function extensionAnswer(frame: Frame): Frame {
  if (frame.type === 'agent:register') return { success: true, agentId: `agent_${randomUUID()}` };
  if (frame.type === 'mcp:get-tabs') return structuredClone(EXTENSION_TABS);
  return { success: true, from: 'extension' };
}

/** The app. A frame it does not know, a registration included, is answered as the app answers one. */
function phoneAnswer(frame: Frame): Frame {
  if (frame.type === 'agent:register') return { success: false, errorCode: 'not-ready' };
  if (frame.type === 'mcp:get-tabs') return structuredClone(PHONE_WINDOWS);
  return { success: true, from: 'phone' };
}

interface Outcome {
  isError: boolean;
  text: string;
  /** The result as the tool printed it, when it printed JSON. */
  json: Frame | null;
}

interface Agent {
  call(name: string, args?: Frame): Promise<Outcome>;
  client: Client;
}

interface Fixture extends Agent {
  bridge: WebSocketBridge;
  record: DeviceRecord;
  phone: Fake;
  phoneKey: string;
  /** Null in a hub that starts with only the phone, until one is attached. */
  extension: Fake | null;
  chromeKey: string | null;
  sessionSecret: string;
  roster(): BrowserRosterEntry[];
  /** Attaches the fake extension. A pairing code makes it the paired one. */
  attachExtension(pairingCode?: string): Promise<Fake>;
  /**
   * Another MCP session on the same server process and hub. `startIn` is the
   * browser its client was configured to start in (FSB_BROWSER), none by default.
   */
  openAgent(startIn?: string): Promise<Agent>;
}

async function withFixture(
  fn: (fixture: Fixture) => Promise<void>,
  options: { extension?: boolean; phoneAnswer?: (frame: Frame) => Frame } = {},
): Promise<void> {
  // A fresh pairing file: a new session secret, no pinned extension, one phone binding.
  const record: DeviceRecord = {
    deviceId: randomBytes(16).toString('base64url'),
    secret: randomBytes(32).toString('base64url'),
    expiresAt: Date.now() + SIXTY_DAYS_MS,
  };
  const state = resetBridgePairing();
  seedPhoneState([record]);
  resetAgentClaims();
  setAgentCap(8);

  const bridge = new WebSocketBridge({ port: 0 });
  const sockets: WebSocket[] = [];
  const closers: Array<() => Promise<void>> = [];
  await bridge.connect();
  try {
    assert.equal(bridge.currentMode, 'hub');
    const port = bridge.listeningPort();
    const roster = (): BrowserRosterEntry[] => bridge.browserRoster ?? [];

    const attachExtension = async (pairingCode?: string): Promise<Fake> => {
      const socket = new WebSocket(
        `ws://127.0.0.1:${port}`,
        pairingCode ? [FSB_EXT_PROTOCOL, `fsb-auth.${pairingCode}`] : [FSB_EXT_PROTOCOL],
        { origin: EXTENSION_ORIGIN },
      );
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
      assert.ok(roster().some((entry) => entry.installInstanceId === INSTALL_ID), 'the extension holds a slot');
      return extension;
    };

    const openAgent = async (startIn?: string): Promise<Agent> => {
      // Its own scope with an environment of the test's making, so nothing
      // outside the test (FSB_BROWSER in a developer's shell) says where a
      // session starts.
      const environment = startIn ? { FSB_BROWSER: startIn } : {};
      const { server } = createRuntime({ bridge, agentScope: new AgentScope({ environment }) });
      const client = new Client({ name: 'phone-browser-test', version: '1' });
      const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
      await server.connect(serverTransport);
      await client.connect(clientTransport);
      closers.push(async () => {
        await client.close();
        await server.close();
      });
      return {
        client,
        call: async (name, args = {}) => {
          const result = await client.callTool({ name, arguments: args });
          const parts = Array.isArray(result.content) ? result.content as Array<{ text?: unknown }> : [];
          const text = parts.map((part) => (typeof part.text === 'string' ? part.text : '')).join('\n');
          let json: Frame | null = null;
          try {
            const parsed: unknown = JSON.parse(text);
            if (parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed)) json = parsed as Frame;
          } catch {
            // An error is printed as sentences, not as JSON.
          }
          return { isError: result.isError === true, text, json };
        },
      };
    };

    // The extension first, so it is the browser attached longest, then the phone.
    const extension = options.extension === false ? null : await attachExtension();

    const phoneSocket = new WebSocket(`ws://127.0.0.1:${port}`, [], { origin: `fsb-device://${record.deviceId}` });
    sockets.push(phoneSocket);
    const phone = new Fake(phoneSocket, options.phoneAnswer ?? phoneAnswer);
    assert.equal(await phone.opened, true, 'a device Origin is accepted for upgrade');
    phone.send({ id: 'auth', type: 'device:auth', payload: { secret: record.secret, origin: `fsb-device://${record.deviceId}` } });
    await phone.settle();
    const phoneEntry = roster().find((entry) => entry.kind === 'android');
    assert.ok(phoneEntry, 'the phone holds a slot');
    assert.match(phoneEntry.key, /^android-[a-z0-9]{8}$/);
    // Attaching sends the phone nothing.
    assert.deepEqual(phone.frames, []);

    const agent = await openAgent();
    const fixture: Fixture = {
      ...agent,
      bridge,
      record,
      phone,
      phoneKey: phoneEntry.key,
      extension,
      chromeKey: roster().find((entry) => entry.kind === 'chrome')?.key ?? null,
      sessionSecret: state.sessionSecret,
      roster,
      attachExtension: async (pairingCode) => {
        const attached = await attachExtension(pairingCode);
        fixture.extension = attached;
        fixture.chromeKey = roster().find((entry) => entry.kind === 'chrome')?.key ?? null;
        return attached;
      },
      openAgent,
    };
    await fn(fixture);
  } finally {
    for (const close of closers) await close().catch(() => {});
    bridge.disconnect();
    for (const socket of sockets) socket.terminate();
  }
}

/** The fake extension of a fixture that has one. */
function extensionOf(fixture: Fixture): Fake {
  assert.ok(fixture.extension, 'the fixture has an extension');
  return fixture.extension;
}

describe('a phone as one of the browsers', { concurrency: false }, () => {
  test('an unnamed call reaches the extension and browser android reaches the phone', async () => {
    await withFixture(async (fixture) => {
      const extension = extensionOf(fixture);
      assert.equal(fixture.roster().length, 2);

      // No browser named: the phone is never the default, so this is the extension's.
      const clicked = await fixture.call('click', { selector: '#buy', ...VISUAL });
      assert.equal(clicked.isError, false, clicked.text);
      assert.equal(clicked.json?.from, 'extension');
      assert.equal(extension.requests('agent:register').length, 1);
      const action = extension.last('mcp:execute-action');
      assert.equal(payloadOf(action).tool, 'click');
      assert.deepEqual(payloadOf(action).params, { selector: '#buy' });
      assert.equal(Object.hasOwn(action, 'device'), false);
      await fixture.phone.settle();
      assert.deepEqual(fixture.phone.frames, []);

      // browser "android" names the phone by its kind.
      const sentToExtension = extension.requests().length;
      const opened = await fixture.call('open_tab', { url: 'app://com.android.settings', browser: 'android', ...VISUAL });
      assert.equal(opened.isError, false, opened.text);
      assert.equal(opened.json?.from, 'phone');
      assert.equal(opened.json?.browser, fixture.phoneKey);

      assert.equal(fixture.phone.frames.length, 1);
      const [frame] = fixture.phone.frames;
      assert.equal(frame.type, 'mcp:execute-action');
      // The server's own stamp, and no routing field.
      assert.equal(frame.device, fixture.record.deviceId);
      assert.equal(Object.hasOwn(frame, 'browser'), false);
      const payload = payloadOf(frame);
      assert.equal(payload.tool, 'open_tab');
      assert.deepEqual(payload.params, { url: 'app://com.android.settings' });
      // The badge fields upstream validated travel with the call.
      assert.deepEqual(payload.visualSession, {
        visualReason: VISUAL.visual_reason,
        client: 'Claude',
        isFinal: false,
      });
      assert.equal(typeof payload.agentId, 'string');
      assert.equal(Object.hasOwn(payload, 'browser'), false);

      await extension.settle();
      assert.equal(extension.requests().length, sentToExtension, 'the extension was sent nothing for the phone\'s call');

      // The phone's own key names it as well.
      const read = await fixture.call('list_tabs', { browser: fixture.phoneKey });
      assert.equal(read.isError, false, read.text);
      assert.equal(fixture.phone.last('mcp:get-tabs').device, fixture.record.deviceId);
      await extension.settle();
      assert.equal(extension.requests().length, sentToExtension);
    });
  });

  test('later calls in the session stay on the phone', async () => {
    await withFixture(async (fixture) => {
      const extension = extensionOf(fixture);
      const opened = await fixture.call('open_tab', { url: 'app://com.android.settings', browser: 'android', ...VISUAL });
      assert.equal(opened.isError, false, opened.text);

      // None of these names a browser.
      const clicked = await fixture.call('click', { selector: 'e5', ...VISUAL });
      assert.equal(clicked.isError, false, clicked.text);
      assert.equal(clicked.json?.from, 'phone');
      const click = payloadOf(fixture.phone.last('mcp:execute-action'));
      assert.equal(click.tool, 'click');
      // A ref from the phone's snapshot arrives as a ref.
      assert.deepEqual(click.params, { ref: 'e5' });

      const typed = await fixture.call('type_text', { selector: 'com.example:id/query', text: 'wifi', ...VISUAL });
      assert.equal(typed.isError, false, typed.text);
      const type = payloadOf(fixture.phone.last('mcp:execute-action'));
      assert.equal(type.tool, 'type');
      assert.equal((type.params as Frame).selector, 'com.example:id/query');
      assert.equal((type.params as Frame).text, 'wifi');

      const page = await fixture.call('read_page', {});
      assert.equal(page.isError, false, page.text);
      assert.equal(fixture.phone.requests('mcp:read-page').length, 1);

      const snapshot = await fixture.call('get_dom_snapshot', {});
      assert.equal(snapshot.isError, false, snapshot.text);
      // The phone's element cap, which a browser is not sent.
      const dom = payloadOf(fixture.phone.last('mcp:get-dom'));
      assert.equal(dom.maxElements, 2000);
      assert.deepEqual(dom.options, { maxElements: 2000 });

      const back = await fixture.call('go_back', { ...VISUAL });
      assert.equal(back.isError, false, back.text);
      assert.equal(payloadOf(fixture.phone.last('mcp:execute-action')).tool, 'go_back');

      assert.equal(fixture.phone.requests().length, 6);
      await extension.settle();
      assert.deepEqual(extension.requests(), [], 'the extension was sent nothing at all');

      // Naming a browser moves the session there, and it stays there in turn.
      assert.ok(fixture.chromeKey);
      const moved = await fixture.call('open_tab', { url: 'https://example.com/', browser: fixture.chromeKey, ...VISUAL });
      assert.equal(moved.isError, false, moved.text);
      assert.equal(moved.json?.from, 'extension');
      const there = await fixture.call('click', { selector: 'e5', ...VISUAL });
      assert.equal(there.json?.from, 'extension');
      // A browser is sent the selector as the agent wrote it.
      assert.deepEqual(payloadOf(extension.last('mcp:execute-action')).params, { selector: 'e5' });
      await fixture.phone.settle();
      assert.equal(fixture.phone.requests().length, 6);
    });
  });

  test('a pairing-pinned extension attaching does not close the phone', async () => {
    await withFixture(async (fixture) => {
      assert.equal(fixture.extension, null);
      const [before] = fixture.roster();
      assert.equal(before.kind, 'android');
      const first = await fixture.call('list_tabs', { browser: 'android' });
      assert.equal(first.isError, false, first.text);

      const pinned = await fixture.attachExtension(fixture.sessionSecret);
      await fixture.phone.settle();

      // The extension is now the paired one, and the phone is where it was.
      assert.equal(readBridgeAuthState()?.allowedExtensionOrigin, EXTENSION_ORIGIN);
      assert.equal(fixture.phone.socket.readyState, WebSocket.OPEN);
      assert.equal(pinned.socket.readyState, WebSocket.OPEN);
      assert.deepEqual(fixture.roster().filter((entry) => entry.kind === 'android'), [before]);
      const chrome = fixture.roster().find((entry) => entry.kind === 'chrome');
      assert.ok(chrome);
      assert.equal(chrome.authorized, true);
      assert.deepEqual(fixture.bridge.refusedBrowsers, []);

      // The session that was on the phone is still on it.
      const sentToPhone = fixture.phone.requests().length;
      const page = await fixture.call('read_page', {});
      assert.equal(page.isError, false, page.text);
      assert.equal(page.json?.from, 'phone');
      assert.equal(fixture.phone.requests().length, sentToPhone + 1);
      await pinned.settle();
      assert.deepEqual(pinned.requests(), []);

      // A session that is nowhere yet gets the paired extension, never the phone.
      const other = await fixture.openAgent();
      const listed = await other.call('list_tabs', {});
      assert.equal(listed.isError, false, listed.text);
      assert.deepEqual(listed.json?.tabs, EXTENSION_TABS.tabs);
      assert.equal(pinned.requests('mcp:get-tabs').length, 1);
      await fixture.phone.settle();
      assert.equal(fixture.phone.requests().length, sentToPhone + 1);
    }, { extension: false });
  });

  test('phone only: an unnamed call fails, sends nothing, and names the phone', async () => {
    await withFixture(async (fixture) => {
      assert.deepEqual(fixture.roster().map((entry) => entry.kind), ['android']);
      assert.equal(fixture.bridge.isConnected, true);

      const attempts: Array<[string, Frame]> = [
        ['click', { selector: 'e5', ...VISUAL }],
        ['list_tabs', {}],
        ['read_page', {}],
        ['fill_credential', { credential_id: ENTRY_ID, ref: 'e4' }],
        ['list_credentials', {}],
      ];
      for (const [name, args] of attempts) {
        const refused = await fixture.call(name, args);
        assert.equal(refused.isError, true, name);
        assert.match(refused.text, /^Detected: Browser choice$/m, name);
        assert.match(refused.text, /names no browser, and nothing but a phone is connected\. It was not sent\./, name);
        // How to reach the phone: by its kind, on the two tools that take a browser.
        assert.ok(refused.text.includes(PHONE_ONLY_HINT), name);
        assert.match(refused.text, /browser: "android"/, name);
      }
      await fixture.phone.settle();
      assert.deepEqual(fixture.phone.frames, [], 'the phone was sent nothing');
      assert.equal(fixture.bridge.isIdle(), true);

      // Doing what the refusal says works, and from then on no name is needed.
      const listed = await fixture.call('list_tabs', { browser: 'android' });
      assert.equal(listed.isError, false, listed.text);
      const clicked = await fixture.call('click', { selector: 'e5', ...VISUAL });
      assert.equal(clicked.isError, false, clicked.text);
      assert.deepEqual(fixture.phone.requests().map((frame) => frame.type), ['mcp:get-tabs', 'mcp:execute-action']);
    }, { extension: false });
  });

  test('a hidden tool on a phone is refused with TOOL_NOT_ON_PHONE and nothing is sent', async () => {
    await withFixture(async (fixture) => {
      const extension = extensionOf(fixture);
      const placed = await fixture.call('list_tabs', { browser: 'android' });
      assert.equal(placed.isError, false, placed.text);

      const before = fixture.phone.frames.length;
      const extensionBefore = extension.frames.length;
      const hidden: Array<[string, Frame, RegExp]> = [
        ['hover', { selector: 'e3', ...VISUAL }, /click_and_hold/],
        ['refresh', { ...VISUAL }, /read_page/],
        ['go_forward', { ...VISUAL }, /go_back/],
        ['execute_js', { code: 'document.title', ...VISUAL }, /get_dom_snapshot/],
        ['read_sheet', { range: 'A1:B2' }, /read_page/],
      ];
      for (const [name, args, instead] of hidden) {
        const refused = await fixture.call(name, args);
        assert.equal(refused.isError, true, name);
        assert.match(refused.text, /^Detected: Browser choice$/m, name);
        assert.ok(refused.text.includes(`${name} does not work on a phone`), `${name}: ${refused.text}`);
        assert.match(refused.text, /It was not sent\./, name);
        assert.match(refused.text, instead, name);
      }
      // The task runner has no phone meaning either.
      for (const [name, args] of [
        ['run_task', { task: 'Book a table for two' }],
        ['stop_task', {}],
        ['get_task_status', {}],
      ] as Array<[string, Frame]>) {
        const refused = await fixture.call(name, args);
        assert.equal(refused.isError, true, name);
        assert.ok(refused.text.includes(`${name} does not work on a phone`), `${name}: ${refused.text}`);
        assert.match(refused.text, /list_browsers/, name);
      }

      await fixture.phone.settle();
      const after = fixture.phone.frames.length;
      assert.equal(after, before, 'the phone was sent nothing for a refused call');
      await extension.settle();
      assert.equal(extension.frames.length, extensionBefore, 'nor was the extension');
      assert.equal(fixture.bridge.isIdle(), true);

      // A refused call named with browser "android" by a session that is
      // somewhere else does not move it to the phone.
      const elsewhere = await fixture.openAgent();
      const there = await elsewhere.call('list_tabs', {});
      assert.equal(there.isError, false, there.text);
      const refused = await elsewhere.call('run_task', { task: 'Book a table for two', browser: 'android' });
      assert.equal(refused.isError, true);
      assert.ok(refused.text.includes('run_task does not work on a phone'), refused.text);
      const still = await elsewhere.call('click', { selector: '#buy', ...VISUAL });
      assert.equal(still.json?.from, 'extension');
      await fixture.phone.settle();
      assert.equal(fixture.phone.frames.length, before);

      // The same tools still reach a browser.
      const hovered = await elsewhere.call('hover', { selector: '#menu', ...VISUAL });
      assert.equal(hovered.isError, false, hovered.text);
      assert.equal(payloadOf(extension.last('mcp:execute-action')).tool, 'hover');
    });
  });

  test('a session whose first call on the phone is refused registers nobody: no place under the agent cap, and not one frame', async () => {
    await withFixture(async (fixture) => {
      const extension = extensionOf(fixture);
      assert.deepEqual(claimedAgentIds(), []);

      // Through the tool handlers. Each session is new, so the refused call
      // is the first thing it does on the phone: it has no identity there
      // yet, and must not be given one for a call that is never sent. Only
      // open_tab, list_tabs and run_task take a browser, so a session reaches
      // the phone with any other tool first when its client is configured to
      // start there, by the kind or by the phone's own key.
      const refusedFirst: Array<[string, Frame, string | undefined]> = [
        ['execute_js', { code: 'document.title', ...VISUAL }, fixture.phoneKey],
        ['hover', { selector: 'e3', ...VISUAL }, 'android'],
        ['read_sheet', { range: 'A1:B2' }, 'android'],
        ['get_session_replay', { sessionId: 'session-1' }, fixture.phoneKey],
        ['run_task', { task: 'Book a table for two', browser: 'android' }, undefined],
      ];
      for (const [name, args, startIn] of refusedFirst) {
        const session = await fixture.openAgent(startIn);
        const refused = await session.call(name, args);
        assert.equal(refused.isError, true, name);
        assert.ok(refused.text.includes(`${name} does not work on a phone`), `${name}: ${refused.text}`);
        assert.deepEqual(claimedAgentIds(), [], name);
      }

      // Through the two routed senders themselves, as a tool handler calls them.
      const scope = new AgentScope({ environment: {} });
      const scoped = await sendAgentScopedBridgeMessage(
        fixture.bridge,
        scope,
        'mcp:execute-action',
        { tool: 'execute_js', params: { code: 'document.title' } },
        { browser: fixture.phoneKey },
      );
      assert.equal(scoped.errorCode, 'TOOL_NOT_ON_PHONE');
      assert.equal(scoped.tool, 'execute_js');
      assert.equal(scope.forBrowser(fixture.phoneKey).current(), null, 'the session was given no identity on the phone');
      const plain = await sendBrowserMessage(
        fixture.bridge,
        new AgentScope({ environment: {} }),
        { type: 'mcp:get-config' as MCPMessageType, payload: {} },
        { browser: fixture.phoneKey },
      );
      assert.equal(plain.errorCode, 'TOOL_NOT_ON_PHONE');

      await fixture.phone.settle();
      assert.deepEqual(claimedAgentIds(), []);
      assert.equal(fixture.phone.frames.length, 0);
      await extension.settle();
      assert.deepEqual(extension.requests(), []);
      assert.equal(fixture.bridge.isIdle(), true);

      // The count is a live one: a call the phone does serve registers its session and takes one place.
      const served = await (await fixture.openAgent()).call('list_tabs', { browser: 'android' });
      assert.equal(served.isError, false, served.text);
      assert.equal(claimedAgentIds().length, 1);
      await fixture.phone.settle();
      assert.deepEqual(fixture.phone.frames.map((frame) => frame.type), ['mcp:get-tabs']);
    });
  });

  test('fill_credential with ref sends exactly credential_id and ref to the phone', async () => {
    await withFixture(async (fixture) => {
      const extension = extensionOf(fixture);
      const placed = await fixture.call('list_tabs', { browser: 'android' });
      assert.equal(placed.isError, false, placed.text);

      // tab_id 2 is a window the phone listed. domain is upstream's ignored argument.
      const filled = await fixture.call('fill_credential', {
        credential_id: ENTRY_ID,
        ref: 'e4',
        domain: 'example.com',
        tab_id: 2,
      });
      assert.equal(filled.isError, false, filled.text);
      assert.equal(filled.json?.from, 'phone');
      const frame = fixture.phone.last('mcp:fill-credential');
      assert.deepEqual(frame.payload, { credential_id: ENTRY_ID, ref: 'e4' });
      assert.deepEqual(Object.keys(payloadOf(frame)).sort(), ['credential_id', 'ref']);
      assert.equal(frame.device, fixture.record.deviceId);

      const withUser = await fixture.call('fill_credential', { credential_id: ENTRY_ID, ref: 'e4', username_ref: 'e3' });
      assert.equal(withUser.isError, false, withUser.text);
      assert.deepEqual(fixture.phone.last('mcp:fill-credential').payload, {
        credential_id: ENTRY_ID,
        ref: 'e4',
        username_ref: 'e3',
      });

      const card = await fixture.call('use_payment_method', { payment_method_id: ENTRY_ID, ref: 'e9' });
      assert.equal(card.isError, false, card.text);
      assert.deepEqual(fixture.phone.last('mcp:use-payment-method').payload, { payment_method_id: ENTRY_ID, ref: 'e9' });

      // Without the field to fill, the phone is sent nothing and the caller is told what is missing.
      const sent = fixture.phone.frames.length;
      const noRef = await fixture.call('fill_credential', { credential_id: ENTRY_ID });
      assert.equal(noRef.isError, true);
      assert.match(noRef.text, /invalid_arguments/);
      assert.match(noRef.text, /credential_id, ref/);
      await fixture.phone.settle();
      assert.equal(fixture.phone.frames.length, sent);

      // The two lists carry no agent identity and go to the phone as they are.
      const logins = await fixture.call('list_credentials', {});
      assert.equal(logins.isError, false, logins.text);
      assert.deepEqual(fixture.phone.last('mcp:list-credentials').payload, {});

      await extension.settle();
      assert.deepEqual(extension.requests(), []);
    });
  });

  test('settings reads and changes the FSB app on the phone, and its refusals keep the phone\'s words', async () => {
    const answers: Record<string, Frame> = {
      '': { success: true, settings: { theme: 'System', wakeForAgent: false }, readOnly: ['wakeForAgent'] },
      theme: { success: true, key: 'theme', value: 'System', type: 'enum', writable: true, values: ['System', 'Dark', 'Light'] },
      wakeForAgent: { success: true, key: 'wakeForAgent', value: false, type: 'boolean', writable: false },
      nope: {
        success: false,
        errorCode: 'SETTING_UNKNOWN_KEY',
        error: 'FSB on the phone has no setting with that key.',
        recoveryHint: 'Call settings with no arguments to list the phone\'s settings.',
      },
    };
    const answer = (frame: Frame): Frame => {
      const { key, value } = (frame.payload ?? {}) as { key?: string; value?: string };
      if (frame.type === 'mcp:get-settings') return answers[key ?? ''];
      if (frame.type !== 'mcp:set-setting') return phoneAnswer(frame);
      if (key === 'nope') return answers.nope;
      if (value === undefined) {
        return {
          success: false,
          errorCode: 'SETTING_READ_ONLY',
          error: `${key} can be changed only by the phone's owner.`,
          recoveryHint: 'Ask the user to change it in the FSB app on the phone, under Settings.',
        };
      }
      return { success: true, key, value, previous: 'System', changed: [key], untold: 'not a field of the tool' };
    };
    await withFixture(async (fixture) => {
      const extension = extensionOf(fixture);
      const onPhone = await fixture.openAgent(fixture.phoneKey);

      const all = await onPhone.call('settings', {});
      assert.equal(all.isError, false, all.text);
      assert.deepEqual(all.json, { settings: { theme: 'System', wakeForAgent: false }, readOnly: ['wakeForAgent'] });
      const read = fixture.phone.last('mcp:get-settings');
      assert.equal(typeof payloadOf(read).agentId, 'string', 'the phone knows whose call it is');
      assert.equal(read.agentId, payloadOf(read).agentId);

      const one = await onPhone.call('settings', { key: 'theme' });
      assert.deepEqual(one.json, { key: 'theme', value: 'System', type: 'enum', writable: true, values: ['System', 'Dark', 'Light'] });

      const written = await onPhone.call('settings', { key: 'theme', value: 'Dark' });
      assert.equal(written.isError, false, written.text);
      assert.deepEqual(written.json, { key: 'theme', value: 'Dark', previous: 'System', changed: ['theme'] });
      assert.equal(payloadOf(fixture.phone.last('mcp:set-setting')).value, 'Dark');

      // An owner's setting: the value never leaves this process, and the phone's sentences reach the client.
      const owners = await onPhone.call('settings', { key: 'wakeForAgent', value: true });
      assert.equal(owners.isError, true);
      assert.equal(Object.hasOwn(payloadOf(fixture.phone.last('mcp:set-setting')), 'value'), false);
      assert.match(owners.text, /SETTING_READ_ONLY/);
      assert.match(owners.text, /wakeForAgent can be changed only by the phone's owner\./);
      assert.match(owners.text, /under Settings\./);

      const unknown = await onPhone.call('settings', { key: 'nope' });
      assert.equal(unknown.isError, true);
      assert.match(unknown.text, /SETTING_UNKNOWN_KEY/);
      assert.match(unknown.text, /FSB on the phone has no setting with that key\./);

      await extension.settle();
      assert.deepEqual(extension.requests('mcp:get-settings'), []);
      assert.deepEqual(extension.requests('mcp:set-setting'), []);
    }, { phoneAnswer: answer });
  });

  test('fill_credential without ref sends a browser the payload upstream sends', async () => {
    await withFixture(async (fixture) => {
      const extension = extensionOf(fixture);
      const filled = await fixture.call('fill_credential', { credential_id: 'login-1', domain: 'example.com', tab_id: 41 });
      assert.equal(filled.isError, false, filled.text);
      assert.equal(filled.json?.from, 'extension');

      const payload = payloadOf(extension.last('mcp:fill-credential'));
      // tools/vault.ts: domain, vaultProtocol, credentialId and tab_id, under upstream's names.
      assert.equal(payload.domain, 'example.com');
      assert.equal(payload.vaultProtocol, 2);
      assert.equal(payload.credentialId, 'login-1');
      assert.equal(payload.tab_id, 41);
      // And what the agent bridge adds to every agent-scoped call, with the two
      // task-report fields upstream 1.0.0 adds (task-accounting.ts). Nothing else.
      assert.deepEqual(Object.keys(payload).sort(), [
        'accountingAgent',
        'accountingTool',
        'agentId',
        'credentialId',
        'domain',
        'recordingCallId',
        'recordingLeaseMs',
        'recordingRunId',
        'tab_id',
        'vaultProtocol',
      ]);
      // A fill may wait on the user for minutes: the lease follows upstream's timeout, not the phone's.
      assert.equal(payload.recordingLeaseMs, 265_000);

      // With no arguments at all the user chooses on the page.
      const bare = await fixture.call('fill_credential', {});
      assert.equal(bare.isError, false, bare.text);
      assert.deepEqual(Object.keys(payloadOf(extension.last('mcp:fill-credential'))).sort(), [
        'accountingAgent',
        'accountingTool',
        'agentId',
        'recordingCallId',
        'recordingLeaseMs',
        'recordingRunId',
        'vaultProtocol',
      ]);

      await fixture.phone.settle();
      assert.deepEqual(fixture.phone.frames, []);
    });
  });

  test('fill_credential with ref on a browser session sends only the upstream payload keys', async () => {
    await withFixture(async (fixture) => {
      const extension = extensionOf(fixture);
      const base = { credential_id: 'login-1', domain: 'example.com' };

      const withRefs = await fixture.call('fill_credential', { ...base, ref: 'e4', username_ref: 'e3' });
      assert.equal(withRefs.isError, false, withRefs.text);
      const carried = extension.last('mcp:fill-credential');

      const without = await fixture.call('fill_credential', base);
      assert.equal(without.isError, false, without.text);
      const plain = extension.last('mcp:fill-credential');
      assert.notEqual(carried, plain);

      assert.deepEqual(Object.keys(payloadOf(carried)).sort(), Object.keys(payloadOf(plain)).sort());
      assert.equal(Object.hasOwn(payloadOf(carried), 'ref'), false);
      assert.equal(Object.hasOwn(payloadOf(carried), 'username_ref'), false);
      // No ref anywhere in the frame, under any key.
      assert.doesNotMatch(JSON.stringify(carried), /"e4"|"e3"|username_ref/);
      for (const key of ['domain', 'vaultProtocol', 'credentialId']) {
        assert.deepEqual(payloadOf(carried)[key], payloadOf(plain)[key], key);
      }

      // The same for a card.
      const card = await fixture.call('use_payment_method', { payment_method_id: 'card-1', ref: 'e9' });
      assert.equal(card.isError, false, card.text);
      const cardCarried = extension.last('mcp:use-payment-method');
      const cardPlainCall = await fixture.call('use_payment_method', { payment_method_id: 'card-1' });
      assert.equal(cardPlainCall.isError, false, cardPlainCall.text);
      const cardPlain = extension.last('mcp:use-payment-method');
      assert.deepEqual(Object.keys(payloadOf(cardCarried)).sort(), Object.keys(payloadOf(cardPlain)).sort());
      assert.doesNotMatch(JSON.stringify(cardCarried), /"e9"|"ref"/);
      assert.equal(payloadOf(cardCarried).paymentMethodId, 'card-1');

      // A ref that is not a ref is turned away by the tool's own schema, for any browser.
      const sent = extension.requests().length;
      const malformed = await fixture.call('fill_credential', { ...base, ref: '#password' });
      assert.equal(malformed.isError, true);
      assert.match(malformed.text, /Invalid arguments for tool fill_credential/);
      await extension.settle();
      assert.equal(extension.requests().length, sent);

      await fixture.phone.settle();
      assert.deepEqual(fixture.phone.frames, []);
    });
  });

  test('list_tabs passes the phone window shape through unchanged', async () => {
    // With a browser attached as well, the listing also says which browsers there are.
    await withFixture(async (fixture) => {
      const listed = await fixture.call('list_tabs', { browser: 'android' });
      assert.equal(listed.isError, false, listed.text);
      assert.ok(listed.json);
      const { browser, browsers, ...shape } = listed.json;
      assert.deepEqual(shape, PHONE_WINDOWS);
      assert.equal(browser, fixture.phoneKey);
      assert.deepEqual(browsers, [
        { browser: fixture.chromeKey, current: false, lastFocused: false },
        { browser: fixture.phoneKey, current: true, lastFocused: false },
      ]);

      const frame = fixture.phone.last('mcp:get-tabs');
      assert.equal(frame.device, fixture.record.deviceId);
      assert.equal(typeof payloadOf(frame).agentId, 'string');

      // A window the phone listed is a tab of the phone: a call that names it
      // follows it there, wherever the session is.
      assert.ok(fixture.chromeKey);
      const moved = await fixture.call('open_tab', { url: 'https://example.com/', browser: fixture.chromeKey, ...VISUAL });
      assert.equal(moved.json?.from, 'extension');
      const switched = await fixture.call('switch_tab', { tabId: 2, ...VISUAL });
      assert.equal(switched.isError, false, switched.text);
      assert.equal(switched.json?.from, 'phone');
      assert.deepEqual(payloadOf(fixture.phone.last('mcp:execute-action')).params, { tabId: 2 });
    });

    // Alone, the phone's answer is the whole result.
    await withFixture(async (fixture) => {
      const listed = await fixture.call('list_tabs', { browser: 'android' });
      assert.equal(listed.isError, false, listed.text);
      assert.deepEqual(listed.json, PHONE_WINDOWS);
    }, { extension: false });
  });

  test('the phone is never sent agent:register', async () => {
    await withFixture(async (fixture) => {
      const extension = extensionOf(fixture);
      const calls: Array<[string, Frame]> = [
        ['open_tab', { url: 'app://com.android.settings', browser: 'android', ...VISUAL }],
        ['click', { selector: 'e5', ...VISUAL }],
        ['read_page', {}],
        ['list_tabs', {}],
        ['fill_credential', { credential_id: ENTRY_ID, ref: 'e4' }],
        ['search_capabilities', { query: 'open wifi settings' }],
        ['complete_task', { summary: 'Opened settings' }],
      ];
      for (const [name, args] of calls) {
        const result = await fixture.call(name, args);
        assert.equal(result.isError, false, `${name}: ${result.text}`);
      }
      // A second session on the same server is a second agent on the phone.
      const second = await fixture.openAgent();
      const again = await second.call('open_tab', { url: 'app://com.android.chrome', browser: 'android', ...VISUAL });
      assert.equal(again.isError, false, again.text);

      await fixture.phone.settle();
      assert.equal(fixture.phone.frames.length, calls.length + 1, 'every call reached the phone, and nothing else did');
      assert.deepEqual(fixture.phone.frames.filter((frame) => frame.type === 'agent:register'), []);
      assert.deepEqual(
        fixture.phone.frames.map((frame) => frame.type),
        [
          'mcp:execute-action',
          'mcp:execute-action',
          'mcp:read-page',
          'mcp:get-tabs',
          'mcp:fill-credential',
          'mcp:capabilities-search',
          'mcp:task-status',
          'mcp:execute-action',
        ],
      );
      // The server answered each registration itself: one identity per session, held across its calls.
      const firstId = payloadOf(fixture.phone.frames[0]).agentId;
      assert.equal(typeof firstId, 'string');
      assert.equal(payloadOf(fixture.phone.frames[1]).agentId, firstId);
      assert.equal(payloadOf(fixture.phone.frames[2]).agentId, firstId);
      const secondId = payloadOf(fixture.phone.frames.at(-1) as Frame).agentId;
      assert.equal(typeof secondId, 'string');
      assert.notEqual(secondId, firstId);

      // No session went to the extension, so it was asked for no identity either.
      await extension.settle();
      assert.deepEqual(extension.requests(), []);
    });
  });

  test('a call that carries no agent identity is shaped for the phone, or refused, the same way', async () => {
    await withFixture(async (fixture) => {
      const extension = extensionOf(fixture);
      const placed = await fixture.call('list_tabs', { browser: 'android' });
      assert.equal(placed.isError, false, placed.text);

      // Upstream nests the filters and the limit. The phone reads them flat.
      const found = await fixture.call('search_memory', {
        query: 'turn on wifi',
        domain: 'com.android.settings',
        type: 'task',
        topN: 3,
      });
      assert.equal(found.isError, false, found.text);
      const search = fixture.phone.last('mcp:search-memory');
      assert.deepEqual(search.payload, { query: 'turn on wifi', domain: 'com.android.settings', type: 'task', topN: 3 });
      assert.equal(search.device, fixture.record.deviceId);

      const stats = await fixture.call('get_memory_stats', {});
      assert.equal(stats.isError, false, stats.text);
      assert.deepEqual(fixture.phone.last('mcp:get-memory').payload, {});

      // A resource describes the browser its session is in. The extension's
      // configuration has no phone meaning, and asking for every site guide
      // does not fit the phone's one-package lookup.
      const before = fixture.phone.frames.length;
      const config = await fixture.client.readResource({ uri: 'fsb://config' });
      const configText = String((config.contents[0] as { text?: unknown }).text);
      assert.match(configText, /does not work on a phone/);
      assert.match(configText, /It was not sent\./);
      assert.match(configText, /list_browsers/);
      const guides = await fixture.client.readResource({ uri: 'fsb://site-guides' });
      const guidesText = String((guides.contents[0] as { text?: unknown }).text);
      assert.match(guidesText, /invalid_arguments/);
      assert.match(guidesText, /get_site_guide/);
      await fixture.phone.settle();
      assert.equal(fixture.phone.frames.length, before, 'the phone was sent nothing for either');

      // The tab listing resource is the phone's windows.
      const tabs = await fixture.client.readResource({ uri: 'browser://tabs' });
      assert.deepEqual(JSON.parse(String((tabs.contents[0] as { text?: unknown }).text)), PHONE_WINDOWS);

      await extension.settle();
      assert.deepEqual(extension.requests(), []);
    });
  });

  test('the phone guide is offered beside upstream\'s prompts', async () => {
    await withFixture(async (fixture) => {
      const names = (await fixture.client.listPrompts()).prompts.map((prompt) => prompt.name);
      assert.ok(names.includes('phone-automation-guide'));
      // Upstream's own are all still there.
      for (const name of ['browser-automation-guide', 'tool-reference', 'search-and-extract', 'fill-form', 'monitor-page', 'navigate-and-read']) {
        assert.ok(names.includes(name), name);
      }
      const guide = await fixture.client.getPrompt({ name: 'phone-automation-guide' });
      assert.deepEqual(guide.messages, [{ role: 'user', content: { type: 'text', text: PHONE_PROMPT_TEXT } }]);
      // It names no tool the phone does not have and no way of starting the server that is gone.
      for (const gone of ['run_task', 'stop_task', 'get_task_status', '--phone']) {
        assert.equal(PHONE_PROMPT_TEXT.includes(gone), false, gone);
      }
      assert.doesNotMatch(PHONE_PROMPT_TEXT, /\bback\b/);
    }, { extension: false });
  });
});
