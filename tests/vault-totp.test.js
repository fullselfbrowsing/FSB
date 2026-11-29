'use strict';

/**
 * One-time codes for FSB vault logins (extension/vault/totp.js).
 *
 *   1. RFC 6238 Appendix B: every SHA-1, SHA-256 and SHA-512 vector.
 *   2. The same vectors read from each form KeePassXC reads: otpauth URIs,
 *      KeeOtp values, 'TOTP Settings' with 'TOTP Seed', and KeePass 2's
 *      TimeOtp-* fields.
 *   3. Precedence between those forms, as KeePassXC applies it, including
 *      'TOTP Settings' that hold another form or are empty.
 *   4. Steam Guard codes, against a code keepassxc-cli 2.8.0 printed and
 *      against node:crypto.
 *   5. RFC 4648 Base32, tolerant of lower case, spaces and missing padding.
 *   6. Parameter bounds, defaults, and HOTP giving no code; algorithm
 *      spellings and parameter names KeePassXC reads differently giving no
 *      code.
 *   7. Period boundaries and the seconds left on a code.
 *   8. The otpauth URI FSB writes, in KeePassXC's form, and its round trip.
 *   9. Field access through objects, Maps and ProtectedValue-like values.
 *  10. The module loads as a classic script in a service-worker-shaped
 *      context and computes codes there.
 *
 * Run: node tests/vault-totp.test.js
 */

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const { createServiceWorkerContext, runInServiceWorker } = require('./helpers/vault-sw-context');

const ROOT = path.join(__dirname, '..');
const MODULE_PATH = path.join(ROOT, 'extension', 'vault', 'totp.js');
const totp = require(MODULE_PATH);

let passed = 0;
let failed = 0;

function check(cond, msg) {
  if (cond) {
    passed++;
    console.log('  PASS:', msg);
  } else {
    failed++;
    console.error('  FAIL:', msg);
  }
}

function equal(actual, expected, msg) {
  const same = JSON.stringify(actual) === JSON.stringify(expected);
  check(same, same ? msg : `${msg} (expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)})`);
}

const base32 = (ascii) => totp.encodeBase32(Buffer.from(ascii, 'ascii'));

// RFC 6238 Appendix B. Each algorithm has its own seed, the ASCII digits
// repeated to the hash's output length.
const RFC_SEEDS = Object.freeze({
  SHA1: base32('12345678901234567890'),
  SHA256: base32('12345678901234567890123456789012'),
  SHA512: base32('1234567890123456789012345678901234567890123456789012345678901234'),
});
const RFC_VECTORS = Object.freeze([
  [59, { SHA1: '94287082', SHA256: '46119246', SHA512: '90693936' }],
  [1111111109, { SHA1: '07081804', SHA256: '68084774', SHA512: '25091201' }],
  [1111111111, { SHA1: '14050471', SHA256: '67062674', SHA512: '99943326' }],
  [1234567890, { SHA1: '89005924', SHA256: '91819424', SHA512: '93441116' }],
  [2000000000, { SHA1: '69279037', SHA256: '90698825', SHA512: '38618901' }],
  [20000000000, { SHA1: '65353130', SHA256: '77737706', SHA512: '47863826' }],
]);

const SECRET_A = 'JBSWY3DPEHPK3PXP';
const SECRET_B = RFC_SEEDS.SHA1;
const SECRET_C = 'MFRGGZDFMZTWQ2LKNNWG23TPOBYXE43UOV3HO6DZPJQWEY3E';
const KEEPASS2_ALGORITHMS = Object.freeze({ SHA1: 'HMAC-SHA-1', SHA256: 'HMAC-SHA-256', SHA512: 'HMAC-SHA-512' });
const KEEOTP_ALGORITHMS = Object.freeze({ SHA1: 'Sha1', SHA256: 'Sha256', SHA512: 'Sha512' });

const at = (seconds) => ({ time: seconds * 1000 });

async function checkRfcVectors() {
  console.log('\n--- RFC 6238 Appendix B ---');
  for (const [seconds, codes] of RFC_VECTORS) {
    for (const algorithm of ['SHA1', 'SHA256', 'SHA512']) {
      const code = await totp.generate({ secret: RFC_SEEDS[algorithm], algorithm, digits: 8, period: 30 }, at(seconds));
      equal(code, codes[algorithm], `${algorithm} at T=${seconds}`);
    }
  }
}

async function checkStoredForms() {
  console.log('\n--- the vectors read from every stored form ---');
  for (const [seconds, codes] of RFC_VECTORS) {
    for (const algorithm of ['SHA1', 'SHA256', 'SHA512']) {
      const secret = RFC_SEEDS[algorithm];
      const expected = codes[algorithm];
      const algorithmParam = algorithm === 'SHA1' ? '' : `&algorithm=${algorithm}`;
      equal(await totp.codeForFields({ otp: `otpauth://totp/RFC:test?secret=${secret}&period=30&digits=8&issuer=RFC${algorithmParam}` }, at(seconds)),
        expected, `otpauth URI, ${algorithm}, T=${seconds}`);
      equal(await totp.codeForFields({ otp: `key=${secret}&size=8&step=30&otpHashMode=${KEEOTP_ALGORITHMS[algorithm]}` }, at(seconds)),
        expected, `KeeOtp value, ${algorithm}, T=${seconds}`);
      equal(await totp.codeForFields({
        'TimeOtp-Secret-Base32': secret,
        'TimeOtp-Algorithm': KEEPASS2_ALGORITHMS[algorithm],
        'TimeOtp-Length': '8',
        'TimeOtp-Period': '30',
      }, at(seconds)), expected, `KeePass 2 TimeOtp fields, ${algorithm}, T=${seconds}`);
    }
    // The older form has no algorithm setting: always SHA-1.
    equal(await totp.codeForFields({ 'TOTP Settings': '30;8', 'TOTP Seed': RFC_SEEDS.SHA1 }, at(seconds)),
      codes.SHA1, `'TOTP Settings' 30;8 with 'TOTP Seed', T=${seconds}`);
  }

  const settings = totp.readSettings({ otp: `otpauth://totp/A:b?secret=${SECRET_C}&period=60&digits=7&issuer=A&algorithm=SHA512` });
  equal(settings, { secret: SECRET_C, algorithm: 'SHA512', digits: 7, period: 60, encoder: null }, 'readSettings returns the parsed settings');
  check(Object.isFrozen(settings), 'settings objects are frozen');
  equal(totp.readSettings({ 'TOTP Settings': '45;7', 'TOTP Seed': SECRET_A }),
    { secret: SECRET_A, algorithm: 'SHA1', digits: 7, period: 45, encoder: null }, "'TOTP Settings' gives period then digits");
  equal(totp.readSettings({ 'TOTP Settings': '30', 'TOTP Seed': SECRET_A }),
    { secret: SECRET_A, algorithm: 'SHA1', digits: 6, period: 30, encoder: null }, "'TOTP Settings' without digits keeps the defaults");
  equal(totp.readSettings({ 'TimeOtp-Secret-Base32': SECRET_A }),
    { secret: SECRET_A, algorithm: 'SHA1', digits: 6, period: 30, encoder: null }, 'TimeOtp fields default to SHA-1, 6 digits, 30 seconds');
  check(totp.hasOneTimeCode({ otp: `otpauth://totp/A?secret=${SECRET_A}` }), 'hasOneTimeCode is true for an otp URI');
  check(!totp.hasOneTimeCode({ Title: 'x', Password: 'y' }), 'hasOneTimeCode is false without one');
  check(!totp.hasOneTimeCode(null) && !totp.hasOneTimeCode(undefined), 'hasOneTimeCode is false without fields');
}

async function checkPrecedence() {
  console.log('\n--- precedence, as KeePassXC reads it ---');
  const now = at(1795912110);
  const legacy = await totp.generate({ secret: SECRET_A }, now);
  const otp = await totp.generate({ secret: SECRET_B }, now);
  const keepass2 = await totp.generate({ secret: SECRET_C }, now);
  check(new Set([legacy, otp, keepass2]).size === 3, 'the three secrets give three different codes');

  equal(await totp.codeForFields({
    'TOTP Settings': '30;6', 'TOTP Seed': SECRET_A,
    otp: `otpauth://totp/A?secret=${SECRET_B}`,
    'TimeOtp-Secret-Base32': SECRET_C,
  }, now), legacy, "'TOTP Settings' comes first");
  equal(await totp.codeForFields({
    otp: `otpauth://totp/A?secret=${SECRET_B}`,
    'TimeOtp-Secret-Base32': SECRET_C,
  }, now), otp, "'otp' comes before the TimeOtp fields");
  equal(await totp.codeForFields({ 'TimeOtp-Secret-Base32': SECRET_C }, now), keepass2, 'the TimeOtp fields come last');
  equal(await totp.codeForFields({ 'TOTP Settings': '  ', otp: `otpauth://totp/A?secret=${SECRET_B}` }, now), otp,
    'an empty field counts as absent');
  equal(await totp.codeForFields({ 'TOTP Settings': '30;6', otp: `otpauth://totp/A?secret=${SECRET_B}` }, now), null,
    "'TOTP Settings' without a 'TOTP Seed' gives no code; the forms are never mixed");
  equal(await totp.codeForFields({
    otp: `otpauth://hotp/A?secret=${SECRET_B}&counter=0`,
    'TimeOtp-Secret-Base32': SECRET_C,
  }, now), null, "an HOTP 'otp' gives no code, and the TimeOtp fields are not used instead");

  // KeePassXC reads 'TOTP Settings' with the same parser as 'otp'.
  equal(await totp.codeForFields({ 'TOTP Settings': `otpauth://totp/T:u?secret=${SECRET_B}`, 'TOTP Seed': SECRET_A }, now), otp,
    "an otpauth URI in 'TOTP Settings' is read as one, and the seed is not used");
  equal(await totp.codeForFields({ 'TOTP Settings': `OTPAUTH://totp/T:u?secret=${SECRET_B}&digits=8`, 'TOTP Seed': SECRET_A }, now),
    await totp.generate({ secret: SECRET_B, digits: 8 }, now), 'with its own settings, whatever the case of its scheme');
  equal(await totp.codeForFields({ 'TOTP Settings': `key=${SECRET_B}`, 'TOTP Seed': SECRET_A }, now), otp, 'and so is a KeeOtp value');
  equal(await totp.codeForFields({ 'TOTP Settings': `key=${SECRET_B}` }, now), otp, 'which needs no seed');
  equal(await totp.codeForFields({ 'TOTP Settings': 'otpauth://totp/T:u?digits=8', 'TOTP Seed': SECRET_A }, now), null,
    'a URI there without a secret gives no code; the seed does not stand in');
  equal(await totp.codeForFields({ 'TOTP Settings': `KEY=${SECRET_B}`, 'TOTP Seed': SECRET_A }, now), legacy,
    "a value that is not KeeOtp to KeePassXC is read as 'step;digits', giving the defaults for the seed");
  equal(await totp.codeForFields({ 'TOTP Settings': '', 'TOTP Seed': SECRET_A, otp: `otpauth://totp/A?secret=${SECRET_B}` }, now), legacy,
    "an empty 'TOTP Settings' beside a seed means the default settings, as in KeePassXC");
  equal(await totp.codeForFields(new Map([['TOTP Settings', { getText: () => '' }], ['TOTP Seed', SECRET_A]]), now), legacy,
    'in a Map of ProtectedValues too');
  equal(await totp.codeForFields({ 'TOTP Seed': SECRET_A }, now), null, "a 'TOTP Seed' without 'TOTP Settings' gives no code");
  equal(await totp.codeForFields({ otp: '', 'TimeOtp-Secret-Base32': SECRET_C }, now), keepass2, "an empty 'otp' counts as absent");
}

// Steam Guard codes, computed independently with node:crypto.
function steamOracle(secretBase32, seconds) {
  const key = Buffer.from(totp.decodeBase32(secretBase32));
  const message = Buffer.alloc(8);
  message.writeBigUInt64BE(BigInt(Math.floor(seconds / 30)));
  const mac = crypto.createHmac('sha1', key).update(message).digest();
  const offset = mac[mac.length - 1] & 0x0f;
  let value = mac.readUInt32BE(offset) & 0x7fffffff;
  let code = '';
  for (let i = 0; i < 5; i++) {
    code += '23456789BCDFGHJKMNPQRTVWXY'[value % 26];
    value = Math.floor(value / 26);
  }
  return code;
}

async function checkSteam() {
  console.log('\n--- Steam Guard ---');
  // keepassxc-cli 2.8.0 `show -t` printed 6RPK6 for this secret (the RFC
  // SHA-1 seed) with encoder=steam, and 10056780 for its 8-digit SHA-1
  // code, during the 30-second window that starts at 1795912110.
  const window = at(1795912110);
  equal(await totp.generate({ secret: SECRET_B, encoder: 'steam' }, window), '6RPK6', 'matches the code keepassxc-cli printed');
  equal(await totp.generate({ secret: SECRET_B, digits: 8 }, window), '10056780', 'and the SHA-1 code it printed for the same window');
  equal(await totp.generate({ secret: SECRET_B, encoder: 'steam' }, at(1795912139)), '6RPK6', 'the same code until the window ends');

  for (const [seconds] of RFC_VECTORS) {
    equal(await totp.generate({ secret: SECRET_B, encoder: 'steam' }, at(seconds)), steamOracle(SECRET_B, seconds),
      `matches node:crypto at T=${seconds}`);
  }
  const forms = [
    { 'TOTP Settings': '30;S', 'TOTP Seed': SECRET_B },
    { 'TOTP Settings': '60;S', 'TOTP Seed': SECRET_B },
    { otp: `otpauth://totp/Steam:jane?secret=${SECRET_B}&period=30&digits=5&issuer=Steam&encoder=steam` },
    { otp: `otpauth://totp/Steam:jane?secret=${SECRET_B}&issuer=Steam&encoder=Steam` },
    { otp: `otpauth://totp/Steam:jane?secret=${SECRET_B}&digits=6&encoder=steam` },
  ];
  for (const fields of forms) {
    equal(await totp.codeForFields(fields, window), '6RPK6', `Steam from ${JSON.stringify(fields)}`);
  }
  equal(totp.readSettings(forms[4]), { secret: SECRET_B, algorithm: 'SHA1', digits: 5, period: 30, encoder: 'steam' },
    'a Steam code always has five characters and a 30-second period');
  equal(await totp.codeForFields({ otp: `otpauth://totp/Steam:jane?secret=${SECRET_B}&issuer=Steam` }, window), '10056780'.slice(2),
    'an issuer of Steam alone does not make a Steam code, as in KeePassXC');
  for (const extra of ['&encoder=STEAM', '&encoder=steam&period=60', '&encoder=steam&algorithm=SHA-256', '&encoder=steam&algorithm=SHA512']) {
    equal(await totp.codeForFields({ otp: `otpauth://totp/Steam:jane?secret=${SECRET_B}${extra}` }, window), '6RPK6',
      `${extra} still gives Steam's code`);
  }

  let alphabetOnly = true;
  for (let seconds = 0; seconds < 30 * 200; seconds += 30) {
    const code = await totp.generate({ secret: SECRET_A, encoder: 'steam' }, at(1700000000 + seconds));
    if (!/^[23456789BCDFGHJKMNPQRTVWXY]{5}$/.test(code)) alphabetOnly = false;
  }
  check(alphabetOnly, 'two hundred Steam codes use only the Steam alphabet');
  equal(totp.STEAM_ALPHABET, '23456789BCDFGHJKMNPQRTVWXY', 'the Steam alphabet');
}

function checkBase32() {
  console.log('\n--- RFC 4648 Base32 ---');
  // RFC 4648 section 10.
  const vectors = [['f', 'MY======'], ['fo', 'MZXQ===='], ['foo', 'MZXW6==='], ['foob', 'MZXW6YQ='], ['fooba', 'MZXW6YTB'], ['foobar', 'MZXW6YTBOI======']];
  for (const [plain, encoded] of vectors) {
    equal(totp.encodeBase32(Buffer.from(plain)), encoded.replace(/=+$/, ''), `encodes "${plain}" without padding`);
    equal(Buffer.from(totp.decodeBase32(encoded)).toString(), plain, `decodes ${encoded}`);
    equal(Buffer.from(totp.decodeBase32(encoded.replace(/=+$/, ''))).toString(), plain, `decodes ${encoded} without padding`);
    equal(Buffer.from(totp.decodeBase32(encoded.toLowerCase())).toString(), plain, `decodes ${encoded} in lower case`);
  }
  const canonical = Buffer.from(totp.decodeBase32(SECRET_A)).toString('hex');
  for (const variant of ['jbswy3dpehpk3pxp', 'JBSW Y3DP EHPK 3PXP', 'jbsw-y3dp-ehpk-3pxp', ' JBSWY3DPEHPK3PXP\n', 'JBSWY3DPEHPK3PXP====']) {
    equal(Buffer.from(totp.decodeBase32(variant)).toString('hex'), canonical, `${JSON.stringify(variant)} decodes like ${SECRET_A}`);
  }
  equal(totp.normalizeSecret('jbsw y3dp ehpk 3pxp'), SECRET_A, 'normalizeSecret gives the canonical form');
  // KeePassXC reads these digits as the letters they resemble.
  equal(totp.normalizeSecret('JBSWY3DPEHPK3PXP0018'), 'JBSWY3DPEHPK3PXPOOLB', '0, 1 and 8 read as O, L and B');
  for (const bad of ['', '   ', 'JBSWY3DP!', 'JBSWY3D9', 'A', 'ABC', 'ABCDEF', 'JBSWY3DPEHPK3PXPA', null, 42]) {
    equal(totp.decodeBase32(bad), null, `${JSON.stringify(bad)} is not a usable secret`);
  }
  equal(totp.normalizeSecret('A'.repeat(1025)), null, 'an oversized secret is refused');
  let roundTrips = true;
  for (let length = 1; length <= 40; length++) {
    const bytes = crypto.randomBytes(length);
    const back = totp.decodeBase32(totp.encodeBase32(bytes));
    if (!back || Buffer.compare(Buffer.from(back), bytes) !== 0) roundTrips = false;
  }
  check(roundTrips, 'random secrets of 1 to 40 bytes survive encode and decode');
}

async function checkParameters() {
  console.log('\n--- parameters and HOTP ---');
  const uri = (query) => `otpauth://totp/A:b?secret=${SECRET_A}${query}`;
  equal(totp.parseOtpField(uri('')), { secret: SECRET_A, algorithm: 'SHA1', digits: 6, period: 30, encoder: null },
    'an otpauth URI with only a secret takes SHA-1, 6 digits and 30 seconds');
  for (const digits of [6, 7, 8, 9, 10]) {
    const code = await totp.codeForFields({ otp: uri(`&digits=${digits}`) }, at(1795912110));
    check(typeof code === 'string' && new RegExp(`^\\d{${digits}}$`).test(code), `${digits} digits give a ${digits}-digit code`);
  }
  for (const query of ['&digits=5', '&digits=11', '&digits=abc', '&period=0', '&period=86401', '&period=-30', '&algorithm=MD5']) {
    equal(totp.parseOtpField(uri(query)), null, `${query} gives no code`);
  }

  // Algorithms in otpauth URIs and KeeOtp values: KeePassXC knows SHA256
  // and SHA512 in any case and reads everything else as SHA-1. A spelling
  // it would misread gives no code, so the two apps never disagree.
  for (const [name, expected] of [['SHA256', 'SHA256'], ['sha256', 'SHA256'], ['Sha512', 'SHA512'], ['SHA1', 'SHA1'],
    ['sha1', 'SHA1'], ['SHA-1', 'SHA1'], ['HMAC-SHA1', 'SHA1'], ['', 'SHA1']]) {
    const settings = totp.parseOtpField(uri(`&algorithm=${name}`));
    equal(settings && settings.algorithm, expected, `algorithm=${name} reads as ${expected}`);
  }
  for (const name of ['SHA-256', 'sha-512', 'HMAC-SHA256', 'HMAC-SHA-512', 'SHA384', '%20SHA256', 'SHA256%20']) {
    equal(totp.parseOtpField(uri(`&algorithm=${name}`)), null, `algorithm=${name}, which KeePassXC reads as SHA-1, gives no code`);
  }
  equal(totp.parseOtpField(`key=${SECRET_C}&otpHashMode=SHA512`).algorithm, 'SHA512', 'KeeOtp otpHashMode in capitals');
  for (const value of [`key=${SECRET_A}&otpHashMode=SHA-256`, `key=${SECRET_A}&otpHashMode=Md5`]) {
    equal(totp.parseOtpField(value), null, `${value} gives no code`);
  }

  // Parameter names: KeePassXC matches them exactly and ignores the rest.
  equal(totp.parseOtpField(`OTPAUTH://TOTP/A?algorithm=SHA256&secret=${SECRET_A}&digits=8#label`),
    { secret: SECRET_A, algorithm: 'SHA256', digits: 8, period: 30, encoder: null },
    'scheme and type are read without regard to case, parameters in any order, before a fragment');
  for (const query of [`Secret=${SECRET_A}`, `secret=${SECRET_A}&DIGITS=8`, `secret=${SECRET_A}&ALGORITHM=SHA256`,
    `secret=${SECRET_A}&Period=60`, `secret=${SECRET_A}&Encoder=steam`, `secret=${SECRET_A}&%20digits=8`, `secret=${SECRET_A}&Secret=${SECRET_B}`]) {
    equal(totp.parseOtpField(`otpauth://totp/A?${query}`), null, `${query}: a name KeePassXC would ignore gives no code`);
  }
  equal(totp.parseOtpField(`otpauth://totp/A?secret=${SECRET_A}&Issuer=X&IMAGE=y`).secret, SECRET_A,
    'names that do not change the code may take any case');
  for (const value of [`KEY=${SECRET_A}`, `key=${SECRET_A}&Size=8`, `key=${SECRET_A}&STEP=60`, `key=${SECRET_A}&otphashmode=Sha256`,
    `key=${SECRET_A}&Type=Hotp`]) {
    equal(totp.parseOtpField(value), null, `KeeOtp ${value}: a name KeePassXC would ignore gives no code`);
  }

  // Labels are optional, as KeePassXC reads them.
  equal(totp.parseOtpField(`otpauth://totp?secret=${SECRET_A}&digits=8`),
    { secret: SECRET_A, algorithm: 'SHA1', digits: 8, period: 30, encoder: null }, 'an otpauth URI without a label is read');
  equal(totp.parseOtpField(`otpauth://totp/?secret=${SECRET_A}`).secret, SECRET_A, 'and one with an empty label');
  equal(totp.parseOtpField(`otpauth:totp?secret=${SECRET_A}`), null, 'but not one without the two slashes');
  equal(totp.parseOtpField(`otpauth://totpx?secret=${SECRET_A}`), null, 'nor another type');
  equal(totp.parseOtpField(uri('&period=86400')).period, 86400, 'a period of a day is allowed');
  equal(totp.parseOtpField(uri('&period=90')).period, 90, 'any period in range is allowed');
  for (const [name, expected] of [['SHA256', 'SHA256'], ['sha256', 'SHA256'], ['SHA-512', 'SHA512'], ['HMAC-SHA-256', 'SHA256'], ['Sha1', 'SHA1'], ['', 'SHA1']]) {
    equal(totp.normalizeAlgorithm(name), expected, `algorithm "${name}" reads as ${expected}`);
  }
  equal(totp.parseOtpField('otpauth://totp/ACME%20Co:jane%40example.com?issuer=ACME%20Co&secret=jbsw%20y3dp%20ehpk%203pxp'),
    { secret: SECRET_A, algorithm: 'SHA1', digits: 6, period: 30, encoder: null }, 'percent-encoded labels and secrets are read');
  equal(totp.parseOtpField('otpauth://totp/A?secret=%E0%A4%A&digits=6'), null, 'a malformed percent escape is not a secret');
  equal(totp.parseOtpField(uri('&secret=GEZDGNBVGY3TQOJQ')).secret, SECRET_A, 'the first secret parameter wins');

  equal(totp.parseOtpField(`otpauth://hotp/A:b?secret=${SECRET_A}&counter=3`), null, 'otpauth://hotp/ gives no code');
  equal(totp.parseOtpField(`key=${SECRET_A}&type=Hotp&counter=3`), null, 'a KeeOtp HOTP value gives no code');
  equal(totp.parseOtpField(`key=${SECRET_A}&type=Totp`).secret, SECRET_A, 'a KeeOtp value marked Totp is read');
  equal(totp.readSettings({ 'HmacOtp-Secret-Base32': SECRET_A }), null, "KeePass 2's HOTP fields give no code");
  equal(totp.readSettings({ otp: SECRET_A }), null, "a bare secret in 'otp' gives no code, as in KeePassXC");
  equal(totp.readSettings({ otp: `https://example.com/?secret=${SECRET_A}` }), null, 'a web URL in otp gives no code');
  equal(totp.readSettings({ otp: 'otpauth://totp/A?issuer=A' }), null, 'an otpauth URI without a secret gives no code');
  equal(totp.readSettings({ 'TimeOtp-Secret-Base32': SECRET_A, 'TimeOtp-Algorithm': 'HMAC-SHA-384' }), null,
    'an unsupported TimeOtp algorithm gives no code');
  // KeePassXC reads HMAC-SHA-256, HMAC-SHA-512, SHA256 and SHA512 here in
  // any case, untrimmed, and everything else as SHA-1.
  for (const [name, expected] of [['HMAC-SHA-256', 'SHA256'], ['hmac-sha-512', 'SHA512'], ['SHA256', 'SHA256'], ['Sha512', 'SHA512'],
    ['HMAC-SHA-1', 'SHA1'], ['HMAC-SHA1', 'SHA1'], ['   ', 'SHA1'], ['', 'SHA1']]) {
    const settings = totp.readSettings({ 'TimeOtp-Secret-Base32': SECRET_A, 'TimeOtp-Algorithm': name });
    equal(settings && settings.algorithm, expected, `TimeOtp-Algorithm ${JSON.stringify(name)} reads as ${expected}`);
  }
  for (const name of ['SHA-256', 'HMAC-SHA256', 'HMAC-SHA512', ' HMAC-SHA-256 ', 'MD5']) {
    equal(totp.readSettings({ 'TimeOtp-Secret-Base32': SECRET_A, 'TimeOtp-Algorithm': name }), null,
      `TimeOtp-Algorithm ${JSON.stringify(name)}, which KeePassXC reads as SHA-1, gives no code`);
  }
  for (const name of ['TimeOtp-Secret', 'TimeOtp-Secret-Hex', 'TimeOtp-Secret-Base64']) {
    equal(totp.readSettings({ [name]: SECRET_A }), null, `${name} is not read, as in KeePassXC`);
  }
  equal(await totp.generate({ secret: 'not base32!' }, at(59)), null, 'generate refuses an invalid secret');
  equal(await totp.generate(null, at(59)), null, 'generate refuses missing settings');
}

async function checkTime() {
  console.log('\n--- period boundaries ---');
  const settings = { secret: SECRET_A };
  const start = 1795912110;
  const first = await totp.generate(settings, at(start));
  equal(await totp.generate(settings, { time: start * 1000 + 29999 }), first, 'the code holds for the whole 30-second window');
  check(await totp.generate(settings, at(start + 30)) !== first, 'and changes when the next window starts');
  const minute = 1795912080; // a multiple of 60
  equal(await totp.generate({ secret: SECRET_A, period: 60 }, at(minute + 30)), await totp.generate({ secret: SECRET_A, period: 60 }, at(minute)),
    'a 60-second period holds across a 30-second boundary inside its window');
  check(await totp.generate({ secret: SECRET_A, period: 60 }, at(minute + 60)) !== await totp.generate({ secret: SECRET_A, period: 60 }, at(minute)),
    'and changes after 60 seconds');
  equal(totp.secondsRemaining(settings, at(start)), 30, '30 seconds remain at the start of a window');
  equal(totp.secondsRemaining(settings, { time: start * 1000 + 29500 }), 1, 'one second remains just before the end');
  equal(totp.secondsRemaining({ secret: SECRET_A, period: 60 }, at(minute + 1)), 59, 'a 60-second period counts from its own windows');
  const nowCode = await totp.generate(settings);
  check(/^\d{6}$/.test(nowCode), 'without a time, the code is for now');
  for (const time of [-1, NaN, Infinity, 'soon']) {
    equal(await totp.generate(settings, { time }), null, `time ${String(time)} gives no code`);
  }
}

async function checkWriter() {
  console.log('\n--- the otpauth URI FSB writes ---');
  equal(totp.buildOtpUri({ secret: 'jbsw y3dp ehpk 3pxp' }, { title: 'example.com', username: 'jane@example.com' }),
    `otpauth://totp/example.com:jane%40example.com?secret=${SECRET_A}&period=30&digits=6&issuer=example.com`,
    "KeePassXC's form: title, user, secret, period, digits and issuer");
  equal(totp.buildOtpUri({ secret: SECRET_C, algorithm: 'sha-256', digits: 8, period: 60 }, { title: 'Bank', username: 'u' }),
    `otpauth://totp/Bank:u?secret=${SECRET_C}&period=60&digits=8&issuer=Bank&algorithm=SHA256`,
    'algorithm is added when it is not SHA-1');
  equal(totp.buildOtpUri({ secret: SECRET_B, encoder: 'Steam', digits: 6 }, { title: 'Steam', username: 'gamer' }),
    `otpauth://totp/Steam:gamer?secret=${SECRET_B}&period=30&digits=5&issuer=Steam&encoder=steam`,
    'Steam writes five digits and encoder=steam');
  equal(totp.buildOtpUri({ secret: SECRET_A }, { title: "A (b) & c's!*", username: 'j k' }),
    `otpauth://totp/A%20%28b%29%20%26%20c%27s%21%2A:j%20k?secret=${SECRET_A}&period=30&digits=6&issuer=A%20%28b%29%20%26%20c%27s%21%2A`,
    'labels are percent-encoded except for unreserved characters');
  equal(totp.buildOtpUri({ secret: SECRET_A }, {}),
    `otpauth://totp/FSB:none?secret=${SECRET_A}&period=30&digits=6&issuer=FSB`, 'empty labels become FSB and none');
  equal(totp.buildOtpUri({ secret: 'bad!' }, {}), null, 'invalid settings write nothing');

  // keepassxc-cli 2.8.0 printed the same codes as FSB for URIs written this way.
  let roundTrips = true;
  for (const algorithm of ['SHA1', 'SHA256', 'SHA512']) {
    for (const digits of [6, 8, 10]) {
      for (const period of [15, 30, 60]) {
        const settings = totp.makeSettings({ secret: SECRET_C, algorithm, digits, period });
        const back = totp.parseOtpField(totp.buildOtpUri(settings, { title: 'Ti:tle', username: 'us&er' }));
        if (JSON.stringify(back) !== JSON.stringify(settings)) roundTrips = false;
      }
    }
  }
  check(roundTrips, 'every algorithm, digit count and period reads back unchanged');
  const steam = totp.makeSettings({ secret: SECRET_B, encoder: 'steam' });
  equal(totp.parseOtpField(totp.buildOtpUri(steam, { title: 'Steam' })), steam, 'Steam reads back unchanged');

  equal(totp.otpFieldFromInput(' jbsw y3dp ehpk 3pxp ', { title: 'example.com', username: 'jane' }),
    `otpauth://totp/example.com:jane?secret=${SECRET_A}&period=30&digits=6&issuer=example.com`, 'a typed secret is stored as a URI');
  equal(totp.otpFieldFromInput(`otpauth://totp/Other:x?issuer=Other&digits=8&secret=${SECRET_A}&algorithm=SHA512`, { title: 'Mine', username: 'me' }),
    `otpauth://totp/Mine:me?secret=${SECRET_A}&period=30&digits=8&issuer=Mine&algorithm=SHA512`,
    "a pasted otpauth URI keeps its settings and is rewritten in KeePassXC's form");
  equal(totp.otpFieldFromInput(`key=${SECRET_A}&size=8&step=60`, { title: 'T', username: 'u' }),
    `otpauth://totp/T:u?secret=${SECRET_A}&period=60&digits=8&issuer=T`, 'a KeeOtp value is converted');
  for (const bad of ['', 'not a secret!', `otpauth://hotp/A?secret=${SECRET_A}`, 'https://example.com', null]) {
    equal(totp.otpFieldFromInput(bad, { title: 'T' }), null, `${JSON.stringify(bad)} is refused`);
  }
}

async function checkFieldAccess() {
  console.log('\n--- field access ---');
  const now = at(1795912110);
  const expected = await totp.generate({ secret: SECRET_A }, now);
  equal(await totp.codeForFields(new Map([['otp', `otpauth://totp/A?secret=${SECRET_A}`]]), now), expected, 'fields may be a Map');
  equal(await totp.codeForFields({ otp: { getText: () => `otpauth://totp/A?secret=${SECRET_A}` } }, now), expected,
    'a ProtectedValue is read with getText()');
  const inherited = Object.create({ otp: `otpauth://totp/A?secret=${SECRET_A}` });
  equal(totp.readSettings(inherited), null, 'inherited properties are not fields');
  equal(totp.readSettings({ otp: `otpauth://totp/A?secret=${SECRET_A}&x=${'a'.repeat(5000)}` }), null, 'an oversized field is ignored');
  equal(totp.readSettings({ otp: 42 }), null, 'a non-string field is ignored');
}

async function checkServiceWorker() {
  console.log('\n--- in a service-worker-shaped context ---');
  const source = fs.readFileSync(MODULE_PATH, 'utf8');
  check(!/new URL\(/.test(source), 'otpauth URIs are parsed with a pattern, never new URL');
  const context = createServiceWorkerContext();
  vm.runInContext(source, context, { filename: 'extension/vault/totp.js' });
  const result = await runInServiceWorker(context, async (input) => {
    const api = self.FsbVaultTotp;
    return {
      loaded: !!api && typeof api.generate === 'function' && Object.isFrozen(api),
      noModule: typeof module === 'undefined',
      sha256: await api.generate({ secret: input.secret256, algorithm: 'SHA256', digits: 8 }, { time: 59000 }),
      fromField: await api.codeForFields({ otp: input.otp }, { time: 1111111109000 }),
      steam: await api.generate({ secret: input.secret1, encoder: 'steam' }, { time: 1795912110000 }),
    };
  }, {
    secret256: RFC_SEEDS.SHA256,
    secret1: RFC_SEEDS.SHA1,
    otp: `otpauth://totp/A?secret=${RFC_SEEDS.SHA512}&digits=8&algorithm=SHA512`,
  });
  check(result.loaded, 'the classic script sets a frozen self.FsbVaultTotp');
  check(result.noModule, 'without module or exports, as in the service worker');
  equal(result.sha256, '46119246', 'WebCrypto there gives the RFC SHA-256 vector');
  equal(result.fromField, '25091201', 'and the RFC SHA-512 vector from an otp field');
  equal(result.steam, '6RPK6', 'and the Steam code');
}

async function main() {
  await checkRfcVectors();
  await checkStoredForms();
  await checkPrecedence();
  await checkSteam();
  checkBase32();
  await checkParameters();
  await checkTime();
  await checkWriter();
  await checkFieldAccess();
  await checkServiceWorker();
  console.log(`\nvault-totp: ${passed} passed, ${failed} failed`);
  process.exit(failed > 0 ? 1 : 0);
}

main().catch((error) => {
  console.error('vault-totp: crashed:', error && error.stack ? error.stack : error);
  process.exit(1);
});
