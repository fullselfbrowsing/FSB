import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { startHarness } from '../src/harness.ts';
import { HIDDEN_PHONE_TOOLS } from '../../../vendor/fsb/mcp/src/phone/tool-surface.ts';
import { registerRemoteLongAction } from '../../../vendor/fsb/mcp/src/relay/long-action.ts';
import { accessToken, modernToolCall, pairingFor } from './mcp-client.ts';

process.env.FSB_OIDC_COOKIE_KEYS = 'test-cookie-key-not-committed';

const persistence = 'The operator of this relay can see trees and screenshots in memory for the duration of the call. Nothing is persisted.';

// The ten tools with no meaning on a phone. Written out here so an emptied list cannot pass.
const browserOnly = [
  'hover', 'drop_file', 'upload_file', 'execute_js', 'set_attribute',
  'fill_sheet', 'read_sheet', 'search', 'go_forward', 'refresh',
];

function toolText(body: string): string {
  const payload = body.includes('\ndata:')
    ? body.split('\n').filter((line) => line.startsWith('data:')).map((line) => line.slice(5).trim()).find((line) => line.startsWith('{')) ?? body
    : body;
  const parsed = JSON.parse(payload) as { result?: { content?: Array<{ text?: string }> }; error?: { message?: string } };
  return parsed.result?.content?.[0]?.text ?? parsed.error?.message ?? payload;
}

async function toolList(url: string, token: string): Promise<Array<{ name: string; title?: string; description?: string; annotations?: Record<string, unknown> }>> {
  const response = await fetch(`${url}/mcp`, {
    method: 'POST',
    headers: {
      authorization: `Bearer ${token}`,
      'content-type': 'application/json',
      accept: 'application/json, text/event-stream',
      'mcp-protocol-version': '2026-07-28',
      'mcp-method': 'tools/list',
    },
    body: JSON.stringify({
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/list',
      params: {
        _meta: {
          'io.modelcontextprotocol/protocolVersion': '2026-07-28',
          'io.modelcontextprotocol/clientCapabilities': {},
        },
      },
    }),
  });
  const text = await response.text();
  const payload = text.includes('\ndata:')
    ? text.split('\n').filter((line) => line.startsWith('data:')).map((line) => line.slice(5).trim()).find((line) => line.startsWith('{')) ?? text
    : text;
  const parsed = JSON.parse(payload) as { result?: { tools?: Array<{ name: string; title?: string; description?: string; annotations?: Record<string, unknown> }> } };
  return parsed.result?.tools ?? [];
}

describe('remote long action', { concurrency: false }, () => {
  test('registerRemoteLongAction is a function', () => {
    assert.equal(typeof registerRemoteLongAction, 'function');
  });

  test('the remote list advertises the three long tools and no browser-only tool', async () => {
    assert.deepEqual([...HIDDEN_PHONE_TOOLS].sort(), [...browserOnly].sort());
    const harness = await startHarness();
    try {
      const token = await accessToken(harness);
      const tools = await toolList(harness.url, token);
      const names = tools.map((tool) => tool.name);
      assert.equal(tools.find((tool) => tool.name === 'stop_trigger')?.annotations?.destructiveHint, true);
      for (const name of ['run_task', 'stop_task', 'get_task_status', 'click', 'get_page_snapshot', 'capture_screenshot']) {
        assert.equal(names.includes(name), true, name);
      }
      for (const name of browserOnly) {
        assert.equal(names.includes(name), false, name);
      }
      // One tool for Back: go_back. The extra back tool is gone from the surface.
      assert.equal(names.includes('go_back'), true, 'go_back');
      assert.equal(names.includes('back'), false, 'back');
      assert.equal(new Set(names).size, names.length, 'a tool is listed twice');
      for (const tool of tools) {
        if (tool.name === 'ping') continue;
        assert.equal(typeof tool.title, 'string', tool.name);
        assert.match(tool.description ?? '', new RegExp(persistence.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
        const hints = tool.annotations ?? {};
        assert.equal(hints.readOnlyHint === true || hints.destructiveHint === true, true, tool.name);
      }
    } finally {
      await harness.close();
    }
  });

  test('run_task returns a handle without a second loop and status is needs_provider', async () => {
    const harness = await startHarness();
    let phone: WebSocket | undefined;
    try {
      const token = await accessToken(harness);
      const minted = await pairingFor(harness, token);
      phone = new WebSocket(`ws://127.0.0.1:${harness.port}/device`);
      const frames: string[] = [];
      const opened = new Promise<void>((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('phone open timed out')), 2000);
        phone.addEventListener('open', () => {
          clearTimeout(timer);
          resolve();
        }, { once: true });
        phone.addEventListener('error', () => {
          clearTimeout(timer);
          reject(new Error('phone failed'));
        }, { once: true });
      });
      await opened;
      const paired = new Promise<{ deviceId: string; secret: string }>((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('pair timed out')), 2000);
        phone.addEventListener('message', (event) => {
          const text = String(event.data);
          if (text.includes('mcp:')) frames.push(text);
          if (text.includes('device:paired')) {
            clearTimeout(timer);
            resolve(JSON.parse(text).payload);
          }
        });
      });
      phone.send(JSON.stringify({ id: 'pair', type: 'device:pair', payload: { token: minted.token } }));
      const binding = await paired;
      const first = await modernToolCall(harness, token, {
        name: 'run_task',
        arguments: { goal: 'open calendar' },
        id: 21,
        idempotencyKey: 'task-handle',
      });
      const firstBody = toolText(await first.text());
      assert.match(firstBody, /handle/);
      assert.equal(firstBody.toLowerCase().includes('completed'), false);
      const handle = JSON.parse(firstBody).handle as string;
      assert.equal(typeof handle, 'string');
      assert.equal(frames.filter((frame) => frame.includes('mcp:start-task')).length, 1);

      const second = await modernToolCall(harness, token, {
        name: 'run_task',
        arguments: { goal: 'open calendar' },
        id: 22,
        idempotencyKey: 'task-handle',
      });
      const secondBody = toolText(await second.text());
      assert.equal(JSON.parse(secondBody).handle, handle);
      assert.equal(frames.filter((frame) => frame.includes('mcp:start-task')).length, 1);

      const status = await modernToolCall(harness, token, {
        name: 'get_task_status',
        arguments: { handle },
        id: 23,
      });
      const statusBody = toolText(await status.text());
      assert.match(statusBody, /needs_provider/);
      assert.equal(statusBody.toLowerCase().includes('completed'), false);

      const other = await accessToken(harness);
      const refused = await modernToolCall(harness, other, {
        name: 'stop_task',
        arguments: { handle },
        id: 24,
      });
      assert.match(toolText(await refused.text()), /handle_required/);
      assert.equal(frames.filter((frame) => frame.includes('mcp:execute-action')).length, 0);

      const replyToStop = (accepted: boolean) => {
        phone!.addEventListener('message', (event) => {
          const frame = JSON.parse(String(event.data));
          const payload = accepted
            ? { success: true, status: 'stopped', handle }
            : { success: false, errorCode: 'confirmation_pending' };
          phone!.send(JSON.stringify({ id: frame.id, type: 'mcp:result', payload }));
        }, { once: true });
      };
      replyToStop(false);
      const declined = await modernToolCall(harness, token, { name: 'stop_task', arguments: { handle }, id: 27 });
      assert.equal(JSON.parse(toolText(await declined.text())).errorCode, 'confirmation_pending');
      const afterDecline = await modernToolCall(harness, token, { name: 'get_task_status', arguments: { handle }, id: 28 });
      assert.equal(JSON.parse(toolText(await afterDecline.text())).status, 'needs_provider');

      const closed = new Promise<void>((resolve) => phone!.addEventListener('close', () => resolve(), { once: true }));
      phone.close();
      await closed;
      const offline = await modernToolCall(harness, token, { name: 'stop_task', arguments: { handle }, id: 29 });
      assert.equal(JSON.parse(toolText(await offline.text())).errorCode, 'device_disconnected');

      phone = new WebSocket(`ws://127.0.0.1:${harness.port}/device`);
      await new Promise<void>((resolve, reject) => {
        phone!.addEventListener('open', () => resolve(), { once: true });
        phone!.addEventListener('error', reject, { once: true });
      });
      phone.send(JSON.stringify({
        id: 'auth', type: 'device:auth', payload: { secret: binding.secret, origin: `fsb-device://${binding.deviceId}` },
      }));
      replyToStop(true);
      const stopped = await modernToolCall(harness, token, {
        name: 'stop_task',
        arguments: { handle },
        id: 25,
      });
      assert.equal(JSON.parse(toolText(await stopped.text())).deviceNotified, true);
      const stop = JSON.parse(frames.find((frame) => frame.includes('mcp:execute-action')) ?? '{}');
      assert.deepEqual(stop.payload, { tool: 'stop_task', params: { handle } });

      const missing = await modernToolCall(harness, token, {
        name: 'stop_task',
        arguments: {},
        id: 26,
      });
      const missingBody = toolText(await missing.text());
      assert.equal(missingBody.includes('"success":true'), false);
      phone.close();
    } finally {
      phone?.close();
      await harness.close();
    }
  });
});
