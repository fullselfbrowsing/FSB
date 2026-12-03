'use strict';

/**
 * KeePassXC opens what the vendored kdbxweb writes, and the reverse.
 *
 * The vault libraries run in the service-worker-shaped context from
 * tests/helpers/vault-sw-context.js. That context writes three KDBX 4.0 files,
 * which keepassxc-cli then opens and reads:
 *   - a password with Argon2d, p=2, as exports use;
 *   - a password with Argon2id, p=1, as the PIN key uses;
 *   - a 32-byte key file alone with AES-KDF, as the vault's internal file uses.
 * Each holds a login (with an otp URI and a KP2A_URL) and a card in the
 * KeePassXC card layout. In the other direction, the context opens a database
 * keepassxc-cli created (the 2.8.0 CLI writes KDBX 3.1 with AES-KDF; its GUI
 * writes KDBX 4 with Argon2d), and the Argon2d file after keepassxc-cli has
 * added an entry and re-saved it with its own Argon2.
 *
 * One-time codes: for each form KeePassXC reads (otpauth URIs, KeeOtp values,
 * 'TOTP Settings' with 'TOTP Seed', KeePass 2's TimeOtp-* fields, Steam, and
 * the URIs extension/vault/totp.js writes, with the whitespace and escapes
 * both read alike), keepassxc-cli's code equals the one FsbVaultTotp
 * computes. For each entry the two read differently, as
 * extension/vault/totp.js lists them, FSB shows no code (or, for Steam,
 * Steam's code) and keepassxc-cli shows what that list says it shows.
 *
 * keepassxc-cli is not on CI's root runner, so this file is not in the npm
 * test chain; it prints SKIP and exits 0 when the CLI is absent. CI's
 * kdbx-interop job runs it with KEEPASSXC_CLI set to KeePassXC 2.8.0 from
 * its release AppImage.
 *
 * Run: node tests/vault-keepassxc-cli.test.js
 */

const childProcess = require('child_process');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');

const {
  createServiceWorkerContext,
  loadVaultLibs,
  runInServiceWorker,
} = require('./helpers/vault-sw-context');
const totp = require('../extension/vault/totp.js');

const CLI = process.env.KEEPASSXC_CLI || 'keepassxc-cli';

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

function cli(args, { password } = {}) {
  const result = childProcess.spawnSync(CLI, args, {
    input: password === undefined ? '' : `${password}\n`,
    encoding: 'utf8',
    timeout: 60000,
  });
  return { status: result.status, stdout: result.stdout || '', stderr: result.stderr || '', error: result.error };
}

// Runs inside the service-worker context. Writes one KDBX 4.0 file with the
// given credentials and KDF and returns its bytes.
async function writeVault(input) {
  const kdbxweb = self.kdbxweb;
  const hashwasm = self.hashwasm;
  const engine = kdbxweb.CryptoEngine;
  engine.setArgon2Impl((password, salt, memory, iterations, length, parallelism, type, version) => {
    const argon2 = type === engine.Argon2TypeArgon2id ? hashwasm.argon2id
      : type === engine.Argon2TypeArgon2d ? hashwasm.argon2d : null;
    if (!argon2 || version !== 0x13) return Promise.reject(new Error('unsupported Argon2 variant'));
    return argon2({
      password: new Uint8Array(password), salt: new Uint8Array(salt), memorySize: memory,
      iterations, parallelism, hashLength: length, outputType: 'binary',
    });
  });
  const keyFile = input.keyFileBase64 ? kdbxweb.ByteUtils.base64ToBytes(input.keyFileBase64) : null;
  const credentials = new kdbxweb.Credentials(
    input.password === null ? null : kdbxweb.ProtectedValue.fromString(input.password),
    keyFile,
  );
  const db = kdbxweb.Kdbx.create(credentials, 'FSB interop');
  const ValueType = kdbxweb.VarDictionary.ValueType;
  if (input.kdf === 'aes') {
    db.setKdf(kdbxweb.Consts.KdfId.Aes);
    db.header.kdfParameters.set('R', ValueType.UInt64, new kdbxweb.Int64(1));
  } else {
    db.setKdf(input.kdf === 'argon2id' ? kdbxweb.Consts.KdfId.Argon2id : kdbxweb.Consts.KdfId.Argon2d);
    db.header.kdfParameters.set('M', ValueType.UInt64, new kdbxweb.Int64(input.memoryKiB * 1024));
    db.header.kdfParameters.set('I', ValueType.UInt64, new kdbxweb.Int64(2));
    db.header.kdfParameters.set('P', ValueType.UInt32, input.parallelism);
  }
  const group = db.createGroup(db.getDefaultGroup(), 'FSB');
  const login = db.createEntry(group);
  login.fields.set('Title', input.login.title);
  login.fields.set('UserName', input.login.username);
  login.fields.set('Password', kdbxweb.ProtectedValue.fromString(input.login.password));
  login.fields.set('URL', input.login.url);
  login.fields.set('KP2A_URL', input.login.extraUrl);
  login.fields.set('otp', kdbxweb.ProtectedValue.fromString(input.login.otp));
  const card = db.createEntry(group);
  card.fields.set('Title', input.card.title);
  card.fields.set('CardNumber', kdbxweb.ProtectedValue.fromString(input.card.number));
  card.fields.set('CardHolderName', input.card.holder);
  card.fields.set('Expiry', input.card.expiry);
  card.fields.set('CVV', kdbxweb.ProtectedValue.fromString(input.card.cvv));
  card.customData = new Map([['KPEX_LayoutType', { value: 'CreditCard' }]]);
  const saved = await db.save();
  return kdbxweb.ByteUtils.bytesToBase64(saved);
}

// Runs inside the service-worker context. Writes a password-only KDBX 4.0
// file with AES-KDF holding one entry per { title, fields } item; every field
// is stored protected, as FSB stores otp.
async function writeOtpVault(input) {
  const kdbxweb = self.kdbxweb;
  const db = kdbxweb.Kdbx.create(new kdbxweb.Credentials(kdbxweb.ProtectedValue.fromString(input.password)), 'FSB otp');
  db.setKdf(kdbxweb.Consts.KdfId.Aes);
  db.header.kdfParameters.set('R', kdbxweb.VarDictionary.ValueType.UInt64, new kdbxweb.Int64(1));
  for (const item of input.entries) {
    const entry = db.createEntry(db.getDefaultGroup());
    entry.fields.set('Title', item.title);
    for (const name of Object.keys(item.fields)) entry.fields.set(name, kdbxweb.ProtectedValue.fromString(item.fields[name]));
  }
  return kdbxweb.ByteUtils.bytesToBase64(await db.save());
}

const OTP_SECRET_A = 'JBSWY3DPEHPK3PXP';
const OTP_SECRET_B = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ';
const OTP_SECRET_C = 'MFRGGZDFMZTWQ2LKNNWG23TPOBYXE43UOV3HO6DZPJQWEY3E';
const OTP_ENTRIES = Object.freeze([
  ['otpauth SHA-1', { otp: `otpauth://totp/T:u?secret=${OTP_SECRET_A}&period=30&digits=6&issuer=T` }],
  ['otpauth SHA-256 8 digits 60 s', { otp: `otpauth://totp/T:u?secret=${OTP_SECRET_B}&period=60&digits=8&issuer=T&algorithm=SHA256` }],
  ['otpauth SHA-512', { otp: `otpauth://totp/T:u?secret=${OTP_SECRET_C}&algorithm=SHA512` }],
  ['otpauth 10 digits', { otp: `otpauth://totp/T:u?secret=${OTP_SECRET_A}&digits=10` }],
  ['otpauth lower-case secret with spaces', { otp: 'otpauth://totp/T:u?secret=jbsw%20y3dp%20ehpk%203pxp' }],
  ['otpauth unpadded 26 characters', { otp: 'otpauth://totp/T:u?secret=MFRGGZDFMZTWQ2LKNNWG23TPOA' }],
  // KeePassXC takes a Steam code's length from digits (6 when absent), so
  // this is its own form; FSB always gives Steam's five characters.
  ['otpauth Steam', { otp: `otpauth://totp/Steam:u?secret=${OTP_SECRET_B}&period=30&digits=5&issuer=Steam&encoder=steam` }],
  ['KeeOtp', { otp: `key=${OTP_SECRET_A}&size=8&step=60` }],
  ['KeeOtp SHA-256', { otp: `key=${OTP_SECRET_B}&size=6&step=30&otpHashMode=Sha256` }],
  ['TOTP Settings 30;6', { 'TOTP Settings': '30;6', 'TOTP Seed': OTP_SECRET_A }],
  ['TOTP Settings 60;8', { 'TOTP Settings': '60;8', 'TOTP Seed': OTP_SECRET_C }],
  ['TOTP Settings 30;S', { 'TOTP Settings': '30;S', 'TOTP Seed': OTP_SECRET_B }],
  ['TimeOtp fields', { 'TimeOtp-Secret-Base32': OTP_SECRET_B, 'TimeOtp-Algorithm': 'HMAC-SHA-256', 'TimeOtp-Length': '8', 'TimeOtp-Period': '60' }],
  ['TOTP Settings before otp', { 'TOTP Settings': '30;6', 'TOTP Seed': OTP_SECRET_A, otp: `otpauth://totp/T:u?secret=${OTP_SECRET_B}` }],
  ['otp before TimeOtp', { otp: `otpauth://totp/T:u?secret=${OTP_SECRET_B}`, 'TimeOtp-Secret-Base32': OTP_SECRET_C }],
  ['otpauth without a label', { otp: `otpauth://totp?secret=${OTP_SECRET_A}&digits=8` }],
  ['otpauth algorithm in mixed case', { otp: `otpauth://totp/T:u?secret=${OTP_SECRET_C}&algorithm=Sha512` }],
  ['otpauth algorithm SHA-1 spelled with a hyphen', { otp: `otpauth://totp/T:u?secret=${OTP_SECRET_B}&algorithm=SHA-1` }],
  ['KeeOtp otpHashMode in capitals', { otp: `key=${OTP_SECRET_C}&otpHashMode=SHA512` }],
  ['TOTP Settings holding an otpauth URI', { 'TOTP Settings': `otpauth://totp/T:u?secret=${OTP_SECRET_B}&digits=8`, 'TOTP Seed': OTP_SECRET_A }],
  ['TOTP Settings holding a KeeOtp value', { 'TOTP Settings': `key=${OTP_SECRET_B}&size=8` }],
  ['empty TOTP Settings beside a TOTP Seed', { 'TOTP Settings': '', 'TOTP Seed': OTP_SECRET_A, otp: `otpauth://totp/T:u?secret=${OTP_SECRET_B}` }],
  ['TimeOtp-Algorithm SHA256', { 'TimeOtp-Secret-Base32': OTP_SECRET_B, 'TimeOtp-Algorithm': 'SHA256' }],
  ['TimeOtp-Algorithm hmac-sha-512', { 'TimeOtp-Secret-Base32': OTP_SECRET_C, 'TimeOtp-Algorithm': 'hmac-sha-512' }],
  ['TimeOtp-Algorithm HMAC-SHA1', { 'TimeOtp-Secret-Base32': OTP_SECRET_B, 'TimeOtp-Algorithm': 'HMAC-SHA1' }],
  // KeePassXC reads the HMAC- spellings, upper-cased, in every form.
  ['otpauth algorithm HMAC-SHA-256', { otp: `otpauth://totp/T:u?secret=${OTP_SECRET_B}&algorithm=HMAC-SHA-256` }],
  ['otpauth algorithm hmac-sha-512', { otp: `otpauth://totp/T:u?secret=${OTP_SECRET_C}&algorithm=hmac-sha-512` }],
  ['KeeOtp otpHashMode HMAC-SHA-512', { otp: `key=${OTP_SECRET_C}&otpHashMode=HMAC-SHA-512` }],
  ['KeeOtp otpHashMode hmac-sha-256', { otp: `key=${OTP_SECRET_B}&otpHashMode=hmac-sha-256` }],
  ['otpauth algorithm with a long s', { otp: `otpauth://totp/T:u?secret=${OTP_SECRET_B}&algorithm=%C5%BFha256` }],
  ['TimeOtp-Algorithm with a long s', { 'TimeOtp-Secret-Base32': OTP_SECRET_C, 'TimeOtp-Algorithm': '\u017fha512' }],
  ['written by FSB', { otp: totp.buildOtpUri({ secret: OTP_SECRET_C, algorithm: 'SHA512', digits: 7, period: 45 }, { title: 'A (b) & c', username: 'j@x.y' }) }],
  ['written by FSB for Steam', { otp: totp.buildOtpUri({ secret: OTP_SECRET_A, encoder: 'steam' }, { title: 'Steam', username: 'gamer' }) }],
  // Whitespace and escapes both apps read the same way.
  ['TOTP Settings with spaces around both numbers', { 'TOTP Settings': ' 30 ; 8 ', 'TOTP Seed': OTP_SECRET_A }],
  ['TOTP Settings with a tab before and a line break after', { 'TOTP Settings': '\t30;8\n', 'TOTP Seed': OTP_SECRET_A }],
  ['TOTP Settings with a third part', { 'TOTP Settings': '60;8;x', 'TOTP Seed': OTP_SECRET_A }],
  ['TOTP Settings without a semicolon', { 'TOTP Settings': 'whatever', 'TOTP Seed': OTP_SECRET_A }],
  ['TOTP Settings of only spaces beside a seed', { 'TOTP Settings': '   ', 'TOTP Seed': OTP_SECRET_A }],
  ['TOTP Settings ;S', { 'TOTP Settings': ';S', 'TOTP Seed': OTP_SECRET_B }],
  ['TOTP Settings with a space before 30;S', { 'TOTP Settings': ' 30;S', 'TOTP Seed': OTP_SECRET_B }],
  ['TOTP Settings holding a URI with spaces after it', { 'TOTP Settings': `otpauth://totp/T:u?secret=${OTP_SECRET_B}&digits=8  `, 'TOTP Seed': OTP_SECRET_A }],
  ['TOTP Seed with whitespace around it', { 'TOTP Settings': '30;6', 'TOTP Seed': `\t${OTP_SECRET_A}\n` }],
  ['otpauth digits with spaces around it', { otp: `otpauth://totp/T:u?secret=${OTP_SECRET_A}&digits=%208 ` }],
  ['otpauth secret with spaces after it', { otp: `otpauth://totp/T:u?digits=8&secret=${OTP_SECRET_B}  ` }],
  ['otpauth SHA1 with a space after it', { otp: `otpauth://totp/T:u?secret=${OTP_SECRET_B}&algorithm=SHA1 ` }],
  ['otpauth issuer with a line break after it', { otp: `otpauth://totp/T:u?secret=${OTP_SECRET_B}&issuer=X\n` }],
  ['otpauth fragment with a line break in it', { otp: `otpauth://totp/T:u?secret=${OTP_SECRET_B}#frag\nx` }],
  ['otpauth secret with escaped hyphen, space and padding', { otp: 'otpauth://totp/T:u?secret=JBSW%2DY3DP%20EHPK3PXP%3D%3D' }],
  ['otpauth empty second digits', { otp: `otpauth://totp/T:u?secret=${OTP_SECRET_B}&digits=8&digits=` }],
  ['KeeOtp step with a space after it', { otp: `key=${OTP_SECRET_B}&step=60 ` }],
  ['KeeOtp type=Totp with a line break after it', { otp: `key=${OTP_SECRET_B}&type=Totp\n` }],
  ['TimeOtp numbers with whitespace around them', { 'TimeOtp-Secret-Base32': OTP_SECRET_A, 'TimeOtp-Length': '\t8 ', 'TimeOtp-Period': '60\n' }],
  ['TimeOtp numbers empty', { 'TimeOtp-Secret-Base32': OTP_SECRET_A, 'TimeOtp-Length': '', 'TimeOtp-Period': '' }],
]);

// Entries where FSB shows no code (or, for Steam, Steam's code), as
// extension/vault/totp.js lists them: [title, fields, fsb, keepassxc], where
//   fsb        is null when FSB shows no code, or fields whose code FSB shows;
//   keepassxc  is fields whose code keepassxc-cli shows, 'code' for a code
//              FSB cannot compute (an empty key, 5 or 11 digits, a Steam code
//              of another length or period), a RegExp for such a code of a
//              known shape, 'error' when it prints an error instead, or null
//              when it has no code.
const sha1Of = (secret) => ({ otp: `otpauth://totp/T:u?secret=${secret}` });
// KeePassXC reads an empty or unreadable number as 0, then uses 1 digit or
// a 1-second period.
const ONE_DIGIT = /^\d$/;
const oneSecondOf = (secret, digits = 6) => ({ otp: `otpauth://totp/T:u?secret=${secret}&period=1&digits=${digits}` });
const OTP_DIFFERENCES = Object.freeze([
  ['algorithm SHA-256 with a hyphen', { otp: `otpauth://totp/T:u?secret=${OTP_SECRET_B}&algorithm=SHA-256` }, null, sha1Of(OTP_SECRET_B)],
  ['algorithm HMAC-SHA256', { otp: `otpauth://totp/T:u?secret=${OTP_SECRET_B}&algorithm=HMAC-SHA256` }, null, sha1Of(OTP_SECRET_B)],
  ['algorithm MD5', { otp: `otpauth://totp/T:u?secret=${OTP_SECRET_B}&algorithm=MD5` }, null, sha1Of(OTP_SECRET_B)],
  ['KeeOtp otpHashMode SHA-256', { otp: `key=${OTP_SECRET_B}&otpHashMode=SHA-256` }, null, sha1Of(OTP_SECRET_B)],
  ['TimeOtp-Algorithm HMAC-SHA256', { 'TimeOtp-Secret-Base32': OTP_SECRET_B, 'TimeOtp-Algorithm': 'HMAC-SHA256' }, null, sha1Of(OTP_SECRET_B)],
  ['TimeOtp-Algorithm with spaces', { 'TimeOtp-Secret-Base32': OTP_SECRET_B, 'TimeOtp-Algorithm': ' HMAC-SHA-256 ' }, null, sha1Of(OTP_SECRET_B)],
  ['DIGITS in capitals', { otp: `otpauth://totp/T:u?secret=${OTP_SECRET_A}&DIGITS=8` }, null, sha1Of(OTP_SECRET_A)],
  ['ALGORITHM in capitals', { otp: `otpauth://totp/T:u?secret=${OTP_SECRET_B}&ALGORITHM=SHA256` }, null, sha1Of(OTP_SECRET_B)],
  ['Secret with a capital', { otp: `otpauth://totp/T:u?Secret=${OTP_SECRET_A}` }, null, 'code'],
  ['KeeOtp otphashmode in lower case', { otp: `key=${OTP_SECRET_B}&otphashmode=Sha256` }, null, sha1Of(OTP_SECRET_B)],
  ['KeeOtp Size with a capital', { otp: `key=${OTP_SECRET_A}&Size=8` }, null, sha1Of(OTP_SECRET_A)],
  ['otpauth hotp', { otp: `otpauth://hotp/T:u?secret=${OTP_SECRET_B}&counter=0` }, null, sha1Of(OTP_SECRET_B)],
  ['otpauth of another type', { otp: `otpauth://steam/T:u?secret=${OTP_SECRET_B}` }, null, sha1Of(OTP_SECRET_B)],
  ['KeeOtp type=Hotp', { otp: `key=${OTP_SECRET_B}&type=Hotp` }, null, sha1Of(OTP_SECRET_B)],
  ['5 digits', { otp: `otpauth://totp/T:u?secret=${OTP_SECRET_A}&digits=5` }, null, 'code'],
  ['11 digits', { otp: `otpauth://totp/T:u?secret=${OTP_SECRET_A}&digits=11` }, null, 'code'],
  ['TimeOtp-Length 11', { 'TimeOtp-Secret-Base32': OTP_SECRET_A, 'TimeOtp-Length': '11' }, null, 'code'],
  ['TimeOtp-Period 0', { 'TimeOtp-Secret-Base32': OTP_SECRET_A, 'TimeOtp-Period': '0' }, null, 'error'],
  ['a secret cut short', { otp: `otpauth://totp/T:u?secret=${OTP_SECRET_A}A` }, null, 'code'],
  // KeePassXC drops a character that is not base32, letters outside ASCII
  // included, and reads the rest.
  ['secret with a 9 in it', { otp: `otpauth://totp/T:u?secret=${OTP_SECRET_A}9` }, null, sha1Of(OTP_SECRET_A)],
  ['TimeOtp secret with a !', { 'TimeOtp-Secret-Base32': 'JBSW!Y3DPEHPK3PXP' }, null, sha1Of(OTP_SECRET_A)],
  ['secret with a dotless i', { otp: 'otpauth://totp/T:u?secret=JBSWY3DPEHPK3PX\u0131' }, null, sha1Of('JBSWY3DPEHPK3PX')],
  ['secret with an escaped long s', { otp: 'otpauth://totp/T:u?secret=JB%C5%BFWY3DPEHPK3PXP' }, null, sha1Of('JBWY3DPEHPK3PXP')],
  ['KeeOtp key with a long s', { otp: 'key=JB\u017fWY3DPEHPK3PXP' }, null, sha1Of('JBWY3DPEHPK3PXP')],
  ['TOTP Seed with a long s', { 'TOTP Settings': '30;6', 'TOTP Seed': 'JB\u017fWY3DPEHPK3PXP' }, null, sha1Of('JBWY3DPEHPK3PXP')],
  ['TOTP Seed with an e acute', { 'TOTP Settings': '30;6', 'TOTP Seed': 'JBSWY3DPEHPK3PX\u00e9P' }, null, sha1Of(OTP_SECRET_A)],
  ['TimeOtp secret with an ff ligature', { 'TimeOtp-Secret-Base32': 'JBSWY3DPEHPK\ufb00P' }, null, sha1Of('JBSWY3DPEHPKP')],
  // Without the sharp s, 14 characters, a length FSB refuses.
  ['TimeOtp secret with a sharp s', { 'TimeOtp-Secret-Base32': 'JBSWY3DPEHPK3P\u00df' }, null, 'code'],
  // Numbers that are present but empty.
  ['otpauth digits=', { otp: `otpauth://totp/T:u?secret=${OTP_SECRET_A}&digits=` }, null, ONE_DIGIT],
  ['otpauth bare digits', { otp: `otpauth://totp/T:u?secret=${OTP_SECRET_A}&digits` }, null, ONE_DIGIT],
  ['otpauth empty digits before digits=8', { otp: `otpauth://totp/T:u?secret=${OTP_SECRET_A}&digits=&digits=8` }, null, ONE_DIGIT],
  ['otpauth period=', { otp: `otpauth://totp/T:u?secret=${OTP_SECRET_A}&period=` }, null, oneSecondOf(OTP_SECRET_A)],
  ['otpauth bare period', { otp: `otpauth://totp/T:u?secret=${OTP_SECRET_A}&period` }, null, oneSecondOf(OTP_SECRET_A)],
  ['KeeOtp size=', { otp: `key=${OTP_SECRET_A}&size=` }, null, ONE_DIGIT],
  ['KeeOtp size= with a space', { otp: `key=${OTP_SECRET_A}&size= ` }, null, ONE_DIGIT],
  ['KeeOtp step=', { otp: `key=${OTP_SECRET_A}&step=` }, null, oneSecondOf(OTP_SECRET_A)],
  ['KeeOtp bare step', { otp: `key=${OTP_SECRET_A}&step` }, null, oneSecondOf(OTP_SECRET_A)],
  ['TOTP Settings holding KeeOtp size=', { 'TOTP Settings': `key=${OTP_SECRET_A}&size=` }, null, ONE_DIGIT],
  ['TOTP Settings 60;', { 'TOTP Settings': '60;', 'TOTP Seed': OTP_SECRET_A }, null, ONE_DIGIT],
  ['TOTP Settings ;8', { 'TOTP Settings': ';8', 'TOTP Seed': OTP_SECRET_A }, null, oneSecondOf(OTP_SECRET_A, 8)],
  ['TOTP Settings 30;;', { 'TOTP Settings': '30;;', 'TOTP Seed': OTP_SECRET_A }, null, ONE_DIGIT],
  ['TOTP Settings 30 ;', { 'TOTP Settings': '30 ;', 'TOTP Seed': OTP_SECRET_A }, null, ONE_DIGIT],
  ['TOTP Settings 30; S', { 'TOTP Settings': '30; S', 'TOTP Seed': OTP_SECRET_A }, null, ONE_DIGIT],
  ['TOTP Settings 30;S with a space after it', { 'TOTP Settings': '30;S ', 'TOTP Seed': OTP_SECRET_A }, null, ONE_DIGIT],
  ['TOTP Settings with a no-break space after the digits', { 'TOTP Settings': '30;8 ', 'TOTP Seed': OTP_SECRET_A }, null, ONE_DIGIT],
  ['TimeOtp-Length of a space', { 'TimeOtp-Secret-Base32': OTP_SECRET_A, 'TimeOtp-Length': ' ' }, null, 'error'],
  ['TimeOtp-Period of a space', { 'TimeOtp-Secret-Base32': OTP_SECRET_A, 'TimeOtp-Period': ' ' }, null, 'error'],
  // Another form in 'TOTP Settings' that KeePassXC does not see as one, and
  // so reads as 'step;digits' with the seed.
  ['TOTP Settings with spaces around a URI', { 'TOTP Settings': `  otpauth://totp/T:u?secret=${OTP_SECRET_B}&digits=8  `, 'TOTP Seed': OTP_SECRET_A },
    null, sha1Of(OTP_SECRET_A)],
  ['TOTP Settings with a line break before a URI', { 'TOTP Settings': `\notpauth://totp/T:u?secret=${OTP_SECRET_B}&digits=8`, 'TOTP Seed': OTP_SECRET_A },
    null, sha1Of(OTP_SECRET_A)],
  ['TOTP Settings with a space before key=', { 'TOTP Settings': ` key=${OTP_SECRET_B}&size=8`, 'TOTP Seed': OTP_SECRET_A }, null, sha1Of(OTP_SECRET_A)],
  ['TOTP Settings with KEY=', { 'TOTP Settings': `KEY=${OTP_SECRET_B}`, 'TOTP Seed': OTP_SECRET_A }, null, sha1Of(OTP_SECRET_A)],
  // Whitespace at the end belongs to the last value, and a tab or line
  // break there stays percent-encoded for KeePassXC.
  ['algorithm SHA256 with spaces after it', { otp: `otpauth://totp/T:u?secret=${OTP_SECRET_B}&algorithm=SHA256  ` }, null, sha1Of(OTP_SECRET_B)],
  ['algorithm SHA256 with a line break after it', { otp: `otpauth://totp/T:u?secret=${OTP_SECRET_B}&algorithm=SHA256\n` }, null, sha1Of(OTP_SECRET_B)],
  ['KeeOtp otpHashMode with spaces after it', { otp: `key=${OTP_SECRET_B}&otpHashMode=Sha256  ` }, null, sha1Of(OTP_SECRET_B)],
  ['digits with a line break after it', { otp: `otpauth://totp/T:u?secret=${OTP_SECRET_B}&digits=8\n` }, null, ONE_DIGIT],
  ['digits with an escaped tab after it', { otp: `otpauth://totp/T:u?secret=${OTP_SECRET_B}&digits=8%09` }, null, ONE_DIGIT],
  ['digits after an escaped no-break space', { otp: `otpauth://totp/T:u?secret=${OTP_SECRET_B}&digits=%C2%A08` }, null, ONE_DIGIT],
  ['period with a tab after it', { otp: `otpauth://totp/T:u?secret=${OTP_SECRET_B}&period=60\t` }, null, oneSecondOf(OTP_SECRET_B)],
  ['KeeOtp size with a line break after it', { otp: `key=${OTP_SECRET_B}&size=8\n` }, null, ONE_DIGIT],
  // KeePassXC reads an escaped line break in a secret as "OA".
  ['secret with a line break after it', { otp: `otpauth://totp/T:u?digits=8&secret=${OTP_SECRET_B}\n` },
    null, { otp: `otpauth://totp/T:u?digits=8&secret=${OTP_SECRET_B}OA` }],
  ['secret with an escaped line break in it', { otp: 'otpauth://totp/T:u?secret=JBSW%0AY3DPEHPK3PXP' },
    null, { otp: 'otpauth://totp/T:u?secret=JBSWOAY3DPEHPK3PXP' }],
  // A field FSB cannot read, which KeePassXC reads before the next form.
  ['oversized otp before TimeOtp fields', { otp: `otpauth://totp/T:u?secret=${OTP_SECRET_B}&issuer=${'x'.repeat(5000)}`, 'TimeOtp-Secret-Base32': OTP_SECRET_C },
    null, sha1Of(OTP_SECRET_B)],
  ['empty TOTP Settings beside a seed of spaces', { 'TOTP Settings': '', 'TOTP Seed': '  ', otp: `otpauth://totp/T:u?secret=${OTP_SECRET_B}` },
    null, 'code'],
  // Neither app shows a code.
  ['otp with spaces around it', { otp: `  otpauth://totp/T:u?secret=${OTP_SECRET_A}  ` }, null, null],
  ['otp with a tab before it', { otp: `\totpauth://totp/T:u?secret=${OTP_SECRET_A}` }, null, null],
  ['otp with a space before key=', { otp: ` key=${OTP_SECRET_A}` }, null, null],
  // FSB goes on to the next form; KeePassXC stops.
  ['empty TOTP Settings without a seed', { 'TOTP Settings': '', otp: `otpauth://totp/T:u?secret=${OTP_SECRET_B}` }, sha1Of(OTP_SECRET_B), null],
  ['empty otp before TimeOtp fields', { otp: '', 'TimeOtp-Secret-Base32': OTP_SECRET_C }, sha1Of(OTP_SECRET_C), null],
  // Steam's code for FSB; for KeePassXC, a six-digit SHA-1 code, then a
  // six-character Steam code and one with a 60-second period.
  ['Steam encoder in capitals', { otp: `otpauth://totp/S:u?secret=${OTP_SECRET_B}&encoder=Steam` },
    { 'TOTP Settings': '30;S', 'TOTP Seed': OTP_SECRET_B }, sha1Of(OTP_SECRET_B)],
  ['Steam without digits', { otp: `otpauth://totp/S:u?secret=${OTP_SECRET_B}&encoder=steam` },
    { 'TOTP Settings': '30;S', 'TOTP Seed': OTP_SECRET_B }, 'code'],
  ['Steam with a 60-second period', { otp: `otpauth://totp/S:u?secret=${OTP_SECRET_B}&encoder=steam&digits=5&period=60` },
    { 'TOTP Settings': '30;S', 'TOTP Seed': OTP_SECRET_B }, 'code'],
  ['Steam encoder with spaces after it', { otp: `otpauth://totp/S:u?secret=${OTP_SECRET_B}&encoder=steam  ` },
    { 'TOTP Settings': '30;S', 'TOTP Seed': OTP_SECRET_B }, sha1Of(OTP_SECRET_B)],
  ['Steam with empty digits', { otp: `otpauth://totp/S:u?secret=${OTP_SECRET_B}&encoder=steam&digits=` },
    { 'TOTP Settings': '30;S', 'TOTP Seed': OTP_SECRET_B }, /^[23456789BCDFGHJKMNPQRTVWXY]$/],
]);

// The codes for these fields just before and just after run(), since a
// code can roll over while the CLI runs; either counts.
async function codesAround(fields, run) {
  const before = await totp.codeForFields(fields, { time: Date.now() });
  const result = await run();
  const after = await totp.codeForFields(fields, { time: Date.now() });
  return { result, codes: [before, after] };
}

async function checkOneTimeCodeDifferences(file, password) {
  console.log('\n--- where KeePassXC reads an entry differently, FSB shows no code or Steam\'s ---');
  const show = (title) => cli(['show', '-q', '-t', file, title], { password });
  for (const [title, fields, fsbFields, keepassxc] of OTP_DIFFERENCES) {
    if (fsbFields === null) {
      check(await totp.codeForFields(fields, { time: Date.now() }) === null, `${title}: FSB shows no code`);
    } else {
      const fsb = await codesAround(fsbFields, () => totp.codeForFields(fields, { time: Date.now() }));
      check(fsb.result !== null && fsb.codes.includes(fsb.result), `${title}: FSB shows ${fsb.result}`);
    }
    const readsFields = keepassxc !== null && typeof keepassxc === 'object' && !(keepassxc instanceof RegExp);
    const kx = readsFields
      ? await codesAround(keepassxc, () => show(title))
      : { result: show(title), codes: [] };
    const shown = kx.result;
    const printed = shown.stdout.trim();
    const said = printed || shown.stderr.trim();
    if (keepassxc === null) {
      check(shown.status !== 0 && /no TOTP/i.test(shown.stderr), `${title}: keepassxc-cli shows none (${said})`);
    } else if (keepassxc === 'code') {
      check(shown.status === 0 && /^[0-9A-Z]+$/.test(printed), `${title}: keepassxc-cli shows a code FSB cannot make (${said})`);
    } else if (keepassxc instanceof RegExp) {
      check(shown.status === 0 && keepassxc.test(printed), `${title}: keepassxc-cli shows a code like ${keepassxc} (${said})`);
    } else if (keepassxc === 'error') {
      check(!/^[0-9A-Z]+$/.test(printed), `${title}: keepassxc-cli shows an error, not a code (${said})`);
    } else {
      check(shown.status === 0 && kx.codes.includes(printed), `${title}: keepassxc-cli shows ${said}, as FSB computes its reading`);
    }
  }
}

async function checkOneTimeCodes(context, dir) {
  console.log('\n--- KeePassXC computes the same one-time codes as FsbVaultTotp ---');
  const password = 'otp-interop-passphrase';
  const base64 = await runInServiceWorker(context, writeOtpVault, {
    password, entries: OTP_ENTRIES.concat(OTP_DIFFERENCES).map(([title, fields]) => ({ title, fields })),
  });
  const file = path.join(dir, 'otp.kdbx');
  fs.writeFileSync(file, Buffer.from(base64, 'base64'));
  for (const [title, fields] of OTP_ENTRIES) {
    // A code can roll over while the CLI runs, so either side of the call counts.
    const before = await totp.codeForFields(fields, { time: Date.now() });
    const shown = cli(['show', '-q', '-t', file, title], { password });
    const after = await totp.codeForFields(fields, { time: Date.now() });
    const code = shown.stdout.trim();
    // KeePassXC's Linux build works out 10^digits in a 32-bit int, so a
    // 10-digit code there is the RFC 6238 value modulo 10^10 mod 2^32
    // (1410065408); its macOS build gives the RFC value, as FSB does.
    const overflowed = (value) => (value && value.length === 10
      ? String(Number(value) % 1410065408).padStart(10, '0') : null);
    const matches = (value) => value !== null && (code === value || code === overflowed(value));
    check(shown.status === 0 && before !== null && (matches(before) || matches(after)),
      `${title}: keepassxc-cli ${code || shown.stderr.trim()}, FSB ${before}${after !== before ? ` then ${after}` : ''}`);
  }
  await checkOneTimeCodeDifferences(file, password);
}

// Runs inside the service-worker context: opens a KeePassXC-made file.
async function readVault(input) {
  const kdbxweb = self.kdbxweb;
  const hashwasm = self.hashwasm;
  const engine = kdbxweb.CryptoEngine;
  engine.setArgon2Impl((password, salt, memory, iterations, length, parallelism, type, version) => {
    const argon2 = type === engine.Argon2TypeArgon2id ? hashwasm.argon2id
      : type === engine.Argon2TypeArgon2d ? hashwasm.argon2d : null;
    if (!argon2 || version !== 0x13) return Promise.reject(new Error('unsupported Argon2 variant'));
    return argon2({
      password: new Uint8Array(password), salt: new Uint8Array(salt), memorySize: memory,
      iterations, parallelism, hashLength: length, outputType: 'binary',
    });
  });
  const db = await kdbxweb.Kdbx.load(
    kdbxweb.ByteUtils.arrayToBuffer(kdbxweb.ByteUtils.base64ToBytes(input.fileBase64)),
    new kdbxweb.Credentials(kdbxweb.ProtectedValue.fromString(input.password)),
  );
  const entries = [];
  const visit = (group) => {
    for (const entry of group.entries) {
      const text = (name) => {
        const value = entry.fields.get(name);
        return value instanceof kdbxweb.ProtectedValue ? value.getText() : value;
      };
      entries.push({ title: text('Title'), username: text('UserName'), password: text('Password'), url: text('URL') });
    }
    group.groups.forEach(visit);
  };
  visit(db.getDefaultGroup());
  // KDBX 3 files keep AES-KDF in fixed header fields, not in kdfParameters.
  const kdfUuid = db.header.kdfParameters
    ? kdbxweb.ByteUtils.bytesToBase64(db.header.kdfParameters.get('$UUID')) : null;
  const kdfNames = { [kdbxweb.Consts.KdfId.Argon2d]: 'argon2d', [kdbxweb.Consts.KdfId.Argon2id]: 'argon2id', [kdbxweb.Consts.KdfId.Aes]: 'aes' };
  return {
    version: `${db.header.versionMajor}.${db.header.versionMinor}`,
    kdf: kdfUuid === null ? 'aes' : (kdfNames[kdfUuid] || kdfUuid),
    entries,
  };
}

const LOGIN = Object.freeze({
  title: 'Example',
  username: 'alice@example.com',
  password: 'correct horse battery staple',
  url: 'https://example.com/login',
  extraUrl: 'https://accounts.example.com',
  otp: 'otpauth://totp/Example:alice@example.com?secret=JBSWY3DPEHPK3PXP&period=30&digits=6&issuer=Example',
});
const CARD = Object.freeze({
  title: 'Visa 4242',
  number: '4242424242424242',
  holder: 'Alice Example',
  expiry: '12/2030',
  cvv: '123',
});

// RFC 6238 TOTP (SHA-1, 6 digits, 30 s) for the codes around now, to confirm
// KeePassXC read the secret from the otp URI rather than any code at all.
function totpWindow(base32Secret, nowMs = Date.now()) {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  let bits = '';
  for (const char of base32Secret.replace(/=+$/, '')) bits += alphabet.indexOf(char).toString(2).padStart(5, '0');
  const key = Buffer.from(bits.match(/.{8}/g).map((byte) => parseInt(byte, 2)));
  const counter = Math.floor(nowMs / 30000);
  return [counter - 1, counter, counter + 1].map((value) => {
    const message = Buffer.alloc(8);
    message.writeBigUInt64BE(BigInt(value));
    const digest = crypto.createHmac('sha1', key).update(message).digest();
    const offset = digest[digest.length - 1] & 0x0f;
    const code = (digest.readUInt32BE(offset) & 0x7fffffff) % 1000000;
    return String(code).padStart(6, '0');
  });
}

function kdbxVersion(file) {
  const head = fs.readFileSync(file).subarray(0, 12);
  return `${head.readUInt16LE(10)}.${head.readUInt16LE(8)}`;
}

function readEntries(file, auth) {
  const listed = cli(['ls', '-q', '-R', '-f', ...auth.args, file], auth);
  const login = cli(['show', '-q', '-s', ...auth.args,
    '-a', 'UserName', '-a', 'Password', '-a', 'URL', '-a', 'KP2A_URL', file, 'FSB/Example'], auth);
  const totp = cli(['show', '-q', '-t', ...auth.args, file, 'FSB/Example'], auth);
  const card = cli(['show', '-q', '-s', ...auth.args,
    '-a', 'CardNumber', '-a', 'CardHolderName', '-a', 'Expiry', '-a', 'CVV', file, 'FSB/Visa 4242'], auth);
  const info = cli(['db-info', '-q', ...auth.args, file], auth);
  return { listed, login, totp, card, info };
}

async function main() {
  const probe = cli(['--version']);
  if (probe.error || probe.status !== 0) {
    console.log(`SKIP: ${CLI} is not available (${probe.error ? probe.error.code : `exit ${probe.status}`})`);
    process.exit(0);
  }
  console.log(`using ${CLI} ${probe.stdout.trim()}`);

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fsb-keepassxc-'));
  try {
    const context = loadVaultLibs(createServiceWorkerContext());
    const keyFile = crypto.randomBytes(32);
    const keyFilePath = path.join(dir, 'internal.key');
    fs.writeFileSync(keyFilePath, keyFile);
    const passphrase = 'interop-test-passphrase';

    const cases = [
      { name: 'export-style Argon2d', file: 'argon2d.kdbx', kdf: 'argon2d', memoryKiB: 8192, parallelism: 2,
        password: passphrase, auth: { args: [], password: passphrase }, kdfLabel: /Argon2d/i },
      { name: 'PIN-style Argon2id', file: 'argon2id.kdbx', kdf: 'argon2id', memoryKiB: 1024, parallelism: 1,
        password: passphrase, auth: { args: [], password: passphrase }, kdfLabel: /Argon2id/i },
      { name: 'internal-style key file with AES-KDF', file: 'keyfile.kdbx', kdf: 'aes', password: null,
        keyFileBase64: keyFile.toString('base64'),
        auth: { args: ['--no-password', '-k', keyFilePath] }, kdfLabel: /AES/i },
    ];

    for (const testCase of cases) {
      console.log(`\n--- ${testCase.name} ---`);
      const base64 = await runInServiceWorker(context, writeVault, {
        password: testCase.password, keyFileBase64: testCase.keyFileBase64 || null, kdf: testCase.kdf,
        memoryKiB: testCase.memoryKiB || 0, parallelism: testCase.parallelism || 1, login: LOGIN, card: CARD,
      });
      const file = path.join(dir, testCase.file);
      fs.writeFileSync(file, Buffer.from(base64, 'base64'));
      const out = readEntries(file, testCase.auth);

      const kdfLine = (out.info.stdout.match(/^KDF: .*$/m) || [out.info.stderr.trim()])[0];
      check(kdbxVersion(file) === '4.0', 'the file is KDBX 4.0');
      check(out.info.status === 0 && testCase.kdfLabel.test(kdfLine),
        `KeePassXC opens it and reports the expected KDF (${kdfLine})`);
      const listed = out.listed.stdout.split('\n').map((line) => line.trim());
      check(out.listed.status === 0 && listed.includes('FSB/Example') && listed.includes('FSB/Visa 4242'),
        'KeePassXC lists the login and the card in the FSB group');
      check(out.login.status === 0
          && out.login.stdout === [LOGIN.username, LOGIN.password, LOGIN.url, LOGIN.extraUrl].join('\n') + '\n',
        'KeePassXC reads UserName, Password, URL and KP2A_URL unchanged');
      check(out.totp.status === 0 && totpWindow('JBSWY3DPEHPK3PXP').includes(out.totp.stdout.trim()),
        'KeePassXC reads the otp URI and computes the RFC 6238 code for its secret');
      check(out.card.status === 0
          && out.card.stdout === [CARD.number, CARD.holder, CARD.expiry, CARD.cvv].join('\n') + '\n',
        'KeePassXC reads CardNumber, CardHolderName, Expiry and CVV unchanged');
    }

    await checkOneTimeCodes(context, dir);

    console.log('\n--- KeePassXC-written files open in the service-worker context ---');
    const made = path.join(dir, 'keepassxc-made.kdbx');
    const create = cli(['db-create', '-q', '-p', made], { password: `${passphrase}\n${passphrase}` });
    const addTo = (file) => cli(['add', '-q', '-u', LOGIN.username, '--url', LOGIN.url, '-p', file, 'Made by KeePassXC'],
      { password: `${passphrase}\n${LOGIN.password}` });
    const addMade = addTo(made);
    check(create.status === 0 && addMade.status === 0,
      `keepassxc-cli creates a database and adds an entry${create.status || addMade.status ? `: ${create.stderr}${addMade.stderr}` : ''}`);
    const edited = path.join(dir, 'argon2d.kdbx');
    const addEdited = addTo(edited);
    check(addEdited.status === 0 && kdbxVersion(edited).startsWith('4.'),
      `keepassxc-cli adds an entry to the FSB-written Argon2d file and saves it as KDBX ${kdbxVersion(edited)}`);

    const madeRead = await runInServiceWorker(context, readVault, {
      fileBase64: fs.readFileSync(made).toString('base64'), password: passphrase,
    });
    const madeEntry = madeRead.entries.find((candidate) => candidate.title === 'Made by KeePassXC');
    check(madeEntry && madeEntry.username === LOGIN.username && madeEntry.password === LOGIN.password
        && madeEntry.url === LOGIN.url,
      `kdbxweb reads the entry in a KeePassXC-made KDBX ${madeRead.version} file (${madeRead.kdf})`);

    const editedRead = await runInServiceWorker(context, readVault, {
      fileBase64: fs.readFileSync(edited).toString('base64'), password: passphrase,
    });
    const added = editedRead.entries.find((candidate) => candidate.title === 'Made by KeePassXC');
    const original = editedRead.entries.find((candidate) => candidate.title === LOGIN.title);
    check(editedRead.kdf === 'argon2d' && added && added.password === LOGIN.password
        && original && original.password === LOGIN.password && original.username === LOGIN.username,
      `kdbxweb reads the KeePassXC-saved KDBX ${editedRead.version} Argon2d file: its new entry and FSB's own`);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }

  console.log(`\nvault-keepassxc-cli: ${passed} passed, ${failed} failed`);
  process.exit(failed > 0 ? 1 : 0);
}

main().catch((error) => {
  console.error('vault-keepassxc-cli: crashed:', error && error.stack ? error.stack : error);
  process.exit(1);
});
