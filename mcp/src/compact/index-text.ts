/**
 * The text of the compact tool list, generated from the registered tools at
 * start-up (#223).
 *
 * Nothing here is written per tool by hand. Each compact tool's description is
 * an index: one signature line for each operation in use, a bare name for the
 * rest, and how to get any operation's full text. That text is the
 * operation's own description and schema, as the full tool list sends them,
 * returned word for word by the help operation. A tool added to the server
 * appears in the index by itself.
 */
import type { RegisteredTool } from '@modelcontextprotocol/sdk/server/mcp.js';
import { normalizeObjectSchema } from '@modelcontextprotocol/sdk/server/zod-compat.js';
import { toJsonSchemaCompat } from '@modelcontextprotocol/sdk/server/zod-json-schema-compat.js';
import { isPhoneAdvertised } from '../phone/tool-surface.js';
import {
  BATCHABLE_SENSITIVE_OPERATIONS,
  COMPACT_TOOL_NAMES,
  EFFECT_CLASSES,
  HELP_OPERATION,
  annotationsOf,
  classCovers,
  effectClassOf,
  type EffectClass,
} from './classes.js';
import { argumentsByUse, isInUse } from './usage.js';

type JsonSchemaProperty = Record<string, unknown> & {
  type?: string | string[];
  enum?: unknown[];
  description?: string;
};

export type OperationSchema = {
  type: 'object';
  properties: Record<string, JsonSchemaProperty>;
  required?: string[];
  [key: string]: unknown;
};

/** One of the server's tools, as the compact tools reach it. */
export type Operation = Readonly<{
  name: string;
  effect: EffectClass;
  handle: RegisteredTool;
  /** The JSON schema the full tool list sends for this tool. */
  schema: OperationSchema;
  /** Its arguments, in schema order. */
  properties: readonly string[];
  required: ReadonlySet<string>;
}>;

/** Arguments many page actions share. Each tool's description explains them once. */
export const SHARED_ARGUMENTS: ReadonlySet<string> = new Set(['tab_id', 'visual_reason', 'client', 'is_final']);
/** Arguments FSB fills in on a compact call when they are left out. */
export const FILLED_ARGUMENTS: ReadonlySet<string> = new Set(['visual_reason', 'client']);
/** At most this many optional arguments appear in an index line. */
export const INDEX_OPTIONAL_ARGUMENTS = 3;
/**
 * Optional arguments an index line does not offer: the FSB skill tells agents
 * to leave session_token out of complete_task. help still lists them.
 */
const UNADVERTISED_ARGUMENTS: ReadonlySet<string> = new Set(['session_token']);

const EMPTY_SCHEMA: OperationSchema = { type: 'object', properties: {} };

/** The JSON schema the SDK sends in tools/list for this handle. */
export function operationSchema(handle: RegisteredTool): OperationSchema {
  const object = normalizeObjectSchema(handle.inputSchema);
  if (!object) return EMPTY_SCHEMA;
  const schema = toJsonSchemaCompat(object, { strictUnions: true, pipeStrategy: 'input' }) as OperationSchema;
  return {
    ...schema,
    type: 'object',
    properties: (schema.properties ?? {}) as Record<string, JsonSchemaProperty>,
  };
}

export function buildOperations(handles: ReadonlyMap<string, RegisteredTool>): Map<string, Operation> {
  const operations = new Map<string, Operation>();
  for (const [name, handle] of handles) {
    if (name === HELP_OPERATION) continue;
    const schema = operationSchema(handle);
    operations.set(name, Object.freeze({
      name,
      effect: effectClassOf(name),
      handle,
      schema,
      properties: Object.keys(schema.properties),
      required: new Set(Array.isArray(schema.required) ? schema.required : []),
    }));
  }
  return operations;
}

function optionalOrder(operation: Operation): string[] {
  const optional = operation.properties.filter((name) => !operation.required.has(name) && !SHARED_ARGUMENTS.has(name));
  const used = argumentsByUse(operation.name).filter((name) => optional.includes(name));
  return [...used, ...optional.filter((name) => !used.includes(name))];
}

/**
 * The index line of an operation: required arguments, then up to three
 * optional ones by use. The shared arguments are left out.
 */
export function indexSignature(operation: Operation): string {
  const required = operation.properties.filter((name) => operation.required.has(name) && !SHARED_ARGUMENTS.has(name));
  const optional = optionalOrder(operation).filter((name) => !UNADVERTISED_ARGUMENTS.has(name))
    .slice(0, INDEX_OPTIONAL_ARGUMENTS).map((name) => `${name}?`);
  return `${operation.name}(${[...required, ...optional].join(', ')})`;
}

function typeOf(property: JsonSchemaProperty | undefined): string {
  if (!property) return 'any';
  if (Array.isArray(property.enum) && property.enum.length > 0 && property.enum.length <= 8) {
    return property.enum.map((value) => JSON.stringify(value)).join('|');
  }
  if (Array.isArray(property.type)) return property.type.join('|');
  if (typeof property.type === 'string') return property.type;
  if (Array.isArray(property.anyOf)) {
    return (property.anyOf as JsonSchemaProperty[]).map((part) => typeOf(part)).join('|');
  }
  return 'any';
}

/**
 * Every argument with its type, as an error shows it. visual_reason and client
 * are marked optional: a compact call fills them in.
 */
export function fullSignature(operation: Operation): string {
  const parts = operation.properties.map((name) => {
    const optional = !operation.required.has(name) || FILLED_ARGUMENTS.has(name);
    return `${name}${optional ? '?' : ''}: ${typeOf(operation.schema.properties[name])}`;
  });
  return `${operation.name}(${parts.join(', ')})`;
}

export function helpCall(name = '<name>'): string {
  return `fsb_read {"op":"help","args":{"op":"${name}"}}`;
}

const LEADS: Readonly<Record<EffectClass, string>> = {
  read: 'Reads pages and FSB\'s own state. Changes nothing.',
  nav: 'Tabs, navigation, scrolling, watching elements, task outcomes. Changes what the browser shows, not what a page holds. Also runs fsb_read operations.',
  act: 'Clicks, typing, keys, forms, drags, closing tabs: a page may submit, change or delete something. Also runs fsb_read and fsb_nav operations.',
  sensitive: 'Page scripts, saved logins and cards, local files, capabilities, autopilot, replay, settings, phone pairing. Each runs alone except execute_js. Also runs every other operation.',
};

const SHAPE = '{"op": name, "args": {...}} runs one; {"steps": [{"op", "args"}, ...]} runs up to 12 in order and stops at the first failure.';

const SHARED_PAGE = 'Shared: tab_id: which of your tabs, when you own several. reason: words shown on the page, written for you if left out. is_final: true on your last action.';

const SHARED: Readonly<Record<EffectClass, string>> = {
  read: 'tab_id: which of your tabs, when you own several.',
  nav: `${SHARED_PAGE} On a batch, give them once beside steps.`,
  act: `${SHARED_PAGE} On a batch, give them once beside steps.`,
  sensitive: SHARED_PAGE,
};

/** A compact tool's description: its index of operations. */
export function describeTool(effect: EffectClass, operations: ReadonlyMap<string, Operation>): string {
  const own = [...operations.values()].filter((operation) => operation.effect === effect);
  const lines = own.filter((operation) => isInUse(operation.name)).map(indexSignature);
  const bare = own.filter((operation) => !isInUse(operation.name)).map((operation) => operation.name);
  if (effect === 'read') lines.push(`${HELP_OPERATION}(op?)`);
  const parts = [LEADS[effect], SHAPE, lines.join('\n')];
  if (bare.length > 0) parts.push(`Also: ${bare.join(', ')}.`);
  parts.push(SHARED[effect]);
  parts.push(`All arguments: ${helpCall()}.`);
  return parts.join('\n');
}

/** Every operation in one line each, by tool. */
export function helpIndex(operations: ReadonlyMap<string, Operation>): string {
  const lines = ['Every operation, by the tool that runs it. A tool also runs the operations of the tools above it.'];
  for (const effect of EFFECT_CLASSES) {
    lines.push('', `${COMPACT_TOOL_NAMES[effect]}:`);
    for (const operation of operations.values()) {
      if (operation.effect !== effect) continue;
      const notes = [annotationsOf(operation.name).title];
      if (isPhoneAdvertised(operation.name)) notes.push('phone');
      if (effect === 'sensitive' && !BATCHABLE_SENSITIVE_OPERATIONS.has(operation.name)) notes.push('runs alone');
      lines.push(`  ${indexSignature(operation)}  ${notes.join('; ')}`);
    }
    if (effect === 'read') lines.push(`  ${HELP_OPERATION}(op?)  This list, or one operation's description and arguments`);
  }
  lines.push('', `One operation in full: ${helpCall()}. op may also be a list of names.`);
  return lines.join('\n');
}

/** One operation's own description and schema, word for word, and where it runs. */
export function helpFor(operation: Operation): string {
  const runsIn = EFFECT_CLASSES.filter((effect) => classCovers(effect, operation.effect))
    .map((effect) => COMPACT_TOOL_NAMES[effect]);
  const lines = [
    `${operation.name}: runs in ${runsIn.join(', ')}. On a phone: ${isPhoneAdvertised(operation.name) ? 'yes' : 'no'}.`
      + (operation.effect === 'sensitive' && !BATCHABLE_SENSITIVE_OPERATIONS.has(operation.name) ? ' Runs alone, never in a batch.' : ''),
  ];
  if (operation.properties.includes('visual_reason')) {
    lines.push('Here visual_reason may be given as reason, and is written for you if left out; client is filled in from your app\'s name.');
  }
  lines.push('', operation.handle.description ?? '', '', `Arguments: ${JSON.stringify(operation.schema)}`);
  return lines.join('\n');
}
