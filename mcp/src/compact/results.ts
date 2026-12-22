/**
 * Smaller results for the compact tools (#223).
 *
 * A result whose text is a JSON object is sent again without what it repeats
 * or what only the server reads:
 *
 *   - `tool`, when it is the operation that was called;
 *   - `ownershipToken`, which the server keeps for the tab before the result
 *     is mapped (agent-bridge.ts) and the model never sends back;
 *   - in `change_report`, every field still at its empty value, and the url
 *     when it did not change, so a report that says nothing is {}.
 *
 * The defaults are stated once in the compact instructions (server.ts), and
 * decoding a report with them gives back the report that was sent, field for
 * field. A browser and a phone report different sets of fields, so a decoded
 * report may also hold a field the sender left out, at its empty value; it
 * gains nothing else. Each report is checked before it is replaced, and kept
 * as it was if it would not decode that way. Text that is not a JSON object,
 * and images, pass through as they are.
 */
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';

type JsonObject = Record<string, unknown>;

/**
 * The value each change_report field has when it says nothing: the browser's
 * fields (extension/utils/action-verification.js), then the phone's own.
 */
export const CHANGE_REPORT_DEFAULTS: Readonly<JsonObject> = Object.freeze({
  title_changed: false,
  dialogs_opened: [],
  nodes_added: [],
  nodes_removed: [],
  attrs_changed: [],
  inputs_changed: {},
  focus_shift: null,
  mutation_count: 0,
  settle_ms: 0,
  truncated: false,
  cross_origin: false,
  keyboard_changed: false,
  scroll: null,
});

function isPlainObject(value: unknown): value is JsonObject {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/** Equal as JSON, whatever the order of an object's keys. */
export function sameJson(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
    return a.every((value, index) => sameJson(value, b[index]));
  }
  if (!isPlainObject(a) || !isPlainObject(b)) return false;
  const keys = Object.keys(a);
  if (keys.length !== Object.keys(b).length) return false;
  return keys.every((key) => Object.hasOwn(b, key) && sameJson(a[key], b[key]));
}

type UrlChange = { before: unknown; after: unknown; changed: boolean };

function urlChange(value: unknown): UrlChange | null {
  if (!isPlainObject(value)) return null;
  const keys = Object.keys(value).sort().join(',');
  if (keys !== 'after,before,changed') return null;
  if (value.changed !== (value.before !== value.after)) return null;
  return value as UrlChange;
}

/** A change report with only what changed. Unchanged when that would lose anything. */
export function compactChangeReport(report: unknown): unknown {
  if (!isPlainObject(report)) return report;
  const compact: JsonObject = {};
  for (const [key, value] of Object.entries(report)) {
    if (key === 'url') {
      const url = urlChange(value);
      if (!url) compact.url = value;
      else if (url.changed) compact.url = { before: url.before, after: url.after };
      continue;
    }
    if (Object.hasOwn(CHANGE_REPORT_DEFAULTS, key) && sameJson(value, CHANGE_REPORT_DEFAULTS[key])) continue;
    compact[key] = value;
  }
  const pageUrl = urlChange(report.url)?.before;
  return restoresReport(expandChangeReport(compact, pageUrl), report) ? compact : report;
}

/**
 * Whether a decoded report gives back every field of the original, and adds
 * none but fields at their empty values.
 */
export function restoresReport(decoded: unknown, original: unknown): boolean {
  if (!isPlainObject(decoded) || !isPlainObject(original)) return sameJson(decoded, original);
  for (const [key, value] of Object.entries(original)) {
    if (!Object.hasOwn(decoded, key) || !sameJson(decoded[key], value)) return false;
  }
  for (const [key, value] of Object.entries(decoded)) {
    if (Object.hasOwn(original, key)) continue;
    if (!Object.hasOwn(CHANGE_REPORT_DEFAULTS, key) || !sameJson(value, CHANGE_REPORT_DEFAULTS[key])) return false;
  }
  return true;
}

/**
 * A compact change report with its defaults put back. `pageUrl` is the page's
 * address, which a report leaves out when the action did not change it.
 */
export function expandChangeReport(compact: unknown, pageUrl: unknown = null): unknown {
  if (!isPlainObject(compact)) return compact;
  const report: JsonObject = {};
  const url = compact.url;
  if (url === undefined) {
    report.url = { before: pageUrl, after: pageUrl, changed: false };
  } else if (isPlainObject(url) && Object.keys(url).sort().join(',') === 'after,before') {
    report.url = { before: url.before, after: url.after, changed: url.before !== url.after };
  } else {
    report.url = url;
  }
  for (const [key, value] of Object.entries(CHANGE_REPORT_DEFAULTS)) {
    report[key] = Object.hasOwn(compact, key) ? compact[key] : structuredClone(value);
  }
  for (const [key, value] of Object.entries(compact)) {
    if (!Object.hasOwn(report, key)) report[key] = value;
  }
  return report;
}

/** A result object without what it repeats or what only the server reads. */
export function compactResultObject(result: JsonObject, operation: string): JsonObject {
  const compact: JsonObject = {};
  for (const [key, value] of Object.entries(result)) {
    if (key === 'ownershipToken') continue;
    if (key === 'tool' && value === operation) continue;
    compact[key] = key === 'change_report' ? compactChangeReport(value) : value;
  }
  return compact;
}

/**
 * A compact result decoded with the stated defaults. `ownershipToken` is not
 * put back: it was never for the model.
 */
export function expandResultObject(
  compact: JsonObject,
  context: { tool?: string; pageUrl?: unknown } = {},
): JsonObject {
  const result: JsonObject = {};
  if (context.tool !== undefined && !Object.hasOwn(compact, 'tool')) result.tool = context.tool;
  for (const [key, value] of Object.entries(compact)) {
    result[key] = key === 'change_report' ? expandChangeReport(value, context.pageUrl ?? null) : value;
  }
  return result;
}

/** One text item, re-encoded when it is a JSON object or array. */
export function compactResultText(text: string, operation: string): string {
  const trimmed = text.trimStart();
  if (!trimmed.startsWith('{') && !trimmed.startsWith('[')) return text;
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return text;
  }
  if (isPlainObject(parsed)) return JSON.stringify(compactResultObject(parsed, operation));
  if (Array.isArray(parsed)) return JSON.stringify(parsed);
  return text;
}

export function compactResult(result: CallToolResult, operation: string): CallToolResult {
  if (!result || !Array.isArray(result.content)) return result;
  return {
    ...result,
    content: result.content.map((item) => (item.type === 'text' && typeof item.text === 'string'
      ? { ...item, text: compactResultText(item.text, operation) }
      : item)),
  };
}
