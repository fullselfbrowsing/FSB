// The checks on this Mac that need Xcode: M3 to M6 of SKELETON.md. None of them needs a phone or closes a P row.
//   node spike/harness/checks.mjs m3 m4 m5 m6
import { closeSync, existsSync, mkdirSync, openSync, readFileSync, realpathSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ios = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const scratch = resolve(ios, '..', '.context', 'tmp', 'ios');
const logs = join(scratch, 'spike-logs');
const PROJECT = 'spike/FSBSpike.xcodeproj';
const PROJECT_FILE = `${PROJECT}/project.pbxproj`;
const SCHEME = 'FSBSpikeRunner';

const SIMULATOR = { destination: 'generic/platform=iOS Simulator', derivedData: join(scratch, 'spike-dd-sim'), products: 'Debug-iphonesimulator' };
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
};

/** The last thirty lines of a log that hold `error`. */
const errorLines = (log) => readFileSync(log, 'utf8').split('\n').filter((line) => /error/i.test(line)).slice(-30);

/** Runs the checks in the order given and stops at the first that fails, because the later ones rest on it. */
function main(names) {
  const unknown = names.filter((name) => !Object.hasOwn(CHECKS, name));
  if (names.length === 0 || unknown.length > 0) {
    process.stderr.write(`usage: checks.mjs <${Object.keys(CHECKS).join(' | ')}> ...\n`);
    return 2;
  }
  for (const name of names) {
    const began = Date.now();
    const seconds = () => `${((Date.now() - began) / 1000).toFixed(1)} s`;
    try {
      CHECKS[name]();
      process.stdout.write(`${name} ok ${seconds()}\n`);
    } catch (error) {
      process.stdout.write(`${name} failed ${seconds()}: ${error.message}\n`);
      if (error.log) process.stdout.write(`${errorLines(error.log).join('\n')}\nlog: ${error.log}\n`);
      return 1;
    }
  }
  return 0;
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) process.exitCode = main(process.argv.slice(2));
