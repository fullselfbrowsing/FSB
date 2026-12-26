// `pair --phone --forget <name>`: removes one stored phone pairing by the name
// list_browsers shows for it, android- and the start of its device id. The
// phone has to pair again before it can be used. A phone that is connected
// under that pairing is closed at its next send, as for any pairing that ends.
// What is printed names the pairing by that name only: never its secret and
// never its whole device id.

import { BROWSER_KEY_PATTERN, browserKeyStems } from '../browser-routing.js';
import { updatePhoneAuthState } from './phone-auth.js';

export type ForgetPhoneResult =
  | { ok: true; name: string }
  | { ok: false; reason: 'not-a-name' | 'not-stored' | 'more-than-one' | 'not-written' };

/** Whether a stored device is known by this name: its id at one of the lengths a name shows. */
function isNamed(deviceId: string, name: string): boolean {
  return browserKeyStems('android', null, deviceId).includes(name);
}

/** Removes the one stored pairing known by `name`. Nothing is written unless exactly one is. */
export function forgetPairedPhone(name: unknown): ForgetPhoneResult {
  if (typeof name !== 'string' || !name.startsWith('android-') || !BROWSER_KEY_PATTERN.test(name)) {
    return { ok: false, reason: 'not-a-name' };
  }
  let outcome: ForgetPhoneResult = { ok: false, reason: 'not-stored' };
  try {
    // Decided on what is read under the file's lock. A file this build cannot
    // read is refused there, and is not taken for one that holds no pairing.
    updatePhoneAuthState((state) => {
      const matches = state.devices.filter((record) => isNamed(record.deviceId, name));
      if (matches.length !== 1) {
        outcome = { ok: false, reason: matches.length === 0 ? 'not-stored' : 'more-than-one' };
        return null;
      }
      outcome = { ok: true, name };
      return { ...state, devices: state.devices.filter((record) => record !== matches[0]) };
    });
  } catch {
    return { ok: false, reason: 'not-written' };
  }
  return outcome;
}

/**
 * The command: one line on stdout when a pairing was removed, one line on
 * stderr when none was, and the exit status. A name that is not one is echoed
 * back only when it has the shape of a name.
 */
export function runForgetPhone(
  name: unknown,
  out: (line: string) => void,
  err: (line: string) => void,
): number {
  const result = forgetPairedPhone(name);
  if (result.ok) {
    out(`Removed the phone pairing ${result.name}. That phone has to pair again before it can be used.\n`);
    return 0;
  }
  switch (result.reason) {
    case 'not-a-name':
      err('--forget takes the id list_browsers shows for a phone, for example android-1a2b3c4d.\n');
      return 2;
    case 'not-stored':
      err(`No phone pairing is stored under ${name as string}. list_browsers shows the id of each paired phone.\n`);
      return 1;
    case 'more-than-one':
      err(`More than one phone pairing is stored under ${name as string}. Nothing was removed.\n`);
      return 1;
    default:
      err('The phone pairing file ~/.fsb/phone-auth.json could not be changed. Nothing was removed.\n');
      return 1;
  }
}
