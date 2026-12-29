import './bridge-test-home.js';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import type { Socket } from 'node:net';
import { describe, test } from 'node:test';
import WebSocket from 'ws';
import { WebSocketBridge } from '../src/bridge.js';
import { CABLE_DIAL } from '../src/phone/lan-address.js';
import {
  probeListener,
  startPhoneCableWhenNeeded,
  startPhoneLanWhenNeeded,
  type PhoneListenerController,
} from '../src/phone/lan-start.js';
import { issuePairingToken } from '../src/phone/pair-qr.js';
import { pairPhone, type PairPhoneDeps } from '../src/phone/pair-tool.js';
import { seedPhoneState, type DeviceRecord } from './phone-state.js';

// A phone listener, the Wi-Fi one or the cable one, is open only while
// something needs it: a stored pairing that has not run out, a live code for
// it, a phone attached through it, or a pair_phone call that is working. When
// that ends it closes and the phone pairing file is watched again.
//
// Each controller here keeps a clock of the test's own, so a code or a
// pairing runs out when the test says. Every listener is on 127.0.0.1 at a
// port the system picks. Nothing listens on, dials, or probes 7225 to 7228,
// and adb is a stand-in.

const SIXTY_DAYS_MS = 60 * 24 * 60 * 60 * 1000;
const WIFI_DIAL = 'wss://192.168.1.23:7227';

type Kind = 'cable' | 'wifi';

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function until(check: () => boolean, ms = 3_000): Promise<boolean> {
  const deadline = Date.now() + ms;
  while (Date.now() < deadline) {
    if (check()) return true;
    await delay(10);
  }
  return check();
}

/** Whether nothing answers on the port any more, within a couple of seconds. A close in flight is waited for. */
async function released(port: number, ms = 2_000): Promise<boolean> {
  const deadline = Date.now() + ms;
  while (Date.now() < deadline) {
    if (!(await probeListener(port))) return true;
    await delay(20);
  }
  return !(await probeListener(port));
}

/** A controller of one kind, for a bridge of its own, on a port the system picks. */
function controllerOf(
  kind: Kind,
  bridge: WebSocketBridge,
  clock: { value: number },
  options: { idleCheckMs?: number } = {},
): PhoneListenerController {
  const common = {
    port: 0,
    log: () => {},
    now: () => clock.value,
    watchIntervalMs: 50,
    // Long unless a test asks otherwise, so only the test's own look closes a listener.
    idleCheckMs: options.idleCheckMs ?? 60_000,
  };
  return kind === 'cable'
    ? startPhoneCableWhenNeeded(bridge, common)
    : startPhoneLanWhenNeeded(bridge, { ...common, host: '127.0.0.1' });
}

/** A code for a listener of this kind, issued by the test's clock. */
function codeFor(kind: Kind, clock: { value: number }): ReturnType<typeof issuePairingToken> {
  return kind === 'cable'
    ? issuePairingToken({ now: clock.value, dial: CABLE_DIAL })
    : issuePairingToken({ now: clock.value, dial: WIFI_DIAL, purpose: 'fsb-device-lan', fp: 'f'.repeat(43) });
}

/** The port the controller's listener is on, once it is listening. */
async function listeningPort(controller: PhoneListenerController): Promise<number> {
  const handle = controller.handle();
  assert.ok(handle, 'the listener was started');
  await handle.settled;
  const port = handle.port();
  assert.ok(port > 0, 'and is listening');
  assert.equal(await probeListener(port), true);
  return port;
}

function device(expiresAt: number): DeviceRecord {
  return {
    deviceId: randomBytes(16).toString('base64url'),
    secret: randomBytes(32).toString('base64url'),
    expiresAt,
  };
}

/** What pair_phone needs, with the listener controllers the bridge's server made and no real adb or port asked about. */
function deps(bridge: WebSocketBridge, clock: { value: number }, overrides: Partial<PairPhoneDeps> = {}): PairPhoneDeps {
  return {
    bridge,
    adb: async () => '',
    pickAddress: async () => null,
    now: () => clock.value,
    probe: async () => true,
    schedule: () => () => {},
    ...overrides,
  };
}

for (const kind of ['cable', 'wifi'] as const) {
  describe(`the ${kind} listener closes when nothing needs it`, { concurrency: false }, () => {
    test('a code that runs out unscanned closes the listener it opened, and the next code opens it again', async () => {
      seedPhoneState([]);
      const clock = { value: Date.now() };
      const first = codeFor(kind, clock);
      const bridge = new WebSocketBridge({ port: 0 });
      const controller = controllerOf(kind, bridge, clock);
      try {
        const port = await listeningPort(controller);
        assert.equal(await controller.closeIfUnneeded(), false, 'the code is live, so it stays');
        assert.equal(await probeListener(port), true);

        clock.value = first.exp + 1;
        assert.equal(await controller.closeIfUnneeded(), true, 'the code ran out, so it closes');
        assert.equal(controller.handle(), null);
        assert.equal(await probeListener(port), false, 'the port is released');
        assert.equal(await controller.closeIfUnneeded(), false, 'there is nothing left to close');

        // The watch is on again: a new code opens it within about a second.
        codeFor(kind, clock);
        assert.equal(await until(() => controller.handle() !== null), true, 'opened again for the next code');
        await listeningPort(controller);
      } finally {
        await controller.close();
      }
    });

    test('the look runs by itself every few seconds while the listener is open', async () => {
      seedPhoneState([]);
      const clock = { value: Date.now() };
      const code = codeFor(kind, clock);
      const bridge = new WebSocketBridge({ port: 0 });
      const controller = controllerOf(kind, bridge, clock, { idleCheckMs: 30 });
      try {
        const port = await listeningPort(controller);
        await delay(150);
        assert.notEqual(controller.handle(), null, 'still open while the code is live');

        clock.value = code.exp + 1;
        assert.equal(await until(() => controller.handle() === null), true, 'closed by the look that runs on its own');
        assert.equal(await released(port), true, 'the port is released');
      } finally {
        await controller.close();
      }
    });

    test('a stored pairing keeps it open until it runs out', async () => {
      const clock = { value: Date.now() };
      const record = device(clock.value + SIXTY_DAYS_MS);
      seedPhoneState([record]);
      const bridge = new WebSocketBridge({ port: 0 });
      const controller = controllerOf(kind, bridge, clock);
      try {
        const port = await listeningPort(controller);
        clock.value += SIXTY_DAYS_MS - 1_000;
        assert.equal(await controller.closeIfUnneeded(), false);
        clock.value += 2_000;
        assert.equal(await controller.closeIfUnneeded(), true);
        assert.equal(await probeListener(port), false);
      } finally {
        await controller.close();
      }
    });

    test('a pair_phone call that opened it and then refused closes it again', async () => {
      seedPhoneState([]);
      const clock = { value: Date.now() };
      const bridge = new WebSocketBridge({ port: 0 });
      const controller = controllerOf(kind, bridge, clock);
      try {
        assert.equal(controller.handle(), null, 'closed before the call');
        let seen = 0;
        const result = await pairPhone({ mode: kind === 'cable' ? 'usb' : 'wifi' }, deps(bridge, clock, {
          pickAddress: async () => (kind === 'wifi' ? '192.168.1.23' : null),
          // The call reaches its own probe with the listener open, and is told nothing answers.
          probe: async () => {
            seen = controller.handle()?.port() ?? 0;
            return false;
          },
        }));
        assert.equal(result.isError, true, 'the call refused');
        assert.ok(seen > 0, 'the call had opened the listener');
        assert.equal(controller.handle(), null, 'and closed it again');
        assert.equal(await probeListener(seen), false, 'the port is released');

        // The watch is on again.
        codeFor(kind, clock);
        assert.equal(await until(() => controller.handle() !== null), true);
      } finally {
        await controller.close();
      }
    });

    test('a refusal leaves open a listener a stored pairing needs', async () => {
      const clock = { value: Date.now() };
      seedPhoneState([device(clock.value + SIXTY_DAYS_MS)]);
      const bridge = new WebSocketBridge({ port: 0 });
      const controller = controllerOf(kind, bridge, clock);
      try {
        const port = await listeningPort(controller);
        const result = await pairPhone({ mode: kind === 'cable' ? 'usb' : 'wifi' }, deps(bridge, clock, {
          pickAddress: async () => (kind === 'wifi' ? '192.168.1.23' : null),
          probe: async () => false,
        }));
        assert.equal(result.isError, true);
        assert.equal(await probeListener(port), true, 'still listening for the paired phone');
      } finally {
        await controller.close();
      }
    });

    test('while a call works the listener it claimed stays open, and the code it issued keeps it open after', async () => {
      seedPhoneState([]);
      const clock = { value: Date.now() };
      const bridge = new WebSocketBridge({ port: 0 });
      // The look runs every 20 ms, so it runs many times during the call.
      const controller = controllerOf(kind, bridge, clock, { idleCheckMs: 20 });
      try {
        const slow = async (): Promise<boolean> => {
          await delay(200);
          const port = controller.handle()?.port() ?? 0;
          return port > 0 && probeListener(port);
        };
        const result = await pairPhone({ mode: kind === 'cable' ? 'usb' : 'wifi' }, deps(bridge, clock, {
          pickAddress: async () => (kind === 'wifi' ? '192.168.1.23' : null),
          // adb, or the Wi-Fi probe, takes a while. The listener must still answer at the end of it.
          adb: async () => {
            await delay(200);
            return '';
          },
          probe: slow,
        }));
        assert.notEqual(result.isError, true, JSON.stringify(result.content));
        const port = await listeningPort(controller);
        await delay(100);
        assert.equal(await probeListener(port), true, 'the code it issued keeps it open');

        const info = JSON.parse((result.content[1] as { text: string }).text) as { expiresAt: number };
        clock.value = info.expiresAt + 1;
        assert.equal(await until(() => controller.handle() === null), true, 'and when that code runs out it closes');
      } finally {
        await controller.close();
      }
    });
  });
}

describe('a phone attached through a listener keeps it open', { concurrency: false }, () => {
  test('after its pairing has run out by the listener\'s clock, until the phone goes', async () => {
    const clock = { value: Date.now() };
    const expiresAt = clock.value + SIXTY_DAYS_MS;
    const record = device(expiresAt);
    seedPhoneState([record]);
    const bridge = new WebSocketBridge({ port: 0 });
    const controller = controllerOf('cable', bridge, clock);
    let phone: WebSocket | null = null;
    try {
      const port = await listeningPort(controller);
      phone = new WebSocket(`ws://127.0.0.1:${port}`, { origin: `fsb-device://${record.deviceId}` });
      phone.on('error', () => {});
      await new Promise<void>((resolve, reject) => {
        phone?.once('open', () => resolve());
        phone?.once('close', () => reject(new Error('the listener closed the phone')));
      });
      phone.send(JSON.stringify({ id: 'auth', type: 'device:auth', payload: { secret: record.secret } }));
      assert.equal(
        await until(() => (bridge.browserRoster ?? []).some((entry) => entry.installInstanceId === record.deviceId)),
        true,
        'the phone is attached through the listener',
      );

      clock.value = expiresAt + 1;
      assert.equal(await controller.closeIfUnneeded(), false, 'a phone is on it');
      assert.equal(await probeListener(port), true);

      phone.close();
      assert.equal(await until(() => controller.handle()?.holdsSockets?.() === false), true);
      assert.equal(await controller.closeIfUnneeded(), true, 'nothing is on it now');
      assert.equal(await probeListener(port), false);
    } finally {
      phone?.terminate();
      await controller.close();
      bridge.disconnect();
    }
  });
});

describe('a socket that has proved nothing does not keep a listener open', { concurrency: false }, () => {
  for (const kind of ['cable', 'wifi'] as const) {
    test(`the ${kind} listener closes when its pairing runs out, with one socket still to send its first frame and one refused and still closing on it`, async () => {
      const clock = { value: Date.now() };
      const expiresAt = clock.value + SIXTY_DAYS_MS;
      seedPhoneState([device(expiresAt)]);
      const bridge = new WebSocketBridge({ port: 0 });
      const controller = controllerOf(kind, bridge, clock);
      const strangers: WebSocket[] = [];
      try {
        const port = await listeningPort(controller);
        const url = `${kind === 'cable' ? 'ws' : 'wss'}://127.0.0.1:${port}`;
        // A host with no credential. The Wi-Fi listener's certificate is not checked: nothing here is a phone.
        const dial = async (): Promise<WebSocket> => {
          const socket = new WebSocket(url, { rejectUnauthorized: false });
          strangers.push(socket);
          socket.on('error', () => {});
          await new Promise<void>((resolve, reject) => {
            socket.once('open', () => resolve());
            socket.once('close', () => reject(new Error('the listener closed the socket before it opened')));
          });
          return socket;
        };

        // One has connected and has not said what it is.
        await dial();
        // One is refused, and has stopped reading, so it never answers the
        // close: the listener's side of it stays closing for ws's 30 seconds.
        const refused = await dial();
        (refused as unknown as { _socket: Socket })._socket.pause();
        refused.send(JSON.stringify({ type: 'relay:hello', instanceId: 'stranger' }));
        await delay(200);
        assert.deepEqual(bridge.browserRoster ?? [], [], 'neither is attached');
        assert.equal(controller.handle()?.holdsSockets?.(), false, 'neither is a phone on the listener');

        // While the pairing is good the listener stays, as before.
        assert.equal(await controller.closeIfUnneeded(), false);
        assert.equal(await probeListener(port), true);

        clock.value = expiresAt + 1;
        assert.equal(await controller.closeIfUnneeded(), true, 'no phone could use it, so it closes');
        assert.equal(await released(port), true, 'the port is released');
      } finally {
        for (const socket of strangers) socket.terminate();
        await controller.close();
        bridge.disconnect();
      }
    });
  }
});
