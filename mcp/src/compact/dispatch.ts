/**
 * How a compact call runs (#223).
 *
 * A call names one operation, {op, args}, or several, {steps: [...]}. Each
 * operation is checked against the tool's class, its arguments are put in the
 * operation's own shape, validated with the operation's own input schema, and
 * passed to the operation's own handler: the two steps the SDK takes for a
 * direct call (mcp/node_modules/@modelcontextprotocol/sdk/dist/esm/server/mcp.js,
 * validateToolInput and executeToolHandler). The handler is the one the full
 * tool list calls, with the wake gate and task accounting already in front of
 * it (tools/annotations.ts), so the browser or the phone is sent the same
 * messages either way.
 *
 * A batch is checked whole before its first step runs: every name, class and
 * argument. Its steps then run one after another and stop at the first
 * failure, at an outcome that is not known, when the client cancels, or when
 * the time budget is used. Steps are data: nothing the model writes runs on
 * this computer.
 */
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import {
  getParseErrorMessage,
  normalizeObjectSchema,
  safeParseAsync,
} from '@modelcontextprotocol/sdk/server/zod-compat.js';
import { phoneClientLabel } from '../phone/adapt.js';
import {
  getAllowedMcpVisualClientLabels,
  normalizeMcpVisualClientLabel,
} from '../tools/visual-session.js';
import {
  BATCHABLE_SENSITIVE_OPERATIONS,
  COMPACT_TOOL_NAMES,
  HELP_OPERATION,
  annotationsOf,
  classCovers,
  classRank,
  effectClassOf,
  type EffectClass,
} from './classes.js';
import {
  fullSignature,
  helpCall,
  helpFor,
  helpIndex,
  type Operation,
} from './index-text.js';
import { compactResult } from './results.js';

export const MAX_BATCH_STEPS = 12;
/** No step starts once a batch has run this long, so it ends inside a client's tool timeout. */
export const BATCH_TIME_BUDGET_MS = 45_000;
/**
 * The labels of the full tool list's page actions. An operation that takes
 * none of them drops them without a note: agents send them everywhere.
 */
const LABEL_ARGUMENTS: ReadonlySet<string> = new Set(['visual_reason', 'client', 'is_final', 'reason']);
/** Call-level arguments a batch gives each step that takes them. */
const CALL_DEFAULTS = ['tab_id', 'reason', 'visual_reason', 'client', 'is_final'] as const;

type Args = Record<string, unknown>;

export type CompactContext = Readonly<{
  operations: ReadonlyMap<string, Operation>;
  /** The connected client's initialize info, read at call time. */
  clientInfo: () => unknown;
  now?: () => number;
  timeBudgetMs?: number;
}>;

type Step = {
  position: number;
  name: string;
  /** Null for help. */
  operation: Operation | null;
  args: Args;
  ignored: string[];
  parsed?: unknown;
};

class Refusal extends Error {}

function refusal(text: string): CallToolResult {
  return { content: [{ type: 'text', text }], isError: true };
}

function isPlainObject(value: unknown): value is Args {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/** A value sent as JSON text where an object or a list was meant. */
function fromJsonText(value: unknown): unknown {
  if (typeof value !== 'string') return value;
  const text = value.trim();
  if (!text.startsWith('{') && !text.startsWith('[')) return value;
  try {
    return JSON.parse(text);
  } catch {
    return value;
  }
}

function sameValue(a: unknown, b: unknown): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

/**
 * The visual-session label for the connected client, from the name it gave at
 * initialize: claude-code is Claude, cursor-vscode is Cursor. Null when the
 * name matches no label the extension shows.
 */
export function clientLabelFromInfo(info: unknown): string | null {
  if (!isPlainObject(info) || typeof info.name !== 'string' || !info.name.trim()) return null;
  const exact = normalizeMcpVisualClientLabel(info.name);
  if (exact) return exact;
  const known = phoneClientLabel(info);
  if (known) return known;
  const words = info.name.toLowerCase().split(/[^a-z0-9]+/u).filter(Boolean);
  const runs = new Set<string>();
  for (let start = 0; start < words.length; start++) {
    for (let end = start + 1; end <= Math.min(words.length, start + 3); end++) {
      runs.add(words.slice(start, end).join(''));
    }
  }
  if (runs.has('visualstudiocode')) return 'VS Code';
  for (const label of getAllowedMcpVisualClientLabels()) {
    const key = label.toLowerCase().replace(/[^a-z0-9]+/gu, '');
    if (key && runs.has(key)) return label;
  }
  return null;
}

function snakeCase(name: string): string {
  return name.replace(/([a-z0-9])([A-Z])/gu, '$1_$2').toLowerCase();
}

function camelCase(name: string): string {
  return name.replace(/_([a-z0-9])/gu, (_match, letter: string) => letter.toUpperCase());
}

/** The operation a name means, when it means exactly one. */
export function resolveOperationName(raw: unknown, operations: ReadonlyMap<string, Operation>): string | null {
  if (typeof raw !== 'string') return null;
  const known = (name: string) => name === HELP_OPERATION || operations.has(name);
  const trimmed = raw.trim();
  if (known(trimmed)) return trimmed;
  const base = snakeCase(trimmed).replace(/[\s.-]+/gu, '_').replace(/^mcp__[a-z0-9_-]*?fsb[a-z0-9_-]*?__/u, '');
  const readings = new Set([base, base.replace(/^fsb_/u, '')].filter(known));
  return readings.size === 1 ? [...readings][0] : null;
}

function editDistance(a: string, b: string): number {
  const row = Array.from({ length: b.length + 1 }, (_value, index) => index);
  for (let i = 1; i <= a.length; i++) {
    let diagonal = row[0];
    row[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const above = row[j];
      row[j] = Math.min(row[j] + 1, row[j - 1] + 1, diagonal + (a[i - 1] === b[j - 1] ? 0 : 1));
      diagonal = above;
    }
  }
  return row[b.length];
}

export function closestOperations(raw: string, operations: ReadonlyMap<string, Operation>, limit = 3): string[] {
  const target = snakeCase(raw.trim()).replace(/[\s.-]+/gu, '_');
  return [...operations.keys(), HELP_OPERATION]
    .map((name) => ({
      name,
      score: editDistance(target, name) - (name.includes(target) || target.includes(name) ? 2 : 0),
    }))
    .filter(({ name, score }) => score <= Math.max(3, Math.floor(name.length / 2)))
    .sort((a, b) => a.score - b.score || a.name.localeCompare(b.name))
    .slice(0, limit)
    .map(({ name }) => name);
}

const CLASS_WORDS: Readonly<Record<EffectClass, string>> = {
  read: 'only reads',
  nav: 'changes what the browser shows',
  act: 'acts on the page',
  sensitive: 'is a sensitive operation',
};

/** Put one step's arguments in the operation's own names. */
function normalizeArguments(operation: Operation, raw: Args): { args: Args; ignored: string[] } {
  const own = new Set(operation.properties);
  const args: Args = {};
  const ignored: string[] = [];
  const from = new Map<string, string>();
  for (const [given, value] of Object.entries(raw)) {
    let key = given;
    if (!own.has(key)) {
      const readings = new Set([snakeCase(given), camelCase(given)].filter((name) => name !== given && own.has(name)));
      if (given === 'ref' && own.has('selector')) readings.add('selector');
      if (given === 'reason' && own.has('visual_reason')) readings.add('visual_reason');
      if (readings.size === 1) key = [...readings][0];
    }
    if (Object.hasOwn(args, key) && !sameValue(args[key], value)) {
      throw new Refusal(`${from.get(key)} and ${given} both give ${operation.name}'s ${key}, with different values.`);
    }
    if (!own.has(key) && !LABEL_ARGUMENTS.has(key)) ignored.push(given);
    from.set(key, given);
    args[key] = value;
  }
  // Flags sent as text: "true" and "false" have one reading.
  for (const key of Object.keys(args)) {
    const property = operation.schema.properties[key];
    if (property?.type === 'boolean' && (args[key] === 'true' || args[key] === 'false')) args[key] = args[key] === 'true';
  }
  return { args, ignored };
}

const REASON_TARGETS = ['url', 'query', 'selector', 'sourceSelector', 'key', 'direction', 'slug', 'trigger_id'] as const;

/** What the page shows while an operation runs, when the call gave no reason. */
export function defaultReason(name: string, args: Args): string {
  const title = annotationsOf(name).title;
  let target: string | null = null;
  for (const key of REASON_TARGETS) {
    const value = args[key];
    if (typeof value === 'string' && value.trim()) {
      target = value.trim();
      break;
    }
  }
  if (!target && name === 'click' && typeof args.text === 'string' && args.text.trim()) target = `"${args.text.trim()}"`;
  if (!target && typeof args.x === 'number' && typeof args.y === 'number') target = `at ${args.x}, ${args.y}`;
  if (!target && typeof args.tabId === 'number') target = `tab ${args.tabId}`;
  if (!target) return title;
  return `${title}: ${target.length > 60 ? `${target.slice(0, 59)}…` : target}`;
}

function mergeBeside(args: unknown, beside: Args, where: string): Args {
  const parsed = fromJsonText(args ?? {});
  if (!isPlainObject(parsed)) throw new Refusal(`args${where} must be an object of the operation's arguments.`);
  const merged: Args = { ...parsed };
  for (const [key, value] of Object.entries(beside)) {
    if (Object.hasOwn(merged, key) && !sameValue(merged[key], value)) {
      throw new Refusal(`${key} is given both in args and beside op${where}, with different values.`);
    }
    merged[key] = value;
  }
  return merged;
}

function stepLabel(step: Step, total: number): string {
  return total > 1 ? `Step ${step.position} (${step.name})` : step.name;
}

/**
 * Read a call into its steps, every name and class checked, and the
 * arguments in each operation's own shape. Throws a Refusal; nothing has run.
 */
function planCall(effect: EffectClass, input: Args, context: CompactContext): Step[] {
  const { op, args, steps: rawSteps, ...beside } = input;
  const steps = fromJsonText(rawSteps);
  let entries: Array<{ op: unknown; args: Args }>;
  let defaults: Args = {};
  if (op !== undefined && steps !== undefined) {
    throw new Refusal('Give op for one operation or steps for several, not both.');
  }
  if (op !== undefined) {
    entries = [{ op, args: mergeBeside(args, beside, '') }];
  } else if (steps !== undefined) {
    if (!Array.isArray(steps) || steps.length === 0) throw new Refusal('steps must be a list of {"op", "args"}.');
    if (steps.length > MAX_BATCH_STEPS) {
      throw new Refusal(`A batch runs at most ${MAX_BATCH_STEPS} steps; this one has ${steps.length}. Split it.`);
    }
    if (args !== undefined) throw new Refusal('With steps, put each step\'s arguments in its own args.');
    const stray = Object.keys(beside).filter((key) => !(CALL_DEFAULTS as readonly string[]).includes(key));
    if (stray.length > 0) {
      throw new Refusal(`Beside steps only ${CALL_DEFAULTS.join(', ')} are taken; put ${stray.join(', ')} in a step's args.`);
    }
    defaults = beside;
    entries = steps.map((raw, index) => {
      const where = ` in step ${index + 1}`;
      if (!isPlainObject(raw)) throw new Refusal(`Step ${index + 1} must be {"op", "args"}.`);
      const { op: stepOp, args: stepArgs, ...stepBeside } = raw;
      return { op: stepOp, args: mergeBeside(stepArgs, stepBeside, where) };
    });
  } else {
    throw new Refusal(`Give op, as in {"op":"read_page"}, or steps. Every operation: fsb_read {"op":"help"}.`);
  }

  const total = entries.length;
  const planned: Step[] = entries.map((entry, index) => {
    const position = index + 1;
    const name = resolveOperationName(entry.op, context.operations);
    if (!name) {
      const given = typeof entry.op === 'string' ? entry.op : JSON.stringify(entry.op);
      const near = typeof entry.op === 'string' ? closestOperations(entry.op, context.operations) : [];
      const where = total > 1 ? ` in step ${position}` : '';
      throw new Refusal(`Unknown operation ${given}${where}.`
        + (near.length ? ` Closest: ${near.map((candidate) => `${candidate} (${COMPACT_TOOL_NAMES[effectClassOf(candidate)]})`).join(', ')}.` : '')
        + ` Every operation: fsb_read {"op":"help"}.`);
    }
    const operation = name === HELP_OPERATION ? null : context.operations.get(name) ?? null;
    return { position, name, operation, args: entry.args, ignored: [] };
  });

  // The class of the riskiest step decides the tool.
  const rankOf = (step: Step) => classRank(step.operation?.effect ?? 'read');
  const riskiest = planned.reduce((worst, step) => (rankOf(step) > rankOf(worst) ? step : worst), planned[0]);
  const needed = riskiest.operation?.effect ?? 'read';
  if (!classCovers(effect, needed)) {
    const tool = COMPACT_TOOL_NAMES[needed];
    throw new Refusal(total > 1
      ? `This batch needs ${tool}: ${stepLabel(riskiest, total).toLowerCase()} ${CLASS_WORDS[needed]}. A batch runs in the tool of its riskiest step.`
      : `${riskiest.name} ${CLASS_WORDS[needed]}: call it with ${tool}.`);
  }
  if (total > 1) {
    const alone = planned.find((step) => step.operation?.effect === 'sensitive' && !BATCHABLE_SENSITIVE_OPERATIONS.has(step.name));
    if (alone) throw new Refusal(`${alone.name} runs alone: call it by itself, not in a batch.`);
  }

  const lastFinal = [...planned].reverse().find((step) => step.operation?.properties.includes('is_final'));
  const label = clientLabelFromInfo(context.clientInfo());
  for (const step of planned) {
    if (!step.operation) continue;
    const { args, ignored } = normalizeArguments(step.operation, step.args);
    const own = new Set(step.operation.properties);
    if (own.has('tab_id') && args.tab_id === undefined && defaults.tab_id !== undefined) args.tab_id = defaults.tab_id;
    if (own.has('visual_reason')) {
      const reason = defaults.reason ?? defaults.visual_reason;
      const given = typeof args.visual_reason === 'string' && args.visual_reason.trim() ? args.visual_reason : undefined;
      args.visual_reason = given ?? (typeof reason === 'string' && reason.trim() ? reason : defaultReason(step.name, args));
    }
    if (own.has('client') && (args.client === undefined || args.client === '')) {
      const client = defaults.client ?? label;
      if (client === undefined || client === null) {
        throw new Refusal(`${stepLabel(step, total)} needs client, your app's name, and this connection does not say it.`
          + ` Give client${total > 1 ? ' beside steps' : ''}: one of ${getAllowedMcpVisualClientLabels().join(', ')}.`);
      }
      args.client = client;
    }
    if (step === lastFinal && own.has('is_final') && args.is_final === undefined && defaults.is_final !== undefined) {
      args.is_final = defaults.is_final;
    }
    step.args = args;
    step.ignored = ignored;
  }
  return planned;
}

function issuesText(error: unknown): string {
  const issues = (error as { issues?: Array<{ path?: Array<string | number>; message?: string }> } | null)?.issues;
  if (Array.isArray(issues) && issues.length > 0) {
    return issues.map((issue) => `${issue.path?.length ? `${issue.path.join('.')}: ` : ''}${issue.message ?? 'invalid'}`).join('; ');
  }
  return getParseErrorMessage(error);
}

/** Validate with the operation's own input schema, as the SDK does for a direct call. */
async function validateStep(step: Step, total: number): Promise<void> {
  const operation = step.operation;
  if (!operation) return;
  const schema = operation.handle.inputSchema;
  if (!schema) {
    step.parsed = undefined;
    return;
  }
  const parsed = await safeParseAsync(normalizeObjectSchema(schema) ?? schema, step.args);
  if (parsed.success) {
    step.parsed = parsed.data;
    return;
  }
  throw new Refusal(`Invalid arguments for ${stepLabel(step, total).replace(/^Step/u, 'step')}: ${issuesText(parsed.error)}.\n`
    + `Arguments: ${fullSignature(operation)}\nIts description: ${helpCall(step.name)}`);
}

function helpResult(args: Args, operations: ReadonlyMap<string, Operation>): CallToolResult {
  const raw = fromJsonText(args.op ?? args.ops ?? args.name ?? args.names);
  if (raw === undefined || raw === null || raw === '') return { content: [{ type: 'text', text: helpIndex(operations) }] };
  const names = Array.isArray(raw) ? raw : [raw];
  const texts: string[] = [];
  for (const given of names.slice(0, 12)) {
    const name = resolveOperationName(given, operations);
    const operation = name ? operations.get(name) : undefined;
    if (operation) {
      texts.push(helpFor(operation));
    } else if (name === HELP_OPERATION) {
      texts.push('help: lists every operation, or with {"op": name} (or a list of names) gives one operation\'s description and arguments.');
    } else {
      const near = typeof given === 'string' ? closestOperations(given, operations) : [];
      texts.push(`Unknown operation ${JSON.stringify(given)}.${near.length ? ` Closest: ${near.join(', ')}.` : ''}`);
    }
  }
  return { content: [{ type: 'text', text: texts.join('\n\n---\n\n') }] };
}

async function invoke(step: Step, extra: unknown, operations: ReadonlyMap<string, Operation>): Promise<CallToolResult> {
  if (!step.operation) return helpResult(step.args, operations);
  const { handle } = step.operation;
  const handler = handle.handler as unknown as (...args: unknown[]) => unknown;
  try {
    const result = handle.inputSchema ? await handler(step.parsed, extra) : await handler(extra);
    return result as CallToolResult;
  } catch (error) {
    // What the SDK returns when a handler throws.
    return refusal(error instanceof Error ? error.message : String(error));
  }
}

function ignoredNote(step: Step): CallToolResult['content'] {
  if (step.ignored.length === 0) return [];
  return [{
    type: 'text',
    text: `Ignored: ${step.ignored.join(', ')}, not ${step.name} arguments. Its arguments: ${helpCall(step.name)}`,
  }];
}

function outcomeUnknown(result: CallToolResult): boolean {
  return result.content?.some((item) => item.type === 'text' && /"mayHaveExecuted":\s*true/u.test(item.text)) ?? false;
}

/** Run a compact call: one operation or a batch. */
export async function runCompactCall(
  effect: EffectClass,
  input: unknown,
  extra: unknown,
  context: CompactContext,
): Promise<CallToolResult> {
  let steps: Step[];
  try {
    steps = planCall(effect, isPlainObject(input) ? input : {}, context);
    for (const step of steps) await validateStep(step, steps.length);
  } catch (error) {
    if (error instanceof Refusal) return refusal(`${error.message}\nNothing ran.`);
    throw error;
  }

  // Checking the steps takes a moment, in which the client can cancel.
  const cancelled = (): boolean => (extra as { signal?: AbortSignal } | undefined)?.signal?.aborted === true;
  if (cancelled()) return refusal('The call was cancelled.\nNothing ran.');

  if (steps.length === 1) {
    const [step] = steps;
    const result = compactResult(await invoke(step, extra, context.operations), step.name);
    const note = ignoredNote(step);
    return note.length ? { ...result, content: [...(result.content ?? []), ...note] } : result;
  }

  const now = context.now ?? Date.now;
  const budget = context.timeBudgetMs ?? BATCH_TIME_BUDGET_MS;
  const started = now();
  const total = steps.length;
  const content: CallToolResult['content'] = [];
  let stopped: { step: Step; why: string } | null = null;
  let failed = false;
  let ran = 0;
  for (const step of steps) {
    if (ran > 0) {
      if (cancelled()) {
        stopped = { step, why: 'the call was cancelled' };
        break;
      }
      if (now() - started >= budget) {
        stopped = { step, why: `the batch used its ${Math.round(budget / 1000)} s` };
        break;
      }
    }
    const raw = await invoke(step, extra, context.operations);
    ran += 1;
    const result = compactResult(raw, step.name);
    const unknown = result.isError === true && outcomeUnknown(result);
    const status = result.isError === true ? (unknown ? ' outcome unknown' : ' failed') : '';
    const header = `${step.position}/${total} ${step.name}${status}`;
    const items = result.content ?? [];
    const [first, ...rest] = items;
    if (first?.type === 'text') content.push({ ...first, text: `${header}: ${first.text}` }, ...rest);
    else content.push({ type: 'text', text: header }, ...items);
    content.push(...ignoredNote(step));
    if (result.isError === true) {
      failed = true;
      const next = steps[step.position];
      if (next) stopped = { step: next, why: unknown ? `step ${step.position} may or may not have run` : `step ${step.position} failed` };
      break;
    }
  }
  if (stopped) {
    const notRun = steps.slice(stopped.step.position - 1).map((step) => `${step.position} ${step.name}`);
    content.push({ type: 'text', text: `Stopped: ${stopped.why}. Not run: ${notRun.join(', ')}.` });
  }
  return failed ? { content, isError: true } : { content };
}
