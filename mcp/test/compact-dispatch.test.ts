import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { toolHandlesOf } from '../src/tools/annotations.js';
import { buildOperations } from '../src/compact/index-text.js';
import {
  clientLabelFromInfo,
  closestOperations,
  defaultReason,
  resolveOperationName,
} from '../src/compact/dispatch.js';
import { TAB, actionFrames, session, textsOf, type ToolResult } from './compact-harness.js';

// One compact call: names, argument shapes, refusals, and what is filled in.
// Each case that runs compares its frames with the direct call it stands for.

async function framesOf(
  tools: 'full' | 'compact',
  name: string,
  args: Record<string, unknown>,
  options: { clientName?: string } = {},
): Promise<{ frames: unknown[]; result: ToolResult }> {
  const { client, recorder, close } = await session(tools, options);
  try {
    const result = await client.callTool({ name, arguments: args }) as ToolResult;
    return { frames: actionFrames(recorder), result };
  } finally {
    await close();
  }
}

async function sameAsDirect(
  compactTool: string,
  compactArgs: Record<string, unknown>,
  direct: string,
  directArgs: Record<string, unknown>,
): Promise<ToolResult> {
  const viaCompact = await framesOf('compact', compactTool, compactArgs);
  const viaDirect = await framesOf('full', direct, directArgs);
  assert.ok(viaDirect.frames.length > 0, `${direct} sent something`);
  assert.deepEqual(viaCompact.frames, viaDirect.frames);
  return viaCompact.result;
}

async function refusedAndSilent(tool: string, args: Record<string, unknown>, options: { clientName?: string } = {}): Promise<string> {
  const { frames, result } = await framesOf('compact', tool, args, options);
  assert.equal(result.isError, true);
  assert.deepEqual(frames, [], 'nothing was sent');
  const text = textsOf(result).join('\n');
  assert.match(text, /Nothing ran\.$/u);
  return text;
}

describe('a compact call', { concurrency: false }, () => {
  test('names: exact, with the prefixes clients add, in camelCase, and nothing else', async () => {
    const { runtime, close } = await session('full');
    try {
      const operations = buildOperations(toolHandlesOf(runtime.server));
      assert.equal(resolveOperationName('click', operations), 'click');
      assert.equal(resolveOperationName(' Click ', operations), 'click');
      assert.equal(resolveOperationName('mcp__fsb__click', operations), 'click');
      assert.equal(resolveOperationName('fsb_click', operations), 'click');
      assert.equal(resolveOperationName('readPage', operations), 'read_page');
      assert.equal(resolveOperationName('read-page', operations), 'read_page');
      assert.equal(resolveOperationName('help', operations), 'help');
      assert.equal(resolveOperationName('clik', operations), null);
      assert.equal(resolveOperationName(3, operations), null);
      assert.deepEqual(closestOperations('clik', operations).slice(0, 1), ['click']);
      assert.ok(closestOperations('screenshot', operations).includes('capture_screenshot'));
    } finally {
      await close();
    }
  });

  test('an unknown operation names the closest ones and their tools', async () => {
    const text = await refusedAndSilent('fsb_act', { op: 'clik', args: { selector: '#go' } });
    assert.match(text, /Unknown operation clik\. Closest: click \(fsb_act\)/u);
    assert.match(text, /fsb_read \{"op":"help"\}/u);
  });

  test('an operation above the tool\'s class is refused with the tool to use', async () => {
    assert.match(await refusedAndSilent('fsb_read', { op: 'click', args: { selector: '#go' } }), /^click acts on the page: call it with fsb_act\./u);
    assert.match(await refusedAndSilent('fsb_nav', { op: 'type_text', args: { selector: '#q', text: 'a' } }), /call it with fsb_act/u);
    assert.match(await refusedAndSilent('fsb_act', { op: 'execute_js', args: { code: '1' } }), /call it with fsb_sensitive/u);
    assert.match(await refusedAndSilent('fsb_nav', { op: 'pair_phone' }), /call it with fsb_sensitive/u);
  });

  test('a tool runs the operations of the classes below it', async () => {
    await sameAsDirect('fsb_sensitive', { op: 'read_page', args: { tab_id: TAB } }, 'read_page', { tab_id: TAB });
    await sameAsDirect('fsb_act', { op: 'navigate', args: { url: 'https://example.com/', tab_id: TAB, reason: 'Go', client: 'Claude' } },
      'navigate', { url: 'https://example.com/', tab_id: TAB, visual_reason: 'Go', client: 'Claude' });
  });

  test('arguments beside op, a reason and the client filled in, send what the direct call sends', async () => {
    const result = await sameAsDirect(
      'fsb_act', { op: 'click', selector: '#go', tab_id: TAB },
      'click', { selector: '#go', tab_id: TAB, visual_reason: defaultReason('click', { selector: '#go' }), client: 'Claude' },
    );
    assert.equal(result.isError, undefined);
  });

  test('reason stands for visual_reason, ref for selector, camelCase for snake_case', async () => {
    await sameAsDirect('fsb_act', { op: 'click', args: { ref: 'e12', reason: 'Save the form' }, tab_id: TAB },
      'click', { selector: 'e12', tab_id: TAB, visual_reason: 'Save the form', client: 'Claude' });
    await sameAsDirect('fsb_nav', { op: 'switch_tab', args: { tab_id: TAB } },
      'switch_tab', { tabId: TAB, visual_reason: defaultReason('switch_tab', { tabId: TAB }), client: 'Claude' });
    await sameAsDirect('fsb_read', { op: 'get_session_detail', args: { session_id: 's-1' } },
      'get_session_detail', { sessionId: 's-1' });
    // fail_task has its own reason, which stays its own.
    await sameAsDirect('fsb_nav', { op: 'fail_task', args: { reason: 'Login wall' } }, 'fail_task', { reason: 'Login wall' });
  });

  test('args sent as JSON text, and flags sent as "true", have one reading', async () => {
    await sameAsDirect('fsb_read', { op: 'read_page', args: '{"full": true, "tab_id": 7}' }, 'read_page', { full: true, tab_id: TAB });
    await sameAsDirect('fsb_read', { op: 'read_page', args: { full: 'true', tab_id: TAB } }, 'read_page', { full: true, tab_id: TAB });
  });

  test('two different values for one argument are refused', async () => {
    assert.match(await refusedAndSilent('fsb_act', { op: 'click', args: { selector: '#a' }, selector: '#b' }),
      /selector is given both in args and beside op/u);
    assert.match(await refusedAndSilent('fsb_act', { op: 'click', args: { selector: '#a', ref: 'e1' } }),
      /selector and ref both give click's selector/u);
    assert.match(await refusedAndSilent('fsb_act', { op: 'click', steps: [] }), /not both/u);
    assert.match(await refusedAndSilent('fsb_act', {}), /Give op/u);
  });

  test('invalid arguments are refused with the operation\'s full signature', async () => {
    const text = await refusedAndSilent('fsb_act', { op: 'type_text', args: { selector: '#q' } });
    assert.match(text, /^Invalid arguments for type_text: text: Required\./u);
    assert.match(text, /Arguments: type_text\(selector: string, text: string, clear_first\?: boolean, tab_id\?: number, visual_reason\?: string, client\?: string, is_final\?: boolean\)/u);
    assert.match(text, /Its description: fsb_read \{"op":"help","args":\{"op":"type_text"\}\}/u);
  });

  test('arguments the operation does not take are reported, labels are dropped quietly', async () => {
    const { result } = await framesOf('compact', 'fsb_act', { op: 'click', args: { selector: '#go', bogus: 1 }, tab_id: TAB });
    assert.match(textsOf(result).at(-1)!, /^Ignored: bogus, not click arguments\./u);
    const quiet = await framesOf('compact', 'fsb_read', { op: 'read_page', args: { client: 'Claude', visual_reason: 'Read', is_final: true } });
    assert.equal(textsOf(quiet.result).some((text) => text.startsWith('Ignored')), false);
  });

  test('a client FSB cannot name is asked for its label; one it can is filled in', async () => {
    const text = await refusedAndSilent('fsb_act', { op: 'click', args: { selector: '#go' } }, { clientName: 'mystery-host' });
    assert.match(text, /needs client, your app's name/u);
    assert.match(text, /one of Claude, Codex,/u);
    const named = await framesOf('compact', 'fsb_act', { op: 'click', args: { selector: '#go' }, client: 'Codex' }, { clientName: 'mystery-host' });
    assert.equal(named.result.isError, undefined);
    const sent = named.frames.at(-1) as { payload: { visualSession: { client: string } } };
    assert.equal(sent.payload.visualSession.client, 'Codex');
  });

  test('client labels from the names clients give at initialize', () => {
    const cases: Array<[string, string | null]> = [
      ['claude-code', 'Claude'],
      ['claude-ai', 'Claude'],
      ['codex-mcp-client', 'Codex'],
      ['cursor-vscode', 'Cursor'],
      ['Visual Studio Code', 'VS Code'],
      ['gemini-cli-mcp-client', 'Gemini'],
      ['roo-code', 'Roo Code'],
      ['opencode', 'OpenCode'],
      ['Zed', 'Zed'],
      ['customized-agent', null],
      ['', null],
    ];
    for (const [name, label] of cases) assert.equal(clientLabelFromInfo({ name, version: '1' }), label, name);
    assert.equal(clientLabelFromInfo(null), null);
  });

  test('the reason the page shows when the call gives none', () => {
    assert.equal(defaultReason('navigate', { url: 'https://example.com/' }), 'Navigate to URL: https://example.com/');
    assert.equal(defaultReason('click', { text: 'Save' }), 'Click Element: "Save"');
    assert.equal(defaultReason('click_at', { x: 10, y: 20 }), 'Click at Coordinates: at 10, 20');
    assert.equal(defaultReason('execute_js', { code: 'secret()' }), 'Run JavaScript in Page');
    // Typed text is never shown.
    assert.equal(defaultReason('type_text', { selector: '#password', text: 'hunter2' }), 'Type Text: #password');
    assert.ok(defaultReason('navigate', { url: `https://example.com/${'a'.repeat(200)}` }).length < 100);
  });

  test('pair_phone is reached through fsb_sensitive, by its own handler', async () => {
    const { client, runtime, close } = await session('compact');
    try {
      const handle = toolHandlesOf(runtime.server).get('pair_phone')!;
      const calls: unknown[] = [];
      handle.handler = (async (args: unknown) => {
        calls.push(args);
        return { content: [{ type: 'text', text: '{"expiresAt":1}' }] };
      }) as typeof handle.handler;
      const result = await client.callTool({ name: 'fsb_sensitive', arguments: { op: 'pair_phone', args: { mode: 'usb' } } });
      assert.equal(result.isError, undefined);
      assert.deepEqual(calls, [{ mode: 'usb' }]);
    } finally {
      await close();
    }
  });
});
