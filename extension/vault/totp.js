/**
 * One-time codes for FSB vault logins (RFC 6238 TOTP).
 *
 * Codes come from WebCrypto HMAC with SHA-1, SHA-256 or SHA-512, with 6 to 10
 * digits and any period up to a day, or as Steam Guard's five characters.
 *
 * An entry's settings are read from its fields the way KeePassXC reads them,
 * and in the same order:
 *   1. 'TOTP Settings' ("30;6", or "30;S" for Steam) with the key in
 *      'TOTP Seed', KeePassXC's older form;
 *   2. 'otp', holding an otpauth://totp/ URI or KeeOtp's
 *      "key=...&size=...&step=..." form;
 *   3. KeePass 2's 'TimeOtp-Secret-Base32', with 'TimeOtp-Algorithm'
 *      (HMAC-SHA-1, -256 or -512), 'TimeOtp-Length' and 'TimeOtp-Period'.
 * The first of these an entry has decides, and the forms are never mixed.
 *
 * keepassxc-cli 2.8.0 prints the same code for every form, except where FSB
 * gives what the site expects instead:
 *   - An empty field counts as absent; an empty 'TOTP Settings' leaves
 *     KeePassXC with no code.
 *   - Counter-based codes (HOTP) give no code; KeePassXC shows a time-based
 *     code for an otpauth://hotp/ URI.
 *   - Fewer than 6 digits, more than 10, or a period of 0 give no code;
 *     KeePassXC clamps them.
 *   - A secret whose length cannot come from whole bytes gives no code;
 *     KeePassXC still makes a code from it.
 *   - A Steam code always has five characters, whatever digits says;
 *     KeePassXC takes the length from digits (6 when absent). encoder=Steam
 *     is read without regard to case.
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

  const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  // Digits people type for the letters they resemble; base32 has no 0, 1 or 8.
  const BASE32_LOOKALIKES = { 0: 'O', 1: 'L', 8: 'B' };

  const WEBCRYPTO_HASH = Object.freeze({ SHA1: 'SHA-1', SHA256: 'SHA-256', SHA512: 'SHA-512' });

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

  function fieldText(fields, name) {
    if (!fields || typeof fields !== 'object') return '';
    let value;
    if (typeof fields.get === 'function' && typeof fields.has === 'function') {
      value = fields.get(name);
    } else if (Object.prototype.hasOwnProperty.call(fields, name)) {
      value = fields[name];
    }
    if (value && typeof value === 'object' && typeof value.getText === 'function') value = value.getText();
    if (typeof value !== 'string' || value.length > MAX_FIELD_LENGTH) return '';
    return value.trim();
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
    for (const raw of text.toUpperCase()) {
      if (raw === ' ' || raw === '\t' || raw === '\r' || raw === '\n' || raw === '-' || raw === '=') continue;
      const ch = BASE32_LOOKALIKES[raw] || raw;
      if (BASE32_ALPHABET.indexOf(ch) < 0) return null;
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

  function wholeNumber(value, fallback, min, max) {
    if (value === undefined || value === null || value === '') return fallback;
    const text = String(value).trim();
    if (!/^\d{1,6}$/.test(text)) return null;
    const number = Number(text);
    return number >= min && number <= max ? number : null;
  }

  /** "SHA256", "sha-256", "HMAC-SHA-256" -> "SHA256"; unknown names give null. */
  function normalizeAlgorithm(value) {
    if (value === undefined || value === null || String(value).trim() === '') return DEFAULT_ALGORITHM;
    const name = String(value).trim().toUpperCase().replace(/^HMAC-?/, '').replace(/-/g, '');
    return Object.prototype.hasOwnProperty.call(WEBCRYPTO_HASH, name) ? name : null;
  }

  /**
   * Validated settings, or null. A Steam code always has five characters and
   * a 30-second period.
   */
  function makeSettings(input) {
    if (!input || typeof input !== 'object') return null;
    const secret = normalizeSecret(input.secret);
    if (!secret) return null;
    const encoder = typeof input.encoder === 'string' && input.encoder.trim().toLowerCase() === STEAM ? STEAM : null;
    const algorithm = encoder ? DEFAULT_ALGORITHM : normalizeAlgorithm(input.algorithm);
    const digits = encoder ? STEAM_LENGTH : wholeNumber(input.digits, DEFAULT_DIGITS, MIN_DIGITS, MAX_DIGITS);
    const period = encoder ? STEAM_PERIOD : wholeNumber(input.period, DEFAULT_PERIOD, 1, MAX_PERIOD);
    if (!algorithm || digits === null || period === null) return null;
    return Object.freeze({ secret, algorithm, digits, period, encoder });
  }

  // Query strings of otpauth URIs and KeeOtp values. Names are matched
  // without regard to case; the first occurrence of a name wins.
  function parseQuery(query) {
    const params = Object.create(null);
    for (const part of String(query || '').split('&')) {
      if (!part) continue;
      const eq = part.indexOf('=');
      const name = decodeComponent(eq < 0 ? part : part.slice(0, eq)).trim().toLowerCase();
      if (!name || name in params) continue;
      params[name] = decodeComponent(eq < 0 ? '' : part.slice(eq + 1));
    }
    return params;
  }

  function decodeComponent(text) {
    try {
      return decodeURIComponent(text);
    } catch (_error) {
      return text;
    }
  }

  // otpauth://TYPE/LABEL?QUERY, matched with a pattern rather than new URL:
  // URL parsers have treated non-special schemes such as otpauth differently
  // across browser versions.
  const OTPAUTH_PATTERN = /^otpauth:\/\/([a-z0-9]+)\/([^?#]*)(?:\?([^#]*))?(?:#.*)?$/i;

  function parseOtpauthUri(value) {
    const match = OTPAUTH_PATTERN.exec(String(value || '').trim());
    if (!match || match[1].toLowerCase() !== 'totp') return null;
    const params = parseQuery(match[3]);
    return makeSettings({
      secret: params.secret,
      algorithm: params.algorithm,
      digits: params.digits,
      period: params.period,
      encoder: params.encoder,
    });
  }

  function parseKeeOtp(value) {
    const params = parseQuery(String(value || '').trim());
    if (!('key' in params)) return null;
    if (params.type && params.type.trim().toLowerCase() !== 'totp') return null;
    return makeSettings({
      secret: params.key,
      algorithm: params.otphashmode,
      digits: params.size,
      period: params.step,
    });
  }

  /** The 'otp' field: an otpauth URI or a KeeOtp value. */
  function parseOtpField(value) {
    const text = String(value || '').trim();
    if (/^otpauth:/i.test(text)) return parseOtpauthUri(text);
    return parseKeeOtp(text);
  }

  /** KeePassXC's older 'TOTP Settings' ("step;digits" or "step;S") with 'TOTP Seed'. */
  function parseLegacySettings(settings, seed) {
    const parts = String(settings || '').split(';').map((part) => part.trim());
    if (parts.length >= 2 && parts[1] === 'S') return makeSettings({ secret: seed, encoder: STEAM });
    if (parts.length >= 2) return makeSettings({ secret: seed, period: parts[0], digits: parts[1] });
    return makeSettings({ secret: seed });
  }

  function parseKeePass2(fields) {
    return makeSettings({
      secret: fieldText(fields, FIELDS.KEEPASS2_SECRET),
      algorithm: fieldText(fields, FIELDS.KEEPASS2_ALGORITHM),
      digits: fieldText(fields, FIELDS.KEEPASS2_LENGTH),
      period: fieldText(fields, FIELDS.KEEPASS2_PERIOD),
    });
  }

  /** The entry's one-time-code settings, in KeePassXC's order, or null. */
  function readSettings(fields) {
    const legacy = fieldText(fields, FIELDS.LEGACY_SETTINGS);
    if (legacy) return parseLegacySettings(legacy, fieldText(fields, FIELDS.LEGACY_SEED));
    const otp = fieldText(fields, FIELDS.OTP);
    if (otp) return parseOtpField(otp);
    if (fieldText(fields, FIELDS.KEEPASS2_SECRET)) return parseKeePass2(fields);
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
    else if (text.indexOf('=') >= 0 && /(^|&)\s*key\s*=/i.test(text)) settings = parseKeeOtp(text);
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
