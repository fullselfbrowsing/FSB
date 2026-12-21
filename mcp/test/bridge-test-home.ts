import { mkdtempSync, rmSync } from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import net from 'node:net';
import os from 'node:os';
import { join } from 'node:path';

const inherited = process.env.FSB_TEST_PAIRING_DIRECTORY;
const directory = inherited ?? mkdtempSync(join(os.tmpdir(), 'fsb-bridge-test-'));
os.homedir = () => directory;
syncBuiltinESMExports();

// The hub, HTTP, Wi-Fi and cable ports of a real FSB server on this computer.
// A test that reaches one by default would dial or take over a server that is
// not the test's, so a connect to one fails at once and a listen on one fails
// as a port in use would. Tests use ports the system picks.
const REAL_SERVER_PORTS = new Set([7225, 7226, 7227, 7228]);

function portIn(value: unknown): number | null {
  const first = Array.isArray(value) ? value[0] : value;
  const port = first !== null && typeof first === 'object'
    ? (first as { port?: unknown }).port
    : first;
  const number = typeof port === 'string' && /^\d+$/.test(port) ? Number(port) : port;
  return typeof number === 'number' && REAL_SERVER_PORTS.has(number) ? number : null;
}

const realConnect = net.Socket.prototype.connect;
net.Socket.prototype.connect = function guardedConnect(this: net.Socket, ...args: unknown[]) {
  const port = portIn(args[0]);
  if (port === null) return (realConnect as (...a: unknown[]) => net.Socket).apply(this, args);
  const error = Object.assign(new Error(`test guard: port ${port} belongs to a real FSB server`), { code: 'ECONNREFUSED' });
  process.nextTick(() => this.destroy(error));
  return this;
} as typeof net.Socket.prototype.connect;

const realListen = net.Server.prototype.listen;
net.Server.prototype.listen = function guardedListen(this: net.Server, ...args: unknown[]) {
  const port = portIn(args[0]);
  if (port === null) return (realListen as (...a: unknown[]) => net.Server).apply(this, args);
  const error = Object.assign(new Error(`test guard: port ${port} belongs to a real FSB server`), { code: 'EADDRINUSE' });
  process.nextTick(() => this.emit('error', error));
  return this;
} as typeof net.Server.prototype.listen;

if (!inherited) {
  process.env.FSB_TEST_PAIRING_DIRECTORY = directory;
  process.once('exit', () => rmSync(directory, { recursive: true, force: true }));
}
