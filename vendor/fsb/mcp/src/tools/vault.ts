import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import type { WebSocketBridge } from '../bridge.js';
import type { TaskQueue } from '../queue.js';
import { AgentScope } from '../agent-scope.js';
import { sendAgentScopedBridgeMessage, sendBrowserMessage } from '../agent-bridge.js';
import { mapFSBError, NEVER_IN_CHAT } from '../errors.js';
import { CARD_FIELD_KEYS, CARD_FIELDS_DESCRIPTION, type CardFieldKey } from '../phone/parity-tools.js';

// The vault is in the extension, so a list answers at once.
const LIST_TIMEOUT_MS = 15_000;
// A fill may ask the user on the page twice, up to 2 minutes each: the
// vault PIN, then a typed login (or a typed login, then a new PIN to save
// it).
const FILL_TIMEOUT_MS = 260_000;
// A card fill asks the user on the page: for the vault PIN first when the
// vault is locked, then to approve the card (or choose one), up to 2
// minutes each.
const PAYMENT_TIMEOUT_MS = 260_000;
// Sent with fill_credential and use_payment_method: this server waits long
// enough for FSB to ask the user on the page, and may leave the card to the
// user. An extension that does not see it answers at once, asks nothing on
// the page, and needs the card's id.
const VAULT_PROTOCOL = 2;
const MAX_CANDIDATES = 20;
// A paired phone fills one field, named by its ref in the phone's snapshot.
// A browser finds its own fields and never receives a ref (phone/adapt.ts).
const phoneRef = () => z.string().regex(/^e[1-9][0-9]{0,8}$/).optional();

/**
 * A paired phone also fills a card's other fields, each named by its ref.
 * Claude Code's MCP stdio transport JSON-stringifies object-valued tool args
 * (see tools/triggers.ts), so a string that starts with `{` is parsed first.
 * One that does not parse stays a string, and the object schema refuses it as
 * an invalid argument. The phone's own tool checks the map again
 * (phone/parity-tools.ts, validCardFields), and a browser never receives it
 * (phone/adapt.ts).
 */
export const phoneCardFields = z.preprocess(
  (value) => {
    if (typeof value !== 'string' || !value.trim().startsWith('{')) return value;
    try {
      return JSON.parse(value) as unknown;
    } catch {
      return value;
    }
  },
  z.object(Object.fromEntries(CARD_FIELD_KEYS.map((key) => [key, phoneRef()])) as Record<CardFieldKey, ReturnType<typeof phoneRef>>)
    .strict()
    .optional(),
);

/**
 * Several saved logins match the tab's site. mapFSBError renders only the
 * error text, which would drop the candidates, so the choice is answered
 * here. Each candidate is rebuilt from id, title, username and group only,
 * so no other field can reach the tool result. Returns null for any other
 * result.
 */
export function multipleCredentialsResult(
  result: Record<string, unknown> | null | undefined,
): { content: Array<{ type: 'text'; text: string }>; isError: true } | null {
  if (!result || result.success === true || result.errorCode !== 'multiple_credentials') return null;
  const text = (value: unknown): string => (typeof value === 'string' ? value : '');
  const candidates = (Array.isArray(result.candidates) ? result.candidates : [])
    .map((entry) => {
      const record = entry && typeof entry === 'object' ? entry as Record<string, unknown> : {};
      const candidate: { id: string; title: string; username: string; group?: string } = {
        id: text(record.id),
        title: text(record.title),
        username: text(record.username),
      };
      // The vault group that holds it: two copies of a login in different
      // groups otherwise look the same.
      if (text(record.group)) candidate.group = text(record.group);
      return candidate;
    })
    .filter((candidate) => candidate.id)
    .slice(0, MAX_CANDIDATES);
  const lines = [
    'Detected: Several saved logins match this site',
    `Why: ${text(result.error) || 'More than one saved login matches the tab\'s site.'}`,
    candidates.length > 0
      ? `Next action: Call fill_credential again with credential_id set to the id of the login to use. ${NEVER_IN_CHAT}`
      : `Next action: Call list_credentials, then call fill_credential again with credential_id set to the id of the login to use. ${NEVER_IN_CHAT}`,
  ];
  return {
    isError: true,
    content: [{
      type: 'text',
      text: `${lines.join('\n')}\n\n${JSON.stringify({ errorCode: 'multiple_credentials', candidates }, null, 2)}`,
    }],
  };
}

/**
 * Register the credential tools: list_credentials, fill_credential,
 * list_payment_methods, use_payment_method.
 *
 * Logins and cards live in the FSB vault built into the extension: a
 * KeePass (KDBX 4) database on the user's device, locked with a PIN that
 * FSB asks for once per browser session; KeePassXC files import and
 * export. This server stores nothing. The extension resolves and fills
 * every value itself; tool results carry only ids, titles, hosts,
 * usernames, groups, and card brand, last 4, cardholder name and expiry --
 * never passwords, one-time codes, PINs, card numbers or CVVs.
 *
 * SECURITY: registered directly (not via TOOL_REGISTRY) to keep an explicit
 * security boundary around everything that ends in a secret being typed.
 */
export function registerVaultTools(
  server: McpServer,
  bridge: WebSocketBridge,
  queue: TaskQueue,
  agentScope: AgentScope,
): void {
  // Phase 246 D-13: fill_credential and use_payment_method are agent-scoped
  // (agentId + optional tab_id reach the extension-side resolver, the dispatch
  // gate enforces ownership). The list tools stay tab-agnostic.
  server.tool(
    'list_credentials',
    'List the logins saved in the user\'s FSB vault, the password vault built into the FSB extension (KeePassXC-compatible). Returns id, title, saved website domains, username, group and whether a one-time code is saved for each login -- passwords and one-time codes are never included. An empty list means nothing is saved yet; fill_credential still works and lets the user sign in on the page. If the vault is locked, the call fails with vault_locked: call fill_credential instead, which asks the user for their vault PIN on the page. Use fill_credential to sign in.',
    {},
    async () => {
      if (!bridge.isConnected) {
        return mapFSBError({ success: false, error: 'extension_not_connected' });
      }
      const result = await sendBrowserMessage(
        bridge,
        agentScope,
        { type: 'mcp:list-credentials', payload: {} },
        { timeout: LIST_TIMEOUT_MS },
      );
      return mapFSBError(result, { vaultTool: 'list_credentials' });
    },
  );

  server.tool(
    'fill_credential',
    'Sign in on the agent\'s tab with a login from the user\'s FSB vault, the password vault built into the FSB extension (KeePassXC-compatible). FSB first reads the page to see which sign-in fields it shows, then fills them: username or email, password, a one-time (TOTP) code when the saved login has one, and any other field a sign-in may ask for that the login holds -- a site PIN, a customer, account or company number, a memorable word, a security-question answer, a date of birth or a postcode. On a two-step sign-in it fills what the current page shows and the result says step: "identifier"; submit, then call it again on the next page, and again on a two-factor code page. The login is chosen from the tab\'s real URL, never from a parameter, and FSB types the values into the page; they never appear in this tool\'s result. If the vault is locked, FSB first asks the user for their vault PIN on the page. If nothing is saved for the site, or the saved login lacks a field the page asks for, FSB asks the user on the page for exactly those fields, and to save them to their FSB vault (choosing a PIN the first time); each step waits up to 2 minutes, and the result says by: "you" and saved: true or false. If they decline, the call fails with credential_not_provided. A page with no sign-in fields fails at once with reason no_login_fields. A step only the user can take (characters picked from a password, an on-screen keypad, a CAPTCHA, a QR code, an app approval, a card reader, a passkey) fails with reason needs_person and a needsPerson list: let the user do that step. unfilled in a result lists fields left empty, such as a code sent by SMS. Never ask for a password, PIN or code in chat, nor for a memorable word or security answer. If several logins match, the call fails with the candidates; pass credential_id (from list_credentials or that error) to pick one. Does not press submit. Multi-agent: agent-scoped tabs; cross-agent reject with TAB_NOT_OWNED. Pass tab_id only when this agent owns multiple tabs; auto-resolves otherwise.',
    {
      credential_id: z.string().max(140).optional().describe('Optional. A login id from list_credentials. It must still be saved for the tab\'s site, otherwise the fill is refused.'),
      domain: z.string().optional().describe('Ignored. The site is always derived from the resolved tab URL. Kept for backward compatibility.'),
      tab_id: z.coerce.number().int().positive().finite().optional().describe('Optional. Tab id this action targets. Omit when the calling agent owns exactly one tab; pass to disambiguate when the agent owns multiple.'),
      ref: phoneRef().describe('The ref of the password field in the phone\'s current snapshot, such as e12. Phone only, ignored for a browser.'),
      username_ref: phoneRef().describe('The ref of the username field in the same snapshot, when the screen has one. Phone only, ignored for a browser.'),
    },
    async ({ credential_id, domain, tab_id, ...phoneOnly }) => {
      if (!bridge.isConnected) {
        return mapFSBError({ success: false, error: 'extension_not_connected' });
      }
      return queue.enqueue('fill_credential', async () => {
        const targetTabId = typeof tab_id === 'number' ? tab_id : null;
        const payload: Record<string, unknown> = { domain, vaultProtocol: VAULT_PROTOCOL, ...phoneOnly };
        if (credential_id !== undefined) payload.credentialId = credential_id;
        if (tab_id !== undefined) payload.tab_id = tab_id;
        const result = await sendAgentScopedBridgeMessage(
          bridge,
          agentScope,
          'mcp:fill-credential',
          payload,
          { timeout: FILL_TIMEOUT_MS, targetTabId },
        );
        return multipleCredentialsResult(result) ?? mapFSBError(result);
      });
    },
  );

  server.tool(
    'list_payment_methods',
    'List the payment cards saved in the user\'s FSB vault, the password vault built into the FSB extension. Returns id, title, card brand, last 4 digits, cardholder name, and expiry month/year -- full card numbers and security codes are never included. Fails with payments_disabled when the user has turned saved cards off, and with vault_locked when the vault is locked: then call use_payment_method without payment_method_id instead (FSB asks the user for their vault PIN on the page and lets them choose the card). Use use_payment_method to fill a checkout form.',
    {},
    async () => {
      if (!bridge.isConnected) {
        return mapFSBError({ success: false, error: 'extension_not_connected' });
      }
      const result = await sendBrowserMessage(
        bridge,
        agentScope,
        { type: 'mcp:list-payments', payload: {} },
        { timeout: LIST_TIMEOUT_MS },
      );
      return mapFSBError(result, { vaultTool: 'list_payment_methods' });
    },
  );

  // Fill domain comes from chrome.tabs.get inside the extension, not from this
  // request. FSB asks the user to approve every card fill itself, on the
  // page, and fills only https pages and only while the tab stays on that
  // site.
  server.tool(
    'use_payment_method',
    'Fill the checkout form on the agent\'s tab with a card from the user\'s FSB vault, the password vault built into the FSB extension. FSB asks the user to approve the fill on the page itself, showing the merchant and the card (title, brand, last 4, expiry), and asks for their vault PIN in the same prompt if the vault is locked; each step waits up to 2 minutes, and the call fails with payment_not_approved if they decline or do not answer. Omit payment_method_id to let the user choose the card in that prompt. FSB\'s prompt is the approval, so you do not need to ask for one in chat, but tell the user in this conversation which merchant you are filling a card for (and which card, if you picked one). Never ask for a card number, security code or PIN in chat. FSB fills only https pages, and only while the tab stays on the site it was on (taken from the tab URL, not this request); the card number and security code never appear in the result. Never submits the payment. Multi-agent: agent-scoped tabs; cross-agent reject with TAB_NOT_OWNED. Pass tab_id only when this agent owns multiple tabs; auto-resolves otherwise.',
    {
      payment_method_id: z.string().max(140).optional().describe('Optional. ID of the card to use (from list_payment_methods). Omit it to let the user choose the card in FSB\'s prompt on the page.'),
      tab_id: z.coerce.number().int().positive().finite().optional().describe('Optional. Tab id this action targets. Omit when the calling agent owns exactly one tab; pass to disambiguate when the agent owns multiple.'),
      ref: phoneRef().describe('The ref of the card number field in the phone\'s current snapshot, such as e12. Phone only, ignored for a browser.'),
      fields: phoneCardFields.describe(CARD_FIELDS_DESCRIPTION),
    },
    async ({ payment_method_id, tab_id, ...phoneOnly }) => {
      if (!bridge.isConnected) {
        return mapFSBError({ success: false, error: 'extension_not_connected' });
      }
      return queue.enqueue('use_payment_method', async () => {
        const targetTabId = typeof tab_id === 'number' ? tab_id : null;
        const payload: Record<string, unknown> = { vaultProtocol: VAULT_PROTOCOL, ...phoneOnly };
        if (payment_method_id) payload.paymentMethodId = payment_method_id;
        if (tab_id !== undefined) payload.tab_id = tab_id;
        const result = await sendAgentScopedBridgeMessage(
          bridge,
          agentScope,
          'mcp:use-payment-method',
          payload,
          { timeout: PAYMENT_TIMEOUT_MS, targetTabId },
        );
        return mapFSBError(result);
      });
    },
  );
}
