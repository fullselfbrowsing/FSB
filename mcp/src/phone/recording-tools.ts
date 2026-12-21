import type { PhoneTool } from './parity-tools.js';

const sessionId = { type: 'string', description: 'Session ID from list_sessions.' };

export const RECORDING_TOOLS: readonly PhoneTool[] = [
  {
    name: 'list_sessions',
    type: 'mcp:list-sessions',
    description: 'List recorded Android sessions with their status and action count.',
    readOnly: true,
    inputSchema: {
      type: 'object',
      properties: { limit: { type: 'integer' } },
      required: [],
    },
  },
  {
    name: 'get_session_detail',
    type: 'mcp:get-session',
    description: 'Read sanitized packages and action summaries for a recorded Android session.',
    readOnly: true,
    inputSchema: {
      type: 'object',
      properties: { sessionId, format: { type: 'string', enum: ['json', 'text'] } },
      required: ['sessionId'],
    },
  },
  {
    name: 'get_logs',
    type: 'mcp:get-logs',
    description: 'Read redacted action logs across Android sessions or from one session.',
    readOnly: true,
    inputSchema: {
      type: 'object',
      properties: { sessionId, count: { type: 'integer' } },
      required: [],
    },
  },
];
