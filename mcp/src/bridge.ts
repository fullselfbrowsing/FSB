import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { createServer, type IncomingMessage, type Server } from 'node:http';
import type { Duplex } from 'node:stream';
import WebSocket from 'ws';
import { WebSocketServer, type WebSocket as WsWebSocket } from 'ws';
import type {
  BridgeMode,
  BridgeCapability,
  BridgeOptions,
  BridgeTopologyState,
  BrowserKind,
  BrowserRefusal,
  BrowserRosterEntry,
  ExtensionAttachmentState,
  ExtEvent,
  ExtRequest,
  ExtResponse,
  ExtRequestHandler,
  MCPMessage,
  MCPResponse,
  PhoneListenerKind,
  PhoneListenerRole,
  RelayExtRoute,
  RelayHello,
  RelayState,
  RelayWelcome,
  SleepingBrowserEntry,
} from './types.js';
import { FSB_ERROR_MESSAGES } from './errors.js';
import {
  FSB_EXT_PROTOCOL,
  authenticateBridgeProtocols,
  bindAllowedExtensionOrigin,
  readBridgeAuthState,
} from './bridge-auth.js';
import { logBridgeEvent } from './bridge-events.js';
import { BrowserPresence } from './browser-presence.js';
import { probeDaemonHealth } from './daemon-health.js';
import { makeExtError, parseExtFrame } from './ext-protocol.js';
import { NATIVE_HOST_HEALTH_TIMEOUT_MS } from './native-host/constants.js';
import { FSB_MCP_VERSION } from './version.js';
import {
  BROWSER_KEY_PATTERN,
  browserKeyCandidates,
  compactInstallId,
  isBrowserKind,
  pickDefaultBrowser,
} from './browser-routing.js';
import { phoneClientLabel, phoneFrameRefusal, phoneWirePayload, stampPhoneClient } from './phone/adapt.js';
import { compareSecret, parseDeviceOrigin, stampDevice } from './phone/device-session.js';
import { noteHubPortPhone } from './phone/hub-port-notice.js';
import { INTERRUPTION_FRAME, noteInterruption, takeInterruption } from './phone/interruption.js';
import { LAN_NAME_FRAME, lanName as systemLanName } from './phone/lan-name.js';
import { AGENT_IDLE_RELEASE_MS, claimAgent, releaseAgent, type ClaimResult } from './phone/ownership-cap.js';
import { consumePairingToken } from './phone/pair-qr.js';
import { PAIRING_END_FRAME, notePairingEnd } from './phone/pairing-end.js';
import { findDevice, lookupDevice, updatePhoneAuthState, type DeviceRecord } from './phone/phone-auth.js';
import { notePhoneName } from './phone/phone-name.js';

interface PendingRequest {
  resolve: (value: MCPResponse) => void;
  reject: (reason: Error) => void;
  timeout: ReturnType<typeof setTimeout>;
  // Hub mode: the browser this request went to. Only that browser may answer
  // it, and only that browser going away fails it. Null in relay mode.
  // Set in every mode for a call to a phone this process holds itself.
  browser: string | null;
  // Relay requests use the hub's roster to learn that their target went away.
  relayBrowser?: string | null;
}

/**
 * One attached browser: one extension in one profile. The hub keeps a slot per
 * install, and everything that describes "the extension" lives here, so one
 * browser's heartbeat, reaper or disconnect can never touch another's.
 */
interface ExtensionSlot {
  key: string;
  kind: BrowserKind;
  origin: string;
  // Which install this is: see _identityOf. Two sockets with one identity are
  // the same extension in the same profile, and only they contest a slot.
  identity: string;
  socket: WsWebSocket;
  livenessTimer: ReturnType<typeof setInterval> | null;
  lastHeartbeatAt: number | null;
  heartbeatCount: number;
  closeCause: string | null;
  attachment: ExtensionAttachmentState | null;
  focusedAt: number | null;
  lastBrowserStateAt: number;
  connectedAt: number;
  since: number;
  // A phone only (kind 'android'): the paired device this slot is, and the
  // link it is on, which is what a model is shown: 'usb' is the cable, 'wifi'
  // is the Wi-Fi.
  deviceId?: string;
  link?: 'usb' | 'wifi';
  // A phone only: how its socket came in, which is not the same question as
  // its link. 'hub-port' is the hub's own socket server: the socket is one of
  // the hub's and closes with it. 'listener' is a listener of this process
  // that handed the socket over (attachAuthenticatedDevice), the Wi-Fi
  // listener or the cable listener: the socket is held by this process
  // outside the hub's server, in every mode, and stays when the hub's
  // sockets close.
  cameIn?: 'hub-port' | 'listener';
  // A phone only: the agents registered against this slot, and for each who
  // registered it and when it last sent the phone anything. Each holds a place
  // under the agent cap until its session releases it, the slot's socket
  // closes, the relay that registered it goes away, or it has been idle long
  // enough for a newcomer to be given its place. A frame that carries an agent
  // id not in this map is not sent (_preparePhoneSend).
  agentIds?: Map<string, AgentPlace>;
  // A phone that came in through a listener of this relay, now being handed
  // to a hub that takes phones (releaseListenerPhones). It is sent no new
  // call and is not listed. Its calls in flight are answered first, and then
  // its socket is closed so that the phone dials the hub's listener.
  leaving?: boolean;
}

/** One agent's place against a phone's slot. */
interface AgentPlace {
  // The relay whose frame registered the agent, by its instance id, or
  // 'local' for a session of this process: the same names a route's origin has.
  owner: string;
  lastUsedAt: number;
  // FSB's label for the MCP client that registered the agent, from the
  // clientInfo agent:register carried (phoneClientLabel), or null. Every frame
  // the agent sends a phone carries it as the top-level `client`.
  client: string | null;
}

/**
 * What becomes of a frame on its way to a phone (_preparePhoneSend).
 *   send       -- `frame` is what to write to the phone's socket.
 *   registered -- the frame was agent:register. The bridge answers it with
 *                 this agent id and the phone is sent nothing.
 *   cap        -- the frame was agent:register and the agent cap is reached.
 *   released   -- the frame was agent:release. The bridge answers it and the
 *                 phone is sent nothing. `released` is whether the agent held
 *                 a place against this slot, which it has now given back.
 *   refused    -- the frame is of a type a phone is never sent, or it is from
 *                 an agent that has an interruption kept for it, and `refusal`
 *                 is then that interruption. The phone is sent nothing, and the
 *                 caller is answered with `refusal`.
 *   unregistered -- the frame carries an agent id that holds no place against
 *                 this slot. The phone is sent nothing, and the caller is
 *                 told so it can register again under the cap.
 *   unpaired   -- the phone's pairing has ended and its slot is being closed.
 *   unreadable -- the pairing file could not be read, so whether the phone is
 *                 still paired is not known. This frame is not sent and the
 *                 slot is kept: the next send asks the file again.
 */
type PhoneSend<T> =
  | { outcome: 'send'; frame: T }
  | { outcome: 'registered'; agentId: string }
  | { outcome: 'cap'; claim: Extract<ClaimResult, { ok: false }> }
  | { outcome: 'released'; released: boolean }
  | { outcome: 'refused'; refusal: Record<string, unknown> }
  | { outcome: 'unregistered' }
  | { outcome: 'unpaired' }
  | { outcome: 'unreadable' };

/**
 * An extension socket the hub has accepted but cannot name yet. Two profiles
 * of one extension connect with the same Origin, so which install a socket is
 * arrives in its first state frame. Until then it is not a browser: nothing is
 * routed to it and no roster lists it.
 */
interface PendingExtension {
  origin: string;
  timer: ReturnType<typeof setTimeout> | null;
}

/** What an extension says about itself in a state frame, once checked. */
interface ExtensionStateReport {
  attachment: ExtensionAttachmentState;
  focusedAt: unknown;
}

/** Where a forwarded request came from, and which browser holds it. */
interface MessageRoute {
  origin: string; // a relay's instanceId, or 'local'
  browser: string;
  // A relay's agent:register: its answer names the agent the relay now holds.
  registers?: boolean;
}

export interface BrowserNotConnectedError extends Error {
  code: 'BROWSER_NOT_CONNECTED';
  browser: string | null;
  connectedBrowsers: string[];
}

// A relay that names no browser predates the roster. It keeps the browser the
// hub first gave it for this long after that browser goes away, so a worker
// restart cannot move an old client to another browser in the middle of a task.
const LEGACY_RELAY_BINDING_GRACE_MS = 60_000;
// Every extension since 0.9.92 sends its state frame as soon as its socket
// opens. Measured against Chromium 156 that is 76-134 ms after the upgrade on
// a cold start, and 327 ms with every core busy. A socket that has said
// nothing by now is an older build, and is attached under the name its
// extension id gives it. The wait is generous because being wrong is costly
// (a current build attached under the wrong name until it reconnects) and
// being slow is not: only those older builds ever wait it out.
const EXTENSION_IDENTIFY_TIMEOUT_MS = 4_000;
// Safari is given longer. On 2026-12-14 a Safari 1.0.0 worker that had just
// been started sent its state frame more than 4s after the upgrade, twice, so
// it was attached as safari-legacy and kept that name until it reconnected.
// No Safari build predates the frame, and each one sends it again with every
// 25s keepalive, so the wait runs past the first keepalive. A socket waits
// here only while it has not said which install it is.
const SAFARI_IDENTIFY_TIMEOUT_MS = 30_000;
// A browser that comes back this soon after going away is the one that was
// here before (a worker restart, an extension reload), and keeps its place in
// the order the default is chosen by.
const BROWSER_SENIORITY_GRACE_MS = 60_000;
// A relay that crashed or was killed never releases its agents, so the tabs
// they opened would stay theirs. The hub releases them for it once the relay
// has been gone this long without coming back.
const RELAY_AGENT_RELEASE_GRACE_MS = 30_000;
// Releases held for a browser that was asleep go out this long after it
// attaches, once its extension can act on them.
const AGENT_RELEASE_FLUSH_DELAY_MS = 2_000;
const AGENT_RELEASE_ATTEMPTS = 3;
// Safari ends an idle extension's background worker, and FSB in Safari comes
// back when Safari wakes it. The hub remembers this many Safari browsers that
// went quiet, each for a day; past that one is taken to be gone.
const MAX_SLEEPING_BROWSERS = 8;
const SLEEPING_BROWSER_TTL_MS = 24 * 60 * 60_000;
const RELAY_AGENT_LIMIT = 64;
const QUEUED_AGENT_RELEASE_LIMIT = 128;
const MAX_BROWSER_SLOTS = 16;
const MAX_BROWSER_REFUSALS = 8;
const MAX_REMEMBERED_IDENTITIES = 256;
const MAX_RELAY_EXT_ROUTES = 64;
const BROWSER_STATE_MIN_INTERVAL_MS = 100;
const MAX_REFUSAL_REASON_LENGTH = 64;
// A browser that is turned away tries again on its own backoff, never more
// than 30 s apart, and each try is turned away and noted afresh. One that has
// not tried for this long has stopped: its browser was closed, or FSB was
// disabled there, which is what the refusal told the user to do.
const BROWSER_REFUSAL_TTL_MS = 120_000;
const PIN_REFUSAL = 'extension_origin_pin_mismatch';
const SAFARI_EXTENSION_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]*(?: \([A-Za-z0-9]+\))?$/;
// A phone's Origin is this and its device id. The slot it becomes keeps that
// Origin, so no browser Origin can ever be mistaken for it.
const DEVICE_ORIGIN_PREFIX = 'fsb-device://';
// Compared against when a device has no binding, so that a device id nobody
// paired takes as long to refuse as a wrong secret. It is not a valid secret
// for anything: a match against it is still refused for want of a binding.
const NO_DEVICE_SECRET = 'A'.repeat(43);

function browserKindOf(origin: string): BrowserKind {
  return origin.startsWith('safari-web-extension://') ? 'safari' : 'chrome';
}

/** A Chromium extension pin restricts Chromium peers, not Safari automation.
 * Safari retains its separate admission/default-routing rules and gains no
 * reverse-channel authority from another browser's pairing.
 */
function outsideBrowserPin(origin: string, pinnedOrigin: string | null): boolean {
  return pinnedOrigin !== null
    && browserKindOf(origin) === browserKindOf(pinnedOrigin)
    && origin !== pinnedOrigin;
}

interface AcceptedSocketMetadata {
  browserOrigin: string | null;
  extAuthorized: boolean;
  sessionId: string | null;
  unauthorizedSent: boolean;
  // The browser this socket was attached as. Kept after the socket is
  // replaced, so its late answers are still known to come from that browser.
  browserKey?: string | null;
  // Set for a phone's socket and for no other. Such a socket has no browser
  // Origin and never holds extension authority.
  deviceId?: string;
}

interface ActiveExtRequest {
  id: string;
  originSocket: WsWebSocket;
  // The browser the request came from. Null from a socket not yet attached.
  browser: string | null;
  target: 'local' | 'relay';
  relayId?: string;
  settled: boolean;
  abortController: AbortController | null;
}

interface ActiveRelayedExtRequest {
  hubSocket: WebSocket;
  browser: string | null;
  abortController: AbortController;
}

/**
 * Which process should own the hub port when the long-lived local service is
 * running.
 *
 * That service (`fsb-mcp-server serve`, which the browser starts through the
 * native host and which listens on 7226) outlives the MCP clients that come
 * and go, so the extension's requests are best answered there. A stdio server
 * therefore gives way to it: it joins as a relay instead of binding the hub
 * port while the service is up, and when it does hold the port it hands it
 * over once the service asks and nothing is in flight.
 */
export interface DaemonHandoffOptions {
  /**
   * Port of the service's loopback /health endpoint. Set it on a bridge that
   * should give way to the service. Left unset, the bridge competes for the
   * hub port as it always has and refuses every takeover request.
   */
  daemonHealthPort?: number | null;
  /**
   * This bridge belongs to the service itself. It takes the port without
   * promotion jitter, and once claimHub() has been called it asks any hub it
   * relays through to hand the port over.
   */
  daemon?: boolean;
  /** How long a /health check may take before the service counts as down. */
  daemonProbeTimeoutMs?: number;
  /** How often a hub that has agreed to hand over re-checks whether it is idle. */
  hubHandoffPollMs?: number;
  /** How long a hub waits for the service to bind after releasing the port. */
  hubHandoffTimeoutMs?: number;
  /**
   * How long a hub that has released the port keeps draining what it still
   * carries before it hands everyone over regardless.
   */
  hubHandoffDrainMs?: number;
  /** First wait before the service asks a hub again after a passing refusal. */
  hubClaimRetryMs?: number;
}

export type WebSocketBridgeOptions = BridgeOptions & DaemonHandoffOptions;

/**
 * Hub-side progress of a handover to the service.
 *   verifying -- the request's proof matched; checking that it really came
 *                from the process serving the service's /health.
 *   waiting   -- agreed; waiting for this hub to be idle.
 *   released  -- the listening socket is closed and the service was told to
 *                bind. Every accepted socket is still open and served here.
 *   draining  -- the service holds the port; waiting to be idle once more
 *                before closing the sockets so everyone moves across.
 */
interface HubHandoff {
  successorId: string;
  socket: WsWebSocket;
  phase: 'verifying' | 'waiting' | 'released' | 'draining';
  timer: ReturnType<typeof setTimeout> | null;
  /** Set on entering `draining`: past it the hub hands over regardless. */
  drainDeadline: number | null;
}

// Relays are not authenticated -- relay:hello carries only an instance id --
// so a takeover request proves its sender can read the bridge pairing secret
// in ~/.fsb/bridge-auth.json (owner-only, the same file the extension's
// pairing code comes from). The proof is an HMAC over the hub's and the
// relay's instance ids and a fresh nonce, keyed with that secret, so it cannot
// be replayed against another hub or on behalf of another relay. The hub also
// confirms the requester is the relay the service's own /health reports.
const HUB_HANDOFF_PROOF_CONTEXT = 'fsb-relay-yield-to-daemon-v1';
const HUB_HANDOFF_NONCE_PATTERN = /^[A-Za-z0-9_-]{22}$/;
const HUB_HANDOFF_PROOF_PATTERN = /^[A-Za-z0-9_-]{43}$/;
const DEFAULT_HUB_HANDOFF_POLL_MS = 100;
const DEFAULT_HUB_HANDOFF_TIMEOUT_MS = 5_000;
// While draining, the service already holds the port but has no extension, so
// every call to it fails until the drain ends. Cut a long one short.
const DEFAULT_HUB_HANDOFF_DRAIN_MS = 30_000;
// The service asks again after a refusal that may pass, backing off to the cap.
const DEFAULT_HUB_CLAIM_RETRY_MS = 5_000;
const HUB_CLAIM_RETRY_MAX_MS = 5 * 60_000;
// Refusals worth asking again after; the others will not change.
const TRANSIENT_HUB_REFUSALS = new Set([
  'daemon_unconfirmed',
  'proof_mismatch',
  'pairing_unavailable',
  'handoff_in_progress',
  'bind_timeout',
  'bind_failed',
]);
// A relay that was told which process takes over reconnects this soon; the
// new hub is already listening by the time the old one closes its sockets.
const HUB_HANDOFF_RECONNECT_MS = 50;
// How many promotions in a row may be skipped because the service looks up
// without any hub being reachable. Past that the bridge binds the port itself,
// so a service that is up but not taking the port cannot leave nobody as hub.
const DAEMON_DEFERRAL_LIMIT = 3;
const DAEMON_DEFERRAL_RECONNECT_MS = 250;
// How long a relay that lost its hub waits for the next hub before it may hold
// a phone listener itself. A promotion or a reconnect settles in a few seconds.
// The wait keeps two processes from taking the phone in turn while that
// happens. Once it runs out, a process that finds no hub at all still takes
// the phone.
const PHONE_LISTENER_WAIT_MS = 15_000;
// How often a relay handing its phones to the hub looks whether their calls in
// flight have ended.
const PHONE_HANDOVER_POLL_MS = 100;
// The close a phone gets when it is handed to the hub. The app reconnects on
// any close; 1012 says the service is restarting, which is the nearest code.
const PHONE_HANDOVER_CLOSE_CODE = 1012;
const PHONE_HANDOVER_CLOSE_REASON = 'Moving to the hub';

function hubHandoffProof(
  sessionSecret: string,
  hubInstanceId: string,
  relayInstanceId: string,
  nonce: string,
): string {
  return createHmac('sha256', Buffer.from(sessionSecret, 'base64url'))
    .update(`${HUB_HANDOFF_PROOF_CONTEXT}\n${hubInstanceId}\n${relayInstanceId}\n${nonce}`)
    .digest('base64url');
}

// The three error messages this file's disconnect paths reject in-flight
// sendAndWait promises with. All three MUST be treated as an MV3 SW-eviction
// signal by consumer tools (autopilot, triggers) so the documented
// `sw_evicted: true` recovery arms instead of surfacing a raw error.
//   - 'Bridge disconnected'    -> disconnect() at line ~139 (server shutdown)
//   - 'Extension disconnected' -> hub-mode extension ws close at line ~398
//                                 (the real MV3 SW-eviction path)
//   - 'Lost connection to hub' -> relay-mode hub loss at line ~691
// A previous version of the consumer tools tested only the shutdown string,
// leaving real eviction unhandled. Any new reject-on-disconnect callsite in
// this file MUST add its message here or update these tools directly.
const BRIDGE_DISCONNECT_MESSAGES = new Set<string>([
  'Bridge disconnected',
  'Extension disconnected',
  'Lost connection to hub',
]);

const BRIDGE_DISCONNECT_REASON_PATTERN = /^[a-z][a-z0-9_]{0,63}$/;

const HEARTBEAT_NONCE_MIN_LENGTH = 16;
const HEARTBEAT_NONCE_MAX_LENGTH = 64;
const HEARTBEAT_NONCE_PATTERN = /^[A-Za-z0-9_-]+$/;

// The specific cause travels on a property, never in the message. Several very
// different failures share 'Extension disconnected' -- a real MV3 eviction, an
// authorization revocation, a reaped zombie socket -- and they all want the same
// recovery, so the message must stay in BRIDGE_DISCONNECT_MESSAGES above. Only
// the reporting differs, which is what this property is for. Moving a cause into
// the message would silently disable sw_evicted recovery and no test would catch it.
export interface BridgeDisconnectError extends Error {
  bridgeDisconnectReason?: string;
}

export function isBridgeDisconnectError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err ?? '');
  return BRIDGE_DISCONNECT_MESSAGES.has(msg);
}

/** The cause behind a bridge-disconnect rejection. Reporting only; never a branch. */
export function bridgeDisconnectReason(err: unknown): string | null {
  const reason = (err as BridgeDisconnectError | null)?.bridgeDisconnectReason;
  return typeof reason === 'string' && BRIDGE_DISCONNECT_REASON_PATTERN.test(reason)
    ? reason
    : null;
}

const MAX_ROSTER_ENTRIES = MAX_BROWSER_SLOTS;

/** The extension id a Chromium Origin names. Safari's Origin carries a random UUID instead. */
function extensionIdOfOrigin(origin: string): string | null {
  const prefix = 'chrome-extension://';
  return origin.startsWith(prefix) ? origin.slice(prefix.length) : null;
}

function boundedString(value: unknown, max: number): string | null {
  return typeof value === 'string' && value.length > 0 && value.length <= max ? value : null;
}

function nonNegativeInteger(value: unknown): number | null {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : null;
}

/** A hub's roster as a relay may trust it: null unless it is a list, bad entries dropped. */
function parseRoster(value: unknown): BrowserRosterEntry[] | null {
  if (!Array.isArray(value)) return null;
  const roster: BrowserRosterEntry[] = [];
  for (const raw of value.slice(0, MAX_ROSTER_ENTRIES)) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) continue;
    const entry = raw as Record<string, unknown>;
    const connectedAt = nonNegativeInteger(entry.connectedAt);
    if (
      typeof entry.key !== 'string' || !BROWSER_KEY_PATTERN.test(entry.key)
      || !isBrowserKind(entry.kind)
      || connectedAt === null
      || roster.some((known) => known.key === entry.key)
    ) continue;
    const since = nonNegativeInteger(entry.since);
    roster.push({
      key: entry.key,
      kind: entry.kind,
      extensionId: boundedString(entry.extensionId, 128),
      extensionVersion: boundedString(entry.extensionVersion, 64),
      installInstanceId: boundedString(entry.installInstanceId, 128),
      windows: nonNegativeInteger(entry.windows),
      authorized: entry.authorized === true,
      focusedAt: nonNegativeInteger(entry.focusedAt),
      connectedAt,
      ...(since === null ? {} : { since }),
      // A phone says how it reached the hub. Any other value is dropped.
      ...(entry.kind === 'android' && (entry.link === 'usb' || entry.link === 'wifi') ? { link: entry.link } : {}),
    });
  }
  return roster;
}

function parseRefusals(value: unknown): BrowserRefusal[] {
  if (!Array.isArray(value)) return [];
  const refusals: BrowserRefusal[] = [];
  for (const raw of value.slice(0, MAX_ROSTER_ENTRIES)) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) continue;
    const entry = raw as Record<string, unknown>;
    const at = nonNegativeInteger(entry.at);
    if (
      !isBrowserKind(entry.kind)
      || typeof entry.reason !== 'string'
      || !BRIDGE_DISCONNECT_REASON_PATTERN.test(entry.reason)
      || at === null
    ) continue;
    refusals.push({
      kind: entry.kind,
      reason: entry.reason,
      at,
      extensionId: boundedString(entry.extensionId, 128),
    });
  }
  return refusals;
}

/** A Safari that went quiet, as this process knows it. */
export interface SleepingBrowser extends SleepingBrowserEntry {
  // A wait for it ran out after it was last seen: calls for it fail at once
  // until it is back.
  wakeTimedOut: boolean;
}

function parseSleeping(value: unknown): SleepingBrowserEntry[] {
  if (!Array.isArray(value)) return [];
  const entries: SleepingBrowserEntry[] = [];
  for (const raw of value.slice(0, MAX_SLEEPING_BROWSERS)) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) continue;
    const entry = raw as Record<string, unknown>;
    const lastSeenAt = nonNegativeInteger(entry.lastSeenAt);
    if (
      typeof entry.key !== 'string'
      || !BROWSER_KEY_PATTERN.test(entry.key)
      || !isBrowserKind(entry.kind)
      || lastSeenAt === null
      || lastSeenAt === 0
    ) continue;
    entries.push({ key: entry.key, kind: entry.kind, lastSeenAt });
  }
  return entries;
}

/**
 * Whether a refusal still describes a browser that is trying to attach. One
 * for the pin is not aged: it lasts as long as the pin does, because that
 * browser is turned away again whenever it comes back.
 */
function isRefusalCurrent(refusal: BrowserRefusal, now: number, ttlMs: number): boolean {
  return refusal.reason === PIN_REFUSAL || now - refusal.at <= ttlMs;
}

export class WebSocketBridge {
  // Identity
  private instanceId: string;
  private mode: BridgeMode = 'disconnected';
  private port: number;
  private host: string;
  private handshakeTimeoutMs: number;
  private relayHandshakeTimeoutMs: number;
  private extensionPingIntervalMs: number;
  private extensionHeartbeatTimeoutMs: number;
  private promotionJitterMs: number;
  private maxReconnectDelayMs: number;
  private legacyRelayBindingGraceMs: number;
  private relayAgentReleaseGraceMs: number;
  private agentReleaseFlushDelayMs: number;
  private extensionIdentifyTimeoutMs: number;
  private safariIdentifyTimeoutMs: number;
  private browserRefusalTtlMs: number;
  private allowedBrowserOrigins: string[];
  private capabilities: Set<BridgeCapability>;
  private handleExtRequest: ExtRequestHandler | null;

  // Hub mode state
  private wss: WebSocketServer | null = null;
  private httpServer: Server | null = null;
  private slots = new Map<string, ExtensionSlot>(); // browser key -> its slot
  private pendingExtensions = new Map<WsWebSocket, PendingExtension>(); // accepted, not yet named
  // Which key each install was given. Kept for the life of the process so a
  // key is never handed to a second install while sessions may still hold it.
  private identityKeys = new Map<string, string>(); // identity -> key
  private keyIdentities = new Map<string, string>(); // key -> identity
  private firstAttachedAt = new Map<string, number>(); // browser key -> when it was first attached
  private relayClients = new Map<string, WsWebSocket>();
  private relayCapabilities = new Map<string, Set<BridgeCapability>>();
  private activeExtRequests = new Map<string, ActiveExtRequest>();
  private messageOrigin = new Map<string, MessageRoute>(); // msgId -> who asked, and which browser holds it
  // Messages still unanswered when a browser's socket was replaced by a new
  // socket from the same install: relay ones (msgId -> relay instanceId) and
  // this process's own (msgId), settled once the old socket closes.
  private routesOnReplacedSocket = new WeakMap<WsWebSocket, { relayRoutes: Map<string, string>; localIds: Set<string> }>();
  private handshakeTimers = new Map<WsWebSocket, ReturnType<typeof setTimeout>>();
  // Phones on the hub port still waiting to authenticate (_holdDeviceCandidate),
  // each with the step that ends its wait. Closed when the hub gives up its sockets.
  private deviceCandidates = new Map<WsWebSocket, () => boolean>();
  // Sockets on the hub port that had not said what they are when the hub gave
  // up its sockets. One may still turn out to be a relay, which is allowed,
  // but none of them may pair a phone to a process that is no longer the hub.
  private releasedCandidates = new WeakSet<WsWebSocket>();
  private acceptedSocketMetadata = new WeakMap<WsWebSocket, AcceptedSocketMetadata>();
  private legacyRelayBrowsers = new Map<string, string>(); // relay instanceId -> the browser it was given
  private legacyBindingTimers = new Set<ReturnType<typeof setTimeout>>();
  private slotGoneAt = new Map<string, number>(); // browser key -> when its slot last closed
  private browserRefusals = new Map<string, BrowserRefusal>(); // Origin -> why it was turned away
  private lastFocusedAt = new Map<string, number>(); // browser key -> last reported focus, kept across a reconnect
  // The agents each relay holds, by browser, learned from the frames this hub
  // forwards for it. A relay that goes away and does not come back within
  // relayAgentReleaseGraceMs has them released here, so the tabs they opened
  // become orphans other agents may close.
  private relayAgents = new Map<string, Map<string, string>>(); // relay instanceId -> agentId -> browser key
  private relayAgentReleaseTimers = new Map<string, ReturnType<typeof setTimeout>>();
  // Releases due in a browser that was not attached (Safari asleep), with the
  // attempts made so far. Sent once it attaches again.
  private queuedAgentReleases = new Map<string, Map<string, number>>(); // browser key -> agentId -> attempts
  private agentReleaseFlushTimers = new Map<string, ReturnType<typeof setTimeout>>();
  // Safari browsers this hub saw go quiet: key -> when the socket closed.
  private sleepingSafari = new Map<string, number>();
  // The same, as this process's hub reports it while it is a relay.
  private relaySleepingBrowsers: SleepingBrowserEntry[] = [];
  // Waits for a browser that ran out in this process: key -> when.
  private wakeTimedOutAt = new Map<string, number>();
  // The record on disk of when each Safari was last attached. Off until
  // rememberBrowsers() turns it on.
  private presence: BrowserPresence | null = null;

  // Relay mode state
  private hubConnection: WebSocket | null = null;
  private relayActiveExtRequests = new Map<string, ActiveRelayedExtRequest>();
  private relayExtRoutes = new Map<string, string>(); // ext request id -> the browser the hub said it came from
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private reconnectDelay = 0;
  private intentionalClose = false;
  private promotionInFlight = false;

  // Shared state
  private pendingRequests = new Map<string, PendingRequest>();
  private progressListeners = new Map<string, (progress: MCPResponse) => void>();
  private msgIdCounter = 0;
  private connected = false;
  private hubConnected = false;
  private activeHubInstanceId: string | null = null;
  private relayExtensionConnected = false;
  private relayCount = 0;
  private lastDisconnectReason: string | null = null;
  // Relay mode: what the hub last reported. The roster is null until a hub
  // sends one, and stays null against a hub that predates it.
  private relayLastExtensionHeartbeatAt: number | null = null;
  private relayExtensionAttachment: ExtensionAttachmentState | null = null;
  private relayBrowsers: BrowserRosterEntry[] | null = null;
  private relayRefusedBrowsers: BrowserRefusal[] = [];
  private relayHubVersion: string | null = null;

  // Handing the hub port to the long-lived local service
  private daemonHealthPort: number | null;
  private isDaemon: boolean;
  private daemonProbeTimeoutMs: number;
  private hubHandoffPollMs: number;
  private hubHandoffTimeoutMs: number;
  private hubHandoffDrainMs: number;
  private hubClaimRetryMs: number;
  private hubClaimRetryDelayMs: number;
  private hubClaimRetryTimer: ReturnType<typeof setTimeout> | null = null;
  private hubHandoff: HubHandoff | null = null;
  private hubClaimed = false;
  private takeoverInFlight = false;
  private daemonDeferrals = 0;
  // The hub socket that announced it is handing over to another relay; when
  // it closes this relay reconnects instead of competing for the port.
  private handoffNoticeSocket: WebSocket | null = null;
  // After this process took the hub over, its old relay socket stays open
  // only to finish what was already sent through it.
  private retiredHubConnection: WebSocket | null = null;
  private retiredHubSockets = new WeakSet<WebSocket>();
  private retiredRequestIds = new Set<string>();
  // How long an agent registered against a phone may send it nothing before
  // its place under the agent cap may be given to a newcomer.
  private phoneAgentIdleMs: number;

  // Which process holds the phone listeners. As the hub: the listeners this
  // process serves, told to its relays as 'phone-wifi' and 'phone-cable'. As
  // a relay: the ones its hub said it serves. A relay holds no listener its
  // hub serves, so a phone attaches to the hub and every process lists it.
  private phoneListenerOffer = new Set<PhoneListenerKind>();
  private relayHubPhoneListeners = new Set<PhoneListenerKind>();
  private phoneListenerWaitMs: number;
  /** What this computer is called on the local network, for a phone that asks (phone/lan-name.ts). */
  private lanName: () => Promise<string | null>;
  // When this relay lost its hub, while it is still finding the next one.
  private phoneRoleWaitSince: number | null = null;
  private phoneRoleWaitTimer: ReturnType<typeof setTimeout> | null = null;
  private phoneRoleListeners = new Set<() => void>();
  private lastPhoneRoles = '';

  constructor(options: WebSocketBridgeOptions = {}) {
    this.port = options.port ?? 7225;
    this.host = options.host ?? '127.0.0.1';
    if (!WebSocketBridge.isLoopbackBindHost(this.host)) {
      const error = new Error('BRIDGE_NON_LOOPBACK_BIND') as NodeJS.ErrnoException;
      error.code = 'BRIDGE_NON_LOOPBACK_BIND';
      throw error;
    }
    this.instanceId = options.instanceId ?? randomBytes(4).toString('hex');
    this.handshakeTimeoutMs = options.handshakeTimeoutMs ?? 2_000;
    this.relayHandshakeTimeoutMs = options.relayHandshakeTimeoutMs ?? 5_000;
    // 30s is deliberately not harmonic with the extension's own 25s mcp:ping,
    // so the two heartbeats interleave instead of beating against each other.
    // 90s is 3x that ping, so two consecutive extension misses are tolerated.
    this.extensionPingIntervalMs = options.extensionPingIntervalMs ?? 30_000;
    this.extensionHeartbeatTimeoutMs = options.extensionHeartbeatTimeoutMs ?? 90_000;
    this.promotionJitterMs = options.promotionJitterMs ?? 500;
    this.maxReconnectDelayMs = options.maxReconnectDelayMs ?? 30_000;
    this.legacyRelayBindingGraceMs = options.legacyRelayBindingGraceMs ?? LEGACY_RELAY_BINDING_GRACE_MS;
    const validWait = (value: unknown): value is number => typeof value === 'number'
      && Number.isFinite(value) && value >= 0;
    const identifyTimeout = options.extensionIdentifyTimeoutMs;
    this.extensionIdentifyTimeoutMs = validWait(identifyTimeout)
      ? identifyTimeout
      : EXTENSION_IDENTIFY_TIMEOUT_MS;
    const safariTimeout = options.safariIdentifyTimeoutMs;
    this.safariIdentifyTimeoutMs = validWait(safariTimeout)
      ? safariTimeout
      : validWait(identifyTimeout) ? identifyTimeout : SAFARI_IDENTIFY_TIMEOUT_MS;
    this.relayAgentReleaseGraceMs = validWait(options.relayAgentReleaseGraceMs)
      ? options.relayAgentReleaseGraceMs
      : RELAY_AGENT_RELEASE_GRACE_MS;
    this.agentReleaseFlushDelayMs = validWait(options.agentReleaseFlushDelayMs)
      ? options.agentReleaseFlushDelayMs
      : AGENT_RELEASE_FLUSH_DELAY_MS;
    const refusalTtl = options.browserRefusalTtlMs;
    this.browserRefusalTtlMs = typeof refusalTtl === 'number'
      && Number.isFinite(refusalTtl) && refusalTtl >= 0
      ? refusalTtl
      : BROWSER_REFUSAL_TTL_MS;
    // Safari Web Extensions send Origin: safari-web-extension://<UUID>, both
    // from a direct WebSocket and from the container app's native socket.
    this.allowedBrowserOrigins = options.allowedBrowserOrigins ??
      ['chrome-extension://', 'safari-web-extension://'];
    this.handleExtRequest = typeof options.handleExtRequest === 'function'
      ? options.handleExtRequest
      : null;
    this.capabilities = new Set(
      this.handleExtRequest && options.capabilities?.includes('agent-spawn')
        ? ['agent-spawn']
        : [],
    );
    if (options.capabilities?.includes('agent-spawn') && !this.handleExtRequest) {
      console.error(`[FSB Bridge ${this.instanceId}] Ignoring agent-spawn capability without a handler`);
    }
    this.isDaemon = options.daemon === true;
    this.daemonHealthPort = !this.isDaemon
      && Number.isInteger(options.daemonHealthPort)
      && (options.daemonHealthPort as number) > 0
      && (options.daemonHealthPort as number) <= 65_535
      ? options.daemonHealthPort as number
      : null;
    this.daemonProbeTimeoutMs = options.daemonProbeTimeoutMs ?? NATIVE_HOST_HEALTH_TIMEOUT_MS;
    this.hubHandoffPollMs = options.hubHandoffPollMs ?? DEFAULT_HUB_HANDOFF_POLL_MS;
    this.hubHandoffTimeoutMs = options.hubHandoffTimeoutMs ?? DEFAULT_HUB_HANDOFF_TIMEOUT_MS;
    this.hubHandoffDrainMs = options.hubHandoffDrainMs ?? DEFAULT_HUB_HANDOFF_DRAIN_MS;
    this.hubClaimRetryMs = options.hubClaimRetryMs ?? DEFAULT_HUB_CLAIM_RETRY_MS;
    this.hubClaimRetryDelayMs = this.hubClaimRetryMs;
    const agentIdle = options.phoneAgentIdleMs;
    this.phoneAgentIdleMs = typeof agentIdle === 'number' && Number.isFinite(agentIdle) && agentIdle >= 0
      ? agentIdle
      : AGENT_IDLE_RELEASE_MS;
    const listenerWait = options.phoneListenerWaitMs;
    this.phoneListenerWaitMs = validWait(listenerWait) ? listenerWait : PHONE_LISTENER_WAIT_MS;
    this.lanName = typeof options.lanName === 'function' ? options.lanName : systemLanName;
  }

  private static isLoopbackBindHost(host: string): boolean {
    return host === '127.0.0.1' || host === 'localhost' || host === '::1';
  }

  // --------------------------------------------------------------------------
  // Public API
  // --------------------------------------------------------------------------

  /**
   * Try to start as hub (WebSocket server on port 7225).
   * If the port is taken, fall back to relay mode (connect as client).
   *
   * A bridge that gives way to the local service first checks whether that
   * service is up and ready; if it is, the service either holds the hub port
   * or is about to take it, so this bridge joins as a relay without binding.
   */
  async connect(): Promise<void> {
    if (await this._daemonIsReady()) {
      console.error(`[FSB Bridge ${this.instanceId}] Local FSB service is running; joining its hub as a relay`);
      try {
        await this._startAsRelay({ promoteIfUnreachable: false });
        return;
      } catch {
        // The service answered but no hub took the connection. Drop the
        // failed socket and compete for the port the ordinary way.
        const stale = this.hubConnection;
        this.hubConnection = null;
        try {
          stale?.terminate();
        } catch {
          // Already closed.
        }
        console.error(`[FSB Bridge ${this.instanceId}] No hub answered as a relay; competing for port ${this.port}`);
      }
    }
    try {
      await this._startAsHub();
    } catch (err: unknown) {
      if ((err as NodeJS.ErrnoException).code === 'EADDRINUSE') {
        console.error(`[FSB Bridge ${this.instanceId}] Port ${this.port} in use, connecting as relay client`);
        await this._startAsRelay();
      } else {
        throw err;
      }
    }
  }

  /**
   * Gracefully shut down regardless of mode.
   */
  disconnect(): void {
    this.intentionalClose = true;

    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }

    for (const route of [...this.activeExtRequests.values()]) {
      this._abortExtRoute(route);
    }
    for (const [id, route] of [...this.relayActiveExtRequests]) {
      this._abortRelayedExtRequest(id, route.hubSocket);
    }

    if (this.mode === 'hub') {
      this._closeHubSockets();
    } else if (this.mode === 'relay') {
      if (this.hubConnection) {
        this.hubConnection.close();
        this.hubConnection = null;
      }
    }
    // A phone that came in through a listener of this process, the Wi-Fi
    // listener or the cable listener, is held in every mode and outlives a
    // hub that only gives up its port. A shutdown is where it goes.
    this._closeLocalPhones();
    if (this.retiredHubConnection) {
      this.retiredHubConnection.close();
      this.retiredHubConnection = null;
    }
    this.retiredRequestIds.clear();
    this.handoffNoticeSocket = null;
    this._cancelHubClaimRetry();

    // Phase 239 plan 03 -- IMPORTANT: do NOT change the rejection of pendingRequests
    // on disconnect (lines below). The MCP server's run_task tool catches
    // the resulting `Error('Bridge disconnected')` and resolves with sw_evicted: true
    // per CONTEXT.md D-05. Removing the rejection would cause sendAndWait Promises
    // to hang indefinitely on bridge disconnect.
    this._rejectPendingRequests('Bridge disconnected');
    this.progressListeners.clear();
    this.messageOrigin.clear();
    this.relayCapabilities.clear();
    this.activeExtRequests.clear();
    this.relayActiveExtRequests.clear();
    this.connected = false;
    this.hubConnected = false;
    this.activeHubInstanceId = null;
    this.relayExtensionConnected = false;
    this.relayCount = 0;
    this._clearBrowserState();
    this.mode = 'disconnected';
    this._notePhoneListenerRole();
    console.error(`[FSB Bridge ${this.instanceId}] Disconnected`);
  }

  /**
   * Send a message to the extension and wait for a response.
   * Works in both hub and relay modes.
   */
  async sendAndWait(
    msg: Omit<MCPMessage, 'id'>,
    options?: { timeout?: number; onProgress?: (p: MCPResponse) => void },
  ): Promise<Record<string, unknown>> {
    // A call that names a phone does not wait on this bridge's view of an
    // extension. A phone this process holds itself is reached on its own
    // socket in every mode (_localPhone), and one in the hub's roster is the
    // hub's to carry (_hubListsPhone).
    const held = this._localPhone(msg.browser);
    // A phone this relay is handing to the hub takes no new call. Once the hub
    // lists it the call goes there; until then it is not connected.
    if (held?.leaving && !this._hubListsPhone(msg.browser)) throw this._phoneLeavingError(held);
    const phone = held?.leaving ? null : held;
    if (!this.connected && !phone && !this._hubListsPhone(msg.browser)) {
      console.error(`[FSB Bridge ${this.instanceId}] sendAndWait: NOT CONNECTED (mode=${this.mode})`);
      throw new Error(FSB_ERROR_MESSAGES['extension_not_connected']);
    }

    // `browser` is routing for the hub, never part of what an extension reads.
    const { browser: requestedBrowser, ...body } = msg;
    const browser = typeof requestedBrowser === 'string' && requestedBrowser ? requestedBrowser : null;

    // Chosen before anything is registered: a browser that is not attached must
    // fail the call here, not after a pending entry and its timer exist.
    let slot: ExtensionSlot | null = phone;
    if (!slot && this.mode === 'hub') {
      slot = browser ? this.slots.get(browser) ?? null : this._defaultSlot();
      if (!slot) throw this._browserNotConnectedError(browser);
    }

    // A phone is sent nothing until its pairing is checked, and a registration
    // addressed to one is answered here and never sent (_preparePhoneSend).
    const phoneSend = slot?.kind === 'android' ? this._prepareLocalPhoneSend(slot, body) : null;
    if (phoneSend && 'answer' in phoneSend) return phoneSend.answer;

    const id = this.generateId();
    const fullMsg: MCPMessage = { id, ...(phoneSend?.frame ?? body) };
    const timeoutMs = options?.timeout ?? 30_000;

    console.error(`[FSB Bridge ${this.instanceId}] >> Sending: ${msg.type} (id=${id}, mode=${this.mode}, timeout=${timeoutMs}ms)`);

    return new Promise<Record<string, unknown>>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pendingRequests.delete(id);
        this.progressListeners.delete(id);
        if (this.mode === 'hub' || slot) this.messageOrigin.delete(id);
        console.error(`[FSB Bridge ${this.instanceId}] TIMEOUT: ${msg.type} (id=${id}) after ${timeoutMs}ms`);
        reject(new Error(`Request ${id} (${msg.type}) timed out after ${timeoutMs}ms`));
      }, timeoutMs);

      this.pendingRequests.set(id, {
        resolve: (resp: MCPResponse) => {
          const success = resp.payload?.success;
          const error = resp.payload?.error;
          console.error(`[FSB Bridge ${this.instanceId}] << Response: ${msg.type} (id=${id}) success=${success}${error ? ` error="${error}"` : ''}`);
          resolve(resp.payload);
        },
        reject,
        timeout: timer,
        browser: slot ? slot.key : null,
        ...(this.mode === 'relay' && !slot ? { relayBrowser: browser } : {}),
      });

      if (options?.onProgress) {
        this.progressListeners.set(id, options.onProgress);
      }

      if (slot) {
        // Send directly to the chosen browser
        this.messageOrigin.set(id, { origin: 'local', browser: slot.key });
        slot.socket.send(JSON.stringify(fullMsg));
      } else if (this.mode === 'relay') {
        // Send to hub for forwarding. The hub routes on `browser`. A hub that
        // sent no roster predates it and serves one browser: it is sent the
        // frame it has always understood.
        this.hubConnection!.send(JSON.stringify(
          browser && this.relayBrowsers !== null ? { ...fullMsg, browser } : fullMsg,
        ));
      }
    });
  }

  /** Whether this bridge can reach an extension (directly or via relay). */
  get isConnected(): boolean {
    // A phone counts. It is no extension, so the single-extension view says
    // nothing of it, and a server with only a phone must still take a call
    // that names it.
    return this.topology.extensionConnected
      || (this.browserRoster ?? []).some((entry) => entry.kind === 'android');
  }

  /** Whether one named browser is attached. False against a hub with no roster. */
  isConnectedTo(browser: string): boolean {
    return (this.browserRoster ?? []).some((entry) => entry.key === browser);
  }

  /**
   * The attached browsers. Null when this process relays through a hub that
   * predates the roster: that hub serves one browser and takes no `browser`.
   */
  get browserRoster(): BrowserRosterEntry[] | null {
    if (this.mode === 'hub') return this._hubRoster();
    return this._withLocalPhones(this.mode === 'relay' ? this.relayBrowsers : null);
  }

  /**
   * True while this process relays through a hub that predates the roster.
   * With no phone held here browserRoster says so by being null. With one
   * held here it lists that phone alone, which is not everything that can be
   * reached: the hub still serves its one browser and still takes no name.
   * This is how the routing layer goes on knowing what its hub is.
   */
  get hubTakesNoBrowser(): boolean {
    return this.mode === 'relay' && this.hubConnected && this.relayBrowsers === null;
  }

  /** Browsers that tried to attach and were turned away, with the reason. */
  get refusedBrowsers(): BrowserRefusal[] {
    if (this.mode === 'hub') return this._currentRefusals();
    // Aged here too: the hub may send nothing more once a refused browser
    // stops trying, for instance when the last browser left right after it.
    const now = Date.now();
    return this.relayRefusedBrowsers.filter((refusal) => isRefusalCurrent(refusal, now, this.browserRefusalTtlMs));
  }

  /** Current operating mode. */
  get currentMode(): BridgeMode {
    return this.mode;
  }

  /**
   * True when this bridge carries no work in either direction: no extension
   * request is being handled here or routed to a relay, no relay's message is
   * still waiting for the extension's answer, and no local sendAndWait call is
   * pending. A process that wants to exit without cutting a call short waits
   * for this.
   */
  isIdle(): boolean {
    return this.activeExtRequests.size === 0
      && this.relayActiveExtRequests.size === 0
      && this.messageOrigin.size === 0
      && this.pendingRequests.size === 0;
  }

  /**
   * Called by the long-lived local service once it is ready to answer the
   * extension. From then on, whenever this bridge is attached to a hub as a
   * relay, it asks that hub to hand the port over. A hub that predates the
   * request, or that is not set up to give way, simply keeps the port.
   */
  claimHub(): void {
    if (!this.isDaemon) return;
    this.hubClaimed = true;
    if (this.mode === 'relay' && this.hubConnected && this.hubConnection) {
      this._requestHubHandoff(this.hubConnection);
    }
  }

  /** The port the hub is bound to, or 0 when this process is not listening. */
  listeningPort(): number {
    const address = this.httpServer?.address();
    return address && typeof address === 'object' ? address.port : 0;
  }

  /**
   * Take in a phone socket that another listener of this process has already
   * authenticated: the Wi-Fi listener or the cable listener, which check the
   * pairing code or the stored secret themselves. The caller vouches for the
   * device with `authenticated: true`, and nothing else gets a socket in this
   * way. `link` is what the phone's roster entry says of how it is reached:
   * `wifi` when left out, `usb` from the cable listener. Whatever the link,
   * a socket taken in here is held by this process outside the hub's own
   * socket server.
   *
   * True when the socket now holds a slot. False when it was turned away: it
   * has then been closed and nothing was registered. 1008 when the device has
   * no live binding in the phone pairing file, 1013 when there is no room.
   */
  attachAuthenticatedDevice(
    socket: WsWebSocket,
    identity: { authenticated: true; deviceId: string; link?: 'usb' | 'wifi' },
  ): boolean {
    if (
      identity?.authenticated !== true
      || typeof identity.deviceId !== 'string'
      || parseDeviceOrigin(`${DEVICE_ORIGIN_PREFIX}${identity.deviceId}`) === null
    ) {
      throw new Error('identity is not authenticated');
    }
    if (identity.link !== undefined && identity.link !== 'usb' && identity.link !== 'wifi') {
      throw new Error('identity link is not usb or wifi');
    }
    // The caller's word is not taken for the binding: a device that is not
    // paired here, or whose pairing has run out, gets no slot and is sent nothing.
    if (!this._deviceBindingLive(identity.deviceId)) {
      this._closeDeviceUnauthenticated(socket);
      return false;
    }
    return this._attachDevice(socket, identity.deviceId, identity.link ?? 'wifi', 'listener');
  }

  /**
   * Whether a phone that holds no slot yet could be given one. The Wi-Fi
   * listener asks this before it spends a pairing code, as the hub port does
   * (_acceptDevicePair), so a full hub leaves the code good for a later try.
   */
  hasRoomForNewDevice(): boolean {
    return !this._noFreeBrowserSlot();
  }

  /**
   * Which phone listeners this process serves when it is the hub. Its relays
   * are told, in relay:welcome and relay:state, and then hold neither of
   * them: a phone attaches to the hub, and every process lists and reaches it
   * through the hub. Set by the listener controllers a server starts
   * (lan-start.ts), and withdrawn when they close.
   */
  offerPhoneListener(listener: PhoneListenerKind, offered: boolean): void {
    const had = this.phoneListenerOffer.has(listener);
    if (offered === had) return;
    if (offered) this.phoneListenerOffer.add(listener);
    else this.phoneListenerOffer.delete(listener);
    if (this.mode === 'hub') this._broadcastRelayState();
  }

  /**
   * What this process does with a phone listener now (PhoneListenerRole).
   *
   * The hub serves. So does a process that is not connected, and a relay of
   * a hub that does not serve that listener, which is how a relay of an older
   * hub keeps a phone of its own. A relay of a hub that serves it leaves it.
   * A relay that lost its hub waits for the next one, and serves once the
   * wait has run out with no hub found.
   */
  phoneListenerRole(listener: PhoneListenerKind): PhoneListenerRole {
    if (this.mode !== 'relay') return 'serve';
    if (this.hubConnected) return this.relayHubPhoneListeners.has(listener) ? 'leave' : 'serve';
    const since = this.phoneRoleWaitSince;
    return since !== null && Date.now() - since >= this.phoneListenerWaitMs ? 'serve' : 'wait';
  }

  /** Calls `onChange` when phoneListenerRole may have changed. Returns the step that stops it. */
  onPhoneListenerRole(onChange: () => void): () => void {
    this.phoneRoleListeners.add(onChange);
    return () => {
      this.phoneRoleListeners.delete(onChange);
    };
  }

  /**
   * Hand the phones that came in through one of this process's listeners to
   * the hub, once the hub serves that listener. Each is sent no new call and
   * is no longer listed. Its calls in flight are left to end, with the
   * phone's answer or their own timeout. Then its places under the agent cap
   * are given back and its socket is closed with 1012. The app reconnects on
   * any close, and its next dial reaches the hub's listener.
   *
   * True when the phones were handed over or there were none. False when the
   * hub stopped serving the listener before their calls ended: the phones
   * stay, and are listed and sent calls again.
   */
  async releaseListenerPhones(listener: PhoneListenerKind): Promise<boolean> {
    const link = listener === 'cable' ? 'usb' : 'wifi';
    const leaving = [...this.slots.values()].filter((slot) => (
      slot.kind === 'android' && slot.cameIn === 'listener' && slot.link === link
    ));
    if (leaving.length === 0) return true;
    for (const slot of leaving) slot.leaving = true;
    const current = (slot: ExtensionSlot): boolean => this.slots.get(slot.key) === slot;
    while (
      this.phoneListenerRole(listener) === 'leave'
      && leaving.some((slot) => current(slot) && this._phoneCallInFlight(slot))
    ) {
      await new Promise<void>((resolve) => {
        const timer = setTimeout(resolve, PHONE_HANDOVER_POLL_MS);
        timer.unref?.();
      });
    }
    if (this.phoneListenerRole(listener) !== 'leave') {
      for (const slot of leaving) slot.leaving = false;
      return false;
    }
    for (const slot of leaving) {
      if (!current(slot)) continue;
      this._releasePhoneClaims(slot);
      if (slot.socket.readyState !== WebSocket.OPEN) continue;
      console.error(`[FSB Bridge ${this.instanceId}] Handing ${slot.key} to the hub, which takes phones on the ${listener} listener`);
      slot.socket.close(PHONE_HANDOVER_CLOSE_CODE, PHONE_HANDOVER_CLOSE_REASON);
    }
    return true;
  }

  get topology(): BridgeTopologyState {
    // Whether a browser's extension is attached. A phone is none: it is in
    // the roster below and is not what this field is about. As the hub that
    // is the default slot, the same answer the hub gives its relays
    // (_relayView). As a relay it is what the hub's roster says, less a
    // roster of phones alone. With no phone attached anywhere both are what
    // they always were: a hub's flag is true exactly when it holds a slot,
    // and a relay's when its hub lists a browser.
    const extensionConnected = this.mode === 'hub'
      ? this._defaultSlot() !== null
      : this.relayExtensionConnected
        && (this.relayBrowsers === null || this.relayBrowsers.some((entry) => entry.kind !== 'android'));
    return {
      instanceId: this.instanceId,
      mode: this.mode,
      hubConnected: this.mode === 'hub' ? this.httpServer?.listening === true : this.hubConnected,
      extensionConnected,
      relayCount: this.mode === 'hub' ? this.relayClients.size : this.relayCount,
      pendingRequestCount: this.pendingRequests.size,
      activeHubInstanceId: this.mode === 'hub' ? this.instanceId : this.activeHubInstanceId,
      lastExtensionHeartbeatAt: this.lastExtensionHeartbeatAt,
      lastDisconnectReason: this.lastDisconnectReason,
      extensionAttachment: this.extensionAttachment,
      browsers: this.browserRoster,
      refusedBrowsers: this.refusedBrowsers,
      hubVersion: this.mode === 'hub' ? FSB_MCP_VERSION : this.relayHubVersion,
    };
  }

  // --------------------------------------------------------------------------
  // Browser slots
  // --------------------------------------------------------------------------

  // The single-browser names below are kept as views of the default slot. With
  // one browser attached they mean exactly what the fields they replace meant.

  private get extensionClient(): WsWebSocket | null {
    return this._defaultSlot()?.socket ?? null;
  }

  private get extensionHeartbeatCount(): number {
    return this._defaultSlot()?.heartbeatCount ?? 0;
  }

  private get lastExtensionHeartbeatAt(): number | null {
    return this.mode === 'hub'
      ? this._defaultSlot()?.lastHeartbeatAt ?? null
      : this.relayLastExtensionHeartbeatAt;
  }

  private get extensionAttachment(): ExtensionAttachmentState | null {
    return this.mode === 'hub'
      ? this._defaultSlot()?.attachment ?? null
      : this.relayExtensionAttachment;
  }

  /**
   * The browser a call lands in when it names none. The rule is the sessions'
   * own (pickDefaultBrowser): a Chromium browser before Safari, then the most
   * recently focused, then one with a window, then whichever attached first.
   */
  private _defaultSlot(): ExtensionSlot | null {
    if (this.slots.size === 0) return null;
    const key = pickDefaultBrowser(this._hubRoster());
    return key ? this.slots.get(key) ?? null : null;
  }

  private _slotOf(ws: WsWebSocket): ExtensionSlot | null {
    for (const slot of this.slots.values()) {
      if (slot.socket === ws) return slot;
    }
    return null;
  }

  private _hubRoster(): BrowserRosterEntry[] {
    return [...this.slots.values()].map((slot) => ({
      key: slot.key,
      kind: slot.kind,
      // A Chromium Origin is the extension id, and the browser sets it, so it
      // is preferred to what the extension says about itself.
      extensionId: extensionIdOfOrigin(slot.origin) ?? slot.attachment?.extensionId ?? null,
      extensionVersion: slot.attachment?.extensionVersion ?? null,
      installInstanceId: slot.attachment?.installInstanceId ?? null,
      windows: slot.attachment?.normalWindowCount ?? null,
      authorized: this.acceptedSocketMetadata.get(slot.socket)?.extAuthorized === true,
      focusedAt: slot.focusedAt,
      connectedAt: slot.connectedAt,
      since: slot.since,
      ...(slot.kind === 'android' ? this._phoneRosterFields(slot) : {}),
    }));
  }

  /**
   * What a phone's roster entry says in place of an extension's fields. A
   * phone has no extension, reports no windows and no focus, and is named
   * after its device. It is authorized because it proved its own secret:
   * the socket flag the browsers' answer reads is about extension authority,
   * which a phone never has.
   */
  private _phoneRosterFields(slot: ExtensionSlot): Partial<BrowserRosterEntry> {
    return {
      kind: 'android',
      extensionId: null,
      extensionVersion: null,
      installInstanceId: slot.deviceId ?? null,
      windows: null,
      authorized: true,
      focusedAt: null,
      ...(slot.link ? { link: slot.link } : {}),
    };
  }

  /**
   * Which install a socket is. Two profiles of one extension share an Origin
   * and differ in the install id each made for itself, so both are needed.
   * Safari gives its extension a new Origin on every launch, so there the
   * install id stands alone. A build that reports no install id is one
   * identity per extension: its profiles cannot be told apart.
   */
  private _identityOf(kind: BrowserKind, origin: string, installId: string | null): string {
    return `${kind === 'safari' ? 'safari' : origin}\n${installId ?? ''}`;
  }

  /**
   * The key an install is attached under: the one it had before, or the
   * shortest one no other install has had. Null when every candidate is taken,
   * which takes ten installs whose ids start the same way.
   */
  private _keyFor(kind: BrowserKind, origin: string, identity: string, installId: string | null): string | null {
    const known = this.identityKeys.get(identity);
    if (known) return known;
    // A key is never taken back from an install, so that it can never come to
    // mean another one. Past this many installs in one process no more are
    // named, which no real machine reaches.
    if (this.identityKeys.size >= MAX_REMEMBERED_IDENTITIES) return null;
    for (const candidate of browserKeyCandidates(kind, extensionIdOfOrigin(origin), installId)) {
      const holder = this.keyIdentities.get(candidate);
      if (holder !== undefined && holder !== identity) continue;
      this.identityKeys.set(identity, candidate);
      this.keyIdentities.set(candidate, identity);
      return candidate;
    }
    return null;
  }

  private _browserNotConnectedError(browser: string | null): BrowserNotConnectedError {
    const error = new Error('browser_not_connected') as BrowserNotConnectedError;
    error.code = 'BROWSER_NOT_CONNECTED';
    error.browser = browser;
    error.connectedBrowsers = [...this.slots.keys()];
    return error;
  }

  private _noteBrowserRefusal(origin: string, reason: string): void {
    // Re-inserted so the map stays ordered by the latest refusal.
    this.browserRefusals.delete(origin);
    if (this.browserRefusals.size >= MAX_BROWSER_REFUSALS) {
      const oldest = this.browserRefusals.keys().next().value;
      if (oldest !== undefined) this.browserRefusals.delete(oldest);
    }
    this.browserRefusals.set(origin, {
      kind: browserKindOf(origin),
      reason: reason.slice(0, MAX_REFUSAL_REASON_LENGTH),
      at: Date.now(),
      extensionId: extensionIdOfOrigin(origin),
    });
  }

  /**
   * The refusals that still hold. One for the pin holds only while that pin
   * does, and the pin is released by `pair --reset` in another process, so it
   * is read again here and a refusal it no longer explains is forgotten. Safari
   * needs this most: it connects with a new Origin on every launch, so a later
   * launch attaching never clears what an earlier one was refused for, and a
   * session in that Safari would go on being told to release a pairing that
   * no longer exists. The pin is read only while such a refusal is listed.
   *
   * Any other refusal holds only while its browser keeps trying. Every try is
   * noted afresh, so one not renewed within the TTL is from a browser that has
   * stopped, and the user is no longer told to close what is already closed.
   */
  private _currentRefusals(): BrowserRefusal[] {
    if ([...this.browserRefusals.values()].some((refusal) => refusal.reason === PIN_REFUSAL)) {
      const pinnedOrigin = readBridgeAuthState()?.allowedExtensionOrigin ?? null;
      for (const [origin, refusal] of this.browserRefusals) {
        if (refusal.reason === PIN_REFUSAL && !outsideBrowserPin(origin, pinnedOrigin)) {
          this.browserRefusals.delete(origin);
        }
      }
    }
    const now = Date.now();
    for (const [origin, refusal] of this.browserRefusals) {
      if (!isRefusalCurrent(refusal, now, this.browserRefusalTtlMs)) this.browserRefusals.delete(origin);
    }
    return [...this.browserRefusals.values()];
  }

  /** Forget everything known about attached browsers, in either mode. */
  private _clearBrowserState(): void {
    this.relayLastExtensionHeartbeatAt = null;
    this.relayExtensionAttachment = null;
    this.relayBrowsers = null;
    this.relayRefusedBrowsers = [];
    this.relayHubVersion = null;
    this.relayHubPhoneListeners.clear();
    this.legacyRelayBrowsers.clear();
    this.slotGoneAt.clear();
    this.browserRefusals.clear();
    this.lastFocusedAt.clear();
    this.firstAttachedAt.clear();
    this.relayExtRoutes.clear();
  }

  /** Generate a unique message ID with instance prefix. */
  generateId(): string {
    return `mcp_${this.instanceId}_${++this.msgIdCounter}_${Date.now()}`;
  }

  // --------------------------------------------------------------------------
  // Hub mode
  // --------------------------------------------------------------------------

  private _startAsHub(): Promise<void> {
    return new Promise<void>((resolve, reject) => {
      const wss = new WebSocketServer({
        noServer: true,
        handleProtocols: (protocols, request) => {
          // The phone app offers no subprotocol. A phone that does offer some
          // is answered as it always was, so its upgrade completes: it is not
          // an extension whichever one it is given (_classifyUpgrade).
          if (this._deviceIdOfUpgrade(request) !== null && !protocols.has(FSB_EXT_PROTOCOL)) {
            return protocols.values().next().value || false;
          }
          return protocols.has(FSB_EXT_PROTOCOL) ? FSB_EXT_PROTOCOL : false;
        },
      });
      const httpServer = createServer((_req, res) => {
        res.writeHead(404, { 'content-type': 'text/plain' });
        res.end('Not found');
      });
      this.wss = wss;
      this.httpServer = httpServer;
      let startupSettled = false;

      httpServer.on('upgrade', (req, socket, head) => {
        const classification = this._classifyUpgrade(req);
        if (!classification) {
          this._rejectUpgrade(socket);
          return;
        }

        wss.handleUpgrade(req, socket, head, (ws) => {
          this.acceptedSocketMetadata.set(ws, classification);
          wss.emit('connection', ws, req);
        });
      });

      httpServer.on('clientError', (_error, socket) => {
        this._rejectUpgrade(socket);
      });

      httpServer.on('listening', () => {
        startupSettled = true;
        this.mode = 'hub';
        // A Safari the old hub knew to be asleep is still asleep.
        for (const entry of this.relaySleepingBrowsers) {
          if (!this.sleepingSafari.has(entry.key)) this.sleepingSafari.set(entry.key, entry.lastSeenAt);
        }
        this.hubConnected = true;
        this.activeHubInstanceId = this.instanceId;
        this.relayExtensionConnected = false;
        this.relayCount = 0;
        this.lastDisconnectReason = null;
        this.relayHubPhoneListeners.clear();
        console.error(`[FSB Bridge ${this.instanceId}] Hub mode: WebSocket server listening on ${this.host}:${this.port}`);
        // As the hub this process serves the phone listeners.
        this._notePhoneListenerRole();
        resolve();
      });

      httpServer.on('error', (err: NodeJS.ErrnoException) => {
        if (!startupSettled) {
          startupSettled = true;
          this._closeHubServers();
          this.hubConnected = false;
          reject(err);
          return;
        }

        // Post-startup the instance fields may already belong to a newer
        // _startAsHub. A late error from an older server must close only that
        // server -- otherwise it tears down a healthy listener someone else
        // just bound.
        if (this.httpServer !== httpServer) {
          try {
            wss.close();
          } catch {
            // A noServer WebSocketServer may not have accepted a socket yet.
          }
          if (httpServer.listening) {
            try {
              httpServer.close();
            } catch {
              // The server may already be closing after the error.
            }
          }
          return;
        }

        const errorCode = typeof err.code === 'string' ? err.code.toLowerCase() : undefined;
        // Separate events so a burst of accept failures cannot coalesce away
        // the one line that records the listener actually dying.
        const logged = logBridgeEvent({
          event: httpServer.listening ? 'hub_server_error' : 'hub_listener_lost',
          instanceId: this.instanceId,
          reason: errorCode,
        });

        // Node keeps the listening handle open after an accept failure such as
        // EMFILE, so the hub is still serving. Tearing it down here would turn
        // a transient error into an outage. Such failures can repeat once per
        // incoming connection, hence the coalesced log.
        if (httpServer.listening) {
          if (logged) {
            console.error(`[FSB Bridge ${this.instanceId}] Hub HTTP server error (still listening):`, err.message);
          }
          return;
        }

        // The listener is really gone. Staying in 'hub' mode would leave the
        // extension and every relay attached to a hub that accepts nobody and
        // never demotes, so drop them all and compete for the port again --
        // the same path a relay takes when its hub disappears.
        console.error(`[FSB Bridge ${this.instanceId}] Hub HTTP server error, listener lost:`, err.message);
        this._abandonHub('hub_server_error');
        void this._attemptPromotion();
      });

      wss.on('connection', (ws: WsWebSocket) => {
        this._handleNewConnection(ws);
      });

      wss.on('error', (err: Error) => {
        console.error(`[FSB Bridge ${this.instanceId}] Hub WebSocket server error:`, err.message);
      });

      httpServer.listen(this.port, this.host);
    });
  }

  private _closeHubServers(): void {
    const wss = this.wss;
    const httpServer = this.httpServer;
    this.wss = null;
    this.httpServer = null;

    if (wss) {
      try {
        wss.close();
      } catch {
        // A noServer WebSocketServer may not have accepted a socket yet.
      }
    }
    if (httpServer?.listening) {
      try {
        httpServer.close();
      } catch {
        // The server may already be closing after an error.
      }
    }
  }

  /** Close every socket and server this process holds as hub. */
  private _closeHubSockets(): void {
    this._clearHubHandoff();
    this._clearAgentReleases();
    for (const [id, ws] of this.relayClients) {
      ws.close();
      this.relayClients.delete(id);
      this.relayCapabilities.delete(id);
    }
    // A phone that came in through a listener of this process, the Wi-Fi
    // listener or the cable listener, is not one of the hub's sockets. It is
    // taken out here and put back below, so it stays when the port goes.
    const listenerPhones = this._takeListenerPhones();
    // Cleared before close() so each socket's own close handler sees a stale
    // slot and leaves the bridge state to the caller.
    const slots = [...this.slots.values()];
    this.slots.clear();
    for (const slot of slots) {
      this._stopSlotLiveness(slot);
      slot.socket.close();
    }
    for (const slot of listenerPhones) this.slots.set(slot.key, slot);
    // A phone that came in by the port is gone from this process now, and so
    // are the places its agents held under the cap: its socket may take ws's
    // 30 seconds to finish closing. Given back with the kept phones in the
    // map again, so an agent that is also on one of them keeps its place.
    for (const slot of slots) {
      if (slot.kind === 'android') this._releasePhoneClaims(slot);
    }
    // Every relay's socket was closed above, taken out of the map first, so
    // none of their close handlers gives back what its relay had registered
    // against a phone that stays.
    this._releaseRelayPhoneClaims(null);
    const pending = [...this.pendingExtensions];
    this.pendingExtensions.clear();
    for (const [socket, waiting] of pending) {
      if (waiting.timer) clearTimeout(waiting.timer);
      socket.close();
    }
    for (const timer of this.legacyBindingTimers) clearTimeout(timer);
    this.legacyBindingTimers.clear();
    this._closeHubServers();
    // A phone waiting to authenticate came in through the port this process
    // gives up. It is closed with its deadline, so it cannot attach later to
    // a process that is no longer the hub. A relay candidate is left
    // open, and is only kept from pairing a phone.
    for (const [socket, endWait] of [...this.deviceCandidates]) {
      if (endWait()) socket.close(1001, 'Hub closed');
    }
    for (const socket of this.handshakeTimers.keys()) this.releasedCandidates.add(socket);
    for (const [, timer] of this.handshakeTimers) {
      clearTimeout(timer);
    }
    this.handshakeTimers.clear();
  }

  private _rejectPendingRequests(message: string, reason?: string): void {
    for (const [id, pending] of this.pendingRequests) {
      clearTimeout(pending.timeout);
      const error = new Error(message) as BridgeDisconnectError;
      if (reason) error.bridgeDisconnectReason = reason;
      pending.reject(error);
      this.pendingRequests.delete(id);
    }
  }

  /**
   * Leave hub mode without shutting down: unlike disconnect() this is not
   * intentional, so the caller is expected to compete for the port again.
   */
  private _abandonHub(reason: string): void {
    for (const route of [...this.activeExtRequests.values()]) {
      this._abortExtRoute(route);
    }
    this._closeHubSockets();
    // Only the phones that came in through a listener of this process are
    // still held. A call in flight to one of them is not failed with the
    // hub's own calls below.
    const putBackHeldPhoneCalls = this._setAsideHeldPhoneCalls();
    this._rejectPendingRequests('Bridge disconnected', reason);
    this.progressListeners.clear();
    this.messageOrigin.clear();
    putBackHeldPhoneCalls();
    this.relayCapabilities.clear();
    this.activeExtRequests.clear();
    this.connected = false;
    this.hubConnected = false;
    this.activeHubInstanceId = null;
    this._clearBrowserState();
    this.mode = 'disconnected';
    this.lastDisconnectReason = reason;
    this._notePhoneListenerRole();
  }

  /** Whether a pending call went to a phone this process holds itself, on that phone's own socket. */
  private _heldPhoneCall(pending: PendingRequest): boolean {
    return pending.browser !== null && this._localPhone(pending.browser) !== null;
  }

  /**
   * Take the calls in flight to a phone this process holds out of the three
   * maps a change of hub empties (the pending calls, their progress
   * listeners, their routes), and hand back the step that puts them in again.
   *
   * A phone that came in through the Wi-Fi listener or the cable listener is
   * none of the hub's sockets. Its socket stays open when the hub is lost,
   * handed over, or left, the phone goes on to do what it was asked, and its
   * answer has to find its caller. Failing
   * such a call as a lost connection tells the caller to repeat something
   * that was carried out. It still ends as any call to a phone does: with the
   * phone's answer, with its own timeout, or when the phone's socket closes.
   */
  private _setAsideHeldPhoneCalls(): () => void {
    const held: Array<{
      id: string;
      pending: PendingRequest;
      progress: ((progress: MCPResponse) => void) | undefined;
      route: MessageRoute | undefined;
    }> = [];
    for (const [id, pending] of this.pendingRequests) {
      if (!this._heldPhoneCall(pending)) continue;
      held.push({ id, pending, progress: this.progressListeners.get(id), route: this.messageOrigin.get(id) });
      this.pendingRequests.delete(id);
      this.progressListeners.delete(id);
      this.messageOrigin.delete(id);
    }
    return () => {
      for (const { id, pending, progress, route } of held) {
        this.pendingRequests.set(id, pending);
        if (progress) this.progressListeners.set(id, progress);
        if (route) this.messageOrigin.set(id, route);
      }
    };
  }

  private _activePort(): number {
    const address = this.httpServer?.address();
    return address && typeof address === 'object' ? address.port : this.port;
  }

  private _singleRawHeader(req: IncomingMessage, name: string): string | null {
    const values: string[] = [];
    for (let index = 0; index < req.rawHeaders.length; index += 2) {
      if (req.rawHeaders[index]?.toLowerCase() === name) {
        values.push(req.rawHeaders[index + 1] ?? '');
      }
    }
    return values.length === 1 && values[0].length > 0 ? values[0] : null;
  }

  private _hasRawHeader(req: IncomingMessage, name: string): boolean {
    for (let index = 0; index < req.rawHeaders.length; index += 2) {
      if (req.rawHeaders[index]?.toLowerCase() === name) return true;
    }
    return false;
  }

  private _hasAllowedHost(req: IncomingMessage): boolean {
    const hostHeader = this._singleRawHeader(req, 'host');
    if (!hostHeader || typeof req.headers.host !== 'string') return false;
    const normalized = hostHeader.toLowerCase();
    if (req.headers.host.toLowerCase() !== normalized) return false;

    const port = this._activePort();
    const allowed = new Set([
      `127.0.0.1:${port}`,
      `localhost:${port}`,
      ...(this.host === '::1' ? [`[::1]:${port}`] : []),
    ]);
    return allowed.has(normalized);
  }

  private _parseBrowserOrigin(req: IncomingMessage): string | null | false {
    if (!this._hasRawHeader(req, 'origin')) return null;
    const originHeader = this._singleRawHeader(req, 'origin');
    if (!originHeader || typeof req.headers.origin !== 'string' || originHeader.includes(',')) {
      return false;
    }

    try {
      const parsed = new URL(originHeader);
      if (
        (parsed.protocol !== 'chrome-extension:' && parsed.protocol !== 'safari-web-extension:')
        || !parsed.host
        || parsed.port
        || parsed.username
        || parsed.password
        || (parsed.pathname !== '' && parsed.pathname !== '/')
        || parsed.search
        || parsed.hash
      ) {
        return false;
      }
      const canonical = `${parsed.protocol}//${parsed.host}`;
      if (originHeader !== canonical && originHeader !== `${canonical}/`) return false;
      if (!this.allowedBrowserOrigins.some((allowedOrigin) =>
        allowedOrigin.endsWith('://')
          ? canonical.startsWith(allowedOrigin)
          : canonical === allowedOrigin)) {
        return false;
      }
      return canonical;
    } catch {
      return false;
    }
  }

  private _classifyUpgrade(req: IncomingMessage): AcceptedSocketMetadata | null {
    if (!this._hasAllowedHost(req)) {
      logBridgeEvent({ event: 'upgrade_rejected_host', instanceId: this.instanceId });
      return null;
    }

    // A phone names its device in its Origin. It is asked first: the browser
    // parser below refuses the scheme, and the extension-origin pin is about
    // browsers only. The socket is no extension candidate and holds no
    // extension authority. It proves itself with its first frame
    // (_holdDeviceCandidate) before it is anything at all.
    const deviceId = this._deviceIdOfUpgrade(req);
    if (deviceId !== null) {
      return { browserOrigin: null, extAuthorized: false, sessionId: null, unauthorizedSent: false, deviceId };
    }

    const browserOrigin = this._parseBrowserOrigin(req);
    if (browserOrigin === false) return null;
    const state = readBridgeAuthState();

    if (browserOrigin && outsideBrowserPin(browserOrigin, state?.allowedExtensionOrigin ?? null)) {
      // This rejection is a bare 403 with no WebSocket, no close code and no
      // reason, so the extension sees an indistinguishable generic failure and
      // retries forever. Naming the pin and its cure here is the only place the
      // answer can surface. Gated on the journal's write decision so a retry
      // loop cannot flood stderr.
      if (logBridgeEvent({
        event: 'upgrade_rejected_origin_pin',
        instanceId: this.instanceId,
        origin: browserOrigin,
        pinnedOrigin: state?.allowedExtensionOrigin,
      })) {
        console.error(
          `[FSB Bridge ${this.instanceId}] Refusing upgrade from ${browserOrigin}: `
          + `bridge pairing is bound to ${state?.allowedExtensionOrigin}. `
          + 'Cure: npx -y fsb-mcp-server@latest pair --reset',
        );
      }
      // A refused upgrade is a bare 403 and carries no reason to the browser,
      // so the reason is kept here for status, doctor and tool errors.
      this._noteBrowserRefusal(browserOrigin, 'extension_origin_pin_mismatch');
      this.lastDisconnectReason = 'extension_origin_pin_mismatch';
      this._broadcastRelayState();
      return null;
    }

    let extAuthorized = false;
    let sessionId = state?.sessionId ?? null;
    if (browserOrigin && state && authenticateBridgeProtocols(req.headers['sec-websocket-protocol'], state)) {
      try {
        const boundState = state.allowedExtensionOrigin === null
          ? bindAllowedExtensionOrigin(browserOrigin)
          : state;
        extAuthorized = boundState.allowedExtensionOrigin === browserOrigin
          && authenticateBridgeProtocols(req.headers['sec-websocket-protocol'], boundState);
        if (!extAuthorized) return null;
        sessionId = boundState.sessionId;
      } catch {
        return null;
      }
    }

    if (browserOrigin && !extAuthorized) {
      // Worth recording precisely because it is the normal, healthy state for
      // an unpaired extension: ordinary browser tools work fine, only the
      // reverse channel is gated. From the outside it is indistinguishable
      // from the broken case, so the journal is where the difference lives.
      logBridgeEvent({
        event: 'upgrade_accepted_unauthorized',
        instanceId: this.instanceId,
        origin: browserOrigin,
      });
    }

    return {
      browserOrigin: browserOrigin || null,
      extAuthorized,
      sessionId,
      unauthorizedSent: false,
    };
  }

  private _rejectUpgrade(socket: Duplex): void {
    if (socket.destroyed) return;
    try {
      socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\nContent-Length: 0\r\n\r\n');
    } catch {
      socket.destroy();
    }
  }

  private _parseRelayHello(raw: string): RelayHello | null {
    try {
      const parsed = JSON.parse(raw) as Record<string, unknown>;
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
      const keys = Object.keys(parsed);
      if (keys.some((key) => key !== 'type' && key !== 'instanceId' && key !== 'capabilities')) {
        return null;
      }
      if (
        parsed.type !== 'relay:hello'
        || typeof parsed.instanceId !== 'string'
        || parsed.instanceId.length === 0
        || parsed.instanceId.length > 200
        || parsed.instanceId.trim() !== parsed.instanceId
      ) {
        return null;
      }
      if (Object.prototype.hasOwnProperty.call(parsed, 'capabilities')) {
        if (
          !Array.isArray(parsed.capabilities)
          || parsed.capabilities.length > 1
          || parsed.capabilities.some((capability) => capability !== 'agent-spawn')
        ) {
          return null;
        }
      }
      return parsed as unknown as RelayHello;
    } catch {
      return null;
    }
  }

  /**
   * Browser-Origin sockets are extension candidates. Origin-less sockets must
   * prove that they are an MCP relay with a valid relay:hello before the short
   * handshake deadline; they never fall through to extension authority.
   */
  private _handleNewConnection(ws: WsWebSocket): void {
    const metadata = this.acceptedSocketMetadata.get(ws);
    if (!metadata) {
      ws.close(1008, 'Socket classification unavailable');
      return;
    }

    // A phone that is already paired. It is held for its device:auth frame and
    // never becomes an extension candidate.
    if (metadata.deviceId) {
      this._holdDeviceCandidate(ws, metadata.deviceId);
      return;
    }

    if (metadata.browserOrigin) {
      this._acceptExtensionSocket(ws, metadata.browserOrigin);
      return;
    }

    // A frame that breaks the protocol makes ws emit 'error' on the socket,
    // and an 'error' event nobody listens for is thrown. Until this socket
    // says what it is it has no other listener, and one whose pairing code is
    // refused never gets one. A relay keeps the handler it is given when it
    // registers. Anything else is dropped at once: a socket that has proved
    // nothing, or a phone that paired here. Nothing the peer sent is logged.
    ws.on('error', () => {
      if (![...this.relayClients.values()].includes(ws)) ws.terminate();
    });

    let identified = false;

    const onMessage = (data: Buffer | string): void => {
      const raw = typeof data === 'string' ? data : data.toString();
      if (identified) return;
      identified = true;
      clearTimeout(handshakeTimer);
      this.handshakeTimers.delete(ws);
      // A phone pairing with a code has no device id yet, so no Origin either.
      if (this._isDevicePairFrame(raw)) {
        if (this.releasedCandidates.has(ws)) {
          // It came in before this process gave up the hub: it is closed, and the code stays unspent.
          ws.close(1001, 'Hub closed');
          return;
        }
        this._acceptDevicePair(ws, raw);
        return;
      }
      const hello = this._parseRelayHello(raw);
      if (!hello) {
        ws.close(1008, 'Relay handshake required');
        return;
      }
      this._registerRelayClient(ws, hello);
    };

    ws.on('message', onMessage);

    // An Origin-less socket that does not identify itself is never an extension.
    const handshakeTimer = setTimeout(() => {
      if (!identified) {
        identified = true;
        this.handshakeTimers.delete(ws);
        ws.close(1008, 'Relay handshake required');
      }
    }, this.handshakeTimeoutMs);

    this.handshakeTimers.set(ws, handshakeTimer);

    ws.on('close', () => {
      if (!identified) {
        identified = true;
        clearTimeout(handshakeTimer);
        this.handshakeTimers.delete(ws);
      }
    });
  }

  /**
   * Take an extension socket in. It is heard from at once, because its first
   * frame is what names it, but it becomes a browser only in _attachExtension.
   */
  private _acceptExtensionSocket(ws: WsWebSocket, origin: string): void {
    if (this.slots.size + this.pendingExtensions.size >= MAX_BROWSER_SLOTS) {
      ws.on('error', () => ws.terminate()); // A refused socket is closing, and a frame that breaks the protocol on it must not be an 'error' nobody hears.
      this._refuseExtension(ws, origin, 'browser_limit_reached', 'Too many browsers attached');
      return;
    }

    ws.on('message', (data: Buffer | string) => {
      this._handleExtensionMessage(ws, typeof data === 'string' ? data : data.toString());
    });
    ws.on('error', (err: Error) => {
      console.error(`[FSB Bridge ${this.instanceId}] Extension error:`, err.message);
    });
    ws.on('close', () => {
      const waiting = this.pendingExtensions.get(ws);
      if (waiting?.timer) clearTimeout(waiting.timer);
      this.pendingExtensions.delete(ws);
      // A socket can use the reverse channel before it is named, and one that
      // is turned away never gets a slot whose close would settle its routes.
      this._abortRoutesForOrigin(ws);
    });

    const identifyTimeout = browserKindOf(origin) === 'safari'
      ? this.safariIdentifyTimeoutMs
      : this.extensionIdentifyTimeoutMs;
    if (identifyTimeout <= 0) {
      this._attachExtension(ws, origin, null);
      return;
    }
    const timer = setTimeout(() => {
      const waiting = this.pendingExtensions.get(ws);
      if (!waiting) return;
      waiting.timer = null;
      this._attachExtension(ws, origin, null);
    }, identifyTimeout);
    timer.unref?.();
    this.pendingExtensions.set(ws, { origin, timer });
  }

  private _refuseExtension(ws: WsWebSocket, origin: string, reason: string, closeReason: string): void {
    // Coalesced: an extension that keeps retrying lands here once per attempt,
    // which is how a single lockout produced tens of thousands of identical
    // lines in the field.
    if (logBridgeEvent({
      event: 'extension_slot_refused',
      instanceId: this.instanceId,
      origin,
      ...(reason === 'extension_slot_held' ? {} : { reason }),
    })) {
      console.error(reason === 'extension_slot_held'
        ? `[FSB Bridge ${this.instanceId}] Unprivileged extension candidate cannot replace active extension`
        : `[FSB Bridge ${this.instanceId}] Refusing extension socket (${reason})`);
    }
    if (reason !== 'extension_slot_held') this._noteBrowserRefusal(origin, reason);
    ws.close(1008, closeReason);
  }

  /**
   * Make an accepted socket a browser. `report` is its first state frame, or
   * null for a build that sent none in time.
   *
   * Only a socket that is the same install as an attached one contests its
   * slot, and it wins only with pairing authority, as a second socket always
   * has. Another profile is another install and takes a slot of its own.
   */
  private _attachExtension(ws: WsWebSocket, origin: string, report: ExtensionStateReport | null): void {
    const waiting = this.pendingExtensions.get(ws);
    if (waiting?.timer) clearTimeout(waiting.timer);
    this.pendingExtensions.delete(ws);
    if (ws.readyState !== WebSocket.OPEN) return;

    // The pin is checked when a socket upgrades, but one that upgraded before
    // the pin was bound can still be saying which install it is when a paired
    // browser attaches and closes what lies outside the pin. It is held to the
    // pin here, when it would become a browser, so the outcome is the same
    // whichever of them came first.
    const pinnedOrigin = readBridgeAuthState()?.allowedExtensionOrigin ?? null;
    if (outsideBrowserPin(origin, pinnedOrigin)) {
      this._refuseExtension(ws, origin, 'extension_origin_pin_mismatch', 'Bridge pairing is bound to another browser');
      // Relays learn why at once, as they do for a refused upgrade.
      this._broadcastRelayState();
      return;
    }

    const kind = browserKindOf(origin);
    const installId = compactInstallId(report?.attachment.installInstanceId);
    const identity = this._identityOf(kind, origin, installId);

    // Every attached Chromium browser runs the same extension. Profiles share
    // an extension id, and that is all this admits: a second id is turned away
    // while the first is attached, exactly as it was when the hub held one
    // socket. Otherwise any other extension in the browser could attach beside
    // FSB and, by claiming focus, be handed the calls that name no browser.
    // Safari's Origin is random, so there one install is the most that can be
    // told to be FSB. Even that one may be another extension, which is why a
    // Safari install never takes the default from a Chromium browser, however
    // recently it says it was focused (pickDefaultBrowser). A paired socket is
    // past this: it has proved itself, and attaching it closes same-family
    // origins outside its pin. A Chromium pin grants Safari no authority.
    const stranger = [...this.slots.values()].some((slot) => slot.kind === kind
      && (kind === 'safari' ? slot.identity !== identity : slot.origin !== origin));
    if (stranger && !this._isCurrentExtAuthority(ws)) {
      this._refuseExtension(ws, origin, 'another_extension_attached', 'Another extension is attached');
      return;
    }

    const key = this._keyFor(kind, origin, identity, installId);
    if (!key) {
      this._refuseExtension(ws, origin, 'browser_key_unavailable', 'No browser key available');
      return;
    }
    if (this.slots.has(key) && !this._isCurrentExtAuthority(ws)) {
      this._refuseExtension(ws, origin, 'extension_slot_held', 'Extension authorization required');
      return;
    }
    this._registerExtensionClient(ws, { key, kind, origin, identity }, report);
  }

  private _registerExtensionClient(
    ws: WsWebSocket,
    named: Pick<ExtensionSlot, 'key' | 'kind' | 'origin' | 'identity'>,
    report: ExtensionStateReport | null,
  ): void {
    const metadata = this.acceptedSocketMetadata.get(ws);
    const { key, kind, origin } = named;
    const previous = this.slots.get(key);

    if (previous) {
      this._stopSlotLiveness(previous);
      console.error(`[FSB Bridge ${this.instanceId}] New extension connected, closing previous`);
      if (this.mode === 'hub') this.lastDisconnectReason = 'extension_replaced';
      previous.closeCause = 'extension_replaced';
      logBridgeEvent({
        event: 'extension_replaced',
        instanceId: this.instanceId,
        origin: this.acceptedSocketMetadata.get(previous.socket)?.browserOrigin ?? null,
      });
      this._abortRoutesForOrigin(previous.socket);
      // Every message this browser is still waiting on went to the socket
      // being replaced, since a browser's messages only ever go to its
      // current socket. They stay routed while it closes, so a late answer
      // still reaches its relay or local caller; once it has closed they are
      // settled (_dropRoutesOnReplacedSocket). Other browsers' are untouched.
      const relayRoutes = new Map<string, string>();
      const localIds = new Set<string>();
      for (const [msgId, route] of this.messageOrigin) {
        if (route.browser !== key) continue;
        if (route.origin === 'local') localIds.add(msgId);
        else relayRoutes.set(msgId, route.origin);
      }
      if (relayRoutes.size > 0 || localIds.size > 0) {
        this.routesOnReplacedSocket.set(previous.socket, { relayRoutes, localIds });
      }
      previous.socket.close();
    }

    const now = Date.now();
    // A worker restart is the same browser: it keeps its place in the order
    // the default is chosen by, and its last focus stands until it reports.
    const goneAt = this.slotGoneAt.get(key);
    const cameBack = previous !== undefined
      || (goneAt !== undefined && now - goneAt <= BROWSER_SENIORITY_GRACE_MS);
    const since = (cameBack ? this.firstAttachedAt.get(key) : undefined) ?? now;
    this.firstAttachedAt.set(key, since);
    const slot: ExtensionSlot = {
      ...named,
      socket: ws,
      livenessTimer: null,
      lastHeartbeatAt: now,
      heartbeatCount: 0,
      closeCause: null,
      attachment: report?.attachment ?? null,
      focusedAt: this.lastFocusedAt.get(key) ?? null,
      lastBrowserStateAt: 0,
      connectedAt: now,
      since,
    };
    if (metadata) metadata.browserKey = key;
    this.slots.set(key, slot);
    this.slotGoneAt.delete(key);
    this.sleepingSafari.delete(key);
    if (kind === 'safari') this.presence?.recordSeen(key, kind);
    this.browserRefusals.delete(origin);
    if (report) this._applyFocus(slot, report.focusedAt);
    // Only a hub's view of itself changes with its slots. A phone that
    // attaches to a relay, or before connect() has resolved, leaves what this
    // bridge knows of its hub as it is, and so does that phone leaving.
    if (this.mode === 'hub') this.connected = true;
    if (this.mode === 'hub') this.lastDisconnectReason = null;
    console.error(`[FSB Bridge ${this.instanceId}] Extension connected (${key})`);
    if (metadata?.extAuthorized) this._closeSlotsOutsidePin(slot);
    this._broadcastRelayState();
    this._startExtensionLiveness(slot);
    // Releases that fell due while this browser was away.
    this._scheduleAgentReleaseFlush(key);

    ws.on('close', (code: number) => {
      if (this.slots.get(key) !== slot) {
        this._dropRoutesOnReplacedSocket(ws);
        return;
      }
      this._stopSlotLiveness(slot);

      // The rejection message below stays literal so the sw_evicted recovery
      // keeps arming -- that recovery (reconnect, then fetch the persisted
      // snapshot) is right for an authorization close too, because the task
      // really was interrupted. The specific cause rides on a property of the
      // Error instead, so callers can report what actually happened without
      // any recovery branch changing.
      const cause = slot.closeCause
        ?? (code === 1008 ? 'extension_policy_closed' : 'extension_disconnected');
      slot.closeCause = null;

      console.error(`[FSB Bridge ${this.instanceId}] Extension disconnected (${key}: ${cause}, code=${code})`);
      logBridgeEvent({
        event: 'extension_closed',
        instanceId: this.instanceId,
        origin: this.acceptedSocketMetadata.get(ws)?.browserOrigin ?? null,
        closeCode: code,
        reason: cause,
      });
      this.slots.delete(key);
      this.slotGoneAt.set(key, Date.now());
      // Safari ends an idle extension's worker, and FSB comes back when Safari
      // wakes it. One turned away by policy or by the pin does not.
      if (kind === 'safari' && cause !== 'extension_policy_closed' && cause !== 'extension_origin_pin_mismatch') {
        this._noteSleepingBrowser(key);
      }
      if (this.mode === 'hub') this.connected = this.slots.size > 0;
      if (this.mode === 'hub') this.lastDisconnectReason = cause;
      if ([...this.legacyRelayBrowsers.values()].includes(key)) this._scheduleLegacyBindingExpiry();

      // Fail only what this browser was holding. Calls in another browser go on.
      for (const [id, pending] of this.pendingRequests) {
        if (pending.browser !== key) continue;
        this._rejectOnBrowserDisconnect(id, pending, cause);
      }

      this._abortRoutesForOrigin(ws);

      // Nothing this browser was sent can be answered any more. Relays see
      // the updated roster below. An entry left here would keep isIdle() false,
      // blocking step-down, uninstall and hub handover. Routes held by
      // another browser are left alone.
      for (const [msgId, route] of this.messageOrigin) {
        if (route.browser === key) this.messageOrigin.delete(msgId);
      }
      this._broadcastRelayState();
    });
  }

  /**
   * Pairing excludes other extension origins in the same browser family.
   * Close those that attached before the pin was bound as well. Safari keeps
   * its ordinary automation slot when Chromium pairs, whichever came first.
   * One still saying which install it is is held to the pin in
   * _attachExtension, when it would become a browser.
   */
  private _closeSlotsOutsidePin(paired: ExtensionSlot): void {
    const pinnedOrigin = this.acceptedSocketMetadata.get(paired.socket)?.browserOrigin ?? null;
    for (const other of [...this.slots.values()]) {
      if (other === paired) continue;
      // The pin says which browser extension owns the bridge. A phone is not
      // an extension and proved its own secret, so it is outside the pin: it
      // has no browser Origin to compare, and is not closed for lacking one.
      if (other.kind === 'android') continue;
      const origin = this.acceptedSocketMetadata.get(other.socket)?.browserOrigin ?? null;
      if (!origin || !outsideBrowserPin(origin, pinnedOrigin)) continue;
      other.closeCause = 'extension_origin_pin_mismatch';
      if (origin) this._noteBrowserRefusal(origin, 'extension_origin_pin_mismatch');
      logBridgeEvent({
        event: 'extension_slot_refused',
        instanceId: this.instanceId,
        origin,
        reason: 'extension_origin_pin_mismatch',
      });
      console.error(
        `[FSB Bridge ${this.instanceId}] Closing ${other.key}: bridge pairing is now bound to another browser`,
      );
      other.socket.close(1008, 'Bridge pairing is bound to another browser');
    }
  }

  /**
   * The extension slot is freed only by the incumbent socket's own close event,
   * so a peer that stops answering without ever sending FIN holds it forever.
   * Two independent tiers close that hole:
   *
   *   Tier A (transport) -- protocol ping/pong. Catches half-open sockets and
   *     dead TCP peers, and cannot false-positive because every RFC 6455
   *     endpoint must answer a ping.
   *   Tier B (application) -- the extension's own mcp:ping. Catches a live
   *     transport whose service worker is gone; a browser answers protocol
   *     pings below the worker, so a pong alone does not prove the worker is
   *     running. Armed only once this socket has sent at least one mcp:ping,
   *     so an older extension build that never sends one is governed by Tier A
   *     alone and is never terminated merely for staying quiet.
   */
  private _startExtensionLiveness(slot: ExtensionSlot): void {
    const ws = slot.socket;
    let awaitingPong = false;
    let sawAppHeartbeat = false;

    ws.on('pong', () => {
      awaitingPong = false;
    });

    const timer = setInterval(() => {
      if (this.slots.get(slot.key) !== slot) {
        this._stopSlotLiveness(slot);
        return;
      }
      if (ws.readyState !== WebSocket.OPEN) {
        this._reapExtensionClient(ws, 'transport_closed');
        return;
      }

      const heartbeatAt = slot.lastHeartbeatAt;
      // Counted rather than inferred from timestamps: registration and a fast
      // first ping can land in the same millisecond, and a comparison would
      // then never arm this tier at all.
      if (slot.heartbeatCount > 0) sawAppHeartbeat = true;

      if (awaitingPong) {
        this._reapExtensionClient(ws, 'pong_timeout');
        return;
      }
      if (
        sawAppHeartbeat
        && heartbeatAt !== null
        && Date.now() - heartbeatAt > this.extensionHeartbeatTimeoutMs
      ) {
        this._reapExtensionClient(ws, 'heartbeat_timeout');
        return;
      }

      awaitingPong = true;
      try {
        ws.ping();
      } catch {
        // A socket that cannot even be pinged is already gone; the readyState
        // check on the next tick reaps it.
        awaitingPong = false;
      }
    }, this.extensionPingIntervalMs);

    timer.unref?.();
    slot.livenessTimer = timer;
  }

  /** Each browser has its own timer: stopping one must never stop another's. */
  private _stopSlotLiveness(slot: ExtensionSlot): void {
    if (!slot.livenessTimer) return;
    clearInterval(slot.livenessTimer);
    slot.livenessTimer = null;
  }

  /**
   * terminate() rather than close(): a peer that has stopped answering will not
   * complete a closing handshake either. terminate() still fires the socket's
   * own 'close' handler, which is the one place that frees the slot.
   */
  private _reapExtensionClient(ws: WsWebSocket, reason: string): void {
    const slot = this._slotOf(ws);
    if (!slot) return;
    this._stopSlotLiveness(slot);
    console.error(`[FSB Bridge ${this.instanceId}] Extension liveness lost (${slot.key}: ${reason}), terminating socket`);
    logBridgeEvent({
      event: 'extension_reaped',
      instanceId: this.instanceId,
      origin: this.acceptedSocketMetadata.get(ws)?.browserOrigin ?? null,
      reason,
    });
    slot.closeCause = `extension_reaped_${reason}`;
    ws.terminate();
  }

  // --------------------------------------------------------------------------
  // Phones
  // --------------------------------------------------------------------------
  //
  // A paired phone is a browser of kind 'android' in the same slots map. What
  // is here gets a phone's socket as far as the slot code above and no
  // further: which device it is, that it proved it, and what it may say once
  // it is attached. Registration, replacement, liveness, the roster broadcast
  // and the close handling are _registerExtensionClient's, as for a browser.

  /** The device a socket's Origin names, or null when its Origin is anything else. */
  private _deviceIdOfUpgrade(req: IncomingMessage): string | null {
    const originHeader = this._singleRawHeader(req, 'origin');
    // Absent, sent twice, or not what Node parsed: not a phone's. The browser
    // parser is asked next and refuses whatever it does not know.
    if (!originHeader || originHeader !== req.headers.origin) return null;
    const origin = parseDeviceOrigin(originHeader);
    return origin === null ? null : origin.slice(DEVICE_ORIGIN_PREFIX.length);
  }

  /**
   * Hold a socket whose Origin names a device until its first frame, which
   * has to be device:auth with that device's stored secret. Until then it is
   * sent nothing and nothing is routed to it.
   */
  private _holdDeviceCandidate(ws: WsWebSocket, originDeviceId: string): void {
    let identified = false;
    const finish = (): boolean => {
      if (identified) return false;
      identified = true;
      clearTimeout(timer);
      this.handshakeTimers.delete(ws);
      this.deviceCandidates.delete(ws);
      return true;
    };
    const onMessage = (data: Buffer | string): void => {
      if (!finish()) return;
      ws.off('message', onMessage);
      this._authenticateDevice(ws, originDeviceId, typeof data === 'string' ? data : data.toString());
    };
    const timer = setTimeout(() => {
      if (!finish()) return;
      ws.off('message', onMessage);
      this._closeDeviceUnauthenticated(ws);
    }, this.handshakeTimeoutMs);
    this.handshakeTimers.set(ws, timer);
    this.deviceCandidates.set(ws, finish);
    ws.on('message', onMessage);
    ws.on('close', () => {
      finish();
    });
    ws.on('error', () => {
      // Network errors only. Nothing the socket sent is logged.
    });
  }

  private _authenticateDevice(ws: WsWebSocket, originDeviceId: string, raw: string): void {
    let parsed: Record<string, unknown> | null = null;
    try {
      const value = JSON.parse(raw) as unknown;
      if (value && typeof value === 'object' && !Array.isArray(value)) {
        parsed = value as Record<string, unknown>;
      }
    } catch {
      parsed = null;
    }
    const payload = parsed?.payload;
    const { secret, name } = payload && typeof payload === 'object' && !Array.isArray(payload)
      ? payload as Record<string, unknown>
      : {};
    if (
      parsed?.type !== 'device:auth'
      || typeof secret !== 'string'
      || !this._deviceSecretMatches(originDeviceId, secret)
    ) {
      this._closeDeviceUnauthenticated(ws);
      return;
    }
    if (this._attachDevice(ws, originDeviceId, 'usb')) notePhoneName(originDeviceId, name);
  }

  /** A device's stored binding, or null when it was never paired or has been removed. */
  private _deviceBinding(deviceId: string): DeviceRecord | null {
    return findDevice(deviceId);
  }

  /** Whether a device is still paired: it has a binding, its phone did not end it, and it has not run out. */
  private _deviceBindingLive(deviceId: string, record = this._deviceBinding(deviceId)): boolean {
    return record !== null && record.endedBy === undefined
      && !(typeof record.expiresAt === 'number' && Date.now() > record.expiresAt);
  }

  private _deviceSecretMatches(deviceId: string, secret: string): boolean {
    const record = this._deviceBinding(deviceId);
    const matches = compareSecret(record?.secret ?? NO_DEVICE_SECRET, secret);
    return matches && this._deviceBindingLive(deviceId, record);
  }

  /** Where every failed pairing or authentication ends: closed, and sent nothing. */
  private _closeDeviceUnauthenticated(ws: WsWebSocket, reason = 'authentication failed'): void {
    if (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING) {
      ws.close(1008, reason);
    }
  }

  private _isDevicePairFrame(raw: string): boolean {
    try {
      const parsed = JSON.parse(raw) as Record<string, unknown> | null;
      return parsed !== null && typeof parsed === 'object' && parsed.type === 'device:pair';
    } catch {
      return false;
    }
  }

  /**
   * An Origin-less socket whose first frame is device:pair. A live code is
   * spent once and the binding it makes is stored. The phone is then told its
   * device id and its secret, on this socket and on no other: the secret is
   * in no log line and in no frame to anything else.
   */
  private _acceptDevicePair(ws: WsWebSocket, raw: string): void {
    let token = '';
    try {
      const payload = (JSON.parse(raw) as Record<string, unknown>).payload;
      if (payload && typeof payload === 'object' && !Array.isArray(payload)) {
        const value = (payload as Record<string, unknown>).token;
        if (typeof value === 'string') token = value;
      }
    } catch {
      token = '';
    }
    // A new pairing is a new device and needs a slot of its own. Asked before
    // the code is spent, so a full hub leaves the code good for a later try.
    if (this._noFreeBrowserSlot()) {
      ws.close(1013, 'Too many browsers attached');
      return;
    }
    // Spending a code writes the phone pairing file, and that write throws on
    // a full disk or a directory that refuses it. This runs inside a socket's
    // message listener, where a throw would end the process and every
    // browser session with it. The line names neither the code nor a device.
    let result: ReturnType<typeof consumePairingToken>;
    try {
      // The hub port is a cable way in: a code issued for Wi-Fi is refused here and left unspent.
      result = consumePairingToken({ token, now: Date.now(), transport: 'hub' });
    } catch {
      console.error(`[FSB Bridge ${this.instanceId}] Pairing could not be stored`);
      ws.close(1011, 'Pairing could not be stored');
      return;
    }
    if (!result.ok) {
      this._closeDeviceUnauthenticated(ws, 'Pairing token rejected');
      return;
    }
    // The binding is stored by now. A socket that was turned away, or that
    // dies before it is told the secret, leaves a binding no phone holds.
    if (!this._attachDevice(ws, result.deviceId, 'usb')) {
      this._forgetUnheldBinding(result.deviceId);
      return;
    }
    ws.send(JSON.stringify({
      type: 'device:paired',
      payload: {
        deviceId: result.deviceId,
        secret: result.secret,
        expiresAt: result.expiresAt,
      },
    }), (error) => {
      if (error) this._forgetUnheldBinding(result.deviceId);
    });
  }

  /**
   * Remove a binding that a pairing code has just made, when the phone it
   * was made for was never told its secret. Nothing can sign in as that
   * device, and left in the file it is listed as a paired phone until it
   * expires. A binding that is not stored is left alone and nothing is
   * written. A write that fails is logged without the device and is not
   * thrown: this runs inside a socket's own callbacks.
   */
  private _forgetUnheldBinding(deviceId: string): void {
    try {
      if (findDevice(deviceId) === null) return;
      updatePhoneAuthState((state) => ({
        ...state,
        devices: state.devices.filter((entry) => entry.deviceId !== deviceId),
      }));
    } catch {
      console.error(`[FSB Bridge ${this.instanceId}] A pairing no phone holds could not be removed`);
    }
  }

  /**
   * Whether a phone that holds no slot would be one browser too many. Counted
   * as the extension gate counts: an extension that has upgraded and is still
   * saying which install it is holds its place, so a phone cannot take it and
   * leave the hub with more browsers than a roster may list.
   */
  private _noFreeBrowserSlot(): boolean {
    return this.slots.size + this.pendingExtensions.size >= MAX_BROWSER_SLOTS;
  }

  /**
   * Make an authenticated phone socket a browser of kind android. Every way
   * in ends here: device:auth and device:pair on the hub port (link 'usb',
   * came in by the hub port), and a socket a listener of this process hands
   * over (came in by a listener: link 'wifi' from the Wi-Fi listener, 'usb'
   * from the cable listener). The key comes from the same rules as a
   * browser's and the registration is the same code, so the same device
   * coming back takes its slot over under the key it had.
   *
   * False when the socket was turned away. It is then closed with 1013 and
   * nothing was registered.
   */
  private _attachDevice(
    ws: WsWebSocket,
    deviceId: string,
    link: 'usb' | 'wifi',
    cameIn: 'hub-port' | 'listener' = 'hub-port',
  ): boolean {
    if (ws.readyState !== WebSocket.OPEN) return false;
    const origin = `${DEVICE_ORIGIN_PREFIX}${deviceId}`;
    const installId = compactInstallId(deviceId);
    const identity = this._identityOf('android', origin, installId);

    // A phone takes one of the hub's browser slots. The same device coming
    // back takes its own over and needs no free one.
    const held = this.identityKeys.get(identity);
    if (!(held !== undefined && this.slots.has(held)) && this._noFreeBrowserSlot()) {
      ws.close(1013, 'Too many browsers attached');
      return false;
    }
    const key = this._keyFor('android', origin, identity, installId);
    if (!key) {
      ws.close(1013, 'No browser key available');
      return false;
    }

    // Written for every phone socket, also one the hub port classified. A
    // socket from a listener of this process was never through this server's
    // upgrade gate and has no entry at all, and the registration needs one to record
    // which browser the socket answers as. Whatever was there, a phone's
    // socket has no browser Origin and no extension authority.
    this.acceptedSocketMetadata.set(ws, {
      browserOrigin: null,
      extAuthorized: false,
      sessionId: null,
      unauthorizedSent: false,
      deviceId,
    });

    ws.removeAllListeners('message');
    ws.on('message', (data: Buffer | string) => {
      this._handlePhoneMessage(ws, typeof data === 'string' ? data : data.toString());
    });
    if (ws.listenerCount('error') === 0) {
      ws.on('error', () => {
        // Network errors only. Nothing the phone sent is logged.
      });
    }

    // The slot is built from this name, so the device and its link are on it
    // by the time the registration broadcasts the roster.
    const named: Pick<ExtensionSlot, 'key' | 'kind' | 'origin' | 'identity' | 'deviceId' | 'link' | 'cameIn'> = {
      key,
      kind: 'android',
      origin,
      identity,
      deviceId,
      link,
      cameIn,
    };
    // The same device coming back replaces its slot, and the agents on the
    // slot it replaces give their places back now, not when that socket has
    // finished closing. A phone comes back mostly because its network went
    // away, and then its old socket never answers the close and ws waits 30
    // seconds for it. Until then an agent registering again on the new socket
    // would be refused by its own old place under the cap.
    const replaced = this.slots.get(key);
    if (replaced !== undefined) this._releasePhoneClaims(replaced);
    this._registerExtensionClient(ws, named, null);
    const slot = this.slots.get(key);
    if (slot?.socket !== ws) return false;
    // Agents registered against this slot hold their place under the cap for
    // as long as this socket is open, and no longer. When the same device
    // replaces it, or the hub's port goes with it (_closeHubSockets), they
    // have given their places back already, and this close finds nothing
    // left: it never takes a place from the slot that replaced this one.
    ws.on('close', () => {
      this._releasePhoneClaims(slot);
    });
    // Only a tunnel an earlier build set up still brings a phone to the hub
    // port, and every app on that phone can reach the hub through it. One
    // line per process says so, with nothing from the phone in it.
    if (cameIn === 'hub-port') noteHubPortPhone(this.listeningPort());
    return true;
  }

  /**
   * Everything an attached phone sends comes here first, and only what is
   * named here goes any further. A phone is an untrusted peer with no
   * extension authority, so this is a list of what it may say:
   *
   *   - its own heartbeat. The app sends an envelope, {id, type: 'mcp:ping',
   *     payload}, not the {type, ts, nonce?} frame of an extension. That
   *     strict form (_parseHeartbeatPing) stays the browsers' alone, and is
   *     not a heartbeat when a phone sends it;
   *   - device:interruption, the alert that something interrupted the agent's
   *     protected session (phone/interruption.ts). It is taken only from the
   *     socket the phone's slot holds, and it settles no pending call;
   *   - an answer to a request. The extension handler routes it by its own
   *     rule: only the browser that was asked may answer;
   *   - `device:unpaired`, from the socket its slot holds: the phone ended its
   *     own pairing and is leaving for good (phone/pairing-end.ts);
   *   - `device:lan-name`, from the socket its slot holds and over Wi-Fi only:
   *     the phone asks what this computer is called on the local network, so
   *     it can find the computer again when its address changes
   *     (phone/lan-name.ts). It is the one frame of a phone's own that is
   *     answered, and the answer is that name and nothing else.
   *
   * Anything else is dropped: no reply, no close, no state change. So an
   * ext: frame and a state frame from a phone never reach that handler.
   */
  private _handlePhoneMessage(ws: WsWebSocket, raw: string): void {
    let type: unknown;
    let id: unknown;
    let payload: unknown;
    let heartbeat = false;
    try {
      const parsed = JSON.parse(raw) as Record<string, unknown> | null;
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return;
      type = parsed.type;
      id = parsed.id;
      payload = parsed.payload;
      heartbeat = type === 'mcp:ping'
        && typeof parsed.id === 'string'
        && payload !== null && typeof payload === 'object' && !Array.isArray(payload);
    } catch {
      return;
    }

    if (heartbeat) {
      const heartbeatAt = Date.now();
      // As for a browser: a socket just replaced is still answered, but must
      // not refresh the slot its successor holds.
      const pinged = this._slotOf(ws);
      if (pinged) {
        pinged.lastHeartbeatAt = heartbeatAt;
        pinged.heartbeatCount += 1;
      }
      if (ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({ type: 'mcp:pong', ts: heartbeatAt }));
      }
      return;
    }

    // A protected session's alert, taken only from the socket the phone's slot holds.
    if (type === INTERRUPTION_FRAME) {
      const from = this._slotOf(ws);
      if (from?.kind === 'android' && from.deviceId) noteInterruption(from.deviceId, payload);
      return;
    }
    // Unpaired or stopped on the phone, taken by the same rule. It is the phone's last frame.
    if (type === PAIRING_END_FRAME) {
      const from = this._slotOf(ws);
      if (from?.kind === 'android' && from.deviceId && notePairingEnd(from.deviceId, payload)) this._closeUnpairedPhone(from);
      return;
    }
    // What this computer is called on the network, by the same rule, and only
    // for a phone that came over Wi-Fi: a phone on the cable dials its own
    // loopback and has no use for it.
    if (type === LAN_NAME_FRAME) {
      const from = this._slotOf(ws);
      if (from?.kind === 'android' && from.deviceId && from.link === 'wifi') this._sayLanName(ws);
      return;
    }
    if (type !== 'mcp:result' && type !== 'mcp:error' && type !== 'mcp:progress') return;
    // Only an answer to something this phone was asked goes on. As a hub the
    // handler below holds every browser to that through the route each
    // request leaves. A relay's own calls to its hub leave no route here, so
    // without this a phone attached to that relay could settle one of them
    // by naming its id. Every frame a phone is sent leaves a route that
    // names it, in every mode, and that is what is asked for.
    const key = this.acceptedSocketMetadata.get(ws)?.browserKey ?? null;
    if (key === null || this.messageOrigin.get(id as string)?.browser !== key) return;
    this._handleExtensionMessage(ws, raw);
  }

  /**
   * Answers a phone's device:lan-name on the socket that asked. Nothing is
   * sent when the system has no name this build can use, when the reading
   * fails, or when the socket is no longer the one its slot holds by the time
   * the name is read: a phone that is not told dials its saved address, as
   * before.
   */
  private _sayLanName(ws: WsWebSocket): void {
    let reading: Promise<string | null>;
    try {
      reading = this.lanName();
    } catch {
      return;
    }
    void Promise.resolve(reading).then((name) => {
      if (typeof name !== 'string' || !name) return;
      const slot = this._slotOf(ws);
      if (slot?.kind !== 'android' || slot.link !== 'wifi') return;
      if (ws.readyState !== WebSocket.OPEN) return;
      ws.send(JSON.stringify({ type: LAN_NAME_FRAME, payload: { name } }));
    }, () => {
      // Not told. The phone goes on as before.
    });
  }

  /**
   * Every frame on its way to a phone comes through here before anything is
   * written or recorded: this process's own calls (sendAndWait) and the
   * frames a relay forwards alike. `frame` is the message without the hub's
   * `browser` routing field, which no phone is sent.
   *
   *   1. agent:release. The bridge answers it and the phone never sees it: the
   *      bridge took the registration, so the place is the bridge's to give
   *      back. It comes before the pairing is asked. Nothing is sent, and a
   *      session that is ending does not try again.
   *   2. The pairing. A device whose binding has run out or has been removed
   *      from the phone pairing file is sent nothing more: its slot is closed.
   *   3. agent:register. The bridge answers it and the phone never sees it.
   *      The app has no handler for it, and a phone is not what says who an
   *      agent is. The id is the caller's when it gave one, and is minted
   *      here otherwise. It is claimed against the agent cap and remembered
   *      against the slot, with who registered it (`owner`: 'local', or the
   *      relay whose frame this is) and FSB's label for its MCP client
   *      (`client`, from the clientInfo it sent; phoneClientLabel). When the
   *      cap is reached, places whose agents have long sent nothing are given
   *      back first.
   *   4. What a phone may be sent. The routed senders refuse a tool a phone
   *      does not offer before they send anything (phoneHook), but not every
   *      frame comes through them: a relay built from another version, the
   *      client inventory push, a doctor probe. So the type is asked here
   *      for all of them (phoneFrameRefusal), and a frame the adapter would
   *      not have sent is answered TOOL_NOT_ON_PHONE and not written.
   *   5. An interruption kept for the agent the frame says it is from. It is
   *      given back once, as the answer to this frame, and the phone is sent
   *      nothing. It comes before the next step so that it also reaches an
   *      agent whose place went with the phone's old socket.
   *   6. The agent a frame says it is from. An id in the payload that holds
   *      no place against this slot is not carried: the phone came back on a
   *      new socket, or the place was given back. The caller is answered
   *      AGENT_NOT_REGISTERED and registers again, under the cap.
   *   7. Anything else is narrowed to what the phone's handler reads
   *      (phoneWirePayload) and stamped with the slot's own device, in place
   *      of any `device` the caller put at the top level or in the payload.
   *      A frame from a registered agent also carries that agent's client
   *      label as the top-level `client`, and the agent's own id, as checked
   *      in step 6, as the top-level `agentId` (stampPhoneClient). Any
   *      top-level `client` or `agentId` the caller put there is removed
   *      either way.
   */
  private _preparePhoneSend<T extends Record<string, unknown>>(
    slot: ExtensionSlot,
    frame: T,
    owner = 'local',
  ): PhoneSend<T> {
    if (frame.type === 'agent:release') {
      return { outcome: 'released', released: this._releasePhoneAgent(slot, this._payloadAgentId(frame.payload)) };
    }

    const deviceId = slot.deviceId ?? '';
    // A file that could not be read is not a binding that was removed: this
    // one frame is refused and the phone stays attached.
    const binding = lookupDevice(deviceId);
    if (binding.kind === 'unreadable') return { outcome: 'unreadable' };
    if (!this._deviceBindingLive(deviceId, binding.kind === 'found' ? binding.record : null)) {
      this._closeUnpairedPhone(slot);
      return { outcome: 'unpaired' };
    }

    if (frame.type === 'agent:register') {
      const supplied = this._payloadAgentId(frame.payload);
      const agentId = supplied ?? randomBytes(16).toString('hex');
      // Claiming an id that is already claimed changes nothing, so the same
      // agent registering again holds one place.
      let claim = claimAgent(agentId);
      // The cap counts agents that are there. One that registered and then
      // went away without a release (an HTTP client that never closed its
      // session, an identity that was reset) would hold its place until the
      // phone next dropped its socket.
      if (!claim.ok && this._releaseIdlePhoneClaims()) claim = claimAgent(agentId);
      if (!claim.ok) return { outcome: 'cap', claim };
      // Who the agent is, as FSB names it, for the phone to price its calls.
      // Only the label is kept: never the raw name or version. A registration
      // that names no client FSB knows keeps the label this agent already had,
      // so registering again without clientInfo does not erase it.
      const payload = frame.payload;
      const clientInfo = payload !== null && typeof payload === 'object' && !Array.isArray(payload)
        ? (payload as Record<string, unknown>).clientInfo
        : undefined;
      const places = (slot.agentIds ??= new Map());
      places.set(agentId, {
        owner,
        lastUsedAt: Date.now(),
        client: phoneClientLabel(clientInfo) ?? places.get(agentId)?.client ?? null,
      });
      return { outcome: 'registered', agentId };
    }

    // Asked before the agent is looked at: a frame a phone is never sent is
    // refused whoever it is from, and its sender has nothing to register for.
    const refusal = phoneFrameRefusal(frame.type, frame.payload);
    if (refusal !== null) return { outcome: 'refused', refusal };

    const carried = this._payloadAgentId(frame.payload);
    const owed = carried === null ? null : takeInterruption(deviceId, carried, frame.type);
    if (owed !== null) return { outcome: 'refused', refusal: owed };
    let client: string | null = null;
    if (carried !== null) {
      const place = slot.agentIds?.get(carried);
      if (!place) return { outcome: 'unregistered' };
      place.lastUsedAt = Date.now();
      client = place.client;
    }

    return {
      outcome: 'send',
      frame: stampDevice(
        stampPhoneClient({ ...frame, payload: phoneWirePayload(frame.type, frame.payload) }, client, carried),
        deviceId,
      ),
    };
  }

  /** What the bridge answers agent:register with on a phone's behalf. */
  private _phoneRegistration(agentId: string): Record<string, unknown> {
    return { success: true, agentId, agentIdShort: agentId.slice(0, 8) };
  }

  /** The agent id a payload carries: a string that is not empty, or null. */
  private _payloadAgentId(payload: unknown): string | null {
    if (payload === null || typeof payload !== 'object' || Array.isArray(payload)) return null;
    const agentId = (payload as Record<string, unknown>).agentId;
    return typeof agentId === 'string' && agentId.length > 0 ? agentId : null;
  }

  /**
   * What a frame is answered with when the agent it names holds no place
   * against the phone. It is a result, not a thrown error: the routed senders
   * read this code, forget the stale identity and register again
   * (isAgentNotRegistered in agent-bridge.ts), which is where the cap is asked.
   */
  private _phoneAgentNotRegistered(): Record<string, unknown> {
    return {
      success: false,
      error: 'AGENT_NOT_REGISTERED',
      errorCode: 'AGENT_NOT_REGISTERED',
      code: 'AGENT_NOT_REGISTERED',
    };
  }

  /**
   * What a frame is answered with when the pairing file could not be read
   * to check the phone's binding. The phone is sent nothing and stays
   * attached. It names the file and carries nothing that is in it.
   */
  private _phonePairingUnreadable(): Record<string, unknown> {
    return {
      success: false,
      error: 'The phone pairing file ~/.fsb/phone-auth.json could not be read, so nothing was sent to the phone. It is still attached; try the call again.',
      errorCode: 'PHONE_PAIRING_UNREADABLE',
      code: 'PHONE_PAIRING_UNREADABLE',
    };
  }

  /**
   * The preparation step for a call this process makes itself. An ended
   * pairing and a reached cap are thrown, as sendAndWait throws for a browser
   * that is not attached. A registration or a release comes back as the
   * answer the call resolves with, and so do the answer to a frame a phone is
   * never sent, the answer to an agent that holds no place, and the answer
   * when the pairing file could not be read. Anything else comes back as the
   * frame to send.
   */
  private _prepareLocalPhoneSend<T extends Record<string, unknown>>(
    slot: ExtensionSlot,
    frame: T,
  ): { frame: T } | { answer: Record<string, unknown> } {
    const prepared = this._preparePhoneSend(slot, frame);
    switch (prepared.outcome) {
      case 'unpaired':
        throw this._phoneUnpairedError(slot);
      case 'cap':
        throw Object.assign(new Error('AGENT_CAP_REACHED'), prepared.claim);
      case 'registered':
        return { answer: this._phoneRegistration(prepared.agentId) };
      case 'released':
        return { answer: { success: true, released: prepared.released } };
      case 'refused':
        return { answer: prepared.refusal };
      case 'unregistered':
        return { answer: this._phoneAgentNotRegistered() };
      case 'unreadable':
        return { answer: this._phonePairingUnreadable() };
      default:
        return { frame: prepared.frame };
    }
  }

  /**
   * The phone a call names, when this process holds that phone itself. It is
   * reached on its own socket whatever the bridge's mode: as the hub, as a
   * relay of any hub, before connect() has resolved, and after a promotion
   * that left the hub with no extension. That is what lets a phone on the
   * Wi-Fi listener or the cable listener work while another server process
   * owns the hub port.
   */
  private _localPhone(browser: unknown): ExtensionSlot | null {
    const slot = typeof browser === 'string' && browser ? this.slots.get(browser) : undefined;
    return slot?.kind === 'android' ? slot : null;
  }

  /**
   * The roster of a bridge that is not the hub: what its hub lists, and the
   * phones this process holds itself. A key held here is this process's own,
   * so a hub's entry under the same key gives way to it. With no phone held
   * here the hub's roster is returned as it is, null included: a null roster
   * is how a session knows a hub that takes no browser name.
   */
  private _withLocalPhones(hubRoster: BrowserRosterEntry[] | null): BrowserRosterEntry[] | null {
    // A phone being handed to the hub is not this process's own any more: it
    // is not listed from here, and the hub's entry for it, once the phone has
    // dialed there, is not hidden by the slot that is still closing here.
    const own = (key: string): boolean => {
      const slot = this.slots.get(key);
      return slot !== undefined && slot.leaving !== true;
    };
    const local = this._hubRoster().filter((entry) => entry.kind === 'android' && own(entry.key));
    if (local.length === 0) return hubRoster;
    return [...(hubRoster ?? []).filter((entry) => !own(entry.key)), ...local];
  }

  /** Whether a call to a phone's slot is still waiting for the phone: one of this process's own, or one a relay sent. */
  private _phoneCallInFlight(slot: ExtensionSlot): boolean {
    for (const pending of this.pendingRequests.values()) {
      if (pending.browser === slot.key) return true;
    }
    for (const route of this.messageOrigin.values()) {
      if (route.browser === slot.key) return true;
    }
    return false;
  }

  /** The error for a call to a phone this relay is handing to the hub, before the hub lists it. */
  private _phoneLeavingError(slot: ExtensionSlot): BrowserNotConnectedError {
    const error = this._browserNotConnectedError(slot.key);
    error.connectedBrowsers = (this.browserRoster ?? [])
      .map((entry) => entry.key)
      .filter((key) => key !== slot.key);
    return error;
  }

  /**
   * Tell the listener controllers when phoneListenerRole may have changed.
   * Called wherever the mode, the hub connection, or the hub's offer
   * changes. It also starts the wait of a relay that lost its hub, and ends
   * that wait with one more call, so a wait that runs out is noticed.
   */
  private _notePhoneListenerRole(): void {
    const waiting = this.mode === 'relay' && !this.hubConnected;
    if (waiting && this.phoneRoleWaitSince === null) {
      this.phoneRoleWaitSince = Date.now();
      const timer = setTimeout(() => {
        if (this.phoneRoleWaitTimer === timer) this.phoneRoleWaitTimer = null;
        this._notePhoneListenerRole();
      }, this.phoneListenerWaitMs + 10);
      timer.unref?.();
      this.phoneRoleWaitTimer = timer;
    } else if (!waiting) {
      this.phoneRoleWaitSince = null;
      if (this.phoneRoleWaitTimer) {
        clearTimeout(this.phoneRoleWaitTimer);
        this.phoneRoleWaitTimer = null;
      }
    }
    const roles = `${this.phoneListenerRole('wifi')} ${this.phoneListenerRole('cable')}`;
    if (roles === this.lastPhoneRoles) return;
    this.lastPhoneRoles = roles;
    for (const onChange of [...this.phoneRoleListeners]) {
      try {
        onChange();
      } catch {
        // A controller's failure is its own; the bridge goes on.
      }
    }
  }

  /**
   * Take the phones that came in through a listener of this process out of
   * the slots map and hand them back to the caller, which is closing the
   * hub's own sockets. They did not come in through the hub's port and do
   * not go with it. Which listener it was, and so what the phone's link is,
   * makes no difference: a phone on the cable listener is kept as one on the
   * Wi-Fi listener is.
   */
  /**
   * Whether every slot left is a phone held through a listener of this
   * process, and no relay is waiting on one of them. A drain then has nothing
   * left to wait for: a call of this process's own to such a phone outlives
   * the handover (_setAsideHeldPhoneCalls), and nothing else can complete.
   */
  private _onlyListenerPhonesLeft(): boolean {
    if (this.slots.size === 0) return false;
    for (const slot of this.slots.values()) {
      if (!(slot.kind === 'android' && slot.cameIn === 'listener')) return false;
    }
    for (const route of this.messageOrigin.values()) {
      if (route.origin !== 'local' && this.slots.has(route.browser)) return false;
    }
    return true;
  }

  private _takeListenerPhones(): ExtensionSlot[] {
    const kept = [...this.slots.values()].filter((slot) => slot.kind === 'android' && slot.cameIn === 'listener');
    for (const slot of kept) this.slots.delete(slot.key);
    return kept;
  }

  /**
   * Close every slot still held when the bridge shuts down. After the hub's
   * own sockets are closed, or in a mode that never had any, these are the
   * phones that came in through a listener of this process.
   */
  private _closeLocalPhones(): void {
    // Cleared before close(), as for the hub's sockets: each socket's close
    // handler then sees a stale slot and leaves the bridge state alone.
    const slots = [...this.slots.values()];
    this.slots.clear();
    for (const slot of slots) {
      this._stopSlotLiveness(slot);
      this._releasePhoneClaims(slot);
      slot.socket.close();
    }
  }

  /**
   * A relay's frame for a phone it named. What the preparation step refuses
   * or answers is answered to that relay here and never forwarded, in the
   * frames a relay already reads: a registration or a release as mcp:result,
   * a reached cap, a frame a phone is never sent, an agent that holds no
   * place, a pairing file that could not be read, or an ended pairing as
   * mcp:error, the last in the shape the hub gives any named browser that is
   * not attached.
   * Anything else is recorded as a browser's frame is, so the phone's answer
   * finds its relay, and written to the phone stamped, narrowed, and without
   * the `browser` field. An agent the relay registers is the relay's: its
   * place is given back when the relay goes away.
   */
  private _forwardRelayFrameToPhone(clientId: string, slot: ExtensionSlot, parsed: Record<string, unknown>): void {
    const { browser: _routing, ...frame } = parsed;
    const prepared = this._preparePhoneSend(slot, frame, clientId);
    if (prepared.outcome === 'send') {
      this.messageOrigin.set(parsed.id as string, { origin: clientId, browser: slot.key });
      slot.socket.send(JSON.stringify(prepared.frame));
      return;
    }

    let reply: Pick<MCPResponse, 'type' | 'payload'>;
    if (prepared.outcome === 'registered') {
      reply = { type: 'mcp:result', payload: this._phoneRegistration(prepared.agentId) };
    } else if (prepared.outcome === 'released') {
      reply = { type: 'mcp:result', payload: { success: true, released: prepared.released } };
    } else if (prepared.outcome === 'cap') {
      const { errorCode, cap, active } = prepared.claim;
      reply = { type: 'mcp:error', payload: { success: false, error: errorCode, errorCode, code: errorCode, cap, active } };
    } else if (prepared.outcome === 'refused') {
      reply = { type: 'mcp:error', payload: prepared.refusal };
    } else if (prepared.outcome === 'unregistered') {
      reply = { type: 'mcp:error', payload: this._phoneAgentNotRegistered() };
    } else if (prepared.outcome === 'unreadable') {
      reply = { type: 'mcp:error', payload: this._phonePairingUnreadable() };
    } else {
      const gone = this._phoneUnpairedError(slot);
      reply = {
        type: 'mcp:error',
        payload: {
          success: false,
          error: gone.message,
          code: gone.code,
          browser: gone.browser,
          connectedBrowsers: gone.connectedBrowsers,
        },
      };
    }
    const relayWs = this.relayClients.get(clientId);
    if (relayWs) relayWs.send(JSON.stringify({ id: parsed.id, ...reply }));
  }

  /**
   * Whether a call names a phone in the roster of the hub this process
   * relays through, while that hub can be reached. Such a call is the hub's
   * to carry or refuse: it does not wait on this relay's `connected` flag. A
   * hub that holds only phones reports no extension. This relay counts any
   * roster entry as connected (_applyRelayState), so today the flag is
   * already true whenever this is. Asking here keeps a phone reachable
   * however that flag comes to be derived.
   */
  private _hubListsPhone(browser: unknown): boolean {
    return this.mode === 'relay'
      && this.hubConnection?.readyState === WebSocket.OPEN
      && (this.relayBrowsers ?? []).some((entry) => entry.kind === 'android' && entry.key === browser);
  }

  /**
   * The error for a call to a phone whose pairing has ended. Its slot stays in
   * the map until its socket has closed, and it is not listed as connected in
   * the meantime: nothing more can be sent to it. What is listed is what a
   * call can still name from here: as the hub its own slots, and as a relay
   * the hub's browsers beside the phones this process holds.
   */
  private _phoneUnpairedError(slot: ExtensionSlot): BrowserNotConnectedError {
    const error = this._browserNotConnectedError(slot.key);
    error.connectedBrowsers = (this.browserRoster ?? [])
      .map((entry) => entry.key)
      .filter((key) => key !== slot.key);
    return error;
  }

  /**
   * Close a phone whose pairing has ended, as a socket that fails to
   * authenticate is closed: 1008, and nothing sent. The slot's own close
   * handler then fails what the phone was still holding and tells the relays.
   */
  private _closeUnpairedPhone(slot: ExtensionSlot): void {
    this._releasePhoneClaims(slot);
    if (slot.socket.readyState !== WebSocket.OPEN) return;
    slot.closeCause = 'device_binding_ended';
    console.error(`[FSB Bridge ${this.instanceId}] Closing ${slot.key}: its pairing has ended`);
    slot.socket.close(1008, 'Pairing ended');
  }

  /**
   * Give back every place under the agent cap that was claimed against a
   * slot. The cap counts agents, not registrations, so an agent that another
   * attached phone's slot also remembers keeps its place: the same agent on
   * two phones, or one that registered again with the socket that has just
   * replaced this one.
   */
  private _releasePhoneClaims(slot: ExtensionSlot): void {
    if (!slot.agentIds) return;
    const others = [...this.slots.values()].filter((other) => other !== slot);
    for (const agentId of slot.agentIds.keys()) {
      if (!others.some((other) => other.agentIds?.has(agentId))) releaseAgent(agentId);
    }
    slot.agentIds.clear();
  }

  /**
   * Give back the place one agent holds against a slot, because its session
   * released it. As above, an agent another attached phone's slot also
   * remembers keeps its place under the cap. False when it held none here.
   */
  private _releasePhoneAgent(slot: ExtensionSlot, agentId: string | null): boolean {
    if (agentId === null || !slot.agentIds?.delete(agentId)) return false;
    if (![...this.slots.values()].some((other) => other.agentIds?.has(agentId))) releaseAgent(agentId);
    return true;
  }

  /**
   * Take the places that pass `gone` away from every phone's slot. An agent
   * no slot remembers any more gives its place under the cap back. Its next
   * frame, if it ever sends one, is answered AGENT_NOT_REGISTERED and it
   * registers again. True when a place was taken.
   */
  private _dropPhoneClaims(gone: (place: AgentPlace) => boolean): boolean {
    const dropped = new Set<string>();
    for (const slot of this.slots.values()) {
      if (!slot.agentIds) continue;
      for (const [agentId, place] of slot.agentIds) {
        if (!gone(place)) continue;
        slot.agentIds.delete(agentId);
        dropped.add(agentId);
      }
    }
    for (const agentId of dropped) {
      if (![...this.slots.values()].some((slot) => slot.agentIds?.has(agentId))) releaseAgent(agentId);
    }
    return dropped.size > 0;
  }

  /**
   * Give back the places of agents a relay registered, when that relay has
   * gone: its sessions went with it. With no relay named, the places of
   * every relay, for a hub that is closing all of their sockets.
   */
  private _releaseRelayPhoneClaims(relayId: string | null): void {
    this._dropPhoneClaims((place) => (relayId === null ? place.owner !== 'local' : place.owner === relayId));
  }

  /**
   * Give back the places of agents that have sent their phone nothing for
   * the idle time. Asked only when the cap would refuse a registration, so
   * an agent that is merely quiet keeps its place while there is room.
   */
  private _releaseIdlePhoneClaims(): boolean {
    const now = Date.now();
    return this._dropPhoneClaims((place) => now - place.lastUsedAt > this.phoneAgentIdleMs);
  }

  private _registerRelayClient(ws: WsWebSocket, hello: RelayHello): void {
    const clientId = hello.instanceId;
    // Back in time: its agents carry on.
    this._cancelRelayAgentRelease(clientId);
    const capabilities = new Set<BridgeCapability>(
      Array.isArray(hello.capabilities) && hello.capabilities.includes('agent-spawn')
        ? ['agent-spawn']
        : [],
    );

    if (this.relayClients.has(clientId)) {
      console.error(`[FSB Bridge ${this.instanceId}] Relay client ${clientId} reconnected, closing old`);
      this._settleRoutesForRelay(clientId);
      this.relayClients.get(clientId)!.close();
    }

    this.relayClients.set(clientId, ws);
    this.relayCapabilities.set(clientId, capabilities);
    console.error(`[FSB Bridge ${this.instanceId}] Relay client ${clientId} registered (total: ${this.relayClients.size})`);

    // Send welcome
    const welcome: RelayWelcome = {
      ...this._relayView(clientId),
      type: 'relay:welcome',
      instanceId: clientId,
    };
    ws.send(JSON.stringify(welcome));
    this._broadcastRelayState();

    // Replace message handler
    ws.removeAllListeners('message');
    ws.on('message', (data: Buffer | string) => {
      this._handleRelayClientMessage(clientId, typeof data === 'string' ? data : data.toString());
    });

    ws.on('close', () => {
      console.error(`[FSB Bridge ${this.instanceId}] Relay client ${clientId} disconnected`);
      // The successor taking the hub over keeps its agents.
      const handingOver = this.hubHandoff?.socket === ws;
      if (this.relayClients.get(clientId) === ws) {
        this.relayClients.delete(clientId);
        this.relayCapabilities.delete(clientId);
        this.legacyRelayBrowsers.delete(clientId);
        this._settleRoutesForRelay(clientId);
        if (!handingOver) this._scheduleRelayAgentRelease(clientId);
        // The agents this relay registered against a phone were its
        // sessions. A socket that was only replaced is the same process
        // coming back, and is not this branch.
        this._releaseRelayPhoneClaims(clientId);
      }
      if (this.hubHandoff?.socket === ws) this._onHandoffSuccessorClosed(this.hubHandoff);

      // Clean up messageOrigin entries for this client
      for (const [msgId, route] of this.messageOrigin) {
        if (route.origin === clientId) {
          this.messageOrigin.delete(msgId);
        }
      }
      this._broadcastRelayState();
    });

    ws.on('error', (err: Error) => {
      console.error(`[FSB Bridge ${this.instanceId}] Relay client ${clientId} error:`, err.message);
    });
  }

  /**
   * What one relay is told. The single-extension fields describe one browser:
   * the one a relay was given if it names none (a client from before the
   * roster, which must go on seeing the one-browser bridge it expects), and
   * otherwise the default. `browsers` lists all of them for clients that can
   * choose. A broadcast hands every relay the same `refusals`.
   */
  private _relayView(
    relayId: string | null,
    refusals: BrowserRefusal[] = this._currentRefusals(),
  ): Omit<RelayState, 'type'> {
    const boundKey = relayId ? this._legacyBinding(relayId) : undefined;
    const slot = boundKey ? this.slots.get(boundKey) ?? null : this._defaultSlot();
    return {
      hubInstanceId: this.instanceId,
      extensionConnected: slot !== null,
      relayCount: this.relayClients.size,
      lastExtensionHeartbeatAt: slot?.lastHeartbeatAt ?? null,
      lastDisconnectReason: this.lastDisconnectReason,
      extensionAttachment: slot?.attachment ?? null,
      browsers: this._hubRoster(),
      refusedBrowsers: refusals,
      hubVersion: FSB_MCP_VERSION,
      ...this._sleepingView(),
      // Left out when this hub serves no phone listener, so the frame is the
      // one an older hub sends.
      ...(this.phoneListenerOffer.size > 0
        ? {
            capabilities: [...this.phoneListenerOffer].sort().map(
              (listener): BridgeCapability => (listener === 'wifi' ? 'phone-wifi' : 'phone-cable'),
            ),
          }
        : {}),
    };
  }

  /**
   * The browser an older relay is tied to, or undefined once that browser has
   * been gone longer than the binding grace. The tie is dropped then, so the
   * relay is described, and next served, by whichever browser is the default.
   */
  private _legacyBinding(relayId: string): string | undefined {
    const key = this.legacyRelayBrowsers.get(relayId);
    if (!key || this.slots.has(key)) return key;
    const goneAt = this.slotGoneAt.get(key);
    if (goneAt !== undefined && Date.now() - goneAt <= this.legacyRelayBindingGraceMs) return key;
    this.legacyRelayBrowsers.delete(relayId);
    return undefined;
  }

  /**
   * An older relay sends nothing while it is told no extension is connected,
   * so it cannot be left waiting for its own next frame to learn that its
   * browser is gone for good. Once the grace is over it is told again, and by
   * then _legacyBinding describes the browser that is left.
   */
  private _scheduleLegacyBindingExpiry(): void {
    const timer = setTimeout(() => {
      this.legacyBindingTimers.delete(timer);
      if (this.mode === 'hub') this._broadcastRelayState();
    }, this.legacyRelayBindingGraceMs + 10);
    timer.unref?.();
    this.legacyBindingTimers.add(timer);
  }

  private _buildRelayState(relayId: string | null = null, refusals?: BrowserRefusal[]): RelayState {
    return { type: 'relay:state', ...this._relayView(relayId, refusals) };
  }

  private _broadcastRelayState(): void {
    // Decided once for the whole broadcast: it can mean reading the pin.
    const refusals = this._currentRefusals();
    for (const [relayId, ws] of this.relayClients) {
      if (ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify(this._buildRelayState(relayId, refusals)));
      }
    }
  }

  /** A state frame, checked field by field. Null if any of it is not as expected. */
  private _parseExtensionState(
    frame: Record<string, unknown>,
    kind: BrowserKind,
  ): ExtensionStateReport | null {
    const { extensionId, extensionVersion, installInstanceId, normalWindowCount, connectedAt } = frame;
    // Chrome's id is 32 letters. Safari's is its bundle id, followed by the
    // signing team in parentheses.
    const idPattern = kind === 'safari' ? SAFARI_EXTENSION_ID_PATTERN : /^[a-p]{32}$/;
    if (
      typeof extensionId !== 'string' || extensionId.length > 128 || !idPattern.test(extensionId)
      || typeof extensionVersion !== 'string' || extensionVersion.length > 64
      || typeof installInstanceId !== 'string' || installInstanceId.length > 128
      || !Number.isInteger(normalWindowCount) || (normalWindowCount as number) < 0
      || (normalWindowCount as number) > 1000
      || !(connectedAt === null || (typeof connectedAt === 'string' && connectedAt.length <= 64))
    ) return null;
    return {
      attachment: {
        extensionId,
        extensionVersion,
        installInstanceId,
        normalWindowCount: normalWindowCount as number,
        connectedAt: connectedAt as string | null,
      },
      focusedAt: frame.focusedAt,
    };
  }

  /** Record a focus report. True when it moved the browser's last focus forward. */
  private _applyFocus(slot: ExtensionSlot, value: unknown): boolean {
    if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0) return false;
    // Never later than now: a browser cannot claim the default from the future.
    const at = Math.min(value, Date.now());
    if (slot.focusedAt !== null && at <= slot.focusedAt) return false;
    slot.focusedAt = at;
    this.lastFocusedAt.set(slot.key, at);
    return true;
  }

  /**
   * Handle a message FROM the extension (a response to some request).
   * Route it to the correct origin (local pending request or relay client).
   */
  private _handleExtensionMessage(ws: WsWebSocket, raw: string): void {
    let parsed: Record<string, unknown>;
    try {
      parsed = JSON.parse(raw) as Record<string, unknown>;
      if (parsed.type === 'mcp:ping') {
        const heartbeat = this._parseHeartbeatPing(parsed);
        if (!heartbeat) return;
        const heartbeatAt = Date.now();
        // A socket just replaced can still deliver a ping already in flight. It
        // is answered, but must not arm or refresh its successor's liveness.
        // Nor may one browser's ping refresh another browser's slot.
        const pinged = this._slotOf(ws);
        const current = pinged !== null;
        if (pinged) {
          pinged.lastHeartbeatAt = heartbeatAt;
          pinged.heartbeatCount += 1;
        }
        if (ws.readyState === WebSocket.OPEN) {
          ws.send(JSON.stringify(heartbeat.nonce === undefined
            ? { type: 'mcp:pong', ts: heartbeatAt }
            : { type: 'mcp:pong', ts: heartbeatAt, nonce: heartbeat.nonce }));
        }
        if (current) this._broadcastRelayState();
        return;
      }
      const stateSlot = parsed.type === 'mcp:extension-state' || parsed.type === 'mcp:browser-state'
        ? this._slotOf(ws)
        : null;
      if (parsed.type === 'mcp:extension-state') {
        const waiting = this.pendingExtensions.get(ws);
        if (!stateSlot && !waiting) return;
        const report = this._parseExtensionState(
          parsed,
          stateSlot ? stateSlot.kind : browserKindOf((waiting as PendingExtension).origin),
        );
        if (!report) return;
        if (waiting) {
          // The frame that says which install this socket is.
          this._attachExtension(ws, waiting.origin, report);
          return;
        }
        if (stateSlot) {
          // A slot keeps the name it was attached under. A build that reports
          // late is still shown with what it says about itself.
          stateSlot.attachment = report.attachment;
          this._applyFocus(stateSlot, report.focusedAt);
          this._broadcastRelayState();
        }
        return;
      }
      if (parsed.type === 'mcp:browser-state' && stateSlot) {
        // Focus reports decide the default browser, so they are rate limited
        // and taken only from a socket that holds a slot.
        const now = Date.now();
        if (now - stateSlot.lastBrowserStateAt < BROWSER_STATE_MIN_INTERVAL_MS) return;
        stateSlot.lastBrowserStateAt = now;
        if (this._applyFocus(stateSlot, parsed.focusedAt)) this._broadcastRelayState();
        return;
      }
      if (parsed.type === 'mcp:extension-state' || parsed.type === 'mcp:browser-state') return;
    } catch {
      console.error(`[FSB Bridge ${this.instanceId}] Failed to parse extension message`);
      return;
    }

    if (typeof parsed.type === 'string' && parsed.type.startsWith('ext:')) {
      if (!this._isCurrentExtAuthority(ws)) {
        this._revokeExtAuthority(ws, parsed.id);
        return;
      }

      const extFrame = parseExtFrame(parsed);
      if (extFrame?.type === 'ext:request') {
        this._handleExtRequest(ws, extFrame);
      } else {
        const id = typeof parsed.id === 'string' && parsed.id.length > 0 && parsed.id.length <= 200
          ? parsed.id
          : 'invalid_ext_request';
        this._sendExtResponse(ws, makeExtError(
          id,
          'invalid_ext_request',
          'Extension request frame is invalid',
          false,
        ));
      }
      return;
    }

    const resp = parsed as unknown as MCPResponse;

    const route = this.messageOrigin.get(resp.id);
    // An answer counts only from the browser the request went to. Another
    // browser that happens to use the same id must not settle it.
    const asked = route?.browser ?? this.pendingRequests.get(resp.id)?.browser ?? null;
    if (asked !== null && asked !== (this.acceptedSocketMetadata.get(ws)?.browserKey ?? null)) {
      console.error(`[FSB Bridge ${this.instanceId}] Dropped a response from a browser that was not asked`);
      return;
    }
    const origin = route?.origin;

    // Progress notifications
    if (resp.type === 'mcp:progress') {
      if (origin === 'local') {
        const listener = this.progressListeners.get(resp.id);
        if (listener) listener(resp);
      } else if (origin) {
        // Forward progress to relay client
        const relayWs = this.relayClients.get(origin);
        if (relayWs) relayWs.send(raw);
      }
      return;
    }

    // Final result
    if (origin === 'local' || !origin) {
      // Handle locally (same as original logic). A late answer to a call that
      // already gave up still clears its routing entry.
      this.messageOrigin.delete(resp.id);
      const pending = this.pendingRequests.get(resp.id);
      if (pending) {
        clearTimeout(pending.timeout);
        this.pendingRequests.delete(resp.id);
        this.progressListeners.delete(resp.id);
        pending.resolve(resp);
      }
    } else {
      // Forward to relay client
      if (route?.registers === true && resp.payload?.success === true) {
        this._noteRelayAgent(origin, resp.payload.agentId, route.browser);
      }
      const relayWs = this.relayClients.get(origin);
      if (relayWs) {
        relayWs.send(raw);
      }
      this.messageOrigin.delete(resp.id);
    }
  }

  // --------------------------------------------------------------------------
  // Safari asleep
  // --------------------------------------------------------------------------

  /**
   * Keep a record on disk of when each Safari was last attached
   * (~/.fsb/agent-runtime/browsers-seen.json, or the given folder), so a
   * server that starts while Safari is asleep knows to wait for it. The MCP
   * servers turn it on. A bridge built for a test or a one-off command does
   * not, and never reads or writes the file.
   */
  rememberBrowsers(rootPath?: string): void {
    this.presence = new BrowserPresence(rootPath ? { rootPath } : {});
  }

  /** A Safari went quiet. Remembered so a call for it can wait for it to wake. */
  private _noteSleepingBrowser(key: string): void {
    if (this.mode !== 'hub') return;
    this.sleepingSafari.delete(key);
    this.sleepingSafari.set(key, Date.now());
    while (this.sleepingSafari.size > MAX_SLEEPING_BROWSERS) {
      const oldest = this.sleepingSafari.keys().next().value;
      if (oldest === undefined) break;
      this.sleepingSafari.delete(oldest);
    }
    this.presence?.recordSeen(key, 'safari');
  }

  /** What a relay is told about them: only when there are some. */
  private _sleepingView(): { sleepingBrowsers?: SleepingBrowserEntry[] } {
    const now = Date.now();
    const entries: SleepingBrowserEntry[] = [];
    for (const [key, lastSeenAt] of this.sleepingSafari) {
      if (this.slots.has(key) || now - lastSeenAt > SLEEPING_BROWSER_TTL_MS) continue;
      entries.push({ key, kind: 'safari', lastSeenAt });
    }
    return entries.length > 0 ? { sleepingBrowsers: entries } : {};
  }

  /**
   * Safari browsers that were attached and have gone quiet, newest first:
   * what this hub saw, what the hub said as a relay, and the record on disk.
   * One attached now is not listed, nor one last seen more than a day ago.
   */
  get sleepingBrowsers(): SleepingBrowser[] {
    const now = Date.now();
    const merged = new Map<string, SleepingBrowserEntry & { waitedOutAt?: number }>();
    const add = (key: string, kind: BrowserKind, lastSeenAt: number, waitedOutAt?: number): void => {
      if (kind !== 'safari') return;
      const known = merged.get(key);
      const entry = known ?? { key, kind, lastSeenAt };
      entry.lastSeenAt = Math.max(entry.lastSeenAt, lastSeenAt);
      if (waitedOutAt !== undefined) entry.waitedOutAt = Math.max(entry.waitedOutAt ?? 0, waitedOutAt);
      merged.set(key, entry);
    };
    if (this.mode === 'hub') {
      for (const [key, lastSeenAt] of this.sleepingSafari) add(key, 'safari', lastSeenAt);
    } else if (this.mode === 'relay') {
      for (const entry of this.relaySleepingBrowsers) add(entry.key, entry.kind, entry.lastSeenAt);
    }
    for (const sighting of this.presence?.read() ?? []) {
      add(sighting.key, sighting.kind, sighting.lastSeenAt, sighting.waitedOutAt);
    }
    for (const [key, at] of this.wakeTimedOutAt) {
      const entry = merged.get(key);
      if (entry) entry.waitedOutAt = Math.max(entry.waitedOutAt ?? 0, at);
    }
    const attached = new Set((this.browserRoster ?? []).map((entry) => entry.key));
    return [...merged.values()]
      .filter((entry) => !attached.has(entry.key) && now - entry.lastSeenAt <= SLEEPING_BROWSER_TTL_MS)
      .sort((a, b) => b.lastSeenAt - a.lastSeenAt)
      .map((entry) => ({
        key: entry.key,
        kind: entry.kind,
        lastSeenAt: entry.lastSeenAt,
        wakeTimedOut: entry.waitedOutAt !== undefined && entry.waitedOutAt >= entry.lastSeenAt,
      }));
  }

  /**
   * A call waited for this browser and it did not come. Calls for it fail at
   * once from now until it is seen again, here and, through the record on
   * disk, in every other server.
   */
  noteWakeTimedOut(browser: string): void {
    if (typeof browser !== 'string' || !BROWSER_KEY_PATTERN.test(browser)) return;
    const known = this.sleepingBrowsers.find((entry) => entry.key === browser);
    this.wakeTimedOutAt.delete(browser);
    this.wakeTimedOutAt.set(browser, Date.now());
    while (this.wakeTimedOutAt.size > MAX_SLEEPING_BROWSERS) {
      const oldest = this.wakeTimedOutAt.keys().next().value;
      if (oldest === undefined) break;
      this.wakeTimedOutAt.delete(oldest);
    }
    if (known) this.presence?.recordWaitedOut(browser, known.kind, known.lastSeenAt);
  }

  // --------------------------------------------------------------------------
  // Releasing a departed relay's agents
  // --------------------------------------------------------------------------

  /** Remember that a relay holds an agent in a browser. */
  private _noteRelayAgent(relayId: string, agentId: unknown, browser: string): void {
    if (typeof agentId !== 'string'
      || agentId.length === 0
      || agentId.length > 128
      || agentId.startsWith('legacy:')) return;
    let agents = this.relayAgents.get(relayId);
    if (!agents) {
      agents = new Map();
      this.relayAgents.set(relayId, agents);
    }
    if (!agents.has(agentId) && agents.size >= RELAY_AGENT_LIMIT) {
      const oldest = agents.keys().next().value;
      if (oldest !== undefined) agents.delete(oldest);
    }
    agents.set(agentId, browser);
  }

  /** The relay released this agent itself. */
  private _forgetRelayAgent(relayId: string, agentId: unknown): void {
    if (typeof agentId !== 'string') return;
    const agents = this.relayAgents.get(relayId);
    if (!agents) return;
    agents.delete(agentId);
    if (agents.size === 0) this.relayAgents.delete(relayId);
  }

  private _cancelRelayAgentRelease(relayId: string): void {
    const timer = this.relayAgentReleaseTimers.get(relayId);
    if (timer) clearTimeout(timer);
    this.relayAgentReleaseTimers.delete(relayId);
  }

  /** A relay went away. Unless it comes back in time, release its agents. */
  private _scheduleRelayAgentRelease(relayId: string): void {
    this._cancelRelayAgentRelease(relayId);
    if (!this.relayAgents.has(relayId)) return;
    const timer = setTimeout(() => {
      this.relayAgentReleaseTimers.delete(relayId);
      const agents = this.relayAgents.get(relayId);
      this.relayAgents.delete(relayId);
      if (!agents) return;
      console.error(`[FSB Bridge ${this.instanceId}] Relay ${relayId} did not come back; releasing ${agents.size} agent(s)`);
      for (const [agentId, browser] of agents) this._releaseAgentIn(browser, agentId, 0);
    }, this.relayAgentReleaseGraceMs);
    timer.unref?.();
    this.relayAgentReleaseTimers.set(relayId, timer);
  }

  /**
   * Release one agent in one browser. A browser that is not attached gets the
   * release when it attaches again; a failed release is tried again then, up
   * to AGENT_RELEASE_ATTEMPTS in all.
   */
  private _releaseAgentIn(browser: string, agentId: string, attempts: number): void {
    if (!this.slots.has(browser)) {
      this._queueAgentRelease(browser, agentId, attempts);
      return;
    }
    const retry = (): void => {
      if (attempts + 1 >= AGENT_RELEASE_ATTEMPTS) return;
      this._queueAgentRelease(browser, agentId, attempts + 1);
      if (this.slots.has(browser)) this._scheduleAgentReleaseFlush(browser);
    };
    this.sendAndWait(
      { type: 'agent:release', payload: { agentId, reason: 'relay-disconnected' }, browser },
      { timeout: 10_000 },
    ).then((result) => {
      if (!result || result.success !== true) retry();
    }, retry);
  }

  private _queueAgentRelease(browser: string, agentId: string, attempts: number): void {
    let queued = this.queuedAgentReleases.get(browser);
    if (!queued) {
      queued = new Map();
      this.queuedAgentReleases.set(browser, queued);
    }
    if (!queued.has(agentId) && queued.size >= QUEUED_AGENT_RELEASE_LIMIT) {
      const oldest = queued.keys().next().value;
      if (oldest !== undefined) queued.delete(oldest);
    }
    queued.set(agentId, attempts);
  }

  /** Send the releases held for a browser, shortly after it attaches. */
  private _scheduleAgentReleaseFlush(browser: string): void {
    if (!this.queuedAgentReleases.has(browser) || this.agentReleaseFlushTimers.has(browser)) return;
    const timer = setTimeout(() => {
      this.agentReleaseFlushTimers.delete(browser);
      const queued = this.queuedAgentReleases.get(browser);
      if (!queued || !this.slots.has(browser)) return;
      this.queuedAgentReleases.delete(browser);
      for (const [agentId, attempts] of queued) this._releaseAgentIn(browser, agentId, attempts);
    }, this.agentReleaseFlushDelayMs);
    timer.unref?.();
    this.agentReleaseFlushTimers.set(browser, timer);
  }

  private _clearAgentReleases(): void {
    for (const timer of this.relayAgentReleaseTimers.values()) clearTimeout(timer);
    for (const timer of this.agentReleaseFlushTimers.values()) clearTimeout(timer);
    this.relayAgentReleaseTimers.clear();
    this.agentReleaseFlushTimers.clear();
    this.relayAgents.clear();
    this.queuedAgentReleases.clear();
  }

  private _parseHeartbeatPing(
    value: Record<string, unknown>,
  ): { nonce?: string } | null {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
    const keys = Object.keys(value).sort();
    const hasNonce = Object.prototype.hasOwnProperty.call(value, 'nonce');
    if (
      keys.length !== (hasNonce ? 3 : 2)
      || keys[0] !== (hasNonce ? 'nonce' : 'ts')
      || keys[hasNonce ? 1 : 0] !== 'ts'
      || keys[hasNonce ? 2 : 1] !== 'type'
      || value.type !== 'mcp:ping'
      || typeof value.ts !== 'number'
      || !Number.isSafeInteger(value.ts)
      || value.ts < 0
    ) {
      return null;
    }
    if (!hasNonce) return {};
    if (
      typeof value.nonce !== 'string'
      || value.nonce.length < HEARTBEAT_NONCE_MIN_LENGTH
      || value.nonce.length > HEARTBEAT_NONCE_MAX_LENGTH
      || !HEARTBEAT_NONCE_PATTERN.test(value.nonce)
    ) {
      return null;
    }
    return { nonce: value.nonce };
  }

  private _isCurrentExtAuthority(ws: WsWebSocket): boolean {
    const metadata = this.acceptedSocketMetadata.get(ws);
    if (!metadata?.extAuthorized || !metadata.browserOrigin || !metadata.sessionId) return false;
    const state = readBridgeAuthState();
    return state !== null
      && state.sessionId === metadata.sessionId
      && state.allowedExtensionOrigin === metadata.browserOrigin;
  }

  private _revokeExtAuthority(ws: WsWebSocket, requestId: unknown): void {
    const metadata = this.acceptedSocketMetadata.get(ws);
    if (!metadata) return;
    metadata.extAuthorized = false;
    const revoked = this._slotOf(ws);
    if (revoked) revoked.closeCause = 'extension_auth_revoked';
    logBridgeEvent({
      event: 'ext_authority_revoked',
      instanceId: this.instanceId,
      origin: metadata.browserOrigin,
    });
    if (!metadata.unauthorizedSent && ws.readyState === WebSocket.OPEN) {
      metadata.unauthorizedSent = true;
      const id = typeof requestId === 'string' && requestId.length > 0 && requestId.length <= 200
        ? requestId
        : 'ext_unauthorized';
      ws.send(JSON.stringify(makeExtError(
        id,
        'ext_unauthorized',
        'Extension authorization is unavailable',
        false,
      )));
    }
    if (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING) {
      ws.close(1008, 'Extension authorization revoked');
    }
  }

  private _handleExtRequest(ws: WsWebSocket, request: ExtRequest): void {
    if (request.method === 'bridge.auth-status') {
      this._sendExtResponse(ws, {
        id: request.id,
        type: 'ext:response',
        payload: { authorized: true },
      });
      return;
    }

    if (this.activeExtRequests.has(request.id)) {
      this._sendExtResponse(ws, makeExtError(
        request.id,
        'invalid_ext_request',
        'Extension request ID is already active',
        false,
      ));
      return;
    }

    // The browser this request came from. What it starts (a delegated run)
    // belongs to that profile, so the handler is told which one it is.
    const browser = this._slotOf(ws)?.key ?? null;

    if (this.capabilities.has('agent-spawn') && this.handleExtRequest) {
      const route: ActiveExtRequest = {
        id: request.id,
        originSocket: ws,
        browser,
        target: 'local',
        settled: false,
        abortController: new AbortController(),
      };
      this.activeExtRequests.set(request.id, route);
      void this._invokeLocalExtHandler(request, route);
      return;
    }

    // While draining, the service holds the port but has no extension yet,
    // so a delegated run started now could not reach the browser, and its
    // open route would hold the drain. The extension retries once it has
    // moved to the service.
    if (this.hubHandoff?.phase === 'draining') {
      this._sendExtResponse(ws, makeExtError(
        request.id,
        'agent_provider_offline',
        'The local agent service is taking over the connection; retry shortly',
        true,
      ));
      return;
    }

    for (const [relayId, relaySocket] of this.relayClients) {
      if (
        relaySocket.readyState === WebSocket.OPEN
        && this.relayCapabilities.get(relayId)?.has('agent-spawn')
      ) {
        const route: ActiveExtRequest = {
          id: request.id,
          originSocket: ws,
          browser,
          target: 'relay',
          relayId,
          settled: false,
          abortController: null,
        };
        this.activeExtRequests.set(request.id, route);
        if (browser) {
          // Sent first, and as its own frame: the request itself has an exact
          // key list. A relay from before this ignores a frame it does not know.
          const extRoute: RelayExtRoute = { type: 'relay:ext-route', requestId: request.id, browser };
          relaySocket.send(JSON.stringify(extRoute));
        }
        relaySocket.send(JSON.stringify(request));
        return;
      }
    }

    this._sendExtResponse(ws, makeExtError(
      request.id,
      'agent_provider_offline',
      'No extension request handler is available',
      true,
    ));
  }

  private async _invokeLocalExtHandler(
    request: ExtRequest,
    route: ActiveExtRequest,
  ): Promise<void> {
    const handler = this.handleExtRequest;
    if (!handler) return;
    const emit = (event: ExtEvent): void => {
      const current = this.activeExtRequests.get(request.id);
      const parsedEvent = parseExtFrame(event);
      if (
        current !== route
        || route.settled
        || parsedEvent?.type !== 'ext:event'
        || parsedEvent.id !== request.id
      ) {
        console.error(`[FSB Bridge ${this.instanceId}] Dropped invalid or late local extension event`);
        return;
      }
      if (route.originSocket.readyState === WebSocket.OPEN) {
        route.originSocket.send(JSON.stringify(parsedEvent));
      }
    };

    try {
      const payload = await handler(request, emit, {
        signal: route.abortController!.signal,
        browser: route.browser,
      });
      const response = parseExtFrame({
        id: request.id,
        type: 'ext:response',
        payload,
      });
      if (response?.type !== 'ext:response' || !('payload' in response)) {
        throw new Error('invalid handler result');
      }
      this._settleExtRoute(route, response);
    } catch {
      console.error(`[FSB Bridge ${this.instanceId}] Local extension request handler failed`);
      this._settleExtRoute(route, makeExtError(
        request.id,
        'invalid_ext_request',
        'Extension request handler failed',
        false,
      ));
    }
  }

  private _settleExtRoute(route: ActiveExtRequest, response: ExtResponse): void {
    if (route.settled || this.activeExtRequests.get(route.id) !== route) return;
    route.settled = true;
    this.activeExtRequests.delete(route.id);
    this._sendExtResponse(route.originSocket, response);
  }

  /**
   * A replaced extension socket has closed, so nothing it was sent can be
   * answered any more. Relays find out when their calls time out; this
   * process's own calls are rejected now, as on any extension disconnect, so
   * a run_task does not wait out its 10 minutes. An entry left here would
   * keep isIdle() false, blocking step-down, uninstall and hub handover.
   */
  private _dropRoutesOnReplacedSocket(ws: WsWebSocket): void {
    const routes = this.routesOnReplacedSocket.get(ws);
    if (!routes) return;
    this.routesOnReplacedSocket.delete(ws);
    for (const [msgId, relayId] of routes.relayRoutes) {
      if (this.messageOrigin.get(msgId)?.origin === relayId) this.messageOrigin.delete(msgId);
    }
    for (const msgId of routes.localIds) {
      if (this.messageOrigin.get(msgId)?.origin === 'local') this.messageOrigin.delete(msgId);
      const pending = this.pendingRequests.get(msgId);
      if (!pending) continue;
      clearTimeout(pending.timeout);
      this.pendingRequests.delete(msgId);
      this.progressListeners.delete(msgId);
      // Literal, so the sw_evicted recovery still arms; the cause rides on
      // the property, as in the close handler for the current socket.
      const error = new Error('Extension disconnected') as BridgeDisconnectError;
      error.bridgeDisconnectReason = 'extension_replaced';
      pending.reject(error);
    }
  }

  private _abortRoutesForOrigin(originSocket: WsWebSocket): void {
    for (const route of [...this.activeExtRequests.values()]) {
      if (route.originSocket === originSocket) this._abortExtRoute(route);
    }
  }

  private _abortExtRoute(route: ActiveExtRequest): void {
    if (route.settled || this.activeExtRequests.get(route.id) !== route) return;
    route.settled = true;
    this.activeExtRequests.delete(route.id);
    if (route.target === 'local') {
      route.abortController?.abort(new Error('route_lost'));
      return;
    }
    if (!route.relayId) return;
    const relaySocket = this.relayClients.get(route.relayId);
    if (relaySocket?.readyState === WebSocket.OPEN) {
      relaySocket.send(JSON.stringify(makeExtError(
        route.id,
        'bridge_topology_changed',
        'Extension route closed before delegation settled',
        true,
      )));
    }
  }

  private _sendExtResponse(socket: WsWebSocket, response: ExtResponse): void {
    if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify(response));
  }

  private _settleRoutesForRelay(relayId: string): void {
    for (const route of [...this.activeExtRequests.values()]) {
      if (route.target !== 'relay' || route.relayId !== relayId) continue;
      this._settleExtRoute(route, makeExtError(
        route.id,
        'bridge_topology_changed',
        'Selected relay disconnected before responding',
        true,
      ));
    }
  }

  /**
   * Handle a message FROM a relay client (a request to forward to extension).
   */
  private _handleRelayClientMessage(clientId: string, raw: string): void {
    let parsed: Record<string, unknown>;
    try {
      parsed = JSON.parse(raw) as Record<string, unknown>;
    } catch {
      console.error(`[FSB Bridge ${this.instanceId}] Failed to parse relay client message`);
      return;
    }

    // Relay control frames are for the hub alone and are never passed on to
    // the extension, including ones this version does not know.
    if (typeof parsed.type === 'string' && parsed.type.startsWith('relay:')) {
      this._handleRelayControlFrame(clientId, parsed);
      return;
    }

    if (typeof parsed.type === 'string' && parsed.type.startsWith('ext:')) {
      const frame = parseExtFrame(parsed);
      if (frame?.type !== 'ext:event' && frame?.type !== 'ext:response') {
        console.error(`[FSB Bridge ${this.instanceId}] Dropped invalid relay extension frame`);
        return;
      }
      const route = this.activeExtRequests.get(frame.id);
      if (route?.target !== 'relay' || route.relayId !== clientId || route.settled) {
        console.error(`[FSB Bridge ${this.instanceId}] Dropped extension frame from unselected relay`);
        return;
      }
      if (frame.type === 'ext:event') {
        if (route.originSocket.readyState === WebSocket.OPEN) {
          route.originSocket.send(JSON.stringify(frame));
        }
        return;
      }
      this._settleExtRoute(route, frame);
      return;
    }

    const msg = parsed as unknown as MCPMessage;

    const target = this._slotForRelayFrame(clientId, parsed.browser);
    if (!target.slot) {
      // Can't forward -- send error back to relay client
      const errorResp: MCPResponse = {
        id: msg.id,
        type: 'mcp:error',
        payload: target.error,
      };
      const relayWs = this.relayClients.get(clientId);
      if (relayWs) relayWs.send(JSON.stringify(errorResp));
      return;
    }

    // A phone is reached only by name. Its frame takes the same step as this
    // process's own calls before anything is recorded or forwarded.
    if (target.slot.kind === 'android') {
      this._forwardRelayFrameToPhone(clientId, target.slot, parsed);
      return;
    }

    // Track origin so we can route the response back
    this.messageOrigin.set(msg.id, {
      origin: clientId,
      browser: target.slot.key,
      ...(msg.type === 'agent:register' ? { registers: true } : {}),
    });
    const frameAgentId = msg.payload && typeof msg.payload === 'object'
      ? (msg.payload as { agentId?: unknown }).agentId
      : undefined;
    if (msg.type === 'agent:release') this._forgetRelayAgent(clientId, frameAgentId);
    else this._noteRelayAgent(clientId, frameAgentId, target.slot.key);

    // Forward to the browser. `browser` is this hub's own routing: an
    // extension is sent the frame without it.
    if (Object.prototype.hasOwnProperty.call(parsed, 'browser')) {
      const { browser: _routing, ...frame } = parsed;
      target.slot.socket.send(JSON.stringify(frame));
    } else {
      target.slot.socket.send(raw);
    }
  }

  /**
   * Choose the browser for one relayed request.
   *
   * A frame that names a browser goes there or fails: it never falls back to
   * another one. A frame that names none comes from a client that predates the
   * roster. That relay is given the default browser on its first frame and
   * keeps it, through a worker restart too, until the browser has been gone
   * for the binding grace (a minute by default).
   */
  private _slotForRelayFrame(
    relayId: string,
    requested: unknown,
  ): { slot: ExtensionSlot; error?: undefined } | { slot: null; error: Record<string, unknown> } {
    if (typeof requested === 'string' && requested) {
      const slot = BROWSER_KEY_PATTERN.test(requested) ? this.slots.get(requested) ?? null : null;
      if (slot) return { slot };
      return {
        slot: null,
        error: {
          success: false,
          error: 'browser_not_connected',
          code: 'BROWSER_NOT_CONNECTED',
          browser: requested.slice(0, 32),
          connectedBrowsers: [...this.slots.keys()],
        },
      };
    }

    let key = this._legacyBinding(relayId);
    if (!key) {
      const fallback = this._defaultSlot();
      if (fallback) {
        key = fallback.key;
        this.legacyRelayBrowsers.set(relayId, key);
        // From here on this relay hears about its own browser.
        const relayWs = this.relayClients.get(relayId);
        if (relayWs?.readyState === WebSocket.OPEN) {
          relayWs.send(JSON.stringify(this._buildRelayState(relayId)));
        }
      }
    }
    const slot = key ? this.slots.get(key) ?? null : null;
    return slot ? { slot } : { slot: null, error: { success: false, error: 'extension_not_connected' } };
  }

  // --------------------------------------------------------------------------
  // Relay mode
  // --------------------------------------------------------------------------

  private _applyRelayState(state: RelayWelcome | RelayState): void {
    this.hubConnected = true;
    this.activeHubInstanceId = state.hubInstanceId;
    // Replaced whole on every state: a roster is never merged with an older
    // one, and a hub that sends none leaves it null.
    const previousRoster = this.relayBrowsers;
    const previouslyConnected = this.relayExtensionConnected;
    this.relayBrowsers = parseRoster(state.browsers);
    this.relayRefusedBrowsers = parseRefusals(state.refusedBrowsers);
    this.relaySleepingBrowsers = parseSleeping(state.sleepingBrowsers);
    this.relayHubVersion = typeof state.hubVersion === 'string' && state.hubVersion.length <= 32
      ? state.hubVersion
      : null;
    this.relayExtensionConnected = this.relayBrowsers
      ? this.relayBrowsers.length > 0
      : state.extensionConnected === true;
    this.relayCount = Number.isFinite(state.relayCount) ? state.relayCount : 0;
    this.relayLastExtensionHeartbeatAt = typeof state.lastExtensionHeartbeatAt === 'number'
      ? state.lastExtensionHeartbeatAt
      : null;
    this.lastDisconnectReason = typeof state.lastDisconnectReason === 'string'
      ? state.lastDisconnectReason
      : null;
    this.relayExtensionAttachment = state.extensionAttachment ?? null;
    this.connected = this.relayExtensionConnected;
    for (const [id, pending] of this.pendingRequests) {
      if (pending.relayBrowser === undefined) continue;
      const lostBrowser = pending.relayBrowser && previousRoster?.some(entry => entry.key === pending.relayBrowser)
        && this.relayBrowsers && !this.relayBrowsers.some(entry => entry.key === pending.relayBrowser);
      if (lostBrowser || (previouslyConnected && !this.connected)) {
        this._rejectOnBrowserDisconnect(id, pending, this.lastDisconnectReason);
      }
    }
    // Only the two phone listener names are read. Anything else a hub lists
    // there, or a list that is not a list, says nothing of the phone.
    this.relayHubPhoneListeners.clear();
    if (Array.isArray(state.capabilities)) {
      for (const capability of state.capabilities as unknown[]) {
        if (capability === 'phone-wifi') this.relayHubPhoneListeners.add('wifi');
        if (capability === 'phone-cable') this.relayHubPhoneListeners.add('cable');
      }
    }
    this._notePhoneListenerRole();
  }

  private _rejectOnBrowserDisconnect(id: string, pending: PendingRequest, cause: string | null): void {
    clearTimeout(pending.timeout);
    this.pendingRequests.delete(id);
    this.progressListeners.delete(id);
    const error = new Error('Extension disconnected') as BridgeDisconnectError;
    if (cause) error.bridgeDisconnectReason = cause;
    pending.reject(error);
  }

  /**
   * Connect to the hub as a relay. With promoteIfUnreachable false, a
   * connection that never completes its handshake leaves the next step to the
   * caller instead of competing for the port from its close handler.
   */
  private _startAsRelay(
    { promoteIfUnreachable = true }: { promoteIfUnreachable?: boolean } = {},
  ): Promise<void> {
    return new Promise<void>((resolve, reject) => {
      this.intentionalClose = false;
      this.mode = 'relay';
      this.hubConnected = false;
      this.activeHubInstanceId = null;
      this.relayExtensionConnected = false;
      this.connected = false;
      this.relayHubPhoneListeners.clear();
      this._notePhoneListenerRole();

      let welcomed = false;
      let handshakeSettled = false;
      let handshakeTimer: ReturnType<typeof setTimeout> | null = null;
      const settleResolve = (): void => {
        if (handshakeSettled) return;
        handshakeSettled = true;
        if (handshakeTimer) clearTimeout(handshakeTimer);
        resolve();
      };
      const settleReject = (err: Error): void => {
        if (handshakeSettled) return;
        handshakeSettled = true;
        if (handshakeTimer) clearTimeout(handshakeTimer);
        reject(err);
      };

      try {
        const relayHost = this.host === '::1' ? '[::1]' : this.host;
        this.hubConnection = new WebSocket(`ws://${relayHost}:${this.port}`);
      } catch (err) {
        settleReject(err instanceof Error ? err : new Error(String(err)));
        return;
      }
      const hubSocket = this.hubConnection;

      handshakeTimer = setTimeout(() => {
        if (!this.hubConnected && this.mode === 'relay') {
          this.hubConnection?.close();
          settleReject(new Error('Relay handshake timed out'));
        }
      }, this.relayHandshakeTimeoutMs);

      this.hubConnection.on('open', () => {
        // Send handshake
        const hello: RelayHello = this.capabilities.size > 0
          ? {
              type: 'relay:hello',
              instanceId: this.instanceId,
              capabilities: [...this.capabilities],
            }
          : { type: 'relay:hello', instanceId: this.instanceId };
        this.hubConnection!.send(JSON.stringify(hello));
        console.error(`[FSB Bridge ${this.instanceId}] Relay mode: connected to hub, sent hello`);
      });

      this.hubConnection.on('message', (data: Buffer | string) => {
        const raw = typeof data === 'string' ? data : data.toString();
        let parsed: Record<string, unknown>;
        try {
          parsed = JSON.parse(raw);
        } catch {
          console.error(`[FSB Bridge ${this.instanceId}] Failed to parse hub message`);
          return;
        }

        // Once this process has taken the hub over, the old hub only finishes
        // what was already sent through it; its view of the topology is stale.
        if (this.retiredHubSockets.has(hubSocket)) {
          this._handleRetiredHubMessage(hubSocket, parsed);
          return;
        }

        // Handle welcome handshake
        if (parsed.type === 'relay:welcome') {
          this._applyRelayState(parsed as unknown as RelayWelcome);
          this.reconnectDelay = 0;
          this.daemonDeferrals = 0;
          welcomed = true;
          console.error(`[FSB Bridge ${this.instanceId}] Relay mode: handshake complete, ready`);
          settleResolve();
          if (this.hubClaimed) {
            // A new hub: forget any retry meant for the previous one.
            this._cancelHubClaimRetry();
            this.hubClaimRetryDelayMs = this.hubClaimRetryMs;
            this._requestHubHandoff(hubSocket);
          }
          return;
        }

        if (parsed.type === 'relay:state') {
          this._applyRelayState(parsed as unknown as RelayState);
          return;
        }

        if (parsed.type === 'relay:ext-route') {
          this._noteRelayExtRoute(parsed);
          return;
        }

        if (typeof parsed.type === 'string' && parsed.type.startsWith('relay:')) {
          this._handleHubControlFrame(hubSocket, parsed);
          return;
        }

        if (typeof parsed.type === 'string' && parsed.type.startsWith('ext:')) {
          const frame = parseExtFrame(parsed);
          if (frame?.type === 'ext:request') {
            this._handleRelayedExtRequest(frame, hubSocket);
          } else if (
            frame?.type === 'ext:response'
            && frame.error?.code === 'bridge_topology_changed'
          ) {
            this._abortRelayedExtRequest(frame.id, hubSocket);
          } else {
            console.error(`[FSB Bridge ${this.instanceId}] Dropped invalid hub extension frame`);
          }
          return;
        }

        // Handle responses routed back from hub
        this._handleRelayResponse(parsed as unknown as MCPResponse);
      });

      this.hubConnection.on('close', () => {
        if (!handshakeSettled) {
          settleReject(new Error('Relay connection closed before handshake completed'));
        }

        for (const [id, route] of [...this.relayActiveExtRequests]) {
          if (route.hubSocket === hubSocket) this._abortRelayedExtRequest(id, hubSocket);
        }
        if (this.retiredHubSockets.has(hubSocket)) {
          if (this.retiredHubConnection === hubSocket) this._forgetRetiredHubConnection();
          return;
        }
        const handedOff = this.handoffNoticeSocket === hubSocket;
        if (handedOff) this.handoffNoticeSocket = null;
        if (this.hubConnection === hubSocket) this.hubConnection = null;
        // A socket left behind once this process became hub, or once it opened
        // a newer connection, says nothing about the current topology.
        if (this.mode === 'hub' || this.hubConnection !== null) return;
        this.hubConnected = false;
        this.activeHubInstanceId = null;
        this.relayExtensionConnected = false;
        this.relayCount = 0;
        this.connected = false;
        // The roster described a hub that is gone. Whoever is hub next, this
        // process included, starts from none.
        this.relayBrowsers = null;
        this.relayRefusedBrowsers = [];
        this.relayHubVersion = null;
        this.relayHubPhoneListeners.clear();
        this.lastDisconnectReason = 'hub_disconnected';
        console.error(`[FSB Bridge ${this.instanceId}] Relay mode: disconnected from hub`);
        // Until the next hub is found, a phone listener this process holds
        // stays and none is opened (phoneListenerRole 'wait').
        this._notePhoneListenerRole();

        // Reject all pending requests
        // A call in flight to a phone this process holds was never the
        // hub's to carry. It is set aside and goes on waiting for the phone.
        const putBackHeldPhoneCalls = this._setAsideHeldPhoneCalls();
        for (const [id, pending] of this.pendingRequests) {
          clearTimeout(pending.timeout);
          pending.reject(new Error('Lost connection to hub'));
          this.pendingRequests.delete(id);
          // A call that went out on a socket of this process's own left a
          // route. Where its caller has been failed the route goes too, or
          // isIdle() stays false.
          this.messageOrigin.delete(id);
        }
        this.progressListeners.clear();
        putBackHeldPhoneCalls();

        if (this.intentionalClose) return;
        if (handedOff) {
          // The hub said which process takes over, and that process was
          // already listening before this socket closed, so join it rather
          // than race for the port.
          this._scheduleRelayReconnect(HUB_HANDOFF_RECONNECT_MS);
        } else if (welcomed || promoteIfUnreachable) {
          // Try to promote to hub or reconnect as relay
          this._attemptPromotion();
        }
      });

      this.hubConnection.on('error', (err: Error) => {
        console.error(`[FSB Bridge ${this.instanceId}] Relay error:`, err.message);
        // onclose fires after onerror, promotion/reconnect handled there
      });
    });
  }

  /**
   * The hub naming the browser an ext:request it is about to forward came
   * from. Held only until that request arrives, which is the next frame.
   */
  private _noteRelayExtRoute(frame: Record<string, unknown>): void {
    const { requestId, browser } = frame;
    if (
      typeof requestId !== 'string' || requestId.length === 0 || requestId.length > 200
      || typeof browser !== 'string' || !BROWSER_KEY_PATTERN.test(browser)
    ) return;
    if (this.relayExtRoutes.size >= MAX_RELAY_EXT_ROUTES) {
      const oldest = this.relayExtRoutes.keys().next().value;
      if (oldest !== undefined) this.relayExtRoutes.delete(oldest);
    }
    this.relayExtRoutes.set(requestId, browser);
  }

  private _handleRelayedExtRequest(request: ExtRequest, hubSocket: WebSocket): void {
    // Taken whatever happens next, so a refused request leaves nothing behind.
    const browser = this.relayExtRoutes.get(request.id) ?? null;
    this.relayExtRoutes.delete(request.id);
    if (hubSocket.readyState !== WebSocket.OPEN) return;
    if (this.relayActiveExtRequests.has(request.id)) {
      hubSocket.send(JSON.stringify(makeExtError(
        request.id,
        'invalid_ext_request',
        'Extension request ID is already active',
        false,
      )));
      return;
    }
    if (!this.capabilities.has('agent-spawn') || !this.handleExtRequest) {
      hubSocket.send(JSON.stringify(makeExtError(
        request.id,
        'agent_provider_offline',
        'No extension request handler is available',
        true,
      )));
      return;
    }

    const route: ActiveRelayedExtRequest = {
      hubSocket,
      browser,
      abortController: new AbortController(),
    };
    this.relayActiveExtRequests.set(request.id, route);
    void this._invokeRelayedExtHandler(request, route);
  }

  private async _invokeRelayedExtHandler(
    request: ExtRequest,
    route: ActiveRelayedExtRequest,
  ): Promise<void> {
    const handler = this.handleExtRequest;
    if (!handler) return;
    const { hubSocket } = route;
    const isActive = (): boolean => this.relayActiveExtRequests.get(request.id) === route;
    const emit = (event: ExtEvent): void => {
      const parsedEvent = parseExtFrame(event);
      if (
        !isActive()
        || parsedEvent?.type !== 'ext:event'
        || parsedEvent.id !== request.id
      ) {
        console.error(`[FSB Bridge ${this.instanceId}] Dropped invalid or late relayed extension event`);
        return;
      }
      if (hubSocket.readyState === WebSocket.OPEN) hubSocket.send(JSON.stringify(parsedEvent));
    };

    let response: ExtResponse;
    try {
      const payload = await handler(request, emit, {
        signal: route.abortController.signal,
        browser: route.browser,
      });
      const parsedResponse = parseExtFrame({
        id: request.id,
        type: 'ext:response',
        payload,
      });
      if (parsedResponse?.type !== 'ext:response' || !('payload' in parsedResponse)) {
        throw new Error('invalid handler result');
      }
      response = parsedResponse;
    } catch {
      console.error(`[FSB Bridge ${this.instanceId}] Relayed extension request handler failed`);
      response = makeExtError(
        request.id,
        'invalid_ext_request',
        'Extension request handler failed',
        false,
      );
    }

    if (!isActive()) return;
    this.relayActiveExtRequests.delete(request.id);
    if (hubSocket.readyState === WebSocket.OPEN) hubSocket.send(JSON.stringify(response));
  }

  private _abortRelayedExtRequest(id: string, hubSocket: WebSocket): void {
    const route = this.relayActiveExtRequests.get(id);
    if (!route || route.hubSocket !== hubSocket) return;
    this.relayActiveExtRequests.delete(id);
    route.abortController.abort(new Error('route_lost'));
  }

  /**
   * Handle a response message routed from the hub back to this relay client.
   */
  private _handleRelayResponse(resp: MCPResponse): void {
    // A call that went to a phone this process holds is that phone's to
    // answer. A frame from the hub that names its id settles nothing.
    if (this.messageOrigin.get(resp.id)?.origin === 'local') return;

    // Progress notifications
    if (resp.type === 'mcp:progress') {
      const listener = this.progressListeners.get(resp.id);
      if (listener) listener(resp);
      return;
    }

    // Final result
    const pending = this.pendingRequests.get(resp.id);
    if (pending) {
      clearTimeout(pending.timeout);
      this.pendingRequests.delete(resp.id);
      this.progressListeners.delete(resp.id);
      pending.resolve(resp);
    }
  }

  /**
   * After losing hub connection, try to become the new hub.
   * If the port is still taken (another relay won the race), reconnect as relay.
   */
  private async _attemptPromotion(): Promise<void> {
    // The jitter below means two overlapping callers would both wake up and
    // race to bind the same port, and the loser's failure path schedules yet
    // another attempt. A takeover already binding the port counts as one.
    if (this.intentionalClose || this.promotionInFlight || this.takeoverInFlight) return;
    this.promotionInFlight = true;

    try {
      // Random jitter to avoid thundering herd. The local service skips it:
      // it should be the one that ends up holding the port.
      const jitter = this.isDaemon ? 0 : Math.floor(Math.random() * this.promotionJitterMs);
      console.error(`[FSB Bridge ${this.instanceId}] Attempting promotion in ${jitter}ms`);

      await new Promise(r => setTimeout(r, jitter));

      if (this.intentionalClose) return;

      if (await this._shouldLeavePortToDaemon()) {
        console.error(`[FSB Bridge ${this.instanceId}] Local FSB service is running; leaving port ${this.port} to it`);
        this._scheduleRelayReconnect(DAEMON_DEFERRAL_RECONNECT_MS);
        return;
      }
      if (this.intentionalClose) return;

      try {
        await this._startAsHub();
        this.hubConnected = true;
        this.activeHubInstanceId = this.instanceId;
        this.relayExtensionConnected = false;
        this.relayCount = 0;
        this.daemonDeferrals = 0;
        console.error(`[FSB Bridge ${this.instanceId}] Promoted to hub mode`);
      } catch (err: unknown) {
        if ((err as NodeJS.ErrnoException).code === 'EADDRINUSE') {
          console.error(`[FSB Bridge ${this.instanceId}] Promotion failed (port taken), reconnecting as relay`);
          this._scheduleRelayReconnect();
        } else {
          console.error(`[FSB Bridge ${this.instanceId}] Promotion failed:`, err);
          this._scheduleRelayReconnect();
        }
      }
    } finally {
      this.promotionInFlight = false;
    }
  }

  /**
   * Reconnect as a relay after a delay. Without an explicit delay the wait
   * backs off from 2s; an explicit one is used as given and leaves that
   * backoff alone.
   */
  private _scheduleRelayReconnect(delayMs?: number): void {
    if (this.intentionalClose) return;
    if (this.reconnectTimer) return;

    let delay: number;
    if (delayMs !== undefined) {
      delay = delayMs;
    } else {
      if (this.reconnectDelay === 0) {
        this.reconnectDelay = Math.min(2_000, this.maxReconnectDelayMs);
      } else {
        this.reconnectDelay = Math.min(this.reconnectDelay * 2, this.maxReconnectDelayMs);
      }
      delay = this.reconnectDelay;
    }

    console.error(`[FSB Bridge ${this.instanceId}] Relay reconnect in ${delay}ms`);
    this.reconnectTimer = setTimeout(async () => {
      this.reconnectTimer = null;
      if (this.intentionalClose) return;
      try {
        await this._startAsRelay();
      } catch {
        // Failed to connect as relay, maybe try promotion again
        this._attemptPromotion();
      }
    }, delay);
  }

  // --------------------------------------------------------------------------
  // Handing the hub port to the long-lived local service
  // --------------------------------------------------------------------------

  /** True when this bridge gives way to the local service and it reports ready. */
  private async _daemonIsReady(): Promise<boolean> {
    if (this.isDaemon || this.daemonHealthPort === null) return false;
    const health = await probeDaemonHealth(this.daemonHealthPort, this.daemonProbeTimeoutMs);
    return health?.serveReady === true;
  }

  /**
   * Whether a promotion should leave the port to the local service, which
   * binds without jitter. Bounded by DAEMON_DEFERRAL_LIMIT so that a service
   * which is up but never takes the port cannot leave the bridge without a hub.
   */
  private async _shouldLeavePortToDaemon(): Promise<boolean> {
    if (this.daemonDeferrals >= DAEMON_DEFERRAL_LIMIT) return false;
    if (!(await this._daemonIsReady())) return false;
    this.daemonDeferrals += 1;
    return true;
  }

  /**
   * Relay side: ask the hub for the port. The frame deliberately has no id. A
   * hub from before this request passes frames it does not know on to the
   * extension, which drops anything without an id, or answers with an id-less
   * error when no extension is attached, which a relay ignores. Either way an
   * old hub keeps the port and nothing else changes.
   */
  private _requestHubHandoff(hubSocket: WebSocket): void {
    if (!this.isDaemon || hubSocket.readyState !== WebSocket.OPEN) return;
    const hubInstanceId = this.activeHubInstanceId;
    if (!hubInstanceId) return;
    const state = readBridgeAuthState();
    if (!state) {
      console.error(`[FSB Bridge ${this.instanceId}] No bridge pairing secret; staying a relay of hub ${hubInstanceId}`);
      return;
    }
    const nonce = randomBytes(16).toString('base64url');
    hubSocket.send(JSON.stringify({
      type: 'relay:yield-to-daemon',
      nonce,
      proof: hubHandoffProof(state.sessionSecret, hubInstanceId, this.instanceId, nonce),
    }));
    console.error(`[FSB Bridge ${this.instanceId}] Asked hub ${hubInstanceId} to hand the port over`);
  }

  /**
   * Relay side, local service only: ask the same hub again later after a
   * refusal that may pass, such as a /health check that timed out while this
   * process was busy starting, backing off up to a few minutes. Without it a
   * long-lived stdio hub would keep the port for its whole life.
   */
  private _scheduleHubClaimRetry(hubSocket: WebSocket): void {
    if (!this.isDaemon || !this.hubClaimed || this.hubClaimRetryTimer) return;
    const delay = this.hubClaimRetryDelayMs;
    this.hubClaimRetryDelayMs = Math.min(HUB_CLAIM_RETRY_MAX_MS, delay * 2);
    const timer = setTimeout(() => {
      this.hubClaimRetryTimer = null;
      if (
        this.hubConnection === hubSocket
        && this.mode === 'relay'
        && this.hubClaimed
        && !this.retiredHubSockets.has(hubSocket)
      ) {
        this._requestHubHandoff(hubSocket);
      }
    }, delay);
    timer.unref?.();
    this.hubClaimRetryTimer = timer;
  }

  private _cancelHubClaimRetry(): void {
    if (this.hubClaimRetryTimer) clearTimeout(this.hubClaimRetryTimer);
    this.hubClaimRetryTimer = null;
  }

  /** Relay side: control frames from the hub. Unknown ones are ignored. */
  private _handleHubControlFrame(hubSocket: WebSocket, frame: Record<string, unknown>): void {
    if (this.hubConnection !== hubSocket) return;
    switch (frame.type) {
      case 'relay:yield-accepted':
        console.error(`[FSB Bridge ${this.instanceId}] Hub agreed to hand the port over once idle`);
        return;
      case 'relay:yield-refused': {
        const reason = typeof frame.reason === 'string' && /^[a-z_]{1,64}$/.test(frame.reason)
          ? frame.reason
          : 'unspecified';
        console.error(`[FSB Bridge ${this.instanceId}] Hub kept the port (${reason})`);
        if (TRANSIENT_HUB_REFUSALS.has(reason)) this._scheduleHubClaimRetry(hubSocket);
        return;
      }
      case 'relay:hub-released':
        if (this.isDaemon && this.hubClaimed) void this._takeOverHub(hubSocket);
        return;
      case 'relay:handoff':
        if (frame.successorInstanceId !== this.instanceId) this.handoffNoticeSocket = hubSocket;
        return;
      default:
        return;
    }
  }

  /**
   * Relay side, local service only: the hub has closed its listening socket
   * for this process. Bind the port, then tell the old hub, which keeps the
   * extension and the other relays until it is idle and then sends them here.
   * The old socket stays open meanwhile so that anything already sent through
   * it -- in either direction -- still completes.
   */
  private async _takeOverHub(hubSocket: WebSocket): Promise<void> {
    if (this.takeoverInFlight || this.mode !== 'relay' || this.hubConnection !== hubSocket) return;
    this.takeoverInFlight = true;
    let bound = false;
    try {
      await this._startAsHub();
      bound = true;
    } catch (err: unknown) {
      const code = (err as NodeJS.ErrnoException)?.code ?? 'unknown';
      console.error(`[FSB Bridge ${this.instanceId}] Could not take the hub port over (${code})`);
    } finally {
      this.takeoverInFlight = false;
    }

    if (!bound) {
      if (hubSocket.readyState === WebSocket.OPEN && this.hubConnection === hubSocket) {
        // _startAsHub clears this on a failed bind; the old hub is still here.
        this.hubConnected = true;
        hubSocket.send(JSON.stringify({ type: 'relay:hub-bind-failed' }));
        this._scheduleHubClaimRetry(hubSocket);
      } else if (this.hubConnection === null && this.mode === 'relay') {
        // The old hub went away while the bind was failing.
        void this._attemptPromotion();
      }
      return;
    }

    if (this.intentionalClose) {
      this._closeHubServers();
      this.mode = 'disconnected';
      return;
    }

    this.retiredHubSockets.add(hubSocket);
    this.retiredHubConnection = hubSocket;
    this.retiredRequestIds = new Set(this.pendingRequests.keys());
    // A call to a phone this process holds is not the old hub's to answer,
    // and does not fail when the old hub's socket closes.
    for (const [id, pending] of this.pendingRequests) {
      if (this._heldPhoneCall(pending)) this.retiredRequestIds.delete(id);
    }
    if (this.hubConnection === hubSocket) this.hubConnection = null;
    // No extension is attached to this hub yet; it moves here once the old
    // hub closes its socket. As a hub this process reads its own slots, which
    // are empty, so only what it heard as a relay is cleared.
    this.connected = false;
    this.relayLastExtensionHeartbeatAt = null;
    this.relayExtensionAttachment = null;
    this.relayBrowsers = null;
    this.relayHubPhoneListeners.clear();
    this.reconnectDelay = 0;
    this.daemonDeferrals = 0;
    this._cancelHubClaimRetry();
    this.hubClaimRetryDelayMs = this.hubClaimRetryMs;
    logBridgeEvent({ event: 'hub_taken_over', instanceId: this.instanceId });
    console.error(`[FSB Bridge ${this.instanceId}] Took the hub port over`);
    if (hubSocket.readyState === WebSocket.OPEN) {
      hubSocket.send(JSON.stringify({ type: 'relay:hub-bound', hubInstanceId: this.instanceId }));
    } else {
      this._forgetRetiredHubConnection();
    }
  }

  /** Relay side: a frame on the old hub's socket after this process took over. */
  private _handleRetiredHubMessage(hubSocket: WebSocket, parsed: Record<string, unknown>): void {
    if (typeof parsed.type === 'string' && parsed.type.startsWith('ext:')) {
      const frame = parseExtFrame(parsed);
      if (frame?.type === 'ext:request') {
        this._handleRelayedExtRequest(frame, hubSocket);
      } else if (frame?.type === 'ext:response' && frame.error?.code === 'bridge_topology_changed') {
        this._abortRelayedExtRequest(frame.id, hubSocket);
      }
      return;
    }
    // The old hub still forwards requests started in a browser it holds, and
    // names that browser first, as the current hub does.
    if (parsed.type === 'relay:ext-route') {
      this._noteRelayExtRoute(parsed);
      return;
    }
    if (typeof parsed.type === 'string' && parsed.type.startsWith('relay:')) return;
    const response = parsed as unknown as MCPResponse;
    if (typeof response.id !== 'string' || !this.retiredRequestIds.has(response.id)) return;
    if (response.type !== 'mcp:progress') this.retiredRequestIds.delete(response.id);
    this._handleRelayResponse(response);
  }

  /** The old hub's socket is gone; whatever was still waiting on it has failed. */
  private _forgetRetiredHubConnection(): void {
    this.retiredHubConnection = null;
    for (const id of this.retiredRequestIds) {
      const pending = this.pendingRequests.get(id);
      if (!pending) continue;
      clearTimeout(pending.timeout);
      this.pendingRequests.delete(id);
      this.progressListeners.delete(id);
      // A call to a held phone is not noted at the takeover (_takeOverHub).
      // Should a call that left a route here be failed all the same, its
      // route goes with it.
      if (this.messageOrigin.get(id)?.origin === 'local') this.messageOrigin.delete(id);
      pending.reject(new Error('Lost connection to hub'));
    }
    this.retiredRequestIds.clear();
  }

  /** Hub side: control frames from a relay. */
  private _handleRelayControlFrame(clientId: string, frame: Record<string, unknown>): void {
    const ws = this.relayClients.get(clientId);
    if (!ws) return;
    const handoff = this.hubHandoff;
    switch (frame.type) {
      case 'relay:yield-to-daemon':
        this._handleHubYieldRequest(clientId, ws, frame);
        return;
      case 'relay:hub-bound':
        if (handoff?.socket === ws && handoff.phase === 'released') {
          if (handoff.timer) clearTimeout(handoff.timer);
          handoff.timer = null;
          handoff.phase = 'draining';
          handoff.drainDeadline = Date.now() + this.hubHandoffDrainMs;
          this._advanceHubHandoff(handoff);
        }
        return;
      case 'relay:hub-bind-failed':
        if (handoff?.socket === ws && handoff.phase === 'released') {
          this._abortHubHandoff(handoff, 'bind_failed');
        }
        return;
      default:
        console.error(`[FSB Bridge ${this.instanceId}] Dropped unknown relay control frame from ${clientId}`);
    }
  }

  /**
   * Hub side: the local service asks for the port. It is handed over only
   * when this hub was set up to give way, the proof matches the bridge pairing
   * secret, and the service's own /health names the asking relay as its
   * bridge, attached to this hub.
   */
  private _handleHubYieldRequest(
    clientId: string,
    ws: WsWebSocket,
    frame: Record<string, unknown>,
  ): void {
    const refuse = (reason: string): void => {
      logBridgeEvent({ event: 'hub_yield_refused', instanceId: this.instanceId, reason });
      console.error(`[FSB Bridge ${this.instanceId}] Keeping the hub port; request from ${clientId} refused (${reason})`);
      if (ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({ type: 'relay:yield-refused', reason }));
      }
    };

    if (this.mode !== 'hub' || this.isDaemon || this.daemonHealthPort === null) {
      refuse('not_offered');
      return;
    }
    if (this.hubHandoff) {
      if (this.hubHandoff.socket !== ws) refuse('handoff_in_progress');
      return;
    }
    const keys = Object.keys(frame).sort();
    const { nonce, proof } = frame;
    if (
      keys.length !== 3
      || keys[0] !== 'nonce'
      || keys[1] !== 'proof'
      || keys[2] !== 'type'
      || typeof nonce !== 'string'
      || !HUB_HANDOFF_NONCE_PATTERN.test(nonce)
      || typeof proof !== 'string'
      || !HUB_HANDOFF_PROOF_PATTERN.test(proof)
    ) {
      refuse('invalid_request');
      return;
    }
    const state = readBridgeAuthState();
    if (!state) {
      refuse('pairing_unavailable');
      return;
    }
    const expected = Buffer.from(hubHandoffProof(state.sessionSecret, this.instanceId, clientId, nonce), 'utf8');
    const candidate = Buffer.from(proof, 'utf8');
    if (expected.length !== candidate.length || !timingSafeEqual(expected, candidate)) {
      refuse('proof_mismatch');
      return;
    }

    const handoff: HubHandoff = {
      successorId: clientId,
      socket: ws,
      phase: 'verifying',
      timer: null,
      drainDeadline: null,
    };
    this.hubHandoff = handoff;
    void this._confirmDaemonRelay(clientId).then((confirmed) => {
      if (this.hubHandoff !== handoff) return;
      if (!confirmed) {
        this.hubHandoff = null;
        refuse('daemon_unconfirmed');
        return;
      }
      handoff.phase = 'waiting';
      logBridgeEvent({ event: 'hub_yield_accepted', instanceId: this.instanceId });
      console.error(`[FSB Bridge ${this.instanceId}] Local FSB service ${clientId} asked for the hub port; handing over once idle`);
      if (ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({ type: 'relay:yield-accepted', hubInstanceId: this.instanceId }));
      }
      this._advanceHubHandoff(handoff);
    });
  }

  private async _confirmDaemonRelay(clientId: string): Promise<boolean> {
    if (this.daemonHealthPort === null) return false;
    const health = await probeDaemonHealth(this.daemonHealthPort, this.daemonProbeTimeoutMs);
    return health !== null
      && health.serveReady
      && health.bridgeInstanceId === clientId
      && health.bridgeMode === 'relay'
      && health.activeHubInstanceId === this.instanceId;
  }

  /**
   * Hub side: move the handover on once nothing is in flight. A drain also
   * ends once no browser is attached, since nothing still tracked here can
   * then complete, and at its deadline, cutting off whatever is left.
   */
  private _advanceHubHandoff(handoff: HubHandoff): void {
    if (this.hubHandoff !== handoff || this.mode !== 'hub') return;
    // A phone held through a listener of this process is not handed over and stays in slots, so it does not keep a drain going.
    if (handoff.phase === 'draining' && this._onlyListenerPhonesLeft()) {
      this._finishHubHandoff(handoff);
      return;
    }
    if (
      handoff.phase === 'draining'
      && (
        this.slots.size === 0
        || (handoff.drainDeadline !== null && Date.now() >= handoff.drainDeadline)
      )
    ) {
      this._finishHubHandoff(handoff);
      return;
    }
    if (!this.isIdle()) {
      const timer = setTimeout(() => {
        handoff.timer = null;
        this._advanceHubHandoff(handoff);
      }, this.hubHandoffPollMs);
      timer.unref?.();
      handoff.timer = timer;
      return;
    }
    if (handoff.phase === 'waiting') this._releaseHubPort(handoff);
    else if (handoff.phase === 'draining') this._finishHubHandoff(handoff);
  }

  /**
   * Hub side: free the port for the local service. Only the listening socket
   * closes. The extension and every relay stay connected and served here, so
   * nothing is cut short, and no other relay can take the port first: their
   * sockets close only after the service is already listening.
   */
  private _releaseHubPort(handoff: HubHandoff): void {
    if (handoff.socket.readyState !== WebSocket.OPEN) {
      this._clearHubHandoff();
      return;
    }
    handoff.phase = 'released';
    try {
      this.httpServer?.close();
    } catch {
      // Already closed.
    }
    handoff.socket.send(JSON.stringify({ type: 'relay:hub-released', hubInstanceId: this.instanceId }));
    const timer = setTimeout(() => {
      handoff.timer = null;
      this._abortHubHandoff(handoff, 'bind_timeout');
    }, this.hubHandoffTimeoutMs);
    timer.unref?.();
    handoff.timer = timer;
  }

  /**
   * Hub side: the service never bound the port. Listen again; if something
   * else took the port meanwhile, the listener's error handler drops every
   * socket and competes for it the usual way.
   */
  private _abortHubHandoff(handoff: HubHandoff, reason: string): void {
    if (this.hubHandoff !== handoff) return;
    this._clearHubHandoff();
    logBridgeEvent({ event: 'hub_yield_failed', instanceId: this.instanceId, reason });
    // Tells a service that is still connected that it may ask again later.
    if (handoff.socket.readyState === WebSocket.OPEN) {
      handoff.socket.send(JSON.stringify({ type: 'relay:yield-refused', reason }));
    }
    console.error(`[FSB Bridge ${this.instanceId}] Hub handover to ${handoff.successorId} failed (${reason}); keeping the port`);
    const server = this.httpServer;
    if (this.mode !== 'hub' || !server || server.listening) return;
    try {
      server.listen(this.port, this.host);
    } catch {
      this._abandonHub('hub_server_error');
      void this._attemptPromotion();
    }
  }

  /** Hub side: the service holds the port and this hub is idle; send everyone there. */
  private _finishHubHandoff(handoff: HubHandoff): void {
    this._clearHubHandoff();
    const notice = JSON.stringify({
      type: 'relay:handoff',
      hubInstanceId: this.instanceId,
      successorInstanceId: handoff.successorId,
    });
    for (const [, ws] of this.relayClients) {
      if (ws.readyState === WebSocket.OPEN) ws.send(notice);
    }
    logBridgeEvent({ event: 'hub_yielded', instanceId: this.instanceId });
    console.error(`[FSB Bridge ${this.instanceId}] Handed the hub over to ${handoff.successorId}; rejoining as a relay`);
    this._abandonHub('hub_handed_off');
    // The new hub is already listening. If it cannot be reached after all,
    // the failed connection's close handler competes for the port as usual.
    void this._startAsRelay().catch(() => undefined);
  }

  /**
   * Hub side: the relay that asked for the port disconnected. Once the port
   * was released, that most likely means the service is gone and nothing
   * listens, so this hub listens again; if the service does still hold the
   * port, the listener's error handler competes for it the usual way.
   */
  private _onHandoffSuccessorClosed(handoff: HubHandoff): void {
    if (this.hubHandoff !== handoff) return;
    if (handoff.phase === 'released' || handoff.phase === 'draining') {
      this._abortHubHandoff(handoff, 'successor_lost');
    } else {
      // Still verifying or waiting: nothing has changed yet.
      this._clearHubHandoff();
    }
  }

  private _clearHubHandoff(): void {
    const handoff = this.hubHandoff;
    if (!handoff) return;
    this.hubHandoff = null;
    if (handoff.timer) clearTimeout(handoff.timer);
    handoff.timer = null;
  }
}
