import { generateKeyPairSync, randomBytes, sign } from 'node:crypto';

const TAG_INTEGER = 0x02;
const TAG_BIT_STRING = 0x03;
const TAG_OID = 0x06;
const TAG_UTF8_STRING = 0x0c;
const TAG_UTC_TIME = 0x17;
const TAG_GENERALIZED_TIME = 0x18;
const TAG_SEQUENCE = 0x30;
const TAG_SET = 0x31;

// 1.2.840.10045.4.3.2
const OID_ECDSA_WITH_SHA256 = Buffer.from([0x2a, 0x86, 0x48, 0xce, 0x3d, 0x04, 0x03, 0x02]);
// 2.5.4.3
const OID_COMMON_NAME = Buffer.from([0x55, 0x04, 0x03]);

const COMMON_NAME = 'fsb-lan';
const ONE_DAY_MS = 24 * 60 * 60 * 1000;
const TEN_YEARS_MS = 3650 * ONE_DAY_MS;

export interface SelfSignedCert {
  keyPem: string;
  certPem: string;
}

function derLength(length: number): Buffer {
  if (length < 0x80) return Buffer.from([length]);
  const bytes: number[] = [];
  let rest = length;
  while (rest > 0) {
    bytes.unshift(rest & 0xff);
    rest = Math.floor(rest / 256);
  }
  return Buffer.from([0x80 | bytes.length, ...bytes]);
}

function tlv(tag: number, ...parts: Buffer[]): Buffer {
  const body = Buffer.concat(parts);
  return Buffer.concat([Buffer.from([tag]), derLength(body.length), body]);
}

function two(value: number): string {
  return String(value).padStart(2, '0');
}

function derTime(date: Date): Buffer {
  const year = date.getUTCFullYear();
  const rest = `${two(date.getUTCMonth() + 1)}${two(date.getUTCDate())}`
    + `${two(date.getUTCHours())}${two(date.getUTCMinutes())}${two(date.getUTCSeconds())}Z`;
  // X.509 uses UTCTime through 2049 and GeneralizedTime from 2050.
  if (year < 2050) return tlv(TAG_UTC_TIME, Buffer.from(`${two(year % 100)}${rest}`, 'ascii'));
  return tlv(TAG_GENERALIZED_TIME, Buffer.from(`${year}${rest}`, 'ascii'));
}

function derName(commonName: string): Buffer {
  return tlv(
    TAG_SEQUENCE,
    tlv(
      TAG_SET,
      tlv(
        TAG_SEQUENCE,
        tlv(TAG_OID, OID_COMMON_NAME),
        tlv(TAG_UTF8_STRING, Buffer.from(commonName, 'utf8')),
      ),
    ),
  );
}

function derSerial(): Buffer {
  const serial = randomBytes(16);
  // Positive and minimally encoded: the first byte is 0x40 to 0x7f.
  serial[0] = (serial[0] & 0x7f) | 0x40;
  return tlv(TAG_INTEGER, serial);
}

function toPem(label: string, der: Buffer): string {
  const lines = der.toString('base64').match(/.{1,64}/g) ?? [];
  return `-----BEGIN ${label}-----\n${lines.join('\n')}\n-----END ${label}-----\n`;
}

/**
 * A self-signed P-256 certificate for the Wi-Fi listener. The phone does not
 * validate a chain or a name. It pins the SHA-256 of these exact bytes, which
 * it reads from the pairing QR.
 */
export function createSelfSignedCert(now: number = Date.now()): SelfSignedCert {
  const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
  const signatureAlgorithm = tlv(TAG_SEQUENCE, tlv(TAG_OID, OID_ECDSA_WITH_SHA256));
  const name = derName(COMMON_NAME);
  const tbsCertificate = tlv(
    TAG_SEQUENCE,
    derSerial(),
    signatureAlgorithm,
    name,
    tlv(TAG_SEQUENCE, derTime(new Date(now - ONE_DAY_MS)), derTime(new Date(now + TEN_YEARS_MS))),
    name,
    publicKey.export({ type: 'spki', format: 'der' }),
  );
  const signature = sign('sha256', tbsCertificate, privateKey);
  const certificate = tlv(
    TAG_SEQUENCE,
    tbsCertificate,
    signatureAlgorithm,
    tlv(TAG_BIT_STRING, Buffer.from([0x00]), signature),
  );
  return {
    keyPem: privateKey.export({ type: 'pkcs8', format: 'pem' }).toString(),
    certPem: toPem('CERTIFICATE', certificate),
  };
}
