import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { annotateTools, toolHandlesOf } from '../src/tools/annotations.js';
import { buildOperations } from '../src/compact/index-text.js';
import { MAX_BATCH_STEPS, runCompactCall } from '../src/compact/dispatch.js';
import {
  TAB,
  actionFrames,
  defaultReply,
  session,
  textsOf,
  type Frame,
  type Reply,
  type ToolResult,
} from './compact-harness.js';

// Ordered batches: one call, several operations, run in order through the
// same handlers, stopped at the first failure.

const OPEN = { op: 'open_tab', args: { url: 'https://example.com/' } };
const CLICK = { op: 'click', args: { selector: '#go', tab_id: TAB } };
const TYPE = { op: 'type_text', args: { selector: '#q', text: 'shoes', tab_id: TAB } };

function failing(tool: string, answer: Record<string, unknown>): Reply {
  return (message: Frame) => (message.payload?.tool === tool ? answer : defaultReply(message));
}

async function batch(
  tool: string,
  args: Record<string, unknown>,
  reply?: Reply,
): Promise<{ frames: unknown[]; result: ToolResult; texts: string[] }> {
  const { client, recorder, close } = await session('compact', { reply });
  try {
    const result = await client.callTool({ name: tool, arguments: args }) as ToolResult;
    return { frames: actionFrames(recorder), result, texts: textsOf(result) };
  } finally {
    await close();
  }
}

async function directFrames(calls: Array<[string, Record<string, unknown>]>): Promise<unknown[]> {
  const { client, recorder, close } = await session('full');
  try {
    for (const [name, args] of calls) await client.callTool({ name, arguments: args });
    return actionFrames(recorder);
  } finally {
    await close();
  }
}

const labels = (reason: string) => ({ visual_reason: reason, client: 'Claude' });

describe('a batch', { concurrency: false }, () => {
  test('runs its steps in order and sends what the direct calls send', async () => {
    const { frames, result, texts } = await batch('fsb_act', { steps: [OPEN, CLICK, TYPE], reason: 'Search for shoes' });
    assert.equal(result.isError, undefined);
    const direct = await directFrames([
      ['open_tab', { url: 'https://example.com/', ...labels('Search for shoes') }],
      ['click', { selector: '#go', tab_id: TAB, ...labels('Search for shoes') }],
      ['type_text', { selector: '#q', text: 'shoes', tab_id: TAB, ...labels('Search for shoes') }],
    ]);
    assert.deepEqual(frames, direct);
    assert.match(texts[0], /^1\/3 open_tab: \{/u);
    assert.match(texts[1], /^2\/3 click: \{/u);
    assert.match(texts[2], /^3\/3 type_text: \{/u);
    assert.equal(texts.some((text) => text.startsWith('Stopped')), false);
  });

  test('gives tab_id once for every step and is_final to the last step that takes it', async () => {
    const steps = [{ op: 'click', args: { selector: '#a' } }, { op: 'click', args: { selector: '#b' } }, { op: 'read_page' }];
    const { frames } = await batch('fsb_act', { steps, tab_id: TAB, reason: 'Two clicks', is_final: true });
    const direct = await directFrames([
      ['click', { selector: '#a', tab_id: TAB, ...labels('Two clicks') }],
      ['click', { selector: '#b', tab_id: TAB, is_final: true, ...labels('Two clicks') }],
      ['read_page', { tab_id: TAB }],
    ]);
    assert.deepEqual(frames, direct);
  });

  test('takes a step given as an operation\'s name alone', async () => {
    const { frames, result, texts } = await batch('fsb_read', { steps: ['read_page', { op: 'get_text', args: { selector: '#go' } }], tab_id: TAB });
    assert.equal(result.isError, undefined, texts[0]);
    const direct = await directFrames([
      ['read_page', { tab_id: TAB }],
      ['get_text', { selector: '#go', tab_id: TAB }],
    ]);
    assert.deepEqual(frames, direct);

    const unknown = await batch('fsb_read', { steps: ['read_pgae', 'get_page_snapshot'], tab_id: TAB });
    assert.equal(unknown.result.isError, true);
    assert.deepEqual(unknown.frames, []);
    assert.match(unknown.texts[0], /^Unknown operation read_pgae in step 1\. Closest: read_page \(fsb_read\)/u);
    assert.match(unknown.texts[0], /\nNothing ran\.$/u);
  });

  test('stops at the first failure and says what did not run', async () => {
    const reply = failing('click', { success: false, error: 'element not found' });
    const { frames, result, texts } = await batch('fsb_act', { steps: [OPEN, CLICK, TYPE] }, reply);
    assert.equal(result.isError, true);
    assert.deepEqual((frames as Frame[]).map((frame) => frame.payload?.tool), ['open_tab', 'click']);
    assert.match(texts[1], /^2\/3 click failed: Detected: /u);
    assert.equal(texts.at(-1), 'Stopped: step 2 failed. Not run: 3 type_text.');
  });

  test('stops when a step\'s outcome is not known', async () => {
    const reply = failing('click', { success: false, outcome: 'unknown', mayHaveExecuted: true, error: 'Port closed after dispatch' });
    const { result, texts } = await batch('fsb_act', { steps: [CLICK, TYPE] }, reply);
    assert.equal(result.isError, true);
    assert.match(texts[0], /^1\/2 click outcome unknown: /u);
    assert.equal(texts.at(-1), 'Stopped: step 1 may or may not have run. Not run: 2 type_text.');
  });

  test('is checked whole before its first step: class, arguments, size', async () => {
    const wrongTool = await batch('fsb_nav', { steps: [OPEN, CLICK] });
    assert.deepEqual(wrongTool.frames, []);
    assert.match(wrongTool.texts[0], /^This batch needs fsb_act: step 2 \(click\) acts on the page\./u);

    const badStep = await batch('fsb_act', { steps: [OPEN, { op: 'type_text', args: { selector: '#q' } }] });
    assert.deepEqual(badStep.frames, [], 'open_tab did not run either');
    assert.match(badStep.texts[0], /^Invalid arguments for step 2 \(type_text\): text: Required\./u);

    const tooMany = await batch('fsb_act', { steps: Array.from({ length: MAX_BATCH_STEPS + 1 }, () => CLICK) });
    assert.deepEqual(tooMany.frames, []);
    assert.match(tooMany.texts[0], /at most 12 steps; this one has 13/u);

    const stray = await batch('fsb_act', { steps: [CLICK], selector: '#x' });
    assert.match(stray.texts[0], /put selector in a step's args/u);
  });

  test('runs a sensitive operation alone, except execute_js', async () => {
    const credential = { op: 'fill_credential', args: { credential_id: '4881612a-a2f0-4c82-8cdf-3b0c2ff7e232', tab_id: TAB } };
    const alone = await batch('fsb_sensitive', { steps: [OPEN, credential] });
    assert.deepEqual(alone.frames, []);
    assert.match(alone.texts[0], /^fill_credential runs alone/u);

    const script = { op: 'execute_js', args: { code: 'return document.title', tab_id: TAB } };
    const together = await batch('fsb_sensitive', { steps: [OPEN, script] });
    assert.equal(together.result.isError, undefined);
    assert.deepEqual((together.frames as Frame[]).map((frame) => frame.payload?.tool), ['open_tab', 'execute_js']);
  });

  test('may carry help and reads', async () => {
    const { result, texts } = await batch('fsb_read', { steps: [{ op: 'help', args: { op: 'click' } }, { op: 'read_page', args: { tab_id: TAB } }] });
    assert.equal(result.isError, undefined);
    assert.match(texts[0], /^1\/2 help: click: runs in fsb_act/u);
    assert.match(texts[1], /^2\/2 read_page: /u);
  });

  test('starts no step once its time is used, and none once the client cancels', async () => {
    const ran: string[] = [];
    const server = new McpServer({ name: 'compact-batch-test', version: '1' });
    annotateTools(server);
    for (const name of ['click', 'type_text', 'press_enter']) {
      server.tool(name, `${name}.`, { selector: z.string().optional() }, async () => {
        ran.push(name);
        return { content: [{ type: 'text', text: '{"success":true}' }] };
      });
    }
    const operations = buildOperations(toolHandlesOf(server));
    const steps = [{ op: 'click' }, { op: 'type_text' }, { op: 'press_enter' }];

    let clock = 0;
    const timed = await runCompactCall('act', { steps }, {}, {
      operations,
      clientInfo: () => ({ name: 'claude-code' }),
      timeBudgetMs: 1_000,
      now: () => {
        clock += 600;
        return clock;
      },
    });
    assert.deepEqual(ran, ['click', 'type_text']);
    assert.equal(timed.isError, undefined);
    assert.equal(textsOf(timed).at(-1), 'Stopped: the batch used its 1 s. Not run: 3 press_enter.');

    ran.length = 0;
    const controller = new AbortController();
    server.tool('read_page', 'read_page.', {}, async () => {
      controller.abort();
      return { content: [{ type: 'text', text: '{"success":true}' }] };
    });
    const cancelled = await runCompactCall('act', { steps: [{ op: 'read_page' }, { op: 'click' }] }, { signal: controller.signal }, {
      operations: buildOperations(toolHandlesOf(server)),
      clientInfo: () => ({ name: 'claude-code' }),
    });
    assert.deepEqual(ran, []);
    assert.equal(textsOf(cancelled).at(-1), 'Stopped: the call was cancelled. Not run: 2 click.');
  });

  test('runs nothing when the client cancels while the steps are checked', async () => {
    const ran: string[] = [];
    let controller = new AbortController();
    const server = new McpServer({ name: 'compact-batch-test', version: '1' });
    annotateTools(server);
    // Its arguments are checked, and the cancel arrives meanwhile.
    server.tool('click', 'click.', { selector: z.string().refine(async () => { controller.abort(); return true; }) }, async () => {
      ran.push('click');
      return { content: [{ type: 'text', text: '{"success":true}' }] };
    });
    const operations = buildOperations(toolHandlesOf(server));
    const step = { op: 'click', args: { selector: '#go' } };
    for (const input of [{ steps: [step, step] }, step]) {
      controller = new AbortController();
      const result = await runCompactCall('act', input, { signal: controller.signal }, { operations, clientInfo: () => ({ name: 'claude-code' }) });
      assert.deepEqual(ran, []);
      assert.equal(result.isError, true);
      assert.deepEqual(textsOf(result), ['The call was cancelled.\nNothing ran.']);
    }
  });
});
