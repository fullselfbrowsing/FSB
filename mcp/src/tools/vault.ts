import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import type { WebSocketBridge } from '../bridge.js';
import type { TaskQueue } from '../queue.js';
import { AgentScope } from '../agent-scope.js';
import { sendAgentScopedBridgeMessage, sendBrowserMessage } from '../agent-bridge.js';
import { mapFSBError, NEVER_IN_CHAT } from '../errors.js';
import { mcpToolDescription, mcpParamDescription } from './descriptions.js';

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
    mcpToolDescription('list_credentials'),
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
    mcpToolDescription('fill_credential'),
    {
      credential_id: z.string().max(140).optional().describe(mcpParamDescription('fill_credential', 'credential_id')),
      domain: z.string().optional().describe(mcpParamDescription('fill_credential', 'domain')),
      tab_id: z.coerce.number().int().positive().finite().optional().describe(mcpParamDescription('fill_credential', 'tab_id')),
    },
    async ({ credential_id, domain, tab_id }) => {
      if (!bridge.isConnected) {
        return mapFSBError({ success: false, error: 'extension_not_connected' });
      }
      return queue.enqueue('fill_credential', async () => {
        const targetTabId = typeof tab_id === 'number' ? tab_id : null;
        const payload: Record<string, unknown> = { domain, vaultProtocol: VAULT_PROTOCOL };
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
    mcpToolDescription('list_payment_methods'),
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
    mcpToolDescription('use_payment_method'),
    {
      payment_method_id: z.string().max(140).optional().describe(mcpParamDescription('use_payment_method', 'payment_method_id')),
      tab_id: z.coerce.number().int().positive().finite().optional().describe(mcpParamDescription('use_payment_method', 'tab_id')),
    },
    async ({ payment_method_id, tab_id }) => {
      if (!bridge.isConnected) {
        return mapFSBError({ success: false, error: 'extension_not_connected' });
      }
      return queue.enqueue('use_payment_method', async () => {
        const targetTabId = typeof tab_id === 'number' ? tab_id : null;
        const payload: Record<string, unknown> = { vaultProtocol: VAULT_PROTOCOL };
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
