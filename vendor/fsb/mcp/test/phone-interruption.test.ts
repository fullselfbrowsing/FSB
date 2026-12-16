import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { beforeEach, describe, test } from 'node:test';
import { mapFSBError } from '../src/errors.js';
import {
  INTERRUPTION_FRAME,
  INTERRUPTION_REASONS,
  SESSION_WORDS,
  hasInterruption,
  interruptionResult,
  noteInterruption,
  parseInterruption,
  protectedSessionTail,
  resetInterruptions,
  takeInterruption,
  type Interruption,
} from '../src/phone/interruption.js';

// Quick task 261216-j18. A phone with "Allow agent to wake phone" on locks
// itself when something interrupts the agent's protected session and says so:
// on the call in flight, or in its one frame of its own, device:interruption.
// The server keeps that frame for the agent it names and gives it back once, as
// the answer to that agent's next call. These are the unit tests of the module;
// phone-slot.test.ts drives the same thing through a real hub.

const TABLE = new URL(
  '../../../../android/app/src/main/java/com/fullselfbrowsing/phone/act/ResultWords.kt',
  import.meta.url,
);
const SESSION_END = new URL(
  '../../../../android/app/src/main/java/com/fullselfbrowsing/phone/session/SessionEnd.kt',
  import.meta.url,
);
// The same pattern phone-refusal-words.test.ts reads the phone's table with.
const LITERAL = '"((?:[^"\\\\]|\\\\.)*)"';
const ENTRY = new RegExp(`"([A-Za-z][A-Za-z_-]*)" to Words\\(\\s*${LITERAL},\\s*${LITERAL},?\\s*\\)`, 'g');

function kotlinString(raw: string): string {
  return raw.replace(/\\(.)/g, (_, char: string) => char);
}

const DEVICE = 'device-one';
const OTHER_DEVICE = 'device-two';
const AGENT = '0123456789abcdef0123456789abcdef';
const OTHER_AGENT = 'agent-fedcba9876543210';
const INTERRUPTIONS = [
  'unexpected_touch', 'gesture_required', 'approval_required', 'connection_lost',
  'another_agent', 'protection_unavailable', 'screen_off', 'service_restart',
];
const CLEAN_OR_UNLOCK = ['idle_timeout', 'task_complete', 'task_failed', 'authentication_timeout'];

/** The phone's frame payload for an interruption whose lock it confirmed. */
function interrupted(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    status: 'interrupted',
    reason: 'unexpected_touch',
    device_locked: true,
    resume_required: true,
    at: 1_765_000_000_000,
    agent: AGENT,
    ...overrides,
  };
}

/** A clean end whose lock the phone confirmed. */
function locked(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    status: 'locked',
    reason: 'authentication_timeout',
    device_locked: true,
    resume_required: false,
    at: 1_765_000_000_000,
    agent: AGENT,
    ...overrides,
  };
}

/** A clean end whose lock the phone could not confirm: an interruption, with lock_error. */
function unconfirmed(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    status: 'interrupted',
    reason: 'task_complete',
    device_locked: false,
    resume_required: true,
    lock_error: 'lock_not_confirmed',
    at: 1_765_000_000_000,
    agent: AGENT,
    ...overrides,
  };
}

function textOf(result: Record<string, unknown>): string {
  return mapFSBError(result).content[0].text;
}

describe('a phone interruption, parsed', () => {
  beforeEach(() => resetInterruptions());

  test('the frame type and the twelve reasons are the phone\'s', () => {
    assert.equal(INTERRUPTION_FRAME, 'device:interruption');
    const source = readFileSync(SESSION_END, 'utf8');
    assert.ok(source.includes('const val FRAME = "device:interruption"'));
    const wires = [...source.matchAll(/^\s+[A-Z_]+\("([a-z_]+)", Kind\.[A-Z]+\)[,;]?$/gm)].map((match) => match[1]);
    assert.equal(wires.length, 12);
    assert.deepEqual([...INTERRUPTION_REASONS].sort(), [...wires].sort());
    assert.deepEqual([...INTERRUPTION_REASONS].sort(), [...INTERRUPTIONS, ...CLEAN_OR_UNLOCK].sort());
  });

  test('every reason is accepted in a status its rules allow', () => {
    for (const reason of INTERRUPTIONS) {
      assert.ok(parseInterruption(interrupted({ reason })), reason);
      // An interruption whose lock was not confirmed.
      assert.ok(parseInterruption(interrupted({ reason, device_locked: false, lock_error: 'lock_not_confirmed' })), reason);
    }
    for (const reason of CLEAN_OR_UNLOCK) {
      assert.ok(parseInterruption(locked({ reason })), reason);
      assert.ok(parseInterruption(unconfirmed({ reason })), reason);
    }
  });

  test('the plain interrupted and locked shapes read back as they are', () => {
    assert.deepEqual(parseInterruption(interrupted()), interrupted());
    assert.deepEqual(parseInterruption(locked()), locked());
    assert.deepEqual(parseInterruption(unconfirmed()), unconfirmed());
  });

  test('an unknown key, a missing key or a flag that is not a boolean is refused', () => {
    assert.equal(parseInterruption(interrupted({ x: 1 })), null);
    assert.equal(parseInterruption(interrupted({ touch: { x: 10, y: 20 } })), null);
    assert.equal(parseInterruption(JSON.parse('{"__proto__":{"status":"interrupted"}}')), null);
    for (const key of ['status', 'reason', 'device_locked', 'resume_required', 'at', 'agent']) {
      const payload = interrupted();
      delete payload[key];
      assert.equal(parseInterruption(payload), null, key);
    }
    for (const flag of ['device_locked', 'resume_required']) {
      for (const value of ['true', 1, null, undefined]) {
        assert.equal(parseInterruption(interrupted({ [flag]: value })), null, `${flag}=${String(value)}`);
      }
    }
    for (const notAnObject of [null, undefined, 'interrupted', 7, [interrupted()]]) {
      assert.equal(parseInterruption(notAnObject), null);
    }
  });

  test('a status that its keys contradict is refused', () => {
    // interrupted always needs Resume.
    assert.equal(parseInterruption(interrupted({ resume_required: false })), null);
    // interrupted with a clean or unlock reason is only an end whose lock was not confirmed.
    for (const reason of CLEAN_OR_UNLOCK) {
      assert.equal(parseInterruption(interrupted({ reason })), null, reason);
    }
    // locked is a confirmed clean or unlock end, with nothing to resume.
    assert.equal(parseInterruption(locked({ reason: 'unexpected_touch' })), null);
    assert.equal(parseInterruption(locked({ resume_required: true })), null);
    assert.equal(parseInterruption(locked({ lock_error: 'lock_not_confirmed' })), null);
    assert.equal(parseInterruption(locked({ device_locked: false })), null);
    // lock_error goes only with device_locked false, and device_locked false only with lock_error.
    assert.equal(parseInterruption(unconfirmed({ device_locked: true })), null);
    assert.equal(parseInterruption(interrupted({ device_locked: false })), null);
    assert.equal(parseInterruption(unconfirmed({ lock_error: 'not_confirmed' })), null);
    assert.equal(parseInterruption(unconfirmed({ lock_error: null })), null);
  });

  test('a bad agent, a bad time or a reason outside the twelve is refused', () => {
    for (const agent of ['', 'a'.repeat(65), 'agent one', 'agent/1', 'agent"1', 42, null]) {
      assert.equal(parseInterruption(interrupted({ agent })), null, String(agent));
    }
    assert.ok(parseInterruption(interrupted({ agent: 'a'.repeat(64) })));
    assert.ok(parseInterruption(interrupted({ agent: 'agent-01_AB' })));
    for (const at of [0, -1, Number.NaN, Number.POSITIVE_INFINITY, '1765000000000', null]) {
      assert.equal(parseInterruption(interrupted({ at })), null, String(at));
    }
    for (const reason of ['locked', 'paused', 'UNEXPECTED_TOUCH', '', 7]) {
      assert.equal(parseInterruption(interrupted({ reason })), null, String(reason));
    }
    assert.equal(parseInterruption(interrupted({ status: 'completed' })), null);
  });
});

describe('a phone interruption, kept and given back', () => {
  beforeEach(() => resetInterruptions());

  test('only an interrupted session is kept', () => {
    assert.equal(noteInterruption(DEVICE, locked()), false);
    assert.equal(hasInterruption(DEVICE, AGENT), false);
    assert.equal(noteInterruption(DEVICE, interrupted({ x: 1 })), false);
    assert.equal(noteInterruption('', interrupted()), false);
    assert.equal(noteInterruption(DEVICE, interrupted()), true);
    assert.equal(hasInterruption(DEVICE, AGENT), true);
    assert.equal(hasInterruption(OTHER_DEVICE, AGENT), false);
    assert.equal(hasInterruption(DEVICE, OTHER_AGENT), false);
  });

  test('an unconfirmed clean end is kept, and is given back as lock_not_confirmed', () => {
    assert.equal(noteInterruption(DEVICE, unconfirmed()), true);
    const owed = takeInterruption(DEVICE, AGENT, 'mcp:get-tabs');
    assert.ok(owed);
    assert.equal(owed.errorCode, 'lock_not_confirmed');
    assert.equal(owed.reason, 'task_complete');
    assert.equal(owed.lock_error, 'lock_not_confirmed');
    assert.equal(owed.device_locked, false);
  });

  test('a newer interruption replaces an older one, and an older or equal one is ignored', () => {
    assert.equal(noteInterruption(DEVICE, interrupted({ at: 2_000 })), true);
    assert.equal(noteInterruption(DEVICE, interrupted({ at: 1_000, reason: 'screen_off' })), false);
    assert.equal(noteInterruption(DEVICE, interrupted({ at: 2_000, reason: 'screen_off' })), false);
    assert.equal(noteInterruption(DEVICE, interrupted({ at: 3_000, reason: 'connection_lost' })), true);
    assert.equal(takeInterruption(DEVICE, AGENT, 'mcp:get-tabs')?.reason, 'connection_lost');
  });

  test('one already given back is not kept again when the phone resends it after a re-auth', () => {
    assert.equal(noteInterruption(DEVICE, interrupted({ at: 5_000 })), true);
    assert.ok(takeInterruption(DEVICE, AGENT, 'mcp:get-tabs'));
    assert.equal(noteInterruption(DEVICE, interrupted({ at: 5_000 })), false);
    assert.equal(hasInterruption(DEVICE, AGENT), false);
    // A later interruption of the same agent is a new one.
    assert.equal(noteInterruption(DEVICE, interrupted({ at: 6_000 })), true);
  });

  test('at most sixteen agents are kept per phone, the oldest dropped first', () => {
    const agents = Array.from({ length: 17 }, (_, index) => `agent-${index}`);
    agents.forEach((agent, index) => assert.equal(noteInterruption(DEVICE, interrupted({ agent, at: 1_000 + index })), true));
    assert.equal(hasInterruption(DEVICE, 'agent-0'), false);
    for (const agent of agents.slice(1)) assert.equal(hasInterruption(DEVICE, agent), true, agent);
  });

  test('it is given back once, then not again', () => {
    noteInterruption(DEVICE, interrupted());
    const first = takeInterruption(DEVICE, AGENT, 'mcp:execute-action');
    assert.ok(first);
    assert.equal(first.errorCode, 'unexpected_touch');
    assert.equal(takeInterruption(DEVICE, AGENT, 'mcp:execute-action'), null);
    assert.equal(hasInterruption(DEVICE, AGENT), false);
  });

  test('only the same phone and agent take it', () => {
    noteInterruption(DEVICE, interrupted());
    assert.equal(takeInterruption(OTHER_DEVICE, AGENT, 'mcp:get-tabs'), null);
    assert.equal(takeInterruption(DEVICE, OTHER_AGENT, 'mcp:get-tabs'), null);
    assert.equal(hasInterruption(DEVICE, AGENT), true);
    assert.ok(takeInterruption(DEVICE, AGENT, 'mcp:get-tabs'));
  });

  test('the phone question list_browsers asks never takes it, and leaves it in place', () => {
    noteInterruption(DEVICE, interrupted());
    assert.equal(takeInterruption(DEVICE, AGENT, 'mcp:get-diagnostics'), null);
    assert.equal(hasInterruption(DEVICE, AGENT), true);
    assert.ok(takeInterruption(DEVICE, AGENT, 'mcp:get-page-snapshot'));
  });
});

describe('a phone interruption, as the agent reads it', () => {
  beforeEach(() => resetInterruptions());

  test('the result is never a success, and carries the words and the fixed keys', () => {
    const touched = parseInterruption(interrupted()) as Interruption;
    const result = interruptionResult(touched);
    assert.deepEqual(result, {
      success: false,
      errorCode: 'unexpected_touch',
      error: SESSION_WORDS.unexpected_touch.why,
      recoveryHint: SESSION_WORDS.unexpected_touch.next,
      status: 'interrupted',
      reason: 'unexpected_touch',
      device_locked: true,
      resume_required: true,
    });
    const unsure = interruptionResult(parseInterruption(interrupted({ device_locked: false, lock_error: 'lock_not_confirmed' })) as Interruption);
    assert.equal(unsure.success, false);
    assert.equal(unsure.errorCode, 'lock_not_confirmed');
    assert.equal(unsure.error, SESSION_WORDS.lock_not_confirmed.why);
    assert.equal(unsure.recoveryHint, SESSION_WORDS.lock_not_confirmed.next);
    assert.equal(unsure.lock_error, 'lock_not_confirmed');
    // Every reason, kept or not, has words for the code it is answered with.
    for (const reason of INTERRUPTION_REASONS) {
      const code = reason === 'task_complete' || reason === 'task_failed' ? 'lock_not_confirmed' : reason;
      assert.ok(SESSION_WORDS[code], code);
    }
  });

  test('the formatted failure says why and what next, and ends with the fixed keys', () => {
    for (const payload of [interrupted(), interrupted({ reason: 'screen_off', device_locked: false, lock_error: 'lock_not_confirmed' }), unconfirmed()]) {
      const parsed = parseInterruption(payload) as Interruption;
      const result = interruptionResult(parsed);
      const words = SESSION_WORDS[result.errorCode as string];
      const text = textOf(result);
      assert.ok(text.includes(`Why: ${words.why}`), text);
      assert.ok(text.includes(`Next action: ${words.next}`), text);
      assert.ok(!text.includes('Raw error:'), text);
      const tail = JSON.parse(text.slice(text.lastIndexOf('\n') + 1)) as Record<string, unknown>;
      assert.equal(tail.status, 'interrupted');
      assert.equal(tail.reason, parsed.reason);
      assert.equal(tail.device_locked, parsed.device_locked);
      assert.equal(tail.resume_required, true);
      assert.equal(tail.lock_error, parsed.lock_error);
      assert.ok(text.includes('"resume_required":true'), text);
      // Only the fixed keys: never the agent's id, the time, or anything the phone did not send.
      assert.deepEqual(Object.keys(tail), Object.keys(parsed).filter((key) => key !== 'at' && key !== 'agent'));
    }
    // The plan's own example, as the agent reads it after the words.
    const text = textOf(interruptionResult(parseInterruption(interrupted()) as Interruption));
    assert.ok(text.endsWith('\n\n{"status":"interrupted","reason":"unexpected_touch","device_locked":true,"resume_required":true}'), text);
  });

  test('a timed-out unlock reads as locked, and nothing to resume', () => {
    const text = textOf({ success: false, errorCode: 'authentication_timeout', error: SESSION_WORDS.authentication_timeout.why, recoveryHint: SESSION_WORDS.authentication_timeout.next, ...locked() });
    assert.ok(text.endsWith('\n\n{"status":"locked","reason":"authentication_timeout","device_locked":true,"resume_required":false}'), text);
  });

  test('a task end keeps its own status and nests the session: a success shows it whole, an unconfirmed lock as its tail', () => {
    const session = { status: 'locked', reason: 'task_complete', device_locked: true, resume_required: false };
    const done = mapFSBError({ success: true, status: 'completed', tool: 'complete_task', protected_session: session });
    assert.equal(done.isError, undefined);
    assert.deepEqual(JSON.parse(done.content[0].text).protected_session, session);
    // Plan check W-E: the task's own status stays at the top level, so the nested session is what the tail reads.
    const unsure = { status: 'interrupted', reason: 'task_complete', device_locked: false, resume_required: true, lock_error: 'lock_not_confirmed' };
    const text = textOf({
      success: false,
      errorCode: 'lock_not_confirmed',
      error: SESSION_WORDS.lock_not_confirmed.why,
      recoveryHint: SESSION_WORDS.lock_not_confirmed.next,
      status: 'completed',
      tool: 'complete_task',
      protected_session: unsure,
    });
    assert.ok(text.includes(`Why: ${SESSION_WORDS.lock_not_confirmed.why}`), text);
    assert.ok(text.includes(`Next action: ${SESSION_WORDS.lock_not_confirmed.next}`), text);
    assert.ok(!text.includes('Raw error:'), text);
    assert.ok(text.endsWith(`\n\n${JSON.stringify({ protected_session: unsure })}`), text);
  });

  test('the tail is there only for a session status', () => {
    assert.equal(protectedSessionTail(null), null);
    assert.equal(protectedSessionTail(undefined), null);
    assert.equal(protectedSessionTail({ success: false, errorCode: 'locked' }), null);
    assert.equal(protectedSessionTail({ status: 'completed', reason: 'task_complete', resume_required: false, device_locked: true }), null);
    assert.equal(protectedSessionTail({ status: 'interrupted', reason: 'some_reason', resume_required: true, device_locked: true }), null);
    assert.equal(protectedSessionTail({ status: 'interrupted', reason: 'screen_off', resume_required: 'yes', device_locked: true }), null);
    assert.equal(protectedSessionTail({ status: 'completed', protected_session: 'locked' }), null);
    assert.equal(protectedSessionTail({ status: 'completed', protected_session: [locked()] }), null);
    // An unknown lock_error is not echoed.
    assert.equal(
      protectedSessionTail({ status: 'interrupted', reason: 'screen_off', device_locked: false, resume_required: true, lock_error: 'other' }),
      '{"status":"interrupted","reason":"screen_off","device_locked":false,"resume_required":true}',
    );
    // A failure with no session status reads exactly as before.
    const plain = textOf({ success: false, errorCode: 'phone_asleep', error: SESSION_WORDS.phone_asleep.why, recoveryHint: SESSION_WORDS.phone_asleep.next });
    assert.ok(!plain.includes('{'), plain);
  });

  test('the words are the phone\'s, for exactly the thirteen codes', () => {
    const source = readFileSync(TABLE, 'utf8');
    const phone = new Map([...source.matchAll(ENTRY)].map((match) => [
      match[1],
      { why: kotlinString(match[2]), next: kotlinString(match[3]) },
    ]));
    const codes = [
      'phone_asleep', 'phone_waking', ...INTERRUPTIONS,
      'idle_timeout', 'authentication_timeout', 'lock_not_confirmed',
    ];
    assert.equal(codes.length, 13);
    assert.deepEqual(Object.keys(SESSION_WORDS).sort(), [...codes].sort());
    for (const code of codes) {
      assert.deepEqual(phone.get(code), SESSION_WORDS[code], code);
    }
  });
});
