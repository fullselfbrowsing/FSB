import { AsyncLocalStorage } from 'node:async_hooks';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import type { AgentScope } from './agent-scope.js';
import type { WebSocketBridge } from './bridge.js';
import { sendAgentScopedBridgeMessage } from './agent-bridge.js';

const taskId = z.string().min(1).max(128);
const uuid = z.string().uuid();
export function clientTaskKey(agentId: string, id: string): string {
  return uuid.safeParse(id).success ? id : agentId + '/' + id;
}
export const taskContext = new AsyncLocalStorage<{ id?: string; tool: string }>();

// Host metadata belongs to one concurrent tools/call, never to a process-global task.
export function withTaskContext(tool: string, handler: (...args: unknown[]) => unknown): (...args: unknown[]) => unknown {
  return function (this: unknown, ...args) {
    const extra = args.at(-1) as { _meta?: Record<string, unknown> } | undefined;
    const meta = extra?._meta;
    const related = meta?.['io.modelcontextprotocol/related-task'] as { taskId?: unknown } | undefined;
    const id = taskId.safeParse(meta?.['fsb/task-id'] ?? related?.taskId);
    const invoke = () => handler.apply(this, args);
    return taskContext.run({ id: id.success ? id.data : undefined, tool }, invoke);
  };
}

export function registerTaskCompletion(server: McpServer, bridge: WebSocketBridge, scope: AgentScope): void {
  const count = z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER);
  const schema = z.object({
    method: z.literal('notifications/fsb/task-completed'),
    params: z.object({
      task_id: taskId,
      browser: z.string().max(128).optional(),
      // Normalized whole-task counters, including cache and reasoning once.
      usage: z.object({ tokens: count, cached: count.nullable() }).optional(),
      all_tools_observed: z.boolean(),
      non_fsb_tool_count: count,
      included_child_task_ids: z.array(taskId).max(64).optional(),
      included_children: z
        .array(z.object({ kind: z.enum(['client', 'autopilot', 'delegate']), id: taskId }))
        .max(64)
        .optional(),
    }),
  });
  server.server.setNotificationHandler(schema, async ({ params }) => {
    const agent = scope.accountingIdentity().accountingAgent;
    const clientKey = (id: string) => clientTaskKey(agent, id);
    const children = (params.included_child_task_ids ?? []).map((id) => 'client:' + clientKey(id));
    for (const { kind, id } of params.included_children ?? []) {
      children.push(kind + ':' + (kind === 'client' ? clientKey(id) : id));
    }
    await sendAgentScopedBridgeMessage(
      bridge,
      scope,
      'mcp:task-accounting',
      {
        taskId: clientKey(params.task_id),
        usage: params.usage,
        taskType: params.non_fsb_tool_count ? 'mixed' : params.all_tools_observed ? 'fsb_only' : 'unknown',
        includedChildren: children,
      },
      { browser: params.browser }
    );
  });
}
