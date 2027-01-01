// The harness's throwaway certificate, made with node:crypto alone (D-39).
// The steps and the pin are those of mcp/src/phone/self-signed.ts and lan-identity.ts.
import { createHash, generateKeyPairSync, randomBytes, sign, X509Certificate } from 'node:crypto';

const DAY_MS = 86_400_000;
const VALID_DAYS = 30;

/** One DER element: tag, length, content. */
function der(tag, ...parts) {
  const body = Buffer.concat(parts);
  if (body.length < 0x80) return Buffer.concat([Buffer.from([tag, body.length]), body]);
  const length = [];
  for (let rest = body.length; rest > 0; rest = Math.floor(rest / 256)) length.unshift(rest & 0xff);
  return Buffer.concat([Buffer.from([tag, 0x80 | length.length, ...length]), body]);
}

const sequence = (...parts) => der(0x30, ...parts);
const objectId = (...bytes) => der(0x06, Buffer.from(bytes));
/** 20270128101530Z loses its century: YYMMDDHHMMSSZ. */
const utcTime = (ms) => der(0x17, Buffer.from(`${new Date(ms).toISOString().replace(/[-:T]/g, '').slice(2, 14)}Z`, 'ascii'));

/** A P-256 key and a self-signed certificate for it, both as PEM. */
export function selfSigned() {
  const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
  const ecdsaWithSha256 = sequence(objectId(0x2a, 0x86, 0x48, 0xce, 0x3d, 0x04, 0x03, 0x02));
  const commonName = objectId(0x55, 0x04, 0x03);
  const name = sequence(der(0x31, sequence(commonName, der(0x0c, Buffer.from('fsb-spike', 'utf8')))));
  const serial = randomBytes(16);
  // A positive number with no leading zero byte.
  serial[0] = (serial[0] & 0x7f) | 0x40;
  const now = Date.now();
  const toBeSigned = sequence(
    der(0x02, serial),
    ecdsaWithSha256,
    name,
    sequence(utcTime(now - DAY_MS), utcTime(now + VALID_DAYS * DAY_MS)),
    name,
    publicKey.export({ type: 'spki', format: 'der' }),
  );
  const signature = der(0x03, Buffer.from([0]), sign('sha256', toBeSigned, privateKey));
  const body = sequence(toBeSigned, ecdsaWithSha256, signature).toString('base64').match(/.{1,64}/g).join('\n');
  return {
    key: privateKey.export({ type: 'pkcs8', format: 'pem' }).toString(),
    cert: `-----BEGIN CERTIFICATE-----\n${body}\n-----END CERTIFICATE-----\n`,
  };
}

/** The pin: the SHA-256 of the certificate's DER, in base64url. */
export function pinOf(certPem) {
  return createHash('sha256').update(new X509Certificate(certPem).raw).digest('base64url');
}
