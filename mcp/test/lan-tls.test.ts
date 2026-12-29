import './bridge-test-home.js';
import assert from 'node:assert/strict';
import { X509Certificate, createHash } from 'node:crypto';
import { lstatSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import { join } from 'node:path';
import { describe, test } from 'node:test';
import tls from 'node:tls';
import {
  fingerprintOf,
  getLanIdentityPath,
  loadOrCreateLanIdentity,
} from '../src/phone/lan-identity.js';
import { createSelfSignedCert } from '../src/phone/self-signed.js';

const NINE_YEARS_MS = 9 * 365 * 24 * 60 * 60 * 1000;

function scratch(): string {
  return mkdtempSync(join(os.tmpdir(), 'fsb-lan-identity-'));
}

function handshake(keyPem: string, certPem: string): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const server = tls.createServer({ key: keyPem, cert: certPem, minVersion: 'TLSv1.2' }, (socket) => {
      socket.end();
    });
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      const port = address && typeof address === 'object' ? address.port : 0;
      const client = tls.connect({ host: '127.0.0.1', port, rejectUnauthorized: false }, () => {
        const raw = client.getPeerCertificate(true).raw;
        client.destroy();
        server.close(() => resolve(raw));
      });
      client.once('error', (error) => {
        server.close(() => reject(error));
      });
    });
  });
}

describe('lan tls identity', { concurrency: false }, () => {
  test('the encoder makes a certificate Node parses and that verifies against its own key', () => {
    const { keyPem, certPem } = createSelfSignedCert();
    const certificate = new X509Certificate(certPem);
    assert.equal(certificate.verify(certificate.publicKey), true);
    assert.match(certificate.subject, /CN=fsb-lan/);
    assert.match(certificate.issuer, /CN=fsb-lan/);
    assert.ok(new Date(certificate.validTo).getTime() > Date.now() + NINE_YEARS_MS);
    assert.ok(new Date(certificate.validFrom).getTime() < Date.now());
    assert.match(keyPem, /BEGIN PRIVATE KEY/);
    assert.match(fingerprintOf(certPem), /^[A-Za-z0-9_-]{43}$/);
  });

  test('two certificates never share a serial or a fingerprint', () => {
    const first = createSelfSignedCert();
    const second = createSelfSignedCert();
    assert.notEqual(new X509Certificate(first.certPem).serialNumber, new X509Certificate(second.certPem).serialNumber);
    assert.notEqual(fingerprintOf(first.certPem), fingerprintOf(second.certPem));
  });

  test('a TLS handshake completes and the peer certificate hashes to the fingerprint', async () => {
    const { keyPem, certPem } = createSelfSignedCert();
    const raw = await handshake(keyPem, certPem);
    assert.equal(createHash('sha256').update(raw).digest('base64url'), fingerprintOf(certPem));
  });

  test('the identity file is private and a second load returns the same fingerprint', async () => {
    const path = getLanIdentityPath();
    assert.ok(path.startsWith(os.homedir()));
    assert.ok(path.endsWith(join('.fsb', 'lan-identity.json')));
    const first = loadOrCreateLanIdentity();
    assert.match(first.fingerprint, /^[A-Za-z0-9_-]{43}$/);
    assert.equal(lstatSync(path).mode & 0o777, 0o600);
    assert.equal(lstatSync(join(os.homedir(), '.fsb')).mode & 0o777, 0o700);
    const second = loadOrCreateLanIdentity();
    assert.equal(second.fingerprint, first.fingerprint);
    assert.equal(second.certPem, first.certPem);
    const raw = await handshake(first.keyPem, first.certPem);
    assert.equal(createHash('sha256').update(raw).digest('base64url'), first.fingerprint);
    const stored = JSON.parse(readFileSync(path, 'utf8')) as Record<string, unknown>;
    assert.deepEqual(Object.keys(stored).sort(), ['certPem', 'keyPem', 'version']);
  });

  test('a symlink at the identity path is refused and left in place', () => {
    const directory = scratch();
    try {
      const target = join(directory, 'elsewhere.json');
      const path = join(directory, 'lan-identity.json');
      writeFileSync(target, '{}', 'utf8');
      symlinkSync(target, path);
      assert.throws(() => loadOrCreateLanIdentity(path), /unavailable/);
      assert.equal(lstatSync(path).isSymbolicLink(), true);
      assert.equal(readFileSync(target, 'utf8'), '{}');
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });

  test('a file that is not an identity is refused and not overwritten', () => {
    const directory = scratch();
    try {
      const path = join(directory, 'lan-identity.json');
      writeFileSync(path, '{"keyPem":"nope","certPem":"nope"}', 'utf8');
      assert.throws(() => loadOrCreateLanIdentity(path), /unavailable/);
      assert.equal(readFileSync(path, 'utf8'), '{"keyPem":"nope","certPem":"nope"}');
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });

  test('a certificate paired with a different key is refused', () => {
    const directory = scratch();
    try {
      const path = join(directory, 'lan-identity.json');
      const one = createSelfSignedCert();
      const other = createSelfSignedCert();
      writeFileSync(path, JSON.stringify({ version: 1, keyPem: other.keyPem, certPem: one.certPem }), 'utf8');
      assert.throws(() => loadOrCreateLanIdentity(path), /unavailable/);
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });
});
