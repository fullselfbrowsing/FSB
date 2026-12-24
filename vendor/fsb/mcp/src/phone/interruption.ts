/**
 * A phone's protected-session interruption (FSB for Android, quick task
 * 261216-j18). This file is ours, not upstream's: bridge.ts and errors.ts call
 * it from a few lines each, recorded in vendor/fsb/UPSTREAM.md.
 *
 * With the owner's "Allow agent to wake phone" on, the phone wakes for an
 * agent's call, keeps a touch-to-lock layer up while the agent works, and locks
 * itself again when anything interrupts the agent. It then tells the agent in
 * a fixed shape: on the call that was in flight, or, when none was, in one
 * `device:interruption` frame of its own. That is the one frame a phone sends
 * besides answers and its ping, and the bridge takes it only from the socket a
 * phone's slot currently holds.
 *
 * The frame names the agent whose session it was (`agent`), so the alert is
 * kept per phone and per agent and given back once, as the answer to that
 * agent's next call to that phone. Only `status: "interrupted"` is kept: a clean
 * end is reported on the call that ends it. The store is memory only. A server
 * restart drops the phone's socket too, and the phone sends the alert again
 * each time it authenticates, until its owner taps Resume agent.
 *
 * Nothing here carries a touch, a credential or anything read from a screen:
 * the keys are fixed and every one is checked.
 */

export const INTERRUPTION_FRAME = 'device:interruption';

/** The reasons that need the owner's Resume agent (SessionEnd.kt, Reason.Kind.INTERRUPTION). */
const INTERRUPTIONS: readonly string[] = [
  'unexpected_touch',
  'gesture_required',
  'approval_required',
  'connection_lost',
  'another_agent',
  'protection_unavailable',
  'screen_off',
  'service_restart',
];

/** Every Reason wire name in SessionEnd.kt: the interruptions, the clean ends and the unlock that never came. */
export const INTERRUPTION_REASONS: readonly string[] = Object.freeze([
  ...INTERRUPTIONS,
  'idle_timeout',
  'task_complete',
  'task_failed',
  'authentication_timeout',
]);

const LOCK_NOT_CONFIRMED = 'lock_not_confirmed';
/** The hub's minted agent ids are 32 hex characters; a caller may name its own within this shape (C3). */
const AGENT = /^[A-Za-z0-9_-]{1,64}$/;
const KEYS: ReadonlySet<string> = new Set(['status', 'reason', 'device_locked', 'resume_required', 'lock_error', 'at', 'agent']);
const REQUIRED = ['status', 'reason', 'device_locked', 'resume_required', 'at', 'agent'] as const;
const MAX_AGENTS = 16;
const MAX_DEVICES = 64;
const MAX_TAKEN = 64;

/**
 * The phone's words for every code a protected session answers with, equal to
 * android/.../act/ResultWords.kt (phone-interruption.test.ts reads both).
 */
export const SESSION_WORDS: Readonly<Record<string, { why: string; next: string }>> = Object.freeze({
  phone_asleep: {
    why: 'The phone is asleep or locked. Only an app launch or a fresh screen read wakes it, and this call is neither, so it did not run.',
    next: 'Call get_page_snapshot or open_tab to wake the phone, then send this call again with a ref from the new snapshot. If it does not wake, ask the owner to unlock it.',
  },
  phone_waking: {
    why: 'The phone is waking for another call, or locking again after a protected session, so it takes no other call yet.',
    next: 'Wait about 20 seconds, then call get_page_snapshot once. Do not retry in a loop.',
  },
  unexpected_touch: {
    why: "Someone touched the phone while the agent was working, so FSB stopped the agent's session and locked the phone.",
    next: 'Do not retry. Tell the user; the owner unlocks the phone and taps Resume agent in the FSB app before the phone takes another call.',
  },
  gesture_required: {
    why: 'This call needed a raw touch gesture, which a protected session never sends, so FSB stopped the session and locked the phone.',
    next: 'Do not retry the same call. Tell the user; the owner unlocks the phone and taps Resume agent in the FSB app, then act through refs from get_page_snapshot, which need no gesture.',
  },
  approval_required: {
    why: "This call needed the owner's approval on the phone, so FSB stopped the protected session and locked the phone before showing any approval.",
    next: 'Do not retry yet. Tell the user; the owner unlocks the phone and taps Resume agent in the FSB app, and then the call can be sent again for the owner to approve.',
  },
  connection_lost: {
    why: 'The connection to this computer dropped during a protected session, so FSB stopped the session and locked the phone.',
    next: 'Do not retry. Tell the user; the owner unlocks the phone and taps Resume agent in the FSB app, then call list_browsers to check the phone is connected.',
  },
  another_agent: {
    why: "Another agent sent a call while this agent's protected session was running, so FSB stopped the session and locked the phone.",
    next: 'Do not retry. Tell the user; the owner unlocks the phone and taps Resume agent in the FSB app before the phone takes another call.',
  },
  protection_unavailable: {
    why: 'FSB could not keep its touch-to-lock layer on the screen, so it stopped the protected session and locked the phone.',
    next: 'Do not retry. Tell the user; the owner unlocks the phone and taps Resume agent in the FSB app before the phone takes another call.',
  },
  screen_off: {
    why: 'The screen turned off during a protected session, so FSB stopped the session and locked the phone.',
    next: 'Do not retry. Tell the user; the owner unlocks the phone and taps Resume agent in the FSB app before the phone takes another call.',
  },
  service_restart: {
    why: 'FSB restarted during a protected session, so it locked the phone before taking any call.',
    next: 'Do not retry. Tell the user; the owner unlocks the phone and taps Resume agent in the FSB app before the phone takes another call.',
  },
  idle_timeout: {
    why: 'The agent sent nothing for 60 seconds, so FSB ended the protected session and locked the phone again.',
    next: 'Send the call again: FSB wakes the phone for it if the setting allows, and the owner may need to unlock it.',
  },
  authentication_timeout: {
    why: 'Nobody unlocked the phone within 20 seconds, so FSB locked it again and the call did not run.',
    next: 'Ask the user to unlock the phone or to be ready to, then send the call again. Do not retry in a loop.',
  },
  lock_not_confirmed: {
    why: "FSB asked the phone to lock but could not confirm that it locked, so the phone may still be unlocked and the agent's calls are held.",
    next: 'Do not retry. Tell the user the phone may be unlocked; the owner checks it and taps Resume agent in the FSB app.',
  },
});

export interface Interruption {
  status: 'interrupted' | 'locked';
  reason: string;
  device_locked: boolean;
  resume_required: boolean;
  lock_error?: 'lock_not_confirmed';
  at: number;
  agent: string;
}

/** Per phone, per agent: the interruption kept for that agent's next call. */
const kept = new Map<string, Map<string, Interruption>>();
/** Per phone, per agent: the newest `at` already given back, so a resend after a re-auth is not kept again. */
const taken = new Map<string, Map<string, number>>();

function own(record: Record<string, unknown>, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(record, key);
}

/**
 * The frame's payload when it is exactly the phone's fixed shape, else null.
 * The rules are SessionEnd.kt's: `device_locked` is true exactly when there is
 * no `lock_error`; `interrupted` always needs Resume, and with a clean or
 * unlock reason it is an end whose lock was not confirmed; `locked` is a clean
 * or unlock end whose lock was confirmed.
 */
export function parseInterruption(payload: unknown): Interruption | null {
  if (payload === null || typeof payload !== 'object' || Array.isArray(payload)) return null;
  const record = payload as Record<string, unknown>;
  if (Object.keys(record).some((key) => !KEYS.has(key))) return null;
  if (REQUIRED.some((key) => !own(record, key))) return null;
  const { status, reason, device_locked: deviceLocked, resume_required: resumeRequired, at, agent } = record;
  if (status !== 'interrupted' && status !== 'locked') return null;
  if (typeof reason !== 'string' || !INTERRUPTION_REASONS.includes(reason)) return null;
  if (typeof deviceLocked !== 'boolean' || typeof resumeRequired !== 'boolean') return null;
  const lockError = own(record, 'lock_error');
  if (lockError && record.lock_error !== LOCK_NOT_CONFIRMED) return null;
  if (typeof at !== 'number' || !Number.isFinite(at) || at <= 0) return null;
  if (typeof agent !== 'string' || !AGENT.test(agent)) return null;
  // A confirmed lock and an unconfirmed one are told apart by both keys at once.
  if (deviceLocked === lockError) return null;
  const interruption = INTERRUPTIONS.includes(reason);
  if (status === 'interrupted') {
    if (!resumeRequired) return null;
    if (!interruption && !lockError) return null;
  } else if (interruption || !deviceLocked || resumeRequired || lockError) {
    return null;
  }
  const parsed: Interruption = {
    status,
    reason,
    device_locked: deviceLocked,
    resume_required: resumeRequired,
    at,
    agent,
  };
  if (lockError) parsed.lock_error = LOCK_NOT_CONFIRMED;
  return parsed;
}

/** Keeps at most [limit] entries, the oldest dropped first. */
function bound<K, V>(map: Map<K, V>, limit: number): void {
  while (map.size > limit) {
    const oldest = map.keys().next();
    if (oldest.done) return;
    map.delete(oldest.value);
  }
}

/** A map inside [outer] for [key], made and kept newest when it is new. */
function inner<V>(outer: Map<string, Map<string, V>>, key: string): Map<string, V> {
  let found = outer.get(key);
  if (!found) {
    found = new Map();
    outer.set(key, found);
    bound(outer, MAX_DEVICES);
  }
  return found;
}

/**
 * A `device:interruption` frame's payload from the phone [deviceId]. True when
 * it was kept for its agent: an interrupted session the agent has not been
 * given yet, newer than the one already kept.
 */
export function noteInterruption(deviceId: string, payload: unknown): boolean {
  if (typeof deviceId !== 'string' || deviceId.length === 0) return false;
  const parsed = parseInterruption(payload);
  // A clean end is reported on the call that ends it, and is never kept (C10).
  if (parsed === null || parsed.status !== 'interrupted') return false;
  const given = taken.get(deviceId)?.get(parsed.agent);
  if (given !== undefined && given >= parsed.at) return false;
  const current = kept.get(deviceId)?.get(parsed.agent);
  if (current !== undefined && current.at >= parsed.at) return false;
  const agents = inner(kept, deviceId);
  agents.delete(parsed.agent);
  agents.set(parsed.agent, parsed);
  bound(agents, MAX_AGENTS);
  return true;
}

/** Whether an interruption is kept for [agentId] on the phone [deviceId]. */
export function hasInterruption(deviceId: string, agentId: string): boolean {
  return kept.get(deviceId)?.has(agentId) === true;
}

/**
 * The answer to [agentId]'s call of [type] to the phone [deviceId] when an
 * interruption is kept for it: given once, then forgotten. The phone question
 * list_browsers asks never takes it, and leaves it for the agent's next call.
 */
export function takeInterruption(deviceId: string, agentId: string, type: unknown): Record<string, unknown> | null {
  if (type === 'mcp:get-diagnostics') return null;
  const agents = kept.get(deviceId);
  const found = agents?.get(agentId);
  if (!agents || !found) return null;
  agents.delete(agentId);
  if (agents.size === 0) kept.delete(deviceId);
  const given = inner(taken, deviceId);
  given.delete(agentId);
  given.set(agentId, found.at);
  bound(given, MAX_TAKEN);
  return interruptionResult(found);
}

/** The tool result for an interruption: never a success, with the phone's words and the fixed keys. */
export function interruptionResult(i: Interruption): Record<string, unknown> {
  const code = i.lock_error ?? i.reason;
  const words = SESSION_WORDS[code];
  const result: Record<string, unknown> = {
    success: false,
    errorCode: code,
    error: words?.why ?? '',
    recoveryHint: words?.next ?? '',
    status: i.status,
    reason: i.reason,
    device_locked: i.device_locked,
    resume_required: i.resume_required,
  };
  if (i.lock_error) result.lock_error = i.lock_error;
  return result;
}

/** The fixed keys of a session status, in order, or null when [record] is not one. */
function sessionFields(record: Record<string, unknown>): Record<string, unknown> | null {
  const { status, reason, device_locked: deviceLocked, resume_required: resumeRequired } = record;
  if (status !== 'interrupted' && status !== 'locked') return null;
  if (typeof reason !== 'string' || !INTERRUPTION_REASONS.includes(reason)) return null;
  if (typeof resumeRequired !== 'boolean' || typeof deviceLocked !== 'boolean') return null;
  const fields: Record<string, unknown> = { status, reason, device_locked: deviceLocked, resume_required: resumeRequired };
  if (record.lock_error === LOCK_NOT_CONFIRMED) fields.lock_error = LOCK_NOT_CONFIRMED;
  return fields;
}

/**
 * The JSON a failed result's text ends with when it carries a protected
 * session's status (C4), so the agent reads the fixed keys and not only the
 * words. A task end keeps its own `status` and nests the session's under
 * `protected_session` (C5); that one is read when the top level is not a
 * session status, and its tail keeps the nesting. Null otherwise.
 */
export function protectedSessionTail(result: Record<string, unknown> | null | undefined): string | null {
  if (!result || typeof result !== 'object') return null;
  const top = sessionFields(result);
  if (top) return JSON.stringify(top);
  const nested = result.protected_session;
  if (nested === null || typeof nested !== 'object' || Array.isArray(nested)) return null;
  const session = sessionFields(nested as Record<string, unknown>);
  return session ? JSON.stringify({ protected_session: session }) : null;
}

/** Forgets every kept and given interruption. Tests only. */
export function resetInterruptions(): void {
  kept.clear();
  taken.clear();
}
