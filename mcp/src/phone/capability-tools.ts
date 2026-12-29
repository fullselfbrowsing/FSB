import type { PhoneTool } from './parity-tools.js';

const packageName = { type: 'string', description: 'Android package name.' };

export const CAPABILITY_TOOLS: readonly PhoneTool[] = [
  {
    name: 'search_capabilities',
    type: 'mcp:capabilities-search',
    description: 'Find available Android intents, deep links, app shortcuts, and locally shared reply actions.',
    readOnly: true,
    inputSchema: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'Natural-language intent.' },
        service: packageName,
        origin: packageName,
        topN: { type: 'integer', description: 'Maximum results, up to five.' },
      },
      required: ['query'],
    },
  },
  {
    name: 'invoke_capability',
    type: 'mcp:capabilities-invoke',
    description: 'Use a discovered Android capability after on-device confirmation.',
    readOnly: false,
    timeoutMs: 40_000,
    inputSchema: {
      type: 'object',
      properties: {
        slug: { type: 'string', description: 'Capability slug from search_capabilities.' },
        params: { type: 'object', description: 'Arguments from the capability descriptor.' },
      },
      required: ['slug'],
    },
    validate: ({ params }) => params === undefined ||
      (params !== null && typeof params === 'object' && !Array.isArray(params)),
  },
];
