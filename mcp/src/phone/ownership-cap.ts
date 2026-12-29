import { readAgentCap, writeAgentCap } from './phone-auth.js';

const DEFAULT_CAP = 8;
const MIN_CAP = 1;
const MAX_CAP = 64;
/**
 * How long an agent may send a phone nothing before its place under the cap
 * may be given to a newcomer the cap would otherwise refuse. It is longer
 * than the longest call a phone serves, so an agent with a call in flight is
 * never counted as gone. An agent that lost its place this way is told so on
 * its next call and registers again.
 */
export const AGENT_IDLE_RELEASE_MS = 10 * 60_000;
const claimed = new Set<string>();

export type ClaimResult =
  | { ok: true; cap: number; active: number }
  | { ok: false; errorCode: 'AGENT_CAP_REACHED'; cap: number; active: number };

function clampCap(value: number): number {
  if (!Number.isFinite(value)) return DEFAULT_CAP;
  return Math.min(MAX_CAP, Math.max(MIN_CAP, Math.trunc(value)));
}

/** The cap the phone pairing file holds, or the default when it holds none. Reading creates nothing. */
function readCap(): number {
  const raw = readAgentCap();
  if (raw === null) return DEFAULT_CAP;
  return clampCap(raw);
}

export function setAgentCap(cap: number): number {
  const clamped = clampCap(cap);
  writeAgentCap(clamped);
  return clamped;
}

export function claimAgent(agentId: string): ClaimResult {
  const cap = readCap();
  if (claimed.has(agentId)) return { ok: true, cap, active: claimed.size };
  if (claimed.size >= cap) {
    return { ok: false, errorCode: 'AGENT_CAP_REACHED', cap, active: claimed.size };
  }
  claimed.add(agentId);
  return { ok: true, cap, active: claimed.size };
}

export function claimedAgentIds(): string[] {
  return [...claimed];
}

export function releaseAgent(agentId: string): void {
  claimed.delete(agentId);
}

export function resetAgentClaims(): void {
  claimed.clear();
}

export function passThroughTabs<T>(tabs: T): T {
  return tabs;
}
