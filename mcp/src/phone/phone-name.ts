// What a phone is called: the name its owner gave it in Android's settings, or
// its model. The app says it as `name` in device:auth, the first frame of
// every connection. The question list_browsers asks a phone would come too
// late: a phone that is locked or shows FSB's own screen refuses it, and one
// that is away is not asked at all.

import { keepPhoneName, MAX_PHONE_NAME_LENGTH } from './phone-auth.js';

// The C0 and C1 controls, the line and paragraph separators, and the
// bidirectional overrides. None belongs in a one-line name, and each can make
// text a phone sent read as something it is not.
const CONTROL_CHARACTERS = /[\u0000-\u001f\u007f-\u009f\u2028\u2029\u202a-\u202e\u2066-\u2069]/g;

// Every format character (zero-width spaces and joiners, the word joiner, the
// byte order mark, and the rest of the class) and the whole tag block, which
// can carry text a person does not see.
const FORMAT_CHARACTERS = /[\p{Cf}\u{E0000}-\u{E007F}]/gu;

/** A short one-line string a phone sent, or null when it is not one. */
export function shortText(value: unknown, max: number): string | null {
  if (typeof value !== 'string' || value.length > max) return null;
  const clean = value.replace(CONTROL_CHARACTERS, '').replace(FORMAT_CHARACTERS, '').trim();
  return clean ? clean : null;
}

/**
 * Keeps the name a phone signed in with. It is called with whatever the frame
 * of an authenticated phone held, and inside the socket's own callback, so it
 * never throws. An app from before the name sends none, and the name that is
 * kept stays.
 */
export function notePhoneName(deviceId: string, value: unknown): void {
  const name = shortText(value, MAX_PHONE_NAME_LENGTH);
  if (name === null) return;
  try {
    keepPhoneName(deviceId, name);
  } catch {
    console.error('[FSB MCP] What a phone is called could not be kept in ~/.fsb/phone-names.json');
  }
}
