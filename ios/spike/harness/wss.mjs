// A WebSocket server for one runner, by hand on node:tls (D-39).
import tls from 'node:tls';
import { isIP, SocketAddress } from 'node:net';
import { createHash, timingSafeEqual } from 'node:crypto';

const PATH = '/spike';
const HANDSHAKE_GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';
const FSB_PORTS = [7225, 7226, 7227];
const MAX_MESSAGE = 8 * 1024 * 1024;
/** Until the token is checked, a stranger may send this much in all, and has this much time. */
const MAX_BEFORE_HELLO = 64 * 1024;
const HELLO_DEADLINE_MS = 15_000;
/** One message comes in this many fragments at most. An empty one costs memory too. */
const MAX_FRAGMENTS = 1024;
/** What may wait for a runner that does not read. */
const MAX_UNSENT = 1024 * 1024;
/** The runner pings every 25 seconds. After 90 without a byte it is gone, as for the product's server (mcp/src/bridge.ts). */
const SILENT_AFTER_MS = 90_000;
const CLOSE_DEADLINE_MS = 5_000;
/** Shorter than the five seconds that `run.mjs stop` waits for the whole harness. */
const STOP_DEADLINE_MS = 2_000;

const CONTINUATION = 0x0;
const TEXT = 0x1;
const BINARY = 0x2;
const CLOSE = 0x8;
const PING = 0x9;
const PONG = 0xa;

/** The close code a runner gets when a newer one took its place. */
const REPLACED = 4001;

const utf8 = new TextDecoder('utf-8', { fatal: true });
const digest = (text) => createHash('sha256').update(text).digest();
/** The addresses that mean every address, in the spelling of `SocketAddress`, which has no zone. */
const EVERY_ADDRESS = ['0.0.0.0', '::', '::ffff:0.0.0.0'];

/** Throws when the harness must not listen there. `prepare` asks the same. */
export function checkAddress(host, port) {
  if (typeof host !== 'string' || isIP(host) === 0) throw new Error('host must be one IP address');
  const { address } = new SocketAddress({ address: host, family: `ipv${isIP(host)}` });
  if (EVERY_ADDRESS.includes(address)) throw new Error('host must name one address, not every one');
  if (!Number.isInteger(port) || port < 0 || port > 65_535) throw new Error('port must be 0 to 65535');
  if (FSB_PORTS.includes(port)) throw new Error(`port ${port} belongs to FSB`);
}

/** Server frames are not masked. */
function frame(opcode, payload = Buffer.alloc(0)) {
  let head;
  if (payload.length < 126) {
    head = Buffer.from([0x80 | opcode, payload.length]);
  } else if (payload.length < 65_536) {
    head = Buffer.from([0x80 | opcode, 126, 0, 0]);
    head.writeUInt16BE(payload.length, 2);
  } else {
    head = Buffer.alloc(10);
    head[0] = 0x80 | opcode;
    head[1] = 127;
    head.writeBigUInt64BE(BigInt(payload.length), 2);
  }
  return Buffer.concat([head, payload]);
}

/** The answer to an upgrade request: the bytes to send, and whether the socket is a WebSocket now. */
function handshake(head) {
  const [requestLine, ...lines] = head.split('\r\n');
  const headers = new Map();
  for (const line of lines) {
    const colon = line.indexOf(':');
    if (colon > 0) headers.set(line.slice(0, colon).trim().toLowerCase(), line.slice(colon + 1).trim());
  }
  const refuse = (status) => ({ accepted: false, bytes: `HTTP/1.1 ${status}\r\nConnection: close\r\n\r\n` });
  const [method, path] = requestLine.split(' ');
  if (path !== PATH) return refuse('404 Not Found');
  const key = headers.get('sec-websocket-key') ?? '';
  const upgrade = (headers.get('upgrade') ?? '').toLowerCase();
  if (method !== 'GET' || upgrade !== 'websocket' || headers.get('sec-websocket-version') !== '13' || key === '') {
    return refuse('400 Bad Request');
  }
  const accept = createHash('sha1').update(key + HANDSHAKE_GUID).digest('base64');
  return {
    accepted: true,
    bytes: `HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`,
  };
}

/** Reads frames off one TLS socket and gives whole text messages to `onText`. */
class Connection {
  constructor(socket, onText, onEnd) {
    this.socket = socket;
    this.onText = onText;
    /** Whether the token was right. */
    this.known = false;
    this.received = 0;
    this.chunks = [];
    this.size = 0;
    /** Nothing can be read before this many bytes are here. */
    this.needed = 1;
    this.upgraded = false;
    this.closing = false;
    this.parts = null;
    this.partsSize = 0;
    socket.on('data', (chunk) => this.receive(chunk));
    socket.on('error', () => socket.destroy());
    socket.on('close', onEnd);
  }

  receive(chunk) {
    if (this.closing) return;
    this.received += chunk.length;
    if (!this.known && this.received > MAX_BEFORE_HELLO) {
      this.cut();
      return;
    }
    this.chunks.push(chunk);
    this.size += chunk.length;
    while (!this.closing && this.size >= this.needed) {
      const bytes = this.chunks.length === 1 ? this.chunks[0] : Buffer.concat(this.chunks);
      this.keep(bytes);
      if (!(this.upgraded ? this.readFrame(bytes) : this.readRequest(bytes))) return;
    }
  }

  /** What is still to be read. An empty rest is dropped, because it would hold the whole buffer it was cut from. */
  keep(bytes) {
    this.chunks = bytes.length === 0 ? [] : [bytes];
    this.size = bytes.length;
  }

  /**
   * Both readers give false when they need more bytes. They take what they read off the buffer before they act on it,
   * so that a handler that throws is not given the same message again.
   */
  readRequest(bytes) {
    const end = bytes.indexOf('\r\n\r\n');
    if (end < 0) return false;
    this.keep(bytes.subarray(end + 4));
    const { accepted, bytes: reply } = handshake(bytes.subarray(0, end).toString('latin1'));
    if (accepted) {
      this.socket.write(reply);
      this.upgraded = true;
    } else {
      this.closing = true;
      this.socket.end(reply);
    }
    return true;
  }

  readFrame(bytes) {
    const wait = (needed) => {
      this.needed = needed;
      return false;
    };
    const fail = (code, reason) => {
      this.close(code, reason);
      return false;
    };
    if (bytes.length < 2) return wait(2);
    const fin = (bytes[0] & 0x80) !== 0;
    const opcode = bytes[0] & 0x0f;
    if (bytes[0] & 0x70) return fail(1002, 'reserved bits');
    if (!(bytes[1] & 0x80)) return fail(1002, 'no mask');
    let length = bytes[1] & 0x7f;
    let start = 2;
    if (length === 126) {
      if (bytes.length < 4) return wait(4);
      length = bytes.readUInt16BE(2);
      start = 4;
    } else if (length === 127) {
      if (bytes.length < 10) return wait(10);
      length = Number(bytes.readBigUInt64BE(2));
      start = 10;
    }
    const isControl = opcode >= CLOSE;
    if (isControl && (!fin || length > 125)) return fail(1002, 'control frame');
    const limit = this.known ? MAX_MESSAGE : MAX_BEFORE_HELLO;
    if (!isControl && this.partsSize + length > limit) return fail(1009, 'too big');
    const end = start + 4 + length;
    if (bytes.length < end) return wait(end);
    this.needed = 1;
    const mask = bytes.subarray(start, start + 4);
    const payload = Buffer.from(bytes.subarray(start + 4, end));
    for (let i = 0; i < payload.length; i += 1) payload[i] ^= mask[i & 3];
    this.keep(bytes.subarray(end));
    this.take(opcode, fin, payload);
    return true;
  }

  take(opcode, fin, payload) {
    if (opcode === PING) {
      if (this.socket.writableLength > MAX_UNSENT) this.cut();
      else this.socket.write(frame(PONG, payload));
    } else if (opcode === CLOSE) {
      this.close(payload.length >= 2 ? payload.readUInt16BE(0) : 1000);
    } else if (opcode === BINARY) {
      this.close(1003, 'text only');
    } else if (opcode === TEXT || opcode === CONTINUATION) {
      // A new message inside another one, or a continuation of nothing.
      if ((opcode === TEXT) !== (this.parts === null)) {
        this.close(1002, 'continuation');
        return;
      }
      this.parts ??= [];
      if (this.parts.length === MAX_FRAGMENTS) {
        this.close(1009, 'too many fragments');
        return;
      }
      this.parts.push(payload);
      this.partsSize += payload.length;
      if (!fin) return;
      const whole = Buffer.concat(this.parts);
      this.parts = null;
      this.partsSize = 0;
      this.message(whole);
    } else if (opcode !== PONG) {
      this.close(1002, 'opcode');
    }
  }

  message(bytes) {
    let message;
    try {
      message = JSON.parse(utf8.decode(bytes));
    } catch {
      message = null;
    }
    if (message === null || typeof message !== 'object' || Array.isArray(message)) {
      this.close(1007, 'no JSON object');
      return;
    }
    this.onText(message);
  }

  send(message) {
    this.socket.write(frame(TEXT, Buffer.from(JSON.stringify(message), 'utf8')));
  }

  /** Ends the connection without a word. */
  cut() {
    this.closing = true;
    this.socket.destroy();
  }

  close(code, reason = '') {
    if (this.closing) return;
    this.closing = true;
    const payload = Buffer.alloc(2);
    payload.writeUInt16BE(code);
    this.socket.end(frame(CLOSE, Buffer.concat([payload, Buffer.from(reason, 'utf8')])));
    setTimeout(() => this.socket.destroy(), CLOSE_DEADLINE_MS).unref();
  }
}

/**
 * Listens on one address and serves one runner at a time.
 *
 * `onHello(hello)` gets the first frame without its token, `onMessage(message)` every later one, and
 * `onClose({ run, how })` tells once that the runner is gone: `closed` when its connection ended, which iOS sees to when a
 * process ends, and `silent` when nothing came for `silentAfterMs`. A newer runner with the right token takes the place of
 * the older one, which is reported as `replaced` before the new hello.
 *
 * A handler must catch its own errors. One that throws ends the process like any uncaught error. Where that is caught,
 * the message counts as delivered, and what came behind it is read when more bytes come.
 */
export async function startServer({ host, port, key, cert, token, onHello, onMessage, onClose, silentAfterMs = SILENT_AFTER_MS }) {
  checkAddress(host, port);
  if (typeof token !== 'string' || token.length < 32) throw new Error('token must have 32 characters or more');
  const expected = digest(token);
  /** Every TCP connection, also one that never finished its TLS handshake. */
  const sockets = new Set();
  /** The connection that gave the token, and its run. */
  let runner = null;

  const drop = (how) => {
    const { run } = runner;
    runner = null;
    onClose({ run, how });
  };

  const options = { key, cert, minVersion: 'TLSv1.2', handshakeTimeout: HELLO_DEADLINE_MS };
  const server = tls.createServer(options, (socket) => {
    let isSilent = false;
    let deadline = setTimeout(() => socket.destroy(), HELLO_DEADLINE_MS);
    const connection = new Connection(
      socket,
      (message) => {
        if (runner?.connection === connection) {
          onMessage(message);
          return;
        }
        const { token: given, ...hello } = message;
        if (hello.cmd !== 'hello' || typeof given !== 'string' || !timingSafeEqual(digest(given), expected)) {
          connection.close(1008, 'refused');
          return;
        }
        clearTimeout(deadline);
        if (runner) {
          runner.connection.close(REPLACED, 'replaced');
          drop('replaced');
        }
        connection.known = true;
        deadline = setTimeout(() => {
          isSilent = true;
          socket.destroy();
        }, silentAfterMs);
        runner = { connection, run: hello.run };
        onHello(hello);
      },
      () => {
        clearTimeout(deadline);
        if (runner?.connection === connection) drop(isSilent ? 'silent' : 'closed');
      },
    );
    socket.on('data', () => {
      if (connection.known) deadline.refresh();
    });
  });
  server.on('tlsClientError', (_error, socket) => socket.destroy());
  server.on('connection', (socket) => {
    sockets.add(socket);
    socket.on('close', () => sockets.delete(socket));
  });

  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, host, () => {
      server.off('error', reject);
      resolve();
    });
  });

  return {
    port: server.address().port,
    /** Sends to the runner. False when none is connected. */
    send(message) {
      if (!runner || runner.connection.closing) return false;
      runner.connection.send(message);
      return true;
    },
    closeRunner(code, reason) {
      runner?.connection.close(code, reason);
    },
    async stop() {
      const closed = new Promise((resolve) => server.close(resolve));
      if (runner) {
        const { connection } = runner;
        const gone = new Promise((resolve) => connection.socket.once('close', resolve));
        connection.close(1001, 'stopped');
        setTimeout(() => connection.socket.destroy(), STOP_DEADLINE_MS).unref();
        await gone;
      }
      for (const socket of sockets) socket.destroy();
      await closed;
    },
  };
}
