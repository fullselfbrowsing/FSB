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
 * keepassxc-cli is not on CI's root runner, so this file is not in the npm
 * test chain; it prints SKIP and exits 0 when the CLI is absent.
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
