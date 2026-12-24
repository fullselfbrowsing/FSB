import './bridge-test-home.js';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { describe, test } from 'node:test';
import WebSocket from 'ws';
import { FSB_EXT_PROTOCOL } from '../src/bridge-auth.js';
import { WebSocketBridge } from '../src/bridge.js';
import { BROWSER_KEY_PATTERN, browserKeyCandidates } from '../src/browser-routing.js';

// Stock browser behaviour of the hub, shown with fake extension sockets only.
// Every case here must keep passing unchanged while other kinds of target are
// added around the hub's slot code.

const EXTENSION_ID = 'abcdefghijklmnopabcdefghijklmnop';
const EXTENSION_ORIGIN = `chrome-extension://${EXTENSION_ID}`;
const INSTALL_A = '4187c196-0b1e-4c5d-9a53-2f6f0c1d7e11';
const INSTALL_B = 'b25e9d04-7a3c-4f18-8e6b-91d0c4a5f372';

type Frame = Record<string, unknown>;

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function until<T>(read: () => T | null | undefined | false, ms = 2_000): Promise<T> {
  const deadline = Date.now() + ms;
  for (;;) {
    const value = read();
    if (value) return value;
    if (Date.now() > deadline) throw new Error('condition not reached in time');
    await delay(10);
  }
}

function boundPort(bridge: WebSocketBridge): number {
  const withPort = bridge as WebSocketBridge & { listeningPort?: () => number };
  if (typeof withPort.listeningPort === 'function') return withPort.listeningPort();
  const server = (bridge as unknown as {
    httpServer?: { address(): { port?: number } | string | null };
  }).httpServer;
  const address = server?.address();
  return address && typeof address === 'object' && typeof address.port === 'number' ? address.port : 0;
}

/** A WebSocket client that connects the way the extension does and keeps every frame it is sent. */
class FakeExtension {
  readonly frames: Frame[] = [];
  private taken = new Set<Frame>();
  private waiters: Array<{ match: (frame: Frame) => boolean; resolve: (frame: Frame) => void }> = [];

  constructor(readonly socket: WebSocket) {
    socket.on('message', (data) => {
      const frame = JSON.parse(typeof data === 'string' ? data : data.toString()) as Frame;
      this.frames.push(frame);
      const index = this.waiters.findIndex((waiter) => waiter.match(frame));
      if (index >= 0) {
        const [waiter] = this.waiters.splice(index, 1);
        waiter.resolve(frame);
      }
    });
    // A failed upgrade is reported by the open wait; nothing else listens.
    socket.on('error', () => {});
  }

  send(frame: Frame): void {
    this.socket.send(JSON.stringify(frame));
  }

  /** The first matching frame not yet taken, whether it already arrived or is still to come. */
  take(match: (frame: Frame) => boolean, ms = 2_000): Promise<Frame> {
    const found = this.frames.find((frame) => !this.taken.has(frame) && match(frame));
    if (found) {
      this.taken.add(found);
      return Promise.resolve(found);
    }
    return new Promise<Frame>((resolve, reject) => {
      const waiter = {
        match,
        resolve: (frame: Frame): void => {
          clearTimeout(timer);
          this.taken.add(frame);
          resolve(frame);
        },
      };
      const timer = setTimeout(() => {
        const index = this.waiters.indexOf(waiter);
        if (index >= 0) this.waiters.splice(index, 1);
        reject(new Error('expected frame was not received'));
      }, ms);
      this.waiters.push(waiter);
    });
  }

  /**
   * One round trip through the hub. The hub reads a socket's frames in order
   * and writes to it in order, so once this resolves the hub has handled every
   * frame this socket sent before it, and every frame the hub wrote to this
   * socket before the answer has arrived.
   */
  async roundTrip(): Promise<void> {
    const nonce = randomBytes(12).toString('hex');
    this.send({ type: 'mcp:ping', ts: Date.now(), nonce });
    await this.take((frame) => frame.type === 'mcp:pong' && frame.nonce === nonce);
  }
}

function stateFrame(installInstanceId: string): Frame {
  return {
    type: 'mcp:extension-state',
    extensionId: EXTENSION_ID,
    extensionVersion: '0.9.99',
    installInstanceId,
    normalWindowCount: 1,
    connectedAt: new Date().toISOString(),
  };
}

interface Attached {
  extension: FakeExtension;
  key: string;
}

async function withHub(
  fn: (
    bridge: WebSocketBridge,
    attach: (installInstanceId: string) => Promise<Attached>,
  ) => Promise<void>,
): Promise<void> {
  const bridge = new WebSocketBridge({ port: 0 });
  const sockets: WebSocket[] = [];
  await bridge.connect();
  try {
    assert.equal(bridge.currentMode, 'hub');
    const port = boundPort(bridge);
    assert.ok(port > 0);

    // The state frame is the socket's first frame, so the hub names the
    // install from it at once and no case waits on the identify timer.
    const attach = async (installInstanceId: string): Promise<Attached> => {
      const socket = new WebSocket(`ws://127.0.0.1:${port}`, [FSB_EXT_PROTOCOL], { origin: EXTENSION_ORIGIN });
      sockets.push(socket);
      const extension = new FakeExtension(socket);
      await new Promise<void>((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('open timed out')), 2_000);
        socket.once('open', () => {
          clearTimeout(timer);
          resolve();
        });
        socket.once('error', (error) => {
          clearTimeout(timer);
          reject(error);
        });
      });
      extension.send(stateFrame(installInstanceId));
      const entry = await until(() =>
        (bridge.browserRoster ?? []).find((candidate) => candidate.installInstanceId === installInstanceId));
      return { extension, key: entry.key };
    };

    await fn(bridge, attach);
  } finally {
    bridge.disconnect();
    for (const socket of sockets) socket.terminate();
  }
}

describe('stock hub', { concurrency: false }, () => {
  test('one extension attaches as one chrome roster entry', async () => {
    await withHub(async (bridge, attach) => {
      assert.deepEqual(bridge.browserRoster, []);
      const first = await attach(INSTALL_A);

      const roster = bridge.browserRoster;
      assert.ok(roster);
      assert.equal(roster.length, 1);
      const [entry] = roster;
      assert.equal(entry.kind, 'chrome');
      assert.match(entry.key, BROWSER_KEY_PATTERN);
      assert.equal(entry.key, first.key);
      assert.equal(entry.key, browserKeyCandidates('chrome', EXTENSION_ID, INSTALL_A)[0]);
      assert.equal(entry.installInstanceId, INSTALL_A);
      assert.equal(entry.extensionId, EXTENSION_ID);
      assert.equal(entry.windows, 1);
      assert.equal(bridge.isConnected, true);
      assert.equal(bridge.isConnectedTo(first.key), true);
    });
  });

  test('a call that names no browser reaches the extension and its reply resolves the call', async () => {
    await withHub(async (bridge, attach) => {
      const first = await attach(INSTALL_A);

      const call = bridge.sendAndWait({ type: 'mcp:get-tabs', payload: {} }, { timeout: 2_000 });
      call.catch(() => {});
      const frame = await first.extension.take((candidate) => candidate.type === 'mcp:get-tabs');

      assert.equal(typeof frame.id, 'string');
      assert.deepEqual(frame.payload, {});
      assert.equal(Object.hasOwn(frame, 'browser'), false);
      assert.equal(Object.hasOwn(frame, 'device'), false);
      assert.deepEqual(Object.keys(frame).sort(), ['id', 'payload', 'type']);

      first.extension.send({ id: frame.id, type: 'mcp:result', payload: { success: true, tabs: [] } });
      assert.deepEqual(await call, { success: true, tabs: [] });
    });
  });

  test('a second install of the same extension is a second entry, and a call that names it reaches only it', async () => {
    await withHub(async (bridge, attach) => {
      const first = await attach(INSTALL_A);
      const second = await attach(INSTALL_B);

      const roster = bridge.browserRoster ?? [];
      assert.equal(roster.length, 2);
      assert.deepEqual(roster.map((entry) => entry.kind), ['chrome', 'chrome']);
      assert.deepEqual(roster.map((entry) => entry.installInstanceId).sort(), [INSTALL_A, INSTALL_B].sort());
      assert.notEqual(second.key, first.key);
      assert.match(second.key, BROWSER_KEY_PATTERN);
      assert.equal(bridge.isConnectedTo(first.key), true);
      assert.equal(bridge.isConnectedTo(second.key), true);

      const call = bridge.sendAndWait(
        { type: 'mcp:get-tabs', payload: {}, browser: second.key },
        { timeout: 2_000 },
      );
      call.catch(() => {});
      const frame = await second.extension.take((candidate) => candidate.type === 'mcp:get-tabs');
      assert.equal(Object.hasOwn(frame, 'browser'), false);
      assert.equal(Object.hasOwn(frame, 'device'), false);

      // Anything the hub had written to the first socket for this call would
      // have arrived before the answer to its round trip.
      await first.extension.roundTrip();
      assert.equal(first.extension.frames.some((candidate) => candidate.type === 'mcp:get-tabs'), false);

      second.extension.send({ id: frame.id, type: 'mcp:result', payload: { success: true, from: 'second' } });
      assert.deepEqual(await call, { success: true, from: 'second' });
    });
  });

  test('a reply from a browser that was not asked does not resolve the call', async () => {
    await withHub(async (bridge, attach) => {
      const first = await attach(INSTALL_A);
      const second = await attach(INSTALL_B);

      let settled = false;
      const call = bridge.sendAndWait(
        { type: 'mcp:get-tabs', payload: {}, browser: second.key },
        { timeout: 2_000 },
      ).finally(() => {
        settled = true;
      });
      call.catch(() => {});
      const frame = await second.extension.take((candidate) => candidate.type === 'mcp:get-tabs');

      first.extension.send({ id: frame.id, type: 'mcp:result', payload: { success: true, from: 'first' } });
      // The hub has handled the first socket's reply by the time its round
      // trip is answered.
      await first.extension.roundTrip();
      assert.equal(settled, false);

      second.extension.send({ id: frame.id, type: 'mcp:result', payload: { success: true, from: 'second' } });
      assert.deepEqual(await call, { success: true, from: 'second' });
      assert.equal(settled, true);
    });
  });

  test('a well-formed heartbeat is answered and the same frame with one extra key is not', async () => {
    await withHub(async (_bridge, attach) => {
      const first = await attach(INSTALL_A);
      const pongs = (): Frame[] => first.extension.frames.filter((frame) => frame.type === 'mcp:pong');

      const sentAt = Date.now();
      first.extension.send({ type: 'mcp:ping', ts: sentAt });
      const plain = await first.extension.take((frame) => frame.type === 'mcp:pong');
      assert.deepEqual(Object.keys(plain).sort(), ['ts', 'type']);
      assert.equal(Number.isSafeInteger(plain.ts), true);
      assert.ok((plain.ts as number) >= sentAt);

      const nonce = 'stock-hub-nonce-0001';
      first.extension.send({ type: 'mcp:ping', ts: Date.now(), nonce });
      const echoed = await first.extension.take((frame) => frame.type === 'mcp:pong');
      assert.deepEqual(Object.keys(echoed).sort(), ['nonce', 'ts', 'type']);
      assert.equal(echoed.nonce, nonce);
      assert.equal(pongs().length, 2);

      // The frame the hub just answered, with one more key. The hub reads in
      // order, so an answer to it would arrive before the round trip's.
      first.extension.send({ type: 'mcp:ping', ts: Date.now(), extra: true });
      await first.extension.roundTrip();
      assert.equal(pongs().length, 3);
      assert.equal(pongs().every((frame) => frame === plain || typeof frame.nonce === 'string'), true);
    });
  });

  test('the hub refuses to bind off loopback', () => {
    assert.throws(
      () => new WebSocketBridge({ host: '0.0.0.0' }),
      (error: unknown) => {
        assert.equal((error as { code?: string }).code, 'BRIDGE_NON_LOOPBACK_BIND');
        return true;
      },
    );
  });
});
