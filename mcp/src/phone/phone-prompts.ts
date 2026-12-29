import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';

export const PHONE_PROMPT_TEXT = [
  'Read the phone snapshot, then act with the advertised phone tools.',
  'A confirmation, a pause, or an app the owner set to Off or Ask ends that attempt.',
  'Do not invent a task runner. The human enters one-time codes.',
].join(' ');

export function registerPhonePrompts(server: McpServer): void {
  server.registerPrompt(
    'phone-automation-guide',
    {
      title: 'Phone automation guide',
      description: 'Drive a nearby Android phone with the advertised phone tools.',
    },
    () => ({
      messages: [
        {
          role: 'user' as const,
          content: {
            type: 'text' as const,
            text: PHONE_PROMPT_TEXT,
          },
        },
      ],
    }),
  );
}
