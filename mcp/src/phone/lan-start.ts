import { unwatchFile, watchFile } from 'node:fs';
import { connect } from 'node:net';
import type { WebSocketBridge } from '../bridge.js';
import { LanListener, type ListenerStartOptions } from '../lan-listener.js';
import type { PhoneListenerKind, PhoneListenerRole } from '../types.js';
import { CABLE_PORT, LAN_PORT } from './lan-address.js';
import { loadOrCreateLanIdentity, type LanIdentity } from './lan-identity.js';
import { dialServedBy } from './pair-qr.js';
import { getPhoneAuthPath, readPhonePairings } from './phone-auth.js';

export { CABLE_PORT, LAN_PORT };
export const LAN_HOST = '0.0.0.0';
/** The cable listener is on this computer's loopback and on nothing else. */
export const CABLE_HOST = '127.0.0.1';
const RETRY_MS = 5_000;
const WATCH_INTERVAL_MS = 1_000;
/** How often an open listener looks at whether anything still needs it. */
const IDLE_CHECK_MS = 5_000;

export interface PhoneLanOptions {
  port?: number;
  host?: string;
  /** Receives one line per event. Defaults to stderr, because stdout is the MCP channel. */
  log?: (line: string) => void;
  /** How long to wait before trying a port another process holds. */
  retryMs?: number;
  /** Waited for before the first attempt: a listener this one replaces is still closing and still holds the port. */
  after?: Promise<unknown>;
}

export interface PhoneLanHandle {
  /** Stops listening and stops retrying. */
  close(): Promise<void>;
  /** The bound port, or 0 while this process is not listening. */
  port(): number;
  /** Resolves once the first attempt to listen has finished, whatever its outcome. */
  settled: Promise<void>;
  /** Whether a phone that proved itself on the listener is attached through it. A socket that has proved nothing is not counted. */
  holdsSockets?(): boolean;
}

function toStderr(line: string): void {
  process.stderr.write(`${line}\n`);
}

function errorCode(error: unknown): string {
  const code = (error as NodeJS.ErrnoException | null)?.code;
  return typeof code === 'string' ? code : 'unknown';
}

/** One of the two listeners, as the code that opens it needs to know it. */
interface ListenerKind {
  /** How a log line names it at the start of a sentence. */
  name: 'Wi-Fi listener' | 'Cable listener';
  /** And inside one. */
  inSentence: 'Wi-Fi listener' | 'cable listener';
  /** A listener of this kind for the bridge, not started yet. */
  make(): LanListener;
  /** What it is started with. */
  start: ListenerStartOptions;
  log: (line: string) => void;
  retryMs: number;
  after?: Promise<unknown>;
}

/**
 * Opens a listener and keeps at it. Never throws: the MCP server keeps
 * running when a listener cannot start.
 *
 * Several MCP server processes can run at once and only one can hold a
 * port. The others wait and take over when it is released.
 */
function openListener(kind: ListenerKind): PhoneLanHandle {
  const { log, retryMs } = kind;
  const port = kind.start.port;

  let closed = false;
  let listener: LanListener | null = null;
  let timer: NodeJS.Timeout | null = null;
  let waitingLogged = false;

  const attempt = async (): Promise<void> => {
    if (closed) return;
    const candidate = kind.make();
    try {
      await candidate.start(kind.start);
    } catch (error: unknown) {
      await candidate.close().catch(() => {});
      if (closed) return;
      if (errorCode(error) !== 'EADDRINUSE') {
        log(`[FSB MCP] ${kind.name} not started on port ${port} (${errorCode(error)}).`);
        return;
      }
      if (!waitingLogged) {
        waitingLogged = true;
        log(`[FSB MCP] Port ${port} is held by another process. This server will take over the ${kind.inSentence} when it is free.`);
      }
      timer = setTimeout(() => {
        timer = null;
        void attempt();
      }, retryMs);
      timer.unref();
      return;
    }
    if (closed) {
      await candidate.close().catch(() => {});
      return;
    }
    listener = candidate;
    log(`[FSB MCP] ${kind.name} ready on port ${candidate.listeningPort()}.`);
  };

  const settled = kind.after
    ? kind.after.then(attempt, attempt)
    : attempt();

  return {
    settled,
    port: () => listener?.listeningPort() ?? 0,
    holdsSockets: () => listener?.holdsSockets() ?? false,
    close: async () => {
      closed = true;
      if (timer) {
        clearTimeout(timer);
        timer = null;
      }
      const current = listener;
      listener = null;
      if (current) await current.close();
    },
  };
}

/**
 * Opens the TLS listener a phone on the same Wi-Fi dials. Never throws: the
 * MCP server keeps running over USB when the listener cannot start.
 */
export function startPhoneLan(bridge: WebSocketBridge, options: PhoneLanOptions = {}): PhoneLanHandle {
  const log = options.log ?? toStderr;

  let identity: LanIdentity;
  try {
    identity = loadOrCreateLanIdentity();
  } catch {
    log('[FSB MCP] Wi-Fi listener not started: the identity file under ~/.fsb could not be read or created.');
    return { close: async () => {}, port: () => 0, settled: Promise.resolve(), holdsSockets: () => false };
  }

  return openListener({
    name: 'Wi-Fi listener',
    inSentence: 'Wi-Fi listener',
    make: () => new LanListener({ hub: bridge }),
    start: {
      host: options.host ?? LAN_HOST,
      port: options.port ?? LAN_PORT,
      tls: { key: identity.keyPem, cert: identity.certPem },
    },
    log,
    retryMs: options.retryMs ?? RETRY_MS,
    after: options.after,
  });
}

/**
 * Opens the listener a phone on the cable reaches through adb reverse: on
 * this computer's loopback, with no TLS and no identity file, taking a phone
 * and nothing else. Never throws.
 *
 * The tunnel ends here and not at the hub port. The hub takes any loopback
 * socket that says relay:hello as a relay, with no secret asked, and a tunnel
 * to it would put that within reach of every app on the phone.
 */
export function startPhoneCable(
  bridge: WebSocketBridge,
  options: Omit<PhoneLanOptions, 'host'> = {},
): PhoneLanHandle {
  return openListener({
    name: 'Cable listener',
    inSentence: 'cable listener',
    make: () => new LanListener({ hub: bridge, cable: true }),
    start: { host: CABLE_HOST, port: options.port ?? CABLE_PORT },
    log: options.log ?? toStderr,
    retryMs: options.retryMs ?? RETRY_MS,
    after: options.after,
  });
}

/** True when something accepts TCP connections on the port. Used to warn before a scan. */
export function probeListener(port: number = LAN_PORT, host = '127.0.0.1', timeoutMs = 500): Promise<boolean> {
  return new Promise((resolve) => {
    let settled = false;
    const socket = connect({ port, host });
    const finish = (answer: boolean): void => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      socket.destroy();
      resolve(answer);
    };
    const timer = setTimeout(() => finish(false), timeoutMs);
    socket.once('connect', () => finish(true));
    socket.once('error', () => finish(false));
  });
}

/**
 * Whether the Wi-Fi listener on this computer answers within a few seconds.
 * A running server opens it when it sees a Wi-Fi code in the phone pairing file,
 * about a second after the code is written, so one look straight after a code
 * is printed is too early to say that nothing is listening.
 */
export async function waitForListener(
  port: number = LAN_PORT,
  options: { host?: string; timeoutMs?: number; intervalMs?: number } = {},
): Promise<boolean> {
  const host = options.host ?? '127.0.0.1';
  const intervalMs = options.intervalMs ?? 250;
  const deadline = Date.now() + (options.timeoutMs ?? 3_000);
  for (;;) {
    if (await probeListener(port, host)) return true;
    if (Date.now() + intervalMs > deadline) return false;
    await new Promise((resolve) => setTimeout(resolve, intervalMs));
  }
}

/**
 * The line a server writes to stderr when it is started with --phone, or null
 * when it was not. The flag locked a server to the phone before a phone was
 * one of the browsers. Client configs written then still pass it, so it is
 * accepted, and it changes nothing.
 */
export function phoneFlagNotice(flags: Readonly<Record<string, unknown>>): string | null {
  return Object.hasOwn(flags, 'phone')
    ? '[FSB MCP] --phone is no longer needed on the server and is ignored. A paired phone appears in list_browsers.\n'
    : null;
}

export interface PhoneLanStartOptions {
  /** The server was started with --no-lan: the listener never opens, and nothing is watched. */
  noLan?: boolean;
  /** Receives one line per listener event. Defaults to stderr. */
  log?: (line: string) => void;
  port?: number;
  host?: string;
  now?: () => number;
  /** How often the phone pairing file is looked at while the listener is closed. */
  watchIntervalMs?: number;
  /** How often an open listener looks at whether anything still needs it. */
  idleCheckMs?: number;
  /** How long to wait before trying a port another process holds. */
  retryMs?: number;
}

/** The cable listener has no host to choose and no flag that turns it off. */
export type PhoneCableStartOptions = Omit<PhoneLanStartOptions, 'noLan' | 'host'>;

/** A listener held open for one caller, as pair_phone holds it while it issues a code. */
export interface PhoneLanClaim {
  handle: PhoneLanHandle;
  /**
   * Gives the listener back. If nothing needs it by then (no stored pairing
   * that has not run out, no live code for it, no socket on it, no other
   * claim), it is closed at once and the watch starts again.
   */
  release(): Promise<void>;
}

export interface PhoneLanController {
  /** Starts the listener if it is not started and returns its handle. Null when the listener is turned off. */
  ensure(): PhoneLanHandle | null;
  /**
   * Starts the listener as ensure() does and keeps it open for the caller
   * until the claim is released. Null when the listener is turned off.
   */
  claim(): PhoneLanClaim | null;
  /** The listener's handle, or null while it has not been started. */
  handle(): PhoneLanHandle | null;
  /** Stops the listener and the watch. Nothing starts it again. */
  close(): Promise<void>;
  /**
   * Why this controller never opens a listener, when it never does: the
   * server was started with --no-lan, or the server set no controller up for
   * its bridge. Absent on a controller that can open one.
   */
  readonly off?: 'no-lan' | 'not-started';
}

/** A controller a server made, which can also be asked to close a listener nothing needs. */
export interface PhoneListenerController extends PhoneLanController {
  /**
   * Closes the listener now when nothing needs it and starts the watch again.
   * The same look runs on its own every few seconds while the listener is
   * open. True when it closed the listener.
   */
  closeIfUnneeded(): Promise<boolean>;
}

const controllers = new WeakMap<WebSocketBridge, PhoneLanController>();
const cableControllers = new WeakMap<WebSocketBridge, PhoneLanController>();

/**
 * Whether this machine has a phone that could dial a listener: a pairing
 * that has not run out, or a pairing code for that listener that is still
 * good. A Wi-Fi code is of no use to the cable listener, and a cable code of
 * none to the Wi-Fi listener.
 */
function phoneCouldDial(now: number, transport: 'wifi' | 'cable'): boolean {
  const { devices, pairingCodes } = readPhonePairings();
  return devices.some((device) => device.expiresAt === null || device.expiresAt > now)
    || pairingCodes.some((code) => code.exp > now && dialServedBy(code.dial, transport));
}

/** What tells the two controllers apart. Everything else they do is the same. */
interface ControllerKind {
  /** Set when this controller never opens: nothing is opened and nothing is watched. */
  off?: 'no-lan';
  /** Whether a phone could dial this listener now. */
  wanted(): boolean;
  /** Opens the listener, after `after` when a listener it replaces is still closing. */
  open(after?: Promise<unknown>): PhoneLanHandle;
  /** What this process does with the listener now (WebSocketBridge.phoneListenerRole). */
  role(): PhoneListenerRole;
  /** Calls `onChange` when role() may have changed. Returns the step that stops it. */
  watchRole(onChange: () => void): () => void;
  /** Hands the phones on this listener to the hub (WebSocketBridge.releaseListenerPhones). */
  release(): Promise<boolean>;
  /** Tells the bridge whether this process serves the listener when it is the hub. */
  offer(offered: boolean): void;
  watchIntervalMs?: number;
  idleCheckMs?: number;
}

/**
 * Opens a listener when this machine has a phone that could dial it, and not
 * otherwise, and closes it again when that has ended.
 *
 * Only one process holds it: the hub, which tells its relays it serves it
 * (role()). A relay of such a hub opens nothing on its own. If it holds the
 * listener, because it opened it before it heard from the hub or because a
 * pair_phone call claimed it, it hands its phones to the hub and closes it
 * once no claim holds it. A relay of a hub that serves no listener, an older
 * hub among them, opens it as before. A relay that lost its hub keeps what it
 * has and opens nothing until the next hub is found.
 *
 * At startup that is a stored pairing that has not run out, or a code for
 * this listener that is still good. Without one nothing is opened and the
 * phone pairing file is watched: a code written later, by this process or by
 * `pair --phone` in another, opens the listener then.
 *
 * While the listener is open it looks every few seconds at whether anything
 * still needs it: a stored pairing that has not run out, a live code for it,
 * a socket on it (a phone attached through it), or a caller that claimed it
 * and has not given it back. When nothing does (an unscanned code ran out, a
 * pairing ran out or was removed) it closes, and the watch starts again.
 *
 * The watch is a stat poll that does not keep the process alive, sees a file
 * that does not exist yet, and follows the file through being replaced by
 * rename, which is how it is written. It ends when the listener starts.
 */
function listenerController(kind: ControllerKind): PhoneListenerController {
  const off = kind.off !== undefined;
  const interval = kind.watchIntervalMs ?? WATCH_INTERVAL_MS;
  const idleInterval = kind.idleCheckMs ?? IDLE_CHECK_MS;
  const authPath = getPhoneAuthPath();

  let handle: PhoneLanHandle | null = null;
  let closed = false;
  let watching = false;
  let recheck: NodeJS.Timeout | null = null;
  let idleCheck: NodeJS.Timeout | null = null;
  let claims = 0;
  // A listener closed because nothing needed it, until its port is free. A
  // listener opened meanwhile waits for it rather than finding the port held.
  let closing: Promise<void> | null = null;

  const stopWatching = (): void => {
    if (recheck) {
      clearTimeout(recheck);
      recheck = null;
    }
    if (!watching) return;
    watching = false;
    unwatchFile(authPath, lookAgain);
  };

  const stopIdleChecks = (): void => {
    if (!idleCheck) return;
    clearInterval(idleCheck);
    idleCheck = null;
  };

  // The handover of this listener's phones to the hub, while it runs.
  let releasing: Promise<void> | null = null;
  let stopRoleWatch: (() => void) | null = null;

  /** What the bridge says this process does with the listener. A look that fails serves, as before. */
  const role = (): PhoneListenerRole => {
    try {
      return kind.role();
    } catch {
      return 'serve';
    }
  };

  /**
   * Whether anything needs the open listener now. A look at the file that
   * fails keeps it. A listener whose hub serves it is needed only by a claim,
   * a phone still on it, or a handover that is running.
   */
  const needed = (current: PhoneLanHandle): boolean => {
    if (claims > 0) return true;
    if (releasing) return true;
    if (current.holdsSockets?.() === true) return true;
    if (role() === 'leave') return false;
    try {
      return kind.wanted();
    } catch {
      return true;
    }
  };

  /**
   * Brings the listener in line with the role. A closed listener opens when
   * the role is to serve and a phone could dial it, as the watch would open
   * it. An open listener whose hub serves it hands its phones to the hub,
   * when no claim holds it, and then closes. Every other case is the idle
   * look.
   */
  const reconcile = async (): Promise<void> => {
    if (off || closed) return;
    const now = role();
    if (!handle) {
      if (now === 'serve') lookAgain();
      return;
    }
    if (now === 'leave' && claims === 0 && !releasing && handle.holdsSockets?.() === true) {
      const step = kind.release().then(() => undefined, () => undefined);
      releasing = step;
      try {
        await step;
      } finally {
        if (releasing === step) releasing = null;
      }
    }
    await controller.closeIfUnneeded();
  };

  const controller: PhoneListenerController = {
    ...(kind.off ? { off: kind.off } : {}),
    ensure() {
      if (off || closed) return null;
      if (!handle) {
        stopWatching();
        handle = kind.open(closing ?? undefined);
        idleCheck = setInterval(() => {
          void reconcile().catch(() => {});
        }, idleInterval);
        idleCheck.unref();
      }
      return handle;
    },
    claim() {
      const opened = controller.ensure();
      if (!opened) return null;
      claims += 1;
      let released = false;
      return {
        handle: opened,
        release: async () => {
          if (released) return;
          released = true;
          claims -= 1;
          await reconcile();
        },
      };
    },
    handle: () => handle,
    async closeIfUnneeded() {
      const current = handle;
      if (off || closed || !current || needed(current)) return false;
      handle = null;
      stopIdleChecks();
      const done = current.close();
      closing = done;
      startWatching();
      try {
        await done;
      } finally {
        if (closing === done) closing = null;
      }
      return true;
    },
    async close() {
      closed = true;
      stopRoleWatch?.();
      stopRoleWatch = null;
      kind.offer(false);
      stopWatching();
      stopIdleChecks();
      const current = handle;
      handle = null;
      if (current) await current.close();
      if (closing) await closing.catch(() => {});
    },
  };

  function lookAgain(): void {
    if (!closed && !handle && role() === 'serve' && kind.wanted()) controller.ensure();
  }

  function startWatching(): void {
    if (closed || watching) return;
    watchFile(authPath, { persistent: false, interval }, lookAgain);
    watching = true;
    // The watch reports changes from its own first look at the file, which
    // comes a moment after this call. One more look after an interval covers a
    // code written in between.
    recheck = setTimeout(() => {
      recheck = null;
      lookAgain();
    }, interval);
    recheck.unref();
  }

  if (off) return controller;

  kind.offer(true);
  stopRoleWatch = kind.watchRole(() => {
    // Not inside the bridge's own call: it is changing its mode or its hub.
    setImmediate(() => {
      void reconcile().catch(() => {});
    });
  });

  if (role() === 'serve' && kind.wanted()) {
    controller.ensure();
    return controller;
  }
  startWatching();
  return controller;
}

/** What a controller asks its bridge about the listener it opens: whose it is, and handing it over. */
function bridgeRole(
  bridge: WebSocketBridge,
  listener: PhoneListenerKind,
): Pick<ControllerKind, 'role' | 'watchRole' | 'release' | 'offer'> {
  return {
    role: () => bridge.phoneListenerRole(listener),
    watchRole: (onChange) => bridge.onPhoneListenerRole(onChange),
    release: () => bridge.releaseListenerPhones(listener),
    offer: (offered) => bridge.offerPhoneListener(listener, offered),
  };
}

/**
 * Opens the Wi-Fi listener when this machine has a phone, and not otherwise:
 * a stored pairing that has not run out, or a Wi-Fi code that is still good.
 * Without one nothing is opened, no identity file is made, and the phone
 * pairing file is watched for a Wi-Fi code. With --no-lan nothing is opened
 * and this controller watches nothing.
 */
export function startPhoneLanWhenNeeded(
  bridge: WebSocketBridge,
  options: PhoneLanStartOptions = {},
): PhoneListenerController {
  const now = options.now ?? Date.now;
  const controller = listenerController({
    ...(options.noLan === true ? { off: 'no-lan' as const } : {}),
    wanted: () => phoneCouldDial(now(), 'wifi'),
    ...bridgeRole(bridge, 'wifi'),
    open: (after) => startPhoneLan(bridge, {
      port: options.port,
      host: options.host,
      log: options.log,
      retryMs: options.retryMs,
      after,
    }),
    watchIntervalMs: options.watchIntervalMs,
    idleCheckMs: options.idleCheckMs,
  });
  controllers.set(bridge, controller);
  return controller;
}

/**
 * Opens the cable listener when this machine has a phone that could come
 * over the cable, and not otherwise: a stored pairing that has not run out,
 * or a cable code that is still good. Without one nothing is opened and the
 * phone pairing file is watched for a cable code.
 *
 * It needs no identity file, and --no-lan does not turn it off: that flag is
 * about listening on the network, and this listener is on loopback.
 */
export function startPhoneCableWhenNeeded(
  bridge: WebSocketBridge,
  options: PhoneCableStartOptions = {},
): PhoneListenerController {
  const now = options.now ?? Date.now;
  const controller = listenerController({
    wanted: () => phoneCouldDial(now(), 'cable'),
    ...bridgeRole(bridge, 'cable'),
    open: (after) => startPhoneCable(bridge, {
      port: options.port,
      log: options.log,
      retryMs: options.retryMs,
      after,
    }),
    watchIntervalMs: options.watchIntervalMs,
    idleCheckMs: options.idleCheckMs,
  });
  cableControllers.set(bridge, controller);
  return controller;
}

/**
 * What a bridge gets when its server set no controller up for it. It opens
 * nothing, watches nothing, and makes no identity file.
 */
const NOT_STARTED: PhoneLanController = Object.freeze({
  off: 'not-started' as const,
  ensure: () => null,
  claim: () => null,
  handle: () => null,
  close: async () => {},
});

/**
 * The Wi-Fi listener's controller of a bridge. Every server mode makes it at
 * startup, from its own --no-lan flag (startPhoneListeners).
 *
 * This fails closed. A bridge nobody made a controller for gets one that
 * never opens a port, and not one made here with default options: whoever
 * starts a server decides whether it may listen on the network, and a tool
 * call that asks for the listener is not that decision.
 */
export function phoneLanFor(bridge: WebSocketBridge): PhoneLanController {
  return controllers.get(bridge) ?? NOT_STARTED;
}

/**
 * The cable listener's controller of a bridge. Every server mode makes it at
 * startup (startPhoneListeners). A bridge nobody made one for gets one that
 * never opens a port, as with the Wi-Fi listener: a listener is opened by
 * the server that was started, and by nothing that only holds its bridge.
 */
export function phoneCableFor(bridge: WebSocketBridge): PhoneLanController {
  return cableControllers.get(bridge) ?? NOT_STARTED;
}

export interface PhoneListeners {
  /** The Wi-Fi listener's controller: the one phoneLanFor returns for this bridge. */
  lan: PhoneListenerController;
  /** The cable listener's controller: the one phoneCableFor returns for this bridge. */
  cable: PhoneListenerController;
  /** Stops what was started. Nothing starts it again. */
  close(): Promise<void>;
}

/**
 * What a server sets up for a phone when it starts, in every mode: stdio,
 * serve and http call this and nothing else, each with the flags of its own
 * command line.
 *
 * With --no-lan the Wi-Fi listener never opens, at startup or from pair_phone
 * later, because the controller made here is the one the tool finds. The
 * cable listener is set up whatever the flag says.
 *
 * On a computer with no phone pairing and no pairing code neither opens, and
 * no port is asked about: each controller only watches the phone pairing
 * file.
 */
export function startPhoneListeners(
  bridge: WebSocketBridge,
  flags: { noLan?: boolean },
  options: { lan?: Omit<PhoneLanStartOptions, 'noLan'>; cable?: PhoneCableStartOptions } = {},
): PhoneListeners {
  const lan = startPhoneLanWhenNeeded(bridge, { ...options.lan, noLan: flags.noLan === true });
  const cable = startPhoneCableWhenNeeded(bridge, options.cable);
  return {
    lan,
    cable,
    close: async () => {
      await Promise.allSettled([lan.close(), cable.close()]);
    },
  };
}
