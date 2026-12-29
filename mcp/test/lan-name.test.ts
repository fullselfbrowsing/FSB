import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { LAN_NAME_FRAME, lanName, lanNameOf, readLanName } from '../src/phone/lan-name.js';

// What this computer is called on a local network, and how the name is read.
// How a phone is answered is in lan-listener.test.ts (over Wi-Fi) and
// phone-slot.test.ts (over the cable, and a socket that is not a phone's).

const HERE = dirname(fileURLToPath(import.meta.url));
const KOTLIN = join(
  HERE,
  '../../android/app/src/main/java/com/fullselfbrowsing/phone/bridge/BridgeClient.kt',
);

describe('what this computer is called on the network', () => {
  test('one plain label becomes <label>.local', () => {
    assert.equal(lanNameOf('Studio-Mac'), 'Studio-Mac.local');
    assert.equal(lanNameOf('a'), 'a.local');
    assert.equal(lanNameOf('host7'), 'host7.local');
    // What a command prints ends in a newline.
    assert.equal(lanNameOf('Studio-Mac\n'), 'Studio-Mac.local');
  });

  test('a name with a domain keeps its first label only', () => {
    assert.equal(lanNameOf('Studio-Mac.local'), 'Studio-Mac.local');
    // A domain a network handed out is not sent to a phone.
    assert.equal(lanNameOf('studio.fritz.box'), 'studio.local');
  });

  test('anything that is not one plain label is no name', () => {
    for (const raw of [
      '',
      ' ',
      '.local',
      '-studio',
      'studio-',
      'studio mac',
      'studio_mac',
      'stüdio',
      'studio\u0000',
      'a'.repeat(64),
      'wss://10.0.0.1:7227',
    ]) {
      assert.equal(lanNameOf(raw), null, JSON.stringify(raw));
    }
    assert.equal(lanNameOf('a'.repeat(63)), `${'a'.repeat(63)}.local`);
    for (const raw of [undefined, null, 7, {}, ['studio']]) assert.equal(lanNameOf(raw), null);
  });

  test('on macOS the name Bonjour answers to is read, not the hostname a network can replace', async () => {
    const name = await readLanName({
      platform: () => 'darwin',
      bonjourName: async () => 'Studio-Mac\n',
      hostname: () => 'dhcp-17.example.net',
    });
    assert.equal(name, 'Studio-Mac.local');
  });

  test('on macOS the hostname is used when Bonjour says nothing, says something else, or fails', async () => {
    const hostname = (): string => 'Studio-Mac.local';
    assert.equal(await readLanName({ platform: () => 'darwin', bonjourName: async () => null, hostname }), 'Studio-Mac.local');
    assert.equal(await readLanName({ platform: () => 'darwin', bonjourName: async () => 'not a label', hostname }), 'Studio-Mac.local');
    assert.equal(
      await readLanName({
        platform: () => 'darwin',
        bonjourName: async () => {
          throw new Error('no scutil');
        },
        hostname,
      }),
      'Studio-Mac.local',
    );
  });

  test('elsewhere the hostname is read and macOS is not asked', async () => {
    for (const on of ['linux', 'win32']) {
      let asked = 0;
      const name = await readLanName({
        platform: () => on,
        bonjourName: async () => {
          asked += 1;
          return 'Other';
        },
        hostname: () => 'workbench',
      });
      assert.equal(name, 'workbench.local');
      assert.equal(asked, 0);
    }
  });

  test('a system with no usable name gives null and never throws', async () => {
    assert.equal(await readLanName({ platform: () => 'linux', hostname: () => 'my computer' }), null);
    assert.equal(
      await readLanName({
        platform: () => {
          throw new Error('no platform');
        },
        hostname: () => {
          throw new Error('no hostname');
        },
      }),
      null,
    );
  });

  test('one reading serves every phone that asks within half a minute', async () => {
    const first = lanName(1_000_000);
    assert.equal(lanName(1_000_001), first);
    assert.equal(lanName(1_029_999), first);
    const later = lanName(1_030_000);
    assert.notEqual(later, first);
    // A clock that went back reads again and does not keep the old answer for good.
    assert.notEqual(lanName(999_000), later);
    const name = await first;
    assert.ok(name === null || /^[A-Za-z0-9-]{1,63}\.local$/.test(name));
  });

  test('the frame is the one the app sends and reads', () => {
    assert.equal(LAN_NAME_FRAME, 'device:lan-name');
    assert.ok(readFileSync(KOTLIN, 'utf8').includes(`"${LAN_NAME_FRAME}"`));
  });
});
