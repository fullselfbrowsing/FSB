import { unwatchFile, watchFile } from 'node:fs';
import { connect } from 'node:net';
import type { WebSocketBridge } from '../bridge.js';
import { LanListener } from '../lan-listener.js';
import { LAN_PORT } from './lan-address.js';
import { loadOrCreateLanIdentity, type LanIdentity } from './lan-identity.js';
import { getPhoneAuthPath, readPhonePairings } from './phone-auth.js';

export { LAN_PORT };
export const LAN_HOST = '0.0.0.0';
const RETRY_MS = 5_000;
const WATCH_INTERVAL_MS = 1_000;
const WIFI_DIAL_PREFIX = 'wss://';

export interface PhoneLanOptions {
  port?: number;
  host?: string;
  /** Receives one line per event. Defaults to stderr, because stdout is the MCP channel. */
  log?: (line: string) => void;
  /** How long to wait before trying a port another process holds. */
  retryMs?: number;
}

export interface PhoneLanHandle {
  /** Stops listening and stops retrying. */
  close(): Promise<void>;
  /** The bound port, or 0 while this process is not listening. */
  port(): number;
  /** Resolves once the first attempt to listen has finished, whatever its outcome. */
  settled: Promise<void>;
}

function toStderr(line: string): void {
  process.stderr.write(`${line}\n`);
}

function errorCode(error: unknown): string {
  const code = (error as NodeJS.ErrnoException | null)?.code;
  return typeof code === 'string' ? code : 'unknown';
}

/**
 * Opens the TLS listener a phone on the same Wi-Fi dials. Never throws: the
 * MCP server keeps running over USB when the listener cannot start.
 *
 * Several MCP server processes can run at once and only one can hold the
 * port. The others wait and take over when it is released.
 */
export function startPhoneLan(bridge: WebSocketBridge, options: PhoneLanOptions = {}): PhoneLanHandle {
  const port = options.port ?? LAN_PORT;
  const host = options.host ?? LAN_HOST;
  const log = options.log ?? toStderr;
  const retryMs = options.retryMs ?? RETRY_MS;

  let closed = false;
  let listener: LanListener | null = null;
  let timer: NodeJS.Timeout | null = null;
  let waitingLogged = false;

  let identity: LanIdentity;
  try {
    identity = loadOrCreateLanIdentity();
  } catch {
    log('[FSB MCP] Wi-Fi listener not started: the identity file under ~/.fsb could not be read or created.');
    return { close: async () => {}, port: () => 0, settled: Promise.resolve() };
  }

  const attempt = async (): Promise<void> => {
    if (closed) return;
    const candidate = new LanListener({ hub: bridge });
    try {
      await candidate.start({ host, port, tls: { key: identity.keyPem, cert: identity.certPem } });
    } catch (error: unknown) {
      await candidate.close().catch(() => {});
      if (closed) return;
      if (errorCode(error) !== 'EADDRINUSE') {
        log(`[FSB MCP] Wi-Fi listener not started on port ${port} (${errorCode(error)}).`);
        return;
      }
      if (!waitingLogged) {
        waitingLogged = true;
        log(`[FSB MCP] Port ${port} is held by another process. This server will take over the Wi-Fi listener when it is free.`);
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
    log(`[FSB MCP] Wi-Fi listener ready on port ${candidate.listeningPort()}.`);
  };

  const settled = attempt();

  return {
    settled,
    port: () => listener?.listeningPort() ?? 0,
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
}

export interface PhoneLanController {
  /** Starts the listener if it is not started and returns its handle. Null when the listener is turned off. */
  ensure(): PhoneLanHandle | null;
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

const controllers = new WeakMap<WebSocketBridge, PhoneLanController>();

/**
 * Whether this machine has a phone that could dial the listener: a pairing
 * that has not run out, or a Wi-Fi pairing code that is still good. A cable
 * code dials the loopback hub and needs no listener.
 */
function phoneCouldDial(now: number): boolean {
  const { devices, pairingCodes } = readPhonePairings();
  return devices.some((device) => device.expiresAt === null || device.expiresAt > now)
    || pairingCodes.some((code) => code.dial.startsWith(WIFI_DIAL_PREFIX) && code.exp > now);
}

/**
 * Opens the Wi-Fi listener when this machine has a phone, and not otherwise.
 *
 * At startup that is a stored pairing that has not run out, or a Wi-Fi code
 * that is still good. Without one nothing is opened, no identity file is
 * made, and the phone pairing file is watched: a Wi-Fi code written later, by this
 * process or by `pair --phone` in another, opens the listener then. With
 * --no-lan nothing is opened and nothing is watched.
 *
 * The watch is a stat poll that does not keep the process alive, sees a file
 * that does not exist yet, and follows the file through being replaced by
 * rename, which is how it is written. It ends when the listener starts.
 */
export function startPhoneLanWhenNeeded(
  bridge: WebSocketBridge,
  options: PhoneLanStartOptions = {},
): PhoneLanController {
  const noLan = options.noLan === true;
  const now = options.now ?? Date.now;
  const interval = options.watchIntervalMs ?? WATCH_INTERVAL_MS;
  const authPath = getPhoneAuthPath();

  let handle: PhoneLanHandle | null = null;
  let closed = false;
  let watching = false;
  let recheck: NodeJS.Timeout | null = null;

  const stopWatching = (): void => {
    if (recheck) {
      clearTimeout(recheck);
      recheck = null;
    }
    if (!watching) return;
    watching = false;
    unwatchFile(authPath, lookAgain);
  };

  const controller: PhoneLanController = {
    ...(noLan ? { off: 'no-lan' as const } : {}),
    ensure() {
      if (noLan || closed) return null;
      if (!handle) {
        stopWatching();
        handle = startPhoneLan(bridge, { port: options.port, host: options.host, log: options.log });
      }
      return handle;
    },
    handle: () => handle,
    async close() {
      closed = true;
      stopWatching();
      const current = handle;
      handle = null;
      if (current) await current.close();
    },
  };

  function lookAgain(): void {
    if (!closed && !handle && phoneCouldDial(now())) controller.ensure();
  }

  controllers.set(bridge, controller);
  if (noLan) return controller;

  if (phoneCouldDial(now())) {
    controller.ensure();
    return controller;
  }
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
  return controller;
}

/**
 * What a bridge gets when its server set no Wi-Fi controller up for it. It
 * opens nothing, watches nothing, and makes no identity file.
 */
const NOT_STARTED: PhoneLanController = Object.freeze({
  off: 'not-started' as const,
  ensure: () => null,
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

export interface PhoneListeners {
  /** The Wi-Fi listener's controller: the one phoneLanFor returns for this bridge. */
  lan: PhoneLanController;
  /** Stops what was started. Nothing starts it again. */
  close(): Promise<void>;
}

/**
 * What a server sets up for a phone when it starts, in every mode: stdio,
 * serve and http call this and nothing else, each with the flags of its own
 * command line. With --no-lan the Wi-Fi listener never opens, at startup or
 * from pair_phone later, because the controller made here is the one the
 * tool finds.
 */
export function startPhoneListeners(
  bridge: WebSocketBridge,
  flags: { noLan?: boolean },
  options: { lan?: Omit<PhoneLanStartOptions, 'noLan'> } = {},
): PhoneListeners {
  const lan = startPhoneLanWhenNeeded(bridge, { ...options.lan, noLan: flags.noLan === true });
  return {
    lan,
    close: async () => {
      await lan.close();
    },
  };
}
