// A WebSocket client for the tests, on node:tls alone. Node 20 has no global WebSocket (D-50).
import tls from 'node:tls';
import { createHash, randomBytes } from 'node:crypto';

const WAIT_MS = 15_000;
export const TEXT = 0x1;
export const CLOSE = 0x8;

const pinOfDer = (der) => createHash('sha256').update(der).digest('base64url');

/** One client frame. Client frames are masked; `mask: false` breaks that rule on purpose. */
export function clientFrame(opcode, payload = Buffer.alloc(0), { fin = true, mask = true, declared = payload.length } = {}) {
  const head = [(fin ? 0x80 : 0) | opcode];
  const maskBit = mask ? 0x80 : 0;
  let length;
  if (declared < 126) {
    head.push(maskBit | declared);
    length = Buffer.alloc(0);
  } else if (declared < 65536) {
    head.push(maskBit | 126);
    length = Buffer.alloc(2);
    length.writeUInt16BE(declared);
  } else {
    head.push(maskBit | 127);
    length = Buffer.alloc(8);
    length.writeBigUInt64BE(BigInt(declared));
  }
  if (!mask) return Buffer.concat([Buffer.from(head), length, payload]);
  const key = randomBytes(4);
  const masked = Buffer.from(payload);
  for (let i = 0; i < masked.length; i += 1) masked[i] ^= key[i % 4];
  return Buffer.concat([Buffer.from(head), length, key, masked]);
}

/** Opens the TLS connection, compares the pin and does the handshake. `waitMs` bounds the wait for each frame. */
export async function connect({ port, host = '127.0.0.1', pin, path = '/spike', headers = {}, omit = [], waitMs = WAIT_MS }) {
  const socket = tls.connect({ port, host, rejectUnauthorized: false });
  await new Promise((resolve, reject) => {
    socket.once('secureConnect', resolve);
    socket.once('error', reject);
  });
  socket.on('error', () => {});
  if (pin !== undefined && pinOfDer(socket.getPeerCertificate(true).raw) !== pin) {
    socket.destroy();
    throw new Error('the pin does not match');
  }

  const key = randomBytes(16).toString('base64');
  const sent = {
    Host: host,
    Upgrade: 'WebSocket',
    Connection: 'Upgrade',
    'Sec-WebSocket-Key': key,
    'Sec-WebSocket-Version': '13',
    ...headers,
  };
  for (const name of omit) delete sent[name];

  let buffered = Buffer.alloc(0);
  let ended = false;
  let wake = () => {};
  socket.on('data', (chunk) => {
    buffered = Buffer.concat([buffered, chunk]);
    wake();
  });
  socket.on('close', () => {
    ended = true;
    wake();
  });

  /** Runs `take` until it gives something, the socket ends or the time is up. */
  async function until(take, what) {
    const deadline = Date.now() + waitMs;
    for (;;) {
      const found = take();
      if (found !== undefined) return found;
      if (ended) return null;
      const left = deadline - Date.now();
      if (left <= 0) throw new Error(`no ${what} in ${waitMs} ms`);
      await new Promise((resolve) => {
        const timer = setTimeout(resolve, left);
        wake = () => {
          clearTimeout(timer);
          resolve();
        };
      });
    }
  }

  function takeFrame() {
    if (buffered.length < 2) return undefined;
    if (buffered[1] & 0x80) throw new Error('the server masked a frame');
    let length = buffered[1] & 0x7f;
    let start = 2;
    if (length === 126) {
      if (buffered.length < 4) return undefined;
      length = buffered.readUInt16BE(2);
      start = 4;
    } else if (length === 127) {
      if (buffered.length < 10) return undefined;
      length = Number(buffered.readBigUInt64BE(2));
      start = 10;
    }
    if (buffered.length < start + length) return undefined;
    const frame = { fin: (buffered[0] & 0x80) !== 0, opcode: buffered[0] & 0x0f, payload: buffered.subarray(start, start + length) };
    buffered = buffered.subarray(start + length);
    return frame;
  }

  const lines = Object.entries(sent).map(([name, value]) => `${name}: ${value}`);
  socket.write(`GET ${path} HTTP/1.1\r\n${lines.join('\r\n')}\r\n\r\n`);
  const head = await until(() => {
    const end = buffered.indexOf('\r\n\r\n');
    if (end < 0) return undefined;
    const text = buffered.subarray(0, end).toString('latin1');
    buffered = buffered.subarray(end + 4);
    return text;
  }, 'answer to the handshake');

  return {
    socket,
    key,
    status: head === null ? null : Number(head.split(' ')[1]),
    accept: head === null ? null : /^sec-websocket-accept:\s*(\S+)/im.exec(head)?.[1] ?? null,
    sendFrame: (opcode, payload, options) => socket.write(clientFrame(opcode, payload, options)),
    sendText: (text) => socket.write(clientFrame(TEXT, Buffer.from(text, 'utf8'))),
    sendJson: (message) => socket.write(clientFrame(TEXT, Buffer.from(JSON.stringify(message), 'utf8'))),
    /** The next frame of any kind, or null when the server ended the connection. */
    nextFrame: () => until(takeFrame, 'frame'),
    /** The next text message as an object, or null when the connection ended. */
    async nextJson() {
      const frame = await until(takeFrame, 'message');
      if (frame === null) return null;
      if (frame.opcode !== TEXT) throw new Error(`expected a text frame, got opcode ${frame.opcode}`);
      return JSON.parse(frame.payload.toString('utf8'));
    },
    /** Reads up to the close frame and gives its code and reason. */
    async nextClose() {
      for (;;) {
        const frame = await until(takeFrame, 'close frame');
        if (frame === null) return null;
        if (frame.opcode !== CLOSE) continue;
        return {
          code: frame.payload.length >= 2 ? frame.payload.readUInt16BE(0) : null,
          reason: frame.payload.subarray(2).toString('utf8'),
        };
      }
    },
    ended: () => until(() => undefined, 'end of the connection'),
    destroy: () => socket.destroy(),
  };
}
