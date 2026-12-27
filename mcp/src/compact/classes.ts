/**
 * The four compact tools and which operations each may run (#223).
 *
 * Every operation has one effect class, ordered read < nav < act < sensitive.
 * A compact tool runs the operations of its own class and of the classes
 * below it, so a batch needs one tool, the one for its riskiest step, and a
 * tool can never do more than its hints say: its hints are taken over every
 * operation it reaches.
 *
 * The classes come from TOOL_ANNOTATIONS (mcp/src/tools/annotations.ts), the
 * hand-written hints of the full tool list, plus the short list of sensitive
 * operations below. An operation with no entry there is sensitive, so a new
 * tool is never reachable through weaker hints until it has an entry.
 */
import {
  TOOL_ANNOTATIONS,
  defaultToolAnnotations,
  type ToolAnnotationEntry,
} from '../tools/annotations.js';

export const EFFECT_CLASSES = ['read', 'nav', 'act', 'sensitive'] as const;
export type EffectClass = typeof EFFECT_CLASSES[number];

export const COMPACT_TOOL_NAMES: Readonly<Record<EffectClass, string>> = Object.freeze({
  read: 'fsb_read',
  nav: 'fsb_nav',
  act: 'fsb_act',
  sensitive: 'fsb_sensitive',
});

export const COMPACT_TOOL_TITLES: Readonly<Record<EffectClass, string>> = Object.freeze({
  read: 'FSB: Read',
  nav: 'FSB: Navigate',
  act: 'FSB: Act on Page',
  sensitive: 'FSB: Sensitive',
});

/**
 * Operations whose effect reaches past the page in front of the agent: code
 * that runs in the page, saved logins and cards, files from this computer,
 * the autopilot, FSB's settings and phone pairing.
 */
export const SENSITIVE_OPERATIONS: ReadonlySet<string> = new Set([
  'execute_js',
  'fill_credential',
  'use_payment_method',
  'upload_file',
  'invoke_capability',
  'run_task',
  'replay_session',
  'settings',
  'pair_phone',
]);

/**
 * The one sensitive operation that may share a batch. Each of the other eight
 * runs alone, so its approval is for it and nothing else.
 */
export const BATCHABLE_SENSITIVE_OPERATIONS: ReadonlySet<string> = new Set(['execute_js']);

/** The operation that answers with an operation's own description and schema. */
export const HELP_OPERATION = 'help';

export function effectClassOf(name: string): EffectClass {
  if (name === HELP_OPERATION) return 'read';
  if (SENSITIVE_OPERATIONS.has(name)) return 'sensitive';
  if (!Object.hasOwn(TOOL_ANNOTATIONS, name)) return 'sensitive';
  const entry = TOOL_ANNOTATIONS[name];
  if (entry.readOnlyHint) return 'read';
  if (entry.destructiveHint) return 'act';
  return 'nav';
}

export function classRank(effect: EffectClass): number {
  return EFFECT_CLASSES.indexOf(effect);
}

/** Whether a tool of class `tool` may run an operation of class `operation`. */
export function classCovers(tool: EffectClass, operation: EffectClass): boolean {
  return classRank(operation) <= classRank(tool);
}

/** The compact tool for an operation: the lowest one that may run it. */
export function compactToolFor(name: string): string {
  return COMPACT_TOOL_NAMES[effectClassOf(name)];
}

export function annotationsOf(name: string): ToolAnnotationEntry {
  if (name === HELP_OPERATION) {
    return { title: 'Operation Help', readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false };
  }
  return Object.hasOwn(TOOL_ANNOTATIONS, name) ? TOOL_ANNOTATIONS[name] : defaultToolAnnotations(name);
}

/**
 * A compact tool's hints, taken over every operation it reaches: read-only and
 * idempotent only if all of them are, destructive and open-world if any is.
 */
export function compactToolHints(
  effect: EffectClass,
  operations: Iterable<string>,
): Omit<ToolAnnotationEntry, 'title'> {
  let readOnlyHint = true;
  let destructiveHint = false;
  let idempotentHint = true;
  let openWorldHint = false;
  for (const name of operations) {
    if (!classCovers(effect, effectClassOf(name))) continue;
    const entry = annotationsOf(name);
    readOnlyHint &&= entry.readOnlyHint;
    destructiveHint ||= entry.destructiveHint;
    idempotentHint &&= entry.idempotentHint;
    openWorldHint ||= entry.openWorldHint;
  }
  return { readOnlyHint, destructiveHint, idempotentHint, openWorldHint };
}
