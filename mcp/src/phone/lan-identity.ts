import { X509Certificate, createHash, createPrivateKey, randomBytes } from 'node:crypto';
import {
  chmodSync,
  closeSync,
  constants,
  fsyncSync,
  linkSync,
  lstatSync,
  mkdirSync,
  openSync,
  readFileSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { createSelfSignedCert } from './self-signed.js';

const DIRECTORY_MODE = 0o700;
const FILE_MODE = 0o600;

export interface LanIdentity {
  keyPem: string;
  certPem: string;
  /** base64url SHA-256 of the certificate's DER bytes. This is the QR's `fp`. */
  fingerprint: string;
}

export function getLanIdentityPath(homeDir = homedir()): string {
  return join(homeDir, '.fsb', 'lan-identity.json');
}

export function fingerprintOf(certPem: string): string {
  return createHash('sha256').update(new X509Certificate(certPem).raw).digest('base64url');
}

function unavailable(): Error {
  return new Error('LAN identity file is unavailable');
}

function exists(path: string): boolean {
  try {
    lstatSync(path);
    return true;
  } catch {
    return false;
  }
}

function readIdentity(path: string): LanIdentity {
  const target = lstatSync(path);
  if (target.isSymbolicLink() || !target.isFile()) throw unavailable();
  let parsed: unknown;
  try {
    parsed = JSON.parse(readFileSync(path, 'utf8'));
  } catch {
    throw unavailable();
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw unavailable();
  const record = parsed as Record<string, unknown>;
  if (typeof record.keyPem !== 'string' || typeof record.certPem !== 'string') throw unavailable();
  try {
    const certificate = new X509Certificate(record.certPem);
    if (!certificate.checkPrivateKey(createPrivateKey(record.keyPem))) throw unavailable();
    return {
      keyPem: record.keyPem,
      certPem: record.certPem,
      fingerprint: createHash('sha256').update(certificate.raw).digest('base64url'),
    };
  } catch {
    throw unavailable();
  }
}

/**
 * The Wi-Fi listener's key and certificate. Created once. Every process that
 * serves or prints a pairing code reads the same file, so the fingerprint in a
 * QR matches the certificate the listener presents.
 */
export function loadOrCreateLanIdentity(path = getLanIdentityPath()): LanIdentity {
  if (exists(path)) return readIdentity(path);

  const directory = dirname(path);
  mkdirSync(directory, { recursive: true, mode: DIRECTORY_MODE });
  const directoryStat = lstatSync(directory);
  if (directoryStat.isSymbolicLink() || !directoryStat.isDirectory()) throw unavailable();
  chmodSync(directory, DIRECTORY_MODE);

  const created = createSelfSignedCert();
  const tempPath = join(directory, `.${randomBytes(12).toString('hex')}.lan-identity.tmp`);
  let descriptor: number | null = null;
  try {
    descriptor = openSync(
      tempPath,
      constants.O_CREAT | constants.O_EXCL | constants.O_WRONLY | constants.O_NOFOLLOW,
      FILE_MODE,
    );
    writeFileSync(
      descriptor,
      `${JSON.stringify({ version: 1, keyPem: created.keyPem, certPem: created.certPem })}\n`,
      'utf8',
    );
    fsyncSync(descriptor);
    closeSync(descriptor);
    descriptor = null;
    chmodSync(tempPath, FILE_MODE);
    try {
      // A hard link fails if the path exists, so two processes that race here
      // converge on whichever identity was linked first.
      linkSync(tempPath, path);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
    }
  } finally {
    if (descriptor !== null) {
      try {
        closeSync(descriptor);
      } catch {
        // Preserve the original error.
      }
    }
    try {
      unlinkSync(tempPath);
    } catch {
      // The temp file may never have been created.
    }
  }
  return readIdentity(path);
}
