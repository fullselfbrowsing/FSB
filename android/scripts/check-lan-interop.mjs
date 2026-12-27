// Cross-stack check for Wi-Fi pairing, without a phone.
//
// Starts the server's real TLS listener on this computer's private
// address, issues a real pairing code, and runs the phone's own client (the
// Kotlin BridgeClient, on the JVM) against it. The check passes when the
// client refuses a wrong fingerprint, pairs with the right one, reconnects
// with the stored secret, says what it is called, asks what this computer is
// called on the network and keeps the answer, answers a request the server
// sends it, and, when it is then stopped as Kill stops it, says so before its
// socket closes.
//
// Run from the repository root:
//   node --import tsx android/scripts/check-lan-interop.mjs
//
// It uses a temporary home directory, so ~/.fsb is not read or written. The
// listener is open on the local network for the length of the run; a system
// firewall may ask whether node can accept incoming connections.
import '../../mcp/test/bridge-test-home.ts';
import { spawn } from 'node:child_process';
import { existsSync, readFileSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketBridge } from '../../mcp/src/bridge.ts';
import { pickLanAddress } from '../../mcp/src/phone/lan-address.ts';
import { loadOrCreateLanIdentity } from '../../mcp/src/phone/lan-identity.ts';
import { readLanName } from '../../mcp/src/phone/lan-name.ts';
import { startPhoneLan } from '../../mcp/src/phone/lan-start.ts';
import { issuePairingToken } from '../../mcp/src/phone/pair-qr.ts';
import { readPhonePairings } from '../../mcp/src/phone/phone-auth.ts';
import { storedCodes, storedDevices } from '../../mcp/test/phone-state.ts';

const androidDir = dirname(dirname(fileURLToPath(import.meta.url)));
const resultFile = join(
  androidDir,
  'app/build/test-results/testDebugUnitTest/TEST-com.fullselfbrowsing.phone.bridge.LanInteropTest.xml',
);

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

const address = await pickLanAddress();
if (!address) {
  console.log('SKIPPED: this computer has no private IPv4 address, so there is no Wi-Fi path to check.');
  process.exit(0);
}

const lines = [];
const bridge = new WebSocketBridge({ port: 0 });
const lan = startPhoneLan(bridge, { port: 0, host: address, log: (line) => lines.push(line) });
await lan.settled;
const port = lan.port();
if (port === 0) {
  console.error(`FAILED: the listener did not start. ${lines.join(' ')}`);
  process.exit(1);
}

const identity = loadOrCreateLanIdentity();
const payload = issuePairingToken({
  now: Date.now(),
  dial: `wss://${address}:${port}`,
  purpose: 'fsb-device-lan',
  fp: identity.fingerprint,
});
// What the server will answer the phone's device:lan-name with: the name this
// computer answers to on a local network. The phone client is told what to
// expect, and the name itself is printed nowhere.
const lanName = await readLanName();
console.log(`Listener on ${address}:${port}. Running the phone client against it.`);

rmSync(resultFile, { force: true });
const gradle = spawn(
  './gradlew',
  [':app:testDebugUnitTest', '--rerun', '--tests', '*LanInteropTest', '--console=plain', '-q'],
  {
    cwd: androidDir,
    env: { ...process.env, FSB_LAN_INTEROP_QR: JSON.stringify(payload), FSB_LAN_INTEROP_NAME: lanName ?? '' },
    stdio: ['ignore', 'pipe', 'pipe'],
  },
);
let output = '';
gradle.stdout.on('data', (chunk) => {
  output += chunk;
});
gradle.stderr.on('data', (chunk) => {
  output += chunk;
});
const exited = new Promise((resolve) => gradle.on('close', (code) => resolve(code ?? 1)));

// Once the phone client is attached, send it a request and wait for its own answer.
let answer = null;
let clientDone = false;
void exited.then(() => {
  clientDone = true;
});
const deadline = Date.now() + 180_000;
while (!answer && !clientDone && Date.now() < deadline) {
  // The phone is one of the bridge's browsers, of kind android, and a request names it by its key.
  // The request is the question list_browsers asks a phone: the bridge refuses to write a phone
  // any type a phone is never sent, mcp:ping included.
  const phone = (bridge.browserRoster ?? []).find((entry) => entry.kind === 'android');
  if (phone) {
    try {
      const result = await bridge.sendAndWait(
        { type: 'mcp:get-diagnostics', payload: {}, browser: phone.key },
        { timeout: 2_000 },
      );
      if (result && result.success === true && result.deviceName === 'lan-interop') answer = result;
    } catch {
      // The pairing socket is being replaced by the authenticated one. Ask again.
    }
  }
  if (!answer) await delay(200);
}
// The phone client stops itself once it has answered. The server keeps its reason with the pairing.
const told = () => storedDevices().some((device) => device.endedBy === 'owner_stopped')
  && !(bridge.browserRoster ?? []).some((entry) => entry.kind === 'android');
const toldBy = Date.now() + 5_000;
while (answer && !told() && Date.now() < toldBy) await delay(50);
const stopHeard = told();
const devices = storedDevices();
// The name LanInteropTest.kt signs in with. It stays with the pairing once the phone is gone.
const named = readPhonePairings().devices.map((device) => device.name).join() === 'Zoë\'s "interop" phone';
const tokensLeft = storedCodes().filter((entry) => entry.token === payload.token).length;

await lan.close();
bridge.disconnect();
const code = await exited;

const report = existsSync(resultFile) ? readFileSync(resultFile, 'utf8') : '';
const counts = /tests="(\d+)" skipped="(\d+)" failures="(\d+)" errors="(\d+)"/.exec(report);
const ran = counts !== null && counts[1] === '1' && counts[2] === '0' && counts[3] === '0' && counts[4] === '0';

const checks = [
  ['the phone client answered a request sent over the Wi-Fi listener', answer !== null],
  ['the pairing token was spent exactly once', tokensLeft === 0 && devices.length === 1],
  ['the server has the name the phone signed in with', named],
  ['the server heard that the phone was stopped, and let it go', stopHeard],
  ['the phone client test ran and passed', code === 0 && ran],
];
// The phone client's own test holds the check: it fails when the name the
// server reads here is not the one it kept. A computer with no name this build
// can use has nothing to keep.
console.log(lanName
  ? 'The phone client was told to expect the name this computer answers to on the network.'
  : 'This computer has no network name this build can use, so the phone client kept none.');
let failed = false;
for (const [name, ok] of checks) {
  console.log(`${ok ? 'ok    ' : 'FAILED'} ${name}`);
  if (!ok) failed = true;
}
if (failed) {
  console.error(output.trim().split('\n').slice(-40).join('\n'));
  process.exit(1);
}
console.log('Wi-Fi pairing interop check passed.');
process.exit(0);
