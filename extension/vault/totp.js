/**
 * One-time codes for FSB vault logins (RFC 6238 TOTP).
 *
 * Codes come from WebCrypto HMAC with SHA-1, SHA-256 or SHA-512, with 6 to 10
 * digits and any period up to a day, or as Steam Guard's five characters.
 *
 * An entry's settings are read from its fields the way KeePassXC reads them,
 * and in the same order:
 *   1. 'TOTP Settings' ("30;6", or "30;S" for Steam) with the key in
 *      'TOTP Seed', KeePassXC's older form. Like KeePassXC, FSB reads an
 *      otpauth URI or a KeeOtp value found here as that form, without the
 *      seed, and an empty 'TOTP Settings' beside a 'TOTP Seed' as the
 *      default settings for that seed;
 *   2. 'otp', holding an otpauth://totp URI (with or without a label) or
 *      KeeOtp's "key=...&size=...&step=..." form;
 *   3. KeePass 2's 'TimeOtp-Secret-Base32', with 'TimeOtp-Algorithm',
 *      'TimeOtp-Length' and 'TimeOtp-Period'. Neither app reads KeePass 2's
 *      other secret encodings (TimeOtp-Secret, -Hex and -Base64).
 * The first of these an entry has decides, and the forms are never mixed.
 *
 * Against keepassxc-cli 2.8.0 (tests/vault-keepassxc-cli.test.js runs each
 * case below): when both apps show a code for an entry, it is the same code,
 * except for Steam. Stored values are read as they stand, without trimming
 * them first, as KeePassXC reads them: spaces at the end belong to the last
 * parameter, and an 'otp' value with whitespace before it gives no code in
 * either app. Where KeePassXC would read an entry differently from what the
 * entry says, FSB shows no code rather than a different one:
 *   - an algorithm KeePassXC does not know by that spelling. In every form
 *     (otpauth URIs, KeeOtp values and 'TimeOtp-Algorithm') it reads
 *     SHA256, SHA512, HMAC-SHA-256 and HMAC-SHA-512 in any case, compared
 *     after upper-casing and without trimming spaces; anything else is
 *     SHA-1 to it. So "SHA-256", "HMAC-SHA256", "MD5" and "SHA256 " give
 *     no code here, while spellings of SHA-1 agree and are read;
 *   - a parameter name in another case than KeePassXC's, or with spaces
 *     around it ("Secret=", "DIGITS=", "otphashmode=", " key="), which
 *     KeePassXC ignores;
 *   - an otpauth URI or KeeOtp value in 'TOTP Settings' with whitespace
 *     before it, or a KeeOtp value there with "KEY=" for "key=". KeePassXC
 *     reads these as "step;digits" and uses 'TOTP Seed' with the defaults;
 *   - counter-based codes (otpauth://hotp/, KeeOtp type=Hotp) and any
 *     otpauth type but totp, which KeePassXC computes as time-based;
 *   - fewer than 6 digits, more than 10, or a period of 0, which KeePassXC
 *     uses, clamps or reports as an error;
 *   - a number that is empty or is not plain digits. KeePassXC reads
 *     "digits=", a bare "digits", "60;" and ";8" as 0, and so uses 1 digit
 *     or a 1-second period. Its URL parser keeps a tab or line break in a
 *     URI or KeeOtp value percent-encoded, so "digits=8%09" is 0 to it as
 *     well. Spaces around a number agree in every form, and so do tabs and
 *     line breaks in 'TOTP Settings' and the TimeOtp fields. An empty
 *     TimeOtp field means the default in both apps; one that holds only
 *     whitespace is an error in KeePassXC;
 *   - a secret in a URI or KeeOtp value that holds a tab or line break,
 *     raw or percent-encoded. KeePassXC reads the escape's characters as
 *     part of the key ("%0A" adds "OA");
 *   - a secret holding any character but base32 letters (in either case),
 *     the digits 2 to 7, the lookalikes 0, 1 and 8, spaces, hyphens and
 *     '=' (and, outside URIs and KeeOtp values, tabs and line breaks).
 *     KeePassXC drops other characters, letters outside ASCII included,
 *     and computes a code from the rest ("JBSW9Y3DP" is "JBSWY3DP" to it);
 *   - a secret whose length cannot come from whole bytes, or none at all;
 *   - a field FSB cannot read (longer than 4096 characters, or not text),
 *     where KeePassXC would read it.
 * FSB shows a code in a few places where KeePassXC shows none: a field that
 * is empty or holds only whitespace counts as absent, so FSB goes on to the
 * next form where KeePassXC stops (an empty 'TOTP Settings' with no
 * 'TOTP Seed', or an empty 'otp' before TimeOtp fields).
 * Steam accepts only its own codes, so an entry whose encoder is steam (in
 * any case, with or without whitespace around it), or whose
 * 'TOTP Settings' is "step;S" with exactly "S", gets one: five characters,
 * SHA-1 and 30 seconds, whatever else it says. KeePassXC reads encoder=steam
 * only exactly so, and takes a URI's length (6 when absent), algorithm and
 * period from the URI.
 *
 * Fields are a plain object (or a Map) of field name to string. A value may
 * also be a kdbxweb ProtectedValue; its text is read with getText().
 *
 * New codes are written to 'otp' in the form KeePassXC writes:
 *   otpauth://totp/<title>:<user>?secret=<base32>&period=30&digits=6&issuer=<title>
 * with &algorithm=SHA256 or SHA512 when not SHA-1, and &encoder=steam for
 * Steam.
 *
 * Loads as a classic script (importScripts in the service worker, or a
 * <script> tag), where it sets self.FsbVaultTotp, and under Node's require.
 */
(function initFsbVaultTotp(root) {
  'use strict';

  const DEFAULT_ALGORITHM = 'SHA1';
  const DEFAULT_DIGITS = 6;
  const DEFAULT_PERIOD = 30;
  const MIN_DIGITS = 6;
  const MAX_DIGITS = 10;
  const MAX_PERIOD = 86400;
  // Long enough for any real secret (a 512-bit key is 103 characters).
  const MAX_SECRET_LENGTH = 1024;
  const MAX_FIELD_LENGTH = 4096;

  const STEAM = 'steam';
  const STEAM_ALPHABET = '23456789BCDFGHJKMNPQRTVWXY';
  const STEAM_LENGTH = 5;
  const STEAM_PERIOD = 30;

  // What KeePassXC's number reader (QString::toUInt) skips around the
  // digits. In a URI or KeeOtp value only spaces reach it as whitespace;
  // its URL parser keeps tabs and line breaks percent-encoded there.
  const ASCII_WHITESPACE_AROUND = /^[ \t\n\v\f\r]+|[ \t\n\v\f\r]+$/g;
  const SPACES_AROUND = /^ +| +$/g;
  const CONTROL_CHARACTER = /[\u0000-\u001f\u007f]/;

  const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  // Digits people type for the letters they resemble; base32 has no 0, 1 or 8.
  const BASE32_LOOKALIKES = { 0: 'O', 1: 'L', 8: 'B' };

  const WEBCRYPTO_HASH = Object.freeze({ SHA1: 'SHA-1', SHA256: 'SHA-256', SHA512: 'SHA-512' });

  // The values KeePassXC reads as SHA-256 and SHA-512 in every stored
  // form, compared after upper-casing (as its getHashTypeByName does) and
  // without trimming. It reads every other value as SHA-1.
  const KEEPASSXC_ALGORITHMS = Object.freeze({
    SHA256: 'SHA256', SHA512: 'SHA512', 'HMAC-SHA-256': 'SHA256', 'HMAC-SHA-512': 'SHA512',
  });

  // Parameter names KeePassXC reads, matched exactly.
  const OTPAUTH_PARAMS = Object.freeze(['secret', 'algorithm', 'digits', 'period', 'encoder']);
  const KEEOTP_PARAMS = Object.freeze(['key', 'size', 'step', 'otpHashMode', 'type']);

  const FIELDS = Object.freeze({
    LEGACY_SETTINGS: 'TOTP Settings',
    LEGACY_SEED: 'TOTP Seed',
    OTP: 'otp',
    KEEPASS2_SECRET: 'TimeOtp-Secret-Base32',
    KEEPASS2_ALGORITHM: 'TimeOtp-Algorithm',
    KEEPASS2_LENGTH: 'TimeOtp-Length',
    KEEPASS2_PERIOD: 'TimeOtp-Period',
  });

  // ---- Field access -------------------------------------------------------

  /**
   * A field's text as stored. Undefined when the entry has no such field,
   * and null when it has one FSB cannot read: not text, or longer than any
   * real setting.
   */
  function fieldRaw(fields, name) {
    if (!fields || typeof fields !== 'object') return undefined;
    let value;
    if (typeof fields.get === 'function' && typeof fields.has === 'function') {
      if (!fields.has(name)) return undefined;
      value = fields.get(name);
    } else if (Object.prototype.hasOwnProperty.call(fields, name)) {
      value = fields[name];
    } else {
      return undefined;
    }
    if (value === undefined || value === null) return undefined;
    if (typeof value === 'object' && typeof value.getText === 'function') value = value.getText();
    if (typeof value !== 'string' || value.length > MAX_FIELD_LENGTH) return null;
    return value;
  }

  // A field's text without whitespace around it; '' when it is absent or
  // cannot be read.
  function fieldText(fields, name) {
    const raw = fieldRaw(fields, name);
    return typeof raw === 'string' ? raw.trim() : '';
  }

  // True when the field has text other than whitespace.
  function hasText(raw) {
    return typeof raw === 'string' && raw.trim() !== '';
  }

  // ---- Base32 (RFC 4648) --------------------------------------------------

  /**
   * The canonical form of a base32 secret: upper case, without spaces,
   * hyphens or '=' padding. Returns null if anything else is in it, or if its
   * length cannot come from whole bytes.
   */
  function normalizeSecret(text) {
    if (typeof text !== 'string' || text.length > MAX_SECRET_LENGTH) return null;
    let out = '';
    for (const raw of text) {
      if (raw === ' ' || raw === '\t' || raw === '\r' || raw === '\n' || raw === '-' || raw === '=') continue;
      // Only a to z are upper-cased. JavaScript would also turn a dotless
      // i, a long s, a sharp s or a ligature into base32 letters, where
      // KeePassXC drops them.
      const upper = raw >= 'a' && raw <= 'z' ? raw.toUpperCase() : raw;
      const ch = BASE32_LOOKALIKES[upper] || upper;
      if (ch.length !== 1 || BASE32_ALPHABET.indexOf(ch) < 0) return null;
      out += ch;
    }
    if (!out) return null;
    // 8 characters carry 5 bytes; a last group of 1, 3 or 6 characters ends
    // part-way through a byte, so the secret was cut short or mistyped.
    const tail = out.length % 8;
    if (tail === 1 || tail === 3 || tail === 6) return null;
    return out;
  }

  function decodeBase32(text) {
    const clean = normalizeSecret(text);
    if (!clean) return null;
    const bytes = new Uint8Array(Math.floor((clean.length * 5) / 8));
    let buffer = 0;
    let bits = 0;
    let index = 0;
    for (const ch of clean) {
      buffer = (buffer << 5) | BASE32_ALPHABET.indexOf(ch);
      bits += 5;
      if (bits >= 8) {
        bits -= 8;
        bytes[index++] = (buffer >>> bits) & 0xff;
      }
      buffer &= (1 << bits) - 1;
    }
    return bytes;
  }

  /** Base32 without padding, as authenticator apps and KeePassXC accept. */
  function encodeBase32(bytes) {
    if (!bytes || typeof bytes.length !== 'number') return '';
    let out = '';
    let buffer = 0;
    let bits = 0;
    for (let i = 0; i < bytes.length; i += 1) {
      buffer = (buffer << 8) | (bytes[i] & 0xff);
      bits += 8;
      while (bits >= 5) {
        bits -= 5;
        out += BASE32_ALPHABET[(buffer >>> bits) & 31];
      }
      buffer &= (1 << bits) - 1;
    }
    if (bits > 0) out += BASE32_ALPHABET[(buffer << (5 - bits)) & 31];
    return out;
  }

  // ---- Settings -----------------------------------------------------------

  function digitsInRange(text, min, max) {
    if (!/^\d{1,6}$/.test(text)) return null;
    const number = Number(text);
    return number >= min && number <= max ? number : null;
  }

  // For settings FSB is handed directly: absent or empty means the default.
  function wholeNumber(value, fallback, min, max) {
    if (value === undefined || value === null || value === '') return fallback;
    return digitsInRange(String(value).trim(), min, max);
  }

  /**
   * A number in a stored form, or null. Undefined (the name is absent)
   * means the default. Anything else must be digits, with only the given
   * whitespace around them: KeePassXC reads an empty value or any other
   * text as 0.
   */
  function storedNumber(value, fallback, min, max, whitespaceAround) {
    if (value === undefined) return fallback;
    if (typeof value !== 'string') return null;
    return digitsInRange(value.replace(whitespaceAround, ''), min, max);
  }

  /**
   * A secret from a URI or KeeOtp value, or null if it holds a control
   * character, raw or percent-encoded. KeePassXC's URL parser keeps one
   * percent-encoded, and its base32 reader then takes the escape's
   * characters as part of the key.
   */
  function querySecret(value) {
    return typeof value === 'string' && !CONTROL_CHARACTER.test(value) ? value : null;
  }

  /**
   * "SHA256", "sha-256", "HMAC-SHA-256" -> "SHA256"; unknown names give null.
   * For settings FSB is handed directly; stored forms go through
   * storedAlgorithm.
   */
  function normalizeAlgorithm(value) {
    if (value === undefined || value === null || String(value).trim() === '') return DEFAULT_ALGORITHM;
    const name = String(value).trim().toUpperCase().replace(/^HMAC-?/, '').replace(/-/g, '');
    return Object.prototype.hasOwnProperty.call(WEBCRYPTO_HASH, name) ? name : null;
  }

  /**
   * An algorithm as a stored form names it, read as KeePassXC reads it.
   * Returns null for a value that KeePassXC reads as SHA-1 but that names
   * something else, so that the two apps never show different codes for
   * one entry.
   */
  function storedAlgorithm(value) {
    const text = typeof value === 'string' ? value : '';
    const upper = text.toUpperCase();
    if (Object.prototype.hasOwnProperty.call(KEEPASSXC_ALGORITHMS, upper)) return KEEPASSXC_ALGORITHMS[upper];
    return normalizeAlgorithm(text) === DEFAULT_ALGORITHM ? DEFAULT_ALGORITHM : null;
  }

  function isSteamEncoder(value) {
    return typeof value === 'string' && value.trim().toLowerCase() === STEAM;
  }

  /**
   * Validated settings, or null. A Steam code always has five characters and
   * a 30-second period.
   */
  function makeSettings(input) {
    if (!input || typeof input !== 'object') return null;
    const secret = normalizeSecret(input.secret);
    if (!secret) return null;
    const encoder = isSteamEncoder(input.encoder) ? STEAM : null;
    const algorithm = encoder ? DEFAULT_ALGORITHM : normalizeAlgorithm(input.algorithm);
    const digits = encoder ? STEAM_LENGTH : wholeNumber(input.digits, DEFAULT_DIGITS, MIN_DIGITS, MAX_DIGITS);
    const period = encoder ? STEAM_PERIOD : wholeNumber(input.period, DEFAULT_PERIOD, 1, MAX_PERIOD);
    if (!algorithm || digits === null || period === null) return null;
    return Object.freeze({ secret, algorithm, digits, period, encoder });
  }

  // Query strings of otpauth URIs and KeeOtp values, read as KeePassXC
  // reads them: names are matched exactly, and the first occurrence of a
  // name wins.
  function parseQuery(query) {
    const params = Object.create(null);
    for (const part of String(query || '').split('&')) {
      if (!part) continue;
      const eq = part.indexOf('=');
      const name = decodeComponent(eq < 0 ? part : part.slice(0, eq));
      if (!name || name in params) continue;
      params[name] = decodeComponent(eq < 0 ? '' : part.slice(eq + 1));
    }
    return params;
  }

  // True when a name differs from one KeePassXC reads only in case or
  // spaces ("Secret", "DIGITS"): KeePassXC would ignore what it says.
  function hasMisspelledName(params, known) {
    for (const name of Object.keys(params)) {
      const folded = name.trim().toLowerCase();
      for (const expected of known) {
        if (name !== expected && folded === expected.toLowerCase()) return true;
      }
    }
    return false;
  }

  function decodeComponent(text) {
    try {
      return decodeURIComponent(text);
    } catch (_error) {
      return text;
    }
  }

  // otpauth://TYPE[/LABEL][?QUERY][#FRAGMENT], matched with a pattern
  // rather than new URL: URL parsers have treated non-special schemes such
  // as otpauth differently across browser versions.
  const OTPAUTH_PATTERN = /^otpauth:\/\/([a-z0-9]+)(?:\/([^?#]*))?(?:\?([^#]*))?(?:#[\s\S]*)?$/i;

  function parseOtpauthUri(value) {
    const match = OTPAUTH_PATTERN.exec(String(value || ''));
    if (!match || match[1].toLowerCase() !== 'totp') return null;
    const params = parseQuery(match[3]);
    if (hasMisspelledName(params, OTPAUTH_PARAMS)) return null;
    const secret = querySecret(params.secret);
    // A Steam code is always SHA-1, five characters and 30 seconds, so
    // nothing else is read.
    if (isSteamEncoder(params.encoder)) return makeSettings({ secret, encoder: STEAM });
    const algorithm = storedAlgorithm(params.algorithm);
    const digits = storedNumber(params.digits, DEFAULT_DIGITS, MIN_DIGITS, MAX_DIGITS, SPACES_AROUND);
    const period = storedNumber(params.period, DEFAULT_PERIOD, 1, MAX_PERIOD, SPACES_AROUND);
    if (!algorithm || digits === null || period === null) return null;
    return makeSettings({ secret, algorithm, digits, period });
  }

  function isKeeOtpValue(text) {
    return 'key' in parseQuery(text);
  }

  function parseKeeOtp(value) {
    const params = parseQuery(String(value || ''));
    if (hasMisspelledName(params, KEEOTP_PARAMS) || !('key' in params)) return null;
    if (params.type && params.type.trim().toLowerCase() !== 'totp') return null;
    const algorithm = storedAlgorithm(params.otpHashMode);
    const digits = storedNumber(params.size, DEFAULT_DIGITS, MIN_DIGITS, MAX_DIGITS, SPACES_AROUND);
    const period = storedNumber(params.step, DEFAULT_PERIOD, 1, MAX_PERIOD, SPACES_AROUND);
    if (!algorithm || digits === null || period === null) return null;
    return makeSettings({ secret: querySecret(params.key), algorithm, digits, period });
  }

  /** The 'otp' field, as stored: an otpauth URI or a KeeOtp value. */
  function parseOtpField(value) {
    const text = String(value || '');
    if (/^otpauth:/i.test(text)) return parseOtpauthUri(text);
    return parseKeeOtp(text);
  }

  /**
   * KeePassXC's older 'TOTP Settings' ("step;digits" or "step;S"), as
   * stored, with 'TOTP Seed'. An otpauth URI or KeeOtp value there is read
   * as that form, and the seed is not used.
   */
  function parseLegacySettings(settings, seed) {
    const text = String(settings || '');
    if (/^otpauth:/i.test(text)) return parseOtpauthUri(text);
    if (isKeeOtpValue(text)) return parseKeeOtp(text);
    // KeePassXC knows those forms only as they stand. It reads
    // " otpauth://..." or "KEY=..." as "step;digits", which uses the seed
    // whatever the URI or key says, so FSB shows no code for them.
    if (/^otpauth:/i.test(text.trimStart()) || hasMisspelledName(parseQuery(text), ['key'])) return null;
    const parts = text.split(';');
    if (parts.length < 2) return makeSettings({ secret: seed });
    // Steam only for exactly "S": KeePassXC reads " S" as 0 digits.
    if (parts[1] === 'S') return makeSettings({ secret: seed, encoder: STEAM });
    const period = storedNumber(parts[0], null, 1, MAX_PERIOD, ASCII_WHITESPACE_AROUND);
    const digits = storedNumber(parts[1], null, MIN_DIGITS, MAX_DIGITS, ASCII_WHITESPACE_AROUND);
    if (period === null || digits === null) return null;
    return makeSettings({ secret: seed, period, digits });
  }

  function parseKeePass2(fields) {
    const algorithmText = fieldRaw(fields, FIELDS.KEEPASS2_ALGORITHM);
    const length = fieldRaw(fields, FIELDS.KEEPASS2_LENGTH);
    const period = fieldRaw(fields, FIELDS.KEEPASS2_PERIOD);
    if (algorithmText === null || length === null || period === null) return null;
    // KeePassXC does not trim the algorithm, so " HMAC-SHA-256" is SHA-1 to
    // it. It skips an empty length or period, and reads one that holds
    // only whitespace as 0.
    const algorithm = storedAlgorithm(algorithmText);
    const digits = storedNumber(length || undefined, DEFAULT_DIGITS, MIN_DIGITS, MAX_DIGITS, ASCII_WHITESPACE_AROUND);
    const step = storedNumber(period || undefined, DEFAULT_PERIOD, 1, MAX_PERIOD, ASCII_WHITESPACE_AROUND);
    if (!algorithm || digits === null || step === null) return null;
    return makeSettings({ secret: fieldText(fields, FIELDS.KEEPASS2_SECRET), algorithm, digits, period: step });
  }

  /**
   * The entry's one-time-code settings, in KeePassXC's order, or null. A
   * field FSB cannot read ends the search with no code, since KeePassXC
   * would read that field rather than the next one.
   */
  function readSettings(fields) {
    const legacy = fieldRaw(fields, FIELDS.LEGACY_SETTINGS);
    if (legacy !== undefined) {
      const seed = fieldRaw(fields, FIELDS.LEGACY_SEED);
      if (legacy === null || seed === null) return null;
      // KeePassXC reads an empty 'TOTP Settings' as the defaults for the
      // seed, even a seed of only spaces. FSB moves on to 'otp' only when
      // 'TOTP Settings' is blank and the seed absent or empty, where
      // KeePassXC shows no code.
      if (hasText(legacy) || (seed !== undefined && seed !== '')) {
        return parseLegacySettings(legacy, fieldText(fields, FIELDS.LEGACY_SEED));
      }
    }
    const otp = fieldRaw(fields, FIELDS.OTP);
    if (otp === null) return null;
    if (hasText(otp)) return parseOtpField(otp);
    const secret = fieldRaw(fields, FIELDS.KEEPASS2_SECRET);
    if (secret === null) return null;
    if (hasText(secret)) return parseKeePass2(fields);
    return null;
  }

  function hasOneTimeCode(fields) {
    return readSettings(fields) !== null;
  }

  // ---- Codes --------------------------------------------------------------

  function timeOf(options) {
    const time = options && options.time !== undefined ? Number(options.time) : Date.now();
    return Number.isFinite(time) && time >= 0 ? time : null;
  }

  /**
   * The code for these settings at options.time (milliseconds since the
   * epoch, default now), or null if the settings are not valid.
   */
  async function generate(settings, options) {
    const valid = makeSettings(settings);
    const time = timeOf(options);
    if (!valid || time === null) return null;
    const key = decodeBase32(valid.secret);
    if (!key || key.length === 0) return null;
    const subtle = root.crypto && root.crypto.subtle;
    if (!subtle) throw new Error('WebCrypto is not available');

    const counter = Math.floor(Math.floor(time / 1000) / valid.period);
    const message = new Uint8Array(8);
    const view = new DataView(message.buffer);
    view.setUint32(0, Math.floor(counter / 0x100000000));
    view.setUint32(4, counter >>> 0);

    const hmacKey = await subtle.importKey(
      'raw', key, { name: 'HMAC', hash: { name: WEBCRYPTO_HASH[valid.algorithm] } }, false, ['sign'],
    );
    const mac = new Uint8Array(await subtle.sign('HMAC', hmacKey, message));
    const offset = mac[mac.length - 1] & 0x0f;
    let binary = ((mac[offset] & 0x7f) << 24)
      | (mac[offset + 1] << 16)
      | (mac[offset + 2] << 8)
      | mac[offset + 3];

    if (valid.encoder === STEAM) {
      let code = '';
      for (let i = 0; i < STEAM_LENGTH; i += 1) {
        code += STEAM_ALPHABET[binary % STEAM_ALPHABET.length];
        binary = Math.floor(binary / STEAM_ALPHABET.length);
      }
      return code;
    }
    return String(binary % (10 ** valid.digits)).padStart(valid.digits, '0');
  }

  /** The entry's current code, or null when it has none. */
  async function codeForFields(fields, options) {
    const settings = readSettings(fields);
    return settings ? generate(settings, options) : null;
  }

  /** Seconds until the code for these settings changes. */
  function secondsRemaining(settings, options) {
    const valid = makeSettings(settings);
    const time = timeOf(options);
    if (!valid || time === null) return null;
    return valid.period - (Math.floor(time / 1000) % valid.period);
  }

  // ---- Writing ------------------------------------------------------------

  // Percent-encodes everything but RFC 3986's unreserved characters, as
  // KeePassXC does for the label and issuer.
  function encodeLabelPart(text) {
    return encodeURIComponent(text).replace(/[!'()*]/g, (ch) => '%' + ch.charCodeAt(0).toString(16).toUpperCase());
  }

  /** The 'otp' value for these settings, in KeePassXC's form, or null. */
  function buildOtpUri(settings, labels) {
    const valid = makeSettings(settings);
    if (!valid) return null;
    const title = labels && typeof labels.title === 'string' && labels.title.trim() ? labels.title.trim() : 'FSB';
    const user = labels && typeof labels.username === 'string' && labels.username.trim() ? labels.username.trim() : 'none';
    const issuer = encodeLabelPart(title);
    let uri = 'otpauth://totp/' + issuer + ':' + encodeLabelPart(user)
      + '?secret=' + valid.secret
      + '&period=' + valid.period
      + '&digits=' + valid.digits
      + '&issuer=' + issuer;
    if (valid.algorithm !== DEFAULT_ALGORITHM) uri += '&algorithm=' + valid.algorithm;
    if (valid.encoder === STEAM) uri += '&encoder=' + STEAM;
    return uri;
  }

  /**
   * What a person typed or pasted as a one-time-code key (a base32 secret,
   * an otpauth://totp/ URI or a KeeOtp value) as the 'otp' value to store,
   * or null if it is none of those.
   */
  function otpFieldFromInput(input, labels) {
    const text = typeof input === 'string' ? input.trim() : '';
    if (!text || text.length > MAX_FIELD_LENGTH) return null;
    let settings;
    if (/^otpauth:/i.test(text)) settings = parseOtpauthUri(text);
    else if (/(^|&)\s*key\s*=/i.test(text)) settings = parseKeeOtp(text);
    else settings = makeSettings({ secret: text });
    return settings ? buildOtpUri(settings, labels) : null;
  }

  const api = Object.freeze({
    FIELDS,
    STEAM_ALPHABET,
    normalizeSecret,
    decodeBase32,
    encodeBase32,
    normalizeAlgorithm,
    makeSettings,
    parseOtpauthUri,
    parseKeeOtp,
    parseOtpField,
    parseLegacySettings,
    parseKeePass2,
    readSettings,
    hasOneTimeCode,
    generate,
    codeForFields,
    secondsRemaining,
    buildOtpUri,
    otpFieldFromInput,
  });

  root.FsbVaultTotp = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : self);
