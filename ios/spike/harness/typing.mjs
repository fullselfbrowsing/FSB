// What S8 types, and the window that an answer belongs to. Typing.swift holds the same four texts, so that none crosses the
// socket, and M7 compares the checksums of the two.
import { createHash } from 'node:crypto';

/** Four texts of 40 characters each, as a reader counts them. All but the first are written in escapes. */
export const SCRIPTS = {
  ascii: 'The quick brown fox jumps over 12 dogs. ',
  accented: '\u00e9t\u00e9 \u00e0 la fran\u00e7aise, se\u00f1or M\u00fcller \u00e5\u00f8\u00e6\u00df o\u00f9',
  korean: '\uc548\ub155\ud558\uc138\uc694 \ubc18\uac11\uc2b5\ub2c8\ub2e4 \uc624\ub298\uc740 \ub0a0\uc528\uac00 '
    + '\uc88b\uc2b5\ub2c8\ub2e4 \uac10\uc0ac\ud569\ub2c8\ub2e4 \ub05d\ub9d0\uc744 \ub610 \ub9cc\ub098\uc694',
  // A flag, a hand with a skin tone, a family joined from three people, and 37 faces.
  emoji: `\u{1f1f0}\u{1f1f7}\u{1f44d}\u{1f3fd}\u{1f468}\u200d\u{1f469}\u200d\u{1f467}${'\u{1f600}'.repeat(37)}`,
};

/** The word for the secure field that the Mac looks for in the phone's log (D-22). It is no secret. */
export const markerText = (marker) => `FSBSPIKEMARK${marker}`;

/** The first 16 hex digits of the SHA-256 of a text in UTF-8. The fixture shows the same for what a field received. */
export const checksum = (text) => createHash('sha256').update(text, 'utf8').digest('hex').slice(0, 16);

/** Whether the checksums that a cell gives are those of its text by our own count, and `exact` says the same as they do. */
export function textFits({ script, marker, exact, got_checksum: got, expected_checksum: wanted }) {
  const text = script === 'marker' ? markerText(marker) : SCRIPTS[script];
  return text !== undefined && typeof got === 'string' && wanted === checksum(text) && exact === (got === wanted);
}

/** The window of S8 by the minutes since the last restart. The fault is reported to hide for a while after one. */
export function windowOf(minutes) {
  if (minutes === null || minutes === undefined) return 'unknown';
  if (minutes < 10) return 'early';
  return minutes > 30 ? 'late' : 'between';
}
