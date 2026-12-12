import { randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';

const pairTtlMs = 60_000;
const bindingTtlMs = 60 * 24 * 60 * 60 * 1000;
const openState = 1;

export type DeviceSocket = {
  send(data: string): void;
  close(code?: number, reason?: string): void;
  /** Ends the connection at once, with no closing handshake. A ws socket has it. */
  terminate?(): void;
  on(event: 'message', listener: (data: Buffer | string) => void): void;
  on(event: 'close', listener: () => void): void;
  on(event: 'error', listener: (error: Error) => void): void;
  readyState: number;
};

export type DeviceResult = {
  success: boolean;
  errorCode?: string;
  mayHaveExecuted?: boolean;
  payload?: Record<string, unknown>;
};

type PairToken = { expiresAt: number; displayName: string; ownerId: string };
type Binding = {
  deviceId: string;
  secret: string;
  expiresAt: number;
  displayName: string;
  ownerId: string;
  socket?: DeviceSocket;
};

type Waiter = {
  bindingId: string;
  socket: DeviceSocket;
  wrote: boolean;
  resolve: (result: DeviceResult) => void;
};

const pairTokens = new Map<string, PairToken>();
const bindings = new Map<string, Binding>();
const secretToDevice = new Map<string, string>();
const waiters = new Map<string, Waiter>();

export function mintPairingToken(ownerId: string, displayName: string, now = Date.now()): { token: string; expiresAt: number; displayName: string } {
  if (!ownerId) throw new Error('pairing owner required');
  for (const [token, record] of pairTokens) {
    if (now > record.expiresAt) pairTokens.delete(token);
  }
  const token = randomBytes(32).toString('base64url');
  const expiresAt = now + pairTtlMs;
  pairTokens.set(token, { expiresAt, displayName, ownerId });
  return { token, expiresAt, displayName };
}

export function consumePairingToken(token: string, now = Date.now()):
  | { ok: true; deviceId: string; secret: string; expiresAt: number }
  | { ok: false } {
  const record = pairTokens.get(token);
  pairTokens.delete(token);
  if (!record || now > record.expiresAt) return { ok: false };
  const deviceId = randomUUID();
  const secret = randomBytes(32).toString('base64url');
  const expiresAt = now + bindingTtlMs;
  bindings.set(deviceId, { deviceId, secret, expiresAt, displayName: record.displayName, ownerId: record.ownerId });
  secretToDevice.set(secret, deviceId);
  return { ok: true, deviceId, secret, expiresAt };
}

function textOf(data: Buffer | string): string {
  return typeof data === 'string' ? data : data.toString('utf8');
}

function parseFrame(raw: string): { id?: string; type?: string; payload: Record<string, unknown> } | null {
  try {
    const value = JSON.parse(raw) as unknown;
    if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
    const frame = value as Record<string, unknown>;
    const payload = frame.payload && typeof frame.payload === 'object' && !Array.isArray(frame.payload)
      ? frame.payload as Record<string, unknown>
      : {};
    return {
      id: typeof frame.id === 'string' ? frame.id : undefined,
      type: typeof frame.type === 'string' ? frame.type : undefined,
      payload,
    };
  } catch {
    return null;
  }
}

function secretsMatch(left: string, right: string): boolean {
  const a = Buffer.from(left);
  const b = Buffer.from(right);
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

function settleDisconnected(bindingId: string, socket: DeviceSocket): void {
  for (const [id, waiter] of waiters) {
    if (waiter.bindingId !== bindingId || waiter.socket !== socket) continue;
    waiters.delete(id);
    waiter.resolve({
      success: false,
      errorCode: 'device_disconnected',
      mayHaveExecuted: waiter.wrote,
    });
  }
}

function attach(binding: Binding, socket: DeviceSocket): void {
  const previous = binding.socket;
  binding.socket = socket;
  if (previous && previous !== socket) {
    settleDisconnected(binding.deviceId, previous);
    previous.close(1000, 'replaced');
  }
  socket.on('message', (data) => {
    if (binding.socket !== socket) return;
    const frame = parseFrame(textOf(data));
    if (!frame?.id || (frame.type !== 'mcp:result' && frame.type !== 'mcp:error')) return;
    const waiter = waiters.get(frame.id);
    if (!waiter || waiter.bindingId !== binding.deviceId || waiter.socket !== socket) return;
    waiters.delete(frame.id);
    const innerOk = frame.payload.success !== false;
    waiter.resolve({
      success: frame.type === 'mcp:result' && innerOk,
      errorCode: typeof frame.payload.errorCode === 'string' ? frame.payload.errorCode : undefined,
      payload: frame.payload,
    });
  });
  socket.on('close', () => {
    if (binding.socket === socket) binding.socket = undefined;
    settleDisconnected(binding.deviceId, socket);
  });
}

export function bindDeviceSocket(socket: DeviceSocket, upgradeOrigin?: string): void {
  // First, before anything else, and for the life of the socket, so it also
  // covers a device that has attached. A frame that breaks the protocol (not
  // masked, a reserved opcode, too large) makes ws emit 'error' on the socket,
  // and an 'error' event nobody listens for is thrown: one such frame from a
  // peer that has proved nothing would end the relay process. The socket is
  // dropped at once, its close listeners settle what was waiting on it, and
  // nothing the peer sent is logged.
  socket.on('error', () => {
    if (typeof socket.terminate === 'function') socket.terminate();
    else socket.close();
  });
  let settled = false;
  const reject = () => {
    settled = true;
    socket.close(1008, 'rejected');
  };
  socket.on('message', (data) => {
    if (settled) return;
    const frame = parseFrame(textOf(data));
    if (frame?.type === 'device:pair' && typeof frame.payload.token === 'string') {
      settled = true;
      const result = consumePairingToken(frame.payload.token);
      if (!result.ok) {
        socket.close(1008, 'rejected');
        return;
      }
      const binding = bindings.get(result.deviceId);
      if (!binding) {
        reject();
        return;
      }
      attach(binding, socket);
      socket.send(JSON.stringify({
        id: frame.id,
        type: 'device:paired',
        payload: {
          deviceId: result.deviceId,
          secret: result.secret,
          expiresAt: result.expiresAt,
        },
      }));
      return;
    }
    if (frame?.type === 'device:auth' && typeof frame.payload.secret === 'string') {
      settled = true;
      const deviceId = secretToDevice.get(frame.payload.secret);
      const binding = deviceId ? bindings.get(deviceId) : undefined;
      const claimed = typeof frame.payload.origin === 'string' ? frame.payload.origin : upgradeOrigin;
      if (!binding || binding.expiresAt <= Date.now() || claimed !== `fsb-device://${binding.deviceId}` || !secretsMatch(binding.secret, frame.payload.secret)) {
        reject();
        return;
      }
      attach(binding, socket);
      return;
    }
    reject();
  });
  socket.on('close', () => {
    settled = true;
  });
}

export function currentBindingId(ownerId: string, now = Date.now()): string | undefined {
  const owned = [...bindings.values()].filter((binding) => binding.ownerId === ownerId && binding.expiresAt > now);
  const live = owned.filter((binding) => binding.socket?.readyState === openState);
  if (live.length === 1) return live[0].deviceId;
  if (live.length === 0 && owned.length === 1) return owned[0].deviceId;
  return undefined;
}

export function listBindings(ownerId: string, now = Date.now()): Array<{ deviceId: string; displayName: string; connected: boolean; expiresAt: number }> {
  return [...bindings.values()].filter((binding) => binding.ownerId === ownerId && binding.expiresAt > now).map((binding) => ({
    deviceId: binding.deviceId,
    displayName: binding.displayName,
    connected: Boolean(binding.socket && binding.socket.readyState === openState && binding.expiresAt > now),
    expiresAt: binding.expiresAt,
  }));
}

export function revokeBinding(ownerId: string, deviceId: string): boolean {
  const binding = bindings.get(deviceId);
  if (!binding || binding.ownerId !== ownerId) return false;
  const socket = binding.socket;
  binding.socket = undefined;
  secretToDevice.delete(binding.secret);
  bindings.delete(deviceId);
  if (socket) {
    settleDisconnected(deviceId, socket);
    socket.close(1000, 'revoked');
  }
  return true;
}

export function livePairingQr(ownerId: string, dial: string, now = Date.now()): string | null {
  for (const [token, record] of pairTokens) {
    if (record.ownerId !== ownerId || now > record.expiresAt) continue;
    return JSON.stringify({
      v: 1,
      purpose: 'fsb-device-relay',
      token,
      exp: record.expiresAt,
      dial,
      name: record.displayName,
    });
  }
  return null;
}

export function notifyDevice(bindingId: string, type: string, payload: Record<string, unknown>): boolean {
  const binding = bindings.get(bindingId);
  if (!binding?.socket || binding.socket.readyState !== openState || binding.expiresAt <= Date.now()) return false;
  try {
    binding.socket.send(JSON.stringify({ id: randomUUID(), type, payload }));
    return true;
  } catch {
    return false;
  }
}

export function dispatchFrame(input: {
  bindingId: string;
  id: string;
  type: string;
  payload: Record<string, unknown>;
}): Promise<DeviceResult> {
  const binding = bindings.get(input.bindingId);
  const socket = binding?.socket;
  if (!binding || !socket || socket.readyState !== openState || binding.expiresAt <= Date.now()) {
    return Promise.resolve({ success: false, errorCode: 'device_disconnected', mayHaveExecuted: false });
  }
  return new Promise((resolve) => {
    const finish = (result: DeviceResult) => {
      clearTimeout(timer);
      waiters.delete(input.id);
      resolve(result);
    };
    const waiter: Waiter = { bindingId: input.bindingId, socket, wrote: false, resolve: finish };
    waiters.set(input.id, waiter);
    const timer = setTimeout(() => {
      if (!waiters.has(input.id)) return;
      finish({ success: false, errorCode: 'device_disconnected', mayHaveExecuted: waiter.wrote });
    }, 45_000);
    try {
      socket.send(JSON.stringify({ id: input.id, type: input.type, payload: input.payload }));
      waiter.wrote = true;
    } catch {
      finish({ success: false, errorCode: 'device_disconnected', mayHaveExecuted: false });
    }
  });
}
