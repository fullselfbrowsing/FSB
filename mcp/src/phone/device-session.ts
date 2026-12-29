import { randomBytes, timingSafeEqual } from 'node:crypto';

export const DEVICE_ORIGIN_PATTERN = /^fsb-device:\/\/[A-Za-z0-9_-]{8,64}$/;
const DEVICE_ID_PATTERN = /^[A-Za-z0-9_-]{8,64}$/;

export function parseDeviceOrigin(value: string | null | undefined): string | null {
  if (typeof value !== 'string') return null;
  if (value.startsWith('chrome-extension:')) return null;
  if (!DEVICE_ORIGIN_PATTERN.test(value)) return null;
  return value;
}

export function deviceIdFromOrigin(origin: string): string | null {
  const canonical = parseDeviceOrigin(origin);
  if (!canonical) return null;
  return canonical.slice('fsb-device://'.length);
}

export function compareSecret(expected: string, candidate: string): boolean {
  if (typeof expected !== 'string' || typeof candidate !== 'string') return false;
  const left = Buffer.from(expected, 'utf8');
  const right = Buffer.from(candidate, 'utf8');
  if (left.length !== right.length) return false;
  return timingSafeEqual(left, right);
}

export function mintDeviceId(): string {
  const id = randomBytes(16).toString('base64url');
  if (!DEVICE_ID_PATTERN.test(id)) {
    throw new Error('Device id mint failed');
  }
  return id;
}

export function mintDeviceSecret(): string {
  return randomBytes(32).toString('base64url');
}

export function stampDevice<T extends Record<string, unknown>>(
  message: T,
  deviceId: string | null,
): T {
  const stamped: Record<string, unknown> = { ...message };
  delete stamped.device;
  if (stamped.payload && typeof stamped.payload === 'object' && !Array.isArray(stamped.payload)) {
    const payload = { ...(stamped.payload as Record<string, unknown>) };
    delete payload.device;
    stamped.payload = payload;
  }
  if (deviceId !== null) stamped.device = deviceId;
  return stamped as T;
}
