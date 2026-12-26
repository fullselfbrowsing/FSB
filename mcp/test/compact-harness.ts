import './bridge-test-home.js';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { AgentScope } from '../src/agent-scope.js';
import { WebSocketBridge } from '../src/bridge.js';
import { TaskQueue } from '../src/queue.js';
import { createRuntime } from '../src/runtime.js';
import type { Operation } from '../src/compact/index-text.js';
import type { BrowserRosterEntry } from '../src/types.js';

// What the compact tests share: a fake bridge that records every frame it is
// sent and answers each one, and a client session on a runtime in either mode.

export const CHROME = 'chrome-4187c196';
export const PHONE = 'android-abcdefgh';
export const PAGE_URL = 'https://example.com/start';
export const TAB = 7;

// pair_phone opens a listener and runs adb, and sends the bridge nothing.
// That it is reached through fsb_sensitive is checked in compact-dispatch.
export const NOT_CALLED: ReadonlySet<string> = new Set(['pair_phone']);

export const SAMPLE_STRINGS: Record<string, string> = {
  url: 'https://example.com/next',
  selector: '#go',
  sourceSelector: '#from',
  targetSelector: '#to',
  code: 'return document.title',
  key: 'Enter',
  text: 'hello',
  query: 'shoes',
  summary: 'Done',
  reason: 'Blocked by a login',
  blocker: 'login',
  task: 'Find the price',
  domain: 'example.com',
  sessionId: 'session-1',
  trigger_id: 'trigger-1',
  slug: 'example.search',
  attribute: 'aria-label',
  value: 'yes',
  file_path: '/tmp/fsb-compact-test.txt',
  startCell: 'A1',
  csvData: 'a,b',
  range: 'A1:B2',
  credential_id: '4881612a-a2f0-4c82-8cdf-3b0c2ff7e232',
  payment_method_id: '4881612a-a2f0-4c82-8cdf-3b0c2ff7e233',
};

const OVERRIDES: Record<string, Record<string, unknown>> = {
  // Left out, the server mints a random id.
  trigger: { detached: true, trigger_id: 'trigger-1' },
  switch_tab: { tabId: TAB },
  scroll: { direction: 'down' },
};

function sampleValue(name: string, property: Record<string, unknown> | undefined): unknown {
  if (Array.isArray(property?.enum) && property.enum.length > 0) return property.enum[0];
  const type = property?.type;
  if (type === 'number' || type === 'integer') return 3;
  if (type === 'boolean') return false;
  if (type === 'object') return {};
  if (type === 'array') return [];
  return SAMPLE_STRINGS[name] ?? 'sample';
}

export function sampleArguments(operation: Operation): Record<string, unknown> {
  const args: Record<string, unknown> = {};
  for (const name of operation.properties) {
    if (!operation.required.has(name)) continue;
    args[name] = sampleValue(name, operation.schema.properties[name]);
  }
  if (operation.properties.includes('tab_id')) args.tab_id = TAB;
  if (operation.properties.includes('visual_reason')) args.visual_reason = 'Testing the compact list';
  if (operation.properties.includes('client')) args.client = 'Claude';
  return { ...args, ...OVERRIDES[operation.name] };
}

function rosterEntry(key: string, kind: 'chrome' | 'android'): BrowserRosterEntry {
  return {
    key,
    kind,
    extensionId: kind === 'chrome' ? 'abcdefghijklmnopabcdefghijklmnop' : null,
    extensionVersion: kind === 'android' ? null : '1.0.0',
    installInstanceId: null,
    windows: kind === 'android' ? null : 1,
    authorized: true,
    focusedAt: null,
    connectedAt: 2_000,
    ...(kind === 'android' ? { link: 'usb' as const } : {}),
  } as BrowserRosterEntry;
}

export type Frame = { type: string; payload?: Record<string, unknown>; browser?: string };
export type Reply = (message: Frame) => Record<string, unknown>;

/** What the fake answers by default: success, with a change report. */
export function defaultReply(message: Frame): Record<string, unknown> {
  if (message.type === 'agent:register') {
    return { success: true, agentId: 'agent-compact-test', agentIdShort: 'act', ownershipTokens: {} };
  }
  const tool = typeof message.payload?.tool === 'string' ? message.payload.tool : undefined;
  const moved = tool === 'navigate';
  return {
    success: true,
    ...(tool ? { tool } : {}),
    tabId: TAB,
    ownershipToken: 'token-for-the-server',
    change_report: {
      url: { before: PAGE_URL, after: moved ? SAMPLE_STRINGS.url : PAGE_URL, changed: moved },
      title_changed: false,
      dialogs_opened: [],
      nodes_added: tool === 'click' ? [{ tag: 'div', text: 'Saved' }] : [],
      nodes_removed: [],
      attrs_changed: [],
      inputs_changed: {},
      focus_shift: null,
      mutation_count: tool === 'click' ? 1 : 0,
      settle_ms: 120,
      truncated: false,
    },
  };
}

export type Recorder = { frames: Frame[] };

export function recordingBridge(recorder: Recorder, reply: Reply = defaultReply): WebSocketBridge {
  const bridge = new WebSocketBridge({ port: 0 });
  Object.defineProperty(bridge, 'isConnected', { value: true });
  Object.defineProperty(bridge, 'browserRoster', { value: [rosterEntry(CHROME, 'chrome'), rosterEntry(PHONE, 'android')] });
  bridge.isConnectedTo = () => true;
  bridge.sendAndWait = (async (message: Frame) => {
    recorder.frames.push(JSON.parse(JSON.stringify(message)));
    return reply(message);
  }) as WebSocketBridge['sendAndWait'];
  return bridge;
}

// Ids minted per call or per session, and the time the client inventory was
// read: different in any two runs, whatever the tool list.
const RANDOM_KEYS = new Set(['recordingCallId', 'recordingRunId', 'accountingCall', 'accountingAgent', 'checkedAt']);

/** Frames with the per-call random ids replaced, so two runs can be compared. */
export function normalized(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(normalized);
  if (value === null || typeof value !== 'object') return value;
  return Object.fromEntries(Object.entries(value).map(([key, inner]) => [
    key,
    RANDOM_KEYS.has(key) && (typeof inner === 'string' || typeof inner === 'number') ? '<random>' : normalized(inner),
  ]));
}

export async function session(
  tools: 'full' | 'compact',
  options: { startIn?: string | null; clientName?: string; reply?: Reply } = {},
) {
  const recorder: Recorder = { frames: [] };
  const agentScope = new AgentScope();
  const runtime = createRuntime({
    bridge: recordingBridge(recorder, options.reply),
    queue: new TaskQueue(),
    agentScope,
    tools,
    wakeWaitMs: 0,
  });
  if (options.startIn) runtime.agentScope.startIn(options.startIn);
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: options.clientName ?? 'claude-code', version: '1.0.0' });
  await runtime.server.connect(serverTransport);
  await client.connect(clientTransport);
  const close = async () => {
    await client.close();
    await runtime.server.close();
  };
  return { client, runtime, recorder, close };
}

/** The frames a session sent, with the random ids replaced, minus agent registration. */
export function actionFrames(recorder: Recorder): unknown[] {
  return normalized(recorder.frames.filter((frame) => frame.type !== 'agent:register')) as unknown[];
}

export type ToolResult = { content?: Array<{ type: string; text?: string }>; isError?: boolean };

export function textsOf(result: unknown): string[] {
  const content = ((result as ToolResult).content ?? []);
  return content.filter((item) => item.type === 'text').map((item) => item.text ?? '');
}
