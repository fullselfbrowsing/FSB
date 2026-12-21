import './bridge-test-home.js';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { connect as tcpConnect } from 'node:net';
import { describe, test } from 'node:test';
import { connect as tlsConnect } from 'node:tls';
import { WebSocketBridge } from '../src/bridge.js';
import { loadOrCreateLanIdentity } from '../src/phone/lan-identity.js';
import { NATIVE_HOST_SERVICE_PORT } from '../src/native-host/constants.js';
import { LAN_PORT, probeListener, startPhoneLan } from '../src/phone/lan-start.js';
import { DEFAULT_HTTP_PORT, FSB_EXTENSION_BRIDGE_PORT } from '../src/version.js';

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function until(check: () => boolean, ms = 3000): Promise<boolean> {
  const deadline = Date.now() + ms;
  while (Date.now() < deadline) {
    if (check()) return true;
    await delay(20);
  }
  return check();
}

/** The base64url SHA-256 of the certificate the port presents, or null when no TLS answer comes. */
function presentedFingerprint(port: number): Promise<string | null> {
  return new Promise((resolve) => {
    const socket = tlsConnect({ port, host: '127.0.0.1', rejectUnauthorized: false }, () => {
      const der = socket.getPeerCertificate(true).raw;
      socket.destroy();
      resolve(createHash('sha256').update(der).digest('base64url'));
    });
    socket.once('error', () => resolve(null));
  });
}

function accepts(port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const socket = tcpConnect({ port, host: '127.0.0.1' });
    socket.once('connect', () => {
      socket.destroy();
      resolve(true);
    });
    socket.once('error', () => resolve(false));
  });
}

describe('phone Wi-Fi listener startup', { concurrency: false }, () => {
  test('the Wi-Fi port is 7227 and collides with no other FSB port', () => {
    assert.equal(LAN_PORT, 7227);
    // 7225 is the loopback hub. 7226 is the HTTP MCP server and the native host.
    assert.notEqual(LAN_PORT, FSB_EXTENSION_BRIDGE_PORT);
    assert.notEqual(LAN_PORT, DEFAULT_HTTP_PORT);
    assert.notEqual(LAN_PORT, NATIVE_HOST_SERVICE_PORT);
  });

  test('listens with the identity certificate and releases the port on close', async () => {
    const bridge = new WebSocketBridge({ port: 0 });
    const lines: string[] = [];
    const lan = startPhoneLan(bridge, { port: 0, host: '127.0.0.1', log: (line) => lines.push(line) });
    await lan.settled;
    const port = lan.port();
    try {
      assert.ok(port > 0);
      assert.equal(await presentedFingerprint(port), loadOrCreateLanIdentity().fingerprint);
      assert.equal(await probeListener(port), true);
      assert.equal(lines.length, 1);
      assert.match(lines[0], /Wi-Fi listener ready on port \d+\./);
    } finally {
      await lan.close();
    }
    assert.equal(lan.port(), 0);
    assert.equal(await accepts(port), false);
    assert.equal(await probeListener(port), false);
  });

  test('a second server waits for a held port, says so once, and takes over', async () => {
    const first = startPhoneLan(new WebSocketBridge({ port: 0 }), { port: 0, host: '127.0.0.1', log: () => {} });
    await first.settled;
    const port = first.port();
    assert.ok(port > 0);

    const lines: string[] = [];
    const second = startPhoneLan(new WebSocketBridge({ port: 0 }), {
      port,
      host: '127.0.0.1',
      retryMs: 40,
      log: (line) => lines.push(line),
    });
    try {
      await second.settled;
      assert.equal(second.port(), 0);
      // Several retries pass while the port is held. The line is logged once.
      await delay(200);
      assert.equal(second.port(), 0);
      assert.equal(lines.length, 1);
      assert.match(lines[0], new RegExp(`Port ${port} is held by another process`));

      await first.close();
      assert.equal(await until(() => second.port() === port), true);
      assert.equal(lines.length, 2);
      assert.match(lines[1], new RegExp(`Wi-Fi listener ready on port ${port}\\.`));
      assert.equal(await presentedFingerprint(port), loadOrCreateLanIdentity().fingerprint);
    } finally {
      await first.close();
      await second.close();
    }
    assert.equal(await accepts(port), false);
  });

  test('close while waiting stops the retries', async () => {
    const first = startPhoneLan(new WebSocketBridge({ port: 0 }), { port: 0, host: '127.0.0.1', log: () => {} });
    await first.settled;
    const port = first.port();
    const second = startPhoneLan(new WebSocketBridge({ port: 0 }), { port, host: '127.0.0.1', retryMs: 30, log: () => {} });
    await second.settled;
    await second.close();
    await first.close();
    await delay(150);
    assert.equal(second.port(), 0);
    assert.equal(await accepts(port), false);
  });

  test('logs to stderr by default and never writes to stdout', async () => {
    const out: string[] = [];
    const err: string[] = [];
    const origOut = process.stdout.write;
    const origErr = process.stderr.write;
    process.stdout.write = ((chunk: unknown, ...rest: unknown[]) => {
      out.push(String(chunk));
      return (origOut as (...args: unknown[]) => boolean).call(process.stdout, chunk, ...rest);
    }) as typeof process.stdout.write;
    process.stderr.write = ((chunk: unknown) => {
      err.push(String(chunk));
      return true;
    }) as typeof process.stderr.write;
    let lan: ReturnType<typeof startPhoneLan> | null = null;
    try {
      lan = startPhoneLan(new WebSocketBridge({ port: 0 }), { port: 0, host: '127.0.0.1' });
      await lan.settled;
      await lan.close();
    } finally {
      process.stdout.write = origOut;
      process.stderr.write = origErr;
      await lan?.close();
    }
    assert.equal(err.some((line) => /\[FSB MCP\] Wi-Fi listener ready on port \d+\.\n/.test(line)), true);
    assert.equal(out.some((chunk) => chunk.includes('Wi-Fi listener') || chunk.includes('[FSB MCP]')), false);
  });
});
