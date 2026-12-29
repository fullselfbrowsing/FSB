/**
 * The compact tool list: four tools in place of the full list (#223).
 *
 * The full list's tools stay registered and keep their handles. In compact
 * mode they are switched off in the list, and fsb_read, fsb_nav, fsb_act and
 * fsb_sensitive reach them by name (dispatch.ts). The four are registered
 * outside the annotation wrapper (tools/annotations.ts): the wake gate and
 * task accounting run once per operation, under the operation's own name,
 * inside the handle each step calls.
 *
 * The full list is the default. `--tools compact`, FSB_MCP_TOOLS=compact, or
 * `?tools=compact` on the HTTP endpoint chooses this one.
 */
import { McpServer, type RegisteredTool } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import {
  COMPACT_TOOL_NAMES,
  COMPACT_TOOL_TITLES,
  EFFECT_CLASSES,
  HELP_OPERATION,
  compactToolHints,
  type EffectClass,
} from './classes.js';
import { runCompactCall, type CompactContext } from './dispatch.js';
import { buildOperations, describeTool, type Operation } from './index-text.js';

export type ToolMode = 'full' | 'compact';
export const TOOL_MODES: readonly ToolMode[] = ['full', 'compact'];
export const DEFAULT_TOOL_MODE: ToolMode = 'full';
/** The environment variable that chooses the tool list. */
export const TOOL_MODE_ENV = 'FSB_MCP_TOOLS';
/** The query parameter on the HTTP endpoint that chooses the tool list: /mcp?tools=compact. */
export const TOOL_MODE_PARAMETER = 'tools';

export function parseToolMode(value: unknown): ToolMode | null {
  if (typeof value !== 'string') return null;
  const mode = value.trim().toLowerCase();
  return (TOOL_MODES as readonly string[]).includes(mode) ? mode as ToolMode : null;
}

/**
 * The first of the values that names a mode, else the default. A value that
 * names none is reported through `onInvalid` and skipped.
 */
export function resolveToolMode(
  values: readonly unknown[],
  onInvalid?: (value: string) => void,
): ToolMode {
  for (const value of values) {
    if (value === undefined || value === null || value === '' || value === true) continue;
    const mode = parseToolMode(value);
    if (mode) return mode;
    onInvalid?.(String(value));
  }
  return DEFAULT_TOOL_MODE;
}

/** An object or list some clients send as JSON text. */
function fromJsonText(value: unknown): unknown {
  if (typeof value !== 'string') return value;
  try {
    return JSON.parse(value);
  } catch {
    return value;
  }
}

/** One step. An operation's name alone is read as {op: name}; the schema clients are sent shows the object. */
const STEP = z.preprocess(
  (value) => (typeof value === 'string' ? { op: value } : value),
  z.object({ op: z.string() }).passthrough(),
);

/**
 * The arguments are explained in the description (index-text.ts), once, so
 * the schema carries only their types, and the step limit.
 */
function inputSchema(effect: EffectClass) {
  return z.object({
    op: z.string().optional(),
    args: z.preprocess(fromJsonText, z.record(z.unknown())).optional(),
    steps: z.preprocess(fromJsonText, z.array(STEP)).optional().describe('At most 12.'),
    // Numbers can arrive as text (tools/schema-bridge.ts).
    tab_id: z.preprocess((value) => (value === '' ? NaN : value), z.coerce.number().int().finite()).optional(),
    ...(effect === 'read' ? {} : {
      reason: z.string().optional(),
      is_final: z.boolean().optional(),
    }),
  }).passthrough();
}

export type CompactSurface = {
  operations: ReadonlyMap<string, Operation>;
  tools: ReadonlyMap<string, RegisteredTool>;
};

/**
 * Switch the full list's tools off in the list and register the four compact
 * tools in front of them. Call it after every tool is registered.
 */
export function registerCompactTools(
  server: McpServer,
  handles: ReadonlyMap<string, RegisteredTool>,
  options: { timeBudgetMs?: number; now?: () => number } = {},
): CompactSurface {
  const operations = buildOperations(handles);
  for (const operation of operations.values()) operation.handle.disable();
  const context: CompactContext = {
    operations,
    clientInfo: () => server.server.getClientVersion?.() ?? null,
    ...options,
  };
  const reachable = [...operations.keys(), HELP_OPERATION];
  const tools = new Map<string, RegisteredTool>();
  for (const effect of EFFECT_CLASSES) {
    const name = COMPACT_TOOL_NAMES[effect];
    const title = COMPACT_TOOL_TITLES[effect];
    // McpServer.prototype, not the instance: the instance's registerTool is
    // the annotation wrapper, which would gate and account the call twice.
    const tool = McpServer.prototype.registerTool.call(
      server,
      name,
      {
        title,
        description: describeTool(effect, operations),
        inputSchema: inputSchema(effect),
        annotations: { title, ...compactToolHints(effect, reachable) },
      },
      (input: unknown, extra: unknown) => runCompactCall(effect, input, extra, context),
    ) as RegisteredTool;
    tools.set(name, tool);
  }
  return { operations, tools };
}

