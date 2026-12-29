// The harness's command line.
//   node spike/harness/run.mjs prepare --host <address of this Mac> [--port 18443] [--out <folder>] [--state <folder>]
import { existsSync, mkdirSync, readFileSync, realpathSync, renameSync, writeFileSync } from 'node:fs';
import { createPrivateKey, randomBytes, X509Certificate } from 'node:crypto';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { pinOf, selfSigned } from './cert.mjs';
import { checkAddress } from './wss.mjs';

const ios = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const IDENTITY = join(ios, '..', '.context', 'ios', 'spike', 'identity');
const GENERATED = join(ios, 'spike', 'Runner', 'Generated');
const DAY_MS = 86_400_000;

/** A mistake in the call. It exits 2, any other fault 1. */
class UsageError extends Error {}

function orUsageError(body) {
  try {
    return body();
  } catch (error) {
    throw new UsageError(error.message);
  }
}

/** For the owner of this Mac only, and whole or not at all. A file that was there before with other rights is replaced. */
function writePrivate(file, text) {
  mkdirSync(dirname(file), { recursive: true });
  const next = `${file}.${process.pid}`;
  writeFileSync(next, text, { mode: 0o600 });
  renameSync(next, file);
}

const readText = (file) => (existsSync(file) ? readFileSync(file, 'utf8') : '');

/** The key and certificate of an earlier run, unless they are broken, do not belong together or end within a day. */
function keptIdentity(key, cert) {
  try {
    const read = new X509Certificate(cert);
    const ends = Date.parse(read.validTo);
    return read.checkPrivateKey(createPrivateKey(key)) && ends > Date.now() + DAY_MS ? { key, cert } : null;
  } catch {
    return null;
  }
}

/** The runner needs a real port: "any free one" is for the server only. */
function checkRunnerAddress(host, port) {
  checkAddress(host, port);
  if (port === 0) throw new Error('port must be the one the harness will listen on');
}

const swiftSource = ({ host, port, pin, token }) => `// Written by \`node spike/harness/run.mjs prepare\`. Not in git: it holds the token (D-48).
import Foundation

@objc(SpikeBuildConfig)
final class SpikeBuildConfig: NSObject {
    @objc static func values() -> NSDictionary {
        [
            "host": "${host}",
            "port": ${port},
            "pin": "${pin}",
            "token": "${token}",
        ]
    }
}
`;

/**
 * Makes what both sides must know before they meet: the server's certificate and a token for the runner.
 * A second run keeps both, so that a build made after the first one still fits. `replaced` is true when it could not.
 */
export function prepare({ host, port, out = GENERATED, state = IDENTITY }) {
  checkRunnerAddress(host, port);
  const files = { key: join(state, 'key.pem'), cert: join(state, 'cert.pem'), token: join(state, 'token') };
  const earlier = { key: readText(files.key), cert: readText(files.cert), token: readText(files.token) };
  const { key, cert } = keptIdentity(earlier.key, earlier.cert) ?? selfSigned();
  const keptToken = earlier.token.trim();
  const token = /^[0-9a-f]{64}$/.test(keptToken) ? keptToken : randomBytes(32).toString('hex');
  const pin = pinOf(cert);
  const isFirst = Object.values(earlier).every((text) => text === '');
  const replaced = !isFirst && (cert !== earlier.cert || token !== keptToken);
  mkdirSync(state, { recursive: true, mode: 0o700 });
  writePrivate(files.key, key);
  writePrivate(files.cert, cert);
  writePrivate(files.token, `${token}\n`);
  writePrivate(join(state, 'prepare.json'), `${JSON.stringify({ host, port })}\n`);
  writePrivate(join(out, 'SpikeBuildConfig.generated.swift'), swiftSource({ host, port, pin, token }));
  return { pin, replaced };
}

/** The verbs of the command line: the flags of each, and what it does with them. */
const VERBS = {
  prepare: {
    options: { host: { type: 'string' }, port: { type: 'string' }, out: { type: 'string' }, state: { type: 'string' } },
    run({ host, port = '18443', ...folders }) {
      orUsageError(() => checkRunnerAddress(host, Number(port)));
      const { pin, replaced } = prepare({ host, port: Number(port), ...folders });
      process.stdout.write(`pin ${pin}\n`);
      if (replaced) process.stderr.write('the earlier certificate or token could not be kept: build and install the runner again\n');
    },
  },
};

async function main([name, ...args]) {
  if (!Object.hasOwn(VERBS, name ?? '')) throw new UsageError(`usage: run.mjs <${Object.keys(VERBS).join(' | ')}> [flags]`);
  const verb = VERBS[name];
  const { values } = orUsageError(() => parseArgs({ args, options: verb.options }));
  await verb.run({ ...values });
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).catch((error) => {
    process.stderr.write(`${error.message}\n`);
    process.exitCode = error instanceof UsageError ? 2 : 1;
  });
}
