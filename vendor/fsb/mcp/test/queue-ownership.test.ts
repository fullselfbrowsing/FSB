import './bridge-test-home.js';
import assert from 'node:assert/strict';
import { chmodSync, readFileSync, writeFileSync } from 'node:fs';
import { describe, test } from 'node:test';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import WebSocket from 'ws';
import { AgentScope } from '../src/agent-scope.js';
import { getBridgeAuthPath, rememberLocalDevice, rotateBridgeSessionSecret } from '../src/bridge-auth.js';
import { WebSocketBridge } from '../src/bridge.js';
import { browserKeyCandidates } from '../src/browser-routing.js';
import { mapFSBError } from '../src/errors.js';
import { TaskQueue } from '../src/queue.js';
import { createRuntime } from '../src/runtime.js';
import { getAllowedMcpVisualClientLabels } from '../src/tools/visual-session.js';
import {
  claimAgent,
  claimedAgentIds,
  passThroughTabs,
  resetAgentClaims,
  setAgentCap,
} from '../src/phone/ownership-cap.js';

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function onceOpen(ws: WebSocket): Promise<boolean> {
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(false), 1500);
    ws.once('open', () => {
      clearTimeout(timer);
      resolve(true);
    });
    ws.once('error', () => {
      clearTimeout(timer);
      resolve(false);
    });
  });
}

describe('queue and ownership', { concurrency: false }, () => {
  test('a mutation waits while get_page_snapshot does not', async () => {
    const queue = new TaskQueue();
    let releaseMutation: () => void = () => {};
    const gate = new Promise<void>((resolve) => {
      releaseMutation = resolve;
    });
    let mutationEntered = false;
    const mutation = queue.enqueue('click', async () => {
      mutationEntered = true;
      await gate;
      return 'clicked';
    });
    const started = Date.now();
    while (!mutationEntered && Date.now() - started < 1000) await delay(10);
    assert.equal(mutationEntered, true);
    let snapshotDone = false;
    const snapshot = queue.enqueue('get_page_snapshot', async () => {
      snapshotDone = true;
      return 'snapshot';
    });
    await snapshot;
    assert.equal(snapshotDone, true);
    let mutationDone = false;
    void mutation.then(() => {
      mutationDone = true;
    });
    await delay(20);
    assert.equal(mutationDone, false);
    releaseMutation();
    assert.equal(await mutation, 'clicked');
  });

  test('a missing visual_reason or a bad client does not send', async () => {
    // The click tool as the server registers it, called the way a client calls
    // it. The bridge is stood in for, so every frame a call would send is counted.
    const bridge = new WebSocketBridge({ port: 0 });
    const sent: Array<{ type?: unknown; payload?: unknown }> = [];
    Object.defineProperty(bridge, 'isConnected', { value: true });
    bridge.sendAndWait = async (message) => {
      sent.push(message);
      return message.type === 'agent:register' ? { success: true, agentId: 'agent-visual-1' } : { success: true };
    };
    const { server } = createRuntime({ bridge, agentScope: new AgentScope({ environment: {} }) });
    const client = new Client({ name: 'queue-ownership-test', version: '1' });
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    await server.connect(serverTransport);
    await client.connect(clientTransport);
    const click = async (args: Record<string, unknown>): Promise<{ isError: boolean; text: string }> => {
      const result = await client.callTool({ name: 'click', arguments: args });
      const parts = result.content as Array<{ text?: string }>;
      return { isError: result.isError === true, text: parts.map((part) => part.text ?? '').join('\n') };
    };
    // What upstream's validator answers, in the words the tool result carries.
    const refusal = (fields: Record<string, unknown>): string =>
      mapFSBError({ success: false, tool: 'click', ...fields }).content[0].text;
    try {
      // The schema itself requires the field, so a call without it never reaches the handler.
      const missing = await click({ client: 'Claude' });
      assert.equal(missing.isError, true);
      assert.match(missing.text, /visual_reason/);
      assert.equal(sent.length, 0);

      // A blank one passes the schema and is turned away by upstream's own check.
      const blank = await click({ visual_reason: '   ', client: 'Claude' });
      assert.equal(blank.isError, true);
      assert.equal(blank.text, refusal({ errorCode: 'VISUAL_FIELDS_REQUIRED' }));
      assert.equal(sent.length, 0);

      const noClient = await click({ visual_reason: 'show the click', client: '' });
      assert.equal(noClient.isError, true);
      assert.equal(noClient.text, refusal({ errorCode: 'VISUAL_FIELDS_REQUIRED' }));
      assert.equal(sent.length, 0);

      const bad = await click({ visual_reason: 'show the click', client: 'Not A Client' });
      assert.equal(bad.isError, true);
      assert.equal(bad.text, refusal({
        errorCode: 'BADGE_NOT_ALLOWED',
        clientLabel: 'Not A Client',
        allowedClients: getAllowedMcpVisualClientLabels(),
      }));
      assert.notEqual(bad.text, blank.text);
      assert.equal(sent.length, 0);

      const allowed = await click({ visual_reason: 'show the click', client: 'Claude' });
      assert.equal(allowed.isError, false);
      assert.deepEqual(JSON.parse(allowed.text), { success: true });
      // The session's registration, then the action with the badge fields beside it.
      assert.deepEqual(sent.map((message) => message.type), ['agent:register', 'mcp:execute-action']);
      const action = sent[1].payload as Record<string, unknown>;
      assert.equal(action.tool, 'click');
      assert.deepEqual(action.visualSession, { visualReason: 'show the click', client: 'Claude', isFinal: false });
    } finally {
      await client.close();
      await server.close();
    }
  });

  test('the ninth claim is AGENT_CAP_REACHED and a lowered cap does not evict', () => {
    resetAgentClaims();
    setAgentCap(8);
    for (let index = 1; index <= 8; index += 1) {
      const result = claimAgent(`agent-${index}`);
      assert.equal(result.ok, true);
    }
    const ninth = claimAgent('agent-9');
    assert.equal(ninth.ok, false);
    if (ninth.ok) return;
    assert.equal(ninth.errorCode, 'AGENT_CAP_REACHED');
    assert.equal(ninth.cap, 8);
    assert.equal(ninth.active, 8);

    resetAgentClaims();
    setAgentCap(2);
    assert.equal(claimAgent('one').ok, true);
    assert.equal(claimAgent('two').ok, true);
    const third = claimAgent('three');
    assert.equal(third.ok, false);

    resetAgentClaims();
    setAgentCap(8);
    assert.equal(claimAgent('kept-a').ok, true);
    assert.equal(claimAgent('kept-b').ok, true);
    setAgentCap(1);
    assert.deepEqual(claimedAgentIds().sort(), ['kept-a', 'kept-b']);
    const afterDrop = claimAgent('kept-c');
    assert.equal(afterDrop.ok, false);
  });

  test('the ninth device register is not sent on the socket', async () => {
    resetAgentClaims();
    setAgentCap(8);
    rotateBridgeSessionSecret();
    const path = getBridgeAuthPath();
    const parsed = JSON.parse(readFileSync(path, 'utf8')) as Record<string, unknown>;
    const device = {
      deviceId: 'DeviceCap1',
      secret: 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
      expiresAt: Date.now() + 60 * 24 * 60 * 60 * 1000,
    };
    parsed.devices = [device];
    rememberLocalDevice(device);
    writeFileSync(path, `${JSON.stringify(parsed)}\n`, 'utf8');
    chmodSync(path, 0o600);

    const bridge = new WebSocketBridge({ port: 0, handshakeTimeoutMs: 4_000 });
    await bridge.connect();
    const ws = new WebSocket(`ws://127.0.0.1:${bridge.listeningPort()}`, {
      origin: 'fsb-device://DeviceCap1',
    });
    const frames: Array<{ type?: string }> = [];
    ws.on('message', (data) => {
      const raw = typeof data === 'string' ? data : data.toString();
      const message = JSON.parse(raw) as { id?: string; type?: string };
      frames.push(message);
      // The server answers a phone's registrations itself. Were one written
      // here all the same, it is answered, so the count below fails and
      // nothing waits out a timeout.
      if (message.type === 'agent:register' && message.id) {
        ws.send(JSON.stringify({
          id: message.id,
          type: 'mcp:result',
          payload: { success: true, agentId: `minted-${frames.length}` },
        }));
      }
    });
    /** One round trip on the transport: everything the hub wrote to this socket before it has arrived. */
    const settled = (): Promise<void> => new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('the hub did not answer a ping')), 1500);
      ws.once('pong', () => {
        clearTimeout(timer);
        resolve();
      });
      ws.ping();
    });
    try {
      assert.equal(await onceOpen(ws), true);
      ws.send(JSON.stringify({
        type: 'device:auth',
        payload: { secret: 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' },
      }));
      await settled();
      // The phone is a browser under its own key, and a registration names that key.
      const key = browserKeyCandidates('android', null, 'DeviceCap1')[0];
      assert.equal(key, 'android-deviceca');
      assert.deepEqual((bridge.browserRoster ?? []).map((entry) => entry.key), [key]);

      const granted = new Set<string>();
      for (let index = 0; index < 8; index += 1) {
        granted.add(await new AgentScope().forBrowser(key).ensure(bridge));
      }
      assert.equal(granted.size, 8);
      assert.deepEqual(claimedAgentIds().sort(), [...granted].sort());

      // The ninth session is refused by the server, with the cap and the count.
      await assert.rejects(
        () => new AgentScope().forBrowser(key).ensure(bridge),
        (error: unknown) => {
          const refused = error as Error & { errorCode?: string; cap?: number; active?: number };
          assert.equal(refused.message, 'AGENT_CAP_REACHED');
          assert.equal(refused.errorCode, 'AGENT_CAP_REACHED');
          assert.equal(refused.cap, 8);
          assert.equal(refused.active, 8);
          return true;
        },
      );
      assert.equal(claimedAgentIds().length, 8);

      // No registration, granted or refused, was written to the phone's socket.
      await settled();
      assert.equal(frames.filter((frame) => frame.type === 'agent:register').length, 0);
      assert.deepEqual(frames, []);
    } finally {
      ws.terminate();
      bridge.disconnect();
    }
  });

  test('a window-handle tab shape passes through unchanged', () => {
    const tabs = [{ id: 4, title: 'Chat', isActive: true, domain: 'com.example', windowId: 9 }];
    assert.deepEqual(passThroughTabs(tabs), tabs);
  });
});
