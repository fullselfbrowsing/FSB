import './bridge-test-home.js';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { lstatSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { describe, test } from 'node:test';
import { browserKeyCandidates } from '../src/browser-routing.js';
import { forgetPairedPhone, runForgetPhone } from '../src/phone/forget-phone.js';
import { phoneFilePath, seedPhoneState, storedDevices, type DeviceRecord } from './phone-state.js';

// pair --phone --forget <name>, through the function the command calls. The
// built CLI is not run.

const SIXTY_DAYS_MS = 60 * 24 * 60 * 60 * 1000;

function device(deviceId = randomBytes(16).toString('base64url')): DeviceRecord {
  return { deviceId, secret: randomBytes(32).toString('base64url'), expiresAt: Date.now() + SIXTY_DAYS_MS };
}

/** The name list_browsers shows for a stored phone that is away. */
function nameOf(record: DeviceRecord): string {
  return browserKeyCandidates('android', null, record.deviceId)[0];
}

function run(name: unknown): { code: number; out: string; err: string } {
  let out = '';
  let err = '';
  const code = runForgetPhone(name, (line) => { out += line; }, (line) => { err += line; });
  return { code, out, err };
}

function fileFacts(): { text: string; ino: number; mtimeMs: number } {
  const stat = lstatSync(phoneFilePath());
  return { text: readFileSync(phoneFilePath(), 'utf8'), ino: stat.ino, mtimeMs: stat.mtimeMs };
}

describe('pair --phone --forget', { concurrency: false }, () => {
  test('removes the one pairing stored under the name, prints one line, and never the secret or the whole id', () => {
    const gone = device();
    const kept = device();
    seedPhoneState([gone, kept]);

    const result = run(nameOf(gone));
    assert.equal(result.code, 0);
    assert.equal(result.err, '');
    assert.equal(
      result.out,
      `Removed the phone pairing ${nameOf(gone)}. That phone has to pair again before it can be used.\n`,
    );
    assert.equal(result.out.split('\n').filter(Boolean).length, 1);
    for (const needle of [gone.deviceId, gone.secret, kept.deviceId, kept.secret]) {
      assert.equal(result.out.includes(needle), false);
    }
    assert.deepEqual(storedDevices(), [kept]);

    // The same name again finds nothing, and writes nothing.
    const before = fileFacts();
    const again = run(nameOf(gone));
    assert.equal(again.code, 1);
    assert.equal(again.out, '');
    assert.equal(again.err, `No phone pairing is stored under ${nameOf(gone)}. list_browsers shows the id of each paired phone.\n`);
    assert.deepEqual(fileFacts(), before);
  });

  test('a name two pairings share removes neither, and a longer name picks one', () => {
    // Two ids that share their first eight characters once lowercased.
    const first = device(`AbCdEfGh${randomBytes(12).toString('base64url')}`);
    const second = device(`abcdefgh${randomBytes(12).toString('base64url')}`);
    seedPhoneState([first, second]);
    const before = fileFacts();

    const shared = run('android-abcdefgh');
    assert.equal(shared.code, 1);
    assert.equal(shared.err, 'More than one phone pairing is stored under android-abcdefgh. Nothing was removed.\n');
    assert.deepEqual(fileFacts(), before);

    const longer = `android-${first.deviceId.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 12)}`;
    assert.deepEqual(forgetPairedPhone(longer), { ok: true, name: longer });
    assert.deepEqual(storedDevices(), [second]);
  });

  test('something that is not a phone\'s name is refused with status 2 and is not echoed', () => {
    const record = device();
    seedPhoneState([record]);
    const before = fileFacts();
    for (const name of [true, '', 'chrome-4187c196', 'android', 'ANDROID-ABCDEFGH', `android-${'a'.repeat(40)}`, 'android-a b', undefined]) {
      const result = run(name);
      assert.equal(result.code, 2, String(name));
      assert.equal(result.out, '');
      assert.equal(
        result.err,
        '--forget takes the id list_browsers shows for a phone, for example android-1a2b3c4d.\n',
      );
    }
    // The numbered names a roster hands out by arrival say nothing about which pairing is meant.
    assert.equal(run(`${nameOf(record)}-2`).code, 1);
    assert.deepEqual(fileFacts(), before);
  });

  test('a pairing file this build cannot read is left as it is and nothing is removed', () => {
    const record = device();
    seedPhoneState([record]);
    const text = `${JSON.stringify({ version: 1, devices: [record], pairingTokens: [], names: {} })}\n`;
    writeFileSync(phoneFilePath(), text, 'utf8');
    const result = run(nameOf(record));
    assert.equal(result.code, 1);
    assert.equal(result.err, 'The phone pairing file ~/.fsb/phone-auth.json could not be changed. Nothing was removed.\n');
    assert.equal(readFileSync(phoneFilePath(), 'utf8'), text);
    for (const needle of [record.deviceId, record.secret]) assert.equal(result.err.includes(needle), false);
    rmSync(dirname(phoneFilePath()), { recursive: true, force: true });
  });
});
