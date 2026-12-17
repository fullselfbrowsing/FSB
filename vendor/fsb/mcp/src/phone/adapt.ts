import { TOOL_REGISTRY } from '../tools/schema-bridge.js';
import { PHONE_TOOLS, phoneToolRequest, type PhoneTool } from './parity-tools.js';
import { buildGetDomPayload, normalizeRefSelector } from './ref-selector.js';
import { HIDDEN_PHONE_TOOLS, isPhoneAdvertised } from './tool-surface.js';

// What a message needs before it can go to a phone.
//
// The two routed senders in agent-bridge.ts call phoneHook once per tool call,
// straight after the call has been given its browser. For a phone it reshapes
// the message into what the phone app reads, or refuses it before anything is
// sent. The bridge then uses isPhoneBrowser and phoneWirePayload for every
// frame it writes to a phone.

type Payload = Record<string, unknown>;

/** A message as a tool handler built it, before the session's identity is added. */
export type PhoneHookInput<T extends string = string> = {
  type: T;
  payload: Payload;
  timeout?: number;
};

/** What the sender does next: send this instead, or hand the refusal back and send nothing. */
export type PhoneAdapted<T extends string = string> =
  | { send: true; type: T; payload: Payload; timeout?: number }
  | { send: false; refusal: Payload };

/** Whether a browser key names a phone. A phone's key begins with its kind. */
export function isPhoneBrowser(key: unknown): key is string {
  return typeof key === 'string' && key.startsWith('android-');
}

/**
 * The payload a phone is sent for one message type.
 *
 * The server's senders add fields of their own to a payload: which agent is
 * calling, which recording call this is, and others. The phone app's handlers
 * for the tools in PHONE_TOOLS read the arguments each tool declares, and the
 * vault ones refuse a payload that carries any other key. So for a message
 * type one of those tools is served by, only the declared arguments are kept.
 * A payload of any other type is returned as it came, and so is one that is
 * not an object.
 */
export function phoneWirePayload(
  type: unknown,
  payload: unknown,
  tools: readonly PhoneTool[] = PHONE_TOOLS,
): unknown {
  if (payload === null || typeof payload !== 'object' || Array.isArray(payload)) return payload;
  const served = tools.filter((tool) => tool.type === type);
  if (served.length === 0) return payload;
  const declared = (key: string): boolean => served.some((tool) =>
    Object.prototype.hasOwnProperty.call(tool.inputSchema.properties, key));
  return Object.fromEntries(Object.entries(payload).filter(([key]) => declared(key)));
}

/**
 * The client label FSB gives an MCP client from the clientInfo it sent at
 * agent:register: a port of canonicalLabelFromClientInfo in upstream's
 * extension/ws/mcp-tool-dispatcher.js. The name is matched in lower case, in
 * FSB's order, so 'claude-codex' is Claude. Any other name, or no string name,
 * gives null. The phone prices a call at the label's default model.
 */
export function phoneClientLabel(clientInfo: unknown): string | null {
  if (clientInfo === null || typeof clientInfo !== 'object') return null;
  const name = (clientInfo as { name?: unknown }).name;
  if (typeof name !== 'string') return null;
  const lower = name.toLowerCase();
  if (lower.includes('claude')) return 'Claude';
  if (lower.includes('codex')) return 'Codex';
  if (lower.includes('opencode')) return 'OpenCode';
  if (lower.includes('cursor')) return 'Cursor';
  if (lower.includes('antigravity')) return 'Antigravity';
  if (lower.includes('cline')) return 'Cline';
  return null;
}

/**
 * A frame for a phone with the hub's client label at the top level. Any
 * top-level `client` the caller put there is removed first, so the only label
 * a phone reads there is one the hub took from agent:register. With no label
 * the frame carries no `client` at all.
 *
 * `agentId` is the agent the hub found a place for against the phone (quick
 * task 261216-j18, review B-CR-01). It goes at the top level too, where the
 * phone reads it first: phoneWirePayload keeps only a phone-only tool's
 * declared arguments, so the payload's own `agentId` never reaches the phone
 * for those tools, and the phone's protected session could not otherwise tell
 * the session's agent from another one. A top-level `agentId` the caller put
 * there is removed the same way, so the only one a phone reads there is one
 * the hub checked. With no agent the frame carries none. Nothing else is
 * changed.
 */
export function stampPhoneClient<T extends Record<string, unknown>>(
  frame: T,
  client: string | null,
  agentId: string | null = null,
): T {
  const { client: _supplied, agentId: _claimed, ...rest } = frame as Record<string, unknown>;
  return {
    ...rest,
    ...(client === null ? {} : { client }),
    ...(agentId === null ? {} : { agentId }),
  } as T;
}

const NOT_ON_PHONE = 'TOOL_NOT_ON_PHONE';
const MAX_NAME_LENGTH = 64;

// Why each browser-only tool means nothing on a phone, and what to use there.
// The key type makes a tool added to HIDDEN_PHONE_TOOLS a compile error until
// it has a hint.
const HIDDEN_TOOL_HINTS: Readonly<Record<(typeof HIDDEN_PHONE_TOOLS)[number], string>> = {
  hover: 'A touch screen has no pointer to rest on a control. Use click, or click_and_hold for a long press.',
  execute_js: 'A phone app runs no page script. Use read_page or get_dom_snapshot to read the screen, '
    + 'the action tools such as click and type_text to act, or search_capabilities for intents and deep links.',
  upload_file: 'A phone has no file chooser this server can fill. Use search_capabilities to find a share or open action, '
    + 'or ask the user to choose the file on the phone.',
  drop_file: 'Nothing can be dropped onto a phone app from here. Use search_capabilities to find a share action, '
    + 'or drag_drop to move something that is already on the screen.',
  set_attribute: 'A phone app has no page attribute to set. Use type_text, check_box or select_option to change a control.',
  fill_sheet: 'A phone has no spreadsheet page to fill. Use click on a cell and then type_text, one cell at a time.',
  read_sheet: 'A phone has no spreadsheet page to read. Use read_page or get_page_snapshot to read what the screen shows.',
  search: 'A phone has no site search this tool can drive. Open the app with open_tab or navigate (an app:// address or an https link), '
    + 'then use type_text in the app\'s own search field, or search_capabilities to find a search action.',
  go_forward: 'A phone has no forward history. Use go_back, or open the app again with open_tab.',
  refresh: 'A phone screen is not reloaded. Read the screen again with read_page or get_page_snapshot.',
};

const GENERAL_HINT = 'Call list_browsers: the phone\'s entry carries a usage note that says which tools work on a phone. '
  + 'To use this tool in a browser, pass that browser\'s name to open_tab or list_tabs first.';

// Upstream's two replay tools. A phone's recording is only watched, on the
// phone, so neither has a phone meaning. They are not among the ten hidden
// tools above, a list the architecture fixes.
const WATCHED_ON_PHONE = 'A phone recording only shows what happened, and it is watched in the Sessions tab of the FSB app on the phone. '
  + 'Use list_sessions to find the session, then get_session_detail or get_logs to read what happened.';
const REPLAY_TOOL_HINTS: ReadonlyMap<string, string> = new Map([
  ['get_session_replay', `A phone keeps no replay manifest. ${WATCHED_ON_PHONE}`],
  ['replay_session', `A phone does not run a recorded session again. ${WATCHED_ON_PHONE}`],
]);

// mcp:execute-action carries the extension's verb, not the tool's name. This is
// the way back: each registry tool's verb, then the three verbs
// tools/read-only.ts writes out itself.
const TOOL_OF_VERB: ReadonlyMap<string, string> = (() => {
  const verbs = new Map<string, string>();
  for (const tool of TOOL_REGISTRY) {
    const verb = tool._contentVerb || tool._cdpVerb || tool.name;
    if (!verbs.has(verb)) verbs.set(verb, tool.name);
  }
  verbs.set('getText', 'get_text');
  verbs.set('getAttribute', 'get_attribute');
  verbs.set('readsheet', 'read_sheet');
  return verbs;
})();

// The tool behind each message type that is neither an action nor served by a
// PHONE_TOOLS entry.
const TOOL_OF_TYPE: ReadonlyMap<string, string> = new Map([
  ['mcp:read-page', 'read_page'],
  ['mcp:get-dom', 'get_dom_snapshot'],
  ['mcp:get-tabs', 'list_tabs'],
  ['mcp:get-page-snapshot', 'get_page_snapshot'],
  ['mcp:capture-screenshot', 'capture_screenshot'],
  ['mcp:start-automation', 'run_task'],
  ['mcp:stop-automation', 'stop_task'],
  ['mcp:get-status', 'get_task_status'],
  ['mcp:get-task-snapshot', 'get_task_status'],
  ['mcp:get-settings', 'settings'],
  ['mcp:set-setting', 'settings'],
  ['mcp:get-session-replay', 'get_session_replay'],
  ['mcp:replay-session', 'replay_session'],
]);

/** The tool a message was built for. A message nothing here knows is named by its type. */
function toolNameOf(type: string, payload: Payload): string {
  const named = (value: unknown): string | null =>
    (typeof value === 'string' && value.length > 0 ? value.slice(0, MAX_NAME_LENGTH) : null);
  if (type === 'mcp:execute-action') {
    const verb = named(payload.tool);
    return verb === null ? type : TOOL_OF_VERB.get(verb) ?? verb;
  }
  if (type === 'mcp:task-status') return named(payload.tool) ?? type;
  return TOOL_OF_TYPE.get(type) ?? type.slice(0, MAX_NAME_LENGTH);
}

function notOnPhone(tool: string): { send: false; refusal: Payload } {
  const hint = Object.prototype.hasOwnProperty.call(HIDDEN_TOOL_HINTS, tool)
    ? HIDDEN_TOOL_HINTS[tool as keyof typeof HIDDEN_TOOL_HINTS]
    : REPLAY_TOOL_HINTS.get(tool) ?? GENERAL_HINT;
  return {
    send: false,
    refusal: { success: false, errorCode: NOT_ON_PHONE, code: NOT_ON_PHONE, tool, hint },
  };
}

/** The value under `from` moves to `to`, unless `to` is already given. `from` never stays. */
function renamed(payload: Payload, from: string, to: string): Payload {
  const { [from]: value, ...rest } = payload;
  return value === undefined || rest[to] !== undefined ? rest : { ...rest, [to]: value };
}

/** These keys of a nested object, when it is one and has them. */
function picked(value: unknown, keys: readonly string[]): Payload {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return {};
  const source = value as Payload;
  return Object.fromEntries(keys.filter((key) => source[key] !== undefined).map((key) => [key, source[key]]));
}

function withoutUndefined(payload: Payload): Payload {
  return Object.fromEntries(Object.entries(payload).filter(([, value]) => value !== undefined));
}

// Where upstream's tool handler names an argument differently from the phone's
// tool of the same name. Keyed by message type, so no tool is named here. An
// argument the phone's tool does not declare needs no entry: the tool's own
// schema drops it (tab ids, a browser's vault protocol, a site's url).
const UPSTREAM_ARGUMENTS: ReadonlyMap<string, (payload: Payload) => Payload> = new Map([
  ['mcp:fill-credential', (payload: Payload) => renamed(payload, 'credentialId', 'credential_id')],
  ['mcp:use-payment-method', (payload: Payload) => renamed(payload, 'paymentMethodId', 'payment_method_id')],
  // Upstream nests the filters and the limit. The phone takes them beside the query.
  ['mcp:search-memory', ({ filters, options, ...rest }: Payload) => ({
    ...picked(filters, ['domain', 'type']),
    ...picked(options, ['topN']),
    ...rest,
  })],
  // The phone arms detached watches only, and takes the attribute under one name.
  ['mcp:trigger', (payload: Payload) => ({ ...renamed(payload, 'attrName', 'attribute'), detached: true })],
]);

/** What the caller is told when its arguments do not fit the phone's tool. Nothing is sent. */
function invalidArguments(tool: PhoneTool): Payload {
  const required = tool.inputSchema.required ?? [];
  const needs = required.length > 0 ? ` It needs ${required.join(', ')}.` : '';
  return {
    success: false,
    errorCode: 'invalid_arguments',
    tool: tool.name,
    error: `invalid_arguments: these arguments do not fit ${tool.name} on a phone.${needs}`,
  };
}

/**
 * Reshape one tool call for a phone, or refuse it.
 *
 * A message type that an entry of `tools` serves is built by that entry: the
 * arguments are converted from upstream's names, checked against the entry's
 * schema, and sent with the entry's timeout. Arguments that do not fit are
 * refused as invalid_arguments.
 *
 * Any other message is named by its tool. A tool the phone does not offer is
 * refused with TOOL_NOT_ON_PHONE and a hint. One it does offer is sent as
 * upstream built it, except that an action's `eN` selector becomes a ref and a
 * DOM read gets the phone's element cap.
 */
export function adaptForPhone<T extends string>(
  input: PhoneHookInput<T>,
  tools: readonly PhoneTool[] = PHONE_TOOLS,
): PhoneAdapted<T> {
  const { type, payload, timeout } = input;
  // list_browsers asks every browser this. It names no tool and carries no arguments.
  if (type === 'mcp:get-diagnostics') return { send: true, type, payload, timeout };

  const entry = tools.find((tool) => tool.type === type);
  if (entry) {
    const convert = UPSTREAM_ARGUMENTS.get(type);
    const request = phoneToolRequest(entry, withoutUndefined(convert ? convert(payload) : payload));
    if (!request) return { send: false, refusal: invalidArguments(entry) };
    // The entry was found by this type, so the request's type is the caller's.
    return { send: true, type, payload: withoutUndefined(request.payload), timeout: entry.timeoutMs ?? timeout };
  }

  const tool = toolNameOf(type, payload);
  if (!isPhoneAdvertised(tool)) return notOnPhone(tool);

  if (type === 'mcp:execute-action') {
    const params = payload.params;
    return params !== null && typeof params === 'object' && !Array.isArray(params)
      ? { send: true, type, payload: { ...payload, params: normalizeRefSelector(params as Payload) }, timeout }
      : { send: true, type, payload, timeout };
  }
  if (type === 'mcp:get-dom') return { send: true, type, payload: buildGetDomPayload(payload), timeout };
  return { send: true, type, payload, timeout };
}

/**
 * Whether a frame of this type may be written to a phone at all: null when it
 * may, and otherwise the refusal its sender is answered with.
 *
 * adaptForPhone decides this for a call that comes through the two routed
 * senders. Not every frame does: a relay built from another version applies
 * no adapter of its own, and some senders in this process call the bridge
 * directly. So the bridge asks here for every frame it is about to write to
 * a phone, whoever built it (_preparePhoneSend), and the answer is the one
 * adaptForPhone gives: the question list_browsers asks, a type a `tools`
 * entry serves, and a type whose tool the phone offers. Anything else is
 * TOOL_NOT_ON_PHONE and nothing is written.
 */
export function phoneFrameRefusal(
  type: unknown,
  payload: unknown,
  tools: readonly PhoneTool[] = PHONE_TOOLS,
): Payload | null {
  if (typeof type !== 'string' || type.length === 0) return notOnPhone('unknown').refusal;
  if (type === 'mcp:get-diagnostics' || tools.some((tool) => tool.type === type)) return null;
  const body = payload !== null && typeof payload === 'object' && !Array.isArray(payload)
    ? payload as Payload
    : {};
  const tool = toolNameOf(type, body);
  return isPhoneAdvertised(tool) ? null : notOnPhone(tool).refusal;
}

// The arguments tools/vault.ts takes for a phone only, and the messages that
// can carry them.
const PHONE_ONLY_VAULT_KEYS = ['ref', 'username_ref', 'fields'] as const;
const VAULT_FILL_TYPES: ReadonlySet<string> = new Set(['mcp:fill-credential', 'mcp:use-payment-method']);

/**
 * The one call the routed senders make, with the browser the call was routed
 * to. Only that key decides what happens: nothing in the payload can steer it.
 *
 * For a phone the answer is adaptForPhone's. For anything else it is null,
 * which leaves the message exactly as upstream built it, with one exception: a
 * vault fill that carries a phone-only argument is returned without it, so a
 * browser receives the keys upstream sends and no others.
 */
export function phoneHook<T extends string>(
  browser: unknown,
  input: PhoneHookInput<T>,
): PhoneAdapted<T> | null {
  if (isPhoneBrowser(browser)) return adaptForPhone(input);
  if (!VAULT_FILL_TYPES.has(input.type)) return null;
  const carried = PHONE_ONLY_VAULT_KEYS.filter((key) => Object.prototype.hasOwnProperty.call(input.payload, key));
  if (carried.length === 0) return null;
  const payload = Object.fromEntries(
    Object.entries(input.payload).filter(([key]) => !(PHONE_ONLY_VAULT_KEYS as readonly string[]).includes(key)),
  );
  return { send: true, type: input.type, payload, timeout: input.timeout };
}
