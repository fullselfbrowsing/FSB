import './bridge-test-home.js';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, test } from 'node:test';
import { installPhone, installPhoneHelp, type InstallPhoneInput } from '../src/phone/install-phone.js';
import { getLanIdentityPath } from '../src/phone/lan-identity.js';
import type { PairingPayload } from '../src/phone/pair-qr.js';
import { storedCodes } from './phone-state.js';

const FINGERPRINT = 'q'.repeat(43);
const APK = '/tmp/fsb-for-android.apk';

/** Runs the installer against one listed device and records what it did. */
async function install(serial: string, input: InstallPhoneInput = {}): Promise<{
  code: number;
  calls: string[][];
  payloads: PairingPayload[];
  out: string;
  err: string;
}> {
  const calls: string[][] = [];
  const payloads: PairingPayload[] = [];
  let out = '';
  let err = '';
  const code = await installPhone({
    apk: APK,
    adb: async (args) => {
      calls.push(args);
      return `List of devices attached\n${serial}\tdevice\n`;
    },
    render: async (payload) => {
      payloads.push(payload);
      return 'QR\n';
    },
    identity: () => ({ fingerprint: FINGERPRINT }),
    lanAddress: () => '192.168.1.23',
    probe: async () => true,
    stdout: (chunk) => { out += chunk; },
    stderr: (chunk) => { err += chunk; },
    ...input,
  });
  return { code, calls, payloads, out, err };
}

/** Whether the phone's port 7225 was carried to the cable listener on this computer's 7228. */
function reversed(calls: string[][], serial: string): boolean {
  return calls.some((args) => args.join(' ') === `-s ${serial} reverse tcp:7225 tcp:7228`);
}

describe('install --phone', () => {
  test('zero devices writes a gap and exits 0', async () => {
    const dir = await mkdtemp(path.join(tmpdir(), 'fsb-gap-'));
    const gap = path.join(dir, 'DEVICE-GAP.md');
    const calls: string[][] = [];
    const code = await installPhone({
      apk: APK,
      adb: async (args) => {
        calls.push(args);
        return 'List of devices attached\n';
      },
      gapPath: gap,
      stdout: () => {},
      stderr: () => {},
    });
    assert.equal(code, 0);
    const text = await readFile(gap, 'utf8');
    assert.equal(text.includes('launcher'), true);
    assert.equal(text.includes('messaging'), true);
    assert.equal(text.includes('calendar'), true);
    assert.equal(calls.some((args) => args.includes('install')), false);
    await rm(dir, { recursive: true, force: true });
  });

  test('zero devices and no gap path writes nothing, says so on stderr, and exits 1', async () => {
    const before = await readdir(process.cwd());
    const calls: string[][] = [];
    let out = '';
    let err = '';
    const code = await installPhone({
      apk: APK,
      adb: async (args) => {
        calls.push(args);
        return 'List of devices attached\n';
      },
      stdout: (chunk) => { out += chunk; },
      stderr: (chunk) => { err += chunk; },
    });
    assert.equal(code, 1, 'nothing was installed, so it does not report success');
    assert.deepEqual(calls, [['devices']], 'adb was asked for the list and nothing else');
    assert.equal(out, '');
    assert.match(err, /no emulator or device in state device, so nothing was installed/);
    assert.match(err, /unauthorized needs its Allow USB debugging dialog accepted/);
    assert.deepEqual(await readdir(process.cwd()), before, 'no record is written where it was run');
  });

  test('a phone listed as unauthorized is named, with the dialog to accept, and nothing is written', async () => {
    const before = await readdir(process.cwd());
    const calls: string[][] = [];
    let err = '';
    const code = await installPhone({
      apk: APK,
      adb: async (args) => {
        calls.push(args);
        return 'List of devices attached\nR5CT1234ABC\tunauthorized\n';
      },
      stdout: () => {},
      stderr: (chunk) => { err += chunk; },
    });
    assert.equal(code, 1);
    assert.deepEqual(calls, [['devices']]);
    assert.match(err, /R5CT1234ABC is listed as unauthorized: unlock the phone, accept its Allow USB debugging dialog/);
    assert.deepEqual(await readdir(process.cwd()), before);
  });

  test('no --apk exits 2 before adb is run, and says where the app is', async () => {
    const calls: string[][] = [];
    let err = '';
    const code = await installPhone({
      adb: async (args) => {
        calls.push(args);
        return 'List of devices attached\nemulator-5554\tdevice\n';
      },
      stdout: () => {},
      stderr: (chunk) => { err += chunk; },
    });
    assert.equal(code, 2);
    assert.deepEqual(calls, [], 'adb is not run');
    assert.match(err, /^Pass --apk with the path of the FSB for Android APK\./);
    assert.ok(err.includes('https://github.com/fullselfbrowsing/FSB/releases?q=FSB+for+Android'), err);
    assert.deepEqual(storedCodes(), [], 'no pairing code is issued');
  });

  test('two devices and no serial exits 2 without install', async () => {
    const calls: string[][] = [];
    const code = await installPhone({
      apk: APK,
      adb: async (args) => {
        calls.push(args);
        return 'List of devices attached\nemulator-5554\tdevice\nABC123\tdevice\n';
      },
      stdout: () => {},
      stderr: () => {},
    });
    assert.equal(code, 2);
    assert.equal(calls.some((args) => args.includes('install')), false);
  });

  test('an explicit serial must be authorized before install', async () => {
    const calls: string[][] = [];
    const code = await installPhone({
      apk: APK,
      serial: 'unavailable',
      adb: async (args) => {
        calls.push(args);
        return 'List of devices attached\nunavailable\tunauthorized\nemulator-5554\tdevice\n';
      },
      stdout: () => {},
      stderr: () => {},
    });
    assert.equal(code, 2);
    assert.deepEqual(calls, [['devices']]);
  });

  test('one device installs, reverses tcp:7225 to tcp:7228, and does not log the token', async () => {
    const calls: string[][] = [];
    let out = '';
    let err = '';
    let nativeHost = 0;
    const code = await installPhone({
      apk: APK,
      adb: async (args) => {
        calls.push(args);
        return 'List of devices attached\nemulator-5554\tdevice\n';
      },
      issue: () => ({
        v: 1,
        purpose: 'fsb-device-pair',
        token: 'token-should-stay-hidden',
        exp: 1,
        dial: 'ws://127.0.0.1:7225',
      }),
      render: async () => 'QR\n',
      // The cable port is asked about through this, not on this computer.
      probe: async () => true,
      stdout: (chunk) => { out += chunk; },
      stderr: (chunk) => { err += chunk; },
      nativeHost: () => { nativeHost += 1; },
    });
    assert.equal(code, 0);
    assert.equal(calls.some((args) => args.includes('-s') && args.includes('emulator-5554') && args.includes('install') && args.includes('-r')), true);
    assert.equal(calls.some((args) => args.join(' ').includes('reverse tcp:7225 tcp:7228')), true);
    assert.equal(out.includes('fsb-device-pair'), true);
    assert.equal(out.includes('token-should-stay-hidden'), false);
    assert.equal(err.includes('token-should-stay-hidden'), false);
    assert.equal(nativeHost, 0);
  });

  test('a connected phone gets a Wi-Fi code with the address and the fingerprint', async () => {
    const { code, calls, payloads, out, err } = await install('R5CT123');
    assert.equal(code, 0);
    assert.equal(payloads.length, 1);
    assert.deepEqual(Object.keys(payloads[0]).sort(), ['dial', 'exp', 'fp', 'purpose', 'token', 'v']);
    assert.equal(payloads[0].purpose, 'fsb-device-lan');
    assert.equal(payloads[0].dial, 'wss://192.168.1.23:7227');
    assert.equal(payloads[0].fp, FINGERPRINT);
    // The cable path stays set up, so --usb or a later pair --phone --usb still works.
    assert.equal(reversed(calls, 'R5CT123'), true);
    assert.equal(calls.findIndex((args) => args.includes('install')) < calls.findIndex((args) => args.includes('reverse')), true);
    assert.match(out, /FSB device pairing over Wi-Fi\. This code expires in 60 seconds and works once\. purpose fsb-device-lan/);
    assert.match(out, /This computer: 192\.168\.1\.23, port 7227\./);
    assert.match(out, /same Wi-Fi network/);
    assert.match(out, /cable can be unplugged once the phone shows it is paired/);
    assert.equal(out.includes('Nothing is listening'), false);
    assert.equal(out.includes('Restricted Settings'), true);
    assert.equal(out.includes(payloads[0].token), false);
    assert.equal(err.includes(payloads[0].token), false);
    // The stored token keeps its three fields, so an older server still reads the state file.
    const stored = storedCodes().find((entry) => entry.token === payloads[0].token);
    assert.deepEqual(Object.keys(stored ?? {}).sort(), ['dial', 'exp', 'token']);
  });

  test('--host picks the address and a stopped listener is called out', async () => {
    const { code, payloads, out } = await install('R5CT123', {
      host: '10.0.0.7',
      lanAddress: () => {
        throw new Error('the address is not looked up when --host is given');
      },
      probe: async () => false,
    });
    assert.equal(code, 0);
    assert.equal(payloads[0].dial, 'wss://10.0.0.7:7227');
    assert.match(out, /Nothing is listening on port 7227 yet\. A running FSB MCP server opens it when it sees this code\. Start your agent if it is not running\./);
  });

  test('--usb and an emulator get the cable code', async () => {
    for (const [serial, input] of [
      ['R5CT123', { usb: true }],
      ['emulator-5554', {}],
      ['emulator-5556', { host: '192.168.1.23' }],
    ] as Array<[string, InstallPhoneInput]>) {
      const { code, calls, payloads, out } = await install(serial, input);
      assert.equal(code, 0);
      assert.equal(payloads[0].purpose, 'fsb-device-pair');
      assert.equal(payloads[0].dial, 'ws://127.0.0.1:7225');
      assert.equal(Object.prototype.hasOwnProperty.call(payloads[0], 'fp'), false);
      assert.equal(reversed(calls, serial), true);
      assert.match(out, /FSB device pairing\. This code expires in 60 seconds and works once\. purpose fsb-device-pair/);
      assert.equal(out.includes('7227'), false);
      assert.equal(out.includes('Wi-Fi'), false);
    }
  });

  test('the tunnel is one fixed command to the cable listener, and none points at the hub port', async () => {
    const apk = '/tmp/fsb-for-android.apk';
    for (const [serial, input] of [
      ['R5CT123', {}],
      ['R5CT123', { usb: true }],
      ['emulator-5554', {}],
    ] as Array<[string, InstallPhoneInput]>) {
      const { code, calls } = await install(serial, { ...input, apk });
      assert.equal(code, 0);
      assert.deepEqual(calls, [
        ['devices'],
        ['-s', serial, 'install', '-r', apk],
        ['-s', serial, 'reverse', 'tcp:7225', 'tcp:7228'],
      ]);
      assert.equal(calls.some((args) => args.at(-1) === 'tcp:7225'), false, 'nothing is carried to the hub port');
    }
  });

  test('after a cable code the cable port is asked about, and a silent one is called out', async () => {
    for (const [serial, input] of [
      ['emulator-5554', {}],
      ['R5CT123', { usb: true }],
      ['R5CT123', { lanAddress: async () => null }],
    ] as Array<[string, InstallPhoneInput]>) {
      const asked: number[] = [];
      const silent = await install(serial, {
        ...input,
        probe: async (port) => {
          asked.push(port);
          return false;
        },
      });
      assert.equal(silent.code, 0);
      assert.equal(silent.payloads[0].dial, 'ws://127.0.0.1:7225');
      assert.deepEqual(asked, [7228], 'the cable listener\'s port, and not the Wi-Fi one');
      assert.match(
        silent.out,
        /Nothing is listening on port 7228 yet\. A running FSB MCP server opens its cable listener when it sees this code\. Start your agent if it is not running\./,
      );

      const heard = await install(serial, { ...input, probe: async () => true });
      assert.equal(heard.out.includes('Nothing is listening'), false);
    }

    // A Wi-Fi code is checked on the Wi-Fi port only.
    const asked: number[] = [];
    const overWifi = await install('R5CT123', {
      probe: async (port) => {
        asked.push(port);
        return false;
      },
    });
    assert.equal(overWifi.payloads[0].purpose, 'fsb-device-lan');
    assert.deepEqual(asked, [7227]);
    assert.equal(overWifi.out.includes('7228'), false);
  });

  test('no private address falls back to the cable code and says so', async () => {
    const { code, calls, payloads, out } = await install('R5CT123', { lanAddress: async () => null });
    assert.equal(code, 0);
    assert.equal(payloads[0].purpose, 'fsb-device-pair');
    assert.equal(payloads[0].dial, 'ws://127.0.0.1:7225');
    assert.equal(reversed(calls, 'R5CT123'), true);
    assert.match(out, /No private Wi-Fi address was found on this computer\. This is the cable code/);
  });

  test('an unreadable identity file falls back to the cable code and says so', async () => {
    const { code, payloads, out } = await install('R5CT123', {
      identity: () => {
        throw new Error('LAN identity file is unavailable');
      },
    });
    assert.equal(code, 0);
    assert.equal(payloads[0].dial, 'ws://127.0.0.1:7225');
    assert.match(out, /identity file under ~\/\.fsb could not be read or created\. This is the cable code/);
  });

  test('a public --host exits 2 before adb is called', async () => {
    const before = storedCodes().length;
    for (const host of ['8.8.8.8', 'example.com', '127.0.0.1', true] as const) {
      const { code, calls, payloads, err } = await install('R5CT123', { host });
      assert.equal(code, 2);
      assert.deepEqual(calls, []);
      assert.equal(payloads.length, 0);
      assert.match(err, /--host must be this computer's private IPv4 address/);
    }
    assert.equal(storedCodes().length, before);
  });

  test('injected identities leave no identity file behind', () => {
    assert.equal(existsSync(getLanIdentityPath()), false);
  });

  test('help names the Wi-Fi default and does not say ADB skips Restricted Settings', () => {
    const help = installPhoneHelp();
    assert.equal(help.includes('--usb'), true);
    assert.equal(help.includes('--host'), true);
    assert.equal(help.includes('Wi-Fi code'), true);
    assert.equal(help.includes('ADB skips Restricted Settings'), false);
    assert.equal(help.toLowerCase().includes('adb pair'), false);
    assert.equal(help.toLowerCase().includes('wireless debugging'), false);
    assert.equal(help.includes('Restricted Settings'), true);
  });
});
