import { CABLE_PORT, CABLE_REVERSE, PHONE_LOOPBACK_PORT } from './lan-address.js';

/**
 * The line a process writes to stderr the first time a phone comes in on the
 * hub port itself.
 *
 * Nothing this build runs points a tunnel at the hub port: the cable goes to
 * the cable listener (CABLE_REVERSE). Earlier builds of this tree ran
 * `adb reverse tcp:7225 tcp:7225`, and that mapping outlives an upgrade for as
 * long as the phone stays plugged in and the adb server runs. Everything keeps
 * working over it, because the hub port still takes a phone's device:auth and
 * device:pair, so nothing else would tell the user. Meanwhile any app on the
 * phone can dial its own port 7225 and reach the hub. The line says so, and
 * what moves the cable.
 *
 * It names the hub's port and the fixed adb arguments, and nothing that came
 * from a phone: no secret, no pairing code, and no device id.
 */
export function hubPortPhoneLine(hubPort: number): string {
  return `[FSB Bridge] A phone came in on the hub port ${hubPort}, through a cable mapping `
    + `an earlier build set up (adb reverse tcp:${PHONE_LOOPBACK_PORT} tcp:${hubPort}). `
    + `Any app on that phone can reach this port. To move the cable to port ${CABLE_PORT}, `
    + `run pair_phone with mode usb, or install --phone: the new adb ${CABLE_REVERSE.join(' ')} `
    + 'replaces the old mapping.';
}

let written = false;

/**
 * Write hubPortPhoneLine to stderr once in this process, however many phones
 * come in on the hub port and whichever bridge they come to. True when this
 * call wrote it.
 */
export function noteHubPortPhone(hubPort: number): boolean {
  if (written) return false;
  written = true;
  console.error(hubPortPhoneLine(hubPort));
  return true;
}

/** For tests: the next phone on the hub port writes the line again. */
export function resetHubPortPhoneNotice(): void {
  written = false;
}
