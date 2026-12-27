import './bridge-test-home.js';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { beforeEach, describe, test } from 'node:test';
import { browserKeyCandidates } from '../src/browser-routing.js';
import { forgetPairedPhone } from '../src/phone/forget-phone.js';
import { consumePairingToken, issuePairingToken } from '../src/phone/pair-qr.js';
import { endDeviceBinding, keepPhoneName, readPhonePairings, writeAgentCap } from '../src/phone/phone-auth.js';
import { notePhoneName } from '../src/phone/phone-name.js';
import { phoneFile, phoneFilePath, rewriteDevices, seedPhoneState, storedDevices, type DeviceRecord } from './phone-state.js';

// What a phone is called, and the file that keeps it. How it reaches
// list_browsers is in phone-list-browsers.test.ts.

const namesFile = (): string => join(dirname(phoneFilePath()), 'phone-names.json');
const keptNames = (): unknown => JSON.parse(readFileSync(namesFile(), 'utf8'));
const names = (): Array<string | undefined> => readPhonePairings().devices.map((device) => device.name);

function device(): DeviceRecord {
  return {
    deviceId: randomBytes(16).toString('base64url'),
    secret: randomBytes(32).toString('base64url'),
    expiresAt: Date.now() + 60_000,
  };
}

describe('what a phone is called', { concurrency: false }, () => {
  beforeEach(() => {
    rmSync(namesFile(), { force: true });
    seedPhoneState();
  });

  test('the name is kept beside the phone file, which stays one that server 1.0.0 reads', () => {
    const [first, second] = [device(), device()];
    seedPhoneState([first, second]);
    assert.equal(existsSync(namesFile()), false, 'nothing to keep, so there is no file');
    const before = readFileSync(phoneFilePath(), 'utf8');

    assert.equal(keepPhoneName(second.deviceId, 'Kitchen tablet'), true);
    assert.equal(readFileSync(phoneFilePath(), 'utf8'), before, 'the phone file is not written');
    assert.deepEqual(keptNames(), { version: 1, names: [{ deviceId: second.deviceId, name: 'Kitchen tablet' }] });
    assert.equal(statSync(namesFile()).mode & 0o777, 0o600);
    assert.deepEqual(names(), [undefined, 'Kitchen tablet']);

    // Another write of the phone file puts no name in it and keeps the one there is.
    writeAgentCap(4);
    for (const record of phoneFile()?.devices as object[]) assert.deepEqual(Object.keys(record), ['deviceId', 'secret', 'expiresAt']);
    assert.deepEqual(names(), [undefined, 'Kitchen tablet']);
    // Nor does the name reach what a caller is given with the secret.
    assert.deepEqual(storedDevices(), [first, second]);
  });

  test('a name is written once, and replaced when the phone has another', () => {
    const record = device();
    seedPhoneState([record]);
    assert.equal(keepPhoneName(record.deviceId, 'Pixel 8'), true);
    const { ino } = statSync(namesFile());
    assert.equal(keepPhoneName(record.deviceId, 'Pixel 8'), false);
    assert.equal(statSync(namesFile()).ino, ino, 'the same name writes nothing');
    assert.equal(keepPhoneName(record.deviceId, 'My phone'), true);
    assert.deepEqual(keptNames(), { version: 1, names: [{ deviceId: record.deviceId, name: 'My phone' }] });
  });

  test('a phone that is not paired here gets no name', () => {
    seedPhoneState([device()]);
    assert.equal(keepPhoneName(device().deviceId, 'A stranger'), false);
    assert.equal(existsSync(namesFile()), false);
  });

  test('the name goes from the disk with its pairing', () => {
    const [forgotten, staying, replaced] = [device(), device(), device()];
    seedPhoneState([forgotten, staying, replaced]);
    for (const [record, name] of [[forgotten, 'Forgotten'], [staying, 'Staying'], [replaced, 'Replaced']] as const) {
      keepPhoneName(record.deviceId, name);
    }
    assert.equal(forgetPairedPhone(browserKeyCandidates('android', null, forgotten.deviceId)[0]).ok, true);
    assert.equal(readFileSync(namesFile(), 'utf8').includes('Forgotten'), false);

    // A phone that ended its pairing keeps its name while it is listed, and loses it at the next pairing.
    const now = Date.now();
    endDeviceBinding(replaced.deviceId, 'owner_unpaired', now);
    assert.deepEqual(names(), ['Staying', 'Replaced']);
    const { token } = issuePairingToken({ now, dial: 'ws://127.0.0.1:7225' });
    assert.equal(consumePairingToken({ token, now, transport: 'hub' }).ok, true);
    assert.deepEqual(keptNames(), { version: 1, names: [{ deviceId: staying.deviceId, name: 'Staying' }] });

    rewriteDevices(() => []);
    assert.deepEqual(keptNames(), { version: 1, names: [] });
  });

  test('a file of names that cannot be read costs the names and nothing else', () => {
    const record = device();
    seedPhoneState([record]);
    const kept = { deviceId: record.deviceId, name: 'Pixel 8' };
    for (const text of ['{"version":1,', '[]', '{"version":1}', JSON.stringify({ names: [
      { ...kept, name: '' }, { ...kept, name: 'X'.repeat(65) }, { ...kept, name: 8 }, { name: 'Pixel 8' }, null,
    ] })]) {
      writeFileSync(namesFile(), text, 'utf8');
      assert.deepEqual(names(), [undefined], text);
      assert.deepEqual(storedDevices(), [record]);
    }
    // What a newer build adds is passed over, and the name is still read.
    writeFileSync(namesFile(), JSON.stringify({ version: 2, more: true, names: [null, { ...kept, icon: 'x' }] }), 'utf8');
    assert.deepEqual(names(), ['Pixel 8']);
  });

  test('a link in place of the file is not written through, and what is said about it names no phone', (t) => {
    const elsewhere = join(dirname(phoneFilePath()), 'elsewhere.json');
    writeFileSync(elsewhere, 'untouched', 'utf8');
    symlinkSync(elsewhere, namesFile());
    t.after(() => {
      rmSync(namesFile(), { force: true });
      rmSync(elsewhere, { force: true });
    });
    const said = t.mock.method(console, 'error', () => undefined);
    const record = device();
    seedPhoneState([record]);
    notePhoneName(record.deviceId, 'Pixel 8');
    assert.equal(readFileSync(elsewhere, 'utf8'), 'untouched');
    assert.deepEqual(names(), [undefined]);
    assert.equal(said.mock.callCount(), 1);
    const line = String(said.mock.calls[0].arguments[0]);
    assert.equal(line.includes(record.deviceId) || line.includes('Pixel 8'), false, line);
  });
});
