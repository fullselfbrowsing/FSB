import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { WebSocketBridge } from '../src/bridge.js';
import { TaskQueue } from '../src/queue.js';
import { createRuntime } from '../src/runtime.js';
import { PHONE_TOOLS, registerPhoneTools } from '../src/phone/parity-tools.js';
import { adaptForPhone, phoneFrameRefusal } from '../src/phone/adapt.js';
import {
  HIDDEN_PHONE_TOOLS,
  UNOFFERED_PHONE_TOOLS,
  PHONE_ALLOWLIST,
  advertisedPhoneTools,
  phoneDispatch,
  phoneDisconnectedWording,
} from '../src/phone/tool-surface.js';
import { PHONE_PROMPT_TEXT } from '../src/phone/phone-prompts.js';

function registeredNames(): string[] {
  const runtime = createRuntime();
  const tools = (runtime.server as unknown as { _registeredTools: Record<string, unknown> })._registeredTools;
  return Object.keys(tools);
}

describe('phone surface', { concurrency: false }, () => {
  test('--phone hides the ten tools and the unoffered tools', () => {
    const phone = advertisedPhoneTools(registeredNames());
    for (const name of HIDDEN_PHONE_TOOLS) {
      assert.equal(phone.includes(name), false, name);
    }
    for (const name of UNOFFERED_PHONE_TOOLS) {
      assert.equal(phone.includes(name), false, name);
    }
    for (const name of phone) {
      assert.equal(PHONE_ALLOWLIST.includes(name), true, name);
    }
    const unfiltered = new Set(registeredNames());
    for (const name of PHONE_ALLOWLIST) {
      if (unfiltered.has(name)) assert.equal(phone.includes(name), true, name);
    }
  });

  test('a hidden call is an absence rather than a fake success', () => {
    for (const name of ['hover', 'run_task']) {
      const result = phoneDispatch(name);
      assert.equal(result.success, false);
      assert.equal(result.errorCode, 'TOOL_ABSENT');
    }
    assert.equal('forward' in phoneDispatch('click'), true);
    assert.equal(PHONE_PROMPT_TEXT.includes('run_task'), false);
    assert.equal(PHONE_PROMPT_TEXT.includes('stop_task'), false);
    assert.equal(PHONE_PROMPT_TEXT.includes('get_task_status'), false);
  });

  test('the phone offers the settings tool', () => {
    // Quick task 261221-5vr: it reads and changes the settings of the FSB app on the phone.
    assert.equal(advertisedPhoneTools(registeredNames()).includes('settings'), true);
    assert.deepEqual(phoneDispatch('settings'), { forward: true });
  });

  test('the phone prompt names no blocked app, only the owner\'s Off or Ask', () => {
    // Quick task 261216-pn4: every app is Auto out of the box, and nothing is blocked.
    assert.equal(PHONE_PROMPT_TEXT.includes('no-go'), false);
    assert.equal(PHONE_PROMPT_TEXT.includes('blocked'), false);
    assert.equal(PHONE_PROMPT_TEXT.includes('Off or Ask'), true);
  });

  test('a phone has no session replay tools', () => {
    // One server lists one tool list for every browser, so both stay listed
    // for the extension. A call routed to a phone is refused before anything
    // is sent, because no phone tool serves either message type.
    const listed = new Set(registeredNames());
    const replays = [
      ['replay_session', 'mcp:replay-session'],
      ['get_session_replay', 'mcp:get-session-replay'],
    ] as const;
    for (const [name, type] of replays) {
      assert.equal(listed.has(name), true, name);
      assert.equal(PHONE_ALLOWLIST.includes(name as (typeof PHONE_ALLOWLIST)[number]), false, name);
      assert.deepEqual(phoneDispatch(name), { success: false, errorCode: 'TOOL_ABSENT' });
      assert.equal(PHONE_TOOLS.some((tool) => tool.name === name || tool.type === type), false, name);
      const adapted = adaptForPhone({ type, payload: { sessionId: 'session-1' } });
      assert.equal(adapted.send, false, name);
      if (adapted.send) continue;
      assert.equal(adapted.refusal.errorCode, 'TOOL_NOT_ON_PHONE', name);
      assert.equal(phoneFrameRefusal(type, { sessionId: 'session-1' })?.errorCode, 'TOOL_NOT_ON_PHONE', name);
    }
  });

  test('no phone tool description promises a biometric prompt', () => {
    for (const tool of PHONE_TOOLS) assert.doesNotMatch(tool.description, /biometric/i, tool.name);
  });

  test('disconnected phone wording keeps the typed code and does not say content script', () => {
    const wording = phoneDisconnectedWording('extension_not_connected');
    assert.equal(wording.code, 'extension_not_connected');
    assert.equal(wording.text.toLowerCase().includes('content script'), false);
    assert.equal(wording.text.toLowerCase().includes('phone socket is not connected'), true);
  });

  test('nearby phone tools enforce their argument shapes and preserve device refusals', async () => {
    const bridge = new WebSocketBridge();
    const requests: unknown[] = [];
    Object.defineProperty(bridge, 'isConnected', { value: true });
    bridge.sendAndWait = async (request) => {
      requests.push(request);
      return { success: false, errorCode: 'vault_update_pending' };
    };
    const server = new McpServer({ name: 'phone-tools-test', version: '1' });
    registerPhoneTools(server, bridge, new TaskQueue());
    const client = new Client({ name: 'phone-vault-test', version: '1' });
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    await server.connect(serverTransport);
    await client.connect(clientTransport);
    try {
      const listed = (await client.listTools()).tools;
      const fill = listed.find((tool) => tool.name === 'fill_credential');
      assert.ok(fill);
      assert.deepEqual(Object.keys(fill.inputSchema.properties ?? {}).sort(), ['credential_id', 'ref', 'username_ref']);
      const id = '4881612a-a2f0-4c82-8cdf-3b0c2ff7e232';
      const result = await client.callTool({
        name: 'fill_credential',
        arguments: { credential_id: id, ref: 'e4', password: 'test-marker', otp: '567891' },
      });
      assert.deepEqual(requests, [{ type: 'mcp:fill-credential', payload: { credential_id: id, ref: 'e4' } }]);
      assert.equal(result.isError, true);
      assert.match(JSON.stringify(result.content), /vault_update_pending/);
      const extensionArgs = (createRuntime().server as unknown as {
        _registeredTools: Record<string, { inputSchema: { shape: object } }>;
      })._registeredTools.fill_credential.inputSchema.shape;
      assert.deepEqual(Object.keys(extensionArgs), ['credential_id', 'domain', 'tab_id', 'ref', 'username_ref']);
      const trigger = listed.find((tool) => tool.name === 'trigger');
      assert.ok(trigger);
      assert.doesNotMatch(JSON.stringify(trigger), /refresh-poll/);
      const condition = { kind: 'threshold', operator: '>=', target: 10 };
      await client.callTool({ name: 'trigger', arguments: { selector: 'e4', condition } });
      assert.deepEqual(requests.at(-1), { type: 'mcp:trigger', payload: { selector: 'e4', condition } });
      assert.ok(listed.some((tool) => tool.name === 'get_site_guide'));
      const capability = listed.find((tool) => tool.name === 'invoke_capability');
      assert.ok(capability);
      assert.deepEqual(Object.keys(capability.inputSchema.properties ?? {}).sort(), ['params', 'slug']);
      await client.callTool({
        name: 'invoke_capability',
        arguments: { slug: 'android.settings.wifi', params: {}, confirmed: true },
      });
      assert.deepEqual(requests.at(-1), {
        type: 'mcp:capabilities-invoke',
        payload: { slug: 'android.settings.wifi', params: {} },
      });
      for (const name of ['list_sessions', 'get_session_detail', 'get_logs']) {
        assert.ok(listed.some((tool) => tool.name === name), name);
      }
      await client.callTool({ name: 'get_session_detail', arguments: { sessionId: id } });
      assert.deepEqual(requests.at(-1), { type: 'mcp:get-session', payload: { sessionId: id } });
    } finally {
      await client.close();
      await server.close();
    }
  });
});
