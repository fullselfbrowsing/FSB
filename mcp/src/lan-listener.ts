import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { createServer as createTlsServer } from 'node:https';
import type { Socket } from 'node:net';
import { WebSocketServer, WebSocket } from 'ws';
import type { WebSocketBridge } from './bridge.js';
import { compareSecret } from './phone/device-session.js';
import { isLocalPeer, isLoopbackAddress, normalizePeerAddress } from './phone/lan-address.js';
import { consumePairingToken } from './phone/pair-qr.js';
import { readPhoneAuthState, updatePhoneAuthState } from './phone/phone-auth.js';
import { notePhoneName } from './phone/phone-name.js';

interface ListenerOptions {
  hub?: WebSocketBridge;
  host?: string;
  port?: number;
  /**
   * Makes this the cable listener: the one a phone reaches through adb
   * reverse. It starts on loopback only and without TLS, takes cable codes
   * only, and the phones it hands to the hub have link usb. Without it this
   * is the Wi-Fi listener: Wi-Fi codes only, link wifi.
   */
  cable?: boolean;
  /**
   * Decides whether a peer address may connect. Defaults to private and
   * loopback addresses, and for the cable listener to loopback addresses.
   */
  allowPeer?: (address: string | undefined) => boolean;
}

export interface ListenerStartOptions {
  host: string;
  port: number;
  tls?: { key: string; cert: string };
}

/** Sockets that have connected and not yet sent a pairing or auth frame. */
const MAX_WAITING_SOCKETS = 8;
/** A pairing or auth frame is a few hundred bytes. */
const MAX_FIRST_FRAME_BYTES = 4096;
/** Far above any snapshot or JPEG a phone sends, far below the ws default of 100 MiB. */
const MAX_FRAME_BYTES = 16 * 1024 * 1024;
/** One phone holds one socket. This bounds what strangers on the network can hold open. */
const MAX_CONNECTIONS = 64;
/** A TLS handshake and an upgrade request each take well under a second on a local network. */
const HANDSHAKE_TIMEOUT_MS = 10_000;

function isLoopbackHost(host: string): boolean {
  return host === '127.0.0.1' || host === 'localhost' || host === '::1';
}

function isLoopbackPeer(address: string | undefined): boolean {
  return isLoopbackAddress(normalizePeerAddress(address));
}

/**
 * A listener of this process that takes a phone and nothing else. Its first
 * frame must be device:pair with a live code or device:auth with a stored
 * secret. Anything else is closed: relay:hello, an mcp: frame, an ext: frame,
 * text that is not a frame. So nothing that reaches this listener can become
 * a relay or an extension, which is why it, and not the hub port, is what a
 * phone is given to dial, over the Wi-Fi and through the cable's tunnel.
 */
export class LanListener {
  private hub: WebSocketBridge | null;
  private httpServer: Server | null = null;
  private wss: WebSocketServer | null = null;
  private readonly cable: boolean;
  private allowPeer: (address: string | undefined) => boolean;
  private waiting = new Set<WebSocket>();
  /** The sockets of phones that proved themselves here and were handed to the hub. */
  private attached = new Set<WebSocket>();
  /** Every open TCP connection, including ones still in the TLS handshake. */
  private connections = new Set<Socket>();

  constructor(options: ListenerOptions = {}) {
    this.hub = options.hub ?? null;
    this.cable = options.cable === true;
    this.allowPeer = options.allowPeer ?? (this.cable ? isLoopbackPeer : isLocalPeer);
  }

  /** How this listener's log lines name it. */
  private get label(): string {
    return this.cable ? 'Cable listener' : 'Wi-Fi listener';
  }

  async start(options: ListenerStartOptions): Promise<void> {
    if (!this.hub) throw new Error('listener has no hub');
    if (this.cable && (!isLoopbackHost(options.host) || options.tls)) {
      // The cable listener is what adb reverse points the phone's loopback
      // at. It is never offered to the network, and it has no certificate for
      // a cable code to pin.
      const error = new Error('CABLE_LOOPBACK_ONLY') as NodeJS.ErrnoException;
      error.code = 'CABLE_LOOPBACK_ONLY';
      throw error;
    }
    if (!isLoopbackHost(options.host) && !options.tls) {
      // Off loopback the pairing token, the device secret, and every screen
      // the phone sends would cross the network in the clear.
      const error = new Error('LAN_TLS_REQUIRED') as NodeJS.ErrnoException;
      error.code = 'LAN_TLS_REQUIRED';
      throw error;
    }
    const notFound = (_req: IncomingMessage, res: ServerResponse): void => {
      res.writeHead(404, { 'content-type': 'text/plain' });
      res.end('Not found');
    };
    const httpServer: Server = options.tls
      ? createTlsServer({
        key: options.tls.key,
        cert: options.tls.cert,
        minVersion: 'TLSv1.2',
        handshakeTimeout: HANDSHAKE_TIMEOUT_MS,
      }, notFound)
      : createServer(notFound);
    httpServer.maxConnections = MAX_CONNECTIONS;
    httpServer.headersTimeout = HANDSHAKE_TIMEOUT_MS;
    const wss = new WebSocketServer({ noServer: true, maxPayload: MAX_FRAME_BYTES });
    // Fires for the TCP socket, before any TLS handshake or HTTP parsing.
    httpServer.on('connection', (socket: Socket) => {
      if (!this.allowPeer(socket.remoteAddress)) {
        socket.destroy();
        return;
      }
      this.connections.add(socket);
      socket.once('close', () => this.connections.delete(socket));
    });
    httpServer.on('upgrade', (req, socket, head) => {
      if (!this.allowPeer(req.socket.remoteAddress)) {
        socket.destroy();
        return;
      }
      wss.handleUpgrade(req, socket, head, (ws) => {
        wss.emit('connection', ws, req);
      });
    });
    httpServer.on('tlsClientError', () => {
      // A failed handshake from a scanner or a client with the wrong pin. Nothing to log.
    });
    wss.on('connection', (ws) => {
      this._hold(ws);
    });
    await new Promise<void>((resolve, reject) => {
      httpServer.once('error', reject);
      httpServer.listen(options.port, options.host, () => {
        httpServer.off('error', reject);
        resolve();
      });
    });
    // An accept failure after this point must not take the MCP server down.
    // The first one is said once, so a listener that has stopped taking
    // phones does not look healthy. Such failures can repeat for every
    // incoming connection, so the rest are not said again. The line carries
    // the error's code and nothing a peer sent.
    let said = false;
    httpServer.on('error', (error: NodeJS.ErrnoException) => {
      if (said) return;
      said = true;
      const code = typeof error?.code === 'string' && /^[A-Z0-9_]{1,32}$/.test(error.code) ? error.code : 'unknown';
      console.error(`[FSB MCP] ${this.label} error (${code}). It may have stopped accepting phones.`);
    });
    this.httpServer = httpServer;
    this.wss = wss;
  }

  listeningPort(): number {
    const address = this.httpServer?.address();
    return address && typeof address === 'object' ? address.port : 0;
  }

  /**
   * Whether a phone is attached through this listener: one that paired or
   * signed in here, was handed to the hub, and whose socket is still open.
   * Its owner asks before it closes a listener nothing else needs. A socket
   * that has proved nothing is not counted: one that has not yet sent its
   * first frame, or one refused and still closing, which can take ws's 30
   * seconds when its peer never answers the close. Counting those would let
   * a stranger on the network keep the port open by dialling it every few
   * seconds, although no phone could use it.
   */
  holdsSockets(): boolean {
    for (const ws of this.attached) {
      if (ws.readyState === WebSocket.OPEN) return true;
    }
    return false;
  }

  async close(): Promise<void> {
    const wss = this.wss;
    const httpServer = this.httpServer;
    this.wss = null;
    this.httpServer = null;
    for (const ws of this.waiting) ws.terminate();
    this.waiting.clear();
    this.attached.clear();
    if (wss) {
      for (const client of wss.clients) client.terminate();
      await new Promise<void>((resolve) => wss.close(() => resolve()));
    }
    if (httpServer) {
      await new Promise<void>((resolve) => {
        httpServer.close(() => resolve());
        // A connection that never finished its handshake would otherwise hold
        // the port until it timed out, and a waiting server could not take over.
        for (const socket of this.connections) socket.destroy();
        this.connections.clear();
      });
    }
  }

  private _hold(ws: WebSocket): void {
    // First, before any early return. A frame that breaks the protocol (not
    // masked, a reserved opcode, too large) makes ws emit 'error' on the
    // socket, and an 'error' event nobody listens for is thrown: one such
    // frame from a stranger who has proved nothing would end the process.
    // The socket is dropped at once, and nothing the peer sent is logged. The
    // listener stays for the life of the socket, so a phone that is attached
    // and then breaks the protocol is dropped the same way.
    ws.on('error', () => {
      ws.terminate();
    });
    if (this.waiting.size >= MAX_WAITING_SOCKETS) {
      ws.close(1013, 'Try again later');
      return;
    }
    this.waiting.add(ws);
    let identified = false;
    const finish = (): boolean => {
      if (identified) return false;
      identified = true;
      clearTimeout(timer);
      this.waiting.delete(ws);
      return true;
    };
    const onMessage = (data: Buffer | string): void => {
      if (!finish()) return;
      ws.off('message', onMessage);
      const size = typeof data === 'string' ? Buffer.byteLength(data) : data.length;
      if (size > MAX_FIRST_FRAME_BYTES) {
        this._reject(ws);
        return;
      }
      this._handleFirst(ws, typeof data === 'string' ? data : data.toString());
    };
    const timer = setTimeout(() => {
      if (!finish()) return;
      ws.off('message', onMessage);
      this._reject(ws);
    }, 4_000);
    ws.on('message', onMessage);
    ws.on('close', () => {
      finish();
    });
  }

  private _handleFirst(ws: WebSocket, raw: string): void {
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
    const body = payload && typeof payload === 'object' && !Array.isArray(payload)
      ? payload as Record<string, unknown>
      : {};
    if (parsed?.type === 'device:pair' && typeof body.token === 'string') {
      if (!this.hub) {
        this._reject(ws);
        return;
      }
      // A new pairing is a new device and needs a slot of its own. Asked
      // before the code is spent, as on the hub port, so a full hub leaves
      // the code good for a later try.
      if (!this.hub.hasRoomForNewDevice()) {
        ws.close(1013, 'Too many browsers attached');
        return;
      }
      // Spending a code writes the phone pairing file, and that write throws
      // on a full disk or a directory that refuses it. This runs inside the
      // socket's message listener, where a throw would end the process. The
      // line names neither the code nor a device.
      let result: ReturnType<typeof consumePairingToken>;
      try {
        result = consumePairingToken({
          token: body.token,
          now: Date.now(),
          // A code is good for one way in. A cable code is for loopback:
          // someone who saw it on a screen must not be able to redeem it from
          // the network, whether or not this listener was started with TLS.
          // A Wi-Fi code is for the listener whose certificate it pins, and
          // is not taken through the cable's tunnel.
          transport: this.cable ? 'cable' : 'wifi',
        });
      } catch {
        console.error('[FSB MCP] Pairing could not be stored');
        ws.close(1011, 'Pairing could not be stored');
        return;
      }
      if (!result.ok) {
        this._reject(ws);
        return;
      }
      // The binding is stored by now. A socket the hub turns away, or one
      // that dies before it is told the secret, leaves a binding no phone
      // holds, so that binding is taken out again.
      if (
        !this.hub.attachAuthenticatedDevice(ws, this._identity(result.deviceId))
        || ws.readyState !== WebSocket.OPEN
      ) {
        this._forgetUnheldBinding(result.deviceId);
        return;
      }
      this._noteAttached(ws);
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
      return;
    }
    if (parsed?.type === 'device:auth' && typeof body.secret === 'string') {
      const deviceId = this._deviceIdForSecret(body.secret);
      if (!deviceId || !this.hub) {
        this._reject(ws);
        return;
      }
      if (!this.hub.attachAuthenticatedDevice(ws, this._identity(deviceId))) return;
      this._noteAttached(ws);
      notePhoneName(deviceId, body.name);
      return;
    }
    this._reject(ws);
  }

  /** Counts a phone this listener handed to the hub for as long as its socket is open (holdsSockets). */
  private _noteAttached(ws: WebSocket): void {
    this.attached.add(ws);
    ws.once('close', () => {
      this.attached.delete(ws);
    });
  }

  /** What this listener vouches for when it hands a socket to the hub: the device, and the link it came over. */
  private _identity(deviceId: string): { authenticated: true; deviceId: string; link: 'usb' | 'wifi' } {
    return { authenticated: true, deviceId, link: this.cable ? 'usb' : 'wifi' };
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
      if (!readPhoneAuthState().devices.some((entry) => entry.deviceId === deviceId)) return;
      updatePhoneAuthState((state) => ({
        ...state,
        devices: state.devices.filter((entry) => entry.deviceId !== deviceId),
      }));
    } catch {
      console.error('[FSB MCP] A pairing no phone holds could not be removed');
    }
  }

  private _deviceIdForSecret(secret: string): string | null {
    const devices = readPhoneAuthState().devices;
    for (const record of devices) {
      if (typeof record.expiresAt === 'number' && Date.now() > record.expiresAt) continue;
      if (compareSecret(record.secret, secret)) return record.deviceId;
    }
    return null;
  }

  private _reject(ws: WebSocket): void {
    if (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING) {
      ws.close(1008, 'Pairing token rejected');
    }
  }
}
