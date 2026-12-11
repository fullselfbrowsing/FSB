import { PHONE_TOOLS, type PhoneTool } from './parity-tools.js';

// What a message needs before it can go to a phone. The bridge uses the two
// functions here for every frame it sends one.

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
