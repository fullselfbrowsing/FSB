import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import type { WebSocketBridge } from '../bridge.js';
import type { TaskQueue } from '../queue.js';
import { jsonSchemaToZod, type ToolDefinition } from '../tools/schema-bridge.js';
import type { MCPMessage, MCPMessageType } from '../types.js';
import { RECORDING_TOOLS } from './recording-tools.js';
import { OBSERVATION_TOOLS } from './observation-tools.js';
import { CAPABILITY_TOOLS } from './capability-tools.js';

export type PhoneTool = {
  name: string;
  type: MCPMessageType;
  description: string;
  readOnly: boolean;
  inputSchema: ToolDefinition['inputSchema'];
  timeoutMs?: number;
  validate?: (payload: Record<string, unknown>) => boolean;
};

const emptyInput = { type: 'object', properties: {}, required: [] } as const;
const entryId = { type: 'string', description: 'Opaque entry ID from the corresponding vault list.' };
const nodeRef = { type: 'string', description: 'Current Android snapshot field reference, such as e12.' };
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const ref = /^e[1-9][0-9]{0,8}$/;

/** A card's fields, other than its number, that use_payment_method may name on a phone. */
export const CARD_FIELD_KEYS = [
  'expiry', 'cvv', 'holder', 'billing_name', 'billing_line1', 'billing_line2',
  'billing_city', 'billing_state', 'billing_postal_code', 'billing_country',
] as const;
export type CardFieldKey = typeof CARD_FIELD_KEYS[number];
export const CARD_FIELDS_DESCRIPTION = 'Phone only, ignored for a browser. Other fields of the same card to fill, as a map from field to its ref in the phone\'s current snapshot: expiry (typed as MM/YY), cvv, holder, billing_name, billing_line1, billing_line2, billing_city, billing_state, billing_postal_code, billing_country.';
// Only type and description, the shape ToolPropertySchema holds. jsonSchemaToZod
// turns it into an optional z.any(), so the key is kept and validCardFields
// does every check.
const cardFields = { type: 'object', description: CARD_FIELDS_DESCRIPTION };

export const PHONE_TOOLS: readonly PhoneTool[] = [
  ...OBSERVATION_TOOLS,
  ...RECORDING_TOOLS,
  ...CAPABILITY_TOOLS,
  {
    name: 'list_credentials',
    type: 'mcp:list-credentials',
    description: 'List opaque IDs, titles, usernames and groups of the logins saved for the foreground Android app. Never a password.',
    readOnly: true,
    inputSchema: { ...emptyInput, required: [] },
  },
  {
    name: 'fill_credential',
    type: 'mcp:fill-credential',
    description: 'Fill the foreground app’s login on the phone. The secret never leaves the phone.',
    readOnly: false,
    inputSchema: {
      type: 'object',
      properties: { credential_id: entryId, ref: nodeRef, username_ref: nodeRef },
      required: ['credential_id', 'ref'],
    },
    timeoutMs: 42_000,
    validate: (payload) => validIdAndRefs(payload, 'credential_id', ['ref', 'username_ref']),
  },
  {
    name: 'list_payment_methods',
    type: 'mcp:list-payments',
    description: 'List opaque IDs, titles, brands, last four digits, holders and expiry of the cards saved for the foreground Android app. Never a card number or security code.',
    readOnly: true,
    inputSchema: { ...emptyInput, required: [] },
  },
  {
    name: 'use_payment_method',
    type: 'mcp:use-payment-method',
    description: 'Fill a saved card\'s number, and optionally its other fields, on the phone after the owner approves it there.',
    readOnly: false,
    inputSchema: {
      type: 'object',
      properties: { payment_method_id: entryId, ref: nodeRef, fields: cardFields },
      required: ['payment_method_id', 'ref'],
    },
    timeoutMs: 42_000,
    validate: (payload) => validIdAndRefs(payload, 'payment_method_id', ['ref']) && validCardFields(payload),
  },
];

function validIdAndRefs(payload: Record<string, unknown>, id: string, refs: string[]): boolean {
  if (typeof payload[id] !== 'string' || !uuid.test(payload[id])) return false;
  return refs.every((key) => {
    const value = payload[key];
    return value === undefined || (typeof value === 'string' && ref.test(value));
  });
}

/**
 * A card's fields map: absent, or a plain object of 1 to 10 known keys, each
 * naming a different ref, none of them the card number's ref.
 */
export function validCardFields(payload: Record<string, unknown>): boolean {
  const fields = payload.fields;
  if (fields === undefined) return true;
  if (fields === null || typeof fields !== 'object' || Array.isArray(fields)) return false;
  const entries = Object.entries(fields);
  if (entries.length === 0 || entries.length > CARD_FIELD_KEYS.length) return false;
  const seen = new Set<unknown>([payload.ref]);
  for (const [key, value] of entries) {
    if (!(CARD_FIELD_KEYS as readonly string[]).includes(key)) return false;
    if (typeof value !== 'string' || !ref.test(value) || seen.has(value)) return false;
    seen.add(value);
  }
  return true;
}

export function phoneToolRequest(
  tool: PhoneTool,
  args: Record<string, unknown>,
): Omit<MCPMessage, 'id'> | undefined {
  const input = z.object(jsonSchemaToZod(tool.inputSchema)).safeParse(args);
  if (!input.success) return undefined;
  const payload = input.data;
  if (tool.validate && !tool.validate(payload)) return undefined;
  return { type: tool.type, payload };
}

export function registerPhoneTools(server: McpServer, bridge: WebSocketBridge, queue: TaskQueue): void {
  for (const tool of PHONE_TOOLS) {
    server.tool(tool.name, tool.description, jsonSchemaToZod(tool.inputSchema), async (args) => {
      const request = phoneToolRequest(tool, args);
      const invoke = async (): Promise<Record<string, unknown>> => {
        if (!request) return { success: false, errorCode: 'invalid_arguments' };
        if (!bridge.isConnected) return { success: false, errorCode: 'device_disconnected' };
        try {
          return await bridge.sendAndWait(request, { timeout: tool.timeoutMs });
        } catch {
          return { success: false, errorCode: 'phone_request_interrupted' };
        }
      };
      const result = tool.readOnly ? await invoke() : await queue.enqueueMutation(invoke);
      return {
        content: [{ type: 'text', text: JSON.stringify(result) }],
        isError: result.success === false,
      };
    });
  }
}
