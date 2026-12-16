// Waiting for a sleeping Safari.
//
// Safari ends an idle extension's background worker within a minute of each
// wake. FSB in Safari keeps an alarm that wakes it again about every 30
// seconds while a hub is up, and every minute while none is, so it is often
// away for a few seconds to a minute when an agent's call arrives. A call that
// needs such a Safari waits for it here, before the tool runs, instead of
// failing at once.
//
// The wait happens before a tool's own checks and before the task queue, so a
// sleeping Safari never holds up calls to another browser. Only a Safari seen
// within the last day is waited for. If one does not come back in time, calls
// for it fail at once until it is seen again: a closed Safari costs one wait,
// not one per call.
//
// A Safari the hub has turned away since it was last seen is not asleep: it
// woke and the hub would not take it, most often because another FSB for
// Safari install holds the one Safari slot. It is not waited for, and a wait
// already running ends when the refusal comes in. The call then goes on to the
// tool, whose routing reports the refusal.

import type { WebSocketBridge } from './bridge.js';
import type { AgentScope } from './agent-scope.js';
import type { BrowserKind, BrowserRosterEntry } from './types.js';
import { mapFSBError } from './errors.js';
import { isBrowserKind, normalizeBrowserName } from './browser-routing.js';

/** How long a call waits by default. Many clients give a call about a minute. */
export const DEFAULT_WAKE_WAIT_MS = 55_000;
const WAKE_POLL_MS = 250;
const WAKE_PROGRESS_MS = 10_000;

// Tools that never reach a browser answer at once, Safari asleep or not.
const TOOLS_THAT_NEVER_WAIT = new Set(['list_browsers']);

/** A sleeping browser as the bridge reports it. */
export interface SleepingBrowserView {
  key: string;
  kind: BrowserKind;
  lastSeenAt: number;
  wakeTimedOut: boolean;
}

/** The sleeping browser a call needs, if it needs one. */
export interface WakeTarget {
  browser: string;
  lastSeenAt: number;
  // The call names this browser, its tab or its session. False when nothing
  // ties it to one and nothing is attached: it goes wherever FSB is.
  tied: boolean;
  // A wait for it already ran out: fail at once.
  wakeTimedOut: boolean;
}

type ToolExtra = {
  signal?: AbortSignal;
  _meta?: { progressToken?: unknown };
  sendNotification?: (notification: Record<string, unknown>) => Promise<void>;
};

function rosterOf(bridge: WebSocketBridge): BrowserRosterEntry[] | null {
  const roster = (bridge as { browserRoster?: unknown }).browserRoster;
  return Array.isArray(roster) ? roster as BrowserRosterEntry[] : null;
}

/**
 * When the hub last turned a Safari away, or 0 when no refusal of a Safari
 * holds. The bridge ages its refusals itself. A refusal names a kind, not an
 * install (a socket turned away is never given a key), so a Safari refusal
 * counts for every Safari, as in agent-bridge.ts refusalReasonFor: the hub
 * attaches one Safari install at a time. One for another install being
 * attached counts only while a Safari is: once that install has left, the
 * refused one can attach the next time it wakes. Never throws.
 */
function lastSafariRefusalAt(bridge: WebSocketBridge): number {
  try {
    const refused = (bridge as { refusedBrowsers?: unknown }).refusedBrowsers;
    if (!Array.isArray(refused)) return 0;
    const safariAttached = (rosterOf(bridge) ?? []).some((entry) => entry?.kind === 'safari');
    let latest = 0;
    for (const refusal of refused) {
      if (!refusal || typeof refusal !== 'object') continue;
      const { kind, reason, at } = refusal as { kind?: unknown; reason?: unknown; at?: unknown };
      if (kind !== 'safari' || typeof at !== 'number' || !Number.isFinite(at) || at <= latest) continue;
      if (reason === 'another_extension_attached' && !safariAttached) continue;
      latest = at;
    }
    return latest;
  } catch {
    return 0;
  }
}

/**
 * The sleeping Safari browsers the bridge knows of, newest first. A Safari
 * turned away since it was last seen is left out: it woke and was refused,
 * and list_browsers lists the refusal under notConnected. A refusal from
 * before it was last seen did not stop it, so it still counts as asleep.
 * Never throws.
 */
export function sleepingBrowsersOf(bridge: WebSocketBridge): SleepingBrowserView[] {
  try {
    const sleeping = (bridge as { sleepingBrowsers?: unknown }).sleepingBrowsers;
    if (!Array.isArray(sleeping)) return [];
    const entries = sleeping.filter((entry): entry is SleepingBrowserView => Boolean(entry)
      && typeof entry === 'object'
      && typeof (entry as SleepingBrowserView).key === 'string'
      && (entry as SleepingBrowserView).kind === 'safari'
      && typeof (entry as SleepingBrowserView).lastSeenAt === 'number');
    if (entries.length === 0) return entries;
    const refusedAt = lastSafariRefusalAt(bridge);
    return entries.filter((entry) => entry.lastSeenAt > refusedAt);
  } catch {
    return [];
  }
}

function tabIdOf(args: Record<string, unknown>): number | null {
  for (const name of ['tab_id', 'tabId', 'target_tab_id']) {
    const value = args[name];
    if (typeof value === 'number' && Number.isFinite(value)) return value;
  }
  return null;
}

/**
 * The browser a call is tied to, as the routing would choose it, or null when
 * nothing ties it to one: what it names, the browser its tab was seen in,
 * where the session is, then where its client was told to start.
 */
function tiedBrowser(agentScope: AgentScope, args: Record<string, unknown>): string | null {
  const named = normalizeBrowserName(args.browser);
  if (named) return named;
  if (typeof agentScope.browserSession !== 'function') return null;
  const session = agentScope.browserSession();
  const current = normalizeBrowserName(session.current);
  const tabId = tabIdOf(args);
  if (tabId !== null) {
    const seenIn = [...new Set(session.seenIn(tabId))];
    if (seenIn.length === 1) return seenIn[0];
    if (seenIn.length > 1) return current && seenIn.includes(current) ? current : null;
  }
  return current ?? normalizeBrowserName(session.configured);
}

/**
 * The sleeping Safari this call needs, or null when it needs none: it is tied
 * to a browser that is attached or is not a Safari FSB has seen go quiet, or
 * nothing ties it and a browser is attached for it to go to. A Safari the hub
 * has turned away since it was last seen is not asleep (sleepingBrowsersOf
 * leaves it out), so a call tied to it goes on and its routing reports why.
 */
export function wakeTargetFor(
  bridge: WebSocketBridge,
  agentScope: AgentScope,
  args: Record<string, unknown> = {},
): WakeTarget | null {
  const roster = rosterOf(bridge);
  // An older hub reports no roster but may well have a browser, and it
  // serves only that one: the call goes to it.
  if (roster === null && bridge.isConnected) return null;
  const attached = new Set((roster ?? []).map((entry) => entry.key));
  const tied = tiedBrowser(agentScope, args);

  if (tied) {
    if (attached.has(tied)) return null;
    let key: string | null = tied;
    if (isBrowserKind(tied)) {
      if (tied !== 'safari') return null;
      // "safari" while one is attached goes to it.
      if ((roster ?? []).some((entry) => entry.kind === 'safari')) return null;
      const current = typeof agentScope.browserSession === 'function'
        ? normalizeBrowserName(agentScope.browserSession().current)
        : null;
      key = current && current.startsWith('safari-') ? current : null;
    } else if (!tied.startsWith('safari-')) {
      return null;
    }
    const sleeping = sleepingBrowsersOf(bridge);
    const entry = key ? sleeping.find((candidate) => candidate.key === key) : sleeping[0];
    return entry
      ? { browser: entry.key, lastSeenAt: entry.lastSeenAt, tied: true, wakeTimedOut: entry.wakeTimedOut === true }
      : null;
  }

  // Nothing ties the call: it goes to the default browser, if one is here.
  if (attached.size > 0) return null;
  const latest = sleepingBrowsersOf(bridge)[0];
  return latest
    ? { browser: latest.key, lastSeenAt: latest.lastSeenAt, tied: false, wakeTimedOut: latest.wakeTimedOut === true }
    : null;
}

function isAttached(bridge: WebSocketBridge, browser: string): boolean {
  // Behind an older hub, which names no browser, any browser that attaches is
  // the one it serves.
  if (rosterOf(bridge) === null) return bridge.isConnected === true;
  return typeof bridge.isConnectedTo === 'function' ? bridge.isConnectedTo(browser) : false;
}

function pause(ms: number, signal: AbortSignal | undefined): Promise<void> {
  return new Promise((resolve) => {
    const timer = setTimeout(done, ms);
    timer.unref?.();
    function done(): void {
      clearTimeout(timer);
      signal?.removeEventListener('abort', done);
      resolve();
    }
    signal?.addEventListener('abort', done, { once: true });
  });
}

/**
 * Wait until a browser is attached. Polls the roster, which a relay hears
 * from its hub as soon as the browser attaches there. When `refused` is
 * given and returns true, the wait ends with 'refused': the browser woke and
 * the hub would not take it, so waiting longer cannot help.
 */
export async function waitForBrowser(
  bridge: WebSocketBridge,
  browser: string,
  options: {
    timeoutMs: number;
    pollMs?: number;
    signal?: AbortSignal;
    onProgress?: (elapsedMs: number) => void;
    progressMs?: number;
    refused?: () => boolean;
  },
): Promise<'attached' | 'timeout' | 'aborted' | 'refused'> {
  const started = Date.now();
  const deadline = started + Math.max(0, options.timeoutMs);
  const pollMs = Math.max(1, options.pollMs ?? WAKE_POLL_MS);
  const progressMs = Math.max(1, options.progressMs ?? WAKE_PROGRESS_MS);
  let nextProgress = started + progressMs;
  for (;;) {
    if (options.signal?.aborted) return 'aborted';
    if (isAttached(bridge, browser)) return 'attached';
    if (options.refused?.()) return 'refused';
    const now = Date.now();
    if (now >= deadline) return 'timeout';
    if (options.onProgress && now >= nextProgress) {
      options.onProgress(now - started);
      nextProgress += progressMs;
    }
    await pause(Math.min(pollMs, deadline - now), options.signal);
  }
}

/** The failure a call gets when the Safari it needs did not wake. */
export function sleepingSafariFailure(
  bridge: WebSocketBridge,
  target: WakeTarget,
  waitedMs: number,
): Record<string, unknown> {
  const connectedBrowsers = (rosterOf(bridge) ?? []).map((entry) => entry.key);
  return {
    success: false,
    ...(target.tied
      ? { error: 'browser_not_connected', code: 'BROWSER_NOT_CONNECTED', errorCode: 'BROWSER_NOT_CONNECTED' }
      : { error: 'extension_not_connected' }),
    browser: target.browser,
    connectedBrowsers,
    safariAsleep: true,
    waitedMs,
    lastSeenAt: new Date(target.lastSeenAt).toISOString(),
  };
}

function sendWaitProgress(extra: ToolExtra | undefined, browser: string, elapsedMs: number, waitMs: number): void {
  const progressToken = extra?._meta?.progressToken;
  if ((typeof progressToken !== 'string' && typeof progressToken !== 'number')
    || typeof extra?.sendNotification !== 'function') return;
  extra.sendNotification({
    method: 'notifications/progress',
    params: {
      progressToken,
      progress: Math.round(elapsedMs / 1000),
      total: Math.round(waitMs / 1000),
      message: `Waiting for FSB in Safari (${browser}) to wake`,
    },
  }).catch(() => {});
}

/**
 * The hook annotateTools runs before each tool. It returns the tool's result
 * when the call cannot go on (the Safari it needs did not wake, or the call
 * was cancelled while waiting), and null to let the tool run. A Safari the hub
 * turns away during the wait ends the wait and lets the tool run, so its
 * routing reports the refusal; it is not marked as having failed to wake.
 */
export function createWakeGate(options: {
  bridge: WebSocketBridge;
  agentScope: AgentScope;
  waitMs: number;
  // Tests shorten these.
  pollMs?: number;
  progressMs?: number;
}): (tool: string, args: unknown, extra: unknown) => Promise<Record<string, unknown> | null> {
  const { bridge, agentScope, waitMs } = options;
  return async (tool, args, extra) => {
    if (TOOLS_THAT_NEVER_WAIT.has(tool) || waitMs <= 0) return null;
    const callArgs = args && typeof args === 'object' && !Array.isArray(args) ? args as Record<string, unknown> : {};
    let target: WakeTarget | null;
    try {
      target = wakeTargetFor(bridge, agentScope, callArgs);
    } catch {
      return null;
    }
    if (!target) return null;
    const toolExtra = extra && typeof extra === 'object' ? extra as ToolExtra : undefined;

    let waitedMs = 0;
    if (!target.wakeTimedOut) {
      console.error(`[FSB MCP] ${tool}: waiting up to ${Math.round(waitMs / 1000)}s for ${target.browser} to wake`);
      const started = Date.now();
      const outcome = await waitForBrowser(bridge, target.browser, {
        timeoutMs: waitMs,
        pollMs: options.pollMs,
        progressMs: options.progressMs,
        signal: toolExtra?.signal,
        onProgress: (elapsedMs) => sendWaitProgress(toolExtra, target.browser, elapsedMs, waitMs),
        refused: () => lastSafariRefusalAt(bridge) >= target.lastSeenAt,
      });
      waitedMs = Date.now() - started;
      if (outcome === 'attached') return null;
      if (outcome === 'refused') {
        console.error(`[FSB MCP] ${tool}: ${target.browser} was turned away by the bridge; not waiting for it`);
        return null;
      }
      if (outcome === 'aborted') {
        return {
          isError: true,
          content: [{ type: 'text', text: `Cancelled while waiting for FSB in Safari (${target.browser}) to wake.` }],
        };
      }
      if (typeof (bridge as { noteWakeTimedOut?: unknown }).noteWakeTimedOut === 'function') {
        bridge.noteWakeTimedOut(target.browser);
      }
    }
    return mapFSBError(sleepingSafariFailure(bridge, target, waitedMs)) as unknown as Record<string, unknown>;
  };
}
