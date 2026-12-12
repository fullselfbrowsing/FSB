import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { WebSocketBridge } from '../src/bridge.js';
import { TaskQueue } from '../src/queue.js';
import { createRuntime } from '../src/runtime.js';
import { registerPhoneTools } from '../src/phone/parity-tools.js';
import {
  HIDDEN_PHONE_TOOLS,
  LATER_PHONE_TOOLS,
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
  test('--phone hides the ten tools and the later tools', () => {
    const phone = advertisedPhoneTools(registeredNames());
    for (const name of HIDDEN_PHONE_TOOLS) {
      assert.equal(phone.includes(name), false, name);
    }
    for (const name of LATER_PHONE_TOOLS) {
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
      return { success: false, errorCode: 'vault_not_unlocked', status: 'not unlocked' };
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
      assert.match(JSON.stringify(result.content), /vault_not_unlocked/);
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
      const replay = listed.find((tool) => tool.name === 'replay_session');
      assert.ok(replay);
      assert.deepEqual(Object.keys(replay.inputSchema.properties ?? {}), ['sessionId']);
      await client.callTool({
        name: 'replay_session',
        arguments: { sessionId: id, confirmed: true, steps: [] },
      });
      assert.deepEqual(requests.at(-1), { type: 'mcp:replay-session', payload: { sessionId: id } });
    } finally {
      await client.close();
      await server.close();
    }
  });
});
