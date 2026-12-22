import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { createRuntime } from '../src/runtime.js';
import { toolHandlesOf } from '../src/tools/annotations.js';
import { compactToolFor } from '../src/compact/classes.js';
import { buildOperations, type Operation } from '../src/compact/index-text.js';
import { expandResultObject, restoresReport } from '../src/compact/results.js';
import {
  NOT_CALLED,
  PAGE_URL,
  PHONE,
  normalized,
  sampleArguments,
  session,
} from './compact-harness.js';

// A compact call is a call of the full list under another name: for every
// tool, the browser and the phone must be sent the same frames either way.
// Each mode gets its own runtime and a fake bridge that records what it is
// sent, and both run the same calls in the same order.

type CallRecord = { frames: unknown[]; isError: boolean; texts: string[] };

async function runAll(tools: 'full' | 'compact', startIn: string | null, operations: Operation[]) {
  const { client, recorder, close } = await session(tools, { startIn });
  const calls = new Map<string, CallRecord>();
  try {
    for (const operation of operations) {
      const args = sampleArguments(operation);
      const before = recorder.frames.length;
      const result = tools === 'full'
        ? await client.callTool({ name: operation.name, arguments: args })
        : await client.callTool({ name: compactToolFor(operation.name), arguments: { op: operation.name, args } });
      const content = (result.content ?? []) as Array<{ type: string; text?: string }>;
      calls.set(operation.name, {
        frames: normalized(recorder.frames.slice(before)) as unknown[],
        isError: result.isError === true,
        texts: content.filter((item) => item.type === 'text').map((item) => item.text ?? ''),
      });
    }
  } finally {
    await close();
  }
  return calls;
}

function operationsOfFullList(): Operation[] {
  const runtime = createRuntime({ tools: 'full', wakeWaitMs: 0 });
  return [...buildOperations(toolHandlesOf(runtime.server)).values()].filter((operation) => !NOT_CALLED.has(operation.name));
}

function parsedOrText(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

describe('compact calls send what direct calls send', { concurrency: false }, () => {
  const operations = operationsOfFullList();

  test('every registered tool is called', () => {
    assert.equal(operations.length + NOT_CALLED.size, 72);
  });

  for (const [label, startIn] of [['browser', null], ['phone', PHONE]] as const) {
    test(`a ${label} session gets the same frames, call for call`, async () => {
      const full = await runAll('full', startIn, operations);
      const compact = await runAll('compact', startIn, operations);
      let framesSent = 0;
      for (const operation of operations) {
        const direct = full.get(operation.name)!;
        const viaCompact = compact.get(operation.name)!;
        assert.deepEqual(viaCompact.frames, direct.frames, `${operation.name}: frames`);
        assert.equal(viaCompact.isError, direct.isError, `${operation.name}: isError`);
        framesSent += direct.frames.length;

        // The compact result decodes to the direct one: the same JSON, without
        // the ownership token, which is never for the model.
        assert.equal(viaCompact.texts.length, direct.texts.length, `${operation.name}: text items`);
        direct.texts.forEach((text, index) => {
          const original = parsedOrText(text);
          const compactText = viaCompact.texts[index];
          if (typeof original !== 'object' || original === null || Array.isArray(original)) {
            assert.equal(compactText, text, `${operation.name}: text that is not a JSON object is unchanged`);
            return;
          }
          const { ownershipToken: _token, change_report: sentReport, ...expected } = original as Record<string, unknown>;
          const { change_report: decodedReport, ...decoded } = expandResultObject(JSON.parse(compactText), { tool: operation.name, pageUrl: PAGE_URL });
          if (!Object.hasOwn(original, 'tool')) delete decoded.tool;
          assert.deepEqual(decoded, expected, `${operation.name}: result decodes to the direct result`);
          assert.equal(restoresReport(decodedReport, sentReport), true, `${operation.name}: change_report decodes to the one sent`);
        });
      }
      // The fake answers every frame, so in the browser every call reaches it.
      // A phone refuses the tools it does not serve before anything is sent,
      // and that refusal is the same either way (checked above).
      const silent = operations.filter((operation) => full.get(operation.name)!.frames.length === 0);
      if (startIn === null) {
        assert.deepEqual(silent.map((operation) => operation.name), [], 'every browser call sent frames');
      } else {
        assert.ok(silent.every((operation) => full.get(operation.name)!.isError), 'a phone call that sent nothing was refused');
        assert.ok(framesSent >= 50, `${label}: ${framesSent} frames were sent`);
      }
    });
  }
});
