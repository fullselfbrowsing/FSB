// The checks on this Mac that need Xcode: M3 to M7 of SKELETON.md. None of them needs a phone or closes a P row.
//   node spike/harness/checks.mjs m3 m4 m5 m6
//   node spike/harness/checks.mjs m7 [--script smoke | rehearsal]
import { closeSync, existsSync, mkdirSync, openSync, readFileSync, readdirSync, realpathSync, statSync } from 'node:fs';
import { spawn, spawnSync } from 'node:child_process';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { pinOf } from './cert.mjs';
import { readResults, validateLine } from './results.mjs';
import { prepare } from './run.mjs';

const ios = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const scratch = resolve(ios, '..', '.context', 'tmp', 'ios');
const logs = join(scratch, 'spike-logs');
const PROJECT = 'spike/FSBSpike.xcodeproj';
const PROJECT_FILE = `${PROJECT}/project.pbxproj`;
const SCHEME = 'FSBSpikeRunner';

const SIMULATOR = { destination: 'generic/platform=iOS Simulator', derivedData: join(scratch, 'spike-dd-sim'), products: 'Debug-iphonesimulator' };
/** The one simulator that a check may make, boot or shut down. Every other belongs to somebody else. */
const SIMULATOR_NAME = 'FSB Spike';
const RUNTIME = 'com.apple.CoreSimulator.SimRuntime.iOS-27-3';
const DEVICE_TYPE = 'com.apple.CoreSimulator.SimDeviceType.iPhone-17';
const APP_ID = 'com.fullselfbrowsing.phone.spike';
const RUNNER_ID = `${APP_ID}.runner.xctrunner`;
/** The identity of the checks, apart from the phone half's. */
const IDENTITY = { state: join(scratch, 'spike-identity'), out: join(scratch, 'spike-generated') };

/** The scripts for the Mac, under spike/harness/scripts/. */
const SCRIPTS = ['smoke', 'rehearsal'];

/** What the simulator may answer (D-43). Any other status is a fault of the spike. */
const MAY_ANSWER = ['value', 'not_possible_on_simulator', 'no_call_found', 'probe_missing', 'probe_raised'];
/**
 * Minimum counts: a line of `cmd` whose value holds what `match` says must pass `holds`. They look for faults in the
 * spike and are no evidence. A later plan enters its own together with its commands.
 */
const MINIMUMS = [
  { cmd: 'act_series', match: { gesture: 'tap_element', target: 'uikit_button', times: 1 }, holds: ({ landed }) => landed === 1, wants: 'landed 1 of 1' },
];

const DEVICE = { destination: 'generic/platform=iOS', derivedData: join(scratch, 'spike-dd-dev'), products: 'Debug-iphoneos' };

/** Why a check failed. `log` is the file with the whole output. */
class Failed extends Error {
  constructor(message, log) {
    super(message);
    this.log = log;
  }
}

function expect(condition, message, log) {
  if (!condition) throw new Failed(message, log);
}

/** Runs a command from ios/ with its whole output in a log file, and gives the output back. */
function logged(name, command, args) {
  mkdirSync(logs, { recursive: true });
  const log = join(logs, `${name}.log`);
  const file = openSync(log, 'w');
  const { status, error } = spawnSync(command, args, { cwd: ios, stdio: ['ignore', file, file] });
  closeSync(file);
  expect(status === 0, `${command} ${args[0]} ${error ? error.code : `exited ${status}`}`, log);
  return { output: readFileSync(log, 'utf8'), log };
}

function build(name, { destination, derivedData }, ...settings) {
  logged(name, 'xcodebuild', ['build-for-testing', '-project', PROJECT, '-scheme', SCHEME,
    '-destination', destination, '-derivedDataPath', derivedData, ...settings]);
}

/** An Info.plist of a built product. */
function infoPlist(path) {
  expect(existsSync(path), `${path} is not there: run m4 and m5 first`);
  const { status, stdout, stderr } = spawnSync('plutil', ['-convert', 'json', '-o', '-', path], { encoding: 'utf8' });
  expect(status === 0, `plutil cannot read ${path}: ${stderr}`);
  return JSON.parse(stdout);
}

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** The processes that this check started and that still run. Nothing else is ever stopped. */
const started = new Set();

/** Starts a command from ios/ with its output in a log file. `ended` gives its exit status. */
function start(name, command, args, env = {}) {
  mkdirSync(logs, { recursive: true });
  const log = join(logs, `${name}.log`);
  const file = openSync(log, 'w');
  const child = spawn(command, args, { cwd: ios, stdio: ['ignore', file, file], env: { ...process.env, ...env } });
  closeSync(file);
  const process_ = { child, log, status: undefined };
  started.add(process_);
  process_.ended = new Promise((resolve) => {
    const end = (status) => {
      process_.status = status;
      started.delete(process_);
      resolve(status);
    };
    child.once('error', (error) => end(error.code));
    child.once('exit', (code, signal) => end(code ?? signal));
  });
  return process_;
}

/** Whether a process ends by itself in this time. */
const endsWithin = (process_, seconds) => Promise.race([process_.ended.then(() => true), wait(seconds * 1000).then(() => false)]);

async function end(process_) {
  if (process_.status !== undefined) return;
  process_.child.kill('SIGTERM');
  if (!await endsWithin(process_, 20)) process_.child.kill('SIGKILL');
  await process_.ended;
}

function simctl(...args) {
  const { status, stdout, stderr } = spawnSync('xcrun', ['simctl', ...args], { encoding: 'utf8' });
  expect(status === 0, `simctl ${args[0]}: ${stderr.trim()}`);
  return stdout.trim();
}

/** The id of the simulator with our name, made when there is none. */
function simulatorId() {
  const devices = JSON.parse(simctl('list', 'devices', '-j')).devices[RUNTIME] ?? [];
  return devices.find(({ name }) => name === SIMULATOR_NAME)?.udid ?? simctl('create', SIMULATOR_NAME, DEVICE_TYPE, RUNTIME);
}

/** Boots our simulator for `body` and leaves it shut down and without the two apps, whatever happens. */
async function onSimulator(body) {
  const id = simulatorId();
  try {
    simctl('bootstatus', id, '-b');
    return await body(id);
  } finally {
    for (const process_ of [...started]) await end(process_);
    for (const app of [RUNNER_ID, APP_ID]) spawnSync('xcrun', ['simctl', 'uninstall', id, app]);
    spawnSync('xcrun', ['simctl', 'shutdown', id]);
  }
}

/** The newest test run file of M4, or nothing. */
function testRunFile() {
  const products = join(SIMULATOR.derivedData, 'Build', 'Products');
  const files = existsSync(products) ? readdirSync(products).filter((name) => name.endsWith('.xctestrun')).map((name) => join(products, name)) : [];
  return files.sort((a, b) => statSync(a).mtimeMs - statSync(b).mtimeMs).at(-1);
}

/** Starts `serve` as a rehearsal on a free port. */
async function startHarness(name, { script, results, state }) {
  const harness = start(name, process.execPath, [join('spike', 'harness', 'run.mjs'), 'serve', '--sitting', 'rehearsal', '--script', script,
    '--results', results, '--state', state, '--port', '0']);
  const port = () => /^listening on .*:(\d+)$/m.exec(readFileSync(harness.log, 'utf8'))?.[1];
  while (!port() && harness.status === undefined) await wait(100);
  expect(port(), 'the harness did not open its port', harness.log);
  return Object.assign(harness, { port: port() });
}

/** The runner's own file, as it stands in its container. The path changes with every install. */
const journalOf = (id) => readResults(join(simctl('get_app_container', id, RUNNER_ID, 'data'), 'Documents', 'results.jsonl'));

/** What must hold for the lines of a rehearsal (M7). */
function checkLines(lines, journal, log) {
  for (const line of lines) {
    const place = `line ${line.seq} (${line.cmd})`;
    const reasons = validateLine(line);
    expect(reasons.length === 0, `${place}: ${reasons.join('; ')}`, log);
    expect(line.evidence.environment === 'simulator', `${place} is not marked simulator`, log);
    expect(MAY_ANSWER.includes(line.status), `${place} is ${line.status} ${line.detail ?? ''}`, log);
    for (const { cmd, match, holds, wants } of MINIMUMS) {
      const isMeant = line.cmd === cmd && line.status === 'value' && Object.entries(match).every(([key, value]) => line.value[key] === value);
      expect(!isMeant || holds(line.value), `${place} has not ${wants}, which is a bug check and not evidence: ${JSON.stringify(line.value)}`, log);
    }
  }
  const [{ run }] = lines;
  const known = (list) => list.filter((line) => line.run === run).map((line) => `${line.run} ${line.rseq} ${line.cmd} ${line.status}`).sort();
  const received = known(lines.filter((line) => line.source === 'socket'));
  const kept = known(journal);
  const alone = [...received.filter((line) => !kept.includes(line)), ...kept.filter((line) => !received.includes(line))];
  expect(alone.length === 0 && received.length === kept.length, `the runner's own file and the results differ in: ${alone.join(', ')}`, log);
}

/** The names under a heading of `xcodebuild -list`. */
const listed = (output, heading) => new RegExp(`${heading}:\\n((?: {8}.+\\n?)+)`).exec(output)?.[1].trim().split(/\s*\n\s*/) ?? [];

const CHECKS = {
  /** The project file is well formed, has the two targets and the shared scheme, and names no team. */
  m3() {
    logged('m3-lint', 'plutil', ['-lint', PROJECT_FILE]);
    const { output, log } = logged('m3-list', 'xcodebuild', ['-list', '-project', PROJECT]);
    const targets = listed(output, 'Targets');
    expect(targets.length === 2 && targets.includes('FSBSpike') && targets.includes(SCHEME), 'the project does not have the two targets', log);
    expect(listed(output, 'Schemes').includes(SCHEME), `there is no shared scheme ${SCHEME}`, log);
    expect(!/DEVELOPMENT_TEAM|DevelopmentTeam/.test(readFileSync(join(ios, PROJECT_FILE), 'utf8')), 'the project file names a team');
  },

  /** It builds for the simulator. */
  m4: () => build('m4', SIMULATOR),

  /** It builds for a device with signing off (D-32). */
  m5: () => build('m5', DEVICE, 'CODE_SIGNING_ALLOWED=NO'),

  /** The products have the shape that the phone half expects. */
  m6() {
    for (const { derivedData, products } of [SIMULATOR, DEVICE]) {
      const host = join(derivedData, 'Build', 'Products', products, `${SCHEME}-Runner.app`);
      const hostInfo = infoPlist(join(host, 'Info.plist'));
      const bundleInfo = infoPlist(join(host, 'PlugIns', `${SCHEME}.xctest`, 'Info.plist'));
      const inHost = (what) => `${products}: the host app ${what}`;
      expect(hostInfo.CFBundleIdentifier === `${bundleInfo.CFBundleIdentifier}.xctrunner`, inHost('is not named after the runner'));
      expect(bundleInfo.MinimumOSVersion === '26.0', `${products}: the bundle wants iOS ${bundleInfo.MinimumOSVersion}, not 26.0`);
      // Apple's template sets this one, and no build setting changes it (D-45).
      expect(hostInfo.MinimumOSVersion === '17.0', inHost(`wants iOS ${hostInfo.MinimumOSVersion}, not 17.0`));
      expect(!existsSync(join(host, 'Frameworks')), inHost('has a Frameworks folder'));
    }
  },

  /** The command set runs on the simulator, from Xcode's start to the runner's own file. */
  async m7({ script }) {
    if (!testRunFile()) build('m4', SIMULATOR);
    const stamp = stampNow();
    const results = join(scratch, 'spike-results', `${script}-${stamp}.jsonl`);
    prepare({ host: '127.0.0.1', port: 18443, ...IDENTITY });
    const read = (name) => readFileSync(join(IDENTITY.state, name), 'utf8');

    await onSimulator(async (id) => {
      const harness = await startHarness(`m7-${script}-serve`, { script: join('spike', 'harness', 'scripts', `${script}.json`), results, state: IDENTITY.state });
      const test = start(`m7-${script}-xcodebuild`, 'xcodebuild', ['test-without-building', '-xctestrun', testRunFile(),
        '-destination', `platform=iOS Simulator,id=${id}`, '-resultBundlePath', join(scratch, 'spike-xcresult', stamp), '-collect-test-diagnostics', 'never'], {
        TEST_RUNNER_SPIKE_HOST: '127.0.0.1',
        TEST_RUNNER_SPIKE_PORT: harness.port,
        TEST_RUNNER_SPIKE_PIN: pinOf(read('cert.pem')),
        TEST_RUNNER_SPIKE_TOKEN: read('token').trim(),
      });
      // The harness decides, not Xcode: a test that ended early leaves a script that cannot go on.
      await Promise.race([harness.ended, test.ended]);
      if (!await endsWithin(harness, 20)) await end(harness);
      const lines = readResults(results);
      expect(lines.some((line) => line.cmd === 'hello'), 'no hello arrived', test.log);
      expect(harness.status === 0, `the script did not come to its end: ${lastLine(harness.log)}`, harness.log);
      expect(await endsWithin(test, 120), 'the test goes on after stop', test.log);
      checkLines(lines, journalOf(id), harness.log);
    });
    return results;
  },
};

/** Such as 20270128T101530, for the names of files. */
const stampNow = () => new Date().toISOString().replace(/[-:]/g, '').slice(0, 15);
const lastLine = (log) => readFileSync(log, 'utf8').trimEnd().split('\n').at(-1);

/** The last thirty lines of a log that hold `error`. */
const errorLines = (log) => readFileSync(log, 'utf8').split('\n').filter((line) => /error/i.test(line)).slice(-30);

/** Runs the checks in the order given and stops at the first that fails, because the later ones rest on it. */
async function main(args) {
  let names;
  let options;
  try {
    ({ positionals: names, values: options } = parseArgs({ args, allowPositionals: true, options: { script: { type: 'string', default: 'smoke' } } }));
  } catch (error) {
    process.stderr.write(`${error.message}\n`);
    return 2;
  }
  const unknown = names.filter((name) => !Object.hasOwn(CHECKS, name));
  if (names.length === 0 || unknown.length > 0 || !SCRIPTS.includes(options.script)) {
    process.stderr.write(`usage: checks.mjs <${Object.keys(CHECKS).join(' | ')}> ... [--script <${SCRIPTS.join(' | ')}>]\n`);
    return 2;
  }
  // The check in hand then fails and cleans up behind itself.
  const interrupt = () => started.forEach(({ child }) => child.kill('SIGTERM'));
  process.on('SIGINT', interrupt);
  process.on('SIGTERM', interrupt);
  for (const name of names) {
    const began = Date.now();
    const seconds = () => `${((Date.now() - began) / 1000).toFixed(1)} s`;
    try {
      const results = await CHECKS[name](options);
      process.stdout.write(`${name} ok ${seconds()}${results ? `\nresults: ${results}` : ''}\n`);
    } catch (error) {
      process.stdout.write(`${name} failed ${seconds()}: ${error.message}\n`);
      if (error.log) process.stdout.write(`${errorLines(error.log).join('\n')}\nlog: ${error.log}\n`);
      return 1;
    }
  }
  return 0;
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).then((code) => {
    process.exit(code);
  });
}
