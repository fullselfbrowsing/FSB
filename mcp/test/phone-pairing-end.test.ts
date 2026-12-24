import './bridge-test-home.js';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { beforeEach, describe, test } from 'node:test';
import { browserKeyCandidates } from '../src/browser-routing.js';
import { mapFSBError } from '../src/errors.js';
import { consumePairingToken, issuePairingToken } from '../src/phone/pair-qr.js';
import {
  PAIRING_END_FRAME,
  awayPhoneHint,
  notePairingEnd,
  nothingAttachedNext,
  parsePairingEnd,
  phoneAwayReason,
  phoneAwayWords,
  phoneLeftResult,
} from '../src/phone/pairing-end.js';
import {
  EXPIRED_BINDING_GRACE_MS,
  PAIRING_END_REASONS,
  endDeviceBinding,
  readPhonePairings,
  type PairingEndReason,
} from '../src/phone/phone-auth.js';
import {
  phoneFile,
  phoneFilePath,
  rewriteDevices,
  seedPhoneState,
  storedDevices,
  type DeviceRecord,
} from './phone-state.js';

// The owner unpairs the phone or presses Kill, or one
// of the app's safety stops does the same, and the agent is told what happened
// and that the phone has to pair again. Here: the frame, what the pairing file
// keeps, and every sentence the agent reads. The bridge's half is in
// phone-slot.test.ts and phone-relay.test.ts, the list's in
// phone-list-browsers.test.ts.

const KOTLIN = new URL(
  '../../android/app/src/main/java/com/fullselfbrowsing/phone/bridge/PairingEnd.kt',
  import.meta.url,
);
const SIXTY_DAYS_MS = 60 * 24 * 60 * 60 * 1000;
/** Words that send an agent looking for a browser's fault. None is ever said of a phone. */
const BROWSER_ADVICE = /extension|Chrome|Edge|Brave|content script/i;

function device(overrides: Partial<DeviceRecord> = {}): DeviceRecord {
  return {
    deviceId: randomBytes(16).toString('base64url'),
    secret: randomBytes(32).toString('base64url'),
    expiresAt: Date.now() + SIXTY_DAYS_MS,
    ...overrides,
  };
}

function ended(endedBy: PairingEndReason, at = Date.now()): DeviceRecord {
  return device({ endedBy, expiresAt: at });
}

function keyOf(record: DeviceRecord): string {
  return browserKeyCandidates('android', null, record.deviceId)[0];
}

function textOf(result: Record<string, unknown>): string {
  const mapped = mapFSBError(result);
  assert.equal(mapped.isError, true);
  return mapped.content[0].text;
}

function notConnected(record: DeviceRecord | string, extra: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    success: false,
    error: 'browser_not_connected',
    code: 'BROWSER_NOT_CONNECTED',
    errorCode: 'BROWSER_NOT_CONNECTED',
    browser: typeof record === 'string' ? record : keyOf(record),
    connectedBrowsers: [],
    ...extra,
  };
}

describe('a phone that ended its own pairing', { concurrency: false }, () => {
  beforeEach(() => seedPhoneState());

  test('the frame is taken only in exactly the phone\'s shape', () => {
    assert.equal(PAIRING_END_FRAME, 'device:unpaired');
    for (const reason of PAIRING_END_REASONS) {
      assert.deepEqual(parsePairingEnd({ reason, at: 5 }), { reason, at: 5 });
      assert.deepEqual(parsePairingEnd({ at: 5, reason }), { reason, at: 5 }, 'in any order');
    }
    for (const refused of [
      null, undefined, 'owner_unpaired', [], ['owner_unpaired', 5], {},
      { reason: 'owner_unpaired' },
      { at: 5 },
      { reason: 'owner_unpaired', at: 5, extra: true },
      { reason: 'bridge_lost', at: 5 },
      { reason: 'toString', at: 5 },
      { reason: ['owner_unpaired'], at: 5 },
      { reason: 'owner_unpaired', at: '5' },
      { reason: 'owner_unpaired', at: 0 },
      { reason: 'owner_unpaired', at: Number.NaN },
      { reason: 'owner_unpaired', at: Number.POSITIVE_INFINITY },
    ]) {
      assert.equal(parsePairingEnd(refused), null, JSON.stringify(refused));
    }
  });

  test('the reasons and the frame are the ones the app sends', () => {
    const source = readFileSync(KOTLIN, 'utf8');
    const sent = [...source.matchAll(/^\s+[A-Z_]+\("([a-z_]+)"\)[,;]/gm)].map((match) => match[1]);
    assert.deepEqual(sent.sort(), [...PAIRING_END_REASONS].sort());
    assert.ok(source.includes(`"${PAIRING_END_FRAME}"`));
  });

  test('ending a binding runs it out now, keeps the reason, and leaves every other one alone', () => {
    const leaving = device();
    const staying = device();
    seedPhoneState([leaving, staying]);
    const now = Date.now();

    assert.equal(endDeviceBinding(leaving.deviceId, 'owner_unpaired', now), true);
    assert.deepEqual(storedDevices(), [{ ...leaving, expiresAt: now, endedBy: 'owner_unpaired' }, staying]);
    // The list's reader gives the reason, and still no secret.
    assert.deepEqual(readPhonePairings().devices, [
      { deviceId: leaving.deviceId, expiresAt: now, endedBy: 'owner_unpaired' },
      { deviceId: staying.deviceId, expiresAt: staying.expiresAt },
    ]);

    // The first word stands, and a phone that is not stored is not added.
    assert.equal(endDeviceBinding(leaving.deviceId, 'locked', now + 1), false);
    assert.equal(endDeviceBinding(device().deviceId, 'locked', now + 1), false);
    assert.equal(storedDevices()[0].endedBy, 'owner_unpaired');
    assert.equal(storedDevices()[0].expiresAt, now);

    // A binding with no end of its own ends the same way.
    const open: DeviceRecord = { deviceId: device().deviceId, secret: device().secret };
    seedPhoneState([open]);
    assert.equal(endDeviceBinding(open.deviceId, 'owner_stopped', now), true);
    assert.deepEqual(storedDevices(), [{ ...open, expiresAt: now, endedBy: 'owner_stopped' }]);
  });

  test('an ended binding is dropped a day later, by the next write', () => {
    const now = Date.now();
    seedPhoneState([ended('owner_unpaired', now - EXPIRED_BINDING_GRACE_MS - 1), ended('locked', now - 1_000)]);
    rewriteDevices((devices) => devices);
    assert.deepEqual(storedDevices().map((record) => record.endedBy), ['locked']);
  });

  test('a new pairing drops the ones a phone ended, and no other', () => {
    const now = Date.now();
    const unpaired = ended('owner_unpaired', now);
    const killed = ended('owner_stopped', now);
    const away = device();
    const ranOut = device({ expiresAt: now - 1_000 });
    seedPhoneState([unpaired, away, killed, ranOut]);

    // A code that does not pair drops nothing.
    assert.equal(consumePairingToken({ token: 'not-a-token', now, transport: 'hub' }).ok, false);
    assert.equal(storedDevices().length, 4);

    const { token } = issuePairingToken({ now, dial: 'ws://127.0.0.1:7225' });
    assert.equal(storedDevices().length, 4, 'a code that is only shown drops nothing');
    const paired = consumePairingToken({ token, now, transport: 'hub' });
    assert.equal(paired.ok, true);
    if (!paired.ok) return;
    assert.deepEqual(storedDevices().map((record) => record.deviceId), [away.deviceId, ranOut.deviceId, paired.deviceId]);
  });

  // Server 1.0.0 is published and may run beside this one. It reads the phone
  // file only when every binding has these keys and no other, and takes any
  // other file for one that holds no phone, so it must never see a reason.
  const KEYS_OF_1_0_0 = ['deviceId', 'secret', 'expiresAt'];
  const endingsFile = (): string => join(dirname(phoneFilePath()), 'phone-endings.json');
  const keptEndings = (): unknown => JSON.parse(readFileSync(endingsFile(), 'utf8'));
  const bindingsOnDisk = (): Array<Record<string, unknown>> => phoneFile()?.devices as Array<Record<string, unknown>>;

  test('the phone file stays one that server 1.0.0 reads, and the reason is kept beside it', () => {
    rmSync(endingsFile(), { force: true });
    const leaving = device();
    const staying = device();
    seedPhoneState([leaving, staying]);
    assert.equal(existsSync(endingsFile()), false, 'nothing to keep, so there is no file');

    const now = Date.now();
    endDeviceBinding(leaving.deviceId, 'owner_unpaired', now);
    for (const record of bindingsOnDisk()) assert.deepEqual(Object.keys(record), KEYS_OF_1_0_0);
    assert.equal(bindingsOnDisk()[0].expiresAt, now, 'to server 1.0.0 the binding has run out');
    assert.deepEqual(keptEndings(), {
      version: 1,
      endings: [{ deviceId: leaving.deviceId, expiresAt: now, endedBy: 'owner_unpaired' }],
    });
    assert.equal(statSync(endingsFile()).mode & 0o777, 0o600);
    assert.equal(readFileSync(endingsFile(), 'utf8').includes(leaving.secret), false, 'no secret goes with it');

    // Pairing again drops the ended binding, and its reason with it.
    const { token } = issuePairingToken({ now, dial: 'ws://127.0.0.1:7225' });
    assert.equal(storedDevices()[0].endedBy, 'owner_unpaired', 'another write keeps it');
    assert.equal(consumePairingToken({ token, now, transport: 'hub' }).ok, true);
    assert.deepEqual(keptEndings(), { version: 1, endings: [] });
  });

  test('a reason is taken only for the binding it was written for', () => {
    const now = Date.now();
    const record = device();
    seedPhoneState([record]);
    endDeviceBinding(record.deviceId, 'locked', now);
    const file = phoneFile() as { devices: DeviceRecord[] };

    // Server 1.0.0 writes the file back as it read it: the reason still fits.
    writeFileSync(phoneFilePath(), JSON.stringify(file), 'utf8');
    assert.equal(storedDevices()[0].endedBy, 'locked');
    // The same device with another end is another binding, and is not over.
    writeFileSync(phoneFilePath(), JSON.stringify({ ...file, devices: [record] }), 'utf8');
    assert.deepEqual(storedDevices(), [record]);
  });

  test('a file of reasons that cannot be read costs the reason and not the ending', () => {
    const now = Date.now();
    const record = device();
    seedPhoneState([record]);
    endDeviceBinding(record.deviceId, 'locked', now);
    const kept = { deviceId: record.deviceId, expiresAt: now, endedBy: 'locked' };
    const ranOut = [{ ...record, expiresAt: now }];
    for (const text of ['{"version":1,', '[]', '{"version":1}', JSON.stringify({ endings: [{ ...kept, endedBy: 'bridge_lost' }] })]) {
      writeFileSync(endingsFile(), text, 'utf8');
      assert.deepEqual(storedDevices(), ranOut, text);
    }
    // What a newer build adds is passed over, and what this one knows is still read.
    writeFileSync(endingsFile(), JSON.stringify({
      version: 2, more: true, endings: [null, { ...kept, endedBy: 'new_reason' }, { ...kept, name: 'x' }],
    }), 'utf8');
    assert.equal(storedDevices()[0].endedBy, 'locked');
  });

  test('a link in place of the file of reasons is not written through, and the pairing still ends', (t) => {
    const elsewhere = join(dirname(phoneFilePath()), 'elsewhere.json');
    writeFileSync(elsewhere, 'untouched', 'utf8');
    rmSync(endingsFile(), { force: true });
    symlinkSync(elsewhere, endingsFile());
    t.after(() => {
      rmSync(endingsFile(), { force: true });
      rmSync(elsewhere, { force: true });
    });
    const said = t.mock.method(console, 'error', () => undefined);
    const now = Date.now();
    const record = device();
    seedPhoneState([record]);
    assert.equal(endDeviceBinding(record.deviceId, 'locked', now), true);
    assert.deepEqual(storedDevices(), [{ ...record, expiresAt: now }]);
    assert.equal(readFileSync(elsewhere, 'utf8'), 'untouched');
    assert.equal(said.mock.callCount(), 1);
    assert.equal(String(said.mock.calls[0].arguments[0]).includes(record.deviceId), false);
  });

  test('a reason an unreleased build left in the binding is read, and moved by the next write', () => {
    const now = Date.now();
    const over = ended('owner_stopped', now);
    const away = device();
    seedPhoneState([]);
    writeFileSync(phoneFilePath(), JSON.stringify({ version: 1, devices: [over, away], pairingTokens: [] }), 'utf8');
    assert.deepEqual(storedDevices(), [over, away]);
    issuePairingToken({ now, dial: 'ws://127.0.0.1:7225' });
    for (const record of bindingsOnDisk()) assert.deepEqual(Object.keys(record), KEYS_OF_1_0_0);
    assert.deepEqual(storedDevices(), [over, away]);
  });

  test('a malformed frame ends nothing', () => {
    const record = device();
    seedPhoneState([record]);
    assert.equal(notePairingEnd(record.deviceId, { reason: 'bridge_lost', at: 1 }), false);
    assert.equal(notePairingEnd(record.deviceId, null), false);
    assert.deepEqual(storedDevices(), [record]);
    // The clock is this computer's. The phone's `at` is not stored.
    const now = Date.now();
    assert.equal(notePairingEnd(record.deviceId, { reason: 'locked', at: 1 }, now), true);
    assert.deepEqual(storedDevices(), [{ ...record, expiresAt: now, endedBy: 'locked' }]);
  });

  test('every reason says the pairing is over, that nothing is to be diagnosed, and names pair_phone', () => {
    const now = Date.now();
    const said = new Set<string>();
    for (const reason of PAIRING_END_REASONS) {
      const { why, next } = phoneAwayWords({ deviceId: 'x', expiresAt: now, endedBy: reason }, now);
      assert.match(why, /The owner unpaired this phone|ended the pairing/, reason);
      assert.match(why, /will not reconnect/, reason);
      assert.match(next, /^Do not diagnose the connection and do not retry\./, reason);
      assert.match(next, /Tell the user/, reason);
      assert.match(next, /pair_phone/, reason);
      // A stop turned FSB off in Accessibility. Unpair did not.
      assert.equal(/Accessibility/.test(why) && /Accessibility/.test(next), reason !== 'owner_unpaired', reason);
      assert.doesNotMatch(`${why} ${next}`, BROWSER_ADVICE, reason);
      said.add(why);
      assert.equal(
        phoneAwayReason({ deviceId: 'x', expiresAt: now, endedBy: reason }, now),
        reason === 'owner_unpaired' ? 'unpaired_on_phone' : 'stopped_on_phone',
      );
    }
    assert.equal(said.size, PAIRING_END_REASONS.length, 'no two reasons read the same');
  });

  test('a call to a phone that is away never gets a browser\'s advice, whatever is known of the phone', () => {
    const away = device();
    const ranOut = device({ expiresAt: Date.now() - 1_000 });
    const over = PAIRING_END_REASONS.map((reason) => ended(reason));
    seedPhoneState([away, ranOut, ...over]);

    for (const record of [away, ranOut, ...over, device()]) {
      const text = textOf(notConnected(record));
      assert.ok(text.startsWith('Detected: Phone not connected\n'), text);
      assert.ok(text.includes(`"${keyOf(record)}"`), text);
      assert.ok(text.includes('It was not sent to another browser.'), text);
      assert.match(text, /\nNext action: .*pair_phone/, text);
      assert.doesNotMatch(text, BROWSER_ADVICE, text);
      assert.doesNotMatch(text, /mayHaveExecuted/, text);
      // A name, never the device id or the secret.
      assert.equal(text.includes(record.deviceId), false);
      assert.equal(text.includes(record.secret), false);
    }
    assert.match(textOf(notConnected(over[0])), /The owner unpaired this phone in the FSB app\. It will not reconnect\./);
    assert.match(textOf(notConnected(over[1])), /The owner pressed Kill on the phone\./);
    assert.match(textOf(notConnected(ranOut)), /Its pairing ran out/);
    // One the phone said nothing about is not promised back.
    assert.match(textOf(notConnected(away)), /If the owner unpaired it or pressed Kill in the FSB app, it will not/);
    // One that is not stored any more: the phone may have paired again, under a new name.
    assert.match(textOf(notConnected(device())), /A phone that pairs again gets a new name\..*\nNext action: Call list_browsers/);
  });

  test('a call the phone was sent and never answered says it may have run', () => {
    const record = ended('owner_stopped');
    seedPhoneState([record]);
    const text = textOf(notConnected(record, { outcome: 'unknown', mayHaveExecuted: true }));
    assert.match(text, /left before it answered this call, so the call may have run there or not\. The owner pressed Kill/);
    assert.doesNotMatch(text, /It was not sent/);
    const tail = text.slice(text.indexOf('\n\n') + 2);
    assert.deepEqual(JSON.parse(tail), { errorCode: 'BROWSER_NOT_CONNECTED', outcome: 'unknown', mayHaveExecuted: true });
  });

  test('the browsers that are connected are offered as a choice, not as where the call went', () => {
    const record = ended('owner_unpaired');
    seedPhoneState([record]);
    const text = textOf(notConnected(record, { connectedBrowsers: ['chrome-0000aaaa', keyOf(record)] }));
    assert.match(text, /To work in a connected one instead, call open_tab or list_tabs with browser set to "chrome-0000aaaa"\.$/);
  });

  test('the kind alone means the phone that left last, or the only one there is', () => {
    const now = Date.now();
    const earlier = ended('owner_unpaired', now - 5_000);
    const last = ended('owner_stopped', now - 1_000);
    const away = device();
    seedPhoneState([earlier, last, away]);
    assert.match(textOf(notConnected('android')), new RegExp(`"${keyOf(last)}".*pressed Kill`));
    seedPhoneState([away]);
    assert.match(textOf(notConnected('android')), new RegExp(`"${keyOf(away)}"`));
    seedPhoneState([away, device()]);
    assert.match(textOf(notConnected('android')), /No paired phone is connected\.\nNext action: Call list_browsers/);
    seedPhoneState();
    assert.match(textOf(notConnected('android')), /No phone is paired with this computer\.\nNext action: .*pair_phone/);
  });

  test('a browser that is away keeps its own words', () => {
    seedPhoneState([ended('owner_unpaired')]);
    for (const extra of [{}, { outcome: 'unknown', mayHaveExecuted: true }]) {
      const text = textOf(notConnected('chrome-0000aaaa', extra));
      assert.doesNotMatch(text, /Phone not connected|pair_phone/, text);
    }
    assert.equal(awayPhoneHint('chrome-0000aaaa', true), null);
    assert.equal(awayPhoneHint(null, false), null);
  });

  test('with nothing attached at all, the phone that left is named before the browser\'s advice', () => {
    const forBrowser = 'Open Chrome/Edge/Brave with FSB enabled, then retry.';
    const nothing = { success: false, error: 'extension_not_connected' };
    // No phone was ever paired: the browser's advice, word for word.
    assert.equal(nothingAttachedNext(forBrowser), forBrowser);
    assert.ok(textOf(nothing).includes(`Next action: ${forBrowser}`));

    const record = ended('owner_unpaired');
    seedPhoneState([device(), record]);
    const text = textOf(nothing);
    const phoneAt = text.indexOf(`If this work is on the phone "${keyOf(record)}": The owner unpaired this phone`);
    assert.ok(phoneAt > 0, text);
    assert.ok(text.indexOf('pair_phone') > phoneAt, text);
    assert.ok(text.indexOf(`If it is in a browser: ${forBrowser}`) > phoneAt, text);

    // A phone that said nothing is pointed at, and nothing is claimed about it.
    seedPhoneState([device()]);
    assert.match(textOf(nothing), /no paired phone is connected\. Call list_browsers, whose `otherDevices` says why/);
  });

  test('a trigger that waits keeps its own recovery for a phone that only dropped, and not for one that left', () => {
    const away = device();
    const over = ended('owner_unpaired');
    seedPhoneState([away, over]);
    const dropped = new Error('Extension disconnected');
    // Null is thrown again by the caller, and the trigger's recovery waits for that throw.
    assert.equal(phoneLeftResult(keyOf(away), 'mcp:trigger', dropped), null);
    for (const [record, type] of [[over, 'mcp:trigger'], [device(), 'mcp:trigger'], [away, 'mcp:get-dom'], [over, 'mcp:get-dom']] as const) {
      const result = phoneLeftResult(keyOf(record), type, dropped);
      assert.equal(result?.errorCode, 'BROWSER_NOT_CONNECTED', type);
      assert.equal(result?.browser, keyOf(record));
      assert.equal(result?.mayHaveExecuted, true);
      assert.equal(result?.outcome, 'unknown');
    }
    // One that was refused before it was sent ran nowhere.
    const refused = Object.assign(new Error('browser_not_connected'), {
      code: 'BROWSER_NOT_CONNECTED', browser: keyOf(over), connectedBrowsers: ['chrome-0000aaaa'],
    });
    const unsent = phoneLeftResult(keyOf(over), 'mcp:get-dom', refused);
    assert.equal(Object.hasOwn(unsent ?? {}, 'mayHaveExecuted'), false);
    assert.deepEqual(unsent?.connectedBrowsers, ['chrome-0000aaaa']);
    // Anything else, and any browser's own disconnect, is the caller's to throw.
    assert.equal(phoneLeftResult(keyOf(over), 'mcp:get-dom', new Error('MCP bridge request timed out')), null);
    assert.equal(phoneLeftResult('chrome-0000aaaa', 'mcp:get-dom', dropped), null);
    assert.equal(phoneLeftResult(null, 'mcp:get-dom', dropped), null);
  });
});
