// Phase 238: per-process agent_id minted via lazy agent:register round-trip.
// See .planning/phases/238-agentscope-bridge-wiring/238-CONTEXT.md D-01..D-04, D-12.
//
// Decisions honored:
//   D-01 per-process singleton lifetime (one AgentScope per MCP server process)
//   D-03 cached-promise race control (concurrent first callers share ONE in-flight register)
//   D-04 throw-on-failure, NO caching (rejected register allows next ensure() to retry cleanly)
//   D-12 caller does not supply agentId; the extension registry mints fresh
//
// Logging convention: ASCII only, no emojis (CLAUDE.md). Prefix [FSB AgentScope] follows
// the FSB family ([FSB AGT], [FSB DLG], [FSB BG], ...).

import type { WebSocketBridge } from './bridge.js';
import type { McpClientInventory } from './client-inventory.js';
import { BROWSER_KEY_PATTERN, normalizeBrowserName } from './browser-routing.js';
import { randomUUID } from 'node:crypto';

const SCOPE_LOG_PREFIX = '[FSB AgentScope]';
const DELEGATION_ID_PATTERN = /^[A-Za-z0-9_-]{8,128}$/;
export const RECORDING_RUN_IDLE_MS = 60_000;

export type ClientInfo = {
  name?: string;
  version?: string;
};

export type ClientInfoSupplier = () => ClientInfo | null;
export type ClientInventorySupplier = () => McpClientInventory | Promise<McpClientInventory>;

export type AgentScopeEnvironment = Readonly<Record<string, string | undefined>>;

export type AgentScopeOptions = {
  environment?: AgentScopeEnvironment;
};

/** What a session knows about where it is, for choosing a call's browser. */
export type BrowserSession = {
  /** The browser the session is in: where its last call that is not read-only went. */
  current: string | null;
  /** The browser this client was configured to start in (FSB_BROWSER). */
  configured: string | null;
  /** The browsers this session has seen a tab id in. */
  seenIn: (tabId: number) => string[];
};

// A session forgets the oldest tabs it has seen past this many.
const MAX_SEEN_TABS = 5000;

export class AgentScope {
  private agentId: string | null = null;
  private pending: Promise<string> | null = null;
  private clientInfoSupplier: ClientInfoSupplier | null = null;
  private clientInventorySupplier: ClientInventorySupplier | null = null;
  // Phase 240 Open Q1 resolution: ownership tokens are minted per-bindTab on
  // the extension side. Each bindTab-firing handler returns the freshly
  // minted token in its response under `ownershipToken`. AgentScope captures
  // them keyed by tabId via captureOwnershipToken() so subsequent dispatches
  // for that tab can thread the matching token. The map is also seeded from
  // agent:register's response.ownershipTokens (empty at register time but
  // shape-preserved for forward compatibility).
  private ownershipTokens: Map<number, string> = new Map();
  // Most recently minted token, regardless of tabId. Phase 240 plan 02 only
  // wires the smoke-test path which carries a deterministic token; this
  // single-slot fallback lets manual / visual-session / autopilot include
  // an ownershipToken in the bridge payload without needing an explicit
  // tabId. Explicit-tab tool sites prefer ownershipTokenFor(tabId) and fall
  // back to this slot only for implicit selected-tab calls.
  private lastOwnershipToken: string | null = null;
  // Phase 241 D-08: per-bridge-connect connection_id captured from the
  // agent:register response. The extension mints a fresh UUID at every
  // _ws.onopen, threads it via the dispatcher's handleAgentRegisterRoute
  // response, and the registry stamps it on the new agent record. Outbound
  // tool payloads thread this back to the extension so the registry knows
  // which agents to stage for grace-window release on _ws.onclose.
  // Single-slot model (one bridge per process for v0.9.60) -- mirrors the
  // lastOwnershipToken pattern.
  private connectionId: string | null = null;
  // Internal recording correlation. This is deliberately independent from
  // agent identity and ownership: one long-lived MCP process may execute many
  // logical tasks, while every bridge call still needs an unambiguous run.
  // Rotation is lazy after the same 60s idle boundary used by the extension
  // recorder, so no timer is kept alive in the MCP process.
  private recordingRunId: string | null = null;
  private recordingRunTouchedAt = 0;
  private recordingRunInFlight: Map<string, number> = new Map();
  private readonly environment: AgentScopeEnvironment;

  // Several browsers on one hub. An agent identity, its ownership tokens and
  // its connection id all belong to one browser's registry, so a session keeps
  // one child scope per browser it has used. The scope a session is created
  // with is the root: it holds what the session knows about where it is, and
  // it is itself the identity against a hub that serves a single browser.
  private readonly parent: AgentScope | null;
  private readonly browserKey: string | null;
  private readonly children: Map<string, AgentScope> = new Map();
  private currentBrowser: string | null = null;
  private startBrowser: string | null = null;
  private readonly seenTabs: Map<number, Set<string>> = new Map();

  constructor(options: AgentScopeOptions = {}, parent: AgentScope | null = null, browserKey: string | null = null) {
    // Capture the process environment once. A delegated child receives the
    // daemon-minted id at spawn time; later ambient mutations must not change
    // the identity carried by this process's one registration handshake.
    this.environment = { ...(options.environment ?? process.env) };
    this.parent = parent;
    this.browserKey = browserKey;
  }

  private readonly accountingAgent = randomUUID();

  accountingIdentity(): { accountingAgent: string; accountingDelegation?: string } {
    const root = this.parent ?? this;
    return { accountingAgent:root.accountingAgent,
      ...(this.environment.FSB_DELEGATION_ID ? { accountingDelegation:this.environment.FSB_DELEGATION_ID } : {}) };
  }

  setClientInfoSupplier(supplier: ClientInfoSupplier): void {
    this.clientInfoSupplier = supplier;
  }

  setClientInventorySupplier(supplier: ClientInventorySupplier): void {
    this.clientInventorySupplier = supplier;
  }

  /**
   * This session's identity in one browser. Created on first use, and kept for
   * the session: the same key always returns the same scope.
   */
  forBrowser(browser: string): AgentScope {
    const root = this.parent ?? this;
    let child = root.children.get(browser);
    if (!child) {
      child = new AgentScope({ environment: root.environment }, root, browser);
      root.children.set(browser, child);
    }
    return child;
  }

  /** The browser this scope's identity lives in. Null for the root. */
  browser(): string | null {
    return this.browserKey;
  }

  /**
   * Say where this session starts, when its host knows better than its
   * environment does. A delegated run starts in the profile whose side panel
   * asked for it, whatever the daemon that serves it was configured with.
   * It is where the session starts, not where it must stay, exactly as
   * FSB_BROWSER is.
   */
  startIn(browser: string | null): void {
    const root = this.parent ?? this;
    root.startBrowser = normalizeBrowserName(browser);
  }

  /**
   * Forget which browser the session is in, so its next call is placed afresh.
   * Used when an older hub, which serves one browser and cannot say which, has
   * just carried a call the agent explicitly asked it to: the session is
   * wherever that hub is, and must not stay tied to a browser it cannot name.
   */
  leaveBrowser(): void {
    const root = this.parent ?? this;
    root.currentBrowser = null;
  }

  /** What this session knows about where it is. */
  browserSession(): BrowserSession {
    const root = this.parent ?? this;
    const configured = root.startBrowser ?? normalizeBrowserName(root.environment.FSB_BROWSER);
    return {
      current: root.currentBrowser,
      // A name that could never be a browser is still reported, so the call
      // fails naming it instead of quietly going somewhere else.
      configured: configured && !BROWSER_KEY_PATTERN.test(configured) ? configured.slice(0, 32) : configured,
      seenIn: (tabId: number) => [...(root.seenTabs.get(tabId) ?? [])],
    };
  }

  /**
   * Record that a call went to a browser, and which tabs its result showed
   * there. The browser becomes the session's current one, and a later call
   * that names one of those tabs follows it.
   *
   * `moveSession: false` is for a call the server sent back to a browser on
   * its own account (stopping a trigger armed there, asking after a task
   * running there). The agent did not choose to work there, so the session
   * stays where it is.
   *
   * `placeOnly: true` is for a call that only reads. It places a session that
   * is in no browser yet, but does not move one that is: reading a tab in
   * another browser leaves the agent's later calls where they were.
   */
  noteBrowserUse(
    browser: string,
    tabIds: Iterable<number> = [],
    options: { moveSession?: boolean; placeOnly?: boolean } = {},
  ): void {
    const root = this.parent ?? this;
    const keepsPlace = options.placeOnly === true && root.currentBrowser !== null;
    if (options.moveSession !== false && !keepsPlace) root.currentBrowser = browser;
    for (const tabId of tabIds) {
      if (!Number.isSafeInteger(tabId) || tabId < 0) continue;
      const seen = root.seenTabs.get(tabId);
      if (seen) {
        seen.add(browser);
        continue;
      }
      if (root.seenTabs.size >= MAX_SEEN_TABS) {
        const oldest = root.seenTabs.keys().next().value;
        if (oldest !== undefined) root.seenTabs.delete(oldest);
      }
      root.seenTabs.set(tabId, new Set([browser]));
    }
  }

  /**
   * Returns the per-process agent_id, lazy-minting on first call via the
   * agent:register bridge message. Concurrent first callers share one
   * in-flight register; subsequent callers reuse the cached id.
   *
   * Throws if agent:register fails. Failure is NOT cached -- the next
   * ensure() call retries cleanly (D-04).
   */
  async ensure(bridge: WebSocketBridge): Promise<string> {
    if (this.agentId) return this.agentId;
    if (this.pending) return this.pending;

    this.pending = (async () => {
      try {
        const payload: {
          clientInfo?: ClientInfo;
          platforms?: McpClientInventory;
          delegationId?: string;
        } = {};
        const delegationId = this.environment.FSB_DELEGATION_ID;
        if (delegationId !== undefined) {
          if (!DELEGATION_ID_PATTERN.test(delegationId)) {
            throw new Error('Invalid FSB_DELEGATION_ID');
          }
          // Registration-only correlation sidecar. It is intentionally not
          // stored as agent identity and never participates in MCP tool args.
          payload.delegationId = delegationId;
        }
        // A per-browser scope describes the same client as its session.
        const clientInfoSupplier = this.clientInfoSupplier ?? this.parent?.clientInfoSupplier ?? null;
        const clientInventorySupplier = this.clientInventorySupplier ?? this.parent?.clientInventorySupplier ?? null;
        const suppliedClientInfo = clientInfoSupplier?.();
        if (suppliedClientInfo) {
          const clientInfo: ClientInfo = {};
          if (typeof suppliedClientInfo.name === 'string') {
            clientInfo.name = suppliedClientInfo.name;
          }
          if (typeof suppliedClientInfo.version === 'string') {
            clientInfo.version = suppliedClientInfo.version;
          }
          if (Object.keys(clientInfo).length > 0) {
            payload.clientInfo = clientInfo;
          }
        }

        const suppliedPlatforms = await clientInventorySupplier?.();
        if (
          suppliedPlatforms &&
          typeof suppliedPlatforms === 'object' &&
          !Array.isArray(suppliedPlatforms) &&
          Object.keys(suppliedPlatforms).length > 0
        ) {
          payload.platforms = { ...suppliedPlatforms };
        }

        // The registration goes to this scope's own browser. The root names
        // none: it is the identity where there is only one browser to have.
        // Nor is one named to a hub with no roster, which serves one browser
        // and takes no name.
        const hubTakesBrowser = (bridge as { browserRoster?: unknown }).browserRoster !== null;
        const result = await bridge.sendAndWait(
          this.browserKey && hubTakesBrowser
            ? { type: 'agent:register', payload, browser: this.browserKey }
            : { type: 'agent:register', payload },
          { timeout: 10_000 },
        );
        if (!result || result.success !== true || typeof result.agentId !== 'string') {
          const reason = result && typeof result.error === 'string' ? result.error : 'unknown';
          throw new Error('agent:register failed: ' + reason);
        }
        const minted = result.agentId;
        const shortLabel =
          typeof result.agentIdShort === 'string' && result.agentIdShort.length > 0
            ? result.agentIdShort
            : minted.slice(0, 12);
        this.agentId = minted;
        // Phase 240: agent:register response now carries an `ownershipTokens`
        // map (empty at register time but shape-preserved). Seed the local
        // cache so a stale phase-238 server still works (the field is
        // optional on the response).
        const tokens = (result as { ownershipTokens?: Record<string, unknown> }).ownershipTokens;
        if (tokens && typeof tokens === 'object') {
          for (const [tabKey, tokenValue] of Object.entries(tokens)) {
            const tabId = Number(tabKey);
            if (Number.isFinite(tabId) && typeof tokenValue === 'string' && tokenValue.length > 0) {
              this.ownershipTokens.set(tabId, tokenValue);
              this.lastOwnershipToken = tokenValue;
            }
          }
        }
        // Phase 240 smoke harness convention: the mock agent:register may
        // return a single deterministic ownershipToken alongside the
        // ownershipTokens map. Capture it for the lastOwnershipToken slot.
        const seedToken = (result as { ownershipToken?: unknown }).ownershipToken;
        if (typeof seedToken === 'string' && seedToken.length > 0) {
          this.lastOwnershipToken = seedToken;
        }
        // Phase 241 D-08: capture connection_id from the agent:register
        // response. Older Phase 240 dispatchers do not include this field
        // (additive contract); the captureConnectionId helper safely
        // tolerates null/undefined input.
        const seedConnectionId = (result as { connectionId?: unknown }).connectionId;
        if (typeof seedConnectionId === 'string' && seedConnectionId.length > 0) {
          this.captureConnectionId(seedConnectionId);
        }
        console.error(SCOPE_LOG_PREFIX + ' minted ' + shortLabel);
        return minted;
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        console.error(SCOPE_LOG_PREFIX + ' mint failed: ' + message);
        throw err;
      } finally {
        // Clear the in-flight slot regardless of outcome:
        //   - success path: this.agentId is set, so the fast path covers all subsequent calls
        //   - failure path: clearing pending allows the next caller to retry (D-04 no-poison)
        this.pending = null;
      }
    })();

    return this.pending;
  }

  /** Sync read for diagnostics; null if not yet minted. */
  current(): string | null {
    return this.agentId;
  }

  /**
   * Release this session's agent in every browser it registered in. Called
   * when the session ends: the extension then turns the tabs the agent opened
   * into orphans that other agents may close or take over. For a phone the
   * bridge answers instead, and gives back the agent's place under the phone's
   * agent cap. A delegated run is left to its controller, which ends it itself.
   *
   * Never throws. The releases go out together and each gives up after
   * `timeoutMs`, so a stalled browser cannot hold the session's exit long.
   *
   * @returns how many browsers confirmed a release
   */
  async releaseAll(bridge: WebSocketBridge, reason = 'mcp-session-closed', timeoutMs = 1500): Promise<number> {
    const root = this.parent ?? this;
    if (root.environment.FSB_DELEGATION_ID !== undefined) return 0;
    const scopes = [root, ...root.children.values()].filter((scope) => typeof scope.agentId === 'string');
    if (scopes.length === 0) return 0;
    const hubTakesBrowser = (bridge as { browserRoster?: unknown }).browserRoster !== null;
    const results = await Promise.allSettled(scopes.map((scope) => {
      const payload = { agentId: scope.agentId as string, reason };
      return bridge.sendAndWait(
        scope.browserKey && hubTakesBrowser
          ? { type: 'agent:release', payload, browser: scope.browserKey }
          : { type: 'agent:release', payload },
        { timeout: timeoutMs },
      );
    }));
    let released = 0;
    for (const result of results) {
      if (result.status === 'fulfilled' && result.value && result.value.released === true) released += 1;
    }
    if (released > 0) console.error(SCOPE_LOG_PREFIX + ' released ' + released + ' agent(s): ' + reason);
    return released;
  }

  /**
   * Phase 240: returns the most recently captured ownership token, or null
   * if no bindTab-firing handler has resolved yet. Plan 02 wires this slot
   * from agent:register and bindTab response shapes; Plan 03 will replace
   * the single-slot model with per-tabId routing.
   */
  currentOwnershipToken(): string | null {
    return this.lastOwnershipToken;
  }

  /**
   * Phase 240: capture an ownershipToken for a tab. Called by tool sites
   * after a bindTab-firing handler returns `ownershipToken` in its success
   * response. Idempotent on the same (tabId, token) pair.
   */
  captureOwnershipToken(tabId: number | null, token: string | null | undefined): void {
    if (!token || typeof token !== 'string') return;
    if (Number.isFinite(tabId) && tabId !== null) {
      this.ownershipTokens.set(tabId as number, token);
    }
    this.lastOwnershipToken = token;
  }

  /**
   * Phase 240/248: read the ownership token for a specific tab (null if
   * absent). Tool sites with explicit tab_id use this first, then fall back
   * to currentOwnershipToken() for implicit selected-tab calls.
   */
  ownershipTokenFor(tabId: number | null | undefined): string | null {
    if (!Number.isFinite(tabId as number) || tabId === null || tabId === undefined) return null;
    return this.ownershipTokens.get(tabId as number) || null;
  }

  /**
   * Phase 241 D-08: capture the per-bridge-connect connection_id surfaced by
   * the extension's handleAgentRegisterRoute response. Idempotent on the
   * same value; null/empty input is silently ignored so callers do not need
   * to type-narrow at the call site.
   */
  captureConnectionId(connectionId: string | null | undefined): void {
    if (typeof connectionId !== 'string' || connectionId.length === 0) return;
    this.connectionId = connectionId;
  }

  /**
   * Phase 241 D-08: returns the most recently captured connection_id, or
   * null if no agent:register response has yet supplied one. Tool sites
   * thread this into their bridge payloads alongside agentId / ownershipToken
   * so the extension's registry can stage release on bridge onclose.
   */
  currentConnectionId(): string | null {
    return this.connectionId;
  }

  /**
   * Return the active logical recording run, minting or idle-rotating it as
   * needed. The value is an internal bridge sidecar and never enters a tool's
   * public input schema.
   */
  ensureRecordingRun(now = Date.now()): string {
    const hasInFlightCall = this.recordingRunId !== null
      && (this.recordingRunInFlight.get(this.recordingRunId) ?? 0) > 0;
    if (
      !this.recordingRunId ||
      !Number.isFinite(this.recordingRunTouchedAt) ||
      (!hasInFlightCall && now - this.recordingRunTouchedAt >= RECORDING_RUN_IDLE_MS)
    ) {
      this.recordingRunId = randomUUID();
    }
    this.recordingRunTouchedAt = now;
    return this.recordingRunId;
  }

  /**
   * Start one physical bridge attempt in the current logical recording run.
   * In-flight attempts keep the run active even when their execution exceeds
   * the ordinary idle boundary.
   */
  beginRecordingCall(now = Date.now()): string {
    const runId = this.ensureRecordingRun(now);
    this.recordingRunInFlight.set(runId, (this.recordingRunInFlight.get(runId) ?? 0) + 1);
    return runId;
  }

  /**
   * Finish one physical bridge attempt. Late completions from a rotated run
   * retire their own count but never advance the current run's idle clock.
   */
  completeRecordingCall(runId: string, now = Date.now()): void {
    const inFlight = this.recordingRunInFlight.get(runId) ?? 0;
    if (inFlight <= 1) this.recordingRunInFlight.delete(runId);
    else this.recordingRunInFlight.set(runId, inFlight - 1);

    if (this.recordingRunId === runId) {
      this.recordingRunTouchedAt = Math.max(this.recordingRunTouchedAt, now);
    }
  }

  /** Sync read for diagnostics and tests; null before the first tool call. */
  currentRecordingRunId(): string | null {
    return this.recordingRunId;
  }

  /**
   * End the current logical task without changing the process's agent or tab
   * ownership identity. The next bridge call mints a fresh recording run.
   */
  rotateRecordingRun(): void {
    this.recordingRunInFlight.clear();
    this.recordingRunId = null;
    this.recordingRunTouchedAt = 0;
  }

  /**
   * Test-only escape hatch; do NOT call from production code.
   * Clears both the cached id and any in-flight pending mint so a fresh
   * ensure() will round-trip a new agent:register.
   */
  reset(): void {
    this.agentId = null;
    this.pending = null;
    this.ownershipTokens.clear();
    this.lastOwnershipToken = null;
    // Phase 241 D-08: connection_id is per-bridge-connect; reset clears it
    // alongside the rest so a follow-up ensure() captures a fresh one.
    this.connectionId = null;
    this.rotateRecordingRun();
    // Resetting one browser's identity leaves the others alone. Resetting the
    // session resets all of them, and forgets where the session was.
    if (!this.parent) {
      for (const child of this.children.values()) child.reset();
      this.children.clear();
      this.currentBrowser = null;
      this.seenTabs.clear();
    }
  }
}
