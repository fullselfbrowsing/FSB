import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { z } from 'zod';
import { COMPACT_SERVER_INSTRUCTIONS, SERVER_INSTRUCTIONS } from '../src/server.js';
import { annotateTools, toolHandlesOf } from '../src/tools/annotations.js';
import {
  COMPACT_TOOL_NAMES,
  EFFECT_CLASSES,
  classCovers,
  effectClassOf,
} from '../src/compact/classes.js';
import { indexSignature, buildOperations } from '../src/compact/index-text.js';
import { parseToolMode, registerCompactTools, resolveToolMode } from '../src/compact/register.js';
import { session, textsOf } from './compact-harness.js';

type ListedTool = {
  name: string;
  description?: string;
  inputSchema: unknown;
  annotations?: { readOnlyHint?: boolean; destructiveHint?: boolean; idempotentHint?: boolean; openWorldHint?: boolean };
};

async function listed(tools: 'full' | 'compact'): Promise<{ tools: ListedTool[]; instructions: string }> {
  const { client, close } = await session(tools);
  try {
    return { tools: (await client.listTools()).tools as ListedTool[], instructions: client.getInstructions() ?? '' };
  } finally {
    await close();
  }
}

describe('the compact tool list', { concurrency: false }, () => {
  test('the full list is the default', async () => {
    const { tools, instructions } = await listed('full');
    assert.equal(tools.length, 72);
    assert.equal(tools.some((tool) => tool.name.startsWith('fsb_')), false);
    assert.equal(instructions, SERVER_INSTRUCTIONS);
  });

  test('compact mode lists four tools and its own instructions', async () => {
    const { tools, instructions } = await listed('compact');
    assert.deepEqual(tools.map((tool) => tool.name), ['fsb_read', 'fsb_nav', 'fsb_act', 'fsb_sensitive']);
    assert.equal(instructions, COMPACT_SERVER_INSTRUCTIONS);
  });

  test('the four schemas describe a step as an object, though a plain name is taken too', async () => {
    for (const tool of (await listed('compact')).tools) {
      const { steps } = (tool.inputSchema as { properties: Record<string, unknown> }).properties;
      assert.deepEqual(steps, {
        type: 'array',
        items: { type: 'object', properties: { op: { type: 'string' } }, required: ['op'], additionalProperties: true },
        description: 'At most 12.',
      }, tool.name);
    }
  });

  test('every tool is in exactly one class, and the classes are the planned ones', async () => {
    const { tools } = await listed('full');
    const counts = Object.fromEntries(EFFECT_CLASSES.map((effect) => [effect, 0]));
    for (const tool of tools) counts[effectClassOf(tool.name)] += 1;
    assert.deepEqual(counts, { read: 21, nav: 22, act: 20, sensitive: 9 });
    assert.equal(effectClassOf('a_tool_with_no_annotation_entry'), 'sensitive');
  });

  test('no operation is reachable through a tool with weaker hints than its own', async () => {
    const full = (await listed('full')).tools;
    const compact = (await listed('compact')).tools;
    for (const effect of EFFECT_CLASSES) {
      const tool = compact.find((entry) => entry.name === COMPACT_TOOL_NAMES[effect])!;
      const hints = tool.annotations!;
      for (const operation of full) {
        if (!classCovers(effect, effectClassOf(operation.name))) continue;
        const own = operation.annotations!;
        const where = `${operation.name} in ${tool.name}`;
        if (own.destructiveHint) assert.equal(hints.destructiveHint, true, where);
        if (!own.readOnlyHint) assert.equal(hints.readOnlyHint, false, where);
        if (own.openWorldHint) assert.equal(hints.openWorldHint, true, where);
        if (!own.idempotentHint) assert.equal(hints.idempotentHint, false, where);
      }
    }
    const read = compact.find((entry) => entry.name === 'fsb_read')!;
    assert.equal(read.annotations?.readOnlyHint, true);
    assert.equal(read.annotations?.destructiveHint, false);
  });

  test('every operation is in the index of the tool that runs it', async () => {
    const full = (await listed('full')).tools;
    const compact = (await listed('compact')).tools;
    for (const operation of full) {
      const tool = compact.find((entry) => entry.name === COMPACT_TOOL_NAMES[effectClassOf(operation.name)])!;
      assert.match(tool.description ?? '', new RegExp(`\\b${operation.name}\\b`), operation.name);
    }
  });

  test('help gives each operation\'s description and schema word for word', async () => {
    const { tools: full } = await listed('full');
    const { client, close } = await session('compact');
    try {
      for (const operation of full) {
        const result = await client.callTool({ name: 'fsb_read', arguments: { op: 'help', args: { op: operation.name } } });
        const [text] = textsOf(result);
        assert.ok(text.includes(operation.description ?? ''), `${operation.name}: description`);
        // Parsed, because the SDK client puts type and properties first.
        const schema = JSON.parse(text.slice(text.lastIndexOf('\nArguments: ') + '\nArguments: '.length));
        assert.deepEqual(schema, operation.inputSchema, `${operation.name}: schema`);
      }
      const index = textsOf(await client.callTool({ name: 'fsb_read', arguments: { op: 'help' } }))[0];
      for (const operation of full) assert.match(index, new RegExp(`^  ${operation.name}\\(`, 'mu'), operation.name);
      const two = textsOf(await client.callTool({ name: 'fsb_read', arguments: { op: 'help', args: { op: ['drag', 'click'] } } }))[0];
      assert.ok(two.includes('drag: runs in fsb_act') && two.includes('click: runs in fsb_act'));
    } finally {
      await close();
    }
  });

  test('an index line shows required arguments, then optional ones by use', async () => {
    const { runtime, close } = await session('full');
    try {
      const operations = buildOperations(toolHandlesOf(runtime.server));
      assert.equal(indexSignature(operations.get('type_text')!), 'type_text(selector, text, clear_first?)');
      assert.equal(indexSignature(operations.get('read_page')!), 'read_page(full?, scope?)');
      assert.equal(indexSignature(operations.get('go_back')!), 'go_back()');
      // The FSB skill says to leave session_token out; help still shows it.
      assert.equal(indexSignature(operations.get('complete_task')!), 'complete_task(summary)');
    } finally {
      await close();
    }
  });

  test('the compact tools sit outside the annotation wrapper: the gate runs once per operation', async () => {
    const gated: string[] = [];
    const server = new McpServer({ name: 'compact-wrapper-test', version: '1' });
    annotateTools(server, {
      beforeCall: async (tool) => {
        gated.push(tool);
        return null;
      },
    });
    server.tool('click', 'Click.', { selector: z.string() }, async ({ selector }) => ({ content: [{ type: 'text', text: `clicked ${selector}` }] }));
    server.tool('read_page', 'Read.', {}, async () => ({ content: [{ type: 'text', text: 'page' }] }));
    registerCompactTools(server, toolHandlesOf(server));
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    const client = new Client({ name: 'claude-code', version: '1' });
    await server.connect(serverTransport);
    await client.connect(clientTransport);
    try {
      const result = await client.callTool({
        name: 'fsb_act',
        arguments: { steps: [{ op: 'read_page' }, { op: 'click', args: { selector: '#go' } }] },
      });
      assert.equal(result.isError, undefined);
      assert.deepEqual(gated, ['read_page', 'click']);
      // The full list's tools are off in the list and refused if called by name.
      const names = (await client.listTools()).tools.map((tool) => tool.name);
      assert.deepEqual(names, ['fsb_read', 'fsb_nav', 'fsb_act', 'fsb_sensitive']);
      const direct = await client.callTool({ name: 'click', arguments: { selector: '#go' } });
      assert.equal(direct.isError, true);
    } finally {
      await client.close();
      await server.close();
    }
  });

  test('the mode is read from the flag, the environment or the URL', () => {
    assert.equal(parseToolMode('compact'), 'compact');
    assert.equal(parseToolMode(' Compact '), 'compact');
    assert.equal(parseToolMode('full'), 'full');
    assert.equal(parseToolMode('small'), null);
    assert.equal(resolveToolMode([undefined, 'compact']), 'compact');
    assert.equal(resolveToolMode(['full', 'compact']), 'full');
    const invalid: string[] = [];
    assert.equal(resolveToolMode(['tiny', undefined], (value) => invalid.push(value)), 'full');
    assert.deepEqual(invalid, ['tiny']);
    assert.equal(resolveToolMode([]), 'full');
  });
});
