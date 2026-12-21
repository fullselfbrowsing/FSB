import './bridge-test-home.js';
import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { AgentScope } from '../src/agent-scope.js';
import type { WebSocketBridge } from '../src/bridge.js';
import { PHONE_ONLY_HINT } from '../src/browser-routing.js';
import { createWakeGate, wakeTargetFor } from '../src/browser-wake.js';
import { createRuntime } from '../src/runtime.js';
import type { BrowserKind, BrowserRosterEntry } from '../src/types.js';

// The wait for a sleeping Safari (browser-wake.ts), with a phone attached. A
// phone is never chosen for a call that names no browser,
// so it does not stand in for the browser such a call waits for, and a call
// for the phone never waits for Safari.

const PHONE = 'android-abcdefgh';
const CHROME = 'chrome-4187c196';
const SAFARI = 'safari-b25e9d04';
const LAST_SEEN = Date.now() - 20_000;

function entry(key: string, kind: BrowserKind): BrowserRosterEntry {
  return {
    key,
    kind,
    extensionId: null,
    extensionVersion: null,
    installInstanceId: null,
    windows: null,
    authorized: kind === 'android',
    focusedAt: null,
    connectedAt: 2_000,
  };
}

interface FakeBridge {
  bridge: WebSocketBridge;
  attach(key: string, kind: BrowserKind): void;
  timedOut: string[];
}

/** A bridge that says what is attached, with one Safari asleep, and sends nothing. */
function bridgeWith(...attached: BrowserRosterEntry[]): FakeBridge {
  const roster = [...attached];
  const timedOut: string[] = [];
  const bridge = {
    get browserRoster() { return roster; },
    get isConnected() { return roster.length > 0; },
    isConnectedTo: (key: string) => roster.some((candidate) => candidate.key === key),
    get sleepingBrowsers() {
      return roster.some((candidate) => candidate.key === SAFARI)
        ? []
        : [{ key: SAFARI, kind: 'safari', lastSeenAt: LAST_SEEN, wakeTimedOut: timedOut.includes(SAFARI) }];
    },
    refusedBrowsers: [],
    noteWakeTimedOut: (key: string) => { timedOut.push(key); },
  };
  return {
    bridge: bridge as unknown as WebSocketBridge,
    attach: (key, kind) => { roster.push(entry(key, kind)); },
    timedOut,
  };
}

function scope(startIn?: string): AgentScope {
  return new AgentScope({ environment: startIn ? { FSB_BROWSER: startIn } : {} });
}

function textOf(result: Record<string, unknown> | null): string {
  const content = Array.isArray(result?.content) ? result.content as Array<{ text?: unknown }> : [];
  return content.map((part) => (typeof part.text === 'string' ? part.text : '')).join('\n');
}

describe('waiting for a sleeping Safari with a phone attached', () => {
  // The wait's own timers do not hold a process open, and nothing else here does.
  let holdOpen: ReturnType<typeof setInterval>;
  before(() => { holdOpen = setInterval(() => {}, 1_000); });
  after(() => { clearInterval(holdOpen); });

  test('a call that names no browser waits for Safari although a phone is attached', () => {
    const target = wakeTargetFor(bridgeWith(entry(PHONE, 'android')).bridge, scope());
    assert.equal(target?.browser, SAFARI);
    assert.equal(target?.servedBy, 'any');
    // A browser it can go to is there: no wait, with or without the phone.
    assert.equal(wakeTargetFor(bridgeWith(entry(CHROME, 'chrome'), entry(PHONE, 'android')).bridge, scope()), null);
  });

  test('a call for the phone never waits for Safari, however it names the phone and whether it is there or not', () => {
    for (const { bridge } of [bridgeWith(entry(PHONE, 'android')), bridgeWith()]) {
      assert.equal(wakeTargetFor(bridge, scope(), { browser: 'android' }), null);
      assert.equal(wakeTargetFor(bridge, scope(), { browser: PHONE }), null);
      assert.equal(wakeTargetFor(bridge, scope('android')), null);
    }
  });

  test('a phone that attaches during the wait does not end it, and a browser does', async () => {
    const fake = bridgeWith();
    const gate = createWakeGate({ bridge: fake.bridge, agentScope: scope(), waitMs: 5_000, pollMs: 5 });
    let done = false;
    const call = gate('read_page', {}, {}).then((result) => {
      done = true;
      return result;
    });
    fake.attach(PHONE, 'android');
    await new Promise((resolve) => setTimeout(resolve, 60));
    assert.equal(done, false, 'the phone alone does not let the call go on');
    fake.attach(CHROME, 'chrome');
    assert.equal(await call, null, 'the tool runs');
    assert.deepEqual(fake.timedOut, []);
  });

  test('a wait that runs out names Safari and says how to reach the phone; the next call does not wait', async () => {
    const fake = bridgeWith(entry(PHONE, 'android'));
    const gate = createWakeGate({ bridge: fake.bridge, agentScope: scope(), waitMs: 30, pollMs: 5 });
    const failed = await gate('read_page', {}, {});
    assert.equal(failed?.isError, true);
    assert.match(textOf(failed), /FSB in Safari \(safari-b25e9d04\)/);
    assert.ok(textOf(failed).includes(PHONE_ONLY_HINT), textOf(failed));
    assert.deepEqual(fake.timedOut, [SAFARI]);

    const again = await gate('read_page', {}, {});
    assert.match(textOf(again), /An earlier call already waited for it/);
    assert.ok(textOf(again).includes(PHONE_ONLY_HINT));

    // With no phone there, the usual words are left as they are.
    const alone = createWakeGate({ bridge: bridgeWith().bridge, agentScope: scope(), waitMs: 30, pollMs: 5 });
    assert.equal(textOf(await alone('read_page', {}, {})).includes(PHONE_ONLY_HINT), false);
  });

  test('pair_phone is not behind the wait', async () => {
    const { bridge, timedOut } = bridgeWith();
    const { server } = createRuntime({ bridge, agentScope: scope(), wakeWaitMs: 30 });
    const tools = (server as unknown as {
      _registeredTools: Record<string, { handler: (args: unknown, extra: unknown) => Promise<Record<string, unknown>> }>;
    })._registeredTools;
    // A browser tool waits, and is answered by the gate.
    assert.match(textOf(await tools.read_page.handler({}, {})), /asleep or closed/);
    assert.deepEqual(timedOut, [SAFARI]);
    // This one answers for itself. The bridge here can serve no phone, so the answer is its own failure.
    const paired = await tools.pair_phone.handler({ mode: 'usb' }, {}).then(textOf, (error: unknown) => String(error));
    assert.doesNotMatch(paired, /asleep or closed/);
  });
});
