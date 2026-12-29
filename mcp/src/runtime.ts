import { registerTaskCompletion } from './task-accounting.js';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { createServer } from './server.js';
import { WebSocketBridge } from './bridge.js';
import { TaskQueue } from './queue.js';
import { AgentScope } from './agent-scope.js';
import { detectMcpClientInventory } from './client-inventory.js';
import { registerAutopilotTools } from './tools/autopilot.js';
import { registerTriggerTools } from './tools/triggers.js';
import { registerManualTools } from './tools/manual.js';
import { registerReadOnlyTools } from './tools/read-only.js';
import { registerScreenshotTools } from './tools/screenshots.js';
import { registerObservabilityTools } from './tools/observability.js';
import { registerVaultTools } from './tools/vault.js';
import { registerCapabilityTools } from './tools/capabilities.js';
import { registerSettingsTool } from './tools/settings.js';
import { registerBrowserTools } from './tools/browsers.js';
import { registerResources } from './resources/index.js';
import { registerPrompts } from './prompts/index.js';
import { registerPairPhoneTool } from './phone/pair-tool.js';
import { registerPhonePrompts } from './phone/phone-prompts.js';
import { annotateTools, keepToolHandle, toolHandlesOf } from './tools/annotations.js';
import { registerCompactTools, type ToolMode } from './compact/register.js';
import { DEFAULT_WAKE_WAIT_MS, createWakeGate } from './browser-wake.js';

export type FSBRuntime = {
  server: McpServer;
  bridge: WebSocketBridge;
  queue: TaskQueue;
  agentScope: AgentScope;
};

type RuntimeOptions = {
  bridge?: WebSocketBridge;
  queue?: TaskQueue;
  agentScope?: AgentScope;
  // How long a call waits for a sleeping Safari it needs to wake. 0 never
  // waits. Tests shorten it.
  wakeWaitMs?: number;
  // Which tool list clients are sent: the full list (the default), or four
  // compact tools that reach the same tools by name (mcp/src/compact/).
  tools?: ToolMode;
};

export function createRuntime(options: RuntimeOptions = {}): FSBRuntime {
  const bridge = options.bridge ?? new WebSocketBridge();
  const queue = options.queue ?? new TaskQueue();
  const agentScope = options.agentScope ?? new AgentScope();
  const tools = options.tools ?? 'full';
  const server = createServer(tools);
  const pairPhone = registerPairPhoneTool(server, bridge);
  const wakeWaitMs = typeof options.wakeWaitMs === 'number' && Number.isFinite(options.wakeWaitMs)
    ? Math.max(0, options.wakeWaitMs)
    : DEFAULT_WAKE_WAIT_MS;
  annotateTools(server, wakeWaitMs > 0 ? { beforeCall: createWakeGate({ bridge, agentScope, waitMs: wakeWaitMs }) } : {});
  keepToolHandle(server, 'pair_phone', pairPhone);
  registerTaskCompletion(server,bridge,agentScope);

  if (typeof agentScope.setClientInfoSupplier === 'function') {
    agentScope.setClientInfoSupplier(() => server.server.getClientVersion?.() ?? null);
  }
  if (typeof agentScope.setClientInventorySupplier === 'function') {
    agentScope.setClientInventorySupplier(() => detectMcpClientInventory());
  }

  registerTriggerTools(server, bridge, queue, agentScope);
  registerManualTools(server, bridge, queue, agentScope);
  registerReadOnlyTools(server, bridge, queue, agentScope);
  registerScreenshotTools(server, bridge, queue, agentScope);
  registerObservabilityTools(server, bridge, queue, agentScope);
  registerVaultTools(server, bridge, queue, agentScope);
  registerCapabilityTools(server, bridge, queue, agentScope);
  registerSettingsTool(server, bridge, queue, agentScope);
  registerBrowserTools(server, bridge, queue, agentScope);
  registerAutopilotTools(server, bridge, queue, agentScope);
  registerResources(server, bridge, agentScope);
  registerPrompts(server);
  registerPhonePrompts(server);
  if (tools === 'compact') registerCompactTools(server, toolHandlesOf(server));

  return { server, bridge, queue, agentScope };
}
