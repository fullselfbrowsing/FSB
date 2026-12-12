import { createSocket } from 'node:dgram';
import { networkInterfaces } from 'node:os';

/**
 * The Wi-Fi listener's port. The loopback hub keeps 7225 and the HTTP MCP
 * server and the native host keep 7226, so a browser FSB install on the same
 * computer is not disturbed.
 */
export const LAN_PORT = 7227;

/**
 * The cable listener's port, on this computer's loopback only. A phone on the
 * cable is tunnelled here and not to the hub: the hub takes any socket on its
 * loopback that says relay:hello as a relay, with no secret asked, and a
 * tunnel to it would put that on the phone's loopback, where every app on the
 * phone can dial it. This listener takes a phone and nothing else.
 */
export const CABLE_PORT = 7228;

/**
 * The port the phone app dials on its own loopback when it pairs or signs in
 * over the cable. The app accepts no other loopback dial, so it stays 7225,
 * the number the hub also has on this computer. The two are joined only by
 * the tunnel below.
 */
export const PHONE_LOOPBACK_PORT = 7225;

/** What a cable pairing code tells the phone to dial. */
export const CABLE_DIAL = `ws://127.0.0.1:${PHONE_LOOPBACK_PORT}`;

/**
 * The adb arguments that set the tunnel up: the phone's loopback port to the
 * cable listener. Fixed strings. Nothing this build runs points a tunnel at
 * the hub port.
 */
export const CABLE_REVERSE: readonly string[] = Object.freeze([
  'reverse',
  `tcp:${PHONE_LOOPBACK_PORT}`,
  `tcp:${CABLE_PORT}`,
]);

function octets(address: string): number[] | null {
  if (typeof address !== 'string') return null;
  const parts = address.split('.');
  if (parts.length !== 4) return null;
  const values: number[] = [];
  for (const part of parts) {
    if (!/^(0|[1-9][0-9]{0,2})$/.test(part)) return null;
    const value = Number(part);
    if (value > 255) return null;
    values.push(value);
  }
  return values;
}

/**
 * True for the address ranges a home or office network hands out:
 * 10/8, 172.16/12, 192.168/16, and link-local 169.254/16.
 * Hostnames, loopback, and public addresses are false.
 */
export function isPrivateIpv4(address: string): boolean {
  const parts = octets(address);
  if (!parts) return false;
  const [first, second] = parts;
  if (first === 10) return true;
  if (first === 172 && second >= 16 && second <= 31) return true;
  if (first === 192 && second === 168) return true;
  if (first === 169 && second === 254) return true;
  return false;
}

export function isLoopbackAddress(address: string): boolean {
  if (address === '::1') return true;
  const parts = octets(address);
  return parts !== null && parts[0] === 127;
}

/** Strips the IPv4-mapped IPv6 prefix a dual-stack socket reports. */
export function normalizePeerAddress(address: string | undefined): string {
  if (typeof address !== 'string') return '';
  return address.startsWith('::ffff:') ? address.slice('::ffff:'.length) : address;
}

/** The Wi-Fi listener serves the local network only. */
export function isLocalPeer(address: string | undefined): boolean {
  const peer = normalizePeerAddress(address);
  return isLoopbackAddress(peer) || isPrivateIpv4(peer);
}

// Tunnels, VM bridges, and container networks carry private addresses a phone
// on the Wi-Fi cannot reach.
const VIRTUAL_INTERFACE = /^(utun|tun|tap|wg|wireguard|ppp|ipsec|tailscale|zt|zerotier|docker|veth|br-|virbr|vmnet|vmware|vboxnet|virtualbox|hyper-v|bridge|awdl|llw|anpi)/i;

export interface LanAddressSources {
  /** The source address the system would use for the default route, or null. */
  defaultRoute?: () => Promise<string | null>;
  /** Interface name and IPv4 address pairs, in system order. */
  interfaces?: () => Array<{ name: string; address: string }>;
}

function systemInterfaces(): Array<{ name: string; address: string }> {
  const found: Array<{ name: string; address: string }> = [];
  for (const [name, entries] of Object.entries(networkInterfaces())) {
    for (const entry of entries ?? []) {
      const family = entry.family as string | number;
      if (entry.internal || (family !== 'IPv4' && family !== 4)) continue;
      found.push({ name, address: entry.address });
    }
  }
  return found;
}

/**
 * Asks the routing table which local address reaches the wider network.
 * Connecting a UDP socket picks a route and sends nothing.
 */
function systemDefaultRoute(): Promise<string | null> {
  return new Promise((resolve) => {
    const socket = createSocket('udp4');
    let settled = false;
    const finish = (address: string | null): void => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try {
        socket.close();
      } catch {
        // Already closed.
      }
      resolve(address);
    };
    const timer = setTimeout(() => finish(null), 500);
    socket.once('error', () => finish(null));
    try {
      // 192.0.2.1 is reserved for documentation. No datagram is sent.
      socket.connect(53, '192.0.2.1', () => {
        try {
          finish(socket.address().address);
        } catch {
          finish(null);
        }
      });
    } catch {
      finish(null);
    }
  });
}

/** Private IPv4 addresses on physical-looking interfaces, default route first. */
export async function listLanAddresses(sources: LanAddressSources = {}): Promise<string[]> {
  const interfaces = (sources.interfaces ?? systemInterfaces)()
    .filter((entry) => isPrivateIpv4(entry.address));
  const physical = interfaces.filter((entry) => !VIRTUAL_INTERFACE.test(entry.name));
  const ordered: string[] = [];
  let route: string | null = null;
  try {
    route = await (sources.defaultRoute ?? systemDefaultRoute)();
  } catch {
    route = null;
  }
  if (route && isPrivateIpv4(route)) {
    const owner = interfaces.find((entry) => entry.address === route);
    // An address no interface reports is still the routing table's answer.
    if (!owner || !VIRTUAL_INTERFACE.test(owner.name)) ordered.push(route);
  }
  // A self-assigned 169.254 address means no router answered. Try it last.
  const routable = physical.filter((entry) => !entry.address.startsWith('169.254.'));
  const selfAssigned = physical.filter((entry) => entry.address.startsWith('169.254.'));
  for (const entry of [...routable, ...selfAssigned]) {
    if (!ordered.includes(entry.address)) ordered.push(entry.address);
  }
  return ordered;
}

/** The address a phone on the same network should dial, or null when there is none. */
export async function pickLanAddress(sources: LanAddressSources = {}): Promise<string | null> {
  return (await listLanAddresses(sources))[0] ?? null;
}

export type LanAddressResult =
  | { ok: true; address: string }
  | { ok: false; reason: 'host-not-private' | 'no-address' };

/**
 * The address to put in a Wi-Fi pairing code. A caller-supplied host must be
 * a private IPv4 address, so a code can never send a phone to a public one.
 */
export async function resolveLanAddress(
  host: string | boolean | undefined,
  sources: LanAddressSources = {},
): Promise<LanAddressResult> {
  if (host !== undefined && host !== false) {
    if (typeof host !== 'string' || !isPrivateIpv4(host)) return { ok: false, reason: 'host-not-private' };
    return { ok: true, address: host };
  }
  const address = await pickLanAddress(sources);
  return address ? { ok: true, address } : { ok: false, reason: 'no-address' };
}
