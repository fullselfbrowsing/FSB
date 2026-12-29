import type { PhoneTool } from './parity-tools.js';

const triggerId = { type: 'string', description: 'Trigger ID returned by trigger.' };
const domain = { type: 'string', description: 'Android package name, such as com.android.settings.' };

export const OBSERVATION_TOOLS: readonly PhoneTool[] = [
  {
    name: 'trigger',
    type: 'mcp:trigger',
    description: 'Arm a detached watch on an Android accessibility ref or resource ID. Query get_trigger_status for the outcome.',
    readOnly: false,
    inputSchema: {
      type: 'object',
      properties: {
        selector: { type: 'string', description: 'Current eN ref or unique Android resource ID.' },
        condition: { type: 'object', description: 'Condition with kind changed, threshold, delta_percent, equals, contains, or regex, or an AND/OR group.' },
        trigger_id: triggerId,
        watch: { type: 'string', enum: ['live-observe'] },
        detached: { type: 'boolean', description: 'Pass true to return the trigger ID immediately.' },
        timeout_ms: { type: 'integer', description: 'Watch lifetime up to 240000 milliseconds.' },
        rearm_on_fire: { type: 'boolean' },
        extract: { type: 'string', enum: ['text', 'number', 'attribute'] },
        attribute: { type: 'string', enum: ['text', 'content_description', 'checked', 'selected', 'enabled'] },
      },
      required: ['selector', 'condition'],
    },
    validate: ({ condition, detached }) =>
      condition !== null && typeof condition === 'object' && !Array.isArray(condition) && detached !== false,
  },
  {
    name: 'stop_trigger',
    type: 'mcp:stop-trigger',
    description: 'Stop a live-observe trigger.',
    readOnly: false,
    inputSchema: { type: 'object', properties: { trigger_id: triggerId }, required: ['trigger_id'] },
  },
  {
    name: 'get_trigger_status',
    type: 'mcp:get-trigger-status',
    description: 'Check whether a live-observe trigger is armed, fired, stopped, or timed out.',
    readOnly: true,
    inputSchema: { type: 'object', properties: { trigger_id: triggerId }, required: ['trigger_id'] },
  },
  {
    name: 'list_triggers',
    type: 'mcp:list-triggers',
    description: 'List active live-observe triggers and optionally include completed watches.',
    readOnly: true,
    inputSchema: {
      type: 'object',
      properties: {
        status: { type: 'string', enum: ['armed', 'fired', 'timed_out', 'stopped'] },
        include_terminal: { type: 'boolean' },
      },
      required: [],
    },
  },
  {
    name: 'get_site_guide',
    type: 'mcp:get-site-guides',
    description: 'Get an automation guide for an Android app by package name.',
    readOnly: true,
    inputSchema: { type: 'object', properties: { domain }, required: ['domain'] },
  },
  {
    name: 'search_memory',
    type: 'mcp:search-memory',
    description: 'Find prior phone task outcomes ranked by keyword overlap and recency. Defaults to the foreground package.',
    readOnly: true,
    inputSchema: {
      type: 'object',
      properties: {
        domain,
        query: { type: 'string' },
        topN: { type: 'integer' },
        type: { type: 'string', enum: ['task', 'episodic', 'semantic', 'procedural'] },
      },
      required: ['query'],
    },
  },
  {
    name: 'get_memory_stats',
    type: 'mcp:get-memory',
    description: 'Get entry counts and occupied bytes for a package. Defaults to the foreground package.',
    readOnly: true,
    inputSchema: { type: 'object', properties: { domain }, required: [] },
  },
];
